"use client";

import { useState, useTransition } from "react";
import { Check, ExternalLink, History, Mail, MessageSquareWarning, PackageCheck } from "lucide-react";

import { marcarEmSeparacaoAcao } from "@/app/pedidos/acoes";
import { reenviarEmailDaNotaAcao } from "@/app/pedidos/conferencia/acoes";
import JanelaAbrirReclamacaoLoja from "@/components/posVenda/JanelaAbrirReclamacaoLoja";
import { avisoDoEmail, podeReenviarEmail } from "@/lib/conferencia/telaDosPassos";

import { abrirNoCanal, linkNoBling, linkNoCanal } from "./formato";
import { BotaoClonarVenda, BotaoEditarVenda } from "./rascunho/BotoesDoRascunho";

const QUE_SEPARAM = new Set(["PAGO", "AGUARDANDO_PECAS", "EM_SEPARACAO"]);

/**
 * O rodape do pedido. A unica acao de estado e "Marcar em separação" (ou Desmarcar), em destaque; os links para o canal
 * e para o Bling ficam discretos. A nota sai pela conferencia (entrega 3a); aqui fica so o "Reenviar e-mail da nota", com a
 * nota autorizada da venda conferida do Bling ou da LI, e o aviso ambar quando o e-mail nao saiu.
 * "Abrir reclamação" (Pos-venda, 04/12/2026) so existe na venda do Bling e da Loja Integrada, com peso de link: a do ML
 * nasce no ML. Com uma reclamacao ja aberta no pedido, o lugar do botao e o selo que leva a ela.
 */
