import { prisma } from "@/lib/db";
import { recusa } from "@/lib/financeiro/banco";

import { conferirPadraoDoSite } from "./cartoes.js";
import { sincronizarContaDoSite } from "./doSite.js";
import { PADRAO_DA_ORIGEM, SITE_DA_ORIGEM } from "./doSiteRegras.js";
import { pagaPelaFatura } from "./regras.js";

/** A escolha como se grava, ou a recusa; nao grava nada (a previa do MCP usa so isto). */
export async function conferirComoFoiPaga(pedidoId, escolha, db = prisma) {
  const pedido = await db.pedidoDeCompra.findUnique({ where: { id: pedidoId }, select: { origem: true } });
  if (!pedido || !(pedido.origem in PADRAO_DA_ORIGEM)) return recusa("Só as compras do AliExpress e do Mercado Livre têm esta escolha.");
  const contas = await db.contaAPagar.findMany({
    where: { pedidoDeCompraId: pedidoId, origem: "SITE", status: { not: "CANCELADA" } },
    select: { status: true, faturaId: true, pagamentos: { where: { desfeitoEm: null, automatico: false }, select: { id: true } } },
  });
  if (contas.some(pagaPelaFatura)) return recusa("A fatura desta compra já está paga.");
  if (contas.some(({ pagamentos }) => pagamentos.length > 0)) return recusa("A conta desta compra já tem pagamento: desfaça-o antes de trocar.");
  return conferirPadraoDoSite(SITE_DA_ORIGEM[pedido.origem], escolha);
}

/**
 * "Como foi paga" de UMA compra de site (spec 2026-12-25-contas-a-pagar-design.md, secao 6.3): a escolha mora na linha 1 das
 * parcelas do pedido e a conta a pagar a acompanha na mesma transacao. `forma` vazia = volta ao padrao do site.
 */
export async function definirComoFoiPaga(pedidoId, escolha) {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "PedidoDeCompra" WHERE "id" = ${pedidoId} FOR UPDATE`;
    const conferida = await conferirComoFoiPaga(pedidoId, escolha, tx);
    if (!conferida.ok) return conferida;

    const onde = { pedidoId_parcela: { pedidoId, parcela: 1 } };
    if (conferida.padrao) {
      const { forma: formaDoSite, cartaoId, contaBancariaId } = conferida.padrao;
      const dados = { formaDoSite, cartaoId, contaBancariaId };
      await tx.parcelaDoPedidoDeCompra.upsert({ where: onde, create: { pedidoId, parcela: 1, ...dados }, update: dados });
    } else await tx.parcelaDoPedidoDeCompra.deleteMany({ where: { pedidoId } });
    await sincronizarContaDoSite(pedidoId, tx, { peloPadrao: true });
    return { ok: true };
  });
}
