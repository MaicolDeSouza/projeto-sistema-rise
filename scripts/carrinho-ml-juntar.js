/**
 * Junta numa venda so os carrinhos do Mercado Livre gravados antes de 04/12/2026 um pedido por linha (spec
 * 2026-12-04-carrinho-ml-uma-venda-design.md; pedido do dono: "Tem como mesclar as vendas do carrinho para apenas uma venda
 * no Rise?"). Acha os `packId` com 2+ vendas do ML, rele cada carrinho no ML pelo caminho normal da leitura e grava pelo
 * `aplicarPedidoLido`, que absorve as linhas antigas na mais antiga.
 *
 * Sem `--confirmo` NAO ESCREVE: le o ML e mostra cada carrinho (as linhas de hoje, com o lucro, e o que a venda unica
 * teria). Com `--confirmo` grava. Repetir e inofensivo: carrinho ja junto nao aparece mais.
 *
 * NA VPS (com o backup antes e o ok do dono; o arquivo viaja pela entrada do comando):
 *
 *   ssh -i ~/.ssh/rise_vps rise@179.199.150.221 \
 *     "cd /srv/rise/app && docker compose exec -T app node --input-type=module - --simular" < scripts/carrinho-ml-juntar.js
 */
import { existsSync } from "node:fs";
import { register } from "node:module";
import { pathToFileURL } from "node:url";

const RAIZ = existsSync("/app/scripts/resolver-alias.js") ? "/app" : process.cwd();
if (RAIZ !== "/app") await import("dotenv/config");
register(pathToFileURL(`${RAIZ}/scripts/resolver-alias.js`), pathToFileURL(`${RAIZ}/`));

const { prisma } = await import(pathToFileURL(`${RAIZ}/src/lib/db.js`).href);
const { clienteML } = await import(pathToFileURL(`${RAIZ}/src/lib/canaisDeVenda/ml/cliente.js`).href);
const { lerPedidoDaOrigem } = await import(pathToFileURL(`${RAIZ}/src/lib/pedidos/leitura.js`).href);
const { aplicarPedidoLido } = await import(pathToFileURL(`${RAIZ}/src/lib/pedidos/banco.js`).href);

const confirmo = process.argv.includes("--confirmo");
const reais = (v) => (v === null || v === undefined ? "—" : `R$${Number(v).toFixed(2).replace(".", ",")}`);

const linhas = await prisma.pedidoDeVenda.findMany({
  where: { origem: "MERCADO_LIVRE", packId: { not: null }, pedidosDoCarrinho: { isEmpty: true } },
  orderBy: { criadoEm: "asc" },
  select: { idExterno: true, packId: true, total: true, lucroReal: true, status: true, dataDaVenda: true },
});
const porPack = new Map();
for (const l of linhas) porPack.set(l.packId, [...(porPack.get(l.packId) ?? []), l]);
const carrinhos = [...porPack.entries()].filter(([, ls]) => ls.length > 1);
console.log(`${carrinhos.length} carrinho(s) gravados em mais de uma venda ${confirmo ? "(GRAVANDO)" : "(simulação, nada é gravado)"}\n`);

const ml = clienteML();
let juntos = 0;
let falhas = 0;
for (const [packId, ls] of carrinhos) {
  const antes = ls.map((l) => `${l.idExterno} ${reais(l.total)} lucro ${reais(l.lucroReal)} ${l.status}`).join(" | ");
  const somaLucro = ls.reduce((s, l) => s + Number(l.lucroReal ?? 0), 0);
  try {
    const n = await lerPedidoDaOrigem("MERCADO_LIVRE", ls[0].idExterno, { ml });
    if (!n || (n.pedidosDoCarrinho?.length ?? 0) < 2) {
      console.log(`- ${packId}: o ML não devolveu o carrinho com 2+ pedidos; fica como está. Hoje: ${antes}`);
      continue;
    }
    const linha = `- ${packId} (${n.dataDaVenda.toISOString?.().slice(0, 10) ?? ""}): ${ls.length} vendas -> 1, ${n.itens.length} item(ns), total ${reais(n.totais.total)}, frete da loja ${reais(n.envio?.custoDoVendedor)} uma vez. Hoje: ${antes} (soma do lucro ${reais(somaLucro)})`;
    if (!confirmo) {
      console.log(linha);
      continue;
    }
    const gravado = await aplicarPedidoLido(n, { cliente: ml });
    const depois = await prisma.pedidoDeVenda.findUnique({ where: { id: gravado.id }, select: { lucroReal: true, lucroEstimado: true } });
    console.log(`${linha}\n    gravado: lucro real ${reais(depois?.lucroReal)}, estimado ${reais(depois?.lucroEstimado)}`);
    juntos += 1;
  } catch (erro) {
    falhas += 1;
    console.log(`- ${packId}: FALHOU (${erro?.message ?? erro}). Hoje: ${antes}`);
  }
}
console.log(`\n${confirmo ? `${juntos} carrinho(s) juntado(s)` : "Simulação"}; ${falhas} falha(s).`);
await prisma.$disconnect();
process.exit(falhas > 0 ? 1 : 0);
