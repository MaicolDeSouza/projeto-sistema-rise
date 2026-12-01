/**
 * Envio dos dados fiscais do anuncio ao Mercado Livre (05/11/2026; as regras puras estao em `dadosFiscais.js`). Usado pelo
 * Publicar (etapa "fiscal", o anuncio nasce com eles), pelo botao "Enviar dados fiscais" do editor e pelo ajuste dos
 * anuncios que o Rise ja publicou (`scripts/ml-dados-fiscais.js`; os de fora do Rise nao sao mexidos, decisao do dono). Recebe o cliente do ML por parametro (o teste passa o falso).
 *
 * Ordem, cada passo lendo antes de escrever (repetir nao duplica nada):
 *  1. cada SKU do plano (as pecas do kit antes do kit): `GET /items/fiscal_information/{sku}`; 404 cria (`POST`), diferente
 *     corrige (`PUT`), igual nao mexe. O mesmo SKU pode estar em varios anuncios: os dados sao do produto;
 *  2. o vinculo do SKU ao anuncio: `GET /items/{id}/fiscal_information/detail`; sem vinculo (ou com outro SKU),
 *     `POST /items/fiscal_information/items`;
 *  3. `GET /can_invoice/items/{id}`: o que o ML diz no fim ("pode faturar").
 * Medido na conta em 05/11/2026: o 940502 (cadastrado a mao) responde 200 nos tres; o 170102 (ESP32) responde 404.
 */

import { prisma } from "@/lib/db";
import { planoFiscal, fiscalIgual, mesclarComML, diferencasFiscais, donoDoTituloFiscal } from "./dadosFiscais";
import { faturaDepoisDoEnvio } from "./estadoNoML";
import { textoDaRecusaML } from "./respostas";

const CAMPOS_DO_PRODUTO = { id: true, sku: true, tituloBase: true, tipo: true, ncm: true, cest: true, origem: true, tipoProducao: true, ean: true, pesoKg: true, custo: true, precoVenda: true };

const textoDe = (erro) => erro?.message ?? String(erro);

/**
 * O titulo que vai na nota de um codigo de kit do ML. O cadastro fiscal do ML e UM por codigo, entao todos os anuncios do
 * Rise com o mesmo codigo usam o titulo do anuncio DONO dele (`donoDoTituloFiscal`, 01/12/2026). Concorrem os publicados e
 * nao encerrados com esse codigo e o proprio anuncio (`anuncioId`), que pode ainda nao estar publicado (o Publicar) e vale
 * pelo titulo e pelo tipo que a tela tem agora. Sem candidato, o titulo recebido.
 */
async function tituloDaNotaDoKit(rascunho, anuncioId) {
  const proprio = String(rascunho.titulo ?? "").trim();
  const codigo = String(rascunho.composicao?.codigo ?? "").trim();
  if (!codigo) return proprio;
  const linhas = await prisma.anuncio.findMany({
    where: {
      canal: "MERCADO_LIVRE",
      dados: { path: ["composicao", "codigo"], equals: codigo },
      OR: [{ status: "PUBLICADO", idExterno: { not: null }, situacaoCanal: { not: "ENCERRADA" } }, ...(anuncioId ? [{ id: anuncioId }] : [])],
    },
    select: { id: true, titulo: true, criadoEm: true, dados: true },
  });
  const candidatos = linhas.map((linha) => {
    const eOProprio = Boolean(anuncioId) && linha.id === anuncioId;
    return {
      id: linha.id,
      titulo: eOProprio ? proprio : linha.titulo,
      tipoAnuncio: (eOProprio ? rascunho.tipoAnuncio : null) ?? linha.dados?.tipoAnuncio,
      reaproveitado: Boolean(linha.dados?.publicacao?.reaproveitado),
      criadoEm: linha.criadoEm,
    };
  });
  // O anuncio que o banco ainda nao tem com este codigo (o Salvar e o Publicar chegam juntos): concorre como anuncio do Rise.
  if (anuncioId && !candidatos.some((candidato) => candidato.id === anuncioId)) {
    candidatos.push({ id: anuncioId, titulo: proprio, tipoAnuncio: rascunho.tipoAnuncio, reaproveitado: false, criadoEm: new Date() });
  }
  return String(donoDoTituloFiscal(candidatos)?.titulo ?? "").trim() || proprio;
}

