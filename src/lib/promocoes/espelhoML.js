import { prisma } from "@/lib/db";
import { SITUACOES_VIVAS, reconhecer } from "@/lib/promocoes/ml";

/**
 * O espelho do ML na Central de promocoes (spec 2026-12-04-central-de-promocoes, secao 7.6). Roda dentro da releitura de hora
 * em hora dos anuncios (`relerEstadosML`) e SO LE o ML: nenhuma escrita sai daqui (o teste confere zero POST/PUT/DELETE).
 *
 * O que ele faz por anuncio de produto Conferido:
 *   - grava em `dados.promocoes` as promocoes vivas e os convites (`{ ativas, convites, lidoEm }`);
 *   - promocao viva que NAO e a que o Rise criou (a do painel, uma campanha) e sem linha aberta vira `Promocao` ML_PAINEL ATIVA,
 *     para a Central e a lista mostrarem;
 *   - linha ATIVA do Rise que o ML nao traz mais (o ML derrubou sozinho, ou o dono tirou no painel) vira ENCERRADA;
 *   - linha ML_PAINEL cuja promocao sumiu do ML vira ENCERRADA.
 *
 * Regra de ouro: leitura que falha, ou que volta num formato que nao se entende, NAO e "sem promocao". Nesse caso nada muda
 * (nenhuma linha fecha, nenhuma nasce) e o `dados.promocoes` de antes fica. Uma promocao "em duvida" (`reconhecer` nao sabe se
 * e a nossa) tambem nao fecha a linha. A rotina do worker so age em `origem = RISE` (banco.js), entao as linhas do painel nunca
 * entram nela.
 */

const ABERTAS = ["AGENDADA", "APLICANDO", "ATIVA", "DEVOLVENDO"];
const MINUTO_MS = 60 * 1000;
const HORA_MS = 60 * MINUTO_MS;
const DIA_MS = 24 * HORA_MS;
/// O ML pode demorar a listar uma promocao recem-criada: a linha ATIVA nova nao fecha antes disto.
const CARENCIA_DA_APLICACAO_MS = 15 * MINUTO_MS;
/// `dados.promocoes` so e regravado quando muda (reescrever toda hora embaralharia a lista, que ordena pelo atualizadoEm), mas
/// no maximo um dia fica sem renovar o `lidoEm`.
const RENOVAR_LIDO_EM_MS = DIA_MS;

const instante = (valor) => {
  const t = new Date(valor ?? "").getTime();
  return Number.isNaN(t) ? null : t;
};
const numero = (valor) => (valor === null || valor === undefined || valor === "" || !Number.isFinite(Number(valor)) ? null : Number(valor));
const copia = (valor) => JSON.parse(JSON.stringify(valor ?? {}));

const convite = (item) => ({
  id: item.id ?? null,
  tipo: item.type ?? null,
  nome: item.name ?? null,
  inicio: item.start_date ?? null,
  fim: item.finish_date ?? null,
  precoSugerido: numero(item.suggested_discounted_price),
  precoMinimo: numero(item.min_discounted_price),
  precoMaximo: numero(item.max_discounted_price),
  meli_percentage: numero(item.meli_percentage),
  seller_percentage: numero(item.seller_percentage),
});

const ativa = (item, origem) => ({
  id: item.id ?? null,
  tipo: item.type ?? null,
  status: item.status ?? null,
  nome: item.name ?? null,
  preco: numero(item.price),
  precoOriginal: numero(item.original_price),
  inicio: item.start_date ?? null,
  fim: item.finish_date ?? null,
  meli_percentage: numero(item.meli_percentage),
  origem,
});

