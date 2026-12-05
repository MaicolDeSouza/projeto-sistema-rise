"use client";

import { useState } from "react";
import { Package } from "lucide-react";

import { pesoDoPacote } from "@/lib/frete/regras";

/**
 * A embalagem da venda conferida (entrega 2, spec 2026-12-05-conferencia-de-vendas-design.md). O operador precisa ver
 * primeiro o NUMERO da embalagem (e o numero escrito na pilha) e a acao principal e confirmar. O peso nasce calculado e e
 * corrigido pela balanca. A janela remonta este bloco (pela `key`) a cada embalagem gravada, entao o estado daqui e so da
 * escolha em curso.
 */

const TIPO = { CAIXA: "Caixa", SAQUINHO: "Saquinho" };
const medida = (n) => Number(n).toLocaleString("pt-BR", { maximumFractionDigits: 1 });
const medidas = (e) => `${medida(e.comprimentoCm)}×${medida(e.larguraCm)}×${medida(e.alturaCm)}`;
const quilos = (n) => (n === null || n === undefined ? "" : Number(n).toLocaleString("pt-BR", { minimumFractionDigits: 3, maximumFractionDigits: 3 }));
const naoRoubarFoco = (evento) => evento.preventDefault();

function pesoPara(sugestao, embalagem) {
  if (sugestao?.pesoDosItensKg === null || sugestao?.pesoDosItensKg === undefined || !embalagem) return null;
  return pesoDoPacote({ itens: [{ pesoKg: sugestao.pesoDosItensKg, quantidade: 1 }], caixa: { pesoVazioKg: embalagem.pesoVazioKg }, percentualDePesoExtra: sugestao.percentualDePesoExtra });
}

