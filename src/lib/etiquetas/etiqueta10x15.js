import PDFDocument from "pdfkit";
import sharp from "sharp";

import { contornoEmNegrito } from "@/lib/etiquetas/desenho";
import { bytesDaLinguagem } from "@/lib/etiquetas/linguagem";

/**
 * A etiqueta 10x15 do Mercado Livre na impressora termica (15/12/2026): o PDF que o ML devolve vira uma imagem de 1 bit
 * por ponto, do tamanho exato da etiqueta, e dai os bytes na linguagem da impressora (`linguagem.js`, o mesmo caminho da
 * etiqueta de estoque). Vai como imagem porque a impressora (POS-9250) nao entende PDF, e o driver do Windows, que
 * entenderia, abre a janela do navegador que o dono quer evitar.
 *
 * Tudo aqui e puro: entra o PDF em bytes, sai a imagem. Quem baixa do ML e quem poe na fila sao outros arquivos.
 */

/** 100 x 150 mm a 203 pontos por polegada (8 por mm), a resolucao das duas termicas da loja. */
export const PONTOS_10X15 = { largura: 800, altura: 1200 };

/**
 * Ponto mais escuro que isto vira preto. O PDF tem texto fino em cinza (o endereco): com o corte de sempre (128) ele saia
 * apagado. O dono escolheu este valor numa etiqueta de comparacao com tres faixas (160, 200 e 228), em 15/12/2026.
 */
export const CORTE_DE_PRETO = 228;

/** A etiqueta de uma venda tem 1 pagina; mais que isto e outro documento e gastaria o rolo. */
export const MAXIMO_DE_PAGINAS = 4;

export const MEDIDAS_10X15 = { larguraMm: 100, alturaMm: 150, colunas: 1, margemLateralMm: 0, espacoEntreColunasMm: 0, vaoMm: 3 };

// A pagina precisa ter a proporcao da etiqueta (150 / 100 = 1,5), com 5% de folga para o arredondamento do PDF. Uma folha
// A4 (1,41) ou a etiqueta deitada (0,67) caberiam encolhidas dentro dos 800x1200 e sairiam ilegiveis sem erro nenhum.
const PROPORCAO = PONTOS_10X15.altura / PONTOS_10X15.largura;
const FOLGA_DA_PROPORCAO = 0.05;

const MM_POR_PONTO_DO_PDF = 25.4 / 72;

/**
 * Uma imagem em tons de cinza (um byte por ponto, 0 = preto) vira a linha da impressora: 1 bit por ponto, 1 = preto, o
 * mesmo formato de `desenharLinha`. A largura precisa ser multipla de 8 (o BITMAP da impressora conta em bytes).
 */
export function linhaDaImagem(cinza, largura, altura, corte = CORTE_DE_PRETO) {
  const porLinha = largura / 8;
  const bits = Buffer.alloc(porLinha * altura);
  for (let y = 0; y < altura; y++) {
    for (let x = 0; x < largura; x++) {
      if (cinza[y * largura + x] < corte) bits[y * porLinha + (x >> 3)] |= 0x80 >> (x & 7);
    }
  }
  return { largura, altura, bits };
}

function temPonto(bits) {
  for (const byte of bits) if (byte) return true;
  return false;
}

/** A pagina desenhada pelo leitor de PDF (PNG, talvez com transparencia) no tamanho exato da etiqueta, em cinza. */
async function cinzaDaPagina(png) {
  const { data, info } = await sharp(Buffer.from(png))
    .flatten({ background: "#ffffff" })
    .resize(PONTOS_10X15.largura, PONTOS_10X15.altura, { fit: "contain", background: "#ffffff" })
    .grayscale()
    .raw()
    .toBuffer({ resolveWithObject: true });
  if (info.channels === 1) return data;
  // O sharp pode devolver mais de um canal mesmo em cinza: o primeiro basta.
  const cinza = Buffer.alloc(info.width * info.height);
  for (let i = 0; i < cinza.length; i++) cinza[i] = data[i * info.channels];
  return cinza;
}

