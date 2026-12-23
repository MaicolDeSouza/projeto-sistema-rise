import Link from "next/link";

import { DescricaoDiversos, FotosDaVenda } from "@/components/pedidos/DiversosDaVenda";
import { diaEHora, moeda } from "@/components/pedidos/formato";
import FotoComLupa from "@/components/ui/FotoComLupa";

/**
 * A lista do botao "Rascunhos (N)" de Vendas: os rascunhos abertos, do mais novo ao mais antigo. Cada linha abre o
 * rascunho; o com varios itens usa o mesmo "Diversos (N itens)" da lista de vendas.
 */
export default function TabelaRascunhos({ rascunhos }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-borda bg-superficie">
      <table className="w-full text-sm">
        <thead className="bg-fundo text-left text-xs font-medium text-suave">
          <tr>
            <th className="px-3 py-2">Rascunho</th>
            <th className="w-14 px-2 py-2" aria-label="Foto" />
            <th className="w-[38%] px-2 py-2">Itens</th>
            <th className="w-[22%] px-2 py-2">Cliente</th>
            <th className="px-2 py-2">Origem</th>
            <th className="px-2 py-2">Criado</th>
            <th className="px-3 py-2 text-right">Total</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-borda">
          {rascunhos.map((rascunho) => {
            const [primeiro] = rascunho.itens;
            const varios = rascunho.itens.length > 1;
            return (
              <tr key={rascunho.numero} className="transition-colors hover:bg-fundo">
                <td className="px-3 py-2 whitespace-nowrap">
                  <Link href={`/pedidos/rascunhos/${rascunho.numero}`} className="font-semibold text-acento tabular-nums hover:underline">
                    Rascunho {rascunho.numero}
                  </Link>
                </td>
                <td className="px-2 py-2">
                  {varios ? <FotosDaVenda itens={rascunho.itens} /> : primeiro?.foto ? <FotoComLupa src={primeiro.foto} alt={primeiro.titulo} /> : <span className="block h-11 w-11 rounded border border-borda bg-fundo" />}
                </td>
                <td className="max-w-0 px-2 py-2">
                  {varios ? <DescricaoDiversos itens={rascunho.itens} /> : primeiro ? <span className="block truncate">{`${primeiro.quantidade}× ${primeiro.titulo}`}</span> : <span className="text-suave">Sem itens</span>}
                </td>
                <td className="max-w-0 px-2 py-2">
                  <span className="block truncate">{rascunho.cliente?.nome ?? <span className="text-suave">Sem cliente</span>}</span>
                </td>
                <td className="px-2 py-2 whitespace-nowrap text-suave">
                  {rascunho.editaPedidoId ? (
                    <Link href={`/pedidos/${rascunho.editaPedidoId}?aba=geral`} className="hover:text-acento hover:underline">
                      Edição da Venda {rascunho.editaDaVenda ?? ""}
                    </Link>
                  ) : rascunho.clonadoDoPedidoId ? (
                    <Link href={`/pedidos/${rascunho.clonadoDoPedidoId}?aba=geral`} className="hover:text-acento hover:underline">
                      Clone da Venda {rascunho.clonadoDaVenda ?? ""}
                    </Link>
                  ) : (
                    "Nova venda"
                  )}
                </td>
                <td className="px-2 py-2 whitespace-nowrap text-suave tabular-nums" title={`Por ${rascunho.criadoPor || "—"}`}>
                  {diaEHora(rascunho.criadoEm)}
                </td>
                <td className="px-3 py-2 text-right font-medium whitespace-nowrap tabular-nums">{moeda.format(rascunho.total)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
