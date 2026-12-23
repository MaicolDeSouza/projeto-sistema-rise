import "dotenv/config";

/**
 * Testes da conta do estudo de importacao (spec 2026-12-05-estudo-de-importacao-design.md): o regime comum (aereo)
 * provado contra a planilha da consultoria CBW (estudo PR126-26), a centavo. So regras puras: SEM banco e SEM rede.
 *
 *   npm run teste:importacao
 */

const { register } = await import("node:module");
const { pathToFileURL } = await import("node:url");
register(new URL("./resolver-alias.js", import.meta.url), pathToFileURL("./"));

let falhas = 0;
function conferir(nome, obtido, esperado) {
  const ok = JSON.stringify(obtido) === JSON.stringify(esperado);
  if (!ok) falhas++;
  console.log(`${ok ? "ok   " : "FALHA"} ${nome}${ok ? "" : ` -> obtido ${JSON.stringify(obtido)}, esperado ${JSON.stringify(esperado)}`}`);
}
// Dinheiro compara em centavos: a conta corre sem arredondar, so a comparacao (e a tela) arredonda.
const c2 = (x) => Math.round(x * 100) / 100;

const { readFileSync } = await import("node:fs");
const { calcularCenario, compararCenarios, DIVISOR_PADRAO } = await import("../src/lib/importacao/calculo.js");
const lerJson = (nome) => JSON.parse(readFileSync(new URL(`./fixtures/importacao/${nome}`, import.meta.url), "utf8"));

// ---------- fornecedores do item (bolha do "Vale importar?") ----------
{
  const { escolherFornecedores, estoqueDoVinculo, contraOEstudo, concorrentesMaisBaratos } = await import("../src/lib/importacao/fornecedoresDoItem.js");
  const f = (nome, custo, atual = false) => ({ nome, custo, atual });
  conferir("fornecedores: do menor para o maior, sem custo no fim", escolherFornecedores([f("B", 12), f("S", null), f("A", 10)]).map((x) => x.nome), ["A", "B", "S"]);
  conferir("fornecedores: no maximo 3", escolherFornecedores([f("D", 4), f("C", 3), f("B", 2), f("A", 1)]).map((x) => x.nome), ["A", "B", "C"]);
  conferir("fornecedores: o atual entra mesmo fora dos 3 mais baratos", escolherFornecedores([f("D", 4, true), f("C", 3), f("B", 2), f("A", 1)]).map((x) => x.nome), ["A", "B", "D"]);
  conferir("contra o estudo: fornecedor mais caro e acima, importado 20% abaixo dele", contraOEstudo(25, 20), { direcao: "acima", fracao: 0.2 });
  conferir("contra o estudo: fornecedor mais barato e abaixo, importado 25% acima dele", contraOEstudo(16, 20), { direcao: "abaixo", fracao: 0.25 });
  conferir("contra o estudo: a Fortek a R$7,84 contra R$14,66 importado = +87%", Math.round(contraOEstudo(7.84, 14.66).fracao * 100), 87);
  conferir("contra o estudo: igual e sem custo", [contraOEstudo(20.001, 20), contraOEstudo(null, 20)], [{ direcao: "igual", fracao: 0 }, null]);
  const c = (nome, preco, estoque = "em-estoque") => ({ nome, preco, estoque });
  conferir(
    "concorrentes: so os abaixo do importado e em estoque, do mais barato",
    concorrentesMaisBaratos([c("Eletropecas", 18.91), c("Casa", 14.99, "nao-informado"), c("Smart", 12.9), c("Zerado", 9, "sem-estoque"), c("Fora", 8, "fora-da-coleta"), c("Barata", 11), c("Sem preco", null)], 14.66).map((x) => x.nome),
    ["Barata", "Smart"],
  );
  conferir("concorrentes: no maximo 3", concorrentesMaisBaratos([c("A", 1), c("B", 2), c("C", 3), c("D", 4)], 10).map((x) => x.nome), ["A", "B", "C"]);
  conferir("concorrentes: igual ao importado nao entra, sem importado nada", [concorrentesMaisBaratos([c("A", 20.001)], 20), concorrentesMaisBaratos([c("A", 1)], null)], [[], []]);
  const { resultadoDaImportacao } = await import("../src/lib/importacao/resultadoDaImportacao.js");
  const r = resultadoDaImportacao([
    { id: "a", quantidade: 10, fator: 1, venda: 20, custo: 100 }, // fatura 200
    { id: "b", quantidade: 2, fator: 10, venda: 3.5, custo: 30 }, // pacote de 10: 2 x 10 x 3,50 = 70
    { id: "c", descricao: "Sem venda", quantidade: 5, fator: 1, venda: null, custo: 40 },
    { id: "d", descricao: "Sem custo", quantidade: 5, fator: 1, venda: 9, custo: null },
  ]);
  conferir("resultado: faturamento pelo fator, custo e lucro", [r.faturamento, r.custo, r.lucro, r.contados], [270, 130, 140, 2]);
  conferir("resultado: % e a margem sobre o faturamento (era o markup)", Math.round(r.markup * 100) / 100, 51.85);
  conferir("resultado: sem venda e sem custo ficam fora das duas contas", r.fora.map((x) => `${x.id}:${x.motivo}`), ["c:sem-venda", "d:sem-custo"]);
  conferir("resultado: nada contado nao tem %", resultadoDaImportacao([{ id: "x", quantidade: 1, venda: null, custo: 5 }]).markup, null);
  conferir("estoque: sem leitura", estoqueDoVinculo(null).estoque, "nao-informado");
  conferir("estoque: com saldo", estoqueDoVinculo({ quantidade: 350, estoqueStatus: "IN_STOCK", ativo: true }), { estoque: "em-estoque", quantidade: 350, aChegar: null });
  conferir("estoque: zerado com unidades a chegar", estoqueDoVinculo({ quantidade: 0, aChegar: 40, ativo: true }), { estoque: "a-chegar", quantidade: null, aChegar: 40 });
  conferir("estoque: zerado", estoqueDoVinculo({ quantidade: 0, ativo: true }).estoque, "sem-estoque");
}

const { itens: ITENS_CBW } = lerJson("cbw-pr126-26.json");
const { ncms: NCMS_CBW } = lerJson("ncms-cbw.json");

const desp = (nome, moeda, valor, entra) => ({ nome, moeda, valor, entra });
const DESPESAS_CBW = [
  ...[35, 25, 30, 185, 25, 65, 40.08].map((v, i) => desp(`Taxa de origem ${i + 1}`, "USD", v, "FRETE")),
  desp("Desconsolidacao", "USD", 30, "OUTRAS"),
  desp("BL Fee", "USD", 30, "OUTRAS"),
  desp("Capatazia THC", "USD", 50, "OUTRAS"),
  desp("TRS", "USD", 15, "OUTRAS"),
  desp("DTA", "USD", 136.8, "OUTRAS"),
  desp("Armazenagem GRU", "BRL", 570, "OUTRAS"),
  desp("Armazenagem Bagergs", "BRL", 220, "OUTRAS"),
  desp("Transporte nacional", "BRL", 487, "OUTRAS"),
  desp("Ad valorem rodoviario", "BRL", 65, "OUTRAS"),
  desp("Despachante Clemar", "BRL", 1688, "OUTRAS"),
  desp("Despachante CBW", "BRL", 2310, "OUTRAS"),
  desp("Contrato de cambio", "BRL", 25, "OUTRAS"),
  desp("Siscomex", "BRL", 786.54, "BASE_ICMS"),
];
const cenarioCbw = (extra = {}) => ({
  tipo: "AEREO",
  pesoBrutoKg: 90,
  volumeM3: 2,
  divisor: 167,
  tarifaUsd: 8.5,
  seguroUsd: 35,
  iofPercentual: 3.5,
  despesas: DESPESAS_CBW,
  ...extra,
});
const rodar = (cenario, itens = ITENS_CBW) => calcularCenario({ taxa: 5.6065, itens, cenario });

console.log("Fixtures da CBW");
conferir("150 itens e 50 NCMs", [ITENS_CBW.length, NCMS_CBW.length], [150, 50]);
conferir("soma US$ dos itens", Math.round(ITENS_CBW.reduce((s, i) => s + i.quantidade * i.precoUsd, 0) * 10000) / 10000, 2573.0505);
conferir("divisores padrao", DIVISOR_PADRAO, { AEREO: 167, COURIER: 200 });

console.log("CBW aereo (PR126-26)");
const r = rodar(cenarioCbw());
conferir("cbw: peso cobrado 334 kg por volume", [r.cobrado.quantidade, r.cobrado.unidade, r.cobrado.porVolume, r.cobrado.pesoBrutoKg], [334, "kg", true, 90]);
conferir("cbw: aviso COBRADO_POR_VOLUME", r.avisos.some((a) => a.codigo === "COBRADO_POR_VOLUME" && /334/.test(a.texto) && /90/.test(a.texto)), true);
conferir("cbw: frete US$3244,08", c2(r.freteUsd), 3244.08);
conferir("cbw: mercadoria R$14425,81", c2(r.totais.mercadoria), 14425.81);
conferir("cbw: frete e seguro R$18384,16", c2(r.totais.freteSeguro), 18384.16);
conferir(
  "cbw: impostos",
  [r.totais.ii, r.totais.ipi, r.totais.pis, r.totais.cofins, r.totais.icms].map(c2),
  [4552.88, 2830.52, 689.01, 3166.16, 9183.09],
);
conferir("cbw: acessorias 786,54 e outras 7469,36", [c2(r.totais.acessorias), c2(r.totais.outras)], [786.54, 7469.36]);
conferir("cbw: IOF US$113,5428 (em R$ dentro de outras)", c2(r.totais.iof), c2(113.5428 * 5.6065));
conferir("cbw: totais por regime", [r.totais.simples, r.totais.presumido, r.totais.real].map(c2), [61487.53, 49473.92, 45618.75]);
conferir("cbw: multiplicador simples", c2(r.multiplicador.simples), 4.26);
const i1 = r.itens[0];
conferir("cbw: item 1 unitário", [i1.unitario.simples, i1.unitario.presumido, i1.unitario.real].map(c2), [13.68, 10.45, 9.62]);
conferir(
  "cbw: itens somam os totais",
  [c2(r.itens.reduce((s, i) => s + i.simples, 0)), c2(r.itens.reduce((s, i) => s + i.real, 0))],
  [c2(r.totais.simples), c2(r.totais.real)],
);

