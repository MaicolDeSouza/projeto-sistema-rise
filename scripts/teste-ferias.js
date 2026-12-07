import "dotenv/config";

/**
 * Testes das Ferias da loja (spec 2026-12-06-ferias-da-loja-design.md). SEM rede.
 *
 *   npm run teste:ferias
 *
 * So escreve linhas ZZ-FER-* (FeriasDoAnuncioML, FeriasDoProdutoLI) e a `ConfigCanal.ferias`, que devolve no fim.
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

const F = { ultimoDiaDePostagem: "2026-12-22", volta: "2027-01-05", estado: "agendada", ml: "prazo", li: true };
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
const antes = await prisma.configCanal.findUnique({ where: { canal: "MERCADO_LIVRE" }, select: { ferias: true } });

async function limpar() {
  await prisma.feriasDoAnuncioML.deleteMany({});
  await prisma.feriasDoProdutoLI.deleteMany({});
  await prisma.pedidoDeVenda.deleteMany({ where: { idExterno: { startsWith: "ZZ-FER-" } } });
}

/** Devolve a `ConfigCanal.ferias` do dono (nulo de SQL quando nao havia; o Prisma recusa `null` puro em Json). */
async function devolverFerias() {
  const texto = antes?.ferias ? JSON.stringify(antes.ferias) : null;
  await prisma.$executeRaw`UPDATE "ConfigCanal" SET "ferias" = ${texto}::jsonb WHERE "canal" = 'MERCADO_LIVRE'`;
}

