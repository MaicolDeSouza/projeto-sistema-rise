import { clienteBling } from "@/lib/blingSync/cliente";
import { prisma } from "@/lib/db";

import { fornecedorDoAliExpress } from "./fornecedor";
import { totaisDoPedido } from "@/lib/compras/regras";
import { fatorValido } from "@/lib/custoAdicionalRegras";
import { garantirPadraoDoUnico } from "@/lib/fornecedorPadraoBanco";

import { anuncioDoLink, codigoDoVinculo, custoPorPeca, decidirCasamento, precoMedioPonderado, precoNoRise, quantidadeNoRise } from "./regras";
import { entradaNoVirtual, saidaDoVirtual } from "./virtual";

/**
 * O casamento de uma linha do AliExpress (anuncio + opcao) com um produto do Rise (spec 2026-10-28, §6.3). A ordem:
 * 1. o vinculo do fornecedor do AliExpress com `codigo` = "anuncio:opcao" (o que o dono ja escolheu antes);
 * 2. o link do anuncio num vinculo de qualquer fornecedor ou no fornecedor em rascunho do Bling (`fornecedorRascunho`,
 *    onde o dono guarda o link do AliExpress: 503 produtos no banco do PC em 28/10/2026), se der UM produto so;
 * 3. senao a linha fica pendente ("!"), e o dono escolhe produto e fator na tela (`casarManual`).
 *
 * O deposito Virtual do Bling NUNCA e chamado dentro da transacao: quem chama manda depois do commit, para a recusa do
 * Bling nao desfazer o casamento (a linha fica com `virtualErro` e o "Reenviar ao Virtual").
 */

const ERRO_COM_ESTOQUE = "Já há estoque lançado deste item: não dá para trocar.";
const FECHADOS = ["FINALIZADO", "CANCELADO"];

/** As origens importadas que usam estas tabelas (o Mercado Livre desde 11/11/2026). */
export const ORIGENS_IMPORTADAS = ["ALIEXPRESS", "MERCADO_LIVRE"];

/** O nome do canal no texto do Bling e da tela. */
export const nomeDoCanal = (origem) => (origem === "MERCADO_LIVRE" ? "Mercado Livre" : "AliExpress");

/**
 * Os candidatos de uma compra do Mercado Livre pelo anuncio (MLB): o mesmo MLB no link, no codigo ou na descricao de um
 * vinculo de qualquer fornecedor, ou no fornecedor em rascunho do Bling. O link do anuncio escreve "MLB-123..." e a API
 * "MLB123..."; os dois contam. A variacao nao vem no link: candidato sem variacao.
 */
async function candidatosDoML(tx, mlb) {
  const numero = String(mlb ?? "").replace(/^MLB-?/i, "");
  if (!/^\d{6,}$/.test(numero)) return [];
  const formas = [`MLB${numero}`, `MLB-${numero}`];
  // O numero inteiro: MLB123 nao pode casar dentro de MLB1234.
  const casa = (texto) => formas.some((forma) => new RegExp(`${forma}(?![0-9])`, "i").test(String(texto ?? "")));
  const candidatos = [];
  const vinculos = await tx.produtoFornecedor.findMany({
    where: { OR: formas.flatMap((forma) => [{ link: { contains: forma, mode: "insensitive" } }, { descricao: { contains: forma, mode: "insensitive" } }, { codigo: { contains: forma, mode: "insensitive" } }]) },
    select: { produtoId: true, link: true, descricao: true, codigo: true },
  });
  for (const linha of vinculos) if (casa(linha.link) || casa(linha.descricao) || casa(linha.codigo)) candidatos.push({ produtoId: linha.produtoId, origem: "vinculo", skuId: null });
  const rascunhos = await tx.produto.findMany({
    where: { OR: formas.map((forma) => ({ fornecedorRascunho: { path: ["descricao"], string_contains: forma } })) },
    select: { id: true, fornecedorRascunho: true },
  });
  for (const produto of rascunhos) if (casa(produto.fornecedorRascunho?.descricao)) candidatos.push({ produtoId: produto.id, origem: "rascunho", skuId: null });
  return candidatos;
}

