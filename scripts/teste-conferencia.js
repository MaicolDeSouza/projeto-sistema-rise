import "dotenv/config";

/**
 * Testes da conferencia de vendas, entrega 1 (spec 2026-12-05-conferencia-de-vendas-design.md): tabelas, regras puras,
 * bipe, OK, desfazer e reabrir no banco, e o corte pelo acesso. Postgres local, SEM rede.
 *
 *   npm run teste:conferencia
 *   npm run teste:conferencia -- --manter (deixa as vendas e os saquinhos ZZ-CONF-* para conferir a tela)
 *
 * So escreve produtos ZZ-CONF-* (com os lotes e saquinhos deles) e vendas ZZ-CONF-*, apagados no comeco e no fim.
 */

const { register } = await import("node:module");
const { pathToFileURL } = await import("node:url");
register(new URL("./resolver-alias.js", import.meta.url), pathToFileURL("./"));

const manter = process.argv.includes("--manter");

const { prisma } = await import("../src/lib/db.js");
const { RECURSOS } = await import("../src/lib/acessos/recursos.js");

let falhas = 0;
function conferir(nome, obtido, esperado) {
  const ok = JSON.stringify(obtido) === JSON.stringify(esperado);
  if (!ok) falhas++;
  console.log(`${ok ? "ok   " : "FALHA"} ${nome}${ok ? "" : ` -> obtido ${JSON.stringify(obtido)}, esperado ${JSON.stringify(esperado)}`}`);
}

const ZZ = { sku: { startsWith: "ZZ-CONF-" } };

async function limpar() {
  // A etiqueta do ML impressa direto: os trabalhos de impressao das vendas do teste (pedidos por "zz-conf-*").
  await prisma.trabalhoDeImpressao.deleteMany({ where: { pedidoPor: { startsWith: "zz-conf" } } });
  await prisma.envio.deleteMany({ where: { numero: { gte: 99_700_001, lt: 99_700_200 } } });
  // Os envios que o rascunho do frete cria levam o proximo numero da fila: saem pelo pedido (a chave estrangeira so solta o vinculo).
  await prisma.envio.deleteMany({ where: { pedidoDeVenda: { numero: { startsWith: "ZZ-CONF-" } } } });
  await prisma.pedidoDeVenda.deleteMany({ where: { numero: { startsWith: "ZZ-CONF-" } } });
  // A releitura (Buscar nota) troca o numero pelo da origem: as vendas do teste se reconhecem pelo id.
  await prisma.pedidoDeVenda.deleteMany({ where: { OR: [{ origem: "BLING", idExterno: { startsWith: "3000000" } }, { origem: "MERCADO_LIVRE", idExterno: { startsWith: "2000099" } }] } });
  await prisma.caixaDeEnvio.deleteMany({ where: { nome: { contains: "ZZ-CONF" } } });
  await prisma.consumoDeInsumo.deleteMany({ where: { sku: { startsWith: "ZZ-CONF-" } } });
  await prisma.produtoComponente.deleteMany({ where: { kit: ZZ } });
  await prisma.produto.deleteMany({ where: ZZ });
}

