import "dotenv/config";

/**
 * Testes do Pagali (Contas a receber, 25/12/2026): o conector so de leitura e a credencial que nunca pode vazar.
 * SEM rede: o Pagali e um servidor falso nesta maquina.
 *
 *   npm run teste:pagali
 *
 * So escreve a Conexao PAGALI (devolvida no fim, se o dono ja a tiver), o usuario zz-pagali e as linhas de LogIntegracao e
 * de Atividade da propria rodada, apagados no fim.
 */

// As acoes da tela rodam aqui sem o Next: ver o mesmo trecho no teste-atividades.
globalThis.AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;

const { register } = await import("node:module");
const { pathToFileURL } = await import("node:url");
register(new URL("./resolver-alias.js", import.meta.url), pathToFileURL("./"));

let falhas = 0;
let total = 0;
function conferir(nome, obtido, esperado) {
  total++;
  const ok = JSON.stringify(obtido) === JSON.stringify(esperado);
  if (!ok) falhas++;
  escrever(`${ok ? "ok   " : "FALHA"} ${nome}${ok ? "" : ` -> obtido ${JSON.stringify(obtido)}, esperado ${JSON.stringify(esperado)}`}`);
}
const lancou = async (trabalho) => {
  try {
    await trabalho();
    return null;
  } catch (erro) {
    return erro.message;
  }
};

// Tudo o que o codigo escrever no console durante o teste fica guardado: a credencial nao pode aparecer la.
const escrever = console.log.bind(console);
const noConsole = [];
for (const nome of ["log", "info", "warn", "error", "debug"]) console[nome] = (...partes) => noConsole.push(partes.map((p) => (p instanceof Error ? p.stack : typeof p === "string" ? p : JSON.stringify(p))).join(" "));

const CHAVE = "ipsp_ZZtesteChave0123456789";
const SEGREDO = "zzSegredoDoPagali_9876543210abcdef";

const { criarPagaliFalso, CLIENTE_DO_FALSO } = await import("./lib/pagaliFalso.js");
const http = await import("node:http");
const falso = await criarPagaliFalso({ chave: CHAVE, segredo: SEGREDO });
process.env.PAGALI_URL = falso.url;

const pagali = await import("../src/lib/integracoes/pagali.js");
const { clientePagali, conector, enderecoDoPagali, lerRecebiveisPagali, lerTransacoesPagali, salvarCredenciais, testarPagali } = pagali;
const { desconectar, lerConexao, lerSegredo, listarConexoes, registrarTeste, salvarConexao } = await import("../src/lib/integracoes/conexoes.js");
const { conectores, obterConector } = await import("../src/lib/integracoes/registro.js");
const { prisma } = await import("../src/lib/db.js");

