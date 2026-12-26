import "dotenv/config";
import { readdirSync } from "node:fs";
import { readFile, rm } from "node:fs/promises";
import path from "node:path";

/**
 * Testes das contas a receber (spec 2026-12-25-contas-a-receber-design.md). SEM rede.
 *
 *   npm run teste:financeiro
 *   npm run teste:financeiro -- --manter   (deixa contas ZZ FIN variadas para conferir a tela; a proxima rodada as apaga)
 *
 * Os blocos com banco so escrevem ZZ-FIN-* (clientes "ZZ FIN *", pedidos ZZ-FIN-*), apagados no comeco e no fim.
 */

const { register } = await import("node:module");
const { pathToFileURL } = await import("node:url");
register(new URL("./resolver-alias.js", import.meta.url), pathToFileURL("./"));

const { prisma } = await import("../src/lib/db.js");

const MANTER = process.argv.includes("--manter");

let falhas = 0;
function conferir(nome, obtido, esperado) {
  const ok = JSON.stringify(obtido) === JSON.stringify(esperado);
  if (!ok) falhas++;
  console.log(
    `${ok ? "ok   " : "FALHA"} ${nome}${ok ? "" : ` -> obtido ${JSON.stringify(obtido)}, esperado ${JSON.stringify(esperado)}`}`,
  );
}

/** Contas antes dos pedidos: o pedido apagado so solta a conta (SetNull), e ela ficaria orfa no banco. */
async function limpar() {
  const pedidos = { OR: [{ numero: { startsWith: "ZZ-FIN-" } }, { nomeDoComprador: { startsWith: "ZZ FIN" } }] };
  const dasContas = { OR: [{ pedido: pedidos }, { nomeDaPessoa: { startsWith: "ZZ FIN" } }] };
  // A pasta dos anexos nao sai junto com a linha no banco.
  const { RAIZ_FINANCEIRO } = await import("../src/lib/financeiro/arquivos.js");
  for (const { id } of await prisma.contaFinanceira.findMany({ where: dasContas, select: { id: true } })) {
    await rm(path.join(RAIZ_FINANCEIRO, id), { recursive: true, force: true });
  }
  await prisma.contaFinanceira.deleteMany({ where: dasContas });
  await prisma.reclamacaoML.deleteMany({ where: { id: { startsWith: "ZZ-FIN-" } } });
  await prisma.propostaParaCliente.deleteMany({ where: { pedidoDeVendaBlingId: { startsWith: "ZZ-FIN-" } } });
  await prisma.rascunhoDeVenda.deleteMany({ where: { blingPedidoId: { startsWith: "ZZ-FIN-" } } });
  await prisma.pedidoDeVenda.deleteMany({ where: pedidos });
  await prisma.cliente.deleteMany({ where: { nome: { startsWith: "ZZ FIN" } } });
  // Depois das contas: a baixa segura a conta bancaria (Restrict). A do Mercado Pago so e renomeada durante o teste.
  await prisma.contaBancaria.updateMany({ where: { id: "mercado-pago" }, data: { nome: "Mercado Pago" } });
  await prisma.contaBancaria.deleteMany({ where: { nome: { startsWith: "ZZ FIN" } } });
}