/**
 * A conta pura do espelho de UM anuncio. Nao toca no banco nem no ML.
 *
 * @param {object} anuncio `{ id, produtoId, idExterno }`
 * @param {object[]} lidas o que o ML devolveu (leitura que DEU CERTO) em `/seller-promotions/items/{MLB}`
 * @param {object[]} promocoesDoRise as linhas `Promocao` abertas do anuncio (grupo ML), de qualquer origem
 * @param {{ agora?: Date }} [opcoes]
 * @returns {{ dadosPromocoes: object, criar: object[], encerrar: object[], ignoradas: string[] }}
 */
export function espelharPromocoesDoItem(anuncio, lidas, promocoesDoRise, { agora = new Date() } = {}) {
  const lista = (Array.isArray(lidas) ? lidas : []).filter((item) => item && typeof item === "object");
  const vivas = lista.filter((item) => SITUACOES_VIVAS.includes(item.status));
  // "candidate" do PRICE_DISCOUNT (medido na VPS em 04/12/2026, com price 0) e o espaco do desconto do proprio vendedor, nao
  // um convite nem uma promocao viva: nunca vira linha nem convite.
  const convites = lista.filter((item) => item.status === "candidate" && item.type !== "PRICE_DISCOUNT");
  const linhas = (promocoesDoRise ?? []).filter((p) => (p.grupo ?? "ML") === "ML" && ABERTAS.includes(p.situacao));
  const doRise = linhas.filter((p) => p.origem === "RISE");
  const doPainel = linhas.filter((p) => p.origem === "ML_PAINEL" && p.situacao === "ATIVA");
  const ignoradas = [];
  const encerrar = [];

  // Quem e de quem: cada viva e "nossa" de uma linha do Rise, "duvida" (pode ser nossa) ou do painel.
  const nossas = new Set();
  const duvidosas = new Set();
  for (const linha of doRise) {
    for (const item of vivas) {
      const quem = reconhecer(item, linha);
      if (quem === "nossa") nossas.add(item);
      else if (quem === "duvida") duvidosas.add(item);
    }
  }

  const fechada = (linha) => {
    const passos = copia(linha.passos);
    passos.ml = { ...(passos.ml ?? {}), devolvidoEm: agora.toISOString() };
    return { id: linha.id, atualizadoEm: linha.atualizadoEm ?? null, passos, encerradoPor: "ML", origem: linha.origem };
  };

  // Linha ATIVA do Rise: so fecha quando a leitura deu certo e nada do ML bate com ela (nem em duvida).
  for (const linha of doRise.filter((p) => p.situacao === "ATIVA")) {
    const bate = vivas.some((item) => ["nossa", "duvida"].includes(reconhecer(item, linha)));
    if (bate) continue;
    const aplicadoEm = instante(linha.passos?.ml?.aplicadoEm);
    if (aplicadoEm !== null && agora.getTime() - aplicadoEm < CARENCIA_DA_APLICACAO_MS) {
      ignoradas.push(`${linha.id}: aplicada ha menos de 15 min, o ML pode ainda nao listar`);
      continue;
    }
    encerrar.push(fechada(linha));
  }

  const dasOutras = vivas.filter((item) => !nossas.has(item) && !duvidosas.has(item));

  // Linha do painel: fica enquanto o ML ainda traz a promocao que ela espelha.
  const acompanhadas = new Set();
  const painelAberto = [];
  for (const linha of doPainel) {
    const item = dasOutras.find((x) => (linha.campanhaId ? x.id === linha.campanhaId : x.type === linha.tipoML) && !acompanhadas.has(x));
    if (item) {
      acompanhadas.add(item);
      painelAberto.push(linha);
    } else {
      encerrar.push(fechada(linha));
    }
  }

  // Nasce uma linha do painel so se nao ficou nenhuma aberta no anuncio (o indice unico parcial deixa uma so).
  const criar = [];
  const novas = dasOutras
    .filter((item) => !acompanhadas.has(item))
    .sort((a, b) => (a.status === b.status ? 0 : a.status === "started" ? -1 : 1) || String(a.id).localeCompare(String(b.id)));
  const abertasDepois = doRise.filter((p) => !encerrar.some((e) => e.id === p.id)).length + painelAberto.length;
  if (novas.length > 0) {
    if (abertasDepois > 0) {
      ignoradas.push(`${novas.length} promocao(oes) do ML sem linha: ja ha uma promocao aberta neste anuncio`);
    } else {
      const [item, ...resto] = novas;
      const inicio = instante(item.start_date);
      const fim = instante(item.finish_date);
      if (inicio === null || fim === null) {
        ignoradas.push(`${item.id}: datas ilegiveis, nao criei a linha`);
      } else {
        criar.push({
          produtoId: anuncio.produtoId,
          grupo: "ML",
          anuncioId: anuncio.id,
          mlb: anuncio.idExterno ?? null,
          precoPromocional: numero(item.price) ?? 0,
          precoAntes: { ml: numero(item.original_price) },
          inicio: new Date(inicio),
          fim: new Date(fim),
          situacao: "ATIVA",
          origem: "ML_PAINEL",
          tipoML: item.type ?? null,
          campanhaId: item.id ?? null,
          mlBancaPercentual: numero(item.meli_percentage),
          passos: { ml: { espelhadoEm: agora.toISOString() } },
          conferidaEm: agora,
        });
        if (resto.length > 0) ignoradas.push(`${resto.length} outra(s) promocao(oes) do ML ficam so em dados.promocoes (uma linha aberta por anuncio)`);
      }
    }
  }

  const origemDe = (item) => (nossas.has(item) ? "RISE" : duvidosas.has(item) ? "RISE_EM_DUVIDA" : "PAINEL");
  return {
    dadosPromocoes: { ativas: vivas.map((item) => ativa(item, origemDe(item))), convites: convites.map(convite), lidoEm: agora.toISOString() },
    criar,
    encerrar,
    ignoradas,
  };
}

