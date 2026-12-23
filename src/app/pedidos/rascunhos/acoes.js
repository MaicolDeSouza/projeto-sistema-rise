"use server";

import { revalidatePath } from "next/cache";

import { negarSemAcesso, sessaoDeAcessos } from "@/lib/acessos/servidor";
import { buscarClientesParaVincular } from "@/lib/pedidos/banco";
import { projetarClientesDaBusca } from "@/lib/pedidos/projecao";
import { buscarProdutosParaORascunho, clonarVenda, criarRascunho, excluirRascunho, liberarRascunho, salvarRascunho } from "@/lib/pedidos/rascunho/banco";
import { conferirConfirmacao, confirmarVenda } from "@/lib/pedidos/rascunho/confirmar";

/**
 * As acoes do rascunho de venda (spec 2026-12-23-venda-editavel-design.md). Todas pedem `acao.pedidos.editar`; a regra
 * mora em `lib/pedidos/rascunho/`, onde o teste a alcanca sem o Next. So o Confirmar escreve no Bling, e la passam as duas
 * travas (`BLING_ESCRITA` e a lista de codigos) antes do envio.
 */

const ACESSO = ["acao.pedidos.editar", "executar"];
const ehNumero = (valor) => Number.isInteger(Number(valor)) && Number(valor) > 0;
const INVALIDO = { ok: false, erro: "Rascunho inválido." };

async function protegendo(trabalho) {
  try {
    return await trabalho();
  } catch (erro) {
    console.error("[rascunho de venda]", erro);
    return { ok: false, erro: "Não foi possível concluir. Tente de novo." };
  }
}

const quemEsta = async () => (await sessaoDeAcessos()).login ?? "pc";

/** "Nova venda": cria o rascunho em branco e devolve o numero para a tela abrir. */
export async function criarRascunhoAcao() {
  const negado = await negarSemAcesso(...ACESSO);
  if (negado) return negado;
  return protegendo(async () => {
    const criado = await criarRascunho({ quem: await quemEsta() });
    if (criado.ok) revalidatePath("/pedidos");
    return criado;
  });
}

/** "Clonar venda": o rascunho nasce com o cliente e os itens da venda. */
export async function clonarVendaAcao(pedidoId) {
  const negado = await negarSemAcesso(...ACESSO);
  if (negado) return negado;
  if (typeof pedidoId !== "string" || !pedidoId) return { ok: false, erro: "Venda inválida." };
  return protegendo(async () => {
    const criado = await clonarVenda(pedidoId, { quem: await quemEsta() });
    if (criado.ok) revalidatePath("/pedidos");
    return criado;
  });
}

export async function salvarRascunhoAcao(numero, entrada) {
  const negado = await negarSemAcesso(...ACESSO);
  if (negado) return negado;
  if (!ehNumero(numero)) return INVALIDO;
  return protegendo(() => salvarRascunho(numero, entrada));
}

export async function excluirRascunhoAcao(numero) {
  const negado = await negarSemAcesso(...ACESSO);
  if (negado) return negado;
  if (!ehNumero(numero)) return INVALIDO;
  return protegendo(async () => {
    const resultado = await excluirRascunho(numero);
    if (resultado.ok) revalidatePath("/pedidos");
    return resultado;
  });
}

export async function buscarProdutosDoRascunhoAcao(texto) {
  const negado = await negarSemAcesso(...ACESSO);
  if (negado) return { ...negado, produtos: [] };
  return protegendo(async () => {
    const { pode } = await sessaoDeAcessos();
    const produtos = await buscarProdutosParaORascunho(String(texto ?? "").slice(0, 80));
    // Localizacao e estoque exato sao dados de Acessos: saem no servidor para quem nao os ve.
    const verLocal = pode("dado.localizacao", "ver");
    const verEstoque = pode("dado.estoqueExato", "ver");
    return { ok: true, produtos: produtos.map((p) => ({ ...p, localizacao: verLocal ? p.localizacao : null, estoque: verEstoque ? p.estoque : null })) };
  });
}

export async function buscarClientesDoRascunhoAcao(texto) {
  const negado = await negarSemAcesso(...ACESSO);
  if (negado) return { ...negado, clientes: [] };
  return protegendo(async () => {
    const { pode } = await sessaoDeAcessos();
    return { ok: true, clientes: projetarClientesDaBusca(await buscarClientesParaVincular(String(texto ?? "").slice(0, 80)), pode) };
  });
}

/** "Liberar rascunho": o Confirmar ficou sem resposta do Bling e o operador conferiu la que o pedido nao existe. */
export async function liberarRascunhoAcao(numero) {
  const negado = await negarSemAcesso(...ACESSO);
  if (negado) return negado;
  if (!ehNumero(numero)) return INVALIDO;
  return protegendo(() => liberarRascunho(numero));
}

/** O que a janela do Confirmar mostra antes de enviar (so le). */
export async function conferirConfirmacaoAcao(numero) {
  const negado = await negarSemAcesso(...ACESSO);
  if (negado) return negado;
  if (!ehNumero(numero)) return INVALIDO;
  return protegendo(() => conferirConfirmacao(numero));
}

/** "Confirmar venda": cria o pedido no Bling. */
export async function confirmarVendaAcao(numero) {
  const negado = await negarSemAcesso(...ACESSO);
  if (negado) return negado;
  if (!ehNumero(numero)) return INVALIDO;
  return protegendo(async () => {
    const resultado = await confirmarVenda(numero);
    if (resultado.ok) revalidatePath("/pedidos");
    return resultado;
  });
}
