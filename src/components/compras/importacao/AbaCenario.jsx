"use client";

import { cloneElement, useId, useState } from "react";
import { AlertTriangle, Plus, Trash2 } from "lucide-react";

import BolhaDeAjuda from "@/components/ui/BolhaDeAjuda";
import { emDinheiro } from "@/lib/dinheiro";
import { despesaParaFormulario, NOME_DO_CENARIO } from "@/lib/importacao/formulario";
import { DIVISOR_PADRAO } from "@/lib/importacao/calculo";
import { JanelaAplicarModelo, JanelaSalvarModelo } from "./JanelasDeModelo";

const REGIMES = [
  ["simples", "Simples Nacional"],
  ["presumido", "Lucro Presumido"],
  ["real", "Lucro Real"],
];
const ONDE_ENTRA = [
  ["FRETE", "Frete"],
  ["BASE_ICMS", "Base do ICMS"],
  ["OUTRAS", "Outras"],
];
const campo = "w-full rounded-md border border-borda bg-fundo px-2.5 py-1.5 text-sm outline-none focus:border-acento disabled:opacity-60";
const multiplicador = (valor) => (valor === null ? "—" : `×${Number(valor).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const numeroCurto = (n) => Number(n).toLocaleString("pt-BR", { maximumFractionDigits: 3 });

// A bolha fica FORA do <label> (ligado ao campo por htmlFor): dentro dele, clicar no rotulo acionava a bolha em vez de focar o campo.
function Campo({ rotulo, ajuda, children, className = "" }) {
  const id = useId();
  return (
    <div className={`text-sm ${className}`}>
      <div className="mb-1 flex items-center gap-1.5">
        <label htmlFor={id} className="font-medium">
          {rotulo}
        </label>
        {ajuda && <BolhaDeAjuda variante="inline" texto={ajuda} />}
      </div>
      {cloneElement(children, { id })}
    </div>
  );
}

/**
 * Um cenário (aéreo, marítimo ou courier: o mesmo componente). À esquerda o que se digita; à direita, ao vivo, o peso
 * cobrado e o custo final nos três regimes. O resultado vem pronto do editor (`calculo`: { resultado } ou { erro }, ou
 * nada com o cenário desligado).
 */
export default function AbaCenario({ cenario, mudar, calculo, modelos, aoMudarModelos, podeExcluirModelo }) {
  const { tipo } = cenario;
  const maritimo = tipo === "MARITIMO";
  const courier = tipo === "COURIER";
  const [janela, setJanela] = useState(null);

  const mudarDespesa = (chave, parcial) => mudar({ despesas: cenario.despesas.map((d) => (d.chave === chave ? { ...d, ...parcial } : d)) });
  const resultado = calculo?.resultado;

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
      <div>
        <label className="mb-4 inline-flex items-center gap-2 text-sm font-medium">
          <input type="checkbox" checked={cenario.ativo} onChange={(e) => mudar({ ativo: e.target.checked })} />
          Cenário ligado
        </label>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Campo rotulo="Peso bruto (kg)">
            <input value={cenario.pesoBrutoKg} onChange={(e) => mudar({ pesoBrutoKg: e.target.value })} inputMode="decimal" className={`${campo} text-right tabular-nums`} />
          </Campo>
          <Campo rotulo="Volume (m³)">
            <input value={cenario.volumeM3} onChange={(e) => mudar({ volumeM3: e.target.value })} inputMode="decimal" className={`${campo} text-right tabular-nums`} />
          </Campo>
          {!maritimo && (
            <Campo rotulo="Divisor" ajuda={`Peso volumétrico = m³ × divisor. Cobra-se o maior entre o peso bruto e o volumétrico. Padrão do ${NOME_DO_CENARIO[tipo]}: ${DIVISOR_PADRAO[tipo]}.`}>
              <input value={cenario.divisor} onChange={(e) => mudar({ divisor: e.target.value })} inputMode="numeric" placeholder={String(DIVISOR_PADRAO[tipo])} className={`${campo} text-right tabular-nums`} />
            </Campo>
          )}
          <Campo rotulo={maritimo ? "Tarifa (US$/m³)" : "Tarifa (US$/kg)"} ajuda={maritimo ? "Cobra-se o maior entre o volume em m³ e o peso em toneladas (1 m³ = 1 t)." : undefined}>
            <input value={cenario.tarifaUsd} onChange={(e) => mudar({ tarifaUsd: e.target.value })} inputMode="decimal" className={`${campo} text-right tabular-nums`} />
          </Campo>
          <Campo rotulo="Seguro (US$)">
            <input value={cenario.seguroUsd} onChange={(e) => mudar({ seguroUsd: e.target.value })} inputMode="decimal" className={`${campo} text-right tabular-nums`} />
          </Campo>
          <Campo rotulo="IOF (%)" ajuda="Incide sobre o frete, como na planilha da CBW. Marque a opção ao lado para incluir também a mercadoria.">
            <input value={cenario.iofPercentual} onChange={(e) => mudar({ iofPercentual: e.target.value })} inputMode="decimal" className={`${campo} text-right tabular-nums`} />
          </Campo>
          {courier && (
            <Campo rotulo="ICMS da remessa (%)" ajuda="Alíquota única do ICMS na remessa simplificada. O imposto de importação do courier é de 60%.">
              <input value={cenario.icmsRemessa} onChange={(e) => mudar({ icmsRemessa: e.target.value })} inputMode="decimal" className={`${campo} text-right tabular-nums`} />
            </Campo>
          )}
        </div>
        <label className="mt-2 inline-flex items-center gap-2 text-sm">
          <input type="checkbox" checked={cenario.iofSobreMercadoria} onChange={(e) => mudar({ iofSobreMercadoria: e.target.checked })} />
          IOF também sobre a mercadoria
        </label>

        <div className="mt-5 flex flex-wrap items-center gap-2">
          <h3 className="mr-auto flex items-center gap-1.5 text-sm font-semibold">
            Despesas
            <BolhaDeAjuda
              variante="inline"
              texto={
                <>
                  <span className="block">Frete: soma ao frete e paga imposto.</span>
                  <span className="block">Base do ICMS: entra só na base do ICMS{courier ? " (no courier conta como custo)" : ""}.</span>
                  <span className="block">Outras: custo do estudo, sem imposto.</span>
                </>
              }
            />
          </h3>
          <button
            type="button"
            onClick={() => setJanela("aplicar")}
            disabled={modelos.length === 0}
            title={modelos.length === 0 ? "Nenhum modelo salvo para este cenário" : undefined}
            className="rounded-md border border-borda px-2.5 py-1 text-sm hover:bg-fundo disabled:opacity-50"
          >
            Aplicar modelo
          </button>
          <button
            type="button"
            onClick={() => setJanela("salvar")}
            disabled={cenario.despesas.length === 0}
            title={cenario.despesas.length === 0 ? "Sem despesas para salvar" : undefined}
            className="rounded-md border border-borda px-2.5 py-1 text-sm hover:bg-fundo disabled:opacity-50"
          >
            Salvar como modelo
          </button>
        </div>

        <ul className="mt-2 space-y-1.5">
          {cenario.despesas.map((d) => (
            <li key={d.chave} className="grid grid-cols-[minmax(0,1fr)_4.5rem_6.5rem_8rem_2rem] items-center gap-1.5">
              <input value={d.nome} onChange={(e) => mudarDespesa(d.chave, { nome: e.target.value })} aria-label="Nome da despesa" placeholder="Nome" className={campo} />
              <select value={d.moeda} onChange={(e) => mudarDespesa(d.chave, { moeda: e.target.value })} aria-label="Moeda" className={campo}>
                <option value="USD">US$</option>
                <option value="BRL">R$</option>
              </select>
              <input value={d.valor} onChange={(e) => mudarDespesa(d.chave, { valor: e.target.value })} aria-label="Valor da despesa" inputMode="decimal" className={`${campo} text-right tabular-nums`} />
              <select value={d.entra} onChange={(e) => mudarDespesa(d.chave, { entra: e.target.value })} aria-label="Onde a despesa entra" className={campo}>
                {ONDE_ENTRA.map(([valor, rotulo]) => (
                  <option key={valor} value={valor}>
                    {rotulo}
                  </option>
                ))}
              </select>
              <button type="button" onClick={() => mudar({ despesas: cenario.despesas.filter((x) => x.chave !== d.chave) })} aria-label="Remover a despesa" title="Remover a despesa" className="rounded p-1 text-suave hover:bg-fundo hover:text-red-600">
                <Trash2 size={15} />
              </button>
            </li>
          ))}
        </ul>
        <button type="button" onClick={() => mudar({ despesas: [...cenario.despesas, despesaParaFormulario({})] })} className="mt-2 inline-flex items-center gap-1.5 rounded-md border border-borda px-2.5 py-1 text-sm hover:bg-fundo">
          <Plus size={14} aria-hidden="true" /> Adicionar despesa
        </button>
      </div>

      <div>
        {!cenario.ativo && <p className="rounded-md border border-borda bg-fundo px-3 py-3 text-sm text-suave">Cenário desligado: não entra na comparação.</p>}
        {calculo?.erro && (
          <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
            {calculo.erro}
          </p>
        )}
        {resultado && (
          <div>
            <p className="mb-3 text-sm">
              <span className="text-suave">{maritimo ? "Cobrado (W/M):" : "Peso cobrado:"}</span>{" "}
              <span className="font-semibold tabular-nums">
                {numeroCurto(resultado.cobrado.quantidade)} {maritimo ? "m³" : "kg"}
              </span>
              {maritimo && <span className="text-suave"> {resultado.cobrado.porVolume ? "(pelo volume)" : "(pelo peso)"}</span>}
            </p>
            {resultado.avisos.length > 0 && (
              <ul className="mb-3 space-y-1.5">
                {resultado.avisos.map((aviso) => (
                  <li key={aviso.codigo} className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
                    <AlertTriangle size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
                    {aviso.texto}
                  </li>
                ))}
              </ul>
            )}
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-borda text-left text-xs uppercase tracking-wide text-suave">
                  <th className="py-2 font-medium">Regime</th>
                  <th className="py-2 text-right font-medium">Total</th>
                  <th className="py-2 text-right font-medium">Multiplicador</th>
                </tr>
              </thead>
              <tbody>
                {REGIMES.map(([chave, rotulo]) => (
                  <tr key={chave} className="border-b border-borda/60">
                    <td className="py-2">{rotulo}</td>
                    <td className="py-2 text-right text-base font-semibold tabular-nums">{emDinheiro(resultado.totais[chave])}</td>
                    <td className="py-2 text-right tabular-nums">{multiplicador(resultado.multiplicador[chave])}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-2 text-xs text-suave">Mercadoria {emDinheiro(resultado.totais.mercadoria)}</p>
          </div>
        )}
      </div>

      {janela === "aplicar" && (
        <JanelaAplicarModelo
          tipo={tipo}
          modelos={modelos}
          podeExcluir={podeExcluirModelo}
          aoAplicar={(modelo) => {
            mudar({ despesas: (modelo.despesas ?? []).map(despesaParaFormulario) });
            setJanela(null);
          }}
          aoExcluido={(id) => aoMudarModelos((atuais) => atuais.filter((m) => m.id !== id))}
          aoFechar={() => setJanela(null)}
        />
      )}
      {janela === "salvar" && (
        <JanelaSalvarModelo
          tipo={tipo}
          despesas={cenario.despesas}
          modelos={modelos}
          aoSalvo={(salvo) => {
            aoMudarModelos((atuais) => [...atuais.filter((m) => m.id !== salvo.id), salvo]);
            setJanela(null);
          }}
          aoFechar={() => setJanela(null)}
        />
      )}
    </div>
  );
}
