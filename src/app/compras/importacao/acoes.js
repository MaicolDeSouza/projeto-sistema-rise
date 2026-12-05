"use server";

import { revalidatePath } from "next/cache";

import { negarSemAcesso } from "@/lib/acessos/servidor";
import { criarEstudo, excluirAliquota, excluirEstudo, restaurarEstudo, salvarAliquota } from "@/lib/importacao/banco";
import { lerNumeroBrasileiro, percentualParaFracao } from "@/lib/importacao/numeros";

/** Acoes das telas Estudos de importacao e Aliquotas por NCM. So exporta funcao assincrona (modulo "use server"). */

const RECURSO = "tela.compras.importacao";

// As mensagens que o banco lanca com `new Error(texto)` ja sao para a pessoa; erro do Prisma ou de rede tem outro nome.
const mensagemDe = (erro, padrao) => (erro?.name === "Error" && erro.message ? erro.message : padrao);

export async function novoEstudoAcao({ titulo, fornecedorId } = {}) {
  const negado = await negarSemAcesso(RECURSO, "editar");
  if (negado) return negado;
  try {
    const { id, numero } = await criarEstudo({ titulo, fornecedorId: fornecedorId || null });
    revalidatePath("/compras", "layout");
    return { ok: true, id, numero };
  } catch (erro) {
    console.error("[importacao] novo estudo falhou:", erro);
    return { ok: false, erro: mensagemDe(erro, "Não foi possível criar o estudo agora.") };
  }
}

export async function excluirEstudoAcao(id) {
  const negado = await negarSemAcesso(RECURSO, "excluir");
  if (negado) return negado;
  try {
    await excluirEstudo(id);
    revalidatePath("/compras", "layout");
    return { ok: true };
  } catch (erro) {
    console.error("[importacao] excluir estudo falhou:", erro);
    return { ok: false, erro: "Não foi possível excluir o estudo." };
  }
}

export async function restaurarEstudoAcao(id) {
  const negado = await negarSemAcesso(RECURSO, "editar");
  if (negado) return negado;
  try {
    await restaurarEstudo(id);
    revalidatePath("/compras", "layout");
    return { ok: true };
  } catch (erro) {
    console.error("[importacao] restaurar estudo falhou:", erro);
    return { ok: false, erro: "Não foi possível desfazer a exclusão." };
  }
}

const CAMPOS_DE_PERCENTUAL = [
  ["ii", "II"],
  ["ipi", "IPI"],
  ["pis", "PIS"],
  ["cofins", "COFINS"],
  ["icms", "ICMS"],
];

/** `dados` traz os percentuais como a pessoa digitou ("10,8"); aqui viram fracao (0,108). Vazio vale 0. */
export async function salvarAliquotaAcao(dados = {}) {
  const negado = await negarSemAcesso(RECURSO, "editar");
  if (negado) return negado;
  const fracoes = {};
  for (const [campo, rotulo] of CAMPOS_DE_PERCENTUAL) {
    const texto = String(dados[campo] ?? "").replace("%", "").trim();
    if (!texto) {
      fracoes[campo] = 0;
      continue;
    }
    const n = lerNumeroBrasileiro(texto);
    if (n === null) return { ok: false, erro: `O ${rotulo} precisa ser um número, como 10,8.` };
    fracoes[campo] = percentualParaFracao(n);
  }
  try {
    await salvarAliquota({ ncm: dados.ncm, observacao: dados.observacao, ...fracoes });
    revalidatePath("/compras", "layout");
    return { ok: true };
  } catch (erro) {
    console.error("[importacao] salvar aliquota falhou:", erro);
    return { ok: false, erro: mensagemDe(erro, "Não foi possível salvar o NCM.") };
  }
}

export async function excluirAliquotaAcao(ncm) {
  const negado = await negarSemAcesso(RECURSO, "excluir");
  if (negado) return negado;
  try {
    await excluirAliquota(ncm);
    revalidatePath("/compras", "layout");
    return { ok: true };
  } catch (erro) {
    console.error("[importacao] excluir aliquota falhou:", erro);
    return { ok: false, erro: "Não foi possível excluir o NCM." };
  }
}