const r90 = rodar(cenarioCbw({ volumeM3: 0.5 }));
// A planilha da CBW tem o IOF (B7) preso ao frete do cenario de 334 kg; a spec manda o IOF seguir o frete cobrado. O
// 42679.29 que se obtem na planilha trocando so o peso e este total mais o IOF do frete de 334 kg (conferido abaixo).
conferir("cbw com 90 kg (volume 0,5)", [c2(r90.totais.simples), r90.cobrado.porVolume, r90.cobrado.quantidade], [42272.31, false, 90]);
conferir("cbw com 90 kg: bate com a planilha se o IOF ficar no frete de 334 kg", c2(r90.totais.simples + 0.035 * (3244.08 - r90.freteUsd) * 5.6065), 42679.29);
conferir("cbw com 90 kg: sem o aviso de volume", r90.avisos.some((a) => a.codigo === "COBRADO_POR_VOLUME"), false);

console.log("Casos de borda");
const semAliquota = rodar(cenarioCbw(), [{ ...ITENS_CBW[0], ii: null }, ITENS_CBW[1]]);
conferir("item sem aliquota nao da NaN", [Number.isFinite(semAliquota.totais.simples), semAliquota.avisos.some((a) => a.codigo === "ITEM_SEM_ALIQUOTA" && a.itens.includes(ITENS_CBW[0].id))], [true, true]);

const vazio = calcularCenario({
  taxa: 5.6065,
  itens: [],
  cenario: {
    tipo: "AEREO",
    pesoBrutoKg: 0,
    volumeM3: 0,
    divisor: 167,
    tarifaUsd: 0,
    seguroUsd: 0,
    iofPercentual: 3.5,
    despesas: [desp("Despachante", "BRL", 1000, "OUTRAS"), desp("Armazenagem", "BRL", 250.5, "OUTRAS")],
  },
});
conferir("estudo vazio", [c2(vazio.totais.simples), vazio.multiplicador.simples, vazio.itens.length], [1250.5, null, 0]);

const falhaCom = (f) => {
  try {
    f();
  } catch (e) {
    return e.message;
  }
  return null;
};
conferir("tipo desconhecido recusa", falhaCom(() => rodar(cenarioCbw({ tipo: "TREM" }))), "tipo de cenario nao suportado: TREM");

console.log("Validacao de entrada");
conferir("taxa zero recusa", /taxa/i.test(falhaCom(() => calcularCenario({ taxa: 0, itens: ITENS_CBW, cenario: cenarioCbw() })) || ""), true);
conferir("taxa NaN recusa", /taxa/i.test(falhaCom(() => calcularCenario({ taxa: NaN, itens: ITENS_CBW, cenario: cenarioCbw() })) || ""), true);
conferir("ICMS 100% recusa", /ICMS/.test(falhaCom(() => rodar(cenarioCbw(), [{ ...ITENS_CBW[0], icms: 1 }])) || ""), true);
conferir("icmsRemessa 100% recusa", /ICMS/.test(falhaCom(() => rodar(cenarioCbw({ tipo: "COURIER", icmsRemessa: 1 }))) || ""), true);

console.log("Aviso de aliquota, um por cenario");
const duasSemAliquota = rodar(cenarioCbw(), [{ ...ITENS_CBW[0], ii: null }, { ...ITENS_CBW[1], icms: null }, ITENS_CBW[2]]);
const avisosAliq = duasSemAliquota.avisos.filter((a) => a.codigo === "ITEM_SEM_ALIQUOTA");
conferir("um aviso so, citando os dois itens", [avisosAliq.length, avisosAliq[0].itens.length, /^2 itens sem alíquota/.test(avisosAliq[0].texto)], [1, 2, true]);
// NCM fora da tabela, com as aliquotas gravadas em 0 (SEM_NCM): conta como sem aliquota; o 0% da tabela nao.
const semNcm = rodar(cenarioCbw(), [{ ...ITENS_CBW[0], ii: 0, ipi: 0, pis: 0, cofins: 0, icms: 0, semAliquota: true }, { ...ITENS_CBW[1], ii: 0, ipi: 0, pis: 0, cofins: 0, icms: 0 }]);
const avisoSemNcm = semNcm.avisos.find((a) => a.codigo === "ITEM_SEM_ALIQUOTA");
conferir("SEM_NCM com 0 gravado acende; 0% da tabela nao", [avisoSemNcm?.itens.length, avisoSemNcm?.itens[0]], [1, ITENS_CBW[0].id]);

console.log("ICMS-ST e embalagem");
const itemSt = (extra) => ({ id: "st", descricao: "item st", quantidade: 1, precoUsd: 100, ii: 0.1, ipi: 0, pis: 0, cofins: 0, icms: 0.18, st: true, mva: 0.4, ...extra });
const cenarioSimples = (extra = {}) => ({ tipo: "AEREO", pesoBrutoKg: 0, volumeM3: 0, tarifaUsd: 0, seguroUsd: 0, iofPercentual: 0, despesas: [], ...extra });
// CIF 500, II 50, base ICMS = 550/0,82 = 670,7317; ICMS 120,7317; ST = 670,7317 x 1,4 x 0,18 - ICMS = 48,2927.
const rst = calcularCenario({ taxa: 5, itens: [itemSt()], cenario: cenarioSimples() });
conferir("ST: icms, st e simples", [rst.totais.icms, rst.totais.st, rst.totais.simples].map(c2), [120.73, 48.29, 719.02]);
const rsem = calcularCenario({ taxa: 5, itens: [itemSt({ st: false })], cenario: cenarioSimples() });
conferir("sem st: st 0 e simples menor", [rsem.totais.st, c2(rsem.totais.simples)], [0, 670.73]);

// Embalagem US$40 sempre pelo valor (100 e 300), mesmo com rateio pelo peso e pesos iguais.
const itensEmb = [
  { id: 1, descricao: "a", quantidade: 1, precoUsd: 100, pesoKg: 1, ii: 0, ipi: 0, pis: 0, cofins: 0, icms: 0 },
  { id: 2, descricao: "b", quantidade: 1, precoUsd: 300, pesoKg: 1, ii: 0, ipi: 0, pis: 0, cofins: 0, icms: 0 },
];
const remb = calcularCenario({ taxa: 5, embalagemUsd: 40, rateio: "PESO", itens: itensEmb, cenario: cenarioSimples() });
conferir("embalagem pelo valor", [remb.itens[0].mercadoria, remb.itens[1].mercadoria, remb.totais.mercadoria], [550, 1650, 2200]);

console.log("Maritimo");
const cenarioMar = (extra = {}) => ({ tipo: "MARITIMO", pesoBrutoKg: 90, volumeM3: 2, tarifaUsd: 100, seguroUsd: 0, iofPercentual: 0, despesas: [], ...extra });
const itemMar = { id: 1, descricao: "m", quantidade: 10, precoUsd: 10, ii: 0.1, ipi: 0.1, pis: 0.02, cofins: 0.09, icms: 0.17 };
const rm = calcularCenario({ taxa: 5, itens: [itemMar], cenario: cenarioMar() });
conferir("maritimo W/M por m3", [rm.cobrado.quantidade, rm.cobrado.unidade, c2(rm.freteUsd)], [2, "m3", 200]);
const rmp = calcularCenario({ taxa: 5, itens: [itemMar], cenario: cenarioMar({ pesoBrutoKg: 3000 }) });
conferir("maritimo W/M por tonelada", [rmp.cobrado.quantidade, rmp.cobrado.unidade, rmp.cobrado.porVolume], [3, "m3", false]);
const rmf = calcularCenario({ taxa: 5, itens: [itemMar], cenario: cenarioMar({ despesas: [desp("Taxa origem", "USD", 50, "FRETE")] }) });
conferir("maritimo soma linhas FRETE", c2(rmf.freteUsd), 250);
conferir("maritimo AFRMM 8% do frete", c2(rm.totais.afrmm), c2(200 * 5 * 0.08));
conferir("maritimo AFRMM dentro das acessorias", c2(rm.totais.acessorias), c2(200 * 5 * 0.08));
// Sem o AFRMM a base do ICMS seria menor: confere que ele entrou na base (ICMS acima do de um aereo sem acessorias).
const rmSem = calcularCenario({ taxa: 5, itens: [itemMar], cenario: cenarioMar({ tipo: "AEREO", pesoBrutoKg: 2000, tarifaUsd: 0.1, volumeM3: 0 }) });
conferir("aereo sem AFRMM", [rmSem.totais.afrmm, rmSem.totais.acessorias], [0, 0]);
// CIF 500+1000=1500; II 150; IPI 165; PIS 30; COFINS 135; AFRMM 80 -> base = 2060/0,83.
conferir("maritimo ICMS com o AFRMM na base", c2(rm.totais.icms), c2((1500 + 150 + 165 + 30 + 135 + 80) / 0.83 * 0.17));