/**
 * A leitura estrita das promocoes do item: so devolve a lista quando o ML respondeu OK e num formato que se entende. Qualquer
 * outra coisa LANCA, porque "nao entendi" nunca pode virar "nao ha promocoes" (fecharia linhas).
 */
export async function lerPromocoesDoItemEstrito(ml, mlb) {
  const resposta = await ml.get(`/seller-promotions/items/${encodeURIComponent(mlb)}`, { app_version: "v2" });
  if (!resposta?.ok) throw Object.assign(new Error(`HTTP ${resposta?.status ?? "?"} ao ler as promoções de ${mlb}`), { status: resposta?.status ?? null });
  const dados = resposta.dados;
  const lista = Array.isArray(dados) ? dados : Array.isArray(dados?.results) ? dados.results : null;
  if (!lista) throw new Error(`Resposta sem lista de promoções para ${mlb}`);
  return lista;
}

// O JSONB do Postgres devolve as chaves em outra ordem: comparar com chaves ordenadas, senao toda leitura "mudou".
const estavel = (v) => JSON.stringify(v, (_, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x));
const PARA_A_RODADA = new Set([401, 429]);
const esperar = (ms) => (ms > 0 ? new Promise((resolver) => setTimeout(resolver, ms)) : Promise.resolve());

/**
 * O espelho de varios anuncios, um por vez, so os de produto Conferido (nem Servico nem Insumo). A falha de UM anuncio so vai
 * para o log; 401 e 429 param a rodada. Nunca lanca por causa de um anuncio.
 */
export async function espelharPromocoesDosAnuncios(cliente, anuncios, { agora = new Date(), espera = 0 } = {}) {
  const resultado = { conferidos: 0, mudaram: 0, falhas: 0 };
  let primeira = true;
  for (const anuncio of anuncios) {
    const produto = anuncio.produto;
    if (!produto?.conferido || produto.servico || produto.insumo) continue;
    if (!primeira) await esperar(Math.min(espera, 200));
    primeira = false;
    resultado.conferidos += 1;
    try {
      const feito = await espelharPromocoesDoAnuncio(anuncio, { ml: cliente, agora });
      if (feito.criadas || feito.encerradas || feito.gravou) resultado.mudaram += 1;
      for (const motivo of feito.ignoradas) console.error("[ml promocoes] ", anuncio.idExterno, motivo);
    } catch (erro) {
      if (PARA_A_RODADA.has(erro?.status)) return { ...resultado, parou: `HTTP ${erro.status}` };
      console.error("[ml promocoes] espelho", anuncio.idExterno, erro?.message ?? erro);
      resultado.falhas += 1;
    }
  }
  return resultado;
}

