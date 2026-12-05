/**
 * Leitura de numero digitado no formato brasileiro. Puro: sem banco e sem rede.
 * A virgula e o decimal ("8,5"; "1.234,56"); sem virgula, o ponto so e milhar quando agrupa de tres em tres
 * e a parte inteira nao e 0 ("1.234"; "0.554" e decimal), senao e decimal ("8.5"), porque quem cola de planilha em ingles manda "0.5548".
 */
export function lerNumeroBrasileiro(texto) {
  if (typeof texto === "number") return Number.isFinite(texto) ? texto : null;
  if (typeof texto !== "string") return null;
  let t = texto.replace(/R\$|US\$|\$|\s/g, "");
  if (!t) return null;
  if (t.includes(",")) t = t.replace(/\./g, "").replace(",", ".");
  else if (/^-?[1-9]\d{0,2}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, "");
  if (!/^-?\d+(\.\d+)?$/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

/** 10.8 (percentual digitado) vira 0.108 (fracao que a conta usa). Arredonda a 8 casas para tirar o ruido do ponto flutuante. */
export function percentualParaFracao(percentual) {
  return Math.round((percentual / 100) * 1e8) / 1e8;
}
