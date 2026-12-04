// 04/12/2026: mede se o Bling APAGA o `promocional` da Loja Integrada quando o preco do produto muda nele.
// Decide o caminho da LI na Central de promocoes (Tarefa 5): se apagar, o promocional tem de ser gravado no
// `precoPromocional` do vinculo da loja LI no Bling (PATCH /produtos/lojas/{id}), nao na API da LI.
// SO no ZZ-TESTE-BLING. Grava promocional na LI, troca o preco no Bling, espera, le de novo e DEVOLVE tudo.
import { existsSync } from "node:fs";
import { register } from "node:module";
import { pathToFileURL } from "node:url";

const RAIZ = existsSync("/app/scripts/resolver-alias.js") ? "/app" : process.cwd();
if (RAIZ !== "/app") await import("dotenv/config");
register(pathToFileURL(`${RAIZ}/scripts/resolver-alias.js`), pathToFileURL(`${RAIZ}/`));
const imp = (c) => import(pathToFileURL(`${RAIZ}/${c}`).href);
const { prisma } = await imp("src/lib/db.js");
const { clienteBling } = await imp("src/lib/blingSync/cliente.js");
const { clienteLojaIntegrada } = await imp("src/lib/integracoes/lojaIntegrada/client.js");

const SKU = "ZZ-TESTE-BLING";
// 15 min: o repasse do Bling para a LI pode ser em lote, e 2 min (medida anterior) nao prova nada.
const ESPERA_MS = Number(process.env.ESPERA_MS ?? 900000);
const bling = clienteBling();
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

const busca = await bling.get("/produtos", { "codigos[]": SKU });
const lista = busca?.dados?.data ?? [];
if (lista.length !== 1) { console.log("recusado: o Bling devolveu", lista.length, "produtos ativos com", SKU, JSON.stringify(busca).slice(0, 300)); process.exit(1); }
const idBling = lista[0].id;

const anunciosRise = await prisma.anuncio.findMany({ where: { produto: { sku: SKU } }, select: { canal: true, idExterno: true } });
const idLI = anunciosRise.find((a) => a.canal === "LOJA_INTEGRADA")?.idExterno ?? null;
if (!idLI) { console.log("recusado: o", SKU, "nao tem anuncio da Loja Integrada no Rise"); process.exit(1); }

async function retrato(rotulo) {
  const p = (await bling.get(`/produtos/${idBling}`))?.dados?.data;
  const vinc = (await bling.get("/produtos/lojas", { idProduto: idBling, limite: 100 }))?.dados?.data ?? [];
  const li = await clienteLojaIntegrada.get(`/produto_preco/${idLI}`);
  const r = {
    produtoBling: p?.preco,
    // o vinculo da loja LI e o que tem `codigo` igual ao id da LI; imprime todos para o dono ver qual e
    vinculos: vinc.map((v) => ({ id: v.id, loja: v.loja?.id, codigo: v.codigo, preco: v.preco, promo: v.precoPromocional })),
    li: li?.ok ? { cheio: li.dados.cheio, promocional: li.dados.promocional, custo: li.dados.custo ?? null, sob_consulta: Boolean(li.dados.sob_consulta) } : `HTTP ${li?.status}`,
  };
  console.log(rotulo, JSON.stringify(r));
  return r;
}

const antes = await retrato("ANTES");
const originalBling = Number(antes.produtoBling);
if (!(originalBling > 0)) { console.log("recusado: preco do Bling invalido", antes.produtoBling); process.exit(1); }
if (typeof antes.li !== "object") { console.log("recusado: nao consegui ler o preco da LI", antes.li); process.exit(1); }
const cheio = Number(antes.li.cheio);
if (!(cheio > 1.11)) { console.log("recusado: cheio da LI invalido", antes.li.cheio); process.exit(1); }
const promoOriginal = antes.li.promocional ?? null;
// Mesmo corpo do gravarPreco de producao (envio.js): sem `sob_consulta` o PUT pode zerar a chave.
const corpoOriginal = { cheio: antes.li.cheio, custo: antes.li.custo ?? null, promocional: promoOriginal, sob_consulta: Boolean(antes.li.sob_consulta) };
console.log("VALORES ORIGINAIS (para devolver a mao se o script morrer): preco Bling =", originalBling, "| LI =", JSON.stringify(corpoOriginal));
const promoTeste = Math.round((cheio - 1.11) * 100) / 100;
const blingTeste = Math.round((originalBling - 1.11) * 100) / 100;

bling.exigirEscrita(SKU);
let blingDevolvido = false;
let liDevolvida = false;
let devolucao = null;
// Devolucao unica, chamada pelo finally e pelos sinais: Ctrl+C, terminal fechado ou parada do contêiner durante a espera
// de 15 min pulariam o finally e deixariam o preco real do Bling -1,11 e a promocao no ar na LI.
// Memoizada como promessa: um 2o sinal (ou um sinal durante o finally) espera a MESMA devolucao em andamento, em vez de
// retornar na hora e deixar o process.exit matar o PATCH/PUT no meio.
function devolver() {
  return (devolucao ??= devolverDeVerdade());
}
async function devolverDeVerdade() {
  // cada devolucao em try proprio: se a do Bling lancar erro, a da LI ainda tem de rodar
  try {
    const r3 = await bling.patch(`/produtos/${idBling}`, { preco: originalBling });
    blingDevolvido = r3?.ok;
    console.log("DEVOLVIDO Bling", blingTeste, "->", originalBling, "HTTP", r3?.status);
  } catch (e) { console.log("ERRO ao devolver o Bling:", e?.message); }
  // promocional original pode ser null: e o que faz a LI voltar a nao ter promocao
  try {
    const r4 = await clienteLojaIntegrada.put(`/produto_preco/${idLI}`, corpoOriginal);
    liDevolvida = r4?.ok;
    console.log("DEVOLVIDO LI promocional ->", promoOriginal, "HTTP", r4?.status);
  } catch (e) { console.log("ERRO ao devolver a LI:", e?.message); }
}
for (const sinal of ["SIGINT", "SIGTERM"]) {
  process.on(sinal, async () => {
    console.log(`
${sinal}: devolvendo os valores originais antes de sair`);
    await devolver();
    process.exit(130);
  });
}
try {
  // Corpo completo do gravarPreco (cheio, custo, promocional, sob_consulta), so o promocional muda.
  const r1 = await clienteLojaIntegrada.put(`/produto_preco/${idLI}`, { ...corpoOriginal, promocional: promoTeste });
  console.log("PUT LI promocional", promoOriginal, "->", promoTeste, "HTTP", r1?.status);
  await retrato("LI GRAVADA");
  const r2 = await bling.patch(`/produtos/${idBling}`, { preco: blingTeste });
  console.log("PATCH Bling preco", originalBling, "->", blingTeste, "HTTP", r2?.status);
  await retrato("LOGO DEPOIS");
  await dormir(ESPERA_MS);
  await retrato(`DEPOIS DE ${ESPERA_MS / 1000}s`);
} finally {
  await devolver();
}
await dormir(30000);
await retrato("FIM");
console.log(blingDevolvido ? "preco do Bling devolvido" : "ATENCAO: a devolucao do Bling falhou, conferir o preco");
console.log(liDevolvida ? "promocional da LI devolvido" : "ATENCAO: a devolucao da LI falhou, conferir o promocional");
await prisma.$disconnect();