/** 8 pontos por mm da impressora sobre os 72 pontos por polegada do PDF: 1 mm do PDF vira 8 pontos da imagem. */
const PONTOS_POR_MM = PONTOS_10X15.largura / 100;
const ESCALA_DA_IMPRESSORA = PONTOS_POR_MM / (72 / 25.4);

// O que conta como "tem desenho" ao procurar a etiqueta na folha: a moldura do ML e cinza clara, entao o corte e alto.
const CLARO_DEMAIS = 245;
// Duas etiquetas na mesma folha (o ML poe ate 3 reduzidas numa A4) ficam separadas por uma faixa em branco.
const VAO_ENTRE_ETIQUETAS_MM = 3;
// Tamanho aceito como etiqueta: a 10x15 e a 9x15 que o ML usa na A4. Fora disso e outra coisa (lista, declaracao).
const ETIQUETA_MM = { larguraMin: 85, larguraMax: 102, alturaMin: 135, alturaMax: 152 };
// Teto de pedacos de um grupo para procurar a etiqueta dentro dele: texto solto vira centenas de pedacos, e ali nao ha
// etiqueta com moldura para achar.
const MAXIMO_DE_PARTES = 60;

/** A pagina desenhada, em cinza, no tamanho em que veio (um byte por ponto, 0 = preto). */
async function cinzaCru(png) {
  const { data, info } = await sharp(Buffer.from(png)).flatten({ background: "#ffffff" }).grayscale().raw().toBuffer({ resolveWithObject: true });
  if (info.channels === 1) return { cinza: data, largura: info.width, altura: info.height };
  const cinza = Buffer.alloc(info.width * info.height);
  for (let i = 0; i < cinza.length; i++) cinza[i] = data[i * info.channels];
  return { cinza, largura: info.width, altura: info.height };
}

/**
 * As caixas do tamanho de uma etiqueta numa folha maior: as colunas com desenho separadas por faixas em branco viram
 * grupos, e cada grupo com largura e altura de etiqueta e uma. Pura (exportada para o teste).
 * @returns {Array<{ left: number, top: number, width: number, height: number }>}
 */
export function caixasDeEtiqueta(cinza, largura, altura, pontosPorMm = PONTOS_POR_MM) {
  // Primeira e ultima linha com desenho em cada coluna (-1 sem desenho): a caixa de qualquer faixa de colunas sai daqui
  // sem varrer a imagem de novo.
  const topo = new Int32Array(largura).fill(-1);
  const fundo = new Int32Array(largura).fill(-1);
  for (let y = 0; y < altura; y++) {
    const base = y * largura;
    for (let x = 0; x < largura; x++) {
      if (cinza[base + x] < CLARO_DEMAIS) {
        if (topo[x] < 0) topo[x] = y;
        fundo[x] = y;
      }
    }
  }
  const faixas = (vao) => {
    const lista = [];
    let inicio = -1;
    let ultimo = -1;
    for (let x = 0; x < largura; x++) {
      if (topo[x] < 0) continue;
      if (inicio < 0) inicio = x;
      else if (x - ultimo > vao) {
        lista.push([inicio, ultimo]);
        inicio = x;
      }
      ultimo = x;
    }
    if (inicio >= 0) lista.push([inicio, ultimo]);
    return lista;
  };
  const caixaDe = (x0, x1) => {
    let y0 = Infinity;
    let y1 = -1;
    for (let x = x0; x <= x1; x++) {
      if (topo[x] < 0) continue;
      if (topo[x] < y0) y0 = topo[x];
      if (fundo[x] > y1) y1 = fundo[x];
    }
    if (y1 < 0) return null;
    const larguraMm = (x1 - x0 + 1) / pontosPorMm;
    const alturaMm = (y1 - y0 + 1) / pontosPorMm;
    if (larguraMm < ETIQUETA_MM.larguraMin || larguraMm > ETIQUETA_MM.larguraMax) return null;
    if (alturaMm < ETIQUETA_MM.alturaMin || alturaMm > ETIQUETA_MM.alturaMax) return null;
    return { left: x0, top: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 };
  };

  const caixas = [];
  for (const [x0, x1] of faixas(Math.round(VAO_ENTRE_ETIQUETAS_MM * pontosPorMm))) {
    const caixa = caixaDe(x0, x1);
    if (caixa) {
      caixas.push(caixa);
      continue;
    }
    // O grupo nao tem tamanho de etiqueta: pode ser a etiqueta colada a outra coisa. Na venda de carrinho (17/12/2026,
    // envio 48830821568) o ML desenha a tesoura e a linha tracejada de recorte a 3 mm da etiqueta, e a linha desce ate o
    // pe da folha. Separado por qualquer coluna em branco, fica a maior faixa seguida com tamanho de etiqueta.
    const partes = faixas(1).filter(([a, b]) => a >= x0 && b <= x1);
    if (partes.length < 2 || partes.length > MAXIMO_DE_PARTES) continue;
    for (let i = 0; i < partes.length; ) {
      let achou = false;
      for (let j = partes.length - 1; j >= i; j--) {
        const pedaco = caixaDe(partes[i][0], partes[j][1]);
        if (pedaco) {
          caixas.push(pedaco);
          i = j + 1;
          achou = true;
          break;
        }
      }
      if (!achou) i++;
    }
  }
  return caixas;
}

