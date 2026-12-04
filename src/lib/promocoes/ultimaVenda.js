import { prisma } from "@/lib/db";
import { statusDoPedido } from "@/lib/pedidos/status";

/**
 * Ultima venda do produto (spec 5 da Central de promocoes). O "parado" da central e a data da ultima venda de cada
 * produto; ela e gravada em `Produto.ultimaVendaEm/ultimaVendaCanal` pela leitura de pedidos e, uma vez so, pela carga dos
 * ultimos 12 meses do Bling (`ultimaVendaCarga.js`).
 *
 * Um kit vendido conta como venda das PECAS e do proprio kit: o kit nao vai ao estoque como unidade, quem sai da prateleira
 * sao as pecas, e o dono olha cada uma para saber o que esta parado.
 */

/**
 * As linhas `{ produtoId, em, canal }` que um pedido gera. Pura.
 *
 * `itensCasados` e `[{ produtoId, pecas: [produtoIdDaPeca, ...] }]` (item sem produto no Rise nao conta). A data e a da venda
 * (`em` sobrescreve a do pedido: o Bling so tem o dia e o Rise guarda a hora da 1a leitura). Pedido cancelado nao gera nada:
 * o status e o do Rise (`status`) ou, sem ele, o calculado do status da origem. O mesmo produto aparece uma vez so (um
 * pedido com o item e o kit que o contem nao duplica a linha).
 */
export function vendasDoPedido(normalizado, itensCasados, { status = null, em = null, canal = null } = {}) {
  const n = normalizado ?? {};
  const situacao =
    status ??
    statusDoPedido({ origem: n.origem, statusDaOrigem: n.statusDaOrigem, tags: n.tags ?? [], envio: n.envio ?? {}, devolucao: n.devolucao ?? null }).status;
  // Cancelado nunca foi venda; status que o Rise nao conhece (`desconhecido`) nao e motivo para esconder a venda.
  if (situacao === "CANCELADO") return [];
  const quando = new Date(em ?? n.dataDaVenda);
  if (Number.isNaN(quando.getTime())) return [];
  const origem = canal ?? n.canal ?? n.origem ?? null;
  const vistos = new Set();
  const linhas = [];
  const somar = (produtoId) => {
    if (!produtoId || vistos.has(produtoId)) return;
    vistos.add(produtoId);
    linhas.push({ produtoId, em: quando, canal: origem });
  };
  for (const item of itensCasados ?? []) {
    if (!item?.produtoId) continue;
    somar(item.produtoId);
    for (const peca of item.pecas ?? []) somar(peca);
  }
  return linhas;
}

/**
 * Grava a ultima venda. So AVANCA: o pedido antigo relido (o Bling relê pedidos alterados de meses atras) nao pode voltar a
 * data de um produto que vendeu depois. Devolve quantos produtos mudaram. `tx` e o prisma ou uma transacao.
 */
export async function gravarUltimaVenda(tx, vendas) {
  // Uma linha por produto, a mais nova: dois itens do mesmo produto no lote nao disputam a mesma gravacao.
  const maisNova = new Map();
  for (const venda of vendas ?? []) {
    if (!venda?.produtoId) continue;
    const atual = maisNova.get(venda.produtoId);
    if (!atual || venda.em > atual.em) maisNova.set(venda.produtoId, venda);
  }
  let mudaram = 0;
  for (const { produtoId, em, canal } of maisNova.values()) {
    mudaram += await tx.$executeRaw`UPDATE "Produto" SET "ultimaVendaEm" = ${em}, "ultimaVendaCanal" = ${canal}::"Canal" WHERE id = ${produtoId} AND ("ultimaVendaEm" IS NULL OR "ultimaVendaEm" < ${em})`;
  }
  return mudaram;
}

/**
 * Depois de o pedido gravado (`aplicarPedidoLido`, fora da transacao): le os itens que ficaram no banco e as pecas dos kits
 * e grava a ultima venda. Le do banco, e nao do que o casamento devolveu, porque o item ja foi regravado com o produto certo
 * (vinculo manual incluido). `status` e `em` sao os que o Rise calculou para o pedido.
 */
export async function registrarUltimaVendaDoPedido({ pedidoId, normalizado, status, em }, { db = prisma } = {}) {
  const itens = await db.itemDoPedidoDeVenda.findMany({
    where: { pedidoId, produtoId: { not: null } },
    select: { produtoId: true, produto: { select: { componentes: { select: { componenteId: true } } } } },
  });
  const casados = itens.map((item) => ({ produtoId: item.produtoId, pecas: (item.produto?.componentes ?? []).map((c) => c.componenteId) }));
  const vendas = vendasDoPedido(normalizado, casados, { status, em });
  if (vendas.length === 0) return 0;
  return gravarUltimaVenda(db, vendas);
}
