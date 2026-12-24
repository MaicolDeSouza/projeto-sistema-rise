"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Printer, ShoppingCart } from "lucide-react";

import { cancelarEtiquetaDoEnvialiAcao, gerarEtiquetaDoEnvialiAcao, prepararEtiquetaDoEnvialiAcao } from "@/app/pedidos/acoes";
import { propsDoFundo } from "@/lib/fundoDaJanela";

import { moeda } from "./formato";

const BOTAO = "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium whitespace-nowrap transition-[background-color,scale] duration-150 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50 disabled:active:scale-100";
const PRINCIPAL = `${BOTAO} bg-acento text-white hover:bg-acento/90`;
const SECUNDARIO = `${BOTAO} border border-borda bg-superficie hover:bg-fundo`;
const PERIGOSO = `${BOTAO} border border-red-200 bg-superficie text-red-700 hover:bg-red-50`;

/**
 * Os botoes da etiqueta do Enviali na venda da Loja Integrada (desenho aprovado pelo dono em 24/12/2026): "Gerar etiqueta"
 * antes; "Cancelar etiqueta" + "Imprimir etiqueta" depois. Gerar mostra servico, preco e saldo antes de confirmar; cancelar
 * avisa que leva ate 2 dias uteis. Com a trava ENVIALI_ETIQUETA desligada (como nasce) ficam apagados com o motivo.
 */
export default function EtiquetaDoEnviali({ pedido, enviali, postado = false }) {
  const router = useRouter();
  const [janela, setJanela] = useState(null); // { tipo: "gerar", ...cotacao } | { tipo: "cancelar" }
  const [erro, setErro] = useState(null);
  const [ocupado, iniciar] = useTransition();
  if (!enviali) return null;

  const etiqueta = enviali.etiqueta;
  const motivo = !enviali.peloEnviali ? "Esta venda não vai pelo Enviali." : (enviali.erro ?? (enviali.liberado ? null : enviali.motivo));
  const fechar = () => setJanela(null);

  function preparar() {
    setErro(null);
    iniciar(async () => {
      const resposta = await prepararEtiquetaDoEnvialiAcao(pedido.id).catch(() => null);
      if (!resposta?.ok) return setErro(resposta?.erro ?? "Não foi possível cotar no Enviali.");
      setJanela({ tipo: "gerar", ...resposta });
    });
  }

  function confirmar() {
    iniciar(async () => {
      const resposta = janela.tipo === "gerar" ? await gerarEtiquetaDoEnvialiAcao(pedido.id, janela.preco).catch(() => null) : await cancelarEtiquetaDoEnvialiAcao(pedido.id).catch(() => null);
      if (!resposta?.ok) setErro(resposta?.erro ?? "Não foi possível concluir no Enviali.");
      setJanela(null);
      router.refresh();
    });
  }

  const semSaldo = janela?.tipo === "gerar" && (janela.saldo === null || janela.saldo < janela.preco);

  return (
    <>
      {!etiqueta ? (
        <button type="button" onClick={preparar} disabled={Boolean(motivo) || ocupado} title={motivo ?? "Cota no Enviali e mostra o valor antes de gerar"} className={PRINCIPAL}>
          {ocupado ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <ShoppingCart size={15} aria-hidden="true" />}
          Gerar etiqueta
        </button>
      ) : (
        <>
          {!postado && (
            <button type="button" onClick={() => setJanela({ tipo: "cancelar" })} disabled={Boolean(motivo) || ocupado} title={motivo ?? "Cancela a etiqueta no Enviali; pergunta antes"} className={PERIGOSO}>
              Cancelar etiqueta
            </button>
          )}
          {motivo || postado ? (
            <button type="button" disabled title={motivo ?? "Pacote já postado."} className={PRINCIPAL}>
              <Printer size={14} aria-hidden="true" /> Imprimir etiqueta
            </button>
          ) : (
            <a href={`/api/pedidos/${pedido.id}/etiqueta-enviali`} target="_blank" rel="noreferrer" className={PRINCIPAL}>
              <Printer size={14} aria-hidden="true" /> Imprimir etiqueta
            </a>
          )}
        </>
      )}
      {erro && (
        <p role="alert" className="w-full text-right text-sm text-red-600">
          {erro}
        </p>
      )}

      {janela && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" {...propsDoFundo(fechar)}>
          <div role="alertdialog" aria-modal="true" aria-labelledby="titulo-enviali" className="w-full max-w-md rounded-lg bg-superficie p-5 shadow-xl">
            <h3 id="titulo-enviali" className="text-base font-semibold">
              {janela.tipo === "gerar" ? "Gerar etiqueta no Enviali?" : "Cancelar a etiqueta do Enviali?"}
            </h3>
            {janela.tipo === "gerar" ? (
              <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                <dt className="text-suave">Venda</dt>
                <dd>{pedido.numeroDaVenda} · pedido {pedido.numero}</dd>
                <dt className="text-suave">Serviço</dt>
                <dd>{janela.servico}{janela.prazo ? ` · ${janela.prazo} ${janela.prazo === "1" ? "dia" : "dias"}` : ""}</dd>
                <dt className="text-suave">Valor da etiqueta</dt>
                <dd className="font-semibold tabular-nums">{moeda.format(janela.preco)}</dd>
                <dt className="text-suave">Saldo do Enviali</dt>
                <dd className={`tabular-nums ${semSaldo ? "font-semibold text-red-700" : ""}`}>{janela.saldo === null ? "não foi possível ler" : moeda.format(janela.saldo)}</dd>
              </dl>
            ) : (
              <p className="mt-3 text-sm">
                Venda {pedido.numeroDaVenda} · etiqueta {etiqueta?.servico ?? ""} {etiqueta?.rastreio ?? ""}. O Enviali leva até 2 dias úteis para cancelar e o valor volta ao saldo depois.
              </p>
            )}
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={fechar} autoFocus className={SECUNDARIO}>
                Voltar
              </button>
              <button type="button" onClick={confirmar} disabled={ocupado || semSaldo} title={semSaldo ? "Saldo do Enviali insuficiente" : undefined} className={janela.tipo === "gerar" ? PRINCIPAL : PERIGOSO}>
                {ocupado && <Loader2 size={14} className="animate-spin" aria-hidden="true" />}
                {janela.tipo === "gerar" ? "Gerar etiqueta" : "Cancelar etiqueta"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