/**
 * A etiqueta recortada da folha, no tamanho real e centrada nos 800x1200: o ML pede impressao a 100% (encolher ou esticar
 * estraga a leitura das barras). So a que passaria da etiqueta e encolhida para caber.
 */
async function cinzaDoRecorte(png, caixa) {
  let imagem = sharp(Buffer.from(png)).flatten({ background: "#ffffff" }).extract(caixa);
  if (caixa.width > PONTOS_10X15.largura || caixa.height > PONTOS_10X15.altura) {
    imagem = imagem.resize(PONTOS_10X15.largura, PONTOS_10X15.altura, { fit: "contain", background: "#ffffff" });
  } else {
    const esquerda = Math.floor((PONTOS_10X15.largura - caixa.width) / 2);
    const cima = Math.floor((PONTOS_10X15.altura - caixa.height) / 2);
    imagem = imagem.extend({
      left: esquerda,
      right: PONTOS_10X15.largura - caixa.width - esquerda,
      top: cima,
      bottom: PONTOS_10X15.altura - caixa.height - cima,
      background: "#ffffff",
    });
  }
  const { data, info } = await sharp(await imagem.png().toBuffer()).grayscale().raw().toBuffer({ resolveWithObject: true });
  if (info.channels === 1) return data;
  const cinza = Buffer.alloc(info.width * info.height);
  for (let i = 0; i < cinza.length; i++) cinza[i] = data[i * info.channels];
  return cinza;
}

// "#N" na lateral (pedido do dono em 21/12/2026: o numero da venda do Rise num lado da etiqueta de envio). Letra de ate
// 5 mm; abaixo de 2 mm nao vale a pena (o leitor humano nao le), e a etiqueta sai sem o numero em vez de cobrir o desenho.
// 23/12/2026: com 40 e o texto centrado na margem, a termica cortou o alto dos numeros (o lado virado para a borda do
// papel). Agora a letra e menor e encosta no desenho, deixando 1,5 mm livres na borda, onde a impressora nao garante o ponto.
const LATERAL_MAXIMA = 32;
const LATERAL_MINIMA = 16;
// Folga entre o texto e a borda do papel (12 = 1,5 mm) e entre o texto e o desenho da etiqueta.
const FOLGA_DA_BORDA = 12;
const FOLGA_DO_DESENHO = 3;

/** Colunas em branco de cada lado do desenho (a margem que a etiqueta deixa no papel). */
function margensLivres(cinza, largura, altura, corte = CORTE_DE_PRETO) {
  let primeira = largura;
  let ultima = -1;
  for (let y = 0; y < altura; y++) {
    const base = y * largura;
    for (let x = 0; x < primeira; x++) if (cinza[base + x] < corte) { primeira = x; break; }
    for (let x = largura - 1; x > ultima; x--) if (cinza[base + x] < corte) { ultima = x; break; }
  }
  // Pagina sem desenho: nada a numerar (o texto sozinho esconderia a recusa da pagina em branco).
  if (ultima < 0) return null;
  return { esquerda: primeira, direita: largura - 1 - ultima };
}

