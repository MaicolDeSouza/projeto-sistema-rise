import { NOTA_AUTORIZADA } from "@/lib/conferencia/passos";
import { listaDeEmails } from "@/lib/pedidos/extras";

/** Em que pe esta a nota de uma venda: sem | cancelada | rejeitada | autorizada | emitida. */
export function estadoDaNota(nf) {
  const status = String(nf?.status ?? "").toLowerCase();
  if (!nf) return "sem";
  if (/cancel/.test(status)) return "cancelada";
  if (/reje|rejected|deneg/.test(status)) return "rejeitada";
  // O Bling chama a autorizada de "emitida_danfe" depois que o DANFE sai (25/12/2026: ela aparecia so como Emitida).
  if (NOTA_AUTORIZADA.has(status)) return "autorizada";
  return "emitida";
}

const temXml = (nf) => Boolean(nf?.urlXml) || /^(https?:\/\/|<)/i.test(String(nf?.xml ?? ""));

/** A mesma regra de `destinoDaNF` (lib/pedidos/nf.js): na nota do Bling o PDF e montado do XML. */
export const temArquivo = (nf, tipo) => (tipo === "pdf" ? Boolean(nf?.urlPdf) || (nf?.origem === "BLING" && temXml(nf)) : temXml(nf));

export const motivoDeNaoBaixar = (nf, tipo, pode) => (!pode.baixarNF ? "Sem permissão para baixar NF e XML." : !temArquivo(nf, tipo) ? "Este canal não deu o arquivo." : null);

export const destinatariosDaNota = (pedido) => listaDeEmails(pedido?.emailsDaNota?.texto ?? "").validos;

/** Por que a nota nao pode ser enviada ao cliente agora; null quando pode. O mesmo no cartao Nota fiscal e no popup da lista. */
export function motivoDeNaoEnviarNota(pedido, pode, { emailPendente = false } = {}) {
  if (!pedido) return "Disponível depois de confirmar a venda";
  if (pedido.origem === "MERCADO_LIVRE") return "O Mercado Livre envia a nota ao comprador.";
  if (estadoDaNota(pedido.nf) !== "autorizada") return "Disponível depois da nota autorizada";
  if (pedido.conferencia?.situacao !== "CONCLUIDA" || !pedido.conferencia?.id) return "Venda não conferida: o envio da nota usa a conferência da venda.";
  if (!pode.conferir) return "Sem permissão para enviar a nota (conferir vendas)";
  if (emailPendente) return "Salve os e-mails antes de enviar";
  return destinatariosDaNota(pedido).length === 0 ? "Informe ao menos um e-mail" : null;
}
