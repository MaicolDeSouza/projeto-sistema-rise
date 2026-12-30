"use server";

import { revalidatePath } from "next/cache";

import { negarSemAcesso, negarSemAcessos, podeAgora, sessaoDeAcessos } from "@/lib/acessos/servidor";
import { comAtividade } from "@/lib/atividades/banco";
import { guardarPropostaTemporaria } from "@/lib/compras/arquivos";
import { casarManual, desfazerCasamento } from "@/lib/compras/aliexpress/casamento";
import { reenviarAoVirtual } from "@/lib/compras/aliexpress/importacao";
import { lerComprasDoML } from "@/lib/compras/mercadoLivre/compras";
import { anexarNotaAoPedido, ligarSozinhas } from "@/lib/compras/sefaz/banco";
import { desfazerUltimoLancamento, lancarEstoqueDoItem, reenviarPendentes } from "@/lib/compras/lancamento";
import {
  anexarComprovante,
  excluirComprovante,
  excluirNotaFiscal,
  adicionarAoPedido,
  adicionarItem,
  buscarItensParaPedido,
  criarPedido,
  excluirPedido,
  fornecedoresParaCompra,
  lerPedido,
  mudarStatus,
  reabrirPedido,
  salvarPedido,
} from "@/lib/compras/banco";
import { linkPublicoDoPedido } from "@/lib/compras/linkPublico";
import { atualizarRastreioDaCompra } from "@/lib/compras/rastreioJT/banco";
import { erroSemValores, semContasAPagar, semPrecos, semPrecosNaEntrada, semValorDasNotas } from "@/lib/compras/projecao";
import { prisma } from "@/lib/db";
import { descritorDoComoFoiPaga } from "@/lib/financeiro/pagar/atividades";
import { definirComoFoiPaga } from "@/lib/financeiro/pagar/comoFoiPaga";

const revalidar = () => revalidatePath("/compras", "layout");

/** O pedido como a pessoa pode ve-lo: sem `dado.custo`, sem precos; sem o Contas a pagar, sem a situacao das contas. */
async function pedidoParaQuemVe(id) {
  const lido = await lerPedido(id);
  const veContas = (await podeAgora("dado.financeiro", "ver")) && (await podeAgora("tela.financeiro.pagar", "ver"));
  const pedido = veContas ? lido : semContasAPagar(lido);
  return (await podeAgora("dado.custo", "ver")) ? pedido : semPrecos(pedido);
}

/** A recusa das parcelas conta o total do pedido, que e preco de compra. */
async function recusaParaQuemVe(resultado) {
  return (await podeAgora("dado.custo", "ver")) ? resultado : { ...resultado, erro: erroSemValores(resultado.erro) };
}

/** Como a compra do AliExpress ou do Mercado Livre foi paga: a conta a pagar dela acompanha. Nenhum dinheiro sai daqui. */
export async function definirComoFoiPagaAcao(id, escolha) {
  const pedidoId = String(id ?? "");
  const resultado = await comAtividade(
    "contaAPagar.comoFoiPaga",
    descritorDoComoFoiPaga(pedidoId),
    async () => (await negarSemAcessos(["tela.compras.pedidos", "editar"], ["dado.custo", "ver"])) ?? definirComoFoiPaga(pedidoId, escolha),
  );
  if (!resultado.ok) return resultado;
  revalidar();
  revalidatePath("/financeiro/pagar");
  return { ok: true, pedido: await pedidoParaQuemVe(pedidoId) };
}

/** Novo pedido para um fornecedor (ou o rascunho que ele ja tem). */
export async function criarPedidoAcao(fornecedorId) {
  const negado = await negarSemAcesso("tela.compras.pedidos", "editar");
  if (negado) return negado;
  const resultado = await criarPedido(fornecedorId);
  if (resultado.ok) revalidar();
  return resultado;
}

export async function salvarPedidoAcao(id, entrada) {
  const negado = await negarSemAcesso("tela.compras.pedidos", "editar");
  if (negado) return negado;
  const veCusto = await podeAgora("dado.custo", "ver");
  const resultado = await salvarPedido(String(id ?? ""), veCusto ? entrada : semPrecosNaEntrada(entrada), { veCusto });
  if (!resultado.ok) return recusaParaQuemVe(resultado);
  revalidar();
  return { ok: true, pedido: await pedidoParaQuemVe(id) };
}

/**
 * "Link público" (07/11/2026): o endereco que o fornecedor abre sem login, criado no primeiro clique. Mesma exigencia do
 * PDF (ver os pedidos E o custo), porque a pagina mostra os precos de compra.
 */
