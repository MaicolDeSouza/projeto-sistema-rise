import "dotenv/config";

/**
 * Testes da conferencia de vendas, entrega 1 (spec 2026-12-05-conferencia-de-vendas-design.md): tabelas, regras puras,
 * bipe, OK, desfazer e reabrir no banco, e o corte pelo acesso. Postgres local, SEM rede.
 *
 *   npm run teste:conferencia
 *   npm run teste:conferencia -- --manter (deixa as vendas e os saquinhos ZZ-CONF-* para conferir a tela)
 *
 * So escreve produtos ZZ-CONF-* (com os lotes e saquinhos deles) e vendas ZZ-CONF-*, apagados no comeco e no fim.
 */

const { register } = await import("node:module");
const { pathToFileURL } = await import("node:url");
register(new URL("./resolver-alias.js", import.meta.url), pathToFileURL("./"));

const manter = process.argv.includes("--manter");

const { prisma } = await import("../src/lib/db.js");
const { RECURSOS } = await import("../src/lib/acessos/recursos.js");

let falhas = 0;
function conferir(nome, obtido, esperado) {
  const ok = JSON.stringify(obtido) === JSON.stringify(esperado);
  if (!ok) falhas++;
  console.log(`${ok ? "ok   " : "FALHA"} ${nome}${ok ? "" : ` -> obtido ${JSON.stringify(obtido)}, esperado ${JSON.stringify(esperado)}`}`);
}

const ZZ = { sku: { startsWith: "ZZ-CONF-" } };

async function limpar() {
  await prisma.pedidoDeVenda.deleteMany({ where: { numero: { startsWith: "ZZ-CONF-" } } });
  await prisma.produtoComponente.deleteMany({ where: { kit: ZZ } });
  await prisma.produto.deleteMany({ where: ZZ });
}

try {
  await limpar();

  // -------------------------------------------------------------------------
  // Banco: tabelas
  // -------------------------------------------------------------------------
  console.log("\nBanco: tabelas");
  {
    conferir("tabela da conferência existe", typeof prisma.conferenciaDeVenda?.findMany, "function");
    conferir("tabela das linhas existe", typeof prisma.linhaDaConferencia?.findMany, "function");
    const colunas = await prisma.$queryRaw`SELECT column_name FROM information_schema.columns WHERE table_name = 'Saquinho' AND column_name IN ('linhaDaConferenciaId','saiuEm','saiuPor') ORDER BY 1`;
    conferir("saquinho ganhou a marca", colunas.map((c) => c.column_name), ["linhaDaConferenciaId", "saiuEm", "saiuPor"]);
    conferir("ação de acesso nova", RECURSOS.some((r) => r.id === "acao.pedidos.conferir"), true);
  }
} finally {
  if (!manter) await limpar().catch((erro) => console.error("limpeza:", erro));
  await prisma.$disconnect();
}

console.log(falhas ? `\n${falhas} FALHA(S)` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
