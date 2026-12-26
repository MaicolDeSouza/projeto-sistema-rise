"use client";

import { useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";

import { CLASSE_PRINCIPAL } from "@/components/ferramentas/licencas/formato";
import { emDinheiro } from "@/lib/dinheiro";

import TabelaDeContasAPagar from "./TabelaDeContasAPagar";
import { entraNoLote, podeSerPaga, porQueNaoPaga } from "./contasDaTela";

const NENHUMA = [];

const somaDoQueFalta = (contas) => emDinheiro(contas.reduce((soma, conta) => soma + Math.round(conta.falta * 100), 0) / 100);

/**
 * A tabela, as contas marcadas e a barra "Pagar marcadas". `children` e o vazio da lista.
 *
 * As janelas se ligam por dois pontos, os dois recebidos daqui: `aoPagar(contas)`, sempre com uma LISTA (uma so pelo botao
 * da linha, varias pelo pe), e `aoAbrir(id)`, a conta inteira. Sem eles os botoes ficam apagados e a linha nao abre.
 */
export default function ContasAPagarNaTela({ contas, acesso, ordenar, direcao, aoPagar = null, aoAbrir = null, children = null }) {
  // Outro filtro, outra busca ou outra pagina zera a marcacao: a conta marcada sairia da tela e seria paga sem ninguem ver.
  const chave = useSearchParams().toString();
  const [selecao, setSelecao] = useState({ chave, ids: NENHUMA });
  const marcadas = useMemo(() => {
    const guardadas = new Set(selecao.chave === chave ? selecao.ids : NENHUMA);
    return contas.filter((conta) => guardadas.has(conta.id) && entraNoLote(conta));
  }, [selecao, chave, contas]);
  const marcar = (ids) => setSelecao({ chave, ids });

  if (contas.length === 0) return children;
  const motivo = porQueNaoPaga(acesso, aoPagar) ?? (marcadas.length === 0 ? "Marque as contas que quer pagar." : null);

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
        aoPagar={aoPagar && ((conta) => aoPagar([conta]))}
      />

      {contas.some(podeSerPaga) && (
        <div className="sticky bottom-0 z-10 -mt-px flex flex-wrap items-center gap-x-4 gap-y-2 rounded-b-lg border border-borda bg-superficie px-3 py-2.5 text-sm">
          {marcadas.length > 0 && (
            <>
              <span className="tabular-nums">
                {marcadas.length === 1 ? "1 conta" : `${marcadas.length} contas`}, <strong className="font-semibold">{somaDoQueFalta(marcadas)}</strong>
              </span>
              <button type="button" onClick={() => marcar(NENHUMA)} className="rounded px-1.5 py-1 text-suave hover:text-texto hover:underline">
                Desmarcar
              </button>
            </>
          )}
          <button type="button" data-tour="pagar-marcadas" disabled={Boolean(motivo)} title={motivo ?? undefined} onClick={() => aoPagar(marcadas)} className={`${CLASSE_PRINCIPAL} ml-auto`}>
            Pagar marcadas ({marcadas.length})
          </button>
        </div>
      )}
    </>
  );
}
