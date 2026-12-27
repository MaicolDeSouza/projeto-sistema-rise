/**
 * O ESTOQUE VIRTUAL de um produto, em linhas para a `DicaRapida`: o que esta a caminho nos pedidos de compra enviados, com
 * a previsao de entrega (pedido do dono em 07/11/2026: "Previsao de entrega: Em 10 dias"). Com mais de um pedido, uma linha
 * por pedido. Usado no estoque da lista de Produtos e na Qtd. dos itens da venda e da proposta (27/12/2026).
 */
const previsaoDo = (pedido) => (pedido.previsao ? `${pedido.previsao}${pedido.data ? ` (${pedido.data})` : ""}` : "sem prazo no pedido");
const atrasado = (pedido) => (pedido.dias !== null && pedido.dias < 0 ? "text-amber-300" : "");

export function LinhasDoEstoqueVirtual({ virtual }) {
  const sozinho = virtual.pedidos.length === 1 ? virtual.pedidos[0] : null;
  return (
    <>
      <span className="block font-semibold">Estoque virtual: {virtual.quantidade.toLocaleString("pt-BR")} un. a caminho</span>
      {sozinho ? (
        <>
          <span className={`block ${atrasado(sozinho)}`}>
            Previsão de entrega: {previsaoDo(sozinho)}
            <span className="text-slate-400"> · {sozinho.codigo}</span>
          </span>
          {/* O fornecedor do pedido (pedido do dono em 25/11/2026). */}
          {sozinho.fornecedor && <span className="block">Fornecedor: {sozinho.fornecedor}</span>}
        </>
      ) : (
        virtual.pedidos.map((pedido, indice) => (
          <span key={`${pedido.codigo}-${indice}`} className={`block ${atrasado(pedido)}`}>
            {pedido.codigo}
            {pedido.fornecedor ? ` · ${pedido.fornecedor}` : ""} · {pedido.quantidade.toLocaleString("pt-BR")} un. · {previsaoDo(pedido)}
          </span>
        ))
      )}
    </>
  );
}

/**
 * A dica da Qtd. de um item (pedido do dono em 27/12/2026: "desta forma consigo verificar se tem compra"): o estoque e o que
 * esta a caminho. `virtual` vem do `comACaminho`: nulo = nao se sabe (sem acesso ao estoque exato, kit) e a linha nao
 * aparece; sem pedidos = "Nada a caminho". Estoque nulo = sem dica.
 */
export function dicaDaQuantidade({ estoque, quantidade, virtual }) {
  if (estoque === null || estoque === undefined) return null;
  const numero = Number(estoque).toLocaleString("pt-BR");
  return (
    <>
      <span className="block font-semibold">{Number(estoque) >= 0 && Number(quantidade) > Number(estoque) ? `Só ${numero} em estoque` : `${numero} em estoque`}</span>
      {virtual && (virtual.pedidos.length > 0 ? <LinhasDoEstoqueVirtual virtual={virtual} /> : <span className="block">Nada a caminho</span>)}
    </>
  );
}
