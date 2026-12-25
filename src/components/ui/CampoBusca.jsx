"use client";

import { Search, X } from "lucide-react";

import useFiltroNaUrl from "./useFiltroNaUrl";

/**
 * Campo de busca com termo na URL.
 *
 * Nasceu na tela de Produtos e subiu para ca quando Mercados precisou do mesmo
 * comportamento: era generico exceto pelo texto do rotulo, e duas copias ja
 * nascem podendo divergir no tempo de espera ou no nome do parametro.
 *
 * O termo vive na URL, e nao em estado local, para sobreviver a recarga e poder
 * ser compartilhado como link.
 */
export default function CampoBusca({
  valorInicial = "",
  rotulo = "Buscar",
  parametro = "q",
  className = "mb-4 max-w-sm",
}) {
  // Espera a digitacao parar antes de consultar: sem isso, cada tecla dispara uma navegacao e uma consulta ao banco.
  const { texto: termo, mudar: setTermo } = useFiltroNaUrl({ parametro, inicial: valorInicial });

  return (
    <div className={`relative ${className}`}>
      <Search
        size={15}
        className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-suave"
      />
      <input
        type="search"
        value={termo}
        onChange={(evento) => setTermo(evento.target.value)}
        placeholder={rotulo}
        aria-label={rotulo}
        className="w-full rounded border border-borda bg-superficie py-2 pr-8 pl-8 text-sm focus:border-acento focus:outline-none"
      />
      {termo && (
        <button
          type="button"
          onClick={() => setTermo("")}
          aria-label="Limpar busca"
          className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-0.5 text-suave hover:text-texto"
        >
          <X size={14} />
        </button>
      )}
    </div>
  );
}
