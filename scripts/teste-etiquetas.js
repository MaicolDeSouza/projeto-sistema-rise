import "dotenv/config";

/**
 * Testes das etiquetas de estoque (spec 2026-12-02-etiquetas-de-estoque-design.md): o codigo do saquinho, o desenho, a
 * linguagem da impressora, lotes, saquinhos, a fila de impressao e o link do QR. SEM rede.
 *
 *   npm run teste:etiquetas
 *
 * Os blocos com banco so escrevem produtos ZZ-ETQ-* (e os lotes, saquinhos e trabalhos deles), apagados no comeco e no fim.
 */

const { register } = await import("node:module");
const { pathToFileURL } = await import("node:url");
register(new URL("./resolver-alias.js", import.meta.url), pathToFileURL("./"));

let falhas = 0;
function conferir(nome, obtido, esperado) {
  const ok = JSON.stringify(obtido) === JSON.stringify(esperado);
  if (!ok) falhas++;
  console.log(
    `${ok ? "ok   " : "FALHA"} ${nome}${ok ? "" : ` -> obtido ${JSON.stringify(obtido)}, esperado ${JSON.stringify(esperado)}`}`,
  );
}

// ---------------------------------------------------------------------------
// Codigo do saquinho (puro)
// ---------------------------------------------------------------------------
{
  const {
    codigoDoSaquinho,
    modulosCode128,
    codigoDeBarras,
    lerCodigoBipado,
    linhaDoCodigoVendido,
    linhaDoLote,
    linkDoQr,
    LIMITE_DE_MODULOS,
  } = await import("../src/lib/etiquetas/codigo.js");

  conferir("codigo normal", codigoDoSaquinho({ codigoVendido: "100101_5", lote: 3, numero: 1 }), "100101_5-3-1");
  conferir("limite de modulos", LIMITE_DE_MODULOS, 176);
  conferir("12 simbolos cabem", modulosCode128("100101_5-3-1") <= 176, true);
  conferir("13 simbolos nao cabem", modulosCode128("100101_10-12-103") > 176, true);
  conferir("cabe", codigoDeBarras({ sku: "100101", unidades: 5, lote: 3, numero: 1, sequencial: 7 }), { texto: "100101_5-3-1", forma: "normal" });
  conferir("um so sem kit", codigoDeBarras({ sku: "100101", unidades: 1, lote: 3, numero: 3, sequencial: 7 }).texto, "100101-3-3");
  conferir(
    "compacta",
    codigoDeBarras({ sku: "100101", unidades: 10, lote: 12, numero: 103, sequencial: 7 }),
    { texto: "1001010100120103", forma: "compacta" },
  );
  conferir(
    "interno",
    codigoDeBarras({ sku: "ZZ-ETQ-LONGO-A", unidades: 10, lote: 12, numero: 103, sequencial: 7 }),
    { texto: "S7", forma: "interno" },
  );
  conferir("compacta passa de 999", codigoDeBarras({ sku: "100101", unidades: 1000, lote: 12, numero: 103, sequencial: 9 }).forma, "interno");

  conferir("ler normal", lerCodigoBipado("100101_5-3-1"), { forma: "normal", codigoVendido: "100101_5", lote: 3, numero: 1 });
  conferir("ler sem kit", lerCodigoBipado("100101-3-3"), { forma: "normal", codigoVendido: "100101", lote: 3, numero: 3 });
  conferir(
    "ler sku com hifen",
    lerCodigoBipado("PL-2303_10-2-14"),
    { forma: "normal", codigoVendido: "PL-2303_10", lote: 2, numero: 14 },
  );
  conferir(
    "ler compacta",
    lerCodigoBipado("1001010100120103"),
    { forma: "compacta", sku: "100101", unidades: 10, lote: 12, numero: 103 },
  );
  conferir("ler interno", lerCodigoBipado("S7"), { forma: "interno", sequencial: 7 });
  conferir("ler com espacos", lerCodigoBipado("  100101_5-3-1\r\n"), { forma: "normal", codigoVendido: "100101_5", lote: 3, numero: 1 });
  conferir("ler lixo", lerCodigoBipado("abc"), null);
  conferir("ler vazio", lerCodigoBipado(""), null);
  conferir("ler lote zero", lerCodigoBipado("100101-0-1"), null);

  conferir("linha un", linhaDoCodigoVendido({ sku: "100101", unidades: 5, unidadeDoProduto: "UN" }), "100101_5 = 5un");
  conferir("linha 1", linhaDoCodigoVendido({ sku: "100101", unidades: 1, unidadeDoProduto: null }), "100101 = 1un");
  conferir("linha metro", linhaDoCodigoVendido({ sku: "930303", unidades: 5, unidadeDoProduto: "M" }), "930303_5 = 5m");
  conferir("lote", linhaDoLote({ lote: 3, numero: 1 }), "Lote 3 - 1");
  conferir("qr", linkDoQr("100101", "https://rise.4hobby.com.br/"), "https://rise.4hobby.com.br/q/100101");
  conferir("qr sem barra", linkDoQr("100101", "https://rise.4hobby.com.br"), "https://rise.4hobby.com.br/q/100101");
}