/**
 * O plano fiscal de um anuncio do Rise a partir do rascunho: kit do ML (`composicao`) e produto com composicao do cadastro =
 * UM item com o titulo do kit (desde 06/11/2026; ver `corpoFiscalDoKit`); produto simples = single. `anuncioId` e o anuncio
 * do rascunho, para ele concorrer a dono do titulo da nota mesmo antes de publicado (`tituloDaNotaDoKit`).
 */
export async function planoFiscalDoRascunho(rascunho, { anuncioId = null } = {}) {
  if (rascunho?.composicao) {
    const itens = (rascunho.composicao.itens ?? []).filter((item) => item?.produtoId);
    const produtos = await prisma.produto.findMany({ where: { id: { in: itens.map((item) => item.produtoId) } }, select: CAMPOS_DO_PRODUTO });
    const porId = new Map(produtos.map((produto) => [produto.id, produto]));
    const principal = porId.get(rascunho.produtoId);
    return planoFiscal({
      sku: rascunho.composicao.codigo,
      titulo: (await tituloDaNotaDoKit(rascunho, anuncioId)) || principal?.tituloBase,
      pecas: itens.map((item) => ({ produto: porId.get(item.produtoId), quantidade: Number(item.quantidade) })),
    });
  }
  return planoFiscalDoProduto({ id: rascunho?.produtoId });
}

/**
 * O plano fiscal de um anuncio GRAVADO (a linha do banco, com `id`, `produtoId`, `titulo` e `dados`). O titulo e o da COLUNA
 * `titulo`: o Salvar nunca o grava em `dados`. De 05/11 a 01/12/2026 quem conferia lia `dados.titulo` (sempre vazio) e caia
 * no nome do produto, enquanto o Sincronizar mandava o titulo do anuncio: no kit de titulo proprio (o 900204_20) o "!"
 * fiscal voltava a cada releitura e o Sincronizar respondia "ja estavam no ML". Todo leitor passa por aqui.
 */
export function planoFiscalDoAnuncio(anuncio) {
  return planoFiscalDoRascunho(
    { produtoId: anuncio?.produtoId, titulo: anuncio?.titulo, tipoAnuncio: anuncio?.dados?.tipoAnuncio, composicao: anuncio?.dados?.composicao ?? null },
    { anuncioId: anuncio?.id ?? null },
  );
}

/** O plano fiscal de um produto do Rise, pelo id ou pelo SKU. Produto com composicao vira um item so, pelas pecas dele. */
export async function planoFiscalDoProduto({ id = null, sku = null }) {
  const where = id ? { id } : sku ? { sku } : null;
  const produto = where
    ? await prisma.produto.findUnique({
        where,
        select: { ...CAMPOS_DO_PRODUTO, componentes: { orderBy: { ordem: "asc" }, select: { quantidade: true, componente: { select: CAMPOS_DO_PRODUTO } } } },
      })
    : null;
  if (!produto) return { ok: false, sku: sku ?? "", corpos: [], problemas: [sku ? `O produto ${sku} não está cadastrado no Rise.` : "O produto não está cadastrado no Rise."] };
  if (produto.tipo === "COMPOSICAO") {
    return planoFiscal({ sku: produto.sku, titulo: produto.tituloBase, pecas: produto.componentes.map((c) => ({ produto: c.componente, quantidade: c.quantidade })) });
  }
  return planoFiscal({ sku: produto.sku, produto });
}

/**
 * O plano de um SKU: o produto do Rise com esse codigo, ou o kit do ML gravado num anuncio do Rise com esse codigo de kit.
 * So o que o Rise conhece: anuncio de fora do Rise nao e mexido (decisao do dono em 05/11/2026).
 */
