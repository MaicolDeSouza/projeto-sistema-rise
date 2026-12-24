"use client";

import { useSyncExternalStore } from "react";
import { createPortal } from "react-dom";

const ID = { principal: "acoes-principais-do-topo", barra: "acoes-do-topo" };
const semAviso = () => () => {};
const noServidor = () => null;

/**
 * O lugar das acoes na linha do titulo da pagina, a direita (pedido do dono em 24/12/2026, na venda: a barra de acoes
 * "deve ficar no topo como em propostas"). A pagina (servidor) poe este lugar no `acao` do `PageHeader`; os componentes
 * de cliente que tem os botoes e o estado deles (a venda pronta, a venda nova) desenham la dentro pelo `NoTopo`. Dois
 * lugares em ordem fixa: o `principal` (Salvar, Confirmar) vem antes da barra, seja qual for a ordem de montagem.
 */
export function LugarDasAcoesNoTopo() {
  return (
    <div className="flex max-w-full flex-wrap items-center justify-end gap-1.5">
      <div id={ID.principal} className="contents" />
      <div id={ID.barra} className="contents" />
    </div>
  );
}

/** Desenha os filhos no lugar das acoes do topo. Lido como fonte externa: o React 19 barra `setState` em efeito. */
export default function NoTopo({ onde = "barra", children }) {
  const alvo = useSyncExternalStore(semAviso, () => document.getElementById(ID[onde]), noServidor);
  return alvo ? createPortal(children, alvo) : null;
}
