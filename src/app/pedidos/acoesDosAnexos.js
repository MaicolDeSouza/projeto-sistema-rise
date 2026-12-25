"use server";

import { revalidatePath } from "next/cache";

import { negarSemAcesso, sessaoDeAcessos } from "@/lib/acessos/servidor";
import { anexarNaVenda, excluirAnexoDaVenda } from "@/lib/pedidos/anexos";

/**
 * Os anexos da venda (24/12/2026): anexar e excluir, na venda nova (`rascunho` = o numero do registro de trabalho) e na
 * venda pronta (`pedido` = o id). Pedem `acao.pedidos.editar`; ver e baixar e de quem ve Vendas. So no Rise.
 */

const ACESSO = ["acao.pedidos.editar", "executar"];
const texto = (valor) => (typeof valor === "string" ? valor : "");

async function protegendo(trabalho) {
  try {
    return await trabalho();
  } catch (erro) {
    console.error("[anexos da venda]", erro);
    return { ok: false, erro: "Não foi possível concluir. Tente de novo." };
  }
}

const donoDe = (rascunho, pedido) => (texto(pedido) ? { pedido: texto(pedido) } : { rascunho: Number(rascunho) || 0 });

export async function anexarNaVendaAcao(formData) {
  const negado = await negarSemAcesso(...ACESSO);
  if (negado) return negado;
  return protegendo(async () => {
    const pedido = texto(formData.get("pedido"));
    const resultado = await anexarNaVenda(donoDe(formData.get("rascunho"), pedido), formData.getAll("arquivos"), { grupo: texto(formData.get("grupo")), quem: (await sessaoDeAcessos()).login ?? "pc" });
    if (resultado.ok && pedido) revalidatePath(`/pedidos/${pedido}`);
    return resultado;
  });
}

/**
 * O clipe da parcela (25/12/2026): o comprovante entra como um anexo da venda que sabe a parcela. Trocar = `trocando` e o antigo,
 * que so sai depois de o novo estar gravado. Sem `revalidatePath`: a pagina releria o Bling e o digitado se perderia.
 */
export async function anexarComprovanteAcao(formData) {
  const negado = await negarSemAcesso(...ACESSO);
  if (negado) return negado;
  return protegendo(async () => {
    const dono = donoDe(formData.get("rascunho"), texto(formData.get("pedido")));
    const parcela = Number(formData.get("parcela"));
    if (!Number.isInteger(parcela) || parcela < 1 || parcela > 60) return { ok: false, erro: "Parcela inválida." };
    const resultado = await anexarNaVenda(dono, [formData.get("arquivo")], { grupo: "COMPROVANTE", parcela, quem: (await sessaoDeAcessos()).login ?? "pc" });
    const antigo = texto(formData.get("trocando"));
    if (!resultado.ok || !antigo) return resultado;
    const semOAntigo = await excluirAnexoDaVenda(dono, antigo);
    return semOAntigo.ok ? semOAntigo : resultado;
  });
}

export async function excluirComprovanteAcao({ rascunho = null, pedido = null, anexoId } = {}) {
  const negado = await negarSemAcesso(...ACESSO);
  if (negado) return negado;
  if (typeof anexoId !== "string" || !anexoId) return { ok: false, erro: "Anexo inválido." };
  return protegendo(() => excluirAnexoDaVenda(donoDe(rascunho, pedido), anexoId));
}

export async function excluirAnexoDaVendaAcao({ rascunho = null, pedido = null, anexoId } = {}) {
  const negado = await negarSemAcesso(...ACESSO);
  if (negado) return negado;
  if (typeof anexoId !== "string" || !anexoId) return { ok: false, erro: "Anexo inválido." };
  return protegendo(async () => {
    const resultado = await excluirAnexoDaVenda(donoDe(rascunho, pedido), anexoId);
    if (resultado.ok && texto(pedido)) revalidatePath(`/pedidos/${texto(pedido)}`);
    return resultado;
  });
}
