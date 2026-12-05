import bwipjs from "bwip-js";
import PDFDocument from "pdfkit";

import { NOME_DO_CANAL } from "@/components/pedidos/formato";
import { paraFonteDoPdf } from "@/lib/compras/pdf";

/**
 * O PDF da folha de separacao (spec 2026-12-05-folha-de-separacao-design.md, "A folha"): A4 em pe, um bloco por venda,
 * tracejado com tesoura entre os blocos. Meta do dono: 4 vendas de ate 2 produtos por pagina.
 *
 * Primeiro se calcula o PLANO (em que pagina e em que altura cai cada bloco) e so depois se desenha, percorrendo o plano:
 * as duas etapas usam as mesmas funcoes de medida, senao um bloco medido de um jeito e desenhado de outro seria cortado
 * pela borda do papel. Nada aqui usa o cursor do pdfkit (toda posicao e explicita e a margem do documento e zero), para a
 * biblioteca nunca abrir pagina por conta propria.
 */

const PT_POR_MM = 72 / 25.4;
const PAGINA = { largura: 595.28, altura: 841.89 };
const MARGEM = 10 * PT_POR_MM;
const LARGURA = PAGINA.largura - MARGEM * 2;
/** O fim da area de desenho da pagina, em pontos. */
export const ALTURA_UTIL = PAGINA.altura - MARGEM;
// A linha do topo ("Folha de separacao · 4hobby ... pagina 1 de 2") e o respiro ate o primeiro bloco.
const ALTURA_DO_TOPO = 14;
const TOPO = MARGEM + ALTURA_DO_TOPO;
// 6 mm acima e 6 mm abaixo do tracejado.
const RESPIRO_DO_CORTE = 6 * PT_POR_MM;
const ENTRE_BLOCOS = RESPIRO_DO_CORTE * 2;

const FOTO = 13 * PT_POR_MM;
const BARRAS = { largura: 55 * PT_POR_MM, altura: 13 * PT_POR_MM };
const CAIXA_DA_VENDA = { largura: 62, altura: BARRAS.altura };
const ESPACO = 10;
const LARGURA_DO_TEXTO = LARGURA - CAIXA_DA_VENDA.largura - BARRAS.largura - ESPACO * 2;
const ALTURA_DO_CABECALHO = 40;
const ALTURA_DAS_OUTRAS_VENDAS = 10;
const VAO = 4;
const ALTURA_DO_CEP = 19;
const ALTURA_DOS_TITULOS = 12;
const ALTURA_DA_LINHA = 40;
const RESPIRO = 5;
const QUADRADINHO = 10;

const PRETO = "#000000";
const CINZA = "#555555";

const NORMAL = "Helvetica";
const NEGRITO = "Helvetica-Bold";

const COLUNAS = (() => {
  const fixas = [
    { chave: "feito", titulo: "", largura: 22 },
    { chave: "foto", titulo: "", largura: FOTO + 6 },
    { chave: "localizacao", titulo: "Localização", largura: 82 },
    { chave: "codigo", titulo: "Código", largura: 82 },
    { chave: "quantidade", titulo: "Quantidade", largura: 78 },
  ];
  const ocupada = fixas.reduce((soma, c) => soma + c.largura, 0);
  return [...fixas, { chave: "produto", titulo: "Produto", largura: LARGURA - ocupada }];
})();

/** Um documento que nunca quebra pagina sozinho: margem zero e toda posicao dada por quem desenha. */
function novoDocumento(info = {}) {
  return new PDFDocument({ size: "A4", margin: 0, autoFirstPage: false, info });
}

