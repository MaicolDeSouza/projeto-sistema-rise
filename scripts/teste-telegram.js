import "dotenv/config";

/**
 * Testes da Entrega C1 do Rise AI, os avisos no Telegram (spec docs/superpowers/specs/2026-10-12-rise-ia-agente-design.md,
 * §7 Entrega C; plano docs/superpowers/plans/2026-10-22-rise-ia-entrega-c1-telegram.md).
 *
 *   npm run teste:telegram
 *
 * Postgres local, SEM rede: o Telegram e falso (scripts/lib/telegramFalso.js) e a unica chamada "de verdade" vai a um
 * host `.invalid`, so para ver a linha de log. So escreve usuarios `zz-tg-*`, avisos com chave ou chat `zz-tg-*`,
 * produtos `ZZ-TG-*` e a auditoria feita por `zz-tg-*`; a Conexao TELEGRAM e a ConfiguracaoIA do dono sao lidas no
 * comeco e devolvidas no fim.
 */

const { register } = await import("node:module");
const { pathToFileURL } = await import("node:url");
register(new URL("./resolver-alias.js", import.meta.url), pathToFileURL("./"));

const { prisma } = await import("../src/lib/db.js");

let falhas = 0;
let total = 0;
function conferir(nome, obtido, esperado) {
  total++;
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
  if (prisma.avisoTelegram) {
    await prisma.avisoTelegram.deleteMany({ where: { OR: [{ chave: { startsWith: "zz-tg-" } }, { chatId: { startsWith: "zz-tg-" } }] } });
  }
  const produtosDeTeste = (await prisma.produto.findMany({ where: { sku: { startsWith: "ZZ-TG-" } }, select: { id: true } })).map((p) => p.id);
  if (prisma.avisoTelegram && produtosDeTeste.length) {
    await prisma.avisoTelegram.deleteMany({ where: { OR: produtosDeTeste.map((id) => ({ chave: { startsWith: `produto-zerou:${id}:` } })) } });
  }
  // As vendas de teste (a nova venda com foto): os itens saem junto (Cascade), e antes dos produtos.
  await prisma.pedidoDeVenda.deleteMany({ where: { idExterno: { startsWith: "ZZ-TG-" } } });
  // O pedido de compra do insumo de teste sai antes do produto e do fornecedor.
  await prisma.pedidoDeCompra.deleteMany({ where: { fornecedor: { nome: { startsWith: "ZZ-TG " } } } });
  await prisma.produto.deleteMany({ where: { sku: { startsWith: "ZZ-TG-" } } });
  await prisma.contaFinanceira.deleteMany({ where: { nomeDaPessoa: { startsWith: "ZZ TG " } } });
  await prisma.fornecedor.deleteMany({ where: { nome: { startsWith: "ZZ-TG " } } });
  await prisma.contaAPagar.deleteMany({ where: { nomeDoCredor: { startsWith: "ZZ PAG TG " } } });
  await prisma.gastoIA.deleteMany({ where: { referencia: { startsWith: "zz-tg-" } } });
  await prisma.job.deleteMany({ where: { payload: { path: ["zzTg"], equals: true } } });
  await prisma.auditoriaDeAcesso.deleteMany({ where: { quem: { startsWith: "zz-tg-" } } });
  await prisma.usuarioFuncao.deleteMany({ where: { usuario: { login: { startsWith: "zz-tg-" } } } });
  await prisma.usuarioRise.deleteMany({ where: { login: { startsWith: "zz-tg-" } } });
  await prisma.funcaoRise.deleteMany({ where: { nome: { startsWith: "ZZ TG " } } });
  await prisma.logIntegracao.deleteMany({ where: { servico: "TELEGRAM", endpoint: { contains: "teste-rise.invalid" } } }).catch(() => null);
}

// O que e do dono e volta no fim, como esta. A linha de base dos produtos zerados (avisos.js) tambem: o teste a
// refaz, e sem devolver o dono perderia a dele (ou ganharia uma que nunca pediu).
const inicioDoTeste = new Date();
const baseDoDono = await prisma.avisoTelegram.findUnique({ where: { chave: "produto-zerou-base" } }).catch(() => null);
const conexaoDoDono = await prisma.conexao.findUnique({ where: { servico: "TELEGRAM" } }).catch(() => null);
const configuracaoDoDono = await prisma.configuracaoIA.findUnique({ where: { id: "unica" } });
const configFinanceiraDoDono = await prisma.configFinanceira.findUnique({ where: { id: "financeiro" } });

async function devolverODoDono() {
  if (configFinanceiraDoDono) {
    await prisma.configFinanceira.update({ where: { id: "financeiro" }, data: { telegramHora: configFinanceiraDoDono.telegramHora } });
  } else {
    await prisma.configFinanceira.deleteMany({ where: { id: "financeiro" } });
  }
  if (prisma.avisoTelegram) {
    await prisma.avisoTelegram.deleteMany({ where: { chave: "produto-zerou-base" } });
    if (baseDoDono) {
      await prisma.avisoTelegram.create({ data: baseDoDono });
    } else {
      await prisma.avisoTelegram.deleteMany({ where: { chatId: "base", criadoEm: { gte: inicioDoTeste } } });
    }
  }
  if (conexaoDoDono) {
    const { id: _id, servico: _servico, ...dados } = conexaoDoDono;
    await prisma.conexao.upsert({ where: { servico: "TELEGRAM" }, update: dados, create: { servico: "TELEGRAM", ...dados } });
  } else {
    await prisma.conexao.deleteMany({ where: { servico: "TELEGRAM" } }).catch(() => null);
  }
  if (configuracaoDoDono) {
    await prisma.configuracaoIA.update({ where: { id: "unica" }, data: { dados: configuracaoDoDono.dados } });
  } else {
    await prisma.configuracaoIA.deleteMany({ where: { id: "unica" } });
  }
}