export async function linkPublicoAcao(pedidoId) {
  const negado = await negarSemAcessos(["tela.compras.pedidos", "ver"], ["dado.custo", "ver"]);
  if (negado) return negado;
  return linkPublicoDoPedido(String(pedidoId ?? ""));
}

/** "+ Adicionar outro item": grava na hora e devolve o item pronto para a tela (as outras linhas nao mudam). */
export async function adicionarItemAcao(pedidoId, produtoId) {
  const negado = await negarSemAcesso("tela.compras.pedidos", "editar");
  if (negado) return negado;
  const resultado = await adicionarItem(String(pedidoId ?? ""), String(produtoId ?? ""));
  if (!resultado.ok) return resultado;
  revalidar();
  const pedido = await pedidoParaQuemVe(pedidoId);
  return { ok: true, item: pedido?.itens.find((item) => item.id === resultado.itemId) ?? null };
}

export async function buscarItensAcao(pedidoId, texto) {
  const negado = await negarSemAcesso("tela.compras.pedidos", "ver");
  if (negado) return [];
  return buscarItensParaPedido(String(pedidoId ?? ""), String(texto ?? "").slice(0, 80));
}

export async function mudarStatusAcao(id, para) {
  const negado = await negarSemAcesso("tela.compras.pedidos", "editar");
  if (negado) return negado;
  const resultado = await mudarStatus(String(id ?? ""), String(para ?? ""));
  if (!resultado.ok) return recusaParaQuemVe(resultado);
  revalidar();
  return { ok: true, pedido: await pedidoParaQuemVe(id) };
}

/** Reabre o pedido finalizado (volta a Entrega parcial ou a Enviado). Mesmo acesso de mudar a situacao. */
export async function reabrirPedidoAcao(id) {
  const negado = await negarSemAcesso("tela.compras.pedidos", "editar");
  if (negado) return negado;
  const resultado = await reabrirPedido(String(id ?? ""));
  if (!resultado.ok) return resultado;
  revalidar();
  return { ok: true, pedido: await pedidoParaQuemVe(id) };
}

/**
 * Server Actions do modulo Compras. Finas: conferem o acesso na 1a linha, chamam a lib e revalidam. O preco de compra
 * e `dado.custo`: sem ele o servidor corta os precos antes de a tela os receber.
 */

/** Os fornecedores de um produto para o popup da lista do minimo. */
export async function fornecedoresParaCompraAcao(produtoId) {
  const negado = await negarSemAcesso("tela.compras.estoqueMinimo", "ver");
  if (negado) return negado;
  if (typeof produtoId !== "string" || !produtoId) return { ok: false, erro: "Produto inválido." };
  try {
    const dados = await fornecedoresParaCompra(produtoId);
    if (!dados) return { ok: false, erro: "Produto não encontrado. Ele pode ter sido excluído." };
    if (!(await podeAgora("dado.custo", "ver"))) {
      dados.linhas = dados.linhas.map((linha) => ({ ...linha, precoUnitario: null, ipiPercentual: null }));
    }
    return { ok: true, ...dados };
  } catch (erro) {
    return { ok: false, erro: `Não foi possível ler os fornecedores: ${erro.message}` };
  }
}

/** "Adicionar ao pedido": entra no rascunho do fornecedor (ou num novo). */
export async function adicionarAoPedidoAcao(dados) {
  const negado = await negarSemAcesso("tela.compras.pedidos", "editar");
  if (negado) return negado;
  const resultado = await adicionarAoPedido({
    produtoId: String(dados?.produtoId ?? ""),
    vinculoId: String(dados?.vinculoId ?? ""),
    quantidade: dados?.quantidade,
  });
  if (resultado.ok) revalidatePath("/compras", "layout");
  return resultado;
}

// ---------------------------------------------------------------------------
// Lancar estoque (Rise + Bling) e desfazer
// ---------------------------------------------------------------------------

const PODE_LANCAR = [
  ["tela.compras.pedidos", "editar"],
  ["acao.compras.lancarEstoque", "executar"],
];

/** Lanca o que chegou de um item; devolve tambem o pedido relido para a tela. */
export async function lancarEstoqueAcao(itemId, quantidade, depositoId = null) {
  const negado = await negarSemAcessos(...PODE_LANCAR);
  if (negado) return negado;
  const resultado = await lancarEstoqueDoItem(String(itemId ?? ""), quantidade, depositoId ? { depositoId } : {});
  if (!resultado.ok) return resultado;
  revalidar();
  revalidatePath("/produtos");
  const item = await prisma.itemDoPedidoDeCompra.findUnique({ where: { id: String(itemId) }, select: { pedidoId: true } });
  return { ...resultado, pedido: item ? await pedidoParaQuemVe(item.pedidoId) : null };
}

