import { createHash } from "node:crypto";

import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import { clienteBling } from "@/lib/blingSync/cliente";
import { enviarClienteAoBling } from "@/lib/propostas/cliente";
import { formaDoBlingPara, parcelasDoPedido } from "@/lib/propostas/pedidoDeVenda";
import { diferencaDasParcelasManuais } from "@/lib/propostas/regras";
import { aplicarPedidoLido, lerPedidoDeVenda } from "@/lib/pedidos/banco";
import { lerPedidoDaOrigem } from "@/lib/pedidos/leitura";
import { extrasQueFicam } from "@/lib/pedidos/extras";
import { clienteParaATela, criarRascunhoCom, excluirRascunho, itensParaATela, lerCorpoAntes, lerRascunho } from "./banco";
import {
  assinaturaDoPedido,
  comOsDadosDoRise,
  corpoDaEdicao,
  corpoParaDesfazer,
  impedimentosDeEditar,
  impedimentosDeSalvarEdicao,
  impedimentosNoBling,
  pagamentoFoiEscolhido,
  parcelasNoNovoTotal,
  rascunhoDoPedidoDoBling,
  totalDaEdicao,
} from "./edicao";
import { comoPropostaParaOBling, totaisDoRascunho } from "./regras";

/**
 * Editar a venda do Bling pelo Rise (entrega 2 da venda editavel, 23/12/2026). "Editar venda" le o pedido no Bling e abre
 * um rascunho com ele; "Salvar no Bling" manda o PUT (que substitui o pedido inteiro, medido no mesmo dia) e rele a venda;
 * "Desfazer alteração" devolve o pedido de antes. As regras puras moram em `edicao.js`.
 */

const detalheDoBling = (resposta) => resposta?.dados?.error?.fields?.map((f) => f.msg).filter(Boolean).join(" ") || resposta?.dados?.error?.description || resposta?.dados?.error?.message || "";

async function lerNoBling(bling, blingId) {
  let resposta;
  try {
    resposta = await bling.get(`/pedidos/vendas/${blingId}`);
  } catch (erro) {
    return { ok: false, erro: `Não foi possível ler a venda no Bling: ${erro?.message ?? erro}.` };
  }
  if (!resposta?.ok || !resposta.dados?.data) return { ok: false, erro: resposta?.status === 404 ? "A venda não existe mais no Bling." : `Não foi possível ler a venda no Bling (HTTP ${resposta?.status ?? "?"}).` };
  // A nota do pedido, para saber se esta cancelada (so ai a venda com nota volta a ser editavel). Falha na leitura = sem
  // a nota em maos, e `impedimentosNoBling` trata como nota valendo.
  const notaId = Number(resposta.dados.data.notaFiscal?.id ?? 0);
  let nota = null;
  if (notaId > 0) {
    try {
      nota = (await bling.get(`/nfe/${notaId}`))?.dados?.data ?? null;
    } catch {
      nota = null;
    }
  }
  return { ok: true, pedido: resposta.dados.data, nota };
}

async function produtosNoBlingDo(rascunho, db) {
  const ids = rascunho.itens.map((item) => item.produtoId).filter(Boolean);
  const produtos = ids.length ? await db.produto.findMany({ where: { id: { in: ids } }, select: { id: true, blingId: true } }) : [];
  return new Map(produtos.map((p) => [p.id, p.blingId || null]));
}

/** Depois de escrever no Bling, a venda do Rise e relida na hora; se falhar, o worker traz na volta seguinte. */
async function relerAVenda(blingId, { bling, agora }) {
  try {
    await aplicarPedidoLido(await lerPedidoDaOrigem("BLING", blingId, { bling }), { agora });
  } catch (erro) {
    console.error(`[edição de venda] pedido ${blingId} alterado no Bling, mas a leitura logo depois falhou:`, erro?.message ?? erro);
  }
}

/** A edicao que ja esta aberta (ou presa, sem resposta do Bling) para a venda: uma por venda. */
export async function edicaoAbertaDaVenda(pedidoId, { db = prisma } = {}) {
  const aberta = await db.rascunhoDeVenda.findFirst({ where: { editaPedidoId: String(pedidoId ?? ""), blingPedidoId: null }, orderBy: { numero: "desc" }, select: { numero: true } });
  return aberta?.numero ?? null;
}

/** A ultima alteracao salva no Bling para a venda (a tela da venda aponta para ela, onde mora o Desfazer). */
export async function ultimaEdicaoDaVenda(pedidoId, { db = prisma } = {}) {
  return db.rascunhoDeVenda.findFirst({
    where: { editaPedidoId: String(pedidoId ?? ""), blingPedidoId: { not: null } },
    orderBy: { numero: "desc" },
    select: { numero: true, criadoPor: true, confirmandoEm: true, desfeitoEm: true },
  });
}

