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
const { calcularCenario, DIVISOR_PADRAO } = await import("../src/lib/importacao/calculo.js");
const lerJson = (nome) => JSON.parse(readFileSync(new URL(`./fixtures/importacao/${nome}`, import.meta.url), "utf8"));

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
conferir("item sem aliquota nao da NaN", [Number.isFinite(semAliquota.totais.simples), semAliquota.avisos.some((a) => a.codigo === "ITEM_SEM_ALIQUOTA" && a.texto.includes(ITENS_CBW[0].descricao))], [true, true]);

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

let erro = null;
try {
  rodar(cenarioCbw({ tipo: "MARITIMO" }));
} catch (e) {
  erro = e.message;
}
conferir("maritimo ainda nao suportado", erro, "tipo de cenario ainda nao suportado: MARITIMO");

console.log(falhas ? `\n${falhas} falha(s)` : "\ntudo ok");
process.exit(falhas ? 1 : 0);
