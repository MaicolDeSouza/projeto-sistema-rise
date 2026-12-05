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

// ---- Vitrine: o que Produtos e o cadastro mostram da promocao ATIVA (Tarefa 12), sem banco ----
{
  const { promocoesDaVitrine, vitrineDosProdutos } = await import("../src/lib/promocoes/vitrine.js");
  const p = (grupo, preco, extra = {}) => ({ grupo, situacao: "ATIVA", precoPromocional: preco, fim: new Date("2026-12-12T03:00:00Z"), ...extra });
  const kit = (codigo) => ({ dados: { composicao: { codigo } } });
  const v0 = promocoesDaVitrine([], "A1");
  conferir("Vitrine: sem promocao", v0, { loja: null, ml: null });
  const v1 = promocoesDaVitrine([p("LOJA_BALCAO", "90.00")], "A1");
  conferir("Vitrine: loja", [v1.loja.preco, v1.loja.fim, v1.ml], [90, "2026-12-12T03:00:00.000Z", null]);
  conferir("Vitrine: promocao que nao esta ATIVA nao entra", promocoesDaVitrine([{ ...p("LOJA_BALCAO", 90), situacao: "AGENDADA" }], "A1"), { loja: null, ml: null });
  const v2 = promocoesDaVitrine([p("ML", 80, { anuncio: kit("A1_3") }), p("ML", 95, { anuncio: { dados: {} } })], "A1");
  conferir("Vitrine: ML mostra o anuncio de 1 un., mesmo mais caro", v2.ml.preco, 95);
  const v3 = promocoesDaVitrine([p("ML", 80, { anuncio: kit("A1_3") }), p("ML", 70, { anuncio: kit("A1_5") })], "A1");
  conferir("Vitrine: sem o de 1 un., o menor preco", v3.ml.preco, 70);
  const v4 = promocoesDaVitrine([p("ML", 80, { anuncio: kit("A1") }), p("ML", 60, { anuncio: kit("A1_3") })], "A1");
  conferir("Vitrine: codigo igual ao SKU conta como 1 un.", v4.ml.preco, 80);
  const mapa = vitrineDosProdutos([{ ...p("LOJA_BALCAO", 50), produtoId: "x" }], (id) => id);
  conferir("Vitrine: mapa por produto so com quem tem", [mapa.has("x"), mapa.has("y"), mapa.get("x").loja.preco], [true, false, 50]);
}

