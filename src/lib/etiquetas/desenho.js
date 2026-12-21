import { readFile } from "node:fs/promises";
import path from "node:path";

import bwipjs from "bwip-js";
import opentype from "opentype.js";
import PDFDocument from "pdfkit";
import sharp from "sharp";

import { linhaDoCodigoVendido, linhaDoLote } from "@/lib/etiquetas/codigo";

/**
 * O desenho da etiqueta do saquinho (spec 2026-12-02-etiquetas-de-estoque-design.md, "A etiqueta"), aprovado pelo dono em
 * 02/12/2026 ("Sim, fica assim"): barras em cima, nome em ate 3 linhas, `100101_5 = 5un` em negrito, a localizacao numa
 * caixa preta, o lote pequeno e o QR a direita com "Saiba mais / sobre o produto". O arranjo nao muda; as medidas podem
 * variar meio milimetro na calibracao.
 *
 * A linha do rolo vira uma imagem de 1 bit (a termica so tem ponto preto ou branco): o texto entra como contorno (a fonte
 * vai junto, nao depende da impressora) e as barras e o QR sao desenhados modulo a modulo em pontos inteiros, para o leitor
 * nao receber barra borrada pela reducao.
 */

export const MEDIDAS_PADRAO = { larguraMm: 50, alturaMm: 30, colunas: 2, margemLateralMm: 1.5, espacoEntreColunasMm: 2, dpi: 203 };

// O desenho e feito em "pontos de 203 dpi" (8 por mm) e convertido para o dpi da impressora no fim.
const PONTOS_POR_MM = 8;

const TAMANHO_DO_NOME = 20; // ~2,5 mm
const PISO_DO_NOME = 16; // 2 mm, o piso que o dono aceitou para o nome de 60 caracteres caber
const LINHAS_DO_NOME = 3;
const TAMANHO_DO_CODIGO = 26; // ~3,3 mm, a linha de maior destaque
const TAMANHO_DO_LOTE = 15; // ~1,9 mm, discreto (pedido do dono)
const TAMANHO_DA_LEGENDA = 15;
const LEGENDA_DO_QR = ["Saiba mais", "sobre o produto"];

let fontes = null;

async function lerFonte(arquivo) {
  // A imagem da VPS leva o node_modules inteiro (sem "standalone"), entao o caminho vale no PC e la.
  const bytes = await readFile(path.join(process.cwd(), "node_modules", "@fontsource", "inter", "files", arquivo));
  return opentype.parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
}

/** A Inter normal e negrito, lidas uma vez. */
export async function carregarFontes() {
  fontes ??= Promise.all([lerFonte("inter-latin-400-normal.woff"), lerFonte("inter-latin-700-normal.woff")]).then(
    ([regular, negrito]) => ({ regular, negrito }),
  );
  return fontes;
}

// O texto e montado letra a letra (glifo + kerning): o `getPath` do opentype.js 2.0 aplica a substituicao "ccmp" da Inter
// e para com "substitutionType 62 ... not yet supported". Os acentos do portugues existem prontos na fonte (NFC).
function letras(fonte, texto) {
  return [...String(texto).normalize("NFC")].map((letra) => fonte.charToGlyph(letra));
}

function medir(fonte, texto, tamanho) {
  const escala = tamanho / fonte.unitsPerEm;
  let largura = 0;
  let anterior = null;
  for (const glifo of letras(fonte, texto)) {
    if (anterior) largura += fonte.getKerningValue(anterior, glifo) * escala;
    largura += glifo.advanceWidth * escala;
    anterior = glifo;
  }
  return largura;
}

function contorno(fonte, texto, x, y, tamanho) {
  const escala = tamanho / fonte.unitsPerEm;
  let posicao = x;
  let anterior = null;
  let dados = "";
  for (const glifo of letras(fonte, texto)) {
    if (anterior) posicao += fonte.getKerningValue(anterior, glifo) * escala;
    dados += glifo.getPath(posicao, y, tamanho).toPathData(2);
    posicao += glifo.advanceWidth * escala;
    anterior = glifo;
  }
  return dados;
}

/**
 * O texto em negrito como contorno SVG, com a linha de base na origem: quem desenha gira e posiciona (o "Pedido N" na lateral
 * da etiqueta 10x15 de envio). `altura` e a das maiusculas e numeros, para centrar.
 * @returns {Promise<{ d: string, largura: number, altura: number }>}
 */
