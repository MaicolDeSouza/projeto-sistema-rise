import "dotenv/config";

/**
 * Testes do modulo Pedidos de venda (spec 2026-11-04-modulo-pedidos-de-venda-design.md): banco, normalizadores,
 * status, cliente automatico, itens, lucro, pecas, aplicarPedidoLido e a leitura contra o ML falso, a LI falsa e o
 * Bling falso. SEM rede.
 *
 *   npm run teste:pedidos
 *   npm run teste:pedidos -- --manter (deixa os ZZ no banco, para conferir a tela)
 *
 * So escreve pedidos ZZ-PED-*, produtos ZZ-PED-* e clientes "ZZ Ped *" (documentos de teste), apagados no comeco
 * e no fim.
 */

const { register } = await import("node:module");
const { pathToFileURL } = await import("node:url");
register(new URL("./resolver-alias.js", import.meta.url), pathToFileURL("./"));

const manter = process.argv.includes("--manter");

const { config } = await import("../src/lib/integracoes/config.js");
const { prisma } = await import("../src/lib/db.js");
const { criarMLFalso } = await import("./lib/mlFalso.js");
const { criarLojaIntegradaFalsa } = await import("./lib/lojaIntegradaFalsa.js");
const { criarBlingFalso } = await import("./lib/blingFalso.js");
const { readFileSync } = await import("node:fs");
const { normalizarPedidoML, nfDoML } = await import("../src/lib/pedidos/ml.js");
const { normalizarPedidoLI, escolherEtiquetaEnviali } = await import("../src/lib/pedidos/li.js");
const { normalizarPedidoBling, classificarLojaDoBling } = await import("../src/lib/pedidos/bling.js");
const { statusDoPedido, statusDoEnvio, situacaoDoPedido, condicaoDaSituacao, ehPedidoSoDeServico, ONDE_SO_SERVICO, SITUACOES } = await import("../src/lib/pedidos/status.js");
const { clienteDoPedido } = await import("../src/lib/pedidos/cliente.js");
const { custoCongeladoDoProduto, casarItens } = await import("../src/lib/pedidos/itens.js");
const { parcelasDaEstimativa, parcelasDoReal, devolvido, lucroDivergente, lucroFechado, estimativaValida, estimativaPelasContas, divergenciaAceitaVale, descontoDaVenda, receitaComDesconto } = await import("../src/lib/pedidos/lucro.js");
const { resumoDoMercadoPago, conferirComMercadoPago } = await import("../src/lib/pedidos/mercadoPago.js");
const { codigoVendido } = await import("../src/lib/pedidos/codigo.js");
const { necessidadeDoPedido, calcularPecas, saldoSemCorte } = await import("../src/lib/pedidos/pecas.js");
const { aplicarPedidoLido, listarPedidosDeVenda, lerPedidoDeVenda, marcarEmSeparacao, salvarCustoDoFreteManual, vincularCliente, espelharNoBling, criarClienteDoPedido, buscarClientesParaVincular, opcoesDasColunas, resumoDaLista, recalcularPecasDosPedidosAbertos, pedidosParaReconferir, pedidosParaConferirNoMercadoPago, preencherEstimativasDoProduto, aceitarDivergenciaDoLucro } = await import("../src/lib/pedidos/banco.js");
const { rodarLeituraDePedidos, reconferirPedidosPendentes, conferirMercadoPagoPendentes, lerPedidoDaOrigem: lerPedidoDaOrigemRC } = await import("../src/lib/pedidos/leitura.js");
const { ROTINAS_DO_WORKER } = await import("../src/lib/saude/regras.js");
const { RECURSOS } = await import("../src/lib/acessos/recursos.js");
const { Prisma } = await import("@/generated/prisma/client");
const { lerTaxas, salvarTaxas, TIPOS_DE_PAGAMENTO_LI } = await import("../src/lib/pedidos/taxas.js");

/** Le uma fixture de scripts/lib/fixtures/pedidos/ (copia nova a cada chamada: o teste edita a vontade). */
function fx(nome) {
  return JSON.parse(readFileSync(new URL(`./lib/fixtures/pedidos/${nome}.json`, import.meta.url), "utf8"));
}

/** Os tres falsos ja carregados com as fixtures de pedidos, novos a cada chamada. */
function falsos() {
  const ml = criarMLFalso({
    pedidos: [fx("ml-order")],
    envios: [fx("ml-shipment"), fx("ml-shipment-return")],
    custosDosEnvios: { 40000000001: fx("ml-shipment-costs"), 40000000002: fx("ml-shipment-return-costs") },
    faturas: [fx("ml-invoice")],
    cobrancas: { 2000000001: fx("ml-billing") },
  });
  const li = criarLojaIntegradaFalsa({
    pedidos: [fx("li-pedido")],
    situacoes: fx("li-situacoes").objects,
    historicos: fx("li-historico").objects,
    etiquetas: fx("li-enviali"),
  });
  const bling = criarBlingFalso({
    pedidosDeVenda: fx("bling-pedido"),
    formasDePagamento: fx("bling-formas").data,
    situacoesDeVenda: fx("bling-situacoes"),
    canaisDeVenda: fx("bling-canais").data,
    notas: [fx("bling-nfe").data],
  });
  return { ml, li, bling };
}

let falhas = 0;
function conferir(nome, obtido, esperado) {
  const ok = JSON.stringify(obtido) === JSON.stringify(esperado);
  if (!ok) falhas++;
  console.log(
    `${ok ? "ok   " : "FALHA"} ${nome}${ok ? "" : ` -> obtido ${JSON.stringify(obtido)}, esperado ${JSON.stringify(esperado)}`}`,
  );
}

/** Documentos dos clientes de teste (formatados como o Cliente grava). */
const DOCUMENTOS_DE_TESTE = ["123.456.789-09", "11.222.333/0001-81", "000.000.000-00"];

async function limpar() {
  const ZZ = { sku: { startsWith: "ZZ-PED-" } };
  if (prisma.reclamacaoML) await prisma.reclamacaoML.deleteMany({ where: { OR: [{ id: { startsWith: "ZZ-PED-RC-" } }, { id: { startsWith: "ZZ-PED-DV-" } }] } });
  // A reclamacao da loja segura o pedido (Restrict) e leva as notas junto (Cascade): sai antes dele.
  if (prisma.reclamacaoLoja) await prisma.reclamacaoLoja.deleteMany({ where: { pedido: { numero: { startsWith: "ZZ-PED-" } } } });
  const pedidos = { OR: [{ numero: { startsWith: "ZZ-PED-" } }, { nomeDoComprador: { contains: "ZZ Ped" } }] };
  // A conta a receber nao sai com o pedido (SetNull): apagada antes, para nao ficar orfa no Financeiro.
  await prisma.contaFinanceira.deleteMany({ where: { OR: [{ pedido: pedidos }, { pedidoId: null, nomeDaPessoa: { startsWith: "ZZ Ped" } }] } });
  await prisma.pedidoDeVenda.deleteMany({ where: pedidos });
  if (prisma.notificacaoDePedido) await prisma.notificacaoDePedido.deleteMany({ where: { recurso: { contains: "ZZ-PED" } } });
  await prisma.ordemDeProducao.deleteMany({ where: { produto: ZZ } });
  await prisma.pedidoDeCompra.deleteMany({ where: { fornecedor: { nome: { startsWith: "ZZ Ped " } } } });
  await prisma.fornecedor.deleteMany({ where: { nome: { startsWith: "ZZ Ped " } } });
  // A peca de um kit e a peca propria tem Restrict: saem antes dos produtos.
  await prisma.pecaPropriaDoProduto.deleteMany({ where: { OR: [{ produto: ZZ }, { componente: ZZ }] } });
  await prisma.produtoComponente.deleteMany({ where: { kit: ZZ } });
  // As contas do editor dos produtos de teste (sem chave estrangeira: saem antes, pelo id).
  await prisma.contaDoEditorML.deleteMany({ where: { produtoId: { in: (await prisma.produto.findMany({ where: ZZ, select: { id: true } })).map((p) => p.id) } } });
  await prisma.consumoDeInsumo.deleteMany({ where: ZZ });
  await prisma.produto.deleteMany({ where: ZZ });
  await prisma.cliente.deleteMany({
    where: { OR: [{ documento: { in: DOCUMENTOS_DE_TESTE } }, { nome: { startsWith: "ZZ Ped " } }] },
  });
}

// Os insumos do dono (04/12/2026): toda venda postada que a leitura grava desconta uma etiqueta 10x15. A 10x15 de verdade
// fica pausada durante o teste e volta no fim, para os pedidos ZZ-PED nunca mexerem no estoque dela.
const etiquetasDoDono = (await prisma.produto.findMany({ where: { insumo: true, ativo: true, insumoTipo: "ETIQUETA_DE_ENVIO", NOT: { sku: { startsWith: "ZZ-PED-" } } }, select: { id: true } })).map((p) => p.id);
if (etiquetasDoDono.length) await prisma.produto.updateMany({ where: { id: { in: etiquetasDoDono } }, data: { ativo: false } });

