/**
 * Conferencia de vendas, entrega 2 (05/12/2026, spec 2026-12-05-conferencia-de-vendas-design.md): que embalagem vale em
 * cada canal, o peso digitado e a chave da baixa do insumo. Puro: sem banco, roda na tela e no servidor.
 */

const NOME_DO_CANAL = { BLING: "do Bling", LOJA_INTEGRADA: "da Loja Integrada", SHOPEE: "da Shopee", MERCADO_LIVRE: "do Mercado Livre" };

/** Saquinho so em venda do Mercado Livre; Bling e Loja Integrada vao sempre em caixa de papelao (decisao do dono). */
export function tiposDoCanal(canal) {
  return canal === "MERCADO_LIVRE" ? ["CAIXA", "SAQUINHO"] : ["CAIXA"];
}

export const RECUSAS_DA_EMBALAGEM = Object.freeze({
  naoConcluida: "Confira todos os itens antes.",
  naoAchada: "Embalagem não encontrada.",
  peso: "Informe o peso do pacote (até 30 kg).",
  foraDoCanal: (canal) => `Venda ${NOME_DO_CANAL[canal] ?? "deste canal"} vai em caixa de papelão.`,
});

/** O peso do pacote em kg, com virgula ou ponto e ate 3 casas; nulo quando nao e um peso de 0 a 30 kg. */
export function lerPeso(valor) {
  const numero = typeof valor === "number" ? valor : Number(String(valor ?? "").trim().replace(",", "."));
  if (!Number.isFinite(numero) || numero <= 0 || numero > 30) return null;
  return Math.round(numero * 1000) / 1000;
}

/**
 * Uma chave por escolha: a chave devolvida (troca, Desfazer, Reabrir) nunca baixa de novo (`consumirInsumo` responde
 * "repetido"), entao voltar a uma embalagem ja usada precisa de chave nova.
 */
export function chaveDaEmbalagem(conferenciaId, agora = Date.now()) {
  return `conferencia:${conferenciaId}:embalagem:${agora}`;
}
