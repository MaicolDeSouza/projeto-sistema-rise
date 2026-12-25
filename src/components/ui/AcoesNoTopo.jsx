"use client";

import { useSyncExternalStore } from "react";
import { createPortal } from "react-dom";

const ID = { principal: "acoes-principais-do-topo", barra: "acoes-do-topo", fim: "fim-das-acoes-do-topo", descricao: "descricao-do-topo" };
const semAviso = () => () => {};
const noServidor = () => null;

/**
 * O lugar das acoes no topo da venda (24 e 25/12/2026). A pagina (servidor) desenha este lugar pelo `TopoDaVenda`; os
 * componentes de cliente que tem os botoes e o estado deles (a venda pronta, a venda nova) desenham la dentro pelo
 * `NoTopo`. Tres linhas em ordem fixa, seja qual for a ordem de montagem: `principal` (Salvar, Cancelar), `barra` (os
 * demais botoes) e `fim` (o Vendedor). `descricao` e o lugar na linha dos dados da venda (`LugarNaDescricao`).
 */
export function LugarDasAcoesNoTopo() {
  return (
    // Tres linhas, todas na mesma borda esquerda (pedidos do dono em 25/12/2026: "salvar e cancelar devem ficar em uma
    // linha juntos, os demais botoes colocar abaixo" e o Vendedor na linha seguinte). Linha sem nada nao ocupa altura.
    <div className="flex min-w-0 flex-col items-start gap-2">
      <div id={ID.principal} className="flex min-w-0 flex-wrap items-center gap-2 empty:hidden" />
      <div id={ID.barra} className="flex min-w-0 flex-wrap items-center gap-1.5 empty:hidden" />
      <div id={ID.fim} className="flex items-center empty:hidden" />
    </div>
  );
}

/** O pedaco da linha dos dados da venda que muda sem recarregar a pagina ("Falta receber R$X"). */
export function LugarNaDescricao() {
  return <span id={ID.descricao} className="empty:hidden" />;
}

/** Desenha os filhos no lugar das acoes do topo. Lido como fonte externa: o React 19 barra `setState` em efeito. */
export default function NoTopo({ onde = "barra", children }) {
  const alvo = useSyncExternalStore(semAviso, () => document.getElementById(ID[onde]), noServidor);
  return alvo ? createPortal(children, alvo) : null;
}
