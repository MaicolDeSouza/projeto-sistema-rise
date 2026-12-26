"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Copy, FileText, FileX2, Printer, ScanBarcode, Tag, Trash2, X } from "lucide-react";

import { desfazerFolhaAcao, imprimirFolhaAcao } from "@/app/pedidos/acoes";
import { clonarVendaAcao } from "@/app/pedidos/rascunhos/acoes";
import { motivoParaNaoExcluir } from "@/lib/pedidos/excluirRegras";
import { BOTAO_DE_ACAO } from "@/components/ui/estilosDeBotao";
import { faltaImprimirAFolha, vaiNaFolha } from "@/lib/pedidos/folha/dados";

import AvisoDeVendaSalva from "./AvisoDeVendaSalva";
import FiltrosDePedidos from "./FiltrosDePedidos";
import { estadoDaNota } from "./IconesDaVenda";
import JanelaConferencia from "./JanelaConferencia";
import JanelaEmitirEtiquetas from "./JanelaEmitirEtiquetas";
import JanelaEmitirNotas from "./JanelaEmitirNotas";
import { JanelaCancelarNota, JanelaExcluirVenda } from "./JanelasDaLinha";
import MenuDaVenda from "./MenuDaVenda";
import TabelaPedidosDeVenda from "./TabelaPedidosDeVenda";

const SEM_LINHAS = [];
// Com etiqueta esperando o Mercado Livre a lista se atualiza sozinha: o servidor relê o ML a cada 5 min.
const ATUALIZAR_A_CADA_MS = 60_000;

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
 *
 * Desde 24/12/2026 (pedidos do dono): as acoes das vendas marcadas moram na faixa "Processo de embalagem" e ficam
 * SEMPRE a vista, apagadas sem marcacao: "Imprimir folha de separação (N)", "Emitir NF (N)" e "Emitir etiquetas (N)"
 * (as duas ultimas abrem a janela da fila). Cada linha ganhou os tres pontinhos (`MenuDaVenda`) com as mesmas acoes so
 * para aquela venda, mais Clonar, Cancelar NF (na venda com nota autorizada) e, por ultimo, Excluir venda. Ao fechar
 * uma janela a lista se atualiza. `etiquetas` = { prontas, esperando } (o numero ambar do Emitir etiquetas). `pode` = { imprimir, conferir, editar, emitirNF, etiqueta }.
 */
