/**
 * O que o estudo calcula sozinho a partir dos itens (05/12/2026, pedido do dono): o volume de cada linha, o peso bruto e o
 * volume dos cenarios, e as despesas fixas comuns aos 3 cenarios. Puro (sem banco): a tela usa ao vivo e o servidor
 * (lerEstudo, PDF, Excel, lista) usa igual, para nunca divergirem.
 */

export const PERCENTUAL_EMBALAGEM_PADRAO = 0.15;
/**
 * Quanto o volume embarcado passa do volume das pecas nuas (medida x quantidade): saquinho, caixa e folga. 250% (3,5 vezes)
 * veio de carga real de modulos (caixa de 1.000 reles, 46x32x32 cm, ~3,4 vezes a peca) e da densidade usual de eletronicos
 * embalados (150 a 350 kg/m3); pedido do dono em 05/12/2026. Os 15% de embalagem ficam so para o peso.
 */
export const PERCENTUAL_ACOMODACAO_PADRAO = 2.5;

const finito = (n) => typeof n === "number" && Number.isFinite(n);
const arredondar = (n, casas) => Math.round(n * 10 ** casas) / 10 ** casas;

/**
 * O volume de cada linha (m3), na ordem dos itens: { valor, origem }.
 * - MANUAL: digitado na linha (`volumeM3`).
 * - CADASTRO: quantidade x volume por unidade das medidas do cadastro (`volumeSistemaM3`).
 * - ESTIMADO: sem medidas, pelo peso da linha na mesma proporcao kg -> m3 das linhas que tem medida (o "~" da tela).
 * - null: sem medida e sem como estimar.
 * @param {Array<{ quantidade: number, pesoKg: number|null, volumeM3?: number|null, volumeSistemaM3?: number|null }>} itens
 */
export function volumesDosItens(itens) {
  const conhecidos = itens.map((i) => {
    if (finito(i.volumeM3)) return { valor: i.volumeM3, origem: "MANUAL" };
    // `embalado` so aparece quando verdadeiro: a medida do cadastro ja e a da peca com embalagem (09/12/2026).
    if (finito(i.volumeSistemaM3) && i.volumeSistemaM3 > 0) return { valor: (i.quantidade || 0) * i.volumeSistemaM3, origem: "CADASTRO", ...(i.volumeEmbalado ? { embalado: true } : {}) };
    return null;
  });
  // Proporcao m3 por kg das linhas com volume conhecido E peso: a estimativa so vale para carga parecida.
  let somaVolume = 0;
  let somaPeso = 0;
  itens.forEach((i, n) => {
    const peso = finito(i.pesoKg) ? i.pesoKg * (i.quantidade || 0) : 0;
    if (conhecidos[n] && peso > 0) {
      somaVolume += conhecidos[n].valor;
      somaPeso += peso;
    }
  });
  const razao = somaPeso > 0 ? somaVolume / somaPeso : null;
  return itens.map((i, n) => {
    if (conhecidos[n]) return conhecidos[n];
    const peso = finito(i.pesoKg) ? i.pesoKg * (i.quantidade || 0) : 0;
    return razao !== null && peso > 0 ? { valor: peso * razao, origem: "ESTIMADO" } : { valor: null, origem: null };
  });
}

/** Soma dos pesos das linhas (kg), sem o acrescimo de embalagem. */
export const pesoDosItens = (itens) => itens.reduce((s, i) => s + (finito(i.pesoKg) ? i.pesoKg * (i.quantidade || 0) : 0), 0);

/** Soma dos volumes das linhas (m3), com os estimados. */
export const volumeDosItens = (itens) => volumesDosItens(itens).reduce((s, v) => s + (v.valor ?? 0), 0);

/**
 * O peso das linhas com o % de embalagem (kg, sem arredondar). A linha cujo peso ja e o da peca COM embalagem do cadastro
 * (`pesoEmbalado`, 09/12/2026) entra como esta: o % em cima dela contaria a embalagem duas vezes.
 * Sem nenhuma linha embalada a conta e a de sempre, com a mesma ordem das operacoes (estudo antigo nao muda um centavo).
 */
