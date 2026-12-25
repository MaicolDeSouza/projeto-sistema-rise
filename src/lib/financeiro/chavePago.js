import { prisma } from "@/lib/db";
import { desfazerBaixa, receberContas } from "@/lib/financeiro/baixa";
import { hojeEmSaoPaulo } from "@/lib/propostas/regras";

/**
 * A chave "Pago" da venda e as contas a receber dela (pedido do dono em 25/12/2026, Opcao 1): ligar recebe hoje tudo o que
 * falta das contas em aberto da venda; desligar desfaz SO os recebimentos que a chave deu. O recebimento digitado em Contas a
 * receber (a entrada, por exemplo) nunca e desfeito por ela.
 */

/** A marca dos recebimentos da chave: e por ela que o desligar sabe quais desfazer. */
export const OBSERVACAO_DA_CHAVE = "Recebida pela chave Pago da venda";

const POR_ONDE = "chave Pago";

/**
 * Nunca lanca: a situacao do pedido ja mudou no Bling quando isto roda, e uma falha aqui nao pode parecer que a venda nao foi
 * salva. A conta que falhou continua em aberto em Contas a receber, onde da para receber a mao.
 * @returns {Promise<{ ok: boolean, contas: number }>}
 */
export async function contasPelaChavePago(pedidoId, pago, { quem = null, db = prisma, hoje = hojeEmSaoPaulo() } = {}) {
  try {
    if (!pedidoId) return { ok: true, contas: 0 };
    if (pago) {
      const abertas = await db.contaFinanceira.findMany({ where: { pedidoId, tipo: "RECEBER", status: { in: ["ABERTA", "PARCIAL"] } }, select: { id: true } });
      if (abertas.length === 0) return { ok: true, contas: 0 };
      const feito = await receberContas(abertas.map((conta) => conta.id), { data: hoje, observacao: OBSERVACAO_DA_CHAVE }, quem ?? POR_ONDE, { hoje });
      if (feito.recusadas?.length) console.error(`[chave Pago] venda ${pedidoId}: contas não recebidas:`, feito.recusadas);
      return { ok: feito.ok && !feito.recusadas?.length, contas: feito.recebidas?.length ?? 0 };
    }
    const baixas = await db.baixaDeConta.findMany({ where: { desfeitaEm: null, observacao: OBSERVACAO_DA_CHAVE, conta: { pedidoId } }, select: { id: true } });
    let desfeitas = 0;
    for (const baixa of baixas) {
      const feito = await desfazerBaixa(baixa.id, quem ?? POR_ONDE);
      if (feito.ok) desfeitas += 1;
      else console.error(`[chave Pago] venda ${pedidoId}: recebimento ${baixa.id} não desfeito:`, feito.erro);
    }
    return { ok: desfeitas === baixas.length, contas: desfeitas };
  } catch (erro) {
    console.error(`[chave Pago] contas da venda ${pedidoId}:`, erro?.message ?? erro);
    return { ok: false, contas: 0 };
  }
}
