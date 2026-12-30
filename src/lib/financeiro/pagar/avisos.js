import { prisma } from "@/lib/db";
import { colunaDate, lerConfigFinanceira } from "@/lib/financeiro/banco";
import { centavos } from "@/lib/financeiro/regras";
import { hojeEmSaoPaulo, somarDias } from "@/lib/propostas/regras";

import { contarContasPedindoAtencao } from "./banco.js";
import { faltaAPagar, situacaoDaContaAPagar } from "./regras.js";

/**
 * O aviso diario das contas a pagar no Telegram (spec 2026-12-25-contas-a-pagar-design.md, secao 10). Quem manda e a
 * rotina de `src/lib/telegram/avisos.js`; aqui so se decide se ha o que avisar.
 */

const DIAS_A_FRENTE = 3;

const horaEmSaoPaulo = (agora) => Number(new Intl.DateTimeFormat("en-GB", { timeZone: "America/Sao_Paulo", hour: "2-digit", hourCycle: "h23" }).format(new Date(agora)));

// O valor estimado e o em dolar nao se somam em reais: contam na quantidade. Sem nenhum que some, `valor` e nulo.
function parte(contas) {
  const somam = contas.filter((conta) => !conta.aConfirmar && conta.moeda === "BRL");
  return { n: contas.length, valor: somam.length > 0 ? somam.reduce((soma, conta) => soma + centavos(conta.valor), 0) / 100 : null };
}

/**
 * O aviso de hoje, ou null: antes da hora configurada, ou sem nada atrasado, de hoje ou dos proximos dias. So olha o dia
 * de `agora`: o dia em que o worker ficou parado nao e avisado depois.
 *
 * @returns {Promise<null | { chave: string, hoje: object, atrasadas: object, proximas: object, atencao: number, contas: object[], url: string }>}
 */
export async function avisoDasContasAPagar({ agora = Date.now() } = {}) {
  const { telegramHora } = await lerConfigFinanceira();
  if (horaEmSaoPaulo(agora) < telegramHora) return null;
  const hoje = hojeEmSaoPaulo(new Date(agora));
  // NA_FATURA fica de fora pelo status: quem se paga e a fatura.
  const abertas = await prisma.contaAPagar.findMany({
    where: {
      status: { in: ["ABERTA", "PARCIAL"] },
      vencimento: { lte: colunaDate(somarDias(hoje, DIAS_A_FRENTE)) },
      // Fatura zerada por um credito nao se paga nem se cancela: sairia como atrasada todo dia, para sempre.
      NOT: { origem: "FATURA", valor: { lte: 0 } },
    },
    // Pelo vencimento ja saem as atrasadas, depois as de hoje, depois as proximas.
    orderBy: [{ vencimento: "asc" }, { numero: "asc" }],
    select: { nomeDoCredor: true, status: true, moeda: true, valor: true, valorPago: true, valorAConfirmar: true, vencimento: true, aviso: true },
  });
  if (abertas.length === 0) return null;
  const contas = abertas.map((conta) => ({
    nome: conta.nomeDoCredor,
    valor: faltaAPagar(conta),
    moeda: conta.moeda,
    aConfirmar: conta.valorAConfirmar,
    // Positivo e atraso.
    dias: situacaoDaContaAPagar(conta, hoje).dias,
  }));
  return {
    chave: `contas-pagar:${hoje}`,
    hoje: parte(contas.filter((conta) => conta.dias === 0)),
    atrasadas: parte(contas.filter((conta) => conta.dias > 0)),
    proximas: parte(contas.filter((conta) => conta.dias < 0)),
    // So acompanha o que ja ia sair: sozinha, a conta que pede atencao nao faz o aviso sair (R34).
    atencao: await contarContasPedindoAtencao(),
    contas,
    url: "/financeiro/pagar",
  };
}
