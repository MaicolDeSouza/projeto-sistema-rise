import { marca } from "@/lib/atividades/regras";
import { prisma } from "@/lib/db";
import { colunaDate } from "@/lib/financeiro/banco";

import { conferirNotaDeRetorno, lerXmlDoRetorno, motivoSemRetorno, retornoParaTela, textoDoRetorno, valorDaNotaDeVenda } from "./notaDeRetornoRegras.js";
import { DEVOLUCAO_POSTADA, marcarNotasDeDevolucao } from "./reclamacoesML.js";

/**
 * O registro da nota de retorno, em qualquer canal (26/12/2026). Nada sai do Rise: a nota e emitida no Bling ou no emissor do
 * Mercado Livre, e o status da venda e as contas a receber nao mudam. `PedidoDeVenda.notaDeDevolucao` (a seta do icone) e
 * refeito por `marcarNotasDeDevolucao`, que soma este registro com as devolucoes do Mercado Livre.
 */

const recusa = (erro, mais = {}) => ({ ok: false, erro, ...mais });

export async function lerVendaDoRetorno(id) {
  const venda = await prisma.pedidoDeVenda.findUnique({
    where: { id: String(id) },
    select: { id: true, numero: true, numeroDaVenda: true, nf: true, total: true, notaDeDevolucao: true, notaDeRetorno: { omit: { xml: true } }, itens: { select: { total: true, custoOrigem: true } } },
  });
  return venda && { ...venda, valorDaNota: valorDaNotaDeVenda(venda), retorno: retornoParaTela(venda) };
}

/** As devolucoes postadas da venda no Mercado Livre acompanham o registro (a tela Reclamacoes e o aviso do Telegram). */
const naReclamacao = (pedidoId, data) => prisma.reclamacaoML.updateMany({ where: { pedidoId, devolucaoStatus: { in: DEVOLUCAO_POSTADA } }, data });

/** `conferirNotaDeRetorno` com a venda do banco; nao grava (a previa do MCP). */
export async function prepararNotaDeRetorno(id, dados = {}) {
  const venda = await lerVendaDoRetorno(id);
  if (!venda) return recusa("Venda não encontrada.");
  const motivo = motivoSemRetorno(venda.nf);
  if (motivo) return recusa(motivo);
  const conferido = conferirNotaDeRetorno(dados, { nf: venda.nf, valorDaVenda: venda.valorDaNota });
  if (!conferido.ok) return conferido;
  if (!conferido.dados.emitidaEm && venda.notaDeDevolucao) return recusa(venda.notaDeDevolucao === "EMITIDA" ? "A nota já está registrada. Desfaça antes." : "A venda já está marcada: falta a nota de retorno.");
  return { ok: true, venda, dados: conferido.dados };
}

/**
 * Grava a nota (com numero) ou so a devolucao (sem numero). `xml` ausente mantem o arquivo guardado; null o tira.
 */
export async function salvarNotaDeRetorno(id, { xml, nomeDoXml, ...digitado } = {}, { por = null } = {}) {
  const preparado = await prepararNotaDeRetorno(id, digitado);
  if (!preparado.ok) return preparado;
  const { venda, dados } = preparado;
  let arquivo = {};
  if (!dados.emitidaEm || xml === null) arquivo = { xml: null, nomeDoXml: null, chave: null };
  else if (xml !== undefined) {
    const lido = lerXmlDoRetorno(xml, { chaveDaVenda: venda.nf?.chave });
    if (!lido.ok) return recusa(lido.erro, { erros: { xml: lido.erro } });
    if (lido.nota.numero !== dados.numero) return recusa(`O XML é da nota ${lido.nota.numero}.`, { erros: { numero: `O XML é da nota ${lido.nota.numero}.` } });
    arquivo = { xml: String(xml), nomeDoXml: String(nomeDoXml ?? "").slice(0, 200) || "nota-de-retorno.xml", chave: lido.nota.chave };
  }
  const gravar = { numero: dados.numero, emitidaEm: colunaDate(dados.emitidaEm), valor: dados.valor, registradaPor: por, ...arquivo };
  await prisma.notaDeRetorno.upsert({ where: { pedidoId: venda.id }, create: { pedidoId: venda.id, ...gravar }, update: gravar });
  if (dados.emitidaEm) await naReclamacao(venda.id, { notaDevolucaoEm: new Date(), notaDevolucaoNumero: dados.numero, notaDevolucaoPor: por });
  await marcarNotasDeDevolucao({ soDoPedido: venda.id });
  return { ok: true };
}

/** Um passo por vez: a nota emitida volta a faltar; a devolucao marcada a mao sai da venda. */
export async function desfazerNotaDeRetorno(id, { por = null } = {}) {
  const venda = await lerVendaDoRetorno(id);
  if (!venda) return recusa("Venda não encontrada.");
  if (!venda.notaDeRetorno) return recusa(venda.notaDeDevolucao ? "A devolução veio do Mercado Livre: não há o que desfazer." : "Esta venda não tem nota de retorno.");
  if (venda.notaDeRetorno.emitidaEm) {
    await prisma.notaDeRetorno.update({ where: { pedidoId: venda.id }, data: { numero: null, emitidaEm: null, valor: null, chave: null, xml: null, nomeDoXml: null, registradaPor: por } });
    await naReclamacao(venda.id, { notaDevolucaoEm: null, notaDevolucaoNumero: null, notaDevolucaoPor: null });
  } else await prisma.notaDeRetorno.delete({ where: { pedidoId: venda.id } });
  await marcarNotasDeDevolucao({ soDoPedido: venda.id });
  return { ok: true };
}

/** A linha do registro de atividades, igual na tela e no MCP: a nota de retorno antes e depois. */
export const descritorDoRetorno = (id) => ({
  ler: () => (id ? lerVendaDoRetorno(id) : null),
  linha: async (_resultado, antes) => {
    const venda = (id && (await lerVendaDoRetorno(id))) || antes;
    if (!venda) return { resumo: "Nota de retorno: venda não encontrada" };
    const codigo = String(venda.numeroDaVenda ?? venda.numero);
    return {
      alvo: { tipo: "pedidoDeVenda", id: venda.id, codigo },
      relacionados: [marca("pedidoDeVenda", codigo)].filter(Boolean),
      resumo: `Venda ${codigo}: ${textoDoRetorno(venda.retorno) ?? "sem nota de retorno"}`,
      antes: { notaDeRetorno: antes?.retorno ?? null },
      depois: { notaDeRetorno: venda.retorno },
    };
  },
});

/** O XML guardado, para o download. */
export const lerXmlDaNotaDeRetorno = (pedidoId) => prisma.notaDeRetorno.findUnique({ where: { pedidoId: String(pedidoId) }, select: { xml: true, numero: true } });