/**
 * "Editar venda": abre o rascunho com o pedido como esta AGORA no Bling (e nao como o Rise leu), e guarda essa leitura
 * inteira: ela e a base do PUT e do Desfazer. Venda que ja tem uma edicao aberta volta a mesma, sem ler nada.
 */
export async function abrirEdicao(pedidoId, { quem, bling = clienteBling(), db = prisma, nova = false, assinatura = null } = {}) {
  const pedido = await lerPedidoDeVenda(String(pedidoId ?? ""));
  const motivos = impedimentosDeEditar(pedido);
  if (motivos.length) return { ok: false, erro: motivos.join(" ") };
  if (nova) {
    // A venda que abre ja editavel (24/12/2026) comeca sempre do pedido de AGORA: o registro que ficou de outra abertura
    // da tela sai; o que espera resposta do Bling nao (ele pode ter entrado la).
    const abertas = await db.rascunhoDeVenda.findMany({ where: { editaPedidoId: pedido.id, blingPedidoId: null }, select: { numero: true, confirmandoEm: true } });
    if (abertas.some((aberta) => aberta.confirmandoEm)) return { ok: false, erro: "Uma alteração desta venda ficou sem resposta do Bling. Confira a venda no Bling e libere a alteração antes de editar de novo." };
    for (const aberta of abertas) await excluirRascunho(aberta.numero);
  } else {
    const aberta = await edicaoAbertaDaVenda(pedido.id, { db });
    if (aberta) return { ok: true, numero: aberta, jaExistia: true };
  }

  const lida = await lerVendaNoBling(pedido, { bling, db });
  if (!lida.ok) return lida;
  // O que a tela mostrava foi lido antes: se o pedido mudou no Bling desde entao, salvar por cima apagaria a mudanca.
  if (assinatura && assinatura !== lida.assinatura) return { ok: false, erro: "A venda mudou no Bling depois que esta tela abriu. Recarregue a página para ver como ela está agora." };
  const criado = await criarRascunhoCom({
    criadoPor: String(quem ?? ""),
    temporario: true,
    clienteId: lida.clienteId,
    editaPedidoId: pedido.id,
    editaDaVenda: pedido.numeroDaVenda ?? null,
    editaBlingId: String(lida.pedido.id),
    corpoAntes: lida.pedido,
    ...lida.campos,
  });
  return { ok: true, numero: criado.numero };
}

const resumoDa = (assinatura) => createHash("sha256").update(assinatura).digest("hex").slice(0, 32);

/** O pedido como esta AGORA no Bling, ja nos campos da tela e com o que so o Rise guarda (prazo, observacao, garantia). So le. */
async function lerVendaNoBling(pedido, { bling, db }) {
  const lido = await lerNoBling(bling, pedido.idExterno);
  if (!lido.ok) return lido;
  const noBling = impedimentosNoBling(lido.pedido, lido.nota);
  if (noBling.length) return { ok: false, erro: noBling.join(" ") };

  const itens = lido.pedido.itens ?? [];
  const idsNoBling = itens.map((item) => String(item.produto?.id ?? "")).filter((id) => Number(id) > 0);
  const codigos = itens.map((item) => String(item.codigo ?? "")).filter(Boolean);
  const produtos = await db.produto.findMany({ where: { OR: [{ blingId: { in: idsNoBling } }, { sku: { in: codigos, mode: "insensitive" } }] }, select: { id: true, sku: true, tituloBase: true, blingId: true } });
  const campos = comOsDadosDoRise(rascunhoDoPedidoDoBling(lido.pedido, produtos), pedido);
  if (campos.itens.some((item) => !Number.isInteger(item.quantidade) || item.quantidade < 1)) return { ok: false, erro: "A venda tem item com quantidade fracionada: edite no Bling." };

  const contatoId = String(lido.pedido.contato?.id ?? "");
  const cliente = Number(contatoId) > 0 ? await db.cliente.findFirst({ where: { blingContatoId: contatoId }, select: { id: true } }) : null;
  return { ok: true, pedido: lido.pedido, campos, clienteId: cliente?.id ?? pedido.clienteId ?? null, assinatura: resumoDa(assinaturaDoPedido(lido.pedido)) };
}