export async function desfazerLancamentoAcao(itemId) {
  const negado = await negarSemAcessos(...PODE_LANCAR);
  if (negado) return negado;
  const resultado = await desfazerUltimoLancamento(String(itemId ?? ""));
  if (!resultado.ok) return resultado;
  revalidar();
  revalidatePath("/produtos");
  const item = await prisma.itemDoPedidoDeCompra.findUnique({ where: { id: String(itemId) }, select: { pedidoId: true } });
  return { ...resultado, pedido: item ? await pedidoParaQuemVe(item.pedidoId) : null };
}

/** "Enviar neste depósito" e "Reenviar": so os ajustes pendentes do produto vao ao Bling. */
export async function reenviarAoBlingAcao(produtoId, depositoId = null) {
  const negado = await negarSemAcessos(...PODE_LANCAR);
  if (negado) return negado;
  return reenviarPendentes(String(produtoId ?? ""), depositoId);
}

/** Envio do arquivo da proposta para o lote temporario (o Salvar do pedido o leva para a pasta dele). */
export async function enviarPropostaAcao(formData) {
  const negado = await negarSemAcesso("tela.compras.pedidos", "editar");
  if (negado) return negado;
  return guardarPropostaTemporaria(String(formData?.get("lote") ?? ""), formData?.get("arquivo"));
}

/** Lixeira da lista de pedidos: so rascunho e cancelado (a regra mora em `excluirPedido`). */
export async function excluirPedidoAcao(id) {
  const negado = await negarSemAcesso("tela.compras.pedidos", "excluir");
  if (negado) return negado;
  const resultado = await excluirPedido(String(id ?? ""));
  if (resultado.ok) revalidar();
  return resultado;
}

// ---------------------------------------------------------------------------
// AliExpress (spec 2026-10-28): casar a linha com o produto, trocar o produto e reenviar ao deposito Virtual
// ---------------------------------------------------------------------------

const PODE_CASAR = [
  ["tela.compras.pedidos", "editar"],
  ["acao.compras.casarAliExpress", "executar"],
];

async function pedidoDaLinha(linhaId) {
  const linha = await prisma.linhaAliExpress.findUnique({ where: { id: String(linhaId ?? "") }, select: { pedidoAliExpress: { select: { pedidoId: true } } } });
  return linha ? pedidoParaQuemVe(linha.pedidoAliExpress.pedidoId) : null;
}

/** "Casar": a linha do AliExpress vira item do pedido (produto + fator); devolve o pedido relido. */
export async function casarLinhaAliExpressAcao(linhaId, produtoId, fator) {
  const negado = await negarSemAcessos(...PODE_CASAR);
  if (negado) return negado;
  const resultado = await casarManual(String(linhaId ?? ""), String(produtoId ?? ""), fator);
  if (!resultado.ok) return resultado;
  revalidar();
  return { ...resultado, pedido: await pedidoDaLinha(linhaId) };
}

/** "Trocar produto": a linha volta a ficar sem produto (so sem estoque lancado). */
export async function desfazerCasamentoAliExpressAcao(linhaId) {
  const negado = await negarSemAcessos(...PODE_CASAR);
  if (negado) return negado;
  const resultado = await desfazerCasamento(String(linhaId ?? ""));
  if (!resultado.ok) return resultado;
  revalidar();
  return { ...resultado, pedido: await pedidoDaLinha(linhaId) };
}

/** "Reenviar ao Virtual" do aviso ambar. */
export async function reenviarAoVirtualAcao(linhaId) {
  const negado = await negarSemAcessos(...PODE_CASAR);
  if (negado) return negado;
  const resultado = await reenviarAoVirtual(String(linhaId ?? ""));
  if (!resultado.ok) return resultado;
  revalidar();
  return { ...resultado, pedido: await pedidoDaLinha(linhaId) };
}

// ---------------------------------------------------------------------------
// Comprovantes de pagamento (pedido do dono em 09/11/2026): anexados e excluidos na hora, em qualquer situacao do pedido
// ---------------------------------------------------------------------------

async function quemEsta() {
  const sessao = await sessaoDeAcessos().catch(() => null);
  return sessao?.login ? String(sessao.login) : sessao?.ambiente === "pc" ? "pc" : null;
}

