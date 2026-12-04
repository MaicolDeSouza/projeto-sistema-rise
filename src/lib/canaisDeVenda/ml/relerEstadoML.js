import { clienteBling } from "@/lib/blingSync/cliente";
import { lerSaldosDoBling } from "@/lib/blingSync/saldos";
import { prisma } from "@/lib/db";

import { espelharPromocoesDoAnuncio, lerCampanhasDaConta } from "@/lib/promocoes/espelhoML";

import { gravarPublicacao } from "./banco";
import { clienteML } from "./cliente";
import { seguirCatalogoDosAnuncios } from "./concorrentes";
import { conferirFiscalNoML, planoFiscalDoAnuncio } from "./fiscalNoML";
import { ETIQUETA_DE_PENALIDADE, catalogoDoItem, estadoDoItem, estadoMudou, seguidasComDiferenca, situacaoDoEstado } from "./estadoNoML";

/**
 * Releitura do estado dos anuncios no ML (pedido do dono em 24/10/2026, opcao 1): o worker, de hora em hora, le o
 * `status` e o `sub_status` de TODOS os anuncios que o Rise publicou (os 1.007 antigos da conta ficam de fora, decisao do
 * dono), 20 por chamada (`/items/bulk`: o `/items?ids=` sai em 25/10/2026; medido no 100107 no mesmo dia). So GET.
 *
 * Grava `dados.publicacao.estadoML` e a `situacaoCanal` SO quando algo mudou: a lista de anuncios ordena pelo
 * `atualizadoEm`, e reescrever todo hora a embaralharia. Encerrado no Rise nao e relido (e o fim). 401 ou 429 param a
 * rodada (a proxima hora tenta de novo); item que nao responde conta como falha e fica como estava. Nunca lanca.
 */

const POR_LOTE = 20;
const ESPERA_ENTRE_LOTES_MS = 300;
const PARA_A_RODADA = new Set([401, 429]);
// O catalogo (25/10/2026): o `catalog_product_id` do item e os anuncios de catalogo ligados a ele (`item_relations`).
// As etiquetas (09/11/2026): a penalidade de moderacao (`moderation_penalty`) so aparece ali, com o `sub_status` vazio.
const CAMPOS = "body.id,body.status,body.sub_status,body.available_quantity,body.sold_quantity,body.catalog_product_id,body.catalog_listing,body.item_relations,body.tags";

/**
 * O motivo da penalidade do ML (09/11/2026, medido no MLB5310914312: "Não tem vendas há muito tempo."), a infracao mais
 * recente do item. Uma leitura so quando a etiqueta aparece (o motivo gravado e reaproveitado). Falha devolve null: o texto
 * fica "penalidade do ML" e a proxima hora tenta de novo.
 */
async function motivoDaPenalidade(cliente, itemId) {
  try {
    const eu = await cliente.usuarioId();
    const resposta = await cliente.get(`/moderations/infractions/${encodeURIComponent(String(eu))}`, { related_item_id: itemId });
    if (!resposta?.ok) return null;
    const infracoes = Array.isArray(resposta.dados?.infractions) ? resposta.dados.infractions : [];
    const recente = [...infracoes].sort((a, b) => String(b?.date_created ?? "").localeCompare(String(a?.date_created ?? "")))[0];
    return typeof recente?.reason === "string" && recente.reason.trim() ? recente.reason.trim() : null;
  } catch {
    return null;
  }
}
const CAMPOS_DOS_LIGADOS = "body.id,body.status,body.catalog_listing,body.catalog_product_id";

// Codigos por chamada de saldos no Bling (o mesmo lote de `saldos.js`: o limite e o tamanho da URL).
const KITS_POR_LEITURA = 100;

/**
 * O saldo, no Bling, dos kits montados no editor (pedido do dono em 25/10/2026): o Publicar cria o kit de composicao no
 * Bling (`composicao.blingProdutoId`), mas o Rise nao guarda o saldo dele (nao e um Produto). Lido aqui, pelo codigo do
 * kit, so quando ha kit na rodada. Pelo id do kit no Bling quando veio, senao pelo codigo (sem caixa). Falha do Bling
 * deixa os kits sem comparar nesta hora (nunca derruba a rodada).
 * @returns {Promise<Map<string, number>>} anuncioId -> saldo do kit no Bling
 */
