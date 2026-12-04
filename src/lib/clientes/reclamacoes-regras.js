/**
 * A regra pura do Bloquear (Pos-venda, 04/12/2026), sem banco, para a tela de cliente e o servidor lerem a mesma coisa.
 */

/** Dois ou mais registros de reclamacao e o ponto em que o Rise sugere bloquear (o dono decide). */
export const LIMITE_DE_RECLAMACOES = 2;

export function podeBloquear(total) {
  return Number(total) >= LIMITE_DE_RECLAMACOES;
}