export default function BlocoDaEmbalagem({ conferencia, ocupado, quando, aoEscolher, aoTirar, aoVoltarAoBipe, blocoRef }) {
  const { embalagem, sugestao, embalagens } = conferencia;
  const [trocando, setTrocando] = useState(false);
  const [escolhidaId, setEscolhidaId] = useState(() => embalagem?.id ?? sugestao?.embalagemId ?? "");
  const [peso, setPeso] = useState(() => quilos(embalagem?.pesoKg ?? sugestao?.pesoKg));
  const [pesoDigitado, setPesoDigitado] = useState(false);
  const escolhida = embalagens.find((e) => e.id === escolhidaId) ?? null;

  if (embalagem && !trocando) {
    return (
      <div ref={blocoRef} className={`flex items-center justify-between gap-3 ${conferencia.somenteLeitura ? "" : "border-t border-emerald-200 pt-2"}`}>
        <p className="flex min-w-0 flex-wrap items-baseline gap-x-2 tabular-nums">
          <Package size={16} aria-hidden="true" className="self-center" />
          <span className="font-semibold">
            {TIPO[embalagem.tipo] ?? "Embalagem"} <span className="text-xl">{embalagem.numero}</span>
          </span>
          <span>· {medidas(embalagem)} · {quilos(embalagem.pesoKg)} kg</span>
          <span className="text-xs text-emerald-800/80">
            {embalagem.por ? `por ${embalagem.por} ` : ""}em {quando(embalagem.em)}
          </span>
        </p>
        {!conferencia.somenteLeitura && (
          <span className="flex shrink-0 gap-1">
            <button type="button" onMouseDown={naoRoubarFoco} onClick={() => setTrocando(true)} disabled={ocupado} aria-label="Trocar a embalagem" className="rounded px-2 py-1 font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50">
              Trocar
            </button>
            <button type="button" onMouseDown={naoRoubarFoco} onClick={aoTirar} disabled={ocupado} aria-label="Desfazer a embalagem" className="rounded px-2 py-1 font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50">
              Desfazer
            </button>
          </span>
        )}
      </div>
    );
  }

  if (conferencia.somenteLeitura) return null;

  function trocar(id) {
    setEscolhidaId(id);
    if (pesoDigitado) return;
    const calculado = pesoPara(sugestao, embalagens.find((e) => e.id === id));
    if (calculado !== null) setPeso(quilos(calculado));
  }

  function confirmar(evento) {
    evento.preventDefault();
    if (!escolhida) return;
    // "0,350" (virgula, com ou sem ponto de milhar) ou "0.350" (ponto decimal).
    const texto = peso.trim();
    aoEscolher(escolhida.id, texto.includes(",") ? texto.replace(/\./g, "").replace(",", ".") : texto);
  }

  const semMedida = sugestao?.semMedida ?? [];
  const naoCabe = semMedida.length === 0 && sugestao?.motivo === "NAO_CABE";

  return (
    <form ref={blocoRef} onSubmit={confirmar} className="border-t border-emerald-200 pt-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="font-semibold">Embalagem:</span>
        <span className="min-w-[4.5rem] font-semibold tabular-nums">
          {escolhida ? (
            <>
              {TIPO[escolhida.tipo]} <span className="text-2xl leading-none">{escolhida.numero}</span>
            </>
          ) : (
            "—"
          )}
        </span>
        <select
          value={escolhidaId}
          onChange={(evento) => trocar(evento.target.value)}
          aria-label="Escolher a embalagem"
          className="h-9 min-w-0 flex-1 rounded-md border border-emerald-300 bg-superficie px-2 text-sm text-texto outline-none focus:border-acento focus:ring-2 focus:ring-acento/30"
        >
          {!escolhida && <option value="">Escolha a embalagem</option>}
          {embalagens.map((e) => (
            <option key={e.id} value={e.id}>
              {TIPO[e.tipo]} {e.numero} · {medidas(e)} cm{e.id === sugestao?.embalagemId ? " (sugerida)" : ""}
            </option>
          ))}
        </select>
        <label className="flex items-center gap-1.5 text-sm">
          Peso
          <input
            value={peso}
            onChange={(evento) => {
              setPeso(evento.target.value.replace(/[^\d,.]/g, ""));
              setPesoDigitado(true);
            }}
            inputMode="decimal"
            aria-label="Peso do pacote em kg"
            className="h-9 w-20 rounded-md border border-emerald-300 bg-superficie px-2 text-right text-sm text-texto tabular-nums outline-none focus:border-acento focus:ring-2 focus:ring-acento/30"
          />
          kg
        </label>
        {trocando && (
          <button
            type="button"
            onMouseDown={naoRoubarFoco}
            onClick={() => {
              // O formulario some e o foco iria para a pagina: o proximo bipe do leitor se perderia.
              setTrocando(false);
              aoVoltarAoBipe?.();
            }}
            className="rounded px-2 py-1.5 text-sm font-medium text-emerald-800 hover:bg-emerald-100">
            Cancelar
          </button>
        )}
        <button
          type="submit"
          disabled={ocupado || !escolhida || !peso}
          title={!escolhida ? "Escolha a embalagem." : !peso ? "Informe o peso do pacote." : undefined}
          className="h-9 rounded-md bg-emerald-700 px-3 text-sm font-semibold text-white transition-[background-color,scale] duration-150 hover:bg-emerald-800 active:scale-[0.97] disabled:opacity-50"
        >
          Confirmar embalagem
        </button>
      </div>
      {semMedida.length > 0 && (
        <p className="mt-2 text-sm text-amber-800">
          Sem sugestão: falta peso ou medida de{" "}
          {semMedida.map((item, i) => (
            <span key={`${item.produtoId ?? "fora"}-${item.codigo}-${i}`}>
              {i > 0 && ", "}
              {item.produtoId ? (
                <a href={`/produtos/${item.produtoId}`} target="_blank" rel="noreferrer" className="font-semibold underline underline-offset-2 hover:text-amber-950">
                  {item.codigo || "produto"}
                </a>
              ) : (
                <span className="font-semibold">{item.codigo || "item fora do Rise"}</span>
              )}
            </span>
          ))}
          .
        </p>
      )}
      {naoCabe && <p className="mt-2 text-sm text-amber-800">Nenhuma embalagem cadastrada comporta as peças. Escolha na lista.</p>}
      {embalagens.length === 0 && (
        <p className="mt-2 text-sm text-amber-800">
          Nenhuma embalagem ativa para este canal.{" "}
          <a href="/cadastros/caixas-de-envio" target="_blank" rel="noreferrer" className="font-semibold underline underline-offset-2">
            Embalagens de envio
          </a>
        </p>
      )}
    </form>
  );
}