export function pesoComEmbalagem(itens, percentual) {
  if (!itens.some((i) => i.pesoEmbalado)) return pesoDosItens(itens) * (1 + percentual);
  return itens.reduce((s, i) => {
    const peso = finito(i.pesoKg) ? i.pesoKg * (i.quantidade || 0) : 0;
    return s + (i.pesoEmbalado ? peso : peso * (1 + percentual));
  }, 0);
}

/**
 * O volume das linhas com o % de acomodacao (m3, sem arredondar). A linha com a medida COM embalagem do cadastro
 * (`embalado`) entra como esta; a medida da peca nua e o volume digitado na linha ganham o %, como sempre. A linha
 * ESTIMADA pelo peso segue a proporcao das que tem medida, ja com a acomodacao delas: carga toda embalada nao infla a
 * estimada, carga toda nua da o mesmo de antes.
 */
export function volumeComAcomodacao(itens, acomodacao) {
  const volumes = volumesDosItens(itens);
  if (!volumes.some((v) => v.embalado)) return volumes.reduce((s, v) => s + (v.valor ?? 0), 0) * (1 + acomodacao);
  let nu = 0;
  let embalado = 0;
  let estimado = 0;
  for (const v of volumes) {
    if (v.valor === null) continue;
    if (v.origem === "ESTIMADO") estimado += v.valor;
    else if (v.embalado) embalado += v.valor;
    else nu += v.valor;
  }
  const medido = nu + embalado;
  const acomodado = nu * (1 + acomodacao) + embalado;
  return acomodado + (medido > 0 ? estimado * (acomodado / medido) : estimado * (1 + acomodacao));
}

/**
 * Peso bruto e volume automaticos de um cenario (3 casas no peso, 4 no volume, as do banco): o peso e a soma dos itens +
 * % de embalagem; o volume e a soma dos itens + % de acomodacao (a embalagem nao entra de novo no volume). O item que ja
 * vem com a medida embalada do cadastro fica fora dos dois % (`pesoComEmbalagem`, `volumeComAcomodacao`).
 */
export function automaticosDosItens(itens, percentual = PERCENTUAL_EMBALAGEM_PADRAO, acomodacao = PERCENTUAL_ACOMODACAO_PADRAO) {
  const p = finito(percentual) && percentual >= 0 ? percentual : PERCENTUAL_EMBALAGEM_PADRAO;
  const a = finito(acomodacao) && acomodacao >= 0 ? acomodacao : PERCENTUAL_ACOMODACAO_PADRAO;
  return {
    pesoBrutoKg: arredondar(pesoComEmbalagem(itens, p), 3),
    volumeM3: arredondar(volumeComAcomodacao(itens, a), 4),
  };
}

/** O cenario com peso bruto e volume automaticos no lugar dos gravados, quando nao foram digitados. */
export function cenarioComAutomaticos(cenario, automaticos) {
  return {
    ...cenario,
    pesoBrutoKg: cenario.pesoBrutoManual ? cenario.pesoBrutoKg : automaticos.pesoBrutoKg,
    volumeM3: cenario.volumeManual ? cenario.volumeM3 : automaticos.volumeM3,
  };
}

// ---------- despesas fixas ----------

// Como a despesa se comporta (pedido do dono em 06/12/2026): fixa por processo ou variando com a carga. Sem o campo
// (gravada antes) conta como fixa: quase 70% das despesas de uma importacao sao por processo (despachante, CBW, taxas).
export const NATUREZAS = [
  ["FIXA", "Fixa"],
  ["PESO", "Varia com o peso"],
  ["VALOR", "Varia com o valor"],
  ["NCM", "Varia com os NCMs"],
];
export const naturezaDe = (d) => (NATUREZAS.some(([v]) => v === d?.natureza) ? d.natureza : "FIXA");

