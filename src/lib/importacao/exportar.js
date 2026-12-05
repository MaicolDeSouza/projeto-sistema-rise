import PDFDocument from "pdfkit";

import { paraFonteDoPdf } from "@/lib/compras/pdf";
import { emDinheiro } from "@/lib/dinheiro";
import { totalEmReais } from "@/lib/importacao/automaticos";
import { emMultiplicador, menorPorRegime, regimeEmMinusculo, REGIMES } from "@/lib/importacao/comparativo";
import { NOME_DO_CENARIO } from "@/lib/importacao/formulario";

/**
 * PDF e Excel do estudo de importacao, feitos do estudo GRAVADO (o retorno de `lerEstudo`). Nada aqui recalcula: usa
 * `resultados`, que a conta ja devolveu sem arredondar. So a apresentacao arredonda (2 casas; US$ unitario com 4): o
 * Excel guarda o numero inteiro com o formato da celula, nunca texto, para o operador poder somar e conferir.
 */

const BRL = "R$#,##0.00";
const USD = '"US$"#,##0.00';
const USD_UNITARIO = '"US$"#,##0.0000';
const rotuloDoNumero = (numero) => `EI-${String(numero).padStart(4, "0")}`;
const dataCurta = (valor) => (valor ? new Date(valor).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) : null);
const NOME_DO_REGIME = Object.fromEntries(REGIMES);
// Linhas do detalhe de um cenario, na ordem em que somam o total do Simples (mercadoria + frete + impostos + despesas).
const COMPOSICAO = [
  ["mercadoria", "Mercadoria"],
  ["freteSeguro", "Frete e seguro"],
  ["ii", "II"],
  ["ipi", "IPI"],
  ["pis", "PIS"],
  ["cofins", "COFINS"],
  ["icms", "ICMS"],
  ["st", "ICMS-ST"],
  ["acessorias", "Despesas acessórias"],
  ["outras", "Outras despesas"],
];
const ONDE_ENTRA = { FRETE: "Frete", BASE_ICMS: "Base do ICMS", OUTRAS: "Outras" };

const cabecalhoDoEstudo = ({ estudo }) => {
  const data = dataCurta(estudo.cotacaoData);
  return {
    titulo: `${rotuloDoNumero(estudo.numero)} · ${estudo.titulo}`,
    fornecedor: estudo.fornecedor?.nome ?? "—",
    dolar: `${Number(estudo.cotacao).toLocaleString("pt-BR", { maximumFractionDigits: 6 })}${data ? ` (PTAX de ${data})` : ""}`,
    rateio: estudo.rateio === "PESO" ? "pelo peso" : "pelo valor",
    observacao: String(estudo.observacao ?? "").trim(),
  };
};

/** "Anexos: estudo-cbw.pdf, cotacao.xlsx", ou null sem anexo. */
const linhaDosAnexos = (anexos) => (anexos?.length ? `Anexos: ${anexos.map((a) => a.nomeOriginal).join(", ")}` : null);

/** Subtotais das despesas do cenario por grupo (rota e fixas), em reais, das despesas que entraram na conta. */
function despesasPorGrupo(lido, tipo) {
  const despesas = (lido.cenariosConta ?? []).find((c) => c.tipo === tipo)?.despesas ?? [];
  const taxa = Number(lido.estudo.cotacao) || 0;
  return {
    rota: despesas.filter((d) => d.grupo !== "FIXA"),
    fixas: despesas.filter((d) => d.grupo === "FIXA"),
    totalRota: totalEmReais(despesas.filter((d) => d.grupo !== "FIXA"), taxa),
    totalFixas: totalEmReais(despesas.filter((d) => d.grupo === "FIXA"), taxa),
  };
}

// ---------- Excel ----------

function estilizarCabecalho(linha) {
  linha.font = { bold: true };
  linha.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
  linha.eachCell((celula) => {
    celula.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF3F4F6" } };
    celula.border = { bottom: { style: "thin", color: { argb: "FFD1D5DB" } } };
  });
}

