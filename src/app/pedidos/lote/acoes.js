"use server";

import { revalidatePath } from "next/cache";

import { saldoDoProvedorAcao } from "@/app/envios/acoes";
import { emitirNotaAcao, prepararEtiquetaAcao } from "@/app/pedidos/conferencia/acoes";
import { negarSemAcesso, sessaoDeAcessos } from "@/lib/acessos/servidor";
import { marcarImpressasPelosEnvios } from "@/lib/conferencia/paraImprimir";
import { prisma } from "@/lib/db";
import { linkDasEtiquetas } from "@/lib/frete/envios";
import { conferirExclusaoDaVenda, excluirVenda } from "@/lib/pedidos/excluir";
import { MAXIMO_DO_LOTE, etiquetaPreparada, lerLoteDeEtiquetas, lerLoteDeNotas, notaDaVenda } from "@/lib/pedidos/lote";

/**
 * As acoes das filas de nota e de etiqueta da lista de Vendas e do "Excluir venda" (24/12/2026). A fila roda na tela,
 * uma venda por chamada: emitir e comprar passam pelas MESMAS acoes da conferencia e do frete (travas, recusas e
 * acessos de la); aqui so a leitura de quem entra e o que a linha mostra.
 */

const INVALIDO = { ok: false, erro: "Pedido inválido." };
const ehId = (valor) => typeof valor === "string" && valor !== "" && valor.length <= 60;
const ehLista = (ids) => Array.isArray(ids) && ids.length > 0 && ids.length <= MAXIMO_DO_LOTE && ids.every(ehId);

async function protegendo(trabalho) {
  try {
    return await trabalho();
  } catch (erro) {
    console.error("[vendas em lote]", erro);
    return { ok: false, erro: "Não foi possível concluir. Tente de novo." };
  }
}

// Nota e etiqueta saem pela conferencia da venda: valem as duas permissoes, como nas acoes de la.
export async function lerLoteDeNotasAcao(ids) {
  const negado = (await negarSemAcesso("acao.pedidos.emitirNF", "executar")) ?? (await negarSemAcesso("acao.pedidos.conferir", "executar"));
  if (negado) return negado;
  if (!ehLista(ids)) return INVALIDO;
  return protegendo(() => lerLoteDeNotas(ids));
}

/** Emite a nota de UMA venda da fila e devolve so o que a linha mostra. */
export async function emitirNotaDoLoteAcao(pedidoId, conferenciaId) {
  const negado = (await negarSemAcesso("acao.pedidos.emitirNF", "executar")) ?? (await negarSemAcesso("acao.pedidos.conferir", "executar"));
  if (negado) return negado;
  if (!ehId(pedidoId) || !ehId(conferenciaId)) return INVALIDO;
  return protegendo(async () => {
    const dono = await prisma.conferenciaDeVenda.findUnique({ where: { id: conferenciaId }, select: { pedidoId: true } });
    if (dono?.pedidoId !== pedidoId) return INVALIDO;
    const resposta = await emitirNotaAcao(conferenciaId);
    if (!resposta?.ok) return { ok: false, erro: resposta?.erro ?? "A nota não foi emitida." };
    const nota = await notaDaVenda(pedidoId);
    revalidatePath("/pedidos");
    return { ok: true, numero: nota.numero, aguardando: Boolean(resposta.aguardando) || !nota.autorizada };
  });
}

export async function lerLoteDeEtiquetasAcao(ids) {
  const negado = (await negarSemAcesso("acao.envios.comprarEtiqueta", "executar")) ?? (await negarSemAcesso("acao.pedidos.conferir", "executar"));
  if (negado) return negado;
  if (!ehLista(ids)) return INVALIDO;
  return protegendo(async () => {
    const lote = await lerLoteDeEtiquetas(ids);
    const saldo = await saldoDoProvedorAcao();
    return { ...lote, saldo: saldo?.ok && typeof saldo.saldo === "number" ? saldo.saldo : null };
  });
}

/** Prepara a etiqueta de UMA venda (cota o servico vendido e confere o pacote): nada e comprado aqui. */
export async function prepararEtiquetaDoLoteAcao(conferenciaId) {
  const negado = (await negarSemAcesso("acao.envios.comprarEtiqueta", "executar")) ?? (await negarSemAcesso("acao.pedidos.conferir", "executar"));
  if (negado) return negado;
  if (!ehId(conferenciaId)) return INVALIDO;
  return protegendo(async () => {
    const resposta = await prepararEtiquetaAcao(conferenciaId);
    if (!resposta?.ok || !resposta.envioId) return { ok: false, erro: resposta?.erro ?? "Não foi possível preparar a etiqueta." };
    const preparada = await etiquetaPreparada(resposta.envioId);
    return preparada ? { ok: true, ...preparada } : { ok: false, erro: "Não foi possível preparar a etiqueta." };
  });
}

/** Um link so com todas as etiquetas compradas na fila ("Imprimir as prontas"). */
export async function imprimirEtiquetasDoLoteAcao(envioIds) {
  const negado = (await negarSemAcesso("acao.envios.comprarEtiqueta", "executar")) ?? (await negarSemAcesso("acao.pedidos.conferir", "executar"));
  if (negado) return negado;
  if (!ehLista(envioIds)) return INVALIDO;
  return protegendo(async () => {
    const link = await linkDasEtiquetas(envioIds);
    if (link.ok) {
      const sessao = await sessaoDeAcessos();
      await marcarImpressasPelosEnvios(envioIds, { login: sessao?.login ?? null });
      revalidatePath("/pedidos");
    }
    return link;
  });
}

export async function conferirExclusaoDaVendaAcao(id) {
  const negado = await negarSemAcesso("acao.pedidos.editar", "executar");
  if (negado) return negado;
  if (!ehId(id)) return INVALIDO;
  return protegendo(() => conferirExclusaoDaVenda(id));
}

/** "Excluir venda": exclui o pedido no Bling e tira a venda do Rise. Sem desfazer. */
export async function excluirVendaAcao(id) {
  const negado = await negarSemAcesso("acao.pedidos.editar", "executar");
  if (negado) return negado;
  if (!ehId(id)) return INVALIDO;
  return protegendo(async () => {
    const resultado = await excluirVenda(id);
    if (resultado.ok) revalidatePath("/pedidos");
    return resultado;
  });
}
