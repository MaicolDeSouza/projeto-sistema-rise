"use client";

import { useEffect, useMemo, useState } from "react";

import { desfazerNoRiseAcao, liberarPagamentoAcao } from "@/app/pedidos/acoes";
import CartaoPagamento from "@/components/propostas/CartaoPagamento";
import { doTexto } from "@/components/propostas/formato";
import { BOTAO_DE_ACAO } from "@/components/ui/estilosDeBotao";
import { propsDoFundo } from "@/lib/fundoDaJanela";
import { linhasDoCombinado, linhasDoPagamento, parcelasRecebidas } from "@/lib/pedidos/pagamentoCombinado";
import { linhasNoTotal } from "@/lib/pedidos/pagamentoGuardado";

import AbaPagamento from "./AbaPagamento";
import { useCampoDaVenda, useVendaAberta } from "./VendaAberta";

const SECUNDARIO = "rounded-md border border-borda px-3.5 py-2 text-sm font-medium transition-colors hover:bg-fundo disabled:opacity-50";
const nada = () => {};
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

/** O aviso e o codigo (pedido do dono em 27/12/2026: "um aviso e solicitacao do codigo para alteracao"). */
function JanelaDoCodigo({ alterado, aoFechar, aoLiberar, aoDesfazer }) {
  const [codigo, setCodigo] = useState("");
  const [erro, setErro] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const fechar = ocupado ? nada : aoFechar;

  useEffect(() => {
    const tecla = (evento) => evento.key === "Escape" && fechar();
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [fechar]);

  async function conferir(seguir) {
    if (ocupado) return;
    setOcupado(true);
    setErro(null);
    const resposta = await liberarPagamentoAcao(codigo).catch(() => null);
    const feito = resposta?.ok ? await seguir(codigo) : resposta;
    if (feito?.ok) return;
    setOcupado(false);
    setErro(feito?.erro ?? "Sem resposta do servidor. Tente de novo.");
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" {...propsDoFundo(fechar)}>
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby="titulo-alterar-pagamento"
        className="w-full max-w-md rounded-lg bg-superficie shadow-xl"
        onSubmit={(evento) => {
          evento.preventDefault();
          conferir(aoLiberar);
        }}
      >
        <div className="px-5 pt-4 pb-5">
          <h2 id="titulo-alterar-pagamento" className="text-base font-semibold">
            Alterar o pagamento desta venda?
          </h2>
          <p className="mt-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            As contas a receber passam para o novo pagamento. O pedido no Bling e a nota fiscal continuam com o de antes.
          </p>
          <label className="mt-4 block text-xs font-medium text-suave" htmlFor="codigo-da-alteracao">
            Código para alteração
          </label>
          <input
            id="codigo-da-alteracao"
            type="password"
            inputMode="numeric"
            autoComplete="off"
            autoFocus
            value={codigo}
            onChange={(evento) => setCodigo(evento.target.value.slice(0, 20))}
            aria-invalid={Boolean(erro)}
            className="mt-1 w-32 rounded-md border border-borda px-3 py-2 text-sm tabular-nums focus:border-acento focus:outline-none"
          />
          {erro && (
            <p role="alert" className="mt-1.5 text-sm text-rose-600">
              {erro}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-borda px-5 py-3">
          {alterado?.desfaz && (
            <button type="button" disabled={ocupado || !codigo} onClick={() => conferir(aoDesfazer)} title={codigo ? undefined : "Digite o código"} className="mr-auto text-sm font-medium text-rose-600 hover:underline disabled:opacity-50 disabled:hover:no-underline">
              Desfazer a última alteração
            </button>
          )}
          <button type="button" disabled={ocupado} onClick={aoFechar} className={SECUNDARIO}>
            Cancelar
          </button>
          <button type="submit" disabled={ocupado || !codigo} className="rounded-md bg-acento px-3.5 py-2 text-sm font-semibold text-white disabled:opacity-50">
            {ocupado ? "Conferindo…" : "Continuar"}
          </button>
        </div>
      </form>
    </div>
  );
}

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
          <button
            type="button"
            onClick={() => {
              mudar(null);
              setEdicao(null);
            }}
            className="text-sm font-medium text-suave hover:text-texto hover:underline"
          >
            Cancelar alteração
          </button>
        }
      />
    </>
  );
}

/** Leva a escolha ao Salvar do topo depois de desenhar: o cartao muda varios campos de uma vez, e so o conjunto conta. */
function Pendente({ valor, erro, mudar }) {
  const chave = JSON.stringify([valor, erro]);
  useEffect(() => {
    mudar(valor, valor ? erro : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `mudar` e outra funcao a cada desenho; so a escolha importa.
  }, [chave]);
  return null;
}
