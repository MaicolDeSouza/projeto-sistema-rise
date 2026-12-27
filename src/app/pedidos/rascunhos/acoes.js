"use server";

import { revalidatePath } from "next/cache";

import { negarSemAcesso, sessaoDeAcessos } from "@/lib/acessos/servidor";
import { comACaminho } from "@/lib/compras/estoqueVirtual";
import { buscarClientesParaVincular } from "@/lib/pedidos/banco";
import { projetarClientesDaBusca } from "@/lib/pedidos/projecao";
import { buscarClienteParaProposta, copiarContatoDoBling } from "@/lib/propostas/cliente";
import { buscarProdutosParaORascunho, clienteParaATela, clonarVenda, criarRascunho, excluirRascunho, liberarRascunho, salvarRascunho } from "@/lib/pedidos/rascunho/banco";
import { conferirConfirmacao, confirmarVenda } from "@/lib/pedidos/rascunho/confirmar";
import { abrirEdicao, conferirEdicao, desfazerEdicao, salvarEdicaoNoBling } from "@/lib/pedidos/rascunho/editar";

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

/** Foto do item sem cadastro: grava na pasta do rascunho e devolve o nome; o item so a guarda no proximo Salvar. */
export async function enviarFotoDoItemAcao(formData) {
  const negado = await negarSemAcesso(...ACESSO);
  if (negado) return negado;
  return protegendo(async () => {
    const { gravarFotoDoItem } = await import("@/lib/pedidos/rascunho/fotos");
    return gravarFotoDoItem(String(formData.get("numero") ?? ""), formData.get("foto"));
  });
}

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
    const comCompras = await comACaminho(produtos, { pode: verEstoque, campo: "id" });
    return { ok: true, produtos: comCompras.map((p) => ({ ...p, localizacao: verLocal ? p.localizacao : null, estoque: verEstoque ? p.estoque : null })) };
  });
}

/**
 * A busca do cliente da venda, igual a da proposta (pedido do dono em 23/12/2026): o Rise primeiro, depois o Bling. Os do
 * Rise passam pela projecao do acesso (documento so para quem ve dado pessoal); os do Bling sao os que o Rise ainda nao tem.
 */
export async function buscarClienteDaVendaAcao(texto) {
  const vazio = { rise: [], bling: [], erroBling: null };
  const negado = await negarSemAcesso(...ACESSO);
  if (negado) return vazio;
  const termo = String(texto ?? "").slice(0, 80);
  try {
    const { pode } = await sessaoDeAcessos();
    const [rise, comBling] = await Promise.all([buscarClientesParaVincular(termo), buscarClienteParaProposta(termo)]);
    const jaNoRise = new Set(rise.map((c) => c.id));
    // O que a busca da proposta achou no Rise e a dos pedidos nao (nome fantasia) entra sem o nivel.
    const outros = comBling.rise.filter((c) => !jaNoRise.has(c.id)).map((c) => ({ id: c.id, nome: c.nome, documento: c.documento, nivel: null }));
    return { rise: projetarClientesDaBusca([...rise, ...outros], pode), bling: pode("dado.pessoalDoCliente", "ver") ? comBling.bling : comBling.bling.map((c) => ({ ...c, documento: null })), erroBling: comBling.erroBling };
  } catch (erro) {
    console.error("[rascunho de venda] busca do cliente:", erro);
    return { ...vazio, erroBling: "A busca falhou. Tente de novo." };
  }
}

/** O cliente escolhido na venda que se edita na propria tela (24/12/2026), como o cartao le; sem dado pessoal para quem nao o ve. */
export async function clienteDaVendaAcao(clienteId) {
  const negado = await negarSemAcesso(...ACESSO);
  if (negado) return negado;
  if (typeof clienteId !== "string" || !clienteId) return { ok: false, erro: "Cliente inválido." };
  return protegendo(async () => {
    const cliente = await clienteParaATela(clienteId);
    if (!cliente) return { ok: false, erro: "Cliente não encontrado." };
    const { pode } = await sessaoDeAcessos();
    return { ok: true, cliente: JSON.parse(JSON.stringify(pode("dado.pessoalDoCliente", "ver") ? cliente : { id: cliente.id, nome: cliente.nome, nivel: cliente.nivel, enderecos: [] })) };
  });
}