console.log("Courier (exemplo da Receita)");
const cenarioCou = (extra = {}) => ({ tipo: "COURIER", pesoBrutoKg: 1, volumeM3: 0, tarifaUsd: 2, seguroUsd: 0, iofPercentual: 0, despesas: [], ...extra });
const itemCou = { id: 1, descricao: "c", quantidade: 1, precoUsd: 100, ii: 0.9, ipi: 0.9, pis: 0.9, cofins: 0.9, icms: 0.9, st: true, mva: 1 };
const rc = calcularCenario({ taxa: 5, itens: [itemCou], cenario: cenarioCou() });
conferir("courier: VA, II e ICMS", [rc.totais.cif, rc.totais.ii, rc.totais.icms].map(c2), [510, 306, 167.13]);
conferir("courier: sem IPI, PIS, COFINS, ST, AFRMM", [rc.totais.ipi, rc.totais.pis, rc.totais.cofins, rc.totais.st, rc.totais.afrmm], [0, 0, 0, 0, 0]);
conferir("courier: regimes iguais", [c2(rc.totais.simples), c2(rc.totais.presumido), c2(rc.totais.real)], [983.13, 983.13, 983.13]);
conferir("courier: sem aviso de aliquota", rc.avisos.some((a) => a.codigo === "ITEM_SEM_ALIQUOTA"), false);
conferir("courier: divisor padrao 200", c2(calcularCenario({ taxa: 5, itens: [itemCou], cenario: cenarioCou({ pesoBrutoKg: 1, volumeM3: 0.01, tarifaUsd: 1 }) }).cobrado.quantidade), 2);
const limite = (merc, frete) => calcularCenario({ taxa: 5, itens: [{ ...itemCou, precoUsd: merc }], cenario: cenarioCou({ tarifaUsd: frete }) }).avisos.some((a) => a.codigo === "PASSA_LIMITE_COURIER");
conferir("courier acima de 3000 avisa", [limite(2573, 500), limite(2400, 500)], [true, false]);
const rcs = calcularCenario({ taxa: 5, itens: [itemCou], cenario: cenarioCou({ despesas: [desp("Siscomex", "BRL", 100, "BASE_ICMS")] }) });
conferir("courier: BASE_ICMS conta como outras", [c2(rcs.totais.outras), rcs.totais.acessorias, c2(rcs.totais.icms)], [100, 0, 167.13]);

console.log("Rateio pelo peso");
const itensPeso = [
  { id: 1, descricao: "a", quantidade: 1, precoUsd: 100, pesoKg: 1, ii: 0, ipi: 0, pis: 0, cofins: 0, icms: 0 },
  { id: 2, descricao: "b", quantidade: 1, precoUsd: 100, pesoKg: 3, ii: 0, ipi: 0, pis: 0, cofins: 0, icms: 0 },
];
const fretePorItem = (r) => r.itens.map((i) => i.simples - i.mercadoria);
const rp = calcularCenario({ taxa: 5, rateio: "PESO", itens: itensPeso, cenario: cenarioSimples({ pesoBrutoKg: 4, tarifaUsd: 10 }) });
const fp = fretePorItem(rp);
conferir("rateio pelo peso: o 2o paga 3x", [c2(fp[1] / fp[0]), rp.avisos.some((a) => a.codigo === "RATEIO_SEM_PESO")], [3, false]);
const rv = calcularCenario({ taxa: 5, rateio: "VALOR", itens: itensPeso, cenario: cenarioSimples({ pesoBrutoKg: 4, tarifaUsd: 10 }) });
const semPeso = [itensPeso[0], { ...itensPeso[1], pesoKg: undefined }];
const rsp = calcularCenario({ taxa: 5, rateio: "PESO", itens: semPeso, cenario: cenarioSimples({ pesoBrutoKg: 4, tarifaUsd: 10 }) });
conferir("rateio pelo peso sem peso volta ao valor", [JSON.stringify(fretePorItem(rsp)) === JSON.stringify(fretePorItem(rv)), rsp.avisos.some((a) => a.codigo === "RATEIO_SEM_PESO")], [true, true]);

console.log("compararCenarios");
const tres = [
  { ...cenarioCou() },
  { ...cenarioMar(), ativo: false },
  { ...cenarioSimples(), ativo: true },
];
const comp = compararCenarios({ taxa: 5, itens: [itemMar], cenarios: tres });
conferir("compararCenarios pula o desligado e ordena", comp.map((c) => c.tipo), ["AEREO", "COURIER"]);

console.log("Aviso de volume em pt-BR");
const rVol = calcularCenario({ taxa: 5, itens: [ITENS_CBW[0]], cenario: { tipo: "AEREO", pesoBrutoKg: 83.5, volumeM3: 1.1, tarifaUsd: 1, divisor: 167, despesas: [] } });
conferir("aviso de volume sem ruido de ponto flutuante", rVol.avisos.find((x) => x.codigo === "COBRADO_POR_VOLUME")?.texto, "Cobrado por volume: 183,7 kg (1,1 m³); a carga pesa 83,5 kg.");

console.log("Aliquota digitada na tela");
const F = await import("../src/lib/importacao/formulario.js");
const tabZz = { "8473.30.49": { ii: 0.108, ipi: 0.15, pis: 0.021, cofins: 0.0965, icms: 0.17 } };
const itZz = F.itemParaFormulario({ id: "a", descricao: "x", quantidade: 1, precoUsd: 1, ncm: "8473.30.49", origemAliquotas: "TABELA" });
conferir("apagar o campo mantem o vazio enquanto digita", F.aliquotaEmTexto(F.digitarAliquota(itZz, "ii", ""), "ii", tabZz), "");
conferir("10,80 e 10, ficam como digitados", [F.aliquotaEmTexto(F.digitarAliquota(itZz, "ii", "10,80"), "ii", tabZz), F.aliquotaEmTexto(F.digitarAliquota(itZz, "ii", "10,"), "ii", tabZz)], ["10,80", "10,"]);
conferir("ao sair: vazio e igual a tabela voltam a herdar; diferente fica", [F.resolverAliquota(F.digitarAliquota(itZz, "ii", ""), "ii", tabZz).aliq.ii, F.resolverAliquota(F.digitarAliquota(itZz, "ii", "10,80"), "ii", tabZz).aliq.ii, F.resolverAliquota(F.digitarAliquota(itZz, "ii", "5"), "ii", tabZz).aliq.ii], [null, null, "5"]);
conferir("vazio nao enviado nao quebra o Salvar", F.itemParaEnvio(F.digitarAliquota(itZz, "ii", ""), 0).ii, null);

console.log("NCM sem pontos e tabela mudada depois do estudo");
const itNcmSemPontos = F.itemParaFormulario({ id: "n", descricao: "x", quantidade: 1, precoUsd: 1, ncm: "84733049", origemAliquotas: "TABELA" });
conferir("NCM sem pontos casa com a linha da tabela (formulario)", [itNcmSemPontos.ncm, F.origemDasAliquotas(itNcmSemPontos, tabZz), F.aliquotaEmTexto(itNcmSemPontos, "ii", tabZz), F.itemParaConta(itNcmSemPontos, tabZz).ii], ["8473.30.49", "TABELA", "10,8", 0.108]);
conferir("NCM digitado sem pontos vai formatado ao Salvar", F.itemParaEnvio({ ...itNcmSemPontos, ncm: " 84733049 " }, 0).ncm, "8473.30.49");
const gravado = { id: "g", descricao: "x", quantidade: 10, precoUsd: 2, ncm: "8473.30.49", origemAliquotas: "TABELA", ii: 0.1, ipi: 0.15, pis: 0.021, cofins: 0.0965, icms: 0.17 };
const igualATabela = F.itemParaFormulario({ ...gravado, ii: 0.108 }, tabZz);
conferir("tabela igual ao gravado: nao acende nem toca as aliquotas", [igualATabela.tabelaMudou, F.avisoDaTabela(igualATabela), igualATabela.aliq.ii], [null, null, null]);
const mudada = F.itemParaFormulario(gravado, tabZz);
conferir("tabela mudada: a tela mostra o GRAVADO e avisa", [F.aliquotaEmTexto(mudada, "ii", tabZz), mudada.tabelaMudou.map((d) => d.campo), F.avisoDaTabela(mudada)], ["10", ["ii"], "A tabela de NCM mudou depois deste estudo: II era 10%, agora 10,8%"]);
conferir("tabela mudada: a conta da tela usa o gravado (a mesma do PDF)", F.itemParaConta(mudada, tabZz).ii, 0.1);
const contaGravada = { id: "g", descricao: "x", quantidade: 10, precoUsd: 2, ii: 0.1, ipi: 0.15, pis: 0.021, cofins: 0.0965, icms: 0.17 };
const cenZz = { tipo: "AEREO", pesoBrutoKg: 0, volumeM3: 0, tarifaUsd: 0, seguroUsd: 0, iofPercentual: 0, despesas: [] };
const totalTela = calcularCenario({ taxa: 5, itens: [{ ...F.itemParaConta(mudada, tabZz), id: "g" }], cenario: cenZz }).totais.simples;
conferir("tabela mudada: total da tela = total do estudo gravado", totalTela, calcularCenario({ taxa: 5, itens: [contaGravada], cenario: cenZz }).totais.simples);
conferir("abrir nao muda o formulario por si so (mesma entrada, mesma saida)", JSON.stringify(F.itemParaFormulario(gravado, tabZz)), JSON.stringify(mudada));
const atual = F.usarTabelaAtual(mudada);
conferir("Usar tabela atual: volta a herdar e sem aviso", [F.aliquotaEmTexto(atual, "ii", tabZz), F.itemParaConta(atual, tabZz).ii, atual.tabelaMudou, F.itemParaEnvio(atual, 0).ii], ["10,8", 0.108, null, null]);
const semLinhaHoje = F.itemParaFormulario(gravado, {});
conferir("linha da tabela apagada depois: vale o gravado e avisa", [F.itemParaConta(semLinhaHoje, {}).ii, semLinhaHoje.tabelaMudou?.length], [0.1, 5]);
const editadaGravada = F.itemParaFormulario({ ...gravado, origemAliquotas: "EDITADA" }, tabZz);
conferir("EDITADA nunca acende o aviso", editadaGravada.tabelaMudou, null);