/** Anexa UM comprovante (a tela manda um por vez); devolve a lista atualizada. */
export async function anexarComprovanteAcao(formData) {
  const negado = await negarSemAcesso("tela.compras.pedidos", "editar");
  if (negado) return negado;
  try {
    const resultado = await anexarComprovante(String(formData?.get("pedidoId") ?? ""), formData?.get("arquivo"), await quemEsta());
    if (resultado.ok) revalidar();
    return resultado;
  } catch (erro) {
    console.error("[compras] comprovante:", erro);
    return { ok: false, erro: "Não foi possível anexar o comprovante." };
  }
}

/** Exclui um comprovante (a tela confirma antes, com o nome); devolve a lista atualizada. */
export async function excluirComprovanteAcao(pedidoId, comprovanteId) {
  const negado = await negarSemAcesso("tela.compras.pedidos", "editar");
  if (negado) return negado;
  try {
    const resultado = await excluirComprovante(String(pedidoId ?? ""), String(comprovanteId ?? ""));
    if (resultado.ok) revalidar();
    return resultado;
  } catch (erro) {
    console.error("[compras] comprovante:", erro);
    return { ok: false, erro: "Não foi possível excluir o comprovante." };
  }
}

// ---------------------------------------------------------------------------
// Notas fiscais (pedido do dono em 11/11/2026): como os comprovantes, anexadas e excluidas na hora
// ---------------------------------------------------------------------------

/** Sem `dado.custo`, a lista volta sem o valor das notas. */
async function notasParaQuemVe(resultado) {
  if (!resultado?.ok || (await podeAgora("dado.custo", "ver"))) return resultado;
  return { ...resultado, notas: semValorDasNotas(resultado.notas) };
}

/** Anexa UMA nota (a tela manda uma por vez); o PDF traz o XML da SEFAZ junto. Devolve a lista atualizada. */
export async function anexarNotaFiscalAcao(formData) {
  const negado = await negarSemAcesso("tela.compras.pedidos", "editar");
  if (negado) return negado;
  try {
    const resultado = await anexarNotaAoPedido(String(formData?.get("pedidoId") ?? ""), formData?.get("arquivo"), { login: await quemEsta(), origem: "tela" });
    if (resultado.ok) revalidar();
    return notasParaQuemVe(resultado);
  } catch (erro) {
    console.error("[compras] nota fiscal:", erro);
    return { ok: false, erro: "Não foi possível anexar a nota fiscal." };
  }
}

/** Exclui uma nota (a tela confirma antes, com o nome); devolve a lista atualizada. */
export async function excluirNotaFiscalAcao(pedidoId, notaId) {
  const negado = await negarSemAcesso("tela.compras.pedidos", "editar");
  if (negado) return negado;
  try {
    const resultado = await excluirNotaFiscal(String(pedidoId ?? ""), String(notaId ?? ""));
    if (resultado.ok) revalidar();
    return notasParaQuemVe(resultado);
  } catch (erro) {
    console.error("[compras] nota fiscal:", erro);
    return { ok: false, erro: "Não foi possível excluir a nota fiscal." };
  }
}

// ---------------------------------------------------------------------------
// Compras do Mercado Livre (11/11/2026): o worker le a cada 30 min; o botao da lista le na hora
// ---------------------------------------------------------------------------

/** "Ler compras do ML": a mesma leitura do worker, agora. Devolve o resumo para o pop-up. */
export async function lerComprasDoMLAcao() {
  const negado = await negarSemAcesso("tela.compras.pedidos", "editar");
  if (negado) return negado;
  try {
    const resultado = await lerComprasDoML();
    // A nota pode ter chegado antes da compra: agora ela tem pedido.
    if (resultado.ok) await ligarSozinhas();
    if (resultado.ok) revalidar();
    return resultado;
  } catch (erro) {
    console.error("[compras] compras do ML:", erro);
    return { ok: false, erro: "Não foi possível ler as compras do ML." };
  }
}

// ---------------------------------------------------------------------------
// Rastreio da J&T (23/11/2026): o worker le a cada 6 h; o botao do bloco Frete le na hora (gasta 1 consulta do mes)
// ---------------------------------------------------------------------------

/** "Atualizar rastreio": consulta o PacoteVicio agora e devolve o pedido relido (ou o motivo, sem o documento). */
export async function atualizarRastreioAcao(pedidoId) {
  const negado = await negarSemAcesso("tela.compras.pedidos", "editar");
  if (negado) return negado;
  try {
    const lido = await atualizarRastreioDaCompra(String(pedidoId ?? ""));
    revalidar();
    return { ...lido, pedido: await pedidoParaQuemVe(pedidoId) };
  } catch (erro) {
    console.error("[compras] rastreio da J&T:", erro?.message ?? erro);
    return { ok: false, erro: "Não foi possível consultar o rastreio da J&T." };
  }
}