try {
  // As duas tabelas so tem linha durante umas ferias; o teste recusa rodar por cima das do dono.
  const aplicadas =
    (await prisma.feriasDoAnuncioML.count({ where: { NOT: { itemId: { startsWith: "ZZ-FER-" } } } })) +
    (await prisma.feriasDoProdutoLI.count({ where: { NOT: { idExterno: { startsWith: "ZZ-FER-" } } } }));
  if (aplicadas) throw new Error("Ha ferias de verdade aplicadas neste banco: o teste nao roda por cima delas.");

  // ---- Tarefa 1: banco ----
  {
    const B = await import("../src/lib/ferias/banco.js");
    await prisma.feriasDoAnuncioML.create({ data: { itemId: "ZZ-FER-VELHO", titulo: "velho" } });
    await prisma.feriasDoProdutoLI.create({ data: { idExterno: "ZZ-FER-VELHO", nome: "velho", sobConsultaOriginal: false } });
    const agora = sp("2026-12-06");
    const pedido = { ultimoDiaDePostagem: "2026-12-22", volta: "2027-01-05", ml: "prazo", li: true };
    conferir("agendar com datas ruins recusa", (await B.agendarFerias({ ...pedido, volta: "2026-12-20" }, { agora })).ok, false);
    conferir("agendar com canal torto recusa", (await B.agendarFerias({ ...pedido, ml: "outro" }, { agora })).ok, false);
    conferir("recusado nao apagou as tabelas", await prisma.feriasDoAnuncioML.count(), 1);
    conferir("agendar", await B.agendarFerias(pedido, { agora }), { ok: true });
    const lida = await B.lerFerias();
    conferir(
      "gravou agendada",
      [lida.estado, lida.ultimoDiaDePostagem, lida.volta, lida.ml, lida.li, lida.agendadoEm],
      ["agendada", "2026-12-22", "2027-01-05", "prazo", true, new Date(agora).toISOString()],
    );
    conferir("agendar esvazia as duas tabelas", [await prisma.feriasDoAnuncioML.count(), await prisma.feriasDoProdutoLI.count()], [0, 0]);
    await B.pedirDesligamento({ agora: sp("2026-12-26") });
    conferir("pedir desligamento grava a hora", (await B.lerFerias()).desligarPedidoEm, new Date(sp("2026-12-26")).toISOString());
    await B.gravarFerias({ resumoDaRodada: { dia: "2026-12-26", dias: 10 } });
    const depois = await B.lerFerias();
    conferir("gravarFerias junta sem perder o resto", [depois.resumoDaRodada.dias, depois.volta, Boolean(depois.desligarPedidoEm)], [10, "2027-01-05", true]);
    await B.cancelarFerias();
    conferir("cancelar apaga a configuracao", await B.lerFerias(), null);
    conferir("desligar sem ferias nao cria nada", [(await B.pedirDesligamento({ agora })).ok, await B.lerFerias()], [false, null]);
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
    await B.agendarFerias({ ultimoDiaDePostagem: "2026-12-22", volta: "2027-01-05", ml: "prazo", li: true }, { agora: sp("2026-12-06") });
    conferir("agendada: 0 dias no envio", await B.diasDeFeriasNoML(sp("2026-12-21")), 0);
    conferir("ligada: os dias de hoje no envio", await B.diasDeFeriasNoML(sp("2026-12-23")), 13);
    await B.gravarFerias({ ml: "modoFerias" });
    conferir("modo ferias do ML: o Rise nao poe prazo", await B.diasDeFeriasNoML(sp("2026-12-23")), 0);
    await B.gravarFerias({ ml: "prazo" });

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
    await B.cancelarFerias();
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

  // ---- Tarefa 5: a rotina do worker ----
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
    const agendar = (extra = {}) => B.agendarFerias({ ultimoDiaDePostagem: "2026-12-22", volta: "2027-01-05", ml: "prazo", li: true, ...extra }, { agora: sp("2026-12-06") });
    const volta = (ml, li, quando) => rodarFerias({ ml, li, agora: quando, pausaMs: 0 });

    conferir("a rotina roda a cada 5 minutos", FERIAS_MS, 5 * 60 * 1000);
    let ml = novoML();
    let li = novaLI();
    conferir("sem ferias: nada", [(await volta(ml, li, sp("2026-12-23"))).estado, escritas(ml, li)], ["nenhuma", 0]);

    await agendar();
    conferir("21/12: agendada, nenhuma escrita", [(await volta(ml, li, sp("2026-12-21", "23:55"))).estado, escritas(ml, li)], ["agendada", 0]);

    const r1 = await volta(ml, li, sp("2026-12-22", "00:05"));
    conferir("22/12 00:05: liga, 14 dias e a loja bloqueada", [r1.ok, r1.estado, prazos(ml), bloqueios(li)], [true, "ligada", [14, 14], [true, true]]);
    let f = await B.lerFerias();
    conferir("anota a rodada do dia", [f.prazoDaUltimaRodada, f.resumoDaRodada.dia, f.resumoDaRodada.dias, f.resumoDaRodada.comPrazo, f.resumoDaRodada.falhas], [14, "2026-12-22", 14, 2, 0]);
    conferir("anota o bloqueio da loja", [f.resumoDaLI.dia, f.resumoDaLI.bloqueados, f.resumoDaLI.falhas], ["2026-12-22", 2, 0]);
    conferir("anota quando ligou", f.ligadoEm, new Date(sp("2026-12-22", "00:05")).toISOString());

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
    conferir("23/12: 13 dias", [prazos(ml), (await B.lerFerias()).resumoDaRodada.dia], [[13, 13], "2026-12-23"]);

    // Desligar agora no dia 26: a volta seguinte tira tudo e encerra.
    await B.pedirDesligamento({ agora: sp("2026-12-26") });
    const r2 = await volta(ml, li, sp("2026-12-26", "12:05"));
    f = await B.lerFerias();
    conferir("desligar: prazo fora e loja liberada", [r2.estado, prazos(ml), bloqueios(li)], ["saindo", [null, null], [false, false]]);
    conferir("desligar: encerra com o resumo", [Boolean(f.encerradoEm), f.resumoDaSaida.dia, f.resumoDaSaida.anuncios, f.resumoDaSaida.produtos, f.resumoDaSaida.pendentes], [true, "2026-12-26", 2, 2, 0]);
    antes = escritas(ml, li);
    conferir("encerrada: nada mais", [(await volta(ml, li, sp("2026-12-27"))).estado, escritas(ml, li) - antes], ["encerrada", 0]);

    // Sem desligar: no dia da volta sai sozinho.
    await limpar();
    ml = novoML();
    li = novaLI();
    await agendar();
    await volta(ml, li, sp("2026-12-30"));
    conferir("30/12: 6 dias", prazos(ml), [6, 6]);
    await volta(ml, li, sp("2027-01-05", "00:05"));
    conferir("05/01 00:05: sai sozinho", [prazos(ml), bloqueios(li), Boolean((await B.lerFerias()).encerradoEm)], [[null, null], [false, false], true]);

    // Modo ferias do proprio ML: o Rise nao poe prazo, mas bloqueia a loja.
    await limpar();
    ml = novoML();
    li = novaLI();
    await agendar({ ml: "modoFerias" });
    await volta(ml, li, sp("2026-12-23"));
    conferir("modo ferias do ML: nenhum PUT no ML e a loja bloqueada", [ml.escritas.length, bloqueios(li)], [0, [true, true]]);
    await B.pedirDesligamento({ agora: sp("2026-12-24") });
    await volta(ml, li, sp("2026-12-24"));

    // Loja Integrada desmarcada: so o ML.
    await limpar();
    ml = novoML();
    li = novaLI();
    await agendar({ li: false });
    await volta(ml, li, sp("2026-12-23"));
    conferir("LI desmarcada: so o prazo no ML", [prazos(ml), bloqueios(li)], [[13, 13], [false, false]]);
    await B.pedirDesligamento({ agora: sp("2026-12-24") });
    await volta(ml, li, sp("2026-12-24"));

    // Desligar agora NO MEIO da rodada do dia: a rodada para e o prazo nao volta a ser posto depois de tirado.
    await limpar();
    ml = novoML(25);
    li = novaLI();
    await agendar();
    const lerDeVerdade = ml.get;
    let lotes = 0;
    ml.get = async (caminho, ...resto) => {
      if (caminho === "/items/bulk" && ++lotes === 1) await B.pedirDesligamento({ agora: sp("2026-12-23") });
      return lerDeVerdade(caminho, ...resto);
    };
    const r3 = await volta(ml, li, sp("2026-12-23"));
    conferir("desligar no meio: a rodada para no lote seguinte", [r3.ml?.parou, prazos(ml).filter((dias) => dias === 13).length, bloqueios(li)], ["desligado", 20, [false, false]]);
    await volta(ml, li, sp("2026-12-23", "12:05"));
    conferir("a volta seguinte tira o prazo dos 20 ja trocados", [prazos(ml).filter(Boolean).length, Boolean((await B.lerFerias()).encerradoEm)], [0, true]);

    // Saida com falha: nao encerra, e avisa depois de uma hora com os pendentes.
    await limpar();
    ml = novoML();
    li = novaLI();
    await agendar();
    await volta(ml, li, sp("2026-12-23"));
    await B.pedirDesligamento({ agora: sp("2026-12-24") });
    li.falhas = { "PUT /produto_preco/71": 500 };
    await volta(ml, li, sp("2026-12-24", "12:00"));
    f = await B.lerFerias();
    conferir("saida com falha: nao encerra", [Boolean(f.encerradoEm), f.resumoDaSaida ?? null], [false, null]);
    await volta(ml, li, sp("2026-12-24", "13:05"));
    f = await B.lerFerias();
    conferir("uma hora depois: resumo com o pendente", [Boolean(f.encerradoEm), f.resumoDaSaida.dia, f.resumoDaSaida.anuncios, f.resumoDaSaida.produtos, f.resumoDaSaida.pendentes], [false, "2026-12-24", 2, 1, 1]);
    li.falhas = {};
    await volta(ml, li, sp("2026-12-24", "13:10"));
    f = await B.lerFerias();
    conferir("quando a loja aceita, encerra", [Boolean(f.encerradoEm), f.resumoDaSaida.pendentes, f.resumoDaSaida.produtos], [true, 0, 2]);

    // Erro inesperado nunca derruba o worker.
    await limpar();
    await agendar();
    const quebrado = { usuarioId: async () => { throw new Error("caiu"); }, get: async () => { throw new Error("caiu"); }, exigirEscrita() {} };
    const r4 = await rodarFerias({ ml: quebrado, li: novaLI(), agora: sp("2026-12-23"), pausaMs: 0 });
    conferir("cliente que lanca: a rotina devolve o erro sem lancar", [r4.ok, r4.motivo, typeof r4.erro], [false, "erro", "string"]);
    await B.cancelarFerias();
    await limpar();
  }
  // ---- Tarefa 6: avisos no Telegram ----
  {
    const B = await import("../src/lib/ferias/banco.js");
    const { avisosDasFerias } = await import("../src/lib/ferias/avisos.js");
    const { mensagemDoAviso } = await import("../src/lib/telegram/texto.js");
    const T = await import("../src/lib/telegram/avisos.js");
    const { TIPOS_DE_AVISO, ROTULO_DO_AVISO } = await import("../src/lib/telegram/avisosTipos.js");
    const agendarCom = async (ml) => {
      await B.cancelarFerias();
      await limpar();
      return B.agendarFerias({ ultimoDiaDePostagem: "2026-12-22", volta: "2027-01-05", ml, li: true }, { agora: sp("2026-12-06") });
    };
    const chaves = async (agora) => (await avisosDasFerias({ agora })).map((aviso) => aviso.chave);
    const linhas = (dados) => mensagemDoAviso("ferias", dados).texto.split("\n");

    conferir("tipo e rotulo", [TIPOS_DE_AVISO.includes("ferias"), ROTULO_DO_AVISO.ferias], [true, "Férias da loja"]);
    conferir("caminho dos avisos", [T.caminhoDoAviso("ferias-rodada:2026-12-22:1"), T.caminhoDoAviso("ferias-venda:abc:1")], ["/canais-de-venda/ferias", "/pedidos/abc"]);
    await B.cancelarFerias();
    conferir("sem ferias nao ha aviso", await chaves(sp("2026-12-22")), []);

    // Prazo pelo Rise: o resumo da rodada, uma chave por dia, e nunca o lembrete do modo ferias.
    await agendarCom("prazo");
    conferir("prazo: sem rodada ainda nao avisa, nem as 18h", await chaves(sp("2026-12-22", "18:30")), []);
    await B.gravarFerias({ ligadoEm: new Date(sp("2026-12-22", "00:05")).toISOString(), mlConferidoEm: "x", prazoDaUltimaRodada: 14, resumoDaRodada: { dia: "2026-12-22", dias: 14, comPrazo: 2, falhas: 1 } });
    conferir("a rodada espera a 1a volta da Loja Integrada", await chaves(sp("2026-12-22", "00:10")), []);
    await prisma.feriasDoAnuncioML.create({ data: { itemId: "ZZ-FER-A", titulo: "Módulo Relé ZZ", erro: "recusou", tentativas: 1 } });
    await B.gravarFerias({ liConferidaEm: "x", resumoDaLI: { dia: "2026-12-22", bloqueados: 3, falhas: 0 } });
    const rodada = await avisosDasFerias({ agora: sp("2026-12-22", "00:20") });
    conferir("resumo da rodada", [rodada.map((aviso) => aviso.chave), rodada[0]?.dados.dias, rodada[0]?.dados.comPrazo, rodada[0]?.dados.falhasML, rodada[0]?.dados.bloqueados, rodada[0]?.dados.titulos], [["ferias-rodada:2026-12-22"], 14, 2, 1, 3, ["Módulo Relé ZZ"]]);
    conferir("texto da rodada", linhas(rodada[0].dados), ["Férias da loja: prazo de 14 dias no Mercado Livre", "2 anúncios com o prazo · 1 falha", "Loja Integrada: 3 produtos sem compra", "Falhou: Módulo Relé ZZ"]);
    conferir("pelo calculo do Telegram", (await T.avisosDevidos("ferias", { agora: sp("2026-12-22", "00:20") })).map((aviso) => aviso.chave), ["ferias-rodada:2026-12-22"]);
    await B.gravarFerias({ prazoDaUltimaRodada: 13, resumoDaRodada: { dia: "2026-12-23", dias: 13, comPrazo: 3, falhas: 0 } });
    conferir("dia seguinte: outra chave", await chaves(sp("2026-12-23", "00:20")), ["ferias-rodada:2026-12-23"]);
    conferir("rodada sem falha: 3 linhas", linhas((await avisosDasFerias({ agora: sp("2026-12-23", "00:20") }))[0].dados).length, 3);

    // A 1a venda do ML depois de ligar: uma so, a mais antiga.
    const venda = (numero, quando, extra = {}) =>
      prisma.pedidoDeVenda.create({
        data: { origem: "MERCADO_LIVRE", canal: "MERCADO_LIVRE", idExterno: numero, numero, dataDaVenda: new Date(quando), atualizadoNaOrigemEm: new Date(quando), statusDaOrigem: "paid", status: "PAGO", enderecoDeEntrega: {}, pagamento: [], envio: {}, historico: [], totalProdutos: 10, desconto: 0, freteCobrado: 0, total: 10, nomeDoComprador: "ZZ FER Cliente", ...extra },
      });
    await venda("ZZ-FER-V0", sp("2026-12-21", "23:00"));
    const v1 = await venda("ZZ-FER-V1", sp("2026-12-23", "09:00"));
    await venda("ZZ-FER-V2", sp("2026-12-23", "10:00"));
    await venda("ZZ-FER-V3", sp("2026-12-23", "08:00"), { origem: "LOJA_INTEGRADA", canal: "LOJA_INTEGRADA" });
    const comVenda = await avisosDasFerias({ agora: sp("2026-12-23", "11:00") });
    conferir("1a venda do ML nas ferias", [comVenda.map((aviso) => aviso.chave), comVenda[1]?.dados.numero, comVenda[1]?.dados.dias], [["ferias-rodada:2026-12-23", `ferias-venda:${v1.id}`], "ZZ-FER-V1", 13]);
    conferir("texto da venda", linhas(comVenda[1].dados), ["Venda no Mercado Livre durante as férias", "Pedido ZZ-FER-V1 · prazo de 13 dias no anúncio"]);
    await prisma.pedidoDeVenda.deleteMany({ where: { idExterno: { startsWith: "ZZ-FER-" } } });

    // A saida: pendente e depois ok sao dois avisos (o resumo e gravado duas vezes).
    await B.pedirDesligamento({ agora: sp("2026-12-24") });
    await B.gravarFerias({ resumoDaSaida: { dia: "2026-12-24", anuncios: 2, produtos: 1, pendentes: 1 } });
    const presa = await avisosDasFerias({ agora: sp("2026-12-24", "13:10") });
    conferir("saida presa", presa.map((aviso) => aviso.chave), ["ferias-saida:2026-12-24:pendente"]);
    conferir("texto da saida presa", linhas(presa[0].dados), ["Férias da loja: a volta ficou presa", "2 anúncios sem o prazo · 1 produto liberado", "1 ainda por desfazer: o Rise segue tentando"]);
    await B.gravarFerias({ encerradoEm: "x", resumoDaSaida: { dia: "2026-12-24", anuncios: 2, produtos: 2, pendentes: 0 } });
    const fim = await avisosDasFerias({ agora: sp("2026-12-24", "13:20") });
    conferir("saida completa", [fim.map((aviso) => aviso.chave), linhas(fim[0].dados)], [["ferias-saida:2026-12-24:ok"], ["Férias da loja encerradas: tudo de volta", "2 anúncios sem o prazo · 2 produtos liberados"]]);

    // Modo ferias do proprio ML: so lembretes (ligar as 18h do ultimo dia de postagem, desligar as 08h da volta).
    await agendarCom("modoFerias");
    conferir("lembrete de ligar: antes das 18h nao", await chaves(sp("2026-12-22", "17:59")), []);
    const ligar = await avisosDasFerias({ agora: sp("2026-12-22", "18:00") });
    conferir("lembrete de ligar: as 18h", ligar.map((aviso) => aviso.chave), ["ferias-ligar-modo:2026-12-22"]);
    conferir("texto do lembrete de ligar", linhas(ligar[0].dados), ["Férias da loja: ligue o modo férias no Mercado Livre", "Sem postagem de 23/12 a 04/01. O Rise não mexe no prazo dos anúncios."]);
    await B.gravarFerias({ ligadoEm: new Date(sp("2026-12-22", "00:05")).toISOString(), liConferidaEm: "x", resumoDaLI: { dia: "2026-12-22", bloqueados: 3, falhas: 0 } });
    const soLI = await avisosDasFerias({ agora: sp("2026-12-23", "09:00") });
    conferir("modo ferias: a rodada so fala da Loja Integrada", [soLI.map((aviso) => aviso.chave), linhas(soLI[0].dados)], [["ferias-rodada:2026-12-22", "ferias-ligar-modo:2026-12-22"], ["Férias da loja ligadas", "Loja Integrada: 3 produtos sem compra"]]);
    conferir("lembrete de desligar: antes das 08h nao", (await chaves(sp("2027-01-05", "07:59"))).includes("ferias-desligar-modo:2027-01-05"), false);
    const desligar = (await avisosDasFerias({ agora: sp("2027-01-05", "08:00") })).find((aviso) => aviso.chave === "ferias-desligar-modo:2027-01-05");
    conferir("lembrete de desligar: as 08h da volta", linhas(desligar?.dados ?? {}), ["Férias da loja: desligue o modo férias no Mercado Livre", "A loja voltou hoje."]);
    for (const aviso of [...rodada, ...comVenda, ...presa, ...fim, ...ligar, ...soLI]) {
      if (linhas(aviso.dados).length > 4) conferir(`no maximo 4 linhas: ${aviso.chave}`, linhas(aviso.dados).length, 4);
    }
    await B.cancelarFerias();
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

    await B.cancelarFerias();
    await limpar();
    const vazio = await L.resumoDasFerias({ agora: sp("2026-12-07") });
    conferir("resumo sem ferias", [vazio.ferias, vazio.estado, vazio.prazoDeHoje, vazio.ml, vazio.li], [null, "nenhuma", 0, { total: 0, comPrazo: 0, falhas: 0 }, { total: 0, bloqueados: 0, falhas: 0 }]);

    await B.agendarFerias({ ultimoDiaDePostagem: "2026-12-22", volta: "2027-01-05", ml: "prazo", li: true }, { agora: sp("2026-12-06") });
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
    conferir("resumo ligado", [resumo.estado, resumo.prazoDeHoje, resumo.ml, resumo.li], ["ligada", 13, { total: 3, comPrazo: 2, falhas: 1 }, { total: 3, bloqueados: 1, falhas: 1 }]);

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
      await B.cancelarFerias();
      await limpar();
    }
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
