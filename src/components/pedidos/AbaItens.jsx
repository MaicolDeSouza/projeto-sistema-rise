import { Package } from "lucide-react";

import FotoComLupa from "@/components/ui/FotoComLupa";
import { codigoVendido } from "@/lib/pedidos/codigo";
import { textoDoPrazo } from "@/lib/propostas/regras";

import CopiarCodigo from "./CopiarCodigo";
import { moeda } from "./formato";

/** O "R" do Rise na linha do item: verde quando o produto esta Conferido, fosco quando nao, cinza quando nao existe no Rise. */
function IconeDoRise({ item }) {
  if (!item.produtoId) {
    return (
      <span title="Fora do Rise: o código do canal não casou com nenhum produto" className="flex h-5 w-5 items-center justify-center rounded bg-zinc-200 text-[11px] font-bold text-zinc-500">
        ?
      </span>
    );
  }
  return (
    <span
      title={item.conferido ? "Produto conferido no Rise" : "Produto no Rise, ainda não conferido"}
      className={`flex h-5 w-5 items-center justify-center rounded text-[11px] font-bold text-white ${item.conferido ? "bg-emerald-600" : "bg-emerald-600/35"}`}
    >
      R
    </span>
  );
}

const TH = "border-l border-borda px-2 py-2 text-left font-medium first:border-l-0";
const TD = "border-l border-borda px-2 py-2 align-top first:border-l-0";

/** Quantos o cliente comprou na linha: no kit do ML, os KITS (09/11/2026); as unidades do kit ficam so na dica. */
const vendidos = (item) => (item.quantidadeDoKit > 1 ? Math.round(item.quantidade / item.quantidadeDoKit) : Number(item.quantidade) || 0);

/** O desconto em reais da linha: o preco cheio x o vendido, menos o que a linha somou. Diferenca de centavo nao conta. */
export function descontoDaLinha(item) {
  const desconto = Math.round((vendidos(item) * (Number(item.precoUnitario) || 0) - (Number(item.total) || 0)) * 100) / 100;
  return desconto >= 0.01 ? desconto : 0;
}

/**
 * Os itens da venda na tabela da proposta e da venda nova (pedido do dono em 24/12/2026: a venda pronta "deve se comportar
 * graficamente igual como se tivesse criando uma venda nova"): Foto, Produto, Codigo, Local, Qtd., Preco, Desc. e Total,
 * `table-fixed` com as colunas divididas por linhas. So leitura. Os totais moram no cartao Totais, logo abaixo. Ate ali
 * (04/11/2026) eram 4 colunas com os totais no pe da tabela.
 */
