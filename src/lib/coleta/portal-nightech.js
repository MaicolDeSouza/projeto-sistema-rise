import { obter } from "./http";

/**
 * Catalogo B2B da Nightech, lido direto do portal (04/12/2026, pedido do dono: "ao inves de a Nightech receber os produtos
 * por propostas, por Excel, acessar diretamente o site").
 *
 * O portal e um Next.js com UMA senha de acesso, sem usuario. Medido em 04/12/2026:
 * - `GET /acesso` entrega o cookie `nt_csrf`;
 * - `POST /api/acesso` com `{ senha, csrf }` (o csrf e o valor do cookie) devolve 200 e o cookie de sessao; 401 = senha
 *   errada, 429 = tentativas demais;
 * - `GET /api/catalogo` (com a sessao) devolve `{ produtos, indisponiveis, imports: { data1, data2 }, scarcityLimite }`:
 *   511 disponiveis + 606 indisponiveis, cada um com sku, descricao, preco, estoque, previsao1/previsao2/previsao, ncm,
 *   categoria, imagem e peso_g. Sem sessao: 401.
 * - As fotos (`/produtos/ROB0002.jpg`) abrem sem sessao.
 *
 * O JSON baixado e guardado como a "lista enviada" da fonte (`nightech-portal.json`, baixavel na tela) e segue pelo
 * `reprocessarArquivos` de sempre: a mescla com o site (foto e texto de venda), o "fora da lista = sem estoque" e a
 * trava de queda. A senha mora em NIGHTECH_SENHA no .env, nunca no banco nem na tela.
 */

export const PORTAL_NIGHTECH = "https://nightech-production.up.railway.app";
export const ARQUIVO_DO_PORTAL_NIGHTECH = "nightech-portal.json";

/// Abaixo disso a resposta nao e o catalogo inteiro (medido: 511 disponiveis em 04/12/2026). Aplicar uma lista curta
/// zeraria o resto como "fora da lista"; a trava de queda pegaria, mas aqui o erro diz a causa certa.
const MINIMO_DE_PRODUTOS = 100;
const TETO_DO_CATALOGO = 30 * 1024 * 1024;
const TEMPO_MS = 60000;

function cookiesDe(setCookie, guardados = new Map()) {
  for (const linha of setCookie ?? []) {
    const par = String(linha).split(";")[0];
    const posicao = par.indexOf("=");
    if (posicao > 0) guardados.set(par.slice(0, posicao).trim(), par.slice(posicao + 1).trim());
  }
  return guardados;
}

const cabecalhoDeCookies = (cookies) => [...cookies].map(([nome, valor]) => `${nome}=${valor}`).join("; ");

/**
 * Entra com a senha e baixa o catalogo. Nunca lanca por resposta ruim: devolve `{ erro }` com a causa, e a varredura
 * termina sem tocar no que esta gravado.
 *
 * @param {object} opcoes
 * @param {string} [opcoes.senha]  NIGHTECH_SENHA
 * @param {Function} [opcoes.pedir]  `obter` (o teste passa um falso)
 * @param {string} [opcoes.base]  endereco do portal (o teste aponta para um falso)
 * @returns {Promise<{arquivos?: {nome: string, bytes: Uint8Array}[], total?: number, erro?: string}>}
 */
