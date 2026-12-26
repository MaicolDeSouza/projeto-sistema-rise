/**
 * Refaz o lucro das vendas do Bling e da Loja Integrada com o desconto geral (pedido do dono em 26/12/2026: "Pode incluir"):
 * ate ali os 3% do Pix nao saiam do lucro. Vale tambem para o lucro fechado, desde 01/11/2026.
 *
 *   node scripts/lucro-com-desconto.js --simular
 *   node scripts/lucro-com-desconto.js --confirmo
 *
 * So usa o que esta gravado: nenhum canal e lido nem escrito. Rodar de novo nao muda mais nada.
 */

await import("dotenv/config");
const { register } = await import("node:module");
const { pathToFileURL } = await import("node:url");
register(new URL("./resolver-alias.js", import.meta.url), pathToFileURL("./"));

const confirmo = process.argv.includes("--confirmo");
if (!confirmo && !process.argv.includes("--simular")) {
  console.log("Use --simular (so mostra) ou --confirmo (grava).");
  process.exit(1);
}

const { prisma } = await import("../src/lib/db.js");
const { lucroComDesconto } = await import("../src/lib/pedidos/banco.js");
const { emDinheiro } = await import("../src/lib/dinheiro.js");

const vendas = await prisma.pedidoDeVenda.findMany({
  where: { origem: { in: ["BLING", "LOJA_INTEGRADA"] }, desconto: { gt: 0 }, dataDaVenda: { gte: new Date("2026-11-01T00:00:00-03:00") } },
  orderBy: { numeroDaVenda: "asc" },
  select: { id: true },
});
const mostrar = (valor) => (valor === null ? "-" : emDinheiro(valor));
let mudam = 0;
let soma = 0;
for (const { id } of vendas) {
  const feito = await lucroComDesconto(id, { confirmo });
  if (!feito) continue;
  mudam += 1;
  soma += (feito.depois.real ?? 0) - (feito.antes.real ?? 0);
  console.log(`Venda ${feito.numeroDaVenda} (${feito.origem}) desconto ${emDinheiro(feito.desconto)}: real ${mostrar(feito.antes.real)} -> ${mostrar(feito.depois.real)}; estimado ${mostrar(feito.antes.estimado)} -> ${mostrar(feito.depois.estimado)}`);
}
console.log(`${vendas.length} venda(s) com desconto; ${mudam} ${confirmo ? "atualizada(s)" : "mudaria(m)"}; lucro real ${emDinheiro(soma)}.`);
await prisma.$disconnect();
