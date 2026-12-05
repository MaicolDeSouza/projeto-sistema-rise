import { fotoParaPdf, emParalelo } from "@/lib/compras/dadosDoPdf";
import { prisma } from "@/lib/db";
import { FOTO_PRINCIPAL } from "@/lib/pedidos/banco";
import { linhasDaVenda, STATUS_DA_FOLHA } from "@/lib/pedidos/folha/dados";

/**
 * O que a folha de separacao le do banco (spec 2026-12-05-folha-de-separacao-design.md). SO LEITURA: abrir o PDF de
 * novo nunca marca venda nenhuma; quem marca "em separacao" e a acao do botao (`marcarParaAFolha`).
 */

export { STATUS_DA_FOLHA };
/** Teto de vendas numa impressao (50 paginas): a rota monta o PDF inteiro na memoria. */
export const MAXIMO_DA_FOLHA = 200;

const PRODUTO_DA_FOLHA = {
  id: true,
  sku: true,
  tituloBase: true,
  localizacao: true,
  tipo: true,
  pecasProprias: true,
  servico: true,
  componentes: { select: { componenteId: true, quantidade: true } },
  arquivos: FOTO_PRINCIPAL,
};

/** Os ids como a tela mandou: so texto, sem repetir, no maximo `MAXIMO_DA_FOLHA`. */
export function idsDaFolha(ids) {
  const limpos = (Array.isArray(ids) ? ids : []).filter((id) => typeof id === "string").map((id) => id.trim()).filter(Boolean);
  return [...new Set(limpos)].slice(0, MAXIMO_DA_FOLHA);
}

/**
 * Os produtos dos itens das vendas (`pedidos` com `itens`) e as pecas dos kits de composicao, do jeito que
 * `linhasDaVenda` le. A conferencia de vendas usa a mesma leitura: a linha da folha e a da conferencia sao a mesma.
 * @returns {Promise<Map<string, object>>}
 */
export async function produtosDasVendas(pedidos) {
  const dosItens = [...new Set(pedidos.flatMap((p) => p.itens.map((i) => i.produtoId)).filter(Boolean))];
  const produtos = dosItens.length ? await prisma.produto.findMany({ where: { id: { in: dosItens } }, select: PRODUTO_DA_FOLHA }) : [];
  const produtosPorId = new Map(produtos.map((p) => [p.id, p]));
  // O kit de composicao sai peca a peca: as pecas que nenhum item trouxe sao lidas a parte.
  const dasPecas = [...new Set(produtos.filter((p) => p.tipo === "COMPOSICAO").flatMap((p) => p.componentes.map((c) => c.componenteId)))].filter((id) => id && !produtosPorId.has(id));
  if (dasPecas.length) {
    for (const peca of await prisma.produto.findMany({ where: { id: { in: dasPecas } }, select: PRODUTO_DA_FOLHA })) produtosPorId.set(peca.id, peca);
  }
  return produtosPorId;
}

/** A etiqueta do Rise (pedido do Bling): o envio de ida vivo, o mais novo. Cancelado e expirado nao contam. */
export async function enviosDoRiseDasVendas(pedidos) {
  const doBling = pedidos.filter((p) => p.origem === "BLING").map((p) => p.id);
  const envios = doBling.length
    ? await prisma.envio.findMany({
        where: { pedidoDeVendaId: { in: doBling }, direcao: "IDA", status: { notIn: ["CANCELADO", "EXPIRADO"] } },
        orderBy: { criadoEm: "desc" },
        select: { pedidoDeVendaId: true, servicoNome: true, transportadoraNome: true },
      })
    : [];
  const enviosDoRise = new Map();
  for (const envio of envios) {
    if (!enviosDoRise.has(envio.pedidoDeVendaId)) enviosDoRise.set(envio.pedidoDeVendaId, { servico: envio.servicoNome ?? null, transportadora: envio.transportadoraNome ?? null });
  }
  return enviosDoRise;
}

/**
 * As vendas pedidas que ainda podem ser separadas, com os itens, os produtos (e as pecas dos kits de composicao), a
 * etiqueta do Rise dos pedidos do Bling e a foto de cada produto que sai na folha.
 * @returns {Promise<{ pedidos: object[], produtosPorId: Map<string, object>, enviosDoRise: Map<string, { servico: string|null, transportadora: string|null }>, fotos: Map<string, Buffer|null> }>}
 */
export async function lerVendasDaFolha(ids) {
  const unicos = idsDaFolha(ids);
  const vazio = { pedidos: [], produtosPorId: new Map(), enviosDoRise: new Map(), fotos: new Map() };
  if (!unicos.length) return vazio;
  const pedidos = await prisma.pedidoDeVenda.findMany({
    where: { id: { in: unicos }, status: { in: STATUS_DA_FOLHA } },
    include: { itens: { orderBy: { ordem: "asc" } } },
  });
  if (!pedidos.length) return vazio;

  const produtosPorId = await produtosDasVendas(pedidos);
  const enviosDoRise = await enviosDoRiseDasVendas(pedidos);

  // Foto so do que sai numa linha (a peca, nao o kit) e que tem foto; servico e item fora do Rise ficam sem.
  const naFolha = new Set(pedidos.flatMap((p) => linhasDaVenda(p.itens, produtosPorId)).filter((l) => l.produtoId && !l.servico).map((l) => l.produtoId));
  const comFoto = [...naFolha].map((id) => produtosPorId.get(id)).filter((p) => p?.arquivos?.[0]?.arquivo);
  const imagens = await emParalelo(comFoto, (p) => fotoParaPdf({ tipo: "arquivo", sku: p.sku, nome: p.arquivos[0].arquivo }));
  const fotos = new Map(comFoto.map((p, i) => [p.id, imagens[i]]));

  return { pedidos, produtosPorId, enviosDoRise, fotos };
}
