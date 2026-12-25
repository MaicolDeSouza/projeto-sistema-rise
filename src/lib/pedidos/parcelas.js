import { prisma } from "@/lib/db";
import { desfazerBaixa, receberContas } from "@/lib/financeiro/baixa";
import { tentarSincronizarContas } from "@/lib/financeiro/doPedido";
import { contasDaVenda } from "@/lib/financeiro/regras";
import { dataISO, hojeEmSaoPaulo } from "@/lib/propostas/regras";

/**
 * O "Pago" de cada parcela da venda (pedido do dono em 25/12/2026: "se marquei pago em alguma parcela deve alterar em lancar
 * contas e vice versa"). Nao ha marca propria: ligado = a conta a receber daquela parcela esta recebida. Ligar recebe o que
 * falta; desligar desfaz o recebimento. Nada vai ao Bling e a venda nao muda de lugar: o que a libera e a conta existir.
 */

export const OBSERVACAO_DO_PAGO = "Recebida pelo Pago da parcela";
const POR_ONDE = "Pago da parcela";
const recusa = (erro) => ({ ok: false, erro });

const contasAgora = async (pedidoId) => contasDaVenda(await prisma.contaFinanceira.findMany({ where: { pedidoId, tipo: "RECEBER" }, orderBy: [{ parcela: "asc" }, { numero: "asc" }] }));

/**
 * `data`: o dia da linha da parcela (a tela pode ter um vencimento ainda nao salvo). A do recebimento e ela, ou hoje quando
 * for futura: quem lanca hoje o que o cliente pagou dias atras acerta o vencimento da linha e liga o Pago.
 * @returns {Promise<{ ok: true, contas: object[], jaEstava?: boolean } | { ok: false, erro: string }>}
 */
export async function marcarParcela(pedidoId, contaId, pago, { data = null, quem = null, hoje = hojeEmSaoPaulo() } = {}) {
  const conta = await prisma.contaFinanceira.findFirst({
    where: { id: String(contaId ?? ""), pedidoId: String(pedidoId ?? ""), tipo: "RECEBER" },
    select: { id: true, status: true, vencimento: true, pedido: { select: { origem: true } } },
  });
  if (!conta) return recusa("Esta parcela ainda não tem conta a receber.");
  if (conta.pedido?.origem !== "BLING") return recusa("O pagamento desta venda vem do canal de venda.");
  if (conta.status === "CANCELADA") return recusa("A conta desta parcela está cancelada.");
  if (pago === (conta.status === "QUITADA")) return { ok: true, jaEstava: true, contas: await contasAgora(pedidoId) };

  if (pago) {
    const daLinha = dataISO(data) ?? dataISO(conta.vencimento);
    const feito = await receberContas([conta.id], { data: daLinha && daLinha < hoje ? daLinha : hoje, observacao: OBSERVACAO_DO_PAGO }, quem ?? POR_ONDE, { hoje });
    if (!feito.ok) return recusa(feito.erro);
  } else {
    const baixas = await prisma.baixaDeConta.findMany({ where: { contaId: conta.id, desfeitaEm: null, automatica: false }, select: { id: true, observacao: true } });
    // O recebido em parte digitado em Contas a receber fica, se foi o Pago que completou a parcela.
    const doPago = baixas.filter((baixa) => baixa.observacao === OBSERVACAO_DO_PAGO);
    const desfazer = doPago.length ? doPago : baixas;
    if (!desfazer.length) return recusa("Este recebimento é automático e não se desfaz aqui.");
    for (const baixa of desfazer) {
      const feito = await desfazerBaixa(baixa.id, quem ?? POR_ONDE);
      if (!feito.ok) return recusa(feito.erro);
    }
    // Sem recebimento, a conta volta a acompanhar a venda: o valor que mudou enquanto ela estava paga entra agora.
    await tentarSincronizarContas(pedidoId);
  }
  return { ok: true, contas: await contasAgora(pedidoId) };
}

/** O Confirmar da venda nova: as parcelas marcadas na tela, pela conta de mesmo numero. Devolve as que nao foram recebidas. */
export async function receberParcelasMarcadas(pedidoId, numeros, { quem = null } = {}) {
  const faltaram = [];
  for (const parcela of Array.isArray(numeros) ? numeros : []) {
    const conta = await prisma.contaFinanceira.findFirst({ where: { pedidoId, tipo: "RECEBER", origem: "VENDA", parcela, status: { not: "CANCELADA" } }, select: { id: true } });
    const feito = await marcarParcela(pedidoId, conta?.id, true, { quem }).catch((erro) => recusa(erro?.message ?? String(erro)));
    if (feito.ok) continue;
    console.error(`[Pago da parcela] venda ${pedidoId}, parcela ${parcela} não recebida:`, feito.erro);
    faltaram.push(parcela);
  }
  return faltaram;
}
