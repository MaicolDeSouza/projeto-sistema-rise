"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Loader2, Paperclip } from "lucide-react";

import { propsDoFundo } from "@/lib/fundoDaJanela";

const ITEM = "block w-full px-3 py-1.5 text-left text-sm whitespace-nowrap transition-colors hover:bg-fundo focus-visible:bg-fundo focus-visible:outline-none";

/**
 * O fim da linha de uma parcela (desenho aprovado pelo dono em 25/12/2026): o liga/desliga "Pago" e, ao lado, o clipe do
 * comprovante. Os dois gravam na hora (na venda nova, o Pago espera o Confirmar) e o desfazer do Pago e desliga-lo. O clipe nao
 * depende do Pago: cinza sem comprovante (o clique escolhe o arquivo), verde com ele (o clique abre as opcoes).
 *
 * Com `valorPago` (so na venda que ja existe, 27/12/2026), ligar o Pago de uma parcela sem comprovante abre a janela que
 * convida a anexa-lo. A parcela ja esta paga nessa hora: "Adicionar depois" so fecha.
 *
 * `aoMudar(pago)` e as acoes do `comprovante` devolvem `{ ok, erro }`; a recusa aparece embaixo, na propria linha.
 */
export default function PagoDaParcela({ rotulo, ligado = false, valorPago = null, motivo = null, dica = null, aoMudar, anexo = null, motivoDoClipe = null, aoAnexar, aoExcluir }) {
  const [ocupado, setOcupado] = useState(null); // pago | clipe
  const [erro, setErro] = useState(null);
  const [menu, setMenu] = useState(null); // a posicao do menu do clipe, na tela
  const [excluindo, setExcluindo] = useState(false);
  const [convite, setConvite] = useState(false); // a janela "Adicione o comprovante", logo depois do Pago
  const campo = useRef(null);
  const nome = rotulo.toLowerCase();

  useEffect(() => {
    if (!menu) return undefined;
    const fechar = () => setMenu(null);
    const aoTeclar = (evento) => evento.key === "Escape" && fechar();
    window.addEventListener("keydown", aoTeclar);
    window.addEventListener("scroll", fechar, true);
    return () => {
      window.removeEventListener("keydown", aoTeclar);
      window.removeEventListener("scroll", fechar, true);
    };
  }, [menu]);
  useEffect(() => {
    if (!convite) return undefined;
    const aoTeclar = (evento) => evento.key === "Escape" && setConvite(false);
    window.addEventListener("keydown", aoTeclar);
    return () => window.removeEventListener("keydown", aoTeclar);
  }, [convite]);

  async function mudarPago() {
    const resposta = await rodar("pago", () => aoMudar(!ligado));
    if (!ligado && valorPago && resposta?.ok && !anexo && !motivoDoClipe) setConvite(true);
  }
  async function rodar(qual, acao) {
    setErro(null);
    setOcupado(qual);
    const resposta = await acao();
    setOcupado(null);
    if (resposta?.ok === false) setErro(resposta.erro ?? "Não foi possível concluir.");
    return resposta;
  }
  const escolher = () => {
    setMenu(null);
    campo.current?.click();
  };
  const clicarNoClipe = (evento) => {
    if (!anexo) return escolher();
    const { right, bottom } = evento.currentTarget.getBoundingClientRect();
    setMenu({ top: bottom + 4, left: Math.max(8, right - 190) });
  };

  return (
    <span className="flex min-w-0 flex-wrap items-center justify-end gap-x-2 gap-y-1">
      <button
        type="button"
        role="switch"
        aria-checked={ligado}
        aria-label={`${rotulo} paga`}
        aria-busy={ocupado === "pago"}
        disabled={Boolean(motivo) || Boolean(ocupado)}
        title={motivo ?? dica ?? (ligado ? "Paga. Desligar desfaz o recebimento" : "Marcar esta parcela como paga")}
        onClick={mudarPago}
        className={`relative h-6 w-11 shrink-0 rounded-full transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-acento focus-visible:ring-offset-1 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 ${ligado ? "bg-emerald-600" : "bg-slate-300"}`}
      >
        <span className={`absolute top-0.5 left-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-white shadow-sm transition-transform duration-150 ${ligado ? "translate-x-5" : ""}`}>
          {ocupado === "pago" && <Loader2 size={12} className="animate-spin text-suave" aria-hidden="true" />}
        </span>
      </button>
      <button
        type="button"
        onClick={clicarNoClipe}
        disabled={Boolean(ocupado) || (Boolean(motivoDoClipe) && !anexo)}
        title={anexo ? `Comprovante: ${anexo.nomeOriginal}` : (motivoDoClipe ?? "Anexar o comprovante de pagamento")}
        aria-label={anexo ? `Comprovante da ${nome}: ${anexo.nomeOriginal}` : `Anexar o comprovante da ${nome}`}
        aria-haspopup={anexo ? "menu" : undefined}
        aria-expanded={anexo ? Boolean(menu) : undefined}
        className={`-m-1 shrink-0 rounded p-2 transition-colors hover:bg-fundo focus-visible:outline-2 focus-visible:outline-acento disabled:cursor-not-allowed disabled:opacity-50 ${anexo ? "text-emerald-600" : "text-slate-400 hover:text-texto"}`}
      >
        {ocupado === "clipe" ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Paperclip size={16} aria-hidden="true" />}
      </button>
      <input
        ref={campo}
        type="file"
        hidden
        accept="application/pdf,image/*"
        aria-label={`Comprovante da ${nome}`}
        onChange={(evento) => {
          const arquivo = evento.target.files?.[0];
          evento.target.value = "";
          if (arquivo) rodar("clipe", () => aoAnexar(arquivo, anexo));
        }}
      />
      {erro && (
        <span role="alert" className="basis-full text-right text-xs text-red-700">
          {erro}
        </span>
      )}

      {menu && (
        // `fixed`, na posicao do clipe: a caixa do cartao cortaria o que passa dela.
        <>
          <span className="fixed inset-0 z-40" aria-hidden="true" onClick={() => setMenu(null)} />
          <span role="menu" style={menu} className="fixed z-50 w-[190px] rounded-md border border-borda bg-superficie py-1 text-left shadow-lg">
            <a role="menuitem" href={`/api/pedidos/anexos/${anexo.id}`} target="_blank" rel="noreferrer" onClick={() => setMenu(null)} className={ITEM}>
              Abrir comprovante
            </a>
            <button type="button" role="menuitem" onClick={escolher} disabled={Boolean(motivoDoClipe)} title={motivoDoClipe ?? undefined} className={`${ITEM} disabled:opacity-50`}>
              Trocar comprovante
            </button>
            <button
              type="button"
              role="menuitem"
              disabled={Boolean(motivoDoClipe)}
              title={motivoDoClipe ?? undefined}
              onClick={() => {
                setMenu(null);
                setExcluindo(true);
              }}
              className={`${ITEM} text-red-700 disabled:opacity-50`}
            >
              Excluir comprovante
            </button>
          </span>
        </>
      )}
      {convite && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" {...propsDoFundo(() => setConvite(false))}>
          <div role="alertdialog" aria-modal="true" aria-labelledby="titulo-parcela-paga" aria-describedby="texto-parcela-paga" className="w-full max-w-md rounded-lg bg-superficie text-left shadow-xl">
            <div className="flex items-start gap-3 px-5 pt-5 pb-4">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white">
                <Check size={20} strokeWidth={2.5} aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <h2 id="titulo-parcela-paga" className="text-base font-semibold tabular-nums">
                  {rotulo} paga: {valorPago}
                </h2>
                <p id="texto-parcela-paga" className="mt-1 text-sm text-suave">
                  Adicione o comprovante de pagamento.
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 border-t border-borda px-5 py-3">
              <button type="button" onClick={() => setConvite(false)} className="rounded-md border border-borda px-3.5 py-2 text-sm font-medium transition-colors hover:bg-fundo">
                Adicionar depois
              </button>
              <button
                type="button"
                autoFocus
                onClick={() => {
                  setConvite(false);
                  escolher();
                }}
                className="inline-flex items-center gap-1.5 rounded-md bg-acento px-3.5 py-2 text-sm font-semibold text-white transition-opacity hover:opacity-90"
              >
                <Paperclip size={15} aria-hidden="true" /> Adicionar comprovante
              </button>
            </div>
          </div>
        </div>
      )}
      {excluindo && anexo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" {...propsDoFundo(() => setExcluindo(false))}>
          <div role="alertdialog" aria-modal="true" aria-labelledby="titulo-excluir-comprovante" className="w-full max-w-md rounded-lg bg-superficie text-left shadow-xl">
            <h2 id="titulo-excluir-comprovante" className="border-b border-borda px-5 py-3 text-base font-semibold">
              Excluir este comprovante?
            </h2>
            <p className="px-5 py-4 text-sm">
              <strong className="break-all">{anexo.nomeOriginal}</strong> sai da venda e da conta a receber de vez.
            </p>
            <div className="flex items-center justify-end gap-2 border-t border-borda px-5 py-3">
              <button type="button" autoFocus onClick={() => setExcluindo(false)} className="rounded-md px-3 py-2 text-sm text-suave transition-colors hover:bg-fundo hover:text-texto">
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => {
                  setExcluindo(false);
                  rodar("clipe", () => aoExcluir(anexo));
                }}
                className="rounded-md bg-red-600 px-3.5 py-2 text-sm font-semibold text-white transition-colors hover:bg-red-700"
              >
                Excluir comprovante
              </button>
            </div>
          </div>
        </div>
      )}
    </span>
  );
}