export async function baixarCatalogoDaNightech({ senha, pedir = obter, base = PORTAL_NIGHTECH, sinal = null } = {}) {
  if (!senha) return { erro: "senha do portal da Nightech não configurada (NIGHTECH_SENHA no .env)" };

  const tempo = AbortSignal.timeout(TEMPO_MS);
  const sinalDoPedido = sinal ? AbortSignal.any([sinal, tempo]) : tempo;
  const cookies = new Map();

  const acesso = await pedir(`${base}/acesso`, { sinal: sinalDoPedido, seguir: false });
  cookiesDe(acesso?.setCookie, cookies);
  const csrf = cookies.get("nt_csrf");
  if (!csrf) return { erro: `portal da Nightech não entregou o cookie de acesso (HTTP ${acesso?.status ?? "sem resposta"})` };

  const login = await pedir(`${base}/api/acesso`, {
    metodo: "POST",
    corpo: JSON.stringify({ senha, csrf }),
    cabecalhos: { "Content-Type": "application/json", Cookie: cabecalhoDeCookies(cookies), Origin: base, Referer: `${base}/acesso` },
    sinal: sinalDoPedido,
    seguir: false,
  });
  if (login?.status === 401) return { erro: "o portal da Nightech recusou a senha (NIGHTECH_SENHA)" };
  if (login?.status === 429) return { erro: "o portal da Nightech pediu para esperar: tentativas de acesso demais" };
  if (!login || login.status < 200 || login.status >= 300) {
    return { erro: `acesso ao portal da Nightech falhou (HTTP ${login?.status ?? "sem resposta"})` };
  }
  cookiesDe(login.setCookie, cookies);

  const catalogo = await pedir(`${base}/api/catalogo`, {
    cabecalhos: { Accept: "application/json", Cookie: cabecalhoDeCookies(cookies) },
    sinal: sinalDoPedido,
    tetoDoCorpo: (status) => (status === 200 ? TETO_DO_CATALOGO : 4096),
    mesmoDominio: true,
  });
  if (catalogo?.status === 401) return { erro: "o portal da Nightech aceitou a senha mas não abriu o catálogo (sessão recusada)" };
  if (catalogo?.status !== 200 || !catalogo.bytes?.length) {
    return { erro: `catálogo do portal da Nightech não baixou (HTTP ${catalogo?.status ?? "sem resposta"})` };
  }
  if (catalogo.truncado) return { erro: "catálogo do portal da Nightech passou do tamanho esperado" };

  let dados;
  try {
    dados = JSON.parse(Buffer.from(catalogo.bytes).toString("utf-8"));
  } catch {
    return { erro: "o catálogo do portal da Nightech não veio em JSON" };
  }
  if (!ehCatalogoDaNightech(dados)) return { erro: "o catálogo do portal da Nightech mudou de formato" };
  if (dados.produtos.length < MINIMO_DE_PRODUTOS) {
    return { erro: `o portal da Nightech devolveu só ${dados.produtos.length} produto(s) disponíveis` };
  }

  /*
    PROMOCOES (medido em 04/12/2026, depois do primeiro deploy): o `preco` do catalogo e o PROMOCIONAL nos itens em
    promocao (ROB0477: catalogo 7,89; `/api/promocoes` diz precoAntigo 9,89 e precoNovo 7,89). A regra do Rise e o preco
    NORMAL (CLAUDE.md, "Preco: sempre o NORMAL"), entao a lista de promocoes e obrigatoria: sem ela os itens em promocao
    gravariam o promocional como normal. Vai junto no arquivo guardado, na chave `promocoes`.
  */
  const promocoes = await pedir(`${base}/api/promocoes`, {
    cabecalhos: { Accept: "application/json", Cookie: cabecalhoDeCookies(cookies) },
    sinal: sinalDoPedido,
    tetoDoCorpo: (status) => (status === 200 ? 5 * 1024 * 1024 : 4096),
    mesmoDominio: true,
  });
  let itensEmPromocao;
  try {
    if (promocoes?.status !== 200 || !promocoes.bytes?.length) throw new Error(`HTTP ${promocoes?.status ?? "sem resposta"}`);
    const lidas = JSON.parse(Buffer.from(promocoes.bytes).toString("utf-8"));
    if (!Array.isArray(lidas?.items)) throw new Error("formato novo");
    itensEmPromocao = lidas.items;
  } catch (erro) {
    return { erro: `promoções do portal da Nightech não lidas (${erro.message}): sem elas o preço normal dos itens em promoção ficaria errado` };
  }

  const guardado = { ...dados, promocoes: itensEmPromocao };
  return {
    arquivos: [{ nome: ARQUIVO_DO_PORTAL_NIGHTECH, bytes: new TextEncoder().encode(JSON.stringify(guardado)) }],
    total: dados.produtos.length + (Array.isArray(dados.indisponiveis) ? dados.indisponiveis.length : 0),
  };
}

