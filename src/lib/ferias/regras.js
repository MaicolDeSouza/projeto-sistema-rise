/**
 * Regras puras das Ferias da loja (spec 2026-12-06-ferias-da-loja-design.md). Sem banco e sem rede.
 *
 * As datas sao DIAS DE SAO PAULO ("AAAA-MM-DD"): `ultimoDiaDePostagem` e o ultimo dia em que alguem posta, `volta` e o
 * primeiro dia em que se posta de novo. O prazo do dia D e `volta - D` em dias corridos (medido no ML em 06/12/2026: o
 * prazo conta dias corridos do dia da venda), entao a venda de qualquer dia das ferias vence no dia da volta.
 */

/** Teto do prazo de disponibilidade do Mercado Livre, em dias. */
export const PRAZO_MAXIMO_ML = 60;

const FORMATO_SP = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" });

/** O dia de Sao Paulo de um instante: "2026-12-22". */
export function diaEmSP(agora = Date.now()) {
  return FORMATO_SP.format(new Date(agora));
}

/** Meia-noite UTC do dia, ou NaN quando o texto nao e um dia que existe (2026-02-30 nao passa). */
function instanteDoDia(dia) {
  if (typeof dia !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(dia)) return NaN;
  const instante = Date.parse(`${dia}T00:00:00Z`);
  return Number.isNaN(instante) || new Date(instante).toISOString().slice(0, 10) !== dia ? NaN : instante;
}

/** Dias corridos de `de` ate `ate` (negativo quando `ate` vem antes). */
export function diasEntre(de, ate) {
  return Math.round((instanteDoDia(ate) - instanteDoDia(de)) / 86400000);
}

/**
 * Confere as duas datas ao agendar. O erro e o texto que a pessoa le. `teto` e o maximo de dias (o do prazo do Mercado
 * Livre); a Loja Integrada agenda sem teto (`null`): o "sob consulta" nao tem limite.
 */
export function validarFerias({ ultimoDiaDePostagem, volta, hoje, teto = PRAZO_MAXIMO_ML }) {
  if (Number.isNaN(instanteDoDia(ultimoDiaDePostagem))) return { ok: false, erro: "Informe o último dia de postagem." };
  if (Number.isNaN(instanteDoDia(volta))) return { ok: false, erro: "Informe o dia em que volta a postar." };
  if (diasEntre(ultimoDiaDePostagem, volta) <= 0) return { ok: false, erro: "A volta tem de ser depois do último dia de postagem." };
  if (diasEntre(hoje, volta) <= 0) return { ok: false, erro: "A volta tem de ser uma data futura." };
  if (teto && diasEntre(ultimoDiaDePostagem, volta) > teto) {
    return { ok: false, erro: `O Mercado Livre aceita no máximo ${teto} dias de prazo: encurte o período.` };
  }
  return { ok: true };
}

/**
 * Em que ponto as ferias estao: "nenhuma" | "agendada" | "ligada" | "saindo" | "encerrada".
 * "saindo" = alguem pediu para desligar ou o dia da volta chegou, e a rotina ainda nao terminou de desfazer.
 */
export function estadoDasFerias(ferias, agora = Date.now()) {
  if (!ferias?.ultimoDiaDePostagem || !ferias?.volta) return "nenhuma";
  if (ferias.encerradoEm) return "encerrada";
  const hoje = diaEmSP(agora);
  if (ferias.desligarPedidoEm || hoje >= ferias.volta) return "saindo";
  return hoje >= ferias.ultimoDiaDePostagem ? "ligada" : "agendada";
}

/** O prazo de hoje, em dias; 0 fora de "ligada". */
export function prazoDeFerias(ferias, agora = Date.now()) {
  if (estadoDasFerias(ferias, agora) !== "ligada") return 0;
  return Math.max(0, diasEntre(diaEmSP(agora), ferias.volta));
}

/** O prazo que o anuncio leva: o maior entre o dele e o das ferias, ate o teto do ML. Fora das ferias, o dele. */
export function prazoDoAnuncioNasFerias(prazoOriginal, prazoDasFerias) {
  return Math.min(PRAZO_MAXIMO_ML, Math.max(Number(prazoOriginal) || 0, Number(prazoDasFerias) || 0));
}
