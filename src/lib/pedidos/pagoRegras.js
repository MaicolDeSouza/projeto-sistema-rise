/**
 * Venda do Bling marcada como PAGA pelo Rise (pedido do dono em 24/12/2026: a chave "Pago" do cartao Pagamento e o
 * "Marcar como pago" dos tres pontinhos da lista). O status da venda do Bling no Rise vem da SITUACAO do pedido no
 * Bling ("Em aberto" = Aguardando pagamento, "Em andamento" ou "Verificado" = Pago): marcar como pago e passar o pedido
 * para "Em andamento"; desmarcar volta para "Em aberto". Regras puras, sem banco: a tela tambem usa.
 *
 * Medido no Bling real em 24/12/2026 com o ZZ-TESTE-BLING (pedido criado e apagado no mesmo script):
 * `PATCH /pedidos/vendas/{id}/situacoes/{idSituacao}` devolve 204; repetir a mesma situacao devolve 400 com "A venda
 * possui a mesma situacao" (aqui conta como feito). Os ids sao os do modulo Vendas da conta (GET /situacoes/modulos).
 */
export const SITUACAO_NO_BLING = { EM_ABERTO: 6, EM_ANDAMENTO: 15, VERIFICADO: 24 };

/** O pedido do Bling esta numa situacao que o Rise le como "Pago"? */
export const situacaoEPaga = (idDaSituacao) => [SITUACAO_NO_BLING.EM_ANDAMENTO, SITUACAO_NO_BLING.VERIFICADO].includes(Number(idDaSituacao));

/** A situacao que a chave pede: ligada, "Em andamento"; desligada, "Em aberto". */
export const situacaoDaChave = (pago) => (pago ? SITUACAO_NO_BLING.EM_ANDAMENTO : SITUACAO_NO_BLING.EM_ABERTO);

// Depois de paga a venda segue no proprio Rise (pecas, separacao): ai ainda da para desmarcar.
const PAGA_E_PARADA = new Set(["PAGO", "AGUARDANDO_PECAS", "EM_SEPARACAO"]);

/**
 * O que a linha da lista oferece: { acao: "marcar" | "desmarcar", motivo }. Com `motivo` o item fica apagado (regra 8).
 * So a venda criada no Bling: no Mercado Livre e na Loja Integrada o pagamento vem do canal.
 */
export function acaoDePagamento({ origem, status } = {}) {
  if (origem !== "BLING") return { acao: "marcar", motivo: "O pagamento desta venda vem do canal de venda" };
  if (status === "AGUARDANDO_PAGAMENTO") return { acao: "marcar", motivo: null };
  if (PAGA_E_PARADA.has(status)) return { acao: "desmarcar", motivo: null };
  return { acao: "marcar", motivo: status === "CANCELADO" ? "Venda cancelada" : "Venda já enviada" };
}

/** A resposta do PATCH conta como feita? (204, ou o 400 de "mesma situacao".) */
export function situacaoFoiAceita(resposta) {
  if (resposta?.ok) return true;
  return Number(resposta?.status) === 400 && /mesma situa/i.test(JSON.stringify(resposta?.dados ?? ""));
}