/** Escolher um contato do Bling na busca: copia para o cadastro do Rise. Sem CPF/CNPJ nao entra (a venda nao tem cliente provisorio). */
export async function usarContatoDoBlingNaVendaAcao(blingId) {
  const negado = await negarSemAcesso(...ACESSO);
  if (negado) return negado;
  return protegendo(async () => {
    const resultado = await copiarContatoDoBling(String(blingId ?? "").replace(/\D/g, ""));
    if (!resultado.ok) return resultado;
    if (!resultado.clienteId) return { ok: false, erro: "Este contato do Bling não tem CPF/CNPJ. Complete o cadastro dele no Bling ou cadastre o cliente no Rise." };
    return { ok: true, cliente: { id: resultado.clienteId } };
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
    const resultado = await confirmarVenda(numero, { quem: await quemEsta() });
    if (resultado.ok) revalidatePath("/pedidos");
    return resultado;
  });
}

/**
 * "Editar venda" (entrega 2, 23/12/2026): so a venda do Bling, sem nota, nao enviada e nao cancelada. Le o pedido no Bling e
 * abre o rascunho com ele; nada e escrito ate o "Salvar no Bling".
 */
export async function editarVendaAcao(pedidoId) {
  const negado = await negarSemAcesso(...ACESSO);
  if (negado) return negado;
  if (typeof pedidoId !== "string" || !pedidoId) return { ok: false, erro: "Venda inválida." };
  return protegendo(async () => {
    const aberta = await abrirEdicao(pedidoId, { quem: await quemEsta() });
    if (aberta.ok) revalidatePath("/pedidos");
    return aberta;
  });
}

/**
 * A venda do Bling abre ja editavel (24/12/2026): na primeira mudanca a tela pede o registro de trabalho, criado com o
 * pedido de AGORA no Bling. Recusa se o pedido mudou la desde que a tela abriu (`assinatura`). Nada e escrito no Bling.
 */
export async function abrirEdicaoNaVendaAcao(pedidoId, assinatura) {
  const negado = await negarSemAcesso(...ACESSO);
  if (negado) return negado;
  if (typeof pedidoId !== "string" || !pedidoId || typeof assinatura !== "string") return { ok: false, erro: "Venda inválida." };
  return protegendo(async () => abrirEdicao(pedidoId, { quem: await quemEsta(), nova: true, assinatura }));
}

/** O que a janela do "Salvar no Bling" mostra antes de enviar (so le). */
export async function conferirEdicaoAcao(numero) {
  const negado = await negarSemAcesso(...ACESSO);
  if (negado) return negado;
  if (!ehNumero(numero)) return INVALIDO;
  return protegendo(() => conferirEdicao(numero));
}

/** "Salvar no Bling": altera o pedido de venda no Bling (as duas travas do Bling passam la dentro, antes do envio). */
export async function salvarEdicaoNoBlingAcao(numero) {
  const negado = await negarSemAcesso(...ACESSO);
  if (negado) return negado;
  if (!ehNumero(numero)) return INVALIDO;
  return protegendo(async () => {
    const resultado = await salvarEdicaoNoBling(numero, { quem: await quemEsta() });
    if (resultado.ok) revalidatePath("/pedidos");
    return resultado;
  });
}

/** "Desfazer alteração": devolve ao Bling o pedido como era antes da edicao. */
export async function desfazerEdicaoAcao(numero) {
  const negado = await negarSemAcesso(...ACESSO);
  if (negado) return negado;
  if (!ehNumero(numero)) return INVALIDO;
  return protegendo(async () => {
    const resultado = await desfazerEdicao(numero, { quem: await quemEsta() });
    if (resultado.ok) revalidatePath("/pedidos");
    return resultado;
  });
}
