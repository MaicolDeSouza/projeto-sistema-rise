import "dotenv/config";

/**
 * Testes das contas a pagar (spec 2026-12-25-contas-a-pagar-design.md). SEM rede.
 *
 *   npm run teste:pagar
 *   npm run teste:pagar -- --manter   (no fim deixa 14 contas ZZ PAG, uma de cada caso, para conferir a tela; a proxima rodada apaga)
 *
 * Os blocos com banco so escrevem ZZ-PAG-* (credor "ZZ PAG *", fornecedor "ZZ Pag *" e os pedidos de compra dele),
 * apagados no comeco e no fim.
 */

// O Next le o AsyncLocalStorage do global: sem isto o revalidatePath da acao do Fornecedor lanca (ver teste-atividades.js).
globalThis.AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;

const { register } = await import("node:module");
const { pathToFileURL } = await import("node:url");
register(new URL("./resolver-alias.js", import.meta.url), pathToFileURL("./"));

const { prisma } = await import("../src/lib/db.js");

const MANTER = process.argv.includes("--manter");
const { existsSync } = await import("node:fs");
const { readFile, readdir, rm, rmdir } = await import("node:fs/promises");
const path = await import("node:path");
/** Os anexos das contas ZZ moram aqui, numa pasta por conta. */
const PASTA_DOS_ANEXOS = path.join(process.cwd(), "dados", "financeiro", "pagar");

let falhas = 0;
function conferir(nome, obtido, esperado) {
  const ok = JSON.stringify(obtido) === JSON.stringify(esperado);
  if (!ok) falhas++;
  console.log(
    `${ok ? "ok   " : "FALHA"} ${nome}${ok ? "" : ` -> obtido ${JSON.stringify(obtido)}, esperado ${JSON.stringify(esperado)}`}`,
  );
}

const codigoDoErro = (promessa) => promessa.then(() => null, (erro) => erro.code ?? erro.message);

/** Contas antes dos pedidos: o pedido apagado so solta a conta (SetNull), e ela ficaria orfa no banco. */
async function limpar() {
  const fornecedores = { nome: { startsWith: "ZZ Pag" } };
  const contas = {
    OR: [
      { id: { startsWith: "ZZ-PAG-" } },
      { nomeDoCredor: { startsWith: "ZZ PAG" } },
      { fornecedor: fornecedores },
      { pedidoDeCompra: { fornecedor: fornecedores } },
    ],
  };
  // A pasta antes da conta: sem a linha ninguem saberia mais de quem ela era.
  for (const { id } of await prisma.contaAPagar.findMany({ where: contas, select: { id: true } })) {
    await rm(path.join(PASTA_DOS_ANEXOS, id), { recursive: true, force: true });
  }
  // A conta segura o cartao e o modelo (Restrict); a fatura tem o nome do cartao por credor.
  await prisma.contaAPagar.deleteMany({ where: { OR: [...contas.OR, { cartao: { nome: { startsWith: "ZZ PAG" } } }, { modelo: { nome: { startsWith: "ZZ PAG" } } }] } });
  await prisma.modeloDeContaMensal.deleteMany({ where: { nome: { startsWith: "ZZ PAG" } } });
  // So sai vazia: anexo que nao e do teste segura a pasta.
  await rmdir(PASTA_DOS_ANEXOS).catch(() => {});
  // O pedido segura o fornecedor (Restrict).
  await prisma.pedidoDeCompra.deleteMany({ where: { fornecedor: fornecedores } });
  // O produto segura o item do pedido (Restrict) e leva junto os vinculos com o fornecedor.
  await prisma.produto.deleteMany({ where: { sku: { startsWith: "ZZ-PAG-" } } });
  await prisma.fornecedor.deleteMany({ where: fornecedores });
  await prisma.categoriaDeDespesa.deleteMany({ where: { nome: { startsWith: "ZZ PAG" } } });
  // Por ultimo: a parcela do pedido tambem segura o cartao.
  await prisma.cartaoDeCredito.deleteMany({ where: { nome: { startsWith: "ZZ PAG" } } });
}

