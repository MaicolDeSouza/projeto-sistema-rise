"use client";

import { useState } from "react";

/**
 * O ultimo cartao da venda (pedido do dono em 24/12/2026: "o último card deve ter aba Observações internas, anexos e
 * garantia"): tres abas, a de Observacoes internas aberta primeiro. As tres ficam MONTADAS e so escondidas, para o
 * digitado numa nao se perder ao olhar a outra. O cartao "Observações para a separação" saiu com este.
 */
export default function AbasDoFimDaVenda({ observacoes, anexos, quantosAnexos = 0, garantia }) {
  const [aba, setAba] = useState("observacoes");
  // `anexos` pode ser uma funcao que recebe o "contar": a lista avisa quantos sao a cada anexo posto ou excluido.
  const [quantos, setQuantos] = useState(quantosAnexos);
  const abas = [
    { id: "observacoes", rotulo: "Observações internas", conteudo: observacoes },
    { id: "anexos", rotulo: `Anexos (${quantos})`, conteudo: typeof anexos === "function" ? anexos(setQuantos) : anexos },
    { id: "garantia", rotulo: "Garantia", conteudo: garantia },
  ];
  return (
    <section aria-label="Observações internas, anexos e garantia" className="rounded-lg border border-borda bg-superficie lg:col-span-2">
      <div role="tablist" aria-label="Observações internas, anexos e garantia" className="flex gap-1 rounded-t-lg border-b border-borda bg-fundo/70 px-2">
        {abas.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            id={`aba-do-fim-${item.id}`}
            aria-selected={aba === item.id}
            aria-controls={`painel-do-fim-${item.id}`}
            onClick={() => setAba(item.id)}
            className={`-mb-px border-b-2 px-3 py-2.5 text-sm whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-acento focus-visible:outline-none focus-visible:ring-inset ${
              aba === item.id ? "border-acento font-semibold text-texto" : "border-transparent text-suave hover:text-texto"
            }`}
          >
            {item.rotulo}
          </button>
        ))}
      </div>
      {abas.map((item) => (
        <div key={item.id} role="tabpanel" id={`painel-do-fim-${item.id}`} aria-labelledby={`aba-do-fim-${item.id}`} hidden={aba !== item.id} className="p-4">
          {item.conteudo}
        </div>
      ))}
    </section>
  );
}
