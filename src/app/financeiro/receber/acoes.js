"use server";

import { revalidatePath } from "next/cache";

import { negarSemAcessos, sessaoDeAcessos } from "@/lib/acessos/servidor";
import { comAtividade } from "@/lib/atividades/banco";
import { anexarNaConta, excluirAnexo } from "@/lib/financeiro/arquivos";
import {
  DESCRITOR_DA_CONFIG,
  DESCRITOR_DE_CRIAR,
  descritorDaConta,
  descritorDaContaBancaria,
  descritorDoAnexoExcluido,
  descritorDoDesfazer,
  descritorDoLote,
  descritorDoRecebimento,
} from "@/lib/financeiro/atividades";
import { MAXIMO_DO_LOTE, desfazerBaixa, receberConta, receberContas } from "@/lib/financeiro/baixa";
import { anotarCobranca, cancelarConta, criarContasManuais, editarConta, lerConta, salvarConfigFinanceira, salvarContaBancaria } from "@/lib/financeiro/banco";
import { buscarClientesParaVincular } from "@/lib/pedidos/banco";
import { projetarClientesDaBusca } from "@/lib/pedidos/projecao";

/**
 * As acoes de Contas a receber (spec 2026-12-25-contas-a-receber-design.md, secoes 7, 8 e 10). As regras moram em
 * `lib/financeiro/`, as mesmas do MCP; aqui so o acesso, o registro de atividades e a revalidacao. Os argumentos vem do
 * navegador: ids viram texto e os dados passam campo a campo.
 */

const VER = [["dado.financeiro", "ver"], ["tela.financeiro.receber", "ver"]];
const EDITAR = [["dado.financeiro", "ver"], ["tela.financeiro.receber", "editar"]];
const EXCLUIR = [["dado.financeiro", "ver"], ["tela.financeiro.receber", "excluir"]];
const BAIXAR = [["dado.financeiro", "ver"], ["acao.financeiro.baixar", "executar"]];

const comoId = (valor) => String(valor ?? "");
/** Quem fez, como fica gravado na baixa, no anexo e na cobranca. */
const quemFez = async () => (await sessaoDeAcessos()).login ?? "pc";

/**
 * O fim de toda acao que grava. A falha de verdade fica no registro (`comAtividade` a anota e relanca) e a pessoa le uma frase,
 * nao o erro cru do React. Sem "tente de novo" as cegas: o recebimento pode ter entrado antes da falha.
 */
async function concluir(acao) {
  try {
    const resultado = await acao();
    // Mesmo recusada: "o valor que falta mudou" quer dizer que a lista desta pessoa esta velha.
    revalidatePath("/financeiro");
    revalidatePath("/financeiro/receber");
    revalidatePath("/pedidos/[id]", "page");
    return resultado;
  } catch (erro) {
    console.error("[financeiro]", erro);
    return { ok: false, incerta: true, erro: "Não foi possível concluir. Confira a conta antes de tentar de novo." };
  }
}

/** A conta inteira para a janela: baixas (as desfeitas tambem), anexos e cobrancas. */
export async function lerContaAcao(id) {
  const negado = await negarSemAcessos(...VER);
  if (negado) return negado;
  const conta = await lerConta(comoId(id));
  return conta ? { ok: true, conta } : { ok: false, erro: "Conta não encontrada." };
}

/** Os clientes do Rise para a conta criada a mao, pelo nome ou CPF/CNPJ. Sem ir ao Bling: aqui so se liga a um cadastro. */
export async function buscarClientesAcao(texto) {
  const negado = await negarSemAcessos(...EDITAR);
  if (negado) return { ...negado, clientes: [] };
  const { pode } = await sessaoDeAcessos();
  return { ok: true, clientes: projetarClientesDaBusca(await buscarClientesParaVincular(String(texto ?? "").slice(0, 80)), pode) };
}

/** `dados.faltaVista`: o que faltava na tela. Mudou entre abrir e confirmar, a recusa volta com `mudou: true`. */
export async function receberContaAcao(id, dados) {
  return concluir(() =>
    comAtividade("conta.receber", descritorDoRecebimento(id), async () => (await negarSemAcessos(...BAIXAR)) ?? receberConta(comoId(id), dados ?? {}, await quemFez())),
  );
}

