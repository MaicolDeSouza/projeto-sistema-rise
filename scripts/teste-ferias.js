import "dotenv/config";

/**
 * Testes das Ferias da loja (spec 2026-12-06-ferias-da-loja-design.md). SEM rede.
 *
 *   npm run teste:ferias
 *
 * So escreve linhas ZZ-FER-* (FeriasDoAnuncioML, FeriasDoProdutoLI) e a `ConfigCanal.ferias` das linhas MERCADO_LIVRE e
 * LOJA_INTEGRADA (as ferias de cada canal sao independentes desde 15/12/2026), que devolve no fim.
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

const F = { ultimoDiaDePostagem: "2026-12-22", volta: "2027-01-05", estado: "agendada", modo: "prazo" };
const sp = (dia, hora = "12:00") => new Date(`${dia}T${hora}:00-03:00`).getTime();

// ---- Tarefa 1: regras puras ----
{
  const R = await import("../src/lib/ferias/regras.js");
  conferir("dia em SP perto da meia-noite UTC", R.diaEmSP(new Date("2026-12-22T02:30:00Z")), "2026-12-21");
  conferir("dias entre 22/12 e 05/01", R.diasEntre("2026-12-22", "2027-01-05"), 14);
  conferir("sem ferias: nenhuma", R.estadoDasFerias(null, sp("2026-12-21")), "nenhuma");
  conferir("21/12: agendada", R.estadoDasFerias(F, sp("2026-12-21", "23:59")), "agendada");
  conferir("22/12 00:00: ligada", R.estadoDasFerias(F, sp("2026-12-22", "00:00")), "ligada");
  conferir("22/12: 14 dias", R.prazoDeFerias(F, sp("2026-12-22")), 14);
  conferir("23/12: 13 dias", R.prazoDeFerias(F, sp("2026-12-23")), 13);
  conferir("04/01: 1 dia", R.prazoDeFerias(F, sp("2027-01-04")), 1);
  conferir("05/01: saindo", R.estadoDasFerias(F, sp("2027-01-05", "00:00")), "saindo");
  conferir("05/01: prazo 0", R.prazoDeFerias(F, sp("2027-01-05")), 0);
  conferir("21/12: prazo 0", R.prazoDeFerias(F, sp("2026-12-21")), 0);
  conferir("desligar pedido: saindo", R.estadoDasFerias({ ...F, desligarPedidoEm: "x" }, sp("2026-12-26")), "saindo");
  conferir("desligar pedido: prazo 0", R.prazoDeFerias({ ...F, desligarPedidoEm: "x" }, sp("2026-12-26")), 0);
  conferir("encerrada", R.estadoDasFerias({ ...F, encerradoEm: "x" }, sp("2027-01-06")), "encerrada");
  conferir("prazo proprio maior fica", R.prazoDoAnuncioNasFerias(20, 13), 20);
  conferir("prazo proprio menor perde", R.prazoDoAnuncioNasFerias(2, 13), 13);
  conferir("sem prazo proprio", R.prazoDoAnuncioNasFerias(null, 13), 13);
  conferir("teto de 60", R.prazoDoAnuncioNasFerias(90, 13), 60);
  conferir("fora das ferias fica o proprio", R.prazoDoAnuncioNasFerias(2, 0), 2);
  conferir("fora das ferias sem proprio e 0", R.prazoDoAnuncioNasFerias(null, 0), 0);
  const valida = (ultimoDiaDePostagem, volta, hoje = "2026-12-06") => R.validarFerias({ ultimoDiaDePostagem, volta, hoje });
  conferir("datas boas", valida("2026-12-22", "2027-01-05"), { ok: true });
  conferir("mais de 60 dias recusa", valida("2026-12-22", "2027-03-01").ok, false);
  conferir("volta antes do fim recusa", valida("2026-12-22", "2026-12-22").ok, false);
  conferir("volta no passado recusa", valida("2026-11-01", "2026-11-10").ok, false);
  conferir("data torta recusa", valida("22/12/2026", "2027-01-05").ok, false);
  conferir("dia que nao existe recusa", valida("2026-02-30", "2026-03-05", "2026-01-01").ok, false);
  conferir("erro em portugues", typeof valida("2026-12-22", "2027-03-01").erro, "string");
}

const { prisma } = await import("../src/lib/db.js");
// As ferias do dono nas DUAS linhas; a da LI pode nem existir no PC (o teste a cria e a apaga no fim).
const antes = {
  MERCADO_LIVRE: await prisma.configCanal.findUnique({ where: { canal: "MERCADO_LIVRE" }, select: { ferias: true } }),
  LOJA_INTEGRADA: await prisma.configCanal.findUnique({ where: { canal: "LOJA_INTEGRADA" }, select: { ferias: true } }),
};

async function limpar() {
  await prisma.feriasDoAnuncioML.deleteMany({});
  await prisma.feriasDoProdutoLI.deleteMany({});
  await prisma.pedidoDeVenda.deleteMany({ where: { idExterno: { startsWith: "ZZ-FER-" } } });
}

/** Devolve a `ConfigCanal.ferias` do dono nas duas linhas (nulo de SQL quando nao havia; o Prisma recusa `null` puro em Json). */
async function devolverFerias() {
  for (const [canal, linha] of Object.entries(antes)) {
    if (!linha) {
      await prisma.configCanal.deleteMany({ where: { canal } });
      continue;
    }
    const texto = linha.ferias ? JSON.stringify(linha.ferias) : null;
    await prisma.$executeRaw`UPDATE "ConfigCanal" SET "ferias" = ${texto}::jsonb WHERE "canal" = ${canal}::"Canal"`;
  }
}

const cancelarAs = async (B) => {
  await B.cancelarFerias("ml");
  await B.cancelarFerias("li");
};