export async function contornoEmNegrito(texto, tamanho) {
  const { negrito } = await carregarFontes();
  const altura = ((negrito.tables?.os2?.sCapHeight || negrito.unitsPerEm * 0.727) / negrito.unitsPerEm) * tamanho;
  return { d: contorno(negrito, texto, 0, 0, tamanho), largura: medir(negrito, texto, tamanho), altura };
}

/** O maior tamanho (de `tamanho` para baixo, ate `piso`) em que o texto cabe na largura. */
function tamanhoQueCabe(fonte, texto, tamanho, largura, piso = 8) {
  let atual = tamanho;
  while (atual > piso && medir(fonte, texto, atual) > largura) atual -= 1;
  return atual;
}

// Palavra maior que a linha (codigo de modulo, "ESP32-S3-WROOM-1-N16R8") quebra dentro dela, de preferencia logo depois de
// um hifen, para nao cortar o nome com "..." tendo espaco nas linhas de baixo.
function partirPalavra(palavra, caber) {
  const pedacos = [];
  let resto = palavra;
  while (resto && !caber(resto)) {
    let corte = 1;
    while (corte < resto.length && caber(resto.slice(0, corte + 1))) corte++;
    const hifen = resto.slice(0, corte).lastIndexOf("-");
    if (hifen > 0) corte = hifen + 1;
    pedacos.push(resto.slice(0, corte));
    resto = resto.slice(corte);
  }
  if (resto) pedacos.push(resto);
  return pedacos;
}

function embrulhar(palavras, caber) {
  const linhas = [];
  let atual = "";
  for (const palavra of palavras) {
    const junto = atual ? `${atual} ${palavra}` : palavra;
    if (caber(junto)) {
      atual = junto;
      continue;
    }
    if (atual) linhas.push(atual);
    const pedacos = partirPalavra(palavra, caber);
    atual = pedacos.pop();
    linhas.push(...pedacos);
  }
  if (atual) linhas.push(atual);
  return linhas;
}

/**
 * O nome em ate 3 linhas, quebrado por palavra. Nao cabendo, a letra diminui de 20 ate 16 pontos (2 mm) so nesta
 * etiqueta; so depois disso a 3a linha e cortada com "…" (regra da spec: 60 caracteres tem de caber).
 * @returns {{ linhas: string[], tamanho: number }}
 */
export function quebrarNome(nome, { larguraPontos, fonte }) {
  const palavras = String(nome ?? "").normalize("NFC").split(/\s+/).filter(Boolean);
  if (!palavras.length) return { linhas: [], tamanho: TAMANHO_DO_NOME };
  let linhas = [];
  for (let tamanho = TAMANHO_DO_NOME; tamanho >= PISO_DO_NOME; tamanho--) {
    linhas = embrulhar(palavras, (texto) => medir(fonte, texto, tamanho) <= larguraPontos);
    if (linhas.length <= LINHAS_DO_NOME) return { linhas, tamanho };
  }
  const caber = (texto) => medir(fonte, texto, PISO_DO_NOME) <= larguraPontos;
  let ultima = linhas.slice(LINHAS_DO_NOME - 1).join(" ");
  while (ultima && !caber(`${ultima}…`)) ultima = ultima.slice(0, -1);
  return { linhas: [...linhas.slice(0, LINHAS_DO_NOME - 1), `${ultima.trimEnd()}…`], tamanho: PISO_DO_NOME };
}

/** Largura do nome, em pontos de desenho (8 por mm): da margem esquerda ate a coluna do QR. */
export function larguraDoNome(medidas = MEDIDAS_PADRAO) {
  return medidas.larguraMm * PONTOS_POR_MM - 148;
}

// Retangulos em pontos inteiros num caminho so (barras e QR).
function retangulos(lista) {
  return lista.map(([x, y, l, a]) => `M${x} ${y}h${l}v${a}h${-l}z`).join("");
}

