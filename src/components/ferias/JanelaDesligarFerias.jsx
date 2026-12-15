"use client";

import { useEffect, useState } from "react";

import { desligarFeriasAcao } from "@/app/canais-de-venda/ferias/acoes";
import { propsDoFundo } from "@/lib/fundoDaJanela";

const tantos = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

/**
 * A confirmacao do "Desligar agora" de UM canal (as ferias do ML e da LI sao independentes): diz o que sera desfeito
 * e deixa o destrutivo por ultimo. Quem desfaz e a rotina do worker, nas voltas seguintes; aqui so se anota o pedido.
 */
export default function JanelaDesligarFerias({ canal, nome, aplicados, modoFerias, aoFechar }) {
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState(null);

  useEffect(() => {
    function aoTeclar(evento) {
      if (evento.key === "Escape" && !ocupado) aoFechar(false);
    }
    document.addEventListener("keydown", aoTeclar);
    return () => document.removeEventListener("keydown", aoTeclar);
  }, [aoFechar, ocupado]);

  async function desligar() {
    setOcupado(true);
    setErro(null);
    const resposta = await desligarFeriasAcao({ canal });
    setOcupado(false);
    if (!resposta?.ok) setErro(resposta?.erro ?? "Não foi possível desligar.");
    else aoFechar(true);
  }

  const oQueDesfaz = [
    aplicados > 0 && canal === "ml" ? `Tirar o prazo de ${tantos(aplicados, "anúncio", "anúncios")} do Mercado Livre` : null,
    aplicados > 0 && canal === "li" ? `Liberar as compras de ${tantos(aplicados, "produto", "produtos")} da Loja Integrada` : null,
    modoFerias ? "O modo férias do Mercado Livre continua ligado: desligue no painel dele" : null,
  ].filter(Boolean);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" {...propsDoFundo(() => !ocupado && aoFechar(false))}>
      <section role="alertdialog" aria-modal="true" aria-labelledby="desligar-ferias-titulo" className="w-full max-w-md rounded-lg border border-borda bg-superficie p-5 shadow-2xl">
        <h2 id="desligar-ferias-titulo" className="font-semibold text-balance">
          Desligar as férias do {nome} agora?
        </h2>
        {oQueDesfaz.length > 0 ? (
          <ul className="mt-3 divide-y divide-borda rounded-md border border-borda text-sm">
            {oQueDesfaz.map((linha) => (
              <li key={linha} className="px-3 py-2">
                {linha}
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-sm text-suave">Nada foi aplicado neste canal ainda.</p>
        )}
        {erro && (
          <p className="mt-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">
            {erro}
          </p>
        )}
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" autoFocus disabled={ocupado} onClick={() => aoFechar(false)} className="rounded-md border border-borda px-3 py-2 text-sm hover:bg-fundo disabled:opacity-50">
            Cancelar
          </button>
          <button
            type="button"
            onClick={desligar}
            disabled={ocupado}
            className="rounded-md bg-red-600 px-3 py-2 text-sm font-semibold text-white transition-[opacity,transform] duration-150 hover:opacity-90 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {ocupado ? "Desligando…" : "Desligar"}
          </button>
        </div>
      </section>
    </div>
  );
}