/**
 * Os produtos candidatos a uma linha (regras 1 e 2). `fornecedorId` e `origem` sao os do pedido: a regra 1 procura o
 * vinculo do fornecedor do PEDIDO (o "Ali" ou o "ML"), e a regra 2 le o link do canal dele.
 */
export async function candidatosDaLinha(tx, { productId, skuId }, { fornecedorId = null, origem = "ALIEXPRESS" } = {}) {
  const fornecedor = fornecedorId ? { id: fornecedorId } : await fornecedorDoAliExpress(tx);
  const vinculo = fornecedor
    ? await tx.produtoFornecedor.findFirst({
        where: { fornecedorId: fornecedor.id, codigo: codigoDoVinculo(productId, skuId) },
        orderBy: { criadoEm: "asc" },
        select: { id: true, produtoId: true, fator: true },
      })
    : null;
  if (vinculo) return { vinculo, candidatos: [] };
  if (origem === "MERCADO_LIVRE") return { vinculo: null, candidatos: await candidatosDoML(tx, productId) };

  const trecho = `/item/${productId}.`;
  const candidatos = [];
  const vinculos = await tx.produtoFornecedor.findMany({
    where: { OR: [{ link: { contains: trecho } }, { descricao: { contains: trecho } }] },
    select: { produtoId: true, link: true, descricao: true },
  });
  for (const linha of vinculos) {
    const anuncio = anuncioDoLink(linha.link?.includes(trecho) ? linha.link : linha.descricao);
    if (anuncio?.productId === String(productId)) candidatos.push({ produtoId: linha.produtoId, origem: "vinculo", skuId: anuncio.skuId });
  }
  const rascunhos = await tx.produto.findMany({
    where: { fornecedorRascunho: { path: ["descricao"], string_contains: trecho } },
    select: { id: true, fornecedorRascunho: true },
  });
  for (const produto of rascunhos) {
    const anuncio = anuncioDoLink(produto.fornecedorRascunho?.descricao);
    if (anuncio?.productId === String(productId)) candidatos.push({ produtoId: produto.id, origem: "rascunho", skuId: anuncio.skuId });
  }
  return { vinculo: null, candidatos };
}

/** Quantidade e preco no Rise de cada linha ja casada com o item (para o preco medio). */
async function linhasDoItem(tx, itemId) {
  const linhas = await tx.linhaAliExpress.findMany({ where: { itemId }, select: { id: true, quantidadeComprada: true, precoComprado: true, fator: true } });
  return linhas.map((linha) => ({ id: linha.id, quantidade: quantidadeNoRise(linha.quantidadeComprada, linha.fator), preco: precoNoRise(linha.precoComprado, linha.fator) }));
}

/** Regrava quantidade e preco medio do item a partir das linhas; sem linhas, apaga o item. */
async function recalcularItem(tx, itemId) {
  const linhas = await linhasDoItem(tx, itemId);
  if (linhas.length === 0) {
    await tx.itemDoPedidoDeCompra.delete({ where: { id: itemId } });
    return null;
  }
  return tx.itemDoPedidoDeCompra.update({
    where: { id: itemId },
    data: { quantidade: linhas.reduce((soma, linha) => soma + linha.quantidade, 0), precoUnitario: precoMedioPonderado(linhas) },
  });
}

/**
 * O vinculo do fornecedor do AliExpress para (produto, anuncio:opcao), criado ou atualizado. O mesmo codigo em OUTRO
 * produto perde o codigo (a escolha nova vence; o vinculo antigo fica, com custo e observacao). O custo so vai para o
 * vinculo novo quando nenhum vinculo do produto tem custo: nunca sobrescreve custo que existe.
 */
