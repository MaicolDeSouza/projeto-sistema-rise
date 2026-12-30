/**
 * Sem `dado.custo` (Acessos), quem ve o pedido nao ve preco de compra: o servidor corta antes de a tela receber, e o
 * que a tela manda de volta perde os campos de preco (o banco mantem os gravados). Sem imports.
 */

const SEM = null;

/** O texto de uma recusa sem os valores em reais (as parcelas que nao fecham contam o total do pedido). */
export const erroSemValores = (erro) => erro?.replace(/R\$[\d.]+,\d{2}/g, "[restrito]") ?? erro;

/** Sem o acesso ao Contas a pagar, o pedido vai para a tela sem a situacao das contas dele. */
export function semContasAPagar(pedido) {
  if (!pedido) return pedido;
  const { contas, ...resto } = pedido;
  void contas;
  return resto;
}

export function semPrecos(pedido) {
  if (!pedido) return pedido;
  return {
    ...pedido,
    icmsSt: SEM,
    descontoTipo: SEM,
    descontoValor: SEM,
    frete: SEM,
    entrada: SEM,
    imposto: SEM,
    itens: pedido.itens.map((item) => ({ ...item, precoUnitario: SEM, ipiPercentual: SEM })),
    totais: { ...pedido.totais, produtos: SEM, ipi: SEM, imposto: SEM, desconto: SEM, total: SEM, entrada: SEM, faltaPagar: SEM },
    parcelasDoPagamento: pedido.parcelasDoPagamento?.map((parcela) => ({ ...parcela, valor: SEM })),
    contas: [],
    comoFoiPaga: SEM,
    erroDasParcelas: erroSemValores(pedido.erroDasParcelas),
    // Pedido do AliExpress: o preco das linhas sem produto tambem e preco de compra.
    aliexpress: pedido.aliexpress
      ? { ...pedido.aliexpress, linhasPendentes: pedido.aliexpress.linhasPendentes.map((linha) => ({ ...linha, precoComprado: SEM })) }
      : pedido.aliexpress,
    // O valor da nota fiscal tambem e preco de compra (11/11/2026).
    notasFiscais: semValorDasNotas(pedido.notasFiscais),
    semPrecos: true,
  };
}

/** As notas fiscais sem o valor (quem nao ve custo). */
export function semValorDasNotas(notas) {
  return notas?.map((nota) => ({ ...nota, valorTotal: SEM }));
}

/** O que a tela manda ao Salvar, sem os campos de preco (o `undefined` faz o servidor nao mexer neles). */
export function semPrecosNaEntrada(entrada) {
  // As linhas do pagamento saem inteiras: esta pessoa as recebe sem o valor, e gravar de volta apagaria o digitado.
  const { icmsSt, desconto, frete, entrada: pago, parcelasDoPagamento, ...resto } = entrada ?? {};
  void icmsSt;
  void desconto;
  void frete;
  void pago;
  void parcelasDoPagamento;
  return {
    ...resto,
    itens: resto.itens?.map(({ precoUnitario, ipiPercentual, ...item }) => {
      void precoUnitario;
      void ipiPercentual;
      return item;
    }),
  };
}
