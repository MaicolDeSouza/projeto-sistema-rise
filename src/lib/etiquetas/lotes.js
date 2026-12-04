import { numeroDoPedido } from "@/lib/compras/regras";
import { prisma } from "@/lib/db";
import { numeroDaOrdem } from "@/lib/producao/regras";

/**
 * Lotes de estoque (spec 2026-12-02-etiquetas-de-estoque-design.md, "Lotes"). Decisao do dono em 02/12/2026: cada chegada de
 * compra lancada no estoque e um lote, numerado por produto (1, 2, 3...), e o estoque antigo e o lote 1. O numero nunca volta:
 * o lote desfeito continua existindo, para nenhuma etiqueta ja impressa passar a apontar para outro lote.
 *
 * Lote nao mexe no estoque (o ajuste de estoque, o balanco e a venda nao criam nem alteram lote): e uma camada por cima.
 */

/**
 * Cria o proximo lote do produto dentro da transacao de quem lanca. A linha do produto e travada antes de ler o maior numero:
 * duas chegadas do mesmo produto ao mesmo tempo (dois itens do mesmo pedido, "Lancar todos") esperam uma a outra.
 * @returns {Promise<{ id: string, numero: number }>}
 */
export async function criarLoteNaTransacao(tx, { produtoId, origem, quantidade, lancamentoId = null, ordemDeProducaoId = null, observacao = null, criadoPor = null }) {
  await tx.$queryRaw`SELECT "id" FROM "Produto" WHERE "id" = ${String(produtoId)} FOR UPDATE`;
  const maior = await tx.loteDeEstoque.aggregate({ where: { produtoId: String(produtoId) }, _max: { numero: true } });
  return tx.loteDeEstoque.create({
    data: {
      produtoId: String(produtoId),
      numero: (maior._max.numero ?? 0) + 1,
      origem,
      quantidade,
      lancamentoId,
      ordemDeProducaoId,
      observacao,
      criadoPor,
    },
    select: { id: true, numero: true },
  });
}

/**
 * O lancamento da compra foi desfeito: o lote fica marcado e os saquinhos vivos dele, cancelados (as etiquetas ja coladas
 * deixam de valer). Lancamento de antes das etiquetas nao tem lote, e nada muda.
 */
export async function desfazerLoteDoLancamento(tx, lancamentoId) {
  const lote = await tx.loteDeEstoque.findUnique({ where: { lancamentoId: String(lancamentoId) }, select: { id: true } });
  if (!lote) return { saquinhosCancelados: 0 };
  const agora = new Date();
  await tx.loteDeEstoque.update({ where: { id: lote.id }, data: { desfeitoEm: agora } });
  const cancelados = await tx.saquinho.updateMany({ where: { loteId: lote.id, canceladoEm: null }, data: { canceladoEm: agora } });
  return { saquinhosCancelados: cancelados.count };
}

function quantidadeInteira(valor) {
  const numero = Number(String(valor ?? "").trim());
  return Number.isInteger(numero) && numero >= 1 ? numero : null;
}

/** "Novo lote manual": o que nao veio por compra nem producao. Nao mexe no estoque. */
export async function criarLoteManual(produtoId, { quantidade, observacao = null, criadoPor = null } = {}) {
  const pecas = quantidadeInteira(quantidade);
  if (!pecas) return { ok: false, erro: "Informe a quantidade de peças do lote (número inteiro, 1 ou mais)." };
  const produto = await prisma.produto.findUnique({ where: { id: String(produtoId ?? "") }, select: { id: true } });
  if (!produto) return { ok: false, erro: "Produto não encontrado. Recarregue a página." };
  const texto = String(observacao ?? "").trim() || null;
  const lote = await prisma.$transaction((tx) =>
    criarLoteNaTransacao(tx, { produtoId: produto.id, origem: "MANUAL", quantidade: pecas, observacao: texto, criadoPor }),
  );
  return { ok: true, lote: { ...lote, origem: "MANUAL", quantidade: pecas } };
}

/**
 * Os lotes do produto, do mais recente para o mais antigo. `comEtiqueta` e a soma das unidades dos saquinhos nao cancelados
 * (quanto ja foi etiquetado; nao baixa com a venda na fase 1).
 */