async function gravarVinculo(tx, { aliId, produtoId, codigo, linha, fator, preco, escolhaDoDono }) {
  if (escolhaDoDono) {
    await tx.produtoFornecedor.updateMany({ where: { fornecedorId: aliId, codigo, NOT: { produtoId } }, data: { codigo: null } });
  }
  // A Obs do vinculo recebe a opcao comprada (pedido do dono em 29/10/2026: "Color: 50pcs"); a Obs que o dono ja
  // escreveu no vinculo nao e apagada.
  const existente = await tx.produtoFornecedor.findFirst({ where: { fornecedorId: aliId, produtoId, codigo }, select: { id: true, observacao: true } });
  if (existente) {
    await tx.produtoFornecedor.update({
      where: { id: existente.id },
      data: { fator, ...(linha.urlDoItem ? { link: linha.urlDoItem } : {}), ...(linha.opcao && !existente.observacao ? { observacao: linha.opcao } : {}) },
    });
    return existente.id;
  }
  const criado = await tx.produtoFornecedor.create({
    data: {
      produtoId,
      fornecedorId: aliId,
      codigo,
      link: linha.urlDoItem,
      descricao: linha.titulo,
      observacao: linha.opcao,
      fator,
    },
    select: { id: true },
  });
  // O unico fornecedor do produto e sempre o padrao (pedido do dono em 08/11/2026).
  await garantirPadraoDoUnico(produtoId, tx);
  return criado.id;
}

/**
 * Casa uma linha (sem chamar o Bling). `escolha` = `{ produtoId, fator }` do dono; sem ela, as regras 1 e 2. Linha ja
 * casada devolve o item dela (importar duas vezes nao duplica).
 */
export async function casarLinha(tx, linhaId, escolha = null) {
  const linha = await tx.linhaAliExpress.findUnique({
    where: { id: linhaId },
    include: { pedidoAliExpress: { include: { pedido: { select: { id: true, origem: true, fornecedorId: true, fornecedor: { select: { prazoEntregaDias: true } } } } } } },
  });
  if (!linha) return { ok: false, pendente: true, motivo: "sem_produto" };
  if (linha.itemId) return { ok: true, itemId: linha.itemId, produtoId: null, fator: linha.fator, criouItem: false };

  let produtoId;
  let fator = 1;
  if (escolha) {
    produtoId = escolha.produtoId;
    fator = escolha.fator;
  } else {
    const { vinculo, candidatos } = await candidatosDaLinha(tx, linha, { fornecedorId: linha.pedidoAliExpress.pedido.fornecedorId, origem: linha.pedidoAliExpress.pedido.origem });
    if (vinculo) {
      produtoId = vinculo.produtoId;
      fator = vinculo.fator ?? 1;
    } else {
      const decisao = decidirCasamento(candidatos, linha.skuId);
      if (!decisao) return { ok: false, pendente: true, motivo: "sem_produto" };
      if (decisao.ambiguo) return { ok: false, pendente: true, motivo: "ambiguo", produtos: decisao.ambiguo };
      produtoId = decisao.produtoId;
    }
  }

  const produto = await tx.produto.findUnique({ where: { id: String(produtoId ?? "") }, select: { id: true, tipo: true } });
  if (!produto) return { ok: false, pendente: true, motivo: "sem_produto" };
  if (produto.tipo === "COMPOSICAO") return { ok: false, pendente: true, motivo: "kit" };

  const pedido = linha.pedidoAliExpress.pedido;
  const quantidade = quantidadeNoRise(linha.quantidadeComprada, fator);
  const preco = precoNoRise(linha.precoComprado, fator);
  const codigo = codigoDoVinculo(linha.productId, linha.skuId);
  const vinculoId = await gravarVinculo(tx, { aliId: pedido.fornecedorId, produtoId: produto.id, codigo, linha, fator, preco, escolhaDoDono: Boolean(escolha) });

  // A linha entra no item ANTES do recalculo: o item soma as linhas que apontam para ele.
  let item = await tx.itemDoPedidoDeCompra.findUnique({ where: { pedidoId_produtoId: { pedidoId: pedido.id, produtoId: produto.id } }, select: { id: true } });
  const criouItem = !item;
  if (!item) {
    const maior = await tx.itemDoPedidoDeCompra.aggregate({ where: { pedidoId: pedido.id }, _max: { ordem: true } });
    item = await tx.itemDoPedidoDeCompra.create({
      data: {
        pedidoId: pedido.id,
        produtoId: produto.id,
        vinculoId,
        nomeNoFornecedor: linha.titulo,
        codigoNoFornecedor: codigo,
        link: linha.urlDoItem,
        quantidade,
        precoUnitario: preco,
        ipiPercentual: 0,
        prazoDias: pedido.fornecedor?.prazoEntregaDias ?? null,
        ordem: (maior._max.ordem ?? -1) + 1,
      },
      select: { id: true },
    });
  }
  await tx.linhaAliExpress.update({ where: { id: linha.id }, data: { itemId: item.id, fator } });
  if (!criouItem) await recalcularItem(tx, item.id);
  await atualizarCustoDosVinculos(tx, pedido.id);
  return { ok: true, itemId: item.id, produtoId: produto.id, fator, criouItem };
}

