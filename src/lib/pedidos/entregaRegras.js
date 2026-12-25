/**
 * "Marcar como entregue" a mao (pedido do dono em 25/12/2026: "Como funciona caso eu precise marcar como entregue de forma
 * manual?"): so a venda do Bling (inclui a criada pelo Rise), porque no Mercado Livre e na Loja Integrada a entrega vem do
 * canal. Grava a data no Rise e passa o pedido para "Atendido" no Bling. Regras puras, sem banco: a tela tambem usa.
 *
 * Medido no Bling real em 25/12/2026 com o ZZ-TESTE-BLING (pedido criado e apagado no mesmo script): "Atendido" e o id 9,
 * o PATCH devolve 204, a volta para 15 e 6 tambem, e o estoque NAO muda (6 fisico / 5 disponivel em todas as situacoes).
 *
 * `ENTREGA_LIGADA`: nasceu desligada; o dono viu esse numero e mandou ligar em 25/12/2026 ("Pode ligar"). Voltar para
 * `false` apaga o botao da tela e faz a ferramenta do MCP recusar.
 */
export const ENTREGA_LIGADA = true;
export const MOTIVO_DESLIGADA = "Marcar como entregue está desligado";

export const ATENDIDO_NO_BLING = 9;
export const CANCELADO_NO_BLING = 12;

const JA_ENTREGUE = new Set(["ENTREGUE", "FINALIZADO"]);

/**
 * O que a venda oferece: { acao: "marcar" | "desfazer", motivo }. Com `motivo` o botao fica apagado (regra 8).
 * A marca so vale enquanto o Bling continua em "Atendido": tirado de la, a venda volta a oferecer o "marcar".
 */
export function acaoDeEntrega({ origem, status, entregueAMao = null } = {}) {
  if (origem !== "BLING") return { acao: "marcar", motivo: "A entrega desta venda vem do canal de venda" };
  if (JA_ENTREGUE.has(status)) return entregueAMao ? { acao: "desfazer", motivo: null } : { acao: "marcar", motivo: "Venda já entregue" };
  if (status === "CANCELADO") return { acao: "marcar", motivo: "Venda cancelada" };
  if (status === "DEVOLVIDO") return { acao: "marcar", motivo: "Venda devolvida" };
  return { acao: "marcar", motivo: null };
}
