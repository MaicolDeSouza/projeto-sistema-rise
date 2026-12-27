import { gunzipSync } from "node:zlib";

import { lerXmlDaNfe } from "@/lib/compras/notaFiscalXml";

/**
 * As regras das notas de compra pela SEFAZ (spec 2026-12-26-notas-de-compra-pela-sefaz-design.md). Puras: leem a resposta do
 * NFeDistribuicaoDFe, dizem quando parar e a que pedido a nota pertence. Formatos medidos no piloto de 26/12/2026.
 */

const HORA = 60 * 60 * 1000;
const DIA = 24 * HORA;
/** O fuso da loja nao tem horario de verao: 4h de Brasilia = 7h UTC. */
const QUATRO_DA_MANHA_UTC = 7;

export const TETO_DE_CHAMADAS = 30;
/** A nota do vendedor sai no maximo ate aqui depois da compra (medido: 0 a 2 dias). */
const DIAS_DA_NOTA = 10;
const DIAS_DA_SUGESTAO = 45;

const decodificar = (texto) => texto.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&").trim();

function tag(xml, nome) {
  const achado = new RegExp(`<(?:[\\w-]+:)?${nome}(?:\\s[^>]*)?>([^<]*)<`).exec(xml ?? "");
  return achado ? decodificar(achado[1]) || null : null;
}

const digitos = (texto) => String(texto ?? "").replace(/\D/g, "");
const emNumero = (texto) => (texto === null || !Number.isFinite(Number(texto)) ? null : Number(texto));
const centavos = (valor) => Math.round(Number(valor) * 100);

/** `{ cStat, motivo, ultNSU, maxNSU, documentos }`, ou null quando nao e uma resposta do servico. */
export function lerResposta(xml) {
  const cStat = tag(xml, "cStat");
  if (!cStat) return null;
  const documentos = [...xml.matchAll(/<docZip\b([^>]*)>([^<]+)</g)].map(([, atributos, conteudo]) => ({
    nsu: /NSU="(\d+)"/.exec(atributos)?.[1] ?? null,
    esquema: /schema="([A-Za-z]+)/.exec(atributos)?.[1] ?? "",
    xml: gunzipSync(Buffer.from(conteudo, "base64")).toString("utf8"),
  }));
  return { cStat: Number(cStat), motivo: tag(xml, "xMotivo"), ultNSU: tag(xml, "ultNSU"), maxNSU: tag(xml, "maxNSU"), documentos };
}

/** A chave: UF 2, AAMM 4, CNPJ do emitente 14, modelo 2, serie 3, numero 9... */
const partesDaChave = (chave) => ({ emitente: chave.slice(6, 20), modelo: chave.slice(20, 22), serie: String(Number(chave.slice(22, 25))), numero: String(Number(chave.slice(25, 34))) });

/** 110111 = cancelamento; 110112 = cancelamento por substituicao. */
const CANCELAMENTOS = new Set(["110111", "110112"]);

function itensDaNota(xml) {
  return [...xml.matchAll(/<det\b[\s\S]*?<\/det>/g)].map(([det]) => ({
    codigo: tag(det, "cProd"),
    nome: tag(det, "xProd"),
    ncm: tag(det, "NCM"),
    quantidade: emNumero(tag(det, "qCom")),
    unidade: tag(det, "uCom"),
    valorUnitario: emNumero(tag(det, "vUnCom")),
    total: emNumero(tag(det, "vProd")),
  }));
}

/** Um documento da fila: a nota de outro emitente, o cancelamento de uma, ou null (o resto da fila nao interessa). */
export function documentoParaNota({ nsu, esquema, xml }, cnpjDaLoja) {
  const chave = tag(xml, "chNFe");
  if (!/^\d{44}$/.test(chave ?? "")) return null;
  const { emitente, modelo, serie, numero } = partesDaChave(chave);
  if (emitente === digitos(cnpjDaLoja) || modelo !== "55") return null;

  if (esquema === "resEvento" || esquema === "procEventoNFe") {
    return CANCELAMENTOS.has(tag(xml, "tpEvento")) ? { tipo: "cancelamento", chave, em: new Date(tag(xml, "dhEvento")) } : null;
  }
  if (esquema === "resNFe") {
    const dados = { chave, nsu, numero, serie, emitenteCnpj: digitos(tag(xml, "CNPJ") ?? tag(xml, "CPF")) || emitente, emitenteNome: tag(xml, "xNome"), emitidaEm: new Date(tag(xml, "dhEmi")), valorTotal: emNumero(tag(xml, "vNF")), xml: null, itens: [], numerosDoML: [] };
    return { tipo: "nota", dados };
  }
  if (esquema === "procNFe") {
    const lida = lerXmlDaNfe(xml);
    if (!lida) return null;
    const numerosDoML = [...new Set([...xml.matchAll(/xPed:\s*(\d{10,20})/gi)].map(([, numeroDaVenda]) => numeroDaVenda))];
    return { tipo: "nota", dados: { ...lida, chave, nsu, xml, itens: itensDaNota(xml), numerosDoML } };
  }
  return null;
}