export default function AbaItens({ pedido }) {
  const itens = pedido.itens ?? [];
  return (
    <div>
      <table className="w-full table-fixed border-collapse text-sm">
        <colgroup>
          <col className="w-14" />
          <col />
          <col className="w-32" />
          <col className="w-20" />
          <col className="w-16" />
          <col className="w-26" />
          <col className="w-24" />
          <col className="w-28" />
        </colgroup>
        <thead className="border-b border-borda bg-[#f7f9fb] text-xs text-suave">
          <tr>
            <th className={TH}>
              <span className="sr-only">Foto</span>
            </th>
            <th className={TH}>Produto</th>
            <th className={TH}>Código</th>
            <th className={TH}>Local</th>
            <th className={TH}>Qtd.</th>
            <th className={TH}>Preço</th>
            <th className={TH}>Desc.</th>
            <th className={TH}>Total</th>
          </tr>
        </thead>
        <tbody>
          {itens.map((item) => {
            const codigo = codigoVendido({ sku: item.produto?.sku, codigoNaOrigem: item.codigoNaOrigem, quantidadeDoKit: item.quantidadeDoKit });
            const desconto = descontoDaLinha(item);
            return (
              <tr key={item.id} className="border-b border-borda last:border-b-0">
                <td className={TD}>
                  {item.produto?.foto ? (
                    <FotoComLupa src={item.produto.foto} alt={item.titulo} className="h-10 w-10" />
                  ) : (
                    <span className="flex h-10 w-10 items-center justify-center rounded border border-borda bg-fundo text-suave">
                      <Package size={16} aria-hidden="true" />
                    </span>
                  )}
                </td>
                <td className={`${TD} min-w-0`}>
                  {/* O nome abre o produto em nova aba (pedido do dono em 04/11/2026). */}
                  {item.produto ? (
                    <a href={`/produtos/${item.produto.id}`} target="_blank" rel="noreferrer" title="Abrir o produto em nova aba" className="block truncate hover:text-acento hover:underline">
                      {item.titulo}
                    </a>
                  ) : (
                    <span className="block truncate">{item.titulo}</span>
                  )}
                  <span className="mt-1 flex items-center gap-1.5 text-xs text-suave">
                    <IconeDoRise item={item} />
                    {item.produto && !(item.quantidadeDoKit > 1) && item.codigoNaOrigem && item.codigoNaOrigem !== item.produto.sku && <span title="Código no canal">({item.codigoNaOrigem})</span>}
                    {/* O prazo do item (24/12/2026): so o que nao e pronta entrega; o geral fica no cartao Dados para a NF. */}
                    {item.prontaEntrega === false && Number(item.prazoDiasUteis) > 0 && <span className="tabular-nums">Prazo: {textoDoPrazo(item)}</span>}
                  </span>
                  {/* A observacao do item (24/12/2026): so no Rise; sai no PDF e no link da venda. */}
                  {item.observacaoDoItem && <p className="mt-1.5 rounded border border-amber-200 bg-amber-50 px-2 py-1 text-xs whitespace-pre-line text-amber-900">{item.observacaoDoItem}</p>}
                </td>
                {/* O codigo VENDIDO (09/11/2026): no kit do ML, o do anuncio (910207_20), com o produto base na dica. Nao
                    abre o produto: seleciona-se e tem o botao Copiar. */}
                <td className={`${TD} pt-3`}>
                  <span className="group flex items-center gap-1 font-mono text-xs">
                    <span className="min-w-0 break-all select-text" title={item.produto && item.quantidadeDoKit > 1 ? `Kit de ${item.quantidadeDoKit} do ${item.produto.sku}` : undefined}>
                      {codigo ?? "—"}
                    </span>
                    {codigo && <CopiarCodigo codigo={codigo} />}
                  </span>
                </td>
                <td className={`${TD} pt-3 font-mono text-xs`} title={item.produto?.localizacao ? "Localização no estoque" : undefined}>
                  {item.produto?.localizacao ?? "—"}
                </td>
                <td className={`${TD} pt-3 tabular-nums`} title={item.quantidadeDoKit > 1 ? `Kit de ${item.quantidadeDoKit} unidades` : undefined}>
                  {vendidos(item)}
                </td>
                <td className={`${TD} pt-3 whitespace-nowrap tabular-nums`}>{moeda.format(item.precoUnitario ?? 0)}</td>
                <td className={`${TD} pt-3 whitespace-nowrap tabular-nums`}>{desconto > 0 ? `− ${moeda.format(desconto)}` : "—"}</td>
                <td className={`${TD} pt-3 font-medium whitespace-nowrap tabular-nums`}>{moeda.format(item.total ?? 0)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <PedidosDoCarrinho carrinho={pedido.carrinho} />
    </div>
  );
}

const SITUACAO_NO_CARRINHO = {
  ATIVO: null,
  CANCELADO: { texto: "Cancelado", classe: "bg-zinc-100 text-zinc-600" },
  DEVOLVIDO: { texto: "Devolvido", classe: "bg-amber-50 text-amber-800" },
};

/**
 * Os pedidos do ML dentro do carrinho (04/12/2026): a venda e o carrinho inteiro, e cada pedido do ML aparece com o que
 * comprou. O cancelado ou devolvido sai da conta (itens, total e lucro) e fica aqui, riscado, para o operador saber por que
 * a venda tem menos itens que o carrinho.
 */
function PedidosDoCarrinho({ carrinho }) {
  const pedidos = Array.isArray(carrinho) ? carrinho : [];
  if (pedidos.length < 2) return null;
  return (
    <div className="border-t border-borda px-5 py-3 text-sm">
      <p className="mb-1.5 text-xs font-medium tracking-wide text-suave uppercase">Carrinho do Mercado Livre · {pedidos.length} pedidos, um envio</p>
      <ul className="space-y-1">
        {pedidos.map((p) => {
          const situacao = SITUACAO_NO_CARRINHO[p.situacao] ?? null;
          return (
            <li key={p.pedido} className="flex min-w-0 items-baseline gap-2">
              <span className="shrink-0 select-text font-mono text-xs text-suave">{p.pedido}</span>
              <span className={`min-w-0 truncate ${situacao ? "text-suave line-through" : ""}`}>
                {(p.itens ?? []).map((item) => item.titulo).join(" · ") || "—"}
              </span>
              {situacao && <span className={`shrink-0 rounded px-1.5 py-0.5 text-[11px] font-medium ${situacao.classe}`}>{situacao.texto}</span>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