async function saldosDosKits(kits, bling) {
  const resultado = new Map();
  if (kits.length === 0) return resultado;
  const cliente = bling ?? clienteBling();
  const codigos = [...new Set(kits.map((anuncio) => String(anuncio.dados.composicao.codigo).trim()).filter(Boolean))];
  const porId = new Map();
  const porCodigo = new Map();
  for (let inicio = 0; inicio < codigos.length; inicio += KITS_POR_LEITURA) {
    const lido = await lerSaldosDoBling(cliente, codigos.slice(inicio, inicio + KITS_POR_LEITURA)).catch(() => ({ ok: false }));
    if (!lido.ok) continue;
    for (const item of lido.itens) {
      if (typeof item.saldo !== "number") continue;
      if (item.id !== null) porId.set(String(item.id), item.saldo);
      porCodigo.set(item.codigo.toLowerCase(), item.saldo);
    }
  }
  for (const anuncio of kits) {
    const { codigo, blingProdutoId } = anuncio.dados.composicao;
    const saldo = (blingProdutoId ? porId.get(String(blingProdutoId)) : undefined) ?? porCodigo.get(String(codigo).trim().toLowerCase());
    if (typeof saldo === "number") resultado.set(anuncio.id, saldo);
  }
  return resultado;
}

/** O nome do catalogo (`/products/{id}`), lido so quando o catalogo do anuncio muda; falha deixa so o id. */
async function nomeDoCatalogo(cliente, id, nomes) {
  if (!nomes.has(id)) {
    const resposta = await cliente.get(`/products/${encodeURIComponent(id)}`).catch(() => null);
    nomes.set(id, resposta?.ok && typeof resposta.dados?.name === "string" ? resposta.dados.name : "");
  }
  return nomes.get(id);
}

const esperar = (ms) => (ms > 0 ? new Promise((resolver) => setTimeout(resolver, ms)) : Promise.resolve());

// O apto a faturar (pedido do dono em 11/11/2026, opcao 1): o aviso "ainda nao marcou como apto a faturar" saia na janela do
// Sincronizar segundos depois de o Rise cadastrar os dados fiscais, antes de o ML processar. Agora o worker pergunta de hora em
// hora (`/can_invoice/items/{id}`, um item por chamada: nao ha lote) e grava `publicacao.fatura = { apto, naoAptoDesde }` so
// quando muda; o "!" vem depois de `HORAS_PARA_AVISAR_FATURA` (estadoNoML.js). O apto e relido uma vez por dia (memoria do
// processo: o worker reiniciado rele todos uma vez), o nao apto a cada rodada.
const RELER_APTO_MS = 24 * 60 * 60 * 1000;
const aptoLidoEm = new Map();

/** `true`/`false` pelo ML; o 404 e o item sem dados fiscais (medido em 05/11/2026 no 170102), que o ML nao fatura. */
async function lerApto(cliente, itemId) {
  const resposta = await cliente.get(`/can_invoice/items/${encodeURIComponent(itemId)}`);
  if (resposta?.ok) return { apto: resposta.dados?.status === true };
  if (resposta?.status === 404) return { apto: false };
  return { status: resposta?.status ?? null };
}

