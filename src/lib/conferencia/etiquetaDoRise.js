import bwipjs from "bwip-js";
import PDFDocument from "pdfkit";

import { canalPorId } from "@/lib/canais";
import { formatarCep } from "@/lib/documentos";
import { codigoDaVenda } from "@/lib/pedidos/folha/dados";
import { NOTA_AUTORIZADA } from "@/lib/conferencia/passos";
import { formatarTelefone } from "@/lib/telefone";

/**
 * A etiqueta do Rise, 10x15, para a venda que vai de motoboy ou e retirada na loja (entrega 3a, Task 6): nao ha etiqueta de
 * transportadora, entao o Rise imprime a sua. Ela nao leva preco nem custo (o motoboy e o balcao nao precisam). O desenho e
 * puro (dados -> PDF) para o teste conferir sem rota; quem le o banco e baixa a etiqueta do estoque e `paraImprimir.js`.
 */

const TITULOS = { MOTOBOY: "MOTOBOY", RETIRADA: "RETIRAR NA LOJA" };

const texto = (valor) => {
  const limpo = String(valor ?? "").trim().replace(/\s+/g, " ");
  return limpo || null;
};

/** "Rua A, 1, ap 2" e "Caxias do Sul/RS": o bairro entra no meio quando existe. */
function linhasDoEndereco(endereco) {
  const e = endereco && typeof endereco === "object" ? endereco : {};
  const rua = [texto(e.endereco), texto(e.numero), texto(e.complemento)].filter(Boolean).join(", ");
  const cidade = [texto(e.cidade), texto(e.uf)].filter(Boolean).join("/");
  return [rua, texto(e.bairro), cidade].filter(Boolean);
}

/**
 * O que vai na etiqueta, ou null quando a venda nao e de motoboy nem retirada. `conferencia.comoVai` ja vem resolvido (a
 * escolha da pessoa ou a sugestao). Retirada nao leva endereco nem CEP; a nota so entra autorizada e com chave de 44 digitos.
 */
export function dadosDaEtiquetaDoRise({ pedido, conferencia }) {
  const titulo = TITULOS[conferencia?.comoVai];
  if (!titulo || !pedido) return null;
  const motoboy = conferencia.comoVai === "MOTOBOY";
  const endereco = pedido.enderecoDeEntrega && typeof pedido.enderecoDeEntrega === "object" ? pedido.enderecoDeEntrega : {};
  const linhas = linhasDoEndereco(endereco);
  const nf = pedido.nf;
  const chave = String(nf?.chave ?? "");
  const nota = nf && NOTA_AUTORIZADA.has(String(nf.status ?? "").toLowerCase()) && /^\d{44}$/.test(chave) ? { numero: String(nf.numero ?? ""), chave } : null;
  return {
    titulo,
    venda: `Venda ${pedido.numeroDaVenda}`,
    canal: canalPorId(pedido.canal)?.nome ?? null,
    cliente: texto(endereco.nome) ?? texto(pedido.nomeDoComprador) ?? "",
    telefone: texto(pedido.telefoneDoComprador) ? formatarTelefone(pedido.telefoneDoComprador) : null,
    ...(motoboy && linhas.length ? { endereco: linhas } : {}),
    ...(motoboy && texto(endereco.cep) ? { cep: formatarCep(endereco.cep) } : {}),
    ...(texto(pedido.observacoes) ? { observacoes: texto(pedido.observacoes) } : {}),
    codigoDaVenda: codigoDaVenda(pedido.numeroDaVenda),
    ...(nota ? { nota } : {}),
  };
}

// 100 x 150 mm em pontos do PDF.
const LARGURA = 283;
const ALTURA = 425;
const MARGEM = 12;
const UTIL = LARGURA - MARGEM * 2;
const NORMAL = "Helvetica";
const NEGRITO = "Helvetica-Bold";

/** Code 128 em vetor (barra reduzida de imagem sai borrada), centrado na largura dada. */
function barras(doc, valor, x, y, largura, altura) {
  const [codigo] = bwipjs.raw({ bcid: "code128", text: valor });
  const modulos = codigo.sbs.reduce((soma, m) => soma + m, 0);
  const SILENCIO = 10;
  const modulo = largura / (modulos + SILENCIO * 2);
  let cursor = x + SILENCIO * modulo;
  doc.fillColor("#000000");
  codigo.sbs.forEach((m, i) => {
    if (i % 2 === 0) doc.rect(cursor, y, m * modulo, altura).fill();
    cursor += m * modulo;
  });
}

