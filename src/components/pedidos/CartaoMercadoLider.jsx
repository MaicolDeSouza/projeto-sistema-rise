"use client";

import { useEffect, useState, useTransition } from "react";
import { RefreshCw, Settings } from "lucide-react";

import { progressoMercadoLiderAcao, salvarMetaMercadoLiderAcao } from "@/app/pedidos/acoes";
import BolhaDeAjuda from "@/components/ui/BolhaDeAjuda";
import { propsDoFundo } from "@/lib/fundoDaJanela";

import { moeda } from "./formato";

const porcento = new Intl.NumberFormat("pt-BR", { style: "percent", minimumFractionDigits: 2, maximumFractionDigits: 2 });
const porcentoCurto = new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 2 });
const MES_E_ANO = new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC", month: "long", year: "numeric" });
const DIA_E_MES = new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC", day: "2-digit", month: "2-digit" });
const diaCurto = (dia) => DIA_E_MES.format(new Date(`${dia}T12:00:00Z`));
const mesDe = (dia) => MES_E_ANO.format(new Date(`${dia}T12:00:00Z`));

/** Uma barra de progresso: verde quando passou da meta, azul enquanto falta. */
function Barra({ rotulo, valor, meta, texto, falta }) {
  const fracao = meta > 0 ? Math.min(1, valor / meta) : 0;
  const ok = valor >= meta;
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className="text-xs text-suave">{rotulo}</span>
        <span className="tabular-nums">
          <span className="font-semibold">{texto(valor)}</span> <span className="text-suave">de {texto(meta)}</span>
          <span className={`ml-2 text-xs font-medium ${ok ? "text-emerald-700" : "text-suave"}`}>{ok ? "ok" : `${Math.floor(fracao * 100)}%`}</span>
        </span>
      </div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-borda/60" role="progressbar" aria-label={rotulo} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(fracao * 100)}>
        <div className={`h-full rounded-full ${ok ? "bg-emerald-500" : "bg-acento"}`} style={{ width: `${fracao * 100}%` }} />
      </div>
      {!ok && falta && <p className="mt-0.5 text-right text-xs text-suave">Falta {falta}</p>}
    </div>
  );
}

/** A janela da meta: faturamento, vendas, meses e os tres limites da reputacao, em % (gravados de 0 a 1). */
function JanelaDaMeta({ meta, padrao, aoFechar, aoSalvar }) {
  const comoPorcento = (v) => String(Math.round(v * 10000) / 100).replace(".", ",");
  const [campos, setCampos] = useState({
    faturamento: String(meta.faturamento).replace(".", ","),
    vendas: String(meta.vendas),
    meses: String(meta.meses),
    reclamacoes: comoPorcento(meta.reclamacoes),
    cancelamentos: comoPorcento(meta.cancelamentos),
    atrasos: comoPorcento(meta.atrasos),
  });
  const [erro, setErro] = useState(null);
  const [salvando, iniciar] = useTransition();
  const taxa = (texto) => Number(String(texto).replace(",", ".")) / 100;

  function salvar(evento) {
    evento.preventDefault();
    setErro(null);
    iniciar(async () => {
      const resposta = await salvarMetaMercadoLiderAcao({
        faturamento: campos.faturamento,
        vendas: campos.vendas,
        meses: campos.meses,
        reclamacoes: taxa(campos.reclamacoes),
        cancelamentos: taxa(campos.cancelamentos),
        atrasos: taxa(campos.atrasos),
      });
      if (resposta?.ok) aoSalvar();
      else setErro(resposta?.erro ?? "Não foi possível salvar.");
    });
  }

  const campo = (id, rotulo, sufixo) => (
    <label className="flex items-center justify-between gap-3 text-sm">
      <span className="text-suave">{rotulo}</span>
      <span className="flex items-center gap-1.5">
        <input
          value={campos[id]}
          onChange={(e) => setCampos({ ...campos, [id]: e.target.value })}
          inputMode="decimal"
          className="w-28 rounded-md border border-borda bg-superficie px-2 py-1 text-right tabular-nums"
        />
        <span className="w-8 text-xs text-suave">{sufixo}</span>
      </span>
    </label>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" {...propsDoFundo(aoFechar)}>
      <form role="dialog" aria-modal="true" aria-labelledby="titulo-meta-ml" onSubmit={salvar} className="w-full max-w-sm space-y-2.5 rounded-lg bg-superficie p-4 shadow-xl">
        <div className="flex items-center gap-1.5">
          <h2 id="titulo-meta-ml" className="text-base font-semibold">Meta do MercadoLíder</h2>
          <BolhaDeAjuda
            variante="inline"
            texto={`O Mercado Livre não informa a meta pela API. Confira em Reputação, no painel do ML, e digite aqui. Padrão: ${moeda.format(padrao.faturamento)} e ${padrao.vendas} vendas em ${padrao.meses} meses.`}
          />
        </div>
        {campo("faturamento", "Faturamento", "R$")}
        {campo("vendas", "Vendas", "")}
        {campo("meses", "Janela", "meses")}
        {campo("reclamacoes", "Limite de reclamações", "%")}
        {campo("cancelamentos", "Limite de cancelamentos", "%")}
        {campo("atrasos", "Limite de atrasos", "%")}
        {erro && <p className="text-xs text-red-700">{erro}</p>}
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={aoFechar} className="rounded-md border border-borda px-3 py-1.5 text-sm hover:bg-fundo">
            Cancelar
          </button>
          <button type="submit" disabled={salvando} className="rounded-md bg-acento px-3 py-1.5 text-sm font-semibold text-white hover:bg-acento/90 disabled:opacity-60">
            {salvando ? "Salvando…" : "Salvar"}
          </button>
        </div>
      </form>
    </div>
  );
}