async function conferirFaturamento(cliente, anuncios, { agora, espera }) {
  const resultado = { conferidos: 0, mudaram: 0, falhas: 0 };
  let primeira = true;
  for (const anuncio of anuncios) {
    const anterior = anuncio.dados?.publicacao?.fatura ?? null;
    if (anterior?.apto === true && agora.getTime() - (aptoLidoEm.get(anuncio.id) ?? 0) < RELER_APTO_MS) continue;
    if (!primeira) await esperar(Math.min(espera, 200));
    primeira = false;
    let lido;
    try {
      lido = await lerApto(cliente, anuncio.idExterno);
    } catch (erro) {
      lido = { status: erro?.status ?? null };
    }
    if (PARA_A_RODADA.has(lido.status)) return { ...resultado, parou: `HTTP ${lido.status}` };
    resultado.conferidos += 1;
    if (typeof lido.apto !== "boolean") {
      resultado.falhas += 1;
      continue;
    }
    if (lido.apto) aptoLidoEm.set(anuncio.id, agora.getTime());
    if (anterior?.apto === lido.apto) continue;
    const fatura = { apto: lido.apto, naoAptoDesde: lido.apto ? null : agora.toISOString() };
    try {
      await gravarPublicacao(anuncio.id, { fatura });
      resultado.mudaram += 1;
    } catch (erro) {
      console.error("[ml estado] gravar o faturamento:", erro?.message ?? erro);
      resultado.falhas += 1;
    }
  }
  return resultado;
}

/*
  OS DADOS FISCAIS NO ML x NO RISE (pedido do dono em 22/11/2026, opcao 1: o NCM do 100209 mudou pela NF e o anuncio seguiu com
  o antigo, sem "!"). Le `/items/fiscal_information/{sku}` de cada SKU do plano e grava `publicacao.fiscal = { igual,
  diferencas, em }` SO quando o resultado muda (reescrever toda hora embaralharia a lista). Para nao ler o ML a toa, cada anuncio
  so e relido quando o plano do Rise mudou (assinatura na memoria do processo) ou uma vez por dia; o worker reiniciado rele todos.
  Plano com problema no Rise (sem NCM) nao e comparado: o editor ja aponta o que falta.
*/
const RELER_FISCAL_MS = 24 * 60 * 60 * 1000;
const fiscalLido = new Map();

async function conferirFiscal(cliente, anuncios, { agora, espera }) {
  const resultado = { conferidos: 0, mudaram: 0, falhas: 0 };
  let primeira = true;
  for (const anuncio of anuncios) {
    // Pelo titulo do ANUNCIO (a coluna `titulo`), o mesmo que o Sincronizar manda (`planoFiscalDoAnuncio`, 01/12/2026).
    const plano = await planoFiscalDoAnuncio(anuncio).catch(() => null);
    if (!plano?.ok) continue;
    const assinatura = JSON.stringify(plano.corpos);
    const lido = fiscalLido.get(anuncio.id);
    if (lido?.assinatura === assinatura && agora.getTime() - lido.em < RELER_FISCAL_MS) continue;
    if (!primeira) await esperar(Math.min(espera, 200));
    primeira = false;
    const conferido = await conferirFiscalNoML(cliente, plano);
    if (PARA_A_RODADA.has(conferido.status)) return { ...resultado, parou: `HTTP ${conferido.status}` };
    resultado.conferidos += 1;
    if (!conferido.ok) {
      resultado.falhas += 1;
      continue;
    }
    fiscalLido.set(anuncio.id, { assinatura, em: agora.getTime() });
    const anterior = anuncio.dados?.publicacao?.fiscal ?? null;
    const igual = conferido.diferencas.length === 0;
    if (anterior ? anterior.igual === igual && JSON.stringify(anterior.diferencas ?? []) === JSON.stringify(conferido.diferencas) : igual) continue;
    try {
      await gravarPublicacao(anuncio.id, { fiscal: { igual, diferencas: conferido.diferencas, em: agora.toISOString() } });
      resultado.mudaram += 1;
    } catch (erro) {
      console.error("[ml estado] gravar o fiscal:", erro?.message ?? erro);
      resultado.falhas += 1;
    }
  }
  return resultado;
}


