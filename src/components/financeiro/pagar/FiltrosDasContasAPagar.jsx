"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";

import CampoBusca from "@/components/ui/CampoBusca";
import useFiltroNaUrl from "@/components/ui/useFiltroNaUrl";
import { ORIGEM_PADRAO, ORIGENS_DA_LISTA, SITUACAO_PADRAO, SITUACOES_DA_LISTA } from "@/lib/financeiro/pagar/lista";

const CAMPO = "rounded border border-borda bg-superficie px-2 py-1.5 text-sm text-texto focus:border-acento focus:outline-none";

// Digitando 2026 o navegador ja entrega "0002-12-18" no primeiro numero do ano: so a data inteira vira filtro.
const dataInteira = (texto) => texto === "" || /^20\d{2}-/.test(texto);

function CampoDeData({ parametro, inicial, rotulo, ...limites }) {
  const { texto, mudar, desfazer } = useFiltroNaUrl({ parametro, inicial, espera: 500, vale: dataInteira, scroll: false });
  return (
    <input
      type="date"
      aria-label={rotulo}
      value={texto}
      onChange={(evento) => mudar(evento.target.value)}
      onBlur={() => !dataInteira(texto) && desfazer()}
      className={`${CAMPO} tabular-nums`}
      {...limites}
    />
  );
}

/** Os filtros da lista, todos na URL (sobrevivem a recarga e vao num link). Cada mudanca volta a pagina 1. */
export default function FiltrosDasContasAPagar({ origem, situacao, busca, de, ate, navegacao }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  function mudar(nome, valor, padrao) {
    const params = new URLSearchParams(searchParams);
    if (valor !== padrao) params.set(nome, valor);
    else params.delete(nome);
    params.delete("pagina");
    const texto = params.toString();
    router.push(texto ? `${pathname}?${texto}` : pathname, { scroll: false });
  }

  return (
    <div className="mb-3 space-y-2.5">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
        <div role="group" data-tour="origens" aria-label="De onde vem a conta" className="flex flex-wrap items-center gap-1.5">
          {Object.entries(ORIGENS_DA_LISTA).map(([chave, { rotulo }]) => (
            <button
              key={chave}
              type="button"
              aria-pressed={origem === chave}
              onClick={() => mudar("origem", chave, ORIGEM_PADRAO)}
              className={`rounded-full border px-3 py-1.5 text-sm font-medium transition-colors ${origem === chave ? "border-acento bg-acento/10 text-acento" : "border-borda text-suave hover:text-texto"}`}
            >
              {rotulo}
            </button>
          ))}
        </div>
        <label data-tour="situacao" className="flex items-center gap-2 text-sm text-suave sm:ml-auto">
          Situação
          <select value={situacao} onChange={(evento) => mudar("situacao", evento.target.value, SITUACAO_PADRAO)} className={CAMPO}>
            {Object.entries(SITUACOES_DA_LISTA).map(([chave, rotulo]) => (
              <option key={chave} value={chave}>
                {rotulo}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
        <div data-tour="busca" className="w-full sm:w-80">
          <CampoBusca parametro="busca" valorInicial={busca} rotulo="Buscar nome, pedido ou nº da conta" className="" />
        </div>
        <div role="group" data-tour="periodo" aria-label="Período do vencimento" className="flex flex-wrap items-center gap-1.5 text-sm text-suave">
          <span>Vencimento de</span>
          <CampoDeData parametro="de" inicial={de} rotulo="Vencimento de" max={ate || undefined} />
          <span>até</span>
          <CampoDeData parametro="ate" inicial={ate} rotulo="Vencimento até" min={de || undefined} />
        </div>
        {navegacao}
      </div>
    </div>
  );
}
