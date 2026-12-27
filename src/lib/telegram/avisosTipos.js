/**
 * Os tipos de aviso do Telegram (Rise AI, Entrega C1) e o rotulo de cada um na aba Canais. Sem imports: a tela, o
 * servidor, o worker e o teste leem a mesma lista. Tipo novo entra aqui, em `mensagemDoAviso` (texto.js) e em
 * `avisosDevidos` (avisos.js).
 */

export const TIPOS_DE_AVISO = ["resumoDoDia", "produtoZerou", "orcamento", "varreduraPeloPc", "varreduraFalhou", "saudeDoRise", "catalogoML", "novaVenda", "aguardandoPecas", "reclamacaoML", "notaDevolucao", "saldoFrete", "perguntaML", "mensagemML", "insumoMinimo", "promocaoFalhou", "produtosParados", "clienteBloqueado", "emailDaNota", "ferias", "contasAReceber", "contasAPagar", "notasDeCompra"];

export const ROTULO_DO_AVISO = {
  resumoDoDia: "Resumo do dia às 20h",
  // Desde 22/11/2026 (pedido do dono) a lista vai dentro do resumo das 20h; so sai na hora com o resumo desmarcado.
  produtoZerou: "Produto que zerou o estoque (no resumo das 20h)",
  orcamento: "Orçamento da IA em 80% e 100%",
  varreduraPeloPc: "Varredura pelo PC esperando",
  varreduraFalhou: "Varredura que falhou",
  saudeDoRise: "Saúde do Rise: item em vermelho",
  catalogoML: "Anúncio do ML entrou ou saiu do catálogo",
  novaVenda: "Nova venda",
  aguardandoPecas: "Pedido aguardando peças",
  reclamacaoML: "Reclamação aberta no Mercado Livre",
  notaDevolucao: "Devolução postada: emitir a nota de devolução",
  saldoFrete: "Saldo do Melhor Envio abaixo do limite",
  // Atendimento do ML (24/11/2026): a mensagem tem botoes proprios (Sugerir com IA, Escrever / Editar, Ignorar) e e
  // mandada por `src/lib/atendimentoML/telegram.js`, nao pela rotina comum dos avisos.
  perguntaML: "Pergunta nova no Mercado Livre",
  // Fase 2 (pos-venda): a mensagem de quem ja comprou, com os mesmos botoes e pelo mesmo modulo.
  mensagemML: "Mensagem de comprador no Mercado Livre",
  // Insumos (04/12/2026): saquinho, etiqueta, ribbon ou caixa que caiu abaixo do estoque minimo; um aviso por queda.
  insumoMinimo: "Insumo abaixo do mínimo",
  // Central de promocoes (04/12/2026): a promocao que nao aplicou, nao devolveu ou ficou com o preco errado depois de encerrada.
  promocaoFalhou: "Promoção que falhou ao aplicar ou devolver",
  // Central de promocoes (04/12/2026): o relatorio de domingo as 20h, uma vez por domingo.
  produtosParados: "Produtos parados há mais de 90 dias (domingo 20h)",
  // Pos-venda (04/12/2026): o pedido NOVO de um cliente que o dono bloqueou por reclamacoes.
  clienteBloqueado: "Venda de cliente bloqueado",
  // Conferencia de vendas (06/12/2026): o e-mail da nota fiscal que falhou nas 3 tentativas; um aviso por venda.
  emailDaNota: "E-mail da nota fiscal que não saiu",
  // Ferias da loja (07/12/2026): o resumo da rodada do dia, a 1a venda do ML, a volta e os lembretes do modo ferias do ML.
  ferias: "Férias da loja",
  // Contas a receber (25/12/2026): uma vez por dia, so A prazo e manuais, a quem ve o Financeiro.
  contasAReceber: "Contas a receber: vence hoje e atrasadas",
  // Contas a pagar (25/12/2026): uma vez por dia, a quem ve o Financeiro e a tela de Contas a pagar.
  contasAPagar: "Contas a pagar: vence hoje, atrasadas e próximos 3 dias",
  // Notas de compra da SEFAZ (26/12/2026): uma vez por dia, so quando chegou alguma; a quem ve Pedidos de compra.
  notasDeCompra: "Notas de compra que chegaram",
};

/**
 * O texto do botao de cada aviso: "Abrir no Rise", menos o do saldo, que leva a recarga (pedido do dono em 23/11/2026),
 * e o do insumo, que leva a reposicao de Compras.
 */
export const ROTULO_DO_BOTAO = { saldoFrete: "Adicionar saldo", insumoMinimo: "Abrir reposição" };

/** O que a configuracao de fabrica traz: bot desligado e todos os avisos marcados (ligar o bot ja manda tudo). */
export function telegramPadrao() {
  return { ligado: false, avisos: Object.fromEntries(TIPOS_DE_AVISO.map((tipo) => [tipo, true])) };
}
