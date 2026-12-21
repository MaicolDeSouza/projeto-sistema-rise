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

  // Modo de impressao (ribbon ou termica direta), contraste e velocidade (03/12/2026, pedido do dono ao trocar para ribbon).
  // Sem ajuste nenhum, os bytes ficam como antes: a impressora usa o que estiver gravado nela.
  conferir("tspl sem ajustes nao manda modo", /SET RIBBON|DENSITY|SPEED/.test(textoTspl), false);
  const tsplRibbon = bytesTspl([linha], MEDIDAS_PADRAO, { modo: "RIBBON", contraste: 10, velocidade: 3 }).toString("latin1");
  conferir("tspl ribbon", tsplRibbon.includes("SET RIBBON ON\r\n"), true);
  conferir("tspl contraste", tsplRibbon.includes("DENSITY 10\r\n"), true);
  conferir("tspl velocidade", tsplRibbon.includes("SPEED 3\r\n"), true);
  conferir("tspl ajustes antes do CLS", tsplRibbon.indexOf("SPEED 3") < tsplRibbon.indexOf("CLS"), true);
  const tsplDireta = bytesTspl([linha], MEDIDAS_PADRAO, { modo: "DIRETA", contraste: null, velocidade: null }).toString("latin1");
  conferir("tspl termica direta", tsplDireta.includes("SET RIBBON OFF\r\n"), true);
  conferir("tspl sem contraste nem velocidade", /DENSITY|SPEED/.test(tsplDireta), false);

  const zplRibbon = bytesZpl([linha, linha], MEDIDAS_PADRAO, { modo: "RIBBON", contraste: 20, velocidade: 4 }).toString("latin1");
  conferir("zpl contraste uma vez no inicio", zplRibbon.startsWith("~SD20^XA^MTT^PR4^PW840"), true);
  conferir("zpl ribbon em cada etiqueta", (zplRibbon.match(/\^XA\^MTT\^PR4/g) || []).length, 2);
  conferir("zpl contraste com dois digitos", bytesZpl([linha], MEDIDAS_PADRAO, { modo: "DIRETA", contraste: 5, velocidade: null }).toString("latin1").startsWith("~SD05^XA^MTD^PW840"), true);
  conferir("pela linguagem com ajustes", bytesDaLinguagem("TSPL", [linha], MEDIDAS_PADRAO, { modo: "RIBBON", contraste: 10, velocidade: 3 }).toString("latin1"), tsplRibbon);
}

// ---------------------------------------------------------------------------
// Etiqueta 10x15 do Mercado Livre (pura): o PDF vira imagem de 800x1200 pontos e bytes da impressora
// ---------------------------------------------------------------------------
const { default: PDFDocument10x15 } = await import("pdfkit");

/** Um PDF de teste: uma pagina por tamanho (em pontos), com um quadrado preto de 20 mm e um texto, ou nada. */
function pdfDe(paginas, { emBranco = false } = {}) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument10x15({ autoFirstPage: false, margin: 0 });
    const partes = [];
    doc.on("data", (parte) => partes.push(parte));
    doc.on("end", () => resolve(Buffer.concat(partes)));
    doc.on("error", reject);
    for (const tamanho of paginas) {
      doc.addPage({ size: tamanho, margin: 0 });
      if (emBranco) continue;
      doc.rect(20, 20, 56.7, 56.7).fill("#000000");
      doc.fontSize(10).text("ZZ-ETQ pagina de teste", 20, 90, { lineBreak: false });
    }
    doc.end();
  });
}

/** Quantos pontos pretos (bits ligados) a imagem tem. */
function pretos(bits) {
  let soma = 0;
  for (const byte of bits) for (let b = byte; b; b >>= 1) soma += b & 1;
  return soma;
}

{
  const { linhaDaImagem, linhasDoPdf, bytesDaEtiqueta10x15, pdfDeTeste10x15, PONTOS_10X15, CORTE_DE_PRETO, MAXIMO_DE_PAGINAS, MEDIDAS_10X15 } =
    await import("../src/lib/etiquetas/etiqueta10x15.js");
  const DEZ_POR_QUINZE = [283.46, 425.2];

  conferir("10x15: constantes", [PONTOS_10X15, CORTE_DE_PRETO, MAXIMO_DE_PAGINAS], [{ largura: 800, altura: 1200 }, 228, 4]);
  conferir("10x15: medidas", MEDIDAS_10X15, { larguraMm: 100, alturaMm: 150, colunas: 1, margemLateralMm: 0, espacoEntreColunasMm: 0, vaoMm: 3 });
  conferir("10x15: corte 228", [...linhaDaImagem(Buffer.from([0, 200, 227, 228, 255, 255, 255, 255]), 8, 1).bits], [0b11100000]);
  conferir("10x15: corte informado", [...linhaDaImagem(Buffer.from([0, 200, 227, 228, 255, 255, 255, 255]), 8, 1, 100).bits], [0b10000000]);

  const teste = await pdfDeTeste10x15();
  conferir("10x15: teste e PDF", teste.subarray(0, 4).toString("latin1"), "%PDF");
  const lido = await linhasDoPdf(teste);
  conferir(
    "10x15: uma linha de 800x1200",
    [lido.ok, lido.linhas?.length, lido.linhas?.[0].largura, lido.linhas?.[0].altura, lido.linhas?.[0].bits.length],
    [true, 1, 800, 1200, 120000],
  );
  const pretosDoTeste = lido.ok ? pretos(lido.linhas[0].bits) : 0;
  conferir("10x15: tem preto e nao e tudo preto", pretosDoTeste > 20000 && pretosDoTeste < 480000, true);

  conferir(
    "10x15: A4 recusado com as medidas",
    await linhasDoPdf(await pdfDe([[595.28, 841.89]])),
    { ok: false, motivo: "FORA_DE_10X15", larguraMm: 210, alturaMm: 297 },
  );
  conferir("10x15: deitado recusado", (await linhasDoPdf(await pdfDe([[425.2, 283.46]]))).motivo, "FORA_DE_10X15");
  conferir(
    "10x15: 5 paginas recusadas",
    await linhasDoPdf(await pdfDe(Array(5).fill(DEZ_POR_QUINZE))),
    { ok: false, motivo: "PAGINAS", paginas: 5 },
  );
  conferir("10x15: 2 paginas, 2 linhas", (await linhasDoPdf(await pdfDe(Array(2).fill(DEZ_POR_QUINZE)))).linhas?.length, 2);
  conferir("10x15: 4 paginas ainda cabem", (await linhasDoPdf(await pdfDe(Array(4).fill(DEZ_POR_QUINZE)))).linhas?.length, 4);
  conferir("10x15: pagina em branco recusada", (await linhasDoPdf(await pdfDe([DEZ_POR_QUINZE], { emBranco: true }))).motivo, "EM_BRANCO");
  // O PDF real do ML (venda 364, 16/12/2026): A4 deitada com a etiqueta 9x15 no canto e a lista de produtos numa 2a A4.
  const MM = 72 / 25.4;
  // carrinho: a folha da venda de carrinho (17/12/2026), com a linha tracejada de recorte a 3 mm da etiqueta descendo ate o
  // pe da folha e a lista de produtos ao lado, na mesma A4.
  const folhaDoML = (etiquetas, { carrinho = false } = {}) =>
    new Promise((resolve, reject) => {
      const doc = new PDFDocument10x15({ autoFirstPage: false, margin: 0 });
      const partes = [];
      doc.on("data", (p) => partes.push(p));
      doc.on("end", () => resolve(Buffer.concat(partes)));
      doc.on("error", reject);
      doc.addPage({ size: [841.89, 595.28], margin: 0 });
      for (let i = 0; i < etiquetas; i++) {
        const x = (11 + i * 95) * MM;
        doc.lineWidth(1).strokeColor("#cccccc").rect(x, 10 * MM, 90 * MM, 148 * MM).stroke();
        doc.rect(x + 10 * MM, 30 * MM, 60 * MM, 30 * MM).fill("#000000");
      }
      if (carrinho) {
        doc.lineWidth(1).strokeColor("#000000").dash(3, { space: 3 }).moveTo(104 * MM, 2 * MM).lineTo(104 * MM, 208 * MM).stroke().undash();
        doc.rect(107 * MM, 10 * MM, 2 * MM, 90 * MM).fill("#000000");
        doc.rect(133 * MM, 10 * MM, 130 * MM, 8 * MM).fill("#999999");
      }
      doc.addPage({ size: [595.28, 841.89], margin: 0 });
      doc.rect(20 * MM, 30 * MM, 170 * MM, 10 * MM).fill("#999999");
      doc.fillColor("#000000").fontSize(10).text("Identificacao  Produto  SKU 170109", 22 * MM, 50 * MM, { lineBreak: false });
      doc.end();
    });
  const daFolha = await linhasDoPdf(await folhaDoML(1));
  conferir("10x15: etiqueta recortada da A4 do ML, lista de fora", [daFolha.ok, daFolha.linhas?.length], [true, 1]);
  if (daFolha.ok) {
    // Tamanho real e centrada: 90 mm = 720 pontos, entao a moldura comeca perto do ponto 40 (e nao encostada no 0).
    const linha = daFolha.linhas[0];
    const ligado = (x, y) => Boolean(linha.bits[y * (linha.largura / 8) + (x >> 3)] & (0x80 >> (x & 7)));
    let primeiro = -1;
    for (let x = 0; x < linha.largura && primeiro < 0; x++) if (ligado(x, 600)) primeiro = x;
    conferir("10x15: recorte no tamanho real e centrado", primeiro >= 36 && primeiro <= 44, true);
  }
  const doCarrinho = await linhasDoPdf(await folhaDoML(1, { carrinho: true }));
  conferir("10x15: venda de carrinho, etiqueta separada da linha de recorte", [doCarrinho.ok, doCarrinho.linhas?.length], [true, 1]);
  conferir("10x15: tres etiquetas numa A4, tres linhas", (await linhasDoPdf(await folhaDoML(3))).linhas?.length, 3);

  // "Pedido N" na lateral (21/12/2026): na margem esquerda que o recorte de 90 mm deixa, sem tocar na etiqueta.
  const comVenda = await linhasDoPdf(await folhaDoML(1), { lateral: "Pedido 375" });
  if (comVenda.ok && daFolha.ok) {
    const pontos = (linha, x0, x1) => {
      let n = 0;
      for (let y = 0; y < linha.altura; y++) for (let x = x0; x < x1; x++) if (linha.bits[y * (linha.largura / 8) + (x >> 3)] & (0x80 >> (x & 7))) n++;
      return n;
    };
    const [antes, depois] = [daFolha.linhas[0], comVenda.linhas[0]];
    conferir("10x15: lateral escrita na margem esquerda", [pontos(antes, 0, 36), pontos(depois, 0, 36) > 300], [0, true]);
    conferir("10x15: lateral nao mexe na etiqueta nem na margem direita", [pontos(depois, 40, 800), pontos(depois, 760, 800)], [pontos(antes, 40, 800), pontos(antes, 760, 800)]);
    if (process.env.ETIQUETA_PREVIA) {
      const { default: sharpPrevia } = await import("sharp");
      const cinza = Buffer.alloc(depois.largura * depois.altura, 255);
      for (let i = 0; i < cinza.length; i++) if (depois.bits[i >> 3] & (0x80 >> (i & 7))) cinza[i] = 0;
      await sharpPrevia(cinza, { raw: { width: depois.largura, height: depois.altura, channels: 1 } }).png().toFile(process.env.ETIQUETA_PREVIA);
    }
  } else conferir("10x15: lateral escrita na margem esquerda", comVenda.ok, true);
  const { comTextoNaLateral } = await import("../src/lib/etiquetas/etiqueta10x15.js");
  const cheia = Buffer.alloc(800 * 1200, 0);
  conferir("10x15: sem margem livre, sai sem o numero", (await comTextoNaLateral(cheia, 800, 1200, "Venda 1")).lado, null);
  conferir("10x15: pagina em branco segue em branco com lateral", (await linhasDoPdf(await pdfDe([DEZ_POR_QUINZE], { emBranco: true }), { lateral: "Venda 1" })).motivo, "EM_BRANCO");
  conferir("10x15: lixo recusado", await linhasDoPdf(Buffer.from("nao e pdf")), { ok: false, motivo: "ILEGIVEL" });
  conferir("10x15: vazio recusado", await linhasDoPdf(Buffer.alloc(0)), { ok: false, motivo: "ILEGIVEL" });

  if (lido.ok) {
    const tspl = bytesDaEtiqueta10x15(lido.linhas, { linguagem: "TSPL", contraste: 12, velocidade: 3 });
    const cabecalho = "SIZE 100 mm,150 mm\r\nGAP 3 mm,0 mm\r\nDENSITY 12\r\nSPEED 3\r\nDIRECTION 1\r\nCLS\r\nBITMAP 0,0,100,1200,0,";
    conferir("10x15: cabecalho TSPL", tspl.subarray(0, cabecalho.length).toString("latin1"), cabecalho);
    conferir("10x15: TSPL sem comando de ribbon", tspl.subarray(0, 200).toString("latin1").includes("RIBBON"), false);
    conferir("10x15: um BITMAP por pagina", tspl.toString("latin1").split("BITMAP 0,0,100,1200,0,").length - 1, 1);
    conferir("10x15: tamanho do TSPL", tspl.length, cabecalho.length + 120000 + "\r\nPRINT 1,1\r\n".length);
    conferir(
      "10x15: TSPL sem ajustes nao manda DENSITY nem SPEED",
      /DENSITY|SPEED/.test(bytesDaEtiqueta10x15(lido.linhas, { linguagem: "TSPL" }).subarray(0, 200).toString("latin1")),
      false,
    );
    conferir("10x15: ZPL comeca em ^XA", bytesDaEtiqueta10x15(lido.linhas, { linguagem: "ZPL" }).subarray(0, 20).toString("latin1").startsWith("^XA^PW800^LL1200"), true);
  }
}

