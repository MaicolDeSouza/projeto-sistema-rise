import "dotenv/config";

/**
 * Carga unica da ultima venda de cada produto (Central de promocoes, spec 5): le os pedidos de venda do Bling dos ultimos 12
 * meses (todas as lojas) e grava `Produto.ultimaVendaEm/ultimaVendaCanal` pelo codigo. SO LE o Bling; so escreve esses dois
 * campos no banco do Rise, e so avanca (repetir e inofensivo). Produto sem venda em 12 meses fica sem data.
 *
 *   node scripts/ultima-venda-carga-inicial.js --simular    # le o Bling e mostra o resumo, sem gravar
 *   node scripts/ultima-venda-carga-inicial.js --confirmo   # grava
 *
 * Gasta muitas chamadas ao Bling (uma lista por mes e um detalhe por pedido nao cancelado, na fila de 3 por segundo): leva
 * minutos. Na VPS so com o ok do dono:
 *   ssh -i ~/.ssh/rise_vps rise@179.199.150.221 \
 *     "cd /srv/rise/app && docker compose exec -T app node scripts/ultima-venda-carga-inicial.js --simular"
 */

import { existsSync } from "node:fs";
import { register } from "node:module";
import { pathToFileURL } from "node:url";

const RAIZ = existsSync("/app/scripts/resolver-alias.js") ? "/app" : process.cwd();
register(pathToFileURL(`${RAIZ}/scripts/resolver-alias.js`), pathToFileURL(`${RAIZ}/`));

const argumentos = process.argv.slice(2);
const simular = argumentos.includes("--simular");
const confirmo = argumentos.includes("--confirmo");
if (!simular && !confirmo) {
  console.error("Use --simular para so ler e contar, ou --confirmo para gravar.");
  process.exit(2);
}

const { prisma } = await import("@/lib/db.js");
const { clienteBling } = await import("@/lib/blingSync/cliente.js");
const { cargaDaUltimaVenda } = await import("@/lib/promocoes/ultimaVendaCarga.js");

const dia = (data) => new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(data);

try {
  const r = await cargaDaUltimaVenda({ bling: clienteBling(), confirmar: confirmo, aoProgredir: (linha) => console.log(`  ${linha}`) });
  console.log(`\n${r.listados} pedido(s) listado(s) em ${r.janelas} meses: ${r.cancelados} cancelado(s) (nao lidos), ${r.lidos} lido(s), ${r.semProduto} sem nenhum produto do Rise.`);
  if (r.falhas.length > 0) {
    console.log(`\n${r.falhas.length} pedido(s) que nao puderam ser lidos (rode de novo para tentar outra vez):`);
    for (const falha of r.falhas.slice(0, 20)) console.log(`  ${falha.id}: ${falha.erro}`);
  }
  console.log(`\n${r.produtosComVenda} produto(s) com venda nos 12 meses; ${r.ganham} ${confirmo ? "ganharam" : "ganham"} data.`);
  console.log("Os 10 com a venda mais antiga entre os que ganham data:");
  for (const item of r.maisAntigos) console.log(`  ${item.sku}  ${dia(item.em)}  ${item.canal}`);
  console.log(confirmo ? `\n${r.gravados} produto(s) gravado(s).` : "\nNada gravado (--simular).");
  process.exitCode = r.falhas.length > 0 ? 1 : 0;
} finally {
  await prisma.$disconnect();
}
