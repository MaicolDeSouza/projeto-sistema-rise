import "dotenv/config";

/**
 * Testes do projeto Acessos (spec docs/superpowers/specs/2026-10-12-acessos-design.md; plano
 * docs/superpowers/plans/2026-10-12-acessos-lancamento-1.md).
 *
 *   npm run teste:acessos
 *
 * Postgres local, SEM rede. So escreve logins `zz-ac-*`, funcoes `ZZ-AC *`, a auditoria feita por `zz-ac-*` e as
 * marcas de semeadura `zz-ac-*`; apaga tudo no comeco (resto de uma execucao que caiu) e no fim. Nunca toca nos
 * usuarios e funcoes de verdade.
 */

const { register } = await import("node:module");
const { pathToFileURL } = await import("node:url");
register(new URL("./resolver-alias.js", import.meta.url), pathToFileURL("./"));

const { prisma } = await import("../src/lib/db.js");

let falhas = 0;
function conferir(nome, obtido, esperado) {
  const ok = JSON.stringify(obtido) === JSON.stringify(esperado);
  if (!ok) falhas++;
  console.log(
    `${ok ? "ok   " : "FALHA"} ${nome}${ok ? "" : ` -> obtido ${JSON.stringify(obtido)}, esperado ${JSON.stringify(esperado)}`}`,
  );
}

/** O codigo do erro do Prisma (P2002 = unico violado), ou a mensagem quando nao ha codigo. */
async function codigoDoErro(promessa) {
  try {
    await promessa;
    return null;
  } catch (erro) {
    return erro?.code ?? String(erro?.message ?? erro);
  }
}

/** Apaga tudo o que os testes criam. Roda no comeco e no fim. */
async function limpar() {
  await prisma.auditoriaDeAcesso.deleteMany({ where: { quem: { startsWith: "zz-ac-" } } });
  await prisma.usuarioRise.deleteMany({ where: { login: { startsWith: "zz-ac-" } } });
  await prisma.funcaoRise.deleteMany({ where: { nome: { startsWith: "ZZ-AC" } } });
  await prisma.semeaduraDeAcessos.deleteMany({ where: { chave: { startsWith: "zz-ac-" } } });
}

