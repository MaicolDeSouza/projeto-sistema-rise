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

// (proximos blocos)

console.log(falhas ? `\n${falhas} falha(s).` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
