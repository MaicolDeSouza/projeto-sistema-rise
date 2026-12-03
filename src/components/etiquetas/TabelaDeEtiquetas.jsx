"use client";

import { useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import JanelaEtiquetas from "@/components/etiquetas/JanelaEtiquetas";
import CabecalhoOrdenavel, { parametrosDaOrdenacao } from "@/components/ui/CabecalhoOrdenavel";

/**
 * Os produtos com estoque e quantas pecas ja tem etiqueta. Clicar na linha abre a janela de impressao; fechar a janela relê a
 * lista (a coluna "Com etiqueta" muda depois de imprimir).
 */
export default function TabelaDeEtiquetas({ linhas, ordenar, direcao, podeEditar }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [aberto, setAberto] = useState(null);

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
              {coluna("sku", "Código")}
              {coluna("nome", "Nome")}
              {coluna("localizacao", "Localização")}
              {coluna("estoque", "Estoque", "text-right")}
              {coluna("comEtiqueta", "Com etiqueta", "text-right")}
            </tr>
          </thead>
          <tbody className="divide-y divide-borda">
            {linhas.length === 0 && (
              <tr>
                <td colSpan={5} className="px-3 py-6 text-center text-suave">
                  Nenhum produto com estoque.
                </td>
              </tr>
            )}
            {linhas.map((linha) => {
              const falta = linha.estoque - linha.comEtiqueta;
              return (
                <tr
                  key={linha.id}
                  onClick={() => setAberto(linha.id)}
                  className="cursor-pointer hover:bg-fundo"
                  title="Abrir as etiquetas deste produto"
                >
                  <td className="whitespace-nowrap px-3 py-2 font-mono text-xs">
                    <button type="button" onClick={() => setAberto(linha.id)} className="font-semibold text-acento hover:underline">
                      {linha.sku}
                    </button>
                  </td>
                  <td className="max-w-md truncate px-3 py-2">{linha.nome}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-suave">{linha.localizacao || "—"}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{linha.estoque}</td>
                  <td className={`px-3 py-2 text-right tabular-nums ${linha.comEtiqueta === 0 ? "text-suave" : falta > 0 ? "text-amber-700" : "text-emerald-700"}`}>
                    {linha.comEtiqueta}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {aberto && (
        <JanelaEtiquetas
          produtoId={aberto}
          podeEditar={podeEditar}
          aoFechar={() => {
            setAberto(null);
            router.refresh();
          }}
        />
      )}
    </>
  );
}
