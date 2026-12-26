import SecaoDoAnuncio from "@/components/anuncios/ml/SecaoDoAnuncio";

import { lucroDaVenda } from "./AbaLucro";
import { moeda } from "./formato";

/**
 * O cartao Totais da venda pronta. O lucro mora na aba Lucro desde 26/12/2026 (pedido do dono: "Tirar o olho"); aqui fica so a
 * cor: venda com prejuizo tem o total em vermelho, para quem ve custo.
 */
export default function TotaisDaVenda({ pedido, totais, veCusto = false }) {
  const prejuizo = Boolean(veCusto && lucroDaVenda(pedido)?.lucro < 0);

  return (
    <SecaoDoAnuncio titulo="Totais" ajuda="Subtotal: os produtos pelo preço cheio. Desconto: o dos itens mais o geral. Frete: o cobrado do cliente.">
      <div className="grid items-start gap-4 sm:grid-cols-[minmax(0,1fr)_auto]">
        <dl className="grid max-w-80 grid-cols-[1fr_auto] gap-x-4 gap-y-0.5 rounded-md border border-borda bg-fundo/50 px-3 py-2.5 text-sm tabular-nums">
          <dt className="text-suave">Subtotal</dt>
          <dd className="text-right">{moeda.format(totais.subtotal)}</dd>
          <dt className="text-suave">Desconto</dt>
          <dd className="text-right">− {moeda.format(totais.desconto)}</dd>
          <dt className="text-suave">Frete</dt>
          <dd className="text-right">{moeda.format(totais.frete)}</dd>
        </dl>
        <div
          className={`flex min-w-48 items-center gap-3 self-stretch rounded-lg border px-4 py-4 ${prejuizo ? "border-red-200 bg-red-50" : "border-emerald-200 bg-emerald-50"}`}
          title={prejuizo ? "Esta venda deu prejuízo" : undefined}
        >
          <div className="ml-auto text-right">
            <p className={`text-xs font-medium ${prejuizo ? "text-red-700" : "text-emerald-700"}`}>Total da venda</p>
            <p className={`text-2xl font-semibold tabular-nums ${prejuizo ? "text-red-700" : "text-emerald-800"}`}>{moeda.format(totais.total)}</p>
          </div>
        </div>
      </div>
    </SecaoDoAnuncio>
  );
}