/** @returns {Promise<Buffer>} */
export async function excelDoEstudo(lido, { anexos = [] } = {}) {
  const ExcelJS = (await import("exceljs")).default;
  const { estudo, itens, cenarios, resultados } = lido;
  const cab = cabecalhoDoEstudo(lido);
  const livro = new ExcelJS.Workbook();
  livro.creator = "Sistema Rise";
  livro.created = new Date();

  // --- Comparativo: cenario x regime, total e multiplicador (colunas B..G) ---
  const comparativo = livro.addWorksheet("Comparativo");
  comparativo.addRow([cab.titulo]).font = { bold: true, size: 14 };
  comparativo.addRow([`Fornecedor: ${cab.fornecedor} · Dólar R$${cab.dolar} · Rateio ${cab.rateio}`]);
  if (cab.observacao) comparativo.addRow([`Observação: ${cab.observacao}`]);
  if (linhaDosAnexos(anexos)) comparativo.addRow([linhaDosAnexos(anexos)]);
  comparativo.addRow([]);
  const topo = comparativo.addRow(["Cenário", ...REGIMES.flatMap(([, rotulo]) => [`${rotulo} · total`, `${rotulo} · ×`])]);
  estilizarCabecalho(topo);
  const menores = menorPorRegime(resultados);
  for (const r of resultados) {
    const linha = comparativo.addRow([NOME_DO_CENARIO[r.tipo], ...REGIMES.flatMap(([chave]) => [r.totais[chave], r.multiplicador[chave]])]);
    REGIMES.forEach(([chave], n) => {
      const total = linha.getCell(2 + n * 2);
      const mult = linha.getCell(3 + n * 2);
      total.numFmt = BRL;
      mult.numFmt = '"×"0.00';
      if (menores[chave] === r.tipo) {
        for (const celula of [total, mult]) {
          celula.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFD1FAE5" } };
          celula.font = { bold: true, color: { argb: "FF047857" } };
        }
      }
    });
  }
  comparativo.getColumn(1).width = 16;
  for (let n = 2; n <= 7; n++) comparativo.getColumn(n).width = n % 2 === 0 ? 20 : 12;

  // --- Itens: o custo por peca de cada cenario x regime ---
  const aba = livro.addWorksheet("Itens");
  const cabecalhoItens = ["#", "Item", "Qtde", "Preço US$", "Peso kg"];
  for (const r of resultados) for (const [, rotulo] of REGIMES) cabecalhoItens.push(`${NOME_DO_CENARIO[r.tipo]} · ${rotulo}`, `${NOME_DO_CENARIO[r.tipo]} · ${rotulo} (US$)`);
  const taxa = Number(estudo.cotacao) || 0;
  estilizarCabecalho(aba.addRow(cabecalhoItens));
  itens.forEach((item, n) => {
    const linha = aba.addRow([n + 1, item.descricao, item.quantidade, item.precoUsd, item.pesoKg ?? null]);
    linha.getCell(4).numFmt = USD_UNITARIO;
    let coluna = 6;
    for (const r of resultados) {
      const calculado = r.itens.find((i) => i.id === item.id);
      for (const [chave] of REGIMES) {
        const valor = calculado?.unitario[chave] ?? null;
        const celula = linha.getCell(coluna++);
        celula.value = valor;
        celula.numFmt = BRL;
        // O mesmo custo em dolar (pela cotacao do estudo), para comparar com o preco do fornecedor.
        const emDolar = linha.getCell(coluna++);
        emDolar.value = valor === null || !(taxa > 0) ? null : valor / taxa;
        emDolar.numFmt = USD_UNITARIO;
      }
    }
  });
  aba.getColumn(2).width = 48;
  for (let n = 3; n <= 5 + resultados.length * 6; n++) aba.getColumn(n).width = n === 3 ? 8 : 16;
  aba.views = [{ state: "frozen", xSplit: 2, ySplit: 1 }];

  // --- Uma aba por cenario ligado: parametros, despesas e composicao do total ---
  for (const r of resultados) {
    const cenario = (lido.cenariosConta ?? []).find((c) => c.tipo === r.tipo) ?? cenarios.find((c) => c.tipo === r.tipo);
    const grupos = despesasPorGrupo(lido, r.tipo);
    const planilha = livro.addWorksheet(NOME_DO_CENARIO[r.tipo]);
    planilha.addRow([`${cab.titulo} · ${NOME_DO_CENARIO[r.tipo]}`]).font = { bold: true, size: 14 };
    planilha.addRow([]);
    const parametro = (nome, valor, formato) => {
      const linha = planilha.addRow([nome, valor]);
      if (formato) linha.getCell(2).numFmt = formato;
    };
    parametro("Peso bruto (kg)", cenario?.pesoBrutoKg ?? 0, "#,##0.###");
    parametro("Volume (m³)", cenario?.volumeM3 ?? 0, "#,##0.###");
    parametro(`Cobrado (${r.cobrado.unidade === "m3" ? "m³" : "kg"})`, r.cobrado.quantidade, "#,##0.###");
    parametro("Tarifa (US$)", cenario?.tarifaUsd ?? 0, USD);
    parametro("Seguro (US$)", cenario?.seguroUsd ?? 0, USD);
    parametro("Frete total (US$)", r.freteUsd, USD);
    parametro("IOF (%)", cenario?.iofPercentual ?? 0, "0.00");
    parametro("ICMS da remessa", cenario?.icmsRemessa ?? 0, "0.00%");
    planilha.addRow([]);
    for (const [titulo, lista, total] of [
      ["Despesas da rota", grupos.rota, grupos.totalRota],
      ["Despesas fixas", grupos.fixas, grupos.totalFixas],
    ]) {
      estilizarCabecalho(planilha.addRow([titulo, "Moeda", "Valor", "Entra em"]));
      for (const d of lista) {
        const linha = planilha.addRow([d.nome, d.moeda, Number(d.valor), ONDE_ENTRA[d.entra] ?? d.entra]);
        linha.getCell(3).numFmt = d.moeda === "USD" ? USD : BRL;
      }
      const soma = planilha.addRow([`Subtotal ${titulo.toLowerCase()} (R$)`, "BRL", total]);
      soma.font = { bold: true };
      soma.getCell(3).numFmt = BRL;
      planilha.addRow([]);
    }
    planilha.addRow([]);
    estilizarCabecalho(planilha.addRow(["Composição do custo", "Valor"]));
    for (const [chave, rotulo] of COMPOSICAO) {
      const linha = planilha.addRow([rotulo, r.totais[chave]]);
      linha.getCell(2).numFmt = BRL;
    }
    for (const [chave] of REGIMES) {
      const linha = planilha.addRow([`Total ${NOME_DO_REGIME[chave]}`, r.totais[chave], r.multiplicador[chave]]);
      linha.font = { bold: true };
      linha.getCell(2).numFmt = BRL;
      linha.getCell(3).numFmt = '"×"0.00';
    }
    for (const aviso of r.avisos) planilha.addRow([aviso.texto]);
    planilha.getColumn(1).width = 34;
    planilha.getColumn(2).width = 18;
    planilha.getColumn(3).width = 16;
    planilha.getColumn(4).width = 16;
  }

  return Buffer.from(await livro.xlsx.writeBuffer());
}

