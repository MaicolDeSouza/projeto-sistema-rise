"use client";

import { CircleHelp, Plus, Settings } from "lucide-react";

import { CLASSE_BOTAO } from "@/components/ferramentas/licencas/formato";

import { SEM_JANELA } from "./contasDaTela";

/**
 * Os botoes do cabecalho. Peso secundario: a acao principal da tela e Pagar.
 *
 * `aoAbrir(qual)`, com "ajuda", "ajustes" ou "nova", e o UNICO ponto em que as janelas se ligam; sem ele os tres ficam apagados.
 */
export default function AcoesDoAPagar({ editar, aoAbrir = null }) {
  const botao = (qual, rotulo) => ({
    type: "button",
    disabled: !aoAbrir,
    onClick: () => aoAbrir?.(qual),
    title: aoAbrir ? rotulo : `${rotulo}: ${SEM_JANELA.toLowerCase()}`,
  });
  return (
    <div className="flex items-center gap-2">
      <button
        data-tour="ajuda"
        {...botao("ajuda", "Passo a passo de Contas a pagar")}
        aria-label="Passo a passo de Contas a pagar"
        className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-borda text-acento transition-colors hover:bg-fundo focus-visible:ring-2 focus-visible:ring-acento focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50"
      >
        <CircleHelp size={18} aria-hidden="true" />
      </button>
      <button data-tour="ajustes" {...botao("ajustes", "Categorias e ajustes")} aria-label="Categorias e ajustes" className={`${CLASSE_BOTAO} px-2.5! py-2! text-suave hover:text-texto`}>
        <Settings size={16} aria-hidden="true" />
      </button>
      {editar && (
        <button data-tour="nova-conta" {...botao("nova", "Nova conta")} className={CLASSE_BOTAO}>
          <Plus size={15} aria-hidden="true" />
          Nova conta
        </button>
      )}
    </div>
  );
}
