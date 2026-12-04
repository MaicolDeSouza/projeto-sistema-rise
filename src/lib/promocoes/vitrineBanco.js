import { prisma } from "@/lib/db";
import { vitrineDosProdutos } from "@/lib/promocoes/vitrine";

/**
 * As promocoes ATIVAS (Loja e balcao e ML) dos produtos da pagina: UMA consulta com `produtoId in [...]`, nunca uma por
 * linha. Falha aqui nao derruba a lista nem o cadastro: sem promocao na tela.
 */
export async function vitrineDaPromocaoDosProdutos(produtos) {
  const ids = (produtos ?? []).map((p) => p.id);
  if (ids.length === 0) return new Map();
  try {
    const promocoes = await prisma.promocao.findMany({
      where: { produtoId: { in: ids }, situacao: "ATIVA" },
      select: { produtoId: true, grupo: true, situacao: true, precoPromocional: true, fim: true, criadoEm: true, anuncio: { select: { dados: true } } },
    });
    const skus = new Map(produtos.map((p) => [p.id, p.sku]));
    return vitrineDosProdutos(promocoes, (id) => skus.get(id));
  } catch (excecao) {
    console.error("[produtos] promocoes ativas", excecao);
    return new Map();
  }
}
