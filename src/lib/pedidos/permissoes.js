/**
 * O que o login pode fazer numa venda, a mesma lista para a tela dela e para os popups da lista de Vendas (25/12/2026).
 * Sem imports: `pode(id, nivel)` e o da sessao de Acessos.
 */
export function permissoesDaVenda(pode) {
  return {
    // Quem edita Vendas escreve as Observacoes da venda (05/12/2026); as outras acoes tem recurso proprio.
    editar: pode("tela.pedidos", "editar"),
    marcarSeparacao: pode("acao.pedidos.marcarSeparacao", "executar"),
    editarCustoDoFrete: pode("acao.pedidos.editarCustoDoFrete", "executar"),
    vincularCliente: pode("acao.pedidos.vincularCliente", "executar"),
    aceitarDivergencia: pode("acao.pedidos.aceitarDivergencia", "executar"),
    baixarNF: pode("acao.pedidos.baixarNF", "executar"),
    notaDeRetorno: pode("acao.pedidos.marcarNotaDeDevolucao", "executar"),
    cotarFrete: pode("acao.envios.cotarNoPedido", "executar"),
    reclamarNaLoja: pode("acao.posVenda.reclamacaoLoja", "executar"),
    // O "Enviar NF ao cliente" e o "Emitir NF" do cartao Nota fiscal usam as acoes da conferencia.
    conferir: pode("acao.pedidos.conferir", "executar"),
    emitirNF: pode("acao.pedidos.emitirNF", "executar"),
    // "Clonar venda" (23/12/2026): quem edita vendas abre um rascunho com o cliente e os itens desta.
    editarVenda: pode("acao.pedidos.editar", "executar"),
    // O Pago de cada parcela recebe a conta dela: o mesmo acesso do Receber do Financeiro.
    receberConta: pode("dado.financeiro", "ver") && pode("acao.financeiro.baixar", "executar"),
    // O nome da parcela so vira link para quem abre Contas a receber.
    abrirConta: pode("tela.financeiro.receber", "ver"),
  };
}