/**
 * A rotina `promocoesML` do worker (de hora em hora, SEM `await` no laco): espelha todo anuncio publicado de produto Conferido e
 * le as campanhas da conta. So GET. Nunca lanca.
 */
export async function rodarEspelhoDasPromocoes({ ml, agora = new Date(), espera = 500 } = {}) {
  try {
    const { clienteML } = await import("@/lib/canaisDeVenda/ml/cliente");
    const cliente = ml ?? clienteML();
    const anuncios = await prisma.anuncio.findMany({
      where: { canal: "MERCADO_LIVRE", status: "PUBLICADO", idExterno: { not: null }, situacaoCanal: { not: "ENCERRADA" }, produto: { conferido: true, servico: false, insumo: false } },
      select: { id: true, produtoId: true, idExterno: true, dados: true, produto: { select: { conferido: true, servico: true, insumo: true } } },
      orderBy: { id: "asc" },
    });
    const espelho = await espelharPromocoesDosAnuncios(cliente, anuncios, { agora, espera });
    const campanhas = espelho.parou ? 0 : await lerCampanhasDaConta({ ml: cliente, agora });
    return { ...espelho, campanhas };
  } catch (erro) {
    console.error("[promocoes espelho] rodada:", erro?.message ?? erro);
    return { conferidos: 0, mudaram: 0, falhas: 1, campanhas: 0, erro: erro?.message ?? String(erro) };
  }
}

const mesmo = (a, b) => estavel(a) === estavel(b);

/**
 * O espelho de um anuncio no banco. Le o ML (so GET), decide pela conta pura e grava. Lanca se a leitura falhou: quem chama
 * (a releitura) registra e segue, e nada foi alterado.
 *
 * @param {{ id: string, produtoId: string, idExterno: string, dados: object|null }} anuncio
 * @returns {Promise<{ criadas: number, encerradas: number, gravou: boolean, ignoradas: string[] }>}
 */
