import { clienteBling } from "@/lib/blingSync/cliente";
import { prisma } from "@/lib/db";
import { anexosDaVenda, apagarArquivosDosAnexosDoRascunho, excluirAnexoDaVenda } from "@/lib/pedidos/anexos";
import { motivoParaNaoExcluir } from "@/lib/pedidos/excluirRegras";
import { apagarFotosDoRascunho } from "@/lib/pedidos/rascunho/fotos";

/**
 * "Excluir venda" (pedido do dono em 24/12/2026, Opcao 1): exclui o pedido no Bling e tira a venda do Rise. So a venda
 * do BLING (a de canal de venda, ML, Loja Integrada e Shopee, nunca: "vendas de canais de vendas nao podem ser
 * excluidos") e so enquanto ela nao tem nota, etiqueta nem conferencia. Sem desfazer: o pedido some do Bling.
 *
 * Ordem: impedimentos, as duas travas do Bling (por codigo de cada item), DELETE no Bling e so entao o Rise. O 404 do
 * Bling conta como ja excluido la (repetir depois de uma falha no meio continua de onde parou).
 *
 * O `DELETE /pedidos/vendas/{id}` NUNCA foi medido no Bling real (so no falso do teste).
 */

async function lerParaExcluir(id, db) {
  const pedido = await db.pedidoDeVenda.findUnique({
    where: { id: String(id ?? "") },
    select: {
      id: true,
      numeroDaVenda: true,
      numero: true,
      origem: true,
      canal: true,
      idExterno: true,
      total: true,
      nf: true,
      nomeDoComprador: true,
      cliente: { select: { nome: true } },
      conferencia: { select: { situacao: true } },
      itens: { select: { produto: { select: { sku: true } } } },
    },
  });
  if (!pedido) return null;
  const [etiquetas, reclamacoes] = await Promise.all([
    db.envio.count({ where: { pedidoDeVendaId: pedido.id, status: { notIn: ["CANCELADO", "EXPIRADO", "RASCUNHO"] } } }),
    db.reclamacaoLoja.count({ where: { pedidoId: pedido.id } }),
  ]);
  const motivo = motivoParaNaoExcluir({ origem: pedido.origem, canal: pedido.canal, nf: pedido.nf, conferida: pedido.conferencia?.situacao === "CONCLUIDA", comEtiqueta: etiquetas > 0, comReclamacao: reclamacoes > 0 });
  return { pedido, motivo };
}

const retrato = (pedido) => ({ id: pedido.id, numeroDaVenda: pedido.numeroDaVenda, numero: pedido.numero, cliente: pedido.cliente?.nome ?? pedido.nomeDoComprador ?? "Sem nome", total: Number(pedido.total) || 0 });

/** O que a janela mostra antes de excluir: o numero, o cliente, o total e o motivo quando nao pode. So le. */
export async function conferirExclusaoDaVenda(id, { db = prisma } = {}) {
  const lido = await lerParaExcluir(id, db);
  if (!lido) return { ok: false, erro: "Venda não encontrada." };
  return { ok: true, venda: retrato(lido.pedido), motivo: lido.motivo };
}

/**
 * Exclui a venda no Bling e no Rise.
 * @returns {Promise<{ ok: true, venda: object } | { ok: false, erro: string }>}
 */
export async function excluirVenda(id, { bling = clienteBling(), db = prisma, exigirEscrita } = {}) {
  const lido = await lerParaExcluir(id, db);
  if (!lido) return { ok: false, erro: "Venda não encontrada." };
  if (lido.motivo) return { ok: false, erro: lido.motivo };
  const { pedido } = lido;
  if (!/^\d+$/.test(String(pedido.idExterno ?? ""))) return { ok: false, erro: "Esta venda não tem o número do pedido no Bling." };

  try {
    const codigos = pedido.itens.length ? pedido.itens.map((item) => item.produto?.sku ?? "item sem cadastro") : ["item sem cadastro"];
    for (const codigo of codigos) (exigirEscrita ?? ((c) => bling.exigirEscrita(c)))(codigo);
  } catch (erro) {
    return { ok: false, erro: erro?.message ?? "Escrita no Bling bloqueada." };
  }

  let resposta;
  try {
    resposta = await bling.delete(`/pedidos/vendas/${pedido.idExterno}`);
  } catch (erro) {
    return { ok: false, erro: `Falha ao excluir no Bling: ${erro?.message ?? erro}. Confira no Bling se o pedido ainda existe antes de tentar de novo.` };
  }
  if (!resposta?.ok && resposta?.status !== 404) {
    const detalhe = resposta?.dados?.error?.description ?? resposta?.dados?.error?.message ?? null;
    return { ok: false, erro: `O Bling recusou a exclusão (HTTP ${resposta?.status ?? "?"}${detalhe ? `: ${detalhe}` : ""}). A venda continua no Rise.` };
  }

  // O Bling ja nao tem o pedido: daqui em diante so o Rise. Os arquivos saem antes das linhas.
  for (const anexo of await anexosDaVenda(pedido.id)) await excluirAnexoDaVenda({ pedido: pedido.id }, anexo.id).catch(() => {});
  const registros = await db.rascunhoDeVenda.findMany({ where: { OR: [{ pedidoId: pedido.id }, { editaPedidoId: pedido.id }] }, select: { id: true } });
  for (const registro of registros) {
    await apagarArquivosDosAnexosDoRascunho(registro.id, db).catch(() => {});
    await apagarFotosDoRascunho(registro.id).catch(() => {});
  }
  await db.$transaction([
    db.rascunhoDeVenda.deleteMany({ where: { id: { in: registros.map((r) => r.id) } } }),
    db.envio.deleteMany({ where: { pedidoDeVendaId: pedido.id, status: "RASCUNHO" } }),
    // A proposta que gerou este pedido volta a poder gerar outro.
    db.propostaParaCliente.updateMany({ where: { pedidoDeVendaBlingId: String(pedido.idExterno) }, data: { pedidoDeVendaBlingId: null, pedidoDeVendaEm: null } }),
    db.pedidoDeVenda.delete({ where: { id: pedido.id } }),
  ]);
  return { ok: true, venda: retrato(pedido) };
}
