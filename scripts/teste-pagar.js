import "dotenv/config";

/**
 * Testes das contas a pagar (spec 2026-12-25-contas-a-pagar-design.md). SEM rede.
 *
 *   npm run teste:pagar
 *   npm run teste:pagar -- --manter   (nao apaga no fim o que criou, para conferir; a proxima rodada apaga)
 *
 * Os blocos com banco so escrevem ZZ-PAG-* (credor "ZZ PAG *", fornecedor "ZZ Pag *" e os pedidos de compra dele),
 * apagados no comeco e no fim.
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

const codigoDoErro = (promessa) => promessa.then(() => null, (erro) => erro.code ?? erro.message);

/** Contas antes dos pedidos: o pedido apagado so solta a conta (SetNull), e ela ficaria orfa no banco. */
async function limpar() {
  const fornecedores = { nome: { startsWith: "ZZ Pag" } };
  await prisma.contaAPagar.deleteMany({
    where: {
      OR: [
        { id: { startsWith: "ZZ-PAG-" } },
        { nomeDoCredor: { startsWith: "ZZ PAG" } },
        { fornecedor: fornecedores },
        { pedidoDeCompra: { fornecedor: fornecedores } },
      ],
    },
  });
  // O pedido segura o fornecedor (Restrict).
  await prisma.pedidoDeCompra.deleteMany({ where: { fornecedor: fornecedores } });
  await prisma.fornecedor.deleteMany({ where: fornecedores });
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
      parcela: "1/3", moeda: "BRL", valor: 100, valorPago: 40, falta: 60, valorAConfirmar: false,
      vencimento: "2026-12-24", vencimentoOriginal: "2026-12-20", forma: "Boleto", documento: null, observacoes: null,
      editadaAMao: true, canceladaAMao: false, motivoDoCancelamento: null, quitadaEm: null,
      situacao: { chave: "ATRASADA", texto: "Atrasada", tom: "vermelho", dias: 1 }, temAnexo: true, aviso: null,
    });
    const semNada = contaAPagarParaTela({ ...lida, pedidoDeCompra: null, parcela: 0, _count: undefined, anexos: [] }, hoje);
    conferir("entrada, sem pedido e sem anexo", [semNada.parcela, semNada.pedido, semNada.temAnexo], ["Entrada", null, false]);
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
} finally {
  if (!MANTER) await limpar();
  await prisma.$disconnect();
}

console.log(falhas === 0 ? "\nTodas as asserções passaram." : `\n${falhas} asserção(ões) falharam.`);
process.exit(falhas === 0 ? 0 : 1);
