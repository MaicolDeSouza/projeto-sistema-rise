import "dotenv/config";

/**
 * Testes do rascunho de venda (spec 2026-12-23-venda-editavel-design.md): regras puras, banco e o Confirmar venda contra o
 * Bling falso. Postgres local, SEM rede.
 *
 *   npm run teste:rascunhos
 *   npm run teste:rascunhos -- --manter (deixa um rascunho e uma venda ZZ-RV-* para conferir a tela)
 *
 * So escreve produtos ZZ-RV-*, o cliente "ZZ RV Cliente", vendas ZZ-RV-* e rascunhos criados por "zz-rv", apagados no
 * comeco e no fim.
 */

const { register } = await import("node:module");
const { pathToFileURL } = await import("node:url");
register(new URL("./resolver-alias.js", import.meta.url), pathToFileURL("./"));

const manter = process.argv.includes("--manter");

const { prisma } = await import("../src/lib/db.js");
const { Prisma } = await import("../src/generated/prisma/client.ts");
const { criarBlingFalso } = await import("./lib/blingFalso.js");
const { RECURSOS } = await import("../src/lib/acessos/recursos.js");

let falhas = 0;
function conferir(nome, obtido, esperado) {
  const ok = JSON.stringify(obtido) === JSON.stringify(esperado);
  if (!ok) falhas++;
  console.log(`${ok ? "ok   " : "FALHA"} ${nome}${ok ? "" : ` -> obtido ${JSON.stringify(obtido)}, esperado ${JSON.stringify(esperado)}`}`);
}

async function limpar() {
  // A venda que o Confirmar criou nao tem marca ZZ: sai pelo id guardado no rascunho, ANTES de o rascunho sair.
  const criadas = (await prisma.rascunhoDeVenda.findMany({ where: { criadoPor: "zz-rv", pedidoId: { not: null } }, select: { pedidoId: true } })).map((r) => r.pedidoId);
  // As contas a receber das vendas do teste: a venda some e a conta ficaria (SetNull). Saem antes, com os recebimentos.
  const doTeste = await prisma.pedidoDeVenda.findMany({ where: { OR: [{ origem: "BLING", idExterno: "20000007001" }, { numero: { startsWith: "ZZ-RV-" } }, { id: { in: criadas } }] }, select: { id: true } });
  await prisma.contaFinanceira.deleteMany({ where: { OR: [{ pedidoId: { in: doTeste.map((p) => p.id) } }, { descricao: { startsWith: "ZZ RV" } }] } });
  await prisma.rascunhoDeVenda.deleteMany({ where: { criadoPor: "zz-rv" } });
  await prisma.propostaParaCliente.deleteMany({ where: { criadoPor: "zz-rv" } });
  await prisma.pedidoDeVenda.deleteMany({ where: { origem: "BLING", idExterno: "20000007001" } });
  await prisma.pedidoDeVenda.deleteMany({ where: { OR: [{ numero: { startsWith: "ZZ-RV-" } }, { id: { in: criadas } }] } });
  await prisma.produto.deleteMany({ where: { sku: { startsWith: "ZZ-RV-" } } });
  await prisma.cliente.deleteMany({ where: { nome: "ZZ RV Cliente" } });
}

