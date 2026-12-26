"use client";

import { useEffect, useId, useRef, useState } from "react";

import { CAMPO } from "../Campos";
import { chamar } from "../formato";

/**
 * Campo que procura no Rise enquanto se digita (o fornecedor e o pedido de compra da Nova conta). `escolhido` = o texto ja
 * veio da lista; mexer nele depois avisa por `aoDigitar`, e quem usa desfaz a ligacao.
 *
 * @param {{ texto: string, escolhido: boolean, buscar: (termo: string) => Promise<object>, chave: string, minimo?: number,
 *   vazio: string, desenhar: (achado: object) => { nome: string, detalhe?: string | null }, aoDigitar: (texto: string) => void,
 *   aoEscolher: (achado: object) => void }} props `chave` = onde a resposta traz a lista
 */
export default function CampoDeBusca({ texto, escolhido, buscar, chave, minimo = 2, vazio, desenhar, aoDigitar, aoEscolher, ...props }) {
  const [achados, setAchados] = useState(null);
  // A busca que falhou nao pode parecer "nao existe".
  const [falha, setFalha] = useState(null);
  const [marcado, setMarcado] = useState(-1);
  const relogio = useRef(null);
  const vez = useRef(0);
  const idDaLista = useId();
  const idDaOpcao = (indice) => `${idDaLista}-${indice}`;
  useEffect(() => () => clearTimeout(relogio.current), []);

  function fechar() {
    clearTimeout(relogio.current);
    vez.current += 1;
    setAchados(null);
    setFalha(null);
    setMarcado(-1);
  }

  function digitar(novo) {
    aoDigitar(novo);
    fechar();
    const termo = novo.trim();
    if (termo.length < minimo) return;
    const minha = vez.current;
    relogio.current = setTimeout(async () => {
      const resposta = await chamar(() => buscar(termo));
      if (minha !== vez.current) return;
      setFalha(resposta.ok ? null : "Não foi possível buscar agora.");
      setAchados(resposta[chave] ?? []);
    }, 300);
  }

  function escolher(achado) {
    aoEscolher(achado);
    fechar();
  }

  function teclar(evento) {
    if (!achados) return;
    if (evento.key === "Escape") {
      // So a lista: o mesmo Esc fecharia a janela.
      evento.stopPropagation();
      fechar();
    } else if (evento.key === "ArrowDown" || evento.key === "ArrowUp") {
      evento.preventDefault();
      setMarcado((atual) => Math.max(0, Math.min(achados.length - 1, atual + (evento.key === "ArrowDown" ? 1 : -1))));
    } else if (evento.key === "Enter" && achados[marcado]) {
      evento.preventDefault();
      escolher(achados[marcado]);
    }
  }

  return (
    <span className="relative block">
      <input
        autoComplete="off"
        maxLength={160}
        value={texto}
        onChange={(evento) => digitar(evento.target.value)}
        onKeyDown={teclar}
        onBlur={fechar}
        role="combobox"
        aria-expanded={Boolean(achados)}
        aria-controls={idDaLista}
        aria-autocomplete="list"
        aria-activedescendant={achados?.[marcado] ? idDaOpcao(marcado) : undefined}
        className={CAMPO}
        {...props}
      />
      {achados && !escolhido && (
        // Num campo estreito (o pedido) a lista cresce para a esquerda: o numero do pedido saia cortado.
        <ul id={idDaLista} role="listbox" className="absolute right-0 z-20 mt-1 max-h-60 w-full min-w-72 overflow-y-auto rounded-md border border-borda bg-superficie py-1 text-sm shadow-lg">
          {achados.map((achado, indice) => {
            const { nome, detalhe } = desenhar(achado);
            return (
              <li
                key={achado.id}
                id={idDaOpcao(indice)}
                role="option"
                aria-selected={indice === marcado}
                // mousedown: o clique tira o foco do campo, e o blur fecharia a lista antes dele.
                onMouseDown={(evento) => {
                  evento.preventDefault();
                  escolher(achado);
                }}
                className={`flex cursor-pointer items-baseline justify-between gap-3 px-3 py-2 hover:bg-fundo ${indice === marcado ? "bg-fundo" : ""}`}
              >
                <span className="min-w-16 truncate">{nome}</span>
                {detalhe && <span className="max-w-[70%] shrink-0 truncate text-xs text-suave tabular-nums">{detalhe}</span>}
              </li>
            );
          })}
          {achados.length === 0 && <li className="px-3 py-2 text-suave">{falha ?? vazio}</li>}
        </ul>
      )}
    </span>
  );
}
