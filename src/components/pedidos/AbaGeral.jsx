
import { Lock } from "lucide-react";

import SecaoDoAnuncio from "@/components/anuncios/ml/SecaoDoAnuncio";
import BolhaDeAjuda from "@/components/ui/BolhaDeAjuda";
import { prazoGeral } from "@/lib/propostas/regras";

import AbaEnvio from "./AbaEnvio";
import AbaItens, { descontoDaLinha } from "./AbaItens";
import AbaPagamento from "./AbaPagamento";
import CartaoDoCliente from "./CartaoDoCliente";
import { GarantiaDaVenda, Travado } from "./ExtrasDaVenda";
import EditorDoRascunho from "./rascunho/EditorDoRascunho";
import ObservacoesDaVenda from "./ObservacoesDaVenda";
import TotaisDaVenda from "./TotaisDaVenda";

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
 * esta nos cartoes Pagamento e Frete. Cada cartao mostra so o que o canal da venda tem (regra 4). A aba "Lucro" tambem
 * saiu (24/12/2026): o lucro, a margem e as taxas do canal abrem pelo olho do cartao Totais (`TotaisDaVenda`). Ate ali (23/12/2026) a aba se chamava "Cliente e itens".
 */
export default function AbaGeral({ pedido, podeVincular, aoVincular, podeEditar = false, podeEditarFrete = false, frete = null, podeCotarFrete = false, veCusto = false, podeAceitar = false, abrirLucro = false, edicaoNaTela = null, trava = null }) {
  // Observacoes (05/12/2026): quem edita Vendas tem sempre a caixa; quem so le, o bloco so quando ha o que ler (regra 4).
  const temObservacoes = podeEditar || Boolean(pedido.observacaoDoCliente || pedido.observacoes);
  const totais = totaisDaVenda(pedido);
  // Prazo e garantia (24/12/2026): so a venda criada no Rise ou de proposta os tem; ML e LI ficam sem o cartao (regra 4).
  const oc = pedido.ocDoCliente ?? pedido.proposta?.oc ?? null;
  // Quem edita Vendas tem sempre o cartao: a garantia e editavel em qualquer canal e depois da nota (24/12/2026).
  const temDadosDaNf = Boolean(podeEditar || pedido.proposta || pedido.temPrazoPorItem || oc);
  // Na venda editavel o cartao "Frete" e o do formulario (por conta de quem, valor, transportadora); este vira "Envio e etiqueta".
  const envio = !pedido.soServico && <AbaEnvio pedido={pedido} podeEditarFrete={podeEditarFrete} frete={frete} podeCotarFrete={podeCotarFrete} titulo={edicaoNaTela ? "Envio e etiqueta" : "Frete"} />;
  const observacoes = temObservacoes && (
    <SecaoDoAnuncio titulo="Observações para a separação" ajuda="Recado para quem separa: sai na folha de separação. Fica só no Rise e é salvo na hora, pelo botão Salvar deste cartão.">
      <ObservacoesDaVenda pedidoId={pedido.id} doCliente={pedido.observacaoDoCliente} doRise={pedido.observacoes} podeEditar={podeEditar} />
    </SecaoDoAnuncio>
  );

  /* A venda do Bling sem nota, nao enviada e nao cancelada abre JA EDITAVEL (pedido do dono em 24/12/2026: "assim como e
     no Bling hoje"): os mesmos cartoes da venda nova, com Adicionar item, observacao e prazo por item; o Bling so muda no
     "Salvar no Bling", que aparece no topo depois de alguma mudanca. O envio e as observacoes da separacao vem depois. */
  if (edicaoNaTela) {
    return (
      <div className="p-4">
        <EditorDoRascunho
          key={edicaoNaTela.assinatura}
          rascunho={edicaoNaTela.rascunho}
          formas={edicaoNaTela.formas}
          condicoes={edicaoNaTela.condicoes}
          transportadoras={edicaoNaTela.transportadoras}
          caixas={edicaoNaTela.caixas}
          naVenda={{ pedidoId: pedido.id, assinatura: edicaoNaTela.assinatura }}
          extra={
            <>
              {envio}
              {observacoes}
            </>
          }
        />
      </div>
    );
  }

  return (
    <div className="space-y-4 p-4">
      {/* Por que a venda nao e editada (24/12/2026, pedido do dono: os campos travados mostram o motivo). */}
      {trava && (
        <p className={`flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md border px-3 py-2 text-sm ${trava.definitiva ? "border-borda bg-fundo text-texto" : "border-amber-200 bg-amber-50 text-amber-900"}`}>
          <Lock size={15} aria-hidden="true" className="shrink-0" />
          <span className="font-medium">{trava.definitiva ? "Cliente, itens, valores, pagamento e frete travados:" : "Edição indisponível agora:"}</span>
          <span>{trava.motivo}</span>
          {trava.presa && (
            <a href={`/pedidos/rascunhos/${trava.presa}`} className="font-semibold underline">
              Abrir a alteração
            </a>
          )}
          <BolhaDeAjuda
            variante="inline"
            texto={
              trava.definitiva
                ? "Continuam editáveis, porque ficam só no Rise: a observação e o prazo de cada item, a garantia, as observações para a separação e os anexos. Para vender de novo com outros itens ou valores, use o Clonar venda (três pontinhos, no topo)."
                : "A venda do Bling abre editável quando o Rise consegue ler o pedido no Bling. Recarregue a página para tentar de novo."
            }
          />
        </p>
      )}
      <CartaoDoCliente pedido={pedido} podeVincular={podeVincular} aoVincular={aoVincular} />
      <SecaoDoAnuncio titulo={`Itens (${pedido.itens?.length ?? 0})`} acao={trava ? <Travado motivo={trava.motivo} /> : null}>
        <div className="-m-4">
          <AbaItens pedido={pedido} podeEditarExtras={podeEditar} />
        </div>
      </SecaoDoAnuncio>
      <TotaisDaVenda pedido={pedido} totais={totais} veCusto={veCusto} podeAceitar={podeAceitar} abrirLucro={abrirLucro} />
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <AbaPagamento pedido={pedido} />
        {/* Servico nao tem envio (04/12/2026, pedido do dono): a venda so de servico fica sem o cartao. */}
        {envio}
        {temDadosDaNf && (
          <SecaoDoAnuncio titulo="Dados para a NF">
            <dl className="grid gap-x-8 gap-y-3 sm:grid-cols-2">
              <Dado rotulo="OC do cliente">{oc}</Dado>
              {pedido.proposta && <Dado rotulo="Proposta de origem">Proposta {pedido.proposta.numero}</Dado>}
              {pedido.temPrazoPorItem && <Dado rotulo="Prazo de entrega">{prazoGeral(pedido.itens)}</Dado>}
              <Dado rotulo="Garantia">{podeEditar ? <GarantiaDaVenda pedidoId={pedido.id} garantia={pedido.garantia} podeEditar /> : pedido.garantia}</Dado>
            </dl>
          </SecaoDoAnuncio>
        )}
        {observacoes}
      </div>
    </div>
  );
}
