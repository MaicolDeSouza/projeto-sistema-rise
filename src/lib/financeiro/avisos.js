import { prisma } from "@/lib/db";
import { lerConfigFinanceira, colunaDate } from "@/lib/financeiro/banco";
import { diaDe, falta, totaisDoTopo } from "@/lib/financeiro/regras";
import { diasEntre, hojeEmSaoPaulo } from "@/lib/propostas/regras";
import { mensagemDoAviso } from "@/lib/telegram/texto";

/**
 * O aviso diario das contas a receber no Telegram (spec 2026-12-25-contas-a-receber-design.md, secao 9). Quem manda e a
 * rotina de `src/lib/telegram/avisos.js`; aqui so se decide se ha o que avisar.
 */

// So o que a loja cobra: ML e Loja Integrada vencidas esperam o intermediario (`situacaoDaConta`).
const GRUPOS_QUE_A_LOJA_COBRA = ["A_PRAZO", "OUTRO"];

const horaEmSaoPaulo = (agora) => Number(new Intl.DateTimeFormat("en-GB", { timeZone: "America/Sao_Paulo", hour: "2-digit", hourCycle: "h23" }).format(new Date(agora)));

/**
 * O aviso de hoje, ou null: antes da hora configurada, ou sem nada vencendo hoje nem atrasado. So olha o dia de `agora`:
 * o dia em que o worker ficou parado nao e avisado depois.
 *
 * @returns {Promise<null | { chave: string, dados: object, texto: string, url: string }>}
 */
export async function avisoDasContasAReceber({ agora = Date.now() } = {}) {
  const { telegramHora } = await lerConfigFinanceira();
  if (horaEmSaoPaulo(agora) < telegramHora) return null;
  const hoje = hojeEmSaoPaulo(new Date(agora));
  const contas = await prisma.contaFinanceira.findMany({
    where: { tipo: "RECEBER", grupo: { in: GRUPOS_QUE_A_LOJA_COBRA }, status: { in: ["ABERTA", "PARCIAL"] }, vencimento: { lte: colunaDate(hoje) } },
    orderBy: [{ vencimento: "asc" }, { numero: "asc" }],
    select: { nomeDaPessoa: true, grupo: true, status: true, valor: true, valorBaixado: true, vencimento: true },
  });
  if (contas.length === 0) return null;
  const totais = totaisDoTopo(contas, hoje);
  const dados = {
    hoje: totais.hoje,
    atrasadas: totais.atrasadas,
    contas: contas.map((conta) => ({ nome: conta.nomeDaPessoa, valor: falta(conta), dias: diasEntre(diaDe(conta.vencimento), hoje) })),
  };
  const { texto, caminho } = mensagemDoAviso("contasAReceber", dados);
  return { chave: `contas-receber:${hoje}`, dados, texto, url: caminho };
}
