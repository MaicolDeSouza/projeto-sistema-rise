import "dotenv/config";

/**
 * Testes das Ferias da loja (spec 2026-12-06-ferias-da-loja-design.md). SEM rede.
 *
 *   npm run teste:ferias
 *
 * So escreve linhas ZZ-FER-* (FeriasDoAnuncioML, FeriasDoProdutoLI) e a `ConfigCanal.ferias`, que devolve no fim.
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

const F = { ultimoDiaDePostagem: "2026-12-22", volta: "2027-01-05", estado: "agendada", ml: "prazo", li: true };
const sp = (dia, hora = "12:00") => new Date(`${dia}T${hora}:00-03:00`).getTime();

// ---- Tarefa 1: regras puras ----
{
  const R = await import("../src/lib/ferias/regras.js");
  conferir("dia em SP perto da meia-noite UTC", R.diaEmSP(new Date("2026-12-22T02:30:00Z")), "2026-12-21");
  conferir("dias entre 22/12 e 05/01", R.diasEntre("2026-12-22", "2027-01-05"), 14);
  conferir("sem ferias: nenhuma", R.estadoDasFerias(null, sp("2026-12-21")), "nenhuma");
  conferir("21/12: agendada", R.estadoDasFerias(F, sp("2026-12-21", "23:59")), "agendada");
  conferir("22/12 00:00: ligada", R.estadoDasFerias(F, sp("2026-12-22", "00:00")), "ligada");
  conferir("22/12: 14 dias", R.prazoDeFerias(F, sp("2026-12-22")), 14);
  conferir("23/12: 13 dias", R.prazoDeFerias(F, sp("2026-12-23")), 13);
  conferir("04/01: 1 dia", R.prazoDeFerias(F, sp("2027-01-04")), 1);
  conferir("05/01: saindo", R.estadoDasFerias(F, sp("2027-01-05", "00:00")), "saindo");
  conferir("05/01: prazo 0", R.prazoDeFerias(F, sp("2027-01-05")), 0);
  conferir("21/12: prazo 0", R.prazoDeFerias(F, sp("2026-12-21")), 0);
  conferir("desligar pedido: saindo", R.estadoDasFerias({ ...F, desligarPedidoEm: "x" }, sp("2026-12-26")), "saindo");
  conferir("desligar pedido: prazo 0", R.prazoDeFerias({ ...F, desligarPedidoEm: "x" }, sp("2026-12-26")), 0);
  conferir("encerrada", R.estadoDasFerias({ ...F, encerradoEm: "x" }, sp("2027-01-06")), "encerrada");
  conferir("prazo proprio maior fica", R.prazoDoAnuncioNasFerias(20, 13), 20);
  conferir("prazo proprio menor perde", R.prazoDoAnuncioNasFerias(2, 13), 13);
  conferir("sem prazo proprio", R.prazoDoAnuncioNasFerias(null, 13), 13);
  conferir("teto de 60", R.prazoDoAnuncioNasFerias(90, 13), 60);
  conferir("fora das ferias fica o proprio", R.prazoDoAnuncioNasFerias(2, 0), 2);
  conferir("fora das ferias sem proprio e 0", R.prazoDoAnuncioNasFerias(null, 0), 0);
  const valida = (ultimoDiaDePostagem, volta, hoje = "2026-12-06") => R.validarFerias({ ultimoDiaDePostagem, volta, hoje });
  conferir("datas boas", valida("2026-12-22", "2027-01-05"), { ok: true });
  conferir("mais de 60 dias recusa", valida("2026-12-22", "2027-03-01").ok, false);
  conferir("volta antes do fim recusa", valida("2026-12-22", "2026-12-22").ok, false);
  conferir("volta no passado recusa", valida("2026-11-01", "2026-11-10").ok, false);
  conferir("data torta recusa", valida("22/12/2026", "2027-01-05").ok, false);
  conferir("dia que nao existe recusa", valida("2026-02-30", "2026-03-05", "2026-01-01").ok, false);
  conferir("erro em portugues", typeof valida("2026-12-22", "2027-03-01").erro, "string");
}

const { prisma } = await import("../src/lib/db.js");
const antes = await prisma.configCanal.findUnique({ where: { canal: "MERCADO_LIVRE" }, select: { ferias: true } });

async function limpar() {
  await prisma.feriasDoAnuncioML.deleteMany({});
  await prisma.feriasDoProdutoLI.deleteMany({});
}

/** Devolve a `ConfigCanal.ferias` do dono (nulo de SQL quando nao havia; o Prisma recusa `null` puro em Json). */
async function devolverFerias() {
  const texto = antes?.ferias ? JSON.stringify(antes.ferias) : null;
  await prisma.$executeRaw`UPDATE "ConfigCanal" SET "ferias" = ${texto}::jsonb WHERE "canal" = 'MERCADO_LIVRE'`;
}

