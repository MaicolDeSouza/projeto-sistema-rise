"use client";

import { CLASSE_CAMPO } from "@/components/ferramentas/licencas/formato";
import BolhaDeAjuda from "@/components/ui/BolhaDeAjuda";

import { valorDoCampo, valorParaCampo } from "./formato";

export const CAMPO = `${CLASSE_CAMPO} aria-[invalid=true]:border-red-500`;

/** Rotulo em cima, campo, e embaixo o erro (vermelho) ou a nota. Com `solto`, nao e um <label>: ha mais de um controle dentro. */
export function Campo({ rotulo, ajuda = null, erro = null, nota = null, solto = false, className = "", children }) {
  const Caixa = solto ? "div" : "label";
  return (
    <Caixa className={`block min-w-0 ${className}`}>
      <span className="mb-1 flex items-center gap-1.5 text-xs font-medium text-suave">
        {rotulo}
        {ajuda && <BolhaDeAjuda variante="inline" texto={ajuda} />}
      </span>
      {children}
      {(erro || nota) && <span className={`mt-1 block text-xs ${erro ? "text-red-700" : "text-suave"}`}>{erro ?? nota}</span>}
    </Caixa>
  );
}

/** Dado que esta janela so mostra. */
export function Dado({ rotulo, className = "", children }) {
  return (
    <div className={`min-w-0 ${className}`}>
      <p className="mb-1 text-xs font-medium text-suave">{rotulo}</p>
      <div className="truncate py-1.5 text-sm">{children}</div>
    </div>
  );
}

/**
 * Valor em reais digitado do jeito brasileiro ("1.260,00", "1260,5"). Guarda TEXTO; ao sair do campo mostra como foi entendido,
 * que e quando a pessoa percebe um ponto no lugar da virgula.
 */
export function CampoDeDinheiro({ valor, aoMudar, ...props }) {
  return (
    <span className="relative block">
      <span aria-hidden="true" className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-sm text-suave">
        R$
      </span>
      <input
        inputMode="decimal"
        autoComplete="off"
        maxLength={14}
        value={valor}
        onChange={(evento) => aoMudar(evento.target.value.replace(/[^\d.,]/g, ""))}
        onBlur={() => {
          const lido = valorDoCampo(valor);
          if (lido !== null && valorParaCampo(lido) !== valor) aoMudar(valorParaCampo(lido));
        }}
        className={`${CAMPO} pl-[1.75rem] tabular-nums`}
        {...props}
      />
    </span>
  );
}
