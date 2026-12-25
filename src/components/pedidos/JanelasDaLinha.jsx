"use client";

import { useEffect, useState } from "react";
import { ExternalLink, Trash2 } from "lucide-react";

import { marcarVendaComoPagaAcao } from "@/app/pedidos/acoes";
import { conferirExclusaoDaVendaAcao, excluirVendaAcao } from "@/app/pedidos/lote/acoes";
import { moeda } from "@/components/pedidos/formato";
import { propsDoFundo } from "@/lib/fundoDaJanela";

const FUNDO = "fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4";
const JANELA = "w-full max-w-md rounded-lg bg-superficie shadow-xl";
const SECUNDARIO = "rounded-md border border-borda px-3.5 py-2 text-sm font-medium transition-colors hover:bg-fundo disabled:opacity-50";
const nada = () => {};

function useEsc(aoFechar) {
  useEffect(() => {
    const tecla = (evento) => evento.key === "Escape" && aoFechar();
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [aoFechar]);
}

const Dado = ({ rotulo, children }) => (
  <div className="flex items-baseline justify-between gap-4 py-1.5 text-sm">
    <dt className="text-suave">{rotulo}</dt>
    <dd className="min-w-0 truncate text-right font-medium">{children}</dd>
  </div>
);

/**
 * "Marcar como pago" / "Desmarcar pago" (pedido do dono em 24/12/2026): pergunta antes, porque muda a situacao do
 * pedido no Bling. O Desfazer e a propria acao contraria, que fica no mesmo lugar do menu.
 */
export function JanelaMarcarPago({ linha, pago, aoFechar, aoMarcar }) {
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState(null);
  useEsc(enviando ? nada : aoFechar);
  async function confirmar() {
    setEnviando(true);
    setErro(null);
    const resposta = await marcarVendaComoPagaAcao(linha.id, pago);
    setEnviando(false);
    if (resposta?.ok) aoMarcar();
    else setErro(resposta?.erro ?? "Não foi possível mudar a situação da venda.");
  }
  return (
    <div className={FUNDO} {...propsDoFundo(enviando ? nada : aoFechar)}>
      <div role="dialog" aria-modal="true" aria-labelledby="titulo-marcar-pago" className={JANELA}>
        <div className="px-5 pt-4">
          <h2 id="titulo-marcar-pago" className="text-base font-semibold">
            {pago ? "Marcar a venda como paga" : "Desmarcar o pagamento da venda"}
          </h2>
          <dl className="mt-2 divide-y divide-borda rounded-md border border-borda px-3">
            <Dado rotulo="Venda">{linha.numeroDaVenda}</Dado>
            <Dado rotulo="Cliente">{linha.cliente?.nome ?? linha.nomeDoComprador ?? "Sem nome"}</Dado>
            <Dado rotulo="Total">{moeda.format(Number(linha.total) || 0)}</Dado>
          </dl>
          <p className="mt-3 text-sm text-suave">
            {pago
              ? "O pedido passa para “Em andamento” no Bling, a venda aparece como Paga e as contas a receber dela em aberto são recebidas com a data de hoje. Dá para desmarcar depois, no mesmo menu."
              : "O pedido volta para “Em aberto” no Bling, a venda volta a Aguardando pagamento e os recebimentos feitos ao marcar são desfeitos."}
          </p>
          {erro && (
            <p role="alert" className="mt-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
              {erro}
            </p>
          )}
        </div>
        <div className="flex items-center justify-end gap-2 px-5 py-3">
          <button type="button" onClick={aoFechar} disabled={enviando} autoFocus className={SECUNDARIO}>
            Cancelar
          </button>
          <button type="button" onClick={confirmar} disabled={enviando} className="rounded-md bg-emerald-600 px-3.5 py-2 text-sm font-semibold text-white transition-colors hover:bg-emerald-700 disabled:opacity-50">
            {enviando ? "Salvando…" : pago ? "Marcar como pago" : "Desmarcar pago"}
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * "Excluir venda" (pedido do dono em 24/12/2026, Opcao 1): mostra o numero, o cliente e o total (relidos no servidor,
 * com os impedimentos que a lista nao conhece: etiqueta e reclamacao) e so entao exclui o pedido no Bling e a venda no
 * Rise. Sem desfazer, e a janela diz. O foco nasce no Cancelar.
 */
export function JanelaExcluirVenda({ linha, aoFechar, aoExcluir }) {
  const [conferida, setConferida] = useState(null);
  const [excluindo, setExcluindo] = useState(false);
  const [erro, setErro] = useState(null);
  useEsc(excluindo ? nada : aoFechar);

  useEffect(() => {
    let vivo = true;
    conferirExclusaoDaVendaAcao(linha.id).then((resposta) => vivo && setConferida(resposta ?? { ok: false }));
    return () => {
      vivo = false;
    };
  }, [linha.id]);

  async function excluir() {
    setExcluindo(true);
    setErro(null);
    const resposta = await excluirVendaAcao(linha.id).catch(() => null);
    setExcluindo(false);
    if (resposta?.ok) aoExcluir();
    else setErro(resposta?.erro ?? "Não foi possível excluir a venda.");
  }

  const venda = conferida?.ok ? conferida.venda : { numeroDaVenda: linha.numeroDaVenda, cliente: linha.cliente?.nome ?? linha.nomeDoComprador ?? "Sem nome", total: linha.total, numero: linha.numero };
  const motivo = !conferida ? "Conferindo a venda…" : !conferida.ok ? (conferida.erro ?? "Não foi possível conferir a venda.") : conferida.motivo;

  return (
    <div className={FUNDO} {...propsDoFundo(excluindo ? nada : aoFechar)}>
      <div role="alertdialog" aria-modal="true" aria-labelledby="titulo-excluir-venda" className={JANELA}>
        <div className="px-5 pt-4">
          <h2 id="titulo-excluir-venda" className="text-base font-semibold">
            Excluir a venda {venda.numeroDaVenda}?
          </h2>
          <dl className="mt-2 divide-y divide-borda rounded-md border border-borda px-3">
            <Dado rotulo="Venda">{venda.numeroDaVenda}</Dado>
            <Dado rotulo="Cliente">{venda.cliente}</Dado>
            <Dado rotulo="Pedido no Bling">{venda.numero ?? "—"}</Dado>
            <Dado rotulo="Total">{moeda.format(venda.total ?? 0)}</Dado>
          </dl>
          <p className="mt-3 text-sm text-suave">O pedido é excluído no Bling e a venda sai do Rise.{conferida?.contas > 0 && (conferida.contas === 1 ? " A conta a receber dela é cancelada." : ` As ${conferida.contas} contas a receber dela são canceladas.`)} Não dá para desfazer.</p>
          {conferida?.ok && conferida.motivo && (
            <p role="alert" className="mt-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
              {conferida.motivo}
            </p>
          )}
          {erro && (
            <p role="alert" className="mt-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
              {erro}
            </p>
          )}
        </div>
        <div className="flex items-center justify-end gap-2 px-5 py-3">
          <button type="button" autoFocus onClick={aoFechar} disabled={excluindo} className={SECUNDARIO}>
            Cancelar
          </button>
          <button type="button" onClick={excluir} disabled={excluindo || Boolean(motivo)} title={motivo ?? undefined} className="inline-flex items-center gap-1.5 rounded-md bg-red-600 px-3.5 py-2 text-sm font-semibold text-white transition-colors hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50">
            <Trash2 size={15} aria-hidden="true" /> {excluindo ? "Excluindo…" : "Excluir venda"}
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * "Cancelar NF" (pedido do dono em 24/12/2026). A API do Bling nao cancela nota fiscal (conferido em 24/12/2026: o
 * cancelamento so existe no painel, com o motivo de pelo menos 15 letras), entao a janela mostra a nota e leva ao
 * painel do Bling. Depois que o Rise rele a venda, o icone da nota vira o "x" vermelho e a venda volta a aceitar o
 * Emitir NF e o Editar venda.
 */
export function JanelaCancelarNota({ linha, aoFechar }) {
  useEsc(aoFechar);
  return (
    <div className={FUNDO} {...propsDoFundo(aoFechar)}>
      <div role="dialog" aria-modal="true" aria-labelledby="titulo-cancelar-nota" className={JANELA}>
        <div className="px-5 pt-4">
          <h2 id="titulo-cancelar-nota" className="text-base font-semibold">
            Cancelar a nota fiscal {linha.nf?.numero ?? ""}
          </h2>
          <dl className="mt-2 divide-y divide-borda rounded-md border border-borda px-3">
            <Dado rotulo="Nota fiscal">{linha.nf?.numero ?? "—"}</Dado>
            <Dado rotulo="Venda">{linha.numeroDaVenda}</Dado>
            <Dado rotulo="Cliente">{linha.cliente?.nome ?? linha.nomeDoComprador ?? "Sem nome"}</Dado>
          </dl>
          <p className="mt-3 text-sm text-suave">
            O cancelamento é feito no painel do Bling, que pede o motivo (pelo menos 15 letras) e envia à Sefaz. Depois disso o Rise relê a venda sozinho em até 5 minutos: a nota aparece cancelada e a venda volta a aceitar Emitir NF e Editar venda.
          </p>
        </div>
        <div className="flex items-center justify-end gap-2 px-5 py-3">
          <button type="button" onClick={aoFechar} className={SECUNDARIO}>
            Fechar
          </button>
          <a href={linha.nf.noBling} target="_blank" rel="noreferrer" onClick={aoFechar} autoFocus className="inline-flex items-center gap-1.5 rounded-md bg-acento px-3.5 py-2 text-sm font-semibold text-white transition-colors hover:bg-acento/90">
            <ExternalLink size={15} aria-hidden="true" /> Abrir a nota no Bling
          </a>
        </div>
      </div>
    </div>
  );
}
