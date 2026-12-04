/**
 * Regras puras da aba "Reclamacoes" do cadastro do cliente (Pos-venda, 04/12/2026), para a tela e o teste lerem a mesma
 * coisa. Sem imports: o componente de cliente as usa.
 */

/** A aba so existe quando o cliente tem 1 ou mais reclamacoes (regra 4: sem dado, sem aba). */
export function abaDeReclamacoesVisivel(total) {
  return Number(total) >= 1;
}

/**
 * A aba que abre ao entrar na pagina. `?aba=reclamacoes` e o link do botao do Telegram; so vale com a aba existindo, senao
 * o cadastro abre na primeira aba como sempre. `aba` pode ser lista (parametro repetido na URL): nesse caso nao vale.
 */
export function abaInicialDoCliente({ aba, total }) {
  return aba === "reclamacoes" && abaDeReclamacoesVisivel(total) ? "reclamacoes" : null;
}

/** O numero vermelho no titulo da aba: so com 2 ou mais, que e o ponto em que o Rise sugere bloquear. */
export function marcadorDeReclamacoes(total) {
  return Number(total) >= 2 ? Number(total) : null;
}
