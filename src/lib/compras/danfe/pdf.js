import bwipjs from "bwip-js";
import PDFDocument from "pdfkit";

import { paraFonteDoPdf } from "@/lib/compras/pdf";
import { formatarCep } from "@/lib/documentos";
import { formatarTelefone } from "@/lib/telefone";

import { lerDanfe } from "./ler";

/**
 * O DANFE (o PDF da nota) montado do XML da NF-e, no desenho do manual da SEFAZ, A4 em pe. Sem o logotipo do fornecedor, que
 * o XML nao traz; a nota da 4hobby leva o dela (`logo`). Nada usa o cursor do pdfkit: a margem do documento e zero e toda posicao e explicita, para a biblioteca
 * nunca abrir pagina sozinha. O "FOLHA 1/3" entra no fim, quando se sabe o total.
 */

const PAGINA = { largura: 595.28, altura: 841.89 };
const MARGEM = 20;
const LARGURA = PAGINA.largura - MARGEM * 2;
const FIM = PAGINA.altura - MARGEM - 8;
const NORMAL = "Helvetica";
const NEGRITO = "Helvetica-Bold";
const ALTURA = 22;
const CORPO_DO_ITEM = 6;
const LINHA_DO_ITEM = 7;
const CORPO_DOS_DADOS = 6.5;
const LINHA_DOS_DADOS = 7.6;
const LARGURA_DO_LOGO = 80;
const LARGURA_DO_FISCO = 170;
const LARGURA_DOS_DADOS = LARGURA - LARGURA_DO_FISCO;

const MODALIDADE = { 0: "0 - Remetente (CIF)", 1: "1 - Destinatário (FOB)", 2: "2 - Terceiros", 3: "3 - Próprio remetente", 4: "4 - Próprio destinatário", 9: "9 - Sem frete" };

const COLUNAS = (() => {
  const fixas = [
    { chave: "codigo", titulo: "CÓDIGO", largura: 50 },
    { chave: "nome", titulo: "DESCRIÇÃO DO PRODUTO / SERVIÇO", largura: 0 },
    { chave: "ncm", titulo: "NCM/SH", largura: 34, alinhar: "center" },
    { chave: "cst", titulo: "CST", largura: 20, alinhar: "center" },
    { chave: "cfop", titulo: "CFOP", largura: 20, alinhar: "center" },
    { chave: "unidade", titulo: "UN", largura: 20, alinhar: "center" },
    { chave: "quantidade", titulo: "QUANT.", largura: 34, alinhar: "right" },
    { chave: "valorUnitario", titulo: "V. UNIT.", largura: 40, alinhar: "right" },
    { chave: "total", titulo: "V. TOTAL", largura: 38, alinhar: "right" },
    { chave: "baseIcms", titulo: "BC ICMS", largura: 36, alinhar: "right" },
    { chave: "valorIcms", titulo: "V. ICMS", largura: 32, alinhar: "right" },
    { chave: "valorIpi", titulo: "V. IPI", largura: 30, alinhar: "right" },
    { chave: "aliquotaIcms", titulo: "% ICMS", largura: 25, alinhar: "right" },
    { chave: "aliquotaIpi", titulo: "% IPI", largura: 22, alinhar: "right" },
  ];
  const ocupada = fixas.reduce((soma, coluna) => soma + coluna.largura, 0);
  let x = MARGEM;
  return fixas.map((coluna) => {
    const pronta = { ...coluna, largura: coluna.largura || LARGURA - ocupada, x };
    x += pronta.largura;
    return pronta;
  });
})();

// O "º" e o "ª" existem na fonte, mas o `paraFonteDoPdf` os trocaria por letra comum ("No 123").
const texto = (valor) => String(valor ?? "").split(/([ºª])/).map((parte) => (/^[ºª]$/.test(parte) ? parte : paraFonteDoPdf(parte))).join("").replace(/\s+/g, " ").trim();
const decimais = (valor, minimo = 2, maximo = minimo) => (valor === null || valor === undefined ? "" : valor.toLocaleString("pt-BR", { minimumFractionDigits: minimo, maximumFractionDigits: maximo }));

// A data e a hora como o fornecedor as escreveu, sem trocar de fuso.
const diaDe = (iso) => /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? "")?.slice(1).reverse().join("/") ?? "";
const horaDe = (iso) => /T(\d{2}:\d{2}:\d{2})/.exec(iso ?? "")?.[1] ?? "";