try {
  await limpar();
  const regras = await import("../src/lib/pedidos/rascunho/regras.js");
  const { montarCorpoDoPedido } = await import("../src/lib/propostas/pedidoDeVenda.js");

  // -------------------------------------------------------------------------
  console.log("Regras puras");
  {
    const itens = [
      { produtoId: "a", sku: "A", titulo: "Peça A", quantidade: 3, precoUnitario: 10, descontoPercentual: 10 },
      { produtoId: "b", sku: "B", titulo: "Peça B", quantidade: 1, precoUnitario: 19.9, descontoPercentual: 0 },
    ];
    conferir("total da linha com desconto", regras.totalDoItem(itens[0]), 27);
    conferir("totais com frete CIF", regras.totaisDoRascunho({ itens, descontoGeral: 5, frete: 12.5, fretePorConta: "CIF" }), { produtos: 46.9, desconto: 5, bruto: 49.9, descontoDosItens: 3, descontoTotal: 8, descontoEmReaisDosItens: 0, frete: 12.5, total: 54.4 });
    // Pedidos do dono em 24/12/2026: desconto do item em R$, desconto geral em % (depois dos itens) e Frete gratis.
    const emReais = [{ produtoId: "a", sku: "A", titulo: "Peça A", quantidade: 1, precoUnitario: 38.9, descontoTipo: "VALOR", descontoValor: 3.89 }];
    conferir("desconto do item em R$ sai da linha inteira", regras.totalDoItem({ quantidade: 3, precoUnitario: 10, descontoTipo: "VALOR", descontoValor: 4.5 }), 25.5);
    conferir("esboço do dono: 5% geral depois do item, frete fora do desconto", regras.totaisDoRascunho({ itens: emReais, descontoGeralTipo: "PERCENTUAL", descontoGeralPercentual: 5, frete: 15, fretePorConta: "CIF" }), { produtos: 35.01, desconto: 1.75, bruto: 38.9, descontoDosItens: 3.89, descontoTotal: 5.64, descontoEmReaisDosItens: 3.89, frete: 15, total: 48.26 });
    conferir("Frete grátis: o valor fica guardado e não entra no total", [regras.totaisDoRascunho({ itens: emReais, frete: 15, fretePorConta: "GRATIS" }).total, (({ frete, fretePorConta, transportadoraNome }) => [frete, fretePorConta, transportadoraNome])(regras.validarRascunho({ itens: emReais, parcelas: 1, frete: 15, fretePorConta: "GRATIS", transportadoraNome: "Correios" }).dados)], [35.01, [15, "GRATIS", "Correios"]]);
    conferir("validação: o item em R$ guarda o % equivalente; em % o valor zera", regras.validarRascunho({ itens: [...emReais, { ...itens[0], descontoValor: 9 }], parcelas: 1 }).dados.itens.map((i) => [i.descontoTipo, i.descontoValor, i.descontoPercentual]), [["VALOR", 3.89, 10], ["PERCENTUAL", 0, 10]]);
    conferir("validação: desconto geral em % vira reais", (({ descontoGeral, descontoGeralTipo, descontoGeralPercentual }) => [descontoGeral, descontoGeralTipo, descontoGeralPercentual])(regras.validarRascunho({ itens: emReais, parcelas: 1, descontoGeralTipo: "PERCENTUAL", descontoGeralPercentual: 5 }).dados), [1.75, "PERCENTUAL", 5]);
    conferir("desconto em R$ maior que a linha recusado", regras.validarRascunho({ itens: [{ ...emReais[0], descontoValor: 40 }], parcelas: 1 }).erros?.map((e) => e.texto), ["O desconto é maior que o total do item."]);
    {
      const corpo = montarCorpoDoPedido(regras.comoPropostaParaOBling({ numero: 9, itens: emReais, descontoGeralTipo: "PERCENTUAL", descontoGeralPercentual: 5, descontoGeral: 1.75, frete: 15, fretePorConta: "GRATIS", parcelas: 1 }), { blingContatoId: 1, produtosNoBling: new Map([["a", "77"]]), hoje: "2026-12-24" });
      conferir("no Bling: item em R$ vai cheio, os reais entram no desconto geral, frete grátis por conta do remetente sem valor", [corpo.itens.map((i) => [i.valor, i.desconto]), corpo.desconto?.valor, corpo.transporte?.fretePorConta, corpo.transporte?.frete ?? 0], [[[38.9, 0]], 5.64, 0, 0]);
    }
    conferir("frete FOB não entra no total", regras.totaisDoRascunho({ itens, descontoGeral: 0, frete: 12.5, fretePorConta: "FOB" }).total, 46.9);
    conferir("desconto geral nunca passa dos produtos", regras.totaisDoRascunho({ itens, descontoGeral: 999 }).total, 0);

    const base = { itens, parcelas: 1 };
    const erroDe = (entrada) => regras.validarRascunho(entrada).erros?.map((e) => [e.linha, e.texto]) ?? null;
    conferir("entrada boa passa", regras.validarRascunho(base).ok, true);
    conferir("quantidade 0 recusada na linha", erroDe({ ...base, itens: [{ ...itens[0], quantidade: 0 }] }), [[0, "A quantidade precisa ser um número inteiro a partir de 1."]]);
    conferir("quantidade quebrada recusada", erroDe({ ...base, itens: [itens[0], { ...itens[1], quantidade: 1.5 }] })?.[0]?.[0], 1);
    conferir("preço negativo recusado", erroDe({ ...base, itens: [{ ...itens[0], precoUnitario: -1 }] }), [[0, "O valor unitário não pode ser negativo."]]);
    conferir("desconto acima de 100% recusado", erroDe({ ...base, itens: [{ ...itens[0], descontoPercentual: 101 }] }), [[0, "O desconto vai de 0 a 100%."]]);
    conferir("texto no lugar de número recusado", regras.validarRascunho({ ...base, itens: [{ ...itens[0], precoUnitario: "abc" }] }).ok, false);
    conferir("desconto geral maior que os produtos", erroDe({ ...base, descontoGeral: 100 }), [[null, "O desconto geral é maior que o total dos produtos."]]);
    conferir("parcelas fora da faixa", erroDe({ ...base, parcelas: 13 }), [[null, "As parcelas vão de 1 a 12."]]);
    conferir("textos aparados e frete desconhecido vira A combinar", (({ ocCliente, fretePorConta, observacoesNf }) => [ocCliente, fretePorConta, observacoesNf])(regras.validarRascunho({ ...base, ocCliente: "  OC-1 ", fretePorConta: "XYZ", observacoesNf: "   " }).dados), ["OC-1", "A_COMBINAR", null]);

    const venda = {
      itens: [
        { produtoId: "a", produto: { sku: "A", tituloBase: "PEÇA A" }, titulo: "Kit 5x Peça A", quantidade: 10, quantidadeDoKit: 5, precoUnitario: 50, desconto: 10 },
        { produtoId: null, produto: null, codigoNaOrigem: "FORA", titulo: "Item fora", quantidade: 1, quantidadeDoKit: 1, precoUnitario: 7.5, desconto: 0 },
      ],
    };
    conferir("clone: kit vira peças do produto, com o preço por peça e o desconto em %", regras.itensDoClone(venda)[0], { produtoId: "a", sku: "A", titulo: "PEÇA A", quantidade: 10, precoUnitario: 10, descontoPercentual: 10, precoDeOrigem: 10 });
    conferir("clone: item sem produto do Rise vem marcado", (({ produtoId, sku, titulo }) => [produtoId, sku, titulo])(regras.itensDoClone(venda)[1]), [null, "FORA", "Item fora"]);
    conferir("clone mantém o total da venda", regras.totaisDoRascunho({ itens: regras.itensDoClone(venda) }).produtos, 97.5);

    const noBling = new Map([["a", "1"], ["b", null]]);
    conferir("impedimentos: tudo", regras.impedimentosDeConfirmar({ clienteId: null, itens: [] }), ["Escolha o cliente.", "O rascunho não tem itens."]);
    conferir("impedimentos: fora do Bling impede, item sem cadastro no Rise não", regras.impedimentosDeConfirmar({ clienteId: "c", condicaoNome: "À vista", itens: [...itens, { produtoId: null, titulo: "X" }] }, noBling), ["Sem cadastro no Bling: B."]);
    conferir("sem condição de pagamento não confirma; com total zero, confirma", [regras.impedimentosDeConfirmar({ clienteId: "c", itens: [itens[0]] }, noBling).length, regras.impedimentosDeConfirmar({ clienteId: "c", itens: [{ ...itens[0], precoUnitario: 0 }] }, noBling)], [1, []]);
    conferir("sem impedimento", regras.impedimentosDeConfirmar({ clienteId: "c", condicaoNome: "À vista", itens: [itens[0]] }, noBling), []);
    // Frete no molde da proposta (23/12/2026): transportadora e simulacao guardada.
    const simulada = { cotadoEm: "2026-12-23T12:00:00.000Z", provedor: "MELHOR_ENVIO", servicoNome: "SEDEX", transportadora: "Correios", prazoDias: 2, preco: 20, valorCobrado: 28.4, cepDestino: "95020-000", caixaNome: "CX 16x11x13", pesoKg: 0.35 };
    const itemDoFrete = { produtoId: "p", titulo: "Item", quantidade: 1, precoUnitario: 100 };
    const comFrete = regras.validarRascunho({ itens: [itemDoFrete], fretePorConta: "CIF", frete: 30, transportadoraNome: " Correios SEDEX ", cotacaoDoFrete: simulada });
    conferir("frete: transportadora e simulação gravadas, mesmo com o valor trocado à mão", [comFrete.ok, comFrete.dados?.transportadoraNome, comFrete.dados?.cotacaoDoFrete?.valorCobrado, comFrete.dados?.frete], [true, "Correios SEDEX", 28.4, 30]);
    conferir("frete: no FOB a simulação também fica", regras.validarRascunho({ itens: [itemDoFrete], fretePorConta: "FOB", cotacaoDoFrete: simulada }).dados?.cotacaoDoFrete?.servicoNome, "SEDEX");
    const semTransporte = regras.validarRascunho({ itens: [itemDoFrete], fretePorConta: "RETIRA", transportadoraNome: "Correios", cotacaoDoFrete: simulada });
    conferir("frete: sem transporte, transportadora e simulação saem", [semTransporte.dados?.transportadoraNome, semTransporte.dados?.cotacaoDoFrete], [null, null]);
    conferir("frete: simulação com campo estranho recusa", regras.validarRascunho({ itens: [itemDoFrete], fretePorConta: "CIF", cotacaoDoFrete: { ...simulada, outro: "x" } }).ok, false);
    conferir("frete: a transportadora vai ao pedido do Bling", montarCorpoDoPedido(regras.comoPropostaParaOBling({ numero: 1, itens: comFrete.dados.itens, ...comFrete.dados }), { blingContatoId: "55", produtosNoBling: new Map([["p", "1"]]), hoje: "2026-12-23" }).transporte, { fretePorConta: 0, frete: 30, contato: { nome: "Correios SEDEX" } });
    // Foto do item sem cadastro (23/12/2026): so o nome gerado, e so sem produto.
    const nomeDaFoto = `${"ab".repeat(16)}.jpg`;
    const comFoto = regras.validarRascunho({ itens: [{ produtoId: null, titulo: "Solto", quantidade: 1, precoUnitario: 1, fotoDoItem: nomeDaFoto }, { produtoId: "p", titulo: "Com produto", quantidade: 1, precoUnitario: 1, fotoDoItem: nomeDaFoto }, { produtoId: null, titulo: "Nome ruim", quantidade: 1, precoUnitario: 1, fotoDoItem: "../x.jpg" }] });
    conferir("foto do item: fica só no item sem cadastro e com nome gerado", comFoto.dados?.itens.map((x) => x.fotoDoItem ?? null), [nomeDaFoto, null, null]);
    conferir("foto do item não vai ao Bling", JSON.stringify(montarCorpoDoPedido(regras.comoPropostaParaOBling({ numero: 1, itens: comFoto.dados.itens.slice(0, 1) }), { contatoId: 1, hoje: "2026-12-23" }) ?? {}).includes(nomeDaFoto), false);
    // Pagamento no molde da proposta (23/12/2026): entrada e Personalizado.
    const item1 = { produtoId: "p", sku: "S", titulo: "Item", quantidade: 1, precoUnitario: 100, descontoPercentual: 0 };
    const pago = regras.validarRascunho({ itens: [item1], condicaoNome: "28 dias", parcelas: 3, entradaTipo: "VALOR", entradaValor: 30, parcelasManuais: [{ vencimento: "2027-01-10", valor: "60,00" }, { entrada: true, vencimento: "2026-12-23", valor: "40,00" }] });
    conferir("personalizado: grava as parcelas, zera condição e entrada", [pago.ok, pago.dados?.condicaoNome, pago.dados?.parcelas, pago.dados?.entradaValor, pago.dados?.parcelasManuais?.map((x) => [x.entrada, x.valor])], [true, null, 1, 0, [[true, 40], [false, 60]]]);
    conferir("entrada em R$ gravada", regras.validarRascunho({ itens: [item1], parcelas: 2, entradaTipo: "VALOR", entradaValor: 30 }).dados?.entradaValor, 30);
    conferir("entrada acima de 100% recusa", regras.validarRascunho({ itens: [item1], entradaTipo: "PERCENTUAL", entradaPercentual: 120 }).ok, false);
    conferir("personalizado que não fecha impede o Confirmar", regras.impedimentosDeConfirmar({ clienteId: "c", itens: [item1], parcelasManuais: [{ vencimento: "2027-01-10", valor: 60 }] }, new Map([["p", true]])), ["As parcelas do pagamento personalizado não fecham com o total."]);
    conferir("personalizado que fecha não impede", regras.impedimentosDeConfirmar({ clienteId: "c", itens: [item1], parcelasManuais: pago.dados.parcelasManuais }, new Map([["p", true]])), []);
    conferir("personalizado vai ao corpo do Bling", regras.comoPropostaParaOBling({ numero: 1, itens: [item1], parcelasManuais: pago.dados.parcelasManuais }).parcelasManuais?.length, 2);

    const rascunho = { numero: 7, itens, descontoGeral: 5, frete: 12.5, fretePorConta: "CIF", formaPagamento: "Boleto", condicaoNome: "30/60 dias", parcelas: 2, ocCliente: "OC-9", observacoesNf: "Nota", observacoesInternas: "Interna" };
    const corpo = montarCorpoDoPedido(regras.comoPropostaParaOBling(rascunho), { blingContatoId: "55", produtosNoBling: new Map([["a", "1"], ["b", "2"]]), hoje: "2026-12-23", formaId: 9 });
    conferir("corpo do Bling: itens, desconto, frete e OC", [corpo.itens.map((i) => [i.codigo, i.quantidade, i.valor, i.desconto]), corpo.desconto, corpo.transporte, corpo.numeroPedidoCompra], [[["A", 3, 10, 10], ["B", 1, 19.9, 0]], { valor: 5, unidade: "REAL" }, { fretePorConta: 0, frete: 12.5 }, "OC-9"]);
    conferir("corpo do Bling: parcelas somam o total e vencem em 30 e 60 dias", [Math.round(corpo.parcelas.reduce((s, p) => s + p.valor * 100, 0)), corpo.parcelas.map((p) => p.dataVencimento)], [5440, ["2027-01-22", "2027-02-21"]]);
    conferir("corpo do Bling: internas dizem que veio do rascunho", corpo.observacoesInternas.split("\n")[0], "Venda criada pelo Rise.");
    conferir("acesso novo existe", RECURSOS.some((r) => r.id === "acao.pedidos.editar"), true);
  }

  // -------------------------------------------------------------------------
  console.log("\nBanco");
  const banco = await import("../src/lib/pedidos/rascunho/banco.js");
  const produto = (sku, dados = {}) => prisma.produto.create({ data: { sku, tituloBase: `PRODUTO ${sku}`, conferido: true, ativo: true, estoque: 7, precoVenda: 12, localizacao: "Z9", ...dados } });
  const A = await produto("ZZ-RV-A", { blingId: "15000009101" });
  const B = await produto("ZZ-RV-B", { blingId: "15000009102", precoVenda: 30 });
  await produto("ZZ-RV-SB");
  const cliente = await prisma.cliente.create({ data: { nome: "ZZ RV Cliente", tipoPessoa: "FISICA", telefone: "54988990008", blingContatoId: "17000000901" } });
  const venda = await prisma.pedidoDeVenda.create({
    data: {
      canal: "MERCADO_LIVRE", origem: "MERCADO_LIVRE", idExterno: "ZZ-RV-1", numero: "ZZ-RV-1", dataDaVenda: new Date(), atualizadoNaOrigemEm: new Date(), enderecoDeEntrega: {}, status: "ENTREGUE",
      statusDaOrigem: "zz", pagamento: [{ forma: "Pix", valor: 100 }], envio: {}, totalProdutos: 107.5, desconto: 0, freteCobrado: 18, total: 125.5, historico: [], nomeDoComprador: "ZZ RV Cliente", clienteId: cliente.id, observacoes: "Cuidado com a caixa",
      itens: { create: [
        { ordem: 0, produtoId: A.id, titulo: "Kit 5x A", quantidade: 10, quantidadeDoKit: 5, precoUnitario: 50, desconto: 0, total: 100 },
        { ordem: 1, produtoId: null, codigoNaOrigem: "FORA", titulo: "Item fora do Rise", quantidade: 1, precoUnitario: 7.5, desconto: 0, total: 7.5 },
      ] },
    },
  });
  const vendasAntes = await prisma.pedidoDeVenda.count();

  const [n1, n2] = await Promise.all([banco.criarRascunho({ quem: "zz-rv" }), banco.criarRascunho({ quem: "zz-rv" })]);
  conferir("dois rascunhos ao mesmo tempo: números seguidos", [n1.ok, n2.ok, Math.abs(n1.numero - n2.numero)], [true, true, 1]);
  const vazio = await banco.lerRascunho(n1.numero);
  conferir("rascunho em branco", [vazio.itens, vazio.clienteId, vazio.totais.total, vazio.aberto], [[], null, 0, true]);

  const clone = await banco.clonarVenda(venda.id, { quem: "zz-rv" });
  const lido = await banco.lerRascunho(clone.numero);
  conferir("clone: cliente, origem, frete e observação", [lido.cliente?.nome, lido.clonadoDoPedidoId, lido.clonadoDaVenda, lido.frete, lido.fretePorConta, lido.observacoesInternas, lido.formaPagamento], ["ZZ RV Cliente", venda.id, venda.numeroDaVenda, 18, "CIF", "Cuidado com a caixa", null]);
  conferir("clone: item do produto com local, estoque e preço de hoje", (({ sku, quantidade, precoUnitario, localizacao, estoque, precoDeHoje, existe, noBling }) => [sku, quantidade, precoUnitario, localizacao, estoque, precoDeHoje, existe, noBling])(lido.itens[0]), ["ZZ-RV-A", 10, 10, "Z9", 7, 12, true, true]);
  conferir("clone: item sem produto abre marcado", [lido.itens[1].produtoId, lido.itens[1].existe, lido.itens[1].titulo], [null, false, "Item fora do Rise"]);
  conferir("clone: total igual ao da venda", lido.totais, { produtos: 107.5, desconto: 0, bruto: 107.5, descontoDosItens: 0, descontoTotal: 0, descontoEmReaisDosItens: 0, frete: 18, total: 125.5 });
  conferir("clonar venda que não existe", (await banco.clonarVenda("nao-existe", { quem: "zz-rv" })).erro, "Venda não encontrada.");

  const entrada = {
    clienteId: cliente.id,
    itens: [
      { produtoId: A.id, sku: "ZZ-RV-A", titulo: "PRODUTO ZZ-RV-A", quantidade: 4, precoUnitario: 12, descontoPercentual: 0, precoDeOrigem: 10 },
      { produtoId: B.id, sku: "ZZ-RV-B", titulo: "PRODUTO ZZ-RV-B", quantidade: 1, precoUnitario: 30, descontoPercentual: 10, precoDeOrigem: null },
    ],
    descontoGeral: 3, frete: 20, fretePorConta: "CIF", formaPagamento: "Boleto", condicaoNome: "30/60 dias", parcelas: 2, ocCliente: "OC-77", observacoesNf: "Pedido OC-77", observacoesInternas: "Separar hoje",
  };
  conferir("salvar", await banco.salvarRascunho(clone.numero, entrada), { ok: true });
  const salvo = await banco.lerRascunho(clone.numero);
  conferir("reler igual ao salvo", [salvo.itens.map((i) => [i.sku, i.quantidade, i.precoUnitario, i.descontoPercentual, i.total]), salvo.totais, salvo.formaPagamento, salvo.condicaoNome, salvo.parcelas, salvo.ocCliente], [[["ZZ-RV-A", 4, 12, 0, 48], ["ZZ-RV-B", 1, 30, 10, 27]], { produtos: 75, desconto: 3, bruto: 78, descontoDosItens: 3, descontoTotal: 6, descontoEmReaisDosItens: 0, frete: 20, total: 92 }, "Boleto", "30/60 dias", 2, "OC-77"]);
  conferir("salvar com erro aponta a linha e não grava", [(await banco.salvarRascunho(clone.numero, { ...entrada, itens: [entrada.itens[0], { ...entrada.itens[1], quantidade: 0 }] })).erros?.[0]?.linha, (await banco.lerRascunho(clone.numero)).itens[1].quantidade], [1, 1]);
  conferir("salvar com cliente que não existe", (await banco.salvarRascunho(clone.numero, { ...entrada, clienteId: "nao-existe" })).erro, "Cliente não encontrado.");

  const apagavel = await produto("ZZ-RV-X");
  await banco.salvarRascunho(n2.numero, { itens: [{ produtoId: apagavel.id, sku: "ZZ-RV-X", titulo: "PRODUTO ZZ-RV-X", quantidade: 1, precoUnitario: 5 }], parcelas: 1 });
  await prisma.produto.delete({ where: { id: apagavel.id } });
  const comApagado = await banco.lerRascunho(n2.numero);
  conferir("produto apagado depois: abre sem erro, marcado", [comApagado.itens[0].existe, comApagado.itens[0].titulo, comApagado.totais.total], [false, "PRODUTO ZZ-RV-X", 5]);

  const busca = await banco.buscarProdutosParaORascunho("ZZ-RV-");
  conferir("busca de produto pelo código", busca.map((p) => [p.sku, p.preco, p.estoque, p.localizacao, p.noBling]), [["ZZ-RV-A", 12, 7, "Z9", true], ["ZZ-RV-B", 30, 7, "Z9", true], ["ZZ-RV-SB", 12, 7, "Z9", false]]);
  conferir("busca curta demais não lista", await banco.buscarProdutosParaORascunho("z"), []);

  const meus = (lista) => lista.filter((r) => r.criadoPor === "zz-rv");
  conferir("lista: os três abertos, do mais novo", meus(await banco.listarRascunhos()).map((r) => r.numero), [clone.numero, n2.numero, n1.numero].sort((a, b) => b - a));
  conferir("lista: itens no formato do Diversos e o total", (({ itens, total, cliente: c, clonadoDaVenda }) => [itens.map((i) => [i.sku, i.quantidade, i.localizacao]), total, c?.nome, clonadoDaVenda])(meus(await banco.listarRascunhos()).find((r) => r.numero === clone.numero)), [[["ZZ-RV-A", 4, "Z9"], ["ZZ-RV-B", 1, "Z9"]], 92, "ZZ RV Cliente", venda.numeroDaVenda]);
  const contagemAntes = await banco.contarRascunhos();
  conferir("excluir", await banco.excluirRascunho(n1.numero), { ok: true });
  conferir("excluído sai da contagem e não abre", [await banco.contarRascunhos(), await banco.lerRascunho(n1.numero)], [contagemAntes - 1, null]);
  conferir("excluir o que não existe", (await banco.excluirRascunho(n1.numero)).erro, "Rascunho não encontrado.");
  conferir("rascunho nenhum vira linha de Vendas", await prisma.pedidoDeVenda.count(), vendasAntes);

  // -------------------------------------------------------------------------
  console.log("\nConfirmar venda");
  const { confirmarVenda, conferirConfirmacao } = await import("../src/lib/pedidos/rascunho/confirmar.js");
  const novoFalso = (opcoes = {}) => {
    // As situacoes de Vendas com os ids da conta de verdade (lidos em 24/12/2026): o status do Rise sai do nome delas.
    const situacoesDeVenda = { modulos: [{ id: 1, nome: "Vendas" }], situacoes: { 1: [{ id: 6, nome: "Em aberto" }, { id: 9, nome: "Atendido" }, { id: 12, nome: "Cancelado" }, { id: 15, nome: "Em andamento" }, { id: 24, nome: "Verificado" }] } };
    const falso = criarBlingFalso({ contatos: [{ id: 17000000901, nome: "ZZ RV Cliente", numeroDocumento: "", tipo: "F", tiposContato: [{ descricao: "Cliente" }] }], situacoesDeVenda, ...opcoes });
    falso.estado.produtos.set(15000009101, { id: 15000009101, codigo: "ZZ-RV-A", nome: "A", preco: 12, situacao: "A", formato: "S", tipo: "P" });
    falso.estado.produtos.set(15000009102, { id: 15000009102, codigo: "ZZ-RV-B", nome: "B", preco: 30, situacao: "A", formato: "S", tipo: "P" });
    return falso;
  };
  const posts = (falso) => falso.chamadas.filter((c) => c.metodo === "POST" && c.caminho === "/pedidos/vendas").length;

  const conferencia = await conferirConfirmacao(n2.numero);
  conferir("janela: impedimentos do rascunho sem cliente e com produto apagado", conferencia.impedimentos, ["Escolha o cliente.", "Escolha a condição de pagamento: é ela que define as contas a receber da venda.", "Sem cadastro no Bling: ZZ-RV-X."]);
  const falsoImpedido = novoFalso();
  conferir("impedido não chama o Bling", [(await confirmarVenda(n2.numero, { bling: falsoImpedido })).ok, posts(falsoImpedido)], [false, 0]);

  const falsoTravado = novoFalso({ codigosLiberados: ["OUTRO"] });
  const travado = await confirmarVenda(clone.numero, { bling: falsoTravado });
  conferir("trava do Bling fechada: recusa sem POST e solta a marca", [travado.ok, posts(falsoTravado), (await banco.lerRascunho(clone.numero)).aberto], [false, 0, true]);

  const falso400 = novoFalso({ falhas: [{ metodo: "POST", caminho: "/pedidos/vendas", status: 400, mensagem: "Dados inválidos" }] });
  const recusado = await confirmarVenda(clone.numero, { bling: falso400 });
  conferir("Bling recusa (400): erro com o detalhe e a marca solta", [recusado.ok, /HTTP 400: Dados inválidos/.test(recusado.erro ?? ""), (await banco.lerRascunho(clone.numero)).aberto], [false, true, true]);

  const outro = await banco.clonarVenda(venda.id, { quem: "zz-rv" });
  await banco.salvarRascunho(outro.numero, entrada);
  const falso500 = novoFalso({ falhas: [{ metodo: "POST", caminho: "/pedidos/vendas", status: 500, mensagem: "Erro interno" }] });
  const semResposta = await confirmarVenda(outro.numero, { bling: falso500 });
  const preso = await banco.lerRascunho(outro.numero);
  conferir("Bling 500: a marca fica (ele pode ter gravado)", [semResposta.ok, preso.aberto, Boolean(preso.confirmandoEm), preso.blingPedidoId], [false, false, true, null]);
  conferir("preso: segundo Confirmar manda conferir no Bling, sem POST", [/Confira no Bling/.test((await confirmarVenda(outro.numero, { bling: falso500 })).erro ?? ""), posts(falso500)], [true, 1]);
  conferir("preso: não salva nem exclui", [(await banco.salvarRascunho(outro.numero, entrada)).erro, (await banco.excluirRascunho(outro.numero)).erro], ["Este rascunho já virou venda.", "Este rascunho já virou venda."]);

  conferir("preso: liberar devolve a edição; o aberto e o que não existe recusam", [await banco.liberarRascunho(outro.numero), (await banco.lerRascunho(outro.numero)).aberto, (await banco.liberarRascunho(outro.numero)).ok, (await banco.liberarRascunho(0)).ok], [{ ok: true }, true, false, false]);
  const falso = novoFalso();
  const [c1, c2] = await Promise.all([confirmarVenda(clone.numero, { bling: falso }), confirmarVenda(clone.numero, { bling: falso })]);
  conferir("dois Confirmar ao mesmo tempo: um pedido só no Bling", [posts(falso), [c1.ok, c2.ok].sort()], [1, [false, true]]);
  const certo = c1.ok ? c1 : c2;
  const noBling = falso.estado.pedidosDeVenda.get(Number(certo.blingPedidoId));
  conferir("pedido no Bling: contato, itens, desconto, frete, OC e parcelas", [noBling?.contato?.id, noBling?.itens?.map((i) => [i.codigo, i.quantidade, i.valor, i.desconto]), noBling?.desconto?.valor, noBling?.transporte?.frete, noBling?.numeroPedidoCompra, Math.round((noBling?.parcelas ?? []).reduce((s, p) => s + p.valor * 100, 0))], [17000000901, [["ZZ-RV-A", 4, 12, 0], ["ZZ-RV-B", 1, 30, 10]], 3, 20, "OC-77", 9200]);
  conferir("a escrita foi pedida para cada código antes do POST", falso.chamadas.filter((c) => c.metodo === "exigirEscrita").map((c) => c.caminho), ["ZZ-RV-A", "ZZ-RV-B"]);
  const confirmado = await banco.lerRascunho(clone.numero);

  // Parcela marcada como paga e "Sem NF" na venda nova (25/12/2026): valem no Confirmar; so a parcela marcada e recebida.
  const comPaga = await banco.criarRascunho({ quem: "zz-rv" });
  await banco.salvarRascunho(comPaga.numero, { ...entrada, condicaoNome: "30/60 dias", formaPagamento: "", parcelas: 2, entradaPercentual: 0, entradaValor: 0, parcelasManuais: null, parcelasPagas: [1], semNf: true });
  const falsoPaga = novoFalso();
  const cPaga = await confirmarVenda(comPaga.numero, { bling: falsoPaga, quem: "zz-rv" });
  const contasNovas = await prisma.contaFinanceira.findMany({ where: { pedidoId: cPaga.pedidoId ?? "-" }, orderBy: { parcela: "asc" }, select: { status: true } });
  const vendaNova = await prisma.pedidoDeVenda.findUnique({ where: { id: cPaga.pedidoId ?? "-" }, select: { status: true, extrasDoRise: true, estimativa: true } });
  conferir("Confirmar com a 1ª parcela paga: só ela recebida, venda liberada, Em andamento no Bling", [cPaga.ok, cPaga.parcelasNaoRecebidas ?? null, contasNovas.map((k) => k.status), vendaNova?.status === "AGUARDANDO_PAGAMENTO", Number(falsoPaga.estado.pedidosDeVenda.get(Number(cPaga.blingPedidoId))?.situacao?.id)], [true, null, ["QUITADA", "ABERTA"], false, 15]);
  conferir("Sem NF e a condição ficam na venda; a estimativa sai sem imposto", [vendaNova?.extrasDoRise?.semNf, vendaNova?.extrasDoRise?.pagamento?.condicaoNome, vendaNova?.estimativa?.imposto], [true, "30/60 dias", 0]);

  // Item sem cadastro no Rise (pedido do dono em 23/12/2026): a venda vai ao Bling com a linha solta, sem produto.
  const comAvulso = await banco.criarRascunho({ quem: "zz-rv" });
  await banco.salvarRascunho(comAvulso.numero, { ...entrada, itens: [entrada.itens[0], { produtoId: null, sku: null, titulo: "Frete de retirada", quantidade: 1, precoUnitario: 20 }] });
  const falsoAvulso = novoFalso();
  const cAvulso = await confirmarVenda(comAvulso.numero, { bling: falsoAvulso });
  const pAvulso = falsoAvulso.estado.pedidosDeVenda.get(Number(cAvulso.blingPedidoId));
  conferir("Confirmar com item sem cadastro: linha solta no Bling, sem produto e sem código", [cAvulso.ok, pAvulso?.itens?.map((i) => [i.descricao, Boolean(i.produto), i.codigo ?? null, i.quantidade, i.valor]).at(-1)], [true, ["Frete de retirada", false, null, 1, 20]]);
  conferir("item sem cadastro: a trava por código é conferida com o nome fixo", falsoAvulso.chamadas.filter((c) => c.metodo === "exigirEscrita").map((c) => c.caminho).at(-1), "item sem cadastro");
  const lidoAvulso = cAvulso.pedidoId ? await prisma.pedidoDeVenda.findUnique({ where: { id: cAvulso.pedidoId }, select: { itens: { select: { titulo: true, produtoId: true } } } }) : null;
  conferir("a venda lida do Bling traz o item sem produto", lidoAvulso?.itens?.some((i) => i.titulo === "Frete de retirada" && !i.produtoId), true);
  conferir("rascunho confirmado: guarda o pedido do Bling, fecha e sai da lista", [confirmado.blingPedidoId, confirmado.aberto, meus(await banco.listarRascunhos()).some((r) => r.numero === clone.numero)], [certo.blingPedidoId, false, false]);
  const deNovo = await confirmarVenda(clone.numero, { bling: falso });
  conferir("Confirmar de novo devolve a mesma venda, sem POST", [deNovo.ok, deNovo.jaExistia, deNovo.blingPedidoId, posts(falso)], [true, true, certo.blingPedidoId, 1]);
  if (certo.pedidoId) {
    const virou = await prisma.pedidoDeVenda.findUnique({ where: { id: certo.pedidoId }, select: { canal: true, origem: true, idExterno: true } });
    conferir("a venda entrou em Vendas como pedido do Bling", [virou?.canal, virou?.origem, virou?.idExterno, confirmado.pedidoId], ["BLING", "BLING", certo.blingPedidoId, certo.pedidoId]);
  } else {
    conferir("sem leitura na hora: o rascunho fica sem a venda e nada se desfaz", [confirmado.pedidoId, confirmado.blingPedidoId], [null, certo.blingPedidoId]);
  }
  console.log(`      (leitura logo depois do envio: ${certo.pedidoId ? "trouxe a venda" : "não trouxe; o worker traria"})`);

  // -------------------------------------------------------------------------
  console.log("\nEditar a venda do Bling");
  const edicao = await import("../src/lib/pedidos/rascunho/edicao.js");
  const { abrirEdicao, conferirEdicao, salvarEdicaoNoBling, desfazerEdicao, ultimaEdicaoDaVenda } = await import("../src/lib/pedidos/rascunho/editar.js");
  const { aplicarPedidoLido } = await import("../src/lib/pedidos/banco.js");
  const { lerPedidoDaOrigem } = await import("../src/lib/pedidos/leitura.js");
  const ID = 20000007001;
  // O pedido como o GET do Bling devolve (formato medido em 23/12/2026): valor do item ja com o desconto, ids e vazios.
  const pedidoNoBling = () => ({
    id: ID, numero: 7001, numeroLoja: "", data: "2026-12-20", dataSaida: "0000-00-00", dataPrevista: "2026-12-28", totalProdutos: 67, total: 80,
    contato: { id: 17000000901, nome: "ZZ RV Cliente", tipoPessoa: "F", numeroDocumento: "" }, situacao: { id: 6, valor: 0 }, loja: { id: 0 }, numeroPedidoCompra: "OC-1",
    outrasDespesas: 0, observacoes: "Obs da nota", observacoesInternas: "Interna", desconto: { valor: 2, unidade: "REAL" }, categoria: { id: 0 }, notaFiscal: { id: 0 },
    itens: [
      { id: 501, codigo: "ZZ-RV-A", unidade: "PC", quantidade: 4, desconto: 0, valor: 10, aliquotaIPI: 0, descricao: "Produto A", descricaoDetalhada: "", produto: { id: 15000009101 }, comissao: { base: 0, aliquota: 0, valor: 0 } },
      { id: 502, codigo: "ZZ-RV-B", unidade: "UN", quantidade: 1, desconto: 10, valor: 27, aliquotaIPI: 0, descricao: "Produto B", descricaoDetalhada: "", produto: { id: 15000009102 }, comissao: { base: 0, aliquota: 0, valor: 0 } },
    ],
    parcelas: [
      { id: 901, dataVencimento: "2027-01-20", valor: 40, observacoes: "", formaPagamento: { id: 77 } },
      { id: 902, dataVencimento: "2027-02-20", valor: 40, observacoes: "", formaPagamento: { id: 77 } },
    ],
    transporte: { fretePorConta: 0, frete: 15, quantidadeVolumes: 1, pesoBruto: 0, prazoEntrega: 0, contato: { id: 0, nome: "" }, etiqueta: { nome: "", endereco: "" }, volumes: [] },
    vendedor: { id: 0 }, intermediador: { cnpj: "", nomeUsuario: "" }, taxas: { taxaComissao: 0, custoFrete: 0, valorBase: 0 },
  });

  const lidoDoBling = edicao.rascunhoDoPedidoDoBling(pedidoNoBling(), [{ id: A.id, sku: "ZZ-RV-A", tituloBase: "PRODUTO ZZ-RV-A", blingId: "15000009101" }]);
  conferir("pedido do Bling vira rascunho: preço cheio, desconto %, linha do Bling e produto do Rise", lidoDoBling.itens.map((i) => [i.idNoBling, i.produtoId === A.id, i.sku, i.quantidade, i.precoUnitario, i.descontoPercentual]), [["501", true, "ZZ-RV-A", 4, 10, 0], ["502", false, "ZZ-RV-B", 1, 30, 10]]);
  conferir("pedido do Bling vira rascunho: desconto, frete e textos", [lidoDoBling.descontoGeral, lidoDoBling.fretePorConta, lidoDoBling.frete, lidoDoBling.ocCliente, lidoDoBling.observacoesNf, lidoDoBling.observacoesInternas], [2, "CIF", 15, "OC-1", "Obs da nota", "Interna"]);
  conferir("frete do Bling: FOB, retira e sem valor", [edicao.freteDoBling({ transporte: { fretePorConta: 1, frete: 9 } }), edicao.freteDoBling({ transporte: { fretePorConta: 9 } }), edicao.freteDoBling({ transporte: { fretePorConta: 0, frete: 0 } })], [{ fretePorConta: "FOB", frete: 9 }, { fretePorConta: "RETIRA", frete: 0 }, { fretePorConta: "A_COMBINAR", frete: 0 }]);
  conferir("parcelas no novo total: proporção e centavos na última", edicao.parcelasNoNovoTotal(pedidoNoBling(), 100.01).map((p) => [p.dataVencimento, p.valor, p.formaPagamento?.id]), [["2027-01-20", 50.01, 77], ["2027-02-20", 50, 77]].map(([d, v, f], i) => [d, i === 0 ? 50.01 : 50, f]));
  conferir("parcela já recebida não muda de valor: a diferença vai para as outras", [edicao.parcelasNoNovoTotal(pedidoNoBling(), 100.01, [1]).map((p) => p.valor), edicao.parcelasNoNovoTotal(pedidoNoBling(), 30, [1]).map((p) => p.valor), edicao.parcelasNoNovoTotal(pedidoNoBling(), 100, [1, 2]).map((p) => p.valor)], [[40, 60.01], [15, 15], [50, 50]]);
  const semMudar = edicao.corpoDaEdicao(pedidoNoBling(), { ...lidoDoBling, parcelas: 1 }, { contatoId: 17000000901, parcelas: edicao.parcelasNoNovoTotal(pedidoNoBling(), 80) });
  conferir("corpo sem mudança: mantém id, unidade e preço cheio; vazios do GET ficam de fora", [semMudar.itens.map((i) => [i.id, i.unidade, i.quantidade, i.valor, i.desconto]), semMudar.dataPrevista, semMudar.data, "dataSaida" in semMudar, "loja" in semMudar, "vendedor" in semMudar, semMudar.transporte, semMudar.desconto, semMudar.numeroPedidoCompra], [[[501, "PC", 4, 10, 0], [502, "UN", 1, 30, 10]], "2026-12-28", "2026-12-20", false, false, false, { fretePorConta: 0, frete: 15, quantidadeVolumes: 1, pesoBruto: 0, prazoEntrega: 0, volumes: [] }, { valor: 2, unidade: "REAL" }, "OC-1"]);
  conferir("impede editar: venda de loja, cancelada, com nota, enviada", [
    edicao.impedimentosDeEditar({ canal: "MERCADO_LIVRE", origem: "MERCADO_LIVRE", status: "PAGO" }).length,
    edicao.impedimentosDeEditar({ canal: "BLING", origem: "BLING", status: "CANCELADO" }),
    edicao.impedimentosDeEditar({ canal: "BLING", origem: "BLING", status: "PAGO", nf: { numero: "12" } }),
    edicao.impedimentosDeEditar({ canal: "BLING", origem: "BLING", status: "ENVIADO", statusDoEnvio: "POSTADO" }),
    edicao.impedimentosDeEditar({ canal: "BLING", origem: "BLING", status: "PAGO", statusDoEnvio: "SEM_ENVIO", nf: null }),
    edicao.impedimentosDeEditar({ canal: "BLING", origem: "BLING", status: "PAGO", statusDoEnvio: "SEM_ENVIO", nf: { numero: "12", status: "cancelada" } }),
  ], [1, ["A venda está cancelada."], ["A venda já tem nota fiscal."], ["A venda já foi enviada."], [], []]);
  conferir("no Bling: nota autorizada ou não lida impede, nota cancelada libera", [edicao.impedimentosNoBling({ notaFiscal: { id: 9 } }, { situacao: 5 }).length, edicao.impedimentosNoBling({ notaFiscal: { id: 9 } }, null).length, edicao.impedimentosNoBling({ notaFiscal: { id: 9 } }, { situacao: 2 })], [1, 1, []]);

  // 24/12/2026: a transportadora e editavel e vai ao Bling; prazo, observacao do item, garantia e frete gratis nao se perdem.
  const comTransportadora = () => ({ ...pedidoNoBling(), transporte: { ...pedidoNoBling().transporte, contato: { id: 5, nome: "JADLOG" } } });
  const lidoComT = edicao.rascunhoDoPedidoDoBling(comTransportadora(), [{ id: A.id, sku: "ZZ-RV-A", tituloBase: "PRODUTO ZZ-RV-A", blingId: "15000009101" }]);
  const extrasT = { contatoId: 17000000901, parcelas: edicao.parcelasNoNovoTotal(comTransportadora(), 80) };
  const contatoNoPut = (rascunho) => edicao.corpoDaEdicao(comTransportadora(), { ...lidoComT, parcelas: 1, ...rascunho }, extrasT).transporte.contato ?? null;
  conferir("transportadora: lida do Bling; sem mexer volta como veio; trocada vai pelo nome; apagada sai; sem transporte fica a do Bling", [lidoComT.transportadoraNome, contatoNoPut({}), contatoNoPut({ transportadoraNome: "CORREIOS" }), contatoNoPut({ transportadoraNome: null }), contatoNoPut({ transportadoraNome: null, fretePorConta: "A_COMBINAR", frete: 0 })], ["JADLOG", { id: 5, nome: "JADLOG" }, { nome: "CORREIOS" }, null, { id: 5, nome: "JADLOG" }]);
  conferir("assinatura do pedido muda quando a transportadora muda no Bling", edicao.assinaturaDoPedido(comTransportadora()) !== edicao.assinaturaDoPedido(pedidoNoBling()), true);
  const daVenda = {
    garantia: "6 meses",
    ocDoCliente: "OC-RISE",
    freteDoRise: { porConta: "GRATIS", valor: 22.5 },
    itens: [
      { produto: { sku: lidoDoBling.itens[1].sku }, prontaEntrega: false, prazoDiasUteis: 7, observacaoDoItem: "Sem embalagem" },
      { produto: { sku: lidoDoBling.itens[0].sku }, prontaEntrega: true, prazoDiasUteis: null, observacaoDoItem: null },
    ],
  };
  const comRise = edicao.comOsDadosDoRise({ ...lidoDoBling, fretePorConta: "A_COMBINAR", frete: 0 }, daVenda);
  conferir("dados só do Rise voltam na edição: prazo e observação pelo código, garantia, frete grátis; a OC do Bling fica", [comRise.itens.map((i) => [i.prontaEntrega ?? true, i.prazoDiasUteis ?? null, i.observacao ?? null]), comRise.garantia, comRise.fretePorConta, comRise.frete, comRise.ocCliente], [[[true, null, null], [false, 7, "Sem embalagem"]], "6 meses", "GRATIS", 22.5, "OC-1"]);
  conferir("frete cobrado no Bling não vira grátis", edicao.comOsDadosDoRise(lidoDoBling, daVenda).fretePorConta, "CIF");

  const falsoDaEdicao = (opcoes = {}) => {
    const falso = novoFalso({ pedidosDeVenda: [pedidoNoBling()], ...opcoes });
    return falso;
  };
  const puts = (falso) => falso.chamadas.filter((c) => c.metodo === "PUT" && c.caminho === `/pedidos/vendas/${ID}`).length;
  const falsoE = falsoDaEdicao();
  const vendaDoBling = await aplicarPedidoLido(await lerPedidoDaOrigem("BLING", String(ID), { bling: falsoE }));
  conferir("a venda do Bling entrou no Rise", Boolean(vendaDoBling?.id), true);
  conferir("venda de loja não abre edição", /Clonar venda/.test((await abrirEdicao(venda.id, { quem: "zz-rv", bling: falsoE })).erro ?? ""), true);

  // 27/12/2026: a venda gerada de proposta abre com o frete dela (o Bling, sem valor, so diria "a combinar").
  {
    const { vendaEditavelParaATela } = await import("../src/lib/pedidos/rascunho/editar.js");
    const { lerPedidoDeVenda: lerAVenda } = await import("../src/lib/pedidos/banco.js");
    const semValor = () => ({ ...pedidoNoBling(), total: 65, transporte: { ...pedidoNoBling().transporte, frete: 0, contato: { id: 5, nome: "JADLOG" } } });
    const falsoF = falsoDaEdicao({ pedidosDeVenda: [semValor()] });
    const cotacaoDoFrete = { servicoNome: ".Package", transportadora: "JADLOG", caixaNome: "CX 16x11x3", pesoKg: 0.2, prazoDias: 4, valorCobrado: 30, cotadoEm: "2026-12-20T12:00:00.000Z" };
    const proposta = await prisma.propostaParaCliente.create({ data: { numero: 990002, clienteNome: "ZZ RV Cliente", validadeAte: new Date(), criadoPor: "zz-rv", pedidoDeVendaBlingId: String(ID), fretePorConta: "CIF", frete: 30, freteDiluido: true, transportadoraNome: "JADLOG", cotacaoDoFrete } });
    const abrir = async (mudar) => {
      await prisma.propostaParaCliente.update({ where: { id: proposta.id }, data: mudar });
      const pedido = await lerAVenda(vendaDoBling.id);
      const { rascunho } = await vendaEditavelParaATela(pedido, { bling: falsoF });
      return { pedido, rascunho, frete: [rascunho.fretePorConta, rascunho.frete, rascunho.transportadoraNome, rascunho.cotacaoDoFrete?.servicoNome ?? null] };
    };
    const diluido = await abrir({});
    conferir("frete diluído: CIF, valor 0, transportadora e simulação; o valor fica só no aviso e não soma no total", [diluido.frete, diluido.pedido.freteNoPreco, diluido.rascunho.totais.frete, diluido.rascunho.totais.total], [["CIF", 0, "JADLOG", ".Package"], { valor: 30, proposta: 990002 }, 0, 65]);
    conferir("frete da proposta: abrir e salvar sem mexer não muda o Bling; valor digitado muda", [0, 12].map((frete) => edicao.edicaoMudaOBling({ ...semValor(), pagamentoDoRise: diluido.rascunho.pagamentoAtual.campos }, { ...diluido.rascunho, frete })), [false, true]);
    conferir("frete grátis da proposta: volta grátis, com o custo e a simulação", (await abrir({ freteDiluido: false, fretePorConta: "GRATIS" })).frete, ["GRATIS", 30, "JADLOG", ".Package"]);
    conferir("proposta a combinar: a venda fica a combinar, sem simulação", [(await abrir({ fretePorConta: "A_COMBINAR", cotacaoDoFrete })).frete, (await lerAVenda(vendaDoBling.id)).freteDoRise], [["A_COMBINAR", 0, "JADLOG", null], null]);
    await prisma.propostaParaCliente.update({ where: { id: proposta.id }, data: { fretePorConta: "GRATIS" } });
    const mexida = await abrirEdicao(vendaDoBling.id, { quem: "zz-rv", bling: falsoF });
    conferir("o registro de trabalho nasce com o frete e a simulação da proposta", ((r) => [r.fretePorConta, r.frete, r.cotacaoDoFrete?.servicoNome])(await banco.lerRascunho(mexida.numero)), ["GRATIS", 30, ".Package"]);
    await prisma.rascunhoDeVenda.update({ where: { numero: mexida.numero }, data: { blingPedidoId: String(ID), fretePorConta: "FOB", frete: 0, transportadoraNome: "CORREIOS" } });
    conferir("o frete salvo na venda passa na frente do da proposta", ((f) => [f.porConta, f.transportadora])((await lerAVenda(vendaDoBling.id)).freteDoRise), ["FOB", "CORREIOS"]);
    await prisma.rascunhoDeVenda.delete({ where: { numero: mexida.numero } });
    await prisma.propostaParaCliente.delete({ where: { id: proposta.id } });
  }

  const aberta = await abrirEdicao(vendaDoBling.id, { quem: "zz-rv", bling: falsoE });
  const naTela = await banco.lerRascunho(aberta.numero);
  conferir("Editar venda abre o rascunho com o pedido do Bling", [aberta.ok, naTela.edicao?.pedidoId, naTela.edicao?.blingId, naTela.edicao?.totalAntes, naTela.edicao?.salva, naTela.cliente?.nome, naTela.itens.map((i) => [i.sku, i.quantidade, i.precoUnitario, i.descontoPercentual, Boolean(i.idNoBling)]), naTela.totais.total, "corpoAntes" in naTela], [true, vendaDoBling.id, String(ID), 80, false, "ZZ RV Cliente", [["ZZ-RV-A", 4, 10, 0, true], ["ZZ-RV-B", 1, 30, 10, true]], 80, false]);
  conferir("Editar venda de novo volta à mesma edição", [(await abrirEdicao(vendaDoBling.id, { quem: "zz-rv", bling: falsoE })).numero, aberta.numero], [aberta.numero, aberta.numero]);
  conferir("a edição aberta aparece nos Rascunhos como edição da venda", meus(await banco.listarRascunhos()).find((r) => r.numero === aberta.numero)?.editaPedidoId, vendaDoBling.id);

  // Muda a quantidade do A, tira o B e poe o SB? Nao: o SB nao tem Bling. Muda o A e mantem o B.
  const paraSalvar = (r, mudancas = {}) => ({ clienteId: r.clienteId, itens: r.itens.map(({ idNoBling, produtoId, sku, titulo, quantidade, precoUnitario, descontoPercentual, precoDeOrigem }) => ({ idNoBling, produtoId, sku, titulo, quantidade, precoUnitario, descontoPercentual, precoDeOrigem })), descontoGeral: r.descontoGeral, frete: r.frete, fretePorConta: r.fretePorConta, parcelas: r.parcelas ?? 1, condicaoNome: r.condicaoNome, formaPagamento: r.formaPagamento, entradaTipo: r.entradaTipo, entradaPercentual: r.entradaPercentual, entradaValor: r.entradaValor, parcelasManuais: r.parcelasManuais, ocCliente: r.ocCliente, observacoesNf: r.observacoesNf, observacoesInternas: r.observacoesInternas, ...mudancas });
  const mudado = paraSalvar(naTela);
  mudado.itens[0].quantidade = 6;
  mudado.observacoesNf = "Obs nova";
  conferir("salvar o rascunho da edição guarda a linha do Bling", [(await banco.salvarRascunho(aberta.numero, mudado)).ok, (await banco.lerRascunho(aberta.numero)).itens.map((i) => i.idNoBling)], [true, ["501", "502"]]);
  const janela = await conferirEdicao(aberta.numero);
  conferir("janela: total de antes e o novo, pagamento mantido, sem impedimento", [janela.impedimentos, janela.resumo.totalAntes, janela.resumo.total, janela.resumo.pagamento, janela.resumo.venda], [[], 80, 100, "mantido", (await prisma.pedidoDeVenda.findUnique({ where: { id: vendaDoBling.id }, select: { numeroDaVenda: true } })).numeroDaVenda]);

  const falsoTravadoE = falsoDaEdicao({ codigosLiberados: ["OUTRO"] });
  conferir("trava do Bling fechada: recusa sem PUT e a edição continua aberta", [(await salvarEdicaoNoBling(aberta.numero, { bling: falsoTravadoE })).ok, puts(falsoTravadoE), (await banco.lerRascunho(aberta.numero)).aberto], [false, 0, true]);

  const falsoMudou = falsoDaEdicao();
  falsoMudou.estado.pedidosDeVenda.get(ID).observacoes = "Alguém mexeu no Bling";
  const recusaMudou = await salvarEdicaoNoBling(aberta.numero, { bling: falsoMudou });
  conferir("venda que mudou no Bling no meio da edição: recusa sem PUT", [recusaMudou.ok, /mudou no Bling/.test(recusaMudou.erro ?? ""), puts(falsoMudou), (await banco.lerRascunho(aberta.numero)).aberto], [false, true, 0, true]);
  const falsoComNota = falsoDaEdicao();
  falsoComNota.estado.pedidosDeVenda.get(ID).notaFiscal = { id: 555 };
  conferir("nota emitida no meio da edição: recusa sem PUT", [/nota fiscal no Bling/.test((await salvarEdicaoNoBling(aberta.numero, { bling: falsoComNota })).erro ?? ""), puts(falsoComNota)], [true, 0]);

  const falso400E = falsoDaEdicao({ falhas: [{ metodo: "PUT", caminho: `/pedidos/vendas/${ID}`, status: 400, mensagem: "Dados inválidos" }] });
  const recusa400 = await salvarEdicaoNoBling(aberta.numero, { bling: falso400E });
  conferir("Bling recusa (400): erro com o detalhe e a edição solta", [recusa400.ok, /HTTP 400/.test(recusa400.erro ?? ""), (await banco.lerRascunho(aberta.numero)).aberto], [false, true, true]);

  const [s1, s2] = await Promise.all([salvarEdicaoNoBling(aberta.numero, { bling: falsoE }), salvarEdicaoNoBling(aberta.numero, { bling: falsoE })]);
  conferir("dois Salvar ao mesmo tempo: um PUT só", [puts(falsoE), [s1.ok, s2.ok].sort()], [1, [false, true]]);
  const depois = falsoE.estado.pedidosDeVenda.get(ID);
  conferir("no Bling depois do Salvar: itens mantidos pelo id, total, parcelas no novo total e textos", [depois.itens.map((i) => [i.id, i.codigo, i.quantidade, i.valor, i.desconto]), depois.total, depois.parcelas.map((p) => [p.dataVencimento, p.valor, p.formaPagamento?.id]), depois.observacoes, depois.observacoesInternas, depois.numeroPedidoCompra, depois.contato.id, depois.transporte.frete, depois.dataPrevista, depois.numero], [[[501, "ZZ-RV-A", 6, 10, 0], [502, "ZZ-RV-B", 1, 27, 10]], 100, [["2027-01-20", 50, 77], ["2027-02-20", 50, 77]], "Obs nova", "Interna", "OC-1", 17000000901, 15, "2026-12-28", 7001]);
  const fechada = await banco.lerRascunho(aberta.numero);
  conferir("a edição salva fecha, sai dos Rascunhos e aponta a venda", [fechada.aberto, fechada.edicao.salva, fechada.pedidoId, meus(await banco.listarRascunhos()).some((r) => r.numero === aberta.numero), (await ultimaEdicaoDaVenda(vendaDoBling.id))?.numero], [false, true, vendaDoBling.id, false, aberta.numero]);
  conferir("a venda do Rise foi relida com o total novo", Number((await prisma.pedidoDeVenda.findUnique({ where: { id: vendaDoBling.id }, select: { total: true } })).total), 100);
  conferir("Salvar de novo não manda outro PUT", [(await salvarEdicaoNoBling(aberta.numero, { bling: falsoE })).jaExistia, puts(falsoE)], [true, 1]);

  // Segunda edicao: item novo, item tirado, cliente e pagamento escolhidos.
  const segunda = await abrirEdicao(vendaDoBling.id, { quem: "zz-rv", bling: falsoE });
  const r2 = await banco.lerRascunho(segunda.numero);
  conferir("depois de salva, Editar venda abre uma edição nova com o pedido de agora", [segunda.numero !== aberta.numero, r2.itens[0].quantidade, r2.edicao.totalAntes], [true, 6, 100]);
  const e2 = paraSalvar(r2, { formaPagamento: "Boleto", parcelas: 1, condicaoNome: "À vista", parcelasManuais: null });
  e2.itens = [e2.itens[0], { produtoId: B.id, sku: "ZZ-RV-B", titulo: "PRODUTO ZZ-RV-B", quantidade: 2, precoUnitario: 30, descontoPercentual: 0, precoDeOrigem: null }];
  await banco.salvarRascunho(segunda.numero, e2);
  conferir("janela da segunda: pagamento novo", (await conferirEdicao(segunda.numero)).resumo.pagamento, "novo");
  const s3 = await salvarEdicaoNoBling(segunda.numero, { bling: falsoE });
  const d2 = falsoE.estado.pedidosDeVenda.get(ID);
  conferir("segunda edição: linha antiga fica, a tirada some, a nova entra pelo produto, uma parcela no total", [s3.ok, d2.itens.map((i) => [i.id === 501, i.codigo, i.quantidade, i.produto?.id]), d2.total, d2.parcelas.length, d2.parcelas[0].valor], [true, [[true, "ZZ-RV-A", 6, 15000009101], [false, "ZZ-RV-B", 2, 15000009102]], 133, 1, 133]);

  const semBling = await abrirEdicao(vendaDoBling.id, { quem: "zz-rv", bling: falsoE });
  const r3 = await banco.lerRascunho(semBling.numero);
  const SB = await prisma.produto.findUnique({ where: { sku: "ZZ-RV-SB" }, select: { id: true } });
  await banco.salvarRascunho(semBling.numero, paraSalvar(r3, { itens: [...paraSalvar(r3).itens, { produtoId: SB.id, sku: "ZZ-RV-SB", titulo: "PRODUTO ZZ-RV-SB", quantidade: 1, precoUnitario: 5 }, { produtoId: null, sku: null, titulo: "Solto", quantidade: 1, precoUnitario: 1 }] }));
  conferir("janela: produto fora do Bling impede; item novo sem cadastro no Rise não", (await conferirEdicao(semBling.numero)).impedimentos, ["Sem cadastro no Bling: ZZ-RV-SB."]);
  // Item sem cadastro no Rise (23/12/2026): a edicao manda a linha solta, sem produto e sem codigo.
  await banco.salvarRascunho(semBling.numero, paraSalvar(r3, { itens: [...paraSalvar(r3).itens, { produtoId: null, sku: null, titulo: "Serviço de corte", quantidade: 2, precoUnitario: 7.5 }] }));
  const putsAntes = puts(falsoE);
  const sAvulso = await salvarEdicaoNoBling(semBling.numero, { bling: falsoE, exigirEscrita: () => {} });
  const solto = falsoE.estado.pedidosDeVenda.get(ID).itens.at(-1);
  conferir("edição com item sem cadastro: vai ao Bling como linha solta", [sAvulso.ok, puts(falsoE) - putsAntes, solto.descricao, solto.quantidade, solto.valor, "produto" in solto, "codigo" in solto], [true, 1, "Serviço de corte", 2, 7.5, false, false]);
  conferir("desfaz a edição do item sem cadastro", (await desfazerEdicao(semBling.numero, { bling: falsoE, exigirEscrita: () => {} })).ok, true);
  const semBling2 = await abrirEdicao(vendaDoBling.id, { quem: "zz-rv", bling: falsoE });
  conferir("descartar a edição não mexe no Bling", [(await banco.excluirRascunho(semBling2.numero)).ok, puts(falsoE)], [true, putsAntes + 2]);

  // Desfazer: a segunda edicao volta ao pedido de quando ela abriu (o da primeira edicao salva).
  conferir("desfazer a edição não salva recusa", (await desfazerEdicao(999999, { bling: falsoE })).ok, false);
  const [u1, u2] = await Promise.all([desfazerEdicao(segunda.numero, { bling: falsoE }), desfazerEdicao(segunda.numero, { bling: falsoE })]);
  const d3 = falsoE.estado.pedidosDeVenda.get(ID);
  conferir("dois Desfazer ao mesmo tempo: um PUT só, e o pedido volta ao de antes", [puts(falsoE), [u1.ok, u2.ok].sort(), d3.itens.map((i) => [i.codigo, i.quantidade, i.valor, i.desconto]), d3.total, d3.parcelas.map((p) => [p.dataVencimento, p.valor]), d3.observacoes], [5, [false, true], [["ZZ-RV-A", 6, 10, 0], ["ZZ-RV-B", 1, 27, 10]], 100, [["2027-01-20", 50], ["2027-02-20", 50]], "Obs nova"]);
  conferir("desfeita: marcada, e desfazer de novo recusa", [Boolean((await banco.lerRascunho(segunda.numero)).edicao.desfeitoEm), (await desfazerEdicao(segunda.numero, { bling: falsoE })).erro], [true, "Esta alteração já foi desfeita."]);

  // Nota cancelada libera a edicao; nota autorizada nao (pedido do dono em 23/12/2026).
  const comNota = (situacao) => {
    const falso = novoFalso({ pedidosDeVenda: [{ ...pedidoNoBling(), notaFiscal: { id: 556 } }], notas: [{ id: 556, numero: "77", serie: 1, situacao }] });
    return falso;
  };
  conferir("Editar venda com nota autorizada no Bling: recusa", /nota fiscal no Bling/.test((await abrirEdicao(vendaDoBling.id, { quem: "zz-rv", bling: comNota(5) })).erro ?? ""), true);
  const falsoCancelada = comNota(2);
  const comCancelada = await abrirEdicao(vendaDoBling.id, { quem: "zz-rv", bling: falsoCancelada });
  // Uma mudanca de verdade (a quantidade), senao o Salvar fica so no Rise e nem chama o Bling (24/12/2026).
  if (comCancelada.ok) {
    const rc = paraSalvar(await banco.lerRascunho(comCancelada.numero));
    rc.itens[0].quantidade += 1;
    await banco.salvarRascunho(comCancelada.numero, rc);
  }
  const salvaCancelada = comCancelada.ok ? await salvarEdicaoNoBling(comCancelada.numero, { bling: falsoCancelada }) : comCancelada;
  conferir("Editar venda com nota CANCELADA no Bling: abre e salva", [comCancelada.ok, salvaCancelada.ok, puts(falsoCancelada)], [true, true, 1]);

  // -------------------------------------------------------------------------
  console.log("\nSalvar só no Rise, Bling \"idêntico\" e a chave Pago (24/12/2026)");
  const patches = (falso) => falso.chamadas.filter((c) => c.metodo === "PATCH" && /\/situacoes\//.test(c.caminho)).map((c) => c.caminho.split("/").pop());
  const situacaoNoFalso = (falso) => falso.estado.pedidosDeVenda.get(ID).situacao?.id;
  const abrirNova = async (falso) => {
    const a = await abrirEdicao(vendaDoBling.id, { quem: "zz-rv", bling: falso });
    return { numero: a.numero, lido: await banco.lerRascunho(a.numero) };
  };

  // So a observacao do item mudou: fica no Rise, sem PUT e sem exigir a trava do Bling.
  const falsoRise = falsoDaEdicao({ codigosLiberados: ["OUTRO"] });
  const soRise = await abrirNova(falsoRise);
  const comObs = paraSalvar(soRise.lido);
  comObs.itens[0].observacao = "Conferir a cor";
  await banco.salvarRascunho(soRise.numero, comObs);
  const janelaRise = await conferirEdicao(soRise.numero, { bling: falsoRise });
  const salvaRise = await salvarEdicaoNoBling(soRise.numero, { bling: falsoRise });
  conferir("só a observação do item: a janela avisa, salva no Rise e o Bling não é chamado (nem a trava)", [janelaRise.soNoRise, salvaRise.ok, salvaRise.soNoRise, puts(falsoRise), patches(falsoRise), (await banco.lerRascunho(soRise.numero)).aberto], [true, true, true, 0, [], false]);

  // O Bling responde "informacoes identicas" (HTTP 400): conta como salvo.
  const falsoIgual = falsoDaEdicao({ falhas: [{ metodo: "PUT", caminho: `/pedidos/vendas/${ID}`, status: 400, mensagem: "Informações idênticas a última venda salva" }] });
  const igual = await abrirNova(falsoIgual);
  const mudaPouco = paraSalvar(igual.lido);
  mudaPouco.observacoesNf = "Outra obs";
  await banco.salvarRascunho(igual.numero, mudaPouco);
  const salvaIgual = await salvarEdicaoNoBling(igual.numero, { bling: falsoIgual });
  conferir("Bling diz \"informações idênticas\": conta como salvo e a edição fecha", [salvaIgual.ok, (await banco.lerRascunho(igual.numero)).aberto], [true, false]);

  // As contas da venda (25/12/2026): a chave recebe o que falta e, desligada, desfaz so o que ela recebeu.
  const contasDaVenda = () => prisma.contaFinanceira.findMany({ where: { pedidoId: vendaDoBling.id, status: { not: "CANCELADA" } }, orderBy: { parcela: "asc" }, include: { baixas: { where: { desfeitaEm: null } } } });
  const situacaoDasContas = async () => (await contasDaVenda()).map((c) => [c.status, c.baixas.length]);

  // O Pago de cada parcela (25/12/2026): a conta a receber e o mesmo registro; o Bling e o status da venda nao mudam.
  const { marcarParcela } = await import("../src/lib/pedidos/parcelas.js");
  const { receberConta } = await import("../src/lib/financeiro/baixa.js");
  const falsoLido = falsoDaEdicao();
  await aplicarPedidoLido(await lerPedidoDaOrigem("BLING", String(ID), { bling: falsoLido }));
  const statusDaVenda = async () => (await prisma.pedidoDeVenda.findUnique({ where: { id: vendaDoBling.id }, select: { status: true } })).status;
  const hojeSP = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
  const statusAntes = await statusDaVenda();
  conferir("em aberto no Bling, com conta lançada: já não aguarda pagamento", statusAntes === "AGUARDANDO_PAGAMENTO", false);
  const [contaA, ...outrasContas] = await contasDaVenda();
  const ligada = await marcarParcela(vendaDoBling.id, contaA.id, true, { data: "2026-01-10", quem: "zz-rv" });
  const paga = (await contasDaVenda())[0];
  conferir("ligar o Pago recebe a conta inteira, na data da linha", [ligada.ok, paga.status, paga.baixas[0].data.toISOString().slice(0, 10), ligada.contas[0].status], [true, "QUITADA", "2026-01-10", "QUITADA"]);
  conferir("só aquela parcela, e a venda não muda de lugar", [(await situacaoDasContas()).slice(1), await statusDaVenda()], [outrasContas.map((k) => [k.status, k.baixas.length]), statusAntes]);
  conferir("ligar de novo não recebe duas vezes", [(await marcarParcela(vendaDoBling.id, contaA.id, true, {})).jaEstava, (await contasDaVenda())[0].baixas.length], [true, 1]);
  conferir("desligar desfaz o recebimento", [(await marcarParcela(vendaDoBling.id, contaA.id, false, {})).ok, (await situacaoDasContas())[0]], [true, ["ABERTA", 0]]);
  await marcarParcela(vendaDoBling.id, contaA.id, true, { data: "2099-01-01" });
  conferir("data futura na linha: recebe com a de hoje", (await contasDaVenda())[0].baixas[0].data.toISOString().slice(0, 10), hojeSP);
  await marcarParcela(vendaDoBling.id, contaA.id, false, {});
  await receberConta(contaA.id, { valor: 1, data: hojeSP }, "zz-rv");
  await marcarParcela(vendaDoBling.id, contaA.id, true, {});
  await marcarParcela(vendaDoBling.id, contaA.id, false, {});
  const comEntrada = (await contasDaVenda())[0];
  conferir("o recebido em parte à mão fica ao desligar", [comEntrada.status, Number(comEntrada.valorBaixado)], ["PARCIAL", 1]);
  conferir("conta de outra venda é recusada", (await marcarParcela(venda.id, contaA.id, true, {})).ok, false);

  // -------------------------------------------------------------------------
  console.log("\nMarcar como entregue (25/12/2026)");
  const { marcarVendaComoEntregue } = await import("../src/lib/pedidos/entrega.js");
  const { ENTREGA_LIGADA } = await import("../src/lib/pedidos/entregaRegras.js");
  const falsoEntrega = falsoDaEdicao();
  const noRise = () => prisma.pedidoDeVenda.findUnique({ where: { id: vendaDoBling.id }, select: { status: true, extrasDoRise: true } });
  const vendedorAntes = (await noRise()).extrasDoRise?.vendedor ?? null;
  conferir("entrega desligada: recusa sem chamar o Bling", [(await marcarVendaComoEntregue(vendaDoBling.id, true, { bling: falsoEntrega, ligada: false })).ok, falsoEntrega.chamadas.length], [false, 0]);
  conferir("entrega: venda de canal é recusada", (await marcarVendaComoEntregue(venda.id, true, { bling: falsoEntrega, ligada: true })).ok, false);
  conferir("entrega: trava por código recusa sem PATCH", [(await marcarVendaComoEntregue(vendaDoBling.id, true, { bling: falsoDaEdicao({ codigosLiberados: ["OUTRO"] }), ligada: true })).ok, patches(falsoEntrega)], [false, []]);
  conferir("entrega: desfazer o que não foi marcado é recusado", (await marcarVendaComoEntregue(vendaDoBling.id, false, { bling: falsoEntrega, ligada: true })).ok, false);
  const antesDaEntrega = situacaoNoFalso(falsoEntrega);
  const entregueAgora = await marcarVendaComoEntregue(vendaDoBling.id, true, { bling: falsoEntrega, ligada: true, quem: "zz-rv" });
  const depoisDaEntrega = await noRise();
  conferir("entrega: Atendido no Bling, Entregue no Rise, com quem e a situação de antes", [entregueAgora.ok, situacaoNoFalso(falsoEntrega), depoisDaEntrega.status, depoisDaEntrega.extrasDoRise?.entregue?.por, depoisDaEntrega.extrasDoRise?.entregue?.situacaoAntes, depoisDaEntrega.extrasDoRise?.vendedor ?? null], [true, 9, "ENTREGUE", "zz-rv", antesDaEntrega, vendedorAntes]);
  await aplicarPedidoLido(await lerPedidoDaOrigem("BLING", String(ID), { bling: falsoEntrega }));
  const relida = await noRise();
  conferir("entrega: a leitura seguinte não perde a data nem o status", [relida.status, relida.extrasDoRise?.entregue?.em], ["ENTREGUE", depoisDaEntrega.extrasDoRise.entregue.em]);
  conferir("entrega: marcar de novo não chama o Bling", [(await marcarVendaComoEntregue(vendaDoBling.id, true, { bling: falsoEntrega, ligada: true })).jaEstava, patches(falsoEntrega)], [true, ["9"]]);
  const desfeitaAgora = await marcarVendaComoEntregue(vendaDoBling.id, false, { bling: falsoEntrega, ligada: true });
  const depoisDeDesfazer = await noRise();
  conferir("entrega: desfazer devolve a situação de antes e tira a data", [desfeitaAgora.ok, situacaoNoFalso(falsoEntrega), depoisDeDesfazer.status, depoisDeDesfazer.extrasDoRise?.entregue ?? null], [true, antesDaEntrega, "PAGO", null]);
  conferir("entrega: ligada com o ok do dono (25/12/2026)", ENTREGA_LIGADA, true);

  // -------------------------------------------------------------------------
  console.log("\nEnvio marcado à mão (25/12/2026)");
  {
    const { marcarEnvioAMao, lerParaEnvioAMao } = await import("../src/lib/pedidos/envioAMao.js");
    const regrasDoEnvio = await import("../src/lib/pedidos/envioAMaoRegras.js");
    const { retratoDoEnvio } = await import("../src/lib/pedidos/retratoDoEnvio.js");
    const { lerPedidoDeVenda: lerAVenda, listarPedidosDeVenda: listarVendas } = await import("../src/lib/pedidos/banco.js");
    const falsoEnvio = falsoDaEdicao();
    const noEnvio = { bling: falsoEnvio, quem: "zz-rv" };
    const doEnvio = async () => {
      const lida = await prisma.pedidoDeVenda.findUnique({ where: { id: vendaDoBling.id }, select: { status: true, statusDoEnvio: true, dataDaVenda: true, extrasDoRise: true } });
      return { ...lida, marca: lida.extrasDoRise?.envioAMao ?? null };
    };
    const reler = async () => aplicarPedidoLido(await lerPedidoDaOrigem("BLING", String(ID), { bling: falsoEnvio }));
    const inicio = await doEnvio();
    const diaDaVenda = inicio.dataDaVenda.toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
    const diaAntes = new Date(Date.parse(`${diaDaVenda}T12:00:00Z`) - 86400000).toISOString().slice(0, 10);
    const recusaDoEnvio = async (id, dados) => (await marcarEnvioAMao(id, dados, noEnvio)).ok;
    conferir("envio: canal, passo inválido, data futura, inválida e antes da venda são recusados", [await recusaDoEnvio(venda.id, { passo: "POSTADO" }), await recusaDoEnvio(vendaDoBling.id, { passo: "OUTRO" }), await recusaDoEnvio(vendaDoBling.id, { passo: "POSTADO", dia: "2099-01-01" }), await recusaDoEnvio(vendaDoBling.id, { passo: "POSTADO", dia: "2026-02-31" }), await recusaDoEnvio(vendaDoBling.id, { passo: "POSTADO", dia: diaAntes }), await recusaDoEnvio(vendaDoBling.id, { passo: "POSTADO", desfazer: true })], [false, false, false, false, false, false]);
    const postou = await marcarEnvioAMao(vendaDoBling.id, { passo: "POSTADO", dia: diaDaVenda, rastreio: " ZZ123 " }, noEnvio);
    const postada = await doEnvio();
    conferir("envio: Postado só no Rise, com data, quem e rastreio", [postou.ok, postada.status, postada.statusDoEnvio, postada.marca?.rastreio, postada.marca?.postado?.por, patches(falsoEnvio)], [true, "ENVIADO", "POSTADO", "ZZ123", "zz-rv", []]);
    await reler();
    const relidaDoEnvio = await doEnvio();
    conferir("envio: a releitura do Bling não apaga a marca", [relidaDoEnvio.status, relidaDoEnvio.statusDoEnvio, relidaDoEnvio.marca], ["ENVIADO", "POSTADO", postada.marca]);
    const naTela = await lerAVenda(vendaDoBling.id);
    const retratoAMao = retratoDoEnvio(naTela);
    conferir("envio: a tela da venda mostra 2 passos, o rastreio e a data", [retratoAMao.nivel, retratoAMao.rastreio, Boolean(retratoAMao.datas[1]), retratoAMao.aMao], [2, "ZZ123", true, [false, true, false, false]]);
    const daLista = (await listarVendas({ busca: `PV${naTela.numeroDaVenda}` })).linhas ?? [];
    conferir("envio: a linha da lista acompanha", [daLista[0]?.statusDoEnvio, daLista[0]?.envio?.rastreio], ["POSTADO", "ZZ123"]);
    const { salvarNoRise: salvarExtras } = await import("../src/lib/pedidos/salvarNoRise.js");
    const salvouExtras = await salvarExtras(vendaDoBling.id, { garantia: "1 ano" }, { quem: "zz-rv", pode: () => true });
    conferir("envio: o Salvar do que fica só no Rise mantém a marca", [salvouExtras.ok, (await doEnvio()).marca], [true, postada.marca]);
    await marcarEnvioAMao(vendaDoBling.id, { passo: "EM_TRANSITO" }, noEnvio);
    conferir("envio: Em trânsito, sem voltar para o Postado", [(await doEnvio()).statusDoEnvio, await recusaDoEnvio(vendaDoBling.id, { passo: "POSTADO" }), await recusaDoEnvio(vendaDoBling.id, { passo: "POSTADO", desfazer: true })], ["EM_TRANSITO", false, false]);
    const chegou = await marcarEnvioAMao(vendaDoBling.id, { passo: "ENTREGUE" }, noEnvio);
    const entregueAMao = await doEnvio();
    conferir("envio: Entregue passa o Bling para Atendido", [chegou.ok, entregueAMao.status, entregueAMao.statusDoEnvio, patches(falsoEnvio)], [true, "ENTREGUE", "ENTREGUE", ["9"]]);
    const passosDesfeitos = [];
    for (const passo of ["ENTREGUE", "EM_TRANSITO", "POSTADO"]) {
      const desfeito = await marcarEnvioAMao(vendaDoBling.id, { passo, desfazer: true }, noEnvio);
      const agora = await doEnvio();
      passosDesfeitos.push([desfeito.ok, agora.status, agora.statusDoEnvio]);
    }
    conferir("envio: desfaz um passo por vez até voltar ao começo", [passosDesfeitos, (await doEnvio()).marca], [[[true, "ENVIADO", "EM_TRANSITO"], [true, "ENVIADO", "POSTADO"], [true, inicio.status, inicio.statusDoEnvio]], null]);
    await marcarEnvioAMao(vendaDoBling.id, { passo: "ENTREGUE", dia: diaDaVenda, rastreio: "ZZ9" }, noEnvio);
    const pulou = await doEnvio();
    conferir("envio: direto para Entregue, com a data escolhida e sem inventar as dos passos pulados", [pulou.status, pulou.extrasDoRise.entregue.em.slice(0, 10), pulou.marca?.postado ?? null, pulou.marca?.transito ?? null, pulou.marca?.rastreio], ["ENTREGUE", diaDaVenda, null, null, "ZZ9"]);
    await marcarEnvioAMao(vendaDoBling.id, { passo: "ENTREGUE", desfazer: true }, noEnvio);
    conferir("envio: desfazer o Entregue direto leva o rastreio junto", [(await doEnvio()).status, (await doEnvio()).marca], [inicio.status, null]);
    const comEtiqueta = regrasDoEnvio.ofertaDoEnvioAMao(await lerParaEnvioAMao(vendaDoBling.id), { temEtiqueta: true });
    conferir("envio: com etiqueta comprada pelo Rise nada se marca", Boolean(regrasDoEnvio.motivoDoPasso("POSTADO", comEtiqueta)), true);
  }

  // -------------------------------------------------------------------------
  console.log("\nPagamento alterado depois da nota (27/12/2026)");
  {
    const { salvarNoRise, desfazerNoRise } = await import("../src/lib/pedidos/salvarNoRise.js");
    const { lerPedidoDeVenda: lerVenda } = await import("../src/lib/pedidos/banco.js");
    const { marcarParcela } = await import("../src/lib/pedidos/parcelas.js");
    const { alterarPagamentoDaVenda } = await import("../src/lib/mcp/pedidosDeVendaEscrita.js");
    const { conteudoDaVenda: conteudoDoPdf } = await import("../src/lib/pedidos/documento.js");
    const { lerDadosDaEmpresa: empresa } = await import("../src/lib/compras/empresa.js");
    const id = vendaDoBling.id;
    const falsoPg = falsoDaEdicao();
    const comNota = (nf = { numero: "77", status: "autorizada" }) => prisma.pedidoDeVenda.update({ where: { id }, data: { nf: nf ?? Prisma.DbNull } });
    const reler = async () => {
      await aplicarPedidoLido(await lerPedidoDaOrigem("BLING", String(ID), { bling: falsoPg }));
      await comNota();
    };
    const contas = () => prisma.contaFinanceira.findMany({ where: { pedidoId: id, status: { not: "CANCELADA" } }, orderBy: { parcela: "asc" }, include: { baixas: { where: { desfeitaEm: null } } } });
    const retrato = async () => (await contas()).map((c) => `${c.parcela}/${c.parcelas} ${c.vencimento.toISOString().slice(0, 10)} ${Number(c.valor)} ${c.status}`);
    // O recebimento que as secoes de cima deixaram (e as de baixo usam) sai de cena e volta no fim.
    const recebidasAntes = (await contas()).filter((c) => c.baixas.length);
    for (const conta of recebidasAntes) {
      await prisma.baixaDeConta.updateMany({ where: { id: { in: conta.baixas.map((b) => b.id) } }, data: { desfeitaEm: new Date() } });
      await prisma.contaFinanceira.update({ where: { id: conta.id }, data: { valorBaixado: 0, status: "ABERTA", quitadaEm: null } });
    }
    const nfDeAntes = (await prisma.pedidoDeVenda.findUnique({ where: { id }, select: { nf: true } })).nf;
    await reler();
    const venda0 = await lerVenda(id);
    const total = Math.round(venda0.pagamento.reduce((soma, p) => soma + Number(p.valor), 0) * 100) / 100;
    const contas0 = await retrato();
    const manual = (...linhas) => ({ codigo: "123", formaPagamento: "PIX", parcelasManuais: linhas.map(([vencimento, valor]) => ({ entrada: false, vencimento, valor })) });
    const terco = Math.floor((total / 3) * 100) / 100;
    const tres = manual(["2027-01-10", terco], ["2027-02-10", terco], ["2027-03-10", Math.round((total - 2 * terco) * 100) / 100]);
    const recusas = [];
    for (const pagamento of [{ ...tres, codigo: "124" }, { ...tres, codigo: undefined }, manual(["2027-01-10", total + 1]), { codigo: "123" }]) recusas.push((await salvarNoRise(id, { pagamento })).ok);
    conferir("pagamento: código errado, sem código, soma que não fecha e sem condição são recusados", [recusas, await retrato()], [[false, false, false, false], contas0]);
    conferir("pagamento: venda de canal recusada", (await salvarNoRise(venda.id, { pagamento: tres })).ok, false);
    await comNota(null);
    conferir("pagamento: venda ainda editável recusada (muda no próprio cartão)", (await salvarNoRise(id, { pagamento: tres })).ok, false);
    await comNota();
    const garantiaDeAntes = venda0.garantia;
    conferir("pagamento recusado devolve o resto do mesmo Salvar", [(await salvarNoRise(id, { garantia: "ZZ 2 anos", pagamento: { ...tres, codigo: "9" } })).ok, (await lerVenda(id)).garantia], [false, garantiaDeAntes]);

    // Conta editada a mao: passa a acompanhar, e o Desfazer a devolve como estava.
    const primeira = (await contas())[0];
    await prisma.contaFinanceira.update({ where: { id: primeira.id }, data: { editadaAMao: true, vencimento: new Date("2027-06-01T00:00:00Z") } });
    const editada = await retrato();
    const salvo = await salvarNoRise(id, { pagamento: tres }, { quem: "zz-rv" });
    const emTres = [`1/3 2027-01-10 ${terco} ABERTA`, `2/3 2027-02-10 ${terco} ABERTA`, `3/3 2027-03-10 ${tres.parcelasManuais[2].valor} ABERTA`];
    conferir("pagamento: três contas a receber com as datas novas, a editada à mão também", [salvo.ok, await retrato()], [true, emTres]);
    await reler();
    const depois = await lerVenda(id);
    conferir("pagamento: a releitura do Bling não desfaz; a venda, o status e a forma", [await retrato(), depois.condicaoDePagamento, depois.pagamento.length, depois.pagamento[0].forma, depois.status, depois.pagamentoDoBling.length], [emTres, "Personalizado", 3, "PIX", venda0.status, venda0.pagamento.length]);
    conferir("pagamento: nada foi escrito no Bling", falsoPg.chamadas.filter((c) => c.metodo !== "GET").length, 0);
    conferir("pagamento: o PDF traz as parcelas novas", /Personalizado/.test(JSON.stringify(conteudoDoPdf(depois, await empresa()))), true);
    conferir("pagamento: o Salvar da garantia não o apaga", [(await salvarNoRise(id, { garantia: "ZZ 1 ano" })).ok, (await lerVenda(id)).pagamento.length], [true, 3]);
    conferir("pagamento: Desfazer devolve as contas, com a edição à mão", [(await desfazerNoRise(id, salvo.anterior)).ok, await retrato(), (await lerVenda(id)).pagamentoAlterado], [true, editada, null]);
    conferir("pagamento: desfazer de novo é recusado", (await desfazerNoRise(id, salvo.anterior)).ok, false);

    // Conta cancelada a mao volta com o pagamento novo, e o Desfazer a cancela outra vez.
    await prisma.contaFinanceira.updateMany({ where: { pedidoId: id, status: { not: "CANCELADA" } }, data: { status: "CANCELADA", canceladaAMao: true } });
    const comCancelada = await salvarNoRise(id, { pagamento: tres });
    conferir("pagamento: a conta cancelada à mão volta", [comCancelada.ok, await retrato()], [true, emTres]);
    conferir("pagamento: e o Desfazer a deixa cancelada", [(await desfazerNoRise(id, comCancelada.anterior)).ok, await retrato()], [true, []]);
    await prisma.contaFinanceira.updateMany({ where: { pedidoId: id }, data: { canceladaAMao: false, editadaAMao: false } });
    await reler();
    conferir("pagamento: de volta ao do Bling", await retrato(), contas0);

    // Parcela recebida: fica com numero, data e valor; o resto se ajeita em volta dela.
    const emTresDeNovo = await salvarNoRise(id, { pagamento: tres });
    const recebida = (await contas())[0];
    await marcarParcela(id, recebida.id, true, { quem: "zz-rv" });
    conferir("pagamento: Desfazer com recebimento depois é recusado", [(await desfazerNoRise(id, emTresDeNovo.anterior)).ok, (await contas()).length], [false, 3]);
    const resto = Math.round((total - terco) * 100) / 100;
    conferir("pagamento: mexer na parcela recebida é recusado", [(await salvarNoRise(id, { pagamento: manual(["2027-01-11", terco], ["2027-04-10", resto]) })).ok, (await salvarNoRise(id, { pagamento: manual(["2027-04-10", total]) })).ok], [false, false]);
    const emDuas = await salvarNoRise(id, { pagamento: manual(["2027-01-10", terco], ["2027-04-10", resto]) });
    conferir("pagamento: três viram duas com a 1ª recebida", [emDuas.ok, await retrato(), (await contas()).some((c) => c.aviso)], [true, [`1/2 2027-01-10 ${terco} QUITADA`, `2/2 2027-04-10 ${resto} ABERTA`], false]);
    const porCondicao = await salvarNoRise(id, { pagamento: { codigo: "123", formaPagamento: "Boleto", condicaoNome: "30/60 dias", parcelas: 2 } });
    const dasDuas = await contas();
    conferir("pagamento: condição da lista mantém a recebida e fecha com o total", [porCondicao.ok, dasDuas.length, Number(dasDuas[0].valor), Number(dasDuas[1].valor), dasDuas[0].status], [true, 2, terco, resto, "QUITADA"]);
    conferir("pagamento: condição de uma parcela só com parcela recebida é recusada", (await salvarNoRise(id, { pagamento: { codigo: "123", condicaoNome: "À vista", parcelas: 1 } })).ok, false);
    const datas = await retrato();
    const soForma = await salvarNoRise(id, { pagamento: { codigo: "123", formaPagamento: "Transferência", condicaoNome: "30/60 dias", mesmasParcelas: true } });
    conferir("pagamento: só a forma muda, datas e valores ficam", [soForma.ok, await retrato(), (await lerVenda(id)).pagamento[1].forma], [true, datas, "Transferência"]);

    // MCP: dois passos e o codigo.
    const acesso = { pode: () => true, usuario: "zz-rv" };
    const numeroDoPedido = depois.numero;
    const tenta = async (dados, comAcesso = acesso) => alterarPagamentoDaVenda({ pedido: numeroDoPedido, ...dados }, comAcesso).then((r) => r, (e) => ({ recusado: e.message }));
    const previa = await tenta({ forma: "PIX" });
    conferir("MCP: a prévia não grava nem revela o código", [previa.vaiFicar?.forma, /123/.test(JSON.stringify(previa.falta ?? "")), (await lerVenda(id)).pagamento[1].forma], ["PIX", false, "Transferência"]);
    conferir("MCP: sem código e sem acesso recusa", [/Código/.test((await tenta({ forma: "PIX", confirmo: true })).recusado ?? ""), Boolean((await tenta({ forma: "PIX", confirmo: true, codigo: "123" }, { ...acesso, pode: () => false })).recusado)], [true, true]);
    conferir("MCP: grava com o código e desfaz", [(await tenta({ forma: "PIX", confirmo: true, codigo: "123" })).gravado, (await lerVenda(id)).pagamento[1].forma, (await tenta({ desfazer: true, confirmo: true, codigo: "123" })).gravado, (await lerVenda(id)).pagamento[1].forma], [true, "PIX", true, "Transferência"]);

    // Nota cancelada: a venda volta a ser editavel e abre com o pagamento combinado; o Salvar o leva ao Bling.
    await comNota({ numero: "77", status: "cancelada" });
    const { vendaEditavelParaATela, abrirEdicao: abrir, salvarEdicaoNoBling: salvar, desfazerEdicao: desfazer } = await import("../src/lib/pedidos/rascunho/editar.js");
    const combinada = await lerVenda(id);
    const aberta = await vendaEditavelParaATela(combinada, { bling: falsoPg });
    conferir("nota cancelada: a venda abre com o pagamento combinado", [aberta.ok, aberta.rascunho?.parcelasManuais?.length, aberta.rascunho?.parcelasManuais?.map((p) => Number(p.valor))], [true, 2, [terco, resto]]);
    const edicao = await abrir(id, { quem: "zz-rv", bling: falsoPg, nova: true });
    const levado = await salvar(edicao.numero, { bling: falsoPg });
    const put = falsoPg.chamadas.filter((c) => c.metodo === "PUT").at(-1);
    conferir("nota cancelada: o Salvar leva as parcelas ao Bling e o combinado sai", [levado.ok, levado.erro ?? null, put?.corpo?.parcelas?.map((p) => Number(p.valor)), (await lerVenda(id)).pagamentoAlterado, (await contas()).map((c) => Number(c.valor))], [true, null, [terco, resto], null, [terco, resto]]);
    const voltou = await desfazer(edicao.numero, { bling: falsoPg });
    conferir("nota cancelada: desfazer o Salvar traz o combinado de volta", [voltou.ok, voltou.erro ?? null, Boolean((await lerVenda(id)).pagamentoAlterado)], [true, null, true]);

    for (const conta of await contas()) if (conta.baixas.length) await marcarParcela(id, conta.id, false, { quem: "zz-rv" });
    await prisma.pedidoDeVenda.update({ where: { id }, data: { extrasDoRise: Prisma.DbNull } });
    await prisma.rascunhoDeVenda.deleteMany({ where: { numero: edicao.numero } });
    await reler();
    for (const conta of recebidasAntes) {
      const atual = (await contas()).find((c) => c.parcela === conta.parcela);
      await prisma.baixaDeConta.updateMany({ where: { id: { in: conta.baixas.map((x) => x.id) } }, data: { desfeitaEm: null, contaId: atual.id } });
      await prisma.contaFinanceira.update({ where: { id: atual.id }, data: { valorBaixado: conta.valorBaixado, status: conta.status, quitadaEm: conta.quitadaEm } });
    }
    await comNota(nfDeAntes ?? Prisma.DbNull);
  }

  // -------------------------------------------------------------------------
  console.log("\nFrete alterado depois da nota (27/12/2026)");
  {
    const { salvarNoRise, desfazerNoRise } = await import("../src/lib/pedidos/salvarNoRise.js");
    const { lerPedidoDeVenda: lerVenda } = await import("../src/lib/pedidos/banco.js");
    const { alterarFreteDaVenda } = await import("../src/lib/mcp/pedidosDeVendaEscrita.js");
    const { conteudoDaVenda: conteudoDoPdf } = await import("../src/lib/pedidos/documento.js");
    const { lerDadosDaEmpresa: empresa } = await import("../src/lib/compras/empresa.js");
    const { comoVaiSugerido } = await import("../src/lib/conferencia/passos.js");
    const { envioDaFolha } = await import("../src/lib/pedidos/folha/dados.js");
    const { projetarPedido } = await import("../src/lib/pedidos/projecao.js");
    const { vendaEditavelParaATela, abrirEdicao: abrir, salvarEdicaoNoBling: salvar, desfazerEdicao: desfazer } = await import("../src/lib/pedidos/rascunho/editar.js");
    const id = vendaDoBling.id;
    const guardado = await prisma.pedidoDeVenda.findUnique({ where: { id }, select: { nf: true, extrasDoRise: true } });
    const comNota = (nf = { numero: "78", status: "autorizada" }) => prisma.pedidoDeVenda.update({ where: { id }, data: { nf: nf ?? Prisma.DbNull } });
    const noBling = (frete) => ({ ...pedidoNoBling(), transporte: { ...pedidoNoBling().transporte, frete, contato: { id: 5, nome: "JADLOG" } } });
    let falsoFr = falsoDaEdicao({ pedidosDeVenda: [noBling(15)] });
    const reler = async () => {
      await aplicarPedidoLido(await lerPedidoDaOrigem("BLING", String(ID), { bling: falsoFr }));
      await comNota();
    };
    const crua = () => prisma.pedidoDeVenda.findUnique({ where: { id }, include: { itens: true } });
    const doFrete = async () => {
      const lida = await lerVenda(id);
      return [lida.freteDoRise?.porConta ?? null, lida.envio?.transportadora ?? null, lida.freteCobrado];
    };
    const cotacao = { cotadoEm: "2026-12-27T12:00:00.000Z", provedor: "MELHOR_ENVIO", servicoId: "3", servicoNome: ".Package", transportadora: "Jadlog", prazoDias: 4, preco: 20, valorCobrado: 22, cepDestino: "95000-000", caixaNome: "CX 16x11x3", pesoKg: 0.2 };
    const fob = { porConta: "FOB", transportadora: "ZZ Cargas", cotacao: null, codigo: "123" };

    await reler();
    const inicio = await doFrete();
    conferir("frete: a venda de teste cobra frete", inicio[2] > 0, true);
    const recusas = [];
    for (const frete of [{ ...fob, codigo: "124" }, { ...fob, codigo: undefined }, { ...fob, porConta: "XYZ" }, { ...fob, porConta: "toString" }, { ...fob, porConta: "GRATIS" }, { ...fob, porConta: "RETIRA" }, { ...fob, porConta: "A_COMBINAR" }, { ...fob, transportadora: "Z".repeat(121) }, { ...fob, cotacao: { valorCobrado: 1, estranho: 1 } }]) recusas.push((await salvarNoRise(id, { frete })).ok);
    conferir("frete: código errado ou ausente, tipo inválido, tipo que zera o cobrado, nome longo e simulação inválida são recusados", [recusas, await doFrete()], [recusas.map(() => false), inicio]);
    conferir("frete: venda de canal recusada", (await salvarNoRise(venda.id, { frete: fob })).ok, false);
    await comNota(null);
    conferir("frete: venda ainda editável recusada (muda no próprio cartão)", (await salvarNoRise(id, { frete: fob })).ok, false);
    await comNota();

    const salvo = await salvarNoRise(id, { frete: fob }, { quem: "zz-rv" });
    conferir("frete: tipo e transportadora mudam, o valor não", [salvo.ok, await doFrete()], [true, ["FOB", "ZZ Cargas", inicio[2]]]);
    await reler();
    conferir("frete: a releitura do Bling não desfaz e nada foi escrito lá", [await doFrete(), falsoFr.chamadas.filter((c) => c.metodo !== "GET").length], [["FOB", "ZZ Cargas", inicio[2]], 0]);
    conferir("frete: PDF e folha de separação com a transportadora nova", [JSON.stringify(conteudoDoPdf(await lerVenda(id), await empresa())).includes("ZZ Cargas"), envioDaFolha(await crua())], [true, "ZZ Cargas"]);
    conferir("frete: o Salvar da garantia não o apaga", [(await salvarNoRise(id, { garantia: "ZZ 1 ano" })).ok, await doFrete()], [true, ["FOB", "ZZ Cargas", inicio[2]]]);

    // Segunda alteracao, com a simulacao: o Desfazer volta so uma.
    const segunda = await salvarNoRise(id, { frete: { porConta: "CIF", transportadora: "Jadlog .Package", cotacao, codigo: "123" } });
    const comSimulacao = await lerVenda(id);
    conferir("frete: a simulação separa transportadora e serviço e não muda o valor", [segunda.ok, segunda.erro ?? null, comSimulacao.envio.transportadora, comSimulacao.envio.servico, comSimulacao.freteDoRise.cotacao?.valorCobrado, comSimulacao.freteCobrado], [true, null, "Jadlog", ".Package", 22, inicio[2]]);
    conferir("frete: sem dado pessoal o CEP não vai ao navegador", JSON.stringify(projetarPedido(comSimulacao, (dado) => dado !== "dado.pessoalDoCliente")).includes("95000-000"), false);
    conferir("frete: Desfazer volta à alteração de antes", [(await desfazerNoRise(id, segunda.anterior)).ok, await doFrete()], [true, ["FOB", "ZZ Cargas", inicio[2]]]);
    conferir("frete: desfazer de novo a mesma é recusado", (await desfazerNoRise(id, segunda.anterior)).ok, false);

    // Frete e pagamento no mesmo Salvar: um recusado devolve o outro. So a forma muda: a venda tem parcela recebida.
    const lidaAgora = await lerVenda(id);
    const pagamento = { codigo: "123", formaPagamento: "Transferência", condicaoNome: null, mesmasParcelas: true };
    const juntos = await salvarNoRise(id, { frete: { ...fob, transportadora: "ZZ Junta" }, pagamento });
    conferir("frete + pagamento: os dois gravam", [juntos.ok, juntos.erro ?? null, (await doFrete())[1], Boolean((await lerVenda(id)).pagamentoAlterado)], [true, null, "ZZ Junta", true]);
    conferir("frete + pagamento: o Desfazer volta os dois", [(await desfazerNoRise(id, juntos.anterior)).ok, (await doFrete())[1], (await lerVenda(id)).pagamentoAlterado], [true, "ZZ Cargas", null]);
    conferir("frete + pagamento: pagamento recusado devolve o frete", [(await salvarNoRise(id, { frete: { ...fob, transportadora: "ZZ Junta" }, pagamento: { ...pagamento, codigo: "9" } })).ok, (await doFrete())[1]], [false, "ZZ Cargas"]);

    // MCP: dois passos e o codigo.
    const acesso = { pode: () => true, usuario: "zz-rv" };
    const tenta = async (dados, comAcesso = acesso) => alterarFreteDaVenda({ pedido: lidaAgora.numero, ...dados }, comAcesso).then((r) => r, (e) => ({ recusado: e.message }));
    const previa = await tenta({ transportadora: "ZZ MCP" });
    conferir("MCP frete: a prévia não grava nem revela o código", [previa.vaiFicar?.transportadora, /123/.test(JSON.stringify(previa.falta ?? "")), (await doFrete())[1]], ["ZZ MCP", false, "ZZ Cargas"]);
    conferir("MCP frete: sem código, sem acesso, tipo que zera e nada informado recusam", [/Código/.test((await tenta({ transportadora: "ZZ MCP", confirmo: true })).recusado ?? ""), Boolean((await tenta({ transportadora: "ZZ MCP", confirmo: true, codigo: "123" }, { ...acesso, pode: () => false })).recusado), Boolean((await tenta({ porConta: "GRATIS" })).recusado), Boolean((await tenta({})).recusado)], [true, true, true, true]);
    conferir("MCP frete: grava com o código e desfaz", [(await tenta({ transportadora: "ZZ MCP", confirmo: true, codigo: "123" })).gravado, (await doFrete())[1], (await tenta({ desfazer: true, confirmo: true, codigo: "123" })).gravado, (await doFrete())[1]], [true, "ZZ MCP", true, "ZZ Cargas"]);

    // Sem frete cobrado, todo tipo vale; o cliente que retira muda a sugestao da conferencia.
    // O total fica em 80 (o preco do item cobre o frete): as parcelas do pedido continuam fechando com ele.
    const semFrete = noBling(0);
    semFrete.itens[0].valor = 13.75;
    falsoFr = falsoDaEdicao({ pedidosDeVenda: [{ ...semFrete, totalProdutos: 82 }] });
    await reler();
    const retira = await salvarNoRise(id, { frete: { porConta: "RETIRA", transportadora: "ZZ Ignorada", cotacao, codigo: "123" } });
    conferir("frete: Cliente retira sem transportadora, na conferência e na folha", [retira.ok, await doFrete(), comoVaiSugerido(await crua()), envioDaFolha(await crua())], [true, ["RETIRA", null, 0], "RETIRADA", "Cliente retira"]);
    await salvarNoRise(id, { frete: { ...fob, porConta: "GRATIS" } });

    // Nota cancelada: a venda volta a ser editavel e abre com o frete combinado; o Salvar o leva ao Bling.
    await comNota({ numero: "78", status: "cancelada" });
    const aberta = await vendaEditavelParaATela(await lerVenda(id), { bling: falsoFr });
    conferir("frete, nota cancelada: a venda abre com o combinado", [aberta.ok, aberta.rascunho?.fretePorConta, aberta.rascunho?.transportadoraNome], [true, "GRATIS", "ZZ Cargas"]);
    const edicaoDoFrete = await abrir(id, { quem: "zz-rv", bling: falsoFr, nova: true });
    const levado = await salvar(edicaoDoFrete.numero, { bling: falsoFr });
    const put = falsoFr.chamadas.filter((c) => c.metodo === "PUT").at(-1);
    conferir("frete, nota cancelada: o Salvar leva a transportadora ao Bling e o combinado sai", [levado.ok, levado.erro ?? null, put?.corpo?.transporte?.contato?.nome, (await lerVenda(id)).freteAlterado], [true, null, "ZZ Cargas", null]);
    const voltou = await desfazer(edicaoDoFrete.numero, { bling: falsoFr });
    conferir("frete, nota cancelada: desfazer o Salvar traz o combinado de volta", [voltou.ok, voltou.erro ?? null, Boolean((await lerVenda(id)).freteAlterado), (await doFrete()).slice(0, 2)], [true, null, true, ["GRATIS", "ZZ Cargas"]]);

    await prisma.rascunhoDeVenda.deleteMany({ where: { numero: edicaoDoFrete.numero } });
    await prisma.pedidoDeVenda.update({ where: { id }, data: { extrasDoRise: guardado.extrasDoRise ?? Prisma.DbNull } });
    falsoFr = falsoDaEdicao();
    await reler();
    await comNota(guardado.nf ?? Prisma.DbNull);
  }

  // -------------------------------------------------------------------------
  console.log("\nPDF do pedido de venda, filas de nota e etiqueta e Excluir venda (24/12/2026)");
  const { conteudoDaVenda, pdfDaVenda } = await import("../src/lib/pedidos/documento.js");
  const { lerPedidoDeVenda } = await import("../src/lib/pedidos/banco.js");
  const { lerDadosDaEmpresa } = await import("../src/lib/compras/empresa.js");
  const paraOPdf = await lerPedidoDeVenda(vendaDoBling.id);
  const conteudo = conteudoDaVenda(paraOPdf, await lerDadosDaEmpresa());
  conferir("documento: título, número da venda e a OC na faixa", [conteudo.cabecalho, conteudo.quadro.some((l) => String(l[1] ?? l.valor ?? "").includes(String(paraOPdf.numeroDaVenda))), JSON.stringify(conteudo.faixa).includes("OC do cliente")], ["PEDIDO DE VENDA", true, true]);
  conferir("documento: nunca custo, lucro nem observações internas", /custo|lucro|Interna/i.test(JSON.stringify(conteudo)), false);
  const pdf = await pdfDaVenda(paraOPdf);
  conferir("PDF do pedido de venda sai", Buffer.from(pdf.bytes).subarray(0, 4).toString("latin1"), "%PDF");

  const lote = await import("../src/lib/pedidos/lote.js");
  const conferida = { situacao: "CONCLUIDA", embalagemId: "e1", comoVai: "TRANSPORTADORA" };
  conferir("fila de notas: quem fica de fora e quem entra", [
    lote.motivoForaDasNotas({ origem: "BLING", status: "CANCELADO" }),
    /Já tem a nota fiscal 12/.test(lote.motivoForaDasNotas({ origem: "BLING", status: "PAGO", nf: { status: "autorizada", numero: "12" } })),
    /não conferida/.test(lote.motivoForaDasNotas({ origem: "MERCADO_LIVRE", status: "PAGO" })),
    /Loja Integrada/.test(lote.motivoForaDasNotas({ origem: "LOJA_INTEGRADA", status: "PAGO" })),
    /não conferida/.test(lote.motivoForaDasNotas({ origem: "BLING", status: "PAGO" })),
    /Sem embalagem/.test(lote.motivoForaDasNotas({ origem: "BLING", status: "PAGO", conferencia: { situacao: "CONCLUIDA" } })),
    lote.motivoForaDasNotas({ origem: "BLING", status: "PAGO", nf: { status: "cancelada", numero: "12" }, conferencia: conferida }),
  ], ["Venda cancelada.", true, true, true, true, true, null]);
  const comNotaOk = { origem: "BLING", status: "PAGO", nf: { status: "autorizada", numero: "12" }, conferencia: conferida };
  conferir("fila de etiquetas: quem fica de fora e quem entra", [
    /Só serviço/.test(lote.motivoForaDasEtiquetas({ ...comNotaOk, soServico: true })),
    /não se compra/.test(lote.motivoForaDasEtiquetas({ ...comNotaOk, origem: "MERCADO_LIVRE" })),
    lote.motivoForaDasEtiquetas(comNotaOk, { status: "A_POSTAR" }),
    /Cliente retira/.test(lote.motivoForaDasEtiquetas({ ...comNotaOk, conferencia: { ...conferida, comoVai: "RETIRADA" } })),
    /Sem nota fiscal/.test(lote.motivoForaDasEtiquetas({ ...comNotaOk, nf: null })),
    lote.motivoForaDasEtiquetas(comNotaOk, { status: "RASCUNHO" }),
  ], [true, true, "Já tem etiqueta.", true, true, null]);

  const { motivoParaNaoExcluir } = await import("../src/lib/pedidos/excluirRegras.js");
  conferir("excluir: venda de canal, com nota, conferida; nota cancelada libera", [
    motivoParaNaoExcluir({ origem: "MERCADO_LIVRE", canal: "MERCADO_LIVRE" }),
    /Loja Integrada/.test(motivoParaNaoExcluir({ origem: "BLING", canal: "LOJA_INTEGRADA" })),
    /nota fiscal/.test(motivoParaNaoExcluir({ origem: "BLING", canal: "BLING", nf: { numero: "9", status: "autorizada" } })),
    /conferida/.test(motivoParaNaoExcluir({ origem: "BLING", canal: "BLING", conferida: true })),
    motivoParaNaoExcluir({ origem: "BLING", canal: "BLING", nf: { numero: "9", status: "cancelada" } }),
  ], ["Venda do Mercado Livre não pode ser excluída.", true, true, true, null]);

  const { excluirVenda, conferirExclusaoDaVenda } = await import("../src/lib/pedidos/excluir.js");
  const apagados = (falso) => falso.chamadas.filter((c) => c.metodo === "DELETE").length;
  const existe = async () => Boolean(await prisma.pedidoDeVenda.findUnique({ where: { id: vendaDoBling.id }, select: { id: true } }));
  await prisma.pedidoDeVenda.update({ where: { id: vendaDoBling.id }, data: { nf: { numero: "77", status: "autorizada" } } });
  conferir("excluir com nota autorizada: recusa sem chamar o Bling", [/nota fiscal/.test((await conferirExclusaoDaVenda(vendaDoBling.id)).motivo ?? ""), (await excluirVenda(vendaDoBling.id, { bling: falsoE })).ok, apagados(falsoE)], [true, false, 0]);
  await prisma.pedidoDeVenda.update({ where: { id: vendaDoBling.id }, data: { nf: { numero: "77", status: "cancelada" } } });
  const falsoRecebida = falsoDaEdicao();
  const comRecebimento = await excluirVenda(vendaDoBling.id, { bling: falsoRecebida });
  conferir("excluir com valor recebido: recusa e pede para desfazer, sem chamar o Bling", [/valor recebido/.test(comRecebimento.erro ?? ""), /valor recebido/.test((await conferirExclusaoDaVenda(vendaDoBling.id)).motivo ?? ""), apagados(falsoRecebida), await existe()], [true, true, 0, true]);
  const { desfazerBaixa } = await import("../src/lib/financeiro/baixa.js");
  for (const conta of await contasDaVenda()) for (const baixa of conta.baixas) await desfazerBaixa(baixa.id, "zz-rv");
  const aCancelar = (await contasDaVenda()).map((c) => c.id);
  conferir("excluir: a janela diz quantas contas saem", (await conferirExclusaoDaVenda(vendaDoBling.id)).contas, aCancelar.length);
  await prisma.contaFinanceira.updateMany({ where: { id: { in: aCancelar } }, data: { descricao: "ZZ RV conta" } });
  const falsoTravadoX = falsoDaEdicao({ codigosLiberados: ["OUTRO"] });
  conferir("excluir com a trava por código: recusa, nada sai", [/bloqueada/i.test((await excluirVenda(vendaDoBling.id, { bling: falsoTravadoX })).erro ?? ""), apagados(falsoTravadoX), await existe()], [true, 0, true]);
  const falso500X = falsoDaEdicao({ falhas: [{ metodo: "DELETE", caminho: `/pedidos/vendas/${ID}`, status: 500, mensagem: "Erro interno" }] });
  conferir("Bling recusa a exclusão: a venda continua no Rise", [(await excluirVenda(vendaDoBling.id, { bling: falso500X })).ok, await existe()], [false, true]);
  const falsoX = falsoDaEdicao();
  const excluida = await excluirVenda(vendaDoBling.id, { bling: falsoX });
  conferir("excluir: sai do Bling e do Rise, com os registros de edição", [excluida.ok, apagados(falsoX), await existe(), await prisma.rascunhoDeVenda.count({ where: { editaPedidoId: vendaDoBling.id } })], [true, 1, false, 0]);
  const canceladas = await prisma.contaFinanceira.findMany({ where: { id: { in: aCancelar } } });
  conferir("excluir: as contas sem recebimento saem canceladas, com o motivo", canceladas.map((c) => [c.status, /^Venda \d+ excluída$/.test(c.motivoDoCancelamento ?? ""), c.pedidoId]), aCancelar.map(() => ["CANCELADA", true, null]));
  conferir("excluir de novo: venda não encontrada", (await excluirVenda(vendaDoBling.id, { bling: falsoX })).erro, "Venda não encontrada.");
} catch (erro) {
  falhas++;
  console.error("\nERRO NO TESTE:", erro);
} finally {
  if (manter) {
    console.log("\n--manter: os dados ZZ-RV-* ficaram no banco.");
  } else {
    await limpar();
  }
  await prisma.$disconnect();
}

console.log(falhas ? `\n${falhas} falha(s).` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