/** Recebe o que falta de cada uma; `dados.faltaVista` e um mapa id -> o que faltava na tela. */
export async function receberContasAcao(ids, dados) {
  return concluir(async () => {
    const negado = await negarSemAcessos(...BAIXAR);
    const escolhidas = [...new Set([ids ?? []].flat().map(comoId))];
    // Lote barrado (sem acesso ou grande demais) nao le conta nenhuma so para o registro.
    const paraLer = negado || escolhidas.length > MAXIMO_DO_LOTE ? [] : escolhidas;
    return comAtividade("conta.receberLote", descritorDoLote(paraLer, escolhidas.length), async () => negado ?? receberContas(escolhidas, dados ?? {}, await quemFez()));
  });
}

export async function desfazerBaixaAcao(baixaId) {
  return concluir(() =>
    comAtividade("conta.desfazerBaixa", descritorDoDesfazer(baixaId), async () => (await negarSemAcessos(...BAIXAR)) ?? desfazerBaixa(comoId(baixaId), await quemFez())),
  );
}

export async function criarContasAcao(dados) {
  return concluir(() => comAtividade("conta.criar", DESCRITOR_DE_CRIAR, async () => (await negarSemAcessos(...EDITAR)) ?? criarContasManuais(dados ?? {}, await quemFez())));
}

export async function editarContaAcao(id, dados) {
  const descritor = descritorDaConta(id, (conta, resultado) => `${resultado?.ok ? "Editou" : "Tentou editar"} a conta ${conta}`);
  return concluir(() => comAtividade("conta.editar", descritor, async () => (await negarSemAcessos(...EDITAR)) ?? editarConta(comoId(id), dados ?? {})));
}

export async function cancelarContaAcao(id, motivo) {
  const descritor = descritorDaConta(id, (conta, resultado) => `${resultado?.ok ? "Cancelou" : "Tentou cancelar"} a conta ${conta}`);
  return concluir(() => comAtividade("conta.cancelar", descritor, async () => (await negarSemAcessos(...EXCLUIR)) ?? cancelarConta(comoId(id), motivo)));
}

export async function anotarCobrancaAcao(id, dados) {
  const frase = (conta, resultado) => `${resultado?.ok ? "Anotou cobrança" : "Tentou anotar cobrança"} na conta ${conta}`;
  const descritor = descritorDaConta(id, frase, ({ cobranca }) => ({ cobranca: cobranca.texto }));
  return concluir(() => comAtividade("conta.cobranca", descritor, async () => (await negarSemAcessos(...EDITAR)) ?? anotarCobranca(comoId(id), dados ?? {}, await quemFez())));
}

/** `FormData` com `contaId`, `tipo` (BOLETO, COMPROVANTE, OUTRO) e `arquivo`. */
export async function anexarAcao(formData) {
  const id = comoId(formData?.get?.("contaId"));
  const descritor = descritorDaConta(id, (conta, resultado) => `${resultado?.ok ? "Anexou" : "Tentou anexar"} um arquivo na conta ${conta}`, ({ anexo }) => ({ anexo: anexo.nomeOriginal, tipo: anexo.tipo }));
  return concluir(() => comAtividade("conta.anexar", descritor, async () => (await negarSemAcessos(...EDITAR)) ?? anexarDoFormulario(id, formData)));
}

async function anexarDoFormulario(id, formData) {
  const arquivo = formData?.get?.("arquivo");
  const bytes = typeof arquivo?.arrayBuffer === "function" ? Buffer.from(await arquivo.arrayBuffer()) : null;
  return anexarNaConta(id, { bytes, nomeOriginal: arquivo?.name, tipo: formData?.get?.("tipo") }, await quemFez());
}

export async function excluirAnexoAcao(id) {
  return concluir(() => comAtividade("conta.excluirAnexo", descritorDoAnexoExcluido(id), async () => (await negarSemAcessos(...EDITAR)) ?? excluirAnexo(id)));
}

export async function salvarContaBancariaAcao(dados) {
  return concluir(() => comAtividade("conta.bancaria", descritorDaContaBancaria(dados), async () => (await negarSemAcessos(...EDITAR)) ?? salvarContaBancaria(dados ?? {})));
}

export async function salvarConfigFinanceiraAcao(dados) {
  return concluir(() => comAtividade("conta.config", DESCRITOR_DA_CONFIG, async () => (await negarSemAcessos(...EDITAR)) ?? salvarConfigFinanceira(dados ?? {})));
}
