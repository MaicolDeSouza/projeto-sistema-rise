
import { Lock } from "lucide-react";

import SecaoDoAnuncio from "@/components/anuncios/ml/SecaoDoAnuncio";
import BolhaDeAjuda from "@/components/ui/BolhaDeAjuda";
import { prazoGeral } from "@/lib/propostas/regras";

import AbaAnexos from "./AbaAnexos";
import AbasDoFimDaVenda from "./AbasDoFimDaVenda";
import AbaItens, { descontoDaLinha } from "./AbaItens";
import AbaPagamento from "./AbaPagamento";
import CartaoDoCliente from "./CartaoDoCliente";
import CartaoNotaFiscal from "./CartaoNotaFiscal";
import ContasDaVenda from "./ContasDaVenda";
import { GarantiaDaVenda, Travado } from "./ExtrasDaVenda";
import FreteDaVenda from "./FreteDaVenda";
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
 * Aba "Geral" da venda, com o desenho da venda nova (pedido do dono em 24/12/2026: "deve se comportar graficamente igual
 * como se tivesse criando uma venda nova"). Os cartoes, na mesma ordem em todo canal (10 tarefas do dono, 24/12/2026):
 * Cliente (com o Vendedor), Itens, Totais, Pagamento e Frete lado a lado, Nota fiscal e, por ultimo, as abas Observacoes
 * internas, Anexos e Garantia. O cartao "Observacoes para a separacao" e o "Dados para a NF" sairam. A venda do Bling sem
 * nota abre editavel (`EditorDoRascunho`, que desenha os mesmos cartoes com o formulario); as demais, so leitura, com o
 * que fica so no Rise (vendedor, observacao e prazo do item, e-mails da nota, observacoes, anexos, garantia) editavel.
 */
export default function AbaGeral({ pedido, podeVincular, aoVincular, pode = {}, frete = null, enviali = null, veCusto = false, podeAceitar = false, abrirLucro = false, edicaoNaTela = null, aoAlterar = null, trava = null, hoje = null }) {
  const podeEditar = Boolean(pode.editar);
  const totais = totaisDaVenda(pedido);
  const oc = pedido.ocDoCliente ?? pedido.proposta?.oc ?? null;

  /* A venda do Bling sem nota, nao enviada e nao cancelada abre JA EDITAVEL (pedido do dono em 24/12/2026: "assim como e
     no Bling hoje"): os mesmos cartoes da venda nova; o Bling so muda no "Salvar" do topo, que acende depois de alguma
     mudanca. O Status do envio, a Nota fiscal e as abas do fim sao desenhados pelo proprio editor (`venda`). */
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
          venda={{ pedido, pode, frete, hoje }}
          aoAlterar={aoAlterar}
        />
      </div>
    );
  }

  const temObservacoes = podeEditar || Boolean(pedido.observacaoDoCliente || pedido.observacoes);
  const motivoDaTrava = trava?.motivo ?? "Esta venda é só para leitura.";
  const temDadosDaNota = Boolean(oc || pedido.proposta || pedido.temPrazoPorItem);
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
                ? "Continuam editáveis, porque ficam só no Rise: o vendedor, a observação e o prazo de cada item, os e-mails que recebem a nota, as observações internas, os anexos e a garantia. Para vender de novo com outros itens ou valores, use o botão Clonar venda, no topo."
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
        {!pedido.soServico && (
          <FreteDaVenda pedido={pedido} frete={frete} enviali={enviali} cobrado={totais.frete} podeCotar={Boolean(pode.cotarFrete)} podeEditarFrete={Boolean(pode.editarCustoDoFrete)} motivoDaTrava={motivoDaTrava} />
        )}
      </div>
      {/* As contas a receber da venda (Financeiro, 25/12/2026): so para quem ve o Financeiro e so quando ha conta. */}
      <ContasDaVenda contas={pedido.contas} hoje={hoje} podeAbrir={Boolean(pode.abrirConta)} />
      {/* Nota fiscal e as abas do fim lado a lado, como Pagamento e Frete (pedido do dono em 24/12/2026). */}
      <div className="grid items-start gap-4 lg:grid-cols-2">
      <CartaoNotaFiscal
        pedido={pedido}
        pode={pode}
        travaDosCampos={temDadosDaNota ? motivoDaTrava : null}
        campos={
          temDadosDaNota ? (
            <dl className="grid gap-x-8 gap-y-3 sm:grid-cols-2">
              <Dado rotulo="OC do cliente">{oc}</Dado>
              {pedido.proposta && <Dado rotulo="Proposta de origem">Proposta {pedido.proposta.numero}</Dado>}
              {pedido.temPrazoPorItem && <Dado rotulo="Prazo de entrega">{prazoGeral(pedido.itens)}</Dado>}
            </dl>
          ) : null
        }
      />
      <AbasDoFimDaVenda
        quantosAnexos={(pedido.anexos?.length ?? 0) + (pedido.proposta?.anexos?.length ?? 0)}
        observacoes={temObservacoes ? <ObservacoesDaVenda pedidoId={pedido.id} doCliente={pedido.observacaoDoCliente} doRise={pedido.observacoes} podeEditar={podeEditar} /> : <p className="text-sm text-suave">Nenhuma observação.</p>}
        anexos={(contar) => <AbaAnexos pedido={pedido} podeEditar={Boolean(pode.editarVenda)} aoMudar={(lista) => contar(lista.length + (pedido.proposta?.anexos?.length ?? 0))} />}
        garantia={
          <div className="max-w-sm text-sm">
            <p className="mb-1 text-xs font-medium text-suave">Garantia · sai no PDF e no link da venda</p>
            {podeEditar ? <GarantiaDaVenda pedidoId={pedido.id} garantia={pedido.garantia} podeEditar /> : pedido.garantia}
          </div>
        }
      />
      </div>
    </div>
  );
}
