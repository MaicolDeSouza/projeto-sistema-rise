import { prisma } from "@/lib/db";
import { clienteML } from "@/lib/canaisDeVenda/ml/cliente";

import { lerMensagens, resumirReclamacao } from "./reclamacoes";

/**
 * A LINHA DO TEMPO DO PEDIDO na janela da reclamacao (pos-venda, 04/12/2026; spec 2026-12-04-pos-venda-design.md, 5.1).
 * O ML mostra o historico inteiro da venda (reclamacoes anteriores, marcos e conversa); o Rise mostrava so a atual e o dono
 * tinha de abrir o ML para entender o caso. Aqui se junta: as reclamacoes anteriores do mesmo pedido (marcos e mensagens),
 * a conversa de pos-venda e o marco de abertura da atual. As mensagens da atual NAO entram: continuam em `conversa`, que a
 * caixa de resposta usa.
 */

// Mesmo instante: o marco vem antes do aviso de falha, que vem antes da mensagem.
const ORDEM_DO_TIPO = { marco: 0, falha: 1, mensagem: 2 };

const iso = (valor) => {
  const data = valor instanceof Date ? valor : valor ? new Date(valor) : null;
  return data && !Number.isNaN(data.getTime()) ? data.toISOString() : null;
};

/**
 * Parte PURA: junta tudo numa lista ordenada por data (a mais antiga primeiro).
 *
 * @param {object} p
 * @param {string} p.atualId a reclamacao aberta na janela
 * @param {{ id: string, abertaEm: Date, atualizadaEm: Date | null, status: string, afetaReputacao: boolean | null, motivoNome: string | null, resolucao: string | null }[]} p.reclamacoes
 * @param {Record<string, object[]>} p.mensagensPorReclamacao no formato de `resumirReclamacao().mensagens`
 * @param {Set<string>} p.falhas ids das reclamacoes cuja leitura falhou
 * @param {object[]} p.conversaDaVenda mensagens do pos-venda do pedido
 * @returns {object[]} vazio quando nao ha reclamacao anterior nem conversa de venda (a janela nao mostra a linha do tempo)
 */
export function montarLinhaDoTempo({ atualId, reclamacoes = [], mensagensPorReclamacao = {}, falhas = new Set(), conversaDaVenda = [] }) {
  const anteriores = reclamacoes.filter((r) => r.id !== atualId);
  if (anteriores.length === 0 && conversaDaVenda.length === 0) return [];

  const itens = [];
  for (const r of reclamacoes) {
    const atual = r.id === atualId;
    const base = { grupo: r.id, atual, reclamacaoId: r.id, afetaReputacao: r.afetaReputacao ?? null, motivo: r.motivoNome ?? null, resolucao: r.resolucao ?? null };
    const abertaEm = iso(r.abertaEm);
    itens.push({ tipo: "marco", evento: "aberta", em: abertaEm, ...base });
    if (atual) continue;
    // A tabela nao guarda a data de fechamento: vale a ultima mudanca lida do ML.
    if (r.status === "closed") itens.push({ tipo: "marco", evento: "encerrada", em: iso(r.atualizadaEm) ?? abertaEm, ...base });
    if (falhas.has(r.id)) itens.push({ tipo: "falha", grupo: r.id, reclamacaoId: r.id, em: abertaEm });
    else for (const mensagem of mensagensPorReclamacao[r.id] ?? []) itens.push({ tipo: "mensagem", grupo: r.id, atual: false, ...mensagem });
  }
  for (const mensagem of conversaDaVenda) itens.push({ tipo: "mensagem", grupo: "venda", atual: false, ...mensagem });

  // `sort` e estavel: o que nao tem data (ou empata) fica na ordem em que entrou.
  const instante = (item) => (item.em ? Date.parse(item.em) : Number.POSITIVE_INFINITY);
  return itens.sort((a, b) => {
    const diferenca = instante(a) - instante(b);
    if (diferenca !== 0 && !Number.isNaN(diferenca)) return diferenca;
    return ORDEM_DO_TIPO[a.tipo] - ORDEM_DO_TIPO[b.tipo];
  });
}

