import bwipjs from "bwip-js";

import { codigoVendido } from "@/lib/pedidos/codigo";

/**
 * O codigo do saquinho e o que vai nas barras (spec 2026-12-02-etiquetas-de-estoque-design.md, "O que vai nas barras").
 * O dono pediu que as barras levem o codigo vendido, o lote e o numero do saquinho no lote: `100101_5-3-1`. Hifen e nunca
 * barra: o leitor em teclado ABNT2 troca a barra.
 */

// Ate 44 mm de barras com modulo de 2 pontos a 203 dpi = 352 pontos = 176 modulos (inicio, dados, verificador e parada). Na
// etiqueta de 50 mm sobram 3 mm de cada lado, acima dos 2,5 mm de zona de silencio que o Code 128 pede nesse modulo.
export const LIMITE_DE_MODULOS = 176;

/** `100101_5-3-1`: codigo vendido, lote e numero do saquinho no lote. */
export function codigoDoSaquinho({ codigoVendido: vendido, lote, numero }) {
  return `${vendido}-${lote}-${numero}`;
}

/** Largura do Code 128 em modulos, contada pelo proprio bwip-js (que escolhe os conjuntos A/B/C como a impressao). */
export function modulosCode128(texto) {
  const [simbolo] = bwipjs.raw({ bcid: "code128", text: String(texto) });
  return simbolo.sbs.reduce((soma, largura) => soma + largura, 0);
}

const preencher = (valor, casas) => String(valor).padStart(casas, "0");

/**
 * O texto que vai nas barras. Normal quando cabe; senao a forma compacta so de digitos (SKU de ate 6 digitos, kit, lote e
 * numero em largura fixa: 16 digitos = 8 simbolos no conjunto C); senao `S` + o sequencial do saquinho, o unico caso em
 * que as barras nao trazem as tres informacoes (decisao da spec).
 * @returns {{ texto: string, forma: "normal" | "compacta" | "interno" }}
 */
export function codigoDeBarras({ sku, unidades, lote, numero, sequencial }) {
  const normal = codigoDoSaquinho({ codigoVendido: codigoVendido({ sku, quantidadeDoKit: unidades }), lote, numero });
  if (modulosCode128(normal) <= LIMITE_DE_MODULOS) return { texto: normal, forma: "normal" };
  const cabeCompacta = /^\d{1,6}$/.test(String(sku)) && unidades <= 999 && lote <= 999 && numero <= 9999;
  if (cabeCompacta) {
    return { texto: `${preencher(sku, 6)}${preencher(unidades, 3)}${preencher(lote, 3)}${preencher(numero, 4)}`, forma: "compacta" };
  }
  return { texto: `S${sequencial}`, forma: "interno" };
}

const inteiroPositivo = (texto) => {
  const valor = Number(texto);
  return Number.isInteger(valor) && valor >= 1 ? valor : null;
};

/**
 * O que o leitor devolveu, nas tres formas. A normal e lida de tras para frente: o SKU pode ter hifen (`PL-2303`), entao so
 * os dois ultimos grupos sao lote e numero.
 */
export function lerCodigoBipado(texto) {
  const limpo = String(texto ?? "").trim();
  if (!limpo) return null;

  const interno = /^S(\d+)$/.exec(limpo);
  if (interno) {
    const sequencial = inteiroPositivo(interno[1]);
    return sequencial ? { forma: "interno", sequencial } : null;
  }

  const compacta = /^(\d{6})(\d{3})(\d{3})(\d{4})$/.exec(limpo);
  if (compacta) {
    const [, sku, unidades, lote, numero] = compacta;
    const valores = [inteiroPositivo(unidades), inteiroPositivo(lote), inteiroPositivo(numero)];
    if (valores.includes(null)) return null;
    return { forma: "compacta", sku: String(Number(sku)), unidades: valores[0], lote: valores[1], numero: valores[2] };
  }

  const normal = /^(.+)-(\d+)-(\d+)$/.exec(limpo);
  if (!normal) return null;
  const lote = inteiroPositivo(normal[2]);
  const numero = inteiroPositivo(normal[3]);
  if (!lote || !numero) return null;
  return { forma: "normal", codigoVendido: normal[1], lote, numero };
}

/** `100101_5 = 5un`; produto vendido por outra unidade mostra a dela (`930303_5 = 5m`). */
export function linhaDoCodigoVendido({ sku, unidades, unidadeDoProduto }) {
  const unidade = String(unidadeDoProduto ?? "").trim().toLowerCase();
  return `${codigoVendido({ sku, quantidadeDoKit: unidades })} = ${unidades}${!unidade || unidade === "un" ? "un" : unidade}`;
}

/** `Lote 3 - 1`: lote e numero do saquinho, sem data (o dono pediu para tirar). */
export function linhaDoLote({ lote, numero }) {
  return `Lote ${lote} - ${numero}`;
}

/** O link do QR leva so o produto (pedido do dono: "na loja vendo apenas produto unico"), nunca kit, lote ou saquinho. */
export function linkDoQr(sku, base) {
  return `${String(base ?? "").replace(/\/+$/, "")}/q/${encodeURIComponent(sku)}`;
}