/** O SVG de uma etiqueta, em pontos da impressora, com a origem no canto da etiqueta. */
function svgDaEtiqueta(etq, medidas, fonte) {
  const escala = medidas.dpi / 25.4 / PONTOS_POR_MM;
  const p = (valor) => Math.round(valor * escala);
  const largura = medidas.larguraMm * PONTOS_POR_MM;
  const colunaDoQr = largura - 130; // a coluna da direita vai de largura-130 a largura-8
  const centroDoQr = largura - 69;
  const pretos = [];
  const brancos = [];

  // Barras: Code 128 com modulo de 0,25 mm, 6,5 mm de altura, centradas, sem o texto embaixo.
  const [barras] = bwipjs.raw({ bcid: "code128", text: String(etq.codigoDeBarras) });
  const modulo = Math.max(1, p(2));
  const larguraDasBarras = barras.sbs.reduce((soma, m) => soma + m, 0) * modulo;
  let x = Math.round((p(largura) - larguraDasBarras) / 2);
  const barrasDaEtiqueta = [];
  barras.sbs.forEach((m, i) => {
    if (i % 2 === 0) barrasDaEtiqueta.push([x, p(12), m * modulo, p(52)]);
    x += m * modulo;
  });

  // QR: modulos inteiros, ~11 mm, na coluna da direita.
  const [qr] = bwipjs.raw({ bcid: "qrcode", text: String(etq.linkQr), eclevel: "M" });
  const moduloDoQr = Math.max(1, Math.floor(p(88) / qr.pixx));
  const qx = p(centroDoQr) - Math.round((qr.pixx * moduloDoQr) / 2);
  const qy = p(76);
  const quadrados = [];
  for (let linha = 0; linha < qr.pixy; linha++) {
    for (let coluna = 0; coluna < qr.pixx; coluna++) {
      if (qr.pixs[linha * qr.pixx + coluna]) quadrados.push([qx + coluna * moduloDoQr, qy + linha * moduloDoQr, moduloDoQr, moduloDoQr]);
    }
  }
  const fimDoQr = qr.pixy * moduloDoQr / escala + 76;
  const tamanhoDaLegenda = Math.min(...LEGENDA_DO_QR.map((t) => tamanhoQueCabe(fonte.negrito, t, TAMANHO_DA_LEGENDA, 120)));
  LEGENDA_DO_QR.forEach((texto, i) => {
    const l = medir(fonte.negrito, texto, tamanhoDaLegenda);
    pretos.push(contorno(fonte.negrito, texto, p(centroDoQr - l / 2), p(fimDoQr + 18 + i * 16), tamanhoDaLegenda * escala));
  });

  // Nome: ate 3 linhas a partir de logo abaixo das barras.
  const nome = quebrarNome(etq.nome, { larguraPontos: larguraDoNome(medidas), fonte: fonte.regular });
  nome.linhas.forEach((texto, i) => {
    pretos.push(contorno(fonte.regular, texto, p(10), p(72 + nome.tamanho * 0.8 + i * nome.tamanho * 1.2), nome.tamanho * escala));
  });

  // Codigo vendido: posicao fixa, a linha de maior destaque. So diminui se um codigo longo invadir a coluna do QR.
  const codigo = linhaDoCodigoVendido(etq);
  const tamanhoDoCodigo = tamanhoQueCabe(fonte.negrito, codigo, TAMANHO_DO_CODIGO, colunaDoQr - 14);
  pretos.push(contorno(fonte.negrito, codigo, p(10), p(170), tamanhoDoCodigo * escala));

  // Localizacao em caixa preta com letra branca; sem localizacao a caixa some e o lote ocupa o lugar.
  let xDoLote = 10;
  const localizacao = String(etq.localizacao ?? "").trim();
  if (localizacao) {
    const tamanhoDaCaixa = tamanhoQueCabe(fonte.negrito, localizacao, 26, 110);
    const larguraDoTexto = medir(fonte.negrito, localizacao, tamanhoDaCaixa);
    const larguraDaCaixa = Math.max(62, larguraDoTexto + 16);
    pretos.push(retangulos([[p(10), p(182), p(larguraDaCaixa), p(40)]]));
    brancos.push(
      contorno(fonte.negrito, localizacao, p(10 + (larguraDaCaixa - larguraDoTexto) / 2), p(202 + tamanhoDaCaixa * 0.36), tamanhoDaCaixa * escala),
    );
    xDoLote = 10 + larguraDaCaixa + 8;
  }
  pretos.push(contorno(fonte.regular, linhaDoLote(etq), p(xDoLote), p(207), TAMANHO_DO_LOTE * escala));

  pretos.push(retangulos(barrasDaEtiqueta), retangulos(quadrados));
  return (
    `<path fill="#000" d="${pretos.join("")}"/>` + (brancos.length ? `<path fill="#fff" d="${brancos.join("")}"/>` : "")
  );
}