// ---------------------------------------------------------------------------
// Desenho da etiqueta (puro, grava a amostra em dados/diag/ para conferir a olho)
// ---------------------------------------------------------------------------
{
  const { desenharLinha, pngDaLinha, pdfDasEtiquetas, quebrarNome, carregarFontes, larguraDoNome, MEDIDAS_PADRAO } = await import(
    "../src/lib/etiquetas/desenho.js"
  );
  const { codigoDeBarras, linkDoQr } = await import("../src/lib/etiquetas/codigo.js");
  const { mkdir, writeFile } = await import("node:fs/promises");

  const etq = (nome, extra = {}) => {
    const dados = { sku: "100101", unidades: 5, unidadeDoProduto: "UN", localizacao: "M2", lote: 3, numero: 1, ...extra };
    return {
      nome,
      ...dados,
      codigoDeBarras: codigoDeBarras({ ...dados, sequencial: 1 }).texto,
      linkQr: linkDoQr(dados.sku, "https://rise.4hobby.com.br"),
    };
  };
  const opcoes = { larguraPontos: larguraDoNome(MEDIDAS_PADRAO), fonte: (await carregarFontes()).regular };

  const linha = await desenharLinha([etq("Módulo Relé 1 Canal 5V 10A com Optoacoplador para Arduino R3"), etq("Sensor de gás MQ-2")]);
  conferir("tamanho da linha", [linha.largura, linha.altura], [840, 240]);
  conferir("bits", linha.bits.length, (840 / 8) * 240);
  conferir("tem preto", linha.bits.some((byte) => byte !== 0), true);

  const sozinha = await desenharLinha([etq("Sensor de gás MQ-2")]);
  const bytesPorLinha = sozinha.largura / 8;
  let direitaEmBranco = true;
  for (let y = 0; y < sozinha.altura; y++) {
    for (let x = 53; x < bytesPorLinha; x++) if (sozinha.bits[y * bytesPorLinha + x] !== 0) direitaEmBranco = false;
  }
  conferir("coluna vazia em branco", direitaEmBranco, true);

  const sessenta = quebrarNome("Conector JST-XH 2 Vias Fêmea com Cabo 20cm 22AWG Kit 10 Pçs", opcoes);
  conferir("60 caracteres em 3 linhas", sessenta.linhas.length <= 3, true);
  conferir("60 caracteres sem corte", sessenta.linhas.every((l) => !l.endsWith("…")), true);
  conferir(
    "palavra longa",
    quebrarNome("ESP32-S3-WROOM-1-N16R8 Módulo WiFi Bluetooth Dual Core 240MHz", opcoes).linhas.every((l) => !l.endsWith("…")),
    true,
  );
  conferir("nome curto no tamanho cheio", quebrarNome("Sensor de gás MQ-2", opcoes), { linhas: ["Sensor de gás MQ-2"], tamanho: 20 });
  const longo = quebrarNome("x".repeat(120), opcoes);
  conferir("piso", longo.tamanho, 16);
  conferir("corta com reticencias", [longo.linhas.length, longo.linhas[2].endsWith("…")], [3, true]);
  conferir("nome vazio", quebrarNome("", opcoes).linhas, []);

  conferir("pdf", (await pdfDasEtiquetas([etq("A"), etq("B"), etq("C")])).subarray(0, 4).toString(), "%PDF");

  // As 4 etiquetas do ultimo desenho aprovado, em duas linhas do rolo, para conferir arranjo, tamanhos e acentos.
  const amostra = [
    [
      etq("Módulo Relé 1 Canal 5V 10A com Optoacoplador para Arduino R3"),
      etq("Sensor de Gás e Fumaça MQ-2", { sku: "100102", unidades: 1, localizacao: "A14", lote: 1, numero: 7 }),
    ],
    [
      etq("Conector JST-XH 2 Vias Fêmea com Cabo 20cm 22AWG Kit 10 Pçs", { sku: "900315", unidades: 10, localizacao: "G3", lote: 1, numero: 12 }),
      etq("Cabo Flat 10 Vias 28AWG Cinza", { sku: "930303", unidades: 5, unidadeDoProduto: "M", localizacao: null, lote: 2, numero: 3 }),
    ],
  ];
  const sharp = (await import("sharp")).default;
  const pngs = await Promise.all(amostra.map((par) => pngDaLinha(par)));
  const juntas = await sharp({ create: { width: 840, height: 240 * 2 + 16, channels: 3, background: "#c8c8c8" } })
    .composite(pngs.map((input, i) => ({ input, top: i * (240 + 16), left: 0 })))
    .png()
    .toBuffer();
  await mkdir("dados/diag", { recursive: true });
  await writeFile("dados/diag/etiquetas-amostra.png", juntas);
  console.log("      amostra em dados/diag/etiquetas-amostra.png");
}

