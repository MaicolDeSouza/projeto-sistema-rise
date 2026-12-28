"use client";

import { useEffect, useState, useTransition } from "react";
import { Loader2 } from "lucide-react";

import { marcarEnvioAMaoAcao } from "@/app/pedidos/acoes";
import { propsDoFundo } from "@/lib/fundoDaJanela";
import { MAXIMO_DO_RASTREIO, NOME_DO_PASSO, PASSOS_A_MAO, STATUS_COM_ETIQUETA, motivoDoPasso, ofertaDoEnvioAMao } from "@/lib/pedidos/envioAMaoRegras";
import { PASSOS_DO_ENVIO, retratoDoEnvio } from "@/lib/pedidos/retratoDoEnvio";
import { hojeEmSaoPaulo } from "@/lib/propostas/regras";

import PassosEmLinha from "./PassosEmLinha";

const FUSO = { timeZone: "America/Sao_Paulo" };
const diaEHora = (valor) => new Date(valor).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", ...FUSO });
const soODia = (valor) => new Date(valor).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", ...FUSO });
const CAMPO = "w-full rounded-md border border-borda bg-superficie px-2.5 py-1.5 text-sm outline-none transition-colors focus:border-acento disabled:opacity-60";

/** O dia em que o passo ja marcado aconteceu; o passo novo nasce com a data de hoje. */
function diaDoPasso(pedido, passo) {
  const marca = { POSTADO: pedido.envioAMao?.postado, EM_TRANSITO: pedido.envioAMao?.transito, ENTREGUE: pedido.entregueAMao }[passo];
  return hojeEmSaoPaulo(marca?.em ? new Date(marca.em) : new Date());
}

