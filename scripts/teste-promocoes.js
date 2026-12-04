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
  // Pedidos de teste da ultima venda (itens saem em cascata); antes dos produtos, que tem kits com pecas (Restrict).
  await prisma.pedidoDeVenda.deleteMany({ where: { idExterno: { startsWith: "ZZ-PROMO-" } } });
  await prisma.produtoComponente.deleteMany({ where: { kit: { sku: { startsWith: "ZZ-PROMO-" } } } });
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

  // ---- Ultima venda (Tarefa 3) ----
  {
    const { vendasDoPedido, gravarUltimaVenda } = await import("../src/lib/promocoes/ultimaVenda.js");
    const quando = new Date("2026-12-01T15:00:00Z");
    const pedidoML = { origem: "MERCADO_LIVRE", canal: "MERCADO_LIVRE", dataDaVenda: quando, statusDaOrigem: "paid", tags: [], envio: {} };

    const tres = vendasDoPedido(pedidoML, [{ produtoId: "a", pecas: [] }, { produtoId: "kit", pecas: ["p1", "p2"] }]);
    conferir("item simples e kit de 2 pecas geram 4 linhas (simples, kit e as 2 pecas)", tres.map((v) => v.produtoId), ["a", "kit", "p1", "p2"]);
    conferir("um kit de 2 pecas gera 3 linhas, todas com a data da venda", vendasDoPedido(pedidoML, [{ produtoId: "kit", pecas: ["p1", "p2"] }]).map((v) => [v.produtoId, v.em.toISOString()]), [["kit", quando.toISOString()], ["p1", quando.toISOString()], ["p2", quando.toISOString()]]);
    conferir("as linhas levam a data e o canal da venda", [tres[0].em.toISOString(), tres[0].canal], [quando.toISOString(), "MERCADO_LIVRE"]);
    conferir("o mesmo produto no pedido vira uma linha so", vendasDoPedido(pedidoML, [{ produtoId: "a", pecas: [] }, { produtoId: "a", pecas: [] }]).length, 1);
    conferir("item sem produto no Rise nao gera linha", vendasDoPedido(pedidoML, [{ produtoId: null, pecas: [] }]), []);
    conferir("pedido cancelado nao gera nada", vendasDoPedido({ ...pedidoML, statusDaOrigem: "cancelled" }, [{ produtoId: "a", pecas: [] }]), []);
    conferir("status CANCELADO do Rise vale mais que o da origem", vendasDoPedido(pedidoML, [{ produtoId: "a", pecas: [] }], { status: "CANCELADO" }), []);

    const u1 = await prisma.produto.create({ data: { sku: "ZZ-PROMO-U1", tituloBase: "ZZ U1", precoVenda: 10 } });
    const u2 = await prisma.produto.create({ data: { sku: "ZZ-PROMO-U2", tituloBase: "ZZ U2", precoVenda: 10 } });
    const u3 = await prisma.produto.create({ data: { sku: "ZZ-PROMO-U3", tituloBase: "ZZ U3", precoVenda: 10 } });
    const u4 = await prisma.produto.create({ data: { sku: "ZZ-PROMO-U4", tituloBase: "ZZ U4", precoVenda: 10, ultimaVendaEm: new Date("2026-12-03T12:00:00Z"), ultimaVendaCanal: "LOJA_INTEGRADA" } });
    const kit = await prisma.produto.create({ data: { sku: "ZZ-PROMO-KIT", tituloBase: "ZZ Kit", precoVenda: 30, tipo: "COMPOSICAO" } });
    await prisma.produtoComponente.createMany({ data: [{ kitId: kit.id, componenteId: u1.id, quantidade: 1 }, { kitId: kit.id, componenteId: u2.id, quantidade: 2 }] });
    const lerVenda = async (id) => {
      const p = await prisma.produto.findUnique({ where: { id }, select: { ultimaVendaEm: true, ultimaVendaCanal: true } });
      return [p.ultimaVendaEm?.toISOString() ?? null, p.ultimaVendaCanal];
    };

    // gravarUltimaVenda: so avanca.
    const t1 = new Date("2026-11-10T12:00:00Z");
    const t2 = new Date("2026-11-20T12:00:00Z");
    conferir("grava a 1a venda", await gravarUltimaVenda(prisma, [{ produtoId: u1.id, em: t1, canal: "MERCADO_LIVRE" }]), 1);
    conferir("a venda gravada", await lerVenda(u1.id), [t1.toISOString(), "MERCADO_LIVRE"]);
    conferir("data mais antiga nao muda", await gravarUltimaVenda(prisma, [{ produtoId: u1.id, em: new Date("2026-10-01T12:00:00Z"), canal: "LOJA_INTEGRADA" }]), 0);
    conferir("nao volta a data", await lerVenda(u1.id), [t1.toISOString(), "MERCADO_LIVRE"]);
    conferir("data mais nova avanca com o canal", await gravarUltimaVenda(prisma, [{ produtoId: u1.id, em: t2, canal: "LOJA_INTEGRADA" }]), 1);
    conferir("a nova venda", await lerVenda(u1.id), [t2.toISOString(), "LOJA_INTEGRADA"]);
    conferir("duas linhas do mesmo produto no lote ficam com a mais nova", await gravarUltimaVenda(prisma, [{ produtoId: u2.id, em: t1, canal: "BLING" }, { produtoId: u2.id, em: t2, canal: "MERCADO_LIVRE" }]), 1);
    conferir("a mais nova do lote", await lerVenda(u2.id), [t2.toISOString(), "MERCADO_LIVRE"]);
    await prisma.produto.updateMany({ where: { id: { in: [u1.id, u2.id] } }, data: { ultimaVendaEm: null, ultimaVendaCanal: null } });

    // aplicarPedidoLido grava a ultima venda (depois da transacao) e a falha dela nao derruba a leitura do pedido.
    const { aplicarPedidoLido } = await import("../src/lib/pedidos/banco.js");
    const { vazio } = await import("../src/lib/pedidos/normalizado.js");
    const pedidoLI = (idExterno, status, itens) => {
      const n = vazio();
      n.origem = "LOJA_INTEGRADA";
      n.canal = "LOJA_INTEGRADA";
      n.idExterno = idExterno;
      n.numero = idExterno;
      n.dataDaVenda = new Date("2026-12-02T15:00:00Z");
      n.atualizadoNaOrigemEm = n.dataDaVenda;
      n.statusDaOrigem = status;
      n.itens = itens.map((codigo, i) => ({ ordem: i + 1, codigoNaOrigem: codigo, idNaOrigem: null, titulo: codigo, quantidade: 1, precoUnitario: 10, desconto: 0, total: 10, comissao: null }));
      n.totais = { totalProdutos: 10 * itens.length, desconto: 0, freteCobrado: 0, total: 10 * itens.length };
      return n;
    };
    const semInsumos = async () => {};
    await aplicarPedidoLido(pedidoLI("ZZ-PROMO-PED-1", "pedido_pago", ["ZZ-PROMO-KIT", "ZZ-PROMO-U3"]), { aoLer: semInsumos });
    conferir("o pedido lido grava a venda do kit", (await lerVenda(kit.id))[1], "LOJA_INTEGRADA");
    conferir("e a das pecas", [(await lerVenda(u1.id))[1], (await lerVenda(u2.id))[1], (await lerVenda(u3.id))[1]], ["LOJA_INTEGRADA", "LOJA_INTEGRADA", "LOJA_INTEGRADA"]);
    const gravadaEm = (await lerVenda(u3.id))[0];
    conferir("a data e a da venda", gravadaEm, "2026-12-02T15:00:00.000Z");

    await aplicarPedidoLido(pedidoLI("ZZ-PROMO-PED-2", "pedido_cancelado", ["ZZ-PROMO-U4"]), { aoLer: semInsumos });
    conferir("pedido cancelado nao mexe no produto", await lerVenda(u4.id), ["2026-12-03T12:00:00.000Z", "LOJA_INTEGRADA"]);

    const pedidoAntigo = pedidoLI("ZZ-PROMO-PED-3", "pedido_pago", ["ZZ-PROMO-U3"]);
    pedidoAntigo.dataDaVenda = new Date("2026-11-05T15:00:00Z");
    await aplicarPedidoLido(pedidoAntigo, { aoLer: semInsumos });
    conferir("pedido antigo relido nao volta a data", (await lerVenda(u3.id))[0], gravadaEm);

    const erros = [];
    const antigoError = console.error;
    console.error = (...partes) => erros.push(partes.join(" "));
    let quebrou = false;
    try {
      const lido = await aplicarPedidoLido(pedidoLI("ZZ-PROMO-PED-4", "pedido_pago", ["ZZ-PROMO-U4"]), { aoLer: semInsumos, aoLerUltimaVenda: async () => { throw new Error("banco caiu"); } });
      quebrou = !lido?.id;
    } catch {
      quebrou = true;
    } finally {
      console.error = antigoError;
    }
    conferir("falha da ultima venda nao derruba a leitura do pedido", quebrou, false);
    conferir("a falha vai ao log", erros.some((e) => e.includes("[pedidos] ultima venda:") && e.includes("banco caiu")), true);
    await prisma.produto.updateMany({ where: { id: { in: [u1.id, u2.id, u3.id, kit.id] } }, data: { ultimaVendaEm: null, ultimaVendaCanal: null } });

    // A carga dos 12 meses contra o Bling falso.
    const { criarBlingFalso } = await import("./lib/blingFalso.js");
    const { cargaDaUltimaVenda, janelasDosUltimosMeses } = await import("../src/lib/promocoes/ultimaVendaCarga.js");
    const agora = new Date("2026-12-04T15:00:00Z");
    const janelas = janelasDosUltimosMeses(agora, 12);
    conferir("12 meses viram 13 janelas, de 04/12/2025 a hoje", [janelas.length, janelas[0], janelas.at(-1)], [13, { de: "2025-12-04", ate: "2025-12-31" }, { de: "2026-12-01", ate: "2026-12-04" }]);

    const ML = 203593931;
    const LI = 203478870;
    const pedido = (id, data, loja, situacao, codigos) => ({
      id, numero: id - 5000, data, loja: { id: loja }, situacao: { id: situacao },
      contato: { nome: "ZZ" }, totalProdutos: 10, total: 10,
      itens: codigos.map((codigo) => ({ codigo, descricao: codigo, quantidade: 1, valor: 10, desconto: 0 })),
    });
    const montarBling = () =>
      criarBlingFalso({
        situacoesDeVenda: { modulos: [{ id: 1, nome: "Vendas" }], situacoes: { 1: [{ id: 9, nome: "Atendido" }, { id: 12, nome: "Cancelado" }] } },
        pedidosDeVenda: [
          pedido(5001, "2026-11-20", ML, 9, ["ZZ-PROMO-U1"]),
          pedido(5002, "2026-03-10", LI, 9, ["ZZ-PROMO-U1", "ZZ-PROMO-U4"]),
          pedido(5003, "2026-11-25", ML, 12, ["ZZ-PROMO-U2"]),
          pedido(5004, "2026-12-01", LI, 9, ["ZZ-PROMO-KIT"]),
          pedido(5005, "2025-10-01", ML, 9, ["ZZ-PROMO-U3"]),
          pedido(5006, "2026-06-15", 0, 9, ["ZZ-PROMO-U3_5", "ZZ-PROMO-NAO-EXISTE"]),
        ],
      });

    const progresso = [];
    const simulado = montarBling();
    const resumoSim = await cargaDaUltimaVenda({ bling: simulado, confirmar: false, agora, aoProgredir: (t) => progresso.push(t) });
    conferir("simular: nada gravado", await lerVenda(u1.id), [null, null]);
    conferir("simular: contagens", [resumoSim.listados, resumoSim.cancelados, resumoSim.lidos, resumoSim.gravados], [5, 1, 4, 0]);
    conferir("o cancelado nao teve o detalhe lido", simulado.chamadas.some((c) => c.caminho === "/pedidos/vendas/5003"), false);
    conferir("o pedido fora dos 12 meses nao foi lido", simulado.chamadas.some((c) => c.caminho === "/pedidos/vendas/5005"), false);
    conferir("progresso por mes", progresso.length, 13);
    conferir("quem ganha data: U1, as pecas do kit (U1, U2), o kit e U3 (kit de 5); U4 ja tem mais nova", resumoSim.ganham, 4);

    const resumo = await cargaDaUltimaVenda({ bling: montarBling(), confirmar: true, agora });
    conferir("gravados pela carga", resumo.gravados, 4);
    conferir("U1 fica com a venda mais nova (o kit de 01/12 a leva)", await lerVenda(u1.id), ["2026-12-01T03:00:00.000Z", "LOJA_INTEGRADA"]);
    conferir("a peca U2 pelo kit", await lerVenda(u2.id), ["2026-12-01T03:00:00.000Z", "LOJA_INTEGRADA"]);
    conferir("o kit", await lerVenda(kit.id), ["2026-12-01T03:00:00.000Z", "LOJA_INTEGRADA"]);
    conferir("U3 pelo codigo do kit de 5, venda sem loja = Bling", await lerVenda(u3.id), ["2026-06-15T03:00:00.000Z", "BLING"]);
    conferir("U4 com venda mais nova nao volta", await lerVenda(u4.id), ["2026-12-03T12:00:00.000Z", "LOJA_INTEGRADA"]);
    const outra = await cargaDaUltimaVenda({ bling: montarBling(), confirmar: true, agora });
    conferir("repetir a carga e inofensivo", outra.gravados, 0);
    conferir("a carga so leu o Bling", simulado.chamadas.every((c) => c.metodo === "GET"), true);
  }
} finally {
  await limpar();
  await prisma.$disconnect();
}

console.log(falhas ? `\n${falhas} FALHA(S)` : "\ntudo certo");
process.exit(falhas ? 1 : 0);