// ---------- PDF ----------

const TEXTO = "#111827";
const CINZA = "#6b7280";
const LINHA = "#d1d5db";
const FUNDO = "#f3f4f6";
const VERDE = "#047857";
const FUNDO_VERDE = "#d1fae5";
const MARGEM = 36;
const ALTURA_DA_LINHA = 16;

/**
 * Tabela simples que quebra de pagina repetindo o cabecalho. `colunas`: [{ titulo, largura, alinhar }]; `linhas`: listas de
 * textos, ou { celulas, destaque: [indices] } para pintar de verde as celulas do menor total.
 */
function desenharTabela(doc, colunas, linhas) {
  // O pdfkit nao corta texto sem quebrar a linha (ellipsis exige altura): encurta aqui, pela largura real na fonte.
  const caber = (texto, largura) => {
    let corte = paraFonteDoPdf(texto);
    if (doc.widthOfString(corte) <= largura) return corte;
    while (corte.length > 1 && doc.widthOfString(`${corte}...`) > largura) corte = corte.slice(0, -1);
    return `${corte.trimEnd()}...`;
  };
  const fundo = () => doc.page.height - MARGEM;
  const cabecalho = () => {
    const y = doc.y;
    doc.rect(MARGEM, y, colunas.reduce((s, c) => s + c.largura, 0), ALTURA_DA_LINHA + 2).fill(FUNDO);
    let x = MARGEM;
    doc.font("Helvetica-Bold").fontSize(8).fillColor(CINZA);
    for (const c of colunas) {
      doc.text(caber(c.titulo, c.largura - 6), x + 3, y + 4, { width: c.largura - 6, align: c.alinhar ?? "left", lineBreak: false });
      x += c.largura;
    }
    doc.y = y + ALTURA_DA_LINHA + 2;
  };
  cabecalho();
  for (const linha of linhas) {
    if (doc.y + ALTURA_DA_LINHA > fundo()) {
      doc.addPage();
      cabecalho();
    }
    const celulas = Array.isArray(linha) ? linha : linha.celulas;
    const destaque = Array.isArray(linha) ? [] : linha.destaque ?? [];
    const y = doc.y;
    let x = MARGEM;
    colunas.forEach((c, n) => {
      if (destaque.includes(n)) doc.rect(x, y, c.largura, ALTURA_DA_LINHA).fill(FUNDO_VERDE);
      doc
        .font(destaque.includes(n) ? "Helvetica-Bold" : "Helvetica")
        .fontSize(8.5)
        .fillColor(destaque.includes(n) ? VERDE : TEXTO)
        .text(caber(String(celulas[n] ?? ""), c.largura - 6), x + 3, y + 4, { width: c.largura - 6, align: c.alinhar ?? "left", lineBreak: false });
      x += c.largura;
    });
    doc.lineWidth(0.4).strokeColor(LINHA).moveTo(MARGEM, y + ALTURA_DA_LINHA).lineTo(x, y + ALTURA_DA_LINHA).stroke();
    doc.y = y + ALTURA_DA_LINHA;
  }
}

