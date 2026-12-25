/**
 * A regra de quem pode ser excluido (24/12/2026), sem banco: a lista de Vendas usa para apagar o "Excluir venda" com o
 * motivo, e o servidor (`excluir.js`) usa a mesma antes de escrever.
 */

const NOTA_CANCELADA = /cancel/i;
const NOME_DO_CANAL = { MERCADO_LIVRE: "do Mercado Livre", LOJA_INTEGRADA: "da Loja Integrada", SHOPEE: "da Shopee" };

/** Por que esta venda nao pode ser excluida, ou null. */
export function motivoParaNaoExcluir({ origem, canal, nf = null, conferida = false, comEtiqueta = false, comReclamacao = false, comRecebimento = false } = {}) {
  if (origem !== "BLING" || (canal && canal !== "BLING")) return `Venda ${NOME_DO_CANAL[origem] ?? NOME_DO_CANAL[canal] ?? "de canal de venda"} não pode ser excluída.`;
  if (nf && (nf.numero || nf.status) && !NOTA_CANCELADA.test(String(nf.status ?? ""))) return "A venda tem nota fiscal: cancele a nota antes.";
  if (comEtiqueta) return "A venda tem etiqueta de envio: cancele a etiqueta antes.";
  if (conferida) return "A venda já foi conferida: reabra a conferência antes.";
  if (comReclamacao) return "A venda tem reclamação no Pós-venda.";
  if (comRecebimento) return "A venda tem valor recebido em Contas a receber: desfaça o recebimento antes.";
  return null;
}
