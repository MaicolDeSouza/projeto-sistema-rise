/**
 * Conta do estudo de importacao, regime comum (aereo): a mesma da planilha da consultoria CBW, aba "Calculo".
 * Funcao pura: sem banco, sem rede, sem data. Provada a centavo em scripts/teste-importacao.js.
 *
 * Duas decisoes que fazem o total bater com o Excel da CBW:
 * - A conta corre SEM arredondar; quem mostra (tela, PDF, planilha) arredonda a 2 casas.
 * - Aliquotas chegam em fracao (0.108, nao 10,8).
 *
 * Maritimo e courier sao outra conta (AFRMM, W/M, RTS) e entram em outra tarefa; ate la recusam com erro claro.
 */

export const DIVISOR_PADRAO = { AEREO: 167, COURIER: 200 };

// IOF, frete e despesas em dolar viram reais pela mesma taxa do estudo, como a CBW faz.
const emReais = (d, taxa) => (d.moeda === "USD" ? d.valor * taxa : d.valor);
const emDolar = (d, taxa) => (d.moeda === "USD" ? d.valor : d.valor / taxa);
const soma = (lista, f) => lista.reduce((s, x) => s + f(x), 0);
const divisao = (a, b) => (b ? a / b : null);

const ALIQUOTAS = ["ii", "ipi", "pis", "cofins", "icms"];
// Aliquota faltando conta como 0 (nunca NaN) e vira aviso: a tela nao pode esconder de onde veio o numero.
const aliquota = (item, campo) => (Number.isFinite(item[campo]) ? item[campo] : 0);

function pesosDoRateio(itens, rateio, valoresUsd, avisos) {
  if (!itens.length) return [];
  let base = valoresUsd;
  if (rateio === "PESO") {
    const pesos = itens.map((i) => (Number.isFinite(i.pesoKg) ? i.pesoKg * i.quantidade : null));
    // So rateia por peso se TODOS tem peso; um item sem peso ficaria com custo zero de frete.
    if (pesos.every((p) => p != null && p > 0)) base = pesos;
    else avisos.push({ codigo: "RATEIO_SEM_PESO", texto: "Nem todos os itens têm peso; o rateio foi feito pelo valor." });
  }
  const total = soma(base, (x) => x);
  // Todos os itens com valor zero: divide em partes iguais, senao 0/0 viraria NaN no estudo inteiro.
  return base.map((x) => (total > 0 ? x / total : 1 / itens.length));
}

