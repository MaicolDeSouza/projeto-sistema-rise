/**
 * Regras puras do comparativo do estudo de importacao (tela, PDF e Excel usam as mesmas). Sem banco e sem rede: serve ao
 * cliente. So le o resultado de `calcularCenario`; nada aqui arredonda (quem mostra arredonda).
 */

export const REGIMES = [
  ["simples", "Simples Nacional"],
  ["presumido", "Lucro Presumido"],
  ["real", "Lucro Real"],
];
export const REGIMES_BANCO = { SIMPLES: "simples", PRESUMIDO: "presumido", REAL: "real" };

/** "SIMPLES" (como o banco guarda) -> "simples"; qualquer outra coisa cai no Simples, o padrao da tela. */
export const regimeEmMinusculo = (valor) => REGIMES_BANCO[valor] ?? "simples";

/**
 * O tipo do cenario de MENOR total em cada regime, ou null quando nenhum tem valor. Cenario ligado e vazio (total 0) nao
 * e "o menor"; empate fica com o primeiro na ordem aereo, maritimo, courier.
 * @param {Array<{ tipo: string, totais: Record<string, number> }>} resultados
 */
export function menorPorRegime(resultados) {
  const saida = {};
  for (const [regime] of REGIMES) {
    let melhor = null;
    for (const r of resultados) {
      const total = r.totais[regime];
      if (!(total > 0)) continue;
      if (!melhor || total < melhor.total) melhor = { tipo: r.tipo, total };
    }
    saida[regime] = melhor?.tipo ?? null;
  }
  return saida;
}

/** O multiplicador "×4,26" para a tela e o PDF. */
export const emMultiplicador = (valor) =>
  valor === null || valor === undefined ? "—" : `×${Number(valor).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
