import { lerNumeroBrasileiro } from "@/lib/importacao/numeros";

/** As contas que as janelas do Financeiro fazem antes de mandar algo ao servidor. Puro: sem React e sem as acoes. */

const DUAS_CASAS = { minimumFractionDigits: 2, maximumFractionDigits: 2 };

/** 1260 -> "1.260,00", como o campo mostra. */
export const valorParaCampo = (valor) => (valor == null ? "" : Number(valor).toLocaleString("pt-BR", DUAS_CASAS));

/**
 * "1.260,00", "1260,5" -> numero em centavos inteiros; vazio ou ilegivel -> null. Virgula seguida de ponto ("1,234.56", colado de
 * um site em ingles) e ilegivel: lida do nosso jeito viraria R$1,23.
 */
export function valorDoCampo(texto) {
  if (/,.*\./.test(texto ?? "")) return null;
  const lido = lerNumeroBrasileiro(texto);
  return lido === null ? null : Math.round(lido * 100) / 100;
}

export const podeSerRecebida = (conta) => (conta.status === "ABERTA" || conta.status === "PARCIAL") && conta.falta > 0;

/**
 * O campo do valor depois de o servidor dizer que o que falta mudou. Quem ia receber TUDO continua recebendo tudo; o valor
 * parcial sai do campo: ele pode ser justamente o que ja entrou (a resposta se perdeu), e trocado pelo resto um clique registraria
 * dinheiro que nao veio.
 */
export const valorDepoisDaMudanca = (digitado, faltava, falta) => (valorDoCampo(digitado) === faltava ? valorParaCampo(falta) : "");

/** A marcacao depois de receber: so saem as contas que nao tem mais nada a receber. */
export const marcadasDepoisDeReceber = (marcadas, quitadas) => marcadas.filter((id) => !quitadas.includes(id));