console.log("Numero brasileiro");
const { lerNumeroBrasileiro, percentualParaFracao } = await import("../src/lib/importacao/numeros.js");
conferir("numero brasileiro", [lerNumeroBrasileiro("8,5"), lerNumeroBrasileiro("1.234,56"), lerNumeroBrasileiro("0,5548"), lerNumeroBrasileiro("abc")], [8.5, 1234.56, 0.5548, null]);
conferir("numero brasileiro: milhar sem virgula e vazio", [lerNumeroBrasileiro("1.234"), lerNumeroBrasileiro("0.5548"), lerNumeroBrasileiro("")], [1234, 0.5548, null]);
conferir("numero brasileiro: decimal com ponto e zero a esquerda", [lerNumeroBrasileiro("0.554"), lerNumeroBrasileiro("0.125"), lerNumeroBrasileiro("0.500"), lerNumeroBrasileiro("1.234,56")], [0.554, 0.125, 0.5, 1234.56]);
conferir("numero brasileiro: vazio, espacos e null dao null", [lerNumeroBrasileiro("   "), lerNumeroBrasileiro(null), lerNumeroBrasileiro(undefined)], [null, null, null]);
conferir("percentual para fracao", [percentualParaFracao(10.8), percentualParaFracao(9.65)], [0.108, 0.0965]);

console.log("Automaticos: volume, peso bruto e despesas fixas");
const A = await import("../src/lib/importacao/automaticos.js");
const vols = A.volumesDosItens([
  { quantidade: 10, pesoKg: 0.1, volumeM3: null, volumeSistemaM3: 0.0002 },
  { quantidade: 2, pesoKg: 0.5, volumeM3: 0.05 },
  { quantidade: 4, pesoKg: 0.25, volumeM3: null, volumeSistemaM3: null },
  { quantidade: 3, pesoKg: null, volumeM3: null, volumeSistemaM3: null },
]);
conferir("volume: cadastro, digitado, estimado pelo peso e sem como estimar", vols.map((v) => [v.origem, v.valor === null ? null : Math.round(v.valor * 1e6) / 1e6]), [
  ["CADASTRO", 0.002],
  ["MANUAL", 0.05],
  // razao = (0,002 + 0,05) / (1 + 1) kg = 0,026 m3/kg; 1 kg -> 0,026
  ["ESTIMADO", 0.026],
  [null, null],
]);
conferir("peso bruto = soma + 15% e volume = soma + 250% de acomodacao", A.automaticosDosItens([{ quantidade: 10, pesoKg: 2, volumeSistemaM3: 0.001 }]), { pesoBrutoKg: 23, volumeM3: 0.035 });
conferir("acomodacao informada vale so para o volume", A.automaticosDosItens([{ quantidade: 10, pesoKg: 2, volumeSistemaM3: 0.001 }], 0.15, 1), { pesoBrutoKg: 23, volumeM3: 0.02 });
conferir("acomodacao invalida cai no padrao", A.automaticosDosItens([{ quantidade: 10, pesoKg: 2, volumeSistemaM3: 0.001 }], 0.15, -1).volumeM3, 0.035);
conferir("percentual invalido cai no padrao", A.automaticosDosItens([{ quantidade: 1, pesoKg: 100 }], -1).pesoBrutoKg, 115);
// Medida COM embalagem do cadastro (09/12/2026): o item fica fora dos % de embalagem e de acomodacao.
const embaladoZz = { quantidade: 10, pesoKg: 2, pesoEmbalado: true, volumeSistemaM3: 0.001, volumeEmbalado: true };
conferir("item embalado: peso e volume entram como estao", A.automaticosDosItens([embaladoZz]), { pesoBrutoKg: 20, volumeM3: 0.01 });
// 20 + 10 x 1,15 = 31,5 kg; 0,01 + 0,02 x 3,5 = 0,08 m3
conferir("carga mista: so o item nu ganha os %", A.automaticosDosItens([embaladoZz, { quantidade: 10, pesoKg: 1, volumeSistemaM3: 0.002 }]), { pesoBrutoKg: 31.5, volumeM3: 0.08 });
conferir("so o peso embalado: o volume segue com a acomodacao", A.automaticosDosItens([{ ...embaladoZz, volumeEmbalado: false }]), { pesoBrutoKg: 20, volumeM3: 0.035 });
conferir("so o volume embalado: o peso segue com os 15%", A.automaticosDosItens([{ ...embaladoZz, pesoEmbalado: false }]), { pesoBrutoKg: 23, volumeM3: 0.01 });
conferir("volume digitado na linha do item embalado ganha a acomodacao", A.automaticosDosItens([{ ...embaladoZz, volumeM3: 0.01 }]).volumeM3, 0.035);
// 10 kg em 0,01 m3 embalado; os 5 kg sem medida sao estimados na mesma proporcao (0,005), sem acomodacao por cima.
conferir("estimado pelo peso segue a proporcao dos medidos", A.automaticosDosItens([{ ...embaladoZz, pesoKg: 1 }, { quantidade: 5, pesoKg: 1 }]).volumeM3, 0.015);
conferir("volumesDosItens marca o embalado (e so ele)", A.volumesDosItens([{ quantidade: 2, pesoKg: 1, volumeSistemaM3: 0.001, volumeEmbalado: true }, { quantidade: 2, pesoKg: 1, volumeSistemaM3: 0.001 }]), [
  { valor: 0.002, origem: "CADASTRO", embalado: true },
  { valor: 0.002, origem: "CADASTRO" },
]);
conferir("simulacao: o que o item embalado tira e o que ele pos", [A.pesoComEmbalagem([embaladoZz], 0.15), A.volumeComAcomodacao([embaladoZz], 2.5)], [20, 0.01]);
// O peso digitado por cima do embalado (ambar) volta a ganhar o %: a marca e do numero do sistema, nao do digitado.
const itEmbalado = F.itemParaFormulario({ id: "e", descricao: "x", quantidade: 1, precoUsd: 1, pesoKg: 0.12, pesoSistemaKg: 0.12, pesoEmbalado: true, volumeSistemaM3: 0.0001, volumeEmbalado: true, origemAliquotas: "TABELA" });
conferir("formulario: as marcas vao para a conta e para o Salvar", [F.itemParaConta(itEmbalado, tabZz).pesoEmbalado, F.itemParaConta(itEmbalado, tabZz).volumeEmbalado, F.itemParaEnvio(itEmbalado, 0).pesoEmbalado, F.itemParaEnvio(itEmbalado, 0).volumeEmbalado], [true, true, true, true]);
conferir("formulario: peso digitado por cima do embalado perde a marca na conta", F.itemParaConta({ ...itEmbalado, pesoKg: "0,2" }, tabZz).pesoEmbalado, false);
conferir("formulario: item sem medida embalada nao tem marca", [F.itemParaConta(itZz, tabZz).pesoEmbalado, F.itemParaConta(itZz, tabZz).volumeEmbalado], [false, false]);
conferir(
  "cenario: manual fica, automatico segue os itens",
  [A.cenarioComAutomaticos({ pesoBrutoKg: 50, pesoBrutoManual: true, volumeM3: 9, volumeManual: false }, { pesoBrutoKg: 23, volumeM3: 1 })].map((c) => [c.pesoBrutoKg, c.volumeM3])[0],
  [50, 1],
);
const comuns = [
  { id: "d", nome: "Despachante", moeda: "BRL", valor: 1500, entra: "OUTRAS" },
  { id: "c", nome: "Consultoria", moeda: "BRL", valor: 800, entra: "OUTRAS" },
  { id: "x", nome: "Seguro extra", moeda: "USD", valor: 10, entra: "OUTRAS" },
];
const mudancas = [
  { id: "d", estado: "EDITADA", nome: "Despachante", moeda: "BRL", valor: 1800, entra: "OUTRAS" },
  { id: "c", estado: "EDITADA", nome: "Consultoria", moeda: "BRL", valor: 800, entra: "OUTRAS" },
  { id: "x", estado: "REMOVIDA" },
  { id: "e1", estado: "EXTRA", nome: "Frete interno", moeda: "BRL", valor: 300, entra: "OUTRAS" },
  { id: "sumiu", estado: "EDITADA", nome: "Antiga", moeda: "BRL", valor: 1, entra: "OUTRAS" },
];
const vistasFixas = A.fixasDoCenario(comuns, mudancas);
conferir(
  "fixas: editada, editada igual vira comum, removida, extra; mudanca orfa sai",
  vistasFixas.map((f) => [f.id, f.estado, f.valor]),
  [
    ["d", "EDITADA", 1800],
    ["c", "COMUM", 800],
    ["x", "REMOVIDA", 10],
    ["e1", "EXTRA", 300],
  ],
);
conferir("fixas: a editada guarda o valor comum", vistasFixas[0].comum.valor, 1500);
conferir("fixas: mudancas de volta sem a comum", A.mudancasDasFixas(vistasFixas).map((m) => [m.id, m.estado]), [["d", "EDITADA"], ["x", "REMOVIDA"], ["e1", "EXTRA"]]);
const daConta = A.despesasDaConta([{ nome: "Agente", moeda: "USD", valor: 100, entra: "FRETE" }], comuns, mudancas);
conferir("conta: rota + fixas que valem, removida fora", daConta.map((d) => [d.grupo, d.nome, d.valor]), [
  ["ROTA", "Agente", 100],
  ["FIXA", "Despachante", 1800],
  ["FIXA", "Consultoria", 800],
  ["FIXA", "Frete interno", 300],
]);
conferir("total em reais com dolar pela taxa", A.totalEmReais(daConta, 5), 500 + 1800 + 800 + 300);
// Fixa x varia com a carga (06/12/2026): sem o campo conta como fixa; a natureza segue a mudanca do cenario.
{
  const comNatureza = A.despesasDaConta(
    [
      { nome: "Capatazia", moeda: "USD", valor: 50, entra: "OUTRAS", natureza: "PESO" },
      { nome: "Armazenagem", moeda: "BRL", valor: 790, entra: "OUTRAS", natureza: "VALOR" },
      { nome: "Antiga", moeda: "BRL", valor: 10, entra: "OUTRAS" },
    ],
    [{ id: "s", nome: "Siscomex adicoes", moeda: "BRL", valor: 600, entra: "BASE_ICMS", natureza: "NCM" }, { id: "k", nome: "CBW", moeda: "BRL", valor: 2310, entra: "OUTRAS" }],
    [{ id: "k", estado: "EDITADA", nome: "CBW", moeda: "BRL", valor: 2310, entra: "OUTRAS", natureza: "VALOR" }],
  );
  const n = A.despesasPorNatureza(comNatureza, 5);
  conferir("natureza: fixas (sem campo conta fixa)", n.totalFixas, 10);
  conferir("natureza: variam (peso, valor e NCMs; a editada vale)", [n.totalVariaveis, n.porNatureza.PESO, n.porNatureza.VALOR, n.porNatureza.NCM], [250 + 790 + 600 + 2310, 250, 790 + 2310, 600]);
  conferir("natureza: so mudar a natureza deixa a comum editada", A.fixasDoCenario([{ id: "k", nome: "CBW", moeda: "BRL", valor: 1, entra: "OUTRAS" }], [{ id: "k", estado: "EDITADA", nome: "CBW", moeda: "BRL", valor: 1, entra: "OUTRAS", natureza: "PESO" }])[0].estado, "EDITADA");
}
// A conta da CBW com as despesas em reais como fixas comuns da o mesmo total: separar em dois grupos nao muda a soma.
{
  const emReais = DESPESAS_CBW.filter((d) => d.moeda === "BRL").map((d, n) => ({ ...d, id: `f${n}` }));
  const naRota = DESPESAS_CBW.filter((d) => d.moeda !== "BRL");
  const separado = rodar(cenarioCbw({ despesas: A.despesasDaConta(naRota, emReais, []) }));
  conferir("cbw com rota + fixas separadas: R$61.487,53", c2(separado.totais.simples), 61487.53);
}

