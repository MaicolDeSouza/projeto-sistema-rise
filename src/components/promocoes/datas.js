/**
 * Datas da Central de promocoes na tela, sempre no dia de Sao Paulo (UTC-3 o ano todo, sem horario de verao desde 2019).
 * O `fim` gravado e a 00:00 do dia SEGUINTE ao ultimo dia (`fimDaPromocao`): a tela mostra e pede o ULTIMO dia.
 */

const DIA_MS = 86400000;
const diaMes = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit" });
const isoDeSP = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" });

/** "dd/mm" do instante. */
export const diaDaPromocao = (data) => diaMes.format(new Date(data));

/** "dd/mm" do ultimo dia em que a promocao vale (o fim e a 00:00 do dia seguinte). */
export const ultimoDiaDaPromocao = (fim) => diaMes.format(new Date(new Date(fim).getTime() - 1));

/** "AAAA-MM-DD" do dia de Sao Paulo (o formato do `<input type="date">`). */
export const diaDeSP = (data = new Date()) => isoDeSP.format(new Date(data));

/** O dia "AAAA-MM-DD" mais `n` dias. */
export function somarDias(dia, n) {
  const [ano, mes, d] = dia.split("-").map(Number);
  return new Date(Date.UTC(ano, mes - 1, d + n)).toISOString().slice(0, 10);
}

/** 00:00 de Sao Paulo do dia. */
export const inicioDoDia = (dia) => new Date(`${dia}T00:00:00-03:00`);

/** O `fim` gravado para um ultimo dia: a 00:00 de Sao Paulo do dia seguinte. */
export const fimDoUltimoDia = (dia) => new Date(inicioDoDia(dia).getTime() + DIA_MS);
