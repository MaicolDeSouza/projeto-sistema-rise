"use client";

import { useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";

import { CLASSE_PRINCIPAL } from "@/components/ferramentas/licencas/formato";

import { marcadasDepoisDeReceber } from "../contasDaJanela";
import { quantasContas, somaDoQueFalta } from "../formato";
import TabelaDeContasAPagar from "./TabelaDeContasAPagar";
import { entraNoLote, podeSerPaga, porQueNaoPaga } from "./contasDaTela";

const NENHUMA = [];

/**
 * A tabela, as contas marcadas e a barra "Pagar marcadas". `children` e o vazio da lista.
 *
 * As janelas moram em quem chama (`ContasAPagarComJanelas`): `aoPagar(contas, aoQuitar)`, sempre com uma LISTA (uma so pelo
 * botao da linha, varias pelo pe) e o que desmarca as que ficaram pagas, e `aoAbrir(id)`, a conta inteira.
 */
export default function ContasAPagarNaTela({ contas, acesso, ordenar, direcao, aoPagar, aoAbrir, children = null }) {
  // Outro filtro, outra busca ou outra pagina zera a marcacao: a conta marcada sairia da tela e seria paga sem ninguem ver.
  // Abrir uma conta (`?conta=`) nao e outra lista.
  const semAConta = new URLSearchParams(useSearchParams());
  semAConta.delete("conta");
  const chave = semAConta.toString();
  const [selecao, setSelecao] = useState({ chave, ids: NENHUMA });
  const marcadas = useMemo(() => {
    const guardadas = new Set(selecao.chave === chave ? selecao.ids : NENHUMA);
    return contas.filter((conta) => guardadas.has(conta.id) && entraNoLote(conta));
  }, [selecao, chave, contas]);
  const marcar = (ids) => setSelecao({ chave, ids });
  // Sem isto a conta paga voltaria marcada se o pagamento fosse desfeito.
  const pagar = (lista) => aoPagar(lista, (quitadas) => setSelecao((atual) => ({ ...atual, ids: marcadasDepoisDeReceber(atual.ids, quitadas) })));

  if (contas.length === 0) return children;
  const motivo = porQueNaoPaga(acesso) ?? (marcadas.length === 0 ? "Marque as contas que quer pagar." : null);

  return (
    <>
      <TabelaDeContasAPagar
        contas={contas}
        ordenar={ordenar}
        direcao={direcao}
        acesso={acesso}
        marcadas={marcadas.map(({ id }) => id)}
        aoMarcar={marcar}
        aoAbrir={aoAbrir}
        aoPagar={(conta) => pagar([conta])}
      />

      {contas.some(podeSerPaga) && (
        <div className="sticky bottom-0 z-10 -mt-px flex flex-wrap items-center gap-x-4 gap-y-2 rounded-b-lg border border-borda bg-superficie px-3 py-2.5 text-sm">
          {marcadas.length > 0 && (
            <>
              <span className="tabular-nums">
                {quantasContas(marcadas.length)}, <strong className="font-semibold">{somaDoQueFalta(marcadas)}</strong>
              </span>
              <button type="button" onClick={() => marcar(NENHUMA)} className="rounded px-1.5 py-1 text-suave hover:text-texto hover:underline">
                Desmarcar
              </button>
            </>
          )}
          <button type="button" data-tour="pagar-marcadas" disabled={Boolean(motivo)} title={motivo ?? undefined} onClick={() => pagar(marcadas)} className={`${CLASSE_PRINCIPAL} ml-auto`}>
            Pagar marcadas ({marcadas.length})
          </button>
        </div>
      )}
    </>
  );
}
