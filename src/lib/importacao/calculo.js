/**
 * Conta do estudo de importacao, regime comum (aereo): a mesma da planilha da consultoria CBW, aba "Calculo".
 * Funcao pura: sem banco, sem rede, sem data. Provada a centavo em scripts/teste-importacao.js.
 *
 * Duas decisoes que fazem o total bater com o Excel da CBW:
 * - A conta corre SEM arredondar; quem mostra (tela, PDF, planilha) arredonda a 2 casas.
 * - Aliquotas chegam em fracao (0.108, nao 10,8).
 *
 * Maritimo (W/M e AFRMM) e courier (RTS, sem IPI/PIS/COFINS) seguem a spec do estudo; cada um muda so o frete e a
 * tributacao, o rateio entre os itens e o mesmo.
 */

export const DIVISOR_PADRAO = { AEREO: 167, COURIER: 200 };
const TIPOS = ["AEREO", "MARITIMO", "COURIER"];
const AFRMM_PERCENTUAL = 0.08;
const II_COURIER = 0.6;
const ICMS_REMESSA_PADRAO = 0.17;
const LIMITE_COURIER_USD = 3000;

// IOF, frete e despesas em dolar viram reais pela mesma taxa do estudo, como a CBW faz.
const emReais = (d, taxa) => (d.moeda === "USD" ? d.valor * taxa : d.valor);
const emDolar = (d, taxa) => (d.moeda === "USD" ? d.valor : d.valor / taxa);
const soma = (lista, f) => lista.reduce((s, x) => s + f(x), 0);
// Texto de aviso: pt-BR com no maximo 3 casas (1,1 m3 x 167 daria 183.70000000000002 no ponto flutuante).
const emKg = (n) => Number(n).toLocaleString("pt-BR", { maximumFractionDigits: 3 });
const emM3 = (n) => Number(n).toLocaleString("pt-BR", { maximumFractionDigits: 4 });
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
  if (!TIPOS.includes(tipo)) throw new Error(`tipo de cenario nao suportado: ${tipo}`);
  // Taxa zero ou aliquota de ICMS de 100% dividiriam por zero e espalhariam Infinity pelo estudo inteiro.
  if (!Number.isFinite(taxa) || taxa <= 0) throw new Error("A taxa de câmbio precisa ser maior que zero.");
  const courier = tipo === "COURIER";
  const icmsRemessa = Number.isFinite(cenario.icmsRemessa) ? cenario.icmsRemessa : ICMS_REMESSA_PADRAO;
  if (courier && icmsRemessa >= 1) throw new Error("A alíquota de ICMS da remessa precisa ser menor que 100%.");
  if (!courier && itens.some((i) => Number.isFinite(i.icms) && i.icms >= 1)) {
    throw new Error("A alíquota de ICMS de um item precisa ser menor que 100%.");
  }

  const avisos = [];
  const despesas = cenario.despesas || [];
  const divisor = cenario.divisor || DIVISOR_PADRAO[tipo];

  // Frete: o que manda e o maior entre o peso real e o peso volumetrico; a tela precisa dizer qual (erro que motivou o estudo).
  // No maritimo (LCL) vale o W/M: 1 m3 e 1 tonelada se equivalem, e cobra-se o maior dos dois, em m3.
  const pesoBruto = cenario.pesoBrutoKg || 0;
  const maritimo = tipo === "MARITIMO";
  const medidaVolume = maritimo ? cenario.volumeM3 || 0 : (cenario.volumeM3 || 0) * divisor;
  const medidaPeso = maritimo ? pesoBruto / 1000 : pesoBruto;
  const porVolume = medidaVolume > medidaPeso;
  const quantidadeCobrada = Math.max(medidaPeso, medidaVolume);
  const cobrado = { quantidade: quantidadeCobrada, unidade: maritimo ? "m3" : "kg", porVolume, pesoBrutoKg: pesoBruto };
  if (porVolume && !maritimo) {
    avisos.push({
      codigo: "COBRADO_POR_VOLUME",
      // O volume em m3 junto (pedido do dono em 06/12/2026: "adicione os valores sempre de volume e peso nessa informacao").
      texto: `Cobrado por volume: ${emKg(quantidadeCobrada)} kg (${emM3(cenario.volumeM3 || 0)} m³); a carga pesa ${emKg(cenario.pesoBrutoKg || 0)} kg.`,
    });
  }

  const linhasFrete = despesas.filter((d) => d.entra === "FRETE");
  const freteUsd = quantidadeCobrada * (cenario.tarifaUsd || 0) + soma(linhasFrete, (d) => emDolar(d, taxa));
  const freteSeguroReais = (freteUsd + (cenario.seguroUsd || 0)) * taxa;

  const valoresUsd = itens.map((i) => i.quantidade * i.precoUsd);
  const mercadoriaUsd = soma(valoresUsd, (v) => v);
  const pesos = pesosDoRateio(itens, rateio, valoresUsd, avisos);

  // IOF sobre o frete (como a CBW, B7 = frete x 3,5%); a mercadoria so entra se o estudo mandar. Fica em "outras".
  // Valor aduaneiro do courier (mercadoria + frete + seguro) em US$: o limite da remessa simplificada e sobre ele.
  if (courier && mercadoriaUsd + embalagemUsd + freteUsd + (cenario.seguroUsd || 0) > LIMITE_COURIER_USD) {
    avisos.push({ codigo: "PASSA_LIMITE_COURIER", texto: "Passa do limite de US$3.000 do courier; não pode ir por remessa simplificada." });
  }

  const baseIofUsd = freteUsd + (cenario.iofSobreMercadoria ? mercadoriaUsd + embalagemUsd : 0);
  const iof = ((cenario.iofPercentual || 0) / 100) * baseIofUsd * taxa;

  // AFRMM: 8% do frete maritimo (com as linhas FRETE), em reais; entra na base do ICMS como despesa acessoria.
  const afrmm = maritimo ? freteUsd * taxa * AFRMM_PERCENTUAL : 0;
  // Courier nao tem base propria de ICMS alem da remessa: o que seria "BASE_ICMS" (ex.: Siscomex) e so custo.
  const acessoriasTotal =
    soma(
      despesas.filter((d) => d.entra === "BASE_ICMS" && !courier),
      (d) => emReais(d, taxa),
    ) + afrmm;
  const outrasTotal =
    soma(
      despesas.filter((d) => d.entra === "OUTRAS" || (courier && d.entra === "BASE_ICMS")),
      (d) => emReais(d, taxa),
    ) + iof;

  const semAliquota = [];
  const linhas = itens.map((item, n) => {
    const p = pesos[n];
    const taxaDoItem = {};
    for (const campo of ALIQUOTAS) taxaDoItem[campo] = aliquota(item, campo);
    // Courier ignora as aliquotas do item: II de 60% e ICMS da remessa valem para todos, sem IPI/PIS/COFINS.
    if (courier) Object.assign(taxaDoItem, { ii: II_COURIER, ipi: 0, pis: 0, cofins: 0, icms: icmsRemessa });
    // Sem aliquota = NCM vazio ou fora da tabela (`semAliquota`, mesmo com 0 gravado) ou aliquota faltando. O 0% de
    // proposito da tabela nao conta: ali o item tem NCM cadastrado.
    else if (item.semAliquota || ALIQUOTAS.some((campo) => !Number.isFinite(item[campo]))) semAliquota.push(item.id ?? item.descricao);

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
    const st = item.st && !courier ? baseIcms * (1 + (item.mva || 0)) * taxaDoItem.icms - icms : 0;
    const outras = outrasTotal * p;
    const simples = cif + ii + ipi + pis + cofins + icms + st + acess + outras;
    return { item, mercadoriaItem, cif, ii, ipi, pis, cofins, icms, st, acess, outras, simples, // Courier: sem credito de nada em nenhum regime (nao ha certeza de que o ICMS da remessa vira credito).
    presumido: courier ? simples : simples - icms - ipi, real: courier ? simples : simples - ipi - pis - cofins - icms };
  });

  // Um aviso so por cenario, citando os itens: num estudo de 150 linhas um por item inundaria a tela.
  if (semAliquota.length) {
    const n = semAliquota.length;
    avisos.push({
      codigo: "ITEM_SEM_ALIQUOTA",
      texto: `${n} ${n === 1 ? "item sem alíquota" : "itens sem alíquota"}: o custo está sem impostos.`,
      itens: semAliquota,
    });
  }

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
    afrmm,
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

// So os cenarios ligados, na ordem fixa aereo, maritimo, courier: a tela compara lado a lado nessa ordem.
export function compararCenarios({ taxa, embalagemUsd = 0, rateio = "VALOR", itens, cenarios }) {
  return TIPOS.flatMap((tipo) => cenarios.filter((c) => c.tipo === tipo && c.ativo !== false)).map((cenario) =>
    calcularCenario({ taxa, embalagemUsd, rateio, itens, cenario }),
  );
}