try {
  await limpar();

  // -------------------------------------------------------------------------
  // Regras
  // -------------------------------------------------------------------------
  {
    const {
      numeroDaContaAPagar, faltaAPagar, statusPeloPago, situacaoDaContaAPagar, validarContaManual, validarPagamento,
      saiDoBanco, totaisDoTopoAPagar, contaAPagarParaTela,
    } = await import("../src/lib/financeiro/pagar/regras.js");
    const { hojeEmSaoPaulo } = await import("../src/lib/propostas/regras.js");
    const { Prisma } = await import("../src/generated/prisma/client.ts");

    const hoje = "2026-12-25";
    const dia = (texto) => new Date(`${texto}T00:00:00Z`);
    const conta = (mais) => ({ status: "ABERTA", valor: 100, valorPago: 0, vencimento: dia("2027-01-10"), ...mais });

    conferir("numero da conta", numeroDaContaAPagar(31), "CP-0031");
    conferir("desconto sai a menos do banco", saiDoBanco({ valor: 1000, juros: 0, desconto: 30 }), 970);
    conferir("juros sem perder o centavo", saiDoBanco({ valor: 100.1, juros: 0.2, desconto: 0 }), 100.3);
    conferir("sem juros nem desconto", saiDoBanco({ valor: 50 }), 50);

    conferir(
      "o que falta: parte paga, paga a mais e centavos",
      [faltaAPagar(conta({ valorPago: 40 })), faltaAPagar(conta({ valorPago: 120 })), faltaAPagar(conta({ valor: 100.3, valorPago: 100.1 }))],
      [60, 0, 0.2],
    );
    conferir(
      "conta encerrada nao mostra falta",
      ["pedirDevolucao", "parcelaSobrou", "pedidoMudou"].map((tipo) => faltaAPagar(conta({ valorPago: 40, aviso: { tipo } }))),
      [0, 0, 60],
    );
    conferir("conta cancelada nao mostra falta", [faltaAPagar(conta({ status: "CANCELADA" })), faltaAPagar(conta({ status: "CANCELADA", valorPago: 40 }))], [0, 0]);
    conferir(
      "status pelo pago",
      [0, 40, 100].map((valorPago) => statusPeloPago({ valor: 100, valorPago, status: "ABERTA" })),
      ["ABERTA", "PARCIAL", "QUITADA"],
    );

    const situacao = (mais, em = hoje) => situacaoDaContaAPagar(conta(mais), em);
    conferir(
      "vencida ontem e parcial e atrasada",
      situacao({ status: "PARCIAL", valorPago: 40, vencimento: dia("2026-12-24") }),
      { chave: "ATRASADA", texto: "Atrasada", tom: "vermelho", dias: 1 },
    );
    // 23h de Sao Paulo: no UTC ja e o dia 26.
    const tardeDaNoite = hojeEmSaoPaulo(new Date("2026-12-26T02:00:00Z"));
    conferir("vence hoje pelo dia de Sao Paulo", situacao({ vencimento: dia("2026-12-25") }, tardeDaNoite).chave, "VENCE_HOJE");
    conferir(
      "as outras situacoes",
      [
        situacao({ valorAConfirmar: true }),
        situacao({ valorAConfirmar: true, status: "PARCIAL" }),
        situacao({ status: "PARCIAL" }),
        situacao({}),
        situacao({ status: "QUITADA", vencimento: dia("2026-12-01") }),
        situacao({ status: "QUITADA", aviso: { tipo: "pedirDevolucao" } }),
        situacao({ status: "CANCELADA", vencimento: dia("2026-12-01") }),
        situacao({ status: "NA_FATURA", vencimento: dia("2026-12-01") }),
      ].map((s) => [s.chave, s.texto, s.tom]),
      [
        ["A_CONFIRMAR", "A confirmar", "ambar"],
        ["A_CONFIRMAR", "A confirmar", "ambar"],
        ["PARCIAL", "Parcial", "azul"],
        ["A_VENCER", "A vencer", "cinza"],
        ["PAGA", "Paga", "verde"],
        ["PAGA", "Paga", "verde"],
        ["CANCELADA", "Cancelada", "cinza"],
        ["NA_FATURA", "Na fatura", "cinza"],
      ],
    );
    // A mesma regra no servidor e na tela: a caixa da lista apaga com a frase que o lote devolveria.
    const regras = await import("../src/lib/financeiro/pagar/regras.js");
    const noLote = (mais) => (regras.porQueNaoEntraNoLote ? regras.porQueNaoEntraNoLote(mais) : "sem a regra");
    const daTela = (mais) => contaAPagarParaTela({ id: "zz", numero: 1, parcela: 1, parcelas: 1, moeda: "BRL", valorAConfirmar: false, vencimentoOriginal: dia(hoje), ...conta(mais) }, hoje);
    conferir(
      "quem entra no lote, pela linha do banco e pela conta da tela",
      [{}, { status: "PARCIAL", valorPago: 40 }, { valorAConfirmar: true }, { moeda: "USD" }, { status: "QUITADA" }, { status: "CANCELADA", valorAConfirmar: true }].map((mais) => [noLote(conta(mais)), noLote(daTela(mais))]),
      [null, null, "Confirme o valor antes de pagar em lote.", "Conta em dólar não entra no lote.", "A conta já está paga.", null].map((motivo) => [motivo, motivo]),
    );
    conferir(
      "atrasada e vence hoje ganham de a confirmar",
      [situacao({ valorAConfirmar: true, vencimento: dia("2026-12-24") }).chave, situacao({ valorAConfirmar: true, vencimento: dia(hoje) }).chave],
      ["ATRASADA", "VENCE_HOJE"],
    );

    const pagar = (pagamento, mais) => validarPagamento({ valor: 30, data: hoje, ...pagamento }, conta(mais), hoje).erro;
    conferir("pagamento do tamanho da falta", validarPagamento({ valor: 100, data: hoje }, conta(), hoje), { ok: true, erro: null });
    conferir("desconto igual ao valor passa", pagar({ desconto: 30 }), null);
    conferir("desconto maior que o valor", pagar({ desconto: 30.01 }), "O desconto não pode passar do valor.");
    conferir("valor acima do que falta", pagar({ valor: 100.01 }), "O valor passa do que falta (R$100,00).");
    conferir("data de amanha", pagar({ data: "2026-12-26" }), "A data não pode ser no futuro.");
    conferir("data que nao existe", pagar({ data: "2026-02-30" }), "Informe a data do pagamento.");
    conferir("conta cancelada", pagar({}, { status: "CANCELADA" }), "A conta está cancelada.");
    conferir("conta na fatura", pagar({}, { status: "NA_FATURA" }), "Esta conta é paga pela fatura do cartão.");
    conferir("valor zero", pagar({ valor: 0 }), "Informe um valor maior que zero.");
    conferir(
      "juros e desconto negativos",
      [pagar({ juros: -1 }), pagar({ desconto: -0.01 })],
      ["Juros e desconto não podem ser negativos.", "Juros e desconto não podem ser negativos."],
    );
    conferir(
      "juros alto demais para a coluna",
      [pagar({ juros: 9_999_999.99 }), pagar({ juros: 10_000_000 }), pagar({ juros: 1e12 }), pagar({ juros: Infinity })],
      [null, "O valor de juros é alto demais.", "O valor de juros é alto demais.", "O valor de juros é alto demais."],
    );
    conferir(
      "conta com Decimal do Prisma",
      [
        pagar({ valor: 60 }, { valor: new Prisma.Decimal("100.00"), valorPago: new Prisma.Decimal("40.00") }),
        pagar({ valor: 60.01 }, { valor: new Prisma.Decimal("100.00"), valorPago: new Prisma.Decimal("40.00") }),
      ],
      [null, "O valor passa do que falta (R$60,00)."],
    );

    const manual = { nome: "ZZ PAG Credor", categoriaId: "outras", valor: 100, primeiroVencimento: "2027-01-10" };
    const erros = (mais) => Object.keys(validarContaManual({ ...manual, ...mais }).erros);
    conferir("conta digitada completa", validarContaManual(manual), { ok: true, erros: {} });
    conferir("fornecedor do cadastro dispensa o nome", erros({ nome: "", fornecedorId: "x" }), []);
    conferir(
      "conta digitada vazia",
      validarContaManual({}),
      {
        ok: false,
        erros: {
          nome: "Informe o fornecedor ou o nome.",
          categoria: "Escolha a categoria.",
          valor: "Informe um valor maior que zero.",
          vencimento: "Informe um vencimento válido.",
        },
      },
    );
    conferir(
      "parcelas de 1 a 60",
      [erros({ parcelas: 60 }), erros({ parcelas: 61 }), erros({ parcelas: 0 }), erros({ parcelas: 1.5 })],
      [[], ["parcelas"], ["parcelas"], ["parcelas"]],
    );
    conferir("centavos de menos para as parcelas", erros({ valor: 0.02, parcelas: 3 }), ["valor"]);
    conferir("descricao ate 200", [erros({ descricao: "a".repeat(200) }), erros({ descricao: "a".repeat(201) })], [[], ["descricao"]]);

    const doTopo = [
      conta({ valor: 240, vencimento: dia("2026-12-22") }),
      conta({ valor: 1000, vencimento: dia(hoje) }),
      conta({ valor: 500, valorPago: 120, status: "PARCIAL", vencimento: dia(hoje) }),
      conta({ valor: 500, status: "NA_FATURA", vencimento: dia(hoje) }),
      conta({ valor: 70, vencimento: dia("2026-12-26") }),
      conta({ valor: 30, vencimento: dia("2027-01-01") }),
      conta({ valor: 5, vencimento: dia("2027-01-02") }),
      conta({ valor: 900, status: "QUITADA", valorPago: 900 }),
      conta({ valor: 900, status: "CANCELADA", vencimento: dia("2026-12-01") }),
    ];
    conferir("totais do topo", totaisDoTopoAPagar(doTopo, hoje), {
      atrasadas: { valor: 240, n: 1 },
      hoje: { valor: 1380, n: 2 },
      seteDias: { valor: 100, n: 2 },
      aPagar: { valor: 1725, n: 6 },
    });

    const lida = {
      id: "c1", numero: 31, origem: "COMPRA", status: "PARCIAL", nomeDoCredor: "ZZ PAG Credor", fornecedorId: "f1",
      pedidoDeCompra: { id: "p1", numero: 73 }, descricao: "PC-0073", categoriaId: "mercadoria",
      categoria: { nome: "Mercadoria para revenda" }, parcela: 1, parcelas: 3, moeda: "BRL",
      valor: new Prisma.Decimal("100.00"), valorPago: new Prisma.Decimal("40.00"), valorAConfirmar: false,
      vencimento: dia("2026-12-24"), vencimentoOriginal: dia("2026-12-20"), forma: "Boleto", documento: null,
      observacoes: null, editadaAMao: true, canceladaAMao: false, motivoDoCancelamento: null, quitadaEm: null,
      aviso: null, _count: { anexos: 1 },
    };
    conferir("conta como vai para a tela", contaAPagarParaTela(lida, hoje), {
      id: "c1", numero: 31, codigo: "CP-0031", origem: "COMPRA", status: "PARCIAL", credor: "ZZ PAG Credor", fornecedorId: "f1",
      pedido: { id: "p1", numero: 73 }, descricao: "PC-0073", categoriaId: "mercadoria", categoria: "Mercadoria para revenda",
      cartao: null, fatura: null, compras: null, parcela: "1/3", moeda: "BRL", valor: 100, valorPago: 40, falta: 60, valorAConfirmar: false,
      vencimento: "2026-12-24", vencimentoOriginal: "2026-12-20", forma: "Boleto", documento: null, observacoes: null,
      editadaAMao: true, canceladaAMao: false, motivoDoCancelamento: null, quitadaEm: null,
      situacao: { chave: "ATRASADA", texto: "Atrasada", tom: "vermelho", dias: 1 }, temAnexo: true, aviso: null,
    });
    const semNada = contaAPagarParaTela({ ...lida, pedidoDeCompra: null, parcela: 0, _count: undefined, anexos: [] }, hoje);
    conferir("entrada, sem pedido e sem anexo", [semNada.parcela, semNada.pedido, semNada.temAnexo], ["Entrada", null, false]);
  }

  // -------------------------------------------------------------------------
  // Fatura: regras
  // -------------------------------------------------------------------------
  {
    const {
      faturaDaData, mesSeguinte, ultimoDiaDoMes, diaNoMes, descricaoDaFatura, validarCartao, validarAjuste, porQueNaoSaiDaFatura,
    } = await import("../src/lib/financeiro/pagar/faturaRegras.js");
    const cai = (dia, fecha, vence, meses) => {
      const f = faturaDaData(dia, { diaDoFechamento: fecha, diaDoVencimento: vence }, meses);
      return [f.mesDaFatura, f.fechamento, f.vencimento];
    };
    conferir("fatura: compra antes do fechamento, virando o ano", cai("2026-12-10", 25, 5), ["2027-01", "2026-12-25", "2027-01-05"]);
    conferir("fatura: compra no dia do fechamento ainda entra", cai("2026-12-25", 25, 5), ["2027-01", "2026-12-25", "2027-01-05"]);
    conferir("fatura: compra depois do fechamento vai para a seguinte", cai("2026-12-26", 25, 5), ["2027-02", "2027-01-25", "2027-02-05"]);
    conferir("fatura: vence no mesmo mes do fechamento", cai("2027-01-02", 3, 10), ["2027-01", "2027-01-03", "2027-01-10"]);
    conferir("fatura: mesmo mes, depois do fechamento", cai("2027-01-04", 3, 10), ["2027-02", "2027-02-03", "2027-02-10"]);
    conferir("fatura: fechamento 31 em fevereiro", cai("2027-02-15", 31, 10), ["2027-03", "2027-02-28", "2027-03-10"]);
    conferir("fatura: a compra no ultimo dia do mes curto entra no fechamento 31", cai("2027-02-28", 31, 10)[1], "2027-02-28");
    conferir("fatura: vencimento 31 em fevereiro", cai("2027-02-10", 20, 31), ["2027-02", "2027-02-20", "2027-02-28"]);
    conferir("fatura: vencimento 31 em ano bissexto", cai("2028-02-10", 20, 31)[2], "2028-02-29");
    conferir("fatura: parcela dois meses a frente", cai("2026-12-10", 25, 5, 2), ["2027-03", "2027-02-25", "2027-03-05"]);
    conferir("fatura: contas de mes", [mesSeguinte("2026-12"), mesSeguinte("2027-01"), ultimoDiaDoMes(2100, 2), diaNoMes(2027, 4, 31)], ["2027-01", "2027-02", 28, "2027-04-30"]);
    conferir("fatura: descricao", [descricaoDaFatura("2027-01", 6), descricaoDaFatura("2027-12", 1)], ["Fatura jan/2027 · 6 compras", "Fatura dez/2027 · 1 compra"]);
    conferir("cartao valido", validarCartao({ nome: "ZZ PAG Azul", diaDoFechamento: 25, diaDoVencimento: 5 }), { ok: true, erros: {} });
    conferir(
      "cartao sem nome e com dias fora do mes",
      Object.keys(validarCartao({ nome: " ", diaDoFechamento: 0, diaDoVencimento: 32 }).erros),
      ["nome", "diaDoFechamento", "diaDoVencimento"],
    );
    conferir("cartao: nome longo e dia quebrado", Object.keys(validarCartao({ nome: "a".repeat(41), diaDoFechamento: 2.5, diaDoVencimento: "" }).erros), ["nome", "diaDoFechamento", "diaDoVencimento"]);
    conferir("ajuste negativo vale", validarAjuste({ descricao: "Estorno", valor: -12.5, categoriaId: "outras" }), { ok: true, erros: {} });
    conferir("ajuste vazio", Object.keys(validarAjuste({ descricao: "", valor: 0, categoriaId: "" }).erros), ["descricao", "valor", "categoriaId"]);
    conferir(
      "por que nao sai da fatura",
      [
        porQueNaoSaiDaFatura({ origem: "COMPRA" }, { status: "ABERTA", valorPago: 0 }),
        porQueNaoSaiDaFatura({ origem: "COMPRA" }, { status: "QUITADA", valorPago: 10 }),
        porQueNaoSaiDaFatura({ origem: "AJUSTE" }, { status: "ABERTA", valorPago: 0 }),
      ],
      [null, "A fatura já está paga.", "Ajuste não sai da fatura: exclua o ajuste."],
    );
  }

  // -------------------------------------------------------------------------
  // Prazos do fornecedor, escritos em texto
  // -------------------------------------------------------------------------
  {
    const { prazosDoTexto } = await import("../src/lib/financeiro/pagar/regras.js");
    const ERRO = { erro: "Prazos: use dias separados por barra, como 28/35/42." };
    conferir("prazos com barra", prazosDoTexto("28/35/42"), [28, 35, 42]);
    conferir("prazos com vírgula e espaço saem em ordem", [prazosDoTexto("42, 28"), prazosDoTexto(" 42 28  35 "), prazosDoTexto("28 / 35")], [[28, 42], [28, 35, 42], [28, 35]]);
    conferir("prazos vazios", [prazosDoTexto(""), prazosDoTexto("  "), prazosDoTexto(null), prazosDoTexto(undefined)], [[], [], [], []]);
    conferir("prazo repetido vira um", prazosDoTexto("28/28/35"), [28, 35]);
    conferir("o que não é prazo", ["abc", "28/abc", "-5", "1.5", "28;35", "/"].map(prazosDoTexto), Array(6).fill(ERRO));
    conferir("prazo de 0 a 365", [prazosDoTexto("0/365"), prazosDoTexto("400"), prazosDoTexto("28/366")], [[0, 365], ...Array(2).fill({ erro: "Prazos: cada um vai de 0 a 365 dias." })]);
    const ate = (n) => prazosDoTexto(Array.from({ length: n }, (_, i) => i).join("/"));
    conferir("até 12 prazos", [ate(12).length, ate(13)], [12, { erro: "Prazos: use até 12." }]);
  }

  // -------------------------------------------------------------------------
  // Contas esperadas (objetos literais, sem banco)
  // -------------------------------------------------------------------------
  {
    const { parcelasDoPedido, linhasPelosPrazos, contasEsperadasDoPedidoDeCompra } = await import(
      "../src/lib/financeiro/pagar/parcelasDoPedido.js"
    );
    const { Prisma } = await import("../src/generated/prisma/client.ts");
    const dia = (texto) => new Date(`${texto}T00:00:00Z`);

    const enviadoEm = new Date("2026-12-10T15:00:00Z");
    const tres = [{ parcela: 1, dias: 28 }, { parcela: 2, dias: 35 }, { parcela: 3, dias: 42 }];
    const parcelas = (mais) => parcelasDoPedido({ total: 100, entrada: 0, linhas: tres, enviadoEm, ...mais });
    const valores = (r) => r.parcelas.map((p) => p.valor);
    const datas = (r) => r.parcelas.map((p) => p.vencimento);

    const emTres = parcelas();
    conferir("100 em 3: centavos na ultima", [emTres.ok, valores(emTres)], [true, [33.33, 33.33, 33.34]]);
    conferir("vencimento pelo envio mais os dias", datas(emTres), ["2027-01-07", "2027-01-14", "2027-01-21"]);
    conferir(
      "linhas fora de ordem saem pela parcela",
      parcelas({ linhas: [tres[2], tres[0], tres[1]] }).parcelas.map((p) => p.parcela),
      [1, 2, 3],
    );
    conferir("linhas sem numero valem pela ordem", parcelas({ linhas: [{ dias: 1 }, { dias: 2 }] }).parcelas.map((p) => p.parcela), [1, 2]);
    // 01h30 de 11/12 no UTC ainda e dia 10 em Sao Paulo.
    conferir(
      "dia do envio e o de Sao Paulo",
      datas(parcelas({ enviadoEm: new Date("2026-12-11T01:30:00Z"), linhas: [{ parcela: 1, dias: 0 }, { parcela: 2 }] })),
      ["2026-12-10", "2026-12-10"],
    );
    conferir(
      "vencimento fixo ganha dos dias",
      datas(parcelas({ linhas: [{ parcela: 1, dias: 28, vencimento: dia("2027-03-01") }, { parcela: 2, vencimento: "2027-04-01" }] })),
      ["2027-03-01", "2027-04-01"],
    );
    conferir("antes do envio so o fixo tem data", datas(parcelas({ enviadoEm: null, linhas: [{ dias: 28 }, { vencimento: "2027-04-01" }] })), [null, "2027-04-01"]);
    conferir("sem linhas nao ha parcela nem erro", parcelas({ linhas: [] }), { ok: true, parcelas: [] });
    conferir(
      "valores do Prisma (Decimal)",
      valores(parcelas({ total: new Prisma.Decimal("1000"), entrada: new Prisma.Decimal("100"), linhas: [{ valor: new Prisma.Decimal("500") }, {}] })),
      [500, 400],
    );
    conferir("valores que fecham", valores(parcelas({ linhas: [{ valor: 60 }, { valor: 40 }] })), [60, 40]);

    const soma = (linhas, total = 1000, entrada = 0) => {
      const r = parcelasDoPedido({ total, entrada, linhas, enviadoEm });
      return [r.ok, r.erro ?? null, r.parcelas];
    };
    const naoFecha = (somadas, resto) => [false, `As parcelas somam ${somadas} e o pedido, menos a entrada, é ${resto}.`, []];
    conferir("valores que somam menos", soma([{ valor: 300 }, { valor: 300 }]), naoFecha("R$600,00", "R$1.000,00"));
    conferir("valores que somam mais", soma([{ valor: 600 }, { valor: 500 }]), naoFecha("R$1.100,00", "R$1.000,00"));
    conferir("resto negativo para a linha sem valor", soma([{ valor: 1100 }, {}]), naoFecha("R$1.100,00", "R$1.000,00"));
    conferir("resto zero para a linha sem valor", soma([{ valor: 1000 }, {}]), naoFecha("R$1.000,00", "R$1.000,00"));
    conferir("linha sem valor com menos de um centavo", soma([{}, {}, {}], 0.02), naoFecha("R$0,00", "R$0,02"));
    conferir("um centavo para cada passa", soma([{}, {}, {}], 0.03)[0], true);
    conferir("entrada maior que o total", soma([{}], 1000, 1200), [false, "A entrada passa do total do pedido.", []]);
    conferir("entrada igual ao total, sem valores", soma([{}, {}], 1000, 1000), [true, null, []]);
    conferir("entrada igual ao total, com valor digitado", soma([{ valor: 10 }, {}], 1000, 1000), naoFecha("R$10,00", "R$0,00"));

    // A tela mostra a diferenca sem refazer a conta.
    const diferenca = (linhas, total = 1000) => {
      const { soma: somadas, diferenca: falta } = parcelasDoPedido({ total, entrada: 0, linhas, enviadoEm });
      return [somadas, falta];
    };
    conferir("a recusa diz a soma e a diferença", [diferenca([{ valor: 300 }, { valor: 300.1 }]), diferenca([{ valor: 600 }, { valor: 500 }]), diferenca([{ valor: 1000 }, {}])], [[600.1, 399.9], [1100, -100], [1000, 0]]);

    conferir("linhas pelos prazos do fornecedor", linhasPelosPrazos([28, 35]), [{ parcela: 1, dias: 28 }, { parcela: 2, dias: 35 }]);
    conferir("fornecedor sem prazos", [linhasPelosPrazos([]), linhasPelosPrazos(undefined)], [[], []]);

    const pedido = (mais) => ({
      numero: 73, origem: "RISE", status: "ENVIADO", enviadoEm, formaPagamento: "BOLETO",
      itens: [{ quantidade: 10, precoUnitario: new Prisma.Decimal("100"), ipiPercentual: new Prisma.Decimal("0") }],
      icmsSt: new Prisma.Decimal("0"), descontoTipo: null, descontoValor: new Prisma.Decimal("0"),
      frete: new Prisma.Decimal("0"), imposto: new Prisma.Decimal("0"), entrada: new Prisma.Decimal("0"),
      parcelasDoPagamento: [], ...mais,
    });
    const esperadas = (mais, opcoes) =>
      contasEsperadasDoPedidoDeCompra(pedido(mais), {
        fornecedor: { moedaLista: "BRL", categoriaDeDespesaId: null },
        config: { desde: dia("2026-12-01") },
        ...opcoes,
      });
    const avisos = (r) => r.contas.map((c) => c.aviso?.tipo ?? null);
    const duasLinhas = [{ parcela: 2, dias: 60 }, { parcela: 1, dias: 30, valor: new Prisma.Decimal("500") }];

    conferir("boleto sem linhas: uma conta no dia do envio, com o aviso", esperadas(), {
      gera: true, cancelar: false, encerrar: false, erro: null,
      contas: [
        {
          parcela: 1, parcelas: 1, valor: 1000, vencimento: "2026-12-10", forma: "Boleto", descricao: "PC-0073",
          categoriaId: "mercadoria", quitar: null, aviso: { tipo: "semPrazo", texto: "Complete a forma e o vencimento." }, cartao: null,
        },
      ],
    });
    const comEntrada = esperadas({ entrada: new Prisma.Decimal("100"), parcelasDoPagamento: duasLinhas });
    conferir("entrada quitada mais as duas parcelas", comEntrada.contas, [
      {
        parcela: 0, parcelas: 2, valor: 100, vencimento: "2026-12-10", forma: "Boleto", descricao: "PC-0073 · Entrada",
        categoriaId: "mercadoria", quitar: { data: "2026-12-10" }, aviso: null, cartao: null,
      },
      {
        parcela: 1, parcelas: 2, valor: 500, vencimento: "2027-01-09", forma: "Boleto", descricao: "PC-0073",
        categoriaId: "mercadoria", quitar: null, aviso: null, cartao: null,
      },
      {
        parcela: 2, parcelas: 2, valor: 400, vencimento: "2027-02-08", forma: "Boleto", descricao: "PC-0073",
        categoriaId: "mercadoria", quitar: null, aviso: null, cartao: null,
      },
    ]);
    conferir(
      "PIX sem linhas nao leva aviso",
      esperadas({ formaPagamento: "PIX" }).contas.map((c) => [c.forma, c.aviso]),
      [["Pix", null]],
    );
    conferir("sem forma e sem linhas", [esperadas({ formaPagamento: null }).contas[0].forma, avisos(esperadas({ formaPagamento: null }))], [null, ["semPrazo"]]);
    conferir(
      "cartao avisa em todas menos na entrada",
      [
        esperadas({ formaPagamento: "CARTAO" }).contas[0].forma,
        avisos(esperadas({ formaPagamento: "CARTAO" })),
        avisos(esperadas({ formaPagamento: "CARTAO", entrada: 100, parcelasDoPagamento: duasLinhas })),
      ],
      ["Cartão", ["cartaoSemFatura"], [null, "cartaoSemFatura", "cartaoSemFatura"]],
    );
    const emDolar = { fornecedor: { moedaLista: "USD" } };
    conferir("dolar avisa, com o texto", esperadas({ formaPagamento: "PIX" }, emDolar).contas[0].aviso, {
      tipo: "dolarEstimado", texto: "Fornecedor em dólar: valor em reais estimado pelo pedido.",
    });
    conferir(
      "um aviso so: semPrazo, depois dolar, depois cartao",
      [avisos(esperadas({}, emDolar)), avisos(esperadas({ formaPagamento: "CARTAO" }, emDolar))],
      [["semPrazo"], ["dolarEstimado"]],
    );
    conferir("texto do aviso de cartao", esperadas({ formaPagamento: "CARTAO" }).contas[0].aviso.texto, "Compra no cartão: escolha o cartão no pedido.");
    conferir(
      "categoria do fornecedor vale para todas",
      esperadas({ entrada: 100, parcelasDoPagamento: duasLinhas }, { fornecedor: { categoriaDeDespesaId: "insumos" } }).contas.map((c) => c.categoriaId),
      ["insumos", "insumos", "insumos"],
    );
    conferir(
      "entrada igual ao total: so a conta da entrada",
      esperadas({ entrada: 1000, parcelasDoPagamento: duasLinhas.map(({ parcela, dias }) => ({ parcela, dias })) }).contas.map((c) => [c.parcela, c.parcelas, c.valor]),
      [[0, 1, 1000]],
    );
    conferir("entrada igual ao total e sem linhas", esperadas({ entrada: 1000 }).contas.map((c) => c.parcela), [0]);
    const comErro = esperadas({ parcelasDoPagamento: [{ parcela: 1, valor: 300 }, { parcela: 2, valor: 300 }] });
    conferir("parcelas que nao fecham: erro e nenhuma conta", comErro, {
      gera: true, cancelar: false, encerrar: false,
      erro: "As parcelas somam R$600,00 e o pedido, menos a entrada, é R$1.000,00.", contas: [],
    });
    conferir("entrada acima do total nas contas", esperadas({ entrada: 1200 }).erro, "A entrada passa do total do pedido.");

    const nada = (mais, opcoes) => {
      const r = esperadas(mais, opcoes);
      return [r.gera, r.cancelar, r.encerrar, r.erro, r.contas.length];
    };
    conferir("parcial e finalizado tambem geram", [nada({ status: "PARCIAL" }), nada({ status: "FINALIZADO" })], [[true, false, false, null, 1], [true, false, false, null, 1]]);
    conferir("rascunho", nada({ status: "RASCUNHO", enviadoEm: null }), [false, true, false, null, 0]);
    conferir("cancelado encerra", nada({ status: "CANCELADO" }), [false, true, true, null, 0]);
    conferir("pedido do AliExpress", nada({ origem: "ALIEXPRESS" }), [false, false, false, null, 0]);
    conferir(
      "sem corte",
      [nada({}, { config: { desde: null } }), nada({}, { config: null })],
      [[false, false, false, null, 0], [false, false, false, null, 0]],
    );
    conferir("enviado antes do corte", nada({ enviadoEm: new Date("2026-11-30T15:00:00Z") }), [false, false, false, null, 0]);
    // 02h de 01/12 no UTC ainda e 30/11 em Sao Paulo.
    conferir(
      "o corte vale pelo dia de Sao Paulo",
      [nada({ enviadoEm: new Date("2026-12-01T02:00:00Z") })[0], nada({ enviadoEm: new Date("2026-12-01T03:00:00Z") })[0]],
      [false, true],
    );
  }

  // -------------------------------------------------------------------------
  // Banco
  // -------------------------------------------------------------------------
  {
    const categorias = await prisma.categoriaDeDespesa.findMany({ orderBy: { ordem: "asc" } });
    const semeadas = [
      ["mercadoria", "Mercadoria para revenda"],
      ["insumos", "Insumos e embalagens"],
      ["frete", "Frete de envio"],
      ["importacao", "Importação (frete, despachante, impostos)"],
      ["impostos", "Impostos"],
      ["fixas", "Despesas fixas (aluguel, internet, luz)"],
      ["sistemas", "Sistemas e assinaturas"],
      ["servicos", "Serviços (contador, terceiros)"],
      ["taxas", "Taxas bancárias e do cartão"],
      ["retirada", "Retirada dos sócios"],
      ["outras", "Outras"],
    ];
    // So as de id fixo: o dono pode criar outras, e renomear estas (o codigo acha pela id).
    const fixas = categorias.filter((c) => semeadas.some(([id]) => id === c.id));
    conferir(
      "as 11 categorias com id fixo, nome e ordem",
      fixas.map((c) => [c.id, c.nome, c.ordem, c.ativa]),
      semeadas.map(([id, nome], i) => [id, nome, i + 1, true]),
    );

    const config = await prisma.configDeContasAPagar.findUnique({ where: { id: "pagar" } });
    conferir("config nasce sem corte e sem padroes de site", [config?.desde, config?.padraoAliExpress, config?.padraoMercadoLivre], [null, null, null]);

    const fornecedor = await prisma.fornecedor.create({ data: { nome: "ZZ Pag Banco" } });
    conferir(
      "fornecedor nasce sem forma, sem prazos e sem categoria",
      [fornecedor.formaDePagamentoPadrao, fornecedor.prazosDePagamento, fornecedor.categoriaDeDespesaId],
      [null, [], null],
    );
    const { _max } = await prisma.pedidoDeCompra.aggregate({ _max: { numero: true } });
    const pedido = await prisma.pedidoDeCompra.create({ data: { numero: (_max.numero ?? 0) + 1, fornecedorId: fornecedor.id } });
    const vencimento = new Date("2027-01-10T00:00:00Z");
    const conta = (mais) =>
      prisma.contaAPagar.create({
        data: {
          origem: "COMPRA", nomeDoCredor: "ZZ PAG Banco", fornecedorId: fornecedor.id, pedidoDeCompraId: pedido.id, parcela: 1,
          categoriaId: "mercadoria", valor: 100, vencimento, vencimentoOriginal: vencimento, ...mais,
        },
      });

    const primeira = await conta();
    conferir(
      "conta nasce aberta, em reais, sem nada pago",
      [primeira.status, primeira.moeda, Number(primeira.valorPago), primeira.parcelas, primeira.valorAConfirmar, primeira.editadaAMao, primeira.canceladaAMao],
      ["ABERTA", "BRL", 0, 1, false, false, false],
    );
    conferir("a mesma parcela do pedido nao nasce duas vezes", await codigoDoErro(conta()), "P2002");
    await prisma.contaAPagar.update({ where: { id: primeira.id }, data: { status: "CANCELADA" } });
    conferir("com a primeira cancelada, a parcela nasce de novo", await codigoDoErro(conta()), null);

    const { RECURSOS } = await import("../src/lib/acessos/recursos.js");
    conferir(
      "acessos das contas a pagar",
      RECURSOS.filter((r) => ["tela.financeiro.pagar", "acao.financeiro.pagar"].includes(r.id)).map((r) => [r.id, r.rotulo, r.tipo, r.pai]),
      [
        ["tela.financeiro.pagar", "Financeiro › Contas a pagar", "tela", "tela.financeiro"],
        ["acao.financeiro.pagar", "Registrar e desfazer pagamento de contas", "acao", "tela.financeiro.pagar"],
      ],
    );
  }

  // -------------------------------------------------------------------------
  // Sincronização com o pedido de compra
  // -------------------------------------------------------------------------
  {
    const { sincronizarContasDoPedidoDeCompra } = await import("../src/lib/financeiro/pagar/doPedidoDeCompra.js");
    const { statusPeloPago, faltaAPagar, situacaoDaContaAPagar, numeroDaContaAPagar } = await import("../src/lib/financeiro/pagar/regras.js");
    const compras = await import("../src/lib/compras/banco.js");
    const { semPrecos, semPrecosNaEntrada, semContasAPagar, erroSemValores } = await import("../src/lib/compras/projecao.js");
    const { hojeEmSaoPaulo, somarDias } = await import("../src/lib/propostas/regras.js");

    const hoje = hojeEmSaoPaulo(new Date());
    const ZEROS = { criadas: 0, atualizadas: 0, canceladas: 0, encerradas: 0, avisos: 0 };
    const data = (dia) => new Date(`${dia}T00:00:00Z`);
    const corte = (desde) => prisma.configDeContasAPagar.update({ where: { id: "pagar" }, data: { desde } });
    const antes = await prisma.configDeContasAPagar.findUnique({ where: { id: "pagar" } });
    const produto = await prisma.produto.create({ data: { sku: "ZZ-PAG-1", tituloBase: "ZZ PAG Produto" } });

    let quantos = 0;
    /** Um fornecedor por pedido: só existe um rascunho por fornecedor. O pedido nasce com 1 item de `total`. */
    const novoPedido = async ({ total = 1000, prazos = [28, 35, 42], forma = "BOLETO" } = {}) => {
      quantos += 1;
      const fornecedor = await prisma.fornecedor.create({ data: { nome: `ZZ Pag Fornecedor ${quantos}`, prazosDePagamento: prazos, formaDePagamentoPadrao: forma } });
      const { pedidoId } = await compras.criarPedido(fornecedor.id);
      const item = await prisma.itemDoPedidoDeCompra.create({ data: { pedidoId, produtoId: produto.id, quantidade: 1, precoUnitario: total } });
      return { id: pedidoId, fornecedor, item };
    };
    const enviado = async (opcoes, entrada) => {
      const pedido = await novoPedido(opcoes);
      if (entrada) await compras.salvarPedido(pedido.id, entrada);
      const r = await compras.mudarStatus(pedido.id, "ENVIADO");
      if (!r.ok) throw new Error(r.erro);
      return pedido;
    };
    const contasDe = (pedidoDeCompraId) =>
      prisma.contaAPagar.findMany({ where: { pedidoDeCompraId }, orderBy: [{ parcela: "asc" }, { numero: "asc" }], include: { pagamentos: { orderBy: { criadoEm: "asc" } } } });
    const resumo = async (id) => (await contasDe(id)).map((c) => [c.parcela, Number(c.valor), c.status]);
    const vivasDe = async (id) => (await contasDe(id)).filter((c) => c.status !== "CANCELADA");
    /** O pagamento a mao e da tarefa seguinte: aqui ele entra direto no banco. */
    const pagar = async (conta, valor) => {
      await prisma.pagamentoDeContaAPagar.create({ data: { contaId: conta.id, valor, valorEmReais: valor, data: data(hoje) } });
      const quitou = valor >= Number(conta.valor);
      await prisma.contaAPagar.update({ where: { id: conta.id }, data: { valorPago: valor, status: quitou ? "QUITADA" : "PARCIAL", quitadaEm: quitou ? new Date() : null } });
    };
    const linhas = (...valores) => valores.map((valor, i) => ({ dias: 30 * (i + 1), ...(valor === null ? {} : { valor }) }));

    try {
      // R4 e R9
      conferir(
        "conta encerrada: paga enquanto houver pagamento, senão cancelada",
        ["pedirDevolucao", "parcelaSobrou", "pedidoMudou"].map((tipo) => [40, 0].map((valorPago) => statusPeloPago({ valor: 100, valorPago, aviso: { tipo } }))),
        [["QUITADA", "CANCELADA"], ["QUITADA", "CANCELADA"], ["PARCIAL", "ABERTA"]],
      );

      await corte(data("2026-12-01"));

      // (a) e R3: os tres caminhos que criam rascunho
      const a = await novoPedido();
      const lidoA = await compras.lerPedido(a.id);
      const tresPrazos = [28, 35, 42].map((dias, i) => ({ parcela: i + 1, dias, vencimento: null, valor: null }));
      conferir("(a) pedido novo copia forma e prazos", [lidoA.formaPagamento, lidoA.parcelas, lidoA.parcelasDoPagamento], ["BOLETO", 3, tresPrazos]);
      {
        const fornecedor = await prisma.fornecedor.create({ data: { nome: "ZZ Pag Popup", prazosDePagamento: [15, 30], formaDePagamentoPadrao: "BOLETO" } });
        const vinculo = await prisma.produtoFornecedor.create({ data: { produtoId: produto.id, fornecedorId: fornecedor.id, precoFornecedor: 10 } });
        const pelo = async (r) => {
          const p = await compras.lerPedido(r.pedidoId);
          return [r.ok, p.formaPagamento, p.parcelas, p.parcelasDoPagamento.map((l) => l.dias)];
        };
        const popup = await compras.adicionarAoPedido({ produtoId: produto.id, vinculoId: vinculo.id, quantidade: 1 });
        conferir("R3: rascunho pelo popup copia forma e prazos", await pelo(popup), [true, "BOLETO", 2, [15, 30]]);
        await compras.salvarPedido(popup.pedidoId, { parcelasDoPagamento: [{ dias: 7 }] });
        conferir("R3: rascunho que já existia não é refeito", (await pelo(await compras.criarPedido(fornecedor.id)))[3], [7]);
        await compras.excluirPedido(popup.pedidoId);
        const mcp = await compras.colocarItensNoRascunho(fornecedor.id, [{ produtoId: produto.id, vinculoId: vinculo.id, quantidade: 1 }]);
        conferir("R3: rascunho pelo MCP copia forma e prazos", await pelo(mcp), [true, "BOLETO", 2, [15, 30]]);
        const simples = await novoPedido({ prazos: [], forma: null });
        const lido = await compras.lerPedido(simples.id);
        conferir("fornecedor sem forma e sem prazos: como antes", [lido.formaPagamento, lido.parcelas, lido.parcelasDoPagamento], [null, 1, []]);
      }

      // (b)
      conferir("rascunho não tem conta", await resumo(a.id), []);
      conferir("(b) marcar como enviado", await compras.mudarStatus(a.id, "ENVIADO"), { ok: true });
      const contasB = await contasDe(a.id);
      conferir("(b) 3 contas somando o total", contasB.map((c) => [c.parcela, c.parcelas, Number(c.valor), c.status]), [[1, 3, 333.33, "ABERTA"], [2, 3, 333.33, "ABERTA"], [3, 3, 333.34, "ABERTA"]]);
      conferir(
        "(b) campos da conta",
        [contasB[0].origem, contasB[0].nomeDoCredor, contasB[0].fornecedorId === a.fornecedor.id, contasB[0].forma, contasB[0].categoriaId, Number(contasB[0].valorDaOrigem), contasB[0].vencimento.toISOString().slice(0, 10), contasB[0].aviso],
        ["COMPRA", "ZZ Pag Fornecedor 1", true, "Boleto", "mercadoria", 333.33, somarDias(hoje, 28), null],
      );
      conferir("(b) a 2ª sincronização não faz nada", await sincronizarContasDoPedidoDeCompra(a.id), ZEROS);
      conferir("(b) e não sobe o atualizadoEm", (await contasDe(a.id)).map((c) => c.atualizadoEm.getTime()), contasB.map((c) => c.atualizadoEm.getTime()));
      await compras.mudarStatus(a.id, "FINALIZADO");
      await compras.reabrirPedido(a.id);
      conferir("finalizar e reabrir não mudam as contas", (await contasDe(a.id)).map((c) => c.atualizadoEm.getTime()), contasB.map((c) => c.atualizadoEm.getTime()));

      // (c)
      const c = await enviado({}, { entrada: "100" });
      const entradaC = (await contasDe(c.id))[0];
      conferir(
        "(c) entrada nasce paga, com um pagamento automático sem conta bancária",
        [entradaC.parcela, entradaC.status, Number(entradaC.valorPago), Boolean(entradaC.quitadaEm), entradaC.pagamentos.map((p) => [Number(p.valor), Number(p.valorEmReais), p.automatico, p.contaBancariaId, p.data.toISOString().slice(0, 10)])],
        [0, "QUITADA", 100, true, [[100, 100, true, null, hoje]]],
      );
      conferir("(c) o resto dividido", (await resumo(c.id)).map((l) => l[1]), [100, 300, 300, 300]);
      conferir("(c) a 2ª sincronização não faz nada", [await sincronizarContasDoPedidoDeCompra(c.id), (await contasDe(c.id))[0].pagamentos.length], [ZEROS, 1]);
      const banco = await prisma.contaBancaria.findFirst({ select: { id: true } });
      await prisma.pagamentoDeContaAPagar.updateMany({ where: { contaId: entradaC.id }, data: { contaBancariaId: banco?.id ?? null } });
      await compras.salvarPedido(c.id, { entrada: "400" });
      const entradaMudou = (await contasDe(c.id))[0];
      conferir(
        "entrada corrigida no pedido: o pagamento automático acompanha",
        [Number(entradaMudou.valor), Number(entradaMudou.valorPago), entradaMudou.status, entradaMudou.aviso, entradaMudou.pagamentos.map((p) => [Number(p.valor), Boolean(p.desfeitoEm), p.contaBancariaId === (banco?.id ?? null)])],
        [400, 400, "QUITADA", null, [[100, true, true], [400, false, true]]],
      );
      conferir("entrada corrigida: as parcelas também", (await resumo(c.id)).map((l) => l[1]), [400, 200, 200, 200]);
      await compras.salvarPedido(c.id, { entrada: "0" });
      conferir("entrada tirada: a conta dela sai", (await resumo(c.id)).map((l) => [l[0], l[2]]), [[0, "CANCELADA"], [1, "ABERTA"], [2, "ABERTA"], [3, "ABERTA"]]);

      // (d)
      const d = await enviado();
      conferir("(d) salvar com 2 parcelas", await compras.salvarPedido(d.id, { parcelasDoPagamento: linhas(null, null) }), { ok: true });
      conferir("(d) 2 abertas e a 3ª cancelada", await resumo(d.id), [[1, 500, "ABERTA"], [2, 500, "ABERTA"], [3, 333.34, "CANCELADA"]]);
      conferir("(d) o número de parcelas segue as linhas", (await compras.lerPedido(d.id)).parcelas, 2);
      {
        const [paga] = await vivasDe(d.id);
        await pagar(paga, 500);
        await compras.salvarPedido(d.id, { parcelasDoPagamento: [{ dias: 30 }] });
        const [mudou] = await vivasDe(d.id);
        conferir("paga e a parcela mudou: só o aviso", [Number(mudou.valor), mudou.status, mudou.aviso?.tipo], [500, "QUITADA", "pedidoMudou"]);
      }

      // R4: parcela paga em parte que sobra, e volta
      const sobra = await enviado({}, { parcelasDoPagamento: linhas(null, null) });
      await pagar((await vivasDe(sobra.id))[1], 50);
      await compras.salvarPedido(sobra.id, { parcelasDoPagamento: linhas(null) });
      const sobrou = (await vivasDe(sobra.id))[1];
      conferir(
        "parcela paga que sobrou é encerrada",
        [sobrou.status, sobrou.aviso?.tipo, sobrou.aviso?.texto, faltaAPagar(sobrou), Boolean(sobrou.quitadaEm)],
        ["QUITADA", "parcelaSobrou", "O pedido não tem mais esta parcela.", 0, true],
      );
      conferir("encerrada: reler não muda nada", await sincronizarContasDoPedidoDeCompra(sobra.id), ZEROS);
      await compras.salvarPedido(sobra.id, { parcelasDoPagamento: linhas(null, null) });
      const voltou = (await vivasDe(sobra.id))[1];
      conferir("R4: a parcela volta a ser esperada", [voltou.status, voltou.aviso, voltou.quitadaEm, faltaAPagar(voltou)], ["PARCIAL", null, null, 450]);

      // (e)
      const e = await enviado({}, { parcelasDoPagamento: linhas(null, null) });
      await pagar((await vivasDe(e.id))[0], 50);
      await compras.salvarPedido(e.id, { parcelasDoPagamento: linhas(600, 400) });
      const [e1, e2] = await vivasDe(e.id);
      conferir("(e) paga em parte: valor igual, com o aviso", [Number(e1.valor), e1.status, e1.aviso?.tipo, e1.aviso?.texto], [500, "PARCIAL", "pedidoMudou", "O pedido mudou: parcela de R$500,00 para R$600,00."]);
      conferir("(e) a outra acompanha", [Number(e2.valor), e2.aviso], [400, null]);
      conferir("(e) reler não repete o aviso", await sincronizarContasDoPedidoDeCompra(e.id), ZEROS);
      await compras.salvarPedido(e.id, { parcelasDoPagamento: linhas(500, 500) });
      conferir("(e) o pedido volta ao valor: o aviso sai", (await vivasDe(e.id))[0].aviso, null);

      // (f)
      const f = await enviado();
      const [f1] = await vivasDe(f.id);
      await prisma.contaAPagar.update({ where: { id: f1.id }, data: { vencimento: data("2027-06-01"), editadaAMao: true, valorDaOrigem: null } });
      await sincronizarContasDoPedidoDeCompra(f.id);
      const [editada] = await vivasDe(f.id);
      conferir("(f) vencimento editado fica, a base é refeita sem aviso", [editada.vencimento.toISOString().slice(0, 10), Number(editada.valorDaOrigem), editada.aviso], ["2027-06-01", 333.33, null]);
      conferir("(f) e a leitura seguinte não faz nada", await sincronizarContasDoPedidoDeCompra(f.id), ZEROS);
      await prisma.contaAPagar.update({ where: { id: (await vivasDe(f.id))[1].id }, data: { status: "CANCELADA", canceladaAMao: true } });
      await sincronizarContasDoPedidoDeCompra(f.id);
      conferir("cancelada à mão não renasce", (await vivasDe(f.id)).map((conta) => conta.parcela), [1, 3]);

      // (g)
      const g = await enviado();
      await pagar((await vivasDe(g.id))[0], 50);
      const pagaAntes = (await vivasDe(g.id))[0];
      conferir("(g) voltar para rascunho", await compras.mudarStatus(g.id, "RASCUNHO"), { ok: true });
      const noRascunho = await contasDe(g.id);
      conferir("(g) sem pagamento cancelada, com pagamento intacta", noRascunho.map((conta) => conta.status), ["PARCIAL", "CANCELADA", "CANCELADA"]);
      conferir("(g) intacta mesmo, sem aviso", [noRascunho[0].aviso, noRascunho[0].atualizadoEm.getTime()], [null, pagaAntes.atualizadoEm.getTime()]);
      await compras.mudarStatus(g.id, "ENVIADO");
      conferir("(g) novo envio recria só as que faltam", (await vivasDe(g.id)).map((conta) => [conta.parcela, conta.status, conta.id === pagaAntes.id]), [[1, "PARCIAL", true], [2, "ABERTA", false], [3, "ABERTA", false]]);

      // (h)
      const h = await enviado();
      await pagar((await vivasDe(h.id))[0], 50);
      await compras.mudarStatus(h.id, "CANCELADO");
      const canceladas = await contasDe(h.id);
      conferir(
        "(h) pedido cancelado com pagamento",
        [canceladas.map((conta) => conta.status), canceladas[0].aviso?.tipo, canceladas[0].aviso?.texto, faltaAPagar(canceladas[0])],
        [["QUITADA", "CANCELADA", "CANCELADA"], "pedirDevolucao", "Pedido cancelado: pedir devolução ao fornecedor.", 0],
      );
      conferir("cancelado não salva nem o pagamento", await compras.salvarPedido(h.id, { formaPagamento: "PIX" }), { ok: false, erro: "Pedido fechado: não muda mais." });

      // Rascunho com pagamento que e excluido: sem pedido, ninguem mais acertaria a conta.
      const x = await enviado();
      const [pagaX] = await vivasDe(x.id);
      await pagar(pagaX, 50);
      await compras.mudarStatus(x.id, "RASCUNHO");
      conferir("excluir o rascunho", (await compras.excluirPedido(x.id)).ok, true);
      const orfa = await prisma.contaAPagar.findUnique({ where: { id: pagaX.id } });
      conferir("a conta paga do pedido excluído não cobra o resto", [orfa.pedidoDeCompraId, orfa.status, orfa.aviso?.tipo], [null, "QUITADA", "pedirDevolucao"]);

      // (i)
      const i = await enviado();
      await compras.mudarStatus(i.id, "FINALIZADO");
      const SO_O_PAGAMENTO = { ok: false, erro: "Pedido finalizado: só o pagamento pode mudar." };
      conferir("(i) finalizado: o pagamento passa", await compras.salvarPedido(i.id, { formaPagamento: "PIX", entrada: "100", parcelasDoPagamento: linhas(null, null) }), { ok: true });
      conferir("(i) e as contas acompanham", (await vivasDe(i.id)).map((conta) => [conta.parcela, Number(conta.valor), conta.forma]), [[0, 100, "Pix"], [1, 450, "Pix"], [2, 450, "Pix"]]);
      conferir("(i) com observações junto recusa", await compras.salvarPedido(i.id, { parcelasDoPagamento: linhas(null), observacoes: "x" }), SO_O_PAGAMENTO);
      conferir("(i) e nada mudou", (await compras.lerPedido(i.id)).parcelas, 2);

      // (j)
      await corte(null);
      const j = await novoPedido();
      conferir("(j) sem o corte: envia e não cria conta", [await compras.mudarStatus(j.id, "ENVIADO"), await resumo(j.id)], [{ ok: true }, []]);
      await corte(data("2026-12-01"));

      // (k), R11 e a entrada das linhas
      const k = await enviado();
      const frase = "As parcelas somam R$600,00 e o pedido, menos a entrada, é R$1.000,00.";
      conferir("(k) parcelas que não fecham", await compras.salvarPedido(k.id, { rastreio: "ZZ1", parcelasDoPagamento: linhas(300, 300) }), { ok: false, erro: frase });
      const lidoK = await compras.lerPedido(k.id);
      conferir("(k) nada é gravado", [lidoK.rastreio, lidoK.parcelasDoPagamento, lidoK.contas.length], [null, tresPrazos, 3]);
      conferir("entrada maior que o total depois de enviado", await compras.salvarPedido(k.id, { entrada: "1200" }), { ok: false, erro: "A entrada passa do total do pedido." });
      const errosDe = async (parcelasDoPagamento) => (await compras.salvarPedido(k.id, { parcelasDoPagamento })).erros;
      conferir(
        "R11: valor de parcela zero ou negativo",
        [await errosDe([{ valor: "0" }]), await errosDe([{ dias: 1 }, { valor: -5 }])],
        [{ "parcelasDoPagamento.0.valor": "O valor da parcela é de no mínimo R$0,01." }, { "parcelasDoPagamento.1.valor": "O valor da parcela é de no mínimo R$0,01." }],
      );
      conferir(
        "prazo, data e quantidade de linhas",
        [await errosDe([{ dias: "1,5" }]), await errosDe([{ vencimento: "2027-02-30" }]), await errosDe(Array(25).fill({ dias: 1 }))],
        [{ "parcelasDoPagamento.0.dias": "Prazo em dias inteiros." }, { "parcelasDoPagamento.0.vencimento": "Informe uma data válida." }, { parcelasDoPagamento: "Até 24 parcelas." }],
      );
      conferir("linhas em texto, como a tela manda", await compras.salvarPedido(k.id, { parcelasDoPagamento: [{ dias: "10", vencimento: "", valor: "250,50" }, { dias: "", vencimento: "2027-03-01", valor: "" }] }), { ok: true });

      // (l)
      const lidoL = await compras.lerPedido(k.id);
      conferir("(l) lerPedido traz as linhas", lidoL.parcelasDoPagamento, [{ parcela: 1, dias: 10, vencimento: null, valor: 250.5 }, { parcela: 2, dias: null, vencimento: "2027-03-01", valor: null }]);
      conferir("(l) e as contas na ordem, com os campos da tela", lidoL.contas.map(({ id, numero, ...resto }) => [typeof id, typeof numero, resto]), [
        ["string", "number", { parcela: 1, valor: 250.5, valorPago: 0, vencimento: somarDias(hoje, 10), status: "ABERTA", aviso: null, situacao: { chave: "A_VENCER", texto: "A vencer", tom: "cinza", dias: -10 } }],
        ["string", "number", { parcela: 2, valor: 749.5, valorPago: 0, vencimento: "2027-03-01", status: "ABERTA", aviso: null, situacao: situacaoDaContaAPagar({ status: "ABERTA", vencimento: "2027-03-01" }, hoje) }],
      ]);
      conferir("(l) sem erro nas parcelas", lidoL.erroDasParcelas, null);

      // Quem nao ve custo ou nao ve o financeiro
      conferir("sem custo: linhas sem valor e nenhuma conta", [semPrecos(lidoL).parcelasDoPagamento.map((l) => l.valor), semPrecos(lidoL).contas], [[null, null], []]);
      conferir("sem custo: o Salvar não mexe nas linhas", "parcelasDoPagamento" in semPrecosNaEntrada({ parcelasDoPagamento: [{ dias: 1 }] }), false);
      conferir("sem custo: a recusa não conta o total", erroSemValores(frase), "As parcelas somam [restrito] e o pedido, menos a entrada, é [restrito].");
      conferir("sem o financeiro: o pedido vai sem as contas", ["contas" in semContasAPagar(lidoL), semContasAPagar(null)], [false, null]);

      // Quem so manda a quantidade de parcelas (o MCP), nunca as linhas
      const { formularioDoPedido, entradaDoFormulario, pagamentoDoFormulario, comLinhas, trocarPrazoOuData, previaDoPagamento, porQueNaoSalva } = await import("../src/components/compras/formato.js");
      const formularioDe = async (id) => formularioDoPedido(await compras.lerPedido(id));
      const daTela = async (id, mais) => {
        const { parcelasDoPagamento, ...semLinhas } = entradaDoFormulario(await formularioDe(id));
        void parcelasDoPagamento;
        return compras.salvarPedido(id, { ...semLinhas, ...mais });
      };
      const t = await enviado();
      const contasT = (await contasDe(t.id)).map((conta) => conta.atualizadoEm.getTime());
      conferir("só a quantidade: salvar o rastreio", await daTela(t.id, { rastreio: "ZZ2" }), { ok: true });
      conferir("só a quantidade: linhas e contas ficam iguais", [(await compras.lerPedido(t.id)).parcelasDoPagamento, (await contasDe(t.id)).map((conta) => conta.atualizadoEm.getTime())], [tresPrazos, contasT]);
      await daTela(t.id, { parcelas: "2" });
      let lidoT = await compras.lerPedido(t.id);
      conferir("só a quantidade: outra quantidade solta os prazos e pede o vencimento", [lidoT.parcelas, lidoT.parcelasDoPagamento, lidoT.contas.map((conta) => [conta.valor, conta.aviso?.tipo])], [2, [], [[1000, "semPrazo"]]]);
      const u = await enviado();
      await daTela(u.id, { formaPagamento: "PIX" });
      lidoT = await compras.lerPedido(u.id);
      conferir("só a quantidade: trocar para Pix fica à vista", [lidoT.parcelas, lidoT.parcelasDoPagamento, lidoT.contas.map((conta) => [conta.valor, conta.vencimento, conta.aviso])], [1, [], [[1000, hoje, null]]]);

      // R30: quem nao ve custo salva pelo caminho da acao, com a tela que ficou aberta desde antes
      {
        const comoAAcao = (id, entrada, veCusto) => compras.salvarPedido(id, veCusto ? entrada : semPrecosNaEntrada(entrada), { veCusto });
        const telaDe = async (id, mais, veCusto = false) => {
          const lido = await compras.lerPedido(id);
          return { ...entradaDoFormulario(formularioDoPedido(veCusto ? lido : semPrecos(lido))), ...mais };
        };
        const estado = async (id) => {
          const lido = await compras.lerPedido(id);
          return [lido.rastreio, lido.formaPagamento, lido.parcelas, lido.parcelasDoPagamento.map((l) => l.dias), (await contasDe(id)).map((c) => [c.parcela, Number(c.valor), c.status, c.atualizadoEm.getTime()])];
        };
        const velha = await enviado();
        const abertaAntes = await telaDe(velha.id, { rastreio: "ZZ30" });
        await compras.salvarPedido(velha.id, { parcelasDoPagamento: linhas(null, null) });
        const [, ...daDona] = await estado(velha.id);
        conferir("R30: a tela velha manda outra quantidade", [abertaAntes.parcelas, daDona[1]], ["3", 2]);
        conferir("R30: sem custo, o rastreio salva e as parcelas e contas ficam", [await comoAAcao(velha.id, abertaAntes, false), await estado(velha.id)], [{ ok: true }, ["ZZ30", ...daDona]]);
        const boletoEmCartao = await telaDe(velha.id, { formaPagamento: "CARTAO", parcelas: "5" });
        conferir("R30: sem custo, outra forma passa e as parcelas ficam", [await comoAAcao(velha.id, boletoEmCartao, false), (await estado(velha.id)).slice(1, 4)], [{ ok: true }, ["CARTAO", 2, [30, 60]]]);

        const antesDoPix = await estado(velha.id);
        const semPix = "Só quem vê o preço de compra pode mudar para Pix um pedido com parcelas. Recarregue o pedido para ver a forma atual.";
        conferir("R30: sem custo, trocar para Pix recusa e nada se grava", [await comoAAcao(velha.id, await telaDe(velha.id, { formaPagamento: "PIX", rastreio: "ZZ31" }), false), await estado(velha.id)], [{ ok: false, erro: semPix }, antesDoPix]);

        const jaPix = await enviado();
        await compras.salvarPedido(jaPix.id, { formaPagamento: "PIX", parcelasDoPagamento: linhas(null, null) });
        conferir("R30: o pedido que já é Pix com parcelas salva", [await comoAAcao(jaPix.id, await telaDe(jaPix.id, { rastreio: "ZZ32" }), false), (await estado(jaPix.id)).slice(0, 4)], [{ ok: true }, ["ZZ32", "PIX", 2, [30, 60]]]);

        const semLinhas = await enviado({ prazos: [] });
        conferir("R30: sem linhas, a quantidade digitada vale", [await comoAAcao(semLinhas.id, await telaDe(semLinhas.id, { parcelas: "4" }), false), (await estado(semLinhas.id)).slice(1, 4)], [{ ok: true }, ["BOLETO", 4, []]]);
        conferir("R30: sem linhas, o Pix passa", [await comoAAcao(semLinhas.id, await telaDe(semLinhas.id, { formaPagamento: "PIX" }), false), (await estado(semLinhas.id)).slice(1, 4)], [{ ok: true }, ["PIX", 1, []]]);

        const doDono = await enviado();
        conferir("R30: com custo, as linhas mudam como antes", [await comoAAcao(doDono.id, await telaDe(doDono.id, { parcelasDoPagamento: linhas(600, 400) }, true), true), (await estado(doDono.id)).slice(1, 4)], [{ ok: true }, ["BOLETO", 2, [30, 60]]]);
        conferir("R30: com custo, o Pix sem as linhas ainda as solta", [await comoAAcao(doDono.id, { formaPagamento: "PIX" }, true), (await estado(doDono.id)).slice(1, 4)], [{ ok: true }, ["PIX", 1, []]]);
      }

      // A tela, com as linhas
      {
        const v = await enviado();
        const formulario = await formularioDe(v.id);
        const linhasV = formulario.parcelasDoPagamento;
        conferir("formulário: uma linha por prazo", linhasV, [28, 35, 42].map((dias) => ({ porData: false, dias: String(dias), vencimento: "", valor: "", cartaoId: "" })));
        const mudado = comLinhas(formulario, [{ ...linhasV[0], valor: "1.000,50" }]);
        conferir("formulário: a quantidade segue as linhas", [mudado.parcelas, comLinhas(formulario, []).parcelas, entradaDoFormulario(mudado).parcelasDoPagamento], ["1", "1", [{ dias: "28", vencimento: "", valor: "1.000,50", cartaoId: null }]]);
        conferir("formulário: sem mudança as linhas voltam iguais", [await compras.salvarPedido(v.id, entradaDoFormulario(formulario)), (await compras.lerPedido(v.id)).parcelasDoPagamento], [{ ok: true }, tresPrazos]);

        const comData = trocarPrazoOuData(linhasV[0], "2026-12-10");
        conferir("dias viram data pelo envio, e voltam", [comData, trocarPrazoOuData(comData, "2026-12-10")], [{ porData: true, dias: "", vencimento: "2027-01-07", valor: "", cartaoId: "" }, linhasV[0]]);
        conferir("data antes do envio vira 0 dias", trocarPrazoOuData({ ...comData, vencimento: "2026-12-01" }, "2026-12-10").dias, "0");
        conferir("data em branco vira prazo em branco", trocarPrazoOuData({ ...comData, vencimento: "" }, "2026-12-10").dias, "");

        const previa = (f) => previaDoPagamento(f, v.enviadoEm);
        conferir("prévia: a mesma conta do servidor", previa(formulario).parcelas.map((p) => p.valor), [333.33, 333.33, 333.34]);
        conferir("prévia: o preço digitado muda na hora", previa({ ...formulario, itens: [{ ...formulario.itens[0], precoUnitario: "1200" }] }).parcelas.map((p) => p.valor), [400, 400, 400]);

        const valores = (...lista) => comLinhas(formulario, lista.map((valor, i) => ({ ...linhasV[i], valor })));
        const naoDa = "As parcelas somam R$900,00 e o pedido, menos a entrada, é R$1.000,00.";
        const motivo = (f, base = formulario, rascunho = false) => porQueNaoSalva(f, base, { rascunho });
        conferir("Salvar: linhas que fecham", motivo(valores("600", "400")), null);
        conferir("Salvar: linhas que não fecham", motivo(valores("500", "400")), naoDa);
        conferir("Salvar: a diferença que já estava no pedido não barra o rastreio", motivo({ ...valores("500", "400"), rastreio: "X" }, valores("500", "400")), null);
        const fechadas = valores("600", "400");
        conferir("Salvar: no rascunho, o frete que tira a soma do lugar barra", motivo({ ...fechadas, frete: "10" }, fechadas, true), "As parcelas somam R$1.000,00 e o pedido, menos a entrada, é R$1.010,00.");
        const semPreco = { ...formulario, itens: [{ ...formulario.itens[0], precoUnitario: "" }] };
        conferir("Salvar: a entrada antes dos preços passa no rascunho e não no enviado", [motivo({ ...semPreco, entrada: "100" }, semPreco, true), motivo({ ...semPreco, entrada: "100" }, semPreco)], [null, "A entrada passa do total do pedido."]);
        const comLinhasNovas = { ...comLinhas(semPreco, [linhasV[0], { ...linhasV[1], valor: "50" }]), entrada: "100" };
        conferir("Salvar: sem preços, a entrada com linhas novas passa no rascunho e não no enviado", [motivo(comLinhasNovas, semPreco, true), motivo(comLinhasNovas, semPreco)], [null, "A entrada passa do total do pedido."]);
        conferir("Salvar: data em branco", motivo(comLinhas(formulario, [linhasV[0], { ...linhasV[1], porData: true, dias: "" }])), "Informe a data da parcela 2.");
        const valorRuim = (n) => `Confira o valor da parcela ${n}: no mínimo R$0,01, com até 2 casas.`;
        for (const ruim of ["0", "0,00", "1,2,3", ",", "0,005", "10,123"]) {
          const recusado = valores("", ruim);
          conferir(`Salvar: valor "${ruim}" barra, e o servidor também recusa`, [motivo(recusado), Object.keys((await compras.salvarPedido(v.id, pagamentoDoFormulario(recusado))).erros ?? {})], [valorRuim(2), ["parcelasDoPagamento.1.valor"]]);
        }
        conferir("Salvar: valor vazio divide igual e R$0,01 passa", [motivo(valores("", " ")), motivo(valores("0,01", ""))], [null, null]);

        const antigo = { ...formulario, parcelas: "3", parcelasDoPagamento: [] };
        const comUma = comLinhas(antigo, [linhasV[0]], antigo);
        conferir("formulário: pôr e tirar uma linha devolve a quantidade que havia", [comUma.parcelas, comLinhas(comUma, [], antigo)], ["1", antigo]);
        conferir("formulário: tirar as linhas gravadas deixa 1 parcela", comLinhas(formulario, [], formulario).parcelas, "1");

        await compras.mudarStatus(v.id, "FINALIZADO");
        const soPagamento = pagamentoDoFormulario(comLinhas(await formularioDe(v.id), [comData, linhasV[1]]));
        conferir("finalizado: a tela só manda o pagamento", Object.keys(soPagamento).sort(), ["entrada", "formaPagamento", "parcelas", "parcelasDoPagamento"]);
        conferir("finalizado: e o Salvar aceita", [await compras.salvarPedido(v.id, soPagamento), (await compras.lerPedido(v.id)).parcelasDoPagamento.map((l) => [l.dias, l.vencimento])], [{ ok: true }, [[null, "2027-01-07"], [35, null]]]);
        conferir("pedido de site: as linhas não vão", "parcelasDoPagamento" in entradaDoFormulario({ ...formulario, doSite: true }), false);
      }

      // R12a
      const naoFecha = await novoPedido();
      await compras.salvarPedido(naoFecha.id, { parcelasDoPagamento: linhas(600, 400) });
      const item = { id: naoFecha.item.id, quantidade: 1, precoUnitario: 1100 };
      conferir("R12b: mudar o item segue, mesmo sem fechar", await compras.salvarPedido(naoFecha.id, { itens: [item], parcelasDoPagamento: linhas(600, 400) }), { ok: true });
      const fraseA = "As parcelas somam R$1.000,00 e o pedido, menos a entrada, é R$1.100,00.";
      conferir("R12b: lerPedido conta o erro", (await compras.lerPedido(naoFecha.id)).erroDasParcelas, fraseA);
      conferir("R12a: enviar sem fechar recusa", await compras.mudarStatus(naoFecha.id, "ENVIADO"), { ok: false, erro: fraseA });
      conferir("R12a: e o pedido continua rascunho", [(await compras.lerPedido(naoFecha.id)).status, await resumo(naoFecha.id)], ["RASCUNHO", []]);

      // Rascunho ainda sem precos: a entrada (e as linhas) entram antes; quem confere e o envio.
      const semPrecoAinda = await novoPedido();
      await prisma.itemDoPedidoDeCompra.update({ where: { id: semPrecoAinda.item.id }, data: { precoUnitario: null } });
      const antesDosPrecos = { entrada: "100", parcelasDoPagamento: linhas(null, null) };
      conferir("rascunho sem preços: a entrada com as linhas é salva", [await compras.salvarPedido(semPrecoAinda.id, antesDosPrecos), (await compras.lerPedido(semPrecoAinda.id)).parcelasDoPagamento.length], [{ ok: true }, 2]);
      const itemDe = (precoUnitario) => [{ id: semPrecoAinda.item.id, quantidade: 1, precoUnitario }];
      await compras.salvarPedido(semPrecoAinda.id, { itens: itemDe(0) });
      const passa = { ok: false, erro: "A entrada passa do total do pedido." };
      conferir("rascunho de total zero: o envio continua recusando", await compras.mudarStatus(semPrecoAinda.id, "ENVIADO"), passa);
      conferir("rascunho com total: a entrada maior que ele recusa", await compras.salvarPedido(semPrecoAinda.id, { itens: itemDe(50), parcelasDoPagamento: linhas(null, null, null) }), passa);

      // R12b com o pedido ja enviado: o total muda por fora do Salvar
      const b12 = await enviado({}, { parcelasDoPagamento: linhas(600, 400) });
      await prisma.itemDoPedidoDeCompra.update({ where: { id: b12.item.id }, data: { precoUnitario: 1100 } });
      conferir("R12b: a sincronização devolve o erro e não mexe em conta", [await sincronizarContasDoPedidoDeCompra(b12.id), await resumo(b12.id)], [{ ...ZEROS, erro: fraseA }, [[1, 600, "ABERTA"], [2, 400, "ABERTA"]]]);
      conferir("R12b: e o resto do pedido ainda salva", await compras.salvarPedido(b12.id, { rastreio: "ZZ3", parcelasDoPagamento: linhas(600, 400) }), { ok: true });

      // R13
      const r13 = await enviado({ forma: null });
      conferir("R13: linhas sem forma avisam", (await vivasDe(r13.id)).map((conta) => [conta.parcela, conta.aviso?.tipo, conta.aviso?.texto]), [1, 2, 3].map((n) => [n, "semPrazo", "Complete a forma de pagamento."]));
      await compras.salvarPedido(r13.id, { formaPagamento: "BOLETO" });
      conferir("R13: com a forma o aviso sai", (await vivasDe(r13.id)).map((conta) => [conta.forma, conta.aviso]), [1, 2, 3].map(() => ["Boleto", null]));

      // R14
      const r14 = await enviado();
      const manual = (pedidoDeCompraId) =>
        prisma.contaAPagar.create({ data: { origem: "MANUAL", nomeDoCredor: "ZZ PAG Frete", pedidoDeCompraId, parcela: 1, categoriaId: "frete", valor: 70, vencimento: data(hoje), vencimentoOriginal: data(hoje) } });
      const doFrete = await manual(r14.id);
      await compras.mudarStatus(r14.id, "CANCELADO");
      const site = await novoPedido();
      await prisma.pedidoDeCompra.update({ where: { id: site.id }, data: { origem: "ALIEXPRESS", status: "CANCELADO" } });
      const doSite = await manual(site.id);
      conferir("R14: pedido de site cancelado", await sincronizarContasDoPedidoDeCompra(site.id), ZEROS);
      conferir(
        "R14: a conta digitada fica como está",
        (await prisma.contaAPagar.findMany({ where: { id: { in: [doFrete.id, doSite.id] } } })).map((conta) => [conta.status, Number(conta.valor), conta.aviso]),
        [["ABERTA", 70, null], ["ABERTA", 70, null]],
      );
      const doAli = await novoPedido();
      await prisma.pedidoDeCompra.update({ where: { id: doAli.id }, data: { origem: "ALIEXPRESS" } });
      conferir("pedido de site enviado não cria conta de fornecedor", [await compras.mudarStatus(doAli.id, "ENVIADO"), await resumo(doAli.id)], [{ ok: true }, []]);

      // Ao mesmo tempo
      const junto = await novoPedido();
      const envios = await Promise.all([compras.mudarStatus(junto.id, "ENVIADO"), compras.mudarStatus(junto.id, "ENVIADO")]);
      conferir("dois envios ao mesmo tempo: um só vale", envios.filter((r) => r.ok).length, 1);
      const salvos = await Promise.all([
        compras.salvarPedido(junto.id, { entrada: "100", parcelasDoPagamento: linhas(null, null, null, null) }),
        compras.salvarPedido(junto.id, { entrada: "100", parcelasDoPagamento: linhas(null, null, null, null) }),
        sincronizarContasDoPedidoDeCompra(junto.id),
      ]);
      conferir("dois Salvar ao mesmo tempo passam", salvos.slice(0, 2), [{ ok: true }, { ok: true }]);
      const doJunto = await contasDe(junto.id);
      conferir("e não duplicam conta nem pagamento", [doJunto.map((conta) => [conta.parcela, Number(conta.valor)]), doJunto[0].pagamentos.length], [[[0, 100], [1, 225], [2, 225], [3, 225], [4, 225]], 1]);

      // R18: o corte so decide se as contas NASCEM
      {
        const { editarContaAPagar } = await import("../src/lib/financeiro/pagar/banco.js");
        const { pagarConta, desfazerPagamento } = await import("../src/lib/financeiro/pagar/pagamento.js");
        const quatro = [[1, 250], [2, 250], [3, 250], [4, 250]];
        for (const [quando, desde] of [["vazio", null], ["adiante do envio", data(somarDias(hoje, 5))]]) {
          const r18 = await enviado();
          await corte(desde);
          await compras.salvarPedido(r18.id, { parcelasDoPagamento: linhas(null, null, null, null) });
          conferir(`R18: com o corte ${quando}, o pedido que já tem conta segue acompanhado`, (await vivasDe(r18.id)).map((c) => [c.parcela, Number(c.valor)]), quatro);
          await compras.mudarStatus(r18.id, "RASCUNHO");
          await compras.mudarStatus(r18.id, "ENVIADO");
          conferir(`R18: com o corte ${quando}, sem conta viva nenhuma nasce`, await vivasDe(r18.id), []);
          await corte(data("2026-12-01"));
        }

        // R19: editar refaz a base na hora
        const r19 = await enviado({}, { parcelasDoPagamento: linhas(null, null) });
        const [r19a] = await vivasDe(r19.id);
        const novoDia = somarDias(hoje, 90);
        const editou = await editarContaAPagar(r19a.id, { vencimento: novoDia }, "zz");
        conferir("editar vencimento de conta de pedido", [editou.ok, editou.conta?.vencimento, editou.conta?.editadaAMao, editou.conta?.aviso], [true, novoDia, true, null]);
        conferir("R19: a base é refeita na mesma transação", Number((await vivasDe(r19.id))[0].valorDaOrigem), 500);
        await compras.salvarPedido(r19.id, { parcelasDoPagamento: linhas(600, 400) });
        const [r19b] = await vivasDe(r19.id);
        conferir("R19: a mudança seguinte do pedido avisa", [Number(r19b.valor), r19b.aviso?.tipo, r19b.aviso?.texto], [500, "pedidoMudou", "O pedido mudou: parcela de R$500,00 para R$600,00."]);
        const aceitou = await editarContaAPagar(r19a.id, { valor: 600 }, "zz");
        conferir("R19: editar resolve o aviso", [aceitou.conta?.valor, aceitou.conta?.aviso], [600, null]);

        // O que a sincronizacao faz com a categoria e a forma
        const r19c = (await vivasDe(r19.id))[1];
        conferir("conta de pedido: a forma vem dele", await editarContaAPagar(r19c.id, { forma: "Pix" }, "zz"), { ok: false, erro: "A forma de pagamento desta conta vem do pedido de compra." });
        const outraCategoria = await editarContaAPagar(r19c.id, { categoriaId: "insumos", forma: "Boleto", documento: "ZZ 1" }, "zz");
        conferir("conta de pedido: mudar só a categoria não a solta do pedido", [outraCategoria.conta?.categoriaId, outraCategoria.conta?.editadaAMao], ["insumos", false]);
        await compras.salvarPedido(r19.id, { parcelasDoPagamento: linhas(700, 300) });
        const r19d = (await vivasDe(r19.id))[1];
        conferir("e a categoria escolhida fica quando o pedido muda", [r19d.categoriaId, Number(r19d.valor)], ["insumos", 300]);

        // R22: so o valor novo responde ao "o pedido mudou"
        const AVISO_600 = ["pedidoMudou", "O pedido mudou: parcela de R$500,00 para R$600,00."];
        const avisoDe = (conta) => [conta?.aviso?.tipo, conta?.aviso?.texto];
        for (const [qual, preparar] of [
          ["paga em parte", (conta) => pagarConta(conta.id, { valor: 200, data: hoje }, "zz")],
          ["editada e sem pagamento", (conta) => editarContaAPagar(conta.id, { vencimento: somarDias(hoje, 40) }, "zz")],
        ]) {
          const r22 = await enviado({}, { parcelasDoPagamento: linhas(null, null) });
          const [r22a] = await vivasDe(r22.id);
          await preparar(r22a);
          await compras.salvarPedido(r22.id, { parcelasDoPagamento: linhas(600, 400) });
          const adiada = await editarContaAPagar(r22a.id, { vencimento: somarDias(hoje, 50) }, "zz");
          conferir(`R22: ${qual}, mudar só o vencimento não apaga o aviso`, [adiada.conta?.vencimento, adiada.conta?.editadaAMao, avisoDe(adiada.conta)], [somarDias(hoje, 50), true, AVISO_600]);
          await sincronizarContasDoPedidoDeCompra(r22.id);
          conferir(`R22: ${qual}, e a leitura seguinte também não`, avisoDe((await vivasDe(r22.id))[0]), AVISO_600);
        }
        const naoFechou = await enviado({}, { parcelasDoPagamento: linhas(600, 400) });
        const [naoFechou1] = await vivasDe(naoFechou.id);
        await prisma.itemDoPedidoDeCompra.update({ where: { id: naoFechou.item.id }, data: { precoUnitario: 1100 } });
        conferir("R22: editar o valor com as parcelas sem fechar", [(await editarContaAPagar(naoFechou1.id, { valor: 650 }, "zz")).ok, Number((await vivasDe(naoFechou.id))[0].valorDaOrigem)], [true, 600]);
        await compras.salvarPedido(naoFechou.id, { parcelasDoPagamento: linhas(700, 400) });
        const [fechou1] = await vivasDe(naoFechou.id);
        conferir("R22: o pedido acertado com outro valor avisa", [Number(fechou1.valor), avisoDe(fechou1)], [650, ["pedidoMudou", "O pedido mudou: parcela de R$600,00 para R$700,00."]]);
        // De volta ao rascunho a sincronizacao tambem nao olha a conta paga.
        const rascunho = await enviado({}, { parcelasDoPagamento: linhas(null, null) });
        const [rascunho1] = await vivasDe(rascunho.id);
        await pagarConta(rascunho1.id, { valor: 200, data: hoje }, "zz");
        await compras.mudarStatus(rascunho.id, "RASCUNHO");
        await editarContaAPagar(rascunho1.id, { valor: 450 }, "zz");
        await compras.salvarPedido(rascunho.id, { parcelasDoPagamento: linhas(600, 400) });
        await compras.mudarStatus(rascunho.id, "ENVIADO");
        conferir("R22: valor editado com o pedido em rascunho, o novo envio avisa", avisoDe((await vivasDe(rascunho.id))[0]), AVISO_600);

        // R20: desfazer devolve a conta ao pedido
        const r20 = await enviado({}, { parcelasDoPagamento: linhas(null, null) });
        const [r20a] = await vivasDe(r20.id);
        const pago = await pagarConta(r20a.id, { valor: 200, data: hoje }, "zz");
        await compras.salvarPedido(r20.id, { parcelasDoPagamento: linhas(600, 400) });
        conferir("R20: paga em parte, só o aviso", [Number((await vivasDe(r20.id))[0].valor), (await vivasDe(r20.id))[0].aviso?.tipo], [500, "pedidoMudou"]);
        const desfeito = await desfazerPagamento(pago.pagamento.id, "zz");
        conferir("R20: desfeito, o valor novo entra e o aviso sai", [desfeito.ok, desfeito.conta?.valor, desfeito.conta?.valorPago, desfeito.conta?.status, desfeito.conta?.aviso], [true, 600, 0, "ABERTA", null]);

        // R28: a pergunta do Desfazer diz o que vai acontecer. A previa da leitura contra o que o Desfazer faz de fato.
        {
          const { lerContaAPagar } = await import("../src/lib/financeiro/pagar/banco.js");
          const { efeitoDoDesfazer } = await import("../src/components/financeiro/pagar/contasDaTela.js");
          const casos = [
            ["pedido igual", () => {}, ["ABERTA", 500, null], () => "A conta volta a dever R$500,00."],
            ["pedido em rascunho", (pedido) => compras.mudarStatus(pedido.id, "RASCUNHO"), ["CANCELADA", 500, "RASCUNHO"], (pc) => `A conta será cancelada, porque o pedido ${pc} está em Rascunho.`],
            ["pedido cancelado", (pedido) => compras.mudarStatus(pedido.id, "CANCELADO"), ["CANCELADA", 500, "CANCELADO"], (pc) => `A conta será cancelada, porque o pedido ${pc} foi cancelado.`],
            ["parcela que saiu do pedido", (pedido) => compras.salvarPedido(pedido.id, { parcelasDoPagamento: linhas(null) }), ["CANCELADA", 500, "SEM_PARCELA"], (pc) => `A conta será cancelada, porque o pedido ${pc} não tem mais esta parcela.`],
            ["valor novo no pedido", (pedido) => compras.salvarPedido(pedido.id, { parcelasDoPagamento: linhas(400, 600) }), ["ABERTA", 600, null], (pc) => `A conta volta a dever R$600,00, o valor de agora no pedido ${pc}.`],
            ["valor novo no pedido, conta editada a mão", async (pedido, conta) => {
              await editarContaAPagar(conta.id, { vencimento: somarDias(hoje, 70) }, "zz");
              await compras.salvarPedido(pedido.id, { parcelasDoPagamento: linhas(400, 600) });
            }, ["ABERTA", 500, null], () => "A conta volta a dever R$500,00."],
            ["parcelas que não fecham", (pedido) => prisma.itemDoPedidoDeCompra.update({ where: { id: pedido.item.id }, data: { precoUnitario: 1100 } }).then(() => prisma.parcelaDoPedidoDeCompra.updateMany({ where: { pedidoId: pedido.id }, data: { valor: 500 } })), ["ABERTA", 500, null], () => "A conta volta a dever R$500,00."],
          ];
          for (const [nome, mexer, [status, valor, motivo], frase] of casos) {
            const pedido = await enviado({}, { parcelasDoPagamento: linhas(null, null) });
            const conta = (await vivasDe(pedido.id))[1];
            const { pagamento } = await pagarConta(conta.id, { valor: 200, data: hoje }, "zz");
            await mexer(pedido, conta);
            const lida = await lerContaAPagar(conta.id);
            conferir(`R28: ${nome}, a prévia`, lida.seDesfizer, { status, valor, motivo });
            conferir(`R28: ${nome}, a pergunta`, efeitoDoDesfazer(lida, 200), frase(`PC-${String(lida.pedido.numero).padStart(4, "0")}`));
            const { conta: depois } = await desfazerPagamento(pagamento.id, "zz");
            conferir(`R28: ${nome}, o que aconteceu`, [depois?.status, depois?.valor], [status, valor]);
          }

          const doisPagamentos = await enviado({}, { parcelasDoPagamento: linhas(null, null) });
          const [comDois] = await vivasDe(doisPagamentos.id);
          const um = await pagarConta(comDois.id, { valor: 200, data: hoje }, "zz");
          await pagarConta(comDois.id, { valor: 50, data: hoje }, "zz");
          await compras.mudarStatus(doisPagamentos.id, "RASCUNHO");
          const lidaComDois = await lerContaAPagar(comDois.id);
          conferir("R28: com outro pagamento vivo, a pergunta de sempre", [lidaComDois.seDesfizer, efeitoDoDesfazer(lidaComDois, 200)], [null, "A conta volta a dever R$450,00."]);
          const { conta: ficou } = await desfazerPagamento(um.pagamento.id, "zz");
          conferir("R28: e é o que acontece", [ficou?.status, ficou?.falta], ["PARCIAL", 450]);

          // Digitada e ligada ao pedido: ela e do dono, e o pedido em rascunho nao a cancela.
          const digitada = await prisma.contaAPagar.create({ data: { origem: "MANUAL", nomeDoCredor: "ZZ PAG Digitada", categoriaId: "outras", valor: 90, vencimento: data(hoje), vencimentoOriginal: data(hoje), pedidoDeCompraId: doisPagamentos.id } });
          const pagaDigitada = await pagarConta(digitada.id, { valor: 90, data: hoje }, "zz");
          const lidaDigitada = await lerContaAPagar(digitada.id);
          conferir("R28: a digitada não segue o pedido", [lidaDigitada.seDesfizer, efeitoDoDesfazer(lidaDigitada, 90)], [null, "A conta volta a dever R$90,00."]);
          conferir("R28: e volta a dever", (await desfazerPagamento(pagaDigitada.pagamento.id, "zz")).conta?.status, "ABERTA");
        }

        // R4 pelo caminho de verdade
        const r4 = await enviado();
        const [r4a] = await vivasDe(r4.id);
        const parte = await pagarConta(r4a.id, { valor: 50, data: hoje }, "zz");
        const outraParte = await pagarConta(r4a.id, { valor: 30, data: hoje }, "zz");
        await compras.mudarStatus(r4.id, "CANCELADO");
        conferir("encerrada não recebe pagamento", (await pagarConta(r4a.id, { valor: 10, data: hoje }, "zz")).erro, "O valor passa do que falta (R$0,00).");
        conferir("encerrada não muda de valor", (await editarContaAPagar(r4a.id, { valor: 900 }, "zz")).erro, "A conta está encerrada: não há mais nada a pagar dela.");
        const primeiroFora = await desfazerPagamento(parte.pagamento.id, "zz");
        conferir("R4: com outro pagamento vivo continua paga", [primeiroFora.conta?.status, primeiroFora.conta?.aviso?.tipo, primeiroFora.conta?.falta], ["QUITADA", "pedirDevolucao", 0]);
        const ultimoFora = await desfazerPagamento(outraParte.pagamento.id, "zz");
        conferir("R4: o último desfeito deixa cancelada, sem aviso", [ultimoFora.conta?.status, ultimoFora.conta?.aviso, ultimoFora.conta?.quitadaEm], ["CANCELADA", null, null]);

        // A entrada
        const comEntrada = await enviado({}, { entrada: "100" });
        const automatico = (await contasDe(comEntrada.id))[0].pagamentos[0];
        conferir("pagamento automático não se desfaz", await desfazerPagamento(automatico.id, "zz"), { ok: false, erro: "Pagamento automático não se desfaz à mão: mude a origem." });
        // R21
        const daEntrada = (await contasDe(comEntrada.id))[0];
        const SEGUE_O_PEDIDO = { ok: false, erro: "A entrada segue o pedido: mude no pedido de compra." };
        conferir("R21: a entrada não muda de valor nem de vencimento", [
          await editarContaAPagar(daEntrada.id, { valor: 150 }, "zz"),
          await editarContaAPagar(daEntrada.id, { vencimento: somarDias(hoje, 5) }, "zz"),
        ], [SEGUE_O_PEDIDO, SEGUE_O_PEDIDO]);
        const outrosCampos = await editarContaAPagar(daEntrada.id, { valor: 100, vencimento: hoje, categoriaId: "insumos", documento: "ZZ 2", observacoes: "ok" }, "zz");
        conferir("R21: com o mesmo valor e vencimento, os outros campos passam", [outrosCampos.ok, outrosCampos.conta?.categoriaId, outrosCampos.conta?.documento, outrosCampos.conta?.observacoes, outrosCampos.conta?.editadaAMao], [true, "insumos", "ZZ 2", "ok", false]);
        const { mudancasDaEdicaoAPagar, lerContaAPagar } = await import("../src/lib/financeiro/pagar/banco.js");
        conferir("R21: a prévia, com a conta da tela, recusa igual", mudancasDaEdicaoAPagar(await lerContaAPagar(daEntrada.id), { valor: 150 }), SEGUE_O_PEDIDO);
        await compras.salvarPedido(comEntrada.id, { entrada: "200" });
        conferir("R21: a entrada continua seguindo o pedido", [Number((await contasDe(comEntrada.id))[0].valor), (await contasDe(comEntrada.id))[0].aviso], [200, null]);

        // R27: reabrir a conta de pedido; quem decide o que ela vira e a sincronizacao
        const { cancelarContaAPagar, reabrirContaAPagar } = await import("../src/lib/financeiro/pagar/banco.js");
        const comCancelada = async (parcela = 2) => {
          const pedido = await enviado({}, { parcelasDoPagamento: linhas(null, null) });
          const conta = (await vivasDe(pedido.id)).find((c) => c.parcela === parcela);
          await cancelarContaAPagar(conta.id, "engano ZZ", "zz");
          return { pedido, conta };
        };
        const comoFicou = async (id) => {
          const c = await prisma.contaAPagar.findUnique({ where: { id } });
          return [c.status, c.canceladaAMao, c.motivoDoCancelamento];
        };
        const CONTINUA = ["CANCELADA", true, "engano ZZ"];
        const segue = await comCancelada();
        await compras.salvarPedido(segue.pedido.id, { parcelasDoPagamento: linhas(700, 300) });
        const simulada = await reabrirContaAPagar(segue.conta.id, "zz", { simular: true });
        conferir("a simulação de reabrir mostra como a conta ficaria e não grava", [simulada.ok, simulada.conta?.status, simulada.conta?.valor, await comoFicou(segue.conta.id)], [true, "ABERTA", 300, CONTINUA]);
        const voltou = await reabrirContaAPagar(segue.conta.id, "zz");
        conferir("R27: reaberta, a conta segue o pedido de agora", [voltou.ok, voltou.conta?.status, voltou.conta?.valor, voltou.conta?.canceladaAMao], [true, "ABERTA", 300, false]);
        conferir("R27: e a sincronização seguinte não faz nada", await sincronizarContasDoPedidoDeCompra(segue.pedido.id), ZEROS);
        const recusas = [
          ["pedido cancelado", (pedido) => compras.mudarStatus(pedido.id, "CANCELADO"), "O pedido de compra não tem mais esta parcela."],
          ["pedido de volta ao rascunho", (pedido) => compras.mudarStatus(pedido.id, "RASCUNHO"), "O pedido de compra não tem mais esta parcela."],
          ["parcela que saiu do pedido", (pedido) => compras.salvarPedido(pedido.id, { parcelasDoPagamento: linhas(null) }), "O pedido de compra não tem mais esta parcela."],
          ["parcelas que não fecham", (pedido) => prisma.itemDoPedidoDeCompra.update({ where: { id: pedido.item.id }, data: { precoUnitario: 1100 } }).then(() => prisma.parcelaDoPedidoDeCompra.updateMany({ where: { pedidoId: pedido.id }, data: { valor: 500 } })), "As parcelas somam R$1.000,00 e o pedido, menos a entrada, é R$1.100,00."],
          ["pedido excluído", (_, conta) => prisma.contaAPagar.update({ where: { id: conta.id }, data: { pedidoDeCompraId: null } }), "O pedido de compra desta conta não existe mais."],
          [
            "outra conta viva na mesma parcela",
            (pedido, conta) => prisma.contaAPagar.create({ data: { origem: "COMPRA", nomeDoCredor: "ZZ PAG Dupla", categoriaId: "outras", valor: 500, vencimento: data(hoje), vencimentoOriginal: data(hoje), pedidoDeCompraId: pedido.id, parcela: conta.parcela, parcelas: 2 } }),
            "O pedido de compra já tem outra conta desta parcela.",
          ],
        ];
        for (const [nome, mexer, erro] of recusas) {
          const { pedido, conta } = await comCancelada();
          await mexer(pedido, conta);
          const outras = async () => (await contasDe(pedido.id)).map((c) => c.atualizadoEm.getTime());
          const antesDeReabrir = await outras();
          conferir(`a simulação de reabrir, ${nome}, recusa igual`, await reabrirContaAPagar(conta.id, "zz", { simular: true }), { ok: false, erro });
          conferir(`R27: ${nome} recusa e nada muda`, [await reabrirContaAPagar(conta.id, "zz"), await comoFicou(conta.id), await outras()], [{ ok: false, erro }, CONTINUA, antesDeReabrir]);
        }

        // Reabrir uma conta mexe tambem nas outras do pedido: a previa e a resposta contam quais.
        {
          const { pedido, conta } = await comCancelada();
          await compras.salvarPedido(pedido.id, { parcelasDoPagamento: linhas(700, 300) });
          // A parcela 1 ja seguiu o Salvar: aqui o pedido muda por fora, e e a reabertura que a acerta.
          await prisma.itemDoPedidoDeCompra.update({ where: { id: pedido.item.id }, data: { precoUnitario: 1100 } });
          await prisma.parcelaDoPedidoDeCompra.updateMany({ where: { pedidoId: pedido.id, parcela: 1 }, data: { valor: 800 } });
          const [viva] = await vivasDe(pedido.id);
          const mudou = [{ codigo: numeroDaContaAPagar(viva.numero), parcela: "1/2", valor: 800, vencimento: viva.vencimento.toISOString().slice(0, 10), situacao: "A vencer", aviso: null, oQue: "mudou" }];
          conferir("reabrir: a simulação conta a outra que muda", (await reabrirContaAPagar(conta.id, "zz", { simular: true })).outras, mudou);
          conferir("reabrir: e a gravação responde o mesmo", (await reabrirContaAPagar(conta.id, "zz")).outras, mudou);

          const umaSo = await enviado({}, { parcelasDoPagamento: linhas(null) });
          const [unica] = await vivasDe(umaSo.id);
          await cancelarContaAPagar(unica.id, "engano ZZ", "zz");
          await corte(null);
          await compras.salvarPedido(umaSo.id, { parcelasDoPagamento: linhas(null, null) });
          conferir("com o corte vazio e sem conta viva, a parcela nova não nasce", (await contasDe(umaSo.id)).length, 1);
          const criada = ({ outras }) => outras?.map((o) => [o.parcela, o.valor, o.oQue]);
          const previaDela = await reabrirContaAPagar(unica.id, "zz", { simular: true });
          conferir("reabrir: a simulação conta a que será criada, sem código", [criada(previaDela), previaDela.outras?.[0]?.codigo, (await contasDe(umaSo.id)).length], [[["2/2", 500, "criada"]], null, 1]);
          const feita = await reabrirContaAPagar(unica.id, "zz");
          conferir("reabrir: a criada vem com o código", [criada(feita), feita.outras?.[0]?.codigo], [[["2/2", 500, "criada"]], numeroDaContaAPagar((await vivasDe(umaSo.id)).find((c) => c.parcela === 2)?.numero ?? 0)]);
          await corte(data("2026-12-01"));
        }

        // R34: a conta paga nao muda com o pedido, mas a diferenca tem de ser vista.
        {
          const { contarContasPedindoAtencao, lerContaAPagar, listarContasAPagar, resumoDasContasAPagar } = await import("../src/lib/financeiro/pagar/banco.js");
          const pedem = async () => (await resumoDasContasAPagar()).pedemAtencao?.n;
          const pagarTudo = async (pedido) => {
            const [conta] = await vivasDe(pedido.id);
            await pagarConta(conta.id, { valor: Number(conta.valor), data: hoje }, "zz");
            return conta;
          };
          const antesDeTudo = await pedem();

          // (A) 1x de R$1.000,00 paga, e o pedido sobe para R$1.500,00
          const a34 = await enviado({}, { parcelasDoPagamento: linhas(null) });
          const pagaA = await pagarTudo(a34);
          await compras.mudarStatus(a34.id, "RASCUNHO");
          await compras.salvarPedido(a34.id, { itens: [{ id: a34.item.id, quantidade: 1, precoUnitario: 1500 }] });
          await compras.mudarStatus(a34.id, "ENVIADO");
          const lidaA = await lerContaAPagar(pagaA.id);
          conferir("R34 A: a paga fica como está, só com o aviso", [(await vivasDe(a34.id)).length, lidaA.status, lidaA.valor, lidaA.falta, lidaA.aviso?.tipo], [1, "QUITADA", 1000, 0, "pedidoMudou"]);
          conferir("R34 A: ela pede atenção", (await pedem()) - antesDeTudo, 1);
          const pelaSituacao = async (pedidoDeCompraId) => (await listarContasAPagar({ situacao: "pedemAtencao", pedidoDeCompraId })).contas.map((c) => c.id);
          conferir("R34 A: e o filtro a traz", await pelaSituacao(a34.id), [pagaA.id]);
          conferir("R34 A: ela mesma não ganha o alerta das outras", lidaA.alertaDoPedido, null);

          // (B) 1x de R$1.000,00 paga, e o pedido passa a 2x de R$500,00
          const b34 = await enviado({}, { parcelasDoPagamento: linhas(null) });
          const pagaB = await pagarTudo(b34);
          await compras.salvarPedido(b34.id, { parcelasDoPagamento: linhas(null, null) });
          const [, segunda] = await vivasDe(b34.id);
          conferir("R34 B: a parcela 2 nasce, a paga avisa", (await vivasDe(b34.id)).map((c) => [c.parcela, Number(c.valor), c.status, c.aviso?.tipo ?? null]), [[1, 1000, "QUITADA", "pedidoMudou"], [2, 500, "ABERTA", null]]);
          conferir("R34 B: a contagem soma as duas", [(await pedem()) - antesDeTudo, await contarContasPedindoAtencao({ origem: "fornecedores" })], [2, (await listarContasAPagar({ situacao: "pedemAtencao", origem: "fornecedores" })).total]);
          const { numero } = await prisma.pedidoDeCompra.findUnique({ where: { id: b34.id } });
          const frase = `O pedido PC-${String(numero).padStart(4, "0")} mudou depois de outra conta dele ser paga (${numeroDaContaAPagar(pagaB.numero)}). Confira antes de pagar.`;
          const naLista = async (ordenar) => (await listarContasAPagar({ pedidoDeCompraId: b34.id, situacao: "todas", ordenar })).contas.map((c) => c.alertaDoPedido).sort();
          conferir("R34 B: a parcela em aberto leva o alerta, lida e nas duas ordens da lista", [(await lerContaAPagar(segunda.id)).alertaDoPedido, await naLista("vencimento"), await naLista("falta")], [frase, [frase, null], [frase, null]]);
          conferir("R34 B: e não impede o pagamento", (await pagarConta(segunda.id, { valor: 100, data: hoje }, "zz")).ok, true);
          await prisma.contaAPagar.update({ where: { id: pagaB.id }, data: { status: "CANCELADA" } });
          conferir("R34: a cancelada não pede atenção nem dá alerta", [(await pedem()) - antesDeTudo, (await lerContaAPagar(segunda.id)).alertaDoPedido], [1, null]);
        }

        // Mesma ordem de travas: nenhum espera o outro para sempre
        const trava = await enviado({}, { parcelasDoPagamento: linhas(null, null) });
        const [trava1, trava2] = await vivasDe(trava.id);
        const pagoTrava = await pagarConta(trava1.id, { valor: 10, data: hoje }, "zz");
        const juntos = await Promise.allSettled([
          desfazerPagamento(pagoTrava.pagamento.id, "zz"),
          editarContaAPagar(trava2.id, { valor: 450 }, "zz"),
          compras.salvarPedido(trava.id, { parcelasDoPagamento: linhas(550, 450) }),
          pagarConta(trava2.id, { valor: 5, data: hoje }, "zz"),
        ]);
        conferir("R20: desfazer, editar, salvar o pedido e pagar ao mesmo tempo", juntos.map((r) => r.value?.ok ?? String(r.reason)), [true, true, true, true]);
      }
    } finally {
      await corte(antes?.desde ?? null);
    }
  }

  // -------------------------------------------------------------------------
  // Passo a passo da tela
  // -------------------------------------------------------------------------
  {
    const { PASSOS_DAS_CONTAS_A_PAGAR: passos } = await import("../src/lib/tour/contasAPagar.js");
    const PASTAS = ["src/components/financeiro/pagar", "src/app/financeiro/pagar", "src/components/ui"];
    const nomes = (await Promise.all(PASTAS.map(async (pasta) => (await readdir(pasta)).filter((nome) => nome.endsWith(".jsx")).map((nome) => `${pasta}/${nome}`)))).flat();
    const fontes = (await Promise.all(nomes.map((nome) => readFile(nome, "utf8")))).join("\n");
    const marcados = new Set([...fontes.matchAll(/data-tour="([^"]+)"/g)].map(([, alvo]) => alvo));
    // Alvo que mudou de nome nao da erro na tela: o passo some calado, ou o balao aparece solto no meio.
    conferir("tour: todo alvo existe na tela", passos.map(({ alvo }) => alvo).filter((alvo) => alvo && !marcados.has(alvo)), []);
    // Com a data de inicio vazia nenhum pedido vira conta: o passo 1 vale nos dois casos.
    conferir("tour: o primeiro passo não promete a conta sem a data de início", [/data de início/.test(passos[0].texto), /vira conta sozinho/.test(passos[0].texto)], [true, false]);
    conferir("tour: o que depende de acesso ou de conta na lista e pulado", ["conta", "marcar", "pagar", "pagar-marcadas", "nova-conta", "ajustes"].filter((alvo) => !passos.find((passo) => passo.alvo === alvo)?.pularSemAlvo), []);
  }

  // -------------------------------------------------------------------------
  // As contas que as janelas fazem antes de mandar ao servidor
  // -------------------------------------------------------------------------
  {
    const { deQueConta, comValorConfirmado, porQueNaoRegistra, porQueFicaDeFora, porQueNaoPaga, textoDaListaVazia, alertasDoPagamento } = await import("../src/components/financeiro/pagar/contasDaTela.js");
    const { porQueOValorNaoMuda, erroDaReabertura, alertaDoPedidoQueMudou } = await import("../src/lib/financeiro/pagar/regras.js");
    const base = { codigo: "CP-0031", status: "ABERTA", moeda: "BRL", valor: 1000, valorPago: 0, falta: 1000, valorAConfirmar: false, parcela: "1/3", descricao: "PC-0073", pedido: { id: "p", numero: 73 } };
    conferir("de que conta se trata", [deQueConta(base), deQueConta({ ...base, parcela: "Entrada", descricao: "PC-0073 · Entrada" }), deQueConta({ ...base, parcela: "1/1", pedido: null, descricao: "Luz" }), deQueConta({ ...base, parcela: "2/2", pedido: null, descricao: null })], [
      "PC-0073 parcela 1/3", "PC-0073 entrada", "Luz", "parcela 2/2",
    ]);
    const luz = { ...base, valor: 900, valorPago: 100, falta: 800, valorAConfirmar: true, status: "PARCIAL" };
    conferir("o valor confirmado refaz o que falta", [comValorConfirmado(luz, 950).falta, comValorConfirmado(luz, null).falta, comValorConfirmado(base, 5).falta], [850, 800, 1000]);
    const hoje = "2026-12-25";
    const campos = { data: hoje, valor: "1.000,00", juros: "", desconto: "", valorDaConta: "" };
    const motivo = (mais, conta = base) => porQueNaoRegistra({ ...campos, ...mais }, conta, hoje);
    conferir("Registrar pagamento: pode, com juros e desconto vazios", motivo({}), null);
    conferir("Registrar pagamento: o motivo de estar apagado", [
      motivo({ valor: "" }), motivo({ valor: "1,000.00" }), motivo({ valor: "1000,01" }), motivo({ desconto: "x1,2.3" }), motivo({ desconto: "1000,01" }), motivo({ data: "2026-12-26" }),
      motivo({}, { ...base, status: "QUITADA", falta: 0 }), motivo({}, luz), motivo({ valorDaConta: "950", valor: "850" }, luz), motivo({ valorDaConta: "950", valor: "851" }, luz),
    ], [
      "Informe um valor maior que zero.", "Não entendi o valor. Escreva como 1.234,56.", "O valor passa do que falta (R$1.000,00).", "Não entendi o desconto. Escreva como 1.234,56.",
      "O desconto não pode passar do valor.", "A data não pode ser no futuro.", "Esta conta já está paga.", "Informe o valor da conta: o de agora é uma estimativa.", null, "O valor passa do que falta (R$850,00).",
    ]);
    conferir("lote: por que fica de fora", [base, luz, { ...base, status: "QUITADA", falta: 0 }, { ...base, status: "CANCELADA", falta: 0 }].map(porQueFicaDeFora), [null, "Confirme o valor antes de pagar em lote.", "A conta já está paga.", "Não há nada a pagar nesta conta."]);
    conferir("lista vazia: com a data de início", ["2026-12-01", "2026-12-01"].map((desde, i) => textoDaListaVazia({ desde, editar: i === 0 })), Array(2).fill("O pedido de compra enviado ao fornecedor vira conta sozinho, uma por parcela."));
    conferir("lista vazia: sem a data, só quem edita lê onde pôr", [true, false].map((editar) => textoDaListaVazia({ desde: null, editar })), [
      "Os pedidos de compra ainda não criam contas. Para ligar, abra Categorias e ajustes (⚙), aba Geral, e preencha \"Gerar contas das compras a partir de\".",
      "Os pedidos de compra ainda não criam contas sozinhos.",
    ]);
    const alerta = "O pedido PC-0073 mudou depois de outra conta dele ser paga (CP-0030). Confira antes de pagar.";
    const [comAlerta, tambem] = [{ ...base, alertaDoPedido: alerta }, { ...base, codigo: "CP-0032", parcela: "2/3", alertaDoPedido: alerta }];
    conferir("alerta na janela: uma conta, sem repetir o nome dela", alertasDoPagamento([comAlerta]), [{ texto: alerta, contas: ["CP-0031 (PC-0073 parcela 1/3)"] }]);
    conferir("alerta na janela do lote: o mesmo pedido uma vez, com as contas", alertasDoPagamento([base, comAlerta, tambem]), [{ texto: alerta, contas: ["CP-0031 (PC-0073 parcela 1/3)", "CP-0032 (PC-0073 parcela 2/3)"] }]);
    conferir("alerta na janela: a que não se paga não alerta", alertasDoPagamento([{ ...comAlerta, status: "QUITADA", falta: 0 }]), []);
    conferir("a frase do alerta", [alertaDoPedidoQueMudou(73, [30]), alertaDoPedidoQueMudou(73, [30, 31, 32])], [alerta, "O pedido PC-0073 mudou depois de outras contas dele serem pagas (CP-0030, CP-0031 e CP-0032). Confira antes de pagar."]);
    conferir("sem acesso para pagar", [porQueNaoPaga({ pagar: true }), porQueNaoPaga({ pagar: false })], [null, "Você não tem acesso para pagar contas."]);
    conferir("valor travado e reabertura, sem os pagamentos lidos ainda", [porQueOValorNaoMuda({ ...base, parcela: "Entrada" }), erroDaReabertura({ status: "CANCELADA", canceladaAMao: false })], [null, "Só a conta cancelada à mão pode ser reaberta."]);
  }

  // -------------------------------------------------------------------------
  // Pagamento
  // -------------------------------------------------------------------------
  {
    const { pagarConta, pagarContas, desfazerPagamento, MAXIMO_DO_LOTE } = await import("../src/lib/financeiro/pagar/pagamento.js");
    const { lerContaAPagar, resumoDasContasAPagar, editarContaAPagar, cancelarContaAPagar, reabrirContaAPagar, comContaAPagarTravada } = await import("../src/lib/financeiro/pagar/banco.js");
    const { hojeEmSaoPaulo, somarDias } = await import("../src/lib/propostas/regras.js");
    const hoje = hojeEmSaoPaulo();
    const data = (dia) => new Date(`${dia}T00:00:00Z`);
    const nova = (valor, mais) =>
      prisma.contaAPagar.create({
        data: { origem: "MANUAL", nomeDoCredor: "ZZ PAG Pagamento", categoriaId: "outras", valor, vencimento: data(somarDias(hoje, 3)), vencimentoOriginal: data(somarDias(hoje, 3)), ...mais },
      });
    const pagar = (conta, dados) => pagarConta(conta.id, { data: hoje, ...dados }, "zz");
    const pagamentosDe = (conta) => prisma.pagamentoDeContaAPagar.count({ where: { contaId: conta.id } });
    const antes = await resumoDasContasAPagar();

    const cem = await nova(100, { forma: "Boleto" });
    const parcial = await pagar(cem, { valor: 40 });
    conferir("parcial", [parcial.ok, parcial.conta?.status, parcial.conta?.valorPago, parcial.conta?.falta, parcial.conta?.quitadaEm], [true, "PARCIAL", 40, 60, null]);
    conferir(
      "o pagamento como a tela o lê",
      { ...parcial.pagamento, id: typeof parcial.pagamento?.id, criadoEm: typeof parcial.pagamento?.criadoEm },
      { id: "string", valor: 40, juros: 0, desconto: 0, valorEmReais: 40, data: hoje, forma: "Boleto", contaBancariaId: null, contaBancaria: null, automatico: false, observacao: null, criadoPor: "zz", criadoEm: "string", desfeitoEm: null, desfeitoPor: null },
    );
    const inteira = await pagar(cem, { valor: 60, forma: "Pix", contaBancariaId: "banrisul", observacao: " ok " });
    conferir("o resto quita", [inteira.conta?.status, inteira.conta?.valorPago, Boolean(inteira.conta?.quitadaEm), inteira.pagamento?.forma, inteira.pagamento?.contaBancaria, inteira.pagamento?.observacao], ["QUITADA", 100, true, "Pix", "Banrisul", "ok"]);
    const centavo = await nova("0.01");
    conferir("R$0,01", (await pagar(centavo, { valor: 0.01 })).conta?.status, "QUITADA");

    const comDesconto = await nova(1000);
    const descontada = await pagar(comDesconto, { valor: 1000, desconto: 30 });
    conferir("com desconto quita pelo valor cheio", [descontada.conta?.status, descontada.conta?.valorPago, descontada.pagamento?.valorEmReais], ["QUITADA", 1000, 970]);
    const comJuros = await nova(1000);
    const atrasada = await pagar(comJuros, { valor: 500, juros: 12.5 });
    conferir("juros não abatem", [atrasada.conta?.status, atrasada.conta?.valorPago, atrasada.pagamento?.valorEmReais], ["PARCIAL", 500, 512.5]);

    conferir("acima do que falta", await pagar(comJuros, { valor: 500.01 }), { ok: false, erro: "O valor passa do que falta (R$500,00)." });
    conferir("sem valor não paga tudo", (await pagar(comJuros, {})).erro, "Informe um valor maior que zero.");
    conferir("data futura", (await pagar(comJuros, { valor: 1, data: somarDias(hoje, 1) })).erro, "A data não pode ser no futuro.");
    conferir("conta bancária que não existe", await pagar(comJuros, { valor: 1, contaBancariaId: "zz-nao-existe" }), { ok: false, erro: "Conta bancária não encontrada." });
    conferir("conta que não existe", [await pagar({ id: "zz-nao-existe" }, { valor: 1 }), await desfazerPagamento("zz-nao-existe", "zz")], [{ ok: false, erro: "Conta não encontrada." }, { ok: false, erro: "Pagamento não encontrado." }]);
    conferir("recusado não grava", await pagamentosDe(comJuros), 1);

    const depois = await resumoDasContasAPagar();
    conferir("pago no mês soma o que saiu do banco", Math.round((depois.pagoNoMes.valor - antes.pagoNoMes.valor) * 100) / 100, Math.round((100 + 0.01 + 970 + 512.5) * 100) / 100);

    // Ao mesmo tempo
    const dupla = await nova(80);
    const cliques = await Promise.all([pagar(dupla, { valor: 80, faltaVista: 80 }), pagar(dupla, { valor: 80, faltaVista: 80 })]);
    conferir("dois cliques em Registrar pagamento: um só", [cliques.filter((r) => r.ok).length, await pagamentosDe(dupla)], [1, 1]);
    conferir("e o segundo sabe que mudou", cliques.find((r) => !r.ok), { ok: false, erro: "A conta mudou: falta R$0,00.", mudou: true });
    const semVista = await nova(80);
    conferir("sem faltaVista também paga uma vez só", (await Promise.all([pagar(semVista, { valor: 80 }), pagar(semVista, { valor: 80 })])).filter((r) => r.ok).length, 1);

    const vista = await nova(100);
    conferir("faltaVista errada", [await pagar(vista, { valor: 50, faltaVista: 90 }), await pagamentosDe(vista)], [{ ok: false, erro: "A conta mudou: falta R$100,00.", mudou: true }, 0]);

    // Desfazer
    const { pagamento } = await pagar(vista, { valor: 100, faltaVista: 100 });
    const pagoComEla = (await resumoDasContasAPagar()).pagoNoMes.valor;
    const desfazer = await Promise.all([desfazerPagamento(pagamento.id, "zz-a"), desfazerPagamento(pagamento.id, "zz-b")]);
    conferir("desfazer duas vezes ao mesmo tempo: uma só vale", [desfazer.filter((r) => r.ok).length, desfazer.find((r) => !r.ok)], [1, { ok: false, erro: "Este pagamento já foi desfeito." }]);
    const reaberta = desfazer.find((r) => r.ok).conta;
    conferir("desfeita, a conta volta a dever", [reaberta.status, reaberta.valorPago, reaberta.falta, reaberta.quitadaEm], ["ABERTA", 0, 100, null]);
    const lida = await lerContaAPagar(vista.id);
    conferir("o pagamento desfeito fica, com quem e quando", lida.pagamentos.map((p) => [p.valor, typeof p.desfeitoEm, p.desfeitoPor.startsWith("zz-")]), [[100, "string", true]]);
    conferir("e sai do pago no mês", Math.round((pagoComEla - (await resumoDasContasAPagar()).pagoNoMes.valor) * 100), 10000);

    // A confirmar (R5)
    const luz = await nova(900, { valorAConfirmar: true });
    conferir("a confirmar sem o valor", [await pagar(luz, { valor: 900 }), await pagamentosDe(luz)], [{ ok: false, erro: "Confirme o valor da conta." }, 0]);
    conferir("a confirmar com valor inválido", (await pagar(luz, { valor: 900, valorConfirmado: 0 })).erro, "Informe um valor maior que zero.");
    conferir("R5: faltaVista é a de antes do valor novo", (await pagar(luz, { valor: 950, valorConfirmado: 950, faltaVista: 950 })).mudou, true);
    conferir("R5: o pagamento é conferido contra o valor novo", (await pagar(luz, { valor: 960, valorConfirmado: 950, faltaVista: 900 })).erro, "O valor passa do que falta (R$950,00).");
    conferir("recusado, o valor não muda", [(await lerContaAPagar(luz.id)).valor, (await lerContaAPagar(luz.id)).valorAConfirmar], [900, true]);
    const confirmada = await pagar(luz, { valor: 950, valorConfirmado: 950, faltaVista: 900 });
    conferir("R5: confirmada e paga", [confirmada.ok, confirmada.conta?.valor, confirmada.conta?.valorAConfirmar, confirmada.conta?.status], [true, 950, false, "QUITADA"]);

    // A resposta se perdeu e a pessoa tentou de novo: o que falta agora e o mesmo numero da estimativa de antes.
    const perdida = await nova(500, { valorAConfirmar: true });
    const comMil = { valor: 500, valorConfirmado: 1000, faltaVista: 500 };
    const primeira = await pagar(perdida, comMil);
    conferir("a confirmar: estimada em 500, confirmada em 1000 e paga em parte", [primeira.ok, primeira.conta?.valor, primeira.conta?.falta, primeira.conta?.status], [true, 1000, 500, "PARCIAL"]);
    conferir("repetido depois da resposta perdida: recusa e nada entra", [await pagar(perdida, comMil), await pagamentosDe(perdida)], [{ ok: false, erro: "A conta mudou: o valor já foi confirmado e falta R$500,00.", mudou: true }, 1]);
    conferir("sem faltaVista também recusa", [(await pagar(perdida, { valor: 500, valorConfirmado: 1000 })).mudou, await pagamentosDe(perdida)], [true, 1]);
    conferir("o resto, sem confirmar de novo, entra", (await pagar(perdida, { valor: 500, faltaVista: 500 })).conta?.status, "QUITADA");

    // Lote
    const [l1, l2, l3, aConfirmar, dolar] = [await nova(10), await nova("20.5"), await nova(30), await nova(40, { valorAConfirmar: true }), await nova(50, { moeda: "USD" })];
    await pagar(l3, { valor: 30 });
    await pagar(l2, { valor: 5 });
    const lote = await pagarContas([l1.id, l2.id, l2.id, l3.id], { data: hoje, forma: "Pix", contaBancariaId: "nubank" }, "zz");
    conferir("lote com uma já paga", lote, { ok: true, pagas: [{ id: l1.id, valor: 10 }, { id: l2.id, valor: 15.5 }], recusadas: [{ id: l3.id, erro: "A conta já está paga." }], total: 25.5 });
    const semEntrar = await pagarContas([aConfirmar.id, dolar.id], { data: hoje }, "zz");
    conferir("a confirmar e dólar não entram no lote", [semEntrar.ok, semEntrar.pagas, semEntrar.total, semEntrar.recusadas.map((r) => r.erro)], [false, [], 0, ["Confirme o valor antes de pagar em lote.", "Conta em dólar não entra no lote."]]);
    const mudou = await nova(70);
    conferir("lote com a falta que mudou", (await pagarContas([mudou.id], { data: hoje, faltasVistas: { [mudou.id]: 60 } }, "zz")).recusadas, [{ id: mudou.id, erro: "A conta mudou: falta R$70,00.", mudou: true }]);
    conferir("lote vazio, grande demais e com conta bancária errada", [
      (await pagarContas([], { data: hoje }, "zz")).erro,
      (await pagarContas(Array.from({ length: MAXIMO_DO_LOTE + 1 }, (_, i) => `zz${i}`), { data: hoje }, "zz")).erro,
      (await pagarContas([mudou.id], { data: hoje, contaBancariaId: "zz" }, "zz")).erro,
    ], ["Escolha ao menos uma conta.", "Pague no máximo 200 contas por vez.", "Conta bancária não encontrada."]);

    // Editar e cancelar
    const editavel = await nova(100);
    await pagar(editavel, { valor: 40 });
    conferir("valor abaixo do já pago", await editarContaAPagar(editavel.id, { valor: 39.99 }, "zz"), { ok: false, erro: "O valor não pode ser menor que o já pago (R$40,00)." });
    conferir("valor igual ao já pago quita", (await editarContaAPagar(editavel.id, { valor: 40 }, "zz")).conta?.status, "QUITADA");
    const maisCara = await editarContaAPagar(editavel.id, { valor: 90, descricao: " Conserto ", documento: "NF 1", observacoes: "", forma: "Pix", categoriaId: "servicos", vencimento: "2027-02-01" }, "zz");
    conferir(
      "editar os campos da conta digitada",
      [maisCara.conta?.status, maisCara.conta?.valor, maisCara.conta?.quitadaEm, maisCara.conta?.descricao, maisCara.conta?.documento, maisCara.conta?.forma, maisCara.conta?.categoriaId, maisCara.conta?.vencimento, maisCara.conta?.editadaAMao],
      ["PARCIAL", 90, null, "Conserto", "NF 1", "Pix", "servicos", "2027-02-01", false],
    );
    conferir("edições recusadas", [
      (await editarContaAPagar(editavel.id, { vencimento: "2027-02-30" }, "zz")).erro,
      (await editarContaAPagar(editavel.id, { categoriaId: "zz-nao-existe" }, "zz")).erro,
      (await editarContaAPagar(editavel.id, { documento: "x".repeat(121) }, "zz")).erro,
    ], ["Informe um vencimento válido.", "Categoria não encontrada.", "O documento tem no máximo 120 caracteres."]);
    const estimada = await editarContaAPagar(aConfirmar.id, { descricao: "x" }, "zz");
    conferir("editar outro campo não confirma o valor", estimada.conta?.valorAConfirmar, true);
    conferir("editar o valor confirma", (await editarContaAPagar(aConfirmar.id, { valor: 45 }, "zz")).conta?.valorAConfirmar, false);

    conferir("cancelar com pagamento", await cancelarContaAPagar(editavel.id, "engano", "zz"), { ok: false, erro: "Desfaça os pagamentos antes de cancelar." });
    conferir("cancelar sem motivo", await cancelarContaAPagar(l1.id, " ", "zz"), { ok: false, erro: "Desfaça os pagamentos antes de cancelar." });
    conferir("cancelar sem motivo, sem pagamento", await cancelarContaAPagar(mudou.id, " ", "zz"), { ok: false, erro: "Diga o motivo do cancelamento." });
    const cancelada = await cancelarContaAPagar(mudou.id, "lançada em dobro", "zz");
    conferir("cancelar", [cancelada.conta?.status, cancelada.conta?.canceladaAMao, cancelada.conta?.motivoDoCancelamento, cancelada.conta?.falta], ["CANCELADA", true, "lançada em dobro", 0]);
    conferir("cancelada não edita, não paga e não cancela de novo", [
      (await editarContaAPagar(mudou.id, { documento: "x" }, "zz")).erro,
      (await pagar(mudou, { valor: 70, faltaVista: 70 })).erro,
      (await cancelarContaAPagar(mudou.id, "de novo", "zz")).erro,
    ], ["A conta está cancelada.", "A conta está cancelada.", "A conta já está cancelada."]);
    // R27: reabrir a cancelada a mao
    const reabrir = await Promise.all([reabrirContaAPagar(mudou.id, "zz"), reabrirContaAPagar(mudou.id, "zz")]);
    const deVolta = reabrir.find((r) => r.ok)?.conta;
    conferir("reabrir devolve a conta em aberto", [deVolta?.status, deVolta?.canceladaAMao, deVolta?.motivoDoCancelamento, deVolta?.falta], ["ABERTA", false, null, 70]);
    conferir("reabrir com dois cliques: um só", reabrir.filter((r) => !r.ok), [{ ok: false, erro: "A conta não está cancelada." }]);
    conferir("reaberta, paga de novo", (await pagar(mudou, { valor: 70, faltaVista: 70 })).conta?.status, "QUITADA");
    const doSistema = await nova(15, { status: "CANCELADA" });
    conferir("reabrir o que não foi cancelado à mão", [await reabrirContaAPagar(doSistema.id, "zz"), await reabrirContaAPagar("zz-nao-existe", "zz")], [
      { ok: false, erro: "Só a conta cancelada à mão pode ser reaberta." },
      { ok: false, erro: "Conta não encontrada." },
    ]);
    conferir("a trava entrega a conta", await comContaAPagarTravada(l1.id, async (_, conta) => conta.status), "QUITADA");
  }

  // -------------------------------------------------------------------------
  // Lista, conta digitada, categorias e configuração
  // -------------------------------------------------------------------------
  {
    const {
      contarContasPedindoAtencao, listarContasAPagar, resumoDasContasAPagar, lerContaAPagar, criarContasAPagarManuais, listarCategorias, salvarCategoria,
      lerConfigDoAPagar, salvarConfigDoAPagar, buscarFornecedores, buscarPedidosDeCompra,
    } = await import("../src/lib/financeiro/pagar/banco.js");
    const { ORIGENS_DA_LISTA, SITUACOES_DA_LISTA, CAMINHO_DA_LISTA_A_PAGAR } = await import("../src/lib/financeiro/pagar/lista.js");
    const { pagarConta } = await import("../src/lib/financeiro/pagar/pagamento.js");
    const { hojeEmSaoPaulo, somarDias } = await import("../src/lib/propostas/regras.js");
    const hoje = hojeEmSaoPaulo();
    const data = (dia) => new Date(`${dia}T00:00:00Z`);

    // Conta digitada
    const digitada = { nome: "ZZ PAG Digitada", categoriaId: "servicos", valor: 100, parcelas: 3, primeiroVencimento: "2027-01-31", descricao: "Honorários" };
    const criadas = await criarContasAPagarManuais(digitada, "zz");
    conferir("100 em 3 mensais", criadas.contas?.map((c) => [c.valor, c.vencimento, c.parcela, c.origem, c.categoria]), [
      [33.33, "2027-01-31", "1/3", "MANUAL", "Serviços (contador, terceiros)"],
      [33.33, "2027-02-28", "2/3", "MANUAL", "Serviços (contador, terceiros)"],
      [33.34, "2027-03-31", "3/3", "MANUAL", "Serviços (contador, terceiros)"],
    ]);
    conferir("números em sequência", criadas.contas?.map((c) => c.numero - criadas.contas[0].numero), [0, 1, 2]);
    conferir("sem categoria", await criarContasAPagarManuais({ ...digitada, categoriaId: "" }, "zz"), { ok: false, erro: "Escolha a categoria.", erros: { categoria: "Escolha a categoria." } });
    conferir("vínculos que não existem", [
      (await criarContasAPagarManuais({ ...digitada, categoriaId: "zz" }, "zz")).erros,
      (await criarContasAPagarManuais({ ...digitada, fornecedorId: "zz" }, "zz")).erros,
      (await criarContasAPagarManuais({ ...digitada, pedidoDeCompraId: "zz" }, "zz")).erros,
    ], [{ categoria: "Categoria não encontrada." }, { nome: "Fornecedor não encontrado." }, { pedido: "Pedido de compra não encontrado." }]);
    const fornecedor = await prisma.fornecedor.create({ data: { nome: "ZZ Pag Lista" } });
    const { _max } = await prisma.pedidoDeCompra.aggregate({ _max: { numero: true } });
    const pedido = await prisma.pedidoDeCompra.create({ data: { numero: (_max.numero ?? 0) + 1, fornecedorId: fornecedor.id } });
    const [doPedido] = (await criarContasAPagarManuais({ ...digitada, nome: "outro nome", parcelas: "", fornecedorId: fornecedor.id, pedidoDeCompraId: pedido.id }, "zz")).contas;
    conferir("com fornecedor vale o nome do cadastro, e o pedido fica ligado", [doPedido.credor, doPedido.fornecedorId, doPedido.pedido], ["ZZ Pag Lista", fornecedor.id, { id: pedido.id, numero: pedido.numero }]);

    // As buscas da janela Nova conta
    conferir("buscar fornecedor pelo nome, em qualquer caixa", (await buscarFornecedores("zz pag lis")).map((f) => [f.id, f.nome]), [[fornecedor.id, "ZZ Pag Lista"]]);
    const doisOuMais = [await buscarFornecedores("z"), await buscarFornecedores("zz % lista"), await buscarPedidosDeCompra(" ")];
    conferir("busca curta, vazia ou com % não traz tudo", doisOuMais, [[], [], []]);
    const achado = [{ id: pedido.id, numero: pedido.numero, fornecedor: "ZZ Pag Lista" }];
    conferir("buscar pedido pelo número, pelo PC- e pelo fornecedor", [await buscarPedidosDeCompra(String(pedido.numero)), await buscarPedidosDeCompra(`pc-${pedido.numero}`), await buscarPedidosDeCompra("zz pag lista")], [achado, achado, achado]);
    conferir("número grande demais não derruba a busca de pedidos", await buscarPedidosDeCompra("9999999999999999"), []);

    const inteira = await lerContaAPagar(doPedido.id);
    conferir("ler a conta inteira", [inteira.fornecedor, inteira.pagamentos, inteira.anexos, inteira.criadoPor, inteira.pedido], [{ id: fornecedor.id, nome: "ZZ Pag Lista" }, [], [], "zz", { id: pedido.id, numero: pedido.numero }]);
    conferir("ler conta que não existe", await lerContaAPagar("zz-nao-existe"), null);

    // Uma de cada, para a lista e a situacao dizerem o mesmo
    let n = 0;
    const nova = (dias, mais) => {
      n += 1;
      return prisma.contaAPagar.create({
        data: { origem: "MANUAL", nomeDoCredor: `ZZ PAG Lista ${n}`, categoriaId: "outras", valor: n * 10, vencimento: data(somarDias(hoje, dias)), vencimentoOriginal: data(somarDias(hoje, dias)), ...mais },
      });
    };
    for (const dias of [-3, 0, 1, 7, 8]) {
      await nova(dias);
      await nova(dias, { valorAConfirmar: true, origem: "FRETE" });
      await nova(dias, { status: "PARCIAL", valorPago: 5, origem: "FATURA" });
    }
    await nova(-3, { status: "NA_FATURA", origem: "SITE" });
    await nova(-3, { status: "CANCELADA" });
    await nova(-3, { status: "CANCELADA", aviso: { tipo: "pedidoMudou", texto: "x" } });
    await nova(-3, { status: "QUITADA", valorPago: 5, aviso: { tipo: "pedirDevolucao", texto: "x" }, origem: "COMPRA" });
    // R35: na paga so pedem atencao os avisos que alguem ainda tem de resolver; na aberta, qualquer um.
    const comAviso = (tipo, mais) => nova(2, { aviso: { tipo, texto: "x" }, ...mais });
    const paga = { status: "QUITADA", valorPago: 5 };
    const pedem = [];
    const naoPedem = [];
    for (const tipo of ["pedidoMudou", "pedirDevolucao", "parcelaSobrou"]) pedem.push(await comAviso(tipo, paga));
    for (const tipo of ["dolarEstimado", "cartaoSemFatura", "semPrazo"]) {
      naoPedem.push(await comAviso(tipo, paga));
      pedem.push(await comAviso(tipo), await comAviso(tipo, { status: "PARCIAL", valorPago: 5 }));
    }
    const deCompra = await nova(2, { origem: "COMPRA", documento: "NF 50% ZZ", descricao: "Peças" });
    await nova(2, { origem: "BLING", documento: "NF 501 ZZ" });
    await nova(2, { origem: "MODELO" });
    await pagarConta((await nova(4)).id, { valor: 10, data: hoje }, "zz");

    const minhas = (filtro) => listarContasAPagar({ busca: "ZZ PAG Lista", porPagina: 200, ...filtro }, { hoje });
    const todas = (await minhas({ situacao: "todas" })).contas;
    conferir("todas", todas.length, n + 1);
    const aberta = (c) => ["ABERTA", "PARCIAL"].includes(c.status);
    const PELA_SITUACAO = {
      abertas: aberta,
      atrasadas: (c) => c.situacao.chave === "ATRASADA",
      hoje: (c) => c.situacao.chave === "VENCE_HOJE",
      seteDias: (c) => aberta(c) && c.situacao.dias < 0 && c.situacao.dias >= -7,
      // R21: a vencida e a de hoje tambem esperam o valor, embora a coluna diga primeiro o vencimento.
      aConfirmar: (c) => aberta(c) && c.valorAConfirmar,
      pedemAtencao: (c) => c.aviso !== null && c.status !== "CANCELADA" && (c.status !== "QUITADA" || ["pedidoMudou", "pedirDevolucao", "parcelaSobrou"].includes(c.aviso.tipo)),
      pagasNoMes: (c) => c.valorPago === 10,
      pagas: (c) => c.situacao.chave === "PAGA",
      naFatura: (c) => c.situacao.chave === "NA_FATURA",
      canceladas: (c) => c.situacao.chave === "CANCELADA",
      todas: () => true,
    };
    conferir("as situações do filtro", Object.keys(SITUACOES_DA_LISTA), Object.keys(PELA_SITUACAO));
    const numeros = (contas) => contas.map((c) => c.numero).sort((a, b) => a - b);
    for (const [situacao, serve] of Object.entries(PELA_SITUACAO)) {
      const { contas, total } = await minhas({ situacao });
      const esperadas = numeros(todas.filter(serve));
      conferir(`filtro ${situacao} traz as contas certas`, [numeros(contas), total, esperadas.length > 0], [esperadas, esperadas.length, true]);
    }
    const queAtentam = (await minhas({ situacao: "pedemAtencao" })).contas.map((c) => c.id);
    conferir("R35: a paga só pede atenção com aviso que ainda se resolve; a aberta, com qualquer um", [
      pedem.filter((c) => !queAtentam.includes(c.id)).map((c) => [c.status, c.aviso.tipo]),
      naoPedem.filter((c) => queAtentam.includes(c.id)).map((c) => c.aviso.tipo),
    ], [[], []]);
    conferir("R35: a contagem é a da lista", await contarContasPedindoAtencao(), (await listarContasAPagar({ situacao: "pedemAtencao" }, { hoje })).total);
    conferir("sem situação, em aberto", (await minhas()).total, (await minhas({ situacao: "abertas" })).total);
    conferir("situação e origem desconhecidas não abrem um filtro qualquer", (await minhas({ situacao: "constructor", origem: "constructor" })).total, (await minhas()).total);
    for (const [origem, { origens }] of Object.entries(ORIGENS_DA_LISTA)) {
      const { contas } = await minhas({ situacao: "todas", origem });
      conferir(`botão de filtro ${origem}`, numeros(contas), numeros(todas.filter((c) => !origens || origens.includes(c.origem))));
      const resumo = await resumoDasContasAPagar({ origem }, { hoje });
      const quantas = {};
      for (const [chave, situacao] of [["atrasadas", "atrasadas"], ["hoje", "hoje"], ["seteDias", "seteDias"], ["aPagar", "abertas"], ["pagoNoMes", "pagasNoMes"], ["pedemAtencao", "pedemAtencao"]]) {
        quantas[chave] = (await listarContasAPagar({ origem, situacao }, { hoje })).total;
      }
      conferir(`os números de ${origem} batem com a lista`, Object.fromEntries(Object.entries(resumo).map(([chave, { n: quantos }]) => [chave, quantos])), quantas);
    }
    conferir("os botões de filtro", Object.fromEntries(Object.entries(ORIGENS_DA_LISTA).map(([chave, { origens }]) => [chave, origens])), {
      todas: null, fornecedores: ["COMPRA"], sites: ["SITE"], cartoes: ["FATURA"], fixas: ["MODELO"], outras: ["MANUAL", "FRETE", "BLING"],
    });

    // Busca
    const achadas = async (busca, mais) => (await listarContasAPagar({ busca, porPagina: 200, ...mais }, { hoje })).contas.map((c) => c.id);
    conferir("busca por CP- e pelo número", [await achadas(`CP-${String(deCompra.numero).padStart(4, "0")}`), (await achadas(String(deCompra.numero))).includes(deCompra.id)], [[deCompra.id], true]);
    conferir("o código acha a conta fora do filtro aberto", await achadas(`cp ${doPedido.numero}`, { origem: "cartoes", situacao: "pagas" }), [doPedido.id]);
    conferir("busca por PC- acha as contas do pedido", await achadas(`PC-${pedido.numero}`), [doPedido.id]);
    conferir("busca por documento, com % como letra", await achadas("50% zz"), [deCompra.id]);
    conferir("busca por descrição, dentro do fornecedor", [(await achadas("peças")).includes(deCompra.id), await achadas("peças", { fornecedorId: fornecedor.id })], [true, []]);
    conferir("número de 16 dígitos não derruba a busca", await achadas("9999999999999999"), []);
    conferir("período de vencimento", (await minhas({ situacao: "todas", de: somarDias(hoje, 7), ate: somarDias(hoje, 8) })).total, 6);
    conferir("por pedido, por fornecedor e por categoria", [
      (await listarContasAPagar({ pedidoDeCompraId: pedido.id }, { hoje })).total,
      (await listarContasAPagar({ fornecedorId: fornecedor.id }, { hoje })).total,
      (await minhas({ categoriaId: "servicos" })).total,
    ], [1, 1, 1]);

    // Ordem e paginas
    const emOrdem = (lista, valor) => lista.every((c, i) => i === 0 || valor(lista[i - 1]) >= valor(c));
    conferir("ordenar por valor desc", emOrdem((await minhas({ situacao: "todas", ordenar: "valor", direcao: "desc" })).contas, (c) => c.valor), true);
    conferir("ordenar por falta desc", emOrdem((await minhas({ situacao: "todas", ordenar: "falta", direcao: "desc" })).contas, (c) => c.falta), true);
    conferir("ordenar por situação começa pelas atrasadas", (await minhas({ situacao: "todas", ordenar: "situacao" })).contas.slice(0, 4).map((c) => c.situacao.chave), ["ATRASADA", "ATRASADA", "ATRASADA", "VENCE_HOJE"]);
    for (const ordenar of ["credor", "categoria", "falta"]) {
      const paginas = [];
      for (let pagina = 1; pagina <= Math.ceil(todas.length / 7); pagina += 1) paginas.push(...(await minhas({ situacao: "todas", ordenar, pagina, porPagina: 7 })).contas);
      conferir(`páginas por ${ordenar} sem repetir nem pular`, numeros(paginas), numeros(todas));
    }

    // Categorias
    const categoria = await salvarCategoria({ nome: " ZZ PAG Categoria " });
    conferir("criar categoria", [categoria.ok, categoria.categoria?.nome, categoria.categoria?.ativa], [true, "ZZ PAG Categoria", true]);
    conferir("nome repetido, em qualquer caixa", [await salvarCategoria({ nome: "zz pag categoria" }), await salvarCategoria({ id: "outras", nome: "ZZ PAG Categoria" })], Array(2).fill({ ok: false, erro: "Já existe uma categoria com este nome." }));
    conferir("nome vazio", (await salvarCategoria({ nome: " " })).erro, "Informe o nome da categoria.");
    conferir("categoria que não existe", (await salvarCategoria({ id: "zz-nao-existe", nome: "ZZ PAG X" })).erro, "Categoria não encontrada.");
    for (const id of ["mercadoria", "frete", "taxas", "outras"]) {
      conferir(`${id} não desativa`, await salvarCategoria({ id, ativa: false }), { ok: false, erro: "Esta categoria é usada pelas contas automáticas." });
    }
    const id = categoria.categoria.id;
    conferir("desativar", (await salvarCategoria({ id, ativa: false })).categoria?.ativa, false);
    conferir("só as ativas", [(await listarCategorias({ soAtivas: true })).some((c) => c.id === id), (await listarCategorias()).some((c) => c.id === id)], [false, true]);
    conferir("conta nova não entra em categoria desativada", (await criarContasAPagarManuais({ ...digitada, categoriaId: id }, "zz")).erro, "A categoria ZZ PAG Categoria está desativada.");

    // Configuração
    const corteDeAntes = (await lerConfigDoAPagar()).desde;
    try {
      conferir("gravar o corte", [(await salvarConfigDoAPagar({ desde: "2026-12-01" })).config.desde, (await lerConfigDoAPagar()).desde], ["2026-12-01", "2026-12-01"]);
      conferir("corte inválido", [await salvarConfigDoAPagar({ desde: "2026-02-30" }), (await lerConfigDoAPagar()).desde], [{ ok: false, erro: "Informe uma data válida." }, "2026-12-01"]);
      await salvarConfigDoAPagar({});
      conferir("campo ausente não limpa", (await lerConfigDoAPagar()).desde, "2026-12-01");
      conferir("limpar o corte", [(await salvarConfigDoAPagar({ desde: null })).config.desde, (await lerConfigDoAPagar()).desde], [null, null]);
    } finally {
      await salvarConfigDoAPagar({ desde: corteDeAntes });
    }
    conferir("caminho da lista", CAMINHO_DA_LISTA_A_PAGAR, "/financeiro/pagar");
  }
  // -------------------------------------------------------------------------
  // Anexos
  // -------------------------------------------------------------------------
  {
    const {
      RAIZ_A_PAGAR, anexarNaContaAPagar, excluirAnexoDaContaAPagar, caminhoDoAnexoAPagar, anexosDoPedidoDeCompra,
    } = await import("../src/lib/financeiro/pagar/arquivos.js");
    const { criarContasAPagarManuais, cancelarContaAPagar, lerContaAPagar } = await import("../src/lib/financeiro/pagar/banco.js");
    const { pagarConta } = await import("../src/lib/financeiro/pagar/pagamento.js");
    const { hojeEmSaoPaulo } = await import("../src/lib/propostas/regras.js");

    conferir("pasta dos anexos", RAIZ_A_PAGAR, PASTA_DOS_ANEXOS);
    const PDF = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");
    const pdf = (mais) => ({ bytes: PDF, nomeOriginal: "boleto ZZ.pdf", tipo: "BOLETO", ...mais });
    const nova = async () => (await criarContasAPagarManuais({ nome: "ZZ PAG Anexos", categoriaId: "outras", valor: 10, primeiroVencimento: "2027-01-10" }, "zz")).contas[0];
    const arquivosDaConta = (id) => readdir(path.join(PASTA_DOS_ANEXOS, id)).catch(() => []);
    const linhas = (contaId) => prisma.anexoDeContaAPagar.findMany({ where: { contaId }, orderBy: { enviadoEm: "asc" } });

    const aberta = await nova();
    const quitada = await nova();
    await pagarConta(quitada.id, { valor: 10, data: hojeEmSaoPaulo() }, "zz");
    const cancelada = await nova();
    await cancelarContaAPagar(cancelada.id, "teste ZZ", "zz");
    conferir("as três situações", (await Promise.all([aberta, quitada, cancelada].map((c) => lerContaAPagar(c.id)))).map((c) => c.status), ["ABERTA", "QUITADA", "CANCELADA"]);
    for (const [rotulo, conta] of [["aberta", aberta], ["quitada", quitada], ["cancelada", cancelada]]) {
      const feito = await anexarNaContaAPagar(conta.id, pdf(), "zz");
      conferir(`anexa em conta ${rotulo}`, [feito.ok, feito.anexo?.tipo, feito.anexo?.nomeOriginal, feito.anexo?.enviadoPor, (await arquivosDaConta(conta.id)).length], [true, "BOLETO", "boleto ZZ.pdf", "zz", 1]);
    }

    const [linha] = await linhas(aberta.id);
    conferir("nome gerado no disco, dentro da pasta da conta", [/^[0-9a-f]{32}\.pdf$/.test(linha.arquivo), caminhoDoAnexoAPagar(linha)], [true, path.join(PASTA_DOS_ANEXOS, aberta.id, linha.arquivo)]);
    conferir("os bytes gravados são os enviados", (await readFile(caminhoDoAnexoAPagar(linha))).equals(PDF), true);

    for (const tipo of ["NOTA_FISCAL", "COMPROVANTE", "OUTRO"]) {
      conferir(`tipo ${tipo} aceito`, (await anexarNaContaAPagar(aberta.id, pdf({ tipo }), "zz")).anexo?.tipo, tipo);
    }
    conferir("lerContaAPagar traz os anexos", (await lerContaAPagar(aberta.id)).anexos.map((a) => a.tipo), ["BOLETO", "NOTA_FISCAL", "COMPROVANTE", "OUTRO"]);
    conferir("quinto tipo recusado", await anexarNaContaAPagar(aberta.id, pdf({ tipo: "CONTRATO" }), "zz"), { ok: false, erro: "Escolha o tipo do anexo." });
    conferir("sem arquivo", await anexarNaContaAPagar(aberta.id, pdf({ bytes: Buffer.alloc(0) }), "zz"), { ok: false, erro: "Nenhum arquivo enviado." });
    const recusaDeFormato = { ok: false, erro: "Envie o anexo em PDF, JPG ou PNG." };
    conferir(".pdf com bytes de texto", await anexarNaContaAPagar(aberta.id, pdf({ bytes: Buffer.from("isto é texto") }), "zz"), recusaDeFormato);
    conferir("planilha (zip) não entra", await anexarNaContaAPagar(aberta.id, pdf({ bytes: Buffer.from([0x50, 0x4b, 0x03, 0x04, 0]), nomeOriginal: "x.xlsx" }), "zz"), recusaDeFormato);
    const grande = Buffer.concat([PDF, Buffer.alloc(20 * 1024 * 1024)]);
    conferir("acima de 20 MB", (await anexarNaContaAPagar(aberta.id, pdf({ bytes: grande }), "zz")).erro?.includes("o limite é 20 MB"), true);
    conferir("conta que não existe não ganha pasta", [await anexarNaContaAPagar("zznaoexiste0000", pdf(), "zz"), existsSync(path.join(PASTA_DOS_ANEXOS, "zznaoexiste0000"))], [{ ok: false, erro: "Conta não encontrada." }, false]);
    conferir("recusados não gravam nada", [(await linhas(aberta.id)).length, (await arquivosDaConta(aberta.id)).length], [4, 4]);

    const esperta = await anexarNaContaAPagar(aberta.id, pdf({ nomeOriginal: "../../.env" }), "zz");
    const gravada = (await linhas(aberta.id)).find((a) => a.id === esperta.anexo?.id);
    conferir("nome ../../.env não escapa da pasta", [esperta.ok, gravada && path.dirname(caminhoDoAnexoAPagar(gravada))], [true, path.join(PASTA_DOS_ANEXOS, aberta.id)]);
    const invalido = (anexo) => { try { caminhoDoAnexoAPagar(anexo); return false; } catch { return true; } };
    conferir("caminho de fora recusado", [
      invalido({ contaId: aberta.id, arquivo: "../../.env" }),
      invalido({ contaId: "../..", arquivo: linha.arquivo }),
      invalido({}),
    ], [true, true, true]);

    // Um login que o banco recusa faz a linha falhar depois de o arquivo ja estar no disco.
    const antes = (await arquivosDaConta(aberta.id)).length;
    const falhou = await anexarNaContaAPagar(aberta.id, pdf(), 123).then(() => false, () => true);
    conferir("linha que não grava não deixa arquivo", [falhou, (await arquivosDaConta(aberta.id)).length], [true, antes]);

    conferir("excluir apaga a linha e o arquivo", [await excluirAnexoDaContaAPagar(linha.id, "zz"), (await linhas(aberta.id)).some((a) => a.id === linha.id), existsSync(caminhoDoAnexoAPagar(linha))], [{ ok: true }, false, false]);
    conferir("excluir de novo", await excluirAnexoDaContaAPagar(linha.id, "zz"), { ok: false, erro: "Anexo não encontrado." });
    conferir("sem id", await excluirAnexoDaContaAPagar(undefined, "zz"), { ok: false, erro: "Anexo não encontrado." });
    const [sumida] = await linhas(aberta.id);
    await rm(caminhoDoAnexoAPagar(sumida));
    conferir("arquivo já sumido: a linha sai assim mesmo", [await excluirAnexoDaContaAPagar(sumida.id, "zz"), (await linhas(aberta.id)).some((a) => a.id === sumida.id)], [{ ok: true }, false]);

    await prisma.anexoDeContaAPagar.createMany({ data: Array.from({ length: 19 }, () => ({ contaId: quitada.id, tipo: "OUTRO", arquivo: `${"0".repeat(32)}.pdf`, nomeOriginal: "zz.pdf" })) });
    conferir("no máximo 20 por conta", [await anexarNaContaAPagar(quitada.id, pdf(), "zz"), (await arquivosDaConta(quitada.id)).length], [{ ok: false, erro: "Esta conta já tem 20 anexos." }, 1]);

    // Os anexos que ja moram no pedido de compra
    const fornecedor = await prisma.fornecedor.create({ data: { nome: "ZZ Pag Anexos" } });
    const { _max } = await prisma.pedidoDeCompra.aggregate({ _max: { numero: true } });
    const pedido = await prisma.pedidoDeCompra.create({ data: { numero: (_max.numero ?? 0) + 1, fornecedorId: fornecedor.id } });
    conferir("pedido sem anexo", await anexosDoPedidoDeCompra(pedido.id), []);
    const comprovante = await prisma.comprovanteDePagamentoCompra.create({ data: { pedidoId: pedido.id, arquivo: `${"a".repeat(32)}.pdf`, nomeOriginal: "pix ZZ.pdf" } });
    conferir("o comprovante do pedido", await anexosDoPedidoDeCompra(pedido.id), [{ tipo: "COMPROVANTE", nomeOriginal: "pix ZZ.pdf", url: `/api/compras/${pedido.id}/comprovantes/${comprovante.id}` }]);
    const nota = await prisma.notaFiscalCompra.create({ data: { pedidoId: pedido.id, arquivo: `${"b".repeat(32)}.xml` } });
    conferir("a nota do pedido, sem nome real usa o do disco", (await anexosDoPedidoDeCompra(pedido.id))[1], { tipo: "NOTA_FISCAL", nomeOriginal: nota.arquivo, url: `/api/compras/${pedido.id}/notas/${nota.id}` });
    conferir("sem pedido não traz os de todos", [await anexosDoPedidoDeCompra(null), await anexosDoPedidoDeCompra(undefined)], [[], []]);
  }

  // -------------------------------------------------------------------------
  // Fornecedor: forma, prazos e categoria pela ação do cadastro
  // -------------------------------------------------------------------------
  {
    const { workAsyncStorage } = await import("next/dist/server/app-render/work-async-storage.external.js");
    const noNext = (trabalho) => workAsyncStorage.run({ route: "/teste-pagar", incrementalCache: {} }, trabalho);
    const { salvarParceiro } = await import("../src/app/cadastros/acoes.js");
    const salvar = (slug, id, campos) => {
      const dados = new FormData();
      for (const [campo, valor] of Object.entries({ nome: "ZZ Pag Cadastro", estrangeiro: "on", ativo: "on", ...campos })) dados.set(campo, valor);
      return noNext(() => salvarParceiro(slug, id, null, dados));
    };
    const lido = (id) => prisma.fornecedor.findUnique({ where: { id }, select: { formaDePagamentoPadrao: true, prazosDePagamento: true, categoriaDeDespesaId: true, condicoesPagamento: true } });
    const cheio = { formaDePagamentoPadrao: "BOLETO", prazosDePagamento: "42, 28/35", categoriaDeDespesaId: "insumos", condicoesPagamento: "a combinar" };

    const novo = await salvar("fornecedores", null, cheio);
    conferir("fornecedor: grava os três campos e o texto livre fica", [novo.ok, novo.ok && (await lido(novo.id))], [true, { formaDePagamentoPadrao: "BOLETO", prazosDePagamento: [28, 35, 42], categoriaDeDespesaId: "insumos", condicoesPagamento: "a combinar" }]);
    conferir(
      "fornecedor: recusas em cada campo",
      [
        await salvar("fornecedores", novo.id, { ...cheio, prazosDePagamento: "abc" }),
        await salvar("fornecedores", novo.id, { ...cheio, formaDePagamentoPadrao: "CHEQUE" }),
        await salvar("fornecedores", novo.id, { ...cheio, categoriaDeDespesaId: "nao-existe" }),
      ],
      [
        { ok: false, erros: { prazosDePagamento: "Prazos: use dias separados por barra, como 28/35/42." } },
        { ok: false, erros: { formaDePagamentoPadrao: "Escolha Pix, Boleto ou Cartão." } },
        { ok: false, erros: { categoriaDeDespesaId: "Escolha uma categoria ativa." } },
      ],
    );
    const parada = await prisma.categoriaDeDespesa.create({ data: { nome: "ZZ PAG Parada", ativa: false, ordem: 999 } });
    conferir("fornecedor: categoria desativada não entra", (await salvar("fornecedores", novo.id, { ...cheio, categoriaDeDespesaId: parada.id })).ok, false);
    await prisma.fornecedor.update({ where: { id: novo.id }, data: { categoriaDeDespesaId: parada.id } });
    conferir("fornecedor: a desativada que ele já tinha fica", [(await salvar("fornecedores", novo.id, { ...cheio, categoriaDeDespesaId: parada.id })).ok, (await lido(novo.id)).categoriaDeDespesaId === parada.id], [true, true]);
    conferir("fornecedor: esvaziar limpa os três", [(await salvar("fornecedores", novo.id, { formaDePagamentoPadrao: "", prazosDePagamento: "", categoriaDeDespesaId: "" })).ok, await lido(novo.id)], [true, { formaDePagamentoPadrao: null, prazosDePagamento: [], categoriaDeDespesaId: null, condicoesPagamento: null }]);

    const concorrente = await salvar("concorrentes", null, { ...cheio, prazosDePagamento: "abc" });
    conferir("concorrente: os três são ignorados", concorrente.ok, true);
    await prisma.concorrente.deleteMany({ where: { nome: "ZZ Pag Cadastro" } });
  }

  // -------------------------------------------------------------------------
  // Fatura: banco
  // -------------------------------------------------------------------------
  {
    const { porNaFatura } = await import("../src/lib/financeiro/pagar/fatura.js");
    const { tirarContaDaFatura, devolverContaAFatura, ajustarFatura, excluirAjusteDaFatura } = await import("../src/lib/financeiro/pagar/faturaAcoes.js");
    const { comprasDaFatura } = await import("../src/lib/financeiro/pagar/comprasDaFatura.js");
    const { cancelarContaAPagar, editarContaAPagar, lerContaAPagar, reabrirContaAPagar, resumoDasContasAPagar } = await import("../src/lib/financeiro/pagar/banco.js");
    const { pagarConta, pagarContas, desfazerPagamento } = await import("../src/lib/financeiro/pagar/pagamento.js");
    const { avisoDasContasAPagar } = await import("../src/lib/financeiro/pagar/avisos.js");
    const { hojeEmSaoPaulo } = await import("../src/lib/propostas/regras.js");

    const hoje = hojeEmSaoPaulo();
    const cartao = await prisma.cartaoDeCredito.create({ data: { nome: "ZZ PAG Azul", diaDoFechamento: 25, diaDoVencimento: 5, ordem: 900 } });
    const ler = (id) => prisma.contaAPagar.findUniqueOrThrow({ where: { id } });
    const compra = (valor, nome = "ZZ PAG Compra") => {
      const vencimento = new Date("2031-03-10T00:00:00Z");
      return prisma.contaAPagar.create({ data: { origem: "MANUAL", nomeDoCredor: nome, categoriaId: "mercadoria", valor, vencimento, vencimentoOriginal: vencimento } });
    };
    const por = (conta, dia = "2031-03-10") => prisma.$transaction((tx) => porNaFatura(tx, conta.id, { cartaoId: cartao.id, dia }));
    const pagar = (conta, valor) => pagarConta(conta.id, { valor, data: hoje }, "teste");
    const faturas = () => prisma.contaAPagar.findMany({ where: { cartaoId: cartao.id, origem: "FATURA", status: { not: "CANCELADA" } }, orderBy: { mesDaFatura: "asc" } });

    const resumoAntes = await resumoDasContasAPagar();
    const tres = [await compra(100), await compra(50.1), await compra(20.2)];
    for (const conta of tres) await por(conta);
    let [fatura, outra] = await faturas();
    conferir(
      "fatura: tres compras, uma fatura com a soma",
      [outra, fatura.nomeDoCredor, Number(fatura.valor), fatura.descricao, fatura.status, fatura.categoriaId, fatura.mesDaFatura, fatura.vencimento.toISOString().slice(0, 10)],
      [undefined, "ZZ PAG Azul", 170.3, "Fatura abr/2031 · 3 compras", "ABERTA", "outras", "2031-04", "2031-04-05"],
    );
    conferir("fatura: as compras ficam nela", (await Promise.all(tres.map(({ id }) => ler(id)))).map((c) => [c.status, c.faturaId === fatura.id, c.mesDaFatura]), Array(3).fill(["NA_FATURA", true, "2031-04"]));
    const resumo = await resumoDasContasAPagar();
    conferir(
      "fatura: o topo soma uma conta so, sem dobrar",
      [resumo.aPagar.n - resumoAntes.aPagar.n, Math.round((resumo.aPagar.valor - resumoAntes.aPagar.valor) * 100)],
      [1, 17030],
    );
    const zerada = await prisma.contaAPagar.create({ data: { origem: "FATURA", nomeDoCredor: "ZZ PAG Zerada", categoriaId: "outras", valor: 0, vencimento: new Date("2031-04-05"), vencimentoOriginal: new Date("2031-04-05") } });
    const aviso = await avisoDasContasAPagar({ agora: Date.parse("2031-04-05T20:00:00Z") });
    await prisma.contaAPagar.delete({ where: { id: zerada.id } });
    conferir("aviso: a fatura sem nada a pagar fica de fora", aviso.contas.some((c) => c.nome === "ZZ PAG Zerada"), false);
    conferir("fatura: o Telegram avisa a fatura e nao as compras", aviso.contas.filter(({ nome }) => ["ZZ PAG Azul", "ZZ PAG Compra"].includes(nome)).map(({ nome, valor }) => [nome, valor]), [["ZZ PAG Azul", 170.3]]);

    conferir("fatura: a compra de dentro nao se paga sozinha", (await pagar(tres[0], 100)).erro, "Esta conta é paga pela fatura do cartão.");
    conferir("fatura: nem no lote", (await pagarContas([tres[0].id], { data: hoje }, "teste")).erro, "Esta conta é paga pela fatura do cartão.");
    conferir("fatura: com compra dentro nao se cancela", (await cancelarContaAPagar(fatura.id, "teste do ZZ", "teste")).erro, "Esvazie a fatura antes de cancelar.");
    conferir("fatura: o valor dela nao se digita", (await editarContaAPagar(fatura.id, { valor: 5 }, "teste")).erro, "O valor da fatura é a soma das compras.");
    await editarContaAPagar(tres[1].id, { valor: 60.1 }, "teste");
    conferir("fatura: mudar o valor da compra refaz a soma", Number((await ler(fatura.id)).valor), 180.3);

    const parcial = await pagar(fatura, 80.3);
    conferir("fatura: paga em parte, as compras seguem nela", [parcial.conta.status, (await ler(tres[0].id)).status], ["PARCIAL", "NA_FATURA"]);
    const quarta = await compra(19.7);
    await por(quarta);
    fatura = await ler(fatura.id);
    conferir("fatura: paga em parte ainda recebe compra", [Number(fatura.valor), fatura.status, fatura.descricao], [200, "PARCIAL", "Fatura abr/2031 · 4 compras"]);
    const resto = await pagar(fatura, 119.7);
    fatura = await ler(fatura.id);
    const dentro = await Promise.all([...tres, quarta].map(({ id }) => ler(id)));
    conferir("fatura: paga inteira paga as compras, no mesmo instante", [fatura.status, dentro.map((c) => [c.status, c.quitadaEm?.getTime() === fatura.quitadaEm.getTime()])], ["QUITADA", Array(4).fill(["QUITADA", true])]);
    conferir("fatura: a compra paga por ela nao mostra falta", (await lerContaAPagar(tres[0].id)).falta, 0);
    await editarContaAPagar(tres[0].id, { observacoes: "nota" }, "teste");
    conferir("fatura: anotar na compra paga nao a reabre", (await ler(tres[0].id)).status, "QUITADA");
    conferir("fatura: o valor da compra paga por ela nao muda", (await editarContaAPagar(tres[0].id, { valor: 1 }, "teste")).erro, "A fatura desta compra já está paga.");
    conferir("fatura: nem ela se cancela", (await cancelarContaAPagar(tres[0].id, "teste do ZZ", "teste")).erro, "A fatura já está paga.");
    conferir("fatura: nem sai dela", (await tirarContaDaFatura(tres[0].id)).erro, "A fatura já está paga.");

    const quinta = await compra(33);
    const naSeguinte = await por(quinta);
    const texto = "A fatura de abr/2031 já estava paga: entrou na de mai/2031.";
    conferir("fatura: a paga nao recebe, a compra vai para a seguinte", [naSeguinte.mesDaFatura, naSeguinte.aviso?.tipo, naSeguinte.aviso?.texto, (await ler(quinta.id)).aviso?.tipo], ["2031-05", "faturaJaPaga", texto, "faturaJaPaga"]);
    conferir("fatura: a paga fica com o valor que tinha", [(await faturas()).map((f) => [f.mesDaFatura, Number(f.valor), f.status])], [[["2031-04", 200, "QUITADA"], ["2031-05", 33, "ABERTA"]]]);

    await desfazerPagamento(resto.pagamento.id, "teste");
    conferir("fatura: desfazer devolve as compras a ela", (await Promise.all([fatura, ...tres].map(({ id }) => ler(id)))).map((c) => [c.status, c.quitadaEm]), [["PARCIAL", null], ...Array(3).fill(["NA_FATURA", null])]);

    // Tirar e devolver
    const tirada = await tirarContaDaFatura(quinta.id);
    const vazia = await ler(naSeguinte.faturaId);
    conferir("fatura: tirar a ultima compra cancela a fatura", [tirada.conta.status, tirada.conta.vencimento, vazia.status, vazia.canceladaAMao], ["ABERTA", "2031-03-10", "CANCELADA", false]);
    conferir("fatura: devolver poe na do mesmo mes, numa fatura nova", [(await devolverContaAFatura(quinta.id)).ok, (await ler(quinta.id)).mesDaFatura, (await ler(quinta.id)).faturaId !== vazia.id], [true, "2031-05", true]);
    conferir("fatura: devolver quem ja esta nela", (await devolverContaAFatura(quinta.id)).erro, "A conta não foi tirada de uma fatura.");
    await tirarContaDaFatura(quarta.id);
    conferir("fatura: tirar uma refaz a soma", [Number((await ler(fatura.id)).valor), (await ler(fatura.id)).descricao], [180.3, "Fatura abr/2031 · 3 compras"]);

    // Cancelar e reabrir uma compra de dentro
    await cancelarContaAPagar(tres[2].id, "compra desfeita", "teste");
    conferir("fatura: a compra cancelada sai dela", [(await lerContaAPagar(tres[2].id)).status, (await lerContaAPagar(tres[2].id)).fatura, Number((await ler(fatura.id)).valor)], ["CANCELADA", null, 160.1]);
    await reabrirContaAPagar(tres[2].id, "teste");
    conferir("fatura: reaberta, volta para ela", [(await ler(tres[2].id)).status, Number((await ler(fatura.id)).valor)], ["NA_FATURA", 180.3]);

    // Ajuste
    conferir("ajuste: sem descricao e recusado", (await ajustarFatura(fatura.id, { descricao: "", valor: 1 }, "teste")).ok, false);
    const ajuste = await ajustarFatura(fatura.id, { descricao: "Estorno", valor: -10 }, "teste");
    conferir("ajuste: o negativo abate e nao conta como compra", [Number((await ler(fatura.id)).valor), (await ler(fatura.id)).descricao, (await ler(ajuste.ajusteId)).categoriaId], [170.3, "Fatura abr/2031 · 3 compras", "taxas"]);
    conferir("ajuste: nao se tira nem se cancela, exclui-se", [(await tirarContaDaFatura(ajuste.ajusteId)).erro, (await cancelarContaAPagar(ajuste.ajusteId, "teste do ZZ", "teste")).erro], Array(2).fill("Ajuste não sai da fatura: exclua o ajuste."));
    conferir("fatura: a lista das compras dela", (await comprasDaFatura(fatura.id)).map((c) => [c.descricao, c.valor, c.ajuste]), [[null, 100, false], [null, 60.1, false], [null, 20.2, false], ["Estorno", -10, true]]);
    await excluirAjusteDaFatura(ajuste.ajusteId);
    conferir("ajuste: excluir devolve a soma", [Number((await ler(fatura.id)).valor), await prisma.contaAPagar.count({ where: { id: ajuste.ajusteId } })], [180.3, 0]);
    conferir("ajuste: excluir so vale para ajuste", (await excluirAjusteDaFatura(tres[0].id)).erro, "Só o ajuste pode ser excluído.");

    // Credito do tamanho da compra: nada foi pago, entao ela segue aberta para as proximas.
    const [, maio] = await faturas();
    const credito = await ajustarFatura(maio.id, { descricao: "Credito", valor: -33 }, "teste");
    conferir("fatura zerada por credito nao vira paga", [(await ler(maio.id)).status, (await ler(quinta.id)).status], ["ABERTA", "NA_FATURA"]);
    await excluirAjusteDaFatura(credito.ajusteId);

    // Pago mais do que sobrou nela
    await tirarContaDaFatura(tres[1].id);
    await tirarContaDaFatura(tres[0].id);
    fatura = await ler(fatura.id);
    conferir("fatura: paga alem do que sobrou avisa", [fatura.status, fatura.aviso?.tipo, (await ler(tres[2].id)).status], ["QUITADA", "faturaPagaAMais", "QUITADA"]);
    await desfazerPagamento(parcial.pagamento.id, "teste");
    fatura = await ler(fatura.id);
    conferir("fatura: desfeito o pagamento, o aviso sai", [fatura.status, fatura.aviso], ["ABERTA", null]);
    const vinte = await pagar(fatura, 5);
    await tirarContaDaFatura(tres[2].id);
    fatura = await ler(fatura.id);
    conferir("fatura: sem compra e com pagamento fica, com aviso", [fatura.status !== "CANCELADA", fatura.aviso?.tipo], [true, "faturaVazia"]);
    await desfazerPagamento(vinte.pagamento.id, "teste");
    conferir("fatura: sem compra e sem pagamento, some", (await ler(fatura.id)).status, "CANCELADA");

    // Duas compras ao mesmo tempo
    const juntas = [await compra(1.1), await compra(2.2), await compra(3.3)];
    await Promise.all(juntas.map((conta) => por(conta, "2032-01-10")));
    const doMes = (await faturas()).filter((f) => f.mesDaFatura === "2032-02");
    conferir("fatura: entradas ao mesmo tempo, uma fatura e a soma certa", doMes.map((f) => [Number(f.valor), f.descricao]), [[6.6, "Fatura fev/2032 · 3 compras"]]);
    // Pagar a fatura enquanto outra compra entra: ou ela entra antes (e a fatura fica devendo) ou vai para a seguinte.
    const atrasada = await compra(9);
    await Promise.all([pagar(doMes[0], 6.6), por(atrasada, "2032-01-10")]);
    const [doPagamento, daAtrasada] = [await ler(doMes[0].id), await ler(atrasada.id)];
    conferir(
      "fatura: pagar e receber compra ao mesmo tempo fecha a conta",
      daAtrasada.faturaId === doPagamento.id ? [Number(doPagamento.valor), doPagamento.status] : [Number(doPagamento.valor), doPagamento.status, daAtrasada.mesDaFatura],
      daAtrasada.faturaId === doPagamento.id ? [15.6, "PARCIAL"] : [6.6, "QUITADA", "2032-03"],
    );
    const comPagamento = await compra(10);
    await pagar(comPagamento, 4);
    conferir("fatura: conta ja paga em parte nao entra", (await por(comPagamento)).erro, "A conta já tem pagamento: desfaça antes de pôr na fatura.");
  }

  // -------------------------------------------------------------------------
  // Cartões e padrão dos sites
  // -------------------------------------------------------------------------
  {
    const { listarCartoes, salvarCartao, salvarPadraoDoSite } = await import("../src/lib/financeiro/pagar/cartoes.js");
    const { lerConfigDoAPagar } = await import("../src/lib/financeiro/pagar/banco.js");
    const { prisma: banco } = await import("../src/lib/db.js");
    const antes = await lerConfigDoAPagar();
    const novo = { nome: " ZZ PAG Roxo ", diaDoFechamento: 28, diaDoVencimento: 5 };

    const { cartao } = await salvarCartao(novo);
    conferir("cartão: criar", { ...cartao, id: null, ordem: null }, { id: null, nome: "ZZ PAG Roxo", diaDoFechamento: 28, diaDoVencimento: 5, ativo: true, ordem: null });
    conferir("cartão: nome repetido, com outra caixa", (await salvarCartao({ ...novo, nome: "zz pag roxo" })).erros, { nome: "Já existe um cartão com este nome." });
    conferir("cartão: sem nome", (await salvarCartao({ ...novo, nome: " " })).erro, "Informe o nome do cartão.");
    const comDias = await salvarCartao({ nome: "ZZ PAG Dias", diaDoFechamento: 0, diaDoVencimento: 32 });
    conferir("cartão: dia 0 e dia 32", [comDias.ok, Object.keys(comDias.erros)], [false, ["diaDoFechamento", "diaDoVencimento"]]);
    conferir("cartão: o que não existe", (await salvarCartao({ id: "zz-nada", ...novo, nome: "ZZ PAG Nada" })).erro, "Cartão não encontrado.");
    conferir("cartão: mudar só um campo", [(await salvarCartao({ id: cartao.id, diaDoFechamento: 20 })).cartao.diaDoFechamento, (await listarCartoes()).find((c) => c.id === cartao.id).nome], [20, "ZZ PAG Roxo"]);

    const dia = new Date("2031-03-05T00:00:00Z");
    const fatura = await banco.contaAPagar.create({ data: { origem: "FATURA", nomeDoCredor: "ZZ PAG Roxo", categoriaId: "outras", cartaoId: cartao.id, mesDaFatura: "2031-03", valor: 0, vencimento: dia, vencimentoOriginal: dia } });
    await salvarCartao({ id: cartao.id, diaDoVencimento: 12 });
    conferir("cartão: mudar o dia não mexe na fatura que existe", (await banco.contaAPagar.findUniqueOrThrow({ where: { id: fatura.id } })).vencimento.toISOString().slice(0, 10), "2031-03-05");

    try {
      const salvo = await salvarPadraoDoSite("aliexpress", { forma: "CARTAO", cartaoId: cartao.id, contaBancariaId: "nubank" });
      conferir("site: padrão no cartão", [salvo.ok, salvo.config.padraoAliExpress], [true, { forma: "CARTAO", cartaoId: cartao.id, contaBancariaId: null }]);
      conferir("cartão: com padrão de site não desativa", (await salvarCartao({ id: cartao.id, ativo: false })).erro, "Este cartão é o padrão do AliExpress. Troque o padrão na aba Sites antes de desativar.");
      const noPix = await salvarPadraoDoSite("mercadoLivre", { forma: "PIX_OU_SALDO", contaBancariaId: "nubank" });
      conferir("site: pix ou saldo", noPix.config.padraoMercadoLivre, { forma: "PIX_OU_SALDO", cartaoId: null, contaBancariaId: "nubank" });
      conferir("site: a configuração traz os dois", [(await lerConfigDoAPagar()).padraoAliExpress.cartaoId === cartao.id, (await lerConfigDoAPagar()).cartoes.some((c) => c.id === cartao.id)], [true, true]);
      conferir("site: pix sem banco", (await salvarPadraoDoSite("mercadoLivre", { forma: "PIX_OU_SALDO" })).erro, "Escolha a conta bancária.");
      conferir("site: forma desconhecida", (await salvarPadraoDoSite("mercadoLivre", { forma: "FIADO" })).erro, "Escolha Cartão ou Pix ou saldo.");
      conferir("site: que não existe", (await salvarPadraoDoSite("shopee", null)).erro, "Site desconhecido.");
      conferir("site: nulo apaga", (await salvarPadraoDoSite("aliexpress", null)).config.padraoAliExpress, null);
      conferir("cartão: sem padrão desativa, mesmo com fatura aberta", (await salvarCartao({ id: cartao.id, ativo: false })).cartao.ativo, false);
      conferir("cartão: desativado sai das escolhas", [(await listarCartoes({ soAtivos: true })).some((c) => c.id === cartao.id), (await listarCartoes()).some((c) => c.id === cartao.id)], [false, true]);
      conferir("site: cartão desativado não vira padrão", (await salvarPadraoDoSite("aliexpress", { forma: "CARTAO", cartaoId: cartao.id })).erro, "Escolha um cartão ativo.");
    } finally {
      await salvarPadraoDoSite("aliexpress", antes.padraoAliExpress);
      await salvarPadraoDoSite("mercadoLivre", antes.padraoMercadoLivre);
    }
  }

  // -------------------------------------------------------------------------
  // Pedido no cartão e conta digitada no cartão
  // -------------------------------------------------------------------------
  {
    const compras = await import("../src/lib/compras/banco.js");
    const { sincronizarContasDoPedidoDeCompra } = await import("../src/lib/financeiro/pagar/doPedidoDeCompra.js");
    const { contasEsperadasDoPedidoDeCompra } = await import("../src/lib/financeiro/pagar/parcelasDoPedido.js");
    const { tirarContaDaFatura } = await import("../src/lib/financeiro/pagar/faturaAcoes.js");
    const { criarContasAPagarManuais } = await import("../src/lib/financeiro/pagar/banco.js");
    const { pagarConta, desfazerPagamento } = await import("../src/lib/financeiro/pagar/pagamento.js");
    const { hojeEmSaoPaulo } = await import("../src/lib/propostas/regras.js");
    const hoje = hojeEmSaoPaulo();
    const antes = await prisma.configDeContasAPagar.findUnique({ where: { id: "pagar" } });
    const novoCartao = (nome, diaDoFechamento = 25, ordem = 910) => prisma.cartaoDeCredito.create({ data: { nome, diaDoFechamento, diaDoVencimento: 5, ordem } });
    const [verde, preto] = [await novoCartao("ZZ PAG Verde"), await novoCartao("ZZ PAG Preto")];
    const produto = await prisma.produto.create({ data: { sku: "ZZ-PAG-CARTAO", tituloBase: "ZZ PAG Produto do cartão" } });

    const linhas = (...cartoes) => cartoes.map((cartaoId, i) => ({ dias: 30 * (i + 1), cartaoId }));
    let quantos = 0;
    const pedidoNoCartao = async (parcelas, { total = 300, enviadoEm = "2026-12-10T15:00:00Z", moedaLista } = {}) => {
      quantos += 1;
      const fornecedor = await prisma.fornecedor.create({ data: { nome: `ZZ Pag Cartao ${quantos}`, formaDePagamentoPadrao: "CARTAO", ...(moedaLista && { moedaLista }) } });
      const { pedidoId } = await compras.criarPedido(fornecedor.id);
      const item = await prisma.itemDoPedidoDeCompra.create({ data: { pedidoId, produtoId: produto.id, quantidade: 1, precoUnitario: total } });
      const salvo = await compras.salvarPedido(pedidoId, { parcelasDoPagamento: parcelas });
      if (!salvo.ok) throw new Error(salvo.erro);
      const enviar = async (dia = enviadoEm) => {
        await prisma.pedidoDeCompra.update({ where: { id: pedidoId }, data: { status: "ENVIADO", enviadoEm: new Date(dia) } });
        return sincronizarContasDoPedidoDeCompra(pedidoId);
      };
      return { id: pedidoId, item, enviar, feito: await enviar() };
    };
    const contasDe = (pedidoDeCompraId) => prisma.contaAPagar.findMany({ where: { pedidoDeCompraId, status: { not: "CANCELADA" } }, orderBy: { parcela: "asc" }, include: { cartao: true } });
    const resumo = async (id) => (await contasDe(id)).map((c) => [c.parcela, Number(c.valor), c.status, c.faturaId ? c.cartao.nome.slice(7) : null, c.faturaId ? c.mesDaFatura : null, c.aviso?.tipo ?? null]);
    const faturas = async (cartao) => (await prisma.contaAPagar.findMany({ where: { cartaoId: cartao.id, origem: "FATURA", status: { not: "CANCELADA" } }, orderBy: { mesDaFatura: "asc" } })).map((f) => [f.mesDaFatura, Number(f.valor), f.status]);
    const retrato = async () => JSON.stringify((await prisma.contaAPagar.findMany({ where: { cartaoId: { in: [verde.id, preto.id] } }, orderBy: { id: "asc" }, select: { id: true, atualizadoEm: true } })));
    const mudarTotal = async (pedido, precoUnitario) => {
      await prisma.itemDoPedidoDeCompra.update({ where: { id: pedido.item.id }, data: { precoUnitario } });
      return sincronizarContasDoPedidoDeCompra(pedido.id);
    };

    try {
      await prisma.configDeContasAPagar.update({ where: { id: "pagar" }, data: { desde: new Date("2026-12-01T00:00:00Z") } });

      const base = { origem: "RISE", status: "ENVIADO", numero: 1, enviadoEm: new Date("2026-12-10T15:00:00Z"), formaPagamento: "CARTAO", entrada: 50, itens: [{ quantidade: 1, precoUnitario: 350, ipiPercentual: 0 }] };
      const esperadas = (mais) => contasEsperadasDoPedidoDeCompra({ ...base, ...mais }, { fornecedor: {}, config: { desde: new Date("2026-12-01T00:00:00Z") } }).contas.map((c) => [c.parcela, c.cartao, c.aviso?.texto ?? null]);
      const semCartao = "Compra no cartão: escolha o cartão no pedido.";
      conferir(
        "cartão: cada linha leva o cartão e o mês dela; a entrada nunca; a linha sem cartão avisa",
        esperadas({ parcelasDoPagamento: [{ parcela: 1, dias: 30, cartaoId: "a" }, { parcela: 2, dias: 60, cartaoId: "b" }, { parcela: 3, dias: 90 }] }),
        [[0, null, null], [1, { cartaoId: "a", dia: "2026-12-10", mesesAFrente: 0 }, null], [2, { cartaoId: "b", dia: "2026-12-10", mesesAFrente: 1 }, null], [3, null, semCartao]],
      );
      conferir("cartão: sem linhas, uma parcela com o aviso", esperadas({ entrada: 0, parcelasDoPagamento: [] }), [[1, null, semCartao]]);
      conferir("cartão: noutra forma o cartão da linha não vale", esperadas({ entrada: 0, formaPagamento: "BOLETO", parcelasDoPagamento: [{ parcela: 1, dias: 30, cartaoId: "a" }] }), [[1, null, null]]);

      const { comCartaoNaLinha, formularioDoPedido, pagamentoDoFormulario } = await import("../src/components/compras/formato.js");
      const tela = [{ cartaoId: "" }, { cartaoId: "b" }, { cartaoId: "" }];
      conferir("tela: o primeiro cartão preenche as linhas em branco", comCartaoNaLinha(tela, 0, "a").map((l) => l.cartaoId), ["a", "b", "a"]);
      conferir("tela: tirar o cartão mexe só na linha", comCartaoNaLinha([{ cartaoId: "a" }, { cartaoId: "" }], 0, "").map((l) => l.cartaoId), ["", ""]);
      const doPedido = formularioDoPedido({ itens: [], parcelasDoPagamento: [{ dias: 30, cartaoId: "a" }, { dias: 60 }] });
      conferir("tela: o cartão vai e volta no Salvar", pagamentoDoFormulario(doPedido).parcelasDoPagamento.map((l) => l.cartaoId), ["a", null]);

      const p = await pedidoNoCartao(linhas(verde.id, verde.id, verde.id));
      conferir("pedido no cartão: o salvo volta com o cartão", (await compras.lerPedido(p.id)).parcelasDoPagamento.map((l) => l.cartaoId === verde.id), [true, true, true]);
      conferir("pedido no cartão: 3 parcelas em 3 faturas", await resumo(p.id), [[1, 100, "NA_FATURA", "Verde", "2027-01", null], [2, 100, "NA_FATURA", "Verde", "2027-02", null], [3, 100, "NA_FATURA", "Verde", "2027-03", null]]);
      conferir("pedido no cartão: criadas", p.feito.criadas, 3);
      const parado = await retrato();
      conferir("pedido no cartão: repetir não escreve nada", [await sincronizarContasDoPedidoDeCompra(p.id), (await retrato()) === parado], [{ criadas: 0, atualizadas: 0, canceladas: 0, encerradas: 0, avisos: 0 }, true]);

      await prisma.cartaoDeCredito.update({ where: { id: verde.id }, data: { diaDoFechamento: 5 } });
      await sincronizarContasDoPedidoDeCompra(p.id);
      conferir("pedido no cartão: mudar o fechamento não troca a fatura das parcelas", (await retrato()) === parado, true);
      await mudarTotal(p, 360);
      conferir("pedido no cartão: e o valor novo ainda chega às faturas", await faturas(verde), [["2027-01", 120, "ABERTA"], ["2027-02", 120, "ABERTA"], ["2027-03", 120, "ABERTA"]]);
      await mudarTotal(p, 300);
      await prisma.cartaoDeCredito.update({ where: { id: verde.id }, data: { diaDoFechamento: 25 } });

      await compras.salvarPedido(p.id, { parcelasDoPagamento: linhas(verde.id, preto.id, verde.id) });
      conferir("troca de cartão: sai de uma e entra na outra", [await faturas(verde), await faturas(preto)], [[["2027-01", 100, "ABERTA"], ["2027-03", 100, "ABERTA"]], [["2027-02", 100, "ABERTA"]]]);
      await compras.salvarPedido(p.id, { parcelasDoPagamento: [{ dias: 30 }, { dias: 60 }, { dias: 95 }] });
      conferir("quem não conhece o cartão não o apaga", (await resumo(p.id)).map((c) => c[3]), ["Verde", "Preto", "Verde"]);
      conferir("cartão que não existe", await compras.salvarPedido(p.id, { parcelasDoPagamento: linhas("zz", null, null) }), { ok: false, erro: "Cartão não encontrado." });

      conferir("volta a rascunho", await compras.mudarStatus(p.id, "RASCUNHO"), { ok: true });
      conferir("rascunho: contas e faturas saem", [await resumo(p.id), await faturas(verde), await faturas(preto)], [[], [], []]);
      await p.enviar();
      conferir("reenvio: renascem", (await resumo(p.id)).map((c) => c.slice(2, 5)), [["NA_FATURA", "Verde", "2027-01"], ["NA_FATURA", "Preto", "2027-02"], ["NA_FATURA", "Verde", "2027-03"]]);

      // O dono tirou a 3ª da fatura: o Salvar do pedido não a põe de volta; outro cartão, sim.
      const terceira = (await contasDe(p.id))[2];
      await tirarContaDaFatura(terceira.id);
      await sincronizarContasDoPedidoDeCompra(p.id);
      conferir("tirada à mão fica fora", (await resumo(p.id))[2], [3, 100, "ABERTA", null, null, null]);
      await compras.salvarPedido(p.id, { parcelasDoPagamento: linhas(verde.id, preto.id, null) });
      conferir("sem cartão: conta comum com aviso", (await resumo(p.id))[2], [3, 100, "ABERTA", null, null, "cartaoSemFatura"]);
      await compras.salvarPedido(p.id, { parcelasDoPagamento: linhas(verde.id, preto.id, verde.id) });
      conferir("ganhou cartão: entra, sem o aviso", (await resumo(p.id))[2], [3, 100, "NA_FATURA", "Verde", "2027-03", null]);

      // Fatura de janeiro paga
      const janeiro = await prisma.contaAPagar.findFirst({ where: { cartaoId: verde.id, origem: "FATURA", mesDaFatura: "2027-01", status: "ABERTA" } });
      const pago = await pagarConta(janeiro.id, { valor: 100, data: hoje }, "teste");
      await mudarTotal(p, 360);
      conferir("fatura paga: a paga avisa e as outras seguem o pedido", await resumo(p.id), [[1, 100, "QUITADA", "Verde", "2027-01", "pedidoMudou"], [2, 120, "NA_FATURA", "Preto", "2027-02", null], [3, 120, "NA_FATURA", "Verde", "2027-03", null]]);
      conferir("valor novo refaz a fatura", [await faturas(verde), await faturas(preto)], [[["2027-01", 100, "QUITADA"], ["2027-03", 120, "ABERTA"]], [["2027-02", 120, "ABERTA"]]]);
      const outro = await pedidoNoCartao(linhas(verde.id), { total: 40 });
      conferir("compra que cairia na fatura paga vai para a seguinte", await resumo(outro.id), [[1, 40, "NA_FATURA", "Verde", "2027-02", "faturaJaPaga"]]);
      const parado2 = await retrato();
      await sincronizarContasDoPedidoDeCompra(outro.id);
      await sincronizarContasDoPedidoDeCompra(p.id);
      conferir("e repetir não escreve nada", (await retrato()) === parado2, true);

      await compras.mudarStatus(p.id, "CANCELADO");
      const [paga] = await contasDe(p.id);
      conferir("cancelado com a fatura paga: confira o estorno", [await resumo(p.id), paga.aviso.texto], [[[1, 100, "QUITADA", "Verde", "2027-01", "conferirReembolso"]], "Compra cancelada depois de paga na fatura: confira o estorno."]);
      await desfazerPagamento(pago.pagamento.id, "teste");
      conferir("desfeito o pagamento da fatura, a compra cancelada sai dela", [await resumo(p.id), await faturas(verde)], [[], [["2027-02", 40, "ABERTA"]]]);

      const dolar = await pedidoNoCartao(linhas(preto.id), { total: 70, moedaLista: "USD" });
      conferir("fornecedor em dólar no cartão entra com a estimativa", await resumo(dolar.id), [[1, 70, "NA_FATURA", "Preto", "2027-01", "dolarEstimado"]]);
      await compras.salvarPedido(dolar.id, { formaPagamento: "BOLETO", parcelasDoPagamento: linhas(preto.id) });
      conferir("mudou para boleto: sai da fatura", await resumo(dolar.id), [[1, 70, "ABERTA", null, null, "dolarEstimado"]]);

      const digitada = { nome: "ZZ PAG Digitada", categoriaId: "outras", valor: 90, parcelas: 2, primeiroVencimento: "2027-05-10", cartaoId: preto.id };
      const manual = await criarContasAPagarManuais(digitada, "zz");
      conferir("digitada no cartão: uma fatura por parcela", [manual.contas?.map((c) => [c.valor, c.status, c.forma]), await faturas(preto)], [[[45, "NA_FATURA", "Cartão"], [45, "NA_FATURA", "Cartão"]], [["2027-06", 45, "ABERTA"], ["2027-07", 45, "ABERTA"]]]);
      conferir("digitada: cartão que não existe", (await criarContasAPagarManuais({ ...digitada, cartaoId: "zz" }, "zz")).erros, { cartao: "Cartão não encontrado." });
      await prisma.cartaoDeCredito.update({ where: { id: preto.id }, data: { ativo: false } });
      conferir("digitada: cartão desativado", (await criarContasAPagarManuais(digitada, "zz")).erros, { cartao: "O cartão ZZ PAG Preto está desativado." });
    } finally {
      await prisma.configDeContasAPagar.update({ where: { id: "pagar" }, data: { desde: antes.desde } });
    }
  }


  // -------------------------------------------------------------------------
  // Sites: compras do AliExpress e do Mercado Livre
  // -------------------------------------------------------------------------
  {
    const { contaEsperadaDoSite } = await import("../src/lib/financeiro/pagar/doSiteRegras.js");
    const { sincronizarContaDoSite, sincronizarContasDosSites } = await import("../src/lib/financeiro/pagar/doSite.js");
    const { definirComoFoiPaga } = await import("../src/lib/financeiro/pagar/comoFoiPaga.js");
    const { cancelarContaAPagar, lerContaAPagar } = await import("../src/lib/financeiro/pagar/banco.js");
    const { pagarConta, desfazerPagamento } = await import("../src/lib/financeiro/pagar/pagamento.js");
    const { lerPedido, salvarPedido, mudarStatus } = await import("../src/lib/compras/banco.js");
    const { Prisma } = await import("../src/generated/prisma/client.ts");
    const { hojeEmSaoPaulo } = await import("../src/lib/propostas/regras.js");
    const antes = await prisma.configDeContasAPagar.findUnique({ where: { id: "pagar" } });
    const cartao = await prisma.cartaoDeCredito.create({ data: { nome: "ZZ PAG Site", diaDoFechamento: 25, diaDoVencimento: 5, ordem: 920 } });
    const outroCartao = await prisma.cartaoDeCredito.create({ data: { nome: "ZZ PAG Site 2", diaDoFechamento: 25, diaDoVencimento: 5, ordem: 921 } });
    const banco = await prisma.contaBancaria.create({ data: { nome: "ZZ PAG Banco do site", ordem: 920 } });
    const fornecedor = await prisma.fornecedor.create({ data: { nome: "ZZ Pag Site" } });
    const produto = await prisma.produto.create({ data: { sku: "ZZ-PAG-SITE", tituloBase: "ZZ PAG Produto do site" } });
    const noCartao = { forma: "CARTAO", cartaoId: cartao.id, contaBancariaId: null };
    const noPix = { forma: "PIX_OU_SALDO", cartaoId: null, contaBancariaId: banco.id };
    const configurar = (dados) => prisma.configDeContasAPagar.update({ where: { id: "pagar" }, data: Object.fromEntries(Object.entries(dados).map(([campo, valor]) => [campo, valor ?? (campo === "desde" ? null : Prisma.DbNull)])) });
    let numero = 990000;
    const compra = async ({ origem = "ALIEXPRESS", total = 80, data = "2026-12-20T15:00:00Z", status = "ENVIADO" } = {}) => {
      numero += 1;
      const pedido = await prisma.pedidoDeCompra.create({
        data: {
          fornecedorId: fornecedor.id, numero, status, origem, enviadoEm: new Date(data),
          itens: { create: { produtoId: produto.id, quantidade: 1, precoUnitario: 70 } },
          aliexpress: { create: { externoId: `ZZ-PAG-${numero}`, loja: "Loja ZZ", statusTexto: "Enviado", dataDoPedido: new Date(data), totalInformado: total, moeda: "BRL" } },
        },
      });
      return { id: pedido.id, sincronizar: () => sincronizarContaDoSite(pedido.id), site: (dados) => prisma.pedidoAliExpress.update({ where: { pedidoId: pedido.id }, data: dados }) };
    };
    const contasDe = (pedidoDeCompraId) => prisma.contaAPagar.findMany({ where: { pedidoDeCompraId, status: { not: "CANCELADA" } }, include: { pagamentos: { where: { desfeitoEm: null } }, fatura: true } });
    const resumo = async (id) => (await contasDe(id)).map((c) => [Number(c.valor), c.status, c.forma, c.fatura ? Number(c.fatura.valor) : null, c.aviso?.tipo ?? null, c.pagamentos.length]);
    const trocarForma = async (pedido, { forma, cartaoId, contaBancariaId }) => {
      await prisma.parcelaDoPedidoDeCompra.deleteMany({ where: { pedidoId: pedido.id } });
      await prisma.parcelaDoPedidoDeCompra.create({ data: { pedidoId: pedido.id, parcela: 1, formaDoSite: forma, cartaoId, contaBancariaId } });
      return pedido.sincronizar();
    };
    const zerado = { criadas: 0, atualizadas: 0, canceladas: 0, avisos: 0 };
    const escritas = async (vezes, id) => {
      const retrato = async () => JSON.stringify(await prisma.contaAPagar.findMany({ where: { OR: [{ pedidoDeCompraId: id }, { cartaoId: cartao.id }] }, orderBy: { id: "asc" }, select: { id: true, atualizadoEm: true } }));
      const era = await retrato();
      const resultados = [];
      for (let i = 0; i < vezes; i += 1) resultados.push(await sincronizarContaDoSite(id));
      return [resultados.every((r) => JSON.stringify(r) === JSON.stringify(zerado)), (await retrato()) === era];
    };

    try {
      // Regra pura
      const puro = { origem: "ALIEXPRESS", status: "ENVIADO", numero: 1, parcelasDoPagamento: [], fornecedor: {}, aliexpress: { dataDoPedido: new Date("2026-12-21T01:00:00Z"), totalInformado: "80", loja: "Loja ZZ", externoId: "123", canceladoNoAliExpressEm: null } };
      const corte = { desde: new Date("2026-12-01T00:00:00Z") };
      conferir("site: a conta esperada, no dia de São Paulo", contaEsperadaDoSite(puro, { config: corte, acompanhado: false }), {
        gera: true, cancelar: false,
        conta: { valor: 80, vencimento: "2026-12-20", descricao: "Loja ZZ · 123", categoriaId: "mercadoria", forma: null, aviso: { tipo: "semPadrao", texto: "Diga como esta compra foi paga." } },
      });
      const formaDe = (mais, config = {}) => contaEsperadaDoSite({ ...puro, ...mais }, { config: { ...corte, ...config }, acompanhado: false }).conta?.forma;
      conferir("site: a linha do pedido vale antes do padrão", formaDe({ parcelasDoPagamento: [{ parcela: 1, formaDoSite: "PIX_OU_SALDO", contaBancariaId: "b" }] }, { padraoAliExpress: noCartao }), { tipo: "PIX_OU_SALDO", contaBancariaId: "b" });
      conferir("site: cada site com o seu padrão", [formaDe({}, { padraoMercadoLivre: noCartao }), formaDe({ origem: "MERCADO_LIVRE" }, { padraoMercadoLivre: noCartao })], [null, { tipo: "CARTAO", cartaoId: cartao.id }]);
      const gera = (mais, opcoes) => { const r = contaEsperadaDoSite({ ...puro, ...mais }, { config: corte, acompanhado: false, ...opcoes }); return [r.gera, r.cancelar]; };
      conferir("site: rascunho, cancelado, zerado, antes do corte, acompanhado e fornecedor", [
        gera({ status: "RASCUNHO" }), gera({ status: "CANCELADO" }), gera({ aliexpress: { ...puro.aliexpress, totalInformado: 0 } }),
        gera({ aliexpress: { ...puro.aliexpress, dataDoPedido: new Date("2026-11-30T15:00:00Z") } }),
        gera({ aliexpress: { ...puro.aliexpress, dataDoPedido: new Date("2026-11-30T15:00:00Z") } }, { acompanhado: true }), gera({ origem: "RISE" }),
      ], [[false, false], [false, true], [false, false], [false, false], [true, false], [false, false]]);

      // (a) (b) (i)
      await configurar({ desde: null, padraoAliExpress: null, padraoMercadoLivre: null });
      const p1 = await compra();
      conferir("site (a): sem corte, nada", [await p1.sincronizar(), await resumo(p1.id)], [zerado, []]);
      await configurar({ desde: new Date("2026-12-01T00:00:00Z") });
      conferir("site (b): sem padrão, em aberto com o aviso; o valor é o do site", [await p1.sincronizar(), await resumo(p1.id)], [{ ...zerado, criadas: 1, avisos: 1 }, [[80, "ABERTA", null, null, "semPadrao", 0]]]);
      const antiga = await compra({ data: "2026-11-30T15:00:00Z" });
      await antiga.sincronizar();
      conferir("site (i): antes do corte, nada", await resumo(antiga.id), []);

      // (c): o padrao preenchido depois resolve a que esperava
      await configurar({ padraoAliExpress: noCartao });
      await sincronizarContasDosSites();
      conferir("site (c): padrão cartão põe na fatura a que esperava", await resumo(p1.id), [[80, "NA_FATURA", "Cartão", 80, null, 0]]);
      conferir("site (k): 3 vezes, 0 escritas", await escritas(3, p1.id), [true, true]);
      conferir("site: o padrão novo não muda a compra antiga", await (async () => { await configurar({ padraoAliExpress: noPix }); await p1.sincronizar(); return resumo(p1.id); })(), [[80, "NA_FATURA", "Cartão", 80, null, 0]]);

      // (g)
      await p1.site({ totalInformado: 75 });
      await p1.sincronizar();
      conferir("site (g): o total muda, conta e fatura seguem", await resumo(p1.id), [[75, "NA_FATURA", "Cartão", 75, null, 0]]);

      await prisma.cartaoDeCredito.update({ where: { id: cartao.id }, data: { diaDoFechamento: 15 } });
      conferir("site: mudar o fechamento do cartão não troca a fatura da compra", [await escritas(1, p1.id), await resumo(p1.id)], [[true, true], [[75, "NA_FATURA", "Cartão", 75, null, 0]]]);
      await prisma.cartaoDeCredito.update({ where: { id: cartao.id }, data: { diaDoFechamento: 25 } });
      await p1.site({ dataDoPedido: new Date("2026-12-28T15:00:00Z") });
      await p1.sincronizar();
      const mesDaP1 = async () => (await contasDe(p1.id))[0].mesDaFatura;
      const outroMes = await mesDaP1();
      await p1.site({ dataDoPedido: new Date("2026-12-20T15:00:00Z") });
      await p1.sincronizar();
      conferir("site: a data da compra corrigida troca de fatura", [outroMes, await mesDaP1()], ["2027-02", "2027-01"]);

      // (d) (e)
      const p2 = await compra({ total: 40 });
      await p2.sincronizar();
      const [quitada] = await contasDe(p2.id);
      conferir("site (d): Pix ou saldo já nasce paga", await resumo(p2.id), [[40, "QUITADA", "Pix ou saldo", null, null, 1]]);
      conferir("site (d): o pagamento é do sistema, no dia da compra", quitada.pagamentos.map((g) => [g.data.toISOString().slice(0, 10), Number(g.valor), g.automatico, g.criadoPor, g.contaBancariaId === banco.id]), [["2026-12-20", 40, true, "sistema", true]]);
      conferir("site (d): não se desfaz à mão", (await desfazerPagamento(quitada.pagamentos[0].id, "zz")).ok, false);
      conferir("site (k): Pix, 3 vezes, 0 escritas", await escritas(3, p2.id), [true, true]);
      await p2.site({ totalInformado: 45 });
      await p2.sincronizar();
      conferir("site (g): no Pix o pagamento segue o total", [await resumo(p2.id), (await contasDe(p2.id))[0].pagamentos.map((g) => Number(g.valor))], [[[45, "QUITADA", "Pix ou saldo", null, null, 1]], [45]]);
      await trocarForma(p2, noCartao);
      conferir("site (e): de Pix para cartão, só esta conta", [await resumo(p2.id), await prisma.pagamentoDeContaAPagar.count({ where: { contaId: quitada.id, desfeitoPor: "sistema" } })], [[[45, "NA_FATURA", "Cartão", 120, null, 0]], 2]);
      await trocarForma(p2, { ...noCartao, cartaoId: outroCartao.id });
      conferir("site (e): de um cartão para outro", [await resumo(p2.id), await resumo(p1.id)], [[[45, "NA_FATURA", "Cartão", 45, null, 0]], [[75, "NA_FATURA", "Cartão", 75, null, 0]]]);
      await salvarPedido(p2.id, { formaPagamento: "PIX", parcelas: 1 });
      conferir("site: o Salvar do pedido não apaga a forma escolhida", await prisma.parcelaDoPedidoDeCompra.count({ where: { pedidoId: p2.id, formaDoSite: "CARTAO" } }), 1);
      await trocarForma(p2, noPix);
      conferir("site (e): e de volta ao Pix", await resumo(p2.id), [[45, "QUITADA", "Pix ou saldo", null, null, 1]]);

      // Como foi paga: a troca feita na tela do pedido
      const tela = await compra({ total: 18 });
      await tela.sincronizar();
      const naTela = async () => { const p = await lerPedido(tela.id); return [p.comoFoiPaga, p.contas.map((c) => c.status)]; };
      const trocar = (dados) => definirComoFoiPaga(tela.id, dados);
      conferir("como foi paga: nasce no padrão do site", [await naTela(), await resumo(tela.id)], [[{ forma: null, cartaoId: null, contaBancariaId: null }, ["QUITADA"]], [[18, "QUITADA", "Pix ou saldo", null, null, 1]]]);
      conferir("como foi paga: no cartão, entra na fatura", [(await trocar(noCartao)).ok, await naTela(), await resumo(tela.id)], [true, [noCartao, ["NA_FATURA"]], [[18, "NA_FATURA", "Cartão", 93, null, 0]]]);
      conferir("como foi paga: cartão que não existe é recusado e nada muda", [(await trocar({ forma: "CARTAO", cartaoId: "zz" })).erro, await naTela()], ["Escolha um cartão ativo.", [noCartao, ["NA_FATURA"]]]);
      const [{ faturaId: daTela }] = await contasDe(tela.id);
      const pagaATela = await pagarConta(daTela, { valor: 93, data: hojeEmSaoPaulo() }, "zz");
      conferir("como foi paga: com a fatura paga não troca", [(await trocar(noPix)).erro, await naTela()], ["A fatura desta compra já está paga.", [noCartao, ["QUITADA"]]]);
      const tarde = await compra({ total: 11 });
      await trocarForma(tarde, noCartao);
      const daTarde = async () => (await contasDe(tarde.id)).map((c) => [c.mesDaFatura, c.aviso?.tipo ?? null]);
      const comAFaturaPaga = await daTarde();
      await desfazerPagamento(pagaATela.pagamento.id, "zz");
      conferir("site: desfazer o pagamento não puxa de volta a compra que foi para a seguinte", [comAFaturaPaga, await escritas(1, tarde.id), await daTarde()], [[["2027-02", "faturaJaPaga"]], [true, true], [["2027-02", "faturaJaPaga"]]]);
      await trocarForma(tarde, noPix);
      conferir("como foi paga: de volta ao padrão do site", [(await trocar({ forma: null })).ok, await naTela(), await resumo(tela.id), await prisma.parcelaDoPedidoDeCompra.count({ where: { pedidoId: tela.id } })], [true, [{ forma: null, cartaoId: null, contaBancariaId: null }, ["QUITADA"]], [[18, "QUITADA", "Pix ou saldo", null, null, 1]], 0]);
      await configurar({ padraoAliExpress: null });
      const semPadrao = await compra({ total: 21 });
      await semPadrao.sincronizar();
      for (const [nome, escolha] of [["do cartão", noCartao], ["do Pix", noPix]]) {
        await definirComoFoiPaga(semPadrao.id, escolha);
        conferir(`como foi paga: sem padrão no site, volta ${nome} para "diga como foi paga"`, [(await definirComoFoiPaga(semPadrao.id, { forma: null })).ok, await resumo(semPadrao.id)], [true, [[21, "ABERTA", null, null, "semPadrao", 0]]]);
      }
      await configurar({ padraoAliExpress: noPix });
      const doRise = await compra({ origem: "RISE" });
      conferir("como foi paga: só vale para compra de site", [(await definirComoFoiPaga(doRise.id, noPix)).erro, (await definirComoFoiPaga("zz", noPix)).erro], Array(2).fill("Só as compras do AliExpress e do Mercado Livre têm esta escolha."));

      // A foto da compra na fatura: a do anuncio, sem foto no produto
      await trocar(noCartao);
      const cru = await prisma.pedidoAliExpress.findUnique({ where: { pedidoId: tela.id } });
      await prisma.linhaAliExpress.create({ data: { pedidoAliExpressId: cru.id, externoLinhaId: "ZZ-PAG-LINHA", productId: "1", titulo: "ZZ PAG", urlDaFoto: "https://exemplo.invalid/zz.jpg", quantidadeComprada: 1, precoComprado: 18 } });
      const naFatura = await lerContaAPagar((await contasDe(tela.id))[0].faturaId);
      conferir("fatura: a leitura da conta traz as compras com a foto", [naFatura.cartao, naFatura.comprasDaFatura.slice(-1).map((c) => [c.foto, c.valor, c.pedido.id === tela.id, c.ajuste])], [cartao.nome, [["https://exemplo.invalid/zz.jpg", 18, true, false]]]);
      const daCompra = await lerContaAPagar((await contasDe(tela.id))[0].id);
      conferir("fatura: a compra sabe em qual está", [daCompra.fatura.id === naFatura.id, daCompra.cartao, daCompra.mesDaFatura === naFatura.mesDaFatura, daCompra.comprasDaFatura], [true, cartao.nome, true, null]);
      await trocar({ forma: null });

      // (f)
      const p3 = await compra({ total: 0 });
      await p3.sincronizar();
      const semTotal = await resumo(p3.id);
      await p3.site({ totalInformado: 12.5 });
      await p3.sincronizar();
      conferir("site (f): sem total nada; com ele, nasce", [semTotal, (await resumo(p3.id)).length], [[], 1]);

      // (h)
      await p1.site({ canceladoNoAliExpressEm: new Date() });
      conferir("site (h): cancelada com a fatura aberta sai dela", [await p1.sincronizar(), await resumo(p1.id), await prisma.contaAPagar.count({ where: { origem: "FATURA", cartaoId: cartao.id, status: { not: "CANCELADA" } } })], [{ ...zerado, canceladas: 1 }, [], 0]);
      const p4 = await compra({ total: 30 });
      await trocarForma(p4, noCartao);
      const [{ faturaId }] = await contasDe(p4.id);
      const pago = await pagarConta(faturaId, { valor: 30, data: hojeEmSaoPaulo() }, "zz");
      await p4.site({ canceladoNoAliExpressEm: new Date() });
      await p4.sincronizar();
      conferir("site (h): cancelada com a fatura paga pede o reembolso", [await resumo(p4.id), (await contasDe(p4.id))[0].aviso.texto], [[[30, "QUITADA", "Cartão", 30, "conferirReembolso", 0]], "Compra cancelada no site depois de paga: confira o reembolso."]);
      conferir("site (k): cancelada e paga, 3 vezes, 0 escritas", await escritas(3, p4.id), [true, true]);
      await desfazerPagamento(pago.pagamento.id, "zz");
      conferir("site: desfeito o pagamento da fatura, a cancelada sai", await resumo(p4.id), []);
      conferir("site (h): pedido cancelado no Rise com Pix pede o reembolso", [await mudarStatus(p2.id, "CANCELADO"), await resumo(p2.id)], [{ ok: true }, [[45, "QUITADA", "Pix ou saldo", null, "conferirReembolso", 1]]]);

      // (j)
      await configurar({ padraoMercadoLivre: noCartao, padraoAliExpress: null });
      const ml = await compra({ origem: "MERCADO_LIVRE", total: 22 });
      await sincronizarContasDosSites();
      conferir("site (j): Mercado Livre pelo padrão dele", await resumo(ml.id), [[22, "NA_FATURA", "Cartão", 22, null, 0]]);

      // (k): a pessoa mexeu
      const p5 = await compra({ total: 60 });
      await p5.sincronizar();
      const [emAberto] = await contasDe(p5.id);
      const parte = await pagarConta(emAberto.id, { valor: 20, data: hojeEmSaoPaulo() }, "zz");
      await p5.site({ totalInformado: 66 });
      await p5.sincronizar();
      conferir("site: com pagamento de pessoa o valor fica e avisa", await resumo(p5.id), [[60, "PARCIAL", null, null, "pedidoMudou", 1]]);
      conferir("site (k): com dinheiro, 3 vezes, 0 escritas", await escritas(3, p5.id), [true, true]);
      await desfazerPagamento(parte.pagamento.id, "zz");
      conferir("site: desfeito o pagamento, volta a seguir o site", await resumo(p5.id), [[66, "ABERTA", null, null, "semPadrao", 0]]);
      await pagarConta(emAberto.id, { valor: 20, data: hojeEmSaoPaulo() }, "zz");
      await p5.site({ canceladoNoAliExpressEm: new Date() });
      await p5.sincronizar();
      conferir("site (h): paga em parte e cancelada não deve mais o resto", await resumo(p5.id), [[66, "QUITADA", null, null, "conferirReembolso", 1]]);
      const editada = await compra({ total: 90 });
      await editada.sincronizar();
      const [aEditar] = await contasDe(editada.id);
      const { editarContaAPagar } = await import("../src/lib/financeiro/pagar/banco.js");
      await editarContaAPagar(aEditar.id, { valor: 85 }, "zz");
      await editada.sincronizar();
      conferir("site: o valor editado pelo dono não volta atrás na releitura", await resumo(editada.id), [[85, "ABERTA", null, null, "semPadrao", 0]]);
      await editada.site({ totalInformado: 95 });
      await editada.sincronizar();
      conferir("site: e o total que mudou depois só avisa", await resumo(editada.id), [[85, "ABERTA", null, null, "pedidoMudou", 0]]);
      conferir("site: a forma não se edita na conta", (await editarContaAPagar(aEditar.id, { forma: "Pix" }, "zz")).ok, false);
      const p6 = await compra({ total: 15 });
      await p6.sincronizar();
      await cancelarContaAPagar((await contasDe(p6.id))[0].id, "não é da loja", "zz");
      await p6.sincronizar();
      await sincronizarContasDosSites();
      conferir("site (k): cancelada à mão não renasce", await resumo(p6.id), []);
    } finally {
      await configurar({ desde: antes.desde, padraoAliExpress: antes.padraoAliExpress, padraoMercadoLivre: antes.padraoMercadoLivre });
      await prisma.contaAPagar.deleteMany({ where: { pedidoDeCompra: { fornecedorId: fornecedor.id } } });
      await prisma.pedidoDeCompra.deleteMany({ where: { fornecedorId: fornecedor.id } });
      await prisma.contaBancaria.delete({ where: { id: banco.id } });
    }
  }


  // -------------------------------------------------------------------------
  // Recarga do frete
  // -------------------------------------------------------------------------
  {
    const { contaDaRecarga } = await import("../src/lib/financeiro/pagar/doFrete.js");
    const { gerarRecarga } = await import("../src/lib/frete/saldo.js");
    const { hojeEmSaoPaulo } = await import("../src/lib/propostas/regras.js");
    const hoje = hojeEmSaoPaulo();
    const antes = await prisma.configDeContasAPagar.findUnique({ where: { id: "pagar" } });
    const freteAntes = await prisma.configDeFrete.findUnique({ where: { id: "frete" } });
    const cortar = (dia) => prisma.configDeContasAPagar.update({ where: { id: "pagar" }, data: { desde: dia ? new Date(`${dia}T00:00:00Z`) : null } });
    const provedor = (link) => ({ recarregar: async () => ({ link, digitavel: null, id: "zz", resposta: {} }) });
    const pedir = (mais = {}) => gerarRecarga({ valor: "57", forma: "PIX", senha: "123", login: "zz-pagar", provedor: provedor("https://exemplo.invalid/pix"), ...mais });
    const contasDa = (recargaId) => prisma.contaAPagar.findMany({ where: { recargaId } });
    try {
      // A senha inicial so vale sem outra gravada.
      await prisma.configDeFrete.upsert({ where: { id: "frete" }, update: { senhaDaRecarga: null }, create: { id: "frete" } });
      await cortar(null);
      const semCorte = await pedir();
      conferir("recarga: sem corte não gera conta", [semCorte.ok, await contasDa(semCorte.recarga.id)], [true, []]);
      await cortar(hoje);
      const pix = await pedir();
      const [conta] = await contasDa(pix.recarga.id);
      conferir("recarga: GERADA cria a conta em aberto", [conta.origem, conta.status, conta.nomeDoCredor, conta.categoriaId, Number(conta.valor), conta.vencimento.toISOString().slice(0, 10), conta.forma, conta.descricao], ["FRETE", "ABERTA", "Melhor Envio", "frete", 57, hoje, "Pix", "Recarga do Melhor Envio"]);
      const recarga = await prisma.recargaDoFrete.findUnique({ where: { id: pix.recarga.id } });
      conferir("recarga: repetir não cria a segunda", [await contaDaRecarga(recarga), (await contasDa(recarga.id)).length], [{ criada: false }, 1]);
      const boleto = await pedir({ forma: "BOLETO" });
      conferir("recarga: boleto", (await contasDa(boleto.recarga.id)).map(({ forma }) => forma), ["Boleto"]);
      const falhou = await pedir({ provedor: provedor(null) });
      conferir("recarga: FALHOU não gera conta", [falhou.ok, await contasDa(falhou.recarga.id)], [false, []]);
      conferir("recarga: antes do corte não gera", await contaDaRecarga({ ...recarga, id: "zz-outra" }, { hoje: "2020-01-01" }), { criada: false });
      const semConta = await pedir({ criarConta: async () => { throw new Error("ZZ de propósito"); } });
      conferir("recarga: a falha da conta não derruba a recarga", semConta.ok, true);
    } finally {
      const recargas = (await prisma.recargaDoFrete.findMany({ where: { pedidoPor: "zz-pagar" }, select: { id: true } })).map(({ id }) => id);
      await prisma.contaAPagar.deleteMany({ where: { recargaId: { in: recargas } } });
      await prisma.recargaDoFrete.deleteMany({ where: { id: { in: recargas } } });
      await prisma.configDeContasAPagar.update({ where: { id: "pagar" }, data: { desde: antes.desde } });
      if (freteAntes) await prisma.configDeFrete.update({ where: { id: "frete" }, data: { senhaDaRecarga: freteAntes.senhaDaRecarga } });
      else await prisma.configDeFrete.delete({ where: { id: "frete" } });
    }
  }


  // -------------------------------------------------------------------------
  // Contas fixas
  // -------------------------------------------------------------------------
  {
    const { mesesDoModelo, validarModelo, vencimentoDoModelo } = await import("../src/lib/financeiro/pagar/modelosRegras.js");
    const { contasQueSairiam, listarModelos, mudarSituacaoDoModelo, rodarContasFixas, salvarModelo } = await import("../src/lib/financeiro/pagar/modelos.js");
    const { cancelarContaAPagar, editarContaAPagar, salvarConfigDoAPagar } = await import("../src/lib/financeiro/pagar/banco.js");
    const { pagarConta } = await import("../src/lib/financeiro/pagar/pagamento.js");
    const antes = await prisma.configDeContasAPagar.findUnique({ where: { id: "pagar" } });
    const cortar = (dia) => prisma.configDeContasAPagar.update({ where: { id: "pagar" }, data: { desde: dia ? new Date(`${dia}T00:00:00Z`) : null } });
    const cartao = await prisma.cartaoDeCredito.create({ data: { nome: "ZZ PAG Fixas", diaDoFechamento: 25, diaDoVencimento: 5, ordem: 930 } });
    const hoje = "2027-01-10";
    const base = { nome: "ZZ PAG Aluguel", nomeDoCredor: "ZZ PAG Imobiliária", categoriaId: "fixas", dia: 31, valor: 500, valorFixo: true, forma: "Boleto" };
    const contasDe = (modeloId, mais = {}) => prisma.contaAPagar.findMany({ where: { modeloId, status: { not: "CANCELADA" }, ...mais }, orderBy: { vencimento: "asc" }, include: { fatura: true } });
    const dias = async (id) => (await contasDe(id)).map((c) => c.vencimento.toISOString().slice(0, 10));
    const valores = async (id) => (await contasDe(id)).map((c) => Number(c.valor));

    try {
      conferir("fixas: três meses, com virada de ano", [mesesDoModelo("2026-12-30"), mesesDoModelo("2027-01-10", 1)], [["2026-12", "2027-01", "2027-02"], ["2027-01"]]);
      conferir("fixas: dia 31 em mês curto", [vencimentoDoModelo("2027-02", 31), vencimentoDoModelo("2028-02", 30), vencimentoDoModelo("2027-04", 5)], ["2027-02-28", "2028-02-29", "2027-04-05"]);
      conferir("fixas: o que falta", Object.keys(validarModelo({ dia: 32, valor: 0 }).erros).sort(), ["categoria", "credor", "dia", "nome", "valor"]);
      conferir("fixas: completo passa", validarModelo(base).ok, true);

      await cortar(null);
      const semCorte = await salvarModelo(base, "zz", { hoje });
      conferir("fixas: sem corte, o modelo nasce sem conta", [semCorte.ok, await dias(semCorte.modelo.id)], [true, []]);
      const { id } = semCorte.modelo;
      await cortar("2027-01-01");
      await rodarContasFixas({ hoje });
      conferir("fixas: cria os 3 meses", [await dias(id), await valores(id)], [["2027-01-31", "2027-02-28", "2027-03-31"], [500, 500, 500]]);
      const [primeira] = await contasDe(id);
      conferir("fixas: a conta criada", [primeira.origem, primeira.mesDoModelo, primeira.descricao, primeira.nomeDoCredor, primeira.categoriaId, primeira.forma, primeira.valorAConfirmar, primeira.status], ["MODELO", "2027-01", "ZZ PAG Aluguel", "ZZ PAG Imobiliária", "fixas", "Boleto", false, "ABERTA"]);
      const rodada = await rodarContasFixas({ hoje });
      conferir("fixas: rodar de novo não cria nada", [rodada.ok, rodada.criadas, rodada.falhas], [true, 0, 0]);
      conferir("fixas: a lista conta as futuras", (await listarModelos({ hoje })).find((m) => m.id === id)?.contasFuturas, 3);

      // Virada do mes
      await rodarContasFixas({ hoje: "2027-02-01" });
      conferir("fixas: na virada do mês nasce só a de abril", await dias(id), ["2027-01-31", "2027-02-28", "2027-03-31", "2027-04-30"]);

      // Edicao: paga e editada a mao ficam
      const [jan, fev] = await contasDe(id);
      await pagarConta(jan.id, { valor: 500, data: "2026-12-30" }, "zz");
      await editarContaAPagar(fev.id, { valor: 480 }, "zz");
      const editado = await salvarModelo({ id, ...base, valor: 550, dia: 10 }, "zz", { hoje });
      conferir("fixas: editar muda as abertas, menos a paga e a editada", [editado.ok, await valores(id), await dias(id)], [true, [500, 480, 550, 550], ["2027-01-31", "2027-02-28", "2027-03-10", "2027-04-10"]]);

      // Pausar, reativar
      conferir("fixas: quantas sairiam", await contasQueSairiam(id, { hoje }), 3);
      const pausado = await mudarSituacaoDoModelo(id, "PAUSADO", "zz", { hoje });
      conferir("fixas: pausar cancela as futuras e deixa a paga", [pausado.canceladas, pausado.modelo.status, await dias(id)], [3, "PAUSADO", ["2027-01-31"]]);
      conferir("fixas: a cancelada pela pausa não é cancelamento à mão", await prisma.contaAPagar.count({ where: { modeloId: id, canceladaAMao: true } }), 0);
      await rodarContasFixas({ hoje });
      conferir("fixas: pausado não gera", await dias(id), ["2027-01-31"]);
      const reativado = await mudarSituacaoDoModelo(id, "ATIVO", "zz", { hoje });
      conferir("fixas: reativar traz as contas de volta, com o valor editado", [reativado.modelo.status, await dias(id), await valores(id)], ["ATIVO", ["2027-01-31", "2027-02-28", "2027-03-10", "2027-04-10"], [500, 480, 550, 550]]);
      await mudarSituacaoDoModelo(id, "ENCERRADO", "zz", { hoje });
      conferir("fixas: encerrar também cancela, e se desfaz", [await dias(id), (await mudarSituacaoDoModelo(id, "ATIVO", "zz", { hoje })).ok, (await dias(id)).length], [["2027-01-31"], true, 4]);
      conferir("fixas: situação desconhecida", (await mudarSituacaoDoModelo(id, "OUTRA", "zz", { hoje })).ok, false);

      // Cancelada a mao
      await cancelarContaAPagar((await contasDe(id, { mesDoModelo: "2027-03" }))[0].id, "este mês não", "zz");
      await rodarContasFixas({ hoje });
      await mudarSituacaoDoModelo(id, "PAUSADO", "zz", { hoje });
      await mudarSituacaoDoModelo(id, "ATIVO", "zz", { hoje });
      conferir("fixas: cancelada à mão não renasce", await dias(id), ["2027-01-31", "2027-02-28", "2027-04-10"]);

      // Valor a confirmar, corte no meio
      await cortar("2027-02-15");
      const luz = await salvarModelo({ ...base, nome: "ZZ PAG Luz", dia: 12, valor: 200, valorFixo: false }, "zz", { hoje });
      conferir("fixas: valor que varia nasce a confirmar, só depois do corte", (await contasDe(luz.modelo.id)).map((c) => [c.mesDoModelo, c.valorAConfirmar]), [["2027-03", true]]);
      await cortar("2027-01-01");

      // Cartao
      const site = await salvarModelo({ ...base, nome: "ZZ PAG Assinatura", dia: 15, valor: 30, forma: null, cartaoId: cartao.id }, "zz", { hoje });
      const noCartao = async () => (await contasDe(site.modelo.id)).map((c) => [c.status, c.forma, c.fatura?.mesDaFatura ?? null, c.fatura ? Number(c.fatura.valor) : null]);
      conferir("fixas: no cartão, cada mês na sua fatura", await noCartao(), [["NA_FATURA", "Cartão", "2027-02", 30], ["NA_FATURA", "Cartão", "2027-03", 30], ["NA_FATURA", "Cartão", "2027-04", 30]]);
      const comum = { id: site.modelo.id, ...base, nome: "ZZ PAG Assinatura", dia: 15, forma: null };
      await salvarModelo({ ...comum, valor: 45, cartaoId: cartao.id }, "zz", { hoje });
      conferir("fixas: o valor novo chega à fatura", (await noCartao()).map((c) => c[3]), [45, 45, 45]);
      await prisma.cartaoDeCredito.update({ where: { id: cartao.id }, data: { diaDoFechamento: 10 } });
      await salvarModelo({ ...comum, valor: 46, cartaoId: cartao.id }, "zz", { hoje });
      conferir("fixas: mudar o fechamento do cartão não troca de fatura", (await noCartao()).map((c) => [c[2], c[3]]), [["2027-02", 46], ["2027-03", 46], ["2027-04", 46]]);
      await prisma.cartaoDeCredito.update({ where: { id: cartao.id }, data: { diaDoFechamento: 25 } });
      await salvarModelo({ ...comum, dia: 28, valor: 45, cartaoId: cartao.id }, "zz", { hoje });
      conferir("fixas: o dia novo troca de fatura", (await noCartao()).map((c) => c[2]), ["2027-03", "2027-04", "2027-05"]);
      await salvarModelo({ ...comum, valor: 45, forma: "Pix", cartaoId: null }, "zz", { hoje });
      conferir("fixas: sem cartão, sai da fatura", [await noCartao(), await prisma.contaAPagar.count({ where: { origem: "FATURA", cartaoId: cartao.id, status: { not: "CANCELADA" } } })], [[["ABERTA", "Pix", null, null], ["ABERTA", "Pix", null, null], ["ABERTA", "Pix", null, null]], 0]);
      await salvarModelo({ ...comum, valor: 45, cartaoId: cartao.id }, "zz", { hoje });
      await mudarSituacaoDoModelo(site.modelo.id, "PAUSADO", "zz", { hoje });
      conferir("fixas: pausar tira das faturas", [await noCartao(), await prisma.contaAPagar.count({ where: { origem: "FATURA", cartaoId: cartao.id, status: { not: "CANCELADA" } } })], [[], 0]);
      await mudarSituacaoDoModelo(site.modelo.id, "ATIVO", "zz", { hoje });
      conferir("fixas: reativar devolve às faturas", (await noCartao()).map((c) => [c[0], c[3]]), [["NA_FATURA", 45], ["NA_FATURA", 45], ["NA_FATURA", 45]]);

      conferir("fixas: cartão que não existe", (await salvarModelo({ ...base, nome: "ZZ PAG X", cartaoId: "nao-existe" }, "zz", { hoje })).erros, { cartao: "Cartão não encontrado." });
      conferir("fixas: modelo que não existe", (await salvarModelo({ ...base, id: "nao-existe" }, "zz", { hoje })).ok, false);

      // O corte novo faz as contas nascerem sem esperar a rotina
      const semEspera = await salvarModelo({ ...base, nome: "ZZ PAG Depois do corte" }, "zz", { hoje });
      await prisma.contaAPagar.deleteMany({ where: { modeloId: semEspera.modelo.id } });
      await salvarConfigDoAPagar({ desde: "2027-01-01" });
      let nasceram = 0;
      for (let i = 0; i < 40 && nasceram === 0; i += 1) {
        await new Promise((resolver) => setTimeout(resolver, 100));
        nasceram = (await contasDe(semEspera.modelo.id)).length;
      }
      conferir("fixas: salvar o corte cria as contas", nasceram > 0, true);
      await new Promise((resolver) => setTimeout(resolver, 500));
    } finally {
      await prisma.configDeContasAPagar.update({ where: { id: "pagar" }, data: { desde: antes.desde } });
    }
  }

      // --- A hora da rotina das contas fixas (o worker pergunta a cada volta) ---
      const { diaDaRotina } = await import("../src/lib/financeiro/pagar/modelosRegras.js");
      conferir("rotina: antes das 6h de São Paulo espera", diaDaRotina(new Date("2027-01-10T08:59:00Z"), null), null);
      conferir("rotina: às 6h roda pelo dia", diaDaRotina(new Date("2027-01-10T09:00:00Z"), "2027-01-09"), "2027-01-10");
      conferir("rotina: uma vez por dia", diaDaRotina(new Date("2027-01-10T20:00:00Z"), "2027-01-10"), null);
      conferir("rotina: à noite o dia ainda é o de São Paulo", diaDaRotina(new Date("2027-01-11T01:00:00Z"), "2027-01-10"), null);
      const descritores = await import("../src/lib/financeiro/pagar/atividades.js");
      const descritor = descritores.descritorDaContaFixa({ nome: "ZZ PAG X" });
      conferir("atividades: a conta fixa nova tem nome no registro", descritor.linha({ ok: true, modelo: { nome: "ZZ PAG X", dia: 5, valor: 10, status: "ATIVO" } }, null).resumo, "Salvou a conta fixa ZZ PAG X");
      conferir("atividades: pausar diz quantas contas saíram", descritores.descritorDaSituacaoDaContaFixa("x", "PAUSADO").linha({ ok: true, canceladas: 3, criadas: 0, modelo: { nome: "ZZ PAG X", status: "PAUSADO" } }, { nome: "ZZ PAG X", status: "ATIVO" }).resumo, "Pausou a conta fixa ZZ PAG X (3 contas canceladas)");
} finally {
  await limpar();
  if (MANTER) await deixarContasParaATela();
  await prisma.$disconnect();
}

/** Uma de cada caso que a lista desenha, com os vencimentos contados de hoje. */
async function deixarContasParaATela() {
  const { hojeEmSaoPaulo, somarDias } = await import("../src/lib/propostas/regras.js");
  const { numeroDoPedido } = await import("../src/lib/compras/regras.js");
  const { pagarConta } = await import("../src/lib/financeiro/pagar/pagamento.js");
  const { anexarNaContaAPagar } = await import("../src/lib/financeiro/pagar/arquivos.js");
  const hoje = hojeEmSaoPaulo();
  const aviso = (tipo, texto) => ({ tipo, texto, em: new Date().toISOString() });
  const { _max } = await prisma.pedidoDeCompra.aggregate({ _max: { numero: true } });
  let numero = _max.numero ?? 0;
  let n = 0;
  const criar = async ({ nome, dias, doPedido = false, pago = 0, anexo = false, ...mais }) => {
    n += 1;
    const fornecedor = doPedido ? await prisma.fornecedor.create({ data: { nome: `ZZ Pag ${nome}` } }) : null;
    // Rascunho: o pedido enviado seria sincronizado com as parcelas dele.
    const pedido = fornecedor ? await prisma.pedidoDeCompra.create({ data: { numero: (numero += 1), fornecedorId: fornecedor.id } }) : null;
    const vencimento = new Date(`${somarDias(hoje, dias)}T00:00:00Z`);
    const conta = await prisma.contaAPagar.create({
      data: {
        origem: pedido ? "COMPRA" : "MANUAL", categoriaId: pedido ? "mercadoria" : "outras", nomeDoCredor: `ZZ PAG ${nome}`, vencimento, vencimentoOriginal: vencimento, forma: "Boleto",
        ...(pedido && { fornecedorId: fornecedor.id, pedidoDeCompraId: pedido.id, descricao: numeroDoPedido(pedido.numero) }), ...mais,
      },
    });
    if (pago) await pagarConta(conta.id, { valor: pago, data: hoje, contaBancariaId: "nubank" }, "zz-pag");
    if (anexo) await anexarNaContaAPagar(conta.id, { bytes: Buffer.from("%PDF-1.4 ZZ"), nomeOriginal: "boleto zz.pdf", tipo: "BOLETO" }, "zz-pag");
  };
  await criar({ nome: "Fortek Componentes Eletrônicos do Brasil Importação Ltda", dias: -3, doPedido: true, parcela: 1, parcelas: 3, valor: 1240, anexo: true, aviso: aviso("pedidoMudou", "O pedido mudou: parcela de R$1.240,00 para R$1.310,00.") });
  await criar({ nome: "Energia elétrica", dias: -12, origem: "MODELO", categoriaId: "fixas", descricao: "Luz de dezembro", valor: 318.44, valorAConfirmar: true });
  await criar({ nome: "Contador", dias: 0, origem: "MODELO", categoriaId: "servicos", descricao: "Honorários", valor: 450 });
  await criar({ nome: "Nightech", dias: 0, doPedido: true, parcela: 2, parcelas: 2, valor: 987.65 });
  await criar({ nome: "Smartkits", dias: 4, doPedido: true, parcela: 0, parcelas: 3, valor: 600, pago: 250 });
  await criar({ nome: "Aluguel da sala", dias: 6, origem: "MODELO", categoriaId: "fixas", descricao: "Aluguel", valor: 1800, valorAConfirmar: true });
  await criar({ nome: "AliExpress", dias: 9, origem: "SITE", categoriaId: "mercadoria", descricao: "Compra no site", valor: 212.9 });
  await criar({ nome: "Fatura do cartão", dias: 15, origem: "FATURA", descricao: "Fatura de janeiro", valor: 12345.67 });
  await criar({ nome: "Reforma da bancada", dias: 21, descricao: "Conserto e pintura das bancadas de montagem e troca da iluminação da sala de separação", valor: 730 });
  await criar({ nome: "Seguro da loja", dias: 340, categoriaId: "servicos", parcela: 12, parcelas: 12, valor: 95.5 });
  await criar({ nome: "Usinainfo", dias: -5, doPedido: true, valor: 415.2, pago: 415.2, anexo: true });
  await criar({ nome: "Melhor Envio", dias: -1, origem: "FRETE", categoriaId: "frete", descricao: "Recarga", valor: 100, pago: 100 });
  await criar({ nome: "Pedido cancelado com sinal", dias: -8, doPedido: true, valor: 500, valorPago: 200, status: "QUITADA", quitadaEm: new Date(), aviso: aviso("pedirDevolucao", "Pedido cancelado com valor pago: pedir a devolução ao fornecedor.") });
  await criar({ nome: "Desistência", dias: 8, descricao: "Curso", valor: 75, status: "CANCELADA", canceladaAMao: true, motivoDoCancelamento: "não vamos fazer" });
  console.log(`\n${n} contas ZZ PAG deixadas para conferir a tela.`);
}

console.log(falhas === 0 ? "\nTodas as asserções passaram." : `\n${falhas} asserção(ões) falharam.`);
process.exit(falhas === 0 ? 0 : 1);
