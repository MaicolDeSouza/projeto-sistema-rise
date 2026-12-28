"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Copy, ExternalLink, FileDown, FileText, Link2, MessageSquareWarning, Printer, ScanBarcode, X } from "lucide-react";

import { desfazerFolhaAcao, imprimirFolhaAcao, linkPublicoDaVendaAcao } from "@/app/pedidos/acoes";
import JanelaAbrirReclamacaoLoja from "@/components/posVenda/JanelaAbrirReclamacaoLoja";
import NoTopo from "@/components/ui/AcoesNoTopo";
import { podeConferir } from "@/lib/conferencia/regras";

import { BOTAO_DO_TOPO } from "./estilosDoTopo";
import { abrirNoCanal, linkNoBling, linkNoCanal } from "./formato";
import JanelaConferencia from "./JanelaConferencia";
import { BotaoClonarVenda } from "./rascunho/BotoesDoRascunho";

/**
 * Os botoes da venda pronta, na linha logo abaixo de Salvar e Cancelar (pedido do dono em 25/12/2026: "os 3 pontinhos devem
 * sumir. mostrar todas as opcoes" e "os botoes devem ter o mesmo padrao"): folha de separacao,
 * conferir a venda (27/12/2026, a mesma janela da lista, ja nesta venda), PDF, link publico, abrir no canal, clonar e reclamacao, todos com o mesmo desenho. O que nao pode fica apagado com o motivo.
 *
 * "Marcar em separacao" saiu daqui: imprimir a folha ja coloca a venda paga em separacao, como na lista. WhatsApp e
 * "Ultima alteracao" tambem sairam. A entrega se marca nos passos do cartao Frete.
 * "Abrir reclamacao" (Pos-venda, 04/12/2026) so na venda do Bling e da Loja Integrada: a do ML nasce no ML. Com uma ja
 * aberta, no lugar do botao fica o selo que leva a ela.
 */
