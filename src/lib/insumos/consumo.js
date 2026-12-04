import { prisma } from "@/lib/db";
import { ajustarEstoqueNaTransacao } from "@/lib/ajusteRapido";
import { girarRibbon } from "@/lib/insumos/regras";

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
 * A mesma baixa para VARIOS fatos do mesmo insumo, numa transacao so (a impressao de 500 saquinhos fazia 500 baixas, uma a
 * uma). Cada chave continua com a SUA linha de consumo de 1 unidade (e ela que a reimpressao bate), mas o estoque sai num
 * movimento so, com a soma. Sem saldo para todas, as primeiras chaves baixam 1 e as demais ficam com 0, como na baixa de
 * uma so. Chave que ja existe nao conta de novo.
 *
 * @param {{ chaves: string[], produtoId: string, origem: string, observacao?: string }} dados
 * @returns {Promise<{ ok: true, baixado: number, repetidos: number } | { ok: false, erro: string }>}
 */
export async function consumirInsumoEmLote({ chaves, produtoId, origem, observacao } = {}) {
  try {
    const unicas = [...new Set((Array.isArray(chaves) ? chaves : []).filter(Boolean))];
    if (!unicas.length || !produtoId) return { ok: true, baixado: 0, repetidos: 0 };

    return await prisma.$transaction(async (tx) => {
      const linhas = await tx.$queryRaw`SELECT "sku", "estoque", "insumo" FROM "Produto" WHERE "id" = ${produtoId} FOR UPDATE`;
      if (linhas.length === 0 || !linhas[0].insumo) return { ok: true, baixado: 0, repetidos: 0 };

      // Com a linha do insumo travada, quem gravou antes estas chaves ja terminou: as que existem saem aqui, e o indice
      // unico continua de guarda (P2002 desfaz o lote inteiro, la embaixo).
      const existentes = await tx.consumoDeInsumo.findMany({ where: { chave: { in: unicas } }, select: { chave: true } });
      const jaContadas = new Set(existentes.map((consumo) => consumo.chave));
      const novas = unicas.filter((chave) => !jaContadas.has(chave));
      const baixado = Math.min(novas.length, Math.max(0, linhas[0].estoque));

      let movimentoId = null;
      if (baixado > 0) {
        const ajuste = await ajustarEstoqueNaTransacao(tx, produtoId, {
          tipo: "SAIDA",
          quantidade: baixado,
          motivo: "Consumo",
          observacao: observacao || `${novas.length} ${String(origem ?? "")}`.trim(),
          doSistema: true,
        });
        if (!ajuste.ok) throw new Error(ajuste.erro);
        movimentoId = ajuste.movimentoId;
      }
      if (novas.length) {
        await tx.consumoDeInsumo.createMany({
          data: novas.map((chave, posicao) => ({
            chave,
            produtoId,
            sku: linhas[0].sku,
            origem: String(origem ?? ""),
            pedido: 1,
            baixado: posicao < baixado ? 1 : 0,
            movimentoId: posicao < baixado ? movimentoId : null,
          })),
        });
      }
      return { ok: true, baixado, repetidos: unicas.length - novas.length };
    });
  } catch (erro) {
    console.error("[insumos] consumo em lote", produtoId, erro);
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
 * O ribbon nao sai por etiqueta: cada impressao soma as etiquetas ao contador do rolo atual (`Produto.insumoUsado`) e,
 * quando o contador passa do rendimento, um rolo sai do estoque. A linha do consumo e gravada sempre (mesmo sem rolo
 * virado): e a chave dela que impede a mesma impressao de somar duas vezes.
 *
 * Sem ribbon ativo ou sem rendimento cadastrado nao ha conta a fazer. O estoque nunca fica negativo.
 *
 * @returns {Promise<{ ok: true, rolos: number, repetido?: true } | { ok: false, erro: string }>}
 */
export async function consumirRibbon({ chave, etiquetas } = {}) {
  try {
    const quantas = Math.floor(Number(etiquetas));
    if (!chave || !(quantas >= 1)) return { ok: true, rolos: 0 };
    const ribbon = await insumoDoTipo("RIBBON");
    if (!ribbon) return { ok: true, rolos: 0 };

    return await prisma.$transaction(async (tx) => {
      const linhas = await tx.$queryRaw`SELECT "sku", "estoque", "insumoRendimento", "insumoUsado" FROM "Produto" WHERE "id" = ${ribbon.id} AND "insumo" AND "insumoTipo" = 'RIBBON' FOR UPDATE`;
      const atual = linhas[0];
      if (!atual || !(atual.insumoRendimento >= 1)) return { ok: true, rolos: 0 };

      const { usado, rolos } = girarRibbon({ usado: atual.insumoUsado, rendimento: atual.insumoRendimento, etiquetas: quantas });
      const baixado = Math.min(rolos, Math.max(0, atual.estoque));
      const consumo = await tx.consumoDeInsumo.create({
        data: { chave, produtoId: ribbon.id, sku: atual.sku, origem: "ribbon", pedido: rolos, baixado },
        select: { id: true },
      });
      await tx.produto.update({ where: { id: ribbon.id }, data: { insumoUsado: usado } });
      if (baixado > 0) {
        const ajuste = await ajustarEstoqueNaTransacao(tx, ribbon.id, { tipo: "SAIDA", quantidade: baixado, motivo: "Consumo", observacao: chave, doSistema: true });
        if (!ajuste.ok) throw new Error(ajuste.erro);
        await tx.consumoDeInsumo.update({ where: { id: consumo.id }, data: { movimentoId: ajuste.movimentoId } });
      }
      return { ok: true, rolos };
    });
  } catch (erro) {
    if (erro?.code === "P2002") return { ok: true, rolos: 0, repetido: true };
    console.error("[insumos] ribbon", chave, erro);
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
