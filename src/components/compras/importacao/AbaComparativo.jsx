"use client";

import { AlertTriangle, FileSpreadsheet, FileText } from "lucide-react";

import BolhaDeAjuda from "@/components/ui/BolhaDeAjuda";
import { emDinheiro } from "@/lib/dinheiro";
import { emMultiplicador, menorPorRegime, REGIMES } from "@/lib/importacao/comparativo";
import { NOME_DO_CENARIO } from "@/lib/importacao/formulario";

const TIPOS = ["AEREO", "MARITIMO", "COURIER"];
const botaoDeIcone = "inline-flex items-center gap-1.5 rounded-md border border-borda px-2.5 py-1.5 text-sm hover:bg-fundo disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent";

function Exportar({ estudoId, alterado }) {
  const motivo = "Salve antes de exportar.";
  const botoes = [
    { caminho: "pdf", rotulo: "PDF", Icone: FileText },
    { caminho: "excel", rotulo: "Excel", Icone: FileSpreadsheet },
  ];
  return (
    <div className="flex items-center gap-2">
      {botoes.map(({ caminho, rotulo, Icone }) =>
        alterado ? (
          <button key={caminho} type="button" disabled title={motivo} className={botaoDeIcone}>
            <Icone size={15} aria-hidden="true" /> {rotulo}
          </button>
        ) : (
          <a key={caminho} href={`/compras/importacao/${estudoId}/${caminho}`} target={caminho === "pdf" ? "_blank" : undefined} rel="noreferrer" className={botaoDeIcone}>
            <Icone size={15} aria-hidden="true" /> {rotulo}
          </a>
        ),
      )}
    </div>
  );
}

/**
 * Comparativo dos cenarios ligados. Nesta tela o operador precisa ver primeiro qual cenario sai mais barato em cada
 * regime; a acao principal do estudo continua sendo Salvar (PDF e Excel sao secundarios). Usa os resultados AO VIVO do
 * editor, os mesmos das abas dos cenarios, para nunca divergir antes de salvar.
 * @param {{ [tipo: string]: { resultado?: object, erro?: string } }} calculos
 * @param {Array<{ chave: string, descricao: string, quantidade: string }>} itens o formulario dos itens (nome e quantidade)
 */
export default function AbaComparativo({ estudoId, calculos, itens, regime, aoMudarRegime, alterado }) {
  const ligados = TIPOS.filter((tipo) => calculos[tipo]);
  const resultados = ligados.map((tipo) => calculos[tipo].resultado).filter(Boolean);
  const menores = menorPorRegime(resultados);
  const comErro = ligados.filter((tipo) => calculos[tipo].erro);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 text-sm font-medium">
          Comparativo
          <BolhaDeAjuda variante="inline" texto="Cada linha é um cenário ligado. O menor total de cada regime fica em verde. Os cenários desligados não entram." />
        </div>
        <Exportar estudoId={estudoId} alterado={alterado} />
      </div>

      {comErro.map((tipo) => (
        <p key={tipo} role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {NOME_DO_CENARIO[tipo]}: {calculos[tipo].erro}
        </p>
      ))}

      {ligados.length === 0 ? (
        <p className="rounded-md border border-borda bg-fundo px-3 py-3 text-sm text-suave">Nenhum cenário ligado.</p>
      ) : (
        <>
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-borda text-xs uppercase tracking-wide text-suave">
                <th className="py-2 text-left font-medium">Cenário</th>
                {REGIMES.map(([chave, rotulo]) => (
                  <th key={chave} colSpan={2} className="py-2 text-center font-medium">
                    {rotulo}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {resultados.map((r) => (
                <tr key={r.tipo} className="border-b border-borda/60">
                  <td className="py-2 font-medium">{NOME_DO_CENARIO[r.tipo]}</td>
                  {REGIMES.map(([chave]) => {
                    const menor = menores[chave] === r.tipo;
                    return [
                      <td key={`${chave}t`} className={`py-2 text-right tabular-nums ${menor ? "bg-emerald-50 font-semibold text-emerald-700" : ""}`}>
                        {emDinheiro(r.totais[chave])}
                      </td>,
                      <td key={`${chave}m`} className={`py-2 pr-3 text-right tabular-nums ${menor ? "bg-emerald-50 text-emerald-700" : "text-suave"}`}>
                        {emMultiplicador(r.multiplicador[chave])}
                      </td>,
                    ];
                  })}
                </tr>
              ))}
            </tbody>
          </table>

          {resultados.some((r) => r.avisos.length > 0) && (
            <ul className="space-y-1.5">
              {resultados.flatMap((r) =>
                r.avisos.map((aviso) => (
                  <li key={`${r.tipo}-${aviso.codigo}`} className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
                    <AlertTriangle size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
                    <span>
                      <strong className="font-medium">{NOME_DO_CENARIO[r.tipo]}:</strong> {aviso.texto}
                    </span>
                  </li>
                )),
              )}
            </ul>
          )}

          <div>
            <div className="mb-2 flex flex-wrap items-center gap-3">
              <span className="text-sm font-medium">Custo por peça</span>
              <div role="group" aria-label="Regime do custo por peça" className="inline-flex overflow-hidden rounded-md border border-borda text-sm">
                {REGIMES.map(([chave, rotulo]) => (
                  <button
                    key={chave}
                    type="button"
                    aria-pressed={regime === chave}
                    onClick={() => aoMudarRegime(chave)}
                    className={`px-3 py-1.5 transition-colors ${regime === chave ? "bg-acento text-white" : "hover:bg-fundo"}`}
                  >
                    {rotulo}
                  </button>
                ))}
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-borda text-xs uppercase tracking-wide text-suave">
                    <th className="w-10 py-2 text-left font-medium">#</th>
                    <th className="py-2 text-left font-medium">Item</th>
                    <th className="py-2 text-right font-medium">Qtde</th>
                    {resultados.map((r) => (
                      <th key={r.tipo} className="py-2 pl-3 text-right font-medium">
                        {NOME_DO_CENARIO[r.tipo]}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {itens.map((item, n) => (
                    <tr key={item.chave} className="border-b border-borda/60">
                      <td className="py-1.5 text-suave tabular-nums">{n + 1}</td>
                      <td className="max-w-0 truncate py-1.5 pr-3" title={item.descricao}>
                        {item.descricao || "—"}
                      </td>
                      <td className="py-1.5 text-right tabular-nums">{item.quantidade}</td>
                      {resultados.map((r) => {
                        const linha = r.itens.find((i) => i.id === item.chave);
                        const valor = linha?.unitario[regime];
                        return (
                          <td key={r.tipo} className="py-1.5 pl-3 text-right tabular-nums">
                            {valor === null || valor === undefined ? "—" : emDinheiro(valor)}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
