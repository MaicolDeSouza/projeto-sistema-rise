import { randomBytes } from "node:crypto";

import { prisma } from "@/lib/db";
import { config } from "@/lib/integracoes/config";
import { lerPedidoDeVenda } from "@/lib/pedidos/banco";

/**
 * O LINK PUBLICO da venda (pedido do dono em 24/12/2026), no molde do da proposta (`propostas/linkPublico.js`): uma
 * chave aleatoria de 43 caracteres por venda, criada no primeiro clique e nunca trocada, e o endereco
 * `/p/venda/<chave>` que o cliente abre sem login. A pagina le a venda a cada visita. O formato e conferido aqui E no
 * Caddy, antes de qualquer consulta.
 */

export const FORMATO_DA_CHAVE = /^[A-Za-z0-9_-]{43}$/;

export async function linkPublicoDaVenda(pedidoId) {
  const venda = await prisma.pedidoDeVenda.findUnique({ where: { id: String(pedidoId ?? "") }, select: { id: true, linkPublico: true } });
  if (!venda) return { ok: false, erro: "Venda não encontrada." };
  let chave = venda.linkPublico;
  if (!chave) {
    // updateMany com linkPublico null: dois cliques ao mesmo tempo nao trocam a chave que o primeiro ja copiou.
    await prisma.pedidoDeVenda.updateMany({ where: { id: venda.id, linkPublico: null }, data: { linkPublico: randomBytes(32).toString("base64url") } });
    chave = (await prisma.pedidoDeVenda.findUnique({ where: { id: venda.id }, select: { linkPublico: true } })).linkPublico;
  }
  const base = (config.appUrlPublica || config.appUrl || "").replace(/\/+$/, "");
  return { ok: true, url: `${base}/p/venda/${chave}` };
}

/** A venda de uma chave publica (inteira, sem corte por acesso: quem abre e o cliente dela), ou null. */
export async function vendaPelaChavePublica(chave) {
  if (!FORMATO_DA_CHAVE.test(String(chave ?? ""))) return null;
  const achada = await prisma.pedidoDeVenda.findUnique({ where: { linkPublico: chave }, select: { id: true } });
  return achada ? lerPedidoDeVenda(achada.id) : null;
}
