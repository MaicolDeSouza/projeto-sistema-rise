"use client";

import { useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ShieldAlert } from "lucide-react";

import { haQuanto } from "@/components/atendimento/formatos";
import BolhaDeAjuda from "@/components/ui/BolhaDeAjuda";
import CabecalhoOrdenavel, { parametrosDaOrdenacao } from "@/components/ui/CabecalhoOrdenavel";
import { TEXTO_DO_GRUPO } from "@/lib/pedidos/reclamacoesTextos";

import JanelaReclamacaoLoja from "./JanelaReclamacaoLoja";

const TEXTO_DO_CANAL = { BLING: "Bling", LOJA_INTEGRADA: "Loja Integrada" };
const SITUACAO = {
  ABERTA: { texto: "Aberta", plural: "Abertas", cor: "bg-amber-500" },
  ENCERRADA: { texto: "Encerrada", plural: "Encerradas", cor: "bg-emerald-500" },
};

/**
 * A lista da aba Loja 4hobby do Pos-venda. O operador ve primeiro as ABERTAS (a ordem de trabalho); chips de situacao
 * (`?status=ABERTA|ENCERRADA`, sem o parametro = todas), cabecalho que ordena, e a linha abre a janela da reclamacao.
 * `?abrir=<id>` (o link do cadastro do cliente e do pedido) abre a janela ja na carga.
 */
export default function TabelaDeReclamacoesLoja({ linhas, status, contagem, abrirId = null, pode, resolucaoPorEngano }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [aberta, setAberta] = useState(abrirId);
  // Um `?abrir=` novo (o selo do pedido, o link do cliente) com a tela ja montada tambem abre a janela: o estado inicial
  // so le a prop uma vez, entao a mudanca dela e acompanhada durante a renderizacao.
  const [abrirVisto, setAbrirVisto] = useState(abrirId);
  if (abrirId !== abrirVisto) {
    setAbrirVisto(abrirId);
    if (abrirId) setAberta(abrirId);
  }

  function escolher(valor) {
    const params = new URLSearchParams(searchParams);
    // Sem parametro a lista abre nas abertas; "Todas" precisa de um valor proprio para nao voltar a elas.
    params.set("status", valor ?? "todas");
    params.delete("pagina");
    router.push(`${pathname}?${params}`);
  }

  // Fechar a janela tira o `abrir` do endereco: sem isso, recarregar a tela reabriria a mesma reclamacao.
  function fechar() {
    setAberta(null);
    if (searchParams.get("abrir")) {
      const params = new URLSearchParams(searchParams);
      params.delete("abrir");
      router.replace(`${pathname}?${params}`, { scroll: false });
    }
  }

  const ordenar = searchParams.get("ordenar");
  const direcao = searchParams.get("direcao") === "desc" ? "desc" : "asc";
  const coluna = (campo, rotulo) => ({
    campo,
    rotulo,
    ordenar,
    direcao,
    aoClicar: (escolhida) => router.push(`${pathname}?${parametrosDaOrdenacao(searchParams, escolhida, ordenar, direcao)}`),
  });
  const chip = (ativo) => `rounded-full border px-3 py-1 text-xs font-medium transition-colors ${ativo ? "border-acento bg-acento/10 text-acento" : "border-borda text-suave hover:text-texto"}`;
  const total = contagem.ABERTA + contagem.ENCERRADA;

  return (
    <>
      <div className="mb-3 flex flex-wrap gap-1.5" role="group" aria-label="Filtrar as reclamações">
        {["ABERTA", "ENCERRADA"].map((s) => (
          <button key={s} type="button" onClick={() => escolher(s)} className={chip(status === s)} aria-pressed={status === s}>
            {SITUACAO[s].plural} <span className="tabular-nums text-suave">{contagem[s]}</span>
          </button>
        ))}
        <button type="button" onClick={() => escolher(null)} className={chip(status === null)} aria-pressed={status === null}>
          Todas <span className="tabular-nums text-suave">{total}</span>
        </button>
      </div>

      {linhas.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-lg border border-borda bg-superficie px-6 py-12 text-center">
          <ShieldAlert size={30} className="text-suave" />
          <p className="inline-flex items-center gap-1.5 font-medium">
            {status === "ABERTA" ? "Nenhuma reclamação aberta." : "Nenhuma reclamação da Loja 4hobby aqui."}
            {total === 0 && <BolhaDeAjuda variante="inline" texto="A reclamação nasce no pedido do Bling ou da Loja Integrada, pelo botão Abrir reclamação." />}
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-borda bg-superficie">
          <table className="w-full text-sm">
            <thead className="border-b border-borda bg-fundo text-left text-xs tracking-wide text-suave uppercase">
              <tr>
                <CabecalhoOrdenavel {...coluna("numero", "Nº")} className="w-20" />
                <CabecalhoOrdenavel {...coluna("abertaEm", "Aberta")} className="w-28" />
                <CabecalhoOrdenavel {...coluna("pedido", "Pedido")} className="w-44" />
                <CabecalhoOrdenavel {...coluna("cliente", "Cliente")} />
                <CabecalhoOrdenavel {...coluna("motivo", "Motivo")} className="w-52" />
                <CabecalhoOrdenavel {...coluna("status", "Situação")} className="w-36" />
              </tr>
            </thead>
            <tbody className="divide-y divide-borda">
              {linhas.map((linha) => (
                <tr key={linha.id} className="cursor-pointer hover:bg-fundo/60" onClick={() => setAberta(linha.id)}>
                  <td className="px-3 py-2.5 font-mono tabular-nums">
                    <button type="button" className="hover:text-acento focus-visible:underline focus-visible:outline-none" onClick={(e) => (e.stopPropagation(), setAberta(linha.id))}>
                      {linha.numero}
                    </button>
                  </td>
                  <td className="px-3 py-2.5 whitespace-nowrap text-suave tabular-nums" title={new Date(linha.abertaEm).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}>
                    {haQuanto(linha.abertaEm)}
                  </td>
                  <td className="px-3 py-2.5">
                    <span className="block font-mono">{linha.pedido.numero}</span>
                    <span className="block text-xs text-suave">{TEXTO_DO_CANAL[linha.pedido.canal] ?? linha.pedido.canal}</span>
                  </td>
                  <td className="max-w-0 truncate px-3 py-2.5" title={linha.pedido.comprador ?? ""}>
                    {linha.pedido.comprador || <span className="text-suave">Sem nome</span>}
                  </td>
                  <td className="px-3 py-2.5">
                    {TEXTO_DO_GRUPO[linha.motivo] ?? linha.motivo}
                    {linha.notas > 0 && <span className="ml-2 text-xs text-suave tabular-nums">{linha.notas === 1 ? "1 nota" : `${linha.notas} notas`}</span>}
                  </td>
                  <td className="px-3 py-2.5">
                    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                      <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${SITUACAO[linha.status].cor}`} />
                      {SITUACAO[linha.status].texto}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {aberta && <JanelaReclamacaoLoja key={aberta} id={aberta} pode={pode} resolucaoPorEngano={resolucaoPorEngano} aoFechar={fechar} />}
    </>
  );
}
