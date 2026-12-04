"use client";

import { useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Mail } from "lucide-react";

import JanelaCampanha from "@/components/promocoes/JanelaCampanha";
import { diaDaPromocao } from "@/components/promocoes/datas";
import CabecalhoOrdenavel, { parametrosDaOrdenacao } from "@/components/ui/CabecalhoOrdenavel";

const numero = new Intl.NumberFormat("pt-BR");
// Os nomes que o ML da aos tipos de campanha; o que nao esta aqui aparece como o ML o escreve.
const ROTULO_DO_TIPO = {
  DEAL: "Campanha tradicional",
  SMART: "Campanha automática",
  SELLER_CAMPAIGN: "Campanha do vendedor",
  MARKETPLACE_CAMPAIGN: "Campanha do ML",
  LIGHTNING: "Oferta relâmpago",
  DOD: "Oferta do dia",
};

/** "dd/mm a dd/mm" (o ML guarda o instante exato; a tela mostra o dia de Sao Paulo). */
function periodo(campanha) {
  if (!campanha.fim) return campanha.inicio ? `desde ${diaDaPromocao(campanha.inicio)}` : "—";
  return campanha.inicio ? `${diaDaPromocao(campanha.inicio)} a ${diaDaPromocao(campanha.fim)}` : `até ${diaDaPromocao(campanha.fim)}`;
}

/**
 * A aba "Campanhas do ML" da Central. Linha-guia: o operador ve primeiro quais convites do ML ainda valem e quantos
 * anuncios do Rise cabem em cada um; a acao da linha e Abrir (a janela entra em lote com os que dao lucro).
 */
export default function AbaCampanhasML({ linhas, ordenar, direcao, podeEditar }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [aberta, setAberta] = useState(null);

  const coluna = (campo, rotulo, className = "") => (
    <CabecalhoOrdenavel
      campo={campo}
      rotulo={rotulo}
      ordenar={ordenar}
      direcao={direcao}
      className={className}
      aoClicar={(escolhida) => router.push(`${pathname}?${parametrosDaOrdenacao(searchParams, escolhida, ordenar, direcao)}`)}
    />
  );

  return (
    <>
      <div className="overflow-x-auto rounded-lg border border-borda bg-superficie">
        <table className="w-full text-sm">
          <thead className="bg-fundo text-left text-xs text-suave">
            <tr>
              {coluna("nome", "Campanha", "w-full")}
              {coluna("tipo", "Tipo", "whitespace-nowrap")}
              {coluna("periodo", "Período", "whitespace-nowrap")}
              {coluna("candidatos", "Anúncios do Rise", "whitespace-nowrap text-right")}
              <th className="px-3 py-2.5" aria-label="Ação" />
            </tr>
          </thead>
          <tbody className="divide-y divide-borda">
            {linhas.length === 0 && (
              <tr>
                <td colSpan={5} className="px-3 py-6 text-center text-suave">
                  Nenhum convite de campanha aberto para os anúncios do Rise.
                </td>
              </tr>
            )}
            {linhas.map((campanha) => (
              <tr key={campanha.id} className="hover:bg-fundo/60">
                <td className="max-w-0 px-3 py-2">
                  <span className="flex items-center gap-1.5 truncate font-medium" title={campanha.nome}>
                    <Mail size={14} className="shrink-0 text-sky-800" aria-hidden="true" />
                    {campanha.nome}
                  </span>
                </td>
                <td className="whitespace-nowrap px-3 py-2" title={campanha.tipo}>
                  {ROTULO_DO_TIPO[campanha.tipo] ?? campanha.tipo}
                </td>
                <td className="whitespace-nowrap px-3 py-2 tabular-nums">{periodo(campanha)}</td>
                <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{numero.format(campanha.candidatos)}</td>
                <td className="whitespace-nowrap px-3 py-2 text-right">
                  <button
                    type="button"
                    disabled={!podeEditar}
                    title={!podeEditar ? "Sem permissão para entrar em campanha." : undefined}
                    onClick={() => setAberta(campanha)}
                    className="rounded-md border border-acento/40 px-2.5 py-1 text-sm font-medium text-acento hover:bg-acento hover:text-white disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent disabled:hover:text-acento"
                  >
                    Abrir
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {aberta && (
        <JanelaCampanha
          campanha={aberta}
          aoFechar={(mudou) => {
            setAberta(null);
            if (mudou) router.refresh();
          }}
        />
      )}
    </>
  );
}
