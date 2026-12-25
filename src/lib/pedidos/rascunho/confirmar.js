import { prisma } from "@/lib/db";
import { clienteBling } from "@/lib/blingSync/cliente";
import { enviarClienteAoBling } from "@/lib/propostas/cliente";
import { formaDoBlingPara, montarCorpoDoPedido } from "@/lib/propostas/pedidoDeVenda";
import { passarAnexosParaAVenda } from "@/lib/pedidos/anexos";
import { aplicarPedidoLido, guardarNaVenda } from "@/lib/pedidos/banco";
import { lerPedidoDaOrigem } from "@/lib/pedidos/leitura";
import { pagamentoParaGuardar, vencimentosDe } from "@/lib/pedidos/pagamentoGuardado";
import { trocarSituacaoNoBling } from "@/lib/pedidos/pago";
import { SITUACAO_NO_BLING } from "@/lib/pedidos/pagoRegras";
import { receberParcelasMarcadas } from "@/lib/pedidos/parcelas";
import { lerRascunho } from "./banco";
import { comoPropostaParaOBling, impedimentosDeConfirmar } from "./regras";

/**
 * "Confirmar venda" (spec 2026-12-23-venda-editavel-design.md): o rascunho vira pedido do Bling e, dali, uma venda do Rise
 * pela leitura de sempre. A mesma sequencia do pedido gerado pela proposta (`gerarPedidoDeVenda`), que ja foi usada de
 * verdade: marca antes de enviar, e so solta a marca quando e certo que o Bling NAO gravou.
 */

async function produtosNoBlingDo(rascunho, db) {
  const ids = rascunho.itens.map((item) => item.produtoId).filter(Boolean);
  const produtos = ids.length ? await db.produto.findMany({ where: { id: { in: ids } }, select: { id: true, blingId: true } }) : [];
  return new Map(produtos.map((p) => [p.id, p.blingId || null]));
}

async function soServicos(rascunho, db) {
  const ids = [...new Set(rascunho.itens.map((item) => item.produtoId))];
  if (!ids.length || ids.some((id) => !id)) return false;
  return (await db.produto.count({ where: { id: { in: ids }, servico: true } })) === ids.length;
}

/** O que a janela mostra antes de confirmar: o resumo e os impedimentos (vazio = pode enviar). */
export async function conferirConfirmacao(numero, { db = prisma } = {}) {
  const rascunho = await lerRascunho(numero);
  if (!rascunho) return { ok: false, erro: "Rascunho não encontrado." };
  return {
    ok: true,
    impedimentos: rascunho.aberto ? impedimentosDeConfirmar(rascunho, await produtosNoBlingDo(rascunho, db)) : [],
    jaConfirmado: Boolean(rascunho.blingPedidoId),
    resumo: { cliente: rascunho.cliente?.nome ?? null, itens: rascunho.itens.map((item) => ({ sku: item.sku, titulo: item.titulo, quantidade: item.quantidade, total: item.total })), total: rascunho.totais.total },
  };
}

/**
 * Cria o pedido no Bling. Clique duplo e repetir nao duplicam: o rascunho e marcado (`confirmandoEm`) antes do POST, e
 * quem chega depois recusa. Falha antes do POST solta a marca; recusa do Bling (4xx) tambem; erro de rede ou 5xx DEIXA a
 * marca e pede para conferir no Bling, porque ele pode ter gravado.
 *
 * Com o pedido criado, le-o do Bling e aplica como qualquer venda (status, pecas, lucro, aviso). Se essa leitura falhar,
 * nada se desfaz: o worker traz a venda na volta seguinte e `pedidoId` volta nulo.
 */
