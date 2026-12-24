"use client";

import { useState, useTransition } from "react";
import { Check, ExternalLink, FileDown, History, Link2, Mail, MessageCircle, MessageSquareWarning, MoreVertical, PackageCheck, Pencil } from "lucide-react";

import { linkPublicoDaVendaAcao, marcarEmSeparacaoAcao } from "@/app/pedidos/acoes";
import { reenviarEmailDaNotaAcao } from "@/app/pedidos/conferencia/acoes";
import JanelaAbrirReclamacaoLoja from "@/components/posVenda/JanelaAbrirReclamacaoLoja";
import { avisoDoEmail, podeReenviarEmail } from "@/lib/conferencia/telaDosPassos";
import { linkDoWhatsApp } from "@/lib/propostas/regras";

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
  const [menu, setMenu] = useState(false);
  const [copiado, setCopiado] = useState(false);
  const [criandoLink, iniciarLink] = useTransition();
  const daLoja = pedido.canal === "BLING" || pedido.canal === "LOJA_INTEGRADA";
  const [ocupado, iniciar] = useTransition();
  const ligado = pedido.emSeparacao || pedido.status === "EM_SEPARACAO";
  const statusPermite = QUE_SEPARAM.has(pedido.status);
  const motivo = !podeSeparar ? "Sem permissão para marcar separação" : !statusPermite ? "Só um pedido pago pode entrar em separação" : undefined;
  const noCanal = linkNoCanal(pedido);
  const noBling = pedido.origem !== "BLING" ? linkNoBling(pedido) : null;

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

  // Link publico e WhatsApp (24/12/2026): o link e criado no 1o clique e nunca muda; o WhatsApp abre a conversa com ele.
  const telefone = pedido.cliente?.telefone ?? pedido.telefoneDoComprador ?? null;
  const temWhatsApp = Boolean(linkDoWhatsApp(telefone, "x"));
  const copiarLink = () =>
    iniciarLink(async () => {
      setErro(null);
      const resposta = await linkPublicoDaVendaAcao(pedido.id);
      if (!resposta?.ok) return setErro(resposta?.erro ?? "Não foi possível criar o link.");
      try {
        await navigator.clipboard.writeText(resposta.url);
        setCopiado(true);
        setTimeout(() => setCopiado(false), 2500);
      } catch {
        window.prompt("Copie o link:", resposta.url);
      }
    });
  const abrirWhatsApp = () => {
    // A aba abre no clique (depois da espera o navegador a bloquearia) e recebe o endereco quando o link chega.
    const aba = window.open("about:blank", "_blank");
    iniciarLink(async () => {
      setErro(null);
      const resposta = await linkPublicoDaVendaAcao(pedido.id);
      if (!resposta?.ok) {
        aba?.close();
        return setErro(resposta?.erro ?? "Não foi possível criar o link.");
      }
      const nome = String(pedido.cliente?.nome ?? pedido.nomeDoComprador ?? "").split(" ")[0];
      const destino = linkDoWhatsApp(telefone, `${nome ? `Olá, ${nome}!` : "Olá!"} Segue o pedido de venda ${pedido.numeroDaVenda} da 4hobby: ${resposta.url}`);
      if (aba) aba.location.href = destino;
      else window.open(destino, "_blank", "noopener");
    });
  };
  const secundario = "inline-flex items-center gap-1.5 rounded-md px-2.5 py-2 text-sm text-texto transition-colors hover:bg-fundo disabled:cursor-not-allowed disabled:text-suave disabled:opacity-60 disabled:hover:bg-transparent";
  const itemDoMenu = "flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-texto transition-colors hover:bg-fundo";

  /* A barra de acoes no desenho da proposta (pedido do dono em 24/12/2026): a acao de estado a esquerda, no meio o link
     publico, o WhatsApp e o canal, os tres pontinhos com o resto, e o Gerar PDF a direita. */
  return (
    <div className="mt-4 flex flex-wrap items-center gap-1.5 rounded-lg border border-borda bg-superficie px-4 py-2.5">
      <button
        type="button"
        onClick={alternar}
        disabled={Boolean(motivo) || ocupado}
        title={motivo}
        aria-pressed={ligado}
        className={`inline-flex items-center gap-1.5 rounded px-4 py-2 text-sm font-medium transition-[background-color,transform,opacity] duration-150 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50 ${
          ligado ? "border border-borda bg-superficie text-texto hover:bg-fundo" : "bg-acento text-white hover:bg-acento/90"
        }`}
      >
        <PackageCheck size={16} aria-hidden="true" />
        {ocupado ? "Salvando…" : ligado ? "Desmarcar separação" : "Marcar em separação"}
      </button>
      <span className="mx-1 h-6 w-px bg-borda" aria-hidden="true" />
      <button type="button" onClick={copiarLink} disabled={criandoLink} title="Copiar o link que o cliente abre sem login (o pedido de venda, como no PDF)" className={secundario}>
        {copiado ? <Check size={16} aria-hidden="true" className="text-emerald-600" /> : <Link2 size={16} aria-hidden="true" />} {copiado ? "Link copiado" : "Link público"}
      </button>
      <button type="button" onClick={abrirWhatsApp} disabled={criandoLink || !temWhatsApp} title={temWhatsApp ? "Enviar o link pelo WhatsApp" : "Sem telefone do cliente"} className={secundario}>
        <MessageCircle size={16} aria-hidden="true" /> WhatsApp
      </button>
      {noCanal && (
        <a href={noCanal} target="_blank" rel="noreferrer" className={secundario}>
          <ExternalLink size={15} aria-hidden="true" /> {abrirNoCanal(pedido.origem)}
        </a>
      )}
      <div className="relative">
        <button type="button" onClick={() => setMenu((aberto) => !aberto)} aria-label="Mais ações da venda" aria-expanded={menu} title="Mais ações" className="rounded-md p-2 text-suave transition-colors hover:bg-fundo hover:text-texto">
          <MoreVertical size={18} aria-hidden="true" />
        </button>
        {menu && (
          <div className="absolute bottom-full left-0 z-20 mb-1 w-60 rounded-md border border-borda bg-superficie py-1 shadow-lg" onMouseLeave={() => setMenu(false)}>
            {/* "Editar venda" (23/12/2026): so a venda do Bling; a de loja nao se edita (regra do dono). */}
            {edicao ? (
              <BotaoEditarVenda pedidoId={pedido.id} motivo={edicao.motivo} className={itemDoMenu} />
            ) : (
              <button type="button" disabled title={podeClonar ? "Venda de loja (Mercado Livre, Loja Integrada, Shopee) não é editada: use o Clonar venda." : "Sem permissão para editar vendas"} className={`${itemDoMenu} cursor-not-allowed opacity-50`}>
                <Pencil size={14} aria-hidden="true" /> Editar venda
              </button>
            )}
            {/* "Clonar venda" (23/12/2026): a venda de qualquer canal vira uma venda nova editavel; esta nao muda. */}
            {podeClonar && <BotaoClonarVenda pedidoId={pedido.id} className={itemDoMenu} />}
            {noBling && (
              <a href={noBling} target="_blank" rel="noreferrer" className={itemDoMenu}>
                <ExternalLink size={14} aria-hidden="true" /> Abrir no Bling
              </a>
            )}
            {edicao?.ultima && (
              <a href={`/pedidos/rascunhos/${edicao.ultima.numero}`} title="A última alteração salva no Bling por esta tela; lá fica o Desfazer" className={itemDoMenu}>
                <History size={14} aria-hidden="true" /> {edicao.ultima.desfeita ? "Alteração desfeita" : "Última alteração"}
              </a>
            )}
            {daLoja && reclamacaoLoja?.status !== "ABERTA" && (
              <button
                type="button"
                onClick={() => (setMenu(false), setReclamando(true))}
                disabled={!podeReclamar}
                title={podeReclamar ? undefined : "Sem permissão para abrir reclamações"}
                className={`${itemDoMenu} disabled:cursor-not-allowed disabled:opacity-50`}
              >
                <MessageSquareWarning size={14} aria-hidden="true" /> Abrir reclamação
              </button>
            )}
          </div>
        )}
      </div>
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
      <div className="ml-auto flex items-center gap-2">
        {comEmail && (
          <button
            type="button"
            onClick={reenviarEmail}
            disabled={!podeConferir || enviandoEmail || emailEnviado}
            title={!podeConferir ? "Sem permissão para conferir vendas" : emailEnviado ? "E-mail enviado ao cliente" : undefined}
            className="inline-flex items-center gap-1.5 rounded-md border border-borda px-3 py-1.5 text-sm font-medium transition-[background-color,scale] duration-150 hover:bg-fundo active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50 disabled:active:scale-100"
          >
            {emailEnviado ? <Check size={15} aria-hidden="true" className="text-emerald-700" /> : <Mail size={15} aria-hidden="true" />}
            {enviandoEmail ? "Enviando…" : emailEnviado ? "E-mail enviado" : "Reenviar e-mail da nota"}
          </button>
        )}
        <a
          href={`/api/pedidos/${pedido.id}/pdf`}
          target="_blank"
          rel="noopener"
          title="Abrir o PDF do pedido de venda"
          className="inline-flex items-center gap-1.5 rounded-md border border-acento px-3.5 py-1.5 text-sm font-semibold whitespace-nowrap text-acento transition-[background-color,transform] duration-150 hover:bg-acento/5 active:scale-[0.97]"
        >
          <FileDown size={15} aria-hidden="true" /> Gerar PDF
        </a>
      </div>
      {reclamando && <JanelaAbrirReclamacaoLoja pedidoId={pedido.id} numeroDoPedido={pedido.numero} aoFechar={() => setReclamando(false)} />}
    </div>
  );
}
