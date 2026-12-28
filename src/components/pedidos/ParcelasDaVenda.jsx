"use client";

import Link from "next/link";

import AvisoDaConta from "@/components/financeiro/AvisoDaConta";
import SituacaoDaConta from "@/components/financeiro/SituacaoDaConta";
import BolhaDeAjuda from "@/components/ui/BolhaDeAjuda";
import { CAMINHO_DA_LISTA } from "@/lib/financeiro/lista";
import { dataBR } from "@/lib/propostas/regras";

import { moeda } from "./formato";
import PagoDaParcela from "./PagoDaParcela";
import { comprovanteDaParcela, useVendaAberta } from "./VendaAberta";

/** As quatro colunas iguais da faixa das parcelas (pedido do dono em 25/12/2026: "dividir igualmente as colunas"). */
export const QUATRO_COLUNAS = "grid grid-cols-4 items-center gap-x-3";
export const FAIXA = "mt-3 rounded-md border border-borda bg-fundo/50 px-3 py-2.5 text-sm";

// O valor da conta nao e o total da venda nestes canais (`contasEsperadasDoPedido`), e a diferenca pareceria um erro.
const O_QUE_E_O_VALOR = {
  MERCADO_LIVRE: "O que cai no Mercado Pago, já sem a comissão e o frete que o Mercado Livre cobra da loja.",
  LOJA_INTEGRADA: "O que cai na conta: o total da venda já sem a taxa cobrada pelo Pagali (Pix) ou pelo Mercado Pago (cartão).",
};

const centavos = (valor) => Math.round((Number(valor) || 0) * 100);
export const contasVivas = (contas) => (contas ?? []).filter((conta) => conta.status !== "CANCELADA");

/** O nome da parcela: e o link que abre a conta a receber dela (para quem abre Contas a receber). */
export function NomeDaParcela({ rotulo, conta = null, podeAbrir = false }) {
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      {conta && podeAbrir ? (
        // "Todas": a conta do ML ou da LI tambem aparece na lista que fica atras da janela.
        <Link href={`${CAMINHO_DA_LISTA}?grupo=todas&conta=${conta.id}`} target="_blank" rel="noopener noreferrer" title={`Abrir a conta ${conta.codigo}`} className="truncate rounded text-acento hover:underline focus-visible:outline-2 focus-visible:outline-acento">
          {rotulo}
        </Link>
      ) : (
        <span className="truncate">{rotulo}</span>
      )}
      {conta?.aviso && <AvisoDaConta aviso={conta.aviso} />}
    </span>
  );
}

export function RecebidoEmParte({ conta }) {
  if (conta?.status !== "PARCIAL") return null;
  return (
    <p className="pb-1 text-right text-xs text-suave tabular-nums">
      Recebido {moeda.format(conta.valorBaixado)} de {moeda.format(conta.valor)}
    </p>
  );
}

/**
 * O Pago e o clipe de uma parcela da venda que ja existe: a conta a receber dela e o mesmo registro. `linha` = { rotulo,
 * vencimento, valor } da tela, que pode ter mudanca por salvar: so com o vencimento mudado o Pago vale (usa a data da linha);
 * outro valor ou outra quantidade de parcelas ainda nao tem conta.
 */
export function PagoDaConta({ linha, parcela, quantas, pode }) {
  const venda = useVendaAberta();
  const conta = contasVivas(venda.contas).find((c) => c.parcela === parcela) ?? null;
  const batem = conta && conta.parcelas === quantas && centavos(conta.valor) === centavos(linha.valor);
  const motivo = !pode.receberConta
    ? "Sem permissão para receber contas"
    : !conta
      ? "Salve a venda antes: esta parcela ainda não tem conta a receber"
      : // A ja paga se desliga sempre: com o total mudado depois do recebimento, a conta e a linha nunca mais batem.
        !batem && conta.status !== "QUITADA"
        ? "Salve a venda antes: as parcelas mudaram"
        : null;
  return (
    <PagoDaParcela
      rotulo={linha.rotulo}
      ligado={conta?.status === "QUITADA"}
      valorPago={moeda.format(linha.valor)}
      motivo={motivo}
      aoMudar={(pago) => venda.marcarPago(conta.id, pago, linha.vencimento)}
      anexo={comprovanteDaParcela(venda.anexos, parcela)}
      motivoDoClipe={pode.editarVenda ? null : "Sem permissão para editar vendas"}
      aoAnexar={(arquivo, antigo) => venda.comprovante.anexar(parcela, arquivo, antigo)}
      aoExcluir={venda.comprovante.excluir}
    />
  );
}

