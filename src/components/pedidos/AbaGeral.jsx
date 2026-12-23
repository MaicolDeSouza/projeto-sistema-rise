
import BolhaDeAjuda from "@/components/ui/BolhaDeAjuda";

import AbaItens from "./AbaItens";
import CartaoDoCliente from "./CartaoDoCliente";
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
 * Aba "Cliente e itens", no molde da proposta (pedido do dono em 23/12/2026; ate ali o cliente e os itens ficavam em duas
 * abas): o cartao do cliente no topo, com "Editar cliente" (ou "Vincular cliente", sem cadastro), os produtos da venda
 * com os totais logo abaixo e, por ultimo, as Observacoes. O pagamento tem aba propria.
 */
export default function AbaGeral({ pedido, podeVincular, aoVincular, podeEditar = false }) {
  // Observacoes (05/12/2026): quem edita Vendas tem sempre a caixa; quem so le, o bloco so quando ha o que ler (regra 4).
  const temObservacoes = podeEditar || Boolean(pedido.observacaoDoCliente || pedido.observacoes);

  return (
    <div className="space-y-4 p-4">
      <CartaoDoCliente pedido={pedido} podeVincular={podeVincular} aoVincular={aoVincular} />
      {/* `overflow-clip`, nunca `hidden`: o cabecalho da tabela continua acompanhando a rolagem (padrao de 06/12/2026). */}
      <section aria-label="Itens da venda" className="overflow-clip rounded-lg border border-borda">
        <AbaItens pedido={pedido} />
      </section>
      {temObservacoes && (
        <section aria-label="Observações" className="max-w-3xl">
          <h3 className="mb-1.5 inline-flex items-center gap-1.5 text-sm font-semibold">
            Observações
            <BolhaDeAjuda variante="inline" texto="Sai na folha de separação" />
          </h3>
          <ObservacoesDaVenda pedidoId={pedido.id} doCliente={pedido.observacaoDoCliente} doRise={pedido.observacoes} podeEditar={podeEditar} />
        </section>
      )}
    </div>
  );
}