/** O bloco com todo texto ja no que a fonte do PDF desenha (emoji e letra fora do Latin-1 saem). */
function blocoParaPdf(bloco) {
  const t = (valor) => paraFonteDoPdf(valor ?? "").replace(/\s+/g, " ").trim();
  const outras = Array.isArray(bloco.outrasVendasDoCliente) ? bloco.outrasVendasDoCliente : [];
  return {
    ...bloco,
    canal: t(NOME_DO_CANAL[bloco.canal] ?? bloco.canal),
    dataDaVenda: t(bloco.dataDaVenda),
    contador: t(bloco.contador),
    envio: t(bloco.envio),
    prazo: { texto: t(bloco.prazo?.texto), atrasado: Boolean(bloco.prazo?.atrasado) },
    destinatario: t(bloco.destinatario),
    endereco: t(bloco.endereco),
    cep: t(bloco.cep),
    codigoDeBarras: t(bloco.codigoDeBarras),
    linhas: (Array.isArray(bloco.linhas) ? bloco.linhas : []).map((linha) => ({ ...linha, codigo: t(linha.codigo), titulo: t(linha.titulo), localizacao: t(linha.localizacao) })),
    // As observacoes mantem as quebras de linha de quem escreveu; so o que a fonte nao tem sai.
    observacoes: (Array.isArray(bloco.observacoes) ? bloco.observacoes : []).map((o) => paraFonteDoPdf(o ?? "").replace(/[ \t]+/g, " ").trim()).filter(Boolean).join("\n"),
    outrasVendas: outras.length === 0 ? "" : outras.length === 1 ? `Este cliente tem também a venda ${outras[0]}` : `Este cliente tem também as vendas ${outras.slice(0, -1).join(", ")} e ${outras.at(-1)}`,
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Medidas (usadas pelo plano E pelo desenho)
// ---------------------------------------------------------------------------------------------------------------------

const ROTULO_DA_OBS = "Observações: ";
const LARGURA_DA_OBS = LARGURA - RESPIRO * 2;
// A altura do texto inclui o respiro depois da ultima linha; sem tirar isto a caixa fica com mais branco embaixo que em cima.
const FOLGA_DA_ULTIMA_LINHA = 3;

function opcoesDaObs(doc) {
  doc.font(NEGRITO).fontSize(9.5);
  const recuo = doc.widthOfString(ROTULO_DA_OBS);
  doc.font(NORMAL).fontSize(9.5);
  return { width: LARGURA_DA_OBS, indent: recuo, lineGap: 1 };
}

function alturaDoCabecalho(bloco) {
  return ALTURA_DO_CABECALHO + (bloco.outrasVendas ? ALTURA_DAS_OUTRAS_VENDAS : 0);
}

function larguraDoCep(doc, bloco) {
  if (!bloco.cep) return 0;
  doc.font(NEGRITO).fontSize(13);
  return doc.widthOfString(`CEP ${bloco.cep}`) + 14;
}

/** A linha do endereco: ate 2 linhas de texto, com o CEP na caixa a direita. Sem endereco e sem CEP, nao existe. */
function alturaDoEndereco(doc, bloco) {
  if (!bloco.endereco && !bloco.cep) return 0;
  if (!bloco.endereco) return ALTURA_DO_CEP;
  const largura = LARGURA - larguraDoCep(doc, bloco) - (bloco.cep ? ESPACO : 0);
  doc.font(NORMAL).fontSize(10.5);
  const umaLinha = doc.currentLineHeight(true);
  return Math.max(ALTURA_DO_CEP, Math.min(doc.heightOfString(bloco.endereco, { width: largura }), umaLinha * 2) + 4);
}

/** O que o bloco ocupa fora as linhas da tabela e a caixa de observacoes. */
function alturaFixa(doc, bloco) {
  const endereco = alturaDoEndereco(doc, bloco);
  return alturaDoCabecalho(bloco) + VAO + (endereco ? endereco + VAO : 0) + ALTURA_DOS_TITULOS;
}

/** A caixa de observacoes (com o vao acima dela), nunca maior que `teto`: o texto que passar sai com reticencias. */
function alturaDaObs(doc, bloco, teto = Infinity) {
  if (!bloco.observacoes) return 0;
  const texto = doc.heightOfString(bloco.observacoes, opcoesDaObs(doc));
  return Math.min(VAO + texto + RESPIRO * 2 - FOLGA_DA_ULTIMA_LINHA, teto);
}

/**
 * Em que pagina e em que altura cai cada bloco. O bloco que nao cabe no resto da pagina vai INTEIRO para a seguinte; so o
 * que e maior que uma pagina e partido entre linhas da tabela (as partes seguintes repetem o cabecalho, com
 * "(continuacao)"). `deLinha` e `ateLinha` sao posicoes inclusivas em `bloco.linhas` (sem linha: de 0 a -1).
 * @returns {Array<Array<{ numeroDaVenda: number, y: number, altura: number, continuacao: boolean, deLinha: number, ateLinha: number }>>}
 */
export function planoDaFolha(folha) {
  const doc = novoDocumento();
  doc.addPage();
  const blocos = (Array.isArray(folha?.blocos) ? folha.blocos : []).map(blocoParaPdf);
  const paginas = [];
  let pagina = null;
  let fim = TOPO;
  const novaPagina = () => {
    pagina = [];
    paginas.push(pagina);
    fim = TOPO;
  };
  const por = (parte) => {
    pagina.push(parte);
    fim = parte.y + parte.altura;
  };
  const espacoDaPagina = ALTURA_UTIL - TOPO;

  blocos.forEach((bloco, indice) => {
    const fixa = alturaFixa(doc, bloco);
    const total = bloco.linhas.length;
    // A observacao nunca passa do que sobra numa pagina com o cabecalho e uma linha: sem esse teto, um texto de 20 mil
    // letras nunca caberia em pagina nenhuma.
    const obs = alturaDaObs(doc, bloco, espacoDaPagina - fixa - ALTURA_DA_LINHA);
    const inteiro = fixa + total * ALTURA_DA_LINHA + obs;
    const base = { indice, numeroDaVenda: bloco.numeroDaVenda };
    if (!pagina) novaPagina();
    const inicio = pagina.length ? fim + ENTRE_BLOCOS : TOPO;
    if (inicio + inteiro <= ALTURA_UTIL) {
      por({ ...base, y: inicio, altura: inteiro, continuacao: false, deLinha: 0, ateLinha: total - 1, alturaDaObs: obs });
      return;
    }
    if (inteiro <= espacoDaPagina) {
      novaPagina();
      por({ ...base, y: TOPO, altura: inteiro, continuacao: false, deLinha: 0, ateLinha: total - 1, alturaDaObs: obs });
      return;
    }
    // Maior que uma pagina: comeca em pagina propria e segue de linha em linha.
    if (pagina.length) novaPagina();
    const cabemPorPagina = Math.max(1, Math.floor((espacoDaPagina - fixa) / ALTURA_DA_LINHA));
    let de = 0;
    while (de < total) {
      if (de > 0) novaPagina();
      const restam = total - de;
      const fechaAqui = restam <= cabemPorPagina && fixa + restam * ALTURA_DA_LINHA + obs <= espacoDaPagina;
      // As ultimas linhas cabem mas a observacao nao: uma linha desce com ela para a pagina seguinte.
      const quantas = fechaAqui ? restam : Math.min(cabemPorPagina, restam > 1 ? restam - 1 : 1);
      const ultima = de + quantas === total;
      por({ ...base, y: TOPO, altura: fixa + quantas * ALTURA_DA_LINHA + (ultima ? obs : 0), continuacao: de > 0, deLinha: de, ateLinha: de + quantas - 1, alturaDaObs: ultima ? obs : 0 });
      de += quantas;
    }
  });
  doc.end();
  return paginas;
}

// ---------------------------------------------------------------------------------------------------------------------
// Desenho
// ---------------------------------------------------------------------------------------------------------------------

/** O texto cortado com reticencias para caber em `largura` na fonte ja escolhida. */
function queCabe(doc, texto, largura) {
  if (doc.widthOfString(texto) <= largura) return texto;
  let corte = texto.length;
  while (corte > 0 && doc.widthOfString(`${texto.slice(0, corte).trimEnd()}...`) > largura) corte -= 1;
  return corte > 0 ? `${texto.slice(0, corte).trimEnd()}...` : "";
}

/** O maior tamanho de letra (ate `maximo`, nunca menos que `minimo`) em que o texto cabe em `largura`. */
function tamanhoQueCabe(doc, fonte, texto, maximo, largura, minimo = 7) {
  let tamanho = maximo;
  doc.font(fonte);
  while (tamanho > minimo && doc.fontSize(tamanho).widthOfString(texto) > largura) tamanho -= 0.5;
  doc.fontSize(tamanho);
  return tamanho;
}

function escrever(doc, texto, x, y, opcoes = {}) {
  doc.text(texto, x, y, { lineBreak: false, ...opcoes });
}

function centrado(doc, texto, x, y, largura) {
  escrever(doc, texto, x + (largura - doc.widthOfString(texto)) / 2, y);
}

function topoDaPagina(doc, folha, numero, total) {
  const pedidos = folha.total === 1 ? "1 pedido" : `${folha.total} pedidos`;
  const impressa = new Date(folha.impressaEm).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric" });
  doc.font(NORMAL).fontSize(8).fillColor(CINZA);
  escrever(doc, paraFonteDoPdf("Folha de separação · 4hobby"), MARGEM, MARGEM);
  const direita = paraFonteDoPdf(`impressa em ${impressa} · ${pedidos} · página ${numero} de ${total}`);
  escrever(doc, direita, MARGEM + LARGURA - doc.widthOfString(direita), MARGEM);
}

/** Code 128 em vetor (barra borrada nao e lida), ocupando a largura inteira com a zona de silencio dos dois lados. */
function barras(doc, texto, x, y) {
  if (!texto) return;
  try {
    const [codigo] = bwipjs.raw({ bcid: "code128", text: texto });
    const modulos = codigo.sbs.reduce((soma, m) => soma + m, 0);
    const SILENCIO = 10;
    const modulo = BARRAS.largura / (modulos + SILENCIO * 2);
    let cursor = x + SILENCIO * modulo;
    doc.fillColor(PRETO);
    codigo.sbs.forEach((m, i) => {
      if (i % 2 === 0) doc.rect(cursor, y, m * modulo, BARRAS.altura).fill();
      cursor += m * modulo;
    });
  } catch {
    // Texto que o Code 128 nao aceita: o numero da venda continua na caixa ao lado.
  }
}

function cabecalhoDoBloco(doc, bloco, y, continuacao) {
  const x = MARGEM;
  // Linha 1: canal em negrito, a data da venda e, no fim da linha, o contador "3 de 13".
  doc.font(NEGRITO).fontSize(11).fillColor(PRETO);
  const larguraDoContador = doc.widthOfString(bloco.contador);
  escrever(doc, bloco.contador, x + LARGURA_DO_TEXTO - larguraDoContador, y);
  const paraOCanal = LARGURA_DO_TEXTO - larguraDoContador - ESPACO;
  doc.font(NEGRITO).fontSize(10.5);
  const canal = queCabe(doc, continuacao ? `${bloco.canal} (continuação)` : bloco.canal, paraOCanal);
  escrever(doc, canal, x, y);
  const depoisDoCanal = doc.widthOfString(canal);
  doc.font(NORMAL).fontSize(10.5);
  if (bloco.dataDaVenda) escrever(doc, queCabe(doc, ` · ${bloco.dataDaVenda}`, paraOCanal - depoisDoCanal), x + depoisDoCanal, y);

  // Linha 2: envio e prazo ("Atrasado" em negrito no lugar do prazo).
  doc.font(NORMAL).fontSize(9.5);
  const separador = bloco.envio && bloco.prazo.texto ? " · " : "";
  doc.font(bloco.prazo.atrasado ? NEGRITO : NORMAL);
  const larguraDoPrazo = doc.widthOfString(bloco.prazo.texto);
  doc.font(NORMAL);
  const envio = queCabe(doc, `${bloco.envio}${separador}`, LARGURA_DO_TEXTO - larguraDoPrazo);
  escrever(doc, envio, x, y + 14);
  const depoisDoEnvio = doc.widthOfString(envio);
  if (bloco.prazo.texto) {
    doc.font(bloco.prazo.atrasado ? NEGRITO : NORMAL);
    escrever(doc, bloco.prazo.texto, x + depoisDoEnvio, y + 14);
  }

  // Linha 3: o destinatario; embaixo, pequeno, a outra venda do mesmo cliente nesta folha.
  doc.font(NEGRITO).fontSize(12);
  escrever(doc, queCabe(doc, bloco.destinatario, LARGURA_DO_TEXTO), x, y + 26.5);
  if (bloco.outrasVendas) {
    doc.font(NORMAL).fontSize(8);
    escrever(doc, queCabe(doc, bloco.outrasVendas, LARGURA_DO_TEXTO), x, y + 41);
  }

  // Direita: as barras e a caixa com o numero da venda.
  const xDaCaixa = x + LARGURA - CAIXA_DA_VENDA.largura;
  barras(doc, bloco.codigoDeBarras, xDaCaixa - ESPACO - BARRAS.largura, y);
  doc.lineWidth(1).strokeColor(PRETO).rect(xDaCaixa, y, CAIXA_DA_VENDA.largura, CAIXA_DA_VENDA.altura).stroke();
  doc.font(NORMAL).fontSize(7.5).fillColor(CINZA);
  centrado(doc, "Venda", xDaCaixa, y + 4, CAIXA_DA_VENDA.largura);
  const numero = String(bloco.numeroDaVenda ?? "");
  const tamanho = tamanhoQueCabe(doc, NEGRITO, numero, 20, CAIXA_DA_VENDA.largura - 6);
  doc.fillColor(PRETO);
  centrado(doc, numero, xDaCaixa, y + 13 + (20 - tamanho) * 0.6, CAIXA_DA_VENDA.largura);
}

function enderecoDoBloco(doc, bloco, y, altura) {
  const larguraDaCaixa = larguraDoCep(doc, bloco);
  if (bloco.cep) {
    const xDaCaixa = MARGEM + LARGURA - larguraDaCaixa;
    doc.lineWidth(1.5).strokeColor(PRETO).rect(xDaCaixa, y + (altura - ALTURA_DO_CEP) / 2, larguraDaCaixa, ALTURA_DO_CEP).stroke();
    doc.font(NEGRITO).fontSize(13).fillColor(PRETO);
    centrado(doc, `CEP ${bloco.cep}`, xDaCaixa, y + (altura - ALTURA_DO_CEP) / 2 + 4.5, larguraDaCaixa);
  }
  if (!bloco.endereco) return;
  const largura = LARGURA - larguraDaCaixa - (bloco.cep ? ESPACO : 0);
  doc.font(NORMAL).fontSize(10.5).fillColor(PRETO);
  const umaLinha = doc.currentLineHeight(true);
  const doTexto = Math.min(doc.heightOfString(bloco.endereco, { width: largura }), umaLinha * 2);
  doc.text(bloco.endereco, MARGEM, y + (altura - doTexto) / 2 + 1, { width: largura, height: umaLinha * 2 + 0.5, ellipsis: true });
}

function riscosDaTabela(doc, y, altura) {
  doc.lineWidth(0.75).strokeColor(PRETO).rect(MARGEM, y, LARGURA, altura).stroke();
  let x = MARGEM;
  doc.lineWidth(0.5);
  for (const coluna of COLUNAS.slice(0, -1)) {
    x += coluna.largura;
    doc.moveTo(x, y).lineTo(x, y + altura).stroke();
  }
}

function titulosDaTabela(doc, y) {
  let x = MARGEM;
  doc.font(NORMAL).fontSize(8).fillColor(CINZA);
  for (const coluna of COLUNAS) {
    const titulo = paraFonteDoPdf(coluna.titulo);
    if (coluna.chave === "produto") escrever(doc, titulo, x + RESPIRO, y + 3);
    else if (titulo) centrado(doc, titulo, x, y + 3, coluna.largura);
    x += coluna.largura;
  }
}

function linhaDaTabela(doc, linha, y, foto) {
  let x = MARGEM;
  for (const coluna of COLUNAS) {
    const dentro = coluna.largura - RESPIRO * 2;
    if (coluna.chave === "feito") {
      // O quadradinho para riscar a caneta.
      doc.lineWidth(1).strokeColor(PRETO).rect(x + (coluna.largura - QUADRADINHO) / 2, y + (ALTURA_DA_LINHA - QUADRADINHO) / 2, QUADRADINHO, QUADRADINHO).stroke();
    } else if (coluna.chave === "foto") {
      if (foto) {
        try {
          doc.image(foto, x + (coluna.largura - FOTO) / 2, y + (ALTURA_DA_LINHA - FOTO) / 2, { fit: [FOTO, FOTO], align: "center", valign: "center" });
        } catch {
          // Foto ilegivel: o quadrinho fica em branco.
        }
      }
    } else if (coluna.chave === "quantidade") {
      const texto = String(linha.quantidade ?? "");
      const tamanho = tamanhoQueCabe(doc, NEGRITO, texto, 14, dentro);
      doc.fillColor(PRETO);
      // Com falta, o numero sobe para o "faltam N" caber embaixo dele.
      centrado(doc, texto, x, y + (ALTURA_DA_LINHA - tamanho) / 2 + 1 - (linha.falta > 0 ? 5 : 0), coluna.largura);
      if (linha.falta > 0) {
        const falta = `faltam ${linha.falta}`;
        tamanhoQueCabe(doc, NEGRITO, falta, 8, dentro, 5);
        centrado(doc, falta, x, y + ALTURA_DA_LINHA - 13, coluna.largura);
      }
    } else if (coluna.chave === "produto") {
      doc.font(NORMAL).fontSize(9.5).fillColor(PRETO);
      const umaLinha = doc.currentLineHeight(true);
      const doTexto = Math.min(doc.heightOfString(linha.titulo || " ", { width: dentro }), umaLinha * 2);
      doc.text(linha.titulo, x + RESPIRO, y + (ALTURA_DA_LINHA - doTexto) / 2 + 1, { width: dentro, height: umaLinha * 2 + 0.5, ellipsis: true });
    } else {
      const texto = String(linha[coluna.chave] ?? "");
      if (texto) {
        const tamanho = tamanhoQueCabe(doc, NEGRITO, texto, 14, dentro);
        doc.fillColor(PRETO);
        centrado(doc, queCabe(doc, texto, dentro), x, y + (ALTURA_DA_LINHA - tamanho) / 2 + 1, coluna.largura);
      }
    }
    x += coluna.largura;
  }
}

function observacoesDoBloco(doc, bloco, y, altura) {
  const caixa = altura - VAO;
  doc.lineWidth(0.75).strokeColor(PRETO).rect(MARGEM, y + VAO, LARGURA, caixa).stroke();
  doc.font(NEGRITO).fontSize(9.5).fillColor(PRETO);
  escrever(doc, paraFonteDoPdf(ROTULO_DA_OBS), MARGEM + RESPIRO, y + VAO + RESPIRO);
  const opcoes = opcoesDaObs(doc);
  doc.fillColor(PRETO).text(bloco.observacoes, MARGEM + RESPIRO, y + VAO + RESPIRO, { ...opcoes, height: caixa - RESPIRO * 2 + FOLGA_DA_ULTIMA_LINHA + 0.5, ellipsis: true });
}

/** O tracejado com a tesoura no meio, entre dois blocos da mesma pagina. */
function corte(doc, y) {
  const meio = MARGEM + LARGURA / 2;
  const VAO_DA_TESOURA = 9;
  doc.lineWidth(0.6).strokeColor(CINZA).dash(3, { space: 3 });
  doc.moveTo(MARGEM, y).lineTo(meio - VAO_DA_TESOURA, y).stroke();
  doc.moveTo(meio + VAO_DA_TESOURA, y).lineTo(MARGEM + LARGURA, y).stroke();
  doc.undash();
  // A tesoura da ZapfDingbats mora no codigo 0x22 (as aspas, no teclado). A fonte nao tem largura para esse nome de letra
  // nas tabelas do pdfkit, entao a posicao e dada a mao (o desenho tem 0,96 do tamanho da letra).
  doc.font("ZapfDingbats").fontSize(11).fillColor(CINZA);
  escrever(doc, '"', meio - 11 * 0.48, y + 3.3);
}

function desenharParte(doc, bloco, parte, fotos) {
  let y = parte.y;
  cabecalhoDoBloco(doc, bloco, y, parte.continuacao);
  y += alturaDoCabecalho(bloco) + VAO;
  const endereco = alturaDoEndereco(doc, bloco);
  if (endereco) {
    enderecoDoBloco(doc, bloco, y, endereco);
    y += endereco + VAO;
  }
  const linhas = bloco.linhas.slice(parte.deLinha, parte.ateLinha + 1);
  const yDaTabela = y;
  titulosDaTabela(doc, y);
  y += ALTURA_DOS_TITULOS;
  doc.lineWidth(0.5).strokeColor(PRETO).moveTo(MARGEM, y).lineTo(MARGEM + LARGURA, y).stroke();
  linhas.forEach((linha, i) => {
    linhaDaTabela(doc, linha, y, linha.produtoId && !linha.servico ? fotos.get(linha.produtoId) ?? null : null);
    y += ALTURA_DA_LINHA;
    if (i < linhas.length - 1) doc.lineWidth(0.5).strokeColor(PRETO).moveTo(MARGEM, y).lineTo(MARGEM + LARGURA, y).stroke();
  });
  riscosDaTabela(doc, yDaTabela, ALTURA_DOS_TITULOS + linhas.length * ALTURA_DA_LINHA);
  if (parte.alturaDaObs) observacoesDoBloco(doc, bloco, y, parte.alturaDaObs);
}

/**
 * @param {{ impressaEm: Date, total: number, blocos: object[] }} folha o retorno de `montarFolha`
 * @param {{ fotos?: Map<string, Buffer|null> }} [extras] a foto de cada produto, ja em JPEG ou PNG pequeno
 * @returns {Promise<Buffer>}
 */
export function pdfDaFolha(folha, { fotos = new Map() } = {}) {
  const paginas = planoDaFolha(folha);
  const blocos = (Array.isArray(folha?.blocos) ? folha.blocos : []).map(blocoParaPdf);
  const mapaDeFotos = fotos instanceof Map ? fotos : new Map(Object.entries(fotos ?? {}));
  return new Promise((resolver, rejeitar) => {
    const doc = novoDocumento({ Title: "Folha de separação", Author: "Sistema Rise" });
    const partes = [];
    doc.on("data", (parte) => partes.push(parte));
    doc.on("end", () => resolver(Buffer.concat(partes)));
    doc.on("error", rejeitar);
    try {
      // Folha sem venda nenhuma ainda e um PDF valido (uma pagina so com a linha do topo).
      const aDesenhar = paginas.length ? paginas : [[]];
      aDesenhar.forEach((pagina, i) => {
        doc.addPage();
        topoDaPagina(doc, { impressaEm: folha?.impressaEm ?? new Date(), total: blocos.length }, i + 1, aDesenhar.length);
        pagina.forEach((parte, posicao) => {
          desenharParte(doc, blocos[parte.indice], parte, mapaDeFotos);
          if (posicao < pagina.length - 1) corte(doc, parte.y + parte.altura + RESPIRO_DO_CORTE);
        });
      });
      doc.end();
    } catch (erro) {
      rejeitar(erro);
    }
  });
}
