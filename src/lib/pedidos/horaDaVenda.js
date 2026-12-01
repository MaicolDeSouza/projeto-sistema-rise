/**
 * A hora da venda dos pedidos do Bling (pedido do dono em 30/11/2026, Opcao 1: o 18409 aparecia "30/11/2026 00:00"). O
 * Bling so guarda a DATA do pedido (`data: "2026-11-30"`, sem hora), entao a hora vem do Rise: a de quando a proposta
 * gerou o pedido, ou a de quando a leitura o viu pela primeira vez (a cada 5 min). Pedido lido em outro dia (a carga
 * inicial, um pedido antigo) fica a meia-noite, e a tela mostra so a data. Puro: sem banco, usado no servidor e na tela.
 */

const FUSO = "America/Sao_Paulo";
const DIA = new Intl.DateTimeFormat("en-CA", { timeZone: FUSO, year: "numeric", month: "2-digit", day: "2-digit" });
const HORA = new Intl.DateTimeFormat("en-GB", { timeZone: FUSO, hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });

const valida = (data) => data && !Number.isNaN(new Date(data).getTime());

/** O dia AAAA-MM-DD em Sao Paulo. */
export function diaEmSaoPaulo(data) {
  return valida(data) ? DIA.format(new Date(data)) : null;
}

/** Meia-noite em ponto em Sao Paulo: a data do Bling sem hora (ninguem vende as 00:00:00.000). */
export function ehMeiaNoite(data) {
  if (!valida(data)) return false;
  return HORA.format(new Date(data)) === "00:00:00" && new Date(data).getMilliseconds() === 0;
}

/**
 * O instante que o pedido do Bling grava como data da venda. `lida` = a data do Bling (meia-noite de Sao Paulo),
 * `guardada` = a que o Rise ja tem (null no pedido novo), `geradoPelaPropostaEm` = quando a proposta criou o pedido.
 * Toda hora vale so no MESMO dia da data do Bling: se o operador mudou a data la, a meia-noite do dia novo volta.
 */
export function horaDaVendaDoBling({ lida, guardada = null, geradoPelaPropostaEm = null, agora = new Date() }) {
  const dia = diaEmSaoPaulo(lida);
  if (!dia) return lida;
  if (valida(geradoPelaPropostaEm) && diaEmSaoPaulo(geradoPelaPropostaEm) === dia) return new Date(geradoPelaPropostaEm);
  if (valida(guardada) && diaEmSaoPaulo(guardada) === dia && !ehMeiaNoite(guardada)) return new Date(guardada);
  if (!guardada && diaEmSaoPaulo(agora) === dia) return new Date(agora);
  return new Date(lida);
}

/** A tela mostra a hora? Nao no pedido do Bling que ficou a meia-noite (hora desconhecida). */
export function horaDaVendaConhecida(pedido) {
  return !(pedido?.origem === "BLING" && ehMeiaNoite(pedido?.dataDaVenda));
}
