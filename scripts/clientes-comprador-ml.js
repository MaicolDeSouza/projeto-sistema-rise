/**
 * Preenche o id do comprador do Mercado Livre (`Cliente.mlCompradorId`) dos clientes que ja existem (Pos-venda,
 * 04/12/2026): o "Bloquear comprador" do cadastro precisa dele. O id nao esta guardado nos pedidos do Rise, entao o
 * script le de novo o pedido do ML de cada cliente sem id (`GET /orders/{id}`, so leitura, uma por vez). So preenche o
 * que esta vazio; id que dois clientes ganhariam, ou que ja e de outro, fica de fora e vem listado.
 *
 *   node scripts/clientes-comprador-ml.js --simular     conta e lista, nao grava nada
 *   node scripts/clientes-comprador-ml.js --confirmo    grava
 *
 * NA VPS (o token do ML e o da producao; o arquivo viaja pela entrada do comando e nao fica la):
 *
 *   ssh -i ~/.ssh/rise_vps rise@179.199.150.221 \
 *     "cd /srv/rise/app && docker compose exec -T app node --input-type=module - --simular" < scripts/clientes-comprador-ml.js
 */
import { existsSync } from "node:fs";
import { register } from "node:module";
import { pathToFileURL } from "node:url";

const argumentos = process.argv.slice(2);
const simular = argumentos.includes("--simular");
const confirmo = argumentos.includes("--confirmo");
if (simular === confirmo) {
  // Sem flag (ou com as duas) nao adivinha: gravar por engano no cadastro dos clientes nao se desfaz sozinho.
  console.error("Uso: node scripts/clientes-comprador-ml.js --simular | --confirmo");
  console.error("  --simular  lê os pedidos do ML e mostra o que seria preenchido, sem gravar");
  console.error("  --confirmo grava o id do comprador nos clientes que estão sem");
  process.exit(1);
}

const RAIZ = existsSync("/app/scripts/resolver-alias.js") ? "/app" : process.cwd();
if (RAIZ !== "/app") await import("dotenv/config");
register(pathToFileURL(`${RAIZ}/scripts/resolver-alias.js`), pathToFileURL(`${RAIZ}/`));

const { prisma } = await import(pathToFileURL(`${RAIZ}/src/lib/db.js`).href);
const { clienteML } = await import(pathToFileURL(`${RAIZ}/src/lib/canaisDeVenda/ml/cliente.js`).href);
const { preencherCompradoresML } = await import(pathToFileURL(`${RAIZ}/src/lib/pedidos/compradorML.js`).href);

let lidos = 0;
const r = await preencherCompradoresML({ ml: clienteML(), simular, aoLer: () => (++lidos % 25 === 0 ? console.log(`  ${lidos} pedido(s) lido(s)...`) : null) });

const lista = (titulo, linhas) => linhas.length && console.log(`\n${titulo} (${linhas.length}):\n${linhas.map((l) => `  ${l}`).join("\n")}`);
console.log(`Modo: ${simular ? "simulação (não grava nada)" : "GRAVA"}. Clientes do ML sem id: ${r.candidatos}.`);
console.log(`${simular ? "Seriam preenchidos" : "Preenchidos"}: ${r.preenchidos.length}. Sem id no ML: ${r.semId.length}. Em conflito: ${r.conflitos.length}.`);
lista("Sem id", r.semId.map((c) => `${c.nome} (${c.clienteId}): ${c.motivo}`));
lista("Conflitos (nada gravado; o id é único)", r.conflitos.map((c) => `${c.mlCompradorId}: ${c.clientes.map((x) => `${x.nome} (${x.clienteId})`).join(" e ")}, ${c.motivo}`));
lista("Falhas de leitura", r.falhas);
await prisma.$disconnect();
process.exit(0);