function JanelaMarcarEnvio({ pedido, passo, desfazer, aoFechar, aoMudar }) {
  const rastreioAntes = pedido.envio?.rastreio ?? "";
  const [dia, setDia] = useState(() => diaDoPasso(pedido, passo));
  const [rastreio, setRastreio] = useState(rastreioAntes);
  const [erro, setErro] = useState(null);
  const [fazendo, setFazendo] = useState(null); // marcar | desfazer
  const [ocupado, iniciar] = useTransition();

  useEffect(() => {
    // Na captura: aberta por cima do popup da lista, o Esc fecha so esta janela.
    const tecla = (evento) => {
      if (evento.key !== "Escape") return;
      evento.stopPropagation();
      if (!ocupado) aoFechar();
    };
    window.addEventListener("keydown", tecla, true);
    return () => window.removeEventListener("keydown", tecla, true);
  }, [aoFechar, ocupado]);

  function gravar(qual) {
    setErro(null);
    setFazendo(qual);
    iniciar(async () => {
      const dados = qual === "desfazer" ? { passo: desfazer, desfazer: true } : { passo, dia, ...(rastreio.trim() === rastreioAntes ? {} : { rastreio }) };
      const resposta = await marcarEnvioAMaoAcao(pedido.id, dados).catch(() => null);
      if (!resposta?.ok) return setErro(resposta?.erro ?? "Sem resposta do servidor. Tente de novo.");
      aoFechar();
      aoMudar?.();
    });
  }

  const nome = NOME_DO_PASSO[passo];
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 text-left" {...propsDoFundo(() => !ocupado && aoFechar())}>
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby="titulo-marcar-envio"
        className="w-full max-w-sm rounded-lg bg-superficie shadow-xl"
        onSubmit={(evento) => {
          evento.preventDefault();
          gravar("marcar");
        }}
      >
        <h3 id="titulo-marcar-envio" className="border-b border-borda px-5 py-3 text-base font-semibold">
          Marcar como {nome}
        </h3>
        <div className="space-y-3 px-5 py-4">
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-suave">Data</span>
            <input type="date" required autoFocus value={dia} max={hojeEmSaoPaulo()} disabled={ocupado} onChange={(evento) => setDia(evento.target.value)} className={`${CAMPO} tabular-nums`} />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-suave">Rastreio (opcional)</span>
            <input value={rastreio} maxLength={MAXIMO_DO_RASTREIO} disabled={ocupado} onChange={(evento) => setRastreio(evento.target.value)} className={`${CAMPO} font-mono`} />
          </label>
          {erro && (
            <p role="alert" className="text-sm text-red-600">
              {erro}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-borda px-5 py-3">
          {desfazer && (
            <button type="button" onClick={() => gravar("desfazer")} disabled={ocupado} className="mr-auto inline-flex items-center gap-1.5 rounded-md px-2 py-2 text-sm font-medium text-red-700 transition-colors hover:bg-red-50 disabled:opacity-50">
              {ocupado && fazendo === "desfazer" && <Loader2 size={14} className="animate-spin" aria-hidden="true" />}
              Desfazer {NOME_DO_PASSO[desfazer]}
            </button>
          )}
          <button type="button" onClick={aoFechar} disabled={ocupado} className="rounded-md px-3 py-2 text-sm text-suave transition-colors hover:bg-fundo hover:text-texto disabled:opacity-50">
            Cancelar
          </button>
          <button type="submit" disabled={ocupado} className="inline-flex items-center gap-1.5 rounded-md bg-acento px-3.5 py-2 text-sm font-semibold text-white transition-[background-color,scale] duration-150 hover:bg-acento/90 active:scale-[0.97] disabled:opacity-50">
            {ocupado && fazendo === "marcar" && <Loader2 size={14} className="animate-spin" aria-hidden="true" />}
            Marcar
          </button>
        </div>
      </form>
    </div>
  );
}

/**
 * Os quatro passos do envio de uma venda, no cartao Frete e no popup do caminhao da lista. Na venda do Bling sem etiqueta
 * comprada pelo Rise, Postado, Em transito e Entregue sao clicaveis (pedido do dono em 25/12/2026: "para transportadora que
 * nao possuem etiquetas via API deve ser possivel marcar manualmente"); nas outras, so leitura.
 * `motivo` = por que nada pode ser marcado agora (sem permissao, mudanca por salvar): aparece embaixo ao clicar no passo.
 */
export default function PassosDoEnvio({ pedido, envioDoRise = null, motivo = null, aoMudar = null }) {
  const [passo, setPasso] = useState(null);
  const [avisar, setAvisar] = useState(false);
  // Resolvido o motivo (salvou ou cancelou), o aviso sai e so volta com outro clique.
  if (avisar && !motivo) setAvisar(false);
  const retrato = retratoDoEnvio(pedido, envioDoRise);
  const temEtiqueta = STATUS_COM_ETIQUETA.includes(envioDoRise?.status);
  const oferta = ofertaDoEnvioAMao(pedido, { temEtiqueta });
  const aMao = pedido.origem === "BLING" && !pedido.soServico && (!temEtiqueta || Boolean(oferta.desfazer));
  const passos = PASSOS_DO_ENVIO.map((rotulo, indice) => {
    const vermelho = Boolean(retrato.falha) && indice === retrato.nivel - 1;
    const data = retrato.datas[indice];
    const chave = PASSOS_A_MAO[indice - 1];
    // O do proprio passo vem antes: "salve antes" num passo ja feito mandaria salvar a toa.
    const doPasso = aMao && chave ? motivoDoPasso(chave, oferta) : null;
    return {
      rotulo: vermelho ? retrato.falha : rotulo,
      feito: indice < retrato.nivel,
      vermelho,
      detalhe: data ? (retrato.aMao[indice] ? soODia(data) : diaEHora(data)) : null,
      ...(aMao && chave
        ? {
            aoClicar: () => setPasso(chave),
            motivo: doPasso ?? motivo,
            aoRecusar: doPasso ? null : () => setAvisar(true),
            dica: oferta.desfazer === chave ? `Mudar a data ou desfazer ${rotulo}` : `Marcar como ${rotulo}`,
          }
        : {}),
    };
  });
  return (
    <>
      <PassosEmLinha rotulo="Status do envio" passos={passos} />
      {avisar && motivo && (
        <p role="alert" className="mt-2 text-center text-sm text-amber-700">
          {motivo}
        </p>
      )}
      {passo && <JanelaMarcarEnvio key={passo} pedido={pedido} passo={passo} desfazer={oferta.desfazer} aoFechar={() => setPasso(null)} aoMudar={aoMudar} />}
    </>
  );
}
