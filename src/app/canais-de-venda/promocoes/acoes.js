"use server";

import { revalidatePath } from "next/cache";

import { executarComAcesso } from "@/lib/acessos/servidor";
import { criarPromocao, entrarNaCampanha, reabrirPromocao, sairDaPromocao } from "@/lib/promocoes/banco";
import { lerParaCampanha, lerTaxasDaCampanha } from "@/lib/promocoes/campanhas";
import { lerParaPromocao } from "@/lib/promocoes/janela";
import { entradaDaTela } from "@/lib/promocoes/regras";

/**
 * As acoes da Central de promocoes (spec 2026-12-04, secoes 6 e 7.5). Gravar e sair pedem `editar` na tela; abrir a janela
 * (que le o ML para contar o lucro) tambem, porque so serve a quem vai aplicar. A regra mora em `lib/promocoes/`; o
 * servidor recalcula o piso no `criarPromocao`, entao o botao desabilitado da tela nunca e a unica defesa.
 */

const RECURSO = "tela.canaisDeVenda.promocoes";
const CAMINHO = "/canais-de-venda/promocoes";
const quem = (sessao) => (sessao?.login ? String(sessao.login) : "pc");

/**
 * As recusas de regra do `criarPromocao`/`sairDaPromocao` sao `Error` com o texto que a pessoa le; erro do banco (tem
 * `code`) ou outro inesperado segue para o involucro, que mostra a mensagem generica e registra no log.
 */
async function comRecusa(fazer) {
  try {
    return await fazer();
  } catch (erro) {
    if (erro instanceof Error && !erro.code && erro.constructor === Error) return { ok: false, erro: erro.message };
    throw erro;
  }
}

export async function lerParaPromocaoAcao(produtoId) {
  return executarComAcesso(RECURSO, "editar", async () => lerParaPromocao(String(produtoId ?? "")));
}

/**
 * Uma promocao (Loja e balcao, ou UM anuncio do ML). A janela do ML chama uma vez por anuncio marcado: cada anuncio tem a
 * sua promocao, e a recusa de um nao desfaz os outros (a tela mostra qual falhou).
 */
export async function criarPromocaoAcao(entrada) {
  return executarComAcesso(RECURSO, "editar", async (sessao) =>
    comRecusa(async () => {
      // So o que a janela manda: tipo, campanha e % do ML vem da campanha gravada (`entrarNaCampanhaAcao`), nunca do cliente.
      const criada = await criarPromocao(entradaDaTela(entrada), { login: quem(sessao) });
      revalidatePath(CAMINHO);
      return { id: criada.id, situacao: criada.situacao };
    }),
  );
}

export async function sairDaPromocaoAcao(id) {
  return executarComAcesso(RECURSO, "editar", async (sessao) =>
    comRecusa(async () => {
      const promocao = await sairDaPromocao(String(id ?? ""), { login: quem(sessao) });
      revalidatePath(CAMINHO);
      return { id: promocao.id, situacao: promocao.situacao };
    }),
  );
}

/** Reabre a CANCELADA (o desfazer do Sair): nova AGENDADA pelo `criarPromocao`, com o preco e o fim dela. */
export async function reabrirPromocaoAcao(id) {
  return executarComAcesso(RECURSO, "editar", async (sessao) =>
    comRecusa(async () => {
      const nova = await reabrirPromocao(String(id ?? ""), { login: quem(sessao) });
      revalidatePath(CAMINHO);
      return { id: nova.id, situacao: nova.situacao };
    }),
  );
}

/** Abre uma campanha do ML: os candidatos com o preco sugerido e as taxas para a janela contar o lucro (le o ML, so le). */
export async function lerCampanhaAcao(campanhaId) {
  return executarComAcesso(RECURSO, "editar", async () => lerParaCampanha(String(campanhaId ?? "")));
}

/** As taxas e o custo dos anuncios de UMA pagina da janela da campanha (le o ML, so le). */
export async function lerTaxasDaCampanhaAcao(campanhaId, anuncioIds) {
  return executarComAcesso(RECURSO, "editar", async () => lerTaxasDaCampanha(String(campanhaId ?? ""), Array.isArray(anuncioIds) ? anuncioIds : []));
}

/**
 * Entra numa campanha com os anuncios marcados (cada um vira a SUA promocao AGENDADA; o worker envia ao ML). O servidor
 * confere de novo o candidato, a faixa e o lucro com o que o ML banca: o que a tela mandou marcado nao e prova de nada. So
 * o anuncio e o preco atravessam; tipo, campanha, periodo e % que o ML banca vem da campanha gravada.
 */
export async function entrarNaCampanhaAcao(campanhaId, anuncios) {
  return executarComAcesso(RECURSO, "editar", async (sessao) =>
    comRecusa(async () => {
      const pedidos = (Array.isArray(anuncios) ? anuncios : []).map((a) => ({ anuncioId: String(a?.anuncioId ?? ""), preco: a?.preco }));
      const resultados = await entrarNaCampanha(String(campanhaId ?? ""), pedidos, { login: quem(sessao) });
      revalidatePath(CAMINHO);
      return { resultados };
    }),
  );
}