const mesmaDespesa = (a, b, valorDe) =>
  a.nome === b.nome && a.moeda === b.moeda && a.entra === b.entra && naturezaDe(a) === naturezaDe(b) && valorDe(a.valor) === valorDe(b.valor);

/**
 * As despesas fixas como um cenario as ve: as comuns do estudo com o que o cenario mudou.
 * Estado: COMUM (preto, igual nos 3), EDITADA (ambar, so neste cenario; `comum` guarda a do estudo), REMOVIDA (riscada,
 * nao entra na conta), EXTRA (so deste cenario, ambar). Mudanca que aponta para fixa comum que nao existe mais sai.
 * `valorDe` le o valor para comparar (a tela guarda o texto digitado, "35,5").
 * @returns {Array<{ id, nome, moeda, valor, entra, estado, comum? }>}
 */
export function fixasDoCenario(comuns = [], mudancas = [], valorDe = Number) {
  const porId = new Map(mudancas.filter((m) => m.estado !== "EXTRA").map((m) => [m.id, m]));
  const lista = comuns.map((c) => {
    const m = porId.get(c.id);
    if (!m) return { ...c, estado: "COMUM" };
    if (m.estado === "REMOVIDA") return { ...c, estado: "REMOVIDA" };
    // Editada igual a comum volta a ser comum (quem desfaz a edicao digitando o mesmo valor).
    if (mesmaDespesa(m, c, valorDe)) return { ...c, estado: "COMUM" };
    return { id: c.id, nome: m.nome, moeda: m.moeda, valor: m.valor, entra: m.entra, natureza: naturezaDe(m), estado: "EDITADA", comum: c };
  });
  return [...lista, ...mudancas.filter((m) => m.estado === "EXTRA").map((m) => ({ ...m, estado: "EXTRA" }))];
}

/** O que o cenario guarda de mudanca, a partir da lista vista (o inverso de fixasDoCenario). */
export const mudancasDasFixas = (vistas) =>
  vistas
    .filter((f) => f.estado !== "COMUM")
    .map((f) => ({ id: f.id, estado: f.estado, nome: f.nome, moeda: f.moeda, valor: f.valor, entra: f.entra, natureza: naturezaDe(f) }));

/** As despesas que entram na conta do cenario: as da rota e as fixas que valem nele, cada uma com o grupo. */
export function despesasDaConta(rota = [], comuns = [], mudancas = []) {
  return [
    ...rota.map((d) => ({ ...d, grupo: "ROTA" })),
    ...fixasDoCenario(comuns, mudancas)
      .filter((f) => f.estado !== "REMOVIDA")
      .map((f) => ({ nome: f.nome, moeda: f.moeda, valor: f.valor, entra: f.entra, natureza: naturezaDe(f), grupo: "FIXA" })),
  ];
}

/** Total em reais de uma lista de despesas (dolar pela taxa do estudo). */
export const totalEmReais = (despesas, taxa) => despesas.reduce((s, d) => s + (Number(d.valor) || 0) * (d.moeda === "USD" ? taxa : 1), 0);

/**
 * As despesas que entram na conta divididas em fixas e as que variam com a carga, em reais, com o subtotal de cada
 * natureza (peso, valor, NCMs). Sao as fixas que baixam o custo por peca quando o pedido cresce.
 */
export function despesasPorNatureza(despesas, taxa) {
  const fixas = despesas.filter((d) => naturezaDe(d) === "FIXA");
  const variaveis = despesas.filter((d) => naturezaDe(d) !== "FIXA");
  return {
    fixas,
    variaveis,
    totalFixas: totalEmReais(fixas, taxa),
    totalVariaveis: totalEmReais(variaveis, taxa),
    porNatureza: Object.fromEntries(NATUREZAS.map(([v]) => [v, totalEmReais(despesas.filter((d) => naturezaDe(d) === v), taxa)])),
  };
}
