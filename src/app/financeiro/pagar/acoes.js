"use server";

import { revalidatePath } from "next/cache";

import { negarSemAcessos, sessaoDeAcessos } from "@/lib/acessos/servidor";
import { comAtividade } from "@/lib/atividades/banco";
import { recusa } from "@/lib/financeiro/banco";
import { anexarNaContaAPagar, anexosDoPedidoDeCompra, excluirAnexoDaContaAPagar } from "@/lib/financeiro/pagar/arquivos";
import {
  DESCRITOR_DA_CONFIG_DO_A_PAGAR,
  DESCRITOR_DE_CRIAR_A_PAGAR,
  descritorDaCategoria,
  descritorDaContaAPagar,
  descritorDaContaFixa,
  descritorDaSituacaoDaContaFixa,
  descritorDoAnexoAPagarExcluido,
  descritorDoCartao,
  descritorDoDesfazerAPagar,
  descritorDoLoteAPagar,
  descritorDoPadraoDoSite,
  descritorDoPagamento,
} from "@/lib/financeiro/pagar/atividades";
import { buscarFornecedores, buscarPedidosDeCompra, cancelarContaAPagar, criarContasAPagarManuais, editarContaAPagar, lerContaAPagar, reabrirContaAPagar, salvarCategoria, salvarConfigDoAPagar } from "@/lib/financeiro/pagar/banco";
import { salvarCartao, salvarPadraoDoSite } from "@/lib/financeiro/pagar/cartoes";
import { impostoDoMes } from "@/lib/financeiro/pagar/imposto";
import { ajustarFatura, devolverContaAFatura, excluirAjusteDaFatura, tirarContaDaFatura } from "@/lib/financeiro/pagar/faturaAcoes";
import { mudarSituacaoDoModelo, salvarModelo } from "@/lib/financeiro/pagar/modelos";
import { MAXIMO_DO_LOTE, desfazerPagamento, pagarConta, pagarContas } from "@/lib/financeiro/pagar/pagamento";

/**
 * As acoes de Contas a pagar (spec 2026-12-25-contas-a-pagar-design.md, secoes 8 a 10). As regras moram em
 * `lib/financeiro/pagar/`, as mesmas do MCP; aqui so o acesso, o registro de atividades e a revalidacao. Os argumentos vem
 * do navegador: ids viram texto e os dados passam campo a campo.
 */

const VER = [["dado.financeiro", "ver"], ["tela.financeiro.pagar", "ver"]];
const EDITAR = [["dado.financeiro", "ver"], ["tela.financeiro.pagar", "editar"]];
const EXCLUIR = [["dado.financeiro", "ver"], ["tela.financeiro.pagar", "excluir"]];
const PAGAR = [["dado.financeiro", "ver"], ["acao.financeiro.pagar", "executar"]];

const comoId = (valor) => String(valor ?? "");
/** Quem fez, como fica gravado no pagamento, na conta e no anexo. */
const quemFez = async () => (await sessaoDeAcessos()).login ?? "pc";

/**
 * O fim de toda acao que grava. A falha de verdade fica no registro (`comAtividade` a anota e relanca) e a pessoa le uma
 * frase, nao o erro cru do React. Sem "tente de novo" as cegas: o pagamento pode ter entrado antes da falha.
 */
async function concluir(acao) {
  try {
    const resultado = await acao();
    // Mesmo recusada: "a conta mudou" quer dizer que a lista desta pessoa esta velha.
    revalidatePath("/financeiro");
    revalidatePath("/financeiro/pagar");
    revalidatePath("/compras/pedidos/[id]", "page");
    return resultado;
  } catch (erro) {
    console.error("[financeiro]", erro);
    return { ok: false, incerta: true, erro: "Não foi possível concluir. Confira a conta antes de tentar de novo." };
  }
}