/**
 * O texto girado (lido de baixo para cima) na margem livre do lado ESQUERDO, ou no direito quando so ele tem espaco, centrado
 * na altura. Devolve o mesmo cinza quando nenhum lado tem 2 mm de letra: cobrir o endereco ou as barras estragaria a etiqueta.
 * Exportada para o teste.
 * @returns {Promise<{ cinza: Buffer, lado: "esquerda" | "direita" | null }>}
 */
export async function comTextoNaLateral(cinza, largura, altura, texto) {
  const limpo = String(texto ?? "").trim();
  if (!limpo) return { cinza, lado: null };
  const margens = margensLivres(cinza, largura, altura);
  if (!margens) return { cinza, lado: null };
  const { esquerda, direita } = margens;
  const livre = (m) => m - FOLGA_DA_BORDA - FOLGA_DO_DESENHO;
  const lado = livre(esquerda) >= LATERAL_MINIMA * 0.73 ? "esquerda" : livre(direita) >= LATERAL_MINIMA * 0.73 ? "direita" : null;
  if (!lado) return { cinza, lado: null };
  const margem = lado === "esquerda" ? esquerda : direita;
  const espaco = livre(margem);

  // A altura da letra (maiuscula/numero) cabe na margem; o comprimento, na altura da etiqueta.
  let tamanho = Math.min(LATERAL_MAXIMA, Math.floor(espaco / 0.73));
  let letra = await contornoEmNegrito(limpo, tamanho);
  while (tamanho > LATERAL_MINIMA && (letra.altura > espaco || letra.largura > altura - 80)) {
    tamanho -= 1;
    letra = await contornoEmNegrito(limpo, tamanho);
  }
  if (letra.altura > espaco) return { cinza, lado: null };

  // Encostado no desenho (para dentro), nao no meio da margem: a borda do papel fica livre.
  const centroX = lado === "esquerda" ? margem - FOLGA_DO_DESENHO - letra.altura / 2 : largura - margem + FOLGA_DO_DESENHO + letra.altura / 2;
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${largura}" height="${altura}" viewBox="0 0 ${largura} ${altura}">` +
    `<rect width="100%" height="100%" fill="#fff"/>` +
    `<g transform="translate(${centroX.toFixed(2)} ${(altura / 2).toFixed(2)}) rotate(-90)">` +
    `<path fill="#000" transform="translate(${(-letra.largura / 2).toFixed(2)} ${(letra.altura / 2).toFixed(2)})" d="${letra.d}"/></g></svg>`;
  const desenho = await sharp(Buffer.from(svg), { density: 72 }).resize(largura, altura, { fit: "fill" }).extractChannel(0).raw().toBuffer();
  const junto = Buffer.from(cinza);
  for (let i = 0; i < junto.length; i++) if (desenho[i] < junto[i]) junto[i] = desenho[i];
  return { cinza: junto, lado };
}

/**
 * O PDF da etiqueta em linhas da impressora, uma por pagina. Recusa em vez de imprimir errado: cada recusa custaria uma
 * etiqueta do rolo e, pior, uma venda postada com etiqueta ilegivel.
 *
 * @param {Buffer | Uint8Array} pdf
 * @param {{ lateral?: string | null }} [opcoes] `lateral`: texto girado na margem livre de cada etiqueta ("#375")
 * @returns {Promise<
 *   | { ok: true, linhas: Array<{ largura: number, altura: number, bits: Buffer }> }
 *   | { ok: false, motivo: "ILEGIVEL" }
 *   | { ok: false, motivo: "PAGINAS", paginas: number }
 *   | { ok: false, motivo: "FORA_DE_10X15", larguraMm: number, alturaMm: number }
 *   | { ok: false, motivo: "EM_BRANCO" }
 * >}
 */
