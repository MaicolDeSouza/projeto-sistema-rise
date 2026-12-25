"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CircleHelp, X } from "lucide-react";

/**
 * PASSO A PASSO DA TELA (pedido do dono em 25/12/2026: "quando alguns softwares tem nova funcionalidade ele mostra e a
 * pessoa vai clicando para avancar"; abre SO pelo botao "?", nunca sozinho). Componente unico para toda tela: a tela
 * passa a lista de passos e marca os elementos com `data-tour="<alvo>"`.
 *
 * - A tela escurece e so o elemento do passo fica aceso (um recorte com sombra enorme em volta: um elemento so, sem
 *   mascara SVG). Um fundo invisivel engole os cliques, para a pessoa nao mexer na tela no meio do tour.
 * - O balao fica embaixo do elemento e sobe quando nao cabe; passo sem alvo fica no meio da tela.
 * - Alvo que nao esta na tela (sem acesso, botao que so aparece em certa hora): `pularSemAlvo` pula o passo; sem a
 *   marca, o passo aparece no meio da tela.
 * - Esc fecha, setas do teclado andam. Nada e gravado: e so tela.
 * - O balao NAO e `role="dialog"` dentro de um `fixed inset-0`, de proposito: a TravaDaRolagem travaria a rolagem, e o
 *   tour precisa rolar a pagina ate o elemento.
 */
const MARGEM = 6;
const LARGURA_DO_BALAO = 320;

function acharAlvo(alvo) {
  if (!alvo) return null;
  const elemento = document.querySelector(`[data-tour="${alvo}"]`);
  return elemento && elemento.getClientRects().length > 0 ? elemento : null;
}

/** Os passos que valem agora: tira os de `pularSemAlvo` cujo elemento nao esta na tela. */
function passosDaTela(passos) {
  return passos.filter((passo) => !passo.pularSemAlvo || acharAlvo(passo.alvo));
}

