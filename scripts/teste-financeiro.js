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
  // Contas esperadas de uma venda (pura; o pedido tem a forma da linha do banco: Decimal e Date)
  // -------------------------------------------------------------------------
  const { SELECT_DO_PEDIDO, contasEsperadasDoPedido } = await import("../src/lib/financeiro/doPedido.js");
  const CONFIG = { desde: new Date("2026-12-01T00:00:00Z"), repasseLI: { pix: 2 } };
  const TAXAS_LI = { pagamento: [{ tipo: "pix", percentual: 0.01, fixa: 0 }], padrao: { percentual: 0, fixa: 0, frete: 0 } };
  const esperadas = (pedido, mais = {}) => contasEsperadasDoPedido(pedido, { taxasLI: TAXAS_LI, config: CONFIG, ...mais });
  const venda = (origem, mais = {}) => ({
    origem,
    status: "PAGO",
    dataDaVenda: new Date("2026-12-10T15:00:00Z"),
    total: new Prisma.Decimal("100.00"),
    numeroDaVenda: 311,
    pagamento: [],
    historico: [],
    mercadoPago: null,
    real: null,
    estimativa: null,
    emMediacao: false,
    ...mais,
  });
  const NADA = { gera: false, cancelar: false, contas: [] };

  const doBling = esperadas(
    venda("BLING", {
      status: "AGUARDANDO_PAGAMENTO",
      pagamento: [
        { forma: "Boleto", tipo: null, parcelas: 3, parcela: 1, vencimento: "2027-01-07", valor: 33.33 },
        { forma: "Boleto", tipo: null, parcelas: 3, parcela: 2, vencimento: null, valor: 33.33 },
        { forma: null, tipo: null, parcelas: 3, parcela: 3, vencimento: "2027-03-04", valor: 33.34 },
      ],
    }),
  );
  const parcelaDoBling = (parcela, valor, vencimento, forma = "Boleto") => ({
    parcela, parcelas: 3, grupo: "A_PRAZO", valor, vencimento, forma, descricao: "Venda 311", quitar: null, estornada: false,
  });
  conferir("Bling 3 parcelas", doBling, {
    gera: true,
    cancelar: false,
    contas: [parcelaDoBling(1, 33.33, "2027-01-07"), parcelaDoBling(2, 33.33, "2026-12-10"), parcelaDoBling(3, 33.34, "2027-03-04", null)],
  });
  conferir("Bling sem pagamento", esperadas(venda("BLING")).contas.map((c) => [c.parcela, c.parcelas, c.valor, c.vencimento, c.forma]), [[1, 1, 100, "2026-12-10", null]]);
  conferir("Bling: parcela sem valor nao vira conta e nao muda a posicao das outras",
    esperadas(venda("BLING", { pagamento: [{ valor: 0, vencimento: "2027-01-01" }, { valor: 100, vencimento: "2027-02-01" }] })).contas.map((c) => [c.parcela, c.parcelas, c.valor]), [[2, 2, 100]]);
  conferir("Bling de total zero", esperadas(venda("BLING", { total: 0 })), NADA);
  conferir("Bling antes do corte gera", esperadas(venda("BLING", { dataDaVenda: new Date("2026-11-05T15:00:00Z") })).gera, true);
  conferir("Bling sem corte gera", esperadas(venda("BLING"), { config: { desde: null, repasseLI: {} } }).gera, true);
  conferir("descricao com OC", esperadas(venda("BLING"), { oc: " 2822 " }).contas[0].descricao, "Venda 311 · OC 2822");
  // 23h30 de 10/12 em Sao Paulo = 02h30 do dia 11 no UTC.
  conferir("venda as 23h30 vence no dia de SP", esperadas(venda("BLING", { dataDaVenda: new Date("2026-12-11T02:30:00Z") })).contas[0].vencimento, "2026-12-10");

  const liberadoNoMP = { liquido: 41.3, liberacao: "2026-12-20T03:00:00Z", liberado: true, estornado: false };
  const doML = (mais) => esperadas(venda("MERCADO_LIVRE", mais));
  conferir("ML liberado", doML({ pagamento: [{ forma: "master", status: "rejected" }, { forma: "pix", status: "approved" }], mercadoPago: liberadoNoMP }), {
    gera: true,
    cancelar: false,
    contas: [
      { parcela: 1, parcelas: 1, grupo: "MERCADO_LIVRE", valor: 41.3, vencimento: "2026-12-20", forma: "pix", descricao: "Venda 311", quitar: { data: "2026-12-20", contaBancaria: "Mercado Pago" }, estornada: false },
    ],
  });
  const resumoDoML = (mais) => doML(mais).contas.map((c) => [c.valor, c.vencimento, c.quitar, c.estornada]);
  conferir("ML liberacao de madrugada no UTC = dia de SP", resumoDoML({ mercadoPago: { ...liberadoNoMP, liberacao: "2026-12-20T02:00:00Z", liberado: false } }), [[41.3, "2026-12-19", null, false]]);
  // O `total` leva o frete do comprador; o Mercado Pago credita receita - comissao - tarifa - frete (o que a conferencia bate).
  const REAL = { receita: 90, comissao: 12.5, tarifaFixa: 1, frete: 8.23, imposto: 5.4, custo: 30, lucro: 32.87 };
  conferir("ML sem Mercado Pago: pelo real", resumoDoML({ real: REAL }), [[68.27, "2026-12-10", null, false]]);
  conferir("ML sem Mercado Pago nem real: pela estimativa", resumoDoML({ estimativa: { ...REAL, frete: 10 } }), [[66.5, "2026-12-10", null, false]]);
  conferir("ML sem conta nenhuma: o total", resumoDoML({ estimativa: { receita: 0, origem: null } }), [[100, "2026-12-10", null, false]]);
  conferir("ML liquido ainda nulo: pelo real", resumoDoML({ real: REAL, mercadoPago: { liquido: null, liberacao: null, liberado: false, estornado: false } }), [[68.27, "2026-12-10", null, false]]);
  conferir("ML de liquido zero ou negativo", [doML({ mercadoPago: { ...liberadoNoMP, liquido: 0 } }), doML({ mercadoPago: { ...liberadoNoMP, liquido: -3 } })], [NADA, NADA]);
  conferir("ML aguardando pagamento", doML({ status: "AGUARDANDO_PAGAMENTO" }), NADA);
  conferir("ML de pago em diante", ["PAGO", "AGUARDANDO_PECAS", "EM_SEPARACAO", "ENVIADO", "ENTREGUE", "FINALIZADO"].map((status) => doML({ status }).gera), Array(6).fill(true));
  // Estornado: so o pagamento do frete continua aprovado, e o "liquido" dele (R$8) nao e o da venda.
  const estornadoNoMP = { liquido: 8, liberacao: "2026-12-20T03:00:00Z", liberado: true, estornado: true };
  conferir("ML estornado nunca quita", resumoDoML({ real: REAL, mercadoPago: estornadoNoMP }), [[68.27, "2026-12-10", null, true]]);
  conferir("ML estornado de valor zero ainda chega para cancelar", resumoDoML({ total: 0, mercadoPago: estornadoNoMP }), [[0, "2026-12-10", null, true]]);
  conferir("ML em mediacao: dinheiro preso nao e estorno", resumoDoML({ real: REAL, mercadoPago: estornadoNoMP, emMediacao: true }), [[68.27, "2026-12-10", null, false]]);
  conferir("ML em mediacao com o dinheiro liberado segue quitada", resumoDoML({ mercadoPago: liberadoNoMP, emMediacao: true })[0][2], { data: "2026-12-20", contaBancaria: "Mercado Pago" });

  // 30/11 as 23h30 de SP ja e 01/12 no UTC: o corte e pelo dia de SP.
  const noCorte = (dataDaVenda, origem = "MERCADO_LIVRE") => esperadas(venda(origem, { dataDaVenda: new Date(dataDaVenda) })).gera;
  conferir("corte do ML e da LI", [noCorte("2026-12-01T02:30:00Z"), noCorte("2026-12-01T03:00:00Z"), noCorte("2026-12-01T02:30:00Z", "LOJA_INTEGRADA"), noCorte("2026-12-01T03:00:00Z", "LOJA_INTEGRADA")], [false, true, false, true]);
  conferir("sem corte configurado, ML e LI nao geram", ["MERCADO_LIVRE", "LOJA_INTEGRADA"].map((origem) => esperadas(venda(origem), { config: { desde: null, repasseLI: {} } })), [NADA, NADA]);

  const daLI = (mais, opcoes) => esperadas(venda("LOJA_INTEGRADA", { pagamento: [{ forma: "Pix", tipo: "pix", parcelas: 1, valor: 100, valorPago: 100 }], ...mais }), opcoes);
  const PAGO_EM = [
    { em: "2026-12-10T15:00:00.000Z", statusDaOrigem: "aguardando_pagamento" },
    { em: "2026-12-13T02:30:00.000Z", statusDaOrigem: "pedido_pago" },
  ];
  conferir("LI Pix: taxa e repasse a partir do pagamento", daLI({ historico: PAGO_EM }), {
    gera: true,
    cancelar: false,
    contas: [{ parcela: 1, parcelas: 1, grupo: "LOJA_INTEGRADA", valor: 99, vencimento: "2026-12-14", forma: "Pix", descricao: "Venda 311", quitar: null, estornada: false }],
  });
  const resumoDaLI = (mais, opcoes) => daLI(mais, opcoes).contas.map((c) => [c.valor, c.vencimento]);
  conferir("LI sem o pagamento no historico: dia da venda", resumoDaLI({}), [[99, "2026-12-12"]]);
  conferir("LI sem taxa nem repasse da forma", resumoDaLI({ pagamento: [{ forma: "Boleto", tipo: "boleto" }] }), [[100, "2026-12-10"]]);
  conferir("LI sem taxas cadastradas", resumoDaLI({}, { taxasLI: null }), [[100, "2026-12-12"]]);
  conferir("LI: taxa fixa maior que a venda", daLI({ total: 1 }, { taxasLI: { pagamento: [{ tipo: "pix", percentual: 0, fixa: 2 }] } }), NADA);
  conferir("LI aguardando pagamento", daLI({ status: "AGUARDANDO_PAGAMENTO" }), NADA);

  conferir(
    "cancelada ou devolvida",
    ["BLING", "MERCADO_LIVRE", "LOJA_INTEGRADA"].flatMap((origem) => ["CANCELADO", "DEVOLVIDO"].map((status) => esperadas(venda(origem, { status })))),
    Array(6).fill({ gera: false, cancelar: true, contas: [] }),
  );
  conferir("canal sem regra", esperadas(venda("SHOPEE")), NADA);
  // A lista e o contrato com quem le a linha: campo que a regra usa e o select esquece viraria valor errado em silencio.
  const lidos = new Set();
  const espiao = (pedido) => new Proxy(pedido, { get: (alvo, campo) => (lidos.add(campo), alvo[campo]) });
  for (const origem of ["BLING", "MERCADO_LIVRE", "LOJA_INTEGRADA"]) esperadas(espiao(venda(origem)));
  conferir("SELECT_DO_PEDIDO cobre tudo o que a regra le", [...lidos].filter((campo) => !SELECT_DO_PEDIDO[campo]), []);
  conferir("SELECT_DO_PEDIDO existe na tabela", await prisma.pedidoDeVenda.findFirst({ select: SELECT_DO_PEDIDO }).then(() => true, (erro) => erro.message), true);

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