export async function linhasDoPdf(pdf, { lateral = null } = {}) {
  const ilegivel = { ok: false, motivo: "ILEGIVEL" };
  if (!pdf?.length || Buffer.from(pdf.subarray(0, 4)).toString("latin1") !== "%PDF") return ilegivel;

  let leitor = null;
  try {
    const { PDFParse } = await import("pdf-parse");
    // Copia: o leitor fica com os bytes que recebe, e quem chamou ainda pode servir o mesmo PDF.
    leitor = new PDFParse({ data: new Uint8Array(pdf) });
    // O total vem antes de desenhar qualquer pagina: um PDF de 300 paginas seria recusado so depois de desenhadas.
    const paginas = Number((await leitor.getInfo())?.total) || 0;
    if (paginas < 1) return ilegivel;
    if (paginas > MAXIMO_DE_PAGINAS) return { ok: false, motivo: "PAGINAS", paginas };

    // Desenhada na resolucao da impressora (8 pontos por mm): a etiqueta recortada de uma folha A4 sai no tamanho real.
    const foto = await leitor.getScreenshot({ scale: ESCALA_DA_IMPRESSORA, imageDataUrl: false, imageBuffer: true });
    const desenhadas = foto?.pages ?? [];
    if (desenhadas.length !== paginas) return ilegivel;

    // O "#N" entra depois do recorte, na margem que sobrou no papel (a etiqueta continua a 100%).
    const naLateral = async (cinza) =>
      lateral ? (await comTextoNaLateral(cinza, PONTOS_10X15.largura, PONTOS_10X15.altura, lateral)).cinza : cinza;
    const linhas = [];
    let primeiraFora = null;
    for (const pagina of desenhadas) {
      const proporcao = pagina.height / pagina.width;
      if (Number.isFinite(proporcao) && Math.abs(proporcao / PROPORCAO - 1) <= FOLGA_DA_PROPORCAO) {
        const linha = linhaDaImagem(await naLateral(await cinzaDaPagina(pagina.data)), PONTOS_10X15.largura, PONTOS_10X15.altura);
        // Pagina sem nenhum ponto preto: o leitor nao conseguiu desenhar (fonte ou imagem que ele nao entende).
        if (!temPonto(linha.bits)) return { ok: false, motivo: "EM_BRANCO" };
        linhas.push(linha);
        continue;
      }
      // Folha maior (o ML manda a etiqueta numa A4 deitada, 16/12/2026, venda 364, com a lista de produtos numa 2a A4): as
      // etiquetas sao as caixas do tamanho de uma 10x15 (ou da 9x15 reduzida do ML). Pagina sem nenhuma fica de fora.
      const { cinza, largura, altura } = await cinzaCru(pagina.data);
      const caixas = caixasDeEtiqueta(cinza, largura, altura);
      if (!caixas.length) {
        // `scale` e quantos pontos da imagem cada ponto do PDF (1/72 pol) virou: desfazendo, volta o tamanho da pagina.
        primeiraFora ??= {
          larguraMm: Math.round((pagina.width / pagina.scale) * MM_POR_PONTO_DO_PDF),
          alturaMm: Math.round((pagina.height / pagina.scale) * MM_POR_PONTO_DO_PDF),
        };
        continue;
      }
      for (const caixa of caixas) {
        const linha = linhaDaImagem(await naLateral(await cinzaDoRecorte(pagina.data, caixa)), PONTOS_10X15.largura, PONTOS_10X15.altura);
        if (temPonto(linha.bits)) linhas.push(linha);
      }
    }
    if (!linhas.length) return primeiraFora ? { ok: false, motivo: "FORA_DE_10X15", ...primeiraFora } : { ok: false, motivo: "EM_BRANCO" };
    return { ok: true, linhas };
  } catch {
    return ilegivel;
  } finally {
    await leitor?.destroy?.().catch(() => {});
  }
}