/** As proximas 4h de Brasilia depois de `agora`. */
export function proximas4h(agora) {
  const quando = new Date(agora);
  quando.setUTCHours(QUATRO_DA_MANHA_UTC, 0, 0, 0);
  return quando > agora ? quando : new Date(quando.getTime() + DIA);
}

/**
 * Seguir lendo ou parar, e quando se pode voltar. Insistir depois do bloqueio (656) recomeca a hora de espera do CNPJ, que
 * vale tambem para os outros programas da loja: por isso qualquer recusa so tenta de novo no dia seguinte.
 */
export function depoisDaResposta({ cStat, ultNSU, maxNSU }, { feitas, agora }) {
  if (cStat === 138 || cStat === 137) {
    const haMais = cStat === 138 && Boolean(ultNSU) && Boolean(maxNSU) && ultNSU < maxNSU;
    if (haMais && feitas < TETO_DE_CHAMADAS) return { seguir: true, bloqueio: false, proximaPermitidaEm: null };
    return { seguir: false, bloqueio: false, proximaPermitidaEm: new Date(agora.getTime() + HORA) };
  }
  return { seguir: false, bloqueio: cStat === 656, proximaPermitidaEm: proximas4h(agora) };
}

const FECHADO = new Set(["CANCELADO"]);
/** O dia em Brasilia, em dias corridos (a hora da nota nao diz nada sobre a da compra). */
const diaEmBrasilia = (data) => Math.floor((new Date(data).getTime() - 3 * HORA) / DIA);

function notaCabeNaCompra(nota, pedido) {
  if (centavos(nota.valorTotal) !== centavos(pedido.total) || !nota.emitidaEm) return false;
  const dias = diaEmBrasilia(nota.emitidaEm) - diaEmBrasilia(pedido.dataDaCompra);
  return dias >= 0 && dias <= DIAS_DA_NOTA;
}

/**
 * O pedido do ML a que a nota pertence com certeza, ou null (ai o dono escolhe).
 * 1. O numero da venda do ML escrito na nota. Com numero, so ele vale: um numero que o Rise nao conhece e uma compra ainda
 *    nao lida, e cair no valor poria a nota no pedido errado.
 * 2. Sem numero: o valor igual, ate 10 dias depois da compra, com UM pedido e UMA nota nessa condicao.
 */
export function comoLigar(nota, pedidosDoML, notasPendentes) {
  const abertos = pedidosDoML.filter((pedido) => !FECHADO.has(pedido.status));
  if (nota.numerosDoML.length > 0) {
    const achados = abertos.filter((pedido) => pedido.compras.some((compra) => nota.numerosDoML.includes(compra)));
    return achados.length === 1 ? { pedidoId: achados[0].id, por: "NUMERO_ML" } : null;
  }
  const achados = abertos.filter((pedido) => !pedido.temNota && notaCabeNaCompra(nota, pedido));
  if (achados.length !== 1) return null;
  const disputam = notasPendentes.filter((outra) => outra.numerosDoML.length === 0 && notaCabeNaCompra(outra, achados[0]));
  return disputam.length === 1 ? { pedidoId: achados[0].id, por: "VALOR" } : null;
}

const raiz = (cnpj) => digitos(cnpj).slice(0, 8);

/** O pedido mais provavel de uma nota de fornecedor, so para a tela propor: valor igual primeiro, depois a data mais perto. */
export function sugerir(nota, pedidos, fornecedores) {
  const donos = new Set(
    fornecedores
      .filter((fornecedor) => (raiz(fornecedor.cnpj) && raiz(fornecedor.cnpj) === raiz(nota.emitenteCnpj)) || fornecedor.outros.includes(digitos(nota.emitenteCnpj)))
      .map((fornecedor) => fornecedor.id),
  );
  if (!nota.emitidaEm) return null;
  const distancia = (pedido) => Math.abs(new Date(pedido.data).getTime() - new Date(nota.emitidaEm).getTime());
  const igual = (pedido) => (centavos(pedido.total) === centavos(nota.valorTotal) ? 0 : 1);
  const candidatos = pedidos
    .filter((pedido) => donos.has(pedido.fornecedorId) && !["RASCUNHO", "CANCELADO"].includes(pedido.status) && distancia(pedido) <= DIAS_DA_SUGESTAO * DIA)
    .sort((a, b) => igual(a) - igual(b) || distancia(a) - distancia(b));
  return candidatos[0]?.id ?? null;
}