console.log("Anexos: formato pelos bytes");
const { formatoDoAnexo } = await import("../src/lib/importacao/anexos.js");
const bytesDe = (...b) => Buffer.from(b);
conferir(
  "anexo: PDF, PNG, JPG e WebP pelos bytes, nome nao importa",
  [
    formatoDoAnexo(Buffer.from("%PDF-1.7 ..."), "x.txt"),
    formatoDoAnexo(bytesDe(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0), "foto.jpg"),
    formatoDoAnexo(bytesDe(0xff, 0xd8, 0xff, 0xe0), "a.png"),
    formatoDoAnexo(Buffer.from("RIFF0000WEBPVP8 "), "a"),
  ],
  [".pdf", ".png", ".jpg", ".webp"],
);
conferir(
  "anexo: zip e OLE desempatam pelo nome; texto so csv/txt sem byte nulo",
  [
    formatoDoAnexo(bytesDe(0x50, 0x4b, 0x03, 0x04), "cbw.xlsx"),
    formatoDoAnexo(bytesDe(0x50, 0x4b, 0x03, 0x04), "carta.docx"),
    formatoDoAnexo(bytesDe(0x50, 0x4b, 0x03, 0x04), "x.zip"),
    formatoDoAnexo(bytesDe(0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1), "velha.xls"),
    formatoDoAnexo(Buffer.from("a;b\n1;2"), "lista.csv"),
    formatoDoAnexo(bytesDe(0x41, 0, 0x42), "binario.txt"),
    formatoDoAnexo(Buffer.from("MZ\x90"), "programa.exe"),
  ],
  [".xlsx", ".docx", null, ".xls", ".csv", null, null],
);

