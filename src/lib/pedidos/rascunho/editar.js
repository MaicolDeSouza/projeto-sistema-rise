import { createHash } from "node:crypto";

import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import { clienteBling } from "@/lib/blingSync/cliente";
import { enviarClienteAoBling } from "@/lib/propostas/cliente";
import { formaDoBlingPara, parcelasDoPedido } from "@/lib/propostas/pedidoDeVenda";
import { diferencaDasParcelasManuais, FRETES_COM_TRANSPORTE, hojeEmSaoPaulo } from "@/lib/propostas/regras";
import { aplicarPedidoLido, guardarNaVenda, lerPedidoDeVenda } from "@/lib/pedidos/banco";
import { lerPedidoDaOrigem } from "@/lib/pedidos/leitura";
import { tentarSincronizarContas } from "@/lib/financeiro/doPedido";
import { extrasGuardados, extrasQueFicam } from "@/lib/pedidos/extras";
import { freteCombinadoDaVenda } from "@/lib/pedidos/freteCombinado";
import { combinadoDaVenda, combinadoQueVale } from "@/lib/pedidos/pagamentoCombinado";
import { camposDoPagamento, escolhaDoDia, linhasDoBling, mesmoPagamento, pagamentoDaVenda, pagamentoParaGuardar, vencimentosDe } from "@/lib/pedidos/pagamentoGuardado";
import { clienteParaATela, criarRascunhoCom, excluirRascunho, itensParaATela, lerCorpoAntes, lerRascunho } from "./banco";
import {
  assinaturaDoPedido,
  blingDisseIdentico,
  comOsDadosDoRise,
  edicaoMudaOBling,
  corpoDaEdicao,
  corpoParaDesfazer,
  impedimentosDeEditar,
  impedimentosDeSalvarEdicao,
  impedimentosNoBling,
  pagamentoMudou,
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

/**
 * O pagamento com que a venda abre: a condicao que o dono escolheu (guardada na venda; na venda de antes de 25/12/2026, a dos
 * registros salvos ou a da proposta), enquanto as parcelas do Bling forem as dela.
 */
async function pagamentoDeAbertura(doBling, pedido, db) {
  const total = Number(doBling.total) || 0;
  const CAMPOS = { itens: true, formaPagamento: true, parcelas: true, entradaTipo: true, entradaPercentual: true, entradaValor: true, parcelasManuais: true };
  const emNumeros = (r) => ({ ...r, itens: Array.isArray(r.itens) ? r.itens.map((item) => ({ ...item, prontaEntrega: item.prontaEntrega !== false })) : [], entradaPercentual: Number(r.entradaPercentual) || 0, entradaValor: Number(r.entradaValor) || 0 });
  const [venda, salvos, proposta, condicoes] = await Promise.all([
    db.pedidoDeVenda.findUnique({ where: { id: pedido.id }, select: { extrasDoRise: true } }),
    db.rascunhoDeVenda.findMany({ where: { blingPedidoId: { not: null }, desfeitoEm: null, OR: [{ pedidoId: pedido.id }, { editaPedidoId: pedido.id }] }, orderBy: { numero: "desc" }, take: 10, select: { ...CAMPOS, condicaoNome: true, confirmandoEm: true, criadoEm: true } }),
    db.propostaParaCliente.findFirst({ where: { pedidoDeVendaBlingId: String(pedido.idExterno) }, select: { ...CAMPOS, condicaoPagamento: { select: { nome: true } }, itens: { select: { prontaEntrega: true, prazoDiasUteis: true } }, pedidoDeVendaEm: true } }),
    db.condicaoPagamento.findMany({ where: { ativo: true }, orderBy: { nome: "asc" }, select: { nome: true } }),
  ]);
  const guardados = [
    extrasGuardados(venda?.extrasDoRise)?.pagamento,
    ...salvos.map((r) => escolhaDoDia(emNumeros(r), { total, dia: hojeEmSaoPaulo(r.confirmandoEm ?? r.criadoEm) })),
    proposta?.pedidoDeVendaEm ? escolhaDoDia(emNumeros({ ...proposta, condicaoNome: proposta.condicaoPagamento?.nome ?? null }), { total, dia: hojeEmSaoPaulo(proposta.pedidoDeVendaEm) }) : null,
  ].filter(Boolean);
  // A leitura do pedido ja guardou o nome da forma (o GET do Bling so da o id dela).
  const forma = Array.isArray(pedido.pagamentoDoBling) ? (pedido.pagamentoDoBling.find((parcela) => parcela?.forma)?.forma ?? null) : null;
  return pagamentoDaVenda(doBling, { guardados, condicoes: condicoes.map((c) => c.nome), forma });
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
    // O pagamento da abertura vai junto: e contra ele que o Salvar sabe se o dono trocou o pagamento.
    corpoAntes: { ...lida.pedido, pagamentoDoRise: lida.pagamento, combinadoDoRise: combinadoDaVenda(pedido), freteCombinadoDoRise: freteCombinadoDaVenda(pedido) },
    ...lida.campos,
    parcelasManuais: lida.campos.parcelasManuais ?? Prisma.DbNull,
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
  const pagamento = await pagamentoDeAbertura(lido.pedido, pedido, db);
  const campos = { ...comOsDadosDoRise(rascunhoDoPedidoDoBling(lido.pedido, produtos), pedido), ...pagamento };
  // O pagamento mudado depois da nota (27/12/2026), se a nota foi cancelada e a venda voltou a ser editavel: a tela abre com
  // ele, e o Salvar, que o compara com o do Bling, o leva para la.
  const combinado = combinadoQueVale(pedido);
  if (combinado) Object.assign(campos, camposDoPagamento({ parcelasManuais: combinado.linhas, formaPagamento: combinado.formaPagamento ?? pagamento.formaPagamento }));
  // O frete combinado depois da nota, pelo mesmo motivo. Com frete cobrado o tipo do Bling fica: outro mudaria o total da venda.
  const freteCombinado = freteCombinadoDaVenda(pedido);
  if (freteCombinado) {
    if (!(Number(campos.frete) > 0)) campos.fretePorConta = freteCombinado.porConta;
    campos.transportadoraNome = freteCombinado.transportadora ?? null;
  }
  // A simulacao de frete da venda ou da proposta que a gerou (27/12/2026, pedido do dono). So com transporte: na venda
  // "cliente retira" ela descreveria um frete que nao existe. So entra quando ha: nulo em campo JSON o Prisma recusa.
  if (pedido.freteDoRise?.cotacao && FRETES_COM_TRANSPORTE.includes(campos.fretePorConta)) campos.cotacaoDoFrete = pedido.freteDoRise.cotacao;
  if (campos.itens.some((item) => !Number.isInteger(item.quantidade) || item.quantidade < 1)) return { ok: false, erro: "A venda tem item com quantidade fracionada: edite no Bling." };

  const contatoId = String(lido.pedido.contato?.id ?? "");
  const cliente = Number(contatoId) > 0 ? await db.cliente.findFirst({ where: { blingContatoId: contatoId }, select: { id: true } }) : null;
  return { ok: true, pedido: lido.pedido, pagamento, campos, clienteId: cliente?.id ?? pedido.clienteId ?? null, assinatura: resumoDa(assinaturaDoPedido(lido.pedido)) };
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
      // As parcelas como estao no Bling: a tela as lista enquanto o pagamento nao for mexido.
      pagamentoAtual: { campos: lida.pagamento, linhas: linhasDoBling(lida.pedido) },
      propostaDeOrigem: pedido.proposta?.numero ?? null,
      totais: totaisDoRascunho({ ...dados, itens }),
    },
  };
}

