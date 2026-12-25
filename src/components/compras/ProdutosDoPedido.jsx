"use client";

import { useEffect } from "react";
import { X } from "lucide-react";

import FotoComLupa from "@/components/ui/FotoComLupa";
import { propsDoFundo } from "@/lib/fundoDaJanela";

/**
 * As colunas Codigo, Produto e Quantidade da lista de pedidos de compra (pedido do dono em 29/10/2026). Um produto:
 * o codigo, o nome e a quantidade dele. Varios: "Diversos" no codigo e na quantidade e "N produtos" no nome. Clicar em
 * qualquer uma das tres abre a janela com todos (codigo, nome e quantidade em colunas separadas).
 */
const celula = "block w-full min-w-0 truncate rounded px-1.5 py-0.5 text-left hover:bg-acento/5 hover:text-acento";

export function CelulaDoProduto({ produtos, coluna, aoAbrir }) {
  if (!produtos?.length) return <span className="text-suave">—</span>;
  const varios = produtos.length > 1;
  const [primeiro] = produtos;
  const texto =
    coluna === "codigo" ? (varios ? "Diversos" : primeiro.sku) : coluna === "quantidade" ? (varios ? "Diversos" : primeiro.quantidade) : varios ? `${produtos.length} produtos` : primeiro.nome;
  return (
    <button
      type="button"
      onClick={(evento) => {
        // O clique na linha abre o pedido; aqui abre so a janela dos produtos.
        evento.stopPropagation();
        aoAbrir();
      }}
      title={varios ? "Ver os produtos do pedido" : `${primeiro.sku} · ${primeiro.nome} · ${primeiro.quantidade}`}
      className={`${celula} ${coluna === "codigo" ? "font-mono text-xs" : ""} ${coluna === "quantidade" ? "text-right tabular-nums" : ""} ${varios && coluna !== "nome" ? "text-suave" : ""} ${varios && coluna === "nome" ? "font-medium text-acento" : ""}`}
    >
      {texto}
    </button>
  );
}

/**
 * O prazo de UM item na janela (pedido do dono em 10/12/2026: atraso por item). Ja lancado: nada. Atrasado em vermelho,
 * com os dias; no prazo, os dias que faltam; sem prazo dito; e o que chegou e falta lancar, "A conferir".
 */
function PrazoDoItem({ produto }) {
  if (!(produto.falta > 0)) return <span className="text-suave">—</span>;
  if (produto.atrasado) {
    const dias = -produto.prazoFaltam;
    return <span className="font-medium text-rose-600">{dias === 1 ? "1 dia atrasado" : `${dias} dias atrasado`} ({produto.prazo})</span>;
  }
  if (produto.semPrazo) return <span className="text-suave">Sem prazo</span>;
  if (produto.prazoFaltam === null || produto.prazoFaltam === undefined) return <span className="text-violet-700">A conferir</span>;
  if (produto.prazoFaltam === 0) return <span className="font-medium text-rose-600">Hoje ({produto.prazo})</span>;
  return (
    <span>
      {produto.prazoFaltam === 1 ? "1 dia" : `${produto.prazoFaltam} dias`} <span className="text-suave">({produto.prazo})</span>
    </span>
  );
}

/** `aCaminho` (pedido enviado ou em entrega parcial) acrescenta as colunas Falta e Prazo: no fechado elas nao dizem nada. */
export function JanelaProdutosDoPedido({ codigo, produtos, aCaminho = false, aoFechar }) {
  useEffect(() => {
    const fechar = (evento) => evento.key === "Escape" && aoFechar();
    window.addEventListener("keydown", fechar);
    return () => window.removeEventListener("keydown", fechar);
  }, [aoFechar]);

  const total = produtos.reduce((soma, produto) => soma + (Number(produto.quantidade) || 0), 0);
  const falta = produtos.reduce((soma, produto) => soma + (Number(produto.falta) || 0), 0);
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/50 p-4" onClick={(evento) => evento.stopPropagation()} {...propsDoFundo(aoFechar)}>
      <div role="dialog" aria-modal="true" aria-labelledby="produtos-do-pedido" className={`w-full ${aCaminho ? "max-w-4xl" : "max-w-2xl"} rounded-lg bg-superficie shadow-xl`}>
        <div className="flex items-center justify-between border-b border-borda px-4 py-3">
          <h2 id="produtos-do-pedido" className="font-semibold">
            Produtos de {codigo}
          </h2>
          <button type="button" onClick={aoFechar} aria-label="Fechar" className="rounded p-1.5 text-suave hover:bg-fundo hover:text-texto">
            <X size={16} />
          </button>
        </div>
        <div className="max-h-[60vh] overflow-y-auto">
          <table className="w-full text-sm">
            <thead className="sticky top-0 border-b border-borda bg-fundo text-left text-xs text-suave">
              <tr>
                <th className="w-14 px-4 py-2 font-medium">Foto</th>
                <th className="w-28 px-4 py-2 font-medium">Código</th>
                <th className="px-4 py-2 font-medium">Nome</th>
                <th className="w-28 px-4 py-2 text-right font-medium">Quantidade</th>
                {aCaminho && <th className="w-20 px-4 py-2 text-right font-medium">Falta</th>}
                {aCaminho && <th className="w-52 px-4 py-2 font-medium">Prazo</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-borda">
              {produtos.map((produto) => (
                <tr key={produto.sku}>
                  {/* Miniatura padrao do Rise (FotoComLupa): previa ao passar o mouse e foto grande no clique. */}
                  <td className="px-4 py-1.5">
                    {produto.foto ? <FotoComLupa src={produto.foto} alt={produto.nome} className="h-10 w-10" /> : <span className="block h-10 w-10 rounded border border-dashed border-borda" />}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-xs">{produto.sku}</td>
                  <td className="px-4 py-2.5">{produto.nome}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{produto.quantidade}</td>
                  {aCaminho && <td className="px-4 py-2.5 text-right tabular-nums">{produto.falta > 0 ? produto.falta : <span className="text-suave">—</span>}</td>}
                  {aCaminho && (
                    <td className="whitespace-nowrap px-4 py-2.5 tabular-nums">
                      <PrazoDoItem produto={produto} />
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
            {produtos.length > 1 && (
              <tfoot className="border-t border-borda text-sm">
                <tr>
                  <td className="px-4 py-2.5 text-suave" colSpan={3}>
                    {produtos.length} produtos
                  </td>
                  <td className="px-4 py-2.5 text-right font-semibold tabular-nums">{total}</td>
                  {aCaminho && <td className="px-4 py-2.5 text-right font-semibold tabular-nums">{falta}</td>}
                  {aCaminho && <td />}
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>
    </div>
  );
}
