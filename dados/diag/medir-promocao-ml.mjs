// 04/12/2026: mede a promocao do VENDEDOR no ML (PRICE_DISCOUNT) para a Central de promocoes: corpo aceito, formato
// das datas e se o DELETE devolve o preco. Uso: node dados/diag/medir-promocao-ml.mjs --mlb=MLB123 [--confirmo]
// Sem --confirmo so le (item e promocoes) e mostra o que ENVIARIA. Com --confirmo cria e remove a promocao.
import { existsSync } from "node:fs";
import { register } from "node:module";
import { pathToFileURL } from "node:url";

const RAIZ = existsSync("/app/scripts/resolver-alias.js") ? "/app" : process.cwd();
if (RAIZ !== "/app") await import("dotenv/config");
register(pathToFileURL(`${RAIZ}/scripts/resolver-alias.js`), pathToFileURL(`${RAIZ}/`));
const imp = (c) => import(pathToFileURL(`${RAIZ}/${c}`).href);
const { mlGet, mlPost, obterAccessToken } = await imp("src/lib/integracoes/mercadolivre.js");
const { exigirTravaLiberada } = await imp("src/lib/integracoes/config.js");

const args = process.argv.slice(2);
const mlb = args.find((a) => a.startsWith("--mlb="))?.slice(6);
const confirmo = args.includes("--confirmo");
if (!/^MLB\d+$/.test(mlb ?? "")) { console.log("uso: --mlb=MLB123456789 [--confirmo]"); process.exit(1); }

const curto = (x) => (typeof x === "string" ? x : JSON.stringify(x))?.slice(0, 500);
const mostrar = (rotulo, r) => console.log(rotulo, "HTTP", r?.status, curto(r?.dados));

// Data em texto no fuso de Sao Paulo com offset -03:00 (o Brasil nao tem horario de verao desde 2019). O ML recusa
// data sem offset ou em UTC "Z" nesse endpoint, por isso nao uso toISOString.
function textoSP(ms) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
      .formatToParts(new Date(ms)).map((x) => [x.type, x.value]),
  );
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}-03:00`;
}

const lerItem = () => mlGet(`/items/${mlb}`, { attributes: "id,price,original_price,status,last_updated,sold_quantity" });
const lerPromocoes = () => mlGet(`/seller-promotions/items/${mlb}`, { app_version: "v2" });

const item0 = await lerItem();
mostrar("ITEM ANTES", item0);
mostrar("PROMOCOES ANTES", await lerPromocoes());
const preco = Number(item0?.dados?.price);
if (!(preco > 0)) { console.log("recusado: nao consegui ler o preco do item"); process.exit(1); }
console.log("VALORES ORIGINAIS (para conferir a mao se o script morrer): preco do item =", preco, "| remover com DELETE /seller-promotions/items/" + mlb + "?promotion_type=PRICE_DISCOUNT&app_version=v2");
if (item0.dados.status !== "active") console.log("AVISO: o item nao esta ativo (", item0.dados.status, "); o ML pode recusar a promocao");

const dealPrice = Math.round(preco * 0.94 * 100) / 100;
const agora = Date.now();
const corpo = {
  promotion_type: "PRICE_DISCOUNT",
  deal_price: dealPrice,
  start_date: textoSP(agora + 5 * 60_000),
  finish_date: textoSP(agora + 24 * 3600_000),
};
console.log("ENVIARIA POST /seller-promotions/items/" + mlb + "?app_version=v2", JSON.stringify(corpo));
console.log("ENVIARIA DELETE /seller-promotions/items/" + mlb + "?promotion_type=PRICE_DISCOUNT&app_version=v2");
if (!confirmo) { console.log("sem --confirmo: nada foi escrito"); process.exit(0); }

exigirTravaLiberada("MERCADO_LIVRE");

// Nao existe mlDelete no modulo e nao mexo em src: o DELETE sai daqui, com o mesmo token.
async function mlDelete(caminho) {
  const token = await obterAccessToken();
  const resp = await fetch(`https://api.mercadolibre.com${caminho}`, { method: "DELETE", headers: { Authorization: `Bearer ${token}` } });
  const texto = await resp.text();
  let dados = texto;
  try { dados = JSON.parse(texto); } catch { /* corpo vazio ou texto: fica como veio */ }
  return { ok: resp.ok, status: resp.status, dados };
}

let criou = false;
// Ligada ANTES do POST: se um sinal ou um erro pegar o POST em voo, o ML pode ja ter aceitado, entao o DELETE roda mesmo assim.
let talvezCriada = false;
let remocao = null;
// Remocao unica, chamada pelo finally e pelos sinais: Ctrl+C ou parada do contêiner no meio do script pulariam o
// finally e deixariam a promocao agendada num anuncio real.
// Memoizada como promessa: um 2o sinal espera a mesma remocao em andamento, sem process.exit no meio do DELETE.
function remover() {
  return (remocao ??= removerDeVerdade());
}
async function removerDeVerdade() {
  if (!talvezCriada) { console.log("POST nao chegou a sair: nada para remover"); return; }
  // DELETE sem promocao nenhuma e inofensivo; o status impresso diz o que aconteceu.
  try {
    const r2 = await mlDelete(`/seller-promotions/items/${mlb}?promotion_type=PRICE_DISCOUNT&app_version=v2`);
    mostrar("DELETE", r2);
  } catch (e) { console.log("ERRO no DELETE (remover a mao):", e?.message); }
}
for (const sinal of ["SIGINT", "SIGTERM"]) {
  process.on(sinal, async () => {
    console.log(`
${sinal}: removendo a promocao antes de sair`);
    await remover();
    process.exit(130);
  });
}
try {
  talvezCriada = true;
  const r1 = await mlPost(`/seller-promotions/items/${mlb}?app_version=v2`, corpo);
  mostrar("POST", r1);
  criou = !!r1?.ok;
  mostrar("PROMOCOES DEPOIS DO POST", await lerPromocoes());
  mostrar("ITEM DEPOIS DO POST", await lerItem());
} finally {
  // Se o POST deu certo a promocao fica agendada para daqui a 5 min: sempre remove, mesmo que a leitura acima falhe.
  await remover();
}
mostrar("PROMOCOES DEPOIS DO DELETE", await lerPromocoes());
const item1 = await lerItem();
mostrar("ITEM FIM", item1);
console.log(Number(item1?.dados?.price) === preco ? "preco igual ao de antes" : `ATENCAO: preco mudou ${preco} -> ${item1?.dados?.price}`);
