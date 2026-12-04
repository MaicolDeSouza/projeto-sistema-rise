"use server";

import { revalidatePath } from "next/cache";

import { negarSemAcesso, sessaoDeAcessos } from "@/lib/acessos/servidor";
import {
  abrirReclamacaoLoja,
  adicionarNota,
  encerrarReclamacaoLoja,
  excluirNota,
  lerReclamacaoLoja,
  reabrirReclamacaoLoja,
} from "@/lib/posVenda/reclamacoesLoja";

/**
 * As acoes da reclamacao da Loja 4hobby (Pos-venda, 04/12/2026). Cada uma confere o acesso ANTES de tocar no banco; o
 * login de quem fez vem da sessao, nunca do navegador. A regra mora em `lib/posVenda/reclamacoesLoja.js`.
 * So exporta funcao assincrona: num modulo "use server" uma constante exportada derruba o modulo inteiro.
 */

const ACAO = "acao.posVenda.reclamacaoLoja";
const ehId = (valor) => typeof valor === "string" && valor !== "";
const INVALIDO = { ok: false, erro: "Reclamação inválida." };

async function protegendo(trabalho) {
  try {
    return await trabalho();
  } catch (erro) {
    console.error("[reclamacao da loja]", erro);
    return { ok: false, erro: "Não foi possível concluir. Tente de novo." };
  }
}

const iso = (data) => (data ? data.toISOString() : null);

// O que a janela recebe: so o que ela mostra, com as datas em texto (data nao atravessa a fronteira servidor/cliente).
function paraATela(r) {
  return {
    id: r.id,
    numero: r.numero,
    motivo: r.motivo,
    descricao: r.descricao,
    status: r.status,
    resolucao: r.resolucao,
    abertaEm: iso(r.abertaEm),
    abertaPor: r.abertaPor,
    encerradaEm: iso(r.encerradaEm),
    encerradaPor: r.encerradaPor,
    pedido: r.pedido ? { id: r.pedido.id, numero: r.pedido.numero, canal: r.pedido.canal, comprador: r.pedido.nomeDoComprador ?? null } : null,
    notas: (r.notas ?? []).map((n) => ({ id: n.id, texto: n.texto, de: n.de, autor: n.autor, em: iso(n.em) })),
  };
}

function atualizar(reclamacao) {
  revalidatePath("/atendimento");
  if (reclamacao?.pedidoId) revalidatePath(`/pedidos/${reclamacao.pedidoId}`);
}

// Depois de gravar, devolve a reclamacao inteira ja lida: a janela troca o que mostra sem pedir de novo.
async function devolver(id) {
  const lida = await lerReclamacaoLoja(id);
  if (!lida) return { ok: false, erro: "Reclamação não encontrada." };
  atualizar(lida);
  return { ok: true, reclamacao: paraATela(lida) };
}

/** Le a reclamacao para a janela. Ver a tela do Pos-venda basta (a lista ja mostra o mesmo). */
export async function lerReclamacaoLojaAcao(id) {
  const negado = await negarSemAcesso("tela.atendimento", "ver");
  if (negado) return negado;
  if (!ehId(id)) return INVALIDO;
  return protegendo(async () => {
    const lida = await lerReclamacaoLoja(id);
    return lida ? { ok: true, reclamacao: paraATela(lida) } : { ok: false, erro: "Reclamação não encontrada." };
  });
}

/** Abre a reclamacao num pedido do Bling ou da Loja Integrada (a do ML a lib recusa). */
export async function abrirReclamacaoLojaAcao(pedidoId, grupo, descricao) {
  const negado = await negarSemAcesso(ACAO, "executar");
  if (negado) return negado;
  if (!ehId(pedidoId)) return { ok: false, erro: "Pedido inválido." };
  return protegendo(async () => {
    const por = (await sessaoDeAcessos()).login ?? null;
    const resultado = await abrirReclamacaoLoja({ pedidoId, grupo, descricao, por });
    if (!resultado.ok) return resultado;
    atualizar(resultado.reclamacao);
    return { ok: true, id: resultado.reclamacao.id, numero: resultado.reclamacao.numero };
  });
}

export async function adicionarNotaAcao(reclamacaoId, texto, de) {
  const negado = await negarSemAcesso(ACAO, "executar");
  if (negado) return negado;
  if (!ehId(reclamacaoId)) return INVALIDO;
  return protegendo(async () => {
    const por = (await sessaoDeAcessos()).login ?? null;
    const resultado = await adicionarNota({ reclamacaoId, texto, de, por });
    return resultado.ok ? devolver(reclamacaoId) : resultado;
  });
}

/** O desfazer da nota: devolve a reclamacao ja sem ela. */
export async function excluirNotaAcao(reclamacaoId, notaId) {
  const negado = await negarSemAcesso(ACAO, "executar");
  if (negado) return negado;
  if (!ehId(reclamacaoId) || !ehId(notaId)) return INVALIDO;
  return protegendo(async () => {
    const por = (await sessaoDeAcessos()).login ?? null;
    const resultado = await excluirNota({ notaId, reclamacaoId, por });
    return resultado.ok ? devolver(reclamacaoId) : resultado;
  });
}

export async function encerrarReclamacaoLojaAcao(id, resolucao) {
  const negado = await negarSemAcesso(ACAO, "executar");
  if (negado) return negado;
  if (!ehId(id)) return INVALIDO;
  return protegendo(async () => {
    const por = (await sessaoDeAcessos()).login ?? null;
    const resultado = await encerrarReclamacaoLoja({ id, resolucao, por });
    return resultado.ok ? devolver(id) : resultado;
  });
}

/** O desfazer do Encerrar. */
export async function reabrirReclamacaoLojaAcao(id) {
  const negado = await negarSemAcesso(ACAO, "executar");
  if (negado) return negado;
  if (!ehId(id)) return INVALIDO;
  return protegendo(async () => {
    const por = (await sessaoDeAcessos()).login ?? null;
    const resultado = await reabrirReclamacaoLoja({ id, por });
    return resultado.ok ? devolver(id) : resultado;
  });
}
