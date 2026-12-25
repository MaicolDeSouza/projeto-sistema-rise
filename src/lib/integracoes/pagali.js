import { formatoDeMoeda } from "../dinheiro.js";
import { lerConexao, lerSegredo, salvarConexao } from "./conexoes";
import { limitar, requisitar } from "./httpClient";

/**
 * Pagali: o Pix e o boleto da Loja Integrada (Contas a receber, spec 2026-12-25-contas-a-receber-design.md). Documentacao
 * publica lida em 25/12/2026 (docs.pagali.com.br, OpenAPI "InfraPSP"); o Pix foi medido na VPS no mesmo dia (spec, 4.1), o boleto não:
 *  - `Authorization: Bearer {apiKey}.{apiSecret}`. O lojista cria o par no painel do Pagali, e o segredo so aparece na
 *    criacao. Valores em centavos, datas em UTC, periodo de no maximo 365 dias (sem uma das pontas, a API usa "agora - 1
 *    ano" e "agora"), listas sem total (o Rise deduz que ha mais pela pagina cheia).
 *  - `GET /v1/balance` -> { tenant?, slc? }, cada um com amountAvailable, amountWaitingFunds... `tenant` e a conta do
 *    Pagali; `slc` e a liquidacao do cartao, que nao se soma aqui.
 *  - `GET /v1/transactions` (o pagamento do cliente) e `GET /v1/payables` (o que entra na conta: valor, taxa e data).
 *
 * SO LEITURA, por construcao: a mesma chave pode sacar e estornar, entao este modulo nao tem parametro de metodo nem
 * funcao que escreva. Outra garantia: a credencial so sai para o proprio Pagali (caminho conferido, redirecionamento nao
 * seguido) e nunca aparece em log, erro ou tela.
 */

const SERVICO = "PAGALI";
const PRODUCAO = "https://api.pagali.com.br";
// A API nao publica limite de chamadas: 3 por segundo e folgado para o uso daqui.
const MAX_POR_SEGUNDO = 3;
const POR_PAGINA = 100;

const SEM_CREDENCIAL = "Pagali não conectado. Cole a chave e o segredo em Integrações.";
const CREDENCIAL_ILEGIVEL = "Não foi possível abrir a chave guardada do Pagali. Desconecte e cole de novo em Integrações.";
const FORA_DO_AR = "Não foi possível falar com o Pagali. Tente de novo mais tarde.";
const RECUSADA = "Chave do Pagali recusada.";
const PERIODO_INVALIDO = "Período inválido para o Pagali.";
const FORMATO_INESPERADO = "O Pagali respondeu num formato inesperado.";

/**
 * O endereco da API. `PAGALI_URL` existe so para o teste, e por isso so vale nesta maquina: um valor errado no `.env`
 * mandaria a credencial para outro servidor.
 */
export function enderecoDoPagali(env = process.env) {
  return /^http:\/\/127\.0\.0\.1:\d+$/.test(env.PAGALI_URL ?? "") ? env.PAGALI_URL : PRODUCAO;
}

/** ASCII visivel, sem aspas nem barra invertida: o resto nao cabe num cabecalho HTTP, e o erro do `fetch` repetiria o valor. */
const VALIDO = /^[\x21\x23-\x5B\x5D-\x7E]+$/;

/**
 * Guarda o par novo so depois de testa-lo: o segredo aparece uma unica vez no Pagali, e trocar o que funciona por um par
 * errado (ou nao testado, com o Pagali fora do ar) perderia a conexao sem volta. Sem um par bom guardado, o que nao deu para
 * testar fica guardado mesmo assim: jogar fora obrigaria a gerar outra chave. O recusado nunca e guardado.
 */
export async function salvarCredenciais({ apiKey, apiSecret }) {
  const chave = String(apiKey ?? "").trim();
  const segredo = String(apiSecret ?? "").trim();
  if (!chave || !segredo) throw new Error("Informe a chave e o segredo do Pagali.");
  if (!VALIDO.test(chave) || !VALIDO.test(segredo)) {
    throw new Error("A chave ou o segredo do Pagali tem um caractere inválido. Copie de novo no painel, sem espaços.");
  }
  const par = { apiKey: chave, apiSecret: segredo };

  const teste = await testarPagali(par);
  if (!teste.ok) {
    const anterior = await parGuardado();
    if (teste.erro === RECUSADA) {
      throw new Error(!anterior ? RECUSADA : anterior.recusado ? "A chave nova também foi recusada." : "A chave nova foi recusada; a anterior continua valendo.");
    }
    if (anterior && !anterior.recusado) throw new Error(`${teste.erro} A chave anterior continua guardada.`);
  }
  await salvarConexao(SERVICO, { segredo: par, status: "CONECTADO", conectadoEm: new Date(), contaExterna: null, ultimoErro: null });
}

