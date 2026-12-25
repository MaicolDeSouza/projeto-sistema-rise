"use client";

import { useEffect, useState } from "react";
import { X } from "lucide-react";

import { desfazerEdicaoAcao } from "@/app/pedidos/rascunhos/acoes";
import { moeda } from "@/components/pedidos/formato";
import { propsDoFundo } from "@/lib/fundoDaJanela";

// A janela "Confirmar a venda" / "Salvar a Venda N no Bling" saiu em 25/12/2026 (pedido do dono: "ao clicar salvar, pode
// salvar no bling direto sem me mostrar"): o Salvar e o Confirmar venda gravam direto, pelo `gravar` do EditorDoRascunho.

const FUNDO = "fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4";
const JANELA = "flex max-h-[85vh] w-full flex-col rounded-lg bg-superficie shadow-xl";
const SECUNDARIO = "rounded-md px-3 py-2 text-sm text-suave transition-colors hover:bg-fundo hover:text-texto";
const nada = () => {};

function Cabecalho({ id, titulo, aoFechar }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-borda px-5 py-3">
      <h2 id={id} className="text-base font-semibold">
        {titulo}
      </h2>
      <button type="button" onClick={aoFechar} aria-label="Fechar" className="-mr-2 rounded p-2.5 text-suave transition-colors hover:bg-fundo hover:text-texto">
        <X size={16} aria-hidden="true" />
      </button>
    </div>
  );
}

function useEsc(aoFechar) {
  useEffect(() => {
    const aoTeclar = (evento) => evento.key === "Escape" && aoFechar();
    window.addEventListener("keydown", aoTeclar);
    return () => window.removeEventListener("keydown", aoTeclar);
  }, [aoFechar]);
}

/**
 * "Sair sem salvar?" (o pop-up padrao do Rise, pedido do dono em 24/12/2026 para a venda nova): so aparece com algo
 * digitado. Continuar editando tem o foco; Esc e clicar fora tambem continuam. Sair apaga o que foi digitado. Desde 25/12/2026
 * (pedido do dono: "se clicado para voltar e perceber que mudou algo pedir se quer salvar") o Salvar esta aqui tambem: e o
 * mesmo do topo (na venda nova, o Confirmar), apagado com o motivo quando ele nao pode.
 */
export function JanelaSairSemSalvar({ edicao = false, saindo = false, motivoDeNaoSalvar = null, aoSalvar, aoContinuar, aoSair }) {
  useEsc(saindo ? nada : aoContinuar);
  return (
    <div className={FUNDO} {...propsDoFundo(saindo ? nada : aoContinuar)}>
      <div role="alertdialog" aria-modal="true" aria-labelledby="titulo-sair-sem-salvar" aria-describedby="texto-sair-sem-salvar" className={`${JANELA} max-w-lg`}>
        <div className="px-5 pt-4 pb-1">
          <h2 id="titulo-sair-sem-salvar" className="text-base font-semibold">
            {edicao ? "Salvar as mudanças?" : "Sair sem confirmar a venda?"}
          </h2>
          <p id="texto-sair-sem-salvar" className="mt-1.5 text-sm text-suave">
            {edicao ? "Há mudanças nesta venda que ainda não foram salvas. Saindo sem salvar, elas se perdem." : "Esta venda ainda não foi confirmada: o que foi digitado e anexado se perde."}
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2 px-5 py-3">
          <button type="button" autoFocus onClick={aoContinuar} disabled={saindo} className="rounded-md border border-borda px-3.5 py-2 text-sm font-medium transition-colors hover:bg-fundo disabled:opacity-50">
            Continuar editando
          </button>
          <button type="button" onClick={aoSair} disabled={saindo} className="rounded-md bg-red-600 px-3.5 py-2 text-sm font-semibold text-white transition-colors hover:bg-red-700 disabled:opacity-50">
            {saindo ? "Saindo…" : "Sair sem salvar"}
          </button>
          <button type="button" onClick={aoSalvar} disabled={saindo || Boolean(motivoDeNaoSalvar)} title={motivoDeNaoSalvar ?? undefined} className="rounded-md bg-emerald-600 px-3.5 py-2 text-sm font-semibold text-white transition-colors hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50">
            {edicao ? "Salvar" : "Confirmar venda"}
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * "Desfazer alteração" (toda acao nova nasce com desfazer, regra do dono de 02/12/2026): devolve ao Bling o pedido como era
 * quando a edicao abriu. O que alguem tenha mudado no Bling depois desta alteracao tambem volta atras, e a janela avisa.
 */
export function JanelaDesfazerEdicao({ numero, venda, totalAntes, aoDesfazer, aoFechar }) {
  const [erro, setErro] = useState(null);
  const [enviando, setEnviando] = useState(false);
  useEsc(enviando ? nada : aoFechar);

  async function desfazer() {
    setEnviando(true);
    setErro(null);
    const resultado = await desfazerEdicaoAcao(numero);
    setEnviando(false);
    if (resultado?.ok) aoDesfazer(resultado);
    else setErro(resultado?.erro ?? "Não foi possível desfazer.");
  }

  return (
    <div className={FUNDO} {...propsDoFundo(enviando ? nada : aoFechar)}>
      <div role="alertdialog" aria-modal="true" aria-labelledby="titulo-desfazer-edicao" className={`${JANELA} max-w-lg`}>
        <Cabecalho id="titulo-desfazer-edicao" titulo={`Desfazer a alteração da Venda ${venda ?? ""}?`} aoFechar={enviando ? nada : aoFechar} />
        <div className="space-y-3 overflow-y-auto px-5 py-4 text-sm">
          <p>
            O pedido volta no <strong>Bling</strong> ao que era antes desta alteração{totalAntes !== null && totalAntes !== undefined ? <> (total de <strong className="tabular-nums">{moeda.format(totalAntes)}</strong>)</> : null}: cliente, itens, frete, desconto, observações e parcelas.
          </p>
          <p className="text-suave">O que tenha sido mudado no Bling depois desta alteração também volta atrás.</p>
          {erro && (
            <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-red-800">
              {erro}
            </p>
          )}
        </div>
        <div className="flex items-center justify-end gap-2 border-t border-borda px-5 py-3">
          <button type="button" autoFocus onClick={aoFechar} disabled={enviando} className={`${SECUNDARIO} disabled:opacity-50`}>
            Cancelar
          </button>
          <button type="button" onClick={desfazer} disabled={enviando} className="rounded-md bg-acento px-3.5 py-2 text-sm font-semibold text-white transition-[background-color,transform] duration-150 hover:bg-acento/90 active:scale-[0.97] disabled:opacity-50">
            {enviando ? "Desfazendo…" : "Desfazer alteração"}
          </button>
        </div>
      </div>
    </div>
  );
}