export async function planoFiscalDoSku(sku) {
  const codigo = String(sku ?? "").trim();
  if (!codigo) return { ok: false, sku: "", corpos: [], problemas: ["Anúncio sem SKU no Mercado Livre."] };
  const produto = await prisma.produto.findUnique({ where: { sku: codigo }, select: { id: true } });
  if (produto) return planoFiscalDoProduto({ id: produto.id });
  const anuncio = await prisma.anuncio.findFirst({
    where: { canal: "MERCADO_LIVRE", dados: { path: ["composicao", "codigo"], equals: codigo } },
    select: { produtoId: true, titulo: true, dados: true },
  });
  // Sem o `id`: pelo codigo, quem decide o titulo da nota sao os anuncios publicados (um rascunho achado aqui nao concorre).
  if (anuncio?.dados?.composicao) return planoFiscalDoAnuncio(anuncio);
  return { ok: false, sku: codigo, corpos: [], problemas: [`O SKU ${codigo} não é produto nem kit do Rise.`] };
}

/** Le os dados fiscais do SKU no ML: `{ ok, existe, dados }` ou `{ ok: false, erro }`. */
async function lerSku(ml, sku) {
  const resposta = await ml.get(`/items/fiscal_information/${encodeURIComponent(sku)}`);
  if (resposta?.ok) return { ok: true, existe: true, dados: resposta.dados };
  if (resposta?.status === 404) return { ok: true, existe: false, dados: null };
  return { ok: false, erro: textoDaRecusaML(resposta, `a leitura dos dados fiscais do SKU ${sku}`) };
}

/** Cria ou corrige um SKU. Devolve `{ ok, acao: "criado"|"corrigido"|"igual", erro? }`. `simular`: so le. */
async function garantirSku(ml, corpoDoRise, simular, { comTitulo = false } = {}) {
  const lido = await lerSku(ml, corpoDoRise.sku);
  if (!lido.ok) return lido;
  const corpo = mesclarComML(lido.dados, corpoDoRise);
  if (lido.existe && fiscalIgual(lido.dados, corpo, { comTitulo })) return { ok: true, acao: "igual" };
  if (simular) return { ok: true, acao: lido.existe ? "corrigido" : "criado" };
  if (!lido.existe) {
    const resposta = await ml.post("/items/fiscal_information", corpo);
    return resposta?.ok ? { ok: true, acao: "criado" } : { ok: false, erro: textoDaRecusaML(resposta, `os dados fiscais do SKU ${corpo.sku}`) };
  }
  // O PUT leva o corpo inteiro, menos o SKU (que vai no caminho).
  const { sku, ...resto } = corpo;
  const resposta = await ml.put(`/items/fiscal_information/${encodeURIComponent(sku)}`, resto);
  return resposta?.ok ? { ok: true, acao: "corrigido" } : { ok: false, erro: textoDaRecusaML(resposta, `a correção dos dados fiscais do SKU ${sku}`) };
}

/**
 * Garante os dados fiscais de um anuncio publicado no ML. `plano` vem de `planoFiscalDo*`. Nunca lanca.
 * Devolve `{ ok, feitos: string[], podeFaturar: boolean|null, erro? }`; `feitos` diz o que mudou, uma frase por passo.
 */
