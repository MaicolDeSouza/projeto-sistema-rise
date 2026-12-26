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