/**
 * A venda do Bling que abre JA EDITAVEL (pedido do dono em 24/12/2026: "ao abrir a venda quero que ja fique totalmente
 * editavel assim como e no Bling hoje"). Le o pedido ao vivo no Bling e devolve o formulario pronto para a tela, SEM gravar
 * nada: o registro de trabalho so nasce na primeira mudanca (`abrirEdicao` com `nova`), e o Bling so muda no "Salvar no
 * Bling". A `assinatura` vai a tela e volta na hora de criar o registro, para recusar se o pedido mudou la no meio.
 * `pedido` = `lerPedidoDeVenda`. Devolve { ok: false, erro } quando nao da para editar agora (a tela fica so leitura).
 */
export async function vendaEditavelParaATela(pedido, { bling = clienteBling(), db = prisma } = {}) {
  const motivos = impedimentosDeEditar(pedido);
  if (motivos.length) return { ok: false, erro: motivos[0], travada: true };
  const presa = await db.rascunhoDeVenda.findFirst({ where: { editaPedidoId: pedido.id, blingPedidoId: null, confirmandoEm: { not: null } }, select: { numero: true } });
  if (presa) return { ok: false, erro: "Uma alteração desta venda ficou sem resposta do Bling.", presa: presa.numero };
  const lida = await lerVendaNoBling(pedido, { bling, db });
  if (!lida.ok) return lida;
  const dados = { descontoGeralTipo: "VALOR", descontoGeralPercentual: 0, parcelas: 1, entradaTipo: "PERCENTUAL", entradaPercentual: 0, entradaValor: 0, parcelasManuais: null, formaPagamento: null, condicaoNome: null, cotacaoDoFrete: null, ...lida.campos };
  const itens = await itensParaATela(dados.itens);
  return {
    ok: true,
    assinatura: lida.assinatura,
    rascunho: {
      ...dados,
      itens,
      numero: null,
      aberto: true,
      temporario: true,
      blingPedidoId: null,
      pedidoId: null,
      clienteId: lida.clienteId,
      cliente: await clienteParaATela(lida.clienteId),
      edicao: { pedidoId: pedido.id, venda: pedido.numeroDaVenda ?? null, blingId: String(lida.pedido.id), totalAntes: Number(lida.pedido.total) || 0, salva: false, desfeitoEm: null },
      anexos: [],
      propostaDeOrigem: pedido.proposta?.numero ?? null,
      totais: totaisDoRascunho({ ...dados, itens }),
    },
  };
}

/**
 * O contato que vai no PUT: o do pedido enquanto o cliente do rascunho for o de quando a edicao abriu (o cliente da venda
 * no Rise, ou o do Rise ligado aquele contato); trocado, o cliente novo vai ao Bling como no Confirmar venda.
 */
async function contatoDaEdicao(rascunho, original, clienteDaVenda, { bling, db }) {
  const doPedido = Number(original?.contato?.id) || null;
  if (!rascunho.clienteId) return { ok: true, contatoId: doPedido };
  if (doPedido) {
    const ligado = await db.cliente.findFirst({ where: { blingContatoId: String(doPedido) }, select: { id: true } });
    if (rascunho.clienteId === clienteDaVenda || rascunho.clienteId === ligado?.id) return { ok: true, contatoId: doPedido };
  }
  const enviado = await enviarClienteAoBling(rascunho.clienteId, { bling, db, exigirEscrita: () => {} });
  return enviado.ok ? { ok: true, contatoId: enviado.blingContatoId } : enviado;
}

async function prepararEdicao(numero, { bling, db }) {
  const rascunho = await lerRascunho(numero);
  if (!rascunho) return { ok: false, erro: "Rascunho não encontrado." };
  if (!rascunho.edicao) return { ok: false, erro: "Este rascunho não é a edição de uma venda." };
  const original = await lerCorpoAntes(numero);
  if (!original) return { ok: false, erro: "A edição ficou sem o pedido de antes: descarte e comece de novo." };
  return { ok: true, rascunho, original, produtosNoBling: await produtosNoBlingDo(rascunho, db), bling };
}

/** O que a janela mostra antes de salvar: o resumo, o total de antes e o que impede (vazio = pode). So le. */
export async function conferirEdicao(numero, { db = prisma } = {}) {
  const pronto = await prepararEdicao(numero, { db });
  if (!pronto.ok) return pronto;
  const { rascunho, original, produtosNoBling } = pronto;
  const venda = rascunho.aberto ? await lerPedidoDeVenda(rascunho.edicao.pedidoId) : null;
  return {
    ok: true,
    impedimentos: rascunho.aberto ? [...(venda ? impedimentosDeEditar(venda) : []), ...impedimentosDeSalvarEdicao(rascunho, original, produtosNoBling)] : [],
    jaSalva: rascunho.edicao.salva,
    resumo: {
      venda: rascunho.edicao.venda,
      cliente: rascunho.cliente?.nome ?? original.contato?.nome ?? null,
      itens: rascunho.itens.map((item) => ({ sku: item.sku, titulo: item.titulo, quantidade: item.quantidade, total: item.total })),
      total: totalDaEdicao(original, rascunho),
      totalAntes: Number(original.total) || 0,
      pagamento: pagamentoFoiEscolhido(rascunho) ? "novo" : "mantido",
    },
  };
}

