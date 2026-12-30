import "dotenv/config";

/**
 * Testes do servidor MCP do Rise (plano `docs/superpowers/plans/2026-10-20-mcp-rise-e-rumo-do-rise-ai.md`), SEM rede e
 * SEM IA paga:
 *
 *   npm run teste:mcp
 *
 * Um bloco por tarefa do plano. Os dados de teste levam `zz-mcp-*` (logins), `ZZ-MCP *` (funcoes e clientes OAuth) e
 * `ZZ-MCP-*` (produtos), e saem no comeco (resto de uma execucao que caiu) e no fim.
 */

const { register } = await import("node:module");
const { pathToFileURL } = await import("node:url");
register(new URL("./resolver-alias.js", import.meta.url), pathToFileURL("./"));

const { prisma } = await import("../src/lib/db.js");
const { Prisma } = await import("@/generated/prisma/client");
const { z } = await import("zod");
const { CLIENT_CAPABILITIES_META_KEY, CLIENT_INFO_META_KEY, McpServer, PROTOCOL_VERSION_META_KEY, createMcpHandler } = await import("@modelcontextprotocol/server");

// A revisao do protocolo sem sessoes (a que o claude.ai fala hoje). O SDK 2.3.1 nao a exporta: `REVISAO_MODERNA` dele
// e a ULTIMA DA ERA ANTIGA (2025-11-25), e mandar essa com o envelope novo da 400 "Unsupported protocol version" (medido).
const REVISAO_MODERNA = "2026-07-28";

let falhas = 0;
function conferir(nome, obtido, esperado) {
  const ok = JSON.stringify(obtido) === JSON.stringify(esperado);
  if (!ok) falhas++;
  console.log(`${ok ? "ok   " : "FALHA"} ${nome}${ok ? "" : ` -> obtido ${JSON.stringify(obtido)}, esperado ${JSON.stringify(esperado)}`}`);
}

/** O codigo do erro do Prisma (P2002...) ou a mensagem; `null` quando a promessa deu certo. */
async function codigoDoErro(promessa) {
  try {
    await promessa;
    return null;
  } catch (erro) {
    return erro?.code ?? String(erro?.message ?? erro);
  }
}

/** A resposta do /mcp vem em JSON ou em SSE (um evento `data:` com a mensagem JSON-RPC): devolve a mensagem nos dois casos. */
// As ferramentas da proposta de produto (plano 2026-10-21): nao levam o lembrete de anotar duvida.
const PROPOSTA = ["baixarCandidatas", "folhaDeContato", "gravarSecao", "lerParaProposta", "lerProposta", "roteiroDaProposta"];
// A marcacao das referencias (25/10/2026), etapa de antes da proposta: tambem sem o lembrete.
const REFERENCIAS = ["marcarReferencias"];
// As da proposta de anuncio (plano 2026-10-23): tambem sem o lembrete.
const PROPOSTA_DE_ANUNCIO = ["situacaoDoProduto", "lerParaPropostaML", "lerCategoriaML", "reaproveitarAnuncioML", "gravarPropostaML"];
// As que gravam pedido de compra (26/10/2026): escrita pedida pelo dono, sem o lembrete.
const COMPRAS_ESCRITA = ["definirPagamentoDoPedidoDeCompra", "montarPedidoDeCompra", "mudarSituacaoDoPedidoDeCompra"];
// O roteiro da analise de lista de fornecedor (07/11/2026): trabalho do dono, como o roteiro da proposta, sem o lembrete.
const ANALISE_FORNECEDOR = ["roteiroDaAnaliseDeFornecedor"];
// O estudo de viabilidade (12/11/2026): trabalho do dono, sem o lembrete de anotar.
const ESTUDOS = ["roteiroDoEstudoDeViabilidade", "listarEstudosDeViabilidade", "lerParaEstudoDeViabilidade", "calcularEstudoDeViabilidade", "gravarEstudoDeViabilidade"];
// Sincronizar com o Bling e a Loja Integrada (10/11/2026): escrita pedida pelo dono, sem o lembrete.
const CANAIS = ["sincronizarComBling", "sincronizarComLojaIntegrada", "criarProduto", "criarKit"];
// O Mapa do estoque pelo chat (15/11/2026): trabalho da Andrea nas prateleiras, sem o lembrete.
const ESTOQUE = [
  "roteiroDoMapaDoEstoque",
  "lerMapaDoEstoque",
  "lerCaixinhaDoProduto",
  "sugerirLugarNoEstoque",
  "moverProdutoNoEstoque",
  "gravarOrdemPelasFotos",
  "salvarColunaDeEstoque",
  "excluirColunaDeEstoque",
  "salvarModeloDeCaixinha",
  "excluirModeloDeCaixinha",
  "definirCaixinhaDoProduto",
  "configurarEstoque",
  "criarColunasPelaLocalizacao",
];
// O frete pelo chat (20/11/2026): as leituras lembram de anotar; preparar, comprar, cancelar e reenviar sao trabalho.
const FRETE_ESCRITA = ["prepararEtiqueta", "comprarEtiqueta", "cancelarEtiqueta", "reenviarAvisoAoCliente"];
const FRETE = ["cotarFrete", "cotarFreteDoPedido", "lerEnvio", "listarEnvios", "imprimirEtiqueta", ...FRETE_ESCRITA];
// O Atendimento do ML (24/11/2026): as cinco sao trabalho do dono (sem o lembrete); as duas primeiras so leem.
const ATENDIMENTO_ML = ["listarAtendimentosML", "lerAtendimentoML", "prepararRespostaML", "enviarRespostaML", "ignorarAtendimentoML"];
// A escrita do dia a dia (26/11/2026): as que gravam sao trabalho (sem o lembrete); as duas leituras lembram de anotar.
const DIA_A_DIA_ESCRITA = [
  "cadastrarCliente",
  "editarCliente",
  "gravarPropostaParaCliente",
  "mudarSituacaoDaProposta",
  "gerarPedidoDeVendaDaProposta",
  "marcarPedidoEmSeparacao",
  "marcarEnvioDoPedido",
  "marcarParcelaPaga",
  "marcarVendaSemNF",
  "alterarPagamentoDaVenda",
  "alterarFreteDaVenda",
  "vincularClienteAoPedido",
  "registrarNotaDeRetorno",
  "alterarPrecoDeVenda",
  "alterarLocalizacao",
  "ajustarEstoque",
  "registrarLicencaDoCliente",
  "criarOrdemDeProducao",
  "darBaixaNaOrdemDeProducao",
  "concluirOrdemDeProducao",
];
const DIA_A_DIA_LEITURA = ["listarLicencasDeSoftware", "listarOrdensDeProducao"];
// Os insumos (04/12/2026): a lista de Estoque > Insumos, so leitura (lembra de anotar, como as outras leituras).
const INSUMOS = ["listarInsumos"];
// Cupom, faixa e lista de espera da Loja Integrada (05/12/2026): trabalho do dono (sem o lembrete); 3 so leem.
const LOJA_INTEGRADA_MARKETING = ["listarCuponsLI", "criarCupomLI", "alterarCupomLI", "listarFaixasLI", "publicarFaixaLI", "removerFaixaLI", "listaDeEsperaLI"];
const FERIAS = ["lerFerias", "agendarFerias", "desligarFerias"];
// Contas a receber (25/12/2026): as 3 leituras lembram de anotar; as 6 que gravam sao em dois passos.
const FINANCEIRO_LEITURA = ["resumoDasContasAReceber", "listarContasAReceber", "lerContaAReceber", "lerConfiguracaoDoFinanceiro"];
const FINANCEIRO_ESCRITA = ["criarContaAReceber", "editarContaAReceber", "receberConta", "desfazerRecebimento", "cancelarContaAReceber", "anotarCobranca", "receberContas", "configurarFinanceiro"];
// Contas a pagar (25/12/2026): 4 leituras e 8 que gravam, em dois passos.
const NOTAS_DE_COMPRA_ESCRITA = ["ligarNotaAoPedido", "desfazerLigacaoDaNota", "marcarNotaSemPedido"];
const NOTAS_DE_COMPRA = ["listarNotasDeCompra", "lerNotaDeCompra", ...NOTAS_DE_COMPRA_ESCRITA];
const A_PAGAR_LEITURA = ["impostoDoMes", "resumoDasContasAPagar", "listarContasAPagar", "lerContaAPagar", "lerConfiguracaoDoAPagar"];
const A_PAGAR_ESCRITA = ["criarContaAPagar", "editarContaAPagar", "pagarConta", "pagarContas", "desfazerPagamento", "cancelarContaAPagar", "reabrirContaAPagar", "configurarContasAPagar", "salvarContaFixa", "ajustarFatura"];

async function lerRespostaMcp(resposta) {
  const texto = await resposta.text();
  if (!(resposta.headers.get("content-type") ?? "").includes("text/event-stream")) return texto ? JSON.parse(texto) : null;
  const dados = texto.split("\n").filter((linha) => linha.startsWith("data:")).map((linha) => linha.slice(5).trim()).filter(Boolean);
  return dados.length ? JSON.parse(dados[dados.length - 1]) : null;
}

/**
 * Um pedido JSON-RPC como o claude.ai manda. `era` "moderna" = revisao 2026-07-28: cabecalhos MCP-Protocol-Version e
 * Mcp-Method, e o envelope `_meta` em todo pedido. "antiga" = os clientes de 2025: sem cabecalho de versao nem envelope.
 */
function pedidoMcp(metodo, parametros = {}, { era = "moderna", id = 1, cabecalhos = {}, url = "https://rise.teste/mcp" } = {}) {
  const moderno = era === "moderna";
  const params = moderno
    ? {
        ...parametros,
        _meta: {
          [PROTOCOL_VERSION_META_KEY]: REVISAO_MODERNA,
          [CLIENT_INFO_META_KEY]: { name: "teste-mcp", version: "1.0.0" },
          [CLIENT_CAPABILITIES_META_KEY]: {},
        },
      }
    : parametros;
  return new Request(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      ...(moderno ? { "mcp-protocol-version": REVISAO_MODERNA, "mcp-method": metodo, ...(parametros.name ? { "mcp-name": parametros.name } : {}) } : {}),
      ...cabecalhos,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id, method: metodo, params }),
  });
}

/** Apaga tudo o que os testes criam. Tokens e codigos saem junto com o cliente (Cascade). */
async function limpar() {
  // As propostas do teste da escrita do dia a dia (os itens saem junto) antes do produto e do cliente delas (Restrict).
  await prisma.propostaParaCliente.deleteMany({ where: { criadoPor: { startsWith: "zz-mcp-" } } });
  await prisma.chamadaMcp.deleteMany({ where: { login: { startsWith: "zz-mcp-" } } });
  // As contas a receber antes da venda e do cliente delas (as baixas e cobrancas saem junto).
  await prisma.contaFinanceira.deleteMany({ where: { OR: [{ criadoPor: { startsWith: "zz-mcp-" } }, { nomeDaPessoa: { startsWith: "ZZ-MCP" } }] } });
  await prisma.pedidoDeVenda.deleteMany({ where: { numero: { startsWith: "ZZ-MCP-" } } });
  // As contas a pagar antes do pedido, da categoria e do fornecedor delas (os pagamentos e anexos saem junto).
  const doFornecedor = { fornecedor: { nome: { startsWith: "ZZ-MCP" } } };
  await prisma.contaAPagar.deleteMany({ where: { OR: [{ criadoPor: { startsWith: "zz-mcp-" } }, { nomeDoCredor: { startsWith: "ZZ-MCP" } }] } });
  await prisma.modeloDeContaMensal.deleteMany({ where: { nome: { startsWith: "ZZ-MCP" } } });
  await prisma.pedidoDeCompra.deleteMany({ where: doFornecedor });
  await prisma.cartaoDeCredito.deleteMany({ where: { nome: { startsWith: "ZZ-MCP" } } });
  await prisma.categoriaDeDespesa.deleteMany({ where: { nome: { startsWith: "ZZ-MCP" } } });
  // Depois das contas: a baixa segura a conta bancaria (Restrict).
  await prisma.contaBancaria.deleteMany({ where: { nome: { startsWith: "ZZ-MCP" } } });
  await prisma.atividade.deleteMany({ where: { login: { startsWith: "zz-mcp-" } } });
  await prisma.clienteMcp.deleteMany({ where: { nome: { startsWith: "ZZ-MCP" } } });
  await prisma.conversaIA.deleteMany({ where: { usuario: { startsWith: "zz-mcp-" } } });
  await prisma.produto.deleteMany({ where: { sku: { startsWith: "ZZ-MCP-" } } });
  // Os produtos coletados saem junto com a fonte (Cascade).
  await prisma.fonteColeta.deleteMany({ where: { nome: { startsWith: "ZZ-MCP" } } });
  // As fotos mensais nao tem chave estrangeira (sobrevivem ao produto); os cadastros: cliente antes da transportadora (Restrict).
  await prisma.fotoMensalProduto.deleteMany({ where: { sku: { startsWith: "ZZ-MCP-" } } });
  await prisma.cliente.deleteMany({ where: { nome: { startsWith: "ZZ-MCP" } } });
  await prisma.transportadora.deleteMany({ where: { nome: { startsWith: "ZZ-MCP" } } });
  await prisma.fornecedor.deleteMany({ where: { nome: { startsWith: "ZZ-MCP" } } });
  await prisma.concorrente.deleteMany({ where: { nome: { startsWith: "ZZ-MCP" } } });
  await prisma.marca.deleteMany({ where: { nome: { startsWith: "ZZ-MCP" } } });
  // Usuarios antes das funcoes (o vinculo sai junto com o usuario).
  await prisma.usuarioRise.deleteMany({ where: { login: { startsWith: "zz-mcp-" } } });
  await prisma.funcaoRise.deleteMany({ where: { nome: { startsWith: "ZZ-MCP" } } });
}

try {
  await limpar();

  // -------------------------------------------------------------------------
  // Tarefa 1 — Sondagem do SDK (@modelcontextprotocol/server 2.3.1): a fabrica roda por requisicao, sem estado, nas duas eras
  // -------------------------------------------------------------------------
  // O que a sondagem mostrou (20/10/2026) e o servidor do Rise usa: `createMcpHandler(fabrica, opcoes)` devolve
  // `{ fetch(request, { authInfo }), close }`; a fabrica recebe `{ era: "modern" | "legacy", authInfo, requestInfo }` e roda
  // UMA vez por pedido; `new McpServer(info, { instructions })`; `registerTool(nome, { description, inputSchema: z.object, annotations },
  // (args, ctx) => ...)` com o authInfo em `ctx.http.authInfo`; o zod do inputSchema ja recusa argumento errado (isError);
  // `legacy` padrao "stateless" atende o initialize de 2025 sem sessao; GET responde 405. O modo de resposta padrao ("auto")
  // ja devolve JSON quando a ferramenta nao manda notificacao; o "json" imprime um aviso no console a cada handler criado.
  {
    console.log("\nSondagem do SDK");
    const eras = [];
    const handler = createMcpHandler(
      ({ era }) => {
        eras.push(era);
        const servidor = new McpServer({ name: "rise-teste", version: "0.0.0" }, { instructions: "teste" });
        servidor.registerTool(
          "eco",
          { description: "Devolve o texto.", inputSchema: z.object({ texto: z.string() }), annotations: { readOnlyHint: true } },
          async ({ texto }, ctx) => ({ content: [{ type: "text", text: `${texto}|${ctx?.http?.authInfo?.clientId ?? "sem-auth"}` }] }),
        );
        return servidor;
      },
    );

    const descoberta = await lerRespostaMcp(await handler.fetch(pedidoMcp("server/discover")));
    conferir(
      "server/discover traz as instrucoes, a revisao moderna e a capacidade de ferramentas",
      [descoberta?.result?.instructions, descoberta?.result?.supportedVersions?.includes(REVISAO_MODERNA), Boolean(descoberta?.result?.capabilities?.tools)],
      ["teste", true, true],
    );

    const lista = await lerRespostaMcp(await handler.fetch(pedidoMcp("tools/list", {}, { id: 2 })));
    conferir("tools/list tem a ferramenta eco com readOnlyHint", [lista?.result?.tools?.map((ferramenta) => ferramenta.name), lista?.result?.tools?.[0]?.annotations?.readOnlyHint], [["eco"], true]);

    const chamada = await lerRespostaMcp(
      await handler.fetch(pedidoMcp("tools/call", { name: "eco", arguments: { texto: "oi" } }, { id: 3 }), { authInfo: { token: "", clientId: "cliente-x", scopes: ["consultar"], expiresAt: Math.floor(Date.now() / 1000) + 60 } }),
    );
    conferir("tools/call devolve o texto e o authInfo chega ao handler", chamada?.result?.content?.[0]?.text, "oi|cliente-x");

    const argumentoRuim = await lerRespostaMcp(await handler.fetch(pedidoMcp("tools/call", { name: "eco", arguments: { texto: 5 } }, { id: 4 })));
    conferir("argumento invalido vira isError (o SDK valida pelo zod)", argumentoRuim?.result?.isError ?? Boolean(argumentoRuim?.error), true);

    const antigo = await lerRespostaMcp(
      await handler.fetch(
        pedidoMcp("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "antigo", version: "1" } }, { era: "antiga", id: 5, cabecalhos: { "mcp-session-id": "qualquer" } }),
      ),
    );
    conferir("cliente de 2025 (initialize) e atendido sem estado", [typeof antigo?.result?.protocolVersion, antigo?.result?.instructions ?? null, antigo?.error ?? null], ["string", "teste", null]);

    const get = await handler.fetch(new Request("https://rise.teste/mcp", { method: "GET", headers: { accept: "text/event-stream" } }));
    conferir("GET no /mcp responde 405", get.status, 405);
    conferir("a fabrica rodou uma vez por pedido, nas duas eras", [eras.length >= 5, eras.includes("modern"), eras.includes("legacy")], [true, true, true]);
    await handler.close();
  }

  // -------------------------------------------------------------------------
  // Tarefa 2 — Banco: clientes OAuth, codigos e tokens (so hash), ChamadaMcp e o canal da conversa
  // -------------------------------------------------------------------------
  {
    console.log("\nBanco");
    const agora = new Date();
    const depois = (ms) => new Date(agora.getTime() + ms);
    const cliente = await prisma.clienteMcp.create({ data: { nome: "ZZ-MCP Teste", redirectUris: ["https://claude.ai/api/mcp/auth_callback"] } });
    const token = await prisma.tokenMcp.create({
      data: { hashAcesso: "zz-mcp-acesso-1", hashRenovacao: "zz-mcp-renovacao-1", familia: "zz-mcp-familia-1", clienteId: cliente.id, login: "zz-mcp-um", escopos: ["consultar"], expiraEm: depois(3600e3), renovacaoExpiraEm: depois(30 * 864e5) },
    });
    const codigo = await prisma.codigoMcp.create({
      data: { hash: "zz-mcp-codigo-1", clienteId: cliente.id, login: "zz-mcp-um", redirectUri: "https://claude.ai/api/mcp/auth_callback", codeChallenge: "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM", resource: "https://rise.teste/mcp", escopos: ["consultar"], expiraEm: depois(300e3) },
    });
    conferir("cliente com token e codigo, nada revogado nem usado", [token.revogadoEm, token.substituidoEm, codigo.usadoEm, cliente.redirectUris], [null, null, null, ["https://claude.ai/api/mcp/auth_callback"]]);
    const repetido = (campos) => prisma.tokenMcp.create({ data: { hashAcesso: "zz-mcp-acesso-2", hashRenovacao: "zz-mcp-renovacao-2", familia: "zz-mcp-familia-1", clienteId: cliente.id, login: "zz-mcp-um", escopos: [], expiraEm: agora, renovacaoExpiraEm: agora, ...campos } });
    conferir("hash do acesso e da renovacao sao unicos", [await codigoDoErro(repetido({ hashAcesso: "zz-mcp-acesso-1" })), await codigoDoErro(repetido({ hashRenovacao: "zz-mcp-renovacao-1" }))], ["P2002", "P2002"]);
    conferir("hash do codigo e unico", await codigoDoErro(prisma.codigoMcp.create({ data: { ...codigo, id: undefined } })), "P2002");
    await prisma.clienteMcp.delete({ where: { id: cliente.id } });
    conferir("apagar o cliente leva os tokens e os codigos dele", [await prisma.tokenMcp.count({ where: { id: token.id } }), await prisma.codigoMcp.count({ where: { id: codigo.id } })], [0, 0]);

    const conversa = await prisma.conversaIA.create({ data: { titulo: "ZZ-MCP teste", usuario: "zz-mcp-um" } });
    const doMcp = await prisma.conversaIA.create({ data: { titulo: "ZZ-MCP duvidas", usuario: "zz-mcp-um", canal: "MCP" } });
    conferir("conversa sem canal nasce CHAT; a do MCP guarda MCP", [conversa.canal, doMcp.canal], ["CHAT", "MCP"]);

    const chamada = await prisma.chamadaMcp.create({ data: { login: "zz-mcp-um", clienteId: null, clienteNome: "Claude", ferramenta: "buscarProdutos", argumentos: Prisma.DbNull, ok: true, duracaoMs: 12 } });
    conferir("ChamadaMcp grava sem argumentos e com a hora", [chamada.argumentos, chamada.erro, chamada.quando instanceof Date], [null, null, true]);
  }

  // -------------------------------------------------------------------------
  // Tarefa 3 — Regras puras do OAuth (metadados, redirects, registro, pedido de autorizacao, PKCE, hashes, Host/Origin)
  // -------------------------------------------------------------------------
  {
    console.log("\nOAuth puro");
    const oauth = await import("../src/lib/mcp/oauth.js");
    const origem = "https://rise.teste";

    conferir("validades e escopo", [oauth.ESCOPO, oauth.VALIDADE_DO_CODIGO_MS, oauth.VALIDADE_DO_ACESSO_S, oauth.VALIDADE_DA_RENOVACAO_MS], ["consultar", 300000, 3600, 2592000000]);
    conferir("metadados do recurso (RFC 9728)", oauth.metadadosDoRecurso(origem), {
      resource: "https://rise.teste/mcp",
      authorization_servers: ["https://rise.teste"],
      scopes_supported: ["consultar"],
      bearer_methods_supported: ["header"],
      resource_name: "Rise",
    });
    conferir("metadados do servidor de autorizacao (RFC 8414)", oauth.metadadosDoServidor(origem), {
      issuer: "https://rise.teste",
      authorization_endpoint: "https://rise.teste/mcp/oauth/authorize",
      token_endpoint: "https://rise.teste/mcp/oauth/token",
      registration_endpoint: "https://rise.teste/mcp/oauth/register",
      response_types_supported: ["code"],
      grant_types_supported: ["authorization_code", "refresh_token"],
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["none"],
      scopes_supported: ["consultar"],
      authorization_response_iss_parameter_supported: true,
    });

    const bons = [
      "https://claude.ai/api/mcp/auth_callback",
      "https://chatgpt.com/connector_platform_oauth_redirect",
      "https://chatgpt.com/connector/oauth/abc_123-X",
      "http://localhost/callback",
      "http://127.0.0.1:51234/callback",
    ];
    const ruins = [
      "https://claude.ai/outra",
      "http://claude.ai/api/mcp/auth_callback",
      "https://claude.ai.atacante.com/api/mcp/auth_callback",
      "https://user@claude.ai/api/mcp/auth_callback",
      "https://claude.ai/api/mcp/auth_callback#x",
      "https://chatgpt.com/connector/oauth/",
      "https://chatgpt.com/connector/oauth/a/b",
      "http://localhost/x",
      "https://localhost/callback",
      "http://localhost.atacante.com/callback",
      "javascript:alert(1)",
      "nao e url",
    ];
    conferir("redirects permitidos", bons.map(oauth.redirectPermitido), bons.map(() => true));
    conferir("redirects recusados", ruins.map(oauth.redirectPermitido), ruins.map(() => false));
    conferir(
      "mesmo redirect: porta do loopback nao conta, o resto e exato",
      [
        oauth.mesmoRedirect("http://localhost/callback", "http://localhost:51234/callback"),
        oauth.mesmoRedirect("http://localhost/callback", "http://127.0.0.1/callback"),
        oauth.mesmoRedirect("https://claude.ai/api/mcp/auth_callback", "https://claude.ai/api/mcp/auth_callback"),
        oauth.mesmoRedirect("https://claude.ai/api/mcp/auth_callback", "https://chatgpt.com/connector_platform_oauth_redirect"),
      ],
      [true, false, true, false],
    );

    const doClaude = { client_name: "Claude", redirect_uris: ["https://claude.ai/api/mcp/auth_callback"], grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none" };
    conferir("registro do claude.ai e aceito", oauth.validarRegistro(doClaude), { ok: true, cliente: { nome: "Claude", redirectUris: ["https://claude.ai/api/mcp/auth_callback"] } });
    conferir("registro sem nome vira 'Cliente MCP'; nome longo e cortado em 60", [oauth.validarRegistro({ redirect_uris: ["http://localhost/callback"] }).cliente?.nome, oauth.validarRegistro({ ...doClaude, client_name: "x".repeat(80) }).cliente?.nome.length], ["Cliente MCP", 60]);
    conferir(
      "registro recusado: sem redirect, redirect de fora, segredo de cliente, grant e response desconhecidos, corpo que nao e objeto",
      [
        oauth.validarRegistro({ ...doClaude, redirect_uris: [] }).erro,
        oauth.validarRegistro({ ...doClaude, redirect_uris: ["https://atacante.com/cb"] }).erro,
        oauth.validarRegistro({ ...doClaude, token_endpoint_auth_method: "client_secret_basic" }).erro,
        oauth.validarRegistro({ ...doClaude, grant_types: ["client_credentials"] }).erro,
        oauth.validarRegistro({ ...doClaude, response_types: ["token"] }).erro,
        oauth.validarRegistro(null).erro,
      ],
      ["invalid_redirect_uri", "invalid_redirect_uri", "invalid_client_metadata", "invalid_client_metadata", "invalid_client_metadata", "invalid_client_metadata"],
    );

    const cliente = { id: "cliente-1", nome: "Claude", redirectUris: ["https://claude.ai/api/mcp/auth_callback", "http://localhost/callback"] };
    const desafio = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";
    const pedidoBom = { response_type: "code", client_id: "cliente-1", redirect_uri: "https://claude.ai/api/mcp/auth_callback", code_challenge: desafio, code_challenge_method: "S256", state: "abc", resource: "https://rise.teste/mcp", scope: "consultar" };
    const validar = (mudancas) => oauth.validarPedidoDeAutorizacao({ ...pedidoBom, ...mudancas }, cliente, { recursoEsperado: "https://rise.teste/mcp" });
    conferir("pedido de autorizacao bom", validar({}), {
      ok: true,
      pedido: { clientId: "cliente-1", redirectUri: "https://claude.ai/api/mcp/auth_callback", codeChallenge: desafio, state: "abc", resource: "https://rise.teste/mcp", escopos: ["consultar"] },
    });
    conferir("aceita URLSearchParams, sem scope e sem resource (vale o esperado)", oauth.validarPedidoDeAutorizacao(new URLSearchParams({ ...pedidoBom, scope: "", resource: "" }), cliente, { recursoEsperado: "https://rise.teste/mcp" }).pedido?.resource, "https://rise.teste/mcp");
    conferir("loopback do Claude Code com outra porta passa", validar({ redirect_uri: "http://localhost:4567/callback" }).pedido?.redirectUri, "http://localhost:4567/callback");
    const resumo = (resultado) => [resultado.ok, resultado.erro, resultado.redirecionavel];
    conferir(
      "pedidos recusados, e quais podem voltar ao cliente com o erro",
      [
        resumo(validar({ code_challenge: "" })),
        resumo(validar({ code_challenge_method: "plain" })),
        resumo(validar({ code_challenge: "curto" })),
        resumo(validar({ redirect_uri: "https://chatgpt.com/connector_platform_oauth_redirect" })),
        resumo(validar({ redirect_uri: "" })),
        resumo(validar({ resource: "https://rise.teste/outro" })),
        resumo(validar({ scope: "consultar escrever" })),
        resumo(validar({ client_id: "outro" })),
        resumo(validar({ response_type: "token" })),
        resumo(oauth.validarPedidoDeAutorizacao(pedidoBom, null, { recursoEsperado: "https://rise.teste/mcp" })),
      ],
      [
        [false, "invalid_request", true],
        [false, "invalid_request", true],
        [false, "invalid_request", true],
        [false, "invalid_request", false],
        [false, "invalid_request", false],
        [false, "invalid_target", true],
        [false, "invalid_scope", true],
        [false, "invalid_client", false],
        [false, "unsupported_response_type", true],
        [false, "invalid_client", false],
      ],
    );

    // O par do RFC 7636, apendice B.
    conferir(
      "PKCE S256",
      [oauth.conferirPkce("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk", desafio), oauth.conferirPkce("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXl", desafio), oauth.conferirPkce("curto", desafio), oauth.conferirPkce(undefined, desafio)],
      [true, false, false, false],
    );
    const segredo = oauth.gerarSegredo();
    conferir(
      "segredo aleatorio em base64url e hash sha-256 hex",
      [/^[A-Za-z0-9_-]{43}$/.test(segredo), segredo === oauth.gerarSegredo(), oauth.hashDoSegredo("abc"), oauth.hashDoSegredo(segredo) === segredo],
      [true, false, "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad", false],
    );

    conferir(
      "url de retorno com code, state e iss; a de erro com error e error_description",
      [
        oauth.urlDeRetorno("https://claude.ai/api/mcp/auth_callback", { code: "c1", state: "s 1", iss: origem }),
        oauth.urlDeRetorno("http://localhost:4567/callback?x=1", { code: "c1", iss: origem }),
        oauth.urlDeErro("https://claude.ai/api/mcp/auth_callback", { erro: "access_denied", descricao: "Recusado.", state: "s", iss: origem }),
      ],
      [
        "https://claude.ai/api/mcp/auth_callback?code=c1&state=s+1&iss=https%3A%2F%2Frise.teste",
        "http://localhost:4567/callback?x=1&code=c1&iss=https%3A%2F%2Frise.teste",
        "https://claude.ai/api/mcp/auth_callback?error=access_denied&error_description=Recusado.&state=s&iss=https%3A%2F%2Frise.teste",
      ],
    );
    const json = oauth.respostaJson(400, { error: "invalid_request" });
    conferir("resposta JSON sem cache", [json.status, json.headers.get("content-type"), json.headers.get("cache-control"), await json.json()], [400, "application/json", "no-store", { error: "invalid_request" }]);
    conferir(
      "desafio do WWW-Authenticate",
      [oauth.cabecalhoDeDesafio(origem), oauth.cabecalhoDeDesafio(origem, { erro: "invalid_token", descricao: 'Token "inválido".' }), oauth.cabecalhoDeDesafio(origem, { erro: "insufficient_scope", escopo: "consultar" })],
      [
        'Bearer resource_metadata="https://rise.teste/.well-known/oauth-protected-resource/mcp"',
        'Bearer resource_metadata="https://rise.teste/.well-known/oauth-protected-resource/mcp", error="invalid_token", error_description="Token inválido."',
        'Bearer resource_metadata="https://rise.teste/.well-known/oauth-protected-resource/mcp", error="insufficient_scope", scope="consultar"',
      ],
    );

    const pedido = (url, cabecalhos = {}) => new Request(url, { headers: cabecalhos });
    const vps = { APP_URL_PUBLICA: "https://rise.4hobby.com.br/" };
    conferir(
      "origem do Rise: APP_URL_PUBLICA sem a barra; sem ela, a do pedido",
      [oauth.origemDoRise(pedido("http://app:3000/mcp"), vps), oauth.origemDoRise(pedido("https://localhost:3000/mcp"), {})],
      ["https://rise.4hobby.com.br", "https://localhost:3000"],
    );
    conferir(
      "Host: na VPS so o da APP_URL_PUBLICA; no PC so localhost e 127.0.0.1",
      [
        oauth.hostPermitido(pedido("http://app:3000/mcp", { host: "rise.4hobby.com.br" }), vps),
        oauth.hostPermitido(pedido("http://app:3000/mcp", { host: "RISE.4hobby.com.br" }), vps),
        oauth.hostPermitido(pedido("http://app:3000/mcp", { host: "atacante.com" }), vps),
        oauth.hostPermitido(pedido("https://localhost:3000/mcp", { host: "localhost:3000" }), {}),
        oauth.hostPermitido(pedido("https://127.0.0.1:3000/mcp", { host: "127.0.0.1:3000" }), {}),
        oauth.hostPermitido(pedido("https://localhost:3000/mcp", { host: "rebinding.atacante.com:3000" }), {}),
      ],
      [true, true, false, true, true, false],
    );
    conferir(
      "Origin: ausente passa; so a do proprio Rise; 'null' e outro site nao",
      [
        oauth.originPermitida(pedido("https://rise.4hobby.com.br/mcp"), vps),
        oauth.originPermitida(pedido("https://rise.4hobby.com.br/mcp", { origin: "https://rise.4hobby.com.br" }), vps),
        oauth.originPermitida(pedido("https://rise.4hobby.com.br/mcp", { origin: "https://atacante.com" }), vps),
        oauth.originPermitida(pedido("https://rise.4hobby.com.br/mcp", { origin: "null" }), vps),
      ],
      [true, true, false, false],
    );
  }

  // -------------------------------------------------------------------------
  // Tarefa 4 — Clientes, codigos e tokens no banco (so hash), com rotacao e revogacao por familia
  // -------------------------------------------------------------------------
  {
    console.log("\nOAuth no banco");
    const banco = await import("../src/lib/mcp/oauthBanco.js");
    const { hashDoSegredo } = await import("../src/lib/mcp/oauth.js");
    const login = "zz-mcp-andrea";
    const verificador = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
    const desafio = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";
    const retorno = "https://claude.ai/api/mcp/auth_callback";
    const recurso = "https://rise.teste/mcp";
    const agora = Date.now();

    const registrado = await banco.registrarCliente({ nome: "ZZ-MCP Claude", redirectUris: [retorno] });
    conferir("registrar e carregar o cliente", await banco.carregarCliente(registrado.clientId), { id: registrado.clientId, nome: "ZZ-MCP Claude", redirectUris: [retorno] });
    conferir("cliente inexistente ou id que nao e texto", [await banco.carregarCliente("nao-existe"), await banco.carregarCliente(undefined), await banco.carregarCliente({ id: 1 })], [null, null, null]);

    const novoCodigo = () => banco.emitirCodigo({ clienteId: registrado.clientId, login, redirectUri: retorno, codeChallenge: desafio, resource: recurso, escopos: ["consultar"] }, { agora });
    const trocar = (codigo, mudancas = {}, opcoes = { agora }) =>
      banco.trocarCodigo({ codigo, clientId: registrado.clientId, redirectUri: retorno, codeVerifier: verificador, resource: recurso, ...mudancas }, opcoes);

    const codigo = await novoCodigo();
    const guardado = await prisma.codigoMcp.findFirst({ where: { clienteId: registrado.clientId } });
    conferir("o banco guarda so o hash do codigo", [guardado.hash === codigo, guardado.hash === hashDoSegredo(codigo), guardado.expiraEm.getTime() - agora], [false, true, 300000]);

    const troca = await trocar(codigo);
    conferir("troca boa devolve acesso e renovacao", [troca.ok, troca.tokens?.token_type, troca.tokens?.expires_in, troca.tokens?.scope, typeof troca.tokens?.access_token, typeof troca.tokens?.refresh_token], [true, "Bearer", 3600, "consultar", "string", "string"]);
    conferir(
      "o token vale e o banco nao tem o texto dele",
      [(await banco.validarTokenDeAcesso(troca.tokens.access_token, { agora }))?.login, (await banco.validarTokenDeAcesso(troca.tokens.access_token, { agora }))?.clienteNome, await prisma.tokenMcp.count({ where: { OR: [{ hashAcesso: troca.tokens.access_token }, { hashRenovacao: troca.tokens.refresh_token }] } })],
      [login, "ZZ-MCP Claude", 0],
    );
    conferir("acesso vence em 1 hora", await banco.validarTokenDeAcesso(troca.tokens.access_token, { agora: agora + 3601e3 }), null);

    const reuso = await trocar(codigo);
    conferir("codigo usado de novo: invalid_grant e o token da primeira troca cai", [reuso.erro, await banco.validarTokenDeAcesso(troca.tokens.access_token, { agora })], ["invalid_grant", null]);

    const recusas = [
      await trocar(await novoCodigo(), { codeVerifier: "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXl" }),
      await trocar(await novoCodigo(), { redirectUri: "http://localhost/callback" }),
      await trocar(await novoCodigo(), { resource: "https://rise.teste/outro" }),
      await trocar(await novoCodigo(), {}, { agora: agora + 6 * 60e3 }),
      await trocar(await novoCodigo(), { clientId: "outro-cliente" }),
      await trocar("codigo-que-nao-existe"),
      await trocar(undefined),
    ];
    conferir(
      "troca recusada: PKCE, retorno, recurso, codigo vencido, outro cliente, codigo inventado e sem codigo",
      recusas.map((resultado) => [resultado.ok, resultado.erro]),
      [[false, "invalid_grant"], [false, "invalid_grant"], [false, "invalid_grant"], [false, "invalid_grant"], [false, "invalid_grant"], [false, "invalid_grant"], [false, "invalid_request"]],
    );
    conferir("troca sem resource vale o do codigo", (await trocar(await novoCodigo(), { resource: undefined })).ok, true);

    const primeiro = (await trocar(await novoCodigo())).tokens;
    const renovado = await banco.renovarToken({ refreshToken: primeiro.refresh_token, clientId: registrado.clientId }, { agora });
    conferir(
      "renovacao gira o par: o antigo cai, o novo vale",
      [renovado.ok, renovado.tokens.refresh_token !== primeiro.refresh_token, await banco.validarTokenDeAcesso(primeiro.access_token, { agora }), (await banco.validarTokenDeAcesso(renovado.tokens.access_token, { agora }))?.login],
      [true, true, null, login],
    );
    const roubada = await banco.renovarToken({ refreshToken: primeiro.refresh_token, clientId: registrado.clientId }, { agora });
    conferir("renovacao ja trocada usada de novo: invalid_grant e a familia inteira cai", [roubada.erro, await banco.validarTokenDeAcesso(renovado.tokens.access_token, { agora })], ["invalid_grant", null]);

    const outro = (await trocar(await novoCodigo())).tokens;
    conferir(
      "renovacao recusada: outro cliente, vencida (31 dias), inventada e sem texto",
      [
        (await banco.renovarToken({ refreshToken: outro.refresh_token, clientId: "outro-cliente" }, { agora })).erro,
        (await banco.renovarToken({ refreshToken: outro.refresh_token, clientId: registrado.clientId }, { agora: agora + 31 * 864e5 })).erro,
        (await banco.renovarToken({ refreshToken: "inventada", clientId: registrado.clientId }, { agora })).erro,
        (await banco.renovarToken({ refreshToken: undefined, clientId: registrado.clientId }, { agora })).erro,
      ],
      ["invalid_grant", "invalid_grant", "invalid_grant", "invalid_request"],
    );
    conferir("a renovacao recusada por outro cliente nao derruba a conexao", Boolean(await banco.validarTokenDeAcesso(outro.access_token, { agora })), true);

    // Conexoes: so as familias vivas do login. Os blocos acima deixaram algumas vivas: revogar todas e montar duas do zero
    // deixa a conta exata.
    await prisma.tokenMcp.updateMany({ where: { login }, data: { revogadoEm: new Date(agora) } });
    const familiaViva = (await trocar(await novoCodigo())).tokens;
    const familiaRevogada = (await trocar(await novoCodigo())).tokens;
    const doToken = async (token) => (await banco.validarTokenDeAcesso(token.access_token, { agora })).familia;
    const revogar = await doToken(familiaRevogada);
    conferir("desconectar uma conexao de outro login nao revoga nada", (await banco.revogarConexao(revogar, "zz-mcp-outra", { agora })).revogados, 0);
    conferir("desconectar a propria conexao revoga a familia", (await banco.revogarConexao(revogar, login, { agora })).revogados, 1);
    await banco.renovarToken({ refreshToken: familiaViva.refresh_token, clientId: registrado.clientId }, { agora: agora + 1000 });
    const conexoes = await banco.listarConexoesDoLogin(login, { agora: agora + 2000 });
    conferir(
      "conexoes: so a viva, uma linha mesmo depois de renovar, com a data em que nasceu",
      [conexoes.length, conexoes[0]?.familia === (await prisma.tokenMcp.findFirst({ where: { hashAcesso: hashDoSegredo(familiaViva.access_token) } }))?.familia, conexoes[0]?.clienteNome, conexoes[0]?.criadoEm instanceof Date],
      [1, true, "ZZ-MCP Claude", true],
    );
    conferir("conexoes de quem nao tem nenhuma", await banco.listarConexoesDoLogin("zz-mcp-ninguem", { agora }), []);
  }

  // -------------------------------------------------------------------------
  // Tarefa 5 — A sessao de Acessos pelo login do token e o portao 401/403 do /mcp
  // -------------------------------------------------------------------------
  {
    console.log("\nPortão");
    const { permissoesDoLogin } = await import("../src/lib/acessos/banco.js");
    const { exigirTokenMcp, autenticacaoParaSdk } = await import("../src/lib/mcp/portao.js");
    const banco = await import("../src/lib/mcp/oauthBanco.js");
    const agora = Date.now();
    const env = { APP_URL_PUBLICA: "https://rise.teste", RISE_PRODUCAO: "1" };

    const funcao = await prisma.funcaoRise.create({
      data: { nome: "ZZ-MCP Atendimento", permissoes: { create: [{ recurso: "tela.riseAi", nivel: "ver" }, { recurso: "riseAi.chat", nivel: "editar" }, { recurso: "dado.estoqueExato", nivel: "ver" }] } },
    });
    const soTela = await prisma.funcaoRise.create({ data: { nome: "ZZ-MCP So tela", permissoes: { create: [{ recurso: "tela.riseAi", nivel: "ver" }] } } });
    const usuario = (login, funcaoId, extra = {}) => prisma.usuarioRise.create({ data: { login, nome: login, ...extra, funcoes: { create: [{ funcaoId }] } } });
    await usuario("zz-mcp-andrea", funcao.id);
    await usuario("zz-mcp-sem", soTela.id);
    await usuario("zz-mcp-inativa", funcao.id, { ativo: false });
    await usuario("zz-mcp-excecao", funcao.id, { excecoes: { create: [{ recurso: "dado.custo", nivel: "ver" }] } });

    const andrea = await permissoesDoLogin("zz-mcp-andrea", { env });
    conferir(
      "sessao pelo login: a funcao vale, sem custo, estoque exato liberado",
      [andrea.estado, andrea.administrador, andrea.pode("riseAi.chat", "editar"), andrea.pode("dado.custo", "ver"), andrea.pode("dado.estoqueExato", "ver")],
      ["ok", false, true, false, true],
    );
    conferir("a excecao pessoal vale como na tela", (await permissoesDoLogin("zz-mcp-excecao", { env })).pode("dado.custo", "ver"), true);
    conferir(
      "inativo, nao cadastrado e vazio",
      [(await permissoesDoLogin("zz-mcp-inativa", { env })).estado, (await permissoesDoLogin("zz-mcp-ninguem", { env })).estado, (await permissoesDoLogin("", { env })).estado],
      ["inativo", "nao-cadastrado", "nao-cadastrado"],
    );
    conferir(
      "administrador pelo .env; 'pc' so e administrador no Rise do PC",
      [
        (await permissoesDoLogin("zz-mcp-andrea", { env: { ...env, RISE_AI_ADMINS: "ZZ-MCP-Andrea" } })).administrador,
        (await permissoesDoLogin("pc", { env: {} })).administrador,
        (await permissoesDoLogin("pc", { env })).estado,
      ],
      [true, true, "nao-cadastrado"],
    );

    const cliente = await banco.registrarCliente({ nome: "ZZ-MCP Claude", redirectUris: ["https://claude.ai/api/mcp/auth_callback"] });
    const tokenDe = async (login) => {
      const codigo = await banco.emitirCodigo({ clienteId: cliente.clientId, login, redirectUri: "https://claude.ai/api/mcp/auth_callback", codeChallenge: "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM", resource: "https://rise.teste/mcp", escopos: ["consultar"] }, { agora });
      return (await banco.trocarCodigo({ codigo, clientId: cliente.clientId, redirectUri: "https://claude.ai/api/mcp/auth_callback", codeVerifier: "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk" }, { agora })).tokens.access_token;
    };
    const pedido = (autorizacao) => new Request("https://rise.teste/mcp", { method: "POST", headers: autorizacao ? { authorization: autorizacao } : {} });
    const portao = (autorizacao, opcoes = {}) => exigirTokenMcp(pedido(autorizacao), { env, agora, ...opcoes });
    const resumo = async (resultado) =>
      resultado.ok ? ["ok"] : [resultado.resposta.status, resultado.resposta.headers.get("www-authenticate"), (await resultado.resposta.json()).error];
    const desafio = 'Bearer resource_metadata="https://rise.teste/.well-known/oauth-protected-resource/mcp"';
    const invalido = `${desafio}, error="invalid_token", error_description="Token inválido ou vencido."`;

    const tokenAndrea = await tokenDe("zz-mcp-andrea");
    conferir("sem Authorization: 401 com o desafio (sem error)", await resumo(await portao(null)), [401, desafio, "unauthorized"]);
    conferir("Authorization que nao e Bearer: 401 invalid_token", await resumo(await portao("Basic eDp5")), [401, invalido, "invalid_token"]);
    conferir("token inventado: 401 invalid_token", await resumo(await portao("Bearer inventado")), [401, invalido, "invalid_token"]);
    conferir("token vencido: 401 invalid_token", await resumo(await portao(`Bearer ${tokenAndrea}`, { agora: agora + 2 * 3600e3 })), [401, invalido, "invalid_token"]);
    conferir("usuario inativo: 401 igual ao do token vencido (nao revela o motivo)", await resumo(await portao(`Bearer ${await tokenDe("zz-mcp-inativa")}`)), [401, invalido, "invalid_token"]);
    conferir("login que nao existe mais: 401", (await resumo(await portao(`Bearer ${await tokenDe("zz-mcp-ninguem")}`)))[0], 401);
    conferir(
      "sem o Acesso pelo Claude e ChatGPT: 403 insufficient_scope",
      await resumo(await portao(`Bearer ${await tokenDe("zz-mcp-sem")}`)),
      [403, `${desafio}, error="insufficient_scope", error_description="Sem acesso ao Rise pelo Claude ou ChatGPT.", scope="consultar"`, "insufficient_scope"],
    );

    const bom = await portao(`Bearer ${tokenAndrea}`);
    conferir(
      "token bom: a autenticacao com o login, o cliente e as permissoes",
      [bom.ok, bom.autenticacao?.login, bom.autenticacao?.clienteNome, bom.autenticacao?.administrador, bom.autenticacao?.pode("dado.custo", "ver"), bom.autenticacao?.pode("riseAi.chat", "editar")],
      [true, "zz-mcp-andrea", "ZZ-MCP Claude", false, false, true],
    );
    conferir("'bearer' minusculo tambem vale (RFC 6750)", (await portao(`bearer ${tokenAndrea}`)).ok, true);

    await prisma.usuarioRise.update({ where: { login: "zz-mcp-andrea" }, data: { ativo: false } });
    conferir("desativar o usuario corta o token que ja estava valendo, na hora", (await resumo(await portao(`Bearer ${tokenAndrea}`)))[0], 401);
    await prisma.usuarioRise.update({ where: { login: "zz-mcp-andrea" }, data: { ativo: true } });

    const foraDoAr = await portao(`Bearer ${tokenAndrea}`, { dependencias: { permissoesDoLogin: async () => ({ estado: "erro-banco", pode: () => false }) } });
    conferir("banco fora do ar: 503 (um 401 mandaria o Claude pedir login de novo)", [foraDoAr.resposta?.status, foraDoAr.resposta?.headers.get("retry-after")], [503, "30"]);
    const lancou = await portao(`Bearer ${tokenAndrea}`, { dependencias: { validarTokenDeAcesso: async () => { throw new Error("banco"); } } });
    conferir("erro ao ler o token tambem vira 503", lancou.resposta?.status, 503);

    const sdk = autenticacaoParaSdk(bom.autenticacao);
    conferir(
      "authInfo do SDK sem o texto do token, com a validade em segundos",
      [sdk.token, sdk.clientId, sdk.scopes, sdk.expiresAt === Math.floor(bom.autenticacao.expiraEm.getTime() / 1000), sdk.extra.autenticacao.login],
      ["", cliente.clientId, ["consultar"], true, "zz-mcp-andrea"],
    );
  }

  // -------------------------------------------------------------------------
  // Tarefa 6 — Rotas publicas do protocolo: os dois metadados, o registro dinamico e o endpoint de token
  // -------------------------------------------------------------------------
  {
    console.log("\nRotas do OAuth");
    // As rotas leem o process.env (como no servidor): a origem publica de teste so durante este bloco.
    const appUrlAntes = process.env.APP_URL_PUBLICA;
    process.env.APP_URL_PUBLICA = "https://rise.teste";
    try {
      const recurso = await import("../src/app/.well-known/oauth-protected-resource/[[...resto]]/route.js");
      const servidor = await import("../src/app/.well-known/oauth-authorization-server/route.js");
      const registro = await import("../src/app/mcp/oauth/register/route.js");
      const token = await import("../src/app/mcp/oauth/token/route.js");
      const banco = await import("../src/lib/mcp/oauthBanco.js");
      const { metadadosDoRecurso, metadadosDoServidor } = await import("../src/lib/mcp/oauth.js");
      const params = (resto) => ({ params: Promise.resolve(resto === undefined ? {} : { resto }) });
      const get = (caminho, cabecalhos = {}) => new Request(`https://rise.teste${caminho}`, { headers: cabecalhos });

      const metadadoRaiz = await recurso.GET(get("/.well-known/oauth-protected-resource"), params(undefined));
      const metadadoMcp = await recurso.GET(get("/.well-known/oauth-protected-resource/mcp"), params(["mcp"]));
      conferir(
        "metadado do recurso na raiz e em /mcp, com cache curto e CORS",
        [metadadoRaiz.status, await metadadoRaiz.json(), metadadoMcp.status, await metadadoMcp.json(), metadadoMcp.headers.get("cache-control"), metadadoMcp.headers.get("access-control-allow-origin")],
        [200, metadadosDoRecurso("https://rise.teste"), 200, metadadosDoRecurso("https://rise.teste"), "public, max-age=300", "*"],
      );
      conferir("metadado do recurso com outro sufixo: 404", (await recurso.GET(get("/.well-known/oauth-protected-resource/outro"), params(["outro"]))).status, 404);
      const metadadoServidor = await servidor.GET(get("/.well-known/oauth-authorization-server"));
      conferir("metadado do servidor de autorizacao", [metadadoServidor.status, await metadadoServidor.json()], [200, metadadosDoServidor("https://rise.teste")]);
      conferir("Host de outro nome: 421", [(await servidor.GET(get("/.well-known/oauth-authorization-server", { host: "atacante.com" }))).status, (await recurso.GET(get("/.well-known/oauth-protected-resource", { host: "atacante.com" }), params(undefined))).status], [421, 421]);
      const opcoes = await servidor.OPTIONS(get("/.well-known/oauth-authorization-server"));
      conferir("OPTIONS dos metadados: 204 com CORS", [opcoes.status, opcoes.headers.get("access-control-allow-origin"), opcoes.headers.get("access-control-allow-methods")], [204, "*", "GET, OPTIONS"]);

      const registrar = (corpo, cabecalhos = {}) =>
        registro.POST(new Request("https://rise.teste/mcp/oauth/register", { method: "POST", headers: { "content-type": "application/json", ...cabecalhos }, body: typeof corpo === "string" ? corpo : JSON.stringify(corpo) }));
      const doClaude = { client_name: "ZZ-MCP Claude", redirect_uris: ["https://claude.ai/api/mcp/auth_callback"], grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none" };
      const respostaRegistro = await registrar(doClaude);
      const registrado = await respostaRegistro.json();
      conferir(
        "registro do claude.ai: 201 com o client_id, que existe no banco",
        [respostaRegistro.status, registrado.client_name, registrado.redirect_uris, registrado.token_endpoint_auth_method, typeof registrado.client_id_issued_at, Boolean(await banco.carregarCliente(registrado.client_id))],
        [201, "ZZ-MCP Claude", ["https://claude.ai/api/mcp/auth_callback"], "none", "number", true],
      );
      const ruim = await registrar({ ...doClaude, redirect_uris: ["https://atacante.com/cb"] });
      conferir("registro com retorno de fora: 400 invalid_redirect_uri", [ruim.status, (await ruim.json()).error], [400, "invalid_redirect_uri"]);
      conferir("registro com corpo que nao e JSON: 400", [(await registrar("{nao e json")).status], [400]);
      conferir("registro com Host de outro nome: 421", (await registrar(doClaude, { host: "atacante.com" })).status, 421);
      // Ja foram 3 pedidos neste minuto (o de Host errado nao conta: e recusado antes do limite). O limite e 10 por minuto.
      const extras = [];
      for (let vez = 0; vez < 8; vez++) extras.push((await registrar({ ...doClaude, client_name: `ZZ-MCP extra ${vez}` })).status);
      conferir("do 4.o ao 10.o registro passam; o 11.o no mesmo minuto leva 429", extras, [201, 201, 201, 201, 201, 201, 201, 429]);

      const verificador = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
      const retorno = "https://claude.ai/api/mcp/auth_callback";
      const novoCodigo = () => banco.emitirCodigo({ clienteId: registrado.client_id, login: "zz-mcp-andrea", redirectUri: retorno, codeChallenge: "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM", resource: "https://rise.teste/mcp", escopos: ["consultar"] });
      const pedirToken = (campos, { json = false, cabecalhos = {} } = {}) =>
        token.POST(
          new Request("https://rise.teste/mcp/oauth/token", {
            method: "POST",
            headers: { "content-type": json ? "application/json" : "application/x-www-form-urlencoded", ...cabecalhos },
            body: json ? JSON.stringify(campos) : new URLSearchParams(campos).toString(),
          }),
        );
      const bom = await pedirToken({ grant_type: "authorization_code", code: await novoCodigo(), code_verifier: verificador, client_id: registrado.client_id, redirect_uri: retorno, resource: "https://rise.teste/mcp" });
      const tokens = await bom.json();
      conferir("troca do codigo pelo formulario: 200, Bearer, 3600 s, sem cache", [bom.status, tokens.token_type, tokens.expires_in, typeof tokens.refresh_token, bom.headers.get("cache-control")], [200, "Bearer", 3600, "string", "no-store"]);
      const peloJson = await pedirToken({ grant_type: "authorization_code", code: await novoCodigo(), code_verifier: verificador, client_id: registrado.client_id, redirect_uri: retorno }, { json: true });
      conferir("troca do codigo por JSON tambem vale", peloJson.status, 200);
      const renovado = await pedirToken({ grant_type: "refresh_token", refresh_token: tokens.refresh_token, client_id: registrado.client_id });
      conferir("renovacao: 200 com um refresh novo", [renovado.status, (await renovado.json()).refresh_token !== tokens.refresh_token], [200, true]);
      const resumo = async (resposta) => [resposta.status, (await resposta.json()).error];
      conferir(
        "token recusado: grant desconhecido, sem grant, cliente inventado, codigo errado, refresh reusado",
        [
          await resumo(await pedirToken({ grant_type: "password", client_id: registrado.client_id })),
          await resumo(await pedirToken({ client_id: registrado.client_id })),
          await resumo(await pedirToken({ grant_type: "authorization_code", code: "x", code_verifier: verificador, client_id: "inventado", redirect_uri: retorno })),
          await resumo(await pedirToken({ grant_type: "authorization_code", code: "x", code_verifier: verificador, client_id: registrado.client_id, redirect_uri: retorno })),
          await resumo(await pedirToken({ grant_type: "refresh_token", refresh_token: tokens.refresh_token, client_id: registrado.client_id })),
        ],
        [[400, "unsupported_grant_type"], [400, "invalid_request"], [401, "invalid_client"], [400, "invalid_grant"], [400, "invalid_grant"]],
      );
      conferir("token com Host de outro nome: 421", (await pedirToken({ grant_type: "refresh_token" }, { cabecalhos: { host: "atacante.com" } })).status, 421);
    } finally {
      if (appUrlAntes === undefined) delete process.env.APP_URL_PUBLICA;
      else process.env.APP_URL_PUBLICA = appUrlAntes;
    }
  }

  // -------------------------------------------------------------------------
  // Tarefa 7 — A tela Autorizar: o pedido conferido, a decisao que emite o codigo e a volta ao cliente
  // -------------------------------------------------------------------------
  {
    console.log("\nAutorizar");
    const { prepararAutorizacao, decidirAutorizacao } = await import("../src/lib/mcp/autorizacao.js");
    const { origemPelosCabecalhos } = await import("../src/lib/mcp/oauth.js");
    const banco = await import("../src/lib/mcp/oauthBanco.js");
    const origem = "https://rise.teste";
    const retorno = "https://claude.ai/api/mcp/auth_callback";
    const cliente = await banco.registrarCliente({ nome: "ZZ-MCP Claude", redirectUris: [retorno, "http://localhost/callback"] });
    const params = {
      response_type: "code",
      client_id: cliente.clientId,
      redirect_uri: retorno,
      code_challenge: "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
      code_challenge_method: "S256",
      state: "estado-1",
      resource: "https://rise.teste/mcp",
      scope: "consultar",
    };

    conferir(
      "preparar: o nome do cliente e para onde o codigo volta",
      await prepararAutorizacao(params, { origem }),
      { ok: true, cliente: { nome: "ZZ-MCP Claude" }, destino: "claude.ai", params: { client_id: cliente.clientId, redirect_uri: retorno, code_challenge: params.code_challenge, code_challenge_method: "S256", state: "estado-1", resource: "https://rise.teste/mcp", scope: "consultar" } },
    );
    conferir("preparar: retorno local aparece como este computador", (await prepararAutorizacao({ ...params, redirect_uri: "http://localhost:4567/callback" }, { origem })).destino, "este computador (Claude Code)");
    conferir(
      "preparar: cliente desconhecido e retorno fora do registro ficam na tela, sem endereco de volta",
      [await prepararAutorizacao({ ...params, client_id: "inventado" }, { origem }), (await prepararAutorizacao({ ...params, redirect_uri: "https://chatgpt.com/connector_platform_oauth_redirect" }, { origem })).url],
      [{ ok: false, motivo: "Cliente desconhecido." }, undefined],
    );
    const escopoRuim = await prepararAutorizacao({ ...params, scope: "escrever" }, { origem });
    conferir("preparar: escopo errado volta ao cliente com o erro", [escopoRuim.ok, new URL(escopoRuim.url).searchParams.get("error"), new URL(escopoRuim.url).searchParams.get("state")], [false, "invalid_scope", "estado-1"]);

    const autorizado = await decidirAutorizacao({ params, login: "zz-mcp-andrea", decisao: "autorizar", origem });
    const volta = new URL(autorizado.url);
    conferir("autorizar: volta ao claude.ai com code, state e iss", [autorizado.ok, `${volta.origin}${volta.pathname}`, volta.searchParams.get("state"), volta.searchParams.get("iss"), Boolean(volta.searchParams.get("code"))], [true, retorno, "estado-1", origem, true]);
    const troca = await banco.trocarCodigo({ codigo: volta.searchParams.get("code"), clientId: cliente.clientId, redirectUri: retorno, codeVerifier: "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk" });
    conferir("o codigo da tela troca por um token do login que autorizou", (await banco.validarTokenDeAcesso(troca.tokens?.access_token))?.login, "zz-mcp-andrea");

    const recusado = new URL((await decidirAutorizacao({ params, login: "zz-mcp-andrea", decisao: "recusar", origem })).url);
    conferir("recusar: volta com access_denied e o state, sem codigo", [recusado.searchParams.get("error"), recusado.searchParams.get("state"), recusado.searchParams.has("code")], ["access_denied", "estado-1", false]);
    conferir(
      "decidir recusa sem endereco de volta: cliente desconhecido, retorno de fora, decisao estranha, sem login",
      [
        await decidirAutorizacao({ params: { ...params, client_id: "inventado" }, login: "zz-mcp-andrea", decisao: "autorizar", origem }),
        (await decidirAutorizacao({ params: { ...params, redirect_uri: "https://atacante.com/cb" }, login: "zz-mcp-andrea", decisao: "autorizar", origem })).url,
        await decidirAutorizacao({ params, login: "zz-mcp-andrea", decisao: "talvez", origem }),
        await decidirAutorizacao({ params, login: "", decisao: "autorizar", origem }),
      ],
      [{ ok: false, motivo: "Cliente desconhecido." }, undefined, { ok: false, motivo: "Decisão inválida." }, { ok: false, motivo: "Entre no Rise para autorizar." }],
    );
    conferir("decidir com escopo errado nao emite codigo", [await prisma.codigoMcp.count({ where: { clienteId: cliente.clientId } }), (await decidirAutorizacao({ params: { ...params, scope: "escrever" }, login: "zz-mcp-andrea", decisao: "autorizar", origem })).ok, await prisma.codigoMcp.count({ where: { clienteId: cliente.clientId } })], [1, false, 1]);

    const cabecalhos = (mapa) => new Headers(mapa);
    conferir(
      "origem pela requisicao da tela: APP_URL_PUBLICA; sem ela, o host e o protocolo do pedido",
      [
        origemPelosCabecalhos(cabecalhos({ host: "app:3000" }), { APP_URL_PUBLICA: "https://rise.4hobby.com.br/" }),
        origemPelosCabecalhos(cabecalhos({ host: "localhost:3000" }), {}),
        origemPelosCabecalhos(cabecalhos({ host: "localhost:3000", "x-forwarded-proto": "http" }), {}),
      ],
      ["https://rise.4hobby.com.br", "https://localhost:3000", "http://localhost:3000"],
    );
  }

  // -------------------------------------------------------------------------
  // Tarefa 8 — O servidor MCP: as ferramentas de leitura com o pode() do login, o registro de cada chamada e anotarDuvida
  // -------------------------------------------------------------------------
  {
    console.log("\nServidor MCP");
    const { responderMcp, INSTRUCOES } = await import("../src/lib/mcp/servidor.js");
    const { argumentosParaRegistro } = await import("../src/lib/mcp/registro.js");
    await prisma.produto.create({ data: { ativo: true, conferido: true, sku: "ZZ-MCP-1", tituloBase: "PLACA ZZMCP TESTE", precoVenda: 20, custo: 10, estoque: 7 } });

    const login = "zz-mcp-andrea";
    const restritos = ["dado.custo", "dado.margem", "dado.concorrentes", "dado.financeiro"];
    const autenticacao = (pode, quem = login) => ({ login: quem, clienteId: "zz-mcp-cliente", clienteNome: "Claude", escopos: ["consultar"], familia: "zz-mcp-familia", expiraEm: new Date(Date.now() + 3600e3), administrador: false, pode });
    const andrea = autenticacao((id) => !restritos.includes(id));
    let id = 100;
    const chamar = async (nome, argumentos, quem = andrea) =>
      (await lerRespostaMcp(await responderMcp(pedidoMcp("tools/call", { name: nome, arguments: argumentos }, { id: id++ }), quem)))?.result ?? null;
    const textoDe = (resultado) => resultado?.content?.[0]?.text ?? "";
    const chamadas = () => prisma.chamadaMcp.findMany({ where: { login }, orderBy: { quando: "asc" } });

    const descoberta = (await lerRespostaMcp(await responderMcp(pedidoMcp("server/discover", {}, { id: id++ }), andrea)))?.result;
    const lista = (await lerRespostaMcp(await responderMcp(pedidoMcp("tools/list", {}, { id: id++ }), andrea)))?.result?.tools ?? [];
    conferir(
      "as 7 ferramentas de leitura e a anotarDuvida, nas instrucoes a ordem de anotar",
      [
        lista.map((ferramenta) => ferramenta.name).sort(),
        lista.filter((ferramenta) => ferramenta.annotations?.readOnlyHint).length,
        descoberta?.instructions === INSTRUCOES && INSTRUCOES.includes("anotarDuvida"),
      ],
      [
        ["anotarDuvida", "anunciosDoProduto", "baixarCandidatas", "buscarConhecimento", "buscarNoMercado", "buscarProdutos", "buscarProdutosSimilares", "calcularEstudoDeViabilidade", "compararProdutos", "comprasACaminhoDoProduto", "consultarEstoque", "consultarPreco", "consultarProduto", "criarKit", "criarProduto", "filtrarProdutos", "folhaDeContato", "gravarEstudoDeViabilidade", "gravarPropostaML", "gravarSecao", "historicoDePreco", "lerCategoriaML", "lerParaEstudoDeViabilidade", "lerParaProposta", "lerParaPropostaML", "lerPedidoDeCompra", "lerPedidoDeVenda", "lerProposta", "lerPropostaParaCliente", "listarClientes", "listarConcorrentes", "listarEstudosDeViabilidade", "listarFornecedores", "listarMarcas", "listarPedidosDeCompra", "listarPedidosDeVenda", "listarPropostasParaCliente", "listarTransportadoras", "marcarReferencias", "definirPagamentoDoPedidoDeCompra", "montarPedidoDeCompra", "mudarSituacaoDoPedidoDeCompra", "produtosAbaixoDoMinimo", "reaproveitarAnuncioML", "relatorioDeVendas", "roteiroDaAnaliseDeFornecedor", "roteiroDaProposta", "roteiroDoEstudoDeViabilidade", "sincronizarComBling", "sincronizarComLojaIntegrada", "situacaoDoProduto", ...ESTOQUE, ...FRETE, ...ATENDIMENTO_ML, ...DIA_A_DIA_ESCRITA, ...DIA_A_DIA_LEITURA, ...INSUMOS, ...LOJA_INTEGRADA_MARKETING, ...FERIAS, ...FINANCEIRO_LEITURA, ...FINANCEIRO_ESCRITA, ...A_PAGAR_LEITURA, ...A_PAGAR_ESCRITA, ...NOTAS_DE_COMPRA, "consultarAtividades"].sort(),
        // +2 de leitura da escrita do dia a dia (licencas e ordens de producao), 26/11/2026.
        // +4 de leitura do Mapa do estoque (roteiro, mapa, caixinha e sugerir), 15/11/2026.
        // +5 de leitura do frete (cotar, cotar o pedido, ler, listar e imprimir), 20/11/2026.
        // +2 de leitura do Atendimento do ML (listar e ler), 24/11/2026.
        // +1 de leitura dos insumos (listarInsumos), 04/12/2026.
        // +3 de leitura da Loja Integrada (cupons, faixas e lista de espera), 05/12/2026.
        // +1 de leitura do registro de atividades (consultarAtividades), 06/12/2026.
        // +1 de leitura das Ferias da loja (lerFerias), 15/12/2026.
        // -1 linha de instrucao: as Correcoes da descricao sairam do Rise, 25/12/2026.
        // +4 de leitura das Contas a receber (resumo, lista, ler e a configuracao), 25/12/2026.
        // +4 de leitura das Contas a pagar (resumo, lista, ler e a configuracao), 25/12/2026.
        // +1 de leitura do imposto do mes (impostoDoMes), 26/12/2026.
        // +2 de leitura das notas de compra (lista e ler), 26/12/2026.
        66,
        true,
      ],
    );

    const ficha = await chamar("consultarProduto", { sku: "ZZ-MCP-1" });
    conferir(
      "consultarProduto pelo login sem custo: preco sim, custo restrito",
      [ficha?.isError ?? false, textoDe(ficha).includes('"preco":20'), textoDe(ficha).includes('"custo":"[restrito]"'), textoDe(ficha).includes('"custo":10')],
      [false, true, true, false],
    );
    const fichaDoDono = await chamar("consultarProduto", { sku: "ZZ-MCP-1" }, autenticacao(() => true, "zz-mcp-dono"));
    conferir("o mesmo produto para quem ve custo traz o custo", textoDe(fichaDoDono).includes('"custo":10'), true);

    await chamar("buscarProdutos", { termos: "zzmcp ligar 54988990008" });
    const inexistente = await chamar("consultarProduto", { sku: "ZZ-MCP-NAO-EXISTE" });
    conferir("produto que nao existe: isError com a mensagem da ferramenta", [inexistente?.isError, textoDe(inexistente).includes("ZZ-MCP-NAO-EXISTE")], [true, true]);
    const internet = await lerRespostaMcp(await responderMcp(pedidoMcp("tools/call", { name: "pesquisarNaInternet", arguments: { consulta: "arduino" } }, { id: id++ }), andrea));
    conferir("pesquisarNaInternet nao existe pelo MCP", Boolean(internet?.error || internet?.result?.isError), true);

    const registradas = await chamadas();
    conferir(
      "cada chamada registrada (quem, cliente, ferramenta, ok, tempo), com o telefone mascarado e sem a que nao existe",
      [
        registradas.map((chamada) => [chamada.ferramenta, chamada.ok, chamada.clienteNome]),
        JSON.stringify(registradas.map((chamada) => chamada.argumentos)).includes("54988990008"),
        registradas.every((chamada) => Number.isInteger(chamada.duracaoMs)),
      ],
      [[["consultarProduto", true, "Claude"], ["buscarProdutos", true, "Claude"], ["consultarProduto", false, "Claude"]], false, true],
    );
    conferir("argumentos longos sao cortados para o registro", argumentosParaRegistro({ texto: "x".repeat(5000) }).cortado, true);

    const anotada = await chamar("anotarDuvida", {
      pergunta: "Tem o ZZ-MCP-1? Fale com ana@exemplo.com",
      resposta: "Temos 7 unidades por R$ 20,00.",
      anexos: [{ nome: "lista.pdf", tipo: "application/pdf", texto: "Item 1: ZZ-MCP-1 (54988990008)" }],
    });
    const conversas = await prisma.conversaIA.findMany({ where: { usuario: login, canal: "MCP" }, include: { mensagens: { orderBy: [{ criadoEm: "asc" }, { id: "asc" }] } } });
    const [pergunta, resposta] = conversas[0]?.mensagens ?? [];
    conferir(
      "anotarDuvida grava a conversa do dia do canal MCP com a pergunta mascarada e o anexo como texto",
      [anotada?.isError ?? false, conversas.length, conversas[0]?.titulo.startsWith("Dúvidas pelo Claude · "), pergunta?.papel, pergunta?.conteudo.includes("ana@exemplo.com"), pergunta?.estruturado?.anexos?.[0]?.nome, JSON.stringify(pergunta?.estruturado).includes("54988990008")],
      [false, 1, true, "USUARIO", false, "lista.pdf", false],
    );
    conferir(
      "a resposta fica como do assistente 'mcp/Claude', custo zero (nao nulo) e com as ferramentas usadas antes",
      [resposta?.papel, resposta?.provedor, resposta?.modelo, Number(resposta?.custoBrl), resposta?.custoBrl === null, resposta?.estruturado?.ferramentas?.map((ferramenta) => ferramenta.nome)],
      ["ASSISTENTE", "mcp", "Claude", 0, false, ["consultarProduto", "buscarProdutos", "consultarProduto"]],
    );

    await chamar("consultarPreco", { skus: ["ZZ-MCP-1"] });
    await chamar("anotarDuvida", { pergunta: "E o preço?", resposta: "R$ 20,00." });
    const depois = await prisma.conversaIA.findMany({ where: { usuario: login, canal: "MCP" }, include: { mensagens: { orderBy: [{ criadoEm: "asc" }, { id: "asc" }] } } });
    conferir(
      "a segunda duvida do dia entra na mesma conversa, so com as ferramentas desde a anotacao anterior",
      [depois.length, depois[0]?.mensagens.length, depois[0]?.mensagens[3]?.estruturado?.ferramentas?.map((ferramenta) => ferramenta.nome)],
      [1, 4, ["consultarPreco"]],
    );

    const muitos = await chamar("anotarDuvida", { pergunta: "x", resposta: "y", anexos: Array.from({ length: 6 }, (_, n) => ({ nome: `a${n}.txt`, texto: "t" })) });
    const grande = await chamar("anotarDuvida", { pergunta: "x", resposta: "y", anexos: [{ nome: "a.txt", texto: "t".repeat(20001) }] });
    conferir(
      "mais de 5 anexos ou anexo acima de 20.000 caracteres: isError e nada gravado",
      [muitos?.isError, grande?.isError, await prisma.mensagemIA.count({ where: { conversaId: depois[0]?.id } })],
      [true, true, 4],
    );
  }

  // -------------------------------------------------------------------------
  // Tarefa 9 — A rota /mcp: so POST com token; GET e DELETE 405; Origin e Host conferidos; as duas eras do protocolo
  // -------------------------------------------------------------------------
  {
    console.log("\nRota /mcp");
    const appUrlAntes = process.env.APP_URL_PUBLICA;
    process.env.APP_URL_PUBLICA = "https://rise.teste";
    try {
      const rota = await import("../src/app/mcp/route.js");
      const banco = await import("../src/lib/mcp/oauthBanco.js");
      // Os logins zz-mcp-andrea (com o acesso) e zz-mcp-inativa vem do bloco do portao (Tarefa 5); o ZZ-MCP-1, da Tarefa 8.
      const cliente = await banco.registrarCliente({ nome: "ZZ-MCP Rota", redirectUris: ["https://claude.ai/api/mcp/auth_callback"] });
      const tokenDe = async (login) => {
        const codigo = await banco.emitirCodigo({ clienteId: cliente.clientId, login, redirectUri: "https://claude.ai/api/mcp/auth_callback", codeChallenge: "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM", resource: "https://rise.teste/mcp", escopos: ["consultar"] });
        return (await banco.trocarCodigo({ codigo, clientId: cliente.clientId, redirectUri: "https://claude.ai/api/mcp/auth_callback", codeVerifier: "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk" })).tokens.access_token;
      };
      const tokenAndrea = await tokenDe("zz-mcp-andrea");
      const comToken = (token, cabecalhos = {}) => ({ authorization: `Bearer ${token}`, ...cabecalhos });

      const semToken = await rota.POST(pedidoMcp("server/discover", {}, { id: 1 }));
      conferir("POST sem token: 401 com o desafio para o claude.ai iniciar o login", [semToken.status, semToken.headers.get("www-authenticate")], [401, 'Bearer resource_metadata="https://rise.teste/.well-known/oauth-protected-resource/mcp"']);

      const descoberta = await rota.POST(pedidoMcp("server/discover", {}, { id: 2, cabecalhos: comToken(tokenAndrea) }));
      conferir("POST com token, era nova: o discover responde com as instrucoes", [descoberta.status, Boolean((await lerRespostaMcp(descoberta))?.result?.instructions)], [200, true]);
      const antigo = await rota.POST(
        pedidoMcp("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "antigo", version: "1" } }, { era: "antiga", id: 3, cabecalhos: comToken(tokenAndrea, { "mcp-session-id": "qualquer" }) }),
      );
      conferir("cliente de 2025 (initialize com Mcp-Session-Id) tambem e atendido", [antigo.status, typeof (await lerRespostaMcp(antigo))?.result?.protocolVersion], [200, "string"]);

      const antes = await prisma.chamadaMcp.count({ where: { login: "zz-mcp-andrea" } });
      const chamada = await rota.POST(pedidoMcp("tools/call", { name: "consultarEstoque", arguments: { skus: ["ZZ-MCP-1"] } }, { id: 4, cabecalhos: comToken(tokenAndrea) }));
      conferir(
        "tools/call pela rota executa e registra a chamada",
        [chamada.status, (await lerRespostaMcp(chamada))?.result?.isError ?? false, (await prisma.chamadaMcp.count({ where: { login: "zz-mcp-andrea" } })) - antes],
        [200, false, 1],
      );

      const get = await rota.GET(new Request("https://rise.teste/mcp", { headers: comToken(tokenAndrea) }));
      const del = await rota.DELETE(new Request("https://rise.teste/mcp", { method: "DELETE", headers: comToken(tokenAndrea) }));
      conferir("GET e DELETE: 405 com Allow: POST (sem sessoes)", [get.status, get.headers.get("allow"), del.status], [405, "POST", 405]);

      const deOutroSite = await rota.POST(pedidoMcp("server/discover", {}, { id: 5, cabecalhos: comToken(tokenAndrea, { origin: "https://atacante.com" }) }));
      const outroNome = await rota.POST(pedidoMcp("server/discover", {}, { id: 6, cabecalhos: comToken(tokenAndrea, { host: "atacante.com" }) }));
      conferir("Origin de outro site: 403; Host de outro nome: 421", [deOutroSite.status, outroNome.status], [403, 421]);

      const tokenInativa = await tokenDe("zz-mcp-inativa");
      const inativa = await rota.POST(pedidoMcp("tools/call", { name: "consultarProduto", arguments: { sku: "ZZ-MCP-1" } }, { id: 7, cabecalhos: comToken(tokenInativa) }));
      conferir("usuario inativo: 401 e nenhuma chamada registrada", [inativa.status, await prisma.chamadaMcp.count({ where: { login: "zz-mcp-inativa" } })], [401, 0]);
    } finally {
      if (appUrlAntes === undefined) delete process.env.APP_URL_PUBLICA;
      else process.env.APP_URL_PUBLICA = appUrlAntes;
    }
  }

  // -------------------------------------------------------------------------
  // Tarefa 10 — Caddyfile: o protocolo publico, a tela Autorizar atras do login
  // -------------------------------------------------------------------------
  {
    console.log("\nCaddyfile");
    const { readFileSync } = await import("node:fs");
    const caddy = readFileSync(new URL("../deploy/caddy/Caddyfile", import.meta.url), "utf8");
    // O bloco @mcp e o handle dele, e o handle sem matcher (o do login) que vem depois.
    const matcher = /@mcp \{\s*path ([^\n}]+)\r?\n\s*\}/.exec(caddy);
    const caminhos = (matcher?.[1] ?? "").trim().split(/\s+/);
    const ramo = /handle @mcp \{([\s\S]*?)\n\t\}/.exec(caddy)?.[1] ?? "";
    conferir(
      "o ramo publico tem so os caminhos do protocolo",
      caminhos,
      ["/mcp", "/mcp/oauth/token", "/mcp/oauth/register", "/.well-known/oauth-protected-resource", "/.well-known/oauth-protected-resource/*", "/.well-known/oauth-authorization-server", "/.well-known/oauth-authorization-server/*"],
    );
    conferir("a tela Autorizar (e qualquer outro /mcp/*) NAO esta no ramo publico", caminhos.some((caminho) => caminho.includes("authorize") || caminho === "/mcp/*" || caminho === "/mcp/oauth/*"), false);
    conferir("o ramo publico so repassa ao app: sem forward_auth e sem o segredo de borda", [ramo.includes("reverse_proxy app:3000"), ramo.includes("forward_auth"), ramo.includes("X-Rise-Borda")], [true, false, false]);
    conferir(
      "o @mcp vem antes do handle com login, e os Remote-* e o X-Rise-Borda de fora continuam saindo para todos",
      [caddy.indexOf("handle @mcp") > 0 && caddy.indexOf("handle @mcp") < caddy.lastIndexOf("\thandle {"), caddy.includes("request_header -Remote-User"), caddy.includes("request_header -X-Rise-Borda")],
      [true, true, true],
    );
  }

  // -------------------------------------------------------------------------
  // Tarefa 11 — A tela Conexoes: o endereco para colar, as conexoes vivas do login e o Desconectar
  // -------------------------------------------------------------------------
  {
    console.log("\nConexões");
    const { enderecoDoMcp, conexoesParaTela, desconectar } = await import("../src/lib/mcp/conexoes.js");
    const banco = await import("../src/lib/mcp/oauthBanco.js");
    const login = "zz-mcp-conexoes";
    const retorno = "https://claude.ai/api/mcp/auth_callback";
    const agora = Date.now();
    conferir("o endereco para colar no claude.ai", [enderecoDoMcp("https://rise.4hobby.com.br"), enderecoDoMcp("https://localhost:3000/")], ["https://rise.4hobby.com.br/mcp", "https://localhost:3000/mcp"]);

    const cliente = await banco.registrarCliente({ nome: "ZZ-MCP ChatGPT", redirectUris: [retorno] });
    const conectar = async () => {
      const codigo = await banco.emitirCodigo({ clienteId: cliente.clientId, login, redirectUri: retorno, codeChallenge: "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM", resource: "https://rise.teste/mcp", escopos: ["consultar"] }, { agora });
      return (await banco.trocarCodigo({ codigo, clientId: cliente.clientId, redirectUri: retorno, codeVerifier: "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk" }, { agora })).tokens;
    };
    const token = await conectar();
    const lista = await conexoesParaTela(login, { agora: agora + 1000 });
    conferir(
      "a tela recebe cliente e datas em texto ISO (o componente do navegador nao recebe Date)",
      [lista.length, lista[0]?.cliente, typeof lista[0]?.conectadoEm, new Date(lista[0]?.valeAte).getTime() - agora, typeof lista[0]?.familia],
      [1, "ZZ-MCP ChatGPT", "string", 30 * 864e5, "string"],
    );
    conferir("sem conexao, lista vazia", await conexoesParaTela("zz-mcp-sem-conexao", { agora }), []);

    conferir("desconectar a familia de outro login e recusado com a mensagem", await codigoDoErro(desconectar(lista[0].familia, "zz-mcp-outra", { agora })), "Conexão não encontrada.");
    conferir("o token segue valendo depois da recusa", Boolean(await banco.validarTokenDeAcesso(token.access_token, { agora })), true);
    conferir("desconectar a propria: o token cai na hora e a lista esvazia", [(await desconectar(lista[0].familia, login, { agora })).revogados, await banco.validarTokenDeAcesso(token.access_token, { agora }), await conexoesParaTela(login, { agora })], [1, null, []]);
    conferir("desconectar de novo a mesma e recusado", await codigoDoErro(desconectar(lista[0].familia, login, { agora })), "Conexão não encontrada.");
  }

  // -------------------------------------------------------------------------
  // Tarefa 13 — A Revisao do dia com as duvidas anotadas pelo Claude/ChatGPT
  // -------------------------------------------------------------------------
  {
    console.log("\nRevisão do dia");
    const { anotarDuvida } = await import("../src/lib/mcp/anotacoes.js");
    const { conversasDoDia, resumoDoDia } = await import("../src/lib/riseAi/revisao.js");
    const { hojeEmSaoPaulo } = await import("../src/lib/ferramentas/cotacao.js");
    const { ehLocal, rotuloDoProvedor } = await import("../src/components/riseAi/formatos.js");
    const login = "zz-mcp-revisao";
    await anotarDuvida({ login, clienteNome: "Claude", pergunta: "O sensor HC-SR04 funciona em 3,3 V?", resposta: "Não: ele pede 5 V.", anexos: [{ nome: "lista.txt", texto: "HC-SR04 x2" }] });
    const hoje = hojeEmSaoPaulo();
    const item = (await conversasDoDia(hoje, { administrador: true })).find((conversa) => conversa.usuario === login);
    conferir(
      "a conversa do MCP aparece na Revisao com o canal, o cliente, o modelo e custo zero",
      [item?.canal, item?.cliente, item?.modelos, item?.custoBrl, item?.suspeita, item?.respostas],
      ["MCP", "Claude", ["mcp/Claude"], 0, false, 1],
    );
    const resposta = await prisma.mensagemIA.findFirst({ where: { conversa: { usuario: login }, papel: "ASSISTENTE" } });
    conferir("a resposta do MCP tem custo 0 (e nao nulo: nao conta como 'sem preco' no orcamento)", Number(resposta?.custoBrl), 0);
    conferir("o resumo do dia conta a resposta em mcp/Claude", ((await resumoDoDia(hoje)).respostasPorModelo["mcp/Claude"] ?? 0) >= 1, true);
    conferir("o selo da resposta: conta propria, verde (custo zero)", [rotuloDoProvedor("mcp"), ehLocal("mcp"), rotuloDoProvedor("anthropic"), ehLocal("anthropic")], ["conta própria", true, "Anthropic", false]);
    const conversaDoChat = (await conversasDoDia(hoje, { administrador: true })).find((conversa) => conversa.canal === "CHAT");
    conferir("conversa do chat antigo (se houver hoje) fica sem cliente", conversaDoChat ? conversaDoChat.cliente : null, null);
  }

  // -------------------------------------------------------------------------
  // buscarNoMercado (pedido do dono em 20/10/2026, depois do primeiro teste real): fornecedores e concorrentes coletados
  // -------------------------------------------------------------------------
  {
    console.log("\nMercado");
    const { responderMcp } = await import("../src/lib/mcp/servidor.js");
    const fornecedor = await prisma.fonteColeta.create({ data: { nome: "ZZ-MCP Fornecedor", dominio: "zz-mcp-fornecedor.invalid", tipo: "FORNECEDOR" } });
    const concorrente = await prisma.fonteColeta.create({ data: { nome: "ZZ-MCP Concorrente", dominio: "zz-mcp-concorrente.invalid", tipo: "CONCORRENTE" } });
    const produto = (fonte, codigo, nome, campos) =>
      prisma.produtoColetado.create({ data: { fonteId: fonte.id, chave: `codigo:${codigo}`, origem: "site", codigo, nome, buscaTexto: `${nome} ${codigo}`.toLowerCase(), vistoEm: new Date(), ...campos } });
    await produto(fornecedor, "F1", "Chave Botao ZZR13-507 - VERMELHA", { precoNormal: 1.29, estoqueStatus: "IN_STOCK", quantidade: 235 });
    await produto(fornecedor, "F2", "Chave Botao ZZR13-507 16mm - Vermelho", { precoNormal: 1.29, precoComImpostos: 1.42, estoqueStatus: "IN_STOCK", quantidade: 500, impostos: [{ nome: "IPI", percentual: 10 }] });
    await produto(fornecedor, "F3", "Chave Botao ZZR13-507 - AZUL", { precoNormal: 1.1 });
    await produto(concorrente, "C1", "Botao Pulsador ZZR13-507 Vermelho", { precoNormal: 3.6, estoqueStatus: "AVAILABLE", url: "https://zz-mcp-concorrente.invalid/c1" });
    await produto(concorrente, "C2", "Botao Pulsador ZZR13-507 Vermelho", { precoNormal: 2.2, precoPromocional: 2.13, estoqueStatus: "AVAILABLE", url: "https://zz-mcp-concorrente.invalid/c2" });
    await produto(concorrente, "C3", "Botao Pulsador ZZR13-507 Vermelho sem preco", { estoqueStatus: "OUT_OF_STOCK", quantidade: 0 });

    let id = 500;
    const quem = (login, pode) => ({ login, clienteId: null, clienteNome: "Claude", escopos: ["consultar"], familia: "zz-mcp-familia", expiraEm: new Date(Date.now() + 3600e3), administrador: false, pode });
    const chamar = async (argumentos, autenticacao) => {
      const resposta = (await lerRespostaMcp(await responderMcp(pedidoMcp("tools/call", { name: "buscarNoMercado", arguments: argumentos }, { id: id++ }), autenticacao)))?.result;
      return { erro: resposta?.isError ? resposta.content?.[0]?.text : null, dados: resposta?.isError ? null : JSON.parse(resposta?.content?.[0]?.text ?? "null") };
    };
    const dono = quem("zz-mcp-mercado", () => true);

    const tudo = (await chamar({ termos: "zzr13-507 vermelh" }, dono)).dados;
    conferir(
      "fornecedores do menor ao maior preco que se paga (com impostos quando a lista traz), a cor filtrada pelo trecho",
      tudo.fornecedores.map((linha) => [linha.fonte, linha.codigo, linha.precoQueSePaga, linha.preco, linha.precoComImpostos, linha.estoque.quantidade]),
      [["ZZ-MCP Fornecedor", "F1", 1.29, 1.29, null, 235], ["ZZ-MCP Fornecedor", "F2", 1.42, 1.29, 1.42, 500]],
    );
    conferir(
      "concorrentes pelo preco NORMAL (o promocional so como informacao), o sem preco no fim, com o link",
      tudo.concorrentes.map((linha) => [linha.codigo, linha.preco, linha.precoPromocional, linha.url !== null]),
      [["C2", 2.2, 2.13, true], ["C1", 3.6, null, true], ["C3", null, null, false]],
    );
    conferir("o resumo traz o menor de cada lado", [tudo.menorFornecedor?.codigo, tudo.menorFornecedor?.precoQueSePaga, tudo.menorConcorrente?.codigo, tudo.menorConcorrente?.preco], ["F1", 1.29, "C2", 2.2]);

    const soFornecedor = (await chamar({ termos: "zzr13-507", tipo: "fornecedor" }, dono)).dados;
    conferir("tipo fornecedor: so a lista dos fornecedores, a azul incluida", [soFornecedor.fornecedores.map((linha) => linha.codigo), "concorrentes" in soFornecedor], [["F3", "F1", "F2"], false]);
    const comEstoque = (await chamar({ termos: "zzr13-507 vermelh", tipo: "concorrente", apenasComEstoque: true }, dono)).dados;
    conferir("apenasComEstoque tira o esgotado", comEstoque.concorrentes.map((linha) => linha.codigo), ["C2", "C1"]);

    const semCusto = (await chamar({ termos: "zzr13-507 vermelh" }, quem("zz-mcp-mercado", (recurso) => recurso !== "dado.custo"))).dados;
    conferir("sem dado.custo: fornecedores restritos, concorrentes continuam", [semCusto.fornecedores, semCusto.menorFornecedor, semCusto.concorrentes.length], ["[restrito]", "[restrito]", 3]);
    const semConcorrentes = (await chamar({ termos: "zzr13-507 vermelh" }, quem("zz-mcp-mercado", (recurso) => recurso !== "dado.concorrentes"))).dados;
    conferir("sem dado.concorrentes: concorrentes restritos, fornecedores continuam", [semConcorrentes.concorrentes, semConcorrentes.fornecedores.length], ["[restrito]", 2]);
    const semNada = await chamar({ termos: "zzr13-507" }, quem("zz-mcp-mercado", (recurso) => recurso !== "dado.custo" && recurso !== "dado.concorrentes"));
    conferir("sem os dois: recusa com a frase, sem ler o banco", semNada.erro, "Este login não pode ver fornecedores nem concorrentes.");
    conferir("busca sem nada: listas vazias", (await chamar({ termos: "zz-mcp-nada-assim" }, dono)).dados.fornecedores, []);
    conferir("termos vazios sao recusados pelo esquema", Boolean((await chamar({ termos: "" }, dono)).erro), true);
    conferir("cada chamada registrada", await prisma.chamadaMcp.count({ where: { login: "zz-mcp-mercado", ferramenta: "buscarNoMercado" } }) >= 6, true);
  }

  // -------------------------------------------------------------------------
  // Os dados principais do Rise pelo MCP (pedido do dono em 20/10/2026): filtros do catalogo, anuncios, historico de preco
  // e todos os cadastros. So leitura, cada dado sensivel com o seu acesso.
  // -------------------------------------------------------------------------
  {
    console.log("\nDados do Rise");
    const { responderMcp } = await import("../src/lib/mcp/servidor.js");
    let id = 900;
    const quem = (pode) => ({ login: "zz-mcp-dados", clienteId: null, clienteNome: "Claude", escopos: ["consultar"], familia: "zz-mcp-familia", expiraEm: new Date(Date.now() + 3600e3), administrador: false, pode });
    const tudo = quem(() => true);
    const sem = (...recursos) => quem((recurso) => !recursos.includes(recurso));
    const chamar = async (nome, argumentos, autenticacao = tudo) => {
      const resposta = (await lerRespostaMcp(await responderMcp(pedidoMcp("tools/call", { name: nome, arguments: argumentos }, { id: id++ }), autenticacao)))?.result;
      return resposta?.isError ? { erro: resposta.content?.[0]?.text } : JSON.parse(resposta?.content?.[0]?.text ?? "null");
    };

    // --- o catalogo de teste ---
    const p1 = await prisma.produto.create({ data: { sku: "ZZ-MCP-P1", tituloBase: "ZZMCP PRODUTO UM", marca: "ZZ-MCP MARCA", precoVenda: 10, custo: 4, estoque: 0, estoqueMinimo: 2, conferido: false } });
    const p2 = await prisma.produto.create({ data: { sku: "ZZ-MCP-P2", tituloBase: "ZZMCP PRODUTO DOIS", marca: "ZZ-MCP MARCA", precoVenda: 49, custo: 20, estoque: 5, estoqueMinimo: 10, conferido: true, blingId: "999" } });
    const p3 = await prisma.produto.create({ data: { sku: "ZZ-MCP-P3", tituloBase: "ZZMCP PRODUTO TRES", precoVenda: 30, custo: 12, estoque: 20, conferido: true, urlLojaIntegrada: "https://loja.invalid/p3" } });
    await prisma.produto.create({ data: { sku: "ZZ-MCP-P4", tituloBase: "ZZMCP PRODUTO INATIVO", precoVenda: 5, estoque: 0, ativo: false } });
    await prisma.anuncio.create({ data: { produtoId: p2.id, canal: "MERCADO_LIVRE", status: "PUBLICADO", situacaoCanal: "ATIVA", titulo: "ZZMCP ANUNCIO", idExterno: "MLB-ZZ1", urlExterna: "https://ml.invalid/zz1", publicadoEm: new Date("2026-10-01T12:00:00Z"), dados: { tipoAnuncio: "gold_pro", preco: 52.9 } } });
    await prisma.anuncio.create({ data: { produtoId: p2.id, canal: "MERCADO_LIVRE", status: "RASCUNHO", dados: { tipoAnuncio: "gold_special", preco: 47.9 } } });
    await prisma.anuncio.create({ data: { produtoId: p3.id, canal: "LOJA_INTEGRADA", status: "PUBLICADO", situacaoCanal: "ATIVA", idExterno: "LI-ZZ3", urlExterna: "https://loja.invalid/p3", sincronizadoEm: new Date("2026-10-02T12:00:00Z") } });

    // --- filtrarProdutos ---
    const filtrar = async (filtros, autenticacao) => (await chamar("filtrarProdutos", { termos: "zz-mcp-p", filtros }, autenticacao)).produtos?.map((produto) => produto.sku);
    conferir(
      "filtros: sem estoque, abaixo do minimo, sem anuncio no ML, nao conferidos, sem Bling, sem foto e os inativos",
      [await filtrar(["semEstoque"]), await filtrar(["abaixoDoMinimo"]), await filtrar(["semAnuncioML"]), await filtrar(["naoConferidos"]), await filtrar(["semBling"]), await filtrar(["semFoto"]), await filtrar(["inativos"])],
      [["ZZ-MCP-P1"], ["ZZ-MCP-P1", "ZZ-MCP-P2"], ["ZZ-MCP-P1", "ZZ-MCP-P3"], ["ZZ-MCP-P1"], ["ZZ-MCP-P1", "ZZ-MCP-P3"], ["ZZ-MCP-P1", "ZZ-MCP-P2", "ZZ-MCP-P3"], ["ZZ-MCP-P4"]],
    );
    conferir("filtros juntos valem todos (E) e o total vem junto", [await filtrar(["semEstoque", "naoConferidos"]), (await chamar("filtrarProdutos", { termos: "zz-mcp-p", filtros: ["semFoto"], limite: 1 })).total], [["ZZ-MCP-P1"], 3]);
    const linhaP2 = (await chamar("filtrarProdutos", { termos: "zz-mcp-p2" })).produtos[0];
    conferir(
      "a linha traz preco, estoque, minimo, custo, conferido e os canais",
      [linhaP2.preco, linhaP2.estoque, linhaP2.estoqueMinimo, linhaP2.custo, linhaP2.conferido, linhaP2.canais],
      [49, 5, 10, 20, true, { bling: true, mercadoLivre: 1, lojaIntegrada: false }],
    );
    const restrita = (await chamar("filtrarProdutos", { termos: "zz-mcp-p2" }, sem("dado.custo", "dado.estoqueExato"))).produtos[0];
    conferir("sem custo nem estoque exato: custo restrito e estoque em faixa", [restrita.custo, restrita.estoque], ["[restrito]", "disponível"]);
    conferir("sem estoque exato, o filtro abaixo do minimo e recusado", (await chamar("filtrarProdutos", { filtros: ["abaixoDoMinimo"] }, sem("dado.estoqueExato"))).erro, "Este login não pode filtrar pelo estoque mínimo (precisa do estoque exato).");

    // --- anunciosDoProduto ---
    const anuncios = await chamar("anunciosDoProduto", { sku: "zz-mcp-p2" });
    conferir(
      "anuncios: os do ML com tipo, preco, estado e link; o Bling vinculado; sem Loja Integrada",
      [anuncios.sku, anuncios.mercadoLivre.map((anuncio) => [anuncio.tipo, anuncio.preco, anuncio.status, anuncio.situacao, anuncio.url]), anuncios.bling.vinculado, anuncios.lojaIntegrada],
      ["ZZ-MCP-P2", [["Premium", 52.9, "PUBLICADO", "ATIVA", "https://ml.invalid/zz1"], ["Clássico", 47.9, "RASCUNHO", "DESCONHECIDA", null]], true, null],
    );
    const daLoja = await chamar("anunciosDoProduto", { sku: "ZZ-MCP-P3" });
    conferir("a Loja Integrada com o link e quando sincronizou; sem Bling", [daLoja.lojaIntegrada?.url, daLoja.lojaIntegrada?.sincronizadoEm, daLoja.bling.vinculado, daLoja.mercadoLivre], ["https://loja.invalid/p3", "2026-10-02T09:00:00-03:00", false, []]);
    conferir("produto que nao existe", (await chamar("anunciosDoProduto", { sku: "ZZ-MCP-NADA" })).erro, "Produto não encontrado: ZZ-MCP-NADA.");

    // --- historicoDePreco ---
    const fonteConcorrente = await prisma.fonteColeta.create({ data: { nome: "ZZ-MCP Loja Rival", dominio: "zz-mcp-rival.invalid", tipo: "CONCORRENTE", ultimaColetaEm: new Date() } });
    const rival = await prisma.produtoColetado.create({ data: { fonteId: fonteConcorrente.id, chave: "codigo:R1", origem: "site", codigo: "R1", nome: "Produto rival", precoNormal: 55, vistoEm: new Date() } });
    await prisma.precoHistorico.createMany({ data: [{ produtoId: rival.id, precoNormal: 60, coletadoEm: new Date("2026-09-01T12:00:00Z") }, { produtoId: rival.id, precoNormal: 55, precoPromocional: 52, coletadoEm: new Date("2026-10-01T12:00:00Z") }] });
    await prisma.produtoConcorrente.create({ data: { produtoId: p2.id, produtoColetadoId: rival.id } });
    await prisma.fotoMensalProduto.create({ data: { produtoId: p2.id, mes: new Date("2025-09-01T00:00:00Z"), sku: "ZZ-MCP-P2", titulo: "ZZMCP PRODUTO DOIS", ativo: true, precoVenda: 45, custo: 19, estoque: 8, canais: [], produtoAtualizadoEm: new Date() } });
    const historico = await chamar("historicoDePreco", { sku: "ZZ-MCP-P2" });
    conferir(
      "historico do produto: os meses (preco, custo, estoque) e a serie de cada concorrente ligado, do mais antigo ao mais novo",
      [historico.meses.map((mes) => [mes.mes, mes.precoVenda, mes.custo, mes.estoque]), historico.concorrentes.map((concorrente) => [concorrente.fonte, concorrente.precoAtual, concorrente.serie.map((ponto) => ponto.precoNormal)])],
      [[["2025-09", 45, 19, 8]], [["ZZ-MCP Loja Rival", 55, [60, 55]]]],
    );
    const historicoRestrito = await chamar("historicoDePreco", { sku: "ZZ-MCP-P2" }, sem("dado.custo", "dado.concorrentes", "dado.estoqueExato"));
    conferir("sem os acessos: custo e concorrentes restritos, estoque em faixa", [historicoRestrito.meses[0].custo, historicoRestrito.concorrentes, historicoRestrito.meses[0].estoque], ["[restrito]", "[restrito]", "disponível"]);
    const pelaFonte = await chamar("historicoDePreco", { fonte: "zz-mcp loja rival", codigo: "R1" });
    conferir("historico de um produto coletado pela fonte e o codigo", [pelaFonte.coletado?.nome, pelaFonte.coletado?.serie.length], ["Produto rival", 2]);
    conferir("historico sem sku nem fonte e codigo", Boolean((await chamar("historicoDePreco", {})).erro), true);

    // --- cadastros ---
    const fonteFornecedor = await prisma.fonteColeta.create({ data: { nome: "ZZ-MCP Distribuidora", dominio: "zz-mcp-distribuidora.invalid", tipo: "FORNECEDOR" } });
    await prisma.produtoColetado.create({ data: { fonteId: fonteFornecedor.id, chave: "codigo:D1", origem: "arquivo", codigo: "D1", nome: "Item D1" } });
    const fornecedor = await prisma.fornecedor.create({ data: { nome: "ZZ-MCP Distribuidora", cnpj: "11.222.333/0001-81", contato: "Joana", prazoEntregaDias: 5, condicoesPagamento: "28 dias", pedidoMinimo: 300, fonteId: fonteFornecedor.id, formaDePagamentoPadrao: "BOLETO", prazosDePagamento: [28, 35], categoriaDeDespesaId: "insumos" } });
    await prisma.fornecedor.create({ data: { nome: "ZZ-MCP Antiga", estrangeiro: true, ativo: false } });
    await prisma.produtoFornecedor.create({ data: { produtoId: p2.id, fornecedorId: fornecedor.id, precoCusto: 20, padrao: true } });
    const fornecedores = await chamar("listarFornecedores", { termos: "zz-mcp" });
    conferir(
      "fornecedores: os ativos, com contato, prazo, condicoes, pedido minimo, a fonte e as contagens",
      fornecedores.fornecedores.map((linha) => [linha.nome, linha.cnpj, linha.contato, linha.prazoEntregaDias, linha.condicoesPagamento, linha.pedidoMinimo, linha.fonte?.dominio, linha.fonte?.produtosColetados, linha.produtosVinculados]),
      [["ZZ-MCP Distribuidora", "11.222.333/0001-81", "Joana", 5, "28 dias", 300, "zz-mcp-distribuidora.invalid", 1, 1]],
    );
    conferir("fornecedores: forma, prazos e categoria do Contas a pagar", fornecedores.fornecedores.map((linha) => [linha.formaDePagamentoPadrao, linha.prazosDePagamento, linha.categoriaDeDespesa]), [["BOLETO", [28, 35], "Insumos e embalagens"]]);
    const { FERRAMENTAS_DE_CADASTRO } = await import("../src/lib/mcp/cadastros.js");
    const descricaoDeFornecedores = FERRAMENTAS_DE_CADASTRO.find((ferramenta) => ferramenta.nome === "listarFornecedores").descricao;
    conferir("fornecedores: a descrição conta os três", ["forma de pagamento padrão", "prazos de pagamento", "categoria de despesa"].filter((termo) => !descricaoDeFornecedores.includes(termo)), []);
    conferir("com os inativos aparece o estrangeiro", (await chamar("listarFornecedores", { termos: "zz-mcp", incluirInativos: true })).fornecedores.map((linha) => [linha.nome, linha.estrangeiro, linha.ativo]), [["ZZ-MCP Antiga", true, false], ["ZZ-MCP Distribuidora", false, true]]);
    conferir("fornecedores sem dado.custo: recusado", (await chamar("listarFornecedores", {}, sem("dado.custo"))).erro, "Este login não pode ver os fornecedores (precisa do acesso a custo e fornecedores).");

    await prisma.concorrente.create({ data: { nome: "ZZ-MCP Loja Rival", site: "https://zz-mcp-rival.invalid", fonteId: fonteConcorrente.id } });
    const concorrentes = await chamar("listarConcorrentes", { termos: "zz-mcp" });
    conferir("concorrentes com a fonte, os coletados e os produtos do Rise ligados", concorrentes.concorrentes.map((linha) => [linha.nome, linha.site, linha.fonte?.produtosColetados, linha.produtosVinculados, typeof linha.fonte?.ultimaColetaEm]), [["ZZ-MCP Loja Rival", "https://zz-mcp-rival.invalid", 1, 1, "string"]]);
    conferir("concorrentes sem dado.concorrentes: recusado", (await chamar("listarConcorrentes", {}, sem("dado.concorrentes"))).erro, "Este login não pode ver os concorrentes.");

    const transportadora = await prisma.transportadora.create({ data: { nome: "ZZ-MCP Transportes", modalidade: "RODOVIARIA", cidade: "Caxias do Sul", uf: "RS", telefone: "54988990008", prazoEntregaDias: 3, urlRastreamento: "https://rastreio.invalid" } });
    await prisma.cliente.create({
      data: {
        nome: "ZZ-MCP Cliente Silva",
        tipoPessoa: "FISICA",
        documento: "529.982.247-25",
        telefone: "54988990008",
        email: "zz-mcp@cliente.invalid",
        transportadoraId: transportadora.id,
        observacoes: "prefere entrega pela manha",
        // O portal de compras (24/11/2026): nem o acesso nem a cifra da senha podem sair pelo MCP.
        portalUrl: "https://portal.zz-mcp.invalid",
        portalUsuario: "zz-mcp-usuario-do-portal",
        portalSenhaCifrada: "zz.cifra.mcp",
        enderecos: { create: [{ tipo: "GERAL", cep: "95000-000", uf: "RS", cidade: "Caxias do Sul", bairro: "Centro", logradouro: "Rua Um", numero: "10" }] },
        contatos: { create: [] },
      },
    });
    const transportadoras = await chamar("listarTransportadoras", { termos: "zz-mcp" });
    conferir("transportadoras com modalidade, cidade, telefone formatado, prazo e quantos clientes a preferem", transportadoras.transportadoras.map((linha) => [linha.nome, linha.modalidade, linha.cidade, linha.uf, linha.telefone, linha.prazoEntregaDias, linha.clientes]), [["ZZ-MCP Transportes", "Transportadora rodoviária", "Caxias do Sul", "RS", "(54) 98899-0008", 3, 1]]);

    await prisma.marca.create({ data: { nome: "ZZ-MCP MARCA", observacoes: "marca de teste" } });
    conferir("marcas com quantos produtos do Rise a usam", (await chamar("listarMarcas", { termos: "zz-mcp" })).marcas.map((linha) => [linha.nome, linha.observacoes, linha.produtos]), [["ZZ-MCP MARCA", "marca de teste", 2]]);

    const clientes = await chamar("listarClientes", { termos: "zz-mcp" });
    const cliente = clientes.clientes[0];
    conferir(
      "clientes: documento, contatos, endereco, transportadora e observacoes para quem ve dados pessoais",
      [cliente.nome, cliente.tipoPessoa, cliente.documento, cliente.telefone, cliente.email, cliente.endereco?.cidade, cliente.endereco?.logradouro, cliente.transportadora, cliente.observacoes],
      ["ZZ-MCP Cliente Silva", "Pessoa Física", "529.982.247-25", "(54) 98899-0008", "zz-mcp@cliente.invalid", "Caxias do Sul", "Rua Um", "ZZ-MCP Transportes", "prefere entrega pela manha"],
    );
    const saidaDosClientes = JSON.stringify(clientes);
    conferir(
      "clientes: o portal de compras (link, usuario e a cifra da senha) nunca sai pelo MCP",
      ["portal", "zz-mcp-usuario-do-portal", "zz.cifra.mcp"].map((trecho) => saidaDosClientes.includes(trecho)),
      [false, false, false],
    );
    const semPessoal = (await chamar("listarClientes", { termos: "zz-mcp" }, sem("dado.pessoalDoCliente"))).clientes[0];
    conferir(
      "sem dado.pessoalDoCliente: o nome, o tipo, a cidade e a transportadora ficam; documento, contatos, endereco e observacoes nao",
      [semPessoal.nome, semPessoal.cidade, semPessoal.transportadora, semPessoal.documento, semPessoal.telefone, semPessoal.email, semPessoal.endereco, semPessoal.observacoes],
      ["ZZ-MCP Cliente Silva", "Caxias do Sul", "ZZ-MCP Transportes", "[restrito]", "[restrito]", "[restrito]", "[restrito]", "[restrito]"],
    );
    conferir("sem dado pessoal, a busca pelo CPF nao acha (nao confirma que o documento existe)", (await chamar("listarClientes", { termos: "529.982.247-25" }, sem("dado.pessoalDoCliente"))).clientes, []);
    conferir("com dado pessoal, acha pelo CPF", (await chamar("listarClientes", { termos: "529.982.247-25" })).clientes.map((linha) => linha.nome), ["ZZ-MCP Cliente Silva"]);
    const registrados = await prisma.chamadaMcp.findMany({ where: { login: "zz-mcp-dados", ferramenta: "listarClientes" } });
    conferir("o registro da chamada nao guarda o CPF nem o telefone em claro", JSON.stringify(registrados.map((linha) => linha.argumentos)).includes("529.982.247-25"), false);
  }

  // -------------------------------------------------------------------------
  // As horas pelo MCP no horario de Brasilia (pedido do dono em 20/10/2026: o claude.ai mostrou "21:51" para uma leitura
  // de estoque das 18:51, porque recebia a hora em UTC)
  // -------------------------------------------------------------------------
  {
    console.log("\nHorário de Brasília");
    const { horasDeBrasilia } = await import("../src/lib/mcp/horario.js");
    const { INSTRUCOES } = await import("../src/lib/mcp/servidor.js");
    conferir(
      "toda hora UTC vira Brasilia com o fuso escrito; data sem hora, texto com hora no meio, numero e nulo ficam",
      horasDeBrasilia({ a: "2026-10-20T21:51:02.113Z", b: ["2026-01-01T03:00:00Z", { c: "2026-10-20T02:30:00Z" }], d: "2026-10-20", e: "lido 2026-10-20T21:51:02Z", f: 5, g: null, h: "2025-09" }),
      { a: "2026-10-20T18:51:02-03:00", b: ["2026-01-01T00:00:00-03:00", { c: "2026-10-19T23:30:00-03:00" }], d: "2026-10-20", e: "lido 2026-10-20T21:51:02Z", f: 5, g: null, h: "2025-09" },
    );
    conferir("Date vira texto de Brasilia tambem", horasDeBrasilia({ quando: new Date("2026-10-20T21:51:02Z") }), { quando: "2026-10-20T18:51:02-03:00" });
    conferir("as instrucoes dizem que as horas ja estao em Brasilia", INSTRUCOES.includes("horário de Brasília"), true);
  }

  // -------------------------------------------------------------------------
  // "Sempre salvar o historico" (pedido do dono em 20/10/2026: o claude.ai da Andrea consultou 5 vezes e nunca anotou):
  // o lembrete em cada resposta, as consultas do dia na Revisao (anotadas ou nao) e as conexoes da equipe
  // -------------------------------------------------------------------------
  {
    console.log("\nConsultas e lembrete");
    const { responderMcp } = await import("../src/lib/mcp/servidor.js");
    const { consultasDoDia, resumoDaChamada } = await import("../src/lib/mcp/consultas.js");
    const { conexoesDaEquipe, desconectarDaEquipe } = await import("../src/lib/mcp/conexoes.js");
    const { hojeEmSaoPaulo } = await import("../src/lib/ferramentas/cotacao.js");
    const { limitesDoDia } = await import("../src/lib/riseAi/revisao.js");
    const banco = await import("../src/lib/mcp/oauthBanco.js");

    // --- o lembrete ---
    let id = 1500;
    const quem = { login: "zz-mcp-lembrete", clienteId: null, clienteNome: "Claude", escopos: ["consultar"], familia: "zz-mcp-familia", expiraEm: new Date(Date.now() + 3600e3), administrador: false, pode: () => true };
    const chamar = async (nome, argumentos) => (await lerRespostaMcp(await responderMcp(pedidoMcp("tools/call", { name: nome, arguments: argumentos }, { id: id++ }), quem)))?.result;
    const preco = await chamar("consultarPreco", { skus: ["ZZ-MCP-NAO-HA"] });
    const anotada = await chamar("anotarDuvida", { pergunta: "zz teste do lembrete", resposta: "ok" });
    conferir(
      "toda resposta de consulta traz o lembrete de anotar; a da anotacao nao",
      [preco?.content?.length, /anotarDuvida/.test(preco?.content?.[1]?.text ?? ""), anotada?.content?.length],
      [2, true, 1],
    );
    const lista = (await lerRespostaMcp(await responderMcp(pedidoMcp("tools/list", {}, { id: id++ }), quem)))?.result?.tools ?? [];
    conferir("a descricao de toda ferramenta de consulta lembra de anotar", lista.filter((ferramenta) => ferramenta.name !== "anotarDuvida" && !NOTAS_DE_COMPRA_ESCRITA.includes(ferramenta.name) && !PROPOSTA.includes(ferramenta.name) && !PROPOSTA_DE_ANUNCIO.includes(ferramenta.name) && !REFERENCIAS.includes(ferramenta.name) && !COMPRAS_ESCRITA.includes(ferramenta.name) && !ANALISE_FORNECEDOR.includes(ferramenta.name) && !ESTUDOS.includes(ferramenta.name) && !CANAIS.includes(ferramenta.name) && !ESTOQUE.includes(ferramenta.name) && !FRETE_ESCRITA.includes(ferramenta.name) && !ATENDIMENTO_ML.includes(ferramenta.name) && !DIA_A_DIA_ESCRITA.includes(ferramenta.name) && !LOJA_INTEGRADA_MARKETING.includes(ferramenta.name) && !FERIAS.includes(ferramenta.name) && !FINANCEIRO_ESCRITA.includes(ferramenta.name) && !A_PAGAR_ESCRITA.includes(ferramenta.name) && !ferramenta.description.includes("anotarDuvida")).map((ferramenta) => ferramenta.name), []);

    // --- as consultas do dia ---
    const { inicio } = limitesDoDia(hojeEmSaoPaulo());
    const as = (horas, minutos) => new Date(inicio.getTime() + (horas * 60 + minutos) * 60e3);
    const chamada = (horas, minutos, ferramenta, argumentos, ok = true, erro = null) =>
      ({ login: "zz-mcp-consultas", clienteId: null, clienteNome: "Claude", ferramenta, argumentos, ok, erro, duracaoMs: 10, quando: as(horas, minutos) });
    await prisma.chamadaMcp.createMany({
      data: [
        chamada(11, 20, "buscarConhecimento", { termos: "garantia" }),
        chamada(12, 0, "buscarProdutos", { termos: "sensor ultrassonico" }),
        chamada(12, 1, "consultarEstoque", { skus: ["100101"] }),
        chamada(12, 2, "anotarDuvida", { pergunta: "...", resposta: "..." }),
        chamada(12, 10, "consultarPreco", { skus: ["100101", "100103"] }),
        chamada(12, 11, "consultarProduto", { sku: "ZZ" }, false, "Produto não encontrado: ZZ."),
        { ...chamada(0, 0, "buscarProdutos", { termos: "de ontem" }), quando: new Date(inicio.getTime() - 3600e3) },
      ],
    });
    const dia = (await consultasDoDia(hojeEmSaoPaulo(), { administrador: true })).find((grupo) => grupo.login === "zz-mcp-consultas");
    conferir(
      "consultas do dia por pessoa: so de hoje, sem a anotacao, com o que foi pesquisado e se ficou anotada (a anotacao cobre os 30 min antes dela)",
      [dia?.cliente, dia?.total, dia?.semAnotacao, dia?.chamadas.map((linha) => [linha.hora, linha.resumo, linha.ok, linha.anotada])],
      ["Claude", 5, 3, [["11:20", "conhecimento: garantia", true, false], ["12:00", "buscou: sensor ultrassonico", true, true], ["12:01", "estoque de 100101", true, true], ["12:10", "preço de 100101, 100103", true, false], ["12:11", "ficha de ZZ", false, false]]],
    );
    conferir("a consulta que falhou traz o erro", dia?.chamadas.at(-1)?.erro, "Produto não encontrado: ZZ.");
    await prisma.chamadaMcp.create({ data: { login: "zz-mcp-consultas-prop", clienteId: null, clienteNome: "Claude", ferramenta: "lerParaProposta", argumentos: { sku: "100103" }, ok: true, duracaoMs: 10, quando: as(12, 30) } });
    const daProposta = (await consultasDoDia(hojeEmSaoPaulo(), { administrador: true })).find((grupo) => grupo.login === "zz-mcp-consultas-prop");
    conferir(
      "consultas: a chamada da proposta aparece com o resumo e nao conta como sem anotacao",
      [daProposta?.total, daProposta?.semAnotacao, daProposta?.chamadas?.[0]?.resumo, daProposta?.chamadas?.[0]?.proposta],
      [1, 0, "proposta de 100103: leitura", true],
    );
    conferir("so o administrador le as consultas", await codigoDoErro(consultasDoDia(hojeEmSaoPaulo(), { administrador: false })), "Só administradores do Rise AI podem ver a revisão.");
    conferir(
      "resumo de cada ferramenta, e argumento cortado ou estranho nao quebra",
      [
        resumoDaChamada("buscarNoMercado", { termos: "r13-507 vermelh" }),
        resumoDaChamada("filtrarProdutos", { filtros: ["semEstoque", "naoConferidos"], termos: "arduino" }),
        resumoDaChamada("historicoDePreco", { fonte: "Mamute", codigo: "11553" }),
        resumoDaChamada("listarClientes", { termos: "silva" }),
        resumoDaChamada("compararProdutos", { skus: ["1", "2"] }),
        resumoDaChamada("buscarProdutos", { cortado: true, inicio: "{\"termos\":\"x" }),
        resumoDaChamada("ferramentaNova", null),
      ],
      ["mercado: r13-507 vermelh", "filtros: semEstoque, naoConferidos · arduino", "histórico de 11553 em Mamute", "clientes: silva", "comparou 1, 2", "buscou (argumentos longos)", "ferramentaNova"],
    );

    // --- conexoes da equipe ---
    const retorno = "https://claude.ai/api/mcp/auth_callback";
    const cliente = await banco.registrarCliente({ nome: "ZZ-MCP Claude da equipe", redirectUris: [retorno] });
    const conectar = async (login) => {
      const codigo = await banco.emitirCodigo({ clienteId: cliente.clientId, login, redirectUri: retorno, codeChallenge: "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM", resource: "https://rise.teste/mcp", escopos: ["consultar"] });
      return (await banco.trocarCodigo({ codigo, clientId: cliente.clientId, redirectUri: retorno, codeVerifier: "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk" })).tokens;
    };
    await conectar("zz-mcp-eq1");
    const daEq2 = await conectar("zz-mcp-eq2");
    const equipe = (await conexoesDaEquipe()).filter((linha) => linha.login.startsWith("zz-mcp-eq"));
    conferir("conexoes da equipe: todas, com o login de cada uma e as datas em texto", equipe.map((linha) => [linha.login, linha.cliente, typeof linha.conectadoEm]).sort(), [["zz-mcp-eq1", "ZZ-MCP Claude da equipe", "string"], ["zz-mcp-eq2", "ZZ-MCP Claude da equipe", "string"]]);
    const familia = equipe.find((linha) => linha.login === "zz-mcp-eq2").familia;
    conferir("o administrador desconecta a de outra pessoa: o token dela cai", [(await desconectarDaEquipe(familia)).login, await banco.validarTokenDeAcesso(daEq2.access_token)], ["zz-mcp-eq2", null]);
    conferir("desconectar de novo, ou familia que nao existe", [await codigoDoErro(desconectarDaEquipe(familia)), await codigoDoErro(desconectarDaEquipe("nao-existe"))], ["Conexão não encontrada.", "Conexão não encontrada."]);
  }

  // -------------------------------------------------------------------------
  // Proposta de produto pelo MCP (plano 2026-10-21, Tarefa 1): as ferramentas de leitura, o acesso e sem o lembrete
  // -------------------------------------------------------------------------
  {
    console.log("\nProposta pelo MCP: leitura");
    const { responderMcp } = await import("../src/lib/mcp/servidor.js");
    const { gravarProposta } = await import("../src/lib/proposta/banco.js");
    await prisma.produto.create({ data: { sku: "ZZ-MCP-PROP", tituloBase: "ZZMCP PRODUTO DA PROPOSTA" } });
    await prisma.produto.create({ data: { sku: "ZZ-MCP-PROP-OK", tituloBase: "ZZMCP JA APROVADO", conferido: true } });
    let id = 2000;
    const quem = (pode) => ({ login: "zz-mcp-proposta", clienteId: null, clienteNome: "Claude", escopos: ["consultar"], familia: "zz-mcp-familia", expiraEm: new Date(Date.now() + 3600e3), administrador: false, pode });
    const dono = quem(() => true);
    const chamar = async (nome, argumentos, autenticacao = dono) =>
      (await lerRespostaMcp(await responderMcp(pedidoMcp("tools/call", { name: nome, arguments: argumentos }, { id: id++ }), autenticacao)))?.result ?? null;
    const textoDe = (resultado) => resultado?.content?.[0]?.text ?? "";

    const lida = await chamar("lerParaProposta", { sku: "ZZ-MCP-PROP" });
    conferir(
      "lerParaProposta: o JSON do produto, SEM o lembrete de anotar",
      [lida?.isError ?? false, lida?.content?.length, JSON.parse(textoDe(lida) || "{}")?.produto?.sku],
      [false, 1, "ZZ-MCP-PROP"],
    );
    for (const [semEste, rotulo] of [["acao.produtos.proporCadastro", "Propor cadastro"], ["dado.custo", "custo"], ["dado.concorrentes", "concorrentes"]]) {
      const recusada = await chamar("lerParaProposta", { sku: "ZZ-MCP-PROP" }, quem((recurso) => recurso !== semEste));
      conferir(`sem ${semEste}: recusa e diz o que falta`, [recusada?.isError, textoDe(recusada).includes(rotulo)], [true, true]);
    }
    const aprovado = await chamar("lerParaProposta", { sku: "ZZ-MCP-PROP-OK" });
    conferir("produto Conferido: recusa com 'já aprovado: nada a propor'", [aprovado?.isError, textoDe(aprovado).includes("já aprovado: nada a propor")], [true, true]);
    const naoHa = await chamar("lerParaProposta", { sku: "ZZ-MCP-NAO-HA" });
    conferir("produto que nao existe: recusa com o sku", [naoHa?.isError, textoDe(naoHa).includes("ZZ-MCP-NAO-HA")], [true, true]);

    const vazia = await chamar("lerProposta", { sku: "ZZ-MCP-PROP" });
    conferir("lerProposta sem proposta: proposta null", [vazia?.isError ?? false, JSON.parse(textoDe(vazia) || "{}").proposta], [false, null]);
    await gravarProposta("ZZ-MCP-PROP", { secao: "titulos", conteudo: { opcoes: ["ZZ A", "ZZ B", "ZZ C"], recomendada: 0, concorrentes: [] } });
    const comSecao = JSON.parse(textoDe(await chamar("lerProposta", { sku: "ZZ-MCP-PROP" })) || "{}");
    conferir("lerProposta: as secoes gravadas e as nao aplicadas (o titulo nunca fica pendente desde 22/10/2026)", [Object.keys(comSecao.proposta?.secoes ?? {}), comSecao.proposta?.naoAplicadas], [["titulos"], []]);
    conferir("lerParaProposta mostra a proposta aberta", JSON.parse(textoDe(await chamar("lerParaProposta", { sku: "ZZ-MCP-PROP" })) || "{}").proposta?.secoes, ["titulos"]);
    const semAcesso = await chamar("lerProposta", { sku: "ZZ-MCP-PROP" }, quem((recurso) => recurso !== "acao.produtos.proporCadastro"));
    conferir("lerProposta sem o recurso: recusa", semAcesso?.isError, true);

    const registradas = await prisma.chamadaMcp.findMany({ where: { login: "zz-mcp-proposta" } });
    conferir("as chamadas da proposta ficam na ChamadaMcp, as recusadas com ok false", [registradas.length >= 9, registradas.filter((chamada) => !chamada.ok).length], [true, 6]);
    const lista = (await lerRespostaMcp(await responderMcp(pedidoMcp("tools/list", {}, { id: id++ }), dono)))?.result?.tools ?? [];
    const daProposta = lista.filter((ferramenta) => PROPOSTA.includes(ferramenta.name));
    conferir(
      "as da proposta sem o lembrete na descricao; so as de leitura com readOnlyHint",
      [
        daProposta.map((ferramenta) => [ferramenta.name, Boolean(ferramenta.annotations?.readOnlyHint)]).sort(),
        daProposta.some((ferramenta) => ferramenta.description.includes("anotarDuvida")),
      ],
      [[["baixarCandidatas", false], ["folhaDeContato", true], ["gravarSecao", false], ["lerParaProposta", true], ["lerProposta", true], ["roteiroDaProposta", true]], false],
    );

    // Tarefa 2: baixarCandidatas pelo MCP (so ids que nao sao das ofertas: nada vai a rede).
    const baixada = await chamar("baixarCandidatas", { sku: "ZZ-MCP-PROP", ids: ["inventado:0", "https://site.qualquer/x.jpg"] });
    const corpo = JSON.parse(textoDe(baixada) || "{}");
    conferir("baixarCandidatas: id que nao e das ofertas volta em falharam, sem lembrete", [baixada?.isError ?? false, corpo.baixadas?.length, corpo.falharam?.length, baixada?.content?.length], [false, 0, 2, 1]);
    const semPermissao = await chamar("baixarCandidatas", { sku: "ZZ-MCP-PROP", ids: ["inventado:0"] }, quem((recurso) => recurso !== "acao.produtos.proporCadastro"));
    conferir("baixarCandidatas sem o recurso: recusa", semPermissao?.isError, true);
    const demais = await chamar("baixarCandidatas", { sku: "ZZ-MCP-PROP", ids: Array.from({ length: 21 }, (_, i) => `x:${i}`) });
    conferir("baixarCandidatas com 21 ids: recusa", demais?.isError, true);

    // Tarefa 3: a folha de contato volta como IMAGEM do MCP, com a legenda em texto.
    const semFotos = await chamar("folhaDeContato", { sku: "ZZ-MCP-PROP" });
    conferir("folhaDeContato sem foto nenhuma: recusa apontando baixarCandidatas", [semFotos?.isError, textoDe(semFotos).includes("baixarCandidatas")], [true, true]);
    const { mkdir, writeFile, rm } = await import("node:fs/promises");
    const { default: sharp } = await import("sharp");
    const pastaDaFolha = "dados/produtos/ZZ-MCP-PROP/proposta";
    try {
      await mkdir(pastaDaFolha, { recursive: true });
      await writeFile(`${pastaDaFolha}/${"e".repeat(32)}.jpg`, await sharp({ create: { width: 200, height: 200, channels: 3, background: "#c33" } }).jpeg().toBuffer());
      const folha = await chamar("folhaDeContato", { sku: "ZZ-MCP-PROP", tamanho: 160 });
      const legenda = JSON.parse(folha?.content?.[1]?.text ?? "{}");
      conferir(
        "folhaDeContato: a imagem JPEG em base64 primeiro e a legenda em texto, sem o lembrete",
        [folha?.isError ?? false, folha?.content?.[0]?.type, folha?.content?.[0]?.mimeType, (folha?.content?.[0]?.data ?? "").length > 100, legenda.legenda?.length, folha?.content?.length],
        [false, "image", "image/jpeg", true, 1, 2],
      );
      const semRecurso = await chamar("folhaDeContato", { sku: "ZZ-MCP-PROP" }, quem((recurso) => recurso !== "acao.produtos.proporCadastro"));
      conferir("folhaDeContato sem o recurso: recusa", semRecurso?.isError, true);
    } finally {
      await rm("dados/produtos/ZZ-MCP-PROP", { recursive: true, force: true });
    }

    // Tarefa 4: gravarSecao grava a secao pela mesma validacao do script, sem tocar no produto.
    const { INSTRUCOES: instrucoesDoServidor } = await import("../src/lib/mcp/servidor.js");
    const titulos = { opcoes: ["ZZ GRAVADA A", "ZZ GRAVADA B", "ZZ GRAVADA C"], recomendada: 2, concorrentes: [] };
    const gravada = await chamar("gravarSecao", { sku: "ZZ-MCP-PROP", secao: "titulos", conteudo: titulos });
    const corpoGravado = JSON.parse(textoDe(gravada) || "{}");
    conferir("gravarSecao: grava a secao e devolve as secoes, sem o lembrete", [gravada?.isError ?? false, corpoGravado.secoes?.includes("titulos"), gravada?.content?.length], [false, true, 1]);
    const relida = JSON.parse(textoDe(await chamar("lerProposta", { sku: "ZZ-MCP-PROP" })) || "{}");
    conferir("gravarSecao: a secao substituida aparece no lerProposta", relida.proposta?.secoes?.titulos?.opcoes?.[0], "ZZ GRAVADA A");
    const invalida = await chamar("gravarSecao", { sku: "ZZ-MCP-PROP", secao: "titulos", conteudo: { opcoes: ["SO UMA"], recomendada: 0 } });
    conferir("gravarSecao: secao invalida volta com a mensagem da validacao", [invalida?.isError, textoDe(invalida).length > 0, textoDe(invalida).includes("Não foi possível concluir")], [true, true, false]);
    // Categorias e SEO da loja (25/10/2026) pela mesma ferramenta: a Meta Description fora de 130-160 volta com o motivo.
    const seoCurto = await chamar("gravarSecao", { sku: "ZZ-MCP-PROP", secao: "seoLI", conteudo: { description: "curta" } });
    conferir("gravarSecao seoLI: description fora de 130 a 160 volta com o motivo", [seoCurto?.isError, textoDe(seoCurto).includes("130 a 160")], [true, true]);
    const seoBom = await chamar("gravarSecao", { sku: "ZZ-MCP-PROP", secao: "seoLI", conteudo: { description: "Placa de teste com o chip CH340, cabo USB incluso e compatível com Arduino, pronta para projetos de eletrônica e robótica na bancada." } });
    conferir("gravarSecao seoLI: grava e calcula o Tag Title no Rise", [seoBom?.isError ?? false, JSON.parse(textoDe(seoBom) || "{}").secoes?.includes("seoLI")], [false, true]);
    const aprovada = await chamar("gravarSecao", { sku: "ZZ-MCP-PROP-OK", secao: "relatorio", conteudo: { texto: "x" } });
    conferir("gravarSecao em produto Conferido: recusa", [aprovada?.isError, textoDe(aprovada).includes("já aprovado: nada a propor")], [true, true]);
    const semPoder = await chamar("gravarSecao", { sku: "ZZ-MCP-PROP", secao: "relatorio", conteudo: { texto: "x" } }, quem((recurso) => recurso !== "acao.produtos.proporCadastro"));
    conferir("gravarSecao sem o recurso: recusa", semPoder?.isError, true);
    const produtoDepois = await prisma.produto.findUnique({ where: { sku: "ZZ-MCP-PROP" }, select: { tituloBase: true, _count: { select: { arquivos: true } } } });
    conferir("gravarSecao nao mexe no produto (titulo e arquivos)", [produtoDepois.tituloBase, produtoDepois._count.arquivos], ["ZZMCP PRODUTO DA PROPOSTA", 0]);
    conferir("as instrucoes do servidor citam o caminho da proposta", ["roteiroDaProposta", "lerParaProposta", "baixarCandidatas", "folhaDeContato", "gravarSecao"].every((nome) => instrucoesDoServidor.includes(nome)), true);

    // Roteiro unico (Tarefa 2): o mesmo texto de regras para qualquer LLM, com a versao.
    const { VERSAO_DO_ROTEIRO } = await import("../src/lib/proposta/roteiro.js");
    const roteiro = await chamar("roteiroDaProposta", {});
    const corpoDoRoteiro = JSON.parse(textoDe(roteiro) || "{}");
    conferir(
      "roteiroDaProposta: devolve a versao e o texto com as 10 secoes (inclusive categorias e SEO da loja) e o caminho das ferramentas, sem lembrete",
      [roteiro?.isError ?? false, corpoDoRoteiro.versao, ["descricao", "titulos", "fotos", "campos", "preco", "ean", "categoriasLI", "seoLI", "documentos", "relatorio", "gravarSecao", "folhaDeContato"].every((termo) => (corpoDoRoteiro.roteiro ?? "").includes(termo)), roteiro?.content?.length],
      [false, VERSAO_DO_ROTEIRO, true, 1],
    );
    const roteiroSemAcesso = await chamar("roteiroDaProposta", {}, quem((recurso) => recurso !== "acao.produtos.proporCadastro"));
    conferir("roteiroDaProposta sem o recurso: recusa", roteiroSemAcesso?.isError, true);

    // Analise de lista de fornecedor (07/11/2026): roteiro, formato dos dados e modelo da pagina, para qualquer LLM.
    const { VERSAO_ROTEIRO_ANALISE } = await import("../src/lib/analiseFornecedor/roteiro.js");
    const analise = await chamar("roteiroDaAnaliseDeFornecedor", {});
    const corpoDaAnalise = JSON.parse(textoDe(analise) || "{}");
    conferir(
      "roteiroDaAnaliseDeFornecedor: versao, roteiro com os passos e o formato dos dados, sem lembrete",
      [analise?.isError ?? false, corpoDaAnalise.versao, ["PASSO 1", "PASSO 7", "montarPedidoDeCompra", "Copiar escolhas"].every((termo) => (corpoDaAnalise.roteiro ?? "").includes(termo)), (corpoDaAnalise.esquema ?? "").includes('"moeda"'), analise?.content?.length],
      [false, VERSAO_ROTEIRO_ANALISE, true, true, 1],
    );
    const modeloDaAnalise = JSON.parse(textoDe(await chamar("roteiroDaAnaliseDeFornecedor", { parte: "modelo" })) || "{}");
    conferir("roteiroDaAnaliseDeFornecedor parte modelo: o HTML com os marcadores", [modeloDaAnalise.marcadores?.every((marcador) => (modeloDaAnalise.modelo ?? "").includes(marcador)), (modeloDaAnalise.modelo ?? "").includes("Copiar escolhas")], [true, true]);
    const analiseSemAcesso = await chamar("roteiroDaAnaliseDeFornecedor", {}, quem((recurso) => recurso !== "tela.compras.pedidos"));
    conferir("roteiroDaAnaliseDeFornecedor sem acesso aos pedidos de compra: recusa", analiseSemAcesso?.isError, true);
    conferir("as instrucoes do servidor citam a analise de fornecedor", instrucoesDoServidor.includes("roteiroDaAnaliseDeFornecedor"), true);
    const versaoGravada = (await prisma.propostaDeProduto.findFirst({ where: { produto: { sku: "ZZ-MCP-PROP" } }, select: { versaoDoRoteiro: true } }))?.versaoDoRoteiro;
    conferir("a proposta gravada leva a versao do roteiro em vigor", versaoGravada, VERSAO_DO_ROTEIRO);
  }

  // -------------------------------------------------------------------------
  // Proposta de anuncio (plano 2026-10-23, Tarefa 1): o proximo passo e a situacaoDoProduto
  // -------------------------------------------------------------------------
  {
    console.log("\nProposta de anúncio: próximo passo");
    const { proximoPasso } = await import("../src/lib/propostaDeAnuncio/situacao.js");
    const base = {
      rise: { conferido: true, propostaPendente: false },
      bling: { verde: true },
      li: { anuncio: "sincronizado" },
      ml: { anuncios: [{ status: "PUBLICADO" }], propostaPendente: false },
    };
    conferir("pronto", proximoPasso(base).passo, "pronto");
    conferir("sem conferido e sem proposta", proximoPasso({ ...base, rise: { conferido: false, propostaPendente: false } }).passo, "proposta-do-produto");
    conferir("sem conferido com proposta", proximoPasso({ ...base, rise: { conferido: false, propostaPendente: true } }).passo, "conferir-no-rise");
    conferir("bling com !", proximoPasso({ ...base, bling: { verde: false } }).passo, "sincronizar-bling");
    // A proposta da LI acabou (25/10/2026): o passo da LI e do dono, o "Cadastrar na LI" (cria pausado, liga no Bling, estoque, ativa).
    conferir("sem li: o dono cadastra", proximoPasso({ ...base, li: { anuncio: "nenhum" } }).passo, "cadastrar-li");
    conferir("li em rascunho: o dono cadastra", proximoPasso({ ...base, li: { anuncio: "rascunho" } }).passo, "cadastrar-li");
    conferir("o passo da LI diz que se pode pular para o ML", /pular a LI/.test(proximoPasso({ ...base, li: { anuncio: "nenhum" } }).motivo), true);
    conferir("ml pendente", proximoPasso({ ...base, ml: { anuncios: [{ status: "RASCUNHO" }], propostaPendente: true } }).passo, "revisar-ml");
    conferir("sem ml publicado", proximoPasso({ ...base, ml: { anuncios: [], propostaPendente: false } }).passo, "proposta-ml");
    conferir("motivo sempre texto", typeof proximoPasso(base).motivo, "string");

    console.log("\nProposta de anúncio: situacaoDoProduto");
    const { responderMcp } = await import("../src/lib/mcp/servidor.js");
    const { resumoDaChamada } = await import("../src/lib/mcp/consultas.js");
    await prisma.produto.create({ data: { sku: "ZZ-MCP-PA1", tituloBase: "ZZMCP PROPOSTA DE ANUNCIO", conferido: true } });
    let id = 3000;
    const quem = (pode) => ({ login: "zz-mcp-pa", clienteId: null, clienteNome: "Claude", escopos: ["consultar"], familia: "zz-mcp-familia", expiraEm: new Date(Date.now() + 3600e3), administrador: false, pode });
    const chamar = async (nome, argumentos, autenticacao = quem(() => true)) =>
      (await lerRespostaMcp(await responderMcp(pedidoMcp("tools/call", { name: nome, arguments: argumentos }, { id: id++ }), autenticacao)))?.result ?? null;
    const situacao = await chamar("situacaoDoProduto", { sku: "ZZ-MCP-PA1" });
    const corpo = JSON.parse(situacao?.content?.[0]?.text || "{}");
    conferir("situacaoDoProduto: conferido sem Bling pede sincronizar o Bling, sem o lembrete", [situacao?.isError ?? false, corpo.proximoPasso, corpo.rise?.conferido, situacao?.content?.length], [false, "sincronizar-bling", true, 1]);
    const inexistente = await chamar("situacaoDoProduto", { sku: "ZZ-MCP-NAO-EXISTE" });
    conferir("situacaoDoProduto: sku que nao existe", [inexistente?.isError, /não encontrado/.test(inexistente?.content?.[0]?.text ?? "")], [true, true]);
    const semVer = await chamar("situacaoDoProduto", { sku: "ZZ-MCP-PA1" }, quem((recurso) => recurso !== "tela.produtos"));
    conferir("situacaoDoProduto sem ver Produtos: recusa", semVer?.isError, true);
    const lista = (await lerRespostaMcp(await responderMcp(pedidoMcp("tools/list", {}, { id: id++ }), quem(() => true))))?.result?.tools ?? [];
    conferir("tools/list traz situacaoDoProduto", lista.some((ferramenta) => ferramenta.name === "situacaoDoProduto"), true);
    conferir("resumo na Revisao", resumoDaChamada("situacaoDoProduto", { sku: "ZZ-MCP-PA1" }), "situação de ZZ-MCP-PA1");
    const { RECURSOS } = await import("../src/lib/acessos/recursos.js");
    conferir("a acao Propor anuncio existe no catalogo", RECURSOS.some((recurso) => recurso.id === "acao.canaisDeVenda.proporAnuncio"), true);

    // Sincronizar com o Bling e com a Loja Integrada pelo MCP (10/11/2026): as duas unicas ferramentas que escrevem fora do Rise.
    // O funcionamento (cadastrar, completar, sincronizar, falha no meio) esta no teste:bling-sync e no teste:li-sync, com os
    // falsos; aqui, o que depende do servidor: elas existem, escrevem (readOnlyHint falso) e recusam o login sem a acao.
    console.log("\nSincronizar canais pelo MCP: registro e acesso");
    for (const [nome, recurso, rotulo] of [["sincronizarComBling", "acao.produtos.sincronizarBling", "Bling"], ["sincronizarComLojaIntegrada", "acao.lojaIntegrada.sincronizar", "Loja Integrada"]]) {
      const ferramenta = lista.find((f) => f.name === nome);
      conferir(`${nome}: no tools/list, e nao e so de leitura`, [Boolean(ferramenta), ferramenta?.annotations?.readOnlyHint], [true, false]);
      const semAcao = await chamar(nome, { sku: "ZZ-MCP-PA1" }, quem((r) => r !== recurso));
      conferir(`${nome} sem a acao: recusa e cita o ${rotulo}`, [semAcao?.isError, (semAcao?.content?.[0]?.text ?? "").includes(rotulo)], [true, true]);
      conferir(`${nome}: resumo na Revisao`, resumoDaChamada(nome, { sku: "ZZ-MCP-PA1" }), `${rotulo}: sincronizou ZZ-MCP-PA1`);
    }
    const naoExiste = await chamar("sincronizarComBling", { sku: "ZZ-MCP-NAO-EXISTE" });
    conferir("sincronizarComBling: sku que nao existe recusa antes de tocar no Bling", [naoExiste?.isError, /não encontrado/.test(naoExiste?.content?.[0]?.text ?? "")], [true, true]);
    await prisma.produto.update({ where: { sku: "ZZ-MCP-PA1" }, data: { conferido: false } });
    const naoConferido = await chamar("sincronizarComBling", { sku: "ZZ-MCP-PA1" });
    conferir("sincronizarComBling: produto nao Conferido recusa antes de tocar no Bling", [naoConferido?.isError, /Conferido/.test(naoConferido?.content?.[0]?.text ?? "")], [true, true]);
    await prisma.produto.update({ where: { sku: "ZZ-MCP-PA1" }, data: { conferido: true } });

    // Criar produto pelo MCP (10/11/2026): so o basico, nasce nao Conferido, e o codigo nunca reaproveita o de outro.
    console.log("\nCriar produto pelo MCP");
    conferir("criarProduto: no tools/list, e nao e so de leitura", [lista.some((f) => f.name === "criarProduto"), lista.find((f) => f.name === "criarProduto")?.annotations?.readOnlyHint], [true, false]);
    const semEditar = await chamar("criarProduto", { nome: "ZZMCP produto novo", sku: "ZZ-MCP-CR1" }, quem((r) => r !== "tela.produtos.cadastro"));
    conferir("criarProduto sem editar o cadastro: recusa e nao cria", [semEditar?.isError, await prisma.produto.count({ where: { sku: "ZZ-MCP-CR1" } })], [true, 0]);
    const criado = JSON.parse((await chamar("criarProduto", { nome: "ZZMCP produto novo", sku: "ZZ-MCP-CR1", marca: "marca x", modelo: "m1", unidade: "MT" }))?.content?.[0]?.text || "{}");
    const gravado = await prisma.produto.findUnique({ where: { sku: "ZZ-MCP-CR1" } });
    conferir("criarProduto: grava o basico, marca e modelo em maiusculas, nao Conferido", [criado.ok, gravado?.tituloBase, gravado?.marca, gravado?.modelo, gravado?.unidade, gravado?.conferido, criado.proximoPasso], [true, "ZZMCP produto novo", "MARCA X", "M1", "MT", false, "proposta-do-produto"]);
    const repetido = await chamar("criarProduto", { nome: "Outro nome", sku: "zz-mcp-cr1" });
    conferir("criarProduto: codigo que ja existe (mesmo em outra caixa) recusa", [repetido?.isError, /Já existe/.test(repetido?.content?.[0]?.text ?? ""), await prisma.produto.count({ where: { sku: { startsWith: "ZZ-MCP-CR" } } })], [true, true, 1]);
    const ruim = await chamar("criarProduto", { nome: "Nome valido", sku: "ZZ MCP/../x" });
    conferir("criarProduto: codigo com caracteres que nao servem de pasta recusa", ruim?.isError, true);
    const automatico = JSON.parse((await chamar("criarProduto", { nome: "ZZMCP produto automatico" }))?.content?.[0]?.text || "{}");
    conferir("criarProduto: sem codigo usa o proximo livre da faixa 25xxxx", /^25\d{4}$/.test(automatico.sku ?? ""), true);
    if (automatico.sku) await prisma.produto.delete({ where: { sku: automatico.sku } });

    // Criar kit de composicao pelo MCP (22/11/2026): pecas que existem, fotos copiadas e marcadas, categoria e NCM da peca de
    // maior quantidade, SEO e descricao do Claude, nasce nao Conferido. So escreve ZZ-MCP-KP*, o kit 25xxxx e as pastas deles.
    console.log("\nCriar kit pelo MCP");
    const { mkdir: criarPasta, writeFile: gravarArquivo, rm: apagarPasta, access: existeArquivo } = await import("node:fs/promises");
    const { caminhoDe: caminhoDoArquivo, pastaDoProduto } = await import("../src/lib/arquivos.js");
    const peca = (sku, extra) => prisma.produto.create({ data: { sku, tituloBase: `ZZMCP ${sku}`, conferido: true, blingId: "9", estoque: 30, ...extra } });
    const kp1 = await peca("ZZ-MCP-KP1", { precoVenda: 10, pesoKg: 0.01, comprimentoCm: 5, larguraCm: 1, alturaCm: 2, ncm: "8536.69.90", categoriasLI: ["11"], localizacao: "B2" });
    const kp2 = await peca("ZZ-MCP-KP2", { precoVenda: 5, pesoKg: 0.02, comprimentoCm: 3, larguraCm: 2, alturaCm: 1, ncm: "8544.42.00", categoriasLI: ["22"], localizacao: "C3", estoque: 9 });
    await peca("ZZ-MCP-KP3", { conferido: false });
    // Nomes no formato que o Rise gera (32 hexadecimais), o unico que `caminhoDe` aceita.
    const nomeDeFoto = (letra) => `${letra.repeat(32)}.jpg`;
    for (const [produto, nomes] of [[kp1, [nomeDeFoto("a"), nomeDeFoto("b")]], [kp2, [nomeDeFoto("c")]]]) {
      for (const [ordem, nome] of nomes.entries()) {
        const caminho = caminhoDoArquivo(produto.sku, "IMAGEM", nome);
        await criarPasta(caminho.replace(/[\\/][^\\/]+$/, ""), { recursive: true });
        await gravarArquivo(caminho, "jpg");
        await prisma.produtoArquivo.create({ data: { produtoId: produto.id, tipo: "IMAGEM", papel: "FOTO", arquivo: nome, ordem, principal: ordem === 0 } });
      }
    }
    const pedidoDoKit = {
      nome: "ZZMCP KIT DE TESTE",
      pecas: [{ sku: "ZZ-MCP-KP1", quantidade: 1 }, { sku: "zz-mcp-kp2", quantidade: 3 }],
      descricao: "ZZMCP KIT DE TESTE\n\nTexto do kit de teste para o MCP.",
      seoTitulo: "Kit de teste do MCP",
      seoDescricao: "Kit de teste do MCP com as duas pecas, para conferir.",
    };
    conferir("criarKit: no tools/list, e nao e so de leitura", [lista.some((f) => f.name === "criarKit"), lista.find((f) => f.name === "criarKit")?.annotations?.readOnlyHint], [true, false]);
    const kitSemEditar = await chamar("criarKit", pedidoDoKit, quem((r) => r !== "tela.produtos.cadastro"));
    conferir("criarKit sem editar o cadastro: recusa e nao cria", [kitSemEditar?.isError, await prisma.produto.count({ where: { tituloBase: "ZZMCP KIT DE TESTE" } })], [true, 0]);
    const comPecaRuim = await chamar("criarKit", { ...pedidoDoKit, pecas: [{ sku: "ZZ-MCP-KP1", quantidade: 1 }, { sku: "ZZ-MCP-KP3", quantidade: 1 }] });
    conferir("criarKit: peca nao Conferida recusa e nao cria", [comPecaRuim?.isError, await prisma.produto.count({ where: { tituloBase: "ZZMCP KIT DE TESTE" } })], [true, 0]);
    const semPeca = await chamar("criarKit", { ...pedidoDoKit, pecas: [{ sku: "ZZ-MCP-NAO-EXISTE", quantidade: 2 }] });
    conferir("criarKit: peca que nao existe recusa com o codigo", [semPeca?.isError, /ZZ-MCP-NAO-EXISTE/.test(semPeca?.content?.[0]?.text ?? "")], [true, true]);
    const kit = JSON.parse((await chamar("criarKit", pedidoDoKit))?.content?.[0]?.text || "{}");
    const kitGravado = kit.sku ? await prisma.produto.findUnique({ where: { sku: kit.sku }, include: { componentes: { orderBy: { ordem: "asc" }, include: { componente: { select: { sku: true } } } }, arquivos: { orderBy: { ordem: "asc" } } } }) : null;
    try {
      conferir("criarKit: codigo 25xxxx, kit nao Conferido, as pecas na ordem com a quantidade", [kit.ok, /^25\d{4}$/.test(kit.sku ?? ""), kitGravado?.tipo, kitGravado?.unidade, kitGravado?.conferido, kitGravado?.componentes.map((c) => `${c.quantidade}x ${c.componente.sku}`)], [true, true, "COMPOSICAO", "KIT", false, ["1x ZZ-MCP-KP1", "3x ZZ-MCP-KP2"]]);
      conferir("criarKit: preco pela soma, NCM e categorias da peca de maior quantidade, localizacao e estoque pelas pecas", [Number(kitGravado?.precoVenda), kitGravado?.ncm, kitGravado?.categoriasLI, kitGravado?.localizacao, kitGravado?.estoque], [25, "8544.42.00", ["22"], "ZZ-MCP-KP1(B2) / ZZ-MCP-KP2(C3)", 3]);
      // O EAN interno do kit pelo codigo dele (22/11/2026: o GTIN do anuncio do ML vem do EAN do produto, e Conectores o exige).
      const { gerarEanDoSku } = await import("../src/lib/eanInterno.js");
      conferir("criarKit: nasce com o EAN interno gerado pelo codigo do kit", [kitGravado?.ean, kitGravado?.ean === gerarEanDoSku(kit.sku ?? "").ean], [gerarEanDoSku(kit.sku ?? "").ean, true]);
      conferir("criarKit: peso somado, maior comprimento e largura, alturas somadas", [Number(kitGravado?.pesoKg), Number(kitGravado?.comprimentoCm), Number(kitGravado?.larguraCm), Number(kitGravado?.alturaCm)], [0.07, 5, 2, 5]);
      conferir("criarKit: SEO do Claude e a descricao com os itens inclusos e a garantia", [kitGravado?.seoTituloLI, kitGravado?.seoDescricaoLI, /Itens inclusos: \(Cod:25\d{4}\)\n- 01 ZZMCP ZZ-MCP-KP1;\n- 03 ZZMCP ZZ-MCP-KP2;/i.test(kitGravado?.descricaoBase ?? ""), /Garantia:\n- Garantia Legal de 90 dias/.test(kitGravado?.descricaoBase ?? "")], [pedidoDoKit.seoTitulo, pedidoDoKit.seoDescricao, true, true]);
      const fotosDoKit = kitGravado?.arquivos.filter((a) => a.tipo === "IMAGEM") ?? [];
      const noDisco = await Promise.all(fotosDoKit.map((f) => existeArquivo(caminhoDoArquivo(kit.sku, "IMAGEM", f.arquivo)).then(() => true, () => false)));
      conferir("criarKit: as fotos das pecas copiadas, marcadas, a primeira principal, e no disco", [kit.fotos, fotosDoKit.length, fotosDoKit.every((f) => f.finalizada), fotosDoKit.map((f) => f.principal), noDisco], [3, 3, true, [true, false, false], [true, true, true]]);
      const repetidoKit = await chamar("criarKit", pedidoDoKit);
      conferir("criarKit: o mesmo nome de novo recusa", [repetidoKit?.isError, /Já existe/.test(repetidoKit?.content?.[0]?.text ?? "")], [true, true]);
    } finally {
      if (kit.sku) await prisma.produto.deleteMany({ where: { sku: kit.sku } });
      await prisma.produto.deleteMany({ where: { sku: { startsWith: "ZZ-MCP-KP" } } });
      for (const sku of [kit.sku, "ZZ-MCP-KP1", "ZZ-MCP-KP2"].filter(Boolean)) await apagarPasta(pastaDoProduto(sku), { recursive: true, force: true });
    }

    // O Mapa do estoque pelo chat (15/11/2026): as contas e o Mover estao no teste:estoque3d; aqui, o que e do MCP: as 13
    // ferramentas, o acesso (mapa + Localizacao), o roteiro, o fluxo das fotos (simula, grava), mover, colunas, modelos,
    // caixinha e exclusao com confirmacao. So escreve ZZ-MCP-E*, a coluna ZW e o modelo "ZZ MCP E".
    console.log("\nMapa do estoque pelo MCP");
    const limparEstoque = async () => {
      await prisma.historicoDeLocal.deleteMany({ where: { sku: { startsWith: "ZZ-MCP-E" } } });
      await prisma.produto.deleteMany({ where: { sku: { startsWith: "ZZ-MCP-E" } } });
      await prisma.colunaDeEstoque.deleteMany({ where: { letra: "ZW" } });
      await prisma.modeloDeCaixinha.deleteMany({ where: { nome: { startsWith: "ZZ MCP E" } } });
    };
    await limparEstoque();
    const embaixoAntes = (await prisma.localDeEstoque.findUnique({ where: { numero: 2 } }))?.primeiraEmbaixo ?? false;
    try {
      const texto = (resposta) => resposta?.content?.[0]?.text ?? "";
      const json = (resposta) => JSON.parse(texto(resposta) || "{}");
      conferir("estoque: as 13 ferramentas no tools/list", ESTOQUE.filter((nome) => !lista.some((f) => f.name === nome)), []);
      conferir("estoque: leitura e so leitura, escrita nao, excluir e destrutiva", [lista.find((f) => f.name === "lerMapaDoEstoque")?.annotations?.readOnlyHint, lista.find((f) => f.name === "moverProdutoNoEstoque")?.annotations?.readOnlyHint, lista.find((f) => f.name === "excluirColunaDeEstoque")?.annotations?.destructiveHint], [true, false, true]);
      const roteiro = await chamar("roteiroDoMapaDoEstoque", {});
      conferir("roteiro: fala das fotos, sem o lembrete", [/gravarOrdemPelasFotos/.test(texto(roteiro)), roteiro?.content?.length], [true, 1]);
      conferir("roteiro sem ver a Localizacao: recusa", (await chamar("roteiroDoMapaDoEstoque", {}, quem((r) => r !== "dado.localizacao")))?.isError, true);

      const criada = json(await chamar("salvarColunaDeEstoque", { coluna: "zw", estoque: 2, prateleiras: 2, larguraCm: 60, profundidadeCm: 40, alturaLivreCm: 20 }));
      conferir("coluna nova no Estoque 2", [criada.criada, criada.coluna?.letra, criada.coluna?.estoque, criada.coluna?.prateleiras], [true, "ZW", 2, 2]);
      conferir("coluna nova sem estoque: recusa e nao cria", [(await chamar("salvarColunaDeEstoque", { coluna: "ZV", prateleiras: 2 }))?.isError, await prisma.colunaDeEstoque.count({ where: { letra: "ZV" } })], [true, 0]);
      const alterada = json(await chamar("salvarColunaDeEstoque", { coluna: "ZW", pesoMaximoKg: 30 }));
      conferir("alterar so o peso mantem o resto", [alterada.criada, alterada.coluna?.larguraCm, alterada.coluna?.pesoMaximoKg, alterada.coluna?.estoque], [false, 60, 30, 2]);
      conferir("coluna sem editar o mapa: recusa", (await chamar("salvarColunaDeEstoque", { coluna: "ZW", pesoMaximoKg: 1 }, quem((r) => r !== "tela.estoque.mapa")))?.isError, true);

      const modelo = json(await chamar("salvarModeloDeCaixinha", { nome: "ZZ MCP E P", larguraCm: 10, alturaCm: 8, profundidadeCm: 20 }));
      conferir("modelo novo com o volume util padrao", [modelo.criado, modelo.modelo?.volumeUtil, modelo.modelo?.ativo], [true, 0.7, true]);
      conferir("modelo novo sem medidas: recusa", (await chamar("salvarModeloDeCaixinha", { nome: "ZZ MCP E sem" }))?.isError, true);
      const interna = json(await chamar("salvarModeloDeCaixinha", { nome: "ZZ MCP E P", larguraInternaCm: 9, alturaInternaCm: 7, profundidadeInternaCm: 18 }));
      conferir("medida interna entra e o resto fica", [interna.criado, interna.modelo?.larguraInternaCm, interna.modelo?.profundidadeInternaCm, interna.modelo?.larguraCm], [false, 9, 18, 10]);
      const soCor = json(await chamar("salvarModeloDeCaixinha", { nome: "ZZ MCP E P", cor: "#123456" }));
      conferir("alterar outra coisa mantem a interna", [soCor.modelo?.alturaInternaCm, soCor.modelo?.cor], [7, "#123456"]);
      conferir("interna pela metade: recusa", (await chamar("salvarModeloDeCaixinha", { nome: "ZZ MCP E P", larguraInternaCm: null }))?.isError, true);
      // Volta sem a interna: as contas de capacidade abaixo sao pelo volume de fora.
      const semInterna = json(await chamar("salvarModeloDeCaixinha", { nome: "ZZ MCP E P", larguraInternaCm: null, alturaInternaCm: null, profundidadeInternaCm: null }));
      conferir("null nas tres apaga a interna", [semInterna.modelo?.larguraInternaCm, semInterna.modelo?.alturaInternaCm], [null, null]);

      for (const [sku, localizacao] of [["ZZ-MCP-E1", "ZW1"], ["ZZ-MCP-E2", "ZW1"], ["ZZ-MCP-E3", "ZW2"]]) {
        await prisma.produto.create({ data: { sku, tituloBase: `ZZMCP ESTOQUE ${sku}`, localizacao, estoque: 3 } });
      }
      const caixinha = json(await chamar("definirCaixinhaDoProduto", { sku: "zz-mcp-e1", modelo: "zz mcp e p", pecasPorCaixinha: 40 }));
      conferir("caixinha do produto pelo nome do modelo", [caixinha.modelo, caixinha.pecasPorCaixinha], ["ZZ MCP E P", 40]);
      const soPecas = json(await chamar("definirCaixinhaDoProduto", { sku: "ZZ-MCP-E1", pecasPorCaixinha: 50 }));
      conferir("mudar so as pecas mantem o modelo", [soPecas.modelo, soPecas.pecasPorCaixinha], ["ZZ MCP E P", 50]);

      const coluna = json(await chamar("lerMapaDoEstoque", { coluna: "zw" }));
      conferir("ler a coluna: prateleiras na ordem com as caixinhas", [coluna.estoque?.numero, coluna.coluna?.prateleiras?.map((p) => [p.codigo, p.caixinhas.map((c) => c.sku)])], [2, [["ZW1", ["ZZ-MCP-E1", "ZZ-MCP-E2"]], ["ZW2", ["ZZ-MCP-E3"]]]]);
      conferir("ler a coluna: pecas digitadas vencem", coluna.coluna?.prateleiras?.[0]?.caixinhas?.[0]?.cabe, 50);
      conferir("ler o Estoque 2 traz a coluna", json(await chamar("lerMapaDoEstoque", { estoque: 2 })).colunas?.some((c) => c.letra === "ZW"), true);
      conferir("ler o resumo traz o modelo", json(await chamar("lerMapaDoEstoque", {})).modelosDeCaixinha?.some((m) => m.nome === "ZZ MCP E P"), true);
      conferir("coluna que nao existe: erro", (await chamar("lerMapaDoEstoque", { coluna: "QQ" }))?.isError, true);

      const simulado = json(await chamar("gravarOrdemPelasFotos", { coluna: "ZW", prateleiras: { 1: ["ZZ-MCP-E2", "ZZ-MCP-E1"], 2: ["?", "ZZ-MCP-E1"] } }));
      conferir("fotos simuladas: o que gravaria e as duvidas", [simulado.gravado, simulado.posicoes?.map((p) => [p.sku, p.posicao]), simulado.duvidas?.length, simulado.naoApareceramNasFotos?.map((p) => p.sku)], [false, [["ZZ-MCP-E2", 1], ["ZZ-MCP-E1", 2]], 2, ["ZZ-MCP-E3"]]);
      conferir("fotos simuladas nao gravam", (await prisma.produto.findUnique({ where: { sku: "ZZ-MCP-E2" } }))?.ordemNaPrateleira, null);
      conferir("fotos sem editar a Localizacao: recusa", (await chamar("gravarOrdemPelasFotos", { coluna: "ZW", prateleiras: { 1: ["ZZ-MCP-E2"] }, confirmar: true }, quem((r) => r !== "dado.localizacao")))?.isError, true);
      await chamar("gravarOrdemPelasFotos", { coluna: "ZW", prateleiras: { 1: ["ZZ-MCP-E2", "ZZ-MCP-E1"] }, confirmar: true });
      const ordem = await prisma.produto.findMany({ where: { sku: { in: ["ZZ-MCP-E1", "ZZ-MCP-E2"] } }, orderBy: { sku: "asc" }, select: { ordemNaPrateleira: true } });
      conferir("fotos confirmadas gravam a posicao", ordem.map((p) => p.ordemNaPrateleira), [2, 1]);

      const movido = json(await chamar("moverProdutoNoEstoque", { sku: "ZZ-MCP-E3", coluna: "zw", prateleira: 1, posicao: 1 }));
      conferir("mover: grava ZW1 e lembra do Bling", [movido.localizacao, /Bling/.test(movido.lembrete ?? "")], ["ZW1", true]);
      const leitura = json(await chamar("lerCaixinhaDoProduto", { sku: "ZZ-MCP-E3" }));
      conferir("caixinha do produto: lugar e historico com o login", [leitura.lugar?.prateleira, leitura.lugar?.posicao, leitura.historico?.[0]?.usuario], ["ZW1", 1, "zz-mcp-pa"]);
      conferir("mover para prateleira que a coluna nao tem: erro", (await chamar("moverProdutoNoEstoque", { sku: "ZZ-MCP-E3", coluna: "ZW", prateleira: 9 }))?.isError, true);
      conferir("mover sem editar o mapa: recusa", (await chamar("moverProdutoNoEstoque", { sku: "ZZ-MCP-E3", coluna: "ZW", prateleira: 2 }, quem((r) => r !== "tela.estoque.mapa")))?.isError, true);
      const sugestao = json(await chamar("sugerirLugarNoEstoque", { sku: "ZZ-MCP-E3", estoque: 2 }));
      conferir("sugerir: responde lugares ou o motivo", Array.isArray(sugestao.sugestoes) && (sugestao.sugestoes.length > 0 || Boolean(sugestao.motivo)), true);

      conferir("configurar o Estoque 2", json(await chamar("configurarEstoque", { estoque: 2, primeiraEmbaixo: !embaixoAntes })).primeiraEmbaixo, !embaixoAntes);
      conferir("excluir sem confirmo: recusa antes", [(await chamar("excluirColunaDeEstoque", { coluna: "ZW" }))?.isError, await prisma.colunaDeEstoque.count({ where: { letra: "ZW" } })], [true, 1]);
      conferir("excluir coluna com produtos: recusa", /produto/.test(texto(await chamar("excluirColunaDeEstoque", { coluna: "ZW", confirmo: true }))), true);
      conferir("excluir modelo em uso: recusa", (await chamar("excluirModeloDeCaixinha", { nome: "ZZ MCP E P", confirmo: true }))?.isError, true);
      await chamar("definirCaixinhaDoProduto", { sku: "ZZ-MCP-E1", modelo: null });
      conferir("excluir modelo sem uso", json(await chamar("excluirModeloDeCaixinha", { nome: "ZZ MCP E P", confirmo: true })).excluido, "ZZ MCP E P");
      await prisma.produto.deleteMany({ where: { sku: { startsWith: "ZZ-MCP-E" } } });
      conferir("excluir coluna vazia", json(await chamar("excluirColunaDeEstoque", { coluna: "ZW", confirmo: true })).excluida, "ZW");
      conferir(
        "estoque: resumos na Revisao",
        [resumoDaChamada("moverProdutoNoEstoque", { sku: "100225", coluna: "m", prateleira: 2, posicao: 3 }), resumoDaChamada("gravarOrdemPelasFotos", { coluna: "a", confirmar: true }), resumoDaChamada("lerMapaDoEstoque", { coluna: "A" })],
        ["estoque: moveu 100225 para M2 (3ª)", "estoque: fotos da coluna A (gravou)", "mapa do estoque: coluna A"],
      );
    } finally {
      await prisma.localDeEstoque.update({ where: { numero: 2 }, data: { primeiraEmbaixo: embaixoAntes } }).catch(() => {});
      await limparEstoque();
    }

    console.log("\nA proposta da LI nao existe mais (25/10/2026)");
    conferir("tools/list nao traz as ferramentas da proposta da LI", lista.some((ferramenta) => ["lerParaPropostaLI", "gravarPropostaLI"].includes(ferramenta.name)), false);
    const antigaLI = await chamar("lerParaPropostaLI", { sku: "ZZ-MCP-PA1" });
    conferir("lerParaPropostaLI: ferramenta desconhecida", antigaLI?.isError ?? true, true);
    const roteiroLI = await chamar("roteiroDaProposta", { canal: "li" });
    conferir("roteiroDaProposta canal li: recusado (so produto e ml)", roteiroLI?.isError ?? true, true);

    console.log("\nProposta do ML pelo MCP: acesso e roteiro");
    for (const [semEste, rotulo] of [["acao.canaisDeVenda.proporAnuncio", "Propor anúncio"], ["tela.canaisDeVenda.mercadoLivre", "editar Mercado Livre"], ["dado.custo", "custo"], ["dado.concorrentes", "concorrentes"]]) {
      const recusada = await chamar("lerParaPropostaML", { sku: "ZZ-MCP-PA1" }, quem((recurso) => recurso !== semEste));
      conferir(`lerParaPropostaML sem ${rotulo}: recusa e diz o que falta`, [recusada?.isError, (recusada?.content?.[0]?.text ?? "").includes(rotulo)], [true, true]);
    }
    const linkRuim = await chamar("gravarPropostaML", { sku: "ZZ-MCP-PA1", categoriaId: "MLB99779", titulo: "x", linksSemCatalogo: [{ url: "javascript:alert(1)", preco: 10 }] });
    conferir("gravarPropostaML: link que nao e http(s) e recusado antes", linkRuim?.isError, true);
    // Kit no ML (28/10/2026): o cliente com a lista de ferramentas antiga manda a quantidade como texto ("10"); ela passa da
    // validacao e a chamada para no que o Rise confere (aqui, o Bling do produto).
    const kitEmTexto = await chamar("gravarPropostaML", { sku: "ZZ-MCP-PA1", categoriaId: "MLB99779", quantidade: "10" });
    conferir("gravarPropostaML: quantidade do kit em texto passa da validação", [kitEmTexto?.isError, /Bling/.test(kitEmTexto?.content?.[0]?.text ?? "")], [true, true]);
    const kitRuim = await chamar("gravarPropostaML", { sku: "ZZ-MCP-PA1", categoriaId: "MLB99779", quantidade: "dez" });
    conferir("gravarPropostaML: quantidade que não é número é recusada antes", [kitRuim?.isError, /Bling/.test(kitRuim?.content?.[0]?.text ?? "")], [true, false]);
    // Reaproveitar pela IA (08/11/2026): a ferramenta existe, grava (nao e so leitura), confere o acesso da proposta e o MLB.
    const reaproveitar = lista.find((ferramenta) => ferramenta.name === "reaproveitarAnuncioML");
    conferir("reaproveitarAnuncioML: na lista, grava e pede sku e itemId", [Boolean(reaproveitar), reaproveitar?.annotations?.readOnlyHint, Boolean(reaproveitar?.inputSchema?.properties?.itemId)], [true, false, true]);
    const semAcao = await chamar("reaproveitarAnuncioML", { sku: "ZZ-MCP-PA1", itemId: "MLB1234567890" }, quem((recurso) => recurso !== "acao.canaisDeVenda.proporAnuncio"));
    conferir("reaproveitarAnuncioML sem Propor anúncio: recusa", [semAcao?.isError, (semAcao?.content?.[0]?.text ?? "").includes("Propor anúncio")], [true, true]);
    const mlbRuim = await chamar("reaproveitarAnuncioML", { sku: "ZZ-MCP-PA1", itemId: "123" });
    conferir("reaproveitarAnuncioML: MLB fora do formato e recusado antes", mlbRuim?.isError, true);
    conferir("resumo do reaproveitar na Revisao", resumoDaChamada("reaproveitarAnuncioML", { sku: "ZZ-MCP-PA1", itemId: "MLB1" }), "proposta ML de ZZ-MCP-PA1: reaproveitou MLB1");
    conferir("tools/list descreve a quantidade do kit", ["lerParaPropostaML", "gravarPropostaML"].map((nome) => Boolean(lista.find((ferramenta) => ferramenta.name === nome)?.inputSchema?.properties?.quantidade)), [true, true]);
    const roteiroML = JSON.parse((await chamar("roteiroDaProposta", { canal: "ml" }))?.content?.[0]?.text || "{}");
    // A versao vem da constante: o numero fixo quebrava a cada mudanca de regra do roteiro (4 -> 5 em 25/10/2026).
    const { VERSAO_ROTEIRO_ML } = await import("../src/lib/propostaDeAnuncio/roteiros.js");
    conferir("roteiroDaProposta canal ml", [roteiroML.canal, roteiroML.versao, /gravarPropostaML/.test(roteiroML.roteiro ?? ""), /linksSemCatalogo/.test(roteiroML.roteiro ?? ""), /NÃO escolha/.test(roteiroML.roteiro ?? ""), /composição/.test(roteiroML.roteiro ?? "")], ["ml", VERSAO_ROTEIRO_ML, true, true, true, true]);
    conferir("resumo do roteiro do ML na Revisao", resumoDaChamada("roteiroDaProposta", { canal: "ml" }), "proposta ML: leu o roteiro");
  }

  {
    // Marcar referencias (25/10/2026): vincula fornecedor e concorrente sem virar padrao e sem esconder o rascunho do Bling
    console.log("\nMarcar referencias pelo MCP");
    const { responderMcp } = await import("../src/lib/mcp/servidor.js");
    const { rascunhoVale, fornecedoresComRascunho } = await import("../src/lib/fornecedorRascunho.js");
    const rascunho = { nome: "ZZ-MCP Do Bling", precoCusto: 33 };
    conferir("rascunho vale sem vinculo e com vinculo que nao e padrao", [rascunhoVale([], rascunho), rascunhoVale([{ padrao: false }], rascunho), rascunhoVale([{ padrao: true }], rascunho), rascunhoVale([], null)], [true, true, false, false]);
    conferir("a aba mostra o rascunho na frente dos vinculos", fornecedoresComRascunho([{ nome: "X", padrao: false }], rascunho).map((item) => [item.nome, item.padrao]), [["ZZ-MCP Do Bling", true], ["X", false]]);

    await prisma.produto.create({ data: { sku: "ZZ-MCP-REF", tituloBase: "ZZMCP PLACA DE REFERENCIA", fornecedorRascunho: rascunho } });
    const fonteF = await prisma.fonteColeta.create({ data: { nome: "ZZ-MCP Atacado", dominio: "zz-mcp-atacado.invalid", tipo: "FORNECEDOR" } });
    const fonteC = await prisma.fonteColeta.create({ data: { nome: "ZZ-MCP Vitrine", dominio: "zz-mcp-vitrine.invalid", tipo: "CONCORRENTE" } });
    const fonteSemCadastro = await prisma.fonteColeta.create({ data: { nome: "ZZ-MCP Sem Cadastro", dominio: "zz-mcp-semcadastro.invalid", tipo: "CONCORRENTE" } });
    await prisma.produtoColetado.create({ data: { fonteId: fonteF.id, chave: "codigo:A1", origem: "arquivo", codigo: "A1", nome: "Placa A1", precoNormal: 29.9, precoComImpostos: 30.5 } });
    await prisma.produtoColetado.create({ data: { fonteId: fonteC.id, chave: "codigo:V1", origem: "site", codigo: "V1", nome: "Placa V1", precoNormal: 55, url: "https://zz-mcp-vitrine.invalid/v1" } });
    await prisma.produtoColetado.create({ data: { fonteId: fonteSemCadastro.id, chave: "codigo:S1", origem: "site", codigo: "S1", nome: "Placa S1" } });
    await prisma.fornecedor.create({ data: { nome: "ZZ-MCP Atacado", estrangeiro: true, fonteId: fonteF.id } });
    await prisma.concorrente.create({ data: { nome: "ZZ-MCP Vitrine", fonteId: fonteC.id } });

    let id = 4000;
    const quem = (pode) => ({ login: "zz-mcp-ref", clienteId: null, clienteNome: "Claude", escopos: ["consultar"], familia: "zz-mcp-familia", expiraEm: new Date(Date.now() + 3600e3), administrador: false, pode });
    const chamar = async (nome, argumentos, autenticacao = quem(() => true)) =>
      (await lerRespostaMcp(await responderMcp(pedidoMcp("tools/call", { name: nome, arguments: argumentos }, { id: id++ }), autenticacao)))?.result ?? null;
    const lerJson = (resultado) => JSON.parse(resultado?.content?.[0]?.text || "{}");

    const roteiro = lerJson(await chamar("roteiroDaProposta", { canal: "referencias" }));
    const { VERSAO_ROTEIRO_REFERENCIAS } = await import("../src/lib/referencias/roteiro.js");
    conferir("roteiro das referencias: versao, marcarReferencias, a 4hobby e o perguntar", [roteiro.canal, roteiro.versao, /marcarReferencias/.test(roteiro.roteiro ?? ""), /PRÓPRIA 4HOBBY/.test(roteiro.roteiro ?? ""), /NÃO siga antes da resposta/.test(roteiro.roteiro ?? "")], ["referencias", VERSAO_ROTEIRO_REFERENCIAS, true, true, true]);
    const semEditar = await chamar("marcarReferencias", { sku: "ZZ-MCP-REF", concorrentes: { adicionar: [{ fonte: "ZZ-MCP Vitrine", codigo: "V1" }] } }, quem((recurso) => recurso !== "tela.produtos.cadastro"));
    conferir("marcarReferencias sem editar Produtos: recusa", [semEditar?.isError, (semEditar?.content?.[0]?.text ?? "").includes("editar o cadastro")], [true, true]);

    const marcado = lerJson(await chamar("marcarReferencias", {
      sku: "ZZ-MCP-REF",
      concorrentes: { adicionar: [{ fonte: "ZZ-MCP Vitrine", codigo: "V1" }, { fonte: "zz-mcp sem cadastro", codigo: "S1" }, { fonte: "ZZ-MCP Atacado", codigo: "A1" }, { fonte: "ZZ-MCP Vitrine", codigo: "NAO-EXISTE" }] },
      fornecedores: { adicionar: [{ fonte: "ZZ-MCP Atacado", codigo: "A1" }] },
    }));
    conferir("marca o concorrente e o fornecedor; recusa sem cadastro, do lado errado e inexistente", [marcado.feitos?.map((item) => item.acao), marcado.recusados?.length, marcado.vinculados, marcado.rascunhoDoBling], [["concorrente marcado", "fornecedor marcado"], 3, { concorrentes: 1, fornecedores: 1 }, "ZZ-MCP Do Bling"]);
    const linha = await prisma.produtoFornecedor.findFirst({ where: { produto: { sku: "ZZ-MCP-REF" } } });
    const produtoRef = await prisma.produto.findUnique({ where: { sku: "ZZ-MCP-REF" }, select: { custo: true, fornecedorRascunho: true } });
    conferir("fornecedor marcado: nao padrao, custo com imposto, produto e rascunho intactos", [linha?.padrao, Number(linha?.precoCusto), linha?.codigo, produtoRef.custo, produtoRef.fornecedorRascunho?.nome], [false, 30.5, "A1", null, "ZZ-MCP Do Bling"]);
    const deNovo = lerJson(await chamar("marcarReferencias", { sku: "ZZ-MCP-REF", fornecedores: { adicionar: [{ fonte: "ZZ-MCP Atacado", codigo: "A1" }] }, concorrentes: { adicionar: [{ fonte: "ZZ-MCP Vitrine", codigo: "V1" }] } }));
    conferir("marcar de novo nao duplica", [deNovo.feitos?.map((item) => item.acao), deNovo.vinculados], [["concorrente marcado", "fornecedor já estava marcado"], { concorrentes: 1, fornecedores: 1 }]);
    const tirado = lerJson(await chamar("marcarReferencias", { sku: "ZZ-MCP-REF", fornecedores: { remover: [{ fonte: "ZZ-MCP Atacado", codigo: "A1" }] }, concorrentes: { remover: [{ fonte: "ZZ-MCP Vitrine", codigo: "V1" }] } }));
    conferir("desmarca os dois", [tirado.feitos?.map((item) => item.acao), tirado.vinculados], [["concorrente desmarcado", "fornecedor desmarcado"], { concorrentes: 0, fornecedores: 0 }]);
    await prisma.produtoFornecedor.create({ data: { produto: { connect: { sku: "ZZ-MCP-REF" } }, fornecedor: { connect: { nome: "ZZ-MCP Atacado" } }, codigo: "A1", padrao: true } });
    const padrao = lerJson(await chamar("marcarReferencias", { sku: "ZZ-MCP-REF", fornecedores: { remover: [{ fonte: "ZZ-MCP Atacado", codigo: "A1" }] } }));
    conferir("o padrao nao sai pelo MCP", [padrao.feitos?.length, padrao.recusados?.[0]?.motivo?.includes("padrão")], [0, true]);

    // O unico fornecedor e sempre o padrao (pedido do dono em 08/11/2026): sem o rascunho do Bling, a aba mostraria so ele.
    await prisma.produto.create({ data: { sku: "ZZ-MCP-REF2", tituloBase: "ZZMCP PLACA SEM RASCUNHO" } });
    const sozinho = lerJson(await chamar("marcarReferencias", { sku: "ZZ-MCP-REF2", fornecedores: { adicionar: [{ fonte: "ZZ-MCP Atacado", codigo: "A1" }] } }));
    const unica = await prisma.produtoFornecedor.findFirst({ where: { produto: { sku: "ZZ-MCP-REF2" } } });
    const produtoRef2 = await prisma.produto.findUnique({ where: { sku: "ZZ-MCP-REF2" }, select: { custo: true } });
    conferir("sem rascunho do Bling, o unico fornecedor marcado vira padrao e da o custo", [sozinho.feitos?.map((item) => item.acao), unica?.padrao, Number(produtoRef2?.custo)], [["fornecedor marcado"], true, 30.5]);

    // Item sem codigo (12/11/2026, NexMind): "N/A" nunca casa pelo codigo (ligava o 1o "N/A" da fonte, o UNO R3); vai pelo nome exato.
    await prisma.produtoColetado.create({ data: { fonteId: fonteF.id, chave: "nome:zz uno", origem: "arquivo", codigo: "N/A", nome: "ZZ UNO R3 Board", precoNormal: 10 } });
    await prisma.produtoColetado.create({ data: { fonteId: fonteF.id, chave: "nome:zz n20", origem: "arquivo", codigo: "N/A", nome: "ZZ Micro N20 Gear Motor", precoNormal: 9.35, precoComImpostos: 20.57 } });
    const soNA = await chamar("marcarReferencias", { sku: "ZZ-MCP-REF", fornecedores: { adicionar: [{ fonte: "ZZ-MCP Atacado", codigo: "N/A" }] } });
    conferir("sem codigo: 'N/A' sozinho e recusado antes", soNA?.isError, true);
    const peloNome = lerJson(await chamar("marcarReferencias", { sku: "ZZ-MCP-REF", fornecedores: { adicionar: [{ fonte: "ZZ-MCP Atacado", codigo: "N/A", nome: "zz micro n20 gear motor" }] } }));
    const linhaN20 = await prisma.produtoFornecedor.findFirst({ where: { produto: { sku: "ZZ-MCP-REF" }, descricao: "ZZ Micro N20 Gear Motor" } });
    conferir("sem codigo: marca pelo nome, o item certo, com codigo vazio", [peloNome.feitos?.[0]?.nome, linhaN20?.codigo, Number(linhaN20?.precoCusto)], ["ZZ Micro N20 Gear Motor", null, 20.57]);
    const nomeDeNovo = lerJson(await chamar("marcarReferencias", { sku: "ZZ-MCP-REF", fornecedores: { adicionar: [{ fonte: "ZZ-MCP Atacado", nome: "ZZ Micro N20 Gear Motor" }] } }));
    conferir("sem codigo: marcar de novo nao duplica", nomeDeNovo.feitos?.map((item) => item.acao), ["fornecedor já estava marcado"]);
    const nomeTirado = lerJson(await chamar("marcarReferencias", { sku: "ZZ-MCP-REF", fornecedores: { remover: [{ fonte: "ZZ-MCP Atacado", nome: "ZZ UNO R3 Board" }, { fonte: "ZZ-MCP Atacado", nome: "ZZ Micro N20 Gear Motor" }] } }));
    conferir("sem codigo: desmarca so o do nome pedido", [nomeTirado.feitos?.map((item) => item.acao), nomeTirado.recusados?.length], [["fornecedor desmarcado"], 1]);
  }

  // -------------------------------------------------------------------------
  // A escrita do dia a dia (26/11/2026): clientes, propostas e pedido de venda, pedidos, produto, licencas e producao,
  // todas em dois passos (previa sem confirmo, grava com ele). O que le ou escreve no Bling so e testado ate antes dele.
  // -------------------------------------------------------------------------
  {
    console.log("\nEscrita do dia a dia (dois passos)");
    const { responderMcp } = await import("../src/lib/mcp/servidor.js");
    let id = 6000;
    const quem = (pode) => ({ login: "zz-mcp-dia", clienteId: null, clienteNome: "Claude", escopos: ["consultar"], familia: "zz-mcp-familia", expiraEm: new Date(Date.now() + 3600e3), administrador: false, pode });
    const tudo = quem(() => true);
    const chamar = async (nome, argumentos, autenticacao = tudo) =>
      (await lerRespostaMcp(await responderMcp(pedidoMcp("tools/call", { name: nome, arguments: argumentos }, { id: id++ }), autenticacao)))?.result ?? null;
    const lerJson = (resultado) => JSON.parse(resultado?.content?.[0]?.text || "{}");
    const erroDe = (resultado) => (resultado?.isError ? resultado.content?.[0]?.text ?? "" : null);

    const lista = (await lerRespostaMcp(await responderMcp(pedidoMcp("tools/list", {}, { id: id++ }), tudo)))?.result?.tools ?? [];
    conferir("as 15 que gravam estao no tools/list e nao sao so de leitura", DIA_A_DIA_ESCRITA.filter((nome) => lista.find((f) => f.name === nome)?.annotations?.readOnlyHint !== false), []);
    conferir("as 2 de leitura estao no tools/list como so leitura", DIA_A_DIA_LEITURA.map((nome) => lista.find((f) => f.name === nome)?.annotations?.readOnlyHint), [true, true]);
    conferir("toda que grava tem o confirmo no esquema", DIA_A_DIA_ESCRITA.filter((nome) => !lista.find((f) => f.name === nome)?.inputSchema?.properties?.confirmo), []);

    // ---- Clientes
    // Ficticio: o de antes era o de um cliente de verdade, que esta no banco do PC e fazia o cadastro ser recusado.
    const CPF = "700.112.233-59";
    const semPessoal = quem((recurso) => recurso !== "dado.pessoalDoCliente");
    conferir("cadastrarCliente sem o dado pessoal e recusado", erroDe(await chamar("cadastrarCliente", { nome: "ZZ-MCP Andrelina", documento: CPF }, semPessoal))?.includes("dados pessoais"), true);
    const previaCliente = lerJson(await chamar("cadastrarCliente", { nome: "ZZ-MCP Andrelina", documento: "70011223359", telefone: "54 98899-0008" }));
    conferir(
      "cadastrarCliente sem confirmo: so a previa, nada gravado",
      [previaCliente.previa, previaCliente.vaiCadastrar?.documento, previaCliente.vaiCadastrar?.telefone, await prisma.cliente.count({ where: { nome: "ZZ-MCP Andrelina" } })],
      [true, CPF, "(54) 98899-0008", 0],
    );
    conferir("cadastrarCliente com telefone invalido e recusado", erroDe(await chamar("cadastrarCliente", { nome: "ZZ-MCP X", documento: CPF, telefone: "123" }))?.includes("Telefone inválido"), true);
    conferir("a previa do cadastrarCliente nao vira atividade", await prisma.atividade.count({ where: { login: "zz-mcp-dia", acao: "mcp.cadastrarCliente" } }), 0);
    const criado = lerJson(await chamar("cadastrarCliente", { nome: "ZZ-MCP Andrelina", documento: "70011223359", confirmo: true }));
    const atividadeDoCadastro = await prisma.atividade.findFirst({ where: { login: "zz-mcp-dia", acao: "mcp.cadastrarCliente" } });
    conferir(
      "cadastrarCliente com confirmo vira atividade do MCP com o login",
      [atividadeDoCadastro?.origem, atividadeDoCadastro?.resultado, atividadeDoCadastro?.resumo?.startsWith("Pelo Claude: ")],
      ["mcp", "ok", true],
    );
    const gravado = await prisma.cliente.findUnique({ where: { documento: CPF }, select: { nome: true, tipoPessoa: true } });
    conferir("cadastrarCliente com confirmo grava pessoa fisica", [criado.gravado, gravado?.nome, gravado?.tipoPessoa], [true, "ZZ-MCP Andrelina", "FISICA"]);
    conferir("cadastrarCliente com documento repetido e recusado", erroDe(await chamar("cadastrarCliente", { nome: "ZZ-MCP Outra", documento: CPF, confirmo: true }))?.includes("Já existe"), true);
    const previaEdicao = lerJson(await chamar("editarCliente", { cliente: CPF, email: "zz@exemplo.com" }));
    conferir("editarCliente sem confirmo mostra antes e depois", [previaEdicao.previa, previaEdicao.antes?.email, previaEdicao.depois?.email], [true, null, "zz@exemplo.com"]);
    await chamar("editarCliente", { cliente: "ZZ-MCP Andrelina", email: "zz@exemplo.com", confirmo: true });
    conferir("editarCliente com confirmo grava", (await prisma.cliente.findUnique({ where: { documento: CPF }, select: { email: true } }))?.email, "zz@exemplo.com");
    conferir("editarCliente sem nada a mudar e recusado", erroDe(await chamar("editarCliente", { cliente: CPF, email: "zz@exemplo.com" }))?.includes("Nada a mudar"), true);

    // ---- Propostas (o caso da Andrelina: servico a R$100 com 30% de desconto)
    await prisma.produto.create({ data: { sku: "ZZ-MCP-SV", tituloBase: "ZZMCP CONFIGURACAO DO LIGHTBURN", precoVenda: 100, servico: true } });
    const propostasAntes = await prisma.propostaParaCliente.count();
    const previaProposta = lerJson(await chamar("gravarPropostaParaCliente", { cliente: CPF, itens: [{ sku: "zz-mcp-sv", quantidade: 1, descontoPercentual: 30 }] }));
    conferir(
      "gravarPropostaParaCliente sem confirmo: previa com o desconto do item e nada criado",
      [previaProposta.previa, previaProposta.cliente?.nome, previaProposta.itens?.[0]?.precoUnitario, previaProposta.itens?.[0]?.total, previaProposta.totais?.total, await prisma.propostaParaCliente.count()],
      [true, "ZZ-MCP Andrelina", 100, 70, 70, propostasAntes],
    );
    conferir("a previa avisa que o produto nao esta no Bling", previaProposta.avisos?.some((aviso) => aviso.includes("não tem cadastro no Bling")), true);
    conferir("proposta nova sem itens e recusada", erroDe(await chamar("gravarPropostaParaCliente", { cliente: CPF }))?.includes("ao menos um item"), true);
    conferir("item com codigo que nao existe e recusado", erroDe(await chamar("gravarPropostaParaCliente", { cliente: CPF, itens: [{ sku: "ZZ-MCP-NAO", quantidade: 1 }] }))?.includes("não encontrado"), true);
    const proposta = lerJson(await chamar("gravarPropostaParaCliente", { cliente: CPF, itens: [{ sku: "ZZ-MCP-SV", quantidade: 1, descontoPercentual: 30 }], observacoesInternas: "zz teste", confirmo: true }));
    const gravada = proposta.numero ? await prisma.propostaParaCliente.findUnique({ where: { numero: proposta.numero }, include: { itens: true } }) : null;
    conferir(
      "gravarPropostaParaCliente com confirmo: rascunho ligado ao cliente, item com 30% e total 70",
      [proposta.gravado, proposta.total, gravada?.situacao, Boolean(gravada?.clienteId), gravada?.itens?.length, Number(gravada?.itens?.[0]?.descontoPercentual), gravada?.criadoPor],
      [true, 70, "RASCUNHO", true, 1, 30, "zz-mcp-dia"],
    );
    const mudada = lerJson(await chamar("gravarPropostaParaCliente", { numero: proposta.numero, itens: [{ sku: "ZZ-MCP-SV", quantidade: 2, descontoPercentual: 30 }], confirmo: true }));
    conferir("gravarPropostaParaCliente com numero troca os itens", [mudada.total, await prisma.itemDaPropostaParaCliente.count({ where: { propostaId: gravada?.id } })], [140, 1]);

    // O link de compra (08/12/2026): trocar o avulso pelo produto do Rise apagava o link sem aviso (propostas 2031 a 2034).
    const linkDoItem = async () => (await prisma.itemDaPropostaParaCliente.findMany({ where: { propostaId: gravada?.id }, orderBy: { ordem: "asc" } })).map((item) => item.linkDeCompra);
    await chamar("gravarPropostaParaCliente", {
      numero: proposta.numero,
      itens: [{ descricao: "ZZ avulso", descricaoCliente: "Fresa do cliente", quantidade: 1, precoUnitario: 10, linkDeCompra: "https://exemplo.com/fresa" }],
      confirmo: true,
    });
    conferir("o avulso grava o link de compra passado", await linkDoItem(), ["https://exemplo.com/fresa"]);
    const previaTroca = lerJson(await chamar("gravarPropostaParaCliente", { numero: proposta.numero, itens: [{ sku: "ZZ-MCP-SV", descricaoCliente: "Fresa do cliente", quantidade: 1 }] }));
    conferir(
      "a previa da troca mostra o link herdado e avisa",
      [previaTroca.itens?.[0]?.linkDeCompra, previaTroca.avisos?.some((aviso) => aviso.includes("mantém o link de compra"))],
      ["https://exemplo.com/fresa", true],
    );
    await chamar("gravarPropostaParaCliente", { numero: proposta.numero, itens: [{ sku: "ZZ-MCP-SV", descricaoCliente: "Fresa do cliente", quantidade: 1 }], confirmo: true });
    conferir("trocar o avulso pelo produto mantem o link de compra", await linkDoItem(), ["https://exemplo.com/fresa"]);
    conferir("lerPropostaParaCliente mostra o link de compra", lerJson(await chamar("lerPropostaParaCliente", { numero: proposta.numero })).itens?.[0]?.linkDeCompra, "https://exemplo.com/fresa");
    await chamar("gravarPropostaParaCliente", { numero: proposta.numero, itens: [{ sku: "ZZ-MCP-SV", quantidade: 2, descontoPercentual: 30, linkDeCompra: "" }], confirmo: true });
    conferir('linkDeCompra "" tira o link', await linkDoItem(), [null]);
    const { herdarLinksDeCompra } = await import("../src/lib/mcp/propostasParaClienteEscrita.js");
    const novosItens = [{ codigoInterno: "B" }, { descricaoCliente: "outra" }, { codigoInterno: "X", linkDeCompra: "https://novo" }];
    const herdados = herdarLinksDeCompra(novosItens, [
      { descricaoCliente: "x", codigoInterno: "A", linkDeCompra: "https://a" },
      { descricaoCliente: "y", codigoInterno: "B", linkDeCompra: "https://b" },
      { descricaoCliente: "z", codigoInterno: "C", linkDeCompra: "https://c" },
    ]);
    conferir(
      "herdar o link: pelo codigo, senao pela posicao livre, e o passado vale",
      [herdados, novosItens.map((item) => item.linkDeCompra)],
      [1, ["https://b", null, "https://novo"]],
    );
    const previaSituacao = lerJson(await chamar("mudarSituacaoDaProposta", { numero: proposta.numero, para: "APROVADA" }));
    conferir("mudarSituacaoDaProposta sem confirmo nao muda", [previaSituacao.previa, previaSituacao.para, (await prisma.propostaParaCliente.findUnique({ where: { numero: proposta.numero } }))?.situacao], [true, "Aprovada", "RASCUNHO"]);
    conferir("recusar sem motivo e recusado", erroDe(await chamar("mudarSituacaoDaProposta", { numero: proposta.numero, para: "RECUSADA" }))?.includes("motivo"), true);
    await chamar("mudarSituacaoDaProposta", { numero: proposta.numero, para: "APROVADA", confirmo: true });
    conferir("mudarSituacaoDaProposta com confirmo aprova", (await prisma.propostaParaCliente.findUnique({ where: { numero: proposta.numero } }))?.situacao, "APROVADA");
    conferir("aprovada nao muda mais pelo gravar", erroDe(await chamar("gravarPropostaParaCliente", { numero: proposta.numero, desconto: "5%" }))?.includes("aprovada"), true);
    const semPedido = quem((recurso) => recurso !== "acao.propostas.pedidoDeVenda");
    conferir("gerarPedidoDeVendaDaProposta sem a acao e recusado", erroDe(await chamar("gerarPedidoDeVendaDaProposta", { numero: proposta.numero }, semPedido))?.includes("Bling"), true);
    const previaPedido = lerJson(await chamar("gerarPedidoDeVendaDaProposta", { numero: proposta.numero, totalConfirmado: 140, confirmo: true }));
    conferir(
      "gerarPedidoDeVendaDaProposta com impedimento (produto fora do Bling) nao chama o Bling nem com confirmo",
      [previaPedido.previa, previaPedido.podeGerar, previaPedido.impedimentos?.some((motivo) => motivo.includes("ZZ-MCP-SV")), (await prisma.propostaParaCliente.findUnique({ where: { numero: proposta.numero } }))?.pedidoDeVendaEm],
      [true, false, true, null],
    );

    // ---- Produto no dia a dia
    const previaPreco = lerJson(await chamar("alterarPrecoDeVenda", { sku: "ZZ-MCP-SV", preco: 120 }));
    conferir("alterarPrecoDeVenda sem confirmo: antes e depois, nada gravado", [previaPreco.precoAntes, previaPreco.precoDepois, Number((await prisma.produto.findUnique({ where: { sku: "ZZ-MCP-SV" } }))?.precoVenda)], ["R$100,00", "R$120,00", 100]);
    await chamar("alterarPrecoDeVenda", { sku: "ZZ-MCP-SV", preco: 120, confirmo: true });
    conferir("alterarPrecoDeVenda com confirmo grava", Number((await prisma.produto.findUnique({ where: { sku: "ZZ-MCP-SV" } }))?.precoVenda), 120);
    await chamar("alterarLocalizacao", { sku: "ZZ-MCP-SV", localizacao: "Z9", confirmo: true });
    conferir("alterarLocalizacao com confirmo grava", (await prisma.produto.findUnique({ where: { sku: "ZZ-MCP-SV" } }))?.localizacao, "Z9");
    const semLocal = quem((recurso) => recurso !== "dado.localizacao");
    conferir("alterarLocalizacao sem o dado e recusada", Boolean(erroDe(await chamar("alterarLocalizacao", { sku: "ZZ-MCP-SV", localizacao: "Z1" }, semLocal))), true);
    const semBling = quem((recurso) => recurso !== "acao.produtos.sincronizarBling");
    conferir("ajustarEstoque sem sincronizar com o Bling e recusado", erroDe(await chamar("ajustarEstoque", { sku: "ZZ-MCP-SV", tipo: "ENTRADA", quantidade: 1 }, semBling))?.includes("Bling"), true);
    conferir("ajustarEstoque com motivo de outro tipo e recusado antes do Bling", erroDe(await chamar("ajustarEstoque", { sku: "ZZ-MCP-SV", tipo: "ENTRADA", quantidade: 1, motivo: "Uso interno" }))?.includes("Motivo inválido"), true);
    await prisma.produto.create({ data: { sku: "ZZ-MCP-KITD", tituloBase: "ZZMCP KIT", tipo: "COMPOSICAO" } });
    conferir("ajustarEstoque de kit e recusado antes do Bling", erroDe(await chamar("ajustarEstoque", { sku: "ZZ-MCP-KITD", tipo: "SAIDA", quantidade: 1 }))?.includes("kit"), true);

    // ---- Pedidos, licencas e producao (sem pedido nem licenca de teste: as recusas e as leituras)
    conferir("marcarPedidoEmSeparacao de pedido que nao existe", erroDe(await chamar("marcarPedidoEmSeparacao", { pedido: "ZZ-MCP-NAO-EXISTE" }))?.includes("não encontrado"), true);
    conferir("vincularClienteAoPedido sem a acao e recusado", Boolean(erroDe(await chamar("vincularClienteAoPedido", { pedido: "1", cliente: CPF }, quem((recurso) => recurso !== "acao.pedidos.vincularCliente")))), true);
    conferir("listarLicencasDeSoftware sem a tela e recusado", Boolean(erroDe(await chamar("listarLicencasDeSoftware", {}, quem((recurso) => recurso !== "tela.ferramentas.licencas")))), true);
    conferir("registrarLicencaDoCliente com chave que nao existe", Boolean(erroDe(await chamar("registrarLicencaDoCliente", { licenca: "ZZ-MCP-CHAVE-NAO", cliente: CPF }))), true);
    conferir("listarOrdensDeProducao responde", typeof lerJson(await chamar("listarOrdensDeProducao", { limite: 1 })).total, "number");
    conferir("criarOrdemDeProducao de produto sem pecas proprias e recusado", erroDe(await chamar("criarOrdemDeProducao", { sku: "ZZ-MCP-SV", quantidade: 1 }))?.includes("peças próprias"), true);
    conferir("concluirOrdemDeProducao de ordem que nao existe", erroDe(await chamar("concluirOrdemDeProducao", { ordem: "OP-999999", quantidadeProduzida: 1 }))?.includes("não encontrada"), true);
  }

  // -------------------------------------------------------------------------
  // Insumos (04/12/2026, pedido do dono: "veja se tem necessidade de acrescentar alguma coisa no mcp"): a lista, o ajuste
  // de estoque que grava SO no Rise e as recusas do que e de mercadoria (Bling, loja, anuncio, proposta, kit).
  // -------------------------------------------------------------------------
  {
    console.log("\nInsumos");
    const { responderMcp, INSTRUCOES } = await import("../src/lib/mcp/servidor.js");
    const { RECUSA_DO_INSUMO } = await import("../src/lib/insumos/cadastro.js");
    let id = 7000;
    const quem = (pode) => ({ login: "zz-mcp-dia", clienteId: null, clienteNome: "Claude", escopos: ["consultar"], familia: "zz-mcp-familia", expiraEm: new Date(Date.now() + 3600e3), administrador: false, pode });
    const tudo = quem(() => true);
    const sem = (...recursos) => quem((recurso) => !recursos.includes(recurso));
    const chamar = async (nome, argumentos, autenticacao = tudo) =>
      (await lerRespostaMcp(await responderMcp(pedidoMcp("tools/call", { name: nome, arguments: argumentos }, { id: id++ }), autenticacao)))?.result ?? null;
    // A recusa vem como texto, nao JSON: vira objeto vazio, e a assercao seguinte acusa o campo que faltou.
    const lerJson = (resultado) => {
      try {
        return JSON.parse(resultado?.content?.[0]?.text || "{}");
      } catch {
        return {};
      }
    };
    const erroDe = (resultado) => (resultado?.isError ? resultado.content?.[0]?.text ?? "" : null);
    const estoqueDe = async (sku) => (await prisma.produto.findUnique({ where: { sku }, select: { estoque: true } }))?.estoque;

    // O saquinho abaixo do minimo (180 de 200), o ribbon com 75% do rolo, um insumo nao conferido para a lista do minimo
    // e um produto comum abaixo do minimo, que e o controle.
    const saquinho = await prisma.produto.create({ data: { sku: "ZZ-MCP-INS", tituloBase: "ZZ-MCP Saquinho", insumo: true, insumoTipo: "SAQUINHO_ZIP", insumoLarguraCm: 6, insumoAlturaCm: 9, estoque: 180, estoqueMinimo: 200 } });
    await prisma.produto.create({ data: { sku: "ZZ-MCP-RIB", tituloBase: "ZZ-MCP Ribbon", insumo: true, insumoTipo: "RIBBON", insumoRendimento: 1000, insumoUsado: 250, estoque: 3, estoqueMinimo: 1 } });
    await prisma.produto.create({ data: { sku: "ZZ-MCP-INS2", tituloBase: "ZZ-MCP Etiqueta", insumo: true, insumoTipo: "ETIQUETA_DE_ENVIO", estoque: 5, estoqueMinimo: 50 } });
    await prisma.produto.create({ data: { sku: "ZZ-MCP-COMUM", tituloBase: "ZZ-MCP Comum", conferido: true, estoque: 1, estoqueMinimo: 5 } });

    // ---- consultarAtividades (o registro de atividades, 06/12/2026)
    const listaDasAtividades = (await lerRespostaMcp(await responderMcp(pedidoMcp("tools/list", {}, { id: id++ }), tudo)))?.result?.tools ?? [];
    conferir("consultarAtividades esta no tools/list como so leitura", listaDasAtividades.find((f) => f.name === "consultarAtividades")?.annotations?.readOnlyHint, true);
    await prisma.atividade.create({
      data: { quando: new Date("2026-12-06T13:02:11Z"), login: "zz-mcp-dia", nome: "Andrea", origem: "tela", acao: "produto.excluir", resultado: "ok", alvoTipo: "produto", alvoCodigo: "ZZ-MCP-AT1", relacionados: ["produto:ZZ-MCP-AT1"], resumo: "Excluiu o produto ZZ-MCP-AT1" },
    });
    conferir("consultarAtividades sem o acesso de Usuarios e recusado", erroDe(await chamar("consultarAtividades", { codigo: "ZZ-MCP-AT1" }, sem("tela.configuracoes.usuarios")))?.includes("Administrador"), true);
    const historia = lerJson(await chamar("consultarAtividades", { codigo: "ZZ-MCP-AT1" }));
    conferir(
      "consultarAtividades pelo codigo: quem, quando em SP, rotulo e resumo",
      [historia.total, historia.linhas?.[0]?.quem, historia.linhas?.[0]?.quando, historia.linhas?.[0]?.acao, historia.linhas?.[0]?.resumo],
      [1, "Andrea", "06/12/2026 10:02:11", "Excluir produto", "Excluiu o produto ZZ-MCP-AT1"],
    );

    // ---- listarInsumos
    const lista = (await lerRespostaMcp(await responderMcp(pedidoMcp("tools/list", {}, { id: id++ }), tudo)))?.result?.tools ?? [];
    conferir("listarInsumos esta no tools/list como so leitura", lista.find((f) => f.name === "listarInsumos")?.annotations?.readOnlyHint, true);
    conferir("as instrucoes falam dos insumos", INSTRUCOES.includes("listarInsumos"), true);
    conferir(
      "listarInsumos traz o saquinho abaixo do minimo, sem os campos vazios",
      lerJson(await chamar("listarInsumos", { termos: "ZZ-MCP-INS" })).insumos?.find((insumo) => insumo.sku === "ZZ-MCP-INS"),
      { sku: "ZZ-MCP-INS", nome: "ZZ-MCP Saquinho", tipo: "Saquinho zip", estoque: 180, minimo: 200, aCaminho: 0, abaixoDoMinimo: true },
    );
    const ribbon = lerJson(await chamar("listarInsumos", { termos: "ZZ-MCP-RIB" })).insumos?.[0];
    conferir("o ribbon traz o resto do rolo em %", [ribbon?.tipo, ribbon?.restoDoRolo, ribbon?.abaixoDoMinimo], ["Ribbon", 75, false]);
    const soAbaixo = lerJson(await chamar("listarInsumos", { termos: "ZZ-MCP", soAbaixoDoMinimo: true }));
    conferir("soAbaixoDoMinimo traz so os que estao acabando, com o total deles", [soAbaixo.insumos?.map((insumo) => insumo.sku).sort(), soAbaixo.total], [["ZZ-MCP-INS", "ZZ-MCP-INS2"], 2]);
    conferir("o limite corta a lista e o total vem inteiro", [lerJson(await chamar("listarInsumos", { termos: "ZZ-MCP", limite: 1 })).insumos?.length, lerJson(await chamar("listarInsumos", { termos: "ZZ-MCP", limite: 1 })).total], [1, 3]);
    conferir("listarInsumos sem a tela de Insumos e recusado", erroDe(await chamar("listarInsumos", {}, sem("tela.estoque.insumos")))?.includes("insumos"), true);

    // ---- ajustarEstoque: no insumo vale o acesso de Estoque > Insumos e nada vai ao Bling
    const soInsumos = sem("tela.produtos", "acao.produtos.sincronizarBling");
    const previaInsumo = lerJson(await chamar("ajustarEstoque", { sku: "ZZ-MCP-INS", tipo: "ENTRADA", quantidade: 1000 }, soInsumos));
    conferir(
      "ajuste de insumo sem confirmo: previa pelo saldo do Rise, sem a tela de Produtos nem a acao do Bling",
      [previaInsumo.previa, previaInsumo.saldoAtual, previaInsumo.saldoDepois, previaInsumo.ondeGrava, await estoqueDe("ZZ-MCP-INS")],
      [true, 180, 1180, "Insumo: grava só no Rise.", 180],
    );
    conferir("ajuste de insumo sem a tela de Insumos e recusado", erroDe(await chamar("ajustarEstoque", { sku: "ZZ-MCP-INS", tipo: "ENTRADA", quantidade: 1 }, sem("tela.estoque.insumos")))?.includes("insumo"), true);
    conferir("ajuste de insumo com confirmo e sem saldoVisto e recusado", [erroDe(await chamar("ajustarEstoque", { sku: "ZZ-MCP-INS", tipo: "ENTRADA", quantidade: 1000, confirmo: true }, soInsumos))?.includes("O saldo agora é 180"), await estoqueDe("ZZ-MCP-INS")], [true, 180]);
    conferir("saida maior que o saldo do insumo e recusada", erroDe(await chamar("ajustarEstoque", { sku: "ZZ-MCP-INS", tipo: "SAIDA", quantidade: 181 }, soInsumos))?.includes("maior que o saldo"), true);
    const gravadoInsumo = lerJson(await chamar("ajustarEstoque", { sku: "ZZ-MCP-INS", tipo: "ENTRADA", quantidade: 1000, motivo: "Compra de fornecedor", saldoVisto: 180, confirmo: true }, soInsumos));
    const movimento = await prisma.movimentoEstoque.findFirst({ where: { produtoId: saquinho.id }, orderBy: { criadoEm: "desc" } });
    conferir(
      "ajuste de insumo com confirmo grava so no Rise (o movimento ja nasce tratado, nada fica por enviar ao Bling)",
      [gravadoInsumo.gravado, gravadoInsumo.saldoAnterior, gravadoInsumo.estoqueAgora, await estoqueDe("ZZ-MCP-INS"), movimento?.quantidade, movimento?.enviadoAoBlingEm !== null, Object.hasOwn(gravadoInsumo, "bling")],
      [true, 180, 1180, 1180, 1000, true, false],
    );
    conferir(
      "ajuste de insumo com o saldo velho e recusado e nada muda",
      [erroDe(await chamar("ajustarEstoque", { sku: "ZZ-MCP-INS", tipo: "SAIDA", quantidade: 1, saldoVisto: 180, confirmo: true }, soInsumos))?.includes("O saldo agora é 1180, não 180"), await estoqueDe("ZZ-MCP-INS")],
      [true, 1180],
    );
    conferir("produto comum continua pedindo a acao do Bling", erroDe(await chamar("ajustarEstoque", { sku: "ZZ-MCP-COMUM", tipo: "ENTRADA", quantidade: 1 }, soInsumos))?.includes("Este login não pode ajustar estoque"), true);

    // ---- localizacao e preco do insumo: a localizacao pelo acesso de Insumos; preco de venda nao existe (nao se vende)
    const localDoInsumo = lerJson(await chamar("alterarLocalizacao", { sku: "ZZ-MCP-INS", localizacao: "Bancada" }, soInsumos));
    conferir("localizacao do insumo pelo acesso de Insumos, sem a tela de Produtos", [localDoInsumo.previa, localDoInsumo.localizacaoDepois], [true, "Bancada"]);
    conferir("localizacao do insumo sem a tela de Insumos e recusada", erroDe(await chamar("alterarLocalizacao", { sku: "ZZ-MCP-INS", localizacao: "Bancada" }, sem("tela.estoque.insumos")))?.includes("insumo"), true);
    conferir("preco de venda do insumo e recusado", erroDe(await chamar("alterarPrecoDeVenda", { sku: "ZZ-MCP-INS", preco: 10 }))?.includes("não tem preço de venda"), true);

    // ---- a lista do minimo marca o insumo
    const minimo = lerJson(await chamar("produtosAbaixoDoMinimo", { termos: "ZZ-MCP" })).produtos ?? [];
    const doMinimo = (sku) => minimo.find((linha) => linha.sku === sku) ?? {};
    conferir(
      "produtosAbaixoDoMinimo marca o insumo e nao marca o produto comum",
      [doMinimo("ZZ-MCP-INS2").insumo, doMinimo("ZZ-MCP-INS2").falta, Object.hasOwn(doMinimo("ZZ-MCP-COMUM"), "insumo"), doMinimo("ZZ-MCP-COMUM").sku],
      [true, 45, false, "ZZ-MCP-COMUM"],
    );

    // ---- o que e de mercadoria recusa o insumo, antes de qualquer leitura de fora
    const situacao = lerJson(await chamar("situacaoDoProduto", { sku: "ZZ-MCP-INS" }));
    conferir(
      "situacaoDoProduto do insumo: nenhum passo de anuncio nem de Bling",
      [situacao.insumo, situacao.proximoPasso, Object.hasOwn(situacao, "bling"), Object.hasOwn(situacao, "ml")],
      [true, "É insumo (material da operação): não tem anúncio nem Bling.", false, false],
    );
    // O insumo do teste NAO esta Conferido: a frase do insumo prova que a recusa vem antes da de "nao Conferido", que
    // por sua vez vem antes de qualquer leitura do Bling ou da loja.
    conferir("sincronizarComBling recusa o insumo antes de tudo", erroDe(await chamar("sincronizarComBling", { sku: "ZZ-MCP-INS" })), RECUSA_DO_INSUMO);
    conferir("sincronizarComLojaIntegrada recusa o insumo antes de tudo", erroDe(await chamar("sincronizarComLojaIntegrada", { sku: "ZZ-MCP-INS" })), RECUSA_DO_INSUMO);
    conferir("gravarPropostaML recusa o insumo", erroDe(await chamar("gravarPropostaML", { sku: "ZZ-MCP-INS", categoriaId: "MLB99779" })), RECUSA_DO_INSUMO);
    // Direto na biblioteca, com um ML que acusa qualquer uso: a leitura da proposta nao pode chegar ao Mercado Livre.
    const { lerParaPropostaML, reaproveitarParaProposta } = await import("../src/lib/propostaDeAnuncio/ml.js");
    let usosDoML = 0;
    const mlQueAcusa = new Proxy({}, { get: () => () => { usosDoML++; throw new Error("o ML nao pode ser chamado para um insumo"); } });
    const mensagemDe = async (trabalho) => trabalho().then(() => null, (erro) => erro?.message ?? String(erro));
    conferir(
      "lerParaPropostaML e reaproveitar recusam o insumo sem chamar o Mercado Livre",
      [await mensagemDe(() => lerParaPropostaML(mlQueAcusa, "ZZ-MCP-INS")), await mensagemDe(() => reaproveitarParaProposta(mlQueAcusa, "ZZ-MCP-INS", "MLB1")), usosDoML],
      [RECUSA_DO_INSUMO, RECUSA_DO_INSUMO, 0],
    );
    conferir("gravarSecao (proposta de cadastro) recusa o insumo", erroDe(await chamar("gravarSecao", { sku: "ZZ-MCP-INS", secao: "relatorio", conteudo: { texto: "zz" } }))?.includes(RECUSA_DO_INSUMO), true);
    const kitComInsumo = erroDe(await chamar("criarKit", { nome: "ZZ-MCP KIT COM INSUMO", pecas: [{ sku: "ZZ-MCP-INS", quantidade: 1 }, { sku: "ZZ-MCP-COMUM", quantidade: 1 }], descricao: "ZZ descricao do kit de teste com insumo.", seoTitulo: "ZZ kit de teste com insumo", seoDescricao: "ZZ kit de teste com insumo, que o Rise tem de recusar." }));
    conferir("criarKit recusa insumo de peca e nao cria nada", [kitComInsumo?.includes("é insumo"), await prisma.produto.count({ where: { tituloBase: "ZZ-MCP KIT COM INSUMO" } })], [true, 0]);

    // ---- as consultas: pelo codigo dizem que e insumo; pela busca e pelos filtros ele nao aparece
    const ficha = lerJson(await chamar("consultarProduto", { sku: "ZZ-MCP-INS" }));
    const fichaComum = lerJson(await chamar("consultarProduto", { sku: "ZZ-MCP-COMUM" }));
    conferir("consultarProduto diz que e insumo (e so nele)", [ficha.insumo, ficha.sku, Object.hasOwn(fichaComum, "insumo")], [true, "ZZ-MCP-INS", false]);
    const saldos = lerJson(await chamar("consultarEstoque", { skus: ["ZZ-MCP-INS", "ZZ-MCP-COMUM"] }));
    const listaDeSaldos = Array.isArray(saldos) ? saldos : (saldos.resultado ?? saldos.produtos ?? []);
    conferir("consultarEstoque diz que e insumo (e so nele)", [listaDeSaldos[0]?.insumo, listaDeSaldos[0]?.estoque, Object.hasOwn(listaDeSaldos[1] ?? {}, "insumo")], [true, 1180, false]);
    conferir("filtrarProdutos nao traz insumo", lerJson(await chamar("filtrarProdutos", { termos: "ZZ-MCP-INS" })).produtos?.length, 0);
    const achados = await chamar("buscarProdutos", { termos: "ZZ-MCP Saquinho" });
    conferir("buscarProdutos nao traz insumo", (achados?.content?.[0]?.text ?? "").includes("ZZ-MCP-INS"), false);
  }

  // -------------------------------------------------------------------------
  // Cupom, faixa e lista de espera da Loja Integrada (05/12/2026, Opcao 1 do dono). Contra uma LI FALSA em memoria, com o
  // formato MEDIDO na loja real no mesmo dia (cupom com validade 23:59:59 e 999999 = sem limite; codigo_html sem `id`, so
  // `resource_uri`; lista de espera em `results`/`total_records` com snake_case).
  // -------------------------------------------------------------------------
  {
    console.log("\nLoja Integrada: cupom, faixa e lista de espera");
    const li = await import("../src/lib/mcp/lojaIntegradaMarketing.js");
    const { responderMcp } = await import("../src/lib/mcp/servidor.js");
    const { resumoDaChamada } = await import("../src/lib/mcp/consultas.js");
    const AGORA = Date.parse("2026-12-05T15:00:00Z");

    const falsa = { cupons: [], codigos: [], escritas: [], horaDaValidade: "00:00:00", proximoId: 900 };
    falsa.codigos.push({ descricao: "lojaintegrada-google-shopping", tipo: "html", conteudo: "<meta>", pagina_publicacao: "loja/todas_exceto_checkout", local_publicacao: "cabecalho", resource_uri: "/api/v1/codigo_html/1647440" });
    const pagina = (lista, params) => {
      const inicio = params?.offset ?? 0;
      const fim = inicio + (params?.limit ?? 20);
      return { ok: true, status: 200, dados: { meta: { next: fim < lista.length ? "x" : null, total_count: lista.length }, objects: lista.slice(inicio, fim) } };
    };
    const comValidade = (corpo) => ({ ...corpo, validade: corpo.validade ? `${corpo.validade}T${falsa.horaDaValidade}` : null });
    const clienteFalso = {
      async get(caminho, params, opcoes) {
        if (caminho === "/cupom") return pagina(falsa.cupons, params);
        if (caminho.startsWith("/cupom/")) return { ok: true, status: 200, dados: falsa.cupons.find((c) => String(c.id) === caminho.split("/")[2]) };
        if (caminho === "/codigo_html") return pagina(falsa.codigos, params);
        if (caminho === "/v3/marketing/awaiting/list" && opcoes?.base === "raiz") {
          return { ok: true, status: 200, dados: { total_records: 2, results: [{ sku: "ZZ-MCP-LI1", produto_id: 77, produto_nome: "ZZMCP ESPERADO", inscricoes: 3, estoque: 0, is_variation: false }, { sku: "FORA-DO-RISE", produto_nome: "OUTRO", inscricoes: 1, estoque: 0 }] } };
        }
        return { ok: false, status: 404, dados: {} };
      },
      async post(caminho, corpo) {
        falsa.escritas.push(["POST", caminho, corpo]);
        if (caminho === "/cupom") {
          const criado = comValidade({ ...corpo, id: falsa.proximoId++, resource_uri: "/api/v1/cupom/x" });
          falsa.cupons.push(criado);
          return { ok: true, status: 201, dados: criado };
        }
        const codigo = { ...corpo, resource_uri: `/api/v1/codigo_html/${falsa.proximoId++}` };
        falsa.codigos.push(codigo);
        return { ok: true, status: 201, dados: codigo };
      },
      async put(caminho, corpo) {
        falsa.escritas.push(["PUT", caminho, corpo]);
        const id = caminho.split("/")[2];
        if (caminho.startsWith("/cupom/")) {
          const indice = falsa.cupons.findIndex((c) => String(c.id) === id);
          falsa.cupons[indice] = comValidade({ ...corpo, id: Number(id), quantidade_usada: falsa.cupons[indice].quantidade_usada });
          return { ok: true, status: 200, dados: falsa.cupons[indice] };
        }
        const indice = falsa.codigos.findIndex((c) => c.resource_uri.endsWith(`/${id}`));
        falsa.codigos[indice] = { ...corpo, resource_uri: falsa.codigos[indice].resource_uri };
        return { ok: true, status: 200, dados: falsa.codigos[indice] };
      },
    };
    const ctx = (pode = () => true) => ({ pode, usuario: "zz-mcp-li", li: clienteFalso, mcp: { agora: AGORA } });
    const erro = async (promessa) => {
      try {
        await promessa;
        return null;
      } catch (falha) {
        return falha?.message ?? String(falha);
      }
    };

    const produto = await prisma.produto.create({ data: { sku: "ZZ-MCP-LI1", tituloBase: "ZZMCP NA LOJA", precoVenda: 10, estoque: 4, conferido: true } });
    await prisma.anuncio.create({ data: { produtoId: produto.id, canal: "LOJA_INTEGRADA", idExterno: "555001" } });
    await prisma.produto.create({ data: { sku: "ZZ-MCP-LI2", tituloBase: "ZZMCP FORA DA LOJA", precoVenda: 10, estoque: 0 } });

    // Cupom: previa sem gravar, criar, repetido, so os da loja, alterar com o PUT inteiro.
    const previaCupom = await li.criarCupomLI({ codigo: "natal10", tipo: "porcentagem", valor: 10, validade: "26/12/2026" }, ctx());
    conferir("criarCupomLI sem confirmo: previa, nada vai a LI", [previaCupom.previa, previaCupom.vaiCriar.codigo, previaCupom.vaiCriar.desconto, previaCupom.vaiCriar.validade, previaCupom.vaiCriar.usos, falsa.escritas.length, previaCupom.avisos.some((a) => /TODOS os produtos/.test(a))], [true, "NATAL10", "10%", "26/12/2026", "0 (sem limite)", 0, true]);
    const criado = await li.criarCupomLI({ codigo: "natal10", tipo: "porcentagem", valor: 10, validade: "26/12/2026", confirmo: true }, ctx());
    const corpoCriado = falsa.escritas[0]?.[2];
    conferir("criarCupomLI confirmado: POST com o padrao da loja (sem limite, todos)", [criado.gravado, corpoCriado?.codigo, corpoCriado?.valor, corpoCriado?.validade, corpoCriado?.quantidade, corpoCriado?.quantidade_por_cliente, corpoCriado?.condicao_produto], [true, "NATAL10", "10.00", "2026-12-26", 999999, null, "todos_produtos"]);
    conferir("criarCupomLI: validade gravada sem 23:59 vira aviso do ultimo dia", (criado.avisos ?? []).some((a) => /último dia/.test(a)), true);
    conferir("criarCupomLI: codigo repetido (outra caixa) recusa sem escrever", [/Já existe o cupom NATAL10/.test((await erro(li.criarCupomLI({ codigo: "Natal10", tipo: "fixo", valor: 5, confirmo: true }, ctx()))) ?? ""), falsa.escritas.length], [true, 1]);
    conferir("criarCupomLI: produto fora da loja recusa", /Sem anúncio na Loja Integrada: ZZ-MCP-LI2/.test((await erro(li.criarCupomLI({ codigo: "SOLI2", tipo: "fixo", valor: 5, skus: ["ZZ-MCP-LI2"] }, ctx()))) ?? ""), true);
    falsa.horaDaValidade = "23:59:59";
    const soUm = await li.criarCupomLI({ codigo: "SOLI1", tipo: "frete_gratis", skus: ["zz-mcp-li1"], validade: "2026-12-31", confirmo: true }, ctx());
    conferir("criarCupomLI por SKU: id da LI do anuncio, frete gratis, sem aviso com 23:59", [falsa.escritas[1]?.[2]?.condicao_produto, falsa.escritas[1]?.[2]?.produtos, soUm.cupom.desconto, soUm.avisos], ["produtos_selecionados", ["555001"], "frete grátis", undefined]);
    conferir("criarCupomLI: validade que ja passou e valor faltando recusam", [/já passou/.test((await erro(li.criarCupomLI({ codigo: "VELHO", tipo: "fixo", valor: 5, validade: "01/12/2026" }, ctx()))) ?? ""), /valor do desconto/.test((await erro(li.criarCupomLI({ codigo: "SEMVALOR", tipo: "fixo" }, ctx()))) ?? "")], [true, true]);
    const previaDesativar = await li.alterarCupomLI({ codigo: "natal10", ativo: false }, ctx());
    conferir("alterarCupomLI sem confirmo: antes e depois, sem escrever", [previaDesativar.antes.ativo, previaDesativar.depois.ativo, falsa.escritas.length], [true, false, 2]);
    await li.alterarCupomLI({ codigo: "natal10", ativo: false, confirmo: true }, ctx());
    const put = falsa.escritas[2];
    conferir("alterarCupomLI confirmado: PUT com o cupom inteiro e a mudanca", [put?.[1], put?.[2]?.ativo, put?.[2]?.codigo, put?.[2]?.valor, put?.[2]?.validade, put?.[2]?.quantidade], [`/cupom/${criado.cupomId}`, false, "NATAL10", "10.00", "2026-12-26", 999999]);
    conferir("alterarCupomLI: nada a mudar recusa", /Nada a mudar/.test((await erro(li.alterarCupomLI({ codigo: "NATAL10", ativo: false }, ctx()))) ?? ""), true);
    const cupons = await li.listarCuponsLI({}, ctx());
    conferir("listarCuponsLI: ativos primeiro", cupons.cupons.map((c) => `${c.codigo}:${c.ativo}`), ["SOLI1:true", "NATAL10:false"]);

    // Faixa: previa, criar, substituir pelo nome, listar, remover; nunca mexe no codigo que nao e do Rise.
    const previaFaixa = await li.publicarFaixaLI({ nome: "Recesso", texto: "Recesso de 24/12 a 02/01 </script><b>", ate: "02/01/2027" }, ctx());
    conferir("publicarFaixaLI sem confirmo: previa, nada vai a LI", [previaFaixa.previa, previaFaixa.vai, falsa.escritas.length], [true, "criar a faixa", 3]);
    await li.publicarFaixaLI({ nome: "Recesso", texto: "Recesso de 24/12 a 02/01 </script><b>", ate: "02/01/2027", confirmo: true }, ctx());
    const postFaixa = falsa.escritas[3]?.[2];
    conferir("publicarFaixaLI: POST javascript no rodape, em todas as paginas, com o nome do Rise", [postFaixa?.tipo, postFaixa?.local_publicacao, postFaixa?.pagina_publicacao, postFaixa?.descricao], ["javascript", "rodape", "loja/todas_exceto_checkout", "Rise · Faixa · Recesso"]);
    conferir("publicarFaixaLI: o texto nunca fecha o <script> nem vira HTML", [postFaixa?.conteudo.includes("</script>"), postFaixa?.conteudo.includes("textContent"), postFaixa?.conteudo.includes("innerHTML")], [false, true, false]);
    conferir("publicarFaixaLI: a data final vira o fim do dia em Brasilia", postFaixa?.conteudo.includes(String(Date.parse("2027-01-02T23:59:59-03:00"))), true);
    const substituida = await li.publicarFaixaLI({ nome: "recesso", texto: "Voltamos dia 03/01", confirmo: true }, ctx());
    conferir("publicarFaixaLI com o mesmo nome: PUT no mesmo codigo", [substituida.acao, falsa.escritas[4]?.[0], falsa.codigos.length], ["substituída", "PUT", 2]);
    conferir("publicarFaixaLI: link sem https e cor errada recusam", [/https/.test((await erro(li.publicarFaixaLI({ nome: "X", texto: "a", link: "http://x.com" }, ctx()))) ?? ""), /Cor inválida/.test((await erro(li.publicarFaixaLI({ nome: "X", texto: "a", corFundo: "red" }, ctx()))) ?? "")], [true, true]);
    const faixas = await li.listarFaixasLI({}, ctx());
    conferir("listarFaixasLI: so a do Rise, com o texto lido de volta", [faixas.faixas.length, faixas.faixas[0]?.nome, faixas.faixas[0]?.texto, faixas.faixas[0]?.situacao, faixas.outrosCodigosNaLoja], [1, "Recesso", "Voltamos dia 03/01", "no ar", 1]);
    await li.removerFaixaLI({ nome: "Recesso", confirmo: true }, ctx());
    conferir("removerFaixaLI: o codigo fica vazio (sem DELETE) e a lista diz removida", [falsa.escritas[5]?.[0], falsa.escritas[5]?.[2]?.conteudo.startsWith("// Faixa removida"), (await li.listarFaixasLI({}, ctx())).faixas[0]?.situacao], ["PUT", true, "removida"]);
    conferir("removerFaixaLI de novo: ja removida", /já está removida/.test((await erro(li.removerFaixaLI({ nome: "Recesso" }, ctx()))) ?? ""), true);
    conferir("o codigo da loja (Google) nunca foi escrito", falsa.escritas.every(([, caminho]) => !caminho.endsWith("/1647440")), true);

    // Lista de espera: formato medido, com o estoque do Rise ao lado.
    const espera = await li.listaDeEsperaLI({}, ctx());
    conferir("listaDeEsperaLI: le results/snake_case e junta o estoque do Rise", [espera.totalDeProdutosComEspera, espera.produtos[0]?.nome, espera.produtos[0]?.clientesEsperando, espera.produtos[0]?.estoqueNoRise, espera.produtos[1]?.estoqueNoRise], [2, "ZZMCP ESPERADO", 3, 4, "fora do Rise"]);

    // Acesso: a Central de promocoes para cupom e faixa (ver x editar), a tela da LI para a lista de espera.
    const soVer = (recurso, nivel) => !(recurso === "tela.canaisDeVenda.promocoes" && nivel === "editar");
    conferir("sem editar a Central de promocoes: le cupom, nao cria nem publica faixa", [Array.isArray((await li.listarCuponsLI({}, ctx(soVer))).cupons), /Este login não pode/.test((await erro(li.criarCupomLI({ codigo: "NEGADO", tipo: "fixo", valor: 1 }, ctx(soVer)))) ?? ""), /Este login não pode/.test((await erro(li.publicarFaixaLI({ nome: "N", texto: "n" }, ctx(soVer)))) ?? "")], [true, true, true]);
    conferir("sem a tela da LI: lista de espera recusa", /Este login não pode/.test((await erro(li.listaDeEsperaLI({}, ctx((recurso) => recurso !== "tela.canaisDeVenda.lojaIntegrada")))) ?? ""), true);

    // Pelo servidor: as 7 no tools/list, as que gravam com readOnlyHint falso, a recusa antes de tocar na LI e o resumo.
    const autenticacao = (pode) => ({ login: "zz-mcp-li", clienteId: null, clienteNome: "Claude", escopos: ["consultar"], familia: "zz-mcp-familia", expiraEm: new Date(Date.now() + 3600e3), administrador: false, pode });
    const ferramentas = (await lerRespostaMcp(await responderMcp(pedidoMcp("tools/list", {}, { id: 8000 }), autenticacao(() => true))))?.result?.tools ?? [];
    const nomes = ["listarCuponsLI", "criarCupomLI", "alterarCupomLI", "listarFaixasLI", "publicarFaixaLI", "removerFaixaLI", "listaDeEsperaLI"];
    conferir("tools/list traz as 7 da Loja Integrada", nomes.every((nome) => ferramentas.some((f) => f.name === nome)), true);
    conferir("as que gravam nao sao so de leitura", ["criarCupomLI", "alterarCupomLI", "publicarFaixaLI", "removerFaixaLI"].map((nome) => ferramentas.find((f) => f.name === nome)?.annotations?.readOnlyHint), [false, false, false, false]);
    const negado = (await lerRespostaMcp(await responderMcp(pedidoMcp("tools/call", { name: "criarCupomLI", arguments: { codigo: "NEGADO", tipo: "fixo", valor: 1 } }, { id: 8001 }), autenticacao(soVer))))?.result;
    conferir("criarCupomLI pelo servidor sem acesso: recusa com o motivo", [negado?.isError, /Central de promoções/.test(negado?.content?.[0]?.text ?? "")], [true, true]);
    conferir("resumo na Revisao do dia", [resumoDaChamada("criarCupomLI", { codigo: "natal10", confirmo: true }), resumoDaChamada("publicarFaixaLI", { nome: "Recesso" })], ["Loja Integrada: cupom NATAL10 (criou)", 'Loja Integrada: faixa "Recesso" (prévia)']);
    conferir("script da faixa: dados lidos de volta", li.lerDadosDaFaixa(li.scriptDaFaixa({ nome: "A", texto: "b", corFundo: "#000000", corTexto: "#ffffff", ate: null }))?.texto, "b");
  }

  // -------------------------------------------------------------------------
  // Contas a receber (25/12/2026): as 9 ferramentas, com o acesso da tela; as que gravam em dois passos.
  // -------------------------------------------------------------------------
  {
    console.log("\nContas a receber");
    const { resumoDaChamada } = await import("../src/lib/mcp/consultas.js");
    const { responderMcp } = await import("../src/lib/mcp/servidor.js");
    let id = 9000;
    const quem = (pode) => ({ login: "zz-mcp-fin", clienteId: null, clienteNome: "Claude", escopos: ["consultar"], familia: "zz-mcp-familia", expiraEm: new Date(Date.now() + 3600e3), administrador: false, pode });
    const tudo = quem(() => true);
    const sem = (...recursos) => quem((recurso) => !recursos.includes(recurso));
    const chamar = async (nome, argumentos, autenticacao = tudo) =>
      (await lerRespostaMcp(await responderMcp(pedidoMcp("tools/call", { name: nome, arguments: argumentos }, { id: id++ }), autenticacao)))?.result ?? null;
    // A recusa vem como texto, nao JSON: vira objeto vazio, e a assercao seguinte acusa o campo que faltou.
    const lerJson = (resultado) => {
      try {
        return JSON.parse(resultado?.content?.[0]?.text || "{}");
      } catch {
        return {};
      }
    };
    const erroDe = (resultado) => (resultado?.isError ? resultado.content?.[0]?.text ?? "" : null);
    const hoje = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());

    const lista = (await lerRespostaMcp(await responderMcp(pedidoMcp("tools/list", {}, { id: id++ }), tudo)))?.result?.tools ?? [];
    const daLista = (nome) => lista.find((ferramenta) => ferramenta.name === nome);
    conferir("contas: as 4 leituras sao so leitura", FINANCEIRO_LEITURA.map((nome) => daLista(nome)?.annotations?.readOnlyHint), [true, true, true, true]);
    conferir("contas: as 8 que gravam tem confirmo e nao sao so leitura", FINANCEIRO_ESCRITA.filter((nome) => daLista(nome)?.annotations?.readOnlyHint !== false || !daLista(nome)?.inputSchema?.properties?.confirmo), []);

    const todasAsChamadas = [
      ["resumoDasContasAReceber", {}],
      ["listarContasAReceber", {}],
      ["lerContaAReceber", { conta: "CR-0001" }],
      ["criarContaAReceber", { nome: "ZZ-MCP X", descricao: "x", valor: 1, primeiroVencimento: "2027-01-10" }],
      ["editarContaAReceber", { conta: "CR-0001", observacoes: "x" }],
      ["receberConta", { conta: "CR-0001" }],
      ["desfazerRecebimento", { recebimento: "x" }],
      ["cancelarContaAReceber", { conta: "CR-0001", motivo: "teste" }],
      ["anotarCobranca", { conta: "CR-0001", texto: "x" }],
      ["receberContas", { contas: ["CR-0001"] }],
      ["lerConfiguracaoDoFinanceiro", {}],
      ["configurarFinanceiro", { telegramHora: 9 }],
    ];
    for (const recurso of ["dado.financeiro", "tela.financeiro.receber"]) {
      const passaram = [];
      for (const [nome, argumentos] of todasAsChamadas) if (!/Este login não pode/.test(erroDe(await chamar(nome, argumentos, sem(recurso))) ?? "")) passaram.push(nome);
      conferir(`contas: sem ${recurso} as 12 recusam`, passaram, []);
    }

    // ---- Criar
    const CPF_FIN = "111.444.777-35";
    await prisma.cliente.create({ data: { nome: "ZZ-MCP Devedora", tipoPessoa: "FISICA", documento: CPF_FIN, telefone: "54988990008", email: "zz-devedora@exemplo.com" } });
    const nova = { cliente: CPF_FIN, descricao: "ZZ conserto", valor: 100.01, parcelas: 2, primeiroVencimento: "2027-01-10", forma: "Boleto", documento: "BOL-77" };
    const previaNova = lerJson(await chamar("criarContaAReceber", nova));
    conferir(
      "criarContaAReceber sem confirmo: a previa lista as 2 parcelas e nada grava",
      [previaNova.previa, previaNova.parcelas?.map((p) => [p.parcela, p.valor, p.vencimento]), previaNova.totalTexto, previaNova.cliente, await prisma.contaFinanceira.count({ where: { nomeDaPessoa: "ZZ-MCP Devedora" } })],
      [true, [["1/2", 50, "2027-01-10"], ["2/2", 50.01, "2027-02-10"]], "R$100,01", "ZZ-MCP Devedora", 0],
    );
    conferir("criarContaAReceber sem cliente nem nome recusa ja na previa", /cliente ou o nome/.test(erroDe(await chamar("criarContaAReceber", { descricao: "x", valor: 10, primeiroVencimento: "2027-01-10" })) ?? ""), true);
    conferir("criarContaAReceber sem editar a tela recusa", /Este login não pode/.test(erroDe(await chamar("criarContaAReceber", nova, quem((r, nivel) => !(r === "tela.financeiro.receber" && nivel === "editar")))) ?? ""), true);
    const criada = lerJson(await chamar("criarContaAReceber", { ...nova, confirmo: true }));
    const [c1, c2] = await prisma.contaFinanceira.findMany({ where: { nomeDaPessoa: "ZZ-MCP Devedora" }, orderBy: { parcela: "asc" } });
    const cr = (conta) => `CR-${String(conta?.numero).padStart(4, "0")}`;
    conferir("criarContaAReceber confirmada cria as 2", [criada.gravado, criada.codigos, c1?.criadoPor, c1?.documento], [true, [cr(c1), cr(c2)], "zz-mcp-fin", "BOL-77"]);
    const atividadeDeCriar = await prisma.atividade.findFirst({ where: { login: "zz-mcp-fin", acao: "mcp.criarContaAReceber" } });
    conferir("criarContaAReceber vira uma linha com a marca das contas (a previa nao)", [atividadeDeCriar?.relacionados, await prisma.atividade.count({ where: { login: "zz-mcp-fin", acao: "mcp.criarContaAReceber" } })], [[`conta:${cr(c1)}`, `conta:${cr(c2)}`], 1]);

    conferir("a linha do criarContaAReceber nao guarda o CPF do cliente no resumo", [/111\.444\.777-35/.test(JSON.stringify(atividadeDeCriar)), atividadeDeCriar?.resumo?.includes("***.***.***-35")], [false, true]);
    conferir("a previa de criar mostra o numero do documento e as observacoes", (({ numeroDoDocumento, observacoes }) => [numeroDoDocumento, observacoes])(lerJson(await chamar("criarContaAReceber", { ...nova, observacoes: "zz entregar na portaria" }))), ["BOL-77", "zz entregar na portaria"]);

    // ---- Receber
    const semBaixar = sem("acao.financeiro.baixar");
    conferir("receberConta sem a acao de baixar recusa", /Este login não pode/.test(erroDe(await chamar("receberConta", { conta: cr(c1) }, semBaixar)) ?? ""), true);
    conferir("listarContasAReceber sem a acao de baixar funciona", lerJson(await chamar("listarContasAReceber", { busca: "ZZ-MCP Devedora" }, semBaixar)).total, 2);
    conferir("receberConta com conta bancaria desconhecida lista as ativas", /não encontrada.*Banrisul.*Nubank/.test(erroDe(await chamar("receberConta", { conta: cr(c1), contaBancaria: "Itau" })) ?? ""), true);
    const previaBaixa = lerJson(await chamar("receberConta", { conta: String(c1.numero), contaBancaria: "nubank" }));
    conferir(
      "receberConta sem confirmo: previa com o que falta e a data de hoje, nada grava",
      [previaBaixa.previa, previaBaixa.faltaVista, previaBaixa.valor, previaBaixa.data, previaBaixa.contaBancaria, previaBaixa.forma, await prisma.baixaDeConta.count({ where: { contaId: c1.id } })],
      [true, 50, 50, hoje, "Nubank", "Boleto", 0],
    );
    conferir("receberConta confirmada sem faltaVista recusa", /faltaVista/.test(erroDe(await chamar("receberConta", { conta: cr(c1), confirmo: true })) ?? ""), true);
    conferir("receberConta com faltaVista errada recusa", erroDe(await chamar("receberConta", { conta: cr(c1), faltaVista: 40, confirmo: true })), "O valor que falta mudou (era R$40,00, agora R$50,00). Peça a prévia de novo. Confira os recebimentos com lerContaAReceber e mostre a nova prévia à pessoa antes de confirmar.");
    conferir("receberConta recusada nao grava", await prisma.baixaDeConta.count({ where: { contaId: c1.id } }), 0);
    conferir("receberConta acima do que falta recusa na previa", /passa do que falta/.test(erroDe(await chamar("receberConta", { conta: cr(c1), valor: 60 })) ?? ""), true);
    const baixada = lerJson(await chamar("receberConta", { conta: cr(c1), valor: 20, contaBancaria: "NUBANK", faltaVista: previaBaixa.faltaVista, confirmo: true }));
    const baixa = await prisma.baixaDeConta.findFirst({ where: { contaId: c1.id }, include: { contaBancaria: true } });
    conferir("receberConta confirmada grava a parcial", [baixada.gravado, baixada.falta, baixada.situacao, Number(baixa?.valor), baixa?.contaBancaria?.nome, baixa?.criadoPor], [true, 30, "Parcial", 20, "Nubank", "zz-mcp-fin"]);
    const linhaDaBaixa = await prisma.atividade.findFirst({ where: { login: "zz-mcp-fin", acao: "mcp.receberConta", resultado: "ok" } });
    conferir("receberConta confirmada vira linha mcp.receberConta com a conta", [linhaDaBaixa?.origem, linhaDaBaixa?.relacionados], ["mcp", [`conta:${cr(c1)}`]]);
    const recusada = await prisma.atividade.findFirst({ where: { login: "zz-mcp-fin", acao: "mcp.receberConta", resultado: "recusado" } });
    conferir("a baixa recusada tambem leva a marca da conta", recusada?.relacionados, [`conta:${cr(c1)}`]);

    // ---- Editar
    const previaEdicao = lerJson(await chamar("editarContaAReceber", { conta: cr(c2), vencimento: "2027-03-05", observacoes: "zz combinado" }));
    conferir(
      "editarContaAReceber sem confirmo: antes e depois, nada grava",
      [previaEdicao.previa, previaEdicao.antes, previaEdicao.depois, (await prisma.contaFinanceira.findUnique({ where: { id: c2.id } }))?.observacoes],
      [true, { vencimento: "2027-02-10", observacoes: null }, { vencimento: "2027-03-05", observacoes: "zz combinado" }, null],
    );
    conferir("editarContaAReceber: valor abaixo do recebido recusa ja na previa", /menor que o já recebido/.test(erroDe(await chamar("editarContaAReceber", { conta: cr(c1), valor: 10 })) ?? ""), true);
    conferir("editarContaAReceber sem nada a mudar recusa", /Nada a mudar/.test(erroDe(await chamar("editarContaAReceber", { conta: cr(c2), documento: "BOL-77" })) ?? ""), true);
    const doML = await prisma.contaFinanceira.create({ data: { tipo: "RECEBER", origem: "VENDA", grupo: "MERCADO_LIVRE", nomeDaPessoa: "ZZ-MCP ML", valor: 80, vencimento: new Date("2027-01-20T00:00:00Z"), vencimentoOriginal: new Date("2027-01-20T00:00:00Z"), criadoPor: "zz-mcp-fin" } });
    conferir("editarContaAReceber: o valor da conta do ML recusa ja na previa", /vem do Mercado Pago/.test(erroDe(await chamar("editarContaAReceber", { conta: cr(doML), valor: 70 })) ?? ""), true);
    const editada = lerJson(await chamar("editarContaAReceber", { conta: cr(c2), vencimento: "2027-03-05", observacoes: "zz combinado", confirmo: true }));
    conferir("editarContaAReceber confirmada grava", [editada.gravado, (await prisma.contaFinanceira.findUnique({ where: { id: c2.id } }))?.vencimento?.toISOString().slice(0, 10)], [true, "2027-03-05"]);

    // ---- Cobranca
    const previaCobranca = lerJson(await chamar("anotarCobranca", { conta: cr(c2), texto: "Falei com a Ana", proximoContato: "2027-01-05" }));
    conferir("anotarCobranca sem confirmo nao grava", [previaCobranca.previa, await prisma.cobrancaDeConta.count({ where: { contaId: c2.id } })], [true, 0]);
    conferir("anotarCobranca sem texto recusa", /Escreva o que foi falado/.test(erroDe(await chamar("anotarCobranca", { conta: cr(c2) })) ?? ""), true);
    await chamar("anotarCobranca", { conta: cr(c2), texto: "Falei com a Ana", proximoContato: "2027-01-05", confirmo: true });
    conferir("anotarCobranca confirmada grava com o login", (await prisma.cobrancaDeConta.findFirst({ where: { contaId: c2.id } }))?.quem, "zz-mcp-fin");

    // ---- Ler, listar e resumo
    await prisma.anexoDeConta.create({ data: { contaId: c1.id, tipo: "BOLETO", nomeOriginal: "boleto.pdf", arquivo: "0".repeat(32) + ".pdf", enviadoPor: "zz-mcp-fin" } });
    const ficha = lerJson(await chamar("lerContaAReceber", { conta: cr(c1) }));
    const chaves = (valor) => (Array.isArray(valor) ? valor.flatMap(chaves) : valor && typeof valor === "object" ? Object.entries(valor).flatMap(([chave, item]) => [chave, ...chaves(item)]) : []);
    conferir(
      "lerContaAReceber: dados, o recebimento com id, e o anexo so com tipo, nome e data",
      [ficha.conta, ficha.cliente, ficha.valorTexto, ficha.faltaTexto, ficha.numeroDoDocumento, ficha.recebimentos?.map((r) => [r.id, r.valor, r.registradoPor]), ficha.anexos?.map((a) => Object.keys(a).sort())],
      [cr(c1), "ZZ-MCP Devedora", "R$50,00", "R$30,00", "BOL-77", [[baixa.id, 20, "zz-mcp-fin"]], [["enviadoEm", "nome", "tipo"]]],
    );
    conferir("lerContaAReceber nao leva documento, telefone, e-mail nem endereco do cliente", [chaves(ficha).filter((chave) => /^(documento|cpf|cnpj|telefone|email|endereco|clienteId)/i.test(chave)), /111\.?444|54988990008|zz-devedora/.test(JSON.stringify(ficha))], [[], false]);
    conferir("lerContaAReceber de conta que nao existe", /não encontrada/.test(erroDe(await chamar("lerContaAReceber", { conta: "CR-999999" })) ?? ""), true);

    const pedidoFin = await prisma.pedidoDeVenda.create({
      data: { origem: "MERCADO_LIVRE", canal: "MERCADO_LIVRE", idExterno: "ZZ-MCP-V1", numero: "ZZ-MCP-V1", dataDaVenda: new Date(), atualizadoNaOrigemEm: new Date(), nomeDoComprador: "ZZ-MCP ML", enderecoDeEntrega: {}, status: "PAGO", statusDaOrigem: "x", pagamento: [], envio: {}, historico: [], totalProdutos: 80, desconto: 0, freteCobrado: 0, total: 80 },
    });
    await prisma.contaFinanceira.update({ where: { id: doML.id }, data: { pedidoId: pedidoFin.id } });
    const daVenda = lerJson(await chamar("listarContasAReceber", { venda: `PV${pedidoFin.numeroDaVenda}` }));
    conferir("listarContasAReceber por venda traz a do ML mesmo sem pedir o grupo", [daVenda.total, daVenda.contas?.map((c) => [c.conta, c.venda, c.grupo])], [1, [[cr(doML), pedidoFin.numeroDaVenda, "Mercado Livre"]]]);
    const nomes = async (argumentos) => lerJson(await chamar("listarContasAReceber", { busca: "ZZ-MCP", ...argumentos })).contas?.map((c) => c.conta);
    conferir("listarContasAReceber sem grupo e o a prazo (com as digitadas), sem o ML", await nomes({}), [cr(c1), cr(c2)]);
    conferir("listarContasAReceber: grupo mercadoLivre, todas e periodo", [await nomes({ grupo: "mercadoLivre" }), await nomes({ grupo: "todas" }), await nomes({ de: "2027-03-01", ate: "2027-03-31" })], [[cr(doML)], [cr(c1), cr(doML), cr(c2)], [cr(c2)]]);
    conferir("listarContasAReceber: situacao, cliente e limite com o total", [await nomes({ situacao: "recebidas" }), lerJson(await chamar("listarContasAReceber", { cliente: CPF_FIN, limite: 1 })).total, lerJson(await chamar("listarContasAReceber", { cliente: CPF_FIN, limite: 1 })).contas?.length], [[], 2, 1]);
    const resumo = lerJson(await chamar("resumoDasContasAReceber", {}));
    conferir(
      "resumoDasContasAReceber: os cinco numeros, geral e por grupo",
      [Object.keys(resumo).sort(), Object.keys(resumo.geral ?? {}).sort(), typeof resumo.aPrazo?.aReceber?.valorTexto, resumo.geral?.recebidoNoMes?.n >= 1],
      [["aPrazo", "geral", "lojaIntegrada", "mercadoLivre"], ["aReceber", "atrasadas", "proximos7Dias", "recebidoNoMes", "venceHoje"], "string", true],
    );

    // ---- Desfazer e cancelar
    await chamar("receberConta", { conta: cr(c2), faltaVista: 50.01, confirmo: true });
    conferir("receberConta de conta ja recebida diz isso na previa", /já está recebida/.test(erroDe(await chamar("receberConta", { conta: cr(c2) })) ?? ""), true);
    conferir("desfazerRecebimento sem a acao recusa", /Este login não pode/.test(erroDe(await chamar("desfazerRecebimento", { recebimento: baixa.id }, semBaixar)) ?? ""), true);
    conferir("cancelarContaAReceber com recebimento vivo recusa ja na previa", /Desfaça os recebimentos/.test(erroDe(await chamar("cancelarContaAReceber", { conta: cr(c1), motivo: "teste" })) ?? ""), true);
    const previaDesfazer = lerJson(await chamar("desfazerRecebimento", { recebimento: baixa.id }));
    conferir("desfazerRecebimento sem confirmo mostra valor, data e quem, sem desfazer", [previaDesfazer.previa, previaDesfazer.valorTexto, previaDesfazer.data, previaDesfazer.registradoPor, (await prisma.baixaDeConta.findUnique({ where: { id: baixa.id } }))?.desfeitaEm], [true, "R$20,00", hoje, "zz-mcp-fin", null]);
    const desfeita = lerJson(await chamar("desfazerRecebimento", { recebimento: baixa.id, confirmo: true }));
    conferir("desfazerRecebimento confirmado volta o que falta", [desfeita.gravado, desfeita.falta, Boolean((await prisma.baixaDeConta.findUnique({ where: { id: baixa.id } }))?.desfeitaEm)], [true, 50, true]);
    conferir("desfazerRecebimento de novo recusa na previa", /já foi desfeito/.test(erroDe(await chamar("desfazerRecebimento", { recebimento: baixa.id })) ?? ""), true);
    const linhaDoDesfazer = await prisma.atividade.findFirst({ where: { login: "zz-mcp-fin", acao: "mcp.desfazerRecebimento", resultado: "ok" } });
    conferir("desfazerRecebimento leva a marca da conta, mesmo recebendo so o id", linhaDoDesfazer?.relacionados, [`conta:${cr(c1)}`]);
    conferir("cancelarContaAReceber sem motivo recusa", /Diga o motivo/.test(erroDe(await chamar("cancelarContaAReceber", { conta: cr(c1), confirmo: true })) ?? ""), true);
    conferir("cancelarContaAReceber pede o nivel excluir", /Este login não pode/.test(erroDe(await chamar("cancelarContaAReceber", { conta: cr(c1), motivo: "teste" }, quem((r, nivel) => !(r === "tela.financeiro.receber" && nivel === "excluir")))) ?? ""), true);
    const previaCancelar = lerJson(await chamar("cancelarContaAReceber", { conta: cr(c1), motivo: "lancada errada" }));
    conferir("cancelarContaAReceber sem confirmo nao cancela", [previaCancelar.previa, (await prisma.contaFinanceira.findUnique({ where: { id: c1.id } }))?.status], [true, "ABERTA"]);
    await chamar("cancelarContaAReceber", { conta: cr(c1), motivo: "lancada errada", confirmo: true });
    conferir("cancelarContaAReceber confirmada cancela", (await prisma.contaFinanceira.findUnique({ where: { id: c1.id } }))?.status, "CANCELADA");
    // ---- Conta encerrada (venda cancelada com parte recebida)
    {
      const encerrada = await prisma.contaFinanceira.create({ data: { tipo: "RECEBER", origem: "VENDA", grupo: "A_PRAZO", nomeDaPessoa: "ZZ-MCP Encerrada", valor: 300, valorBaixado: 100, status: "QUITADA", quitadaEm: new Date(), vencimento: new Date("2026-12-10T00:00:00Z"), vencimentoOriginal: new Date("2026-12-10T00:00:00Z"), aviso: { tipo: "vendaCancelada", texto: "Venda cancelada com valor recebido: devolver ao cliente" }, baixas: { create: { valor: 100, data: new Date("2026-12-12T00:00:00Z"), criadoPor: "zz" } } }, include: { baixas: true } });
      const lida = lerJson(await chamar("lerContaAReceber", { conta: cr(encerrada) }));
      conferir("conta encerrada: nada a receber, com o aviso", [lida.falta, lida.recebido, lida.situacao, lida.aviso], [0, 100, "Recebida", "Venda cancelada com valor recebido: devolver ao cliente"]);
      conferir("conta encerrada: o valor não muda", /está encerrada/.test(erroDe(await chamar("editarContaAReceber", { conta: cr(encerrada), valor: 100 })) ?? ""), true);
      const previa = lerJson(await chamar("editarContaAReceber", { conta: cr(encerrada), vencimento: "2026-12-11" }));
      conferir("conta encerrada: mudar o vencimento não diz que ela reabre", [previa.situacaoDepois, previa.aviso], [undefined, "A conta deixa de acompanhar o valor e o vencimento da venda."]);
      conferir("conta encerrada: a prévia do desfazer diz como ela fica", lerJson(await chamar("desfazerRecebimento", { recebimento: encerrada.baixas[0].id })).efeito, "A conta fica cancelada.");
      const fim = lerJson(await chamar("desfazerRecebimento", { recebimento: encerrada.baixas[0].id, confirmo: true }));
      conferir("conta encerrada: desfeito, fica cancelada", [fim.falta, fim.situacao], [0, "Cancelada"]);
    }
    // ---- Receber em lote
    const doLote = lerJson(await chamar("criarContaAReceber", { nome: "ZZ-MCP Lote", descricao: "ZZ lote", valor: 90, parcelas: 3, primeiroVencimento: "2027-04-10", confirmo: true })).codigos;
    const lote = [doLote[0], doLote[1], cr(c2), "CR-999999"];
    conferir("receberContas sem a acao de baixar recusa", /Este login não pode/.test(erroDe(await chamar("receberContas", { contas: lote }, semBaixar)) ?? ""), true);
    const baixasAntes = await prisma.baixaDeConta.count();
    const previaLote = lerJson(await chamar("receberContas", { contas: [...lote, doLote[0]], contaBancaria: "caixa" }));
    conferir(
      "receberContas sem confirmo: o que falta de cada uma, o total e as que nao podem, sem gravar",
      [previaLote.previa, previaLote.contas?.map((c) => [c.conta, c.falta]), previaLote.totalTexto, previaLote.naoPodem, previaLote.faltasVistas, previaLote.contaBancaria, (await prisma.baixaDeConta.count()) - baixasAntes],
      [true, [[doLote[0], 30], [doLote[1], 30]], "R$60,00", [{ conta: cr(c2), erro: "A conta já está recebida." }, { conta: "CR-999999", erro: "Conta CR-999999 não encontrada." }], [{ conta: doLote[0], valor: 30 }, { conta: doLote[1], valor: 30 }], "Caixa", 0],
    );
    conferir("receberContas confirmada sem faltasVistas recusa", /faltasVistas/.test(erroDe(await chamar("receberContas", { contas: lote, confirmo: true })) ?? ""), true);
    const todasMudaram = erroDe(await chamar("receberContas", { contas: [doLote[0]], faltasVistas: [{ conta: doLote[0], valor: 5 }], confirmo: true }));
    conferir("receberContas sem nenhuma recebida e erro com o motivo", [todasMudaram?.includes("O valor que falta mudou (era R$5,00, agora R$30,00). Peça a prévia de novo. Confira os recebimentos com lerContaAReceber e mostre a nova prévia à pessoa antes de confirmar."), (await prisma.baixaDeConta.count()) - baixasAntes], [true, 0]);
    const emLote = lerJson(await chamar("receberContas", { contas: [...lote, doLote[2]], contaBancaria: "caixa", faltasVistas: [previaLote.faltasVistas[0], { conta: doLote[1], valor: 12 }], confirmo: true }));
    conferir(
      "receberContas confirmada separa recebidas e recusadas; a que nao foi vista nao entra",
      [emLote.gravado, emLote.recebidas?.map((c) => [c.conta, c.valor]), emLote.totalTexto, emLote.recusadas?.map((c) => c.conta), /mudou/.test(emLote.recusadas?.find((c) => c.conta === doLote[1])?.erro), /faltaVista/.test(emLote.recusadas?.find((c) => c.conta === doLote[2])?.erro), (await prisma.baixaDeConta.count()) - baixasAntes],
      [true, [[doLote[0], 30]], "R$30,00", [cr(c2), "CR-999999", doLote[2], doLote[1]], true, true, 1],
    );
    const linhaDoLote = await prisma.atividade.findFirst({ where: { login: "zz-mcp-fin", acao: "mcp.receberContas", resultado: "ok" } });
    conferir("receberContas vira linha com a marca das contas", doLote.every((codigo) => linhaDoLote?.relacionados?.includes(`conta:${codigo}`)), true);

    // ---- Dado pessoal no texto livre: mascarado em toda resposta, gravado como digitado
    const PESSOAL = "ligar (54) 98899-0008, fulano@exemplo.com, CPF 529.982.247-25";
    const temPessoal = (resultado) => /98899-0008|fulano@exemplo|529\.982\.247/.test(resultado?.content?.[0]?.text ?? "");
    const respostas = [];
    const anotarResposta = async (nome, argumentos) => {
      const resultado = await chamar(nome, argumentos);
      respostas.push([nome, temPessoal(resultado), Boolean(resultado?.isError)]);
      return resultado;
    };
    const comTexto = { nome: "ZZ-MCP Texto", descricao: PESSOAL, observacoes: PESSOAL, valor: 50, primeiroVencimento: "2027-05-10" };
    await anotarResposta("criarContaAReceber", comTexto);
    const [crTexto] = lerJson(await anotarResposta("criarContaAReceber", { ...comTexto, confirmo: true })).codigos ?? [];
    await anotarResposta("anotarCobranca", { conta: crTexto, texto: PESSOAL });
    await anotarResposta("anotarCobranca", { conta: crTexto, texto: PESSOAL, confirmo: true });
    await anotarResposta("editarContaAReceber", { conta: crTexto, observacoes: "outra" });
    const baixaPessoal = { conta: crTexto, valor: 20, observacao: PESSOAL };
    await anotarResposta("receberConta", baixaPessoal);
    await anotarResposta("receberConta", { ...baixaPessoal, faltaVista: 50, confirmo: true });
    await anotarResposta("receberContas", { contas: [crTexto], observacao: PESSOAL });
    const contaTexto = await prisma.contaFinanceira.findFirst({ where: { nomeDaPessoa: "ZZ-MCP Texto" }, include: { baixas: true, cobrancas: true } });
    await prisma.anexoDeConta.create({ data: { contaId: contaTexto.id, tipo: "OUTRO", nomeOriginal: "fulano@exemplo.com (54) 98899-0008.pdf", arquivo: "1".repeat(32) + ".pdf" } });
    await anotarResposta("lerContaAReceber", { conta: crTexto });
    await anotarResposta("listarContasAReceber", { busca: crTexto });
    await anotarResposta("desfazerRecebimento", { recebimento: contaTexto.baixas[0].id, confirmo: true });
    await anotarResposta("cancelarContaAReceber", { conta: crTexto, motivo: PESSOAL });
    await anotarResposta("cancelarContaAReceber", { conta: crTexto, motivo: PESSOAL, confirmo: true });
    await anotarResposta("lerContaAReceber", { conta: crTexto });
    conferir("nenhuma resposta leva telefone, e-mail ou CPF do texto livre", [respostas.filter(([, pessoal]) => pessoal).map(([nome]) => nome), respostas.filter(([, , erro]) => erro).map(([nome]) => nome)], [[], []]);
    conferir("o texto continua gravado como foi digitado", [contaTexto.observacoes, contaTexto.cobrancas[0]?.texto, contaTexto.baixas[0]?.observacao], [PESSOAL, PESSOAL, PESSOAL]);

    // ---- O texto mascarado nao volta para o banco: o assistente le a mascara e a regravaria por cima do dado
    const { mascararDadosPessoais } = await import("../src/lib/riseAi/mascarar.js");
    const [crNota] = lerJson(await chamar("criarContaAReceber", { nome: "ZZ-MCP Nota", observacoes: PESSOAL, valor: 50, primeiroVencimento: "2027-05-10", confirmo: true })).codigos ?? [];
    const notaNoBanco = () => prisma.contaFinanceira.findFirst({ where: { nomeDaPessoa: "ZZ-MCP Nota" }, include: { baixas: true, cobrancas: true } });
    const lida = lerJson(await chamar("lerContaAReceber", { conta: crNota })).observacoes;
    const escondidos = [lida, ...["(54) 98899-0008", "(54) 3333-4444", "fulano@exemplo.com", "529.982.247-25", "11.222.333/0001-81"].map((dado) => `falar ${mascararDadosPessoais(dado).texto} amanha`)];
    const tentativas = [
      ...escondidos.map((texto) => ["editarContaAReceber", { conta: crNota, observacoes: texto }]),
      ["editarContaAReceber", { conta: crNota, descricao: lida }],
      ["criarContaAReceber", { nome: "ZZ-MCP Nota", observacoes: lida, valor: 1, primeiroVencimento: "2027-05-10" }],
      ["criarContaAReceber", { nome: "ZZ-MCP Nota", descricao: lida, valor: 1, primeiroVencimento: "2027-05-10" }],
      ["receberConta", { conta: crNota, observacao: lida, faltaVista: 50 }],
      ["receberContas", { contas: [crNota], observacao: lida, faltasVistas: [{ conta: crNota, valor: 50 }] }],
      ["anotarCobranca", { conta: crNota, texto: lida }],
      ["cancelarContaAReceber", { conta: crNota, motivo: lida }],
    ];
    const aceitas = [];
    for (const [nome, argumentos] of tentativas) {
      for (const confirmo of [false, true]) {
        if (!/O texto traz um dado escondido/.test(erroDe(await chamar(nome, { ...argumentos, confirmo })) ?? "")) aceitas.push([nome, confirmo]);
      }
    }
    conferir("texto com dado escondido e recusado na previa e na confirmacao", aceitas, []);
    let nota = await notaNoBanco();
    conferir("a nota original continua intacta e nada entrou", [nota.observacoes, nota.descricao, nota.status, nota.baixas.length, nota.cobrancas.length, await prisma.contaFinanceira.count({ where: { nomeDaPessoa: "ZZ-MCP Nota" } })], [PESSOAL, null, "ABERTA", 0, 0, 1]);
    const outroCampo = lerJson(await chamar("editarContaAReceber", { conta: crNota, vencimento: "2027-06-10", confirmo: true }));
    nota = await notaNoBanco();
    conferir("editar outro campo da conta com telefone na nota funciona e nao toca nela", [outroCampo.gravado, nota.vencimento.toISOString().slice(0, 10), nota.observacoes], [true, "2027-06-10", PESSOAL]);

    const { temDadoEscondido } = await import("../src/lib/riseAi/mascarar.js");
    conferir(
      "a mascara reescrita pelo assistente tambem e reconhecida; asteriscos soltos nao",
      [["54 9****-**08", "(54)9****-**08", "54 ****-**44", "549****-**08"].filter((texto) => !temDadoEscondido(texto)), ["***", "R$ 50,00 ****", "** atenção **", "10 ****-**", "lote ****-**08"].filter(temDadoEscondido)],
      [[], []],
    );
    await prisma.cliente.createMany({ data: [{ nome: "ZZ-MCP Homonimo", tipoPessoa: "FISICA" }, { nome: "ZZ-MCP Homonimo", tipoPessoa: "FISICA" }] });
    const homonimo = erroDe(await chamar("listarContasAReceber", { cliente: "ZZ-MCP Homonimo" }, sem("dado.pessoalDoCliente"))) ?? "";
    conferir("sem dado pessoal, dois com o mesmo nome: a recusa nao pede CPF", [/Mais de um cliente/.test(homonimo), /CPF|CNPJ/.test(homonimo), /nome completo ou use a tela/.test(homonimo)], [true, false, true]);
    conferir("com dado pessoal continua pedindo o CPF/CNPJ", /Informe o CPF\/CNPJ/.test(erroDe(await chamar("listarContasAReceber", { cliente: "ZZ-MCP Homonimo" })) ?? ""), true);

    // ---- Descricao e forma: so na conta digitada
    const [crEdita] = lerJson(await chamar("criarContaAReceber", { nome: "ZZ-MCP Edita", descricao: "antes", valor: 50, primeiroVencimento: "2027-05-10", confirmo: true })).codigos ?? [];
    const editadaTexto = lerJson(await chamar("editarContaAReceber", { conta: crEdita, descricao: "depois", forma: "Pix", confirmo: true }));
    conferir("editarContaAReceber muda descricao e forma da digitada", [editadaTexto.depois, (await prisma.contaFinanceira.findFirst({ where: { nomeDaPessoa: "ZZ-MCP Edita" }, select: { descricao: true, forma: true } }))], [{ descricao: "depois", forma: "Pix" }, { descricao: "depois", forma: "Pix" }]);
    conferir(
      "editarContaAReceber: descricao e forma da conta de venda sao recusadas",
      [/vêm da venda/.test(erroDe(await chamar("editarContaAReceber", { conta: cr(doML), descricao: "x" })) ?? ""), /vêm da venda/.test(erroDe(await chamar("editarContaAReceber", { conta: cr(doML), forma: "Pix" })) ?? "")],
      [true, true],
    );

    // ---- O valor novo que quita ou reabre
    await chamar("receberConta", { conta: crEdita, valor: 20, faltaVista: 50, confirmo: true });
    const fecha = lerJson(await chamar("editarContaAReceber", { conta: crEdita, valor: 20 }));
    conferir("a previa da edicao avisa que o valor novo quita a conta", [fecha.situacaoDepois, /quitada/.test(fecha.aviso ?? "")], ["Recebida", true]);
    await chamar("editarContaAReceber", { conta: crEdita, valor: 20, confirmo: true });
    const reabre = lerJson(await chamar("editarContaAReceber", { conta: crEdita, valor: 60 }));
    conferir("a previa da edicao avisa que o valor novo reabre a conta", [reabre.situacaoDepois, reabre.aviso?.includes("reabre"), reabre.aviso?.includes("R$40,00")], ["Parcial", true, true]);
    conferir("valor novo que nao muda a situacao nao traz o aviso", lerJson(await chamar("editarContaAReceber", { conta: crEdita, observacoes: "zz" })).situacaoDepois, undefined);

    // ---- O filtro de cliente por CPF sem o dado pessoal
    const semPessoal = sem("dado.pessoalDoCliente");
    const porCpf = await chamar("listarContasAReceber", { cliente: CPF_FIN }, semPessoal);
    conferir("sem dado pessoal, o CPF nao filtra nem revela de quem e", [porCpf?.isError, /Devedora/.test(porCpf?.content?.[0]?.text ?? "")], [true, false]);
    conferir("sem dado pessoal, o nome filtra", lerJson(await chamar("listarContasAReceber", { cliente: "ZZ-MCP Devedora", situacao: "todas" }, semPessoal)).total, 2);
    conferir("sem dado pessoal, o CPF tambem nao serve para criar", Boolean(erroDe(await chamar("criarContaAReceber", { cliente: CPF_FIN, valor: 1, primeiroVencimento: "2027-05-10" }, semPessoal))), true);

    // ---- Configuracao
    const configDeAntes = await prisma.configFinanceira.findUnique({ where: { id: "financeiro" } });
    try {
      await prisma.configFinanceira.update({ where: { id: "financeiro" }, data: { telegramHora: 8, repasseLI: { pix: 1 }, desde: new Date("2026-12-01T00:00:00Z") } });
      const lerConfig = async () => lerJson(await chamar("lerConfiguracaoDoFinanceiro", {}));
      const inicial = await lerConfig();
      conferir("lerConfiguracaoDoFinanceiro", [inicial.telegramHora, inicial.repasseDaLojaIntegrada, inicial.desde, inicial.contasBancarias?.find((c) => c.nome === "Caixa")], [8, { pix: 1 }, "2026-12-01", { nome: "Caixa", ativa: true }]);
      const mudanca = { telegramHora: 9, repasseDaLojaIntegrada: [{ forma: "Cartao_Credito", dias: 30 }], contasBancarias: [{ nome: "ZZ-MCP Banco" }] };
      const previaConfig = lerJson(await chamar("configurarFinanceiro", mudanca));
      conferir(
        "configurarFinanceiro sem confirmo: antes e depois, nada grava",
        [previaConfig.previa, previaConfig.antes, previaConfig.depois, await lerConfig().then((c) => c.telegramHora), await prisma.contaBancaria.count({ where: { nome: "ZZ-MCP Banco" } })],
        [true, { telegramHora: 8, repasseDaLojaIntegrada: { pix: 1 }, contasBancarias: [null] }, { telegramHora: 9, repasseDaLojaIntegrada: { pix: 1, cartao_credito: 30 }, contasBancarias: [{ nome: "ZZ-MCP Banco", ativa: true }] }, 8, 0],
      );
      conferir("configurarFinanceiro sem editar a tela recusa", /Este login não pode/.test(erroDe(await chamar("configurarFinanceiro", mudanca, quem((r, nivel) => !(r === "tela.financeiro.receber" && nivel === "editar")))) ?? ""), true);
      await chamar("configurarFinanceiro", { ...mudanca, confirmo: true });
      const gravada = await lerConfig();
      conferir("configurarFinanceiro confirmado grava", [gravada.telegramHora, gravada.repasseDaLojaIntegrada, gravada.desde, gravada.contasBancarias?.some((c) => c.nome === "ZZ-MCP Banco")], [9, { pix: 1, cartao_credito: 30 }, "2026-12-01", true]);
      const recusaDe = async (argumentos) => erroDe(await chamar("configurarFinanceiro", argumentos)) ?? "";
      conferir(
        "configurarFinanceiro recusa na previa o que a gravacao recusaria",
        [
          /0 a 23/.test(await recusaDe({ telegramHora: 24 })),
          /0 a 60/.test(await recusaDe({ repasseDaLojaIntegrada: [{ forma: "pix", dias: 90 }] })),
          /Já existe uma conta bancária/.test(await recusaDe({ contasBancarias: [{ nome: "nubank" }] })),
          /Já existe uma conta bancária/.test(await recusaDe({ contasBancarias: [{ nome: "ZZ-MCP Um" }, { nome: "zz-mcp um" }] })),
          /não pode ser desativada/.test(await recusaDe({ contasBancarias: [{ conta: "Mercado Pago", ativa: false }] })),
          /não encontrada.*Banrisul/.test(await recusaDe({ contasBancarias: [{ conta: "ZZ-MCP Nada", ativa: false }] })),
          /Nada a mudar/.test(await recusaDe({ telegramHora: 9 })),
        ],
        [true, true, true, true, true, true, true],
      );
      await chamar("configurarFinanceiro", { contasBancarias: [{ conta: "zz-mcp banco", nome: "ZZ-MCP Banco 2", ativa: false }], repasseDaLojaIntegrada: [{ forma: "pix", dias: null }], confirmo: true });
      const depois = await lerConfig();
      conferir("configurarFinanceiro renomeia, desativa e tira uma forma do repasse", [depois.contasBancarias?.find((c) => c.nome === "ZZ-MCP Banco 2"), depois.repasseDaLojaIntegrada], [{ nome: "ZZ-MCP Banco 2", ativa: false }, { cartao_credito: 30 }]);
      // Uma falha na segunda gravacao (corrida): a resposta diz o que ja entrou.
      const criarBancaria = prisma.contaBancaria.create;
      prisma.contaBancaria.create = () => Promise.reject(Object.assign(new Error("zz"), { code: "P2002" }));
      try {
        const parcialmente = erroDe(await chamar("configurarFinanceiro", { telegramHora: 10, contasBancarias: [{ nome: "ZZ-MCP Falha" }], confirmo: true })) ?? "";
        conferir("configurarFinanceiro diz o que ja ficou salvo quando uma conta falha", [/Já existe uma conta bancária/.test(parcialmente), /Já ficou salvo: a hora do aviso/.test(parcialmente), (await lerConfig()).telegramHora], [true, true, 10]);
      } finally {
        prisma.contaBancaria.create = criarBancaria;
      }
    } finally {
      const { repasseLI, telegramHora, desde } = configDeAntes;
      await prisma.configFinanceira.update({ where: { id: "financeiro" }, data: { repasseLI, telegramHora, desde } });
    }
    conferir("resumo das contas na Revisao do dia", [resumoDaChamada("receberConta", { conta: "CR-0001", confirmo: true }), resumoDaChamada("criarContaAReceber", { nome: "ZZ", valor: 10 })], ["contas a receber: recebimento da CR-0001 (gravou)", "contas a receber: nova conta de ZZ (prévia)"]);
  }

  // -------------------------------------------------------------------------
  // Contas a pagar (25/12/2026): as 12 ferramentas, com o acesso da tela; as que gravam em dois passos.
  // -------------------------------------------------------------------------
  {
    console.log("\nContas a pagar");
    const { resumoDaChamada } = await import("../src/lib/mcp/consultas.js");
    const { INSTRUCOES, responderMcp } = await import("../src/lib/mcp/servidor.js");
    let id = 12000;
    const quem = (pode) => ({ login: "zz-mcp-pagar", clienteId: null, clienteNome: "Claude", escopos: ["consultar"], familia: "zz-mcp-familia", expiraEm: new Date(Date.now() + 3600e3), administrador: false, pode });
    const tudo = quem(() => true);
    const sem = (...recursos) => quem((recurso) => !recursos.includes(recurso));
    const semNivel = (tela, nivelNegado) => quem((recurso, nivel) => !(recurso === tela && nivel === nivelNegado));
    const chamar = async (nome, argumentos, autenticacao = tudo) =>
      (await lerRespostaMcp(await responderMcp(pedidoMcp("tools/call", { name: nome, arguments: argumentos }, { id: id++ }), autenticacao)))?.result ?? null;
    const lerJson = (resultado) => {
      try {
        return JSON.parse(resultado?.content?.[0]?.text || "{}");
      } catch {
        return {};
      }
    };
    const pedir = async (...argumentos) => lerJson(await chamar(...argumentos));
    const recusaDe = async (...argumentos) => {
      const resultado = await chamar(...argumentos);
      return resultado?.isError ? resultado.content?.[0]?.text ?? "" : "";
    };
    const NAO_PODE = /Este login não pode/;
    const hoje = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
    const cp = (conta) => `CP-${String(conta?.numero).padStart(4, "0")}`;
    const pagamentos = (contaId) => prisma.pagamentoDeContaAPagar.count({ where: { contaId } });
    const atividadesDe = (acao, resultado = "ok") => prisma.atividade.findMany({ where: { login: "zz-mcp-pagar", acao: `mcp.${acao}`, resultado }, orderBy: { quando: "asc" } });

    const lista = (await lerRespostaMcp(await responderMcp(pedidoMcp("tools/list", {}, { id: id++ }), tudo)))?.result?.tools ?? [];
    const daLista = (nome) => lista.find((ferramenta) => ferramenta.name === nome);
    conferir("a pagar: as 5 leituras sao so leitura", A_PAGAR_LEITURA.map((nome) => daLista(nome)?.annotations?.readOnlyHint), [true, true, true, true, true]);
    conferir("a pagar: as 10 que gravam tem confirmo e nao sao so leitura", A_PAGAR_ESCRITA.filter((nome) => daLista(nome)?.annotations?.readOnlyHint !== false || !daLista(nome)?.inputSchema?.properties?.confirmo), []);
    conferir("a pagar: pagar diz que so registra, na descricao e nas instrucoes", [...["pagarConta", "pagarContas"].map((nome) => /só registra/.test(daLista(nome)?.description ?? "")), /Contas a pagar[^"]*só registra/.test(INSTRUCOES)], [true, true, true]);

    const todasAsChamadas = [
      ["impostoDoMes", { mes: "2019-03" }],
      ["resumoDasContasAPagar", {}],
      ["listarContasAPagar", {}],
      ["lerContaAPagar", { conta: "CP-0001" }],
      ["lerConfiguracaoDoAPagar", {}],
      ["criarContaAPagar", { nome: "ZZ-MCP X", categoria: "Outras", valor: 1, primeiroVencimento: "2027-01-10" }],
      ["editarContaAPagar", { conta: "CP-0001", observacoes: "x" }],
      ["pagarConta", { conta: "CP-0001" }],
      ["pagarContas", { contas: ["CP-0001"] }],
      ["desfazerPagamento", { pagamento: "x" }],
      ["cancelarContaAPagar", { conta: "CP-0001", motivo: "teste" }],
      ["reabrirContaAPagar", { conta: "CP-0001" }],
      ["configurarContasAPagar", { desde: "2026-12-01" }],
      ["salvarContaFixa", { nome: "ZZ-MCP X", credor: "ZZ-MCP X", categoria: "Outras", dia: 5, valor: 1 }],
      ["ajustarFatura", { acao: "tirar", conta: "CP-0001" }],
    ];
    const quePassam = async (autenticacao) => {
      const passaram = [];
      for (const [nome, argumentos] of todasAsChamadas) if (!NAO_PODE.test(await recusaDe(nome, argumentos, autenticacao))) passaram.push(nome);
      return passaram;
    };
    conferir("a pagar: sem dado.financeiro as 15 recusam", await quePassam(sem("dado.financeiro")), []);
    conferir("a pagar: sem a tela as 15 recusam", await quePassam(sem("tela.financeiro.pagar")), []);
    const DO_RECEBER = ["dado.financeiro", "tela.financeiro.receber", "acao.financeiro.baixar", "tela.compras.pedidos", "dado.custo"];
    conferir("a pagar: os acessos do receber nao dao nenhuma", await quePassam(quem((recurso) => DO_RECEBER.includes(recurso))), []);
    conferir("a pagar: so ver abre as 5 leituras", await quePassam(quem((recurso, nivel) => nivel === "ver" && recurso !== "acao.financeiro.pagar")), A_PAGAR_LEITURA);
    conferir("a pagar: sem a acao de pagar, as 3 do pagamento recusam", (await quePassam(sem("acao.financeiro.pagar"))).filter((nome) => /^pagar|^desfazer/.test(nome)), []);
    conferir("a pagar: sem excluir, cancelar e reabrir recusam", todasAsChamadas.length - (await quePassam(semNivel("tela.financeiro.pagar", "excluir"))).length, 2);

    // A nota de retorno (26/12/2026) e o desconto dela no imposto do mes. 2018: nenhuma venda de verdade entra na soma.
    await prisma.pedidoDeVenda.deleteMany({ where: { id: "ZZ-MCP-RET-1" } });
    await prisma.pedidoDeVenda.create({ data: { id: "ZZ-MCP-RET-1", origem: "BLING", canal: "BLING", idExterno: "ZZ-MCP-RET-1", numero: "ZZ-MCP-RET-1", dataDaVenda: new Date("2018-05-05T15:00:00Z"), atualizadoNaOrigemEm: new Date("2018-05-05T15:00:00Z"), status: "ENTREGUE", statusDaOrigem: "x", enderecoDeEntrega: {}, pagamento: {}, envio: {}, historico: [], totalProdutos: 200, desconto: 0, freteCobrado: 0, total: 200, nf: { status: "autorizada", numero: "9", valor: 200, emitidaEm: "2018-05-06T15:00:00.000Z" } } });
    const retorno = (dados) => pedir("registrarNotaDeRetorno", { pedido: "ZZ-MCP-RET-1", ...dados });
    const gravada = async () => {
      const nota = await prisma.notaDeRetorno.findUnique({ where: { pedidoId: "ZZ-MCP-RET-1" } });
      return nota && [nota.numero, nota.valor && Number(nota.valor)];
    };
    conferir("nota de retorno sem confirmo: a previa traz o valor da venda e nada grava", [(await retorno({ numeroDaNota: "10", data: "2018-06-02" })).vaiFicar?.valor, await gravada()], [200, null]);
    conferir("nota de retorno sem o acesso recusa", (await chamar("registrarNotaDeRetorno", { pedido: "ZZ-MCP-RET-1", confirmo: true }, sem("acao.pedidos.marcarNotaDeDevolucao")))?.isError, true);
    conferir("sem numero e com confirmo: falta a nota", [(await retorno({ confirmo: true })).gravado, await gravada()], [true, [null, null]]);
    await retorno({ numeroDaNota: "10", data: "2018-05-20", valor: 50, confirmo: true });
    const maio = await pedir("impostoDoMes", { mes: "2018-05" });
    conferir("imposto do mes: vendas menos retornos, 6%", [maio.notasDeVenda, maio.notasDeRetorno, maio.base, maio.impostoTexto, maio.retornos?.length], [200, 50, 150, "R$9,00", 1]);
    conferir("desfazer volta a faltar a nota", [(await retorno({ desfazer: true, confirmo: true })).gravado, await gravada()], [true, [null, null]]);
    await prisma.pedidoDeVenda.delete({ where: { id: "ZZ-MCP-RET-1" } });

    // ---- Criar
    const fornecedor = await prisma.fornecedor.create({ data: { nome: "ZZ-MCP Fornecedor Pagar", cnpj: "11.222.333/0001-81", prazosDePagamento: [28, 35], formaDePagamentoPadrao: "BOLETO" } });
    const nova = { fornecedor: fornecedor.nome, categoria: "outras", descricao: "ZZ aluguel", valor: 100.01, parcelas: 2, primeiroVencimento: "2027-01-10", forma: "Boleto", documento: "BOL-88" };
    const contasDe = (nome) => prisma.contaAPagar.findMany({ where: { nomeDoCredor: nome }, orderBy: { numero: "asc" } });
    const previaNova = await pedir("criarContaAPagar", nova);
    conferir(
      "criarContaAPagar sem confirmo: a previa lista as 2 parcelas e nada grava",
      [previaNova.previa, previaNova.parcelas?.map((p) => [p.parcela, p.valor, p.vencimento]), previaNova.totalTexto, previaNova.credor, previaNova.categoria, (await contasDe(fornecedor.nome)).length],
      [true, [["1/2", 50, "2027-01-10"], ["2/2", 50.01, "2027-02-10"]], "R$100,01", fornecedor.nome, "Outras", 0],
    );
    conferir(
      "criarContaAPagar recusa ja na previa o que a gravacao recusaria",
      [
        /fornecedor ou o nome/.test(await recusaDe("criarContaAPagar", { ...nova, fornecedor: undefined })),
        /não os dois/.test(await recusaDe("criarContaAPagar", { ...nova, nome: "ZZ-MCP" })),
        /Categoria "ZZ nada" não encontrada.*Outras/.test(await recusaDe("criarContaAPagar", { ...nova, categoria: "ZZ nada" })),
        /1 a 60/.test(await recusaDe("criarContaAPagar", { ...nova, parcelas: 61 })),
        /PC-999999 não encontrado/.test(await recusaDe("criarContaAPagar", { ...nova, pedido: "PC-999999" })),
        /Este login não pode ligar/.test(await recusaDe("criarContaAPagar", { ...nova, pedido: "PC-999999" }, sem("tela.compras.pedidos"))),
      ],
      [true, true, true, true, true, true],
    );
    const semCadastro = await recusaDe("criarContaAPagar", { ...nova, fornecedor: "11.222.333/0001-81" }, sem("tela.cadastros.fornecedores"));
    conferir("sem ver o cadastro, o CNPJ nao diz de quem e", [/pelo nome/.test(semCadastro), semCadastro.includes("ZZ-MCP")], [true, false]);
    const criada = await pedir("criarContaAPagar", { ...nova, confirmo: true });
    const [c1, c2] = await contasDe(fornecedor.nome);
    conferir("criarContaAPagar confirmada cria as 2", [criada.gravado, criada.codigos, c1?.criadoPor, c1?.documento, c1?.categoriaId, c1?.fornecedorId === fornecedor.id], [true, [cp(c1), cp(c2)], "zz-mcp-pagar", "BOL-88", "outras", true]);
    conferir("criarContaAPagar vira UMA linha com a marca das contas (a previa nao)", (await atividadesDe("criarContaAPagar")).map((linha) => linha.relacionados), [[`conta:${cp(c1)}`, `conta:${cp(c2)}`]]);

    // ---- Ler e listar
    const semPagar = sem("acao.financeiro.pagar");
    conferir("listarContasAPagar sem a acao de pagar funciona", (await pedir("listarContasAPagar", { busca: "ZZ-MCP Fornecedor" }, semPagar)).total, 2);
    const filtros = [{ fornecedor: fornecedor.nome }, { fornecedor: fornecedor.nome, categoria: "Outras" }, { fornecedor: fornecedor.nome, categoria: "Frete de envio" }, { fornecedor: fornecedor.nome, situacao: "pagas" }, { fornecedor: fornecedor.nome, ate: "2027-01-31" }, { fornecedor: fornecedor.nome, origem: "fornecedores" }, { busca: cp(c2) }];
    const totais = [];
    for (const filtro of filtros) totais.push((await pedir("listarContasAPagar", filtro)).total);
    conferir("listarContasAPagar: credor, categoria, situacao, periodo, origem e codigo", totais, [2, 2, 0, 0, 1, 0, 1]);
    conferir("listarContasAPagar recusa data torta", /Data inválida/.test(await recusaDe("listarContasAPagar", { de: "10/01/2027" })), true);
    const lida = await pedir("lerContaAPagar", { conta: `cp ${c1.numero}` });
    conferir("lerContaAPagar", [lida.conta, lida.credor, lida.categoria, lida.parcela, lida.faltaTexto, lida.numeroDoDocumento, lida.pagamentos, lida.anexos, lida.seDesfizer, JSON.stringify(lida).includes("11.222.333")], [cp(c1), fornecedor.nome, "Outras", "1/2", "R$50,00", "BOL-88", [], [], null, false]);
    conferir("lerContaAPagar que nao existe", /Conta CP-999999 não encontrada/.test(await recusaDe("lerContaAPagar", { conta: "CP-999999" })), true);
    const topo = await pedir("resumoDasContasAPagar", {});
    conferir("resumoDasContasAPagar conta as que pedem atencao, sem valor", [typeof topo.pedemAtencao?.n, Object.keys(topo.pedemAtencao ?? {})], ["number", ["n"]]);
    conferir("a pagar: as instrucoes so aceitam pagamento ja feito", [/já fez ou vai fazer/.test(INSTRUCOES), /pagamento futuro não se registra/.test(INSTRUCOES)], [false, true]);
    conferir("resumoDasContasAPagar traz os cinco numeros", ["atrasadas", "venceHoje", "proximos7Dias", "aPagar", "pagoNoMes"].filter((chave) => typeof topo[chave]?.n !== "number" || !topo[chave]?.valorTexto), []);

    // ---- Pagar
    conferir("pagarConta sem a acao de pagar recusa", NAO_PODE.test(await recusaDe("pagarConta", { conta: cp(c1) }, semPagar)), true);
    const pagamento = { conta: cp(c1), juros: 2, desconto: 5, contaBancaria: "nubank" };
    const previaPaga = await pedir("pagarConta", pagamento);
    conferir(
      "pagarConta sem confirmo: a previa diz o que sai do banco e nada grava",
      [previaPaga.previa, previaPaga.faltaVista, previaPaga.valor, previaPaga.saiDoBanco, /Sai do banco: R\$47,00/.test(previaPaga.registro), /só registra/.test(previaPaga.registro), previaPaga.data, previaPaga.contaBancaria, previaPaga.forma, previaPaga.faltaDepois, await pagamentos(c1.id)],
      [true, 50, 50, 47, true, true, hoje, "Nubank", "Boleto", 0, 0],
    );
    conferir(
      "pagarConta recusa na previa o que a gravacao recusaria",
      [
        /passa do que falta/.test(await recusaDe("pagarConta", { ...pagamento, valor: 60 })),
        /futuro/.test(await recusaDe("pagarConta", { ...pagamento, data: "2099-01-01" })),
        /desconto não pode passar/.test(await recusaDe("pagarConta", { ...pagamento, desconto: 51 })),
        /não encontrada.*Nubank/.test(await recusaDe("pagarConta", { ...pagamento, contaBancaria: "Itau" })),
        /já foi confirmado/.test(await recusaDe("pagarConta", { ...pagamento, valorConfirmado: 50 })),
      ],
      [true, true, true, true, true],
    );
    conferir("pagarConta confirmada sem faltaVista recusa", /faltaVista/.test(await recusaDe("pagarConta", { ...pagamento, confirmo: true })), true);
    conferir("pagarConta com faltaVista errada recusa e manda conferir", [/A conta mudou: falta R\$50,00\..*lerContaAPagar/.test(await recusaDe("pagarConta", { ...pagamento, faltaVista: 40, confirmo: true })), await pagamentos(c1.id)], [true, 0]);
    const paga = await pedir("pagarConta", { ...pagamento, faltaVista: 50, confirmo: true });
    const doBanco = await prisma.pagamentoDeContaAPagar.findFirst({ where: { contaId: c1.id } });
    conferir("pagarConta confirmada grava", [paga.gravado, paga.falta, paga.situacao, Number(doBanco?.valor), Number(doBanco?.valorEmReais), doBanco?.criadoPor], [true, 0, "Paga", 50, 47, "zz-mcp-pagar"]);
    conferir("pagarConta vira UMA linha mcp.pagarConta com a marca da conta", (await atividadesDe("pagarConta")).map((linha) => linha.relacionados), [[`conta:${cp(c1)}`]]);
    conferir("a recusa tambem leva a marca da conta", (await atividadesDe("pagarConta", "recusado")).at(-1)?.relacionados, [`conta:${cp(c1)}`]);
    conferir("a que ja esta paga recusa na previa", await recusaDe("pagarConta", { conta: cp(c1) }), "A conta já está paga.");

    // ---- Valor a confirmar
    const estimada = await prisma.contaAPagar.create({ data: { origem: "MANUAL", nomeDoCredor: "ZZ-MCP Estimada", categoriaId: "outras", valor: 100, valorAConfirmar: true, vencimento: new Date("2027-01-10T00:00:00Z"), vencimentoOriginal: new Date("2027-01-10T00:00:00Z"), criadoPor: "zz-mcp-pagar" } });
    conferir("conta a confirmar sem valorConfirmado recusa na previa", /Confirme o valor da conta/.test(await recusaDe("pagarConta", { conta: cp(estimada) })), true);
    const previaEstimada = await pedir("pagarConta", { conta: cp(estimada), valorConfirmado: 120.5 });
    conferir("a previa paga o valor confirmado e a faltaVista e a de antes", [previaEstimada.valor, previaEstimada.faltaVista, previaEstimada.faltaDepois, previaEstimada.valorConfirmado], [120.5, 100, 0, 120.5]);
    const pagaEstimada = await pedir("pagarConta", { conta: cp(estimada), valorConfirmado: 120.5, faltaVista: previaEstimada.faltaVista, confirmo: true });
    conferir("o valor confirmado vira o da conta", [pagaEstimada.valor, pagaEstimada.situacao, Number((await prisma.contaAPagar.findUnique({ where: { id: estimada.id } })).valor)], [120.5, "Paga", 120.5]);

    // ---- Desfazer
    const desfazer = { pagamento: doBanco.id };
    const previaDesfazer = await pedir("desfazerPagamento", desfazer);
    conferir("desfazerPagamento sem confirmo diz o que acontece e nada muda", [previaDesfazer.previa, previaDesfazer.efeito, previaDesfazer.valor, (await prisma.pagamentoDeContaAPagar.findUnique({ where: { id: doBanco.id } })).desfeitoEm], [true, "A conta volta a dever R$50,00.", 50, null]);
    const desfeito = await pedir("desfazerPagamento", { ...desfazer, confirmo: true });
    conferir("desfazerPagamento confirmado", [desfeito.gravado, desfeito.falta, (await atividadesDe("desfazerPagamento")).map((linha) => linha.relacionados)], [true, 50, [[`conta:${cp(c1)}`]]]);
    conferir("desfazer de novo recusa na previa", /já foi desfeito/.test(await recusaDe("desfazerPagamento", desfazer)), true);

    // ---- Lote
    const lote = [cp(c1), cp(c2), cp(estimada), "CP-999999"];
    const previaLote = await pedir("pagarContas", { contas: [...lote, String(c1.numero)], contaBancaria: "caixa" });
    conferir(
      "pagarContas sem confirmo: cada uma, o total e as que nao podem",
      [previaLote.previa, previaLote.contas?.map((c) => [c.conta, c.falta]), previaLote.totalTexto, previaLote.naoPodem, /Sai do banco: R\$100,01.*só registra/.test(previaLote.registro), await pagamentos(c2.id)],
      [true, [[cp(c1), 50], [cp(c2), 50.01]], "R$100,01", [{ conta: cp(estimada), erro: "A conta já está paga." }, { conta: "CP-999999", erro: "Conta CP-999999 não encontrada." }], true, 0],
    );
    conferir("pagarContas sem nenhuma que possa recusa na previa", /já está paga/.test(await recusaDe("pagarContas", { contas: [cp(estimada)] })), true);
    conferir("pagarContas confirmada sem faltasVistas recusa", /faltasVistas/.test(await recusaDe("pagarContas", { contas: lote, confirmo: true })), true);
    const emLote = await pedir("pagarContas", { contas: lote, faltasVistas: [previaLote.faltasVistas[0], { conta: cp(c2), valor: 12 }], confirmo: true });
    conferir("pagarContas confirmada separa pagas e recusadas", [emLote.gravado, emLote.pagas?.map((c) => [c.conta, c.valor]), emLote.totalTexto, /A conta mudou/.test(emLote.recusadas?.find((c) => c.conta === cp(c2))?.erro), await pagamentos(c2.id)], [true, [[cp(c1), 50]], "R$50,00", true, 0]);
    conferir("pagarContas vira linha com a marca das contas", (await atividadesDe("pagarContas"))[0]?.relacionados, [cp(c1), cp(c2), cp(estimada)].map((codigo) => `conta:${codigo}`));

    // ---- Editar
    const previaEdita = await pedir("editarContaAPagar", { conta: cp(c2), valor: 80, categoria: "frete de envio" });
    conferir("editarContaAPagar sem confirmo: antes e depois, nada grava", [previaEdita.previa, previaEdita.antes, previaEdita.depois, Number((await contasDe(fornecedor.nome))[1].valor)], [true, { categoria: "Outras", valor: 50.01 }, { categoria: "Frete de envio", valor: 80 }, 50.01]);
    conferir(
      "editarContaAPagar recusa na previa",
      [/Nada a mudar/.test(await recusaDe("editarContaAPagar", { conta: cp(c2) })), /já está assim/.test(await recusaDe("editarContaAPagar", { conta: cp(c2), valor: 50.01 })), /menor que o já pago/.test(await recusaDe("editarContaAPagar", { conta: cp(c1), valor: 10 }))],
      [true, true, true],
    );
    conferir("a previa avisa que o valor novo reabre a paga", [(await pedir("editarContaAPagar", { conta: cp(c1), valor: 70 })).situacaoDepois, /R\$20,00/.test((await pedir("editarContaAPagar", { conta: cp(c1), valor: 70 })).aviso)], ["Parcial", true]);
    await pedir("editarContaAPagar", { conta: cp(c2), valor: 80, categoria: "frete de envio", confirmo: true });
    const editada = (await contasDe(fornecedor.nome))[1];
    conferir("editarContaAPagar confirmada grava", [Number(editada.valor), editada.categoriaId], [80, "frete"]);

    // ---- Cancelar e reabrir
    conferir("cancelarContaAPagar recusa sem motivo e a que tem pagamento", [/motivo/.test(await recusaDe("cancelarContaAPagar", { conta: cp(c2) })), /Desfaça os pagamentos/.test(await recusaDe("cancelarContaAPagar", { conta: cp(c1), motivo: "engano" }))], [true, true]);
    conferir("reabrir a que nao esta cancelada recusa na previa", /não está cancelada/.test(await recusaDe("reabrirContaAPagar", { conta: cp(c2) })), true);
    const statusDe = async (contaId) => (await prisma.contaAPagar.findUnique({ where: { id: contaId } })).status;
    const previaCancela = await pedir("cancelarContaAPagar", { conta: cp(c2), motivo: "engano" });
    conferir("cancelarContaAPagar sem confirmo nao grava", [previaCancela.previa, previaCancela.motivo, await statusDe(c2.id)], [true, "engano", "ABERTA"]);
    conferir("cancelarContaAPagar confirmada", [(await pedir("cancelarContaAPagar", { conta: cp(c2), motivo: "engano", confirmo: true })).situacao, await statusDe(c2.id)], ["Cancelada", "CANCELADA"]);
    const previaReabre = await pedir("reabrirContaAPagar", { conta: cp(c2) });
    conferir("reabrirContaAPagar sem confirmo nao grava", [previaReabre.previa, previaReabre.valor, previaReabre.situacaoDepois, previaReabre.motivoDoCancelamento, await statusDe(c2.id)], [true, 80, "A vencer", "engano", "CANCELADA"]);
    conferir("reabrirContaAPagar confirmada", [(await pedir("reabrirContaAPagar", { conta: cp(c2), confirmo: true })).situacao, await statusDe(c2.id), (await atividadesDe("reabrirContaAPagar")).length], ["A vencer", "ABERTA", 1]);

    // ---- Dado pessoal: mascarado na resposta, gravado como digitado; a mascara nao volta
    const PESSOAL = "ligar (54) 98899-0008, fulano@exemplo.com, CPF 529.982.247-25";
    const vazou = [];
    const semVazar = async (nome, argumentos) => {
      const resultado = await chamar(nome, argumentos);
      if (resultado?.isError || /98899-0008|fulano@exemplo|529\.982\.247/.test(resultado?.content?.[0]?.text ?? "")) vazou.push(nome);
      return lerJson(resultado);
    };
    const comTexto = { nome: "ZZ-MCP Texto Pagar", categoria: "Outras", descricao: PESSOAL, observacoes: PESSOAL, valor: 50, primeiroVencimento: "2027-05-10" };
    await semVazar("criarContaAPagar", comTexto);
    const [codigoTexto] = (await semVazar("criarContaAPagar", { ...comTexto, confirmo: true })).codigos ?? [];
    const [texto] = await contasDe("ZZ-MCP Texto Pagar");
    await prisma.anexoDeContaAPagar.create({ data: { contaId: texto.id, tipo: "BOLETO", nomeOriginal: "fulano@exemplo.com.pdf", arquivo: `${"1".repeat(32)}.pdf`, enviadoPor: "zz-mcp-pagar" } });
    await semVazar("pagarConta", { conta: codigoTexto, valor: 20, observacao: PESSOAL });
    await semVazar("pagarConta", { conta: codigoTexto, valor: 20, observacao: PESSOAL, faltaVista: 50, confirmo: true });
    await semVazar("pagarContas", { contas: [codigoTexto], observacao: PESSOAL });
    const lidaTexto = await semVazar("lerContaAPagar", { conta: codigoTexto });
    conferir("o anexo sai com tipo, nome e data, sem o arquivo", [lidaTexto.anexos?.map((anexo) => Object.keys(anexo)), lidaTexto.anexos?.[0]?.tipo], [[["tipo", "nome", "enviadoEm"]], "BOLETO"]);
    await semVazar("listarContasAPagar", { busca: codigoTexto });
    await semVazar("editarContaAPagar", { conta: codigoTexto, observacoes: "outra" });
    await semVazar("desfazerPagamento", { pagamento: lidaTexto.pagamentos?.[0]?.id, confirmo: true });
    await semVazar("cancelarContaAPagar", { conta: codigoTexto, motivo: PESSOAL });
    await semVazar("cancelarContaAPagar", { conta: codigoTexto, motivo: PESSOAL, confirmo: true });
    await semVazar("reabrirContaAPagar", { conta: codigoTexto });
    conferir("a pagar: nenhuma resposta leva telefone, e-mail ou CPF do texto livre", vazou, []);
    conferir("a pagar: o texto fica gravado como digitado", [texto.observacoes, texto.descricao], [PESSOAL, PESSOAL]);
    const mascarado = lidaTexto.observacoes;
    const aceitas = [];
    for (const [nome, argumentos] of [
      ["criarContaAPagar", { ...comTexto, descricao: "x", observacoes: mascarado }],
      ["criarContaAPagar", { ...comTexto, observacoes: "x", descricao: mascarado }],
      ["editarContaAPagar", { conta: cp(c2), observacoes: mascarado }],
      ["pagarConta", { conta: cp(c2), observacao: mascarado, faltaVista: 80 }],
      ["pagarContas", { contas: [cp(c2)], observacao: mascarado, faltasVistas: [{ conta: cp(c2), valor: 80 }] }],
      ["cancelarContaAPagar", { conta: cp(c2), motivo: mascarado }],
    ]) for (const confirmo of [false, true]) if (!/O texto traz um dado escondido/.test(await recusaDe(nome, { ...argumentos, confirmo }))) aceitas.push([nome, confirmo]);
    conferir("a pagar: texto com a mascara e recusado nos dois passos", aceitas, []);

    // ---- Configuracao, parcelas do pedido e as contas dele
    const configDeAntes = await prisma.configDeContasAPagar.findUnique({ where: { id: "pagar" } });
    try {
      await prisma.configDeContasAPagar.upsert({ where: { id: "pagar" }, create: { id: "pagar" }, update: { desde: null } });
      const mudanca = { desde: "2026-01-01", categorias: [{ nome: "ZZ-MCP Categoria" }] };
      const previaConfig = await pedir("configurarContasAPagar", mudanca);
      const lerConfig = () => pedir("lerConfiguracaoDoAPagar", {});
      conferir("a previa do corte diz que as compras dos sites e as contas fixas nascem agora", /compras do AliExpress e do Mercado Livre desde essa data e as contas fixas viram conta agora/.test(previaConfig.aviso ?? ""), true);
      conferir("configurarContasAPagar sem confirmo: antes e depois, nada grava", [previaConfig.previa, previaConfig.antes, previaConfig.depois, (await lerConfig()).desde], [true, { desde: null, categorias: [null] }, { desde: "2026-01-01", categorias: [{ nome: "ZZ-MCP Categoria", ativa: true }] }, null]);
      conferir("configurarContasAPagar sem editar recusa", NAO_PODE.test(await recusaDe("configurarContasAPagar", mudanca, semNivel("tela.financeiro.pagar", "editar"))), true);
      await pedir("configurarContasAPagar", { ...mudanca, confirmo: true });
      const gravada = await lerConfig();
      conferir("configurarContasAPagar grava o corte e a categoria", [gravada.desde, gravada.categorias?.find((c) => c.nome === "ZZ-MCP Categoria"), gravada.contasBancarias?.some((c) => c.nome === "Caixa")], ["2026-01-01", { nome: "ZZ-MCP Categoria", ativa: true }, true]);
      conferir(
        "configurarContasAPagar recusa na previa",
        [
          /data válida/.test(await recusaDe("configurarContasAPagar", { desde: "31/12/2026" })),
          /Já existe uma categoria/.test(await recusaDe("configurarContasAPagar", { categorias: [{ nome: "zz-mcp categoria" }] })),
          /Já existe uma categoria/.test(await recusaDe("configurarContasAPagar", { categorias: [{ nome: "ZZ-MCP A" }, { nome: "zz-mcp a" }] })),
          /contas automáticas/.test(await recusaDe("configurarContasAPagar", { categorias: [{ categoria: "Frete de envio", ativa: false }] })),
          /Nada a mudar/.test(await recusaDe("configurarContasAPagar", { desde: "2026-01-01" })),
        ],
        [true, true, true, true, true],
      );
      await pedir("configurarContasAPagar", { categorias: [{ categoria: "zz-mcp categoria", nome: "ZZ-MCP Categoria 2", ativa: false }], confirmo: true });
      conferir("configurarContasAPagar renomeia e desativa", (await lerConfig()).categorias?.find((c) => c.nome === "ZZ-MCP Categoria 2"), { nome: "ZZ-MCP Categoria 2", ativa: false });
      conferir("categoria desativada nao recebe conta nova", /desativada/.test(await recusaDe("criarContaAPagar", { ...nova, categoria: "ZZ-MCP Categoria 2" })), true);

      await prisma.produto.create({ data: { sku: "ZZ-MCP-PAGAR", tituloBase: "ZZ produto do a pagar" } });
      const montar = (mais, autenticacao) => chamar("montarPedidoDeCompra", { fornecedor: fornecedor.nome, itens: [{ sku: "ZZ-MCP-PAGAR", quantidade: 1 }], ...mais }, autenticacao);
      const semCusto = sem("dado.custo");
      const linhasNoBanco = async () => (await prisma.parcelaDoPedidoDeCompra.findMany({ where: { pedido: { fornecedorId: fornecedor.id } }, orderBy: { parcela: "asc" } })).map((l) => [l.dias, l.valor === null ? null : Number(l.valor)]);
      const parcelas = [{ dias: 10, valor: 60 }, { dias: 40 }];
      const montado = lerJson(await montar({ itens: [{ sku: "ZZ-MCP-PAGAR", quantidade: 1, precoUnitario: 100 }], parcelas }));
      const codigo = montado.pedido?.codigo;
      conferir("montarPedidoDeCompra com a lista grava as linhas", [await linhasNoBanco(), montado.pedido?.pagamento?.parcelas, montado.pedido?.parcelas], [[[10, 60], [40, null]], 2, [{ parcela: 1, dias: 10, vencimento: null, valor: 60 }, { parcela: 2, dias: 40, vencimento: null, valor: null }]]);
      const listaSemCusto = await montar({ parcelas }, semCusto);
      conferir("a lista exige ver o custo", [listaSemCusto?.isError, /preço de compra/.test(listaSemCusto?.content?.[0]?.text ?? "")], [true, true]);
      const ignorada = lerJson(await montar({ parcelas: 3 }, semCusto));
      conferir("sem custo a quantidade e ignorada, com aviso sem valores", [ignorada.avisos?.some((a) => /quantidade de parcelas foi ignorada/.test(a)), ignorada.pedido?.parcelas?.map((p) => p.valor), JSON.stringify(ignorada).includes("60"), (await linhasNoBanco()).length], [true, ["[restrito]", "[restrito]"], false, 2]);
      const mesmaQuantidade = lerJson(await montar({ parcelas: 2 }));
      conferir("a mesma quantidade nao avisa nem tira as linhas", [mesmaQuantidade.avisos, (await linhasNoBanco()).length], [[], 2]);
      const trocou = lerJson(await montar({ parcelas: 3 }));
      conferir("outra quantidade tira as linhas e avisa", [trocou.avisos?.some((a) => /parcelas.*saíram/.test(a)), await linhasNoBanco(), trocou.pedido?.pagamento?.parcelas], [true, [], 3]);
      await montar({ parcelas });
      const virouPix = lerJson(await montar({ formaPagamento: "PIX" }));
      conferir("Pix tira as linhas e avisa", [virouPix.avisos?.some((a) => /Pix.*saíram|saíram.*Pix/.test(a)), await linhasNoBanco()], [true, []]);
      await montar({ formaPagamento: "BOLETO", parcelas });
      const naoFecha = lerJson(await montar({ parcelas: [{ dias: 5, valor: 10 }] }));
      conferir("a lista que nao fecha com o total nao grava, com aviso", [naoFecha.avisos, await linhasNoBanco()], [["Os itens entraram, mas o cabeçalho não: As parcelas somam R$10,00 e o pedido, menos a entrada, é R$100,00."], [[10, 60], [40, null]]]);
      await montar({ parcelas: [{ dias: 10, valor: 60 }, { dias: 40, valor: 40 }] });
      const outroTotal = lerJson(await montar({ itens: [{ sku: "ZZ-MCP-PAGAR", quantidade: 1, precoUnitario: 130 }] }));
      conferir("item que muda o total avisa que as parcelas nao fecham mais", outroTotal.avisos, ["As parcelas somam R$100,00 e o pedido, menos a entrada, é R$130,00."]);
      await montar({ itens: [{ sku: "ZZ-MCP-PAGAR", quantidade: 1, precoUnitario: 100 }] });
      const vazia = lerJson(await montar({ parcelas: [] }));
      conferir("a lista vazia limpa sem aviso", [vazia.avisos, await linhasNoBanco()], [[], []]);
      await montar({ parcelas });
      const enviado = await pedir("mudarSituacaoDoPedidoDeCompra", { pedido: codigo, para: "ENVIADO" });
      const lidoPedido = await pedir("lerPedidoDeCompra", { pedido: codigo });
      conferir("lerPedidoDeCompra com o financeiro traz as contas", [enviado.pedido?.contas?.length, lidoPedido.contas?.map((c) => [/^CP-\d{4,}$/.test(c.conta), c.parcela, c.valor, c.falta, c.situacao])], [2, [[true, "1/2", 60, 60, "A vencer"], [true, "2/2", 40, 40, "A vencer"]]]);
      const contasSem = [];
      for (const autenticacao of [sem("dado.financeiro"), sem("tela.financeiro.pagar")]) contasSem.push("contas" in (await pedir("lerPedidoDeCompra", { pedido: codigo }, autenticacao)));
      conferir("lerPedidoDeCompra sem o financeiro nao traz contas", contasSem, [false, false]);
      const lidoSemCusto = await pedir("lerPedidoDeCompra", { pedido: codigo }, semCusto);
      conferir("lerPedidoDeCompra sem custo esconde os valores", [lidoSemCusto.contas, lidoSemCusto.parcelas], ["[restrito]", [{ parcela: 1, dias: 10, vencimento: null, valor: "[restrito]" }, { parcela: 2, dias: 40, vencimento: null, valor: "[restrito]" }]]);

      // Voltar para rascunho e so da tela: a ferramenta nao oferece.
      const { mudarStatus } = await import("../src/lib/compras/banco.js");
      const voltarParaRascunho = async () => mudarStatus((await prisma.pedidoDeCompra.findFirst({ where: { fornecedorId: fornecedor.id } })).id, "RASCUNHO");
      await voltarParaRascunho();
      await montar({ parcelas: 3 });
      const soQuantidade = await pedir("mudarSituacaoDoPedidoDeCompra", { pedido: codigo, para: "ENVIADO" });
      conferir("sem linhas o pedido gera uma conta so, 1/1", soQuantidade.pedido?.contas?.map((c) => [c.parcela, c.valor]), [["1/1", 100]]);
      await voltarParaRascunho();
      await montar({ parcelas });
      await pedir("mudarSituacaoDoPedidoDeCompra", { pedido: codigo, para: "ENVIADO" });

      // A conta que segue o pedido
      const doPedido = (await pedir("listarContasAPagar", { pedido: codigo, situacao: "abertas" })).contas ?? [];
      conferir("listarContasAPagar por pedido traz as contas dele", doPedido.map((c) => [c.pedido, c.valor]), [[codigo, 60], [codigo, 40]]);
      const [primeira, segunda] = doPedido.map((c) => c.conta);
      await pedir("pagarConta", { conta: primeira, faltaVista: 60, confirmo: true });
      conferir("a linha da conta de pedido leva a marca do pedido de compra", (await atividadesDe("pagarConta")).at(-1)?.relacionados, [`conta:${primeira}`, `pedidoDeCompra:${codigo}`]);
      await pedir("cancelarContaAPagar", { conta: segunda, motivo: "engano", confirmo: true });
      const pedidoNoBanco = await prisma.pedidoDeCompra.findFirst({ where: { fornecedorId: fornecedor.id } });
      const linhaDois = await prisma.parcelaDoPedidoDeCompra.findFirst({ where: { pedidoId: pedidoNoBanco.id, parcela: 2 } });
      await prisma.parcelaDoPedidoDeCompra.update({ where: { id: linhaDois.id }, data: { dias: 50 } });
      await prisma.itemDoPedidoDeCompra.updateMany({ where: { pedidoId: pedidoNoBanco.id }, data: { precoUnitario: 110 } });
      const antesDaPrevia = await prisma.contaAPagar.findMany({ where: { pedidoDeCompraId: pedidoNoBanco.id }, orderBy: { parcela: "asc" } });
      const reabreDoPedido = await pedir("reabrirContaAPagar", { conta: segunda });
      conferir("a previa de reabrir mostra a conta como o pedido a pede agora", [reabreDoPedido.previa, reabreDoPedido.valor, /R\$40,00/.test(reabreDoPedido.aviso ?? "")], [true, 50, true]);
      conferir("e nao grava nada", await prisma.contaAPagar.findMany({ where: { pedidoDeCompraId: pedidoNoBanco.id }, orderBy: { parcela: "asc" } }), antesDaPrevia);
      conferir("sem outra conta mexida a previa de reabrir nao fala delas", "outrasContas" in reabreDoPedido, false);

      // R34: a primeira ja foi paga por R$60,00 e o pedido passa a pedir R$70,00 dela. Sem forma, a segunda volta com aviso.
      const mudarPrimeiraLinha = (valor) => prisma.parcelaDoPedidoDeCompra.updateMany({ where: { pedidoId: pedidoNoBanco.id, parcela: 1 }, data: { valor } });
      await mudarPrimeiraLinha(70);
      await prisma.pedidoDeCompra.update({ where: { id: pedidoNoBanco.id }, data: { formaPagamento: null } });
      const daPrimeira = [{ conta: primeira, parcela: "1/2", oQueAcontece: "mudou", situacao: "Paga", aviso: "O pedido mudou: parcela de R$60,00 para R$70,00." }];
      const semDinheiro = (outras) => outras?.map(({ conta, parcela, oQueAcontece, situacao, aviso }) => ({ conta, parcela, oQueAcontece, situacao, aviso }));
      const reabreComAviso = await pedir("reabrirContaAPagar", { conta: segunda });
      conferir("a previa de reabrir traz o aviso com que a conta volta e as outras que mudam", [/Complete a forma de pagamento/.test(reabreComAviso.aviso ?? ""), semDinheiro(reabreComAviso.outrasContas)], [true, daPrimeira]);
      const reaberta = await pedir("reabrirContaAPagar", { conta: segunda, confirmo: true });
      conferir("reabrir confirmada responde o mesmo", [reaberta.gravado, semDinheiro(reaberta.outrasContas)], [true, daPrimeira]);
      const alerta = `O pedido ${codigo} mudou depois de outra conta dele ser paga (${primeira}). Confira antes de pagar.`;
      const previaComAlerta = await pedir("pagarConta", { conta: segunda });
      conferir("a previa de pagar traz o alerta e nao impede", [previaComAlerta.previa, previaComAlerta.alerta], [true, alerta]);
      const loteComAlerta = await pedir("pagarContas", { contas: [segunda, cp(c2)] });
      conferir("a previa do lote traz o alerta com as contas", [loteComAlerta.contas?.length, loteComAlerta.alertas], [2, [{ alerta, contas: [segunda] }]]);
      conferir("sem pedido mudado nao ha alerta", ["alerta" in (await pedir("pagarConta", { conta: cp(c2) })), "alertas" in (await pedir("pagarContas", { contas: [cp(c2)] }))], [false, false]);
      const queAtentam = await pedir("listarContasAPagar", { situacao: "pedemAtencao", pedido: codigo });
      conferir("listarContasAPagar com pedemAtencao traz a paga", queAtentam.contas?.map((c) => c.conta), [primeira, segunda]);
      await pedir("cancelarContaAPagar", { conta: segunda, motivo: "engano", confirmo: true });

      await prisma.pedidoDeCompra.update({ where: { id: pedidoNoBanco.id }, data: { status: "CANCELADO" } });
      const semParcela = "O pedido de compra não tem mais esta parcela.";
      conferir("reabrir a que o pedido nao pede mais recusa nos dois passos", [await recusaDe("reabrirContaAPagar", { conta: segunda }), await recusaDe("reabrirContaAPagar", { conta: segunda, confirmo: true })], [semParcela, semParcela]);
      const lidaPrimeira = await pedir("lerContaAPagar", { conta: primeira });
      const doPagamento = lidaPrimeira.pagamentos?.[0]?.id;
      conferir("lerContaAPagar e a previa de desfazer dizem que a conta sera cancelada", [lidaPrimeira.seDesfizer?.status, (await pedir("desfazerPagamento", { pagamento: doPagamento })).efeito], ["CANCELADA", `A conta será cancelada, porque o pedido ${codigo} foi cancelado.`]);

      const ligada = await pedir("criarContaAPagar", { ...nova, nome: "ZZ-MCP Ligada", fornecedor: undefined, parcelas: 1, pedido: codigo, confirmo: true });
      conferir("criarContaAPagar ligada ao pedido: marca de compra, nunca de venda", [ligada.pedido, (await atividadesDe("criarContaAPagar")).at(-1)?.relacionados], [codigo, [`conta:${ligada.codigos?.[0]}`, `pedidoDeCompra:${codigo}`]]);

      // O comprovante mora no Compras: so para quem ve os pedidos
      await prisma.comprovanteDePagamentoCompra.create({ data: { pedidoId: pedidoNoBanco.id, arquivo: `${"2".repeat(32)}.pdf`, nomeOriginal: "ZZ comprovante.pdf" } });
      conferir(
        "os arquivos do pedido so saem para quem ve os pedidos",
        [(await pedir("lerContaAPagar", { conta: primeira })).anexosDoPedido, "anexosDoPedido" in (await pedir("lerContaAPagar", { conta: primeira }, sem("tela.compras.pedidos")))],
        [[{ tipo: "COMPROVANTE", nome: "ZZ comprovante.pdf" }], false],
      );
      await pedir("configurarContasAPagar", { desde: null, confirmo: true });
      conferir("configurarContasAPagar com desde nulo desliga", (await lerConfig()).desde, null);
    } finally {
      const desde = configDeAntes?.desde ?? null;
      await prisma.configDeContasAPagar.updateMany({ where: { id: "pagar" }, data: { desde } });
    }
    // ---- Cartoes, sites, fatura e contas fixas (entrega 2)
    const configAntesDosCartoes = await prisma.configDeContasAPagar.findUnique({ where: { id: "pagar" } });
    try {
      await prisma.configDeContasAPagar.upsert({ where: { id: "pagar" }, create: { id: "pagar" }, update: { desde: null, padraoAliExpress: Prisma.DbNull, padraoMercadoLivre: Prisma.DbNull } });
      const lerConfig = () => pedir("lerConfiguracaoDoAPagar", {});
      const doisPassos = async (nome, argumentos) => [await pedir(nome, argumentos), await pedir(nome, { ...argumentos, confirmo: true })];
      const daFatura = () => prisma.contaAPagar.findFirst({ where: { origem: "FATURA", nomeDoCredor: "ZZ-MCP Cartao" }, orderBy: { numero: "desc" } });

      // Cartoes e o padrao dos sites
      const cartaoNovo = { cartoes: [{ nome: "ZZ-MCP Cartao", diaDoFechamento: 25, diaDoVencimento: 5 }] };
      const previaDoCartao = await pedir("configurarContasAPagar", cartaoNovo);
      conferir("cartao: a previa nao grava", [previaDoCartao.previa, previaDoCartao.depois?.cartoes, await prisma.cartaoDeCredito.count({ where: { nome: "ZZ-MCP Cartao" } })], [true, [{ nome: "ZZ-MCP Cartao", diaDoFechamento: 25, diaDoVencimento: 5, ativo: true }], 0]);
      await pedir("configurarContasAPagar", { ...cartaoNovo, confirmo: true });
      const padraoAliExpress = { forma: "CARTAO", cartao: "zz-mcp cartao" };
      const [previaDoSite] = await doisPassos("configurarContasAPagar", { padraoAliExpress });
      const comCartao = await lerConfig();
      conferir("cartao e padrao do site: gravados e lidos", [previaDoSite.antes, comCartao.cartoes?.find(({ nome }) => nome === "ZZ-MCP Cartao"), comCartao.padraoDosSites], [{ padraoAliExpress: null }, { nome: "ZZ-MCP Cartao", diaDoFechamento: 25, diaDoVencimento: 5, ativo: true }, { aliexpress: { forma: "Cartão", cartao: "ZZ-MCP Cartao", contaBancaria: null }, mercadoLivre: null }]);
      conferir(
        "cartao: recusas na previa",
        [
          /padrão do AliExpress/.test(await recusaDe("configurarContasAPagar", { cartoes: [{ cartao: "ZZ-MCP Cartao", ativo: false }] })),
          /Cartão "nada" não encontrado/.test(await recusaDe("configurarContasAPagar", { padraoMercadoLivre: { forma: "CARTAO", cartao: "nada" } })),
          /conta bancária/.test(await recusaDe("configurarContasAPagar", { padraoMercadoLivre: { forma: "PIX_OU_SALDO" } })),
          /Nada a mudar/.test(await recusaDe("configurarContasAPagar", { padraoAliExpress })),
        ],
        [true, true, true, true],
      );

      // Conta no cartao e a fatura dela
      const noCartao = { nome: "ZZ-MCP Curso", categoria: "Outras", valor: 80, primeiroVencimento: "2027-03-10", cartao: "ZZ-MCP Cartao" };
      const [previaNoCartao, noCartaoGravada] = await doisPassos("criarContaAPagar", noCartao);
      const compra = noCartaoGravada.codigos?.[0];
      const fatura = cp(await daFatura());
      conferir("criarContaAPagar no cartao: a previa diz a fatura e a conta entra nela", [previaNoCartao.cartao, previaNoCartao.parcelas?.map((p) => p.fatura), noCartaoGravada.contas?.map((c) => [c.situacao, c.cartao, c.mesDaFatura])], ["ZZ-MCP Cartao", ["2027-04"], [["Na fatura", "ZZ-MCP Cartao", "2027-04"]]]);
      const deDentro = await pedir("lerContaAPagar", { conta: compra });
      const lidaFatura = await pedir("lerContaAPagar", { conta: fatura });
      conferir("lerContaAPagar: a de dentro diz a fatura; a fatura traz as compras", [deDentro.fatura, "comprasDaFatura" in deDentro, lidaFatura.comprasDaFatura?.map((c) => [c.conta, c.credor, c.valor, c.ajuste])], [fatura, false, [[compra, "ZZ-MCP Curso", 80, false]]]);
      conferir("fatura com compras: cancelar recusa ja na previa", /Esvazie a fatura/.test(await recusaDe("cancelarContaAPagar", { conta: fatura, motivo: "engano" })), true);
      conferir("fatura com compras: a listagem por situacao traz a de dentro", (await pedir("listarContasAPagar", { situacao: "naFatura", busca: "ZZ-MCP Curso" })).contas?.map((c) => [c.conta, c.mesDaFatura]), [[compra, "2027-04"]]);

      const valorDaFatura = async () => Number((await daFatura()).valor);
      const estorno = { acao: "ajuste", conta: fatura, descricao: "ZZ estorno", valor: -30 };
      const previaDoAjuste = await pedir("ajustarFatura", estorno);
      conferir("ajustarFatura: a previa diz o valor novo e nao grava", [previaDoAjuste.previa, previaDoAjuste.faturaDepois?.valor, await valorDaFatura(), /só registra/.test(previaDoAjuste.registro ?? "")], [true, 50, 80, true]);
      const ajustada = await pedir("ajustarFatura", { ...estorno, confirmo: true });
      conferir("ajustarFatura: o estorno abate", [ajustada.gravado, ajustada.faturaDepois?.valor, await valorDaFatura()], [true, 50, 50]);
      const ajuste = (await pedir("lerContaAPagar", { conta: fatura })).comprasDaFatura?.find((c) => c.ajuste)?.conta;
      const [previaDaExclusao] = await doisPassos("ajustarFatura", { acao: "excluirAjuste", conta: ajuste });
      conferir("ajustarFatura: excluirAjuste devolve o valor", [previaDaExclusao.faturaDepois?.valor, await valorDaFatura()], [80, 80]);
      const [, tirada] = await doisPassos("ajustarFatura", { acao: "tirar", conta: compra });
      conferir("ajustarFatura: tirar deixa a compra por conta propria", [tirada.conta, tirada.situacao, (await pedir("lerContaAPagar", { conta: compra })).fatura], [compra, "A vencer", null]);
      const [, devolvida] = await doisPassos("ajustarFatura", { acao: "devolver", conta: compra });
      conferir("ajustarFatura: devolver volta a fatura", [devolvida.situacao, await valorDaFatura()], ["Na fatura", 80]);
      conferir("ajustarFatura: so o que gravou vira atividade, com a conta e a fatura", (await atividadesDe("ajustarFatura")).map((linha) => linha.relacionados), [[`conta:${fatura}`], [`conta:${fatura}`], [`conta:${compra}`, `conta:${fatura}`], [`conta:${compra}`, `conta:${devolvida.faturaDepois?.conta}`]]);
      conferir(
        "ajustarFatura: recusas",
        [
          /não é uma fatura/.test(await recusaDe("ajustarFatura", { ...estorno, conta: compra })),
          /diferente de zero/.test(await recusaDe("ajustarFatura", { ...estorno, valor: 0 })),
          /Só o ajuste/.test(await recusaDe("ajustarFatura", { acao: "excluirAjuste", conta: compra })),
          /dado escondido/.test(await recusaDe("ajustarFatura", { ...estorno, descricao: mascarado })),
          NAO_PODE.test(await recusaDe("ajustarFatura", estorno, semNivel("tela.financeiro.pagar", "editar"))),
        ],
        [true, true, true, true, true],
      );

      // Contas fixas
      await pedir("configurarContasAPagar", { desde: hoje, confirmo: true });
      const fixa = { nome: "ZZ-MCP Internet", credor: "ZZ-MCP Provedor", categoria: "Outras", dia: 31, valor: 99.9 };
      const daFixa = (where = {}) => prisma.contaAPagar.count({ where: { modelo: { nome: "ZZ-MCP Internet" }, status: { not: "CANCELADA" }, ...where } });
      const previaFixa = await pedir("salvarContaFixa", fixa);
      conferir("salvarContaFixa: a previa diz as contas que nascem e nao grava", [previaFixa.previa, previaFixa.contasQueNascem?.length, await prisma.modeloDeContaMensal.count({ where: { nome: "ZZ-MCP Internet" } })], [true, 3, 0]);
      const criadaFixa = await pedir("salvarContaFixa", { ...fixa, confirmo: true });
      conferir("salvarContaFixa: cria a conta fixa e as contas", [criadaFixa.gravado, criadaFixa.contasCriadas, await daFixa()], [true, 3, 3]);
      const [previaDaMudanca] = await doisPassos("salvarContaFixa", { contaFixa: "zz-mcp internet", valor: 120, cartao: "ZZ-MCP Cartao" });
      conferir("salvarContaFixa: muda so o que veio, e as abertas acompanham", [previaDaMudanca.antes, previaDaMudanca.depois, await daFixa({ valor: 120, status: "NA_FATURA" })], [{ valor: 99.9, forma: null, cartao: null }, { valor: 120, forma: "Cartão", cartao: "ZZ-MCP Cartao" }, 3]);
      await pedir("salvarContaFixa", { contaFixa: "ZZ-MCP Internet", cartao: null, confirmo: true });
      conferir("salvarContaFixa: cartao nulo tira do cartao", [await daFixa({ status: "ABERTA", cartaoId: null }), (await lerConfig()).contasFixas?.find(({ nome }) => nome === "ZZ-MCP Internet")?.forma], [3, null]);
      const pausar = { contaFixa: "ZZ-MCP Internet", situacao: "pausada" };
      const previaDaPausa = await pedir("salvarContaFixa", pausar);
      const futuras = previaDaPausa.contasQueSaem;
      conferir("salvarContaFixa: a previa da pausa diz quantas saem", [futuras >= 2, await daFixa()], [true, 3]);
      await pedir("salvarContaFixa", { ...pausar, confirmo: true });
      conferir("salvarContaFixa: pausada, as futuras saem", [await daFixa(), (await lerConfig()).contasFixas?.find(({ nome }) => nome === "ZZ-MCP Internet")?.situacao], [3 - futuras, "Pausada"]);
      await pedir("salvarContaFixa", { ...pausar, situacao: "ativa", confirmo: true });
      conferir("salvarContaFixa: reativada, voltam", await daFixa(), 3);
      conferir(
        "salvarContaFixa: recusas",
        [
          /não encontrada/.test(await recusaDe("salvarContaFixa", { contaFixa: "ZZ nada", valor: 1 })),
          /Nada a mudar/.test(await recusaDe("salvarContaFixa", { contaFixa: "ZZ-MCP Internet", valor: 120 })),
          /já está ativa/i.test(await recusaDe("salvarContaFixa", { ...pausar, situacao: "ativa" })),
          /separado/.test(await recusaDe("salvarContaFixa", { ...pausar, valor: 5 })),
          /de 1 a 31/.test(await recusaDe("salvarContaFixa", { ...fixa, nome: "ZZ-MCP X", dia: 40 })),
          NAO_PODE.test(await recusaDe("salvarContaFixa", fixa, semNivel("tela.financeiro.pagar", "editar"))),
        ],
        [true, true, true, true, true, true],
      );

      // O cartao da parcela e o "Como foi paga" da compra de site
      const outro = await prisma.fornecedor.create({ data: { nome: "ZZ-MCP Fornecedor Cartao" } });
      const comParcelas = (mais) => pedir("montarPedidoDeCompra", { fornecedor: outro.nome, itens: [{ sku: "ZZ-MCP-PAGAR", quantidade: 1, precoUnitario: 90 }], ...mais });
      const noPedido = await comParcelas({ formaPagamento: "CARTAO", parcelas: [{ dias: 0, cartao: "ZZ-MCP Cartao" }] });
      conferir("montarPedidoDeCompra: a parcela leva o cartao", [noPedido.pedido?.parcelas?.map((p) => p.cartao), noPedido.pedido?.comoFoiPaga], [["ZZ-MCP Cartao"], null]);
      conferir("montarPedidoDeCompra: sem o campo mantem o cartao; nulo tira", [(await comParcelas({ parcelas: [{ dias: 0 }] })).pedido?.parcelas?.map((p) => p.cartao ?? null), (await comParcelas({ parcelas: [{ dias: 0, cartao: null }] })).pedido?.parcelas?.map((p) => p.cartao ?? null)], [["ZZ-MCP Cartao"], [null]]);
      conferir("montarPedidoDeCompra: cartao sem a forma Cartão avisa", (await comParcelas({ formaPagamento: "BOLETO", parcelas: [{ dias: 0, cartao: "ZZ-MCP Cartao" }] })).avisos?.some((a) => /forma Cartão/.test(a)), true);
      const doSite = await prisma.pedidoDeCompra.create({ data: { numero: ((await prisma.pedidoDeCompra.aggregate({ _max: { numero: true } }))._max.numero ?? 0) + 1, fornecedorId: outro.id, origem: "ALIEXPRESS", status: "ENVIADO", enviadoEm: new Date() } });
      const codigoDoSite = `PC-${String(doSite.numero).padStart(4, "0")}`;
      const pagaNoCartao = { pedido: codigoDoSite, forma: "CARTAO", cartao: "ZZ-MCP Cartao" };
      const linhaDoSite = async () => (await prisma.parcelaDoPedidoDeCompra.findFirst({ where: { pedidoId: doSite.id } }))?.formaDoSite ?? null;
      const previaDoPagamento = await pedir("definirPagamentoDoPedidoDeCompra", pagaNoCartao);
      conferir("definirPagamentoDoPedidoDeCompra: a previa nao grava", [previaDoPagamento.previa, previaDoPagamento.depois, await linhaDoSite()], [true, { forma: "Cartão", cartao: "ZZ-MCP Cartao", contaBancaria: null }, null]);
      const definida = await pedir("definirPagamentoDoPedidoDeCompra", { ...pagaNoCartao, confirmo: true });
      conferir("definirPagamentoDoPedidoDeCompra grava e o pedido mostra", [definida.gravado, await linhaDoSite(), (await pedir("lerPedidoDeCompra", { pedido: codigoDoSite })).comoFoiPaga], [true, "CARTAO", { forma: "Cartão", cartao: "ZZ-MCP Cartao", contaBancaria: null }]);
      await pedir("definirPagamentoDoPedidoDeCompra", { pedido: codigoDoSite, forma: "PADRAO", confirmo: true });
      conferir(
        "definirPagamentoDoPedidoDeCompra: volta ao padrao, e as recusas",
        [
          await linhaDoSite(),
          (await atividadesDe("definirPagamentoDoPedidoDeCompra")).map((linha) => linha.relacionados),
          /Só as compras/.test(await recusaDe("definirPagamentoDoPedidoDeCompra", { ...pagaNoCartao, pedido: noPedido.pedido?.codigo })),
          NAO_PODE.test(await recusaDe("definirPagamentoDoPedidoDeCompra", pagaNoCartao, sem("dado.custo"))),
          NAO_PODE.test(await recusaDe("definirPagamentoDoPedidoDeCompra", pagaNoCartao, semNivel("tela.compras.pedidos", "editar"))),
        ],
        [null, [[`pedidoDeCompra:${codigoDoSite}`], [`pedidoDeCompra:${codigoDoSite}`]], true, true, true],
      );
    } finally {
      const { desde = null, padraoAliExpress, padraoMercadoLivre } = configAntesDosCartoes ?? {};
      await prisma.configDeContasAPagar.updateMany({ where: { id: "pagar" }, data: { desde, padraoAliExpress: padraoAliExpress ?? Prisma.DbNull, padraoMercadoLivre: padraoMercadoLivre ?? Prisma.DbNull } });
    }

    conferir("a pagar: resumo na Revisao do dia", [resumoDaChamada("pagarConta", { conta: "CP-0001", confirmo: true }), resumoDaChamada("criarContaAPagar", { nome: "ZZ" }), A_PAGAR_LEITURA.concat(A_PAGAR_ESCRITA).filter((nome) => resumoDaChamada(nome, {}) === nome)], ["contas a pagar: pagamento da CP-0001 (gravou)", "contas a pagar: nova conta de ZZ (prévia)", []]);
  }

  // (os blocos das tarefas seguintes entram aqui, antes do finally)
} catch (erro) {
  falhas++;
  console.error("FALHA inesperada:", erro);
} finally {
  await limpar().catch((erro) => console.error("limpeza falhou:", erro));
}

console.log(falhas ? `\n${falhas} falha(s)` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