function tamanhoDaLinha(medidas) {
  const f = medidas.dpi / 25.4;
  const totalMm = 2 * medidas.margemLateralMm + medidas.colunas * medidas.larguraMm + (medidas.colunas - 1) * medidas.espacoEntreColunasMm;
  // A largura vai em bytes inteiros (8 pontos por byte) na linguagem da impressora.
  return { largura: Math.ceil(Math.round(totalMm * f) / 8) * 8, altura: Math.round(medidas.alturaMm * f), totalMm };
}

// A linha em cinza, ja limiarizada: 0 = preto, 255 = branco.
async function rasterizar(etiquetas, medidas) {
  const fonte = await carregarFontes();
  const f = medidas.dpi / 25.4;
  const { largura, altura } = tamanhoDaLinha(medidas);
  const grupos = [];
  for (let i = 0; i < medidas.colunas; i++) {
    const etq = etiquetas[i];
    if (!etq) continue;
    const x0 = Math.round((medidas.margemLateralMm + i * (medidas.larguraMm + medidas.espacoEntreColunasMm)) * f);
    grupos.push(`<g transform="translate(${x0} 0)">${svgDaEtiqueta(etq, medidas, fonte)}</g>`);
  }
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${largura}" height="${altura}" viewBox="0 0 ${largura} ${altura}">` +
    `<rect width="100%" height="100%" fill="#fff"/>${grupos.join("")}</svg>`;
  const { data } = await sharp(Buffer.from(svg), { density: 72 })
    .resize(largura, altura, { fit: "fill" })
    .greyscale()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const cinza = Buffer.alloc(largura * altura);
  for (let i = 0; i < cinza.length; i++) cinza[i] = data[i] < 128 ? 0 : 255;
  return { largura, altura, cinza };
}

/**
 * Uma linha do rolo (ate `colunas` etiquetas; posicao vazia = etiqueta em branco) em 1 bit por ponto, linha a linha,
 * 1 = ponto preto. A linguagem da impressora inverte se precisar.
 */
export async function desenharLinha(etiquetas, medidas = MEDIDAS_PADRAO) {
  const { largura, altura, cinza } = await rasterizar(etiquetas, medidas);
  const bits = Buffer.alloc((largura / 8) * altura);
  for (let i = 0; i < cinza.length; i++) if (cinza[i] === 0) bits[i >> 3] |= 0x80 >> (i & 7);
  return { largura, altura, bits };
}

/** A mesma linha em PNG (pre-visualizacao e conferencia): exatamente os pontos que a impressora recebe. */
export async function pngDaLinha(etiquetas, medidas = MEDIDAS_PADRAO) {
  const { largura, altura, cinza } = await rasterizar(etiquetas, medidas);
  return sharp(cinza, { raw: { width: largura, height: altura, channels: 1 } }).png().toBuffer();
}

/** O PDF de reserva: uma pagina do tamanho da linha do rolo (105 x 30 mm no padrao) para cada `colunas` etiquetas. */
export async function pdfDasEtiquetas(listaDeEtiquetas, medidas = MEDIDAS_PADRAO) {
  const { totalMm } = tamanhoDaLinha(medidas);
  const emPontosDoPdf = (mm) => (mm * 72) / 25.4;
  const pagina = [emPontosDoPdf(totalMm), emPontosDoPdf(medidas.alturaMm)];
  const linhas = [];
  for (let i = 0; i < listaDeEtiquetas.length; i += medidas.colunas) {
    linhas.push(await pngDaLinha(listaDeEtiquetas.slice(i, i + medidas.colunas), medidas));
  }
  const doc = new PDFDocument({ size: pagina, margin: 0, autoFirstPage: false });
  const pedacos = [];
  const pronto = new Promise((resolve, reject) => {
    doc.on("data", (pedaco) => pedacos.push(pedaco));
    doc.on("end", () => resolve(Buffer.concat(pedacos)));
    doc.on("error", reject);
  });
  for (const png of linhas) {
    doc.addPage({ size: pagina, margin: 0 });
    doc.image(png, 0, 0, { width: pagina[0], height: pagina[1] });
  }
  doc.end();
  return pronto;
}
