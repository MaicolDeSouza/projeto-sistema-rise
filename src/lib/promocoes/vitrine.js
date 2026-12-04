/**
 * O que a lista de Produtos e o cadastro mostram da promocao ATIVA do produto (Central de promocoes, Tarefa 12). Puro: recebe
 * as promocoes ATIVAS ja lidas (uma consulta so, com `produtoId in [...]`) e devolve numeros e texto simples, que atravessam a
 * fronteira servidor/cliente (Decimal e Date nao atravessam).
 *
 * Loja e balcao: o preco da promocao embaixo do `precoVenda` riscado. ML: so uma linha pequena, sem riscar, porque a promocao
 * do ML nao mexe no preco do Rise. O produto pode ter varios anuncios do ML em promocao (o de 1 un. e os kits); a linha mostra
 * o do anuncio de 1 un. (o que NAO tem composicao, ou cujo codigo e o SKU do produto) e, sem ele, o MENOR preco.
 */

const numero = (valor) => (valor === null || valor === undefined ? NaN : Number(valor));

/** Sim quando o anuncio e o de 1 unidade: sem kit de composicao, ou com o codigo do kit igual ao SKU do produto. */
function ehDeUmaUnidade(promocao, sku) {
  const codigo = promocao.anuncio?.dados?.composicao?.codigo ?? null;
  return !codigo || String(codigo) === String(sku);
}

const resumo = (promocao) => ({ preco: Number(promocao.precoPromocional), fim: new Date(promocao.fim).toISOString() });

/**
 * `promocoes`: as ATIVAS de UM produto (`grupo`, `situacao`, `precoPromocional`, `fim`, `anuncio.dados`). Devolve
 * `{ loja, ml }`, cada um `{ preco, fim }` ou null.
 */
export function promocoesDaVitrine(promocoes, sku) {
  const ativas = (promocoes ?? []).filter((p) => p.situacao === "ATIVA" && numero(p.precoPromocional) > 0);
  const lojas = ativas.filter((p) => p.grupo === "LOJA_BALCAO");
  const mls = ativas.filter((p) => p.grupo === "ML");
  const loja = lojas.length > 0 ? lojas.reduce((a, b) => (new Date(b.criadoEm ?? 0) > new Date(a.criadoEm ?? 0) ? b : a)) : null;
  const unidades = mls.filter((p) => ehDeUmaUnidade(p, sku));
  const candidatas = unidades.length > 0 ? unidades : mls;
  const ml = candidatas.length > 0 ? candidatas.reduce((a, b) => (numero(b.precoPromocional) < numero(a.precoPromocional) ? b : a)) : null;
  return { loja: loja ? resumo(loja) : null, ml: ml ? resumo(ml) : null };
}

/** Agrupa as promocoes lidas por produto: `Map<produtoId, { loja, ml }>` (so quem tem alguma). */
export function vitrineDosProdutos(promocoes, skuDe) {
  const porProduto = new Map();
  for (const p of promocoes ?? []) {
    const lista = porProduto.get(p.produtoId) ?? [];
    lista.push(p);
    porProduto.set(p.produtoId, lista);
  }
  const mapa = new Map();
  for (const [produtoId, lista] of porProduto) {
    const v = promocoesDaVitrine(lista, skuDe(produtoId));
    if (v.loja || v.ml) mapa.set(produtoId, v);
  }
  return mapa;
}
