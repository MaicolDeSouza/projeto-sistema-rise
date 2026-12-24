"use client";

import { useEffect, useRef, useState } from "react";
import { MoreVertical } from "lucide-react";

const ITEM = "flex w-full items-center gap-2 px-3 py-2 text-left text-sm transition-colors hover:bg-fundo disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:bg-transparent";

/**
 * Os tres pontinhos no fim de cada linha da lista de Vendas (pedido do dono em 24/12/2026). `itens` = lista de
 * `{ rotulo, icone, aoClicar | href, motivo, perigo }`: com `motivo` o item fica apagado e diz por que (regra 8).
 *
 * O menu e `fixed`, na posicao do botao: a caixa da tabela corta o que passa dela (`overflow`), e o menu da ultima
 * linha sumiria. Fecha ao clicar fora, no Esc e quando a pagina rola.
 */
export default function MenuDaVenda({ rotulo, itens }) {
  const [lugar, setLugar] = useState(null);
  const botao = useRef(null);
  const menu = useRef(null);

  useEffect(() => {
    if (!lugar) return undefined;
    const fechar = () => setLugar(null);
    const fora = (evento) => {
      if (menu.current?.contains(evento.target) || botao.current?.contains(evento.target)) return;
      fechar();
    };
    const tecla = (evento) => evento.key === "Escape" && fechar();
    document.addEventListener("mousedown", fora);
    document.addEventListener("keydown", tecla);
    window.addEventListener("scroll", fechar, true);
    window.addEventListener("resize", fechar);
    return () => {
      document.removeEventListener("mousedown", fora);
      document.removeEventListener("keydown", tecla);
      window.removeEventListener("scroll", fechar, true);
      window.removeEventListener("resize", fechar);
    };
  }, [lugar]);

  function alternar() {
    if (lugar) return setLugar(null);
    const caixa = botao.current.getBoundingClientRect();
    const altura = itens.length * 36 + 10;
    // Abre para baixo; perto do fim da tela, para cima.
    const paraCima = caixa.bottom + altura > window.innerHeight - 8;
    setLugar({ direita: Math.max(8, window.innerWidth - caixa.right), ...(paraCima ? { base: window.innerHeight - caixa.top + 4 } : { topo: caixa.bottom + 4 }) });
  }

  return (
    <>
      <button ref={botao} type="button" onClick={alternar} aria-label={rotulo} aria-haspopup="menu" aria-expanded={Boolean(lugar)} title="Mais ações" className="rounded p-1 text-suave transition-colors hover:bg-borda/60 hover:text-texto">
        <MoreVertical size={16} aria-hidden="true" />
      </button>
      {lugar && (
        <div ref={menu} role="menu" style={{ position: "fixed", right: lugar.direita, top: lugar.topo, bottom: lugar.base }} className="z-40 w-60 rounded-md border border-borda bg-superficie py-1 text-texto shadow-lg">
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
                <a key={item.rotulo} role="menuitem" href={item.href} target="_blank" rel="noopener" onClick={() => (setLugar(null), item.aoClicar?.())} className={classe}>
                  {conteudo}
                </a>
              );
            return (
              <button key={item.rotulo} type="button" role="menuitem" disabled={Boolean(item.motivo)} title={item.motivo ?? item.dica} onClick={() => (setLugar(null), item.aoClicar?.())} className={classe}>
                {conteudo}
              </button>
            );
          })}
        </div>
      )}
    </>
  );
}
