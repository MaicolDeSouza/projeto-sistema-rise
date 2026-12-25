import "dotenv/config";

/**
 * Testes do Pagali (Contas a receber, 25/12/2026): o conector so de leitura e a credencial que nunca pode vazar.
 * SEM rede: o Pagali e um servidor falso nesta maquina.
 *
 *   npm run teste:pagali
 *
 * So escreve a Conexao PAGALI (devolvida no fim, se o dono ja a tiver) e as linhas de LogIntegracao da propria rodada,
 * apagadas no fim.
 */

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
const { desconectar, lerConexao, lerSegredo, listarConexoes, registrarTeste } = await import("../src/lib/integracoes/conexoes.js");
const { conectores, obterConector } = await import("../src/lib/integracoes/registro.js");
const { prisma } = await import("../src/lib/db.js");

const conexaoDoDono = await prisma.conexao.findUnique({ where: { servico: "PAGALI" } });
const inicio = new Date();
const linhasDoLog = () => prisma.logIntegracao.findMany({ where: { servico: "PAGALI", criadoEm: { gte: inicio } }, orderBy: { criadoEm: "asc" } });
const limparConexao = () => prisma.conexao.deleteMany({ where: { servico: "PAGALI" } });

try {
  await limparConexao();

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

  // Redirecionamento: a credencial nao acompanha para outro servidor.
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
  const ERRADO = "zzSegredoErradoQueTambemNaoPodeVazar";
  await salvarCredenciais({ apiKey: CHAVE, apiSecret: ERRADO });
  const recusado = await conector.testar();
  conferir("401 vira mensagem clara", recusado, { ok: false, erro: "Chave do Pagali recusada.", latenciaMs: recusado.latenciaMs });
  await registrarTeste("PAGALI", recusado);
  const comErro = await lerConexao("PAGALI");
  conferir("a chave recusada fica guardada (o segredo so aparece uma vez no Pagali) e a tela sabe disso", [comErro.status, Boolean(comErro.conectadoEm), (await lerSegredo("PAGALI"))?.apiSecret === ERRADO], ["ERRO", true, true]);
  await salvarCredenciais({ apiKey: CHAVE, apiSecret: SEGREDO });
  conferir("colar de novo limpa o erro antigo", [(await lerConexao("PAGALI")).status, (await lerConexao("PAGALI")).ultimoErro], ["CONECTADO", null]);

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

  // --- credencial de outra ENCRYPTION_KEY (a copia do banco da VPS no PC) ---------------------------------------------
  await prisma.conexao.update({ where: { servico: "PAGALI" }, data: { segredoCifrado: "AAAAAAAAAAAAAAAA.AAAAAAAAAAAAAAAAAAAAAA.AAAA" } });
  conferir("chave guardada que nao abre", await testarPagali(), { ok: false, erro: "Não foi possível abrir a chave guardada do Pagali. Desconecte e cole de novo em Integrações." });
  await salvarCredenciais({ apiKey: CHAVE, apiSecret: SEGREDO });

  // --- fora do ar ----------------------------------------------------------------------------------------------------
  process.env.PAGALI_URL = "http://127.0.0.1:1";
  conferir("fora do ar", await testarPagali(), { ok: false, erro: "Não foi possível falar com o Pagali. Tente de novo mais tarde." });
  process.env.PAGALI_URL = falso.url;

  // --- a credencial nao vaza -------------------------------------------------------------------------------------------
  const log = await linhasDoLog();
  const textoDoLog = JSON.stringify(log);
  conferir("toda leitura foi auditada", [log.length >= falso.pedidos.length, [...new Set(log.map((l) => l.metodo))]], [true, ["GET"]]);
  conferir("o log guarda o motivo da recusa com a credencial mascarada", log.some((l) => l.statusHttp === 401 && /invalid api key \*\*\*/.test(l.erro ?? "")), true);
  const proibidos = [CHAVE, SEGREDO, ERRADO];
  conferir("LogIntegracao sem a chave nem o segredo", proibidos.filter((s) => textoDoLog.includes(s)), []);
  conferir("LogIntegracao sem os dados do comprador nem o saldo", [CLIENTE_DO_FALSO.documentNumber, CLIENTE_DO_FALSO.email, "12345"].filter((s) => textoDoLog.includes(s)), []);
  conferir("console sem a chave nem o segredo", proibidos.filter((s) => noConsole.join("\n").includes(s)), []);

  // O que a pagina manda ao navegador: os campos do conector e a linha da conexao.
  const paraTela = JSON.stringify([conector, [...(await listarConexoes()).values()]]);
  conferir("a tela recebe so metadados", proibidos.filter((s) => paraTela.includes(s)).concat(paraTela.includes("segredoCifrado") ? ["segredoCifrado"] : []), []);

  // --- cartao ----------------------------------------------------------------------------------------------------------
  conferir("o Pagali esta no registro das integracoes", [conectores.includes(conector), obterConector("PAGALI") === conector, conector.tipoAuth], [true, true, "chaves_estaticas"]);
  conferir("os dois campos sao escondidos na digitacao", conector.campos.map((c) => [c.nome, c.tipo]), [["apiKey", "password"], ["apiSecret", "password"]]);
  const { coletarSaude } = await import("../src/lib/saude/coletar.js");
  const naSaude = (await coletarSaude()).grupos.flatMap((g) => g.itens).find((i) => i.id === "integracao-PAGALI");
  conferir("a Saude do Rise mostra o Pagali", [naSaude?.rotulo, naSaude?.caminho], ["Pagali", "/integracoes"]);

  await desconectar("PAGALI");
  conferir("desconectar apaga a credencial", [await lerSegredo("PAGALI"), (await lerConexao("PAGALI")).status, (await lerConexao("PAGALI")).conectadoEm], [null, "NAO_CONFIGURADO", null]);
  const naSaudeDepois = (await coletarSaude()).grupos.flatMap((g) => g.itens).find((i) => i.id === "integracao-PAGALI");
  conferir("sem a chave o Pagali nao fica vermelho (e opcional)", naSaudeDepois?.estado, "aguardando");
} finally {
  await limparConexao();
  if (conexaoDoDono) await prisma.conexao.create({ data: conexaoDoDono });
  await prisma.logIntegracao.deleteMany({ where: { servico: "PAGALI", criadoEm: { gte: inicio } } });
  await falso.fechar();
  await prisma.$disconnect();
}

escrever(`\n${total - falhas} de ${total} ok${falhas ? ` · ${falhas} FALHA(S)` : ""}`);
process.exit(falhas ? 1 : 0);