export default function RodapeDoPedido({ pedido, podeSeparar, podeConferir = false, reclamacaoLoja = null, podeReclamar = false, podeClonar = false, edicao = null }) {
  const [erro, setErro] = useState(null);
  const [emailEnviado, setEmailEnviado] = useState(false);
  const [enviandoEmail, iniciarEmail] = useTransition();
  const [reclamando, setReclamando] = useState(false);
  const daLoja = pedido.canal === "BLING" || pedido.canal === "LOJA_INTEGRADA";
  const [ocupado, iniciar] = useTransition();
  const ligado = pedido.emSeparacao || pedido.status === "EM_SEPARACAO";
  const statusPermite = QUE_SEPARAM.has(pedido.status);
  const motivo = !podeSeparar ? "Sem permissão para marcar separação" : !statusPermite ? "Só um pedido pago pode entrar em separação" : undefined;
  const noCanal = linkNoCanal(pedido);
  const noBling = pedido.origem !== "BLING" ? linkNoBling(pedido) : null;
  const link = "inline-flex items-center gap-1.5 rounded-md px-2.5 py-2 text-sm text-suave transition-colors hover:bg-fundo hover:text-texto";

  const conferencia = pedido.conferencia;
  const comEmail = Boolean(conferencia?.id) && podeReenviarEmail(pedido.canal, conferencia?.nota);
  const avisoEmail = comEmail && !emailEnviado ? avisoDoEmail(conferencia.nota) : null;

  function reenviarEmail() {
    setErro(null);
    iniciarEmail(async () => {
      try {
        const resultado = await reenviarEmailDaNotaAcao(conferencia.id);
        if (resultado?.ok) setEmailEnviado(true);
        else setErro(resultado?.erro ?? "Não foi possível enviar o e-mail.");
      } catch {
        setErro("Não foi possível enviar o e-mail.");
      }
    });
  }

  function alternar() {
    setErro(null);
    iniciar(async () => {
      const resultado = await marcarEmSeparacaoAcao(pedido.id, !ligado);
      if (!resultado?.ok) setErro(resultado?.erro ?? "Não foi possível mudar.");
    });
  }

  return (
    <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap items-center gap-1">
        {noCanal && (
          <a href={noCanal} target="_blank" rel="noreferrer" className={link}>
            <ExternalLink size={14} aria-hidden="true" /> {abrirNoCanal(pedido.origem)}
          </a>
        )}
        {noBling && (
          <a href={noBling} target="_blank" rel="noreferrer" className={link}>
            <ExternalLink size={14} aria-hidden="true" /> Abrir no Bling
          </a>
        )}
        {daLoja && reclamacaoLoja && (
          <a
            href={`/atendimento?canal=loja&abrir=${reclamacaoLoja.id}`}
            title="Abrir a reclamação deste pedido"
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-sm font-medium transition-colors ${reclamacaoLoja.status === "ABERTA" ? "bg-amber-100 text-amber-800 hover:bg-amber-200" : "border border-borda text-suave hover:text-texto"}`}
          >
            <MessageSquareWarning size={14} aria-hidden="true" /> Reclamação {reclamacaoLoja.numero}
            {reclamacaoLoja.status === "ABERTA" ? "" : " (encerrada)"}
          </a>
        )}
        {daLoja &&
          (reclamacaoLoja?.status === "ABERTA" ? null : (
            <button type="button" onClick={() => setReclamando(true)} disabled={!podeReclamar} title={podeReclamar ? undefined : "Sem permissão para abrir reclamações"} className={`${link} disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent disabled:hover:text-suave`}>
              <MessageSquareWarning size={14} aria-hidden="true" /> Abrir reclamação
            </button>
          ))}
        {/* "Clonar venda" (23/12/2026): a venda de qualquer canal vira um rascunho editavel; esta nao muda. */}
        {podeClonar && <BotaoClonarVenda pedidoId={pedido.id} className={link} />}
        {/* "Editar venda" (23/12/2026): so a venda do Bling; a de loja nao se edita (regra do dono) e nem mostra o botao. */}
        {edicao && <BotaoEditarVenda pedidoId={pedido.id} motivo={edicao.motivo} className={link} />}
        {edicao?.ultima && (
          <a href={`/pedidos/rascunhos/${edicao.ultima.numero}`} title="A última alteração salva no Bling por esta tela; lá fica o Desfazer" className={link}>
            <History size={14} aria-hidden="true" /> {edicao.ultima.desfeita ? "Alteração desfeita" : "Última alteração"}
          </a>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {erro && (
          <span role="alert" className="text-sm text-red-600">
            {erro}
          </span>
        )}
        {avisoEmail && (
          <span className="max-w-xs truncate text-sm text-amber-700" title={avisoEmail}>
            {avisoEmail}
          </span>
        )}
        {comEmail && (
          <button
            type="button"
            onClick={reenviarEmail}
            disabled={!podeConferir || enviandoEmail || emailEnviado}
            title={!podeConferir ? "Sem permissão para conferir vendas" : emailEnviado ? "E-mail enviado ao cliente" : undefined}
            className="inline-flex items-center gap-1.5 rounded-md border border-borda px-3 py-2 text-sm font-medium transition-[background-color,scale] duration-150 hover:bg-fundo active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50 disabled:active:scale-100"
          >
            {emailEnviado ? <Check size={15} aria-hidden="true" className="text-emerald-700" /> : <Mail size={15} aria-hidden="true" />}
            {enviandoEmail ? "Enviando…" : emailEnviado ? "E-mail enviado" : "Reenviar e-mail da nota"}
          </button>
        )}
        <button
          type="button"
          onClick={alternar}
          disabled={Boolean(motivo) || ocupado}
          title={motivo}
          aria-pressed={ligado}
          className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-2 text-sm font-semibold transition-[background-color,transform,opacity] duration-150 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50 ${
            ligado ? "border border-borda bg-superficie text-texto hover:bg-fundo" : "bg-acento text-white hover:bg-acento/90"
          }`}
        >
          <PackageCheck size={16} aria-hidden="true" />
          {ocupado ? "Salvando…" : ligado ? "Desmarcar separação" : "Marcar em separação"}
        </button>
      </div>
      {reclamando && <JanelaAbrirReclamacaoLoja pedidoId={pedido.id} numeroDoPedido={pedido.numero} aoFechar={() => setReclamando(false)} />}
    </div>
  );
}
