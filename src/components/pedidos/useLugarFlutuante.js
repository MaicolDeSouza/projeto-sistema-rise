"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Uma caixa `fixed` presa a um botao da linha (os tres pontinhos e os popups dos icones de Vendas): a caixa da tabela corta o
 * que passa dela (`overflow`), entao a posicao e a da tela. Abre para baixo e, sem espaco, para cima. Fecha ao clicar fora, no
 * Esc e quando a pagina rola.
 */
export default function useLugarFlutuante(altura) {
  const [lugar, setLugar] = useState(null);
  const botao = useRef(null);
  const caixa = useRef(null);

  useEffect(() => {
    if (!lugar) return undefined;
    // Janela aberta de dentro da caixa (a da nota de retorno): fechar a caixa agora a levaria junto, com o digitado.
    const fechar = () => !caixa.current?.querySelector('[aria-modal="true"]') && setLugar(null);
    const fora = (evento) => {
      if (caixa.current?.contains(evento.target) || botao.current?.contains(evento.target)) return;
      fechar();
    };
    const tecla = (evento) => evento.key === "Escape" && fechar();
    // Rolar DENTRO da caixa nao a fecha.
    const rolou = (evento) => !caixa.current?.contains(evento.target) && fechar();
    document.addEventListener("mousedown", fora);
    document.addEventListener("keydown", tecla);
    window.addEventListener("scroll", rolou, true);
    window.addEventListener("resize", fechar);
    return () => {
      document.removeEventListener("mousedown", fora);
      document.removeEventListener("keydown", tecla);
      window.removeEventListener("scroll", rolou, true);
      window.removeEventListener("resize", fechar);
    };
  }, [lugar]);

  function abrir() {
    const { top, right, bottom } = botao.current.getBoundingClientRect();
    const abaixo = window.innerHeight - bottom - 12;
    const paraCima = altura > abaixo && top - 12 > abaixo;
    setLugar({ position: "fixed", right: Math.max(8, window.innerWidth - right), maxHeight: paraCima ? top - 12 : abaixo, ...(paraCima ? { bottom: window.innerHeight - top + 4 } : { top: bottom + 4 }) });
  }

  return { lugar, abrir, fechar: () => setLugar(null), botao, caixa };
}
