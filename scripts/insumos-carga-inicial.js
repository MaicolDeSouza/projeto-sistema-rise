import "dotenv/config";

/**
 * Implantacao dos insumos: cadastra os sete que o dono ja escolheu (saquinhos zip N1, N2, N4 e N6, etiqueta 50x30,
 * ribbon e etiqueta 10x15), com estoque 0 e sem minimo, e marca a etiqueta de envio como termica quando o campo de
 * Configuracoes > Envios ainda esta vazio. Idempotente: codigo que ja existe e tipo unico que ja tem insumo ficam como
 * estao. Nao mexe em estoque, Bling nem canal. Quantidade, minimo, fornecedor e as caixas de envio ficam com o dono, na
 * tela (Estoque > Insumos e o cadastro do produto).
 *
 *   node scripts/insumos-carga-inicial.js --simular    # so lista
 *   node scripts/insumos-carga-inicial.js --confirmo   # grava
 *
 * Na VPS, DEPOIS do deploy com as migrations dos insumos e com o ok do dono:
 *   ssh -i ~/.ssh/rise_vps rise@179.199.150.221 \
 *     "cd /srv/rise/app && docker compose exec -T app node scripts/insumos-carga-inicial.js --simular"
 */

import { existsSync } from "node:fs";
import { register } from "node:module";
import { pathToFileURL } from "node:url";

const RAIZ = existsSync("/app/scripts/resolver-alias.js") ? "/app" : process.cwd();
register(pathToFileURL(`${RAIZ}/scripts/resolver-alias.js`), pathToFileURL(`${RAIZ}/`));

const { prisma } = await import("@/lib/db.js");
const { cargaInicialDeInsumos, marcarEnvioNaTermica } = await import("@/lib/insumos/cargaInicial.js");

const argumentos = process.argv.slice(2);
const simular = argumentos.includes("--simular");
const confirmo = argumentos.includes("--confirmo");
if (!simular && !confirmo) {
  console.error("Use --simular para so listar, ou --confirmo para gravar.");
  process.exit(2);
}

try {
  const { criar, jaExistem } = await cargaInicialDeInsumos({ confirmar: confirmo });
  for (const sku of criar) console.log(`  ${confirmo ? "criado" : "criar "}  ${sku}`);
  for (const sku of jaExistem) console.log(`  ja existe (codigo ou tipo unico): ${sku}`);
  const termica = await marcarEnvioNaTermica({ confirmar: confirmo });
  console.log(
    termica.marcar
      ? `  etiqueta de envio: ${confirmo ? "marcada" : "marcar"} como termica 10x15 (estava sem formato)`
      : `  etiqueta de envio: fica como esta (${termica.atual ?? "sem a linha da configuracao"})`,
  );
  console.log(`\n${criar.length} insumo(s) ${confirmo ? "criado(s)" : "a criar"}, ${jaExistem.length} ja existia(m).`);
  if (!confirmo) console.log("Nada gravado (--simular).");
} finally {
  await prisma.$disconnect();
}