/** O par que ja esta guardado e abre, ou null. `recusado`: o ultimo teste dele deu chave recusada. */
async function parGuardado() {
  const segredo = await lerSegredo(SERVICO).catch(() => null);
  if (!segredo?.apiKey) return null;
  return { recusado: (await lerConexao(SERVICO))?.ultimoErro === RECUSADA };
}

function urlDaLeitura(caminho, query) {
  const base = enderecoDoPagali();
  const texto = typeof caminho === "string" && /^\/v1\/[^?#\\]+$/.test(caminho) ? caminho : null;
  const url = texto && new URL(`${base}${texto}`);
  // O `pathname` ja vem resolvido: "/v1/../v2" e "/v1/..//outro" nao passam por aqui.
  if (!url || url.origin !== base || !url.pathname.startsWith("/v1/")) throw new Error("Caminho inválido para o Pagali: use só /v1/...");
  for (const [nome, valor] of Object.entries(query ?? {})) {
    if (valor !== undefined && valor !== null && valor !== "") url.searchParams.set(nome, String(valor));
  }
  return url.toString();
}

async function ler(caminho, query, par) {
  const url = urlDaLeitura(caminho, query);
  const credencial =
    par ??
    (await lerSegredo(SERVICO).catch(() => {
      throw new Error(CREDENCIAL_ILEGIVEL);
    }));
  if (!credencial?.apiKey || !credencial?.apiSecret) throw new Error(SEM_CREDENCIAL);
  const { apiKey, apiSecret } = credencial;

  await limitar(SERVICO, MAX_POR_SEGUNDO);
  const resposta = requisitar({
    servico: SERVICO,
    url,
    metodo: "GET",
    headers: { Authorization: `Bearer ${apiKey}.${apiSecret}` },
    segredos: [apiSecret, apiKey],
    redirecionamento: "manual",
    // O corpo traz nome, CPF, e-mail e endereco do comprador, e o saldo: o log guarda so o tamanho do que veio.
    resumirResposta: (dados) => (Array.isArray(dados) ? `${dados.length} registro(s)` : "resposta lida"),
  });
  // O motivo tecnico (DNS, tempo esgotado) ja esta no LogIntegracao: quem chama recebe so a frase da tela.
  return resposta.catch(() => {
    throw new Error(FORA_DO_AR);
  });
}

/** O unico cliente do Pagali. Nao tem post, put nem delete (ver o topo). `par`: chave ainda nao guardada, para testa-la. */
export function clientePagali(par = null) {
  return { get: (caminho, query) => ler(caminho, query, par) };
}

function mensagemDaFalha(status) {
  if (status === 401) return RECUSADA;
  if (status === 403) return "O Pagali recusou o acesso: a chave não tem permissão para esta leitura ou só vale para outro IP.";
  if (status === 429) return "Limite de chamadas do Pagali atingido. Tente de novo em instantes.";
  return `O Pagali respondeu com erro (HTTP ${status}). Tente de novo mais tarde.`;
}

/** Le e devolve o corpo, ou lanca com a mensagem da tela (nunca com o texto que veio da API). */
async function lerOuLancar(caminho, query, par) {
  const resposta = await clientePagali(par).get(caminho, query);
  if (!resposta.ok) throw new Error(mensagemDaFalha(resposta.status));
  return resposta.dados;
}

/** Centavos da API -> reais. Sem numero fica nulo: zero seria uma afirmacao que a API nao fez. */
const emReais = (centavos) => (typeof centavos === "number" && Number.isFinite(centavos) ? Math.round(centavos) / 100 : null);

/** @returns {Promise<{ ok: true, saldo: number | null } | { ok: false, erro: string }>} o saldo disponivel, em reais */
export async function testarPagali(par = null) {
  try {
    const dados = await lerOuLancar("/v1/balance", null, par);
    if (!dados || typeof dados !== "object" || Array.isArray(dados) || "textoBruto" in dados) return { ok: false, erro: FORMATO_INESPERADO };
    return { ok: true, saldo: emReais(dados.tenant?.amountAvailable) };
  } catch (erro) {
    return { ok: false, erro: erro.message };
  }
}

const DIA_MS = 24 * 60 * 60 * 1000;
const MAXIMO_DE_DIAS = 365;

/**
 * O periodo da consulta em ISO. A API recusa mais de 365 dias e supoe "agora - 1 ano" ou "agora" na ponta que falta: so com
 * `ate`, um fim no passado ja passaria do limite, entao o comeco vai escrito, 365 dias antes.
 */
function periodo(de, ate) {
  if (!de && !ate) return {};
  const fim = ate ? new Date(ate).getTime() : Date.now();
  const comeco = de ? new Date(de).getTime() : fim - MAXIMO_DE_DIAS * DIA_MS;
  if (Number.isNaN(fim) || Number.isNaN(comeco) || comeco > fim) throw new Error(PERIODO_INVALIDO);
  if (fim - comeco > MAXIMO_DE_DIAS * DIA_MS) throw new Error(`O Pagali lê no máximo ${MAXIMO_DE_DIAS} dias por vez.`);
  return { de: new Date(comeco).toISOString(), ate: ate ? new Date(fim).toISOString() : undefined };
}

async function lerLista(caminho, filtros, pagina, traduzir) {
  const dados = await lerOuLancar(caminho, { ...filtros, page: pagina, pageSize: POR_PAGINA });
  if (!Array.isArray(dados)) throw new Error(FORMATO_INESPERADO);
  return { itens: dados.map(traduzir), temMais: dados.length === POR_PAGINA };
}

/**
 * Os pagamentos dos clientes, do mais novo para o mais antigo. `de`/`ate`: instantes da CRIACAO (Date ou ISO).
 * `metodo`: "pix", "boleto", "credit_card" ou uma lista. Os dados do comprador ficam de fora de proposito.
 */
export async function lerTransacoesPagali({ externalId, de, ate, metodo, pagina = 1 } = {}) {
  const criacao = periodo(de, ate);
  return lerLista(
    "/v1/transactions",
    { externalId, createdAtGte: criacao.de, createdAtLte: criacao.ate, method: Array.isArray(metodo) ? metodo.join(",") : metodo },
    pagina,
    (t) => ({
      id: t.id,
      externalId: t.externalId ?? null,
      canalDeVenda: t.externalSaleChannel ?? null,
      status: t.status ?? null,
      metodo: t.method ?? null,
      valor: emReais(t.amount),
      valorEstornado: emReais(t.amountRefunded),
      pagoEm: t.paidAt ?? null,
      criadoEm: t.createdAt ?? null,
    }),
  );
}

/**
 * O que entra (ou sai) da conta do Pagali. `de`/`ate`: instantes do PAGAMENTO previsto, que pode ser futuro: sem `ate`, a
 * API para em "agora" e esconde o que ainda vai cair.
 */
export async function lerRecebiveisPagali({ transactionId, de, ate, pagina = 1 } = {}) {
  const pagamento = periodo(de, ate);
  return lerLista("/v1/payables", { transactionId, paymentDateGte: pagamento.de, paymentDateLte: pagamento.ate }, pagina, (r) => ({
    id: r.id,
    transacaoId: r.transactionId ?? null,
    transferenciaId: r.transferId ?? null,
    status: r.status ?? null,
    tipo: r.type ?? null,
    metodo: r.method ?? null,
    conta: r.account ?? null,
    parcela: r.installment ?? null,
    valor: emReais(r.amount),
    taxa: emReais(r.fee),
    taxaDeAntecipacao: emReais(r.anticipationFee),
    pagamentoEm: r.paymentDate ?? null,
    criadoEm: r.createdAt ?? null,
  }));
}

const moeda = formatoDeMoeda();

/** O "Testar conexão" do cartao, no formato dos outros conectores. */
export async function testar() {
  const inicio = Date.now();
  const { ok, saldo, erro } = await testarPagali();
  const latenciaMs = Date.now() - inicio;
  // `conta: null` apaga a do teste anterior: "Chave válida" ao lado de "Erro" confundiria.
  if (!ok) return { ok, erro, conta: null, latenciaMs };
  return { ok, conta: "Chave válida", detalhe: saldo === null ? "Saldo não informado" : `Saldo disponível: ${moeda.format(saldo)}`, latenciaMs };
}

export const conector = {
  id: SERVICO,
  nome: "Pagali",
  descricao: "Pix e boleto da Loja Integrada, só leitura",
  tipoAuth: "chaves_estaticas",
  origemOAuth: null,
  campos: [
    {
      nome: "apiKey",
      rotulo: "Chave",
      ajuda: "No Pagali: Configurações avançadas › Chaves de API › Gerar nova chave.",
      // A vista, e nao na bolha: o Rise so le, mas quem roubasse uma chave comum poderia sacar.
      aviso: "Se o painel permitir, crie uma chave só de leitura e só para o IP do servidor: a chave normal também saca dinheiro.",
      detalhe: "O Rise só precisa ler o saldo, as transações e os recebíveis (balance, transaction e payable, em read).",
      tipo: "password",
    },
    { nome: "apiSecret", rotulo: "Segredo", ajuda: "Aparece só uma vez, na hora em que a chave é criada.", tipo: "password" },
  ],
  // A credencial entra pela tela: nada a preencher no .env.
  configurado: true,
  faltando: [],
  // O `detalhe` do teste e o saldo da conta: a acao da tela o tira de quem nao ve dado financeiro.
  detalheExige: "dado.financeiro",
  // Sem chave guardada o diagnostico do terminal nao o testa (ver `paraDiagnostico`).
  soComCredencial: true,
  aoDesconectar: {
    titulo: "Desconectar o Pagali?",
    texto:
      "A chave é apagada do Rise, mas continua valendo no Pagali até você revogá-la lá, em Chaves de API. Para conectar de novo, será preciso colar a chave e o segredo.",
  },
  salvarCredenciais,
  testar,
};