/**
 * O contato que vai no PUT: o do pedido enquanto o cliente do rascunho for o de quando a edicao abriu (o cliente da venda
 * no Rise, ou o do Rise ligado aquele contato); trocado, o cliente novo vai ao Bling como no Confirmar venda.
 */
/** O cliente da edicao ainda e o do pedido no Bling? (sem cliente escolhido conta como o do pedido.) */
async function clienteContinua(rascunho, original, clienteDaVenda, db) {
  const doPedido = Number(original?.contato?.id) || null;
  if (!rascunho.clienteId) return true;
  if (!doPedido) return false;
  if (rascunho.clienteId === clienteDaVenda) return true;
  const ligado = await db.cliente.findFirst({ where: { blingContatoId: String(doPedido) }, select: { id: true } });
  return rascunho.clienteId === ligado?.id;
}

/** A alteracao so mexe no que fica no Rise (observacao e prazo do item, garantia)? Entao o Bling nem e chamado. */
async function soMudaORise(rascunho, original, clienteDaVenda, db) {
  return !edicaoMudaOBling(original, rascunho) && (await clienteContinua(rascunho, original, clienteDaVenda, db));
}

async function contatoDaEdicao(rascunho, original, clienteDaVenda, { bling, db }) {
  const doPedido = Number(original?.contato?.id) || null;
  if (!rascunho.clienteId) return { ok: true, contatoId: doPedido };
  if (await clienteContinua(rascunho, original, clienteDaVenda, db)) return { ok: true, contatoId: doPedido };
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
    // So o que fica no Rise mudou: a janela avisa que o pedido no Bling nao muda (24/12/2026).
    soNoRise: rascunho.aberto ? await soMudaORise(rascunho, original, venda?.clienteId ?? null, db) : false,
    resumo: {
      venda: rascunho.edicao.venda,
      cliente: rascunho.cliente?.nome ?? original.contato?.nome ?? null,
      itens: rascunho.itens.map((item) => ({ sku: item.sku, titulo: item.titulo, quantidade: item.quantidade, total: item.total })),
      total: totalDaEdicao(original, rascunho),
      totalAntes: Number(original.total) || 0,
      pagamento: pagamentoMudou(original, rascunho) ? "novo" : "mantido",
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

  // Guarda no Rise o que so ele tem (prazo, observacao do item, garantia) e fecha o registro como salvo.
  const fecharNoRise = async () => {
    await db.rascunhoDeVenda.update({ where: { id: rascunho.id }, data: { blingPedidoId: rascunho.edicao.blingId, pedidoId: rascunho.edicao.pedidoId, confirmandoEm: agora } });
    // Prazo, observacao do item e garantia desta alteracao passam a valer: o que a venda guardava de uma edicao feita na
    // propria tela (`extrasDoRise`) ja veio no formulario e sai, senao passaria na frente do que acabou de ser salvo.
    // O vendedor e os e-mails da nota (24/12/2026) nao passam pelo formulario: continuam na venda.
    const antes = await db.pedidoDeVenda.findUnique({ where: { id: rascunho.edicao.pedidoId }, select: { extrasDoRise: true } }).catch(() => null);
    await db.pedidoDeVenda.updateMany({ where: { id: rascunho.edicao.pedidoId }, data: { extrasDoRise: extrasQueFicam(antes?.extrasDoRise) ?? Prisma.DbNull } }).catch(() => null);
  };

  // So mudou o que fica no Rise (24/12/2026): grava aqui e nao chama o Bling, que recusaria o pedido "identico".
  if (await soMudaORise(rascunho, original, venda?.clienteId ?? null, db)) {
    await fecharNoRise();
    // O pagamento voltou ao do Bling: sem a releitura, as contas ficariam nas parcelas do combinado que saiu.
    if (original.combinadoDoRise) await tentarSincronizarContas(rascunho.edicao.pedidoId);
    return { ok: true, pedidoId: rascunho.edicao.pedidoId, total: totalDaEdicao(original, rascunho), soNoRise: true };
  }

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
  // Parcela com recebimento nao muda de valor quando so o total mudou.
  const recebidas = (await db.contaFinanceira.findMany({ where: { pedidoId: rascunho.edicao.pedidoId, origem: "VENDA", status: { not: "CANCELADA" }, valorBaixado: { gt: 0 } }, select: { parcela: true } })).map((conta) => conta.parcela);
  let parcelas;
  if (pagamentoMudou(original, rascunho)) {
    const comoProposta = comoPropostaParaOBling(rascunho);
    const formaId = await formaDoBlingPara(bling, comoProposta.formaPagamento);
    const daAbertura = original.pagamentoDoRise ?? null;
    const mesmaForma = daAbertura && (daAbertura.formaPagamento ?? null) === (rascunho.formaPagamento || null);
    // So a forma mudou: os vencimentos sao os de antes (pela condicao, os prazos contariam de hoje).
    const soAForma = daAbertura && !mesmaForma && mesmoPagamento(daAbertura, { ...rascunho, formaPagamento: daAbertura.formaPagamento });
    // Pagamento personalizado (23/12/2026): o Bling recusa o PUT quando as parcelas nao somam o total. Sem mexer nelas
    // (so o total mudou), a proporcao das que ele ja tem acompanha o total, como sempre foi.
    if (!soAForma && Array.isArray(rascunho.parcelasManuais) && diferencaDasParcelasManuais(rascunho.parcelasManuais, total) !== 0) {
      return recusar("As parcelas do pagamento personalizado não fecham com o total.");
    }
    const novas = soAForma ? parcelasNoNovoTotal(original, total, recebidas).map(({ formaPagamento: _antiga, ...parcela }) => ({ ...parcela, ...(formaId ? { formaPagamento: { id: Number(formaId) } } : {}) })) : parcelasDoPedido(comoProposta, { total, formaId });
    // A forma nao foi mexida: fica a que o Bling tem, mesmo que o nome dela nao exista na lista do Rise.
    const antes = original.parcelas ?? [];
    parcelas = novas.map((parcela, i) => {
      const id = Number((antes[i] ?? antes[0])?.formaPagamento?.id) || 0;
      return mesmaForma && id > 0 ? { ...parcela, formaPagamento: { id } } : parcela;
    });
  } else {
    parcelas = parcelasNoNovoTotal(original, total, recebidas);
  }
  const corpo = corpoDaEdicao(original, rascunho, { contatoId: contato.contatoId, produtosNoBling, parcelas });

  let resposta;
  try {
    resposta = await bling.put(`/pedidos/vendas/${rascunho.edicao.blingId}`, corpo);
  } catch (erro) {
    return { ok: false, erro: `Falha ao salvar no Bling: ${erro?.message ?? erro}. A alteração pode ter entrado: confira a venda no Bling antes de tentar de novo.` };
  }
  // "Informacoes identicas a ultima venda salva": o pedido no Bling ja esta como a tela quer. Conta como salvo, e a parte
  // do Rise e gravada do mesmo jeito (antes o erro derrubava tudo).
  const identico = !resposta?.ok && blingDisseIdentico(resposta, detalheDoBling(resposta));
  if (!resposta?.ok && !identico) {
    if ((resposta?.status ?? 0) < 500) await soltar();
    const detalhe = detalheDoBling(resposta);
    return { ok: false, erro: `O Bling recusou a alteração (HTTP ${resposta?.status ?? "?"}${detalhe ? `: ${detalhe}` : ""}).` };
  }
  await fecharNoRise();
  await guardarNaVenda(rascunho.edicao.pedidoId, { pagamento: pagamentoParaGuardar(rascunho, vencimentosDe(parcelas)) }).catch((erro) => console.error("[edição de venda] condição de pagamento não guardada:", erro?.message ?? erro));
  await relerAVenda(rascunho.edicao.blingId, { bling, agora });
  return { ok: true, pedidoId: rascunho.edicao.pedidoId, total: totalDaEdicao(original, rascunho) };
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
  // A alteracao que so mexeu no Rise deixou o pedido do Bling igual: o "identico" dele conta como desfeito.
  if (!resposta?.ok && !blingDisseIdentico(resposta, detalheDoBling(resposta))) {
    const detalhe = detalheDoBling(resposta);
    const erro = `O Bling recusou o desfazer (HTTP ${resposta?.status ?? "?"}${detalhe ? `: ${detalhe}` : ""}).`;
    return (resposta?.status ?? 0) < 500 ? recusar(erro) : { ok: false, erro };
  }
  if (original.pagamentoDoRise) await guardarNaVenda(rascunho.edicao.pedidoId, { pagamento: pagamentoParaGuardar(original.pagamentoDoRise, vencimentosDe(original.parcelas)), combinado: original.combinadoDoRise ?? null }).catch(() => {});
  if (original.freteCombinadoDoRise) await guardarNaVenda(rascunho.edicao.pedidoId, { frete: original.freteCombinadoDoRise }).catch(() => {});
  await relerAVenda(rascunho.edicao.blingId, { bling, agora });
  return { ok: true, pedidoId: rascunho.edicao.pedidoId };
}