// ---- Revisao final: o aviso mostra o preco encontrado e a acao de criar so aceita o que a tela manda, sem banco ----
{
  const { lugaresComPrecoDaPromocao } = await import("../src/lib/promocoes/falha.js");
  const passo = (extra = {}) => ({ aplicadoEm: "2026-12-10T03:00:00.000Z", ...extra });
  conferir("falha: o lugar mostra o preco ENCONTRADO pela conferencia", lugaresComPrecoDaPromocao({ precoPromocional: 80, passos: { bling: passo({ encontrado: 79.9 }), li: passo() } }), ["Bling R$79,90", "Loja Integrada R$80,00"]);

  const { entradaDaTela } = await import("../src/lib/promocoes/regras.js");
  const forjada = { produtoId: "p1", grupo: "ML", anuncioId: "a1", precoPromocional: 50, inicio: "2026-12-10", fim: "2026-12-20", tipoML: "DEAL", campanhaId: "C-FORJADA", mlBancaPercentual: 90, outro: "x" };
  conferir("criarPromocaoAcao: tipoML, campanhaId e mlBancaPercentual do cliente nao passam", entradaDaTela(forjada), { produtoId: "p1", grupo: "ML", anuncioId: "a1", precoPromocional: 50, inicio: "2026-12-10", fim: "2026-12-20" });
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

// ---- Registro, rotina do worker, conferencia diaria e Sair (Tarefa 6): Bling e LI falsos, sem rede ----
{
  const { criarPromocao, sairDaPromocao, reabrirPromocao, pegarParaAplicar, pegarParaDevolver } = await import("../src/lib/promocoes/banco.js");
  const { rodarPromocoes } = await import("../src/lib/promocoes/rotina.js");
  // Segundo guarda (restricoes.md): a rotina so olha produtos ZZ-PROMO-*; e nao roda se ha promocao aberta de produto real.
  // Aberta, FALHOU ou ENCERRADA nos ultimos 7 dias (a conferencia diaria as leria): tudo isso e de produto real.
  const abertasReais = await prisma.promocao.count({ where: { OR: [{ situacao: { in: ["AGENDADA", "APLICANDO", "ATIVA", "DEVOLVENDO", "FALHOU"] } }, { situacao: "ENCERRADA", fim: { gte: new Date(Date.now() - 8 * 86400000) } }], produto: { sku: { not: { startsWith: "ZZ-PROMO-" } } } } });
  if (abertasReais > 0) throw new Error(`Ha ${abertasReais} promocao(oes) aberta(s), falhada(s) ou encerrada(s) ha pouco, de produto real neste banco: o teste nao roda aqui.`);
  const ESCOPO = { skuPrefixo: "ZZ-PROMO-" };
  const rodar = (opcoes = {}) => rodarPromocoes({ filtro: ESCOPO, ...opcoes });
  const { fimDaPromocao } = await import("../src/lib/promocoes/regras.js");
  const { avisosDevidos } = await import("../src/lib/telegram/avisos.js");
  const { mensagemDoAviso } = await import("../src/lib/telegram/texto.js");
  const { criarBlingFalso } = await import("./lib/blingFalso.js");
  const { criarLojaIntegradaFalsa } = await import("./lib/lojaIntegradaFalsa.js");

  const inicio = new Date("2026-12-10T03:00:00Z");
  const fim = fimDaPromocao(inicio);
  const agora = new Date("2026-12-10T12:00:00Z");
  const mais = (data, minutos) => new Date(data.getTime() + minutos * 60000);
  // Cartao 5% + R$0,50: com custo 40 e imposto 6% o piso da LI e 45,51 e o do balcao 42,55.
  const taxasLI = { pagamento: [{ tipo: "cartao_credito", percentual: 0.05, fixa: 0.5 }], padrao: { percentual: 0, fixa: 0, frete: 0 } };
  const opcoes = { login: "teste", agora, taxasLI };
  const escritas = (falso) => falso.chamadas.filter((c) => ["PATCH", "PUT", "POST"].includes(c.metodo));
  const precoBling = async (bling, id) => (await bling.get(`/produtos/${id}`)).dados.data.preco;

  // Cada trecho comeca sem nenhuma promocao ZZ: a rotina pega QUALQUER promocao aberta do banco, e as deixadas por um
  // trecho (ou pelo bloco de schema la de cima) seriam aplicadas pelos falsos do seguinte.
  const zerar = () => prisma.promocao.deleteMany({ where: { produto: { sku: { startsWith: "ZZ-PROMO-" } } } });
  await zerar();

  // Um produto da rodada: no banco, no Bling falso e na LI falsa, com o mesmo codigo.
  let seq = 0;
  const novo = async ({ comLI = true, extra = {} } = {}) => {
    seq += 1;
    const sku = `ZZ-PROMO-R${seq}`;
    const p = await prisma.produto.create({
      data: { sku, tituloBase: `ZZ Rodada ${seq}`, precoVenda: 100, custo: 40, conferido: true, blingId: String(110 + seq), ...extra },
    });
    if (comLI) await prisma.anuncio.create({ data: { produtoId: p.id, canal: "LOJA_INTEGRADA", status: "PUBLICADO", idExterno: String(400 + seq) } });
    return { p, sku, blingId: 110 + seq, liId: 400 + seq };
  };
  const falsos = (itens, { falhasBling = [] } = {}) => {
    const bling = criarBlingFalso({ produtos: itens.map((i) => ({ id: i.blingId, codigo: i.sku, nome: i.sku, preco: 100 })), falhas: falhasBling });
    const li = criarLojaIntegradaFalsa({ produtos: itens.map((i) => ({ id: i.liId, sku: i.sku, nome: i.sku, preco_cheio: "100.00", preco_custo: "40.00", preco_promocional: null })) });
    return { bling, li };
  };
  // O dono mexeu no Bling por fora: libera a escrita do falso e muda o preco.
  const mudarNoBling = async (bling, id, preco) => {
    bling.exigirEscrita("ZZ");
    await bling.patch(`/produtos/${id}`, { preco });
  };
  const dadosDe = (item, extra = {}) => ({ produtoId: item.p.id, grupo: "LOJA_BALCAO", precoPromocional: 80, inicio, fim, ...extra });
  const recarregar = (id) => prisma.promocao.findUnique({ where: { id } });
  const recusou = async (fazer) => {
    try {
      await fazer();
      return null;
    } catch (e) {
      return String(e?.message ?? e);
    }
  };

  // ---- criarPromocao: o servidor recalcula o piso e recusa o que esta fora da regra ----
  const a = await novo();
  const criada = await criarPromocao(dadosDe(a), opcoes);
  conferir("criar: nasce AGENDADA, sem precoAntes, com quem criou", [criada.situacao, criada.precoAntes, criada.origem, criada.criadoPor], ["AGENDADA", {}, "RISE", "teste"]);
  conferir("criar: segunda aberta do mesmo produto e recusada com o motivo", /já tem uma promoção/.test((await recusou(() => criarPromocao(dadosDe(a), opcoes))) ?? ""), true);

  const b = await novo();
  conferir("criar: abaixo do piso da LI (45,51) recusa", /piso de R\$45,51/.test((await recusou(() => criarPromocao(dadosDe(b, { precoPromocional: 44 }), opcoes))) ?? ""), true);
  conferir("criar: sem custo recusa", /sem custo/.test((await recusou(async () => { const s = await novo({ extra: { custo: null } }); await criarPromocao(dadosDe(s), opcoes); })) ?? ""), true);
  conferir("criar: preco igual ao da tabela recusa", /abaixo do preço/.test((await recusou(() => criarPromocao(dadosDe(b, { precoPromocional: 100 }), opcoes))) ?? ""), true);
  conferir("criar: produto nao conferido recusa", /Conferido/.test((await recusou(async () => { const s = await novo({ extra: { conferido: false } }); await criarPromocao(dadosDe(s), opcoes); })) ?? ""), true);
  conferir("criar: Servico recusa", /Servi/.test((await recusou(async () => { const s = await novo({ extra: { servico: true } }); await criarPromocao(dadosDe(s), opcoes); })) ?? ""), true);
  conferir("criar: Insumo recusa", /Insumo/.test((await recusou(async () => { const s = await novo({ extra: { insumo: true } }); await criarPromocao(dadosDe(s), opcoes); })) ?? ""), true);
  conferir("criar: kit fora da Loja e balcao", /kit/i.test((await recusou(async () => { const s = await novo({ extra: { tipo: "COMPOSICAO" } }); await criarPromocao(dadosDe(s), opcoes); })) ?? ""), true);
  conferir("criar: mais de 14 dias recusa", /14 dias/.test((await recusou(() => criarPromocao(dadosDe(b, { fim: mais(fim, 60) }), opcoes))) ?? ""), true);
  conferir("criar: produto que nao existe recusa", /não encontrei/i.test((await recusou(() => criarPromocao(dadosDe(b, { produtoId: "nao-existe" }), opcoes))) ?? ""), true);

  // ---- A rotina: AGENDADA que chegou -> ATIVA; ATIVA que passou do fim -> ENCERRADA ----
  {
    const f = falsos([a]);
    const antes = await rodar({ ...f, agora: mais(inicio, -60) });
    conferir("rotina: antes do inicio nada acontece e nada e escrito", [antes.aplicadas, escritas(f.bling).length, (await recarregar(criada.id)).situacao], [0, 0, "AGENDADA"]);

    const r = await rodar({ ...f, agora });
    const ativa = await recarregar(criada.id);
    conferir("rotina: AGENDADA com inicio passado vira ATIVA", [r.aplicadas, ativa.situacao, ativa.tentativas, ativa.erro], [1, "ATIVA", 0, null]);
    conferir("rotina: o Bling e a LI estao no preco da promocao e o precoAntes foi gravado", [await precoBling(f.bling, a.blingId), Number((await f.li.get(`/produto_preco/${a.liId}`)).dados.promocional), [ativa.precoAntes.bling, ativa.precoAntes.li]], [80, 80, [100, null]]);
    conferir("rotina: o precoVenda do Rise nunca muda", Number((await prisma.produto.findUnique({ where: { id: a.p.id } })).precoVenda), 100);
    conferir("rotina: ATIVA antes do fim nao e tocada", [(await rodar({ ...f, agora: mais(agora, 60) })).devolvidas, escritas(f.bling).length], [0, 1]);

    const d = await rodar({ ...f, agora: mais(fim, 1) });
    const encerrada = await recarregar(criada.id);
    conferir("rotina: ATIVA com fim passado vira ENCERRADA e devolve o preco", [d.devolvidas, encerrada.situacao, await precoBling(f.bling, a.blingId), (await f.li.get(`/produto_preco/${a.liId}`)).dados.promocional], [1, "ENCERRADA", 100, null]);
  }

  // ---- Foco 3: duas voltas ao mesmo tempo, uma so aplica ----
  {
    await zerar();
    const c = await novo();
    const p = await criarPromocao(dadosDe(c), opcoes);
    const f = falsos([c]);
    const [r1, r2] = await Promise.all([rodar({ ...f, agora }), rodar({ ...f, agora })]);
    conferir("foco 3: duas voltas ao mesmo tempo, o Bling recebe um PATCH so", [escritas(f.bling).filter((x) => x.metodo === "PATCH").length, r1.aplicadas + r2.aplicadas, (await recarregar(p.id)).situacao], [1, 1, "ATIVA"]);

    await zerar();
    const e = await novo();
    const pe = await criarPromocao(dadosDe(e), opcoes);
    const tomada = await pegarParaAplicar(agora, ESCOPO);
    conferir("pegarParaAplicar entrega a promocao com o produto e marca APLICANDO", [tomada?.id, tomada?.situacao, tomada?.produto?.sku, tomada?.tentativas], [pe.id, "APLICANDO", e.sku, 1]);
    conferir("pegarParaAplicar: a mesma nao sai duas vezes", await pegarParaAplicar(agora, ESCOPO), null);
    conferir("pegarParaDevolver: nada a devolver", await pegarParaDevolver(agora, ESCOPO), null);
  }

  // ---- Sair da promocao ----
  {
    await zerar();
    const g = await novo();
    const pg = await criarPromocao(dadosDe(g), opcoes);
    const f = falsos([g]);
    const cancelada = await sairDaPromocao(pg.id, { login: "maicol", agora });
    conferir("sair de AGENDADA: CANCELADA, sem nenhuma chamada ao Bling nem a LI", [cancelada.situacao, cancelada.encerradoPor, f.bling.chamadas.length, f.li.chamadas.length], ["CANCELADA", "maicol", 0, 0]);
    await rodar({ ...f, agora });
    conferir("a CANCELADA nunca e aplicada", [escritas(f.bling).length, (await recarregar(pg.id)).situacao], [0, "CANCELADA"]);
    conferir("sair de novo recusa com o motivo", /já foi cancelada/.test((await recusou(() => sairDaPromocao(pg.id, { login: "maicol", agora }))) ?? ""), true);

    const h = await novo();
    const ph = await criarPromocao(dadosDe(h), opcoes);
    const fh = falsos([h]);
    await rodar({ ...fh, agora });
    const saindo = await sairDaPromocao(ph.id, { login: "maicol", agora: mais(agora, 30) });
    conferir("sair de ATIVA: DEVOLVENDO com fim = agora", [saindo.situacao, saindo.fim.toISOString(), saindo.encerradoPor], ["DEVOLVENDO", mais(agora, 30).toISOString(), "maicol"]);
    const dv = await rodar({ ...fh, agora: mais(agora, 31) });
    conferir("e a rotina devolve na volta seguinte", [dv.devolvidas, (await recarregar(ph.id)).situacao, await precoBling(fh.bling, h.blingId)], [1, "ENCERRADA", 100]);
  }

  // ---- Reabrir a CANCELADA (pedido do dono em 04/12/2026: "pode ter a opcao de reabrir") ----
  {
    await zerar();
    const r = await novo();
    const antes = new Date("2026-12-09T12:00:00Z");
    // Criada na vespera para comecar hoje; cancelada; reaberta hoje no meio do dia: o inicio passa a ser agora (nao volta ao passado).
    const pr = await criarPromocao(dadosDe(r), { ...opcoes, agora: antes });
    await sairDaPromocao(pr.id, { login: "maicol", agora: antes });
    const reaberta = await reabrirPromocao(pr.id, { ...opcoes, login: "maicol" });
    conferir("reabrir: nova AGENDADA com o mesmo preco e fim, inicio = agora", [reaberta.situacao, Number(reaberta.precoPromocional), reaberta.fim.toISOString(), reaberta.inicio.toISOString(), reaberta.criadoPor], ["AGENDADA", 80, fim.toISOString(), agora.toISOString(), "maicol"]);
    const velha = await recarregar(pr.id);
    conferir("reabrir: a cancelada fica de historico, marcada com a nova", [velha.situacao, velha.passos?.reabertaComo], ["CANCELADA", reaberta.id]);
    conferir("reabrir de novo recusa", /já foi reaberta/.test((await recusou(() => reabrirPromocao(pr.id, opcoes))) ?? ""), true);
    conferir("reabrir AGENDADA recusa", /só promoção cancelada/i.test((await recusou(() => reabrirPromocao(reaberta.id, opcoes))) ?? ""), true);
    const fr = falsos([r]);
    await rodar({ ...fr, agora });
    conferir("reabrir: a rotina aplica a reaberta", [(await recarregar(reaberta.id)).situacao, await precoBling(fr.bling, r.blingId)], ["ATIVA", 80]);
    const { listarParaCentral: listaR } = await import("../src/lib/promocoes/lista.js");
    const reabertaNaLista = (await listaR({ busca: r.sku, parados: false, agora })).linhas[0]?.loja ?? null;
    conferir("lista: reaberta mostra a nova (ATIVA), nao a cancelada", [reabertaNaLista?.situacao, reabertaNaLista?.reabrivel], ["ATIVA", false]);

    // Cancelada que ja passou do fim: nao ha o que reabrir.
    await zerar();
    const s = await novo();
    const ps = await criarPromocao(dadosDe(s), opcoes);
    await sairDaPromocao(ps.id, { login: "maicol", agora });
    conferir("reabrir depois do fim recusa", /já passou do fim/.test((await recusou(() => reabrirPromocao(ps.id, { ...opcoes, agora: mais(fim, 1) }))) ?? ""), true);
    // O piso vale de novo: custo que subiu acima do preco da promocao recusa (a regra e a do criar).
    await prisma.produto.update({ where: { id: s.p.id }, data: { custo: 90 } });
    conferir("reabrir confere o piso de novo", /Não dá para criar a promoção/.test((await recusou(() => reabrirPromocao(ps.id, opcoes))) ?? ""), true);
    conferir("reabrir recusado nao marca a cancelada", (await recarregar(ps.id)).passos?.reabertaComo ?? null, null);
    // A lista mostra a cancelada (com o Reabrir) enquanto nao passou do fim e nao foi reaberta; aberta do mesmo lugar ganha dela.
    const { listarParaCentral: lista } = await import("../src/lib/promocoes/lista.js");
    const celula = async (sku, quando) => (await lista({ busca: sku, parados: false, agora: quando })).linhas[0]?.loja ?? null;
    const naLista = await celula(s.sku, agora);
    conferir("lista: cancelada aparece com Reabrir", [naLista?.situacao, naLista?.reabrivel], ["CANCELADA", true]);
    conferir("lista: cancelada depois do fim some", await celula(s.sku, mais(fim, 1)), null);
  }

  // ---- 3 falhas -> FALHOU e um aviso so ----
  {
    await zerar();
    const i = await novo();
    const pi = await criarPromocao(dadosDe(i), opcoes);
    const f = falsos([i], { falhasBling: [{ metodo: "PATCH", caminho: `/produtos/${i.blingId}`, status: 500, mensagem: "Bling fora", vezes: 99 }] });
    const v1 = await rodar({ ...f, agora });
    const t1 = await recarregar(pi.id);
    conferir("falha 1: segue APLICANDO, espera 10 min, 1 tentativa", [v1.falhas, t1.situacao, t1.tentativas, t1.proximaTentativaEm.toISOString()], [1, "APLICANDO", 1, mais(agora, 10).toISOString()]);
    conferir("falha 1: a LI aplicou e o passo do Bling guarda o erro", [Boolean(t1.passos.li.aplicadoEm), Boolean(t1.passos.bling.erro), [t1.precoAntes.bling, t1.precoAntes.li]], [true, true, [100, null]]);
    const cedo = await rodar({ ...f, agora: mais(agora, 5) });
    conferir("antes dos 10 min nao tenta de novo", [cedo.falhas, (await recarregar(pi.id)).tentativas], [0, 1]);
    await rodar({ ...f, agora: mais(agora, 11) });
    const t2 = await recarregar(pi.id);
    conferir("falha 2: ainda APLICANDO", [t2.situacao, t2.tentativas], ["APLICANDO", 2]);
    conferir("falha 2: nenhum aviso ainda", (await avisosDevidos("promocaoFalhou", { agora: mais(agora, 12).getTime() })).filter((x) => x.chave === `promocao-falhou:${pi.id}`).length, 0);
    const v3 = await rodar({ ...f, agora: mais(agora, 22) });
    const t3 = await recarregar(pi.id);
    // Revisao final, achado 2: a LI tinha aplicado; em vez de FALHOU com o preco da promocao preso na LI, a rotina desfaz
    // sozinha (DEVOLVENDO com fim = agora) e, na mesma volta, devolve e encerra.
    conferir("falha 3 com a LI aplicada: desfaz sozinha e encerra na mesma volta, fim = agora", [v3.falhas, v3.devolvidas, t3.situacao, t3.fim.toISOString(), Boolean(t3.passos.aplicacaoFalhou)], [1, 1, "ENCERRADA", mais(agora, 22).toISOString(), true]);
    conferir("falha 3: a LI voltou sem promocional e o Bling segue em 100", [(await f.li.get(`/produto_preco/${i.liId}`)).dados.promocional, await precoBling(f.bling, i.blingId)], [null, 100]);
    const devidos = (await avisosDevidos("promocaoFalhou", { agora: mais(agora, 23).getTime() })).filter((x) => x.chave.endsWith(pi.id));
    conferir("falha 3: um aviso so, o da promocao desfeita", devidos.map((x) => x.chave), [`promocao-desfeita:${pi.id}`]);
    const texto = mensagemDoAviso("promocaoFalhou", devidos[0]?.dados);
    conferir("o aviso diz o produto, que falhou ao aplicar, o lugar e o preco que ficou", [texto.texto.includes(i.sku), /falhou ao aplicar/.test(texto.texto), /Loja Integrada R\$80,00/.test(texto.texto), /devolvendo o preço de antes/.test(texto.texto), texto.caminho], [true, true, true, true, "/canais-de-venda/promocoes"]);
    const v4 = await rodar({ ...f, agora: mais(agora, 40) });
    conferir("depois de desfeita a rotina nao mexe mais", [v4.falhas, v4.aplicadas, v4.devolvidas], [0, 0, 0]);
    conferir("depois de desfeita da para criar outra", (await criarPromocao(dadosDe(i), { ...opcoes, agora: mais(agora, 41) })).situacao, "AGENDADA");
    const nada = await novo();
    const falhouVazia = await prisma.promocao.create({ data: { produtoId: nada.p.id, grupo: "LOJA_BALCAO", precoPromocional: 80, precoAntes: {}, inicio, fim, situacao: "FALHOU", origem: "RISE", erro: "Ao aplicar: nada" } });
    conferir("FALHOU sem nada aplicado: Sair segue recusando e criar outra passa", [/falhou/.test((await recusou(() => sairDaPromocao(falhouVazia.id, { login: "maicol", agora }))) ?? ""), (await criarPromocao(dadosDe(nada), opcoes)).situacao], [true, "AGENDADA"]);
  }

  // ---- Revisao final, achado 2: o Bling aplica, a LI falha 3 vezes -> o Bling volta sozinho, com um aviso ----
  {
    await zerar();
    const n = await novo();
    const pn = await criarPromocao(dadosDe(n), opcoes);
    const f = falsos([n]);
    f.li.falhas = { [`PUT /produto_preco/${n.liId}`]: 500 };
    await rodar({ ...f, agora });
    conferir("meia aplicacao: depois da 1a volta o Bling esta na promocao e a LI nao", [await precoBling(f.bling, n.blingId), (await recarregar(pn.id)).situacao], [80, "APLICANDO"]);
    await rodar({ ...f, agora: mais(agora, 11) });
    const v3 = await rodar({ ...f, agora: mais(agora, 22) });
    const t = await recarregar(pn.id);
    conferir("meia aplicacao: LI falha 3 vezes, o Bling volta a 100 sem ninguem clicar", [await precoBling(f.bling, n.blingId), t.situacao, v3.devolvidas, Boolean(t.passos.bling.devolvidoEm)], [100, "ENCERRADA", 1, true]);
    const devidos = (await avisosDevidos("promocaoFalhou", { agora: mais(agora, 23).getTime() })).filter((x) => x.chave.endsWith(pn.id));
    conferir("meia aplicacao: um aviso so, dizendo que o Bling ficou com a promocao", [devidos.length, /Bling R\$80,00/.test(mensagemDoAviso("promocaoFalhou", devidos[0]?.dados).texto)], [1, true]);
  }

  // ---- Promocao presa em DEVOLVENDO (lugar que virou pulado) acaba FALHOU depois de 3 tentativas ----
  {
    await zerar();
    const j = await novo({ comLI: false });
    const pj = await prisma.promocao.create({
      data: {
        produtoId: j.p.id, grupo: "LOJA_BALCAO", precoPromocional: 80, inicio, fim, situacao: "ATIVA", origem: "RISE",
        precoAntes: { bling: 100, li: null }, passos: { bling: { aplicadoEm: agora.toISOString() }, li: { aplicadoEm: agora.toISOString() } },
      },
    });
    const f = falsos([j]);
    await mudarNoBling(f.bling, j.blingId, 80);
    for (let volta = 0; volta < 3; volta++) await rodar({ ...f, agora: mais(fim, 1 + volta * 11) });
    const t = await recarregar(pj.id);
    conferir("DEVOLVENDO preso (conferir a mao): FALHOU na 3a, com o aviso de devolucao", [t.situacao, t.tentativas, /^Ao devolver:/.test(t.erro), /conferir à mão/.test(t.erro)], ["FALHOU", 3, true, true]);
    conferir("e o Bling ja tinha voltado ao preco de antes (so o lugar pulado falhou)", await precoBling(f.bling, j.blingId), 100);
  }

  // ---- Conferencia diaria das ENCERRADA dos ultimos 7 dias ----
  {
    await zerar();
    const k = await novo();
    const l = await novo();
    const f = falsos([k, l]);
    await mudarNoBling(f.bling, k.blingId, 80); // o preco de K nao voltou
    const encerrada = (item) =>
      prisma.promocao.create({
        data: {
          produtoId: item.p.id, grupo: "LOJA_BALCAO", precoPromocional: 80, inicio, fim, situacao: "ENCERRADA", origem: "RISE",
          precoAntes: { bling: 100, li: null }, passos: { bling: { aplicadoEm: inicio.toISOString(), devolvidoEm: fim.toISOString() }, li: { aplicadoEm: inicio.toISOString(), devolvidoEm: fim.toISOString() } },
        },
      });
    const pk = await encerrada(k);
    const pl = await encerrada(l);
    const hoje = mais(fim, 60);
    const c1 = await rodar({ ...f, agora: hoje });
    const tk = await recarregar(pk.id);
    const tl = await recarregar(pl.id);
    conferir("conferencia: o preco que nao voltou vira FALHOU com o que ficou", [c1.conferidas, tk.situacao, /^Conferência:/.test(tk.erro), /R\$80,00/.test(tk.erro)], [2, "FALHOU", true, true]);
    conferir("conferencia: o que voltou fica ENCERRADA com conferidaEm", [tl.situacao, tl.conferidaEm?.toISOString()], ["ENCERRADA", hoje.toISOString()]);
    conferir("conferencia: o aviso promocaoFalhou sai para a que nao voltou", (await avisosDevidos("promocaoFalhou", { agora: hoje.getTime() + 1000 })).some((x) => x.chave === `promocao-falhou:${pk.id}`), true);
    const c2 = await rodar({ ...f, agora: mais(hoje, 120) });
    conferir("conferencia: so uma vez por dia", c2.conferidas, 0);
    const velha = await encerrada(await novo());
    await prisma.promocao.update({ where: { id: velha.id }, data: { fim: mais(fim, -8 * 24 * 60) } });
    const c3 = await rodar({ ...f, agora: mais(hoje, 25 * 60) });
    conferir("conferencia: no dia seguinte confere de novo, e a de mais de 7 dias nao entra", c3.conferidas, 1);

    // O preco que nao voltou: o lugar conta como aplicado e NAO devolvido, entao bloqueia nova promocao e o Sair desfaz.
    conferir("conferencia: o passo do Bling perde o devolvidoEm e guarda o preco encontrado", [Boolean(tk.passos.bling.aplicadoEm), tk.passos.bling.devolvidoEm ?? null, tk.passos.bling.encontrado, Boolean(tk.passos.li.devolvidoEm)], [true, null, 80, true]);
    conferir("FALHOU da conferencia: criar outra recusa", /onfira à mão/.test((await recusou(() => criarPromocao(dadosDe(k), { ...opcoes, agora: mais(hoje, 26 * 60) }))) ?? ""), true);
    const volta = await sairDaPromocao(pk.id, { login: "maicol", agora: mais(hoje, 26 * 60) });
    conferir("FALHOU da conferencia: Sair vai para DEVOLVENDO", [volta.situacao, volta.tentativas], ["DEVOLVENDO", 0]);
    await rodar({ ...f, agora: mais(hoje, 26 * 60 + 1) });
    conferir("e a devolucao reescreve o preco de antes: ENCERRADA com o Bling em 100", [(await recarregar(pk.id)).situacao, await precoBling(f.bling, k.blingId)], ["ENCERRADA", 100]);
  }

  // ---- Revisao final, achado 1: so o preco da PROMOCAO prova que nao voltou ----
  {
    await zerar();
    const q = await novo();
    const r = await novo();
    const f = falsos([q, r]);
    const encerrada = (item) =>
      prisma.promocao.create({
        data: {
          produtoId: item.p.id, grupo: "LOJA_BALCAO", precoPromocional: 80, inicio, fim, situacao: "ENCERRADA", origem: "RISE",
          precoAntes: { bling: 100, li: null }, passos: { bling: { aplicadoEm: inicio.toISOString(), devolvidoEm: fim.toISOString() }, li: { aplicadoEm: inicio.toISOString(), devolvidoEm: fim.toISOString() } },
        },
      });
    // Q: depois do fim o dono remarcou (o Bling foi a 90 e a LI ficou com um promocional de 85). R: o Bling ficou nos 80 da promocao.
    await mudarNoBling(f.bling, q.blingId, 90);
    f.li.exigirEscrita("ZZ");
    await f.li.put(`/produto_preco/${q.liId}`, { cheio: "100.00", custo: "40.00", promocional: 85, sob_consulta: false });
    await mudarNoBling(f.bling, r.blingId, 80);
    const pq = await encerrada(q);
    const pr = await encerrada(r);
    const hoje = mais(fim, 60);
    await rodar({ ...f, agora: hoje });
    const tq = await recarregar(pq.id);
    const devidos = await avisosDevidos("promocaoFalhou", { agora: hoje.getTime() + 1000 });
    conferir("remarcado depois do fim (Bling e LI num 3o preco): segue ENCERRADA, conferida e sem aviso", [tq.situacao, tq.conferidaEm?.toISOString(), devidos.some((x) => x.chave.endsWith(pq.id))], ["ENCERRADA", hoje.toISOString(), false]);
    conferir("remarcado: nada foi escrito por cima do preco novo", [await precoBling(f.bling, q.blingId), Number((await f.li.get(`/produto_preco/${q.liId}`)).dados.promocional)], [90, 85]);
    const tr = await recarregar(pr.id);
    const aviso = devidos.find((x) => x.chave === `promocao-falhou:${pr.id}`);
    conferir("Bling ainda no preco da promocao: FALHOU com o aviso", [tr.situacao, Boolean(aviso)], ["FALHOU", true]);
    conferir("o aviso mostra o preco que ficou de verdade", /Preço da promoção que ficou: Bling R\$80,00/.test(mensagemDoAviso("promocaoFalhou", aviso?.dados).texto), true);
  }

  // ---- Revisao final, minor do T6: a conferencia na mesma volta da devolucao (cache da LI) nao dispara ----
  {
    await zerar();
    const s = await novo();
    const f = falsos([s]);
    await mudarNoBling(f.bling, s.blingId, 80);
    f.li.exigirEscrita("ZZ");
    await f.li.put(`/produto_preco/${s.liId}`, { cheio: "100.00", custo: "40.00", promocional: 80, sob_consulta: false });
    const ps = await prisma.promocao.create({
      data: {
        produtoId: s.p.id, grupo: "LOJA_BALCAO", precoPromocional: 80, inicio, fim, situacao: "ATIVA", origem: "RISE",
        precoAntes: { bling: 100, li: null }, passos: { bling: { aplicadoEm: inicio.toISOString() }, li: { aplicadoEm: inicio.toISOString() } },
      },
    });
    // A LI escreve, mas a leitura ainda vem do cache com o promocional da promocao.
    const velha = { ok: true, status: 200, dados: { cheio: "100.00", custo: "40.00", promocional: "80.00", sob_consulta: false } };
    const liEmCache = { ...f.li, get: async (caminho) => (caminho === `/produto_preco/${s.liId}` ? velha : f.li.get(caminho)) };
    const v1 = await rodar({ bling: f.bling, li: liEmCache, agora: mais(fim, 1) });
    conferir("devolvida nesta volta, LI em cache: nao confere ainda, fica ENCERRADA", [v1.devolvidas, v1.conferidas, (await recarregar(ps.id)).situacao], [1, 0, "ENCERRADA"]);
    const v2 = await rodar({ ...f, agora: mais(fim, 62) });
    conferir("uma hora depois, com a LI em dia: conferida e ENCERRADA", [v2.conferidas, (await recarregar(ps.id)).situacao], [1, "ENCERRADA"]);
  }

  // ---- O escopo da rotina (restricoes.md: o teste so escreve ZZ-PROMO-*) ----
  {
    await zerar();
    const e1 = await novo();
    const e2 = await novo();
    const p1 = await criarPromocao(dadosDe(e1), opcoes);
    const p2 = await criarPromocao(dadosDe(e2), opcoes);
    const f = falsos([e1, e2]);
    const so1 = await rodarPromocoes({ ...f, agora, filtro: { skuPrefixo: e1.sku } });
    conferir("escopo: a rotina so aplica o produto do prefixo", [so1.aplicadas, (await recarregar(p1.id)).situacao, (await recarregar(p2.id)).situacao, await precoBling(f.bling, e2.blingId)], [1, "ATIVA", "AGENDADA", 100]);
    const nenhum = await pegarParaAplicar(agora, { skuPrefixo: "NAO-EXISTE-" });
    conferir("escopo: prefixo sem produto nao pega nada", nenhum, null);
    // Conferencia e fechamento tambem respeitam o escopo: uma ENCERRADA fora do prefixo nao e lida.
    const enc = await prisma.promocao.create({ data: { produtoId: e2.p.id, grupo: "LOJA_BALCAO", precoPromocional: 80, precoAntes: { bling: 100, li: null }, passos: {}, inicio, fim, situacao: "ENCERRADA", origem: "RISE" } });
    await prisma.promocao.update({ where: { id: p2.id }, data: { situacao: "CANCELADA" } });
    const conf = await rodarPromocoes({ ...f, agora: mais(fim, 60), filtro: { skuPrefixo: e1.sku } });
    // A do proprio prefixo acabou de encerrar nesta volta: espera 1 h para conferir (cache da LI), entao nenhuma e conferida.
    conferir("escopo: a conferencia nao le a ENCERRADA de fora do prefixo", [(await recarregar(enc.id)).conferidaEm, conf.conferidas, (await recarregar(p1.id)).situacao], [null, 0, "ENCERRADA"]);
    const conf2 = await rodarPromocoes({ ...f, agora: mais(fim, 61), filtro: { skuPrefixo: e2.sku } });
    conferir("escopo: dentro do prefixo ela e conferida", [conf2.conferidas, Boolean((await recarregar(enc.id)).conferidaEm)], [1, true]);
  }

  // ---- Mercado Livre (Tarefa 7): ML falso, sem rede; a promocao e por anuncio e nunca muda o price do item ----
  {
    const { corpoDaPromocaoML } = await import("../src/lib/promocoes/ml.js");
    const { criarMLFalso } = await import("./lib/mlFalso.js");
    // Bling e LI sem produto nenhum: o grupo ML nao deve chamar nenhum dos dois.
    const falsosVazios = () => ({ bling: criarBlingFalso({ produtos: [] }), li: criarLojaIntegradaFalsa({ produtos: [] }) });

    // O corpo: datas em texto com -03:00 (formato ainda NAO medido ao vivo: a Tarefa 1 nunca rodou).
    const base = { mlb: "MLB1", precoPromocional: 90, inicio: new Date("2026-12-10T18:00:00Z"), fim: fimDaPromocao(new Date("2026-12-10T18:00:00Z")), tipoML: null, campanhaId: null };
    conferir("corpo PRICE_DISCOUNT com datas em -03:00", corpoDaPromocaoML(base), { promotion_type: "PRICE_DISCOUNT", deal_price: 90, start_date: "2026-12-10T15:00:00-03:00", finish_date: "2026-12-25T00:00:00-03:00" });
    conferir("corpo do convite leva o tipo e o promotion_id", corpoDaPromocaoML({ ...base, tipoML: "SELLER_CAMPAIGN", campanhaId: "C-9" }), { promotion_type: "SELLER_CAMPAIGN", promotion_id: "C-9", deal_price: 90, start_date: "2026-12-10T15:00:00-03:00", finish_date: "2026-12-25T00:00:00-03:00" });
    conferir("inicio ja passado comeca 1 minuto depois do agora", corpoDaPromocaoML(base, { agora: new Date("2026-12-10T19:00:00Z") }).start_date, "2026-12-10T16:01:00-03:00");

    let seqML = 0;
    const novoML = async ({ preco = 100, extra = {}, publicado = true } = {}) => {
      seqML += 1;
      const sku = `ZZ-PROMO-M${seqML}`;
      const mlb = `MLB77000${seqML}`;
      const p = await prisma.produto.create({ data: { sku, tituloBase: `ZZ ML ${seqML}`, precoVenda: preco, custo: 40, conferido: true, pesoKg: 0.1, alturaCm: 5, larguraCm: 10, comprimentoCm: 10, ...extra } });
      const anuncio = await prisma.anuncio.create({
        data: {
          produtoId: p.id, canal: "MERCADO_LIVRE", status: publicado ? "PUBLICADO" : "RASCUNHO", idExterno: publicado ? mlb : null, categoriaExternaId: "MLB99779",
          dados: { preco, tipoAnuncio: "gold_special", envio: { pesoKg: 0.1, alturaCm: 5, larguraCm: 10, comprimentoCm: 10, logistica: "xd_drop_off", modo: "me2", freteGratis: false } },
        },
      });
      return { p, sku, mlb, anuncio, preco };
    };
    const falsoML = (itens, opcoesDoFalso = {}) => {
      const ml = criarMLFalso(opcoesDoFalso);
      for (const i of itens) ml.itens.set(i.mlb, { id: i.mlb, status: "active", price: i.preco, family_name: i.sku });
      return ml;
    };
    const dadosML = (i, extra = {}) => ({ produtoId: i.p.id, grupo: "ML", anuncioId: i.anuncio.id, precoPromocional: 90, inicio, fim, ...extra });
    const ativasNoML = (ml, mlb) => (ml.promocoes.get(mlb) ?? []).filter((x) => ["started", "pending"].includes(x.status));
    const escritasML = (ml) => ml.escritas.filter((e) => e.caminho.startsWith("/seller-promotions/"));

    // ---- criarPromocao no grupo ML: o piso vem das taxas e do frete lidos do ML (uma leitura por faixa, depois so conta) ----
    {
      await zerar();
      const m1 = await novoML();
      const ml = falsoML([m1]);
      // Classico 13% + imposto 6% + frete 6,85 abaixo de R$79 + custo 40: o piso fica perto de R$58.
      const criadaML = await criarPromocao(dadosML(m1, { precoPromocional: 90 }), { ...opcoes, ml });
      conferir("ML criar: aceita acima do piso e 5% abaixo do preco, com anuncio e MLB", [criadaML.situacao, criadaML.grupo, criadaML.anuncioId === m1.anuncio.id, criadaML.mlb, Number(criadaML.precoPromocional)], ["AGENDADA", "ML", true, m1.mlb, 90]);
      conferir("ML criar: o piso so le o ML (nenhuma escrita)", ml.escritas.length, 0);

      const m2 = await novoML();
      const ml2 = falsoML([m2]);
      const abaixoDoPiso = await recusou(() => criarPromocao(dadosML(m2, { precoPromocional: 50 }), { ...opcoes, ml: ml2 }));
      conferir("ML criar: abaixo do piso recusa com o piso", /abaixo do piso de R\$5\d,\d\d no ML/.test(abaixoDoPiso ?? ""), true);
      conferir("ML criar: com menos de 5% de desconto recusa", /5% abaixo de R\$100,00/.test((await recusou(() => criarPromocao(dadosML(m2, { precoPromocional: 97 }), { ...opcoes, ml: ml2 }))) ?? ""), true);
      conferir("ML criar: exatamente 5% abaixo passa", (await criarPromocao(dadosML(m2, { precoPromocional: 95 }), { ...opcoes, ml: ml2 })).situacao, "AGENDADA");
      const m3 = await novoML({ publicado: false });
      conferir("ML criar: anuncio nao publicado recusa", /publicado/.test((await recusou(() => criarPromocao(dadosML(m3), { ...opcoes, ml: falsoML([m3]) }))) ?? ""), true);
      const m4 = await novoML();
      conferir("ML criar: o ML fora do ar recusa com o motivo (sem inventar piso)", /taxas do Mercado Livre/.test((await recusou(() => criarPromocao(dadosML(m4), { ...opcoes, ml: falsoML([m4], { falhas: [{ metodo: "GET", caminho: "/sites/MLB/listing_prices", status: 500 }] }) }))) ?? ""), true);
    }

    // ---- aplicar: POST no ML, o price do item nao muda, e repetir nao escreve de novo ----
    {
      await zerar();
      const m = await novoML();
      const p = await criarPromocao(dadosML(m), { ...opcoes, ml: falsoML([m]) });
      const ml = falsoML([m]);
      const r = await rodar({ ml, ...falsosVazios(), agora });
      const ativa = await recarregar(p.id);
      conferir("ML aplicar: AGENDADA vira ATIVA e o ML tem a promocao do vendedor", [r.aplicadas, ativa.situacao, ativasNoML(ml, m.mlb).map((x) => [x.type, x.price])], [1, "ATIVA", [["PRICE_DISCOUNT", 90]]]);
      conferir("ML aplicar: o corpo saiu com as datas em -03:00 e passou pelo exigirEscrita (o falso lanca sem ele)", [escritasML(ml).length, escritasML(ml)[0].corpo.start_date, escritasML(ml)[0].corpo.finish_date], [1, "2026-12-10T09:01:00-03:00", "2026-12-25T00:00:00-03:00"]);
      conferir("ML aplicar: o price do item nao mudou, nem o preco do Rise", [ml.itens.get(m.mlb).price, Number((await prisma.produto.findUnique({ where: { id: m.p.id } })).precoVenda), (await prisma.anuncio.findUnique({ where: { id: m.anuncio.id } })).dados.preco], [100, 100, 100]);
      conferir("ML aplicar: o passo ml e o preco do item ficam gravados", [Boolean(ativa.passos.ml.aplicadoEm), ativa.passos.ml.devolvidoEm ?? null, ativa.precoAntes.ml], [true, null, 100]);
      await rodar({ ml, ...falsosVazios(), agora: mais(agora, 60) });
      conferir("ML aplicar: outra volta antes do fim nao escreve de novo", escritasML(ml).length, 1);

      // Foco 3 no ML: duas voltas ao mesmo tempo, uma so aplica.
      await zerar();
      const mc = await novoML();
      const pc = await criarPromocao(dadosML(mc), { ...opcoes, ml: falsoML([mc]) });
      const mlc = falsoML([mc]);
      await Promise.all([rodar({ ml: mlc, ...falsosVazios(), agora }), rodar({ ml: mlc, ...falsosVazios(), agora })]);
      conferir("ML foco 3: duas voltas ao mesmo tempo, um POST so", [escritasML(mlc).filter((e) => e.metodo === "POST").length, (await recarregar(pc.id)).situacao], [1, "ATIVA"]);

      // A promocao ja la (queda depois do POST, antes de gravar): so anota, sem POST.
      await zerar();
      const mj = await novoML();
      const pj = await criarPromocao(dadosML(mj), { ...opcoes, ml: falsoML([mj]) });
      const mlj = falsoML([mj], { promocoes: { [mj.mlb]: [{ id: "P-X", type: "PRICE_DISCOUNT", status: "started", price: 90, start_date: "2026-12-10T09:01:00-03:00", finish_date: "2026-12-25T00:00:00-03:00" }] } });
      await rodar({ ml: mlj, ...falsosVazios(), agora });
      conferir("ML aplicar: ja com esta ativa so anota, sem POST", [(await recarregar(pj.id)).situacao, escritasML(mlj).length], ["ATIVA", 0]);
    }

    // ---- devolver: DELETE, o price continua, e o ML que ja encerrou nao precisa de DELETE ----
    {
      await zerar();
      const m = await novoML();
      const p = await criarPromocao(dadosML(m), { ...opcoes, ml: falsoML([m]) });
      const ml = falsoML([m]);
      await rodar({ ml, ...falsosVazios(), agora });
      const antesDoFim = await rodar({ ml, ...falsosVazios(), agora: mais(fim, -1) });
      conferir("ML devolver: antes do fim nada acontece", [antesDoFim.devolvidas, ativasNoML(ml, m.mlb).length], [0, 1]);
      const d = await rodar({ ml, ...falsosVazios(), agora: mais(fim, 1) });
      const enc = await recarregar(p.id);
      conferir("ML devolver: ATIVA com fim passado faz o DELETE e vira ENCERRADA", [d.devolvidas, enc.situacao, ativasNoML(ml, m.mlb).length, escritasML(ml).map((e) => e.metodo)], [1, "ENCERRADA", 0, ["POST", "DELETE"]]);
      conferir("ML devolver: o price do item continua o mesmo e o passo fecha", [ml.itens.get(m.mlb).price, Boolean(enc.passos.ml.devolvidoEm), escritasML(ml).at(-1).corpo.promotion_type], [100, true, "PRICE_DISCOUNT"]);

      // O ML ja encerrou sozinho no finish_date: nada de DELETE.
      await zerar();
      const mb = await novoML();
      const pb = await criarPromocao(dadosML(mb), { ...opcoes, ml: falsoML([mb]) });
      const mlb = falsoML([mb]);
      await rodar({ ml: mlb, ...falsosVazios(), agora });
      mlb.promocoes.get(mb.mlb)[0].status = "finished";
      const db = await rodar({ ml: mlb, ...falsosVazios(), agora: mais(fim, 1) });
      conferir("ML devolver: o ML que ja encerrou so marca ENCERRADA, sem DELETE", [db.devolvidas, (await recarregar(pb.id)).situacao, escritasML(mlb).map((e) => e.metodo)], [1, "ENCERRADA", ["POST"]]);

      // Sair numa ATIVA do ML: DEVOLVENDO, e a rotina devolve na volta seguinte.
      await zerar();
      const ms = await novoML();
      const ps = await criarPromocao(dadosML(ms), { ...opcoes, ml: falsoML([ms]) });
      const mls = falsoML([ms]);
      await rodar({ ml: mls, ...falsosVazios(), agora });
      const saindo = await sairDaPromocao(ps.id, { login: "maicol", agora: mais(agora, 30) });
      conferir("ML Sair: ATIVA vai a DEVOLVENDO com fim = agora", [saindo.situacao, saindo.fim.toISOString()], ["DEVOLVENDO", mais(agora, 30).toISOString()]);
      const dv = await rodar({ ml: mls, ...falsosVazios(), agora: mais(agora, 31) });
      conferir("ML Sair: a rotina devolve, ENCERRADA e sem promocao no ML", [dv.devolvidas, (await recarregar(ps.id)).situacao, ativasNoML(mls, ms.mlb).length], [1, "ENCERRADA", 0]);
    }

    // ---- erros: 400 e falha na hora, o resto tem 3 tentativas; a trava fechada nao escreve ----
    {
      await zerar();
      const m = await novoML();
      const p = await criarPromocao(dadosML(m), { ...opcoes, ml: falsoML([m]) });
      const ml = falsoML([m], { falhas: [{ metodo: "POST", caminho: "/seller-promotions/", status: 400, dados: { message: "Item nao elegivel para promocao", error: "bad_request", status: 400 } }] });
      const r = await rodar({ ml, ...falsosVazios(), agora });
      const t = await recarregar(p.id);
      conferir("ML 400: FALHOU na 1a tentativa, com a mensagem do ML e sem aguardar", [r.falhas, t.situacao, t.tentativas, t.proximaTentativaEm, /^Ao aplicar:.*Item nao elegivel para promocao/.test(t.erro)], [1, "FALHOU", 1, null, true]);
      conferir("ML 400: nada ficou aplicado, entao da para criar outra", (await criarPromocao(dadosML(m), { ...opcoes, ml: falsoML([m]), agora: mais(agora, 5) })).situacao, "AGENDADA");

      await zerar();
      const m5 = await novoML();
      const p5 = await criarPromocao(dadosML(m5), { ...opcoes, ml: falsoML([m5]) });
      const ml5 = falsoML([m5], { falhas: [{ metodo: "POST", caminho: "/seller-promotions/", status: 503 }] });
      const r1 = await rodar({ ml: ml5, ...falsosVazios(), agora });
      const t1 = await recarregar(p5.id);
      conferir("ML 503: segue APLICANDO e espera 10 min (3 tentativas)", [r1.falhas, t1.situacao, t1.tentativas, t1.proximaTentativaEm.toISOString()], [1, "APLICANDO", 1, mais(agora, 10).toISOString()]);
      await rodar({ ml: ml5, ...falsosVazios(), agora: mais(agora, 11) });
      conferir("ML 503: na volta seguinte aplica", [(await recarregar(p5.id)).situacao, ativasNoML(ml5, m5.mlb).length], ["ATIVA", 1]);

      await zerar();
      const m6 = await novoML();
      const p6 = await criarPromocao(dadosML(m6), { ...opcoes, ml: falsoML([m6]) });
      const ml6 = falsoML([m6], { codigosLiberados: ["outro-codigo"] });
      await rodar({ ml: ml6, ...falsosVazios(), agora });
      const t6 = await recarregar(p6.id);
      conferir("ML trava: sem o codigo liberado nada e escrito e a promocao espera", [escritasML(ml6).length, t6.situacao, /bloqueada/.test(t6.erro)], [0, "APLICANDO", true]);
    }

    // ---- conferencia diaria das ENCERRADA do ML ----
    {
      await zerar();
      const m = await novoML();
      const ml = falsoML([m], { promocoes: { [m.mlb]: [{ id: "P-Z", type: "PRICE_DISCOUNT", status: "started", price: 90, start_date: "2026-12-10T09:01:00-03:00", finish_date: "2026-12-25T00:00:00-03:00" }] } });
      const enc = await prisma.promocao.create({
        data: {
          produtoId: m.p.id, grupo: "ML", anuncioId: m.anuncio.id, mlb: m.mlb, precoPromocional: 90, inicio, fim, situacao: "ENCERRADA", origem: "RISE",
          precoAntes: { ml: 100 }, passos: { ml: { aplicadoEm: inicio.toISOString(), devolvidoEm: fim.toISOString() } },
        },
      });
      const hoje = mais(fim, 60);
      const c = await rodar({ ml, ...falsosVazios(), agora: hoje });
      const t = await recarregar(enc.id);
      conferir("ML conferencia: a promocao que continua la vira FALHOU, com o que ficou", [c.conferidas, t.situacao, /^Conferência:/.test(t.erro), /Mercado Livre/.test(t.erro), t.passos.ml.devolvidoEm ?? null, Boolean(t.passos.ml.aplicadoEm)], [1, "FALHOU", true, true, null, true]);
      conferir("ML conferencia: o aviso promocaoFalhou sai", (await avisosDevidos("promocaoFalhou", { agora: hoje.getTime() + 1000 })).some((x) => x.chave === `promocao-falhou:${enc.id}`), true);
      const volta = await sairDaPromocao(enc.id, { login: "maicol", agora: mais(hoje, 5) });
      conferir("ML conferencia: Sair devolve", volta.situacao, "DEVOLVENDO");
      await rodar({ ml, ...falsosVazios(), agora: mais(hoje, 6) });
      conferir("ML conferencia: o DELETE tira a promocao e fecha ENCERRADA", [(await recarregar(enc.id)).situacao, ativasNoML(ml, m.mlb).length], ["ENCERRADA", 0]);

      // Sem a promocao no ML a conferencia aprova.
      const ok = await prisma.promocao.create({
        data: { produtoId: m.p.id, grupo: "ML", anuncioId: m.anuncio.id, mlb: m.mlb, precoPromocional: 90, inicio, fim, situacao: "ENCERRADA", origem: "RISE", precoAntes: { ml: 100 }, passos: { ml: { aplicadoEm: inicio.toISOString(), devolvidoEm: fim.toISOString() } } },
      });
      const c2 = await rodar({ ml, ...falsosVazios(), agora: mais(hoje, 25 * 60) });
      conferir("ML conferencia: sem promocao no ML fica ENCERRADA com conferidaEm", [c2.conferidas >= 1, (await recarregar(ok.id)).situacao, Boolean((await recarregar(ok.id)).conferidaEm)], [true, "ENCERRADA", true]);
    }

    // ---- Revisao da Tarefa 7: so e NOSSA a promocao do ML com o mesmo id, preco e datas; origem diferente de RISE nao se toca ----
    {
      const vivaDe = (id, price, extra = {}) => ({ id, type: "PRICE_DISCOUNT", status: "started", price, start_date: "2026-12-10T09:01:00-03:00", finish_date: "2026-12-25T00:00:00-03:00", ...extra });

      // A aplicacao grava o que o ML criou (id, preco e datas).
      await zerar();
      const g = await novoML();
      const pg = await criarPromocao(dadosML(g), { ...opcoes, ml: falsoML([g]) });
      const mlg = falsoML([g]);
      await rodar({ ml: mlg, ...falsosVazios(), agora });
      const tg = await recarregar(pg.id);
      conferir("revisao: aplicar grava o que o ML criou (id, preco e datas enviadas)", [tg.passos.ml.criada.id, tg.passos.ml.criada.preco, tg.passos.ml.criada.inicio, tg.passos.ml.criada.fim], ["P-1", 90, "2026-12-10T09:01:00-03:00", "2026-12-25T00:00:00-03:00"]);

      // A ENCERRADA e B (outra promocao, na mesma MLB) ATIVA: a conferencia de A nao toca em nada e B sobrevive.
      await zerar();
      const m = await novoML();
      const ml = falsoML([m], { promocoes: { [m.mlb]: [vivaDe("P-B", 92)] } });
      const antiga = (extra = {}) => ({
        produtoId: m.p.id, grupo: "ML", anuncioId: m.anuncio.id, mlb: m.mlb, precoPromocional: 90, inicio, fim, origem: "RISE",
        precoAntes: { ml: 100 }, passos: { ml: { aplicadoEm: inicio.toISOString(), devolvidoEm: fim.toISOString(), criada: { id: "P-A", preco: 90, inicio: "2026-12-10T09:01:00-03:00", fim: "2026-12-25T00:00:00-03:00" } } }, ...extra,
      });
      const a = await prisma.promocao.create({ data: antiga({ situacao: "ENCERRADA" }) });
      const hoje = mais(fim, 60);
      const c1 = await rodar({ ml, ...falsosVazios(), agora: hoje });
      conferir("revisao: a promocao de outro preco/id no anuncio nao reprova a conferencia de A", [c1.falhas, (await recarregar(a.id)).situacao, ml.escritas.length], [0, "ENCERRADA", 0]);
      // Mesmo com B aberta no Rise (uma nova do mesmo anuncio), a conferencia de A espera.
      const b = await prisma.promocao.create({ data: { ...antiga({ situacao: "ATIVA", passos: { ml: { aplicadoEm: fim.toISOString() } }, precoPromocional: 92 }), inicio: fim, fim: mais(fim, 60 * 24 * 10) } });
      ml.promocoes.get(m.mlb)[0].id = "P-A";
      ml.promocoes.get(m.mlb)[0].price = 90;
      const c2 = await rodar({ ml, ...falsosVazios(), agora: mais(hoje, 25 * 60) });
      conferir("revisao: com outra promocao aberta no mesmo anuncio a conferencia de A nao roda", [c2.conferidas, (await recarregar(a.id)).situacao], [0, "ENCERRADA"]);
      await prisma.promocao.delete({ where: { id: b.id } });

      // A em DEVOLVENDO com B viva na mesma MLB: devolver nao faz DELETE e B sobrevive.
      await prisma.promocao.update({ where: { id: a.id }, data: { situacao: "DEVOLVENDO", tentativas: 0, passos: { ml: { aplicadoEm: inicio.toISOString(), criada: { id: "P-A", preco: 90, inicio: "2026-12-10T09:01:00-03:00", fim: "2026-12-25T00:00:00-03:00" } } } } });
      ml.promocoes.get(m.mlb)[0].id = "P-B";
      ml.promocoes.get(m.mlb)[0].price = 92;
      const dv = await rodar({ ml, ...falsosVazios(), agora: mais(hoje, 26 * 60) });
      conferir("revisao: devolver A nao apaga a promocao B da mesma MLB", [dv.devolvidas, (await recarregar(a.id)).situacao, ml.escritas.filter((e) => e.metodo === "DELETE").length, ativasNoML(ml, m.mlb).map((x) => x.id)], [1, "ENCERRADA", 0, ["P-B"]]);

      // O dono mudou o preco da promocao no painel: aplicadoEm sozinho nao basta para apagar.
      await prisma.promocao.update({ where: { id: a.id }, data: { situacao: "DEVOLVENDO", tentativas: 0, proximaTentativaEm: null, passos: { ml: { aplicadoEm: inicio.toISOString(), criada: { id: "P-A", preco: 90, inicio: "2026-12-10T09:01:00-03:00", fim: "2026-12-25T00:00:00-03:00" } } } } });
      ml.promocoes.set(m.mlb, [vivaDe("P-A", 85)]);
      await rodar({ ml, ...falsosVazios(), agora: mais(hoje, 27 * 60) });
      conferir("revisao: promocao editada no painel (outro preco) nao e apagada ao devolver", [(await recarregar(a.id)).situacao, ml.escritas.filter((e) => e.metodo === "DELETE").length, ativasNoML(ml, m.mlb).length], ["ENCERRADA", 0, 1]);

      // A nossa de verdade (mesmo id, preco e datas) e apagada.
      await prisma.promocao.update({ where: { id: a.id }, data: { situacao: "DEVOLVENDO", tentativas: 0, proximaTentativaEm: null, passos: { ml: { aplicadoEm: inicio.toISOString(), criada: { id: "P-A", preco: 90, inicio: "2026-12-10T09:01:00-03:00", fim: "2026-12-25T00:00:00-03:00" } } } } });
      ml.promocoes.set(m.mlb, [vivaDe("P-A", 90)]);
      await rodar({ ml, ...falsosVazios(), agora: mais(hoje, 28 * 60) });
      conferir("revisao: a promocao que e nossa (id, preco e datas) e apagada", [(await recarregar(a.id)).situacao, ml.escritas.filter((e) => e.metodo === "DELETE").length, ativasNoML(ml, m.mlb).length], ["ENCERRADA", 1, 0]);
    }

    // ---- Revisao 2: o ML pode normalizar as datas e nao devolver id; data que nao se le nao autoriza apagar nem aprovar ----
    {
      const DATAS = { inicio: "2026-12-10T09:01:00-03:00", fim: "2026-12-25T00:00:00-03:00" };
      const vivaDe = (price, extra = {}) => ({ type: "PRICE_DISCOUNT", status: "started", price, start_date: DATAS.inicio, finish_date: DATAS.fim, ...extra });
      const comPasso = (criada) => ({ ml: { aplicadoEm: inicio.toISOString(), ...(criada ? { criada } : {}) } });
      const devolvendo = (m, passos) => prisma.promocao.create({
        data: { produtoId: m.p.id, grupo: "ML", anuncioId: m.anuncio.id, mlb: m.mlb, precoPromocional: 90, inicio, fim, situacao: "DEVOLVENDO", origem: "RISE", precoAntes: { ml: 100 }, passos },
      });
      const deletes = (ml) => ml.escritas.filter((e) => e.metodo === "DELETE").length;

      // (a) o mesmo id e nosso, com as datas que o ML quiser.
      await zerar();
      const m1 = await novoML();
      const ml1 = falsoML([m1], { promocoes: { [m1.mlb]: [vivaDe(90, { id: "P-A", start_date: "2026-12-01T00:00:00-03:00", finish_date: "2027-02-01T23:59:59-03:00" })] } });
      const p1 = await devolvendo(m1, comPasso({ id: "P-A", preco: 90, inicio: DATAS.inicio, fim: DATAS.fim }));
      await rodar({ ml: ml1, ...falsosVazios(), agora: mais(fim, 1) });
      conferir("revisao 2: o mesmo id e nosso mesmo com as datas normalizadas pelo ML (DELETE e ENCERRADA)", [(await recarregar(p1.id)).situacao, deletes(ml1), ativasNoML(ml1, m1.mlb).length], ["ENCERRADA", 1, 0]);

      // (b) sem id no ML: o preco e o DIA de Sao Paulo das datas (fim no fim do dia, inicio puxado para o comeco do dia).
      for (const [rotulo, datas] of [
        ["fim as 23:59:59 do mesmo dia", { start_date: "2026-12-10T09:01:00-03:00", finish_date: "2026-12-25T23:59:59-03:00" }],
        ["fim as 23:59:59 do dia anterior (fim da vespera)", { start_date: "2026-12-10T09:01:00-03:00", finish_date: "2026-12-24T23:59:59-03:00" }],
        ["inicio movido para o comeco do dia", { start_date: "2026-12-10T00:00:00-03:00", finish_date: "2026-12-25T00:00:00-03:00" }],
        ["inicio puxado para o envio mais 1 dia", { start_date: "2026-12-11T09:01:00-03:00", finish_date: "2026-12-25T00:00:00-03:00" }],
      ]) {
        await zerar();
        const m = await novoML();
        const ml = falsoML([m], { promocaoSemId: true, normalizarDatas: () => datas });
        const p = await criarPromocao(dadosML(m), { ...opcoes, ml: falsoML([m]) });
        await rodar({ ml, ...falsosVazios(), agora });
        const d = await rodar({ ml, ...falsosVazios(), agora: mais(fim, 1) });
        conferir(`revisao 2: sem id, ${rotulo}: aplica e devolve com DELETE`, [(await recarregar(p.id)).situacao, d.devolvidas, deletes(ml), ativasNoML(ml, m.mlb).length], ["ENCERRADA", 1, 1, 0]);
      }

      // Sem id, outro dia de fim ou outro preco: nao e nossa (o dono fez a dele no painel).
      for (const [rotulo, viva] of [
        ["fim em outro dia", vivaDe(90, { finish_date: "2027-01-30T23:59:59-03:00" })],
        ["outro preco", vivaDe(85)],
        ["inicio antes do inicio da promocao", vivaDe(90, { start_date: "2026-12-01T09:00:00-03:00" })],
      ]) {
        await zerar();
        const m = await novoML();
        const ml = falsoML([m], { promocoes: { [m.mlb]: [viva] } });
        const p = await devolvendo(m, comPasso(null));
        await rodar({ ml, ...falsosVazios(), agora: mais(fim, 1) });
        conferir(`revisao 2: sem id, ${rotulo}: nao apaga e fecha ENCERRADA`, [(await recarregar(p.id)).situacao, deletes(ml), ativasNoML(ml, m.mlb).length], ["ENCERRADA", 0, 1]);
      }

      // (c) data que nao se le: nao autoriza o DELETE e nao fecha em silencio; 3 tentativas e FALHOU com aviso.
      await zerar();
      const mu = await novoML();
      const mlu = falsoML([mu], { promocoes: { [mu.mlb]: [vivaDe(90, { start_date: "ontem", finish_date: "amanha" })] } });
      const pu = await devolvendo(mu, comPasso(null));
      await rodar({ ml: mlu, ...falsosVazios(), agora: mais(fim, 1) });
      const t1 = await recarregar(pu.id);
      conferir("revisao 2: data ilegivel: segue DEVOLVENDO, com o erro, sem DELETE", [t1.situacao, deletes(mlu), /Não reconheci a promoção no Mercado Livre: confira à mão/.test(t1.erro)], ["DEVOLVENDO", 0, true]);
      await rodar({ ml: mlu, ...falsosVazios(), agora: mais(fim, 15) });
      await rodar({ ml: mlu, ...falsosVazios(), agora: mais(fim, 30) });
      const t3 = await recarregar(pu.id);
      conferir("revisao 2: data ilegivel: 3 tentativas terminam FALHOU com aviso e nada apagado", [t3.situacao, t3.tentativas, deletes(mlu), ativasNoML(mlu, mu.mlb).length], ["FALHOU", 3, 0, 1]);
      conferir("revisao 2: data ilegivel: o aviso promocaoFalhou sai", (await avisosDevidos("promocaoFalhou", { agora: mais(fim, 31).getTime() })).some((x) => x.chave === `promocao-falhou:${pu.id}`), true);

      // A conferencia diaria tambem nao aprova o que nao reconhece.
      await zerar();
      const mc = await novoML();
      const mlc = falsoML([mc], { promocoes: { [mc.mlb]: [vivaDe(90, { start_date: "ontem" })] } });
      const pc = await prisma.promocao.create({
        data: { produtoId: mc.p.id, grupo: "ML", anuncioId: mc.anuncio.id, mlb: mc.mlb, precoPromocional: 90, inicio, fim, situacao: "ENCERRADA", origem: "RISE", precoAntes: { ml: 100 }, passos: { ml: { aplicadoEm: inicio.toISOString(), devolvidoEm: fim.toISOString() } } },
      });
      await rodar({ ml: mlc, ...falsosVazios(), agora: mais(fim, 60) });
      const tc = await recarregar(pc.id);
      conferir("revisao 2: conferencia com data ilegivel nao aprova: FALHOU com o aviso de conferir a mao", [tc.situacao, /Não reconheci/.test(tc.erro)], ["FALHOU", true]);
    }

    // ---- Origem: so a promocao criada pelo Rise e aplicada, devolvida, fechada ou conferida; o Sair recusa a do painel ----
    {
      await zerar();
      const m = await novoML();
      const ml = falsoML([m], { promocoes: { [m.mlb]: [{ id: "P-PAINEL", type: "PRICE_DISCOUNT", status: "started", price: 90, start_date: "2026-12-10T09:01:00-03:00", finish_date: "2026-12-25T00:00:00-03:00" }] } });
      const doPainel = await prisma.promocao.create({
        data: { produtoId: m.p.id, grupo: "ML", anuncioId: m.anuncio.id, mlb: m.mlb, precoPromocional: 90, inicio, fim, situacao: "ATIVA", origem: "ML_PAINEL", precoAntes: {}, passos: {} },
      });
      const r = await rodar({ ml, ...falsosVazios(), agora: mais(fim, 5) });
      conferir("origem: ATIVA do painel com fim passado nao e devolvida nem apagada", [r.devolvidas, (await recarregar(doPainel.id)).situacao, ml.escritas.length, ativasNoML(ml, m.mlb).length], [0, "ATIVA", 0, 1]);
      conferir("origem: o Sair recusa a do painel", /painel do Mercado Livre: encerre por lá/.test((await recusou(() => sairDaPromocao(doPainel.id, { login: "maicol", agora: mais(fim, 6) }))) ?? ""), true);
      conferir("origem: a recusa nao mexeu na promocao", (await recarregar(doPainel.id)).situacao, "ATIVA");
      // Outro anuncio: o indice unico deixa uma promocao aberta por anuncio, do painel ou nao.
      const m2 = await novoML();
      const agendada = await prisma.promocao.create({
        data: { produtoId: m2.p.id, grupo: "ML", anuncioId: m2.anuncio.id, mlb: m2.mlb, precoPromocional: 90, inicio, fim, situacao: "AGENDADA", origem: "ML_PAINEL", precoAntes: {}, passos: {} },
      });
      await rodar({ ml, ...falsosVazios(), agora: mais(fim, 7) });
      conferir("origem: AGENDADA do painel nao e cancelada nem aplicada", [(await recarregar(agendada.id)).situacao, ml.escritas.length], ["AGENDADA", 0]);
      const encerradaPainel = await prisma.promocao.create({
        data: { produtoId: m.p.id, grupo: "ML", anuncioId: m.anuncio.id, mlb: m.mlb, precoPromocional: 90, inicio, fim, situacao: "ENCERRADA", origem: "ML_PAINEL", precoAntes: {}, passos: {} },
      });
      const c = await rodar({ ml, ...falsosVazios(), agora: mais(fim, 60) });
      conferir("origem: ENCERRADA do painel nao entra na conferencia", [c.conferidas, (await recarregar(encerradaPainel.id)).conferidaEm], [0, null]);
    }

    // ---- A trava usa o codigo do proprio anuncio (o do kit, como o Publicar) ----
    {
      await zerar();
      const m = await novoML();
      await prisma.anuncio.update({ where: { id: m.anuncio.id }, data: { dados: { preco: 100, composicao: { codigo: "ZZ-PROMO-KITX", itens: [] } } } });
      const p = await prisma.promocao.create({
        data: { produtoId: m.p.id, grupo: "ML", anuncioId: m.anuncio.id, mlb: m.mlb, precoPromocional: 90, inicio, fim, situacao: "AGENDADA", origem: "RISE", precoAntes: {}, passos: {} },
      });
      const so = falsoML([m], { codigosLiberados: [m.sku.toLowerCase()] });
      await rodar({ ml: so, ...falsosVazios(), agora });
      conferir("trava: lista so com o SKU do produto nao libera o kit (a trava le o codigo do kit)", [(await recarregar(p.id)).situacao, escritasML(so).length], ["APLICANDO", 0]);
      await prisma.promocao.update({ where: { id: p.id }, data: { situacao: "AGENDADA", tentativas: 0, proximaTentativaEm: null } });
      const kit = falsoML([m], { codigosLiberados: ["zz-promo-kitx"] });
      await rodar({ ml: kit, ...falsosVazios(), agora: mais(agora, 1) });
      conferir("trava: com o codigo do kit liberado aplica", [(await recarregar(p.id)).situacao, ativasNoML(kit, m.mlb).length], ["ATIVA", 1]);
    }
  }
}

// ---- Espelho do ML e campanhas da conta (Tarefa 8): so le o ML; leitura que falha nao muda nada ----
{
  const E = await import("../src/lib/promocoes/espelhoML.js");
  const { criarMLFalso } = await import("./lib/mlFalso.js");
  const { relerEstadosML } = await import("../src/lib/canaisDeVenda/ml/relerEstadoML.js");
  const { lugaresComPrecoDaPromocao } = await import("../src/lib/promocoes/falha.js");
  const { fimDaPromocao } = await import("../src/lib/promocoes/regras.js");
  const { rodarPromocoes } = await import("../src/lib/promocoes/rotina.js");
  const { criarBlingFalso } = await import("./lib/blingFalso.js");
  const { criarLojaIntegradaFalsa } = await import("./lib/lojaIntegradaFalsa.js");

  const zerar = () => prisma.promocao.deleteMany({ where: { produto: { sku: { startsWith: "ZZ-PROMO-" } } } });
  await zerar();
  const agora = new Date("2026-12-10T15:00:00Z");
  const maisMin = (m) => new Date(agora.getTime() + m * 60000);
  const inicio = new Date("2026-12-09T03:00:00Z");
  const fim = fimDaPromocao(inicio);
  const dataML = (d) => d.toISOString();

  // ---- A conta pura ----
  {
    const anuncio = { id: "A1", produtoId: "P1", idExterno: "MLB1" };
    const deal = { id: "D-1", type: "DEAL", status: "started", price: 80, original_price: 100, start_date: "2026-12-09T10:00:00-03:00", finish_date: "2026-12-20T00:00:00-03:00", meli_percentage: 5 };
    const r1 = E.espelharPromocoesDoItem(anuncio, [deal], [], { agora });
    conferir("espelho puro: DEAL ativo sem linha cria ML_PAINEL ATIVA", [r1.criar.length, r1.criar[0]?.origem, r1.criar[0]?.situacao, r1.criar[0]?.tipoML, r1.criar[0]?.campanhaId, r1.criar[0]?.mlBancaPercentual], [1, "ML_PAINEL", "ATIVA", "DEAL", "D-1", 5]);
    conferir("espelho puro: dados.promocoes traz ativas, convites e lidoEm", [r1.dadosPromocoes.ativas.map((a) => [a.id, a.origem]), r1.dadosPromocoes.convites, r1.dadosPromocoes.lidoEm], [[["D-1", "PAINEL"]], [], agora.toISOString()]);
    const conv = { id: "C-7", type: "SMART", status: "candidate", name: "Smart", meli_percentage: 12, seller_percentage: 8, suggested_discounted_price: 85, min_discounted_price: 80, max_discounted_price: 90 };
    const r2 = E.espelharPromocoesDoItem(anuncio, [conv], [], { agora });
    conferir("espelho puro: convite vira dados.promocoes.convites com meli_percentage e nao cria linha", [r2.dadosPromocoes.convites.map((c) => [c.id, c.meli_percentage, c.precoSugerido]), r2.criar.length, r2.dadosPromocoes.ativas.length], [[["C-7", 12, 85]], 0, 0]);
    // Linha ATIVA do Rise e o ML sem promocao: ENCERRADA com devolvidoEm.
    const nossa = { id: "L1", grupo: "ML", origem: "RISE", situacao: "ATIVA", tipoML: null, campanhaId: null, precoPromocional: 90, inicio, fim, atualizadoEm: new Date("2026-12-10T10:00:00Z"), passos: { ml: { aplicadoEm: "2026-12-09T12:00:00Z", criada: { id: "P-1", preco: 90 } } } };
    const r3 = E.espelharPromocoesDoItem(anuncio, [], [nossa], { agora });
    conferir("espelho puro: ATIVA do Rise que o ML nao traz vira encerrar, com devolvidoEm e ML", [r3.encerrar.length, r3.encerrar[0]?.encerradoPor, r3.encerrar[0]?.passos.ml.devolvidoEm, r3.encerrar[0]?.passos.ml.criada.id], [1, "ML", agora.toISOString(), "P-1"]);
    const viva = { id: "P-1", type: "PRICE_DISCOUNT", status: "started", price: 90, start_date: "2026-12-09T00:00:00-03:00", finish_date: "2026-12-24T00:00:00-03:00" };
    const r4 = E.espelharPromocoesDoItem(anuncio, [viva], [nossa], { agora });
    conferir("espelho puro: a nossa ainda la nao fecha e nao cria", [r4.encerrar.length, r4.criar.length, r4.dadosPromocoes.ativas[0].origem], [0, 0, "RISE"]);
    // Duvida: sem id e com data ilegivel -> nao fecha.
    const semId = { ...nossa, passos: { ml: { aplicadoEm: "2026-12-09T12:00:00Z" } } };
    const duvida = { type: "PRICE_DISCOUNT", status: "started", price: 90, start_date: "???", finish_date: "???" };
    const r5 = E.espelharPromocoesDoItem(anuncio, [duvida], [semId], { agora });
    conferir("espelho puro: duvida nao fecha a linha nem cria outra", [r5.encerrar.length, r5.criar.length, r5.dadosPromocoes.ativas[0].origem], [0, 0, "RISE_EM_DUVIDA"]);
    // Carencia: aplicada ha 1 minuto.
    const nova = { ...nossa, passos: { ml: { aplicadoEm: maisMin(-1).toISOString(), criada: { id: "P-2", preco: 90 } } } };
    conferir("espelho puro: recem-aplicada (ML pode nao listar ainda) nao fecha", E.espelharPromocoesDoItem(anuncio, [], [nova], { agora }).encerrar.length, 0);
    // Rise aberta e promocao do painel: nao cria (indice unico), mas lista.
    const r6 = E.espelharPromocoesDoItem(anuncio, [viva, deal], [nossa], { agora });
    conferir("espelho puro: com linha do Rise aberta a do painel nao nasce, e fica em ativas", [r6.criar.length, r6.dadosPromocoes.ativas.map((a) => a.origem).sort(), r6.ignoradas.length > 0], [0, ["PAINEL", "RISE"], true]);
    // ML_PAINEL que some -> encerrar; que continua -> fica.
    const painel = { id: "L2", grupo: "ML", origem: "ML_PAINEL", situacao: "ATIVA", tipoML: "DEAL", campanhaId: "D-1", precoPromocional: 80, atualizadoEm: new Date(), passos: {} };
    conferir("espelho puro: ML_PAINEL que sumiu do ML encerra", E.espelharPromocoesDoItem(anuncio, [], [painel], { agora }).encerrar.map((e) => e.id), ["L2"]);
    const r7 = E.espelharPromocoesDoItem(anuncio, [deal], [painel], { agora });
    conferir("espelho puro: ML_PAINEL que continua no ML fica e nao duplica", [r7.encerrar.length, r7.criar.length], [0, 0]);
    // Forma medida na VPS (04/12/2026): PRICE_DISCOUNT "candidate" com price 0 e DEAL "candidate" com id P-MLB...
    const candidatos = [{ type: "PRICE_DISCOUNT", status: "candidate", price: 0 }, { id: "P-MLB1", type: "DEAL", status: "candidate", name: "Oferta", meli_percentage: 5 }];
    const rc = E.espelharPromocoesDoItem(anuncio, candidatos, [], { agora });
    conferir("espelho puro: PRICE_DISCOUNT candidate com price 0 nao e promocao viva nem convite, e nao cria linha", [rc.criar.length, rc.dadosPromocoes.ativas.length, rc.dadosPromocoes.convites.map((c) => c.id)], [0, 0, ["P-MLB1"]]);
    conferir("espelho puro: DEAL com data ilegivel nao cria linha", E.espelharPromocoesDoItem(anuncio, [{ ...deal, start_date: "x" }], [], { agora }).criar.length, 0);
  }

  // ---- No banco, contra o ML falso ----
  let seq = 0;
  const novoML = async ({ conferido = true, extra = {} } = {}) => {
    seq += 1;
    const sku = `ZZ-PROMO-E${seq}`;
    const mlb = `MLB78000${seq}`;
    const p = await prisma.produto.create({ data: { sku, tituloBase: `ZZ Espelho ${seq}`, precoVenda: 100, custo: 40, conferido, ...extra } });
    const anuncio = await prisma.anuncio.create({
      data: { produtoId: p.id, canal: "MERCADO_LIVRE", status: "PUBLICADO", idExterno: mlb, categoriaExternaId: "MLB99779", dados: { preco: 100, tipoAnuncio: "gold_special" } },
    });
    return { p, sku, mlb, anuncio };
  };
  const falsoML = (itens, opcoesDoFalso = {}) => {
    const ml = criarMLFalso(opcoesDoFalso);
    for (const i of itens) ml.itens.set(i.mlb, { id: i.mlb, status: "active", price: 100, family_name: i.sku, available_quantity: 5, sold_quantity: 0 });
    return ml;
  };
  const carregar = (m) => prisma.anuncio.findUnique({ where: { id: m.anuncio.id }, select: { id: true, produtoId: true, idExterno: true, dados: true } });
  const linhas = (m) => prisma.promocao.findMany({ where: { anuncioId: m.anuncio.id }, orderBy: { criadoEm: "asc" } });
  const semEscrita = (ml) => ml.escritas.length === 0;
  const deal = (extra = {}) => ({ id: "D-9", type: "DEAL", status: "started", price: 80, original_price: 100, start_date: dataML(inicio), finish_date: dataML(fim), meli_percentage: 5, ...extra });
  const linhaRise = (m, extra = {}) => prisma.promocao.create({
    data: { produtoId: m.p.id, grupo: "ML", anuncioId: m.anuncio.id, mlb: m.mlb, precoPromocional: 90, inicio, fim, situacao: "ATIVA", origem: "RISE", precoAntes: { ml: 100 }, passos: { ml: { aplicadoEm: "2026-12-09T12:00:00.000Z", criada: { id: "P-1", preco: 90, inicio: dataML(inicio), fim: dataML(fim) } } }, ...extra },
  });

  // DEAL ativo sem linha: cria ML_PAINEL ATIVA, grava dados.promocoes, zero escrita, e a rotina do worker nao pega.
  {
    const m = await novoML();
    const ml = falsoML([m]);
    ml.promocoes.set(m.mlb, [deal(), { id: "C-5", type: "SMART", status: "candidate", name: "Smart", meli_percentage: 12 }]);
    const r = await E.espelharPromocoesDoAnuncio(await carregar(m), { ml, agora });
    const [linha] = await linhas(m);
    conferir("espelho: DEAL ativo sem linha cria ML_PAINEL ATIVA", [r.criadas, linha?.origem, linha?.situacao, linha?.grupo, linha?.mlb, Number(linha?.precoPromocional), linha?.tipoML, linha?.campanhaId, Number(linha?.mlBancaPercentual)], [1, "ML_PAINEL", "ATIVA", "ML", m.mlb, 80, "DEAL", "D-9", 5]);
    const dados = (await carregar(m)).dados.promocoes;
    conferir("espelho: dados.promocoes com a ativa do painel e o convite com meli_percentage", [dados.ativas.map((a) => [a.id, a.origem]), dados.convites.map((c) => [c.id, c.meli_percentage])], [[["D-9", "PAINEL"]], [["C-5", 12]]]);
    conferir("espelho: nenhuma escrita no ML", semEscrita(ml), true);
    const falsos = { bling: criarBlingFalso({ produtos: [] }), li: criarLojaIntegradaFalsa({ produtos: [] }) };
    await rodarPromocoes({ filtro: { skuPrefixo: "ZZ-PROMO-" }, ml, ...falsos, agora: new Date(fim.getTime() + 3600e3) });
    conferir("espelho: o worker nao toca na linha do painel (nem escreve no ML)", [(await linhas(m))[0].situacao, semEscrita(ml)], ["ATIVA", true]);
    // Segunda leitura igual: nao cria de novo e nao regrava o anuncio.
    const antes = (await prisma.anuncio.findUnique({ where: { id: m.anuncio.id } })).atualizadoEm.getTime();
    const r2 = await E.espelharPromocoesDoAnuncio(await carregar(m), { ml, agora: maisMin(60) });
    conferir("espelho: leitura repetida nao cria nem regrava", [r2.criadas, r2.gravou, (await linhas(m)).length, (await prisma.anuncio.findUnique({ where: { id: m.anuncio.id } })).atualizadoEm.getTime() === antes], [0, false, 1, true]);
    // A promocao some do ML: a linha do painel encerra, sem escrita.
    ml.promocoes.set(m.mlb, []);
    const r3 = await E.espelharPromocoesDoAnuncio(await carregar(m), { ml, agora: maisMin(120) });
    conferir("espelho: ML_PAINEL que sumiu do ML vira ENCERRADA, sem escrita", [r3.encerradas, (await linhas(m))[0].situacao, (await carregar(m)).dados.promocoes.ativas.length, semEscrita(ml)], [1, "ENCERRADA", 0, true]);
  }

  // Foco 4: linha ATIVA do Rise e o ML sem promocao -> ENCERRADA, sem chamada de escrita, sem pendencia na falha.js.
  {
    const m = await novoML();
    const ml = falsoML([m]);
    const l = await linhaRise(m);
    const r = await E.espelharPromocoesDoAnuncio(await carregar(m), { ml, agora });
    const depois = await prisma.promocao.findUnique({ where: { id: l.id } });
    conferir("foco 4: ATIVA do Rise que o ML derrubou vira ENCERRADA por ML", [r.encerradas, depois.situacao, depois.encerradoPor, Boolean(depois.passos.ml.devolvidoEm)], [1, "ENCERRADA", "ML", true]);
    conferir("foco 4: sem chamada de escrita e sem 'preco que ficou' na falha.js", [semEscrita(ml), lugaresComPrecoDaPromocao(depois)], [true, []]);
    conferir("foco 4: dados.promocoes sem ativas", (await carregar(m)).dados.promocoes.ativas.length, 0);
  }

  // A nossa ainda no ML: fica ATIVA. Duvida tambem. Recem-aplicada tambem.
  {
    const m = await novoML();
    const ml = falsoML([m]);
    const l = await linhaRise(m);
    ml.promocoes.set(m.mlb, [{ id: "P-1", type: "PRICE_DISCOUNT", status: "started", price: 90, start_date: dataML(inicio), finish_date: dataML(fim) }]);
    const r = await E.espelharPromocoesDoAnuncio(await carregar(m), { ml, agora });
    conferir("espelho: a promocao do Rise ainda no ML fica ATIVA e nada nasce", [r.encerradas, r.criadas, (await prisma.promocao.findUnique({ where: { id: l.id } })).situacao, (await carregar(m)).dados.promocoes.ativas[0].origem], [0, 0, "ATIVA", "RISE"]);
    const m2 = await novoML();
    const ml2 = falsoML([m2]);
    const l2 = await linhaRise(m2, { passos: { ml: { aplicadoEm: "2026-12-09T12:00:00.000Z" } } });
    ml2.promocoes.set(m2.mlb, [{ type: "PRICE_DISCOUNT", status: "started", price: 90, start_date: "???", finish_date: "???" }]);
    await E.espelharPromocoesDoAnuncio(await carregar(m2), { ml: ml2, agora });
    conferir("espelho: promocao em duvida nao fecha a linha", (await prisma.promocao.findUnique({ where: { id: l2.id } })).situacao, "ATIVA");
    const m3 = await novoML();
    const l3 = await linhaRise(m3, { passos: { ml: { aplicadoEm: maisMin(-2).toISOString(), criada: { id: "P-3", preco: 90 } } } });
    await E.espelharPromocoesDoAnuncio(await carregar(m3), { ml: falsoML([m3]), agora });
    conferir("espelho: aplicada ha 2 min nao fecha (carencia)", (await prisma.promocao.findUnique({ where: { id: l3.id } })).situacao, "ATIVA");
  }

  // Leitura que falha: nao e "sem promocao". Nada muda e o dados.promocoes de antes fica.
  {
    const m = await novoML();
    const ml = falsoML([m]);
    ml.promocoes.set(m.mlb, [deal()]);
    await E.espelharPromocoesDoAnuncio(await carregar(m), { ml, agora });
    const l = await linhaRise(m, { situacao: "ATIVA" }).catch(() => null); // o indice unico: ja ha a do painel aberta
    conferir("falha: o indice unico parcial recusa a 2a aberta no anuncio (so uma linha aberta)", l, null);
    await prisma.promocao.updateMany({ where: { anuncioId: m.anuncio.id }, data: { situacao: "ENCERRADA" } });
    const rise = await linhaRise(m);
    const dadosAntes = (await carregar(m)).dados.promocoes;
    for (const [nome, falha] of [["500", { metodo: "GET", caminho: "/seller-promotions/items/", status: 500 }], ["429", { metodo: "GET", caminho: "/seller-promotions/items/", status: 429 }], ["rede", { metodo: "GET", caminho: "/seller-promotions/items/", lancar: true }]]) {
      const mlF = falsoML([m], { falhas: [falha] });
      mlF.promocoes.set(m.mlb, []);
      const erro = await E.espelharPromocoesDoAnuncio(await carregar(m), { ml: mlF, agora: maisMin(300) }).then(() => null, (e) => String(e?.message ?? e));
      conferir(`falha ${nome}: lanca, a linha continua ATIVA e dados.promocoes fica como estava`, [Boolean(erro), (await prisma.promocao.findUnique({ where: { id: rise.id } })).situacao, JSON.stringify((await carregar(m)).dados.promocoes) === JSON.stringify(dadosAntes), (await linhas(m)).length, semEscrita(mlF)], [true, "ATIVA", true, 2, true]);
    }
    // Resposta sem lista (formato que nao se entende): tambem nao e "sem promocao".
    const estranho = { get: async () => ({ ok: true, status: 200, dados: { message: "ok" } }), escritas: [] };
    const erroForma = await E.espelharPromocoesDoAnuncio(await carregar(m), { ml: estranho, agora: maisMin(300) }).then(() => null, (e) => String(e?.message ?? e));
    conferir("falha: resposta sem lista lanca e nao fecha a linha", [Boolean(erroForma), (await prisma.promocao.findUnique({ where: { id: rise.id } })).situacao], [true, "ATIVA"]);
  }

  // Pela releitura de hora em hora: so produto Conferido, a falha de um anuncio nao derruba a releitura e nada e escrito.
  {
    const a = await novoML();
    const b = await novoML({ conferido: false });
    const c = await novoML();
    const ml = falsoML([a, b, c], { falhas: [{ metodo: "GET", caminho: `/seller-promotions/items/${c.mlb}`, status: 500 }] });
    ml.promocoes.set(a.mlb, [deal()]);
    ml.promocoes.set(b.mlb, [deal()]);
    ml.promocoes.set(c.mlb, [deal()]);
    const r = await relerEstadosML({ ml, agora, anuncioIds: [a.anuncio.id, b.anuncio.id, c.anuncio.id], espera: 0, seguirCatalogo: false, bling: criarBlingFalso({ produtos: [] }) });
    conferir("releitura: espelha o Conferido (a linha nasce) e pula o nao Conferido", [(await linhas(a)).length, (await linhas(b)).length, r.promocoes?.conferidos], [1, 0, 2]);
    conferir("releitura: a falha de um anuncio so conta como falha e nao derruba a releitura", [(await linhas(c)).length, r.promocoes?.falhas, r.conferidos], [0, 1, 3]);
    conferir("releitura: nenhuma escrita no ML", semEscrita(ml), true);
  }

  // Sem subir o atualizadoEm (a lista do ML ordena por ele), no 1o espelho e na renovacao diaria; so o candidate: nada nasce.
  {
    const m = await novoML();
    const ml = falsoML([m]);
    ml.promocoes.set(m.mlb, [{ type: "PRICE_DISCOUNT", status: "candidate", price: 0 }, { id: "P-MLB9", type: "DEAL", status: "candidate", meli_percentage: 5 }]);
    const antes = (await prisma.anuncio.findUnique({ where: { id: m.anuncio.id } })).atualizadoEm.getTime();
    const r = await E.espelharPromocoesDoAnuncio(await carregar(m), { ml, agora });
    const meio = await prisma.anuncio.findUnique({ where: { id: m.anuncio.id } });
    conferir("candidate (price 0 e DEAL): grava o convite, nenhuma linha nasce e o atualizadoEm nao sobe", [r.gravou, r.criadas, (await linhas(m)).length, meio.dados.promocoes.convites.length, meio.atualizadoEm.getTime() === antes], [true, 0, 0, 1, true]);
    const r2 = await E.espelharPromocoesDoAnuncio(await carregar(m), { ml, agora: new Date(agora.getTime() + 25 * 3600e3) });
    const fim2 = await prisma.anuncio.findUnique({ where: { id: m.anuncio.id } });
    conferir("renovacao diaria do lidoEm nao sobe o atualizadoEm", [r2.gravou, fim2.dados.promocoes.lidoEm !== meio.dados.promocoes.lidoEm, fim2.atualizadoEm.getTime() === antes], [true, true, true]);
    // A mudanca de verdade (nasce a linha do painel) tambem nao sobe.
    ml.promocoes.set(m.mlb, [deal()]);
    await E.espelharPromocoesDoAnuncio(await carregar(m), { ml, agora: maisMin(30 * 60) });
    conferir("mudanca real tambem nao sobe o atualizadoEm", [(await linhas(m)).length, (await prisma.anuncio.findUnique({ where: { id: m.anuncio.id } })).atualizadoEm.getTime() === antes], [1, true]);
  }

  // A rodada de hora em hora (relerEstadosML sem anuncioIds) NAO espelha; quem espelha e a rotina propria promocoesML.
  {
    const m = await novoML();
    const ml = falsoML([m]);
    ml.promocoes.set(m.mlb, [deal()]);
    const r = await relerEstadosML({ ml, agora, espera: 0, seguirCatalogo: false, bling: criarBlingFalso({ produtos: [] }) });
    const gets = ml.chamadas.filter((x) => x.caminho.startsWith("/seller-promotions/")).length;
    conferir("rodada de hora em hora do estado nao espelha nem le campanhas", [r.promocoes, r.campanhas, gets, (await linhas(m)).length], [undefined, undefined, 0, 0]);
    const rot = await E.rodarEspelhoDasPromocoes({ ml, agora, espera: 0 });
    const mine = ml.chamadas.filter((x) => x.caminho === `/seller-promotions/items/${m.mlb}`).length;
    conferir("rotina promocoesML espelha o anuncio Conferido e le as campanhas, sem escrita", [(await linhas(m)).length, mine, typeof rot.campanhas, semEscrita(ml)], [1, 1, "number", true]);
    await prisma.rotinaDoWorker.deleteMany({ where: { id: "promocoesCampanhasML" } });
  }

  // ---- As campanhas da conta ----
  {
    const m = await novoML();
    const outro = await novoML({ conferido: false });
    const idsC = ["ZZ-PROMO-C1", "ZZ-PROMO-C2", "ZZ-PROMO-C3"];
    const guardada = await prisma.rotinaDoWorker.findUnique({ where: { id: "promocoesCampanhasML" } });
    await prisma.rotinaDoWorker.deleteMany({ where: { id: "promocoesCampanhasML" } });
    await prisma.campanhaML.deleteMany({ where: { id: { in: idsC } } });
    try {
      const campanhas = [
        { id: idsC[0], type: "DEAL", name: "Semana ZZ", status: "started", start_date: "2026-12-08T00:00:00-03:00", finish_date: "2026-12-20T00:00:00-03:00" },
        { id: idsC[1], type: "SMART", name: "Smart ZZ", status: "pending", start_date: "2026-12-15T00:00:00-03:00", finish_date: "2026-12-30T00:00:00-03:00" },
        { id: idsC[2], type: "DEAL", name: "Velha ZZ", status: "finished", start_date: "2026-11-01T00:00:00-03:00", finish_date: "2026-11-10T00:00:00-03:00" },
      ];
      const itens = {
        [idsC[0]]: [
          { id: m.mlb, status: "candidate", suggested_discounted_price: 85, min_discounted_price: 80, max_discounted_price: 90, meli_percentage: 7, original_price: 100 },
          { id: outro.mlb, status: "candidate", suggested_discounted_price: 85 }, // produto nao Conferido: fora
          { id: "MLB-DE-OUTRO", status: "candidate" }, // nao e do Rise: fora
          { id: m.mlb, status: "started" },
        ],
        [idsC[1]]: [],
      };
      const ml = criarMLFalso({ campanhas, candidatosDeCampanha: itens });
      const n = await E.lerCampanhasDaConta({ ml, agora });
      const c1 = await prisma.campanhaML.findUnique({ where: { id: idsC[0] } });
      conferir("campanhas: grava as 3 e devolve quantas", [n, await prisma.campanhaML.count({ where: { id: { in: idsC } } })], [3, 3]);
      conferir("campanhas: candidatos so os do Rise (Conferido) com a faixa e meli_percentage", [c1.tipo, c1.situacao, c1.candidatos.map((x) => [x.mlb, x.anuncioId === m.anuncio.id, x.precoSugerido, x.precoMinimo, x.precoMaximo, x.meli_percentage])], ["DEAL", "started", [[m.mlb, true, 85, 80, 90, 7]]]);
      conferir("campanhas: a encerrada fica sem candidatos", (await prisma.campanhaML.findUnique({ where: { id: idsC[2] } })).candidatos, []);
      conferir("campanhas: so le (nenhuma escrita)", semEscrita(ml), true);
      const gets = () => ml.chamadas.filter((x) => x.caminho.startsWith("/seller-promotions/users/")).length;
      const antesGets = gets();
      conferir("campanhas: dentro da hora nao le de novo", [await E.lerCampanhasDaConta({ ml, agora: maisMin(59) }), gets() === antesGets], [0, true]);
      ml.candidatosDeCampanha.set(idsC[0], []);
      conferir("campanhas: passada a hora le de novo", [await E.lerCampanhasDaConta({ ml, agora: maisMin(61) }), (await prisma.campanhaML.findUnique({ where: { id: idsC[0] } })).candidatos.length], [3, 0]);
      // Falha no /users: nao muda nada. Falha nos itens de UMA campanha: ela fica como estava e a hora nao e marcada.
      ml.candidatosDeCampanha.set(idsC[0], itens[idsC[0]]);
      const mlF = criarMLFalso({ campanhas, candidatosDeCampanha: itens, falhas: [{ metodo: "GET", caminho: "/seller-promotions/users/", status: 500 }] });
      conferir("campanhas: falha na lista da conta devolve 0 e nao mexe no banco", [await E.lerCampanhasDaConta({ ml: mlF, agora: maisMin(130) }), (await prisma.campanhaML.findUnique({ where: { id: idsC[0] } })).candidatos.length], [0, 0]);
      const mlG = criarMLFalso({ campanhas, candidatosDeCampanha: itens, falhas: [{ metodo: "GET", caminho: `/seller-promotions/promotions/${idsC[0]}/items`, status: 500 }] });
      const g = await E.lerCampanhasDaConta({ ml: mlG, agora: maisMin(131) });
      conferir("campanhas: falha nos itens de uma campanha deixa os candidatos dela como estavam", [g, (await prisma.campanhaML.findUnique({ where: { id: idsC[0] } })).candidatos.length], [2, 0]);
      const mlH = criarMLFalso({ campanhas, candidatosDeCampanha: { ...itens, [idsC[1]]: [] }, falhas: [{ metodo: "GET", caminho: `/seller-promotions/promotions/${idsC[0]}/items`, status: 429 }] });
      const gH = await E.lerCampanhasDaConta({ ml: mlH, agora: maisMin(131.5), forcar: true });
      conferir("campanhas: 429 para o laco (as outras nao sao lidas nesta rodada)", [gH, mlH.chamadas.filter((x) => x.caminho.includes("/promotions/")).length], [0, 1]);
      conferir("campanhas: com falha parcial a hora nao e marcada (tenta na proxima rodada)", await E.lerCampanhasDaConta({ ml: criarMLFalso({ campanhas, candidatosDeCampanha: itens }), agora: maisMin(132) }), 3);
    } finally {
      await prisma.campanhaML.deleteMany({ where: { id: { in: idsC } } });
      await prisma.rotinaDoWorker.deleteMany({ where: { id: "promocoesCampanhasML" } });
      if (guardada) await prisma.rotinaDoWorker.create({ data: { id: guardada.id, ultimaOkEm: guardada.ultimaOkEm, ultimaFalhaEm: guardada.ultimaFalhaEm, ultimoErro: guardada.ultimoErro, aviso: guardada.aviso, duracaoMs: guardada.duracaoMs, intervaloMs: guardada.intervaloMs, dados: guardada.dados ?? undefined } });
    }
  }
  // ---- Tarefa 9: o preco em vigor nos lugares que leem o preco ----
  {
    console.log("\nPreco em vigor (Tarefa 9)");
    const { normalizarDoRise, diferencas, normalizarDoBling, assinaturaDoRise, normalizarFornecedoresDoRise } = await import("../src/lib/blingSync/campos.js");
    const { sincronizarProduto } = await import("../src/lib/blingSync/envio.js");
    const { lerProdutoDoRise } = await import("../src/lib/blingSync/leitura.js");
    const { iconeBlingDoProduto } = await import("../src/lib/blingSync/estado.js");
    const { gravarPrecoVenda } = await import("../src/lib/ajusteRapido.js");
    const { devolverLojaBalcao } = await import("../src/lib/promocoes/lojaBalcao.js");
    const vigor = { grupo: "LOJA_BALCAO", situacao: "ATIVA", precoPromocional: 80, passos: { bling: { aplicadoEm: "2026-12-04T15:00:00.000Z" } } };
    const { criarBlingFalso } = await import("./lib/blingFalso.js");
    const { criarLojaIntegradaFalsa } = await import("./lib/lojaIntegradaFalsa.js");
    const precoBling = async (bling, id) => (await bling.get(`/produtos/${id}`)).dados.data.preco;
    const recarregar = (id) => prisma.promocao.findUnique({ where: { id } });
    let seq9 = 0;
    const novo = async ({ extra = {} } = {}) => {
      seq9 += 1;
      const sku = `ZZ-PROMO-T9-${seq9}`;
      const p = await prisma.produto.create({ data: { sku, tituloBase: `ZZ Tarefa 9 ${seq9}`, precoVenda: 100, custo: 40, conferido: true, blingId: String(910 + seq9), ...extra } });
      return { p, sku, blingId: 910 + seq9 };
    };

    // Puro: a comparacao com o Bling usa o preco em vigor; sem promocao, o de tabela.
    conferir("Bling: sem promocao compara o preco de tabela", normalizarDoRise({ precoVenda: 100 }).preco, 100);
    conferir("Bling: promocao ativa compara o preco da promocao", normalizarDoRise({ precoVenda: 100, promocaoLojaAtiva: vigor }).preco, 80);
    conferir("Bling: promocao agendada nao vale", normalizarDoRise({ precoVenda: 100, promocaoLojaAtiva: { ...vigor, situacao: "AGENDADA" } }).preco, 100);
    // Rodada 1: o preco da promocao so vale para o Bling se o worker o aplicou la (ATIVA com o Bling pulado ou ja devolvido
    // deixaria o Cadastrar/Sincronizar mandar o preco promocional a um Bling que nunca o teve).
    for (const [rotulo, passos] of [["Bling pulado", { bling: { pulado: "sem cadastro no Bling" } }], ["Bling ja devolvido", { bling: { aplicadoEm: "2026-12-04T15:00:00.000Z", devolvidoEm: "2026-12-04T16:00:00.000Z" } }], ["sem passo do Bling", {}], ["Bling aplicado mas pulado depois", { bling: { aplicadoEm: "2026-12-04T15:00:00.000Z", pulado: "sem cadastro no Bling" } }]]) {
      conferir(`Bling: promocao ativa com ${rotulo} manda o preco de tabela`, normalizarDoRise({ precoVenda: 100, promocaoLojaAtiva: { ...vigor, passos } }).preco, 100);
    }
    conferir(
      "Bling: Bling no preco da promocao nao acende o '!' do preco",
      diferencas(normalizarDoRise({ precoVenda: 100, promocaoLojaAtiva: vigor }), normalizarDoBling({ preco: 80 })).filter((d) => d.campo === "preco"),
      [],
    );

    // No banco: Sincronizar durante a promocao nao empurra o preco de tabela por cima do Bling.
    const item = await novo({ comLI: false, extra: { precoVenda: 100 } });
    const promocao = await prisma.promocao.create({
      data: { produtoId: item.p.id, grupo: "LOJA_BALCAO", precoPromocional: 80, precoAntes: { bling: 100, li: null }, inicio: new Date(Date.now() - 3600000), fim: new Date(Date.now() + 86400000), situacao: "ATIVA", origem: "RISE", passos: { bling: { aplicadoEm: new Date().toISOString() } } },
    });
    const noBling = (preco) => ({ id: item.blingId, codigo: item.sku, nome: "Nome no Bling", preco, unidade: "Un", tributacao: {}, estoque: { minimo: 0, maximo: 0, localizacao: "" }, variacoes: [], midia: { imagens: { internas: [] } }, estrutura: {}, camposCustomizados: [] });
    const patches = (b) => b.chamadas.filter((c) => c.metodo === "PATCH" && /^\/produtos\//.test(c.caminho));
    {
      const bling = criarBlingFalso({ produtos: [noBling(80)], exigirEscritaObrigatorio: false });
      const lido = await lerProdutoDoRise(item.p.id);
      conferir("lerProdutoDoRise traz a promocao ativa da loja", [lido.promocaoLojaAtiva?.situacao, Number(lido.promocaoLojaAtiva?.precoPromocional)], ["ATIVA", 80]);
      const r = await sincronizarProduto(item.p.id, bling);
      conferir("Sincronizar na promocao: ok e o preco nao esta entre os alterados", [r.ok, (r.alterados ?? []).some((a) => a.campo === "preco"), r.erro ?? null], [true, false, null]);
      conferir("Sincronizar na promocao: nenhum PATCH leva o preco e o Bling segue em 80", [patches(bling).some((c) => c.corpo && "preco" in c.corpo), await precoBling(bling, item.blingId)], [false, 80]);
      // A assinatura do icone e a do preco de TABELA: acabar a promocao nao acende o "!" por causa dela.
      const depois = await prisma.produto.findUnique({ where: { id: item.p.id } });
      const tabela = await lerProdutoDoRise(item.p.id);
      delete tabela.promocaoLojaAtiva;
      conferir("assinatura gravada = a do preco de tabela (sem a promocao)", depois.blingAssinatura, assinaturaDoRise(normalizarDoRise(tabela), normalizarFornecedoresDoRise(tabela.fornecedores)));
      conferir("icone do Bling nao acende por causa da promocao", iconeBlingDoProduto({ ...depois, fornecedores: [], _count: { movimentosEstoque: 0 } }).divergente, false);
    }
    // Contraste: sem promocao ativa o mesmo Sincronizar manda o preco de tabela.
    await prisma.promocao.update({ where: { id: promocao.id }, data: { situacao: "ENCERRADA" } });
    {
      const bling = criarBlingFalso({ produtos: [noBling(80)], exigirEscritaObrigatorio: false });
      const r = await sincronizarProduto(item.p.id, bling);
      conferir("sem promocao ativa o Sincronizar manda o preco de tabela", [r.ok, await precoBling(bling, item.blingId)], [true, 100]);
    }

    // Foco 2: o dono muda o precoVenda durante a promocao -> a devolucao manda o preco NOVO.
    const outro = await novo({ comLI: false, extra: { precoVenda: 30 } });
    const doOutro = await prisma.promocao.create({
      data: { produtoId: outro.p.id, grupo: "LOJA_BALCAO", precoPromocional: 24, precoAntes: { bling: 30 }, inicio: new Date(Date.now() - 3600000), fim: new Date(Date.now() + 86400000), situacao: "ATIVA", origem: "RISE", passos: { bling: { aplicadoEm: new Date().toISOString() } } },
    });
    conferir("edicao rapida do preco durante a promocao", (await gravarPrecoVenda(outro.p.id, "32")).ok, true);
    const lida = await recarregar(doOutro.id);
    conferir("Foco 2: precoAntes.bling vira 32; a LI nao depende do preco de tabela", [lida.precoAntes.bling, lida.precoAntes.li ?? null, Number((await prisma.produto.findUnique({ where: { id: outro.p.id } })).precoVenda)], [32, null, 32]);
    {
      const bling = criarBlingFalso({ produtos: [{ id: outro.blingId, codigo: outro.sku, nome: outro.sku, preco: 24 }], exigirEscritaObrigatorio: false });
      const li = criarLojaIntegradaFalsa({ produtos: [] });
      const d = await devolverLojaBalcao({ ...lida, precoPromocional: 24, produto: { sku: outro.sku, blingId: String(outro.blingId), anuncios: [] } }, { bling, li, agora: new Date() });
      conferir("Foco 2: a devolucao manda 32 ao Bling", [d.situacao, d.erro, await precoBling(bling, outro.blingId)], ["ENCERRADA", null, 32]);
    }
    // Sem promocao aberta nada muda; promocao ja devolvida nao e mexida.
    const solto = await novo({ comLI: false, extra: { precoVenda: 50 } });
    await gravarPrecoVenda(solto.p.id, "55");
    conferir("sem promocao: so o precoVenda muda", Number((await prisma.produto.findUnique({ where: { id: solto.p.id } })).precoVenda), 55);
    await prisma.promocao.update({ where: { id: doOutro.id }, data: { passos: { bling: { devolvidoEm: new Date().toISOString() } } } });
    await gravarPrecoVenda(outro.p.id, "33");
    conferir("passo do Bling ja devolvido nao e reescrito", (await recarregar(doOutro.id)).precoAntes.bling, 32);
  }
  await zerar();
}

  // ---- Tarefa 10: a lista da Central (filtro e ordem no banco antes de paginar) ----
  {
    console.log("\nLista da Central (Tarefa 10)");
    const { listarParaCentral } = await import("../src/lib/promocoes/lista.js");
    const agora = new Date("2026-12-04T15:00:00Z");
    const diasAtras = (n) => new Date(agora.getTime() - n * 86400000);
    const base = { conferido: true, precoVenda: 50 };
    const criar = (sku, extra) => prisma.produto.create({ data: { sku, tituloBase: `ZZ Central ${sku}`, ...base, ...extra } });
    // L1: nunca vendeu (10 x 5 = 50); L2: 200 dias (2 x 100 = 200); L3: vendeu ha 10 dias; L4: sem estoque;
    // L5: custo pelo rascunho do Bling (4 x 7,5 = 30); L6: 91 dias = parado (borda); L7: 90 dias = ainda nao; L8: Servico.
    const l1 = await criar("ZZ-PROMO-L1", { estoque: 10, custo: 5 });
    const l2 = await criar("ZZ-PROMO-L2", { estoque: 2, custo: 100, ultimaVendaEm: diasAtras(200) });
    const l3 = await criar("ZZ-PROMO-L3", { estoque: 5, custo: 10, ultimaVendaEm: diasAtras(10) });
    await criar("ZZ-PROMO-L4", { estoque: 0, custo: 10 });
    await criar("ZZ-PROMO-L5", { estoque: 4, fornecedorRascunho: { precoCusto: "7.5" } });
    await criar("ZZ-PROMO-L6", { estoque: 1, custo: 1, ultimaVendaEm: diasAtras(91) });
    await criar("ZZ-PROMO-L7", { estoque: 1, custo: 1, ultimaVendaEm: diasAtras(90) });
    await criar("ZZ-PROMO-L8", { estoque: 3, custo: 3, servico: true });
    const busca = "ZZ-PROMO-L";
    const skus = (r) => r.linhas.map((l) => l.sku);

    const padrao = await listarParaCentral({ busca, agora });
    conferir("Central: filtro Parados ligado por padrao e ordem por Parado (R$) desc", skus(padrao), ["ZZ-PROMO-L2", "ZZ-PROMO-L1", "ZZ-PROMO-L5", "ZZ-PROMO-L6"]);
    conferir("Central: 100 por pagina por padrao", [padrao.por, padrao.total, padrao.pagina], [100, 4, 1]);
    conferir("Central: dinheiro parado da linha", padrao.linhas.map((l) => l.dinheiroParado), [200, 50, 30, 1]);
    conferir("Central: resumo", padrao.resumo, { dinheiroParado: 281, parados: 4, kitsParados: 0, emPromocao: 0, convites: 0 });

    const pag2 = await listarParaCentral({ busca, agora, por: 2, pagina: 2 });
    conferir("Central: paginada no banco (pagina 2 de 2)", [skus(pag2), pag2.total, pag2.pagina, pag2.totalPaginas], [["ZZ-PROMO-L5", "ZZ-PROMO-L6"], 4, 2, 2]);
    const longe = await listarParaCentral({ busca, agora, por: 2, pagina: 9 });
    conferir("Central: pagina alem do fim cai na ultima", longe.pagina, 2);

    const todos = await listarParaCentral({ busca, agora, parados: false, ordenar: "estoque", direcao: "asc" });
    conferir("Central: sem o filtro, todos os conferidos (fora o Servico), ordem por estoque", skus(todos), ["ZZ-PROMO-L4", "ZZ-PROMO-L6", "ZZ-PROMO-L7", "ZZ-PROMO-L2", "ZZ-PROMO-L5", "ZZ-PROMO-L3", "ZZ-PROMO-L1"]);
    const porVenda = await listarParaCentral({ busca, agora, ordenar: "ultimaVenda", direcao: "asc" });
    conferir("Central: ordem pela ultima venda (sem venda primeiro)", skus(porVenda), ["ZZ-PROMO-L1", "ZZ-PROMO-L5", "ZZ-PROMO-L2", "ZZ-PROMO-L6"]);

    // Em promocao e com convite do ML.
    await prisma.promocao.create({ data: { produtoId: l3.id, grupo: "LOJA_BALCAO", precoPromocional: 40, precoAntes: {}, inicio: diasAtras(-1), fim: diasAtras(-5), situacao: "AGENDADA", origem: "RISE" } });
    await prisma.anuncio.create({ data: { produtoId: l1.id, canal: "MERCADO_LIVRE", status: "PUBLICADO", idExterno: "MLB-ZZ-L1", dados: { preco: 60, promocoes: { ativas: [], convites: [{ id: "C-1", tipo: "DEAL", nome: "12.12" }, { id: "C-2", tipo: "DEAL", nome: "Outra" }] } } } });
    const emPromo = await listarParaCentral({ busca, agora, parados: false, emPromocao: true });
    conferir("Central: filtro Em promocao", skus(emPromo), ["ZZ-PROMO-L3"]);
    conferir("Central: celula Loja e balcao agendada", [emPromo.linhas[0].loja?.situacao, Number(emPromo.linhas[0].loja?.preco)], ["AGENDADA", 40]);
    const comConvite = await listarParaCentral({ busca, agora, comConvite: true });
    conferir("Central: filtro Com convite ML", [skus(comConvite), comConvite.linhas[0]?.ml?.convites?.map((c) => c.nome)], [["ZZ-PROMO-L1"], ["12.12", "Outra"]]);
    conferir("Central: resumo conta promocao e convites", [comConvite.resumo.emPromocao, comConvite.resumo.convites], [1, 2]);
    const buscaNome = await listarParaCentral({ busca: "central zz-promo-l2", agora });
    conferir("Central: busca por palavras no nome e no codigo", skus(buscaNome), ["ZZ-PROMO-L2"]);
    void l2;

    // Kit de composicao (pedido do dono em 04/12/2026, Opcao 1): o kit e um jeito de vender a peca parada. Kit com peca
    // parada conta como parado, com o R$ parado das pecas paradas que usa (sem somar no topo); a peca mostra em quantos kits
    // esta e o filtro `kitsDe` lista esses kits.
    // K-P1: peca parada (10 x 2 = 20); K-P2: peca que vende; K-A: kit com P1 e P2; K-B: kit so com P2; K-C: kit com P1 sem estoque.
    const kp1 = await criar("ZZ-PROMO-KP1", { estoque: 10, custo: 2 });
    const kp2 = await criar("ZZ-PROMO-KP2", { estoque: 10, custo: 2, ultimaVendaEm: diasAtras(5) });
    const ka = await criar("ZZ-PROMO-KA", { tipo: "COMPOSICAO", estoque: 3, ultimaVendaEm: diasAtras(5) });
    const kb = await criar("ZZ-PROMO-KB", { tipo: "COMPOSICAO", estoque: 3 });
    const kc = await criar("ZZ-PROMO-KC", { tipo: "COMPOSICAO", estoque: 0 });
    await prisma.produtoComponente.createMany({
      data: [
        { kitId: ka.id, componenteId: kp1.id, quantidade: 2 },
        { kitId: ka.id, componenteId: kp2.id, quantidade: 1 },
        { kitId: kb.id, componenteId: kp2.id, quantidade: 1 },
        { kitId: kc.id, componenteId: kp1.id, quantidade: 1 },
      ],
    });
    const comKits = await listarParaCentral({ busca: "ZZ-PROMO-K", agora });
    conferir("Central/kit: kit com peca parada entra nos parados (vendeu ha 5 dias, mas a peca nao)", skus(comKits).sort(), ["ZZ-PROMO-KA", "ZZ-PROMO-KP1"]);
    const linhaKit = comKits.linhas.find((l) => l.sku === "ZZ-PROMO-KA");
    conferir("Central/kit: R$ parado do kit = o das pecas paradas que usa, com a lista delas", [linhaKit?.kit, linhaKit?.dinheiroParado, linhaKit?.pecasParadas], [true, 20, ["ZZ-PROMO-KP1"]]);
    conferir("Central/kit: o topo nao soma o kit (nem no R$ nem na contagem) e conta os kits a parte", comKits.resumo, { dinheiroParado: 20, parados: 1, kitsParados: 1, emPromocao: 0, convites: 0 });
    const linhaPeca = comKits.linhas.find((l) => l.sku === "ZZ-PROMO-KP1");
    conferir("Central/kit: a peca diz em quantos kits esta", [linhaPeca?.kit, linhaPeca?.kits], [false, 2]);
    const kitsDaPeca = await listarParaCentral({ kitsDe: kp1.id, agora });
    conferir("Central/kit: kitsDe lista os kits da peca (com e sem estoque, fora o filtro Parados)", skus(kitsDaPeca).sort(), ["ZZ-PROMO-KA", "ZZ-PROMO-KC"]);
    const kitsDaPecaNaBusca = await listarParaCentral({ busca: "ZZ-PROMO-K", kitsDe: kp1.id, agora });
    conferir("Central/kit: com kitsDe o topo continua o da busca (nao zera)", [kitsDaPecaNaBusca.total, kitsDaPecaNaBusca.resumo.dinheiroParado, kitsDaPecaNaBusca.resumo.parados], [2, 20, 1]);
    const semKits = await listarParaCentral({ busca: "ZZ-PROMO-K", agora, kits: false });
    conferir("Central/kit: kits:false (relatorio de domingo) deixa so as pecas", skus(semKits), ["ZZ-PROMO-KP1"]);
    void kb;

    // A janela conta o lucro com as mesmas regras do piso: no piso o lucro e >= 0, um centavo abaixo e < 0.
    const R = await import("../src/lib/promocoes/regras.js");
    const taxasLI = { pagamento: [{ percentual: 0.05, fixa: 0.5 }, { percentual: 0.02, fixa: 0 }] };
    const pisos = R.pisoLojaBalcao({ custo: 40, taxasLI });
    const noPiso = R.lucroLojaBalcao({ preco: pisos.li, custo: 40, taxasLI });
    const abaixo = R.lucroLojaBalcao({ preco: pisos.li - 0.01, custo: 40, taxasLI });
    conferir("Janela: lucro da LI no piso >= 0 e um centavo abaixo < 0", [noPiso.li >= 0, abaixo.li < 0], [true, true]);
    conferir("Janela: lucro do balcao no piso >= 0", R.lucroLojaBalcao({ preco: pisos.balcao, custo: 40, taxasLI }).balcao >= 0, true);
    const amostras = [{ preco: 40, percentual: 0.12, tarifaFixa: 6.5, frete: 0 }, { preco: 78.99, percentual: 0.12, tarifaFixa: 6.75, frete: 0 }, { preco: 79, percentual: 0.12, tarifaFixa: 0, frete: 20 }, { preco: 120, percentual: 0.13, tarifaFixa: 0, frete: 22 }];
    const faixas = R.faixasDasAmostras(amostras);
    conferir("Janela: faixas das amostras (abaixo de 79 a maior tarifa; acima, a amostra seguinte)", [faixas.taxas(50), faixas.frete(100), faixas.taxas(100).percentual], [{ percentual: 0.12, tarifaFixa: 6.75 }, 22, 0.13]);
    const pisoDoML = R.pisoML({ custo: 30, taxas: faixas.taxas, frete: faixas.frete, limite: 120 });
    conferir("Janela: lucro no ML no piso >= 0 e um centavo abaixo < 0", [R.lucroML({ preco: pisoDoML, custo: 30, ...faixas }) >= 0, R.lucroML({ preco: pisoDoML - 0.01, custo: 30, ...faixas }) < 0], [true, true]);
  }

  // ---- Precos lidos no ML: so do menor preco possivel para cima (janela da campanha rapida, 04/12/2026) ----
  {
    const { precosDasAmostras } = await import("../src/lib/promocoes/ml.js");
    conferir("Amostras: sem minimo, as faixas todas ate o preco atual", precosDasAmostras(120), [10, 25, 40, 60, 78.99, 79, 120]);
    conferir("Amostras: minimo da campanha acima de 79 le so o minimo e o atual", precosDasAmostras(120, 108), [108, 120]);
    conferir("Amostras: minimo abaixo de 79 le dali para cima", precosDasAmostras(120, 50), [50, 60, 78.99, 79, 120]);
    conferir("Amostras: minimo igual ou acima do atual e ignorado", precosDasAmostras(50, 50), [10, 25, 40, 50]);
  }

  // ---- Tarefa 11: entrar em campanha do ML em lote (cada anuncio com a sua Promocao; prejuizo recusado no servidor) ----
  {
    console.log("\nCampanhas do ML (Tarefa 11)");
    const { entrarNaCampanha } = await import("../src/lib/promocoes/banco.js");
    const { criarMLFalso } = await import("./lib/mlFalso.js");
    const agora = new Date("2026-12-10T12:00:00Z");
    const zerar = () => prisma.promocao.deleteMany({ where: { produto: { sku: { startsWith: "ZZ-PROMO-" } } } });
    await zerar();
    let seqC = 0;
    const novoC = async ({ custo = 40, preco = 100 } = {}) => {
      seqC += 1;
      const sku = `ZZ-PROMO-C${seqC}`;
      const mlb = `MLB78000${seqC}`;
      const p = await prisma.produto.create({ data: { sku, tituloBase: `ZZ Campanha ${seqC}`, precoVenda: preco, custo, conferido: true, pesoKg: 0.1, alturaCm: 5, larguraCm: 10, comprimentoCm: 10 } });
      const anuncio = await prisma.anuncio.create({
        data: {
          produtoId: p.id, canal: "MERCADO_LIVRE", status: "PUBLICADO", idExterno: mlb, categoriaExternaId: "MLB99779",
          dados: { preco, tipoAnuncio: "gold_special", envio: { pesoKg: 0.1, alturaCm: 5, larguraCm: 10, comprimentoCm: 10, logistica: "xd_drop_off", modo: "me2", freteGratis: false } },
        },
      });
      return { p, sku, mlb, anuncio, preco };
    };
    const falso = (itens) => {
      const ml = criarMLFalso();
      for (const i of itens) ml.itens.set(i.mlb, { id: i.mlb, status: "active", price: i.preco, family_name: i.sku });
      return ml;
    };
    const candidato = (i, extra = {}) => ({ mlb: i.mlb, anuncioId: i.anuncio.id, produtoId: i.p.id, status: "candidate", precoSugerido: 95, precoMinimo: 85, precoMaximo: 99, meli_percentage: 0, seller_percentage: 0, precoDoAnuncio: i.preco, ...extra });
    const recusouC = (fazer) => fazer().then(() => null, (e) => String(e?.message ?? e));

    const bom1 = await novoC();
    const bom2 = await novoC();
    const perde = await novoC({ custo: 90 });
    const salvoPeloML = await novoC({ custo: 90 });
    const fora = await novoC();
    const candidatos = [candidato(bom1), candidato(bom2, { meli_percentage: 3 }), candidato(perde), candidato(salvoPeloML, { meli_percentage: 30 })];
    await prisma.campanhaML.deleteMany({ where: { id: "ZZ-CAMP-1" } });
    await prisma.campanhaML.create({
      data: { id: "ZZ-CAMP-1", tipo: "SELLER_CAMPAIGN", nome: "ZZ Campanha 1", inicio: new Date("2026-12-09T03:00:00Z"), fim: new Date("2026-12-20T03:00:00Z"), situacao: "started", candidatos },
    });
    const ml = falso([bom1, bom2, perde, salvoPeloML, fora]);
    const todos = [bom1, bom2, perde, salvoPeloML];
    // O cliente manda tudo marcado, ate o que da prejuizo, e ate um % de banca inventado: o servidor decide.
    const pedido = [
      { anuncioId: bom1.anuncio.id, preco: 95 },
      { anuncioId: bom2.anuncio.id, preco: 95, mlBancaPercentual: 99 },
      { anuncioId: perde.anuncio.id, preco: 95, mlBancaPercentual: 99 },
      { anuncioId: salvoPeloML.anuncio.id, preco: 95 },
    ];
    const r = await entrarNaCampanha("ZZ-CAMP-1", pedido, { login: "teste", agora, ml });
    const por = (i) => r.find((x) => x.anuncioId === i.anuncio.id);
    conferir("Campanha: uma resposta por anuncio, na ordem pedida", r.map((x) => x.anuncioId), pedido.map((x) => x.anuncioId));
    conferir("Campanha: o que da lucro vira AGENDADA", [por(bom1).ok, por(bom2).ok, por(salvoPeloML).ok], [true, true, true]);
    conferir("Campanha: o que da prejuizo com o que o ML banca e recusado no servidor, mesmo marcado", [por(perde).ok, /prejuízo|piso/.test(por(perde).erro ?? "")], [false, true]);
    const gravadas = await prisma.promocao.findMany({ where: { produtoId: { in: todos.map((i) => i.p.id) } } });
    const deles = (i) => gravadas.find((g) => g.anuncioId === i.anuncio.id);
    conferir("Campanha: cada anuncio tem a sua Promocao e o prejuizado nao tem", [gravadas.length, Boolean(deles(perde))], [3, false]);
    conferir("Campanha: grava tipo, campanha, grupo, situacao e origem", [deles(bom1).tipoML, deles(bom1).campanhaId, deles(bom1).grupo, deles(bom1).situacao, deles(bom1).origem], ["SELLER_CAMPAIGN", "ZZ-CAMP-1", "ML", "AGENDADA", "RISE"]);
    conferir("Campanha: o % que o ML banca vem da campanha, nao do cliente", [deles(bom1), deles(bom2), deles(salvoPeloML)].map((g) => Number(g.mlBancaPercentual)), [0, 3, 30]);
    conferir("Campanha: preco da promocao e periodo da campanha", [Number(deles(bom1).precoPromocional), deles(bom1).inicio.toISOString(), deles(bom1).fim.toISOString()], [95, agora.toISOString(), "2026-12-20T03:00:00.000Z"]);
    conferir("Campanha: so le o ML (nenhuma escrita)", ml.escritas.length, 0);

    // Fora da lista de candidatos, ja aberto, preco fora da faixa, campanha que nao existe ou que acabou.
    const r2 = await entrarNaCampanha("ZZ-CAMP-1", [{ anuncioId: fora.anuncio.id, preco: 95 }, { anuncioId: bom1.anuncio.id, preco: 95 }], { login: "teste", agora, ml });
    conferir("Campanha: anuncio que nao e candidato recusa", [r2[0].ok, /candidato/.test(r2[0].erro ?? "")], [false, true]);
    conferir("Campanha: anuncio que ja tem promocao aberta recusa", [r2[1].ok, /já tem/.test(r2[1].erro ?? "")], [false, true]);
    const r3 = await entrarNaCampanha("ZZ-CAMP-1", [{ anuncioId: bom1.anuncio.id, preco: 70 }], { login: "teste", agora, ml });
    conferir("Campanha: preco fora da faixa do convite recusa", [r3[0].ok, /faixa/.test(r3[0].erro ?? "")], [false, true]);
    conferir("Campanha: campanha que nao existe recusa", /campanha/i.test((await recusouC(() => entrarNaCampanha("NAO-EXISTE", [{ anuncioId: bom1.anuncio.id, preco: 95 }], { agora, ml }))) ?? ""), true);
    await prisma.campanhaML.update({ where: { id: "ZZ-CAMP-1" }, data: { situacao: "finished" } });
    conferir("Campanha: campanha que acabou recusa", /encerrada/i.test((await recusouC(() => entrarNaCampanha("ZZ-CAMP-1", [{ anuncioId: fora.anuncio.id, preco: 95 }], { agora, ml }))) ?? ""), true);
    await prisma.campanhaML.deleteMany({ where: { id: "ZZ-CAMP-1" } });
    await zerar();

    // Fix 1: o minimo de 5% e do desconto do vendedor; no convite so vale a faixa. Convite so com preco sugerido (SMART) = so ele.
    const c97 = await novoC();
    const smartOk = await novoC();
    const smartOutro = await novoC();
    const semBordas = { precoMinimo: null, precoMaximo: null };
    await prisma.campanhaML.create({
      data: {
        id: "ZZ-CAMP-2", tipo: "SMART", nome: "ZZ Campanha 2", inicio: new Date("2026-12-09T03:00:00Z"), fim: new Date("2026-12-20T03:00:00Z"), situacao: "started",
        candidatos: [candidato(c97, { precoSugerido: 97, precoMinimo: 90, precoMaximo: 99 }), candidato(smartOk, { precoSugerido: 97, ...semBordas }), candidato(smartOutro, { precoSugerido: 97, ...semBordas })],
      },
    });
    const ml2 = falso([c97, smartOk, smartOutro]);
    const rf = await entrarNaCampanha("ZZ-CAMP-2", [{ anuncioId: c97.anuncio.id, preco: 97 }, { anuncioId: smartOk.anuncio.id, preco: 97 }, { anuncioId: smartOutro.anuncio.id, preco: 96 }], { login: "teste", agora, ml: ml2 });
    conferir("Campanha: preco 97 num anuncio de 100 (menos de 5%) entra, o 5% e so do desconto do vendedor", [rf[0].ok, rf[0].situacao], [true, "AGENDADA"]);
    conferir("Campanha: convite so com preco sugerido aceita o sugerido", rf[1].ok, true);
    conferir("Campanha: convite so com preco sugerido recusa outro preco", [rf[2].ok, /sugerido/.test(rf[2].erro ?? "")], [false, true]);
    const semNada = await novoC();
    await prisma.campanhaML.update({ where: { id: "ZZ-CAMP-2" }, data: { candidatos: [candidato(semNada, { precoSugerido: null, ...semBordas })] } });
    const rn = await entrarNaCampanha("ZZ-CAMP-2", [{ anuncioId: semNada.anuncio.id, preco: 97 }], { agora, ml: falso([semNada]) });
    conferir("Campanha: convite sem preco nenhum recusa", rn[0].ok, false);
    const { validarPromocao } = await import("../src/lib/promocoes/regras.js");
    const v = { grupo: "ML", precoPromocional: 97, precoAtual: 100, piso: 50, inicio: new Date("2026-12-10T03:00:00Z"), fim: new Date("2026-12-12T03:00:00Z"), agora };
    conferir("Regra: sem campanha o 5% continua", [validarPromocao(v).ok, validarPromocao({ ...v, campanhaId: "X" }).ok], [false, true]);
    await prisma.campanhaML.deleteMany({ where: { id: "ZZ-CAMP-2" } });
    await zerar();

    // Janela "Promocao": cada convite ganha a campanha gravada (periodo, preco do candidato e se da para entrar por ela).
    const { juntarCampanhasAosConvites } = await import("../src/lib/promocoes/janela.js");
    await prisma.campanhaML.deleteMany({ where: { id: { in: ["ZZ-CJ-1", "ZZ-CJ-2"] } } });
    await prisma.campanhaML.create({
      data: { id: "ZZ-CJ-1", tipo: "DEAL", nome: "ZZ Janela 1", inicio: new Date("2026-12-01T03:00:00Z"), fim: new Date("2026-12-18T03:00:00Z"), situacao: "started", candidatos: [{ anuncioId: "ZZ-A1", precoSugerido: 90, precoMinimo: 80, precoMaximo: 95, meli_percentage: 4.8 }] },
    });
    await prisma.campanhaML.create({ data: { id: "ZZ-CJ-2", tipo: "DEAL", nome: "ZZ Janela 2", inicio: null, fim: new Date("2026-12-01T03:00:00Z"), situacao: "started", candidatos: [{ anuncioId: "ZZ-A1" }] } });
    const anunciosJ = [{ id: "ZZ-A1", convites: [{ id: "ZZ-CJ-1", nome: "a", precoSugerido: 99, mlBancaPercentual: 1 }, { id: "ZZ-CJ-2", nome: "b" }, { id: "NAO-LIDA", nome: "c" }] }, { id: "ZZ-A2", convites: [{ id: "ZZ-CJ-1", nome: "a" }] }];
    await juntarCampanhasAosConvites(anunciosJ, agora);
    const [cj1, cj2, cj3] = anunciosJ[0].convites;
    conferir("Janela: convite com campanha viva traz o preco e o % do candidato, o fim e nenhum motivo", [cj1.precoSugerido, cj1.precoMaximo, cj1.mlBancaPercentual, cj1.fim, cj1.motivo], [90, 95, 4.8, "2026-12-18T03:00:00.000Z", null]);
    conferir("Janela: campanha que ja acabou vem com o motivo", /encerrada/.test(cj2.motivo ?? ""), true);
    conferir("Janela: convite que o worker ainda nao gravou manda ao painel", /painel/.test(cj3.motivo ?? ""), true);
    conferir("Janela: anuncio fora dos candidatos nao entra", /candidato/.test(anunciosJ[1].convites[0].motivo ?? ""), true);
    await prisma.campanhaML.deleteMany({ where: { id: { in: ["ZZ-CJ-1", "ZZ-CJ-2"] } } });
  }
} finally {
  await limpar();
  await prisma.$disconnect();
}

console.log(falhas ? `\n${falhas} FALHA(S)` : "\ntudo certo");
process.exit(falhas ? 1 : 0);