/** As mensagens de uma reclamacao anterior: a conversa que o Atendimento ja guarda, ou uma leitura ao ML. Lanca se falhar. */
async function mensagensDaAnterior(id, ml) {
  const linha = await prisma.atendimentoML.findUnique({ where: { tipo_idExterno: { tipo: "RECLAMACAO", idExterno: id } }, select: { conversa: true } });
  if (Array.isArray(linha?.conversa?.mensagens)) return linha.conversa.mensagens;
  const cliente = ml ?? clienteML();
  const brutas = await lerMensagens(cliente, id);
  return resumirReclamacao({}, brutas, await cliente.usuarioId()).mensagens;
}

/** A conversa de pos-venda do mesmo pedido: pelo `pedidoId` ou pelo pack/numero do pedido. So leitura. */
async function conversaDaVendaDoPedido({ pedidoId, pedidoNumero }) {
  const pedido = pedidoId ? await prisma.pedidoDeVenda.findUnique({ where: { id: pedidoId }, select: { packId: true, idExterno: true } }) : null;
  const ids = [...new Set([pedidoNumero, pedido?.packId, pedido?.idExterno].filter(Boolean).map(String))];
  const ou = [...(pedidoId ? [{ pedidoId }] : []), ...(ids.length ? [{ idExterno: { in: ids } }] : [])];
  if (ou.length === 0) return [];
  const linha = await prisma.atendimentoML.findFirst({ where: { tipo: "POS_VENDA", OR: ou }, orderBy: { recebidaEm: "desc" }, select: { conversa: true } });
  return Array.isArray(linha?.conversa?.mensagens) ? linha.conversa.mensagens : [];
}

/**
 * Parte do BANCO: monta a linha do tempo da reclamacao `atendimento` (o que `lerAtendimento` devolve). Cada leitura ao ML
 * tem o proprio `try`: uma reclamacao antiga que o ML nao devolve vira o item "falha" e a janela abre igual. Sem o numero
 * do pedido do ML na reclamacao atual, nao ha o que juntar.
 */
export async function lerLinhaDoTempo(atendimento, { ml = null } = {}) {
  const atualId = String(atendimento?.reclamacaoId ?? atendimento?.idExterno ?? "");
  if (!atualId) return [];
  const atual = await prisma.reclamacaoML.findUnique({ where: { id: atualId }, select: { pedidoNumero: true } });
  if (!atual?.pedidoNumero) return [];

  const reclamacoes = await prisma.reclamacaoML.findMany({
    where: { pedidoNumero: atual.pedidoNumero },
    orderBy: { abertaEm: "asc" },
    select: { id: true, abertaEm: true, atualizadaEm: true, status: true, afetaReputacao: true, motivoNome: true, resolucao: true },
  });

  const mensagensPorReclamacao = {};
  const falhas = new Set();
  for (const r of reclamacoes) {
    if (r.id === atualId) continue;
    try {
      mensagensPorReclamacao[r.id] = await mensagensDaAnterior(r.id, ml);
    } catch (erro) {
      console.error("[atendimento] linha do tempo, reclamacao", r.id, erro?.message ?? erro);
      falhas.add(r.id);
    }
  }

  let conversaDaVenda = [];
  try {
    conversaDaVenda = await conversaDaVendaDoPedido({ pedidoId: atendimento.pedidoId ?? null, pedidoNumero: atual.pedidoNumero });
  } catch (erro) {
    console.error("[atendimento] linha do tempo, conversa da venda:", erro?.message ?? erro);
  }
  return montarLinhaDoTempo({ atualId, reclamacoes, mensagensPorReclamacao, falhas, conversaDaVenda });
}