try {
  await limpar();

  // -------------------------------------------------------------------------
  // Banco: tabelas
  // -------------------------------------------------------------------------
  console.log("\nBanco: tabelas");
  {
    conferir("tabela da conferência existe", typeof prisma.conferenciaDeVenda?.findMany, "function");
    conferir("tabela das linhas existe", typeof prisma.linhaDaConferencia?.findMany, "function");
    const colunas = await prisma.$queryRaw`SELECT column_name FROM information_schema.columns WHERE table_name = 'Saquinho' AND column_name IN ('linhaDaConferenciaId','saiuEm','saiuPor') ORDER BY 1`;
    conferir("saquinho ganhou a marca", colunas.map((c) => c.column_name), ["linhaDaConferenciaId", "saiuEm", "saiuPor"]);
    conferir("ação de acesso nova", RECURSOS.some((r) => r.id === "acao.pedidos.conferir"), true);
  }

  // -------------------------------------------------------------------------
  // Regras (modulo puro, src/lib/conferencia/regras.js)
  // -------------------------------------------------------------------------
  console.log("\nRegras");
  {
    const { tipoDoBipe, situacaoDaLinha, faltaNaLinha, resumoDaConferencia, podeConferir, sincronizarLinhas, RECUSAS } = await import("../src/lib/conferencia/regras.js");
    conferir("PV do leitor", tipoDoBipe("PV311"), { tipo: "venda", numeroDaVenda: 311 });
    conferir("pv minúsculo com espaço", tipoDoBipe(" pv 311 "), { tipo: "venda", numeroDaVenda: 311 });
    conferir("número digitado", tipoDoBipe("311"), { tipo: "venda", numeroDaVenda: 311 });
    conferir("etiqueta normal", tipoDoBipe("100101_20-3-1"), { tipo: "etiqueta", texto: "100101_20-3-1" });
    conferir("etiqueta compacta (16 dígitos)", tipoDoBipe("1001010200030001").tipo, "etiqueta");
    conferir("etiqueta interna", tipoDoBipe("S12").tipo, "etiqueta");
    conferir("vazio", tipoDoBipe("  "), null);
    conferir("linha 20+10 de 30", situacaoDaLinha({ pedida: 30, bipada: 30, aceita: 0 }), "completa");
    conferir("linha 20 de 30", [situacaoDaLinha({ pedida: 30, bipada: 20, aceita: 0 }), faltaNaLinha({ pedida: 30, bipada: 20, aceita: 0 })], ["pendente", 10]);
    conferir("OK completa", situacaoDaLinha({ pedida: 30, bipada: 25, aceita: 5 }), "completa");
    conferir("serviço nasce resolvido", situacaoDaLinha({ pedida: 1, bipada: 0, aceita: 0, servico: true }), "completa");
    conferir("serviço não falta", faltaNaLinha({ pedida: 1, bipada: 0, aceita: 0, servico: true }), 0);
    conferir("resumo", resumoDaConferencia([{ pedida: 2, bipada: 2, aceita: 0 }, { pedida: 1, bipada: 0, aceita: 0 }, { pedida: 1, bipada: 0, aceita: 0, servico: true }]), { completas: 2, total: 3, concluida: false });
    conferir("resumo sem linhas não conclui", resumoDaConferencia([]).concluida, false);
    conferir("cancelada só lê", podeConferir("CANCELADO"), { pode: false, motivo: "Venda cancelada." });
    conferir("aguardando peças confere", podeConferir("AGUARDANDO_PECAS"), { pode: true, motivo: null });
    conferir("paga confere", podeConferir("PAGO").pode, true);
    conferir("enviada só lê", podeConferir("ENTREGUE").motivo, "Venda já enviada.");
    conferir("devolvida e sem pagamento", [podeConferir("DEVOLVIDO").motivo, podeConferir("AGUARDANDO_PAGAMENTO").motivo], ["Venda devolvida.", "Venda aguardando pagamento."]);
    conferir("recusas", [RECUSAS.foraDaVenda("100102"), RECUSAS.maisQueFalta(20, 5), RECUSAS.outraVenda(287)], ["A etiqueta é de 100102, que não está nesta venda.", "Saquinho de 20 un., faltam 5 nesta linha.", "Este saquinho já saiu na venda 287."]);
    conferir("venda que mudou", sincronizarLinhas(
      [{ id: "a", chave: "p1", pedida: 30, bipada: 20, aceita: 0 }, { id: "b", chave: "p2", pedida: 5, bipada: 0, aceita: 0 }, { id: "c", chave: "p3", pedida: 4, bipada: 4, aceita: 0 }],
      [{ produtoId: "p1", codigo: "100101", titulo: "X", quantidade: 10, servico: false }, { produtoId: "p3", codigo: "100103", titulo: "Z", quantidade: 6, servico: false }, { produtoId: "p4", codigo: "100104", titulo: "W", quantidade: 1, servico: false }],
    ), { criar: [{ chave: "p4", produtoId: "p4", codigo: "100104", titulo: "W", pedida: 1, servico: false }], atualizar: [{ id: "a", pedida: 10, zerar: true }, { id: "c", pedida: 6, zerar: false }], apagar: ["b"] });
    conferir("item fora do Rise tem chave própria", sincronizarLinhas([], [{ produtoId: null, codigo: "MLB1", titulo: "Cabo", quantidade: 2, servico: false }]).criar[0].chave, "fora:MLB1|Cabo");
    conferir("nada mudou", sincronizarLinhas([{ id: "a", chave: "p1", pedida: 3, bipada: 1, aceita: 0 }], [{ produtoId: "p1", codigo: "1", titulo: "X", quantidade: 3, servico: false }]), { criar: [], atualizar: [], apagar: [] });
  }

  // -------------------------------------------------------------------------
  // Banco (src/lib/conferencia/banco.js)
  // -------------------------------------------------------------------------
  console.log("\nBanco");
  {
    const { abrirConferencia, bipar, aceitarLinha, desfazerLinha, reabrirConferencia } = await import("../src/lib/conferencia/banco.js");
    const { criarLoteManual } = await import("../src/lib/etiquetas/lotes.js");
    const { criarSaquinhos, cancelarSaquinhos } = await import("../src/lib/etiquetas/saquinhos.js");

    const produto = (sku, dados = {}) => prisma.produto.create({ data: { sku, tituloBase: `PRODUTO ${sku}`, conferido: true, ativo: true, estoque: 0, ...dados } });
    let seq = 0;
    const venda = (numero, itens, { status = "EM_SEPARACAO", origem = "LOJA_INTEGRADA" } = {}) => {
      seq += 1;
      return prisma.pedidoDeVenda.create({
        data: {
          canal: origem, origem, idExterno: `${numero}-${seq}`, numero, dataDaVenda: new Date(), atualizadoNaOrigemEm: new Date(), enderecoDeEntrega: {}, status,
          statusDaOrigem: "zz", pagamento: [], envio: {}, totalProdutos: 0, desconto: 0, freteCobrado: 0, total: 0, historico: [], nomeDoComprador: "ZZ Conf",
          itens: { create: itens.map(([p, quantidade], ordem) => ({ ordem, produtoId: p.id, titulo: p.tituloBase, quantidade, precoUnitario: 0, desconto: 0, total: 0 })) },
        },
        include: { itens: true },
      });
    };
    const saquinhos = async (p, linhas) => {
      const { lote } = await criarLoteManual(p.id, { quantidade: 500 });
      return (await criarSaquinhos(lote.id, linhas, { criadoPor: "zz" })).saquinhos;
    };

    const A = await produto("ZZ-CONF-A");
    const B = await produto("ZZ-CONF-B");
    const P1 = await produto("ZZ-CONF-P1");
    const P2 = await produto("ZZ-CONF-P2");
    const K = await produto("ZZ-CONF-K", { tipo: "COMPOSICAO" });
    await prisma.produtoComponente.createMany({ data: [{ kitId: K.id, componenteId: P1.id, quantidade: 2 }, { kitId: K.id, componenteId: P2.id, quantidade: 1, ordem: 1 }] });
    const S = await produto("ZZ-CONF-S", { servico: true });
    const [s20, s10, s20b, sCancelado, s5, sLetra] = await saquinhos(A, [{ unidades: 20, quantos: 1 }, { unidades: 10, quantos: 1 }, { unidades: 20, quantos: 1 }, { unidades: 5, quantos: 3 }]).then((l) => {
      // `criarSaquinhos` numera do maior para o menor: escolher pelas unidades, nunca pela posicao.
      const de = (unidades) => l.filter((saquinho) => saquinho.unidades === unidades);
      return [de(20)[0], de(10)[0], de(20)[1], de(5)[0], de(5)[1], de(5)[2]];
    });
    await cancelarSaquinhos([sCancelado.id]);
    const [sOutro] = await saquinhos(B, [{ unidades: 5, quantos: 1 }]);

    const v1 = await venda("ZZ-CONF-V1", [[A, 30]]);
    const v2 = await venda("ZZ-CONF-V2", [[A, 30]]);
    const v3 = await venda("ZZ-CONF-V3", [[A, 5]]);
    const v4 = await venda("ZZ-CONF-V4", [[A, 10]]);
    const v5 = await venda("ZZ-CONF-V5", [[A, 10]]);
    const v6 = await venda("ZZ-CONF-V6", [[A, 30]]);
    const vCancelada = await venda("ZZ-CONF-VC", [[A, 1]], { status: "CANCELADO" });
    await venda("ZZ-CONF-DUP", [[A, 1]]);
    await venda("ZZ-CONF-DUP", [[A, 1]], { origem: "MERCADO_LIVRE" });
    const vKit = await venda("ZZ-CONF-VK", [[K, 1]]);
    const vServico = await venda("ZZ-CONF-VS", [[S, 1], [A, 1]]);

    // O criterio de pronto da spec: 30 pecas fecham com um saquinho de 20 e um de 10.
    const aberta = await abrirConferencia(`PV${v1.numeroDaVenda}`, { login: "zz" });
    conferir("abre pela folha", [aberta.ok, aberta.conferencia.linhas[0].pedida, aberta.conferencia.linhas[0].situacao], [true, 30, "pendente"]);
    conferir("o retrato traz o total da venda (a confirmação do Gerar NF)", aberta.conferencia.total, 0);
    const b1 = await bipar(aberta.conferencia.id, s20.codigo, { login: "zz" });
    conferir("saquinho de 20", [b1.ok, b1.som, b1.conferencia.linhas[0].bipada], [true, "certo", 20]);
    const b2 = await bipar(aberta.conferencia.id, s10.codigoDeBarras, { login: "zz" });
    conferir("saquinho de 10 fecha", [b2.som, b2.conferencia.situacao, b2.conferencia.linhas[0].situacao, b2.conferencia.concluidaPor], ["concluida", "CONCLUIDA", "completa", "zz"]);
    conferir("os saquinhos da linha", b2.conferencia.linhas[0].saquinhos, [s20.codigo, s10.codigo]);
    conferir("quem bipou", (await prisma.saquinho.findUnique({ where: { id: s20.id } })).saiuPor, "zz");
    conferir("o mesmo de novo", (await bipar(aberta.conferencia.id, s10.codigo, { login: "zz" })).erro, "Este saquinho já foi bipado nesta venda.");
    const c2 = (await abrirConferencia(`PV${v2.numeroDaVenda}`, { login: "zz" })).conferencia;
    conferir("saquinho de outra venda", (await bipar(c2.id, s20.codigo, { login: "zz" })).erro, `Este saquinho já saiu na venda ${v1.numeroDaVenda}.`);
    conferir("produto fora da venda", (await bipar(c2.id, sOutro.codigo, { login: "zz" })).erro, "A etiqueta é de ZZ-CONF-B, que não está nesta venda.");
    conferir("cancelado", (await bipar(c2.id, sCancelado.codigo, { login: "zz" })).erro, "Saquinho cancelado.");
    conferir("não é etiqueta", (await bipar(c2.id, "ABC", { login: "zz" })).erro, "Código que não é etiqueta do Rise.");
    conferir("etiqueta que não existe", (await bipar(c2.id, "ZZ-CONF-A_5-999-1", { login: "zz" })).erro, "Código que não é etiqueta do Rise.");
    const c3 = (await abrirConferencia(`PV${v3.numeroDaVenda}`, { login: "zz" })).conferencia;
    const recusa = await bipar(c3.id, s20b.codigo, { login: "zz" });
    conferir("mais que falta", [recusa.erro, recusa.conferencia.linhas[0].bipada], ["Saquinho de 20 un., faltam 5 nesta linha.", 0]);
    conferir("recusa não grava", (await prisma.linhaDaConferencia.findFirst({ where: { conferenciaId: c3.id } })).bipada, 0);
    const c4 = (await abrirConferencia("ZZ-CONF-V4", { login: "zz" })).conferencia;
    conferir("abre pelo número do canal", c4.numeroDaVenda, v4.numeroDaVenda);
    conferir("caixa diferente acha", (await bipar(c4.id, ` ${sLetra.codigo.toLowerCase()} `, { login: "zz" })).ok, true);
    // Dois bipes do mesmo saquinho ao mesmo tempo: um conta.
    const c5 = (await abrirConferencia(`PV${v5.numeroDaVenda}`, { login: "zz" })).conferencia;
    const corrida = await Promise.all([bipar(c5.id, s5.codigo, { login: "a" }), bipar(c5.id, s5.codigo, { login: "b" })]);
    conferir("corrida", corrida.map((r) => r.ok).sort(), [false, true]);
    conferir("corrida não soma duas vezes", (await prisma.linhaDaConferencia.findFirst({ where: { conferenciaId: c5.id } })).bipada, 5);
    // OK, Desfazer e Reabrir.
    const ok3 = await aceitarLinha(c3.linhas[0].id, { login: "zz" });
    conferir("OK aceita o que falta", [ok3.conferencia.linhas[0].aceita, ok3.conferencia.linhas[0].aceitaPor, ok3.conferencia.situacao], [5, "zz", "CONCLUIDA"]);
    conferir("OK em linha completa recusa", (await aceitarLinha(c3.linhas[0].id, { login: "zz" })).erro, "Esta linha já está completa.");
    const desfeita = await desfazerLinha(aberta.conferencia.linhas[0].id, { login: "zz" });
    conferir("desfazer zera e libera", [desfeita.conferencia.linhas[0].bipada, desfeita.conferencia.situacao, (await prisma.saquinho.findUnique({ where: { id: s20.id } })).linhaDaConferenciaId], [0, "ABERTA", null]);
    conferir("liberado entra em outra venda", (await bipar(c2.id, s20.codigo, { login: "zz" })).ok, true);
    await desfazerLinha(c2.linhas[0].id, { login: "zz" });
    conferir("fechar e abrir de novo continua", (await abrirConferencia(String(v5.numeroDaVenda), { login: "zz" })).conferencia.linhas[0].bipada, 5);
    const reaberta = await reabrirConferencia(c3.id, { login: "zz" });
    conferir("reabrir volta tudo", [reaberta.conferencia.situacao, reaberta.conferencia.linhas.every((l) => l.bipada === 0 && l.aceita === 0 && l.aceitaPor === null)], ["ABERTA", true]);
    const cancelada = await abrirConferencia(`PV${vCancelada.numeroDaVenda}`, { login: "zz" });
    conferir("cancelada só lê", [cancelada.conferencia.somenteLeitura, cancelada.conferencia.motivo, cancelada.conferencia.linhas.length], [true, "Venda cancelada.", 1]);
    conferir("cancelada não grava", await prisma.conferenciaDeVenda.count({ where: { pedidoId: vCancelada.id } }), 0);
    await prisma.pedidoDeVenda.update({ where: { id: v5.id }, data: { status: "ENVIADO" } });
    conferir("enviada recusa o bipe", (await bipar(c5.id, sLetra.codigo, { login: "zz" })).erro, "Venda já enviada.");
    conferir("número do canal em dois canais", (await abrirConferencia("ZZ-CONF-DUP", { login: "zz" })).erro, "Há mais de uma venda com o número ZZ-CONF-DUP. Bipe a folha.");
    conferir("venda que não existe", (await abrirConferencia("PV999999999", { login: "zz" })).erro, "Venda 999999999 não encontrada.");
    conferir("kit sai peça a peça", (await abrirConferencia(`PV${vKit.numeroDaVenda}`, { login: "zz" })).conferencia.linhas.map((l) => [l.codigo, l.pedida]), [["ZZ-CONF-P1", 2], ["ZZ-CONF-P2", 1]]);
    const comServico = (await abrirConferencia(`PV${vServico.numeroDaVenda}`, { login: "zz" })).conferencia;
    conferir("serviço nasce resolvido", [comServico.linhas.find((l) => l.servico)?.situacao, comServico.resumo], ["completa", { completas: 1, total: 2, concluida: false }]);
    // A venda mudou depois de aberta: item de 30 virou 10 -> a linha zera e libera.
    const c6 = (await abrirConferencia(`PV${v6.numeroDaVenda}`, { login: "zz" })).conferencia;
    await bipar(c6.id, s20.codigo, { login: "zz" });
    await prisma.itemDoPedidoDeVenda.update({ where: { id: v6.itens[0].id }, data: { quantidade: 10 } });
    const mudou = await abrirConferencia(`PV${v6.numeroDaVenda}`, { login: "zz" });
    conferir("venda que mudou", [mudou.conferencia.linhas[0].pedida, mudou.conferencia.linhas[0].bipada, mudou.conferencia.situacao], [10, 0, "ABERTA"]);
    conferir("venda que mudou libera o saquinho", (await prisma.saquinho.findUnique({ where: { id: s20.id } })).linhaDaConferenciaId, null);
  }

  // -------------------------------------------------------------------------
  // Embalagem (entrega 2): sugestao pelo canal, escolha, troca, Desfazer e a baixa do insumo uma vez por venda
  // -------------------------------------------------------------------------
  console.log("\nEmbalagem");
  {
    const { tiposDoCanal, lerPeso } = await import("../src/lib/conferencia/embalagem.js");
    conferir("ML leva saquinho", tiposDoCanal("MERCADO_LIVRE"), ["CAIXA", "SAQUINHO"]);
    conferir("Bling e LI só caixa", [tiposDoCanal("BLING"), tiposDoCanal("LOJA_INTEGRADA")], [["CAIXA"], ["CAIXA"]]);
    conferir("peso com vírgula", lerPeso("0,35"), 0.35);
    conferir("peso zero e acima de 30", [lerPeso("0"), lerPeso("31"), lerPeso("abc")], [null, null, null]);

    const { abrirConferencia, aceitarLinha, desfazerLinha, reabrirConferencia, escolherEmbalagem, tirarEmbalagem } = await import("../src/lib/conferencia/banco.js");
    const { aoComprarEtiqueta } = await import("../src/lib/insumos/gatilhos.js");

    // As medidas sao grandes de proposito: nenhuma caixa de verdade do banco (a maior e 19x12x12) cabe o produto.
    const produto = (sku, dados = {}) => prisma.produto.create({ data: { sku, tituloBase: `PRODUTO ${sku}`, conferido: true, ativo: true, estoque: 0, ...dados } });
    const grande = { pesoKg: 1, comprimentoCm: 50, larguraCm: 40, alturaCm: 30 };
    const G = await produto("ZZ-CONF-G", grande);
    const SM = await produto("ZZ-CONF-SM");
    const insumo = (sku) => produto(sku, { insumo: true, insumoTipo: "CAIXA_DE_ENVIO", insumoDesde: new Date(), estoque: 10 });
    const [insA, insB, insS] = [await insumo("ZZ-CONF-INS-A"), await insumo("ZZ-CONF-INS-B"), await insumo("ZZ-CONF-INS-S")];
    const embalagem = (numero, nome, medidas, dados = {}) =>
      prisma.caixaDeEnvio.create({ data: { numero, nome, pesoVazioKg: 0.2, ...medidas, ...dados } });
    const cxA = await embalagem(981, "CX ZZ-CONF A", { comprimentoCm: 70, larguraCm: 60, alturaCm: 50 }, { insumoId: insA.id });
    const cxB = await embalagem(982, "CX ZZ-CONF B", { comprimentoCm: 80, larguraCm: 70, alturaCm: 60 }, { insumoId: insB.id });
    const sq = await embalagem(983, "SQ ZZ-CONF S", { comprimentoCm: 65, larguraCm: 55, alturaCm: 45 }, { tipo: "SAQUINHO", insumoId: insS.id, pesoVazioKg: 0.01 });
    const saldo = async (p) => (await prisma.produto.findUnique({ where: { id: p.id } })).estoque;
    const saldos = async () => [await saldo(insA), await saldo(insB), await saldo(insS)];

    let n = 0;
    const venda = (numero, itens, { origem = "LOJA_INTEGRADA", status = "EM_SEPARACAO" } = {}) => {
      n += 1;
      return prisma.pedidoDeVenda.create({
        data: {
          canal: origem, origem, idExterno: `${numero}-e${n}`, numero, dataDaVenda: new Date(), atualizadoNaOrigemEm: new Date(), enderecoDeEntrega: {}, status,
          statusDaOrigem: "zz", pagamento: [], envio: {}, totalProdutos: 0, desconto: 0, freteCobrado: 0, total: 0, historico: [], nomeDoComprador: "ZZ Conf",
          itens: { create: itens.map(([p, quantidade], ordem) => ({ ordem, produtoId: p.id, titulo: p.tituloBase, quantidade, precoUnitario: 0, desconto: 0, total: 0 })) },
        },
        include: { itens: true },
      });
    };
    // Abre e da OK em tudo: a conferencia fica concluida (tudo verde) sem saquinho.
    const conferida = async (v) => {
      let c = (await abrirConferencia(`PV${v.numeroDaVenda}`, { login: "zz" })).conferencia;
      for (const linha of c.linhas) c = (await aceitarLinha(linha.id, { login: "zz" })).conferencia;
      return c;
    };

    const vML = await venda("ZZ-CONF-EML", [[G, 1]], { origem: "MERCADO_LIVRE" });
    const vLI = await venda("ZZ-CONF-ELI", [[G, 1]]);
    const vSem = await venda("ZZ-CONF-ESM", [[SM, 1]]);

    const aberta = (await abrirConferencia(`PV${vLI.numeroDaVenda}`, { login: "zz" })).conferencia;
    conferir("aberta não sugere", [aberta.sugestao, aberta.embalagem], [null, null]);
    conferir("aberta recusa embalagem", (await escolherEmbalagem(aberta.id, { embalagemId: cxA.id, pesoKg: 1.5 }, { login: "zz" })).erro, "Confira todos os itens antes.");

    const ml = await conferida(vML);
    conferir("ML sugere o saquinho (o menor que cabe)", ml.sugestao?.embalagemId, sq.id);
    const { lerConfigDeFrete } = await import("../src/lib/frete/configuracao.js");
    const { pesoDoPacote } = await import("../src/lib/frete/regras.js");
    const extra = (await lerConfigDeFrete()).percentualDePesoExtra;
    conferir("peso do pacote", ml.sugestao?.pesoKg, pesoDoPacote({ itens: [{ pesoKg: 1, quantidade: 1 }], caixa: { pesoVazioKg: 0.01 }, percentualDePesoExtra: extra }));
    conferir("ML lista o saquinho", ml.embalagens.some((e) => e.id === sq.id), true);
    const li = await conferida(vLI);
    conferir("LI sugere caixa", li.sugestao?.embalagemId, cxA.id);
    conferir("LI não lista saquinho", li.embalagens.some((e) => e.tipo === "SAQUINHO"), false);
    conferir("LI recusa saquinho", (await escolherEmbalagem(li.id, { embalagemId: sq.id, pesoKg: 1.5 }, { login: "zz" })).erro, "Venda da Loja Integrada vai em caixa de papelão.");
    const sem = await conferida(vSem);
    conferir("sem medida não sugere", [sem.sugestao?.embalagemId, sem.sugestao?.semMedida], [null, [{ produtoId: SM.id, codigo: "ZZ-CONF-SM" }]]);

    conferir("peso inválido recusa", (await escolherEmbalagem(li.id, { embalagemId: cxA.id, pesoKg: 0 }, { login: "zz" })).erro, "Informe o peso do pacote (até 30 kg).");
    const antes = await saldos();
    const escolhida = await escolherEmbalagem(li.id, { embalagemId: cxA.id, pesoKg: 1.55 }, { login: "zz" });
    conferir("escolhe a caixa", [escolhida.ok, escolhida.conferencia.embalagem?.numero, escolhida.conferencia.embalagem?.pesoKg, escolhida.conferencia.embalagem?.por], [true, 981, 1.55, "zz"]);
    conferir("baixa o insumo da caixa", await saldos(), [antes[0] - 1, antes[1], antes[2]]);
    conferir("só o peso não baixa de novo", [(await escolherEmbalagem(li.id, { embalagemId: cxA.id, pesoKg: 1.6 }, { login: "zz" })).conferencia.embalagem?.pesoKg, await saldos()], [1.6, [antes[0] - 1, antes[1], antes[2]]]);
    await escolherEmbalagem(li.id, { embalagemId: cxB.id, pesoKg: 1.6 }, { login: "zz" });
    conferir("trocar devolve a primeira e baixa a outra", await saldos(), [antes[0], antes[1] - 1, antes[2]]);
    await escolherEmbalagem(li.id, { embalagemId: cxA.id, pesoKg: 1.6 }, { login: "zz" });
    conferir("voltar à primeira baixa de novo", await saldos(), [antes[0] - 1, antes[1], antes[2]]);
    const tirada = await tirarEmbalagem(li.id, { login: "zz" });
    conferir("Desfazer a embalagem devolve", [tirada.conferencia.embalagem, await saldos()], [null, antes]);
    await escolherEmbalagem(li.id, { embalagemId: cxA.id, pesoKg: 1.6 }, { login: "zz" });
    const desfeita = await desfazerLinha(li.linhas[0].id, { login: "zz" });
    conferir("Desfazer da linha tira a embalagem e devolve", [desfeita.conferencia.embalagem, await saldos()], [null, antes]);
    await aceitarLinha(li.linhas[0].id, { login: "zz" });
    await escolherEmbalagem(li.id, { embalagemId: cxA.id, pesoKg: 1.6 }, { login: "zz" });
    const reaberta = await reabrirConferencia(li.id, { login: "zz" });
    conferir("Reabrir tira a embalagem e devolve", [reaberta.conferencia.embalagem, await saldos()], [null, antes]);

    // A etiqueta do frete depois da embalagem: a caixa nao sai de novo.
    await aceitarLinha(li.linhas[0].id, { login: "zz" });
    await escolherEmbalagem(li.id, { embalagemId: cxA.id, pesoKg: 1.6 }, { login: "zz" });
    const envio = (pedidoDeVendaId, numero) =>
      prisma.envio.create({ data: { numero, remetente: {}, destinatario: {}, pedidoDeVendaId, caixaDeEnvioId: cxA.id, comprimentoCm: 70, larguraCm: 60, alturaCm: 50, pesoKg: 1.6, valorDeclarado: 10 } });
    const e1 = await envio(vLI.id, 99_700_001);
    await aoComprarEtiqueta(e1);
    conferir("etiqueta da venda embalada não baixa a caixa", [await prisma.consumoDeInsumo.count({ where: { chave: `envio:${e1.id}:caixa` } }), await saldo(insA)], [0, antes[0] - 1]);
    // E o contrario: a etiqueta comprada antes da conferencia ja baixou a caixa.
    const e2 = await envio(vML.id, 99_700_002);
    await aoComprarEtiqueta(e2);
    conferir("etiqueta sem conferência baixa a caixa", await saldo(insA), antes[0] - 2);
    await escolherEmbalagem(ml.id, { embalagemId: cxA.id, pesoKg: 1.6 }, { login: "zz" });
    conferir("embalagem depois da etiqueta não baixa de novo", await saldo(insA), antes[0] - 2);
    await prisma.envio.deleteMany({ where: { numero: { gte: 99_700_001, lt: 99_700_200 } } });
  }

  // -------------------------------------------------------------------------
  // Trava da nota por canal (entrega 3a)
  // -------------------------------------------------------------------------
  console.log("\nTrava da nota");
  {
    const { notaLiberada } = await import("../src/lib/integracoes/config.js");
    const bling = notaLiberada("BLING", { nfe: true, nfeCanais: [] });
    conferir("trava da nota: lista vazia nega todos", [bling.ok, /NFE_EMISSAO_CANAIS/.test(bling.motivo ?? "")], [false, true]);
    const desligada = notaLiberada("BLING", { nfe: false, nfeCanais: ["BLING"] });
    conferir("trava da nota: NFE_EMISSAO false nega mesmo com o canal na lista", [desligada.ok, /NFE_EMISSAO\)/.test(desligada.motivo ?? "")], [false, true]);
    const travas = { nfe: true, nfeCanais: ["BLING"] };
    conferir(
      "trava da nota: BLING na lista libera só o Bling",
      [notaLiberada("BLING", travas).ok, notaLiberada("LOJA_INTEGRADA", travas).ok, notaLiberada("MERCADO_LIVRE", travas).ok],
      [true, false, false],
    );
  }

  // -------------------------------------------------------------------------
  // Passos da venda e "Como vai" (src/lib/conferencia/passos.js, regra pura)
  // -------------------------------------------------------------------------
  console.log("\nPassos da venda");
  {
    const { passosDaVenda, comoVaiSugerido, etiquetaDoML, etapaParada } = await import("../src/lib/conferencia/passos.js");
    const { travasDosPassos } = await import("../src/lib/conferencia/dosPassos.js");
    const LIVRES = { nota: { ok: true }, etiqueta: { ok: true } };
    const negadaDaEtiqueta = { nota: { ok: true }, etiqueta: { ok: false } };
    const pedidoBling = (extra = {}) => ({ origem: "BLING", envio: {}, nf: null, ...extra });
    const conf = (extra = {}) => ({ embalagemId: 1, comoVai: null, ...extra });
    const nota = (status = "autorizada") => ({ numero: "4182", serie: "1", chave: "x", status });
    const passos = (c, p, envio = null, travas = LIVRES) => passosDaVenda({ conferencia: c, pedido: p, envio, travas });
    const estados = (lista) => lista.map((x) => `${x.id}:${x.estado}`);
    const por = (lista, id) => lista.find((x) => x.id === id);
    const agora = new Date();

    let r = passos(conf(), pedidoBling());
    conferir("sem nota: gerarNF aberto, os outros fechados", estados(r), ["gerarNF:aberto", "imprimirNF:fechado", "gerarEtiqueta:fechado", "imprimirEtiqueta:fechado"]);
    conferir("sem nota: motivo dos fechados", r.slice(1).map((x) => x.motivo), Array(3).fill("Gere a nota primeiro."));
    conferir("rótulos", r.map((x) => x.rotulo), ["Gerar NF", "Imprimir NF", "Gerar etiqueta", "Imprimir etiqueta"]);

    r = passos(conf({ embalagemId: null }), pedidoBling());
    conferir("sem embalagem: todos fechados", r.map((x) => x.estado), Array(4).fill("fechado"));
    conferir("sem embalagem: motivo", r.map((x) => x.motivo), Array(4).fill("Escolha a embalagem."));

    r = passos(conf(), pedidoBling({ nf: nota() }));
    conferir("nota autorizada: estados", estados(r), ["gerarNF:feito", "imprimirNF:aberto", "gerarEtiqueta:fechado", "imprimirEtiqueta:fechado"]);
    conferir("nota autorizada: detalhe", por(r, "gerarNF").detalhe, "Nota 4182, série 1");
    conferir("nota autorizada: motivo da etiqueta", por(r, "gerarEtiqueta").motivo, "Imprima a nota primeiro.");
    conferir("emitida_danfe também vale", por(passos(conf(), pedidoBling({ nf: nota("emitida_danfe") })), "gerarNF").estado, "feito");
    conferir("authorized (canal) também vale", por(passos(conf(), pedidoBling({ nf: nota("authorized") })), "gerarNF").estado, "feito");

    r = passos(conf({ notaImpressaEm: agora }), pedidoBling({ nf: nota() }));
    conferir("nota impressa: imprimirNF feito, gerarEtiqueta aberto", [por(r, "imprimirNF").estado, por(r, "gerarEtiqueta").estado, por(r, "imprimirEtiqueta").estado], ["feito", "aberto", "fechado"]);
    conferir("etiqueta fechada pede gerar antes", por(r, "imprimirEtiqueta").motivo, "Gere a etiqueta primeiro.");

    r = passos(conf({ notaImpressaEm: agora }), pedidoBling({ nf: nota() }), { status: "A_POSTAR" });
    conferir("etiqueta comprada A_POSTAR: gerarEtiqueta feito e imprimir aberto", [por(r, "gerarEtiqueta").estado, por(r, "imprimirEtiqueta").estado], ["feito", "aberto"]);
    r = passos(conf({ notaImpressaEm: agora }), pedidoBling({ nf: nota() }), { status: "POSTADO" });
    conferir("etiqueta POSTADO também é comprada", por(r, "gerarEtiqueta").estado, "feito");
    r = passos(conf({ notaImpressaEm: agora, etiquetaImpressaEm: agora }), pedidoBling({ nf: nota() }), { status: "A_POSTAR" });
    conferir("etiqueta impressa: imprimirEtiqueta feito", por(r, "imprimirEtiqueta").estado, "feito");

    r = passos(conf(), pedidoBling({ nf: nota("enviada_aguardando_protocolo") }));
    conferir("aguardando protocolo: gerarNF esperando", [por(r, "gerarNF").estado, por(r, "gerarNF").detalhe], ["esperando", "Aguardando a Sefaz."]);
    conferir("pendente sem emissão do Rise ainda é aberto", por(passos(conf(), pedidoBling({ nf: nota("pendente") })), "gerarNF").estado, "aberto");
    // Ruling R9: a emissao do Rise registrada e o `notaEm`; o `notaEmissaoEm` e so a trava do clique (solta no fim).
    conferir("pendente depois da emissão do Rise é esperando", por(passos(conf({ notaEm: agora }), pedidoBling({ nf: nota("pendente") })), "gerarNF").estado, "esperando");
    conferir("pendente com só a trava do clique é aberto", por(passos(conf({ notaEmissaoEm: agora }), pedidoBling({ nf: nota("pendente") })), "gerarNF").estado, "aberto");

    r = passos(conf({ notaErro: "Rejeição 539: duplicidade" }), pedidoBling({ nf: nota("rejeitada") }));
    conferir("erro da nota: aberto com o erro no detalhe", [por(r, "gerarNF").estado, por(r, "gerarNF").detalhe], ["aberto", "Rejeição 539: duplicidade"]);

    r = passos(conf({ notaIncerta: true }), pedidoBling());
    conferir("nota incerta vence o aberto", [por(r, "gerarNF").estado, por(r, "gerarNF").detalhe], ["incerta", "Não sei se o Bling criou a nota."]);
    conferir("nota incerta no ML: o fallback diz Mercado Livre, não Bling", por(passos(conf({ notaIncerta: true }), { origem: "MERCADO_LIVRE", envio: {}, nf: null }), "gerarNF").detalhe, "Não sei se o Mercado Livre criou a nota.");
    conferir("nota incerta não vence a nota feita", por(passos(conf({ notaIncerta: true }), pedidoBling({ nf: nota() })), "gerarNF").estado, "feito");

    // Revisao final I-1: o "pendente + notaEm" nao esconde a rejeicao, a nota perdida (R10) nem o Verificar.
    const FECHADA = { nota: { ok: false, motivo: "Emissão de nota desligada (NFE_EMISSAO)." }, etiqueta: { ok: true } };
    r = passos(conf({ notaEm: agora, notaErro: "Rejeição 778: Informado NCM inexistente" }), pedidoBling({ nf: nota("pendente") }));
    conferir("I-1: rejeição com a nota de volta a pendente mostra o erro e o retomar", [por(r, "gerarNF").estado, por(r, "gerarNF").detalhe, por(r, "gerarNF").erro], ["aberto", "Rejeição 778: Informado NCM inexistente", "Rejeição 778: Informado NCM inexistente"]);
    r = passos(conf({ notaEm: agora, notaErro: "Rejeição 778: Informado NCM inexistente" }), pedidoBling({ nf: nota("pendente") }), null, FECHADA);
    conferir("I-1: rejeição com a trava fechada: fechado, mas o erro aparece", [por(r, "gerarNF").estado, por(r, "gerarNF").motivo, por(r, "gerarNF").erro], ["fechado", "Emissão de nota desligada (NFE_EMISSAO).", "Rejeição 778: Informado NCM inexistente"]);
    const PERDIDA_TXT = "O Rise já enviou uma nota desta venda e não a acha no Bling. Confira no painel do Bling e use Buscar nota.";
    r = passos(conf({ notaEm: agora, notaIncerta: true, notaErro: PERDIDA_TXT }), pedidoBling({ nf: nota("pendente") }));
    conferir("I-1: nota perdida com o pedido ainda pendente: Verificar com a saída do R10", [por(r, "gerarNF").estado, por(r, "gerarNF").detalhe], ["incerta", PERDIDA_TXT]);
    r = passos(conf({ notaEm: agora, notaErro: PERDIDA_TXT }), pedidoBling({ nf: nota("pendente") }));
    conferir("I-1: nota perdida depois do Verificar: a saída do R10 continua à vista", [por(r, "gerarNF").estado, por(r, "gerarNF").erro], ["aberto", PERDIDA_TXT]);
    r = passos(conf({ notaIncerta: true }), pedidoBling(), null, FECHADA);
    conferir("I-1: incerta com a trava fechada ainda mostra o Verificar", por(r, "gerarNF").estado, "incerta");
    r = passos(conf({ notaEm: agora }), pedidoBling({ nf: nota("pendente") }));
    conferir("I-1: pendente com notaEm sem erro: esperando e com o retomar da mesma nota", [por(r, "gerarNF").estado, por(r, "gerarNF").podeReenviar], ["esperando", true]);
    r = passos(conf({ notaEm: agora }), pedidoBling({ nf: nota("pendente") }), null, FECHADA);
    conferir("I-1: pendente com notaEm e a trava fechada: esperando sem o retomar", [por(r, "gerarNF").estado, por(r, "gerarNF").podeReenviar], ["esperando", undefined]);
    r = passos(conf({ notaEm: agora, notaIncerta: true }), pedidoBling({ nf: nota("enviada_aguardando_protocolo") }));
    conferir("I-1: a Sefaz processando continua na frente", por(r, "gerarNF").estado, "esperando");

    r = passos(conf({ notaImpressaEm: agora, etiquetaManual: { codigo: "AB123" } }), pedidoBling({ nf: nota() }));
    conferir("etiqueta informada à mão: gerarEtiqueta feito e a impressão já feita fora do Rise", [por(r, "gerarEtiqueta").estado, por(r, "gerarEtiqueta").detalhe, por(r, "imprimirEtiqueta").estado, por(r, "imprimirEtiqueta").detalhe], ["feito", "Etiqueta informada à mão", "feito", "Já impressa fora do Rise"]);

    // Motoboy: sem compra de etiqueta; a etiqueta do pacote imprime logo depois da nota.
    r = passos(conf({ comoVai: "MOTOBOY", notaImpressaEm: agora }), pedidoBling({ nf: nota() }));
    conferir("motoboy: sem gerarEtiqueta, imprimirEtiqueta abre", estados(r), ["gerarNF:feito", "imprimirNF:feito", "imprimirEtiqueta:aberto"]);
    r = passos(conf({ comoVai: "MOTOBOY" }), pedidoBling({ nf: nota() }));
    conferir("motoboy: imprimirEtiqueta fechada antes da nota impressa", [por(r, "imprimirEtiqueta").estado, por(r, "imprimirEtiqueta").motivo], ["fechado", "Imprima a nota primeiro."]);
    // Retirada: sem compra de etiqueta; a etiqueta do Rise imprime depois da nota (como o motoboy).
    conferir("retirada: sem gerarEtiqueta, com imprimirEtiqueta", passos(conf({ comoVai: "RETIRADA" }), pedidoBling()).map((x) => x.id), ["gerarNF", "imprimirNF", "imprimirEtiqueta"]);
    r = passos(conf({ comoVai: "RETIRADA", notaImpressaEm: agora }), pedidoBling({ nf: nota() }));
    conferir("retirada: imprimirEtiqueta abre com a nota impressa", estados(r), ["gerarNF:feito", "imprimirNF:feito", "imprimirEtiqueta:aberto"]);
    conferir("Como vai da conferência vale mais que a sugestão", passos(conf({ comoVai: "MOTOBOY" }), pedidoBling({ envio: { tipo: "retirada" } })).some((x) => x.id === "gerarEtiqueta"), false);
    conferir("sem comoVai usa a sugestão (retirada)", passos(conf(), pedidoBling({ envio: { tipo: "retirada" } })).map((x) => x.id), ["gerarNF", "imprimirNF", "imprimirEtiqueta"]);

    // ML e LI (ruling R7): sem nota autorizada o gerarNF fecha ("proxima entrega"); com ela fica feito.
    const pedidoML = (extra = {}) => ({ origem: "MERCADO_LIVRE", envio: {}, nf: null, ...extra });
    const pedidoLI = (extra = {}) => ({ origem: "LOJA_INTEGRADA", envio: {}, nf: null, ...extra });
    const envioML = (extra = {}) => ({ id: "4330", modo: "me2", statusDaOrigem: "ready_to_ship", substatus: "ready_to_print", liberaEtiquetaEm: null, ...extra });
    const travasML = (canais) => travasDosPassos("MERCADO_LIVRE", { nfe: true, nfeCanais: canais });
    r = passos(conf(), pedidoML({ envio: envioML() }));
    conferir("ML: passos = gerarNF, imprimirEtiqueta", r.map((x) => x.id), ["gerarNF", "imprimirEtiqueta"]);
    conferir("ML: Gerar NF aberto com a trava do ML ligada", por(passos(conf(), pedidoML({ envio: envioML() }), null, travasML(["MERCADO_LIVRE"])), "gerarNF").estado, "aberto");
    const fechadoML = por(passos(conf(), pedidoML({ envio: envioML() }), null, travasML(["BLING"])), "gerarNF");
    conferir("ML: Gerar NF fechado com a trava", [fechadoML.estado, fechadoML.motivo], ["fechado", "Emissão de nota do Mercado Livre desligada (NFE_EMISSAO_CANAIS)."]);
    r = passos(conf(), pedidoML({ nf: nota("authorized"), envio: envioML() }));
    conferir("ML: nota autorizada no pedido", [por(r, "gerarNF").estado, por(r, "gerarNF").detalhe], ["feito", "Nota 4182, série 1"]);
    conferir("ML: nota processing com notaEm = esperando", por(passos(conf({ notaEm: agora }), pedidoML({ nf: nota("processing"), envio: envioML() })), "gerarNF").estado, "esperando");
    conferir("ML: status de espera desconhecido com notaEm = esperando", por(passos(conf({ notaEm: agora }), pedidoML({ nf: nota("aguardando_x"), envio: envioML() })), "gerarNF").estado, "esperando");
    conferir("ML: status desconhecido sem notaEm = aberto", por(passos(conf(), pedidoML({ nf: nota("aguardando_x"), envio: envioML() })), "gerarNF").estado, "aberto");
    const comErro = por(passos(conf({ notaEm: agora, notaErro: "Rejeitada" }), pedidoML({ nf: nota("aguardando_x"), envio: envioML() })), "gerarNF");
    conferir("ML: com notaErro vale o erro, não a espera", [comErro.estado, comErro.erro], ["aberto", "Rejeitada"]);
    for (const st of ["rejected", "denied", "cancelled", "error"]) {
      const g = por(passos(conf({ notaEm: agora }), pedidoML({ nf: nota(st), envio: envioML() })), "gerarNF");
      conferir(`ML: nota ${st} com notaEm = recusada (erro), não esperando`, [g.estado, typeof g.erro], ["aberto", "string"]);
    }
    const invPend = por(passos(conf(), pedidoML({ nf: nota("authorized"), envio: envioML({ statusDaOrigem: "pending", substatus: "invoice_pending" }) })), "imprimirEtiqueta");
    conferir("ML: nota autorizada e envio invoice_pending = fechado com Atualizar", [invPend.estado, invPend.motivo, invPend.deFora ?? false], ["fechado", "O Mercado Livre ainda não liberou a etiqueta. Clique em Atualizar.", false]);
    const comNota = (envio, c = {}) => passos(conf(c), pedidoML({ nf: nota("authorized"), envio }));
    for (const [nome, envio] of [["sem id", envioML({ id: null })], ["modo me1", envioML({ modo: "me1" })], ["cancelado", envioML({ statusDaOrigem: "cancelled" })]]) {
      conferir(`ML: etiqueta que nunca existe (${nome}) fica de fora da parada`, [por(comNota(envio), "imprimirEtiqueta").deFora, etapaParada(comNota(envio, { notaImpressaEm: agora }))], [true, null]);
    }
    conferir("ML: etiqueta que nunca existe + e-mail com FALHA = EMAIL_PENDENTE", etapaParada(comNota(envioML({ id: null })), { emailDaNotaResultado: "FALHA: x" }), "EMAIL_PENDENTE");
    conferir("ML: esperas do operador (nota, liberação) não são deFora", [por(passos(conf(), pedidoML({ envio: envioML() })), "imprimirEtiqueta").deFora, por(comNota(envioML({ substatus: "buffered" })), "imprimirEtiqueta").deFora], [undefined, undefined]);
    conferir("ML: sem embalagem, Gerar NF pede a embalagem", por(passos({ embalagemId: null }, pedidoML({ envio: envioML() })), "gerarNF").motivo, "Escolha a embalagem.");

    // etiquetaDoML: cada linha da regra, na ordem.
    const eML = (envio, notaAutorizada = true, impressaEm = null) => etiquetaDoML({ envio, notaAutorizada, impressaEm });
    conferir("etiquetaDoML 1: sem id", eML(envioML({ id: null })), { estado: "fechado", motivo: "Esta venda não tem etiqueta do Mercado Livre." });
    conferir("etiquetaDoML 1: sem envio", eML(null), { estado: "fechado", motivo: "Esta venda não tem etiqueta do Mercado Livre." });
    conferir("etiquetaDoML 1: modo diferente de me2", eML(envioML({ modo: "custom" })).estado, "fechado");
    conferir("etiquetaDoML 2: impressa pelo Rise", eML(envioML(), true, agora), { estado: "feito", detalhe: "Impressa" });
    for (const st of ["shipped", "delivered", "not_delivered"]) conferir(`etiquetaDoML 3: ${st} já saiu`, eML(envioML({ statusDaOrigem: st }), false), { estado: "feito", detalhe: "Já saiu" });
    conferir("etiquetaDoML 4: cancelado", eML(envioML({ statusDaOrigem: "cancelled" })), { estado: "fechado", motivo: "O envio foi cancelado no Mercado Livre." });
    conferir("etiquetaDoML 5: sem nota autorizada", eML(envioML(), false), { estado: "fechado", motivo: "Gere a nota primeiro." });
    conferir("etiquetaDoML 6: ready_to_print", eML(envioML()), { estado: "aberto" });
    conferir("etiquetaDoML 7: printed", eML(envioML({ substatus: "printed" })), { estado: "feito", detalhe: "Impressa no Mercado Livre" });
    conferir("etiquetaDoML 8: buffered com a data", eML(envioML({ statusDaOrigem: "pending", substatus: "buffered", liberaEtiquetaEm: "2026-12-08T03:00:00.000Z" })), { estado: "fechado", motivo: "O Mercado Livre libera a etiqueta em 08/12." });
    conferir("etiquetaDoML 8: buffered sem a data", eML(envioML({ statusDaOrigem: "pending", substatus: "buffered" })), { estado: "fechado", motivo: "O Mercado Livre ainda não liberou a etiqueta." });
    conferir("etiquetaDoML 9: qualquer outro", eML(envioML({ statusDaOrigem: "pending", substatus: "x" })), { estado: "fechado", motivo: "O Mercado Livre ainda não liberou a etiqueta. Clique em Atualizar." });
    // Revisao final: nota cancelada no ML, envio lido antes do id existir, "Aguarde a nota.".
    const gCancel = por(passos(conf({ notaEm: agora }), pedidoML({ nf: nota("cancelled"), envio: envioML() })), "gerarNF");
    conferir("ML: nota cancelled diz cancelada no ML", gCancel.erro, "Nota cancelada no Mercado Livre.");
    for (const st of ["rejected", "denied", "error"]) conferir(`ML: nota ${st} segue rejeitada pela Sefaz`, por(passos(conf({ notaEm: agora }), pedidoML({ nf: nota(st), envio: envioML() })), "gerarNF").erro, "Nota rejeitada pela Sefaz.");
    // Registro real de antes do deploy: sem id e sem modo, so com o status do envio.
    const envioSemChaveId = { tipo: "xd_drop_off", statusDaOrigem: "ready_to_ship", substatus: "ready_to_print" };
    const antigo = por(comNota(envioSemChaveId), "imprimirEtiqueta");
    conferir("etiquetaDoML: envio antigo já enviado = feito Já saiu", por(comNota({ ...envioSemChaveId, statusDaOrigem: "shipped" }), "imprimirEtiqueta"), { id: "imprimirEtiqueta", rotulo: "Imprimir etiqueta", estado: "feito", detalhe: "Já saiu" });
    conferir("etiquetaDoML: envio antigo sem a chave id = Atualizar, não deFora", [antigo.estado, antigo.motivo, antigo.deFora ?? false], ["fechado", "O Mercado Livre ainda não liberou a etiqueta. Clique em Atualizar.", false]);
    conferir("etiquetaDoML: envio antigo ganha o botão Atualizar", (await import("../src/lib/conferencia/telaDosPassos.js")).podeAtualizarEtiqueta(antigo, { canal: "MERCADO_LIVRE" }), true);
    conferir("etiquetaDoML: id null segue deFora", por(comNota(envioML({ id: null })), "imprimirEtiqueta").deFora, true);
    for (const [nome, st, extra] of [["esperando", "aguardando_x", { notaEm: agora }], ["incerta", "pendente", { notaIncerta: true }]]) {
      const e = por(passos(conf(extra), pedidoML({ nf: nota(st), envio: envioML() })), "imprimirEtiqueta");
      conferir(`etiqueta ML com a nota ${nome}: Aguarde a nota.`, e.motivo, "Aguarde a nota.");
    }
    conferir("etiqueta ML com a nota não gerada: Gere a nota primeiro.", por(passos(conf(), pedidoML({ envio: envioML() })), "imprimirEtiqueta").motivo, "Gere a nota primeiro.");
    conferir("ML: imprimirEtiqueta sem deFora", por(passos(conf(), pedidoML({ nf: nota("authorized"), envio: envioML() })), "imprimirEtiqueta"), { id: "imprimirEtiqueta", rotulo: "Imprimir etiqueta", estado: "aberto" });
    conferir("ML: impressa na conferência vira feito", por(passos(conf({ etiquetaImpressaEm: agora }), pedidoML({ nf: nota("authorized"), envio: envioML() })), "imprimirEtiqueta").detalhe, "Impressa");
    conferir("ML: etapaParada com a etiqueta liberada e não impressa = Etiqueta sem impressão", etapaParada(passos(conf({ notaImpressaEm: agora }), pedidoML({ nf: nota("authorized"), envio: envioML() }))), "ETIQUETA_SEM_IMPRESSAO");

    r = passos(conf(), pedidoLI());
    conferir("LI sem nota: gerarNF fechado", [por(r, "gerarNF").estado, por(r, "gerarNF").motivo], ["fechado", "Nota da Loja Integrada: próxima entrega."]);
    conferir("LI sem nota: imprimirNF fechado", [por(r, "imprimirNF").estado, por(r, "imprimirNF").motivo], ["fechado", "Gere a nota primeiro."]);
    r = passos(conf(), pedidoLI({ nf: nota() }));
    conferir("LI com nota autorizada: gerarNF feito e imprimirNF aberto", [por(r, "gerarNF").estado, por(r, "imprimirNF").estado], ["feito", "aberto"]);
    r = passos(conf({ notaImpressaEm: agora }), pedidoLI({ nf: nota() }));
    conferir("LI nota impressa: imprimirNF feito", por(r, "imprimirNF").estado, "feito");
    conferir("LI transportadora: gerarEtiqueta fechado com o motivo do Enviali", [por(r, "gerarEtiqueta").estado, por(r, "gerarEtiqueta").motivo], ["fechado", "Etiqueta do Enviali: próxima entrega."]);
    for (const como of ["MOTOBOY", "RETIRADA"]) {
      r = passos(conf({ comoVai: como }), pedidoLI({ nf: nota() }));
      conferir(`LI ${como} sem nota impressa: etiqueta do Rise fechada`, [por(r, "imprimirEtiqueta").estado, por(r, "imprimirEtiqueta").motivo], ["fechado", "Imprima a nota primeiro."]);
      r = passos(conf({ comoVai: como, notaImpressaEm: agora }), pedidoLI({ nf: nota() }));
      conferir(`LI ${como} com nota impressa: etiqueta do Rise abre`, estados(r), ["gerarNF:feito", "imprimirNF:feito", "imprimirEtiqueta:aberto"]);
    }

    // Travas (dado calculado por quem chama)
    const notaNegada = { nota: { ok: false, motivo: "Emissão de nota desligada (NFE_EMISSAO)." }, etiqueta: { ok: true } };
    r = passos(conf(), pedidoBling(), null, notaNegada);
    conferir("trava da nota negada: gerarNF fechado com o motivo", [por(r, "gerarNF").estado, por(r, "gerarNF").motivo], ["fechado", "Emissão de nota desligada (NFE_EMISSAO)."]);
    const negada = { nota: { ok: true }, etiqueta: { ok: false, motivo: "Compra de etiqueta desligada (FRETE_COMPRA)." } };
    r = passos(conf({ notaImpressaEm: agora }), pedidoBling({ nf: nota() }), null, negada);
    conferir("trava da etiqueta negada: gerarEtiqueta fechado com o motivo", [por(r, "gerarEtiqueta").estado, por(r, "gerarEtiqueta").motivo], ["fechado", "Compra de etiqueta desligada (FRETE_COMPRA)."]);
    r = passos(conf({ notaImpressaEm: agora }), pedidoBling({ nf: nota() }), null, { nota: { ok: true }, etiqueta: { ok: false } });
    conferir("trava sem motivo usa o texto padrão", por(r, "gerarEtiqueta").motivo, "Compra de etiqueta desligada (FRETE_COMPRA).");
    r = passos(conf({ notaImpressaEm: agora }), pedidoBling({ nf: nota() }), { status: "A_POSTAR" }, negada);
    conferir("etiqueta já comprada vale mesmo com a trava negada", por(r, "gerarEtiqueta").estado, "feito");

    // Como vai sugerido
    conferir("sugerido: tipo retirada", comoVaiSugerido({ origem: "BLING", envio: { tipo: "retirada" } }), "RETIRADA");
    conferir("sugerido: LI a combinar", comoVaiSugerido({ origem: "LOJA_INTEGRADA", envio: { tipo: "a_combinar" } }), "RETIRADA");
    conferir("sugerido: serviço Motoboy Caxias", comoVaiSugerido({ origem: "BLING", envio: { servico: "Motoboy Caxias" } }), "MOTOBOY");
    conferir("sugerido: transportadora com motoqueiro", comoVaiSugerido({ origem: "LOJA_INTEGRADA", envio: { transportadora: "Motoqueiro Zé" } }), "MOTOBOY");
    conferir("sugerido: vazio no Bling", comoVaiSugerido({ origem: "BLING", envio: {} }), "TRANSPORTADORA");
    conferir("sugerido: sem envio", comoVaiSugerido({ origem: "BLING" }), "TRANSPORTADORA");
    conferir("sugerido: ML sempre transportadora", comoVaiSugerido({ origem: "MERCADO_LIVRE", envio: { tipo: "retirada", servico: "moto boy" } }), "TRANSPORTADORA");

    // Conferidas paradas (Tarefa 7b): a 1a etapa que nao esta feita, na ordem dos passos; a de fora (etiqueta do canal) nao conta.
    const etapa = (c, p, envio = null, travas = LIVRES, conferenciaDoEmail) => etapaParada(passos(c, p, envio, travas), conferenciaDoEmail);
    conferir("parada: sem nota", etapa(conf(), pedidoBling()), "SEM_NOTA");
    conferir("parada: nota esperando a Sefaz tambem e a etapa da nota", etapa(conf(), pedidoBling({ nf: nota("enviada_aguardando_protocolo") })), "SEM_NOTA");
    conferir("parada: nota feita e nao impressa", etapa(conf(), pedidoBling({ nf: nota() })), "NOTA_SEM_IMPRESSAO");
    conferir("parada: nota impressa e sem etiqueta", etapa(conf({ notaImpressaEm: agora }), pedidoBling({ nf: nota() })), "SEM_ETIQUETA");
    conferir("parada: etiqueta comprada e nao impressa", etapa(conf({ notaImpressaEm: agora }), pedidoBling({ nf: nota() }), { status: "A_POSTAR" }), "ETIQUETA_SEM_IMPRESSAO");
    conferir("parada: motoboy com a nota impressa so falta a etiqueta do Rise", etapa(conf({ comoVai: "MOTOBOY", notaImpressaEm: agora }), pedidoBling({ nf: nota() })), "ETIQUETA_SEM_IMPRESSAO");
    const tudoFeito = [conf({ notaImpressaEm: agora, etiquetaImpressaEm: agora }), pedidoBling({ nf: nota() }), { status: "A_POSTAR" }];
    conferir("parada: tudo feito nao e parada", etapa(...tudoFeito), null);
    conferir("parada: tudo feito sem o e-mail informado nao e parada", etapa(...tudoFeito, LIVRES, null), null);
    const comEmail = (resultado) => etapa(...tudoFeito, LIVRES, { emailDaNotaResultado: resultado });
    conferir("parada: e-mail com FALHA e pendente", comEmail("FALHA: SMTP fora do ar"), "EMAIL_PENDENTE");
    conferir("parada: e-mail ENVIADO, TRAVA, SEM_EMAIL, ENVIANDO e nulo nao sao parada", ["ENVIADO", "TRAVA", "SEM_EMAIL", "ENVIANDO", null].map(comEmail), Array(5).fill(null));
    conferir("parada: a etapa do passo vence o e-mail", etapa(conf(), pedidoBling(), null, LIVRES, { emailDaNotaResultado: "FALHA: x" }), "SEM_NOTA");
    conferir("parada: aceita a linha inteira da conferencia", etapa(...tudoFeito, LIVRES, { emailDaNotaResultado: "FALHA: x", situacao: "CONCLUIDA" }), "EMAIL_PENDENTE");
    // O que o Rise nao faz nao e parada: a etiqueta do Enviali (LI transportadora). A do ML o Rise imprime, entao conta.
    conferir("parada: ML com a nota feita e a etiqueta liberada do ML sem imprimir", etapa(conf(), pedidoML({ nf: nota("authorized"), envio: envioML() })), "ETIQUETA_SEM_IMPRESSAO");
    conferir("parada: ML com tudo impresso nao e parada", etapa(conf({ etiquetaImpressaEm: agora }), pedidoML({ nf: nota("authorized"), envio: envioML() })), null);
    conferir("parada: ML sem a nota continua parada na nota", etapa(conf(), pedidoML()), "SEM_NOTA");
    conferir("parada: LI transportadora, nota impressa, etiqueta do Enviali (de fora) nao e parada", etapa(conf({ notaImpressaEm: agora }), pedidoLI({ nf: nota() })), null);
    conferir("parada: LI motoboy com a nota impressa so falta a etiqueta do Rise", etapa(conf({ comoVai: "MOTOBOY", notaImpressaEm: agora }), pedidoLI({ nf: nota() })), "ETIQUETA_SEM_IMPRESSAO");
    conferir("parada: trava da compra de etiqueta fechada continua parada (e config do Rise, nao do canal)", etapa(conf({ notaImpressaEm: agora }), pedidoBling({ nf: nota() }), null, negadaDaEtiqueta), "SEM_ETIQUETA");
    conferir("parada: so a etiqueta do Enviali leva a marca de fora", [passos(conf({ notaImpressaEm: agora }), pedidoLI({ nf: nota() })).filter((x) => x.deFora).map((x) => x.id), passos(conf(), pedidoBling()).some((x) => x.deFora), passos(conf(), pedidoML({ envio: envioML() })).some((x) => x.deFora)], [["gerarEtiqueta", "imprimirEtiqueta"], false, false]);
    conferir("parada: lista vazia ou sem a lista", [etapaParada([]), etapaParada(undefined)], [null, null]);
  }

  // -------------------------------------------------------------------------
  // Conferidas paradas no banco (Tarefa 7b, src/lib/conferencia/paradas.js): so le o banco e a configuracao
  // -------------------------------------------------------------------------
  console.log("\nConferidas paradas");
  {
    const { etapasDasConferidasParadas, contarConferidasParadas, TEXTO_DA_ETAPA } = await import("../src/lib/conferencia/paradas.js");
    const TRAVAS = { nfe: true, nfeCanais: ["BLING"], freteCompra: true };
    const P = await prisma.produto.create({ data: { sku: "ZZ-CONF-PAR", tituloBase: "PRODUTO ZZ-CONF-PAR", conferido: true, ativo: true, estoque: 0 } });
    const caixaP = await prisma.caixaDeEnvio.create({ data: { numero: 985, nome: "CX ZZ-CONF PAR", pesoVazioKg: 0.2, comprimentoCm: 20, larguraCm: 20, alturaCm: 20 } });
    let np = 0;
    const nfOk = { numero: "4182", serie: "1", chave: "x", status: "autorizada" };
    const venda = async ({ origem = "BLING", status = "EM_SEPARACAO", nf = null, situacao = "CONCLUIDA", conferencia = {} } = {}) => {
      np += 1;
      const v = await prisma.pedidoDeVenda.create({
        data: {
          canal: origem, origem, idExterno: `2000099${np}`, numero: `ZZ-CONF-PAR${np}`, dataDaVenda: new Date(), atualizadoNaOrigemEm: new Date(), enderecoDeEntrega: {}, status,
          statusDaOrigem: "zz", pagamento: [], envio: {}, nf: nf ?? undefined, totalProdutos: 0, desconto: 0, freteCobrado: 0, total: 0, historico: [], nomeDoComprador: "ZZ Conf",
          itens: { create: [{ ordem: 0, produtoId: P.id, titulo: P.tituloBase, quantidade: 1, precoUnitario: 0, desconto: 0, total: 0 }] },
          conferencia: { create: { situacao, concluidaPor: "zz", concluidaEm: new Date(), embalagemId: caixaP.id, pesoKg: 1, ...conferencia } },
        },
      });
      return v.id;
    };
    const feitas = { notaImpressaEm: new Date(), etiquetaImpressaEm: new Date(), etiquetaManual: { codigo: "AB123" } };
    const semNota = await venda();
    const semImpressao = await venda({ nf: nfOk });
    const semEtiqueta = await venda({ nf: nfOk, conferencia: { notaImpressaEm: new Date() } });
    const etiquetaSemImpressao = await venda({ nf: nfOk, conferencia: { notaImpressaEm: new Date(), comoVai: "MOTOBOY" } });
    const emailFalhou = await venda({ nf: nfOk, conferencia: { ...feitas, emailDaNotaResultado: "FALHA: SMTP" } });
    const tudoCerto = await venda({ nf: nfOk, conferencia: feitas });
    const emailTrava = await venda({ nf: nfOk, conferencia: { ...feitas, emailDaNotaResultado: "TRAVA" } });
    const mlSoComEtiquetaDoCanal = await venda({ origem: "MERCADO_LIVRE", nf: nfOk });
    const jaSaiu = await venda({ status: "ENVIADO" });
    const entregue = await venda({ status: "ENTREGUE" });
    const finalizado = await venda({ status: "FINALIZADO" });
    const cancelado = await venda({ status: "CANCELADO" });
    const devolvido = await venda({ status: "DEVOLVIDO" });
    const aguardando = await venda({ status: "AGUARDANDO_PECAS" });
    const aberta = await venda({ situacao: "ABERTA" });

    const mapa = await etapasDasConferidasParadas({ travas: TRAVAS });
    const dos = (...ids) => ids.map((id) => mapa.get(id) ?? null);
    conferir("cada etapa sai da regra do banco", dos(semNota, semImpressao, semEtiqueta, etiquetaSemImpressao, emailFalhou), ["SEM_NOTA", "NOTA_SEM_IMPRESSAO", "SEM_ETIQUETA", "ETIQUETA_SEM_IMPRESSAO", "EMAIL_PENDENTE"]);
    conferir("a venda com tudo feito e o e-mail travado nao entram; o ML com a nota e sem envio do ML (etiqueta que nunca existe) tambem nao", dos(tudoCerto, emailTrava, mlSoComEtiquetaDoCanal), [null, null, null]);
    conferir("a venda que ja saiu, a cancelada e a devolvida nao entram", dos(jaSaiu, entregue, finalizado, cancelado, devolvido), Array(5).fill(null));
    conferir("a conferencia ainda aberta nao entra, e o aguardando pecas entra", dos(aberta, aguardando), [null, "SEM_NOTA"]);
    const nossas = new Set([semNota, semImpressao, semEtiqueta, etiquetaSemImpressao, emailFalhou, aguardando]);
    conferir("o filtro conta as nossas seis (e so elas entre as ZZ)", [...mapa.keys()].filter((id) => nossas.has(id)).length, 6);
    conferir("a contagem do Telegram e a mesma conta do filtro", await contarConferidasParadas({ travas: TRAVAS }), mapa.size);
    conferir("texto curto de cada etapa", Object.values(TEXTO_DA_ETAPA), ["Sem nota", "Nota sem impressão", "Sem etiqueta", "Etiqueta sem impressão", "E-mail pendente"]);
    // Sem a trava de emissao a nota fica fechada, mas a etapa segue a mesma (a pessoa ve o motivo na janela).
    const semTrava = await etapasDasConferidasParadas({ travas: { nfe: false, nfeCanais: [], freteCompra: false } });
    conferir("com as travas fechadas a venda sem nota segue parada na nota", semTrava.get(semNota), "SEM_NOTA");

    // A lista de Vendas: sem o botao "Conferidas paradas" (26/12/2026), TODA parada aparece no "Em separacao", com a etapa na linha.
    const { listarPedidosDeVenda } = await import("../src/lib/pedidos/banco.js");
    const filtrada = await listarPedidosDeVenda({ busca: "ZZ-CONF-PAR", despacho: "separacao", etapas: mapa, porPagina: 100 });
    conferir("Em separacao: as seis paradas aparecem (a que ainda aguarda pecas tambem), cada uma com a sua etapa", [filtrada.linhas.some((l) => l.id === aguardando), filtrada.linhas.map((l) => l.etapaParada).filter(Boolean).sort()], [true, ["EMAIL_PENDENTE", "ETIQUETA_SEM_IMPRESSAO", "NOTA_SEM_IMPRESSAO", "SEM_ETIQUETA", "SEM_NOTA", "SEM_NOTA"]]);
    conferir("Em separacao: a que ja saiu, a cancelada e a devolvida ficam de fora", filtrada.linhas.some((l) => [jaSaiu, entregue, finalizado, cancelado, devolvido].includes(l.id)), false);
    // O periodo nao vale no filtro: uma venda parada de ha 40 dias aparece mesmo com o periodo de hoje.
    await prisma.pedidoDeVenda.update({ where: { id: semNota }, data: { dataDaVenda: new Date(Date.now() - 40 * 86_400_000) } });
    const hojeApenas = { busca: "ZZ-CONF-PAR", desde: new Date(Date.now() - 86_400_000), ate: new Date(Date.now() + 86_400_000), porPagina: 100 };
    const foraDoPeriodo = await listarPedidosDeVenda({ ...hojeApenas, despacho: "separacao", etapas: mapa });
    conferir("Em separacao ignora o periodo: a parada de 40 dias atras aparece", foraDoPeriodo.linhas.some((l) => l.id === semNota), true);
    const semFiltro = await listarPedidosDeVenda({ ...hojeApenas, etapas: mapa });
    conferir("sem o filtro o periodo vale, e a linha das que aparecem leva a etapa ou null", [semFiltro.linhas.some((l) => l.id === semNota), semFiltro.linhas.find((l) => l.id === tudoCerto)?.etapaParada ?? null, semFiltro.linhas.find((l) => l.id === semImpressao)?.etapaParada], [false, null, "NOTA_SEM_IMPRESSAO"]);
    conferir("sem a conta das paradas a linha nao inventa etapa", (await listarPedidosDeVenda({ busca: "ZZ-CONF-PAR", porPagina: 100 })).linhas.every((l) => l.etapaParada === null), true);
    // A conta que so enfeita a lista (a etapa na linha) nunca a derruba: falhou, mapa vazio e erro no log.
    {
      const { conferidasSemFalhar } = await import("../src/lib/conferencia/paradas.js");
      const erroAntes = console.error;
      let registrou = 0;
      console.error = () => { registrou += 1; };
      let vazio, bom;
      try {
        vazio = await conferidasSemFalhar(async () => { throw new Error("banco caiu"); });
        bom = await conferidasSemFalhar(async () => new Map([["x", "SEM_NOTA"]]));
      } finally {
        console.error = erroAntes;
      }
      conferir("conferidasSemFalhar: falha vira mapa vazio com o erro no log, e o que da certo passa", [vazio instanceof Map, vazio.size, registrou, bom.get("x")], [true, 0, 1, "SEM_NOTA"]);
    }
    const { readFileSync: lerArq } = await import("node:fs");
    const filtrosTela = lerArq(new URL("../src/components/pedidos/FiltrosDePedidos.jsx", import.meta.url), "utf8");
    const paginaTela = lerArq(new URL("../src/app/pedidos/page.jsx", import.meta.url), "utf8");
    conferir("o botao Conferidas paradas saiu da tela", [/Conferidas paradas/.test(filtrosTela.replace(/\/\*[^]*?\*\//g, "")), paginaTela.includes("params?.parada")], [false, false]);
  }

  // -------------------------------------------------------------------------
  // Nota do Bling pela conferencia (entrega 3a, src/lib/conferencia/notaBling.js), contra o Bling falso
  // -------------------------------------------------------------------------
  console.log("\nNota do Bling");
  {
    const { emitirNotaDaConferencia, atualizarNotaDaConferencia, erroDoBling, MENSAGENS_DA_NOTA: M } = await import("../src/lib/conferencia/notaBling.js");
    const { criarBlingFalso } = await import("./lib/blingFalso.js");
    const LIVRE = { nfe: true, nfeCanais: ["BLING"] };
    const semEspera = async () => {};

    // erroDoBling: a resposta (status) ou o erro lancado vira a frase da tela, e diz se repetir e seguro.
    conferir("erro 401", erroDoBling({ status: 401 }).mensagem, "O acesso ao Bling expirou. Reconecte em Configurações › Integrações.");
    conferir("erro 403", erroDoBling({ status: 403 }).mensagem, "O Bling não deu permissão de nota ao Rise.");
    conferir("erro 429 e 503", [erroDoBling({ status: 429 }), erroDoBling({ status: 503 })], Array(2).fill({ mensagem: "O Bling não respondeu. Tente de novo em 1 minuto.", repetirSeguro: true }));
    conferir("erro 502 pode ter feito", erroDoBling({ status: 502 }).repetirSeguro, false);
    conferir("tempo esgotado não é seguro", erroDoBling(new Error("Falha ao chamar https://api.bling.com.br/Api/v3/pedidos/vendas/1/gerar-nfe: This operation was aborted")).repetirSeguro, false);
    conferir("token vencido antes do pedido", erroDoBling(new Error("Token do Bling expirou e não há refresh token. Reconecte.")), { mensagem: "O acesso ao Bling expirou. Reconecte em Configurações › Integrações.", repetirSeguro: true });
    conferir("400 com a mensagem do Bling", erroDoBling({ status: 400, dados: { error: { description: "Dados inválidos.", fields: [{ msg: "Rejeição 778: Informado NCM inexistente" }] } } }).mensagem, "Rejeição 778: Informado NCM inexistente");

    const NF = await prisma.produto.create({ data: { sku: "ZZ-CONF-NF", tituloBase: "PRODUTO ZZ-CONF-NF", conferido: true, ativo: true, estoque: 0 } });
    const caixaNF = await prisma.caixaDeEnvio.create({ data: { numero: 984, nome: "CX ZZ-CONF NF", pesoVazioKg: 0.2, comprimentoCm: 20, larguraCm: 20, alturaCm: 20 } });
    let nb = 0;
    // Uma venda conferida com a embalagem escolhida; `blingId` e o id do pedido no Bling falso.
    const vendaBling = async ({ origem = "BLING", embalagem = true, conferencia = {} } = {}) => {
      nb += 1;
      const blingId = 30000000000 + nb;
      const v = await prisma.pedidoDeVenda.create({
        data: {
          canal: origem, origem, idExterno: String(blingId), numero: `ZZ-CONF-NF${nb}`, dataDaVenda: new Date(), atualizadoNaOrigemEm: new Date(), enderecoDeEntrega: {}, status: "EM_SEPARACAO",
          statusDaOrigem: "zz", pagamento: [], envio: {}, totalProdutos: 0, desconto: 0, freteCobrado: 0, total: 0, historico: [], nomeDoComprador: "ZZ Conf",
          itens: { create: [{ ordem: 0, produtoId: NF.id, titulo: NF.tituloBase, quantidade: 1, precoUnitario: 0, desconto: 0, total: 0 }] },
          conferencia: { create: { situacao: "CONCLUIDA", concluidaPor: "zz", concluidaEm: new Date(), embalagemId: embalagem ? caixaNF.id : null, pesoKg: 1, ...conferencia } },
        },
        include: { conferencia: true },
      });
      return { conferenciaId: v.conferencia.id, pedidoId: v.id, blingId };
    };
    const noBling = (blingId, notaId = 0) => ({ id: blingId, numero: 9000 + (blingId % 1000), data: "2026-12-06", contato: { id: 1, nome: "ZZ Conf" }, notaFiscal: { id: notaId } });
    const contar = (falso, metodo, padrao) => falso.chamadas.filter((c) => c.metodo === metodo && padrao.test(c.caminho)).length;
    const gerou = (falso) => contar(falso, "POST", /\/gerar-nfe$/);
    const enviou = (falso) => contar(falso, "POST", /\/nfe\/\d+\/enviar/);
    const posts = (falso) => falso.chamadas.filter((c) => c.metodo === "POST").length;
    const nfDe = async (v) => (await prisma.pedidoDeVenda.findUnique({ where: { id: v.pedidoId } })).nf;
    const confDe = (v) => prisma.conferenciaDeVenda.findUnique({ where: { id: v.conferenciaId } });
    const emitir = (v, falso, extra = {}) => emitirNotaDaConferencia(v.conferenciaId, { login: "zz", bling: falso, esperar: semEspera, travas: LIVRE, ...extra });

    // Emite e grava a nota no pedido
    {
      const v = await vendaBling();
      const falso = criarBlingFalso({ pedidosDeVenda: [noBling(v.blingId)] });
      const ganchos = [];
      const r = await emitir(v, falso, { aoAutorizar: async (id) => ganchos.push(id) });
      const nf = await nfDe(v);
      conferir("emite: grava 4182/1 autorizada", [r.ok, nf?.numero, nf?.serie, nf?.status, nf?.idExterno !== null], [true, "4182", "1", "autorizada", true]);
      conferir("emite: chave de 44", nf?.chave?.length, 44);
      const c = await confDe(v);
      conferir("emite: origem, quem e trava solta", [c.notaOrigem, c.notaPor, c.notaEm !== null, c.notaEmissaoEm, c.notaIncerta, c.notaErro], ["RISE", "zz", true, null, false, null]);
      conferir("emite: sem o e-mail do Bling", falso.chamadas.some((ch) => ch.metodo === "POST" && /^\/nfe\/\d+\/enviar\?enviarEmail=false$/.test(ch.caminho)), true);
      conferir("emite: uma nota e o gancho uma vez", [gerou(falso), enviou(falso), ganchos], [1, 1, [v.conferenciaId]]);
      const ordem = falso.chamadas.map((ch) => `${ch.metodo} ${ch.caminho.replace(/\d{6,}/g, "N")}`);
      conferir("emite: trava do código antes, lê antes de escrever", ordem, ["exigirEscrita ZZ-CONF-NF", "GET /pedidos/vendas/N", "POST /pedidos/vendas/N/gerar-nfe", "POST /nfe/N/enviar?enviarEmail=false", "GET /nfe/N"]);
      conferir("emite: devolve a conferência com a nota", r.conferencia?.pedido?.nf?.numero, "4182");
      const deNovo = await emitir(v, falso);
      conferir("emite de novo: nota no pedido, nenhuma chamada", [deNovo.ok, falso.chamadas.length], [true, ordem.length]);
    }

    // Pedido que ja tem a nota autorizada no Bling (emitida no painel): nenhum POST
    {
      const v = await vendaBling();
      const falso = criarBlingFalso({ pedidosDeVenda: [noBling(v.blingId, 21000000901)], notas: [{ id: 21000000901, numero: "4100", serie: 1, situacao: 5, chaveAcesso: "4".repeat(44) }] });
      const r = await emitir(v, falso);
      const nf = await nfDe(v);
      conferir("já autorizada: grava sem escrever", [r.ok, posts(falso), nf?.numero, nf?.status, (await confDe(v)).notaOrigem], [true, 0, "4100", "autorizada", "CANAL"]);
    }

    // Nota pendente no Bling (criada e nao enviada): reenviada, nao gerada de novo
    {
      const v = await vendaBling();
      const falso = criarBlingFalso({ pedidosDeVenda: [noBling(v.blingId, 21000000902)], notas: [{ id: 21000000902, numero: "4101", serie: 1, situacao: 1 }] });
      const r = await emitir(v, falso);
      conferir("pendente: reenvia a mesma", [r.ok, gerou(falso), enviou(falso), (await nfDe(v))?.numero, (await nfDe(v))?.status], [true, 0, 1, "4101", "autorizada"]);
    }

    // Clique duplo (duas abas): uma nota so
    {
      const v = await vendaBling();
      const falso = criarBlingFalso({ pedidosDeVenda: [noBling(v.blingId)] });
      const [a, b] = await Promise.all([emitir(v, falso), emitir(v, falso)]);
      conferir("clique duplo: um gerar-nfe", [gerou(falso), falso.estado.notas.size], [1, 1]);
      conferir("clique duplo: a nota sai", [a.ok || b.ok, (await nfDe(v))?.status], [true, "autorizada"]);
      const recusa = [a, b].find((x) => !x.ok);
      if (recusa) conferir("clique duplo: o segundo recusa", recusa.erro, "Outra emissão desta nota está em andamento.");
    }

    // Sefaz rejeita: o erro fica e o clique seguinte reenvia a MESMA nota
    {
      const v = await vendaBling();
      const falso = criarBlingFalso({ pedidosDeVenda: [noBling(v.blingId)], rejeitarEnvio: { mensagem: "Rejeição 778: Informado NCM inexistente" } });
      const r1 = await emitir(v, falso);
      const c1 = await confDe(v);
      conferir("rejeição: erro com o código", [r1.ok, r1.erro, c1.notaErro, (await nfDe(v))?.status, c1.notaEmissaoEm], [false, "Rejeição 778: Informado NCM inexistente", "Rejeição 778: Informado NCM inexistente", "rejeitada", null]);
      const r2 = await emitir(v, falso);
      conferir("rejeição: o clique seguinte reenvia a mesma", [r2.ok, gerou(falso), enviou(falso), (await nfDe(v))?.status, (await confDe(v)).notaErro], [true, 1, 2, "autorizada", null]);
    }

    // Sefaz demora: 5 leituras com 3 s entre elas, a situacao gravada, e o Atualizar acha autorizada depois
    {
      const v = await vendaBling();
      const falso = criarBlingFalso({ pedidosDeVenda: [noBling(v.blingId)], situacoesAposEnviar: [8, 8, 8, 8, 8, 5] });
      const esperas = [];
      const ganchos = [];
      const r = await emitir(v, falso, { esperar: async (ms) => esperas.push(ms), aoAutorizar: async (id) => ganchos.push(id) });
      conferir("aguardando: 5 leituras e 4 esperas de 3 s", [r.ok, r.aguardando, contar(falso, "GET", /^\/nfe\//), esperas], [true, true, 5, [3000, 3000, 3000, 3000]]);
      conferir("aguardando: situação gravada, sem gancho", [(await nfDe(v))?.status, (await confDe(v)).notaEmissaoEm, ganchos.length], ["enviada_aguardando_protocolo", null, 0]);
      const antes = posts(falso);
      const a = await atualizarNotaDaConferencia(v.conferenciaId, { bling: falso, aoAutorizar: async (id) => ganchos.push(id) });
      conferir("Atualizar: acha autorizada sem escrever", [a.ok, (await nfDe(v))?.status, posts(falso) - antes, ganchos], [true, "autorizada", 0, [v.conferenciaId]]);
    }

    // Travas: nenhuma chamada
    {
      const v = await vendaBling();
      const falso = criarBlingFalso({ pedidosDeVenda: [noBling(v.blingId)] });
      const r = await emitir(v, falso, { travas: { nfe: true, nfeCanais: [] } });
      conferir("trava do canal: recusa sem chamar", [r.ok, /NFE_EMISSAO_CANAIS/.test(r.erro ?? ""), falso.chamadas.length], [false, true, 0]);
      const r2 = await emitir(v, falso, { travas: { nfe: false, nfeCanais: ["BLING"] } });
      conferir("trava geral: recusa sem chamar", [r2.ok, /NFE_EMISSAO\)/.test(r2.erro ?? ""), falso.chamadas.length, (await confDe(v)).notaEmissaoEm], [false, true, 0, null]);
    }

    // Recusas antes de qualquer chamada
    {
      const falso = criarBlingFalso();
      const li = await vendaBling({ origem: "LOJA_INTEGRADA" });
      conferir("venda da LI recusa", (await emitir(li, falso)).erro, "Esta venda não é do Bling.");
      const sem = await vendaBling({ embalagem: false });
      conferir("sem embalagem recusa", (await emitir(sem, falso)).erro, "Escolha a embalagem.");
      const emCurso = await vendaBling({ conferencia: { notaEmissaoEm: new Date(Date.now() - 30_000) } });
      conferir("emissão de 30 s atrás recusa", (await emitir(emCurso, falso)).erro, "Outra emissão desta nota está em andamento.");
      conferir("recusas: nenhuma chamada", falso.chamadas.length, 0);
      conferir("a trava alheia fica", (await confDe(emCurso)).notaEmissaoEm !== null, true);
      const velha = await vendaBling({ conferencia: { notaEmissaoEm: new Date(Date.now() - 3 * 60_000) } });
      const falsoVelha = criarBlingFalso({ pedidosDeVenda: [noBling(velha.blingId)] });
      conferir("emissão de 3 min atrás (caiu) libera", [(await emitir(velha, falsoVelha)).ok, gerou(falsoVelha)], [true, 1]);
    }

    // Ruling R8: o Rise ja enviou uma nota desta venda (`notaEm`) e nem o pedido do Bling nem o id gravado a acham: nao
    // gera outra; fica "incerta" (Verificar)
    {
      const v = await vendaBling({ conferencia: { notaEm: new Date(), notaPor: "zz", notaOrigem: "RISE" } });
      const falso = criarBlingFalso({ pedidosDeVenda: [noBling(v.blingId)] });
      const r = await emitir(v, falso);
      const c = await confDe(v);
      const PERDIDA = "O Rise já enviou uma nota desta venda e não a acha no Bling. Confira no painel do Bling e use Buscar nota.";
      conferir("R8: já emitida pelo Rise e sem nota no pedido: recusa sem POST", [r.ok, r.erro, posts(falso), c.notaIncerta, c.notaEmissaoEm, c.notaErro], [false, PERDIDA, 0, true, null, PERDIDA]);
      // R10: o Verificar nao acha nada, tira a "incerta" e o passo continua dizendo a saida; o Gerar seguinte diz a mesma.
      const verificar = await atualizarNotaDaConferencia(v.conferenciaId, { bling: falso });
      const depois = await confDe(v);
      conferir("R10: Verificar sem nota mantém a saída no passo", [verificar.achou, depois.notaIncerta, depois.notaErro], [false, false, PERDIDA]);
      const de2 = await emitir(v, falso);
      conferir("R10: Gerar de novo diz a saída, sem POST", [de2.ok, de2.erro, posts(falso)], [false, PERDIDA, 0]);
    }

    // Fix round 1: outro clique fez a emissao INTEIRA entre a leitura do topo e a trava deste (id gravado no pedido,
    // `notaEm`, trava solta) e o pedido do Bling ainda nao mostra a nota: este clique rele e retoma a mesma, sem gerar outra
    {
      const v = await vendaBling();
      const falso = criarBlingFalso({ pedidosDeVenda: [noBling(v.blingId)], notas: [{ id: 21000000950, numero: "4190", serie: 1, situacao: 8 }], situacoesAposEnviar: [5] });
      // A nota da outra emissao esta na Sefaz (8); a leitura deste clique a acha pelo id gravado e espera, sem POST.
      falso.estado.notas.get(21000000950).situacao = 8;
      const outraEmissao = async () => {
        await prisma.conferenciaDeVenda.update({
          where: { id: v.conferenciaId },
          data: { notaEm: new Date(), notaPor: "outra aba", notaOrigem: "RISE", pedido: { update: { nf: { origem: "BLING", idExterno: "21000000950", numero: "4190", serie: "1", status: "enviada_aguardando_protocolo" } } } },
        });
      };
      const r = await emitir(v, falso, { _antesDaTrava: outraEmissao });
      conferir("leitura velha: rele depois da trava e não gera outra", [gerou(falso), posts(falso), (await nfDe(v))?.idExterno], [0, 0, "21000000950"]);
      conferir("leitura velha: segue esperando a mesma", [r.ok, r.aguardando], [true, true]);

      const v2 = await vendaBling();
      const falso2 = criarBlingFalso({ pedidosDeVenda: [noBling(v2.blingId)] });
      const autorizadaNoMeio = () =>
        prisma.conferenciaDeVenda.update({
          where: { id: v2.conferenciaId },
          data: { notaEm: new Date(), notaOrigem: "RISE", pedido: { update: { nf: { origem: "BLING", idExterno: "21000000951", numero: "4191", serie: "1", status: "autorizada" } } } },
        });
      const r2 = await emitir(v2, falso2, { _antesDaTrava: autorizadaNoMeio });
      const ordem2 = falso2.chamadas.filter((ch) => ch.metodo !== "exigirEscrita").length;
      conferir("leitura velha: autorizada no meio termina sem chamar o Bling", [r2.ok, ordem2, (await confDe(v2)).notaEmissaoEm], [true, 0, null]);
    }

    // 401, 403 e 503 no gerar-nfe: a frase de cada um, sem "incerta"
    for (const [status, frase] of [[401, M.expirou], [403, M.semPermissao], [503, M.naoRespondeu]]) {
      const v = await vendaBling();
      const falso = criarBlingFalso({ pedidosDeVenda: [noBling(v.blingId)], falhas: [{ metodo: "POST", caminho: `/pedidos/vendas/${v.blingId}/gerar-nfe`, status }] });
      const r = await emitir(v, falso);
      const c = await confDe(v);
      conferir(`${status} no gerar-nfe`, [r.ok, r.erro, c.notaIncerta, c.notaEmissaoEm, c.notaErro], [false, frase, false, null, frase]);
    }
    conferir("frases", [M.expirou, M.semPermissao, M.naoRespondeu], ["O acesso ao Bling expirou. Reconecte em Configurações › Integrações.", "O Bling não deu permissão de nota ao Rise.", "O Bling não respondeu. Tente de novo em 1 minuto."]);

    // 502 depois do POST: o Bling pode ter criado a nota -> incerta
    {
      const v = await vendaBling();
      const falso = criarBlingFalso({ pedidosDeVenda: [noBling(v.blingId)], falhas: [{ metodo: "POST", caminho: `/pedidos/vendas/${v.blingId}/gerar-nfe`, status: 502 }] });
      const r = await emitir(v, falso);
      conferir("502 no gerar-nfe fica incerta", [r.ok, r.erro, (await confDe(v)).notaIncerta], [false, M.incerta, true]);
    }

    // Tempo esgotado no gerar-nfe com a nota criada: incerta; o Gerar recusa ate o Verificar; o Verificar acha sem POST
    {
      const v = await vendaBling();
      const falso = criarBlingFalso({
        pedidosDeVenda: [noBling(v.blingId)],
        falhas: [{ metodo: "POST", caminho: `/pedidos/vendas/${v.blingId}/gerar-nfe`, lancar: "Falha ao chamar https://api.bling.com.br/Api/v3/pedidos/vendas/1/gerar-nfe: This operation was aborted", processar: true, vezes: 1 }],
      });
      const r = await emitir(v, falso);
      const c = await confDe(v);
      conferir("timeout: incerta e trava solta", [r.ok, r.erro, c.notaIncerta, c.notaEmissaoEm], [false, M.incerta, true, null]);
      const chamadas = falso.chamadas.length;
      const recusa = await emitir(v, falso);
      conferir("timeout: Gerar recusado até o Verificar, sem chamar", [recusa.ok, recusa.erro, falso.chamadas.length - chamadas], [false, "Verifique antes: não sei se o Bling criou a nota.", 0]);
      const antes = posts(falso);
      const verificar = await atualizarNotaDaConferencia(v.conferenciaId, { bling: falso });
      conferir("Verificar: acha a nota criada sem POST", [verificar.ok, verificar.achou, posts(falso) - antes, (await confDe(v)).notaIncerta, (await nfDe(v))?.numero], [true, true, 0, false, "4182"]);
      const r2 = await emitir(v, falso);
      conferir("depois do Verificar: reenvia a mesma", [r2.ok, gerou(falso), enviou(falso), falso.estado.notas.size, (await nfDe(v))?.status], [true, 1, 1, 1, "autorizada"]);
    }

    // Tempo esgotado sem a nota aparecer (revisao final, I-5): o gerar-nfe pode ter criado a nota sem o pedido do Bling a
    // mostrar ainda. O Verificar sem nota NAO libera o Gerar (seria a 2a nota fiscal); so a confirmacao explicita "Conferi
    // no painel do Bling: nao ha nota" (que ainda le o Bling antes), o Buscar ou o Informar tiram a marca.
    {
      const { confirmarSemNotaNoBling } = await import("../src/lib/conferencia/notaBling.js");
      const v = await vendaBling();
      const falso = criarBlingFalso({
        pedidosDeVenda: [noBling(v.blingId)],
        falhas: [{ metodo: "POST", caminho: `/pedidos/vendas/${v.blingId}/gerar-nfe`, lancar: "Falha ao chamar https://api.bling.com.br/Api/v3/pedidos/vendas/1/gerar-nfe: fetch failed", vezes: 1 }],
      });
      await emitir(v, falso);
      const verificar = await atualizarNotaDaConferencia(v.conferenciaId, { bling: falso });
      const c = await confDe(v);
      conferir("I-5: Verificar sem nota mantém a marca do gerar-nfe sem resposta", [verificar.ok, verificar.achou, c.notaIncerta, c.notaErro], [true, false, true, M.semResposta]);
      const antes = posts(falso);
      const recusa = await emitir(v, falso);
      conferir("I-5: o Gerar segue recusado, sem POST", [recusa.ok, recusa.erro, posts(falso) - antes], [false, M.verifiqueAntes, 0]);
      const deNovo = await atualizarNotaDaConferencia(v.conferenciaId, { bling: falso });
      conferir("I-5: o 2º Verificar sem nota também não apaga", [deNovo.achou, (await confDe(v)).notaIncerta], [false, true]);
      const conferi = await confirmarSemNotaNoBling(v.conferenciaId, { login: "zz", bling: falso });
      const depois = await confDe(v);
      conferir("I-5: Conferi no painel: sem nota, a marca sai sem escrever no Bling", [conferi.ok, conferi.achou, depois.notaIncerta, depois.notaErro, posts(falso) - antes], [true, false, false, null, 0]);
      const r = await emitir(v, falso);
      conferir("Gerar depois: uma nota só", [r.ok, falso.estado.notas.size, (await nfDe(v))?.status], [true, 1, "autorizada"]);
    }

    // I-5: o "Conferi no painel" le o Bling antes; se a nota apareceu, ela e gravada (e a do gerar-nfe perdido e retomada)
    {
      const { confirmarSemNotaNoBling } = await import("../src/lib/conferencia/notaBling.js");
      const v = await vendaBling();
      const falso = criarBlingFalso({
        pedidosDeVenda: [noBling(v.blingId)],
        falhas: [{ metodo: "POST", caminho: `/pedidos/vendas/${v.blingId}/gerar-nfe`, lancar: "Falha ao chamar https://api.bling.com.br/Api/v3/pedidos/vendas/1/gerar-nfe: This operation was aborted", processar: true, vezes: 1 }],
      });
      await emitir(v, falso);
      const conferi = await confirmarSemNotaNoBling(v.conferenciaId, { login: "zz", bling: falso });
      conferir("I-5: Conferi no painel com a nota no Bling: grava a nota e não libera outra", [conferi.ok, conferi.achou, (await confDe(v)).notaIncerta, (await nfDe(v))?.status], [true, true, false, "pendente"]);
      const r = await emitir(v, falso);
      conferir("I-5: o Gerar seguinte retoma a mesma nota", [r.ok, gerou(falso), falso.estado.notas.size], [true, 1, 1]);

      // Com `notaEm` (o Rise ja enviou uma nota), a confirmacao nao vale: a saida e o Buscar/Informar (R8/R10)
      const enviada = await vendaBling({ conferencia: { notaEm: new Date(), notaOrigem: "RISE", notaIncerta: true, notaErro: M.perdida } });
      const falsoE = criarBlingFalso({ pedidosDeVenda: [noBling(enviada.blingId)] });
      const recusada = await confirmarSemNotaNoBling(enviada.conferenciaId, { login: "zz", bling: falsoE });
      conferir("I-5: com notaEm a confirmação é recusada e nada muda", [recusada.ok, recusada.erro, (await confDe(enviada)).notaIncerta], [false, M.perdida, true]);
    }

    // O pedido do Bling nao mostra a nota depois do gerar-nfe (nao medido): o id gravado no pedido do Rise segura
    {
      const v = await vendaBling();
      const falso = criarBlingFalso({
        pedidosDeVenda: [noBling(v.blingId)],
        ligarNotaAoPedido: false,
        falhas: [{ metodo: "POST", caminho: "/nfe/", lancar: "Falha ao chamar https://api.bling.com.br/Api/v3/nfe/1/enviar: This operation was aborted", vezes: 1 }],
      });
      const r = await emitir(v, falso);
      conferir("enviar sem resposta: incerta com o id guardado", [r.ok, (await confDe(v)).notaIncerta, (await nfDe(v))?.status, (await nfDe(v))?.idExterno !== null], [false, true, "pendente", true]);
      const verificar = await atualizarNotaDaConferencia(v.conferenciaId, { bling: falso });
      conferir("Verificar pelo id guardado", [verificar.achou, (await confDe(v)).notaIncerta], [true, false]);
      const r2 = await emitir(v, falso);
      conferir("Gerar retoma pelo id guardado", [r2.ok, gerou(falso), enviou(falso), (await nfDe(v))?.status], [true, 1, 2, "autorizada"]);
    }

    // Durante o POST do gerar-nfe a venda ja esta "incerta" (se o processo cair ali, ninguem gera outra), e um Verificar
    // nesse instante nao a apaga (a emissao esta em curso)
    {
      const v = await vendaBling();
      const falso = criarBlingFalso({ pedidosDeVenda: [noBling(v.blingId)] });
      const visto = {};
      const espiao = {
        ...falso,
        post: async (caminho, corpo) => {
          if (/gerar-nfe$/.test(caminho)) {
            await atualizarNotaDaConferencia(v.conferenciaId, { bling: falso });
            const c = await confDe(v);
            Object.assign(visto, { incerta: c.notaIncerta, trava: c.notaEmissaoEm !== null });
          }
          return falso.post(caminho, corpo);
        },
      };
      const r = await emitir(v, espiao);
      conferir("no ar do gerar-nfe: incerta e trava gravadas, o Verificar não apaga", [visto, r.ok, (await confDe(v)).notaIncerta], [{ incerta: true, trava: true }, true, false]);
    }

    // gerar-nfe respondeu sem o id: a nota pode existir -> incerta; `idNotaFiscal` tambem vale
    {
      const v = await vendaBling();
      const falso = criarBlingFalso({ pedidosDeVenda: [noBling(v.blingId)] });
      const semId = { ...falso, post: async (caminho, corpo) => (/gerar-nfe$/.test(caminho) ? { ok: true, status: 200, dados: { data: {} } } : falso.post(caminho, corpo)) };
      const r = await emitir(v, semId);
      conferir("gerar sem id: incerta", [r.ok, (await confDe(v)).notaIncerta], [false, true]);
      const v2 = await vendaBling();
      const falso2 = criarBlingFalso({ pedidosDeVenda: [noBling(v2.blingId)] });
      const comOutroNome = {
        ...falso2,
        post: async (caminho, corpo) => {
          const resposta = await falso2.post(caminho, corpo);
          return /gerar-nfe$/.test(caminho) ? { ...resposta, dados: { data: { idNotaFiscal: resposta.dados.data.id } } } : resposta;
        },
      };
      conferir("gerar com idNotaFiscal vale", [(await emitir(v2, comOutroNome)).ok, (await nfDe(v2))?.status], [true, "autorizada"]);
    }

    // -----------------------------------------------------------------------
    // Buscar nota (entrega 3a, Task 3b): a nota emitida FORA do Rise, achada so por leitura, nos tres canais
    // -----------------------------------------------------------------------
    console.log("\nBuscar nota");
    {
      const { buscarNotaDaConferencia } = await import("../src/lib/conferencia/banco.js");
      const { relerConferidasSemNota, precisaRelerNotas, INTERVALO_RELER_NOTAS_MS } = await import("../src/lib/pedidos/leitura.js");
      const { criarMLFalso } = await import("./lib/mlFalso.js");
      const { criarLojaIntegradaFalsa } = await import("./lib/lojaIntegradaFalsa.js");
      const { readFileSync } = await import("node:fs");
      const fx = (nome) => JSON.parse(readFileSync(new URL(`./lib/fixtures/pedidos/${nome}.json`, import.meta.url), "utf8"));
      // A releitura normaliza o pedido de verdade: o Bling falso precisa das formas e das situacoes (as da fixture dos pedidos).
      const blingComApoio = (opcoes) => criarBlingFalso({ formasDePagamento: fx("bling-formas").data, situacoesDeVenda: fx("bling-situacoes"), ...opcoes });
      const noBlingLido = (blingId, notaId) => ({ ...noBling(blingId, notaId), situacao: { id: 6, valor: 6 } });
      const notaAutorizada = (id, numero) => ({ id, numero: String(numero), serie: 1, situacao: 5, chaveAcesso: "5".repeat(44) });

      // Bling: nota autorizada que o painel do Bling emitiu (nenhum POST), grava no pedido e dispara o gancho
      {
        const v = await vendaBling();
        const falso = blingComApoio({ pedidosDeVenda: [noBlingLido(v.blingId, 21000000990)], notas: [notaAutorizada(21000000990, 4200)] });
        const ganchos = [];
        const r = await buscarNotaDaConferencia(v.conferenciaId, { bling: falso, aoAutorizar: async (id) => ganchos.push(id) });
        const nf = await nfDe(v);
        const c = await confDe(v);
        conferir("buscar Bling: achou e gravou no pedido", [r.ok, r.achou, nf?.numero, nf?.status, c.notaOrigem], [true, true, "4200", "autorizada", "CANAL"]);
        conferir("buscar Bling: só leitura e o gancho uma vez", [posts(falso), ganchos], [0, [v.conferenciaId]]);
        const outra = await buscarNotaDaConferencia(v.conferenciaId, { bling: falso, aoAutorizar: async (id) => ganchos.push(id) });
        conferir("buscar de novo: não repete o gancho", [outra.achou, ganchos.length], [true, 1]);
      }

      // Bling: nota incerta de uma emissao do Rise que o canal ja tem: a duvida some, a origem RISE fica
      {
        const v = await vendaBling({ conferencia: { notaOrigem: "RISE", notaIncerta: true, notaErro: "Não sei se o Bling criou a nota. Clique em Verificar." } });
        const falso = blingComApoio({ pedidosDeVenda: [noBlingLido(v.blingId, 21000000991)], notas: [notaAutorizada(21000000991, 4201)] });
        const r = await buscarNotaDaConferencia(v.conferenciaId, { bling: falso });
        const c = await confDe(v);
        conferir("buscar: origem RISE não é trocada; a dúvida e o erro saem", [r.achou, c.notaOrigem, c.notaIncerta, c.notaErro], [true, "RISE", false, null]);
      }

      // Bling sem nota: achou false e nada gravado
      {
        const v = await vendaBling();
        const antes = await prisma.conferenciaDeVenda.findUnique({ where: { id: v.conferenciaId } });
        const falso = blingComApoio({ pedidosDeVenda: [noBlingLido(v.blingId)] });
        const ganchos = [];
        const r = await buscarNotaDaConferencia(v.conferenciaId, { bling: falso, aoAutorizar: async (id) => ganchos.push(id) });
        const depois = await confDe(v);
        conferir("buscar sem nota: achou false, nada gravado", [r.ok, r.achou, await nfDe(v), depois.notaOrigem, depois.atualizadaEm.getTime() === antes.atualizadaEm.getTime(), ganchos, posts(falso)], [true, false, null, null, true, [], 0]);
      }

      // Nota achada mas ainda pendente: grava o estado, achou false, sem gancho
      {
        const v = await vendaBling();
        const falso = blingComApoio({ pedidosDeVenda: [noBlingLido(v.blingId, 21000000992)], notas: [{ id: 21000000992, numero: "4202", serie: 1, situacao: 1 }] });
        const ganchos = [];
        const r = await buscarNotaDaConferencia(v.conferenciaId, { bling: falso, aoAutorizar: async (id) => ganchos.push(id) });
        conferir("buscar pendente: grava a situação, não conta como achada", [r.achou, (await nfDe(v))?.status, (await confDe(v)).notaOrigem, ganchos], [false, "pendente", null, []]);
      }

      // Emissao do Rise em curso: nao mexe
      {
        const v = await vendaBling({ conferencia: { notaEmissaoEm: new Date() } });
        const falso = blingComApoio({ pedidosDeVenda: [noBlingLido(v.blingId, 21000000993)], notas: [notaAutorizada(21000000993, 4203)] });
        const r = await buscarNotaDaConferencia(v.conferenciaId, { bling: falso });
        conferir("buscar com emissão em curso: recusa e não lê", [r.ok, r.erro, falso.chamadas.length], [false, M.emAndamento, 0]);
      }

      // Mercado Livre: a fatura do emissor (invoices/orders). Nao dispara o e-mail (o ML entrega a nota sozinho).
      {
        const ordem = (id) => ({ ...fx("ml-order"), id });
        const fatura = { ...fx("ml-invoice"), order_id: 2000099001 };
        const v = await vendaBling({ origem: "MERCADO_LIVRE" });
        await prisma.pedidoDeVenda.update({ where: { id: v.pedidoId }, data: { idExterno: "2000099001" } });
        const ml = criarMLFalso({ pedidos: [ordem(2000099001)], envios: [fx("ml-shipment")], custosDosEnvios: { 40000000001: fx("ml-shipment-costs") }, faturas: [fatura] });
        const ganchos = [];
        const r = await buscarNotaDaConferencia(v.conferenciaId, { ml, aoAutorizar: async (id) => ganchos.push(id) });
        const nf = await nfDe(v);
        conferir("buscar ML: achou a fatura, origem CANAL, sem gancho", [r.ok, r.achou, nf?.numero, nf?.status, (await confDe(v)).notaOrigem, ganchos], [true, true, "1234", "authorized", "CANAL", []]);

        const v2 = await vendaBling({ origem: "MERCADO_LIVRE" });
        await prisma.pedidoDeVenda.update({ where: { id: v2.pedidoId }, data: { idExterno: "2000099002" } });
        const ml2 = criarMLFalso({ pedidos: [ordem(2000099002)], envios: [fx("ml-shipment")], custosDosEnvios: { 40000000001: fx("ml-shipment-costs") }, faturas: [] });
        const r2 = await buscarNotaDaConferencia(v2.conferenciaId, { ml: ml2 });
        conferir("buscar ML sem fatura: achou false, nada gravado", [r2.ok, r2.achou, await nfDe(v2), (await confDe(v2)).notaOrigem], [true, false, null, null]);
      }

      // Conferencia que nao existe
      conferir("buscar: conferência inexistente", (await buscarNotaDaConferencia("nao-existe", {})).erro, M.naoAchada);

      // Rotina do worker: so as concluidas nos ultimos 7 dias, sem nota autorizada nem duvida, as mais antigas primeiro, ate 20
      {
        const agora = new Date();
        const minutos = (n) => new Date(agora.getTime() - n * 60000);
        const dias = (n) => new Date(agora.getTime() - n * 86400000);
        const falsos = [];
        const novas = [];
        for (let i = 0; i < 22; i += 1) {
          // i = 0 e a mais antiga das recentes; todas tem a nota autorizada no Bling falso
          const v = await vendaBling({ conferencia: { concluidaEm: minutos(1000 - i) } });
          falsos.push([v.blingId, 21000001000 + i, 4300 + i]);
          novas.push(v);
        }
        const velha = await vendaBling({ conferencia: { concluidaEm: dias(8) } });
        falsos.push([velha.blingId, 21000001100, 4400]);
        const duvida = await vendaBling({ conferencia: { concluidaEm: minutos(2000), notaIncerta: true } });
        falsos.push([duvida.blingId, 21000001101, 4401]);
        const jaTem = await vendaBling({ conferencia: { concluidaEm: minutos(3000) } });
        await prisma.pedidoDeVenda.update({ where: { id: jaTem.pedidoId }, data: { nf: { origem: "BLING", idExterno: "21000001102", numero: "4402", serie: "1", status: "autorizada" } } });
        const aberta = await vendaBling({ conferencia: { situacao: "ABERTA", concluidaEm: null } });
        falsos.push([aberta.blingId, 21000001103, 4403]);
        const falso = blingComApoio({ pedidosDeVenda: falsos.map(([b, n]) => noBlingLido(b, n)), notas: falsos.map(([, n, num]) => notaAutorizada(n, num)) });
        const ganchos = [];
        // So as vendas deste bloco (o banco do PC pode ter conferencias de verdade) e os tres canais FALSOS: nada sai para a rede.
        const todas = [...novas, velha, duvida, jaTem, aberta].map((v) => v.conferenciaId);
        const comuns = { ml: criarMLFalso({ pedidos: [] }), li: criarLojaIntegradaFalsa({ pedidos: [] }), agora, limite: 20, conferenciaIds: todas };
        const r = await relerConferidasSemNota({ ...comuns, bling: falso, aoAutorizar: async (id) => ganchos.push(id) });
        const comNota = [];
        for (const v of novas) comNota.push((await nfDe(v))?.status === "autorizada");
        // A fila gira: nunca lidas primeiro e, entre elas, a mais nova primeiro (as 2 mais antigas ficam para a volta seguinte).
        conferir("rotina: relê 20 (as nunca lidas, mais novas primeiro) e para", [r.conferidos, comNota.filter(Boolean).length, comNota.slice(2).every(Boolean), comNota[0], comNota[1]], [20, 20, true, false, false]);
        conferir("rotina: gancho de cada nota achada", ganchos.length, 20);
        conferir("rotina: fora dos 7 dias, em dúvida, já com nota e aberta não são lidas", [await nfDe(velha), await nfDe(duvida), (await nfDe(jaTem))?.numero, await nfDe(aberta)], [null, null, "4402", null]);
        const segunda = await relerConferidasSemNota({ ...comuns, bling: falso });
        conferir("rotina: a volta seguinte pega as 2 que sobraram", [segunda.conferidos, (await nfDe(novas[0]))?.status, (await nfDe(novas[1]))?.status], [2, "autorizada", "autorizada"]);
        const erro = await relerConferidasSemNota({ ...comuns, bling: { get: async () => { throw new Error("rede caiu"); } } }).catch((e) => ({ lancou: e.message }));
        conferir("rotina: nunca lança", erro.lancou, undefined);
      }

      // A fila gira: 25 vendas antigas que nunca ganham nota nao seguram uma venda mais nova com a nota emitida a mao
      {
        const agora = new Date();
        const minutos = (n) => new Date(agora.getTime() - n * 60000);
        const paradas = [];
        for (let i = 0; i < 25; i += 1) paradas.push(await vendaBling({ conferencia: { concluidaEm: minutos(5000 + i) } }));
        const base = paradas.map((v) => noBlingLido(v.blingId));
        const falso1 = blingComApoio({ pedidosDeVenda: base });
        const comuns = { ml: criarMLFalso({ pedidos: [] }), li: criarLojaIntegradaFalsa({ pedidos: [] }), agora, limite: 20 };
        const ids = paradas.map((v) => v.conferenciaId);
        const v1 = await relerConferidasSemNota({ ...comuns, bling: falso1, conferenciaIds: ids });
        conferir("fila gira: 1a volta lê 20 das paradas, nada achado", [v1.conferidos, v1.achadas], [20, 0]);
        const nova = await vendaBling({ conferencia: { concluidaEm: minutos(10) } });
        const falso2 = blingComApoio({ pedidosDeVenda: [...base, noBlingLido(nova.blingId, 21000002000)], notas: [notaAutorizada(21000002000, 4500)] });
        const v2 = await relerConferidasSemNota({ ...comuns, bling: falso2, conferenciaIds: [...ids, nova.conferenciaId] });
        conferir("fila gira: a venda mais nova com a nota à mão entra na 2a volta", [v2.achadas, (await nfDe(nova))?.numero], [1, "4500"]);
        const semLeitura = await prisma.conferenciaDeVenda.count({ where: { id: { in: ids }, notaBuscadaEm: null } });
        conferir("fila gira: as 5 que sobraram também foram lidas na 2a volta", semLeitura, 0);
      }

      // -------------------------------------------------------------------------
      // Informar nota pelo XML (entrega 3a, Task 3c): a nota emitida onde o Rise nao le (painel da LI, canal fora do ar)
      // -------------------------------------------------------------------------
      console.log("\nInformar nota pelo XML");
      {
        const { informarNotaPeloXml, arquivosDaNota } = await import("../src/lib/conferencia/banco.js");
        const { lerDadosDaEmpresa } = await import("../src/lib/compras/empresa.js");
        const { lerPedidoDaOrigem } = await import("../src/lib/pedidos/leitura.js");
        const { aplicarPedidoLido } = await import("../src/lib/pedidos/banco.js");
        const { clienteML } = await import("../src/lib/canaisDeVenda/ml/cliente.js");
        const { existsSync, rmSync, readFileSync: lerArq } = await import("node:fs");
        const empresa = await lerDadosDaEmpresa();
        const cnpjDaEmpresa = String(empresa?.cnpj ?? "").replace(/\D/g, "");
        conferir("a empresa de teste tem CNPJ", cnpjDaEmpresa.length, 14);
        const CHAVES = [];
        const chaveNova = (n) => {
          const c = `9999${String(n).padStart(40, "0")}`;
          CHAVES.push(c);
          return c;
        };
        // `dest` (opcional): { cpf | cnpj, nome } do destinatario da nota (revisao final, I-3).
        const destDe = (dest) => (dest ? `<dest>${dest.cnpj ? `<CNPJ>${dest.cnpj}</CNPJ>` : ""}${dest.cpf ? `<CPF>${dest.cpf}</CPF>` : ""}${dest.nome ? `<xNome>${dest.nome}</xNome>` : ""}<enderDest><xLgr>Rua A</xLgr></enderDest></dest>` : "");
        const xmlDe = ({ chave, numero = "4521", serie = "1", cnpj = cnpjDaEmpresa, valor = "150.00", dest = null }) =>
          Buffer.from(`<?xml version="1.0" encoding="UTF-8"?><nfeProc xmlns="http://www.portalfiscal.inf.br/nfe" versao="4.00"><NFe><infNFe Id="NFe${chave}" versao="4.00"><ide><serie>${serie}</serie><nNF>${numero}</nNF><dhEmi>2026-12-06T10:00:00-03:00</dhEmi></ide><emit><CNPJ>${cnpj}</CNPJ><xNome>4HOBBY</xNome></emit>${destDe(dest)}<total><ICMSTot><vNF>${valor}</vNF></ICMSTot></total></infNFe></NFe></nfeProc>`);
        const pdfOk = Buffer.from("%PDF-1.4\n% zz\n");
        const comTotal = async (v, total = 150) => {
          await prisma.pedidoDeVenda.update({ where: { id: v.pedidoId }, data: { total } });
          return v;
        };
        const ganchos = [];
        const aoAutorizar = async (id) => ganchos.push(id);
        const informar = (v, arquivos, opcoes = {}) => informarNotaPeloXml(v.conferenciaId, arquivos, { login: "zz", aoAutorizar, ...opcoes });
        try {
          // XML valido, sem PDF: grava numero, serie e chave, o aviso e o gancho (Bling)
          {
            const v = await comTotal(await vendaBling());
            const chave = chaveNova(1);
            const r = await informar(v, { xml: xmlDe({ chave }) });
            const nf = await nfDe(v);
            const c = await confDe(v);
            conferir("informar: grava número, série, chave e situação", [r.ok, nf?.numero, nf?.serie, nf?.chave, nf?.status, nf?.origem, nf?.manual], [true, "4521", "1", chave, "autorizada", "BLING", true]);
            conferir("informar: origem MANUAL, quem, quando, sem erro", [c.notaOrigem, c.notaPor, c.notaEm !== null, c.notaErro, c.notaIncerta], ["MANUAL", "zz", true, null, false]);
            conferir("informar: arquivos gravados e o aviso do PDF", [existsSync(`dados/notas/${chave}.xml`), existsSync(`dados/notas/${chave}.pdf`), c.notaArquivos?.xml, c.notaArquivos?.pdf, r.aviso], [true, false, `dados/notas/${chave}.xml`, null, "PDF não informado."]);
            conferir("informar: gancho do e-mail uma vez", ganchos, [v.conferenciaId]);

            // I-5: o Informar tira a marca do gerar-nfe sem resposta (a nota existe: a que a pessoa anexou)
            const marcada = await comTotal(await vendaBling({ conferencia: { notaIncerta: true, notaErro: "marca do gerar-nfe sem resposta" } }));
            const rm = await informar(marcada, { xml: xmlDe({ chave: chaveNova(90) }) });
            conferir("I-5: Informar nota tira a marca do gerar-nfe sem resposta", [rm.ok, (await confDe(marcada)).notaIncerta, (await confDe(marcada)).notaErro], [true, false, null]);

            // A leitura de 5 min do pedido (sem nota no canal) nao apaga a nota informada a mao, que nao tem idExterno
            const falso = blingComApoio({ pedidosDeVenda: [noBlingLido(v.blingId)] });
            const lido = await lerPedidoDaOrigem("BLING", String(v.blingId), { bling: falso });
            await aplicarPedidoLido(lido, { cliente: clienteML() });
            const depois = await nfDe(v);
            conferir("a leitura sem nota não apaga a nota manual (R8)", [depois?.numero, depois?.chave, depois?.manual, depois?.idExterno], ["4521", chave, true, null]);

            // Uma leitura do canal que traz OUTRA nota (chave B) troca a nota da venda: os arquivos da chave A nao podem
            // continuar valendo (o e-mail ao cliente mandaria os arquivos de outra nota)
            conferir("arquivos da nota valem enquanto a chave é a mesma", (arquivosDaNota(await confDe(v), { nf: depois }))?.xml, `dados/notas/${chave}.xml`);
            const falsoB = blingComApoio({ pedidosDeVenda: [noBlingLido(v.blingId, 21000000995)], notas: [notaAutorizada(21000000995, 4600)] });
            const achouB = await buscarNotaDaConferencia(v.conferenciaId, { bling: falsoB });
            const nfB = await nfDe(v);
            conferir("o canal trouxe outra nota e ela vale", [achouB.achou, nfB?.chave === chave], [true, false]);
            conferir("depois da troca de chave os arquivos antigos não são oferecidos", arquivosDaNota(await confDe(v), { nf: nfB }), null);
            conferir("sem nota ou sem arquivos: nada", [arquivosDaNota(null, { nf: nfB }), arquivosDaNota({ notaArquivos: null }, { nf: nfB })], [null, null]);
          }

          // Com PDF: os dois arquivos; LI tambem recebe o gancho; ML nao
          {
            const antes = ganchos.length;
            const v = await comTotal(await vendaBling({ origem: "LOJA_INTEGRADA" }));
            const chave = chaveNova(2);
            const r = await informar(v, { xml: xmlDe({ chave }), pdf: pdfOk });
            const c = await confDe(v);
            conferir("informar com PDF: sem aviso e os dois arquivos", [r.ok, r.aviso ?? null, c.notaArquivos?.pdf, existsSync(`dados/notas/${chave}.pdf`), lerArq(`dados/notas/${chave}.pdf`).subarray(0, 4).toString()], [true, null, `dados/notas/${chave}.pdf`, true, "%PDF"]);
            conferir("informar LI: nf da LI e gancho", [(await nfDe(v))?.origem, ganchos.length - antes], ["LOJA_INTEGRADA", 1]);
            const vml = await comTotal(await vendaBling({ origem: "MERCADO_LIVRE" }));
            const rml = await informar(vml, { xml: xmlDe({ chave: chaveNova(3) }) });
            conferir("informar ML: grava e não dispara o e-mail", [rml.ok, (await nfDe(vml))?.origem, ganchos.length - antes], [true, "MERCADO_LIVRE", 1]);
          }

          // I-3: o XML de OUTRA venda do mesmo total (outro comprador) e recusado, sem gravar nada
          {
            const comDoc = await comTotal(await vendaBling());
            await prisma.pedidoDeVenda.update({ where: { id: comDoc.pedidoId }, data: { documentoDoComprador: "123.456.789-09", nomeDoComprador: "José da Silva" } });
            const chaveOutra = chaveNova(91);
            const r = await informar(comDoc, { xml: xmlDe({ chave: chaveOutra, dest: { cpf: "98765432100", nome: "MARIA SOUZA" } }) });
            conferir("I-3: mesmo total, outro CPF: recusa e nada grava", [r.ok, r.erro, await nfDe(comDoc), existsSync(`dados/notas/${chaveOutra}.xml`)], [false, "A nota é de outro destinatário (CPF/CNPJ 987.***.***-00), não do comprador desta venda.", null, false]);
            const semDest = await informar(comDoc, { xml: xmlDe({ chave: chaveNova(92) }) });
            conferir("I-3: venda com CPF e XML sem destinatário: recusa", [semDest.ok, await nfDe(comDoc)], [false, null]);
            const certo = await informar(comDoc, { xml: xmlDe({ chave: chaveNova(93), dest: { cpf: "12345678909", nome: "JOSE DA SILVA" } }) });
            conferir("I-3: mesmo comprador (CPF só com dígitos): aceita", [certo.ok, (await nfDe(comDoc))?.numero], [true, "4521"]);

            // Sem documento na venda: o nome, sem acento, caixa nem espacos
            const semDoc = await comTotal(await vendaBling());
            await prisma.pedidoDeVenda.update({ where: { id: semDoc.pedidoId }, data: { nomeDoComprador: "Ana  Lúcia Prado" } });
            const nomeOutro = await informar(semDoc, { xml: xmlDe({ chave: chaveNova(94), dest: { cpf: "11122233344", nome: "CARLOS PEREIRA" } }) });
            conferir("I-3: sem documento, nome de outra pessoa: recusa", [nomeOutro.ok, /outro destinatário/.test(nomeOutro.erro ?? ""), await nfDe(semDoc)], [false, true, null]);
            const nomeIgual = await informar(semDoc, { xml: xmlDe({ chave: chaveNova(95), dest: { cpf: "11122233344", nome: "ANA LUCIA PRADO" } }) });
            conferir("I-3: sem documento, o mesmo nome sem acento: aceita", nomeIgual.ok, true);

            // O documento do cliente vinculado tambem vale
            const doCliente = await comTotal(await vendaBling());
            const cliente = await prisma.cliente.create({ data: { nome: "ZZ-CONF Cliente", tipoPessoa: "JURIDICA", documento: "00.000.000/0099-99" } });
            await prisma.pedidoDeVenda.update({ where: { id: doCliente.pedidoId }, data: { clienteId: cliente.id } });
            const outraEmpresa = await informar(doCliente, { xml: xmlDe({ chave: chaveNova(96), dest: { cnpj: "99888777000166", nome: "ZZ-CONF Cliente" } }) });
            conferir("I-3: CNPJ do cliente vinculado diferente: recusa", outraEmpresa.ok, false);
            const mesma = await informar(doCliente, { xml: xmlDe({ chave: chaveNova(97), dest: { cnpj: "00000000009999", nome: "ZZ-CONF Cliente" } }) });
            conferir("I-3: CNPJ do cliente vinculado igual: aceita", mesma.ok, true);
            await prisma.pedidoDeVenda.update({ where: { id: doCliente.pedidoId }, data: { clienteId: null } });
            await prisma.cliente.delete({ where: { id: cliente.id } });
          }

          // Recusas
          {
            const v = await comTotal(await vendaBling());
            const chave = chaveNova(4);
            const outraEmpresa = await informar(v, { xml: xmlDe({ chave, cnpj: "11222333000181" }) });
            conferir("CNPJ de outra empresa recusado, nada gravado", [outraEmpresa.ok, /CNPJ/.test(outraEmpresa.erro ?? ""), await nfDe(v), existsSync(`dados/notas/${chave}.xml`)], [false, true, null, false]);
            const semForcar = await informar(v, { xml: xmlDe({ chave, valor: "199.90" }) });
            conferir("valor diferente recusado com o motivo", [semForcar.ok, /199,90/.test(semForcar.erro ?? ""), /150,00/.test(semForcar.erro ?? ""), semForcar.podeForcar, await nfDe(v)], [false, true, true, true, null]);
            const dentro = await informar(v, { xml: xmlDe({ chave, valor: "150.04" }) });
            conferir("diferença de até R$0,05 passa", dentro.ok, true);
            const v2 = await comTotal(await vendaBling());
            const chave2 = chaveNova(5);
            const forcado = await informar(v2, { xml: xmlDe({ chave: chave2, valor: "199.90" }) }, { forcarValor: true });
            conferir("Usar assim mesmo grava o valor diferente", [forcado.ok, (await nfDe(v2))?.chave], [true, chave2]);
            const v3 = await comTotal(await vendaBling());
            const cnpjForcado = await informar(v3, { xml: xmlDe({ chave: chaveNova(6), cnpj: "11222333000181" }) }, { forcarValor: true });
            conferir("Usar assim mesmo nunca vale para o CNPJ", [cnpjForcado.ok, await nfDe(v3)], [false, null]);
            const repetida = await informar(v3, { xml: xmlDe({ chave }) }, { forcarValor: true });
            conferir("chave que já está em outra venda recusada, nem forçando", [repetida.ok, /outra venda/.test(repetida.erro ?? ""), repetida.podeForcar ?? false, await nfDe(v3)], [false, true, false, null]);
            const mesmaVenda = await informar(v, { xml: xmlDe({ chave, numero: "4522" }) });
            conferir("a mesma venda pode informar de novo a sua nota", [mesmaVenda.ok, (await nfDe(v))?.numero], [true, "4522"]);
            const naoXml = await informar(v3, { xml: Buffer.from("nao sou xml") });
            const outroXml = await informar(v3, { xml: Buffer.from('<?xml version="1.0"?><outro/>') });
            const semXml = await informar(v3, {});
            conferir("não é XML / não é NF-e / sem XML recusados", [naoXml.erro, outroXml.erro, semXml.erro], ["O arquivo não é um XML.", "O XML não é de uma NF-e.", "Anexe o XML da nota."]);
            const pdfRuim = await informar(v3, { xml: xmlDe({ chave: chaveNova(7) }), pdf: Buffer.from("isto nao e pdf") });
            conferir("PDF que não começa por %PDF recusado, nada gravado", [pdfRuim.erro, await nfDe(v3)], ["O PDF não é um PDF.", null]);
            const grande = await informar(v3, { xml: Buffer.concat([xmlDe({ chave: chaveNova(8) }), Buffer.alloc(5 * 1024 * 1024)]) });
            conferir("arquivo acima de 5 MB recusado", [grande.ok, /5 MB/.test(grande.erro ?? "")], [false, true]);
            const emCurso = await comTotal(await vendaBling({ conferencia: { notaEmissaoEm: new Date(Date.now() - 20_000) } }));
            const rEmCurso = await informar(emCurso, { xml: xmlDe({ chave: chaveNova(9) }) });
            conferir("emissão do Rise em curso recusa", [rEmCurso.ok, rEmCurso.erro, await nfDe(emCurso)], [false, M.emAndamento, null]);
            conferir("conferência inexistente", (await informarNotaPeloXml("nao-existe", { xml: xmlDe({ chave: chaveNova(10) }) }, {})).erro, M.naoAchada);
          }
        } finally {
          for (const c of CHAVES) for (const ext of ["xml", "pdf"]) rmSync(`dados/notas/${c}.${ext}`, { force: true });
        }
      }

      // -------------------------------------------------------------------------
      // E-mail da nota ao cliente (entrega 3a, Task 4): PDF e XML anexados, uma vez por nota, pelo estado e pelo gancho
      // -------------------------------------------------------------------------
      console.log("\nE-mail da nota");
      {
        const { enviarEmailDaNota, enviarEmailsDaNotaPendentes, rodarEmailsDaNota, aoAutorizarDaNota, esperarEmailsDoGancho, destinatariosDaNota } = await import("../src/lib/conferencia/emailDaNota.js");
        const { enviarEmail } = await import("../src/lib/email/enviar.js");
        const { avisosDevidos } = await import("../src/lib/telegram/avisos.js");
        const { writeFileSync, mkdirSync, rmSync, readFileSync: lerSync } = await import("node:fs");
        const ABERTA = { emailEnvio: true };
        const FECHADA = { emailEnvio: false };
        const falsoDeEmail = ({ atraso = 0, falha = null } = {}) => {
          const f = { chamadas: [] };
          f.sendMail = async (mensagem) => {
            f.chamadas.push(mensagem);
            if (atraso) await new Promise((r) => setTimeout(r, atraso));
            if (falha) throw new Error(falha);
            return { messageId: `zz-${f.chamadas.length}` };
          };
          return f;
        };
        const baixador = (mapa) => {
          const b = async (url) => {
            b.urls.push(url);
            if (!mapa[url]) throw new Error("link fora do ar");
            return mapa[url];
          };
          b.urls = [];
          return b;
        };
        const PDF_B = Buffer.from("%PDF-1.4 do canal");
        const XML_B = Buffer.from("<nfeProc>do canal</nfeProc>");
        const LINKS = { "https://exemplo.test/nf.pdf": PDF_B, "https://exemplo.test/nf.xml": XML_B };
        let ns = 0;
        const chaveDe = (n) => `8888${String(n).padStart(40, "0")}`;
        const vendaComNota = async ({ origem = "BLING", email = "cliente@exemplo.test", nf = {}, conferencia = {}, cliente = null } = {}) => {
          ns += 1;
          const v = await vendaBling({ origem, conferencia });
          await prisma.pedidoDeVenda.update({
            where: { id: v.pedidoId },
            data: {
              emailDoComprador: email,
              nomeDoComprador: "Maria Souza",
              nf: { origem, idExterno: "1", numero: "4182", serie: "1", chave: chaveDe(ns), status: "autorizada", urlPdf: "https://exemplo.test/nf.pdf", urlXml: "https://exemplo.test/nf.xml", xml: null, ...nf },
              ...(cliente ? { cliente: { create: cliente } } : {}),
            },
          });
          return v;
        };
        const numeroDaVenda = async (v) => (await prisma.pedidoDeVenda.findUnique({ where: { id: v.pedidoId } })).numeroDaVenda;
        const MIN = 60_000;
        const arquivosDeTeste = [];
        try {
          // Anexos, assunto e texto; resultado gravado
          {
            const v = await vendaComNota();
            const t = falsoDeEmail();
            const b = baixador(LINKS);
            const r = await enviarEmailDaNota(v.conferenciaId, { transporte: t, baixar: b, travas: ABERTA });
            const m = t.chamadas[0];
            const c = await confDe(v);
            conferir("e-mail: enviado", [r.ok, r.resultado, t.chamadas.length], [true, "ENVIADO", 1]);
            conferir("e-mail: anexos NF-4182.pdf e NF-4182.xml com o conteúdo", (m?.attachments ?? []).map((a) => [a.filename, a.contentType, a.content.toString()]), [["NF-4182.pdf", "application/pdf", PDF_B.toString()], ["NF-4182.xml", "application/xml", XML_B.toString()]]);
            conferir("e-mail: assunto e destinatário", [m?.subject, m?.to], [`Nota fiscal da sua compra na 4hobby (Venda ${await numeroDaVenda(v)})`, "cliente@exemplo.test"]);
            const linhas = String(m?.text ?? "").split("\n\n");
            conferir("e-mail: 4 linhas (nome, nota, anexos, assinatura)", [linhas.length, linhas[0], /nota fiscal 4182/.test(linhas[1]), /o PDF e o XML/.test(linhas[1]), linhas[3]], [4, "Olá, Maria!", true, true, "Equipe 4hobby"]);
            conferir("e-mail: resultado, quando, tentativa e sem próxima", [c.emailDaNotaResultado, c.emailDaNotaEm !== null, c.emailDaNotaTentativas, c.emailDaNotaProximaEm], ["ENVIADO", true, 1, null]);

            // Uma vez por nota; reenviar manda de novo
            const outra = await enviarEmailDaNota(v.conferenciaId, { transporte: t, baixar: b, travas: ABERTA });
            conferir("e-mail: segunda chamada não manda", [outra.jaTratado, outra.resultado, t.chamadas.length], [true, "ENVIADO", 1]);
            const de = await enviarEmailDaNota(v.conferenciaId, { reenviar: true, transporte: t, baixar: b, travas: ABERTA });
            conferir("e-mail: reenviar manda", [de.resultado, t.chamadas.length], ["ENVIADO", 2]);
          }

          // Trava fechada, sem e-mail, canal ML e nota que nao esta autorizada
          {
            const v = await vendaComNota();
            const t = falsoDeEmail();
            const b = baixador(LINKS);
            const r = await enviarEmailDaNota(v.conferenciaId, { transporte: t, baixar: b, travas: FECHADA });
            conferir("e-mail: trava fechada grava TRAVA e não chama nada", [r.resultado, (await confDe(v)).emailDaNotaResultado, t.chamadas.length, b.urls.length], ["TRAVA", "TRAVA", 0, 0]);
            const deNovo = await enviarEmailDaNota(v.conferenciaId, { transporte: t, baixar: b, travas: ABERTA });
            conferir("e-mail: TRAVA não repete sozinha", [deNovo.jaTratado, t.chamadas.length], [true, 0]);

            const sem = await vendaComNota({ email: null });
            const rs = await enviarEmailDaNota(sem.conferenciaId, { transporte: t, baixar: b, travas: ABERTA });
            conferir("e-mail: cliente sem e-mail", [rs.resultado, (await confDe(sem)).emailDaNotaResultado, t.chamadas.length], ["SEM_EMAIL", "SEM_EMAIL", 0]);

            const ml = await vendaComNota({ origem: "MERCADO_LIVRE" });
            const rml = await enviarEmailDaNota(ml.conferenciaId, { transporte: t, baixar: b, travas: ABERTA });
            conferir("e-mail: ML nunca recebe (o ML manda a nota)", [rml.ok, rml.resultado, (await confDe(ml)).emailDaNotaResultado, t.chamadas.length], [false, null, null, 0]);

            const pendente = await vendaComNota({ nf: { status: "pendente" } });
            const rp = await enviarEmailDaNota(pendente.conferenciaId, { transporte: t, baixar: b, travas: ABERTA });
            conferir("e-mail: nota não autorizada não manda", [rp.ok, (await confDe(pendente)).emailDaNotaResultado, t.chamadas.length], [false, null, 0]);
            conferir("e-mail: conferência inexistente", (await enviarEmailDaNota("nao-existe", { travas: ABERTA })).ok, false);
          }

          // Destinatarios: e-mails da nota do cadastro, depois os do aviso de postagem; sem repetir; invalido sai
          {
            conferir("destinatários: nota, rastreio, comprador, sem repetir", destinatariosDaNota({ emailDoComprador: "a@x.test", cliente: { email: "c@x.test", emailsRastreio: [], emailsNotaFiscal: ["n@x.test", "A@X.test"] } }), ["n@x.test", "A@X.test"].slice(0, 2).concat(["a@x.test"]).filter((e, i, l) => l.findIndex((x) => x.toLowerCase() === e.toLowerCase()) === i));
            conferir("destinatários: o rastreio vale no lugar do comprador", destinatariosDaNota({ emailDoComprador: "a@x.test", cliente: { email: "c@x.test", emailsRastreio: ["r@x.test"], emailsNotaFiscal: [] } }), ["r@x.test"]);
            conferir("destinatários: inválido sai, sem cliente usa o comprador", [destinatariosDaNota({ emailDoComprador: "isto nao e email", cliente: null }), destinatariosDaNota({ emailDoComprador: "a@x.test", cliente: null })], [[], ["a@x.test"]]);
            // M-1: o e-mail do canal invalido nao esconde o do cliente corrigido (o Reenviar depois de corrigir o cadastro)
            conferir("M-1: e-mail do canal inválido, vale o do cliente", destinatariosDaNota({ emailDoComprador: "cliente@@canal", cliente: { email: "certo@cliente.test", emailsRastreio: [], emailsNotaFiscal: [] } }), ["certo@cliente.test"]);
            conferir("M-1: os dois válidos: o do canal primeiro, um só", destinatariosDaNota({ emailDoComprador: "a@x.test", cliente: { email: "c@x.test", emailsRastreio: [], emailsNotaFiscal: [] } }), ["a@x.test"]);
            conferir("M-1: nenhum válido: ninguém (SEM_EMAIL)", destinatariosDaNota({ emailDoComprador: "x", cliente: { email: "y@", emailsRastreio: [], emailsNotaFiscal: [] } }), []);
            const v = await vendaComNota({ email: null, cliente: { nome: "ZZ-CONF Cliente", tipoPessoa: "JURIDICA", emailsNotaFiscal: ["nota@empresa.test", "fiscal@empresa.test"] } });
            const t = falsoDeEmail();
            await enviarEmailDaNota(v.conferenciaId, { transporte: t, baixar: baixador(LINKS), travas: ABERTA });
            conferir("e-mail: vai a todos os e-mails da nota do cliente", t.chamadas[0]?.to, "nota@empresa.test, fiscal@empresa.test");
            await prisma.pedidoDeVenda.update({ where: { id: v.pedidoId }, data: { clienteId: null } });
            await prisma.cliente.deleteMany({ where: { nome: "ZZ-CONF Cliente" } });
          }

          // Links: http e IP interno viram FALHA sem baixar; o padrao passa pelo filtro da rede publica
          {
            const t = falsoDeEmail();
            const b = baixador(LINKS);
            const http = await vendaComNota({ nf: { urlPdf: "http://exemplo.test/nf.pdf" } });
            const rh = await enviarEmailDaNota(http.conferenciaId, { transporte: t, baixar: b, travas: ABERTA });
            conferir("link http:// vira FALHA sem baixar o PDF", [rh.resultado, /https/.test(rh.erro ?? ""), b.urls, t.chamadas.length], ["FALHA", true, ["https://exemplo.test/nf.xml"], 0]);
            const interno = await vendaComNota({ nf: { urlPdf: "https://127.0.0.1/nf.pdf", urlXml: "https://192.168.0.10/nf.xml" } });
            const ri = await enviarEmailDaNota(interno.conferenciaId, { transporte: t, travas: ABERTA });
            conferir("link de IP interno vira FALHA e nada sai", [ri.resultado, t.chamadas.length, (await confDe(interno)).emailDaNotaTentativas], ["FALHA", 0, 1]);
            const semLink = await vendaComNota({ nf: { urlPdf: null, urlXml: null } });
            const rsl = await enviarEmailDaNota(semLink.conferenciaId, { transporte: t, baixar: b, travas: ABERTA });
            conferir("sem PDF nem XML: FALHA (a leitura pode trazer depois)", [rsl.resultado, t.chamadas.length], ["FALHA", 0]);
            const soXml = await vendaComNota({ nf: { urlPdf: null } });
            const t2 = falsoDeEmail();
            await enviarEmailDaNota(soXml.conferenciaId, { transporte: t2, baixar: baixador(LINKS), travas: ABERTA });
            conferir("sem PDF: manda o XML sozinho e o texto diz", [t2.chamadas[0]?.attachments.map((a) => a.filename), /o XML da nota/.test(t2.chamadas[0]?.text ?? ""), /PDF/.test(t2.chamadas[0]?.text ?? "")], [["NF-4182.xml"], true, false]);
            const nfXml = await vendaComNota({ nf: { urlXml: null, xml: "<nfeProc>no pedido</nfeProc>" } });
            const t3 = falsoDeEmail();
            await enviarEmailDaNota(nfXml.conferenciaId, { transporte: t3, baixar: baixador(LINKS), travas: ABERTA });
            conferir("XML que veio no próprio campo do pedido é anexado", t3.chamadas[0]?.attachments.map((a) => [a.filename, a.content.toString()]), [["NF-4182.pdf", PDF_B.toString()], ["NF-4182.xml", "<nfeProc>no pedido</nfeProc>"]]);
          }

          // A nota do Bling guardada no Rise (28/12/2026): o link do PDF do Bling e uma pagina que pede o CNPJ
          {
            const { arquivoDaNotaDoBling, guardarNotasDoBling, xmlDaNotaDoBling } = await import("../src/lib/pedidos/notaGuardada.js");
            const { existsSync: existe, mkdtempSync, readdirSync } = await import("node:fs");
            const { tmpdir } = await import("node:os");
            const pasta = mkdtempSync(`${tmpdir()}/zz-notas-`);
            const LINK = "https://exemplo.test/nf.xml";
            const xmlDe = (chave, protocolo = true) =>
              Buffer.from(`<nfeProc><NFe><infNFe Id="NFe${chave}" versao="4.00"><ide><mod>55</mod><serie>1</serie><nNF>4182</nNF><dhEmi>2026-12-28T10:00:00-03:00</dhEmi></ide><emit><CNPJ>11222333000181</CNPJ><xNome>ZZ LOJA</xNome></emit><det nItem="1"><prod><cProd>P1</cProd><xProd>ZZ Item</xProd><uCom>UN</uCom><qCom>1.0000</qCom><vUnCom>10</vUnCom><vProd>10.00</vProd></prod></det><total><ICMSTot><vNF>10.00</vNF></ICMSTot></total></infNFe></NFe>${protocolo ? `<protNFe><infProt><chNFe>${chave}</chNFe><nProt>143260000000001</nProt></infProt></protNFe>` : ""}</nfeProc>`);
            const PAGINA = Buffer.from("<!DOCTYPE html><html>Informe o CNPJ</html>");
            try {
              const chave = chaveDe(9101);
              const nf = { origem: "BLING", chave, status: "autorizada", urlPdf: "https://exemplo.test/nf.pdf", urlXml: null, xml: LINK };
              const b = baixador({ [LINK]: xmlDe(chave), "https://exemplo.test/nf.pdf": PAGINA });
              const pdf = await arquivoDaNotaDoBling(nf, "pdf", { baixar: b, pasta });
              const xml = await arquivoDaNotaDoBling(nf, "xml", { baixar: b, pasta });
              conferir("nota guardada: PDF de verdade, XML igual e um só download, o do XML", [pdf.subarray(0, 4).toString(), xml.equals(xmlDe(chave)), b.urls, readdirSync(pasta)], ["%PDF", true, [LINK], [`${chave}.xml`]]);
              const semRede = await arquivoDaNotaDoBling({ ...nf, status: "cancelada" }, "pdf", { baixar: baixador({}), pasta });
              conferir("nota guardada: abre com o Bling fora do ar, e a cancelada sai diferente (com o aviso)", [semRede.subarray(0, 4).toString(), semRede.length > pdf.length], ["%PDF", true]);

              const falhaDe = (nota, mapa) => xmlDaNotaDoBling(nota, { baixar: baixador(mapa), pasta }).then(() => null, (erro) => erro.message);
              const outra = { ...nf, chave: chaveDe(9102) };
              conferir("nota guardada: página de site e XML de outra nota são recusados e nada é guardado", [await falhaDe(outra, { [LINK]: PAGINA }), await falhaDe(outra, { [LINK]: xmlDe(chave) }), existe(`${pasta}/${outra.chave}.xml`)], ["o Bling não devolveu o XML da nota", "o XML do Bling é de outra nota", false]);
              await xmlDaNotaDoBling(outra, { baixar: baixador({ [LINK]: xmlDe(outra.chave, false) }), pasta });
              conferir("nota guardada: sem o protocolo da Sefaz não fica guardada", existe(`${pasta}/${outra.chave}.xml`), false);
              await xmlDaNotaDoBling({ ...nf, chave: "../../fora" }, { baixar: baixador({ [LINK]: xmlDe(chave) }), pasta });
              conferir("nota guardada: chave que não é chave nunca vira nome de arquivo", readdirSync(pasta), [`${chave}.xml`]);

              // O e-mail: com o XML da nota, o PDF anexado e o montado, nunca a pagina do link
              const daVenda = chaveDe(9103);
              arquivosDeTeste.push(`dados/notas/${daVenda}.xml`);
              const v = await vendaComNota({ nf: { chave: daVenda } });
              const t = falsoDeEmail();
              await enviarEmailDaNota(v.conferenciaId, { transporte: t, baixar: baixador({ [LINK]: xmlDe(daVenda), "https://exemplo.test/nf.pdf": PAGINA }), travas: ABERTA });
              conferir("e-mail da nota do Bling: PDF montado e o XML", t.chamadas[0]?.attachments.map((a) => [a.filename, a.content.subarray(0, 4).toString()]), [["NF-4182.pdf", "%PDF"], ["NF-4182.xml", "<nfe"]]);
              const semNfe = await vendaComNota();
              const t2 = falsoDeEmail();
              await enviarEmailDaNota(semNfe.conferenciaId, { transporte: t2, baixar: baixador({ [LINK]: XML_B, "https://exemplo.test/nf.pdf": PAGINA }), travas: ABERTA });
              conferir("e-mail: página de site nunca vai como PDF", [t2.chamadas[0]?.attachments.map((a) => a.filename), /PDF/.test(t2.chamadas[0]?.text ?? "")], [["NF-4182.xml"], false]);

              // A passada do worker guarda a autorizada e pula a que ja esta na pasta
              const daPassada = chaveDe(9104);
              const w = await vendaComNota({ nf: { chave: daPassada } });
              await prisma.pedidoDeVenda.update({ where: { id: w.pedidoId }, data: { dataDaVenda: new Date() } });
              const mapa = { [LINK]: xmlDe(daPassada) };
              await guardarNotasDoBling({ limite: 500, baixar: baixador(mapa), pasta });
              const segunda = baixador(mapa);
              await guardarNotasDoBling({ limite: 500, baixar: segunda, pasta });
              conferir("passada: guarda a nota e não deixa arquivo pela metade", [existe(`${pasta}/${daPassada}.xml`), readdirSync(pasta).filter((nome) => nome.endsWith(".tmp")).length], [true, 0]);
            } finally {
              rmSync(pasta, { recursive: true, force: true });
            }
          }

          // Falha: agenda 10 min, 1 h, e na 3a encerra com o aviso no Telegram; a 4a nao acontece
          {
            const v = await vendaComNota();
            const t = falsoDeEmail({ falha: "SMTP fora do ar" });
            const b = baixador(LINKS);
            const t0 = new Date();
            const tentar = (agora) => enviarEmailDaNota(v.conferenciaId, { transporte: t, baixar: b, travas: ABERTA, agora });
            const r1 = await tentar(t0);
            const c1 = await confDe(v);
            conferir("falha 1: FALHA, 1 tentativa, próxima em 10 min", [r1.resultado, c1.emailDaNotaTentativas, c1.emailDaNotaProximaEm.getTime() - t0.getTime(), /SMTP fora do ar/.test(c1.emailDaNotaResultado)], ["FALHA", 1, 10 * MIN, true]);
            const cedo = await tentar(new Date(t0.getTime() + 5 * MIN));
            conferir("antes da hora não tenta", [cedo.jaTratado, t.chamadas.length], [true, 1]);
            const t1 = new Date(t0.getTime() + 10 * MIN);
            await tentar(t1);
            const c2 = await confDe(v);
            conferir("falha 2: próxima em 1 h", [t.chamadas.length, c2.emailDaNotaTentativas, c2.emailDaNotaProximaEm.getTime() - t1.getTime()], [2, 2, 60 * MIN]);
            conferir("sem o 3o: nenhum aviso ainda", (await avisosDevidos("emailDaNota", { agora: Date.now() })).some((a) => a.chave === `email-nota:${v.pedidoId}`), false);
            const t2 = new Date(t1.getTime() + 60 * MIN);
            await tentar(t2);
            const c3 = await confDe(v);
            conferir("falha 3: encerra, sem próxima", [t.chamadas.length, c3.emailDaNotaTentativas, c3.emailDaNotaProximaEm], [3, 3, null]);
            await tentar(new Date(t2.getTime() + 7 * 60 * MIN));
            conferir("a 4ª tentativa não acontece", t.chamadas.length, 3);
            const avisos = (await avisosDevidos("emailDaNota", { agora: Date.now() })).filter((a) => a.chave === `email-nota:${v.pedidoId}`);
            const { mensagemDoAviso } = await import("../src/lib/telegram/texto.js");
            const aviso = avisos[0] ? mensagemDoAviso("emailDaNota", avisos[0].dados).texto : "";
            conferir("aviso do Telegram: uma vez por venda, sem dado do cliente", [avisos.length, aviso.includes("Maria"), aviso.includes("exemplo.test"), aviso.includes(`venda ${await numeroDaVenda(v)}`)], [1, false, false, true]);
            const manual = await enviarEmailDaNota(v.conferenciaId, { reenviar: true, transporte: falsoDeEmail(), baixar: b, travas: ABERTA });
            conferir("depois de encerrar, Reenviar ainda funciona", manual.resultado, "ENVIADO");
            conferir("e o aviso some quando enviou", (await avisosDevidos("emailDaNota", { agora: Date.now() })).some((a) => a.chave === `email-nota:${v.pedidoId}`), false);
          }

          // Arquivos informados a mao vencem os links, mas so valem para a chave da nota ATUAL (R4/R12)
          {
            const pasta = "dados/notas";
            mkdirSync(pasta, { recursive: true });
            const chaveA = chaveDe(9001);
            const XML_A = Buffer.from("<nfeProc>MANUAL A</nfeProc>");
            const PDF_A = Buffer.from("%PDF-1.4 MANUAL A");
            writeFileSync(`${pasta}/${chaveA}.xml`, XML_A);
            writeFileSync(`${pasta}/${chaveA}.pdf`, PDF_A);
            arquivosDeTeste.push(`${pasta}/${chaveA}.xml`, `${pasta}/${chaveA}.pdf`);
            const v = await vendaComNota({ nf: { chave: chaveA, manual: true, urlPdf: null, urlXml: null }, conferencia: { notaOrigem: "MANUAL", notaArquivos: { chave: chaveA, xml: `${pasta}/${chaveA}.xml`, pdf: `${pasta}/${chaveA}.pdf` } } });
            const t = falsoDeEmail();
            const b = baixador(LINKS);
            await enviarEmailDaNota(v.conferenciaId, { transporte: t, baixar: b, travas: ABERTA });
            conferir("informada a mão: anexa os arquivos dela, sem baixar nada", [t.chamadas[0]?.attachments.map((a) => a.content.toString()), b.urls.length], [[PDF_A.toString(), XML_A.toString()], 0]);

            // O canal trouxe a nota B (outra chave, com os links dela): os arquivos de A NAO podem ir ao cliente
            const w = await vendaComNota({ nf: { chave: chaveDe(9002) }, conferencia: { notaOrigem: "MANUAL", notaArquivos: { chave: chaveA, xml: `${pasta}/${chaveA}.xml`, pdf: `${pasta}/${chaveA}.pdf` } } });
            const t2 = falsoDeEmail();
            const b2 = baixador(LINKS);
            await enviarEmailDaNota(w.conferenciaId, { transporte: t2, baixar: b2, travas: ABERTA });
            const conteudos = (t2.chamadas[0]?.attachments ?? []).map((a) => a.content.toString());
            conferir("chave trocada (manual A, canal B): vão os arquivos de B, nunca os de A", [conteudos, conteudos.includes(XML_A.toString()), conteudos.includes(PDF_A.toString()), b2.urls.length], [[PDF_B.toString(), XML_B.toString()], false, false, 2]);

            // Manual sem PDF: so o XML vai, sem tentar o PDF do canal
            rmSync(`${pasta}/${chaveA}.pdf`, { force: true });
            const x = await vendaComNota({ nf: { chave: chaveA, manual: true, urlPdf: null, urlXml: null }, conferencia: { notaOrigem: "MANUAL", notaArquivos: { chave: chaveA, xml: `${pasta}/${chaveA}.xml`, pdf: null } } });
            const t3 = falsoDeEmail();
            await enviarEmailDaNota(x.conferenciaId, { transporte: t3, baixar: baixador(LINKS), travas: ABERTA });
            conferir("manual sem PDF: só o XML, e o texto não promete o PDF", [t3.chamadas[0]?.attachments.map((a) => a.filename), /PDF/.test(t3.chamadas[0]?.text ?? "")], [["NF-4182.xml"], false]);

            // Caminho gravado fora da pasta das notas nunca e lido
            const y = await vendaComNota({ nf: { chave: chaveA, manual: true, urlPdf: null, urlXml: null }, conferencia: { notaOrigem: "MANUAL", notaArquivos: { chave: chaveA, xml: "package.json", pdf: null } } });
            const t4 = falsoDeEmail();
            const ry = await enviarEmailDaNota(y.conferenciaId, { transporte: t4, baixar: baixador(LINKS), travas: ABERTA });
            conferir("caminho fora de dados/notas é recusado", [ry.resultado, t4.chamadas.length], ["FALHA", 0]);
          }

          // Duas chamadas ao mesmo tempo (gancho e worker): o transporte e chamado uma vez
          {
            const v = await vendaComNota();
            const t = falsoDeEmail({ atraso: 80 });
            const b = baixador(LINKS);
            const [a, c] = await Promise.all([enviarEmailDaNota(v.conferenciaId, { transporte: t, baixar: b, travas: ABERTA }), enviarEmailDaNota(v.conferenciaId, { transporte: t, baixar: b, travas: ABERTA })]);
            conferir("concorrência: o transporte é chamado uma vez", [t.chamadas.length, [a, c].filter((r) => r.jaTratado).length, [a, c].filter((r) => r.resultado === "ENVIADO" && !r.jaTratado).length], [1, 1, 1]);
            const tres = await Promise.all([1, 2, 3].map(() => enviarEmailDaNota(v.conferenciaId, { reenviar: true, transporte: falsoDeEmail({ atraso: 50 }), baixar: b, travas: ABERTA })));
            conferir("reenviar em corrida: só um ganha a reserva", tres.filter((r) => !r.jaTratado).length, 1);
            // Reserva que ninguem concluiu volta a valer
            const preso = await vendaComNota({ conferencia: { emailDaNotaResultado: "ENVIANDO", emailDaNotaEm: new Date(Date.now() - 10 * MIN) } });
            const tp = falsoDeEmail();
            const rp = await enviarEmailDaNota(preso.conferenciaId, { transporte: tp, baixar: b, travas: ABERTA });
            const recente = await vendaComNota({ conferencia: { emailDaNotaResultado: "ENVIANDO", emailDaNotaEm: new Date() } });
            const rr = await enviarEmailDaNota(recente.conferenciaId, { transporte: tp, baixar: b, travas: ABERTA });
            conferir("reserva velha (processo morto) volta a valer; a recente não", [rp.resultado, rr.jaTratado, tp.chamadas.length], ["ENVIADO", true, 1]);
          }

          // A passada do worker, por estado (R11)
          {
            const desde = new Date(Date.now() + 1000);
            const noFuturo = (extra = {}) => ({ concluidaEm: new Date(desde.getTime() + 1000), ...extra });
            const bling = await vendaComNota({ conferencia: noFuturo() });
            const li = await vendaComNota({ origem: "LOJA_INTEGRADA", conferencia: noFuturo() });
            const ml = await vendaComNota({ origem: "MERCADO_LIVRE", conferencia: noFuturo() });
            const pendente = await vendaComNota({ nf: { status: "pendente" }, conferencia: noFuturo() });
            const antiga = await vendaComNota({ conferencia: { concluidaEm: new Date(desde.getTime() - 60 * MIN) } });
            const jaEnviada = await vendaComNota({ conferencia: noFuturo({ emailDaNotaResultado: "ENVIADO", emailDaNotaEm: new Date(), emailDaNotaTentativas: 1 }) });
            const trava = await vendaComNota({ conferencia: noFuturo({ emailDaNotaResultado: "TRAVA", emailDaNotaEm: new Date() }) });
            const semEmail = await vendaComNota({ conferencia: noFuturo({ emailDaNotaResultado: "SEM_EMAIL", emailDaNotaEm: new Date() }) });
            const agora = new Date(desde.getTime() + 60 * MIN);
            const falhaFutura = await vendaComNota({ conferencia: noFuturo({ emailDaNotaResultado: "FALHA: x", emailDaNotaTentativas: 1, emailDaNotaProximaEm: new Date(agora.getTime() + 5 * MIN) }) });
            const falhaVencida = await vendaComNota({ conferencia: noFuturo({ emailDaNotaResultado: "FALHA: x", emailDaNotaTentativas: 1, emailDaNotaProximaEm: new Date(agora.getTime() - MIN) }) });
            const falhaEncerrada = await vendaComNota({ conferencia: noFuturo({ emailDaNotaResultado: "FALHA: x", emailDaNotaTentativas: 3, emailDaNotaProximaEm: null }) });
            const t = falsoDeEmail();
            const b = baixador(LINKS);
            const r = await enviarEmailsDaNotaPendentes({ desde, agora, transporte: t, baixar: b, travas: ABERTA, limite: 50 });
            const mandou = async (v) => (await confDe(v)).emailDaNotaResultado;
            conferir("passada: Bling e LI autorizadas e a falha vencida saem", [await mandou(bling), await mandou(li), await mandou(falhaVencida)], ["ENVIADO", "ENVIADO", "ENVIADO"]);
            conferir("passada: ML, nota pendente e venda anterior ao corte ficam", [await mandou(ml), await mandou(pendente), await mandou(antiga)], [null, null, null]);
            conferir("passada: enviado, TRAVA, SEM_EMAIL, falha futura e falha encerrada não repetem", [await mandou(jaEnviada), await mandou(trava), await mandou(semEmail), await mandou(falhaFutura), await mandou(falhaEncerrada)], ["ENVIADO", "TRAVA", "SEM_EMAIL", "FALHA: x", "FALHA: x"]);
            conferir("passada: três e-mails e o resumo", [t.chamadas.length, r.enviados, r.falhas, r.vistos], [3, 3, 0, 3]);
            const segunda = await enviarEmailsDaNotaPendentes({ desde, agora, transporte: t, baixar: b, travas: ABERTA, limite: 50 });
            conferir("passada de novo: nada a fazer", [segunda.vistos, t.chamadas.length], [0, 3]);

            // limite por volta
            const a1 = await vendaComNota({ conferencia: noFuturo() });
            const a2 = await vendaComNota({ conferencia: noFuturo() });
            const a3 = await vendaComNota({ conferencia: noFuturo() });
            const t2 = falsoDeEmail();
            const limitada = await enviarEmailsDaNotaPendentes({ desde, agora, transporte: t2, baixar: b, travas: ABERTA, limite: 2 });
            conferir("passada: respeita o limite por volta", [limitada.vistos, t2.chamadas.length, [await mandou(a1), await mandou(a2), await mandou(a3)].filter(Boolean).length], [2, 2, 2]);

            // O relogio de cada venda (rodada 1): numa passada longa a reserva da venda do fim nasce com a hora DELA, nao a do comeco
            {
              const t0 = Date.now();
              const dsd = new Date(t0 + 1000);
              const A = await vendaComNota({ email: "a-relogio@exemplo.test", conferencia: { concluidaEm: new Date(t0 + 2000) } });
              const B = await vendaComNota({ email: "b-relogio@exemplo.test", conferencia: { concluidaEm: new Date(t0 + 3000) } });
              let agoraFalso = t0;
              const relogio = () => new Date(agoraFalso);
              let liberarB;
              const seguraB = new Promise((r) => (liberarB = r));
              let bNoEnvio;
              const chegouB = new Promise((r) => (bNoEnvio = r));
              const enviosDeB = [];
              const tr = {
                sendMail: async (m) => {
                  if (m.to !== "a-relogio@exemplo.test" && m.to !== "b-relogio@exemplo.test") return { messageId: "outra" }; // sobra de outro teste
                  if (m.to === "a-relogio@exemplo.test") {
                    agoraFalso += 6 * MIN; // o envio de A levou 6 min
                    return { messageId: "a" };
                  }
                  enviosDeB.push(m.to);
                  bNoEnvio();
                  if (enviosDeB.length > 1) return { messageId: "b2" }; // um 2o envio nao fica preso: o teste acusa em vez de travar
                  await seguraB;
                  return { messageId: "b" };
                },
              };
              const passada = enviarEmailsDaNotaPendentes({ desde: dsd, agora: t0, relogio, transporte: tr, baixar: baixador(LINKS), travas: ABERTA, limite: 50 });
              await chegouB;
              const concorrente = await enviarEmailDaNota(B.conferenciaId, { transporte: tr, baixar: baixador(LINKS), travas: ABERTA, agora: agoraFalso, relogio });
              const durante = await confDe(B);
              conferir("relógio por venda: a reserva de B nasce com a hora de B, e uma chamada concorrente é recusada", [concorrente.jaTratado, enviosDeB.length, durante.emailDaNotaResultado, durante.emailDaNotaEm.getTime()], [true, 1, "ENVIANDO", t0 + 6 * MIN]);
              liberarB();
              await passada;
              conferir("relógio por venda: B termina ENVIADO uma vez só", [(await confDe(B)).emailDaNotaResultado, (await confDe(A)).emailDaNotaResultado, enviosDeB.length], ["ENVIADO", "ENVIADO", 1]);

              // A falha de B agenda a proxima tentativa pelo relogio de B
              let h2 = t0;
              const C = await vendaComNota({ email: "c-relogio@exemplo.test", conferencia: { concluidaEm: new Date(t0 + 4000) } });
              const trC = { sendMail: async () => { h2 += 7 * MIN; throw new Error("smtp"); } };
              await enviarEmailsDaNotaPendentes({ desde: new Date(t0 + 3500), agora: t0, relogio: () => new Date(h2), transporte: trC, baixar: baixador(LINKS), travas: ABERTA, limite: 50 });
              const cc = await confDe(C);
              conferir("relógio por venda: a próxima tentativa conta da hora da falha", [cc.emailDaNotaTentativas, cc.emailDaNotaProximaEm.getTime()], [1, t0 + 7 * MIN + 10 * MIN]);
            }

            // A rotina grava o marco do deploy na 1a passada e nao manda as vendas de antes
            await prisma.rotinaDoWorker.deleteMany({ where: { id: "emailsDaNota-desde" } });
            const antes = await vendaComNota({ conferencia: { concluidaEm: new Date(Date.now() - 60 * MIN) } });
            const t3 = falsoDeEmail();
            const rotina = await rodarEmailsDaNota({ transporte: t3, baixar: b, travas: ABERTA });
            const marco = await prisma.rotinaDoWorker.findUnique({ where: { id: "emailsDaNota-desde" } });
            conferir("rotina: grava o marco e não manda as vendas de antes dele", [typeof marco?.dados?.desde, await mandou(antes), rotina.erros], ["string", null, []]);
            await prisma.rotinaDoWorker.deleteMany({ where: { id: "emailsDaNota-desde" } });
          }

          // O gancho: dispara sem esperar, nunca lanca, e duas chamadas dao um e-mail so
          {
            const v = await vendaComNota();
            const t = falsoDeEmail({ atraso: 60 });
            const b = baixador(LINKS);
            const gancho = (id) => aoAutorizarDaNota(id, { transporte: t, baixar: b, travas: ABERTA });
            const devolvido = gancho(v.conferenciaId);
            gancho(v.conferenciaId);
            conferir("gancho: devolve na hora, sem esperar o envio", [devolvido, t.chamadas.length, (await confDe(v)).emailDaNotaResultado !== "ENVIADO"], [undefined, 0, true]);
            await esperarEmailsDoGancho();
            conferir("gancho disparado duas vezes: um e-mail só", [t.chamadas.length, (await confDe(v)).emailDaNotaResultado], [1, "ENVIADO"]);
            let lancou = false;
            try {
              aoAutorizarDaNota("nao-existe", { travas: ABERTA });
              aoAutorizarDaNota(v.conferenciaId, { travas: ABERTA, transporte: null, baixar: () => { throw new Error("boom"); } });
              await esperarEmailsDoGancho();
            } catch {
              lancou = true;
            }
            conferir("gancho: erro dentro dele não sai", lancou, false);

            // Ligado de verdade em Buscar nota e Informar nota (o mesmo gancho das acoes) e pelo contrato de aoAutorizar
            const bv = await vendaComNota({ nf: { status: "pendente" } });
            const falso = blingComApoio({ pedidosDeVenda: [noBlingLido(bv.blingId, 21000000996)], notas: [notaAutorizada(21000000996, 4700)] });
            const t2 = falsoDeEmail();
            const achou = await buscarNotaDaConferencia(bv.conferenciaId, { bling: falso, aoAutorizar: (id) => aoAutorizarDaNota(id, { transporte: t2, baixar: baixador({ ...LINKS }), travas: ABERTA }) });
            await esperarEmailsDoGancho();
            conferir("Buscar nota com o gancho: acha e manda o e-mail (links da nota lida)", [achou.achou, (await confDe(bv)).emailDaNotaResultado === null ? "sem" : "tratado"], [true, "tratado"]);
            const { readFileSync: lerTexto } = await import("node:fs");
            const fonteDasAcoes = lerTexto(new URL("../src/app/pedidos/conferencia/acoes.js", import.meta.url), "utf8");
            conferir("as ações Buscar nota e Informar nota passam o gancho real", [/buscarNotaDaConferencia\(conferenciaId, \{ aoAutorizar: aoAutorizarDaNota \}\)/.test(fonteDasAcoes), /informarNotaPeloXml\(conferenciaId, \{ xml, pdf \}, \{ login, forcarValor, aoAutorizar: aoAutorizarDaNota \}\)/.test(fonteDasAcoes)], [true, true]);
          }

          // enviarEmail ganhou anexos sem mudar o retorno
          {
            const t = falsoDeEmail();
            const r = await enviarEmail({ para: "a@x.test", assunto: "s", texto: "t", anexos: [{ nome: "a.pdf", conteudo: Buffer.from("x"), tipo: "application/pdf" }] }, { transporte: t, travas: ABERTA });
            conferir("enviarEmail: anexos viram attachments e o retorno é o de sempre", [r, t.chamadas[0].attachments], [{ ok: true, id: "zz-1" }, [{ filename: "a.pdf", content: Buffer.from("x"), contentType: "application/pdf" }]]);
            const sem = falsoDeEmail();
            await enviarEmail({ para: "a@x.test", assunto: "s", texto: "t" }, { transporte: sem, travas: ABERTA });
            conferir("enviarEmail: sem anexos não leva attachments", "attachments" in sem.chamadas[0], false);
            const fechada = await enviarEmail({ para: "a@x.test", assunto: "s", texto: "t" }, { transporte: sem, travas: FECHADA });
            conferir("enviarEmail: trava fechada como antes", [fechada.ok, fechada.trava, sem.chamadas.length], [false, true, 1]);
          }
        } finally {
          for (const caminho of arquivosDeTeste) rmSync(caminho, { force: true });
        }
      }

      // O espaco de 15 minutos entre as voltas da rotina
      conferir("a cada 15 min: o intervalo", INTERVALO_RELER_NOTAS_MS, 15 * 60 * 1000);
      const t0 = new Date("2026-12-06T12:00:00Z");
      conferir("a cada 15 min: nunca rodou, roda", precisaRelerNotas(null, t0), true);
      conferir("a cada 15 min: 5 min depois, espera", precisaRelerNotas(t0.toISOString(), new Date(t0.getTime() + 5 * 60000)), false);
      conferir("a cada 15 min: 15 min depois, roda", precisaRelerNotas(t0.toISOString(), new Date(t0.getTime() + 15 * 60000)), true);
      conferir("a cada 15 min: data estragada, roda", precisaRelerNotas("lixo", t0), true);
    }

    // -------------------------------------------------------------------------
    // Passos da venda (entrega 3a, Task 5): imprimir a nota, Como vai, etiqueta do Melhor Envio com a chave, etiqueta
    // informada a mao, imprimir a etiqueta e a mensagem do saldo. Sem rede: o provedor do Melhor Envio e trocado em memoria.
    // -------------------------------------------------------------------------
    console.log("\nPassos da venda");
    {
      const { marcarNotaImpressa, escolherComoVai, prepararEtiquetaDaConferencia, informarEtiqueta, tirarEtiquetaInformada, marcarEtiquetaImpressa, reabrirConferencia, retratoDaConferencia } = await import("../src/lib/conferencia/banco.js");
      const { lerEnvioDoPedido, comprarEtiqueta } = await import("../src/lib/frete/envios.js");
      const { obterProvedor } = await import("../src/lib/frete/provedores/registro.js");
      const { config } = await import("../src/lib/integracoes/config.js");
      const { mensagemDoReenvio } = await import("../src/lib/conferencia/emailDaNota.js");
      const ME = obterProvedor("MELHOR_ENVIO");
      const original = { cotar: ME.cotar, saldo: ME.saldo, imprimir: ME.imprimir };
      const servicos = [
        { servicoId: "2", servicoNome: "SEDEX", transportadora: "Correios", preco: 30, prazoDias: 2, motivoDaRecusa: null },
        { servicoId: "1", servicoNome: "PAC", transportadora: "Correios", preco: 20, prazoDias: 6, motivoDaRecusa: null },
        { servicoId: "9", servicoNome: "Azul", transportadora: "Azul Cargo", preco: 10, prazoDias: 4, motivoDaRecusa: null },
      ];
      let saldoFalso = 100;
      ME.cotar = async () => servicos;
      ME.saldo = async () => ({ saldo: saldoFalso, reservado: 0 });
      ME.imprimir = async (envio) => ({ url: `https://falso.melhorenvio.test/imprimir/${envio.idNoProvedor}` });
      const travasAbertas = { nfe: true, nfeCanais: ["BLING"], freteCompra: true };
      const CHAVE = "6".repeat(44);
      const NF_OK = { origem: "BLING", idExterno: "1", numero: "4182", serie: "1", chave: CHAVE, status: "autorizada", urlPdf: "https://exemplo.test/nf.pdf", urlXml: "https://exemplo.test/nf.xml", xml: null };
      let ne = 0;
      const venda = async ({ origem = "BLING", nf = NF_OK, conferencia = {}, envio = {}, embalagem = true } = {}) => {
        const v = await vendaBling({ origem, embalagem, conferencia });
        await prisma.pedidoDeVenda.update({ where: { id: v.pedidoId }, data: { nf, envio, enderecoDeEntrega: { nome: "ZZ Conf", cep: "95090-899", endereco: "Rua A", numero: "1", cidade: "Caxias do Sul", uf: "RS" } } });
        return v;
      };
      const envioRise = async (v, dados = {}) => {
        const maior = await prisma.envio.aggregate({ _max: { numero: true } });
        return prisma.envio.create({
          data: { numero: (maior._max.numero ?? 0) + 1, pedidoDeVendaId: v.pedidoId, remetente: {}, destinatario: {}, comprimentoCm: 20, larguraCm: 20, alturaCm: 20, pesoKg: 1, valorDeclarado: 10, status: "A_POSTAR", idNoProvedor: `zz-ne-${(ne += 1)}`, ...dados },
        });
      };
      const passo = (r, id) => r.conferencia?.passos?.find((p) => p.id === id);
      try {
        // ---- Reler a conferência não grava (o fechar da compra relia pelo abrirConferencia, que reabre a venda mudada)
        {
          const v = await venda();
          const antes = await confDe(v);
          const r = await retratoDaConferencia(v.conferenciaId);
          const depois = await confDe(v);
          const linhas = await prisma.linhaDaConferencia.count({ where: { conferenciaId: v.conferenciaId } });
          conferir("reler: devolve o retrato e não reabre, não solta a embalagem nem cria linha", [r?.situacao, depois.situacao, depois.embalagemId === antes.embalagemId, depois.concluidaEm?.getTime() === antes.concluidaEm?.getTime(), linhas], ["CONCLUIDA", "CONCLUIDA", true, true, 0]);
          conferir("reler: conferência inexistente", await retratoDaConferencia("nao-existe"), null);
        }

        // ---- Imprimir a nota
        {
          const v = await venda({ nf: null });
          const antes = await marcarNotaImpressa(v.conferenciaId, { login: "ana" });
          conferir("imprimir antes da nota: recusado e nada gravado", [antes.ok, antes.erro, (await confDe(v)).notaImpressaEm], [false, "Gere a nota primeiro.", null]);
          const semCaixa = await venda({ embalagem: false });
          conferir("imprimir sem embalagem: recusado", (await marcarNotaImpressa(semCaixa.conferenciaId, { login: "ana" })).erro, "Escolha a embalagem.");
        }
        {
          const v = await venda();
          const a = await marcarNotaImpressa(v.conferenciaId, { login: "ana" });
          const c1 = await confDe(v);
          conferir("imprimir: 1ª vez grava quem e quando e devolve a nota do Rise", [a.ok, a.url, c1.notaImpressaPor, c1.notaImpressaEm !== null, passo(a, "imprimirNF")?.estado], [true, `/pedidos/conferencia/${v.conferenciaId}/nota?tipo=pdf`, "ana", true, "feito"]);
          await new Promise((r) => setTimeout(r, 15));
          const b = await marcarNotaImpressa(v.conferenciaId, { login: "beto" });
          const c2 = await confDe(v);
          conferir("imprimir de novo: só devolve o link, quem e quando não mudam", [b.ok, b.url, c2.notaImpressaPor, c2.notaImpressaEm.getTime() === c1.notaImpressaEm.getTime()], [true, a.url, "ana", true]);
        }
        {
          const ml = await venda({ origem: "MERCADO_LIVRE", nf: { ...NF_OK, origem: "MERCADO_LIVRE", urlPdf: "/orders/1/invoice" } });
          const r = await marcarNotaImpressa(ml.conferenciaId, { login: "ana" });
          conferir("imprimir no ML: recusado (o ML não tem esse passo)", [r.ok, typeof r.erro, (await confDe(ml)).notaImpressaEm], [false, "string", null]);
          const li = await venda({ origem: "LOJA_INTEGRADA", nf: { ...NF_OK, origem: "LOJA_INTEGRADA" } });
          conferir("imprimir na LI: funciona", [(await marcarNotaImpressa(li.conferenciaId, { login: "ana" })).ok, (await confDe(li)).notaImpressaPor], [true, "ana"]);
          const semLink = await venda({ nf: { ...NF_OK, urlPdf: null, urlXml: null } });
          const sl = await marcarNotaImpressa(semLink.conferenciaId, { login: "ana" });
          conferir("nota sem arquivo para imprimir: recusa e não marca", [sl.ok, (await confDe(semLink)).notaImpressaEm], [false, null]);
          conferir("conferência inexistente", (await marcarNotaImpressa("nao-existe", {})).ok, false);
        }

        // ---- Como vai
        {
          const v = await venda({ conferencia: { notaImpressaEm: new Date() } });
          const r = await escolherComoVai(v.conferenciaId, "MOTOBOY", { login: "ana" });
          const c = await confDe(v);
          conferir("como vai: grava a escolha e quem", [r.ok, c.comoVai, c.comoVaiPor, r.conferencia.comoVai], [true, "MOTOBOY", "ana", "MOTOBOY"]);
          conferir("como vai: valor inválido recusado", [(await escolherComoVai(v.conferenciaId, "AVIAO", { login: "ana" })).ok, (await confDe(v)).comoVai], [false, "MOTOBOY"]);
          conferir("como vai: sem escolha vale o sugerido", (await retratoDaConferencia((await venda()).conferenciaId)).comoVai, "TRANSPORTADORA");
          const comEtiqueta = await venda();
          await envioRise(comEtiqueta);
          const recusa = await escolherComoVai(comEtiqueta.conferenciaId, "RETIRADA", { login: "ana" });
          conferir("como vai: com etiqueta comprada não vai a retirada", [recusa.ok, recusa.erro, (await confDe(comEtiqueta)).comoVai], [false, "Cancele a etiqueta antes.", null]);
          const motoboy = await escolherComoVai(comEtiqueta.conferenciaId, "MOTOBOY", { login: "ana" });
          conferir("como vai: com etiqueta comprada não vai a motoboy", motoboy.erro, "Cancele a etiqueta antes.");
          conferir("como vai: continuar na transportadora vale", (await escolherComoVai(comEtiqueta.conferenciaId, "TRANSPORTADORA", { login: "ana" })).ok, true);
          // M-6: a etiqueta do Rise impressa como MOTOBOY nao vale para a TRANSPORTADORA (a etiqueta e outra)
          const impressa = await venda({ conferencia: { notaImpressaEm: new Date(), comoVai: "MOTOBOY", etiquetaImpressaEm: new Date(), etiquetaImpressaPor: "ana" } });
          const mesma = await escolherComoVai(impressa.conferenciaId, "MOTOBOY", { login: "ana" });
          conferir("M-6: o mesmo Como vai mantém a etiqueta impressa", [mesma.ok, (await confDe(impressa)).etiquetaImpressaPor], [true, "ana"]);
          const trocou = await escolherComoVai(impressa.conferenciaId, "TRANSPORTADORA", { login: "ana" });
          const ct = await confDe(impressa);
          conferir("M-6: trocar o Como vai zera a etiqueta impressa e o passo volta", [trocou.ok, ct.etiquetaImpressaEm, ct.etiquetaImpressaPor, passo(trocou, "imprimirEtiqueta")?.estado], [true, null, null, "fechado"]);
          const cancelada = await venda();
          await envioRise(cancelada, { status: "CANCELADO" });
          conferir("como vai: etiqueta cancelada não prende", (await escolherComoVai(cancelada.conferenciaId, "RETIRADA", { login: "ana" })).ok, true);
        }

        // ---- Preparar a etiqueta com a chave da nota
        {
          const v = await venda({ conferencia: { notaImpressaEm: new Date() }, envio: { servico: "PAC" } });
          const r = await prepararEtiquetaDaConferencia(v.conferenciaId, { login: "ana", travas: travasAbertas });
          const envio = await lerEnvioDoPedido(v.pedidoId);
          conferir("preparar: grava NFE e a chave no envio do pedido", [r.ok, r.envioId === envio?.id, envio?.tipoDeDocumento, envio?.chaveNfe, envio?.status], [true, true, "NFE", CHAVE, "RASCUNHO"]);
          conferir("preparar: pacote da embalagem e peso da conferência, conferido", [envio?.caixaDeEnvioId, envio?.pesoKg, envio?.medidaConferida, envio?.comprimentoCm], [caixaNF.id, 1, true, 20]);
          conferir("preparar: o serviço que o cliente comprou (PAC) e o nome na resposta", [envio?.servicoId, envio?.precoCotado, r.servico], ["1", 20, "PAC"]);
          const denovo = await prepararEtiquetaDaConferencia(v.conferenciaId, { login: "ana", travas: travasAbertas });
          conferir("preparar de novo: o mesmo envio, sem outro", [denovo.envioId === envio.id, await prisma.envio.count({ where: { pedidoDeVendaId: v.pedidoId } })], [true, 1]);
          conferir("preparar: devolve o retrato com o envio para a janela", [r.conferencia?.envioDoRise?.id === envio.id, "remetente" in (r.conferencia?.envioDoRise ?? {})], [true, false]);
        }
        {
          // O servico vendido manda, mesmo com outro mais barato; sem igual, nada e escolhido e a venda indica onde escolher.
          const sedex = await venda({ conferencia: { notaImpressaEm: new Date() }, envio: { servico: "Sedex", transportadora: "Correios" } });
          const rs = await prepararEtiquetaDaConferencia(sedex.conferenciaId, { login: "ana", travas: travasAbertas });
          const es = await lerEnvioDoPedido(sedex.pedidoId);
          conferir("preparar: venda SEDEX recebe SEDEX, mesmo com o PAC mais barato", [rs.ok, es?.servicoId, es?.precoCotado, rs.servico], [true, "2", 30, "SEDEX"]);
          const jadlog = await venda({ conferencia: { notaImpressaEm: new Date() }, envio: { servico: "Jadlog .Package" } });
          const rj = await prepararEtiquetaDaConferencia(jadlog.conferenciaId, { login: "ana", travas: travasAbertas });
          conferir("preparar: sem serviço igual, recusa com o link da aba Envio e nenhum envio", [rj.ok, rj.erro, rj.link, await prisma.envio.count({ where: { pedidoDeVendaId: jadlog.pedidoId } })], [false, "Escolha o serviço na cotação do frete da venda.", `/pedidos/${jadlog.pedidoId}?aba=envio`, 0]);
          const semServico = await venda({ conferencia: { notaImpressaEm: new Date() } });
          const rn = await prepararEtiquetaDaConferencia(semServico.conferenciaId, { login: "ana", travas: travasAbertas });
          conferir("preparar: venda sem serviço também não escolhe", [rn.ok, rn.link, await prisma.envio.count({ where: { pedidoDeVendaId: semServico.pedidoId } })], [false, `/pedidos/${semServico.pedidoId}?aba=envio`, 0]);
          // I-4: "SEDEX" cotado nao serve ao "SEDEX 10" vendido (outro prazo), nem o "Express" de outra transportadora ao
          // "Jadlog Express": sem casar, a recusa de sempre (R17)
          const sedex10 = await venda({ conferencia: { notaImpressaEm: new Date() }, envio: { servico: "SEDEX 10", transportadora: "Correios" } });
          const r10 = await prepararEtiquetaDaConferencia(sedex10.conferenciaId, { login: "ana", travas: travasAbertas });
          conferir("I-4: venda SEDEX 10 não recebe o SEDEX", [r10.ok, r10.erro, await prisma.envio.count({ where: { pedidoDeVendaId: sedex10.pedidoId } })], [false, "Escolha o serviço na cotação do frete da venda.", 0]);
          const hoje = await venda({ conferencia: { notaImpressaEm: new Date() }, envio: { servico: "Sedex Hoje" } });
          conferir("I-4: venda SEDEX Hoje não recebe o SEDEX", (await prepararEtiquetaDaConferencia(hoje.conferenciaId, { login: "ana", travas: travasAbertas })).ok, false);
          const cotarAntes = ME.cotar;
          ME.cotar = async () => [{ servicoId: "31", servicoNome: "Express", transportadora: "Loggi", preco: 18, prazoDias: 2, motivoDaRecusa: null }, ...servicos];
          try {
            const jadExpress = await venda({ conferencia: { notaImpressaEm: new Date() }, envio: { servico: "Jadlog Express" } });
            conferir("I-4: Jadlog Express vendido não recebe o Express da Loggi", (await prepararEtiquetaDaConferencia(jadExpress.conferenciaId, { login: "ana", travas: travasAbertas })).ok, false);
            const outraTransp = await venda({ conferencia: { notaImpressaEm: new Date() }, envio: { servico: "Express", transportadora: "Jadlog" } });
            conferir("I-4: o mesmo nome em outra transportadora não casa", (await prepararEtiquetaDaConferencia(outraTransp.conferenciaId, { login: "ana", travas: travasAbertas })).ok, false);
            const loggi = await venda({ conferencia: { notaImpressaEm: new Date() }, envio: { servico: "Express", transportadora: "Loggi" } });
            const rl = await prepararEtiquetaDaConferencia(loggi.conferenciaId, { login: "ana", travas: travasAbertas });
            conferir("I-4: igual no nome e na transportadora casa", [rl.ok, rl.servico], [true, "Express"]);
            const comCorreios = await venda({ conferencia: { notaImpressaEm: new Date() }, envio: { servico: "Correios PAC" } });
            const rc = await prepararEtiquetaDaConferencia(comCorreios.conferenciaId, { login: "ana", travas: travasAbertas });
            conferir("I-4: o nome da transportadora junto do serviço ainda casa", [rc.ok, rc.servico], [true, "PAC"]);
          } finally {
            ME.cotar = cotarAntes;
          }
          const azul = await venda({ conferencia: { notaImpressaEm: new Date() }, envio: { servico: "Azul" } });
          conferir("preparar: serviço que não se compra pela API não é escolhido", (await prepararEtiquetaDaConferencia(azul.conferenciaId, { login: "ana", travas: travasAbertas })).ok, false);
        }
        {
          // Compra pela metade (RASCUNHO com carrinho no Melhor Envio): nada troca nem esquece a etiqueta paga.
          const pela = "Há uma compra de etiqueta pela metade: conclua ou cancele antes.";
          const v = await venda({ conferencia: { notaImpressaEm: new Date() }, envio: { servico: "PAC" } });
          await envioRise(v, { status: "RASCUNHO", idNoProvedor: "zz-carrinho-pago" });
          const i = await informarEtiqueta(v.conferenciaId, { rastreio: "X1" }, { login: "ana" });
          conferir("informar etiqueta com compra pela metade: recusado e nada gravado", [i.ok, i.erro, (await confDe(v)).etiquetaManual], [false, pela, null]);
          const m = await escolherComoVai(v.conferenciaId, "MOTOBOY", { login: "ana" });
          conferir("Como vai com compra pela metade: recusado", [m.ok, m.erro, (await confDe(v)).comoVai], [false, pela, null]);
          const pr = await prepararEtiquetaDaConferencia(v.conferenciaId, { login: "ana", travas: travasAbertas });
          conferir("preparar com compra pela metade: recusado", [pr.ok, pr.erro], [false, pela]);
          conferir("continuar na transportadora vale", (await escolherComoVai(v.conferenciaId, "TRANSPORTADORA", { login: "ana" })).ok, true);
        }
        {
          const rascunho = await venda({ conferencia: { notaImpressaEm: new Date() } });
          const cot = { pacote: { caixaId: null, comprimentoCm: 10, larguraCm: 10, alturaCm: 10, pesoKg: 0.5, valorDeclarado: 10 }, servico: { servicoId: "2", servicoNome: "SEDEX", transportadora: "Correios", preco: 30, prazoDias: 2 }, cotadoEm: new Date().toISOString() };
          const { salvarRascunhoDoPedido } = await import("../src/lib/frete/envios.js");
          await salvarRascunhoDoPedido(rascunho.pedidoId, cot, "zz");
          await prepararEtiquetaDaConferencia(rascunho.conferenciaId, { login: "ana", travas: travasAbertas });
          const e = await lerEnvioDoPedido(rascunho.pedidoId);
          conferir("preparar: o serviço que a pessoa já cotou no pedido é mantido, com o pacote novo", [e?.servicoId, e?.pesoKg, e?.caixaDeEnvioId, e?.chaveNfe], ["2", 1, caixaNF.id, CHAVE]);
        }
        {
          const semNota = await venda({ nf: null, conferencia: { notaImpressaEm: new Date() } });
          const r = await prepararEtiquetaDaConferencia(semNota.conferenciaId, { login: "ana", travas: travasAbertas });
          conferir("preparar sem nota: recusado, nenhum envio", [r.ok, r.erro, await prisma.envio.count({ where: { pedidoDeVendaId: semNota.pedidoId } })], [false, "Gere a nota primeiro.", 0]);
          const naoImpressa = await venda();
          conferir("preparar com a nota não impressa: recusado", (await prepararEtiquetaDaConferencia(naoImpressa.conferenciaId, { login: "ana", travas: travasAbertas })).erro, "Imprima a nota primeiro.");
          const trancada = await venda({ conferencia: { notaImpressaEm: new Date() } });
          conferir("preparar com FRETE_COMPRA fechada: recusado com o motivo do passo", (await prepararEtiquetaDaConferencia(trancada.conferenciaId, { login: "ana", travas: { ...travasAbertas, freteCompra: false } })).erro, "Compra de etiqueta desligada (FRETE_COMPRA).");
          const ml = await venda({ origem: "MERCADO_LIVRE", nf: { ...NF_OK, origem: "MERCADO_LIVRE" }, conferencia: { notaImpressaEm: new Date() } });
          conferir("preparar no ML: recusado, o ML não tem o passo Gerar etiqueta", (await prepararEtiquetaDaConferencia(ml.conferenciaId, { login: "ana", travas: travasAbertas })).erro, "Esta venda não compra etiqueta no Melhor Envio.");
          const li = await venda({ origem: "LOJA_INTEGRADA", nf: { ...NF_OK, origem: "LOJA_INTEGRADA" }, conferencia: { notaImpressaEm: new Date() } });
          conferir("preparar na LI TRANSPORTADORA: recusado com o motivo do passo", (await prepararEtiquetaDaConferencia(li.conferenciaId, { login: "ana", travas: travasAbertas })).erro, "Etiqueta do Enviali: próxima entrega.");
          const moto = await venda({ conferencia: { notaImpressaEm: new Date(), comoVai: "MOTOBOY" } });
          conferir("preparar no motoboy: recusado", [(await prepararEtiquetaDaConferencia(moto.conferenciaId, { login: "ana", travas: travasAbertas })).ok, await prisma.envio.count({ where: { pedidoDeVendaId: moto.pedidoId } })], [false, 0]);
          const comprada = await venda({ conferencia: { notaImpressaEm: new Date() } });
          await envioRise(comprada);
          conferir("preparar com etiqueta já comprada: recusado", (await prepararEtiquetaDaConferencia(comprada.conferenciaId, { login: "ana", travas: travasAbertas })).ok, false);
          conferir("preparar conferência inexistente", (await prepararEtiquetaDaConferencia("nao-existe", { travas: travasAbertas })).ok, false);
        }

        // ---- Informar etiqueta (comprada fora do Rise)
        {
          const v = await venda({ conferencia: { notaImpressaEm: new Date() } });
          const sem = await informarEtiqueta(v.conferenciaId, { rastreio: "  ", transportadora: "Jadlog" }, { login: "ana" });
          conferir("informar etiqueta sem rastreio: recusado", [sem.ok, (await confDe(v)).etiquetaManual], [false, null]);
          const r = await informarEtiqueta(v.conferenciaId, { rastreio: "ZZ123456789BR", transportadora: "Correios" }, { login: "ana" });
          const c = await confDe(v);
          conferir("informar etiqueta: grava rastreio, transportadora, quem e quando", [r.ok, c.etiquetaManual?.rastreio, c.etiquetaManual?.transportadora, c.etiquetaManual?.por, typeof c.etiquetaManual?.em], [true, "ZZ123456789BR", "Correios", "ana", "string"]);
          conferir("informar etiqueta: o passo 3 fica feito à mão e o 4 já impressa fora", [passo(r, "gerarEtiqueta")?.estado, passo(r, "gerarEtiqueta")?.detalhe, passo(r, "imprimirEtiqueta")?.estado, passo(r, "imprimirEtiqueta")?.detalhe], ["feito", "Etiqueta informada à mão", "feito", "Já impressa fora do Rise"]);
          const { lerPedidoDeVenda } = await import("../src/lib/pedidos/banco.js");
          const daTela = (await lerPedidoDeVenda(v.pedidoId))?.conferencia;
          conferir("a tela da venda recebe os passos, o Como vai e a nota", [Array.isArray(daTela?.passos), daTela?.comoVai, daTela?.nota?.numero, daTela?.etiquetaManual?.rastreio, "remetente" in (daTela?.envio ?? {})], [true, "TRANSPORTADORA", "4182", "ZZ123456789BR", false]);
          const desfeita = await tirarEtiquetaInformada(v.conferenciaId);
          conferir("Desfazer a etiqueta informada: o passo 3 deixa de estar feito", [desfeita.ok, (await confDe(v)).etiquetaManual, passo(desfeita, "gerarEtiqueta")?.estado !== "feito"], [true, null, true]);
          const moto = await venda({ conferencia: { comoVai: "MOTOBOY" } });
          conferir("informar etiqueta no motoboy: recusado", (await informarEtiqueta(moto.conferenciaId, { rastreio: "X1" }, { login: "ana" })).ok, false);
          const ml = await venda({ origem: "MERCADO_LIVRE", nf: { ...NF_OK, origem: "MERCADO_LIVRE" } });
          conferir("informar etiqueta no ML: recusado", (await informarEtiqueta(ml.conferenciaId, { rastreio: "X1" }, { login: "ana" })).ok, false);
          const comprada = await venda();
          await envioRise(comprada);
          conferir("informar etiqueta com etiqueta já comprada no Rise: recusado", (await informarEtiqueta(comprada.conferenciaId, { rastreio: "X1" }, { login: "ana" })).ok, false);
        }

        // ---- Imprimir a etiqueta
        {
          const v = await venda({ conferencia: { notaImpressaEm: new Date() } });
          const fechada = await marcarEtiquetaImpressa(v.conferenciaId, { login: "ana" });
          conferir("imprimir etiqueta sem comprar: recusado", [fechada.ok, fechada.erro, (await confDe(v)).etiquetaImpressaEm], [false, "Gere a etiqueta primeiro.", null]);
          const e = await envioRise(v);
          const a = await marcarEtiquetaImpressa(v.conferenciaId, { login: "ana" });
          const c1 = await confDe(v);
          conferir("imprimir etiqueta do Melhor Envio: devolve o link e grava", [a.ok, a.url, c1.etiquetaImpressaPor, c1.etiquetaImpressaEm !== null, passo(a, "imprimirEtiqueta")?.estado], [true, `https://falso.melhorenvio.test/imprimir/${e.idNoProvedor}`, "ana", true, "feito"]);
          await new Promise((r) => setTimeout(r, 15));
          const b = await marcarEtiquetaImpressa(v.conferenciaId, { login: "beto" });
          const c2 = await confDe(v);
          conferir("imprimir etiqueta de novo: só o link, quem e quando não mudam", [b.ok, b.url === a.url, c2.etiquetaImpressaPor, c2.etiquetaImpressaEm.getTime() === c1.etiquetaImpressaEm.getTime()], [true, true, "ana", true]);
          const moto = await venda({ conferencia: { notaImpressaEm: new Date(), comoVai: "MOTOBOY" } });
          const m = await marcarEtiquetaImpressa(moto.conferenciaId, { login: "ana" });
          conferir("imprimir etiqueta do motoboy: a rota da etiqueta do Rise", [m.ok, m.url, (await confDe(moto)).etiquetaImpressaPor], [true, `/pedidos/conferencia/${moto.conferenciaId}/etiqueta`, "ana"]);
          const naoImpressa = await venda({ conferencia: { comoVai: "RETIRADA" } });
          conferir("imprimir etiqueta da retirada com a nota não impressa: recusado", (await marcarEtiquetaImpressa(naoImpressa.conferenciaId, { login: "ana" })).erro, "Imprima a nota primeiro.");
          const manual = await venda({ conferencia: { notaImpressaEm: new Date(), etiquetaManual: { rastreio: "ZZ1", transportadora: null, por: "ana", em: new Date().toISOString() } } });
          const mm = await marcarEtiquetaImpressa(manual.conferenciaId, { login: "ana" });
          conferir("etiqueta informada à mão: já está impressa, nada a abrir", [mm.ok, mm.url ?? null], [true, null]);
        }

        // ---- Etiqueta do Rise (10x15) para motoboy e retirada, e os arquivos da nota informada a mao (Task 6)
        {
          const { dadosDaEtiquetaDoRise, pdfDaEtiquetaDoRise } = await import("../src/lib/conferencia/etiquetaDoRise.js");
          const rotaEtiqueta = await import("../src/app/pedidos/conferencia/[id]/etiqueta/route.js");
          const rotaNota = await import("../src/app/pedidos/conferencia/[id]/nota/route.js");
          const { informarNotaPeloXml } = await import("../src/lib/conferencia/banco.js");
          const { writeFileSync, mkdirSync, existsSync: existe, rmSync: apagar } = await import("node:fs");
          const ctx = (id) => ({ params: Promise.resolve({ id }) });
          const pedidoDe = (v) => prisma.pedidoDeVenda.findUnique({ where: { id: v.pedidoId } });
          const comTelefone = async (v) => prisma.pedidoDeVenda.update({ where: { id: v.pedidoId }, data: { telefoneDoComprador: "54988990008", observacoes: "Entregar na portaria" } });

          // Dados: motoboy com endereco e CEP, retirada sem os dois, nota so quando ha
          const moto = await venda({ conferencia: { notaImpressaEm: new Date(), comoVai: "MOTOBOY" } });
          await comTelefone(moto);
          const dm = dadosDaEtiquetaDoRise({ pedido: await pedidoDe(moto), conferencia: await confDe(moto) });
          conferir("etiqueta do Rise, motoboy: título, venda e código", [dm.titulo, dm.venda, dm.codigoDaVenda], ["MOTOBOY", `Venda ${(await pedidoDe(moto)).numeroDaVenda}`, `PV${(await pedidoDe(moto)).numeroDaVenda}`]);
          conferir("etiqueta do Rise, motoboy: endereço, CEP, cliente, telefone formatado e observações", [dm.endereco, dm.cep, dm.cliente, dm.telefone, dm.observacoes], [["Rua A, 1", "Caxias do Sul/RS"], "95090-899", "ZZ Conf", "(54) 98899-0008", "Entregar na portaria"]);
          conferir("etiqueta do Rise, motoboy: nota autorizada vai com número e chave", dm.nota, { numero: "4182", chave: CHAVE });
          const ret = await venda({ nf: null, conferencia: { comoVai: "RETIRADA" } });
          await comTelefone(ret);
          const dr = dadosDaEtiquetaDoRise({ pedido: await pedidoDe(ret), conferencia: await confDe(ret) });
          conferir("etiqueta do Rise, retirada: título, sem endereço, sem CEP e sem nota", [dr.titulo, dr.endereco ?? null, dr.cep ?? null, dr.nota ?? null, dr.telefone], ["RETIRAR NA LOJA", null, null, null, "(54) 98899-0008"]);
          conferir("etiqueta do Rise: transportadora não tem etiqueta do Rise", dadosDaEtiquetaDoRise({ pedido: await pedidoDe(ret), conferencia: { comoVai: "TRANSPORTADORA" } }), null);

          // PDF: comeca com %PDF, 1 pagina de 283x425 pt
          const pdf = await pdfDaEtiquetaDoRise(dm);
          const texto = pdf.toString("latin1");
          conferir("PDF da etiqueta: começa com %PDF e tem 1 página de 283×425 pt", [texto.startsWith("%PDF"), (texto.match(/\/Type \/Page\b(?!s)/g) ?? []).length, /\/MediaBox \[0 0 283 425\]/.test(texto)], [true, 1, true]);
          conferir("PDF da etiqueta de retirada sem nota também sai", (await pdfDaEtiquetaDoRise(dr)).toString("latin1").startsWith("%PDF"), true);
          mkdirSync("dados/diag", { recursive: true });
          writeFileSync("dados/diag/etiqueta-rise-motoboy.pdf", pdf);
          writeFileSync("dados/diag/etiqueta-rise-retirada.pdf", await pdfDaEtiquetaDoRise(dr));

          // Barras em pontos inteiros de 203 dpi, centradas e com a zona de silencio dentro da pagina de 283 pt
          {
            const { medidasDasBarras } = await import("../src/lib/conferencia/etiquetaDoRise.js");
            const PONTO = 72 / 203;
            for (const [nome, valor] of [["chave de 44 dígitos", CHAVE], ["código da venda", "PV11058"]]) {
              const m = medidasDasBarras(valor, 12, 259);
              conferir(`barras da ${nome}: módulo em pontos inteiros`, [Number.isInteger(m.pontosPorModulo), Math.abs(m.moduloEmPt - m.pontosPorModulo * PONTO) < 1e-9], [true, true]);
              const folga = m.modulos * 0 + 10 * m.moduloEmPt;
              conferir(`barras da ${nome}: cabem na página com a zona de silêncio e centradas`, [m.inicio - folga >= 12 - 1e-9, m.inicio + m.larguraTotal + folga <= 12 + 259 + 1e-9, Math.abs(m.inicio - 12 - (12 + 259 - (m.inicio + m.larguraTotal))) < 1e-9], [true, true, true]);
            }
            const chave = medidasDasBarras(CHAVE, 12, 259);
            conferir("barras da chave: 2 pontos (0,25 mm), ~69 mm", [chave.pontosPorModulo, Math.round((chave.larguraTotal * 25.4) / 72)], [2, 69]);
          }

          // A rota e a baixa do insumo: SO com um insumo ZZ injetado, nunca o de verdade (nenhuma linha fora do ZZ e tocada)
          {
            const { respostaDaEtiquetaDoRise } = await import("../src/lib/conferencia/paraImprimir.js");
            const e10 = await prisma.produto.create({ data: { sku: "ZZ-CONF-E10", tituloBase: "PRODUTO ZZ-CONF-E10", conferido: true, ativo: true, insumo: true, insumoTipo: "ETIQUETA_DE_ENVIO", insumoDesde: new Date(), estoque: 10 } });
            const opcoes = { insumo: async (tipo) => (tipo === "ETIQUETA_DE_ENVIO" ? e10 : null) };
            const estoqueDe = async () => (await prisma.produto.findUnique({ where: { id: e10.id } })).estoque;
            const r1 = await respostaDaEtiquetaDoRise(moto.conferenciaId, opcoes);
            const b1 = Buffer.from(await r1.arrayBuffer());
            conferir("rota da etiqueta: PDF inline", [r1.status, r1.headers.get("content-type"), /^inline;/.test(r1.headers.get("content-disposition") ?? ""), b1.subarray(0, 4).toString("latin1")], [200, "application/pdf", true, "%PDF"]);
            conferir("rota da etiqueta: baixa 1 etiqueta 10×15 com a chave da conferência", [await estoqueDe(), (await prisma.consumoDeInsumo.findMany({ where: { produtoId: e10.id } })).map((c) => [c.chave, c.baixado])], [9, [[`conferencia:${moto.conferenciaId}:etiquetaRise`, 1]]]);
            const r2 = await respostaDaEtiquetaDoRise(moto.conferenciaId, opcoes);
            conferir("2ª impressão não baixa de novo", [r2.status, await estoqueDe(), await prisma.consumoDeInsumo.count({ where: { produtoId: e10.id } })], [200, 9, 1]);
            const rt = await respostaDaEtiquetaDoRise((await venda({ conferencia: { comoVai: "TRANSPORTADORA" } })).conferenciaId, opcoes);
            conferir("rota da etiqueta: venda que vai por transportadora é 404 e não baixa", [rt.status, await estoqueDe()], [404, 9]);
            // As rotas de verdade (insumo padrao) so nos caminhos que nao baixam nada
            conferir("rota da etiqueta: conferência inexistente é 404", (await rotaEtiqueta.GET(new Request("http://x/etiqueta"), ctx("nao-existe"))).status, 404);
            const aberta = await venda({ conferencia: { comoVai: "MOTOBOY", situacao: "ABERTA" } });
            conferir("rota da etiqueta: conferência não concluída é 404", (await rotaEtiqueta.GET(new Request("http://x/etiqueta"), ctx(aberta.conferenciaId))).status, 404);
          }
          const fonteEtiqueta = (await import("node:fs")).readFileSync(new URL("../src/app/pedidos/conferencia/[id]/etiqueta/route.js", import.meta.url), "utf8");
          const fonteNota = (await import("node:fs")).readFileSync(new URL("../src/app/pedidos/conferencia/[id]/nota/route.js", import.meta.url), "utf8");
          conferir("as duas rotas exigem acao.pedidos.conferir", [/acao\.pedidos\.conferir/.test(fonteEtiqueta), /acao\.pedidos\.conferir/.test(fonteNota)], [true, true]);

          // Nota informada pelo XML, sem urlPdf: o passo Imprimir nota aponta para a rota que serve os arquivos
          const chaveN = `8888${"7".repeat(40)}`;
          const empresaN = String((await (await import("../src/lib/compras/empresa.js")).lerDadosDaEmpresa())?.cnpj ?? "").replace(/\D/g, "");
          const xmlN = Buffer.from(`<?xml version="1.0" encoding="UTF-8"?><nfeProc xmlns="http://www.portalfiscal.inf.br/nfe" versao="4.00"><NFe><infNFe Id="NFe${chaveN}" versao="4.00"><ide><serie>1</serie><nNF>7788</nNF><dhEmi>2026-12-06T10:00:00-03:00</dhEmi></ide><emit><CNPJ>${empresaN}</CNPJ><xNome>4HOBBY</xNome></emit><total><ICMSTot><vNF>150.00</vNF></ICMSTot></total></infNFe></NFe></nfeProc>`);
          const pdfN = Buffer.from("%PDF-1.4\n% zz nota\n");
          try {
            const man = await venda({ nf: null, conferencia: { comoVai: "MOTOBOY" } });
            await prisma.pedidoDeVenda.update({ where: { id: man.pedidoId }, data: { total: 150 } });
            const inf = await informarNotaPeloXml(man.conferenciaId, { xml: xmlN, pdf: pdfN }, { login: "zz" });
            conferir("nota manual com PDF: informada", inf.ok, true);
            const imp = await marcarNotaImpressa(man.conferenciaId, { login: "ana" });
            conferir("imprimir nota manual sem urlPdf: devolve a rota dos arquivos e marca", [imp.ok, imp.url, (await confDe(man)).notaImpressaPor], [true, `/pedidos/conferencia/${man.conferenciaId}/nota?tipo=pdf`, "ana"]);
            const rp = await rotaNota.GET(new Request("http://x/nota?tipo=pdf"), ctx(man.conferenciaId));
            conferir("rota da nota, PDF: inline com os bytes gravados", [rp.status, rp.headers.get("content-type"), /^inline;/.test(rp.headers.get("content-disposition") ?? ""), Buffer.from(await rp.arrayBuffer()).equals(pdfN)], [200, "application/pdf", true, true]);
            const rx = await rotaNota.GET(new Request("http://x/nota?tipo=xml"), ctx(man.conferenciaId));
            conferir("rota da nota, XML: anexo NF-<número>.xml", [rx.status, rx.headers.get("content-disposition"), (await rx.text()).includes(chaveN)], [200, 'attachment; filename="NF-7788.xml"', true]);
            const rs = await rotaNota.GET(new Request(`http://x/nota?tipo=pdf&chave=${"0".repeat(44)}&caminho=../../.env`), ctx(man.conferenciaId));
            conferir("rota da nota: chave e caminho da consulta são ignorados", [rs.status, Buffer.from(await rs.arrayBuffer()).equals(pdfN)], [200, true]);
            // A leitura do canal traz outra chave: os arquivos da chave antiga nao se oferecem mais
            await prisma.pedidoDeVenda.update({ where: { id: man.pedidoId }, data: { nf: { ...(await nfDe(man)), chave: "5".repeat(44), manual: false } } });
            conferir("rota da nota com a chave trocada: 404 nos dois", [(await rotaNota.GET(new Request("http://x/nota?tipo=pdf"), ctx(man.conferenciaId))).status, (await rotaNota.GET(new Request("http://x/nota?tipo=xml"), ctx(man.conferenciaId))).status], [404, 404]);
            conferir("rota da nota: conferência sem arquivos (nota do Bling) é 404", (await rotaNota.GET(new Request("http://x/nota?tipo=pdf"), ctx(moto.conferenciaId))).status, 404);
            // Arquivo que sumiu do disco: 404, nao 500
            const sem = await venda({ nf: null, conferencia: { comoVai: "MOTOBOY" } });
            await prisma.pedidoDeVenda.update({ where: { id: sem.pedidoId }, data: { nf: { ...NF_OK, chave: "4".repeat(44) } } });
            await prisma.conferenciaDeVenda.update({ where: { id: sem.conferenciaId }, data: { notaArquivos: { chave: "4".repeat(44), xml: `dados/notas/${"4".repeat(44)}.xml`, pdf: `dados/notas/${"4".repeat(44)}.pdf` } } });
            conferir("rota da nota: arquivo que sumiu do disco é 404", (await rotaNota.GET(new Request("http://x/nota?tipo=pdf"), ctx(sem.conferenciaId))).status, 404);
            const fora = await venda({ nf: null, conferencia: { comoVai: "MOTOBOY" } });
            await prisma.pedidoDeVenda.update({ where: { id: fora.pedidoId }, data: { nf: { ...NF_OK, chave: "3".repeat(44) } } });
            await prisma.conferenciaDeVenda.update({ where: { id: fora.conferenciaId }, data: { notaArquivos: { chave: "3".repeat(44), xml: "../.env", pdf: "../.env" } } });
            conferir("rota da nota: caminho gravado fora de dados/notas nunca é lido", (await rotaNota.GET(new Request("http://x/nota?tipo=pdf"), ctx(fora.conferenciaId))).status, 404);
          } finally {
            for (const c of [chaveN]) for (const ext of ["xml", "pdf"]) if (existe(`dados/notas/${c}.${ext}`)) apagar(`dados/notas/${c}.${ext}`);
          }
        }

        // ---- Reabrir mantem a nota, o Como vai e a etiqueta
        {
          const em = new Date();
          const v = await venda({ conferencia: { notaOrigem: "RISE", notaPor: "ana", notaEm: em, notaImpressaPor: "ana", notaImpressaEm: em, comoVai: "TRANSPORTADORA", comoVaiPor: "ana", etiquetaImpressaPor: "ana", etiquetaImpressaEm: em, etiquetaManual: { rastreio: "ZZ9", transportadora: null, por: "ana", em: em.toISOString() }, emailDaNotaResultado: "ENVIADO" } });
          const antes = await confDe(v);
          // I-2: com a nota (e a etiqueta) o Reabrir pergunta antes, e sem a confirmacao nada muda
          const pergunta = await reabrirConferencia(v.conferenciaId, { login: "zz" });
          conferir("I-2: reabrir com a nota pergunta antes e não reabre", [pergunta.ok, pergunta.confirmar, (await confDe(v)).situacao, (await confDe(v)).embalagemId === antes.embalagemId], [false, "Esta venda já tem a nota 4182 e a etiqueta. Reabrir não muda a nota: para corrigir, cancele no painel do Bling.", "CONCLUIDA", true]);
          const r = await reabrirConferencia(v.conferenciaId, { login: "zz", confirmado: true });
          const depois = await confDe(v);
          const iguais = ["notaOrigem", "notaPor", "notaEm", "notaImpressaPor", "notaImpressaEm", "comoVai", "comoVaiPor", "etiquetaImpressaPor", "etiquetaImpressaEm", "emailDaNotaResultado"].every((k) => JSON.stringify(antes[k]) === JSON.stringify(depois[k]));
          conferir("reabrir: as colunas da nota, do Como vai e da etiqueta ficam", [r.ok, iguais, depois.etiquetaManual?.rastreio, (await nfDe(v))?.numero], [true, true, "ZZ9", "4182"]);
          conferir("reabrir: só a embalagem sai", [depois.embalagemId, depois.situacao], [null, "ABERTA"]);

          // I-2: só a etiqueta comprada também pergunta; sem nota nem etiqueta reabre direto
          const soEtiqueta = await venda({ nf: null });
          await envioRise(soEtiqueta);
          const pe = await reabrirConferencia(soEtiqueta.conferenciaId, { login: "zz" });
          conferir("I-2: só a etiqueta comprada pergunta", [pe.ok, pe.confirmar, (await confDe(soEtiqueta)).situacao], [false, "Esta venda já tem a etiqueta. Reabrir não muda a etiqueta: para trocar, cancele a etiqueta antes.", "CONCLUIDA"]);
          const limpa = await venda({ nf: null });
          const rl = await reabrirConferencia(limpa.conferenciaId, { login: "zz" });
          conferir("I-2: sem nota nem etiqueta reabre sem perguntar", [rl.ok, rl.confirmar ?? null, (await confDe(limpa)).situacao], [true, null, "ABERTA"]);
        }

        // ---- Saldo curto na compra: o saldo lido e o link
        {
          const v = await venda({ conferencia: { notaImpressaEm: new Date() }, envio: { servico: "PAC" } });
          const prep = await prepararEtiquetaDaConferencia(v.conferenciaId, { login: "ana", travas: travasAbertas });
          const antesDaTrava = config.travas.freteCompra;
          config.travas.freteCompra = true;
          try {
            saldoFalso = 12.4;
            const r = await comprarEtiqueta(prep.envioId, "zz");
            conferir("saldo curto: a mensagem traz o saldo lido e o valor", [r.ok, r.erro], [false, "Saldo insuficiente: R$12,40 na carteira para R$20,00."]);
            conferir("saldo curto: devolve o link Adicionar saldo", r.link, "/envios/saldo");
            const outroMotivo = await comprarEtiqueta(prep.envioId, "zz");
            conferir("saldo curto de novo: o mesmo link", outroMotivo.link, "/envios/saldo");
          } finally {
            config.travas.freteCompra = antesDaTrava;
            saldoFalso = 100;
          }
        }

        // ---- Reenviar o e-mail: a frase curta que a tela mostra
        {
          conferir("reenvio: enviado", mensagemDoReenvio({ ok: true, resultado: "ENVIADO" }), { ok: true, mensagem: "E-mail enviado ao cliente." });
          conferir("reenvio: trava", mensagemDoReenvio({ ok: true, resultado: "TRAVA" }), { ok: false, erro: "O envio de e-mail está desligado neste ambiente." });
          conferir("reenvio: sem e-mail", mensagemDoReenvio({ ok: true, resultado: "SEM_EMAIL" }), { ok: false, erro: "O cliente não tem e-mail cadastrado." });
          conferir("reenvio: falha", mensagemDoReenvio({ ok: false, resultado: "FALHA", erro: "FALHA: smtp fora" }), { ok: false, erro: "Não consegui enviar: smtp fora." });
          conferir("reenvio: já em andamento", mensagemDoReenvio({ ok: true, resultado: "ENVIANDO", jaTratado: true }), { ok: false, erro: "O e-mail já está sendo enviado." });
          conferir("reenvio: recusa do envio (nota não autorizada)", mensagemDoReenvio({ ok: false, resultado: null, erro: "A nota ainda não está autorizada." }), { ok: false, erro: "A nota ainda não está autorizada." });
        }

        // ---- As ações passam o gancho real da nota
        {
          const { readFileSync: ler } = await import("node:fs");
          const fonte = ler(new URL("../src/app/pedidos/conferencia/acoes.js", import.meta.url), "utf8");
          conferir("as ações emitir e atualizar passam o gancho real", [/emitirNotaDaConferencia\(conferenciaId, \{ login, aoAutorizar: aoAutorizarDaNota \}\)/.test(fonte), /atualizarNotaDaConferencia\(conferenciaId, \{ aoAutorizar: aoAutorizarDaNota \}\)/.test(fonte), /enviarEmailDaNota\(conferenciaId, \{ reenviar: true \}\)/.test(fonte)], [true, true, true]);
        }
      } finally {
        Object.assign(ME, original);
      }
    }

    // -----------------------------------------------------------------------
    // Gerar NF pelo emissor do Mercado Livre (entrega 3, Task 2, src/lib/conferencia/notaML.js), contra o ML falso
    // -----------------------------------------------------------------------
    console.log("\nEntrega 3 ML: Gerar NF");
    {
      const { emitirNotaDoML, atualizarNotaDoML, confirmarSemNotaNoML, pedidosDaNota, MENSAGENS_DA_NOTA_ML: MM } = await import("../src/lib/conferencia/notaML.js");
      const { pegarTravaDoClique, soltarTravaDoClique } = await import("../src/lib/conferencia/notaBling.js");
      const { passosDaVenda } = await import("../src/lib/conferencia/passos.js");
      const { travasDosPassos } = await import("../src/lib/conferencia/dosPassos.js");
      const { criarMLFalso } = await import("./lib/mlFalso.js");
      const { readFileSync } = await import("node:fs");
      const fx = (nome) => JSON.parse(readFileSync(new URL(`./lib/fixtures/pedidos/${nome}.json`, import.meta.url), "utf8"));
      const LIVREML = { nfe: true, nfeCanais: ["MERCADO_LIVRE"] };

      let nm = 0;
      // Uma venda do ML conferida com a embalagem; `carrinho` (a lista da venda de carrinho) e o pack no lugar do id.
      const vendaML = async ({ carrinho = null, conferencia = {}, embalagem = true } = {}) => {
        nm += 1;
        const mlId = 2000099100 + nm;
        const v = await vendaBling({ origem: "MERCADO_LIVRE", embalagem, conferencia });
        await prisma.pedidoDeVenda.update({
          where: { id: v.pedidoId },
          data: { idExterno: String(mlId), ...(carrinho ? { carrinho, packId: String(mlId), pedidosDoCarrinho: carrinho.map((c) => c.pedido) } : {}) },
        });
        return { ...v, mlId };
      };
      const mlCom = (v, extra = {}) => criarMLFalso({ pedidos: [{ ...fx("ml-order"), id: v.mlId }], envios: [fx("ml-shipment")], custosDosEnvios: { 40000000001: fx("ml-shipment-costs") }, ...extra });
      const emitirML = (v, ml, extra = {}) => emitirNotaDoML(v.conferenciaId, { login: "zz", ml, travas: LIVREML, ...extra });
      const postsDaNota = (ml) => ml.escritas.filter((e) => e.metodo === "POST" && /\/invoices\/orders$/.test(e.caminho));
      const leiturasDaNota = (ml) => ml.chamadas.filter((c) => /\/invoices\/orders\/\d+$/.test(c.caminho));
      const fatura = (v, extra = {}) => ({ ...fx("ml-invoice"), order_id: v.mlId, ...extra });
      const estadoDoPasso = async (v, ml) => {
        const c = await confDe(v);
        const pedido = await prisma.pedidoDeVenda.findUnique({ where: { id: v.pedidoId } });
        const lista = passosDaVenda({ conferencia: c, pedido: { origem: "MERCADO_LIVRE", envio: pedido.envio, nf: pedido.nf }, envio: null, travas: travasDosPassos("MERCADO_LIVRE", LIVREML) });
        return lista.find((x) => x.id === "gerarNF");
      };
      // A falha programada de leitura casa so caminhos de /invoices (o ML falso nao rouba as outras leituras).
      const caminhoDaNota = async (ml) => `/users/${await ml.usuarioId()}/invoices/orders`;
      const ERRO_14 = { message: "Dados do destinatário inválidos", error_code: "14", status: 400 };

      // pedidosDaNota: pura
      conferir("pedidosDaNota: sem carrinho, o id da venda", pedidosDaNota({ idExterno: "2000099001", carrinho: null }), ["2000099001"]);
      conferir("pedidosDaNota: carrinho, só os ATIVOS (chave `pedido` da leitura)", pedidosDaNota({ idExterno: "2000099500", carrinho: [{ pedido: "2000099501", situacao: "ATIVO" }, { pedido: "2000099502", situacao: "CANCELADO" }, { pedido: "2000099503", situacao: "DEVOLVIDO" }, { pedido: "2000099504", situacao: "ATIVO" }] }), ["2000099501", "2000099504"]);
      conferir("pedidosDaNota: carrinho com `idExterno` também vale", pedidosDaNota({ idExterno: "2000099500", carrinho: [{ idExterno: "2000099501", situacao: "ATIVO" }, { idExterno: "2000099502", situacao: "CANCELADO" }] }), ["2000099501"]);
      conferir("pedidosDaNota: carrinho sem ativo = vazia", pedidosDaNota({ idExterno: "2000099500", carrinho: [{ pedido: "2000099501", situacao: "CANCELADO" }] }), []);

      // A trava do clique extraida do Bling: uma passa, a outra nao, e a solta so solta a propria
      {
        const v = await vendaML();
        const a = await pegarTravaDoClique(v.conferenciaId);
        const b = await pegarTravaDoClique(v.conferenciaId);
        conferir("trava do clique: a 1ª passa, a 2ª não", [a instanceof Date, b], [true, null]);
        await soltarTravaDoClique(v.conferenciaId, new Date(0));
        conferir("trava do clique: soltar com a hora de outro não solta", (await confDe(v)).notaEmissaoEm !== null, true);
        await soltarTravaDoClique(v.conferenciaId, a);
        conferir("trava do clique: solta a própria", (await confDe(v)).notaEmissaoEm, null);
      }

      // Trava fechada: nenhuma chamada
      {
        const v = await vendaML();
        const ml = mlCom(v);
        const r = await emitirML(v, ml, { travas: { nfe: true, nfeCanais: ["BLING"] } });
        conferir("ML nota: recusa com a trava fechada, 0 POST", [r.ok, /NFE_EMISSAO_CANAIS/.test(r.erro ?? ""), postsDaNota(ml).length, ml.chamadas.length, (await confDe(v)).notaEmissaoEm], [false, true, 0, 0, null]);
        const geral = await emitirML(v, ml, { travas: { nfe: false, nfeCanais: ["MERCADO_LIVRE"] } });
        conferir("ML nota: trava geral fechada recusa sem chamar", [geral.ok, /NFE_EMISSAO\)/.test(geral.erro ?? ""), ml.chamadas.length], [false, true, 0]);
      }

      // Recusas antes de qualquer chamada
      {
        const ml = criarMLFalso();
        const bling = await vendaBling();
        conferir("ML nota: venda do Bling recusa", (await emitirML(bling, ml)).erro, "Esta venda não é do Mercado Livre.");
        const sem = await vendaML({ embalagem: false });
        conferir("ML nota: sem embalagem recusa", (await emitirML(sem, ml)).erro, "Escolha a embalagem.");
        const aberta = await vendaML({ conferencia: { situacao: "ABERTA", concluidaPor: null, concluidaEm: null } });
        conferir("ML nota: conferência não concluída recusa", (await emitirML(aberta, ml)).erro, MM.naoConcluida);
        const cancelada = await vendaML();
        await prisma.pedidoDeVenda.update({ where: { id: cancelada.pedidoId }, data: { status: "CANCELADO" } });
        conferir("ML nota: venda cancelada recusa", (await emitirML(cancelada, ml)).erro, "A venda foi cancelada no Mercado Livre.");
        const semAtivo = await vendaML({ carrinho: [{ pedido: "2000099601", situacao: "CANCELADO" }] });
        conferir("ML nota: carrinho sem pedido ativo recusa", (await emitirML(semAtivo, ml)).erro, "Nenhum pedido ativo nesta venda.");
        const emCurso = await vendaML({ conferencia: { notaEmissaoEm: new Date(Date.now() - 30_000) } });
        conferir("ML nota: emissão de 30 s atrás recusa", (await emitirML(emCurso, ml)).erro, MM.emAndamento);
        const incerta = await vendaML({ conferencia: { notaIncerta: true } });
        conferir("ML nota: nota incerta recusa", (await emitirML(incerta, ml)).erro, MM.verifiqueAntes);
        const autorizada = await vendaML();
        await prisma.pedidoDeVenda.update({ where: { id: autorizada.pedidoId }, data: { nf: { origem: "MERCADO_LIVRE", idExterno: "1", numero: "10", serie: "1", status: "authorized" } } });
        const jaTem = await emitirML(autorizada, ml);
        conferir("ML nota: nota autorizada no pedido: ok sem chamar", [jaTem.ok, ml.chamadas.length], [true, 0]);
        conferir("ML nota: a trava alheia fica", (await confDe(emCurso)).notaEmissaoEm !== null, true);
        const bloqueada = await vendaML();
        const mlBloqueado = mlCom(bloqueada, { codigosLiberados: ["OUTRO-CODIGO"] });
        const rb = await emitirML(bloqueada, mlBloqueado);
        conferir("ML nota: código fora da lista liberada recusa antes de ler", [rb.ok, /Escrita bloqueada/.test(rb.erro ?? ""), mlBloqueado.chamadas.length, (await confDe(bloqueada)).notaEmissaoEm], [false, true, 0, null]);
        const velha = await vendaML({ conferencia: { notaEmissaoEm: new Date(Date.now() - 3 * 60_000) } });
        const mlVelha = mlCom(velha);
        conferir("ML nota: emissão de 3 min atrás (caiu) libera", [(await emitirML(velha, mlVelha)).ok, postsDaNota(mlVelha).length], [true, 1]);
      }

      // Le antes de escrever: nota ja autorizada no ML (emitida no faturador)
      {
        const v = await vendaML();
        const ml = mlCom(v, { faturas: [fatura(v)] });
        const ganchos = [];
        const r = await emitirML(v, ml, { aoAutorizar: async (id) => ganchos.push(id) });
        const nf = await nfDe(v);
        const c = await confDe(v);
        conferir("ML nota: lê antes, nota já autorizada no ML, 0 POST e pedido.nf gravado", [r.ok, postsDaNota(ml).length, nf?.numero, nf?.status, nf?.origem, c.notaOrigem, c.notaIncerta, c.notaErro, c.notaEmissaoEm], [true, 0, "1234", "authorized", "MERCADO_LIVRE", "CANAL", false, null, null]);
        conferir("ML nota: já autorizada no ML: o gancho roda (o e-mail filtra o canal)", ganchos, [v.conferenciaId]);
        conferir("ML nota: leu a nota do 1º pedido", leiturasDaNota(ml)[0]?.caminho, `/users/${await ml.usuarioId()}/invoices/orders/${v.mlId}`);
      }

      // Nota ja criada no ML com outro status: sem POST, e a frase manda conferir no faturador
      {
        const v = await vendaML();
        const ml = mlCom(v, { faturas: [fatura(v, { status: "rejected" })] });
        const r = await emitirML(v, ml);
        const c = await confDe(v);
        const FRASE = "O Mercado Livre tem a nota desta venda com a situação rejected. Confira no faturador do Mercado Livre.";
        conferir("ML nota: nota com outro status no ML: sem POST, erro com a situação", [r.ok, r.erro, postsDaNota(ml).length, c.notaErro, c.notaEm !== null, (await nfDe(v))?.status, c.notaEmissaoEm], [false, FRASE, 0, FRASE, true, "rejected", null]);
        const de2 = await emitirML(v, ml);
        conferir("ML nota: nota com outro status: 2º clique também não faz POST", [de2.ok, postsDaNota(ml).length], [false, 0]);
        const passo = await estadoDoPasso(v, ml);
        conferir("ML nota: o passo mostra o erro (Gerar aberto só pelo Verificar/faturador)", [passo.estado, passo.erro], ["aberto", FRASE]);
      }

      // Erro na leitura da nota que nao e o 404: erro, sem POST
      {
        const v = await vendaML();
        const ml = mlCom(v);
        ml.falhas.push({ metodo: "GET", caminho: await caminhoDaNota(ml), status: 500, dados: { message: "boom", status: 500 } });
        const r = await emitirML(v, ml);
        conferir("ML nota: leitura da nota com 500: erro e 0 POST", [r.ok, r.erro, postsDaNota(ml).length, (await confDe(v)).notaErro, (await confDe(v)).notaIncerta, (await confDe(v)).notaEmissaoEm], [false, MM.naoRespondeu, 0, MM.naoRespondeu, false, null]);
        const mlCai = mlCom(v);
        mlCai.falhas.push({ metodo: "GET", caminho: await caminhoDaNota(mlCai), lancar: true });
        const rc = await emitirML(v, mlCai);
        conferir("ML nota: leitura da nota que cai (rede): erro e 0 POST", [rc.ok, rc.erro, postsDaNota(mlCai).length], [false, MM.naoRespondeu, 0]);
        const mlSem = mlCom(v);
        mlSem.falhas.push({ metodo: "GET", caminho: await caminhoDaNota(mlSem), status: 403, dados: { message: "forbidden", status: 403 } });
        const rs = await emitirML(v, mlSem);
        conferir("ML nota: leitura da nota com 403: frase de permissão e 0 POST", [rs.erro, postsDaNota(mlSem).length], ["O acesso do Rise ao Mercado Livre não permite emitir nota (HTTP 403).", 0]);
      }

      // 404: POST com os pedidos ativos do carrinho (1 de 2), e a nota que fica na Sefaz
      {
        const v = await vendaML({ carrinho: [{ pedido: "2000099701", situacao: "ATIVO", itens: [] }, { pedido: "2000099702", situacao: "CANCELADO", itens: [] }] });
        const ml = mlCom(v, { statusDaNotaEmitida: "processing" });
        const r = await emitirML(v, ml);
        const posts = postsDaNota(ml);
        conferir("ML nota: 404 → POST com os pedidos ativos do carrinho", [r.ok, r.aguardando, posts.length, posts[0]?.corpo], [true, true, 1, { orders: [2000099701] }]);
        const ordem = ml.chamadas.filter((c) => /invoices/.test(c.caminho)).map((c) => c.caminho.replace(/^\/users\/\d+/, "/users/U")).concat(ml.escritas.map((e) => `POST ${e.caminho.replace(/^\/users\/\d+/, "/users/U")}`));
        conferir("ML nota: lê o 1º pedido ativo antes do POST", [ml.chamadas[0]?.caminho.endsWith("/invoices/orders/2000099701"), ordem], [true, ["/users/U/invoices/orders/2000099701", "POST /users/U/invoices/orders"]]);
        const c = await confDe(v);
        conferir("ML nota: processing grava a nota e o notaEm, sem erro nem dúvida", [(await nfDe(v))?.status, c.notaEm !== null, c.notaOrigem, c.notaPor, c.notaErro, c.notaIncerta, c.notaEmissaoEm], ["processing", true, "RISE", "zz", null, false, null]);
        const passo = await estadoDoPasso(v, ml);
        conferir("ML nota: status processing → esperando", [passo.estado, passo.detalhe], ["esperando", "Aguardando a Sefaz."]);
        // Atualizar: a nota fica autorizada no ML e o Atualizar a grava, sem escrever
        const ganchos = [];
        ml.faturas.find((f) => f.order_id === 2000099701).status = "authorized";
        const depois = postsDaNota(ml).length;
        const a = await atualizarNotaDoML(v.conferenciaId, { ml, aoAutorizar: async (id) => ganchos.push(id) });
        conferir("ML nota: status processing → Atualizar grava a autorizada, sem POST", [a.ok, a.achou, (await nfDe(v))?.status, postsDaNota(ml).length - depois, ganchos], [true, true, "authorized", 0, [v.conferenciaId]]);
        conferir("ML nota: depois de autorizada o passo está feito", (await estadoDoPasso(v, ml)).estado, "feito");
      }

      // authorized na resposta: feito, notaEm gravado, envio relido
      {
        const v = await vendaML();
        const ml = mlCom(v);
        const antes = (await prisma.pedidoDeVenda.findUnique({ where: { id: v.pedidoId } })).envio;
        const ganchos = [];
        const r = await emitirML(v, ml, { aoAutorizar: async (id) => ganchos.push(id) });
        const nf = await nfDe(v);
        const c = await confDe(v);
        conferir("ML nota: authorized na resposta → feito, notaEm gravado", [r.ok, r.aguardando, postsDaNota(ml).length, nf?.status, nf?.origem, c.notaOrigem, c.notaPor, c.notaEm !== null, c.notaErro, c.notaIncerta, c.notaEmissaoEm], [true, undefined, 1, "authorized", "MERCADO_LIVRE", "RISE", "zz", true, null, false, null]);
        conferir("ML nota: authorized → o gancho uma vez", ganchos, [v.conferenciaId]);
        const pedido = await prisma.pedidoDeVenda.findUnique({ where: { id: v.pedidoId } });
        conferir("ML nota: authorized → envio relido do canal", [antes?.id ?? null, pedido.envio?.id != null], [null, true]);
        conferir("ML nota: devolve a conferência com a nota", r.conferencia?.pedido?.nf?.status, "authorized");
        const deNovo = await emitirML(v, ml);
        conferir("ML nota: de novo: nota no pedido, nenhum POST a mais", [deNovo.ok, postsDaNota(ml).length, ml.faturas.length], [true, 1, 1]);
      }

      // 400 com error_code: nenhuma nota criada, Gerar aberto; o 2º clique faz novo POST
      {
        const v = await vendaML();
        const ml = mlCom(v);
        ml.falhas.push({ metodo: "POST", caminho: "/users/", status: 400, dados: ERRO_14 });
        const r = await emitirML(v, ml);
        const FRASE = "Dados do destinatário inválidos (código 14). Corrija no Mercado Livre e clique em Gerar NF de novo.";
        const c = await confDe(v);
        conferir("ML nota: 400 error_code 14 → notaErro com a mensagem e Gerar aberto", [r.ok, r.erro, c.notaErro, c.notaIncerta, c.notaEmissaoEm, c.notaEm, postsDaNota(ml).length], [false, FRASE, FRASE, false, null, null, 1]);
        const passo = await estadoDoPasso(v, ml);
        conferir("ML nota: 400 → o passo fica aberto com o erro", [passo.estado, passo.erro], ["aberto", FRASE]);
        const r2 = await emitirML(v, ml);
        conferir("ML nota: 400 → o 2º clique faz novo POST", [r2.ok, postsDaNota(ml).length, (await nfDe(v))?.status, (await confDe(v)).notaErro], [true, 2, "authorized", null]);
        conferir("ML nota: 400 não criou fatura; o 2º POST criou uma só", ml.faturas.length, 1);
      }

      // 403 e 401: a frase de permissao, nada criado
      {
        for (const status of [401, 403]) {
          const v = await vendaML();
          const ml = mlCom(v);
          ml.falhas.push({ metodo: "POST", caminho: "/users/", status, dados: { message: "forbidden", status } });
          const r = await emitirML(v, ml);
          conferir(`ML nota: ${status} → frase de permissão, sem dúvida`, [r.erro, (await confDe(v)).notaIncerta, (await confDe(v)).notaEmissaoEm], [`O acesso do Rise ao Mercado Livre não permite emitir nota (HTTP ${status}).`, false, null]);
        }
      }

      // 4xx SEM error_code nao diz que nada foi criado: incerta (so 4xx com codigo e 401/403 sao recusa limpa)
      for (const status of [422, 400]) {
        const v = await vendaML();
        const ml = mlCom(v);
        ml.falhas.push({ metodo: "POST", caminho: "/users/", status, dados: { message: "Pedido sem itens faturáveis", status } });
        const r = await emitirML(v, ml);
        const c = await confDe(v);
        conferir(`ML nota: ${status} sem error_code → incerta, sem dizer que o ML recusou`, [r.ok, r.erro, c.notaIncerta, c.notaErro, postsDaNota(ml).length], [false, MM.incerta, true, null, 1]);
        const de2 = await emitirML(v, ml);
        conferir(`ML nota: ${status} sem error_code → Gerar recusado sem POST`, [de2.ok, de2.erro, postsDaNota(ml).length], [false, MM.verifiqueAntes, 1]);
      }

      // 503, 429, 500, rede e 409: pode ter criado → incerta, Gerar recusado sem POST
      {
        const casos = [
          ["503", { status: 503, dados: { message: "unavailable", status: 503 } }],
          ["429", { status: 429, dados: { message: "too many", status: 429 } }],
          ["500", { status: 500, dados: { message: "boom", status: 500 } }],
          ["rede/timeout", { lancar: true }],
          ["409", { status: 409, dados: { message: "invoice already exists", status: 409 } }],
          ["2xx sem status reconhecível", { status: 201, dados: { ok: true } }],
        ];
        for (const [nome, falha] of casos) {
          const v = await vendaML();
          const ml = mlCom(v);
          ml.falhas.push({ metodo: "POST", caminho: "/users/", ...falha });
          const r = await emitirML(v, ml);
          const c = await confDe(v);
          conferir(`ML nota: ${nome} depois do POST → incerta`, [r.ok, r.erro, c.notaIncerta, c.notaErro, c.notaEmissaoEm, c.notaEm, postsDaNota(ml).length], [false, MM.incerta, true, null, null, null, 1]);
          const de2 = await emitirML(v, ml);
          conferir(`ML nota: ${nome} → Gerar recusado sem POST`, [de2.ok, de2.erro, postsDaNota(ml).length], [false, MM.verifiqueAntes, 1]);
          if (nome === "503") {
            const passo = await estadoDoPasso(v, ml);
            conferir("ML nota: 503 → o passo pede o Verificar", passo.estado, "incerta");
          }
        }
      }

      // Verificar sem nota mantem a incerta; "Conferi no ML" libera; Verificar com nota grava
      {
        const v = await vendaML();
        const ml = mlCom(v);
        ml.falhas.push({ metodo: "POST", caminho: "/users/", status: 503, dados: { message: "unavailable", status: 503 } });
        await emitirML(v, ml);
        const ver = await atualizarNotaDoML(v.conferenciaId, { ml });
        const c = await confDe(v);
        conferir("ML nota: Verificar sem nota mantém a incerta e diz a saída", [ver.ok, ver.achou, c.notaIncerta, c.notaErro], [true, false, true, MM.semResposta]);
        const gerar = await emitirML(v, ml);
        conferir("ML nota: depois do Verificar sem nota o Gerar segue recusado, sem POST", [gerar.erro, postsDaNota(ml).length], [MM.verifiqueAntes, 1]);
        const passo = await estadoDoPasso(v, ml);
        conferir("ML nota: o passo segue pedindo o Verificar com a saída", [passo.estado, passo.detalhe], ["incerta", MM.semResposta]);

        const conferi = await confirmarSemNotaNoML(v.conferenciaId, { login: "zz", ml });
        const liberada = await confDe(v);
        conferir("ML nota: Conferi no ML: não há nota libera a dúvida", [conferi.ok, conferi.achou, liberada.notaIncerta, liberada.notaErro], [true, false, false, null]);
        const outra = await emitirML(v, ml);
        conferir("ML nota: liberada, o Gerar volta a emitir (1 nota)", [outra.ok, postsDaNota(ml).length, ml.faturas.length], [true, 2, 1]);
      }

      // Verificar acha a nota que o ML criou e a resposta se perdeu
      {
        const v = await vendaML();
        const ml = mlCom(v);
        ml.falhas.push({ metodo: "POST", caminho: "/users/", status: 503, dados: { message: "unavailable", status: 503 } });
        await emitirML(v, ml);
        ml.faturas.push(fatura(v));
        const ganchos = [];
        const ver = await atualizarNotaDoML(v.conferenciaId, { ml, aoAutorizar: async (id) => ganchos.push(id) });
        const c = await confDe(v);
        conferir("ML nota: Verificar acha a nota: grava, tira a dúvida, sem POST novo", [ver.achou, (await nfDe(v))?.status, c.notaIncerta, c.notaErro, c.notaOrigem, postsDaNota(ml).length, ganchos], [true, "authorized", false, null, "CANAL", 1, [v.conferenciaId]]);
      }

      // Conferi no ML: recusas (com notaEm, com emissão em curso, venda de outro canal) e a nota que apareceu
      {
        const comNota = await vendaML({ conferencia: { notaIncerta: true, notaEm: new Date(), notaOrigem: "RISE" } });
        const ml = mlCom(comNota);
        const r = await confirmarSemNotaNoML(comNota.conferenciaId, { login: "zz", ml });
        conferir("ML nota: Conferi no ML com notaEm recusa (a nota existiu)", [r.ok, r.erro, (await confDe(comNota)).notaIncerta, ml.chamadas.length], [false, MM.perdida, true, 0]);
        const noAr = await vendaML({ conferencia: { notaIncerta: true, notaEmissaoEm: new Date() } });
        const rn = await confirmarSemNotaNoML(noAr.conferenciaId, { login: "zz", ml: mlCom(noAr) });
        conferir("ML nota: Conferi no ML com emissão em curso recusa", [rn.ok, rn.erro, (await confDe(noAr)).notaIncerta], [false, MM.emAndamento, true]);
        const bling = await vendaBling({ conferencia: { notaIncerta: true } });
        conferir("ML nota: Conferi no ML numa venda do Bling recusa", (await confirmarSemNotaNoML(bling.conferenciaId, { login: "zz", ml })).erro, "Esta venda não é do Mercado Livre.");
        const semDuvida = await vendaML();
        conferir("ML nota: Conferi no ML sem dúvida: nada a fazer, sem chamada", [(await confirmarSemNotaNoML(semDuvida.conferenciaId, { login: "zz", ml })).achou, ml.chamadas.length], [false, 0]);
        const apareceu = await vendaML({ conferencia: { notaIncerta: true } });
        const mlComNota = mlCom(apareceu, { faturas: [fatura(apareceu)] });
        const ra = await confirmarSemNotaNoML(apareceu.conferenciaId, { login: "zz", ml: mlComNota });
        conferir("ML nota: Conferi no ML relê antes: a nota apareceu, grava e nada é liberado", [ra.ok, ra.achou, (await nfDe(apareceu))?.status, (await confDe(apareceu)).notaIncerta, postsDaNota(mlComNota).length], [true, true, "authorized", false, 0]);
      }

      // O Rise ja mandou uma nota (notaEm) e o ML nao a acha (404): nao gera outra
      {
        const v = await vendaML({ conferencia: { notaEm: new Date(), notaPor: "zz", notaOrigem: "RISE" } });
        const ml = mlCom(v);
        const r = await emitirML(v, ml);
        const c = await confDe(v);
        conferir("ML nota: nota já enviada pelo Rise e sem nota no ML: não gera outra", [r.ok, r.erro, postsDaNota(ml).length, c.notaIncerta, c.notaErro, c.notaEmissaoEm], [false, MM.perdida, 0, true, MM.perdida, null]);
        const ver = await atualizarNotaDoML(v.conferenciaId, { ml });
        const depois = await confDe(v);
        conferir("ML nota: Verificar dessa venda tira a dúvida mas guarda a saída e o Gerar segue recusando", [ver.achou, depois.notaIncerta, depois.notaErro], [false, false, MM.perdida]);
        const de2 = await emitirML(v, ml);
        conferir("ML nota: Gerar de novo diz a saída, sem POST", [de2.erro, postsDaNota(ml).length], [MM.perdida, 0]);
      }

      // Clique duplo (duas abas): uma nota so
      {
        const v = await vendaML();
        const ml = mlCom(v);
        const [a, b] = await Promise.all([emitirML(v, ml), emitirML(v, ml)]);
        conferir("ML nota: clique duplo → 1 POST", [postsDaNota(ml).length, ml.faturas.length], [1, 1]);
        conferir("ML nota: clique duplo → a nota sai", [a.ok || b.ok, (await nfDe(v))?.status], [true, "authorized"]);
        const recusa = [a, b].find((x) => !x.ok);
        if (recusa) conferir("ML nota: clique duplo → o segundo recusa", recusa.erro, MM.emAndamento);
        const tres = await vendaML();
        const mlTres = mlCom(tres);
        await Promise.all([1, 2, 3].map(() => emitirML(tres, mlTres)));
        conferir("ML nota: três cliques ao mesmo tempo → 1 POST", [postsDaNota(mlTres).length, mlTres.faturas.length], [1, 1]);
      }

      // Outro clique fez a emissao inteira entre a leitura do topo e a trava deste: com a trava na mao, relê e nao repete o POST
      {
        const v = await vendaML();
        const ml = mlCom(v);
        const emissoes = [];
        const r = await emitirML(v, ml, {
          aoAutorizar: async () => emissoes.push("b"),
          _antesDaTrava: async () => {
            await emitirML(v, ml);
          },
        });
        conferir("ML nota: outro clique emitiu entre a leitura do topo e a trava: 1 POST e 1 fatura", [r.ok, postsDaNota(ml).length, ml.faturas.length], [true, 1, 1]);
        conferir("ML nota: ...e quem achou a nota pronta na releitura nao repete o gancho de uma emissao que nao fez", [(await confDe(v)).notaIncerta, (await confDe(v)).notaEmissaoEm], [false, null]);
      }

      // A marca "incerta" e a trava renovada ja estao gravadas QUANDO o POST sai (e ficam se o processo morre no meio do POST)
      {
        const v = await vendaML();
        const ml = mlCom(v);
        const original = ml.post;
        let noPost = null;
        ml.post = async (caminho, ...resto) => {
          const c = await confDe(v);
          noPost = { incerta: c.notaIncerta, trava: c.notaEmissaoEm instanceof Date };
          return original(caminho, ...resto);
        };
        const r = await emitirML(v, ml);
        conferir("ML nota: no instante do POST a conferência já estava incerta e com a trava", [noPost, r.ok, postsDaNota(ml).length], [{ incerta: true, trava: true }, true, 1]);
        conferir("ML nota: depois da resposta ok a marca incerta sai", [(await confDe(v)).notaIncerta], [false]);
      }
      {
        const v = await vendaML();
        const ml = mlCom(v);
        let noPost = null;
        ml.post = async () => {
          const c = await confDe(v);
          noPost = c.notaIncerta;
          throw new Error("processo morreu no meio do POST");
        };
        const r = await emitirML(v, ml);
        const c = await confDe(v);
        conferir("ML nota: POST que morre depois de a marca gravada: fica incerta", [noPost, r.ok, r.erro, c.notaIncerta], [true, false, MM.incerta, true]);
        const de2 = await emitirML(v, ml);
        conferir("ML nota: ...e o Gerar seguinte e recusado sem POST", [de2.ok, de2.erro, postsDaNota(ml).length], [false, MM.verifiqueAntes, 0]);
      }

      // O envio relido: uma falha ao reler nunca derruba a nota
      {
        const v = await vendaML();
        const ml = criarMLFalso({ pedidos: [] });
        const r = await emitirML(v, ml);
        conferir("ML nota: falha ao reler o envio só vai ao log: a nota fica feita", [r.ok, (await nfDe(v))?.status], [true, "authorized"]);
      }

      // O que a acao escolhe pela origem, estatico sobre o fonte
      {
        const fonte = readFileSync(new URL("../src/app/pedidos/conferencia/acoes.js", import.meta.url), "utf8");
        const corpo = (nome) => {
          const ini = fonte.indexOf(`export async function ${nome}`);
          const fim = fonte.indexOf("\nexport ", ini + 1);
          return ini < 0 ? "" : fonte.slice(ini, fim > 0 ? fim : undefined);
        };
        const emitir = corpo("emitirNotaAcao");
        const atualizar = corpo("atualizarNotaAcao");
        const sem = corpo("confirmarSemNotaNoCanalAcao");
        conferir("acoes: emitirNotaAcao escolhe notaML para MERCADO_LIVRE e notaBling para BLING", [/MERCADO_LIVRE/.test(emitir), /emitirNotaDoML\(/.test(emitir), /emitirNotaDaConferencia\(conferenciaId, \{ login, aoAutorizar: aoAutorizarDaNota \}\)/.test(emitir), /emitirNotaDoML\(conferenciaId, \{ login, aoAutorizar: aoAutorizarDaNota \}\)/.test(emitir)], [true, true, true, true]);
        conferir("acoes: atualizarNotaAcao escolhe pela origem", [/MERCADO_LIVRE/.test(atualizar), /atualizarNotaDoML\(/.test(atualizar), /atualizarNotaDaConferencia\(conferenciaId, \{ aoAutorizar: aoAutorizarDaNota \}\)/.test(atualizar)], [true, true, true]);
        conferir("acoes: confirmarSemNotaNoCanalAcao escolhe pela origem, o nome antigo saiu", [/MERCADO_LIVRE/.test(sem), /confirmarSemNotaNoML\(/.test(sem), /confirmarSemNotaNoBling\(/.test(sem), fonte.includes("confirmarSemNotaNoBlingAcao")], [true, true, true, false]);
        const guarda = (texto) => texto.split("\n").slice(0, 7).join("\n");
        conferir("acoes: as três conferem o acesso nas 7 primeiras linhas", [emitir, atualizar, sem].map((t) => /negarSemAcesso\(/.test(guarda(t))), [true, true, true]);
        const tela = readFileSync(new URL("../src/components/pedidos/PassosDaVenda.jsx", import.meta.url), "utf8");
        conferir("a tela chama a ação renomeada", [tela.includes("confirmarSemNotaNoCanalAcao"), tela.includes("confirmarSemNotaNoBlingAcao")], [true, false]);
      }

      // ---- Etiqueta do Mercado Livre pela conferencia (entrega 3, Task 3): o Rise so baixa o PDF do ML e o serve
      console.log("\nEntrega 3 ML: Imprimir etiqueta");
      {
        const { marcarEtiquetaImpressa } = await import("../src/lib/conferencia/banco.js");
        const { etiquetaDoMLParaImprimir } = await import("../src/lib/conferencia/paraImprimir.js");
        const { imprimirEtiquetaAcao } = await import("../src/app/pedidos/conferencia/acoes.js");
        const NOTA_ML = { origem: "MERCADO_LIVRE", idExterno: "1", numero: "4182", serie: "1", chave: "6".repeat(44), status: "authorized" };
        const ENVIO_LIBERADO = { id: "4330", modo: "me2", statusDaOrigem: "ready_to_ship", substatus: "ready_to_print" };
        const vendaEtq = async ({ envio = ENVIO_LIBERADO, nf = NOTA_ML, conferencia = {} } = {}) => {
          const v = await vendaML({ conferencia });
          await prisma.pedidoDeVenda.update({ where: { id: v.pedidoId }, data: { nf, envio } });
          return v;
        };
        const confEtq = (v) => prisma.conferenciaDeVenda.findUnique({ where: { id: v.conferenciaId } });
        const PDF = new TextEncoder().encode("%PDF-1.4\n% zz etiqueta ml\n");
        // O ML falso desta rodada: devolve o que se pedir e anota o caminho pedido.
        const buscarFalso = (corpo, { ok = true, status = 200 } = {}) => {
          const pedidos = [];
          const buscar = async (url) => {
            pedidos.push(url);
            return { ok, status, arrayBuffer: async () => corpo.buffer.slice(corpo.byteOffset, corpo.byteOffset + corpo.byteLength), headers: { get: () => "application/pdf" } };
          };
          return { buscar, pedidos };
        };
        const obterToken = async () => "token-falso";

        {
          const v = await vendaEtq();
          const r = await marcarEtiquetaImpressa(v.conferenciaId, { login: "ana" });
          conferir("ML etiqueta: marcarEtiquetaImpressa devolve a rota e não marca", [r.ok, r.url, (await confEtq(v)).etiquetaImpressaEm, (await confEtq(v)).etiquetaImpressaPor], [true, `/pedidos/conferencia/${v.conferenciaId}/etiqueta-ml`, null, null]);
          // A ação do clique entrega a mesma url, sem trocar nada (a tela abre o PDF por ela)
          const fonteAcoes = readFileSync(new URL("../src/app/pedidos/conferencia/acoes.js", import.meta.url), "utf8");
          const corpoDaAcao = fonteAcoes.slice(fonteAcoes.indexOf("export async function imprimirEtiquetaAcao"));
          conferir("ML etiqueta: imprimirEtiquetaAcao passa o resultado de marcarEtiquetaImpressa sem trocar a url", [/protegendo\(\(login\) => marcarEtiquetaImpressa\(conferenciaId, \{ login \}\)\)/.test(corpoDaAcao), typeof imprimirEtiquetaAcao], [true, "function"]);
        }
        {
          const v = await vendaEtq();
          const { buscar, pedidos } = buscarFalso(PDF);
          const r = await etiquetaDoMLParaImprimir(v.conferenciaId, { login: "ana", buscar, obterToken });
          const c = await confEtq(v);
          conferir("ML etiqueta: PDF servido marca impressa", [r.ok, Buffer.from(r.bytes ?? []).toString("latin1").startsWith("%PDF"), c.etiquetaImpressaPor, c.etiquetaImpressaEm !== null], [true, true, "ana", true]);
          conferir("ML etiqueta: pede o envio certo em PDF", pedidos, ["https://api.mercadolibre.com/shipment_labels?shipment_ids=4330&response_type=pdf"]);
          // Reimpressao: o passo agora esta feito, baixa de novo e quem/quando nao mudam
          const antes = c.etiquetaImpressaEm.getTime();
          await new Promise((res) => setTimeout(res, 15));
          const outra = buscarFalso(PDF);
          const r2 = await etiquetaDoMLParaImprimir(v.conferenciaId, { login: "beto", buscar: outra.buscar, obterToken });
          const c2 = await confEtq(v);
          conferir("ML etiqueta: reimpressão com o passo feito baixa de novo", [r2.ok, outra.pedidos.length, c2.etiquetaImpressaPor, c2.etiquetaImpressaEm.getTime() === antes], [true, 1, "ana", true]);
        }
        {
          const v = await vendaEtq();
          const { buscar } = buscarFalso(new TextEncoder().encode('{"error":"not_printable_status"}'), { ok: false, status: 400 });
          const r = await etiquetaDoMLParaImprimir(v.conferenciaId, { login: "ana", buscar, obterToken });
          conferir("ML etiqueta: 400 not_printable_status não marca e dá a frase", [r.ok, r.erro, (await confEtq(v)).etiquetaImpressaEm], [false, "O Mercado Livre não liberou a etiqueta agora. Feche e abra a venda de novo em alguns minutos.", null]);
          const fora = buscarFalso(new TextEncoder().encode("x"), { ok: false, status: 503 });
          const errosLogados = []; const consoleErro = console.error; console.error = (...a) => errosLogados.push(a.join(" "));
          const r5 = await etiquetaDoMLParaImprimir(v.conferenciaId, { login: "ana", buscar: fora.buscar, obterToken });
          console.error = consoleErro;
          conferir("ML etiqueta: erro genérico loga o id do envio e o erro original", [errosLogados.length, /4330/.test(errosLogados[0] ?? ""), /HTTP 503/.test(errosLogados[0] ?? "")], [1, true, true]);
          conferir("ML etiqueta: outra recusa do ML dá a frase do download e não marca", [r5.ok, r5.erro, (await confEtq(v)).etiquetaImpressaEm], [false, "O Mercado Livre recusou o download (HTTP 503).", null]);
        }
        {
          const v = await vendaEtq();
          const { buscar } = buscarFalso(new TextEncoder().encode("<html>erro</html>"));
          const r = await etiquetaDoMLParaImprimir(v.conferenciaId, { login: "ana", buscar, obterToken });
          conferir("ML etiqueta: resposta que não é PDF não marca", [r.ok, typeof r.erro, (await confEtq(v)).etiquetaImpressaEm], [false, "string", null]);
        }
        {
          const v = await vendaEtq({ nf: null });
          const { buscar, pedidos } = buscarFalso(PDF);
          const r = await etiquetaDoMLParaImprimir(v.conferenciaId, { login: "ana", buscar, obterToken });
          const m = await marcarEtiquetaImpressa(v.conferenciaId, { login: "ana" });
          conferir("ML etiqueta: passo fechado (sem nota) recusa sem chamar o ML", [r.ok, r.erro, m.ok, m.erro, pedidos.length, (await confEtq(v)).etiquetaImpressaEm], [false, "Gere a nota primeiro.", false, "Gere a nota primeiro.", 0, null]);
          const semEnvio = await vendaEtq({ envio: {} });
          conferir("ML etiqueta: sem envio do ML recusa", (await etiquetaDoMLParaImprimir(semEnvio.conferenciaId, { login: "ana", buscar, obterToken })).erro, "Esta venda não tem etiqueta do Mercado Livre.");
          const bling = await vendaBling();
          conferir("ML etiqueta: venda que não é do ML recusa", (await etiquetaDoMLParaImprimir(bling.conferenciaId, { login: "ana", buscar, obterToken })).ok, false);
        }

        // ---- As etiquetas na lista de Vendas e a janela Emitir etiquetas (26/12/2026)
        console.log("\nEtiquetas do ML na lista e na janela Emitir etiquetas");
        {
          const L = await import("../src/lib/conferencia/etiquetaNaLista.js");
          const { etiquetasDoMLParaImprimir, marcarImpressasPelosEnvios } = await import("../src/lib/conferencia/paraImprimir.js");
          const { precisaRelerEtiqueta, relerEtiquetasDoML } = await import("../src/lib/pedidos/leitura.js");
          const passosML = (envio, { nf = NOTA_ML, conferencia = {} } = {}) => passosDaVenda({ conferencia: { embalagemId: "e", ...conferencia }, pedido: { origem: "MERCADO_LIVRE", envio, nf }, envio: null, travas: null });
          const ESPERA = { ...ENVIO_LIBERADO, substatus: "buffered", liberaEtiquetaEm: "2026-12-08T03:00:00.000Z" };
          const naLista = (passos, origem = "MERCADO_LIVRE", embalagem = true) => L.etiquetaNaLista(passos, { origem, embalagem });
          conferir("selo: ML liberada = pronta", naLista(passosML(ENVIO_LIBERADO))?.estado, "PRONTA");
          conferir("selo: ML com a nota e sem liberação = esperando, com a data", naLista(passosML(ESPERA)), { estado: "ESPERANDO", texto: "O Mercado Livre libera em 08/12" });
          conferir("selo: sem nota, sem embalagem, impressa ou envio cancelado = nada", [naLista(passosML(ENVIO_LIBERADO, { nf: null })), naLista(passosML(ENVIO_LIBERADO), "MERCADO_LIVRE", false), naLista(passosML(ENVIO_LIBERADO, { conferencia: { etiquetaImpressaEm: new Date() } })), naLista(passosML({ ...ENVIO_LIBERADO, statusDaOrigem: "cancelled" }))], [null, null, null, null]);
          const passosBling = (envio, comoVai = "TRANSPORTADORA") => passosDaVenda({ conferencia: { embalagemId: "e", comoVai, notaImpressaEm: new Date() }, pedido: { origem: "BLING", nf: { status: "autorizada", numero: "1", serie: "1" } }, envio, travas: null });
          conferir("selo: Bling comprada e não impressa = pronta; sem comprar e motoboy = nada", [naLista(passosBling({ status: "A_POSTAR" }), "BLING")?.estado, naLista(passosBling(null), "BLING"), naLista(passosBling(null, "MOTOBOY"), "BLING")], ["PRONTA", null, null]);
          conferir("número do botão: conta prontas e esperando", L.contarEtiquetas(new Map([["a", { etiqueta: { estado: "PRONTA" } }], ["b", { etiqueta: { estado: "ESPERANDO" } }], ["c", { etiqueta: null }], ["d", { etiqueta: { estado: "PRONTA" } }]])), { prontas: 2, esperando: 1 });

          const vendaDe = (extra = {}) => ({ origem: "MERCADO_LIVRE", status: "EM_SEPARACAO", conferencia: { situacao: "CONCLUIDA", embalagemId: "e" }, ...extra });
          const grupo = (venda, passos, motivo) => L.grupoDaEtiqueta(venda, passos, motivo).grupo;
          conferir("janela: pronta, pendente (liberação e nota) e de fora", [grupo(vendaDe(), passosML(ENVIO_LIBERADO)), grupo(vendaDe(), passosML(ESPERA)), grupo(vendaDe(), passosML(ENVIO_LIBERADO, { nf: null })), grupo(vendaDe({ conferencia: null }), []), grupo(vendaDe({ status: "CANCELADO" }), passosML(ENVIO_LIBERADO))], ["PRONTA", "PENDENTE", "PENDENTE", "FORA", "FORA"]);
          conferir("janela: pendente sem nota diz a nota", L.grupoDaEtiqueta(vendaDe(), passosML(ENVIO_LIBERADO, { nf: null })).texto, "Sem nota fiscal: emita a nota antes");
          conferir("janela: a venda do ML nunca entra na compra", [grupo(vendaDe(), passosML(ESPERA), null) === "COMPRAR", grupo(vendaDe({ origem: "BLING" }), passosBling(null), null), grupo(vendaDe({ origem: "BLING" }), passosBling(null), "Cliente retira")], [false, "COMPRAR", "FORA"]);

          const envioDe = (id) => ({ ...ENVIO_LIBERADO, id });
          const a = await vendaEtq({ envio: envioDe("4401") });
          const b = await vendaEtq({ envio: envioDe("4402") });
          const juntas = (vendas, corpo, opcoes) => {
            const falso = buscarFalso(corpo, opcoes);
            return etiquetasDoMLParaImprimir(vendas.map((v) => v.conferenciaId), { login: "ana", buscar: falso.buscar, obterToken }).then((r) => ({ r, pedidos: falso.pedidos }));
          };
          const recusa = await juntas([a, b], new TextEncoder().encode("x"), { ok: false, status: 400 }).catch((e) => ({ r: { erro: String(e) } }));
          conferir("juntas: recusa do ML não marca nenhuma e manda imprimir uma por vez", [recusa.r.ok, /uma por vez/.test(recusa.r.erro), (await confEtq(a)).etiquetaImpressaEm, (await confEtq(b)).etiquetaImpressaEm], [false, true, null, null]);
          const presa = await vendaEtq({ envio: { ...ESPERA, id: "4403" } });
          const comPresa = await juntas([a, presa], PDF);
          conferir("juntas: uma sem liberação derruba o pedido, sem chamar o ML e sem marcar", [comPresa.r.ok, comPresa.pedidos.length, (await confEtq(a)).etiquetaImpressaEm], [false, 0, null]);
          const boas = await juntas([a, b, a], PDF);
          conferir("juntas: um só pedido ao ML com os dois envios, e as duas ficam impressas", [boas.r.ok, boas.r.quantas, boas.pedidos, (await confEtq(a)).etiquetaImpressaPor, (await confEtq(b)).etiquetaImpressaEm !== null], [true, 2, ["https://api.mercadolibre.com/shipment_labels?shipment_ids=4401,4402&response_type=pdf"], "ana", true]);
          conferir("juntas: lista vazia e acima de 50 recusam", [(await etiquetasDoMLParaImprimir([])).ok, (await etiquetasDoMLParaImprimir(Array.from({ length: 51 }, (_, i) => `x${i}`))).ok], [false, false]);

          const agora = new Date("2026-12-07T12:00:00Z");
          conferir("reler: sem data sempre; com data futura de hora em hora; vencida sempre", [precisaRelerEtiqueta({ lidaEm: agora }, agora), precisaRelerEtiqueta({ liberaEtiquetaEm: "2026-12-08T03:00:00Z", lidaEm: new Date(agora - 5 * 60_000) }, agora), precisaRelerEtiqueta({ liberaEtiquetaEm: "2026-12-08T03:00:00Z", lidaEm: new Date(agora - 61 * 60_000) }, agora), precisaRelerEtiqueta({ liberaEtiquetaEm: "2026-12-07T03:00:00Z", lidaEm: agora }, agora)], [true, false, true, true]);
          const semResposta = { get: async () => { throw new Error("ML fora"); } };
          const logs = console.error; console.error = () => {};
          const lidas = await relerEtiquetasDoML({ ml: semResposta, conferenciaIds: [presa.conferenciaId, a.conferenciaId], agora: new Date("2026-12-09T12:00:00Z") });
          console.error = logs;
          conferir("reler: só a que espera é lida, a falha não derruba e fica anotada a hora", [lidas.conferidos + lidas.falhas, lidas.liberadas, (await confEtq(presa)).notaBuscadaEm !== null, (await confEtq(a)).notaBuscadaEm], [1, 0, true, null]);
          conferir("impressas pelo envio: sem envio do Melhor Envio não marca nada", await marcarImpressasPelosEnvios(["nao-existe"]), 0);
        }

        // ---- Etiqueta do ML impressa direto na impressora do ML, pela fila (15/12/2026, Entrega 1, Task 5)
        console.log("\nEtiqueta do ML direto na impressora");
        {
          const { baixarEtiquetaDoML } = await import("../src/lib/conferencia/paraImprimir.js");
          const direta = await import("../src/lib/conferencia/etiquetaDireta.js");
          const { pdfDeTeste10x15 } = await import("../src/lib/etiquetas/etiqueta10x15.js");
          const { registrarResultado } = await import("../src/lib/etiquetas/fila.js");
          const { retratoDaConferencia } = await import("../src/lib/conferencia/banco.js");
          const { retratoPeloAcesso } = await import("../src/lib/conferencia/regras.js");
          const { default: PDFDocument } = await import("pdfkit");
          const M = direta.MENSAGENS_DA_ETIQUETA_DIRETA;
          const ETIQUETA = new Uint8Array(await pdfDeTeste10x15());
          const A4 = await new Promise((resolve) => {
            const doc = new PDFDocument({ size: "A4" });
            const partes = [];
            doc.on("data", (p) => partes.push(p));
            doc.on("end", () => resolve(new Uint8Array(Buffer.concat(partes))));
            doc.fontSize(40).text("ETIQUETA A4", 100, 100);
            doc.end();
          });
          const agora = new Date();
          const configAntes = await prisma.configDeEtiquetas.findUnique({ where: { id: "etiquetas" }, select: { impressora: true, impressoraML: true, programaSinalEm: true } });
          const configurar = (impressoraML, sinalHaSegundos) =>
            prisma.configDeEtiquetas.update({
              where: { id: "etiquetas" },
              data: { impressoraML, impressora: null, programaSinalEm: sinalHaSegundos === null ? null : new Date(agora.getTime() - sinalHaSegundos * 1000) },
            });
          const trabalhosDa = (v) => prisma.trabalhoDeImpressao.findMany({ where: { conferenciaId: v.conferenciaId } });
          const imprimir = (v, buscar, login = "zz-conf-ana") => direta.imprimirEtiquetaDoMLDireto(v.conferenciaId, { login, buscar, obterToken, agora });
          try {
            await prisma.configDeEtiquetas.upsert({ where: { id: "etiquetas" }, create: { id: "etiquetas" }, update: {} });
            {
              const v = await vendaEtq();
              const { buscar, pedidos } = buscarFalso(ETIQUETA);
              const r = await baixarEtiquetaDoML(v.conferenciaId, { buscar, obterToken });
              conferir("direto: baixar sem marcar", [r.ok, Buffer.from(r.bytes ?? []).subarray(0, 4).toString("latin1"), pedidos.length, (await confEtq(v)).etiquetaImpressaEm], [true, "%PDF", 1, null]);
            }

            await configurar(null, 10);
            conferir("direto: sem impressora do ML abre o PDF", await direta.modoDaEtiquetaDoML(agora), "PDF");
            await configurar("ZZ-CONF ML", 10);
            conferir("direto: impressora e programa no ar", await direta.modoDaEtiquetaDoML(agora), "DIRETO");
            await configurar("ZZ-CONF ML", 40);
            conferir("direto: programa sem sinal há 40 s abre o PDF", await direta.modoDaEtiquetaDoML(agora), "PDF");
            {
              const v = await vendaEtq();
              const { buscar, pedidos } = buscarFalso(ETIQUETA);
              conferir("direto: no modo PDF recusa sem chamar o ML", [await imprimir(v, buscar), pedidos.length], [{ ok: false, erro: M.semPrograma, abrirPdf: true }, 0]);
            }

            await configurar("ZZ-CONF ML", 10);
            {
              const v = await vendaEtq();
              const retratoAntes = await retratoDaConferencia(v.conferenciaId);
              conferir("direto: retrato da venda do ML antes do clique", retratoAntes.etiquetaDoML, { modo: "DIRETO", trabalho: null });
              const { buscar, pedidos } = buscarFalso(ETIQUETA);
              const r = await imprimir(v, buscar);
              const [t] = await trabalhosDa(v);
              conferir(
                "direto: põe a etiqueta na fila",
                [r.ok, r.jaNaFila, r.trabalhoId === t?.id, t?.tipo, t?.impressora, t?.pedidoPor, t?.situacao, pedidos.length],
                [true, false, true, "ETIQUETA_ML", "ZZ-CONF ML", "zz-conf-ana", "PENDENTE", 1],
              );
              conferir("direto: a conferência só é marcada quando a impressora responde", (await confEtq(v)).etiquetaImpressaEm, null);
              const naFila = (await retratoDaConferencia(v.conferenciaId)).etiquetaDoML;
              conferir("direto: retrato com o trabalho na fila", [naFila.modo, naFila.trabalho?.situacao, naFila.trabalho?.erro, naFila.trabalho?.criadoEm instanceof Date], ["DIRETO", "PENDENTE", null, true]);

              const outra = buscarFalso(ETIQUETA);
              const r2 = await imprimir(v, outra.buscar, "zz-conf-bia");
              conferir("direto: segundo clique devolve o mesmo sem baixar de novo", [r2.ok, r2.trabalhoId, r2.jaNaFila, outra.pedidos.length, (await trabalhosDa(v)).length], [true, r.trabalhoId, true, 0, 1]);

              await prisma.trabalhoDeImpressao.update({ where: { id: r.trabalhoId }, data: { situacao: "IMPRIMINDO", pegoEm: agora } });
              await registrarResultado(r.trabalhoId, { ok: true }, { aoImprimir: async () => {} });
              const c = await confEtq(v);
              conferir("direto: impressa marca quem clicou", [c.etiquetaImpressaPor, c.etiquetaImpressaEm instanceof Date], ["zz-conf-ana", true]);
              const impresso = await retratoDaConferencia(v.conferenciaId);
              conferir("direto: retrato depois de impressa", [impresso.etiquetaDoML.trabalho?.situacao, impresso.passos.find((p) => p.id === "imprimirEtiqueta")?.estado], ["IMPRESSO", "feito"]);
              const cortado = retratoPeloAcesso(impresso, () => false);
              conferir("direto: o corte pelo acesso mantém a etiqueta do ML", cortado.etiquetaDoML, impresso.etiquetaDoML);
            }
            {
              const v = await vendaEtq({ nf: null });
              const { buscar, pedidos } = buscarFalso(ETIQUETA);
              conferir("direto: passo fechado dá o motivo, sem PDF e sem trabalho", [await imprimir(v, buscar), pedidos.length, (await trabalhosDa(v)).length], [{ ok: false, erro: "Gere a nota primeiro." }, 0, 0]);
            }
            {
              const v = await vendaEtq();
              const { buscar } = buscarFalso(new TextEncoder().encode('{"error":"not_printable_status"}'), { ok: false, status: 400 });
              conferir("direto: o ML não liberou dá a frase de hoje, sem PDF", await imprimir(v, buscar), { ok: false, erro: "O Mercado Livre não liberou a etiqueta agora. Feche e abra a venda de novo em alguns minutos." });
            }
            {
              const v = await vendaEtq();
              const { buscar } = buscarFalso(A4);
              conferir("direto: etiqueta em A4 recusa com as medidas e oferece o PDF", [await imprimir(v, buscar), (await trabalhosDa(v)).length], [{ ok: false, erro: M.foraDe10x15(210, 297), abrirPdf: true }, 0]);
              conferir("direto: a frase do A4", M.foraDe10x15(210, 297), "A etiqueta do Mercado Livre não veio em 10x15 (veio 210 x 297 mm).");
              conferir("direto: a frase das páginas", M.paginas(5), "A etiqueta do Mercado Livre veio com 5 páginas.");
              conferir("direto: A4 não marca", (await confEtq(v)).etiquetaImpressaEm, null);
            }
            {
              // Revisao final #1: o PDF aberto com a etiqueta ainda na fila sairia em dobro quando o programa voltasse.
              const { marcarEtiquetaImpressa } = await import("../src/lib/conferencia/banco.js");
              await configurar("ZZ-CONF ML", 10);
              const v = await vendaEtq();
              await imprimir(v, buscarFalso(ETIQUETA).buscar);
              const r = await marcarEtiquetaImpressa(v.conferenciaId, { login: "zz-conf-ana" });
              const [t] = await trabalhosDa(v);
              conferir("direto: abrir o PDF cancela a etiqueta que esperava na fila", [r.ok, Boolean(r.url), t.situacao, t.erro], [true, true, "FALHOU", "Cancelado."]);

              const w = await vendaEtq();
              await imprimir(w, buscarFalso(ETIQUETA).buscar);
              const [u] = await trabalhosDa(w);
              await prisma.trabalhoDeImpressao.update({ where: { id: u.id }, data: { situacao: "IMPRIMINDO", pegoEm: new Date() } });
              const s = await marcarEtiquetaImpressa(w.conferenciaId, { login: "zz-conf-ana" });
              conferir(
                "direto: com a etiqueta saindo na impressora o PDF espera",
                [s.ok, s.erro, (await trabalhosDa(w))[0].situacao],
                [false, "A etiqueta está saindo na impressora. Espere ela terminar.", "IMPRIMINDO"],
              );
            }
            {
              const bling = await vendaBling();
              conferir("direto: venda do Bling não tem a etiqueta do ML no retrato", "etiquetaDoML" in (await retratoDaConferencia(bling.conferenciaId)), false);
            }
            {
              // As tres acoes da tela, estatico sobre o fonte: o mesmo acesso do Imprimir etiqueta de hoje e o protegendo.
              const fonte = readFileSync(new URL("../src/app/pedidos/conferencia/acoes.js", import.meta.url), "utf8");
              const corpo = (nome) => {
                const ini = fonte.indexOf(`export async function ${nome}(`);
                const fim = fonte.indexOf("\nexport ", ini + 1);
                return ini < 0 ? "" : fonte.slice(ini, fim > 0 ? fim : undefined);
              };
              const tres = ["imprimirEtiquetaDiretoAcao", "estadoDaEtiquetaAcao", "cancelarEtiquetaAcao"].map(corpo);
              conferir("direto: as três ações existem", tres.map((t) => t.length > 0), [true, true, true]);
              conferir("direto: as três conferem o acesso da etiqueta primeiro", tres.map((t) => /^[^\n]*\n\s*const negado = await negarSemAcessoAEtiqueta\(\);/.test(t)), [true, true, true]);
              conferir("direto: as três passam pelo protegendo", tres.map((t) => /protegendo\(/.test(t)), [true, true, true]);
              conferir(
                "direto: cada uma chama a sua função",
                [/imprimirEtiquetaDoMLDireto\(conferenciaId, \{ login \}\)/.test(tres[0]), /estadoDaEtiquetaDaConferencia\(conferenciaId\)/.test(tres[1]), /cancelarEtiquetaDaConferencia\(conferenciaId\)/.test(tres[2])],
                [true, true, true],
              );
            }
          } finally {
            await prisma.trabalhoDeImpressao.deleteMany({ where: { pedidoPor: { startsWith: "zz-conf" } } });
            if (configAntes) await prisma.configDeEtiquetas.update({ where: { id: "etiquetas" }, data: configAntes });
          }
        }

        const fonteRota = readFileSync(new URL("../src/app/pedidos/conferencia/[id]/etiqueta-ml/route.js", import.meta.url), "utf8");
        conferir("rota etiqueta-ml: pede comprarEtiqueta e manda nosniff", [/acao\.envios\.comprarEtiqueta/.test(fonteRota), /recusarRota\(\)/.test(fonteRota), /X-Content-Type-Options": "nosniff"/.test(fonteRota), /private, no-store/.test(fonteRota), /Etiqueta-ML-/.test(fonteRota), /status: 409/.test(fonteRota), /application\/pdf/.test(fonteRota)], [true, true, true, true, true, true, true]);
        conferir("rota etiqueta-ml: exige também acao.pedidos.conferir", /acao.pedidos.conferir/.test(fonteRota), true);
        const fontePassos = readFileSync(new URL("../src/components/pedidos/PassosDaVenda.jsx", import.meta.url), "utf8");
        conferir("PassosDaVenda: releitura em voo depois do desmonte não chama aoMudar", [/const montado = useRef/.test(fontePassos), /montado.current = false/.test(fontePassos), /montado.current && idAtual.current === daVenda/.test(fontePassos)], [true, true, true]);
      }
    }
  }

  // -------------------------------------------------------------------------
  // Tela dos passos (regras puras do PassosDaVenda e do rodape da venda, entrega 3a, Task 7)
  // -------------------------------------------------------------------------
  console.log("\nTela dos passos");
  {
    const t = await import("../src/lib/conferencia/telaDosPassos.js");
    const { linkDaNotaNoBling } = await import("../src/lib/pedidos/nf.js");
    const { notaParaATela } = await import("../src/lib/conferencia/dosPassos.js");
    const p = (id, estado, extra = {}) => ({ id, rotulo: id, estado, ...extra });
    conferir("destaque: o primeiro aberto", t.passoEmDestaque([p("gerarNF", "feito"), p("imprimirNF", "aberto"), p("gerarEtiqueta", "aberto")]), "imprimirNF");
    conferir("destaque: o Verificar da nota incerta", t.passoEmDestaque([p("gerarNF", "incerta"), p("imprimirNF", "fechado")]), "gerarNF");
    conferir("destaque: esperando não leva botão cheio", t.passoEmDestaque([p("gerarNF", "esperando"), p("imprimirNF", "fechado")]), null);
    conferir("destaque: tudo feito", t.passoEmDestaque([p("gerarNF", "feito")]), null);
    conferir("destaque: sem passos", t.passoEmDestaque(null), null);

    // A etiqueta do ML impressa direto: o que a linha do passo diz enquanto o programa do PC imprime (15/12/2026)
    {
      const d = t.estadoDaImpressaoDireta;
      conferir("direta: espera do programa", t.ESPERA_DO_PROGRAMA_S, 30);
      conferir("direta: sem trabalho", d(null, 0), null);
      conferir("direta: na fila", d({ situacao: "PENDENTE" }, 5), { texto: "Imprimindo…", tom: "neutro", acoes: [] });
      conferir("direta: na fila até 30 s", d({ situacao: "PENDENTE" }, 30), { texto: "Imprimindo…", tom: "neutro", acoes: [] });
      conferir("direta: ninguem pegou", d({ situacao: "PENDENTE" }, 31), { texto: "O programa de impressão do PC não pegou a etiqueta.", tom: "aviso", acoes: ["cancelar", "abrirPdf"] });
      conferir("direta: imprimindo", d({ situacao: "IMPRIMINDO" }, 40), { texto: "Imprimindo…", tom: "neutro", acoes: [] });
      conferir("direta: impresso some", d({ situacao: "IMPRESSO" }, 3), null);
      conferir("direta: falhou", d({ situacao: "FALHOU", erro: "sem papel" }, 3), { texto: "A etiqueta não saiu: sem papel", tom: "erro", acoes: ["imprimirDeNovo", "abrirPdf"] });
      // O erro do PowerShell chega com o envelope da excecao e os acentos quebrados: a tela mostra so a frase de dentro.
      conferir(
        "direta: falhou sem o envelope do PowerShell",
        d({ situacao: "FALHOU", erro: 'Exce��o ao chamar "Enviar" com "2" argumento(s): "Impressora nao encontrada: ZZ Inexistente (erro 1801)"' }, 3).texto,
        "A etiqueta não saiu: Impressora nao encontrada: ZZ Inexistente (erro 1801)",
      );
      conferir("direta: cancelado nao e erro", d({ situacao: "FALHOU", erro: "Cancelado." }, 3), null);
      conferir("direta: sem confirmacao", d({ situacao: "SEM_CONFIRMACAO" }, 130), { texto: "Não sei se a etiqueta saiu. Olhe a impressora.", tom: "aviso", acoes: ["imprimirDeNovo", "abrirPdf"] });
    }

    conferir("e-mail: sem e-mail do cliente", t.avisoDoEmail({ emailResultado: "SEM_EMAIL" }), "Cliente sem e-mail: a nota não foi enviada.");
    conferir("e-mail: trava", t.avisoDoEmail({ emailResultado: "TRAVA" }), "E-mail da nota não enviado (trava EMAIL_ENVIO).");
    conferir("e-mail: falha com o motivo numa linha", t.avisoDoEmail({ emailResultado: "FALHA: SMTP recusou." }), "E-mail da nota não enviado: SMTP recusou.");
    conferir("e-mail: falha sem motivo", t.avisoDoEmail({ emailResultado: "FALHA" }), "E-mail da nota não enviado.");
    conferir("e-mail: enviado, enviando e não tentado não avisam", [t.avisoDoEmail({ emailResultado: "ENVIADO" }), t.avisoDoEmail({ emailResultado: "ENVIANDO" }), t.avisoDoEmail({ emailResultado: null }), t.avisoDoEmail(null)], [null, null, null, null]);

    const autorizada = { status: "autorizada" };
    conferir("reenviar: Bling e LI com nota autorizada", [t.podeReenviarEmail("BLING", autorizada), t.podeReenviarEmail("LOJA_INTEGRADA", { status: "Authorized" })], [true, true]);
    conferir("reenviar: ML nunca, nem sem nota", [t.podeReenviarEmail("MERCADO_LIVRE", autorizada), t.podeReenviarEmail("BLING", { status: "pendente" }), t.podeReenviarEmail("BLING", null)], [false, false, false]);

    conferir("menu da nota: sem nota, Buscar e Informar", t.opcoesDaNota(p("gerarNF", "aberto"), { canal: "BLING" }), ["buscarNota", "informarNota"]);
    conferir("menu da nota: esperando ainda oferece Buscar e Informar", t.opcoesDaNota(p("gerarNF", "esperando"), { canal: "BLING" }), ["buscarNota", "informarNota"]);
    conferir("menu da nota: ML fechado também busca e informa", t.opcoesDaNota(p("gerarNF", "fechado"), { canal: "MERCADO_LIVRE" }), ["buscarNota", "informarNota"]);
    conferir("menu da nota: feita, o Reenviar e-mail", t.opcoesDaNota(p("gerarNF", "feito"), { canal: "BLING", nota: autorizada }), ["reenviarEmail"]);
    {
      // I-2: o Reabrir da janela pergunta com o aviso do servidor, num alertdialog com o foco no Cancelar
      const { readFileSync } = await import("node:fs");
      const janela = readFileSync(new URL("../src/components/pedidos/JanelaConferencia.jsx", import.meta.url), "utf8");
      conferir("I-2: a janela pergunta antes de reabrir (alertdialog, Cancelar com o foco, 2ª chamada confirmada)", [/resposta\?\.confirmar/.test(janela), /ref=\{cancelarReabrirRef\}[^\n]*\n\s*Cancelar/.test(janela), janela.includes("reabrir(true)")], [true, true, true]);
    }
    // I-5: so a incerta sem `notaEm` (o gerar-nfe sem resposta) oferece o "Conferi no painel do Bling: não há nota".
    conferir("I-5: menu da incerta: Buscar, Informar e o Conferi no painel", t.opcoesDaNota(p("gerarNF", "incerta"), { canal: "BLING", nota: { incerta: true, em: null } }), ["buscarNota", "informarNota", "semNotaNoBling"]);
    conferir("I-5: incerta com notaEm (nota perdida) não oferece o Conferi", t.opcoesDaNota(p("gerarNF", "incerta"), { canal: "BLING", nota: { incerta: true, em: new Date() } }), ["buscarNota", "informarNota"]);
    conferir("menu da nota: feita no ML, nada", t.opcoesDaNota(p("gerarNF", "feito"), { canal: "MERCADO_LIVRE", nota: autorizada }), []);

    const g = (estado) => p("gerarEtiqueta", estado);
    conferir("informar etiqueta: Bling por transportadora", t.podeInformarEtiqueta(g("aberto"), { canal: "BLING", comoVai: "TRANSPORTADORA" }), true);
    conferir("informar etiqueta: LI fechada pelo Enviali (R18)", t.podeInformarEtiqueta(g("fechado"), { canal: "LOJA_INTEGRADA", comoVai: "TRANSPORTADORA" }), true);
    conferir("informar etiqueta: nunca no ML, no motoboy ou já feita", [t.podeInformarEtiqueta(g("fechado"), { canal: "MERCADO_LIVRE", comoVai: "TRANSPORTADORA" }), t.podeInformarEtiqueta(g("aberto"), { canal: "BLING", comoVai: "MOTOBOY" }), t.podeInformarEtiqueta(g("feito"), { canal: "BLING", comoVai: "TRANSPORTADORA" }), t.podeInformarEtiqueta(p("imprimirEtiqueta", "aberto"), { canal: "BLING", comoVai: "TRANSPORTADORA" })], [false, false, false, false]);
    conferir("Como vai some no ML", [t.mostraComoVai("MERCADO_LIVRE"), t.mostraComoVai("BLING"), t.mostraComoVai("LOJA_INTEGRADA")], [false, true, true]);
    conferir("Como vai: as três opções da tela", t.COMO_VAI_NA_TELA.map((o) => o.rotulo), ["Transportadora", "Motoboy", "Retirar na loja"]);

    conferir("Abrir no Bling: a nota emitida pelo Bling", linkDaNotaNoBling({ origem: "BLING", idExterno: "23456789", status: "autorizada" }), "https://www.bling.com.br/notas.fiscais.php#edit/23456789");
    conferir("Abrir no Bling: informada à mão, do ML, sem id ou id estranho não têm link", [linkDaNotaNoBling({ origem: "BLING", idExterno: null, manual: true }), linkDaNotaNoBling({ origem: "MERCADO_LIVRE", idExterno: "1" }), linkDaNotaNoBling({ origem: "BLING", idExterno: "1/../x" }), linkDaNotaNoBling(null)], [null, null, null, null]);
    conferir("a nota da tela leva o link do Bling", notaParaATela({}, { nf: { origem: "BLING", idExterno: "77", numero: "4182", serie: "1", status: "autorizada" } }).noBling, "https://www.bling.com.br/notas.fiscais.php#edit/77");

    // R19: o Enter que fecha o bipe do leitor nao emite nota. So vale o Enter deliberado.
    const enter = (abertoHa, teclaHa) => t.enterConfirma({ abertoEm: 10_000 - abertoHa, ultimaTeclaEm: teclaHa == null ? null : 10_000 - teclaHa, agora: 10_000 });
    conferir("Enter: rajada do leitor (tecla 20 ms antes) não confirma", enter(5_000, 20), false);
    conferir("Enter: janela aberta há 200 ms não confirma", enter(200, null), false);
    conferir("Enter: deliberado confirma", [enter(1_000, null), enter(5_000, 400), enter(600, 300)], [true, true, true]);
    conferir("Enter: sem hora de abertura não confirma", t.enterConfirma({ abertoEm: null, ultimaTeclaEm: null, agora: 10_000 }), false);

    // Entrega 3 (ML): a tela do canal. Imprimir NF opcional, Atualizar da etiqueta, textos "Mercado Livre" e a guarda do Enter.
    {
      const { readFileSync: ler } = await import("node:fs");
      const tela = ler(new URL("../src/components/pedidos/PassosDaVenda.jsx", import.meta.url), "utf8");
      const feita = p("gerarNF", "feito");
      conferir("tela ML: Imprimir NF opcional aparece só com nota do ML com PDF", [t.mostraImprimirNotaDoML("MERCADO_LIVRE", feita, { temPdf: true }), t.mostraImprimirNotaDoML("MERCADO_LIVRE", feita, { temPdf: false }), t.mostraImprimirNotaDoML("MERCADO_LIVRE", p("gerarNF", "esperando"), { temPdf: true }), t.mostraImprimirNotaDoML("BLING", feita, { temPdf: true })], [true, false, false, false]);
      conferir("tela ML: o botão abre a rota da nota em aba, sem gravar impressão", [tela.includes("tipo=pdf"), /mostraImprimirNotaDoML\(/.test(tela)], [true, true]);
      const fechada = p("imprimirEtiqueta", "fechado", { motivo: "O Mercado Livre ainda não liberou a etiqueta. Clique em Atualizar." });
      conferir("tela ML: Atualizar no passo da etiqueta fechado pelo envio", [t.podeAtualizarEtiqueta(fechada, { canal: "MERCADO_LIVRE" }), t.podeAtualizarEtiqueta({ ...fechada, deFora: true }, { canal: "MERCADO_LIVRE" }), t.podeAtualizarEtiqueta(p("imprimirEtiqueta", "aberto"), { canal: "MERCADO_LIVRE" }), t.podeAtualizarEtiqueta(fechada, { canal: "BLING" }), t.podeAtualizarEtiqueta({ ...fechada, motivo: "Gere a nota primeiro." }, { canal: "MERCADO_LIVRE" })], [true, false, false, false, false]);
      conferir("tela ML: o Atualizar da etiqueta usa o buscarNotaAcao", /podeAtualizarEtiqueta\(/.test(tela) && /buscarNotaAcao\(id\)/.test(tela), true);
      conferir("tela ML: menu ⋮ diz Mercado Livre na venda do ML", [t.textosDoCanal("MERCADO_LIVRE").semNotaMenu, t.textosDoCanal("BLING").semNotaMenu, t.textosDoCanal("MERCADO_LIVRE").apareceu, t.textosDoCanal("BLING").apareceu], ["Conferi no Mercado Livre: não há nota", "Conferi no Bling: não há nota", "A nota apareceu no Mercado Livre e foi gravada.", "A nota apareceu no Bling e foi gravada."]);
      conferir("tela ML: a janela do 'não há nota' usa o canal", [t.textosDoCanal("MERCADO_LIVRE").semNotaTitulo, t.textosDoCanal("BLING").semNotaTitulo], ["Não há nota desta venda no Mercado Livre?", "Não há nota desta venda no Bling?"]);
      conferir("tela ML: confirmação do Gerar NF com a guarda do Enter", [t.textosDoCanal("MERCADO_LIVRE").confirmarNota, t.textosDoCanal("BLING").confirmarNota, tela.includes('useEnterDeliberado("gerarNF")'), tela.includes("enterDeliberado()"), tela.includes("textosDoCanal(")], ["Emitir a nota no emissor do Mercado Livre (série do ML)?", null, true, true, true]);
      conferir("tela ML: erro da nota leva o link do faturador do ML", [tela.includes("LINK_DO_FATURADOR_ML"), t.mostraLinkDoFaturador("MERCADO_LIVRE", "Nota rejeitada pela Sefaz."), t.mostraLinkDoFaturador("BLING", "Nota rejeitada pela Sefaz."), t.mostraLinkDoFaturador("MERCADO_LIVRE", null)], [true, true, false, false]);
      conferir("tela ML: o Imprimir etiqueta do ML relê o retrato depois de abrir a aba", tela.includes("releituraDaEtiqueta"), true);
    }

    // A releitura da tela (o fechar da compra) e so leitura: nunca o abrirConferencia, que reabre e solta a embalagem.
    {
      const { readFileSync: ler } = await import("node:fs");
      const acoes = ler(new URL("../src/app/pedidos/conferencia/acoes.js", import.meta.url), "utf8");
      const tela = ler(new URL("../src/components/pedidos/PassosDaVenda.jsx", import.meta.url), "utf8");
      const corpo = acoes.slice(acoes.indexOf("export async function lerConferenciaAcao"));
      const fim = corpo.indexOf("\nexport ", 1);
      const lerAcao = fim > 0 ? corpo.slice(0, fim) : corpo;
      conferir("lerConferenciaAcao: existe, confere o acesso e só lê o retrato", [acoes.includes("export async function lerConferenciaAcao"), /negarSemAcesso\(ACESSO, "executar"\)/.test(lerAcao), /retratoDaConferencia\(/.test(lerAcao), /abrirConferencia\(|alinhar|acertar/.test(lerAcao)], [true, true, true, false]);
      conferir("PassosDaVenda relê pelo lerConferenciaAcao, nunca pelo abrirConferenciaAcao", [tela.includes("lerConferenciaAcao"), tela.includes("abrirConferenciaAcao")], [true, false]);
      // Revisao final #2: as acoes do Next andam em fila; com a rede lenta, uma pergunta por segundo sem esperar a anterior
      // empilharia chamadas e o bipe ficaria atras delas. A proxima pergunta so sai depois da resposta.
      const relogio = tela.slice(tela.indexOf("estadoDaEtiquetaAcao(daVenda)") - 400, tela.indexOf("estadoDaEtiquetaAcao(daVenda)") + 900);
      conferir(
        "PassosDaVenda: a pergunta da etiqueta espera a resposta antes da próxima",
        [/setInterval\(/.test(relogio), /setTimeout\(/.test(relogio), /clearTimeout\(/.test(relogio)],
        [false, true, true],
      );
    }
  }

  // -------------------------------------------------------------------------
  // As 5 etapas da janela Conferir vendas (26/12/2026, pura)
  // -------------------------------------------------------------------------
  console.log("\nEtapas da conferência");
  {
    const { etapasDaConferencia, passosDaEtapa } = await import("../src/lib/conferencia/etapas.js");
    const linhas = [{ pedida: 2, servico: false }, { pedida: 4, servico: false }, { pedida: 1, servico: false }, { pedida: 1, servico: true }];
    const passo = (id, estado, extra = {}) => ({ id, estado, ...extra });
    const ml = (nota, etiqueta, extra = {}) => ({ canal: "MERCADO_LIVRE", situacao: "CONCLUIDA", linhas, embalagem: { tipo: "SAQUINHO", numero: 5, pesoKg: 0.18 }, nota: { numero: "1548" }, passos: [passo("gerarNF", nota), passo("imprimirEtiqueta", etiqueta, extra)] });
    const estados = (c, o) => etapasDaConferencia(c, o).etapas.map((e) => e.estado).join(" ");
    const de = (c, id, o) => etapasDaConferencia(c, o).etapas.find((e) => e.id === id);
    conferir("etapas: sem venda, a 1ª é ler a folha", [estados(null), etapasDaConferencia(null).atual, etapasDaConferencia(null).terminou, de(null, "folha").titulo], ["agora pendente pendente pendente pendente", "folha", false, "Ler a folha"]);
    const conferindo = { canal: "BLING", situacao: "ABERTA", linhas, resumo: { completas: 1, total: 4 }, embalagem: null, passos: null };
    conferir("etapas: conferindo as peças", [estados(conferindo), de(conferindo, "pecas").texto], ["feita agora pendente pendente pendente", "1 de 4 itens"]);
    const semEmbalagem = { ...ml("fechado", "fechado"), embalagem: null };
    conferir("etapas: peças prontas abrem a embalagem, com o resumo sem contar o serviço", [estados(semEmbalagem), de(semEmbalagem, "pecas").resumo], ["feita feita agora pendente pendente", "3 itens · 7 peças"]);
    const naNota = ml("aberto", "fechado", { motivo: "Gere a nota primeiro." });
    conferir("etapas: embalagem escolhida abre a nota", [estados(naNota), de(naNota, "embalagem").resumo], ["feita feita feita agora pendente", "Saquinho 5 · 0,180 kg"]);
    conferir("etapas: Deixar para depois = nota adiada, etiqueta pendente e venda terminada", [estados(naNota, { notaAdiada: true }), etapasDaConferencia(naNota, { notaAdiada: true }).terminou, etapasDaConferencia(naNota).terminou], ["feita feita feita adiada pendente", true, false]);
    conferir("etapas: o adiar não vale antes da embalagem nem com a nota pronta", [estados(semEmbalagem, { notaAdiada: true }), estados(ml("feito", "aberto"), { notaAdiada: true })], ["feita feita agora pendente pendente", "feita feita feita feita agora"]);
    const esperando = ml("feito", "fechado", { motivo: "O Mercado Livre ainda não liberou a etiqueta. Clique em Atualizar." });
    conferir("etapas: ML sem liberar = aguardando, e a venda terminou", [estados(esperando), etapasDaConferencia(esperando).terminou, de(esperando, "nota").resumo, de(esperando, "etiqueta").texto], ["feita feita feita feita aguardando", true, "Nota 1548 autorizada", "O Mercado Livre ainda não liberou. Imprima depois, na lista de Vendas."]);
    conferir("etapas: ML com a data da liberação", de(ml("feito", "fechado", { motivo: "O Mercado Livre libera a etiqueta em 08/12." }), "etiqueta").texto, "O Mercado Livre libera em 08/12. Imprima depois, na lista de Vendas.");
    conferir("etapas: envio cancelado no ML não promete etiqueta", [de(ml("feito", "fechado", { motivo: "O envio foi cancelado no Mercado Livre.", deFora: true }), "etiqueta").estado, de(ml("feito", "fechado", { motivo: "O envio foi cancelado no Mercado Livre.", deFora: true }), "etiqueta").texto], ["fora", "O envio foi cancelado no Mercado Livre."]);
    conferir("etapas: tudo feito termina", [estados(ml("feito", "feito")), etapasDaConferencia(ml("feito", "feito")).terminou], ["feita feita feita feita feita", true]);
    const bling = (...e) => ({ ...ml("feito", "feito"), canal: "BLING", passos: ["gerarNF", "imprimirNF", "gerarEtiqueta", "imprimirEtiqueta"].map((id, i) => passo(id, e[i])) });
    conferir("etapas: Bling só fecha a nota depois de imprimir, e a etiqueta idem", [estados(bling("feito", "aberto", "fechado", "fechado")), estados(bling("feito", "feito", "feito", "aberto"))], ["feita feita feita agora pendente", "feita feita feita feita agora"]);
    conferir("etapas: os passos de cada etapa", [passosDaEtapa(bling("feito", "feito", "feito", "feito").passos, "nota").length, passosDaEtapa(bling("feito", "feito", "feito", "feito").passos, "etiqueta").map((p) => p.id)], [2, ["gerarEtiqueta", "imprimirEtiqueta"]]);
    conferir("etapas: Sem NF fecha a etapa da nota", de({ ...ml("feito", "aberto"), passos: [passo("gerarNF", "feito", { detalhe: "Sem NF" }), passo("imprimirEtiqueta", "aberto")] }, "nota").resumo, "Sem NF");
    conferir("etapas: só leitura não tem etapa da vez", etapasDaConferencia({ ...conferindo, somenteLeitura: true }).atual, null);
  }

  // -------------------------------------------------------------------------
  // Acesso (o retrato sem o que quem confere nao pode ver)
  // -------------------------------------------------------------------------
  console.log("\nAcesso");
  {
    const { retratoPeloAcesso } = await import("../src/lib/conferencia/regras.js");
    const retrato = { linhas: [{ codigo: "ZZ", localizacao: "A12" }] };
    conferir("sem ver localização", retratoPeloAcesso(retrato, () => false).linhas[0].localizacao, "");
    conferir("com acesso fica", retratoPeloAcesso(retrato, () => true).linhas[0].localizacao, "A12");
    conferir("não muda o lido", retrato.linhas[0].localizacao, "A12");
    conferir("sem retrato", retratoPeloAcesso(null, () => false), null);
  }
} finally {
  if (!manter) await limpar().catch((erro) => console.error("limpeza:", erro));
  await prisma.$disconnect();
}

console.log(falhas ? `\n${falhas} FALHA(S)` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
