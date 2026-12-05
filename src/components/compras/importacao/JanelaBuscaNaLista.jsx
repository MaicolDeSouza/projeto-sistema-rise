"use client";

import { useEffect, useState } from "react";
import { ImageOff, Loader2, Search, X } from "lucide-react";

import { buscarNaListaAcao } from "@/app/compras/importacao/acoes";
import Pergunta from "@/components/compras/Pergunta";
import FotoComLupa from "@/components/ui/FotoComLupa";
import { formatoDeMoeda } from "@/lib/dinheiro";
import { propsDoFundo } from "@/lib/fundoDaJanela";

const dolar4 = formatoDeMoeda({ currency: "USD", minimumFractionDigits: 4, maximumFractionDigits: 4 });

/**
 * Busca na lista de preços do fornecedor do estudo (os produtos coletados da fonte dele) e leva os marcados para os itens.
 * Preço em dólar: o da lista, ou o em reais dividido pelo dólar; NCM e peso vêm do produto do Rise quando o vínculo existe.
 * Com algo marcado, fechar pergunta "Sair sem salvar?".
 */
export default function JanelaBuscaNaLista({ fornecedorId, aoAdicionar, aoFechar }) {
  const [busca, setBusca] = useState("");
  const [achados, setAchados] = useState([]);
  const [rise, setRise] = useState({});
  const [marcados, setMarcados] = useState({});
  const [erro, setErro] = useState(null);
  const [buscando, setBuscando] = useState(true);
  const [saindo, setSaindo] = useState(false);
  const quantos = Object.keys(marcados).length;

  // Digitou: espera 300 ms parado e busca; uma busca velha que chega depois da nova e descartada.
  useEffect(() => {
    let vale = true;
    const espera = setTimeout(async () => {
      setBuscando(true);
      const resposta = await buscarNaListaAcao(fornecedorId, busca);
      if (!vale) return;
      setBuscando(false);
      if (!resposta?.ok) {
        setErro(resposta?.erro ?? "Não foi possível buscar.");
        setAchados([]);
        return;
      }
      setErro(null);
      setAchados(resposta.itens);
      setRise((atual) => ({ ...atual, ...(resposta.rise ?? {}) }));
    }, 300);
    return () => {
      vale = false;
      clearTimeout(espera);
    };
  }, [busca, fornecedorId]);

  const fechar = () => (quantos ? setSaindo(true) : aoFechar());
  useEffect(() => {
    if (saindo) return undefined;
    function aoTeclar(evento) {
      if (evento.key !== "Escape") return;
      evento.stopPropagation();
      fechar();
    }
    document.addEventListener("keydown", aoTeclar, true);
    return () => document.removeEventListener("keydown", aoTeclar, true);
  });

  const alternar = (achado) =>
    setMarcados((atual) => {
      const novo = { ...atual };
      if (novo[achado.produtoColetadoId]) delete novo[achado.produtoColetadoId];
      else novo[achado.produtoColetadoId] = achado;
      return novo;
    });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" {...propsDoFundo(fechar)}>
      <section role="dialog" aria-modal="true" aria-labelledby="busca-lista-titulo" className="flex max-h-[85vh] w-full max-w-3xl flex-col rounded-lg border border-borda bg-superficie p-5 shadow-2xl">
        <div className="mb-3 flex items-center justify-between">
          <h2 id="busca-lista-titulo" className="font-semibold">
            Buscar na lista do fornecedor
          </h2>
          <button type="button" onClick={fechar} aria-label="Fechar" className="rounded p-1 text-suave hover:bg-fundo hover:text-texto">
            <X size={18} />
          </button>
        </div>
        <label className="relative mb-3 block">
          <Search size={15} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-suave" aria-hidden="true" />
          <input autoFocus value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Nome ou código" aria-label="Buscar por nome ou código" className="w-full rounded-md border border-borda bg-fundo py-2 pl-8 pr-3 text-sm outline-none focus:border-acento" />
          {buscando && <Loader2 size={15} className="absolute right-2.5 top-1/2 -translate-y-1/2 animate-spin text-suave" aria-hidden="true" />}
        </label>
        {erro && (
          <p role="alert" className="mb-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
            {erro}
          </p>
        )}
        <div className="min-h-40 flex-1 overflow-y-auto rounded-md border border-borda">
          {!buscando && !erro && achados.length === 0 && <p className="p-4 text-center text-sm text-suave">Nada encontrado na lista deste fornecedor.</p>}
          <ul>
            {achados.map((a) => (
              <li key={a.produtoColetadoId} className="border-b border-borda/60 last:border-b-0">
                <label className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-fundo">
                  <input type="checkbox" checked={Boolean(marcados[a.produtoColetadoId])} onChange={() => alternar(a)} />
                  {/* A foto e um botao (a lupa): clicar nela amplia e nao marca a linha. */}
                  {(rise[a.produtoId]?.fotoUrl ?? a.fotoUrl) ? (
                    <FotoComLupa src={rise[a.produtoId]?.fotoUrl ?? a.fotoUrl} alt={a.nome} className="h-10 w-10" />
                  ) : (
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded border border-borda bg-fundo text-suave" aria-hidden="true">
                      <ImageOff size={14} />
                    </span>
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{a.nome}</span>
                    {rise[a.produtoId] && (
                      <span className="block truncate text-xs text-suave" title={`${rise[a.produtoId].nome} · ${rise[a.produtoId].sku}`}>
                        {rise[a.produtoId].nome} · {rise[a.produtoId].sku}
                      </span>
                    )}
                    <span className="text-xs text-suave">{[a.codigo && a.codigo !== "N/A" ? a.codigo : null, a.ncm ? `NCM ${a.ncm}` : null, a.pesoKg ? `${a.pesoKg} kg` : null].filter(Boolean).join(" · ")}</span>
                  </span>
                  <span className="whitespace-nowrap tabular-nums">{a.precoUsd === null ? "sem preço" : dolar4.format(a.precoUsd)}</span>
                </label>
              </li>
            ))}
          </ul>
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={fechar} className="rounded-md border border-borda px-3 py-2 text-sm hover:bg-fundo">
            Cancelar
          </button>
          <button
            type="button"
            onClick={() => aoAdicionar(Object.values(marcados), rise)}
            disabled={!quantos}
            title={quantos ? undefined : "Marque ao menos um produto"}
            className="rounded-md bg-acento px-3 py-2 text-sm font-semibold text-white transition-[opacity,transform] duration-150 hover:opacity-90 active:scale-[0.97] disabled:opacity-50"
          >
            {quantos ? `Adicionar ${quantos} ao estudo` : "Adicionar ao estudo"}
          </button>
        </div>
      </section>
      {saindo && (
        <Pergunta titulo="Sair sem salvar?" confirmar="Sair sem salvar" recuar="Continuar editando" destrutiva aoRecuar={() => setSaindo(false)} aoConfirmar={aoFechar}>
          Os produtos marcados ainda não foram adicionados ao estudo.
        </Pergunta>
      )}
    </div>
  );
}
