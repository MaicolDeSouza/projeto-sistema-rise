import { prisma } from "@/lib/db";
import { clienteBling } from "@/lib/blingSync/cliente";
import { contasPelaChavePago } from "@/lib/financeiro/chavePago";
import { aplicarPedidoLido } from "@/lib/pedidos/banco";
import { lerPedidoDaOrigem } from "@/lib/pedidos/leitura";

import { acaoDePagamento, situacaoDaChave, situacaoFoiAceita } from "./pagoRegras";

const detalhe = (resposta) => resposta?.dados?.error?.fields?.map((f) => f.msg).filter(Boolean).join(" ") || resposta?.dados?.error?.description || resposta?.dados?.error?.message || "";

/**
 * Passa o pedido do Bling para "Em andamento" (pago) ou "Em aberto" (nao pago). So o PATCH: as travas de escrita sao de
 * quem chama. Devolve { ok } ou { ok: false, erro, semResposta } (sem resposta = pode ter entrado: conferir no Bling).
 */
export const trocarSituacaoDePagamento = (bling, blingId, pago) => trocarSituacaoNoBling(bling, blingId, situacaoDaChave(pago));

/** O PATCH da situacao, para qualquer uma (o "Marcar como entregue" usa o mesmo). */
export async function trocarSituacaoNoBling(bling, blingId, situacao) {
  let resposta;
  try {
    resposta = await bling.patch(`/pedidos/vendas/${blingId}/situacoes/${situacao}`);
  } catch (erro) {
    return { ok: false, semResposta: true, erro: `Falha ao mudar a situação no Bling: ${erro?.message ?? erro}. Confira a venda no Bling.` };
  }
  if (situacaoFoiAceita(resposta)) return { ok: true };
  const texto = detalhe(resposta);
  return { ok: false, erro: `O Bling recusou a mudança de situação (HTTP ${resposta?.status ?? "?"}${texto ? `: ${texto}` : ""}).` };
}

/**
 * "Marcar como pago" / "Desmarcar pago" dos tres pontinhos da lista de Vendas: muda a situacao do pedido no Bling e rele
 * a venda na hora (o status do Rise vem dela). So venda do Bling, com a trava por codigo de cada item, como no Excluir.
 */
export async function marcarVendaComoPaga(id, pago, { bling = clienteBling(), db = prisma, exigirEscrita, agora = new Date(), quem = null } = {}) {
  const pedido = await db.pedidoDeVenda.findUnique({ where: { id: String(id ?? "") }, select: { id: true, origem: true, status: true, idExterno: true, numeroDaVenda: true, itens: { select: { produto: { select: { sku: true } } } } } });
  if (!pedido) return { ok: false, erro: "Venda não encontrada." };
  const oferta = acaoDePagamento(pedido);
  if (oferta.motivo) return { ok: false, erro: `${oferta.motivo}.` };
  if ((oferta.acao === "marcar") !== Boolean(pago)) return { ok: true, pedidoId: pedido.id, jaEstava: true };
  if (!/^\d+$/.test(String(pedido.idExterno ?? ""))) return { ok: false, erro: "Esta venda não tem o número do pedido no Bling." };
  try {
    const codigos = pedido.itens.length ? pedido.itens.map((item) => item.produto?.sku ?? "item sem cadastro") : ["item sem cadastro"];
    for (const codigo of codigos) (exigirEscrita ?? ((c) => bling.exigirEscrita(c)))(codigo);
  } catch (erro) {
    return { ok: false, erro: erro?.message ?? "Escrita no Bling bloqueada." };
  }
  const trocada = await trocarSituacaoDePagamento(bling, pedido.idExterno, Boolean(pago));
  if (!trocada.ok) return trocada;
  // As contas a receber acompanham (25/12/2026): desfeitas ANTES da releitura, que so ajusta conta sem recebimento.
  if (!pago) await contasPelaChavePago(pedido.id, false, { quem });
  try {
    await aplicarPedidoLido(await lerPedidoDaOrigem("BLING", pedido.idExterno, { bling }), { agora });
  } catch (erro) {
    console.error(`[venda paga] pedido ${pedido.idExterno} mudou de situação no Bling, mas a leitura logo depois falhou:`, erro?.message ?? erro);
  }
  if (pago) await contasPelaChavePago(pedido.id, true, { quem });
  return { ok: true, pedidoId: pedido.id, venda: pedido.numeroDaVenda };
}