/** O imposto do Simples de um mes, para a janela "Imposto do mes". So le. */
export async function impostoDoMesAcao(mes) {
  const negado = await negarSemAcessos(...VER);
  if (negado) return negado;
  return impostoDoMes({ mes: String(mes ?? "") });
}

/**
 * A conta inteira para a janela: pagamentos (os desfeitos tambem) e anexos. `anexosDoPedido` sao os arquivos que moram no
 * pedido de compra: dado do Compras, entao vazio para quem nao ve os pedidos (os links dariam 403).
 */
export async function lerContaAPagarAcao(id) {
  const negado = await negarSemAcessos(...VER);
  if (negado) return negado;
  const conta = await lerContaAPagar(comoId(id));
  if (!conta) return recusa("Conta não encontrada.");
  const { pode } = await sessaoDeAcessos();
  const anexosDoPedido = conta.pedido && pode("tela.compras.pedidos", "ver") ? await anexosDoPedidoDeCompra(conta.pedido.id) : [];
  return { ok: true, conta: { ...conta, anexosDoPedido } };
}

const curto = (texto) => String(texto ?? "").slice(0, 80);

/** Os fornecedores para a Nova conta. O CNPJ e do cadastro: so vai para quem o ve la. */
export async function buscarFornecedoresAcao(texto) {
  const negado = await negarSemAcessos(...EDITAR);
  if (negado) return { ...negado, fornecedores: [] };
  const { pode } = await sessaoDeAcessos();
  const achados = await buscarFornecedores(curto(texto));
  return { ok: true, fornecedores: pode("tela.cadastros.fornecedores", "ver") ? achados : achados.map(({ id, nome }) => ({ id, nome })) };
}

export async function buscarPedidosDeCompraAcao(texto) {
  const negado = await negarSemAcessos(...EDITAR, ["tela.compras.pedidos", "ver"]);
  return negado ? { ...negado, pedidos: [] } : { ok: true, pedidos: await buscarPedidosDeCompra(curto(texto)) };
}

/**
 * O banco aceita pagar sem dizer o que faltava; a tela, nunca: sem isso, um pagamento parcial repetido (a resposta se
 * perdeu, dois cliques) entraria duas vezes.
 */
const semAFalta = (faltaVista) => faltaVista == null || faltaVista === "";
const RECUSA_SEM_FALTA = "Atualize a página: o pagamento veio sem dizer quanto falta na conta.";

/** `dados.faltaVista`: o que faltava na tela. Mudou entre abrir e confirmar, a recusa volta com `mudou: true`. */
export async function pagarContaAcao(id, dados) {
  return concluir(() =>
    comAtividade("contaAPagar.pagar", descritorDoPagamento(id), async () => {
      const negado = await negarSemAcessos(...PAGAR);
      if (negado) return negado;
      return semAFalta(dados?.faltaVista) ? recusa(RECUSA_SEM_FALTA) : pagarConta(comoId(id), dados, await quemFez());
    }),
  );
}

/** Paga o que falta de cada uma; `dados.faltasVistas` e um mapa id -> o que faltava na tela, com todas elas. */
export async function pagarContasAcao(ids, dados) {
  return concluir(async () => {
    const negado = await negarSemAcessos(...PAGAR);
    const escolhidas = [...new Set([ids ?? []].flat().map(comoId))];
    // Lote barrado (sem acesso ou grande demais) nao le conta nenhuma so para o registro.
    const paraLer = negado || escolhidas.length > MAXIMO_DO_LOTE ? [] : escolhidas;
    return comAtividade("contaAPagar.pagarLote", descritorDoLoteAPagar(paraLer, escolhidas.length), async () => {
      if (negado) return negado;
      return escolhidas.some((id) => semAFalta(dados?.faltasVistas?.[id])) ? recusa(RECUSA_SEM_FALTA) : pagarContas(escolhidas, dados ?? {}, await quemFez());
    });
  });
}