try {
  await limpar();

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

  // -------------------------------------------------------------------------
  // O que as janelas calculam antes de mandar (components/financeiro/contasDaJanela.js)
  // -------------------------------------------------------------------------
  {
    const J = await import("../src/components/financeiro/contasDaJanela.js");
    const ler = (...textos) => textos.map(J.valorDoCampo);
    conferir("campo de dinheiro: jeito brasileiro", ler("1.260,00", "1260,5", "100", "1.234", "0,05"), [1260, 1260.5, 100, 1234, 0.05]);
    conferir("campo de dinheiro: vazio e ilegivel", ler("", null, undefined, "abc", "1,2,3"), [null, null, null, null, null]);
    conferir("campo de dinheiro: virgula antes do ponto nao vira centavos", ler("1,234.56", "1,234,567.89", "12,3.4"), [null, null, null]);
    conferir("mudou: quem ia receber tudo recebe o que sobrou", [J.valorDepoisDaMudanca("500,00", 500, 320), J.valorDepoisDaMudanca("500", 500, 0)], ["320,00", "0,00"]);
    conferir("mudou: o valor parcial sai do campo, nunca vira o resto", [J.valorDepoisDaMudanca("100,00", 500, 400), J.valorDepoisDaMudanca("400", 500, 400), J.valorDepoisDaMudanca("", 500, 400)], ["", "", ""]);
    conferir("receber uma conta nao desmarca as outras", [J.marcadasDepoisDeReceber(["a", "b", "c"], ["b"]), J.marcadasDepoisDeReceber(["a", "b"], []), J.marcadasDepoisDeReceber(["a", "b", "c"], ["a", "c"])], [["a", "c"], ["a", "b"], ["b"]]);
    const situacoes = [["ABERTA", 10], ["PARCIAL", 1], ["QUITADA", 0], ["CANCELADA", 10], ["ABERTA", 0]];
    conferir("so aberta ou parcial com falta se recebe", situacoes.map(([status, falta]) => J.podeSerRecebida({ status, falta })), [true, true, false, false, false]);
  }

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

  const manual = (mais) => R.validarContaManual({ nome: "ZZ FIN Pessoa", valor: 100, primeiroVencimento: HOJE, parcelas: 1, ...mais });
  conferir("manual ok", manual(), { ok: true, erros: {} });
  conferir("manual so com cliente", manual({ nome: "", clienteId: "abc" }).ok, true);
  conferir("manual sem parcelas", manual({ parcelas: undefined }).ok, true);
  conferir("manual: o campo e primeiroVencimento, o mesmo de parcelasManuais", manual({ primeiroVencimento: undefined, vencimento: HOJE }).erros, { vencimento: "Informe um vencimento válido." });
  conferir("manual: valor maximo", [manual({ valor: 9_999_999.99 }).ok, manual({ valor: 10_000_000 }).erros, manual({ valor: Infinity }).erros], [true, { valor: "O valor é alto demais." }, { valor: "O valor é alto demais." }]);
  conferir(
    "manual vazia",
    manual({ nome: "  ", valor: 0, primeiroVencimento: "25/12/2026", parcelas: 61, descricao: "x".repeat(201) }),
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
  conferir(
    "manual: textos longos",
    manual({ nome: "x".repeat(161), documento: "x".repeat(121), forma: "x".repeat(61), observacoes: "x".repeat(2001) }).erros,
    { nome: "O nome tem no máximo 160 caracteres.", documento: "O documento tem no máximo 120 caracteres.", forma: "A forma tem no máximo 60 caracteres.", observacoes: "As observações têm no máximo 2000 caracteres." },
  );
  conferir("manual: no limite", manual({ nome: "x".repeat(160), documento: ` ${"x".repeat(120)} ` }).ok, true);
  conferir("manual parcelas quebradas", [manual({ parcelas: 0 }).ok, manual({ parcelas: 1.5 }).ok, manual({ parcelas: "60" }).ok], [false, false, true]);
  conferir("manual parcela de zero", manual({ valor: 0.02, parcelas: 3 }).erros, { valor: "O valor é pequeno demais para tantas parcelas." });

  conferir(
    "status pelo que ja entrou",
    [[100, 0], [100, 0.01], [100, "99.99"], [100, new Prisma.Decimal(100)], [0.3, 0.1 + 0.2]].map(([valor, valorBaixado]) => R.statusPeloRecebido({ valor, valorBaixado })),
    ["ABERTA", "PARCIAL", "PARCIAL", "QUITADA", "QUITADA"],
  );

  conferir(
    "valor editavel",
    [{}, { grupo: "LOJA_INTEGRADA" }, { temBaixaAutomatica: true }, { grupo: "MERCADO_LIVRE" }, { grupo: "MERCADO_LIVRE", aviso: { tipo: "vendaMudou" } }, { grupo: "MERCADO_LIVRE", aviso: { tipo: "estornoParcial" } }, { grupo: "MERCADO_LIVRE", aviso: { tipo: "estornoParcial" }, temBaixaAutomatica: true }, { status: "CANCELADA" }].map((mais) => R.valorEditavel(conta(mais))),
    [true, true, false, false, false, true, false, false],
  );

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
  // A venda vale, mas nao ha o que receber: a conta que existir sobra e a sincronizacao a cancela.
  const ZERADA = { gera: true, cancelar: false, contas: [] };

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
    parcela, parcelas: 3, grupo: "A_PRAZO", valor, vencimento, forma, descricao: "Venda 311", quitar: null, estornada: false, estornoParcial: false,
  });
  conferir("Bling 3 parcelas", doBling, {
    gera: true,
    cancelar: false,
    contas: [parcelaDoBling(1, 33.33, "2027-01-07"), parcelaDoBling(2, 33.33, "2026-12-10"), parcelaDoBling(3, 33.34, "2027-03-04", null)],
  });
  conferir("Bling sem pagamento", esperadas(venda("BLING")).contas.map((c) => [c.parcela, c.parcelas, c.valor, c.vencimento, c.forma]), [[1, 1, 100, "2026-12-10", null]]);
  conferir("Bling: parcela sem valor nao vira conta e nao muda a posicao das outras",
    esperadas(venda("BLING", { pagamento: [{ valor: 0, vencimento: "2027-01-01" }, { valor: 100, vencimento: "2027-02-01" }] })).contas.map((c) => [c.parcela, c.parcelas, c.valor]), [[2, 2, 100]]);
  conferir("Bling de total zero", esperadas(venda("BLING", { total: 0 })), ZERADA);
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
      { parcela: 1, parcelas: 1, grupo: "MERCADO_LIVRE", valor: 41.3, vencimento: "2026-12-20", forma: "pix", descricao: "Venda 311", quitar: { data: "2026-12-20", contaBancariaId: "mercado-pago" }, estornada: false, estornoParcial: false },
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
  conferir("ML de liquido zero ou negativo", [doML({ mercadoPago: { ...liberadoNoMP, liquido: 0 } }), doML({ mercadoPago: { ...liberadoNoMP, liquido: -3 } })], [ZERADA, ZERADA]);
  conferir("ML aguardando pagamento", doML({ status: "AGUARDANDO_PAGAMENTO" }), NADA);
  conferir("ML de pago em diante", ["PAGO", "AGUARDANDO_PECAS", "EM_SEPARACAO", "ENVIADO", "ENTREGUE", "FINALIZADO"].map((status) => doML({ status }).gera), Array(6).fill(true));
  // Estornado: so o pagamento do frete continua aprovado, e o "liquido" dele (R$8) nao e o da venda.
  const estornadoNoMP = { liquido: 8, liberacao: "2026-12-20T03:00:00Z", liberado: true, estornado: true };
  conferir("ML estornado nunca quita", resumoDoML({ real: REAL, mercadoPago: estornadoNoMP }), [[68.27, "2026-12-10", null, true]]);
  conferir("ML estornado de valor zero ainda chega para cancelar", resumoDoML({ total: 0, mercadoPago: estornadoNoMP }), [[0, "2026-12-10", null, true]]);
  conferir("ML em mediacao: dinheiro preso nao e estorno", resumoDoML({ real: REAL, mercadoPago: estornadoNoMP, emMediacao: true }), [[68.27, "2026-12-10", null, false]]);
  // Estorno parcial: parte do dinheiro ficou na loja, entao a conta nao e cancelada nem quitada sozinha.
  const parcialNoMP = { ...liberadoNoMP, estornado: true, estornoParcial: true };
  const doParcial = (mais) => doML({ real: REAL, mercadoPago: parcialNoMP, ...mais }).contas.map((c) => [c.quitar, c.estornada, c.estornoParcial]);
  conferir("ML com estorno parcial", [doParcial(), doParcial({ emMediacao: true })], [[[null, false, true]], [[null, false, false]]]);
  const { resumoDoMercadoPago } = await import("../src/lib/pedidos/mercadoPago.js");
  const pagamentoMP = (mais) => ({ id: 1, status: "approved", transaction_details: { net_received_amount: 40 }, money_release_status: "released", money_release_date: "2026-12-20T03:00:00Z", ...mais });
  const doFreteMP = (mais) => pagamentoMP({ id: 9, description: "marketplace_shipment", ...mais });
  const estornos = (pagamentos, frete = []) => { const r = resumoDoMercadoPago({ pagamentos, frete }); return [r.estornado, r.estornoParcial]; };
  conferir("resumo do MP: estorno parcial ou total", {
    semEstorno: estornos([pagamentoMP()]),
    parteDoPagamento: estornos([pagamentoMP({ transaction_amount_refunded: 5 })]),
    umDeDois: estornos([pagamentoMP(), pagamentoMP({ id: 2, status: "refunded" })]),
    total: estornos([pagamentoMP({ status: "refunded" })]),
    totalComFreteAprovado: estornos([pagamentoMP({ status: "refunded" })], [doFreteMP()]),
    soOFrete: estornos([pagamentoMP()], [doFreteMP({ status: "refunded" })]),
    // Pix vencido e depois o cartao: a tentativa cancelada nunca tirou dinheiro da loja. So ela, a venda nao tem dinheiro.
    pixVencidoECartao: estornos([pagamentoMP({ status: "cancelled" }), pagamentoMP({ id: 2 })], [doFreteMP({ status: "cancelled" })]),
    soCancelado: estornos([pagamentoMP({ status: "cancelled" })]),
  }, { semEstorno: [false, false], parteDoPagamento: [true, true], umDeDois: [true, true], total: [true, false], totalComFreteAprovado: [true, false], soOFrete: [true, true], pixVencidoECartao: [false, false], soCancelado: [true, false] });
  conferir("resumo do MP: em mediacao", [[pagamentoMP()], [pagamentoMP({ status: "in_mediation" })]].map((pagamentos) => resumoDoMercadoPago({ pagamentos }).emMediacao), [false, true]);
  conferir("ML em mediacao so pelo Mercado Pago", [resumoDoML({ real: REAL, mercadoPago: { ...estornadoNoMP, emMediacao: true } }), doParcial({ mercadoPago: { ...parcialNoMP, emMediacao: true } })], [[[68.27, "2026-12-10", null, false]], [[null, false, false]]]);
  conferir("ML em mediacao com o dinheiro liberado segue quitada", resumoDoML({ mercadoPago: liberadoNoMP, emMediacao: true })[0][2], { data: "2026-12-20", contaBancariaId: "mercado-pago" });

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
    contas: [{ parcela: 1, parcelas: 1, grupo: "LOJA_INTEGRADA", valor: 99, vencimento: "2026-12-14", forma: "Pix", descricao: "Venda 311", quitar: null, estornada: false, estornoParcial: false }],
  });
  const resumoDaLI = (mais, opcoes) => daLI(mais, opcoes).contas.map((c) => [c.valor, c.vencimento]);
  conferir("LI sem o pagamento no historico: dia da venda", resumoDaLI({}), [[99, "2026-12-12"]]);
  conferir("LI sem taxa nem repasse da forma", resumoDaLI({ pagamento: [{ forma: "Boleto", tipo: "boleto" }] }), [[100, "2026-12-10"]]);
  conferir("LI sem taxas cadastradas", resumoDaLI({}, { taxasLI: null }), [[100, "2026-12-12"]]);
  conferir("LI: taxa fixa maior que a venda", daLI({ total: 1 }, { taxasLI: { pagamento: [{ tipo: "pix", percentual: 0, fixa: 2 }] } }), ZERADA);
  // O pedido traz a forma como a LI escreve, e a taxa e o prazo cadastrados tem de casar assim mesmo (25/12/2026).
  conferir("LI: instantPayment e o Pix das taxas", resumoDaLI({ pagamento: [{ forma: "Pix", tipo: "instantPayment" }] }), [[99, "2026-12-12"]]);
  // O credito lido no Pagali (Pix) ou no Mercado Pago (cartao) manda: valor, dia e a baixa sozinha.
  const noPagali = { origem: "PAGALI", liquido: 98.5, taxa: 1.5, liberacao: "2026-12-10T03:00:00.000Z", liberado: true, estornado: false, estornoParcial: false, emMediacao: false };
  const noCartao = { ...noPagali, origem: "MERCADO_PAGO", liquido: 96, taxa: 4, liberacao: "2027-01-09T14:00:00.000-04:00" };
  const creditoDaLI = (mercadoPago, mais) => daLI({ mercadoPago, ...mais }).contas.map((c) => [c.valor, c.vencimento, c.quitar, c.estornada, c.estornoParcial]);
  conferir("LI Pix liberado: recebida na conta Pagali", creditoDaLI(noPagali), [[98.5, "2026-12-10", { data: "2026-12-10", contaBancariaId: "pagali" }, false, false]]);
  conferir("LI cartao: a liberar e liberado", [creditoDaLI({ ...noCartao, liberado: false }), creditoDaLI(noCartao)], [[[96, "2027-01-09", null, false, false]], [[96, "2027-01-09", { data: "2027-01-09", contaBancariaId: "mercado-pago" }, false, false]]]);
  conferir("LI sem credito que case: como antes", creditoDaLI({ ...noPagali, liquido: null, taxa: null, liberacao: null, liberado: false, motivo: "x" }), [[99, "2026-12-12", null, false, false]]);
  conferir("LI estorno (total ou parcial) so avisa", [creditoDaLI({ ...noPagali, estornado: true }), creditoDaLI({ ...noPagali, estornado: true, estornoParcial: true })], Array(2).fill([[99, "2026-12-12", null, false, true]]));
  conferir("LI em mediacao espera", creditoDaLI({ ...noCartao, estornado: true, emMediacao: true }), [[99, "2026-12-12", null, false, false]]);
  conferir("LI: credito de origem desconhecida nunca quita", creditoDaLI({ ...noPagali, origem: null }), [[99, "2026-12-12", null, false, false]]);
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
  // Ha campo lido so no caminho do estorno.
  esperadas(espiao(venda("MERCADO_LIVRE", { mercadoPago: { estornado: true } })));
  conferir("SELECT_DO_PEDIDO cobre tudo o que a regra le", [...lidos].filter((campo) => !SELECT_DO_PEDIDO[campo]), []);
  conferir("SELECT_DO_PEDIDO existe na tabela", await prisma.pedidoDeVenda.findFirst({ select: SELECT_DO_PEDIDO }).then(() => true, (erro) => erro.message), true);

  // -------------------------------------------------------------------------
  // Sincronizacao com a venda (banco)
  // -------------------------------------------------------------------------
  const { sincronizarContasDoPedido } = await import("../src/lib/financeiro/doPedido.js");
  const { aplicarPedidoLido, criarClienteDoPedido, ehConflitoDeSerializacao, vincularCliente } = await import("../src/lib/pedidos/banco.js");
  const { marcarPedidosEmMediacao } = await import("../src/lib/pedidos/reclamacoesML.js");
  const { vazio } = await import("../src/lib/pedidos/normalizado.js");
  const AGORA = new Date("2026-12-25T15:00:00Z");
  const diaDe = (data) => data?.toISOString().slice(0, 10) ?? null;

  let sequencia = 0;
  const criarVenda = (origem, mais = {}) => {
    const numero = `ZZ-FIN-${(sequencia += 1)}`;
    return prisma.pedidoDeVenda.create({
      data: {
        origem, canal: origem, idExterno: numero, numero, dataDaVenda: new Date("2026-12-10T15:00:00Z"), atualizadoNaOrigemEm: AGORA, nomeDoComprador: "ZZ FIN Comprador",
        enderecoDeEntrega: {}, status: "PAGO", statusDaOrigem: "x", pagamento: [], envio: {}, historico: [], totalProdutos: 100, desconto: 0, freteCobrado: 0, total: 100, ...mais,
      },
    });
  };
  const parcelasBling = (...valores) => valores.map((valor, i) => ({ forma: "Boleto", valor, vencimento: `2027-0${i + 1}-07` }));
  const sincronizar = (id, mais = {}) => sincronizarContasDoPedido(id, prisma, { agora: AGORA, config: CONFIG, taxasLI: TAXAS_LI, ...mais });
  const mudarVenda = (id, data) => prisma.pedidoDeVenda.update({ where: { id }, data });
  const contasDe = (pedidoId) => prisma.contaFinanceira.findMany({ where: { pedidoId }, orderBy: { numero: "asc" }, include: { baixas: { orderBy: { criadoEm: "asc" } } } });
  const resumir = (contas) => contas.map((c) => [c.parcela, Number(c.valor), c.status, c.aviso?.tipo ?? null]);
  const resumoDe = async (pedidoId) => resumir(await contasDe(pedidoId));
  // O que a tarefa da baixa vai fazer pela tela: aqui direto no banco.
  const baixar = async (conta, valor, mais = {}) => {
    await prisma.baixaDeConta.create({ data: { contaId: conta.id, valor, data: new Date("2026-12-20T00:00:00Z"), criadoPor: "teste", ...mais } });
    await prisma.contaFinanceira.update({ where: { id: conta.id }, data: { valorBaixado: valor, status: valor >= Number(conta.valor) ? "QUITADA" : "PARCIAL" } });
  };
  const ZERO = { criadas: 0, atualizadas: 0, canceladas: 0, quitadas: 0, avisos: 0 };
  /** Roda de novo e confere que nada foi escrito: nem contagem, nem `atualizadoEm`. */
  const conferirParado = async (nome, id, mais = {}) => {
    const datas = async () => (await contasDe(id)).map((c) => c.atualizadoEm.getTime());
    const antes = await datas();
    const resultado = await sincronizar(id, { agora: new Date(AGORA.getTime() + 3600000), ...mais });
    conferir(`${nome}: de novo nao escreve nada`, [resultado, JSON.stringify(await datas()) === JSON.stringify(antes)], [ZERO, true]);
  };

  {
    const v = await criarVenda("BLING", { pagamento: parcelasBling(100, 100, 100), total: 300 });
    conferir("1a sincronizacao cria uma conta por parcela", await sincronizar(v.id), { ...ZERO, criadas: 3 });
    const [c1] = await contasDe(v.id);
    conferir(
      "conta criada",
      [c1.tipo, c1.origem, c1.grupo, c1.parcela, c1.parcelas, Number(c1.valor), diaDe(c1.vencimento), diaDe(c1.vencimentoOriginal), c1.forma, c1.nomeDaPessoa, c1.clienteId, c1.descricao, c1.status, c1.aviso],
      ["RECEBER", "VENDA", "A_PRAZO", 1, 3, 100, "2027-01-07", "2027-01-07", "Boleto", "ZZ FIN Comprador", null, `Venda ${v.numeroDaVenda}`, "ABERTA", null],
    );
    await conferirParado("venda igual", v.id);

    await mudarVenda(v.id, { pagamento: parcelasBling(100, 120, 100) });
    conferir("parcela aberta acompanha a venda", [await sincronizar(v.id), await resumoDe(v.id)], [{ ...ZERO, atualizadas: 1 }, [[1, 100, "ABERTA", null], [2, 120, "ABERTA", null], [3, 100, "ABERTA", null]]]);

    await baixar((await contasDe(v.id))[1], 50);
    await mudarVenda(v.id, { pagamento: parcelasBling(100, 150, 100) });
    conferir("com baixa so avisa", [await sincronizar(v.id), await resumoDe(v.id)], [{ ...ZERO, avisos: 1 }, [[1, 100, "ABERTA", null], [2, 120, "PARCIAL", "vendaMudou"], [3, 100, "ABERTA", null]]]);
    const aviso = (await contasDe(v.id))[1].aviso;
    conferir("texto do aviso", aviso, { em: AGORA.toISOString(), tipo: "vendaMudou", texto: "A venda mudou: parcela de R$120,00 para R$150,00" });
    await conferirParado("aviso ja dado", v.id);
    await mudarVenda(v.id, { pagamento: parcelasBling(100, 120, 100) });
    await sincronizar(v.id);
    conferir("a venda voltou ao valor da conta: o aviso some", (await resumoDe(v.id))[1], [2, 120, "PARCIAL", null]);
    await conferirParado("aviso retirado", v.id);

    // Vencimento trocado pelo dono na 1a: nao volta e nao e divergencia (quem mudou foi ele, nao a venda).
    await prisma.contaFinanceira.update({ where: { id: c1.id }, data: { vencimento: new Date("2027-02-20T00:00:00Z"), editadaAMao: true } });
    await conferirParado("vencimento editado a mao", v.id);
    await mudarVenda(v.id, { pagamento: [{ ...parcelasBling(100)[0], vencimento: "2027-01-15" }, ...parcelasBling(100, 120, 100).slice(1)] });
    await sincronizar(v.id);
    const editada = (await contasDe(v.id))[0];
    conferir("a venda muda o vencimento da editada: so avisa", [diaDe(editada.vencimento), editada.aviso?.texto], ["2027-02-20", "A venda mudou: vencimento de 07/01/2027 para 15/01/2027"]);

    // O dono edita valor e data (a tela zera `valorDaVenda`): a venda nao mudou, entao a base e refeita sem aviso.
    const editarNaTela = (id, dados) => prisma.contaFinanceira.update({ where: { id }, data: { ...dados, editadaAMao: true, valorDaVenda: null } });
    const comoFicou = async () => { const [c] = await contasDe(v.id); return [Number(c.valor), diaDe(c.vencimento), Number(c.valorDaVenda), diaDe(c.vencimentoOriginal), c.aviso?.texto ?? null]; };
    await editarNaTela(c1.id, { valor: 90 });
    await sincronizar(v.id);
    conferir("valor editado a mao nao e mudanca da venda", await comoFicou(), [90, "2027-02-20", 100, "2027-01-15", null]);
    await conferirParado("valor editado a mao", v.id);
    await mudarVenda(v.id, { pagamento: parcelasBling(130, 120, 100) });
    await sincronizar(v.id);
    conferir("depois a venda muda: avisa pelo que ela dizia", await comoFicou(), [90, "2027-02-20", 100, "2027-01-15", "A venda mudou: parcela de R$100,00 para R$130,00"]);
    await editarNaTela(c1.id, { valor: 125 });
    await sincronizar(v.id);
    conferir("editada de novo: o aviso sai", await comoFicou(), [125, "2027-02-20", 130, "2027-01-07", null]);

    await mudarVenda(v.id, { pagamento: parcelasBling(100, 120) });
    conferir("venda com menos parcelas cancela a que sobrou", [(await sincronizar(v.id)).canceladas, (await resumoDe(v.id))[2]], [1, [3, 100, "CANCELADA", null]]);
    conferir("as que ficam mostram o novo total de parcelas, a editada e a recebida em parte tambem", (await contasDe(v.id)).slice(0, 2).map((c) => [c.parcela, c.parcelas, c.status]), [[1, 2, "ABERTA"], [2, 2, "PARCIAL"]]);
    await mudarVenda(v.id, { pagamento: parcelasBling(100) });
    await sincronizar(v.id);
    conferir("a que sobrou com baixa fica, com aviso", (await contasDe(v.id))[1].aviso?.texto, "A venda mudou: esta parcela não existe mais");
    await conferirParado("sobra com baixa", v.id);

    await mudarVenda(v.id, { status: "CANCELADO" });
    conferir("venda cancelada", [await sincronizar(v.id), await resumoDe(v.id)], [{ ...ZERO, canceladas: 1, avisos: 1 }, [[1, 125, "CANCELADA", null], [2, 120, "QUITADA", "vendaCancelada"], [3, 100, "CANCELADA", null]]]);
    conferir("texto da venda cancelada", (await contasDe(v.id))[1].aviso?.texto, "Venda cancelada com valor recebido: devolver ao cliente");
    await conferirParado("venda cancelada", v.id);
    await mudarVenda(v.id, { status: "PAGO", pagamento: parcelasBling(100, 120) });
    await sincronizar(v.id);
    conferir("a venda voltou: a cancelada sozinha renasce numa linha nova e o aviso some", await resumoDe(v.id), [[1, 125, "CANCELADA", null], [2, 120, "PARCIAL", null], [3, 100, "CANCELADA", null], [1, 100, "ABERTA", null]]);

    await prisma.contaFinanceira.updateMany({ where: { pedidoId: v.id, parcela: 1, status: "ABERTA" }, data: { status: "CANCELADA", canceladaAMao: true } });
    await conferirParado("cancelada a mao nao renasce", v.id);
  }

  // A venda aberta (aba Pagamento): as contas dela, e quem pode ve-las.
  {
    const { lerPedidoDeVenda } = await import("../src/lib/pedidos/banco.js");
    const { projetarPedido } = await import("../src/lib/pedidos/projecao.js");
    const v = await criarVenda("BLING", { pagamento: parcelasBling(100, 100, 100), total: 300 });
    conferir("venda sem conta: lista vazia", (await lerPedidoDeVenda(v.id)).contas, []);
    await sincronizar(v.id);
    const criadas = await contasDe(v.id);
    await baixar(criadas[1], 40);
    const lida = await lerPedidoDeVenda(v.id);
    conferir(
      "a venda traz as contas na ordem da parcela",
      lida.contas,
      criadas.map((c, i) => ({
        id: c.id, codigo: `CR-${String(c.numero).padStart(4, "0")}`, grupo: "A_PRAZO", parcela: i + 1, parcelas: 3, valor: 100, valorBaixado: i === 1 ? 40 : 0, falta: i === 1 ? 60 : 100, vencimento: `2027-0${i + 1}-07`, status: i === 1 ? "PARCIAL" : "ABERTA", aviso: null,
      })),
    );
    conferir("a linha do Prisma nao vai junto (Decimal nao chega ao navegador)", "contasFinanceiras" in lida, false);
    const sem = (dado) => projetarPedido(lida, (id) => id !== dado);
    conferir("sem dado.financeiro as contas nao saem do servidor", ["contas" in sem("dado.financeiro"), sem("dado.custo").contas.length], [false, 3]);

    // Venda cancelada depois de receber uma parte: a loja deve ao cliente, e nao o contrario.
    await mudarVenda(v.id, { status: "CANCELADO" });
    await sincronizar(v.id);
    conferir("venda cancelada com valor recebido leva o aviso", (await lerPedidoDeVenda(v.id)).contas.map((c) => [c.parcela, c.status, c.falta, c.aviso?.tipo, c.aviso?.texto]), [[2, "QUITADA", 0, "vendaCancelada", "Venda cancelada com valor recebido: devolver ao cliente"]]);

    // A cancelada pela releitura fica no banco, mas a venda mostra a que vale; a cancelada pelo dono continua a vista.
    await prisma.contaFinanceira.updateMany({ where: { id: criadas[0].id }, data: { status: "CANCELADA" } });
    await prisma.contaFinanceira.updateMany({ where: { id: criadas[2].id }, data: { status: "CANCELADA", canceladaAMao: true } });
    const parcelasDe = async () => (await lerPedidoDeVenda(v.id)).contas.map((c) => [c.parcela, c.status]);
    conferir("a cancelada pela releitura some da venda", await parcelasDe(), [[2, "QUITADA"], [3, "CANCELADA"]]);
    await prisma.contaFinanceira.updateMany({ where: { id: criadas[1].id }, data: { status: "CANCELADA" } });
    conferir("com todas canceladas, todas aparecem", await parcelasDe(), [[1, "CANCELADA"], [2, "CANCELADA"], [3, "CANCELADA"]]);
  }

  {
    const v = await criarVenda("BLING");
    await sincronizar(v.id);
    await mudarVenda(v.id, { total: 0 });
    await sincronizar(v.id);
    conferir("venda que caiu a zero cancela a conta aberta", await resumoDe(v.id), [[1, 100, "CANCELADA", null]]);

    const li = await criarVenda("LOJA_INTEGRADA", { pagamento: [{ forma: "Pix", tipo: "pix" }] });
    await sincronizar(li.id);
    conferir("LI com a taxa do Pix", await resumoDe(li.id), [[1, 99, "ABERTA", null]]);
    // A conta que ja existia (as 5 em aberto da VPS) e recebida sozinha pelo liquido, no dia do pagamento.
    const mudarLI = async (id, dados) => { await mudarVenda(id, dados); return sincronizar(id); };
    const doPix = await criarVenda("LOJA_INTEGRADA", { pagamento: [{ forma: "Pix", tipo: "instantPayment" }] });
    await sincronizar(doPix.id);
    await mudarLI(doPix.id, { mercadoPago: noPagali });
    const [recebida] = await contasDe(doPix.id);
    conferir("LI Pix: conta aberta e recebida pelo liquido", [Number(recebida.valor), recebida.status, recebida.aviso, recebida.baixas.map((b) => [Number(b.valor), b.data.toISOString().slice(0, 10), b.contaBancariaId, b.automatica])], [98.5, "QUITADA", null, [[98.5, "2026-12-10", "pagali", true]]]);
    await conferirParado("LI Pix: lida de novo nao recebe duas vezes", doPix.id);
    await mudarLI(doPix.id, { mercadoPago: { ...noPagali, liquido: null, liberado: false, estornado: true } });
    conferir("LI estornada: so o aviso, o recebimento fica", [await resumoDe(doPix.id), (await contasDe(doPix.id))[0].aviso.texto, (await contasDe(doPix.id))[0].baixas.length], [[[1, 98.5, "QUITADA", "estornoParcial"]], "Estorno na Loja Integrada: confira o valor", 1]);
    await mudarLI(doPix.id, { status: "CANCELADO" });
    conferir("LI cancelada com estorno lido nao manda devolver de novo", [(await contasDe(doPix.id))[0].aviso.texto, (await contasDe(doPix.id))[0].baixas.length], ["Venda cancelada e com estorno: confira se o dinheiro já voltou ao cliente", 1]);

    const aLiberar = await criarVenda("LOJA_INTEGRADA", { pagamento: [{ forma: "Cartão", tipo: "creditCard" }], mercadoPago: { ...noCartao, liberado: false } });
    await sincronizar(aLiberar.id);
    conferir("LI cartao espera a liberacao", await resumoDe(aLiberar.id), [[1, 96, "ABERTA", null]]);
    await mudarLI(aLiberar.id, { mercadoPago: noCartao });
    conferir("LI cartao liberado e recebido no Mercado Pago", [await resumoDe(aLiberar.id), (await contasDe(aLiberar.id))[0].baixas[0].contaBancariaId], [[[1, 96, "QUITADA", null]], "mercado-pago"]);

    // Valor trocado a mao antes da leitura: o credito real vence, como no Mercado Livre.
    const editada = await criarVenda("LOJA_INTEGRADA", { pagamento: [{ forma: "Pix", tipo: "pix" }] });
    await sincronizar(editada.id);
    await prisma.contaFinanceira.updateMany({ where: { pedidoId: editada.id }, data: { valor: 80, editadaAMao: true } });
    await mudarLI(editada.id, { mercadoPago: noPagali });
    conferir("LI editada a mao fecha no credito", await resumoDe(editada.id), [[1, 98.5, "QUITADA", null]]);
    // Recebida a mao antes: nao entra de novo.
    const aMao = await criarVenda("LOJA_INTEGRADA", { pagamento: [{ forma: "Pix", tipo: "pix" }] });
    await sincronizar(aMao.id);
    await baixar((await contasDe(aMao.id))[0], 99);
    await mudarLI(aMao.id, { mercadoPago: noPagali });
    conferir("LI recebida a mao nao ganha segunda baixa", (await contasDe(aMao.id))[0].baixas.length, 1);
    conferir("nao gera e nao cancela = nao mexe", [await sincronizar(li.id, { config: { desde: null, repasseLI: {} } }), await resumoDe(li.id)], [ZERO, [[1, 99, "ABERTA", null]]]);
    conferir("pedido que nao existe", await sincronizar("nao-existe"), ZERO);
  }

  {
    // Sem `config`, a do banco: ML antes de a carga gravar o `desde` nao gera nada.
    const guardada = await prisma.configFinanceira.findUnique({ where: { id: "financeiro" } });
    try {
      const v = await criarVenda("MERCADO_LIVRE", { mercadoPago: liberadoNoMP });
      await prisma.configFinanceira.update({ where: { id: "financeiro" }, data: { desde: null } });
      conferir("config do banco sem `desde`", await sincronizarContasDoPedido(v.id), ZERO);
      await prisma.configFinanceira.update({ where: { id: "financeiro" }, data: { desde: new Date("2026-12-01T00:00:00Z") } });
      conferir("config do banco com `desde`", await sincronizarContasDoPedido(v.id), { ...ZERO, criadas: 1, quitadas: 1 });
    } finally {
      await prisma.configFinanceira.update({ where: { id: "financeiro" }, data: { desde: guardada.desde } });
    }
  }

  const baixasDe = (conta) => conta.baixas.map((b) => [Number(b.valor), diaDe(b.data), b.automatica, b.contaBancariaId, b.desfeitaPor]);
  {
    const v = await criarVenda("MERCADO_LIVRE", { real: REAL, mercadoPago: { ...liberadoNoMP, liberado: false } });
    await sincronizar(v.id);
    conferir("ML a liberar", await resumoDe(v.id), [[1, 41.3, "ABERTA", null]]);
    await mudarVenda(v.id, { mercadoPago: { ...liberadoNoMP, liquido: 41.5 } });
    conferir("ML liberado: valor novo e baixa automatica juntos", await sincronizar(v.id), { ...ZERO, atualizadas: 1, quitadas: 1 });
    const [quitada] = await contasDe(v.id);
    conferir("ML quitada", [quitada.status, Number(quitada.valorBaixado), quitada.quitadaEm?.toISOString(), baixasDe(quitada)], ["QUITADA", 41.5, AGORA.toISOString(), [[41.5, "2026-12-20", true, "mercado-pago", null]]]);
    await conferirParado("ML quitada", v.id);
    await mudarVenda(v.id, { mercadoPago: { ...liberadoNoMP, liquido: 40 } });
    await sincronizar(v.id);
    conferir("ML quitada com o liquido relido diferente: so o aviso", [await resumoDe(v.id), (await contasDe(v.id))[0].baixas.length], [[[1, 41.5, "QUITADA", "vendaMudou"]], 1]);

    // Em mediacao o dinheiro esta so preso, e o Mercado Pago pode mostrar isso antes da marca no pedido.
    await mudarVenda(v.id, { mercadoPago: { ...estornadoNoMP, emMediacao: true } });
    await conferirParado("ML em mediacao so pelo Mercado Pago", v.id);
    await mudarVenda(v.id, { emMediacao: true, mercadoPago: estornadoNoMP });
    await conferirParado("ML em mediacao", v.id);
    await mudarVenda(v.id, { emMediacao: false, mercadoPago: { ...liberadoNoMP, liquido: 30, estornado: true, estornoParcial: true } });
    await sincronizar(v.id);
    conferir("ML com estorno parcial: valor e baixa ficam", [await resumoDe(v.id), (await contasDe(v.id))[0].aviso?.texto, baixasDe((await contasDe(v.id))[0])], [[[1, 41.5, "QUITADA", "estornoParcial"]], "Estorno parcial no Mercado Pago: confira o valor", [[41.5, "2026-12-20", true, "mercado-pago", null]]]);
    await conferirParado("ML com estorno parcial", v.id);

    await mudarVenda(v.id, { mercadoPago: estornadoNoMP });
    conferir("ML estornado", [await sincronizar(v.id), await resumoDe(v.id)], [{ ...ZERO, canceladas: 1, avisos: 1 }, [[1, 41.5, "CANCELADA", "estornado"]]]);
    const [estornada] = await contasDe(v.id);
    conferir("ML estornado: a baixa fica na tabela, desfeita", [Number(estornada.valorBaixado), estornada.quitadaEm, estornada.aviso.texto, baixasDe(estornada), estornada.baixas[0].desfeitaEm?.toISOString()], [0, null, "Estornado pelo Mercado Pago", [[41.5, "2026-12-20", true, "mercado-pago", "sistema"]], AGORA.toISOString()]);
    await conferirParado("ML estornado", v.id);
    await mudarVenda(v.id, { mercadoPago: liberadoNoMP });
    conferir("o estorno era engano: renasce quitada", [await sincronizar(v.id), (await resumoDe(v.id))[1]], [{ ...ZERO, criadas: 1, quitadas: 1 }, [1, 41.3, "QUITADA", null]]);
    // Devolucao: o canal diz devolvido e o Mercado Pago ja tirou o dinheiro. Nao ha o que devolver ao cliente.
    await mudarVenda(v.id, { status: "DEVOLVIDO", mercadoPago: estornadoNoMP });
    await sincronizar(v.id);
    conferir("ML devolvido e estornado", (await resumoDe(v.id))[1], [1, 41.3, "CANCELADA", "estornado"]);
  }

  {
    const v = await criarVenda("MERCADO_LIVRE", { mercadoPago: { ...liberadoNoMP, liquido: 100, liberado: false } });
    await sincronizar(v.id);
    await baixar((await contasDe(v.id))[0], 30);
    await mudarVenda(v.id, { mercadoPago: { ...liberadoNoMP, liquido: 100 } });
    await sincronizar(v.id);
    conferir("liberado com parte ja recebida a mao: a automatica e so do que falta", (await contasDe(v.id)).map((c) => [c.status, Number(c.valorBaixado), c.baixas.map((b) => Number(b.valor))]), [["QUITADA", 100, [30, 70]]]);
    await mudarVenda(v.id, { mercadoPago: estornadoNoMP });
    await sincronizar(v.id);
    conferir("estornado com baixa a mao: so a automatica se desfaz", (await contasDe(v.id)).map((c) => [c.status, Number(c.valorBaixado), c.quitadaEm, c.aviso?.tipo]), [["QUITADA", 30, AGORA, "estornado"]]);
    await conferirParado("estornado com baixa a mao", v.id);

    // O fluxo da tentativa cancelada, do resumo ate a baixa.
    const pix = await criarVenda("MERCADO_LIVRE", { mercadoPago: resumoDoMercadoPago({ pagamentos: [pagamentoMP({ status: "cancelled" }), pagamentoMP({ id: 2 })] }) });
    await sincronizar(pix.id);
    conferir("Pix vencido e cartao aprovado: quita quando libera", await resumoDe(pix.id), [[1, 40, "QUITADA", null]]);

    // A conta parada pelo resumo guardado so anda com uma leitura nova: ele nao pode sair da fila do Mercado Pago.
    const { pedidosParaConferirNoMercadoPago } = await import("../src/lib/pedidos/banco.js");
    const velho = { liberado: true, lidoEm: "2026-12-25T00:00:00.000Z" };
    const naFila = [];
    for (const [status, mercadoPago, dias = 1] of [["ENTREGUE", velho], ["ENTREGUE", { ...velho, emMediacao: true }], ["CANCELADO", { ...velho, emMediacao: true }], ["CANCELADO", { ...velho, liberado: false }], ["ENTREGUE", { ...velho, liberado: false }, 100], ["ENTREGUE", { ...velho, emMediacao: true }, 100], ["ENTREGUE", { ...velho, emMediacao: true }, 181]]) {
      const parada = await criarVenda("MERCADO_LIVRE", { status, mercadoPago, dataDaVenda: new Date(AGORA.getTime() - dias * 86400000) });
      naFila.push((await pedidosParaConferirNoMercadoPago({ agora: AGORA, idsExternos: [parada.idExterno] })).length);
    }
    conferir("mediacao guardada continua na fila do Mercado Pago, por 180 dias", naFila, [0, 1, 1, 0, 0, 1, 0]);

    const nova = await criarVenda("MERCADO_LIVRE", { emMediacao: true, real: REAL });
    conferir("em mediacao sem conta ainda: cria", await sincronizar(nova.id), { ...ZERO, criadas: 1 });
    const doParcialNovo = await criarVenda("MERCADO_LIVRE", { real: REAL, mercadoPago: { ...liberadoNoMP, estornado: true, estornoParcial: true } });
    await sincronizar(doParcialNovo.id);
    conferir("estorno parcial na 1a leitura: nasce aberta, com o aviso", await resumoDe(doParcialNovo.id), [[1, 68.27, "ABERTA", "estornoParcial"]]);
  }

  {
    // Quem paga e a ordem de compra.
    const v = await criarVenda("BLING", { nomeDoComprador: null });
    await prisma.propostaParaCliente.create({ data: { numero: 990001, clienteNome: "ZZ FIN Cliente", validadeAte: AGORA, criadoPor: "teste", ocCliente: "2822", pedidoDeVendaBlingId: v.idExterno } });
    await sincronizar(v.id);
    conferir("OC da proposta e venda sem nome", (await contasDe(v.id)).map((c) => [c.descricao, c.nomeDaPessoa]), [[`Venda ${v.numeroDaVenda} · OC 2822`, "Sem nome"]]);
    const r = await criarVenda("BLING");
    await prisma.rascunhoDeVenda.create({ data: { numero: 990001, criadoPor: "teste", ocCliente: "77", blingPedidoId: r.idExterno } });
    await sincronizar(r.id);
    conferir("OC do rascunho de venda", (await contasDe(r.id))[0].descricao, `Venda ${r.numeroDaVenda} · OC 77`);

    await baixar((await contasDe(v.id))[0], 100);
    const cliente = await prisma.cliente.create({ data: { nome: "ZZ FIN Cliente" } });
    await vincularCliente(v.id, cliente.id);
    conferir("vincular o cliente leva a conta junto, mesmo recebida", (await contasDe(v.id)).map((c) => [c.clienteId === cliente.id, c.nomeDaPessoa, c.status]), [[true, "ZZ FIN Cliente", "QUITADA"]]);
    await prisma.cliente.delete({ where: { id: cliente.id } });
    await conferirParado("cliente apagado: a copia do nome fica", v.id);
    conferir("nome do cliente apagado", (await contasDe(v.id))[0].nomeDaPessoa, "ZZ FIN Cliente");
    const criado = await criarClienteDoPedido(r.id);
    conferir("criar o cliente do pedido leva a conta junto", (await contasDe(r.id))[0].clienteId, criado.clienteId);
  }

  {
    // A reclamacao aberta e a fechada mudam `emMediacao` fora da leitura do pedido.
    const v = await criarVenda("MERCADO_LIVRE", { emMediacao: true, status: "CANCELADO" });
    await prisma.contaFinanceira.create({ data: { tipo: "RECEBER", origem: "VENDA", grupo: "MERCADO_LIVRE", pedidoId: v.id, nomeDaPessoa: "ZZ FIN Comprador", valor: 10, vencimento: AGORA, vencimentoOriginal: AGORA } });
    await conferirParado("em mediacao, mesmo cancelada, nao mexe", v.id);
    const naMediacao = async () => (await prisma.pedidoDeVenda.findUnique({ where: { id: v.id }, select: { emMediacao: true } })).emMediacao;
    const comFalha = async (id, tx) => { await sincronizarContasDoPedido(id, tx); throw new Error("ZZ falha simulada"); };
    console.log("(a proxima linha de erro e do teste)");
    await marcarPedidosEmMediacao({ sincronizar: comFalha });
    conferir("fim da mediacao com falha nas contas: a marca fica, para a proxima volta tentar", [await naMediacao(), await resumoDe(v.id)], [true, [[1, 10, "ABERTA", null]]]);
    await marcarPedidosEmMediacao();
    conferir("a marca saiu", await naMediacao(), false);
    conferir("fim da mediacao sincroniza", await resumoDe(v.id), [[1, 10, "CANCELADA", null]]);
  }

  {
    // Duas ao mesmo tempo, dos tres jeitos: avulsa x avulsa, leitura x leitura e avulsa x leitura.
    const lido = (idExterno, mais = {}) => ({
      ...vazio(), origem: "BLING", canal: "BLING", idExterno, numero: idExterno, dataDaVenda: new Date("2026-12-10T15:00:00Z"), atualizadoNaOrigemEm: AGORA,
      comprador: { nome: "ZZ FIN Comprador", documento: null, email: null, telefone: null }, statusDaOrigem: "Em aberto", pagamento: parcelasBling(100, 100, 100),
      totais: { totalProdutos: 300, desconto: 0, freteCobrado: 0, total: 300 }, ...mais,
    });
    const semGatilhos = { agora: AGORA, aoLer: async () => {}, aoLerUltimaVenda: async () => {} };
    const quantas = async (id) => (await contasDe(id)).length;
    const v = await criarVenda("BLING", { pagamento: parcelasBling(100, 100, 100) });
    const pares = await Promise.all([sincronizar(v.id), sincronizar(v.id)]);
    conferir("duas avulsas ao mesmo tempo", [pares.map((p) => p.criadas).sort(), await quantas(v.id)], [[0, 3], 3]);
    const obtidos = [];
    for (let i = 0; i < 6; i += 1) {
      const l = await criarVenda("BLING", { pagamento: parcelasBling(100, 100, 100) });
      const juntas = i % 2 ? [aplicarPedidoLido(lido(l.idExterno), semGatilhos), sincronizar(l.id)] : [aplicarPedidoLido(lido(l.idExterno), semGatilhos), aplicarPedidoLido(lido(l.idExterno), semGatilhos)];
      const fim = await Promise.allSettled(juntas);
      obtidos.push([fim.map((f) => f.reason?.message ?? "ok"), await quantas(l.id)]);
    }
    conferir("leituras ao mesmo tempo: nenhuma se perde e nenhuma conta dobra", obtidos, Array(6).fill([["ok", "ok"], 3]));

    const novo = await aplicarPedidoLido(lido("ZZ-FIN-LIDO"), semGatilhos);
    conferir("a leitura do pedido cria as contas", await resumoDe(novo.id), [[1, 100, "ABERTA", null], [2, 100, "ABERTA", null], [3, 100, "ABERTA", null]]);
    const datas = (await contasDe(novo.id)).map((c) => c.atualizadoEm.getTime());
    await aplicarPedidoLido(lido("ZZ-FIN-LIDO"), semGatilhos);
    conferir("reler o pedido igual nao mexe nas contas", (await contasDe(novo.id)).map((c) => c.atualizadoEm.getTime()), datas);
  }

  {
    // Carrinho do ML: dois pedidos que eram duas vendas viram uma, com uma conta so.
    const guardada = await prisma.configFinanceira.findUnique({ where: { id: "financeiro" } });
    const semGatilhos = { agora: AGORA, aoLer: async () => {}, aoLerUltimaVenda: async () => {} };
    const mp = (liquido, liberado) => ({ ...liberadoNoMP, liquido, liberado, lidoEm: AGORA.toISOString() });
    // `resumos`: um por venda ja gravada; com um so, o outro pedido do carrinho nunca tinha chegado ao Rise.
    const juntar = async (sufixo, resumos, mercadoPago, antes = async () => {}) => {
      const pack = `ZZ-FIN-PACK-${sufixo}`;
      const vendas = [];
      for (const [i, resumo] of resumos.entries()) {
        vendas.push(await criarVenda("MERCADO_LIVRE", { idExterno: `ZZ-FIN-${sufixo}${i}`, packId: pack, mercadoPago: resumo, criadoEm: new Date(AGORA.getTime() + i * 1000) }));
        await sincronizar(vendas[i].id);
      }
      await antes(vendas);
      const lido = {
        ...vazio(), origem: "MERCADO_LIVRE", canal: "MERCADO_LIVRE", idExterno: pack, numero: pack, packId: pack, pedidosDoCarrinho: [`ZZ-FIN-${sufixo}0`, `ZZ-FIN-${sufixo}1`], dataDaVenda: vendas[0].dataDaVenda, atualizadoNaOrigemEm: AGORA,
        comprador: { nome: "ZZ FIN Comprador", documento: null, email: null, telefone: null }, statusDaOrigem: "paid", mercadoPago, totais: { totalProdutos: 100, desconto: 0, freteCobrado: 0, total: 100 },
      };
      const { id } = await aplicarPedidoLido(lido, semGatilhos);
      const datas = (await contasDe(id)).map((c) => c.atualizadoEm.getTime());
      await aplicarPedidoLido(lido, semGatilhos);
      conferir(`carrinho ${sufixo}: reler nao escreve, e a venda que fica e a mais antiga`, [(await contasDe(id)).map((c) => c.atualizadoEm.getTime()), id], [datas, vendas[0].id]);
      return id;
    };
    try {
      await prisma.configFinanceira.update({ where: { id: "financeiro" }, data: { desde: new Date("2026-12-01T00:00:00Z") } });

      let id = await juntar("A", [mp(40, false), mp(60, false)], mp(95, false));
      conferir("carrinho sem baixa: uma conta viva, do carrinho inteiro", await resumoDe(id), [[1, 95, "ABERTA", null], [2, 60, "CANCELADA", null]]);

      id = await juntar("B", [mp(40, true), mp(60, true)], mp(100, true));
      conferir("carrinho com as duas recebidas: nada em dobro", await resumoDe(id), [[2, 40, "QUITADA", "carrinhoJuntado"], [3, 60, "QUITADA", "carrinhoJuntado"]]);

      id = await juntar("C", [mp(40, false), mp(60, true)], mp(100, false));
      conferir("carrinho com a absorvida recebida: falta so o resto", await resumoDe(id), [[1, 40, "ABERTA", null], [2, 60, "QUITADA", "carrinhoJuntado"]]);
      await mudarVenda(id, { mercadoPago: mp(100, true) });
      await sincronizar(id);
      conferir("carrinho liberado: a baixa automatica e so do resto", (await contasDe(id)).map((c) => [c.status, c.baixas.map((x) => Number(x.valor))]), [["QUITADA", [40]], ["QUITADA", [60]]]);
      await mudarVenda(id, { mercadoPago: estornadoNoMP });
      await sincronizar(id);
      conferir("carrinho estornado: as duas saem", await resumoDe(id), [[1, 40, "CANCELADA", "estornado"], [2, 60, "CANCELADA", "estornado"]]);

      id = await juntar("D", [mp(40, false), mp(60, false)], mp(100, true), async ([, b]) => baixar((await contasDe(b.id))[0], 25));
      conferir("carrinho com a absorvida recebida em parte e o dinheiro liberado: tudo quitado, somando o carrinho", (await contasDe(id)).map((c) => [c.status, Number(c.valor), c.baixas.map((x) => Number(x.valor))]), [["QUITADA", 40, [40]], ["QUITADA", 60, [25, 35]]]);

      // O carrinho inteiro rendeu 50, menos que as contas antigas somadas: a baixa automatica para no que o Mercado Pago deu.
      id = await juntar("TETO", [mp(40, false), mp(60, false)], mp(50, true), async ([, b]) => baixar((await contasDe(b.id))[0], 25));
      conferir("carrinho que rendeu menos: as baixas nao passam do creditado", (await contasDe(id)).filter((c) => c.status !== "CANCELADA").map((c) => [c.status, Number(c.valorBaixado), c.baixas.map((x) => Number(x.valor))]), [["PARCIAL", 50, [25, 25]]]);
      await conferirParado("carrinho que rendeu menos", id);

      // A cancelada a mao de uma venda absorvida nao pode bloquear a conta do carrinho inteiro.
      id = await juntar("E", [mp(40, false), mp(60, false)], mp(100, false), async ([, b]) => prisma.contaFinanceira.updateMany({ where: { pedidoId: b.id }, data: { status: "CANCELADA", canceladaAMao: true } }));
      conferir("carrinho com a absorvida cancelada a mao", await resumoDe(id), [[1, 100, "ABERTA", null], [2, 60, "CANCELADA", null]]);

      // O Mercado Pago do carrinho nao respondeu nesta leitura: o resumo guardado era de um pedido so e nao vale para os dois.
      id = await juntar("F", [mp(40, true), mp(60, false)], null);
      conferir("carrinho sem o Mercado Pago relido nao usa o de um pedido so", (await prisma.pedidoDeVenda.findUnique({ where: { id }, select: { mercadoPago: true } })).mercadoPago, null);
      conferir("carrinho F: a recebida fica e o resto do carrinho continua a receber", await resumoDe(id), [[2, 40, "QUITADA", "carrinhoJuntado"], [3, 60, "CANCELADA", null], [1, 60, "ABERTA", null]]);

      // A recebida e a da venda que FICA: o dinheiro do outro pedido nao pode sumir das contas a receber.
      id = await juntar("G", [mp(40, true), mp(60, false)], mp(100, false));
      conferir("carrinho com a venda que fica ja recebida: nasce a conta do resto", await resumoDe(id), [[2, 40, "QUITADA", "carrinhoJuntado"], [3, 60, "CANCELADA", null], [1, 60, "ABERTA", null]]);
      await mudarVenda(id, { mercadoPago: mp(100, true) });
      await sincronizar(id);
      conferir("e ela quita quando o carrinho libera", (await contasDe(id)).map((c) => [c.status, c.baixas.map((x) => Number(x.valor))]), [["QUITADA", [40]], ["CANCELADA", []], ["QUITADA", [60]]]);

      id = await juntar("H", [mp(40, false), mp(60, false)], mp(100, false), async ([a]) => prisma.contaFinanceira.updateMany({ where: { pedidoId: a.id }, data: { status: "CANCELADA", canceladaAMao: true } }));
      conferir("carrinho com a venda que fica cancelada a mao", await resumoDe(id), [[2, 40, "CANCELADA", null], [3, 60, "CANCELADA", null], [1, 100, "ABERTA", null]]);

      // A absorvida estava encerrada (cancelada no ML com parte recebida): no carrinho ela volta a valer pelo que falta.
      id = await juntar("J", [mp(40, false), mp(60, false)], mp(100, true), async ([, b]) => {
        await baixar((await contasDe(b.id))[0], 25);
        await mudarVenda(b.id, { status: "CANCELADO" });
        await sincronizar(b.id);
        conferir("carrinho J: a absorvida estava encerrada", await resumoDe(b.id), [[1, 60, "QUITADA", "devolvidaML"]]);
      });
      conferir("carrinho com a absorvida encerrada: nenhum dinheiro se perde", (await contasDe(id)).map((c) => [c.status, Number(c.valor), c.baixas.map((x) => Number(x.valor))]), [["QUITADA", 40, [40]], ["QUITADA", 60, [25, 35]]]);

      id = await juntar("I", [mp(40, true)], mp(100, false));
      conferir("carrinho com um pedido so gravado, ja recebido", await resumoDe(id), [[2, 40, "QUITADA", "carrinhoJuntado"], [1, 60, "ABERTA", null]]);
      conferir("nenhuma conta ficou sem venda", await prisma.contaFinanceira.count({ where: { origem: "VENDA", pedidoId: null, nomeDaPessoa: { startsWith: "ZZ FIN" } } }), 0);
    } finally {
      await prisma.configFinanceira.update({ where: { id: "financeiro" }, data: { desde: guardada.desde } });
    }
  }

  {
    const conta = (mais) => ({ status: "QUITADA", valor: 300, valorBaixado: 100, grupo: "A_PRAZO", aviso: null, ...mais });
    conferir("conta encerrada (recebida ou cancelada) nunca mostra falta", ["ABERTA", "PARCIAL", "QUITADA", "CANCELADA"].map((status) => R.falta(conta({ status }))), [200, 200, 0, 0]);
    const tipos = ["vendaCancelada", "devolvidaML", "estornado", "parcelaSobrou", "vendaMudou", "estornoParcial", "carrinhoJuntado"];
    conferir("status pelo recebido: o aviso que encerra a conta manda", tipos.map((tipo) => R.statusPeloRecebido(conta({ aviso: { tipo } }))), [...Array(4).fill("QUITADA"), ...Array(3).fill("PARCIAL")]);
    conferir("encerrada sem recebimento: cancelada", R.statusPeloRecebido(conta({ valorBaixado: 0, aviso: { tipo: "vendaCancelada" } })), "CANCELADA");
    conferir("so a venda cancelada fora do ML e grave", tipos.filter((tipo) => R.avisoGrave({ tipo })), ["vendaCancelada"]);
    conferir(
      "o que o Desfazer faz com a conta",
      [R.efeitoDoDesfazer(conta({ status: "PARCIAL" }), 100), R.efeitoDoDesfazer(conta({ aviso: { tipo: "vendaCancelada" } }), 100), R.efeitoDoDesfazer(conta({ aviso: { tipo: "vendaCancelada" } }), 40)],
      ["O valor volta a faltar na conta.", "A conta fica cancelada.", "A conta continua encerrada, com o aviso."],
    );
  }

  // -------------------------------------------------------------------------
  // Baixa
  // -------------------------------------------------------------------------
  const { receberConta, receberContas, desfazerBaixa } = await import("../src/lib/financeiro/baixa.js");
  const B = await import("../src/lib/financeiro/banco.js");
  const QUEM = "zz-fin";
  const hojeDoTeste = { hoje: HOJE };
  let sequenciaDaConta = 0;
  /** Conta gravada direto: os casos precisam de estados que nenhuma tela cria de uma vez. */
  const criarConta = ({ vencimento = HOJE, ...mais } = {}) => {
    const dia = new Date(`${vencimento}T00:00:00Z`);
    return prisma.contaFinanceira.create({
      data: { tipo: "RECEBER", origem: "MANUAL", grupo: "OUTRO", nomeDaPessoa: `ZZ FIN Conta ${(sequenciaDaConta += 1)}`, valor: 100, vencimento: dia, vencimentoOriginal: dia, ...mais },
    });
  };
  const naTabela = (id) => prisma.contaFinanceira.findUnique({ where: { id }, include: { baixas: { orderBy: { criadoEm: "asc" } } } });
  const comoEsta = async (id) => {
    const c = await naTabela(id);
    return [c.status, Number(c.valorBaixado), Boolean(c.quitadaEm), c.baixas.map((b) => [Number(b.valor), Boolean(b.desfeitaEm)])];
  };
  const receber = (id, valor, mais = {}) => receberConta(id, { valor, data: HOJE, ...mais }, QUEM, hojeDoTeste);
  /** Tela, acao e MCP recebem so texto, numero, booleano e nulo: um Decimal ou Date cairia no navegador. */
  const soTiposSimples = (valor) =>
    valor === null || ["string", "number", "boolean"].includes(typeof valor) || (typeof valor === "object" && [Object.prototype, Array.prototype].includes(Object.getPrototypeOf(valor)) && Object.values(valor).every(soTiposSimples));

  {
    const c = await criarConta({ forma: "Boleto" });
    const parcial = await receber(c.id, 40, { contaBancariaId: "nubank", observacao: " pix do dia " });
    conferir("baixa parcial", [parcial.ok, parcial.conta.status, parcial.conta.valorBaixado, parcial.conta.falta, parcial.conta.quitadaEm], [true, "PARCIAL", 40, 60, null]);
    conferir(
      "a baixa gravada",
      [parcial.baixa.valor, parcial.baixa.data, parcial.baixa.forma, parcial.baixa.contaBancaria, parcial.baixa.observacao, parcial.baixa.criadoPor, parcial.baixa.automatica, parcial.baixa.desfeitaEm],
      [40, HOJE, "Boleto", "Nubank", "pix do dia", QUEM, false, null],
    );
    conferir("o que volta para a tela e simples", soTiposSimples(parcial), true);
    conferir("baixa acima do que falta", await receber(c.id, 60.01), { ok: false, erro: "O valor passa do que falta (R$60,00)." });
    conferir("conta bancaria que nao existe", await receber(c.id, 1, { contaBancariaId: "zz-nao-existe" }), { ok: false, erro: "Conta bancária não encontrada." });
    conferir("baixa no futuro", await receber(c.id, 1, { data: "2026-12-26" }), { ok: false, erro: "A data não pode ser no futuro." });
    conferir("as recusadas nao gravam nada", await comoEsta(c.id), ["PARCIAL", 40, false, [[40, false]]]);
    conferir("o resto quita", (await receber(c.id, 60)).conta.status, "QUITADA");
    conferir("quitada com a data", await comoEsta(c.id), ["QUITADA", 100, true, [[40, false], [60, false]]]);

    const [, segunda] = (await naTabela(c.id)).baixas;
    const desfeita = await desfazerBaixa(segunda.id, "zz-outro");
    conferir("desfazer volta a parcial", [desfeita.ok, desfeita.conta.status, desfeita.conta.valorBaixado, desfeita.conta.quitadaEm], [true, "PARCIAL", 40, null]);
    conferir("a desfeita fica na tabela", await comoEsta(c.id), ["PARCIAL", 40, false, [[40, false], [60, true]]]);
    conferir("quem desfez", (await naTabela(c.id)).baixas[1].desfeitaPor, "zz-outro");
    conferir("desfazer duas vezes", await desfazerBaixa(segunda.id, QUEM), { ok: false, erro: "Este recebimento já foi desfeito." });
    const [primeira] = (await naTabela(c.id)).baixas;
    conferir("desfazer a ultima reabre", (await desfazerBaixa(primeira.id, QUEM)).conta.status, "ABERTA");
    conferir("desfazer o que nao existe", await desfazerBaixa("zz-nao-existe", QUEM), { ok: false, erro: "Recebimento não encontrado." });
  }
  {
    const c = await criarConta({ valor: "0.03" });
    for (const status of ["PARCIAL", "PARCIAL", "QUITADA"]) conferir(`um centavo de cada vez: ${status}`, (await receber(c.id, 0.01)).conta.status, status);
    conferir("tres centavos somam certo", await comoEsta(c.id), ["QUITADA", 0.03, true, [[0.01, false], [0.01, false], [0.01, false]]]);
  }
  {
    const c = await criarConta();
    const duas = await Promise.all([receber(c.id, 100), receber(c.id, 100)]);
    conferir("dois cliques: uma baixa so", duas.map((r) => r.ok).sort(), [false, true]);
    conferir("dois cliques: a 2a diz o que falta de verdade", duas.find((r) => !r.ok).erro, "O valor passa do que falta (R$0,00).");
    conferir("dois cliques: a conta", await comoEsta(c.id), ["QUITADA", 100, true, [[100, false]]]);

    const d = await criarConta();
    const cinco = await Promise.all([30, 30, 30, 30, 30].map((valor) => receber(d.id, valor)));
    conferir("cinco parciais juntas: cabem tres", cinco.filter((r) => r.ok).length, 3);
    conferir("cinco parciais juntas: a soma", (await comoEsta(d.id)).slice(0, 2), ["PARCIAL", 90]);
    const [viva] = (await naTabela(d.id)).baixas;
    conferir("dois Desfazer juntos: um so", (await Promise.all([desfazerBaixa(viva.id, QUEM), desfazerBaixa(viva.id, QUEM)])).map((r) => r.ok).sort(), [false, true]);
    conferir("dois Desfazer juntos: a soma", (await comoEsta(d.id)).slice(0, 2), ["PARCIAL", 60]);
  }
  {
    const cancelada = await criarConta({ status: "CANCELADA" });
    conferir("receber cancelada", await receber(cancelada.id, 1), { ok: false, erro: "A conta está cancelada." });
    conferir("receber o que nao existe", await receber("zz-nao-existe", 1), { ok: false, erro: "Conta não encontrada." });
    const antiga = await prisma.baixaDeConta.create({ data: { contaId: cancelada.id, valor: 10, data: new Date(`${HOJE}T00:00:00Z`) } });
    conferir("desfazer em conta cancelada", await desfazerBaixa(antiga.id, QUEM), { ok: false, erro: "A conta está cancelada." });

    const doML = await criarConta({ grupo: "MERCADO_LIVRE", status: "QUITADA", valorBaixado: 100 });
    const automatica = await prisma.baixaDeConta.create({ data: { contaId: doML.id, valor: 100, data: new Date(`${HOJE}T00:00:00Z`), automatica: true } });
    conferir("desfazer automatica", await desfazerBaixa(automatica.id, QUEM), { ok: false, erro: "Baixa automática não se desfaz à mão." });

    const inteira = await criarConta({ valor: "33.34", forma: "Pix" });
    const pelaMetade = await criarConta({ valor: 100 });
    await receber(pelaMetade.id, 40);
    const lote = await receberContas([inteira.id, cancelada.id, pelaMetade.id, inteira.id], { data: HOJE, contaBancariaId: "banrisul" }, QUEM, hojeDoTeste);
    conferir("lote", lote, { ok: true, recebidas: [{ id: inteira.id, valor: 33.34 }, { id: pelaMetade.id, valor: 60 }], recusadas: [{ id: cancelada.id, erro: "A conta está cancelada." }], total: 93.34 });
    conferir("lote: as contas", [await comoEsta(inteira.id), await comoEsta(pelaMetade.id)], [["QUITADA", 33.34, true, [[33.34, false]]], ["QUITADA", 100, true, [[40, false], [60, false]]]]);
    conferir("lote: sem forma vale a da conta", (await naTabela(inteira.id)).baixas[0].forma, "Pix");
    conferir("lote em que nada entrou", await receberContas([inteira.id], { data: HOJE }, QUEM, hojeDoTeste), { ok: false, erro: "A conta já está recebida.", recebidas: [], recusadas: [{ id: inteira.id, erro: "A conta já está recebida." }], total: 0 });
    conferir("lote vazio", (await receberContas([], { data: HOJE }, QUEM)).erro, "Escolha ao menos uma conta.");
    conferir("lote grande demais", (await receberContas(Array.from({ length: 201 }, (_, i) => `zz-${i}`), { data: HOJE }, QUEM)).erro, "Receba no máximo 200 contas por vez.");

    const semHoje = await criarConta();
    conferir("sem `hoje` vale o dia de Sao Paulo", (await receberConta(semHoje.id, { valor: 1, data: hojeEmSaoPaulo() }, QUEM)).ok, true);
  }
  {
    // A leitura da venda quita sozinha no mesmo instante em que o dono recebe: nunca as duas.
    for (let vez = 1; vez <= 5; vez += 1) {
      const v = await criarVenda("MERCADO_LIVRE", { mercadoPago: null });
      await sincronizar(v.id);
      const [c] = await contasDe(v.id);
      await mudarVenda(v.id, { mercadoPago: { liquido: Number(c.valor), liberado: true, liberacao: "2026-12-20T15:00:00.000Z", estornado: false } });
      await Promise.all([sincronizar(v.id), receber(c.id, Number(c.valor))]);
      const [fim] = await contasDe(v.id);
      conferir(`receber junto com a baixa automatica (${vez})`, [fim.status, fim.baixas.length, Number(fim.valorBaixado) === Number(fim.valor)], ["QUITADA", 1, true]);
    }
  }
  {
    // A leitura da venda tira a foto do banco, o dono recebe por fora, e ela tenta quitar pela foto velha: o Postgres recusa.
    const v = await criarVenda("MERCADO_LIVRE", { mercadoPago: { liquido: 100, liberado: false, estornado: false } });
    await sincronizar(v.id);
    const [c] = await contasDe(v.id);
    await mudarVenda(v.id, { mercadoPago: { liquido: 100, liberado: true, liberacao: "2026-12-20T15:00:00.000Z", estornado: false } });
    const opcoes = { agora: AGORA, config: CONFIG, taxasLI: TAXAS_LI };
    const erro = await prisma
      .$transaction(
        async (tx) => {
          await tx.contaFinanceira.findUnique({ where: { id: c.id } });
          await receber(c.id, 100);
          await sincronizarContasDoPedido(v.id, tx, opcoes);
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      )
      .then(() => null, (falhou) => falhou);
    conferir("foto velha: conflito de serializacao, que o aplicarPedidoLido repete", ehConflitoDeSerializacao(erro), true);
    await prisma.$transaction((tx) => sincronizarContasDoPedido(v.id, tx, opcoes), { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    conferir("foto velha: uma baixa so no fim", await comoEsta(c.id), ["QUITADA", 100, true, [[100, false]]]);
  }
  {
    // `faltaVista`: o que a tela (ou a previa do MCP) mostrava. Sem ele, duas parciais iguais caberiam as duas.
    const c = await criarConta();
    const duas = await Promise.all([receber(c.id, 40, { faltaVista: 100 }), receber(c.id, 40, { faltaVista: 100 })]);
    conferir("parciais iguais juntas com faltaVista: uma so", duas.map((r) => r.ok).sort(), [false, true]);
    conferir("faltaVista: a recusa", duas.find((r) => !r.ok), { ok: false, erro: "O valor que falta mudou (era R$100,00, agora R$60,00).", mudou: true });
    conferir("faltaVista em centavos", (await receber(c.id, 1, { faltaVista: "60.001" })).ok, true);
    const outra = await criarConta({ valor: 10 });
    const lote = await receberContas([c.id, outra.id], { data: HOJE, faltaVista: { [c.id]: 60, [outra.id]: 10 } }, QUEM, hojeDoTeste);
    conferir("lote com faltaVista", lote, { ok: true, recebidas: [{ id: outra.id, valor: 10 }], recusadas: [{ id: c.id, erro: "O valor que falta mudou (era R$60,00, agora R$59,00).", mudou: true }], total: 10 });
    conferir("lote: quem nao esta no mapa segue sem conferir", (await receberContas([c.id], { data: HOJE, faltaVista: {} }, QUEM, hojeDoTeste)).recebidas, [{ id: c.id, valor: 59 }]);

    const d = await criarConta();
    conferir("observacao e forma longas na baixa", [(await receber(d.id, 1, { observacao: "x".repeat(501) })).erro, (await receber(d.id, 1, { forma: "x".repeat(61) })).erro, (await receberContas([d.id], { data: HOJE, observacao: "x".repeat(501) }, QUEM, hojeDoTeste)).erro], ["A observação tem no máximo 500 caracteres.", "A forma tem no máximo 60 caracteres.", "A observação tem no máximo 500 caracteres."]);
  }
  {
    // O dono decide: a venda cancelada com aviso ainda pode ser recebida.
    const aviso = { tipo: "vendaCancelada", texto: "x", em: "2026-12-20T00:00:00.000Z" };
    const c = await criarConta({ aviso });
    conferir("receber conta com aviso", [(await receber(c.id, 100)).conta.status, (await naTabela(c.id)).aviso.tipo], ["QUITADA", aviso.tipo]);
  }

  // -------------------------------------------------------------------------
  // Banco: criar, editar, cancelar, cobranca
  // -------------------------------------------------------------------------
  const clienteDoTeste = await prisma.cliente.create({ data: { nome: "ZZ FIN Escola" } });
  {
    const criadas = await B.criarContasManuais({ nome: " ZZ FIN Avulso ", descricao: " conserto ", valor: 100, primeiroVencimento: "2027-01-31", parcelas: 3, forma: "Boleto", observacoes: "", documento: "123" }, QUEM);
    conferir("manual em 3", criadas.contas.map((c) => [c.parcela, c.parcelas, c.valor, c.vencimento, c.vencimentoOriginal]), [[1, 3, 33.33, "2027-01-31", "2027-01-31"], [2, 3, 33.33, "2027-02-28", "2027-02-28"], [3, 3, 33.34, "2027-03-31", "2027-03-31"]]);
    const [c] = criadas.contas;
    conferir("manual: os campos", [c.tipo, c.origem, c.grupo, c.status, c.nomeDaPessoa, c.descricao, c.forma, c.observacoes, c.documento, c.criadoPor, c.clienteId, c.codigo], ["RECEBER", "MANUAL", "OUTRO", "ABERTA", "ZZ FIN Avulso", "conserto", "Boleto", null, "123", QUEM, null, R.numeroDaConta(c.numero)]);
    conferir("manual: numeros em sequencia", criadas.contas.map((x) => x.numero - c.numero), [0, 1, 2]);
    conferir("manual: simples", soTiposSimples(criadas), true);

    const doCadastro = await B.criarContasManuais({ clienteId: clienteDoTeste.id, nome: "outro nome", valor: 10, primeiroVencimento: HOJE }, QUEM);
    conferir("manual com cliente: o nome do cadastro", doCadastro.contas.map((x) => [x.clienteId, x.nomeDaPessoa, x.cliente]), [[clienteDoTeste.id, "ZZ FIN Escola", { id: clienteDoTeste.id, nome: "ZZ FIN Escola" }]]);
    conferir("manual com cliente que nao existe", await B.criarContasManuais({ clienteId: "zz-nao-existe", valor: 10, primeiroVencimento: HOJE }, QUEM), { ok: false, erro: "Cliente não encontrado.", erros: { nome: "Cliente não encontrado." } });
    conferir("manual invalida", await B.criarContasManuais({ nome: "ZZ FIN", valor: 0, primeiroVencimento: HOJE }, QUEM), { ok: false, erro: "Informe um valor maior que zero.", erros: { valor: "Informe um valor maior que zero." } });
  }
  {
    const deVenda = (mais) => criarConta({ origem: "VENDA", grupo: "A_PRAZO", valorDaVenda: 100, ...mais });
    const editada = async (id) => { const c = await naTabela(id); return [Number(c.valor), diaDe(c.vencimento), diaDe(c.vencimentoOriginal), c.editadaAMao, c.valorDaVenda === null ? null : Number(c.valorDaVenda), c.aviso?.tipo ?? null]; };
    const vendaMudou = { tipo: "vendaMudou", texto: "x", em: "2026-12-20T00:00:00.000Z" };

    let c = await deVenda({ aviso: vendaMudou });
    await prisma.contaFinanceira.update({ where: { id: c.id }, data: { forma: "Pix", descricao: "OC 5" } });
    await B.editarConta(c.id, { valor: 100, vencimento: HOJE, documento: " nosso 9 ", observacoes: "ligar", forma: "Pix", descricao: " OC 5 ", proximoContato: "2026-12-30" }, QUEM);
    conferir("editar sem mudar valor nem vencimento nao marca", await editada(c.id), [100, HOJE, HOJE, false, 100, "vendaMudou"]);
    conferir("editar os textos", await naTabela(c.id).then((x) => [x.documento, x.observacoes, x.forma, x.descricao, diaDe(x.proximoContato)]), ["nosso 9", "ligar", "Pix", "OC 5", "2026-12-30"]);
    await B.editarConta(c.id, { documento: "", proximoContato: "" }, QUEM);
    for (const mudanca of [{ forma: "Boleto" }, { descricao: "" }]) conferir(`conta de venda recusa ${JSON.stringify(mudanca)}`, await B.editarConta(c.id, { ...mudanca, observacoes: "outra" }, QUEM), { ok: false, erro: "Forma e descrição desta conta vêm da venda." });
    conferir("editar: vazio limpa, ausente fica", await naTabela(c.id).then((x) => [x.documento, x.proximoContato, x.observacoes]), [null, null, "ligar"]);
    const mudada = await B.editarConta(c.id, { valor: 120 }, QUEM);
    conferir("editar o valor da conta de venda", [mudada.ok, mudada.conta.valor, soTiposSimples(mudada)], [true, 120, true]);
    conferir("editar o valor marca, zera a base e tira o aviso", await editada(c.id), [120, HOJE, HOJE, true, null, null]);

    c = await deVenda({ status: "QUITADA", valorBaixado: 100, aviso: { ...vendaMudou, tipo: "vendaCancelada" } });
    await B.editarConta(c.id, { vencimento: "2027-01-10" }, QUEM);
    conferir("editar o vencimento guarda o original e o outro aviso", await editada(c.id), [100, "2027-01-10", HOJE, true, null, "vendaCancelada"]);

    c = await criarConta();
    await B.editarConta(c.id, { valor: 90, vencimento: "2027-01-10", forma: "Pix", descricao: "aluguel" }, QUEM);
    conferir("conta manual edita forma e descricao", await naTabela(c.id).then((x) => [x.forma, x.descricao]), ["Pix", "aluguel"]);
    conferir("editar conta manual nao marca", await editada(c.id), [90, "2027-01-10", HOJE, false, null, null]);

    await receber(c.id, 40);
    conferir("editar abaixo do recebido", await B.editarConta(c.id, { valor: 39.99 }, QUEM), { ok: false, erro: "O valor não pode ser menor que o já recebido (R$40,00)." });
    conferir("editar para o que ja entrou quita", [(await B.editarConta(c.id, { valor: 40 }, QUEM)).conta.status, Boolean((await naTabela(c.id)).quitadaEm)], ["QUITADA", true]);
    conferir("subir o valor reabre", [(await B.editarConta(c.id, { valor: 41 }, QUEM)).conta.status, (await naTabela(c.id)).quitadaEm], ["PARCIAL", null]);
    conferir("editar valor invalido", [(await B.editarConta(c.id, { valor: 0 }, QUEM)).erro, (await B.editarConta(c.id, { valor: 10_000_000 }, QUEM)).erro], ["Informe um valor maior que zero.", "O valor é alto demais."]);
    conferir("editar vencimento invalido", (await B.editarConta(c.id, { vencimento: "" }, QUEM)).erro, "Informe um vencimento válido.");
    conferir("editar proximo contato invalido", (await B.editarConta(c.id, { proximoContato: "2026-02-30" }, QUEM)).erro, "Informe uma data válida para o próximo contato.");
    conferir("editar descricao longa", (await B.editarConta(c.id, { descricao: "x".repeat(201) }, QUEM)).erro, "A descrição tem no máximo 200 caracteres.");
    conferir("editar textos longos", [(await B.editarConta(c.id, { documento: "x".repeat(121) }, QUEM)).erro, (await B.editarConta(c.id, { observacoes: "x".repeat(2001) }, QUEM)).erro, (await B.editarConta(c.id, { forma: "x".repeat(61) }, QUEM)).erro], ["O documento tem no máximo 120 caracteres.", "As observações têm no máximo 2000 caracteres.", "A forma tem no máximo 60 caracteres."]);
    const comprida = await deVenda({ forma: "x".repeat(80) });
    conferir("a forma longa que veio da venda nao trava o Salvar", (await B.editarConta(comprida.id, { forma: "x".repeat(80), observacoes: "y" }, QUEM)).ok, true);
    conferir("editar o que nao existe", (await B.editarConta("zz-nao-existe", { valor: 1 }, QUEM)).erro, "Conta não encontrada.");
    conferir("editar cancelada", (await B.editarConta((await criarConta({ status: "CANCELADA" })).id, { valor: 1 }, QUEM)).erro, "A conta está cancelada.");
  }
  {
    // Conta do Mercado Pago: o valor e o que ele credita, e a soma das baixas nunca passa disso.
    const RECUSA = { ok: false, erro: "O valor desta conta vem do Mercado Pago." };
    const mp = (liquido, liberado) => ({ mercadoPago: { liquido, liberado, liberacao: "2026-12-20T15:00:00.000Z", estornado: false } });
    const doML = async (liquido = 100, liberado = false) => {
      const v = await criarVenda("MERCADO_LIVRE", mp(liquido, liberado));
      await sincronizar(v.id);
      return { v, c: (await contasDe(v.id))[0] };
    };
    const fim = async (v) => (await contasDe(v.id)).map((c) => [c.status, Number(c.valor), Number(c.valorBaixado), c.baixas.map((b) => [Number(b.valor), b.automatica]), diaDe(c.vencimento), c.aviso?.tipo ?? null]);

    let { v, c } = await doML();
    conferir("ML antes de liberar: o valor nao se edita", await B.editarConta(c.id, { valor: 120 }, QUEM), RECUSA);
    conferir("ML: o resto se edita, com o mesmo valor junto", (await B.editarConta(c.id, { valor: 100, vencimento: "2027-01-10", documento: "pix 9", observacoes: "x" }, QUEM)).ok, true);
    await mudarVenda(v.id, mp(90, false));
    await sincronizar(v.id);
    conferir("ML com o vencimento editado: o valor segue o liquido", await fim(v), [["ABERTA", 90, 0, [], "2027-01-10", null]]);
    await conferirParado("ML com o vencimento editado", v.id);
    await mudarVenda(v.id, mp(95, true));
    await sincronizar(v.id);
    conferir("ML editado e liberado: a baixa e o liquido", await fim(v), [["QUITADA", 95, 95, [[95, true]], "2027-01-10", null]]);
    await conferirParado("ML editado e liberado", v.id);

    ({ v, c } = await doML(100, true));
    conferir("ML depois de liberar: o valor nao se edita", await B.editarConta(c.id, { valor: 120 }, QUEM), RECUSA);
    // Mesmo que a linha chegue torta ao banco, nenhuma baixa e inventada.
    await prisma.contaFinanceira.update({ where: { id: c.id }, data: { valor: 120, status: "PARCIAL", quitadaEm: null, editadaAMao: true, valorDaVenda: null } });
    await sincronizar(v.id);
    conferir("ML torta: volta ao que o Mercado Pago deu, sem outra baixa", await fim(v), [["QUITADA", 100, 100, [[100, true]], "2026-12-20", null]]);
    await conferirParado("ML torta", v.id);

    ({ v, c } = await doML());
    await receber(c.id, 40);
    conferir("ML com recebimento a mao: o valor nao se edita", await B.editarConta(c.id, { valor: 120 }, QUEM), RECUSA);
    await mudarVenda(v.id, mp(90, true));
    await sincronizar(v.id);
    conferir("ML com 40 a mao e 90 liberados: entram so os 50", await fim(v), [["QUITADA", 90, 90, [[40, false], [50, true]], "2026-12-20", null]]);
    await conferirParado("ML com recebimento a mao", v.id);

    ({ v, c } = await doML());
    await receber(c.id, 95);
    await mudarVenda(v.id, mp(90, true));
    await sincronizar(v.id);
    conferir("ML com mais a mao do que o creditado: nenhuma baixa, so o aviso", await fim(v), [["PARCIAL", 100, 95, [[95, false]], "2026-12-20", "vendaMudou"]]);
    await conferirParado("ML com mais a mao do que o creditado", v.id);

    // Estorno parcial: o Rise nao sabe quanto sobrou, e so o dono corrige.
    ({ v, c } = await doML());
    const parcial = { mercadoPago: { ...mp(100, true).mercadoPago, estornado: true, estornoParcial: true } };
    await mudarVenda(v.id, parcial);
    await sincronizar(v.id);
    conferir("ML com estorno parcial: o valor se edita", [R.valorEditavel(await B.lerConta(c.id)), (await B.editarConta(c.id, { valor: 70 }, QUEM)).ok], [true, true]);
    await sincronizar(v.id);
    await conferirParado("ML com estorno parcial corrigida", v.id);
    conferir("ML com estorno parcial: a correcao fica, sem baixa automatica", await fim(v), [["ABERTA", 70, 0, [], "2026-12-20", "estornoParcial"]]);
    await receber(c.id, 70);
    await sincronizar(v.id);
    conferir("ML com estorno parcial: recebe os 70 e quita", await fim(v), [["QUITADA", 70, 70, [[70, false]], "2026-12-20", "estornoParcial"]]);

    ({ v, c } = await doML());
    await receber(c.id, 70);
    await mudarVenda(v.id, parcial);
    await sincronizar(v.id);
    conferir("ML com os 70 ja recebidos: corrigir o valor quita", (await B.editarConta(c.id, { valor: 70 }, QUEM)).conta?.status, "QUITADA");

    ({ v, c } = await doML(100, true));
    await mudarVenda(v.id, parcial);
    await sincronizar(v.id);
    const comAutomatica = await B.lerConta(c.id);
    conferir("ML com estorno parcial e baixa automatica viva: nao se edita", [comAutomatica.aviso.tipo, R.valorEditavel(comAutomatica), await B.editarConta(c.id, { valor: 70 }, QUEM)], ["estornoParcial", false, RECUSA]);
    conferir("a linha da lista leva a mesma resposta", (await B.listarContas({ pedidoId: v.id, situacao: "todas" }, hojeDoTeste)).contas.map(R.valorEditavel), [false]);

    c = await criarConta({ origem: "VENDA", grupo: "LOJA_INTEGRADA", valor: 50 });
    conferir("LI sem baixa automatica edita o valor", (await B.editarConta(c.id, { valor: 100 }, QUEM)).ok, true);
    await prisma.baixaDeConta.create({ data: { contaId: c.id, valor: 10, data: new Date(`${HOJE}T00:00:00Z`), automatica: true } });
    conferir("com baixa automatica viva, nao", await B.editarConta(c.id, { valor: 110 }, QUEM), { ok: false, erro: "O valor desta conta vem do Pagali ou do Mercado Pago." });
  }
  {
    // De ponta a ponta com a venda: a edicao fica, sem aviso, ate a venda mudar de novo.
    const v = await criarVenda("BLING", { pagamento: parcelasBling(100), total: 100 });
    await sincronizar(v.id);
    const [c] = await contasDe(v.id);
    await B.editarConta(c.id, { valor: 80, vencimento: "2027-02-01" }, QUEM);
    await sincronizar(v.id);
    await conferirParado("conta editada", v.id);
    conferir("a venda relida mantem a edicao", (await contasDe(v.id)).map((x) => [Number(x.valor), diaDe(x.vencimento), Number(x.valorDaVenda), x.aviso]), [[80, "2027-02-01", 100, null]]);
    await receber(c.id, 80);
    await mudarVenda(v.id, { pagamento: parcelasBling(150) });
    await sincronizar(v.id);
    conferir("a venda que muda depois avisa", await resumoDe(v.id), [[1, 80, "QUITADA", "vendaMudou"]]);

    const w = await criarVenda("BLING", { pagamento: parcelasBling(100), total: 100 });
    await sincronizar(w.id);
    const [d] = await contasDe(w.id);
    conferir("cancelar a conta de venda", (await B.cancelarConta(d.id, "pedido excluído no Bling", QUEM)).conta.status, "CANCELADA");
    await sincronizar(w.id);
    conferir("a cancelada a mao nao renasce", await resumoDe(w.id), [[1, 100, "CANCELADA", null]]);
  }
  {
    // Conta encerrada (R29): a venda acabou e o que entrou fica anotado, mas a loja nao tem mais nada a receber dela.
    const { avisoDasContasAReceber } = await import("../src/lib/financeiro/avisos.js");
    const { lerPedidoDeVenda } = await import("../src/lib/pedidos/banco.js");
    const vencidas = (...valores) => valores.map((valor) => ({ forma: "Boleto", valor, vencimento: "2026-12-10" }));
    const topo = async () => { const { atrasadas, aReceber } = await B.resumoDasContas({ grupo: ["A_PRAZO", "OUTRO"] }, hojeDoTeste); return [atrasadas, aReceber]; };
    const noTelegram = async () => ((await avisoDasContasAReceber({ agora: AGORA }))?.dados.contas ?? []).filter((c) => c.nome === "ZZ FIN Encerrada").map((c) => c.valor);
    const linha = async (id) => { const { contas } = await B.listarContas({ pedidoId: id, situacao: "todas", ordenar: "falta", direcao: "desc" }, hojeDoTeste); return contas.map((c) => [c.status, c.falta, c.valorBaixado, R.situacaoDaConta(c, HOJE).chave, c.aviso?.tipo ?? null]); };
    const vendida = async (...valores) => { const v = await criarVenda("BLING", { nomeDoComprador: "ZZ FIN Encerrada", pagamento: vencidas(...valores), total: valores.reduce((a, b) => a + b, 0) }); await sincronizar(v.id); return v; };

    const antes = await topo();
    let v = await vendida(300);
    let [c] = await contasDe(v.id);
    await receber(c.id, 100);
    conferir("antes de cancelar: cobra o que falta", [await noTelegram(), await linha(v.id)], [[200], [["PARCIAL", 200, 100, "ATRASADA", null]]]);
    await mudarVenda(v.id, { status: "CANCELADO" });
    await sincronizar(v.id);
    conferir("cancelada com parte recebida: encerrada, sem nada a receber", await linha(v.id), [["QUITADA", 0, 100, "RECEBIDA", "vendaCancelada"]]);
    conferir("cancelada: a data de quando encerrou", (await contasDe(v.id))[0].quitadaEm, AGORA);
    conferir("cancelada: nem o topo nem o Telegram cobram", [await topo(), await noTelegram()], [antes, []]);
    conferir("cancelada: a aba da venda", (await lerPedidoDeVenda(v.id)).contas.map((x) => [x.status, x.falta, x.aviso?.tipo]), [["QUITADA", 0, "vendaCancelada"]]);
    await conferirParado("cancelada com parte recebida", v.id);
    conferir("encerrada nao recebe mais", [(await receber(c.id, 1)).ok, (await receberContas([c.id], { data: HOJE }, QUEM, hojeDoTeste)).erro], [false, "A conta já está recebida."]);
    conferir("encerrada: o valor nao se edita", [R.valorEditavel(await B.lerConta(c.id)), await B.editarConta(c.id, { valor: 100 }, QUEM)], [false, { ok: false, erro: "A conta está encerrada: não há mais nada a receber dela." }]);
    conferir("encerrada: anotar documento, observacao ou vencimento nao a reabre", [(await B.editarConta(c.id, { documento: "zz", observacoes: "devolvi por Pix", vencimento: "2026-12-11" }, QUEM)).ok, await linha(v.id)], [true, [["QUITADA", 0, 100, "RECEBIDA", "vendaCancelada"]]]);
    await conferirParado("encerrada editada", v.id);
    await prisma.contaFinanceira.update({ where: { id: c.id }, data: { editadaAMao: false, valorDaVenda: 300, vencimento: new Date("2026-12-10T00:00:00Z") } });

    await mudarVenda(v.id, { status: "PAGO" });
    await sincronizar(v.id);
    conferir("a venda voltou: falta o resto de novo", [await linha(v.id), (await contasDe(v.id))[0].quitadaEm, await noTelegram()], [[["PARCIAL", 200, 100, "ATRASADA", null]], null, [200]]);
    await conferirParado("a venda voltou", v.id);
    await mudarVenda(v.id, { status: "DEVOLVIDO" });
    await sincronizar(v.id);
    conferir("devolvida no Bling: a loja devolve ao cliente", await linha(v.id), [["QUITADA", 0, 100, "RECEBIDA", "vendaCancelada"]]);

    // O dono devolveu o dinheiro e desfez o recebimento: acabou. A venda cancelada pode nunca mais ser relida.
    const desfeita = await desfazerBaixa((await contasDe(v.id))[0].baixas[0].id, QUEM);
    conferir("desfazer o ultimo recebimento da cancelada: a conta fica cancelada", [desfeita.ok, desfeita.conta.status, desfeita.conta.falta, desfeita.conta.valorBaixado, desfeita.conta.quitadaEm, desfeita.conta.aviso, desfeita.conta.canceladaAMao], [true, "CANCELADA", 0, 0, null, null, false]);
    conferir("desfeita: ninguem cobra", [await topo(), await noTelegram()], [antes, []]);
    await conferirParado("cancelada e desfeita", v.id);
    await mudarVenda(v.id, { status: "PAGO" });
    await sincronizar(v.id);
    conferir("desfeita e a venda voltou: nasce outra conta, inteira", (await linha(v.id)).sort(), [["ABERTA", 300, 0, "ATRASADA", null], ["CANCELADA", 0, 0, "CANCELADA", null]]);

    // Dois recebimentos: desfazer um deixa a conta encerrada, com o aviso do que ainda se deve ao cliente.
    v = await vendida(300);
    [c] = await contasDe(v.id);
    await receber(c.id, 100);
    await receber(c.id, 200);
    await mudarVenda(v.id, { status: "CANCELADO" });
    await sincronizar(v.id);
    conferir("cancelada recebida por inteiro", await linha(v.id), [["QUITADA", 0, 300, "RECEBIDA", "vendaCancelada"]]);
    const [uma, outra] = (await contasDe(v.id))[0].baixas;
    await desfazerBaixa(uma.id, QUEM);
    conferir("desfazer um dos dois: segue encerrada, com o aviso", await linha(v.id), [["QUITADA", 0, 200, "RECEBIDA", "vendaCancelada"]]);
    await conferirParado("desfeito um dos dois", v.id);
    await desfazerBaixa(outra.id, QUEM);
    conferir("desfazer o outro: cancelada", await linha(v.id), [["CANCELADA", 0, 0, "CANCELADA", null]]);

    // A venda passou a ter menos parcelas, e a que saiu ja tinha recebimento.
    v = await vendida(100, 100);
    const segunda = (await contasDe(v.id))[1];
    await receber(segunda.id, 40);
    await mudarVenda(v.id, { pagamento: vencidas(100) });
    await sincronizar(v.id);
    conferir("parcela que nao existe mais: encerrada", await resumoDe(v.id), [[1, 100, "ABERTA", null], [2, 100, "QUITADA", "parcelaSobrou"]]);
    conferir("parcela que nao existe mais: ninguem cobra", await noTelegram(), [300, 100]);
    await conferirParado("parcela que nao existe mais", v.id);
    await mudarVenda(v.id, { pagamento: vencidas(100, 100) });
    await sincronizar(v.id);
    conferir("a parcela voltou: falta o resto", await resumoDe(v.id), [[1, 100, "ABERTA", null], [2, 100, "PARCIAL", null]]);
  }
  {
    // Venda do ML cancelada ou devolvida: quem devolve ao cliente e o Mercado Livre. Mandar o dono pagar seria pagar duas vezes.
    const DEVOLVE_O_ML = "Venda cancelada ou devolvida: o Mercado Livre devolve ao cliente. Confira o estorno no Mercado Pago.";
    const fim = async (v) => (await contasDe(v.id)).map((c) => [c.status, Number(c.valorBaixado), c.aviso?.tipo ?? null]);
    const parcialNoMP = { ...liberadoNoMP, estornado: true, estornoParcial: true };
    for (const status of ["CANCELADO", "DEVOLVIDO"]) {
      const v = await criarVenda("MERCADO_LIVRE", { mercadoPago: liberadoNoMP });
      await sincronizar(v.id);
      await mudarVenda(v.id, { status });
      await sincronizar(v.id);
      conferir(`ML ${status} antes do estorno`, [await fim(v), (await contasDe(v.id))[0].aviso.texto], [[["QUITADA", 41.3, "devolvidaML"]], DEVOLVE_O_ML]);
      await conferirParado(`ML ${status}`, v.id);
      await mudarVenda(v.id, { mercadoPago: parcialNoMP });
      await sincronizar(v.id);
      conferir(`ML ${status} com estorno parcial: o mesmo aviso`, await fim(v), [["QUITADA", 41.3, "devolvidaML"]]);
      await mudarVenda(v.id, { mercadoPago: estornadoNoMP });
      await sincronizar(v.id);
      conferir(`ML ${status}: o Mercado Pago mostrou o estorno, o aviso troca e a baixa cai`, await fim(v), [["CANCELADA", 0, "estornado"]]);
      await conferirParado(`ML ${status} estornada`, v.id);
    }

    // Recebida em parte a mao: encerra igual, e o estorno tira a cobranca do aviso.
    const v = await criarVenda("MERCADO_LIVRE", { mercadoPago: { ...liberadoNoMP, liberado: false } });
    await sincronizar(v.id);
    await receber((await contasDe(v.id))[0].id, 10);
    await mudarVenda(v.id, { status: "DEVOLVIDO" });
    await sincronizar(v.id);
    conferir("ML devolvida com parte recebida a mao", await fim(v), [["QUITADA", 10, "devolvidaML"]]);
    await mudarVenda(v.id, { status: "ENTREGUE" });
    await sincronizar(v.id);
    conferir("ML que voltou a valer: falta o resto", await fim(v), [["PARCIAL", 10, null]]);
    await mudarVenda(v.id, { mercadoPago: liberadoNoMP });
    await sincronizar(v.id);
    conferir("e quita com o que faltava", [await fim(v), (await contasDe(v.id))[0].baixas.map((b) => Number(b.valor))], [[["QUITADA", 41.3, null]], [10, 31.3]]);
    await mudarVenda(v.id, { status: "DEVOLVIDO", mercadoPago: estornadoNoMP });
    await sincronizar(v.id);
    conferir("ML devolvida e estornada: so fica a de mao", await fim(v), [["QUITADA", 10, "estornado"]]);
    await conferirParado("ML devolvida e estornada com baixa a mao", v.id);
    const aMao = (await contasDe(v.id))[0].baixas.find((b) => !b.automatica);
    await desfazerBaixa(aMao.id, QUEM);
    conferir("desfeita a de mao: cancelada", await fim(v), [["CANCELADA", 0, "estornado"]]);

    const li = await criarVenda("LOJA_INTEGRADA", { pagamento: [{ forma: "Pix", tipo: "pix" }] });
    await sincronizar(li.id);
    await receber((await contasDe(li.id))[0].id, 99);
    await mudarVenda(li.id, { status: "CANCELADO" });
    await sincronizar(li.id);
    conferir("LI cancelada: a loja devolve ao cliente", [await fim(li), (await contasDe(li.id))[0].aviso.texto], [[["QUITADA", 99, "vendaCancelada"]], "Venda cancelada com valor recebido: devolver ao cliente"]);

    // A devolvida que espera o estorno continua na fila de releitura do Mercado Pago, mesmo cancelada e com o dinheiro liberado.
    const { pedidosParaConferirNoMercadoPago } = await import("../src/lib/pedidos/banco.js");
    const espera = await criarVenda("MERCADO_LIVRE", { mercadoPago: { ...liberadoNoMP, lidoEm: "2026-12-25T00:00:00.000Z" } });
    await sincronizar(espera.id);
    const naFila = async () => (await pedidosParaConferirNoMercadoPago({ agora: AGORA, idsExternos: [espera.idExterno] })).length;
    const passos = [await naFila()];
    await mudarVenda(espera.id, { status: "CANCELADO" });
    await sincronizar(espera.id);
    passos.push(await naFila());
    await mudarVenda(espera.id, { mercadoPago: { ...estornadoNoMP, lidoEm: "2026-12-25T00:00:00.000Z" } });
    await sincronizar(espera.id);
    passos.push(await naFila());
    conferir("fila do Mercado Pago: entra quando a venda e cancelada e sai com o estorno", passos, [0, 1, 0]);
  }
  {
    const c = await criarConta({ aviso: { tipo: "vendaMudou", texto: "x", em: "2026-12-20T00:00:00.000Z" } });
    await receber(c.id, 10);
    conferir("cancelar com recebimento", (await B.cancelarConta(c.id, "desistiu", QUEM)).erro, "Desfaça os recebimentos antes de cancelar.");
    await desfazerBaixa((await naTabela(c.id)).baixas[0].id, QUEM);
    conferir("cancelar sem motivo", [(await B.cancelarConta(c.id, "  ", QUEM)).erro, (await B.cancelarConta(c.id, undefined, QUEM)).erro, (await B.cancelarConta(c.id, " ab ", QUEM)).erro], Array(3).fill("Diga o motivo do cancelamento."));
    conferir("cancelar com motivo longo", (await B.cancelarConta(c.id, "x".repeat(301), QUEM)).erro, "O motivo tem no máximo 300 caracteres.");
    conferir("cancelar", (await B.cancelarConta(c.id, " desistiu ", QUEM)).ok, true);
    conferir("cancelada a mao", await naTabela(c.id).then((x) => [x.status, x.canceladaAMao, x.motivoDoCancelamento, x.aviso]), ["CANCELADA", true, "desistiu", null]);
    conferir("cancelar de novo", (await B.cancelarConta(c.id, "desistiu", QUEM)).erro, "A conta já está cancelada.");

    const anotada = await B.anotarCobranca(c.id, { texto: " falei com a Ana ", proximoContato: "2026-12-28" }, QUEM);
    conferir("cobranca em conta cancelada", [anotada.ok, anotada.cobranca.texto, anotada.cobranca.quem, anotada.cobranca.proximoContato, anotada.conta.proximoContato, soTiposSimples(anotada)], [true, "falei com a Ana", QUEM, "2026-12-28", "2026-12-28", true]);
    conferir("cobranca sem proximo contato limpa o da conta", (await B.anotarCobranca(c.id, { texto: "pagou" }, QUEM)).conta.proximoContato, null);
    conferir("cobranca vazia", (await B.anotarCobranca(c.id, { texto: " " }, QUEM)).erro, "Escreva o que foi falado.");
    conferir("cobranca longa", (await B.anotarCobranca(c.id, { texto: "x".repeat(1001) }, QUEM)).erro, "O texto tem no máximo 1000 caracteres.");
    conferir("cobranca com data invalida", (await B.anotarCobranca(c.id, { texto: "x", proximoContato: "amanha" }, QUEM)).erro, "Informe uma data válida para o próximo contato.");

    const lida = await B.lerConta(c.id);
    conferir("lerConta: cobrancas, a mais nova primeiro", lida.cobrancas.map((x) => x.texto), ["pagou", "falei com a Ana"]);
    conferir("lerConta: a baixa desfeita aparece", lida.baixas.map((b) => [b.valor, b.desfeitaPor]), [[10, QUEM]]);
    conferir("lerConta: que nao existe", await B.lerConta("zz-nao-existe"), null);
  }

  // -------------------------------------------------------------------------
  // Banco: listar e resumir
  // -------------------------------------------------------------------------
  {
    const doBanco = (filtro) => B.resumoDasContas(filtro, hojeDoTeste);
    // O banco pode ter outras contas: o topo e conferido pelo que ESTAS acrescentam.
    const antes = { todos: await doBanco({}), ml: await doBanco({ grupo: "MERCADO_LIVRE" }) };
    const venda = await prisma.pedidoDeVenda.findFirst({ where: { numero: { startsWith: "ZZ-FIN-" } }, select: { id: true, numeroDaVenda: true } });
    const doCliente = (mais) => criarConta({ clienteId: clienteDoTeste.id, ...mais });
    const variadas = [];
    for (const grupo of ["A_PRAZO", "OUTRO", "MERCADO_LIVRE", "LOJA_INTEGRADA"]) {
      for (const vencimento of ["2026-11-30", "2026-12-24", HOJE, "2026-12-26", "2027-01-01", "2027-01-02"]) {
        for (const mais of [{}, { status: "PARCIAL", valorBaixado: 30 }, { status: "QUITADA", valorBaixado: 100 }, { status: "CANCELADA" }]) variadas.push(await doCliente({ grupo, vencimento, ...mais }));
      }
    }
    const listar = (filtro) => B.listarContas({ clienteId: clienteDoTeste.id, porPagina: 500, ...filtro }, hojeDoTeste);
    const doMesmoCliente = (await listar({ situacao: "todas" })).contas;
    conferir("todas do cliente (com a manual de antes)", doMesmoCliente.length, variadas.length + 1);

    // O filtro e SQL e a coluna Situacao e JavaScript: se um dia divergirem, a tela mostra "Atrasada" fora do filtro.
    const aberta = (c) => c.status === "ABERTA" || c.status === "PARCIAL";
    const PELA_REGRA = {
      abertas: aberta,
      atrasadas: (c) => R.situacaoDaConta(c, HOJE).chave === "ATRASADA",
      hoje: (c) => aberta(c) && R.situacaoDaConta(c, HOJE).dias === 0,
      seteDias: (c) => aberta(c) && R.situacaoDaConta(c, HOJE).dias < 0 && R.situacaoDaConta(c, HOJE).dias >= -7,
      recebidas: (c) => R.situacaoDaConta(c, HOJE).chave === "RECEBIDA",
      canceladas: (c) => R.situacaoDaConta(c, HOJE).chave === "CANCELADA",
      todas: () => true,
    };
    const numeros = (contas) => contas.map((c) => c.numero).sort((a, b) => a - b);
    for (const [situacao, daRegra] of Object.entries(PELA_REGRA)) {
      const { contas, total } = await listar({ situacao });
      const esperadas = numeros(doMesmoCliente.filter(daRegra));
      conferir(`filtro ${situacao} igual a regra (${esperadas.length})`, [numeros(contas), total, total > 0], [esperadas, esperadas.length, true]);
    }
    conferir("sem situacao = em aberto", (await listar({})).total, (await listar({ situacao: "abertas" })).total);
    conferir("atrasadas do ML: nenhuma", (await listar({ situacao: "atrasadas", grupo: "MERCADO_LIVRE" })).total, 0);
    conferir("um grupo e dois grupos", [(await listar({ grupo: "A_PRAZO", situacao: "todas" })).total, (await listar({ grupo: ["A_PRAZO", "OUTRO"], situacao: "todas" })).total], [24, 49]);
    conferir("de e ate", [...new Set((await listar({ situacao: "todas", de: "2026-12-24", ate: HOJE })).contas.map((c) => c.vencimento))], ["2026-12-24", HOJE]);
    conferir("data torta e ignorada", (await listar({ situacao: "todas", de: "x", ate: "2026-02-30" })).total, 97);

    // Topo.
    const depois = { todos: await doBanco({}), ml: await doBanco({ grupo: "MERCADO_LIVRE" }) };
    const acrescimo = (onde) => Object.fromEntries(Object.keys(depois[onde]).map((k) => [k, { valor: Math.round((depois[onde][k].valor - antes[onde][k].valor) * 100) / 100, n: depois[onde][k].n - antes[onde][k].n }]));
    const semMes = ({ recebidoNoMes, ...resto }) => [resto, recebidoNoMes];
    const ZERADO = { valor: 0, n: 0 };
    conferir("topo: tudo igual a regra pura", semMes(acrescimo("todos")), [R.totaisDoTopo(variadas, HOJE), ZERADO]);
    conferir("topo do ML: vencida nao e atrasada", semMes(acrescimo("ml")), [{ atrasadas: ZERADO, hoje: { valor: 170, n: 2 }, seteDias: { valor: 340, n: 4 }, aReceber: { valor: 1020, n: 12 } }, ZERADO]);
    const mes = async () => (await doBanco({ grupo: "LOJA_INTEGRADA" })).recebidoNoMes;
    const mesAntes = await mes();
    const daLoja = await doCliente({ grupo: "LOJA_INTEGRADA" });
    await receber(daLoja.id, 10, { data: "2026-12-01" });
    await receber(daLoja.id, 20, { data: "2026-11-30" });
    const { baixa } = await receber(daLoja.id, 40);
    const noMes = await mes();
    await desfazerBaixa(baixa.id, QUEM);
    const semADesfeita = await mes();
    // O numero do topo leva a lista das contas com dinheiro NESTE mes, a parcial tambem e sem a baixa desfeita.
    const soDesfeita = await doCliente({ grupo: "LOJA_INTEGRADA" });
    await desfazerBaixa((await receber(soDesfeita.id, 10)).baixa.id, QUEM);
    conferir("filtro recebidas no mes", (await listar({ situacao: "recebidasNoMes" })).contas.map((c) => c.numero), [daLoja.numero]);
    await prisma.contaFinanceira.delete({ where: { id: soDesfeita.id } });
    conferir("recebido no mes: do dia 1o em diante, sem a desfeita", [noMes, semADesfeita].map((m) => [m.valor - mesAntes.valor, m.n - mesAntes.n]), [[50, 2], [10, 1]]);

    // Busca.
    const alvo = await doCliente({ nomeDaPessoa: "ZZ FIN Coppetec", descricao: "Proposta 2027", documento: "NN-778899", status: "QUITADA", grupo: "MERCADO_LIVRE", vencimento: "2026-01-05", pedidoId: venda.id });
    const achadas = async (busca, mais) => (await listar({ busca, situacao: "todas", ...mais })).contas.map((c) => c.numero);
    for (const busca of [`CR-${alvo.numero}`, R.numeroDaConta(alvo.numero), `cr ${alvo.numero}`, `cr${alvo.numero}`, ` CR - ${alvo.numero} `]) conferir(`busca "${busca}"`, await achadas(busca), [alvo.numero]);
    conferir("busca pelo codigo acha fora do filtro da tela", await achadas(`CR-${alvo.numero}`, { situacao: "abertas", grupo: "A_PRAZO", de: HOJE }), [alvo.numero]);
    conferir("busca PV", [await achadas(`PV${venda.numeroDaVenda}`), await achadas(`pv ${venda.numeroDaVenda}`), await achadas("PV999999999")], [[alvo.numero], [alvo.numero], []]);
    conferir("busca pelo numero solto da conta e da venda", [(await achadas(String(alvo.numero))).includes(alvo.numero), (await achadas(String(venda.numeroDaVenda))).includes(alvo.numero)], [true, true]);
    conferir("busca por texto", [await achadas("coppetec"), await achadas("proposta 2027"), await achadas("778899"), await achadas("coppetec", { situacao: "abertas" })], [[alvo.numero], [alvo.numero], [alvo.numero], []]);
    const comSinal = await doCliente({ nomeDaPessoa: "ZZ FIN 50%_a\\b", vencimento: "2027-05-05" });
    conferir("%, _ e barra na busca sao letras", [await achadas("0%_a"), await achadas("a\\b"), await achadas("%"), await achadas("ZZ_FIN")], [[comSinal.numero], [comSinal.numero], [comSinal.numero], []]);
    await prisma.contaFinanceira.delete({ where: { id: comSinal.id } });
    conferir("numero que nao cabe na coluna", await achadas("2000019457313352"), []);

    // Ordem e pagina.
    const [baixinha, media, alta] = [await doCliente({ valor: 5, valorBaixado: 1, status: "PARCIAL" }), await doCliente({ valor: 50, valorBaixado: 47, status: "PARCIAL" }), await doCliente({ valor: 3000, descricao: "a" })];
    const tres = new Set([baixinha.numero, media.numero, alta.numero]);
    const emOrdem = async (ordenar, direcao) => (await listar({ situacao: "todas", ordenar, direcao })).contas;
    const soAsTres = async (...ordem) => (await emOrdem(...ordem)).map((c) => c.numero).filter((n) => tres.has(n));
    conferir("por valor", [await soAsTres("valor", "asc"), await soAsTres("valor", "desc")], [[baixinha.numero, media.numero, alta.numero], [alta.numero, media.numero, baixinha.numero]]);
    conferir("por falta", [await soAsTres("falta", "asc"), await soAsTres("falta", "desc")], [[media.numero, baixinha.numero, alta.numero], [alta.numero, baixinha.numero, media.numero]]);
    const crescente = (lista, valor) => lista.every((c, i) => i === 0 || valor(lista[i - 1]) < valor(c) || (valor(lista[i - 1]) === valor(c) && lista[i - 1].numero < c.numero));
    conferir("vencimento e o padrao, com o numero no empate", [crescente(await emOrdem(), (c) => c.vencimento), crescente(await emOrdem("coluna-que-nao-existe", "desc"), (c) => c.vencimento)], [true, true]);
    conferir("empate pelo numero tambem na falta", crescente(await emOrdem("falta", "asc"), (c) => c.falta), true);
    const grupos = (contas) => contas.map((c) => R.situacaoDaConta(c, HOJE).chave).filter((chave, i, todas) => chave !== todas[i - 1]);
    conferir("por situacao", grupos(await emOrdem("situacao", "asc")), ["ATRASADA", "VENCE_HOJE", "AGUARDANDO_LIBERACAO", "AGUARDANDO_REPASSE", "PARCIAL", "A_VENCER", "RECEBIDA", "CANCELADA"]);
    conferir("descricao vazia no fim nos dois sentidos", [(await emOrdem("descricao", "asc")).at(-1).descricao, (await emOrdem("descricao", "desc")).at(-1).descricao], [null, null]);
    conferir("cliente e parcela ordenam", [(await emOrdem("cliente", "desc")).length, (await emOrdem("parcela", "asc")).length], [102, 102]);
    for (const ordenar of ["vencimento", "falta"]) {
      const paginas = [];
      for (let pagina = 1; pagina <= 3; pagina += 1) paginas.push(...(await listar({ situacao: "todas", ordenar, pagina, porPagina: 40 })).contas.map((c) => c.numero));
      conferir(`paginas por ${ordenar}: nenhuma repetida nem faltando`, paginas, (await emOrdem(ordenar, "asc")).map((c) => c.numero));
    }

    // Uma linha por venda parcelada (26/12/2026): a proxima em aberto na frente, a paga continua junto.
    {
      const parcelada = await criarVenda("BLING");
      const daVenda = (parcela, mais) => doCliente({ pedidoId: parcelada.id, parcela, parcelas: 3, grupo: "A_PRAZO", descricao: "ZZ parcelada", ...mais });
      const p1 = await daVenda(1, { vencimento: "2026-12-01", status: "QUITADA", valor: 100, valorBaixado: 100 });
      const p2 = await daVenda(2, { vencimento: "2027-03-01", valor: 100 });
      const p3 = await daVenda(3, { vencimento: "2027-04-01", valor: 100 });
      const porVenda = (filtro) => B.listarContasPorVenda({ clienteId: clienteDoTeste.id, porPagina: 500, ...filtro }, hojeDoTeste);
      const aLinha = async (filtro) => (await porVenda(filtro)).linhas.find((l) => l.conta.pedido?.id === parcelada.id && l.parcelas);
      const doLado = async () => { const l = await aLinha({}); return [l.conta.numero, l.parcelas.filter((c) => [p1, p2, p3].some((p) => p.id === c.id)).map((c) => c.numero)]; };
      conferir("parcelas juntas: a linha e a proxima em aberto", await doLado(), [p2.numero, [p1.numero, p2.numero, p3.numero]]);
      const soltas = await listar({});
      const juntas = await porVenda({});
      conferir("a pagina conta linhas, e `quantas` conta contas", [juntas.total, juntas.quantas, juntas.linhas.length], [soltas.total - 1, soltas.total, juntas.total]);
      for (const ordenar of ["vencimento", "cliente", "descricao", "parcela", "valor", "falta", "situacao"]) {
        const inteira = (await porVenda({ situacao: "todas", ordenar })).linhas.map((l) => l.conta.numero);
        const partes = [];
        for (let pagina = 1; pagina <= 3; pagina += 1) partes.push(...(await porVenda({ situacao: "todas", ordenar, pagina, porPagina: 40 })).linhas.map((l) => l.conta.numero));
        conferir(`linhas por ${ordenar}: nenhuma repetida nem faltando`, [partes, new Set(partes).size], [inteira, inteira.length]);
      }
      conferir("por data ou pelo codigo, cada parcela por si", [Boolean(await aLinha({ de: "2027-01-01" })), Boolean(await aLinha({ situacao: "recebidas" })), Boolean(await aLinha({ busca: `CR-${p2.numero}` }))], [false, false, false]);
      await prisma.contaFinanceira.deleteMany({ where: { id: { in: [p1.id, p2.id, p3.id] } } });
      const c = (id, status, vencimento, pedidoId = "v") => ({ id, status, vencimento, pedidoId, parcela: 1 });
      const [a, b, d] = [c("a", "QUITADA", "2026-01-01"), c("b", "QUITADA", "2026-02-01"), c("d", "CANCELADA", "2026-03-01")];
      conferir("tudo recebido: a ultima; a cancelada fica fora; sozinha nao vira grupo", [R.linhasPorVenda([a, b, d], [a, b]).map((l) => [l.conta.id, l.parcelas?.length ?? 0]), R.linhasPorVenda([a], [a])[0].parcelas], [[["b", 2], ["d", 0]], null]);
    }

    // A linha.
    await prisma.anexoDeConta.create({ data: { contaId: alvo.id, tipo: "BOLETO", arquivo: "zz.pdf", nomeOriginal: "boleto.pdf" } });
    const [linha] = (await listar({ busca: `CR-${alvo.numero}` })).contas;
    conferir("a linha", [linha.codigo, linha.temAnexo, linha.falta, linha.pedido, linha.cliente, linha.vencimento, soTiposSimples(linha)], [R.numeroDaConta(alvo.numero), true, 0, { id: venda.id, numeroDaVenda: venda.numeroDaVenda }, { id: clienteDoTeste.id, nome: "ZZ FIN Escola" }, "2026-01-05", true]);
    conferir("sem anexo", (await listar({ busca: `CR-${alta.numero}` })).contas[0].temAnexo, false);
    conferir("pela venda", (await B.listarContas({ pedidoId: venda.id, situacao: "todas" }, hojeDoTeste)).contas.some((c) => c.id === alvo.id), true);
    const inteira = await B.lerConta(alvo.id);
    conferir("lerConta: os anexos", [inteira.temAnexo, inteira.anexos.map((a) => [a.tipo, a.nomeOriginal, a.arquivo])], [true, [["BOLETO", "boleto.pdf", undefined]]]);
    conferir("lerConta: simples", soTiposSimples(inteira), true);
  }

  // -------------------------------------------------------------------------
  // Contas bancarias e configuracao
  // -------------------------------------------------------------------------
  {
    const nova = await B.salvarContaBancaria({ nome: " ZZ FIN Banco " });
    conferir("conta bancaria nova, no fim da lista", [nova.ok, nova.contaBancaria.nome, nova.contaBancaria.ativa, (await B.listarContasBancarias()).at(-1).id === nova.contaBancaria.id], [true, "ZZ FIN Banco", true, true]);
    const { id } = nova.contaBancaria;
    conferir("nome repetido sem diferenciar caixa", (await B.salvarContaBancaria({ nome: "zz fin BANCO" })).erro, "Já existe uma conta bancária com este nome.");
    conferir("nome com curinga nao e repetido", [(await B.salvarContaBancaria({ nome: "ZZ FIN B_nco" })).ok, (await B.salvarContaBancaria({ nome: "ZZ FIN %" })).ok, (await B.salvarContaBancaria({ nome: "zz fin b_NCO" })).ok], [true, true, false]);
    await prisma.contaBancaria.deleteMany({ where: { nome: { in: ["ZZ FIN B_nco", "ZZ FIN %"] } } });
    conferir("nome longo", (await B.salvarContaBancaria({ nome: `ZZ FIN ${"x".repeat(160)}` })).erro, "O nome tem no máximo 160 caracteres.");
    conferir("o proprio nome em outra caixa vale", (await B.salvarContaBancaria({ id, nome: "ZZ FIN BANCO" })).contaBancaria?.nome, "ZZ FIN BANCO");
    conferir("sem nome", [(await B.salvarContaBancaria({ nome: " " })).erro, (await B.salvarContaBancaria({ id, nome: "" })).erro], Array(2).fill("Informe o nome da conta bancária."));
    conferir("que nao existe", (await B.salvarContaBancaria({ id: "zz-nao-existe", nome: "ZZ FIN x" })).erro, "Conta bancária não encontrada.");
    conferir("desativar", (await B.salvarContaBancaria({ id, ativa: false })).contaBancaria, { id, nome: "ZZ FIN BANCO", ativa: false });
    conferir("so ativas", [(await B.listarContasBancarias({ soAtivas: true })).some((c) => c.id === id), (await B.listarContasBancarias()).some((c) => c.id === id)], [false, true]);
    conferir("receber numa desativada", (await receber((await criarConta()).id, 1, { contaBancariaId: id })).erro, "A conta bancária ZZ FIN BANCO está desativada.");

    conferir("a do Pagali nao se desativa", (await B.salvarContaBancaria({ id: "pagali", ativa: false })).erro, "Esta conta recebe as baixas automáticas do Pagali e não pode ser desativada.");
    conferir("a do Mercado Pago nao se desativa", (await B.salvarContaBancaria({ id: "mercado-pago", ativa: false })).erro, "Esta conta recebe as baixas automáticas do Mercado Pago e não pode ser desativada.");
    const renomeada = await B.salvarContaBancaria({ id: "mercado-pago", nome: "ZZ FIN MP", ativa: true });
    await B.salvarContaBancaria({ id: "mercado-pago", nome: "Mercado Pago" });
    conferir("mas se renomeia", renomeada.contaBancaria?.nome, "ZZ FIN MP");
  }
  {
    const guardada = await prisma.configFinanceira.findUnique({ where: { id: "financeiro" } });
    try {
      conferir("salvar a configuracao", await B.salvarConfigFinanceira({ telegramHora: "9", repasseLI: { " Cartao_Credito ": 30, pix: "1" }, desde: "2026-12-01" }), { ok: true, config: { repasseLI: { pix: 1, cartao_credito: 30 }, telegramHora: 9, desde: "2026-12-01" } });
      conferir("parcial mantem o resto", (await B.salvarConfigFinanceira({ desde: null })).config, { repasseLI: { pix: 1, cartao_credito: 30 }, telegramHora: 9, desde: null });
      const hora = "A hora do aviso vai de 0 a 23.";
      const prazo = "O prazo do repasse vai de 0 a 60 dias.";
      for (const [parcial, erro] of [
        [{ telegramHora: 24 }, hora], [{ telegramHora: 8.5 }, hora], [{ telegramHora: "" }, hora], [{ telegramHora: null }, hora],
        [{ repasseLI: { pix: 61 } }, prazo], [{ repasseLI: { pix: -1 } }, prazo], [{ repasseLI: { pix: "" } }, prazo], [{ repasseLI: [1] }, prazo], [{ repasseLI: null }, prazo],
        [{ desde: "2026-02-30" }, "Informe uma data válida."],
      ]) conferir(`configuracao recusa ${JSON.stringify(parcial)}`, await B.salvarConfigFinanceira(parcial), { ok: false, erro });
      conferir("a recusada nao grava", await B.lerConfigFinanceira(), { repasseLI: { pix: 1, cartao_credito: 30 }, telegramHora: 9, desde: null });
    } finally {
      const { repasseLI, telegramHora, desde } = guardada;
      await prisma.configFinanceira.update({ where: { id: "financeiro" }, data: { repasseLI, telegramHora, desde } });
    }
  }

  // -------------------------------------------------------------------------
  // Anexos
  // -------------------------------------------------------------------------
  {
    const A = await import("../src/lib/financeiro/arquivos.js");
    const rota = await import("../src/app/api/financeiro/anexos/[id]/route.js");
    const { readdir, readFile } = await import("node:fs/promises");
    const PDF = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n");
    const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]);
    const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0]);
    const pastaDe = (contaId) => readdir(`${A.RAIZ_FINANCEIRO}/${contaId}`).catch(() => []);
    const anexar = (contaId, mais = {}) => A.anexarNaConta(contaId, { bytes: PDF, nomeOriginal: "boleto.pdf", tipo: "BOLETO", ...mais }, QUEM);
    const [aberta, quitada, cancelada] = (await B.criarContasManuais({ nome: "ZZ FIN Anexos", valor: 30, primeiroVencimento: HOJE, parcelas: 3 }, QUEM)).contas;
    await prisma.contaFinanceira.update({ where: { id: quitada.id }, data: { status: "QUITADA" } });
    await prisma.contaFinanceira.update({ where: { id: cancelada.id }, data: { status: "CANCELADA" } });

    const primeiro = await anexar(aberta.id);
    conferir("anexa na aberta", [primeiro.ok, primeiro.anexo?.tipo, primeiro.anexo?.nomeOriginal, primeiro.anexo?.enviadoPor], [true, "BOLETO", "boleto.pdf", QUEM]);
    conferir("o anexo sai no mesmo formato do lerConta", (await B.lerConta(aberta.id)).anexos, [primeiro.anexo]);
    conferir(
      "anexa na quitada e na cancelada",
      [(await anexar(quitada.id, { bytes: JPG, tipo: "COMPROVANTE", nomeOriginal: "pix.jpg" })).ok, (await anexar(cancelada.id, { bytes: PNG, tipo: "OUTRO", nomeOriginal: "x.png" })).ok],
      [true, true],
    );

    conferir("texto com nome .pdf", await anexar(aberta.id, { bytes: Buffer.from("so texto") }), { ok: false, erro: "Envie o anexo em PDF, JPG ou PNG." });
    conferir("zip nao entra", (await anexar(aberta.id, { bytes: Buffer.from([0x50, 0x4b, 0x03, 0x04]), nomeOriginal: "a.docx" })).erro, "Envie o anexo em PDF, JPG ou PNG.");
    conferir("vazio", await anexar(aberta.id, { bytes: Buffer.alloc(0) }), { ok: false, erro: "Nenhum arquivo enviado." });
    conferir("acima de 20 MB", (await anexar(aberta.id, { bytes: Buffer.concat([PDF, Buffer.alloc(20 * 1024 * 1024)]) })).erro, "boleto.pdf tem 20.0 MB; o limite é 20 MB.");
    conferir("tipo desconhecido", await anexar(aberta.id, { tipo: "NOTA" }), { ok: false, erro: "Escolha o tipo do anexo." });
    conferir("conta que nao existe", await anexar("zznaoexiste1234"), { ok: false, erro: "Conta não encontrada." });
    conferir("conta com id de caminho nao grava nada", [(await anexar("../../zz")).erro, await readdir(`${A.RAIZ_FINANCEIRO}/../../zz`).catch(() => null)], ["Conta não encontrada.", null]);
    conferir("recusados nao deixam arquivo", (await pastaDe(aberta.id)).length, 1);

    const escapou = await anexar(aberta.id, { nomeOriginal: "../../.env" });
    const linha = await prisma.anexoDeConta.findUnique({ where: { id: escapou.anexo.id } });
    conferir("nome do disco e gerado", /^[0-9a-f]{32}\.pdf$/.test(linha.arquivo), true);
    conferir("fica na pasta da conta", (await pastaDe(aberta.id)).includes(linha.arquivo), true);
    conferir("o conteudo e o enviado", (await readFile(A.caminhoDoAnexo(linha))).equals(PDF), true);
    let recusou = false;
    try {
      A.caminhoDoAnexo({ contaId: aberta.id, arquivo: "../../.env" });
    } catch {
      recusou = true;
    }
    conferir("caminho fora do formato", recusou, true);

    const baixar = (id) => rota.GET(new Request("http://localhost/x"), { params: Promise.resolve({ id }) });
    const resposta = await baixar(primeiro.anexo.id);
    conferir(
      "download",
      [resposta.status, ...["Content-Type", "Content-Length", "Content-Disposition", "Cache-Control", "X-Content-Type-Options"].map((h) => resposta.headers.get(h))],
      [200, "application/pdf", String(PDF.length), `inline; filename="boleto.pdf"; filename*=UTF-8''boleto.pdf`, "private, no-store", "nosniff"],
    );
    conferir("download traz os bytes", Buffer.from(await resposta.arrayBuffer()).equals(PDF), true);
    conferir("download do que nao existe", (await baixar("zz-nao-existe")).status, 404);
    process.env.RISE_SIMULAR_LOGIN = "zz-fin-sem-acesso";
    try {
      const negada = await baixar(primeiro.anexo.id);
      conferir("download sem acesso", [negada.status, await negada.text()], [403, ""]);
    } finally {
      delete process.env.RISE_SIMULAR_LOGIN;
    }

    conferir("excluir", await A.excluirAnexo(primeiro.anexo.id, QUEM), { ok: true });
    conferir("excluiu linha e arquivo", [await prisma.anexoDeConta.count({ where: { id: primeiro.anexo.id } }), (await pastaDe(aberta.id)).length], [0, 1]);
    conferir("excluir de novo", await A.excluirAnexo(primeiro.anexo.id, QUEM), { ok: false, erro: "Anexo não encontrado." });
    conferir("excluir sem id nao apaga nada", [(await A.excluirAnexo(undefined, QUEM)).ok, await prisma.anexoDeConta.count({ where: { contaId: aberta.id } })], [false, 1]);
    await rm(A.caminhoDoAnexo(linha));
    conferir("arquivo sumido: download 404 e exclusao passa", [(await baixar(linha.id)).status, (await A.excluirAnexo(linha.id, QUEM)).ok], [404, true]);

    // Dois envios na vaga 20: so um entra, e o recusado nao deixa arquivo.
    await prisma.anexoDeConta.createMany({ data: Array.from({ length: 19 }, () => ({ contaId: aberta.id, tipo: "OUTRO", arquivo: `${"0".repeat(32)}.pdf`, nomeOriginal: "x.pdf" })) });
    const juntos = await Promise.all([anexar(aberta.id), anexar(aberta.id)]);
    conferir("maximo de 20", [juntos.map((r) => r.ok).sort(), juntos.find((r) => !r.ok)?.erro, (await pastaDe(aberta.id)).length], [[false, true], "Esta conta já tem 20 anexos.", 1]);
  }

  // -------------------------------------------------------------------------
  // Carga
  // -------------------------------------------------------------------------
  {
    const { cargaInicial, relerVendasAntigas } = await import("../src/lib/financeiro/cargaInicial.js");
    const PREFIXO = "ZZ-FIN-CARGA-";
    const guardada = await prisma.configFinanceira.findUnique({ where: { id: "financeiro" } });
    const gravarDesde = (desde) => prisma.configFinanceira.update({ where: { id: "financeiro" }, data: { desde } });
    const desdeNoBanco = async () => diaDe((await prisma.configFinanceira.findUnique({ where: { id: "financeiro" } })).desde);
    // So as vendas deste bloco: as outras do banco (as do dono, no PC) nunca entram.
    const carregar = (mais = {}) => cargaInicial({ agora: AGORA, prefixo: PREFIXO, ...mais });
    const daCarga = { pedido: { numero: { startsWith: PREFIXO } } };
    const quantas = () => prisma.contaFinanceira.count({ where: daCarga });
    const nova = (nome, origem, mais) => criarVenda(origem, { numero: `${PREFIXO}${nome}`, idExterno: `${PREFIXO}${nome}`, ...mais });
    const recusaDe = async (promessa) => promessa.then(() => null, (erro) => erro.message);
    try {
      await gravarDesde(null);
      // A primeira da fila e a que falha (o valor nao cabe na coluna): as outras tem de entrar assim mesmo.
      const falha = await nova("FALHA", "BLING", { pagamento: [{ forma: "Boleto", valor: 1e12, vencimento: "2027-01-07" }] });
      const aPrazo = await nova("PRAZO", "BLING", { dataDaVenda: new Date("2026-11-20T15:00:00Z"), pagamento: [{ forma: "Boleto", valor: 100, vencimento: "2026-12-20" }, { forma: "Boleto", valor: 200, vencimento: "2027-01-07" }] });
      const semVencimento = await nova("SEMVENC", "BLING", { dataDaVenda: new Date("2026-11-10T15:00:00Z"), pagamento: [{ forma: "Boleto", valor: 50 }] });
      // Lida depois da correcao: o Bling e que nao deu a data, e reler nao mudaria nada.
      const semDataNoBling = await nova("NULO", "BLING", { pagamento: [{ forma: "Pix", valor: 10, vencimento: null }] });
      await nova("CANCELADA", "BLING", { status: "CANCELADO", pagamento: [{ valor: 70 }] });
      const liberada = await nova("ML", "MERCADO_LIVRE", { mercadoPago: liberadoNoMP });
      await nova("MLANTIGA", "MERCADO_LIVRE", { dataDaVenda: new Date("2026-12-01T02:59:00Z"), mercadoPago: { ...liberadoNoMP, estornado: true } });
      const estornada = await nova("MLESTORNO", "MERCADO_LIVRE", { mercadoPago: { ...liberadoNoMP, estornado: true } });
      await nova("MLESTORNONOVO", "MERCADO_LIVRE", { mercadoPago: { ...liberadoNoMP, estornado: true, estornoParcial: false, emMediacao: false } });
      await nova("LI", "LOJA_INTEGRADA", { pagamento: [{ forma: "Pix", tipo: "pix" }] });
      await nova("LINAOPAGA", "LOJA_INTEGRADA", { status: "AGUARDANDO_PAGAMENTO" });

      // A sequencia do banco nao volta com a transacao desfeita: sem devolver, cada simulacao queimaria um numero por conta.
      const proximoNumero = async () => {
        const [{ last_value: ultimo, is_called: usado }] = await prisma.$queryRaw`SELECT last_value, is_called FROM "ContaFinanceira_numero_seq"`;
        return Number(ultimo) + (usado ? 1 : 0);
      };
      const { numero } = await prisma.contaFinanceira.create({ data: { tipo: "RECEBER", origem: "MANUAL", grupo: "OUTRO", nomeDaPessoa: "ZZ FIN Numero", valor: 1, vencimento: AGORA, vencimentoOriginal: AGORA } });
      const simulada = await carregar();
      conferir("simular (com uma falha) devolve os numeros das contas", await proximoNumero(), numero + 1);
      await recusaDe(carregar({ aoProgredir: () => { throw new Error("parou"); } }));
      conferir("simulacao que para no meio tambem devolve", await proximoNumero(), numero + 1);
      {
        // Devolver os numeros e so arrumacao: falhar nela nao pode esconder o relatorio nem o erro que parou a carga.
        const original = prisma.$transaction;
        prisma.$transaction = (corpo, opcoes) => (opcoes?.timeout === 30000 ? Promise.reject(new Error("ZZ sem trava")) : original.call(prisma, corpo, opcoes));
        try {
          console.log("(as 2 proximas linhas de erro sao do teste)");
          const semDevolver = await carregar();
          conferir("sem devolver os numeros: o relatorio sai inteiro e diz isso", [semDevolver.criadas, semDevolver.numerosNaoDevolvidos], [simulada.criadas, "ZZ sem trava"]);
          conferir("sem devolver os numeros: o erro que parou a carga continua a vista", await recusaDe(carregar({ aoProgredir: () => { throw new Error("parou"); } })), "parou");
        } finally {
          prisma.$transaction = original;
        }
        await carregar();
      }
      conferir("simular nao deixa conta, baixa nem corte", [await quantas(), await prisma.baixaDeConta.count({ where: { conta: daCarga } }), await desdeNoBanco()], [0, 0, null]);
      conferir("vendas vistas e contas novas", [simulada.pedidos, simulada.criadas, simulada.quitadas], [10, 6, 1]);
      conferir("a prazo", simulada.porGrupo.A_PRAZO, { contas: 4, novas: 4, total: 360, aReceber: 360, recebido: 0, atrasadas: { valor: 160, n: 3 } });
      conferir("ML liberado nasce recebido", simulada.porGrupo.MERCADO_LIVRE, { contas: 1, novas: 1, total: 41.3, aReceber: 0, recebido: 41.3, atrasadas: { valor: 0, n: 0 } });
      conferir("LI", [simulada.porGrupo.LOJA_INTEGRADA.contas, simulada.porGrupo.LOJA_INTEGRADA.recebido], [1, 0]);
      conferir("corte padrao", simulada.desde, { dia: "2026-12-01", jaGravado: false });
      conferir("vendas a reler e as contas que dependem delas", simulada.antigas, { semVencimento: { vendas: 1, contas: 1 }, estorno: { vendas: 1, contas: 1 } });
      conferir("a falha traz o numero da venda, sem nome nem quebra de linha", simulada.falhas.map((f) => [f.pedidoId, f.numeroDaVenda, /\n|ZZ FIN/.test(f.erro), f.erro.length > 0]), [[falha.id, falha.numeroDaVenda, false, true]]);
      conferir("corte escolhido na simulacao", (await carregar({ desde: "2026-12-11" })).porGrupo.MERCADO_LIVRE.contas, 0);
      conferir("corte que nao e data ou esta no futuro", [await recusaDe(carregar({ desde: "2026-02-30" })), await recusaDe(carregar({ desde: "2026-12-26" }))], ["A data do corte precisa ser um dia no formato AAAA-MM-DD.", "A data do corte não pode ser no futuro."]);

      const confirmada = await carregar({ confirmar: true });
      conferir("confirmar grava o que a simulacao mostrou", confirmada, simulada);
      conferir("e o corte", [await quantas(), await desdeNoBanco()], [6, "2026-12-01"]);
      conferir("a 1a conta de verdade segue a numeracao", (await prisma.contaFinanceira.aggregate({ where: daCarga, _min: { numero: true } }))._min.numero, numero + 1);
      await carregar();
      conferir("simular depois da carga nao muda o proximo numero", await proximoNumero(), numero + 7);
      conferir("ML liberado quitada, a prazo vencida aberta", [await resumoDe(liberada.id), await resumoDe(aPrazo.id)], [[[1, 41.3, "QUITADA", null]], [[1, 100, "ABERTA", null], [2, 200, "ABERTA", null]]]);

      const deNovo = await carregar({ confirmar: true, desde: "2026-12-15" });
      conferir("de novo cria zero, e o corte gravado vale mais que o pedido", [deNovo.criadas, await quantas(), deNovo.desde, await desdeNoBanco()], [0, 6, { dia: "2026-12-01", jaGravado: true }, "2026-12-01"]);
      conferir("de novo mostra as mesmas contas, nenhuma nova", deNovo.porGrupo.A_PRAZO, { ...simulada.porGrupo.A_PRAZO, novas: 0 });
      // Alguem grava outro corte entre a leitura e a gravacao: vale o que ficou no banco, e nao o que esta carga pediu.
      await gravarDesde(null);
      const corrida = await Promise.all(["2026-12-01", "2026-12-15"].map((desde) => carregar({ confirmar: true, desde })));
      conferir("dois cortes ao mesmo tempo: um so vale, para os dois", [new Set(corrida.map((r) => r.desde.dia)).size, corrida.map((r) => r.desde.jaGravado).sort(), corrida[0].desde.dia === (await desdeNoBanco())], [1, [false, true], true]);
      await gravarDesde(new Date("2026-12-01T00:00:00Z"));
      // Interrompida no meio: rodar de novo cria so o que faltou.
      await prisma.contaFinanceira.deleteMany({ where: { pedidoId: aPrazo.id } });
      conferir("continua de onde parou", [(await carregar({ confirmar: true })).criadas, await quantas()], [2, 6]);

      // Reler: so as duas antigas, por uma leitura falsa (SEM rede).
      const lidas = [];
      let apoiosLidos = 0;
      const APOIO = { formas: [], situacoes: [] };
      const comoLida = (pedido, mais) => ({ ...vazio(), origem: pedido.origem, canal: pedido.origem, idExterno: pedido.idExterno, numero: pedido.numero, dataDaVenda: pedido.dataDaVenda, atualizadoNaOrigemEm: AGORA, comprador: { nome: "ZZ FIN Comprador", documento: null, email: null, telefone: null }, statusDaOrigem: "paid", totais: { totalProdutos: 100, desconto: 0, freteCobrado: 0, total: 100 }, ...mais });
      const reler = (ler, mais = {}) => relerVendasAntigas({ agora: AGORA, prefixo: PREFIXO, lerApoio: async () => { apoiosLidos += 1; return APOIO; }, ler: async (origem, idExterno, { apoio } = {}) => { lidas.push(idExterno); return ler(origem, apoio); }, ...mais });
      const semLeitura = await reler((origem) => { if (origem === "BLING") throw new Error("GET /pedidos/vendas respondeu 500\ndetalhe"); return comoLida(estornada, { mercadoPagoErro: "HTTP 503" }); });
      conferir("reler: uma falha nao para as outras", [semLeitura.vendas, semLeitura.relidas, semLeitura.falhas.map((f) => [f.numeroDaVenda, f.erro])], [2, 0, [[semVencimento.numeroDaVenda, "GET /pedidos/vendas respondeu 500 detalhe"], [estornada.numeroDaVenda, "Mercado Pago: HTTP 503"]]]);
      conferir("reler: a venda que a origem nao devolve e falha", (await reler(() => null)).falhas.map((f) => f.erro), Array(2).fill("a origem não devolveu a venda"));
      conferir("a que falhou continua contada", (await carregar()).antigas, { semVencimento: { vendas: 1, contas: 1 }, estorno: { vendas: 1, contas: 1 } });
      lidas.length = 0;
      const progresso = [];
      const relida = await reler((origem) => (origem === "BLING" ? comoLida(semVencimento, { pagamento: [{ forma: "Boleto", valor: 50, vencimento: "2027-01-09" }] }) : comoLida(estornada, { mercadoPago: { ...liberadoNoMP, estornoParcial: false, emMediacao: false } })), { aoProgredir: (linha) => progresso.push(linha) });
      conferir("reler: so as antigas", [relida, lidas, progresso], [{ vendas: 2, relidas: 2, falhas: [] }, [semVencimento.idExterno, estornada.idExterno], ["2 de 2 venda(s)"]]);
      const depois = await carregar();
      conferir("nao sobra nenhuma, e reler de novo nao le nada", [depois.antigas, (await reler(() => null)).vendas], [{ semVencimento: { vendas: 0, contas: 0 }, estorno: { vendas: 0, contas: 0 } }, 0]);
      conferir("a conta ganhou o vencimento de verdade e a do ML nasceu", [diaDe((await contasDe(semVencimento.id))[0].vencimento), await resumoDe(estornada.id)], ["2027-01-09", [[1, 41.3, "QUITADA", null]]]);
      for (const n of [1, 2, 3]) await nova(`SEMVENC${n}`, "BLING", { pagamento: [{ forma: "Boleto", valor: 50 }] });
      apoiosLidos = 0;
      const apoiosRecebidos = [];
      await reler((_origem, apoio) => { apoiosRecebidos.push(apoio === APOIO); return null; });
      conferir("as listas do Bling sao lidas uma vez por rodada", [apoiosLidos, apoiosRecebidos], [1, [true, true, true]]);
      const semApoio = await reler(() => null, { lerApoio: async () => { throw new Error("GET /formas-pagamentos respondeu 500"); } });
      conferir("listas fora do ar: cada venda conta como falha", [semApoio.relidas, semApoio.falhas.map((f) => f.erro)], [0, Array(3).fill("GET /formas-pagamentos respondeu 500")]);
      conferir("a parcela sem data no Bling fica no dia da venda", diaDe((await contasDe(semDataNoBling.id))[0].vencimento), "2026-12-10");
    } finally {
      await gravarDesde(guardada.desde);
    }
  }

  // -------------------------------------------------------------------------
  // Passo a passo da tela
  // -------------------------------------------------------------------------
  {
    const { PASSOS_DAS_CONTAS } = await import("../src/lib/tour/contasAReceber.js");
    const PASTAS = ["src/components/financeiro", "src/app/financeiro/receber", "src/components/ui"];
    const fontes = await Promise.all(PASTAS.flatMap((pasta) => readdirSync(pasta).filter((nome) => nome.endsWith(".jsx")).map((nome) => readFile(path.join(pasta, nome), "utf8"))));
    const marcados = new Set([...fontes.join("\n").matchAll(/data-tour="([^"]+)"/g)].map(([, alvo]) => alvo));
    // Alvo que mudou de nome nao da erro na tela: o passo some calado, ou o balao aparece solto no meio.
    conferir("tour: todo alvo existe na tela", PASSOS_DAS_CONTAS.map((passo) => passo.alvo).filter((alvo) => alvo && !marcados.has(alvo)), []);
    conferir("tour: o que depende de acesso ou de conta na lista e pulado", ["conta", "marcar", "receber", "nova-conta", "ajustes"].filter((alvo) => !PASSOS_DAS_CONTAS.find((passo) => passo.alvo === alvo)?.pularSemAlvo), []);
  }

  // -------------------------------------------------------------------------
  // Banco e acessos
  // -------------------------------------------------------------------------
  const TABELAS = ["ContaFinanceira", "BaixaDeConta", "AnexoDeConta", "CobrancaDeConta", "ContaBancaria", "ConfigFinanceira"];
  const contarTabelas = async () =>
    (
      await prisma.$queryRaw`SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema = current_schema() AND table_name = ANY(${TABELAS})`
    )[0].n;
  conferir("tabelas", await contarTabelas(), 6);

  const contas = await prisma.$queryRaw`SELECT nome FROM "ContaBancaria" WHERE nome NOT LIKE 'ZZ FIN%' ORDER BY ordem`.catch(() => []);
  conferir("contas bancarias semeadas", contas.map((conta) => conta.nome), ["Banrisul", "Nubank", "Mercado Pago", "Caixa", "Pagali"]);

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
  await limpar();
  if (MANTER) await deixarContasParaATela();
  await prisma.$disconnect();
}