await limpar();
try {
  {
    console.log("\nBanco");
    const u = await prisma.usuarioRise.create({ data: { login: "zz-tg-um", nome: "ZZ TG Um", codigoDeVinculoHash: "a".repeat(64), codigoDeVinculoExpiraEm: new Date() } });
    conferir("usuario guarda o hash e a validade do codigo", [u.codigoDeVinculoHash.length, u.codigoDeVinculoExpiraEm instanceof Date], [64, true]);
    await prisma.avisoTelegram.create({ data: { chave: "zz-tg-chave-1", tipo: "produtoZerou", chatId: "zz-tg-chat", texto: "x" } });
    conferir("chave do aviso e unica", await codigoDoErro(prisma.avisoTelegram.create({ data: { chave: "zz-tg-chave-1", tipo: "produtoZerou", chatId: "zz-tg-chat", texto: "y" } })), "P2002");
    conferir("aviso nasce sem envio e com 0 tentativas", (await prisma.avisoTelegram.findUnique({ where: { chave: "zz-tg-chave-1" } })).tentativas, 0);
    conferir("Servico aceita TELEGRAM", (await prisma.logIntegracao.create({ data: { servico: "TELEGRAM", metodo: "GET", endpoint: "https://teste-rise.invalid/bot***/getMe", statusHttp: 200, duracaoMs: 1 } })).servico, "TELEGRAM");
  }

  {
    console.log("\nTexto");
    const { neutralizar, trechoSeguro, mensagemDoAviso, linkAbrirNoRise, LIMITE_DE_LINHAS } = await import("../src/lib/telegram/texto.js");
    conferir("neutraliza @, :// e barra no comeco da linha", neutralizar("/start @fulano http://x.com\n/stop a/b"), "∕start ＠fulano http:∕∕x.com\n∕stop a/b");
    conferir("trecho mascara, achata e corta em 120", trechoSeguro("Cliente 54988990008 " + "a".repeat(200) + "\nfim").length <= 121, true);
    conferir("trecho mascara o telefone", trechoSeguro("liga 54988990008").includes("54988990008"), false);
    conferir("trecho nao tem quebra de linha", trechoSeguro("a\nb\r\nc"), "a b c");
    const zerou = mensagemDoAviso("produtoZerou", { id: "p1", sku: "100101", nome: "Placa Uno" });
    conferir("produto zerou: texto e caminho", zerou, { texto: "Produto zerou: 100101\nPlaca Uno", caminho: "/produtos/p1" });
    const orc = mensagemDoAviso("orcamento", { escopo: "CLIENTES", estado: "esgotado", percentual: 100, tetoBrl: 70 });
    conferir("orcamento esgotado tem 2 linhas", orc.texto.split("\n"), ["IA: orçamento dos clientes em 100% do teto de R$70,00", "Respostas pagas param até o teto subir."]);
    conferir("orcamento em aviso tem 1 linha e vai as configuracoes", [mensagemDoAviso("orcamento", { escopo: "INTERNO", estado: "aviso", percentual: 83, tetoBrl: 30 }).texto, orc.caminho], ["IA: orçamento interno em 83% do teto de R$30,00", "/rise-ai/configuracoes"]);
    // Resumo das 20h (19/11/2026): abre com as vendas do dia, cada canal e o lucro; depois as consultas e a IA. A linha
    // das varreduras saiu em 20/11/2026 (pedido do dono).
    const { LIMITE_DE_LINHAS_DO_RESUMO } = await import("../src/lib/telegram/texto.js");
    // Desde 22/11/2026 (pedido do dono: "A mensagem de produto zerado deve mostrar junto com o relatorio das 20hrs") o
    // resumo fecha com a lista dos produtos que zeraram, no lugar de uma mensagem por produto.
    const restoDoResumo = { dia: "22/10", consultas: 5, anotadas: 2, zerados: [{ sku: "100101", nome: "Placa Uno R3" }, { sku: "130506", nome: "Módulo Relé 5V" }], ia: { gastoBrl: 12.5, tetoBrl: 70 } };
    const vendasDoResumo = { pedidos: 12, valor: 1234.5, lucro: 321, semLucro: 0, canais: [{ canal: "MERCADO_LIVRE", pedidos: 8, valor: 800 }, { canal: "LOJA_INTEGRADA", pedidos: 1, valor: 400 }, { canal: "BLING", pedidos: 0, valor: 0 }] };
    const resumo = mensagemDoAviso("resumoDoDia", { ...restoDoResumo, vendas: vendasDoResumo });
    conferir("o limite de linhas comum continua 4, e o resumo cabe no dele", [LIMITE_DE_LINHAS, resumo.texto.split("\n").length <= LIMITE_DE_LINHAS_DO_RESUMO], [4, true]);
    conferir("resumo: linhas", resumo.texto.split("\n"), [
      "Resumo de 22/10",
      "Vendas do dia: 12 · R$1.234,50",
      "Mercado Livre: 8 vendas · R$800,00",
      "Loja Integrada: 1 venda · R$400,00",
      "Bling: 0 vendas",
      "Lucro do dia: R$321,00",
      "Consultas pelo Claude/ChatGPT: 5 (2 anotadas)",
      "IA no mês: R$12,50 de R$70,00",
      "Produtos que zeraram: 2",
      "• 100101 Placa Uno R3",
      "• 130506 Módulo Relé 5V",
    ]);
    const comZerados = (zerados) => mensagemDoAviso("resumoDoDia", { ...restoDoResumo, vendas: vendasDoResumo, zerados }).texto.split("\n");
    const muitosZerados = (quantos) => Array.from({ length: quantos }, (_, i) => ({ sku: `9000${String(i).padStart(2, "0")}`, nome: "N".repeat(80) }));
    conferir("resumo: nenhum produto zerou", comZerados([]).at(-1), "Produtos que zeraram: nenhum");
    conferir("resumo: aviso de produto zerado desmarcado, sem o bloco", comZerados(null).some((linha) => linha.startsWith("Produtos que zeraram")), false);
    conferir("resumo: quem so tem a contagem mostra o total", comZerados(3).at(-1), "Produtos que zeraram: 3");
    conferir("resumo: 18 zerados mostram 15 e 'e mais 3 produtos'; 16, 'e mais 1 produto'", [comZerados(muitosZerados(18)).filter((linha) => linha.startsWith("• ")).length, comZerados(muitosZerados(18)).at(-1), comZerados(muitosZerados(16)).at(-1)], [15, "e mais 3 produtos", "e mais 1 produto"]);
    conferir("resumo: o nome do produto zerado e cortado em 50", comZerados(muitosZerados(1)).at(-1), `• 900000 ${"N".repeat(50)}…`);
    conferir("resumo: sem a linha das varreduras, mesmo se quem calcula ainda mandar", mensagemDoAviso("resumoDoDia", { ...restoDoResumo, vendas: vendasDoResumo, varreduras: { concluidas: 3, falhas: 1 } }).texto.includes("Varredura"), false);
    conferir("resumo: venda sem custo fica fora do lucro, e o texto diz", mensagemDoAviso("resumoDoDia", { ...restoDoResumo, vendas: { ...vendasDoResumo, semLucro: 2 } }).texto.split("\n")[5], "Lucro do dia: R$321,00 (fora 2 vendas sem custo)");
    conferir("resumo com 5 canais com venda e 18 zerados ainda cabe no limite (sem a linha das paradas, que e a 27a)", mensagemDoAviso("resumoDoDia", { ...restoDoResumo, zerados: muitosZerados(18), vendas: { ...vendasDoResumo, canais: ["MERCADO_LIVRE", "LOJA_INTEGRADA", "BLING", "SHOPEE", "OUTRO"].map((canal) => ({ canal, pedidos: 1, valor: 1 })) } }).texto.split("\n").length, LIMITE_DE_LINHAS_DO_RESUMO - 1);
    conferir("resumo sem as vendas (aviso antigo): zeros, sem quebrar", mensagemDoAviso("resumoDoDia", restoDoResumo).texto.split("\n").slice(0, 3), ["Resumo de 22/10", "Vendas do dia: 0 · R$0,00", "Lucro do dia: R$0,00"]);
    // Conferidas paradas (Tarefa 7b): uma linha so quando ha venda conferida parada no meio das etapas.
    const comParadas = (paradas) => mensagemDoAviso("resumoDoDia", { ...restoDoResumo, vendas: vendasDoResumo, paradas }).texto.split("\n");
    conferir("resumo: sem venda parada nao ha a linha", [comParadas(0), comParadas(undefined), comParadas(null)].map((l) => l.some((x) => /parada/.test(x))), [false, false, false]);
    conferir("resumo: 1 venda conferida parada, no singular, antes dos zerados", [comParadas(1)[8], comParadas(1)[9]], ["1 venda conferida parada", "Produtos que zeraram: 2"]);
    conferir("resumo: 3 vendas conferidas paradas", comParadas(3)[8], "3 vendas conferidas paradas");
    conferir("resumo com paradas, 5 canais e 18 zerados ainda cabe no limite", mensagemDoAviso("resumoDoDia", { ...restoDoResumo, paradas: 2, zerados: muitosZerados(18), vendas: { ...vendasDoResumo, canais: ["MERCADO_LIVRE", "LOJA_INTEGRADA", "BLING", "SHOPEE", "OUTRO"].map((canal) => ({ canal, pedidos: 1, valor: 1 })) } }).texto.split("\n").length, LIMITE_DE_LINHAS_DO_RESUMO);
    conferir("resumo vai a revisao do dia", resumo.caminho, "/rise-ai/revisao");
    conferir("falha com trecho neutralizado", mensagemDoAviso("varreduraFalhou", { fonteNome: "Loja X", erro: "HTTP 403 em https://loja.x/p" }), { texto: "Varredura falhou: Loja X\nHTTP 403 em https:∕∕loja.x/p", caminho: "/mercados/fontes" });
    conferir("varredura pelo PC esperando", mensagemDoAviso("varreduraPeloPc", { fonteNome: "Oceantech", pedidoHa: "7 min" }), { texto: "Varredura pelo PC esperando: Oceantech\nPedida há 7 min; o Rise do PC não responde.", caminho: "/mercados/fontes" });
    conferir("reais com milhar", mensagemDoAviso("orcamento", { escopo: "CLIENTES", estado: "aviso", percentual: 80, tetoBrl: 1234.5 }).texto.endsWith("R$1.234,50"), true);
    // Nova venda (19/11/2026; desenho do dono em 24/11/2026): "Canal de venda:" (a LI e o Bling com o pedido ao lado, o
    // ML sem), cliente, uma linha por produto com o valor de UMA peca, o envio (LI e Bling) ou "Enviar até" (ML) e o total.
    const { limiteDeLinhasDoTipo, LIMITE_DE_LINHAS_DA_VENDA } = await import("../src/lib/telegram/texto.js");
    const venda = { pedidoId: "v1", canal: "MERCADO_LIVRE", numero: "2000012345", cliente: "Fulano de Tal", total: 85.7 };
    const quartaAs18 = "2026-11-25T21:00:00.000Z";
    conferir(
      "nova venda do ML: canal sem o pedido, cliente, itens com o valor de uma peca, enviar ate e total (o envio nao aparece)",
      mensagemDoAviso("novaVenda", { ...venda, enviarAte: quartaAs18, envio: { transportadora: "Correios", servico: "Sedex" }, itens: [{ quantidade: 2, sku: "100101", nome: "Módulo Relé 5V", total: 25.8 }, { quantidade: 1, sku: null, nome: "Item fora do Rise", total: 59.9 }] }),
      { texto: "Canal de venda: Mercado Livre\nCliente: Fulano de Tal\n2× 100101 Módulo Relé 5V - R$12,90 cada\n1× Item fora do Rise - R$59,90\nEnviar até: 25/11 (quarta)\nTotal: R$85,70", caminho: "/pedidos/v1" },
    );
    conferir("nova venda sem itens e sem cliente: so o canal e o total", mensagemDoAviso("novaVenda", { ...venda, cliente: null }).texto, "Canal de venda: Mercado Livre\nTotal: R$85,70");
    conferir(
      "enviar ate: o dia e o de Sao Paulo, sabado sem '-feira', e data invalida ou ausente tira a linha",
      ["2026-11-26T02:00:00.000Z", "2026-11-28T15:00:00.000Z", "x", null].map((enviarAte) => mensagemDoAviso("novaVenda", { ...venda, cliente: null, enviarAte }).texto.split("\n")[1]),
      ["Enviar até: 25/11 (quarta)", "Enviar até: 28/11 (sábado)", "Total: R$85,70", "Total: R$85,70"],
    );
    conferir(
      "nova venda da LI: 'LI' com o pedido ao lado, e o envio com a transportadora e o servico (sem 'enviar ate')",
      mensagemDoAviso("novaVenda", { ...venda, canal: "LOJA_INTEGRADA", numero: "15234", total: 42.15, enviarAte: quartaAs18, envio: { transportadora: "Correios", servico: "Sedex" }, itens: [{ quantidade: 3, sku: "920327", nome: "Resistor 10k 1/4W", total: 0.75 }] }).texto,
      "Canal de venda: LI - Pedido: 15234\nCliente: Fulano de Tal\n3× 920327 Resistor 10k 1/4W - R$0,25 cada\nEnvio: Correios (Sedex)\nTotal: R$42,15",
    );
    const doBling = (envio) => mensagemDoAviso("novaVenda", { ...venda, canal: "BLING", numero: "8841", envio }).texto.split("\n");
    conferir("nova venda do Bling: o pedido ao lado do canal", doBling({ transportadora: "Jadlog", servico: "Package" }), ["Canal de venda: Bling - Pedido: 8841", "Cliente: Fulano de Tal", "Envio: Jadlog (Package)", "Total: R$85,70"]);
    conferir(
      "envio: so a transportadora, so o servico, os dois iguais (uma vez) e nenhum (sem linha)",
      [{ transportadora: "Jadlog", servico: null }, { transportadora: null, servico: ".Package" }, { transportadora: "SEDEX", servico: "sedex" }, {}, null].map((envio) => doBling(envio).at(-2)),
      ["Envio: Jadlog", "Envio: .Package", "Envio: SEDEX", "Cliente: Fulano de Tal", "Cliente: Fulano de Tal"],
    );
    const muitos = mensagemDoAviso("novaVenda", { ...venda, canal: "LOJA_INTEGRADA", envio: { transportadora: "T".repeat(60), servico: "S".repeat(60) }, itens: Array.from({ length: 11 }, (_, i) => ({ quantidade: 1, sku: `10010${i}`, nome: "N".repeat(80), total: 1 })) }).texto.split("\n");
    conferir("nova venda com 11 itens: 8 linhas de item, 'e mais 3 itens', o envio e o total", [muitos.length, muitos.at(-3), muitos.at(-2).length, muitos.at(-1), muitos.length <= LIMITE_DE_LINHAS_DA_VENDA], [13, "e mais 3 itens", "Envio: ".length + 31 + 2 + 31 + 1, "Total: R$85,70", true]);
    conferir("nova venda com 11 itens cabe na legenda de uma foto (1.024)", muitos.join("\n").length + "\nAbrir no Rise".length <= 1024, true);
    conferir("so a nova venda e o resumo passam de 4 linhas", [limiteDeLinhasDoTipo("novaVenda"), limiteDeLinhasDoTipo("resumoDoDia"), limiteDeLinhasDoTipo("produtoZerou"), limiteDeLinhasDoTipo("orcamento")], [13, 27, 4, 4]);
    conferir("link sem base e nulo", [linkAbrirNoRise("", "/produtos/p1"), linkAbrirNoRise(undefined, "/p")], [null, null]);
    conferir("link tira a barra final da base", linkAbrirNoRise("https://rise.4hobby.com.br/", "/produtos/p1"), "https://rise.4hobby.com.br/produtos/p1");
    let lancou = null;
    try {
      mensagemDoAviso("x", {});
    } catch (erro) {
      lancou = erro.message;
    }
    conferir("tipo desconhecido lanca", lancou, "Tipo de aviso desconhecido: x");
  }

  {
    console.log("\nCliente");
    const { criarClienteTelegram, limparToken, tokenValido, mascararToken } = await import("../src/lib/telegram/cliente.js");
    const { criarTelegramFalso } = await import("./lib/telegramFalso.js");
    const TOKEN = "123456789:" + "A".repeat(35);
    conferir("limpa o token colado", limparToken(" bot" + TOKEN + "\n"), TOKEN);
    conferir("limpa espaco no meio", limparToken("123456789: " + "A".repeat(35)), TOKEN);
    conferir("token curto e invalido", [tokenValido("123:abc"), tokenValido(TOKEN), tokenValido("")], [false, true, false]);
    conferir("mascara o token da URL e o literal", mascararToken(`erro em https://api.telegram.org/bot${TOKEN}/getMe e ${TOKEN}`, TOKEN), "erro em https://api.telegram.org/bot***/getMe e ***");
    const update = { update_id: 7, message: { message_id: 1, date: 1, chat: { id: 55, type: "private", first_name: "Maicol", username: "maicol" }, text: "/vincular ABC" } };
    const falso = criarTelegramFalso({ updates: [update] });
    const cliente = criarClienteTelegram({ token: TOKEN, requisitar: falso.requisitar, urlPublica: "https://rise.4hobby.com.br" });
    conferir("getMe devolve a conta do bot", (await cliente.getMe()).dados.username, "rise_bot");
    const lidas = await cliente.getUpdates();
    conferir("getUpdates le as mais recentes sem esperar", [lidas.dados[0].update_id, falso.chamadas[1].metodo, falso.chamadas[1].corpo.offset, falso.chamadas[1].corpo.timeout], [7, "getUpdates", -100, 0]);
    conferir("o falso recebe o token na URL", falso.chamadas[0].token, TOKEN);
    const envio = await cliente.enviarMensagem(55, "Produto zerou: 100101\nPlaca Uno", { caminho: "/produtos/p1" });
    conferir("envia sem parse_mode e com o botao Abrir no Rise", [envio.ok, "parse_mode" in falso.mensagens[0], falso.mensagens[0].disable_web_page_preview, falso.mensagens[0].reply_markup.inline_keyboard[0][0]], [true, false, true, { text: "Abrir no Rise", url: "https://rise.4hobby.com.br/produtos/p1" }]);
    conferir("chat_id vai como texto", falso.mensagens[0].chat_id, "55");
    const semBase = criarClienteTelegram({ token: TOKEN, requisitar: falso.requisitar, urlPublica: "" });
    await semBase.enviarMensagem(55, "x", { caminho: "/p" });
    conferir("sem APP_URL_PUBLICA nao ha botao", "reply_markup" in falso.mensagens[1], false);
    const antes = falso.chamadas.length;
    conferir("recusa 5 linhas sem chamar o Telegram", [(await cliente.enviarMensagem(55, "1\n2\n3\n4\n5", { caminho: "/p" })).erro, falso.chamadas.length === antes], ["Mensagem acima do limite.", true]);
    await cliente.confirmarAtualizacoes(7);
    conferir("confirmar manda o offset seguinte", falso.chamadas.at(-1).corpo, { offset: 8, limit: 1, timeout: 0 });
    // Fotos (19/11/2026): uma vai por sendPhoto com o botao; duas ou mais num album, com o link no fim da legenda.
    const fotoA = { bytes: Buffer.from("aaa"), nome: "a.jpg", tipo: "image/jpeg" };
    const fotoB = { bytes: Buffer.from("bbbb"), nome: "b.png", tipo: "image/png" };
    const legenda = "Nova venda Bling 77\nCliente: Fulano";
    const umaFoto = await cliente.enviarFotos(55, [fotoA], legenda, { caminho: "/pedidos/p1" });
    conferir(
      "uma foto vai por sendPhoto, com a legenda e o botao",
      [umaFoto.ok, falso.fotos[0].metodo, falso.fotos[0].chat_id, falso.fotos[0].caption, falso.fotos[0].arquivos, falso.fotos[0].reply_markup.inline_keyboard[0][0]],
      [true, "sendPhoto", "55", legenda, [{ campo: "photo", nome: "a.jpg", tipo: "image/jpeg", tamanho: 3 }], { text: "Abrir no Rise", url: "https://rise.4hobby.com.br/pedidos/p1" }],
    );
    const album = await cliente.enviarFotos(55, [fotoA, fotoB], legenda, { caminho: "/pedidos/p1" });
    const midia = falso.fotos[1].media;
    conferir(
      "duas fotos vao num album, com a legenda so na primeira",
      [album.ok, falso.fotos[1].metodo, falso.fotos[1].arquivos, midia.map((m) => [m.type, m.media]), midia[0].caption, "caption" in midia[1], falso.fotos[1].reply_markup],
      [true, "sendMediaGroup", [{ campo: "foto0", nome: "a.jpg", tipo: "image/jpeg", tamanho: 3 }, { campo: "foto1", nome: "b.png", tipo: "image/png", tamanho: 4 }], [["photo", "attach://foto0"], ["photo", "attach://foto1"]], `${legenda}\nAbrir no Rise`, false, null],
    );
    const elo = midia[0].caption_entities[0];
    conferir("o album leva o Abrir no Rise como link no fim da legenda", [elo.type, midia[0].caption.slice(elo.offset, elo.offset + elo.length), elo.url, "parse_mode" in midia[0]], ["text_link", "Abrir no Rise", "https://rise.4hobby.com.br/pedidos/p1", false]);
    await semBase.enviarFotos(55, [fotoA, fotoB], legenda, { caminho: "/pedidos/p1" });
    conferir("album sem APP_URL_PUBLICA nao leva link", [falso.fotos[2].media[0].caption, "caption_entities" in falso.fotos[2].media[0]], [legenda, false]);
    await cliente.enviarFotos(55, Array.from({ length: 12 }, () => fotoA), legenda, {});
    conferir("o album leva no maximo 10 fotos", [falso.fotos[3].media.length, falso.fotos[3].arquivos.length], [10, 10]);
    const antesDasRecusas = falso.chamadas.length;
    conferir(
      "recusa sem chamar: nenhuma foto, legenda acima de 1.024 e linhas acima do limite",
      [(await cliente.enviarFotos(55, [], legenda, {})).erro, (await cliente.enviarFotos(55, [fotoA], "x".repeat(1025), {})).erro, (await cliente.enviarFotos(55, [fotoA], "1\n2\n3\n4\n5", {})).erro, falso.chamadas.length === antesDasRecusas],
      ["Sem foto para enviar.", "Mensagem acima do limite.", "Mensagem acima do limite.", true],
    );
    conferir("com o limite da nova venda, 5 linhas passam (foto e texto)", [(await cliente.enviarFotos(55, [fotoA], "1\n2\n3\n4\n5", { limiteDeLinhas: 12 })).ok, (await cliente.enviarMensagem(55, "1\n2\n3\n4\n5", { limiteDeLinhas: 12 })).ok], [true, true]);
    const bloqueadoFalso = criarTelegramFalso({ falhas: { sendMessage: { status: 403, description: "Forbidden: bot was blocked by the user" } } });
    const r = await criarClienteTelegram({ token: TOKEN, requisitar: bloqueadoFalso.requisitar }).enviarMensagem(55, "x", {});
    conferir("403 bloqueado vem marcado e sem o token", [r.ok, r.bloqueado, r.erro.includes(TOKEN)], [false, true, false]);
    // Um `requisitar` que lanca (rede fora) com a URL inteira na mensagem, como o fetch faz.
    const foraDoAr = async ({ url }) => {
      throw new Error(`rede fora: ${new URL(url).pathname}`);
    };
    const f = await criarClienteTelegram({ token: TOKEN, requisitar: foraDoAr }).getMe();
    conferir("falha de rede nao lanca e mascara o token", [f.ok, f.erro], [false, "rede fora: /bot***/getMe"]);
    let lancou = null;
    try {
      criarClienteTelegram({ token: "ruim", requisitar: falso.requisitar });
    } catch (erro) {
      lancou = erro.message;
    }
    conferir("token invalido lanca na criacao", lancou, "Token do bot inválido.");
  }
  {
    console.log("\nMascara do token");
    const { requisitar, mascarar } = await import("../src/lib/integracoes/httpClient.js");
    const TOKEN = "123456789:" + "B".repeat(35);
    await requisitar({ servico: "TELEGRAM", url: `https://teste-rise.invalid/bot${TOKEN}/getMe`, timeoutMs: 500, tentativas: 1 }).catch(() => null);
    const linha = await prisma.logIntegracao.findFirst({ where: { servico: "TELEGRAM", endpoint: { contains: "teste-rise.invalid" } }, orderBy: { criadoEm: "desc" } });
    conferir("o endpoint gravado nao leva o token", linha?.endpoint, "https://teste-rise.invalid/bot***/getMe");
    conferir("mascarar(string) tambem cobre a URL do bot", mascarar(`GET /bot${TOKEN}/sendMessage`), "GET /bot***/sendMessage");
  }

  {
    console.log("\nVinculo");
    const v = await import("../src/lib/telegram/vinculo.js");
    const { criarClienteTelegram } = await import("../src/lib/telegram/cliente.js");
    const { criarTelegramFalso } = await import("./lib/telegramFalso.js");
    const TOKEN = "123456789:" + "C".repeat(35);
    const codigo = v.gerarCodigo();
    conferir("codigo com 12 caracteres do alfabeto", [codigo.length, [...codigo].every((c) => v.ALFABETO.includes(c))], [12, true]);
    conferir("dois codigos nao sao iguais", v.gerarCodigo() === codigo, false);
    conferir("hash ignora caixa e espacos", v.hashDoCodigo(" " + codigo.toLowerCase() + " "), v.hashDoCodigo(codigo));
    const agora = Date.now();
    const segundos = (ms) => Math.floor(ms / 1000);
    const msg = (id, chat, text, date = segundos(agora)) => ({ update_id: id, message: { message_id: id, date, chat: { id: chat, type: "private", first_name: "Maicol", username: "maicol" }, text } });
    const hash = v.hashDoCodigo(codigo);
    conferir("acha o chat que mandou o codigo certo", v.avaliarAtualizacoes([msg(1, 55, "oi"), msg(2, 55, `/vincular ${codigo.toLowerCase()}`)], { hash, criadoEm: agora - 1000, agora }), { achado: { chatId: "55", nome: "Maicol", usuario: "maicol", updateId: 2 }, anulado: false, ultimoUpdateId: 2 });
    conferir("mensagem de antes do codigo nao vale", v.avaliarAtualizacoes([msg(3, 55, `/vincular ${codigo}`, segundos(agora) - 60)], { hash, criadoEm: agora, agora }).achado, null);
    const lixo = Array.from({ length: 5 }, (_, i) => msg(10 + i, 99, `/vincular ERRADO${i}`));
    const avaliacao = v.avaliarAtualizacoes([...lixo, msg(20, 99, `/vincular ${codigo}`)], { hash, criadoEm: agora - 1000, agora });
    conferir("5 erros do mesmo chat silenciam o chat e anulam o codigo", [avaliacao.achado, avaliacao.anulado, avaliacao.ultimoUpdateId], [null, true, 20]);
    conferir("4 erros ainda nao anulam", v.avaliarAtualizacoes(lixo.slice(0, 4), { hash, criadoEm: agora - 1000, agora }).anulado, false);
    conferir("grupo nao vale", v.avaliarAtualizacoes([{ update_id: 1, message: { date: segundos(agora), chat: { id: -5, type: "group" }, text: `/vincular ${codigo}` } }], { hash, criadoEm: agora - 1000, agora }).achado, null);
    conferir("sem nenhuma mensagem", v.avaliarAtualizacoes([], { hash, criadoEm: agora, agora }), { achado: null, anulado: false, ultimoUpdateId: null });
    conferir("chat sem @ vem com usuario nulo", v.avaliarAtualizacoes([{ update_id: 4, message: { date: segundos(agora), chat: { id: 7, type: "private", first_name: "Ana" }, text: `/vincular ${codigo}` } }], { hash, criadoEm: agora - 1000, agora }).achado, { chatId: "7", nome: "Ana", usuario: null, updateId: 4 });

    const u = await prisma.usuarioRise.create({ data: { login: "zz-tg-vinc", nome: "ZZ TG Vinc" } });
    const inicio = await v.iniciarVinculo(u.id, { quem: "zz-tg-admin" });
    const gravado = await prisma.usuarioRise.findUnique({ where: { id: u.id } });
    conferir("iniciar grava so o hash e a validade de 10 min", [gravado.codigoDeVinculoHash, Math.round((gravado.codigoDeVinculoExpiraEm - Date.now()) / 60000)], [v.hashDoCodigo(inicio.codigo), 10]);
    const falso = criarTelegramFalso({ updates: [msg(30, 55, `/vincular ${inicio.codigo}`, segundos(Date.now()))] });
    const cliente = criarClienteTelegram({ token: TOKEN, requisitar: falso.requisitar, urlPublica: "https://rise.4hobby.com.br" });
    conferir("localizar devolve nome e @ para o administrador conferir", await v.localizarVinculo(u.id, { cliente }), { ok: true, chat: { chatId: "55", nome: "Maicol", usuario: "maicol" }, ultimoUpdateId: 30 });
    conferir("confirmar com outro chat e recusado", await v.confirmarVinculo(u.id, "56", { cliente, quem: "zz-tg-admin" }), { ok: false, erro: "O chat conferido não é o que enviou o código. Confira de novo." });
    const ok = await v.confirmarVinculo(u.id, "55", { cliente, quem: "zz-tg-admin" });
    const depois = await prisma.usuarioRise.findUnique({ where: { id: u.id } });
    conferir("confirmar grava o chat, zera o codigo e manda a boas-vindas", [ok.ok, depois.telegramChatId, depois.codigoDeVinculoHash, depois.codigoDeVinculoExpiraEm, falso.mensagens.at(-1).text], [true, "55", null, null, "Telegram ligado ao Rise para ZZ TG Vinc.\nOs avisos chegam por aqui."]);
    conferir("confirmou o update_id lido", falso.chamadas.some((c) => c.metodo === "getUpdates" && c.corpo.offset === 31), true);
    conferir("auditoria do vinculo sem o codigo", (await prisma.auditoriaDeAcesso.findMany({ where: { quem: "zz-tg-admin", alvo: u.id }, orderBy: { quando: "asc" } })).map((a) => [a.oQue, JSON.stringify(a.depois ?? {}).includes(inicio.codigo)]), [["telegram.vinculo.iniciar", false], ["telegram.vinculo.confirmar", false]]);
    const u2 = await prisma.usuarioRise.create({ data: { login: "zz-tg-dois", nome: "ZZ TG Dois" } });
    const i2 = await v.iniciarVinculo(u2.id, { quem: "zz-tg-admin" });
    const falso2 = criarTelegramFalso({ updates: [msg(40, 55, `/vincular ${i2.codigo}`, segundos(Date.now()))] });
    conferir("o mesmo chat nao liga a dois usuarios", (await v.confirmarVinculo(u2.id, "55", { cliente: criarClienteTelegram({ token: TOKEN, requisitar: falso2.requisitar }), quem: "zz-tg-admin" })).erro, "Este Telegram já está ligado a outro usuário.");
    conferir("sem codigo", (await v.localizarVinculo(u.id, { cliente })).motivo, "sem-codigo");
    await prisma.usuarioRise.update({ where: { id: u2.id }, data: { codigoDeVinculoExpiraEm: new Date(Date.now() - 1000) } });
    conferir("expirado limpa o hash", [(await v.localizarVinculo(u2.id, { cliente })).motivo, (await prisma.usuarioRise.findUnique({ where: { id: u2.id } })).codigoDeVinculoHash], ["expirado", null]);
    const i3 = await v.iniciarVinculo(u2.id, { quem: "zz-tg-admin" });
    const falso3 = criarTelegramFalso({ updates: [] });
    conferir("ainda nao chegou", (await v.localizarVinculo(u2.id, { cliente: criarClienteTelegram({ token: TOKEN, requisitar: falso3.requisitar }) })).motivo, "nao-chegou");
    // Datas de AGORA: o codigo i3 nasceu depois do `agora` do comeco do bloco, e mensagem anterior ao codigo nao conta.
    const falso4 = criarTelegramFalso({ updates: Array.from({ length: 5 }, (_, i) => msg(50 + i, 77, `/vincular NAO${i}`, segundos(Date.now()))) });
    conferir("anulado pelos 5 erros limpa o hash", [(await v.localizarVinculo(u2.id, { cliente: criarClienteTelegram({ token: TOKEN, requisitar: falso4.requisitar }) })).motivo, (await prisma.usuarioRise.findUnique({ where: { id: u2.id } })).codigoDeVinculoHash, i3.codigo.length], ["anulado", null, 12]);
    await v.iniciarVinculo(u2.id, { quem: "zz-tg-admin" });
    const falso5 = criarTelegramFalso({ falhas: { getUpdates: { status: 401, description: "Unauthorized" } } });
    conferir("telegram fora devolve o erro", await v.localizarVinculo(u2.id, { cliente: criarClienteTelegram({ token: TOKEN, requisitar: falso5.requisitar }) }), { ok: false, motivo: "telegram", erro: "Unauthorized" });
    await prisma.usuarioRise.update({ where: { id: u2.id }, data: { ativo: false } });
    let inativo = null;
    try {
      await v.iniciarVinculo(u2.id, { quem: "zz-tg-admin" });
    } catch (erro) {
      inativo = erro.message;
    }
    conferir("usuario inativo nao inicia vinculo", inativo, "Ative o usuário antes de vincular o Telegram.");
    conferir("vinculos da equipe listam quem tem chat, sem o chatId", (await v.vinculosDaEquipe()).filter((x) => x.login.startsWith("zz-tg-")), [{ usuarioId: u.id, login: "zz-tg-vinc", nome: "ZZ TG Vinc", ativo: true }]);
    await v.desvincular(u.id, { quem: "zz-tg-admin" });
    conferir("desvincular zera o chat e audita", [(await prisma.usuarioRise.findUnique({ where: { id: u.id } })).telegramChatId, (await prisma.auditoriaDeAcesso.findFirst({ where: { quem: "zz-tg-admin", oQue: "telegram.vinculo.remover" } }))?.antes?.chatId], [null, "55"]);
  }

  {
    console.log("\nConfiguracao");
    const { configuracaoPadrao, validarConfiguracao, lerConfiguracao } = await import("../src/lib/riseAi/configuracao.js");
    const { parcialDaConfiguracao } = await import("../src/lib/riseAi/formularios.js");
    const { ABAS, RECURSO_DA_ABA, salvarAba } = await import("../src/lib/riseAi/abasDeConfiguracao.js");
    const { NAO_DELEGAVEIS, recursoPorId } = await import("../src/lib/acessos/recursos.js");
    const { TIPOS_DE_AVISO, ROTULO_DO_AVISO } = await import("../src/lib/telegram/avisosTipos.js");
    const { estadoDoTelegram } = await import("../src/lib/telegram/estado.js");
    const padrao = configuracaoPadrao("pc");
    conferir("padrao: bot desligado e todos os avisos marcados", padrao.telegram, { ligado: false, avisos: { resumoDoDia: true, produtoZerou: true, orcamento: true, varreduraPeloPc: true, varreduraFalhou: true, saudeDoRise: true, catalogoML: true, novaVenda: true, aguardandoPecas: true, reclamacaoML: true, notaDevolucao: true, saldoFrete: true, perguntaML: true, mensagemML: true, insumoMinimo: true, promocaoFalhou: true, produtosParados: true, clienteBloqueado: true, emailDaNota: true, ferias: true, contasAReceber: true, contasAPagar: true, notasDeCompra: true } });
    conferir("os tipos de aviso tem rotulo", TIPOS_DE_AVISO.every((tipo) => typeof ROTULO_DO_AVISO[tipo] === "string" && ROTULO_DO_AVISO[tipo].length > 5), true);
    conferir("zod recusa aviso que nao e booleano", validarConfiguracao({ ...padrao, telegram: { ligado: true, avisos: { ...padrao.telegram.avisos, orcamento: "sim" } } }).ok, false);
    conferir("zod aceita o padrao", validarConfiguracao(padrao).ok, true);
    const dados = new FormData();
    dados.append("telegramLigado", "true");
    dados.append("telegramAviso.orcamento", "false");
    conferir("parcial le os campos da aba", parcialDaConfiguracao(dados).telegram, { ligado: true, avisos: { orcamento: false } });
    conferir("parcial ignora tipo de aviso desconhecido", parcialDaConfiguracao((() => { const d = new FormData(); d.append("telegramAviso.x", "true"); return d; })()).telegram, undefined);
    conferir("aba canais existe e e do Administrador", [ABAS, RECURSO_DA_ABA.canais, NAO_DELEGAVEIS.includes("riseAi.configuracoes.canais"), recursoPorId("riseAi.configuracoes.canais")?.pai], [["modelos", "orcamentos", "canais", "atendimento"], "riseAi.configuracoes.canais", true, "riseAi.configuracoes"]);
    const pode = () => true;
    const r = await salvarAba("canais", dados, { usuario: "zz-tg-admin", pode });
    const lida = await lerConfiguracao("pc");
    conferir("salvar a aba mescla: liga o bot, desliga um aviso e mantem os outros", [r.ok, lida.telegram.ligado, lida.telegram.avisos.orcamento, lida.telegram.avisos.produtoZerou], [true, true, false, true]);
    conferir("auditoria rise-ai.telegram", (await prisma.auditoriaDeAcesso.findFirst({ where: { quem: "zz-tg-admin", oQue: "rise-ai.telegram" } }))?.depois?.ligado, true);
    const so = new FormData();
    so.append("telegramLigado", "false");
    await salvarAba("canais", so, { usuario: "zz-tg-admin", pode });
    conferir("salvar so o interruptor nao apaga os avisos", (await lerConfiguracao("pc")).telegram.avisos.orcamento, false);
    conferir("sem permissao de editar a aba recusa", (await salvarAba("canais", so, { usuario: "zz-tg-x", pode: () => false })).ok, false);
    conferir("campo de outra aba nao entra pela canais", await codigoDoErro(salvarAba("canais", (() => { const d = new FormData(); d.append("orcamentoClientesBrl", "1"); return d; })(), { usuario: "zz-tg-admin", pode })), "Nada para salvar.");
    const estado = await estadoDoTelegram();
    conferir("estado do telegram tem a forma da aba", [typeof estado.token.cadastrada, "em" in estado.token, "usuario" in estado.bot, Array.isArray(estado.vinculados), typeof estado.urlPublica], ["boolean", true, true, true, "boolean"]);
  }

  {
    console.log("\nAvisos");
    const a = await import("../src/lib/telegram/avisos.js");
    const { criarClienteTelegram } = await import("../src/lib/telegram/cliente.js");
    const { criarTelegramFalso } = await import("./lib/telegramFalso.js");
    const { gravarConfiguracao } = await import("../src/lib/riseAi/configuracao.js");
    const { salvarConexao } = await import("../src/lib/integracoes/conexoes.js");
    const TOKEN = "123456789:" + "D".repeat(35);
    // 20:30 em Sao Paulo (UTC-3), num mes de 2025 que o dono nunca usou (o orcamento conta o mes de `agora`).
    const sp2030 = (dia) => new Date(`${dia}T23:30:00.000Z`).getTime();
    const semPausa = { pausaMs: 0 };
    conferir("resumo so depois das 20h de Sao Paulo", [a.deveMandarResumo({ agora: new Date("2025-03-10T22:59:00.000Z").getTime(), jaMandadoHoje: false }), a.deveMandarResumo({ agora: sp2030("2025-03-10"), jaMandadoHoje: false }), a.deveMandarResumo({ agora: sp2030("2025-03-10"), jaMandadoHoje: true })], [false, true, false]);

    const adminFn = await prisma.funcaoRise.findFirst({ where: { fixa: true } });
    await prisma.usuarioRise.create({ data: { login: "zz-tg-dono", nome: "ZZ Dono", telegramChatId: "zz-tg-chat-dono", funcoes: { create: [{ funcaoId: adminFn.id }] } } });
    await prisma.usuarioRise.create({ data: { login: "zz-tg-semchat", nome: "Sem chat", funcoes: { create: [{ funcaoId: adminFn.id }] } } });
    await prisma.usuarioRise.create({ data: { login: "zz-tg-inativo", nome: "Inativo", ativo: false, telegramChatId: "zz-tg-chat-inativo", funcoes: { create: [{ funcaoId: adminFn.id }] } } });
    await prisma.usuarioRise.create({ data: { login: "zz-tg-semfuncao", nome: "Sem funcao", telegramChatId: "zz-tg-chat-semfuncao" } });
    const dest = (await a.destinatarios()).filter((d) => d.login.startsWith("zz-tg-"));
    conferir("so o ativo, com chat e com o recurso recebe", dest.map((d) => [d.login, d.chatId]), [["zz-tg-dono", "zz-tg-chat-dono"]]);

    // So os destinatarios de teste: o dono pode ter um Telegram de verdade vinculado no banco do PC.
    const soTeste = { filtrarDestinatarios: (lista) => lista.filter((d) => d.login.startsWith("zz-tg-")) };
    await gravarConfiguracao({ telegram: { ligado: false } }, { usuario: "zz-tg-admin" });
    conferir("bot desligado nao faz nada", (await a.rodarAvisosDoTelegram({ agora: sp2030("2025-03-10"), ...soTeste })).motivo, "desligado");
    // A Saude do Rise fica desligada aqui: ela le o estado real do PC (disco, banco) e e testada em teste:saude.
    await gravarConfiguracao({ telegram: { ligado: true, avisos: { resumoDoDia: true, produtoZerou: true, orcamento: true, varreduraPeloPc: true, varreduraFalhou: true, saudeDoRise: false, insumoMinimo: false } } }, { usuario: "zz-tg-admin" });
    await prisma.conexao.deleteMany({ where: { servico: "TELEGRAM" } });
    conferir("sem token nao faz nada", (await a.rodarAvisosDoTelegram({ agora: sp2030("2025-03-10"), ...soTeste })).motivo, "sem-token");
    await salvarConexao("TELEGRAM", { segredo: { token: TOKEN }, status: "CONECTADO", conectadoEm: new Date() });
    conferir("sem destinatario nao faz nada", (await a.rodarAvisosDoTelegram({ agora: sp2030("2025-03-10"), filtrarDestinatarios: () => [] })).motivo, "sem-destinatario");

    // Linha de base: o que JA estava zerado ao ligar o aviso nao vira mensagem (senao o catalogo inteiro chegaria de uma vez).
    await prisma.avisoTelegram.deleteMany({ where: { chave: a.CHAVE_DA_BASE } });
    const jaZerado = await prisma.produto.create({ data: { sku: "ZZ-TG-JA", tituloBase: "ZZ TG ja zerado", estoque: 0 } });
    const falso = criarTelegramFalso();
    const cliente = criarClienteTelegram({ token: TOKEN, requisitar: falso.requisitar, urlPublica: "https://rise.4hobby.com.br" });
    const textos = () => falso.mensagens.map((m) => m.text);
    // De manha (09:00 em Sao Paulo): sem resumo nesta volta.
    await a.rodarAvisosDoTelegram({ agora: new Date("2025-03-09T12:00:00.000Z").getTime(), cliente, ...soTeste, ...semPausa });
    conferir("a primeira volta grava a linha de base e nao avisa o que ja estava zerado", [textos().some((t) => t.includes("ZZ-TG-JA")), Boolean(await prisma.avisoTelegram.findUnique({ where: { chave: a.CHAVE_DA_BASE } }))], [false, true]);

    // Produto zerado vai DENTRO do resumo das 20h (pedido do dono em 22/11/2026), e nao numa mensagem por produto. O
    // ZZ-TG-ZERO zera de manha (10:00 de Sao Paulo): a volta anota e nao manda nada; as 20h30 o resumo o traz.
    const p = await prisma.produto.create({ data: { sku: "ZZ-TG-ZERO", tituloBase: "ZZ TG Zero", estoque: 0 } });
    const manha = await a.rodarAvisosDoTelegram({ agora: new Date("2025-03-10T13:00:00.000Z").getTime(), cliente, ...soTeste, ...semPausa });
    conferir("produto que zerou nao vira mensagem na hora", [manha.ok, textos().some((t) => t.includes("ZZ-TG-ZERO"))], [true, false]);
    const r1 = await a.rodarAvisosDoTelegram({ agora: sp2030("2025-03-10"), cliente, ...soTeste, ...semPausa });
    const resumoDe = (dia) => textos().find((t) => t.startsWith(`Resumo de ${dia}`));
    conferir("o resumo das 20h traz o produto que zerou no dia, e nao o da linha de base", [r1.ok, resumoDe("10/03")?.split("\n").slice(-2), textos().some((t) => t.includes("ZZ-TG-JA")), textos().some((t) => t.startsWith("Produto zerou"))], [true, ["Produtos que zeraram: 1", "• ZZ-TG-ZERO ZZ TG Zero"], false, false]);
    conferir("o resumo vai so ao destinatario de teste, com o botao", [falso.mensagens.every((m) => m.chat_id === "zz-tg-chat-dono"), falso.mensagens.find((m) => m.text.startsWith("Resumo de 10/03"))?.reply_markup?.inline_keyboard[0][0].url], [true, "https://rise.4hobby.com.br/rise-ai/revisao"]);
    const antes = falso.mensagens.length;
    const r2 = await a.rodarAvisosDoTelegram({ agora: sp2030("2025-03-10") + 60000, cliente, ...soTeste, ...semPausa });
    conferir("a volta seguinte nao repete nada", [r2.mandados, falso.mensagens.length], [0, antes]);
    // Depois das 20h do dia 10: o ZERO volta a ter estoque e zera de novo, e o da linha de base tambem. Os dois entram no
    // resumo do dia 11. O ZZ-TG-VOLTOU zera na manha do dia 11 e ganha estoque antes das 20h: fica fora da lista.
    await prisma.produto.update({ where: { id: p.id }, data: { estoque: 3 } });
    await a.rodarAvisosDoTelegram({ agora: sp2030("2025-03-10") + 120000, cliente, ...soTeste, ...semPausa });
    await prisma.produto.update({ where: { id: p.id }, data: { estoque: 0 } });
    await a.rodarAvisosDoTelegram({ agora: sp2030("2025-03-10") + 180000, cliente, ...soTeste, ...semPausa });
    await prisma.produto.update({ where: { id: jaZerado.id }, data: { estoque: 2 } });
    await a.rodarAvisosDoTelegram({ agora: sp2030("2025-03-10") + 240000, cliente, ...soTeste, ...semPausa });
    await prisma.produto.update({ where: { id: jaZerado.id }, data: { estoque: 0 } });
    await a.rodarAvisosDoTelegram({ agora: sp2030("2025-03-10") + 300000, cliente, ...soTeste, ...semPausa });
    await prisma.produto.create({ data: { sku: "ZZ-TG-INATIVO", tituloBase: "Inativo", estoque: 0, ativo: false } });
    await a.rodarAvisosDoTelegram({ agora: sp2030("2025-03-10") + 360000, cliente, ...soTeste, ...semPausa });
    const voltou = await prisma.produto.create({ data: { sku: "ZZ-TG-VOLTOU", tituloBase: "ZZ TG Voltou", estoque: 0 } });
    await a.rodarAvisosDoTelegram({ agora: new Date("2025-03-11T13:00:00.000Z").getTime(), cliente, ...soTeste, ...semPausa });
    await prisma.produto.update({ where: { id: voltou.id }, data: { estoque: 5 } });
    conferir("nenhuma dessas voltas mandou mensagem de produto", textos().some((t) => t.startsWith("Produto zerou") || t.includes("ZZ-TG-VOLTOU")), false);

    const r3 = await a.rodarAvisosDoTelegram({ agora: sp2030("2025-03-11"), cliente, ...soTeste, ...semPausa });
    conferir(
      "resumo do dia seguinte: o que zerou de novo e o da linha de base que zerou de novo entram; o inativo e o que voltou a ter estoque, nao",
      resumoDe("11/03")?.split("\n").slice(-3),
      ["Produtos que zeraram: 2", "• ZZ-TG-JA ZZ TG ja zerado", "• ZZ-TG-ZERO ZZ TG Zero"],
    );
    conferir("no dia seguinte sai outro resumo, e so um", [r3.mandados >= 1, textos().filter((t) => t.startsWith("Resumo de")).length], [true, 2]);
    conferir("religado de manha, o resumo de ontem nao sai", (await a.rodarAvisosDoTelegram({ agora: new Date("2025-03-12T12:00:00.000Z").getTime(), cliente, ...soTeste, ...semPausa })).mandados, 0);

    // Orcamento: gasto de mentira em marco de 2025, com referencia zz-tg-* (o limpar apaga).
    const marco = new Date("2025-03-15T15:00:00.000Z");
    await prisma.gastoIA.create({ data: { tipo: "BUSCA", escopo: "CLIENTES", provedor: "anthropic", valorUsd: 0, valorBrl: 57, referencia: "zz-tg-gasto-1", criadoEm: marco } });
    await a.rodarAvisosDoTelegram({ agora: sp2030("2025-03-15"), cliente, ...soTeste, ...semPausa });
    conferir("80% do teto dos clientes avisa uma vez", textos().filter((t) => t.startsWith("IA: orçamento dos clientes")), ["IA: orçamento dos clientes em 81% do teto de R$70,00"]);
    await prisma.gastoIA.create({ data: { tipo: "BUSCA", escopo: "CLIENTES", provedor: "anthropic", valorUsd: 0, valorBrl: 20, referencia: "zz-tg-gasto-2", criadoEm: marco } });
    await a.rodarAvisosDoTelegram({ agora: sp2030("2025-03-15") + 60000, cliente, ...soTeste, ...semPausa });
    await a.rodarAvisosDoTelegram({ agora: sp2030("2025-03-15") + 120000, cliente, ...soTeste, ...semPausa });
    conferir("100% avisa uma vez, com a segunda linha", textos().filter((t) => t.startsWith("IA: orçamento dos clientes em 110%")), ["IA: orçamento dos clientes em 110% do teto de R$70,00\nRespostas pagas param até o teto subir."]);

    // Varredura que falhou nas ultimas 24 h, e a do PC esperando sem o Rise do PC responder.
    const fonte = await prisma.fonteColeta.findFirst({ select: { id: true, nome: true } });
    if (fonte) {
      const falhou = await prisma.job.create({ data: { tipo: "coleta", payload: { fonteId: fonte.id, zzTg: true }, status: "FALHOU", fonteId: fonte.id, erro: "HTTP 403 em https://loja.x/p" } });
      await a.rodarAvisosDoTelegram({ agora: Date.now(), cliente, ...soTeste, ...semPausa });
      conferir("a varredura que falhou avisa uma vez, com o erro neutralizado", textos().filter((t) => t.startsWith(`Varredura falhou: ${fonte.nome}`)).at(-1)?.split("\n")[1], "HTTP 403 em https:∕∕loja.x/p");
      await prisma.job.delete({ where: { id: falhou.id } });
    } else {
      conferir("ha uma fonte no banco para o teste da varredura", false, true);
    }

    // Com o resumo desmarcado na aba Canais nao ha onde mostrar o produto zerado: ele continua saindo na hora. E com ele
    // que os dois testes abaixo exercitam o bloqueio e as tres tentativas.
    await gravarConfiguracao({ telegram: { ligado: true, avisos: { resumoDoDia: false, produtoZerou: true, orcamento: true, varreduraPeloPc: true, varreduraFalhou: true, saudeDoRise: false } } }, { usuario: "zz-tg-admin" });
    // Bloqueado: outro produto zerado e um falso que responde 403 blocked.
    await prisma.produto.create({ data: { sku: "ZZ-TG-ZERO2", tituloBase: "ZZ TG Zero 2", estoque: 0 } });
    const bloq = criarTelegramFalso({ falhas: { sendMessage: { status: 403, description: "Forbidden: bot was blocked by the user" } } });
    const r4 = await a.rodarAvisosDoTelegram({ agora: sp2030("2025-03-16"), cliente: criarClienteTelegram({ token: TOKEN, requisitar: bloq.requisitar }), ...soTeste, ...semPausa });
    conferir("resumo desmarcado: o produto zerado sai na hora, e nenhum resumo sai", [bloq.chamadas.some((c) => c.metodo === "sendMessage" && c.corpo.text.startsWith("Produto zerou: ZZ-TG-ZERO2")), bloq.chamadas.some((c) => c.metodo === "sendMessage" && c.corpo.text.startsWith("Resumo de"))], [true, false]);
    const linha = await prisma.avisoTelegram.findFirst({ where: { chatId: "zz-tg-chat-dono", erro: { not: null } }, orderBy: { criadoEm: "desc" } });
    conferir("bloqueado: falha anotada, 3 tentativas de uma vez, sem insistir", [r4.falhas >= 1, linha?.tentativas, linha?.erro?.includes("blocked")], [true, 3, true]);
    conferir("nenhum texto gravado leva o token", (await prisma.avisoTelegram.count({ where: { erro: { contains: TOKEN } } })) + (await prisma.logIntegracao.count({ where: { servico: "TELEGRAM", OR: [{ endpoint: { contains: TOKEN } }, { erro: { contains: TOKEN } }] } })), 0);
    const falha5xx = criarTelegramFalso({ falhas: { sendMessage: { status: 502, description: "Bad Gateway" } } });
    await prisma.produto.create({ data: { sku: "ZZ-TG-ZERO3", tituloBase: "ZZ TG Zero 3", estoque: 0 } });
    const c5 = criarClienteTelegram({ token: TOKEN, requisitar: falha5xx.requisitar });
    for (let volta = 0; volta < 5; volta++) await a.rodarAvisosDoTelegram({ agora: sp2030("2025-03-16") + volta * 60000, cliente: c5, ...soTeste, ...semPausa });
    const zero3 = await prisma.avisoTelegram.findFirst({ where: { chatId: "zz-tg-chat-dono", texto: { contains: "ZZ-TG-ZERO3" } } });
    conferir("falha passageira tenta 3 vezes e para", [zero3?.tentativas, zero3?.enviadoEm, falha5xx.mensagens.length, falha5xx.chamadas.filter((c) => c.metodo === "sendMessage" && c.corpo.text.includes("ZZ-TG-ZERO3")).length], [3, null, 0, 3]);
    conferir("teto de mensagens por volta", a.MAXIMO_POR_VOLTA, 10);

    // Nova venda com foto (pedido do dono em 19/11/2026): uma foto por produto vendido, em album; com um produto so,
    // uma foto com o botao; sem foto no Rise, ou com a foto recusada pelo Telegram, o texto sai do mesmo jeito.
    const soVenda = Object.fromEntries(["resumoDoDia", "produtoZerou", "orcamento", "varreduraPeloPc", "varreduraFalhou", "saudeDoRise", "catalogoML", "aguardandoPecas"].map((tipo) => [tipo, false]));
    await gravarConfiguracao({ telegram: { ligado: true, avisos: { ...soVenda, novaVenda: true } } }, { usuario: "zz-tg-admin" });
    // FOTO1: a principal e a b.png (nao a primeira na ordem), e a da reserva nunca vai. SEMFOTO nao tem arquivo.
    const foto1 = await prisma.produto.create({ data: { sku: "ZZ-TG-FOTO1", tituloBase: "ZZ TG Foto 1", estoque: 5, arquivos: { create: [{ arquivo: "a.jpg", ordem: 0 }, { arquivo: "b.png", ordem: 1, principal: true }, { arquivo: "r.jpg", ordem: 0, papel: "RESERVA", principal: true }] } } });
    const foto2 = await prisma.produto.create({ data: { sku: "ZZ-TG-FOTO2", tituloBase: "ZZ TG Foto 2", estoque: 5, arquivos: { create: [{ arquivo: "c.jpg", ordem: 0, principal: true }] } } });
    const semFoto = await prisma.produto.create({ data: { sku: "ZZ-TG-SEMFOTO", tituloBase: "ZZ TG Sem foto", estoque: 5 } });
    const agoraReal = Date.now();
    const item = (ordem, produto, titulo, quantidade, total, quantidadeDoKit = 1) => ({ ordem, produtoId: produto?.id ?? null, titulo, quantidade, quantidadeDoKit, precoUnitario: total, desconto: 0, total });
    const criarVenda = (numero, canal, total, itens, extra = {}) =>
      prisma.pedidoDeVenda.create({
        data: { origem: canal, canal, idExterno: numero, numero, dataDaVenda: new Date(agoraReal - 60 * 60 * 1000), atualizadoNaOrigemEm: new Date(agoraReal), statusDaOrigem: "paid", status: "PAGO", enderecoDeEntrega: {}, pagamento: [], envio: {}, historico: [], totalProdutos: total, desconto: 0, freteCobrado: 0, total, nomeDoComprador: "ZZ TG Cliente", ...extra, itens: { create: itens } },
      });
    // V1: dois produtos com foto (um deles vendido como Kit de 20, gravado em 20 unidades), um item fora do Rise e o
    // primeiro produto repetido em outro anuncio (a foto dele vai uma vez so). Desde 24/11/2026 o aviso do ML nao traz o
    // numero do pedido: as vendas do ML do teste sao achadas pelo nome do cliente ou pelo titulo do item.
    const v1 = await criarVenda("ZZ-TG-V1", "MERCADO_LIVRE", 90.7, [item(0, foto1, "Módulo Relé 5V", 2, 25.8), item(1, foto2, "Kit 20 Jumpers", 20, 49.9, 20), item(2, null, "Item fora do Rise", 1, 10), item(3, foto1, "Módulo Relé 5V azul", 1, 5)], {
      nomeDoComprador: "ZZ TG Cliente V1",
      despacharAte: new Date("2026-11-25T21:00:00.000Z"),
      envio: { transportadora: "me2", servico: "Coleta" },
    });
    const v2 = await criarVenda("ZZ-TG-V2", "LOJA_INTEGRADA", 49.9, [item(0, foto2, "Jumper avulso", 3, 49.9)], { envio: { transportadora: "Correios", servico: "Sedex" }, despacharAte: new Date("2026-11-25T21:00:00.000Z") });
    const v3 = await criarVenda("ZZ-TG-V3", "BLING", 12, [item(0, semFoto, "Sem foto no Rise", 1, 12)], { envio: { transportadora: "Jadlog", servico: null } });
    const lerFoto = async (sku, arquivo) => Buffer.from(`${sku}/${arquivo}`);
    const textoV1 = "Canal de venda: Mercado Livre\nCliente: ZZ TG Cliente V1\n2× ZZ-TG-FOTO1 Módulo Relé 5V - R$12,90 cada\n1× ZZ-TG-FOTO2 Kit 20 Jumpers - R$49,90\n1× Item fora do Rise - R$10,00\n1× ZZ-TG-FOTO1 Módulo Relé 5V azul - R$5,00\nEnviar até: 25/11 (quarta)\nTotal: R$90,70";
    const textoV2 = "Canal de venda: LI - Pedido: ZZ-TG-V2\nCliente: ZZ TG Cliente\n3× ZZ-TG-FOTO2 Jumper avulso - R$16,63 cada\nEnvio: Correios (Sedex)\nTotal: R$49,90";
    const textoV3 = "Canal de venda: Bling - Pedido: ZZ-TG-V3\nCliente: ZZ TG Cliente\n1× ZZ-TG-SEMFOTO Sem foto no Rise - R$12,00\nEnvio: Jadlog\nTotal: R$12,00";

    conferir("fotos da venda: a principal de cada produto, na ordem dos itens e sem repetir", (await a.fotosDaVenda(v1.id, { lerFoto })).map((f) => [f.nome, f.tipo, f.bytes.toString()]), [["b.png", "image/png", "ZZ-TG-FOTO1/b.png"], ["c.jpg", "image/jpeg", "ZZ-TG-FOTO2/c.jpg"]]);
    const sumiu = async (sku, arquivo) => {
      if (arquivo === "c.jpg") throw new Error("ENOENT");
      return lerFoto(sku, arquivo);
    };
    conferir("fotos da venda: a que sumiu do disco, a grande demais e o produto sem foto ficam de fora", [(await a.fotosDaVenda(v1.id, { lerFoto: sumiu })).map((f) => f.nome), (await a.fotosDaVenda(v2.id, { lerFoto: async () => Buffer.alloc(10 * 1024 * 1024 + 1) })).length, (await a.fotosDaVenda(v3.id, { lerFoto })).length], [["b.png"], 0, 0]);

    const falsoV = criarTelegramFalso();
    const clienteV = criarClienteTelegram({ token: TOKEN, requisitar: falsoV.requisitar, urlPublica: "https://rise.4hobby.com.br" });
    const comFoto = { cliente: clienteV, ...soTeste, ...semPausa, lerFoto };
    await a.rodarAvisosDoTelegram({ agora: agoraReal, ...comFoto });
    const albumV1 = falsoV.fotos.find((f) => f.media?.[0]?.caption?.includes("Cliente V1"));
    conferir(
      "venda com dois produtos: album com uma foto de cada e o texto na legenda",
      [albumV1?.metodo, albumV1?.chat_id, albumV1?.arquivos.map((x) => [x.nome, x.tipo]), albumV1?.media[0].caption, albumV1?.media[0].caption_entities?.[0].url],
      ["sendMediaGroup", "zz-tg-chat-dono", [["b.png", "image/png"], ["c.jpg", "image/jpeg"]], `${textoV1}\nAbrir no Rise`, `https://rise.4hobby.com.br/pedidos/${v1.id}`],
    );
    const fotoV2 = falsoV.fotos.find((f) => f.caption?.includes("ZZ-TG-V2"));
    conferir("venda com um produto: uma foto com a legenda e o botao", [fotoV2?.metodo, fotoV2?.arquivos.map((x) => x.nome), fotoV2?.caption, fotoV2?.reply_markup?.inline_keyboard[0][0].url], ["sendPhoto", ["c.jpg"], textoV2, `https://rise.4hobby.com.br/pedidos/${v2.id}`]);
    const textoSemFoto = falsoV.mensagens.find((m) => m.text.includes("ZZ-TG-V3"));
    conferir("venda de produto sem foto: so o texto, com o botao", [textoSemFoto?.text, textoSemFoto?.reply_markup?.inline_keyboard[0][0].url, falsoV.fotos.some((f) => JSON.stringify(f).includes("ZZ-TG-V3"))], [textoV3, `https://rise.4hobby.com.br/pedidos/${v3.id}`, false]);
    conferir("a venda com foto nao sai tambem em texto", falsoV.mensagens.some((m) => m.text.includes("Cliente V1") || m.text.includes("ZZ-TG-V2")), false);
    const linhasDasVendas = await prisma.avisoTelegram.findMany({ where: { chatId: "zz-tg-chat-dono", tipo: "novaVenda", OR: [v1, v2, v3].map((v) => ({ chave: { startsWith: `nova-venda:${v.id}:` } })) }, select: { enviadoEm: true, tentativas: true } });
    conferir("as tres vendas ficam marcadas como enviadas, numa tentativa", [linhasDasVendas.length, linhasDasVendas.every((l) => l.enviadoEm && l.tentativas === 1)], [3, true]);
    const fotosAntes = falsoV.fotos.length;
    await a.rodarAvisosDoTelegram({ agora: agoraReal + 60000, ...comFoto });
    conferir("a volta seguinte nao repete a venda", [falsoV.fotos.length, falsoV.mensagens.filter((m) => m.text.includes("ZZ-TG-V")).length], [fotosAntes, 1]);

    // Resumo das 20h com as vendas do dia (19/11/2026), num dia de 2025 que so tem as vendas do teste: duas no ML (uma
    // sem lucro calculado), uma na LI ja fechada (vale o lucro real, nao o estimado). Desde 20/11/2026 (pedido do dono:
    // "vendas após as 20hrs contabiliza para o dia seguinte") o resumo conta das 20h da vespera as 20h do dia, em Sao
    // Paulo: a das 20h30 da vespera entra; a cancelada, a das 19h30 da vespera e a das 20h30 do dia ficam de fora, e
    // a das 20h30 do dia aparece no resumo do dia seguinte.
    conferir("janela do resumo: das 20h da vespera as 20h do dia, em Sao Paulo", Object.values(a.janelaDoResumo("2025-03-20")).map((d) => d.toISOString()), ["2025-03-19T23:00:00.000Z", "2025-03-20T23:00:00.000Z"]);
    const vendaEm = (numero, canal, quando, total, extra = {}) =>
      prisma.pedidoDeVenda.create({
        data: { origem: canal, canal, idExterno: numero, numero, dataDaVenda: new Date(quando), atualizadoNaOrigemEm: new Date(quando), statusDaOrigem: "paid", status: "PAGO", enderecoDeEntrega: {}, pagamento: [], envio: {}, historico: [], totalProdutos: total, desconto: 0, freteCobrado: 0, total, ...extra },
      });
    await vendaEm("ZZ-TG-R1", "MERCADO_LIVRE", "2025-03-20T15:00:00.000Z", 100, { lucroEstimado: 20 });
    await vendaEm("ZZ-TG-R2", "MERCADO_LIVRE", "2025-03-20T18:00:00.000Z", 50.5);
    await vendaEm("ZZ-TG-R3", "LOJA_INTEGRADA", "2025-03-20T03:30:00.000Z", 30, { status: "ENTREGUE", lucroFechado: true, lucroEstimado: 9, lucroReal: 7.25 });
    await vendaEm("ZZ-TG-R4", "MERCADO_LIVRE", "2025-03-20T16:00:00.000Z", 999, { status: "CANCELADO", lucroEstimado: 300 });
    await vendaEm("ZZ-TG-R5", "BLING", "2025-03-19T22:30:00.000Z", 77, { lucroEstimado: 10 });
    await vendaEm("ZZ-TG-R6", "BLING", "2025-03-20T23:30:00.000Z", 88, { lucroEstimado: 10 });
    await vendaEm("ZZ-TG-R7", "BLING", "2025-03-19T23:30:00.000Z", 40, { lucroEstimado: 5 });
    // Loja Integrada conta pelo pagamento (pedido do dono em 20/11/2026: "vendas da li nao pagas nao devem ser
    // contabilizda. Se for paga depois das 20hrs entra para o dia seguinte"): R8 foi vendida no dia e nao foi paga (fora);
    // R9 foi vendida dois dias antes e paga no dia, as 11h (dentro); R10 foi vendida no dia as 10h e paga as 20h30
    // (fora do dia, dentro do seguinte). A R3 nao tem historico: vale a data da venda.
    const pagaEm = (quando) => ({ status: "PAGO", statusDaOrigem: "pedido_pago", historico: [{ em: quando, statusDaOrigem: "pedido_pago" }] });
    await vendaEm("ZZ-TG-R8", "LOJA_INTEGRADA", "2025-03-20T12:00:00.000Z", 60, { status: "AGUARDANDO_PAGAMENTO", statusDaOrigem: "aguardando_pagamento", lucroEstimado: 6 });
    await vendaEm("ZZ-TG-R9", "LOJA_INTEGRADA", "2025-03-18T12:00:00.000Z", 25, { ...pagaEm("2025-03-20T14:00:00.000Z"), lucroEstimado: 4 });
    await vendaEm("ZZ-TG-R10", "LOJA_INTEGRADA", "2025-03-20T13:00:00.000Z", 15, { ...pagaEm("2025-03-20T23:30:00.000Z"), lucroEstimado: 2 });
    const resumoComVendas = await a.resumoDoDia({ agora: sp2030("2025-03-20") });
    conferir("resumo: vendas das 20h da vespera as 20h do dia, por canal, valor e lucro", resumoComVendas.vendas, {
      pedidos: 5,
      valor: 245.5,
      lucro: 36.25,
      semLucro: 1,
      canais: [{ canal: "MERCADO_LIVRE", pedidos: 2, valor: 150.5 }, { canal: "LOJA_INTEGRADA", pedidos: 2, valor: 55 }, { canal: "BLING", pedidos: 1, valor: 40 }],
    });
    conferir("resumo: quem calcula nao manda mais as varreduras", "varreduras" in resumoComVendas, false);
    // A linha das paradas usa a MESMA conta do filtro da lista de Vendas (uma fonte so).
    const { contarConferidasParadas } = await import("../src/lib/conferencia/paradas.js");
    conferir("resumo: traz a contagem das conferidas paradas, a mesma do filtro", resumoComVendas.paradas, await contarConferidasParadas());
    // A linha das paradas e opcional: se a conta quebrar, o resumo sai igual, sem a linha.
    const erroAntes = console.error;
    let registrou = 0;
    console.error = () => { registrou += 1; };
    let semParadas;
    try {
      semParadas = await a.resumoDoDia({ agora: sp2030("2025-03-20"), contarParadas: async () => { throw new Error("banco caiu"); } });
    } finally {
      console.error = erroAntes;
    }
    conferir("resumo: a conta das paradas que falha nao derruba o resumo (sai sem a linha, com o erro no log)", [semParadas.vendas.pedidos === resumoComVendas.vendas.pedidos, semParadas.paradas, (await import("../src/lib/telegram/texto.js")).mensagemDoAviso("resumoDoDia", { dia: "20/03", consultas: 0, anotadas: 0, zerados: [], ia: { gastoBrl: 0, tetoBrl: 70 }, ...semParadas, vendas: semParadas.vendas }).texto.includes("parada"), registrou], [true, null, false, 1]);
    const resumoDoDiaSeguinte = await a.resumoDoDia({ agora: sp2030("2025-03-21") });
    conferir("a venda depois das 20h entra no resumo do dia seguinte, e so nele", [resumoDoDiaSeguinte.dia, resumoDoDiaSeguinte.vendas.pedidos, resumoDoDiaSeguinte.vendas.valor, resumoDoDiaSeguinte.vendas.canais.find((c) => c.canal === "BLING")], ["21/03", 2, 103, { canal: "BLING", pedidos: 1, valor: 88 }]);
    conferir("LI paga depois das 20h entra no dia seguinte; a nao paga nao entra em dia nenhum", [resumoDoDiaSeguinte.vendas.canais.find((c) => c.canal === "LOJA_INTEGRADA"), resumoDoDiaSeguinte.vendas.lucro, (await a.vendasDoDia({ inicio: new Date("2025-03-01T00:00:00.000Z"), fim: new Date("2025-04-01T00:00:00.000Z") })).canais.find((c) => c.canal === "LOJA_INTEGRADA")], [{ canal: "LOJA_INTEGRADA", pedidos: 1, valor: 15 }, 12, { canal: "LOJA_INTEGRADA", pedidos: 3, valor: 70 }]);
    await gravarConfiguracao({ telegram: { ligado: true, avisos: { ...soVenda, novaVenda: false, resumoDoDia: true } } }, { usuario: "zz-tg-admin" });
    const falsoR = criarTelegramFalso();
    await a.rodarAvisosDoTelegram({ agora: sp2030("2025-03-20"), cliente: criarClienteTelegram({ token: TOKEN, requisitar: falsoR.requisitar }), ...soTeste, ...semPausa });
    conferir(
      "o resumo das 20h chega com as vendas, os canais e o lucro",
      falsoR.mensagens.find((m) => m.text.startsWith("Resumo de 20/03"))?.text.split("\n").slice(0, 6),
      ["Resumo de 20/03", "Vendas do dia: 5 · R$245,50", "Mercado Livre: 2 vendas · R$150,50", "Loja Integrada: 2 vendas · R$55,00", "Bling: 1 venda · R$40,00", "Lucro do dia: R$36,25 (fora 1 venda sem custo)"],
    );
    conferir("o resumo que chega tem 8 linhas e nenhuma de varredura", [falsoR.mensagens.find((m) => m.text.startsWith("Resumo de 20/03"))?.text.split("\n").length, falsoR.mensagens.some((m) => m.text.includes("Varredura"))], [8, false]);
    await gravarConfiguracao({ telegram: { ligado: true, avisos: { ...soVenda, novaVenda: true } } }, { usuario: "zz-tg-admin" });

    // Loja Integrada so avisa com o pagamento aprovado (pedido do dono em 20/11/2026: "Nos pedidos da Li apenas me enviar
    // se o pagamento tiver sido aprovado"). L1 nasce aguardando pagamento e nao avisa; pago, avisa na volta seguinte. L2
    // foi vendido ha 3 dias e pago agora (boleto): avisa, embora lido pelo Rise ha muito tempo. L3 foi pago ha 2 dias e
    // enviado agora (carga antiga): nao avisa. L4 e do Mercado Livre aguardando pagamento: continua avisando como antes.
    const HORA = 60 * 60 * 1000;
    const ha = (ms) => new Date(agoraReal - ms);
    const vendaComSituacao = (numero, { canal = "LOJA_INTEGRADA", status, statusDaOrigem, vendidaHa, historico = [] }) =>
      prisma.pedidoDeVenda.create({
        data: { origem: canal, canal, idExterno: numero, numero, dataDaVenda: ha(vendidaHa), criadoEm: ha(vendidaHa), atualizadoNaOrigemEm: new Date(agoraReal), statusDaOrigem, status, enderecoDeEntrega: {}, pagamento: [], envio: {}, historico, totalProdutos: 10, desconto: 0, freteCobrado: 0, total: 10, nomeDoComprador: `ZZ TG Cliente ${numero}` },
      });
    const l1 = await vendaComSituacao("ZZ-TG-L1", { status: "AGUARDANDO_PAGAMENTO", statusDaOrigem: "aguardando_pagamento", vendidaHa: HORA / 2 });
    await vendaComSituacao("ZZ-TG-L2", { status: "PAGO", statusDaOrigem: "pedido_pago", vendidaHa: 72 * HORA, historico: [{ em: ha(72 * HORA).toISOString(), statusDaOrigem: "aguardando_pagamento" }, { em: ha(HORA / 2).toISOString(), statusDaOrigem: "pedido_pago" }] });
    await vendaComSituacao("ZZ-TG-L3", { status: "ENVIADO", statusDaOrigem: "pedido_enviado", vendidaHa: 72 * HORA, historico: [{ em: ha(48 * HORA).toISOString(), statusDaOrigem: "pedido_pago" }, { em: ha(HORA).toISOString(), statusDaOrigem: "pedido_enviado" }] });
    await vendaComSituacao("ZZ-TG-L4", { canal: "MERCADO_LIVRE", status: "AGUARDANDO_PAGAMENTO", statusDaOrigem: "payment_required", vendidaHa: HORA / 2 });
    const quaisChegaram = (falso) => ["ZZ-TG-L1", "ZZ-TG-L2", "ZZ-TG-L3", "ZZ-TG-L4"].map((numero) => falso.mensagens.filter((m) => m.text.includes(numero)).length);
    const falsoL = criarTelegramFalso();
    await a.rodarAvisosDoTelegram({ agora: agoraReal + 90000, ...comFoto, cliente: criarClienteTelegram({ token: TOKEN, requisitar: falsoL.requisitar }) });
    conferir("LI aguardando pagamento nao avisa; paga agora avisa, mesmo vendida ha 3 dias; paga ha 2 dias nao; o ML segue igual", quaisChegaram(falsoL), [0, 1, 0, 1]);
    await prisma.pedidoDeVenda.update({ where: { id: l1.id }, data: { status: "PAGO", statusDaOrigem: "pedido_pago", historico: [{ em: new Date(agoraReal + 95000).toISOString(), statusDaOrigem: "pedido_pago" }] } });
    const falsoL2 = criarTelegramFalso();
    await a.rodarAvisosDoTelegram({ agora: agoraReal + 100000, ...comFoto, cliente: criarClienteTelegram({ token: TOKEN, requisitar: falsoL2.requisitar }) });
    conferir("LI: o pagamento aprovado dispara o aviso, e os ja avisados nao repetem", quaisChegaram(falsoL2), [1, 0, 0, 0]);
    conferir("LI: o aviso do pedido pago e o de nova venda", falsoL2.mensagens.find((m) => m.text.includes("ZZ-TG-L1"))?.text, "Canal de venda: LI - Pedido: ZZ-TG-L1\nCliente: ZZ TG Cliente ZZ-TG-L1\nTotal: R$10,00");
    const { pagoEmNoHistoricoDaLI } = await import("../src/lib/pedidos/despacho.js");
    conferir("LI: o pagamento e o 1o passo pago do historico; sem ele, nulo", [pagoEmNoHistoricoDaLI([{ em: "2026-11-20T15:00:00.000Z", statusDaOrigem: "pedido_enviado" }, { em: "2026-11-19T12:00:00.000Z", statusDaOrigem: "pedido_pago" }, { em: "2026-11-18T12:00:00.000Z", statusDaOrigem: "aguardando_pagamento" }])?.toISOString(), pagoEmNoHistoricoDaLI([{ em: "2026-11-18T12:00:00.000Z", statusDaOrigem: "aguardando_pagamento" }]), pagoEmNoHistoricoDaLI(null)], ["2026-11-19T12:00:00.000Z", null, null]);

    // O Telegram recusa o album (foto fora do padrao dele): a venda chega em texto na mesma volta.
    await criarVenda("ZZ-TG-V4", "MERCADO_LIVRE", 30, [item(0, foto1, "Recusada A", 1, 10), item(1, foto2, "Recusada B", 1, 20)]);
    const recusa = criarTelegramFalso({ falhas: { sendMediaGroup: { status: 400, description: "Bad Request: PHOTO_INVALID_DIMENSIONS" } } });
    await a.rodarAvisosDoTelegram({ agora: agoraReal + 120000, ...comFoto, cliente: criarClienteTelegram({ token: TOKEN, requisitar: recusa.requisitar }) });
    const linhaV4 = await prisma.avisoTelegram.findFirst({ where: { chatId: "zz-tg-chat-dono", texto: { contains: "Recusada A" } } });
    conferir("album recusado: a venda sai em texto e fica enviada", [recusa.chamadas.filter((c) => c.metodo === "sendMediaGroup").length, recusa.mensagens.filter((m) => m.text.includes("Recusada A")).length, Boolean(linhaV4?.enviadoEm), linhaV4?.erro], [1, 1, true, null]);

    // Chat que bloqueou o bot: a recusa da foto ja basta, sem a segunda tentativa em texto.
    await criarVenda("ZZ-TG-V5", "MERCADO_LIVRE", 20, [item(0, foto2, "Bloqueada", 1, 20)]);
    const bloqV = criarTelegramFalso({ falhas: { sendPhoto: { status: 403, description: "Forbidden: bot was blocked by the user" } } });
    await a.rodarAvisosDoTelegram({ agora: agoraReal + 180000, ...comFoto, cliente: criarClienteTelegram({ token: TOKEN, requisitar: bloqV.requisitar }) });
    const linhaV5 = await prisma.avisoTelegram.findFirst({ where: { chatId: "zz-tg-chat-dono", texto: { contains: "Bloqueada" } } });
    conferir("bloqueado na foto: nao tenta o texto e nao insiste", [bloqV.mensagens.filter((m) => m.text.includes("Bloqueada")).length, linhaV5?.tentativas, linhaV5?.enviadoEm], [0, 3, null]);

    // Insumo abaixo do minimo (04/12/2026): um aviso por queda, com o botao que abre a reposicao de Compras.
    console.log("\nInsumo abaixo do minimo");
    const { TIPOS_DE_AVISO: TODOS, ROTULO_DO_AVISO: ROTULOS, ROTULO_DO_BOTAO: BOTOES } = await import("../src/lib/telegram/avisosTipos.js");
    const { mensagemDoAviso: mensagemDoAvisoB } = await import("../src/lib/telegram/texto.js");
    const compras = await import("../src/lib/compras/banco.js");
    conferir("tipo, rotulo e botao do insumo", [TODOS.includes("insumoMinimo"), ROTULOS.insumoMinimo, BOTOES.insumoMinimo, a.caminhoDoAviso("insumo-minimo:abc:55")], [true, "Insumo abaixo do mínimo", "Abrir reposição", "/compras/estoque-minimo"]);
    // O que ficou pendente dos blocos de cima sai da frente (o teto e de 10 mensagens por volta).
    await prisma.avisoTelegram.updateMany({ where: { chatId: { startsWith: "zz-tg-" }, enviadoEm: null }, data: { enviadoEm: new Date() } });
    const soInsumo = (ligado) => ({ telegram: { ligado: true, avisos: Object.fromEntries(TODOS.map((tipo) => [tipo, ligado && tipo === "insumoMinimo"])) } });
    await gravarConfiguracao(soInsumo(true), { usuario: "zz-tg-admin" });
    const insumo = await prisma.produto.create({ data: { sku: "ZZ-TG-INS", tituloBase: "ZZ-TG Saquinho", insumo: true, insumoTipo: "SAQUINHO_ZIP", estoque: 180, estoqueMinimo: 200 } });
    const falsoI = criarTelegramFalso();
    const clienteI = criarClienteTelegram({ token: TOKEN, requisitar: falsoI.requisitar, urlPublica: "https://rise.4hobby.com.br" });
    const doInsumo = () => falsoI.mensagens.filter((m) => m.text.includes("ZZ-TG-INS"));
    let volta = 0;
    const rodadaDoInsumo = async () => {
      const antes = doInsumo().length;
      await a.rodarAvisosDoTelegram({ agora: new Date("2025-03-20T12:00:00.000Z").getTime() + volta++ * 60000, cliente: clienteI, ...soTeste, ...semPausa });
      return doInsumo().length - antes;
    };
    const estoqueDoInsumo = (estoque) => prisma.produto.update({ where: { id: insumo.id }, data: { estoque } });

    conferir("avisa uma vez", [await rodadaDoInsumo(), await rodadaDoInsumo()], [1, 0]);
    conferir("texto", doInsumo().at(-1).text.split("\n").slice(0, 3), ["Insumo abaixo do mínimo", "ZZ-TG Saquinho (ZZ-TG-INS)", "Estoque: 180 · mínimo: 200"]);
    conferir("botao", doInsumo().at(-1).reply_markup.inline_keyboard[0][0], { text: "Abrir reposição", url: "https://rise.4hobby.com.br/compras/estoque-minimo" });
    await estoqueDoInsumo(250);
    const subiu = await rodadaDoInsumo();
    await estoqueDoInsumo(150);
    conferir("voltou e caiu de novo avisa de novo", [subiu, await rodadaDoInsumo(), doInsumo().at(-1).text.includes("Estoque: 150 · mínimo: 200")], [0, 1, true]);

    // Pedido a caminho que cobre o minimo: sai da conta (e rearma); cancelado o pedido, avisa de novo.
    const fornecedorI = await prisma.fornecedor.create({ data: { nome: "ZZ-TG Fornecedor", cnpj: null, prazoEntregaDias: 7 } });
    const vinculoI = await prisma.produtoFornecedor.create({ data: { produtoId: insumo.id, fornecedorId: fornecedorI.id, codigo: "ZZTG-N2", descricao: "Saquinho pacote com 1000", precoFornecedor: 35, precoCusto: 0.035, fator: 1000, padrao: true } });
    await prisma.avisoTelegram.deleteMany({ where: { chave: { startsWith: `insumo-minimo:${insumo.id}:` } } });
    const pedidoI = await compras.adicionarAoPedido({ produtoId: insumo.id, vinculoId: vinculoI.id, quantidade: 1 });
    await compras.mudarStatus(pedidoI.pedidoId, "ENVIADO");
    conferir("com pedido a caminho nao avisa", await rodadaDoInsumo(), 0);
    await prisma.pedidoDeCompra.deleteMany({ where: { id: pedidoI.pedidoId } });

    await estoqueDoInsumo(0);
    conferir("insumo zerado nao entra no produto que zerou", [(await a.avisosDevidos("produtoZerou", {})).some((aviso) => aviso.dados.sku === "ZZ-TG-INS"), (await a.avisosDevidos("insumoMinimo", {})).filter((aviso) => aviso.dados.sku === "ZZ-TG-INS").map((aviso) => [aviso.chave, aviso.dados.estoque, aviso.dados.minimo])], [false, [[`insumo-minimo:${insumo.id}`, 0, 200]]]);
    await prisma.avisoTelegram.deleteMany({ where: { chave: { startsWith: `insumo-minimo:${insumo.id}:` } } });
    await gravarConfiguracao(soInsumo(false), { usuario: "zz-tg-admin" });
    conferir("tipo desmarcado nao avisa", await rodadaDoInsumo(), 0);
    await prisma.produto.update({ where: { id: insumo.id }, data: { ativo: false } });
    conferir("insumo inativo nao conta", (await a.avisosDevidos("insumoMinimo", {})).some((aviso) => aviso.dados.sku === "ZZ-TG-INS"), false);

    // Venda de cliente bloqueado (Pos-venda, 04/12/2026): um aviso por pedido NOVO que a leitura marcou com `clienteBloqueado`.
    console.log("\nVenda de cliente bloqueado");
    conferir("rotulo, padrao e botao", [TODOS.includes("clienteBloqueado"), ROTULOS.clienteBloqueado, a.caminhoDoAviso("cliente-bloqueado:abc")], [true, "Venda de cliente bloqueado", "/pedidos/abc"]);
    conferir("texto do aviso", mensagemDoAvisoB("clienteBloqueado", { pedidoId: "p1", numero: "ZZ-TG-B1", cliente: "João da Silva" }), { texto: "Venda de cliente bloqueado: João da Silva · Pedido ZZ-TG-B1", caminho: "/pedidos/p1" });
    conferir("texto neutraliza o nome", mensagemDoAvisoB("clienteBloqueado", { pedidoId: "p1", numero: "1", cliente: "a@b.com" }).texto.includes("@"), false);
    await prisma.avisoTelegram.updateMany({ where: { chatId: { startsWith: "zz-tg-" }, enviadoEm: null }, data: { enviadoEm: new Date() } });
    const soBloqueado = (ligado) => ({ telegram: { ligado: true, avisos: Object.fromEntries(TODOS.map((tipo) => [tipo, ligado && tipo === "clienteBloqueado"])) } });
    await gravarConfiguracao(soBloqueado(true), { usuario: "zz-tg-admin" });
    const marcado = await criarVenda("ZZ-TG-BLOQ1", "BLING", 30, [item(0, semFoto, "Peça do bloqueado", 1, 30)], { nomeDoComprador: "ZZ TG Bloqueado", avisos: ["clienteBloqueado"] });
    await criarVenda("ZZ-TG-BLOQ2", "BLING", 30, [item(0, semFoto, "Peça do livre", 1, 30)], { nomeDoComprador: "ZZ TG Livre", avisos: [] });
    await criarVenda("ZZ-TG-BLOQ3", "BLING", 30, [item(0, semFoto, "Peça relida", 1, 30)], { nomeDoComprador: "ZZ TG Antigo", avisos: ["clienteBloqueado"], criadoEm: new Date(agoraReal - 5 * 60 * 60 * 1000) });
    const falsoB = criarTelegramFalso();
    const clienteB = criarClienteTelegram({ token: TOKEN, requisitar: falsoB.requisitar, urlPublica: "https://rise.4hobby.com.br" });
    const doBloqueado = () => falsoB.mensagens.filter((m) => m.text.includes("Venda de cliente bloqueado"));
    await a.rodarAvisosDoTelegram({ agora: agoraReal, cliente: clienteB, ...soTeste, ...semPausa });
    await a.rodarAvisosDoTelegram({ agora: agoraReal + 60000, cliente: clienteB, ...soTeste, ...semPausa });
    conferir("avisa so o pedido novo marcado, uma vez", doBloqueado().map((m) => m.text), ["Venda de cliente bloqueado: ZZ TG Bloqueado · Pedido ZZ-TG-BLOQ1"]);
    conferir("botao abre o pedido", doBloqueado()[0].reply_markup.inline_keyboard[0][0], { text: "Abrir no Rise", url: `https://rise.4hobby.com.br/pedidos/${marcado.id}` });
    await prisma.avisoTelegram.deleteMany({ where: { chave: { startsWith: `cliente-bloqueado:${marcado.id}:` } } });
    await gravarConfiguracao(soBloqueado(false), { usuario: "zz-tg-admin" });
    await a.rodarAvisosDoTelegram({ agora: agoraReal + 120000, cliente: clienteB, ...soTeste, ...semPausa });
    conferir("tipo desmarcado nao avisa", doBloqueado().length, 1);

    // Relatorio de domingo dos produtos parados (Central de promocoes, 04/12/2026): domingo a partir das 20h, uma vez por domingo.
    console.log("\nRelatorio de produtos parados");
    // 2026-12-06 e domingo. Horarios em Sao Paulo (UTC-3).
    const spP = (dia, hora, minuto = 0) => new Date(`${dia}T${String(hora + 3).padStart(2, "0")}:${String(minuto).padStart(2, "0")}:00.000Z`).getTime();
    const devidoP = (agora, jaMandadoNoDomingo = false) => a.deveMandarParados({ agora, jaMandadoNoDomingo });
    conferir("parados: domingo 19:59 nao, 20:00 sim", [devidoP(spP("2026-12-06", 19, 59)), devidoP(spP("2026-12-06", 20))], [false, true]);
    conferir("parados: segunda 07:59 nao, 08:00 sim", [devidoP(spP("2026-12-07", 7, 59)), devidoP(spP("2026-12-07", 8))], [false, true]);
    conferir("parados: ja mandado neste domingo nao", devidoP(spP("2026-12-06", 21), true), false);
    conferir("parados: segunda 08:00 sem ter mandado no domingo sim; mandado, nao", [devidoP(spP("2026-12-07", 8)), devidoP(spP("2026-12-07", 8), true)], [true, false]);
    conferir("parados: terca e sabado nao", [devidoP(spP("2026-12-08", 21)), devidoP(spP("2026-12-05", 21))], [false, false]);
    conferir("parados: a chave leva a data do domingo (segunda usa o de ontem)", [a.domingoDoRelatorio(spP("2026-12-06", 20)), a.domingoDoRelatorio(spP("2026-12-07", 8)), a.domingoDoRelatorio(spP("2026-12-08", 8))], ["2026-12-06", "2026-12-06", null]);
    conferir("parados: tipo, rotulo e caminho", [TODOS.includes("produtosParados"), ROTULOS.produtosParados, a.caminhoDoAviso("produtos-parados:2026-12-06")], [true, "Produtos parados há mais de 90 dias (domingo 20h)", "/canais-de-venda/promocoes"]);

    const dadosParados = {
      dia: "06/12", total: 120, dinheiro: 18195.36, novos: 7,
      principais: [{ sku: "100101", nome: "Placa Uno R3", dias: 140, valor: 1234.5, convite: true }, { sku: "130506", nome: "Módulo @Relé 5V", dias: null, valor: 99, convite: false }],
      semVenda: [{ sku: "120608", nome: "Sensor" }], semVendaTotal: 3,
    };
    const textoParados = mensagemDoAvisoB("produtosParados", dadosParados);
    conferir("parados: texto com total, novos, ✉, sem venda e valor sem espaco", textoParados.texto.split("\n"), [
      "Produtos parados há mais de 90 dias · 06/12",
      "120 produtos · R$18.195,36 parados",
      "Novos nesta semana: 7",
      "Maiores valores parados:",
      "• 100101 Placa Uno R3 · 140 dias · R$1.234,50 ✉",
      "• 130506 Módulo ＠Relé 5V · sem venda · R$99,00",
      "Terminaram promoção sem venda:",
      "• 120608 Sensor",
      "e mais 2",
    ]);
    conferir("parados: o botao abre a Central", textoParados.caminho, "/canais-de-venda/promocoes");
    conferir("parados: sem nada para listar so traz o resumo", mensagemDoAvisoB("produtosParados", { dia: "06/12", total: 1, dinheiro: 0, novos: 0 }).texto.split("\n"), ["Produtos parados há mais de 90 dias · 06/12", "1 produto · R$0,00 parados", "Novos nesta semana: 0"]);
    conferir("parados: 10 produtos, 5 sem venda e o 'e mais' cabem no limite", mensagemDoAvisoB("produtosParados", { ...dadosParados, principais: Array.from({ length: 12 }, (_, i) => ({ sku: `P${i}`, nome: "N".repeat(80), dias: 100, valor: 1, convite: false })), semVenda: Array.from({ length: 5 }, (_, i) => ({ sku: `S${i}`, nome: "n" })), semVendaTotal: 9 }).texto.split("\n").length, 21);
    conferir("parados: limite de linhas do tipo", (await import("../src/lib/telegram/texto.js")).limiteDeLinhasDoTipo("produtosParados") >= 21, true);

    // Os dados: os MESMOS numeros da Central. Os produtos de teste valem R$ muito acima de qualquer produto real, para ficarem
    // no topo dos 10 maiores; a base (antesP de criar) diz quanto ja havia.
    const agoraP = spP("2026-12-06", 20, 30);
    const diasAtras = (dias) => new Date(agoraP - dias * 86400000);
    const antesP = await a.relatorioDeParados({ agora: agoraP });
    const paradoP = (sku, extra) => prisma.produto.create({ data: { sku, tituloBase: `ZZ TG ${sku}`, conferido: true, estoque: 1000, custo: 100000, ...extra } });
    const pA = await paradoP("ZZ-TG-PAR-A", { ultimaVendaEm: diasAtras(95), custo: 200000 });
    const pB = await paradoP("ZZ-TG-PAR-B", { ultimaVendaEm: null, custo: 150000 });
    await paradoP("ZZ-TG-PAR-C", { ultimaVendaEm: diasAtras(120), custo: 1 });
    await paradoP("ZZ-TG-PAR-D", { ultimaVendaEm: diasAtras(60), custo: 300000 });
    await prisma.anuncio.create({ data: { produtoId: pA.id, canal: "MERCADO_LIVRE", dados: { promocoes: { convites: [{ id: "c1", nome: "Convite", tipo: "SMART" }] } } } });
    // Promocoes que terminaram: E sem venda desde o inicio (entra), F com venda depois do inicio (nao), G terminou ha 10 dias (nao).
    const pE = await paradoP("ZZ-TG-PAR-E", { ultimaVendaEm: diasAtras(200), custo: 1 });
    const pF = await paradoP("ZZ-TG-PAR-F", { ultimaVendaEm: diasAtras(2), custo: 1 });
    const pG = await paradoP("ZZ-TG-PAR-G", { ultimaVendaEm: null, custo: 1 });
    const promoP = (produtoId, inicioHa, fimHa, situacao = "ENCERRADA") => prisma.promocao.create({ data: { produtoId, grupo: "LOJA_BALCAO", precoPromocional: 10, precoAntes: {}, inicio: diasAtras(inicioHa), fim: diasAtras(fimHa), situacao, origem: "RISE" } });
    await promoP(pE.id, 9, 2);
    await promoP(pF.id, 9, 2);
    await promoP(pG.id, 24, 10);
    // H: fim no futuro (o espelho fechou antes), atualizadoEm novo (a conferencia diaria) e devolvido ha 10 dias: fora da semana.
    // I: fim no futuro e devolvido ha 3 dias: dentro. Sao dois produtos sem venda, so o I entra.
    const pH = await paradoP("ZZ-TG-PAR-H", { ultimaVendaEm: null, custo: 1 });
    const pI = await paradoP("ZZ-TG-PAR-I", { ultimaVendaEm: null, custo: 1 });
    const comDevolucao = (produtoId, devolvidoHa) => prisma.promocao.create({ data: { produtoId, grupo: "ML", precoPromocional: 10, precoAntes: {}, inicio: diasAtras(20), fim: new Date(agoraP + 5 * 86400000), situacao: "ENCERRADA", origem: "RISE", passos: { ml: { aplicadoEm: diasAtras(20).toISOString(), devolvidoEm: diasAtras(devolvidoHa).toISOString() } }, atualizadoEm: new Date(agoraP) } });
    await comDevolucao(pH.id, 10);
    await comDevolucao(pI.id, 3);
    const relP = await a.relatorioDeParados({ agora: agoraP });
    conferir("parados: o total e o R$ parado sobem com os parados de teste (A, B, C, E, G, H, I; D e F venderam ha menos de 90 dias)", [relP.dados.total - antesP.dados.total, Math.round((relP.dados.dinheiro - antesP.dados.dinheiro) * 100) / 100], [7, 200000 * 1000 + 150000 * 1000 + 5 * 1000]);
    conferir("parados: so A passou dos 90 dias nesta semana", relP.dados.novos - antesP.dados.novos, 1);
    conferir("parados: os maiores sao A e B, o A com convite", relP.dados.principais.slice(0, 2).map((p) => [p.sku, p.dias, p.valor, p.convite]), [["ZZ-TG-PAR-A", 95, 200000000, true], ["ZZ-TG-PAR-B", null, 150000000, false]]);
    conferir("parados: sao no maximo 10", relP.dados.principais.length <= 10, true);
    conferir("parados: terminaram sem venda o E (fim) e o I (devolvido ha 3 dias); nao o H (devolvido ha 10 dias, atualizadoEm novo)", [relP.dados.semVendaTotal - antesP.dados.semVendaTotal, relP.dados.semVenda.some((p) => p.sku === "ZZ-TG-PAR-I"), relP.dados.semVenda.some((p) => p.sku === "ZZ-TG-PAR-H")], [2, true, false]);
    const segundaP = await a.relatorioDeParados({ agora: spP("2026-12-07", 8) });
    conferir("parados: o envio de segunda cobre a mesma semana do de domingo", [segundaP.dados.semVenda, segundaP.dados.semVendaTotal, segundaP.dados.dia], [relP.dados.semVenda, relP.dados.semVendaTotal, relP.dados.dia]);
    conferir("parados: o E esta na lista e nem F nem G", [relP.dados.semVenda.some((p) => p.sku === "ZZ-TG-PAR-E"), relP.dados.semVenda.some((p) => p.sku === "ZZ-TG-PAR-F" || p.sku === "ZZ-TG-PAR-G")], [true, false]);
    conferir("parados: texto e botao do relatorio", [relP.texto.includes("R$200.000.000,00") && relP.texto.includes("ZZ-TG-PAR-A"), relP.botao], [true, "/canais-de-venda/promocoes"]);

    // A rotina: domingo 20:30 manda uma vez, na segunda nao repete, e o tipo desmarcado nao manda.
    await prisma.avisoTelegram.updateMany({ where: { chatId: { startsWith: "zz-tg-" }, enviadoEm: null }, data: { enviadoEm: new Date() } });
    // As rodadas de antes usam o relogio de verdade: rodando no domingo depois das 20h ou na segunda (06 e 07/12/2026, o
    // domingo fixo daqui), elas ja deixam o relatorio deste mesmo domingo gravado e o envio abaixo nao sairia.
    await prisma.avisoTelegram.deleteMany({ where: { chave: { startsWith: "produtos-parados:" }, chatId: { startsWith: "zz-tg-" } } });
    const soParados = (ligado) => ({ telegram: { ligado: true, avisos: Object.fromEntries(TODOS.map((tipo) => [tipo, ligado && tipo === "produtosParados"])) } });
    await gravarConfiguracao(soParados(true), { usuario: "zz-tg-admin" });
    const falsoP = criarTelegramFalso();
    const clienteP = criarClienteTelegram({ token: TOKEN, requisitar: falsoP.requisitar, urlPublica: "https://rise.4hobby.com.br" });
    const dosParados = () => falsoP.mensagens.filter((m) => m.text.startsWith("Produtos parados há mais de 90 dias"));
    await a.rodarAvisosDoTelegram({ agora: spP("2026-12-06", 19, 59), cliente: clienteP, ...soTeste, ...semPausa });
    conferir("parados: 19:59 de domingo nao manda", dosParados().length, 0);
    await a.rodarAvisosDoTelegram({ agora: agoraP, cliente: clienteP, ...soTeste, ...semPausa });
    await a.rodarAvisosDoTelegram({ agora: agoraP + 60000, cliente: clienteP, ...soTeste, ...semPausa });
    await a.rodarAvisosDoTelegram({ agora: spP("2026-12-07", 8), cliente: clienteP, ...soTeste, ...semPausa });
    conferir("parados: domingo 20:30 manda uma vez, e a segunda nao repete", dosParados().length, 1);
    conferir("parados: so ao destinatario de teste, com o botao da Central", [dosParados()[0]?.chat_id, dosParados()[0]?.reply_markup?.inline_keyboard[0][0].url], ["zz-tg-chat-dono", "https://rise.4hobby.com.br/canais-de-venda/promocoes"]);
    conferir("parados: a chave leva a data do domingo", (await prisma.avisoTelegram.count({ where: { chave: "produtos-parados:2026-12-06:zz-tg-chat-dono" } })), 1);
    // O worker parado no domingo: a segunda 08:00 manda o do domingo, so uma vez (a chave e a mesma).
    await prisma.avisoTelegram.deleteMany({ where: { chave: { startsWith: "produtos-parados:" } } });
    const falsoP2 = criarTelegramFalso();
    const clienteP2 = criarClienteTelegram({ token: TOKEN, requisitar: falsoP2.requisitar, urlPublica: "https://rise.4hobby.com.br" });
    await a.rodarAvisosDoTelegram({ agora: spP("2026-12-07", 8), cliente: clienteP2, ...soTeste, ...semPausa });
    await a.rodarAvisosDoTelegram({ agora: spP("2026-12-07", 9), cliente: clienteP2, ...soTeste, ...semPausa });
    conferir("parados: segunda 08:00 sem ter saido no domingo manda uma vez, com a chave do domingo", [falsoP2.mensagens.filter((m) => m.text.startsWith("Produtos parados")).length, await prisma.avisoTelegram.count({ where: { chave: "produtos-parados:2026-12-06:zz-tg-chat-dono" } })], [1, 1]);
    await prisma.avisoTelegram.deleteMany({ where: { chave: { startsWith: "produtos-parados:" } } });
    await gravarConfiguracao(soParados(false), { usuario: "zz-tg-admin" });
    await a.rodarAvisosDoTelegram({ agora: agoraP, cliente: clienteP2, ...soTeste, ...semPausa });
    conferir("parados: tipo desmarcado nao manda", falsoP2.mensagens.filter((m) => m.text.startsWith("Produtos parados")).length, 1);
  }

  {
    // 19/11/2026: o aviso do 130506 saiu 7 min atrasado porque a rotina rodava dentro da volta do worker, atras do
    // monitor da Loja Integrada (~8 min). O relogio proprio roda enquanto outra coisa demora, sem sobrepor rodadas.
    console.log("\nRelogio proprio dos avisos");
    const { ligarRelogioDosAvisos } = await import("../src/lib/telegram/relogio.js");
    const esperarMs = (ms) => new Promise((resolver) => setTimeout(resolver, ms));

    let rodadas = 0;
    let emCurso = 0;
    let sobrepostas = 0;
    const relogio = ligarRelogioDosAvisos({
      intervaloMs: 10,
      rodar: async () => {
        emCurso++;
        if (emCurso > 1) sobrepostas++;
        rodadas++;
        await esperarMs(15);
        emCurso--;
      },
    });
    // A "volta lenta" do worker: espera longa que nao deixa de ser assincrona, como o monitor da LI.
    await esperarMs(200);
    conferir("roda varias vezes enquanto outra rotina demora", rodadas >= 4, true);
    conferir("nunca roda duas rodadas ao mesmo tempo", sobrepostas, 0);
    await relogio.parar();
    const depoisDeParar = rodadas;
    await esperarMs(60);
    conferir("parar desliga o relogio", rodadas, depoisDeParar);

    let tentativas = 0;
    const erros = [];
    const comErro = ligarRelogioDosAvisos({
      intervaloMs: 5,
      rodar: async () => {
        tentativas++;
        throw new Error("zz-tg banco fora");
      },
      aoErro: (erro) => erros.push(erro.message),
    });
    await esperarMs(60);
    await comErro.parar();
    conferir("erro numa rodada nao desliga o relogio", [tentativas >= 3, erros[0]], [true, "zz-tg banco fora"]);

    let terminou = false;
    const lento = ligarRelogioDosAvisos({
      intervaloMs: 1000,
      rodar: async () => {
        await esperarMs(40);
        terminou = true;
      },
    });
    await esperarMs(5);
    await lento.parar();
    conferir("parar espera a rodada em curso terminar", terminou, true);
  }

  // --- Pos-venda: bloco "Clientes com reclamacoes" do relatorio de domingo (texto puro, sem parse_mode) ---
  {
    const { blocoClientesComReclamacoes } = await import("../src/lib/clientes/blocoDoDomingo.js");
    const base = "https://rise.exemplo.invalid";
    const cli = (n, nome, motivoMaisComum = "Arrependimento", total = 2) => ({ id: n, nome, total, motivoMaisComum });

    conferir("bloco do domingo: lista vazia = null", blocoClientesComReclamacoes([], { base }), null);
    conferir("bloco do domingo: sem lista = null", blocoClientesComReclamacoes(undefined, { base }), null);

    const um = blocoClientesComReclamacoes([cli(7, "Maria da Silva")], { base });
    conferir("bloco do domingo: texto de um cliente", um.texto, "Clientes com 2 ou mais reclamações:\nMaria da Silva (2 · arrependimento)");
    conferir("bloco do domingo: botao de um cliente", um.botoes, [
      { texto: "Abrir cadastro: Maria", url: `${base}/cadastros/clientes/7?aba=reclamacoes` },
    ]);

    const seis = blocoClientesComReclamacoes([1, 2, 3, 4, 5, 6].map((n) => cli(n, `Cliente${n} Sobrenome`, "Produto com defeito", 3)), { base });
    conferir("bloco do domingo: 6 clientes = 5 botoes", seis.botoes.length, 5);
    conferir("bloco do domingo: o 6o vira link no texto", seis.texto.split("\n").pop(), `Cliente6 Sobrenome (3 · produto com defeito): ${base}/cadastros/clientes/6?aba=reclamacoes`);
    conferir("bloco do domingo: os 5 primeiros nao levam link no texto", seis.texto.split("\n").slice(1, 6).some((l) => l.includes("://")), false);

    // Sem parse_mode, `_ * [` seguem como vieram; o que se neutraliza e o `@` e o `://` do nome (mencao e link de terceiro).
    const esc = blocoClientesComReclamacoes([cli(9, "Jo_ao *Silva* [x] @fulano http://mau.invalid", "Cobranca_indevida")], { base });
    conferir("bloco do domingo: _ * [ ficam como vieram", esc.texto.includes("Jo_ao *Silva* [x]"), true);
    conferir("bloco do domingo: @ e :// do nome neutralizados", /@|:\/\/mau/.test(esc.texto), false);
    conferir("bloco do domingo: o primeiro nome do botao e a primeira palavra", esc.botoes[0].texto, "Abrir cadastro: Jo_ao");

    const semBase = blocoClientesComReclamacoes([cli(1, "Ana Souza"), cli(2, "Bia Lima"), cli(3, "Caio"), cli(4, "Davi"), cli(5, "Eva"), cli(6, "Fabio")], { base: "" });
    conferir("bloco do domingo: base vazia = sem botao", semBase.botoes, []);
    conferir("bloco do domingo: base vazia = sem link no texto", /:\/\/|\/cadastros/.test(semBase.texto), false);
    conferir("bloco do domingo: base vazia mantem as 6 linhas", semBase.texto.split("\n").length, 7);
    conferir("bloco do domingo: base sem http = sem botao", blocoClientesComReclamacoes([cli(1, "Ana")], { base: "rise.exemplo" }).botoes, []);

    const semNome = blocoClientesComReclamacoes([cli(4, "")], { base });
    conferir("bloco do domingo: nome vazio = botao sem sufixo", semNome.botoes[0].texto, "Abrir cadastro");
  }

  {
    // Contas a receber (spec 2026-12-25, secao 9): uma mensagem por dia a partir da hora configurada, so A prazo e
    // manuais, so quando ha algo vencendo hoje ou atrasado. Datas de 2020 para nenhuma conta de verdade entrar.
    console.log("\nContas a receber");
    const a = await import("../src/lib/telegram/avisos.js");
    const { avisoDasContasAReceber } = await import("../src/lib/financeiro/avisos.js");
    const { criarClienteTelegram } = await import("../src/lib/telegram/cliente.js");
    const { criarTelegramFalso } = await import("./lib/telegramFalso.js");
    const { gravarConfiguracao } = await import("../src/lib/riseAi/configuracao.js");
    const { TIPOS_DE_AVISO, ROTULO_DO_AVISO } = await import("../src/lib/telegram/avisosTipos.js");
    const TOKEN = "123456789:" + "D".repeat(35);
    const sp = (dia, hora, minuto = 0) => new Date(`${dia}T${String(hora + 3).padStart(2, "0")}:${String(minuto).padStart(2, "0")}:00.000Z`).getTime();
    await prisma.configFinanceira.upsert({ where: { id: "financeiro" }, create: { id: "financeiro", telegramHora: 8 }, update: { telegramHora: 8 } });
    conferir("contas: tipo e rotulo", [TIPOS_DE_AVISO.includes("contasAReceber"), ROTULO_DO_AVISO.contasAReceber], [true, "Contas a receber: vence hoje e atrasadas"]);

    const conta = (nome, vencimento, valor, extra = {}) =>
      prisma.contaFinanceira.create({
        data: { tipo: "RECEBER", origem: "MANUAL", grupo: "OUTRO", nomeDaPessoa: `ZZ TG ${nome}`, valor, vencimento: new Date(`${vencimento}T00:00:00Z`), vencimentoOriginal: new Date(`${vencimento}T00:00:00Z`), ...extra },
      });
    conferir("contas: nada a avisar e nulo", await avisoDasContasAReceber({ agora: sp("2020-03-10", 9) }), null);
    await conta("Hoje", "2020-03-10", 380);
    await conta("ML vencida", "2020-03-01", 999, { origem: "VENDA", grupo: "MERCADO_LIVRE" });
    await conta("LI vencida", "2020-03-01", 999, { origem: "VENDA", grupo: "LOJA_INTEGRADA" });
    await conta("Quitada", "2020-03-01", 999, { status: "QUITADA", valorBaixado: 999 });
    await conta("Cancelada", "2020-03-01", 999, { status: "CANCELADA" });
    await conta("Futura", "2020-03-11", 999);
    const soHoje = await avisoDasContasAReceber({ agora: sp("2020-03-10", 8) });
    conferir("contas: so o que vence hoje leva ao filtro Hoje", [soHoje?.texto, soHoje?.url], ["Contas a receber: 1 vence hoje (R$380,00)\n• ZZ TG Hoje · R$380,00 · hoje", "/financeiro/receber?situacao=hoje"]);
    await conta("SENAI", "2020-03-03", 1260, { grupo: "A_PRAZO", origem: "VENDA", status: "PARCIAL", valorBaixado: 260 });
    await conta("Um dia", "2020-03-09", 100);
    await conta("Dois dias", "2020-03-08", 140);
    conferir("contas: antes da hora nao sai", await avisoDasContasAReceber({ agora: sp("2020-03-10", 7, 59) }), null);
    const texto = [
      "Contas a receber: 1 vence hoje (R$380,00) · 3 atrasadas (R$1.240,00)",
      "• ZZ TG SENAI · R$1.000,00 · 7 dias",
      "• ZZ TG Dois dias · R$140,00 · 2 dias",
      "• ZZ TG Um dia · R$100,00 · 1 dia",
      "• ZZ TG Hoje · R$380,00 · hoje",
    ].join("\n");
    const aviso = await avisoDasContasAReceber({ agora: sp("2020-03-10", 8) });
    conferir("contas: chave, texto e link do dia", [aviso?.chave, aviso?.texto, aviso?.url], ["contas-receber:2020-03-10", texto, "/financeiro/receber?situacao=atrasadas"]);

    conferir("contas: o administrador ve o financeiro", (await a.destinatarios()).filter((d) => d.login === "zz-tg-dono").map((d) => d.financeiro), [true]);
    await gravarConfiguracao({ telegram: { ligado: true, avisos: Object.fromEntries(TIPOS_DE_AVISO.map((tipo) => [tipo, tipo === "contasAReceber"])) } }, { usuario: "zz-tg-admin" });
    await prisma.avisoTelegram.updateMany({ where: { chatId: { startsWith: "zz-tg-" }, enviadoEm: null }, data: { enviadoEm: new Date() } });
    // Hoje quem recebe e sempre o Administrador, que ve tudo: o segundo destinatario e montado a mao para o corte.
    const comQuemNaoVe = { filtrarDestinatarios: (lista) => [...lista.filter((d) => d.login.startsWith("zz-tg-")), { login: "zz-tg-sem", chatId: "zz-tg-chat-sem", financeiro: false }] };
    const falso = criarTelegramFalso();
    const cliente = criarClienteTelegram({ token: TOKEN, requisitar: falso.requisitar, urlPublica: "https://rise.4hobby.com.br" });
    const volta = (agora) => a.rodarAvisosDoTelegram({ agora, cliente, ...comQuemNaoVe, pausaMs: 0 });
    await volta(sp("2020-03-10", 7, 59));
    conferir("contas: as 07:59 nao sai", falso.mensagens.length, 0);
    await volta(sp("2020-03-10", 8));
    await volta(sp("2020-03-10", 8, 1));
    await volta(sp("2020-03-10", 23));
    conferir("contas: sai uma vez no dia, so a quem ve o financeiro", falso.mensagens.map((m) => [m.chat_id, m.text]), [["zz-tg-chat-dono", texto]]);
    conferir("contas: o botao abre as atrasadas", falso.mensagens[0]?.reply_markup?.inline_keyboard[0][0], { text: "Abrir no Rise", url: "https://rise.4hobby.com.br/financeiro/receber?situacao=atrasadas" });
    conferir("contas: link de um dia so com vencimento hoje", a.caminhoDoAviso("contas-receber:2020-03-10:x", "Contas a receber: 2 vencem hoje (R$1,00)\n• atrasada · R$1,00 · hoje"), "/financeiro/receber?situacao=hoje");

    for (const n of [1, 2, 3]) await conta(`Extra ${n}`, "2020-03-10", 10);
    const cheio = (await avisoDasContasAReceber({ agora: sp("2020-03-10", 8) }))?.texto.split("\n");
    conferir("contas: 5 linhas e o resto contado", [cheio?.length, cheio?.[0], cheio?.at(-1)], [7, "Contas a receber: 4 vencem hoje (R$410,00) · 3 atrasadas (R$1.240,00)", "e mais 2"]);
    await prisma.contaFinanceira.deleteMany({ where: { nomeDaPessoa: { startsWith: "ZZ TG " } } });
  }

  {
    // Contas a pagar (spec 2026-12-25-contas-a-pagar-design.md, secao 10): uma mensagem por dia, so quando ha algo
    // atrasado, de hoje ou dos proximos 3 dias. Datas de 2020 para nenhuma conta de verdade entrar.
    console.log("\nContas a pagar");
    const a = await import("../src/lib/telegram/avisos.js");
    const { avisoDasContasAPagar } = await import("../src/lib/financeiro/pagar/avisos.js");
    const { criarClienteTelegram } = await import("../src/lib/telegram/cliente.js");
    const { criarTelegramFalso } = await import("./lib/telegramFalso.js");
    const { gravarConfiguracao, lerConfiguracao } = await import("../src/lib/riseAi/configuracao.js");
    const { permissoesDoLogin } = await import("../src/lib/acessos/banco.js");
    const { TIPOS_DE_AVISO, ROTULO_DO_AVISO } = await import("../src/lib/telegram/avisosTipos.js");
    const TOKEN = "123456789:" + "D".repeat(35);
    const sp = (dia, hora, minuto = 0) => new Date(`${dia}T${String(hora).padStart(2, "0")}:${String(minuto).padStart(2, "0")}:00.000-03:00`).getTime();
    await prisma.configFinanceira.upsert({ where: { id: "financeiro" }, create: { id: "financeiro", telegramHora: 8 }, update: { telegramHora: 8 } });
    conferir("pagar: tipo e rotulo", [TIPOS_DE_AVISO.includes("contasAPagar"), ROTULO_DO_AVISO.contasAPagar], [true, "Contas a pagar: vence hoje, atrasadas e próximos 3 dias"]);

    const conta = (nome, vencimento, valor, extra = {}) =>
      prisma.contaAPagar.create({
        data: { origem: "MANUAL", categoriaId: "outras", nomeDoCredor: `ZZ PAG TG ${nome}`, valor, vencimento: new Date(`${vencimento}T00:00:00Z`), vencimentoOriginal: new Date(`${vencimento}T00:00:00Z`), ...extra },
      });
    const apagarContas = () => prisma.contaAPagar.deleteMany({ where: { nomeDoCredor: { startsWith: "ZZ PAG TG " } } });
    const aviso = (dia, hora = 8) => avisoDasContasAPagar({ agora: sp(dia, hora) });
    const linhas = async (dia) => {
      const { mensagemDoAviso } = await import("../src/lib/telegram/texto.js");
      const devido = await aviso(dia);
      return devido ? mensagemDoAviso("contasAPagar", devido).texto.split("\n") : null;
    };

    conferir("pagar: sem nada devido e nulo", await aviso("2020-03-10", 9), null);
    await conta("B", "2020-03-14", 100);
    conferir("pagar: conta em 4 dias nao entra", await aviso("2020-03-10"), null);
    conferir("pagar: so com conta em 3 dias sai", await linhas("2020-03-11"), ["Contas a pagar: 1 nos próximos 3 dias (R$100,00)", "• ZZ PAG TG B · R$100,00 · em 3 dias"]);
    await apagarContas();

    await conta("Fortek", "2020-03-10", 1000);
    // Parcial: o que se avisa e o que falta.
    await conta("Aluguel", "2020-03-10", 500, { status: "PARCIAL", valorPago: 120 });
    await conta("Luz", "2020-03-09", 240);
    await conta("Tres dias", "2020-03-13", 50);
    await conta("Um dia", "2020-03-11", 2000);
    await conta("Dois dias", "2020-03-12", 100);
    await conta("Quatro dias", "2020-03-14", 999);
    await conta("Quitada", "2020-03-01", 999, { status: "QUITADA", valorPago: 999 });
    await conta("Cancelada", "2020-03-10", 999, { status: "CANCELADA" });
    await conta("Na fatura", "2020-03-10", 999, { status: "NA_FATURA" });
    const texto = [
      "Contas a pagar: 2 vencem hoje (R$1.380,00) · 1 atrasada (R$240,00) · 3 nos próximos 3 dias (R$2.150,00)",
      "• ZZ PAG TG Luz · R$240,00 · há 1 dia",
      "• ZZ PAG TG Fortek · R$1.000,00 · hoje",
      "• ZZ PAG TG Aluguel · R$380,00 · hoje",
      "• ZZ PAG TG Um dia · R$2.000,00 · em 1 dia",
      "• ZZ PAG TG Dois dias · R$100,00 · em 2 dias",
    ];
    conferir("pagar: antes da hora nao sai", await avisoDasContasAPagar({ agora: sp("2020-03-10", 7, 59) }), null);
    const devido = await aviso("2020-03-10");
    conferir("pagar: chave, link e totais de todas", [devido?.chave, devido?.url, devido?.hoje, devido?.atrasadas, devido?.proximas, devido?.contas.length], ["contas-pagar:2020-03-10", "/financeiro/pagar", { n: 2, valor: 1380 }, { n: 1, valor: 240 }, { n: 3, valor: 2150 }, 6]);
    conferir("pagar: texto, 5 linhas na ordem", await linhas("2020-03-10"), texto);
    // R34: a paga com aviso nao soma em lugar nenhum; entra so na contagem do fim. A cancelada nao conta.
    const comAviso = { aviso: { tipo: "pedidoMudou", texto: "x" } };
    await conta("Atencao 1", "2020-01-01", 1, { status: "QUITADA", valorPago: 1, ...comAviso });
    await conta("Atencao fora", "2020-01-01", 1, { status: "CANCELADA", ...comAviso });
    conferir("pagar: uma pede atencao", await linhas("2020-03-10"), [`${texto[0]} · 1 pede atenção`, ...texto.slice(1)]);
    await conta("Atencao 2", "2020-01-01", 1, { status: "QUITADA", valorPago: 1, ...comAviso });
    conferir("pagar: duas pedem atencao", (await linhas("2020-03-10"))?.[0], `${texto[0]} · 2 pedem atenção`);
    conferir("pagar: so contas que pedem atencao nao fazem o aviso sair", await aviso("2020-02-10"), null);
    await prisma.contaAPagar.deleteMany({ where: { nomeDoCredor: { startsWith: "ZZ PAG TG Atencao" } } });

    // Quem recebe: pelas regras de acesso de verdade (funcao e excecao).
    const semPagar = await prisma.funcaoRise.create({
      data: { nome: "ZZ TG Sem pagar", permissoes: { create: [{ recurso: "dado.financeiro", nivel: "ver" }, { recurso: "tela.financeiro", nivel: "ver" }, { recurso: "tela.financeiro.receber", nivel: "ver" }] } },
    });
    const pessoa = await prisma.usuarioRise.create({ data: { login: "zz-tg-pagar", nome: "ZZ TG Pagar", funcoes: { create: [{ funcaoId: semPagar.id }] } } });
    const acessos = async (login) => a.acessosDoAviso(await permissoesDoLogin(login));
    conferir("pagar: dado financeiro sem a tela nao basta", await acessos("zz-tg-pagar"), { financeiro: true, pagar: false, compras: false });
    await prisma.excecaoDoUsuario.create({ data: { usuarioId: pessoa.id, recurso: "tela.financeiro.pagar", nivel: "ver" } });
    conferir("pagar: a excecao libera a tela", await acessos("zz-tg-pagar"), { financeiro: true, pagar: true, compras: false });
    conferir("pagar: o administrador ve as duas", (await a.destinatarios()).filter((d) => d.login === "zz-tg-dono").map((d) => [d.financeiro, d.pagar]), [[true, true]]);

    await gravarConfiguracao({ telegram: { ligado: true, avisos: Object.fromEntries(TIPOS_DE_AVISO.map((tipo) => [tipo, tipo === "contasAPagar" || tipo === "contasAReceber"])) } }, { usuario: "zz-tg-admin" });
    await prisma.avisoTelegram.updateMany({ where: { chatId: { startsWith: "zz-tg-" }, enviadoEm: null }, data: { enviadoEm: new Date() } });
    await prisma.contaFinanceira.create({
      data: { tipo: "RECEBER", origem: "MANUAL", grupo: "OUTRO", nomeDaPessoa: "ZZ TG Cliente", valor: 10, vencimento: new Date("2020-03-10T00:00:00Z"), vencimentoOriginal: new Date("2020-03-10T00:00:00Z") },
    });
    // O bloco do receber ja gravou o aviso deste dia: sem apagar, a chave diaria o seguraria.
    await prisma.avisoTelegram.deleteMany({ where: { chave: { startsWith: "contas-receber:2020-03-10:" } } });
    const comQuemNaoVe = {
      filtrarDestinatarios: (lista) => [
        ...lista.filter((d) => d.login === "zz-tg-dono"),
        { login: "zz-tg-sem-tela", chatId: "zz-tg-chat-sem-tela", financeiro: true, pagar: false },
        { login: "zz-tg-sem-dado", chatId: "zz-tg-chat-sem-dado", financeiro: false, pagar: true },
      ],
    };
    const falso = criarTelegramFalso();
    const cliente = criarClienteTelegram({ token: TOKEN, requisitar: falso.requisitar, urlPublica: "https://rise.4hobby.com.br" });
    const volta = (agora) => a.rodarAvisosDoTelegram({ agora, cliente, ...comQuemNaoVe, pausaMs: 0 });
    const dePagar = () => falso.mensagens.filter((m) => m.text.startsWith("Contas a pagar"));
    const deReceber = () => falso.mensagens.filter((m) => m.text.startsWith("Contas a receber"));
    await volta(sp("2020-03-10", 7, 59));
    conferir("pagar: as 07:59 nao sai", falso.mensagens.length, 0);
    await volta(sp("2020-03-10", 8));
    await volta(sp("2020-03-10", 8, 1));
    await volta(sp("2020-03-10", 23, 30));
    conferir("pagar: sai uma vez no dia, so a quem ve a tela e o dado", dePagar().map((m) => [m.chat_id, m.text]), [["zz-tg-chat-dono", texto.join("\n")]]);
    conferir("pagar: o botao abre a lista", dePagar()[0]?.reply_markup?.inline_keyboard[0][0], { text: "Abrir no Rise", url: "https://rise.4hobby.com.br/financeiro/pagar" });
    // O corte do receber nao mudou: basta o dado Financeiro.
    conferir("pagar: o aviso do receber continua saindo igual", deReceber().map((m) => [m.chat_id, m.text]).sort(), [["zz-tg-chat-dono", "Contas a receber: 1 vence hoje (R$10,00)\n• ZZ TG Cliente · R$10,00 · hoje"], ["zz-tg-chat-sem-tela", "Contas a receber: 1 vence hoje (R$10,00)\n• ZZ TG Cliente · R$10,00 · hoje"]]);
    await prisma.contaFinanceira.deleteMany({ where: { nomeDaPessoa: { startsWith: "ZZ TG " } } });
    await apagarContas();

    // Valor a confirmar e dolar: contam na quantidade e ficam fora da soma em reais (R31).
    await conta("DAS", "2020-06-10", 80, { valorAConfirmar: true });
    await conta("Frete", "2020-06-11", 70);
    await conta("Agua", "2020-06-12", 30, { valorAConfirmar: true });
    await conta("Dolar", "2020-06-09", 12.5, { moeda: "USD" });
    conferir("pagar: a confirmar e dolar fora da soma", await linhas("2020-06-10"), [
      "Contas a pagar: 1 vence hoje (valor a confirmar) · 1 atrasada (valor a confirmar) · 2 nos próximos 3 dias (R$70,00)",
      "• ZZ PAG TG Dolar · US$12,50 · há 1 dia",
      "• ZZ PAG TG DAS · valor a confirmar · hoje",
      "• ZZ PAG TG Frete · R$70,00 · em 1 dia",
      "• ZZ PAG TG Agua · valor a confirmar · em 2 dias",
    ]);
    await apagarContas();

    // Virada do dia em Sao Paulo: 23:59 ainda e dia 10 (02:59Z do dia 11); 00:00 ja e dia 11.
    await prisma.configFinanceira.update({ where: { id: "financeiro" }, data: { telegramHora: 0 } });
    await conta("Virada", "2020-06-10", 1);
    const antes = await avisoDasContasAPagar({ agora: sp("2020-06-10", 23, 59) });
    const depois = await avisoDasContasAPagar({ agora: sp("2020-06-11", 0) });
    conferir("pagar: o dia e o de Sao Paulo", [antes?.chave, antes?.hoje.n, depois?.chave, depois?.atrasadas.n], ["contas-pagar:2020-06-10", 1, "contas-pagar:2020-06-11", 1]);
    await apagarContas();

    // Configuracao gravada antes deste tipo existir: nasce marcado.
    const linha = await prisma.configuracaoIA.findUnique({ where: { id: "unica" } });
    const semOTipo = structuredClone(linha.dados);
    delete semOTipo.telegram.avisos.contasAPagar;
    await prisma.configuracaoIA.update({ where: { id: "unica" }, data: { dados: semOTipo } });
    conferir("pagar: nasce marcado para quem ja tinha configuracao salva", (await lerConfiguracao()).telegram.avisos.contasAPagar, true);
  }

  // MARCADOR: blocos novos entram acima desta linha.
} finally {
  await limpar();
  await devolverODoDono();
  await prisma.$disconnect();
}

console.log(`\n${total} asserções, ${falhas} falha(s)`);
process.exit(falhas ? 1 : 0);
