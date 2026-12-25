"use client";

import { MoreVertical } from "lucide-react";

import useLugarFlutuante from "./useLugarFlutuante";

const ITEM = "flex w-full items-center gap-2 px-3 py-2 text-left text-sm transition-colors hover:bg-fundo disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:bg-transparent";

/**
 * Os tres pontinhos no fim de cada linha da lista de Vendas (pedido do dono em 24/12/2026). `itens` = lista de
 * `{ rotulo, icone, aoClicar | href, motivo, perigo }`: com `motivo` o item fica apagado e diz por que (regra 8).
 */
export default function MenuDaVenda({ rotulo, itens }) {
  const { lugar, abrir, fechar, botao, caixa } = useLugarFlutuante(itens.length * 36 + 10);

  return (
    <>
      <button ref={botao} type="button" onClick={lugar ? fechar : abrir} aria-label={rotulo} aria-haspopup="menu" aria-expanded={Boolean(lugar)} title="Mais ações" className="rounded p-1 text-suave transition-colors hover:bg-borda/60 hover:text-texto">
        <MoreVertical size={16} aria-hidden="true" />
      </button>
      {lugar && (
        <div ref={caixa} role="menu" style={lugar} className="z-40 w-60 overflow-y-auto rounded-md border border-borda bg-superficie py-1 text-texto shadow-lg">
          {itens.map((item) => {
            const Icone = item.icone;
            const classe = `${ITEM} ${item.perigo ? "text-red-600" : ""}`;
            const conteudo = (
              <>
                {Icone && <Icone size={15} aria-hidden="true" />} {item.rotulo}
              </>
            );
            if (item.href && !item.motivo)
              return (
                <a key={item.rotulo} role="menuitem" href={item.href} target="_blank" rel="noopener" onClick={() => (fechar(), item.aoClicar?.())} className={classe}>
                  {conteudo}
                </a>
              );
            return (
              <button key={item.rotulo} type="button" role="menuitem" disabled={Boolean(item.motivo)} title={item.motivo ?? item.dica} onClick={() => (fechar(), item.aoClicar?.())} className={classe}>
                {conteudo}
              </button>
            );
          })}
        </div>
      )}
    </>
  );
}
