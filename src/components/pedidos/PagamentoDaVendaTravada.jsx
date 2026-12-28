"use client";

import { useMemo, useState } from "react";

import { desfazerNoRiseAcao } from "@/app/pedidos/acoes";
import CartaoPagamento from "@/components/propostas/CartaoPagamento";
import { doTexto } from "@/components/propostas/formato";
import { BOTAO_DE_ACAO } from "@/components/ui/estilosDeBotao";
import { linhasDoCombinado, linhasDoPagamento, parcelasRecebidas } from "@/lib/pedidos/pagamentoCombinado";
import { linhasNoTotal } from "@/lib/pedidos/pagamentoGuardado";

import AbaPagamento from "./AbaPagamento";
import JanelaDoCodigo, { CancelarAlteracao, Pendente } from "./JanelaDoCodigo";
import { useCampoDaVenda, useVendaAberta } from "./VendaAberta";

const emTexto = (valor) => Number(valor || 0).toFixed(2).replace(".", ",");

/** O formulario na abertura: a condicao, a forma e as parcelas que a venda tem hoje. */
function formularioDe(pedido, atuais, condicoes) {
  const nome = condicoes.includes(pedido.condicaoDePagamento) ? pedido.condicaoDePagamento : null;
  const entrada = atuais.find((linha) => linha.entrada);
  return {
    condicaoPagamentoId: nome ?? "",
    formaPagamento: pedido.pagamento?.find((parcela) => parcela?.forma)?.forma ?? "",
    parcelas: String(Math.max(1, atuais.length - (entrada ? 1 : 0))),
    entradaTipo: entrada ? "VALOR" : "PERCENTUAL",
    entradaPercentual: "",
    entradaValor: entrada ? emTexto(entrada.valor) : "",
    parcelasManuais: nome || !atuais.length ? null : atuais.map(({ entrada: ehEntrada, vencimento, valor }) => ({ entrada: ehEntrada, vencimento, valor: emTexto(valor) })),
  };
}

/** O formulario (em texto) no formato do servidor. */
const dadosDe = (formulario) => ({
  formaPagamento: formulario.formaPagamento || null,
  condicaoNome: formulario.parcelasManuais ? null : formulario.condicaoPagamentoId || null,
  parcelas: doTexto(formulario.parcelas) ?? 1,
  entradaTipo: formulario.entradaTipo,
  entradaPercentual: doTexto(formulario.entradaPercentual) ?? 0,
  entradaValor: doTexto(formulario.entradaValor) ?? 0,
  parcelasManuais: formulario.parcelasManuais?.map((linha) => ({ ...linha, valor: doTexto(linha.valor) ?? 0 })) ?? null,
});

/**
 * O cartao Pagamento da venda que nao se edita. Na do Bling com nota ou ja enviada (`opcoes` = { condicoes, formas }), o botao
 * "Alterar pagamento" pede o codigo e troca o cartao pelo editavel; a mudanca espera o Salvar do topo, como as outras. As
 * parcelas ja recebidas aparecem travadas.
 */
export default function PagamentoDaVendaTravada({ pedido, pode, hoje, opcoes }) {
  const venda = useVendaAberta();
  const [, mudar] = useCampoDaVenda("pagamento", null);
  const [janela, setJanela] = useState(false);
  // { codigo, formulario, mexido }: `mexido` = a condicao, a entrada ou as parcelas mudaram, e nao so a forma.
  const [edicao, setEdicao] = useState(null);

  const contas = venda?.contas ?? pedido.contas;
  const atuais = useMemo(() => linhasDoPagamento(pedido.pagamento), [pedido.pagamento]);
  const total = atuais.length ? Math.round(atuais.reduce((soma, linha) => soma + linha.valor * 100, 0)) / 100 : Number(pedido.total);
  const recebidas = parcelasRecebidas(contas);
  const calcular = (formulario) => linhasDoCombinado(dadosDe(formulario), { total, hoje, itens: pedido.itens ?? [], atuais, recebidas });

  if (!opcoes) return <AbaPagamento pedido={pedido} pode={pode} hoje={hoje} />;

  if (!edicao) {
    return (
      <>
        <AbaPagamento
          pedido={pedido}
          pode={pode}
          hoje={hoje}
          acao={
            <button type="button" onClick={() => setJanela(true)} className={BOTAO_DE_ACAO}>
              Alterar pagamento
            </button>
          }
        />
        {janela && (
          <JanelaDoCodigo
            titulo="Alterar o pagamento desta venda?"
            aviso="As contas a receber passam para o novo pagamento. O pedido no Bling e a nota fiscal continuam com o de antes."
            alterado={pedido.pagamentoAlterado}
            aoFechar={() => setJanela(false)}
            aoLiberar={(codigo) => {
              setJanela(false);
              setEdicao({ codigo, formulario: formularioDe(pedido, atuais, opcoes.condicoes), mexido: false });
              return { ok: true };
            }}
            aoDesfazer={async () => {
              const feito = await desfazerNoRiseAcao(pedido.id, { pagamento: pedido.pagamentoAlterado.em }).catch(() => null);
              // As contas do topo e do cartao nascem com a pagina: ela inteira e lida de novo.
              if (feito?.ok) window.location.reload();
              return feito;
            }}
          />
        )}
      </>
    );
  }

  const aoMudar = (campo, valor) => {
    // O cartao muda varios campos no mesmo clique: cada um parte do que o anterior deixou.
    setEdicao((antes) => ({ ...antes, formulario: { ...antes.formulario, [campo]: valor }, mexido: antes.mexido || campo !== "formaPagamento" }));
  };
  const { formulario, mexido, codigo } = edicao;
  const calculo = mexido ? calcular(formulario) : { linhas: linhasNoTotal(atuais, total), erro: null };
  const mudouAForma = formulario.formaPagamento !== formularioDe(pedido, atuais, opcoes.condicoes).formaPagamento;

  return (
    <>
      <Pendente
        valor={mexido || mudouAForma ? { ...dadosDe(formulario), mesmasParcelas: !mexido, codigo } : null}
        erro={mexido ? calculo.erro : null}
        mudar={mudar}
      />
      <CartaoPagamento
        formulario={formulario}
        condicoes={opcoes.condicoes.map((nome) => ({ id: nome, nome }))}
        formas={opcoes.formas}
        total={total}
        itens={pedido.itens ?? []}
        editar
        aoMudar={aoMudar}
        erros={{ parcelasManuais: calculo.erro }}
        comTextoLivre={false}
        comResumo={false}
        semCondicao="Escolha a condição"
        ajuda="Vale ao clicar em Salvar, no topo. A parcela já recebida não muda. O pedido no Bling e a nota fiscal continuam com o pagamento de antes."
        daVenda={{
          linhas: formulario.parcelasManuais ? null : calculo.linhas,
          presas: recebidas,
          nome: (linha) => <span className="truncate">{linha.rotulo}</span>,
          pago: (_linha, parcela) => (recebidas.includes(parcela) ? <span className="text-right text-xs font-medium text-emerald-700">Recebida</span> : <span className="text-right text-suave">—</span>),
        }}
        acao={
          <CancelarAlteracao
            aoCancelar={() => {
              mudar(null);
              setEdicao(null);
            }}
          />
        }
      />
    </>
  );
}
