"use server";

import { comAtividade } from "@/lib/atividades/banco";
import { descritorSimples } from "@/lib/atividades/produtos";

import { negarSemAcessos } from "@/lib/acessos/servidor";

import { revalidatePath } from "next/cache";

import { mudouNaLI } from "@/lib/canaisDeVenda/li/apresentacao";
import { cadastrarNaLI, completarCadastroLI, sincronizarProdutoLI } from "@/lib/canaisDeVenda/li/envio";
import { produtoIdValido } from "@/lib/canaisDeVenda/li/estado";
import { lerParaPopupLI } from "@/lib/canaisDeVenda/li/leitura";
import { confirmarAjusteFiscalLI, guardarLeituraNoMonitorLI } from "@/lib/canaisDeVenda/li/monitor";

/**
 * Acoes do editor da Loja Integrada (aberto pelo icone da lista de Produtos): ler a loja, Sincronizar e Cadastrar. Finas, no molde de `acoes-bling.js`: a regra,
 * a leitura e o envio moram em `lib/canaisDeVenda/li`, onde o teste (scripts/teste-li-sync.js) os
 * alcanca com a LI falsa; aqui ficam conferir o que vem do navegador, revalidar as listas e nao
 * deixar excecao nenhuma chegar a tela.
 *
 * Quem escreve na LI passa pelas duas travas (LI_ESCRITA e LI_ESCRITA_CODIGOS) dentro da lib: com
 * elas fechadas, a acao devolve o motivo e nada sai.
 */

const PEDIDO_INVALIDO = { ok: false, erro: "Pedido inválido." };

/** Excecao solta viraria tela de erro do Next; aqui vira recado, com o erro so no log do servidor. */
async function protegendo(recado, trabalho) {
  try {
    return await trabalho();
  } catch (erro) {
    console.error("[loja integrada]", erro);
    return { ok: false, erro: recado };
  }
}

/// Acao que grava: a lista de Produtos (o icone) e a do canal mostram o que acabou de mudar.
function revalidando(resultado, mudou) {
  if (mudou) {
    revalidatePath("/produtos");
    revalidatePath("/canais-de-venda/loja-integrada");
  }
  return resultado;
}

/**
 * O que a LI tem sob o SKU, comparado campo a campo com o Rise. So le a loja; na primeira abertura
 * de um produto que ja existe la, grava o vinculo no Rise (por isso revalida quando vinculou).
 */
export async function abrirJanelaLI(produtoId) {
  const negado = await negarSemAcessos(["tela.canaisDeVenda.lojaIntegrada", "ver"]);
  if (negado) return negado;
  if (!produtoIdValido(produtoId)) return PEDIDO_INVALIDO;
  return protegendo("Não foi possível ler a Loja Integrada. Tente de novo.", async () => {
    const resultado = await lerParaPopupLI(produtoId);
    // A leitura do editor atualiza o monitor do worker (25/10/2026): resolvido aqui, o "!" da loja apaga na hora.
    const monitorMudou = await guardarLeituraNoMonitorLI(produtoId, resultado);
    return revalidando(resultado, resultado.vinculadoAgora === true || monitorMudou);
  });
}

/**
 * "Já ajustei no painel" (25/10/2026): origem e tipo de producao so se corrigem no painel da LI, e o "!" so sairia na proxima
 * rodada do worker. O dono confirma e o "!" sai agora; a proxima leitura do worker o traz de volta se a loja continuar assim.
 * Nao le nem escreve na loja: so o monitor do Rise.
 */
export async function confirmarAjusteFiscalNaLI(produtoId) {
  const negado = await negarSemAcessos(["tela.canaisDeVenda.lojaIntegrada", "editar"]);
  if (negado) return negado;
  if (!produtoIdValido(produtoId)) return PEDIDO_INVALIDO;
  return protegendo("Não foi possível registrar. Tente de novo.", async () => {
    const resultado = await confirmarAjusteFiscalLI(produtoId);
    return revalidando(resultado, resultado.ok && resultado.mudou);
  });
}

/** Envia a LI os campos que mudaram de um produto ja vinculado. */
export async function sincronizarComLI(produtoId) {
  // Registro de atividades (06/12/2026): quem fez, quando e o que mudou.
  return comAtividade("produto.li.sincronizar", descritorSimples(produtoId, (sku, r) => `${r?.ok === false ? "Tentou sincronizar" : "Sincronizou"} o ${sku} com a Loja Integrada`), () => sincronizarComLISemRegistro(produtoId));
}

async function sincronizarComLISemRegistro(produtoId) {
  const negado = await negarSemAcessos(["acao.lojaIntegrada.sincronizar", "executar"]);
  if (negado) return negado;
  if (!produtoIdValido(produtoId)) return PEDIDO_INVALIDO;
  return protegendo(
    "Não foi possível concluir a sincronização. A Loja Integrada pode ter recebido parte do envio: confira na loja antes de tentar de novo.",
    async () => {
      const resultado = await sincronizarProdutoLI(produtoId);
      return revalidando(resultado, mudouNaLI("sincronizar", resultado));
    },
  );
}

/**
 * "Completar o cadastro" (24/10/2026): ligar no Bling, estoque inicial e ativar, para o produto que ja esta na LI
 * (o cadastro que parou numa etapa, ou o cadastrado antes disto). Escreve na LI e no Bling, sob as travas dos dois.
 */
export async function completarCadastroNaLI(produtoId) {
  // Registro de atividades (06/12/2026): quem fez, quando e o que mudou.
  return comAtividade("produto.li.completar", descritorSimples(produtoId, (sku, r) => `${r?.ok === false ? "Tentou completar" : "Completou"} o cadastro do ${sku} na Loja Integrada`), () => completarCadastroNaLISemRegistro(produtoId));
}

async function completarCadastroNaLISemRegistro(produtoId) {
  const negado = await negarSemAcessos(["acao.lojaIntegrada.sincronizar", "executar"]);
  if (negado) return negado;
  if (!produtoIdValido(produtoId)) return PEDIDO_INVALIDO;
  return protegendo(
    "Não foi possível completar o cadastro. Parte pode ter sido gravada na Loja Integrada ou no Bling: confira antes de tentar de novo.",
    async () => {
      const resultado = await completarCadastroLI(produtoId);
      return revalidando(resultado, mudouNaLI("completar", resultado));
    },
  );
}

/** Cadastra na LI o produto que ainda nao existe la: cria pausado, liga no Bling, grava o estoque e ativa. */
export async function cadastrarProdutoNaLI(produtoId) {
  // Registro de atividades (06/12/2026): quem fez, quando e o que mudou.
  return comAtividade("produto.li.cadastrar", descritorSimples(produtoId, (sku, r) => `${r?.ok === false ? "Tentou cadastrar" : "Cadastrou"} o ${sku} na Loja Integrada`), () => cadastrarProdutoNaLISemRegistro(produtoId));
}

async function cadastrarProdutoNaLISemRegistro(produtoId) {
  const negado = await negarSemAcessos(["acao.lojaIntegrada.sincronizar", "executar"]);
  if (negado) return negado;
  if (!produtoIdValido(produtoId)) return PEDIDO_INVALIDO;
  return protegendo(
    "Não foi possível concluir o cadastro. O produto pode ter sido criado na Loja Integrada: confira lá antes de tentar de novo.",
    async () => {
      const resultado = await cadastrarNaLI(produtoId);
      return revalidando(resultado, mudouNaLI("cadastrar", resultado));
    },
  );
}
