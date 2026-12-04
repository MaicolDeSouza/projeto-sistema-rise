"use client";

import { useEffect, useState, useTransition } from "react";
import { Loader2 } from "lucide-react";

import { abrirReclamacaoLojaAcao } from "@/app/atendimento/acoes-loja";
import { CLASSE_CAMPO } from "@/components/cadastros/Campo";
import Pergunta from "@/components/compras/Pergunta";
import { propsDoFundo } from "@/lib/fundoDaJanela";
import { GRUPOS, TEXTO_DO_GRUPO } from "@/lib/pedidos/reclamacoesTextos";

const BOTAO = "inline-flex items-center gap-1.5 rounded-md px-3 py-2 text-sm font-medium transition-[background-color,opacity,transform] duration-150 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50";

/**
 * Abrir a reclamacao de um pedido da Loja 4hobby (Bling ou Loja Integrada): o motivo e o que o cliente disse. Depois de
 * aberta, a historia segue na janela do Pos-venda. Texto digitado e nao enviado pergunta antes de sair.
 */
export default function JanelaAbrirReclamacaoLoja({ pedidoId, numeroDoPedido, aoFechar }) {
  const [grupo, setGrupo] = useState("");
  const [descricao, setDescricao] = useState("");
  const [erro, setErro] = useState(null);
  const [saindo, setSaindo] = useState(false);
  const [pendente, iniciar] = useTransition();

  const fechar = () => {
    if (pendente) return;
    if (descricao.trim()) setSaindo(true);
    else aoFechar();
  };

  // Esc: o do "Sair sem salvar?" (captura) ja vence quando ele esta aberto.
  useEffect(() => {
    if (saindo) return undefined;
    const ouvir = (evento) => {
      if (evento.key !== "Escape") return;
      evento.stopPropagation();
      fechar();
    };
    document.addEventListener("keydown", ouvir);
    return () => document.removeEventListener("keydown", ouvir);
  });

  function abrir() {
    setErro(null);
    iniciar(async () => {
      const resposta = await abrirReclamacaoLojaAcao(pedidoId, grupo, descricao);
      if (!resposta?.ok) return setErro(resposta?.erro ?? "Não foi possível abrir.");
      aoFechar();
    });
  }

  const motivo = !grupo ? "Escolha o motivo" : !descricao.trim() ? "Conte o que o cliente disse" : undefined;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/50 p-4 pt-24" {...propsDoFundo(fechar)}>
      <section role="dialog" aria-modal="true" aria-label="Abrir reclamação" className="w-full max-w-md rounded-lg border border-borda bg-superficie p-5 shadow-2xl">
        <h2 className="font-semibold">Abrir reclamação do pedido {numeroDoPedido}</h2>
        <label className="mt-4 block text-sm font-semibold">
          Motivo
          <select value={grupo} onChange={(e) => setGrupo(e.target.value)} autoFocus className={`${CLASSE_CAMPO} border-borda`}>
            <option value="">Escolha…</option>
            {GRUPOS.map((g) => (
              <option key={g} value={g}>
                {TEXTO_DO_GRUPO[g]}
              </option>
            ))}
          </select>
        </label>
        <label className="mt-3 block text-sm font-semibold">
          O que o cliente disse
          <textarea rows={4} value={descricao} onChange={(e) => setDescricao(e.target.value)} className={`${CLASSE_CAMPO} border-borda font-normal`} />
        </label>
        {erro && (
          <p role="alert" className="mt-3 text-sm text-red-600">
            {erro}
          </p>
        )}
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={fechar} className={`${BOTAO} border border-borda hover:bg-fundo`}>
            Cancelar
          </button>
          <button type="button" onClick={abrir} disabled={pendente || Boolean(motivo)} title={motivo} className={`${BOTAO} bg-acento font-semibold text-white hover:bg-acento/90`}>
            {pendente && <Loader2 size={14} className="animate-spin" aria-hidden="true" />}
            Abrir reclamação
          </button>
        </div>
      </section>
      {saindo && (
        <Pergunta titulo="Sair sem salvar?" confirmar="Sair sem salvar" recuar="Continuar editando" destrutiva aoRecuar={() => setSaindo(false)} aoConfirmar={aoFechar}>
          O que você escreveu ainda não foi guardado.
        </Pergunta>
      )}
    </div>
  );
}
