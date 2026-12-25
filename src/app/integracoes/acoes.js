"use server";

import { negarSemAcessos, podeAgora } from "@/lib/acessos/servidor";

import { revalidatePath } from "next/cache";

import { comAtividade } from "@/lib/atividades/banco";
import { gerarChaveDaExtensao } from "@/lib/compras/aliexpress/chave";
import { gerarChaveDaExtensao as gerarChaveDaExtensaoLightBurn } from "@/lib/ferramentas/licencas/chave";
import { marcarFornecedorDoAliExpress } from "@/lib/compras/aliexpress/fornecedor";
import { desconectar, registrarTeste } from "@/lib/integracoes/conexoes";
import { obterConector } from "@/lib/integracoes/registro";
import { ligarNotificacoesLI } from "@/lib/pedidos/webhooksLI";

/**
 * Server Actions da tela de Integracoes.
 *
 * Devolvem apenas metadados: nenhum token ou chave atravessa a fronteira
 * servidor/cliente.
 */

export async function testarConexao(servicoId) {
  const negado = await negarSemAcessos(["tela.integracoes", "editar"]);
  if (negado) return negado;
  const conector = obterConector(servicoId);
  if (!conector) return { ok: false, erro: "Conector desconhecido." };

  let resultado;
  try {
    resultado = await conector.testar();
  } catch (erro) {
    resultado = { ok: false, erro: erro.message };
  }

  await registrarTeste(servicoId, {
    ok: resultado.ok,
    conta: resultado.conta,
    erro: resultado.erro,
  });

  // O detalhe de alguns testes e dado sensivel (o saldo do Pagali): quem nao o ve sabe so que conectou.
  if (conector.detalheExige && !(await podeAgora(conector.detalheExige, "ver"))) resultado = { ...resultado, detalhe: null };

  revalidatePath("/integracoes");
  return resultado;
}

/**
 * A chave do Pagali pode mover dinheiro: guardar e remover vao para o registro de atividades (quem e quando, nunca o valor).
 * Os outros conectores seguem sem registro.
 */
const registraChave = (servicoId) => servicoId === "PAGALI";
const descritorDaChave = (feito, tentou) => ({ linha: (resultado) => ({ resumo: resultado?.ok ? feito : tentou }) });

export async function salvarChavesAction(servicoId, formData) {
  const guardar = async () => (await negarSemAcessos(["tela.integracoes", "editar"])) ?? guardarChaves(servicoId, formData);
  // So o guardar entra no registro: o teste que vem depois pode falhar com a chave ja guardada.
  const guardado = registraChave(servicoId) ? await comAtividade("integracao.pagali.guardar", descritorDaChave("Chave do Pagali guardada", "Tentou guardar a chave do Pagali"), guardar) : await guardar();
  if (!guardado.ok) return guardado;
  return testarConexao(servicoId);
}

async function guardarChaves(servicoId, formData) {
  const conector = obterConector(servicoId);
  const salvar = conector?.salvarCredenciais ?? conector?.salvarChaves;
  if (!salvar) {
    return { ok: false, erro: "Este conector não recebe credenciais nesta tela." };
  }

  const valores = Object.fromEntries(
    conector.campos.map((campo) => [
      campo.nome,
      String(formData.get(campo.nome) ?? "").trim(),
    ]),
  );

  const vazios = conector.campos.filter((campo) => !valores[campo.nome]);
  if (vazios.length) {
    return {
      ok: false,
      erro: `Preencha: ${vazios.map((campo) => campo.rotulo).join(", ")}`,
    };
  }

  try {
    await salvar(valores);
  } catch (erro) {
    return { ok: false, erro: erro.message };
  }

  revalidatePath("/integracoes");
  return { ok: true };
}

export async function desconectarAction(servicoId) {
  const remover = async () => (await negarSemAcessos(["tela.integracoes", "editar"])) ?? removerChaves(servicoId);
  return registraChave(servicoId) ? comAtividade("integracao.pagali.remover", descritorDaChave("Chave do Pagali removida", "Tentou remover a chave do Pagali"), remover) : remover();
}

async function removerChaves(servicoId) {
  await desconectar(servicoId);
  revalidatePath("/integracoes");
  return { ok: true };
}

/**
 * Cartao AliExpress: gera a chave da extensao "Rise AliExpress". A chave volta UMA vez, para a tela mostrar e copiar;
 * o banco guarda so o hash, e gerar de novo invalida a anterior.
 */
export async function gerarChaveAliExpressAcao() {
  const negado = await negarSemAcessos(["tela.integracoes", "editar"]);
  if (negado) return negado;
  const { chave } = await gerarChaveDaExtensao();
  revalidatePath("/integracoes");
  return { ok: true, chave };
}

/**
 * Cartao LightBurn (Licencas Softwares, 05/11/2026): gera a chave da extensao "Rise LightBurn", igual a do AliExpress.
 * A chave volta UMA vez, para a tela mostrar e copiar; o banco guarda so o hash.
 */
export async function gerarChaveLightBurnAcao() {
  const negado = await negarSemAcessos(["tela.integracoes", "editar"]);
  if (negado) return negado;
  const { chave } = await gerarChaveDaExtensaoLightBurn();
  revalidatePath("/integracoes");
  return { ok: true, chave };
}

/**
 * Cartao da Loja Integrada: "Ligar notificacoes" de pedidos (fase 2 dos Pedidos de venda). Cadastra a URL publica do
 * Rise na LI com um token novo; o token nao volta para a tela.
 */
export async function ligarNotificacoesLIAcao() {
  const negado = await negarSemAcessos(["tela.integracoes", "editar"]);
  if (negado) return negado;
  const resultado = await ligarNotificacoesLI();
  if (resultado.ok) revalidatePath("/integracoes");
  return resultado.ok ? { ok: true, ligadasEm: resultado.ligadasEm.toISOString() } : resultado;
}

/** Cartao AliExpress: qual fornecedor recebe as compras do AliExpress. */
export async function marcarFornecedorAliExpressAcao(fornecedorId) {
  const negado = await negarSemAcessos(["tela.integracoes", "editar"]);
  if (negado) return negado;
  const resultado = await marcarFornecedorDoAliExpress(fornecedorId);
  if (resultado.ok) revalidatePath("/integracoes");
  return resultado;
}
