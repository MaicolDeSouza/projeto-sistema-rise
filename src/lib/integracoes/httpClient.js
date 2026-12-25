import { prisma } from "@/lib/db";

/**
 * Cliente HTTP unico das integracoes.
 *
 * Faz tres coisas que nenhuma chamada externa pode ficar sem:
 *  1. registra tudo em LogIntegracao (e o que permite depurar uma rejeicao
 *     depois que ela aconteceu);
 *  2. mascara credenciais antes de gravar o log;
 *  3. respeita a fila de limite de requisicoes de cada servico.
 */

const CAMPOS_SIGILOSOS =
  /(authorization|client_secret|access_token|refresh_token|personal_?token|webhook_?token|\btoken\b|chave_api|chave_aplicacao|\bcode\b|password|secret)/i;

/**
 * Substitui valores sigilosos por "***" antes de gravar no log.
 * Trabalha recursivamente porque o segredo costuma estar aninhado.
 */
export function mascarar(valor) {
  if (valor === null || valor === undefined) return valor;

  if (typeof valor === "string") {
    // Mascara credenciais tanto em pares "chave=valor" quanto em headers
    // soltos. No caso de Authorization, esconder so a palavra "Basic" deixaria
    // justamente o token visivel depois dela.
    return valor
      .replace(/\b(Basic|Bearer)\s+[A-Za-z0-9._~+/=-]+/gi, "$1 ***")
      // O bot do Telegram leva o token no CAMINHO da URL (`/bot<token>/getMe`).
      .replace(/\/bot[^/\s]+\//g, "/bot***/")
      .replace(
        /((?:authorization|client_secret|access_token|refresh_token|personal_?token|webhook_?token|token|chave_api|chave_aplicacao|code|password|secret)\s*[=:]\s*)([^&,;\r\n]+)/gi,
        "$1***",
      );
  }

  if (Array.isArray(valor)) return valor.map(mascarar);

  if (typeof valor === "object") {
    return Object.fromEntries(
      Object.entries(valor).map(([chave, item]) => [
        chave,
        CAMPOS_SIGILOSOS.test(chave) ? "***" : mascarar(item),
      ]),
    );
  }

  return valor;
}

function resumir(valor, limite = 1500) {
  if (valor === null || valor === undefined) return null;
  const texto =
    typeof valor === "string" ? valor : JSON.stringify(mascarar(valor));
  return texto.length > limite ? `${texto.slice(0, limite)}…` : texto;
}

/**
 * Tira do texto o valor EXATO dos segredos da chamada. O `mascarar` reconhece credencial pelo nome do campo ou pelo
 * "Bearer" na frente; a API que repete a chave no meio de uma frase ("invalid api key abc") passaria por ele.
 */
function semSegredos(texto, segredos) {
  // Dentro de um JSON o mesmo valor pode vir escapado (aspas, e a barra como "\/").
  const formas = segredos.filter(Boolean).flatMap((segredo) => {
    const escapado = JSON.stringify(segredo).slice(1, -1);
    return [segredo, escapado, escapado.replaceAll("/", "\\/")];
  });
  return formas.reduce((limpo, forma) => limpo.replaceAll(forma, "***"), String(texto ?? ""));
}

/** "\u002B" -> "+": quem repete a chave escrita assim passaria pela comparacao com o valor dela. */
const semEscapes = (texto) => texto.replace(/\\u([0-9a-f]{4})/gi, (_, codigo) => String.fromCharCode(parseInt(codigo, 16)));

/**
 * O corpo da resposta, ja sem os segredos. Serializado de novo depois de lido: e la que um escape do JSON volta a ser a chave,
 * e e desse texto que saem o log e o que a chamada devolve.
 */
function lerCorpo(cru, segredos) {
  const texto = semSegredos(cru, segredos);
  if (!texto) return null;
  try {
    const dados = JSON.parse(texto);
    return segredos.length ? JSON.parse(semSegredos(JSON.stringify(dados), segredos)) : dados;
  } catch {
    return { textoBruto: (segredos.length ? semSegredos(semEscapes(texto), segredos) : texto).slice(0, 1000) };
  }
}

/** Grava o log sem nunca derrubar a chamada que o originou. */
async function registrar(dados) {
  try {
    await prisma.logIntegracao.create({ data: dados });
  } catch (erro) {
    console.error("Falha ao gravar LogIntegracao:", erro.message);
  }
}

// ---------------------------------------------------------------------------
// Fila de limite de requisicoes, por servico
// ---------------------------------------------------------------------------

const filas = new Map();

/**
 * Serializa a espera: cada chamador entra na fila e so recebe vaga quando
 * houver menos de `max` requisicoes na ultima janela.
 *
 * O Bling limita 3 req/s **da conta inteira**, nao por endpoint — por isso a
 * janela e por servico e nao por caminho.
 */
export function limitar(servico, max, janelaMs = 1000) {
  let fila = filas.get(servico);
  if (!fila) {
    fila = { historico: [], corrente: Promise.resolve() };
    filas.set(servico, fila);
  }

  fila.corrente = fila.corrente.then(async () => {
    for (;;) {
      const agora = Date.now();
      fila.historico = fila.historico.filter((t) => agora - t < janelaMs);

      if (fila.historico.length < max) {
        fila.historico.push(agora);
        return;
      }

      await new Promise((resolver) =>
        setTimeout(resolver, janelaMs - (agora - fila.historico[0]) + 10),
      );
    }
  });

  return fila.corrente;
}

// ---------------------------------------------------------------------------
// Requisicao
// ---------------------------------------------------------------------------

/**
 * @param {object} opcoes
 * @param {string} opcoes.servico   valor do enum Servico, usado no log
 * @param {string} opcoes.url
 * @param {string} [opcoes.metodo]
 * @param {object} [opcoes.headers]
 * @param {*}      [opcoes.corpo]   objeto (JSON) ou URLSearchParams
 * @param {number} [opcoes.timeoutMs]
 * @param {number} [opcoes.tentativas] total de tentativas em 429/5xx
 * @param {string[]} [opcoes.segredos] valores que nao podem sair daqui: trocados por *** na resposta, no log e no erro
 * @param {"follow"|"manual"} [opcoes.redirecionamento] "manual" devolve o 3xx em vez de segui-lo
 * @param {(dados: any) => string} [opcoes.resumirResposta] o que gravar no log no lugar do corpo da resposta boa
 */
export async function requisitar({
  servico,
  url,
  metodo = "GET",
  headers = {},
  corpo,
  timeoutMs = 20000,
  tentativas = 3,
  // Devolve tambem os headers da resposta (minusculos), so para quem pede: o ML poe a versao do item no `x-version`
  // de GET /items/{id}/prices (08/11/2026). Quem nao pede recebe o mesmo objeto de sempre.
  comHeaders = false,
  // Pagali (25/12/2026): ver o comentario dos parametros. Quem nao os passa segue como sempre.
  segredos = [],
  redirecionamento = "follow",
  resumirResposta = null,
}) {
  const alvo = new URL(url);
  // Multipart (envio de foto ao ML): o corpo vai cru e SEM Content-Type, porque e o fetch
  // que escreve o cabecalho com o `boundary`; um Content-Type posto aqui o apagaria. No log vao so
  // os nomes dos campos: os bytes da foto nao cabem nem servem num resumo.
  const ehMultipart = typeof FormData !== "undefined" && corpo instanceof FormData;
  const doPedido = () => resumir({ query: Object.fromEntries(alvo.searchParams), ...(ehMultipart ? { multipart: [...new Set(corpo.keys())] } : {}) });
  let ultimoErro = null;

  for (let tentativa = 1; tentativa <= tentativas; tentativa++) {
    const inicio = Date.now();
    const abortar = AbortController ? new AbortController() : null;
    const relogio = setTimeout(() => abortar?.abort(), timeoutMs);

    try {
      const ehForm = corpo instanceof URLSearchParams;
      const resposta = await fetch(alvo, {
        method: metodo,
        redirect: redirecionamento,
        headers: {
          Accept: "application/json",
          ...(corpo && !ehMultipart
            ? {
                "Content-Type": ehForm
                  ? "application/x-www-form-urlencoded"
                  : "application/json",
              }
            : {}),
          ...headers,
        },
        ...(corpo
          ? { body: ehMultipart ? corpo : ehForm ? corpo.toString() : JSON.stringify(corpo) }
          : {}),
        signal: abortar?.signal,
        cache: "no-store",
      });

      clearTimeout(relogio);
      const duracaoMs = Date.now() - inicio;

      const dados = lerCorpo(await resposta.text(), segredos);

      await registrar({
        servico,
        metodo,
        endpoint: mascarar(`${alvo.origin}${alvo.pathname}`),
        statusHttp: resposta.status,
        duracaoMs,
        requestResumo: doPedido(),
        responseResumo: resposta.ok && resumirResposta ? resumirResposta(dados) : resumir(dados),
        erro: resposta.ok ? null : resumir(dados, 400),
      });

      // 429 e 5xx merecem nova tentativa; 4xx nao — o pedido esta errado.
      const valeRetentar = resposta.status === 429 || resposta.status >= 500;
      if (!resposta.ok && valeRetentar && tentativa < tentativas) {
        const sugerido = Number(resposta.headers.get("retry-after"));
        await new Promise((resolver) =>
          setTimeout(
            resolver,
            Number.isFinite(sugerido) && sugerido > 0
              ? sugerido * 1000
              : 2 ** tentativa * 500,
          ),
        );
        continue;
      }

      return {
        ok: resposta.ok,
        status: resposta.status,
        duracaoMs,
        dados,
        ...(comHeaders ? { headers: Object.fromEntries(resposta.headers.entries()) } : {}),
      };
    } catch (erro) {
      clearTimeout(relogio);
      ultimoErro = segredos.length ? new Error(semSegredos(erro.message, segredos)) : erro;

      await registrar({
        servico,
        metodo,
        endpoint: mascarar(`${alvo.origin}${alvo.pathname}`),
        statusHttp: null,
        duracaoMs: Date.now() - inicio,
        requestResumo: doPedido(),
        responseResumo: null,
        erro:
          erro.name === "AbortError"
            ? `Tempo esgotado após ${timeoutMs}ms`
            : resumir(ultimoErro.message, 400),
      });

      if (tentativa < tentativas) {
        await new Promise((resolver) =>
          setTimeout(resolver, 2 ** tentativa * 500),
        );
        continue;
      }
    }
  }

  throw new Error(
    `Falha ao chamar ${alvo.origin}${alvo.pathname}: ${ultimoErro?.message ?? "erro desconhecido"}`,
  );
}
