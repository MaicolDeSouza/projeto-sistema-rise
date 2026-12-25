/**
 * As situacoes do pedido de venda no Bling que o Rise escreve. Regra do dono em 25/12/2026: a conta lancada libera a venda para
 * separar, entao a venda confirmada pelo Rise ja vai para "Em andamento", paga ou nao; quem diz o que falta receber sao as
 * contas (o Pago de cada parcela, `parcelas.js`). Ate esse dia, "Em andamento" era a chave "Pago" da venda inteira.
 *
 * Medido no Bling real em 24/12/2026 com o ZZ-TESTE-BLING (pedido criado e apagado no mesmo script):
 * `PATCH /pedidos/vendas/{id}/situacoes/{idSituacao}` devolve 204; repetir a mesma situacao devolve 400 com "A venda
 * possui a mesma situacao" (aqui conta como feito). Os ids sao os do modulo Vendas da conta (GET /situacoes/modulos).
 */
export const SITUACAO_NO_BLING = { EM_ABERTO: 6, EM_ANDAMENTO: 15, VERIFICADO: 24 };

/** A resposta do PATCH conta como feita? (204, ou o 400 de "mesma situacao".) */
export function situacaoFoiAceita(resposta) {
  if (resposta?.ok) return true;
  return Number(resposta?.status) === 400 && /mesma situa/i.test(JSON.stringify(resposta?.dados ?? ""));
}
