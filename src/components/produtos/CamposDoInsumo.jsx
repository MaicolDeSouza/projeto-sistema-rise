"use client";

import { useState } from "react";

import BolhaDeAjuda from "@/components/ui/BolhaDeAjuda";
import { ROTULO_DO_TIPO, TIPOS_DE_INSUMO } from "@/lib/insumos/regras";

const CLASSE_CAMPO = "mt-1 w-full rounded border px-2.5 py-2 text-[15px] font-medium focus:outline-none";
const borda = (erro) => (erro ? "border-red-400" : "border-borda focus:border-acento");

function Erro({ texto }) {
  return texto ? <p className="mt-1 text-[11px] text-red-700">{texto}</p> : null;
}

/**
 * Os campos de insumo do cadastro de Produto (03/12/2026): a chave Insumo, o tipo e os campos do tipo; no produto que
 * NAO e insumo, o Saquinho padrao dele. Devolve celulas soltas, para entrar na grade de duas colunas do formulario.
 *
 * Os campos de um tipo ficam montados e escondidos quando o tipo e outro (padrao do projeto): o servidor zera o que nao
 * e do tipo salvo. O Saquinho sem nenhum saquinho cadastrado nao aparece (e, sem o campo, o Salvar nao mexe nele).
 */
export default function CamposDoInsumo({ inicial, erros = {}, saquinhos = [], caixas = [], impedimentos = [], aoAlterar }) {
  const [ligado, setLigado] = useState(() => inicial?.insumo === true || inicial?.insumo === "on");
  const [tipo, setTipo] = useState(() => String(inicial?.insumoTipo ?? ""));

  // Ja ligado, desligar continua possivel: o impedimento so barra virar insumo.
  const travado = !ligado && impedimentos.length > 0;
  const motivo = impedimentos.join(" ");
  const mostra = (qual) => (ligado && tipo === qual ? "" : "hidden");

  return (
    <>
      <div>
        <span className="flex items-center gap-1 text-sm font-semibold">
          Insumo
          <BolhaDeAjuda variante="inline" texto="Material da operação: não vai para anúncio nem para o Bling." />
        </span>
        <input type="hidden" name="insumo" value={ligado ? "on" : ""} />
        <button
          type="button"
          role="switch"
          aria-checked={ligado}
          aria-label="Insumo"
          disabled={travado}
          title={travado ? motivo : undefined}
          onClick={() => {
            setLigado((atual) => !atual);
            aoAlterar?.();
          }}
          className="mt-2 inline-flex items-center gap-2 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <span className={`relative h-5 w-9 rounded-full transition-colors ${ligado ? "bg-emerald-500" : "bg-slate-300"}`}>
            <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition-[left] ${ligado ? "left-4.5" : "left-0.5"}`} />
          </span>
          <span className={`text-[15px] font-medium ${ligado ? "text-emerald-700" : "text-suave"}`}>{ligado ? "Sim" : "Não"}</span>
        </button>
        {travado && <p className="mt-1 truncate text-[11px] text-suave">{motivo}</p>}
        <Erro texto={erros.insumo} />
      </div>

      <div className={ligado ? "" : "hidden"}>
        <label htmlFor="insumoTipo" className="text-sm font-semibold">
          Tipo de insumo
        </label>
        <select
          id="insumoTipo"
          name="insumoTipo"
          value={tipo}
          onChange={(evento) => setTipo(evento.target.value)}
          className={`${CLASSE_CAMPO} ${borda(erros.insumoTipo)}`}
        >
          <option value="">Escolha</option>
          {TIPOS_DE_INSUMO.map((opcao) => (
            <option key={opcao} value={opcao}>
              {ROTULO_DO_TIPO[opcao]}
            </option>
          ))}
        </select>
        <Erro texto={erros.insumoTipo} />
      </div>

      {saquinhos.length > 0 && (
        <div className={ligado ? "hidden" : ""}>
          <label htmlFor="saquinhoId" className="flex items-center gap-1 text-sm font-semibold">
            Saquinho
            <BolhaDeAjuda variante="inline" texto="O saquinho zip em que este produto é embalado. A janela de etiquetas já abre nele." />
          </label>
          <select id="saquinhoId" name="saquinhoId" defaultValue={String(inicial?.saquinhoId ?? "")} className={`${CLASSE_CAMPO} ${borda(erros.saquinhoId)}`}>
            <option value="">Nenhum</option>
            {saquinhos.map((saquinho) => (
              <option key={saquinho.id} value={saquinho.id}>
                {saquinho.nome}
              </option>
            ))}
          </select>
          <Erro texto={erros.saquinhoId} />
        </div>
      )}

      <div className={mostra("SAQUINHO_ZIP")}>
        <label htmlFor="insumoLarguraCm" className="text-sm font-semibold">
          Largura do saquinho (cm)
        </label>
        <input
          id="insumoLarguraCm"
          name="insumoLarguraCm"
          inputMode="decimal"
          defaultValue={String(inicial?.insumoLarguraCm ?? "").replace(".", ",")}
          className={`${CLASSE_CAMPO} tabular-nums ${borda(erros.insumoLarguraCm)}`}
        />
        <Erro texto={erros.insumoLarguraCm} />
      </div>
      <div className={mostra("SAQUINHO_ZIP")}>
        <label htmlFor="insumoAlturaCm" className="text-sm font-semibold">
          Altura do saquinho (cm)
        </label>
        <input
          id="insumoAlturaCm"
          name="insumoAlturaCm"
          inputMode="decimal"
          defaultValue={String(inicial?.insumoAlturaCm ?? "").replace(".", ",")}
          className={`${CLASSE_CAMPO} tabular-nums ${borda(erros.insumoAlturaCm)}`}
        />
        <Erro texto={erros.insumoAlturaCm} />
      </div>

      <div className={mostra("RIBBON")}>
        <label htmlFor="insumoRendimento" className="flex items-center gap-1 text-sm font-semibold">
          Etiquetas por rolo
          <BolhaDeAjuda variante="inline" texto="Quantas etiquetas um rolo de ribbon imprime. O rolo de 65 m com a etiqueta 50×30 em 2 colunas rende 3.900." />
        </label>
        <input
          id="insumoRendimento"
          name="insumoRendimento"
          inputMode="numeric"
          defaultValue={String(inicial?.insumoRendimento ?? "")}
          className={`${CLASSE_CAMPO} tabular-nums ${borda(erros.insumoRendimento)}`}
        />
        <Erro texto={erros.insumoRendimento} />
      </div>

      <div className={mostra("CAIXA_DE_ENVIO")}>
        <label htmlFor="caixaDeEnvioId" className="text-sm font-semibold">
          Caixa
        </label>
        <select
          id="caixaDeEnvioId"
          name="caixaDeEnvioId"
          defaultValue={String(inicial?.caixaDeEnvioId ?? "")}
          className={`${CLASSE_CAMPO} ${borda(erros.caixaDeEnvioId)}`}
        >
          <option value="">Escolha</option>
          {caixas.map((caixa) => (
            <option key={caixa.id} value={caixa.id} disabled={caixa.ocupada}>
              {caixa.ocupada ? `${caixa.nome} (já tem insumo)` : caixa.nome}
            </option>
          ))}
        </select>
        <Erro texto={erros.caixaDeEnvioId} />
      </div>
    </>
  );
}
