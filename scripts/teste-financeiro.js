import "dotenv/config";

/**
 * Testes das contas a receber (spec 2026-12-25-contas-a-receber-design.md). SEM rede.
 *
 *   npm run teste:financeiro
 *
 * Os blocos com banco so escrevem ZZ-FIN-* (clientes "ZZ FIN *", pedidos ZZ-FIN-*), apagados no comeco e no fim.
 */

const { register } = await import("node:module");
const { pathToFileURL } = await import("node:url");
register(new URL("./resolver-alias.js", import.meta.url), pathToFileURL("./"));

const { prisma } = await import("../src/lib/db.js");

let falhas = 0;
function conferir(nome, obtido, esperado) {
  const ok = JSON.stringify(obtido) === JSON.stringify(esperado);
  if (!ok) falhas++;
  console.log(
    `${ok ? "ok   " : "FALHA"} ${nome}${ok ? "" : ` -> obtido ${JSON.stringify(obtido)}, esperado ${JSON.stringify(esperado)}`}`,
  );
}

try {
  // -------------------------------------------------------------------------
  // Regras puras
  // -------------------------------------------------------------------------
  const R = await import("../src/lib/financeiro/regras.js");
  const { hojeEmSaoPaulo } = await import("../src/lib/propostas/regras.js");
  const { Prisma } = await import("../src/generated/prisma/client.ts");

  conferir("numero a receber", [R.numeroDaConta(1), R.numeroDaConta(12345)], ["CR-0001", "CR-12345"]);
  conferir("numero a pagar", R.numeroDaConta(7, "PAGAR"), "CP-0007");

  conferir("falta um centavo", R.falta({ valor: 10, valorBaixado: 9.99 }), 0.01);
  conferir("falta nunca negativa", R.falta({ valor: 10, valorBaixado: 11 }), 0);
  conferir("falta com Decimal", R.falta({ valor: new Prisma.Decimal("100.10"), valorBaixado: new Prisma.Decimal("0.20") }), 99.9);

  const parcelas = R.parcelasManuais({ valor: 100, parcelas: 3, primeiroVencimento: "2027-01-31" });
  conferir("parcelas numeros", parcelas.map((p) => p.parcela), [1, 2, 3]);
  conferir("parcelas valores", parcelas.map((p) => p.valor), [33.33, 33.33, 33.34]);
  conferir("parcelas vencimentos", parcelas.map((p) => p.vencimento), ["2027-01-31", "2027-02-28", "2027-03-31"]);
  conferir(
    "parcelas viram o ano (bissexto)",
    R.parcelasManuais({ valor: "0.05", parcelas: 3, primeiroVencimento: new Date("2027-12-31T00:00:00Z") }),
    [
      { parcela: 1, valor: 0.01, vencimento: "2027-12-31" },
      { parcela: 2, valor: 0.01, vencimento: "2028-01-31" },
      { parcela: 3, valor: 0.03, vencimento: "2028-02-29" },
    ],
  );

  const HOJE = "2026-12-25";
  const conta = (mais = {}) => ({ valor: 100, valorBaixado: 0, vencimento: HOJE, status: "ABERTA", grupo: "A_PRAZO", ...mais });
  const situacao = (mais, hoje = HOJE) => R.situacaoDaConta(conta(mais), hoje);

  conferir("vence hoje", situacao(), { chave: "VENCE_HOJE", texto: "Vence hoje", tom: "ambar", dias: 0 });
  conferir("atrasada", situacao({ vencimento: "2026-12-24" }), { chave: "ATRASADA", texto: "Atrasada", tom: "vermelho", dias: 1 });
  conferir("a vencer", situacao({ vencimento: "2026-12-30" }), { chave: "A_VENCER", texto: "A vencer", tom: "cinza", dias: -5 });
  conferir("outro atrasa", situacao({ grupo: "OUTRO", vencimento: "2026-12-18" }).chave, "ATRASADA");
  conferir(
    "ML vencida",
    situacao({ grupo: "MERCADO_LIVRE", vencimento: "2026-12-20" }),
    { chave: "AGUARDANDO_LIBERACAO", texto: "Aguardando liberação", tom: "ambar", dias: 5 },
  );
  conferir(
    "LI vencida",
    situacao({ grupo: "LOJA_INTEGRADA", vencimento: "2026-12-20", status: "PARCIAL" }),
    { chave: "AGUARDANDO_REPASSE", texto: "Aguardando repasse", tom: "ambar", dias: 5 },
  );
  conferir("recebida", situacao({ status: "QUITADA", vencimento: "2026-12-01" }), { chave: "RECEBIDA", texto: "Recebida", tom: "verde", dias: 24 });
  conferir("cancelada", situacao({ status: "CANCELADA", vencimento: "2026-12-01" }).chave, "CANCELADA");
  conferir("parcial em dia", situacao({ status: "PARCIAL", vencimento: "2026-12-30" }), { chave: "PARCIAL", texto: "Parcial", tom: "azul", dias: -5 });
  conferir("parcial vencendo hoje", situacao({ status: "PARCIAL" }).chave, "PARCIAL");
  conferir(
    "parcial atrasada",
    situacao({ status: "PARCIAL", vencimento: "2026-12-24" }),
    { chave: "ATRASADA", texto: "Atrasada (parcial)", tom: "vermelho", dias: 1 },
  );

  // 23h30 de 25/12 em Sao Paulo ja e dia 26 no UTC: a conta de hoje nao pode virar atrasada.
  const hojeDeNoite = hojeEmSaoPaulo(new Date("2026-12-26T02:30:00Z"));
  conferir("virada do dia: hoje de SP", hojeDeNoite, "2026-12-25");
  conferir(
    "virada do dia: coluna DATE",
    situacao({ vencimento: new Date("2026-12-25T00:00:00Z") }, hojeDeNoite).chave,
    "VENCE_HOJE",
  );

  const erroDaBaixa = (baixa, mais) => R.validarBaixa(baixa, conta({ valor: 100, valorBaixado: 60, ...mais }), HOJE);
  conferir("baixa zero", erroDaBaixa({ valor: 0, data: HOJE }), { ok: false, erro: "Informe um valor maior que zero." });
  conferir("baixa sem valor", erroDaBaixa({ valor: "abc", data: HOJE }).erro, "Informe um valor maior que zero.");
  conferir("baixa acima", erroDaBaixa({ valor: 40.01, data: HOJE }), { ok: false, erro: "O valor passa do que falta (R$40,00)." });
  conferir("baixa amanha", erroDaBaixa({ valor: 1, data: "2026-12-26" }), { ok: false, erro: "A data não pode ser no futuro." });
  conferir("baixa sem data", erroDaBaixa({ valor: 1, data: "2026-02-30" }), { ok: false, erro: "Informe a data do recebimento." });
  conferir("baixa cancelada", erroDaBaixa({ valor: 1, data: HOJE }, { status: "CANCELADA" }), { ok: false, erro: "A conta está cancelada." });
  conferir("baixa exata", erroDaBaixa({ valor: "40.00", data: HOJE }), { ok: true, erro: null });
  conferir("baixa de um centavo", erroDaBaixa({ valor: new Prisma.Decimal("0.01"), data: new Date("2026-12-01T00:00:00Z") }).ok, true);

  const manual = (mais) => R.validarContaManual({ nome: "ZZ FIN Pessoa", valor: 100, vencimento: HOJE, parcelas: 1, ...mais });
  conferir("manual ok", manual(), { ok: true, erros: {} });
  conferir("manual so com cliente", manual({ nome: "", clienteId: "abc" }).ok, true);
  conferir("manual com primeiroVencimento e sem parcelas", manual({ vencimento: undefined, primeiroVencimento: HOJE, parcelas: undefined }).ok, true);
  conferir(
    "manual vazia",
    manual({ nome: "  ", valor: 0, vencimento: "25/12/2026", parcelas: 61, descricao: "x".repeat(201) }),
    {
      ok: false,
      erros: {
        nome: "Informe o cliente ou o nome.",
        valor: "Informe um valor maior que zero.",
        vencimento: "Informe um vencimento válido.",
        parcelas: "Informe de 1 a 60 parcelas.",
        descricao: "A descrição tem no máximo 200 caracteres.",
      },
    },
  );
  conferir("manual parcelas quebradas", [manual({ parcelas: 0 }).ok, manual({ parcelas: 1.5 }).ok, manual({ parcelas: "60" }).ok], [false, false, true]);
  conferir("manual parcela de zero", manual({ valor: 0.02, parcelas: 3 }).erros, { valor: "O valor é pequeno demais para tantas parcelas." });

  const topo = R.totaisDoTopo(
    [
      conta({ valor: 10, vencimento: "2026-12-20" }),
      conta({ valor: 20, valorBaixado: 5, status: "PARCIAL" }),
      conta({ valor: 30, vencimento: "2026-12-30" }),
      conta({ valor: 40, vencimento: "2027-01-24" }),
      conta({ valor: 50, grupo: "MERCADO_LIVRE", vencimento: "2026-12-10" }),
      conta({ valor: 60, status: "QUITADA", valorBaixado: 60 }),
      conta({ valor: 70, status: "CANCELADA" }),
    ],
    HOJE,
  );
  conferir("topo", topo, {
    atrasadas: { valor: 10, n: 1 },
    hoje: { valor: 15, n: 1 },
    seteDias: { valor: 30, n: 1 },
    aReceber: { valor: 145, n: 5 },
  });
  conferir(
    "topo: sete dias vai ate o 7o",
    R.totaisDoTopo([conta({ valor: 0.1, vencimento: "2027-01-01" }), conta({ valor: 0.2, vencimento: "2027-01-01" }), conta({ vencimento: "2027-01-02" })], HOJE).seteDias,
    { valor: 0.3, n: 2 },
  );

  // -------------------------------------------------------------------------
  // Banco e acessos
  // -------------------------------------------------------------------------
  const TABELAS = ["ContaFinanceira", "BaixaDeConta", "AnexoDeConta", "CobrancaDeConta", "ContaBancaria", "ConfigFinanceira"];
  const contarTabelas = async () =>
    (
      await prisma.$queryRaw`SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema = current_schema() AND table_name = ANY(${TABELAS})`
    )[0].n;
  conferir("tabelas", await contarTabelas(), 6);

  const contas = await prisma.$queryRaw`SELECT nome FROM "ContaBancaria" ORDER BY ordem`.catch(() => []);
  conferir("contas bancarias semeadas", contas.map((conta) => conta.nome), ["Banrisul", "Nubank", "Mercado Pago", "Caixa"]);

  const config = await prisma.$queryRaw`SELECT id, "telegramHora" FROM "ConfigFinanceira"`.catch(() => []);
  conferir("configuracao semeada", config, [{ id: "financeiro", telegramHora: 8 }]);

  // O indice parcial so existe no SQL: um `migrate diff` descuidado o apaga e a mesma venda passa a gerar conta em dobro.
  const indice = await prisma.$queryRaw`SELECT indexdef FROM pg_indexes WHERE indexname = 'ContaFinanceira_venda_parcela'`;
  conferir("indice parcial", /UNIQUE INDEX .* WHERE .*VENDA.*CANCELADA/.test(indice[0]?.indexdef ?? ""), true);

  const { recursoPorId } = await import("../src/lib/acessos/recursos.js");
  conferir(
    "recursos",
    ["tela.financeiro.receber", "acao.financeiro.baixar"].map((id) => [recursoPorId(id)?.tipo ?? null, recursoPorId(id)?.pai ?? null]),
    [
      ["tela", "tela.financeiro"],
      ["acao", "tela.financeiro.receber"],
    ],
  );
} finally {
  await prisma.$disconnect();
}

console.log(falhas === 0 ? "\nTodas as asserções passaram." : `\n${falhas} asserção(ões) falharam.`);
process.exit(falhas === 0 ? 0 : 1);