/** Os dados para o Virtual de uma linha casada (sku e blingId do produto, quantidade no Rise). */
async function dadosDoVirtual(tx, linhaId) {
  const linha = await tx.linhaAliExpress.findUnique({
    where: { id: linhaId },
    include: { item: { select: { produto: { select: { sku: true, blingId: true } } } }, pedidoAliExpress: { select: { externoId: true, pedido: { select: { origem: true } } } } },
  });
  if (!linha?.item) return null;
  return {
    linha,
    sku: linha.item.produto.sku,
    blingId: linha.item.produto.blingId,
    quantidade: quantidadeNoRise(linha.quantidadeComprada, linha.fator),
    observacao: `${nomeDoCanal(linha.pedidoAliExpress.pedido?.origem)} ${linha.pedidoAliExpress.externoId}`,
  };
}

/** Manda ao Virtual a entrada de uma linha casada que ainda nao entrou. Grava o resultado na linha. */
export async function entradaDaLinhaNoVirtual(linhaId, { cliente = clienteBling() } = {}) {
  const dados = await dadosDoVirtual(prisma, linhaId);
  if (!dados || dados.linha.virtualLancadoEm) return { ok: true, enviado: false };
  const resultado = await entradaNoVirtual(dados, { cliente });
  await prisma.linhaAliExpress.update({
    where: { id: linhaId },
    data: resultado.ok ? { virtualQuantidade: dados.quantidade, virtualLancadoEm: new Date(), virtualErro: null } : { virtualErro: resultado.erro },
  });
  return { ...resultado, enviado: resultado.ok };
}

/** Tira do Virtual o que a linha tinha posto (cancelamento, troca de produto). `dados` capturados antes da mudanca. */
export async function saidaDaLinhaDoVirtual(linhaId, dados, { cliente = clienteBling() } = {}) {
  if (!dados?.quantidade) return { ok: true };
  const resultado = await saidaDoVirtual(dados, { cliente });
  await prisma.linhaAliExpress.updateMany({
    where: { id: linhaId },
    data: resultado.ok ? { virtualQuantidade: 0, virtualLancadoEm: null, virtualErro: null } : { virtualErro: resultado.erro },
  });
  return resultado;
}

/** O que a linha pos no Virtual (para tirar depois), ou null. */
export async function oQueEstaNoVirtual(tx, linhaId) {
  const dados = await dadosDoVirtual(tx, linhaId);
  if (!dados?.linha.virtualLancadoEm || !dados.linha.virtualQuantidade) return null;
  return { ...dados, quantidade: dados.linha.virtualQuantidade, observacao: `${dados.observacao} · troca` };
}

/** Tira a linha do item dela (dentro da transacao). Recusa com estoque ja lancado. */
async function soltarLinha(tx, linha) {
  if (!linha.itemId) return { ok: true };
  const item = await tx.itemDoPedidoDeCompra.findUnique({ where: { id: linha.itemId }, select: { quantidadeLancada: true } });
  if (item?.quantidadeLancada > 0) return { ok: false, erro: ERRO_COM_ESTOQUE };
  await tx.linhaAliExpress.update({ where: { id: linha.id }, data: { itemId: null } });
  if (item) await recalcularItem(tx, linha.itemId);
  return { ok: true };
}