export default function TourGuiado({ passos, rotulo = "Passo a passo desta tela" }) {
  const [ativos, setAtivos] = useState(null);
  const [indice, setIndice] = useState(0);
  const [caixa, setCaixa] = useState(null);
  const balao = useRef(null);
  const [posicao, setPosicao] = useState(null);

  const passo = ativos ? ativos[indice] : null;

  const fechar = useCallback(() => {
    setAtivos(null);
    setCaixa(null);
    setPosicao(null);
  }, []);

  function abrir() {
    const lista = passosDaTela(passos);
    if (lista.length === 0) return;
    setIndice(0);
    setAtivos(lista);
  }

  const ir = useCallback(
    (delta) => {
      if (!ativos) return;
      const proximo = indice + delta;
      if (proximo < 0) return;
      if (proximo >= ativos.length) return fechar();
      setIndice(proximo);
    },
    [ativos, indice, fechar],
  );

  // Mede o elemento do passo (rola ate ele antes) e acompanha a rolagem e o tamanho da janela.
  useEffect(() => {
    if (!passo) return undefined;
    const elemento = acharAlvo(passo.alvo);
    if (elemento) elemento.scrollIntoView({ block: "center", inline: "nearest" });
    function medir() {
      const atual = acharAlvo(passo.alvo);
      if (!atual) return setCaixa(null);
      const r = atual.getBoundingClientRect();
      setCaixa({ top: r.top - MARGEM, left: r.left - MARGEM, width: r.width + MARGEM * 2, height: r.height + MARGEM * 2 });
    }
    medir();
    window.addEventListener("scroll", medir, true);
    window.addEventListener("resize", medir);
    return () => {
      window.removeEventListener("scroll", medir, true);
      window.removeEventListener("resize", medir);
    };
  }, [passo]);

  // Poe o balao embaixo do elemento, ou em cima quando nao cabe; sempre dentro da tela.
  useLayoutEffect(() => {
    if (!passo || !balao.current) return;
    const b = balao.current.getBoundingClientRect();
    // Pelo body: o `scrollbar-gutter` reserva a faixa da barra, que o `innerWidth` (e as vezes o `clientWidth` do html) conta.
    const largura = document.body.clientWidth;
    const altura = window.innerHeight;
    if (!caixa) {
      setPosicao({ top: Math.max(12, (altura - b.height) / 2), left: Math.max(12, (largura - b.width) / 2) });
      return;
    }
    let top = caixa.top + caixa.height + 10;
    if (top + b.height > altura - 12) top = caixa.top - b.height - 10;
    if (top < 12) top = Math.min(altura - b.height - 12, Math.max(12, caixa.top + caixa.height + 10));
    const left = Math.min(Math.max(12, caixa.left), largura - b.width - 12);
    setPosicao({ top, left });
  }, [passo, caixa]);

  useEffect(() => {
    if (!ativos) return undefined;
    function tecla(evento) {
      if (evento.key === "Escape") {
        evento.preventDefault();
        evento.stopPropagation();
        fechar();
      } else if (evento.key === "ArrowRight" || evento.key === "Enter") {
        evento.preventDefault();
        ir(1);
      } else if (evento.key === "ArrowLeft") {
        evento.preventDefault();
        ir(-1);
      }
    }
    window.addEventListener("keydown", tecla, true);
    return () => window.removeEventListener("keydown", tecla, true);
  }, [ativos, ir, fechar]);

  const ultimo = ativos ? indice === ativos.length - 1 : false;

  return (
    <>
      <button
        type="button"
        onClick={abrir}
        data-tour="ajuda"
        aria-label={rotulo}
        title={rotulo}
        className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-borda text-acento transition-colors hover:bg-fundo focus-visible:ring-2 focus-visible:ring-acento focus-visible:outline-none"
      >
        <CircleHelp size={18} aria-hidden="true" />
      </button>

      {passo &&
        createPortal(
          <div className="tour-guiado">
            {/* Engole os cliques na tela de tras; clicar fora nao fecha (o tour so fecha pelo X, Pular, Concluir ou Esc). */}
            <div className="fixed top-0 right-0 bottom-0 left-0 z-[90]" aria-hidden="true" />
            {caixa ? (
              <div
                aria-hidden="true"
                className="pointer-events-none fixed z-[91] rounded-lg ring-2 ring-acento transition-all duration-200"
                style={{ ...caixa, boxShadow: "0 0 0 9999px rgba(15, 23, 42, 0.55)" }}
              />
            ) : (
              <div aria-hidden="true" className="pointer-events-none fixed top-0 right-0 bottom-0 left-0 z-[91] bg-slate-900/55" />
            )}
            <div
              ref={balao}
              aria-live="polite"
              aria-label={`Passo ${indice + 1} de ${ativos.length}: ${passo.titulo}`}
              className="fixed z-[92] rounded-lg border border-borda bg-superficie p-4 shadow-xl"
              style={{ width: LARGURA_DO_BALAO, maxWidth: "calc(100vw - 24px)", top: posicao?.top ?? -9999, left: posicao?.left ?? -9999 }}
            >
              <div className="mb-1 flex items-start justify-between gap-2">
                <h2 className="text-sm font-semibold text-texto">{passo.titulo}</h2>
                <button type="button" onClick={fechar} aria-label="Fechar o passo a passo" className="-mt-1 -mr-1 rounded p-1 text-suave hover:bg-fundo hover:text-texto">
                  <X size={16} />
                </button>
              </div>
              <p className="text-sm text-texto">{passo.texto}</p>
              <div className="mt-3 flex items-center justify-between gap-2">
                <span className="text-xs text-suave tabular-nums">
                  {indice + 1} de {ativos.length}
                </span>
                <span className="flex items-center gap-1.5">
                  {!ultimo && (
                    <button type="button" onClick={fechar} className="rounded px-2 py-1 text-xs text-suave hover:bg-fundo hover:text-texto">
                      Pular
                    </button>
                  )}
                  {indice > 0 && (
                    <button type="button" onClick={() => ir(-1)} className="rounded border border-borda px-2.5 py-1 text-xs hover:bg-fundo">
                      Voltar
                    </button>
                  )}
                  <button type="button" autoFocus onClick={() => ir(1)} className="rounded bg-acento px-3 py-1 text-xs font-medium text-white hover:opacity-90">
                    {ultimo ? "Concluir" : "Avançar"}
                  </button>
                </span>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