/** CNPJ (tambem o alfanumerico) ou CPF com a pontuacao; outra coisa volta como veio. */
function documentoFormatado(valor) {
  const d = String(valor ?? "");
  if (d.length === 14) return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`;
  if (d.length === 11) return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
  return d;
}

const numeroDaNota = (numero) => String(numero ?? "").padStart(9, "0").replace(/(\d{3})(?=\d)/g, "$1.");

/** Quebra em linhas que cabem na largura, na fonte que esta ligada; palavra maior que a linha e partida. */
function quebrar(doc, valor, largura) {
  const linhas = [];
  let linha = "";
  const cabe = (trecho) => doc.widthOfString(trecho) <= largura;
  for (let palavra of texto(valor).split(" ").filter(Boolean)) {
    if (linha && cabe(`${linha} ${palavra}`)) {
      linha += ` ${palavra}`;
      continue;
    }
    if (linha) linhas.push(linha);
    while (!cabe(palavra)) {
      let corte = palavra.length - 1;
      while (corte > 1 && !cabe(palavra.slice(0, corte))) corte--;
      linhas.push(palavra.slice(0, corte));
      palavra = palavra.slice(corte);
    }
    linha = palavra;
  }
  if (linha) linhas.push(linha);
  return linhas;
}

function escrever(doc, valor, x, y, largura, alinhar = "left") {
  const sobra = largura - doc.widthOfString(valor);
  doc.text(valor, alinhar === "right" ? x + sobra : alinhar === "center" ? x + sobra / 2 : x, y, { lineBreak: false });
}

/** Uma linha so: a letra diminui ate caber e, no fim, o texto e cortado com reticencias. */
function escreverQueCabe(doc, valor, x, y, largura, { alinhar, corpo = 8, menor = 5, fonte = NORMAL } = {}) {
  let pronto = texto(valor);
  doc.font(fonte).fontSize(corpo);
  for (let tamanho = corpo; doc.widthOfString(pronto) > largura && tamanho > menor; tamanho -= 0.5) doc.fontSize(tamanho - 0.5);
  if (doc.widthOfString(pronto) > largura) {
    while (pronto && doc.widthOfString(`${pronto}...`) > largura) pronto = pronto.slice(0, -1);
    pronto += "...";
  }
  escrever(doc, pronto, x, y, largura, alinhar);
}

function caixa(doc, x, y, largura, altura) {
  doc.lineWidth(0.5).rect(x, y, largura, altura).stroke("#000000");
  doc.fillColor("#000000");
}

function campo(doc, x, y, largura, rotulo, valor, { altura = ALTURA, ...opcoes } = {}) {
  caixa(doc, x, y, largura, altura);
  escreverQueCabe(doc, rotulo, x + 2, y + 2.5, largura - 4, { corpo: 5, menor: 4 });
  escreverQueCabe(doc, valor, x + 3, y + 10.5, largura - 6, opcoes);
}

/** Uma linha de campos `[rotulo, valor, largura, opcoes]`; largura 0 fica com o que sobra. Devolve o y de baixo. */
function linhaDeCampos(doc, y, campos) {
  const livre = LARGURA - campos.reduce((soma, [, , largura]) => soma + largura, 0);
  let x = MARGEM;
  for (const [rotulo, valor, largura, opcoes] of campos) {
    campo(doc, x, y, largura || livre, rotulo, valor, opcoes);
    x += largura || livre;
  }
  return y + ALTURA;
}

function titulo(doc, y, valor) {
  doc.font(NEGRITO).fontSize(6);
  escrever(doc, valor, MARGEM, y + 3, LARGURA);
  return y + 11;
}

/** Code 128 em vetor (barra borrada nao e lida), com a zona de silencio dos dois lados. */
function barras(doc, valor, x, y, largura, altura) {
  const [codigo] = bwipjs.raw({ bcid: "code128", text: valor });
  const modulo = largura / (codigo.sbs.reduce((soma, m) => soma + m, 0) + 20);
  let cursor = x + 10 * modulo;
  codigo.sbs.forEach((m, i) => {
    if (i % 2 === 0) doc.rect(cursor, y, m * modulo, altura).fill("#000000");
    cursor += m * modulo;
  });
}

function canhoto(doc, nota) {
  const largura = LARGURA - 100;
  caixa(doc, MARGEM, MARGEM, largura, 18);
  escreverQueCabe(doc, `RECEBEMOS DE ${nota.emitente.nome ?? ""} OS PRODUTOS E/OU SERVIÇOS CONSTANTES DA NOTA FISCAL ELETRÔNICA INDICADA AO LADO`, MARGEM + 3, MARGEM + 6, largura - 6, { corpo: 6.5, menor: 4.5 });
  campo(doc, MARGEM, MARGEM + 18, 110, "DATA DE RECEBIMENTO", "");
  campo(doc, MARGEM + 110, MARGEM + 18, largura - 110, "IDENTIFICAÇÃO E ASSINATURA DO RECEBEDOR", "");
  const x = MARGEM + largura;
  caixa(doc, x, MARGEM, 100, 40);
  escreverQueCabe(doc, "NF-e", x, MARGEM + 5, 100, { alinhar: "center", corpo: 10, fonte: NEGRITO });
  escreverQueCabe(doc, `Nº ${numeroDaNota(nota.numero)}`, x, MARGEM + 17, 100, { alinhar: "center", corpo: 9, fonte: NEGRITO });
  escreverQueCabe(doc, `Série ${nota.serie ?? ""}`, x, MARGEM + 28, 100, { alinhar: "center", fonte: NEGRITO });
  doc.dash(3, { space: 2 }).moveTo(MARGEM, MARGEM + 45).lineTo(MARGEM + LARGURA, MARGEM + 45).stroke().undash();
  return MARGEM + 50;
}

/** O topo que se repete em toda folha. Devolve o y de baixo e onde o "FOLHA" sera escrito. */
function cabecalho(doc, nota, y, logo) {
  const { emitente } = nota;
  const altura = 84;
  const [doEmitente, doMeio] = [230, 90];
  const daChave = LARGURA - doEmitente - doMeio;

  caixa(doc, MARGEM, y, doEmitente, altura);
  if (logo) doc.image(logo, MARGEM + 6, y + 6, { fit: [LARGURA_DO_LOGO, altura - 12], align: "center", valign: "center" });
  const doLogo = logo ? LARGURA_DO_LOGO + 6 : 0;
  const [xDoTexto, doTexto] = [MARGEM + 6 + doLogo, doEmitente - 12 - doLogo];
  doc.font(NEGRITO).fontSize(11);
  const nome = quebrar(doc, emitente.nome, doTexto).slice(0, 3);
  let linha = y + 10;
  for (const parte of nome) {
    escreverQueCabe(doc, parte, xDoTexto, linha, doTexto, { alinhar: "center", corpo: 11, fonte: NEGRITO });
    linha += 13;
  }
  linha += 2;
  const contato = [emitente.logradouro, [emitente.bairro, [emitente.municipio, emitente.uf].filter(Boolean).join("/")].filter(Boolean).join(" - "), [emitente.cep && `CEP ${formatarCep(emitente.cep)}`, emitente.telefone && `Fone ${formatarTelefone(emitente.telefone)}`].filter(Boolean).join(" - ")];
  for (const parte of contato.filter(Boolean)) {
    escreverQueCabe(doc, parte, xDoTexto, linha, doTexto, { alinhar: "center", corpo: 7.5 });
    linha += 10;
  }

  const meio = MARGEM + doEmitente;
  caixa(doc, meio, y, doMeio, altura);
  escreverQueCabe(doc, "DANFE", meio, y + 4, doMeio, { alinhar: "center", corpo: 13, fonte: NEGRITO });
  escreverQueCabe(doc, "Documento Auxiliar da", meio, y + 18, doMeio, { alinhar: "center", corpo: 6 });
  escreverQueCabe(doc, "Nota Fiscal Eletrônica", meio, y + 25, doMeio, { alinhar: "center", corpo: 6 });
  escreverQueCabe(doc, "0 - ENTRADA", meio + 8, y + 36, 50, { corpo: 6.5 });
  escreverQueCabe(doc, "1 - SAÍDA", meio + 8, y + 44, 50, { corpo: 6.5 });
  caixa(doc, meio + 62, y + 35, 16, 16);
  escreverQueCabe(doc, nota.entrada ? "0" : "1", meio + 62, y + 39, 16, { alinhar: "center", corpo: 9, fonte: NEGRITO });
  escreverQueCabe(doc, `Nº ${numeroDaNota(nota.numero)}`, meio, y + 55, doMeio, { alinhar: "center", fonte: NEGRITO });
  escreverQueCabe(doc, `SÉRIE ${nota.serie ?? ""}`, meio, y + 64, doMeio, { alinhar: "center", corpo: 7.5, fonte: NEGRITO });
  const folha = { x: meio, y: y + 73, largura: doMeio };

  const direita = meio + doMeio;
  caixa(doc, direita, y, daChave, 36);
  if (nota.chave) barras(doc, nota.chave, direita, y + 4, daChave, 28);
  campo(doc, direita, y + 36, daChave, "CHAVE DE ACESSO", (nota.chave ?? "").replace(/(.{4})(?=.)/g, "$1 "), { alinhar: "center", fonte: NEGRITO });
  caixa(doc, direita, y + 36 + ALTURA, daChave, altura - 36 - ALTURA);
  escreverQueCabe(doc, "Consulta de autenticidade no portal nacional da NF-e", direita + 3, y + 63, daChave - 6, { alinhar: "center", corpo: 7 });
  escreverQueCabe(doc, "www.nfe.fazenda.gov.br/portal ou no site da Sefaz autorizadora", direita + 3, y + 72, daChave - 6, { alinhar: "center", corpo: 7 });

  let abaixo = y + altura;
  const autorizada = nota.protocolo ? `${nota.protocolo.numero} - ${diaDe(nota.protocolo.em)} ${horaDe(nota.protocolo.em)}` : "XML sem o protocolo de autorização";
  abaixo = linhaDeCampos(doc, abaixo, [["NATUREZA DA OPERAÇÃO", nota.natureza, 0], ["PROTOCOLO DE AUTORIZAÇÃO DE USO", autorizada, daChave, { alinhar: "center" }]]);
  abaixo = linhaDeCampos(doc, abaixo, [["INSCRIÇÃO ESTADUAL", emitente.ie, 185], ["INSCRIÇÃO ESTADUAL DO SUBST. TRIBUTÁRIO", emitente.iest, 185], ["CNPJ / CPF", documentoFormatado(emitente.documento), 0]]);
  return { y: abaixo, folha };
}

function destinatario(doc, nota, inicio) {
  const d = nota.destinatario;
  let y = titulo(doc, inicio, "DESTINATÁRIO / REMETENTE");
  y = linhaDeCampos(doc, y, [["NOME / RAZÃO SOCIAL", d.nome, 0], ["CNPJ / CPF", documentoFormatado(d.documento), 120], ["DATA DA EMISSÃO", diaDe(nota.emissao), 80, { alinhar: "center" }]]);
  y = linhaDeCampos(doc, y, [["ENDEREÇO", d.logradouro, 0], ["BAIRRO / DISTRITO", d.bairro, 130], ["CEP", formatarCep(d.cep), 60], ["DATA DA SAÍDA / ENTRADA", diaDe(nota.saida), 80, { alinhar: "center" }]]);
  return linhaDeCampos(doc, y, [["MUNICÍPIO", d.municipio, 0], ["UF", d.uf, 30, { alinhar: "center" }], ["FONE / FAX", formatarTelefone(d.telefone), 110], ["INSCRIÇÃO ESTADUAL", d.ie, 120], ["HORA DA SAÍDA", horaDe(nota.saida), 80, { alinhar: "center" }]]);
}

/** A fatura e as parcelas, quando a nota as traz: cinco por linha. */
function cobranca(doc, nota, inicio) {
  const { fatura, duplicatas } = nota;
  if (!fatura && duplicatas.length === 0) return inicio;
  let y = titulo(doc, inicio, "FATURA / DUPLICATAS");
  if (fatura) y = linhaDeCampos(doc, y, [["NÚMERO DA FATURA", fatura.numero, 0], ["VALOR ORIGINAL", decimais(fatura.original), 120, { alinhar: "right" }], ["DESCONTO", decimais(fatura.desconto), 120, { alinhar: "right" }], ["VALOR LÍQUIDO", decimais(fatura.liquido), 120, { alinhar: "right" }]]);
  const largura = LARGURA / 5;
  duplicatas.forEach((dup, i) => campo(doc, MARGEM + (i % 5) * largura, y + Math.floor(i / 5) * ALTURA, largura, `PARCELA ${dup.numero ?? i + 1} - VENC. ${diaDe(dup.vencimento)}`, decimais(dup.valor), { alinhar: "right" }));
  return y + Math.ceil(duplicatas.length / 5) * ALTURA;
}

function impostos(doc, nota, inicio) {
  const v = nota.valores;
  const direita = { alinhar: "right" };
  const valor = (rotulo, quanto, largura = LARGURA / 6, opcoes = direita) => [rotulo, decimais(quanto), largura, opcoes];
  let y = titulo(doc, inicio, "CÁLCULO DO IMPOSTO");
  y = linhaDeCampos(doc, y, [valor("BASE DE CÁLC. DO ICMS", v.vBC), valor("VALOR DO ICMS", v.vICMS), valor("BASE DE CÁLC. ICMS S.T.", v.vBCST), valor("VALOR DO ICMS SUBST.", v.vST), valor("V. APROX. DOS TRIBUTOS", v.vTotTrib), valor("V. TOTAL DOS PRODUTOS", v.vProd)]);
  return linhaDeCampos(doc, y, [valor("VALOR DO FRETE", v.vFrete), valor("VALOR DO SEGURO", v.vSeg), valor("DESCONTO", v.vDesc), valor("OUTRAS DESPESAS", v.vOutro), valor("VALOR TOTAL DO IPI", v.vIPI), valor("V. TOTAL DA NOTA", v.vNF, LARGURA / 6, { ...direita, fonte: NEGRITO })]);
}

function transporte(doc, nota, inicio) {
  const t = nota.transporte;
  const v = nota.volumes;
  let y = titulo(doc, inicio, "TRANSPORTADOR / VOLUMES TRANSPORTADOS");
  y = linhaDeCampos(doc, y, [["NOME / RAZÃO SOCIAL", t.nome, 0], ["FRETE POR CONTA", MODALIDADE[t.modalidade] ?? t.modalidade, 105], ["CÓDIGO ANTT", t.antt, 60], ["PLACA", t.placa, 55], ["UF", t.ufDaPlaca, 25], ["CNPJ / CPF", documentoFormatado(t.documento), 100]]);
  y = linhaDeCampos(doc, y, [["ENDEREÇO", t.endereco, 0], ["MUNICÍPIO", t.municipio, 160], ["UF", t.uf, 25], ["INSCRIÇÃO ESTADUAL", t.ie, 100]]);
  const direita = { alinhar: "right" };
  return linhaDeCampos(doc, y, [["QUANTIDADE", decimais(v.quantidade, 0, 3), 70, direita], ["ESPÉCIE", v.especie, 0], ["MARCA", v.marca, 100], ["NUMERAÇÃO", v.numeracao, 100], ["PESO BRUTO (kg)", decimais(v.pesoBruto, 3), 85, direita], ["PESO LÍQUIDO (kg)", decimais(v.pesoLiquido, 3), 85, direita]]);
}

const ALTURA_DO_TITULO_DA_TABELA = 12;

function tituloDaTabela(doc, inicio) {
  const y = titulo(doc, inicio, "DADOS DOS PRODUTOS / SERVIÇOS");
  for (const coluna of COLUNAS) {
    caixa(doc, coluna.x, y, coluna.largura, ALTURA_DO_TITULO_DA_TABELA);
    escreverQueCabe(doc, coluna.titulo, coluna.x + 1, y + 4, coluna.largura - 2, { alinhar: "center", corpo: 5, menor: 4 });
  }
  return y + ALTURA_DO_TITULO_DA_TABELA;
}

/** As celulas do item ja quebradas em linhas. O valor unitario leva ate 10 casas, como a nota permite. */
function celulasDoItem(doc, item) {
  const valores = {
    ...item,
    quantidade: decimais(item.quantidade, 0, 4),
    valorUnitario: decimais(item.valorUnitario, 2, 10),
    ...Object.fromEntries(["total", "baseIcms", "valorIcms", "aliquotaIcms", "valorIpi", "aliquotaIpi"].map((chave) => [chave, decimais(item[chave])])),
  };
  doc.font(NORMAL).fontSize(CORPO_DO_ITEM);
  return COLUNAS.map((coluna) => {
    const linhas = quebrar(doc, valores[coluna.chave], coluna.largura - 4);
    return coluna.chave === "nome" ? [...linhas, ...quebrar(doc, item.complemento, coluna.largura - 4)] : linhas;
  });
}

function linhasDosDados(doc, nota) {
  const reforma = nota.ibs || nota.cbs ? `Valor do IBS: R$${decimais(nota.ibs ?? 0)} - Valor da CBS: R$${decimais(nota.cbs ?? 0)}` : null;
  doc.font(NORMAL).fontSize(CORPO_DOS_DADOS);
  const quebradas = (partes, largura) => partes.filter(Boolean).flatMap((parte) => quebrar(doc, parte, largura - 6));
  return { complementares: quebradas([...nota.complementares, reforma], LARGURA_DOS_DADOS), fisco: quebradas([nota.fisco], LARGURA_DO_FISCO) };
}

const alturaDosDados = (linhas) => 12 + linhas * LINHA_DOS_DADOS + 4;

function dadosAdicionais(doc, inicio, altura, { complementares, fisco }, continua) {
  const y = titulo(doc, inicio, continua ? "DADOS ADICIONAIS (CONTINUAÇÃO)" : "DADOS ADICIONAIS");
  const coluna = (x, largura, rotulo, linhas) => {
    caixa(doc, x, y, largura, altura);
    escreverQueCabe(doc, rotulo, x + 2, y + 2.5, largura - 4, { corpo: 5 });
    doc.font(NORMAL).fontSize(CORPO_DOS_DADOS);
    linhas.forEach((linha, i) => escrever(doc, linha, x + 3, y + 11 + i * LINHA_DOS_DADOS, largura - 6));
  };
  coluna(MARGEM, LARGURA_DOS_DADOS, "INFORMAÇÕES COMPLEMENTARES", complementares);
  coluna(MARGEM + LARGURA_DOS_DADOS, LARGURA_DO_FISCO, "RESERVADO AO FISCO", fisco);
}

/** O aviso atravessado na folha, claro o bastante para a nota continuar legivel. */
function carimbo(doc, aviso) {
  doc.save().rotate(-45, { origin: [PAGINA.largura / 2, PAGINA.altura / 2] }).font(NEGRITO).fontSize(58).fillColor("#dc2626").fillOpacity(0.18);
  escrever(doc, aviso, 0, PAGINA.altura / 2 - 29, PAGINA.largura, "center");
  doc.restore();
}

/**
 * @param {string} xml O XML da NF-e.
 * @param {{ cancelada?: boolean, logo?: Buffer|null }} [opcoes] `cancelada` vem do Rise: o XML da nota nao muda quando ela e
 *   cancelada. `logo` (PNG ou JPEG) e o do EMITENTE: so a nota que a 4hobby emitiu o recebe.
 * @returns {Promise<{ numero: string, bytes: Buffer, folhas: number } | null>} null quando nao e uma NF-e modelo 55.
 */
export async function danfeEmPdf(xml, { cancelada = false, logo = null } = {}) {
  const nota = lerDanfe(xml);
  if (!nota) return null;
  const doc = new PDFDocument({ size: "A4", margin: 0, bufferPages: true, info: { Title: paraFonteDoPdf(`DANFE NF ${nota.numero} - ${nota.emitente.nome ?? ""}`) } });
  const pedacos = [];
  const pronto = new Promise((resolve, reject) => {
    doc.on("data", (pedaco) => pedacos.push(pedaco));
    doc.on("end", () => resolve(Buffer.concat(pedacos)));
    doc.on("error", reject);
  });

  // Aberto uma vez so: passar os bytes a cada folha repetiria a imagem no arquivo. Logo ilegivel nao derruba a nota.
  let imagemDoLogo = null;
  try {
    if (logo) imagemDoLogo = doc.openImage(logo);
  } catch {
    imagemDoLogo = null;
  }

  const lugares = [];
  const novaFolha = (y) => {
    const topo = cabecalho(doc, nota, y, imagemDoLogo);
    lugares.push(topo.folha);
    return topo.y;
  };
  let y = novaFolha(canhoto(doc, nota));
  for (const parte of [destinatario, cobranca, impostos, transporte]) y = parte(doc, nota, y);

  // Os dados adicionais ficam no pe da 1a folha; o texto que nao couber nos 150 pontos continua depois dos itens.
  const dados = linhasDosDados(doc, nota);
  const cabem = Math.min(18, Math.max(6, dados.complementares.length, dados.fisco.length));
  const alturaDoPe = alturaDosDados(cabem);
  const inicioDoPe = FIM - alturaDoPe - 11;
  dadosAdicionais(doc, inicioDoPe, alturaDoPe, { complementares: dados.complementares.slice(0, cabem), fisco: dados.fisco.slice(0, cabem) });

  let limite = inicioDoPe - 2;
  y = tituloDaTabela(doc, y);
  let topoDaTabela = y;
  const fecharTabela = () => COLUNAS.forEach((coluna) => caixa(doc, coluna.x, topoDaTabela, coluna.largura, limite - topoDaTabela));
  const abrirFolha = () => {
    doc.addPage();
    limite = FIM;
    return novaFolha(MARGEM);
  };
  nota.itens.forEach((item, indice) => {
    const celulas = celulasDoItem(doc, item);
    const altura = Math.max(...celulas.map((linhas) => linhas.length)) * LINHA_DO_ITEM + 4;
    if (y + altura > limite) {
      fecharTabela();
      y = tituloDaTabela(doc, abrirFolha());
      topoDaTabela = y;
    } else if (indice > 0) {
      doc.lineWidth(0.25).dash(1, { space: 1 }).moveTo(MARGEM, y).lineTo(MARGEM + LARGURA, y).stroke().undash();
    }
    doc.font(NORMAL).fontSize(CORPO_DO_ITEM).fillColor("#000000");
    celulas.forEach((linhas, c) => linhas.forEach((linha, i) => escrever(doc, linha, COLUNAS[c].x + 2, y + 3 + i * LINHA_DO_ITEM, COLUNAS[c].largura - 4, COLUNAS[c].alinhar)));
    y += altura;
  });
  // Nas folhas seguintes a tabela acaba no ultimo item: o que sobra dela pode levar o resto do texto.
  if (lugares.length > 1) limite = y;
  fecharTabela();

  let resto = { complementares: dados.complementares.slice(cabem), fisco: dados.fisco.slice(cabem) };
  if (lugares.length === 1) y = FIM;
  while (resto.complementares.length || resto.fisco.length) {
    if (y + 11 + alturaDosDados(3) > FIM) y = abrirFolha();
    const linhas = Math.min(Math.max(resto.complementares.length, resto.fisco.length), Math.floor((FIM - y - 11 - 16) / LINHA_DOS_DADOS));
    dadosAdicionais(doc, y, alturaDosDados(linhas), { complementares: resto.complementares.slice(0, linhas), fisco: resto.fisco.slice(0, linhas) }, true);
    resto = { complementares: resto.complementares.slice(linhas), fisco: resto.fisco.slice(linhas) };
    y = FIM;
  }

  const aviso = cancelada ? "NOTA CANCELADA" : nota.homologacao ? "SEM VALOR FISCAL" : null;
  lugares.forEach((folha, i) => {
    doc.switchToPage(i);
    escreverQueCabe(doc, `FOLHA ${i + 1}/${lugares.length}`, folha.x, folha.y, folha.largura, { alinhar: "center", corpo: 7.5, fonte: NEGRITO });
    escreverQueCabe(doc, "Impresso pelo Rise a partir do XML da nota.", MARGEM, FIM + 3, LARGURA, { corpo: 5.5 });
    if (aviso) carimbo(doc, aviso);
  });
  doc.end();
  return { numero: nota.numero, bytes: await pronto, folhas: lugares.length };
}

/** A resposta das rotas: abre no navegador, com o nome da nota. */
export function respostaDoDanfe(danfe) {
  if (!danfe) return new Response("Esta nota não tem PDF: o XML não é de uma NF-e.", { status: 422, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  const nome = `DANFE NF ${String(danfe.numero ?? "").replace(/\D/g, "")}.pdf`;
  return new Response(danfe.bytes, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Length": String(danfe.bytes.length),
      "Content-Disposition": `inline; filename="${nome}"`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    },
  });
}
