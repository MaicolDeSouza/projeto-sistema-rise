import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

import { prisma } from "@/lib/db";
import { NOME_GERADO_DO_ARQUIVO, TIPO_DO_ARQUIVO, prepararArquivo } from "@/lib/propostas/arquivos";

/**
 * Os anexos da venda (pedidos do dono em 24/12/2026): OC do cliente, comprovante de pagamento e diversos. Antes do
 * Confirmar venda o anexo pertence ao registro de trabalho (`rascunhoId`) e some com ele (sair sem confirmar apaga a
 * linha e o arquivo); confirmada a venda, passa a ela (`pedidoId`) e aparece na aba Anexos, onde tambem se anexa e se
 * exclui, em venda de qualquer canal. SO no Rise: nada vai ao Bling nem a nota.
 *
 * Os arquivos moram em dados/vendas-anexos/ com nome gerado (o nome real fica no banco e volta no download). O formato e
 * conferido pelos BYTES, com a mesma regra dos anexos da proposta (`prepararArquivo`): PDF, imagem, planilha, e-mail e
 * texto, ate 20 MB cada.
 */

export const RAIZ_DOS_ANEXOS = path.join(process.cwd(), "dados", "vendas-anexos");
export const GRUPOS_DE_ANEXO = ["OC", "COMPROVANTE", "DIVERSOS"];
const POR_VEZ = 10;
const CAMPOS = { id: true, grupo: true, parcela: true, nomeOriginal: true, tamanho: true, criadoEm: true };

function caminho(nome) {
  if (!NOME_GERADO_DO_ARQUIVO.test(nome ?? "")) throw new Error("Caminho de anexo inválido.");
  return path.join(RAIZ_DOS_ANEXOS, nome);
}

/** O dono do anexo pelo que a tela diz: `{ rascunho: numero }` (venda nova ainda nao confirmada) ou `{ pedido: id }`. */
async function donoDoAnexo({ rascunho = null, pedido = null }) {
  if (pedido) {
    const achado = await prisma.pedidoDeVenda.findUnique({ where: { id: String(pedido) }, select: { id: true } });
    return achado ? { pedidoId: achado.id } : null;
  }
  const achado = await prisma.rascunhoDeVenda.findUnique({ where: { numero: Number(rascunho) || 0 }, select: { id: true, editaPedidoId: true, pedidoId: true, blingPedidoId: true } });
  if (!achado) return null;
  // Na edicao de uma venda que ja existe (e na venda nova ja confirmada) o anexo e da venda, na hora.
  if (achado.editaPedidoId) return { pedidoId: achado.editaPedidoId };
  if (achado.pedidoId) return { pedidoId: achado.pedidoId };
  return { rascunhoId: achado.id };
}

/** Grava os arquivos e as linhas. Um arquivo recusado nao grava nenhum (a mensagem diz qual). */
export async function anexarNaVenda(dono, arquivos, { grupo = "DIVERSOS", parcela = null, quem = null } = {}) {
  const onde = await donoDoAnexo(dono);
  if (!onde) return { ok: false, erro: "Venda não encontrada." };
  const doGrupo = GRUPOS_DE_ANEXO.includes(grupo) ? grupo : "DIVERSOS";
  // O clipe da parcela (25/12/2026): e um comprovante como os outros, que sabe de qual parcela e.
  const daParcela = doGrupo === "COMPROVANTE" && Number.isInteger(Number(parcela)) && Number(parcela) > 0 ? Number(parcela) : null;
  const lista = (arquivos ?? []).filter((a) => a && typeof a.arrayBuffer === "function" && a.size);
  if (!lista.length) return { ok: false, erro: "Nenhum arquivo enviado." };
  if (lista.length > POR_VEZ) return { ok: false, erro: `No máximo ${POR_VEZ} arquivos por vez.` };
  const preparados = [];
  for (const arquivo of lista) {
    const preparado = await prepararArquivo(arquivo, "anexo", { textos: true });
    if (preparado.erro) return { ok: false, erro: preparado.erro };
    preparados.push(preparado);
  }
  await mkdir(RAIZ_DOS_ANEXOS, { recursive: true });
  for (const item of preparados) await writeFile(caminho(item.nome), item.bytes);
  await prisma.anexoDaVenda.createMany({ data: preparados.map((item) => ({ ...onde, grupo: doGrupo, parcela: daParcela, arquivo: item.nome, nomeOriginal: item.nomeOriginal, tamanho: item.tamanho, criadoPor: quem })) });
  return { ok: true, anexos: await anexosDoDono(onde) };
}

const anexosDoDono = (onde) => prisma.anexoDaVenda.findMany({ where: onde, orderBy: { criadoEm: "asc" }, select: CAMPOS });

/** Os anexos de uma venda pronta, e os do registro de trabalho que a criou e ainda nao foram passados a ela. */
export async function anexosDaVenda(pedidoId) {
  return prisma.anexoDaVenda.findMany({ where: { pedidoId: String(pedidoId ?? "") }, orderBy: { criadoEm: "asc" }, select: CAMPOS });
}

export async function anexosDoRascunho(rascunho) {
  const onde = rascunho?.editaPedidoId ? { pedidoId: rascunho.editaPedidoId } : rascunho?.pedidoId ? { pedidoId: rascunho.pedidoId } : { rascunhoId: rascunho?.id ?? "" };
  return anexosDoDono(onde);
}

/** Exclui um anexo do dono informado (o id sozinho nao basta: o anexo tem de ser daquela venda). */
export async function excluirAnexoDaVenda(dono, anexoId) {
  const onde = await donoDoAnexo(dono);
  if (!onde) return { ok: false, erro: "Venda não encontrada." };
  const anexo = await prisma.anexoDaVenda.findFirst({ where: { id: String(anexoId ?? ""), ...onde }, select: { id: true, arquivo: true } });
  if (!anexo) return { ok: false, erro: "Anexo não encontrado." };
  await prisma.anexoDaVenda.delete({ where: { id: anexo.id } });
  await rm(caminho(anexo.arquivo), { force: true });
  return { ok: true, anexos: await anexosDoDono(onde) };
}

/** Confirmada a venda, os anexos do registro de trabalho passam a ela. Repetir e inofensivo. */
export async function passarAnexosParaAVenda(rascunhoId, pedidoId, db = prisma) {
  if (!rascunhoId || !pedidoId) return 0;
  const passados = await db.anexoDaVenda.updateMany({ where: { rascunhoId, pedidoId: null }, data: { pedidoId, rascunhoId: null } });
  return passados.count;
}

/** Antes de apagar um registro de trabalho: os arquivos dos anexos que so ele tem (as linhas saem em cascata). */
export async function apagarArquivosDosAnexosDoRascunho(rascunhoId, db = prisma) {
  if (!rascunhoId) return;
  const anexos = await db.anexoDaVenda.findMany({ where: { rascunhoId, pedidoId: null }, select: { arquivo: true } });
  for (const anexo of anexos) await rm(caminho(anexo.arquivo), { force: true }).catch(() => {});
}

/** Os bytes de um anexo para o download (a rota confere o acesso). */
export async function lerAnexoDaVenda(anexoId) {
  const anexo = await prisma.anexoDaVenda.findUnique({ where: { id: String(anexoId ?? "") } });
  if (!anexo) return null;
  try {
    const bytes = await readFile(caminho(anexo.arquivo));
    return { bytes, nomeOriginal: anexo.nomeOriginal, tipo: TIPO_DO_ARQUIVO[path.extname(anexo.arquivo)] ?? "application/octet-stream" };
  } catch {
    return null;
  }
}