/** A resposta de `/api/catalogo`: a lista `produtos` com `sku` e o bloco `imports` das datas de chegada. */
export function ehCatalogoDaNightech(dados) {
  return Boolean(
    dados &&
      typeof dados === "object" &&
      !Array.isArray(dados) &&
      Array.isArray(dados.produtos) &&
      dados.imports &&
      typeof dados.imports === "object" &&
      (dados.produtos.length === 0 || typeof dados.produtos[0]?.sku === "string"),
  );
}

const numero = (valor) => (typeof valor === "number" && Number.isFinite(valor) ? valor : null);

/**
 * "Chegada prevista 22/01: 500 un." — a data vem de `imports.data1`/`data2` (sem ano, como o portal escreve) e a
 * quantidade de `previsao1`/`previsao2`. So as cargas com quantidade entram.
 */
function previsaoDoItem(item, imports) {
  const cargas = [
    [imports?.data1, numero(item.previsao1)],
    [imports?.data2, numero(item.previsao2)],
  ].filter(([, quantidade]) => quantidade > 0);
  if (cargas.length === 0) return null;
  const partes = cargas.map(([data, quantidade]) => (data ? `${data}: ${quantidade} un.` : `${quantidade} un.`));
  return `Chegada prevista ${partes.join("; ")}`;
}

/**
 * Itens do portal no formato que `comoProduto` (arquivos.js) le. Os indisponiveis entram com estoque 0: o preco deles
 * continua valendo de referencia, e "fora do portal" e "esgotado" dariam o mesmo zero de qualquer jeito. O mesmo codigo
 * nas duas listas fica com o de `produtos`.
 */
export function brutosDaNightech(dados, base = PORTAL_NIGHTECH) {
  const imports = dados?.imports ?? {};
  // Item em promocao: o `preco` do catalogo e o promocional; o normal e o `precoAntigo` da lista de promocoes.
  const emPromocao = new Map(
    (Array.isArray(dados?.promocoes) ? dados.promocoes : [])
      .filter((p) => typeof p?.sku === "string" && numero(p.precoAntigo) > 0)
      .map((p) => [p.sku.trim(), p]),
  );
  const vistos = new Set();
  const brutos = [];
  const listas = [
    [dados?.produtos ?? [], false],
    [Array.isArray(dados?.indisponiveis) ? dados.indisponiveis : [], true],
  ];
  for (const [lista, indisponivel] of listas) {
    for (const item of lista) {
      const sku = typeof item?.sku === "string" ? item.sku.trim() : "";
      if (!sku || vistos.has(sku)) continue;
      vistos.add(sku);
      const estoque = indisponivel ? 0 : Math.max(0, numero(item.estoque) ?? 0);
      const aChegar = numero(item.previsao) ?? (numero(item.previsao1) ?? 0) + (numero(item.previsao2) ?? 0);
      const imagem = typeof item.imagem === "string" && item.imagem.startsWith("/") ? `${base}${item.imagem}` : null;
      const promocao = emPromocao.get(sku);
      brutos.push({
        sku,
        descricao: item.descricao,
        preco: promocao ? numero(promocao.precoAntigo) : numero(item.preco),
        precoPromocional: promocao ? (numero(promocao.precoNovo) ?? numero(item.preco)) : null,
        estoque,
        a_chegar: aChegar > 0 ? aChegar : null,
        ncm: typeof item.ncm === "string" && item.ncm.trim() ? item.ncm.trim() : null,
        categoria: item.categoria ?? null,
        imagens: imagem ? [imagem] : [],
        aChegarPrevisao: aChegar > 0 ? previsaoDoItem(item, imports) : null,
      });
    }
  }
  return brutos;
}
