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
  await prisma.pedidoDeVenda.deleteMany({ where: { numero: { startsWith: "ZZ-CONF-" } } });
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