try {
  // As duas tabelas so tem linha durante umas ferias; o teste recusa rodar por cima das do dono.
  const aplicadas =
    (await prisma.feriasDoAnuncioML.count({ where: { NOT: { itemId: { startsWith: "ZZ-FER-" } } } })) +
    (await prisma.feriasDoProdutoLI.count({ where: { NOT: { idExterno: { startsWith: "ZZ-FER-" } } } }));
  if (aplicadas) throw new Error("Ha ferias de verdade aplicadas neste banco: o teste nao roda por cima delas.");

  // ---- Tarefa 1: banco (cada canal com as proprias ferias) ----
  {
    const B = await import("../src/lib/ferias/banco.js");
    await cancelarAs(B);
    await prisma.feriasDoAnuncioML.create({ data: { itemId: "ZZ-FER-VELHO", titulo: "velho" } });
    await prisma.feriasDoProdutoLI.create({ data: { idExterno: "ZZ-FER-VELHO", nome: "velho", sobConsultaOriginal: false } });
    const agora = sp("2026-12-06");
    const pedido = { ultimoDiaDePostagem: "2026-12-22", volta: "2027-01-05", modo: "prazo" };
    conferir("agendar com datas ruins recusa", (await B.agendarFerias("ml", { ...pedido, volta: "2026-12-20" }, { agora })).ok, false);
    conferir("agendar o ML com modo torto recusa", (await B.agendarFerias("ml", { ...pedido, modo: "outro" }, { agora })).ok, false);
    conferir("ML com mais de 60 dias recusa", (await B.agendarFerias("ml", { ...pedido, volta: "2027-03-01" }, { agora })).ok, false);
    conferir("recusado nao apagou as tabelas", [await prisma.feriasDoAnuncioML.count(), await prisma.feriasDoProdutoLI.count()], [1, 1]);
    conferir("agendar o ML", await B.agendarFerias("ml", pedido, { agora }), { ok: true });
    const lida = await B.lerFerias("ml");
    conferir(
      "gravou agendada no ML",
      [lida.estado, lida.ultimoDiaDePostagem, lida.volta, lida.modo, lida.agendadoEm],
      ["agendada", "2026-12-22", "2027-01-05", "prazo", new Date(agora).toISOString()],
    );
    conferir("agendar o ML esvazia so a tabela do ML", [await prisma.feriasDoAnuncioML.count(), await prisma.feriasDoProdutoLI.count()], [0, 1]);
    conferir("a LI continua sem ferias", await B.lerFerias("li"), null);
    conferir("a LI agenda outras datas, sem o teto de 60 dias", await B.agendarFerias("li", { ultimoDiaDePostagem: "2026-12-20", volta: "2027-03-01" }, { agora }), { ok: true });
    const daLI = await B.lerFerias("li");
    conferir("gravou agendada na LI, sem modo", [daLI.estado, daLI.ultimoDiaDePostagem, daLI.volta, "modo" in daLI], ["agendada", "2026-12-20", "2027-03-01", false]);
    conferir("agendar a LI esvazia a tabela dela", await prisma.feriasDoProdutoLI.count(), 0);
    conferir("o ML ficou como estava", (await B.lerFerias("ml")).volta, "2027-01-05");
    await B.pedirDesligamento("ml", { agora: sp("2026-12-26") });
    conferir(
      "pedir desligamento do ML grava a hora so nele",
      [(await B.lerFerias("ml")).desligarPedidoEm, (await B.lerFerias("li")).desligarPedidoEm ?? null],
      [new Date(sp("2026-12-26")).toISOString(), null],
    );
    await B.gravarFerias("ml", { resumoDaRodada: { dia: "2026-12-26", dias: 10 } });
    const depois = await B.lerFerias("ml");
    conferir("gravarFerias junta sem perder o resto", [depois.resumoDaRodada.dias, depois.volta, Boolean(depois.desligarPedidoEm)], [10, "2027-01-05", true]);
    await B.cancelarFerias("ml");
    conferir("cancelar o ML apaga so ele", [await B.lerFerias("ml"), Boolean(await B.lerFerias("li"))], [null, true]);
    await B.cancelarFerias("li");
    conferir("desligar sem ferias nao cria nada", [(await B.pedirDesligamento("li", { agora })).ok, await B.lerFerias("li")], [false, null]);

    // O formato de 06 a 15/12/2026 (uma configuracao so, na linha do ML): o `ml` vira `modo` e o `li` e ignorado.
    const antigo = JSON.stringify({ ultimoDiaDePostagem: "2026-12-22", volta: "2027-01-05", estado: "agendada", ml: "modoFerias", li: true });
    await prisma.$executeRaw`UPDATE "ConfigCanal" SET "ferias" = ${antigo}::jsonb WHERE "canal" = 'MERCADO_LIVRE'`;
    const legado = await B.lerFerias("ml");
    conferir("formato antigo: ml vira modo e li sai", [legado.modo, "li" in legado, "ml" in legado], ["modoFerias", false, false]);
    // O `li: true` antigo passa as datas para a LI (15/12/2026: 731 produtos travados e a LI "Sem ferias").
    const herdada = await B.lerFerias("li");
    conferir("formato antigo: a LI herda as datas", [herdada?.ultimoDiaDePostagem, herdada?.volta, "ml" in (herdada ?? {})], ["2026-12-22", "2027-01-05", false]);
    await B.cancelarFerias("ml");
    conferir("gravar o ML separa a LI de vez", [(await B.lerFerias("li"))?.volta, await B.lerFerias("ml")], ["2027-01-05", null]);
    await B.cancelarFerias("li");
    conferir("cancelar a LI herdada nao a faz voltar", await B.lerFerias("li"), null);
    await prisma.$executeRaw`UPDATE "ConfigCanal" SET "ferias" = ${antigo}::jsonb WHERE "canal" = 'MERCADO_LIVRE'`;
    await B.cancelarFerias("li");
    conferir("cancelar a LI antes do ML tambem tira o li antigo", [await B.lerFerias("li"), (await B.lerFerias("ml"))?.modo], [null, "modoFerias"]);
    await B.cancelarFerias("ml");

    await prisma.feriasDoProdutoLI.create({ data: { idExterno: "ZZ-FER-PRESO", nome: "preso", sobConsultaOriginal: false, bloqueado: true } });
    conferir("com produto ainda bloqueado a LI nao reagenda", (await B.agendarFerias("li", { ultimoDiaDePostagem: "2026-12-22", volta: "2027-01-05" }, { agora })).ok, false);
    conferir("mas o ML agenda", (await B.agendarFerias("ml", pedido, { agora })).ok, true);
    await cancelarAs(B);
    await limpar();
  }

  // ---- Tarefa 2: a rodada do prazo no Mercado Livre ----
  {
    const { criarMLFalso } = await import("./lib/mlFalso.js");
    const M = await import("../src/lib/ferias/ml.js");
    const termo = (dias) => [{ id: "WARRANTY_TYPE", value_name: "Garantia do vendedor" }, ...(dias ? [{ id: "MANUFACTURING_TIME", value_name: `${dias} dias` }] : [])];
    const anuncio = (letra, dias, extra = {}) => ({ id: `ZZ-FER-${letra}`, title: `Anuncio ${letra}`, status: "active", seller_custom_field: `SKU-${letra}`, sale_terms: termo(dias), shipping: { logistic_type: "xd_drop_off" }, ...extra });
    const conta = () => ({
      "SKU-A": [anuncio("A", null)],
      "SKU-B": [anuncio("B", 20)],
      "SKU-C": [anuncio("C", 2)],
      "SKU-D": [anuncio("D", null, { shipping: { logistic_type: "fulfillment" } })],
      "SKU-P": [anuncio("P", null, { status: "paused" })],
    });
    const novoML = (opcoes = {}) => criarMLFalso({ meusItens: conta(), ...opcoes });
    const noML = (ml, letra) => M.prazoNoItem(ml.estado.meusItens[`SKU-${letra}`][0]);
    const puts = (ml) => ml.escritas.filter((escrita) => escrita.metodo === "PUT").length;
    const linhas = async () => Object.fromEntries((await prisma.feriasDoAnuncioML.findMany()).map((linha) => [linha.itemId.slice(-1), linha]));
    const agora = sp("2026-12-23");

    conferir("prazoNoItem le os dias", M.prazoNoItem({ sale_terms: termo(13) }), 13);
    conferir("prazoNoItem sem termo e nulo", M.prazoNoItem({ sale_terms: termo(null) }), null);

    let ml = novoML();
    const r1 = await M.aplicarPrazoNoML({ ml, dias: 13, agora, pausaMs: 0 });
    conferir("rodada de 13: resultado", [r1.conferidos, r1.trocados, r1.falhas, r1.parou ?? null], [3, 2, 0, null]);
    conferir("rodada de 13: A 13, B 20, C 13, Full e pausado intocados", ["A", "B", "C", "D", "P"].map((letra) => noML(ml, letra)), [13, 20, 13, null, null]);
    conferir("rodada de 13: dois PUT, so com o termo do prazo", [puts(ml), ml.escritas[0].corpo], [2, { sale_terms: [{ id: "MANUFACTURING_TIME", value_name: "13 dias" }] }]);
    conferir("a garantia continua no anuncio", ml.estado.meusItens["SKU-A"][0].sale_terms.some((item) => item.id === "WARRANTY_TYPE"), true);
    let l = await linhas();
    conferir("prazo de antes guardado", [l.A.prazoOriginal, l.B.prazoOriginal, l.C.prazoOriginal], [null, 20, 2]);
    conferir("prazo aplicado gravado", [l.A.prazoAplicado, l.B.prazoAplicado, l.C.prazoAplicado, l.D.prazoAplicado], [13, 20, 13, null]);
    conferir("pausado nao vira linha; Full vira sem erro", [Boolean(l.P), l.D.erro, l.A.sku, l.A.titulo], [false, null, "SKU-A", "Anuncio A"]);

    await M.aplicarPrazoNoML({ ml, dias: 13, agora, pausaMs: 0 });
    conferir("2a rodada no mesmo dia: nenhum PUT", puts(ml), 2);

    const r3 = await M.aplicarPrazoNoML({ ml, dias: 12, agora: sp("2026-12-24"), pausaMs: 0 });
    l = await linhas();
    conferir("rodada de 12: A e C 12, B 20", [noML(ml, "A"), noML(ml, "B"), noML(ml, "C"), r3.trocados], [12, 20, 12, 2]);
    conferir("rodada de 12: o prazo de antes nao muda", [l.A.prazoOriginal, l.B.prazoOriginal, l.C.prazoOriginal], [null, 20, 2]);

    const r4 = await M.retirarPrazoDoML({ ml, agora: sp("2027-01-05"), pausaMs: 0 });
    l = await linhas();
    conferir("retirar: A sem prazo, B 20, C 2", [noML(ml, "A"), noML(ml, "B"), noML(ml, "C")], [null, 20, 2]);
    conferir("retirar: resultado e linhas limpas", [r4.devolvidos, r4.falhas, r4.pendentes, l.A.prazoAplicado, l.B.prazoAplicado, l.C.prazoAplicado], [3, 0, 0, null, null, null]);
    conferir("retirar: o termo sai com valor nulo", ml.escritas.find((escrita) => escrita.caminho === "/items/ZZ-FER-A" && escrita.corpo.sale_terms[0].value_name === null)?.corpo, { sale_terms: [{ id: "MANUFACTURING_TIME", value_id: null, value_name: null }] });

    // PUT que falha: a linha guarda o erro e a rodada seguinte acerta.
    await limpar();
    ml = novoML({ falhas: [{ metodo: "PUT", caminho: "/items/ZZ-FER-A", status: 500 }] });
    const r5 = await M.aplicarPrazoNoML({ ml, dias: 13, agora, pausaMs: 0 });
    l = await linhas();
    conferir("PUT 500 em A: uma falha, com o erro na linha", [r5.falhas, r5.trocados, Boolean(l.A.erro), l.A.tentativas, l.A.prazoAplicado, noML(ml, "C")], [1, 1, true, 1, null, 13]);
    const r6 = await M.aplicarPrazoNoML({ ml, dias: 13, agora, pausaMs: 0 });
    l = await linhas();
    conferir("a rodada seguinte acerta A e limpa o erro", [r6.falhas, r6.trocados, l.A.erro, l.A.prazoAplicado, noML(ml, "A")], [0, 1, null, 13, 13]);

    // 429 no meio: para, e a seguinte continua sem repetir o que ja trocou.
    await limpar();
    ml = novoML({ falhas: [{ metodo: "PUT", caminho: "/items/ZZ-FER-C", status: 429 }] });
    const r7 = await M.aplicarPrazoNoML({ ml, dias: 13, agora, pausaMs: 0 });
    conferir("429 em C: a rodada para", [r7.parou, noML(ml, "A"), noML(ml, "C")], ["429", 13, 2]);
    const putsAntes = puts(ml);
    const r8 = await M.aplicarPrazoNoML({ ml, dias: 13, agora, pausaMs: 0 });
    conferir("a seguinte termina com um PUT so (o de C)", [r8.parou ?? null, puts(ml) - putsAntes, noML(ml, "C")], [null, 1, 13]);

    // Leitura que cai: conta como falha e nao derruba a rodada.
    await limpar();
    ml = novoML({ falhas: [{ metodo: "GET", caminho: "/items/ZZ-FER-A", status: 500 }] });
    const r9 = await M.aplicarPrazoNoML({ ml, dias: 13, agora, pausaMs: 0 });
    conferir("releitura 500 em A: falha contada com o erro na linha, C trocado", [r9.falhas, Boolean((await linhas()).A.erro), noML(ml, "C")], [1, true, 13]);

    // Trava fechada: nada sai.
    await limpar();
    ml = novoML();
    ml.exigirEscrita = () => {
      throw new Error("Escrita bloqueada: ML_PUBLICACAO está false.");
    };
    const r10 = await M.aplicarPrazoNoML({ ml, dias: 13, agora, pausaMs: 0 });
    conferir("trava fechada: para sem escrever", [r10.parou, puts(ml), noML(ml, "A")], ["trava", 0, null]);

    // Anuncio encerrado durante as ferias: nada a devolver, a linha e liberada.
    await limpar();
    ml = novoML();
    await M.aplicarPrazoNoML({ ml, dias: 13, agora, pausaMs: 0 });
    ml.estado.meusItens["SKU-A"][0].status = "closed";
    const r11 = await M.retirarPrazoDoML({ ml, agora: sp("2027-01-05"), pausaMs: 0 });
    conferir("encerrado nao prende a saida", [r11.pendentes, r11.falhas], [0, 0]);

    // `apenas`: a medicao num anuncio so.
    await limpar();
    ml = novoML();
    await M.aplicarPrazoNoML({ ml, dias: 3, agora, pausaMs: 0, apenas: ["ZZ-FER-C"] });
    conferir("apenas um anuncio", [noML(ml, "A"), noML(ml, "C"), await prisma.feriasDoAnuncioML.count()], [null, 3, 1]);
    await limpar();
  }

  // ---- Tarefa 3: os envios do Rise respeitam as ferias ----
  {
    const B = await import("../src/lib/ferias/banco.js");
    const M = await import("../src/lib/ferias/ml.js");
    const { criarMLFalso } = await import("./lib/mlFalso.js");
    conferir("sem ferias: 0 dias no envio", await B.diasDeFeriasNoML(sp("2026-12-23")), 0);
    await B.agendarFerias("ml", { ultimoDiaDePostagem: "2026-12-22", volta: "2027-01-05", modo: "prazo" }, { agora: sp("2026-12-06") });
    conferir("agendada: 0 dias no envio", await B.diasDeFeriasNoML(sp("2026-12-21")), 0);
    conferir("ligada: os dias de hoje no envio", await B.diasDeFeriasNoML(sp("2026-12-23")), 13);
    await B.gravarFerias("ml", { modo: "modoFerias" });
    conferir("modo ferias do ML: o Rise nao poe prazo", await B.diasDeFeriasNoML(sp("2026-12-23")), 0);
    await B.gravarFerias("ml", { modo: "prazo" });

    // Anuncio publicado ou reenviado nas ferias: a linha guarda o prazo do RASCUNHO como o de antes, nao o de ferias
    // que acabou de ir (senao a volta deixaria o anuncio com 13 dias para sempre).
    const ml = criarMLFalso({ meusItens: { "SKU-N": [{ id: "ZZ-FER-N", title: "Novo", status: "active", sale_terms: [{ id: "MANUFACTURING_TIME", value_name: "13 dias" }], shipping: {} }] } });
    await M.anotarEnvioNasFerias({ itemId: "ZZ-FER-N", titulo: "Novo", sku: "SKU-N", prazoDoRascunho: 0, feriasDias: 13 });
    let linha = await prisma.feriasDoAnuncioML.findUnique({ where: { itemId: "ZZ-FER-N" } });
    conferir("envio nas ferias: linha com o prazo de antes vazio", [linha.prazoOriginal, linha.prazoAplicado], [null, 13]);
    await M.aplicarPrazoNoML({ ml, dias: 13, agora: sp("2026-12-23"), pausaMs: 0 });
    await M.retirarPrazoDoML({ ml, agora: sp("2027-01-05"), pausaMs: 0 });
    conferir("na volta o anuncio publicado nas ferias fica sem prazo", M.prazoNoItem(ml.estado.meusItens["SKU-N"][0]), null);
    await M.anotarEnvioNasFerias({ itemId: "ZZ-FER-N", titulo: "Novo", sku: "SKU-N", prazoDoRascunho: 5, feriasDias: 13 });
    linha = await prisma.feriasDoAnuncioML.findUnique({ where: { itemId: "ZZ-FER-N" } });
    conferir("reenvio com prazo proprio troca o de antes", [linha.prazoOriginal, linha.prazoAplicado], [5, 13]);
    await M.anotarEnvioNasFerias({ itemId: "ZZ-FER-X", titulo: "Fora", sku: null, prazoDoRascunho: 0, feriasDias: 0 });
    conferir("fora das ferias nao anota nada", await prisma.feriasDoAnuncioML.count({ where: { itemId: "ZZ-FER-X" } }), 0);
    await cancelarAs(B);
    await limpar();
  }

  // ---- Tarefa 4: bloquear e liberar as compras na Loja Integrada ----
  {
    const { criarLojaIntegradaFalsa } = await import("./lib/lojaIntegradaFalsa.js");
    const L = await import("../src/lib/ferias/li.js");
    const produto = (id, extra = {}) => ({ id, sku: `ZZ-FER-${id}`, nome: `Produto ${id}`, ativo: true, preco_cheio: "39.00", preco_custo: "10.00", preco_promocional: null, preco_sob_consulta: false, ...extra });
    const novaLI = () => criarLojaIntegradaFalsa({ produtos: [produto(61), produto(62, { preco_sob_consulta: true }), produto(63, { preco_promocional: "35.00" }), produto(64, { ativo: false })] });
    const naLI = (li, id) => li.produtos().find((item) => item.id === id);
    const puts = (li) => li.chamadas.filter((chamada) => chamada.metodo === "PUT").length;
    const linhas = async () => Object.fromEntries((await prisma.feriasDoProdutoLI.findMany()).map((linha) => [linha.idExterno, linha]));
    const agora = sp("2026-12-22");

    let li = novaLI();
    const r1 = await L.bloquearNaLI({ li, agora, pausaMs: 0 });
    conferir("bloquear: resultado", [r1.conferidos, r1.bloqueados, r1.falhas, r1.parou ?? null], [3, 2, 0, null]);
    conferir("bloquear: 61 e 63 sob consulta, 62 ja era, inativo intocado", [61, 62, 63, 64].map((id) => naLI(li, id).preco_sob_consulta), [true, true, true, false]);
    conferir("bloquear: preco, custo e promocional como estavam", [naLI(li, 63).preco_cheio, naLI(li, 63).preco_custo, naLI(li, 63).preco_promocional], ["39.00", "10.00", "35.00"]);
    conferir("bloquear: dois PUT (o que ja era sob consulta nao leva)", puts(li), 2);
    let l = await linhas();
    conferir("como estava antes fica guardado", [l[61].sobConsultaOriginal, l[62].sobConsultaOriginal, l[63].sobConsultaOriginal, Boolean(l[64])], [false, true, false, false]);
    conferir("bloqueado so o que o Rise bloqueou", [l[61].bloqueado, l[62].bloqueado, l[63].bloqueado, l[61].sku, l[61].nome], [true, false, true, "ZZ-FER-61", "Produto 61"]);

    await L.bloquearNaLI({ li, agora, pausaMs: 0 });
    conferir("2a conferencia: nenhum PUT", puts(li), 2);

    // O Bling regrava o preco e apaga o "sob consulta": a conferencia de hora em hora refaz.
    li.mudarProduto(61, { preco_sob_consulta: false });
    const r3 = await L.bloquearNaLI({ li, agora, pausaMs: 0 });
    conferir("desfeito por fora: a conferencia refaz so ele", [r3.bloqueados, puts(li), naLI(li, 61).preco_sob_consulta], [1, 3, true]);

    const r4 = await L.liberarNaLI({ li, agora: sp("2027-01-05"), pausaMs: 0 });
    l = await linhas();
    conferir("liberar: 61 e 63 voltam a vender, 62 continua sob consulta", [61, 62, 63].map((id) => naLI(li, id).preco_sob_consulta), [false, true, false]);
    conferir("liberar: resultado e linhas", [r4.liberados, r4.falhas, r4.pendentes, l[61].bloqueado, l[63].bloqueado], [2, 0, 0, false, false]);
    conferir("liberar: o preco continua o mesmo", [naLI(li, 63).preco_cheio, naLI(li, 63).preco_promocional], ["39.00", "35.00"]);

    // PUT que falha: erro na linha, e a conferencia seguinte acerta.
    await limpar();
    li = novaLI();
    li.falhas = { "PUT /produto_preco/63": 500 };
    const r5 = await L.bloquearNaLI({ li, agora, pausaMs: 0 });
    l = await linhas();
    conferir("PUT 500 no 63: uma falha, com o erro na linha", [r5.falhas, r5.bloqueados, Boolean(l[63].erro), l[63].tentativas, l[63].bloqueado], [1, 1, true, 1, false]);
    li.falhas = {};
    const r6 = await L.bloquearNaLI({ li, agora, pausaMs: 0 });
    l = await linhas();
    conferir("a conferencia seguinte acerta o 63", [r6.falhas, r6.bloqueados, l[63].erro, l[63].bloqueado], [0, 1, null, true]);

    // Liberar que falha deixa pendente, para a volta seguinte tentar de novo.
    li.falhas = { "PUT /produto_preco/61": 500 };
    const r7 = await L.liberarNaLI({ li, agora: sp("2027-01-05"), pausaMs: 0 });
    conferir("liberar com falha: um pendente", [r7.liberados, r7.falhas, r7.pendentes], [1, 1, 1]);
    li.falhas = {};
    conferir("liberar de novo: nada pendente", (await L.liberarNaLI({ li, agora: sp("2027-01-05"), pausaMs: 0 })).pendentes, 0);

    // Trava fechada: nada sai.
    await limpar();
    li = novaLI();
    li.exigirEscrita = () => {
      throw new Error("Escrita bloqueada: LI_ESCRITA está false.");
    };
    const r8 = await L.bloquearNaLI({ li, agora, pausaMs: 0 });
    conferir("trava fechada: para sem escrever", [r8.parou, puts(li), naLI(li, 61).preco_sob_consulta], ["trava", 0, false]);

    // `apenas`: a medicao num produto so.
    await limpar();
    li = novaLI();
    await L.bloquearNaLI({ li, agora, pausaMs: 0, apenas: ["63"] });
    conferir("apenas um produto", [naLI(li, 61).preco_sob_consulta, naLI(li, 63).preco_sob_consulta], [false, true]);
    await limpar();
  }

  // ---- Tarefa 5: a rotina do worker (cada canal no proprio ritmo) ----
  {
    const { criarMLFalso } = await import("./lib/mlFalso.js");
    const { criarLojaIntegradaFalsa } = await import("./lib/lojaIntegradaFalsa.js");
    const B = await import("../src/lib/ferias/banco.js");
    const M = await import("../src/lib/ferias/ml.js");
    const { rodarFerias, FERIAS_MS } = await import("../src/lib/ferias/rotina.js");
    const anuncio = (n) => ({ id: `ZZ-FER-${String(n).padStart(2, "0")}`, title: `Anuncio ${n}`, status: "active", seller_custom_field: `SKU-${n}`, sale_terms: [{ id: "WARRANTY_TYPE", value_name: "Garantia do vendedor" }], shipping: {} });
    const novoML = (quantos = 2) => criarMLFalso({ meusItens: Object.fromEntries(Array.from({ length: quantos }, (_, i) => [`SKU-${i + 1}`, [anuncio(i + 1)]])) });
    const novaLI = () => criarLojaIntegradaFalsa({ produtos: [71, 72].map((id) => ({ id, sku: `ZZ-FER-${id}`, nome: `Produto ${id}`, ativo: true, preco_cheio: "10.00", preco_custo: null, preco_promocional: null, preco_sob_consulta: false })) });
    const prazos = (ml) => Object.values(ml.estado.meusItens).map(([item]) => M.prazoNoItem(item));
    const bloqueios = (li) => li.produtos().map((produto) => produto.preco_sob_consulta);
    const escritas = (ml, li) => ml.escritas.length + li.chamadas.filter((chamada) => chamada.metodo === "PUT").length;
    const DATAS = { ultimoDiaDePostagem: "2026-12-22", volta: "2027-01-05" };
    const agendarML = (extra = {}) => B.agendarFerias("ml", { ...DATAS, modo: "prazo", ...extra }, { agora: sp("2026-12-06") });
    const agendarLI = (extra = {}) => B.agendarFerias("li", { ...DATAS, ...extra }, { agora: sp("2026-12-06") });
    const agendarOsDois = async () => {
      await agendarML();
      await agendarLI();
    };
    const volta = (ml, li, quando) => rodarFerias({ ml, li, agora: quando, pausaMs: 0 });
    const recomecar = async () => {
      await cancelarAs(B);
      await limpar();
    };

    conferir("a rotina roda a cada 5 minutos", FERIAS_MS, 5 * 60 * 1000);
    await recomecar();
    let ml = novoML();
    let li = novaLI();
    conferir("sem ferias: nada", [(await volta(ml, li, sp("2026-12-23"))).estado, escritas(ml, li)], ["ML nenhuma, LI nenhuma", 0]);

    await agendarOsDois();
    conferir("21/12: agendadas, nenhuma escrita", [(await volta(ml, li, sp("2026-12-21", "23:55"))).estado, escritas(ml, li)], ["ML agendada, LI agendada", 0]);

    const r1 = await volta(ml, li, sp("2026-12-22", "00:05"));
    conferir("22/12 00:05: ligam, 14 dias e a loja bloqueada", [r1.ok, r1.estado, prazos(ml), bloqueios(li)], [true, "ML ligada, LI ligada", [14, 14], [true, true]]);
    let f = await B.lerFerias("ml");
    let fl = await B.lerFerias("li");
    conferir("ML anota a rodada do dia", [f.prazoDaUltimaRodada, f.resumoDaRodada.dia, f.resumoDaRodada.dias, f.resumoDaRodada.comPrazo, f.resumoDaRodada.falhas], [14, "2026-12-22", 14, 2, 0]);
    conferir("LI anota o bloqueio na propria linha", [fl.resumoDaLI.dia, fl.resumoDaLI.bloqueados, fl.resumoDaLI.falhas, "resumoDaLI" in f], ["2026-12-22", 2, 0, false]);
    conferir("cada canal anota quando ligou", [f.ligadoEm, fl.ligadoEm], [new Date(sp("2026-12-22", "00:05")).toISOString(), new Date(sp("2026-12-22", "00:05")).toISOString()]);

    let antes = escritas(ml, li);
    const leiturasAntes = ml.chamadas.length + li.chamadas.length;
    await volta(ml, li, sp("2026-12-22", "00:15"));
    conferir("10 minutos depois: nem le os canais", [escritas(ml, li) - antes, ml.chamadas.length + li.chamadas.length - leiturasAntes], [0, 0]);

    // De hora em hora a rotina confere: anuncio que voltou a ativo sem prazo e produto que o Bling desbloqueou.
    ml.estado.meusItens["SKU-1"][0].sale_terms = [];
    li.mudarProduto(71, { preco_sob_consulta: false });
    await volta(ml, li, sp("2026-12-22", "01:10"));
    conferir("1 hora depois: confere e refaz o que foi desfeito", [prazos(ml), bloqueios(li)], [[14, 14], [true, true]]);

    await volta(ml, li, sp("2026-12-23", "00:05"));
    conferir("23/12: 13 dias", [prazos(ml), (await B.lerFerias("ml")).resumoDaRodada.dia], [[13, 13], "2026-12-23"]);

    // Desligar agora SO o ML no dia 26: a loja continua bloqueada.
    await B.pedirDesligamento("ml", { agora: sp("2026-12-26") });
    const r2 = await volta(ml, li, sp("2026-12-26", "12:05"));
    f = await B.lerFerias("ml");
    conferir("desligar o ML: prazo fora e a loja segue bloqueada", [r2.estado, prazos(ml), bloqueios(li)], ["ML saindo, LI ligada", [null, null], [true, true]]);
    conferir("o ML encerra com o resumo dele", [Boolean(f.encerradoEm), f.resumoDaSaida.dia, f.resumoDaSaida.feitos, f.resumoDaSaida.pendentes], [true, "2026-12-26", 2, 0]);
    await B.pedirDesligamento("li", { agora: sp("2026-12-27") });
    await volta(ml, li, sp("2026-12-27", "12:05"));
    fl = await B.lerFerias("li");
    conferir("depois a LI: liberada e encerrada", [bloqueios(li), Boolean(fl.encerradoEm), fl.resumoDaSaida.dia, fl.resumoDaSaida.feitos, fl.resumoDaSaida.pendentes], [[false, false], true, "2026-12-27", 2, 0]);
    antes = escritas(ml, li);
    conferir("encerradas: nada mais", [(await volta(ml, li, sp("2026-12-28"))).estado, escritas(ml, li) - antes], ["ML encerrada, LI encerrada", 0]);

    // Sem desligar: no dia da volta cada um sai sozinho.
    await recomecar();
    ml = novoML();
    li = novaLI();
    await agendarOsDois();
    await volta(ml, li, sp("2026-12-30"));
    conferir("30/12: 6 dias", prazos(ml), [6, 6]);
    await volta(ml, li, sp("2027-01-05", "00:05"));
    conferir("05/01 00:05: saem sozinhos", [prazos(ml), bloqueios(li), Boolean((await B.lerFerias("ml")).encerradoEm), Boolean((await B.lerFerias("li")).encerradoEm)], [[null, null], [false, false], true, true]);

    // Modo ferias do proprio ML: o Rise nao poe prazo; a loja, agendada a parte, bloqueia.
    await recomecar();
    ml = novoML();
    li = novaLI();
    await agendarML({ modo: "modoFerias" });
    await agendarLI();
    await volta(ml, li, sp("2026-12-23"));
    // De hora em hora o Rise confere se sobrou anuncio ATIVO no ML (pedido do dono em 19/12/2026), lendo cada um: a busca
    // da conta demora a refletir a pausa. Desde 21/12/2026 ("caso tenha, pausar o mesmo") o que acha ativo ele PAUSA.
    const statusNoML = (ml) => Object.values(ml.estado.meusItens).map(([item]) => item.status);
    const pausas = (ml) => ml.escritas.filter((escrita) => escrita.metodo === "PUT" && escrita.corpo?.status === "paused").map((escrita) => escrita.caminho);
    conferir("modo ferias do ML: so a pausa no ML, nenhum prazo, e a loja bloqueada", [pausas(ml), ml.escritas.length, prazos(ml), bloqueios(li)], [["/items/ZZ-FER-01", "/items/ZZ-FER-02"], 2, [null, null], [true, true]]);
    conferir("modo ferias: os ativos ficaram pausados", statusNoML(ml), ["paused", "paused"]);
    f = await B.lerFerias("ml");
    conferir("modo ferias: anota os ativos lidos e pausados", [f.ativosNoML?.total, f.ativosNoML?.pausados, f.ativosNoML?.falhas, f.ativosNoML?.itens.map((item) => [item.id, item.sku, item.titulo])], [2, 2, 0, [["ZZ-FER-01", "SKU-1", "Anuncio 1"], ["ZZ-FER-02", "SKU-2", "Anuncio 2"]]]);
    conferir("modo ferias: guarda quem o Rise pausou", f.pausadosNasFerias, ["ZZ-FER-01", "ZZ-FER-02"]);
    // Alguem de fora (o Bling, o painel) reativa um deles.
    ml.estado.meusItens["SKU-2"][0].status = "active";
    const leiturasDoModo = ml.chamadas.length;
    await volta(ml, li, sp("2026-12-23", "12:30"));
    conferir("modo ferias: 30 minutos depois nao le o ML", ml.chamadas.length - leiturasDoModo, 0);
    await volta(ml, li, sp("2026-12-23", "13:05"));
    f = await B.lerFerias("ml");
    conferir("modo ferias: 1 hora depois pausa so o reativado", [f.ativosNoML.total, f.ativosNoML.pausados, f.ativosNoML.itens.map((item) => item.id), f.ativosNoML.em, pausas(ml).length, statusNoML(ml)], [1, 1, ["ZZ-FER-02"], new Date(sp("2026-12-23", "13:05")).toISOString(), 3, ["paused", "paused"]]);
    conferir("modo ferias: a lista dos pausados nao repete", f.pausadosNasFerias, ["ZZ-FER-01", "ZZ-FER-02"]);
    // A trava de escrita fechada: le, avisa, e nao pausa.
    ml.estado.meusItens["SKU-1"][0].status = "active";
    const exigirDeVerdade = ml.exigirEscrita;
    ml.exigirEscrita = () => {
      throw new Error("ML_PUBLICACAO fechada");
    };
    await volta(ml, li, sp("2026-12-23", "14:10"));
    f = await B.lerFerias("ml");
    conferir("modo ferias: trava fechada nao pausa e conta a falha", [f.ativosNoML.total, f.ativosNoML.pausados, f.ativosNoML.falhas, pausas(ml).length], [1, 0, 1, 3]);
    ml.exigirEscrita = exigirDeVerdade;
    // O ML que recusa a pausa de um: os outros seguem.
    ml.estado.meusItens["SKU-2"][0].status = "active";
    const putDeVerdade = ml.put;
    ml.put = async (caminho, corpo) => (caminho === "/items/ZZ-FER-01" ? { ok: false, status: 400, dados: { message: "recusado" } } : putDeVerdade(caminho, corpo));
    await volta(ml, li, sp("2026-12-23", "15:15"));
    f = await B.lerFerias("ml");
    conferir("modo ferias: um recusado, o outro pausado", [f.ativosNoML.total, f.ativosNoML.pausados, f.ativosNoML.falhas, statusNoML(ml)], [2, 1, 1, ["active", "paused"]]);
    ml.put = putDeVerdade;
    ml.estado.meusItens["SKU-1"][0].status = "paused";
    // A busca ainda lista o pausado como ativo (o ML demora a reindexar): quem decide e o status lido do anuncio.
    const buscaDeVerdade = ml.get;
    ml.get = async (caminho, params, ...resto) =>
      /\/items\/search$/.test(caminho) ? { ok: true, status: 200, dados: params?.scroll_id ? { results: [] } : { results: ["ZZ-FER-01", "ZZ-FER-02"], scroll_id: "s" } } : buscaDeVerdade(caminho, params, ...resto);
    const pausasAntes = pausas(ml).length;
    await volta(ml, li, sp("2026-12-23", "16:20"));
    f = await B.lerFerias("ml");
    conferir("modo ferias: busca atrasada nao conta nem pausa de novo o pausado", [f.ativosNoML.total, f.ativosNoML.itens, pausas(ml).length - pausasAntes], [0, [], 0]);
    ml.get = buscaDeVerdade;

    // So o ML agendado: a loja nao e tocada.
    await recomecar();
    ml = novoML();
    li = novaLI();
    await agendarML();
    const r3 = await volta(ml, li, sp("2026-12-23"));
    conferir("so o ML: o prazo e nada na loja", [r3.estado, prazos(ml), bloqueios(li), li.chamadas.length], ["ML ligada, LI nenhuma", [13, 13], [false, false], 0]);

    // So a LI, com outras datas (sem o teto de 60 dias): o ML nao e tocado.
    await recomecar();
    ml = novoML();
    li = novaLI();
    await agendarLI({ ultimoDiaDePostagem: "2026-12-20", volta: "2027-03-01" });
    const r4 = await volta(ml, li, sp("2026-12-21"));
    conferir("so a LI: a loja bloqueada e nada no ML", [r4.estado, bloqueios(li), prazos(ml), ml.chamadas.length], ["ML nenhuma, LI ligada", [true, true], [null, null], 0]);

    // Desligar agora NO MEIO da rodada do dia: a rodada para e o prazo nao volta a ser posto depois de tirado.
    await recomecar();
    ml = novoML(25);
    li = novaLI();
    await agendarML();
    const lerDeVerdade = ml.get;
    let lotes = 0;
    ml.get = async (caminho, ...resto) => {
      if (caminho === "/items/bulk" && ++lotes === 1) await B.pedirDesligamento("ml", { agora: sp("2026-12-23") });
      return lerDeVerdade(caminho, ...resto);
    };
    const r5 = await volta(ml, li, sp("2026-12-23"));
    conferir("desligar no meio: a rodada para no lote seguinte", [r5.ml?.parou, prazos(ml).filter((dias) => dias === 13).length], ["desligado", 20]);
    await volta(ml, li, sp("2026-12-23", "12:05"));
    conferir("a volta seguinte tira o prazo dos 20 ja trocados", [prazos(ml).filter(Boolean).length, Boolean((await B.lerFerias("ml")).encerradoEm)], [0, true]);

    // Saida da LI com falha: nao encerra, e avisa depois de uma hora com os pendentes.
    await recomecar();
    ml = novoML();
    li = novaLI();
    await agendarLI();
    await volta(ml, li, sp("2026-12-23"));
    await B.pedirDesligamento("li", { agora: sp("2026-12-24") });
    li.falhas = { "PUT /produto_preco/71": 500 };
    await volta(ml, li, sp("2026-12-24", "12:00"));
    fl = await B.lerFerias("li");
    conferir("saida com falha: nao encerra", [Boolean(fl.encerradoEm), fl.resumoDaSaida ?? null], [false, null]);
    await volta(ml, li, sp("2026-12-24", "13:05"));
    fl = await B.lerFerias("li");
    conferir("uma hora depois: resumo com o pendente", [Boolean(fl.encerradoEm), fl.resumoDaSaida.dia, fl.resumoDaSaida.feitos, fl.resumoDaSaida.pendentes], [false, "2026-12-24", 1, 1]);
    li.falhas = {};
    await volta(ml, li, sp("2026-12-24", "13:10"));
    fl = await B.lerFerias("li");
    conferir("quando a loja aceita, encerra", [Boolean(fl.encerradoEm), fl.resumoDaSaida.pendentes, fl.resumoDaSaida.feitos], [true, 0, 2]);

    // Erro inesperado nunca derruba o worker.
    await recomecar();
    await agendarML();
    const quebrado = { usuarioId: async () => { throw new Error("caiu"); }, get: async () => { throw new Error("caiu"); }, exigirEscrita() {} };
    const r6 = await rodarFerias({ ml: quebrado, li: novaLI(), agora: sp("2026-12-23"), pausaMs: 0 });
    conferir("cliente que lanca: a rotina devolve o erro sem lancar", [r6.ok, r6.motivo, typeof r6.erro], [false, "erro", "string"]);
    await recomecar();
  }
  // ---- Tarefa 6: avisos no Telegram (um aviso por canal) ----
  {
    const B = await import("../src/lib/ferias/banco.js");
    const { avisosDasFerias } = await import("../src/lib/ferias/avisos.js");
    const { mensagemDoAviso } = await import("../src/lib/telegram/texto.js");
    const T = await import("../src/lib/telegram/avisos.js");
    const { TIPOS_DE_AVISO, ROTULO_DO_AVISO } = await import("../src/lib/telegram/avisosTipos.js");
    const DATAS = { ultimoDiaDePostagem: "2026-12-22", volta: "2027-01-05" };
    const chaves = async (agora) => (await avisosDasFerias({ agora })).map((aviso) => aviso.chave);
    const linhas = (dados) => mensagemDoAviso("ferias", dados).texto.split("\n");
    const comecando = (lista, prefixo) => lista.filter((aviso) => aviso.chave.startsWith(prefixo));

    conferir("tipo e rotulo", [TIPOS_DE_AVISO.includes("ferias"), ROTULO_DO_AVISO.ferias], [true, "Férias da loja"]);
    conferir("caminho dos avisos", [T.caminhoDoAviso("ferias-rodada-ml:2026-12-22:1"), T.caminhoDoAviso("ferias-venda:abc:1")], ["/canais-de-venda/ferias", "/pedidos/abc"]);
    await cancelarAs(B);
    await limpar();
    conferir("sem ferias nao ha aviso", await chaves(sp("2026-12-22")), []);

    // Prazo pelo Rise: o resumo da rodada do ML, uma chave por dia, sem esperar a Loja Integrada.
    await B.agendarFerias("ml", { ...DATAS, modo: "prazo" }, { agora: sp("2026-12-06") });
    conferir("prazo: sem rodada ainda nao avisa, nem as 18h", await chaves(sp("2026-12-22", "18:30")), []);
    await B.gravarFerias("ml", { ligadoEm: new Date(sp("2026-12-22", "00:05")).toISOString(), mlConferidoEm: "x", prazoDaUltimaRodada: 14, resumoDaRodada: { dia: "2026-12-22", dias: 14, comPrazo: 2, falhas: 1 } });
    await prisma.feriasDoAnuncioML.create({ data: { itemId: "ZZ-FER-A", titulo: "Módulo Relé ZZ", erro: "recusou", tentativas: 1 } });
    const rodada = await avisosDasFerias({ agora: sp("2026-12-22", "00:20") });
    conferir("resumo da rodada do ML", [rodada.map((aviso) => aviso.chave), rodada[0]?.dados.dias, rodada[0]?.dados.comPrazo, rodada[0]?.dados.falhas, rodada[0]?.dados.titulos], [["ferias-rodada-ml:2026-12-22"], 14, 2, 1, ["Módulo Relé ZZ"]]);
    conferir("texto da rodada do ML", linhas(rodada[0].dados), ["Férias no Mercado Livre: prazo de 14 dias", "2 anúncios com o prazo · 1 falha", "Falhou: Módulo Relé ZZ"]);
    conferir("pelo calculo do Telegram", (await T.avisosDevidos("ferias", { agora: sp("2026-12-22", "00:20") })).map((aviso) => aviso.chave), ["ferias-rodada-ml:2026-12-22"]);
    await B.gravarFerias("ml", { prazoDaUltimaRodada: 13, resumoDaRodada: { dia: "2026-12-23", dias: 13, comPrazo: 3, falhas: 0 } });
    conferir("dia seguinte: outra chave", await chaves(sp("2026-12-23", "00:20")), ["ferias-rodada-ml:2026-12-23"]);
    conferir("rodada sem falha: 2 linhas", linhas((await avisosDasFerias({ agora: sp("2026-12-23", "00:20") }))[0].dados).length, 2);

    // A Loja Integrada tem o proprio aviso, uma vez quando liga.
    await B.agendarFerias("li", DATAS, { agora: sp("2026-12-06") });
    await B.gravarFerias("li", { ligadoEm: new Date(sp("2026-12-22", "00:05")).toISOString(), liConferidaEm: "x", resumoDaLI: { dia: "2026-12-22", bloqueados: 3, falhas: 0 } });
    const daLI = comecando(await avisosDasFerias({ agora: sp("2026-12-23", "00:20") }), "ferias-rodada-li");
    conferir("rodada da LI", [daLI.map((aviso) => aviso.chave), linhas(daLI[0].dados)], [["ferias-rodada-li:2026-12-22"], ["Férias na Loja Integrada ligadas", "3 produtos sem compra"]]);

    // A 1a venda do ML depois de ligar as ferias do ML: uma so, a mais antiga.
    const venda = (numero, quando, extra = {}) =>
      prisma.pedidoDeVenda.create({
        data: { origem: "MERCADO_LIVRE", canal: "MERCADO_LIVRE", idExterno: numero, numero, dataDaVenda: new Date(quando), atualizadoNaOrigemEm: new Date(quando), statusDaOrigem: "paid", status: "PAGO", enderecoDeEntrega: {}, pagamento: [], envio: {}, historico: [], totalProdutos: 10, desconto: 0, freteCobrado: 0, total: 10, nomeDoComprador: "ZZ FER Cliente", ...extra },
      });
    await venda("ZZ-FER-V0", sp("2026-12-21", "23:00"));
    const v1 = await venda("ZZ-FER-V1", sp("2026-12-23", "09:00"));
    await venda("ZZ-FER-V2", sp("2026-12-23", "10:00"));
    await venda("ZZ-FER-V3", sp("2026-12-23", "08:00"), { origem: "LOJA_INTEGRADA", canal: "LOJA_INTEGRADA" });
    const vendas = comecando(await avisosDasFerias({ agora: sp("2026-12-23", "11:00") }), "ferias-venda");
    conferir("1a venda do ML nas ferias", [vendas.map((aviso) => aviso.chave), vendas[0]?.dados.numero, vendas[0]?.dados.dias], [[`ferias-venda:${v1.id}`], "ZZ-FER-V1", 13]);
    conferir("texto da venda", linhas(vendas[0].dados), ["Venda no Mercado Livre durante as férias", "Pedido ZZ-FER-V1 · prazo de 13 dias no anúncio"]);
    await prisma.pedidoDeVenda.deleteMany({ where: { idExterno: { startsWith: "ZZ-FER-" } } });

    // A saida do ML: pendente e depois ok sao dois avisos; a LI, ligada, continua com o dela.
    await B.pedirDesligamento("ml", { agora: sp("2026-12-24") });
    await B.gravarFerias("ml", { resumoDaSaida: { dia: "2026-12-24", feitos: 2, pendentes: 1 } });
    const todos = await avisosDasFerias({ agora: sp("2026-12-24", "13:10") });
    const presa = comecando(todos, "ferias-saida");
    conferir("saida presa do ML", presa.map((aviso) => aviso.chave), ["ferias-saida-ml:2026-12-24:pendente"]);
    conferir("desligando o ML a rodada dele cala e a da LI fica", [comecando(todos, "ferias-rodada-ml").length, comecando(todos, "ferias-rodada-li").length], [0, 1]);
    conferir("texto da saida presa", linhas(presa[0].dados), ["Férias no Mercado Livre: a volta ficou presa", "2 anúncios sem o prazo", "1 ainda por desfazer: o Rise segue tentando"]);
    await B.gravarFerias("ml", { encerradoEm: "x", resumoDaSaida: { dia: "2026-12-24", feitos: 2, pendentes: 0 } });
    const fim = comecando(await avisosDasFerias({ agora: sp("2026-12-24", "13:20") }), "ferias-saida");
    conferir("saida completa do ML", [fim.map((aviso) => aviso.chave), linhas(fim[0].dados)], [["ferias-saida-ml:2026-12-24:ok"], ["Férias no Mercado Livre encerradas: tudo de volta", "2 anúncios sem o prazo"]]);
    await B.pedirDesligamento("li", { agora: sp("2026-12-25") });
    await B.gravarFerias("li", { encerradoEm: "x", resumoDaSaida: { dia: "2026-12-25", feitos: 3, pendentes: 0 } });
    const fimLI = comecando(await avisosDasFerias({ agora: sp("2026-12-25", "13:20") }), "ferias-saida-li");
    conferir("saida completa da LI", [fimLI.map((aviso) => aviso.chave), linhas(fimLI[0].dados)], [["ferias-saida-li:2026-12-25:ok"], ["Férias na Loja Integrada encerradas: tudo de volta", "3 produtos liberados"]]);

    // Modo ferias do proprio ML: so lembretes (ligar as 18h do ultimo dia de postagem, desligar as 08h da volta).
    await cancelarAs(B);
    await limpar();
    await B.agendarFerias("ml", { ...DATAS, modo: "modoFerias" }, { agora: sp("2026-12-06") });
    conferir("lembrete de ligar: antes das 18h nao", await chaves(sp("2026-12-22", "17:59")), []);
    const ligar = await avisosDasFerias({ agora: sp("2026-12-22", "18:00") });
    conferir("lembrete de ligar: as 18h", ligar.map((aviso) => aviso.chave), ["ferias-ligar-modo:2026-12-22"]);
    conferir("texto do lembrete de ligar", linhas(ligar[0].dados), ["Férias da loja: ligue o modo férias no Mercado Livre", "Sem postagem de 23/12 a 04/01. O Rise não mexe no prazo dos anúncios."]);
    await B.gravarFerias("ml", { ligadoEm: new Date(sp("2026-12-22", "00:05")).toISOString() });
    conferir("modo ferias: nenhuma rodada do ML", await chaves(sp("2026-12-23", "09:00")), ["ferias-ligar-modo:2026-12-22"]);
    // Anuncio ativo achado na conferencia de hora em hora: um aviso por conferencia que acha (repete a cada hora ate pausar).
    const conferidoAs = new Date(sp("2026-12-23", "10:05")).toISOString();
    const ativos = [1, 2, 3, 4].map((n) => ({ id: `MLB${n}`, sku: `10030${n}`, titulo: `Display ${n}` }));
    await B.gravarFerias("ml", { ativosNoML: { em: conferidoAs, total: 4, itens: ativos } });
    const doAtivo = comecando(await avisosDasFerias({ agora: sp("2026-12-23", "10:10") }), "ferias-ativos-ml");
    conferir("anuncio ativo nas ferias: chave pela conferencia", doAtivo.map((aviso) => aviso.chave), [`ferias-ativos-ml:${conferidoAs}`]);
    conferir("texto do anuncio ativo", linhas(doAtivo[0].dados), ["Férias: 4 anúncios ativos no Mercado Livre", "Display 1 (100301), Display 2 (100302), Display 3 (100303)", "e mais 1"]);
    await B.gravarFerias("ml", { ativosNoML: { em: conferidoAs, total: 1, itens: ativos.slice(0, 1) } });
    conferir("um so: singular", linhas((await avisosDasFerias({ agora: sp("2026-12-23", "10:10") })).find((aviso) => aviso.chave.startsWith("ferias-ativos-ml")).dados), ["Férias: 1 anúncio ativo no Mercado Livre", "Display 1 (100301)"]);
    await B.gravarFerias("ml", { ativosNoML: { em: conferidoAs, total: 4, pausados: 4, falhas: 0, itens: ativos } });
    conferir("texto: todos pausados pelo Rise", linhas(comecando(await avisosDasFerias({ agora: sp("2026-12-23", "10:10") }), "ferias-ativos-ml")[0].dados), ["Férias: 4 anúncios ativos no Mercado Livre", "Display 1 (100301), Display 2 (100302), Display 3 (100303)", "e mais 1", "Pausados pelo Rise."]);
    await B.gravarFerias("ml", { ativosNoML: { em: conferidoAs, total: 2, pausados: 1, falhas: 1, itens: ativos.slice(0, 2) } });
    conferir("texto: um nao pausou", linhas(comecando(await avisosDasFerias({ agora: sp("2026-12-23", "10:10") }), "ferias-ativos-ml")[0].dados), ["Férias: 2 anúncios ativos no Mercado Livre", "Display 1 (100301), Display 2 (100302)", "Pausados pelo Rise: 1. Não pausou: 1 (pause no ML)."]);
    await B.gravarFerias("ml", { ativosNoML: { em: conferidoAs, total: 0, itens: [] } });
    conferir("nenhum ativo: sem aviso", comecando(await avisosDasFerias({ agora: sp("2026-12-23", "10:10") }), "ferias-ativos-ml").length, 0);
    await B.gravarFerias("ml", { ativosNoML: { em: conferidoAs, total: 2, itens: ativos.slice(0, 2) } });
    conferir("agendada (antes de ligar): sem aviso de ativo", comecando(await avisosDasFerias({ agora: sp("2026-12-21", "10:10") }), "ferias-ativos-ml").length, 0);
    conferir("lembrete de desligar: antes das 08h nao", (await chaves(sp("2027-01-05", "07:59"))).includes("ferias-desligar-modo:2027-01-05"), false);
    const desligar = (await avisosDasFerias({ agora: sp("2027-01-05", "08:00") })).find((aviso) => aviso.chave === "ferias-desligar-modo:2027-01-05");
    conferir("lembrete de desligar: as 08h da volta", linhas(desligar?.dados ?? {}), ["Férias da loja: desligue o modo férias no Mercado Livre", "A loja voltou hoje."]);
    for (const aviso of [...rodada, ...daLI, ...vendas, ...presa, ...fim, ...fimLI, ...ligar]) {
      if (linhas(aviso.dados).length > 4) conferir(`no maximo 4 linhas: ${aviso.chave}`, linhas(aviso.dados).length, 4);
    }
    await cancelarAs(B);
    await limpar();
  }
  // ---- Tarefa 7: a tela (listas, resumo, acesso) ----
  {
    const B = await import("../src/lib/ferias/banco.js");
    const L = await import("../src/lib/ferias/lista.js");
    const { recursoPorId } = await import("../src/lib/acessos/recursos.js");
    const { rotuloDaAcao } = await import("../src/lib/atividades/regras.js");
    const { CANAIS_DE_VENDA } = await import("../src/lib/canaisDeVenda/catalogo.js");
    conferir("recurso da tela", recursoPorId("tela.canaisDeVenda.ferias")?.rotulo, "Canais de Venda › Férias");
    conferir("rotulos das atividades", [rotuloDaAcao("ferias.agendar"), rotuloDaAcao("ferias.desligar"), rotuloDaAcao("ferias.cancelar")], ["Agendar férias", "Desligar as férias", "Cancelar o agendamento das férias"]);
    conferir("cartao em Canais de Venda", CANAIS_DE_VENDA.find((canal) => canal.href === "/canais-de-venda/ferias")?.recurso, "tela.canaisDeVenda.ferias");

    await cancelarAs(B);
    await limpar();
    const vazio = await L.resumoDasFerias({ agora: sp("2026-12-07") });
    conferir(
      "resumo sem ferias, por canal",
      [vazio.ml, vazio.li],
      [{ ferias: null, estado: "nenhuma", prazoDeHoje: 0, total: 0, comPrazo: 0, falhas: 0 }, { ferias: null, estado: "nenhuma", total: 0, bloqueados: 0, falhas: 0 }],
    );

    await B.agendarFerias("ml", { ultimoDiaDePostagem: "2026-12-22", volta: "2027-01-05", modo: "prazo" }, { agora: sp("2026-12-06") });
    const quando = new Date(sp("2026-12-23"));
    await prisma.feriasDoAnuncioML.createMany({
      data: [
        { itemId: "ZZ-FER-1", titulo: "Borne azul", sku: "ZZ-FER-SKU-B", prazoOriginal: 2, prazoAplicado: 13, conferidoEm: quando },
        { itemId: "ZZ-FER-2", titulo: "Arduino Uno", sku: "ZZ-FER-SKU-A", prazoOriginal: null, prazoAplicado: 13, conferidoEm: quando },
        { itemId: "ZZ-FER-3", titulo: "Cabo USB", sku: null, prazoOriginal: null, prazoAplicado: null, erro: "O Mercado Livre recusou (400)", tentativas: 2, conferidoEm: quando },
      ],
    });
    await prisma.feriasDoProdutoLI.createMany({
      data: [
        { idExterno: "ZZ-FER-71", nome: "Relé 5V", sku: "ZZ-FER-SKU-R", sobConsultaOriginal: false, bloqueado: true, conferidoEm: quando },
        { idExterno: "ZZ-FER-72", nome: "Display OLED", sku: null, sobConsultaOriginal: true, bloqueado: false, conferidoEm: quando },
        { idExterno: "ZZ-FER-73", nome: "Motor N20", sku: null, sobConsultaOriginal: false, bloqueado: false, erro: "A Loja Integrada recusou (500)", tentativas: 1, conferidoEm: quando },
      ],
    });
    const resumo = await L.resumoDasFerias({ agora: sp("2026-12-23") });
    conferir(
      "resumo: ML ligado, LI sem ferias",
      [resumo.ml.estado, resumo.ml.prazoDeHoje, resumo.ml.total, resumo.ml.comPrazo, resumo.ml.falhas, resumo.li.estado, resumo.li.total, resumo.li.bloqueados, resumo.li.falhas],
      ["ligada", 13, 3, 2, 1, "nenhuma", 3, 1, 1],
    );

    const titulos = (lista) => lista.linhas.map((linha) => linha.titulo);
    const doML = await L.listarFeriasDoML({});
    conferir("ML: padrao pelo titulo", [doML.total, doML.pagina, doML.totalPaginas, titulos(doML)], [3, 1, 1, ["Arduino Uno", "Borne azul", "Cabo USB"]]);
    conferir("ML: situacao de cada linha", doML.linhas.map((linha) => linha.situacao), ["comPrazo", "comPrazo", "falhou"]);
    conferir("ML: ordenar pelo titulo decrescente", titulos(await L.listarFeriasDoML({ ordenar: "titulo", direcao: "desc" })), ["Cabo USB", "Borne azul", "Arduino Uno"]);
    conferir("ML: ordenar pelo prazo de antes, vazio no fim", titulos(await L.listarFeriasDoML({ ordenar: "prazoOriginal", direcao: "asc" }))[0], "Borne azul");
    conferir("ML: coluna desconhecida cai no padrao", titulos(await L.listarFeriasDoML({ ordenar: "erro; drop" })), ["Arduino Uno", "Borne azul", "Cabo USB"]);
    conferir("ML: so os que falharam", titulos(await L.listarFeriasDoML({ soFalhas: true })), ["Cabo USB"]);
    conferir("ML: busca por titulo ou codigo, sem caixa", [titulos(await L.listarFeriasDoML({ busca: "arduino" })), titulos(await L.listarFeriasDoML({ busca: "sku-b" }))], [["Arduino Uno"], ["Borne azul"]]);
    const pagina2 = await L.listarFeriasDoML({ porPagina: 2, pagina: 2 });
    conferir("ML: pagina 2 de 2", [pagina2.pagina, pagina2.totalPaginas, titulos(pagina2)], [2, 2, ["Cabo USB"]]);
    conferir("ML: pagina alem do fim volta a ultima", (await L.listarFeriasDoML({ porPagina: 2, pagina: 9 })).pagina, 2);

    const daLI = await L.listarFeriasDaLI({});
    conferir("LI: padrao pelo nome e a situacao", daLI.linhas.map((linha) => [linha.titulo, linha.situacao]), [["Display OLED", "jaEra"], ["Motor N20", "falhou"], ["Relé 5V", "bloqueado"]]);
    conferir("LI: so os que falharam", titulos(await L.listarFeriasDaLI({ soFalhas: true })), ["Motor N20"]);
    conferir("toda linha traz a chave da foto", [...doML.linhas, ...daLI.linhas].every((linha) => "foto" in linha && "produtoId" in linha), true);
    if (!process.argv.includes("--manter")) {
      await cancelarAs(B);
      await limpar();
    }
  }
  // ---- Tarefa 8: as ferramentas do MCP (15/12/2026): ler, agendar e desligar em dois passos, um canal por vez ----
  if (!process.argv.includes("--manter")) {
    const B = await import("../src/lib/ferias/banco.js");
    const F = await import("../src/lib/mcp/ferias.js");
    const { atividadeDaChamadaMcp } = await import("../src/lib/mcp/atividades.js");
    const { estadoDasFerias } = await import("../src/lib/ferias/regras.js");
    const agora = sp("2026-12-10");
    const ctx = { pode: () => true, mcp: { agora } };
    const soVer = { pode: (_recurso, nivel) => nivel === "ver", mcp: { agora } };
    const erro = async (promessa) => {
      try {
        await promessa;
        return null;
      } catch (falha) {
        return falha.message;
      }
    };
    await cancelarAs(B);
    await limpar();

    const vazio = await F.lerFeriasDaLoja({}, ctx);
    conferir("ler sem ferias", [vazio.hoje, vazio.mercadoLivre.situacao, vazio.lojaIntegrada.situacao, vazio.shopee.situacao], ["10/12/2026", "Sem férias", "Sem férias", "Ainda não integrada ao Rise"]);
    conferir("ler sem acesso recusa", /não pode ver as férias/.test((await erro(F.lerFeriasDaLoja({}, { pode: () => false }))) ?? ""), true);

    const pedidoML = { canal: "mercadoLivre", ultimoDiaDePostagem: "19/12/2026", volta: "05/01/2027" };
    const previa = await F.agendarFeriasDaLoja(pedidoML, ctx);
    conferir(
      "agendar sem confirmo: so a previa",
      [previa.previa, previa.gravado, previa.modo, previa.dias, /19\/12\/2026 às 00:00/.test(previa.situacaoDepois), await B.lerFerias("ml")],
      [true, false, "prazo", 17, true, null],
    );
    conferir("agendar com acesso so de ver recusa", /não pode agendar/.test((await erro(F.agendarFeriasDaLoja({ ...pedidoML, confirmo: true }, soVer))) ?? ""), true);
    const gravou = await F.agendarFeriasDaLoja({ ...pedidoML, confirmo: true }, ctx);
    const lidaML = await B.lerFerias("ml");
    conferir("agendar com confirmo grava so o ML", [gravou.gravado, lidaML.ultimoDiaDePostagem, lidaML.volta, lidaML.modo, lidaML.estado, await B.lerFerias("li")], [true, "2026-12-19", "2027-01-05", "prazo", "agendada", null]);
    conferir("ML com mais de 60 dias recusa", /60 dias/.test((await erro(F.agendarFeriasDaLoja({ ...pedidoML, volta: "01/03/2027" }, ctx))) ?? ""), true);
    conferir("dia que ja passou recusa", /já passou/.test((await erro(F.agendarFeriasDaLoja({ ...pedidoML, ultimoDiaDePostagem: "01/12/2026" }, ctx))) ?? ""), true);
    conferir("data torta recusa", /Data inválida/.test((await erro(F.agendarFeriasDaLoja({ ...pedidoML, volta: "31/02/2027" }, ctx))) ?? ""), true);
    const troca = await F.agendarFeriasDaLoja({ ...pedidoML, ultimoDiaDePostagem: "20/12/2026", modo: "modoFerias" }, ctx);
    conferir("reagendar o ML: a previa diz o que troca", [/19\/12\/2026 a 05\/01\/2027/.test(troca.substitui ?? ""), troca.modo], [true, "modoFerias"]);

    const pedidoLI = { canal: "lojaIntegrada", ultimoDiaDePostagem: "hoje", volta: "10/03/2027" };
    conferir("modo na LI recusa", /só do Mercado Livre/.test((await erro(F.agendarFeriasDaLoja({ ...pedidoLI, modo: "prazo" }, ctx))) ?? ""), true);
    const previaLI = await F.agendarFeriasDaLoja(pedidoLI, ctx);
    conferir("LI hoje: liga agora, sem o teto de 60 dias", [previaLI.previa, /AGORA/.test(previaLI.situacaoDepois), previaLI.dias, "modo" in previaLI], [true, true, 90, false]);
    await F.agendarFeriasDaLoja({ ...pedidoLI, confirmo: true }, ctx);
    conferir("LI gravada com o dia de hoje; o ML intacto", [(await B.lerFerias("li")).ultimoDiaDePostagem, (await B.lerFerias("ml")).ultimoDiaDePostagem], ["2026-12-10", "2026-12-19"]);

    const lido = await F.lerFeriasDaLoja({}, ctx);
    conferir("ler: cada canal com a sua situacao", [lido.mercadoLivre.situacao, lido.mercadoLivre.ligamEm, lido.lojaIntegrada.situacao, lido.lojaIntegrada.volta], ["Agendadas", "19/12/2026 às 00:00", "Ligadas", "10/03/2027"]);
    conferir("LI ligada nao reagenda por cima", /ligadas/.test((await erro(F.agendarFeriasDaLoja({ ...pedidoLI, volta: "20/03/2027" }, ctx))) ?? ""), true);

    const cancelarML = await F.desligarFeriasDaLoja({ canal: "mercadoLivre" }, ctx);
    conferir("desligar o ML agendado: previa de cancelar, nada gravado", [cancelarML.previa, cancelarML.acao, Boolean(await B.lerFerias("ml"))], [true, "Cancelar o agendamento", true]);
    await F.desligarFeriasDaLoja({ canal: "mercadoLivre", confirmo: true }, ctx);
    conferir("com confirmo o agendamento do ML sai e a LI fica", [await B.lerFerias("ml"), estadoDasFerias(await B.lerFerias("li"), agora)], [null, "ligada"]);
    const desligarLI = await F.desligarFeriasDaLoja({ canal: "lojaIntegrada" }, ctx);
    conferir("desligar a LI ligada: previa de desligar agora", [desligarLI.previa, desligarLI.acao, (await B.lerFerias("li")).desligarPedidoEm ?? null], [true, "Desligar agora", null]);
    await F.desligarFeriasDaLoja({ canal: "lojaIntegrada", confirmo: true }, ctx);
    conferir("com confirmo a LI fica desligando", [(await B.lerFerias("li")).desligarPedidoEm, estadoDasFerias(await B.lerFerias("li"), agora)], [new Date(agora).toISOString(), "saindo"]);
    conferir("desligar de novo recusa", /já estão sendo desligadas/.test((await erro(F.desligarFeriasDaLoja({ canal: "lojaIntegrada", confirmo: true }, ctx))) ?? ""), true);
    conferir("desligar sem ferias recusa", /Não há férias/.test((await erro(F.desligarFeriasDaLoja({ canal: "mercadoLivre" }, ctx))) ?? ""), true);
    conferir("desligar com acesso so de ver recusa", /não pode desligar/.test((await erro(F.desligarFeriasDaLoja({ canal: "lojaIntegrada" }, soVer))) ?? ""), true);

    const ferramentas = Object.fromEntries(F.FERRAMENTAS_DE_FERIAS.map((ferramenta) => [ferramenta.nome, ferramenta]));
    conferir(
      "as tres ferramentas: lerFerias so de leitura, as outras com confirmo",
      [Object.keys(ferramentas), ferramentas.lerFerias.anotacoes.readOnlyHint, ferramentas.agendarFerias.anotacoes.readOnlyHint, Boolean(ferramentas.agendarFerias.esquema.shape.confirmo), Boolean(ferramentas.desligarFerias.esquema.shape.confirmo)],
      [["lerFerias", "agendarFerias", "desligarFerias"], true, false, true, true],
    );
    conferir("o canal e obrigatorio e fechado", ferramentas.agendarFerias.esquema.safeParse({ canal: "shopee", ultimoDiaDePostagem: "hoje", volta: "10/01/2027" }).success, false);
    const semConfirmo = atividadeDaChamadaMcp({ nome: "agendarFerias", argumentos: pedidoML, resultado: { ok: true }, gravadora: true, temConfirmo: true });
    const comConfirmo = atividadeDaChamadaMcp({ nome: "agendarFerias", argumentos: { ...pedidoML, confirmo: true }, resultado: { ok: true }, gravadora: true, temConfirmo: true });
    conferir("atividade: a previa nao vira linha, a confirmada sim", [semConfirmo, comConfirmo?.acao, comConfirmo?.resumo], [null, "mcp.agendarFerias", "Pelo Claude: férias do ML: 19/12/2026 a 05/01/2027 (agendou)"]);
    await cancelarAs(B);
    await limpar();
  }
} finally {
  if (!process.argv.includes("--manter")) {
    await limpar();
    await devolverFerias();
  }
  await prisma.$disconnect();
}

console.log(falhas ? `\n${falhas} FALHA(S)` : "\ntudo certo");
process.exit(falhas ? 1 : 0);
