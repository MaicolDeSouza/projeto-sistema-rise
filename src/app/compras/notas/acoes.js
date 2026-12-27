"use server";

import { revalidatePath } from "next/cache";

import { negarSemAcesso, sessaoDeAcessos } from "@/lib/acessos/servidor";
import { buscarPedidosParaNota, desfazerLigacao, ligarNota, marcarSemPedido } from "@/lib/compras/sefaz/banco";
import { lerNotasDaSefaz } from "@/lib/compras/sefaz/leitura";

/** As acoes de Compras › Notas fiscais. As regras moram em `lib/compras/sefaz/`, as mesmas do worker e do MCP. */

const revalidar = () => revalidatePath("/compras", "layout");

async function fazer(oQue, trabalho) {
  try {
    const sessao = await sessaoDeAcessos();
    const resultado = await trabalho({ login: sessao.login ?? "pc", nome: sessao.usuario?.nome ?? null });
    revalidar();
    return resultado;
  } catch (erro) {
    console.error(`[compras] ${oQue}:`, erro?.message ?? erro);
    return { ok: false, erro: "Não foi possível concluir. Tente de novo." };
  }
}

export async function lerNotasAgoraAcao() {
  const negado = await negarSemAcesso("tela.compras.pedidos", "editar");
  if (negado) return negado;
  return fazer("notas da SEFAZ", () => lerNotasDaSefaz());
}

export async function ligarNotaAcao(notaId, pedidoId) {
  const negado = await negarSemAcesso("tela.compras.pedidos", "editar");
  if (negado) return negado;
  return fazer("ligar nota", (quem) => ligarNota(String(notaId ?? ""), String(pedidoId ?? ""), quem));
}

export async function desfazerLigacaoAcao(notaId) {
  const negado = await negarSemAcesso("tela.compras.pedidos", "editar");
  if (negado) return negado;
  return fazer("desfazer nota", (quem) => desfazerLigacao(String(notaId ?? ""), quem));
}

export async function marcarSemPedidoAcao(notaId, sim) {
  const negado = await negarSemAcesso("tela.compras.pedidos", "editar");
  if (negado) return negado;
  return fazer("nota sem pedido", (quem) => marcarSemPedido(String(notaId ?? ""), sim === true, quem));
}

export async function buscarPedidosParaNotaAcao(termo) {
  const negado = await negarSemAcesso("tela.compras.pedidos", "editar");
  if (negado) return negado;
  const sessao = await sessaoDeAcessos();
  const pedidos = await buscarPedidosParaNota(String(termo ?? "").slice(0, 120));
  return { ok: true, pedidos: sessao.pode("dado.custo", "ver") ? pedidos : pedidos.map((pedido) => ({ ...pedido, total: null })) };
}