export default function VendasComSelecao({ chave, filtros, etiquetas = null, tabela = null, navegacao = null, pode = {}, children = null }) {
  const router = useRouter();
  const [selecao, setSelecao] = useState({ chave, ids: SEM_LINHAS });
  // As vendas que o ultimo clique marcou: e o que o Desfazer devolve.
  const [aviso, setAviso] = useState(null);
  const [erro, setErro] = useState(null);
  const [ocupado, iniciar] = useTransition();
  // A janela "Conferir vendas" (05/12/2026): montada so quando aberta, cada abertura comeca no campo vazio.
  const [conferindo, setConferindo] = useState(false);
  // A janela aberta pelas acoes: { tipo: "notas" | "etiquetas", ids } ou { tipo: "excluir" | "cancelarNota", linha }.
  const [janela, setJanela] = useState(null);

  const podeMarcar = Boolean(pode.imprimir || pode.emitirNF || pode.etiqueta);
  const linhas = tabela?.linhas ?? SEM_LINHAS;
  const marcaveis = useMemo(() => (podeMarcar ? linhas.filter(vaiNaFolha).map((linha) => linha.id) : SEM_LINHAS), [linhas, podeMarcar]);
  // O quadradinho do topo: no "Enviar hoje" so as que ainda nao sairam na folha (as impressas continuam na lista ate a
  // postagem, e marcar todas reimprimiria tudo); reimprimir e marcar a linha a mao. Nas outras listas, todas da pagina.
  const alvosDoTopo = useMemo(() => {
    if (!filtros?.enviarHoje?.ativo) return marcaveis;
    const faltam = new Set(linhas.filter(faltaImprimirAFolha).map((linha) => linha.id));
    return marcaveis.filter((id) => faltam.has(id));
  }, [filtros?.enviarHoje?.ativo, linhas, marcaveis]);
  // Na ordem da lista, e so o que ainda esta nela (a venda que saiu enquanto a tela estava aberta deixa de contar).
  const ids = useMemo(() => {
    const guardadas = new Set(selecao.chave === chave ? selecao.ids : SEM_LINHAS);
    return marcaveis.filter((id) => guardadas.has(id));
  }, [selecao, chave, marcaveis]);
  const marcadas = useMemo(() => new Set(ids), [ids]);

  const guardar = (novas) => setSelecao({ chave, ids: novas });
  const aoAlternar = (id) => guardar(marcadas.has(id) ? ids.filter((outro) => outro !== id) : [...ids, id]);
  const todasMarcadas = ids.length > 0 && alvosDoTopo.every((id) => marcadas.has(id));
  const aoAlternarTodas = () => guardar(todasMarcadas ? SEM_LINHAS : alvosDoTopo);
  const topo = {
    todasMarcadas,
    // Sem nada a marcar o quadradinho so serve para limpar o que foi marcado a mao.
    desabilitado: alvosDoTopo.length === 0 && ids.length === 0,
    dica: todasMarcadas ? "Desmarcar todas" : alvosDoTopo.length > 0 ? (filtros?.enviarHoje?.ativo ? "Marcar as que ainda estão sem folha impressa" : "Marcar todas as vendas desta página") : marcaveis.length > 0 ? "Todas já têm a folha impressa. Para reimprimir, marque a venda na linha" : "Nenhuma venda nesta página",
  };

  // Sem `preventDefault`: o link abre o PDF; aqui so a marcacao. A selecao sai depois da resposta (se a acao falhar, fica).
  function imprimir(daFolha, limparSelecao = true) {
    setErro(null);
    iniciar(async () => {
      const resposta = await imprimirFolhaAcao(daFolha);
      if (!resposta?.ok) {
        setErro(resposta?.erro ?? "Não foi possível marcar as vendas em separação.");
        return;
      }
      if (limparSelecao) setSelecao({ chave, ids: SEM_LINHAS });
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

  function clonar(id) {
    setErro(null);
    iniciar(async () => {
      const resposta = await clonarVendaAcao(id);
      if (resposta?.ok) router.push(`/pedidos/rascunhos/${resposta.numero}`);
      else setErro(resposta?.erro ?? "Não foi possível clonar a venda.");
    });
  }

  // Ao fechar uma janela a lista se atualiza (os icones de nota e de frete mudam de cor) e a marcacao sai.
  function fecharJanela() {
    setJanela(null);
    setSelecao({ chave, ids: SEM_LINHAS });
    router.refresh();
  }

  // So com a aba a vista e nenhuma janela aberta (ela tem a propria leitura).
  const esperandoEtiqueta = (etiquetas?.esperando ?? 0) > 0 && !conferindo && !janela;
  useEffect(() => {
    if (!esperandoEtiqueta) return undefined;
    const relogio = setInterval(() => document.visibilityState === "visible" && router.refresh(), ATUALIZAR_A_CADA_MS);
    return () => clearInterval(relogio);
  }, [esperandoEtiqueta, router]);

  const semMarcacao = ids.length === 0 ? "Marque as vendas na lista (o quadradinho de cada linha)" : undefined;
  const contagem = <span className="tabular-nums">({ids.length})</span>;

  const resumoDasEtiquetas = etiquetas && (etiquetas.prontas > 0 || etiquetas.esperando > 0) ? `${etiquetas.prontas} ${etiquetas.prontas === 1 ? "pronta" : "prontas"} para imprimir, ${etiquetas.esperando} aguardando o Mercado Livre` : null;

  // Cada passo da embalagem e um botao; a ordem deles na faixa e do `FiltrosDePedidos` (26/12/2026).
  const imprimirFolha = !pode.imprimir ? null : ids.length > 0 ? (
    <a href={`/api/pedidos/folha?ids=${ids.join(",")}`} target="_blank" rel="noopener" onClick={() => imprimir(ids)} data-tour="imprimir" aria-busy={ocupado} className={BOTAO_DE_ACAO}>
      <Printer size={14} aria-hidden="true" />
      Imprimir folha de separação {contagem}
    </a>
  ) : (
    <button type="button" disabled data-tour="imprimir" title={semMarcacao} className={BOTAO_DE_ACAO}>
      <Printer size={14} aria-hidden="true" />
      Imprimir folha de separação {contagem}
    </button>
  );
  const emitir =
    pode.emitirNF || pode.etiqueta ? (
      <>
        {pode.emitirNF && (
          <button type="button" onClick={() => setJanela({ tipo: "notas", ids })} disabled={ids.length === 0} data-tour="emitir-nf" title={semMarcacao ?? "Emitir a nota fiscal das vendas marcadas, uma por vez"} className={BOTAO_DE_ACAO}>
            <FileText size={14} aria-hidden="true" />
            Emitir NF {contagem}
          </button>
        )}
        {pode.etiqueta && (
          <button type="button" onClick={() => setJanela({ tipo: "etiquetas", ids })} disabled={ids.length === 0} data-tour="emitir-etiquetas" title={[resumoDasEtiquetas, semMarcacao ?? "Imprimir ou comprar a etiqueta de envio das vendas marcadas"].filter(Boolean).join("\n")} className={BOTAO_DE_ACAO}>
            <Tag size={14} aria-hidden="true" />
            Emitir etiquetas {contagem}
            {etiquetas?.prontas > 0 && <span className="rounded-full bg-amber-400 px-1.5 text-[11px] leading-4 font-semibold tabular-nums text-amber-950">{etiquetas.prontas}</span>}
          </button>
        )}
      </>
    ) : null;

  const conferir = pode.conferir ? (
    <button
      type="button"
      onClick={() => setConferindo(true)}
      data-tour="conferir"
      className={BOTAO_DE_ACAO}
    >
      <ScanBarcode size={14} aria-hidden="true" />
      Conferir vendas
    </button>
  ) : null;

  /**
   * As acoes de UMA venda, as mesmas nos tres pontinhos e nos popups dos icones (25/12/2026); o que nao pode fica apagado com o
   * motivo.
   */
  function acoesDaLinha(linha) {
    const nota = estadoDaNota(linha.nf).estado;
    const semNota = !pode.emitirNF ? "Sem permissão para emitir nota fiscal" : null;
    return {
      folha: { rotulo: "Imprimir folha de separação", icone: Printer, href: `/api/pedidos/folha?ids=${linha.id}`, aoClicar: () => imprimir([linha.id], false), motivo: pode.imprimir ? null : "Sem permissão para marcar separação" },
      emitirNota: { rotulo: "Emitir NF", icone: FileText, aoClicar: () => setJanela({ tipo: "notas", ids: [linha.id] }), motivo: semNota ?? (nota === "lancada" ? `Já tem a nota fiscal ${linha.nf?.numero ?? ""}`.trim() : null) },
      // "Cancelar NF" so existe na venda com nota autorizada.
      cancelarNota:
        nota === "lancada"
          ? {
              rotulo: "Cancelar NF",
              icone: FileX2,
              aoClicar: () => setJanela({ tipo: "cancelarNota", linha }),
              motivo: semNota ?? (linha.origem === "MERCADO_LIVRE" ? "Nota do Mercado Livre: o cancelamento é feito no emissor do ML" : !linha.nf?.noBling ? "Nota emitida fora do Bling: cancele onde ela foi emitida" : null),
            }
          : null,
      etiqueta: { rotulo: "Emitir etiqueta de envio", icone: Tag, aoClicar: () => setJanela({ tipo: "etiquetas", ids: [linha.id] }), motivo: pode.etiqueta ? null : "Sem permissão para comprar etiqueta" },
      clonar: { rotulo: "Clonar venda", icone: Copy, aoClicar: () => clonar(linha.id), motivo: pode.editar ? null : "Sem permissão para editar vendas", dica: "Copia o cliente e os itens para uma venda nova; esta não muda" },
      excluir: {
        rotulo: "Excluir venda",
        icone: Trash2,
        perigo: true,
        aoClicar: () => setJanela({ tipo: "excluir", linha }),
        motivo: !pode.editar ? "Sem permissão para editar vendas" : motivoParaNaoExcluir({ origem: linha.origem, canal: linha.canal, nf: linha.nf, conferida: linha.conferida }),
      },
    };
  }

  /** Os tres pontinhos: Cancelar NF logo abaixo do Emitir NF (pedido do dono em 25/12/2026) e Excluir por ultimo. */
  function menuDaLinha(linha, acoes) {
    const itens = [acoes.folha, acoes.emitirNota, acoes.cancelarNota, acoes.etiqueta, acoes.clonar, acoes.excluir].filter(Boolean);
    return <MenuDaVenda rotulo={`Mais ações da venda ${linha.numeroDaVenda}`} itens={itens} />;
  }

  return (
    <>
      <AvisoDeVendaSalva />
      <FiltrosDePedidos {...filtros} imprimirFolha={imprimirFolha} conferir={conferir} emitir={emitir} navegacao={navegacao} />
      {conferindo && <JanelaConferencia aoFechar={() => setConferindo(false)} />}
      {janela?.tipo === "notas" && <JanelaEmitirNotas ids={janela.ids} aoFechar={fecharJanela} />}
      {janela?.tipo === "etiquetas" && <JanelaEmitirEtiquetas ids={janela.ids} aoFechar={fecharJanela} />}
      {janela?.tipo === "cancelarNota" && <JanelaCancelarNota linha={janela.linha} aoFechar={() => setJanela(null)} />}
      {janela?.tipo === "excluir" && <JanelaExcluirVenda linha={janela.linha} aoFechar={() => setJanela(null)} aoExcluir={fecharJanela} />}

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

      {tabela && <TabelaPedidosDeVenda {...tabela} selecao={podeMarcar ? { marcadas, aoAlternar, aoAlternarTodas, topo } : null} acoesDaLinha={acoesDaLinha} menuDaLinha={menuDaLinha} />}
      {children}
    </>
  );
}