try {
  await limpar();

  // --- banco: as tabelas da migration `_acessos`, com as regras que o banco garante sozinho ---
  {
    const funcao = await prisma.funcaoRise.create({
      data: { nome: "ZZ-AC Teste", descricao: "funcao de teste", permissoes: { create: [{ recurso: "tela.produtos", nivel: "ver" }] } },
    });
    const usuario = await prisma.usuarioRise.create({
      data: {
        login: "zz-ac-um",
        nome: "Um",
        funcoes: { create: [{ funcaoId: funcao.id }] },
        excecoes: { create: [{ recurso: "dado.custo", nivel: "nenhum" }] },
      },
    });
    conferir("usuario nasce ativo, sem ultimo acesso", [usuario.ativo, usuario.ultimoAcessoEm], [true, null]);
    conferir("funcao nasce nao fixa", funcao.fixa, false);
    conferir("login e unico", await codigoDoErro(prisma.usuarioRise.create({ data: { login: "zz-ac-um", nome: "Outro" } })), "P2002");
    conferir("nome da funcao e unico", await codigoDoErro(prisma.funcaoRise.create({ data: { nome: "ZZ-AC Teste" } })), "P2002");
    conferir(
      "uma permissao por recurso em cada funcao",
      await codigoDoErro(prisma.permissaoDaFuncao.create({ data: { funcaoId: funcao.id, recurso: "tela.produtos", nivel: "editar" } })),
      "P2002",
    );
    conferir(
      "uma excecao por recurso em cada usuario",
      await codigoDoErro(prisma.excecaoDoUsuario.create({ data: { usuarioId: usuario.id, recurso: "dado.custo", nivel: "ver" } })),
      "P2002",
    );
    await prisma.usuarioRise.update({ where: { id: usuario.id }, data: { telegramChatId: "zz-ac-chat-1" } });
    conferir(
      "o chat do Telegram so liga a um usuario",
      await codigoDoErro(prisma.usuarioRise.create({ data: { login: "zz-ac-dois", nome: "Dois", telegramChatId: "zz-ac-chat-1" } })),
      "P2002",
    );

    // O mesmo client gerado que o db.js usa, pelo mesmo atalho "@/" (o resolver-alias.js resolve).
    const { Prisma } = await import("@/generated/prisma/client");
    await prisma.auditoriaDeAcesso.create({
      data: { quem: "zz-ac-um", oQue: "usuario.salvar", alvo: usuario.id, antes: Prisma.DbNull, depois: { nome: "Um", ativo: true } },
    });
    const auditoria = await prisma.auditoriaDeAcesso.findFirst({ where: { quem: "zz-ac-um" } });
    conferir("auditoria guarda o antes nulo e o depois em JSON", [auditoria.antes, auditoria.depois], [null, { nome: "Um", ativo: true }]);

    await prisma.semeaduraDeAcessos.create({ data: { chave: "zz-ac-atendimento" } });
    conferir("marca de semeadura e unica", await codigoDoErro(prisma.semeaduraDeAcessos.create({ data: { chave: "zz-ac-atendimento" } })), "P2002");

    await prisma.funcaoRise.delete({ where: { id: funcao.id } });
    conferir(
      "apagar a funcao leva as permissoes e o vinculo, e o usuario fica",
      [
        await prisma.permissaoDaFuncao.count({ where: { funcaoId: funcao.id } }),
        await prisma.usuarioFuncao.count({ where: { funcaoId: funcao.id } }),
        await prisma.usuarioRise.count({ where: { id: usuario.id } }),
      ],
      [0, 0, 1],
    );
    await prisma.usuarioRise.delete({ where: { id: usuario.id } });
    conferir("apagar o usuario leva as excecoes", await prisma.excecaoDoUsuario.count({ where: { usuarioId: usuario.id } }), 0);
  }

  // --- catalogo: a lista unica de recursos (src/lib/acessos/recursos.js) ---
  {
    const { RECURSOS, NIVEIS_POR_TIPO, NAO_DELEGAVEIS, ordemDoNivel, recursoPorId, validarNivel, gruposDaMatriz } = await import(
      "../src/lib/acessos/recursos.js"
    );
    const { blocos } = await import("../src/lib/blocos.js");
    const ids = RECURSOS.map((recurso) => recurso.id);
    conferir("ids do catalogo sao unicos", ids.length === new Set(ids).size, true);
    conferir("todo recurso tem um tipo conhecido", RECURSOS.filter((recurso) => !NIVEIS_POR_TIPO[recurso.tipo]).map((recurso) => recurso.id), []);
    // Configuracoes entra no menu na Tarefa 10, no lugar de Integracoes, que vira cartao dentro dela.
    const hrefs = new Set([...blocos.map((bloco) => bloco.href), "/configuracoes"]);
    conferir(
      "todo grupo e um bloco do menu ou os dados sensiveis",
      RECURSOS.filter((recurso) => recurso.grupo !== "dados" && !hrefs.has(recurso.grupo)).map((recurso) => recurso.id),
      [],
    );
    conferir("todo pai existe e vem antes do filho", RECURSOS.filter((recurso, i) => recurso.pai && (ids.indexOf(recurso.pai) < 0 || ids.indexOf(recurso.pai) > i)).map((recurso) => recurso.id), []);
    const entradas = new Set(RECURSOS.filter((recurso) => recurso.tipo === "tela" && !recurso.pai).map((recurso) => recurso.grupo));
    conferir(
      "todo bloco do menu (menos Integracoes, que vira cartao) tem uma tela de entrada sem pai",
      [...hrefs].filter((href) => href !== "/integracoes" && !entradas.has(href)),
      [],
    );
    conferir("so Usuarios e funcoes, a aba Canais (Telegram) e o prompt das respostas ao cliente nao sao delegaveis", NAO_DELEGAVEIS, ["riseAi.configuracoes.canais", "riseAi.configuracoes.promptCliente", "tela.configuracoes.usuarios"]);
    // As abas de Configuracoes do Rise AI (Entrega A, Tarefa 14): cada aba e uma capacidade, delegavel; o prompt do cliente nao.
    // A aba Canais saiu com o chat interno (decisao C1 do dono, 20/10/2026).
    const abasDoRiseAi = ["modelos", "orcamentos", "atendimento"].map((aba) => `riseAi.configuracoes.${aba}`);
    const cincoDasAbas = [...abasDoRiseAi, "riseAi.configuracoes.promptCliente"];
    // A aba Canais voltou em 22/10/2026 so com o Telegram (Entrega C1): nao delegavel, filha das Configuracoes.
    conferir(
      "a aba Canais (Telegram) e do Administrador",
      [recursoPorId("riseAi.configuracoes.canais")?.delegavel, recursoPorId("riseAi.configuracoes.canais")?.pai],
      [false, "riseAi.configuracoes"],
    );
    conferir(
      "as quatro capacidades das abas existem, com o pai certo e depois dele",
      cincoDasAbas.map((id) => [recursoPorId(id)?.tipo, recursoPorId(id)?.pai, ids.indexOf(recursoPorId(id)?.pai) >= 0 && ids.indexOf(recursoPorId(id)?.pai) < ids.indexOf(id)]),
      [...abasDoRiseAi.map(() => ["capacidade", "riseAi.configuracoes", true]), ["capacidade", "riseAi.configuracoes.atendimento", true]],
    );
    conferir("so o prompt do cliente e exclusivo do Administrador", cincoDasAbas.map((id) => recursoPorId(id)?.delegavel), [true, true, true, false]);
    conferir("rotulos das abas", abasDoRiseAi.map((id) => recursoPorId(id)?.rotulo), ["Rise AI › Configurações › Modelos", "Rise AI › Configurações › Orçamentos", "Rise AI › Configurações › Atendimento"]);
    conferir(
      "a matriz mostra as tres abas no grupo do Rise AI e nenhuma linha do prompt do cliente",
      gruposDaMatriz().find((g) => g.grupo === "/rise-ai").recursos.map((r) => r.id).filter((id) => id.startsWith("riseAi.configuracoes.")),
      abasDoRiseAi,
    );
    conferir(
      "os sete dados sensiveis estao no grupo dos dados, com a dica de onde aparecem",
      RECURSOS.filter((recurso) => recurso.grupo === "dados").map((recurso) => [recurso.id, Boolean(recurso.dica)]),
      [
        ["dado.custo", true],
        ["dado.margem", true],
        ["dado.localizacao", true],
        ["dado.estoqueExato", true],
        ["dado.concorrentes", true],
        ["dado.pessoalDoCliente", true],
        ["dado.financeiro", true],
      ],
    );
    conferir(
      "ids que as outras tarefas usam existem",
      [
        "tela.painel", "cartao.painel.produtos", "cartao.painel.anunciosPublicados", "tela.produtos", "tela.produtos.cadastro",
        "acao.produtos.sincronizarBling", "acao.vps.deploy", "tela.riseAi", "riseAi.chat", "riseAi.revisao", "riseAi.conhecimento",
        "riseAi.consumo", "riseAi.configuracoes", "tela.configuracoes", "tela.configuracoes.usuarios", "tela.integracoes",
        "riseAi.configuracoes.modelos", "riseAi.configuracoes.orcamentos", "riseAi.configuracoes.atendimento", "riseAi.configuracoes.promptCliente",
      ].filter((id) => !recursoPorId(id)),
      [],
    );
    conferir("recurso que nao existe", recursoPorId("tela.naoExiste"), null);
    conferir("Estoque › Insumos e tela filha de Estoque", [recursoPorId("tela.estoque.insumos")?.rotulo, recursoPorId("tela.estoque.insumos")?.pai, recursoPorId("tela.estoque.insumos")?.tipo], ["Estoque › Insumos", "tela.estoque", "tela"]);
    // O id do antigo chat ficou de proposito (mudar o id apaga a permissao em silencio); o que mudou foi o que ele libera.
    conferir("riseAi.chat libera o acesso pelo Claude e ChatGPT", [recursoPorId("riseAi.chat").rotulo, recursoPorId("riseAi.chat").pai], ["Rise AI › Acesso pelo Claude e ChatGPT", "tela.riseAi"]);
    conferir(
      "niveis validos por tipo",
      [validarNivel("tela.produtos", "excluir"), validarNivel("dado.custo", "excluir"), validarNivel("acao.vps.deploy", "executar"), validarNivel("acao.vps.deploy", "ver"), validarNivel("cartao.painel.produtos", "editar"), validarNivel("tela.naoExiste", "ver")],
      [true, false, true, false, false, false],
    );
    conferir(
      "ordem dos niveis (executar vale como ver; nivel desconhecido fica abaixo de tudo)",
      ["nenhum", "ver", "executar", "editar", "excluir", "voar"].map(ordemDoNivel),
      [0, 1, 1, 2, 3, -1],
    );
    const grupos = gruposDaMatriz();
    conferir("a matriz termina nos dados sensiveis e nao tem grupo vazio", [grupos.at(-1).grupo, grupos.filter((g) => g.recursos.length === 0).length], ["dados", 0]);
    conferir("a matriz nao mostra o que nao e delegavel", grupos.flatMap((g) => g.recursos).some((recurso) => !recurso.delegavel), false);
    conferir("o grupo da matriz leva o nome da tela de entrada", grupos.find((g) => g.grupo === "/rise-ai").rotulo, "Rise AI");
  }

  // --- resolucao: o nivel efetivo de cada recurso (src/lib/acessos/resolucao.js) ---
  {
    const { resolverPermissoes, podeNo, blocosOcultos, contarLiberados } = await import("../src/lib/acessos/resolucao.js");
    const { RECURSOS } = await import("../src/lib/acessos/recursos.js");
    const funcao = (...permissoes) => ({ permissoes: permissoes.map(([recurso, nivel]) => ({ recurso, nivel })) });
    const excecao = (recurso, nivel) => ({ recurso, nivel });
    const resolver = (funcoes, excecoes = [], administrador = false) => resolverPermissoes({ funcoes, excecoes, administrador });

    conferir("o maior nivel entre as funcoes", resolver([funcao(["tela.produtos", "ver"]), funcao(["tela.produtos", "editar"])]).get("tela.produtos"), "editar");
    conferir("a excecao vence a funcao, para menos", resolver([funcao(["tela.produtos", "editar"])], [excecao("tela.produtos", "nenhum")]).has("tela.produtos"), false);
    conferir("a excecao vence a funcao, para mais", resolver([funcao(["tela.produtos", "ver"])], [excecao("tela.produtos", "excluir")]).get("tela.produtos"), "excluir");
    const semTela = resolver([funcao(["tela.produtos.cadastro", "editar"], ["acao.produtos.sincronizarBling", "executar"], ["acao.produtos.gerarTextoComIA", "executar"])]);
    conferir(
      "tela nenhum derruba as sub-telas e as acoes dela, inclusive a acao da sub-tela",
      ["tela.produtos.cadastro", "acao.produtos.sincronizarBling", "acao.produtos.gerarTextoComIA"].map((id) => semTela.has(id)),
      [false, false, false],
    );
    const admin = resolver([], [], true);
    conferir(
      "administrador tem o maior nivel de cada tipo, delegavel ou nao",
      ["tela.produtos", "dado.custo", "acao.vps.deploy", "tela.configuracoes.usuarios", "cartao.painel.produtos", "riseAi.revisao"].map((id) => admin.get(id)),
      ["excluir", "editar", "executar", "excluir", "ver", "editar"],
    );
    conferir("administrador tem todos os recursos do catalogo", admin.size, RECURSOS.length);
    const propor = (await import("../src/lib/acessos/recursos.js")).recursoPorId("acao.produtos.proporCadastro");
    conferir(
      "a acao Propor cadastro (proposta pelo MCP) existe, e do cadastro de Produto e o administrador a executa",
      [propor?.tipo, propor?.pai, admin.get("acao.produtos.proporCadastro")],
      ["acao", "tela.produtos.cadastro", "executar"],
    );
    conferir(
      "administrador tem as tres abas de Configuracoes do Rise AI e o prompt do cliente",
      ["modelos", "orcamentos", "atendimento", "promptCliente"].map((aba) => admin.get(`riseAi.configuracoes.${aba}`)),
      ["editar", "editar", "editar", "editar"],
    );
    conferir(
      "o prompt do cliente gravado numa funcao ou excecao nao vale (so pelo administrador)",
      [
        resolver([funcao(["tela.riseAi", "ver"], ["riseAi.configuracoes.promptCliente", "editar"])]).has("riseAi.configuracoes.promptCliente"),
        resolver([funcao(["tela.riseAi", "ver"])], [excecao("riseAi.configuracoes.promptCliente", "editar")]).has("riseAi.configuracoes.promptCliente"),
      ],
      [false, false],
    );
    conferir(
      "recurso fora do catalogo e nivel invalido sao ignorados sem lancar",
      [...resolver([funcao(["tela.naoExiste", "ver"], ["tela.produtos", "voar"], ["dado.custo", "excluir"])]).keys()],
      [],
    );
    conferir(
      "recurso nao delegavel gravado numa funcao ou excecao nao vale (so pelo administrador)",
      [
        resolver([funcao(["tela.configuracoes", "ver"], ["tela.configuracoes.usuarios", "editar"])]).has("tela.configuracoes.usuarios"),
        resolver([funcao(["tela.configuracoes", "ver"])], [excecao("tela.configuracoes.usuarios", "excluir")]).has("tela.configuracoes.usuarios"),
      ],
      [false, false],
    );
    const custoEditar = resolver([funcao(["dado.custo", "editar"])]);
    conferir(
      "pode: editar inclui ver; ausente e nao; nivel pedido invalido e nao",
      [podeNo(custoEditar, "dado.custo", "ver"), podeNo(custoEditar, "dado.custo", "editar"), podeNo(custoEditar, "dado.margem", "ver"), podeNo(custoEditar, "dado.custo", "voar"), podeNo(custoEditar, "dado.custo", "nenhum")],
      [true, true, false, false, false],
    );
    const semRiseAi = resolver([funcao(["tela.configuracoes", "ver"], ["riseAi.chat", "editar"])]);
    conferir("bloco cuja tela de entrada e nenhum fica oculto (e a capacidade some junto)", [blocosOcultos(semRiseAi, ["/rise-ai", "/configuracoes"]), semRiseAi.has("riseAi.chat")], [["/rise-ai"], false]);
    conferir("bloco que nao tem tela de entrada no catalogo fica oculto (falha fechada)", blocosOcultos(admin, ["/naoExiste"]), ["/naoExiste"]);
    const totalProdutos = RECURSOS.filter((recurso) => recurso.grupo === "/produtos" && recurso.delegavel).length;
    conferir("contar os liberados de um grupo", contarLiberados(resolver([funcao(["tela.produtos", "ver"])]), "/produtos"), { liberados: 1, total: totalProdutos });
    const totalTelas = RECURSOS.filter((recurso) => recurso.tipo === "tela" && recurso.delegavel).length;
    conferir(
      "contar as telas liberadas de todos os grupos",
      contarLiberados(resolver([funcao(["tela.produtos", "ver"], ["tela.produtos.cadastro", "ver"], ["dado.custo", "ver"])]), null, { tipo: "tela" }),
      { liberados: 2, total: totalTelas },
    );
  }

  // --- sessao: quem e a pessoa e o que pode (src/lib/acessos/sessao.js, pura) ---
  {
    const { LOGINS_RESERVADOS, normalizarLogin, loginDaRequisicao, montarSessao, quebraVidro, precisaGravarAcesso } = await import(
      "../src/lib/acessos/sessao.js"
    );
    const vps = { RISE_PRODUCAO: "1", RISE_SEGREDO_DE_BORDA: "segredo-de-teste-123" };
    const pedido = (cabecalhos) => new Headers(cabecalhos);
    const daVps = (cabecalhos, env = vps) => loginDaRequisicao(pedido(cabecalhos), env);

    conferir("logins reservados", LOGINS_RESERVADOS, ["pc", "desconhecido"]);
    conferir("normalizar login: minusculas, aparado, sem controle, vazio vira vazio", [normalizarLogin(" Maicol "), normalizarLogin("AN\u0007DREA"), normalizarLogin(null), normalizarLogin("x".repeat(80)).length], ["maicol", "andrea", "", 60]);
    conferir("VPS: Remote-User com espaco e maiuscula e o mesmo login, com o segredo certo", daVps({ "remote-user": " Maicol ", "x-rise-borda": "segredo-de-teste-123" }), { ambiente: "vps", login: "maicol", motivo: null });
    conferir("VPS: segredo errado vale como sem login", daVps({ "remote-user": "maicol", "x-rise-borda": "outro" }), { ambiente: "vps", login: null, motivo: "sem-login" });
    conferir("VPS: segredo ausente vale como sem login", daVps({ "remote-user": "maicol" }), { ambiente: "vps", login: null, motivo: "sem-login" });
    conferir("VPS: sem a variavel do segredo ninguem entra", daVps({ "remote-user": "maicol", "x-rise-borda": "" }, { RISE_PRODUCAO: "1" }), { ambiente: "vps", login: null, motivo: "sem-segredo" });
    conferir("VPS: login reservado nao entra", daVps({ "remote-user": "PC", "x-rise-borda": "segredo-de-teste-123" }), { ambiente: "vps", login: null, motivo: "reservado" });
    conferir("VPS: RISE_SIMULAR_LOGIN e ignorada", daVps({ "remote-user": "maicol", "x-rise-borda": "segredo-de-teste-123" }, { ...vps, RISE_SIMULAR_LOGIN: "andrea" }), { ambiente: "vps", login: "maicol", motivo: null });
    conferir("PC sem simulacao e o login pc", loginDaRequisicao(pedido({ "remote-user": "maicol" }), {}), { ambiente: "pc", login: "pc", motivo: null });
    conferir("PC com RISE_SIMULAR_LOGIN", loginDaRequisicao(pedido({}), { RISE_SIMULAR_LOGIN: " Andrea " }), { ambiente: "pc", login: "andrea", motivo: "simulado" });
    conferir("quebra-vidro compara sem caixa e ignora vazio", [quebraVidro("maicol", { RISE_AI_ADMINS: " Maicol , outro" }), quebraVidro("andrea", { RISE_AI_ADMINS: "maicol" }), quebraVidro(null, { RISE_AI_ADMINS: "maicol" }), quebraVidro("maicol", {})], [true, false, false, false]);

    const atendimento = { fixa: false, permissoes: [{ recurso: "tela.riseAi", nivel: "ver" }, { recurso: "riseAi.chat", nivel: "editar" }] };
    const usuario = (extra = {}) => ({ login: "andrea", ativo: true, funcoes: [{ funcao: atendimento }], excecoes: [], ...extra });
    const pc = montarSessao({ ambiente: "pc", login: "pc", motivo: null, usuario: null, quebraVidro: false });
    conferir("PC sem simulacao e administrador e pode tudo", [pc.estado, pc.administrador, pc.pode("tela.configuracoes.usuarios", "editar"), pc.simulando], ["ok", true, true, null]);
    const simuladoSemCadastro = montarSessao({ ambiente: "pc", login: "andrea", motivo: "simulado", usuario: null, quebraVidro: false });
    conferir("PC simulado sem cadastro nao pode nada", [simuladoSemCadastro.estado, simuladoSemCadastro.administrador, simuladoSemCadastro.pode("tela.riseAi", "ver"), simuladoSemCadastro.simulando], ["nao-cadastrado", false, false, "andrea"]);
    const andrea = montarSessao({ ambiente: "vps", login: "andrea", motivo: null, usuario: usuario(), quebraVidro: false });
    conferir("a funcao Atendimento conversa e nao revisa", [andrea.estado, andrea.administrador, andrea.pode("riseAi.chat", "editar"), andrea.pode("riseAi.revisao", "ver")], ["ok", false, true, false]);
    const inativa = montarSessao({ ambiente: "vps", login: "andrea", motivo: null, usuario: usuario({ ativo: false }), quebraVidro: false });
    conferir("usuario inativo vale como sem acesso", [inativa.estado, inativa.pode("riseAi.chat", "ver")], ["inativo", false]);
    const dono = montarSessao({ ambiente: "vps", login: "maicol", motivo: null, usuario: usuario({ login: "maicol", ativo: false }), quebraVidro: true });
    conferir("quebra-vidro e administrador mesmo inativo", [dono.estado, dono.administrador, dono.pode("tela.configuracoes.usuarios", "editar")], ["ok", true, true]);
    const fixa = montarSessao({ ambiente: "vps", login: "maicol", motivo: null, usuario: usuario({ login: "maicol", funcoes: [{ funcao: { fixa: true, permissoes: [] } }] }), quebraVidro: false });
    conferir("quem tem a funcao fixa e administrador", [fixa.administrador, fixa.pode("acao.vps.deploy", "executar")], [true, true]);
    const semSegredo = montarSessao({ ambiente: "vps", login: null, motivo: "sem-segredo", usuario: null, quebraVidro: false });
    conferir("sem segredo de borda: estado proprio e nada liberado", [semSegredo.estado, semSegredo.pode("tela.painel", "ver")], ["sem-segredo", false]);
    const bancoForaNaVps = montarSessao({ ambiente: "vps", login: "andrea", motivo: null, usuario: null, quebraVidro: false, erroBanco: true });
    const bancoForaNoPc = montarSessao({ ambiente: "pc", login: "andrea", motivo: "simulado", usuario: null, quebraVidro: false, erroBanco: true });
    conferir("banco fora: na VPS nada; no PC administrador (para Integracoes abrir)", [bancoForaNaVps.estado, bancoForaNaVps.administrador, bancoForaNoPc.estado, bancoForaNoPc.administrador], ["erro-banco", false, "erro-banco", true]);

    const agora = new Date("2026-10-12T20:00:00Z");
    conferir("ultimo acesso: grava a cada 10 minutos", [precisaGravarAcesso(null, agora), precisaGravarAcesso(new Date(agora - 9 * 60000), agora), precisaGravarAcesso(new Date(agora - 11 * 60000), agora)], [true, false, true]);
  }

  // --- involucro: toda Server Action passa por aqui (src/lib/acessos/involucro.js, puro) ---
  {
    const { executarComSessao } = await import("../src/lib/acessos/involucro.js");
    const { ErroDeAcesso } = await import("../src/lib/acessos/erros.js");
    const { ErroDeUso } = await import("../src/lib/riseAi/erros.js");
    const sessaoQuePode = async () => ({ login: "zz-ac-um", pode: () => true });
    const sessaoQueNaoPode = async () => ({ login: "zz-ac-um", pode: () => false });
    const errosNoConsole = [];
    const consoleOriginal = console.error;
    console.error = (...partes) => errosNoConsole.push(partes.join(" "));
    try {
      conferir("pode: devolve ok e o que o trabalho devolveu", await executarComSessao(sessaoQuePode, "riseAi.revisao", "ver", async () => ({ x: 1 })), { ok: true, x: 1 });
      let rodou = false;
      conferir(
        "nao pode: recusa com o nome do recurso, sem rodar o trabalho",
        [await executarComSessao(sessaoQueNaoPode, "riseAi.revisao", "ver", async () => { rodou = true; return {}; }), rodou],
        [{ ok: false, erro: "Sem permissão para Rise AI › Revisão do dia." }, false],
      );
      conferir("erro de uso vira a mensagem", await executarComSessao(sessaoQuePode, "riseAi.chat", "editar", async () => { throw new ErroDeUso("Conversa não encontrada."); }), { ok: false, erro: "Conversa não encontrada." });
      conferir("erro de acesso lancado dentro do trabalho tambem recusa", await executarComSessao(sessaoQuePode, "riseAi.chat", "editar", async () => { throw new ErroDeAcesso("dado.custo", "ver"); }), { ok: false, erro: "Sem permissão para Custo e fornecedores." });
      conferir(
        "defeito nosso vira o aviso generico e vai para o log",
        [await executarComSessao(sessaoQuePode, "riseAi.chat", "editar", async () => { throw new TypeError("x is undefined"); }), errosNoConsole.length],
        [{ ok: false, erro: "Não foi possível concluir agora. Tente de novo em instantes." }, 1],
      );
      conferir("um ok:false do trabalho vence o ok:true", await executarComSessao(sessaoQuePode, "riseAi.chat", "editar", async () => ({ ok: false, erro: "y" })), { ok: false, erro: "y" });
      conferir("falha ao montar a sessao vira o aviso generico", (await executarComSessao(async () => { throw new Error("banco"); }, "riseAi.chat", "ver", async () => ({}))).ok, false);
    } finally {
      console.error = consoleOriginal;
    }
  }

  // --- semeadura: Administrador e Atendimento na partida, e o acessos:admin (src/lib/acessos/semeadura.js) ---
  {
    const { PERMISSOES_DA_ATENDIMENTO, semearAcessos, promoverAdministrador } = await import("../src/lib/acessos/semeadura.js");
    const { validarNivel, recursoPorId } = await import("../src/lib/acessos/recursos.js");
    // Nomes e chave de teste: a semeadura de verdade (Administrador, Atendimento, "atendimento") nunca e tocada aqui.
    // Chave propria: o bloco do banco, acima, ja deixou "zz-ac-atendimento" gravada (e a semeadura a respeitaria).
    const opcoes = { nomes: { administrador: "ZZ-AC Administrador", atendimento: "ZZ-AC Atendimento" }, chaves: { atendimento: "zz-ac-semeadura" } };
    const env = { RISE_AI_ADMINS: "ZZ-AC-Dono, pc" };

    conferir("permissoes da Atendimento sao todas validas e delegaveis", PERMISSOES_DA_ATENDIMENTO.filter(({ recurso, nivel }) => !validarNivel(recurso, nivel) || !recursoPorId(recurso).delegavel), []);
    const nivelDe = (id) => PERMISSOES_DA_ATENDIMENTO.find((p) => p.recurso === id)?.nivel ?? "nenhum";
    conferir("Atendimento nao tem nenhuma aba de Configuracoes do Rise AI", PERMISSOES_DA_ATENDIMENTO.filter((p) => p.recurso.startsWith("riseAi.configuracoes")), []);
    conferir(
      "Atendimento: chat do Rise AI, Produtos e custo em ver; nada de acao, Revisao ou Configuracoes",
      [nivelDe("tela.riseAi"), nivelDe("riseAi.chat"), nivelDe("tela.produtos"), nivelDe("dado.custo"), nivelDe("riseAi.revisao"), nivelDe("tela.configuracoes"), PERMISSOES_DA_ATENDIMENTO.some((p) => p.recurso.startsWith("acao."))],
      ["ver", "editar", "ver", "ver", "nenhum", "nenhum", false],
    );

    const primeira = await semearAcessos({ prisma, env, ...opcoes });
    const atendimento = await prisma.funcaoRise.findUnique({ where: { nome: "ZZ-AC Atendimento" }, include: { permissoes: true } });
    const administrador = await prisma.funcaoRise.findUnique({ where: { nome: "ZZ-AC Administrador" } });
    const dono = await prisma.usuarioRise.findUnique({ where: { login: "zz-ac-dono" }, include: { funcoes: true } });
    conferir(
      "primeira semeadura: Administrador fixa, Atendimento com as permissoes, o login do .env (reservado de fora) com Administrador",
      [administrador.fixa, atendimento.permissoes.length, primeira.atendimentoCriada, primeira.usuariosCriados, dono.funcoes.map((f) => f.funcaoId)],
      [true, PERMISSOES_DA_ATENDIMENTO.length, true, ["zz-ac-dono"], [administrador.id]],
    );
    const segunda = await semearAcessos({ prisma, env, ...opcoes });
    conferir("segunda semeadura nao cria nada", [segunda.atendimentoCriada, segunda.usuariosCriados, segunda.administradorId], [false, [], administrador.id]);
    await prisma.funcaoRise.delete({ where: { id: atendimento.id } });
    await prisma.usuarioFuncao.deleteMany({ where: { usuarioId: dono.id } });
    const terceira = await semearAcessos({ prisma, env, ...opcoes });
    conferir(
      "a Atendimento excluida nao renasce, e a funcao tirada do usuario nao volta",
      [terceira.atendimentoCriada, await prisma.funcaoRise.count({ where: { nome: "ZZ-AC Atendimento" } }), await prisma.usuarioFuncao.count({ where: { usuarioId: dono.id } })],
      [false, 0, 0],
    );

    await prisma.usuarioRise.update({ where: { id: dono.id }, data: { ativo: false } });
    const promovido = await promoverAdministrador({ prisma, login: " ZZ-AC-Dono ", nomeAdministrador: "ZZ-AC Administrador" });
    const depois = await prisma.usuarioRise.findUnique({ where: { id: dono.id }, include: { funcoes: true } });
    conferir("acessos:admin reativa e liga a Administrador", [promovido.criado, depois.ativo, depois.funcoes.map((f) => f.funcaoId)], [false, true, [administrador.id]]);
    const novo = await promoverAdministrador({ prisma, login: "zz-ac-novo", nomeAdministrador: "ZZ-AC Administrador" });
    conferir("acessos:admin cria quem nao existe", [novo.criado, await prisma.usuarioFuncao.count({ where: { usuario: { login: "zz-ac-novo" }, funcaoId: administrador.id } })], [true, 1]);
    conferir("acessos:admin recusa login reservado ou vazio", [await codigoDoErro(promoverAdministrador({ prisma, login: "pc", nomeAdministrador: "ZZ-AC Administrador" })), await codigoDoErro(promoverAdministrador({ prisma, login: "  ", nomeAdministrador: "ZZ-AC Administrador" }))], ["Este login não pode ser usado.", "Informe o login."]);
  }

  // --- menu: Configuracoes por ultimo, Integracoes vira cartao (src/lib/blocos.js) ---
  {
    const { blocos, ehRotaAtiva } = await import("../src/lib/blocos.js");
    const configuracoes = blocos.at(-1);
    conferir("Configuracoes e o ultimo item do menu, e Integracoes saiu", [configuracoes.href, configuracoes.rotulo, blocos.some((bloco) => bloco.href === "/integracoes")], ["/configuracoes", "Configurações", false]);
    conferir(
      "Configuracoes acende em /configuracoes/*, em /integracoes e na tela de configuracoes do Rise AI",
      ["/configuracoes", "/configuracoes/usuarios", "/integracoes", "/rise-ai/configuracoes", "/produtos"].map((rota) => ehRotaAtiva(rota, configuracoes.href, configuracoes.rotasExtras)),
      [true, true, true, true, false],
    );
    conferir("o Rise AI continua aceso na tela de configuracoes dele, e o Painel so na raiz", [ehRotaAtiva("/rise-ai/configuracoes", "/rise-ai"), ehRotaAtiva("/", "/"), ehRotaAtiva("/produtos", "/")], [true, true, false]);
  }

  // --- Pos-venda: cartao em Canais de Venda, fora do menu ---
  {
    const { CANAIS_DE_VENDA, canaisVisiveis, detalheDoPosVenda } =await import("../src/lib/canaisDeVenda/catalogo.js");
    const { blocos } = await import("../src/lib/blocos.js");
    const posVenda = CANAIS_DE_VENDA.find((canal) => canal.href === "/atendimento");
    conferir("o cartao Pos-venda aponta para /atendimento e pede tela.atendimento", [posVenda?.rotulo, posVenda?.recurso], ["Pós-venda", "tela.atendimento"]);
    conferir("o Pos-venda nao e mais um bloco do menu", blocos.some((bloco) => bloco.href === "/atendimento"), false);
    const rotulos = (pode) => canaisVisiveis(pode).map((canal) => canal.rotulo);
    conferir("com tela.atendimento o cartao aparece", rotulos((id) => id === "tela.atendimento").includes("Pós-venda"), true);
    conferir(
      "detalhe do cartao: so as contagens maiores que 0, singular e plural, e vazio sem detalhe",
      [
        detalheDoPosVenda({ perguntas: 2, mensagens: 1, reclamacoes: 1 }),
        detalheDoPosVenda({ perguntas: 0, mensagens: 0, reclamacoes: 1 }),
        detalheDoPosVenda({ perguntas: 3, mensagens: 0, reclamacoes: 0 }),
        detalheDoPosVenda({ perguntas: 0, mensagens: 2, reclamacoes: 1 }),
        detalheDoPosVenda({ perguntas: 0, mensagens: 0, reclamacoes: 0 }),
        detalheDoPosVenda({}),
      ],
      ["2 perguntas · 1 mensagem · 1 reclamação abertas", "1 reclamação aberta", "3 perguntas abertas", "2 mensagens · 1 reclamação abertas", undefined, undefined],
    );
    conferir("sem tela.atendimento o cartao some (e o Shopee, sem recurso, fica)", [rotulos((id) => id !== "tela.atendimento").includes("Pós-venda"), rotulos(() => false)], [false, ["Shopee"]]);
  }

  // --- configuracoes: os cartoes e o detalhe vivo de cada um (src/lib/configuracoes/) ---
  {
    const { CARTOES_DE_CONFIGURACOES } = await import("../src/lib/configuracoes/catalogo.js");
    const { detalheDeUsuarios, detalheDeIntegracoes, detalheDoRiseAi } = await import("../src/lib/configuracoes/detalhes.js");
    conferir("os oito cartoes, cada um com o seu recurso (Dados da empresa e Saude so para o Administrador; Correcoes da descricao para quem ve o cadastro de Produtos; Envios e Etiquetas com o seu)", CARTOES_DE_CONFIGURACOES.map((cartao) => [cartao.href, cartao.recurso]), [
      ["/configuracoes/usuarios", "tela.configuracoes.usuarios"],
      ["/integracoes", "tela.integracoes"],
      ["/rise-ai/configuracoes", "riseAi.configuracoes"],
      ["/configuracoes/correcoes-da-descricao", "tela.produtos.cadastro"],
      ["/configuracoes/empresa", "tela.configuracoes.usuarios"],
      ["/configuracoes/envios", "tela.configuracoes.envios"],
      ["/configuracoes/etiquetas", "tela.configuracoes.etiquetas"],
      ["/configuracoes/saude", "tela.configuracoes.usuarios"],
    ]);
    conferir("usuarios e funcoes, no plural e no singular", [detalheDeUsuarios({ usuarios: 2, funcoes: 2 }), detalheDeUsuarios({ usuarios: 1, funcoes: 1 }), detalheDeUsuarios({ usuarios: 0, funcoes: 2 })], ["2 usuários · 2 funções", "1 usuário · 1 função", "0 usuários · 2 funções"]);
    const conectores = [{ id: "BLING" }, { id: "MERCADO_LIVRE" }, { id: "LOJA_INTEGRADA" }];
    const conexoes = (pares) => new Map(pares.map(([servico, status]) => [servico, { status }]));
    conferir(
      "integracoes: a pior situacao primeiro, so o que tem valor",
      [
        detalheDeIntegracoes(conectores, conexoes([["BLING", "CONECTADO"], ["MERCADO_LIVRE", "CONECTADO"], ["LOJA_INTEGRADA", "CONECTADO"]])),
        detalheDeIntegracoes(conectores, conexoes([["BLING", "CONECTADO"], ["MERCADO_LIVRE", "EXPIRADO"], ["LOJA_INTEGRADA", "CONECTADO"]])),
        detalheDeIntegracoes(conectores, conexoes([["BLING", "ERRO"], ["MERCADO_LIVRE", "CONECTADO"]])),
        detalheDeIntegracoes([], new Map()),
      ],
      ["3 conectadas", "1 expirada · 2 conectadas", "1 com erro · 1 não configurada · 1 conectada", "nenhuma conectada"],
    );
    const provedores = [{ id: "anthropic", rotulo: "Anthropic" }];
    conferir("o padrao do Rise AI", [detalheDoRiseAi({ provedor: "anthropic", modelo: "claude-haiku-5-5" }, provedores), detalheDoRiseAi(null, provedores), detalheDoRiseAi({ provedor: "x", modelo: "m" }, provedores)], ["Padrão: Anthropic · claude-haiku-5-5", "Sem modelo padrão", "Padrão: x · m"]);
  }

  // --- banco: leitura de usuarios e funcoes para as telas (src/lib/acessos/banco.js) ---
  {
    const { listarUsuarios, carregarUsuario, listarFuncoes, carregarFuncao, usuarioParaTela } = await import("../src/lib/acessos/banco.js");
    const { RECURSOS } = await import("../src/lib/acessos/recursos.js");
    const env = { RISE_AI_ADMINS: "zz-ac-l1" };
    const leitura = await prisma.funcaoRise.create({ data: { nome: "ZZ-AC Leitura", descricao: "so ver", permissoes: { create: [{ recurso: "tela.produtos", nivel: "ver" }, { recurso: "tela.produtos.cadastro", nivel: "ver" }, { recurso: "dado.custo", nivel: "ver" }] } } });
    await prisma.funcaoRise.create({ data: { nome: "ZZ-AC Vazia" } });
    const um = await prisma.usuarioRise.create({ data: { login: "zz-ac-l1", nome: "ZZ Um", funcoes: { create: [{ funcaoId: leitura.id }] }, excecoes: { create: [{ recurso: "dado.custo", nivel: "nenhum" }] } } });
    await prisma.usuarioRise.create({ data: { login: "zz-ac-l2", nome: "ZZ Dois", ativo: false } });
    // So os registros deste bloco (o da semeadura, acima, deixa os seus ate o limpar do fim).
    const deTeste = (lista) => lista.filter((u) => u.login.startsWith("zz-ac-l")).map((u) => u.login);

    conferir("lista sem os inativos", deTeste(await listarUsuarios({ env })), ["zz-ac-l1"]);
    conferir("lista com os inativos, por nome", deTeste(await listarUsuarios({ inativos: true, env })), ["zz-ac-l2", "zz-ac-l1"]);
    conferir("busca pelo login sem caixa e pelo nome", [deTeste(await listarUsuarios({ busca: "ZZ-AC-L1", env })), deTeste(await listarUsuarios({ busca: "dois", inativos: true, env }))], [["zz-ac-l1"], ["zz-ac-l2"]]);
    const primeiro = (await listarUsuarios({ busca: "zz-ac-l1", env }))[0];
    conferir("o usuario traz as funcoes e o selo do .env", [primeiro.funcoes.map((f) => f.nome), primeiro.peloEnv], [["ZZ-AC Leitura"], true]);
    const carregado = await carregarUsuario(um.id, { env });
    conferir("carregar usuario: ids das funcoes, as excecoes e o selo", [carregado.funcoes, carregado.excecoes, carregado.peloEnv], [[leitura.id], [{ recurso: "dado.custo", nivel: "nenhum" }], true]);
    conferir("carregar usuario que nao existe", await carregarUsuario("nao-existe", { env }), null);
    conferir("para a tela: datas em texto e nulo vira vazio", [typeof usuarioParaTela(carregado).criadoEm, usuarioParaTela(carregado).assinatura, usuarioParaTela(carregado).ultimoAcessoEm], ["string", "", null]);
    const funcoes = (await listarFuncoes()).filter((f) => ["ZZ-AC Leitura", "ZZ-AC Vazia"].includes(f.nome));
    const totalTelas = RECURSOS.filter((r) => r.tipo === "tela" && r.delegavel).length;
    conferir(
      "lista de funcoes: quantos usuarios e telas liberadas",
      funcoes.map((f) => [f.nome, f.usuarios, f.telasLiberadas]),
      [["ZZ-AC Leitura", 1, { liberados: 2, total: totalTelas }], ["ZZ-AC Vazia", 0, { liberados: 0, total: totalTelas }]],
    );
    const funcao = await carregarFuncao(leitura.id);
    // Ordenado: o include sem orderBy devolve as linhas na ordem fisica da tabela, que muda com o uso do banco (18/11/2026 o
    // teste passou a falhar so pela ordem das chaves, com o mesmo conteudo).
    conferir(
      "carregar funcao: permissoes como objeto e quem a tem",
      [Object.entries(funcao.permissoes).sort(([a], [b]) => a.localeCompare(b)), funcao.usuarios.map((u) => u.nome)],
      [[["dado.custo", "ver"], ["tela.produtos", "ver"], ["tela.produtos.cadastro", "ver"]], ["ZZ Um"]],
    );
    conferir("carregar funcao que nao existe", await carregarFuncao("nao-existe"), null);
  }

  // --- banco: gravacao com validacao e auditoria (src/lib/acessos/validacao.js e banco.js) ---
  {
    const { validarUsuario, validarFuncao, podeDesativar } = await import("../src/lib/acessos/validacao.js");
    const { salvarUsuario, salvarFuncao, excluirFuncao } = await import("../src/lib/acessos/banco.js");
    const quem = { quem: "zz-ac-dono", env: { RISE_AI_ADMINS: "zz-ac-env" } };

    conferir("login reservado e vazio", [validarUsuario({ login: "PC", nome: "x" }).erros.login, validarUsuario({ login: " ", nome: "x" }).erros.login], ["Este login não pode ser usado.", "Informe o login."]);
    conferir("nome obrigatorio", validarUsuario({ login: "zz-ac-v", nome: " " }).erros.nome, "Informe o nome.");
    conferir("excecao com nivel invalido ou recurso nao delegavel", [validarUsuario({ login: "zz-ac-v", nome: "V", excecoes: [{ recurso: "dado.custo", nivel: "excluir" }] }).erros.excecoes, validarUsuario({ login: "zz-ac-v", nome: "V", excecoes: [{ recurso: "tela.configuracoes.usuarios", nivel: "ver" }] }).erros.excecoes], ["Exceção inválida: dado.custo.", "Exceção inválida: tela.configuracoes.usuarios."]);
    const valido = validarUsuario({ login: " ZZ-AC-V ", nome: " Vê ", assinatura: "  ", ativo: true, funcoes: ["a", "a"], excecoes: [{ recurso: "dado.custo", nivel: "nenhum" }] });
    conferir("usuario valido: login normalizado, sem repetir funcao, assinatura vazia vira nula", [valido.ok, valido.dados.login, valido.dados.nome, valido.dados.assinatura, valido.dados.funcoes], [true, "zz-ac-v", "Vê", null, ["a"]]);
    conferir(
      "funcao: conceder o prompt das respostas ao cliente e recusado (so o Administrador altera)",
      validarFuncao({ nome: "X", permissoes: { "riseAi.configuracoes.promptCliente": "editar" } }).erros.permissoes,
      "Permissão inválida: riseAi.configuracoes.promptCliente.",
    );
    conferir("funcao: nome obrigatorio, o nome da fixa e reservado, recurso nao delegavel recusado", [validarFuncao({ nome: "" }).erros.nome, validarFuncao({ nome: "administrador" }).erros.nome, validarFuncao({ nome: "X", permissoes: { "tela.configuracoes.usuarios": "ver" } }).erros.permissoes], ["Informe o nome.", "Este nome é da função fixa.", "Permissão inválida: tela.configuracoes.usuarios."]);
    conferir("funcao valida: so o que esta acima de nenhum", validarFuncao({ nome: " Vendas ", permissoes: { "tela.produtos": "ver", "dado.custo": "nenhum" } }).dados, { nome: "Vendas", descricao: null, permissoes: [{ recurso: "tela.produtos", nivel: "ver" }] });
    conferir(
      "pode desativar: nunca o ultimo administrador, nunca quem vem do .env",
      [podeDesativar({ ehAdministrador: true, outrosAdministradoresAtivos: 0, peloEnv: false }), podeDesativar({ ehAdministrador: true, outrosAdministradoresAtivos: 1, peloEnv: false }), podeDesativar({ ehAdministrador: false, outrosAdministradoresAtivos: 0, peloEnv: false }), podeDesativar({ ehAdministrador: false, outrosAdministradoresAtivos: 3, peloEnv: true })],
      [false, true, true, false],
    );

    const funcao = await salvarFuncao({ nome: "ZZ-AC Gravada", descricao: "teste", permissoes: { "tela.produtos": "ver" } }, quem);
    conferir("criar funcao", funcao.ok, true);
    conferir("nome de funcao repetido, sem caixa", (await salvarFuncao({ nome: "zz-ac gravada" }, quem)).erros?.nome, "Já existe uma função com este nome.");
    const editada = await salvarFuncao({ id: funcao.id, nome: "ZZ-AC Gravada", permissoes: { "tela.produtos": "editar", "dado.custo": "ver" } }, quem);
    conferir("editar troca as permissoes por inteiro", [editada.ok, (await prisma.permissaoDaFuncao.findMany({ where: { funcaoId: funcao.id }, orderBy: { recurso: "asc" } })).map((p) => `${p.recurso}=${p.nivel}`)], [true, ["dado.custo=ver", "tela.produtos=editar"]]);
    const fixa = await prisma.funcaoRise.create({ data: { nome: "ZZ-AC Fixa", fixa: true } });
    conferir("a fixa nao se edita nem se exclui", [(await salvarFuncao({ id: fixa.id, nome: "ZZ-AC Fixa" }, quem)).erro, (await excluirFuncao(fixa.id, quem)).erro], ["A função Administrador não se edita.", "A função Administrador não se exclui."]);

    const usuario = await salvarUsuario({ login: "zz-ac-g1", nome: "G1", ativo: true, funcoes: [funcao.id], excecoes: [] }, quem);
    conferir("criar usuario", usuario.ok, true);
    conferir("login repetido", (await salvarUsuario({ login: "ZZ-AC-G1", nome: "Outro", ativo: true }, quem)).erros?.login, "Já existe um usuário com este login.");
    conferir("funcao que nao existe", (await salvarUsuario({ login: "zz-ac-g2", nome: "G2", ativo: true, funcoes: ["nao-existe"] }, quem)).erros?.funcoes, "Função não encontrada.");
    const env = await prisma.usuarioRise.create({ data: { login: "zz-ac-env", nome: "Env", funcoes: { create: [{ funcaoId: fixa.id }] } } });
    conferir(
      "quem vem do .env nao fica inativo nem perde a funcao fixa",
      [(await salvarUsuario({ id: env.id, login: "zz-ac-env", nome: "Env", ativo: false, funcoes: [fixa.id] }, quem)).erros?.ativo, (await salvarUsuario({ id: env.id, login: "zz-ac-env", nome: "Env", ativo: true, funcoes: [] }, quem)).erros?.ativo],
      ["Este login vem de RISE_AI_ADMINS; tire-o lá primeiro.", "Este login vem de RISE_AI_ADMINS; tire-o lá primeiro."],
    );
    await salvarUsuario({ id: usuario.id, login: "zz-ac-g1", nome: "G1 editado", ativo: false, funcoes: [], excecoes: [{ recurso: "dado.custo", nivel: "nenhum" }] }, quem);
    const depois = await prisma.usuarioRise.findUnique({ where: { id: usuario.id }, include: { funcoes: true, excecoes: true } });
    conferir("editar usuario troca funcoes e excecoes por inteiro", [depois.nome, depois.ativo, depois.funcoes.length, depois.excecoes.map((e) => e.recurso)], ["G1 editado", false, 0, ["dado.custo"]]);
    const excluida = await excluirFuncao(funcao.id, quem);
    conferir("excluir funcao", [excluida.ok, await prisma.funcaoRise.count({ where: { id: funcao.id } })], [true, 0]);
    const trilha = await prisma.auditoriaDeAcesso.findMany({ where: { quem: "zz-ac-dono" }, orderBy: { quando: "asc" } });
    conferir("cada gravacao deixa a trilha, com antes e depois", trilha.map((linha) => linha.oQue), ["funcao.salvar", "funcao.salvar", "usuario.salvar", "usuario.salvar", "funcao.excluir"]);
    conferir("a trilha do usuario editado tem o antes e o depois diferentes", (() => { const linha = trilha[3]; return [linha.antes?.nome, linha.depois?.nome, linha.depois?.ativo]; })(), ["G1", "G1 editado", false]);
    conferir("a exclusao lista quem tinha a funcao", trilha[4].antes?.usuarios, []);
  }

  // --- usuarios e funcoes: o texto do ultimo acesso, no fuso da loja (src/lib/configuracoes/detalhes.js) ---
  {
    const { textoDoUltimoAcesso } = await import("../src/lib/configuracoes/detalhes.js");
    const agora = new Date("2026-10-12T15:00:00Z");
    conferir(
      "ultimo acesso: hoje, ontem, data e nunca (horario de Sao Paulo)",
      [new Date("2026-10-12T12:12:00Z"), new Date("2026-10-11T20:40:00Z"), new Date("2026-10-01T12:00:00Z"), null].map((data) => textoDoUltimoAcesso(data, agora)),
      [
        { texto: "hoje 09:12", titulo: "12/10/2026 09:12" },
        { texto: "ontem 17:40", titulo: "11/10/2026 17:40" },
        { texto: "01/10/26", titulo: "01/10/2026 09:00" },
        { texto: "nunca", titulo: "Ainda não entrou" },
      ],
    );
  }

  // --- matriz: as regras puras da tela da funcao (src/lib/acessos/matriz.js) ---
  {
    const { filtrarRecursos, aplicarTodosDaLista, contarAlteracoes, nivelPorTecla, permissoesParaEnvio } = await import("../src/lib/acessos/matriz.js");
    const { gruposDaMatriz, recursoPorId } = await import("../src/lib/acessos/recursos.js");
    const grupos = gruposDaMatriz();
    const achados = filtrarRecursos(grupos, "CUSTO");
    conferir("a busca atravessa os grupos, sem caixa, e diz o grupo", [achados.some((r) => r.id === "dado.custo"), achados.find((r) => r.id === "dado.custo")?.grupoRotulo], [true, "Dados sensíveis"]);
    conferir("busca sem acento acha com acento", filtrarRecursos(grupos, "relatorios").map((r) => r.id), ["tela.relatorios"]);
    const produtos = grupos.find((g) => g.grupo === "/produtos").recursos;
    const todosVer = aplicarTodosDaLista({ "tela.produtos": "editar", "tela.cadastros": "ver" }, produtos, "ver");
    conferir(
      "todos desta lista: so os visiveis, e acao nao ganha ver",
      [todosVer["tela.produtos"], todosVer["tela.produtos.cadastro"], todosVer["acao.produtos.sincronizarBling"], todosVer["tela.cadastros"]],
      ["ver", "ver", undefined, "ver"],
    );
    conferir("todos desta lista em nenhum tira as linhas", Object.keys(aplicarTodosDaLista({ "tela.produtos": "ver", "tela.cadastros": "ver" }, produtos, "nenhum")), ["tela.cadastros"]);
    conferir(
      "contar alteracoes: nenhum ausente e nenhum presente sao iguais, e recurso fora do catalogo nao quebra",
      [contarAlteracoes({ "tela.produtos": "ver" }, { "tela.produtos": "ver", "dado.custo": "nenhum" }), contarAlteracoes({ "tela.produtos": "ver", "tela.antiga": "ver" }, { "tela.produtos": "editar", "tela.antiga": "ver" })],
      [0, 1],
    );
    conferir(
      "tecla do nivel conforme o tipo",
      [nivelPorTecla(recursoPorId("tela.produtos"), "3"), nivelPorTecla(recursoPorId("acao.vps.deploy"), "1"), nivelPorTecla(recursoPorId("cartao.painel.produtos"), "2"), nivelPorTecla(recursoPorId("dado.custo"), "x")],
      ["excluir", "executar", null, null],
    );
    conferir("para enviar: so o que esta acima de nenhum", permissoesParaEnvio({ "tela.produtos": "ver", "dado.custo": "nenhum" }), { "tela.produtos": "ver" });
  }

  // --- Produtos: o que a pessoa pode fazer no cadastro (pedido do dono em 20/10/2026) ---
  {
    const { acessosDoCadastro } = await import("../src/lib/acessos/produto.js");
    const com = (...ids) => (id, nivel) => ids.includes(`${id}:${nivel}`) || (nivel === "ver" && ids.includes(`${id}:editar`));
    const TUDO = ["tela.produtos.cadastro:editar", "dado.custo:ver", "dado.concorrentes:ver", "dado.margem:ver", "acao.produtos.gerarTextoComIA:executar", "tela.cadastros.fornecedores:editar", "tela.cadastros.concorrentes:editar"];
    conferir("quem edita com todos os dados: tudo liberado e margem sempre visivel", acessosDoCadastro(com(...TUDO)), {
      editar: true, custo: true, concorrentes: true, referencias: true, ia: true, margem: "sempre", cadastrarFornecedor: true, cadastrarConcorrente: true, produzir: false,
    });
    conferir(
      "so ver: formulario somente leitura, sem ferramentas, margem atras do olho",
      acessosDoCadastro(com("tela.produtos.cadastro:ver", "dado.custo:ver", "dado.concorrentes:ver", "dado.margem:ver")),
      { editar: false, custo: true, concorrentes: true, referencias: false, ia: false, margem: "olho", cadastrarFornecedor: false, cadastrarConcorrente: false, produzir: false },
    );
    conferir(
      "a margem exige Margem E Custo: sem um deles nao ha nem o olho",
      [
        acessosDoCadastro(com("tela.produtos.cadastro:ver", "dado.margem:ver")).margem,
        acessosDoCadastro(com("tela.produtos.cadastro:editar", "dado.custo:ver")).margem,
        acessosDoCadastro(com("tela.produtos.cadastro:editar", "dado.margem:ver", "dado.custo:ver")).margem,
      ],
      ["nenhuma", "nenhuma", "sempre"],
    );
    conferir(
      "as ferramentas de referencia exigem Editar, Custo E Concorrentes; a IA exige Editar E a acao",
      [
        acessosDoCadastro(com("tela.produtos.cadastro:editar", "dado.custo:ver")).referencias,
        acessosDoCadastro(com("tela.produtos.cadastro:editar", "dado.concorrentes:ver")).referencias,
        acessosDoCadastro(com("tela.produtos.cadastro:editar", "acao.produtos.gerarTextoComIA:executar")).ia,
        acessosDoCadastro(com("tela.produtos.cadastro:ver", "acao.produtos.gerarTextoComIA:executar")).ia,
      ],
      [false, false, true, false],
    );
    conferir(
      "o cadastro rapido exige Editar E editar a secao do tipo em Cadastros",
      [
        acessosDoCadastro(com("tela.produtos.cadastro:editar")).cadastrarFornecedor,
        acessosDoCadastro(com("tela.produtos.cadastro:editar", "tela.cadastros.fornecedores:editar")).cadastrarFornecedor,
        acessosDoCadastro(com("tela.produtos.cadastro:ver", "tela.cadastros.concorrentes:editar")).cadastrarConcorrente,
      ],
      [false, true, false],
    );
    const { projetarParaAcessos } = await import("../src/lib/produtoParaFormulario.js");
    const dados = {
      produto: { fornecedorRascunho: { nome: "X" }, composicao: [{ sku: "A", custo: 5, fornecedor: "F", quantidade: 1 }] },
      fornecedores: [{ nome: "F" }],
      concorrentes: [{ nome: "C" }],
    };
    const semNada = projetarParaAcessos(dados, { custo: false, concorrentes: false });
    conferir(
      "sem Custo e sem Concorrentes: nada disso sai do servidor para a tela",
      [semNada.fornecedores, semNada.concorrentes, semNada.produto.fornecedorRascunho, semNada.produto.composicao[0].custo, semNada.produto.composicao[0].fornecedor],
      [[], [], null, null, null],
    );
    conferir("com os dois dados os dados seguem como estao", projetarParaAcessos(dados, { custo: true, concorrentes: true }), dados);
    conferir("o objeto recebido nao e alterado", [dados.fornecedores.length, dados.produto.composicao[0].custo], [1, 5]);
  }

  // --- Lancamento 2: o Painel filtrado pela funcao (spec §5.6) ---
  {
    console.log("\nPainel");
    const { cartoesDoPainel, avisoDoPainel } = await import("../src/lib/acessos/painel.js");
    conferir("sem nada liberado, nenhum cartao", cartoesDoPainel(() => false), { produtos: false, anunciosPublicados: false, anunciosComErro: false, blocos: false, algum: false });
    conferir(
      "so o cartao de produtos",
      cartoesDoPainel((id) => id === "cartao.painel.produtos"),
      { produtos: true, anunciosPublicados: false, anunciosComErro: false, blocos: false, algum: true },
    );
    const naoCadastrado = { texto: "Seu login ainda não foi cadastrado no Rise. Peça acesso ao administrador.", tom: "neutro" };
    conferir("login nao cadastrado", avisoDoPainel({ estado: "nao-cadastrado" }), naoCadastrado);
    conferir("login inativo vale como nao cadastrado", avisoDoPainel({ estado: "inativo" }), naoCadastrado);
    conferir("cadastrado sem nada liberado", avisoDoPainel({ estado: "ok" }), { texto: "Nada liberado para o seu acesso ainda. Peça ao administrador.", tom: "neutro" });
    conferir(
      "sem administrador na VPS e erro real",
      avisoDoPainel({ estado: "nao-cadastrado", semAdministrador: true }),
      { texto: "O Rise está sem administrador. Na VPS, rode npm run acessos:admin -- <login>.", tom: "erro" },
    );
    conferir("banco fora do ar", avisoDoPainel({ estado: "erro-banco" }), { texto: "Não foi possível ler os acessos no banco.", tom: "erro" });
  }

  // --- Lancamento 2: a lista de Produtos e os arquivos (dados sensiveis cortados no servidor) ---
  {
    console.log("\nLista de Produtos");
    const { acessosDaListaDeProdutos, projetarProdutoDaLista, ordemPermitida, pastaPublica } = await import("../src/lib/acessos/projecoes.js");
    const tudo = () => true;
    const so = (...ids) => (id, nivel) => ids.some(([i, n]) => i === id && ["nenhum", "ver", "executar", "editar", "excluir"].indexOf(nivel) <= ["nenhum", "ver", "executar", "editar", "excluir"].indexOf(n));
    const admin = acessosDaListaDeProdutos(tudo);
    conferir("administrador ve e edita tudo", admin, { editar: true, excluir: true, clonar: true, verLocalizacao: true, editarLocalizacao: true, estoqueExato: true, margem: true, etiquetas: true, imprimirEtiquetas: true });
    const leitor = acessosDaListaDeProdutos(so(["tela.produtos", "ver"]));
    conferir("so ver Produtos: nada de edicao nem dado sensivel", leitor, { editar: false, excluir: false, clonar: false, verLocalizacao: false, editarLocalizacao: false, estoqueExato: false, margem: false, etiquetas: false, imprimirEtiquetas: false });
    const soVeEtiquetas = acessosDaListaDeProdutos(so(["tela.produtos", "ver"], ["tela.estoque.etiquetas", "ver"]));
    conferir("ver Etiquetas sem editar: abre a janela, nao imprime", [soVeEtiquetas.etiquetas, soVeEtiquetas.imprimirEtiquetas], [true, false]);
    const produto = { id: "p1", custo: 10, localizacao: "F9", estoque: 2, precoVenda: 30, pecasDoKit: [{ sku: "A", localizacao: "H2" }] };
    conferir("com tudo liberado a linha segue igual", projetarProdutoDaLista(produto, admin), produto);
    conferir(
      "sem os dados: custo e localizacao saem, estoque vira faixa",
      projetarProdutoDaLista(produto, leitor),
      { id: "p1", custo: null, localizacao: null, estoque: "poucas unidades", precoVenda: 30, pecasDoKit: [{ sku: "A", localizacao: null }] },
    );
    conferir("estoque 0 e 50 viram as faixas", [0, 50].map((estoque) => projetarProdutoDaLista({ ...produto, estoque }, leitor).estoque), ["em falta", "disponível"]);
    conferir("o objeto recebido nao e alterado", produto.custo, 10);
    conferir("ordenar por localizacao sem o dado volta a ordem padrao", [ordemPermitida("localizacao", leitor), ordemPermitida("preco", leitor), ordemPermitida("localizacao", admin)], ["", "preco", "localizacao"]);
    conferir("ordenar por estoque sem o estoque exato volta a ordem padrao", ordemPermitida("estoque", leitor), "");
    conferir("pastas publicas dos arquivos", ["imagens", "documentos", "certificados", "reserva", "..", ""].map(pastaPublica), [true, true, true, false, false, false]);
  }

  // --- Lancamento 2: Cadastros (secoes por recurso e o dado pessoal do cliente) ---
  {
    console.log("\nCadastros");
    const { recursoDaSecao } = await import("../src/lib/secoesDeCadastros.js");
    const { projetarCliente, pessoalPreservado } = await import("../src/lib/acessos/projecoes.js");
    conferir(
      "cada secao tem o seu recurso",
      ["clientes", "fornecedores", "concorrentes", "transportadoras", "produtos", "marcas", "outra", ""].map(recursoDaSecao),
      ["tela.cadastros.clientes", "tela.cadastros.fornecedores", "tela.cadastros.concorrentes", "tela.cadastros.transportadoras", "tela.produtos", "tela.cadastros.marcas", null, null],
    );
    const comPessoal = () => true;
    const semPessoal = (id) => id !== "dado.pessoalDoCliente";
    const cliente = {
      id: "c1", nome: "ZZ", tipoPessoa: "FISICA", documento: "123", telefones: ["54988990008"], emails: ["a@b.c"], emailsNotaFiscal: ["nf@b.c"],
      enderecos: { geral: { cep: "1" }, entrega: null }, contatos: [{ nome: "X" }], observacoes: "obs", contato: "54 · a@b.c", sexo: "MASCULINO",
    };
    conferir("com o dado pessoal o cliente segue igual", projetarCliente(cliente, comPessoal), cliente);
    conferir(
      "sem o dado pessoal: documento, telefones, e-mails, enderecos, contatos e observacoes saem",
      projetarCliente(cliente, semPessoal),
      { id: "c1", nome: "ZZ", tipoPessoa: "FISICA", sexo: "MASCULINO" },
    );
    conferir("o cliente recebido nao e alterado", cliente.documento, "123");
    // O portal, o rastreio e a obs. da NF entraram como dado pessoal em 24/11/2026.
    const doBanco = {
      documento: "111.444.777-35", observacoes: "do banco", telefone: "54988990008", telefonesAdicionais: ["5433334444"], email: "b@b.c", emailsAdicionais: [], emailsNotaFiscal: ["nf@b.c"],
      emailsRastreio: ["r@b.c"], notaFiscalObservacao: "obs nf", portalUrl: "https://p.b.c", portalUsuario: "u", portalObservacao: "o",
    };
    const doFormulario = {
      documento: "", observacoes: null, telefone: null, telefonesAdicionais: [], email: null, emailsAdicionais: [], emailsNotaFiscal: [],
      emailsRastreio: [], notaFiscalObservacao: null, portalUrl: null, portalUsuario: null, portalObservacao: null,
    };
    conferir("sem o dado: os campos pessoais vem do banco, nunca do formulario", pessoalPreservado(doBanco, { ...doFormulario, nome: "Novo" }, semPessoal), { ...doBanco, nome: "Novo" });
    conferir("sem o dado e sem cliente no banco: nada pessoal entra", pessoalPreservado(null, { ...doBanco, nome: "N" }, semPessoal), { documento: null, observacoes: null, telefone: null, telefonesAdicionais: [], email: null, emailsAdicionais: [], emailsNotaFiscal: [], emailsRastreio: [], notaFiscalObservacao: null, portalUrl: null, portalUsuario: null, portalObservacao: null, nome: "N" });
    conferir("com o dado: valem os do formulario", pessoalPreservado(doBanco, doFormulario, comPessoal), doFormulario);
  }

  // --- Lancamento 2: Canais de Venda (editores do ML e da LI) ---
  {
    console.log("\nCanais de Venda");
    const { acessosDoEditorML, acessosDoEditorLI, projetarContextoML } = await import("../src/lib/acessos/projecoes.js");
    const tudo = () => true;
    const so = (...pares) => (id, nivel) => pares.some(([i, n]) => i === id && n === nivel);
    conferir("administrador: o editor do ML inteiro", acessosDoEditorML(tudo), { editar: true, publicar: true, custos: true, concorrentes: true });
    conferir(
      "so ver o ML: sem editar, publicar, custos nem concorrentes",
      acessosDoEditorML(so(["tela.canaisDeVenda.mercadoLivre", "ver"])),
      { editar: false, publicar: false, custos: false, concorrentes: false },
    );
    conferir(
      "os custos do ML exigem Custo E Margem",
      [
        acessosDoEditorML(so(["dado.custo", "ver"])).custos,
        acessosDoEditorML(so(["dado.custo", "ver"], ["dado.margem", "ver"])).custos,
      ],
      [false, true],
    );
    conferir(
      "publicar no ML exige editar E a acao",
      [
        acessosDoEditorML(so(["acao.mercadoLivre.publicar", "executar"])).publicar,
        acessosDoEditorML(so(["acao.mercadoLivre.publicar", "executar"], ["tela.canaisDeVenda.mercadoLivre", "editar"])).publicar,
      ],
      [false, true],
    );
    conferir("administrador: o editor da LI inteiro", acessosDoEditorLI(tudo), { editar: true, sincronizar: true, concorrentes: true });
    conferir(
      "sincronizar a LI exige editar E a acao",
      [
        acessosDoEditorLI(so(["acao.lojaIntegrada.sincronizar", "executar"])).sincronizar,
        acessosDoEditorLI(so(["acao.lojaIntegrada.sincronizar", "executar"], ["tela.canaisDeVenda.lojaIntegrada", "editar"])).sincronizar,
      ],
      [false, true],
    );
    const contexto = { produtos: { p1: { id: "p1", sku: "A", custo: { valor: 10, origem: "fornecedor padrão" } }, p2: { id: "p2", sku: "B", custo: null } }, categoria: undefined };
    conferir("com o custo o contexto do ML segue igual", projetarContextoML(contexto, tudo), contexto);
    conferir(
      "sem o custo: o custo de cada produto do contexto vira nulo",
      projetarContextoML(contexto, so(["dado.margem", "ver"])),
      { produtos: { p1: { id: "p1", sku: "A", custo: null }, p2: { id: "p2", sku: "B", custo: null } }, categoria: undefined },
    );
    conferir("o contexto recebido nao e alterado", contexto.produtos.p1.custo.valor, 10);
  }

  // --- Lancamento 2: Scraper (a aba de cada tipo de fonte segue o dado sensivel) ---
  {
    console.log("\nScraper");
    const { abasDoScraper, abaDoTipoDeFonte } = await import("../src/lib/acessos/projecoes.js");
    const so = (...ids) => (id, nivel) => nivel === "ver" && ids.includes(id);
    conferir(
      "as abas nas quatro combinacoes de custo e concorrentes",
      [so("dado.custo", "dado.concorrentes"), so("dado.custo"), so("dado.concorrentes"), so()].map(abasDoScraper),
      [["fornecedores", "concorrentes"], ["fornecedores"], ["concorrentes"], []],
    );
    conferir(
      "a aba de cada tipo de fonte (OUTRO conta como concorrente, como na tela)",
      ["FORNECEDOR", "CONCORRENTE", "OUTRO", undefined].map(abaDoTipoDeFonte),
      ["fornecedores", "concorrentes", "concorrentes", "concorrentes"],
    );
  }

  // --- Lancamento 2: "Ver como" e a aba Historico ---
  {
    console.log("\nVer como e Historico");
    const { retratoDoAcesso, resumoDaMudanca } = await import("../src/lib/acessos/verComo.js");
    const { resolverPermissoes } = await import("../src/lib/acessos/resolucao.js");
    const { historicoDoUsuario } = await import("../src/lib/acessos/banco.js");
    const funcao = { permissoes: [{ recurso: "tela.cadastros", nivel: "ver" }, { recurso: "tela.cadastros.clientes", nivel: "editar" }] };
    const retrato = retratoDoAcesso(resolverPermissoes({ funcoes: [funcao] }));
    conferir(
      "Cadastros em ver com Clientes em editar: so esse bloco, com a sub-tela",
      retrato.blocos,
      [{ rotulo: "Cadastros", nivel: "ver", subs: [{ rotulo: "Clientes", nivel: "editar" }] }],
    );
    conferir("sem cartoes, dados, acoes nem capacidades", [retrato.cartoes, retrato.dados, retrato.acoes, retrato.capacidades], [[], [], [], []]);
    const doAdministrador = retratoDoAcesso(resolverPermissoes({ administrador: true }));
    const { RECURSOS } = await import("../src/lib/acessos/recursos.js");
    conferir(
      "o Administrador ve todos os blocos, na ordem do catalogo",
      doAdministrador.blocos.map((bloco) => bloco.rotulo),
      RECURSOS.filter((recurso) => recurso.tipo === "tela" && !recurso.pai).map((recurso) => recurso.rotulo),
    );
    conferir("o Administrador tem todos os dados sensiveis", doAdministrador.dados.length, RECURSOS.filter((recurso) => recurso.tipo === "dado").length);
    conferir(
      "resumo da mudanca: so a lista de funcoes que mudou, como texto ordenado",
      resumoDaMudanca({ nome: "Andrea", funcoes: ["Atendimento"] }, { nome: "Andrea", funcoes: ["Vendas", "Atendimento"] }),
      [{ campo: "Funções", antes: "Atendimento", depois: "Atendimento, Vendas" }],
    );
    conferir("resumo de um registro novo e de uma lista igual em outra ordem", [resumoDaMudanca(null, { ativo: true }), resumoDaMudanca({ funcoes: ["b", "a"] }, { funcoes: ["a", "b"] })], [[{ campo: "Ativo", antes: "—", depois: "Sim" }], []]);

    const { Prisma } = await import("@/generated/prisma/client");
    const usuario = await prisma.usuarioRise.create({ data: { login: "zz-ac-historico", nome: "ZZ Historico" } });
    const quando = (minutos) => new Date(Date.UTC(2026, 9, 22, 12, minutos));
    await prisma.auditoriaDeAcesso.createMany({
      data: [
        { quem: "zz-ac-dono", oQue: "usuario.salvar", alvo: usuario.id, quando: quando(1), antes: Prisma.DbNull, depois: { nome: "ZZ Historico", ativo: true } },
        { quem: "zz-ac-dono", oQue: "acessos.login.senha", alvo: "zz-ac-historico", quando: quando(2), antes: Prisma.DbNull, depois: { nome: "ZZ" } },
        { quem: "zz-ac-dono", oQue: "usuario.salvar", alvo: usuario.id, quando: quando(3), antes: { ativo: true }, depois: { ativo: false } },
        { quem: "zz-ac-dono", oQue: "usuario.salvar", alvo: "outro-alvo", quando: quando(4), antes: Prisma.DbNull, depois: { ativo: true } },
      ],
    });
    const historico = await historicoDoUsuario(usuario.id);
    conferir("historico: as 3 do usuario (uma pelo login), a mais recente primeiro", [historico.total, historico.linhas.map((linha) => linha.oQue)], [3, ["Usuário salvo", "Senha definida", "Usuário salvo"]]);
    conferir("historico: o que mudou em cada linha", historico.linhas[0].mudancas, [{ campo: "Ativo", antes: "Sim", depois: "Não" }]);
    conferir("historico de quem nao existe: vazio", (await historicoDoUsuario("nao-existe")).total, 0);
    const { verComo } = await import("../src/lib/acessos/banco.js");
    const funcaoDeTeste = await prisma.funcaoRise.create({ data: { nome: "ZZ-AC Ver como", permissoes: { create: funcao.permissoes } } });
    const daFuncao = await verComo("funcao", funcaoDeTeste.id);
    conferir("ver como da funcao: o mesmo retrato da resolucao", [daFuncao.nome, daFuncao.retrato.blocos], ["ZZ-AC Ver como", retrato.blocos]);
    await prisma.usuarioRise.update({ where: { id: usuario.id }, data: { ativo: false, funcoes: { create: [{ funcaoId: funcaoDeTeste.id }] } } });
    const doInativo = await verComo("usuario", usuario.id, { env: {} });
    conferir("ver como de quem esta inativo: nao ve nada", [doInativo.estado, doInativo.retrato.blocos], ["inativo", []]);
    conferir("ver como de tipo desconhecido ou id que nao existe: nada", [await verComo("outro", usuario.id), await verComo("usuario", "nao-existe")], [null, null]);
    await prisma.funcaoRise.delete({ where: { id: funcaoDeTeste.id } });
    // Os registros deste bloco saem aqui: o bloco do login de entrada, abaixo, conta as auditorias de senha.
    await prisma.auditoriaDeAcesso.deleteMany({ where: { alvo: { in: [usuario.id, "zz-ac-historico", "outro-alvo"] } } });
    await prisma.usuarioRise.delete({ where: { id: usuario.id } });
  }

  // --- Lancamento 2: Indicadores (os valores do estoque seguem custo e financeiro) ---
  {
    console.log("\nIndicadores");
    const { cartoesDosIndicadores } = await import("../src/lib/acessos/projecoes.js");
    const so = (...ids) => (id, nivel) => nivel === "ver" && ids.includes(id);
    conferir(
      "custo e financeiro nas quatro combinacoes",
      [so("dado.custo", "dado.financeiro"), so("dado.financeiro"), so("dado.custo"), so()].map(cartoesDosIndicadores),
      [
        { custo: true, receita: true, algum: true },
        { custo: false, receita: true, algum: true },
        { custo: false, receita: false, algum: false },
        { custo: false, receita: false, algum: false },
      ],
    );
  }

  // --- guarda estatico (lancamentos 1 e 2): toda pagina, layout, rota e arquivo de acoes de src/app confere o acesso ---
  {
    const { readFileSync, readdirSync, statSync } = await import("node:fs");
    const { join } = await import("node:path");
    const { fileURLToPath } = await import("node:url");
    const raiz = fileURLToPath(new URL("../", import.meta.url));
    const ler = (caminho) => readFileSync(join(raiz, caminho), "utf8");
    const arquivosDe = (pasta) =>
      readdirSync(join(raiz, pasta)).flatMap((nome) => {
        const caminho = `${pasta}/${nome}`;
        return statSync(join(raiz, caminho)).isDirectory() ? arquivosDe(caminho) : [caminho];
      });
    const ehAlvo = (caminho) => ["/page.jsx", "/layout.jsx", "/route.js"].some((fim) => caminho.endsWith(fim)) || ler(caminho).startsWith('"use server"');
    const alvos = arquivosDe("src/app").filter((caminho) => caminho.endsWith(".js") || caminho.endsWith(".jsx")).filter(ehAlvo);
    // Arquivo de acoes guardado FUNCAO A FUNCAO (negarSemAcesso e afins): cada export confere nas primeiras linhas. As
    // que delegam a outra funcao ja guardada ficam na lista (excluirProdutos chama excluirProduto, que confere).
    const DELEGAM = ["excluirProdutos"];
    const cadaExportConfere = (fonte) => {
      const pedacos = fonte.split(/^export async function /m).slice(1);
      return (
        pedacos.length > 0 &&
        pedacos.every((pedaco) => {
          const nome = pedaco.slice(0, pedaco.indexOf("("));
          return DELEGAM.includes(nome) || /negarSem|podeAgora/.test(pedaco.split(/\r?\n/).slice(0, 7).join(" "));
        })
      );
    };
    // `exigirTokenMcp(` (o /mcp): o login vem do token do Rise, e o portao monta a sessao de Acessos dele a cada chamada.
    const confere = (fonte) =>
      (/negarSemAcessos?\(/.test(fonte) && cadaExportConfere(fonte)) ||
      fonte.includes("exigirAcessoNaPagina(") ||
      fonte.includes("executarComAcesso(") ||
      (fonte.includes("sessaoDeAcessos(") && fonte.includes("recusarRota(")) ||
      fonte.includes("exigirTokenMcp(") ||
      // As duas rotas da extensao do AliExpress: autenticam pela chave da extensao (sem sessao), como o /mcp pelo token.
      fonte.includes("conferirChaveDaExtensao(") ||
      // As tres rotas do programa de impressao de etiquetas do PC (02/12/2026): autenticam pela chave da impressora
      // (src/lib/etiquetas/chave.js), sem sessao, como as extensoes.
      fonte.includes("conferirChaveDaImpressora(") ||
      // O QR das etiquetas (02/12/2026): publico de proposito, so devolve o 302 para a pagina do produto na loja.
      fonte.includes("destinoDoQr(") ||
      // A rota dos webhooks dos canais (Pedidos de venda, fase 2): confere quem mandou (assinatura do Bling, token da LI,
      // conta e app do ML) em src/lib/pedidos/webhooks.js, sem sessao, e so grava na fila.
      fonte.includes("conferirNotificacao(") ||
      // O link publico do pedido de compra (07/11/2026): quem autoriza e a chave aleatoria do link (src/lib/compras/linkPublico.js).
      fonte.includes("pedidoPelaChavePublica(") ||
      // O link publico da proposta e o PDF assinado dele (12/11 e 17/11/2026): quem autoriza e a chave aleatoria do link
      // (src/lib/propostas/linkPublico.js).
      fonte.includes("propostaPelaChavePublica(") ||
      // O link publico do pedido de venda e o PDF dele (24/12/2026), no mesmo molde: quem autoriza e a chave aleatoria
      // do link (src/lib/pedidos/linkPublico.js).
      fonte.includes("vendaPelaChavePublica(");
    // Sem recurso de proposito: o layout raiz MONTA a sessao (o menu e o rodape), e o Sair e de quem esta logado. As quatro do
    // protocolo OAuth/MCP sao publicas por desenho (o Claude e o ChatGPT chegam sem login do Tinyauth): os metadados nao tem
    // segredo, o registro nao da acesso a nada, e o token exige o codigo + PKCE. Quem autentica o /mcp e src/lib/mcp/portao.js.
    const SEM_RECURSO = [
      "src/app/layout.jsx",
      // O Painel e de todos (spec §5.6): nao da 404, filtra por cartao (asserção propria abaixo).
      "src/app/page.jsx",
      "src/app/api/sair/route.js",
      "src/app/.well-known/oauth-protected-resource/[[...resto]]/route.js",
      "src/app/.well-known/oauth-authorization-server/route.js",
      "src/app/mcp/oauth/register/route.js",
      "src/app/mcp/oauth/token/route.js",
    ];
    conferir("o guarda olha todas as paginas, layouts, rotas e acoes de src/app", alvos.length >= 60, true);
    conferir("o Painel le a sessao e filtra pelos cartoes", ["sessaoDeAcessos(", "cartoesDoPainel("].map((trecho) => ler("src/app/page.jsx").includes(trecho)), [true, true]);
    conferir(
      // Lancamento 2 (22/10/2026): a lista de excecoes do lancamento 1 esvaziou e saiu; todo o Rise confere o acesso.
      "todo alvo fora de SEM_RECURSO confere o acesso",
      alvos.filter((caminho) => !SEM_RECURSO.includes(caminho) && !confere(ler(caminho))),
      [],
    );
    // Decisao C1 do dono (20/10/2026): o chat interno saiu da tela; o acesso pelo Claude/ChatGPT e pelo /mcp.
    {
      const { existsSync } = await import("node:fs");
      const doChat = ["src/app/rise-ai/[conversaId]/page.jsx", "src/app/api/rise-ai/conversar/route.js", "src/app/api/rise-ai/parar/route.js", "src/components/riseAi/Chat.jsx", "src/components/riseAi/ListaDeConversas.jsx", "src/components/riseAi/ControlesDaConversa.jsx", "src/components/riseAi/fluxo.js"];
      conferir("o chat interno saiu (paginas, rotas e componentes)", doChat.filter((caminho) => existsSync(join(raiz, caminho))), []);
      conferir("nenhuma tela importa o chat", alvos.filter((caminho) => /riseAi\/(Chat|ListaDeConversas|ControlesDaConversa)"/.test(ler(caminho))), []);
    }
    const servidor = ler("src/lib/acessos/servidor.js");
    conferir("a sessao do servidor monta, grava o ultimo acesso e responde 404", ["montarSessao(", "precisaGravarAcesso(", "notFound("].map((trecho) => servidor.includes(trecho)), [true, true, true]);
    conferir("src/lib/sessao.js continua sem import (o layout, o /api/sair e o teste:vps dependem disso)", ler("src/lib/sessao.js").includes("import "), false);
  }

  // --- O login do Tinyauth pelo Rise (Opcao 1 do dono, 20/10/2026): o arquivo de usuarios que o Tinyauth le ---
  {
    console.log("\nLogin do Tinyauth");
    const { mkdtemp, readFile, rm, writeFile, stat } = await import("node:fs/promises");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const bcrypt = (await import("bcryptjs")).default;
    const login = await import("../src/lib/acessos/loginTinyauth.js");
    const pasta = await mkdtemp(join(tmpdir(), "zz-ac-tinyauth-"));
    const arquivo = join(pasta, "usuarios");
    const env = { TINYAUTH_AUTH_USERS: "Maicol:$2y$05$abcdefghijklmnopqrstuuabcdefghijklmnopqrstuvwxyzABCDE" };
    const opcoes = { arquivo, env, quem: "zz-ac-dono" };
    try {
      await writeFile(arquivo, "");
      conferir("nomes do .env (quebra-vidro), sem diferenciar maiusculas", [...login.nomesDoEnv(env)], ["maicol"]);
      conferir("nome de entrada: letras, numeros, ponto, hifen e sublinhado; 2 a 40", ["Andrea", "andrea.s", "a", "and rea", "and:rea", "x".repeat(41)].map(login.nomeDeEntradaValido), [true, true, false, false, false, false]);

      const criado = await login.definirSenha({ login: "zz-ac-andrea", nome: "ZZ-AC-Andrea", senha: "segredo-1" }, opcoes);
      const linhas = (await readFile(arquivo, "utf8")).split("\n").filter(Boolean);
      conferir("definir: uma linha nome:codigo (bcrypt, $ simples), com o nome como foi escrito", [criado.ok, linhas.length, linhas[0].split(":")[0], /^\$2[aby]\$10\$.{53}$/.test(linhas[0].slice(linhas[0].indexOf(":") + 1))], [true, 1, "ZZ-AC-Andrea", true]);
      conferir("o codigo confere com a senha (e nao com outra)", [bcrypt.compareSync("segredo-1", linhas[0].split(":").slice(1).join(":")), bcrypt.compareSync("outra", linhas[0].split(":").slice(1).join(":"))], [true, false]);
      conferir("o arquivo nunca tem a senha em texto", (await readFile(arquivo, "utf8")).includes("segredo-1"), false);
      conferir("estado: gerido pelo Rise, com o nome de entrada", await login.estadoDoLogin("zz-ac-andrea", opcoes), { onde: "rise", nome: "ZZ-AC-Andrea" });

      await login.definirSenha({ login: "zz-ac-andrea", nome: "zz-ac-andrea", senha: "segredo-2" }, opcoes);
      const trocadas = (await readFile(arquivo, "utf8")).split("\n").filter(Boolean);
      conferir("trocar a senha (e a escrita do nome) nao duplica a linha", [trocadas.length, trocadas[0].split(":")[0], bcrypt.compareSync("segredo-2", trocadas[0].split(":").slice(1).join(":"))], [1, "zz-ac-andrea", true]);

      const recusas = await Promise.all([
        login.definirSenha({ login: "zz-ac-andrea", nome: "Outra", senha: "x" }, opcoes),
        login.definirSenha({ login: "zz-ac-andrea", nome: "zz-ac-andrea", senha: "" }, opcoes),
        login.definirSenha({ login: "zz-ac-andrea", nome: "zz-ac-andrea", senha: "é".repeat(40) }, opcoes),
        login.definirSenha({ login: "maicol", nome: "Maicol", senha: "nova" }, opcoes),
        login.definirSenha({ login: "zz-ac-andrea", nome: "zz ac", senha: "x" }, opcoes),
      ]);
      conferir(
        "recusas: nome que nao e o login, senha vazia, senha acima de 72 bytes, login do .env e nome invalido",
        recusas.map((resultado) => [resultado.ok, Object.keys(resultado.erros ?? {})[0] ?? null]),
        [[false, "nome"], [false, "senha"], [false, "senha"], [false, "geral"], [false, "nome"]],
      );
      conferir("a recusa do .env diz o porque", recusas[3].erro, "Este login entra pelo .env da VPS (reserva de emergência): troque a senha pelo script deploy/usuario-tinyauth.sh.");
      conferir("estado do login do .env e de quem nao tem", [await login.estadoDoLogin("maicol", opcoes), await login.estadoDoLogin("zz-ac-ninguem", opcoes)], [{ onde: "env", nome: "Maicol" }, { onde: "nenhum", nome: null }]);

      await login.definirSenha({ login: "zz-ac-beto", nome: "zz-ac-beto", senha: "b" }, opcoes);
      conferir("remover tira so a linha dele", [(await login.removerLogin("zz-ac-andrea", opcoes)).removido, (await login.lerLogins({ arquivo })).map((linha) => linha.nome)], [true, ["zz-ac-beto"]]);
      conferir("remover quem nao tem login nao mexe no arquivo", (await login.removerLogin("zz-ac-andrea", opcoes)).removido, false);
      conferir("linha estranha no arquivo e ignorada na leitura e some na proxima gravacao", await (async () => {
        await writeFile(arquivo, `${(await readFile(arquivo, "utf8")).trim()}\nlixo sem codigo\n\n`);
        await login.definirSenha({ login: "zz-ac-cida", nome: "zz-ac-cida", senha: "c" }, opcoes);
        return (await readFile(arquivo, "utf8")).split("\n").filter(Boolean).map((linha) => linha.split(":")[0]);
      })(), ["zz-ac-beto", "zz-ac-cida"]);
      conferir("o arquivo fica legivel pelo Tinyauth (644)", ((await stat(arquivo)).mode & 0o777).toString(8), process.platform === "win32" ? ((await stat(arquivo)).mode & 0o777).toString(8) : "644");
      const auditorias = await prisma.auditoriaDeAcesso.findMany({ where: { quem: "zz-ac-dono", oQue: { startsWith: "acessos.login" } }, orderBy: { quando: "asc" } });
      conferir(
        "cada mudanca entra na auditoria, sem a senha nem o codigo",
        [auditorias.map((linha) => linha.oQue), JSON.stringify(auditorias).includes("segredo"), JSON.stringify(auditorias).includes("$2")],
        [["acessos.login.senha", "acessos.login.senha", "acessos.login.senha", "acessos.login.remover", "acessos.login.senha"], false, false],
      );
      conferir("sem o arquivo (o Tinyauth nao sobe sem ele), a gravacao o cria", await (async () => {
        await rm(arquivo);
        await login.definirSenha({ login: "zz-ac-beto", nome: "zz-ac-beto", senha: "b" }, opcoes);
        return (await login.lerLogins({ arquivo })).map((linha) => linha.nome);
      })(), ["zz-ac-beto"]);
    } finally {
      await rm(pasta, { recursive: true, force: true });
    }
  }

  // (os blocos das tarefas seguintes entram aqui, antes do finally)
} catch (erro) {
  falhas++;
  console.error("FALHA inesperada:", erro);
} finally {
  await limpar().catch((erro) => console.error("limpeza falhou:", erro));
  await prisma.$disconnect();
}

console.log(falhas === 0 ? "\nTudo certo." : `\n${falhas} falha(s).`);
process.exit(falhas === 0 ? 0 : 1);