export default function BarraDeAcoesDaVenda({ pedido, podeSeparar, permiteConferir = false, podeEditar = false, reclamacaoLoja = null, podeReclamar = false, verPropostas = false }) {
  const router = useRouter();
  const [erro, setErro] = useState(null);
  const [conferindo, setConferindo] = useState(false);
  const [reclamando, setReclamando] = useState(false);
  const [copiado, setCopiado] = useState(false);
  const [emSeparacao, setEmSeparacao] = useState(false);
  const [criandoLink, iniciarLink] = useTransition();
  const [imprimindo, iniciarFolha] = useTransition();
  const daLoja = pedido.canal === "BLING" || pedido.canal === "LOJA_INTEGRADA";
  const noCanal = linkNoCanal(pedido);
  const noBling = pedido.origem !== "BLING" ? linkNoBling(pedido) : null;
  const motivoDeNaoConferir = !permiteConferir ? "Sem permissão para conferir vendas" : pedido.conferencia?.situacao === "CONCLUIDA" ? "Venda já conferida" : podeConferir(pedido.status).motivo;

  // Sem `preventDefault`: o link abre o PDF em outra aba; aqui so a marcacao, a mesma da lista de Vendas.
  const imprimirFolha = () =>
    iniciarFolha(async () => {
      setErro(null);
      const resposta = await imprimirFolhaAcao([pedido.id]);
      if (!resposta?.ok) setErro(resposta?.erro ?? "Não foi possível marcar a venda em separação.");
      else if (resposta.marcadas.length > 0) setEmSeparacao(true);
    });
  const desfazerFolha = () =>
    iniciarFolha(async () => {
      setErro(null);
      const resposta = await desfazerFolhaAcao([pedido.id]);
      if (resposta?.ok) setEmSeparacao(false);
      else setErro(resposta?.erro ?? "Não foi possível desfazer.");
    });
  // O link publico (24/12/2026) e criado no 1o clique e nunca muda.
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

  return (
    <>
      <NoTopo>
        {podeSeparar ? (
          <a href={`/api/pedidos/folha?ids=${pedido.id}`} target="_blank" rel="noopener" onClick={imprimirFolha} aria-busy={imprimindo} title="Abre a folha só desta venda; a venda paga passa para Em separação" className={BOTAO_DO_TOPO}>
            <Printer size={15} aria-hidden="true" /> Imprimir folha de separação
          </a>
        ) : (
          <button type="button" disabled title="Sem permissão para marcar separação" className={BOTAO_DO_TOPO}>
            <Printer size={15} aria-hidden="true" /> Imprimir folha de separação
          </button>
        )}
        <button type="button" onClick={() => setConferindo(true)} disabled={Boolean(motivoDeNaoConferir)} title={motivoDeNaoConferir ?? "Conferir as peças desta venda com o leitor"} className={BOTAO_DO_TOPO}>
          <ScanBarcode size={15} aria-hidden="true" /> Conferir venda
        </button>
        <a href={`/api/pedidos/${pedido.id}/pdf`} target="_blank" rel="noopener" title="Abrir o PDF do pedido de venda" className={BOTAO_DO_TOPO}>
          <FileDown size={15} aria-hidden="true" /> Gerar PDF
        </a>
        <button type="button" onClick={copiarLink} disabled={criandoLink} title="Copiar o link que o cliente abre sem login (o pedido de venda, como no PDF)" className={BOTAO_DO_TOPO}>
          {copiado ? <Check size={15} aria-hidden="true" className="text-emerald-600" /> : <Link2 size={15} aria-hidden="true" />} {copiado ? "Link copiado" : "Link público"}
        </button>
        {noCanal && (
          <a href={noCanal} target="_blank" rel="noreferrer" className={BOTAO_DO_TOPO}>
            <ExternalLink size={15} aria-hidden="true" /> {abrirNoCanal(pedido.origem)}
          </a>
        )}
        {noBling && (
          <a href={noBling} target="_blank" rel="noreferrer" className={BOTAO_DO_TOPO}>
            <ExternalLink size={15} aria-hidden="true" /> Abrir no Bling
          </a>
        )}
        {/* A proposta que gerou a venda (pedido do dono em 27/12/2026); venda sem proposta nao tem o botao. */}
        {pedido.proposta && verPropostas && (
          <a href={`/propostas/${pedido.proposta.numero}`} target="_blank" rel="noopener" title={`Proposta ${pedido.proposta.numero}`} className={BOTAO_DO_TOPO}>
            <FileText size={15} aria-hidden="true" /> Abrir proposta
          </a>
        )}
        {/* "Clonar venda" (23/12/2026): a venda de qualquer canal vira uma venda nova editavel; esta nao muda. */}
        {podeEditar ? (
          <BotaoClonarVenda pedidoId={pedido.id} className={BOTAO_DO_TOPO} />
        ) : (
          <button type="button" disabled title="Sem permissão para editar vendas" className={BOTAO_DO_TOPO}>
            <Copy size={15} aria-hidden="true" /> Clonar venda
          </button>
        )}
        {daLoja && reclamacaoLoja && (
          <a href={`/atendimento?canal=loja&abrir=${reclamacaoLoja.id}`} target="_blank" rel="noopener noreferrer" title="Abrir a reclamação deste pedido" className={`${BOTAO_DO_TOPO} ${reclamacaoLoja.status === "ABERTA" ? "border-amber-300! bg-amber-50! text-amber-900!" : ""}`}>
            <MessageSquareWarning size={15} aria-hidden="true" /> Reclamação {reclamacaoLoja.numero}
            {reclamacaoLoja.status === "ABERTA" ? "" : " (encerrada)"}
          </a>
        )}
        {daLoja && reclamacaoLoja?.status !== "ABERTA" && (
          <button type="button" onClick={() => setReclamando(true)} disabled={!podeReclamar} title={podeReclamar ? undefined : "Sem permissão para abrir reclamações"} className={BOTAO_DO_TOPO}>
            <MessageSquareWarning size={15} aria-hidden="true" /> Abrir reclamação
          </button>
        )}
        {erro && (
          <span role="alert" className="text-sm text-red-600">
            {erro}
          </span>
        )}
      </NoTopo>
      {emSeparacao && (
        // No topo preso (linha do Salvar), e nao no pe da venda: o aviso com Desfazer precisa ser visto na hora.
        <NoTopo onde="principal">
          <span className="inline-flex items-center gap-1 rounded-md border border-borda bg-superficie px-3 py-1.5 text-sm" role="status">
            Venda em separação
            <button type="button" onClick={desfazerFolha} disabled={imprimindo} className="rounded px-2 py-0.5 font-semibold text-acento hover:bg-fundo disabled:opacity-50">
              Desfazer
            </button>
            <button type="button" onClick={() => setEmSeparacao(false)} aria-label="Dispensar" className="rounded p-0.5 text-suave hover:bg-fundo hover:text-texto">
              <X size={15} aria-hidden="true" />
            </button>
          </span>
        </NoTopo>
      )}
      {/* Fora do topo: dentro dele a janela ficaria presa na camada do topo, atras do menu. */}
      {conferindo && (
        <JanelaConferencia
          vendaInicial={`PV${pedido.numeroDaVenda}`}
          aoFechar={() => {
            setConferindo(false);
            // O selo "Conferida", a nota e a etiqueta feitos na janela aparecem na venda; o que esta digitado nela fica.
            router.refresh();
          }}
        />
      )}
      {reclamando && <JanelaAbrirReclamacaoLoja pedidoId={pedido.id} numeroDoPedido={pedido.numero} aoFechar={() => setReclamando(false)} />}
    </>
  );
}