async function linhaParaMudar(tx, linhaId) {
  const linha = await tx.linhaAliExpress.findUnique({
    where: { id: String(linhaId ?? "") },
    include: { pedidoAliExpress: { select: { pedido: { select: { status: true, origem: true } } } } },
  });
  if (!linha) return { erro: "Item do AliExpress não encontrado." };
  if (FECHADOS.includes(linha.pedidoAliExpress.pedido.status)) return { erro: "Pedido fechado: não muda." };
  return { linha };
}

/**
 * As outras linhas do MESMO anuncio e opcao no pedido, no mesmo estado (sem produto, ou no mesmo item). A compra do ML
 * dividida em pacotes traz uma linha por pacote (26/12/2026): a escolha do dono vale para todas de uma vez.
 * No AliExpress cada linha continua por si.
 */
async function linhasIrmas(tx, linha) {
  if (linha.pedidoAliExpress.pedido.origem !== "MERCADO_LIVRE") return [linha];
  const outras = await tx.linhaAliExpress.findMany({
    where: { pedidoAliExpressId: linha.pedidoAliExpressId, productId: linha.productId, skuId: linha.skuId, itemId: linha.itemId, NOT: { id: linha.id } },
    orderBy: { externoLinhaId: "asc" },
  });
  return [linha, ...outras];
}

/** "Casar" da tela: o dono escolhe o produto e o fator. Troca o casamento anterior (sem estoque lancado). */
export async function casarManual(linhaId, produtoId, fator, { cliente = clienteBling() } = {}) {
  const fatorNumero = Number(fator);
  if (!Number.isInteger(fatorNumero) || fatorNumero < 1 || fatorNumero > 100000) return { ok: false, erro: "Fator: número inteiro de 1 a 100000." };
  let antigos = [];
  let linhas = [];
  let resultado;
  try {
    resultado = await prisma.$transaction(async (tx) => {
      const { linha, erro } = await linhaParaMudar(tx, linhaId);
      if (erro) return { ok: false, erro };
      linhas = await linhasIrmas(tx, linha);
      for (const uma of linhas) {
        const dados = await oQueEstaNoVirtual(tx, uma.id);
        if (dados) antigos.push({ linhaId: uma.id, dados });
      }
      for (const uma of linhas) {
        const solta = await soltarLinha(tx, uma);
        if (!solta.ok) return solta;
      }
      let primeiro = null;
      for (const uma of linhas) {
        const casado = await casarLinha(tx, uma.id, { produtoId, fator: fatorNumero });
        if (!casado.ok) {
          // Desfaz o que a transacao ja fez (o item antigo solto) e devolve o motivo.
          throw Object.assign(new Error(casado.motivo === "kit" ? "Kit não recebe compra: escolha uma peça." : "Produto não encontrado."), { recusa: true });
        }
        primeiro ??= casado;
      }
      return primeiro;
    });
  } catch (erro) {
    if (erro?.recusa) return { ok: false, erro: erro.message };
    throw erro;
  }
  if (!resultado.ok) return resultado;
  // Depois do commit: tira do Virtual o que estava no produto antigo e poe no novo.
  for (const { linhaId: id, dados } of antigos) await saidaDaLinhaDoVirtual(id, dados, { cliente });
  let virtual = null;
  for (const uma of linhas) {
    const entrada = await entradaDaLinhaNoVirtual(uma.id, { cliente });
    // A recusa de uma linha e a que a tela precisa mostrar.
    if (!virtual || (virtual.ok && !entrada.ok)) virtual = entrada;
  }
  return { ok: true, itemId: resultado.itemId, virtual };
}

/** "Trocar produto": a linha volta a pendente e sai do Virtual. Recusa com estoque lancado. */
export async function desfazerCasamento(linhaId, { cliente = clienteBling() } = {}) {
  const antigos = [];
  const resultado = await prisma.$transaction(async (tx) => {
    const { linha, erro } = await linhaParaMudar(tx, linhaId);
    if (erro) return { ok: false, erro };
    // Sem item nao ha o que desfazer (e as irmas seriam todas as sem produto).
    if (!linha.itemId) return { ok: true };
    const linhas = await linhasIrmas(tx, linha);
    for (const uma of linhas) {
      const dados = await oQueEstaNoVirtual(tx, uma.id);
      if (dados) antigos.push({ linhaId: uma.id, dados });
    }
    for (const uma of linhas) {
      const solta = await soltarLinha(tx, uma);
      if (!solta.ok) return solta;
    }
    return { ok: true };
  });
  if (!resultado.ok) return resultado;
  for (const { linhaId: id, dados } of antigos) await saidaDaLinhaDoVirtual(id, dados, { cliente });
  return { ok: true };
}

