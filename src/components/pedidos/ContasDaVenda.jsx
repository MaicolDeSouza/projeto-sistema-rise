import Link from "next/link";

import AvisoDaConta from "@/components/financeiro/AvisoDaConta";
import SituacaoDaConta from "@/components/financeiro/SituacaoDaConta";
import BolhaDeAjuda from "@/components/ui/BolhaDeAjuda";
import { CAMINHO_DA_LISTA } from "@/lib/financeiro/lista";
import { dataBR } from "@/lib/propostas/regras";

import { moeda } from "./formato";

// O valor da conta nao e o total da venda nestes canais (`contasEsperadasDoPedido`), e a diferenca pareceria um erro.
const O_QUE_E_O_VALOR = {
  MERCADO_LIVRE: "O que cai no Mercado Pago, já sem a comissão e o frete que o Mercado Livre cobra da loja.",
  LOJA_INTEGRADA: "O que cai na conta: o total da venda já sem a taxa cobrada pelo Pagali (Pix) ou pelo Mercado Pago (cartão).",
};

/**
 * As contas a receber da venda (Financeiro, 25/12/2026), uma linha por parcela: aqui se ve se o dinheiro entrou; receber e
 * editar e na conta. Nasceu dentro da aba Pagamento da venda; como essa aba saiu em 24/12/2026 (pedido do dono), virou um
 * quadro proprio da aba Geral, logo abaixo de Pagamento | Frete, na venda editavel e na travada. `pedido.contas` ja vem
 * cortado do servidor para quem nao ve o Financeiro; sem conta, o quadro nao aparece (regra 4 do Padrao visual).
 */
export default function ContasDaVenda({ contas, hoje, podeAbrir = false }) {
  if (!contas?.length) return null;
  const oQueEOValor = O_QUE_E_O_VALOR[contas[0].grupo];
  return (
    <section aria-label="Contas a receber" data-tour="contas-a-receber" className="overflow-clip rounded-lg border border-borda">
      <h3 className="border-b border-borda px-4 py-2.5 text-sm font-semibold">Contas a receber</h3>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-fundo text-left text-xs tracking-wide text-suave uppercase">
            <tr>
              <th className="px-4 py-2 font-medium">Conta</th>
              <th className="px-3 py-2 font-medium">Parcela</th>
              <th className="px-3 py-2 font-medium">Vencimento</th>
              <th className="px-3 py-2 text-right font-medium">
                <span className="inline-flex items-center gap-1">
                  Valor
                  {oQueEOValor && <BolhaDeAjuda variante="inline" texto={oQueEOValor} />}
                </span>
              </th>
              <th className="px-3 py-2 text-right font-medium">Falta</th>
              <th className="py-2 pr-4 pl-8 font-medium">Situação</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-borda">
            {contas.map((conta) => (
              <tr key={conta.id} className={conta.status === "CANCELADA" ? "text-suave" : ""}>
                <td className="px-4 py-2 whitespace-nowrap tabular-nums">
                  {podeAbrir ? (
                    // "Todas": a conta do ML ou da LI tambem aparece na lista que fica atras da janela.
                    <Link href={`${CAMINHO_DA_LISTA}?grupo=todas&conta=${conta.id}`} className="rounded text-acento hover:underline focus-visible:outline-2 focus-visible:outline-acento">
                      {conta.codigo}
                    </Link>
                  ) : (
                    conta.codigo
                  )}
                </td>
                <td className="px-3 py-2 tabular-nums">
                  {conta.parcela}/{conta.parcelas}
                </td>
                <td className="px-3 py-2 whitespace-nowrap tabular-nums">{dataBR(conta.vencimento)}</td>
                <td className="px-3 py-2 text-right whitespace-nowrap tabular-nums">{moeda.format(conta.valor)}</td>
                <td className="px-3 py-2 text-right whitespace-nowrap tabular-nums">
                  {conta.status === "CANCELADA" || conta.falta === 0 ? <span className="text-suave">—</span> : <span className="font-medium">{moeda.format(conta.falta)}</span>}
                </td>
                <td className="py-2 pr-4 pl-8">
                  <span className="flex items-center gap-2">
                    <SituacaoDaConta conta={conta} hoje={hoje} />
                    {conta.aviso && <AvisoDaConta aviso={conta.aviso} />}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
