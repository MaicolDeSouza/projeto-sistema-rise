import "dotenv/config";

/**
 * Testes das contas a receber (spec 2026-12-25-contas-a-receber-design.md). SEM rede.
 *
 *   npm run teste:financeiro
 *
 * Os blocos com banco so escrevem ZZ-FIN-* (clientes "ZZ FIN *", pedidos ZZ-FIN-*), apagados no comeco e no fim.
 */

const { register } = await import("node:module");
const { pathToFileURL } = await import("node:url");
register(new URL("./resolver-alias.js", import.meta.url), pathToFileURL("./"));

const { prisma } = await import("../src/lib/db.js");

let falhas = 0;
function conferir(nome, obtido, esperado) {
  const ok = JSON.stringify(obtido) === JSON.stringify(esperado);
  if (!ok) falhas++;
  console.log(
    `${ok ? "ok   " : "FALHA"} ${nome}${ok ? "" : ` -> obtido ${JSON.stringify(obtido)}, esperado ${JSON.stringify(esperado)}`}`,
  );
}

try {
  // -------------------------------------------------------------------------
  // Banco e acessos
  // -------------------------------------------------------------------------
  const TABELAS = ["ContaFinanceira", "BaixaDeConta", "AnexoDeConta", "CobrancaDeConta", "ContaBancaria", "ConfigFinanceira"];
  const contarTabelas = async () =>
    (
      await prisma.$queryRaw`SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema = current_schema() AND table_name = ANY(${TABELAS})`
    )[0].n;
  conferir("tabelas", await contarTabelas(), 6);

  const contas = await prisma.$queryRaw`SELECT nome FROM "ContaBancaria" ORDER BY ordem`.catch(() => []);
  conferir("contas bancarias semeadas", contas.map((conta) => conta.nome), ["Banrisul", "Nubank", "Mercado Pago", "Caixa"]);

  const config = await prisma.$queryRaw`SELECT id, "telegramHora" FROM "ConfigFinanceira"`.catch(() => []);
  conferir("configuracao semeada", config, [{ id: "financeiro", telegramHora: 8 }]);

  // O indice parcial so existe no SQL: um `migrate diff` descuidado o apaga e a mesma venda passa a gerar conta em dobro.
  const indice = await prisma.$queryRaw`SELECT indexdef FROM pg_indexes WHERE indexname = 'ContaFinanceira_venda_parcela'`;
  conferir("indice parcial", /UNIQUE INDEX .* WHERE .*VENDA.*CANCELADA/.test(indice[0]?.indexdef ?? ""), true);

  const { recursoPorId } = await import("../src/lib/acessos/recursos.js");
  conferir(
    "recursos",
    ["tela.financeiro.receber", "acao.financeiro.baixar"].map((id) => [recursoPorId(id)?.tipo ?? null, recursoPorId(id)?.pai ?? null]),
    [
      ["tela", "tela.financeiro"],
      ["acao", "tela.financeiro.receber"],
    ],
  );
} finally {
  await prisma.$disconnect();
}

console.log(falhas === 0 ? "\nTodas as asserções passaram." : `\n${falhas} asserção(ões) falharam.`);
process.exit(falhas === 0 ? 0 : 1);