// O dinheiro da venda da Loja Integrada (T4, 25/12/2026): regra pura, sem banco. So casa o que foi medido na VPS; o resto fica
// para a conferencia a mao, com o motivo.
{
  const { formaDoPagamentoLI, intermediarioDaLI, resumoDoCartaoLI, resumoDoPagali } = await import("../src/lib/pedidos/pagamentoLI.js");
  const agora = new Date("2026-12-25T12:00:00Z");
  conferir("LI: forma do pagamento nas chaves das Taxas", ["instantPayment", "creditCard", "debitCard", "bankSlip", "pix", "CARTAO_CREDITO", "xyz", null].map((tipo) => formaDoPagamentoLI(tipo)), ["pix", "cartao_credito", "cartao_debito", "boleto", "pix", "cartao_credito", null, null]);
  const doPedido = (mais = {}) => ({ numero: "1420", total: 129.9, pagamento: [{ tipo: "instantPayment", codigo: "proxy-pagali-v2-pix", transacaoId: "tx1" }], ...mais });
  const cartao = { tipo: "creditCard", codigo: "proxy-mercadopago-v1-cartao", transacaoId: "99" };
  conferir("LI: quem recebeu", [
    intermediarioDaLI(doPedido().pagamento).origem,
    intermediarioDaLI([cartao]).origem,
    intermediarioDaLI([{ tipo: "boleto", codigo: "proxy-pagali-v2-boleto", transacaoId: "t" }]),
    intermediarioDaLI([{ ...cartao, transacaoId: null }]),
    intermediarioDaLI([cartao, cartao]).origem,
    intermediarioDaLI([]).origem,
  ], ["PAGALI", "MERCADO_PAGO", { origem: null, motivo: "Forma de pagamento que o Rise ainda não confere sozinho" }, { origem: null, motivo: "O pagamento veio sem o número da transação" }, null, null]);

  const transacao = { id: "tx1", externalId: "1420", status: "paid", metodo: "pix", valor: 129.9, valorEstornado: 0 };
  const recebivel = { id: "r1", transacaoId: "tx1", status: "paid", tipo: "credit", metodo: "pix", valor: 129.9, taxa: 1.29, taxaDeAntecipacao: 0, pagamentoEm: "2026-12-20T03:00:00.000Z" };
  const pagali = (t = {}, r = {}, pedido = {}) => resumoDoPagali({ ...doPedido(pedido), transacoes: [{ ...transacao, ...t }], recebiveis: [{ ...recebivel, ...r }] }, { agora });
  conferir("Pagali: Pix pago", pagali(), { origem: "PAGALI", liquido: 128.61, taxa: 1.29, liberacao: "2026-12-20T03:00:00.000Z", liberado: true, estornado: false, estornoParcial: false, emMediacao: false, motivo: null, lidoEm: "2026-12-25T12:00:00.000Z" });
  conferir("Pagali: ainda a cair nao esta liberado", [pagali({}, { status: "waiting_funds" }).liquido, pagali({}, { status: "waiting_funds" }).liberado], [128.61, false]);
  const semCasar = (resumo) => [resumo.liquido, resumo.taxa, resumo.liberado, Boolean(resumo.motivo)];
  const NADA = [null, null, false, true];
  conferir("Pagali: o que nao casa fica sem credito", [
    pagali({ externalId: "1421" }), pagali({ id: "outra" }), pagali({ valor: 129.8 }), pagali({ status: "expired" }), pagali({ metodo: "boleto" }),
    pagali({}, { valor: 100 }), pagali({}, { tipo: "debit" }), pagali({}, { status: "canceled" }), pagali({}, { transacaoId: "tx9" }), pagali({}, { taxa: null }), pagali({}, { pagamentoEm: null }), pagali({}, { taxa: 200 }),
    resumoDoPagali({ ...doPedido(), transacoes: [], recebiveis: [] }, { agora }),
    resumoDoPagali({ ...doPedido(), transacoes: [transacao], recebiveis: [] }, { agora }),
    resumoDoPagali({ ...doPedido(), transacoes: [transacao], recebiveis: [recebivel, { ...recebivel, id: "r2" }] }, { agora }),
  ].map(semCasar), Array(15).fill(NADA));
  conferir("Pagali: estorno total e parcial nunca liberam", [pagali({ status: "refunded", valorEstornado: 129.9 }), pagali({ valorEstornado: 10 })].map((r) => [r.estornado, r.estornoParcial, r.liquido, r.liberado]), [[true, false, null, false], [true, true, null, false]]);

  const pagamento = { id: 99, status: "approved", external_reference: "1427", transaction_amount: 100, transaction_amount_refunded: 0, transaction_details: { net_received_amount: 96.02 }, fee_details: [{ type: "mercadopago_fee", amount: 3.98, fee_payer: "collector" }, { type: "financing_fee", amount: 7, fee_payer: "payer" }], money_release_date: "2027-01-10T10:00:00.000-04:00", money_release_status: "released" };
  const mp = (p = {}) => resumoDoCartaoLI({ numero: "1427", total: 100, pagamento: [cartao], pagamentoMP: p === null ? null : { ...pagamento, ...p } }, { agora });
  conferir("cartao: liberado", mp(), { origem: "MERCADO_PAGO", liquido: 96.02, taxa: 3.98, liberacao: "2027-01-10T10:00:00.000-04:00", liberado: true, estornado: false, estornoParcial: false, emMediacao: false, motivo: null, lidoEm: "2026-12-25T12:00:00.000Z" });
  conferir("cartao: a liberar", [mp({ money_release_status: "pending" }).liquido, mp({ money_release_status: "pending" }).liberado], [96.02, false]);
  conferir("cartao: o que nao casa fica sem credito", [mp(null), mp({ id: 98 }), mp({ external_reference: "1428" }), mp({ transaction_amount: 99 }), mp({ status: "rejected" }), mp({ status: "cancelled" }), mp({ fee_details: [] }), mp({ transaction_details: {} }), mp({ money_release_date: null })].map(semCasar), Array(9).fill(NADA));
  conferir("cartao: recusado nao e estorno", [mp({ status: "rejected" }).estornado, mp({ status: "cancelled" }).estornado], [false, false]);
  conferir("cartao: estorno, contestacao e mediacao", [mp({ status: "refunded", transaction_amount_refunded: 100 }), mp({ transaction_amount_refunded: 20 }), mp({ status: "charged_back" }), mp({ status: "in_mediation" })].map((r) => [r.estornado, r.estornoParcial, r.emMediacao, r.liquido, r.liberado]), [[true, false, false, null, false], [true, true, false, null, false], [true, false, false, null, false], [true, false, true, null, false]]);
}

