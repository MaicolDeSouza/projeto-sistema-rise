import { Prisma } from "@/generated/prisma/client";

import { prisma } from "@/lib/db";

/**
 * O "E" da coluna Canais da lista de Produtos (pedido do dono em 10/12/2026, Opcao 1): diz de relance quem tem etiqueta
 * de estoque impressa.
 *
 * - sem E: o produto nunca teve etiqueta impressa (a maioria; riscar todos esconderia o aviso de quem acabou);
 * - E verde ("tem"): ha saquinho impresso que nao foi cancelado nem saiu numa venda;
 * - E riscado ("acabou"): ja teve etiqueta impressa, nao sobrou nenhuma e ainda ha estoque: e o "imprimir mais".
 *
 * So conta o IMPRESSO (`impressoEm`): saquinho criado cuja impressao falhou nao pos etiqueta em lugar nenhum. "Saiu numa
 * venda" e a marca da conferencia de vendas (`saiuEm`, o bipe); venda que sai sem bipar o saquinho nao baixa o E.
 * A regra do lote (`comEtiqueta` em lotes.js e lista.js) e outra: conta o que foi etiquetado, saido ou nao.
 */

const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

/**
 * @param {{ impressos?: number, vivos?: number, pecas?: number, estoque?: number }} conta do produto
 * @returns {{ estado: "tem" | "acabou", saquinhos: number, pecas: number, rotulo: string } | null}
 */
export function estadoDoIconeDeEtiqueta({ impressos = 0, vivos = 0, pecas = 0, estoque = 0 } = {}) {
  if (vivos > 0) {
    return {
      estado: "tem",
      saquinhos: vivos,
      pecas,
      rotulo: `Etiquetas: ${plural(vivos, "saquinho", "saquinhos")} com etiqueta (${plural(pecas, "peça", "peças")})`,
    };
  }
  if (impressos > 0 && estoque > 0) {
    return { estado: "acabou", saquinhos: 0, pecas: 0, rotulo: "Etiquetas: acabaram (nenhum saquinho com etiqueta e ainda há estoque)" };
  }
  return null;
}

/**
 * O "E" de cada produto, numa consulta so (agregada no banco: o filtro passa o acervo inteiro de quem ja imprimiu).
 * Produto sem E nao entra no mapa.
 * @param {Array<{ id: string, estoque: number }>} produtos
 * @returns {Promise<Map<string, NonNullable<ReturnType<typeof estadoDoIconeDeEtiqueta>>>>}
 */
export async function iconesDeEtiquetaDosProdutos(produtos) {
  const lista = Array.isArray(produtos) ? produtos : [];
  // `Prisma.join` de lista vazia da erro.
  if (lista.length === 0) return new Map();
  const linhas = await prisma.$queryRaw`
    SELECT l."produtoId" AS "produtoId",
           count(*)::int AS "impressos",
           count(*) FILTER (WHERE s."canceladoEm" IS NULL AND s."saiuEm" IS NULL)::int AS "vivos",
           coalesce(sum(s."unidades") FILTER (WHERE s."canceladoEm" IS NULL AND s."saiuEm" IS NULL), 0)::int AS "pecas"
    FROM "Saquinho" s JOIN "LoteDeEstoque" l ON l."id" = s."loteId"
    WHERE s."impressoEm" IS NOT NULL AND l."produtoId" IN (${Prisma.join(lista.map((produto) => String(produto.id)))})
    GROUP BY l."produtoId"`;
  const estoqueDe = new Map(lista.map((produto) => [String(produto.id), Number(produto.estoque) || 0]));
  const icones = new Map();
  for (const linha of linhas) {
    const icone = estadoDoIconeDeEtiqueta({ ...linha, estoque: estoqueDe.get(linha.produtoId) ?? 0 });
    if (icone) icones.set(linha.produtoId, icone);
  }
  return icones;
}