/**
 * A chegada de um item de pedido do AliExpress (Lancar estoque, spec §6.3b): tira do deposito Virtual o que entrou no
 * Fisico (`sentido` "saida"); o Desfazer devolve (`sentido` "entrada"). Nunca mais do que as linhas puseram no Virtual,
 * e o contador de cada linha acompanha (o cancelamento depois tira so o que ainda esta la). Item de pedido do Rise ->
 * null (nada muda). A recusa do Bling fica na linha (`virtualErro`) e nao desfaz o lancamento.
 */
export async function virtualNaChegada(itemId, quantidade, sentido, { cliente = clienteBling() } = {}) {
  const item = await prisma.itemDoPedidoDeCompra.findUnique({
    where: { id: String(itemId ?? "") },
    select: {
      pedido: { select: { origem: true, aliexpress: { select: { externoId: true } } } },
      produto: { select: { sku: true, blingId: true } },
      linhasAliExpress: { orderBy: { quantidadeComprada: "desc" }, select: { id: true, virtualQuantidade: true, virtualLancadoEm: true, quantidadeComprada: true, fator: true } },
    },
  });
  if (!item || !ORIGENS_IMPORTADAS.includes(item.pedido.origem)) return null;
  const linhas = item.linhasAliExpress.filter((linha) => linha.virtualLancadoEm);
  if (linhas.length === 0) return { ok: true, enviado: false };

  // Quanto cabe: na saida, o que ainda esta no Virtual; na entrada, o que ja saiu dele.
  const cabe = (linha) => (sentido === "saida" ? linha.virtualQuantidade : quantidadeNoRise(linha.quantidadeComprada, linha.fator) - linha.virtualQuantidade);
  const total = Math.min(Number(quantidade) || 0, linhas.reduce((soma, linha) => soma + Math.max(0, cabe(linha)), 0));
  if (total <= 0) return { ok: true, enviado: false };

  const dados = { sku: item.produto.sku, blingId: item.produto.blingId, quantidade: total, observacao: `${nomeDoCanal(item.pedido.origem)} ${item.pedido.aliexpress?.externoId ?? ""} · ${sentido === "saida" ? "chegada" : "desfeito"}` };
  const resultado = sentido === "saida" ? await saidaDoVirtual(dados, { cliente }) : await entradaNoVirtual(dados, { cliente });
  if (!resultado.ok) {
    await prisma.linhaAliExpress.update({ where: { id: linhas[0].id }, data: { virtualErro: resultado.erro } });
    return resultado;
  }
  let resta = total;
  for (const linha of linhas) {
    const parte = Math.min(resta, Math.max(0, cabe(linha)));
    if (parte === 0) continue;
    await prisma.linhaAliExpress.update({
      where: { id: linha.id },
      data: { virtualQuantidade: linha.virtualQuantidade + (sentido === "saida" ? -parte : parte), virtualErro: null },
    });
    resta -= parte;
    if (resta === 0) break;
  }
  return { ok: true, enviado: true };
}

/**
 * O custo do vinculo do fornecedor do AliExpress acompanha a compra (pedido do dono em 29/10/2026): total pago / pecas,
 * com frete e imposto (`custoPorPeca`). So o vinculo do proprio fornecedor do pedido muda (outro fornecedor, nunca), e
 * so quando este e o pedido mais recente com aquele vinculo: reler um pedido antigo nao volta o custo para tras.
 * `precoCusto` = custo + adicionais do vinculo (a mesma conta do custo adicional, 24/10/2026).
 */