// ---------------------------------------------------------------------------
// Banco (Postgres local). So produtos ZZ-ETQ-* e o fornecedor "ZZ Etq *", apagados no comeco e no fim.
// ---------------------------------------------------------------------------
const { prisma } = await import("../src/lib/db.js");
const ZZ = { sku: { startsWith: "ZZ-ETQ" } };

async function limparEtiquetas() {
  // As vendas de apoio da etiqueta do ML (a conferencia sai junto, em cascata) e os trabalhos de impressao delas.
  await prisma.trabalhoDeImpressao.deleteMany({ where: { OR: [{ pedidoPor: { startsWith: "zz-etq" } }, { conferenciaId: "zz-etq-apagada" }] } });
  await prisma.pedidoDeVenda.deleteMany({ where: { numero: { startsWith: "ZZ-ETQ-ML" }, nomeDoComprador: "ZZ Etq" } });
  await prisma.pedidoDeCompra.deleteMany({ where: { fornecedor: { nome: { startsWith: "ZZ Etq" } } } });
  await prisma.ordemDeProducao.deleteMany({ where: { produto: ZZ } });
  await prisma.pecaPropriaDoProduto.deleteMany({ where: { produto: ZZ } });
  await prisma.produtoFornecedor.deleteMany({ where: { produto: ZZ } });
  await prisma.anuncio.deleteMany({ where: { produto: ZZ } });
  await prisma.produto.deleteMany({ where: ZZ });
  await prisma.fornecedor.deleteMany({ where: { nome: { startsWith: "ZZ Etq" } } });
}

const criarProdutoEtq = (sku, dados = {}) =>
  prisma.produto.create({ data: { sku, tituloBase: `PRODUTO ${sku}`, conferido: true, ativo: true, estoque: 0, ...dados } });

