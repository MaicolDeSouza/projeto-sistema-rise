import "dotenv/config";

/**
 * Implantacao das etiquetas de estoque: cria o LOTE 1 (origem INICIAL) de todo produto com estoque maior que zero e sem
 * lote nenhum, com o estoque do dia. Decisao do dono em 02/12/2026: "Lote antigo comeca em 1". Fora servico e kit (o
 * estoque do kit e calculado pelas pecas). Produto sem estoque nao ganha lote: a primeira chegada dele e o lote 1.
 * Idempotente: rodar de novo nao cria nada para quem ja tem lote. Nao mexe no estoque nem no Bling.
 *
 *   node scripts/etiquetas-lote-inicial.js --simular    # so lista
 *   node scripts/etiquetas-lote-inicial.js --confirmo   # grava
 *
 * Na VPS, DEPOIS do deploy com a migration 20261202_etiquetas_de_estoque e com o ok do dono:
 *   ssh -i ~/.ssh/rise_vps rise@179.199.150.221 \
 *     "cd /srv/rise/app && docker compose exec -T app node scripts/etiquetas-lote-inicial.js --simular"
 *
 * Rodar logo depois do deploy: uma chegada de compra lancada antes disso pegaria o numero 1 de um produto com estoque
 * antigo (o script entao pula esse produto, e o estoque antigo dele fica sem lote).
 */

import { existsSync } from "node:fs";
import { register } from "node:module";
import { pathToFileURL } from "node:url";

const RAIZ = existsSync("/app/scripts/resolver-alias.js") ? "/app" : process.cwd();
register(pathToFileURL(`${RAIZ}/scripts/resolver-alias.js`), pathToFileURL(`${RAIZ}/`));

const { prisma } = await import("@/lib/db.js");
const { criarLotesIniciais } = await import("@/lib/etiquetas/lotes.js");

const argumentos = process.argv.slice(2);
const simular = argumentos.includes("--simular");
const confirmo = argumentos.includes("--confirmo");
if (!simular && !confirmo) {
  console.error("Use --simular para so listar, ou --confirmo para gravar.");
  process.exit(2);
}

try {
  const { produtos, criados } = await criarLotesIniciais({ confirmar: confirmo });
  const pecas = produtos.reduce((soma, p) => soma + p.quantidade, 0);
  for (const p of produtos.slice(0, 20)) console.log(`  ${p.sku}: lote 1 com ${p.quantidade} peças`);
  if (produtos.length > 20) console.log(`  ... e mais ${produtos.length - 20}`);
  console.log(`\n${produtos.length} produtos com estoque e sem lote (${pecas} peças).`);
  console.log(confirmo ? `${criados} lotes 1 criados.` : "Nada gravado (--simular).");
} finally {
  await prisma.$disconnect();
}
