import "dotenv/config";

/**
 * Testes da Central de promocoes (spec 2026-12-04-central-de-promocoes-design.md). SEM rede.
 *
 *   npm run teste:promocoes
 *
 * So escreve produtos ZZ-PROMO-* (e as promocoes deles, que saem em cascata), apagados no comeco e no fim.
 */

const { register } = await import("node:module");
const { pathToFileURL } = await import("node:url");
register(new URL("./resolver-alias.js", import.meta.url), pathToFileURL("./"));

let falhas = 0;
function conferir(nome, obtido, esperado) {
  const ok = JSON.stringify(obtido) === JSON.stringify(esperado);
  if (!ok) falhas++;
  console.log(
    `${ok ? "ok   " : "FALHA"} ${nome}${ok ? "" : ` -> obtido ${JSON.stringify(obtido)}, esperado ${JSON.stringify(esperado)}`}`,
  );
}

const { prisma } = await import("../src/lib/db.js");

async function limpar() {
  // A cascata leva as promocoes junto do produto.
  await prisma.produto.deleteMany({ where: { sku: { startsWith: "ZZ-PROMO-" } } });
}

/** true quando o banco recusou (violou o indice unico parcial). */
async function recusada(fazer) {
  try {
    await fazer();
    return false;
  } catch (e) {
    return e?.code === "P2002" || /unique|duplicate/i.test(String(e?.message));
  }
}

try {
  await limpar();

  const produto = await prisma.produto.create({
    data: { sku: "ZZ-PROMO-1", tituloBase: "ZZ Promo 1", precoVenda: 100 },
  });

  const dados = (extra = {}) => ({
    produtoId: produto.id,
    grupo: "LOJA_BALCAO",
    precoPromocional: 90,
    precoAntes: { bling: 100, li: 100, ml: null },
    inicio: new Date("2026-12-10T03:00:00Z"),
    fim: new Date("2026-12-17T03:00:00Z"),
    situacao: "AGENDADA",
    origem: "RISE",
    ...extra,
  });

  const primeira = await prisma.promocao.create({ data: dados() });
  conferir("promocao criada com passos vazios e 0 tentativas", [primeira.passos, primeira.tentativas], [{}, 0]);

  const segundaRecusada = await recusada(() => prisma.promocao.create({ data: dados() }));
  conferir("uma loja aberta por produto", segundaRecusada, true);

  await prisma.promocao.update({ where: { id: primeira.id }, data: { situacao: "ENCERRADA" } });
  const segundaDepois = await recusada(() => prisma.promocao.create({ data: dados() }));
  conferir("depois de encerrada a outra passa", segundaDepois, false);

  // O indice do ML e por anuncio, e so vale para o grupo ML.
  const anuncio = await prisma.anuncio.create({ data: { produtoId: produto.id, canal: "MERCADO_LIVRE" } });
  const doML = (extra = {}) => dados({ grupo: "ML", anuncioId: anuncio.id, mlb: "MLB1", tipoML: "SELLER_CAMPAIGN", ...extra });
  await prisma.promocao.create({ data: doML() });
  conferir("um ML aberto por anuncio", await recusada(() => prisma.promocao.create({ data: doML() })), true);
  conferir(
    "loja e ML do mesmo produto convivem",
    await prisma.promocao.count({ where: { produtoId: produto.id, situacao: { in: ["AGENDADA", "APLICANDO", "ATIVA", "DEVOLVENDO"] } } }),
    2,
  );

  const camp = await prisma.campanhaML.upsert({
    where: { id: "ZZ-PROMO-C1" },
    update: {},
    create: { id: "ZZ-PROMO-C1", tipo: "DEAL", nome: "ZZ", inicio: new Date(), fim: new Date(), situacao: "pending", candidatos: [] },
  });
  conferir("convite gravado", camp.id, "ZZ-PROMO-C1");
  await prisma.campanhaML.delete({ where: { id: "ZZ-PROMO-C1" } });

  await prisma.produto.update({ where: { id: produto.id }, data: { ultimaVendaEm: new Date(), ultimaVendaCanal: "MERCADO_LIVRE" } });
  const lido = await prisma.produto.findUnique({ where: { id: produto.id } });
  conferir("ultima venda gravada", [!!lido.ultimaVendaEm, lido.ultimaVendaCanal], [true, "MERCADO_LIVRE"]);

  const { RECURSOS } = await import("../src/lib/acessos/recursos.js");
  conferir("recurso da central existe", RECURSOS.some((r) => r.id === "tela.canaisDeVenda.promocoes"), true);
  const { CANAIS_DE_VENDA } = await import("../src/lib/canaisDeVenda/catalogo.js");
  const cartao = CANAIS_DE_VENDA.find((c) => c.href === "/canais-de-venda/promocoes");
  conferir("cartao da central", [cartao?.recurso, cartao?.rotulo], ["tela.canaisDeVenda.promocoes", "Central de promoções"]);
} finally {
  await limpar();
  await prisma.$disconnect();
}

console.log(falhas ? `\n${falhas} FALHA(S)` : "\ntudo certo");
process.exit(falhas ? 1 : 0);