export async function espelharPromocoesDoAnuncio(anuncio, { ml, agora = new Date() }) {
  const lidas = await lerPromocoesDoItemEstrito(ml, anuncio.idExterno);
  const linhas = await prisma.promocao.findMany({ where: { anuncioId: anuncio.id, grupo: "ML", situacao: { in: ABERTAS } } });
  const { dadosPromocoes, criar, encerrar, ignoradas } = espelharPromocoesDoItem(anuncio, lidas, linhas, { agora });

  let encerradas = 0;
  for (const e of encerrar) {
    // Condicional: so ATIVA e so se ninguem mexeu na linha desde que li (a rotina do worker grava `atualizadoEm`).
    const { count } = await prisma.promocao.updateMany({
      where: { id: e.id, situacao: "ATIVA", ...(e.atualizadoEm ? { atualizadoEm: e.atualizadoEm } : {}) },
      data: { situacao: "ENCERRADA", encerradoPor: e.encerradoPor, passos: e.passos, conferidaEm: agora },
    });
    encerradas += count;
    if (count === 0) ignoradas.push(`${e.id}: a linha mudou enquanto eu lia, fica para a proxima`);
  }

  let criadas = 0;
  for (const dados of criar) {
    try {
      await prisma.promocao.create({ data: dados });
      criadas += 1;
    } catch (erro) {
      // Dois espelhos ao mesmo tempo, ou a linha aberta que nao saiu: o indice unico parcial recusa a segunda.
      if (erro?.code === "P2002") ignoradas.push(`${dados.campanhaId}: ja ha uma promocao aberta neste anuncio`);
      else throw erro;
    }
  }

  const anterior = anuncio.dados?.promocoes ?? null;
  const mudou = !anterior || !mesmo(anterior.ativas, dadosPromocoes.ativas) || !mesmo(anterior.convites, dadosPromocoes.convites);
  const vencido = !anterior || agora.getTime() - (instante(anterior.lidoEm) ?? 0) >= RENOVAR_LIDO_EM_MS;
  let gravou = false;
  if (mudou || vencido) {
    // SQL cru, sem subir o `atualizadoEm`: a lista de anuncios do ML ordena por ele, e reescrever isto (a renovacao diaria, ou
    // a primeira rodada depois do deploy) embaralharia a lista do dono.
    await prisma.$transaction(async (tx) => {
      const travado = await tx.$queryRaw`SELECT id FROM "Anuncio" WHERE id = ${anuncio.id} FOR UPDATE`;
      if (travado.length === 0) return;
      const { dados } = await tx.anuncio.findUnique({ where: { id: anuncio.id }, select: { dados: true } });
      const novos = JSON.stringify({ ...(dados ?? {}), promocoes: dadosPromocoes });
      await tx.$executeRaw`UPDATE "Anuncio" SET "dados" = ${novos}::jsonb WHERE id = ${anuncio.id}`;
    });
    gravou = true;
  }
  return { criadas, encerradas, gravou, ignoradas };
}

// ---------------------------------------------------------------------------
// As campanhas da conta
// ---------------------------------------------------------------------------

/// A hora da ultima leitura mora na linha desta rotina (`RotinaDoWorker.dados`): a tabela ja existe, e a Saude do Rise so olha
/// as rotinas da sua lista, entao a linha nao aparece la.
const ROTINA_DAS_CAMPANHAS = "promocoesCampanhasML";
const POR_PAGINA = 50;
const PAGINAS_NO_MAXIMO = 20;

async function candidatosDaCampanha(ml, campanha, doRise) {
  const candidatos = [];
  let depois = null;
  for (let pagina = 0; pagina < PAGINAS_NO_MAXIMO; pagina += 1) {
    const resposta = await ml.get(`/seller-promotions/promotions/${encodeURIComponent(campanha.id)}/items`, {
      promotion_type: campanha.type,
      status: "candidate",
      limit: POR_PAGINA,
      app_version: "v2",
      ...(depois ? { search_after: depois } : {}),
    });
    if (!resposta?.ok) throw Object.assign(new Error(`HTTP ${resposta?.status ?? "?"} nos itens da campanha ${campanha.id}`), { status: resposta?.status ?? null });
    const itens = Array.isArray(resposta.dados) ? resposta.dados : Array.isArray(resposta.dados?.results) ? resposta.dados.results : null;
    if (!itens) throw new Error(`Resposta sem lista de itens na campanha ${campanha.id}`);
    for (const item of itens) {
      const meu = doRise.get(String(item?.id ?? ""));
      if (!meu) continue; // so os anuncios do Rise (produto Conferido) interessam
      candidatos.push({
        mlb: String(item.id),
        anuncioId: meu.anuncioId,
        produtoId: meu.produtoId,
        status: item.status ?? "candidate",
        precoSugerido: numero(item.suggested_discounted_price),
        precoMinimo: numero(item.min_discounted_price),
        precoMaximo: numero(item.max_discounted_price),
        meli_percentage: numero(item.meli_percentage),
        seller_percentage: numero(item.seller_percentage),
        precoDoAnuncio: numero(item.original_price ?? item.price),
      });
    }
    depois = resposta.dados?.paging?.searchAfter ?? resposta.dados?.paging?.search_after ?? null;
    if (!depois || itens.length === 0) return candidatos;
  }
  // Mais de 20 paginas: parar no teto e dizer que a lista veio incompleta e melhor que prender a hora.
  return candidatos;
}