try {
  await limpar();

  // -------------------------------------------------------------------------
  // Tarefa 1: banco e configuracao
  // -------------------------------------------------------------------------
  console.log("\nBanco e configuracao");
  const criado = await prisma.pedidoDeVenda.create({
    data: {
      origem: "MERCADO_LIVRE",
      canal: "MERCADO_LIVRE",
      idExterno: "ZZ-PED-1",
      numero: "ZZ-PED-1",
      dataDaVenda: new Date(),
      atualizadoNaOrigemEm: new Date(),
      statusDaOrigem: "paid",
      status: "PAGO",
      enderecoDeEntrega: {},
      pagamento: [],
      envio: {},
      historico: [],
      totalProdutos: 10,
      desconto: 0,
      freteCobrado: 0,
      total: 10,
    },
  });
  conferir(
    "pedido gravado com o padrao",
    [criado.statusDoEnvio, criado.emSeparacao, criado.lucroFechado, criado.avisos],
    ["SEM_ENVIO", false, false, []],
  );
  conferir("config.pedidos.desde", config.pedidos.desde.toISOString(), "2026-11-01T03:00:00.000Z");
  conferir("config.travas.nfe fechada", config.travas.nfe, false);

  // -------------------------------------------------------------------------
  // Tarefa 2: os tres falsos com as rotas de pedidos
  // -------------------------------------------------------------------------
  console.log("\nFalsos");
  {
    const { ml, li, bling } = falsos();
    conferir(
      "ML falso: search pagina e filtra",
      (await ml.get("/orders/search", { seller: "212386247", "order.date_created.from": "2026-11-01T00:00:00.000-03:00", limit: 50, offset: 0 })).dados.results.map((o) => o.id),
      [2000000001],
    );
    conferir(
      "ML falso: search por last_updated nao acha o antigo",
      (await ml.get("/orders/search", { seller: "212386247", "order.date_last_updated.from": "2026-11-03T12:00:00.000-03:00", limit: 50, offset: 0 })).dados.results.length,
      0,
    );
    conferir("ML falso: pedido", (await ml.get("/orders/2000000001")).dados.order_items[0].sale_fee, 12.95);
    conferir("ML falso: billing_info", (await ml.get("/orders/2000000001/billing_info")).dados.billing_info.doc_number, "12345678909");
    conferir("ML falso: envios do pedido (ida e retorno)", (await ml.get("/orders/2000000001/shipments")).dados.map((e) => e.type ?? "forward"), ["forward", "return"]);
    conferir(
      "ML falso: shipment com X-Api-Version",
      (await ml.get("/shipments/40000000001", { views: "destination" }, { headers: { "X-Api-Version": "2" } })).dados.tracking_number,
      "BR123456789BR",
    );
    conferir("ML falso: chamadas guardam os headers", ml.chamadas.at(-1).headers, { "X-Api-Version": "2" });
    conferir("ML falso: custos do envio (o frete de cada lado)", (await ml.get("/shipments/40000000001/costs")).dados.senders[0].cost, 18.12);
    conferir("ML falso: fatura do pedido", (await ml.get("/users/212386247/invoices/orders/2000000001")).dados.invoice_number, "1234");
    conferir("ML falso: fatura inexistente da 404", (await ml.get("/users/212386247/invoices/orders/2000000002")).status, 404);
    conferir("ML falso: pedidos e um Map editavel", ml.pedidos instanceof Map && ml.pedidos.has(2000000001), true);

    conferir("LI falsa: search since_criado", (await li.get("/pedido/search", { since_criado: "2026-11-01T00:00:00", limit: 50, offset: 0 })).dados.objects.map((p) => p.numero), [5001]);
    conferir("LI falsa: mais de 50 por pagina e recusado, como na real", (await li.get("/pedido/search", { limit: 100 })).status, 400);
    conferir("LI falsa: search since_atualizado nao acha o antigo", (await li.get("/pedido/search", { since_atualizado: "2026-11-04T00:00:00", limit: 50 })).dados.meta.total_count, 0);
    conferir("LI falsa: pedido", (await li.get("/pedido/5001")).dados.cliente.cpf, "12345678909");
    conferir("LI falsa: situacoes", (await li.get("/situacao")).dados.objects.find((s) => s.codigo === "pedido_pago").id, 4);
    conferir("LI falsa: historico por numero", (await li.get("/situacao_historico/search", { numero: 5001 })).dados.objects.length, 2);
    conferir("LI falsa: enviali pela raiz", (await li.get("/enviali/v2/postage", { search: "5001" }, { base: "raiz" })).dados[0].estimate.price, 1812);
    conferir("LI falsa: enviali de outro pedido e vazio", (await li.get("/enviali/v2/postage", { search: "5002" }, { base: "raiz" })).dados, []);
    li.falhas = { "GET /pedido/5001": 500 };
    conferir("LI falsa: falha configurada depois de criada", (await li.get("/pedido/5001")).status, 500);
    li.falhas = {};
    conferir("LI falsa: pedidos e um Map editavel", li.pedidos instanceof Map && li.pedidos.has(5001), true);

    // fixtures do Bling: 7001 digitado no Bling (loja ausente), 7002 espelho do ML 2000000001 (loja 206326819, numero "123"), 7003 espelho da LI 5001 (loja 203478870), 7004 da loja "Shopee 4hobby" (ignorado)
    conferir("Bling falso: pedidos por data", (await bling.get("/pedidos/vendas", { dataInicial: "2026-11-01", dataFinal: "2026-11-30", pagina: 1, limite: 100 })).dados.data.map((p) => p.id), [7001, 7002, 7003, 7004]);
    conferir("Bling falso: lista e resumida (sem itens)", "itens" in (await bling.get("/pedidos/vendas", { dataInicial: "2026-11-01", dataFinal: "2026-11-30" })).dados.data[0], false);
    conferir("Bling falso: pedidos fora da data", (await bling.get("/pedidos/vendas", { dataInicial: "2026-12-01", dataFinal: "2026-12-31" })).dados.data, []);
    conferir("Bling falso: pagina 2 vazia", (await bling.get("/pedidos/vendas", { dataInicial: "2026-11-01", dataFinal: "2026-11-30", pagina: 2, limite: 100 })).dados.data, []);
    conferir("Bling falso: pedido", (await bling.get("/pedidos/vendas/7002")).dados.data.loja.id, 206326819);
    conferir("Bling falso: formas de pagamento", (await bling.get("/formas-pagamentos")).dados.data.find((f) => f.id === 1).descricao, "Pix");
    conferir("Bling falso: modulos", (await bling.get("/situacoes/modulos")).dados.data.find((m) => m.nome === "Vendas").id, 98310);
    conferir("Bling falso: situacoes de vendas", (await bling.get("/situacoes/modulos/98310")).dados.data.find((s) => s.id === 15).nome, "Em andamento");
    conferir("Bling falso: canais", (await bling.get("/canais-venda")).dados.data.map((c) => c.descricao), ["Rise_ML", "ML_4h", "Loja Integrada", "Shopee 4hobby"]);
    conferir("Bling falso: nfe", (await bling.get("/nfe/9001")).dados.data.chaveAcesso.length, 44);
  }

  // -------------------------------------------------------------------------
  // Tarefa 3: normalizadores puros (ML, LI, Bling) e a etiqueta do Enviali
  // -------------------------------------------------------------------------
  console.log("\nNormalizar");
  {
    const ml1 = normalizarPedidoML({ order: fx("ml-order"), billing: fx("ml-billing"), shipments: [{ id: 40000000001, type: "forward" }], shipment: fx("ml-shipment"), custos: fx("ml-shipment-costs"), retorno: null, invoice: fx("ml-invoice") });
    conferir("ML: cabecalho", [ml1.origem, ml1.idExterno, ml1.numero, ml1.comprador.documento], ["MERCADO_LIVRE", "2000000001", "2000000001", "12345678909"]);
    conferir("ML: comprador e endereco", [ml1.comprador.nome, ml1.comprador.telefone, ml1.enderecoDeEntrega.cidade, ml1.enderecoDeEntrega.uf, ml1.enderecoDeEntrega.cep], ["Joao ZZ Ped Silva", "54988990008", "Caxias do Sul", "RS", "95010000"]);
    conferir("ML: item com comissao", [ml1.itens[0].quantidade, ml1.itens[0].comissao, ml1.itens[0].codigoNaOrigem], [2, 25.9, "100101"]);
    conferir("ML: frete do vendedor do envio", [ml1.envio.custoDoVendedor, ml1.envio.fonteDoCusto, ml1.envio.rastreio], [18.12, "envio", "BR123456789BR"]);
    conferir("ML: totais e pagamento", [ml1.totais, ml1.pagamento[0].tipo, ml1.pagamento[0].status], [{ totalProdutos: 119.8, desconto: 0, freteCobrado: 18.12, total: 137.92 }, "account_money", "approved"]);
    // O order_cost do envio e o VALOR DO PEDIDO (medido na VPS em 04/11/2026): sem os custos do envio, o frete fica estimado.
    conferir(
      "ML: order_cost do envio nunca vira frete",
      (({ custoDoVendedor, fonteDoCusto }) => [custoDoVendedor, fonteDoCusto])(normalizarPedidoML({ order: fx("ml-order"), billing: null, shipments: [], shipment: fx("ml-shipment"), retorno: null, invoice: null }).envio),
      [null, "estimado"],
    );
    conferir("ML: sem envio = estimado", normalizarPedidoML({ order: fx("ml-order"), billing: null, shipments: [], shipment: null, retorno: null, invoice: null }).envio.fonteDoCusto, "estimado");
    // Prazo de despacho (08/11/2026): o `expected_date` do /shipments/{id}/sla e o limite que conta na reputacao; sem ele
    // (envio ainda em "manufacturing"), o dia em que o ML libera a etiqueta (`buffering`), as 16:30, marcado como estimado.
    conferir(
      "ML: despachar ate pelo sla",
      (({ despacharAte, despachoEstimado }) => [despacharAte, despachoEstimado])(normalizarPedidoML({ order: fx("ml-order"), shipment: fx("ml-shipment"), sla: { status: "on_time", expected_date: "2026-11-11T16:30:00-03:00" } }).envio),
      ["2026-11-11T19:30:00.000Z", false],
    );
    conferir(
      "ML: sem sla, o dia do buffering as 16:30 e estimado",
      (({ despacharAte, despachoEstimado }) => [despacharAte, despachoEstimado])(normalizarPedidoML({ order: fx("ml-order"), shipment: { ...fx("ml-shipment"), shipping_option: { buffering: { date: "2026-11-12T00:00:00.000Z" } } } }).envio),
      ["2026-11-12T19:30:00.000Z", true],
    );
    {
      const nenvio = normalizarPedidoML({ order: fx("ml-order"), shipment: { ...fx("ml-shipment"), id: 4330, mode: "me2", lead_time: { buffering: { date: "2026-12-08T00:00:00.000-03:00" } } } }).envio;
      conferir("ML: envio guarda id, modo e liberação", [nenvio.id, nenvio.modo, nenvio.liberaEtiquetaEm], ["4330", "me2", "2026-12-08T03:00:00.000Z"]);
      const semEnvio = normalizarPedidoML({ order: fx("ml-order"), shipment: null }).envio;
      conferir("ML: sem envio, id e liberação nulos", [semEnvio.id, semEnvio.liberaEtiquetaEm], [null, null]);
      conferir("ML: nfDoML igual ao p.nf", nfDoML(fx("ml-invoice")), normalizarPedidoML({ order: fx("ml-order"), invoice: fx("ml-invoice") }).nf);
      conferir("ML: nfDoML sem fatura é null", nfDoML(null), null);
    }
    conferir("ML: sem sla nem buffering, sem prazo", normalizarPedidoML({ order: fx("ml-order"), shipment: null }).envio.despacharAte, null);
    {
      const { situacaoDoDespacho, fimDoDiaEmSaoPaulo } = await import("../src/lib/pedidos/despacho.js");
      // Domingo 08/11/2026 10:00 em Sao Paulo.
      const agora = new Date("2026-11-08T13:00:00.000Z");
      const aPostar = (despacharAte) => situacaoDoDespacho({ statusDoEnvio: "A_POSTAR", despacharAte }, agora);
      conferir("despacho: hoje com a hora", aPostar("2026-11-08T19:30:00.000Z"), { chave: "hoje", texto: "Enviar hoje até 16:30" });
      conferir("despacho: amanha", aPostar("2026-11-09T19:30:00.000Z"), { chave: "amanha", texto: "Enviar amanhã até 16:30" });
      conferir("despacho: outro dia", aPostar("2026-11-11T19:30:00.000Z"), { chave: "depois", texto: "Enviar qua 11/11 até 16:30" });
      conferir("despacho: passou da hora de hoje = atrasado", aPostar("2026-11-08T12:00:00.000Z"), { chave: "atrasado", texto: "Atrasado: era hoje até 09:00" });
      conferir("despacho: dia anterior = atrasado", aPostar("2026-11-06T19:30:00.000Z"), { chave: "atrasado", texto: "Atrasado: era sex 06/11 até 16:30" });
      conferir("despacho: ja postado nao mostra nada", situacaoDoDespacho({ statusDoEnvio: "POSTADO", despacharAte: "2026-11-08T19:30:00.000Z" }, agora), null);
      conferir("despacho: sem prazo nao mostra nada", aPostar(null), null);
      conferir("fim do dia de Sao Paulo", fimDoDiaEmSaoPaulo(agora).toISOString(), "2026-11-09T02:59:59.999Z");
      conferir("fim do dia de Sao Paulo perto da meia-noite UTC", fimDoDiaEmSaoPaulo(new Date("2026-11-09T01:30:00.000Z")).toISOString(), "2026-11-09T02:59:59.999Z");
      // Com o status (a lista de Vendas, 08/11/2026): so o pedido pago, a postar ou sem envio; prazo so do dia sem hora.
      const comStatus = (status, statusDoEnvio, despacharAte) => situacaoDoDespacho({ status, statusDoEnvio, despacharAte }, agora);
      conferir("despacho: nao pago com prazo nao mostra", comStatus("AGUARDANDO_PAGAMENTO", "A_POSTAR", "2026-11-08T19:30:00.000Z"), null);
      conferir("despacho: aguardando pecas mostra", comStatus("AGUARDANDO_PECAS", "A_POSTAR", "2026-11-08T19:30:00.000Z")?.chave, "hoje");
      conferir("despacho: Bling sem envio mostra o dia sem a hora", comStatus("PAGO", "SEM_ENVIO", "2026-11-09T02:59:00.000Z"), { chave: "hoje", texto: "Enviar hoje" });
      conferir("despacho: Bling atrasado sem a hora", comStatus("PAGO", "SEM_ENVIO", "2026-11-07T02:59:00.000Z"), { chave: "atrasado", texto: "Atrasado: era sex 06/11" });
      conferir("despacho: enviado nao mostra", comStatus("ENVIADO", "EM_TRANSITO", "2026-11-08T19:30:00.000Z"), null);
    }
    {
      // Dias de envio (pedido do dono em 22/11/2026): sabado, domingo e feriado (nacional, RS e Caxias do Sul) nao contam.
      const { domingoDePascoa, feriadoDe, ehDiaUtil, diaUtilAPartirDe, proximoDiaUtil } = await import("../src/lib/diasUteis.js");
      const { prazoDeDespachoLI, prazoDeDespachoBling, prazoDeDespachoML, prazoDeUmDiaUtil } = await import("../src/lib/pedidos/despacho.js");
      conferir("Pascoa de 2026 e 2027", [domingoDePascoa(2026), domingoDePascoa(2027)], ["2026-04-05", "2027-03-28"]);
      conferir(
        "feriados: Consciencia Negra, Sexta-feira Santa, Farroupilha, aniversario de Caxias, Carnaval e Corpus Christi",
        ["2026-11-20", "2026-04-03", "2026-09-20", "2026-06-01", "2026-02-17", "2026-06-04", "2026-11-19"].map(feriadoDe),
        ["Dia da Consciência Negra", "Sexta-feira Santa", "Revolução Farroupilha", "Aniversário de Caxias do Sul", "Carnaval (terça)", "Corpus Christi", null],
      );
      conferir("dia util: sabado, domingo e feriado nao; quinta sim", ["2026-11-21", "2026-11-22", "2026-11-20", "2026-11-19"].map(ehDiaUtil), [false, false, false, true]);
      conferir("proximo dia util: quinta 19/11 pula o feriado e o fim de semana", proximoDiaUtil("2026-11-19"), "2026-11-23");
      conferir("dia util a partir de: dia util fica, sabado vai para segunda", [diaUtilAPartirDe("2026-11-18"), diaUtilAPartirDe("2026-11-21")], ["2026-11-18", "2026-11-23"]);
      // Os dois casos da tela do dono: LI paga quinta 19/11 22:18 e sexta (feriado) 20/11 15:42 vencem segunda 23/11.
      conferir("LI: pago quinta 22:18 com a sexta feriado vence segunda 22:18", prazoDeUmDiaUtil(new Date("2026-11-19T22:18:00-03:00")).toISOString(), "2026-11-24T01:18:00.000Z");
      conferir("LI: pago no feriado 15:42 vence segunda 15:42", prazoDeUmDiaUtil(new Date("2026-11-20T15:42:00-03:00")).toISOString(), "2026-11-23T18:42:00.000Z");
      conferir("LI: pago terca vence quarta na mesma hora", prazoDeUmDiaUtil(new Date("2026-11-17T10:00:00-03:00")).toISOString(), "2026-11-18T13:00:00.000Z");
      conferir(
        "LI: o prazo do pedido usa o dia util",
        prazoDeDespachoLI({ historico: [{ em: "2026-11-21T12:00:00.000Z", statusDaOrigem: "pedido_pago" }], tipoDeEnvio: "pac" }).despacharAte,
        "2026-11-23T12:00:00.000Z",
      );
      conferir("Bling: data prevista num sabado vale ate segunda 23:59", prazoDeDespachoBling({ dataPrevista: "2026-11-21" }).despacharAte, "2026-11-24T02:59:00.000Z");
      conferir("ML: buffering no feriado vai para o dia util seguinte", prazoDeDespachoML({ shipment: { shipping_option: { buffering: { date: "2026-11-20T00:00:00.000Z" } } } }).despacharAte, "2026-11-23T19:30:00.000Z");
      conferir("ML: o sla do ML fica como veio, mesmo num sabado", prazoDeDespachoML({ sla: { expected_date: "2026-11-21T12:00:00-03:00" } }).despacharAte, "2026-11-21T15:00:00.000Z");
    }
    {
      // Status unico de Vendas (08/11/2026): a regra da linha e a do filtro dao a MESMA situacao em toda combinacao.
      const STATUS_TODOS = ["AGUARDANDO_PAGAMENTO", "PAGO", "AGUARDANDO_PECAS", "EM_SEPARACAO", "ENVIADO", "ENTREGUE", "FINALIZADO", "CANCELADO", "DEVOLVIDO"];
      const ENVIOS_TODOS = ["SEM_ENVIO", "A_POSTAR", "POSTADO", "EM_TRANSITO", "ENTREGUE", "NAO_ENTREGUE", "DEVOLVIDO", "CANCELADO"];
      // Avalia um `where` do Prisma (so o que condicaoDaSituacao usa) contra uma linha.
      const casa = (where, linha) =>
        Object.entries(where).every(([campo, valor]) => {
          if (campo === "OR") return valor.some((w) => casa(w, linha));
          if (campo === "AND") return valor.every((w) => casa(w, linha));
          if (campo === "NOT") return !casa(valor, linha);
          // O ONDE_SO_SERVICO (04/12/2026): o filtro dos itens vale pelo soServico da linha.
          if (campo === "itens") return linha.soServico === true;
          if (typeof valor === "string" || typeof valor === "boolean") return linha[campo] === valor;
          if (valor.in) return valor.in.includes(linha[campo]);
          if (valor.notIn) return !valor.notIn.includes(linha[campo]);
          if (valor.not) return linha[campo] !== valor.not;
          throw new Error(`condicao desconhecida: ${campo}`);
        });
      const erradas = [];
      for (const status of STATUS_TODOS) {
        for (const statusDoEnvio of ENVIOS_TODOS) {
          // Com e sem mediacao aberta no ML (20/11/2026): a situacao "Em mediação" entra na mesma conferencia.
          for (const emMediacao of [false, true]) {
            // E o pedido so de servico (04/12/2026), com Em aberto / Concluido.
            for (const soServico of [false, true]) {
              const linha = { status, statusDoEnvio, emMediacao, soServico };
              const casadas = SITUACOES.filter((s) => casa(condicaoDaSituacao(s), linha));
              if (casadas.length !== 1 || casadas[0] !== situacaoDoPedido(linha)) erradas.push(`${status}/${statusDoEnvio}/${emMediacao}/${soServico}: linha ${situacaoDoPedido(linha)}, filtro ${casadas.join("+") || "nenhum"}`);
            }
          }
        }
      }
      conferir("situacao: linha e filtro iguais nas 288 combinacoes", erradas, []);
      conferir(
        "situacao: pedido so de servico",
        [
          situacaoDoPedido({ status: "AGUARDANDO_PAGAMENTO", statusDoEnvio: "A_POSTAR", soServico: true }),
          situacaoDoPedido({ status: "PAGO", statusDoEnvio: "A_POSTAR", soServico: true }),
          situacaoDoPedido({ status: "FINALIZADO", statusDoEnvio: "SEM_ENVIO", soServico: true }),
          situacaoDoPedido({ status: "CANCELADO", statusDoEnvio: "A_POSTAR", soServico: true }),
          ehPedidoSoDeServico([{ custoOrigem: "servico" }]),
          ehPedidoSoDeServico([{ custoOrigem: null, produto: { servico: true } }]),
          ehPedidoSoDeServico([{ custoOrigem: "servico" }, { custoOrigem: "fornecedor" }]),
          ehPedidoSoDeServico([]),
        ],
        ["EM_ABERTO", "CONCLUIDO", "CONCLUIDO", "CANCELADO", true, true, false, false],
      );
      conferir(
        "situacao: exemplos",
        [
          situacaoDoPedido({ status: "PAGO", statusDoEnvio: "A_POSTAR" }),
          situacaoDoPedido({ status: "EM_SEPARACAO", statusDoEnvio: "A_POSTAR" }),
          situacaoDoPedido({ status: "PAGO", statusDoEnvio: "SEM_ENVIO" }),
          situacaoDoPedido({ status: "ENVIADO", statusDoEnvio: "EM_TRANSITO" }),
          situacaoDoPedido({ status: "PAGO", statusDoEnvio: "POSTADO" }),
          situacaoDoPedido({ status: "FINALIZADO", statusDoEnvio: "ENTREGUE" }),
          situacaoDoPedido({ status: "ENVIADO", statusDoEnvio: "NAO_ENTREGUE" }),
          situacaoDoPedido({ status: "CANCELADO", statusDoEnvio: "DEVOLVIDO" }),
        ],
        ["A_ENVIAR", "A_ENVIAR", "A_ENVIAR", "EM_TRANSITO", "EM_TRANSITO", "ENTREGUE", "NAO_ENTREGUE", "CANCELADO"],
      );
    }
    conferir("ML: sem devolucao", ml1.devolucao, null);
    conferir("ML: devolucao entregue com frete de retorno", normalizarPedidoML({ order: fx("ml-order"), billing: null, shipments: [], shipment: fx("ml-shipment"), custos: fx("ml-shipment-costs"), retorno: fx("ml-shipment-return"), custosDoRetorno: fx("ml-shipment-return-costs"), invoice: null }).devolucao, { entregueEm: new Date("2026-11-20T14:00:00.000Z"), custoDoRetorno: 22.5 });
    conferir("ML: tag refunded sem retorno = devolucao sem custo", normalizarPedidoML({ order: { ...fx("ml-order"), tags: ["paid", "refunded"] }, billing: null, shipments: [], shipment: null, retorno: null, invoice: null }).devolucao?.custoDoRetorno, 0);
    conferir("ML: nf do emissor", [ml1.nf.numero, ml1.nf.status, ml1.nf.urlXml], ["1234", "authorized", "/users/212386247/invoices/documents/xml/555/authorized"]);
    conferir("ML: datas", [ml1.dataDaVenda.toISOString(), ml1.atualizadoNaOrigemEm.toISOString()], ["2026-11-02T13:15:00.000Z", "2026-11-03T12:00:00.000Z"]);

    const li1 = normalizarPedidoLI({ pedido: fx("li-pedido"), historico: fx("li-historico").objects, etiquetas: fx("li-enviali") });
    conferir("LI: cabecalho", [li1.origem, li1.idExterno, li1.numero, li1.comprador.nome, li1.comprador.telefone], ["LOJA_INTEGRADA", "5001", "5001", "Maria ZZ Ped Souza", "54988990008"]);
    conferir("LI: cliente e endereco", [li1.comprador.documento, li1.enderecoDeEntrega.cep, li1.statusDaOrigem, li1.envio.situacaoDoPedido], ["12345678909", "95090970", "pedido_pago", "pedido_pago"]);
    conferir("LI: etiqueta postada vale postage.price", [li1.envio.custoDoVendedor, li1.envio.fonteDoCusto, li1.envio.rastreio], [18.12, "etiqueta", "AB123456789BR"]);
    conferir("LI: totais, item e pagamento", [li1.totais, li1.itens[0].quantidade, li1.itens[0].precoUnitario, li1.pagamento[0].forma], [{ totalProdutos: 119.8, desconto: 0, freteCobrado: 18.12, total: 137.92 }, 2, 59.9, "Pix"]);
    conferir("LI: transacao e codigo da forma", [li1.pagamento[0].transacaoId, li1.pagamento[0].codigo], ["PIX-000001", "pix"]);
    conferir("LI: historico e data de Sao Paulo", [li1.historico.map((h) => h.statusDaOrigem), li1.dataDaVenda.toISOString()], [["pedido_efetuado", "pedido_pago"], "2026-11-02T17:30:00.123Z"]);
    conferir("etiqueta cancelada e refeita: vale a nova", escolherEtiquetaEnviali([{ postage: { id: 1, status: "cancelled", date_time: "2026-11-02T10:00:00" } }, { postage: { id: 2, status: "created", date_time: "2026-11-02T11:00:00" } }]).postage.id, 2);
    conferir("so canceladas = sem etiqueta", escolherEtiquetaEnviali([{ postage: { id: 1, status: "cancelled", date_time: "2026-11-02T10:00:00" } }]), null);
    conferir("etiqueta created vale estimate.price", normalizarPedidoLI({ pedido: fx("li-pedido"), historico: [], etiquetas: [{ postage: { id: 9, status: "created", date_time: "2026-11-02T11:00:00", price: null, tracking_code: null }, estimate: { price: 6731 } }] }).envio.custoDoVendedor, 67.31);
    conferir("LI: enviali sem etiqueta = estimado", normalizarPedidoLI({ pedido: fx("li-pedido"), historico: [], etiquetas: [] }).envio.fonteDoCusto, "estimado");
    const retirada = normalizarPedidoLI({ pedido: { ...fx("li-pedido"), envios: [{ forma_envio: { nome: "Retirada", tipo: "retirada" }, valor: "0.00" }] }, historico: [], etiquetas: [] }).envio;
    conferir("LI: retirada = frete 0 do pedido", [retirada.custoDoVendedor, retirada.fonteDoCusto], [0, "pedido"]);
    // Prazo de envio da LI (08/11/2026): 24 h depois do pagamento, pelo historico; retirada nao tem.
    conferir("LI: prazo 24 h depois do pagamento", [li1.envio.despacharAte, li1.envio.despachoEstimado], ["2026-11-03T17:35:12.673Z", false]);
    conferir("LI: sem historico, 24 h da venda paga (estimado)", (({ despacharAte, despachoEstimado }) => [despacharAte, despachoEstimado])(normalizarPedidoLI({ pedido: fx("li-pedido"), historico: [], etiquetas: [] }).envio), ["2026-11-03T17:30:00.123Z", true]);
    conferir("LI: retirada sem prazo", retirada.despacharAte, null);
    conferir("LI: nao pago sem prazo", normalizarPedidoLI({ pedido: { ...fx("li-pedido"), situacao: { codigo: "aguardando_pagamento", nome: "Aguardando pagamento" } }, historico: [], etiquetas: [] }).envio.despacharAte, null);

    const bl1 = normalizarPedidoBling({ pedido: fx("bling-pedido")[0], formas: fx("bling-formas").data, situacoes: fx("bling-situacoes").situacoes["98310"], nfe: fx("bling-nfe").data });
    conferir("Bling: pedido digitado", [bl1.canal, bl1.numero, bl1.pagamento[0].forma, bl1.statusDaOrigem, bl1.nf.chave.length], ["BLING", "7001", "Pix", "Em andamento", 44]);
    conferir("Bling: ids, comprador e endereco", [bl1.idExterno, bl1.blingPedidoId, bl1.blingNumero, bl1.comprador.documento, bl1.enderecoDeEntrega.cep, bl1.enderecoDeEntrega.cidade], ["7001", "7001", "7001", "11222333000181", "95010005", "Caxias do Sul"]);
    conferir("Bling: totais, item e envio", [bl1.totais, bl1.itens[0].total, bl1.envio.rastreio, bl1.envio.fonteDoCusto, bl1.envio.custoDoVendedor], [{ totalProdutos: 119.8, desconto: 0, freteCobrado: 18.12, total: 137.92 }, 119.8, "QB123456789BR", "estimado", null]);
    conferir("Bling: nf", [bl1.nf.origem, bl1.nf.numero, bl1.nf.status, bl1.nf.urlPdf, bl1.nf.urlXml], ["BLING", "1234", "autorizada", "https://www.bling.com.br/relatorios/nfe.pdf?id=9001", null]);
    conferir("Bling: sem nf", normalizarPedidoBling({ pedido: fx("bling-pedido")[1], formas: [], situacoes: [], nfe: null }).nf, null);
    // A hora da venda do Bling (30/11/2026): o Bling so tem a data; a hora e a da proposta ou a da 1a leitura no mesmo dia.
    {
      const { horaDaVendaDoBling, horaDaVendaConhecida, ehMeiaNoite } = await import("../src/lib/pedidos/horaDaVenda.js");
      const lida = new Date("2026-11-30T03:00:00Z"); // 30/11 00:00 em Sao Paulo
      const iso = (d) => new Date(d).toISOString();
      conferir("hora: a da proposta no mesmo dia", iso(horaDaVendaDoBling({ lida, geradoPelaPropostaEm: "2026-11-30T23:41:00Z", agora: new Date("2026-12-01T00:00:00Z") })), "2026-11-30T23:41:00.000Z");
      conferir("hora: 1a leitura no mesmo dia", iso(horaDaVendaDoBling({ lida, agora: new Date("2026-11-30T15:05:00Z") })), "2026-11-30T15:05:00.000Z");
      conferir("hora: a guardada fica na releitura", iso(horaDaVendaDoBling({ lida, guardada: new Date("2026-11-30T15:05:00Z"), agora: new Date("2026-11-30T18:00:00Z") })), "2026-11-30T15:05:00.000Z");
      conferir("hora: lido em outro dia fica a meia-noite", iso(horaDaVendaDoBling({ lida, agora: new Date("2026-12-02T12:00:00Z") })), iso(lida));
      conferir("hora: data mudada no Bling volta a meia-noite", iso(horaDaVendaDoBling({ lida: new Date("2026-12-01T03:00:00Z"), guardada: new Date("2026-11-30T15:05:00Z"), agora: new Date("2026-12-02T12:00:00Z") })), "2026-12-01T03:00:00.000Z");
      conferir("hora: proposta de outro dia não vale", iso(horaDaVendaDoBling({ lida, geradoPelaPropostaEm: "2026-11-29T15:00:00Z", agora: new Date("2026-12-02T12:00:00Z") })), iso(lida));
      conferir("hora conhecida: Bling à meia-noite não, ML sim", [ehMeiaNoite(lida), horaDaVendaConhecida({ origem: "BLING", dataDaVenda: lida }), horaDaVendaConhecida({ origem: "MERCADO_LIVRE", dataDaVenda: lida }), horaDaVendaConhecida({ origem: "BLING", dataDaVenda: "2026-11-30T23:41:00Z" })], [true, false, true, true]);
    }
    // O `valor` do item no GET ja vem com o desconto (pedido 18363, 26/11/2026: 100 com 30% voltou valor 70): o total e 70, nao 49.
    const comDesconto = normalizarPedidoBling({ pedido: { ...fx("bling-pedido")[1], itens: [{ codigo: "999906", descricao: "Servico", quantidade: 1, valor: 70, desconto: 30 }], totalProdutos: 70 }, formas: [], situacoes: [], nfe: null }).itens[0];
    conferir("Bling: desconto do item nao e tirado duas vezes", [comDesconto.precoUnitario, comDesconto.desconto, comDesconto.total], [100, 30, 70]);
    const vinteOito = normalizarPedidoBling({ pedido: { ...fx("bling-pedido")[1], itens: [{ codigo: "X", descricao: "X", quantidade: 28, valor: 45, desconto: 6.25 }] }, formas: [], situacoes: [], nfe: null }).itens[0];
    conferir("Bling: 28 x R$45 com 6,25% (pedido 18311) = 1260", [vinteOito.precoUnitario, vinteOito.total, vinteOito.desconto], [48, 1260, 84]);
    // O lucro na loja sai do preco PAGO (45), nao do cheio (48): 28 x (45 x 0,94 - 17,58) = 692,16, o lucro real do 18311.
    const estimado = parcelasDaEstimativa({ origem: "BLING", itens: [{ ...vinteOito, custoUnitarioCongelado: 17.58 }], totais: { totalProdutos: 1260 } });
    conferir("Bling: lucro estimado pelo preco pago, nao pelo cheio", estimado.lucro, 692.16);
    // Pedido gerado por proposta CIF (02/12/2026, o 18409): o frete cobrado do cliente e o frete estimado, no lugar do padrao.
    const daProposta = parcelasDaEstimativa({ origem: "BLING", itens: [{ ...vinteOito, custoUnitarioCongelado: 17.58 }], totais: { totalProdutos: 1260 }, taxas: { padrao: { frete: 5 } }, freteDaProposta: 35.33 });
    conferir("Bling: frete estimado = o cobrado pela proposta CIF", [daProposta.frete, daProposta.lucro, daProposta.freteDaProposta], [35.33, 656.83, true]);
    conferir("Bling: sem proposta segue o frete padrao das Taxas", parcelasDaEstimativa({ origem: "BLING", itens: [{ ...vinteOito, custoUnitarioCongelado: 17.58 }], totais: { totalProdutos: 1260 }, taxas: { padrao: { frete: 5 } } }).frete, 5);
    conferir(
      "Bling: estimativa antiga sem o frete da proposta e refeita uma vez",
      [estimativaValida({ origem: "lucroNaLoja" }, [], { freteDaProposta: 35.33 }), estimativaValida({ origem: "lucroNaLoja", freteDaProposta: true }, [], { freteDaProposta: 35.33 }), estimativaValida({ origem: "lucroNaLoja" }, [])],
      [false, true, true],
    );
    {
      // O desconto geral da venda sai do lucro e do imposto (26/12/2026, a Venda 386): 100 - 10 - 5,40 de imposto - 40 = 44,60.
      const itens = [{ quantidade: 1, precoUnitario: 100, total: 100, custoUnitarioCongelado: 40 }];
      const base = { itens, totais: { totalProdutos: 100, desconto: 10, total: 90 } };
      const real = (origem, mais = {}) => parcelasDoReal({ origem, ...base, envio: {}, pagamento: [], custoDoFreteManual: 0, estimativa: {}, ...mais });
      const estimada = (origem, mais = {}) => parcelasDaEstimativa({ origem, ...base, ...mais });
      conferir("desconto geral: real do Bling e da LI", ["BLING", "LOJA_INTEGRADA"].map((o) => { const r = real(o); return [r.receita, r.desconto, r.imposto, r.lucro]; }), [[100, 10, 5.4, 44.6], [100, 10, 5.4, 44.6]]);
      conferir("desconto geral: a estimativa da o mesmo", [estimada("BLING").lucro, estimada("BLING").imposto, estimada("LOJA_INTEGRADA").lucro], [44.6, 5.4, 44.6]);
      conferir("desconto geral sem NF: sem imposto", [real("BLING", { semNf: true }).lucro, estimada("BLING", { semNf: true }).lucro], [50, 50]);
      conferir("desconto geral: no ML nao entra", [real("MERCADO_LIVRE").desconto, descontoDaVenda("MERCADO_LIVRE", { desconto: 10 })], [0, 0]);
      const comServico = [{ quantidade: 1, precoUnitario: 50, total: 50, custoUnitarioCongelado: 0, custoOrigem: "servico" }, { quantidade: 1, precoUnitario: 50, total: 50, custoUnitarioCongelado: 20 }];
      conferir("desconto geral dividido com o servico, que nao paga imposto", [real("BLING", { itens: comServico }).imposto, real("BLING", { itens: comServico }).lucro, estimada("BLING", { itens: comServico }).lucro], [2.7, 67.3, 67.3]);
      conferir("estimativa sem o desconto de agora e refeita", [estimativaValida({ origem: "lucroNaLoja" }, [], { desconto: 10 }), estimativaValida({ origem: "lucroNaLoja", desconto: 10 }, [], { desconto: 10 }), estimativaValida({ origem: "lucroNaLoja" }, [])], [false, true, true]);
      conferir("base da margem: com o desconto, menos no ML", [receitaComDesconto({ origem: "BLING", totalProdutos: 100, desconto: 10, total: 90 }), receitaComDesconto({ origem: "MERCADO_LIVRE", totalProdutos: 100, desconto: 10 }), receitaComDesconto({ origem: "BLING", totalProdutos: null, desconto: 10, total: 90 })], [90, 100, 90]);
    }
    const cem = normalizarPedidoBling({ pedido: { ...fx("bling-pedido")[1], itens: [{ codigo: "X", descricao: "X", quantidade: 1, valor: 0, desconto: 100 }] }, formas: [], situacoes: [], nfe: null }).itens[0];
    conferir("Bling: desconto de 100% fica no valor", [cem.precoUnitario, cem.desconto, cem.total], [0, 0, 0]);
    // Prazo de envio do Bling (08/11/2026): a data prevista do pedido, ate o fim do dia; sem data, sem prazo.
    conferir("Bling: prazo = data prevista as 23:59", bl1.envio.despacharAte, "2026-11-07T02:59:00.000Z");
    conferir("Bling: sem data prevista, sem prazo", [normalizarPedidoBling({ pedido: { ...fx("bling-pedido")[0], dataPrevista: "" } }).envio.despacharAte, normalizarPedidoBling({ pedido: { ...fx("bling-pedido")[0], dataPrevista: "0000-00-00" } }).envio.despacharAte], [null, null]);
    conferir("Bling: data de Sao Paulo", bl1.dataDaVenda.toISOString(), "2026-11-02T03:00:00.000Z");
    conferir("Bling: loja", [classificarLojaDoBling(undefined), classificarLojaDoBling(0), classificarLojaDoBling(206326819), classificarLojaDoBling("203593931"), classificarLojaDoBling(203478870), classificarLojaDoBling(999)], ["bling", "bling", "espelhoML", "espelhoML", "espelhoLI", "outra"]);
    // MercadoShops: a loja do Bling que recebe parte das vendas do ML (medido na VPS em 04/11/2026: numeroLoja = pack do ML).
    conferir("Bling: MercadoShops e copia do ML", classificarLojaDoBling(203901506), "espelhoML");
  }

  console.log("\nStatus");
  {
    const s = (e) => statusDoPedido({ agora: new Date("2026-12-10T00:00:00Z"), ...e }).status;
    conferir("ML aguardando", s({ origem: "MERCADO_LIVRE", statusDaOrigem: "payment_required", tags: [], envio: {} }), "AGUARDANDO_PAGAMENTO");
    conferir("ML pago sem envio", s({ origem: "MERCADO_LIVRE", statusDaOrigem: "paid", tags: [], envio: { statusDaOrigem: "handling" } }), "PAGO");
    conferir("ML enviado", s({ origem: "MERCADO_LIVRE", statusDaOrigem: "paid", tags: [], envio: { statusDaOrigem: "shipped" } }), "ENVIADO");
    conferir("ML entregue recente", s({ origem: "MERCADO_LIVRE", statusDaOrigem: "paid", tags: [], envio: { statusDaOrigem: "delivered", historico: { entregueEm: "2026-12-01T00:00:00Z" } } }), "ENTREGUE");
    conferir("ML finalizado apos 30 dias", s({ origem: "MERCADO_LIVRE", statusDaOrigem: "paid", tags: [], envio: { statusDaOrigem: "delivered", historico: { entregueEm: "2026-11-01T00:00:00Z" } } }), "FINALIZADO");
    conferir("ML devolvido", s({ origem: "MERCADO_LIVRE", statusDaOrigem: "paid", tags: [], envio: { statusDaOrigem: "delivered" }, devolucao: { entregueEm: new Date(), custoDoRetorno: 0 } }), "DEVOLVIDO");
    conferir("ML cancelado vence separacao", s({ origem: "MERCADO_LIVRE", statusDaOrigem: "cancelled", tags: [], envio: {}, emSeparacao: true }), "CANCELADO");
    conferir("em separacao manual sobre pago", s({ origem: "LOJA_INTEGRADA", statusDaOrigem: "pedido_pago", envio: {}, emSeparacao: true }), "EM_SEPARACAO");
    conferir("LI codigos", ["pedido_efetuado", "pedido_pago", "pedido_enviado", "pedido_entregue", "pedido_cancelado"].map((c) => s({ origem: "LOJA_INTEGRADA", statusDaOrigem: c, envio: {} })), ["AGUARDANDO_PAGAMENTO", "PAGO", "ENVIADO", "ENTREGUE", "CANCELADO"]);
    conferir("desconhecido mantem o anterior", statusDoPedido({ origem: "LOJA_INTEGRADA", statusDaOrigem: "pedido_em_analise", envio: {}, anterior: "PAGO" }), { status: "PAGO", desconhecido: true });
    conferir("Bling nomes", ["Em aberto", "Em andamento", "Cancelado"].map((n) => s({ origem: "BLING", statusDaOrigem: n, envio: {} })), ["AGUARDANDO_PAGAMENTO", "PAGO", "CANCELADO"]);
    conferir("Bling atendido com rastreio", s({ origem: "BLING", statusDaOrigem: "Atendido", envio: { rastreio: "X1" } }), "ENVIADO");
    conferir("envio ML", ["pending", "ready_to_ship", "shipped", "delivered", "not_delivered", "cancelled"].map((st) => statusDoEnvio({ origem: "MERCADO_LIVRE", envio: { statusDaOrigem: st } })), ["A_POSTAR", "A_POSTAR", "EM_TRANSITO", "ENTREGUE", "NAO_ENTREGUE", "CANCELADO"]);
    conferir(
      "envio ML entregue na agencia (substatus) = postado; impresso continua a postar",
      ["in_packing_list", "dropped_off", "picked_up", "in_hub", "printed", "ready_to_print"].map((sub) => statusDoEnvio({ origem: "MERCADO_LIVRE", envio: { statusDaOrigem: "ready_to_ship", substatus: sub } })),
      ["POSTADO", "POSTADO", "POSTADO", "POSTADO", "A_POSTAR", "A_POSTAR"],
    );
    conferir(
      "pedido ML pago com o pacote na agencia = enviado",
      ["in_packing_list", "printed"].map((sub) => s({ origem: "MERCADO_LIVRE", statusDaOrigem: "paid", envio: { statusDaOrigem: "ready_to_ship", substatus: sub } })),
      ["ENVIADO", "EM_SEPARACAO"],
    );
    conferir("envio LI pelo Enviali", ["created", "posted", "transit", "delivering", "delivered", "returned", "cancelled"].map((st) => statusDoEnvio({ origem: "LOJA_INTEGRADA", envio: { tipo: "enviali", statusDaOrigem: st } })), ["A_POSTAR", "POSTADO", "EM_TRANSITO", "EM_TRANSITO", "ENTREGUE", "NAO_ENTREGUE", "CANCELADO"]);
    conferir("envio LI sem Enviali pela situacao", statusDoEnvio({ origem: "LOJA_INTEGRADA", envio: { tipo: "correios", statusDaOrigem: null, situacaoDoPedido: "pedido_enviado" } }), "EM_TRANSITO");
    conferir("sem envio", statusDoEnvio({ origem: "BLING", envio: { tipo: null } }), "SEM_ENVIO");
    conferir("devolvido no envio", statusDoEnvio({ origem: "MERCADO_LIVRE", envio: { statusDaOrigem: "delivered" }, devolucao: { entregueEm: new Date() } }), "DEVOLVIDO");
  }

  console.log("\nCliente automatico");
  {
    // O id do comprador no ML (Pos-venda, 04/12/2026): o normalizado do ML o leva, o da LI nao.
    conferir("ML: o normalizado leva o id do comprador como texto", [normalizarPedidoML({ order: fx("ml-order") }).compradorMlId, normalizarPedidoLI({ pedido: fx("li-pedido"), historico: [], etiquetas: [] }).compradorMlId ?? null], ["987654321", null]);
    conferir("ML: pedido sem buyer.id fica sem id", normalizarPedidoML({ order: { ...fx("ml-order"), buyer: { nickname: "X" } } }).compradorMlId, null);
    const base = { canal: "MERCADO_LIVRE", numero: "ZZ-PED-10", compradorMlId: "9000000001", comprador: { nome: "ZZ Ped Comprador", documento: "12345678909", email: "a@b.c", telefone: "54988990008" }, enderecoDeEntrega: { endereco: "Rua A", numero: "10", bairro: "Centro", cidade: "Caxias do Sul", uf: "RS", cep: "95090970" } };
    const novo = await clienteDoPedido(prisma, base);
    const criado = await prisma.cliente.findUnique({ where: { id: novo.clienteId }, include: { enderecos: true } });
    conferir("cria o cliente formatado", [novo.avisos, criado.documento, criado.tipoPessoa, criado.telefone, criado.enderecos[0].tipo, criado.enderecos[0].cep, criado.observacoes], [[], "123.456.789-09", "FISICA", "54988990008", "GERAL", "95090-970", "Criado pelo pedido MERCADO_LIVRE ZZ-PED-10"]);
    await prisma.cliente.update({ where: { id: novo.clienteId }, data: { nome: "Nome editado pelo dono", email: null } });
    const deNovo = await clienteDoPedido(prisma, { ...base, comprador: { ...base.comprador, nome: "Outro nome", documento: "123.456.789-09" } });
    const relido = await prisma.cliente.findUnique({ where: { id: novo.clienteId } });
    conferir("casa pelo documento com mascara e nao sobrescreve o nome, preenche o email vazio", [deNovo.clienteId === novo.clienteId, relido.nome, relido.email], [true, "Nome editado pelo dono", "a@b.c"]);
    // O id do ML entra no cliente novo e so preenche o vazio: o que ja existe nunca e sobrescrito.
    conferir("cliente novo grava o id do comprador do ML", criado.mlCompradorId, "9000000001");
    await clienteDoPedido(prisma, { ...base, compradorMlId: "9000000002" });
    conferir("cliente com id nao e sobrescrito", (await prisma.cliente.findUnique({ where: { id: novo.clienteId } })).mlCompradorId, "9000000001");
    const semId = await clienteDoPedido(prisma, { ...base, compradorMlId: null, comprador: { ...base.comprador, documento: "00000000000" } });
    conferir("pedido sem id (LI/Bling) cria o cliente sem id", (await prisma.cliente.findUnique({ where: { id: semId.clienteId } })).mlCompradorId, null);
    await clienteDoPedido(prisma, { ...base, compradorMlId: "9000000005", comprador: { ...base.comprador, documento: "00000000000" } });
    conferir("cliente existente sem id ganha o do ML", (await prisma.cliente.findUnique({ where: { id: semId.clienteId } })).mlCompradorId, "9000000005");
    await clienteDoPedido(prisma, { ...base, compradorMlId: null });
    conferir("pedido sem id nao apaga o do cliente", (await prisma.cliente.findUnique({ where: { id: novo.clienteId } })).mlCompradorId, "9000000001");
    const colide = await clienteDoPedido(prisma, { ...base, compradorMlId: "9000000005", comprador: { ...base.comprador, documento: "11222333000181" } });
    conferir("id que ja e de outro cliente nao derruba o pedido nem e copiado", (await prisma.cliente.findUnique({ where: { id: colide.clienteId } })).mlCompradorId, null);
    conferir("sem documento", await clienteDoPedido(prisma, { ...base, comprador: { ...base.comprador, documento: null } }), { clienteId: null, avisos: ["clienteSemDocumento"] });
    const invalido = await clienteDoPedido(prisma, { ...base, comprador: { ...base.comprador, documento: "00000000000" } });
    conferir("documento invalido cria com aviso", [invalido.avisos, (await prisma.cliente.findUnique({ where: { id: invalido.clienteId } })).observacoes.includes("documento inválido")], [["documentoInvalido"], true]);
    conferir("CNPJ vira juridica", (await prisma.cliente.findUnique({ where: { id: (await clienteDoPedido(prisma, { ...base, comprador: { ...base.comprador, documento: "11222333000181" } })).clienteId } })).tipoPessoa, "JURIDICA");
  }

  console.log("\nItens");
  {
    const a = await prisma.produto.create({ data: { sku: "ZZ-PED-A", tituloBase: "ZZ Ped A", custo: 10, conferido: true } });
    const b = await prisma.produto.create({ data: { sku: "ZZ-PED-B", tituloBase: "ZZ Ped B", conferido: false, blingId: "ZZPEDB", fornecedorRascunho: { precoCusto: 7.5 } } });
    await prisma.produto.create({ data: { sku: "ZZ-PED-KIT", tituloBase: "ZZ Ped Kit", tipo: "COMPOSICAO", componentes: { create: [{ componenteId: a.id, quantidade: 2 }] } } });
    await prisma.anuncio.create({ data: { produtoId: a.id, canal: "MERCADO_LIVRE", idExterno: "MLBZZPED1", status: "PUBLICADO" } });
    conferir("custo: fornecedor padrao > rascunho > cadastro", [custoCongeladoDoProduto({ custo: 10, fornecedores: [{ padrao: true, precoFornecedor: 8 }] }), custoCongeladoDoProduto({ custo: 10, fornecedorRascunho: { precoCusto: 7.5 }, fornecedores: [] }), custoCongeladoDoProduto({ custo: 10, fornecedores: [] }), custoCongeladoDoProduto({ custo: null, fornecedores: [] })], [{ custo: 8, origem: "fornecedorPadrao" }, { custo: 7.5, origem: "rascunhoBling" }, { custo: 10, origem: "cadastro" }, { custo: null, origem: null }]);
    conferir("custo do servico: sem custo = 0, com custo = o dele", [custoCongeladoDoProduto({ servico: true, custo: null }), custoCongeladoDoProduto({ servico: true, custo: 15 })], [{ custo: 0, origem: "servico" }, { custo: 15, origem: "servico" }]);
    {
      // Servico sem NF (25/11/2026): a linha de R$70 (R$100 com 30%) nao paga imposto; o produto de R$50 paga os 6%.
      const itens = [
        { quantidade: 1, precoUnitario: 100, desconto: 30, total: 70, custoUnitarioCongelado: 0, custoOrigem: "servico" },
        { quantidade: 1, precoUnitario: 50, total: 50, custoUnitarioCongelado: 20 },
      ];
      const real = parcelasDoReal({ origem: "BLING", itens, totais: { totalProdutos: 120, total: 120 }, envio: {}, pagamento: [], custoDoFreteManual: 0, estimativa: {} });
      conferir("servico sem NF: imposto so do produto e lucro = 70 + (50 - 3 - 20)", [real.imposto, real.lucro], [3, 97]);
      conferir("servico sem NF: a estimativa da o mesmo lucro", parcelasDaEstimativa({ origem: "BLING", itens, totais: { totalProdutos: 120 } }).lucro, 97);
    }
    conferir("custo do kit soma as pecas", custoCongeladoDoProduto({ tipo: "COMPOSICAO", custo: null, fornecedores: [], componentes: [{ quantidade: 2, componente: { custo: 10, fornecedores: [] } }] }), { custo: 20, origem: "kit" });
    const ml = await casarItens(prisma, { origem: "MERCADO_LIVRE", itens: [{ ordem: 0, idNaOrigem: "MLBZZPED1", codigoNaOrigem: null, titulo: "A", quantidade: 2, precoUnitario: 30, desconto: 0, total: 60, comissao: 7.8 }] });
    conferir("ML casa pelo MLB", [ml.itens[0].produtoId === a.id, ml.itens[0].custoUnitarioCongelado, ml.itens[0].conferido, ml.avisos], [true, 10, true, []]);
    const li = await casarItens(prisma, { origem: "LOJA_INTEGRADA", itens: [{ ordem: 0, idNaOrigem: "999", codigoNaOrigem: "zz-ped-b", titulo: "B", quantidade: 1, precoUnitario: 5, desconto: 0, total: 5, comissao: null }] });
    conferir("LI cai no sku sem caixa; nao conferido e custo do rascunho", [li.itens[0].produtoId === b.id, li.itens[0].custoUnitarioCongelado, li.itens[0].custoOrigem, li.avisos], [true, 7.5, "rascunhoBling", ["produtoNaoConferido"]]);
    const fora = await casarItens(prisma, { origem: "BLING", itens: [{ ordem: 0, idNaOrigem: "0", codigoNaOrigem: "NAO-EXISTE", titulo: "X", quantidade: 1, precoUnitario: 5, desconto: 0, total: 5, comissao: null }] });
    conferir("fora do Rise", [fora.itens[0].produtoId, fora.avisos], [null, ["produtoForaDoRise"]]);
    conferir("Bling nao avisa nao conferido", (await casarItens(prisma, { origem: "BLING", itens: [{ ordem: 0, idNaOrigem: b.blingId, codigoNaOrigem: "ZZ-PED-B", titulo: "B", quantidade: 1, precoUnitario: 5, desconto: 0, total: 5, comissao: null }] })).avisos, []);
    // Codigo "BASE_N" sem anuncio nem produto proprio e o kit de N do produto BASE (09/11/2026, o 910207_20 do ML).
    await prisma.produto.create({ data: { sku: "ZZ-PED-KB", tituloBase: "ZZ Ped KB", custo: 2, conferido: true } });
    const kb = await casarItens(prisma, { origem: "MERCADO_LIVRE", itens: [{ ordem: 0, idNaOrigem: "MLBZZNAOEXISTE", codigoNaOrigem: "ZZ-PED-KB_20", titulo: "20x KB", quantidade: 1, precoUnitario: 23.9, desconto: 0, total: 23.9, comissao: null }] });
    conferir("codigo BASE_N: produto base, 20 unidades e o custo da unidade", [kb.itens[0].produtoId !== null, kb.itens[0].quantidade, kb.itens[0].quantidadeDoKit, kb.itens[0].custoUnitarioCongelado, kb.avisos], [true, 20, 20, 2, []]);
    conferir("codigo BASE_N sem o produto base continua fora do Rise", (await casarItens(prisma, { origem: "MERCADO_LIVRE", itens: [{ ordem: 0, idNaOrigem: "MLBZZ2", codigoNaOrigem: "ZZ-PED-NAO_20", titulo: "x", quantidade: 1, precoUnitario: 1, desconto: 0, total: 1, comissao: null }] })).avisos, ["produtoForaDoRise"]);
    conferir("_1 e sufixo de letra nao viram kit", (await casarItens(prisma, { origem: "MERCADO_LIVRE", itens: [{ ordem: 0, idNaOrigem: "MLBZZ3", codigoNaOrigem: "ZZ-PED-KB_1", titulo: "x", quantidade: 1, precoUnitario: 1, desconto: 0, total: 1, comissao: null }] })).itens[0].produtoId, null);
  }

  console.log("\nLucro");
  {
    const itemML = { quantidade: 2, precoUnitario: 100, total: 200, comissao: 26, custoUnitarioCongelado: 40 };
    const est = parcelasDaEstimativa({ origem: "MERCADO_LIVRE", itens: [itemML], totais: { total: 200 }, custosML: { percentual: 0.13, tarifaFixa: 0, frete: 19.05 } });
    conferir("estimativa ML = editor x quantidade", [est.comissao, est.frete, est.imposto, est.custo, est.lucro, est.origem], [26, 38.1, 12, 80, 43.9, "editorML"]);
    const real = parcelasDoReal({ origem: "MERCADO_LIVRE", itens: [itemML], totais: { total: 200 }, envio: { custoDoVendedor: 18.12, fonteDoCusto: "envio" }, estimativa: est });
    conferir("real ML pelo pedido e pelo envio", [real.comissao, real.frete, real.lucro, real.fontes.frete], [26, 18.12, 63.88, "envio"]);
    conferir("divergente acima da tolerancia", [lucroDivergente(43.9, 63.88), lucroDivergente(43.9, 44.8), lucroDivergente(10, 11.2), lucroDivergente(null, 5)], [true, false, true, false]);
    conferir("LI sem taxa cadastrada = comissao estimada", parcelasDoReal({ origem: "LOJA_INTEGRADA", itens: [{ quantidade: 1, precoUnitario: 50, total: 50, custoUnitarioCongelado: 20 }], totais: { total: 60 }, envio: { custoDoVendedor: null, fonteDoCusto: "estimado" }, pagamento: [{ tipo: "pix" }], taxas: null, estimativa: { comissao: 0, frete: 0 } }).fontes, { comissao: "estimado", frete: "estimado" });
    conferir("LI com taxa e etiqueta", parcelasDoReal({ origem: "LOJA_INTEGRADA", itens: [{ quantidade: 1, precoUnitario: 50, total: 50, custoUnitarioCongelado: 20 }], totais: { total: 60 }, envio: { custoDoVendedor: 18.12, fonteDoCusto: "etiqueta" }, pagamento: [{ tipo: "pix" }], taxas: { pagamento: [{ tipo: "pix", percentual: 0.0099, fixa: 0 }] }, estimativa: {} }).comissao, 0.59);
    // A taxa que o Pagali ou o Mercado Pago cobrou de verdade vence a cadastrada e deixa o lucro fechar (25/12/2026).
    const daTaxa = (mais) => { const r = parcelasDoReal({ origem: "LOJA_INTEGRADA", itens: [{ quantidade: 1, precoUnitario: 50, total: 50, custoUnitarioCongelado: 20 }], totais: { total: 60 }, envio: { custoDoVendedor: 18.12, fonteDoCusto: "etiqueta" }, pagamento: [{ tipo: "instantPayment" }], taxas: { pagamento: [{ tipo: "pix", percentual: 0.0099, fixa: 0 }] }, estimativa: {}, ...mais }); return [r.comissao, r.fontes.comissao]; };
    conferir("LI: instantPayment usa a taxa do Pix, e a cobrada vence", [daTaxa({}), daTaxa({ taxaCobrada: 0.45 }), daTaxa({ taxaCobrada: 0 }), daTaxa({ taxaCobrada: null })], [[0.59, "config"], [0.45, "cobrada"], [0, "cobrada"], [0.59, "config"]]);
    conferir("Bling frete manual", parcelasDoReal({ origem: "BLING", itens: [], totais: { total: 100 }, envio: {}, pagamento: [], custoDoFreteManual: 25, estimativa: {} }).fontes.frete, "manual");
    conferir("devolvido", devolvido(22.5), { receita: 0, comissao: 0, tarifaFixa: 0, frete: 22.5, imposto: 0, custo: 0, lucro: -22.5, fontes: { frete: "envio" } });
    conferir("fechado so entregue sem estimado", [lucroFechado({ status: "ENTREGUE", real: { fontes: { frete: "envio" } } }), lucroFechado({ status: "ENTREGUE", real: { fontes: { frete: "estimado" } } }), lucroFechado({ status: "ENVIADO", real: { fontes: {} } })], [true, false, false]);
  }

  console.log("\nPecas");
  {
    const p1 = await prisma.produto.create({ data: { sku: "ZZ-PED-P1", tituloBase: "ZZ Ped P1", estoque: 3 } });
    const p2 = await prisma.produto.create({ data: { sku: "ZZ-PED-P2", tituloBase: "ZZ Ped P2", estoque: 0 } });
    const p3 = await prisma.produto.create({ data: { sku: "ZZ-PED-P3", tituloBase: "ZZ Ped P3", estoque: 0 } });
    const k = await prisma.produto.create({ data: { sku: "ZZ-PED-K", tituloBase: "ZZ Ped Kit", tipo: "COMPOSICAO", componentes: { create: [{ componenteId: p1.id, quantidade: 2 }] } } });
    const pp = await prisma.produto.create({ data: { sku: "ZZ-PED-PP", tituloBase: "ZZ Ped PP", pecasProprias: true, pecasDoProduto: { create: [{ componenteId: p2.id, quantidade: 1.5 }] } } });
    // Servico (25/11/2026): estoque 0 e mesmo assim nunca falta.
    const sv = await prisma.produto.create({ data: { sku: "ZZ-PED-SV", tituloBase: "ZZ Ped Servico", estoque: 0, servico: true } });
    const fornecedor = await prisma.fornecedor.create({ data: { nome: "ZZ Ped Fornecedor" } });
    const numeroDaCompra = ((await prisma.pedidoDeCompra.aggregate({ _max: { numero: true } }))._max.numero ?? 0) + 1;
    await prisma.pedidoDeCompra.create({ data: { numero: numeroDaCompra, status: "ENVIADO", fornecedorId: fornecedor.id, enviadoEm: new Date("2026-11-05T12:00:00-03:00"), itens: { create: [{ produtoId: p2.id, quantidade: 10, prazoDias: 7 }] } } });
    const numeroDaOrdem = ((await prisma.ordemDeProducao.aggregate({ _max: { numero: true } }))._max.numero ?? 0) + 1;
    const op = await prisma.ordemDeProducao.create({ data: { numero: numeroDaOrdem, produtoId: p3.id, situacao: "ABERTA", quantidadePlanejada: 1 } });
    const mapa = new Map((await prisma.produto.findMany({ where: { sku: { startsWith: "ZZ-PED-" } }, include: { componentes: true, pecasDoProduto: true } })).map((p) => [p.id, p]));
    conferir("necessidade: simples, kit e pecas proprias", [...necessidadeDoPedido([{ produtoId: k.id, quantidade: 1 }, { produtoId: pp.id, quantidade: 1 }], mapa).entries()], [[p1.id, 2], [p2.id, 2]]);
    conferir("necessidade: servico nao conta", [...necessidadeDoPedido([{ produtoId: sv.id, quantidade: 1 }, { produtoId: p1.id, quantidade: 1 }], mapa).entries()], [[p1.id, 1]]);
    const novoPedido = (numero, hora, itens) =>
      prisma.pedidoDeVenda.create({
        data: { origem: "BLING", canal: "BLING", idExterno: numero, numero, dataDaVenda: new Date(`2026-11-04T${hora}:00-03:00`), atualizadoNaOrigemEm: new Date(), statusDaOrigem: "Em andamento", status: "PAGO", enderecoDeEntrega: {}, pagamento: [], envio: {}, historico: [], totalProdutos: 10, desconto: 0, freteCobrado: 0, total: 10, itens: { create: itens.map((item, ordem) => ({ ordem, produtoId: item.produtoId, titulo: "x", quantidade: item.quantidade, precoUnitario: 1, desconto: 0, total: item.quantidade })) } },
        include: { itens: true },
      });
    const pedidoAntigo = await novoPedido("ZZ-PED-20", "10:00", [{ produtoId: p1.id, quantidade: 2 }]);
    const pedidoNovo = await novoPedido("ZZ-PED-21", "11:00", [{ produtoId: p1.id, quantidade: 2 }, { produtoId: p2.id, quantidade: 1 }]);
    const pedidoComP3 = await novoPedido("ZZ-PED-22", "12:00", [{ produtoId: p3.id, quantidade: 1 }]);
    {
      const { resumoDosCanais } = await import("../src/lib/pedidos/banco.js");
      const dia = { desde: new Date("2026-11-04T00:00:00-03:00"), ate: new Date("2026-11-04T23:59:59.999-03:00") };
      const antes = (await resumoDosCanais(dia)).servicos;
      const pedidoServico = await novoPedido("ZZ-PED-23", "13:00", [{ produtoId: sv.id, quantidade: 1 }, { produtoId: p1.id, quantidade: 1 }]);
      conferir("pedido com servico de estoque 0: nao falta", (await calcularPecas(prisma, pedidoServico)).pecas.map((p) => p.sku), ["ZZ-PED-P1"]);
      const depois = (await resumoDosCanais(dia)).servicos;
      // novoPedido grava o total da linha = quantidade (1): so a linha do servico entra.
      conferir("metricas: servicos soma so a linha do servico", [depois.pedidos - antes.pedidos, Math.round((depois.faturamento - antes.faturamento) * 100) / 100], [1, 1]);
      const comLucro = await resumoDosCanais(dia, { comLucro: true });
      // O servico sem custo: lucro = o valor da linha (1).
      conferir("metricas: lucro do servico = valor - custo", Math.round((comLucro.servicos.lucro - (antes.lucro ?? 0)) * 100) / 100 >= 1, true);
      // % de lucro = lucro ÷ vendas (23/12/2026): R$100 de venda com R$10 de lucro mostra 10%, nao o markup.
      for (const caixa of [...comLucro.canais, comLucro.geral]) {
        if (caixa.lucro === undefined || caixa.sobreAVenda === null) continue;
        const divisor = caixa === comLucro.geral ? comLucro.geral.faturamento - comLucro.servicos.faturamento : caixa.faturamento;
        conferir(`metricas: % sobre a venda (${caixa.canal ?? "geral"})`, Math.abs(caixa.sobreAVenda - caixa.lucro / divisor) < 0.0001, true);
      }
      await prisma.pedidoDeVenda.delete({ where: { id: pedidoServico.id } });
      // O filtro do banco (08/12/2026, PV310): item sem custo (`custoOrigem` NULL) NAO e servico. O `every` com OR deixava
      // passar o NULL e a venda do ML a enviar aparecia "Concluido".
      const soServico = await novoPedido("ZZ-PED-24", "13:30", [{ produtoId: sv.id, quantidade: 1 }]);
      const servicoPeloItem = await prisma.pedidoDeVenda.create({ data: { origem: "BLING", canal: "BLING", idExterno: "ZZ-PED-25", numero: "ZZ-PED-25", dataDaVenda: new Date("2026-11-04T13:40:00-03:00"), atualizadoNaOrigemEm: new Date(), statusDaOrigem: "Em andamento", status: "PAGO", enderecoDeEntrega: {}, pagamento: [], envio: {}, historico: [], totalProdutos: 1, desconto: 0, freteCobrado: 0, total: 1, itens: { create: [{ ordem: 0, produtoId: null, titulo: "x", quantidade: 1, precoUnitario: 1, desconto: 0, total: 1, custoOrigem: "servico" }] } } });
      const foraDoRise = await novoPedido("ZZ-PED-26", "13:50", [{ produtoId: null, quantidade: 1 }]);
      const ids = [pedidoAntigo.id, pedidoNovo.id, soServico.id, servicoPeloItem.id, foraDoRise.id];
      const casados = new Set((await prisma.pedidoDeVenda.findMany({ where: { id: { in: ids }, ...ONDE_SO_SERVICO }, select: { id: true } })).map((p) => p.id));
      conferir("filtro so de servico: sem custo nao, servico pelo produto e pelo item sim", ids.map((id) => casados.has(id)), [false, false, true, true, false]);
      const naoServico = new Set((await prisma.pedidoDeVenda.findMany({ where: { id: { in: ids }, NOT: ONDE_SO_SERVICO }, select: { id: true } })).map((p) => p.id));
      conferir("filtro so de servico: o NOT e o complemento exato", ids.map((id) => naoServico.has(id)), [true, true, false, false, true]);
      await prisma.pedidoDeVenda.deleteMany({ where: { id: { in: [soServico.id, servicoPeloItem.id, foraDoRise.id] } } });
    }
    const r1 = await calcularPecas(prisma, pedidoAntigo);
    conferir("primeiro pedido tem", [r1.falta, r1.pecas[0].disponivel, r1.pecas[0].falta], [false, 3, 0]);
    const r2 = await calcularPecas(prisma, pedidoNovo);
    conferir("segundo pedido desconta a reserva do primeiro", r2.pecas.map((p) => [p.sku, p.disponivel, p.falta]), [["ZZ-PED-P1", 1, 1], ["ZZ-PED-P2", 0, 1]]);
    conferir("previsao pela compra", r2.pecas[1].previsao, "12/11");
    conferir("previsao pela producao quando nao ha compra", (await calcularPecas(prisma, pedidoComP3)).pecas.find((p) => p.sku === "ZZ-PED-P3").previsao, "em produção, ordem OP-" + String(op.numero).padStart(4, "0"));
    await prisma.pedidoDeVenda.update({ where: { id: pedidoAntigo.id }, data: { status: "CANCELADO" } });
    conferir("pedido cancelado libera a reserva", (await calcularPecas(prisma, pedidoNovo)).pecas[0].falta, 0);

    // A ultima peca (pergunta do dono em 08/11/2026): o Bling baixa o saldo na venda, e o Rise le o saldo depois. A venda
    // da ultima unidade NAO pode ficar "Aguardando pecas" so porque o estoque lido ja e 0.
    conferir("saldo sem corte", [saldoSemCorte({ estoque: 3, blingSaldo: 3 }), saldoSemCorte({ estoque: 0, blingSaldo: -2 }), saldoSemCorte({ estoque: 0, blingSaldo: null }), saldoSemCorte({ estoque: 0, blingSaldo: 4 })], [3, -2, 0, 0]);
    const u1 = await prisma.produto.create({ data: { sku: "ZZ-PED-U1", tituloBase: "ZZ Ped Ultima", estoque: 1 } });
    // O pedido digitado no Bling chega ao Rise minutos depois de criado la (`criadoEm` = quando o Rise o viu).
    const ultima = await novoPedido("ZZ-PED-30", "13:00", [{ produtoId: u1.id, quantidade: 1 }]);
    await prisma.pedidoDeVenda.update({ where: { id: ultima.id }, data: { criadoEm: new Date("2026-11-04T13:05:00-03:00") } });
    ultima.criadoEm = new Date("2026-11-04T13:05:00-03:00");
    conferir("ultima peca, saldo ainda nao relido: tem", (await calcularPecas(prisma, ultima)).falta, false);
    // O saldo relido 1 h depois da venda ja vem sem a unidade: o Bling baixou.
    await prisma.produto.update({ where: { id: u1.id }, data: { estoque: 0, blingSaldo: 0, blingSaldoLidoEm: new Date("2026-11-04T14:00:00-03:00") } });
    conferir("ultima peca, saldo relido ja sem ela: continua tendo", (await calcularPecas(prisma, ultima)).pecas.map((p) => [p.disponivel, p.falta]), [[1, 0]]);
    // Venda do canal (ML) SEM copia no Bling: o saldo nao baixou por ela, e o 0 e de verdade.
    await prisma.pedidoDeVenda.update({ where: { id: ultima.id }, data: { origem: "MERCADO_LIVRE", canal: "MERCADO_LIVRE", blingPedidoId: null } });
    conferir("venda do canal sem copia no Bling: o 0 vale", (await calcularPecas(prisma, { ...ultima, origem: "MERCADO_LIVRE", blingPedidoId: null })).falta, true);
    await prisma.pedidoDeVenda.update({ where: { id: ultima.id }, data: { blingPedidoId: "999001" } });
    conferir("com a copia no Bling: tem de novo", (await calcularPecas(prisma, { ...ultima, origem: "MERCADO_LIVRE", blingPedidoId: "999001" })).falta, false);
    // Saldo lido 12 min depois da venda, ja sem a unidade, com a copia no Bling conhecida: conta como baixado (22/11/2026).
    // Ate ali so valia o saldo lido 15 min depois da venda, e a leitura que caia nesse intervalo dava alarme falso: o
    // pedido 2000019705429742 (ultima unidade vendida as 05:14, saldo 0 lido aos 12 min) avisou "falta 1" no Telegram.
    await prisma.produto.update({ where: { id: u1.id }, data: { estoque: 0, blingSaldo: 0, blingSaldoLidoEm: new Date("2026-11-04T13:12:00-03:00") } });
    conferir("saldo lido 12 min depois da venda, ja sem a ultima unidade: tem", (await calcularPecas(prisma, { ...ultima, origem: "MERCADO_LIVRE", blingPedidoId: "999001" })).pecas.map((p) => [p.disponivel, p.falta]), [[1, 0]]);
    // Saldo lido ANTES da venda: a unidade ainda esta nele, nada a devolver a conta.
    await prisma.produto.update({ where: { id: u1.id }, data: { estoque: 1, blingSaldo: 1, blingSaldoLidoEm: new Date("2026-11-04T12:55:00-03:00") } });
    conferir("saldo lido antes da venda: nao conta como baixado", (await calcularPecas(prisma, { ...ultima, origem: "MERCADO_LIVRE", blingPedidoId: "999001" })).pecas[0].disponivel, 1);
    // Duas vendas da unica unidade: o Bling fica com -1; o pedido mais antigo leva a peca e o mais novo espera.
    await prisma.produto.update({ where: { id: u1.id }, data: { estoque: 0, blingSaldo: -1, blingSaldoLidoEm: new Date("2026-11-04T16:00:00-03:00") } });
    const segunda = await novoPedido("ZZ-PED-31", "14:00", [{ produtoId: u1.id, quantidade: 1 }]);
    await prisma.pedidoDeVenda.update({ where: { id: segunda.id }, data: { criadoEm: new Date("2026-11-04T14:05:00-03:00") } });
    segunda.criadoEm = new Date("2026-11-04T14:05:00-03:00");
    conferir("duas vendas da ultima: a mais antiga tem", (await calcularPecas(prisma, { ...ultima, origem: "MERCADO_LIVRE", blingPedidoId: "999001" })).falta, false);
    conferir("duas vendas da ultima: a mais nova espera", (await calcularPecas(prisma, segunda)).pecas.map((p) => [p.disponivel, p.falta]), [[0, 1]]);
    // A releitura do estoque refaz o status dos abertos: a mais nova vira Aguardando pecas sozinha.
    await recalcularPecasDosPedidosAbertos();
    conferir(
      "recalculo depois do estoque: status das duas",
      (await prisma.pedidoDeVenda.findMany({ where: { id: { in: [ultima.id, segunda.id] } }, orderBy: { dataDaVenda: "asc" }, select: { status: true } })).map((p) => p.status),
      ["PAGO", "AGUARDANDO_PECAS"],
    );
    // Sem mudanca, nada e regravado (09/11/2026: o JSONB reordenava as chaves das pecas e os pedidos pagos eram regravados a
    // cada leitura de estoque, o que travava a fila do Mercado Pago na VPS).
    conferir("recalculo das pecas sem mudanca nao regrava nada", (await recalcularPecasDosPedidosAbertos()).mudados, 0);

    // Busca pelo nome do produto e pelo codigo/nome das PECAS, e os filtros das colunas Codigo e Local (pedido do dono em
    // 07/11/2026). O titulo do item ("x") nao tem nada disso: so acha pelo produto do Rise.
    const q1 = await prisma.produto.create({ data: { sku: "ZZ-PED-Q1", tituloBase: "ZZ Ped Peca Unica" } });
    const kq = await prisma.produto.create({ data: { sku: "ZZ-PED-KQ", tituloBase: "ZZ Ped Kit Quadrado", tipo: "COMPOSICAO", localizacao: "ZZ-L1", componentes: { create: [{ componenteId: q1.id, quantidade: 3 }] } } });
    const pm = await prisma.produto.create({ data: { sku: "ZZ-PED-PM", tituloBase: "ZZ Ped Montado", pecasProprias: true, pecasDoProduto: { create: [{ codigoManual: "ZZ-PED-MANUAL", descricao: "ZZ Ped parafuso avulso", quantidade: 1 }] } } });
    const comKit = await novoPedido("ZZ-PED-23", "13:00", [{ produtoId: kq.id, quantidade: 1 }]);
    const comPecaManual = await novoPedido("ZZ-PED-24", "14:00", [{ produtoId: pm.id, quantidade: 1 }]);
    const ids = async (filtro) => (await listarPedidosDeVenda(filtro)).linhas.map((l) => l.id);
    conferir("busca pelo codigo da peca do kit", await ids({ busca: "ZZ-PED-Q1" }), [comKit.id]);
    conferir("busca pelo nome da peca do kit", await ids({ busca: "peca unica" }), [comKit.id]);
    conferir("busca pelo nome do produto do Rise", await ids({ busca: "kit quadrado" }), [comKit.id]);
    conferir("busca pelo codigo e pelo nome da peca propria digitada", [await ids({ busca: "ZZ-PED-MANUAL" }), await ids({ busca: "parafuso avulso" })], [[comPecaManual.id], [comPecaManual.id]]);
    conferir("filtro da coluna Codigo", await ids({ busca: "ZZ-PED-2", codigos: ["ZZ-PED-KQ"] }), [comKit.id]);
    conferir("filtro da coluna Local", await ids({ busca: "ZZ-PED-2", locais: ["ZZ-L1"] }), [comKit.id]);
    const opcoesDosItens = await opcoesDasColunas({ busca: "ZZ-PED-2" });
    conferir("opcoes de Codigo e Local saem dos itens da lista", [opcoesDosItens.codigos.includes("ZZ-PED-KQ"), opcoesDosItens.codigos.includes("ZZ-PED-PM"), opcoesDosItens.locais], [true, true, ["ZZ-L1"]]);
  }

  console.log("\nAplicar");
  {
    const agora = new Date();
    const { ml: mlFalso } = falsos();
    // O anuncio ML do ZZ-PED-A (criado na secao Itens) ganha o que a estimativa do editor precisa: categoria, preco,
    // tipo e as medidas do pacote (lidas do produto).
    await prisma.produto.update({ where: { sku: "ZZ-PED-A" }, data: { pesoKg: 0.05, alturaCm: 2, larguraCm: 6, comprimentoCm: 7 } });
    await prisma.anuncio.updateMany({ where: { canal: "MERCADO_LIVRE", idExterno: "MLBZZPED1" }, data: { categoriaExternaId: "MLB99779", dados: { preco: 59.9, tipoAnuncio: "gold_special", envio: { logistica: "xd_drop_off", freteGratis: false } } } });
    const nml = normalizarPedidoML({ order: fx("ml-order"), billing: fx("ml-billing"), shipment: fx("ml-shipment"), custos: fx("ml-shipment-costs"), invoice: fx("ml-invoice") });
    nml.idExterno = nml.numero = "ZZ-PED-100";
    nml.itens[0].idNaOrigem = "MLBZZPED1";
    nml.itens[0].codigoNaOrigem = "ZZ-PED-A";
    // A estimativa do ML e a conta do editor guardada (09/11/2026): uma conta do ZZ-PED-A, de antes da venda.
    const produtoA = await prisma.produto.findUnique({ where: { sku: "ZZ-PED-A" }, select: { id: true } });
    await prisma.contaDoEditorML.create({ data: { anuncioId: "zz-ped-anuncio", produtoId: produtoA.id, unidadesDoKit: 1, motivo: "publicar", preco: 59.9, percentual: 0.13, tarifaFixa: 0, frete: 19.05, custoDoKit: 10, criadoEm: new Date("2026-11-01T12:00:00Z") } });
    const a1 = await aplicarPedidoLido(nml, { cliente: mlFalso, agora });
    const g1 = await prisma.pedidoDeVenda.findUnique({ where: { id: a1.id }, include: { itens: true } });
    conferir("cria o pedido completo", [a1.criado, g1.status, g1.statusDoEnvio, g1.itens.length, g1.clienteId !== null, g1.estimativa?.origem, g1.lucroReal !== null], [true, "ENVIADO", "EM_TRANSITO", 1, true, "contaDoEditor", true]);
    const a2 = await aplicarPedidoLido({ ...nml, totais: { ...nml.totais, totalProdutos: 999, total: 999 } }, { cliente: mlFalso, agora });
    const g2 = await prisma.pedidoDeVenda.findUnique({ where: { id: a1.id }, include: { itens: true } });
    conferir("segunda leitura atualiza sem duplicar e nao mexe na estimativa", [a2.criado, a2.id === a1.id, g2.itens.length, Number(g2.total), g2.estimativa.lucro === g1.estimativa.lucro, g2.avisos.includes("lucroDivergente")], [false, true, 1, 999, true, true]);
    conferir("anterior ao corte e ignorado", (await aplicarPedidoLido({ ...nml, idExterno: "ZZ-PED-101", dataDaVenda: new Date("2026-10-31T12:00:00Z") }, { cliente: mlFalso, agora })).ignorado, true);
    conferir("status desconhecido mantem e avisa", (await aplicarPedidoLido({ ...nml, statusDaOrigem: "xyz" }, { cliente: mlFalso, agora })).avisos.includes("statusDesconhecido"), true);
    conferir("fraude avisa", (await aplicarPedidoLido({ ...nml, tags: ["fraud_risk_detected"] }, { cliente: mlFalso, agora })).avisos.includes("fraude"), true);
    const entregue = await aplicarPedidoLido({ ...nml, envio: { ...nml.envio, statusDaOrigem: "delivered", historico: { entregueEm: agora.toISOString() } } }, { cliente: mlFalso, agora });
    conferir("entregue fecha o lucro", (await prisma.pedidoDeVenda.findUnique({ where: { id: entregue.id } })).lucroFechado, true);
    const dev = await aplicarPedidoLido({ ...nml, devolucao: { entregueEm: agora, custoDoRetorno: 22.5 }, nf: { ...nml.nf, status: "authorized" } }, { cliente: mlFalso, agora });
    const gd = await prisma.pedidoDeVenda.findUnique({ where: { id: dev.id } });
    conferir("devolucao reabre, zera e deixa o retorno como prejuizo", [gd.status, gd.statusDoEnvio, gd.lucroFechado, Number(gd.lucroReal), gd.real.receita, gd.avisos.includes("lucroDivergente"), gd.avisos.includes("nfACancelar"), gd.clienteId === g1.clienteId], ["DEVOLVIDO", "DEVOLVIDO", false, -22.5, 0, false, true, true]);
    conferir("nf cancelada apaga o aviso", (await aplicarPedidoLido({ ...nml, devolucao: { entregueEm: agora, custoDoRetorno: 22.5 }, nf: { ...nml.nf, status: "cancelled" } }, { cliente: mlFalso, agora })).avisos.includes("nfACancelar"), false);
    // Pos-venda (04/12/2026): o aviso `clienteBloqueado` so nasce no pedido NOVO de cliente bloqueado; reler o antigo nao o
    // acende (o cliente pode ter sido bloqueado depois da venda) e reler o novo nao o apaga.
    {
      const lido = (id) => aplicarPedidoLido({ ...nml, idExterno: id, numero: id }, { cliente: mlFalso, agora });
      const dosAvisos = async (id) => (await prisma.pedidoDeVenda.findFirst({ where: { idExterno: id }, select: { avisos: true } })).avisos.includes("clienteBloqueado");
      const livre = await lido("ZZ-PED-125");
      conferir("cliente livre: pedido novo sem o aviso", [livre.criado, livre.avisos.includes("clienteBloqueado")], [true, false]);
      await prisma.cliente.update({ where: { id: g1.clienteId }, data: { bloqueadoEm: new Date(), bloqueadoPor: "zz-teste", bloqueioMl: "sem-id" } });
      await lido("ZZ-PED-125");
      conferir("pedido antigo relido depois do bloqueio nao acende o aviso", await dosAvisos("ZZ-PED-125"), false);
      const novoDoBloqueado = await lido("ZZ-PED-126");
      conferir("pedido novo de cliente bloqueado acende o aviso", [novoDoBloqueado.criado, novoDoBloqueado.avisos.includes("clienteBloqueado")], [true, true]);
      await lido("ZZ-PED-126");
      conferir("reler o pedido novo mantem o aviso", await dosAvisos("ZZ-PED-126"), true);
      await prisma.cliente.update({ where: { id: g1.clienteId }, data: { bloqueadoEm: null, bloqueadoPor: null, bloqueioMl: null } });
      await lido("ZZ-PED-126");
      conferir("desbloquear depois nao apaga o aviso do pedido que ja nasceu", await dosAvisos("ZZ-PED-126"), true);
      const { TEXTO_DO_AVISO, AVISOS_GRAVES } = await import("../src/components/pedidos/textos.js");
      conferir("o '!' de cliente bloqueado e vermelho e tem texto", [AVISOS_GRAVES.has("clienteBloqueado"), TEXTO_DO_AVISO.clienteBloqueado], [true, "Cliente bloqueado por reclamações: a venda não deveria ter sido aceita."]);
    }
    const pago = await aplicarPedidoLido({ ...nml, idExterno: "ZZ-PED-102", numero: "ZZ-PED-102", statusDaOrigem: "paid", envio: { ...nml.envio, statusDaOrigem: "handling" }, itens: [{ ...nml.itens[0], quantidade: 50 }] }, { cliente: mlFalso, agora });
    conferir("falta de peca vira aguardando pecas", pago.status, "AGUARDANDO_PECAS");
    // "Enviar hoje" (08/11/2026): a postar com o prazo do ML ate o fim de hoje (atrasados entram), sem olhar o periodo.
    {
      const hojeAs = new Date(Math.min(agora.getTime(), new Date(`${agora.toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" })}T23:00:00-03:00`).getTime()));
      const amanha = new Date(agora.getTime() + 36 * 3600 * 1000);
      const aPostar = (id, despacharAte) => aplicarPedidoLido({ ...nml, idExterno: id, numero: id, statusDaOrigem: "paid", envio: { ...nml.envio, statusDaOrigem: "ready_to_ship", despacharAte }, itens: [{ ...nml.itens[0], quantidade: 1 }] }, { cliente: mlFalso, agora });
      const hoje = await aPostar("ZZ-PED-110", hojeAs.toISOString());
      const depois = await aPostar("ZZ-PED-111", amanha.toISOString());
      conferir("despacho: coluna gravada", (await prisma.pedidoDeVenda.findUnique({ where: { id: hoje.id } })).despacharAte?.toISOString(), hojeAs.toISOString());
      const doDia = (await listarPedidosDeVenda({ busca: "ZZ-PED-11", despacho: "hoje", agora, desde: new Date("2030-01-01"), ate: new Date("2030-01-02") })).linhas.map((l) => l.numero);
      conferir("filtro enviar hoje: so o de hoje, ignorando o periodo", doDia, ["ZZ-PED-110"]);
      conferir("linha leva o prazo", (await listarPedidosDeVenda({ busca: "ZZ-PED-111" })).linhas.find((l) => l.numero === "ZZ-PED-111")?.despacharAte?.toISOString?.() ?? null, amanha.toISOString());
      void depois;
    }
    conferir("marcar separacao", [(await marcarEmSeparacao(pago.id, true)).ok, (await prisma.pedidoDeVenda.findUnique({ where: { id: pago.id } })).emSeparacao], [true, true]);
    conferir("separacao recusada em enviado", (await marcarEmSeparacao(a1.id, true)).ok, false);
    conferir("espelho do Bling", [await espelharNoBling("MERCADO_LIVRE", "ZZ-PED-100", { blingPedidoId: "7777", blingNumero: "123" }), await espelharNoBling("MERCADO_LIVRE", "nao-existe", { blingPedidoId: "1", blingNumero: "1" })], [true, false]);
    // O Bling grava no numeroLoja o numero do carrinho (pack) do ML quando o pedido tem um (medido na VPS em 04/11/2026).
    await prisma.pedidoDeVenda.update({ where: { id: pago.id }, data: { packId: "ZZ-PED-PACK-1" } });
    conferir("espelho do Bling pelo pack do ML", [await espelharNoBling("MERCADO_LIVRE", "ZZ-PED-PACK-1", { blingPedidoId: "8888", blingNumero: "124" }), (await prisma.pedidoDeVenda.findUnique({ where: { id: pago.id } })).blingNumero], [true, "124"]);
    const nbling = normalizarPedidoBling({ pedido: fx("bling-pedido")[0], formas: fx("bling-formas").data, situacoes: fx("bling-situacoes").situacoes["98310"], nfe: null });
    nbling.idExterno = nbling.numero = nbling.blingPedidoId = nbling.blingNumero = "ZZ-PED-103";
    const bl = await aplicarPedidoLido(nbling, { agora });
    conferir("Bling: frete manual recalcula o real", [(await salvarCustoDoFreteManual(bl.id, 25)).ok, (await prisma.pedidoDeVenda.findUnique({ where: { id: bl.id } })).real.fontes.frete], [true, "manual"]);
    conferir("frete manual recusado fora do Bling", (await salvarCustoDoFreteManual(a1.id, 25)).ok, false);
    conferir("releitura nao apaga o frete manual", Number((await (async () => { await aplicarPedidoLido(nbling, { agora }); return prisma.pedidoDeVenda.findUnique({ where: { id: bl.id } }); })()).custoDoFreteManual), 25);
    // Ruling R8 (06/12/2026): a conferencia grava o id da nota logo depois do gerar-nfe; uma releitura do pedido do Bling
    // sem `notaFiscal` (o Bling ainda nao ligou a nota) nao pode apaga-lo, senao o proximo clique gera a 2a nota fiscal.
    {
      const guardada = { origem: "BLING", idExterno: "21000000777", numero: null, serie: null, chave: null, emitidaEm: null, status: "pendente", urlPdf: null, urlXml: null, xml: null };
      await prisma.pedidoDeVenda.update({ where: { id: bl.id }, data: { nf: guardada } });
      await aplicarPedidoLido(nbling, { agora });
      conferir("R8: releitura sem nota mantém a nota gravada", (await prisma.pedidoDeVenda.findUnique({ where: { id: bl.id } })).nf?.idExterno, "21000000777");
      const comNota = normalizarPedidoBling({ pedido: fx("bling-pedido")[0], formas: fx("bling-formas").data, situacoes: fx("bling-situacoes").situacoes["98310"], nfe: { id: 21000000777, numero: 4182, serie: 1, situacao: 5, chaveAcesso: "4".repeat(44) } });
      comNota.idExterno = comNota.numero = comNota.blingPedidoId = comNota.blingNumero = "ZZ-PED-103";
      await aplicarPedidoLido(comNota, { agora });
      const atualizada = (await prisma.pedidoDeVenda.findUnique({ where: { id: bl.id } })).nf;
      conferir("R8: releitura com nota substitui", [atualizada?.numero, atualizada?.status], ["4182", "autorizada"]);
      await prisma.pedidoDeVenda.update({ where: { id: bl.id }, data: { nf: Prisma.DbNull } });
      await aplicarPedidoLido(nbling, { agora });
      conferir("R8: sem nota gravada continua sem", (await prisma.pedidoDeVenda.findUnique({ where: { id: bl.id } })).nf, null);
    }
    const semCliente = await aplicarPedidoLido({ ...nbling, idExterno: "ZZ-PED-104", numero: "ZZ-PED-104", comprador: { ...nbling.comprador, documento: null } }, { agora });
    conferir("vincular cliente tira o aviso", [semCliente.avisos.includes("clienteSemDocumento"), (await vincularCliente(semCliente.id, g1.clienteId)).ok, (await prisma.pedidoDeVenda.findUnique({ where: { id: semCliente.id } })).avisos.includes("clienteSemDocumento")], [true, true, false]);
    // Reconferir (09/11/2026): o produto ganhou custo depois da venda; a rotina so le o que mudou na origem, entao o pedido
    // antigo ficava com "sem custo" para sempre. `pedidosParaReconferir` acha o pedido e a releitura refaz custo e lucro.
    const produtoRC = await prisma.produto.create({ data: { sku: "ZZ-PED-RC", tituloBase: "ZZ Ped RC", conferido: false } });
    const nrc = { ...nbling, idExterno: "ZZ-PED-106", numero: "ZZ-PED-106", blingPedidoId: "ZZ-PED-106", blingNumero: "ZZ-PED-106", itens: [{ ...nbling.itens[0], idNaOrigem: "0", codigoNaOrigem: "ZZ-PED-RC" }] };
    const rc1 = await aplicarPedidoLido(nrc, { agora });
    conferir("reconferir: nasce sem custo", rc1.avisos.includes("semCusto"), true);
    conferir("reconferir: nada mudou, nao relê", (await pedidosParaReconferir({ limite: 500 })).some((p) => p.idExterno === "ZZ-PED-106"), false);
    await prisma.produto.update({ where: { id: produtoRC.id }, data: { custo: 5, conferido: true } });
    conferir("reconferir: o custo chegou, o pedido entra na fila", (await pedidosParaReconferir({ limite: 500 })).some((p) => p.idExterno === "ZZ-PED-106"), true);
    const rc2 = await aplicarPedidoLido(nrc, { agora });
    const itemRC = (await prisma.pedidoDeVenda.findUnique({ where: { id: rc1.id }, include: { itens: true } })).itens[0];
    conferir("reconferir: custo preenchido e aviso some", [Number(itemRC.custoUnitarioCongelado), rc2.avisos.includes("semCusto")], [5, false]);
    // Reconferir de ponta a ponta (09/11/2026: a 1a versao chamava a leitura sem o numero do pedido e nada era relido).
    {
      const pedidoML = { ...fx("ml-order"), id: 2000000099, order_items: fx("ml-order").order_items.map((linha) => ({ ...linha, item: { ...linha.item, id: "MLBZZNAOHA", seller_sku: "ZZ-PED-B", seller_custom_field: "ZZ-PED-B" } })) };
      const mlRC = criarMLFalso({ pedidos: [pedidoML], envios: [fx("ml-shipment")], custosDosEnvios: { 40000000001: fx("ml-shipment-costs") }, faturas: [fx("ml-invoice")], cobrancas: { 2000000099: fx("ml-billing") } });
      const { li: liRC, bling: blingRC } = falsos();
      await prisma.produto.update({ where: { sku: "ZZ-PED-B" }, data: { conferido: false } });
      const lidoRC = await lerPedidoDaOrigemRC("MERCADO_LIVRE", "2000000099", { ml: mlRC });
      const rcML = await aplicarPedidoLido(lidoRC, { cliente: mlRC, agora });
      conferir("reconferir ML: nasce com o produto nao conferido", rcML.avisos.includes("produtoNaoConferido"), true);
      await prisma.produto.update({ where: { sku: "ZZ-PED-B" }, data: { conferido: true } });
      const volta = await reconferirPedidosPendentes({ ml: mlRC, li: liRC, bling: blingRC, agora, idsExternos: ["2000000099"] });
      const depoisRC = await prisma.pedidoDeVenda.findUnique({ where: { id: rcML.id } });
      conferir("reconferir ML: rele da origem e o aviso some", [volta.conferidos, volta.falhas, depoisRC.avisos.includes("produtoNaoConferido")], [1, 0, false]);
      await prisma.produto.update({ where: { sku: "ZZ-PED-B" }, data: { conferido: false } });
      await prisma.pedidoDeVenda.delete({ where: { id: rcML.id } });
    }
    // Mercado Pago (09/11/2026): o liquido de cada venda do ML e a conferencia com o Real; a estimativa por kit vendido.
    {
      const pg = (nome, valor, de = "collector") => ({ name: nome, amounts: { original: valor, refunded: 0 }, accounts: { from: de, to: "x" } });
      const vendaMP = { id: 1, status: "approved", transaction_details: { net_received_amount: 10.8 }, money_release_status: "pending", money_release_date: "2026-12-01T08:55:50.000-04:00", charges_details: [pg("mp_processing_fee", 0.03), pg("ml_sale_fee", 3.23), pg("shp_cross_docking", 13.14), pg("coupon_code", 5, "ml")] };
      const freteMP = { id: 2, status: "approved", description: "marketplace_shipment", external_reference: "48405811180", transaction_details: { net_received_amount: 5.99 }, money_release_status: "pending", money_release_date: "2026-11-20T00:00:00.000-04:00" };
      const recusado = { id: 3, status: "rejected", transaction_details: { net_received_amount: 0 } };
      const resumo = resumoDoMercadoPago({ pagamentos: [vendaMP, recusado], frete: [freteMP] }, { agora });
      conferir("MP: liquido da venda + frete do comprador, cobrancas da loja e liberacao (os numeros do 2000019290718804)", [resumo.liquido, resumo.freteDoComprador, resumo.cobrancas, resumo.liberacao, resumo.liberado, resumo.estornado, resumo.pagamentos], [16.79, 5.99, { comissao: 3.23, tarifaMP: 0.03, frete: 13.14, cupom: 0, outros: 0 }, "2026-12-01T08:55:50.000-04:00", false, false, 2]);
      const realMedido = { receita: 27.2, comissao: 3.26, tarifaFixa: 0, frete: 7.15, fontes: { comissao: "pedido", frete: "envio" } };
      conferir("MP: bate com receita - comissao - frete do Rise", conferirComMercadoPago({ real: realMedido, mercadoPago: resumo, status: "ENVIADO" }), { estado: "bate", liquidoMP: 16.79, liquidoRise: 16.79, diferenca: 0 });
      conferir("MP: sem o pagamento do frete, diverge pelo frete", conferirComMercadoPago({ real: realMedido, mercadoPago: resumoDoMercadoPago({ pagamentos: [vendaMP] }), status: "ENVIADO" }).diferenca, -5.99);
      conferir("MP: carrinho, frete estimado, estorno e devolvido nao comparam", [
        conferirComMercadoPago({ real: realMedido, mercadoPago: resumo, status: "ENVIADO", carrinho: true }).estado,
        conferirComMercadoPago({ real: { ...realMedido, fontes: { frete: "estimado" } }, mercadoPago: resumo, status: "PAGO" }).estado,
        conferirComMercadoPago({ real: realMedido, mercadoPago: resumoDoMercadoPago({ pagamentos: [{ ...vendaMP, status: "refunded" }] }), status: "ENVIADO" }).estado,
        conferirComMercadoPago({ real: realMedido, mercadoPago: resumo, status: "DEVOLVIDO" }).estado,
      ], ["sem", "sem", "sem", "sem"]);
      // Pix vencido e depois o cartao aprovado (25/12/2026): a tentativa cancelada nao e estorno, e a conferencia compara.
      conferir("MP: tentativa cancelada ao lado do pagamento aprovado nao e estorno", conferirComMercadoPago({ real: realMedido, mercadoPago: resumoDoMercadoPago({ pagamentos: [{ ...recusado, status: "cancelled" }, vendaMP], frete: [freteMP] }), status: "ENVIADO" }).estado, "bate");
      conferir("MP: so tentativa recusada ou nenhum pagamento", [conferirComMercadoPago({ real: realMedido, mercadoPago: resumoDoMercadoPago({ pagamentos: [recusado] }), status: "PAGO" }), resumoDoMercadoPago({})], [null, null]);

      const kit = parcelasDaEstimativa({ origem: "MERCADO_LIVRE", itens: [{ quantidade: 20, quantidadeDoKit: 20, precoUnitario: 23.9, custoUnitarioCongelado: 0.33 }], totais: {}, custosML: { percentual: 0.12, tarifaFixa: 0, frete: 0 } });
      conferir("kit: a estimativa e por kit vendido (receita do kit, custo das 20 unidades)", [kit.receita, kit.custo, kit.porKit, kit.lucro < kit.receita], [23.9, 6.6, true, true]);
      conferir("kit: estimativa antiga de kit e refeita; a de item comum continua", [estimativaValida({ origem: "editorML" }, [{ quantidadeDoKit: 20 }]), estimativaValida({ origem: "editorML", porKit: true }, [{ quantidadeDoKit: 20 }]), estimativaValida({ origem: "editorML" }, [{ quantidadeDoKit: 1 }]), estimativaValida({ origem: null }, [])], [false, true, true, false]);
      conferir("kit: o codigo mostrado e o vendido (910207_20), nao o do produto base", [codigoVendido({ sku: "910207", codigoNaOrigem: "910207_20", quantidadeDoKit: 20 }), codigoVendido({ sku: "910207", codigoNaOrigem: null, quantidadeDoKit: 20 }), codigoVendido({ sku: "120920", codigoNaOrigem: "120920", quantidadeDoKit: 1 }), codigoVendido({ sku: null, codigoNaOrigem: "ZZ-1" })], ["910207_20", "910207_20", "120920", "ZZ-1"]);

      // O ciclo contra o ML falso: sem Mercado Pago, bate, diverge, falha mantem o guardado, a rotina rele ate liberar.
      const pedidoMP = { ...fx("ml-order"), id: 2000000097, order_items: fx("ml-order").order_items.map((linha) => ({ ...linha, item: { ...linha.item, id: "MLBZZNAOHA2", seller_sku: "ZZ-PED-A", seller_custom_field: "ZZ-PED-A" } })) };
      const opcoesMP = { pedidos: [pedidoMP], envios: [fx("ml-shipment")], custosDosEnvios: { 40000000001: fx("ml-shipment-costs") }, faturas: [fx("ml-invoice")], cobrancas: { 2000000097: fx("ml-billing") } };
      const mlMP = criarMLFalso(opcoesMP);
      const ler = async (ml) => aplicarPedidoLido(await lerPedidoDaOrigemRC("MERCADO_LIVRE", "2000000097", { ml }), { cliente: ml, agora });
      const doBanco = (id) => prisma.pedidoDeVenda.findUnique({ where: { id } });
      const ap1 = await ler(mlMP);
      const g1MP = await doBanco(ap1.id);
      conferir("MP: sem pagamento no Mercado Pago o pedido entra como antes", g1MP.mercadoPago, null);
      // A 1a leitura nao espera 6 h (09/11/2026: a venda lida antes do deploy ficava para tras); a falha vai ao log e espera 6 h.
      const naFila = async () => (await pedidosParaConferirNoMercadoPago({ agora: new Date(), idsExternos: ["2000000097"] })).length;
      // A fila e pela data da ultima leitura do Mercado Pago, nao pelo `atualizadoEm` (que o recalculo das pecas mexia a cada
      // 15 min e travava a fila na VPS): mexer no pedido nao tira ele da fila.
      await prisma.pedidoDeVenda.update({ where: { id: ap1.id }, data: { atualizadoEm: new Date() } });
      conferir("MP: sem o Mercado Pago entra na proxima volta, mesmo com o pedido mexido agora", await naFila(), 1);
      const envelhecerMP = (id) => prisma.$executeRaw`UPDATE "PedidoDeVenda" SET "mercadoPago" = "mercadoPago" || jsonb_build_object('lidoEm', ${new Date(Date.now() - 7 * 60 * 60 * 1000).toISOString()}::text) WHERE id = ${id}`;
      const falhou = await conferirMercadoPagoPendentes({ ml: mlMP, agora: new Date(), idsExternos: ["2000000097"] });
      const marcado = (await doBanco(ap1.id)).mercadoPago;
      conferir("MP: pagamento que o Mercado Pago nao acha vai ao log e marca o pedido", [falhou.falhas, /404/.test(falhou.erros[0] ?? ""), marcado?.liberado, marcado?.liquido, Boolean(marcado?.erro)], [1, true, false, null, true]);
      conferir("MP: o marcado com falha so volta em 6 h", await naFila(), 0);
      await envelhecerMP(ap1.id);
      conferir("MP: o marcado com falha volta depois de 6 h", await naFila(), 1);
      const liquidoRise = Math.round((g1MP.real.receita - g1MP.real.comissao - g1MP.real.tarifaFixa - g1MP.real.frete) * 100) / 100;
      const idDoPagamento = String(pedidoMP.payments[0].id);
      mlMP.pagamentosMP.set(idDoPagamento, { id: Number(idDoPagamento), status: "approved", transaction_details: { net_received_amount: liquidoRise }, money_release_status: "pending", money_release_date: "2026-12-01T00:00:00.000-03:00", charges_details: [] });
      await ler(mlMP);
      const g2MP = await doBanco(ap1.id);
      conferir("MP: bate com o Real e o aviso fica apagado", [g2MP.mercadoPago?.conferencia?.estado, g2MP.avisos.includes("lucroDiferenteDoMercadoPago")], ["bate", false]);
      mlMP.pagamentosMP.get(idDoPagamento).transaction_details.net_received_amount = Math.round((liquidoRise - 5.99) * 100) / 100;
      await ler(mlMP);
      const g3MP = await doBanco(ap1.id);
      conferir("MP: diverge e o aviso acende", [g3MP.mercadoPago?.conferencia?.estado, g3MP.mercadoPago?.conferencia?.diferenca, g3MP.avisos.includes("lucroDiferenteDoMercadoPago")], ["diverge", -5.99, true]);
      await ler(criarMLFalso(opcoesMP));
      conferir("MP: leitura sem o Mercado Pago mantem o que estava guardado", (await doBanco(ap1.id)).mercadoPago?.conferencia?.estado, "diverge");
      mlMP.pagamentosMP.get(idDoPagamento).transaction_details.net_received_amount = liquidoRise;
      await envelhecerMP(ap1.id);
      const volta = await conferirMercadoPagoPendentes({ ml: mlMP, agora: new Date(), idsExternos: ["2000000097"] });
      conferir("MP: a rotina rele o pedido de dinheiro nao liberado", [volta.conferidos, volta.falhas, (await doBanco(ap1.id)).mercadoPago?.conferencia?.estado], [1, 0, "bate"]);
      mlMP.pagamentosMP.get(idDoPagamento).money_release_status = "released";
      await envelhecerMP(ap1.id);
      await conferirMercadoPagoPendentes({ ml: mlMP, agora: new Date(), idsExternos: ["2000000097"] });
      await envelhecerMP(ap1.id);
      conferir("MP: liberado sai da fila", (await pedidosParaConferirNoMercadoPago({ agora: new Date(), idsExternos: ["2000000097"] })).length, 0);
      await prisma.pedidoDeVenda.delete({ where: { id: ap1.id } });
    }
    // O dinheiro da Loja Integrada (25/12/2026): Pix no Pagali, cartao no Mercado Pago; so le venda paga, e a falha nunca derruba.
    {
      const pago = (numero, codigo, tipo, transacao) => ({ ...fx("li-pedido"), numero, pagamentos: [{ ...fx("li-pedido").pagamentos[0], forma_pagamento: { codigo, nome: "ZZ" }, pagamento_tipo: tipo, transacao_id: transacao }] });
      const doHistorico = (numero) => fx("li-historico").objects.map((h) => ({ ...h, numero }));
      const numeros = [5091, 5092, 5093, 5094, 5095];
      const liLI = criarLojaIntegradaFalsa({
        pedidos: [pago(5091, "proxy-pagali-v2-pix", "instantPayment", "tx91"), pago(5092, "proxy-mercadopago-v1-cartao", "creditCard", "92"), { ...pago(5093, "proxy-pagali-v2-pix", "instantPayment", "tx93"), situacao: { codigo: "pedido_efetuado", nome: "Pedido Efetuado" } }, pago(5095, "proxy-pagali-v2-pix", "instantPayment", "tx95"), pago(5094, "proxy-pagali-v2-boleto", "boleto", "tx94")],
        historicos: [...doHistorico(5091), ...doHistorico(5092), ...doHistorico(5094)],
      });
      const total = 137.92;
      const pagaliLI = {
        chamadas: [], fora: null,
        async lerTransacoesPagali({ externalId }) { this.chamadas.push(externalId); if (this.fora) throw new Error(this.fora); return { itens: [{ id: `tx${externalId.slice(2)}`, externalId, status: "paid", metodo: "pix", valor: total, valorEstornado: 0 }], temMais: false }; },
        async lerRecebiveisPagali({ transactionId }) { return { itens: [{ id: "r", transacaoId: transactionId, status: "paid", tipo: "credit", valor: total, taxa: 1.37, taxaDeAntecipacao: 0, pagamentoEm: "2026-11-02T03:00:00.000Z" }], temMais: false }; },
      };
      const mlLI = criarMLFalso({ pagamentosMP: [{ id: 92, status: "approved", external_reference: "5092", transaction_amount: total, transaction_details: { net_received_amount: 132.4 }, fee_details: [{ type: "mercadopago_fee", amount: 5.52, fee_payer: "collector" }], money_release_status: "pending", money_release_date: "2026-12-02T10:00:00.000-04:00" }] });
      const clientes = { li: liLI, ml: mlLI, pagali: pagaliLI };
      const ler = (numero) => lerPedidoDaOrigemRC("LOJA_INTEGRADA", String(numero), clientes);
      const credito = (n) => [n.mercadoPago?.origem ?? null, n.mercadoPago?.liquido ?? null, n.mercadoPago?.taxa ?? null, n.mercadoPago?.liberado ?? null, n.mercadoPagoErro ?? null];
      conferir("LI: Pix pago le o Pagali", credito(await ler(5091)), ["PAGALI", 136.55, 1.37, true, null]);
      conferir("LI: cartao le o Mercado Pago", credito(await ler(5092)), ["MERCADO_PAGO", 132.4, 5.52, false, null]);
      pagaliLI.chamadas.length = 0;
      conferir("LI: Pix nao pago nao pergunta ao Pagali", [credito(await ler(5093)), pagaliLI.chamadas], [[null, null, null, null, null], []]);
      const boleto = await ler(5094);
      conferir("LI: boleto fica para conferir a mao", [boleto.mercadoPago.liquido, boleto.mercadoPago.motivo, pagaliLI.chamadas], [null, "Forma de pagamento que o Rise ainda não confere sozinho", []]);

      const aplicarLI = async (numero) => aplicarPedidoLido(await ler(numero), { cliente: mlLI, agora: new Date() });
      const doBancoLI = (numero) => prisma.pedidoDeVenda.findUnique({ where: { origem_idExterno: { origem: "LOJA_INTEGRADA", idExterno: String(numero) } } });
      const recentes = () => prisma.pedidoDeVenda.updateMany({ where: { origem: "LOJA_INTEGRADA", idExterno: { in: numeros.map(String) } }, data: { dataDaVenda: new Date() } });
      const filaLI = async () => (await pedidosParaConferirNoMercadoPago({ agora: new Date(), idsExternos: numeros.map(String) })).map((p) => p.idExterno).sort();
      pagaliLI.fora = "Pagali fora do ar";
      conferir("LI: Pagali fora do ar nao derruba o pedido", [(await ler(5091)).mercadoPago, (await ler(5091)).mercadoPagoErro], [null, "Pagali fora do ar"]);
      for (const numero of [5091, 5092, 5093]) await aplicarLI(numero);
      await recentes();
      conferir("LI: sem leitura entra na fila; nao pago e lido agora, nao", await filaLI(), ["5091"]);
      const falhou = await conferirMercadoPagoPendentes({ ...clientes, agora: new Date(), idsExternos: ["5091"] });
      conferir("LI: a falha vai ao log e espera 6 h", [falhou.falhas, falhou.erros, await filaLI()], [1, ["5091: Pagali fora do ar"], []]);
      // Paga na situacao, mas sem o passo no historico: marcada, para nao voltar a cada volta na frente das outras.
      await aplicarLI(5095);
      await recentes();
      const semHistorico = await conferirMercadoPagoPendentes({ ...clientes, agora: new Date(), idsExternos: ["5095"] });
      conferir("LI: paga sem o passo no historico espera 6 h", [semHistorico.falhas, await filaLI()], [0, []]);
      const envelhecer = () => prisma.$executeRaw`UPDATE "PedidoDeVenda" SET "mercadoPago" = "mercadoPago" || jsonb_build_object('lidoEm', '2026-01-01T00:00:00.000Z'::text) WHERE origem = 'LOJA_INTEGRADA' AND "idExterno" IN ('5091', '5092') AND "mercadoPago" IS NOT NULL`;
      await envelhecer();
      pagaliLI.fora = null;
      mlLI.pagamentosMP.get("92").money_release_status = "released";
      const volta = await conferirMercadoPagoPendentes({ ...clientes, agora: new Date(), idsExternos: numeros.map(String) });
      const [pix, cartao] = [await doBancoLI(5091), await doBancoLI(5092)];
      conferir("LI: a rotina rele o Pix e o cartao liberado", [volta.conferidos, volta.falhas, pix.mercadoPago.liberado, cartao.mercadoPago.liberado], [2, 0, true, true]);
      conferir("LI: o lucro usa a taxa cobrada", [pix.real.comissao, pix.real.fontes.comissao, cartao.real.comissao], [1.37, "cobrada", 5.52]);
      await envelhecer();
      await recentes();
      conferir("LI: liberado sai da fila", await filaLI(), []);
      pagaliLI.fora = "Pagali fora do ar";
      await aplicarLI(5091);
      conferir("LI: leitura que falha mantem o credito e a taxa", [(await doBancoLI(5091)).mercadoPago.liquido, (await doBancoLI(5091)).real.comissao], [136.55, 1.37]);
      await prisma.contaFinanceira.deleteMany({ where: { pedido: { origem: "LOJA_INTEGRADA", idExterno: { in: numeros.map(String) } } } });
      await prisma.pedidoDeVenda.deleteMany({ where: { origem: "LOJA_INTEGRADA", idExterno: { in: numeros.map(String) } } });
    }
    const semDoc = await aplicarPedidoLido({ ...nbling, idExterno: "ZZ-PED-105", numero: "ZZ-PED-105", comprador: { ...nbling.comprador, documento: null } }, { agora });
    const criado = await criarClienteDoPedido(semDoc.id);
    const gSemDoc = await prisma.pedidoDeVenda.findUnique({ where: { id: semDoc.id }, include: { cliente: true } });
    conferir(
      "criar cliente sem documento pelo pedido",
      [criado.ok, gSemDoc.cliente?.nome, gSemDoc.cliente?.documento, gSemDoc.avisos.includes("clienteSemDocumento"), gSemDoc.cliente?.observacoes?.startsWith("Criado pelo pedido")],
      [true, nbling.comprador.nome, null, false, true],
    );
    conferir("criar cliente recusado quando o pedido ja tem cliente", (await criarClienteDoPedido(semDoc.id)).ok, false);
    const achados = await buscarClientesParaVincular(nbling.comprador.nome.slice(0, 8));
    conferir("busca de clientes para vincular acha pelo nome", achados.some((c) => c.id === gSemDoc.clienteId), true);
    conferir("busca de clientes para vincular acha pelo CPF so com digitos", (await buscarClientesParaVincular("12345678909")).some((c) => c.documento === "123.456.789-09"), true);
    conferir("busca de clientes vazia nao lista nada", await buscarClientesParaVincular(" "), []);
    const doCliente = await listarPedidosDeVenda({ clienteId: gSemDoc.clienteId });
    conferir("lista so os pedidos de um cliente", [doCliente.total, doCliente.linhas[0]?.id], [1, semDoc.id]);
    const lista = await listarPedidosDeVenda({ busca: "ZZ-PED-10", porPagina: 25 });
    conferir("lista acha pelo numero e traz o cliente", [lista.total >= 3, lista.linhas[0].cliente?.nome !== undefined], [true, true]);
    // O "R" no icone do canal (pedido do dono em 04/11/2026): a venda veio de um anuncio que o Rise criou.
    const doRise = await listarPedidosDeVenda({ busca: "ZZ-PED-100" });
    const deFora = await listarPedidosDeVenda({ busca: "ZZ-PED-103" });
    conferir("lista marca a venda de anuncio do Rise", [doRise.linhas[0]?.doRise, deFora.linhas[0]?.doRise], [true, false]);
    conferir("o pedido lido diz se a venda e de anuncio do Rise", (await lerPedidoDeVenda(a1.id)).doRise, true);
    conferir("so com aviso", (await listarPedidosDeVenda({ busca: "ZZ-PED-10", soComAviso: true })).linhas.every((l) => l.avisos.length > 0 || ["NAO_ENTREGUE", "DEVOLVIDO"].includes(l.statusDoEnvio) || /reje|error/i.test(String(l.nf?.status ?? ""))), true);
    // Desde 24/12/2026 o filtro tambem traz o que a coluna Canal pinta de vermelho (nota recusada e envio que nao chegou).
    // O filtro das colunas Status e Envio (pedido do dono em 04/11/2026): as opcoes sao as que existem na lista filtrada.
    const opcoes = await opcoesDasColunas({ busca: "ZZ-PED-10" });
    conferir("opcoes das colunas: status e envio que existem, na ordem da tabela", [opcoes.status.includes("PAGO"), opcoes.status.includes("FINALIZADO"), opcoes.envio.length > 0], [true, false, true]);
    const soEnvio = await listarPedidosDeVenda({ busca: "ZZ-PED-10", envio: [opcoes.envio[0]] });
    conferir("filtro pelo status do envio", soEnvio.linhas.every((l) => l.statusDoEnvio === opcoes.envio[0]) && soEnvio.total > 0, true);
    // O lucro do periodo (pedido do dono em 04/11/2026): a mesma regra da coluna Lucro, sobre a lista filtrada inteira.
    const todos = await listarPedidosDeVenda({ busca: "ZZ-PED-10", porPagina: 100 });
    const esperado = todos.linhas.reduce((soma, l) => {
      if (l.status === "CANCELADO") return soma;
      const valor = l.lucroFechado || l.status === "DEVOLVIDO" ? l.lucroReal : (l.lucroEstimado ?? l.lucroReal);
      return valor === null ? soma : soma + valor;
    }, 0);
    const resumo = await resumoDaLista({ busca: "ZZ-PED-10" });
    conferir("lucro do periodo soma pela regra da coluna", [Math.round(resumo.lucro * 100), resumo.pedidos], [Math.round(esperado * 100), todos.total]);
    const lido = await lerPedidoDeVenda(a1.id);
    conferir("ler o pedido traz itens com produto e o cliente", [lido.itens[0].produto.sku, typeof lido.cliente.nome, typeof lido.total], ["ZZ-PED-A", "string", "number"]);
  }

  console.log("\nLeitura");
  {
    const agora = new Date();
    const agoraMais5 = new Date(agora.getTime() + 5 * 60 * 1000);
    const agoraMais10 = new Date(agora.getTime() + 10 * 60 * 1000);
    // O ML falso desta secao nao tem o envio de retorno: a fixture do retorno e "entregue", e o pedido viraria devolvido.
    const mlFalso = criarMLFalso({ pedidos: [fx("ml-order")], envios: [fx("ml-shipment")], custosDosEnvios: { 40000000001: fx("ml-shipment-costs") }, faturas: [fx("ml-invoice")], cobrancas: { 2000000001: fx("ml-billing") } });
    const { li: liFalsa, bling: blingFalso } = falsos();
    // 5002: o mesmo pedido da LI, vendido 2 h antes de `agora` e sem copia no Bling (a data da LI e naive, de Sao Paulo).
    const naiveSP = (d) => new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false }).format(d).replace(" ", "T");
    const ha2h = naiveSP(new Date(agora.getTime() - 2 * 60 * 60 * 1000));
    liFalsa.pedidos.set(5002, { ...fx("li-pedido"), numero: 5002, data_criacao: ha2h, data_modificacao: ha2h });
    const rotinaAntes = await prisma.rotinaDoWorker.findUnique({ where: { id: "pedidos" } });
    await prisma.rotinaDoWorker.deleteMany({ where: { id: "pedidos" } });
    try {
      const r1 = await rodarLeituraDePedidos({ ml: mlFalso, li: liFalsa, bling: blingFalso, agora, taxas: null });
      conferir("carga inicial le as tres origens", [r1.lidos, r1.criados, r1.erros, r1.ignorados], [4, 4, 0, { "Shopee 4hobby": 1 }]);
      const rot = await prisma.rotinaDoWorker.findUnique({ where: { id: "pedidos" } });
      conferir("cursor gravado por origem", Object.keys(rot.dados.cursores).sort(), ["BLING", "LOJA_INTEGRADA", "MERCADO_LIVRE"]);
      const porNumero = async (origem, idExterno) => prisma.pedidoDeVenda.findUnique({ where: { origem_idExterno: { origem, idExterno } } });
      conferir("espelho do Bling preenchido no pedido do ML", (await porNumero("MERCADO_LIVRE", "2000000001")).blingNumero, "123");
      conferir("pedido do ML nao duplicou pelo Bling", await prisma.pedidoDeVenda.count({ where: { origem: "BLING", numero: "123" } }), 0);
      mlFalso.pedidos.get(2000000001).status = "cancelled";
      mlFalso.pedidos.get(2000000001).last_updated = agoraMais5.toISOString();
      const r2 = await rodarLeituraDePedidos({ ml: mlFalso, li: liFalsa, bling: blingFalso, agora: agoraMais5, taxas: null });
      conferir("segunda volta so o alterado", [r2.lidos, r2.criados, (await porNumero("MERCADO_LIVRE", "2000000001")).status], [1, 0, "CANCELADO"]);
      liFalsa.falhas = { "GET /pedido/5001": 500 };
      liFalsa.pedidos.get(5001).data_modificacao = naiveSP(agoraMais10);
      const r3 = await rodarLeituraDePedidos({ ml: mlFalso, li: liFalsa, bling: blingFalso, agora: agoraMais10, taxas: null });
      conferir("pedido que falha nao para a rotina", [r3.erros, r3.aviso], [1, "1 falha(s)"]);
      conferir("pedido que falhou ganha o aviso", (await porNumero("LOJA_INTEGRADA", "5001")).avisos.includes("leituraFalhou"), true);
      // a 5002 nao tem copia no Bling e foi vendida 2 h antes de `agora`; a 5001 tem o espelho 7003
      conferir("espelho ausente depois de 1 h", [(await porNumero("LOJA_INTEGRADA", "5002")).avisos.includes("espelhoNoBlingAusente"), (await porNumero("LOJA_INTEGRADA", "5001")).avisos.includes("espelhoNoBlingAusente")], [true, false]);
      conferir("espelhar tira o aviso", [await espelharNoBling("LOJA_INTEGRADA", "5002", { blingPedidoId: "7777", blingNumero: "777" }), (await porNumero("LOJA_INTEGRADA", "5002")).avisos.includes("espelhoNoBlingAusente")], [true, false]);
      conferir("o mesmo espelho lido de novo continua casando", await espelharNoBling("LOJA_INTEGRADA", "5002", { blingPedidoId: "7777", blingNumero: "777" }), true);
      // Pedido CLONADO no Bling (26/11/2026, o 18367): herda a loja da LI e o numero 5001 do original (7003). Vira pedido
      // do Bling, e o pedido 5001 da LI continua ligado ao 7003.
      const hojeSP = naiveSP(agora).slice(0, 10);
      const original = blingFalso.estado.pedidosDeVenda.get(7003);
      blingFalso.estado.pedidosDeVenda.set(7005, { ...JSON.parse(JSON.stringify(original)), id: 7005, numero: 126, data: hojeSP, dataAlteracao: hojeSP });
      // Espelhos pendentes repetidos (a lista da VPS chegou a 500 de 500 com o mesmo pedido varias vezes).
      const repetido = { origem: "MERCADO_LIVRE", numeroLoja: "ZZ-PED-NAO-CHEGOU", blingNumero: "999", blingPedidoId: "9999" };
      const memoria = await prisma.rotinaDoWorker.findUnique({ where: { id: "pedidos" } });
      await prisma.rotinaDoWorker.update({ where: { id: "pedidos" }, data: { dados: { ...memoria.dados, espelhosPendentes: [repetido, repetido, repetido] } } });
      const agoraMais15 = new Date(agora.getTime() + 15 * 60 * 1000);
      const r4 = await rodarLeituraDePedidos({ ml: mlFalso, li: liFalsa, bling: blingFalso, agora: agoraMais15, taxas: null });
      const clone = await porNumero("BLING", "7005");
      conferir("clone do Bling vira pedido do Bling", [r4.criados >= 1, clone?.numero, clone?.canal], [true, "126", "BLING"]);
      conferir("clone nao troca o espelho do pedido da LI", [(await porNumero("LOJA_INTEGRADA", "5001")).blingPedidoId, (await porNumero("LOJA_INTEGRADA", "5001")).blingNumero], ["7003", "124"]);
      const pendentesDepois = (await prisma.rotinaDoWorker.findUnique({ where: { id: "pedidos" } })).dados.espelhosPendentes;
      conferir("espelhos pendentes sem repetidos", pendentesDepois.filter((e) => e.blingPedidoId === "9999").length, 1);
      await rodarLeituraDePedidos({ ml: mlFalso, li: liFalsa, bling: blingFalso, agora: new Date(agoraMais15.getTime() + 5 * 60 * 1000), taxas: null });
      conferir("clone lido de novo nao duplica", await prisma.pedidoDeVenda.count({ where: { origem: "BLING", idExterno: "7005" } }), 1);
      conferir("ROTINAS_DO_WORKER tem pedidos", ROTINAS_DO_WORKER.some((r) => r.id === "pedidos"), true);
    } finally {
      await prisma.rotinaDoWorker.deleteMany({ where: { id: "pedidos" } });
      if (rotinaAntes) await prisma.rotinaDoWorker.create({ data: rotinaAntes }).catch(() => {});
    }
  }

  console.log("\nAcessos e taxas");
  {
    conferir(
      "recursos de pedidos",
      RECURSOS.filter((r) => r.id.startsWith("acao.pedidos.")).map((r) => r.id),
      ["acao.pedidos.marcarSeparacao", "acao.pedidos.conferir", "acao.pedidos.editarCustoDoFrete", "acao.pedidos.vincularCliente", "acao.pedidos.editar", "acao.pedidos.aceitarDivergencia", "acao.pedidos.emitirNF", "acao.pedidos.baixarNF", "acao.pedidos.marcarNotaDeDevolucao", "acao.pedidos.metaMercadoLider"],
    );
    conferir("acoes de pedidos ficam sob a tela de Pedidos", RECURSOS.filter((r) => r.id.startsWith("acao.pedidos.")).every((r) => r.pai === "tela.pedidos"), true);
    conferir("tipos de pagamento da LI", TIPOS_DE_PAGAMENTO_LI, ["pix", "boleto", "cartao_credito", "cartao_debito", "outro"]);
    const antes = await prisma.configCanal.findUnique({ where: { canal: "LOJA_INTEGRADA" } });
    try {
      conferir("taxas: percentual acima de 1 recusado", (await salvarTaxas("LOJA_INTEGRADA", { pagamento: [{ tipo: "pix", percentual: 5, fixa: 0 }] })).ok, false);
      conferir("taxas: tipo desconhecido recusado", (await salvarTaxas("LOJA_INTEGRADA", { pagamento: [{ tipo: "cheque", percentual: 0.01, fixa: 0 }] })).ok, false);
      conferir("taxas: fixa negativa recusada", (await salvarTaxas("LOJA_INTEGRADA", { pagamento: [{ tipo: "pix", percentual: 0.01, fixa: -1 }] })).ok, false);
      conferir("taxas: canal sem taxa recusado", (await salvarTaxas("MERCADO_LIVRE", { pagamento: [] })).ok, false);
      conferir("taxas salvas", (await salvarTaxas("LOJA_INTEGRADA", { pagamento: [{ tipo: "pix", percentual: 0.0099, fixa: 0 }] })).ok, true);
      conferir("taxas gravadas e lidas", await lerTaxas("LOJA_INTEGRADA"), { pagamento: [{ tipo: "pix", percentual: 0.0099, fixa: 0 }], padrao: { percentual: 0, fixa: 0, frete: 0 } });
      conferir("taxas: o real da LI usa a taxa salva", parcelasDoReal({ origem: "LOJA_INTEGRADA", itens: [{ precoUnitario: 100, quantidade: 1, total: 100, custoUnitarioCongelado: 50 }], totais: { totalProdutos: 100, total: 100 }, pagamento: [{ tipo: "pix" }], taxas: await lerTaxas("LOJA_INTEGRADA") }).comissao, 0.99);
    } finally {
      if (antes) await prisma.configCanal.update({ where: { canal: "LOJA_INTEGRADA" }, data: { taxas: antes.taxas ?? Prisma.DbNull } });
      else await prisma.configCanal.deleteMany({ where: { canal: "LOJA_INTEGRADA" } });
    }
    conferir("taxas: sem linha no banco = null", await lerTaxas("SHOPEE"), null);
  }

  console.log("\nRevisao final");
  {
    const { projetarPedido, projetarLinhaDaLista } = await import("../src/lib/pedidos/projecao.js");
    const tudo = () => true;
    const semPessoal = (id) => id !== "dado.pessoalDoCliente";
    const semCusto = (id) => id !== "dado.custo";
    const pedido = {
      documentoDoComprador: "12345678909",
      telefoneDoComprador: "54988990008",
      emailDoComprador: "a@b.com",
      enderecoDeEntrega: { cidade: "Caxias do Sul" },
      cliente: { id: "c1", nome: "Fulano", nivel: "OURO", documento: "123.456.789-09", telefone: "54988990008", email: "a@b.com", enderecos: [{ tipo: "GERAL", cidade: "Caxias do Sul" }] },
      estimativa: { lucro: 10 },
      real: { lucro: 8 },
      lucroEstimado: 10,
      lucroReal: 8,
      itens: [{ titulo: "x", custoUnitarioCongelado: 5, custoOrigem: "cadastro", comissao: 1 }],
    };
    conferir("projecao: com tudo nao muda nada", projetarPedido(pedido, tudo), pedido);
    const comLocal = { ...pedido, itens: [{ titulo: "x", produto: { id: "p", sku: "A", localizacao: "R14" } }] };
    conferir("projecao: sem localizacao o item perde a do produto", projetarPedido(comLocal, (id) => id !== "dado.localizacao").itens[0].produto, { id: "p", sku: "A", localizacao: null });
    const lido = await lerPedidoDeVenda((await prisma.pedidoDeVenda.findFirst({ where: { numero: "ZZ-PED-102" }, select: { id: true } })).id);
    conferir("o pedido lido traz a localizacao do produto do item", "localizacao" in (lido.itens[0].produto ?? {}), true);
    conferir("o pedido lido traz os enderecos do cadastro do cliente", Array.isArray(lido.cliente?.enderecos), true);
    const p1 = projetarPedido(pedido, semPessoal);
    conferir(
      "projecao: sem dado pessoal tira documento, telefone, e-mail e endereco",
      [p1.documentoDoComprador, p1.telefoneDoComprador, p1.emailDoComprador, p1.enderecoDeEntrega, p1.cliente.documento, p1.cliente.telefone, p1.cliente.email, p1.cliente.nome, p1.estimativa.lucro, p1.cliente.enderecos],
      [null, null, null, null, undefined, undefined, undefined, "Fulano", 10, undefined],
    );
    const p2 = projetarPedido(pedido, semCusto);
    conferir(
      "projecao: sem custo tira estimativa, real, lucros e o custo dos itens",
      [p2.estimativa, p2.real, p2.lucroEstimado, p2.lucroReal, p2.itens[0].custoUnitarioCongelado, p2.itens[0].custoOrigem, p2.itens[0].comissao, p2.documentoDoComprador],
      [null, null, null, null, null, null, 1, "12345678909"],
    );
    conferir("projecao: a linha da lista sem custo perde o lucro", projetarLinhaDaLista({ id: "1", lucroEstimado: 3, lucroReal: 2, total: 9 }, semCusto), { id: "1", lucroEstimado: null, lucroReal: null, total: 9, mercadoPago: null });
    const semLocal = (id) => id !== "dado.localizacao";
    conferir(
      "projecao: a linha da lista sem localizacao perde a do item",
      projetarLinhaDaLista({ id: "1", item: { sku: "A", localizacao: "R14" } }, semLocal).item,
      { sku: "A", localizacao: null },
    );
    const lista = await listarPedidosDeVenda({ busca: "ZZ-PED-102" });
    conferir("a linha da lista traz a localizacao do produto do 1o item", "localizacao" in (lista.linhas[0]?.item ?? {}), true);

    // O ML lento (6 s na primeira chamada) nao pode derrubar a gravacao: a transacao do banco fecha em 5 s.
    const base = criarMLFalso({ pedidos: [fx("ml-order")], envios: [fx("ml-shipment")], custosDosEnvios: { 40000000001: fx("ml-shipment-costs") }, faturas: [fx("ml-invoice")], cobrancas: { 2000000001: fx("ml-billing") } });
    let primeira = true;
    const lento = {
      ...base,
      get: async (...args) => {
        if (primeira) {
          primeira = false;
          await new Promise((resolver) => setTimeout(resolver, 6000));
        }
        return base.get(...args);
      },
    };
    const nlento = normalizarPedidoML({ order: fx("ml-order"), billing: fx("ml-billing"), shipment: fx("ml-shipment"), custos: fx("ml-shipment-costs"), invoice: fx("ml-invoice") });
    nlento.idExterno = nlento.numero = "ZZ-PED-130";
    nlento.itens[0].idNaOrigem = "MLBZZPED1";
    nlento.itens[0].codigoNaOrigem = "ZZ-PED-A";
    let gravou = null;
    try {
      gravou = await aplicarPedidoLido(nlento, { cliente: lento, agora: new Date() });
    } catch (erro) {
      gravou = { erro: erro.message.slice(0, 80) };
    }
    const gLento = gravou?.id ? await prisma.pedidoDeVenda.findUnique({ where: { id: gravou.id } }) : null;
    conferir("ML lento: o pedido grava com a estimativa pela conta do editor (sem ler o ML)", [Boolean(gravou?.id), gLento?.estimativa?.origem], [true, "contaDoEditor"]);

    // Venda de um produto sem conta do editor (09/11/2026): a estimativa fica vazia ("—"), sem aviso, e e preenchida quando o
    // produto e publicado (`preencherEstimativasDoProduto`, chamado depois de guardar a conta). Ate 09/11/2026 era a taxa do
    // anuncio relida no dia da venda, e a venda sem rascunho no Rise ganhava o aviso `semEstimativa`.
    const nsem = { ...nlento, idExterno: "ZZ-PED-131", numero: "ZZ-PED-131", itens: [{ ...nlento.itens[0], idNaOrigem: "MLBZZFORA", codigoNaOrigem: "ZZ-PED-B" }] };
    const s1 = await aplicarPedidoLido(nsem, { cliente: base, agora: new Date() });
    const gs1 = await prisma.pedidoDeVenda.findUnique({ where: { id: s1.id } });
    conferir("sem conta do editor: estimativa vazia e sem aviso", [gs1.estimativa?.origem ?? null, gs1.lucroEstimado, s1.avisos.includes("semEstimativa")], [null, null, false]);
    const produtoB = await prisma.produto.findUnique({ where: { sku: "ZZ-PED-B" }, select: { id: true } });
    await prisma.contaDoEditorML.create({ data: { anuncioId: "zz-ped-anuncio-b", produtoId: produtoB.id, unidadesDoKit: 1, motivo: "publicar", preco: 40, percentual: 0.12, tarifaFixa: 0, frete: 6.85, custoDoKit: 7.5 } });
    const preencheu = await preencherEstimativasDoProduto(produtoB.id, 1);
    const gs2 = await prisma.pedidoDeVenda.findUnique({ where: { id: s1.id } });
    conferir("publicou: a venda antiga (2 un.) ganha a estimativa pela conta (a 1a depois da venda)", [preencheu.preenchidos >= 1, gs2.estimativa?.origem, Number(gs2.estimativa?.receita)], [true, "contaDoEditor", 80]);
    const s3 = await aplicarPedidoLido(nsem, { cliente: base, agora: new Date() });
    conferir("a estimativa pela conta fica congelada na releitura", (await prisma.pedidoDeVenda.findUnique({ where: { id: s3.id } })).estimativa?.contaEm, gs2.estimativa?.contaEm);
  }

  console.log("\nConta do editor e aceite da divergencia");
  {
    const contaKit = { preco: 23.9, percentual: 0.12, tarifaFixa: 0, frete: 6.85, custoDoKit: 6.6, criadoEm: new Date("2026-11-01T12:00:00Z") };
    const pelaConta = estimativaPelasContas({ itens: [{ quantidade: 40, quantidadeDoKit: 20 }], contas: [contaKit] });
    conferir("conta por kit: 2 kits de 20 = 2 vezes o preco e o custo do kit", [pelaConta.receita, pelaConta.custo, pelaConta.origem, pelaConta.porKit], [47.8, 13.2, "contaDoEditor", true]);
    conferir("conta: item sem conta deixa o pedido sem estimativa", estimativaPelasContas({ itens: [{ quantidade: 1 }, { quantidade: 1 }], contas: [contaKit, null] }), null);
    conferir("aceite vale com os mesmos valores e cai quando um muda", [
      divergenciaAceitaVale({ lucroEstimado: 10, lucroReal: 4, liquidoMP: 20 }, { lucroEstimado: 10, lucroReal: 4, liquidoMP: 20 }),
      divergenciaAceitaVale({ lucroEstimado: 10, lucroReal: 4, liquidoMP: null }, { lucroEstimado: 10, lucroReal: 4.01, liquidoMP: null }),
      divergenciaAceitaVale(null, { lucroEstimado: 10, lucroReal: 4, liquidoMP: null }),
    ], [true, false, false]);

    // O aceite no banco: apaga o "!" do lucro; a releitura com os mesmos valores nao acende; valor novo acende de novo.
    const nAceite = normalizarPedidoML({ order: fx("ml-order"), billing: fx("ml-billing"), shipment: fx("ml-shipment"), custos: fx("ml-shipment-costs"), invoice: fx("ml-invoice") });
    nAceite.idExterno = nAceite.numero = "ZZ-PED-140";
    nAceite.itens[0].idNaOrigem = "MLBZZPED1";
    nAceite.itens[0].codigoNaOrigem = "ZZ-PED-A";
    const caro = { ...nAceite, totais: { ...nAceite.totais, totalProdutos: 999, total: 999 } };
    const ap = await aplicarPedidoLido(caro, { agora: new Date() });
    conferir("aceite: o pedido nasce com a divergencia do estimado", ap.avisos.includes("lucroDivergente"), true);
    const aceito = await aceitarDivergenciaDoLucro(ap.id, "zz-dono");
    const depois = await prisma.pedidoDeVenda.findUnique({ where: { id: ap.id } });
    conferir("aceite: o ! sai e guarda quem aceitou", [aceito.ok, depois.avisos.includes("lucroDivergente"), depois.divergenciaAceita?.por], [true, false, "zz-dono"]);
    conferir("aceite: pedido ja aceito recusa outro aceite", (await aceitarDivergenciaDoLucro(ap.id, "zz-dono")).ok, false);
    conferir("aceite: releitura com os mesmos valores nao acende", (await aplicarPedidoLido(caro, { agora: new Date() })).avisos.includes("lucroDivergente"), false);
    conferir("aceite: valor novo acende o ! de novo", (await aplicarPedidoLido({ ...nAceite, totais: { ...nAceite.totais, totalProdutos: 998, total: 998 } }, { agora: new Date() })).avisos.includes("lucroDivergente"), true);
  }

  console.log("\nFila");
  {
    // Fase 2: a fila das notificacoes dos canais (webhooks), esvaziada pelo worker.
    const linha = await prisma.notificacaoDePedido.create({ data: { origem: "MERCADO_LIVRE", recurso: "/orders/ZZ-PED-900", payload: {} } });
    conferir("fila: notificacao nasce sem tentativa e sem processar", [linha.tentativas, linha.processadaEm], [0, null]);
    await prisma.notificacaoDePedido.delete({ where: { id: linha.id } });

    const { processarNotificacoes } = await import("../src/lib/pedidos/leitura.js");
    const agoraFila = new Date();
    // Os pedidos das fixtures ja vieram na secao Leitura: saem, para a fila provar que os cria.
    const tirar = (origem, idExterno) => prisma.pedidoDeVenda.deleteMany({ where: { origem, idExterno } });
    const naFila = async (origem, recursos) => {
      const ids = [];
      for (const recurso of recursos) ids.push((await prisma.notificacaoDePedido.create({ data: { origem, recurso, payload: {} } })).id);
      return ids;
    };
    const linhas = (ids) => prisma.notificacaoDePedido.findMany({ where: { id: { in: ids } }, orderBy: { recebidaEm: "asc" } });
    const criadas = [];
    try {
      await tirar("MERCADO_LIVRE", "2000000001");
      let f = falsos();
      let ids = await naFila("MERCADO_LIVRE", ["/orders/2000000001"]);
      criadas.push(...ids);
      let r = await processarNotificacoes({ ...f, agora: agoraFila, ids });
      const doML = await prisma.pedidoDeVenda.findUnique({ where: { origem_idExterno: { origem: "MERCADO_LIVRE", idExterno: "2000000001" } } });
      conferir("fila: pedido do ML pela notificacao", [r.processadas, r.erros, Boolean(doML), (await linhas(ids))[0].processadaEm?.getTime()], [1, 0, true, agoraFila.getTime()]);

      await tirar("MERCADO_LIVRE", "2000000001");
      f = falsos();
      ids = await naFila("MERCADO_LIVRE", ["/orders/2000000001", "/orders/2000000001", "/orders/2000000001"]);
      criadas.push(...ids);
      let leituras = 0;
      const getOriginal = f.ml.get.bind(f.ml);
      f.ml.get = (rota, ...resto) => {
        if (rota === "/orders/2000000001") leituras += 1;
        return getOriginal(rota, ...resto);
      };
      r = await processarNotificacoes({ ...f, agora: agoraFila, ids });
      conferir(
        "notificacao repetida nao duplica",
        [leituras, r.processadas, (await linhas(ids)).every((l) => l.processadaEm), await prisma.pedidoDeVenda.count({ where: { origem: "MERCADO_LIVRE", idExterno: "2000000001" } })],
        [1, 3, true, 1],
      );

      await tirar("MERCADO_LIVRE", "2000000001");
      f = falsos();
      ids = await naFila("MERCADO_LIVRE", ["/shipments/40000000001"]);
      criadas.push(...ids);
      r = await processarNotificacoes({ ...f, agora: agoraFila, ids });
      conferir("fila: shipment acha o pedido", [r.processadas, await prisma.pedidoDeVenda.count({ where: { origem: "MERCADO_LIVRE", idExterno: "2000000001" } })], [1, 1]);

      await prisma.pedidoDeVenda.updateMany({ where: { origem: "MERCADO_LIVRE", idExterno: "2000000001" }, data: { blingNumero: null, blingPedidoId: null } });
      await tirar("BLING", "7002");
      f = falsos();
      ids = await naFila("BLING", ["order.updated:7002"]);
      criadas.push(...ids);
      r = await processarNotificacoes({ ...f, agora: agoraFila, ids });
      conferir(
        "bling: copia do ML so espelha",
        [r.processadas, await prisma.pedidoDeVenda.count({ where: { origem: "BLING", OR: [{ numero: "123" }, { idExterno: "7002" }] } }), (await prisma.pedidoDeVenda.findUnique({ where: { origem_idExterno: { origem: "MERCADO_LIVRE", idExterno: "2000000001" } } })).blingNumero],
        [1, 0, "123"],
      );

      await tirar("BLING", "7001");
      f = falsos();
      ids = await naFila("BLING", ["order.created:7001"]);
      criadas.push(...ids);
      r = await processarNotificacoes({ ...f, agora: agoraFila, ids });
      conferir("bling: pedido digitado vira pedido", [r.processadas, await prisma.pedidoDeVenda.count({ where: { origem: "BLING", idExterno: "7001" } })], [1, 1]);

      f = falsos();
      ids = await naFila("MERCADO_LIVRE", ["/orders/9"]);
      criadas.push(...ids);
      r = await processarNotificacoes({ ...f, agora: agoraFila, ids });
      const [falhou] = await linhas(ids);
      conferir("fila: id que nao existe vira erro e tenta de novo", [r.erros, falhou.tentativas, falhou.processadaEm, Boolean(falhou.erro)], [1, 1, null, true]);

      await prisma.notificacaoDePedido.update({ where: { id: falhou.id }, data: { tentativas: 4 } });
      r = await processarNotificacoes({ ...falsos(), agora: agoraFila, ids });
      const [desistiu] = await linhas(ids);
      conferir("fila: na 5a tentativa desiste", [desistiu.tentativas, desistiu.processadaEm?.getTime()], [5, agoraFila.getTime()]);
      r = await processarNotificacoes({ ...falsos(), agora: agoraFila, ids });
      conferir("fila: a que desistiu nao volta", r.processadas + r.erros, 0);
    } finally {
      await prisma.notificacaoDePedido.deleteMany({ where: { id: { in: criadas } } });
    }
  }

  console.log("\nWebhooks");
  {
    const { createHmac } = await import("node:crypto");
    const { conferirNotificacao, registrarNotificacao } = await import("../src/lib/pedidos/webhooks.js");
    const seg = { mlUsuarioId: "212386247", mlClientId: "123", blingClientSecret: "segredo-zz", liToken: "tok-zz" };
    const corpoML = JSON.stringify({ resource: "/orders/2000000001", user_id: 212386247, topic: "orders_v2", application_id: 123 });
    conferir("webhook ML valido", conferirNotificacao({ origem: "MERCADO_LIVRE", corpoTexto: corpoML, headers: new Headers(), segredos: seg }).recurso, "/orders/2000000001");
    conferir("webhook ML de outra conta", conferirNotificacao({ origem: "MERCADO_LIVRE", corpoTexto: corpoML.replace("212386247", "999"), headers: new Headers(), segredos: seg }).status, 401);
    conferir("webhook ML de outro app", conferirNotificacao({ origem: "MERCADO_LIVRE", corpoTexto: corpoML.replace('"application_id":123', '"application_id":9'), headers: new Headers(), segredos: seg }).status, 401);
    conferir("webhook ML de outro topico e ignorado", conferirNotificacao({ origem: "MERCADO_LIVRE", corpoTexto: corpoML.replace("orders_v2", "items"), headers: new Headers(), segredos: seg }).recurso, null);
    const corpoBling = JSON.stringify({ event: "order.updated", companyId: "x", data: { id: 7002 } });
    const assinatura = "sha256=" + createHmac("sha256", "segredo-zz").update(corpoBling).digest("hex");
    conferir("webhook Bling assinado", conferirNotificacao({ origem: "BLING", corpoTexto: corpoBling, headers: new Headers({ "x-bling-signature-256": assinatura }), segredos: seg }).recurso, "order.updated:7002");
    conferir("webhook Bling sem assinatura", conferirNotificacao({ origem: "BLING", corpoTexto: corpoBling, headers: new Headers(), segredos: seg }).status, 401);
    conferir("webhook Bling assinatura de outro corpo", conferirNotificacao({ origem: "BLING", corpoTexto: corpoBling.replace("7002", "7003"), headers: new Headers({ "x-bling-signature-256": assinatura }), segredos: seg }).status, 401);
    conferir("webhook LI com token", conferirNotificacao({ origem: "LOJA_INTEGRADA", corpoTexto: '{"numero":5001}', headers: new Headers({ token: "tok-zz" }), segredos: seg }).recurso, "pedido:5001");
    conferir("webhook LI com token no Authorization", conferirNotificacao({ origem: "LOJA_INTEGRADA", corpoTexto: "{}", headers: new Headers({ authorization: "Bearer tok-zz" }), segredos: seg }).recurso, "pedido:?");
    conferir("webhook LI token errado", conferirNotificacao({ origem: "LOJA_INTEGRADA", corpoTexto: '{"numero":5001}', headers: new Headers({ token: "x" }), segredos: seg }).status, 401);
    conferir("webhook LI sem token cadastrado recusa", conferirNotificacao({ origem: "LOJA_INTEGRADA", corpoTexto: "{}", headers: new Headers({ token: "" }), segredos: { ...seg, liToken: null } }).status, 401);
    const gravada = await registrarNotificacao({ origem: "MERCADO_LIVRE", recurso: "/orders/ZZ-PED-901", payload: { a: 1 } });
    conferir("webhook: a notificacao vai para a fila", (await prisma.notificacaoDePedido.findUnique({ where: { id: gravada.id } }))?.recurso, "/orders/ZZ-PED-901");

    const { POST } = await import("../src/app/api/webhooks/[origem]/route.js");
    const chamar = (origem, corpo, headers = {}) => POST(new Request(`https://rise.test/api/webhooks/${origem}`, { method: "POST", body: corpo, headers }), { params: Promise.resolve({ origem }) });
    const antes = await prisma.notificacaoDePedido.count();
    conferir("rota: origem desconhecida = 404", (await chamar("shopee", "{}")).status, 404);
    conferir("rota: corpo que nao e JSON = 400", (await chamar("mercado-livre", "nao-e-json")).status, 400);
    conferir("rota: corpo acima de 256 KB = 413", (await chamar("bling", "x".repeat(300 * 1024))).status, 413);
    conferir("rota: assinatura do Bling errada = 401", (await chamar("bling", corpoBling, { "x-bling-signature-256": "sha256=00" })).status, 401);
    conferir("rota: nada recusado entra na fila", await prisma.notificacaoDePedido.count(), antes);
  }

  console.log("\nNotificações da LI");
  {
    const { ligarNotificacoesLI } = await import("../src/lib/pedidos/webhooksLI.js");
    const { lerSegredo, salvarConexao } = await import("../src/lib/integracoes/conexoes.js");
    const conexaoAntes = await prisma.conexao.findUnique({ where: { servico: "LOJA_INTEGRADA" } });
    const segredoAntes = await lerSegredo("LOJA_INTEGRADA");
    const travaAntes = config.travas.liEscrita;
    try {
      conferir("LI: ligar sem base recusa", await ligarNotificacoesLI({ cliente: falsos().li, base: null }), { ok: false, erro: "Só na VPS: falta APP_URL_PUBLICA." });
      config.travas.liEscrita = true;
      await salvarConexao("LOJA_INTEGRADA", { segredo: { personalToken: "zz-pt" } });
      const li = falsos().li;
      const r = await ligarNotificacoesLI({ cliente: li, base: "https://rise.test", gerarToken: () => "tok-zz-ped" });
      const put = li.chamadas.find((c) => c.metodo === "PUT" && c.caminho === "/webhooks/v1/pedido");
      const segredo = await lerSegredo("LOJA_INTEGRADA");
      conferir(
        "LI: ligar manda a URL e guarda o token cifrado",
        [r.ok, put?.base, put?.corpo, segredo.webhookToken, segredo.personalToken, Boolean(segredo.webhookLigadoEm)],
        [true, "raiz", { notifyUrl: "https://rise.test/api/webhooks/loja-integrada", token: "tok-zz-ped" }, "tok-zz-ped", "zz-pt", true],
      );
      li.falhas = { "PUT /webhooks/v1/pedido": 500 };
      conferir("LI: recusa da LI nao grava token novo", [(await ligarNotificacoesLI({ cliente: li, base: "https://rise.test", gerarToken: () => "outro" })).ok, (await lerSegredo("LOJA_INTEGRADA")).webhookToken], [false, "tok-zz-ped"]);
      config.travas.liEscrita = false;
      conferir("LI: trava fechada recusa", (await ligarNotificacoesLI({ cliente: falsos().li, base: "https://rise.test" })).ok, false);
    } finally {
      config.travas.liEscrita = travaAntes;
      if (conexaoAntes) {
        await prisma.conexao.update({ where: { servico: "LOJA_INTEGRADA" }, data: { segredoCifrado: conexaoAntes.segredoCifrado } });
      } else {
        await prisma.conexao.deleteMany({ where: { servico: "LOJA_INTEGRADA" } });
      }
      conferir("LI: segredo restaurado", JSON.stringify(await lerSegredo("LOJA_INTEGRADA")), JSON.stringify(segredoAntes));
    }
  }

  console.log("\nNF");
  {
    const { destinoDaNF, baixarDoML } = await import("../src/lib/pedidos/nf.js");
    const { lerPedidoDaOrigem } = await import("../src/lib/pedidos/leitura.js");
    const caminhoPdf = "/users/212386247/invoices/documents/pdf/555/authorized";
    conferir("nf: ML vira proxy do caminho", destinoDaNF({ origem: "MERCADO_LIVRE", urlPdf: caminhoPdf, urlXml: "/x.xml" }, "pdf"), { tipo: "proxyML", caminho: caminhoPdf });
    conferir("nf: url fora do ML e recusada", destinoDaNF({ origem: "MERCADO_LIVRE", urlPdf: "https://outro.site/nf.pdf" }, "pdf"), { erro: "Endereço da NF fora da API do ML." });
    conferir(
      "nf: LI e Bling redirecionam so https",
      [
        destinoDaNF({ origem: "LOJA_INTEGRADA", urlXml: "https://li.test/nf.xml" }, "xml"),
        destinoDaNF({ origem: "LOJA_INTEGRADA", urlPdf: "http://li.test/nf.pdf" }, "pdf").erro,
        destinoDaNF({ origem: "BLING", urlXml: null, xml: "https://bling.test/nf.xml" }, "xml"),
        destinoDaNF({ origem: "BLING", urlPdf: null }, "pdf").erro,
      ],
      [{ tipo: "redirecionar", url: "https://li.test/nf.xml" }, "Endereço da NF inválido.", { tipo: "rise", reserva: "https://bling.test/nf.xml" }, "Este canal não deu o arquivo."],
    );
    conferir(
      "nf: o PDF do Bling sai do XML guardado no Rise, com o link dele so de reserva; sem XML, o link",
      [
        destinoDaNF({ origem: "BLING", urlPdf: "https://bling.test/doc", xml: "https://bling.test/nf.xml" }, "pdf"),
        destinoDaNF({ origem: "BLING", urlPdf: null, xml: "https://bling.test/nf.xml" }, "pdf"),
        destinoDaNF({ origem: "BLING", urlPdf: "https://bling.test/doc", xml: null }, "pdf"),
      ],
      [{ tipo: "rise", reserva: "https://bling.test/doc" }, { tipo: "rise", reserva: null }, { tipo: "redirecionar", url: "https://bling.test/doc" }],
    );
    let pedidoFeito = null;
    const baixado = await baixarDoML(caminhoPdf, {
      obterToken: async () => "tok-ml",
      buscar: async (url, opcoes) => {
        pedidoFeito = { url, autorizacao: opcoes?.headers?.Authorization };
        return new Response(new Uint8Array([37, 80, 68, 70]), { status: 200, headers: { "content-type": "application/pdf" } });
      },
    });
    conferir(
      "nf: baixarDoML manda o Bearer",
      [pedidoFeito, baixado.tipoDeConteudo, baixado.bytes.length],
      [{ url: `https://api.mercadolibre.com${caminhoPdf}`, autorizacao: "Bearer tok-ml" }, "application/pdf", 4],
    );
    // A fatura real do ML (medida em 04/11/2026 no pedido 2000019299804380): sem pdf_url/xml_url, com os caminhos e a
    // chave dentro de `attributes`.
    const faturaReal = { ...fx("ml-invoice"), pdf_url: undefined, xml_url: undefined, invoice_key: undefined, attributes: { invoice_key: "43261199999999999999550020000007851000000785", danfe_location: "/users/212386247/invoices/sites/MLB/documents/danfe/555", xml_location: "/users/212386247/invoices/documents/xml/555/authorized" } };
    const nfReal = normalizarPedidoML({ order: fx("ml-order"), billing: null, shipments: [], shipment: null, retorno: null, invoice: faturaReal }).nf;
    conferir("ML: NF real com os caminhos em attributes", [nfReal.urlPdf, nfReal.urlXml, nfReal.chave], [faturaReal.attributes.danfe_location, faturaReal.attributes.xml_location, faturaReal.attributes.invoice_key]);
    const li = criarLojaIntegradaFalsa({
      pedidos: [{ ...fx("li-pedido"), nota_fiscal: "/api/v1/pedido_nf/77" }],
      situacoes: fx("li-situacoes").objects,
      historicos: fx("li-historico").objects,
      etiquetas: fx("li-enviali"),
      notas: [{ id: 77, access_key: "43261100000000000000550010000000881000000881", data: "2026-11-03T10:00:00", enviada: true, numero: "88", serie: "1", url: "https://li.test/nf/77.pdf", url_xml: "https://li.test/nf/77.xml" }],
    });
    const lido = await lerPedidoDaOrigem("LOJA_INTEGRADA", 5001, { li });
    conferir("LI: pedido com pedido_nf le a NF", [lido.nf?.numero, lido.nf?.status, lido.nf?.urlXml, lido.nf?.origem], ["88", "authorized", "https://li.test/nf/77.xml", "LOJA_INTEGRADA"]);
  }

  console.log("\nTelegram");
  {
    const { avisosDevidos, caminhoDoAviso } = await import("../src/lib/telegram/avisos.js");
    const { mensagemDoAviso } = await import("../src/lib/telegram/texto.js");
    const { TIPOS_DE_AVISO, ROTULO_DO_AVISO } = await import("../src/lib/telegram/avisosTipos.js");
    const agora = Date.now();
    const base = { origem: "MERCADO_LIVRE", canal: "MERCADO_LIVRE", atualizadoNaOrigemEm: new Date(agora), statusDaOrigem: "paid", status: "PAGO", enderecoDeEntrega: {}, pagamento: [], envio: {}, historico: [], totalProdutos: 49.7, desconto: 0, freteCobrado: 0, total: 49.7, nomeDoComprador: "ZZ Ped Nicollas" };
    const nova = await prisma.pedidoDeVenda.create({ data: { ...base, idExterno: "ZZ-PED-TG1", numero: "ZZ-PED-TG1", dataDaVenda: new Date(agora - 60 * 60 * 1000) } });
    const velha = await prisma.pedidoDeVenda.create({ data: { ...base, idExterno: "ZZ-PED-TG2", numero: "ZZ-PED-TG2", dataDaVenda: new Date(agora - 3 * 24 * 60 * 60 * 1000) } });
    const parada = await prisma.pedidoDeVenda.create({
      data: { ...base, idExterno: "ZZ-PED-TG3", numero: "ZZ-PED-TG3", status: "AGUARDANDO_PECAS", dataDaVenda: new Date(agora - 2 * 24 * 60 * 60 * 1000), pecas: { falta: true, pecas: [{ sku: "900211", falta: 2, previsao: "12/11" }, { sku: "100101", falta: 0, previsao: null }] } },
    });
    // Vendido ha 5 min e ja "Aguardando pecas": o aviso espera 15 min (22/11/2026), porque nos primeiros minutos o Rise
    // ainda nao viu a copia da venda no Bling e a falta pode ser so a baixa da propria venda.
    const recemParada = await prisma.pedidoDeVenda.create({
      data: { ...base, idExterno: "ZZ-PED-TG4", numero: "ZZ-PED-TG4", status: "AGUARDANDO_PECAS", dataDaVenda: new Date(agora - 5 * 60 * 1000), pecas: { falta: true, pecas: [{ sku: "900211", falta: 1, previsao: null }] } },
    });
    const meus = (lista, ids = [nova.id, velha.id, parada.id]) => lista.filter((a) => ids.some((id) => a.chave.endsWith(`:${id}`)));
    const asParadas = [parada.id, recemParada.id];
    const novas = meus(await avisosDevidos("novaVenda", { agora }));
    conferir("telegram: nova venda de pedido recem lido", novas.map((a) => [a.chave, mensagemDoAviso("novaVenda", a.dados).texto]), [[`nova-venda:${nova.id}`, "Canal de venda: Mercado Livre\nCliente: ZZ Ped Nicollas\nTotal: R$49,70"]]);
    conferir("telegram: venda antiga nao avisa", novas.some((a) => a.chave.endsWith(velha.id)), false);
    const paradas = meus(await avisosDevidos("aguardandoPecas", { agora }), asParadas);
    conferir("telegram: aguardando pecas com a falta no texto (o vendido ha 5 min ainda nao avisa)", paradas.map((a) => mensagemDoAviso("aguardandoPecas", a.dados).texto), ["Pedido ZZ-PED-TG3 aguardando peças\nfalta 2× 900211 (previsão 12/11)"]);
    conferir("telegram: 15 min depois da venda o pedido parado avisa", meus(await avisosDevidos("aguardandoPecas", { agora: agora + 11 * 60 * 1000 }), asParadas).map((a) => a.dados.numero).sort(), ["ZZ-PED-TG3", "ZZ-PED-TG4"]);
    conferir(
      "telegram: o botao abre o pedido",
      [caminhoDoAviso(`nova-venda:${nova.id}:55`), caminhoDoAviso(`aguardando-pecas:${parada.id}:55`), mensagemDoAviso("novaVenda", novas[0].dados).caminho],
      [`/pedidos/${nova.id}`, `/pedidos/${parada.id}`, `/pedidos/${nova.id}`],
    );
    conferir("telegram: os dois tipos na aba Canais", [TIPOS_DE_AVISO.includes("novaVenda"), TIPOS_DE_AVISO.includes("aguardandoPecas"), ROTULO_DO_AVISO.novaVenda, ROTULO_DO_AVISO.aguardandoPecas], [true, true, "Nova venda", "Pedido aguardando peças"]);
  }

  console.log("\nMCP");
  {
    // Pedidos em 2030 (nenhum real cai ali): dois do ML no mesmo dia, um da LI no dia seguinte e um cancelado.
    const mcp = await import("../src/lib/mcp/pedidosDeVenda.js");
    const tudo = { pode: () => true };
    const semCusto = { pode: (id) => id !== "dado.custo" };
    const nada = { pode: () => false };
    const produto = await prisma.produto.create({ data: { sku: "ZZ-PED-MCP", tituloBase: "ZZ Ped Produto MCP" } });
    const base = { atualizadoNaOrigemEm: new Date(), statusDaOrigem: "paid", enderecoDeEntrega: { cidade: "Caxias do Sul", uf: "RS", endereco: "Rua ZZ", numero: "10", cep: "95000-000" }, pagamento: [{ forma: "Pix", tipo: "pix", parcelas: 1, valor: 0 }], envio: { tipo: "me2", transportadora: "Correios", rastreio: "ZZ123BR" }, historico: [], desconto: 0, documentoDoComprador: "123.456.789-09", telefoneDoComprador: "54988990008", emailDoComprador: "zz@zz.test" };
    const criar = (numero, canal, dia, total, frete, status, lucro, itens) =>
      prisma.pedidoDeVenda.create({
        data: {
          ...base,
          origem: canal,
          canal,
          idExterno: numero,
          numero,
          dataDaVenda: new Date(`2030-01-${dia}T15:00:00-03:00`),
          nomeDoComprador: `ZZ Ped Comprador ${numero}`,
          status,
          totalProdutos: total - frete,
          freteCobrado: frete,
          total,
          lucroEstimado: lucro,
          nf: { numero: "901", chave: "4330", emitidaEm: "2030-01-10T15:00:00Z", status: "authorized", urlPdf: "x", urlXml: "y" },
          itens: { create: itens.map((item, ordem) => ({ ordem, produtoId: item.produtoId ?? null, codigoNaOrigem: item.codigo ?? null, titulo: item.titulo, quantidade: item.quantidade, precoUnitario: item.preco, desconto: 0, total: item.preco * item.quantidade, custoUnitarioCongelado: 4 })) },
        },
      });
    await criar("ZZ-PED-M1", "MERCADO_LIVRE", "10", 110, 10, "PAGO", 30, [{ produtoId: produto.id, titulo: "Produto MCP", quantidade: 2, preco: 50 }]);
    await criar("ZZ-PED-M2", "MERCADO_LIVRE", "10", 50, 0, "ENTREGUE", null, [{ codigo: "FORA-DO-RISE", titulo: "Item fora", quantidade: 1, preco: 50 }]);
    await criar("ZZ-PED-M3", "LOJA_INTEGRADA", "11", 40, 0, "ENVIADO", 12, [{ produtoId: produto.id, titulo: "Produto MCP", quantidade: 1, preco: 40 }]);
    await criar("ZZ-PED-M4", "MERCADO_LIVRE", "11", 999, 0, "CANCELADO", 100, [{ produtoId: produto.id, titulo: "Produto MCP", quantidade: 9, preco: 111 }]);
    const periodo = { desde: "2030-01-10", ate: "2030-01-11" };

    const rel = await mcp.relatorioDeVendas(periodo, tudo);
    conferir(
      "MCP relatorio: totais sem os cancelados",
      [rel.pedidos, rel.faturamento, rel.faturamentoProdutos, rel.freteCobrado, rel.ticketMedio, rel.lucro, rel.pedidosSemLucro, rel.cancelados],
      [3, 200, 190, 10, 66.67, 42, 1, { pedidos: 1, valor: 999 }],
    );
    conferir("MCP relatorio: por canal", rel.porCanal.map((c) => [c.canal, c.pedidos, c.faturamento, c.lucro]), [["Mercado Livre", 2, 160, 30], ["Loja Integrada", 1, 40, 12]]);
    conferir("MCP relatorio: por dia no horario de Brasilia", rel.porDia, [{ dia: "2030-01-10", pedidos: 2, faturamento: 160 }, { dia: "2030-01-11", pedidos: 1, faturamento: 40 }]);
    conferir("MCP relatorio: mais vendidos (o fora do Rise pelo codigo)", rel.maisVendidos.map((m) => [m.sku, m.quantidade, m.faturamento]), [["ZZ-PED-MCP", 3, 140], ["FORA-DO-RISE", 1, 50]]);
    conferir("MCP relatorio: filtro de canal", (await mcp.relatorioDeVendas({ ...periodo, canais: ["LOJA_INTEGRADA"] }, tudo)).faturamento, 40);
    const relSemCusto = await mcp.relatorioDeVendas(periodo, semCusto);
    conferir("MCP relatorio sem custo esconde o lucro", [relSemCusto.lucro, relSemCusto.porCanal[0].lucro, relSemCusto.faturamento], ["[restrito]", "[restrito]", 200]);
    conferir("MCP relatorio: periodo invertido recusa", (await mcp.relatorioDeVendas({ desde: "2030-01-11", ate: "2030-01-10" }, tudo).catch((e) => e.message))?.includes("depois"), true);
    conferir("MCP relatorio: sem acesso recusa", (await mcp.relatorioDeVendas(periodo, nada).catch((e) => e.message))?.includes("não pode"), true);

    const lista = await mcp.listarPedidosDeVenda({ ...periodo, limite: 10 }, tudo);
    conferir("MCP lista: do mais novo, com status em texto", [lista.total, lista.pedidos.slice(0, 2).map((p) => p.numero).sort(), lista.pedidos.find((p) => p.numero === "ZZ-PED-M3").statusTexto], [4, ["ZZ-PED-M3", "ZZ-PED-M4"], "Enviado"]);
    conferir("MCP lista: filtro de status", (await mcp.listarPedidosDeVenda({ ...periodo, status: ["CANCELADO"] }, tudo)).pedidos.map((p) => p.numero), ["ZZ-PED-M4"]);
    conferir("MCP lista: busca pelo SKU", (await mcp.listarPedidosDeVenda({ ...periodo, termos: "FORA-DO-RISE" }, tudo)).pedidos.map((p) => p.numero), ["ZZ-PED-M2"]);
    conferir("MCP lista sem custo esconde o lucro", (await mcp.listarPedidosDeVenda(periodo, semCusto)).pedidos[0].lucro, "[restrito]");

    const lido = await mcp.lerPedidoDeVenda({ pedido: "zz-ped-m1" }, tudo);
    conferir(
      "MCP ler: itens, pagamento, envio e NF",
      [lido.numero, lido.canal, lido.itens[0].sku, lido.itens[0].custoUnitario, lido.pagamento[0].forma, lido.envio.rastreio, lido.nf.numero, lido.lucro.estimado],
      ["ZZ-PED-M1", "Mercado Livre", "ZZ-PED-MCP", 4, "Pix", "ZZ123BR", "901", 30],
    );
    conferir("MCP ler: do cliente so o nome e a cidade", [lido.cliente.nome, lido.cliente.cidade, JSON.stringify(lido).includes("123.456.789-09"), JSON.stringify(lido).includes("54988990008"), JSON.stringify(lido).includes("zz@zz.test"), JSON.stringify(lido).includes("Rua ZZ")], ["ZZ Ped Comprador ZZ-PED-M1", "Caxias do Sul (RS)", false, false, false, false]);
    const lidoSemCusto = await mcp.lerPedidoDeVenda({ pedido: "ZZ-PED-M1" }, semCusto);
    conferir("MCP ler sem custo esconde custo e lucro", [lidoSemCusto.itens[0].custoUnitario, lidoSemCusto.lucro], ["[restrito]", "[restrito]"]);
    const { id: idM3 } = await prisma.pedidoDeVenda.findFirst({ where: { numero: "ZZ-PED-M3" }, select: { id: true } });
    const vencimento = new Date("2020-01-15T00:00:00Z");
    await prisma.contaFinanceira.create({ data: { tipo: "RECEBER", origem: "VENDA", grupo: "A_PRAZO", pedidoId: idM3, nomeDaPessoa: "ZZ Ped Conta", descricao: "tel 54988990008", valor: 40, valorBaixado: 15, status: "PARCIAL", vencimento, vencimentoOriginal: vencimento, aviso: { tipo: "vendaCancelada", texto: "Devolver ao cliente", em: "2020-01-16T00:00:00.000Z" } } });
    const contasDaM3 = async (pode) => (await mcp.lerPedidoDeVenda({ pedido: "ZZ-PED-M3" }, { pode })).contasAReceber;
    const [{ conta, ...daConta }, ...outras] = await contasDaM3(() => true);
    conferir("MCP ler: as contas a receber da venda", [/^CR-\d{4,}$/.test(conta), daConta, outras], [true, { parcela: "1/1", valor: 40, falta: 25, vencimento: "2020-01-15", situacao: "Atrasada (parcial)", aviso: "Devolver ao cliente" }, []]);
    conferir("MCP ler: venda sem conta nao ganha nada", "contasAReceber" in lido, false);
    conferir(
      "MCP ler: as contas so para quem ve o Financeiro e as Contas a receber",
      [await contasDaM3((id) => id !== "dado.financeiro"), await contasDaM3((id) => id !== "tela.financeiro.receber")],
      ["[restrito]", "[restrito]"],
    );
    conferir("MCP ler: pedido que nao existe", (await mcp.lerPedidoDeVenda({ pedido: "ZZ-PED-NADA" }, tudo).catch((e) => e.message))?.includes("não encontrado"), true);
    // O numero da venda no Rise (05/12/2026). Um numero alto e fixo: o da sequencia poderia coincidir com o numero de um
    // pedido de verdade do banco do PC (a Loja Integrada numera na mesma faixa).
    const n = 987654321;
    await prisma.pedidoDeVenda.updateMany({ where: { numero: "ZZ-PED-M1" }, data: { numeroDaVenda: n } });
    const lerNumero = async (pedido) => (await mcp.lerPedidoDeVenda({ pedido }, tudo)).numero;
    conferir("MCP: o número da venda nas duas ferramentas", [(await mcp.lerPedidoDeVenda({ pedido: "ZZ-PED-M1" }, tudo)).numeroDaVenda, (await mcp.listarPedidosDeVenda(periodo, tudo)).pedidos.find((p) => p.numero === "ZZ-PED-M1").numeroDaVenda], [n, n]);
    conferir("MCP ler: pelo código da folha, em qualquer caixa e com espaço", [await lerNumero(`PV${n}`), await lerNumero(`pv ${n}`)], ["ZZ-PED-M1", "ZZ-PED-M1"]);
    conferir("MCP ler: só o número acha a venda quando nenhum pedido tem esse número", await lerNumero(String(n)), "ZZ-PED-M1");
    await prisma.pedidoDeVenda.updateMany({ where: { numero: "ZZ-PED-M3" }, data: { blingNumero: String(n) } });
    conferir("MCP ler: o número do canal ou do Bling vence o número da venda de outra", [await lerNumero(String(n)), await lerNumero(`PV${n}`)], ["ZZ-PED-M3", "ZZ-PED-M1"]);
    conferir("MCP ler: código da folha que não existe", await mcp.lerPedidoDeVenda({ pedido: "PV999999999" }, tudo).catch((e) => e.message), "Pedido PV999999999 não encontrado.");
    conferir("MCP lista: busca pelo código da folha", (await mcp.listarPedidosDeVenda({ ...periodo, termos: `PV${n}` }, tudo)).pedidos.map((p) => p.numero), ["ZZ-PED-M1"]);
    conferir("MCP: as descrições falam do número da venda", mcp.FERRAMENTAS_DE_PEDIDOS_DE_VENDA.filter((f) => f.nome !== "relatorioDeVendas").every((f) => /número da venda/.test(f.descricao)), true);
    conferir("MCP: as tres ferramentas na lista", mcp.FERRAMENTAS_DE_PEDIDOS_DE_VENDA.map((f) => f.nome), ["relatorioDeVendas", "listarPedidosDeVenda", "lerPedidoDeVenda"]);
  }

  {
    // Reclamacoes do ML (pedido do dono em 20/11/2026, Opcao 1): a mediacao aberta tira a venda do faturamento e do lucro,
    // vira a situacao "Em mediação" com aviso, e cada reclamacao guarda o motivo (grupo) e se afeta a reputacao.
    console.log("\nReclamações do ML (mediação)");
    const { grupoDoMotivo, lerReclamacoesML, resumoDasReclamacoes, listarReclamacoes } = await import("../src/lib/pedidos/reclamacoesML.js");
    const { foraDoFaturamento } = await import("../src/lib/pedidos/status.js");
    const { avisosDevidos } = await import("../src/lib/telegram/avisos.js");
    const { mensagemDoAviso } = await import("../src/lib/telegram/texto.js");
    conferir("grupo: arrependimento", ["repentant_buyer", "undelivered_repentant_buyer", "repentant_buyer_other"].map((nome) => grupoDoMotivo({ nome })), ["ARREPENDIMENTO", "ARREPENDIMENTO", "ARREPENDIMENTO"]);
    conferir("grupo: problema no produto", ["not_working_item", "different_than_published", "different_item_other", "broken_item", "fake_different"].map((nome) => grupoDoMotivo({ nome, fluxo: "post_purchase_delivered" })), ["PRODUTO", "PRODUTO", "PRODUTO", "PRODUTO", "PRODUTO"]);
    conferir("grupo: entrega, vendedor e outro", [grupoDoMotivo({ nome: "delivered_but_not_receive_package", fluxo: "mediations_undelivered" }), grupoDoMotivo({ nome: "estimated_delivery_out_of_time", fluxo: "mediations_undelivered" }), grupoDoMotivo({ nome: "out_of_stock" }), grupoDoMotivo({ nome: "respondent_unanswered" }), grupoDoMotivo({ nome: "other_cancellation_reason" }), grupoDoMotivo({})], ["ENTREGA", "ENTREGA", "VENDEDOR", "VENDEDOR", "OUTRO", "OUTRO"]);
    conferir("situacao: mediacao aberta vence o Entregue, mas nao o cancelado nem o devolvido", [situacaoDoPedido({ status: "ENTREGUE", statusDoEnvio: "ENTREGUE", emMediacao: true }), situacaoDoPedido({ status: "CANCELADO", statusDoEnvio: "ENTREGUE", emMediacao: true }), situacaoDoPedido({ status: "ENTREGUE", statusDoEnvio: "DEVOLVIDO", emMediacao: true })], ["EM_MEDIACAO", "CANCELADO", "DEVOLVIDO"]);
    conferir("fora do faturamento: cancelado e em mediacao", [foraDoFaturamento({ status: "CANCELADO" }), foraDoFaturamento({ status: "ENTREGUE", emMediacao: true }), foraDoFaturamento({ status: "ENTREGUE", emMediacao: false })], [true, true, false]);

    const agora = new Date();
    const { ml: mlFalso } = falsos();
    const nml = normalizarPedidoML({ order: fx("ml-order"), billing: fx("ml-billing"), shipment: fx("ml-shipment"), custos: fx("ml-shipment-costs"), invoice: fx("ml-invoice") });
    nml.idExterno = nml.numero = "ZZ-PED-RC1";
    const criado = await aplicarPedidoLido(nml, { cliente: mlFalso, agora });
    const haUmaHora = new Date(agora.getTime() - 3600e3).toISOString();
    const estado = {
      claims: [
        { id: "ZZ-PED-RC-9001", resource: "order", resource_id: "ZZ-PED-RC1", status: "opened", type: "mediations", stage: "claim", reason_id: "PDD9939", date_created: haUmaHora, last_updated: haUmaHora, resolution: null },
        { id: "ZZ-PED-RC-9002", resource: "order", resource_id: "ZZ-PED-NAO-EXISTE", status: "closed", type: "returns", stage: "claim", reason_id: "PDD9949", date_created: "2026-10-01T12:00:00.000-04:00", last_updated: "2026-10-05T12:00:00.000-04:00", resolution: { reason: "item_returned" } },
        { id: "ZZ-PED-RC-9003", resource: "shipment", resource_id: "777001", status: "closed", type: "cancel_purchase", stage: "claim", reason_id: "PNR9501", date_created: "2026-10-02T12:00:00.000-04:00", last_updated: "2026-10-02T13:00:00.000-04:00", resolution: { reason: "payment_refunded" } },
      ],
      motivos: { PDD9939: { name: "repentant_buyer", detail: "Não quero mais", flow: "post_purchase_delivered" }, PDD9949: { name: "not_working_item", detail: "Chegou bem", flow: "post_purchase_delivered" }, PNR9501: { name: "undelivered_repentant_buyer", detail: "Me arrependi da compra", flow: "mediations_undelivered" } },
      afeta: { "ZZ-PED-RC-9001": "not_affected", "ZZ-PED-RC-9002": "affected", "ZZ-PED-RC-9003": "not_affected" },
    };
    const resposta = (status, dados) => ({ ok: status < 300, status, dados });
    const mlRec = {
      chamadas: [],
      async get(caminho, params) {
        this.chamadas.push(caminho);
        if (caminho === "/post-purchase/v1/claims/search") {
          const doStatus = estado.claims.filter((c) => c.status === params.status);
          return resposta(200, { paging: { total: doStatus.length }, data: doStatus.slice(Number(params.offset ?? 0), Number(params.offset ?? 0) + Number(params.limit ?? 50)) });
        }
        let partes = caminho.match(/^\/post-purchase\/v1\/claims\/reasons\/(.+)$/);
        if (partes) return estado.motivos[partes[1]] ? resposta(200, estado.motivos[partes[1]]) : resposta(404, {});
        partes = caminho.match(/^\/post-purchase\/v1\/claims\/(.+)\/affects-reputation$/);
        if (partes) return resposta(200, { affects_reputation: estado.afeta[partes[1]], has_incentive: false, due_date: null });
        partes = caminho.match(/^\/post-purchase\/v1\/claims\/([^/]+)$/);
        if (partes) return resposta(200, estado.claims.find((c) => c.id === partes[1]) ?? {});
        if (caminho === "/shipments/777001") return resposta(200, { id: 777001, order_id: "ZZ-PED-RC1" });
        return resposta(404, {});
      },
    };
    const lida = await lerReclamacoesML({ ml: mlRec, agora, prefixo: "ZZ-PED-RC-" });
    const linhas = Object.fromEntries((await prisma.reclamacaoML.findMany({ where: { id: { startsWith: "ZZ-PED-RC-" } } })).map((r) => [r.id, r]));
    conferir("leitura: tres reclamacoes novas", [lida.ok, lida.lidas, lida.novas], [true, 3, 3]);
    conferir("leitura: arrependimento que nao afeta, ligado ao pedido", [linhas["ZZ-PED-RC-9001"].grupo, linhas["ZZ-PED-RC-9001"].afetaReputacao, linhas["ZZ-PED-RC-9001"].pedidoId === criado.id, linhas["ZZ-PED-RC-9001"].status], ["ARREPENDIMENTO", false, true, "opened"]);
    conferir("leitura: problema no produto que afeta, de pedido fora do Rise", [linhas["ZZ-PED-RC-9002"].grupo, linhas["ZZ-PED-RC-9002"].afetaReputacao, linhas["ZZ-PED-RC-9002"].pedidoId, linhas["ZZ-PED-RC-9002"].resolucao], ["PRODUTO", true, null, "item_returned"]);
    conferir("leitura: reclamacao do envio acha o pedido pelo envio", [linhas["ZZ-PED-RC-9003"].pedidoNumero, linhas["ZZ-PED-RC-9003"].pedidoId === criado.id], ["ZZ-PED-RC1", true]);
    const emMediacao = await prisma.pedidoDeVenda.findUnique({ where: { id: criado.id }, select: { emMediacao: true, lucroFechado: true, avisos: true } });
    conferir("pedido: em mediacao, lucro aberto e aviso", [emMediacao.emMediacao, emMediacao.lucroFechado, emMediacao.avisos.includes("emMediacao")], [true, false, true]);
    // A leitura do pedido a cada 5 minutos nao pode fechar o lucro nem apagar o aviso enquanto a mediacao esta aberta.
    await aplicarPedidoLido(nml, { cliente: mlFalso, agora });
    const relido = await prisma.pedidoDeVenda.findUnique({ where: { id: criado.id }, select: { emMediacao: true, lucroFechado: true, avisos: true } });
    conferir("pedido relido: continua em mediacao, com o lucro aberto e o aviso", [relido.emMediacao, relido.lucroFechado, relido.avisos.includes("emMediacao")], [true, false, true]);

    const devidos = (await avisosDevidos("reclamacaoML", { agora: agora.getTime() })).filter((a) => a.chave.includes("ZZ-PED-RC-"));
    conferir("telegram: so a reclamacao aberta ha pouco avisa, com o motivo e a reputacao", [devidos.map((a) => a.chave), mensagemDoAviso("reclamacaoML", devidos[0].dados).texto.includes("Arrependimento"), mensagemDoAviso("reclamacaoML", devidos[0].dados).texto.includes("não afeta")], [[`reclamacao-ml:${criado.id}:ZZ-PED-RC-9001`], true, true]);

    const resumo = await resumoDasReclamacoes({ desde: new Date("2026-09-01T00:00:00Z"), ate: new Date(agora.getTime() + 60e3), prefixo: "ZZ-PED-RC-" });
    conferir("resumo: por grupo, com e sem efeito na reputacao", [resumo.total, resumo.grupos.find((g) => g.grupo === "ARREPENDIMENTO"), resumo.grupos.find((g) => g.grupo === "PRODUTO")], [3, { grupo: "ARREPENDIMENTO", naoAfeta: 2, afeta: 0, semDado: 0, total: 2 }, { grupo: "PRODUTO", naoAfeta: 0, afeta: 1, semDado: 0, total: 1 }]);
    const listadas = await listarReclamacoes({ desde: new Date("2026-09-01T00:00:00Z"), ate: new Date(agora.getTime() + 60e3), prefixo: "ZZ-PED-RC-" });
    conferir("lista: da mais nova para a mais antiga, com o pedido", [listadas.total, listadas.linhas.map((l) => l.id), listadas.linhas[0].pedido?.numero], [3, ["ZZ-PED-RC-9001", "ZZ-PED-RC-9003", "ZZ-PED-RC-9002"], "ZZ-PED-RC1"]);

    // A mediacao fecha: o pedido sai de "Em mediação" e o aviso some; a leitura seguinte do pedido volta a fechar o lucro.
    estado.claims[0] = { ...estado.claims[0], status: "closed", last_updated: new Date(agora.getTime() + 1000).toISOString(), resolution: { reason: "item_returned" } };
    const segunda = await lerReclamacoesML({ ml: mlRec, agora: new Date(agora.getTime() + 2000), prefixo: "ZZ-PED-RC-" });
    const fechado = await prisma.pedidoDeVenda.findUnique({ where: { id: criado.id }, select: { emMediacao: true, avisos: true } });
    const fechada = await prisma.reclamacaoML.findUnique({ where: { id: "ZZ-PED-RC-9001" } });
    conferir("mediacao fechada: pedido sai de Em mediação, aviso some, reclamacao fechada", [segunda.novas, fechado.emMediacao, fechado.avisos.includes("emMediacao"), fechada.status, fechada.resolucao], [0, false, false, "closed", "item_returned"]);
    conferir("telegram: reclamacao fechada nao avisa", (await avisosDevidos("reclamacaoML", { agora: agora.getTime() })).filter((a) => a.chave.includes("ZZ-PED-RC-")), []);
    // Conta que nao responde: nada muda e a rotina diz por que.
    const fora = await lerReclamacoesML({ ml: { get: async () => resposta(500, { message: "erro" }) }, agora, prefixo: "ZZ-PED-RC-" });
    conferir("ML fora do ar: rotina devolve a falha sem lancar", [fora.ok, typeof fora.erro], [false, "string"]);
  }

  {
    // Nota de devolucao do ML (pedido do dono em 20/11/2026): emitir quando o cliente POSTA a devolucao ("muitos produtos nunca
    // chegam"), com o "!" nesse momento. A API do ML nao emite nem mostra a nota de devolucao: a baixa e manual.
    console.log("\nDevoluções do ML e a nota de devolução");
    const { lerReclamacoesML, marcarNotaDeDevolucao, devolucoesDoMes } = await import("../src/lib/pedidos/reclamacoesML.js");
    const { situacaoDaNota, situacaoDaChegada } = await import("../src/lib/pedidos/reclamacoesTextos.js");
    const { avisosDevidos } = await import("../src/lib/telegram/avisos.js");
    const { mensagemDoAviso } = await import("../src/lib/telegram/texto.js");
    conferir(
      "nota: aguardando postagem, falta, emitida, nao postada",
      [situacaoDaNota({ status: "label_generated" }), situacaoDaNota({ status: "pending" }), situacaoDaNota({ status: "shipped" }), situacaoDaNota({ status: "not_delivered" }), situacaoDaNota({ status: "delivered", notaEm: new Date() }), situacaoDaNota({ status: "cancelled" }), situacaoDaNota({ status: "expired" }), situacaoDaNota({ status: null })],
      ["AGUARDANDO_POSTAGEM", "AGUARDANDO_POSTAGEM", "FALTA_NOTA", "FALTA_NOTA", "NOTA_EMITIDA", "NAO_POSTADA", "NAO_POSTADA", null],
    );
    conferir("chegada: a caminho, chegou, nao chegou", [situacaoDaChegada("shipped"), situacaoDaChegada("pending_delivered"), situacaoDaChegada("delivered"), situacaoDaChegada("not_delivered"), situacaoDaChegada("label_generated")], ["A_CAMINHO", "A_CAMINHO", "CHEGOU", "NAO_CHEGOU", null]);

    const agora = new Date();
    const { ml: mlFalso } = falsos();
    const nml = normalizarPedidoML({ order: fx("ml-order"), billing: fx("ml-billing"), shipment: fx("ml-shipment"), custos: fx("ml-shipment-costs"), invoice: fx("ml-invoice") });
    nml.idExterno = nml.numero = "ZZ-PED-DV1";
    const criado = await aplicarPedidoLido(nml, { cliente: mlFalso, agora });
    const haUmaHora = new Date(agora.getTime() - 3600e3).toISOString();
    const postada = new Date(agora.getTime() - 1800e3).toISOString();
    const estado = {
      claims: [
        { id: "ZZ-PED-DV-9101", resource: "order", resource_id: "ZZ-PED-DV1", status: "opened", type: "mediations", stage: "claim", reason_id: "PDD9939", date_created: haUmaHora, last_updated: haUmaHora, resolution: null },
        { id: "ZZ-PED-DV-9102", resource: "order", resource_id: "ZZ-PED-NAO-EXISTE", status: "closed", type: "cancel_purchase", stage: "claim", reason_id: "PDD9939", date_created: haUmaHora, last_updated: haUmaHora, resolution: { reason: "payment_refunded" } },
      ],
      devolucoes: { "ZZ-PED-DV-9101": { status: "label_generated", subtype: "return_total", status_money: "retained", refund_at: "shipped", shipments: [{ shipment_id: 880001, status: "pending", type: "return" }] } },
      envios: { 880001: { status: "pending", status_history: { date_shipped: null, date_delivered: null } } },
    };
    const resposta = (status, dados) => ({ ok: status < 300, status, dados });
    const mlDev = {
      chamadas: [],
      async get(caminho, params) {
        this.chamadas.push(caminho);
        if (caminho === "/post-purchase/v1/claims/search") return resposta(200, { paging: {}, data: estado.claims.filter((c) => c.status === params.status) });
        if (caminho.startsWith("/post-purchase/v1/claims/reasons/")) return resposta(200, { name: "repentant_buyer", detail: "Não quero mais", flow: "post_purchase_delivered" });
        if (caminho.endsWith("/affects-reputation")) return resposta(200, { affects_reputation: "not_affected" });
        let partes = caminho.match(/^\/post-purchase\/v2\/claims\/([^/]+)\/returns$/);
        if (partes) return estado.devolucoes[partes[1]] ? resposta(200, estado.devolucoes[partes[1]]) : resposta(404, { message: "not found" });
        partes = caminho.match(/^\/post-purchase\/v1\/claims\/([^/]+)$/);
        if (partes) return resposta(200, estado.claims.find((c) => c.id === partes[1]) ?? {});
        partes = caminho.match(/^\/shipments\/(\d+)$/);
        if (partes && estado.envios[partes[1]]) return resposta(200, estado.envios[partes[1]]);
        return resposta(404, {});
      },
    };
    const linhaDV = () => prisma.reclamacaoML.findUnique({ where: { id: "ZZ-PED-DV-9101" } });
    const pedidoDV = () => prisma.pedidoDeVenda.findUnique({ where: { id: criado.id }, select: { notaDeDevolucao: true, avisos: true } });

    await lerReclamacoesML({ ml: mlDev, agora, prefixo: "ZZ-PED-DV-" });
    let linha = await linhaDV();
    let pedido = await pedidoDV();
    conferir("etiqueta gerada: guarda a devolucao, sem o aviso da nota", [linha.devolucaoStatus, linha.devolucaoPostadaEm, pedido.notaDeDevolucao, pedido.avisos.includes("notaDeDevolucao")], ["label_generated", null, null, false]);
    const semDevolucao = await prisma.reclamacaoML.findUnique({ where: { id: "ZZ-PED-DV-9102" } });
    conferir("reclamacao sem devolucao: lida uma vez e marcada", [semDevolucao.devolucaoStatus, semDevolucao.devolucaoLidaEm !== null], [null, true]);

    // O cliente postou: a reclamacao nao mudou (o ML nem sempre mexe no last_updated), mas a devolucao em aberto e relida.
    estado.devolucoes["ZZ-PED-DV-9101"] = { ...estado.devolucoes["ZZ-PED-DV-9101"], status: "shipped", shipments: [{ shipment_id: 880001, status: "shipped", type: "return" }] };
    estado.envios[880001] = { status: "shipped", status_history: { date_shipped: postada, date_delivered: null } };
    mlDev.chamadas = [];
    await lerReclamacoesML({ ml: mlDev, agora: new Date(agora.getTime() + 1000), prefixo: "ZZ-PED-DV-" });
    linha = await linhaDV();
    pedido = await pedidoDV();
    conferir("postada: data do envio de volta, falta a nota e o aviso no pedido", [linha.devolucaoStatus, linha.devolucaoPostadaEm?.toISOString(), pedido.notaDeDevolucao, pedido.avisos.includes("notaDeDevolucao")], ["shipped", new Date(postada).toISOString(), "FALTA", true]);
    conferir("a reclamacao sem devolucao nao e relida", mlDev.chamadas.includes("/post-purchase/v2/claims/ZZ-PED-DV-9102/returns"), false);
    await aplicarPedidoLido({ ...nml, devolucao: { entregueEm: agora, custoDoRetorno: 0 }, nf: { ...nml.nf, status: "authorized" } }, { cliente: mlFalso, agora });
    pedido = await pedidoDV();
    conferir("pedido relido e devolvido: fica o aviso da nota de devolucao, sem o de cancelar a NF", [pedido.avisos.includes("notaDeDevolucao"), pedido.avisos.includes("nfACancelar")], [true, false]);
    const devidos = (await avisosDevidos("notaDevolucao", { agora: agora.getTime() })).filter((a) => a.chave.includes("ZZ-PED-DV-"));
    conferir("telegram: a devolucao postada avisa uma vez, com o pedido", [devidos.map((a) => a.chave), mensagemDoAviso("notaDevolucao", devidos[0]?.dados ?? {}).texto.includes("ZZ-PED-DV1"), mensagemDoAviso("notaDevolucao", devidos[0]?.dados ?? {}).caminho], [[`nota-devolucao:${criado.id}:ZZ-PED-DV-9101`], true, `/pedidos/${criado.id}`]);

    const marcada = await marcarNotaDeDevolucao({ reclamacaoId: "ZZ-PED-DV-9101", numero: " 912 ", por: "zz-teste", agora });
    linha = await linhaDV();
    pedido = await pedidoDV();
    conferir("nota emitida: guarda numero e quem marcou, o aviso sai", [marcada.ok, linha.notaDevolucaoNumero, linha.notaDevolucaoPor, pedido.notaDeDevolucao, pedido.avisos.includes("notaDeDevolucao")], [true, "912", "zz-teste", "EMITIDA", false]);
    conferir("telegram: nota emitida nao avisa", (await avisosDevidos("notaDevolucao", { agora: agora.getTime() })).filter((a) => a.chave.includes("ZZ-PED-DV-")), []);
    await aplicarPedidoLido({ ...nml, devolucao: { entregueEm: agora, custoDoRetorno: 0 }, nf: { ...nml.nf, status: "authorized" } }, { cliente: mlFalso, agora });
    pedido = await pedidoDV();
    conferir("pedido relido com a nota emitida: nenhum dos dois avisos", [pedido.avisos.includes("notaDeDevolucao"), pedido.avisos.includes("nfACancelar")], [false, false]);

    // Chegou: a data de entrega vem do envio de volta.
    estado.devolucoes["ZZ-PED-DV-9101"] = { ...estado.devolucoes["ZZ-PED-DV-9101"], status: "delivered", shipments: [{ shipment_id: 880001, status: "delivered", type: "return" }] };
    estado.envios[880001] = { status: "delivered", status_history: { date_shipped: postada, date_delivered: agora.toISOString() } };
    await lerReclamacoesML({ ml: mlDev, agora: new Date(agora.getTime() + 2000), prefixo: "ZZ-PED-DV-" });
    linha = await linhaDV();
    conferir("chegou: data da entrega e a nota continua emitida", [linha.devolucaoStatus, linha.devolucaoEntregueEm?.toISOString(), linha.notaDevolucaoNumero], ["delivered", agora.toISOString(), "912"]);

    const mes = await devolucoesDoMes({ mes: new Date(postada).toISOString().slice(0, 7), prefixo: "ZZ-PED-DV-" });
    conferir("lista do mes: pedido, valor, nota de venda e de devolucao", [mes.ok, mes.linhas?.length, mes.linhas?.[0]?.pedidoNumero, mes.linhas?.[0]?.valor > 0, mes.linhas?.[0]?.nota, mes.linhas?.[0]?.notaNumero, mes.linhas?.[0]?.chegada], [true, 1, "ZZ-PED-DV1", true, "NOTA_EMITIDA", "912", "CHEGOU"]);
    const csv = mes.csv ?? "";
    conferir("lista do mes em CSV: cabecalho e a linha com ;", [csv.split("\n")[0].startsWith("Postada em;Pedido;"), csv.includes("ZZ-PED-DV1"), csv.includes(";912;")], [true, true, true]);
    conferir("lista do mes: mes invalido recusa", (await devolucoesDoMes({ mes: "2026-13" })).ok, false);

    await marcarNotaDeDevolucao({ reclamacaoId: "ZZ-PED-DV-9101", emitida: false, por: "zz-teste", agora });
    conferir("desfazer: volta a faltar a nota", [(await linhaDV()).notaDevolucaoEm, (await pedidoDV()).notaDeDevolucao, (await pedidoDV()).avisos.includes("notaDeDevolucao")], [null, "FALTA", true]);
    const { listarReclamacoes: listarDV, resumoDasReclamacoes: resumoDV } = await import("../src/lib/pedidos/reclamacoesML.js");
    const faltando = await listarDV({ prefixo: "ZZ-PED-DV-", nota: "falta" });
    conferir("filtro: falta a nota, com a devolucao na linha", [faltando.total, faltando.linhas[0]?.devolucao?.nota, faltando.linhas[0]?.devolucao?.chegada, (await listarDV({ prefixo: "ZZ-PED-DV-", nota: "emitida" })).total], [1, "FALTA_NOTA", "CHEGOU", 0]);
    conferir("resumo: quantas faltam a nota e quantas foram emitidas", [(await resumoDV({ prefixo: "ZZ-PED-DV-" })).faltaNota, (await resumoDV({ prefixo: "ZZ-PED-DV-" })).notaEmitida], [1, 0]);
    conferir("marcar reclamacao que nao existe recusa", (await marcarNotaDeDevolucao({ reclamacaoId: "ZZ-PED-DV-0000", numero: "1", por: "zz", agora })).ok, false);

    // A nota de retorno em qualquer canal (pedido do dono em 26/12/2026), pelo icone da nota.
    console.log("\nNota de retorno");
    const { conferirNotaDeRetorno, lerXmlDoRetorno, valorDaNotaDeVenda } = await import("../src/lib/pedidos/notaDeRetornoRegras.js");
    const { salvarNotaDeRetorno, desfazerNotaDeRetorno, lerVendaDoRetorno, prepararNotaDeRetorno } = await import("../src/lib/pedidos/notaDeRetorno.js");
    const { marcarNotasDeDevolucao } = await import("../src/lib/pedidos/reclamacoesML.js");
    const { impostoDoMes } = await import("../src/lib/financeiro/pagar/imposto.js");
    const regra = (dados) => conferirNotaDeRetorno(dados, { nf: { emitidaEm: "2026-12-02T02:00:00.000Z" }, valorDaVenda: 100, hoje: "2026-12-26" });
    conferir("regra: sem numero e so a devolucao, o resto nem e olhado", regra({ numero: " ", data: "x", valor: -1 }), { ok: true, dados: { numero: null, emitidaEm: null, valor: null } });
    conferir("regra: com numero pede data e valor", Object.keys(regra({ numero: "9" }).erros), ["data", "valor"]);
    conferir("regra: nota de 01/12 em Sao Paulo aceita 01/12 e recusa 30/11 e o futuro", ["2026-12-01", "2026-11-30", "2026-12-27"].map((data) => regra({ numero: "9", data, valor: 40 }).ok), [true, false, false]);
    conferir("regra: valor parcial vale, zero e acima da venda nao", [40, 100, 0, 100.01].map((valor) => regra({ numero: "9", data: "2026-12-10", valor }).ok), [true, true, false, false]);
    conferir("valor da nota: o da nota; sem ele, o total menos os servicos", [valorDaNotaDeVenda({ nf: { valor: 80 }, total: 100 }), valorDaNotaDeVenda({ nf: {}, total: 100, itens: [{ custoOrigem: "servico", total: 30.1 }, { custoOrigem: "produto", total: 69.9 }] })], [80, 69.9]);
    const xmlDe = (chave, numero = "77", valor = "25.50") => `<?xml version="1.0"?><nfeProc><NFe><infNFe Id="NFe${chave}"><ide><serie>1</serie><nNF>${numero}</nNF><dhEmi>2031-03-05T23:30:00-03:00</dhEmi></ide><emit><CNPJ>1</CNPJ></emit><total><ICMSTot><vNF>${valor}</vNF></ICMSTot></total></infNFe></NFe></nfeProc>`;
    const [CHAVE_DA_VENDA, CHAVE_DO_RETORNO] = ["1".repeat(44), "2".repeat(44)];
    conferir("xml: preenche numero, dia de Sao Paulo e valor", lerXmlDoRetorno(xmlDe(CHAVE_DO_RETORNO)).nota, { numero: "77", data: "2031-03-05", valor: 25.5, chave: CHAVE_DO_RETORNO });
    conferir("xml: o da propria venda e um arquivo qualquer sao recusados", [lerXmlDoRetorno(xmlDe(CHAVE_DA_VENDA), { chaveDaVenda: CHAVE_DA_VENDA }).ok, lerXmlDoRetorno("oi").ok], [false, false]);

    const idDaVenda = "ZZ-PED-RET-1";
    const novaVenda = (id, nf) => prisma.pedidoDeVenda.create({ data: { id, origem: "BLING", canal: "BLING", idExterno: id, numero: id, dataDaVenda: new Date("2019-03-05T15:00:00Z"), atualizadoNaOrigemEm: new Date("2019-03-05T15:00:00Z"), status: "ENTREGUE", statusDaOrigem: "x", enderecoDeEntrega: {}, pagamento: {}, envio: {}, historico: [], desconto: 0, freteCobrado: 0, totalProdutos: 100, total: 100, nf } });
    await prisma.pedidoDeVenda.deleteMany({ where: { id: { startsWith: "ZZ-PED-RET-" } } });
    // Meses de 2019: nenhuma venda de verdade entra na soma.
    await novaVenda(idDaVenda, { status: "emitida_danfe", numero: "70", chave: CHAVE_DA_VENDA, emitidaEm: "2019-03-10T15:00:00.000Z" });
    await novaVenda("ZZ-PED-RET-2", { status: "authorized", numero: "71", valor: 60, emitidaEm: "2019-04-01T02:00:00.000Z" }); // 31/03 em Sao Paulo
    await novaVenda("ZZ-PED-RET-3", { status: "cancelada", numero: "72", emitidaEm: "2019-03-11T15:00:00.000Z" });
    const agoraNaVenda = async () => {
      const v = await lerVendaDoRetorno(idDaVenda);
      const { avisos } = await prisma.pedidoDeVenda.findUnique({ where: { id: idDaVenda }, select: { avisos: true } });
      return [v.retorno?.estado ?? null, v.retorno?.numero ?? null, v.retorno?.valor ?? null, avisos.includes("notaDeDevolucao")];
    };
    conferir("nota cancelada nao tem retorno", (await salvarNotaDeRetorno("ZZ-PED-RET-3", {})).ok, false);
    conferir("sem numero: falta a nota, com o aviso", [(await salvarNotaDeRetorno(idDaVenda, {}, { por: "zz" })).ok, ...(await agoraNaVenda())], [true, "FALTA", null, null, true]);
    conferir("marcar a falta duas vezes recusa", (await prepararNotaDeRetorno(idDaVenda, {})).ok, false);
    await marcarNotasDeDevolucao();
    conferir("a rotina das reclamacoes nao apaga a falta marcada a mao", (await agoraNaVenda())[0], "FALTA");
    conferir("xml de outro numero recusa", (await salvarNotaDeRetorno(idDaVenda, { numero: "78", data: "2019-04-20", valor: 25.5, xml: xmlDe(CHAVE_DO_RETORNO) })).ok, false);
    conferir("com a nota: emitida, sem o aviso", [(await salvarNotaDeRetorno(idDaVenda, { numero: "77", data: "2019-04-20", valor: 25.5, xml: xmlDe(CHAVE_DO_RETORNO), nomeDoXml: "r.xml" }, { por: "zz" })).ok, ...(await agoraNaVenda())], [true, "EMITIDA", "77", 25.5, false]);
    const marco = await impostoDoMes({ mes: "2019-03" });
    const abril = await impostoDoMes({ mes: "2019-04", aliquota: 0.1 });
    conferir("imposto de marco: as duas autorizadas (a das 23h de 31/03 tambem), 6%", [marco.quantasVendas, marco.peloTotalDaVenda, marco.vendas, marco.base, marco.imposto, marco.vencimento], [2, 1, 160, 160, 9.6, "2019-04-20"]);
    conferir("imposto de abril: o retorno e do mes dele, e a base nao fica negativa", [abril.quantasVendas, abril.totalDosRetornos, abril.base, abril.imposto], [0, 25.5, 0, 0]);
    await salvarNotaDeRetorno(idDaVenda, { numero: "77", data: "2019-03-20", valor: 25.5 });
    const comRetorno = await impostoDoMes({ mes: "2019-03" });
    conferir("editar a data muda o mes do desconto e mantem o XML", [comRetorno.base, comRetorno.imposto, (await lerVendaDoRetorno(idDaVenda)).retorno.nomeDoXml], [134.5, 8.07, "r.xml"]);
    conferir("mes invalido recusa", (await impostoDoMes({ mes: "2019-13" })).ok, false);
    await desfazerNotaDeRetorno(idDaVenda);
    conferir("desfazer: volta a faltar", await agoraNaVenda(), ["FALTA", null, null, true]);
    await desfazerNotaDeRetorno(idDaVenda);
    conferir("desfazer de novo: a venda fica sem devolucao; mais um recusa", [...(await agoraNaVenda()), (await desfazerNotaDeRetorno(idDaVenda)).ok], [null, null, null, false, false]);
    await prisma.pedidoDeVenda.deleteMany({ where: { id: { startsWith: "ZZ-PED-RET-" } } });

    // No ML a mesma nota: registrar na venda fecha a devolucao postada, e desfazer volta a faltar.
    const totalDV = (await lerVendaDoRetorno(criado.id)).valorDaNota;
    const doML = await salvarNotaDeRetorno(criado.id, { numero: "913", data: agora.toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" }), valor: totalDV }, { por: "zz" });
    conferir("ML: a nota da venda marca a reclamacao", [doML.ok, (await linhaDV()).notaDevolucaoNumero, (await pedidoDV()).notaDeDevolucao], [true, "913", "EMITIDA"]);
    await desfazerNotaDeRetorno(criado.id);
    await desfazerNotaDeRetorno(criado.id);
    conferir("ML: desfeita, a falta continua (a devolucao foi postada) e nao se desfaz", [(await linhaDV()).notaDevolucaoEm, (await pedidoDV()).notaDeDevolucao, (await desfazerNotaDeRetorno(criado.id)).ok], [null, "FALTA", false]);
  }

  {
    // Metricas de faturamento (pedido do dono em 25/11/2026): o painel nasce no mes atual e tem Mes anterior, Mes atual e datas.
    console.log("\nPeríodo das métricas de faturamento");
    const { periodoDoMes, diasDoPeriodo, conferirPeriodo } = await import("../src/lib/pedidos/periodoDasMetricas.js");
    conferir("mes atual: do dia 1 ate hoje", periodoDoMes("2026-11-25", 0), { desde: "2026-11-01", ate: "2026-11-25" });
    conferir("mes anterior: o mes inteiro", [periodoDoMes("2026-11-25", -1), periodoDoMes("2026-01-10", -1), periodoDoMes("2026-03-31", -1), periodoDoMes("2028-03-15", -1)], [{ desde: "2026-10-01", ate: "2026-10-31" }, { desde: "2025-12-01", ate: "2025-12-31" }, { desde: "2026-02-01", ate: "2026-02-28" }, { desde: "2028-02-01", ate: "2028-02-29" }]);
    conferir("dias: as duas pontas, o futuro nao conta", [diasDoPeriodo("2026-11-01", "2026-11-25", "2026-11-25"), diasDoPeriodo("2026-11-20", "2026-11-30", "2026-11-25"), diasDoPeriodo("2026-10-01", "2026-10-31", "2026-11-25")], [25, 6, 31]);
    conferir(
      "periodo: aceita o certo, recusa data invalida, invertida e mais de 1 ano",
      [conferirPeriodo({ desde: "2026-11-01", ate: "2026-11-25" }).ok, conferirPeriodo({ desde: "2026-13-01", ate: "2026-11-25" }).ok, conferirPeriodo({ desde: "2026-11-26", ate: "2026-11-25" }).ok, conferirPeriodo({ desde: "2024-01-01", ate: "2026-11-25" }).ok, conferirPeriodo({ desde: "x", ate: null }).ok],
      [true, false, false, false, false],
    );
  }

  {
    // Cartao MercadoLider (pedido do dono em 03/12/2026): janela da meta, soma, previsao e reputacao, regras puras.
    console.log("\nMercadoLíder");
    const ml = await import("../src/lib/pedidos/mercadoLider.js");
    conferir("janela de 3 meses: o dia seguinte, 3 meses antes", [ml.inicioDaJanela("2026-12-03", 3), ml.inicioDaJanela("2026-05-31", 3), ml.inicioDaJanela("2026-03-01", 1)], ["2026-09-04", "2026-03-01", "2026-02-02"]);
    conferir("dia de Sao Paulo de um instante do ML (-04:00)", [ml.diaEmSaoPaulo("2026-11-29T22:30:00.000-04:00"), ml.diaEmSaoPaulo("2026-11-29T14:12:00.000-04:00")], ["2026-11-29", "2026-11-29"]);
    const meta = { ...ml.META_PADRAO, faturamento: 1000, vendas: 10, meses: 1 };
    const vendas = [
      { dia: "2026-11-02", valor: 100, cancelada: false }, // fora da janela (04/11 a 03/12)
      { dia: "2026-11-10", valor: 300, cancelada: false },
      { dia: "2026-11-20", valor: 999, cancelada: true }, // cancelada nao conta
      { dia: "2026-12-01", valor: 300, cancelada: false },
      { dia: "2026-12-04", valor: 500, cancelada: false }, // depois de hoje nao conta
    ];
    const resumo = ml.resumirVendas(vendas, "2026-12-03", meta);
    conferir("soma: so a janela, sem cancelada e sem o futuro", [resumo.desde, resumo.faturamento, resumo.vendas, resumo.ritmo.faturamento30, resumo.ritmo.vendas30], ["2026-11-04", 600, 2, 600, 2]);
    // Ritmo de R$20 e 1/15 venda por dia: a janela de 1 mes nunca fecha R$1.000 e 10 vendas (no maximo R$600 e 2 vendas).
    const previsao = ml.preverMeta(resumo, meta);
    conferir("previsao: nao chega no ritmo; quanto por mes", [previsao.jaAtingiu, previsao.data, previsao.porMes], [false, null, 1000]);
    // Meta de R$660 e 2 vendas: 04/12 soma 600 + 20 = 620; o 1o dia com 600 + 20k >= 660 e k = 3, 06/12 (o 10/11 ainda conta).
    const perto = ml.preverMeta(resumo, { ...meta, faturamento: 660, vendas: 2 });
    conferir("previsao: o primeiro dia em que a janela fecha a meta", perto.data, "2026-12-06");
    conferir("previsao: ja atingida", ml.preverMeta(resumo, { ...meta, faturamento: 500, vendas: 2 }).jaAtingiu, true);
    const reputacao = { level_id: "5_green", power_seller_status: null, metrics: { claims: { rate: 0.0031, value: 1 }, cancellations: { rate: 0.0063, value: 2 }, delayed_handling_time: { rate: 0.0079, value: 2 } } };
    conferir("reputacao: taxas contra os limites", ml.avaliarReputacao(reputacao, ml.META_PADRAO).map((l) => [l.id, l.ok]), [["reclamacoes", true], ["cancelamentos", false], ["atrasos", true]]);
    conferir("nivel: cor e MercadoLider", [ml.nivelDaReputacao(reputacao), ml.nivelDaReputacao({ level_id: "5_green", power_seller_status: "gold" }).lider], [{ cor: "green", texto: "Verde", lider: null }, "MercadoLíder Gold"]);
    conferir(
      "meta: aceita texto com virgula, recusa fora da faixa, o estragado volta ao padrao",
      [ml.conferirMeta({ faturamento: "37.000,50", vendas: "230", meses: "3" }).meta?.faturamento, ml.conferirMeta({ meses: 13 }).ok, ml.conferirMeta({ cancelamentos: 2 }).ok, ml.metaGravada({ faturamento: 50000, vendas: -1 })],
      [37000.5, false, false, { ...ml.META_PADRAO, faturamento: 50000 }],
    );
  }

  // -------------------------------------------------------------------------
  // Insumos (04/12/2026): a venda postada pela loja gasta uma etiqueta 10x15
  // -------------------------------------------------------------------------
  {
    console.log("\nInsumos: a etiqueta 10x15 da venda postada");
    const { ml: mlFalso } = falsos();
    const agora = new Date();
    const etiqueta = await prisma.produto.create({ data: { sku: "ZZ-PED-E10", tituloBase: "ZZ Ped Etiqueta 10x15", insumo: true, insumoTipo: "ETIQUETA_DE_ENVIO", insumoDesde: new Date("2026-11-01T00:00:00Z"), estoque: 20 } });
    const saldo = async () => (await prisma.produto.findUnique({ where: { id: etiqueta.id }, select: { estoque: true } })).estoque;
    const lido = (id, envio) => {
      const n = normalizarPedidoML({ order: fx("ml-order"), billing: fx("ml-billing"), shipment: { ...fx("ml-shipment"), ...envio }, custos: fx("ml-shipment-costs"), invoice: fx("ml-invoice") });
      n.idExterno = n.numero = id;
      return n;
    };
    const aPostar = await aplicarPedidoLido(lido("ZZ-PED-INS-1", { status: "ready_to_ship", substatus: "ready_to_print" }), { cliente: mlFalso, agora });
    conferir("insumo: venda a postar nao gasta etiqueta", await saldo(), 20);
    const postado = await aplicarPedidoLido(lido("ZZ-PED-INS-1", { status: "shipped" }), { cliente: mlFalso, agora });
    const consumo = await prisma.consumoDeInsumo.findUnique({ where: { chave: `pedido:${aPostar.id}:etiqueta` }, select: { sku: true, baixado: true, origem: true } });
    conferir("insumo: venda postada gasta 1 etiqueta, pela chave do pedido", [await saldo(), consumo], [19, { sku: "ZZ-PED-E10", baixado: 1, origem: "venda" }]);
    await aplicarPedidoLido(lido("ZZ-PED-INS-1", { status: "delivered" }), { cliente: mlFalso, agora });
    conferir("insumo: a mesma venda relida nao gasta outra", await saldo(), 19);
    conferir("insumo: o que a leitura devolve nao mudou", [Object.keys(aPostar).sort(), Object.keys(postado).sort()], [["avisos", "criado", "id", "status"], ["avisos", "criado", "id", "status"]]);
    await aplicarPedidoLido(lido("ZZ-PED-INS-2", { status: "shipped", logistic_type: "fulfillment" }), { cliente: mlFalso, agora });
    conferir("insumo: venda do Full nao gasta etiqueta", await saldo(), 19);
    const movimento = await prisma.movimentoEstoque.findFirst({ where: { produtoId: etiqueta.id }, orderBy: { criadoEm: "desc" }, select: { quantidade: true, enviadoAoBlingEm: true } });
    conferir("insumo: a baixa nunca vai ao Bling", [movimento?.quantidade, movimento?.enviadoAoBlingEm !== null], [1, true]);
  }

  console.log("\nId do comprador do ML nos clientes que ja existem (script clientes-comprador-ml)");
  {
    const { preencherCompradoresML } = await import("../src/lib/pedidos/compradorML.js");
    const { spawnSync } = await import("node:child_process");
    const ml = criarMLFalso({ pedidos: [] });
    const pedidoDoMl = (id, comprador) => ml.pedidos.set(id, { ...fx("ml-order"), id, buyer: comprador === undefined ? { id: 1 } : comprador });
    const cliente = (nome, documento) => prisma.cliente.create({ data: { nome: `ZZ Ped ${nome}`, documento, tipoPessoa: "FISICA" }, select: { id: true } });
    const venda = (clienteId, idExterno, origem = "MERCADO_LIVRE") =>
      prisma.pedidoDeVenda.create({
        data: { origem, canal: origem, idExterno, numero: `ZZ-PED-BF-${idExterno}`, clienteId, dataDaVenda: new Date(), atualizadoNaOrigemEm: new Date(), statusDaOrigem: "paid", status: "PAGO", enderecoDeEntrega: {}, pagamento: [], envio: {}, historico: [], totalProdutos: 1, desconto: 0, freteCobrado: 0, total: 1 },
      });
    const a = await cliente("BF A", null);
    const b = await cliente("BF B", null);
    const c = await cliente("BF C", null);
    const d = await cliente("BF D (ja tem)", null);
    const e = await cliente("BF E (so LI)", null);
    const f = await cliente("BF F (pedido sumiu)", null);
    await venda(a.id, "7770001");
    await venda(b.id, "7770002");
    await venda(c.id, "7770003");
    await venda(d.id, "7770004");
    await venda(e.id, "7770005", "LOJA_INTEGRADA");
    await venda(f.id, "7770006");
    await prisma.cliente.update({ where: { id: d.id }, data: { mlCompradorId: "9100000004" } });
    pedidoDoMl(7770001, { id: 9100000001 });
    pedidoDoMl(7770002, { id: 9100000002 });
    // A e C sao o mesmo comprador do ML em dois cadastros: o id e unico, os dois ficam de fora.
    pedidoDoMl(7770003, { id: 9100000001 });
    pedidoDoMl(7770004, { id: 9100000004 });
    const idDe = async (cl) => (await prisma.cliente.findUnique({ where: { id: cl.id } })).mlCompradorId;
    // So os clientes do teste: o banco do PC tem clientes de verdade com pedido do ML e sem id.
    const clienteIds = [a.id, b.id, c.id, d.id, e.id, f.id];
    const gets = [];
    const mlLido = { get: (rota, params) => (gets.push(rota), ml.get(rota, params)) };

    const simulado = await preencherCompradoresML({ ml: mlLido, simular: true, esperaMs: 0, clienteIds });
    conferir("simular: nao grava nada", [await idDe(a), await idDe(b), await idDe(c)], [null, null, null]);
    conferir("simular: so le pedidos do ML, de clientes sem id", [...new Set(gets)].sort(), ["/orders/7770001", "/orders/7770002", "/orders/7770003", "/orders/7770006"]);
    conferir("simular: B seria preenchido, A e C em conflito, F sem id", [simulado.preenchidos.map((x) => x.mlCompradorId), simulado.conflitos.map((x) => [x.mlCompradorId, x.clientes.length]), simulado.semId.map((x) => x.clienteId)], [["9100000002"], [["9100000001", 2]], [f.id]]);

    const gravado = await preencherCompradoresML({ ml: mlLido, simular: false, esperaMs: 0, clienteIds });
    conferir("confirmo: grava so o que nao conflita", [await idDe(a), await idDe(b), await idDe(c), await idDe(d), await idDe(e), await idDe(f)], [null, "9100000002", null, "9100000004", null, null]);
    conferir("confirmo: mesmo resultado da simulacao", gravado.preenchidos.map((x) => x.clienteId), [b.id]);
    pedidoDoMl(7770001, { id: 9100000002 });
    const repetida = await preencherCompradoresML({ ml: mlLido, simular: false, esperaMs: 0, clienteIds });
    conferir("id que ja e de outro cliente fica de fora e nada e sobrescrito", [repetida.conflitos.map((x) => x.motivo), await idDe(a), await idDe(b)], [["o id já é de outro cliente"], null, "9100000002"]);
    conferir("o cliente com pedido so da LI nunca entra", simulado.candidatos, 4);

    // Sem flag o script mostra o uso e sai com 1, antes de abrir banco ou ML.
    const semFlag = spawnSync(process.execPath, ["scripts/clientes-comprador-ml.js"], { encoding: "utf8" });
    conferir("script sem flag: uso e codigo 1", [semFlag.status, /--simular \| --confirmo/.test(semFlag.stderr)], [1, true]);
  }

  // -------------------------------------------------------------------------
  // Pos-venda (04/12/2026, etapa 4): reclamacao da Loja 4hobby (vendas do Bling e da Loja Integrada)
  // -------------------------------------------------------------------------
  console.log("\nPós-venda: reclamação da Loja 4hobby");
  {
    const rl = await import("../src/lib/posVenda/reclamacoesLoja.js");
    const { reclamacoesDoCliente } = await import("../src/lib/clientes/reclamacoes.js");
    const { RECURSOS } = await import("../src/lib/acessos/recursos.js");

    const pedidoLoja = (numero, canal, clienteId) =>
      prisma.pedidoDeVenda.create({
        data: {
          canal, origem: canal, idExterno: numero, numero, dataDaVenda: new Date(), atualizadoNaOrigemEm: new Date(),
          clienteId, nomeDoComprador: "ZZ Ped Cliente Loja", enderecoDeEntrega: {}, status: "ENVIADO", statusDaOrigem: "paid",
          pagamento: {}, envio: {}, totalProdutos: 10, desconto: 0, freteCobrado: 0, total: 10, historico: [],
        },
      });
    const cliLoja = await prisma.cliente.create({ data: { nome: "ZZ Ped Cliente Loja", tipoPessoa: "FISICA" } });
    const pBling = await pedidoLoja("ZZ-PED-RL-B1", "BLING", cliLoja.id);
    const pLi = await pedidoLoja("ZZ-PED-RL-L1", "LOJA_INTEGRADA", cliLoja.id);
    const pMl = await pedidoLoja("ZZ-PED-RL-M1", "MERCADO_LIVRE", cliLoja.id);

    conferir("acesso: a ação da reclamação da loja existe no catálogo", RECURSOS.some((r) => r.id === "acao.posVenda.reclamacaoLoja" && r.pai === "tela.atendimento"), true);

    // Abrir
    const recusaML = await rl.abrirReclamacaoLoja({ pedidoId: pMl.id, grupo: "PRODUTO", descricao: "x", por: "zz" });
    conferir("pedido do ML recusa, com o texto do ML", [recusaML.ok, recusaML.erro], [false, "A reclamação do Mercado Livre nasce no Mercado Livre."]);
    conferir("grupo inválido recusa", (await rl.abrirReclamacaoLoja({ pedidoId: pBling.id, grupo: "XYZ", descricao: "x", por: "zz" })).ok, false);
    conferir("pedido que não existe recusa", (await rl.abrirReclamacaoLoja({ pedidoId: "nao-existe", grupo: "PRODUTO", descricao: "x", por: "zz" })).ok, false);
    conferir("sem a descrição recusa", (await rl.abrirReclamacaoLoja({ pedidoId: pBling.id, grupo: "PRODUTO", descricao: "  ", por: "zz" })).ok, false);

    const a1 = await rl.abrirReclamacaoLoja({ pedidoId: pBling.id, grupo: "PRODUTO", descricao: "  Chegou com defeito  ", por: "zz-maicol" });
    conferir("abrir: ABERTA, com número, grupo, descrição aparada e quem abriu", [a1.ok, a1.reclamacao.status, Number.isInteger(a1.reclamacao.numero), a1.reclamacao.motivo, a1.reclamacao.descricao, a1.reclamacao.abertaPor], [true, "ABERTA", true, "PRODUTO", "Chegou com defeito", "zz-maicol"]);
    const a2 = await rl.abrirReclamacaoLoja({ pedidoId: pLi.id, grupo: "ARREPENDIMENTO", descricao: "Não quer mais", por: "zz" });
    conferir("o número é sequencial", a2.reclamacao.numero > a1.reclamacao.numero, true);

    // Nota e excluir nota (desfazer)
    const n1 = await rl.adicionarNota({ reclamacaoId: a1.reclamacao.id, texto: " O cliente mandou foto ", de: "CLIENTE", por: "zz-maicol" });
    const n2 = await rl.adicionarNota({ reclamacaoId: a1.reclamacao.id, texto: "Pedimos o envio de volta", de: "LOJA", por: "zz-andrea" });
    conferir("nota: texto aparado, de quem, autor", [n1.ok, n1.nota.texto, n1.nota.de, n1.nota.autor, n2.nota.de, n2.nota.autor], [true, "O cliente mandou foto", "CLIENTE", "zz-maicol", "LOJA", "zz-andrea"]);
    conferir("nota vazia recusa", (await rl.adicionarNota({ reclamacaoId: a1.reclamacao.id, texto: " ", de: "LOJA", por: "zz" })).ok, false);
    conferir("nota com autor inválido recusa", (await rl.adicionarNota({ reclamacaoId: a1.reclamacao.id, texto: "x", de: "OUTRO", por: "zz" })).ok, false);
    conferir("nota em reclamação que não existe recusa", (await rl.adicionarNota({ reclamacaoId: "nao-existe", texto: "x", de: "LOJA", por: "zz" })).ok, false);
    const lida = await rl.lerReclamacaoLoja(a1.reclamacao.id);
    conferir("ler: as notas vêm na ordem em que foram escritas, com o pedido", [lida.notas.map((n) => n.texto), lida.pedido.numero, lida.pedido.canal], [["O cliente mandou foto", "Pedimos o envio de volta"], "ZZ-PED-RL-B1", "BLING"]);
    conferir("excluir nota: some da linha do tempo", [(await rl.excluirNota({ notaId: n1.nota.id, reclamacaoId: a1.reclamacao.id, por: "zz-andrea" })).ok, (await rl.lerReclamacaoLoja(a1.reclamacao.id)).notas.map((n) => n.texto)], [true, ["Pedimos o envio de volta"]]);
    conferir("excluir nota que já saiu recusa", (await rl.excluirNota({ notaId: n1.nota.id, reclamacaoId: a1.reclamacao.id, por: "zz" })).ok, false);

    // Encerrar e reabrir (desfazer)
    conferir("encerrar sem a resolução recusa", (await rl.encerrarReclamacaoLoja({ id: a1.reclamacao.id, resolucao: " ", por: "zz" })).ok, false);
    const enc = await rl.encerrarReclamacaoLoja({ id: a1.reclamacao.id, resolucao: "Trocamos o produto", por: "zz-maicol" });
    conferir("encerrar: ENCERRADA, com resolução, data e quem", [enc.ok, enc.reclamacao.status, enc.reclamacao.resolucao, enc.reclamacao.encerradaEm instanceof Date, enc.reclamacao.encerradaPor], [true, "ENCERRADA", "Trocamos o produto", true, "zz-maicol"]);
    conferir("encerrar de novo recusa", (await rl.encerrarReclamacaoLoja({ id: a1.reclamacao.id, resolucao: "x", por: "zz" })).ok, false);
    conferir("nota de reclamação encerrada não se exclui, nem com o id de outra reclamação", [(await rl.excluirNota({ notaId: n2.nota.id, reclamacaoId: a1.reclamacao.id, por: "zz" })).ok, (await rl.excluirNota({ notaId: n2.nota.id, reclamacaoId: a2.reclamacao.id, por: "zz" })).ok], [false, false]);
    conferir("reclamação encerrada não aceita nota nova", (await rl.adicionarNota({ reclamacaoId: a1.reclamacao.id, texto: "x", de: "LOJA", por: "zz" })).ok, false);
    const reab = await rl.reabrirReclamacaoLoja({ id: a1.reclamacao.id, por: "zz-maicol" });
    conferir("reabrir: ABERTA de novo, sem resolução nem data de encerramento, e as notas ficam", [reab.ok, reab.reclamacao.status, reab.reclamacao.resolucao, reab.reclamacao.encerradaEm, reab.reclamacao.encerradaPor, (await rl.lerReclamacaoLoja(a1.reclamacao.id)).notas.length], [true, "ABERTA", null, null, null, 1]);
    conferir("reabrir a que já está aberta recusa", (await rl.reabrirReclamacaoLoja({ id: a1.reclamacao.id, por: "zz" })).ok, false);
    const engano = await rl.encerrarReclamacaoLoja({ id: a2.reclamacao.id, resolucao: rl.RESOLUCAO_ABERTA_POR_ENGANO, por: "zz" });
    conferir("a resolução fixa 'Aberta por engano' vale", [rl.RESOLUCAO_ABERTA_POR_ENGANO, engano.ok, engano.reclamacao.resolucao], ["Aberta por engano", true, "Aberta por engano"]);

    // Lista
    const todas = await rl.listarReclamacoesLoja({ busca: "ZZ-PED-RL" });
    conferir("lista: pedido, e as abertas vêm primeiro", [todas.total, todas.itens.map((i) => i.id), todas.itens[0].pedido.numero], [2, [a1.reclamacao.id, a2.reclamacao.id], "ZZ-PED-RL-B1"]);
    conferir("lista por status", [(await rl.listarReclamacoesLoja({ status: "ENCERRADA", busca: "ZZ-PED-RL" })).itens.map((i) => i.id), (await rl.listarReclamacoesLoja({ status: "ABERTA", busca: "ZZ-PED-RL" })).total], [[a2.reclamacao.id], 1]);
    conferir("busca pelo nome do cliente", (await rl.listarReclamacoesLoja({ busca: "zz ped cliente loja" })).total >= 2, true);
    conferir("busca pelo número da reclamação", (await rl.listarReclamacoesLoja({ busca: String(a1.reclamacao.numero) })).itens.some((i) => i.id === a1.reclamacao.id), true);
    conferir("busca que não acha nada", (await rl.listarReclamacoesLoja({ busca: "zzzz-nada-assim" })).total, 0);
    const pag = await rl.listarReclamacoesLoja({ busca: "ZZ-PED-RL", porPagina: 1, pagina: 2 });
    conferir("paginação: 1 por página, 2ª página", [pag.itens.map((i) => i.id), pag.total, pag.paginas, pag.pagina], [[a2.reclamacao.id], 2, 2, 2]);
    conferir("porPagina padrão é 25", (await rl.listarReclamacoesLoja({})).porPagina, 25);
    // Ordenar pelo cabecalho (tela de 04/12/2026): cada coluna, nos dois sentidos, e coluna desconhecida cai na ordem de trabalho.
    const ids = async (opcoes) => (await rl.listarReclamacoesLoja({ busca: "ZZ-PED-RL", ...opcoes })).itens.map((i) => i.id);
    const [idA1, idA2] = [a1.reclamacao.id, a2.reclamacao.id];
    conferir("ordenar por número, nos dois sentidos", [await ids({ ordenar: "numero", direcao: "asc" }), await ids({ ordenar: "numero", direcao: "desc" })], [[idA1, idA2], [idA2, idA1]]);
    conferir("ordenar por pedido (B1 antes de L1) e por situação (aberta antes da encerrada)", [await ids({ ordenar: "pedido", direcao: "asc" }), await ids({ ordenar: "status", direcao: "asc" }), await ids({ ordenar: "status", direcao: "desc" })], [[idA1, idA2], [idA1, idA2], [idA2, idA1]]);
    conferir("ordenar por motivo e por cliente roda (mesmo cliente: o número desempata)", [(await ids({ ordenar: "motivo" })).length, await ids({ ordenar: "cliente", direcao: "asc" })], [2, [idA2, idA1]]);
    conferir("coluna desconhecida vale a ordem de trabalho", await ids({ ordenar: "senha", direcao: "desc" }), [idA1, idA2]);
    conferir("a contagem para os chips (as do teste: 1 aberta, 1 encerrada)", await (async () => { const c = await rl.contagemReclamacoesLoja(); return [c.ABERTA >= 1, c.ENCERRADA >= 1]; })(), [true, true]);
    conferir("a reclamação do pedido: a aberta do Bling, a encerrada da LI (não perde o rastro) e pedido sem reclamação nada", [(await rl.reclamacaoDoPedido(pBling.id))?.id, (await rl.reclamacaoDoPedido(pLi.id))?.status, await rl.reclamacaoDoPedido(pMl.id)], [a1.reclamacao.id, "ENCERRADA", null]);

    // Soma no cliente (a de 2 reclamacoes da loja + 0 do ML)
    const doCliente = await reclamacoesDoCliente(cliLoja.id);
    conferir("o cliente conta as da loja (abertas e encerradas), com canal LOJA e o link da tela", [doCliente.length, doCliente.every((r) => r.canal === "LOJA"), doCliente.map((r) => r.link).sort()], [2, true, [`/atendimento?canal=loja&abrir=${a1.reclamacao.id}`, `/atendimento?canal=loja&abrir=${a2.reclamacao.id}`].sort()]);
    const dela = doCliente.find((r) => r.pedidoId === pBling.id);
    conferir("o item da loja traz pedido, grupo, status e o motivo em texto do grupo", [dela.pedidoNumero, dela.grupo, dela.status, dela.motivo], ["ZZ-PED-RL-B1", "PRODUTO", "ABERTA", "Problema no produto"]);
    const { clientesParaBloquear } = await import("../src/lib/clientes/reclamacoes.js");
    conferir("2 reclamações só da loja põem o cliente na lista para bloquear", (await clientesParaBloquear()).some((i) => i.id === cliLoja.id && i.total === 2), true);
  }

  // -------------------------------------------------------------------------
  // Carrinho do ML = uma venda (04/12/2026, spec 2026-12-04-carrinho-ml-uma-venda-design.md)
  // -------------------------------------------------------------------------
  console.log("\nCarrinho do ML");
  {
    const { mesclarCarrinhoML, situacaoNoCarrinho, ondeEstaOPedidoML } = await import("../src/lib/pedidos/carrinhoML.js");
    const PACK = 2000000100;
    // Dois pedidos do mesmo carrinho (o do fixture com outro id e outro item), o mesmo envio 40000000001.
    const pedidoDoPack = (id, sku, preco, comissao) => {
      const o = fx("ml-order");
      o.id = id;
      o.pack_id = PACK;
      o.total_amount = preco;
      o.order_items[0].item.id = `MLB40000${id}`;
      o.order_items[0].item.seller_sku = sku;
      o.order_items[0].item.seller_custom_field = sku;
      o.order_items[0].item.title = `ZZ Ped item ${sku}`;
      o.order_items[0].quantity = 1;
      o.order_items[0].unit_price = preco;
      o.order_items[0].full_unit_price = preco;
      o.order_items[0].sale_fee = comissao;
      o.payments[0].id = id + 1;
      o.payments[0].order_id = id;
      o.payments[0].transaction_amount = preco;
      o.payments[0].shipping_cost = 0;
      return o;
    };
    const A = pedidoDoPack(2000000101, "ZZ-PED-C1", 20.9, 2.72);
    const B = pedidoDoPack(2000000102, "ZZ-PED-C2", 30.6, 3.98);
    const normalizar = (order, extra = {}) => normalizarPedidoML({ order, shipment: fx("ml-shipment"), custos: fx("ml-shipment-costs"), ...extra });

    // Puro
    const junto = mesclarCarrinhoML({ packId: PACK, pedidos: [normalizar(B), normalizar(A)] });
    conferir("carrinho: a venda tem o número do carrinho e os pedidos em ordem", [junto.idExterno, junto.numero, junto.packId, junto.pedidosDoCarrinho], [String(PACK), String(PACK), String(PACK), ["2000000101", "2000000102"]]);
    conferir("carrinho: os itens dos dois, com a comissão de cada um", junto.itens.map((i) => [i.codigoNaOrigem, i.total, i.comissao, i.ordem]), [["ZZ-PED-C1", 20.9, 2.72, 1], ["ZZ-PED-C2", 30.6, 3.98, 2]]);
    conferir("carrinho: produtos somados, frete do envio UMA vez", [junto.totais.totalProdutos, junto.envio.custoDoVendedor, junto.pagamento.length], [51.5, 18.12, 2]);
    const real = parcelasDoReal({ origem: "MERCADO_LIVRE", itens: junto.itens.map((i) => ({ ...i, custoUnitarioCongelado: 1 })), totais: junto.totais, envio: junto.envio, pagamento: junto.pagamento });
    conferir("carrinho: o real desconta o frete uma vez (51,50 - 6,70 - 18,12 - imposto - custo)", [real.comissao, real.frete], [6.7, 18.12]);

    const Bcancelado = structuredClone(B);
    Bcancelado.status = "cancelled";
    const comCancelado = mesclarCarrinhoML({ packId: PACK, pedidos: [normalizar(A), normalizar(Bcancelado)] });
    conferir("carrinho: pedido cancelado sai da conta e fica marcado", [comCancelado.itens.length, comCancelado.totais.totalProdutos, comCancelado.statusDaOrigem, comCancelado.carrinho.map((c) => c.situacao)], [1, 20.9, "paid", ["ATIVO", "CANCELADO"]]);
    const Acancelado = structuredClone(A);
    Acancelado.status = "cancelled";
    const todosCancelados = mesclarCarrinhoML({ packId: PACK, pedidos: [normalizar(Acancelado), normalizar(Bcancelado)] });
    conferir("carrinho: todos cancelados = venda cancelada com todos os itens", [todosCancelados.statusDaOrigem, todosCancelados.itens.length], ["cancelled", 2]);
    const Bdevolvido = { ...normalizar(B), devolucao: { entregueEm: new Date("2026-11-20T12:00:00Z"), custoDoRetorno: 9 } };
    const comDevolvido = mesclarCarrinhoML({ packId: PACK, pedidos: [normalizar(A), Bdevolvido] });
    conferir("carrinho: pedido devolvido sai e o retorno entra no frete", [situacaoNoCarrinho(Bdevolvido), comDevolvido.itens.length, comDevolvido.envio.custoDoVendedor, comDevolvido.devolucao], ["DEVOLVIDO", 1, 27.12, null]);
    const tudoDevolvido = mesclarCarrinhoML({ packId: PACK, pedidos: [{ ...normalizar(A), devolucao: { entregueEm: null, custoDoRetorno: 5 } }, Bdevolvido] });
    conferir("carrinho: todos devolvidos = venda devolvida com o retorno somado", tudoDevolvido.devolucao?.custoDoRetorno, 14);

    // Leitura: GET /packs junta os dois; o carrinho de um pedido so continua um pedido.
    const ml = criarMLFalso({ pedidos: [A, B], envios: [fx("ml-shipment")], custosDosEnvios: { 40000000001: fx("ml-shipment-costs") } });
    const lido = await lerPedidoDaOrigemRC("MERCADO_LIVRE", "2000000102", { ml });
    conferir("leitura: o pedido do carrinho vem como a venda do carrinho", [lido.idExterno, lido.pedidosDoCarrinho, lido.itens.length], [String(PACK), ["2000000101", "2000000102"], 2]);
    const sozinho = structuredClone(A);
    sozinho.id = 2000000103;
    sozinho.pack_id = 2000000199;
    const lidoSozinho = await lerPedidoDaOrigemRC("MERCADO_LIVRE", "2000000103", { ml: criarMLFalso({ pedidos: [sozinho], envios: [fx("ml-shipment")], custosDosEnvios: { 40000000001: fx("ml-shipment-costs") } }) });
    conferir("leitura: pack de um pedido só não vira carrinho", [lidoSozinho.idExterno, lidoSozinho.pedidosDoCarrinho ?? []], ["2000000103", []]);

    // Gravacao: as duas linhas de antes (um pedido por linha) viram uma, na mais antiga.
    const antigaA = await aplicarPedidoLido(normalizar(A), {});
    const antigaB = await aplicarPedidoLido(normalizar(B), {});
    conferir("antes: duas vendas do mesmo carrinho", (await prisma.pedidoDeVenda.count({ where: { origem: "MERCADO_LIVRE", packId: String(PACK) } })), 2);
    await prisma.pedidoDeVenda.update({ where: { id: antigaB.id }, data: { blingPedidoId: "ZZ-PED-BL-9", blingNumero: "18449", emSeparacao: true } });
    const numerosDoCarrinho = Object.fromEntries((await prisma.pedidoDeVenda.findMany({ where: { id: { in: [antigaA.id, antigaB.id] } }, select: { id: true, numeroDaVenda: true } })).map((p) => [p.id, p.numeroDaVenda]));
    const gravado = await aplicarPedidoLido(lido, { cliente: ml });
    const linhas = await prisma.pedidoDeVenda.findMany({ where: { origem: "MERCADO_LIVRE", packId: String(PACK) }, include: { itens: true } });
    conferir("depois: uma venda só, a mais antiga, com o número do carrinho", [linhas.length, gravado.id, linhas[0]?.idExterno, linhas[0]?.numero, gravado.criado], [1, antigaA.id, String(PACK), String(PACK), false]);
    conferir("depois: os dois itens, o Bling e o em separação da linha absorvida", [linhas[0].itens.length, linhas[0].blingNumero, linhas[0].emSeparacao], [2, "18449", true]);
    conferir("depois: o frete do envio entra uma vez no real", [Number(linhas[0].real?.frete), Number(linhas[0].real?.comissao)], [18.12, 6.7]);
    conferir("depois: a linha absorvida saiu", await prisma.pedidoDeVenda.count({ where: { id: antigaB.id } }), 0);
    // Folha de separacao (05/12/2026): o numero da venda e o da linha que fica; o da absorvida nao volta a ser usado.
    conferir("carrinho juntado guarda o número da venda que fica", [linhas[0].numeroDaVenda, await prisma.pedidoDeVenda.count({ where: { numeroDaVenda: numerosDoCarrinho[antigaB.id] } })], [numerosDoCarrinho[antigaA.id], 0]);
    conferir("a venda é achada pelo número de qualquer pedido do carrinho", (await prisma.pedidoDeVenda.findFirst({ where: ondeEstaOPedidoML("2000000102"), select: { id: true } }))?.id, antigaA.id);
    const lista = await listarPedidosDeVenda({ busca: "2000000102", desde: new Date("2026-11-01T03:00:00Z") });
    conferir("a busca de Vendas acha pelo pedido do carrinho e conta os pedidos", [lista.linhas.map((l) => l.id), lista.linhas[0]?.pedidosNoCarrinho], [[antigaA.id], 2]);
    const relido = await lerPedidoDaOrigemRC("MERCADO_LIVRE", String(PACK), { ml });
    conferir("a releitura pelo número do carrinho parte do 1º pedido dele", relido.idExterno, String(PACK));
    await aplicarPedidoLido(relido, { cliente: ml });
    conferir("reler o carrinho não duplica", await prisma.pedidoDeVenda.count({ where: { origem: "MERCADO_LIVRE", packId: String(PACK) } }), 1);
  }

  // -------------------------------------------------------------------------
  // Folha de separacao (05/12/2026, spec 2026-12-05-folha-de-separacao-design.md): numero da venda e observacoes
  // -------------------------------------------------------------------------
  console.log("\nFolha: número da venda e observações");
  {
    // Um pedido do ML pago, minimo, sem documento (duas vendas ao mesmo tempo nao disputam o mesmo cliente).
    const pedidoZZ = (idExterno) => {
      const n = normalizarPedidoML({ order: fx("ml-order") });
      n.idExterno = n.numero = idExterno;
      n.comprador = { ...n.comprador, documento: null };
      return n;
    };
    const numerosDe = async (ids) => {
      const achados = await prisma.pedidoDeVenda.findMany({ where: { id: { in: ids } }, select: { id: true, numeroDaVenda: true } });
      return ids.map((id) => achados.find((p) => p.id === id)?.numeroDaVenda);
    };
    const a = await aplicarPedidoLido(pedidoZZ("ZZ-PED-F1"), {});
    const b = await aplicarPedidoLido(pedidoZZ("ZZ-PED-F2"), {});
    const [na, nb] = await numerosDe([a.id, b.id]);
    conferir("venda nova recebe o próximo número", nb, na + 1);
    await aplicarPedidoLido(pedidoZZ("ZZ-PED-F1"), {});
    conferir("reler a venda não muda o número", (await numerosDe([a.id]))[0], na);
    const [c, d] = await Promise.all([aplicarPedidoLido(pedidoZZ("ZZ-PED-F3"), {}), aplicarPedidoLido(pedidoZZ("ZZ-PED-F4"), {})]);
    const [nc, nd] = await numerosDe([c.id, d.id]);
    conferir("duas ao mesmo tempo: números diferentes", nc !== nd && nc > nb && nd > nb, true);
    // Duas gravacoes ao mesmo tempo podem colidir (serializavel): com o adaptador pg o conflito chega como DriverAdapterError
    // (40001), e nao como P2034; a transacao tem de reconhecer os dois para repetir (achado neste teste em 05/12/2026).
    const { ehConflitoDeSerializacao } = await import("../src/lib/pedidos/banco.js");
    conferir("conflito de serialização: o P2034 do Prisma e o 40001 do adaptador; outro erro não", [ehConflitoDeSerializacao({ code: "P2034" }), ehConflitoDeSerializacao({ name: "DriverAdapterError", cause: { originalCode: "40001", kind: "TransactionWriteConflict" } }), ehConflitoDeSerializacao({ code: "P2002" }), ehConflitoDeSerializacao(null)], [true, true, false, false]);
    const { transacao } = await import("../src/lib/pedidos/banco.js");
    const comFalhas = async (erros) => {
      let vezes = 0;
      const fim = await transacao(async () => { vezes += 1; if (erros[vezes - 1]) throw erros[vezes - 1]; return "gravou"; }).catch((erro) => erro.code ?? erro.message);
      return [fim, vezes];
    };
    const [p2034, p2002, adaptador] = [{ code: "P2034" }, { code: "P2002" }, { cause: { originalCode: "40001" }, message: "40001" }].map((dados) => Object.assign(new Error("ZZ"), dados));
    conferir("transação: até 4 tentativas no conflito, e nenhuma repetição em outro erro", [await comFalhas([p2034, p2002, adaptador]), await comFalhas([p2034, p2034, p2034, p2034]), await comFalhas([new Error("ZZ outro")])], [["gravou", 4], ["P2034", 4], ["ZZ outro", 1]]);

    const li = fx("li-pedido");
    li.cliente_obs = "  Entregar na portaria.  ";
    conferir("LI: cliente_obs lido e aparado", normalizarPedidoLI({ pedido: li, historico: [], etiquetas: [] }).observacaoDoCliente, "Entregar na portaria.");
    conferir("LI: sem observação é nulo", normalizarPedidoLI({ pedido: fx("li-pedido"), historico: [], etiquetas: [] }).observacaoDoCliente, null);
    const doML = normalizarPedidoML({ order: fx("ml-order") });
    const doBling = normalizarPedidoBling({ pedido: { ...fx("bling-pedido")[0], observacoes: "Obs da nota", observacoesInternas: "Obs interna" }, formas: [], situacoes: [], nfe: null });
    conferir("ML e Bling nunca trazem observação do cliente", [doML.observacaoDoCliente, doBling.observacaoDoCliente], [null, null]);

    // A observacao do cliente segue a origem; a do Rise (digitada na tela da venda) nenhuma leitura toca.
    const nli = normalizarPedidoLI({ pedido: li, historico: [], etiquetas: [] });
    nli.idExterno = nli.numero = "ZZ-PED-F5";
    const gravadaLI = await aplicarPedidoLido(nli, {});
    const comObs = await prisma.pedidoDeVenda.findUnique({ where: { id: gravadaLI.id }, select: { observacaoDoCliente: true, observacoes: true } });
    conferir("LI gravada: a observação do cliente entra e a do Rise nasce vazia", [comObs.observacaoDoCliente, comObs.observacoes], ["Entregar na portaria.", null]);
    await prisma.pedidoDeVenda.update({ where: { id: gravadaLI.id }, data: { observacoes: "Frágil" } });
    const nliSem = normalizarPedidoLI({ pedido: fx("li-pedido"), historico: [], etiquetas: [] });
    nliSem.idExterno = nliSem.numero = "ZZ-PED-F5";
    await aplicarPedidoLido(nliSem, {});
    const relida = await prisma.pedidoDeVenda.findUnique({ where: { id: gravadaLI.id }, select: { observacaoDoCliente: true, observacoes: true } });
    conferir("releitura atualiza a do cliente e nunca apaga a do Rise", [relida.observacaoDoCliente, relida.observacoes], [null, "Frágil"]);
  }

  // -------------------------------------------------------------------------
  // Folha de separacao: os dados (modulo puro, src/lib/pedidos/folha/dados.js)
  // -------------------------------------------------------------------------
  console.log("\nFolha: dados");
  {
    const { codigoDaVenda, linhasDaVenda, envioDaFolha, prazoDaFolha, observacoesDaFolha, montarFolha } = await import("../src/lib/pedidos/folha/dados.js");
    const produto = (id, sku, tituloBase, localizacao, extra = {}) => ({ id, sku, tituloBase, localizacao, tipo: "SIMPLES", pecasProprias: false, servico: false, componentes: [], ...extra });
    const produtos = new Map([
      produto("p1", "900112", "LED difuso 5 mm vermelho", "A9"),
      produto("c1", "100101", "Arduino UNO R3", "A10"),
      produto("c2", "100102", "Cabo USB A-B", "B1"),
      produto("k1", "258000", "Kit Arduino iniciante", null, { tipo: "COMPOSICAO", componentes: [{ componenteId: "c1", quantidade: 3 }, { componenteId: "c2", quantidade: 1 }] }),
      produto("pp", "300500", "Placa montada 4hobby", "C2", { pecasProprias: true, pecasDoProduto: [{ componenteId: "c1", quantidade: 1 }] }),
      produto("sv", "999906", "Gravação de firmware", null, { servico: true }),
    ].map((x) => [x.id, x]));
    const item = (produtoId, quantidade, extra = {}) => ({ produtoId, quantidade, quantidadeDoKit: 1, titulo: "Título do anúncio", codigoNaOrigem: "MLB-XYZ", ...extra });
    const linhas = (itens, opcoes) => linhasDaVenda(itens, produtos, opcoes);
    const resumo = (l) => `${l.codigo} x${l.quantidade}`;
    const simples = [item("p1", 10)];
    const kitDoAnuncio = [item("p1", 10, { quantidadeDoKit: 10 })];
    const composicao2x = [item("k1", 2)];
    const pecasProprias = [item("pp", 1)];
    const doisItensDaMesmaPeca = [item("p1", 5), item("p1", 10, { quantidadeDoKit: 10 })];
    const servico = [item("sv", 1)];
    const foraDoRise = [item(null, 2)];
    const misturado = [item("sv", 1), item(null, 1), item("c2", 1), item("c1", 1), item("p1", 1)];

    conferir("código de barras", codigoDaVenda(311), "PV311");
    conferir("produto simples", linhas(simples), [{ produtoId: "p1", codigo: "900112", titulo: "LED difuso 5 mm vermelho", localizacao: "A9", quantidade: 10, falta: 0, servico: false }]);
    conferir("kit do anúncio sai pelo produto base, em peças", linhas(kitDoAnuncio).map(resumo), ["900112 x10"]);
    conferir("kit de composição: uma linha por peça, peça × vendido", linhas(composicao2x).map(resumo), ["100101 x6", "100102 x2"]);
    conferir("peças próprias: sai o produto pronto", linhas(pecasProprias).map(resumo), ["300500 x1"]);
    conferir("a mesma peça de dois itens vira uma linha somada", linhas(doisItensDaMesmaPeca).map(resumo), ["900112 x15"]);
    conferir("a peça do kit e a mesma peça avulsa viram uma linha", linhas([item("k1", 1), item("c1", 2)]).map(resumo), ["100101 x5", "100102 x1"]);
    conferir("serviço: 'Serviço' no lugar da localização", [linhas(servico)[0].localizacao, linhas(servico)[0].servico], ["Serviço", true]);
    conferir("fora do Rise: título e código da origem, sem localização", linhas(foraDoRise), [{ produtoId: null, codigo: "MLB-XYZ", titulo: "Título do anúncio", localizacao: "", quantidade: 2, falta: 0, servico: false }]);
    conferir("ordem das linhas: A9, A10, B1, sem localização, serviço", linhas(misturado).map((l) => l.localizacao), ["A9", "A10", "B1", "", "Serviço"]);
    conferir("falta de peça na linha", linhas(simples, { faltas: [{ produtoId: "p1", falta: 4 }] })[0].falta, 4);
    conferir("lista vazia ou item sem quantidade não quebra", [linhas([]), linhas(null), linhas([item("p1", 0)])], [[], [], []]);

    conferir("ML agência", envioDaFolha({ origem: "MERCADO_LIVRE", envio: { tipo: "xd_drop_off" } }), "Levar à agência");
    conferir("ML: os outros tipos conhecidos", ["drop_off", "cross_docking", "self_service", "fulfillment"].map((tipo) => envioDaFolha({ origem: "MERCADO_LIVRE", envio: { tipo } })), ["Levar aos Correios", "Coleta do Mercado Livre", "Entrega Flex", "Full"]);
    conferir("ML tipo desconhecido cai no serviço", envioDaFolha({ origem: "MERCADO_LIVRE", envio: { tipo: "novo_tipo", servico: "Expresso" } }), "Expresso");
    conferir("LI: a forma de envio", envioDaFolha({ origem: "LOJA_INTEGRADA", envio: { servico: "Correios PAC" } }), "Correios PAC");
    conferir("LI: o tipo da forma nunca vira nome do ML", envioDaFolha({ origem: "LOJA_INTEGRADA", envio: { tipo: "fulfillment", servico: "Motoboy" } }), "Motoboy");
    conferir("Bling: etiqueta do Rise vence a transportadora", envioDaFolha({ origem: "BLING", envio: { transportadora: "Jadlog" } }, { servico: "SEDEX" }), "SEDEX");
    conferir("Bling: sem etiqueta, a transportadora", envioDaFolha({ origem: "BLING", envio: { transportadora: "Jadlog" } }), "Jadlog");
    conferir("Bling sem nada", envioDaFolha({ origem: "BLING", envio: {} }), "Envio não informado");

    const agora = new Date("2026-12-05T18:00:00-03:00");
    conferir("prazo hoje com hora", prazoDaFolha(new Date("2026-12-05T19:30:00-03:00"), agora), { texto: "até hoje 19:30", atrasado: false });
    conferir("prazo hoje sem hora", prazoDaFolha(new Date("2026-12-05T23:59:00-03:00"), agora), { texto: "enviar hoje", atrasado: false });
    conferir("prazo outro dia", prazoDaFolha(new Date("2026-12-08T23:59:00-03:00"), agora), { texto: "enviar até 08/12", atrasado: false });
    conferir("atrasado", prazoDaFolha(new Date("2026-12-05T16:30:00-03:00"), agora), { texto: "Atrasado", atrasado: true });
    conferir("sem prazo", prazoDaFolha(null, agora), { texto: "", atrasado: false });
    conferir("prazo inválido não quebra", prazoDaFolha("isto não é data", agora), { texto: "", atrasado: false });

    conferir("observação: nenhuma", observacoesDaFolha({}), []);
    // Desde 24/12/2026 (pedido do dono) a observacao interna do Rise nao sai mais na folha: so a do cliente.
    conferir("observação: a do Rise não sai na folha", observacoesDaFolha({ observacoes: "Frágil" }), []);
    conferir("observação: só a do cliente", observacoesDaFolha({ observacaoDoCliente: "Entregar na portaria." }), ["Cliente: Entregar na portaria."]);
    conferir("observação: as duas, só a do cliente sai", observacoesDaFolha({ observacaoDoCliente: "Entregar na portaria.", observacoes: "Frágil" }), ["Cliente: Entregar na portaria."]);
    conferir("observação só de espaços não entra", observacoesDaFolha({ observacaoDoCliente: "   ", observacoes: "\n" }), []);

    const endereco = { nome: "Thiago Souza", endereco: "Rua das Flores", numero: "120", complemento: "ap 32", bairro: "Centro", cidade: "Curitiba", uf: "PR", cep: "80010000", referencia: null };
    const venda = (id, numeroDaVenda, canal, hora, extra = {}) => ({ id, numeroDaVenda, canal, origem: canal, dataDaVenda: new Date(`2026-12-05T${hora}:00-03:00`), despacharAte: null, enderecoDeEntrega: endereco, nomeDoComprador: "Comprador da nota", clienteId: null, documentoDoComprador: null, envio: {}, pecas: null, observacaoDoCliente: null, observacoes: null, itens: simples, ...extra });
    const mlDas10h = venda("mlDas10h", 311, "MERCADO_LIVRE", "10:00", { envio: { tipo: "xd_drop_off" }, despacharAte: new Date("2026-12-05T19:30:00-03:00"), pecas: { pecas: [{ produtoId: "p1", falta: 3 }], falta: true } });
    const blingDas15h = venda("blingDas15h", 309, "BLING", "15:00", { clienteId: "c9", observacoes: "Frágil" });
    const liDas9h = venda("liDas9h", 310, "LOJA_INTEGRADA", "09:00", { observacaoDoCliente: "Entregar na portaria." });
    const blingDas8h = venda("blingDas8h", 308, "BLING", "08:00", { clienteId: "c9" });
    const folha = montarFolha([mlDas10h, blingDas15h, liDas9h, blingDas8h], produtos, { agora, enviosDoRise: new Map([["blingDas8h", { servico: "SEDEX" }]]) });
    const [bling8, bling15, li, ml] = folha.blocos;
    conferir("ordem dos blocos: Bling, LI, ML, e a mais antiga primeiro", folha.blocos.map((b) => b.id), ["blingDas8h", "blingDas15h", "liDas9h", "mlDas10h"]);
    conferir("contador", folha.blocos.map((b) => b.contador), ["1 de 4", "2 de 4", "3 de 4", "4 de 4"]);
    conferir("folha: total e a hora da impressão", [folha.total, folha.impressaEm.toISOString()], [4, agora.toISOString()]);
    conferir("bloco: barras, data sem hora, destinatário e CEP", [ml.codigoDeBarras, ml.dataDaVenda, ml.destinatario, ml.cep], ["PV311", "05/12/2026", "Thiago Souza", "80010-000"]);
    conferir("endereço numa linha", ml.endereco, "Rua das Flores, 120, ap 32 · Centro · Curitiba/PR");
    conferir("bloco: canal, envio, prazo, linhas com a falta e observações", [ml.canal, ml.envio, ml.prazo, ml.linhas.map((l) => [l.codigo, l.quantidade, l.falta]), li.observacoes, bling15.observacoes], ["MERCADO_LIVRE", "Levar à agência", { texto: "até hoje 19:30", atrasado: false }, [["900112", 10, 3]], ["Cliente: Entregar na portaria."], []]);
    conferir("bloco do Bling usa o serviço da etiqueta do Rise", [bling8.envio, bling15.envio], ["SEDEX", "Envio não informado"]);
    conferir("mesmo cliente com duas vendas na folha", [bling8.outrasVendasDoCliente, bling15.outrasVendasDoCliente, ml.outrasVendasDoCliente], [[bling15.numeroDaVenda], [bling8.numeroDaVenda], []]);
    const porDocumento = montarFolha([venda("d1", 1, "BLING", "08:00", { documentoDoComprador: "123.456.789-09" }), venda("d2", 2, "MERCADO_LIVRE", "09:00", { documentoDoComprador: "12345678909" }), venda("d3", 3, "MERCADO_LIVRE", "10:00")], produtos, { agora });
    conferir("sem cliente, o mesmo documento liga as vendas; sem os dois, nada", porDocumento.blocos.map((b) => b.outrasVendasDoCliente), [[2], [1], []]);
    // Review Focus 2
    const [semNumero] = montarFolha([venda("s1", 5, "BLING", "08:00", { enderecoDeEntrega: { ...endereco, nome: null, numero: null, complemento: "  ", cep: null } })], produtos, { agora }).blocos;
    conferir("endereço sem número e sem CEP não quebra", [semNumero.endereco, semNumero.cep], ["Rua das Flores · Centro · Curitiba/PR", ""]);
    conferir("sem nome na entrega, o destinatário é o comprador", semNumero.destinatario, "Comprador da nota");
    const [semEndereco] = montarFolha([venda("s2", 6, "BLING", "08:00", { enderecoDeEntrega: null, nomeDoComprador: null })], produtos, { agora }).blocos;
    conferir("venda sem endereço nenhum não quebra", [semEndereco.destinatario, semEndereco.endereco, semEndereco.cep], ["", "", ""]);

    // A rota do PDF corta o que quem imprime nao pode ver, como a tela corta (revisao final, 05/12/2026).
    const { folhaPeloAcesso } = await import("../src/lib/pedidos/folha/dados.js");
    const comServico = venda("ac1", 7, "MERCADO_LIVRE", "11:00", { itens: [item("p1", 1), item("sv", 1)] });
    const blocoDe = (pode) => {
      const cortada = folhaPeloAcesso({ pedidos: [comServico], produtosPorId: produtos }, pode);
      return montarFolha(cortada.pedidos, cortada.produtosPorId, { agora }).blocos[0];
    };
    const resumoDoBloco = (b) => [b.destinatario, b.endereco, b.cep, b.linhas.map((l) => l.localizacao)];
    conferir("com os dois acessos a folha sai inteira", resumoDoBloco(blocoDe(() => true)), ["Thiago Souza", "Rua das Flores, 120, ap 32 · Centro · Curitiba/PR", "80010-000", ["A9", "Serviço"]]);
    conferir("sem dado.pessoalDoCliente: sem endereço nem CEP, só o nome do comprador", resumoDoBloco(blocoDe((id) => id !== "dado.pessoalDoCliente")), ["Comprador da nota", "", "", ["A9", "Serviço"]]);
    conferir("sem dado.localizacao: nenhuma linha leva a prateleira, e o serviço continua marcado", resumoDoBloco(blocoDe((id) => id !== "dado.localizacao")), ["Thiago Souza", "Rua das Flores, 120, ap 32 · Centro · Curitiba/PR", "80010-000", ["", "Serviço"]]);
    conferir("o corte não mexe no que foi lido do banco", [comServico.enderecoDeEntrega === endereco, produtos.get("p1").localizacao], [true, "A9"]);
    conferir("folha vazia", montarFolha([], produtos, { agora }).blocos, []);
  }

  // -------------------------------------------------------------------------
  // Folha de separacao: o PDF (src/lib/pedidos/folha/pdf.js) e a leitura do banco (folha/banco.js)
  // -------------------------------------------------------------------------
  console.log("\nFolha: PDF");
  {
    const { montarFolha } = await import("../src/lib/pedidos/folha/dados.js");
    const { planoDaFolha, pdfDaFolha, ALTURA_UTIL } = await import("../src/lib/pedidos/folha/pdf.js");
    const { lerVendasDaFolha } = await import("../src/lib/pedidos/folha/banco.js");
    const { fotoParaPdf } = await import("../src/lib/compras/dadosDoPdf.js");
    const agora = new Date("2026-12-05T18:00:00-03:00");
    const produtos = new Map(Array.from({ length: 60 }, (_, i) => ({ id: `p${i + 1}`, sku: String(900100 + i), tituloBase: `Produto de teste ${i + 1}`, localizacao: `A${i + 1}`, tipo: "SIMPLES", pecasProprias: false, servico: false, componentes: [] })).map((x) => [x.id, x]));
    const endereco = { nome: "Thiago Souza", endereco: "Rua das Flores", numero: "120", complemento: "ap 32", bairro: "Centro", cidade: "Curitiba", uf: "PR", cep: "80010000", referencia: null };
    const vendaZZ = (i, linhas, extra = {}) => ({ id: `v${i}`, numeroDaVenda: 300 + i, canal: "MERCADO_LIVRE", origem: "MERCADO_LIVRE", dataDaVenda: new Date(`2026-12-05T10:${String(i).padStart(2, "0")}:00-03:00`), despacharAte: new Date("2026-12-05T19:30:00-03:00"), enderecoDeEntrega: endereco, nomeDoComprador: "Thiago Souza", clienteId: null, documentoDoComprador: null, envio: { tipo: "xd_drop_off" }, pecas: null, observacaoDoCliente: null, observacoes: null, itens: Array.from({ length: linhas }, (_, k) => ({ produtoId: `p${k + 1}`, quantidade: k + 1, quantidadeDoKit: 1, titulo: "x", codigoNaOrigem: "x" })), ...extra });
    const vendasZZ = (n, linhas) => Array.from({ length: n }, (_, i) => vendaZZ(i + 1, linhas));
    const com = (n, linhasPorVenda = 2) => montarFolha(vendasZZ(n, linhasPorVenda), produtos, { agora });
    const cabem = (paginas) => paginas.every((p) => p.every((b) => b.y + b.altura <= ALTURA_UTIL));
    conferir("4 vendas de 2 produtos: uma página", planoDaFolha(com(4)).map((p) => p.length), [4]);
    conferir("5 vendas: duas páginas, bloco inteiro na segunda", planoDaFolha(com(5)).map((p) => p.length), [4, 1]);
    conferir("9 vendas: três páginas", planoDaFolha(com(9)).map((p) => p.length), [4, 4, 1]);
    conferir("nenhum bloco passa do fim da página", [4, 5, 9].map((n) => cabem(planoDaFolha(com(n)))), [true, true, true]);
    conferir("o plano segue a ordem da folha, com todas as linhas de cada venda", planoDaFolha(com(5)).flat().map((b) => [b.numeroDaVenda, b.continuacao, b.deLinha, b.ateLinha]), [301, 302, 303, 304, 305].map((n) => [n, false, 0, 1]));
    conferir("os blocos da mesma página não se encostam (tracejado com 6 mm de cada lado)", planoDaFolha(com(4))[0].every((b, i, lista) => i === 0 || b.y - (lista[i - 1].y + lista[i - 1].altura) >= 34), true);
    // Review Focus 3
    const longa = planoDaFolha(com(1, 60));
    conferir("venda de 60 linhas continua na página seguinte", [longa.length > 1, longa[1][0].continuacao, longa[0][0].ateLinha + 1 === longa[1][0].deLinha], [true, true, true]);
    conferir("venda de 60 linhas: todas saem, nenhuma duas vezes, e nada passa da página", [longa.flat().reduce((soma, b) => soma + (b.ateLinha - b.deLinha + 1), 0), longa.flat().at(-1).ateLinha, cabem(longa)], [60, 59, true]);
    conferir("venda longa depois de uma curta começa em página própria", planoDaFolha(montarFolha([vendaZZ(1, 2), vendaZZ(2, 60)], produtos, { agora })).map((p) => p.map((b) => b.numeroDaVenda))[0], [301]);
    // Review Focus 2
    const nomeDe120 = "Módulo relé de estado sólido com optoacoplador e borne de parafuso para automação residencial e industrial 5V 10A (emoji 😀)".padEnd(120, "!");
    const dificeis = new Map([...produtos, ["px", { id: "px", sku: "ZZ-CODIGO-MUITO-LONGO-123456", tituloBase: nomeDe120, localizacao: "ARMARIO-12-GAVETA-B", tipo: "SIMPLES", pecasProprias: false, servico: false, componentes: [] }]]);
    const vendaDificil = vendaZZ(1, 1, { itens: [{ produtoId: "px", quantidade: 12345, quantidadeDoKit: 1 }], pecas: { pecas: [{ produtoId: "px", falta: 99 }] }, observacaoDoCliente: `😀 Entregar na portaria 【bloco B】. ${"Texto longo do cliente. ".repeat(20)}`.slice(0, 500), observacoes: "Frágil ✂ 🎁", nomeDoComprador: "Nome 😀", enderecoDeEntrega: { ...endereco, nome: "Destinatário com um nome bem comprido que não cabe na linha do cabeçalho da folha 😀", endereco: "Comunidade Urbana Altos de Galópolis, estrada municipal que tem um nome muito grande mesmo", complemento: "galpão dos fundos, portão azul, tocar a campainha duas vezes" } });
    const dificil = montarFolha([vendaDificil], dificeis, { agora });
    conferir("texto longo e emoji não derrubam o PDF", (await pdfDaFolha(dificil)).subarray(0, 5).toString("latin1"), "%PDF-");
    conferir("observação longa faz o bloco crescer", planoDaFolha(dificil)[0][0].altura > planoDaFolha(com(1, 1))[0][0].altura, true);
    conferir("observação gigante (20 mil letras) não trava nem passa da página", cabem(planoDaFolha(montarFolha([vendaZZ(1, 3, { observacaoDoCliente: "palavra ".repeat(2500) })], produtos, { agora }))), true);
    conferir("venda sem linha nenhuma e folha vazia não quebram", [(await pdfDaFolha(montarFolha([vendaZZ(1, 0)], produtos, { agora }))).subarray(0, 5).toString("latin1"), planoDaFolha(montarFolha([], produtos, { agora })), (await pdfDaFolha(montarFolha([], produtos, { agora }))).subarray(0, 5).toString("latin1")], ["%PDF-", [], "%PDF-"]);
    const bytes = await pdfDaFolha(com(5));
    conferir("PDF válido com 2 páginas", [bytes.subarray(0, 5).toString("latin1"), (bytes.toString("latin1").match(/\/Type \/Page\b/g) ?? []).length], ["%PDF-", 2]);
    conferir("PDF da venda de 60 linhas tem as páginas do plano", ((await pdfDaFolha(com(1, 60))).toString("latin1").match(/\/Type \/Page\b/g) ?? []).length, longa.length);
    conferir("foto que falha sai em branco", (await pdfDaFolha(com(1), { fotos: new Map([["p1", null], ["p2", Buffer.from("isto não é imagem")]]) })).length > 0, true);
    conferir("foto do arquivo que não existe vira nulo, sem erro", await fotoParaPdf({ tipo: "arquivo", sku: "ZZ-PED-NAOEXISTE", nome: "0123456789abcdef0123456789abcdef.jpg" }), null);

    // Review Focus 4, no banco: uma paga (kit de composicao), uma em separacao e uma que ja saiu.
    const c1 = await prisma.produto.create({ data: { sku: "ZZ-PED-FC1", tituloBase: "ZZ Ped FC1", localizacao: "B2" } });
    const c2 = await prisma.produto.create({ data: { sku: "ZZ-PED-FC2", tituloBase: "ZZ Ped FC2", localizacao: "A7" } });
    const kit = await prisma.produto.create({ data: { sku: "ZZ-PED-FK", tituloBase: "ZZ Ped FK", tipo: "COMPOSICAO", componentes: { create: [{ componenteId: c1.id, quantidade: 3 }, { componenteId: c2.id, quantidade: 1 }] } } });
    const gravar = async (idExterno, status, produtoId, quantidade) => {
      const n = normalizarPedidoML({ order: fx("ml-order") });
      n.idExterno = n.numero = idExterno;
      n.comprador = { ...n.comprador, documento: null };
      const g = await aplicarPedidoLido(n, {});
      await prisma.pedidoDeVenda.update({ where: { id: g.id }, data: { status, emSeparacao: status === "EM_SEPARACAO" } });
      await prisma.itemDoPedidoDeVenda.updateMany({ where: { pedidoId: g.id }, data: { produtoId, quantidade } });
      return g;
    };
    const statusDe = async (ids) => {
      const achados = await prisma.pedidoDeVenda.findMany({ where: { id: { in: ids } }, select: { id: true, status: true } });
      return ids.map((id) => achados.find((x) => x.id === id)?.status);
    };
    const paga = await gravar("ZZ-PED-G1", "PAGO", kit.id, 2);
    const separando = await gravar("ZZ-PED-G2", "EM_SEPARACAO", c1.id, 1);
    const enviada = await gravar("ZZ-PED-G3", "ENVIADO", c1.id, 1);
    const lidas = await lerVendasDaFolha([paga.id, paga.id, separando.id, enviada.id, "nao-existe"]);
    conferir("qualquer venda, uma vez cada (18/12/2026: o quadradinho vale para todas)", lidas.pedidos.map((x) => x.id).sort(), [paga.id, separando.id, enviada.id].sort());
    conferir("nenhum id válido: lista vazia", (await lerVendasDaFolha(["nao-existe"])).pedidos.length, 0);
    conferir("lista que não é lista: vazia, sem erro", [(await lerVendasDaFolha(null)).pedidos.length, (await lerVendasDaFolha([null, 7, ""])).pedidos.length], [0, 0]);
    const folhaDoBanco = montarFolha(lidas.pedidos, lidas.produtosPorId, { agora, enviosDoRise: lidas.enviosDoRise });
    conferir("as peças do kit de composição vêm do banco, na ordem da localização", folhaDoBanco.blocos.find((b) => b.id === paga.id).linhas.map((l) => `${l.localizacao} ${l.codigo} x${l.quantidade}`), ["A7 ZZ-PED-FC2 x2", "B2 ZZ-PED-FC1 x6"]);
    conferir("as fotos vêm num mapa (produto sem foto fica de fora)", [lidas.fotos instanceof Map, lidas.fotos.size], [true, 0]);
    // a rota só lê: ler e desenhar a folha de uma venda paga não a marca
    await pdfDaFolha(folhaDoBanco, { fotos: lidas.fotos });
    conferir("ler e desenhar não muda o status", await statusDe([paga.id, separando.id]), ["PAGO", "EM_SEPARACAO"]);
  }

  console.log("\nFolha: marcar, desfazer e lista");
  {
    const bancoF = await import("../src/lib/pedidos/banco.js");
    const { projetarLinhaDaLista } = await import("../src/lib/pedidos/projecao.js");
    // Datas longe de hoje: os pedidos de verdade do banco entram iguais nas contas de antes e de depois.
    const agora = new Date("2031-03-10T18:00:00-03:00");
    const prazo = new Date("2031-03-10T19:30:00-03:00");
    const depoisDoPrazo = new Date("2031-03-10T20:00:00-03:00");
    const pA = await prisma.produto.findUnique({ where: { sku: "ZZ-PED-A" }, select: { id: true } });
    const pB = await prisma.produto.findUnique({ where: { sku: "ZZ-PED-B" }, select: { id: true } });
    const gravar = async (idExterno, status, extra = {}) => {
      const n = normalizarPedidoML({ order: fx("ml-order") });
      n.idExterno = n.numero = idExterno;
      n.comprador = { ...n.comprador, documento: null };
      const g = await aplicarPedidoLido(n, {});
      await prisma.pedidoDeVenda.update({ where: { id: g.id }, data: { status, emSeparacao: status === "EM_SEPARACAO", statusDoEnvio: status === "ENVIADO" ? "POSTADO" : "A_POSTAR", despacharAte: prazo, ...extra } });
      await prisma.itemDoPedidoDeVenda.updateMany({ where: { pedidoId: g.id }, data: { produtoId: pA.id, quantidade: 1, quantidadeDoKit: 1 } });
      return g;
    };
    const statusDe = async (ids) => {
      const achados = await prisma.pedidoDeVenda.findMany({ where: { id: { in: ids } }, select: { id: true, status: true } });
      return ids.map((id) => achados.find((x) => x.id === id)?.status);
    };
    // Sem falta gravada: as pecas lidas na criacao dependem do estoque e das vendas de verdade do banco do PC.
    const paga = await gravar("ZZ-PED-H1", "PAGO", { pecas: { falta: false, pecas: [] } });
    const semPeca = await gravar("ZZ-PED-H2", "AGUARDANDO_PECAS", { pecas: { falta: true, pecas: [{ produtoId: pA.id, sku: "ZZ-PED-A", falta: 2 }] } });
    const separando = await gravar("ZZ-PED-H3", "EM_SEPARACAO");
    const enviada = await gravar("ZZ-PED-H4", "ENVIADO");
    await prisma.itemDoPedidoDeVenda.create({ data: { pedidoId: semPeca.id, ordem: 1, produtoId: pB.id, codigoNaOrigem: "ZZ-PED-B", titulo: "ZZ Ped B", quantidade: 2, precoUnitario: 5, desconto: 0, total: 10 } });
    const hojeAntesDeMarcar = await bancoF.contarEnviosDeHoje(agora);
    conferir("Enviar hoje mantém a venda em separação até a postagem; a enviada sai", (await listarPedidosDeVenda({ busca: "ZZ-PED-H", despacho: "hoje", agora })).linhas.map((l) => l.numero).sort(), ["ZZ-PED-H1", "ZZ-PED-H2", "ZZ-PED-H3"]);
    const { total: separandoAntes, atrasadas: atrasadasAntes } = await bancoF.contarEmSeparacao(agora);

    const m = await bancoF.marcarParaAFolha([paga.id, semPeca.id, separando.id, enviada.id, "nao-existe"]);
    conferir("marca só as pagas e as que aguardam peças", m.marcadas.sort(), [paga.id, semPeca.id].sort());
    conferir("as marcadas ficam em separação; a enviada não muda", await statusDe([paga.id, semPeca.id, enviada.id]), ["EM_SEPARACAO", "EM_SEPARACAO", "ENVIADO"]);
    conferir("grava a mesma marca do botão Marcar em separação", (await prisma.pedidoDeVenda.findMany({ where: { id: { in: m.marcadas } }, select: { emSeparacao: true } })).map((x) => x.emSeparacao), [true, true]);
    await bancoF.desmarcarDaFolha(m.marcadas);
    conferir("Desfazer devolve cada uma ao status de antes", await statusDe([paga.id, semPeca.id, separando.id]), ["PAGO", "AGUARDANDO_PECAS", "EM_SEPARACAO"]);
    conferir("Desfazer tira a marca", (await prisma.pedidoDeVenda.findMany({ where: { id: { in: m.marcadas } }, select: { emSeparacao: true } })).map((x) => x.emSeparacao), [false, false]);
    conferir("lista que não é lista: nada marcado, sem erro", [(await bancoF.marcarParaAFolha(null)).marcadas, (await bancoF.desmarcarDaFolha([null, 7, ""])).desmarcadas], [[], []]);
    // Review Focus 1
    const [x, y] = await Promise.all([bancoF.marcarParaAFolha([paga.id]), bancoF.marcarParaAFolha([paga.id])]);
    conferir("dois cliques ao mesmo tempo: a venda é de um só", [...x.marcadas, ...y.marcadas], [paga.id]);
    await bancoF.desmarcarDaFolha((x.marcadas.length ? y : x).marcadas);
    conferir("o Desfazer de quem não marcou não desmarca", await statusDe([paga.id]), ["EM_SEPARACAO"]);

    const deHoje = await listarPedidosDeVenda({ despacho: "hoje", agora, porPagina: 500 });
    const linhaDeDoisItens = deHoje.linhas.find((l) => l.id === semPeca.id);
    const comum = await listarPedidosDeVenda({ busca: "ZZ-PED-H", ordenar: "venda", direcao: "desc" });
    const linhaDaListaComum = comum.linhas.find((l) => l.id === semPeca.id);
    conferir("imprimir a folha não muda o total do Enviar hoje, só o sem folha", await bancoF.contarEnviosDeHoje(agora), { total: hojeAntesDeMarcar.total, semFolha: hojeAntesDeMarcar.semFolha - 1 });
    conferir("a impressa aparece no Enviar hoje e no Em separação", [deHoje.linhas.some((l) => l.id === paga.id), (await listarPedidosDeVenda({ busca: "ZZ-PED-H1", despacho: "separacao", agora })).total], [true, 1]);
    {
      const { faltaImprimirAFolha } = await import("../src/lib/pedidos/folha/dados.js");
      conferir("o quadradinho do topo marca só as sem folha", deHoje.linhas.filter((l) => l.numero.startsWith("ZZ-PED-H") && faltaImprimirAFolha(l)).map((l) => l.numero), ["ZZ-PED-H2"]);
      conferir("falta a folha: em separação, conferida e enviada não", [{ status: "PAGO" }, { status: "PAGO", conferida: true }, { status: "EM_SEPARACAO" }, { status: "ENVIADO" }, null].map(faltaImprimirAFolha), [true, false, false, false, false]);
    }
    conferir("Enviar hoje traz todos os itens da venda", linhaDeDoisItens.itens.map((i) => i.sku), ["ZZ-PED-A", "ZZ-PED-B"]);
    conferir("o item da lista tem o formato do primeiro item", Object.keys(linhaDeDoisItens.itens[0]).sort(), Object.keys(linhaDeDoisItens.item).sort());
    conferir("fora do Enviar hoje a linha não leva a lista de itens", "itens" in linhaDaListaComum, false);
    conferir("venda de vários produtos leva os itens do Diversos", linhaDaListaComum.diversos.map((i) => i.sku), ["ZZ-PED-A", "ZZ-PED-B"]);
    conferir("no Enviar hoje a linha não leva o Diversos", "diversos" in linhaDeDoisItens, false);
    conferir("venda de um produto só não leva o Diversos", comum.linhas.filter((l) => l.diversos).every((l) => l.diversos.length > 1), true);
    conferir("Em separação: total e atrasadas", await bancoF.contarEmSeparacao(agora), { total: separandoAntes + 1, atrasadas: atrasadasAntes });
    conferir("Em separação com prazo vencido conta como atrasada", (await bancoF.contarEmSeparacao(depoisDoPrazo)).atrasadas, atrasadasAntes + 2);
    const emSeparacao = await listarPedidosDeVenda({ despacho: "separacao", agora, porPagina: 500, desde: new Date("2020-01-01"), ate: new Date("2020-01-02") });
    conferir("filtro Em separação lista só elas e as conferidas que não saíram", emSeparacao.linhas.every((l) => l.status === "EM_SEPARACAO" || l.conferida), true);
    conferir("filtro Em separação ignora o período e traz as duas de teste", emSeparacao.linhas.filter((l) => l.numero.startsWith("ZZ-PED-H")).map((l) => l.numero).sort(), ["ZZ-PED-H1", "ZZ-PED-H3"]);

    const linha = comum.linhas.find((l) => l.id === paga.id);
    const n = linha.numeroDaVenda;
    const numerosEmOrdemDecrescente = (await prisma.pedidoDeVenda.findMany({ where: { numero: { startsWith: "ZZ-PED-H" } }, orderBy: { numeroDaVenda: "desc" }, select: { numeroDaVenda: true } })).map((p) => p.numeroDaVenda);
    conferir("a linha traz o número da venda", typeof linha.numeroDaVenda, "number");
    conferir("ordena pela venda", comum.linhas.map((l) => l.numeroDaVenda), numerosEmOrdemDecrescente);
    conferir("busca pelo número da venda", (await listarPedidosDeVenda({ busca: String(n), porPagina: 500 })).linhas.some((l) => l.id === paga.id), true);
    conferir("busca por PV + número", (await listarPedidosDeVenda({ busca: `pv${n}` })).linhas.map((l) => l.id), [paga.id]);
    conferir("busca pelo código lido das barras (maiúsculas e espaço)", (await listarPedidosDeVenda({ busca: ` PV${n} ` })).linhas.map((l) => l.id), [paga.id]);
    // A tela de Vendas sempre manda o periodo (o ultimo mes); a folha na mao pode ser de uma venda de antes dele.
    conferir("o código da folha acha a venda fora do período", (await listarPedidosDeVenda({ busca: `PV${n}`, desde: "2026-11-05", ate: "2026-12-05" })).linhas.map((l) => l.id), [paga.id]);
    conferir("a busca só pelo número continua dentro do período", (await listarPedidosDeVenda({ busca: String(n), desde: "2026-11-05", ate: "2026-12-05", porPagina: 500 })).linhas.some((l) => l.id === paga.id), false);
    conferir("número do canal com 16 dígitos não dá erro", Array.isArray((await listarPedidosDeVenda({ busca: "2000016453719723" })).linhas), true);
    const semLocalizacao = (id) => id !== "dado.localizacao";
    const comLocal = { ...linhaDeDoisItens, item: { ...linhaDeDoisItens.item, localizacao: "A1" }, itens: linhaDeDoisItens.itens.map((i) => ({ ...i, localizacao: "A1" })) };
    conferir("sem dado.localizacao, nenhum item da linha leva a localização", projetarLinhaDaLista(comLocal, semLocalizacao).itens.map((i) => i.localizacao), [null, null]);
    conferir("com dado.localizacao a lista de itens vai inteira", projetarLinhaDaLista(comLocal, () => true).itens.map((i) => i.localizacao), ["A1", "A1"]);

    // As observacoes internas do Rise (a caixa da tela da venda); fora da folha desde 24/12/2026.
    const v = enviada;
    conferir("salva aparado e devolve o anterior", [await bancoF.salvarObservacoes(v.id, "  Frágil  "), (await lerPedidoDeVenda(v.id)).observacoes], [{ ok: true, anterior: null }, "Frágil"]);
    conferir("vazio apaga", [(await bancoF.salvarObservacoes(v.id, "   ")).anterior, (await lerPedidoDeVenda(v.id)).observacoes], ["Frágil", null]);
    conferir("mais de 500 é recusado", await bancoF.salvarObservacoes(v.id, "x".repeat(501)), { ok: false, erro: "Observações com no máximo 500 caracteres." });
    conferir("500 exatos cabem", (await bancoF.salvarObservacoes(v.id, "x".repeat(500))).ok, true);
    conferir("venda que não existe", (await bancoF.salvarObservacoes("nao-existe", "a")).ok, false);
    conferir("texto que não é texto: recusado sem erro", (await bancoF.salvarObservacoes(v.id, { a: 1 })).ok, false);

    // O selo "Conferida" (conferencia de vendas, entrega 1): a lista, a venda e o MCP dizem se a conferencia fechou.
    const mcpConf = await import("../src/lib/mcp/pedidosDeVenda.js");
    const concluidaEm = new Date("2026-12-05T17:30:00Z");
    await prisma.conferenciaDeVenda.create({ data: { pedidoId: v.id, situacao: "CONCLUIDA", iniciadaPor: "zz-ped", concluidaPor: "zz-ped", concluidaEm } });
    const numeroDe = async (pedido) => (await prisma.pedidoDeVenda.findUnique({ where: { id: pedido.id }, select: { numero: true } })).numero;
    const linhaConferida = async (pedido) => (await listarPedidosDeVenda({ busca: await numeroDe(pedido), desde: new Date("2000-01-01"), ate: new Date("2100-01-01"), porPagina: 500 })).linhas.find((l) => l.id === pedido.id)?.conferida;
    conferir("lista: a conferida vem marcada e a outra não", [await linhaConferida(v), await linhaConferida(paga)], [true, false]);
    // Os passos da venda (entrega 3a) vem junto; aqui so o que o selo mostra.
    const { passos: passosDaVenda, ...doSelo } = (await lerPedidoDeVenda(v.id)).conferencia;
    conferir("venda: situação, quem e quando", [doSelo.situacao, doSelo.concluidaPor, doSelo.concluidaEm, doSelo.embalagem, Array.isArray(passosDaVenda)], ["CONCLUIDA", "zz-ped", concluidaEm, null, true]);
    conferir("venda sem conferência: null", (await lerPedidoDeVenda(paga.id)).conferencia, null);
    conferir("MCP ler: a conferência da venda", (await mcpConf.lerPedidoDeVenda({ pedido: await numeroDe(v) }, { pode: () => true })).conferencia, { situacao: "CONCLUIDA", concluidaPor: "zz-ped", concluidaEm: concluidaEm.toISOString(), embalagem: null, nota: null, comoVai: "TRANSPORTADORA", etiqueta: null });
    // Entrega 3a: a nota que a conferência vê e o Como vai escolhido, só leitura.
    {
      const nfAntes = (await prisma.pedidoDeVenda.findUnique({ where: { id: v.id }, select: { nf: true } })).nf;
      try {
        await prisma.pedidoDeVenda.update({ where: { id: v.id }, data: { nf: { origem: "MERCADO_LIVRE", numero: "4182", serie: "2", chave: null, status: "authorized" } } });
        await prisma.conferenciaDeVenda.update({ where: { pedidoId: v.id }, data: { comoVai: "MOTOBOY" } });
        const lida = (await mcpConf.lerPedidoDeVenda({ pedido: await numeroDe(v) }, { pode: () => true })).conferencia;
        conferir("MCP ler: a nota e o Como vai da conferência", [lida.nota, lida.comoVai], [{ numero: "4182", serie: "2", situacao: "authorized" }, "MOTOBOY"]);
        conferir("venda: a conferência leva o id (o Reenviar e-mail do rodapé)", typeof (await lerPedidoDeVenda(v.id)).conferencia.id, "string");
      } finally {
        await prisma.pedidoDeVenda.update({ where: { id: v.id }, data: { nf: nfAntes ?? Prisma.DbNull } });
        await prisma.conferenciaDeVenda.update({ where: { pedidoId: v.id }, data: { comoVai: null } });
      }
    }
    conferir("MCP ler sem conferência: null", (await mcpConf.lerPedidoDeVenda({ pedido: await numeroDe(paga) }, { pode: () => true })).conferencia, null);
    // A embalagem (entrega 2): a venda e o MCP mostram o numero da caixa e o peso.
    const caixaZZ = await prisma.caixaDeEnvio.create({ data: { numero: 971, nome: "CX ZZ-PED 30x20x10", comprimentoCm: 30, larguraCm: 20, alturaCm: 10, pesoVazioKg: 0.1 } });
    try {
      await prisma.conferenciaDeVenda.update({ where: { pedidoId: v.id }, data: { embalagemId: caixaZZ.id, pesoKg: 0.35 } });
      conferir("venda: a embalagem", (await lerPedidoDeVenda(v.id)).conferencia.embalagem, { id: caixaZZ.id, numero: 971, tipo: "CAIXA", nome: "CX ZZ-PED 30x20x10", comprimentoCm: 30, larguraCm: 20, alturaCm: 10, pesoKg: 0.35 });
      conferir("MCP ler: a embalagem", (await mcpConf.lerPedidoDeVenda({ pedido: await numeroDe(v) }, { pode: () => true })).conferencia.embalagem, { numero: 971, tipo: "CAIXA", nome: "CX ZZ-PED 30x20x10", pesoKg: 0.35 });
    } finally {
      await prisma.conferenciaDeVenda.update({ where: { pedidoId: v.id }, data: { embalagemId: null, pesoKg: null } });
      await prisma.caixaDeEnvio.delete({ where: { id: caixaZZ.id } });
    }
    await prisma.conferenciaDeVenda.update({ where: { pedidoId: v.id }, data: { situacao: "ABERTA", concluidaPor: null, concluidaEm: null } });
    conferir("lista: conferência aberta não é conferida", await linhaConferida(v), false);
  }

  // Marcador: os blocos seguintes entram acima desta linha.
} finally {
  if (!manter) await limpar();
  if (etiquetasDoDono.length) await prisma.produto.updateMany({ where: { id: { in: etiquetasDoDono } }, data: { ativo: true } });
  await prisma.$disconnect();
}

console.log(`\n${falhas === 0 ? "Tudo certo." : `${falhas} falha(s).`}`);
process.exit(falhas === 0 ? 0 : 1);
