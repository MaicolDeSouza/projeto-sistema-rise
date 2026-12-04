"use client";

import { useEffect, useState, useTransition } from "react";
import { Loader, RotateCcw, X } from "lucide-react";

import { desfazerTrocaDoRibbonAcao, trocarRibbonAcao } from "@/app/estoque/insumos/acoes";
import BolhaDeAjuda from "@/components/ui/BolhaDeAjuda";
import { propsDoFundo } from "@/lib/fundoDaJanela";

const dataHora = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });

/**
 * A janela do estoque do ribbon. Linha-guia: o operador ve quantos rolos tem e quanto falta do rolo atual; a acao
 * principal e "Troquei o ribbon" (o rolo acabou antes ou depois da conta do Rise), que ja nasce com o Desfazer.
 *
 * `linha` vem da lista do servidor: depois de cada acao a lista e relida (`aoMudar`) e a janela mostra o numero gravado,
 * nao um palpite local.
 */
export default function JanelaDoRibbon({ linha, aoFechar, aoMudar, aoAjustar }) {
  const [pendente, iniciar] = useTransition();
  const [erro, setErro] = useState(null);
  // Trocou nesta abertura da janela: o botao principal descansa ate fechar ou desfazer. Um segundo clique por engano
  // descontaria outro rolo, e o Desfazer so alcanca a ultima troca.
  const [trocouAgora, setTrocouAgora] = useState(false);

  useEffect(() => {
    function aoTeclar(evento) {
      if (evento.key === "Escape") aoFechar();
    }
    document.addEventListener("keydown", aoTeclar);
    return () => document.removeEventListener("keydown", aoTeclar);
  }, [aoFechar]);

  function rodar(acao, trocou) {
    setErro(null);
    iniciar(async () => {
      const resultado = await acao(linha.id);
      if (!resultado.ok) setErro(resultado.erro);
      else setTrocouAgora(trocou);
      aoMudar();
    });
  }

  const semRolo = linha.estoque <= 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" {...propsDoFundo(() => aoFechar())}>
      <section role="dialog" aria-modal="true" aria-label="Ribbon" className="w-full max-w-sm rounded-lg border border-borda bg-superficie p-4 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-semibold">Ribbon</p>
            <p className="mt-0.5 truncate text-xs text-suave">
              <span className="font-mono">{linha.sku}</span> · {linha.nome}
            </p>
          </div>
          <button type="button" onClick={aoFechar} aria-label="Fechar" className="rounded p-1 text-suave hover:bg-fundo">
            <X size={16} />
          </button>
        </div>

        <div className="mt-3 rounded bg-fundo px-3 py-2.5">
          <div className="flex items-baseline justify-between">
            <span className="text-xs text-suave">Rolos no estoque</span>
            <span className={`text-2xl font-medium tabular-nums ${linha.abaixo ? "text-red-700" : ""}`}>{linha.estoque}</span>
          </div>
          {linha.resto !== null && (
            <>
              <div className="mt-2 flex items-baseline justify-between text-xs">
                <span className="text-suave">Rolo atual</span>
                <span className="tabular-nums">{linha.resto}% por usar</span>
              </div>
              <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-borda" aria-hidden="true">
                <div
                  className={`h-full rounded-full transition-[width] duration-300 ease-out ${linha.resto <= 15 ? "bg-red-500" : "bg-acento"}`}
                  style={{ width: `${linha.resto}%` }}
                />
              </div>
            </>
          )}
        </div>

        <div className="mt-3 flex items-center gap-2">
          <button
            type="button"
            onClick={() => rodar(trocarRibbonAcao, true)}
            disabled={pendente || trocouAgora}
            title={trocouAgora ? "Troca registrada. Se foi engano, use o Desfazer." : undefined}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded bg-acento px-3 py-2 text-sm font-medium text-white transition-transform hover:opacity-90 active:scale-[0.98] disabled:opacity-50"
          >
            {pendente && <Loader size={13} className="animate-spin" />}
            Troquei o ribbon
          </button>
          <BolhaDeAjuda
            variante="inline-direita"
            texto={
              <>
                <span className="block">Desconta 1 rolo e começa a conta de um rolo novo.</span>
                <span className="block">Use quando o rolo acabar antes ou depois de o Rise prever.</span>
                {semRolo && <span className="block">Sem rolo no estoque: só zera a conta do rolo.</span>}
              </>
            }
          />
        </div>

        {linha.trocaEm && (
          <div className="mt-2 flex items-center justify-between gap-2 rounded border border-borda px-3 py-1.5 text-xs">
            <span className="text-suave">Trocado em {dataHora.format(new Date(linha.trocaEm))}</span>
            <button
              type="button"
              onClick={() => rodar(desfazerTrocaDoRibbonAcao, false)}
              disabled={pendente}
              title="Devolve o rolo e a conta do rolo de antes"
              className="inline-flex items-center gap-1 rounded px-2 py-1 font-medium text-acento hover:bg-fundo disabled:opacity-50"
            >
              <RotateCcw size={12} />
              Desfazer
            </button>
          </div>
        )}

        <p className="mt-2 min-h-4 text-xs text-red-700" role="alert">
          {erro}
        </p>

        <div className="mt-1 flex items-center justify-between gap-2">
          {/* A contagem de rolos errada se acerta pelo Ajustar estoque de sempre; a troca do rolo e o botao de cima. */}
          <button type="button" onClick={aoAjustar} disabled={pendente} className="rounded px-1 py-1 text-xs text-suave underline-offset-2 hover:text-texto hover:underline disabled:opacity-50">
            Ajustar estoque
          </button>
          <button type="button" onClick={aoFechar} className="rounded border border-borda px-3 py-1.5 text-sm hover:bg-fundo">
            Fechar
          </button>
        </div>
      </section>
    </div>
  );
}
