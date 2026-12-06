"use server";

import { revalidatePath } from "next/cache";

import { negarSemAcesso, sessaoDeAcessos } from "@/lib/acessos/servidor";
import { abrirConferencia, aceitarLinha, bipar, buscarNotaDaConferencia, desfazerLinha, escolherEmbalagem, informarNotaPeloXml, reabrirConferencia, tirarEmbalagem } from "@/lib/conferencia/banco";
import { aoAutorizarDaNota } from "@/lib/conferencia/emailDaNota";
import { retratoPeloAcesso } from "@/lib/conferencia/regras";

/**
 * As acoes da janela "Conferir vendas" (05/12/2026, spec 2026-12-05-conferencia-de-vendas-design.md). Cada uma confere
 * `acao.pedidos.conferir` antes; a regra mora em `lib/conferencia/banco.js`, onde o teste a alcanca sem o Next. Nada daqui
 * escreve no ML, na LI ou no Bling, nem muda o status da venda.
 */

const ehTexto = (valor) => typeof valor === "string" && valor.trim() !== "" && valor.length <= 200;
const INVALIDO = { ok: false, erro: "Leitura inválida. Bipe de novo." };

const ACESSO = "acao.pedidos.conferir";

async function protegendo(trabalho) {
  try {
    const sessao = await sessaoDeAcessos();
    const resultado = await trabalho(sessao.login ?? null);
    // O selo "Conferida" da lista e da venda segue a situacao.
    if (resultado?.conferencia) {
      revalidatePath("/pedidos");
      revalidatePath(`/pedidos/${resultado.conferencia.pedidoId}`);
    }
    return { ...resultado, conferencia: retratoPeloAcesso(resultado?.conferencia ?? null, (recurso, nivel) => sessao.pode(recurso, nivel)) };
  } catch (erro) {
    console.error("[conferencia de vendas]", erro);
    return { ok: false, erro: "Não foi possível concluir. Tente de novo." };
  }
}

export async function abrirConferenciaAcao(entrada) {
  const negado = await negarSemAcesso(ACESSO, "executar");
  if (negado) return negado;
  if (!ehTexto(entrada)) return INVALIDO;
  return protegendo((login) => abrirConferencia(entrada, { login }));
}

export async function biparAcao(conferenciaId, texto) {
  const negado = await negarSemAcesso(ACESSO, "executar");
  if (negado) return negado;
  if (!ehTexto(conferenciaId) || !ehTexto(texto)) return INVALIDO;
  return protegendo((login) => bipar(conferenciaId, texto, { login }));
}

export async function aceitarLinhaAcao(linhaId) {
  const negado = await negarSemAcesso(ACESSO, "executar");
  if (negado) return negado;
  if (!ehTexto(linhaId)) return INVALIDO;
  return protegendo((login) => aceitarLinha(linhaId, { login }));
}

export async function desfazerLinhaAcao(linhaId) {
  const negado = await negarSemAcesso(ACESSO, "executar");
  if (negado) return negado;
  if (!ehTexto(linhaId)) return INVALIDO;
  return protegendo((login) => desfazerLinha(linhaId, { login }));
}

export async function reabrirConferenciaAcao(conferenciaId) {
  const negado = await negarSemAcesso(ACESSO, "executar");
  if (negado) return negado;
  if (!ehTexto(conferenciaId)) return INVALIDO;
  return protegendo((login) => reabrirConferencia(conferenciaId, { login }));
}

/** Entrega 2: a embalagem da venda conferida e o peso do pacote (o calculado ou o da balanca). */
export async function escolherEmbalagemAcao(conferenciaId, embalagemId, pesoKg) {
  const negado = await negarSemAcesso(ACESSO, "executar");
  if (negado) return negado;
  if (!ehTexto(conferenciaId) || !ehTexto(embalagemId) || !["string", "number"].includes(typeof pesoKg)) return INVALIDO;
  return protegendo((login) => escolherEmbalagem(conferenciaId, { embalagemId, pesoKg }, { login }));
}

export async function tirarEmbalagemAcao(conferenciaId) {
  const negado = await negarSemAcesso(ACESSO, "executar");
  if (negado) return negado;
  if (!ehTexto(conferenciaId)) return INVALIDO;
  return protegendo(() => tirarEmbalagem(conferenciaId));
}

/**
 * Entrega 3a: "Buscar nota" (a nota emitida fora do Rise, a mao no painel do Bling ou do ML). So le a venda no canal; nada e
 * escrito la. O e-mail ao cliente (Bling e Loja Integrada) sai pelo gancho `aoAutorizarDaNota`, sem esperar.
 */
export async function buscarNotaAcao(conferenciaId) {
  const negado = await negarSemAcesso(ACESSO, "executar");
  if (negado) return negado;
  if (!ehTexto(conferenciaId)) return INVALIDO;
  return protegendo(() => buscarNotaDaConferencia(conferenciaId, { aoAutorizar: aoAutorizarDaNota }));
}

/**
 * Entrega 3a: "Informar nota" pelo XML (e o PDF, se houver), para a nota emitida onde o Rise nao le. FormData com `xml`,
 * `pdf` (opcional) e `forcarValor` ("1" no "Usar assim mesmo"; so o valor diferente pode ser forcado). Quem informa a nota
 * e quem a emite: a mesma permissao do Gerar NF. O e-mail ao cliente sai pelo gancho `aoAutorizarDaNota`, sem esperar.
 */
export async function informarNotaAcao(conferenciaId, formData) {
  const negado = (await negarSemAcesso("acao.pedidos.emitirNF", "executar")) ?? (await negarSemAcesso(ACESSO, "executar"));
  if (negado) return negado;
  if (!ehTexto(conferenciaId) || !(formData instanceof FormData)) return INVALIDO;
  const arquivo = async (campo) => {
    const dado = formData.get(campo);
    return dado && typeof dado === "object" && typeof dado.arrayBuffer === "function" && dado.size > 0 ? Buffer.from(await dado.arrayBuffer()) : null;
  };
  const xml = await arquivo("xml");
  const pdf = await arquivo("pdf");
  const forcarValor = formData.get("forcarValor") === "1";
  return protegendo((login) => informarNotaPeloXml(conferenciaId, { xml, pdf }, { login, forcarValor, aoAutorizar: aoAutorizarDaNota }));
}
