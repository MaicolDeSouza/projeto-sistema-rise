import Link from "next/link";

import AvisoDaConta from "@/components/financeiro/AvisoDaConta";
import SituacaoDaConta from "@/components/financeiro/SituacaoDaConta";
import BolhaDeAjuda from "@/components/ui/BolhaDeAjuda";
import { CAMINHO_DA_LISTA } from "@/lib/financeiro/lista";
import { contasRepetemAsParcelas } from "@/lib/financeiro/regras";
import { dataBR } from "@/lib/propostas/regras";

import { abreviarPagamento, dataCompleta, moeda } from "./formato";

const SITUACAO = {
  approved: "Aprovado",
  accredited: "Aprovado",
  pending: "Pendente",
  in_process: "Em análise",
  authorized: "Autorizado",
  rejected: "Recusado",
  cancelled: "Cancelado",
  refunded: "Devolvido",
  charged_back: "Estornado",
};

const situacaoDe = (pg) => (pg.status ? (SITUACAO[String(pg.status).toLowerCase()] ?? pg.status) : null);
const valorDe = (pg) => Number(pg.valorPago ?? pg.valor ?? 0);
const vencimentoDe = (pg) => (pg.vencimento ? pg.vencimento.split("-").reverse().join("/") : null);

/** Um campo so de leitura do cartao (o rotulo pequeno em cima, como na proposta); sem valor nao desenha (regra 4). */
function Campo({ rotulo, children }) {
  if (children === null || children === undefined || children === "") return null;
  return (
    <div className="min-w-0">
      <dt className="text-xs font-medium text-suave">{rotulo}</dt>
      <dd className="mt-1 text-sm font-medium">{children}</dd>
    </div>
  );
}

// O valor da conta nao e o total da venda nestes canais (`contasEsperadasDoPedido`), e a diferenca pareceria um erro.
const O_QUE_E_O_VALOR = {
  MERCADO_LIVRE: "O que cai no Mercado Pago, já sem a comissão e o frete que o Mercado Livre cobra da loja.",
  LOJA_INTEGRADA: "O que cai na conta: o total da venda já sem a taxa do meio de pagamento (das Taxas de venda).",
};

