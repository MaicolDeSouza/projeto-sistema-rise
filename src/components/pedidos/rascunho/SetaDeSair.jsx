"use client";

import { ArrowLeft } from "lucide-react";

/** O nome do aviso que a seta manda e o editor da venda ouve (a seta mora no cabecalho, fora do editor). */
export const PEDIDO_DE_SAIDA = "rise:sair-da-venda";

/**
 * A seta de voltar da venda nova e da edicao (pedido do dono em 24/12/2026: "ao pressionar voltar não está pedindo se
 * desejo sair sem salvar"). Nao navega sozinha: avisa o editor, que sai direto quando nada foi digitado e pergunta
 * "Sair sem salvar?" quando foi. No desenho da seta do PageHeader.
 */
export default function SetaDeSair({ rotulo = "Voltar às vendas" }) {
  return (
    <button type="button" onClick={() => window.dispatchEvent(new CustomEvent(PEDIDO_DE_SAIDA))} aria-label={rotulo} title={rotulo} className="-ml-1 rounded p-1 text-suave hover:bg-fundo hover:text-texto">
      <ArrowLeft size={22} />
    </button>
  );
}