/**
 * As parcelas da venda que NAO se edita, dentro do cartao Pagamento. Na do Bling, a mesma faixa da venda editavel, com data e
 * valor so para ler e o Pago e o clipe valendo (tambem depois da nota e do envio). No Mercado Livre e na Loja Integrada quem
 * recebe e o intermediario: no lugar do Pago vai a situacao da conta.
 */
export default function ParcelasDaVenda({ linhas, origem, hoje, pode = {} }) {
  const venda = useVendaAberta();
  if (origem === "BLING") {
    if (!linhas.length) return null;
    return (
      <div className={FAIXA} aria-label="Parcelas">
        <div className={`${QUATRO_COLUNAS} pb-1 text-xs font-medium text-suave`}>
          <span>Parcela</span>
          <span>Vencimento</span>
          <span className="text-right">Valor</span>
          <span className="text-right">Pago</span>
        </div>
        {linhas.map((linha, indice) => {
          const conta = contasVivas(venda.contas).find((c) => c.parcela === indice + 1) ?? null;
          return (
            <div key={indice}>
              <div className={`${QUATRO_COLUNAS} py-1 tabular-nums`}>
                <NomeDaParcela rotulo={linha.rotulo} conta={conta} podeAbrir={pode.abrirConta} />
                <span>{linha.vencimento ? dataBR(linha.vencimento) : "—"}</span>
                <span className="text-right">{moeda.format(linha.valor)}</span>
                <PagoDaConta linha={linha} parcela={indice + 1} quantas={linhas.length} pode={pode} />
              </div>
              <RecebidoEmParte conta={conta} />
            </div>
          );
        })}
      </div>
    );
  }
  const contas = venda.contas ?? [];
  if (!contas.length) return null;
  return (
    <div className={FAIXA} aria-label="Contas a receber">
      <div className={`${QUATRO_COLUNAS} pb-1 text-xs font-medium text-suave`}>
        <span>Conta a receber</span>
        <span>Vencimento</span>
        <span className="inline-flex items-center justify-end gap-1">
          Valor {O_QUE_E_O_VALOR[contas[0].grupo] && <BolhaDeAjuda variante="inline" texto={O_QUE_E_O_VALOR[contas[0].grupo]} />}
        </span>
        <span>Situação</span>
      </div>
      {contas.map((conta) => (
        <div key={conta.id} className={`${QUATRO_COLUNAS} py-1 tabular-nums ${conta.status === "CANCELADA" ? "text-suave" : ""}`}>
          <NomeDaParcela rotulo={`Parcela ${conta.parcela}`} conta={conta} podeAbrir={pode.abrirConta} />
          <span>{dataBR(conta.vencimento)}</span>
          <span className="text-right">{moeda.format(conta.valor)}</span>
          <SituacaoDaConta conta={conta} hoje={hoje} />
        </div>
      ))}
    </div>
  );
}

/** "Falta receber R$X" no topo da venda (25/12/2026): muda junto com o Pago; some com tudo recebido. */
export function FaltaReceber({ hoje }) {
  const venda = useVendaAberta();
  const abertas = contasVivas(venda?.contas).filter((conta) => conta.falta > 0);
  if (!abertas.length) return null;
  const falta = abertas.reduce((soma, conta) => soma + centavos(conta.falta), 0) / 100;
  // O ML e a LI repassam depois do vencimento por conta propria: la o prazo passado nao e atraso da loja.
  const vencida = abertas.some((conta) => conta.vencimento < hoje && !O_QUE_E_O_VALOR[conta.grupo]);
  return (
    <span className={`inline-flex items-center gap-1.5 font-medium tabular-nums ${vencida ? "text-red-700" : "text-amber-700"}`} title={vencida ? "Há parcela vencida" : undefined}>
      <span aria-hidden="true" className={`h-2 w-2 rounded-full ${vencida ? "bg-red-500" : "bg-amber-500"}`} />
      Falta receber {moeda.format(falta)}
    </span>
  );
}
