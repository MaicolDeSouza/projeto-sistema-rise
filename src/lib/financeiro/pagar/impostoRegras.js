import { centavos } from "../regras.js";

/** O imposto do Simples de um mes (26/12/2026), a conta sem banco: a janela a refaz quando a aliquota e digitada. */

const MES = /^\d{4}-(0[1-9]|1[0-2])$/;
export const mesValido = (mes) => MES.test(String(mes ?? ""));

/** "2026-12" somado de N meses. */
export function somarMeses(mes, quantos) {
  const [ano, numero] = mes.split("-").map(Number);
  return new Date(Date.UTC(ano, numero - 1 + quantos, 1)).toISOString().slice(0, 7);
}

/** "2026-12" -> "12/2026". */
export const mesPorExtenso = (mes) => mes.split("-").reverse().join("/");

export const descricaoDoImposto = (mes) => `Simples Nacional ${mesPorExtenso(mes)}`;

/** O DAS vence no dia 20 do mes seguinte. */
export const vencimentoDoImposto = (mes) => `${somarMeses(mes, 1)}-20`;

/** (notas de venda - notas de retorno) x aliquota. Mais retorno que venda no mes nao vira imposto negativo. */
export function calcularImposto({ vendas, retornos, aliquota }) {
  const base = Math.max(0, centavos(vendas) - centavos(retornos));
  return { base: base / 100, imposto: Math.round(base * aliquota) / 100 };
}
