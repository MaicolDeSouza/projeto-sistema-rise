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
  await prisma.envio.deleteMany({ where: { numero: { in: [99_700_001, 99_700_002] } } });
  await prisma.pedidoDeVenda.deleteMany({ where: { numero: { startsWith: "ZZ-CONF-" } } });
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
    await prisma.envio.deleteMany({ where: { numero: { in: [99_700_001, 99_700_002] } } });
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
    const { passosDaVenda, comoVaiSugerido } = await import("../src/lib/conferencia/passos.js");
    const LIVRES = { nota: { ok: true }, etiqueta: { ok: true } };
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
    conferir("pendente depois da emissão do Rise é esperando", por(passos(conf({ notaEmissaoEm: agora }), pedidoBling({ nf: nota("pendente") })), "gerarNF").estado, "esperando");

    r = passos(conf({ notaErro: "Rejeição 539: duplicidade" }), pedidoBling({ nf: nota("rejeitada") }));
    conferir("erro da nota: aberto com o erro no detalhe", [por(r, "gerarNF").estado, por(r, "gerarNF").detalhe], ["aberto", "Rejeição 539: duplicidade"]);

    r = passos(conf({ notaIncerta: true }), pedidoBling());
    conferir("nota incerta vence o aberto", [por(r, "gerarNF").estado, por(r, "gerarNF").detalhe], ["incerta", "Não sei se o Bling criou a nota."]);
    conferir("nota incerta não vence a nota feita", por(passos(conf({ notaIncerta: true }), pedidoBling({ nf: nota() })), "gerarNF").estado, "feito");

    r = passos(conf({ notaImpressaEm: agora, etiquetaManual: { codigo: "AB123" } }), pedidoBling({ nf: nota() }));
    conferir("etiqueta informada à mão: gerarEtiqueta feito", [por(r, "gerarEtiqueta").estado, por(r, "gerarEtiqueta").detalhe, por(r, "imprimirEtiqueta").estado], ["feito", "Etiqueta informada à mão", "aberto"]);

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
    r = passos(conf(), pedidoML());
    conferir("ML sem nota: gerarNF fechado", [por(r, "gerarNF").estado, por(r, "gerarNF").motivo], ["fechado", "Nota do Mercado Livre: próxima entrega."]);
    conferir("ML: sem o passo imprimirNF", r.map((x) => x.id), ["gerarNF", "gerarEtiqueta", "imprimirEtiqueta"]);
    conferir("ML: etiquetas fechadas com o motivo do ML", r.slice(1).map((x) => [x.estado, x.motivo]), Array(2).fill(["fechado", "Etiqueta do Mercado Livre: próxima entrega."]));
    r = passos(conf(), pedidoML({ nf: nota() }));
    conferir("ML com nota autorizada: gerarNF feito", [por(r, "gerarNF").estado, por(r, "gerarNF").detalhe], ["feito", "Nota 4182, série 1"]);
    r = passos(conf({ notaImpressaEm: agora }), pedidoML({ nf: nota() }));
    conferir("ML: etiquetas seguem fechadas mesmo com a nota", r.slice(1).map((x) => x.estado), ["fechado", "fechado"]);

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