export async function garantirFiscalNoML(ml, plano, { itemId, simular = false }) {
  const feitos = [];
  if (!plano?.ok) return { ok: false, feitos, podeFaturar: null, erro: (plano?.problemas ?? ["Sem dados fiscais."]).join(" ") };
  try {
    for (const corpo of plano.corpos) {
      const passo = await garantirSku(ml, corpo, simular, { comTitulo: Boolean(plano.kit) });
      if (!passo.ok) return { ok: false, feitos, podeFaturar: null, erro: passo.erro };
      if (passo.acao === "criado") feitos.push(`Dados fiscais do SKU ${corpo.sku} cadastrados.`);
      if (passo.acao === "corrigido") feitos.push(`Dados fiscais do SKU ${corpo.sku} corrigidos.`);
    }

    const detalhe = await ml.get(`/items/${itemId}/fiscal_information/detail`);
    const skuLigado = detalhe?.ok ? String(detalhe.dados?.sku?.sku ?? "") : null;
    if (!detalhe?.ok && detalhe?.status !== 404) return { ok: false, feitos, podeFaturar: null, erro: textoDaRecusaML(detalhe, `a leitura dos dados fiscais do anúncio ${itemId}`) };
    if (skuLigado !== plano.sku && simular) {
      feitos.push(skuLigado ? `Anúncio ${itemId} trocou do SKU ${skuLigado} para o ${plano.sku}.` : `SKU ${plano.sku} vinculado ao anúncio ${itemId}.`);
      return { ok: true, feitos, podeFaturar: null };
    }
    if (skuLigado !== plano.sku) {
      const resposta = await ml.post("/items/fiscal_information/items", { sku: plano.sku, item_id: itemId, variation_id: "" });
      if (!resposta?.ok) return { ok: false, feitos, podeFaturar: null, erro: textoDaRecusaML(resposta, `o vínculo do SKU ${plano.sku} ao anúncio ${itemId}`) };
      feitos.push(skuLigado ? `Anúncio ${itemId} trocou do SKU ${skuLigado} para o ${plano.sku}.` : `SKU ${plano.sku} vinculado ao anúncio ${itemId}.`);
    }

    const fatura = await ml.get(`/can_invoice/items/${itemId}`);
    const podeFaturar = fatura?.ok ? fatura.dados?.status === true : null;
    return { ok: true, feitos, podeFaturar };
  } catch (erro) {
    return { ok: false, feitos, podeFaturar: null, erro: `Falha ao falar com o Mercado Livre: ${textoDe(erro)}` };
  }
}

/** O anuncio do ML do Rise com o MLB e o plano fiscal dele. `{ ok, itemId, plano }` ou `{ ok: false, erro }`. */
export async function anuncioComPlano(anuncioId) {
  const anuncio = await prisma.anuncio.findFirst({ where: { id: anuncioId, canal: "MERCADO_LIVRE" }, select: { produtoId: true, titulo: true, idExterno: true, dados: true } });
  if (!anuncio) return { ok: false, erro: "Anúncio não encontrado." };
  if (!anuncio.idExterno) return { ok: false, erro: "O anúncio ainda não foi publicado: os dados fiscais vão no Publicar." };
  const plano = await planoFiscalDoAnuncio({ ...anuncio, id: anuncioId });
  return { ok: true, itemId: anuncio.idExterno, plano, fatura: anuncio.dados?.publicacao?.fatura ?? null };
}

/** "Enviar dados fiscais" do editor (anuncio ja publicado): garante o SKU e o vinculo. Nunca lanca. */
export async function enviarDadosFiscaisDoAnuncio(anuncioId, { ml }) {
  const alvo = await anuncioComPlano(anuncioId);
  if (!alvo.ok) return alvo;
  try {
    ml.exigirEscrita(alvo.plano.sku);
  } catch (erro) {
    return { ok: false, feitos: [], podeFaturar: null, erro: textoDe(erro) };
  }
  const enviado = await garantirFiscalNoML(ml, alvo.plano, { itemId: alvo.itemId });
  await guardarFaturaDoEnvio(anuncioId, alvo.fatura, enviado.podeFaturar);
  if (enviado.ok) await marcarFiscalEnviado(anuncioId);
  return enviado;
}

/**
 * Compara, so lendo, os dados fiscais de cada SKU do plano no ML com os do Rise (o "!" fiscal do icone, pedido do dono em
 * 22/11/2026, opcao 1). `{ ok: true, diferencas: string[] }` (vazia = igual) ou `{ ok: false, status, erro }`. Nunca lanca.
 */
export async function conferirFiscalNoML(ml, plano) {
  const diferencas = [];
  try {
    for (const corpo of plano.corpos) {
      const lido = await ml.get(`/items/fiscal_information/${encodeURIComponent(corpo.sku)}`);
      if (!lido?.ok && lido?.status !== 404) return { ok: false, status: lido?.status ?? null, erro: textoDaRecusaML(lido, "a leitura dos dados fiscais") };
      const noML = lido?.ok ? lido.dados : null;
      // A mesma mescla do envio: o CEST e o EAN que so o ML tem nao contam como diferenca.
      diferencas.push(...diferencasFiscais(noML, noML ? mesclarComML(noML, corpo) : corpo, { comTitulo: Boolean(plano.kit) }));
    }
    return { ok: true, diferencas };
  } catch (erro) {
    return { ok: false, status: erro?.status ?? null, erro: textoDe(erro) };
  }
}

