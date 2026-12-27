import "dotenv/config";

/**
 * Le a chave de acesso dos PDFs de nota anexados nos pedidos de compra antes de o Rise ler sozinho (27/12/2026) e liga ao
 * pedido a nota da SEFAZ de cada um, trazendo o XML. Rodar de novo nao muda nada.
 *
 *   node scripts/chave-dos-pdfs-de-nota.js --simular | --confirmo
 */

const { register } = await import("node:module");
const { pathToFileURL } = await import("node:url");
const { readFile } = await import("node:fs/promises");
register(new URL("./resolver-alias.js", import.meta.url), pathToFileURL("./"));

const gravar = process.argv.includes("--confirmo");
if (!gravar && !process.argv.includes("--simular")) {
  console.log("Use --simular ou --confirmo.");
  process.exit(1);
}

const { prisma } = await import("../src/lib/db.js");
const { caminhoDaNotaFiscal } = await import("../src/lib/compras/arquivos.js");
const { chaveNoPdf, dadosDaChave } = await import("../src/lib/compras/chaveNoPdf.js");
const { numeroDoPedido } = await import("../src/lib/compras/regras.js");
const { ligarSozinhas } = await import("../src/lib/compras/sefaz/banco.js");

try {
  const anexos = await prisma.notaFiscalCompra.findMany({ where: { chave: null, arquivo: { endsWith: ".pdf" } }, include: { pedido: { select: { numero: true } } } });
  for (const anexo of anexos) {
    const bytes = await readFile(caminhoDaNotaFiscal(anexo.pedidoId, anexo.arquivo)).catch(() => null);
    const chave = bytes && (await chaveNoPdf(bytes));
    const nota = chave && (await prisma.notaRecebida.findUnique({ where: { chave }, select: { situacao: true, xml: true } }));
    const resultado = !bytes ? "arquivo não está neste computador" : !chave ? "sem chave legível" : `NF ${dadosDaChave(chave).numero}: ${!nota?.xml ? "XML ainda não veio" : nota.situacao === "PENDENTE" ? "liga e traz o XML" : `nota já está ${nota.situacao}`}`;
    console.log(`${numeroDoPedido(anexo.pedido.numero)} · ${anexo.nomeOriginal ?? anexo.arquivo} · ${resultado}`);
    if (gravar && chave) await prisma.notaFiscalCompra.update({ where: { id: anexo.id }, data: dadosDaChave(chave) });
  }
  console.log(gravar ? `Notas ligadas: ${await ligarSozinhas()}` : `${anexos.length} PDF(s) sem chave. Nada foi gravado.`);
} finally {
  await prisma.$disconnect();
}