/** Uma de cada caso que a lista desenha, com os vencimentos contados de hoje. */
async function deixarContasParaATela() {
  const { hojeEmSaoPaulo, somarDias } = await import("../src/lib/propostas/regras.js");
  const { receberConta } = await import("../src/lib/financeiro/baixa.js");
  const { anexarNaConta } = await import("../src/lib/financeiro/arquivos.js");
  const hoje = hojeEmSaoPaulo();
  const aviso = (tipo, texto) => ({ tipo, texto, em: new Date().toISOString() });
  let n = 0;
  const criar = async ({ nome, dias, venda = null, oc = null, recebido = 0, anexo = false, ...mais }) => {
    n += 1;
    const nomeDaPessoa = `ZZ FIN ${nome}`;
    const cliente = await prisma.cliente.create({ data: { nome: nomeDaPessoa, tipoPessoa: "JURIDICA" } });
    const pedido = venda
      ? await prisma.pedidoDeVenda.create({
          data: {
            origem: venda, canal: venda, idExterno: `ZZ-FIN-T${n}`, numero: `ZZ-FIN-T${n}`, dataDaVenda: new Date(), atualizadoNaOrigemEm: new Date(), nomeDoComprador: nomeDaPessoa, clienteId: cliente.id,
            enderecoDeEntrega: {}, status: "PAGO", statusDaOrigem: "x", pagamento: [], envio: {}, historico: [], totalProdutos: mais.valor, desconto: 0, freteCobrado: 0, total: mais.valor,
          },
        })
      : null;
    const vencimento = new Date(`${somarDias(hoje, dias)}T00:00:00Z`);
    const conta = await prisma.contaFinanceira.create({
      data: {
        tipo: "RECEBER", origem: venda ? "VENDA" : "MANUAL", grupo: { BLING: "A_PRAZO", MERCADO_LIVRE: "MERCADO_LIVRE", LOJA_INTEGRADA: "LOJA_INTEGRADA" }[venda] ?? "OUTRO",
        nomeDaPessoa, clienteId: cliente.id, pedidoId: pedido?.id ?? null, vencimento, vencimentoOriginal: vencimento, forma: "Boleto",
        ...(pedido && { descricao: `Venda ${pedido.numeroDaVenda}${oc ? ` · OC ${oc}` : ""}` }), ...mais,
      },
    });
    if (recebido) await receberConta(conta.id, { valor: recebido, data: hoje, contaBancariaId: "nubank" }, "zz-fin");
    if (anexo) await anexarNaConta(conta.id, { bytes: Buffer.from("%PDF-1.4 ZZ"), nomeOriginal: "boleto zz.pdf", tipo: "BOLETO" }, "zz-fin");
  };
  await criar({ nome: "SENAI São Bernardo do Campo Escola Mariano Ferraz", dias: -7, venda: "BLING", oc: "2822", valor: 1260, anexo: true, aviso: aviso("vendaMudou", "A venda mudou: parcela de R$1.260,00 para R$1.300,00") });
  await criar({ nome: "Metalúrgica Galópolis", dias: -2, venda: "BLING", valor: 500, recebido: 180 });
  await criar({ nome: "João Silva", dias: 0, venda: "BLING", parcela: 2, parcelas: 3, valor: 380 });
  await criar({ nome: "Coppetec", dias: 3, venda: "BLING", parcela: 1, parcelas: 2, valor: 900, recebido: 500 });
  await criar({ nome: "Devolver Já Automação", dias: 5, venda: "BLING", valor: 240, recebido: 100, aviso: aviso("vendaCancelada", "Venda cancelada com valor recebido: devolver ao cliente") });
  await criar({ nome: "Devolvida do ML", dias: -4, venda: "MERCADO_LIVRE", valor: 96.4, recebido: 96.4, aviso: aviso("devolvidaML", "Venda cancelada ou devolvida: o Mercado Livre devolve ao cliente. Confira o estorno no Mercado Pago.") });
  await criar({ nome: "Oficina do Bairro", dias: 12, valor: 12345.67, descricao: "Conserto do CLP da linha 2 e revisão completa do painel elétrico da estufa de secagem" });
  await criar({ nome: "Aluguel da sala", dias: 340, valor: 800, parcela: 12, parcelas: 12 });
  await criar({ nome: "Comprador do ML", dias: -3, venda: "MERCADO_LIVRE", valor: 41.5 });
  await criar({ nome: "Outro do ML", dias: 9, venda: "MERCADO_LIVRE", valor: 187.2 });
  await criar({ nome: "Cliente da Loja", dias: -1, venda: "LOJA_INTEGRADA", valor: 96.4 });
  await criar({ nome: "Já Pagou Ltda", dias: -4, venda: "BLING", valor: 310, recebido: 310, anexo: true });
  await criar({ nome: "Desistiu da Compra", dias: 6, venda: "BLING", valor: 75, status: "CANCELADA", canceladaAMao: true, motivoDoCancelamento: "pedido excluído no Bling" });
  console.log("\n13 contas ZZ FIN deixadas para conferir a tela.");
}

console.log(falhas === 0 ? "\nTodas as asserções passaram." : `\n${falhas} asserção(ões) falharam.`);
process.exit(falhas === 0 ? 0 : 1);
