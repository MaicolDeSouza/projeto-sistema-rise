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

// ---- Regras puras (Tarefa 4), sem banco ----
{
  const R = await import("../src/lib/promocoes/regras.js");
  const { custosDoAnuncio } = await import("../src/lib/canaisDeVenda/ml/custos.js");
  const agora = new Date("2026-12-04T15:00:00Z");
  const diasAtras = (n) => new Date(agora.getTime() - n * 86400000);
  const base = { conferido: true, servico: false, insumo: false, estoque: 3 };

  conferir("constantes", [R.DIAS_PARADO, R.DIAS_MAXIMOS, R.DESCONTO_MINIMO_ML], [90, 14, 0.05]);
  conferir("parado: ultima venda ha 91 dias", R.ehParado({ ...base, ultimaVendaEm: diasAtras(91) }, agora), true);
  conferir("parado: ha 90 dias nao", R.ehParado({ ...base, ultimaVendaEm: diasAtras(90) }, agora), false);
  conferir("parado: sem venda nenhuma", R.ehParado({ ...base, ultimaVendaEm: null }, agora), true);
  conferir("parado: estoque 0 nao", R.ehParado({ ...base, estoque: 0, ultimaVendaEm: null }, agora), false);
  conferir("parado: servico nao", R.ehParado({ ...base, servico: true, ultimaVendaEm: null }, agora), false);
  conferir("parado: insumo nao", R.ehParado({ ...base, insumo: true, ultimaVendaEm: null }, agora), false);
  conferir("parado: nao conferido nao", R.ehParado({ ...base, conferido: false, ultimaVendaEm: null }, agora), false);
  conferir("diasParado ha 142 dias", R.diasParado({ ultimaVendaEm: diasAtras(142) }, agora), 142);
  conferir("diasParado sem venda e nulo", R.diasParado({ ultimaVendaEm: null }, agora), null);
  conferir("dinheiroParado 18 x 22,90", R.dinheiroParado({ estoque: 18 }, 22.9), 412.2);
  conferir("dinheiroParado sem custo", R.dinheiroParado({ estoque: 18 }, null), 0);

  // Piso do ML: o preco cujo lucro da 0,00, conferido pelo custosDoAnuncio.
  const ml = { custo: 10, percentual: 0.13, tarifaFixa: 6.25, frete: 0, imposto: 0.04 };
  const fixas = { custo: 10, taxas: () => ({ percentual: 0.13, tarifaFixa: 6.25 }), frete: () => 0, imposto: 0.04 };
  const piso = R.pisoML(fixas);
  conferir("pisoML nao da prejuizo", custosDoAnuncio({ preco: piso, ...ml }).lucro >= 0, true);
  conferir("um centavo abaixo dava prejuizo", custosDoAnuncio({ preco: Math.round((piso - 0.01) * 100) / 100, ...ml }).lucro < 0, true);
  conferir("pisoML 10 + 6,25 sobre 83%: o lucro dá 0,00", [piso, custosDoAnuncio({ preco: piso, ...ml }).lucro], [19.57, 0]);
  const pisoBanca = R.pisoML({ ...fixas, mlBancaPercentual: 10 });
  conferir("com o ML bancando 10% o piso cai", pisoBanca < piso, true);
  conferir("lucro no piso com banca nao e negativo", custosDoAnuncio({ preco: pisoBanca, ...ml }).lucro + Math.round(pisoBanca * 10) / 100 >= 0, true);
  conferir("pisoML sem custo e nulo", R.pisoML({ ...fixas, custo: 0 }), null);

  // Faixas que pulam (tarifa 6,25 abaixo de R$79 e 0 de R$79 em diante; frete 0 abaixo e 20 de R$79 em diante): o lucro
  // nao e monotono, e o piso tem de dar lucro >= 0 sob a faixa do PROPRIO preco.
  const faixas = {
    custo: 60,
    taxas: (p) => ({ percentual: 0.13, tarifaFixa: p < 79 ? 6.25 : 0 }),
    frete: (p) => (p < 79 ? 0 : 20),
    imposto: 0.04,
  };
  const lucroNaFaixa = (p) => custosDoAnuncio({ preco: p, custo: faixas.custo, ...faixas.taxas(p), frete: faixas.frete(p), imposto: faixas.imposto }).lucro;
  const pisoFaixa = R.pisoML(faixas);
  conferir("faixas: o piso cruza os R$79 e o lucro nele nao e negativo", [pisoFaixa >= 79, lucroNaFaixa(pisoFaixa) >= 0], [true, true]);
  conferir("faixas: um centavo abaixo perde dinheiro", lucroNaFaixa(Math.round((pisoFaixa - 0.01) * 100) / 100) < 0, true);
  conferir("faixas: sem preco que chegue ao limite e nulo", R.pisoML({ ...faixas, limite: 70 }), null);
  conferir("faixas: abaixo dos R$79 acha a faixa barata", R.pisoML({ ...faixas, custo: 40 }) < 79, true);

  // Piso da LI (o pior meio de pagamento) e do balcao.
  const taxasLI = { pagamento: [{ tipo: "pix", percentual: 0.01, fixa: 0 }, { tipo: "cartao_credito", percentual: 0.05, fixa: 0.5 }], padrao: { percentual: 0, fixa: 0, frete: 0 } };
  const pisos = R.pisoLojaBalcao({ custo: 10, taxasLI, imposto: 0.06 });
  conferir("balcao: custo sobre 94%", pisos.balcao, 10.64);
  conferir("LI usa o cartao, o mais caro: (10 + 0,50) / 0,89", pisos.li, 11.8);
  conferir("LI sem taxas cadastradas e como o balcao", R.pisoLojaBalcao({ custo: 10, taxasLI: null, imposto: 0.06 }).li, 10.64);

  // Validacao.
  const ok = { grupo: "ML", precoPromocional: 37, precoAtual: 40, piso: 20, inicio: new Date("2026-12-05T03:00:00Z"), fim: new Date("2026-12-12T03:00:00Z"), agora };
  conferir("valida ok", R.validarPromocao(ok), { ok: true });
  conferir("ML com 4% de desconto recusa", R.validarPromocao({ ...ok, precoPromocional: 38.4 }), { ok: false, motivo: "o ML exige pelo menos 5% abaixo de R$40,00" });
  conferir("ML com 5% exatos passa", R.validarPromocao({ ...ok, precoPromocional: 38 }), { ok: true });
  conferir("abaixo do piso recusa com o valor", R.validarPromocao({ ...ok, precoPromocional: 18.8, lucroNoPreco: -1.2 }), { ok: false, motivo: "prejuízo de R$1,20 no ML" });
  conferir("abaixo do piso sem lucro conhecido", R.validarPromocao({ ...ok, precoPromocional: 18.8 }).ok, false);
  conferir("loja nao tem a regra dos 5%", R.validarPromocao({ ...ok, grupo: "LOJA_BALCAO", precoPromocional: 39 }), { ok: true });
  conferir("mais de 14 dias recusa (1 minuto depois do fim de calendario)", R.validarPromocao({ ...ok, fim: new Date("2026-12-20T03:01:00Z") }), { ok: false, motivo: "dura mais de 14 dias" });
  conferir("o fim de calendario (00:00 SP do 15o dia) passa", R.validarPromocao({ ...ok, fim: new Date("2026-12-20T03:00:00Z") }), { ok: true });
  conferir("14 dias passam", R.validarPromocao({ ...ok, fim: new Date("2026-12-19T03:00:00Z") }), { ok: true });
  // A promocao padrao nao comeca a 00:00 de SP: inicio as 15h, fim = fimDaPromocao.
  const inicioAgora = new Date("2026-12-04T15:00:00-03:00");
  conferir("inicio as 15h SP com o fim padrao passa", R.validarPromocao({ ...ok, inicio: inicioAgora, agora: inicioAgora, fim: R.fimDaPromocao(inicioAgora) }), { ok: true });
  conferir("um minuto depois do fim padrao recusa", R.validarPromocao({ ...ok, inicio: inicioAgora, agora: inicioAgora, fim: new Date(R.fimDaPromocao(inicioAgora).getTime() + 60000) }), { ok: false, motivo: "dura mais de 14 dias" });
  conferir("piso nulo (sem custo) recusa", R.validarPromocao({ ...ok, piso: null }), { ok: false, motivo: "sem custo para conferir o piso" });
  conferir("fim antes do inicio recusa", R.validarPromocao({ ...ok, fim: new Date("2026-12-04T03:00:00Z") }).ok, false);

  // Foco 5: a virada do fuso.
  conferir("fim: 00:00 de Sao Paulo do 15o dia", R.fimDaPromocao(new Date("2026-12-04T15:00:00-03:00")).toISOString(), "2026-12-19T03:00:00.000Z");
  conferir("fim: inicio as 22h SP (01h UTC do dia seguinte) conta o dia de SP", R.fimDaPromocao(new Date("2026-12-04T22:00:00-03:00")).toISOString(), "2026-12-19T03:00:00.000Z");
  conferir("fim: vira o mes", R.fimDaPromocao(new Date("2026-12-20T10:00:00-03:00")).toISOString(), "2027-01-04T03:00:00.000Z");

  // Preco em vigor: so a promocao da loja ativa.
  const prod = { precoVenda: 100 };
  conferir("em vigor: sem promocao", R.precoEmVigor(prod, null), 100);
  conferir("em vigor: loja ativa", R.precoEmVigor(prod, { grupo: "LOJA_BALCAO", situacao: "ATIVA", precoPromocional: 90 }), 90);
  conferir("em vigor: agendada nao vale", R.precoEmVigor(prod, { grupo: "LOJA_BALCAO", situacao: "AGENDADA", precoPromocional: 90 }), 100);
  conferir("em vigor: ML nao muda o preco do Rise", R.precoEmVigor(prod, { grupo: "ML", situacao: "ATIVA", precoPromocional: 90 }), 100);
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

// ---- Loja e balcao (Tarefa 5): Bling e LI falsos, sem rede ----
{
  const { aplicarLojaBalcao, devolverLojaBalcao, conferirDevolvida } = await import("../src/lib/promocoes/lojaBalcao.js");
  const { criarBlingFalso } = await import("./lib/blingFalso.js");
  const { criarLojaIntegradaFalsa } = await import("./lib/lojaIntegradaFalsa.js");
  const agora = new Date("2026-12-10T03:00:00Z");

  const montar = ({ falhasBling = [], liExtra = {} } = {}) => {
    const bling = criarBlingFalso({ produtos: [{ id: 111, codigo: "ZZ-PROMO-LB", nome: "Motor", preco: 100 }], falhas: falhasBling });
    const li = criarLojaIntegradaFalsa({ produtos: [{ id: 401, sku: "ZZ-PROMO-LB", nome: "Motor", preco_cheio: "100.00", preco_custo: "40.00", preco_promocional: null, ...liExtra }] });
    return { bling, li };
  };
  const promocao = (extra = {}) => ({
    precoPromocional: 80,
    precoAntes: {},
    passos: {},
    produto: { sku: "ZZ-PROMO-LB", blingId: "111", precoVenda: 100, anuncios: [{ canal: "LOJA_INTEGRADA", idExterno: "401" }, { canal: "MERCADO_LIVRE", idExterno: "MLB1" }] },
    ...extra,
  });
  const escritas = (falso) => falso.chamadas.filter((c) => ["PATCH", "PUT", "POST"].includes(c.metodo));
  const precoBling = async (bling) => (await bling.get("/produtos/111")).dados.data.preco;
  const precoLI = async (li) => (await li.get("/produto_preco/401")).dados;

  const { bling, li } = montar();
  const a1 = await aplicarLojaBalcao(promocao(), { bling, li, agora });
  conferir("aplicar: situacao ATIVA", a1.situacao, "ATIVA");
  conferir("aplicar: Bling no preco da promocao", await precoBling(bling), 80);
  const lipreco = await precoLI(li);
  conferir("aplicar: LI com promocional, cheio e custo intactos", [Number(lipreco.promocional), lipreco.cheio, lipreco.custo], [80, "100.00", "40.00"]);
  conferir("aplicar: precoAntes", a1.precoAntes, { bling: 100, li: null });
  conferir("aplicar: passos.bling.aplicadoEm", a1.passos.bling.aplicadoEm, agora.toISOString());
  conferir("aplicar: passos.li.aplicadoEm", a1.passos.li.aplicadoEm, agora.toISOString());
  conferir("aplicar: as travas vieram antes da 1a escrita", bling.chamadas.findIndex((c) => c.metodo === "exigirEscrita") < bling.chamadas.findIndex((c) => c.metodo === "PATCH"), true);

  const antesDe2 = [escritas(bling).length, escritas(li).length];
  const a2 = await aplicarLojaBalcao(promocao({ precoAntes: a1.precoAntes, passos: a1.passos }), { bling, li, agora });
  conferir("aplicar de novo: sem 2a escrita", [escritas(bling).length, escritas(li).length], antesDe2);
  conferir("aplicar de novo: segue ATIVA e precoAntes igual", [a2.situacao, a2.precoAntes], ["ATIVA", { bling: 100, li: null }]);

  // Retry depois de o 1o aplicar ter escrito mas nao ter gravado nada: o preco lido ja e o da promocao,
  // e o "antes" nao pode virar 80.
  const retry = await aplicarLojaBalcao(promocao({ precoAntes: { bling: 100, li: null }, passos: {} }), { bling, li, agora });
  conferir("retry: precoAntes nunca vira o da promocao", retry.precoAntes, { bling: 100, li: null });
  conferir("retry: so anota, sem escrever", escritas(bling).length, antesDe2[0]);

  // Falha no meio da aplicacao: Bling 500, LI aplicada; a volta seguinte so refaz o Bling.
  {
    const m = montar({ falhasBling: [{ metodo: "PATCH", caminho: "/produtos/111", status: 500, mensagem: "falhou", vezes: 1 }] });
    const p1 = await aplicarLojaBalcao(promocao(), { ...m, agora });
    conferir("aplicar com Bling 500: APLICANDO, erro no passo do Bling, LI aplicada", [p1.situacao, Boolean(p1.passos.bling.erro), Boolean(p1.passos.li.aplicadoEm), p1.precoAntes], ["APLICANDO", true, true, { bling: 100, li: null }]);
    const liAntes = escritas(m.li).length;
    const p2 = await aplicarLojaBalcao(promocao({ precoAntes: p1.precoAntes, passos: p1.passos }), { ...m, agora });
    conferir("2a volta: ATIVA, LI sem nova escrita, Bling no preco da promocao", [p2.situacao, escritas(m.li).length, await precoBling(m.bling), p2.passos.bling.erro], ["ATIVA", liAntes, 80, null]);
  }

  // Sem anuncio na LI / sem cadastro no Bling: pula, e os dois pulados e falha.
  {
    const m = montar();
    const semLI = await aplicarLojaBalcao(promocao({ produto: { ...promocao().produto, anuncios: [] } }), { ...m, agora });
    conferir("sem anuncio na LI: pulado e o Bling aplica", [semLI.situacao, semLI.passos.li, await precoBling(m.bling)], ["ATIVA", { pulado: "sem anuncio na Loja Integrada" }, 80]);
    const m2 = montar();
    const semBling = await aplicarLojaBalcao(promocao({ produto: { ...promocao().produto, blingId: null } }), { ...m2, agora });
    conferir("sem cadastro no Bling: pulado e a LI aplica", [semBling.situacao, semBling.passos.bling, Number((await precoLI(m2.li)).promocional)], ["ATIVA", { pulado: "sem cadastro no Bling" }, 80]);
    const m3 = montar();
    const nenhum = await aplicarLojaBalcao(promocao({ produto: { sku: "ZZ-PROMO-LB", blingId: null, precoVenda: 100, anuncios: [] } }), { ...m3, agora });
    conferir("os dois pulados: falha, nao ATIVA, sem escrever", [nenhum.situacao, escritas(m3.bling).length + escritas(m3.li).length], ["FALHOU", 0]);
  }

  // Trava recusando: nada escrito em lugar nenhum.
  {
    const m = montar();
    const recusa = { ...m.li, exigirEscrita() { throw new Error("Escrita bloqueada: LI_ESCRITA"); } };
    const r = await aplicarLojaBalcao(promocao(), { bling: m.bling, li: recusa, agora });
    conferir("trava da LI recusa: APLICANDO, nada escrito nem no Bling", [r.situacao, escritas(m.bling).length, escritas(m.li).length, /LI_ESCRITA/.test(r.passos.li.erro)], ["APLICANDO", 0, 0, true]);
  }

  // ---- Devolver ----
  const emVigor = { precoAntes: a1.precoAntes, passos: a1.passos };
  const conf0 = await conferirDevolvida(promocao(emVigor), { bling, li });
  conferir("conferirDevolvida acusa os dois precos que ficaram", [conf0.ok, conf0.diferencas.length], [false, 2]);

  // Foco 1: Bling 500 na devolucao, LI devolve; a 2a volta so faz o PATCH do Bling.
  {
    const m = montar({ falhasBling: [{ metodo: "PATCH", caminho: "/produtos/111", status: 500, mensagem: "falhou", depois: 1, vezes: 1 }] });
    const ap = await aplicarLojaBalcao(promocao(), { ...m, agora }); // o 1o PATCH (aplicar) passa
    const d1 = await devolverLojaBalcao(promocao({ precoAntes: ap.precoAntes, passos: ap.passos }), { ...m, agora });
    conferir("devolver com Bling 500: DEVOLVENDO, nunca ENCERRADA", d1.situacao, "DEVOLVENDO");
    conferir("devolver com Bling 500: LI devolvida, Bling no preco da promocao, erro anotado", [(await precoLI(m.li)).promocional, await precoBling(m.bling), Boolean(d1.passos.li.devolvidoEm), Boolean(d1.passos.bling.erro), d1.passos.bling.devolvidoEm ?? null], [null, 80, true, true, null]);
    const conf = await conferirDevolvida(promocao({ precoAntes: ap.precoAntes }), m);
    conferir("conferirDevolvida acusa o preco que ficou no Bling", [conf.ok, conf.diferencas.length, /Bling/.test(conf.diferencas[0] ?? ""), /R\$80,00/.test(conf.diferencas[0] ?? "")], [false, 1, true, true]);
    const liAntes = escritas(m.li).length;
    const blingAntes = escritas(m.bling).length;
    const d2 = await devolverLojaBalcao(promocao({ precoAntes: ap.precoAntes, passos: d1.passos }), { ...m, agora });
    conferir("2a chamada: ENCERRADA, so o PATCH do Bling, LI nao mexida", [d2.situacao, escritas(m.bling).length - blingAntes, escritas(m.li).length - liAntes, await precoBling(m.bling)], ["ENCERRADA", 1, 0, 100]);
    const conf2 = await conferirDevolvida(promocao({ precoAntes: ap.precoAntes }), m);
    conferir("conferirDevolvida: tudo de volta", [conf2.ok, conf2.diferencas], [true, []]);
    const d3 = await devolverLojaBalcao(promocao({ precoAntes: ap.precoAntes, passos: d2.passos }), { ...m, agora });
    conferir("devolver de novo: nenhuma escrita", [d3.situacao, escritas(m.bling).length - blingAntes, escritas(m.li).length - liAntes], ["ENCERRADA", 1, 0]);
  }

  // LI com promocional anterior (nao nulo) volta a ele; passo pulado nao bloqueia o ENCERRADA.
  {
    const m = montar({ liExtra: { preco_promocional: "95.00" } });
    const ap = await aplicarLojaBalcao(promocao({ produto: { ...promocao().produto, blingId: null } }), { ...m, agora });
    conferir("LI: precoAntes guarda o promocional anterior", ap.precoAntes.li, 95);
    const d = await devolverLojaBalcao(promocao({ produto: { ...promocao().produto, blingId: null }, precoAntes: ap.precoAntes, passos: ap.passos }), { ...m, agora });
    conferir("devolve o promocional anterior e fecha com o Bling pulado", [Number((await precoLI(m.li)).promocional), d.situacao], [95, "ENCERRADA"]);
  }

  // ---- Rodada de correcao 1 da revisao ----
  // 1) Lugar ja aplicado nao e relido nem reescrito: sem trava, sem escrita, e uma leitura que falha nao derruba o ATIVA.
  {
    const m = montar();
    const ap = await aplicarLojaBalcao(promocao(), { ...m, agora });
    await m.bling.patch("/produtos/111", { preco: 70 }); // o dono mexeu no balcao depois de aplicado
    const blingAntes = escritas(m.bling).length;
    const liAntes = escritas(m.li).length;
    const quebrado = { ...m.bling, get: async () => { throw new Error("rede caiu"); } };
    const r = await aplicarLojaBalcao(promocao({ precoAntes: ap.precoAntes, passos: ap.passos }), { bling: quebrado, li: m.li, agora });
    conferir("ja aplicado: nao reescreve, leitura que falha nao derruba o ATIVA", [r.situacao, escritas(m.bling).length, escritas(m.li).length - liAntes, r.erro], ["ATIVA", blingAntes, 0, null]);
    conferir("ja aplicado: nem pede a trava de novo", m.bling.chamadas.filter((c) => c.metodo === "exigirEscrita").length, 1);
  }

  // 2) Lugar que virou "pulado" depois de aplicado: o passo antigo fica, e devolver/conferir acusam em vez de fechar.
  {
    const m = montar();
    const ap = await aplicarLojaBalcao(promocao(), { ...m, agora });
    const semLI = { ...promocao().produto, anuncios: [] };
    const reap = await aplicarLojaBalcao(promocao({ produto: semLI, precoAntes: ap.precoAntes, passos: ap.passos }), { ...m, agora });
    conferir("pulado depois de aplicado: aplicar mantem o aplicadoEm", [reap.passos.li.aplicadoEm, reap.passos.li.pulado], [agora.toISOString(), "sem anuncio na Loja Integrada"]);
    const d = await devolverLojaBalcao(promocao({ produto: semLI, precoAntes: ap.precoAntes, passos: reap.passos }), { ...m, agora });
    conferir("pulado depois de aplicado: devolver nao encerra, pede conferir a mao", [d.situacao, /conferir à mão/.test(d.passos.li.erro), d.passos.li.devolvidoEm ?? null, d.passos.bling.devolvidoEm ? true : false, await precoBling(m.bling)], ["DEVOLVENDO", true, null, true, 100]);
    const c = await conferirDevolvida(promocao({ produto: semLI, precoAntes: ap.precoAntes }), m);
    conferir("pulado depois de aplicado: conferirDevolvida acusa", [c.ok, c.diferencas.length, /Loja Integrada/.test(c.diferencas[0] ?? "")], [false, 1, true]);
  }

  // 3) Nada se escreve sem saber como voltar: leitura sem preco utilizavel vira erro, sem escrita.
  {
    const m = montar();
    const semPreco = { ...m.bling, get: async () => ({ ok: true, status: 200, dados: { data: {} } }) };
    const r = await aplicarLojaBalcao(promocao({ produto: { ...promocao().produto, anuncios: [] } }), { bling: semPreco, li: m.li, agora });
    conferir("Bling sem preco na leitura: nao escreve, APLICANDO, sem precoAntes", [r.situacao, escritas(m.bling).length, "bling" in r.precoAntes, Boolean(r.passos.bling.erro)], ["APLICANDO", 0, false, true]);
    const m2 = montar({ liExtra: { preco_cheio: null } });
    const r2 = await aplicarLojaBalcao(promocao({ produto: { ...promocao().produto, blingId: null } }), { ...m2, agora });
    conferir("LI sem cheio na leitura: nao escreve, APLICANDO", [r2.situacao, escritas(m2.li).length, "li" in r2.precoAntes, Boolean(r2.passos.li.erro)], ["APLICANDO", 0, false, true]);
  }
}
} finally {
  await limpar();
  await prisma.$disconnect();
}

console.log(falhas ? `\n${falhas} FALHA(S)` : "\ntudo certo");
process.exit(falhas ? 1 : 0);