/**
 * As linhas na linguagem da impressora. Sem `modo`: a impressora da etiqueta do ML e termica direta e nao tem ribbon para
 * ligar ou desligar; contraste ou velocidade nulos nao mandam comando (ela usa o que tem gravado).
 * @param {{ linguagem: "TSPL" | "ZPL", contraste?: number | null, velocidade?: number | null }} impressao
 */
export function bytesDaEtiqueta10x15(linhas, { linguagem, contraste = null, velocidade = null }) {
  return bytesDaLinguagem(linguagem, linhas, MEDIDAS_10X15, { contraste, velocidade });
}

const PT_POR_MM = 72 / 25.4;
const pt = (milimetros) => milimetros * PT_POR_MM;

// O endereco de exemplo em cada tamanho de letra que a etiqueta do ML usa: e nele que o contraste fraco aparece primeiro.
const TAMANHOS_DO_TESTE = [11, 10, 8, 7, 6];

/**
 * A pagina do botao "Imprimir teste 10x15": passa pelo MESMO caminho da etiqueta de verdade (PDF -> imagem -> impressora),
 * entao o teste que sai bom prova a conversao, e nao so a impressora. A moldura a 3 mm mostra se a etiqueta esta centrada
 * no papel; as barras, se o leitor le; a regua, se o tamanho bate.
 * @returns {Promise<Buffer>}
 */
export function pdfDeTeste10x15() {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: [pt(100), pt(150)], margin: 0, info: { Title: "Teste 10x15 - Rise" } });
    const partes = [];
    doc.on("data", (parte) => partes.push(parte));
    doc.on("end", () => resolve(Buffer.concat(partes)));
    doc.on("error", reject);

    doc.lineWidth(pt(0.4)).rect(pt(3), pt(3), pt(94), pt(144)).stroke("#000000");
    doc.fillColor("#000000").font("Helvetica-Bold").fontSize(16).text("TESTE 10x15 - RISE", pt(7), pt(8), { lineBreak: false });
    doc.font("Helvetica").fontSize(8).text("Etiqueta do Mercado Livre impressa pelo Rise", pt(7), pt(16), { lineBreak: false });

    let y = pt(26);
    for (const tamanho of TAMANHOS_DO_TESTE) {
      doc.font("Helvetica-Bold").fontSize(tamanho).text(`${tamanho} pt  Destinatário de Exemplo`, pt(7), y, { lineBreak: false });
      y += tamanho * 1.25;
      doc.font("Helvetica").fontSize(tamanho).text("Rua de Exemplo, 1234, sala 5 - Bairro Centro", pt(7), y, { lineBreak: false });
      y += tamanho * 1.25;
      doc.text("95000-000 Caxias do Sul/RS", pt(7), y, { lineBreak: false });
      y += tamanho * 1.25 + pt(2);
    }

    // Barras de 1 a 4 pontos da impressora (0,125 mm cada), separadas por um vao do mesmo tamanho da barra.
    const ponto = pt(0.125);
    const topoDasBarras = pt(96);
    let x = pt(10);
    for (let i = 0; x < pt(90); i++) {
      const largura = ponto * ((i % 4) + 1);
      doc.rect(x, topoDasBarras, largura, pt(24)).fill("#000000");
      x += largura * 2;
    }
    doc.font("Helvetica").fontSize(7).text("Barras de 1 a 4 pontos: todas precisam sair separadas.", pt(10), pt(122), { lineBreak: false });

    // Regua de 0 a 80 mm: risco a cada milimetro, maior a cada 5 e numerado a cada 10.
    const base = pt(138);
    for (let mm = 0; mm <= 80; mm++) {
      const alto = mm % 10 === 0 ? pt(5) : mm % 5 === 0 ? pt(3.5) : pt(2);
      doc.rect(pt(10 + mm) - ponto / 2, base - alto, ponto, alto).fill("#000000");
      if (mm % 10 === 0) doc.fontSize(6).text(String(mm), pt(10 + mm) - pt(1.5), base + pt(0.8), { lineBreak: false });
    }
    doc.fontSize(6).text("mm", pt(93), base + pt(0.8), { lineBreak: false });

    doc.end();
  });
}