function secao(doc, texto) {
  if (doc.y + 60 > doc.page.height - MARGEM) doc.addPage();
  doc.moveDown(1);
  doc.font("Helvetica-Bold").fontSize(11).fillColor(TEXTO).text(paraFonteDoPdf(texto), MARGEM, doc.y);
  doc.moveDown(0.4);
}

/** @returns {Promise<Buffer>} */
export function pdfDoEstudo(lido, { anexos = [] } = {}) {
  const { estudo, itens, resultados } = lido;
  const cab = cabecalhoDoEstudo(lido);
  const regime = regimeEmMinusculo(estudo.regimeDaVisao);

  return new Promise((resolver, rejeitar) => {
    const doc = new PDFDocument({ size: "A4", margin: MARGEM, info: { Title: paraFonteDoPdf(cab.titulo), Author: "Sistema Rise" } });
    const partes = [];
    doc.on("data", (parte) => partes.push(parte));
    doc.on("end", () => resolver(Buffer.concat(partes)));
    doc.on("error", rejeitar);
    const largura = doc.page.width - MARGEM * 2;

    doc.font("Helvetica-Bold").fontSize(16).fillColor(TEXTO).text(paraFonteDoPdf(cab.titulo), MARGEM, MARGEM, { width: largura });
    doc.font("Helvetica").fontSize(9).fillColor(CINZA).text(paraFonteDoPdf(`Fornecedor: ${cab.fornecedor}  ·  Dólar R$${cab.dolar}  ·  Rateio ${cab.rateio}`), { width: largura });
    if (cab.observacao) doc.font("Helvetica").fontSize(9).fillColor(CINZA).text(paraFonteDoPdf(`Observação: ${cab.observacao}`), { width: largura });
    if (linhaDosAnexos(anexos)) doc.font("Helvetica").fontSize(9).fillColor(CINZA).text(paraFonteDoPdf(linhaDosAnexos(anexos)), { width: largura });

    secao(doc, "Comparativo");
    const menores = menorPorRegime(resultados);
    const larguraRegime = (largura - 70) / 3;
    desenharTabela(
      doc,
      [{ titulo: "Cenário", largura: 70 }, ...REGIMES.flatMap(([, rotulo]) => [{ titulo: rotulo, largura: larguraRegime * 0.68, alinhar: "right" }, { titulo: "×", largura: larguraRegime * 0.32, alinhar: "right" }])],
      resultados.map((r) => ({
        celulas: [NOME_DO_CENARIO[r.tipo], ...REGIMES.flatMap(([chave]) => [emDinheiro(r.totais[chave]), emMultiplicador(r.multiplicador[chave])])],
        destaque: REGIMES.flatMap(([chave], n) => (menores[chave] === r.tipo ? [1 + n * 2, 2 + n * 2] : [])),
      })),
    );

    const avisos = resultados.flatMap((r) => r.avisos.map((a) => `${NOME_DO_CENARIO[r.tipo]}: ${a.texto}`));
    if (avisos.length) {
      doc.moveDown(0.6);
      doc.font("Helvetica").fontSize(8.5).fillColor("#92400e");
      for (const aviso of avisos) doc.text(paraFonteDoPdf(`• ${aviso}`), MARGEM, doc.y, { width: largura });
    }

    secao(doc, "Composição do custo");
    const colunasDoDetalhe = [{ titulo: "", largura: largura - resultados.length * 100 }, ...resultados.map((r) => ({ titulo: NOME_DO_CENARIO[r.tipo], largura: 100, alinhar: "right" }))];
    desenharTabela(doc, colunasDoDetalhe, [
      ...COMPOSICAO.map(([chave, rotulo]) => [rotulo, ...resultados.map((r) => emDinheiro(r.totais[chave]))]),
      ...REGIMES.map(([chave, rotulo]) => ({ celulas: [`Total ${rotulo}`, ...resultados.map((r) => emDinheiro(r.totais[chave]))], destaque: [] })),
    ]);

    // As despesas em dois grupos (as da rota, so do cenario; as fixas, comuns aos 3), como a tela mostra.
    secao(doc, "Despesas");
    desenharTabela(doc, colunasDoDetalhe, [
      ["Despesas da rota", ...resultados.map((r) => emDinheiro(despesasPorGrupo(lido, r.tipo).totalRota))],
      ["Despesas fixas", ...resultados.map((r) => emDinheiro(despesasPorGrupo(lido, r.tipo).totalFixas))],
    ]);

    secao(doc, `Custo por peça · ${NOME_DO_REGIME[regime]}`);
    const larguraDoCenario = 78;
    const fixas = 24 + 44 + 62;
    desenharTabela(
      doc,
      [
        { titulo: "#", largura: 24 },
        { titulo: "Item", largura: largura - fixas - resultados.length * larguraDoCenario },
        { titulo: "Qtde", largura: 44, alinhar: "right" },
        { titulo: "US$ unit.", largura: 62, alinhar: "right" },
        ...resultados.map((r) => ({ titulo: NOME_DO_CENARIO[r.tipo], largura: larguraDoCenario, alinhar: "right" })),
      ],
      itens.map((item, n) => [
        String(n + 1),
        item.descricao,
        String(item.quantidade),
        `US$${Number(item.precoUsd).toLocaleString("pt-BR", { minimumFractionDigits: 4, maximumFractionDigits: 4 })}`,
        ...resultados.map((r) => {
          const valor = r.itens.find((i) => i.id === item.id)?.unitario[regime];
          return valor === null || valor === undefined ? "—" : emDinheiro(valor);
        }),
      ]),
    );

    doc.end();
  });
}