export function calcularCenario({ taxa, embalagemUsd = 0, rateio = "VALOR", itens, cenario }) {
  const { tipo } = cenario;
  if (tipo !== "AEREO") throw new Error(`tipo de cenario ainda nao suportado: ${tipo}`);

  const avisos = [];
  const despesas = cenario.despesas || [];
  const divisor = cenario.divisor || DIVISOR_PADRAO[tipo];

  // Frete: o que manda e o maior entre o peso real e o peso volumetrico; a tela precisa dizer qual (erro que motivou o estudo).
  const pesoVolumetrico = (cenario.volumeM3 || 0) * divisor;
  const porVolume = pesoVolumetrico > (cenario.pesoBrutoKg || 0);
  const quantidadeCobrada = Math.max(cenario.pesoBrutoKg || 0, pesoVolumetrico);
  const cobrado = { quantidade: quantidadeCobrada, unidade: "kg", porVolume, pesoBrutoKg: cenario.pesoBrutoKg || 0 };
  if (porVolume) {
    avisos.push({
      codigo: "COBRADO_POR_VOLUME",
      texto: `Cobrado por volume: ${quantidadeCobrada} kg; a carga pesa ${cenario.pesoBrutoKg || 0} kg.`,
    });
  }

  const linhasFrete = despesas.filter((d) => d.entra === "FRETE");
  const freteUsd = quantidadeCobrada * (cenario.tarifaUsd || 0) + soma(linhasFrete, (d) => emDolar(d, taxa));
  const freteSeguroReais = (freteUsd + (cenario.seguroUsd || 0)) * taxa;

  const valoresUsd = itens.map((i) => i.quantidade * i.precoUsd);
  const mercadoriaUsd = soma(valoresUsd, (v) => v);
  const pesos = pesosDoRateio(itens, rateio, valoresUsd, avisos);

  // IOF sobre o frete (como a CBW, B7 = frete x 3,5%); a mercadoria so entra se o estudo mandar. Fica em "outras".
  const baseIofUsd = freteUsd + (cenario.iofSobreMercadoria ? mercadoriaUsd + embalagemUsd : 0);
  const iof = ((cenario.iofPercentual || 0) / 100) * baseIofUsd * taxa;

  const acessoriasTotal = soma(
    despesas.filter((d) => d.entra === "BASE_ICMS"),
    (d) => emReais(d, taxa),
  );
  const outrasTotal =
    soma(
      despesas.filter((d) => d.entra === "OUTRAS"),
      (d) => emReais(d, taxa),
    ) + iof;

  const linhas = itens.map((item, n) => {
    const p = pesos[n];
    const taxaDoItem = {};
    for (const campo of ALIQUOTAS) taxaDoItem[campo] = aliquota(item, campo);
    if (ALIQUOTAS.some((campo) => !Number.isFinite(item[campo]))) {
      avisos.push({ codigo: "ITEM_SEM_ALIQUOTA", texto: `O item "${item.descricao}" está sem alguma alíquota; ela foi contada como 0%.` });
    }

    // A embalagem (Packaging cost da CBW) e rateada pelo valor e entra na mercadoria do item.
    const mercadoriaItem = (valoresUsd[n] + embalagemUsd * (mercadoriaUsd > 0 ? valoresUsd[n] / mercadoriaUsd : p)) * taxa;
    const cif = mercadoriaItem + freteSeguroReais * p;
    const ii = cif * taxaDoItem.ii;
    const ipi = (cif + ii) * taxaDoItem.ipi;
    const pis = cif * taxaDoItem.pis;
    const cofins = cif * taxaDoItem.cofins;
    const acess = acessoriasTotal * p;
    // ICMS "por dentro": o proprio imposto faz parte da base, por isso divide por (1 - aliquota).
    const baseIcms = (cif + ii + ipi + pis + cofins + acess) / (1 - taxaDoItem.icms);
    const icms = baseIcms * taxaDoItem.icms;
    const st = item.st ? baseIcms * (1 + (item.mva || 0)) * taxaDoItem.icms - icms : 0;
    const outras = outrasTotal * p;
    const simples = cif + ii + ipi + pis + cofins + icms + st + acess + outras;
    return { item, mercadoriaItem, cif, ii, ipi, pis, cofins, icms, st, acess, outras, simples, presumido: simples - icms - ipi, real: simples - ipi - pis - cofins - icms };
  });

  const totalDe = (campo) => soma(linhas, (l) => l[campo]);
  // Sem itens nao ha como ratear: frete, acessorias e outras entram direto nos totais (estudo so de despesas).
  const mercadoria = totalDe("mercadoriaItem");
  const temItens = linhas.length > 0;
  const totais = {
    mercadoria,
    freteSeguro: freteSeguroReais,
    cif: mercadoria + freteSeguroReais,
    ii: totalDe("ii"),
    ipi: totalDe("ipi"),
    pis: totalDe("pis"),
    cofins: totalDe("cofins"),
    icms: totalDe("icms"),
    st: totalDe("st"),
    iof,
    afrmm: 0,
    acessorias: acessoriasTotal,
    outras: outrasTotal,
    simples: 0,
    presumido: 0,
    real: 0,
  };
  if (temItens) {
    totais.simples = totalDe("simples");
    totais.presumido = totalDe("presumido");
    totais.real = totalDe("real");
  } else {
    totais.simples = totais.cif + totais.acessorias + totais.outras;
    totais.presumido = totais.simples;
    totais.real = totais.simples;
  }

  return {
    tipo,
    cobrado,
    freteUsd,
    totais,
    multiplicador: {
      simples: divisao(totais.simples, mercadoria),
      presumido: divisao(totais.presumido, mercadoria),
      real: divisao(totais.real, mercadoria),
    },
    itens: linhas.map((l) => ({
      id: l.item.id,
      mercadoria: l.mercadoriaItem,
      simples: l.simples,
      presumido: l.presumido,
      real: l.real,
      unitario: {
        simples: divisao(l.simples, l.item.quantidade),
        presumido: divisao(l.presumido, l.item.quantidade),
        real: divisao(l.real, l.item.quantidade),
      },
    })),
    avisos,
  };
}
