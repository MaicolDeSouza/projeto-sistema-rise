/**
 * O dinheiro de uma venda da Loja Integrada (25/12/2026): o Pix cai no Pagali e o cartao no Mercado Pago. Daqui saem a taxa
 * cobrada de verdade (o lucro) e a baixa automatica da conta a receber.
 *
 * Medido na VPS no mesmo dia, so lendo, em 25 pedidos (spec 2026-12-25-contas-a-receber-design.md, 4.1): o `transacao_id` do
 * pagamento da LI e o id da transacao no Pagali e no Mercado Pago, que trazem de volta o numero do pedido (`externalId` e
 * `external_reference`). Boleto e venda estornada NAO foram medidos: o que nao casa em tudo fica sem credito, com o motivo, e
 * a conta segue para a conferencia a mao. Na duvida, nunca da baixa.
 *
 * Sem imports: roda no servidor e no teste.
 */

const lista = (valor) => (Array.isArray(valor) ? valor : []);
const centavos = (valor) => (valor === null || valor === undefined || valor === "" ? NaN : Math.round(Number(valor) * 100));

const FORMAS = {
  pix: "pix", instantpayment: "pix",
  cartao_credito: "cartao_credito", creditcard: "cartao_credito",
  cartao_debito: "cartao_debito", debitcard: "cartao_debito",
  boleto: "boleto", bankslip: "boleto",
};

/**
 * A forma nas chaves das Taxas de venda ("pix", "cartao_credito"...). O pedido traz `instantPayment` e `creditCard`, e a taxa e
 * o prazo cadastrados nunca casavam. Nula quando nao e uma forma conhecida.
 */
export const formaDoPagamentoLI = (tipo) => FORMAS[String(tipo ?? "").toLowerCase()] ?? null;

/** Quem recebeu o dinheiro (`PAGALI` ou `MERCADO_PAGO`) e a transacao; `origem: null` com o motivo quando o Rise nao sabe. */
export function intermediarioDaLI(pagamento) {
  const pagamentos = lista(pagamento);
  if (pagamentos.length === 0) return { origem: null, motivo: "O pedido veio sem o pagamento" };
  if (pagamentos.length > 1) return { origem: null, motivo: "O pedido tem mais de um pagamento" };
  const { tipo, codigo, transacaoId } = pagamentos[0];
  const forma = formaDoPagamentoLI(tipo);
  const quem = String(codigo ?? "").toLowerCase();
  const origem = forma === "pix" && quem.includes("pagali") ? "PAGALI" : forma === "cartao_credito" && quem.includes("mercadopago") ? "MERCADO_PAGO" : null;
  if (!origem) return { origem: null, motivo: "Forma de pagamento que o Rise ainda não confere sozinho" };
  if (!transacaoId) return { origem: null, motivo: "O pagamento veio sem o número da transação" };
  return { origem, transacaoId: String(transacaoId) };
}

const base = (origem, agora) => ({
  origem, liquido: null, taxa: null, liberacao: null, liberado: false, estornado: false, estornoParcial: false, emMediacao: false,
  motivo: null, lidoEm: new Date(agora).toISOString(),
});

/** O pagamento foi lido (ou nem da para ler), mas nao casa com a venda: sem credito, para conferir a mao. */
export const semCreditoDaLI = (motivo, { origem = null, agora = new Date() } = {}) => ({ ...base(origem, agora), motivo });

/** `transacoes` e `recebiveis` como `lerTransacoesPagali` e `lerRecebiveisPagali` os devolvem (`itens`). */
export function resumoDoPagali({ numero, total, pagamento, transacoes, recebiveis }, { agora = new Date() } = {}) {
  const semCredito = (motivo) => semCreditoDaLI(motivo, { origem: "PAGALI", agora });
  const { transacaoId } = intermediarioDaLI(pagamento);
  const transacao = lista(transacoes).find((t) => t?.id && String(t.id) === transacaoId && String(t.externalId) === String(numero));
  if (!transacao) return semCredito("Pagamento não encontrado no Pagali");
  const pago = centavos(transacao.valor);
  const estornado = centavos(transacao.valorEstornado ?? 0);
  if (estornado > 0) return { ...semCredito("Venda com estorno no Pagali"), estornado: true, estornoParcial: estornado < pago };
  if (transacao.metodo !== "pix" || transacao.status !== "paid") return semCredito("O Pix não está como pago no Pagali");
  if (pago !== centavos(total)) return semCredito("O valor pago no Pagali é diferente do total da venda");

  // Um credito so. A saida do dinheiro para o banco (`debit`) nao vem com a transacao da venda; se um dia vier, nao se adivinha.
  const entradas = lista(recebiveis);
  const [entrada] = entradas;
  if (entradas.length !== 1 || entrada.tipo !== "credit" || String(entrada.transacaoId) !== transacaoId || !["paid", "waiting_funds"].includes(entrada.status)) {
    return semCredito("O recebimento no Pagali não ficou claro");
  }
  const taxa = centavos(entrada.taxa) + centavos(entrada.taxaDeAntecipacao ?? 0);
  if (centavos(entrada.valor) !== pago || !(taxa >= 0 && taxa < pago) || !entrada.pagamentoEm) return semCredito("O recebimento no Pagali não fecha com a venda");
  return { ...base("PAGALI", agora), liquido: (pago - taxa) / 100, taxa: taxa / 100, liberacao: entrada.pagamentoEm, liberado: entrada.status === "paid" };
}

/** `pagamentoMP` e o `GET /v1/payments/{id}` do Mercado Pago; nulo quando ele nao existe la. */
export function resumoDoCartaoLI({ numero, total, pagamento, pagamentoMP }, { agora = new Date() } = {}) {
  const semCredito = (motivo) => semCreditoDaLI(motivo, { origem: "MERCADO_PAGO", agora });
  const { transacaoId } = intermediarioDaLI(pagamento);
  const p = pagamentoMP;
  if (!p?.id || String(p.id) !== transacaoId || String(p.external_reference) !== String(numero)) return semCredito("Pagamento não encontrado no Mercado Pago");
  const pago = centavos(p.transaction_amount);
  const devolvido = centavos(p.transaction_amount_refunded ?? 0);
  if (p.status === "in_mediation") return { ...semCredito("Pagamento em mediação no Mercado Pago"), estornado: true, emMediacao: true };
  if (devolvido > 0 || ["refunded", "charged_back"].includes(p.status)) {
    return { ...semCredito("Venda com estorno no Mercado Pago"), estornado: true, estornoParcial: devolvido > 0 && devolvido < pago };
  }
  if (p.status !== "approved") return semCredito("O cartão não está como aprovado no Mercado Pago");
  if (pago !== centavos(total)) return semCredito("O valor pago no Mercado Pago é diferente do total da venda");
  // A taxa do cartao da LI vem em `fee_details` (no Mercado Livre e em `charges_details`). O juro do parcelamento pago pelo
  // comprador (`fee_payer: payer`) nao sai da loja.
  const taxa = lista(p.fee_details).filter((t) => t?.fee_payer === "collector").reduce((soma, t) => soma + centavos(t.amount), 0);
  const liquido = centavos(p.transaction_details?.net_received_amount);
  if (!(liquido > 0) || pago - taxa !== liquido || !p.money_release_date) return semCredito("O crédito no Mercado Pago não fecha com a venda");
  return { ...base("MERCADO_PAGO", agora), liquido: liquido / 100, taxa: taxa / 100, liberacao: p.money_release_date, liberado: p.money_release_status === "released" };
}