export async function atualizarCustoDosVinculos(tx, pedidoId) {
  const pedido = await tx.pedidoDeCompra.findUnique({
    where: { id: pedidoId },
    select: {
      origem: true,
      status: true,
      fornecedorId: true,
      frete: true,
      imposto: true,
      descontoTipo: true,
      descontoValor: true,
      itens: { select: { id: true, quantidade: true, precoUnitario: true, vinculoId: true } },
      aliexpress: { select: { dataDoPedido: true, linhas: { select: { quantidadeComprada: true, precoComprado: true } } } },
    },
  });
  if (!pedido || !ORIGENS_IMPORTADAS.includes(pedido.origem) || !pedido.aliexpress || pedido.status === "CANCELADO") return;
  const itens = pedido.itens.map((item) => ({ ...item, precoUnitario: item.precoUnitario === null ? null : Number(item.precoUnitario) }));
  const produtos = pedido.aliexpress.linhas.reduce((soma, linha) => soma + linha.quantidadeComprada * Number(linha.precoComprado), 0);
  const { desconto } = totaisDoPedido({ itens, descontoTipo: pedido.descontoTipo, descontoValor: Number(pedido.descontoValor) });
  const custos = custoPorPeca({ itens, frete: Number(pedido.frete), imposto: Number(pedido.imposto), desconto, produtos });

  for (const item of itens) {
    if (!item.vinculoId || custos[item.id] === undefined) continue;
    const vinculo = await tx.produtoFornecedor.findUnique({ where: { id: item.vinculoId }, select: { id: true, fornecedorId: true, adicionaisValor: true, fator: true } });
    if (!vinculo || vinculo.fornecedorId !== pedido.fornecedorId) continue;
    const maisNovo = await tx.itemDoPedidoDeCompra.count({
      where: { vinculoId: vinculo.id, pedido: { origem: pedido.origem, status: { not: "CANCELADO" }, aliexpress: { dataDoPedido: { gt: pedido.aliexpress.dataDoPedido } } } },
    });
    if (maisNovo > 0) continue;
    const custo = custos[item.id];
    await tx.produtoFornecedor.update({
      where: { id: vinculo.id },
      // Desde 06/11/2026 o preco do fornecedor e o da EMBALAGEM (custo por peca x fator) e o custo do vinculo e por peca,
      // em 4 casas: a mesma regra de todo fornecedor (`custoTotal`).
      data: {
        precoFornecedor: Math.round(custo * fatorValido(vinculo.fator) * 10000) / 10000,
        precoCusto: Math.round((custo + (Number(vinculo.adicionaisValor) || 0)) * 10000) / 10000,
      },
    });
  }
}

/**
 * Recalcula custo e Obs dos vinculos do AliExpress a partir dos pedidos ja importados (pedido do dono em 29/10/2026,
 * quando a regra do custo com frete e imposto e a da Obs com a opcao chegaram depois das primeiras importacoes). Vai do
 * pedido mais antigo ao mais novo, entao o custo que fica e o da compra mais recente. `gravar: false` so conta.
 */
export async function recalcularVinculosDoAliExpress({ gravar = false } = {}) {
  const pedidos = await prisma.pedidoAliExpress.findMany({
    where: { pedido: { status: { not: "CANCELADO" } } },
    orderBy: [{ dataDoPedido: "asc" }, { criadoEm: "asc" }],
    select: { pedidoId: true, linhas: { where: { itemId: { not: null } }, select: { opcao: true, item: { select: { vinculoId: true } } } } },
  });
  let obs = 0;
  for (const pedido of pedidos) {
    if (!gravar) continue;
    await prisma.$transaction(async (tx) => {
      for (const linha of pedido.linhas) {
        if (!linha.opcao || !linha.item?.vinculoId) continue;
        const preenchidos = await tx.produtoFornecedor.updateMany({ where: { id: linha.item.vinculoId, observacao: null }, data: { observacao: linha.opcao } });
        obs += preenchidos.count;
      }
      await atualizarCustoDosVinculos(tx, pedido.pedidoId);
    });
  }
  return { pedidos: pedidos.length, obsPreenchidas: obs, gravado: gravar };
}