/**
 * O cartao "MercadoLider" das Metricas de faturamento (pedido do dono em 03/12/2026). Linha-guia: o operador ve primeiro
 * quanto falta de faturamento na janela da meta; a acao e trocar a meta (engrenagem). Le o ML ao abrir as metricas.
 */
export default function CartaoMercadoLider() {
  const [dados, setDados] = useState(null);
  const [erro, setErro] = useState(null);
  const [editando, setEditando] = useState(false);
  const [lendo, setLendo] = useState(true);

  const aplicar = (resposta) => {
    if (resposta?.ok) {
      setDados(resposta);
      setErro(null);
    } else setErro(resposta?.erro ?? "Não foi possível ler o Mercado Livre.");
    setLendo(false);
  };

  // Le uma vez ao montar (as metricas acabaram de abrir); o estado so muda quando a resposta chega.
  useEffect(() => {
    let vivo = true;
    progressoMercadoLiderAcao(false).then((resposta) => vivo && aplicar(resposta));
    return () => {
      vivo = false;
    };
  }, []);

  function carregar(forcar = false) {
    setLendo(true);
    progressoMercadoLiderAcao(forcar).then(aplicar);
  }
  const carregando = lendo;

  const p = dados?.progresso;
  return (
    <div className={`rounded-lg border border-borda bg-superficie px-3.5 py-2.5 transition-opacity ${carregando && p ? "opacity-60" : ""}`}>
      <div className="mb-1.5 flex items-center gap-2">
        <span className="text-sm font-medium">MercadoLíder</span>
        {p?.nivel?.lider && <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-xs font-medium text-emerald-800">{p.nivel.lider}</span>}
        <BolhaDeAjuda
          variante="inline"
          texto={
            <>
              <span className="block">Faturamento: vendas do Mercado Livre na janela, sem frete e sem as canceladas, lidas no ML.</span>
              <span className="block">Reputação: as taxas dos últimos 60 dias, lidas no ML.</span>
              <span className="block">Meta: digitada na engrenagem (o ML não a informa pela API).</span>
              <span className="block">Previsão: o ritmo dos últimos 30 dias continuando.</span>
            </>
          }
        />
        <span className="ml-auto flex items-center gap-1">
          {p && <span className="text-xs text-suave">{`${diaCurto(p.janela.desde)} a ${diaCurto(p.janela.ate)}`}</span>}
          <button type="button" onClick={() => carregar(true)} disabled={carregando} title="Ler de novo no Mercado Livre" aria-label="Ler de novo no Mercado Livre" className="rounded p-1 text-suave hover:bg-fundo disabled:opacity-50">
            <RefreshCw size={13} className={carregando ? "animate-spin" : ""} />
          </button>
          {dados?.podeEditar && (
            <button type="button" onClick={() => setEditando(true)} title="Editar a meta" aria-label="Editar a meta" className="rounded p-1 text-suave hover:bg-fundo">
              <Settings size={13} />
            </button>
          )}
        </span>
      </div>

      {!p && carregando && <p className="py-3 text-center text-xs text-suave">Lendo o Mercado Livre…</p>}
      {erro && <p className="py-2 text-xs text-red-700">{erro}</p>}

      {p && (
        <div className="space-y-2">
          <Barra rotulo="Faturamento" valor={p.faturamento} meta={p.meta.faturamento} texto={(v) => moeda.format(v)} falta={moeda.format(Math.max(0, p.meta.faturamento - p.faturamento))} />
          <Barra rotulo="Vendas" valor={p.vendas} meta={p.meta.vendas} texto={(v) => String(v)} falta={`${Math.max(0, p.meta.vendas - p.vendas)} vendas`} />

          <div className="border-t border-borda pt-1.5">
            <div className="flex items-baseline justify-between text-xs">
              <span className="text-suave">Reputação</span>
              <span className="font-medium">{p.nivel.texto}</span>
            </div>
            {p.reputacao.map((linha) => (
              <div key={linha.id} className="flex items-baseline justify-between text-xs tabular-nums" title={linha.quantidade !== null ? `${linha.quantidade} venda(s) nos últimos 60 dias` : undefined}>
                <span className="text-suave">{linha.rotulo}</span>
                <span>
                  <span className={linha.ok === false ? "font-semibold text-red-600" : ""}>{linha.taxa === null ? "—" : porcento.format(linha.taxa)}</span>
                  <span className="text-suave"> (limite {porcentoCurto.format(linha.limite)})</span>
                </span>
              </div>
            ))}
          </div>

          <div className="border-t border-borda pt-1.5 text-xs">
            {p.previsao.jaAtingiu ? (
              <p className="font-medium text-emerald-700">Meta de faturamento e vendas atingida na janela.</p>
            ) : (
              <>
                <p>
                  <span className="text-suave">Ritmo dos últimos 30 dias: </span>
                  <span className="tabular-nums">{moeda.format(p.ritmo.faturamento30)}</span>
                </p>
                <p>
                  <span className="text-suave">Previsão: </span>
                  {p.previsao.data ? (
                    <span className="font-semibold">{mesDe(p.previsao.data)}</span>
                  ) : (
                    <span className="font-semibold text-amber-700">não chega neste ritmo</span>
                  )}
                  <span className="text-suave"> · para chegar: {moeda.format(p.previsao.porMes)} por mês</span>
                </p>
              </>
            )}
          </div>
        </div>
      )}

      {editando && p && (
        <JanelaDaMeta
          meta={p.meta}
          padrao={p.metaPadrao}
          aoFechar={() => setEditando(false)}
          aoSalvar={() => {
            setEditando(false);
            carregar(true);
          }}
        />
      )}
    </div>
  );
}