const conexaoDoDono = await prisma.conexao.findUnique({ where: { servico: "PAGALI" } });
const inicio = new Date();
const linhasDoLog = () => prisma.logIntegracao.findMany({ where: { servico: "PAGALI", criadoEm: { gte: inicio } }, orderBy: { criadoEm: "asc" } });
const doLogDeAtividades = { acao: { startsWith: "integracao.pagali." }, quando: { gte: inicio } };
const limparLogin = async () => {
  await prisma.usuarioRise.deleteMany({ where: { login: "zz-pagali" } });
  await prisma.funcaoRise.deleteMany({ where: { nome: "ZZ Pagali" } });
};
const limparConexao = () => prisma.conexao.deleteMany({ where: { servico: "PAGALI" } });

try {
  await limparConexao();
  await limparLogin();

  // --- sem credencial ---------------------------------------------------------------------------------------------
  conferir("sem chave: o teste diz para cadastrar, sem lancar", await testarPagali(), { ok: false, erro: "Pagali não conectado. Cole a chave e o segredo em Integrações." });
  conferir("sem chave: nada sai para a rede", falso.pedidos.length, 0);

  // --- guardar ----------------------------------------------------------------------------------------------------
  conferir("guardar sem o segredo e recusado", await lancou(() => salvarCredenciais({ apiKey: CHAVE, apiSecret: "" })), "Informe a chave e o segredo do Pagali.");
  const comLixo = await lancou(() => salvarCredenciais({ apiKey: CHAVE, apiSecret: `${SEGREDO}\né` }));
  conferir("segredo com espaco, quebra de linha ou acento e recusado, sem repeti-lo na mensagem", [comLixo, comLixo?.includes(SEGREDO)], ["A chave ou o segredo do Pagali tem um caractere inválido. Copie de novo no painel, sem espaços.", false]);
  conferir("nada foi gravado na recusa", await prisma.conexao.count({ where: { servico: "PAGALI" } }), 0);

  await salvarCredenciais({ apiKey: ` ${CHAVE} `, apiSecret: `${SEGREDO}\n` });
  conferir("guarda a chave e o segredo aparados", await lerSegredo("PAGALI"), { apiKey: CHAVE, apiSecret: SEGREDO });
  const gravada = await prisma.conexao.findUnique({ where: { servico: "PAGALI" } });
  conferir("no banco fica cifrado", [JSON.stringify(gravada).includes(CHAVE), JSON.stringify(gravada).includes(SEGREDO), gravada.status], [false, false, "CONECTADO"]);

  // --- cliente: so GET, so o Pagali ----------------------------------------------------------------------------------
  conferir("o cliente so tem get", Object.keys(clientePagali()), ["get"]);
  conferir(
    "o modulo nao exporta nada que escreva no Pagali",
    Object.keys(pagali).sort(),
    ["clientePagali", "conector", "enderecoDoPagali", "lerRecebiveisPagali", "lerTransacoesPagali", "salvarCredenciais", "testar", "testarPagali"],
  );
  await clientePagali().get("/v1/balance", { a: 1, vazio: "", nulo: null }, { metodo: "POST" });
  conferir("o pedido e GET com o Authorization exato, e o vazio fica fora da query", falso.ultimo(), { metodo: "GET", caminho: "/v1/balance", query: { a: "1" }, authorization: `Bearer ${CHAVE}.${SEGREDO}` });

  const antes = falso.pedidos.length;
  const ruins = ["https://exemplo.invalid/v1/balance", "//exemplo.invalid/v1/balance", "v1/balance", "/v2/balance", "/v1/../v2/balance", "/v1/..//exemplo.invalid/x", "@exemplo.invalid/v1/", "/v1/balance?x=1", "/v1/balance#x", null, undefined, { toString: () => "/v1/balance" }];
  const recusas = [];
  for (const caminho of ruins) recusas.push(await lancou(() => clientePagali().get(caminho)));
  conferir("caminho que nao e /v1/... do proprio Pagali e recusado", recusas, ruins.map(() => "Caminho inválido para o Pagali: use só /v1/..."));
  conferir("e nada saiu para a rede", falso.pedidos.length, antes);

  conferir("endereco: producao por padrao", enderecoDoPagali({}), "https://api.pagali.com.br");
  conferir("PAGALI_URL so vale nesta maquina (o teste)", enderecoDoPagali({ PAGALI_URL: "http://127.0.0.1:4000" }), "http://127.0.0.1:4000");
  conferir("PAGALI_URL de outro servidor e ignorado: a credencial iria para la", ["https://exemplo.invalid", "http://127.0.0.1.exemplo.invalid", "http://127.0.0.1@exemplo.invalid", "lixo"].map((PAGALI_URL) => enderecoDoPagali({ PAGALI_URL })), Array(4).fill("https://api.pagali.com.br"));

  // --- trocar a chave: a nova e testada ANTES de ocupar o lugar da que funciona -------------------------------------
  const guardada = async () => (await lerSegredo("PAGALI"))?.apiSecret;
  const NOVO = "zzSegredoNovoQueNaoPodeVazar";
  const trocar = (apiSecret) => lancou(() => salvarCredenciais({ apiKey: CHAVE, apiSecret }));
  conferir("chave nova recusada nao apaga a boa", [await trocar(NOVO), await guardada() === SEGREDO], ["A chave nova foi recusada; a anterior continua valendo.", true]);
  await registrarTeste("PAGALI", { ok: false, conta: null, erro: "Não foi possível falar com o Pagali. Tente de novo mais tarde." });
  falso.responderCom(400, {});
  conferir("sem conseguir testar a nova, a boa fica", [await trocar(NOVO), await guardada() === SEGREDO], ["O Pagali respondeu com erro (HTTP 400). Tente de novo mais tarde. A chave anterior continua guardada.", true]);
  await registrarTeste("PAGALI", { ok: false, conta: null, erro: "Chave do Pagali recusada." });
  conferir("a anterior ja recusada: nao diz que ela vale", [await trocar(NOVO), await guardada() === SEGREDO], ["A chave nova também foi recusada.", true]);
  falso.responderCom(400, {});
  conferir("a anterior ja recusada da lugar a nova, mesmo sem teste", [await trocar(NOVO), await guardada() === NOVO], [null, true]);
  await limparConexao();
  conferir("a primeira chave, recusada, nao e guardada", [await trocar(NOVO), await guardada() ?? null], ["Chave do Pagali recusada.", null]);
  falso.responderCom(400, {});
  conferir("a primeira chave, com o Pagali com problema, e guardada (o segredo so aparece uma vez)", [await trocar(SEGREDO), await guardada() === SEGREDO], [null, true]);

  // --- redirecionamento: a credencial nao acompanha para outro servidor.
  const noOutro = [];
  const outro = http.createServer((pedido, resposta) => {
    noOutro.push(pedido.headers.authorization ?? "sem authorization");
    resposta.end("{}");
  });
  await new Promise((pronto) => outro.listen(0, "127.0.0.1", pronto));
  falso.responderCom(302, "", { Location: `http://localhost:${outro.address().port}/v1/balance` });
  conferir("redirecionamento nao e seguido", await testarPagali(), { ok: false, erro: "O Pagali respondeu com erro (HTTP 302). Tente de novo mais tarde." });
  conferir("o outro servidor nao recebeu nada", noOutro, []);
  await new Promise((pronto) => outro.close(pronto));

  // --- teste da conexao ---------------------------------------------------------------------------------------------
  conferir("o saldo vem em reais (centavos na API)", await testarPagali(), { ok: true, saldo: 123.45 });
  falso.responderCom(200, {});
  conferir("resposta sem saldo: conectou, saldo desconhecido (nunca zero)", await testarPagali(), { ok: true, saldo: null });
  falso.responderCom(200, "<html>login</html>");
  conferir("resposta que nao e a da API nao passa por conectada", await testarPagali(), { ok: false, erro: "O Pagali respondeu num formato inesperado." });
  falso.responderCom(403, { code: "FORBIDDEN", message: "x" });
  conferir("403 fala da permissao da chave", await testarPagali(), { ok: false, erro: "O Pagali recusou o acesso: a chave não tem permissão para esta leitura ou só vale para outro IP." });

  const doCartao = await conector.testar();
  conferir("o cartao mostra a conta e o saldo", { ...doCartao, latenciaMs: typeof doCartao.latenciaMs }, { ok: true, conta: "Chave válida", detalhe: "Saldo disponível: R$123,45", latenciaMs: "number" });
  conferir("o saldo e dado financeiro: a acao o corta de quem nao ve", conector.detalheExige, "dado.financeiro");

  // --- chave errada, com a API repetindo a credencial na resposta ---------------------------------------------------
  const ERRADO = "zz/Segredo+ErradoQueTambemNaoPodeVazar";
  await registrarTeste("PAGALI", await conector.testar());
  conferir("com o teste bom o cartao mostra a conta", (await lerConexao("PAGALI")).contaExterna, "Chave válida");
  await salvarConexao("PAGALI", { segredo: { apiKey: CHAVE, apiSecret: ERRADO } });
  falso.responderCom(401, `{"code":"UNAUTHORIZED","message":"bad ${ERRADO.replaceAll("/", "\\/")}"}`);
  await testarPagali();
  const recusado = await conector.testar();
  conferir("401 vira mensagem clara", recusado, { ok: false, erro: "Chave do Pagali recusada.", conta: null, latenciaMs: recusado.latenciaMs });
  await registrarTeste("PAGALI", recusado);
  const comErro = await lerConexao("PAGALI");
  conferir("a chave recusada fica guardada (o segredo so aparece uma vez no Pagali) e a tela sabe disso", [comErro.status, Boolean(comErro.conectadoEm), (await lerSegredo("PAGALI"))?.apiSecret === ERRADO], ["ERRO", true, true]);
  conferir("e a conta some: 'Chave válida' nunca fica ao lado de 'Erro'", comErro.contaExterna, null);
  await salvarCredenciais({ apiKey: CHAVE, apiSecret: SEGREDO });
  const colada = await lerConexao("PAGALI");
  conferir("colar de novo limpa o erro e a conta antigos", [colada.status, colada.ultimoErro, colada.contaExterna], ["CONECTADO", null, null]);

  // --- leituras ----------------------------------------------------------------------------------------------------
  const transacoes = await lerTransacoesPagali({ externalId: "1420", de: new Date("2026-12-20T03:00:00Z"), ate: new Date("2026-12-22T02:59:59Z"), metodo: ["pix", "boleto"], pagina: 1 });
  conferir("transacoes: filtros da API", [falso.ultimo().caminho, falso.ultimo().query], ["/v1/transactions", { externalId: "1420", createdAtGte: "2026-12-20T03:00:00.000Z", createdAtLte: "2026-12-22T02:59:59.000Z", method: "pix,boleto", page: "1", pageSize: "100" }]);
  conferir("transacoes: em reais, sem os dados do comprador", transacoes, {
    itens: [{ id: "gnQjJatJSrhxaGtXeTuDd", externalId: "1420", canalDeVenda: "loja-integrada", status: "paid", metodo: "pix", valor: 129.9, valorEstornado: 0, pagoEm: "2026-12-20T15:00:00.000Z", criadoEm: "2026-12-20T14:58:00.000Z" }],
    temMais: false,
  });
  conferir("sem filtro: as duas", (await lerTransacoesPagali()).itens.map((t) => [t.externalId, t.valor]), [["1420", 129.9], ["1421", 50.05]]);

  const recebiveis = await lerRecebiveisPagali({ transactionId: "gnQjJatJSrhxaGtXeTuDd", de: new Date("2026-12-20T03:00:00Z"), ate: new Date("2027-01-20T03:00:00Z") });
  conferir("recebiveis: o periodo e o do pagamento", [falso.ultimo().caminho, falso.ultimo().query], ["/v1/payables", { transactionId: "gnQjJatJSrhxaGtXeTuDd", paymentDateGte: "2026-12-20T03:00:00.000Z", paymentDateLte: "2027-01-20T03:00:00.000Z", page: "1", pageSize: "100" }]);
  conferir("recebiveis: em reais", recebiveis, {
    itens: [{ id: "alW3joXi40mN1N6astSdY", transacaoId: "gnQjJatJSrhxaGtXeTuDd", transferenciaId: null, status: "waiting_funds", tipo: "credit", metodo: "pix", conta: "tenant", parcela: 1, valor: 129.9, taxa: 1.29, taxaDeAntecipacao: 0, pagamentoEm: "2026-12-21T03:00:00.000Z", criadoEm: "2026-12-20T15:00:00.000Z" }],
    temMais: false,
  });
  falso.responderCom(200, Array.from({ length: 100 }, (_, i) => ({ id: `t${i}`, amount: 1 })));
  conferir("pagina cheia avisa que ha mais", (await lerTransacoesPagali()).temMais, true);
  falso.responderCom(401, { code: "UNAUTHORIZED" });
  conferir("leitura recusada lanca (quem chama nao confunde com lista vazia)", await lancou(() => lerTransacoesPagali()), "Chave do Pagali recusada.");
  falso.responderCom(200, { inesperado: true });
  conferir("lista em outro formato lanca", await lancou(() => lerRecebiveisPagali()), "O Pagali respondeu num formato inesperado.");

  // --- periodo: a API aceita no maximo 365 dias, e supoe a ponta que falta ------------------------------------------
  await lerTransacoesPagali({ ate: new Date("2026-06-01T03:00:00Z") });
  conferir("so `ate`: o Rise manda o comeco, 365 dias antes", [falso.ultimo().query.createdAtGte, falso.ultimo().query.createdAtLte], ["2025-06-01T03:00:00.000Z", "2026-06-01T03:00:00.000Z"]);
  const semPedido = falso.pedidos.length;
  conferir("mais de 365 dias", await lancou(() => lerRecebiveisPagali({ de: new Date("2025-01-01"), ate: new Date("2026-01-02") })), "O Pagali lê no máximo 365 dias por vez.");
  conferir("so `de`, ha mais de um ano", await lancou(() => lerRecebiveisPagali({ de: new Date(Date.now() - 366 * 86400000) })), "O Pagali lê no máximo 365 dias por vez.");
  conferir("fim antes do comeco", await lancou(() => lerTransacoesPagali({ de: new Date("2026-02-01"), ate: new Date("2026-01-01") })), "Período inválido para o Pagali.");
  conferir("data que nao e data", await lancou(() => lerTransacoesPagali({ de: "ontem" })), "Período inválido para o Pagali.");
  conferir("periodo ruim nem sai para a rede", falso.pedidos.length, semPedido);

  // --- credencial de outra ENCRYPTION_KEY (a copia do banco da VPS no PC) ---------------------------------------------
  await prisma.conexao.update({ where: { servico: "PAGALI" }, data: { segredoCifrado: "AAAAAAAAAAAAAAAA.AAAAAAAAAAAAAAAAAAAAAA.AAAA" } });
  conferir("chave guardada que nao abre", await testarPagali(), { ok: false, erro: "Não foi possível abrir a chave guardada do Pagali. Desconecte e cole de novo em Integrações." });
  await salvarCredenciais({ apiKey: CHAVE, apiSecret: SEGREDO });

  // --- as acoes da tela ------------------------------------------------------------------------------------------------
  const { workAsyncStorage } = await import("next/dist/server/app-render/work-async-storage.external.js");
  const noNext = (trabalho) => workAsyncStorage.run({ route: "/teste-pagali", incrementalCache: {} }, trabalho);
  const acoes = await import("../src/app/integracoes/acoes.js");
  const formulario = (apiSecret) => {
    const dados = new FormData();
    dados.set("apiKey", CHAVE);
    dados.set("apiSecret", apiSecret);
    return dados;
  };
  const atividades = async () => (await prisma.atividade.findMany({ where: doLogDeAtividades, orderBy: { quando: "asc" } })).map((l) => [l.login, l.acao, l.resultado, l.resumo, l.mensagem]);

  const pelaTela = await noNext(() => acoes.salvarChavesAction("PAGALI", formulario(SEGREDO)));
  conferir("Salvar e testar pela tela", [pelaTela.ok, pelaTela.detalhe], [true, "Saldo disponível: R$123,45"]);
  conferir("chave nova recusada pela tela", await noNext(() => acoes.salvarChavesAction("PAGALI", formulario(NOVO))), { ok: false, erro: "A chave nova foi recusada; a anterior continua valendo." });

  // Quem mexe em Integracoes mas nao ve dado financeiro: conecta e testa, sem saber o saldo.
  const papel = await prisma.funcaoRise.create({ data: { nome: "ZZ Pagali", permissoes: { create: [{ recurso: "tela.configuracoes", nivel: "ver" }, { recurso: "tela.integracoes", nivel: "editar" }] } } });
  await prisma.usuarioRise.create({ data: { login: "zz-pagali", nome: "ZZ Pagali", funcoes: { create: { funcaoId: papel.id } } } });
  process.env.RISE_SIMULAR_LOGIN = "zz-pagali";
  const semDado = [await noNext(() => acoes.testarConexao("PAGALI")), await noNext(() => acoes.salvarChavesAction("PAGALI", formulario(SEGREDO)))];
  conferir("sem dado.financeiro o saldo nao sai nem no Testar nem no Salvar", [semDado.map((r) => [r.ok, r.detalhe]), JSON.stringify(semDado).includes("123")], [[[true, null], [true, null]], false]);
  await prisma.permissaoDaFuncao.updateMany({ where: { funcaoId: papel.id, recurso: "tela.integracoes" }, data: { nivel: "ver" } });
  const soVe = [await noNext(() => acoes.salvarChavesAction("PAGALI", formulario(NOVO))), await noNext(() => acoes.desconectarAction("PAGALI"))];
  delete process.env.RISE_SIMULAR_LOGIN;
  conferir("quem so ve nao guarda nem remove", [soVe.map((r) => r.ok), await guardada() === SEGREDO], [[false, false], true]);
  conferir("remover pela tela", [(await noNext(() => acoes.desconectarAction("PAGALI"))).ok, await guardada() ?? null], [true, null]);

  const linhas = await atividades();
  const negada = soVe[0].erro;
  conferir("registro de atividades: quem guardou e quem removeu", linhas, [
    ["pc", "integracao.pagali.guardar", "ok", "Chave do Pagali guardada", null],
    ["pc", "integracao.pagali.guardar", "recusado", "Tentou guardar a chave do Pagali", "A chave nova foi recusada; a anterior continua valendo."],
    ["zz-pagali", "integracao.pagali.guardar", "ok", "Chave do Pagali guardada", null],
    ["zz-pagali", "integracao.pagali.guardar", "recusado", "Tentou guardar a chave do Pagali", negada],
    ["zz-pagali", "integracao.pagali.remover", "recusado", "Tentou remover a chave do Pagali", negada],
    ["pc", "integracao.pagali.remover", "ok", "Chave do Pagali removida", null],
  ]);
  const { ROTULOS_DAS_ACOES } = await import("../src/lib/atividades/regras.js");
  conferir("com rotulo na tela de Atividades", ["integracao.pagali.guardar", "integracao.pagali.remover"].map((a) => Boolean(ROTULOS_DAS_ACOES[a])), [true, true]);
  await noNext(() => acoes.desconectarAction("LIGHTBURN_INEXISTENTE")).catch(() => null);
  conferir("os outros conectores continuam fora do registro", (await atividades()).length, linhas.length);
  await salvarCredenciais({ apiKey: CHAVE, apiSecret: SEGREDO });

  // --- fora do ar ----------------------------------------------------------------------------------------------------
  process.env.PAGALI_URL = "http://127.0.0.1:1";
  conferir("fora do ar", await testarPagali(), { ok: false, erro: "Não foi possível falar com o Pagali. Tente de novo mais tarde." });
  process.env.PAGALI_URL = falso.url;

  // --- eco com escape ------------------------------------------------------------------------------------------------
  {
    // A API pode devolver a chave escrita com escapes ("\\u002B"): lida como JSON ela volta a ser a chave, e iria ao log.
    const { requisitar } = await import("../src/lib/integracoes/httpClient.js");
    const comMais = "zzEco+do/Pagali==9876543210";
    const escapado = comMais.replaceAll("+", "\\u002B").replaceAll("=", "\\u003d");
    const eco = http.createServer((pedido, resposta) => {
      resposta.writeHead(pedido.url === "/ruim" ? 401 : 200, { "Content-Type": "application/json" });
      resposta.end(pedido.url === "/torto" ? `chave ${escapado} recusada` : `{"error":{"message":"key ${escapado} invalid"}}`);
    });
    await new Promise((pronto) => eco.listen(0, "127.0.0.1", pronto));
    const respostas = [];
    for (const caminho of ["/boa", "/ruim", "/torto"]) respostas.push((await requisitar({ servico: "PAGALI", url: `http://127.0.0.1:${eco.address().port}${caminho}`, tentativas: 1, segredos: [comMais] })).dados);
    await new Promise((pronto) => eco.close(pronto));
    const doEco = await prisma.logIntegracao.findMany({ where: { servico: "PAGALI", endpoint: { endsWith: "/boa" } } });
    const tudo = JSON.stringify([respostas, await linhasDoLog()]);
    conferir("eco da chave com escape: nem na resposta nem no log", [[comMais, escapado, JSON.stringify(escapado).slice(1, -1)].filter((s) => tudo.includes(s)), respostas[0]?.error?.message, doEco[0]?.responseResumo], [[], "key *** invalid", '{"error":{"message":"key *** invalid"}}']);
  }

  // --- a credencial nao vaza -------------------------------------------------------------------------------------------
  const log = await linhasDoLog();
  const textoDoLog = JSON.stringify(log);
  conferir("toda leitura foi auditada", [log.length >= falso.pedidos.length, [...new Set(log.map((l) => l.metodo))]], [true, ["GET"]]);
  conferir("o log guarda o motivo da recusa com a credencial mascarada", log.some((l) => l.statusHttp === 401 && /invalid api key \*\*\*/.test(l.erro ?? "")), true);
  const proibidos = [CHAVE, SEGREDO, ERRADO, ERRADO.replaceAll("/", "\\/"), NOVO];
  const textoDasAtividades = JSON.stringify(await prisma.atividade.findMany({ where: doLogDeAtividades }));
  conferir("registro de atividades sem a chave nem o segredo", proibidos.filter((s) => textoDasAtividades.includes(s)), []);
  conferir("LogIntegracao sem a chave nem o segredo", proibidos.filter((s) => [s, JSON.stringify(s).slice(1, -1)].some((forma) => textoDoLog.includes(forma))), []);
  conferir("LogIntegracao sem os dados do comprador nem o saldo", [CLIENTE_DO_FALSO.documentNumber, CLIENTE_DO_FALSO.email, "12345"].filter((s) => textoDoLog.includes(s)), []);
  conferir("console sem a chave nem o segredo", proibidos.filter((s) => noConsole.join("\n").includes(s)), []);

  // O que a pagina manda ao navegador: os campos do conector e a linha da conexao.
  const paraTela = JSON.stringify([conector, [...(await listarConexoes()).values()]]);
  conferir("a tela recebe so metadados", proibidos.filter((s) => paraTela.includes(s)).concat(paraTela.includes("segredoCifrado") ? ["segredoCifrado"] : []), []);

  // --- diagnostico pelo terminal ---------------------------------------------------------------------------------------
  const { paraDiagnostico } = await import("../src/lib/integracoes/registro.js");
  conferir("diagnostico: com chave, testa sem o saldo", await paraDiagnostico(conector).then((r) => [r.pular, r.semDetalhe]), [false, true]);
  await desconectar("PAGALI");
  conferir("diagnostico: sem chave, nao testa (gravaria um erro numa conexao que ninguem pediu)", (await paraDiagnostico(conector)).pular, true);
  conferir("diagnostico: os outros como sempre", await paraDiagnostico(obterConector("BLING")), { pular: false, semDetalhe: false });
  await salvarCredenciais({ apiKey: CHAVE, apiSecret: SEGREDO });

  // --- cartao ----------------------------------------------------------------------------------------------------------
  conferir("o Pagali esta no registro das integracoes", [conectores.includes(conector), obterConector("PAGALI") === conector, conector.tipoAuth], [true, true, "chaves_estaticas"]);
  conferir("os dois campos sao escondidos na digitacao", conector.campos.map((c) => [c.nome, c.tipo]), [["apiKey", "password"], ["apiSecret", "password"]]);
  conferir("o cartao pede uma chave so de leitura, a vista", /só de leitura.*IP do servidor.*saca dinheiro/.test(conector.campos[0].aviso ?? ""), true);
  conferir("desconectar pergunta e avisa que a chave segue valendo no Pagali", /continua valendo no Pagali até você revogá-la/.test(conector.aoDesconectar?.texto ?? ""), true);
  const { coletarSaude } = await import("../src/lib/saude/coletar.js");
  const naSaude = (await coletarSaude()).grupos.flatMap((g) => g.itens).find((i) => i.id === "integracao-PAGALI");
  conferir("a Saude do Rise mostra o Pagali", [naSaude?.rotulo, naSaude?.caminho], ["Pagali", "/integracoes"]);

  await desconectar("PAGALI");
  conferir("desconectar apaga a credencial", [await lerSegredo("PAGALI"), (await lerConexao("PAGALI")).status, (await lerConexao("PAGALI")).conectadoEm], [null, "NAO_CONFIGURADO", null]);
  const naSaudeDepois = (await coletarSaude()).grupos.flatMap((g) => g.itens).find((i) => i.id === "integracao-PAGALI");
  conferir("sem a chave o Pagali nao fica vermelho (e opcional)", naSaudeDepois?.estado, "aguardando");
} finally {
  delete process.env.RISE_SIMULAR_LOGIN;
  await limparConexao();
  await limparLogin();
  await prisma.atividade.deleteMany({ where: doLogDeAtividades });
  if (conexaoDoDono) await prisma.conexao.create({ data: conexaoDoDono });
  await prisma.logIntegracao.deleteMany({ where: { servico: "PAGALI", criadoEm: { gte: inicio } } });
  await falso.fechar();
  await prisma.$disconnect();
}

escrever(`\n${total - falhas} de ${total} ok${falhas ? ` · ${falhas} FALHA(S)` : ""}`);
process.exit(falhas ? 1 : 0);
