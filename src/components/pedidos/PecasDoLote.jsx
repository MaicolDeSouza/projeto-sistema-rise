"use client";

import { useEffect, useRef, useState } from "react";
import { Check, CircleAlert, Clock, Loader2, MinusCircle, X } from "lucide-react";

import { moeda } from "@/components/pedidos/formato";
import { propsDoFundo } from "@/lib/fundoDaJanela";

/**
 * As pecas das janelas "Emitir NF" e "Emitir etiquetas" de varias vendas (24/12/2026): a moldura, a linha de cada venda
 * com o estado, a barra de progresso, o "Cancelar as que faltam" com pergunta e a fila que roda uma venda por vez.
 */

const nada = () => {};

export const ESTADOS = {
  fila: { Icone: Clock, cor: "text-suave" },
  fazendo: { Icone: Loader2, cor: "text-acento", gira: true },
  feito: { Icone: Check, cor: "text-emerald-700" },
  aguardando: { Icone: Clock, cor: "text-amber-700" },
  erro: { Icone: CircleAlert, cor: "text-red-600" },
  cancelada: { Icone: MinusCircle, cor: "text-suave" },
};

/**
 * A fila: roda `trabalho(linha)` numa venda por vez e guarda o estado de cada uma. `cancelar()` deixa a venda em
 * andamento terminar e marca as que faltam como canceladas (o que ja saiu nao volta).
 */
export function useFila() {
  const [estados, setEstados] = useState({});
  const [rodando, setRodando] = useState(false);
  const [terminou, setTerminou] = useState(false);
  const parar = useRef(false);
  const marcar = (id, estado) => setEstados((antes) => ({ ...antes, [id]: estado }));

  async function rodar(linhas, trabalho, textoDaEspera) {
    parar.current = false;
    setRodando(true);
    setEstados(Object.fromEntries(linhas.map((linha) => [linha.id, { estado: "fila", texto: "Na fila" }])));
    for (const linha of linhas) {
      if (parar.current) {
        marcar(linha.id, { estado: "cancelada", texto: "Cancelada" });
        continue;
      }
      marcar(linha.id, { estado: "fazendo", texto: textoDaEspera });
      let resultado;
      try {
        resultado = await trabalho(linha);
      } catch {
        resultado = { estado: "erro", texto: "Sem resposta do servidor: confira esta venda antes de tentar de novo." };
      }
      marcar(linha.id, resultado);
    }
    setRodando(false);
    setTerminou(true);
  }

  return { estados, rodando, terminou, rodar, cancelar: () => (parar.current = true), marcar };
}

export function Moldura({ id, titulo, largura = "max-w-3xl", travada = false, aoFechar, rodape, children }) {
  useEffect(() => {
    const tecla = (evento) => evento.key === "Escape" && !travada && aoFechar();
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [travada, aoFechar]);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" {...propsDoFundo(travada ? nada : aoFechar)}>
      <div role="dialog" aria-modal="true" aria-labelledby={id} className={`flex max-h-[88vh] w-full flex-col rounded-lg bg-superficie shadow-xl ${largura}`}>
        <div className="flex items-center justify-between gap-3 border-b border-borda px-5 py-3">
          <h2 id={id} className="text-base font-semibold">
            {titulo}
          </h2>
          <button type="button" onClick={aoFechar} disabled={travada} aria-label="Fechar" title={travada ? "Espere a fila terminar ou cancele as que faltam" : "Fechar"} className="rounded p-1 text-suave transition-colors hover:bg-fundo hover:text-texto disabled:cursor-not-allowed disabled:opacity-40">
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
        <div className="border-t border-borda px-5 py-3">{rodape}</div>
      </div>
    </div>
  );
}