/*
  O ESPELHO DAS PROMOCOES DO ML (Central de promocoes, 04/12/2026): so anuncio de produto Conferido (nem Servico nem Insumo).
  So GET no ML. A falha de UM anuncio so vai para o log: nada muda nele e a releitura segue; 401/429 param a rodada.
*/
async function espelharPromocoes(cliente, anuncios, { agora, espera }) {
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
 * @param {{ ml?, agora?: Date, anuncioIds?: string[], espera?: number }} [opcoes] `anuncioIds` limita a rodada (o teste).
 * @returns {Promise<{ conferidos: number, mudaram: number, falhas: number, parou?: string }>}
 */
export async function relerEstadosML({ ml, bling, agora = new Date(), anuncioIds, espera = ESPERA_ENTRE_LOTES_MS, seguirCatalogo = true, espelharPromocoes: comEspelho = true } = {}) {
  const resultado = { conferidos: 0, mudaram: 0, falhas: 0 };
  let anuncios;
  try {
    anuncios = await prisma.anuncio.findMany({
      where: {
        canal: "MERCADO_LIVRE",
        status: "PUBLICADO",
        idExterno: { not: null },
        situacaoCanal: { not: "ENCERRADA" },
        ...(Array.isArray(anuncioIds) ? { id: { in: anuncioIds } } : {}),
      },
      // `titulo`: o plano fiscal do kit sai dele (o "!" fiscal).
      select: { id: true, produtoId: true, titulo: true, idExterno: true, situacaoCanal: true, dados: true, produto: { select: { blingSaldo: true, conferido: true, servico: true, insumo: true } } },
      orderBy: { id: "asc" },
    });
  } catch (erro) {
    console.error("[ml estado] leitura:", erro?.message ?? erro);
    return { ...resultado, falhas: 1 };
  }
  if (anuncios.length === 0) return resultado;
  const cliente = ml ?? clienteML();
  const saldosDeKit = await saldosDosKits(anuncios.filter((anuncio) => anuncio.dados?.composicao?.codigo), bling);
  const nomes = new Map();
  // Os produtos com anuncio num catalogo: no fim, o Rise passa a acompanhar esse catalogo se ainda nao acompanha (26/10/2026).
  const produtosEmCatalogo = new Set();

  for (let inicio = 0; inicio < anuncios.length; inicio += POR_LOTE) {
    if (inicio > 0) await esperar(espera);
    const lote = anuncios.slice(inicio, inicio + POR_LOTE);
    let resposta;
    try {
      resposta = await cliente.get("/items/bulk", { ids: lote.map((anuncio) => anuncio.idExterno).join(","), attributes: CAMPOS });
    } catch (erro) {
      if (PARA_A_RODADA.has(erro?.status)) return { ...resultado, parou: `HTTP ${erro.status}` };
      resultado.conferidos += lote.length;
      resultado.falhas += lote.length;
      continue;
    }
    if (!resposta?.ok) {
      if (PARA_A_RODADA.has(resposta?.status)) return { ...resultado, parou: `HTTP ${resposta.status}` };
      resultado.conferidos += lote.length;
      resultado.falhas += lote.length;
      continue;
    }
    // Com `attributes`, o ML devolve so o `body` de quem respondeu; quem nao respondeu vem com `status_code` e sem `body`.
    const porId = new Map((Array.isArray(resposta.dados) ? resposta.dados : []).filter((linha) => linha?.body?.id).map((linha) => [String(linha.body.id), linha.body]));
    // Os anuncios de catalogo ligados (o jeito antigo do ML), numa chamada so para o lote. Falha deixa o catalogo como estava.
    const idsLigados = [...new Set([...porId.values()].flatMap((item) => (Array.isArray(item.item_relations) ? item.item_relations : []).map((relacao) => String(relacao?.id ?? ""))).filter(Boolean))];
    let ligados = [];
    let ligadosFalharam = false;
    if (idsLigados.length) {
      const lidos = await cliente.get("/items/bulk", { ids: idsLigados.slice(0, POR_LOTE).join(","), attributes: CAMPOS_DOS_LIGADOS }).catch((erro) => ({ ok: false, status: erro?.status }));
      if (PARA_A_RODADA.has(lidos?.status)) return { ...resultado, parou: `HTTP ${lidos.status}` };
      if (lidos?.ok && Array.isArray(lidos.dados)) ligados = lidos.dados.map((linha) => linha?.body).filter(Boolean);
      else ligadosFalharam = true;
    }
    for (const anuncio of lote) {
      resultado.conferidos += 1;
      const item = porId.get(anuncio.idExterno);
      if (!item) {
        resultado.falhas += 1;
        continue;
      }
      const novo = estadoDoItem(item);
      const anterior = anuncio.dados?.publicacao?.estadoML ?? null;
      // A penalidade do ML: o motivo ja gravado vale enquanto a etiqueta continuar; sem ele, le a infracao (uma vez).
      const penalizado = novo.etiquetas.includes(ETIQUETA_DE_PENALIDADE);
      const motivo = penalizado ? (anterior?.motivo ?? (await motivoDaPenalidade(cliente, anuncio.idExterno))) : null;
      if (motivo) novo.motivo = motivo;
      const situacao = situacaoDoEstado(novo.status);
      // Estoque x Bling (25/10/2026): o saldo do produto do anuncio, ou, no kit montado no editor, o do KIT no Bling (lido
      // acima). Conta as leituras SEGUIDAS com diferenca; o "!" vem com 2.
      const blingSaldo = anuncio.dados?.composicao ? (saldosDeKit.get(anuncio.id) ?? null) : (anuncio.produto?.blingSaldo ?? null);
      const estoqueBling = typeof blingSaldo === "number" ? Math.max(0, blingSaldo) : null;
      const seguidas = seguidasComDiferenca(anterior?.estoqueDiferenteSeguidas, novo.estoque, estoqueBling);
      const mudou = estadoMudou(anterior, novo);
      // O catalogo (pedido do dono em 25/10/2026, opcao 1). `anterior.catalogo` ausente = nunca lido. Anuncio que esta num
      // catalogo e nunca teve aviso (a 1a leitura, ou os que o deploy de 25/10 so registrou) ganha o aviso "esta no catalogo"
      // (`inicial`): o dono quer conferir todo catalogo em que o anuncio esta, e o 100111, publicado ja no catalogo, nao
      // acendeu nada. Fora do catalogo na 1a leitura nao avisa.
      const catalogoAnterior = anterior?.catalogo;
      const proprioNoCatalogo = item.catalog_listing === true && Boolean(item.catalog_product_id);
      const lidoSemLigados = ligadosFalharam && !proprioNoCatalogo && (item.item_relations ?? []).length > 0;
      // SEM ESTOQUE o ML tira o anuncio do catalogo e o devolve quando o estoque volta (pedido do dono em 22/11/2026: "saiu
      // por falta de estoque, nesse caso nao precisa mostrar o !"). Fora do catalogo e sem estoque, o catalogo gravado fica
      // como estava (sem aviso); com o estoque de volta, ou ele voltou ao mesmo catalogo (nada muda) ou saiu de verdade.
      const semEstoqueNoML = novo.estoque === 0 || novo.subStatus.includes("out_of_stock");
      const saiuSemEstoque = semEstoqueNoML && !lidoSemLigados && Boolean(catalogoAnterior?.id) && !catalogoDoItem(item, ligados);
      const semLeitura = lidoSemLigados || saiuSemEstoque;
      const catalogoId = semLeitura ? (catalogoAnterior?.id ?? null) : catalogoDoItem(item, ligados);
      // Correcao da regra (26/10/2026): o catalogo gravado antes era so o produto que o ML IDENTIFICOU (`catalog_listing:
      // false`), e o anuncio nunca concorreu nele. Sai sem aviso de "saiu do catalogo", e o aviso que apontava para ele some.
      const soIdentificado = !semLeitura && !catalogoId && Boolean(catalogoAnterior?.id) && catalogoAnterior.id === item.catalog_product_id;
      let catalogo = catalogoAnterior;
      if (!semLeitura && (catalogoAnterior === undefined || (catalogoAnterior?.id ?? null) !== catalogoId)) {
        catalogo = catalogoId ? { id: catalogoId, nome: await nomeDoCatalogo(cliente, catalogoId, nomes) } : null;
      }
      const catalogoMudou = !soIdentificado && catalogoAnterior !== undefined && (catalogoAnterior?.id ?? null) !== (catalogo?.id ?? null);
      if (catalogo?.id) produtosEmCatalogo.add(anuncio.produtoId);
      const inicial = !catalogoMudou && Boolean(catalogo) && !anterior?.catalogoAviso;
      let catalogoAviso = anterior?.catalogoAviso ?? null;
      if (soIdentificado && catalogoAviso?.para?.id === catalogoAnterior.id) catalogoAviso = null;
      if (catalogoMudou) catalogoAviso = { de: catalogoAnterior, para: catalogo, em: agora.toISOString(), visto: false };
      else if (inicial) catalogoAviso = { de: null, para: catalogo, em: agora.toISOString(), visto: false, inicial: true };
      // O "saiu do catalogo" ja gravado de um anuncio que esta SEM estoque (antes desta regra): o aviso some e o catalogo de
      // antes volta a ser o gravado, para a volta do estoque ser comparada com ele.
      let desfezSaidaSemEstoque = false;
      if (semEstoqueNoML && !catalogo?.id && catalogoAviso && !catalogoAviso.visto && !catalogoAviso.para && catalogoAviso.de?.id) {
        catalogo = catalogoAviso.de;
        catalogoAviso = null;
        desfezSaidaSemEstoque = true;
      }
      const gravarCatalogo = catalogoMudou || inicial || soIdentificado || desfezSaidaSemEstoque || (catalogoAnterior === undefined && catalogo !== undefined);
      if (!mudou && !gravarCatalogo && situacao === anuncio.situacaoCanal && seguidas === (anterior?.estoqueDiferenteSeguidas ?? 0) && estoqueBling === (anterior?.estoqueBling ?? null)) continue;
      try {
        const desde = mudou || !anterior?.desde ? agora.toISOString() : anterior.desde;
        await gravarPublicacao(anuncio.id, { estadoML: { ...novo, estoqueBling, estoqueDiferenteSeguidas: seguidas, desde, ...(catalogo !== undefined ? { catalogo } : {}), catalogoAviso }, statusML: novo.status }, { situacaoCanal: situacao });
        resultado.mudaram += 1;
      } catch (erro) {
        console.error("[ml estado] gravar:", erro?.message ?? erro);
        resultado.falhas += 1;
      }
    }
  }
  // A busca de catalogo saiu do editor (26/10/2026): o Rise segue sozinho o catalogo em que o anuncio esta. Uma falha
  // (ML, banco) fica no log e nao muda o resultado do estado.
  // `seguirCatalogo: false`: quem chama decide se acompanha (a busca da aba Catalogo, pela permissao de quem a abriu).
  for (const produtoId of seguirCatalogo ? produtosEmCatalogo : []) {
    const seguido = await seguirCatalogoDosAnuncios(cliente, produtoId, { agora }).catch((erro) => ({ erro: erro?.message ?? String(erro) }));
    if (seguido.erro) console.error("[ml estado] acompanhar o catalogo:", seguido.erro);
  }
  // O apto a faturar, depois do estado (a falha dele nao derruba o estado ja gravado). `faturamento` vai a parte no resultado:
  // `mudaram` continua sendo so o estado.
  resultado.faturamento = await conferirFaturamento(cliente, anuncios, { agora, espera }).catch((erro) => ({ conferidos: 0, mudaram: 0, falhas: 1, erro: erro?.message ?? String(erro) }));
  resultado.fiscal = await conferirFiscal(cliente, anuncios, { agora, espera }).catch((erro) => ({ conferidos: 0, mudaram: 0, falhas: 1, erro: erro?.message ?? String(erro) }));
  // O espelho das promocoes (so leitura) e as campanhas da conta (uma vez por hora; releitura de um anuncio so nao as le).
  if (comEspelho) {
    resultado.promocoes = await espelharPromocoes(cliente, anuncios, { agora, espera }).catch((erro) => ({ conferidos: 0, mudaram: 0, falhas: 1, erro: erro?.message ?? String(erro) }));
    if (!Array.isArray(anuncioIds)) resultado.campanhas = await lerCampanhasDaConta({ ml: cliente, agora }).catch(() => 0);
  }
  return resultado;
}