console.log("Banco: NCMs e acesso");
const { prisma } = await import("../src/lib/db.js");
try {
  const ncms = await prisma.aliquotaNcm.findMany();
  const n8473 = ncms.find((x) => x.ncm === "8473.30.49");
  conferir("tabela de NCM semeada", [ncms.length, Number(n8473?.ii), Number(n8473?.ipi), Number(n8473?.icms)], [50, 0.108, 0.15, 0.17]);
  const { RECURSOS } = await import("../src/lib/acessos/recursos.js");
  conferir("recurso de acesso existe", RECURSOS.some((r) => r.id === "tela.compras.importacao"), true);

  console.log("Banco: gravar, ler, listar e excluir estudos");
  const banco = await import("../src/lib/importacao/banco.js");
  const NCM_ZZ = "0000.00.01"; // NCM de teste na tabela de aliquotas (apagado no fim)
  const NCM_INEXISTENTE = "9999.99.99";
  // `--manter` deixa o estudo "ZZ-IMP cbw" (150 itens, so o aereo ligado) para conferir a tela; a proxima rodada o apaga.
  const manter = process.argv.includes("--manter");
  const limpar = async (deixar = false) => {
    await prisma.estudoImportacao.deleteMany({ where: { pedidoDeCompraOrigem: { numero: 97000001 } } });
    await prisma.pedidoDeCompra.deleteMany({ where: { numero: 97000001 } });
    await prisma.produto.deleteMany({ where: { sku: { startsWith: "ZZ-IMP-" } } });
    await prisma.fornecedor.deleteMany({ where: { nome: { in: ["ZZ IMP Fornecedor", "ZZ IMP Outro"] } } });
    await prisma.fonteColeta.deleteMany({ where: { nome: { in: ["ZZ IMP Fonte", "ZZ IMP Loja", "ZZ IMP 4hobby"] } } });
    await prisma.estudoImportacao.deleteMany({ where: { titulo: { startsWith: "ZZ-IMP" }, ...(deixar ? { NOT: { titulo: "ZZ-IMP cbw" } } : {}) } });
    await prisma.modeloDespesasImportacao.deleteMany({ where: { nome: { startsWith: "ZZ-IMP" } } });
    await prisma.aliquotaNcm.deleteMany({ where: { ncm: { in: [NCM_ZZ, NCM_INEXISTENTE] } } });
  };
  await limpar();
  const cot = { valor: 5.6065, data: "2026-12-05", origem: "teste" }; // sem rede: a cotacao vem pronta
  try {
    conferir("colunas dos estudos", banco.COLUNAS_DOS_ESTUDOS_DE_IMPORTACAO, ["numero", "titulo", "fornecedor", "criadoEm", "mercadoriaUsd"]);

    const a = await banco.criarEstudo({ titulo: "ZZ-IMP a", usuario: "teste", cotacao: cot });
    const b = await banco.criarEstudo({ titulo: "ZZ-IMP b", usuario: "teste", cotacao: cot });
    conferir("criar estudo numera EI em sequencia", b.numero, a.numero + 1);
    const [p, q] = await Promise.all([
      banco.criarEstudo({ titulo: "ZZ-IMP p", usuario: "teste", cotacao: cot }),
      banco.criarEstudo({ titulo: "ZZ-IMP q", usuario: "teste", cotacao: cot }),
    ]);
    conferir("dois em paralelo: numeros diferentes", [p.numero !== q.numero, Math.min(p.numero, q.numero)], [true, b.numero + 1]);

    const novo = await banco.lerEstudo(a.id);
    conferir(
      "estudo novo: 3 cenarios, divisores padrao, IOF 3,5, taxa",
      [novo.cenarios.map((c) => c.tipo), novo.cenarios.map((c) => c.divisor ?? null), novo.cenarios.map((c) => c.iofPercentual), novo.estudo.cotacao, novo.itens.length],
      [["AEREO", "MARITIMO", "COURIER"], [167, null, 200], [3.5, 3.5, 3.5], 5.6065, 0],
    );

    console.log("Itens herdam a aliquota do NCM");
    await banco.salvarAliquota({ ncm: NCM_ZZ, ii: 0.108, ipi: 0.15, pis: 0.021, cofins: 0.0965, icms: 0.17, observacao: "ZZ-IMP" });
    const item = (extra) => ({ descricao: "ZZ item", quantidade: 10, precoUsd: 2, ...extra });
    await banco.salvarEstudo(a.id, {
      cabecalho: { titulo: "ZZ-IMP a", cotacao: 5.6065 },
      itens: [
        item({ descricao: "da tabela", ncm: NCM_ZZ }),
        item({ descricao: "sem ncm na tabela", ncm: NCM_INEXISTENTE }),
        item({ descricao: "editada", ncm: NCM_ZZ, ii: 0.2, ipi: 0.15, pis: 0.021, cofins: 0.0965, icms: 0.17 }),
        item({ descricao: "explicita igual a tabela", ncm: NCM_ZZ, ii: 0.108, ipi: 0.15, pis: 0.021, cofins: 0.0965, icms: 0.17 }),
      ],
      cenarios: [],
    });
    const lido = await banco.lerEstudo(a.id);
    const [i1, i2, i3, i4] = lido.itens;
    conferir("item da tabela copia aliquotas", [i1.descricao, i1.ii, i1.ipi, i1.icms, i1.origemAliquotas], ["da tabela", 0.108, 0.15, 0.17, "TABELA"]);
    conferir("NCM inexistente: SEM_NCM", [i2.origemAliquotas, i2.ii], ["SEM_NCM", 0]);
    conferir("aliquota editada: EDITADA", [i3.ii, i3.origemAliquotas], [0.2, "EDITADA"]);
    conferir("explicita igual a tabela continua TABELA", i4.origemAliquotas, "TABELA");
    conferir("itens guardam a ordem dada", lido.itens.map((x) => x.descricao), ["da tabela", "sem ncm na tabela", "editada", "explicita igual a tabela"]);
    let erroItem = null;
    try {
      await banco.salvarEstudo(a.id, { cabecalho: { regimeDaVisao: "XYZ" }, itens: [], cenarios: [] });
    } catch (e) {
      erroItem = e.message;
    }
    conferir("regime invalido recusa e nao grava", [/regime/i.test(erroItem || ""), (await banco.lerEstudo(a.id)).itens.length], [true, 4]);

    await banco.salvarEstudo(a.id, { cabecalho: {}, itens: [item({ descricao: "ii zero", ncm: "8473.30.49", ii: 0 })], cenarios: [] });
    const [z] = (await banco.lerEstudo(a.id)).itens;
    conferir("0% digitado no II de NCM da tabela (10,8%) fica 0 e EDITADA", [z.ii, z.ipi, z.origemAliquotas], [0, 0.15, "EDITADA"]);

    // O riscado do Comparativo ("Sem") e gravado e volta ao reabrir (Opcao 1 do dono, 06/12/2026).
    await banco.salvarEstudo(a.id, { cabecalho: {}, itens: [item({ descricao: "fica" }), item({ descricao: "riscado", simulado: true })], cenarios: [] });
    conferir("riscado gravado e lido", (await banco.lerEstudo(a.id)).itens.map((i) => [i.descricao, i.simulado]), [["fica", false], ["riscado", true]]);

    console.log("NCM sem pontos, casas decimais e cenario com erro");
    await banco.salvarEstudo(a.id, {
      cabecalho: {},
      itens: [item({ descricao: "ncm sem pontos", ncm: "84733049", pesoKg: 0.0004 })],
      cenarios: [
        { tipo: "AEREO", ativo: true, tarifaUsd: 8.4567 },
        { tipo: "COURIER", ativo: true },
      ],
    });
    const semPontos = await banco.lerEstudo(a.id);
    conferir("NCM sem pontos pega a aliquota da tabela (origem TABELA) e grava formatado", [semPontos.itens[0].ncm, semPontos.itens[0].ii, semPontos.itens[0].origemAliquotas], ["8473.30.49", 0.108, "TABELA"]);
    conferir("0,0004 kg e tarifa de 4 casas fazem a viagem de ida e volta", [semPontos.itens[0].pesoKg, semPontos.cenarios.find((c) => c.tipo === "AEREO").tarifaUsd], [0.0004, 8.4567]);
    await prisma.cenarioEstudoImportacao.updateMany({ where: { estudoId: a.id, tipo: "COURIER" }, data: { icmsRemessa: 1 } });
    const umFalha = await banco.lerEstudo(a.id);
    conferir("um cenario que falha leva o proprio erro e os outros calculam", [umFalha.resultados.map((x) => x.tipo), umFalha.errosDeCalculo.map((x) => x.tipo), Boolean(umFalha.erroDeCalculo)], [["AEREO"], ["COURIER"], true]);

    console.log("CBW gravada e lida");
    const cbw = await banco.criarEstudo({ titulo: "ZZ-IMP cbw", usuario: "teste", cotacao: cot });
    await banco.salvarEstudo(cbw.id, {
      cabecalho: { titulo: "ZZ-IMP cbw", cotacao: 5.6065, embalagemUsd: 0, rateio: "VALOR", regimeDaVisao: "SIMPLES" },
      itens: ITENS_CBW.map(({ id, ...resto }) => resto),
      cenarios: [{ ...cenarioCbw(), ativo: true }],
    });
    const lidoCbw = await banco.lerEstudo(cbw.id);
    conferir("cbw: 150 itens e so o aereo ligado", [lidoCbw.itens.length, lidoCbw.resultados.map((x) => x.tipo)], [150, ["AEREO"]]);
    conferir("cbw gravada e lida da o mesmo total", [lidoCbw.resultados[0].totais.simples, lidoCbw.resultados[0].totais.real].map(c2), [61487.53, 45618.75]);

    console.log("Comparativo, Excel e PDF");
    const Cmp = await import("../src/lib/importacao/comparativo.js");
    conferir("regime do banco em minusculo, padrao Simples", [Cmp.regimeEmMinusculo("REAL"), Cmp.regimeEmMinusculo("PRESUMIDO"), Cmp.regimeEmMinusculo(undefined)], ["real", "presumido", "simples"]);
    const doisCenarios = [
      { tipo: "AEREO", totais: { simples: 100, presumido: 80, real: 0 } },
      { tipo: "COURIER", totais: { simples: 90, presumido: 85, real: 0 } },
    ];
    conferir("menor total por regime (vazio nao conta)", Cmp.menorPorRegime(doisCenarios), { simples: "COURIER", presumido: "AEREO", real: null });
    conferir("multiplicador em pt-BR", [Cmp.emMultiplicador(4.2637), Cmp.emMultiplicador(null)], ["×4,26", "—"]);

    const { excelDoEstudo, pdfDoEstudo } = await import("../src/lib/importacao/exportar.js");
    const ExcelJS = (await import("exceljs")).default;
    const xlsxBuf = await excelDoEstudo(lidoCbw);
    const pasta = new ExcelJS.Workbook();
    await pasta.xlsx.load(xlsxBuf);
    conferir("excel: abas Comparativo, Itens e uma por cenario ligado", pasta.worksheets.map((w) => w.name), ["Comparativo", "Itens", "Aéreo"]);
    const planilhaComp = pasta.getWorksheet("Comparativo");
    let linhaAereo = null;
    planilhaComp.eachRow((linha) => {
      if (linha.getCell(1).value === "Aéreo") linhaAereo = linha;
    });
    const celTotal = linhaAereo?.getCell(2);
    conferir("excel: total Simples do aereo e NUMERO com formato R$", [typeof celTotal?.value, c2(celTotal?.value), celTotal?.numFmt], ["number", 61487.53, "R$#,##0.00"]);
    conferir("excel: multiplicador e numero", [typeof linhaAereo?.getCell(3).value, c2(linhaAereo?.getCell(3).value)], ["number", 4.26]);
    conferir("excel: presumido e real do aereo", [c2(linhaAereo?.getCell(4).value), c2(linhaAereo?.getCell(6).value)], [49473.92, 45618.75]);
    const planilhaItens = pasta.getWorksheet("Itens");
    conferir("excel itens: 150 linhas mais o cabecalho", planilhaItens.rowCount, 151);
    const linha1 = planilhaItens.getRow(2);
    conferir("excel itens: US$ unitario com 4 casas e custo por peca do aereo (simples)", [typeof linha1.getCell(4).value, linha1.getCell(4).numFmt, c2(linha1.getCell(6).value), linha1.getCell(6).numFmt], ["number", '"US$"#,##0.0000', 13.68, "R$#,##0.00"]);
    const planilhaAereo = pasta.getWorksheet("Aéreo");
    const despesasDaAba = [];
    planilhaAereo.eachRow((linha) => {
      if (linha.getCell(1).value === "Despachante CBW") despesasDaAba.push([linha.getCell(2).value, linha.getCell(3).value, linha.getCell(3).numFmt]);
    });
    conferir("excel do cenario: despesa em reais como numero", despesasDaAba, [["BRL", 2310, "R$#,##0.00"]]);

    await banco.salvarEstudo(cbw.id, { cabecalho: { observacao: "  ZZ obs do estudo  " } });
    const comObs = await banco.lerEstudo(cbw.id);
    conferir("observacao do estudo grava e le (aparada)", comObs.estudo.observacao, "ZZ obs do estudo");
    const pastaObs = new ExcelJS.Workbook();
    await pastaObs.xlsx.load(await excelDoEstudo(comObs));
    const textosObs = [];
    pastaObs.getWorksheet("Comparativo").eachRow((l) => textosObs.push(String(l.getCell(1).value ?? "")));
    conferir("excel: observacao em uma linha so quando existe", [textosObs.includes("Observação: ZZ obs do estudo"), pasta.getWorksheet("Comparativo").getRow(3).getCell(1).value === null || !String(pasta.getWorksheet("Comparativo").getRow(3).getCell(1).value).startsWith("Observação")], [true, true]);
    conferir("pdf com observacao continua valido", (await pdfDoEstudo(comObs)).subarray(0, 4).toString("latin1"), "%PDF");
    await banco.salvarEstudo(cbw.id, { cabecalho: { observacao: "" } });

    const pdfBuf = await pdfDoEstudo(lidoCbw);
    conferir("pdf do estudo cbw: comeca com %PDF e tem varias paginas", [Buffer.isBuffer(pdfBuf), pdfBuf.subarray(0, 4).toString("latin1"), (pdfBuf.toString("latin1").match(/\/Type \/Page\b/g) ?? []).length > 3], [true, "%PDF", true]);
    if (process.env.IMPORTACAO_SAIDA) {
      const { writeFileSync } = await import("node:fs");
      writeFileSync(`${process.env.IMPORTACAO_SAIDA}/EI-cbw.xlsx`, xlsxBuf);
      writeFileSync(`${process.env.IMPORTACAO_SAIDA}/EI-cbw.pdf`, pdfBuf);
    }

    console.log("Excluir e desfazer, lista");
    const achar = async (busca) => (await banco.listarEstudos({ busca, porPagina: 100 })).linhas;
    conferir("lista traz a cbw com mercadoria e melhor cenario", await (async () => {
      const l = (await achar("ZZ-IMP cbw"))[0];
      return [l.numero === cbw.numero, c2(l.mercadoriaUsd), l.melhor?.tipo, c2(l.melhor?.multiplicador)];
    })(), [true, 2573.05, "AEREO", 4.26]);
    await banco.excluirEstudo(a.id);
    conferir("excluir: some da lista e do lerEstudo", [(await achar("ZZ-IMP a")).length, await banco.lerEstudo(a.id)], [0, null]);
    await banco.restaurarEstudo(a.id);
    conferir("restaurar: volta", [(await achar("ZZ-IMP a")).length, (await banco.lerEstudo(a.id))?.estudo.id === a.id], [1, true]);

    const todos = await banco.listarEstudos({ busca: "ZZ-IMP", ordenar: "numero", direcao: "desc", pagina: 1, porPagina: 2 });
    const numerosZZ = (await achar("ZZ-IMP")).map((l) => l.numero);
    conferir("lista ordena pelo numero desc e pagina", [todos.total, todos.linhas.length, todos.linhas.map((l) => l.numero)], [5, 2, [...numerosZZ].sort((x, y) => y - x).slice(0, 2)]);
    const pag2 = await banco.listarEstudos({ busca: "ZZ-IMP", ordenar: "numero", direcao: "desc", pagina: 3, porPagina: 2 });
    conferir("pagina 3 de 2 por pagina tem 1", pag2.linhas.length, 1);

    console.log("Modelos e aliquotas");
    const modelo = await banco.salvarModelo({ nome: "ZZ-IMP modelo", tipo: "AEREO", despesas: [{ nome: "Despachante", moeda: "BRL", valor: 100, entra: "OUTRAS" }] });
    conferir("modelo grava e lista por tipo", [(await banco.listarModelos("AEREO")).some((m) => m.id === modelo.id), (await banco.listarModelos("COURIER")).some((m) => m.id === modelo.id)], [true, false]);
    let erroModelo = null;
    try {
      await banco.salvarModelo({ nome: "ZZ-IMP ruim", tipo: "AEREO", despesas: [{ nome: "x", moeda: "EUR", valor: 1, entra: "OUTRAS" }] });
    } catch (e) {
      erroModelo = e.message;
    }
    conferir("modelo com moeda invalida recusa", /moeda/i.test(erroModelo || ""), true);
    const comNatureza = await banco.salvarModelo({ nome: "ZZ-IMP natureza", tipo: "AEREO", despesas: [{ nome: "Capatazia", moeda: "USD", valor: 50, entra: "OUTRAS", natureza: "PESO" }, { nome: "CBW", moeda: "BRL", valor: 2310, entra: "OUTRAS" }] });
    conferir("despesa grava a natureza (sem ela, fixa)", comNatureza.despesas.map((d) => d.natureza), ["PESO", "FIXA"]);
    await banco.excluirModelo(comNatureza.id);
    let erroNatureza = null;
    try {
      await banco.salvarModelo({ nome: "ZZ-IMP natureza ruim", tipo: "AEREO", despesas: [{ nome: "x", moeda: "BRL", valor: 1, entra: "OUTRAS", natureza: "DIAS" }] });
    } catch (e) {
      erroNatureza = e.message;
    }
    conferir("natureza desconhecida recusa", /fixa ou variar/.test(erroNatureza || ""), true);
    await banco.excluirModelo(modelo.id);
    conferir("modelo exclui", (await banco.listarModelos()).some((m) => m.id === modelo.id), false);
    const achadas = await banco.listarAliquotas({ busca: NCM_ZZ });
    conferir("aliquota lista pela busca, em numero", [achadas.length, achadas[0]?.ii], [1, 0.108]);
    await banco.excluirAliquota(NCM_ZZ);
    conferir("aliquota exclui", (await banco.listarAliquotas({ busca: NCM_ZZ })).length, 0);

    console.log("Itens pela lista do fornecedor e pelo pedido de compra");
    const cot5 = { valor: 5, data: "2026-12-05", origem: "teste" };
    const fonteZz = await prisma.fonteColeta.create({ data: { nome: "ZZ IMP Fonte", dominio: "zz-imp.invalid", tipo: "FORNECEDOR" } });
    const fornZz = await prisma.fornecedor.create({ data: { nome: "ZZ IMP Fornecedor", fonteId: fonteZz.id, moedaLista: "USD", fatorImportacao: 2.2 } });
    const coletado = (codigo, nome, normal, usd) => ({
      fonteId: fonteZz.id, chave: `codigo:${codigo}`, origem: "arquivo", codigo, nome, precoNormal: normal,
      precoOriginal: { moeda: "USD", valor: usd, cotacao: 5, cotacaoData: "2026-12-05", cotacaoOrigem: "teste", fator: 2.2 },
    });
    const colA = await prisma.produtoColetado.create({ data: coletado("ZZ-IMP-A", "ZZ IMP Placa Arduino", 22, 2.5) });
    await prisma.produtoColetado.create({ data: coletado("ZZ-IMP-B", "ZZ IMP Sensor", 11, 1.25) });
    const prodA = await prisma.produto.create({ data: { sku: "ZZ-IMP-P1", tituloBase: "ZZ IMP P1", ncm: "8473.30.49", pesoKg: 0.1 } });
    const prodB = await prisma.produto.create({ data: { sku: "ZZ-IMP-P2", tituloBase: "ZZ IMP P2", ncm: "9999.99.99", pesoKg: 0.05 } });
    const prodC = await prisma.produto.create({ data: { sku: "ZZ-IMP-P3", tituloBase: "ZZ IMP P3", ncm: "9999.99.99", pesoKg: 0.02 } });
    const vincA = await prisma.produtoFornecedor.create({ data: { produtoId: prodA.id, fornecedorId: fornZz.id, codigo: "ZZ-IMP-A", descricao: "ZZ IMP Placa Arduino", precoFornecedor: 22, precoCusto: 10 } });
    await prisma.produtoFornecedor.create({ data: { produtoId: prodB.id, fornecedorId: fornZz.id, codigo: "ZZ-IMP-SEM", descricao: "ZZ IMP Sem lista", precoFornecedor: 22, precoCusto: 10 } });
    const pedidoZz = await prisma.pedidoDeCompra.create({
      data: {
        numero: 97000001, fornecedorId: fornZz.id,
        itens: { create: [
          { produtoId: prodA.id, vinculoId: vincA.id, quantidade: 100, precoUnitario: 22, ordem: 0 },
          { produtoId: prodB.id, quantidade: 50, precoUnitario: 22, ordem: 1 },
          { produtoId: prodC.id, quantidade: 10, precoUnitario: null, ordem: 2 },
        ] },
      },
      include: { itens: { orderBy: { ordem: "asc" } } },
    });

    const achados = await banco.buscarNaListaDoFornecedor({ fornecedorId: fornZz.id, busca: "arduino" });
    conferir(
      "busca na lista acha pelo nome e traz US$",
      achados.map((x) => [x.nome, x.codigo, x.precoUsd, x.ncm, x.produtoId, x.pesoKg, x.produtoColetadoId]),
      [["ZZ IMP Placa Arduino", "ZZ-IMP-A", 2.5, "8473.30.49", prodA.id, 0.1, colA.id]],
    );
    conferir("busca vazia traz a lista do fornecedor", (await banco.buscarNaListaDoFornecedor({ fornecedorId: fornZz.id })).length, 2);

    const antes = JSON.stringify(await prisma.pedidoDeCompra.findUnique({ where: { id: pedidoZz.id }, include: { itens: { orderBy: { ordem: "asc" } } } }));
    const doPedido = await banco.criarEstudoDoPedido(pedidoZz.id, { usuario: "teste", cotacao: cot5 });
    const e = await banco.lerEstudo(doPedido.id);
    conferir("estudo do pedido: titulo, fornecedor e origem", [e.estudo.titulo, e.estudo.fornecedorId, e.estudo.pedidoDeCompraOrigemId, e.estudo.cotacao], ["Pedido PC-97000001", fornZz.id, pedidoZz.id, 5]);
    conferir(
      "pedido vira estudo com US$ da lista",
      [e.itens[0].descricao, e.itens[0].quantidade, e.itens[0].precoUsd, e.itens[0].ncm, e.itens[0].pesoKg, e.itens[0].produtoId, e.itens[0].produtoColetadoId, e.itens[0].origemAliquotas, e.itens[0].ii],
      ["ZZ IMP Placa Arduino", 100, 2.5, "8473.30.49", 0.1, prodA.id, colA.id, "TABELA", 0.108],
    );
    conferir(
      "item sem lista usa o preço do pedido convertido",
      [e.itens[1].quantidade, e.itens[1].precoUsd, e.itens[1].produtoColetadoId, e.itens[1].origemAliquotas, doPedido.origensDoPreco],
      [50, 2, null, "SEM_NCM", ["LISTA", "PEDIDO_CONVERTIDO", "SEM_PRECO"]],
    );
    conferir("pedido com preco nulo nao vira US$ convertido: origem SEM_PRECO", [e.itens[2].quantidade, e.itens[2].precoUsd, doPedido.origensDoPreco[2]], [10, 0, "SEM_PRECO"]);
    conferir(
      "observacao do estudo diz o que veio do pedido e o que esta sem preco",
      [e.estudo.observacao?.includes("Preço convertido do pedido (sem item na lista do fornecedor): ZZ-IMP-P2."), e.estudo.observacao?.includes("Sem preço no pedido (conferir): ZZ-IMP-P3."), e.estudo.observacao?.includes("ZZ-IMP-P1")],
      [true, true, false],
    );
    const depois = JSON.stringify(await prisma.pedidoDeCompra.findUnique({ where: { id: pedidoZz.id }, include: { itens: { orderBy: { ordem: "asc" } } } }));
    conferir("copiar nao altera o pedido", depois, antes);
    // Peso do produto e por unidade do Rise; o pedido e a lista falam em caixas (fator): o peso do item e o da caixa.
    await prisma.itemDoPedidoDeCompra.updateMany({ where: { pedidoId: pedidoZz.id, produtoId: prodA.id }, data: { fator: 5 } });
    await prisma.produtoFornecedor.update({ where: { id: vincA.id }, data: { fator: 4 } });
    const comFator = await banco.lerEstudo((await banco.criarEstudoDoPedido(pedidoZz.id, { cotacao: cot5 })).id);
    conferir("pedido em caixas: peso do item = peso x fator", comFator.itens[0].pesoKg, 0.5);
    conferir("lista do fornecedor: peso do item = peso x fator do vinculo", (await banco.buscarNaListaDoFornecedor({ fornecedorId: fornZz.id, busca: "arduino" }))[0].pesoKg, 0.4);
    // Medida COM embalagem no cadastro (09/12/2026): vale no lugar da peca nua, marca o item e a conta nao soma os %.
    conferir("sem medida embalada no cadastro: item sem as marcas", [comFator.itens[0].pesoEmbalado, comFator.itens[0].volumeEmbalado], [false, false]);
    await prisma.produto.update({ where: { id: prodA.id }, data: { pesoEmbaladoKg: 0.12, comprimentoEmbaladoCm: 10, larguraEmbaladaCm: 5, alturaEmbaladaCm: 2 } });
    const comEmbalagem = await banco.lerEstudo((await banco.criarEstudoDoPedido(pedidoZz.id, { cotacao: cot5 })).id);
    const itEmb = comEmbalagem.itens[0];
    // 0,12 kg x 5 = 0,6; 10 x 5 x 2 cm = 0,0001 m3 x 5 = 0,0005
    conferir("medida embalada: peso e volume x fator do pedido, com as marcas", [itEmb.pesoKg, itEmb.pesoSistemaKg, itEmb.pesoEmbalado, itEmb.volumeSistemaM3, itEmb.volumeEmbalado], [0.6, 0.6, true, 0.0005, true]);
    const brutoEsperado = Math.round(comEmbalagem.itens.reduce((s, i) => s + (i.pesoKg ?? 0) * i.quantidade * (i.pesoEmbalado ? 1 : 1.15), 0) * 1000) / 1000;
    conferir("cenario do estudo: o item embalado entra sem os 15%", [comEmbalagem.cenariosConta.length > 0, ...new Set(comEmbalagem.cenariosConta.map((c) => c.pesoBrutoKg))], [true, brutoEsperado]);
    const daLista = (await banco.buscarNaListaDoFornecedor({ fornecedorId: fornZz.id, busca: "arduino" }))[0];
    conferir("lista do fornecedor: medida embalada x fator do vinculo, com as marcas", [daLista.pesoKg, daLista.pesoEmbalado, daLista.volumeSistemaM3, daLista.volumeEmbalado], [0.48, true, 0.0004, true]);
    // So o peso embalado: o volume volta a ser o da peca nua (aqui, sem medida nenhuma) e so o peso fica marcado.
    await prisma.produto.update({ where: { id: prodA.id }, data: { comprimentoEmbaladoCm: null } });
    const soPeso = (await banco.buscarNaListaDoFornecedor({ fornecedorId: fornZz.id, busca: "arduino" }))[0];
    conferir("so o peso embalado no cadastro: volume sem marca", [soPeso.pesoEmbalado, soPeso.volumeSistemaM3, soPeso.volumeEmbalado], [true, null, false]);
    await prisma.produto.update({ where: { id: prodA.id }, data: { pesoEmbaladoKg: null, larguraEmbaladaCm: null, alturaEmbaladaCm: null } });
    // Valor nulo na lista nao e US$ 0: segue o mesmo caminho de "sem preco" do pedido.
    await prisma.produtoColetado.update({ where: { id: colA.id }, data: { precoNormal: null, precoOriginal: { moeda: "USD", valor: null } } });
    await prisma.itemDoPedidoDeCompra.updateMany({ where: { pedidoId: pedidoZz.id, produtoId: prodA.id }, data: { precoUnitario: null } });
    const valorNulo = await banco.criarEstudoDoPedido(pedidoZz.id, { cotacao: cot5 });
    const lidoNulo = await banco.lerEstudo(valorNulo.id);
    conferir("valor nulo na lista: origem SEM_PRECO e aviso na observacao", [valorNulo.origensDoPreco[0], lidoNulo.itens[0].precoUsd, lidoNulo.estudo.observacao?.includes("ZZ-IMP-P1")], ["SEM_PRECO", 0, true]);
    let erroPedido = null;
    try {
      await banco.criarEstudoDoPedido("nao-existe", { usuario: "teste", cotacao: cot5 });
    } catch (x) {
      erroPedido = x.message;
    }
    conferir("pedido inexistente recusa", /pedido/i.test(erroPedido || ""), true);

    // A bolha do "Vale importar?" (06/12/2026): o fornecedor do estudo sai, mesmo padrao; os concorrentes vem com preco
    // normal e estoque, a propria loja fora.
    await prisma.produtoFornecedor.update({ where: { id: vincA.id }, data: { padrao: true } });
    const outro = await prisma.fornecedor.create({ data: { nome: "ZZ IMP Outro" } });
    await prisma.produtoFornecedor.create({ data: { produtoId: prodA.id, fornecedorId: outro.id, codigo: "ZZ-IMP-O", precoCusto: 7 } });
    const loja = await prisma.fonteColeta.create({ data: { nome: "ZZ IMP Loja", dominio: "zz-imp-loja.invalid", tipo: "CONCORRENTE" } });
    const propria = await prisma.fonteColeta.create({ data: { nome: "ZZ IMP 4hobby", dominio: "zz-imp-4h.invalid", tipo: "CONCORRENTE" } });
    const colLoja = await prisma.produtoColetado.create({ data: { fonteId: loja.id, chave: "codigo:ZZ-L", origem: "site", codigo: "ZZ-L", nome: "ZZ L", precoNormal: 9, precoPromocional: 5, quantidade: 3 } });
    const colPropria = await prisma.produtoColetado.create({ data: { fonteId: propria.id, chave: "codigo:ZZ-4", origem: "site", codigo: "ZZ-4", nome: "ZZ 4", precoNormal: 4, quantidade: 3 } });
    await prisma.produtoConcorrente.createMany({ data: [
      { produtoId: prodA.id, produtoColetadoId: colLoja.id },
      { produtoId: prodA.id, produtoColetadoId: colPropria.id },
      { produtoId: prodA.id, fonteManual: "ZZ Manual", precoManual: 3 },
    ] });
    const infoA = Object.values(await banco.infoDosItens(doPedido.id)).find((x) => x.sku === "ZZ-IMP-P1");
    conferir("bolha: o fornecedor do estudo sai, mesmo padrao", infoA.fornecedores.map((f) => [f.nome, f.custo, f.atual]), [["ZZ IMP Outro", 7, false]]);
    conferir(
      "bolha: concorrentes com o preco normal e o estoque, a 4hobby fora, o manual nao informado",
      infoA.concorrentes,
      [{ nome: "ZZ IMP Loja", preco: 9, estoque: "em-estoque" }, { nome: "ZZ Manual", preco: 3, estoque: "nao-informado" }],
    );
    conferir("bolha: fora do estudo (busca na lista) o fornecedor dele tambem sai", (await banco.infoDosProdutos([prodA.id], fornZz.id))[prodA.id].fornecedores.map((f) => f.nome), ["ZZ IMP Outro"]);
  } finally {
    await limpar(manter);
  }
} finally {
  await prisma.$disconnect();
}

console.log(falhas ? `\n${falhas} falha(s)` : "\ntudo ok");
process.exit(falhas ? 1 : 0);