/** As contas a receber da venda, uma linha por parcela: aqui se ve se o dinheiro entrou; receber e editar e na conta. */
function ContasAReceber({ contas, hoje, podeAbrir }) {
  const oQueEOValor = O_QUE_E_O_VALOR[contas[0].grupo];
  return (
    <section aria-label="Contas a receber" className="max-w-4xl overflow-clip rounded-lg border border-borda">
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

/**
 * Aba Pagamento, no visual do cartao Pagamento da proposta (pedido do dono em 23/12/2026; ate ali era uma lista de
 * linhas que se repetia inteira a cada parcela): Condicao, Forma, Parcelas e Total lado a lado, a linha de resumo
 * embaixo e, com mais de um pagamento (as parcelas do Bling, ou dois meios no ML), uma tabela com uma linha por parcela.
 * So mostra o que o canal informou. Aqui e somente leitura: o pagamento vem do canal.
 *
 * Embaixo, para quem ve o Financeiro (`pedido.contas` ja vem cortado do servidor), as contas a receber da venda. Quando elas
 * dizem o mesmo que as parcelas do Bling, a tabela das parcelas sai: seriam duas iguais, uma em cima da outra.
 */
export default function AbaPagamento({ pedido, hoje, podeAbrirConta }) {
  const pagamentos = Array.isArray(pedido.pagamento) ? pedido.pagamento : [];
  const contas = pedido.contas ?? [];
  const asContas = contas.length > 0 && <ContasAReceber contas={contas} hoje={hoje} podeAbrir={podeAbrirConta} />;
  if (pagamentos.length === 0) {
    return (
      <div className="space-y-4 p-5">
        <p className="text-sm text-suave">O canal não informou o pagamento.</p>
        {asContas}
      </div>
    );
  }

  const total = pagamentos.reduce((soma, pg) => soma + valorDe(pg), 0);
  const formas = [...new Set(pagamentos.map((pg) => abreviarPagamento(pg) ?? "Pagamento"))];
  const condicao = pagamentos.find((pg) => pg.observacao)?.observacao ?? null;
  // Venda do Bling: cada pagamento e UMA parcela com o proprio valor. No ML e na LI, um pagamento
  // traz o numero de parcelas do cartao.
  const emParcelasDoBling = pedido.origem === "BLING";
  const unico = pagamentos.length === 1 ? pagamentos[0] : null;
  const quantas = emParcelasDoBling ? pagamentos.length : unico ? Number(unico.parcelas) || 1 : null;
  const cadaUma = quantas > 1 ? total / quantas : null;
  const iguais = emParcelasDoBling ? pagamentos.every((pg) => Math.abs(valorDe(pg) - cadaUma) < 0.011) : true;
  const textoDasParcelas =
    quantas === null ? null : quantas > 1 ? (iguais ? `${quantas}x de ${moeda.format(cadaUma)}` : `${quantas}x`) : emParcelasDoBling ? "1 parcela" : "À vista";
  const vencimentos = pagamentos.map(vencimentoDe).filter(Boolean);
  const resumo = [condicao, formas.join(" + "), textoDasParcelas, vencimentos.length > 0 ? `vence ${vencimentos.join(", ")}` : null].filter(Boolean).join(" · ");

  // A tabela so com mais de um pagamento; cada coluna so quando algum pagamento tem o dado.
  const tem = (leitor) => pagamentos.some((pg) => leitor(pg));
  const colunas = {
    vencimento: tem(vencimentoDe),
    parcelas: !emParcelasDoBling && tem((pg) => Number(pg.parcelas) > 1),
    situacao: tem(situacaoDe),
    aprovado: tem((pg) => pg.aprovadoEm),
  };

  return (
    <div className="space-y-4 p-4">
      <section aria-label="Pagamento" className="max-w-4xl overflow-clip rounded-lg border border-borda">
        <h3 className="border-b border-borda px-4 py-2.5 text-sm font-semibold">Pagamento</h3>
        <dl className="grid gap-x-8 gap-y-4 px-4 py-3.5 sm:grid-cols-2 lg:grid-cols-4">
          <Campo rotulo="Condição">{condicao}</Campo>
          <Campo rotulo="Forma">
            {formas.join(" + ")}
            {unico?.forma && unico.forma !== formas[0] && <span className="ml-2 font-normal text-suave">{unico.forma}</span>}
          </Campo>
          <Campo rotulo="Parcelas">{textoDasParcelas}</Campo>
          <Campo rotulo={emParcelasDoBling ? "Total" : "Total pago"}>
            <span className="tabular-nums">{moeda.format(total)}</span>
          </Campo>
          {unico && (
            <>
              <Campo rotulo="Vencimento">{vencimentoDe(unico) ? <span className="tabular-nums">{vencimentoDe(unico)}</span> : null}</Campo>
              <Campo rotulo="Situação">{situacaoDe(unico)}</Campo>
              <Campo rotulo="Aprovado em">{unico.aprovadoEm ? <span className="tabular-nums">{dataCompleta(unico.aprovadoEm)}</span> : null}</Campo>
            </>
          )}
        </dl>
        {resumo && <p className="mx-4 mb-3.5 rounded-md bg-fundo px-3 py-2 text-sm text-suave">{resumo}</p>}
        {!unico && !(emParcelasDoBling && contasRepetemAsParcelas(pagamentos, contas)) && (
          <table className="w-full border-t border-borda text-sm">
            <thead className="bg-fundo text-left text-xs tracking-wide text-suave uppercase">
              <tr>
                <th className="w-px px-4 py-2 font-medium whitespace-nowrap">{emParcelasDoBling ? "Parcela" : "Pagamento"}</th>
                <th className="px-3 py-2 font-medium">Forma</th>
                {colunas.parcelas && <th className="px-3 py-2 font-medium">Parcelas</th>}
                {colunas.vencimento && <th className="px-3 py-2 font-medium">Vencimento</th>}
                <th className="px-3 py-2 text-right font-medium">Valor</th>
                {colunas.situacao && <th className="px-3 py-2 font-medium">Situação</th>}
                {colunas.aprovado && <th className="px-4 py-2 font-medium">Aprovado em</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-borda">
              {pagamentos.map((pg, indice) => {
                const parcelas = Number(pg.parcelas) || 1;
                return (
                  <tr key={indice}>
                    <td className="px-4 py-2 whitespace-nowrap tabular-nums">{emParcelasDoBling ? `${pg.parcela ?? indice + 1}ª de ${pagamentos.length}` : indice + 1}</td>
                    <td className="px-3 py-2">{abreviarPagamento(pg) ?? "Pagamento"}</td>
                    {colunas.parcelas && <td className="px-3 py-2 tabular-nums">{parcelas > 1 ? `${parcelas}x de ${moeda.format(valorDe(pg) / parcelas)}` : "À vista"}</td>}
                    {colunas.vencimento && <td className="px-3 py-2 tabular-nums">{vencimentoDe(pg) ?? "—"}</td>}
                    <td className="px-3 py-2 text-right whitespace-nowrap tabular-nums">{moeda.format(valorDe(pg))}</td>
                    {colunas.situacao && <td className="px-3 py-2">{situacaoDe(pg) ?? "—"}</td>}
                    {colunas.aprovado && <td className="px-4 py-2 whitespace-nowrap tabular-nums">{pg.aprovadoEm ? dataCompleta(pg.aprovadoEm) : "—"}</td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>
      {asContas}
    </div>
  );
}