export async function lotesDoProduto(produtoId) {
  const lotes = await prisma.loteDeEstoque.findMany({
    where: { produtoId: String(produtoId ?? "") },
    orderBy: { numero: "desc" },
    include: { saquinhos: { where: { canceladoEm: null }, select: { unidades: true } } },
  });
  const lancamentoIds = lotes.map((lote) => lote.lancamentoId).filter(Boolean);
  const ordemIds = lotes.map((lote) => lote.ordemDeProducaoId).filter(Boolean);
  const [lancamentos, ordens] = await Promise.all([
    lancamentoIds.length
      ? prisma.lancamentoDoItemDeCompra.findMany({
          where: { id: { in: lancamentoIds } },
          select: { id: true, item: { select: { pedido: { select: { id: true, numero: true } } } } },
        })
      : [],
    ordemIds.length ? prisma.ordemDeProducao.findMany({ where: { id: { in: ordemIds } }, select: { id: true, numero: true } }) : [],
  ]);
  const pedidoDe = new Map(lancamentos.map((l) => [l.id, l.item.pedido]));
  const ordemDe = new Map(ordens.map((o) => [o.id, o]));
  return lotes.map((lote) => {
    const pedido = lote.lancamentoId ? pedidoDe.get(lote.lancamentoId) : null;
    const ordem = lote.ordemDeProducaoId ? ordemDe.get(lote.ordemDeProducaoId) : null;
    return {
      id: lote.id,
      numero: lote.numero,
      origem: lote.origem,
      quantidade: lote.quantidade,
      observacao: lote.observacao,
      criadoEm: lote.criadoEm,
      desfeitoEm: lote.desfeitoEm,
      comEtiqueta: lote.saquinhos.reduce((soma, s) => soma + s.unidades, 0),
      ...(pedido ? { pedidoId: pedido.id, numeroDoPedido: numeroDoPedido(pedido.numero) } : {}),
      ...(ordem ? { ordemDeProducaoId: ordem.id, numeroDaOrdem: numeroDaOrdem(ordem.numero) } : {}),
    };
  });
}

/**
 * Implantacao: o lote 1 (INICIAL) de todo produto com estoque maior que zero e sem lote nenhum, com o estoque do dia. Fora
 * servico e kit (o estoque do kit e calculado pelas pecas). Sem `confirmar` so lista. Idempotente: quem ja tem lote fica.
 * `skuComeca` restringe (o teste usa os ZZ-ETQ-*).
 */
export async function criarLotesIniciais({ confirmar = false, skuComeca = null, criadoPor = "implantacao" } = {}) {
  const candidatos = await prisma.produto.findMany({
    where: {
      estoque: { gt: 0 },
      servico: false,
      // Insumo nao leva etiqueta de estoque (nao e mercadoria).
      insumo: false,
      tipo: { not: "COMPOSICAO" },
      lotesDeEstoque: { none: {} },
      ...(skuComeca ? { sku: { startsWith: skuComeca } } : {}),
    },
    select: { id: true, sku: true, estoque: true },
    orderBy: { sku: "asc" },
  });
  const produtos = candidatos.map((p) => ({ id: p.id, sku: p.sku, quantidade: p.estoque }));
  if (!confirmar) return { produtos, criados: 0 };
  let criados = 0;
  for (const produto of produtos) {
    // Um por transacao, relendo dentro dela: um lote criado no meio (chegada de compra) nao vira o lote 1 em dobro.
    const criado = await prisma.$transaction(async (tx) => {
      const [linha] = await tx.$queryRaw`SELECT "estoque" FROM "Produto" WHERE "id" = ${produto.id} FOR UPDATE`;
      if (!linha || linha.estoque <= 0) return false;
      if ((await tx.loteDeEstoque.count({ where: { produtoId: produto.id } })) > 0) return false;
      await criarLoteNaTransacao(tx, { produtoId: produto.id, origem: "INICIAL", quantidade: linha.estoque, criadoPor });
      return true;
    });
    if (criado) criados++;
  }
  return { produtos, criados };
}