export async function desfazerPagamentoAcao(pagamentoId) {
  return concluir(() =>
    comAtividade("contaAPagar.desfazerPagamento", descritorDoDesfazerAPagar(pagamentoId), async () => (await negarSemAcessos(...PAGAR)) ?? desfazerPagamento(comoId(pagamentoId), await quemFez())),
  );
}

export async function criarContasAPagarAcao(dados) {
  return concluir(() => comAtividade("contaAPagar.criar", DESCRITOR_DE_CRIAR_A_PAGAR, async () => (await negarSemAcessos(...EDITAR)) ?? criarContasAPagarManuais(dados ?? {}, await quemFez())));
}

export async function editarContaAPagarAcao(id, dados) {
  const descritor = descritorDaContaAPagar(id, (conta, resultado) => `${resultado?.ok ? "Editou" : "Tentou editar"} a conta ${conta}`);
  return concluir(() => comAtividade("contaAPagar.editar", descritor, async () => (await negarSemAcessos(...EDITAR)) ?? editarContaAPagar(comoId(id), dados ?? {}, await quemFez())));
}

export async function cancelarContaAPagarAcao(id, motivo) {
  const descritor = descritorDaContaAPagar(id, (conta, resultado) => `${resultado?.ok ? "Cancelou" : "Tentou cancelar"} a conta ${conta}`);
  return concluir(() => comAtividade("contaAPagar.cancelar", descritor, async () => (await negarSemAcessos(...EXCLUIR)) ?? cancelarContaAPagar(comoId(id), motivo, await quemFez())));
}

/** Tira a compra da fatura do cartao: ela passa a ser paga sozinha. O Desfazer e o `devolverAFaturaAcao`. */
export async function tirarDaFaturaAcao(id) {
  const descritor = descritorDaContaAPagar(id, (conta, resultado) => `${resultado?.ok ? "Tirou" : "Tentou tirar"} a conta ${conta} da fatura`);
  return concluir(() => comAtividade("contaAPagar.tirarDaFatura", descritor, async () => (await negarSemAcessos(...EDITAR)) ?? tirarContaDaFatura(comoId(id))));
}

export async function devolverAFaturaAcao(id) {
  const descritor = descritorDaContaAPagar(id, (conta, resultado) => `${resultado?.ok ? "Devolveu" : "Tentou devolver"} a conta ${conta} à fatura`);
  return concluir(() => comAtividade("contaAPagar.devolverAFatura", descritor, async () => (await negarSemAcessos(...EDITAR)) ?? devolverContaAFatura(comoId(id))));
}

/** Anuidade, IOF, estorno: uma linha digitada na fatura. Negativo abate. */
export async function ajustarFaturaAcao(id, dados) {
  const { descricao, valor, categoriaId } = dados ?? {};
  const descritor = descritorDaContaAPagar(id, (conta, resultado) => `${resultado?.ok ? "Lançou" : "Tentou lançar"} o ajuste "${curto(descricao)}" na fatura ${conta}`, () => ({ ajuste: { descricao: curto(descricao), valor } }));
  return concluir(() => comAtividade("contaAPagar.ajusteDaFatura", descritor, async () => (await negarSemAcessos(...EDITAR)) ?? ajustarFatura(comoId(id), { descricao, valor, categoriaId }, await quemFez())));
}

export async function excluirAjusteAcao(id) {
  const descritor = descritorDaContaAPagar(id, (conta, resultado) => `${resultado?.ok ? "Excluiu" : "Tentou excluir"} o ajuste ${conta} da fatura`);
  return concluir(() => comAtividade("contaAPagar.excluirAjuste", descritor, async () => (await negarSemAcessos(...EDITAR)) ?? excluirAjusteDaFatura(comoId(id))));
}