// ---------------------------------------------------------------------------
// Linguagem da impressora (puro)
// ---------------------------------------------------------------------------
{
  const { bytesTspl, bytesZpl, bytesDaLinguagem } = await import("../src/lib/etiquetas/linguagem.js");
  const { MEDIDAS_PADRAO } = await import("../src/lib/etiquetas/desenho.js");
  const bits = Buffer.alloc((840 / 8) * 240);
  bits[0] = 0x80; // um ponto preto no canto
  const linha = { largura: 840, altura: 240, bits };

  const tspl = bytesTspl([linha], MEDIDAS_PADRAO);
  const textoTspl = tspl.toString("latin1");
  conferir("tspl size", textoTspl.startsWith("SIZE 105 mm,30 mm\r\n"), true);
  const inicioDoBitmap = textoTspl.indexOf("BITMAP 0,0,105,240,0,") + "BITMAP 0,0,105,240,0,".length;
  conferir("tspl bitmap", inicioDoBitmap > 20, true);
  conferir("tspl 0 = preto", tspl[inicioDoBitmap], 0x7f);
  conferir("tspl resto branco", tspl[inicioDoBitmap + 1], 0xff);
  conferir("tspl imprime", textoTspl.includes("PRINT 1,1\r\n"), true);
  conferir("tspl duas linhas", (bytesTspl([linha, linha], MEDIDAS_PADRAO).toString("latin1").match(/PRINT 1,1/g) || []).length, 2);

  const zpl = bytesZpl([linha], MEDIDAS_PADRAO).toString("latin1");
  conferir("zpl cabecalho", zpl.startsWith("^XA^PW840^LL240^FO0,0^GFA,25200,25200,105,"), true);
  conferir("zpl primeiro byte", zpl.slice("^XA^PW840^LL240^FO0,0^GFA,25200,25200,105,".length).slice(0, 2), "80");
  conferir("zpl fim", zpl.endsWith("^FS^XZ"), true);

  conferir("pela linguagem", bytesDaLinguagem("ZPL", [linha], MEDIDAS_PADRAO).toString("latin1"), zpl);
  let recusou = false;
  try {
    bytesDaLinguagem("EPL", [linha], MEDIDAS_PADRAO);
  } catch {
    recusou = true;
  }
  conferir("linguagem desconhecida", recusou, true);
}

// (proximos blocos)

console.log(falhas ? `\n${falhas} falha(s).` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