/** Depois de um envio fiscal que deu certo: o "!" fiscal some na hora (a releitura de hora em hora confirma). So grava se havia aviso. */
export async function marcarFiscalEnviado(anuncioId) {
  try {
    const anuncio = await prisma.anuncio.findUnique({ where: { id: anuncioId }, select: { dados: true } });
    if (anuncio?.dados?.publicacao?.fiscal?.igual !== false) return;
    const { gravarPublicacao } = await import("./banco");
    await gravarPublicacao(anuncioId, { fiscal: { igual: true, diferencas: [], em: new Date().toISOString() } });
  } catch (erro) {
    console.error("[ml fiscal] apagar o aviso fiscal:", erro?.message ?? erro);
  }
}

/**
 * Grava o apto a faturar que o envio leu (11/11/2026): o "!" do "nao apto" some na hora quando o ML ja liberou. Falha so vai
 * ao log: a releitura de hora em hora acerta.
 */
export async function guardarFaturaDoEnvio(anuncioId, anterior, podeFaturar) {
  const fatura = faturaDepoisDoEnvio(anterior, podeFaturar);
  if (!fatura) return;
  try {
    const { gravarPublicacao } = await import("./banco");
    await gravarPublicacao(anuncioId, { fatura });
  } catch (erro) {
    console.error("[ml fiscal] gravar o faturamento:", erro?.message ?? erro);
  }
}

/** A situacao fiscal do anuncio para a aba Status: o que o ML guarda e o que falta no Rise. So le. */
export async function situacaoFiscalDoAnuncio(anuncioId, { ml }) {
  const alvo = await anuncioComPlano(anuncioId);
  if (!alvo.ok) return alvo;
  const lido = await lerFiscalDoAnuncio(ml, alvo.itemId);
  // O que o ML guarda hoje no SKU do anuncio e o que difere do Rise (pedido do dono em 22/11/2026: a linha "Dados fiscais"
  // mostra os dados do ML; o Sincronizar e quem corrige). Falha da leitura so tira esta parte.
  let noML = null;
  let diferencas = [];
  if (alvo.plano.ok) {
    const sku = await ml.get(`/items/fiscal_information/${encodeURIComponent(alvo.plano.sku)}`).catch(() => null);
    const fiscal = sku?.ok ? (sku.dados?.tax_information ?? {}) : null;
    if (fiscal) noML = { ncm: fiscal.ncm ?? null, cest: fiscal.cest ?? null, csosn: fiscal.csosn ?? null, origem: fiscal.origin_detail ?? null, ean: fiscal.ean ?? null };
    const conferido = await conferirFiscalNoML(ml, alvo.plano);
    if (conferido.ok) diferencas = conferido.diferencas;
  }
  return { ...lido, problemas: alvo.plano.problemas ?? [], skuDoRise: alvo.plano.sku, noML, diferencas };
}

/**
 * Le, sem escrever, a situacao fiscal de um anuncio no ML (o editor mostra): `{ ok, ligado, sku, podeFaturar }`.
 */
export async function lerFiscalDoAnuncio(ml, itemId) {
  try {
    const [detalhe, fatura] = [await ml.get(`/items/${itemId}/fiscal_information/detail`), await ml.get(`/can_invoice/items/${itemId}`)];
    if (!detalhe?.ok && detalhe?.status !== 404) return { ok: false, erro: textoDaRecusaML(detalhe, "a leitura dos dados fiscais") };
    return { ok: true, ligado: Boolean(detalhe?.ok), sku: detalhe?.ok ? String(detalhe.dados?.sku?.sku ?? "") : null, podeFaturar: fatura?.ok ? fatura.dados?.status === true : null };
  } catch (erro) {
    return { ok: false, erro: `Falha ao falar com o Mercado Livre: ${textoDe(erro)}` };
  }
}