try {
  // As duas tabelas so tem linha durante umas ferias; o teste recusa rodar por cima das do dono.
  const aplicadas =
    (await prisma.feriasDoAnuncioML.count({ where: { NOT: { itemId: { startsWith: "ZZ-FER-" } } } })) +
    (await prisma.feriasDoProdutoLI.count({ where: { NOT: { idExterno: { startsWith: "ZZ-FER-" } } } }));
  if (aplicadas) throw new Error("Ha ferias de verdade aplicadas neste banco: o teste nao roda por cima delas.");

  // ---- Tarefa 1: banco ----
  {
    const B = await import("../src/lib/ferias/banco.js");
    await prisma.feriasDoAnuncioML.create({ data: { itemId: "ZZ-FER-VELHO", titulo: "velho" } });
    await prisma.feriasDoProdutoLI.create({ data: { idExterno: "ZZ-FER-VELHO", nome: "velho", sobConsultaOriginal: false } });
    const agora = sp("2026-12-06");
    const pedido = { ultimoDiaDePostagem: "2026-12-22", volta: "2027-01-05", ml: "prazo", li: true };
    conferir("agendar com datas ruins recusa", (await B.agendarFerias({ ...pedido, volta: "2026-12-20" }, { agora })).ok, false);
    conferir("agendar com canal torto recusa", (await B.agendarFerias({ ...pedido, ml: "outro" }, { agora })).ok, false);
    conferir("recusado nao apagou as tabelas", await prisma.feriasDoAnuncioML.count(), 1);
    conferir("agendar", await B.agendarFerias(pedido, { agora }), { ok: true });
    const lida = await B.lerFerias();
    conferir(
      "gravou agendada",
      [lida.estado, lida.ultimoDiaDePostagem, lida.volta, lida.ml, lida.li, lida.agendadoEm],
      ["agendada", "2026-12-22", "2027-01-05", "prazo", true, new Date(agora).toISOString()],
    );
    conferir("agendar esvazia as duas tabelas", [await prisma.feriasDoAnuncioML.count(), await prisma.feriasDoProdutoLI.count()], [0, 0]);
    await B.pedirDesligamento({ agora: sp("2026-12-26") });
    conferir("pedir desligamento grava a hora", (await B.lerFerias()).desligarPedidoEm, new Date(sp("2026-12-26")).toISOString());
    await B.gravarFerias({ resumoDaRodada: { dia: "2026-12-26", dias: 10 } });
    const depois = await B.lerFerias();
    conferir("gravarFerias junta sem perder o resto", [depois.resumoDaRodada.dias, depois.volta, Boolean(depois.desligarPedidoEm)], [10, "2027-01-05", true]);
    await B.cancelarFerias();
    conferir("cancelar apaga a configuracao", await B.lerFerias(), null);
    conferir("desligar sem ferias nao cria nada", [(await B.pedirDesligamento({ agora })).ok, await B.lerFerias()], [false, null]);
  }
} finally {
  await limpar();
  await devolverFerias();
  await prisma.$disconnect();
}

console.log(falhas ? `\n${falhas} FALHA(S)` : "\ntudo certo");
process.exit(falhas ? 1 : 0);
