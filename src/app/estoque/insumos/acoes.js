"use server";

import { revalidatePath } from "next/cache";

import { executarComAcesso } from "@/lib/acessos/servidor";
import { gravarAjusteDeEstoque } from "@/lib/ajusteRapido";
import { prisma } from "@/lib/db";
import { desfazerTrocaDoRibbon, trocarRibbon } from "@/lib/insumos/lista";

/**
 * Estoque > Insumos: o ajuste de estoque do insumo e a troca do ribbon. Insumo so existe no Rise: nada aqui le nem
 * escreve no Bling (o Ajustar estoque da lista de Produtos le o saldo la e envia o ajuste; este nao).
 */

const RECURSO = "tela.estoque.insumos";
const CAMINHO = "/estoque/insumos";
const quem = (sessao) => (sessao?.login ? String(sessao.login) : "pc");

const NAO_E_INSUMO = { ok: false, erro: "Insumo não encontrado. Recarregue a página." };

async function insumo(id) {
  return prisma.produto.findFirst({ where: { id: String(id ?? ""), insumo: true }, select: { id: true, estoque: true } });
}

/** O saldo que o popup Ajustar estoque mostra ao abrir: o do Rise, lido na hora (a lista pode estar velha). */
export async function lerSaldoDoInsumoAcao(id) {
  return executarComAcesso(RECURSO, "editar", async () => {
    const produto = await insumo(id);
    if (!produto) return NAO_E_INSUMO;
    return { estoque: produto.estoque, noBling: false };
  });
}

export async function ajustarEstoqueDoInsumoAcao(id, dados = {}) {
  return executarComAcesso(RECURSO, "editar", async () => {
    const produto = await insumo(id);
    if (!produto) return NAO_E_INSUMO;
    // So os quatro campos do popup: `doSistema` (os motivos da baixa automatica) nunca vem da tela.
    const resultado = await gravarAjusteDeEstoque(produto.id, {
      tipo: dados?.tipo,
      quantidade: dados?.quantidade,
      motivo: dados?.motivo,
      observacao: dados?.observacao,
    });
    revalidatePath(CAMINHO);
    if (!resultado.ok) return resultado;
    return { estoque: resultado.saldoNovo, saldoAnterior: resultado.saldoAnterior };
  });
}

export async function trocarRibbonAcao(id) {
  return executarComAcesso(RECURSO, "editar", async (sessao) => {
    const resultado = await trocarRibbon(String(id ?? ""), quem(sessao));
    revalidatePath(CAMINHO);
    return resultado;
  });
}

export async function desfazerTrocaDoRibbonAcao(id) {
  return executarComAcesso(RECURSO, "editar", async () => {
    const resultado = await desfazerTrocaDoRibbon(String(id ?? ""));
    revalidatePath(CAMINHO);
    return resultado;
  });
}
