import { clienteBling } from "@/lib/blingSync/cliente";
import { prisma } from "@/lib/db";
import { aplicarPedidoLido } from "@/lib/pedidos/banco";
import { lerPedidoDaOrigem } from "@/lib/pedidos/leitura";

import { marcarVendaComoEntregue } from "./entrega";
import { MAXIMO_DO_RASTREIO, NOME_DO_PASSO, PASSOS_A_MAO, STATUS_COM_ETIQUETA, comEnvioAMao, desfazerPasso, instanteDoPasso, marcarPasso, motivoDoPasso, ofertaDoEnvioAMao } from "./envioAMaoRegras";
import { extrasGuardados } from "./extras";
import { statusDoEnvio } from "./status";

/** A venda como as regras a veem, com a etiqueta do Rise ja conferida. Null quando nao existe. */
export async function lerParaEnvioAMao(id, { db = prisma } = {}) {
  const pedido = await db.pedidoDeVenda.findUnique({
    where: { id: String(id ?? "") },
    select: { id: true, numero: true, origem: true, idExterno: true, numeroDaVenda: true, status: true, statusDoEnvio: true, dataDaVenda: true, envio: true, extrasDoRise: true, itens: { select: { produto: { select: { servico: true } } } } },
  });
  if (!pedido) return null;
  const extras = extrasGuardados(pedido.extrasDoRise);
  const temEtiqueta = (await db.envio.count({ where: { pedidoDeVendaId: pedido.id, status: { in: STATUS_COM_ETIQUETA } } })) > 0;
  const venda = {
    ...pedido,
    entregueAMao: extras?.entregue ?? null,
    envioAMao: extras?.envioAMao ?? null,
    soServico: pedido.itens.length > 0 && pedido.itens.every((item) => item.produto?.servico),
  };
  return { ...venda, oferta: ofertaDoEnvioAMao(venda, { temEtiqueta }) };
}

/** Grava a marca (nula tira) relendo o resto dos extras: outra coisa pode ter sido salva no meio. */
async function gravarMarca(db, id, envioAMao, dados = {}) {
  const atuais = (await db.pedidoDeVenda.findUnique({ where: { id }, select: { extrasDoRise: true } }))?.extrasDoRise;
  const extras = { ...(atuais && typeof atuais === "object" && !Array.isArray(atuais) ? atuais : {}) };
  if (envioAMao) extras.envioAMao = envioAMao;
  else delete extras.envioAMao;
  await db.pedidoDeVenda.update({ where: { id }, data: { extrasDoRise: extras, ...dados } });
}

/**
 * Marca (ou, com `desfazer`, tira) um passo do envio. O status muda aqui mesmo, sem depender do Bling; a releitura logo
 * depois acerta pecas e contas pelas mesmas regras (`recalcular`), e se ela falhar a marca continua valendo.
 */
export async function marcarEnvioAMao(id, { passo, dia = null, rastreio, desfazer = false } = {}, { bling = clienteBling(), db = prisma, agora = new Date(), quem = null, exigirEscrita } = {}) {
  if (!PASSOS_A_MAO.includes(passo)) return { ok: false, erro: "Passo do envio inválido." };
  if (rastreio !== undefined && rastreio !== null && typeof rastreio !== "string") return { ok: false, erro: "Rastreio inválido." };
  const codigo = rastreio === undefined ? undefined : (rastreio ?? "").trim();
  if (codigo && codigo.length > MAXIMO_DO_RASTREIO) return { ok: false, erro: `Rastreio com no máximo ${MAXIMO_DO_RASTREIO} caracteres.` };
  const venda = await lerParaEnvioAMao(id, { db });
  if (!venda) return { ok: false, erro: "Venda não encontrada." };
  const { oferta, envioAMao } = venda;
  const pronto = { ok: true, pedidoId: venda.id, venda: venda.numeroDaVenda };

  if (desfazer) {
    if (oferta.motivo) return { ok: false, erro: `${oferta.motivo}.` };
    if (oferta.desfazer !== passo) return { ok: false, erro: oferta.desfazer ? `O passo atual é ${NOME_DO_PASSO[oferta.desfazer]}: desfaça esse primeiro.` : "Nenhum passo foi marcado à mão nesta venda." };
    if (passo === "ENTREGUE") {
      const desfeita = await marcarVendaComoEntregue(venda.id, false, { bling, db, agora, quem, exigirEscrita });
      if (!desfeita.ok) return desfeita;
      // So o rastreio, digitado junto com o Entregue, nao sustenta marca nenhuma.
      if (envioAMao && !envioAMao.postado && !envioAMao.transito) await gravarMarca(db, venda.id, null);
      return pronto;
    }
    const resta = desfazerPasso(envioAMao, passo);
    const nativo = statusDoEnvio({ origem: venda.origem, envio: venda.envio ?? {} });
    const base = venda.status === "ENVIADO" ? (envioAMao?.statusAntes ?? "PAGO") : venda.status;
    await gravarMarca(db, venda.id, resta, comEnvioAMao({ status: base, statusDoEnvio: nativo }, { envioAMao: resta }));
  } else {
    const motivo = motivoDoPasso(passo, oferta);
    if (motivo) return { ok: false, erro: `${motivo}.` };
    const anterior = passo === "POSTADO" ? null : passo === "ENTREGUE" && envioAMao?.transito ? [envioAMao.transito.em, "Em trânsito"] : envioAMao?.postado ? [envioAMao.postado.em, "Postado"] : null;
    const data = instanteDoPasso(dia, { agora, aPartirDe: anterior?.[0] ?? venda.dataDaVenda, nomeDoAnterior: anterior?.[1] ?? "a venda" });
    if (!data.ok) return data;
    const nova = marcarPasso(envioAMao, passo, { em: data.em, por: quem, rastreio: codigo, statusAntes: venda.status });
    if (passo === "ENTREGUE") {
      const entregue = await marcarVendaComoEntregue(venda.id, true, { bling, db, agora, quem, em: data.em, exigirEscrita });
      if (!entregue.ok) return entregue;
      if (codigo !== undefined) await gravarMarca(db, venda.id, nova);
      return pronto;
    }
    await gravarMarca(db, venda.id, nova, comEnvioAMao(venda, { envioAMao: nova }));
  }
  try {
    await aplicarPedidoLido(await lerPedidoDaOrigem("BLING", venda.idExterno, { bling }), { agora });
  } catch (erro) {
    console.error(`[envio a mao] pedido ${venda.idExterno}: a marca ficou gravada, mas a leitura logo depois falhou:`, erro?.message ?? erro);
  }
  return pronto;
}