/**
 * Le as campanhas da conta (`/seller-promotions/users/{id}`) no maximo uma vez por hora e grava `CampanhaML` com os candidatos
 * do Rise (anuncios publicados de produto Conferido). So GET. Leitura que falha nao apaga nem muda nada: a campanha cuja lista
 * de itens falhou fica com os candidatos de antes. Nunca lanca.
 *
 * @returns {Promise<number>} quantas campanhas gravou (0 quando ainda nao deu a hora, ou quando o ML falhou)
 */
export async function lerCampanhasDaConta({ ml, agora = new Date(), forcar = false } = {}) {
  try {
    const linha = await prisma.rotinaDoWorker.findUnique({ where: { id: ROTINA_DAS_CAMPANHAS }, select: { dados: true } });
    const ultima = instante(linha?.dados?.lidoEm);
    if (!forcar && ultima !== null && agora.getTime() - ultima < HORA_MS) return 0;

    const eu = await ml.usuarioId();
    const resposta = await ml.get(`/seller-promotions/users/${encodeURIComponent(String(eu))}`, { app_version: "v2" });
    if (!resposta?.ok) throw new Error(`HTTP ${resposta?.status ?? "?"} nas campanhas da conta`);
    const campanhas = Array.isArray(resposta.dados) ? resposta.dados : Array.isArray(resposta.dados?.results) ? resposta.dados.results : null;
    if (!campanhas) throw new Error("Resposta sem lista de campanhas");

    const anuncios = await prisma.anuncio.findMany({
      where: { canal: "MERCADO_LIVRE", status: "PUBLICADO", idExterno: { not: null }, produto: { conferido: true, servico: false, insumo: false } },
      select: { id: true, produtoId: true, idExterno: true },
    });
    const doRise = new Map(anuncios.map((a) => [String(a.idExterno), { anuncioId: a.id, produtoId: a.produtoId }]));

    let gravadas = 0;
    let falhas = 0;
    for (const campanha of campanhas) {
      if (!campanha?.id || !campanha?.type) continue;
      const id = String(campanha.id);
      const viva = SITUACOES_VIVAS.includes(campanha.status);
      let candidatos;
      if (viva) {
        try {
          candidatos = await candidatosDaCampanha(ml, campanha, doRise);
        } catch (erro) {
          falhas += 1;
          console.error("[promocoes espelho] campanha", id, erro?.message ?? erro);
          if (PARA_A_RODADA.has(erro?.status)) break; // 401/429: insistir nas outras so piora; a proxima rodada tenta de novo
          continue; // fica como estava
        }
      } else {
        candidatos = []; // campanha que acabou nao convida mais
      }
      const dados = {
        tipo: String(campanha.type),
        nome: String(campanha.name ?? campanha.type),
        inicio: instante(campanha.start_date) === null ? null : new Date(campanha.start_date),
        fim: instante(campanha.finish_date) === null ? null : new Date(campanha.finish_date),
        situacao: String(campanha.status ?? ""),
        candidatos,
        lidoEm: agora,
      };
      await prisma.campanhaML.upsert({ where: { id }, create: { id, ...dados }, update: dados });
      gravadas += 1;
    }
    // So marca a hora com a leitura inteira: com falha, a proxima rodada tenta de novo.
    if (falhas === 0) {
      await prisma.rotinaDoWorker.upsert({
        where: { id: ROTINA_DAS_CAMPANHAS },
        create: { id: ROTINA_DAS_CAMPANHAS, ultimaOkEm: agora, dados: { lidoEm: agora.toISOString() } },
        update: { ultimaOkEm: agora, dados: { lidoEm: agora.toISOString() } },
      });
    }
    return gravadas;
  } catch (erro) {
    console.error("[promocoes espelho] campanhas da conta:", erro?.message ?? erro);
    return 0;
  }
}
