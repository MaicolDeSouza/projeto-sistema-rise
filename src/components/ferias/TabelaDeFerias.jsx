"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import CabecalhoOrdenavel, { parametrosDaOrdenacao } from "@/components/ui/CabecalhoOrdenavel";
import FotoComLupa from "@/components/ui/FotoComLupa";

const SITUACOES = {
  comPrazo: ["bg-emerald-500", "Com prazo"],
  semPrazo: ["bg-slate-300", "Sem prazo"],
  bloqueado: ["bg-emerald-500", "Bloqueado"],
  jaEra: ["bg-slate-300", "Já era sob consulta"],
  liberado: ["bg-slate-300", "Liberado"],
  falhou: ["bg-red-500", "Falhou"],
};

const quando = (data) => (data ? new Date(data).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "");
const dias = (n) => (n == null ? "" : `${n} ${n === 1 ? "dia" : "dias"}`);

/** O que as ferias aplicaram em cada anuncio (Mercado Livre) ou produto (Loja Integrada). `canal`: "ml" | "li". */
export default function TabelaDeFerias({ linhas, canal, ordenar, direcao, comFiltro }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const doML = canal === "ml";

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
    <div className="overflow-x-auto rounded-lg border border-borda bg-superficie">
      <table className="w-full text-sm">
        <thead className="bg-fundo text-left text-xs text-suave">
          <tr>
            <th className="w-16 px-3 py-2.5" aria-label="Foto" />
            {coluna("titulo", doML ? "Anúncio" : "Produto", "w-full")}
            {coluna("sku", "Código", "whitespace-nowrap")}
            {doML && coluna("prazoAplicado", "Prazo aplicado", "whitespace-nowrap text-right")}
            {doML && coluna("prazoOriginal", "Prazo de antes", "whitespace-nowrap text-right")}
            {coluna("conferidoEm", "Conferido em", "whitespace-nowrap")}
            <th className="whitespace-nowrap px-3 py-2.5 font-medium uppercase">Situação</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-borda">
          {linhas.length === 0 && (
            <tr>
              <td colSpan={doML ? 7 : 5} className="px-3 py-6 text-center text-suave">
                {comFiltro ? "Nada com estes filtros." : "Nada aplicado neste canal."}
              </td>
            </tr>
          )}
          {linhas.map((linha) => {
            const [cor, texto] = SITUACOES[linha.situacao] ?? SITUACOES.semPrazo;
            return (
              <tr key={linha.id} className="hover:bg-fundo/60">
                <td className="px-3 py-2">
                  {linha.foto ? <FotoComLupa src={linha.foto} alt={linha.titulo} /> : <span className="block h-11 w-11 rounded border border-dashed border-borda" />}
                </td>
                <td className="max-w-0 px-3 py-2">
                  {linha.produtoId ? (
                    <Link href={`/produtos/${linha.produtoId}`} target="_blank" rel="noopener noreferrer" className="block truncate font-medium hover:text-acento" title={linha.titulo}>
                      {linha.titulo}
                    </Link>
                  ) : (
                    <span className="block truncate font-medium" title={linha.titulo}>
                      {linha.titulo}
                    </span>
                  )}
                  {doML && <span className="block truncate font-mono text-xs text-suave">{linha.id}</span>}
                </td>
                <td className="whitespace-nowrap px-3 py-2 font-mono text-xs">{linha.sku}</td>
                {doML && <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{dias(linha.prazoAplicado)}</td>}
                {doML && <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-suave">{dias(linha.prazoOriginal)}</td>}
                <td className="whitespace-nowrap px-3 py-2 tabular-nums text-suave">{quando(linha.conferidoEm)}</td>
                <td className="px-3 py-2">
                  <span className="flex items-center gap-2 whitespace-nowrap" title={linha.erro ?? undefined}>
                    <span className={`h-2 w-2 shrink-0 rounded-full ${cor}`} aria-hidden="true" />
                    <span className={linha.erro ? "font-medium text-red-700" : undefined}>{texto}</span>
                  </span>
                  {linha.erro && (
                    <span className="block max-w-64 truncate text-xs text-red-700" title={linha.erro}>
                      {linha.erro}
                    </span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
