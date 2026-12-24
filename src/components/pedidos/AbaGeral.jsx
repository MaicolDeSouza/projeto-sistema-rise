
import SecaoDoAnuncio from "@/components/anuncios/ml/SecaoDoAnuncio";

import AbaEnvio from "./AbaEnvio";
import AbaItens, { descontoDaLinha } from "./AbaItens";
import AbaPagamento from "./AbaPagamento";
import CartaoDoCliente from "./CartaoDoCliente";
import { moeda } from "./formato";
import ObservacoesDaVenda from "./ObservacoesDaVenda";

/** Um par rotulo/valor das abas do pedido; valor vazio nao desenha nada (regra 4: so o que tem dado). */
export function Dado({ rotulo, children, className = "" }) {
  if (children === null || children === undefined || children === "") return null;
  return (
    <div className={`min-w-0 ${className}`}>
      <dt className="text-xs text-suave">{rotulo}</dt>
      <dd className="mt-0.5 text-sm text-pretty">{children}</dd>
    </div>
  );
}

export function Secao({ titulo, children, acao = null }) {
  return (
    <section className="min-w-0">
      <div className="mb-2.5 flex items-center justify-between gap-3">
        <h3 className="text-sm font-semibold">{titulo}</h3>
        {acao}
      </div>
      {children}
    </section>
  );
}

// Reexportado: a aba Envio e o envio do frete importam daqui desde antes de a funcao ir para o `formato`.
export { enderecoEmLinhas } from "./formato";

/**
 * Os numeros do cartao Totais, com a mesma leitura da venda nova (24/12/2026): Subtotal = os produtos pelo preco cheio,
 * Desconto = o dos itens mais o geral, Frete = o cobrado do cliente. O desconto sai da propria conta (subtotal + frete −
 * total), para o quadro sempre fechar com o total que o canal informou; se o canal somou algo a mais (a conta daria
 * negativo), vale o que ele gravou.
 */
export function totaisDaVenda(pedido) {
  const centavos = (valor) => Math.round((Number(valor) || 0) * 100);
  const cheio = (pedido.itens ?? []).reduce((soma, item) => soma + centavos(item.total) + centavos(descontoDaLinha(item)), 0);
  const frete = centavos(pedido.freteCobrado);
  const total = centavos(pedido.total);
  const desconto = cheio + frete - total;
  if (desconto < 0) return { subtotal: Number(pedido.totalProdutos) || 0, desconto: Number(pedido.desconto) || 0, frete: frete / 100, total: total / 100 };
  return { subtotal: cheio / 100, desconto: desconto / 100, frete: frete / 100, total: total / 100 };
}

/**
 * Aba "Geral" da venda pronta, com o desenho da venda nova (pedido do dono em 24/12/2026, Opcao 2: "deve se comportar
 * graficamente igual como se tivesse criando uma venda nova"): os mesmos cartoes na mesma ordem (Cliente, Itens, Totais,
 * Pagamento, Frete, Dados para a NF e Observacoes), so leitura. As abas "Pagamento" e "Envio" sairam: o conteudo delas
 * esta nos cartoes Pagamento e Frete. Cada cartao mostra so o que o canal da venda tem (regra 4); as taxas do canal
 * continuam so na aba Lucro. Ate ali (23/12/2026) a aba se chamava "Cliente e itens".
 */
export default function AbaGeral({ pedido, podeVincular, aoVincular, podeEditar = false, podeEditarFrete = false, frete = null, podeCotarFrete = false }) {
  // Observacoes (05/12/2026): quem edita Vendas tem sempre a caixa; quem so le, o bloco so quando ha o que ler (regra 4).
  const temObservacoes = podeEditar || Boolean(pedido.observacaoDoCliente || pedido.observacoes);
  const totais = totaisDaVenda(pedido);
  const temDadosDaNf = Boolean(pedido.proposta);

  return (
    <div className="space-y-4 p-4">
      <CartaoDoCliente pedido={pedido} podeVincular={podeVincular} aoVincular={aoVincular} />
      <SecaoDoAnuncio titulo={`Itens (${pedido.itens?.length ?? 0})`}>
        <div className="-m-4">
          <AbaItens pedido={pedido} />
        </div>
      </SecaoDoAnuncio>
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
          <div className="flex min-w-48 flex-col justify-center self-stretch rounded-lg border border-emerald-200 bg-emerald-50 px-5 py-4 sm:text-right">
            <p className="text-xs font-medium text-emerald-700">Total da venda</p>
            <p className="text-2xl font-semibold tabular-nums text-emerald-800">{moeda.format(totais.total)}</p>
          </div>
        </div>
      </SecaoDoAnuncio>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <AbaPagamento pedido={pedido} />
        {/* Servico nao tem envio (04/12/2026, pedido do dono): a venda so de servico fica sem o cartao. */}
        {!pedido.soServico && <AbaEnvio pedido={pedido} podeEditarFrete={podeEditarFrete} frete={frete} podeCotarFrete={podeCotarFrete} />}
        {temDadosDaNf && (
          <SecaoDoAnuncio titulo="Dados para a NF">
            <dl className="grid gap-x-8 gap-y-3 sm:grid-cols-2">
              <Dado rotulo="OC do cliente">{pedido.proposta.oc}</Dado>
              <Dado rotulo="Proposta de origem">Proposta {pedido.proposta.numero}</Dado>
            </dl>
          </SecaoDoAnuncio>
        )}
        {temObservacoes && (
          <SecaoDoAnuncio titulo="Observações" ajuda="Sai na folha de separação">
            <ObservacoesDaVenda pedidoId={pedido.id} doCliente={pedido.observacaoDoCliente} doRise={pedido.observacoes} podeEditar={podeEditar} />
          </SecaoDoAnuncio>
        )}
      </div>
    </div>
  );
}
