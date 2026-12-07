/**
 * Medicao real das Ferias da loja em UM anuncio do Mercado Livre ou UM produto da Loja Integrada (spec
 * 2026-12-06-ferias-da-loja-design.md): poe e tira o prazo de disponibilidade (MANUFACTURING_TIME), ou o "sob consulta",
 * e mostra o antes e o depois. Nao toca o banco e nao depende da rotina: serve para saber o que o canal aceita (anuncio
 * de catalogo, garantia que continua) antes de ligar as ferias de verdade.
 *
 * Sem `--confirmo` NAO ESCREVE: so le e mostra. Com `--confirmo` escreve, e so com a trava do canal aberta (ML_PUBLICACAO
 * ou LI_ESCRITA) NA LINHA DE COMANDO, nunca no .env.
 *
 *   node scripts/ferias-medir.js --item=MLB123                       # so le
 *   node scripts/ferias-medir.js --item=MLB123 --dias=3 --confirmo   # poe 3 dias e rele
 *   node scripts/ferias-medir.js --item=MLB123 --tirar --confirmo    # tira o prazo e rele
 *   node scripts/ferias-medir.js --li=180905                         # so le o preco do produto da LI
 *   node scripts/ferias-medir.js --li=180905 --bloquear --confirmo   # ou --liberar
 *
 * NA VPS (o arquivo viaja pela entrada do comando e nao fica la):
 *
 *   ssh -i ~/.ssh/rise_vps rise@179.199.150.221 \
 *     "cd /srv/rise/app && docker compose exec -T app node --input-type=module - --item=MLB123" < scripts/ferias-medir.js
 */
import { existsSync } from "node:fs";
import { register } from "node:module";
import { pathToFileURL } from "node:url";

const RAIZ = existsSync("/app/scripts/resolver-alias.js") ? "/app" : process.cwd();
if (RAIZ !== "/app") await import("dotenv/config");
register(pathToFileURL(`${RAIZ}/scripts/resolver-alias.js`), pathToFileURL(`${RAIZ}/`));

const argumentos = process.argv.slice(2);
const valor = (nome) => argumentos.find((a) => a.startsWith(`--${nome}=`))?.slice(nome.length + 3) ?? null;
const tem = (nome) => argumentos.includes(`--${nome}`);
const confirmo = tem("confirmo");
const TERMO = "MANUFACTURING_TIME";
const CAMPOS = "id,title,status,catalog_listing,catalog_product_id,sold_quantity,seller_custom_field,shipping,sale_terms";

function sair(texto, codigo = 1) {
  console.log(texto);
  process.exit(codigo);
}

async function medirML(itemId) {
  const { clienteML } = await import(pathToFileURL(`${RAIZ}/src/lib/canaisDeVenda/ml/cliente.js`).href);
  const ml = clienteML();
  const caminho = `/items/${encodeURIComponent(itemId)}`;
  const ler = async (quando) => {
    const resposta = await ml.get(caminho, { attributes: CAMPOS });
    if (!resposta?.ok) sair(`${quando}: o Mercado Livre respondeu ${resposta?.status}: ${JSON.stringify(resposta?.dados ?? resposta?.erro).slice(0, 300)}`);
    const item = resposta.dados;
    console.log(`${quando}: ${item.id} · ${String(item.title).slice(0, 60)}`);
    console.log(`  situação ${item.status} · catálogo ${item.catalog_listing ? `sim (${item.catalog_product_id})` : "não"} · vendidos ${item.sold_quantity} · envio ${item.shipping?.logistic_type ?? "?"}`);
    console.log(`  termos de venda: ${(item.sale_terms ?? []).map((termo) => `${termo.id}=${termo.value_name}`).join(" | ") || "(nenhum)"}`);
    return item;
  };
  const antes = await ler("Antes");
  const dias = valor("dias") === null ? null : Number(valor("dias"));
  const tirar = tem("tirar");
  if (dias === null && !tirar) return;
  if (!tirar && !(Number.isInteger(dias) && dias >= 1 && dias <= 60)) sair("--dias precisa ser um número inteiro de 1 a 60.");
  const corpo = { sale_terms: [tirar ? { id: TERMO, value_id: null, value_name: null } : { id: TERMO, value_name: `${dias} dias` }] };
  console.log(`\n${confirmo ? "Enviando" : "Enviaria (falta --confirmo)"}: PUT ${caminho} ${JSON.stringify(corpo)}`);
  if (!confirmo) return;
  ml.exigirEscrita(String(antes.seller_custom_field ?? ""));
  const escrita = await ml.put(caminho, corpo);
  console.log(`Resposta: ${escrita?.status} ${escrita?.ok ? "ok" : JSON.stringify(escrita?.dados ?? escrita?.erro).slice(0, 500)}`);
  const depois = await ler("\nDepois");
  const garantia = (item) => (item.sale_terms ?? []).filter((termo) => termo.id !== TERMO).map((termo) => `${termo.id}=${termo.value_name}`).sort().join("|");
  console.log(`\nOs outros termos (garantia) ${garantia(antes) === garantia(depois) ? "continuam iguais" : "MUDARAM"}.`);
}

async function medirLI(idExterno) {
  const { clienteLI } = await import(pathToFileURL(`${RAIZ}/src/lib/canaisDeVenda/li/cliente.js`).href);
  const li = clienteLI();
  const caminho = `/produto_preco/${encodeURIComponent(idExterno)}`;
  const ler = async (quando) => {
    const resposta = await li.get(caminho);
    if (!resposta?.ok) sair(`${quando}: a Loja Integrada respondeu ${resposta?.status}: ${JSON.stringify(resposta?.dados ?? resposta?.erro).slice(0, 300)}`);
    const preco = resposta.dados ?? {};
    console.log(`${quando}: cheio ${preco.cheio} · promocional ${preco.promocional} · custo ${preco.custo} · sob consulta ${Boolean(preco.sob_consulta)}`);
    return preco;
  };
  const antes = await ler("Antes");
  if (!tem("bloquear") && !tem("liberar")) return;
  // O PUT leva o preco como foi lido (chave ausente pode ser zerada) e troca so o `sob_consulta`.
  const corpo = { cheio: antes.cheio ?? null, custo: antes.custo ?? null, promocional: antes.promocional ?? null, sob_consulta: tem("bloquear") };
  console.log(`\n${confirmo ? "Enviando" : "Enviaria (falta --confirmo)"}: PUT ${caminho} ${JSON.stringify(corpo)}`);
  if (!confirmo) return;
  li.exigirEscrita(valor("sku") ?? "");
  const escrita = await li.put(caminho, corpo);
  console.log(`Resposta: ${escrita?.status} ${escrita?.ok ? "ok" : JSON.stringify(escrita?.dados ?? escrita?.erro).slice(0, 500)}`);
  await ler("\nDepois");
}

try {
  if (valor("item")) await medirML(valor("item"));
  else if (valor("li")) await medirLI(valor("li"));
  else sair("Diga --item=MLB... (Mercado Livre) ou --li=<id do produto> (Loja Integrada).");
} catch (erro) {
  sair(`Parou: ${erro?.message ?? erro}`);
}
process.exit(0);
