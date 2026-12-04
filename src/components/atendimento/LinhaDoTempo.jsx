"use client";

import { Fragment } from "react";

import { TEXTO_DA_RESOLUCAO } from "@/lib/pedidos/reclamacoesTextos";

/**
 * A linha do tempo do pedido na janela da reclamacao (pos-venda, 04/12/2026): reclamacoes anteriores em cinza, a conversa
 * da venda e o marco de abertura da reclamacao atual (as mensagens dela ficam no componente Conversa da janela).
 * Recebe os itens de `lerLinhaDoTempo` (src/lib/atendimentoML/linhaDoTempo.js), ja em ordem cronologica.
 */

const FUSO = "America/Sao_Paulo";
const QUEM = { C: "Comprador", M: "Mercado Livre", V: "4hobby" };
// Balao da venda: o mesmo desenho da conversa da janela. Balao de reclamacao antiga: tudo em cinza.
const BALAO_VENDA = { V: "bg-acento/10", C: "border border-borda bg-superficie", M: "border border-amber-300 bg-amber-50 text-amber-950" };
const BALAO_ANTIGO = "border border-borda bg-fundo text-suave";

const partes = (em, opcoes) => new Intl.DateTimeFormat("pt-BR", { timeZone: FUSO, ...opcoes }).format(new Date(em));
// Chave do dia em Sao Paulo, para separar os dias (en-CA devolve AAAA-MM-DD).
const diaDe = (em) => (em ? new Intl.DateTimeFormat("en-CA", { timeZone: FUSO }).format(new Date(em)) : "");
const diaMes = (em) => (em ? partes(em, { day: "2-digit", month: "2-digit" }) : "");
const hora = (em) => (em ? partes(em, { hour: "2-digit", minute: "2-digit" }) : "");

function rotuloDoDia(em) {
  if (!em) return "Sem data";
  if (diaDe(em) === diaDe(new Date().toISOString())) return "Hoje";
  return partes(em, { day: "numeric", month: "long" });
}

function Balao({ item, antigo, rotuloExtra }) {
  const daLoja = item.de === "V";
  const classe = antigo ? BALAO_ANTIGO : (BALAO_VENDA[item.de] ?? BALAO_VENDA.C);
  return (
    <div className={`flex flex-col ${daLoja ? "items-end" : "items-start"}`}>
      <p className={`max-w-[85%] rounded-lg px-3 py-2 text-sm leading-relaxed whitespace-pre-wrap ${classe} ${item.retida ? "italic" : ""}`}>
        {item.texto}
        {item.anexos > 0 && <span className="ml-2 text-xs">{item.anexos === 1 ? "1 anexo" : `${item.anexos} anexos`}</span>}
      </p>
      <span className="mt-0.5 text-[11px] text-suave tabular-nums">
        {rotuloExtra ? `${rotuloExtra} · ` : ""}
        {QUEM[item.de] ?? "Comprador"} · {hora(item.em)}
      </span>
    </div>
  );
}

function Marco({ item, encerrada }) {
  if (item.atual) {
    return (
      <div className="border-t-2 border-acento pt-2 text-sm text-texto">
        <p className="font-medium">
          Reclamação {item.reclamacaoId} · aberta {diaMes(item.em)}
        </p>
        {item.motivo && <p className="text-xs">{item.motivo}</p>}
      </div>
    );
  }
  if (item.evento === "encerrada") {
    return (
      <p className="rounded bg-fundo px-3 py-1.5 text-xs text-suave">
        Reclamação {item.reclamacaoId} encerrada {diaMes(item.em)}
        {item.resolucao ? ` · ${TEXTO_DA_RESOLUCAO[item.resolucao] ?? "Encerrada"}` : ""}
      </p>
    );
  }
  const reputacao = item.afetaReputacao === true ? "afetou a reputação" : item.afetaReputacao === false ? "não afetou a reputação" : null;
  return (
    <div className="rounded bg-fundo px-3 py-2 text-sm text-suave">
      <p className="font-medium">
        Reclamação {item.reclamacaoId} · aberta {diaMes(item.em)}
        {encerrada ? ` · encerrada ${diaMes(encerrada.em)}` : ""}
        {reputacao ? ` · ${reputacao}` : ""}
      </p>
      {item.motivo && <p className="text-xs">{item.motivo}</p>}
    </div>
  );
}

export default function LinhaDoTempo({ itens }) {
  if (!Array.isArray(itens) || itens.length === 0) return null;
  // O cartao da aberta mostra a data da encerrada da mesma reclamacao.
  const encerradaDe = new Map(itens.filter((i) => i.tipo === "marco" && i.evento === "encerrada").map((i) => [i.reclamacaoId, i]));

  return (
    <div className="flex max-h-72 flex-col gap-2 overflow-y-auto rounded-md border border-borda px-3 py-3">
      {itens.map((item, indice) => {
        const dia = diaDe(item.em);
        const separador = indice === 0 || dia !== diaDe(itens[indice - 1].em);
        return (
          <Fragment key={`${item.tipo}-${item.grupo}-${item.id ?? item.evento ?? ""}-${indice}`}>
            {separador && <p className="text-center text-[11px] font-medium text-suave">{rotuloDoDia(item.em)}</p>}
            {item.tipo === "marco" && <Marco item={item} encerrada={encerradaDe.get(item.reclamacaoId)} />}
            {item.tipo === "falha" && <p className="rounded bg-fundo px-3 py-1.5 text-xs text-suave">Não foi possível ler as mensagens desta reclamação.</p>}
            {item.tipo === "mensagem" && <Balao item={item} antigo={item.grupo !== "venda"} rotuloExtra={item.grupo === "venda" ? "Mensagem da venda" : null} />}
          </Fragment>
        );
      })}
    </div>
  );
}