/**
 * "Salvar no Bling": o PUT do pedido. Antes de escrever, rele o pedido no Bling e recusa se ele ganhou nota, foi cancelado
 * ou MUDOU desde que a edicao abriu (o PUT substitui tudo: salvar por cima apagaria o que outra pessoa fez la). A marca
 * (`confirmandoEm`) barra o clique duplo, como no Confirmar: recusa do Bling (4xx) solta, erro de rede ou 5xx deixa presa.
 */
export async function salvarEdicaoNoBling(numero, { bling = clienteBling(), db = prisma, exigirEscrita, agora = new Date() } = {}) {
  const pronto = await prepararEdicao(numero, { bling, db });
  if (!pronto.ok) return pronto;
  const { rascunho, original, produtosNoBling } = pronto;
  if (rascunho.edicao.salva) return { ok: true, pedidoId: rascunho.edicao.pedidoId, jaExistia: true };

  const venda = await lerPedidoDeVenda(rascunho.edicao.pedidoId);
  const impedimentos = [...(venda ? impedimentosDeEditar(venda) : []), ...impedimentosDeSalvarEdicao(rascunho, original, produtosNoBling)];
  if (impedimentos.length) return { ok: false, erro: impedimentos.join(" ") };

  const marca = await db.rascunhoDeVenda.updateMany({ where: { id: rascunho.id, blingPedidoId: null, confirmandoEm: null }, data: { confirmandoEm: agora } });
  if (marca.count === 0) return { ok: false, erro: "Esta alteração já está sendo salva (ou ficou sem resposta do Bling). Confira a venda no Bling antes de tentar de novo." };
  const soltar = () => db.rascunhoDeVenda.update({ where: { id: rascunho.id }, data: { confirmandoEm: null } });
  const recusar = async (erro) => {
    await soltar();
    return { ok: false, erro };
  };

  try {
    const codigos = new Set([...rascunho.itens.map((item) => item.sku), ...(original.itens ?? []).map((item) => item.codigo)].filter(Boolean));
    for (const codigo of codigos) (exigirEscrita ?? ((c) => bling.exigirEscrita(c)))(codigo);
  } catch (erro) {
    return recusar(erro.message);
  }

  const agoraNoBling = await lerNoBling(bling, rascunho.edicao.blingId);
  if (!agoraNoBling.ok) return recusar(agoraNoBling.erro);
  const noBling = impedimentosNoBling(agoraNoBling.pedido, agoraNoBling.nota);
  if (noBling.length) return recusar(noBling.join(" "));
  if (assinaturaDoPedido(agoraNoBling.pedido) !== assinaturaDoPedido(original)) {
    return recusar("A venda mudou no Bling depois que esta edição começou. Descarte a edição e clique em Editar venda de novo.");
  }

  const contato = await contatoDaEdicao(rascunho, original, venda?.clienteId ?? null, { bling, db });
  if (!contato.ok) return recusar(contato.erro);
  if (!contato.contatoId) return recusar("Escolha o cliente.");

  const total = totalDaEdicao(original, rascunho);
  // Pagamento personalizado (23/12/2026): o Bling recusa o PUT quando as parcelas nao somam o total.
  if (Array.isArray(rascunho.parcelasManuais) && (rascunho.parcelasManuais.length === 0 || diferencaDasParcelasManuais(rascunho.parcelasManuais, total) !== 0)) {
    return recusar("As parcelas do pagamento personalizado não fecham com o total.");
  }
  let parcelas;
  if (pagamentoFoiEscolhido(rascunho)) {
    const comoProposta = comoPropostaParaOBling(rascunho);
    parcelas = parcelasDoPedido(comoProposta, { total, formaId: await formaDoBlingPara(bling, comoProposta.formaPagamento) });
  } else {
    parcelas = parcelasNoNovoTotal(original, total);
  }
  const corpo = corpoDaEdicao(original, rascunho, { contatoId: contato.contatoId, produtosNoBling, parcelas });

  let resposta;
  try {
    resposta = await bling.put(`/pedidos/vendas/${rascunho.edicao.blingId}`, corpo);
  } catch (erro) {
    return { ok: false, erro: `Falha ao salvar no Bling: ${erro?.message ?? erro}. A alteração pode ter entrado: confira a venda no Bling antes de tentar de novo.` };
  }
  if (!resposta?.ok) {
    if ((resposta?.status ?? 0) < 500) await soltar();
    const detalhe = detalheDoBling(resposta);
    return { ok: false, erro: `O Bling recusou a alteração (HTTP ${resposta?.status ?? "?"}${detalhe ? `: ${detalhe}` : ""}).` };
  }
  await db.rascunhoDeVenda.update({ where: { id: rascunho.id }, data: { blingPedidoId: rascunho.edicao.blingId, pedidoId: rascunho.edicao.pedidoId, confirmandoEm: agora } });
  // Prazo, observacao do item e garantia desta alteracao passam a valer: o que a venda guardava de uma edicao feita na
  // propria tela (`extrasDoRise`) ja veio no formulario e sai, senao passaria na frente do que acabou de ser salvo.
  // O vendedor e os e-mails da nota (24/12/2026) nao passam pelo formulario: continuam na venda.
  const antes = await db.pedidoDeVenda.findUnique({ where: { id: rascunho.edicao.pedidoId }, select: { extrasDoRise: true } }).catch(() => null);
  await db.pedidoDeVenda.updateMany({ where: { id: rascunho.edicao.pedidoId }, data: { extrasDoRise: extrasQueFicam(antes?.extrasDoRise) ?? Prisma.DbNull } }).catch(() => null);
  await relerAVenda(rascunho.edicao.blingId, { bling, agora });
  return { ok: true, pedidoId: rascunho.edicao.pedidoId, total };
}

