"use client";

import { useEffect, useState } from "react";

import { sairDaPromocaoAcao } from "@/app/canais-de-venda/promocoes/acoes";
import ConclusaoDoEnvio from "@/components/ui/ConclusaoDoEnvio";
import { emDinheiro } from "@/lib/dinheiro";
import { propsDoFundo } from "@/lib/fundoDaJanela";
import { diaDaPromocao, ultimoDiaDaPromocao } from "@/components/promocoes/datas";

/** O que o item diz: o grupo (e o anuncio no ML), o preco da promocao e o que acontece ao sair. */
function descrever(estado) {
  const onde = estado.grupo === "ML" ? `Mercado Livre · ${estado.titulo ?? estado.mlb}` : "Loja e balcão";
  const volta = estado.precoVolta ? ` volta a ${emDinheiro(estado.precoVolta)}` : "";
  const efeito =
    estado.situacao === "AGENDADA"
      ? `agendada para ${diaDaPromocao(estado.inicio)}: é cancelada, nada foi aplicado`
      : estado.situacao === "FALHOU"
        ? `falhou com o preço da promoção ainda aplicado: o preço${volta}`
        : `até ${ultimoDiaDaPromocao(estado.fim)}: o preço${volta}`;
  return { onde, preco: emDinheiro(estado.preco), efeito };
}

/**
 * O "Sair da promocao" da linha (spec 7.5): popup listando produto, grupo e o preco que volta, com o destrutivo por
 * ultimo. A promocao criada no painel do ML aparece sem caixa ("encerre por la"). Cada uma marcada e um `sairDaPromocao`.
 */
export default function JanelaSairDaPromocao({ linha, aoFechar }) {
  const [saidas, setSaidas] = useState(() => new Set());
  const [feitasAntes, setFeitasAntes] = useState([]);
  const todas = [linha.loja, ...linha.ml.promocoes].filter(Boolean);
  const saiveis = todas.filter((estado) => estado.saivel && !saidas.has(estado.id));
  const doPainel = todas.filter((estado) => estado.origem === "ML_PAINEL");
  const [marcadas, setMarcadas] = useState(() => new Set(saiveis.map((estado) => estado.id)));
  const [ocupado, setOcupado] = useState(false);
  const [erros, setErros] = useState([]);
  const [feitas, setFeitas] = useState(null);

  useEffect(() => {
    function aoTeclar(evento) {
      if (evento.key === "Escape" && !ocupado && !feitas) aoFechar(false);
    }
    document.addEventListener("keydown", aoTeclar);
    return () => document.removeEventListener("keydown", aoTeclar);
  }, [aoFechar, ocupado, feitas]);

  async function sair() {
    setOcupado(true);
    setErros([]);
    const linhas = [...feitasAntes];
    const falhas = [];
    const saiu = [];
    for (const estado of saiveis.filter((e) => marcadas.has(e.id))) {
      const { onde } = descrever(estado);
      const resposta = await sairDaPromocaoAcao(estado.id);
      if (!resposta?.ok) falhas.push(`${onde}: ${resposta?.erro ?? "não foi possível sair."}`);
      else {
        saiu.push(estado.id);
        linhas.push(resposta.situacao === "CANCELADA" ? `${onde}: cancelada.` : `${onde}: o preço volta em alguns minutos.`);
      }
    }
    setOcupado(false);
    if (falhas.length) {
      setErros(falhas);
      // O que ja saiu sai da lista: repetir o clique so tenta o que falhou.
      setFeitasAntes(linhas);
      setSaidas((atual) => new Set([...atual, ...saiu]));
      setMarcadas((atual) => new Set([...atual].filter((id) => !saiu.includes(id))));
      return;
    }
    setFeitas(linhas);
  }

  if (feitas) return <ConclusaoDoEnvio titulo="Saiu da promoção" linhas={feitas} aoFechar={() => aoFechar(true)} />;

  const nenhuma = marcadas.size === 0;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" {...propsDoFundo(() => !ocupado && aoFechar(erros.length > 0))}>
      <section role="dialog" aria-modal="true" aria-labelledby="sair-titulo" className="w-full max-w-lg rounded-lg border border-borda bg-superficie p-5 shadow-2xl">
        <h2 id="sair-titulo" className="font-semibold text-balance">
          Sair da promoção
        </h2>
        <p className="mt-0.5 truncate text-sm text-suave" title={linha.nome}>
          <span className="font-mono text-xs">{linha.sku}</span> {linha.nome}
        </p>

        <ul className="mt-4 divide-y divide-borda rounded-md border border-borda">
          {saiveis.map((estado) => {
            const { onde, preco, efeito } = descrever(estado);
            return (
              <li key={estado.id}>
                <label className="flex cursor-pointer items-start gap-3 px-3 py-2.5 text-sm hover:bg-fundo/60">
                  <input
                    type="checkbox"
                    className="mt-0.5 accent-red-600"
                    checked={marcadas.has(estado.id)}
                    disabled={ocupado}
                    onChange={(evento) =>
                      setMarcadas((atual) => {
                        const nova = new Set(atual);
                        if (evento.target.checked) nova.add(estado.id);
                        else nova.delete(estado.id);
                        return nova;
                      })
                    }
                  />
                  <span className="min-w-0">
                    <span className="block truncate font-medium" title={onde}>
                      {onde} · <span className="tabular-nums">{preco}</span>
                    </span>
                    <span className="block text-suave">{efeito}</span>
                  </span>
                </label>
              </li>
            );
          })}
          {doPainel.map((estado) => {
            const { onde, preco } = descrever(estado);
            return (
              <li key={estado.id} className="flex items-start gap-3 px-3 py-2.5 text-sm text-suave" title="Promoção criada no painel do Mercado Livre: encerre por lá.">
                <input type="checkbox" className="mt-0.5" disabled checked={false} readOnly aria-label="Encerre pelo painel do Mercado Livre" />
                <span className="min-w-0">
                  <span className="block truncate">
                    {onde} · <span className="tabular-nums">{preco}</span>
                  </span>
                  <span className="block">criada no painel do ML: encerre por lá</span>
                </span>
              </li>
            );
          })}
        </ul>

        {erros.length > 0 && (
          <ul className="mt-3 space-y-1 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">
            {erros.map((erro) => (
              <li key={erro}>{erro}</li>
            ))}
          </ul>
        )}

        <div className="mt-5 flex justify-end gap-2">
          <button type="button" autoFocus disabled={ocupado} onClick={() => aoFechar(erros.length > 0)} className="rounded-md border border-borda px-3 py-2 text-sm hover:bg-fundo disabled:opacity-50">
            Cancelar
          </button>
          <button
            type="button"
            onClick={sair}
            disabled={ocupado || nenhuma}
            title={nenhuma ? "Marque ao menos uma promoção." : undefined}
            className="rounded-md bg-red-600 px-3 py-2 text-sm font-semibold text-white transition-[opacity,transform] duration-150 hover:opacity-90 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {ocupado ? "Saindo…" : "Sair da promoção"}
          </button>
        </div>
      </section>
    </div>
  );
}
