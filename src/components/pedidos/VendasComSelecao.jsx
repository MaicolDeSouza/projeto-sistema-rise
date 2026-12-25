"use client";

import { useMemo, useState, useTransition } from "react";
import { Printer, ScanBarcode, X } from "lucide-react";

import { desfazerFolhaAcao, imprimirFolhaAcao } from "@/app/pedidos/acoes";
import { vaiNaFolha } from "@/lib/pedidos/folha/dados";

import FiltrosDePedidos from "./FiltrosDePedidos";
import JanelaConferencia from "./JanelaConferencia";
import TabelaPedidosDeVenda from "./TabelaPedidosDeVenda";

const SEM_LINHAS = [];

/**
 * Os filtros e a tabela de Vendas com a marcacao da folha de separacao (05/12/2026). Nesta tela o operador precisa ver
 * primeiro o que falta imprimir hoje, e a acao principal (com algo marcado) e imprimir a folha.
 *
 * O botao e um link de verdade para o PDF (`/api/pedidos/folha`, que so le): o clique abre a outra aba sem o navegador
 * bloquear, e no mesmo clique a acao marca as vendas em separacao. O aviso com Desfazer devolve so as que ESTE clique
 * marcou; reimprimir uma venda ja em separacao nao muda nada e nao mostra aviso.
 *
 * `chave` e o endereco dos filtros: outro filtro, outra busca ou outra pagina zera a marcacao (a venda marcada sairia da
 * tela e iria para a folha sem ninguem ver). Nao e a `key` do React de proposito: remontar os filtros tiraria o foco do
 * campo de busca a cada letra.
 */
export default function VendasComSelecao({ chave, filtros, tabela = null, navegacao = null, podeImprimir = false, podeConferir = false, children = null }) {
  const [selecao, setSelecao] = useState({ chave, ids: SEM_LINHAS });
  // As vendas que o ultimo clique marcou: e o que o Desfazer devolve.
  const [aviso, setAviso] = useState(null);
  const [erro, setErro] = useState(null);
  const [ocupado, iniciar] = useTransition();
  // A janela "Conferir vendas" (05/12/2026): montada so quando aberta, cada abertura comeca no campo vazio.
  const [conferindo, setConferindo] = useState(false);

  const linhas = tabela?.linhas ?? SEM_LINHAS;
  const marcaveis = useMemo(() => (podeImprimir ? linhas.filter(vaiNaFolha).map((linha) => linha.id) : SEM_LINHAS), [linhas, podeImprimir]);
  // Na ordem da lista, e so o que ainda pode ir na folha (a venda que saiu enquanto a tela estava aberta deixa de contar).
  const ids = useMemo(() => {
    const guardadas = new Set(selecao.chave === chave ? selecao.ids : SEM_LINHAS);
    return marcaveis.filter((id) => guardadas.has(id));
  }, [selecao, chave, marcaveis]);
  const marcadas = useMemo(() => new Set(ids), [ids]);

  const guardar = (novas) => setSelecao({ chave, ids: novas });
  const aoAlternar = (id) => guardar(marcadas.has(id) ? ids.filter((outro) => outro !== id) : [...ids, id]);
  const aoAlternarTodas = () => guardar(ids.length === marcaveis.length ? SEM_LINHAS : marcaveis);

  // Sem `preventDefault`: o link abre o PDF; aqui so a marcacao. A selecao sai depois da resposta (se a acao falhar, fica).
  function imprimir() {
    const daFolha = ids;
    setErro(null);
    iniciar(async () => {
      const resposta = await imprimirFolhaAcao(daFolha);
      if (!resposta?.ok) {
        setErro(resposta?.erro ?? "Não foi possível marcar as vendas em separação.");
        return;
      }
      setSelecao({ chave, ids: SEM_LINHAS });
      if (resposta.marcadas.length > 0) setAviso({ ids: resposta.marcadas });
    });
  }

  function desfazer() {
    const doClique = aviso?.ids ?? SEM_LINHAS;
    setErro(null);
    iniciar(async () => {
      const resposta = await desfazerFolhaAcao(doClique);
      if (resposta?.ok) setAviso(null);
      else setErro(resposta?.erro ?? "Não foi possível desfazer.");
    });
  }

  const botao =
    ids.length > 0 ? (
      <a
        href={`/api/pedidos/folha?ids=${ids.join(",")}`}
        target="_blank"
        rel="noopener"
        onClick={imprimir}
        data-tour="imprimir"
        aria-busy={ocupado}
        className="inline-flex items-center gap-1.5 rounded-md bg-acento px-3 py-2 text-sm font-medium whitespace-nowrap text-white transition-[opacity,scale] duration-150 hover:opacity-90 active:scale-[0.97] focus-visible:ring-2 focus-visible:ring-acento focus-visible:ring-offset-2 focus-visible:outline-none"
      >
        <Printer size={15} aria-hidden="true" />
        Imprimir folha de separação <span className="tabular-nums">({ids.length})</span>
      </a>
    ) : null;

  // Peso secundario: com venda marcada, imprimir a folha continua sendo a acao principal da tela.
  const conferir = podeConferir ? (
    <button
      type="button"
      onClick={() => setConferindo(true)}
      data-tour="conferir"
      className="inline-flex items-center gap-1.5 rounded-md border border-borda bg-superficie px-3 py-2 text-sm font-medium whitespace-nowrap text-texto transition-[background-color,scale] duration-150 hover:bg-fundo active:scale-[0.97] focus-visible:ring-2 focus-visible:ring-acento focus-visible:ring-offset-2 focus-visible:outline-none"
    >
      <ScanBarcode size={15} aria-hidden="true" />
      Conferir vendas
    </button>
  ) : null;

  return (
    <>
      <FiltrosDePedidos {...filtros} acaoPrincipal={conferir || botao ? <>{conferir}{botao}</> : null} navegacao={navegacao} />
      {conferindo && <JanelaConferencia aoFechar={() => setConferindo(false)} />}

      {aviso && (
        <div className="mb-3 flex items-center justify-between gap-3 rounded-md border border-borda bg-fundo px-3 py-2 text-sm" role="status">
          <span>
            <strong className="tabular-nums">{aviso.ids.length === 1 ? "1 venda" : `${aviso.ids.length} vendas`}</strong> em separação
          </span>
          <span className="flex items-center gap-1">
            <button type="button" onClick={desfazer} disabled={ocupado} className="rounded px-2 py-1 font-semibold text-acento hover:bg-superficie disabled:opacity-50">
              Desfazer
            </button>
            <button type="button" onClick={() => setAviso(null)} aria-label="Dispensar" className="rounded p-1 text-suave hover:bg-superficie hover:text-texto">
              <X size={16} aria-hidden="true" />
            </button>
          </span>
        </div>
      )}
      {erro && (
        <p role="alert" className="mb-3 text-sm text-red-700">
          {erro}
        </p>
      )}

      {tabela && <TabelaPedidosDeVenda {...tabela} selecao={podeImprimir ? { marcadas, aoAlternar, aoAlternarTodas } : null} />}
      {children}
    </>
  );
}