/**
 * "Desfazer alteração": o PUT com o pedido de antes. So a alteracao ja salva, uma vez (a marca `desfeitoEm` entra antes do
 * envio e sai se o Bling recusar), e com as mesmas recusas do editar (nota, cancelada, enviada).
 */
export async function desfazerEdicao(numero, { bling = clienteBling(), db = prisma, exigirEscrita, agora = new Date() } = {}) {
  const pronto = await prepararEdicao(numero, { bling, db });
  if (!pronto.ok) return pronto;
  const { rascunho, original } = pronto;
  if (!rascunho.edicao.salva) return { ok: false, erro: "Esta alteração ainda não foi salva no Bling." };
  if (rascunho.edicao.desfeitoEm) return { ok: false, erro: "Esta alteração já foi desfeita." };
  const venda = await lerPedidoDeVenda(rascunho.edicao.pedidoId);
  const impedimentos = venda ? impedimentosDeEditar(venda) : [];
  if (impedimentos.length) return { ok: false, erro: impedimentos.join(" ") };

  const marca = await db.rascunhoDeVenda.updateMany({ where: { id: rascunho.id, desfeitoEm: null }, data: { desfeitoEm: agora } });
  if (marca.count === 0) return { ok: false, erro: "Esta alteração já foi desfeita." };
  const recusar = async (erro) => {
    await db.rascunhoDeVenda.update({ where: { id: rascunho.id }, data: { desfeitoEm: null } });
    return { ok: false, erro };
  };

  try {
    const codigos = new Set([...rascunho.itens.map((item) => item.sku), ...(original.itens ?? []).map((item) => item.codigo)].filter(Boolean));
    for (const codigo of codigos) (exigirEscrita ?? ((c) => bling.exigirEscrita(c)))(codigo);
  } catch (erro) {
    return recusar(erro.message);
  }
  const agoraNoBling = await lerNoBling(bling, rascunho.edicao.blingId);
  if (!agoraNoBling.ok) return recusar(agoraNoBling.erro);
  const noBling = impedimentosNoBling(agoraNoBling.pedido, agoraNoBling.nota);
  if (noBling.length) return recusar(noBling.join(" "));

  let resposta;
  try {
    resposta = await bling.put(`/pedidos/vendas/${rascunho.edicao.blingId}`, corpoParaDesfazer(original));
  } catch (erro) {
    return { ok: false, erro: `Falha ao desfazer no Bling: ${erro?.message ?? erro}. Confira a venda no Bling.` };
  }
  if (!resposta?.ok) {
    const detalhe = detalheDoBling(resposta);
    const erro = `O Bling recusou o desfazer (HTTP ${resposta?.status ?? "?"}${detalhe ? `: ${detalhe}` : ""}).`;
    return (resposta?.status ?? 0) < 500 ? recusar(erro) : { ok: false, erro };
  }
  await relerAVenda(rascunho.edicao.blingId, { bling, agora });
  return { ok: true, pedidoId: rascunho.edicao.pedidoId };
}
