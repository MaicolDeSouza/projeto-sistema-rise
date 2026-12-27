import SecaoDoAnuncio from "@/components/anuncios/ml/SecaoDoAnuncio";

import { abreviarPagamento, dataCompleta, moeda } from "./formato";
import ParcelasDaVenda, { contasVivas } from "./ParcelasDaVenda";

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

/** As parcelas da venda do Bling, para o `ParcelasDaVenda`; nos outros canais, nenhuma (la aparecem as contas). */
export function linhasDasParcelas(pedido) {
  if (pedido.origem !== "BLING") return [];
  const pagamentos = Array.isArray(pedido.pagamento) ? pedido.pagamento : [];
  let numero = 0;
  // Sem parcela informada, a venda do Bling ainda tem a conta do total: ela aparece como a parcela unica.
  return pagamentos.length
    ? pagamentos.map((pg) => ({ rotulo: /^\s*entrada/i.test(pg.observacao ?? "") ? "Entrada" : `Parcela ${(numero += 1)}`, vencimento: pg.vencimento ?? null, valor: valorDe(pg) }))
    : contasVivas(pedido.contas).map((conta) => ({ rotulo: `Parcela ${conta.parcela}`, vencimento: conta.vencimento, valor: conta.valor }));
}

/**
 * O cartao Pagamento da venda que nao se edita, no visual do cartao da proposta (pedidos do dono em 23 e 24/12/2026): Condicao,
 * Forma, Parcelas e Total e, embaixo, as parcelas (`ParcelasDaVenda`, 25/12/2026). Na venda do Bling cada parcela e a conta a
 * receber dela, com o Pago e o clipe do comprovante; no ML e na LI, a situacao da conta que o intermediario repassa. Tudo
 * dentro do cartao ("deve ficar limitada ao card de pagamento"). So mostra o que o canal informou.
 */
export default function AbaPagamento({ pedido, pode = {}, hoje = null, acao = null }) {
  const pagamentos = Array.isArray(pedido.pagamento) ? pedido.pagamento : [];
  const doBling = pedido.origem === "BLING";
  const linhas = linhasDasParcelas(pedido);
  const parcelasDaVenda = <ParcelasDaVenda linhas={linhas} origem={pedido.origem} hoje={hoje} pode={pode} />;
  if (pagamentos.length === 0)
    return (
      <SecaoDoAnuncio titulo="Pagamento" acao={acao}>
        {!linhas.length && <p className="text-sm text-suave">O canal não informou o pagamento.</p>}
        {parcelasDaVenda}
      </SecaoDoAnuncio>
    );

  const total = pagamentos.reduce((soma, pg) => soma + valorDe(pg), 0);
  const formas = [...new Set(pagamentos.map((pg) => abreviarPagamento(pg) ?? "Pagamento"))];
  const condicao = pedido.condicaoDePagamento ?? pagamentos.find((pg) => pg.observacao)?.observacao ?? null;
  // Venda do Bling: cada pagamento e UMA parcela com o proprio valor. No ML e na LI, um pagamento
  // traz o numero de parcelas do cartao.
  const unico = pagamentos.length === 1 ? pagamentos[0] : null;
  const quantas = doBling ? pagamentos.length : unico ? Number(unico.parcelas) || 1 : null;
  const cadaUma = quantas > 1 ? total / quantas : null;
  const iguais = doBling ? pagamentos.every((pg) => Math.abs(valorDe(pg) - cadaUma) < 0.011) : true;
  const textoDasParcelas = quantas === null ? null : quantas > 1 ? (iguais ? `${quantas}x de ${moeda.format(cadaUma)}` : `${quantas}x`) : doBling ? "1 parcela" : "À vista";

  return (
    <SecaoDoAnuncio titulo="Pagamento" acao={acao} ajuda={pedido.pagamentoAlterado ? `Pagamento alterado em ${dataCompleta(pedido.pagamentoAlterado.em)}${pedido.pagamentoAlterado.por ? ` por ${pedido.pagamentoAlterado.por}` : ""}. O pedido no Bling e a nota continuam com o pagamento de antes.` : doBling ? "Condição, datas e valores vêm do pedido. O Pago e o clipe do comprovante gravam na hora, também depois da nota e do envio." : "Somente leitura: o pagamento vem do canal da venda."}>
      <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
        <Campo rotulo="Condição">{condicao}</Campo>
        <Campo rotulo="Forma">
          {formas.join(" + ")}
          {unico?.forma && unico.forma !== formas[0] && <span className="ml-2 font-normal text-suave">{unico.forma}</span>}
        </Campo>
        <Campo rotulo="Parcelas">{textoDasParcelas}</Campo>
        <Campo rotulo={doBling ? "Total" : "Total pago"}>
          <span className="tabular-nums">{moeda.format(total)}</span>
        </Campo>
        {unico && (
          <>
            <Campo rotulo="Situação">{situacaoDe(unico)}</Campo>
            <Campo rotulo="Aprovado em">{unico.aprovadoEm ? <span className="tabular-nums">{dataCompleta(unico.aprovadoEm)}</span> : null}</Campo>
          </>
        )}
      </dl>
      {/* Dois meios de pagamento no canal (cartao + saldo): uma linha para cada. */}
      {!doBling && !unico && (
        <ul className="mt-3 space-y-1 text-sm">
          {pagamentos.map((pg, indice) => (
            <li key={indice} className="flex flex-wrap justify-between gap-x-3 tabular-nums">
              <span>
                {[abreviarPagamento(pg) ?? "Pagamento", Number(pg.parcelas) > 1 ? `${pg.parcelas}x` : null, situacaoDe(pg), pg.aprovadoEm ? dataCompleta(pg.aprovadoEm) : null].filter(Boolean).join(" · ")}
              </span>
              <span>{moeda.format(valorDe(pg))}</span>
            </li>
          ))}
        </ul>
      )}
      {parcelasDaVenda}
    </SecaoDoAnuncio>
  );
}