try {
  await limparEtiquetas();

  {
    console.log("\nLotes");
    const lotes = await import("../src/lib/etiquetas/lotes.js");
    const compras = await import("../src/lib/compras/banco.js");
    const lancamento = await import("../src/lib/compras/lancamento.js");
    const ordens = await import("../src/lib/producao/banco.js");
    const { gravarPecasProprias } = await import("../src/lib/producao/pecas.js");
    const { criarBlingFalso } = await import("./lib/blingFalso.js");

    const noBling = (codigo, id) => ({ id, codigo, nome: `Produto ${codigo}`, preco: 10, situacao: "A", formato: "S", tipo: "P" });
    const skus = ["ZZ-ETQ-C1", "ZZ-ETQ-I1", "ZZ-ETQ-F1"];
    const falso = criarBlingFalso({
      produtos: skus.map((sku, i) => noBling(sku, 15000000971 + i)),
      saldos: { "ZZ-ETQ-C1": 0, "ZZ-ETQ-I1": 7, "ZZ-ETQ-F1": 0 },
      codigosLiberados: skus,
    });
    const fornecedor = await prisma.fornecedor.create({ data: { nome: "ZZ Etq Fornecedor", cnpj: null, prazoEntregaDias: 7 } });
    async function pedidoEnviado(produto, quantidade) {
      const vinculo = await prisma.produtoFornecedor.create({
        data: { produtoId: produto.id, fornecedorId: fornecedor.id, codigo: `ZZCF-${produto.sku}`, descricao: "x", precoFornecedor: 10, precoCusto: 10 },
      });
      const novo = await compras.adicionarAoPedido({ produtoId: produto.id, vinculoId: vinculo.id, quantidade });
      await compras.mudarStatus(novo.pedidoId, "ENVIADO");
      return (await prisma.itemDoPedidoDeCompra.findFirst({ where: { pedidoId: novo.pedidoId } })).id;
    }
    const lote = (id) => prisma.loteDeEstoque.findUnique({ where: { id: id ?? "" }, include: { saquinhos: { orderBy: { numero: "asc" } } } });

    // Chegadas de compra
    const novo = await criarProdutoEtq("ZZ-ETQ-C1", { blingSaldo: 0 });
    const itemNovo = await pedidoEnviado(novo, 10);
    let resultado = await lancamento.lancarEstoqueDoItem(itemNovo, 4, { cliente: falso });
    const primeiro = await lote(resultado.loteId);
    conferir(
      "primeira chegada = lote 1",
      [resultado.ok, primeiro?.numero, primeiro?.origem, primeiro?.quantidade, primeiro?.lancamentoId === resultado.lancamentoId],
      [true, 1, "COMPRA", 4, true],
    );
    resultado = await lancamento.lancarEstoqueDoItem(itemNovo, 3, { cliente: falso });
    const segundo = await lote(resultado.loteId);
    conferir("segunda chegada = lote 2", [resultado.ok, segundo?.numero, segundo?.quantidade], [true, 2, 3]);

    // Desfazer o lancamento com 2 saquinhos impressos (Foco da revisao 5)
    await prisma.saquinho.createMany({
      data: [1, 2].map((numero) => ({ loteId: segundo.id, numero, unidades: 1, codigo: `ZZ-ETQ-C1-2-${numero}`, impressoEm: new Date() })),
    });
    resultado = await lancamento.desfazerUltimoLancamento(itemNovo, { cliente: falso });
    const desfeito = await lote(segundo.id);
    conferir("desfazer marca o lote", [resultado.ok, Boolean(desfeito.desfeitoEm)], [true, true]);
    conferir("desfazer cancela os saquinhos", desfeito.saquinhos.map((s) => Boolean(s.canceladoEm)), [true, true]);
    conferir("o lote 1 fica", (await lote(primeiro.id)).desfeitoEm, null);
    resultado = await lancamento.lancarEstoqueDoItem(itemNovo, 2, { cliente: falso });
    const terceiro = await lote(resultado.loteId);
    conferir("depois do desfeito vem o 3", terceiro?.numero, 3);
    await prisma.saquinho.create({ data: { loteId: terceiro.id, numero: 1, unidades: 2, codigo: "ZZ-ETQ-C1-3-1" } });

    // Lote 1 do estoque antigo
    const antigo = await criarProdutoEtq("ZZ-ETQ-I1", { estoque: 7, blingSaldo: 7 });
    await criarProdutoEtq("ZZ-ETQ-I0", { estoque: 0 });
    await criarProdutoEtq("ZZ-ETQ-IS", { estoque: 5, servico: true });
    await criarProdutoEtq("ZZ-ETQ-IK", { estoque: 5, tipo: "COMPOSICAO" });
    const contarIniciais = () => prisma.loteDeEstoque.count({ where: { produto: { sku: { startsWith: "ZZ-ETQ-I" } } } });
    const simulado = await lotes.criarLotesIniciais({ confirmar: false, skuComeca: "ZZ-ETQ-I" });
    conferir("simular lista e nao grava", [simulado.produtos.map((p) => [p.sku, p.quantidade]), await contarIniciais()], [[["ZZ-ETQ-I1", 7]], 0]);
    const feito = await lotes.criarLotesIniciais({ confirmar: true, skuComeca: "ZZ-ETQ-I" });
    const inicial = await prisma.loteDeEstoque.findFirst({ where: { produtoId: antigo.id } });
    conferir("confirmo cria o lote 1 INICIAL", [feito.criados, inicial?.numero, inicial?.origem, inicial?.quantidade], [1, 1, "INICIAL", 7]);
    conferir("rodar de novo nao cria nada", [(await lotes.criarLotesIniciais({ confirmar: true, skuComeca: "ZZ-ETQ-I" })).criados, await contarIniciais()], [0, 1]);
    resultado = await lancamento.lancarEstoqueDoItem(await pedidoEnviado(antigo, 5), 5, { cliente: falso });
    conferir("chegada depois do inicial = lote 2", (await lote(resultado.loteId))?.numero, 2);

    // Ordem de producao concluida
    const final = await criarProdutoEtq("ZZ-ETQ-F1", { blingSaldo: 0 });
    await prisma.$transaction((tx) =>
      gravarPecasProprias(tx, final.id, {
        pecasProprias: true,
        pecas: [{ componenteId: null, descricao: "cola", custoManual: 1, quantidade: 1, ordem: 0 }],
      }),
    );
    const ordem = await ordens.criarOrdem(final.id, { quantidade: 4 });
    await ordens.darBaixa(ordem.id, { cliente: falso });
    resultado = await ordens.concluir(ordem.id, 3, { cliente: falso });
    const produzido = await prisma.loteDeEstoque.findFirst({ where: { ordemDeProducaoId: ordem.id } });
    conferir("ordem concluida = lote PRODUCAO", [resultado.ok, produzido?.origem, produzido?.quantidade, produzido?.numero], [true, "PRODUCAO", 3, 1]);

    // Lote manual
    const estoqueAntes = (await prisma.produto.findUnique({ where: { id: antigo.id } })).estoque;
    conferir("manual com 0 recusa", (await lotes.criarLoteManual(antigo.id, { quantidade: 0 })).ok, false);
    conferir("manual com 1,5 recusa", (await lotes.criarLoteManual(antigo.id, { quantidade: "1,5" })).ok, false);
    const manual = await lotes.criarLoteManual(antigo.id, { quantidade: "5", observacao: "achado na prateleira", criadoPor: "zz" });
    conferir("manual", [manual.ok, manual.lote?.numero, manual.lote?.origem], [true, 3, "MANUAL"]);
    conferir("manual nao mexe no estoque", (await prisma.produto.findUnique({ where: { id: antigo.id } })).estoque, estoqueAntes);

    // Lista do produto
    const doAntigo = await lotes.lotesDoProduto(antigo.id);
    conferir("lista do mais recente", doAntigo.map((l) => [l.numero, l.origem]), [[3, "MANUAL"], [2, "COMPRA"], [1, "INICIAL"]]);
    conferir("numero do pedido no lote da compra", /^PC-\d{4,}$/.test(doAntigo[1].numeroDoPedido ?? ""), true);
    const doNovo = await lotes.lotesDoProduto(novo.id);
    conferir("com etiqueta sem os cancelados", doNovo.map((l) => [l.numero, l.comEtiqueta, Boolean(l.desfeitoEm)]), [[3, 2, false], [2, 0, true], [1, 0, false]]);
    conferir("numero da ordem no lote da producao", /^OP-\d{4,}$/.test((await lotes.lotesDoProduto(final.id))[0]?.numeroDaOrdem ?? ""), true);
  }

  {
    console.log("\nSaquinhos");
    const sq = await import("../src/lib/etiquetas/saquinhos.js");
    const { criarLoteManual } = await import("../src/lib/etiquetas/lotes.js");
    const { codigoDeBarras } = await import("../src/lib/etiquetas/codigo.js");

    conferir("linha com 0 recusa", sq.validarLinhas([{ unidades: 0, quantos: 1 }]).ok, false);
    conferir("lista vazia recusa", sq.validarLinhas([]).ok, false);
    conferir("mais de 500 recusa", sq.validarLinhas([{ unidades: 1, quantos: 300 }, { unidades: 2, quantos: 201 }]).ok, false);
    conferir(
      "junta tamanhos repetidos",
      sq.validarLinhas([{ unidades: "5", quantos: "2" }, { unidades: 5, quantos: 3 }, { unidades: 10, quantos: 1 }]),
      { ok: true, linhas: [{ unidades: 5, quantos: 5, insumoId: null }, { unidades: 10, quantos: 1, insumoId: null }] },
    );
    conferir(
      "mesmo tamanho em saquinhos zip diferentes fica em linhas separadas",
      sq.validarLinhas([{ unidades: 5, quantos: 2, insumoId: "n2" }, { unidades: 5, quantos: 3, insumoId: "n4" }, { unidades: 5, quantos: 1, insumoId: "n2" }]).linhas,
      [{ unidades: 5, quantos: 3, insumoId: "n2" }, { unidades: 5, quantos: 3, insumoId: "n4" }],
    );

    const produto = await criarProdutoEtq("ZZ-ETQ-1", { estoque: 300, localizacao: "M2", unidade: "UN" });
    const { lote } = await criarLoteManual(produto.id, { quantidade: 200 });
    const criados = await sq.criarSaquinhos(lote.id, [{ unidades: 5, quantos: 20 }, { unidades: 10, quantos: 10 }], { criadoPor: "zz" });
    conferir(
      "30 saquinhos numerados na ordem das linhas",
      [criados.ok, criados.saquinhos?.map((s) => `${s.numero}:${s.unidades}`).join(",")],
      [true, [...Array.from({ length: 20 }, (_, i) => `${i + 1}:5`), ...Array.from({ length: 10 }, (_, i) => `${i + 21}:10`)].join(",")],
    );
    conferir("codigos", [criados.saquinhos[0].codigo, criados.saquinhos[29].codigo], ["ZZ-ETQ-1_5-1-1", "ZZ-ETQ-1_10-1-30"]);
    const ultimo = criados.saquinhos[29];
    conferir(
      "codigo de barras gravado",
      ultimo.codigoDeBarras,
      codigoDeBarras({ sku: "ZZ-ETQ-1", unidades: 10, lote: 1, numero: 30, sequencial: ultimo.sequencial }).texto,
    );

    // Dois "Imprimir" ao mesmo tempo no mesmo lote (Foco da revisao 1)
    const { lote: outro } = await criarLoteManual(produto.id, { quantidade: 50 });
    const [a, b] = await Promise.all([
      sq.criarSaquinhos(outro.id, [{ unidades: 1, quantos: 5 }]),
      sq.criarSaquinhos(outro.id, [{ unidades: 1, quantos: 5 }]),
    ]);
    const numeros = [...(a.saquinhos ?? []), ...(b.saquinhos ?? [])].map((s) => s.numero).sort((x, y) => x - y);
    conferir("dois ao mesmo tempo", [a.ok, b.ok, numeros.join(",")], [true, true, "1,2,3,4,5,6,7,8,9,10"]);

    conferir("cancelar", (await sq.cancelarSaquinhos([criados.saquinhos[2].id])).cancelados, 1);
    const depois = await sq.criarSaquinhos(lote.id, [{ unidades: 5, quantos: 1 }]);
    conferir("depois do cancelado continua do maior", depois.saquinhos?.[0]?.numero, 31);
    conferir("lista do lote", (await sq.saquinhosDoLote(lote.id)).map((s) => s.numero).slice(0, 3), [1, 2, 3]);

    await sq.marcarReimpressao([criados.saquinhos[0].id]);
    await sq.marcarReimpressao([criados.saquinhos[0].id]);
    conferir("reimpressoes", (await prisma.saquinho.findUnique({ where: { id: criados.saquinhos[0].id } })).reimpressoes, 2);

    await prisma.loteDeEstoque.update({ where: { id: outro.id }, data: { desfeitoEm: new Date() } });
    conferir("lote desfeito recusa", (await sq.criarSaquinhos(outro.id, [{ unidades: 1, quantos: 1 }])).ok, false);

    conferir("tamanhos sem anuncio", await sq.tamanhosSugeridos(produto.id), [1]);
    const anuncio = (dados, idExterno) =>
      prisma.anuncio.create({ data: { produtoId: produto.id, canal: "MERCADO_LIVRE", status: "PUBLICADO", situacaoCanal: "ATIVA", idExterno, dados } });
    await anuncio({ preco: 50, composicao: { itens: [{ produtoId: produto.id, quantidade: 10 }] } }, "MLB9900000001");
    await anuncio({ preco: 30, composicao: { itens: [{ produtoId: produto.id, quantidade: 5 }] } }, "MLB9900000002");
    await anuncio({ preco: 8 }, "MLB9900000003");
    conferir("tamanhos pelos kits do ML", await sq.tamanhosSugeridos(produto.id), [1, 5, 10]);

    const desenho = await sq.dadosParaDesenho([criados.saquinhos[21].id, criados.saquinhos[0].id]);
    conferir(
      "dados para o desenho na ordem dos numeros",
      desenho.map((d) => [d.numero, d.sku, d.unidades, d.unidadeDoProduto, d.localizacao, d.lote, d.nome, d.codigoDeBarras]),
      [
        [1, "ZZ-ETQ-1", 5, "UN", "M2", 1, "PRODUTO ZZ-ETQ-1", criados.saquinhos[0].codigoDeBarras],
        [22, "ZZ-ETQ-1", 10, "UN", "M2", 1, "PRODUTO ZZ-ETQ-1", criados.saquinhos[21].codigoDeBarras],
      ],
    );
    conferir("link do qr so com o produto", desenho[0].linkQr.endsWith("/q/ZZ-ETQ-1"), true);
  }

  {
    console.log("\nFila de impressão");
    const fila = await import("../src/lib/etiquetas/fila.js");
    const chave = await import("../src/lib/etiquetas/chave.js");
    const config = await import("../src/lib/etiquetas/config.js");
    const sq = await import("../src/lib/etiquetas/saquinhos.js");
    const { criarLoteManual } = await import("../src/lib/etiquetas/lotes.js");
    const rotaSinal = await import("../src/app/api/impressao/sinal/route.js");
    const rotaProximo = await import("../src/app/api/impressao/proximo/route.js");
    const rotaResultado = await import("../src/app/api/impressao/resultado/route.js");
    const { readFileSync } = await import("node:fs");

    // A configuracao do dono volta como estava no fim; os trabalhos de teste saem.
    const original = await prisma.configDeEtiquetas.findUnique({ where: { id: "etiquetas" } });
    // A impressao que da certo desconta a etiqueta 50x30 e o ribbon cadastrados como insumo: os de verdade ficam inativos
    // durante o bloco, para o teste nao mexer no estoque deles (a baixa em si e testada no teste:insumos).
    const insumosPausados = (
      await prisma.produto.findMany({ where: { insumo: true, ativo: true, insumoTipo: { in: ["ETIQUETA_DE_ESTOQUE", "RIBBON"] } }, select: { id: true } })
    ).map((produto) => produto.id);
    try {
      if (insumosPausados.length) await prisma.produto.updateMany({ where: { id: { in: insumosPausados } }, data: { ativo: false } });
      const lida = await config.lerConfigDeEtiquetas();
      conferir("config padrao", [lida.larguraMm, lida.alturaMm, lida.colunas, lida.linguagem, lida.destinoQr], [50, 30, 2, "TSPL", "loja"]);
      conferir("config recusa medida absurda", (await config.salvarConfigDeEtiquetas({ ...lida, larguraMm: 5 })).ok, false);
      conferir("config recusa 4 colunas", (await config.salvarConfigDeEtiquetas({ ...lida, colunas: 4 })).ok, false);
      conferir("config grava", (await config.salvarConfigDeEtiquetas({ ...lida, alturaMm: "30,5" })).ok, true);
      conferir("config com virgula", (await config.lerConfigDeEtiquetas()).alturaMm, 30.5);
      conferir("config modo padrao ribbon", [lida.modoDeImpressao, lida.contraste, lida.velocidade], ["RIBBON", null, null]);
      conferir("config recusa modo estranho", (await config.salvarConfigDeEtiquetas({ ...lida, modoDeImpressao: "LASER" })).ok, false);
      conferir("config recusa contraste 16 no TSPL", (await config.salvarConfigDeEtiquetas({ ...lida, linguagem: "TSPL", contraste: "16" })).ok, false);
      conferir("config recusa velocidade 7", (await config.salvarConfigDeEtiquetas({ ...lida, velocidade: "7" })).ok, false);
      conferir("config contraste 20 no ZPL", (await config.salvarConfigDeEtiquetas({ ...lida, linguagem: "ZPL", modoDeImpressao: "DIRETA", contraste: "20", velocidade: "4" })).ok, true);
      conferir(
        "config ajustes da impressao",
        config.impressaoDaConfig(await config.lerConfigDeEtiquetas()),
        { modo: "DIRETA", contraste: 20, velocidade: 4 },
      );
      conferir("config contraste vazio = da impressora", (await config.salvarConfigDeEtiquetas({ ...lida, contraste: "", velocidade: "" })).ok, true);
      conferir("config vazio vira nulo", [(await config.lerConfigDeEtiquetas()).contraste, (await config.lerConfigDeEtiquetas()).velocidade], [null, null]);
      await config.salvarConfigDeEtiquetas({ ...lida });

      const { chave: segredo } = await chave.gerarChaveDaImpressora();
      conferir("chave nova", segredo.startsWith("rise_imp_"), true);
      conferir("so o hash no banco", (await prisma.configDeEtiquetas.findUnique({ where: { id: "etiquetas" } })).chaveHash !== segredo, true);
      const pedir = (rota, metodo, corpo, k = segredo) =>
        new Request(`https://rise.local/api/impressao/${rota}`, {
          method: metodo,
          headers: { ...(k ? { authorization: `Bearer ${k}` } : {}), "content-type": "application/json" },
          ...(corpo ? { body: JSON.stringify(corpo) } : {}),
        });
      conferir("chave errada 401", (await rotaProximo.GET(pedir("proximo", "GET", null, "rise_imp_errada"))).status, 401);
      conferir("sem chave 401", (await rotaSinal.POST(pedir("sinal", "POST", { versao: "1" }, null))).status, 401);

      const produto = await criarProdutoEtq("ZZ-ETQ-2", { estoque: 10, localizacao: "B1" });
      const { lote } = await criarLoteManual(produto.id, { quantidade: 10 });
      const { saquinhos } = await sq.criarSaquinhos(lote.id, [{ unidades: 2, quantos: 3 }]);
      const ids = saquinhos.map((s) => s.id);
      const enfileirado = await fila.enfileirarSaquinhos(ids, { pedidoPor: "zz-etq" });
      conferir("enfileirar", [enfileirado.ok, (await fila.estadoDoTrabalho(enfileirado.trabalhoId)).situacao], [true, "PENDENTE"]);
      conferir("pendente conta", (await fila.estadoDaImpressora(new Date())).pendentes >= 1, true);

      let resposta = await rotaProximo.GET(pedir("proximo", "GET"));
      const corpo = await resposta.json();
      conferir(
        "proximo devolve os bytes",
        [resposta.status, corpo.id, Buffer.from(corpo.bytes ?? "", "base64").toString("latin1").startsWith("SIZE 105 mm,30 mm")],
        [200, enfileirado.trabalhoId, true],
      );
      conferir("duas linhas para 3 etiquetas", (Buffer.from(corpo.bytes, "base64").toString("latin1").match(/PRINT 1,1/g) || []).length, 2);
      conferir("fica imprimindo", (await fila.estadoDoTrabalho(enfileirado.trabalhoId)).situacao, "IMPRIMINDO");
      conferir("segundo proximo vazio", (await rotaProximo.GET(pedir("proximo", "GET"))).status, 204);

      resposta = await rotaResultado.POST(pedir("resultado", "POST", { id: enfileirado.trabalhoId, ok: true }));
      const trabalho = await prisma.trabalhoDeImpressao.findUnique({ where: { id: enfileirado.trabalhoId } });
      conferir("resultado ok", [resposta.status, trabalho.situacao, trabalho.bytes], [200, "IMPRESSO", null]);
      conferir("saquinhos impressos", (await prisma.saquinho.findMany({ where: { id: { in: ids } } })).every((s) => s.impressoEm), true);
      conferir("resultado de trabalho que nao existe", (await rotaResultado.POST(pedir("resultado", "POST", { id: "nao-existe", ok: true }))).status, 404);

      // Pego e sem resultado: depois de 2 min vira SEM_CONFIRMACAO e nunca volta para a fila (Foco da revisao 2)
      const teste = await fila.enfileirarTeste({ pedidoPor: "zz-etq" });
      const pego = await fila.pegarProximoTrabalho(new Date());
      conferir("pega o teste", pego?.id, teste.trabalhoId);
      conferir("um minuto depois ainda imprimindo", [await fila.pegarProximoTrabalho(new Date(Date.now() + 60_000)), (await fila.estadoDoTrabalho(teste.trabalhoId)).situacao], [null, "IMPRIMINDO"]);
      conferir("tres minutos depois nada na fila", await fila.pegarProximoTrabalho(new Date(Date.now() + 3 * 60_000)), null);
      conferir("sem confirmacao", (await fila.estadoDoTrabalho(teste.trabalhoId)).situacao, "SEM_CONFIRMACAO");
      conferir("nunca volta a pendente", await fila.pegarProximoTrabalho(new Date(Date.now() + 10 * 60_000)), null);
      conferir("sem confirmacao sem bytes", (await prisma.trabalhoDeImpressao.findUnique({ where: { id: teste.trabalhoId } })).bytes, null);

      const falha = await fila.enfileirarTeste({ pedidoPor: "zz-etq" });
      await fila.pegarProximoTrabalho(new Date());
      await fila.registrarResultado(falha.trabalhoId, { ok: false, erro: "Impressora sem papel" });
      conferir("falhou", await fila.estadoDoTrabalho(falha.trabalhoId), { situacao: "FALHOU", erro: "Impressora sem papel" });

      await prisma.configDeEtiquetas.update({ where: { id: "etiquetas" }, data: { programaSinalEm: null } });
      conferir("sem sinal desconectada", (await fila.estadoDaImpressora(new Date())).conectada, false);
      resposta = await rotaSinal.POST(pedir("sinal", "POST", { versao: "1.0.0", impressoras: ["IT-200", "Microsoft Print to PDF"] }));
      conferir("sinal conecta", [resposta.status, (await fila.estadoDaImpressora(new Date())).conectada], [200, true]);
      conferir("impressoras do programa", (await config.lerConfigDeEtiquetas()).programaImpressoras, ["IT-200", "Microsoft Print to PDF"]);
      conferir("sinal velho desconecta", (await fila.estadoDaImpressora(new Date(Date.now() + 31_000))).conectada, false);

      const caddy = readFileSync(new URL("../deploy/caddy/Caddyfile", import.meta.url), "utf8");
      const bloco = /@programaDeImpressao \{([^}]*)\}/.exec(caddy)?.[1]?.trim() ?? "";
      conferir("caddy: so os tres caminhos", bloco, "path /api/impressao/sinal /api/impressao/proximo /api/impressao/resultado");
      conferir(
        "caddy: antes do ramo com login",
        caddy.indexOf("handle @programaDeImpressao") > 0 && caddy.indexOf("handle @programaDeImpressao") < caddy.indexOf("forward_auth auth:3000"),
        true,
      );
    } finally {
      if (insumosPausados.length) await prisma.produto.updateMany({ where: { id: { in: insumosPausados } }, data: { ativo: true } });
      await prisma.trabalhoDeImpressao.deleteMany({ where: { pedidoPor: "zz-etq" } });
      if (original) {
        const { id, atualizadoEm, ...resto } = original;
        void atualizadoEm;
        const { Prisma } = await import("../src/generated/prisma/client.ts");
        await prisma.configDeEtiquetas.update({ where: { id }, data: { ...resto, programaImpressoras: resto.programaImpressoras ?? Prisma.DbNull } });
      }
    }
  }

  {
    console.log("\nEtiqueta do ML na fila");
    const fila = await import("../src/lib/etiquetas/fila.js");
    const config = await import("../src/lib/etiquetas/config.js");
    const { linhasDoPdf, pdfDeTeste10x15 } = await import("../src/lib/etiquetas/etiqueta10x15.js");
    const { aoImprimir } = await import("../src/lib/insumos/gatilhos.js");
    const M = fila.MENSAGENS_DA_ETIQUETA_10X15;

    const original = await prisma.configDeEtiquetas.findUnique({ where: { id: "etiquetas" } });
    const { linhas } = await linhasDoPdf(await pdfDeTeste10x15());
    const novaConferencia = async (numero) => {
      const pedido = await prisma.pedidoDeVenda.create({
        data: {
          canal: "MERCADO_LIVRE", origem: "MERCADO_LIVRE", idExterno: numero, numero, dataDaVenda: new Date(), atualizadoNaOrigemEm: new Date(), enderecoDeEntrega: {},
          status: "EM_SEPARACAO", statusDaOrigem: "zz", pagamento: [], envio: {}, totalProdutos: 0, desconto: 0, freteCobrado: 0, total: 0, historico: [], nomeDoComprador: "ZZ Etq",
        },
      });
      return prisma.conferenciaDeVenda.create({ data: { pedidoId: pedido.id, situacao: "CONCLUIDA" } });
    };
    const trabalhosDa = (conferenciaId) => prisma.trabalhoDeImpressao.findMany({ where: { conferenciaId }, orderBy: { criadoEm: "asc" } });
    const trabalho = (id) => prisma.trabalhoDeImpressao.findUnique({ where: { id } });
    const conferencia = (id) => prisma.conferenciaDeVenda.findUnique({ where: { id }, select: { etiquetaImpressaPor: true, etiquetaImpressaEm: true } });
    // O programa do PC pegando UM trabalho escolhido (o `pegarProximoTrabalho` leva o mais antigo da fila inteira).
    const imprimindo = (id, pegoEm) => prisma.trabalhoDeImpressao.update({ where: { id }, data: { situacao: "IMPRIMINDO", pegoEm } });
    const agora = new Date();
    const depois = (minutos) => new Date(agora.getTime() + minutos * 60_000);
    const pedir = (conferenciaId, pedidoPor = "zz-etq-ana", quando = agora) =>
      fila.enfileirarEtiqueta10x15({ tipo: "ETIQUETA_ML", linhas, conferenciaId, pedidoPor }, quando);
    let consumos = 0;
    const semInsumo = (t) => aoImprimir(t, { consumir: async () => void consumos++, consumirLote: async () => void consumos++ });

    try {
      await config.lerConfigDeEtiquetas();
      await prisma.configDeEtiquetas.update({ where: { id: "etiquetas" }, data: { impressoraML: null, linguagemML: "TSPL", contrasteML: 12, velocidadeML: 3 } });
      conferir("ml: ajustes da config", config.impressaoMLDaConfig(await config.lerConfigDeEtiquetas()), { impressora: null, linguagem: "TSPL", contraste: 12, velocidade: 3 });

      const c1 = await novaConferencia("ZZ-ETQ-ML1");
      conferir("ml: sem impressora recusa", await pedir(c1.id), { ok: false, erro: M.semImpressora });
      conferir("ml: sem impressora nao cria trabalho", (await trabalhosDa(c1.id)).length, 0);
      conferir("ml: teste sem impressora recusa", await fila.enfileirarTesteML({ pedidoPor: "zz-etq-ana" }), { ok: false, erro: M.semImpressora });

      await prisma.configDeEtiquetas.update({ where: { id: "etiquetas" }, data: { impressoraML: "ZZ-ETQ ML" } });
      const primeiro = await pedir(c1.id);
      const [t1] = await trabalhosDa(c1.id);
      conferir("ml: enfileira", [primeiro.ok, primeiro.jaNaFila, primeiro.trabalhoId === t1?.id], [true, false, true]);
      conferir(
        "ml: trabalho gravado",
        [t1?.tipo, t1?.impressora, t1?.linguagem, t1?.conferenciaId === c1.id, t1?.pedidoPor, t1?.situacao, t1?.saquinhoIds.length],
        ["ETIQUETA_ML", "ZZ-ETQ ML", "TSPL", true, "zz-etq-ana", "PENDENTE", 0],
      );
      const inicio = Buffer.from(t1?.bytes ?? []).subarray(0, 80).toString("latin1");
      conferir("ml: bytes 10x15 com o contraste e a velocidade", inicio.startsWith("SIZE 100 mm,150 mm\r\nGAP 3 mm,0 mm\r\nDENSITY 12\r\nSPEED 3\r\n"), true);

      const segundo = await pedir(c1.id, "zz-etq-bia");
      conferir("ml: segundo clique devolve o mesmo", [segundo.ok, segundo.trabalhoId, segundo.jaNaFila, (await trabalhosDa(c1.id)).length], [true, primeiro.trabalhoId, true, 1]);
      const estado1 = await fila.estadoDaEtiquetaDaConferencia(c1.id, agora);
      conferir("ml: estado da conferencia", [estado1?.id, estado1?.situacao, estado1?.erro, estado1?.criadoEm instanceof Date], [primeiro.trabalhoId, "PENDENTE", null, true]);
      conferir("ml: conferencia sem trabalho nao tem estado", await fila.estadoDaEtiquetaDaConferencia("zz-etq-nenhuma", agora), null);

      await imprimindo(primeiro.trabalhoId, agora);
      conferir("ml: imprimindo ainda segura o clique", (await pedir(c1.id)).jaNaFila, true);
      conferir("ml: resultado ok", await fila.registrarResultado(primeiro.trabalhoId, { ok: true }, { aoImprimir: semInsumo }), { ok: true });
      const marcada = await conferencia(c1.id);
      conferir("ml: conferencia marcada com quem pediu", [marcada.etiquetaImpressaPor, marcada.etiquetaImpressaEm instanceof Date], ["zz-etq-ana", true]);
      conferir("ml: a etiqueta do ML nao desconta insumo", consumos, 0);
      conferir("ml: impresso sem bytes", [(await trabalho(primeiro.trabalhoId)).situacao, (await trabalho(primeiro.trabalhoId)).bytes], ["IMPRESSO", null]);

      // Reimprimir cria outro trabalho, mas quem imprimiu primeiro e quando continuam valendo.
      const deNovo = await pedir(c1.id, "zz-etq-bia");
      conferir("ml: impresso libera outro trabalho", [deNovo.ok, deNovo.jaNaFila, deNovo.trabalhoId !== primeiro.trabalhoId], [true, false, true]);
      await imprimindo(deNovo.trabalhoId, agora);
      await fila.registrarResultado(deNovo.trabalhoId, { ok: true }, { aoImprimir: semInsumo });
      const depoisDaSegunda = await conferencia(c1.id);
      conferir(
        "ml: reimprimir nao troca quem nem quando",
        [depoisDaSegunda.etiquetaImpressaPor, depoisDaSegunda.etiquetaImpressaEm?.getTime()],
        ["zz-etq-ana", marcada.etiquetaImpressaEm?.getTime()],
      );

      // Dois cliques ao mesmo tempo na mesma venda (Foco da revisao 1): um trabalho so.
      const c2 = await novaConferencia("ZZ-ETQ-ML2");
      const juntos = await Promise.all([pedir(c2.id), pedir(c2.id, "zz-etq-bia")]);
      conferir(
        "ml: dois ao mesmo tempo, um trabalho",
        [juntos.map((r) => r.ok), juntos[0].trabalhoId === juntos[1].trabalhoId, (await trabalhosDa(c2.id)).length],
        [[true, true], true, 1],
      );
      conferir(
        "ml: o banco recusa dois trabalhos vivos da mesma venda",
        await prisma.trabalhoDeImpressao
          .create({ data: { tipo: "ETIQUETA_ML", saquinhoIds: [], linguagem: "TSPL", conferenciaId: c2.id, pedidoPor: "zz-etq-direto" } })
          .then(() => "criou", (erro) => erro?.code),
        "P2002",
      );

      // A impressora recusou: a venda fica sem marca e pode imprimir de novo.
      const [t2] = await trabalhosDa(c2.id);
      await imprimindo(t2.id, agora);
      await fila.registrarResultado(t2.id, { ok: false, erro: "sem papel" });
      conferir("ml: falhou", [(await trabalho(t2.id)).situacao, (await trabalho(t2.id)).erro, (await conferencia(c2.id)).etiquetaImpressaEm], ["FALHOU", "sem papel", null]);
      const aposFalha = await pedir(c2.id);
      conferir("ml: falhou libera outro trabalho", [aposFalha.jaNaFila, aposFalha.trabalhoId !== t2.id], [false, true]);
      conferir("ml: o estado e o do trabalho mais novo", (await fila.estadoDaEtiquetaDaConferencia(c2.id, agora))?.id, aposFalha.trabalhoId);

      // Cancelar: so o que ainda esta na fila.
      conferir("ml: cancela o pendente", await fila.cancelarEtiquetaDaConferencia(c2.id), { ok: true, cancelado: true });
      const cancelado = await trabalho(aposFalha.trabalhoId);
      conferir("ml: cancelado vira falhou sem bytes", [cancelado.situacao, cancelado.erro, cancelado.bytes], ["FALHOU", M.cancelado, null]);
      conferir("ml: cancelar de novo nao acha nada", await fila.cancelarEtiquetaDaConferencia(c2.id), { ok: true, cancelado: false });
      const emCurso = await pedir(c2.id);
      await imprimindo(emCurso.trabalhoId, agora);
      conferir(
        "ml: nao cancela o que ja esta imprimindo",
        [await fila.cancelarEtiquetaDaConferencia(c2.id), (await trabalho(emCurso.trabalhoId)).situacao],
        [{ ok: true, cancelado: false }, "IMPRIMINDO"],
      );

      // O programa caiu depois de pegar: 2 min depois vira "nao sei se saiu" mesmo sem o programa voltar (a tela nao
      // fica presa em Imprimindo), a venda pode imprimir de novo, e a resposta atrasada ainda marca (Foco da revisao 4).
      conferir("ml: um minuto depois ainda imprimindo", (await fila.estadoDaEtiquetaDaConferencia(c2.id, depois(1)))?.situacao, "IMPRIMINDO");
      conferir("ml: sem resposta em 2 min vira sem confirmacao", (await fila.estadoDaEtiquetaDaConferencia(c2.id, depois(3)))?.situacao, "SEM_CONFIRMACAO");
      const aposDuvida = await pedir(c2.id, "zz-etq-bia", depois(3));
      conferir("ml: sem confirmacao libera outro trabalho", [aposDuvida.ok, aposDuvida.jaNaFila], [true, false]);
      await fila.cancelarEtiquetaDaConferencia(c2.id);
      conferir("ml: resposta atrasada", await fila.registrarResultado(emCurso.trabalhoId, { ok: true }, { aoImprimir: semInsumo }), { ok: true });
      conferir("ml: a resposta atrasada marca a conferencia", (await conferencia(c2.id)).etiquetaImpressaPor, "zz-etq-ana");

      // Ninguem pegou em 2 min: a etiqueta do ML vence (nao sai quando o programa voltar); a de estoque continua na fila.
      const c3 = await novaConferencia("ZZ-ETQ-ML3");
      const parada = await pedir(c3.id);
      const deEstoque = await fila.enfileirarTeste({ pedidoPor: "zz-etq" });
      conferir("ml: um minuto depois o programa ainda pega a do ML", (await fila.pegarProximoTrabalho(depois(1)))?.id, parada.trabalhoId);
      await prisma.trabalhoDeImpressao.update({ where: { id: parada.trabalhoId }, data: { situacao: "PENDENTE", pegoEm: null } });
      conferir("ml: tres minutos depois o programa pega so a de estoque", (await fila.pegarProximoTrabalho(depois(3)))?.id, deEstoque.trabalhoId);
      const vencida = await trabalho(parada.trabalhoId);
      conferir("ml: a parada venceu", [vencida.situacao, vencida.erro, vencida.bytes], ["FALHOU", M.venceu, null]);
      await fila.registrarResultado(deEstoque.trabalhoId, { ok: false, erro: "zz" });
      const aposVencer = await pedir(c3.id, "zz-etq-ana", depois(3));
      conferir("ml: a vencida nao segura a venda", [aposVencer.ok, aposVencer.jaNaFila], [true, false]);
      conferir("ml: vencer devolve quantas", await fila.vencerEtiquetasParadas(depois(6)), 1);
      conferir("ml: a conferencia nao foi marcada", (await conferencia(c3.id)).etiquetaImpressaEm, null);

      // Conferencia apagada depois do clique: o resultado nao quebra o programa.
      const orfa = await pedir("zz-etq-apagada");
      await imprimindo(orfa.trabalhoId, agora);
      conferir("ml: conferencia que nao existe", await fila.registrarResultado(orfa.trabalhoId, { ok: true }, { aoImprimir: semInsumo }), { ok: true });

      // O teste 10x15 de Configuracoes
      const teste = await fila.enfileirarTesteML({ pedidoPor: "zz-etq-ana" });
      const gravado = teste.ok ? await trabalho(teste.trabalhoId) : null;
      conferir(
        "ml: teste 10x15",
        [teste.ok, gravado?.tipo, gravado?.conferenciaId, gravado?.impressora, Buffer.from(gravado?.bytes ?? []).subarray(0, 18).toString("latin1")],
        [true, "TESTE_ML", null, "ZZ-ETQ ML", "SIZE 100 mm,150 mm"],
      );
      conferir("ml: dois testes ao mesmo tempo podem", (await fila.enfileirarTesteML({ pedidoPor: "zz-etq-ana" })).ok, true);
      await imprimindo(teste.trabalhoId, agora);
      await fila.registrarResultado(teste.trabalhoId, { ok: true }, { aoImprimir: semInsumo });
      conferir("ml: o teste 10x15 nao desconta insumo", consumos, 0);

      // O botao Imprimir teste 10x15 acompanha pelo estadoDoTrabalho: com o programa desligado ninguem pede o proximo,
      // e o teste tem de vencer assim mesmo (senao a tela fica em "Na fila" para sempre).
      const parado = await fila.enfileirarTesteML({ pedidoPor: "zz-etq-ana" });
      conferir("ml: teste parado, um minuto depois", (await fila.estadoDoTrabalho(parado.trabalhoId, depois(1)))?.situacao, "PENDENTE");
      conferir("ml: teste parado vence para quem acompanha", await fila.estadoDoTrabalho(parado.trabalhoId, depois(3)), { situacao: "FALHOU", erro: M.venceu });

      // Configuracoes > Etiquetas: os quatro campos do ML
      const lida = await config.lerConfigDeEtiquetas();
      conferir("ml config: grava", await config.salvarConfigDeEtiquetas({ ...lida, impressoraML: " ZZ-ETQ Outra ", linguagemML: "ZPL", contrasteML: "20", velocidadeML: "4" }), { ok: true });
      conferir("ml config: gravado", config.impressaoMLDaConfig(await config.lerConfigDeEtiquetas()), { impressora: "ZZ-ETQ Outra", linguagem: "ZPL", contraste: 20, velocidade: 4 });
      const { impressoraML, linguagemML, contrasteML, velocidadeML, ...semML } = lida;
      void [impressoraML, linguagemML, contrasteML, velocidadeML];
      conferir("ml config: salvar sem os campos do ML", await config.salvarConfigDeEtiquetas(semML), { ok: true });
      conferir("ml config: quem salva sem eles nao apaga", config.impressaoMLDaConfig(await config.lerConfigDeEtiquetas()), { impressora: "ZZ-ETQ Outra", linguagem: "ZPL", contraste: 20, velocidade: 4 });
      conferir("ml config: vazio vira nulo", await config.salvarConfigDeEtiquetas({ ...lida, impressoraML: "", linguagemML: "TSPL", contrasteML: "", velocidadeML: "" }), { ok: true });
      conferir("ml config: nulo gravado", config.impressaoMLDaConfig(await config.lerConfigDeEtiquetas()), { impressora: null, linguagem: "TSPL", contraste: null, velocidade: null });
      const erros = async (dados) => Object.keys((await config.salvarConfigDeEtiquetas({ ...lida, ...dados })).erros ?? {});
      conferir("ml config: contraste 16 no TSPL", await erros({ linguagemML: "TSPL", contrasteML: "16" }), ["contrasteML"]);
      conferir("ml config: velocidade 7", await erros({ linguagemML: "TSPL", velocidadeML: "7" }), ["velocidadeML"]);
      conferir("ml config: linguagem estranha", await erros({ linguagemML: "EPL" }), ["linguagemML"]);
      conferir(
        "ml config: a mesma impressora do estoque",
        (await config.salvarConfigDeEtiquetas({ ...lida, impressora: "ZZ-ETQ Igual", impressoraML: "zz-etq igual", linguagemML: "TSPL" })).erros,
        { impressoraML: "Escolha impressoras diferentes para o estoque e para o Mercado Livre." },
      );
      conferir("ml config: a recusa nao gravou nada", (await config.lerConfigDeEtiquetas()).impressoraML, null);
    } finally {
      await prisma.trabalhoDeImpressao.deleteMany({ where: { OR: [{ pedidoPor: { startsWith: "zz-etq" } }, { conferenciaId: "zz-etq-apagada" }] } });
      if (original) {
        const { id, atualizadoEm, ...resto } = original;
        void atualizadoEm;
        const { Prisma } = await import("../src/generated/prisma/client.ts");
        await prisma.configDeEtiquetas.update({ where: { id }, data: { ...resto, programaImpressoras: resto.programaImpressoras ?? Prisma.DbNull } });
      }
    }
  }

  {
    console.log("\nLink do QR");
    const { destinoDoQr, paginaInicialDaLoja } = await import("../src/lib/etiquetas/destinoDoQr.js");
    const rotaQr = await import("../src/app/q/[codigo]/route.js");
    const { readFileSync } = await import("node:fs");
    const loja = paginaInicialDaLoja();
    conferir("loja com endereco completo", /^https:\/\/[^/]+$/.test(loja), true);

    await criarProdutoEtq("ZZ-ETQ-QR1", { urlLojaIntegrada: "https://www.4hobby.com.br/modulo-zz-etq" });
    await criarProdutoEtq("ZZ-ETQ-QR2");
    await criarProdutoEtq("ZZ-ETQ-QR3", { urlLojaIntegrada: "/so-o-caminho" });
    conferir("produto com pagina", await destinoDoQr("ZZ-ETQ-QR1"), "https://www.4hobby.com.br/modulo-zz-etq");
    conferir("sem diferenca de maiusculas", await destinoDoQr("zz-etq-qr1"), "https://www.4hobby.com.br/modulo-zz-etq");
    conferir("produto sem pagina vai para a loja", await destinoDoQr("ZZ-ETQ-QR2"), loja);
    conferir("pagina so com o caminho ganha o dominio", await destinoDoQr("ZZ-ETQ-QR3"), `${loja}/so-o-caminho`);
    conferir("codigo que nao existe vai para a loja", await destinoDoQr("ZZ-ETQ-NADA"), loja);
    conferir("codigo invalido vai para a loja", await destinoDoQr("../x"), loja);
    conferir("codigo vazio vai para a loja", await destinoDoQr(""), loja);

    const pedirQr = (codigo) => new Request(`https://rise.4hobby.com.br/q/${codigo}`);
    let resposta = await rotaQr.GET(pedirQr("ZZ-ETQ-QR1"), { params: Promise.resolve({ codigo: "ZZ-ETQ-QR1" }) });
    conferir("rota responde 302 para a pagina", [resposta.status, resposta.headers.get("location")], [302, "https://www.4hobby.com.br/modulo-zz-etq"]);
    conferir("rota sem corpo", await resposta.text(), "");
    resposta = await rotaQr.HEAD(pedirQr("ZZ-ETQ-NADA"), { params: Promise.resolve({ codigo: "ZZ-ETQ-NADA" }) });
    conferir("HEAD tambem", [resposta.status, resposta.headers.get("location")], [302, loja]);

    const original = await prisma.configDeEtiquetas.findUnique({ where: { id: "etiquetas" }, select: { destinoQr: true, destinoFixo: true } });
    try {
      await prisma.configDeEtiquetas.update({ where: { id: "etiquetas" }, data: { destinoQr: "fixo", destinoFixo: "https://www.4hobby.com.br/promocao" } });
      conferir("destino fixo", await destinoDoQr("ZZ-ETQ-QR1"), "https://www.4hobby.com.br/promocao");
      conferir("destino fixo vale ate sem produto", await destinoDoQr("ZZ-ETQ-NADA"), "https://www.4hobby.com.br/promocao");
    } finally {
      await prisma.configDeEtiquetas.update({ where: { id: "etiquetas" }, data: original });
    }

    const caddy = readFileSync(new URL("../deploy/caddy/Caddyfile", import.meta.url), "utf8");
    // O bloco termina no "}" sozinho na linha (o `{1,64}` da regex tem chave tambem).
    const bloco = /@qrPublico \{\n([\s\S]*?)\n\t\}/.exec(caddy.replace(/\r/g, ""))?.[1]?.replace(/\s+/g, " ").trim() ?? "";
    conferir("caddy: so GET e HEAD em /q/<codigo>", bloco, "method GET HEAD path_regexp ^/q/[A-Za-z0-9_.-]{1,64}$");
    conferir(
      "caddy: qr antes do ramo com login",
      caddy.indexOf("handle @qrPublico") > 0 && caddy.indexOf("handle @qrPublico") < caddy.indexOf("forward_auth auth:3000"),
      true,
    );
  }

  {
    console.log("\nSaúde: impressora de etiquetas");
    const { avaliarImpressora } = await import("../src/lib/saude/regras.js");
    const agora = Date.parse("2026-12-03T12:00:00Z");
    const ha = (min) => new Date(agora - min * 60_000);
    conferir("nunca deu sinal = programa nao instalado", avaliarImpressora({ sinalEm: null, pendentes: 0 }, agora).estado, "info");
    conferir("texto do nao instalado", avaliarImpressora({ sinalEm: null, pendentes: 3 }, agora).detalhe, "Programa não instalado.");
    conferir("fila parada com o programa sem sinal", avaliarImpressora({ sinalEm: ha(6), pendentes: 2 }, agora).estado, "atencao");
    conferir("texto da fila parada", avaliarImpressora({ sinalEm: ha(6), pendentes: 2 }, agora).detalhe.startsWith("2 trabalhos esperando"), true);
    conferir("programa no ar", avaliarImpressora({ sinalEm: ha(0.1), pendentes: 1 }, agora).estado, "ok");
    conferir("desligado sem nada na fila e ok", avaliarImpressora({ sinalEm: ha(120), pendentes: 0 }, agora).estado, "ok");
    conferir("sem sinal ha 4 min ainda ok", avaliarImpressora({ sinalEm: ha(4), pendentes: 5 }, agora).estado, "ok");
  }

  {
    console.log("\nAcessos das etiquetas");
    const { RECURSOS } = await import("../src/lib/acessos/recursos.js");
    const porId = new Map(RECURSOS.map((recurso) => [recurso.id, recurso]));
    conferir("Estoque › Etiquetas", [porId.get("tela.estoque.etiquetas")?.rotulo, porId.get("tela.estoque.etiquetas")?.pai], ["Estoque › Etiquetas", "tela.estoque"]);
    conferir(
      "Configurações › Etiquetas",
      [porId.get("tela.configuracoes.etiquetas")?.rotulo, porId.get("tela.configuracoes.etiquetas")?.pai],
      ["Configurações › Etiquetas", "tela.configuracoes"],
    );
    const { CARTOES_DE_CONFIGURACOES } = await import("../src/lib/configuracoes/catalogo.js");
    conferir("cartao em Configuracoes", CARTOES_DE_CONFIGURACOES.find((c) => c.href === "/configuracoes/etiquetas")?.recurso, "tela.configuracoes.etiquetas");
  }

  {
    console.log("\nLista de Estoque › Etiquetas");
    const { listarProdutosParaEtiquetas } = await import("../src/lib/etiquetas/lista.js");
    const lotes = await import("../src/lib/etiquetas/lotes.js");
    await criarProdutoEtq("ZZ-ETQ-L1", { estoque: 3, localizacao: "M10" });
    const l2 = await criarProdutoEtq("ZZ-ETQ-L2", { estoque: 5, localizacao: "M2" });
    await criarProdutoEtq("ZZ-ETQ-L3", { estoque: 1, localizacao: "A1" });
    await criarProdutoEtq("ZZ-ETQ-L4", { estoque: 2 });
    await criarProdutoEtq("ZZ-ETQ-L0", { estoque: 0, localizacao: "B1" });
    await criarProdutoEtq("ZZ-ETQ-LS", { estoque: 4, servico: true });
    const lote = await lotes.criarLoteManual(l2.id, { quantidade: 5 });
    await prisma.saquinho.createMany({
      data: [
        { loteId: lote.lote.id, numero: 1, unidades: 2, codigo: "ZZ-ETQ-L2-1-1" },
        { loteId: lote.lote.id, numero: 2, unidades: 3, codigo: "ZZ-ETQ-L2-1-2", canceladoEm: new Date() },
      ],
    });
    const skus = (r) => r.linhas.map((linha) => linha.sku);

    const porLugar = await listarProdutosParaEtiquetas({ busca: "zz-etq-l", ordenar: "localizacao", direcao: "asc" });
    conferir("so com estoque e fora servico", porLugar.total, 4);
    conferir("localizacao em ordem de prateleira (A1, M2, M10) e sem localizacao no fim", skus(porLugar), ["ZZ-ETQ-L3", "ZZ-ETQ-L2", "ZZ-ETQ-L1", "ZZ-ETQ-L4"]);
    conferir(
      "decrescente, sem localizacao ainda no fim",
      skus(await listarProdutosParaEtiquetas({ busca: "zz-etq-l", ordenar: "localizacao", direcao: "desc" })),
      ["ZZ-ETQ-L1", "ZZ-ETQ-L2", "ZZ-ETQ-L3", "ZZ-ETQ-L4"],
    );
    const linhaL2 = porLugar.linhas.find((linha) => linha.sku === "ZZ-ETQ-L2");
    conferir("colunas da linha", [linhaL2.nome, linhaL2.localizacao, linhaL2.estoque, typeof linhaL2.id], ["PRODUTO ZZ-ETQ-L2", "M2", 5, "string"]);
    conferir("com etiqueta ignora o cancelado", linhaL2.comEtiqueta, 2);
    conferir(
      "ordena por com etiqueta",
      skus(await listarProdutosParaEtiquetas({ busca: "zz-etq-l", ordenar: "comEtiqueta", direcao: "desc" }))[0],
      "ZZ-ETQ-L2",
    );
    conferir("busca pela localizacao", skus(await listarProdutosParaEtiquetas({ busca: "zz-etq-l m10" })), ["ZZ-ETQ-L1"]);
    conferir("busca sem acento e caixa", skus(await listarProdutosParaEtiquetas({ busca: "PRODUTO zz-etq-l3" })), ["ZZ-ETQ-L3"]);
    conferir("coluna desconhecida cai na ordem do codigo", skus(await listarProdutosParaEtiquetas({ busca: "zz-etq-l", ordenar: "drop" })), [
      "ZZ-ETQ-L1",
      "ZZ-ETQ-L2",
      "ZZ-ETQ-L3",
      "ZZ-ETQ-L4",
    ]);
    const pagina2 = await listarProdutosParaEtiquetas({ busca: "zz-etq-l", pagina: 2, porPagina: 3 });
    conferir("paginacao", [pagina2.pagina, pagina2.totalPaginas, skus(pagina2)], [2, 2, ["ZZ-ETQ-L4"]]);
    conferir("pagina alem do fim volta para a ultima", (await listarProdutosParaEtiquetas({ busca: "zz-etq-l", pagina: 9, porPagina: 3 })).pagina, 2);
  }

  {
    // O "E" da coluna Canais da lista de Produtos (10/12/2026, Opcao 1 do dono): verde com saquinho etiquetado valendo,
    // riscado quando ja teve etiqueta impressa, nao sobrou nenhuma e ainda ha estoque; quem nunca imprimiu fica sem.
    console.log("\nO E da lista de Produtos");
    const { estadoDoIconeDeEtiqueta, iconesDeEtiquetaDosProdutos } = await import("../src/lib/etiquetas/iconeDaLista.js");
    const lotes = await import("../src/lib/etiquetas/lotes.js");

    conferir("nunca imprimiu: sem E", estadoDoIconeDeEtiqueta({ impressos: 0, vivos: 0, pecas: 0, estoque: 9 }), null);
    conferir("sem nada do banco: sem E", estadoDoIconeDeEtiqueta({ estoque: 9 }), null);
    conferir(
      "com saquinho valendo: E verde com a conta",
      estadoDoIconeDeEtiqueta({ impressos: 6, vivos: 6, pecas: 60, estoque: 64 }),
      { estado: "tem", saquinhos: 6, pecas: 60, rotulo: "Etiquetas: 6 saquinhos com etiqueta (60 peças)" },
    );
    conferir(
      "um so: singular",
      estadoDoIconeDeEtiqueta({ impressos: 3, vivos: 1, pecas: 1, estoque: 2 })?.rotulo,
      "Etiquetas: 1 saquinho com etiqueta (1 peça)",
    );
    conferir(
      "teve, acabou e ha estoque: E riscado",
      estadoDoIconeDeEtiqueta({ impressos: 4, vivos: 0, pecas: 0, estoque: 3 }),
      { estado: "acabou", saquinhos: 0, pecas: 0, rotulo: "Etiquetas: acabaram (nenhum saquinho com etiqueta e ainda há estoque)" },
    );
    conferir("teve, acabou e o estoque zerou: sem E", estadoDoIconeDeEtiqueta({ impressos: 4, vivos: 0, pecas: 0, estoque: 0 }), null);
    conferir("E verde mesmo com o estoque zerado", estadoDoIconeDeEtiqueta({ impressos: 2, vivos: 2, pecas: 20, estoque: 0 })?.estado, "tem");

    const agora = new Date();
    const comLote = async (sku, estoque, saquinhos) => {
      const produto = await criarProdutoEtq(sku, { estoque });
      if (saquinhos.length) {
        const { lote } = await lotes.criarLoteManual(produto.id, { quantidade: 50 });
        await prisma.saquinho.createMany({
          data: saquinhos.map((dados, i) => ({ loteId: lote.id, numero: i + 1, codigo: `${sku}-1-${i + 1}`, ...dados })),
        });
      }
      return produto;
    };
    const tem = await comLote("ZZ-ETQ-E1", 30, [
      { unidades: 10, impressoEm: agora },
      { unidades: 5, impressoEm: agora },
      { unidades: 10, impressoEm: agora, canceladoEm: agora },
      { unidades: 10, impressoEm: agora, saiuEm: agora },
      { unidades: 1 },
    ]);
    const acabou = await comLote("ZZ-ETQ-E2", 4, [
      { unidades: 10, impressoEm: agora, canceladoEm: agora },
      { unidades: 10, impressoEm: agora, saiuEm: agora },
    ]);
    const zerado = await comLote("ZZ-ETQ-E3", 0, [{ unidades: 2, impressoEm: agora, saiuEm: agora }]);
    const naoImpresso = await comLote("ZZ-ETQ-E4", 8, [{ unidades: 2 }, { unidades: 2, canceladoEm: agora }]);
    const semLote = await comLote("ZZ-ETQ-E5", 8, []);
    const icones = await iconesDeEtiquetaDosProdutos([tem, acabou, zerado, naoImpresso, semLote]);
    conferir(
      "banco: so o impresso que nao foi cancelado nem saiu em venda conta",
      icones.get(tem.id),
      { estado: "tem", saquinhos: 2, pecas: 15, rotulo: "Etiquetas: 2 saquinhos com etiqueta (15 peças)" },
    );
    conferir("banco: cancelado e saido em venda, com estoque: riscado", icones.get(acabou.id)?.estado, "acabou");
    conferir(
      "banco: sem estoque, nao impresso e sem lote ficam sem E",
      [icones.get(zerado.id) ?? null, icones.get(naoImpresso.id) ?? null, icones.get(semLote.id) ?? null],
      [null, null, null],
    );
    conferir("banco: lista vazia nao consulta nada", (await iconesDeEtiquetaDosProdutos([])).size, 0);

    // O filtro estreita no banco por quem ja teve etiqueta impressa (os dois estados do E saem dai).
    const { condicoesDoFiltroDeCanais } = await import("../src/lib/filtroDeCanais.js");
    const estreitados = await prisma.produto.findMany({
      where: { AND: [{ sku: { startsWith: "ZZ-ETQ-E" } }, ...condicoesDoFiltroDeCanais({ etq: "sim" })] },
      select: { sku: true },
      orderBy: { sku: "asc" },
    });
    conferir("filtro no banco: so quem ja imprimiu etiqueta", estreitados.map((p) => p.sku), ["ZZ-ETQ-E1", "ZZ-ETQ-E2", "ZZ-ETQ-E3"]);
  }

  // (proximos blocos com banco)
} finally {
  await limparEtiquetas();
}

console.log(falhas ? `\n${falhas} falha(s).` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
