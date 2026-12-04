import { Prisma } from "@/generated/prisma/client";

import { EXPRESSAO_BUSCA_PRODUTO, padraoLike, palavrasDaBusca, todasAsPalavrasOuTambem } from "@/lib/buscaAmpla";
import { prisma } from "@/lib/db";

/**
 * A lista de Estoque > Etiquetas (spec 2026-12-02, "Telas e fluxo" 2): os produtos com estoque (fora servico), com as pecas
 * ja etiquetadas. Ordena e pagina no banco, como as outras listas do Rise.
 */

export const COLUNAS_DAS_ETIQUETAS = ["sku", "nome", "localizacao", "estoque", "comEtiqueta"];

// A localizacao ordena como prateleira ("A1", "M2", "M10"), nao como texto ("M10" antes de "M2"): letras, depois o numero.
// Quem nao tem localizacao vai para o fim nas duas direcoes, para a lista de quem anda pela prateleira comecar pelo que tem lugar.
function ordemDaLista(ordenar, direcao) {
  const sentido = Prisma.raw(direcao === "desc" ? "DESC" : "ASC");
  const porCodigo = Prisma.sql`p."sku" ASC`;
  switch (ordenar) {
    case "nome":
      return Prisma.sql`lower(p."tituloBase") ${sentido}, ${porCodigo}`;
    case "localizacao":
      return Prisma.sql`(nullif(trim(p."localizacao"), '') IS NULL) ASC,
        upper(substring(p."localizacao" from '^[^0-9]*')) ${sentido},
        nullif(substring(p."localizacao" from '[0-9]+'), '')::int ${sentido} NULLS LAST,
        upper(p."localizacao") ${sentido}, ${porCodigo}`;
    case "estoque":
      return Prisma.sql`p."estoque" ${sentido}, ${porCodigo}`;
    case "comEtiqueta":
      return Prisma.sql`"comEtiqueta" ${sentido}, ${porCodigo}`;
    case "sku":
      return Prisma.sql`p."sku" ${sentido}`;
    default:
      return porCodigo;
  }
}

/**
 * @returns {Promise<{ linhas: Array<{ id: string, sku: string, nome: string, localizacao: string|null, estoque: number, comEtiqueta: number }>, total: number, pagina: number, totalPaginas: number }>}
 */
export async function listarProdutosParaEtiquetas({ busca = "", ordenar = null, direcao = "asc", pagina = 1, porPagina = 25 } = {}) {
  const palavras = palavrasDaBusca(busca);
  // A mesma busca da lista de Produtos (todas as palavras, sem acento) e a localizacao, para achar o que esta numa prateleira.
  const condicaoDaBusca = palavras.length
    ? Prisma.sql`AND ${todasAsPalavrasOuTambem(
        EXPRESSAO_BUSCA_PRODUTO,
        palavras,
        (palavra) => Prisma.sql` OR lower(coalesce(p."localizacao", '')) LIKE ${padraoLike(palavra)}`,
      )}`
    : Prisma.empty;
  const onde = Prisma.sql`WHERE p."estoque" > 0 AND NOT p."servico" AND NOT p."insumo" ${condicaoDaBusca}`;

  const [{ total }] = await prisma.$queryRaw`SELECT count(*)::int AS "total" FROM "Produto" p ${onde}`;
  const tamanho = Math.max(1, Number(porPagina) || 25);
  const totalPaginas = Math.max(1, Math.ceil(total / tamanho));
  const atual = Math.min(Math.max(1, Number.parseInt(pagina, 10) || 1), totalPaginas);

  // `comEtiqueta` = pecas nos saquinhos nao cancelados (o lote desfeito ja cancelou os seus).
  const linhas = await prisma.$queryRaw`
    SELECT p."id", p."sku", p."tituloBase" AS "nome", p."localizacao", p."estoque", coalesce(e."pecas", 0)::int AS "comEtiqueta"
    FROM "Produto" p
    LEFT JOIN (
      SELECT l."produtoId", sum(s."unidades") AS "pecas"
      FROM "Saquinho" s JOIN "LoteDeEstoque" l ON l."id" = s."loteId"
      WHERE s."canceladoEm" IS NULL
      GROUP BY l."produtoId"
    ) e ON e."produtoId" = p."id"
    ${onde}
    ORDER BY ${ordemDaLista(COLUNAS_DAS_ETIQUETAS.includes(ordenar) ? ordenar : null, direcao)}
    LIMIT ${tamanho} OFFSET ${(atual - 1) * tamanho}`;

  return { linhas, total, pagina: atual, totalPaginas };
}