/** Uma venda da fila: numero, cliente, o que a coluna do meio disser e o estado a direita. */
export function LinhaDoLote({ linha, meio = null, estado = null, comTotal = true }) {
  const visual = estado ? ESTADOS[estado.estado] : null;
  return (
    <li className="flex items-center gap-3 px-3 py-2 text-sm">
      <span className="w-14 shrink-0 font-semibold tabular-nums">{linha.numeroDaVenda}</span>
      <span className="min-w-0 flex-1 truncate">{linha.cliente}</span>
      {meio}
      {comTotal && <span className="w-24 shrink-0 text-right tabular-nums">{moeda.format(linha.total)}</span>}
      {visual && (
        <span className={`flex w-56 shrink-0 items-center gap-1.5 ${visual.cor}`} title={estado.texto}>
          <visual.Icone size={15} aria-hidden="true" className={`shrink-0 ${visual.gira ? "animate-spin" : ""}`} />
          <span className="truncate">{estado.texto}</span>
        </span>
      )}
    </li>
  );
}

/** As vendas que nao entram na fila, cada uma com o motivo. */
export function ForaDoLote({ linhas }) {
  if (linhas.length === 0) return null;
  return (
    <div className="mt-4">
      <h3 className="mb-1.5 text-xs font-semibold tracking-wide text-suave uppercase">Ficam de fora ({linhas.length})</h3>
      <ul className="divide-y divide-borda rounded-md border border-borda bg-fundo/60">
        {linhas.map((linha) => (
          <li key={linha.id} className="flex items-center gap-3 px-3 py-2 text-sm text-suave">
            <span className="w-14 shrink-0 font-semibold tabular-nums">{linha.numeroDaVenda}</span>
            <span className="w-48 shrink-0 truncate">{linha.cliente}</span>
            <span className="min-w-0 flex-1 truncate">{linha.motivo}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function Progresso({ feitas, total }) {
  const parte = total > 0 ? Math.round((feitas / total) * 100) : 0;
  return (
    <div className="flex min-w-0 flex-1 items-center gap-3" role="status">
      <span className="text-sm whitespace-nowrap tabular-nums">
        {feitas} de {total} concluídas
      </span>
      <span className="h-1.5 min-w-16 flex-1 overflow-hidden rounded-full bg-borda" aria-hidden="true">
        <span className="block h-full rounded-full bg-acento transition-[width] duration-300" style={{ width: `${parte}%` }} />
      </span>
    </div>
  );
}

/** A pergunta do "Cancelar as que faltam": a que esta em andamento termina, o que ja saiu fica. */
export function PerguntaDeCancelar({ quantas, oQue, aoVoltar, aoCancelar }) {
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/50 p-4" {...propsDoFundo(aoVoltar)}>
      <div role="alertdialog" aria-modal="true" aria-labelledby="titulo-cancelar-fila" className="w-full max-w-md rounded-lg bg-superficie shadow-xl">
        <div className="px-5 pt-4 pb-1">
          <h2 id="titulo-cancelar-fila" className="text-base font-semibold">
            Cancelar as que faltam?
          </h2>
          <p className="mt-1.5 text-sm text-suave">
            {quantas === 1 ? `1 ${oQue.um} ainda na fila não será ${oQue.feitaUm}.` : `${quantas} ${oQue.varias} ainda na fila não serão ${oQue.feitasVarias}.`} A que está em andamento termina, e as já concluídas ficam como estão.
          </p>
        </div>
        <div className="flex items-center justify-end gap-2 px-5 py-3">
          <button type="button" autoFocus onClick={aoVoltar} className="rounded-md border border-borda px-3.5 py-2 text-sm font-medium transition-colors hover:bg-fundo">
            Continuar
          </button>
          <button type="button" onClick={aoCancelar} className="rounded-md bg-red-600 px-3.5 py-2 text-sm font-semibold text-white transition-colors hover:bg-red-700">
            Cancelar as que faltam
          </button>
        </div>
      </div>
    </div>
  );
}

export const BOTAO_PRINCIPAL = "inline-flex items-center gap-1.5 rounded-md bg-acento px-4 py-2 text-sm font-semibold text-white transition-[background-color,transform] duration-150 hover:bg-acento/90 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50 disabled:active:scale-100";
export const BOTAO_SECUNDARIO = "inline-flex items-center gap-1.5 rounded-md border border-borda px-3.5 py-2 text-sm font-medium transition-colors hover:bg-fundo disabled:cursor-not-allowed disabled:opacity-50";

export const contar = (estados, ...quais) => Object.values(estados).filter((e) => quais.includes(e.estado)).length;
