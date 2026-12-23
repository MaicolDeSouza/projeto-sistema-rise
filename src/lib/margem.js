/**
 * Margem liquida do preco de venda (pedido do dono em 22/09/2026), sem imports.
 *
 * ESPELHA `calcularMargem` e `corDaMargem` de FormularioProduto.jsx, que ainda tem a
 * copia dele: aquele arquivo e da outra frente de trabalho, e unificar as duas fica
 * para quando ele puder ser mexido. Mudar o imposto (fixo em 6%, "futuramente
 * dinamico") pede mudar nos dois.
 */

export const IMPOSTO_PADRAO = 0.06;

/** Lucro em reais depois de tirar o custo e o imposto; nulo sem custo ou sem preco. */
export function lucroLiquido(preco, custo) {
  if (!(custo > 0) || !(preco > 0)) return null;
  return preco * (1 - IMPOSTO_PADRAO) - custo;
}

/** Lucro liquido como percentual do preco de venda. */
export function calcularMargem(preco, custo) {
  const lucro = lucroLiquido(preco, custo);
  return lucro === null ? null : (lucro / preco) * 100;
}

/**
 * % de lucro do cadastro de Produto e da edicao rapida: MARGEM sobre o preco de venda, com o imposto descontado do
 * lucro (pedido do dono em 23/12/2026: "Quero que mude tudo para margem. Nao usar mais markup"). De 24/10 a 23/12/2026
 * era o markup sobre o custo. O nome ficou (muitos usos); a conta e a mesma de `calcularMargem`. Espelha `calcularMarkup`
 * de FormularioProduto.jsx.
 */
export function calcularMarkup(preco, custo) {
  return calcularMargem(preco, custo);
}

/**
 * Margem SEM o imposto: (preco - custo) / preco, em %. Para as contas que nao descontam o imposto da venda (o "Se fechar
 * esta importacao" e o "Vale importar?" do Estudo de importacao). Nulo sem custo ou sem preco.
 */
export function margemSemImposto(preco, custo) {
  if (!(custo > 0) || !(preco > 0)) return null;
  return ((preco - custo) / preco) * 100;
}

/**
 * Preco que da a margem pedida (em %, sobre o preco, com o imposto): `preco = custo / (1 - imposto - margem/100)`.
 * Nulo sem custo ou quando a margem nao cabe (imposto + margem de 100% ou mais).
 */
export function precoDaMargem(custo, margem) {
  if (!(custo > 0) || !Number.isFinite(Number(margem))) return null;
  const divisor = 1 - IMPOSTO_PADRAO - Number(margem) / 100;
  return divisor > 0 ? custo / divisor : null;
}

/** A regra de cor de `corDaMargem` (o nome ficou): vermelho abaixo do custo, verde a partir de 60% de margem. */
export function corDoMarkup(preco, custo) {
  const markup = calcularMarkup(preco, custo);
  if (markup === null) return "text-suave";
  if (preco < custo) return "text-red-600";
  return markup >= 60 ? "text-emerald-600" : "text-yellow-600";
}

/**
 * Vermelho quando o preco fica ABAIXO do custo (prejuizo, nao margem baixa);
 * amarelo com margem abaixo de 60%; verde a partir de 60%.
 */
export function corDaMargem(preco, custo) {
  const margem = calcularMargem(preco, custo);
  if (margem === null) return "text-suave";
  if (preco < custo) return "text-red-600";
  return margem >= 60 ? "text-emerald-600" : "text-yellow-600";
}
