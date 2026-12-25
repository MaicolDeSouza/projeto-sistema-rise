/**
 * Os textos da tela de Pedidos de venda: o "!" (spec 5.9) guarda chaves, e a tela traduz aqui. Os textos do status
 * moram em `lib/pedidos/status.js` (o mesmo arquivo que decide o status) e sao reexportados para a tela importar de um
 * lugar so.
 */

export {
  COR_DA_SITUACAO,
  COR_DO_STATUS,
  COR_DO_STATUS_DO_ENVIO,
  SITUACOES,
  STATUS,
  TEXTO_DA_SITUACAO,
  TEXTO_DO_STATUS,
  TEXTO_DO_STATUS_DO_ENVIO,
  situacaoDoPedido,
  textoDoStatus,
} from "@/lib/pedidos/status";

export const TEXTO_DO_AVISO = {
  clienteSemDocumento: "Pedido sem cliente: o canal não informou CPF/CNPJ.",
  documentoInvalido: "CPF/CNPJ do comprador inválido.",
  produtoForaDoRise: "Item que não está cadastrado no Rise.",
  produtoNaoConferido: "Item com produto não conferido.",
  semCusto: "Item sem custo: o lucro fica em aberto.",
  // Nao e mais gerado desde 09/11/2026 (a estimativa do ML e a conta do editor guardada); fica para o pedido nao relido.
  semEstimativa: "Sem estimativa: o produto ainda não foi publicado pelo Rise.",
  lucroDivergente: "Lucro real diferente do estimado.",
  // O detalhe (quanto o Mercado Pago creditou e quanto o Rise calculou) abre ao passar o mouse no lucro (09/11/2026).
  lucroDiferenteDoMercadoPago: "Lucro diferente do que o Mercado Pago creditou.",
  statusDesconhecido: "Situação nova no canal, que o Rise não conhece.",
  lojaDesconhecida: "Loja do Bling que o Rise não lê.",
  fraude: "Risco de fraude no ML: não envie.",
  espelhoNoBlingAusente: "Sem cópia no Bling há mais de 1 hora: o estoque não baixou.",
  // Ate 20/11/2026 dizia "cancele a NF": depois que a mercadoria circulou a NF de venda nao se cancela (168 h no RS e so sem
  // circulacao); o que abate o imposto e a nota de devolucao.
  nfACancelar: "Pedido devolvido com NF autorizada: emita a nota de devolução no faturador do Mercado Livre.",
  // Reclamacao aberta no Mercado Livre (20/11/2026): o detalhe (motivo, reputacao) esta em Vendas > Reclamações.
  emMediacao: "Reclamação aberta no Mercado Livre: a venda está fora do faturamento e do lucro até a mediação fechar.",
  // O cliente postou a devolucao (20/11/2026, pedido do dono: emitir na postagem, "muitos produtos nunca chegam").
  notaDeDevolucao: "Devolução postada pelo cliente: emita a nota de devolução no faturador do Mercado Livre e marque em Vendas > Reclamações.",
  // Pos-venda (04/12/2026): pedido NOVO de um cliente que o dono bloqueou por reclamacoes (nasce so na criacao do pedido).
  clienteBloqueado: "Cliente bloqueado por reclamações: a venda não deveria ter sido aceita.",
  leituraFalhou: "A última leitura deste pedido falhou.",
};

/** Os avisos que pedem cuidado imediato: o "!" fica vermelho em vez de ambar. */
export const AVISOS_GRAVES = new Set(["fraude", "nfACancelar", "emMediacao", "notaDeDevolucao", "clienteBloqueado"]);

/** Os avisos de uma linha, um por linha, para o `title` do "!". Chave desconhecida aparece como veio. */
export function textoDosAvisos(avisos) {
  return (Array.isArray(avisos) ? avisos : []).map((chave) => TEXTO_DO_AVISO[chave] ?? chave).join("\n");
}

/**
 * A aba do pedido onde cada aviso mora (pedido do dono em 09/11/2026: "!" ao lado da aba onde ha divergencia). Aviso fora
 * desta lista (fraude, status desconhecido, espelho do Bling) fica so na faixa do topo.
 */
export const ABA_DO_AVISO = {
  clienteSemDocumento: "geral",
  documentoInvalido: "geral",
  // Os itens moram na aba do cliente desde 23/12/2026 (a aba "Itens" saiu).
  produtoForaDoRise: "geral",
  produtoNaoConferido: "geral",
  semCusto: "geral",
  // O lucro abre pelo olho do cartao Totais da aba Geral desde 24/12/2026 (a aba "Lucro" saiu).
  lucroDivergente: "geral",
  lucroDiferenteDoMercadoPago: "geral",
  nfACancelar: "nf",
  notaDeDevolucao: "nf",
};
