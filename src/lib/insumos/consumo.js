import { prisma } from "@/lib/db";
import { ajustarEstoqueNaTransacao } from "@/lib/ajusteRapido";

/**
 * A baixa automatica de insumo (spec 2026-12-03-insumos-design.md, secao 7): UM caminho so, com chave unica.
 *
 * Quem dispara (a impressao da etiqueta, a compra do frete, a venda lida) chama DEPOIS do proprio trabalho e fora da
 * propria transacao: nada daqui lanca, porque faltar um saquinho na contagem nunca pode impedir uma etiqueta de sair ou
 * um pedido de ser lido. A chave (`ConsumoDeInsumo.chave`, unica) e o que garante que o mesmo fato nao desconta duas
 * vezes, mesmo com a rotina relendo o pedido de 5 em 5 minutos.
 */

const texto = (erro) => (erro instanceof Error ? erro.message : String(erro));

/**
 * Desconta `quantidade` do insumo, uma vez por `chave`. O estoque nunca fica negativo: sem saldo, baixa o que ha e a
 * linha guarda o pedido e o baixado (a diferenca e o que a contagem ja nao tinha).
 *
 * @returns {Promise<{ ok: true, baixado: number, repetido?: true } | { ok: false, erro: string }>}
 */
export async function consumirInsumo({ chave, produtoId, quantidade, origem } = {}) {
  try {
    const pedido = Math.floor(Number(quantidade));
    if (!chave || !produtoId || !(pedido >= 1)) return { ok: true, baixado: 0 };

    return await prisma.$transaction(async (tx) => {
      // A linha do produto e travada antes de tudo: a segunda chamada com a mesma chave espera aqui e, ao inserir,
      // bate no indice unico (P2002, tratado la embaixo).
      const linhas = await tx.$queryRaw`SELECT "sku", "estoque", "insumo" FROM "Produto" WHERE "id" = ${produtoId} FOR UPDATE`;
      if (linhas.length === 0 || !linhas[0].insumo) return { ok: true, baixado: 0 };

      const baixado = Math.min(pedido, Math.max(0, linhas[0].estoque));
      const consumo = await tx.consumoDeInsumo.create({
        data: { chave, produtoId, sku: linhas[0].sku, origem: String(origem ?? ""), pedido, baixado },
        select: { id: true },
      });
      if (baixado > 0) {
        const ajuste = await ajustarEstoqueNaTransacao(tx, produtoId, {
          tipo: "SAIDA",
          quantidade: baixado,
          motivo: "Consumo",
          observacao: chave,
          doSistema: true,
        });
        // Lancar desfaz a linha do consumo junto: um consumo sem movimento ficaria marcado como feito sem ter baixado.
        if (!ajuste.ok) throw new Error(ajuste.erro);
        await tx.consumoDeInsumo.update({ where: { id: consumo.id }, data: { movimentoId: ajuste.movimentoId } });
      }
      return { ok: true, baixado };
    });
  } catch (erro) {
    if (erro?.code === "P2002") return { ok: true, baixado: 0, repetido: true };
    console.error("[insumos] consumo", chave, erro);
    return { ok: false, erro: texto(erro) };
  }
}

/**
 * Devolve ao estoque o que a `chave` baixou (a etiqueta de frete cancelada, o saquinho cancelado). Uma vez so: a
 * segunda chamada, a chave que nao existe e o insumo apagado devolvem 0.
 *
 * @returns {Promise<{ ok: true, devolvido: number } | { ok: false, erro: string }>}
 */
export async function devolverConsumo(chave) {
  try {
    if (!chave) return { ok: true, devolvido: 0 };

    return await prisma.$transaction(async (tx) => {
      const linhas = await tx.$queryRaw`SELECT "id", "produtoId", "baixado", "devolvidoEm" FROM "ConsumoDeInsumo" WHERE "chave" = ${chave} FOR UPDATE`;
      const consumo = linhas[0];
      if (!consumo || consumo.devolvidoEm || !consumo.produtoId) return { ok: true, devolvido: 0 };

      if (consumo.baixado > 0) {
        const ajuste = await ajustarEstoqueNaTransacao(tx, consumo.produtoId, {
          tipo: "ENTRADA",
          quantidade: consumo.baixado,
          motivo: "Devolução de consumo",
          observacao: chave,
          doSistema: true,
        });
        if (!ajuste.ok) throw new Error(ajuste.erro);
      }
      await tx.consumoDeInsumo.update({ where: { id: consumo.id }, data: { devolvidoEm: new Date() } });
      return { ok: true, devolvido: consumo.baixado };
    });
  } catch (erro) {
    console.error("[insumos] devolucao", chave, erro);
    return { ok: false, erro: texto(erro) };
  }
}

/**
 * O insumo ATIVO de um tipo. Os tipos unicos (etiqueta de estoque, ribbon, etiqueta de envio) tem um so, e o cadastro
 * garante; nos outros, o mais antigo.
 */
export async function insumoDoTipo(tipo) {
  return prisma.produto.findFirst({
    where: { insumo: true, insumoTipo: tipo, ativo: true },
    orderBy: { criadoEm: "asc" },
    select: { id: true, sku: true, insumoRendimento: true, insumoUsado: true, insumoDesde: true },
  });
}
