"use client";

import { useEffect, useState } from "react";
import { Loader2, Search } from "lucide-react";

import { buscarPedidosParaNotaAcao } from "@/app/compras/notas/acoes";
import { TEXTO_DO_STATUS } from "@/components/compras/SeloDoStatus";
import { moeda } from "@/components/compras/formato";
import { propsDoFundo } from "@/lib/fundoDaJanela";

/** Escolher o pedido de uma nota sem sugestao (ou trocar a sugestao). Abre ja procurando pelo emitente. */
export default function JanelaLigarNota({ nota, ocupado, aoEscolher, aoFechar }) {
  const [termo, setTermo] = useState("");
  const [busca, setBusca] = useState({ termo: null, pedidos: [], erro: null });

  useEffect(() => {
    let vale = true;
    const espera = setTimeout(async () => {
      const resposta = await buscarPedidosParaNotaAcao(termo).catch(() => null);
      if (vale) setBusca({ termo, pedidos: resposta?.pedidos ?? [], erro: resposta?.ok ? null : (resposta?.erro ?? "Não foi possível buscar.") });
    }, termo ? 300 : 0);
    return () => {
      vale = false;
      clearTimeout(espera);
    };
  }, [termo]);

  useEffect(() => {
    const aoTeclar = (evento) => evento.key === "Escape" && aoFechar();
    document.addEventListener("keydown", aoTeclar);
    return () => document.removeEventListener("keydown", aoTeclar);
  }, [aoFechar]);

  const buscando = busca.termo !== termo;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" {...propsDoFundo(() => aoFechar())}>
      <section role="dialog" aria-modal="true" aria-labelledby="ligar-nota-titulo" className="flex max-h-[80vh] w-full max-w-2xl flex-col rounded-lg border border-borda bg-superficie shadow-2xl">
        <div className="border-b border-borda p-4">
          <p id="ligar-nota-titulo" className="font-semibold">Ligar a NF {nota.numero} a um pedido</p>
          <p className="truncate text-sm text-suave">
            {nota.emitenteNome}
            {nota.valorTotal !== null && ` · ${moeda.format(nota.valorTotal)}`}
          </p>
          <div className="relative mt-3">
            <Search size={15} className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-suave" />
            <input
              autoFocus
              value={termo}
              onChange={(evento) => setTermo(evento.target.value)}
              placeholder="Número do pedido, fornecedor ou produto"
              aria-label="Buscar pedido"
              className="w-full rounded border border-borda bg-superficie py-2 pr-3 pl-8 text-sm focus:border-acento focus:outline-none"
            />
          </div>
        </div>
        <ul className="min-h-40 flex-1 divide-y divide-borda overflow-y-auto">
          {busca.pedidos.map((pedido) => (
            <li key={pedido.id}>
              <button
                type="button"
                disabled={ocupado}
                onClick={() => aoEscolher(pedido)}
                className="grid w-full grid-cols-[5rem_1fr_7rem_7rem] items-center gap-3 px-4 py-2.5 text-left text-sm hover:bg-fundo disabled:opacity-50"
              >
                <span className="font-mono text-xs font-semibold">{pedido.codigo}</span>
                <span className="truncate">{pedido.fornecedor}</span>
                <span className="text-xs text-suave">{TEXTO_DO_STATUS[pedido.status]}</span>
                <span className="text-right tabular-nums">{pedido.total === null ? "" : moeda.format(pedido.total)}</span>
              </button>
            </li>
          ))}
          {!buscando && busca.pedidos.length === 0 && <li className="px-4 py-8 text-center text-sm text-suave">{busca.erro ?? "Nenhum pedido encontrado."}</li>}
          {buscando && busca.pedidos.length === 0 && <li className="flex justify-center py-8 text-suave"><Loader2 size={18} className="animate-spin" /></li>}
        </ul>
        <div className="flex justify-end border-t border-borda p-3">
          <button type="button" onClick={aoFechar} className="rounded-md border border-borda px-3 py-2 text-sm hover:bg-fundo">Cancelar</button>
        </div>
      </section>
    </div>
  );
}
