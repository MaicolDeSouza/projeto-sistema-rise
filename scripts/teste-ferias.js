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
} finally {
  await limpar();
  await devolverFerias();
  await prisma.$disconnect();
}

console.log(falhas ? `\n${falhas} FALHA(S)` : "\ntudo certo");
process.exit(falhas ? 1 : 0);