export async function confirmarVenda(numero, { bling = clienteBling(), db = prisma, exigirEscrita, agora = new Date(), quem = null } = {}) {
  const rascunho = await lerRascunho(numero);
  if (!rascunho) return { ok: false, erro: "Rascunho não encontrado." };
  if (rascunho.blingPedidoId) return { ok: true, blingPedidoId: rascunho.blingPedidoId, pedidoId: rascunho.pedidoId ?? null, jaExistia: true };
  const produtosNoBling = await produtosNoBlingDo(rascunho, db);
  const impedimentos = impedimentosDeConfirmar(rascunho, produtosNoBling);
  if (impedimentos.length) return { ok: false, erro: impedimentos.join(" ") };

  const marca = await db.rascunhoDeVenda.updateMany({ where: { id: rascunho.id, blingPedidoId: null, confirmandoEm: null }, data: { confirmandoEm: agora } });
  if (marca.count === 0) {
    return { ok: false, erro: "Esta venda já está sendo confirmada (ou ficou sem resposta do Bling). Confira no Bling antes de tentar de novo." };
  }
  const soltar = () => db.rascunhoDeVenda.update({ where: { id: rascunho.id }, data: { confirmandoEm: null } });

  try {
    for (const item of rascunho.itens) (exigirEscrita ?? ((codigo) => bling.exigirEscrita(codigo)))(item.sku ?? "item sem cadastro");
  } catch (erro) {
    await soltar();
    return { ok: false, erro: erro.message };
  }
  const contato = await enviarClienteAoBling(rascunho.clienteId, { bling, db, exigirEscrita: () => {} });
  if (!contato.ok) {
    await soltar();
    return { ok: false, erro: contato.erro };
  }

  const comoProposta = comoPropostaParaOBling(rascunho);
  const formaId = await formaDoBlingPara(bling, comoProposta.formaPagamento);
  const corpo = montarCorpoDoPedido(comoProposta, { blingContatoId: contato.blingContatoId, produtosNoBling, formaId });
  let resposta;
  try {
    resposta = await bling.post("/pedidos/vendas", corpo);
  } catch (erro) {
    return { ok: false, erro: `Falha ao criar o pedido no Bling: ${erro?.message ?? erro}. Ele pode ter sido criado: confira no Bling antes de tentar de novo.` };
  }
  if (!resposta?.ok) {
    if ((resposta?.status ?? 0) < 500) await soltar();
    const detalhe = resposta?.dados?.error?.description ?? resposta?.dados?.error?.message ?? "";
    return { ok: false, erro: `O Bling recusou o pedido (HTTP ${resposta?.status ?? "?"}${detalhe ? `: ${detalhe}` : ""}).` };
  }
  const id = String(resposta.dados?.data?.id ?? "");
  if (!/^\d+$/.test(id)) return { ok: false, erro: "O Bling aceitou o pedido mas não devolveu o id. Confira no Bling." };
  await db.rascunhoDeVenda.update({ where: { id: rascunho.id }, data: { blingPedidoId: id, confirmandoEm: agora } });

  // Regra do dono (25/12/2026): a venda lanca as contas e ja esta liberada, paga ou nao. A so de servico nao tem o que
  // separar: fica "Em aberto" ate ser recebida. Se o Bling recusar, o Rise a libera do mesmo jeito, pela conta.
  if (!(await soServicos(rascunho, db))) {
    const trocada = await trocarSituacaoNoBling(bling, id, SITUACAO_NO_BLING.EM_ANDAMENTO);
    if (!trocada.ok) console.error(`[rascunho de venda] pedido ${id} criado, mas não foi para "Em andamento":`, trocada.erro);
  }

  let pedidoId = null;
  let parcelasNaoRecebidas = [];
  try {
    const aplicado = await aplicarPedidoLido(await lerPedidoDaOrigem("BLING", id, { bling }), { agora });
    pedidoId = aplicado?.id ?? null;
    if (pedidoId) {
      await db.rascunhoDeVenda.update({ where: { id: rascunho.id }, data: { pedidoId } });
      // Os anexos postos antes de confirmar (OC, comprovante) passam a venda que acabou de nascer.
      await passarAnexosParaAVenda(rascunho.id, pedidoId, db);
      await guardarNaVenda(pedidoId, { pagamento: pagamentoParaGuardar(rascunho, vencimentosDe(corpo.parcelas)), semNf: rascunho.semNf });
      // As parcelas marcadas como pagas na tela: as contas que a leitura acabou de criar ja saem recebidas.
      parcelasNaoRecebidas = await receberParcelasMarcadas(pedidoId, rascunho.parcelasPagas, { quem });
    }
  } catch (erro) {
    console.error(`[rascunho de venda] pedido ${id} criado no Bling, mas a leitura logo depois falhou:`, erro?.message ?? erro);
  }
  // O numero da venda vai no aviso "Venda N criada" da lista (a tela volta para ela em vez de abrir a venda).
  const criada = pedidoId ? await db.pedidoDeVenda.findUnique({ where: { id: pedidoId }, select: { numeroDaVenda: true } }).catch(() => null) : null;
  return { ok: true, blingPedidoId: id, pedidoId, venda: criada?.numeroDaVenda ?? null, ...(parcelasNaoRecebidas.length ? { parcelasNaoRecebidas } : {}) };
}