export async function reabrirContaAPagarAcao(id) {
  const descritor = descritorDaContaAPagar(id, (conta, resultado) => `${resultado?.ok ? "Reabriu" : "Tentou reabrir"} a conta ${conta}`);
  return concluir(() => comAtividade("contaAPagar.reabrir", descritor, async () => (await negarSemAcessos(...EXCLUIR)) ?? reabrirContaAPagar(comoId(id), await quemFez())));
}

/** `FormData` com `contaId`, `tipo` (BOLETO, NOTA_FISCAL, COMPROVANTE, OUTRO) e `arquivo`. */
export async function anexarNaContaAPagarAcao(formData) {
  const id = comoId(formData?.get?.("contaId"));
  const descritor = descritorDaContaAPagar(id, (conta, resultado) => `${resultado?.ok ? "Anexou" : "Tentou anexar"} um arquivo na conta ${conta}`, ({ anexo }) => ({ anexo: anexo.nomeOriginal, tipo: anexo.tipo }));
  return concluir(() => comAtividade("contaAPagar.anexar", descritor, async () => (await negarSemAcessos(...EDITAR)) ?? anexarDoFormulario(id, formData)));
}

async function anexarDoFormulario(id, formData) {
  const arquivo = formData?.get?.("arquivo");
  const bytes = typeof arquivo?.arrayBuffer === "function" ? Buffer.from(await arquivo.arrayBuffer()) : null;
  return anexarNaContaAPagar(id, { bytes, nomeOriginal: arquivo?.name, tipo: formData?.get?.("tipo") }, await quemFez());
}

export async function excluirAnexoDaContaAPagarAcao(anexoId) {
  return concluir(() =>
    comAtividade("contaAPagar.excluirAnexo", descritorDoAnexoAPagarExcluido(anexoId), async () => (await negarSemAcessos(...EDITAR)) ?? excluirAnexoDaContaAPagar(comoId(anexoId), await quemFez())),
  );
}

/** Sem `id`, cria. */
export async function salvarCategoriaAcao(dados) {
  return concluir(() => comAtividade("contaAPagar.categoria", descritorDaCategoria(dados), async () => (await negarSemAcessos(...EDITAR)) ?? salvarCategoria(dados ?? {})));
}

export async function salvarConfigDoAPagarAcao(dados) {
  return concluir(() => comAtividade("contaAPagar.config", DESCRITOR_DA_CONFIG_DO_A_PAGAR, async () => (await negarSemAcessos(...EDITAR)) ?? salvarConfigDoAPagar(dados ?? {})));
}

/** Sem `id`, cria. */
export async function salvarCartaoAcao(dados) {
  return concluir(() => comAtividade("contaAPagar.cartao", descritorDoCartao(dados), async () => (await negarSemAcessos(...EDITAR)) ?? salvarCartao(dados ?? {})));
}

/** `padrao` nulo apaga: a conta das proximas compras do site fica em aberto, perguntando como foi paga. */
export async function salvarPadraoDoSiteAcao(site, padrao) {
  return concluir(() => comAtividade("contaAPagar.site", descritorDoPadraoDoSite(comoId(site)), async () => (await negarSemAcessos(...EDITAR)) ?? salvarPadraoDoSite(comoId(site), padrao)));
}

/** Cria (sem `id`) ou muda uma conta fixa, com as contas dela. */
export async function salvarModeloAcao(dados) {
  return concluir(() => comAtividade("contaAPagar.contaFixa", descritorDaContaFixa(dados), async () => (await negarSemAcessos(...EDITAR)) ?? salvarModelo(dados ?? {}, await quemFez())));
}

/** Pausar, encerrar ou reativar uma conta fixa. */
export async function mudarSituacaoDoModeloAcao(id, situacao) {
  const descritor = descritorDaSituacaoDaContaFixa(comoId(id), comoId(situacao));
  return concluir(() => comAtividade("contaAPagar.situacaoDaContaFixa", descritor, async () => (await negarSemAcessos(...EDITAR)) ?? mudarSituacaoDoModelo(comoId(id), comoId(situacao), await quemFez())));
}
