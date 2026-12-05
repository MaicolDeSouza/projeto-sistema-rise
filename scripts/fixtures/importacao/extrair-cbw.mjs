/**
 * Extrai da planilha da consultoria (CBW, estudo PR126-26) os dados que provam a conta de importacao:
 * os 150 itens da aba "Calculo" e a tabela de NCMs da "Planilha2". Gera dois JSON ao lado deste arquivo.
 *
 *   node scripts/fixtures/importacao/extrair-cbw.mjs "<caminho do .xlsx>"
 *
 * Le VALORES (nao formulas): celula de formula vem como { formula, result }, e o que vale e o result.
 */
import ExcelJS from "exceljs";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const caminho = process.argv[2];
if (!caminho) {
  console.error('uso: node extrair-cbw.mjs "<caminho.xlsx>"');
  process.exit(1);
}

// Formula guarda o valor calculado em .result; texto rico em .richText. Sem isso o JSON levaria objetos.
function valorDe(celula) {
  let v = celula.value;
  if (v && typeof v === "object") {
    if ("result" in v) v = v.result;
    else if (Array.isArray(v.richText)) v = v.richText.map((t) => t.text).join("");
  }
  return v === undefined ? null : v;
}

const numero = (c) => {
  const v = valorDe(c);
  return typeof v === "number" ? v : v == null || v === "" ? null : Number(v);
};
const texto = (c) => {
  const v = valorDe(c);
  return v == null ? null : String(v).trim();
};

const livro = new ExcelJS.Workbook();
await livro.xlsx.readFile(caminho);

const calculo = livro.getWorksheet("Cálculo");
const itens = [];
for (let linha = 14; linha <= 163; linha++) {
  const l = calculo.getRow(linha);
  itens.push({
    id: numero(l.getCell("A")),
    descricao: texto(l.getCell("B")),
    quantidade: numero(l.getCell("G")),
    precoUsd: numero(l.getCell("I")),
    ii: numero(l.getCell("M")),
    ipi: numero(l.getCell("N")),
    pis: numero(l.getCell("O")),
    cofins: numero(l.getCell("P")),
    icms: numero(l.getCell("Q")),
    // A planilha escreve SIM/NAO; so "SIM" liga o ICMS-ST do item.
    st: (texto(l.getCell("R")) || "").toUpperCase().startsWith("S"),
    mva: numero(l.getCell("U")) ?? 0,
  });
}

const planilha2 = livro.getWorksheet("Planilha2");
const ncms = [];
for (let linha = 2; linha <= 51; linha++) {
  const l = planilha2.getRow(linha);
  ncms.push({
    ncm: texto(l.getCell("A")),
    ii: numero(l.getCell("B")),
    observacao: texto(l.getCell("C")),
    ipi: numero(l.getCell("D")),
    pis: numero(l.getCell("E")),
    cofins: numero(l.getCell("F")),
  });
}

const pasta = fileURLToPath(new URL(".", import.meta.url));
writeFileSync(pasta + "cbw-pr126-26.json", JSON.stringify({ itens }, null, 2) + "\n");
writeFileSync(pasta + "ncms-cbw.json", JSON.stringify({ ncms }, null, 2) + "\n");

const somaUsd = itens.reduce((s, i) => s + i.quantidade * i.precoUsd, 0);
console.log(`${itens.length} itens (soma US$ ${somaUsd.toFixed(4)}) e ${ncms.length} NCMs`);