/** O maior tamanho de letra, ate `maximo`, em que o texto cabe na largura. */
function tamanhoQueCabe(doc, valor, fonte, maximo, largura) {
  let tamanho = maximo;
  doc.font(fonte);
  while (tamanho > 8 && doc.fontSize(tamanho).widthOfString(valor) > largura) tamanho -= 1;
  return tamanho;
}

/**
 * O PDF de uma pagina 100x150 mm. Topo: o titulo em letra de ~22 mm num bloco preto; depois a venda, o CEP em destaque (so
 * motoboy), o destinatario, as observacoes, as barras do codigo da venda (o leitor da conferencia le "PV311") e, quando ha
 * nota, a chave em Code 128 com o numero em texto.
 * @returns {Promise<Buffer>}
 */
export async function pdfDaEtiquetaDoRise(dados) {
  const doc = new PDFDocument({ size: [LARGURA, ALTURA], margin: 0, autoFirstPage: false });
  const pedacos = [];
  const pronto = new Promise((resolve, reject) => {
    doc.on("data", (pedaco) => pedacos.push(pedaco));
    doc.on("end", () => resolve(Buffer.concat(pedacos)));
    doc.on("error", reject);
  });
  doc.addPage({ size: [LARGURA, ALTURA], margin: 0 });

  // Titulo: 22 mm = 62 pt de letra, reduzida so o necessario para "RETIRAR NA LOJA" caber na largura.
  const ALTURA_DO_TITULO = 74;
  doc.rect(MARGEM, MARGEM, UTIL, ALTURA_DO_TITULO).fill("#000000");
  const tamanhoDoTitulo = tamanhoQueCabe(doc, dados.titulo, NEGRITO, 62, UTIL - 12);
  doc.font(NEGRITO).fontSize(tamanhoDoTitulo).fillColor("#ffffff");
  doc.text(dados.titulo, MARGEM, MARGEM + (ALTURA_DO_TITULO - tamanhoDoTitulo * 0.72) / 2 - tamanhoDoTitulo * 0.2, { width: UTIL, align: "center", lineBreak: false });

  let y = MARGEM + ALTURA_DO_TITULO + 8;
  doc.fillColor("#000000").font(NEGRITO).fontSize(18).text(dados.venda, MARGEM, y, { lineBreak: false });
  if (dados.canal) doc.font(NORMAL).fontSize(11).text(dados.canal, MARGEM, y + 5, { width: UTIL, align: "right", lineBreak: false });
  y += 26;

  if (dados.cep) {
    doc.font(NORMAL).fontSize(9).text("CEP", MARGEM, y, { lineBreak: false });
    doc.font(NEGRITO).fontSize(tamanhoQueCabe(doc, dados.cep, NEGRITO, 34, UTIL)).text(dados.cep, MARGEM, y + 8, { width: UTIL, lineBreak: false });
    y += 48;
  }
  if (dados.endereco?.length) {
    doc.font(NEGRITO).fontSize(12);
    for (const linha of dados.endereco) {
      doc.text(linha, MARGEM, y, { width: UTIL, height: 15, ellipsis: true });
      y += 15;
    }
    y += 3;
  }
  if (dados.cliente) {
    doc.font(NEGRITO).fontSize(15).text(dados.cliente, MARGEM, y, { width: UTIL, height: 18, ellipsis: true });
    y += 19;
  }
  if (dados.telefone) {
    doc.font(NORMAL).fontSize(15).text(dados.telefone, MARGEM, y, { width: UTIL, lineBreak: false });
    y += 20;
  }
  if (dados.observacoes) {
    doc.font(NORMAL).fontSize(9).text(`Obs.: ${dados.observacoes}`, MARGEM, y + 2, { width: UTIL, height: 33, ellipsis: true });
  }

  // O rodape cresce de baixo para cima: a chave da nota (quando ha) e, acima dela, o codigo da venda.
  let base = ALTURA - MARGEM;
  if (dados.nota) {
    doc.font(NORMAL).fontSize(9).fillColor("#000000").text(`NF-e ${dados.nota.numero}`, MARGEM, base - 9, { width: UTIL, align: "center", lineBreak: false });
    barras(doc, dados.nota.chave, MARGEM, base - 9 - 4 - 34, UTIL, 34);
    base -= 9 + 4 + 34 + 8;
  }
  doc.font(NEGRITO).fontSize(12).fillColor("#000000").text(dados.codigoDaVenda, MARGEM, base - 12, { width: UTIL, align: "center", lineBreak: false });
  barras(doc, dados.codigoDaVenda, MARGEM, base - 12 - 3 - 40, UTIL, 40);

  doc.end();
  return pronto;
}
