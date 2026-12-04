"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { FileDown, Loader2, Plus, Printer, X } from "lucide-react";

import {
  cancelarSaquinhosAcao,
  criarLoteManualAcao,
  estadoDoTrabalhoAcao,
  imprimirSaquinhosAcao,
  lerJanelaDeEtiquetasAcao,
  reimprimirSaquinhosAcao,
  retirarDaFilaAcao,
} from "@/app/estoque/etiquetas/acoes";
import ConclusaoDoEnvio from "@/components/ui/ConclusaoDoEnvio";
import { propsDoFundo } from "@/lib/fundoDaJanela";

const FUSO = { timeZone: "America/Sao_Paulo" };
const data = (valor) => (valor ? new Date(valor).toLocaleDateString("pt-BR", FUSO) : "—");
const dataHora = (valor) =>
  valor ? new Date(valor).toLocaleString("pt-BR", { ...FUSO, day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" }) : "—";
const pecas = (n) => `${n} ${n === 1 ? "peça" : "peças"}`;
const etiquetas = (n) => `${n} ${n === 1 ? "etiqueta" : "etiquetas"}`;
const FIM = new Set(["IMPRESSO", "FALHOU", "SEM_CONFIRMACAO"]);

function origemDoLote(lote) {
  if (lote.origem === "INICIAL") return "Estoque antigo";
  if (lote.origem === "COMPRA") return lote.numeroDoPedido ? `Compra ${lote.numeroDoPedido}` : "Compra";
  if (lote.origem === "PRODUCAO") return lote.numeroDaOrdem ? `Produção ${lote.numeroDaOrdem}` : "Produção";
  return lote.observacao ? `Manual (${lote.observacao})` : "Manual";
}

const textoDoLote = (lote) => `Lote ${lote.numero} · ${data(lote.criadoEm)} · ${origemDoLote(lote)} · ${pecas(lote.quantidade)}`;

// `insumoId` = o saquinho zip (insumo) de que a linha desconta; "" = Sem saquinho. Abre no saquinho padrao do produto.
const linhasDosTamanhos = (tamanhos, saquinhoPadrao) =>
  (tamanhos?.length ? tamanhos : [1]).map((unidades) => ({ unidades: String(unidades), quantos: "", fixo: true, insumoId: saquinhoPadrao ?? "" }));
const inteiro = (texto) => {
  const n = Number(String(texto ?? "").trim());
  return Number.isInteger(n) && n > 0 ? n : 0;
};

function situacaoDoSaquinho(s) {
  if (s.canceladoEm) return { texto: "Cancelado", cor: "text-suave line-through" };
  if (!s.impressoEm) return { texto: "Não impresso", cor: "text-amber-700" };
  return { texto: s.reimpressoes ? `Reimpresso ${s.reimpressoes}×` : "Impresso", cor: "text-emerald-700" };
}

/**
 * "Imprimir etiquetas" de um produto (spec 2026-12-02, "Telas e fluxo" 3). Linha-guia: o operador ve primeiro o lote e as
 * pecas que ainda faltam etiquetar; a acao principal e Imprimir N etiquetas. Os saquinhos ja impressos ficam na outra aba.
 *
 * @param {{ produtoId: string, loteId?: string|null, lancamentoId?: string|null, podeEditar: boolean, aoFechar: () => void }} props
 */
export default function JanelaEtiquetas({ produtoId, loteId: loteInicial = null, lancamentoId = null, podeEditar, aoFechar }) {
  const [dados, setDados] = useState(null);
  const [erro, setErro] = useState(null);
  const [aba, setAba] = useState("imprimir");
  const [linhas, setLinhas] = useState([]);
  const [novoLote, setNovoLote] = useState(null); // { quantidade, observacao } enquanto o formulario esta aberto
  const [trabalho, setTrabalho] = useState(null); // { id, situacao, erro, saquinhoIds, desligado, retirado }
  const [concluido, setConcluido] = useState(null);
  const [marcados, setMarcados] = useState(() => new Set());
  const [confirmarCancelar, setConfirmarCancelar] = useState(false);
  const [perguntarSaida, setPerguntarSaida] = useState(false);
  const [pendente, iniciar] = useTransition();
  const relogio = useRef(null);

  const carregar = useCallback(async (loteId) => {
    const resposta = await lerJanelaDeEtiquetasAcao(produtoId, loteId);
    if (!resposta?.ok) {
      setErro(resposta?.erro ?? "Não foi possível abrir as etiquetas.");
      return null;
    }
    setDados(resposta);
    setMarcados(new Set());
    return resposta;
  }, [produtoId]);

  useEffect(() => {
    let vivo = true;
    lerJanelaDeEtiquetasAcao(produtoId, loteInicial, lancamentoId).then((resposta) => {
      if (!vivo) return;
      if (!resposta?.ok) return setErro(resposta?.erro ?? "Não foi possível abrir as etiquetas.");
      setDados(resposta);
      setLinhas(linhasDosTamanhos(resposta.tamanhos, resposta.produto.saquinhoId));
    });
    return () => {
      vivo = false;
      clearInterval(relogio.current);
    };
  }, [produtoId, loteInicial, lancamentoId]);

  const lote = dados?.lotes.find((item) => item.id === dados.loteId) ?? null;
  const totalEtiquetas = linhas.reduce((soma, linha) => soma + inteiro(linha.quantos), 0);
  const totalPecas = linhas.reduce((soma, linha) => soma + inteiro(linha.unidades) * inteiro(linha.quantos), 0);
  const semEtiqueta = lote ? Math.max(0, lote.quantidade - lote.comEtiqueta) : 0;
  const alterado = totalEtiquetas > 0 || Boolean(novoLote?.quantidade);

  const pedirFechar = useCallback(() => {
    if (alterado) setPerguntarSaida(true);
    else aoFechar();
  }, [alterado, aoFechar]);

  useEffect(() => {
    function aoTeclar(evento) {
      if (evento.key !== "Escape" || concluido || confirmarCancelar || perguntarSaida) return;
      pedirFechar();
    }
    document.addEventListener("keydown", aoTeclar);
    return () => document.removeEventListener("keydown", aoTeclar);
  }, [pedirFechar, concluido, confirmarCancelar, perguntarSaida]);

  function acompanhar(novo) {
    setTrabalho(novo);
    clearInterval(relogio.current);
    const ate = Date.now() + 3 * 60_000;
    relogio.current = setInterval(async () => {
      const resposta = await estadoDoTrabalhoAcao(novo.id);
      const lido = resposta?.trabalho;
      if (lido) setTrabalho((atual) => (atual?.id === novo.id ? { ...atual, ...lido } : atual));
      if (!lido || FIM.has(lido.situacao) || Date.now() > ate) clearInterval(relogio.current);
      if (lido?.situacao === "IMPRESSO") {
        setConcluido({ titulo: "Etiquetas impressas", mensagem: novo.saquinhoIds.length === 1 ? "1 etiqueta saiu na impressora." : `${novo.saquinhoIds.length} etiquetas saíram na impressora.` });
        carregar(dados?.loteId ?? null);
      }
    }, 2000);
  }

  function trocarLote(loteId) {
    iniciar(async () => {
      await carregar(loteId);
    });
  }

  function criarLote() {
    iniciar(async () => {
      const resposta = await criarLoteManualAcao(produtoId, novoLote);
      if (!resposta?.ok) return setErro(resposta?.erro ?? "Não foi possível criar o lote.");
      setErro(null);
      setNovoLote(null);
      await carregar(resposta.loteId);
    });
  }

  function imprimir() {
    const pedido = linhas
      .filter((linha) => inteiro(linha.quantos) > 0)
      .map((linha) => ({ unidades: linha.unidades, quantos: linha.quantos, insumoId: linha.insumoId || null }));
    iniciar(async () => {
      const resposta = await imprimirSaquinhosAcao(dados.loteId, pedido);
      if (!resposta?.ok) return setErro(resposta?.erro ?? "Não foi possível imprimir.");
      setErro(null);
      // O primeiro saquinho zip escolhido vira o padrao do produto: as linhas novas ja abrem nele.
      const relido = await carregar(dados.loteId);
      setLinhas(linhasDosTamanhos(dados.tamanhos, (relido ?? dados).produto.saquinhoId));
      acompanhar({ id: resposta.trabalhoId, situacao: "PENDENTE", erro: null, saquinhoIds: resposta.saquinhoIds, desligado: !resposta.conectada });
    });
  }

  function reimprimir(ids) {
    iniciar(async () => {
      const resposta = await reimprimirSaquinhosAcao(ids);
      if (!resposta?.ok) return setErro(resposta?.erro ?? "Não foi possível reimprimir.");
      setErro(null);
      await carregar(dados.loteId);
      acompanhar({ id: resposta.trabalhoId, situacao: "PENDENTE", erro: null, saquinhoIds: resposta.saquinhoIds, desligado: !resposta.conectada });
    });
  }

  function cancelar() {
    iniciar(async () => {
      const resposta = await cancelarSaquinhosAcao([...marcados]);
      setConfirmarCancelar(false);
      if (!resposta?.ok) return setErro(resposta?.erro ?? "Não foi possível cancelar.");
      setErro(null);
      await carregar(dados.loteId);
    });
  }

  // O PDF leva os marcados na aba Saquinhos; sem marcados, o ultimo lote impresso nesta janela.
  const idsDoPdf = aba === "saquinhos" && marcados.size ? [...marcados] : (trabalho?.saquinhoIds ?? []);
  function baixarPdf() {
    const endereco = `/api/etiquetas/pdf?ids=${idsDoPdf.join(",")}`;
    // A aba nova abre ja no clique (o navegador bloqueia janela aberta depois de um await); o endereco vem depois de tirar
    // da fila o trabalho que ainda espera o programa, para as mesmas etiquetas nao sairem duas vezes.
    const aba2 = window.open("about:blank", "_blank");
    iniciar(async () => {
      if (trabalho?.situacao === "PENDENTE" && idsDoPdf === trabalho.saquinhoIds) {
        const { retirado } = (await retirarDaFilaAcao(trabalho.id)) ?? {};
        clearInterval(relogio.current);
        setTrabalho((atual) => ({ ...atual, situacao: retirado ? "NO_PDF" : atual.situacao, retirado }));
      }
      if (aba2) aba2.location.href = endereco;
      else window.open(endereco, "_blank");
      setTimeout(() => carregar(dados?.loteId ?? null), 1500);
    });
  }

  const saquinhos = dados?.saquinhos ?? [];
  // Os saquinhos zip (insumos) que cada linha pode escolher. Sem nenhum cadastrado, a coluna nao aparece.
  const saquinhosZip = dados?.saquinhosZip ?? [];
  const marcaveis = saquinhos.filter((s) => !s.canceladoEm);
  const escolhidos = saquinhos.filter((s) => marcados.has(s.id));
  const alternar = (id) =>
    setMarcados((atual) => {
      const novo = new Set(atual);
      if (novo.has(id)) novo.delete(id);
      else novo.add(id);
      return novo;
    });

  const faixaDoTrabalho = (() => {
    if (!trabalho) return null;
    if (trabalho.situacao === "FALHOU") return { cor: "border-rose-200 bg-rose-50 text-rose-700", texto: `A impressora recusou${trabalho.erro ? `: ${trabalho.erro}` : "."}`, reimprimir: true };
    if (trabalho.situacao === "SEM_CONFIRMACAO")
      return { cor: "border-amber-200 bg-amber-50 text-amber-800", texto: "Sem confirmação da impressora: confira o rolo antes de reimprimir.", reimprimir: true };
    if (trabalho.situacao === "PENDENTE" && trabalho.desligado)
      return { cor: "border-amber-200 bg-amber-50 text-amber-800", texto: "Na fila: o programa do PC está desligado. Baixar PDF imprime agora." };
    if (trabalho.situacao === "PENDENTE") return { cor: "border-borda bg-fundo text-suave", texto: `${etiquetas(trabalho.saquinhoIds.length)} na fila…`, girando: true };
    if (trabalho.situacao === "IMPRIMINDO") return { cor: "border-borda bg-fundo text-suave", texto: "Imprimindo…", girando: true };
    if (trabalho.situacao === "NO_PDF") return { cor: "border-borda bg-fundo text-suave", texto: "Saiu da fila: as etiquetas vão pelo PDF." };
    return null;
  })();

  const abaClasse = (ativa) =>
    `-mb-px border-b-2 px-4 py-2 text-sm font-medium ${ativa ? "border-acento text-texto" : "border-transparent text-suave hover:text-texto"}`;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/50 p-4 pt-[6vh]" {...propsDoFundo(pedirFechar)}>
      <section role="dialog" aria-modal="true" aria-labelledby="janela-etiquetas-titulo" className="flex w-full max-w-2xl flex-col rounded-lg border border-borda bg-superficie shadow-2xl">
        <header className="flex items-start justify-between gap-3 border-b border-borda px-5 py-4">
          <div className="min-w-0">
            <h2 id="janela-etiquetas-titulo" className="text-base font-semibold">
              Imprimir etiquetas
            </h2>
            {dados && (
              <p className="mt-0.5 truncate text-sm text-suave" title={dados.produto.nome}>
                <span className="font-mono text-xs">{dados.produto.sku}</span> · {dados.produto.nome}
              </p>
            )}
            {dados && (
              <p className="mt-0.5 text-xs text-suave">
                {dados.produto.localizacao ? `Local ${dados.produto.localizacao} · ` : ""}Estoque {dados.produto.estoque} {dados.produto.unidade ?? "un."}
              </p>
            )}
          </div>
          <button type="button" onClick={pedirFechar} aria-label="Fechar" className="rounded p-1 text-suave hover:bg-fundo hover:text-texto">
            <X size={18} />
          </button>
        </header>

        {!dados && !erro && (
          <p className="flex items-center gap-2 px-5 py-8 text-sm text-suave">
            <Loader2 size={14} className="animate-spin" /> Abrindo…
          </p>
        )}

        {dados && (
          <>
            <nav className="flex gap-1 border-b border-borda px-5" aria-label="Abas">
              <button type="button" className={abaClasse(aba === "imprimir")} onClick={() => setAba("imprimir")}>
                Imprimir
              </button>
              <button type="button" className={abaClasse(aba === "saquinhos")} onClick={() => setAba("saquinhos")}>
                Saquinhos <span className="tabular-nums text-suave">{saquinhos.length}</span>
              </button>
            </nav>

            <div className="space-y-4 px-5 py-4">
              <div className="flex flex-wrap items-center gap-2">
                {dados.lotes.length > 0 ? (
                  <select
                    aria-label="Lote"
                    value={dados.loteId ?? ""}
                    onChange={(evento) => trocarLote(evento.target.value)}
                    className="min-w-0 flex-1 rounded-md border border-borda bg-superficie px-2.5 py-1.5 text-sm"
                  >
                    {dados.lotes.map((item) => (
                      <option key={item.id} value={item.id}>
                        {textoDoLote(item)}
                      </option>
                    ))}
                  </select>
                ) : (
                  <p className="flex-1 text-sm text-suave">Este produto ainda não tem lote.</p>
                )}
                {podeEditar && !novoLote && (
                  <button
                    type="button"
                    onClick={() => setNovoLote({ quantidade: "", observacao: "" })}
                    className="inline-flex items-center gap-1 rounded-md border border-borda px-2.5 py-1.5 text-sm text-suave hover:bg-fundo hover:text-texto"
                  >
                    <Plus size={14} /> Novo lote manual
                  </button>
                )}
              </div>

              {novoLote && (
                <div className="flex flex-wrap items-end gap-2 rounded-md border border-borda bg-fundo p-3">
                  <label className="text-xs text-suave">
                    Peças
                    <input
                      autoFocus
                      inputMode="numeric"
                      value={novoLote.quantidade}
                      onChange={(evento) => setNovoLote({ ...novoLote, quantidade: evento.target.value.replace(/\D/g, "") })}
                      className="mt-1 block w-24 rounded-md border border-borda bg-superficie px-2 py-1.5 text-right text-sm tabular-nums text-texto"
                    />
                  </label>
                  <label className="min-w-0 flex-1 text-xs text-suave">
                    Observação
                    <input
                      value={novoLote.observacao}
                      maxLength={120}
                      onChange={(evento) => setNovoLote({ ...novoLote, observacao: evento.target.value })}
                      className="mt-1 block w-full rounded-md border border-borda bg-superficie px-2 py-1.5 text-sm text-texto"
                    />
                  </label>
                  <button type="button" onClick={() => setNovoLote(null)} className="rounded-md px-3 py-1.5 text-sm text-suave hover:bg-superficie">
                    Cancelar
                  </button>
                  <button
                    type="button"
                    onClick={criarLote}
                    disabled={pendente || !inteiro(novoLote.quantidade)}
                    className="rounded-md border border-acento px-3 py-1.5 text-sm font-medium text-acento hover:bg-acento/10 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    Criar lote
                  </button>
                </div>
              )}

              {erro && <p className="rounded-md bg-rose-50 px-3 py-2 text-sm text-rose-700">{erro}</p>}

              {faixaDoTrabalho && (
                <div className={`flex items-center gap-3 rounded-md border px-3 py-2 text-sm ${faixaDoTrabalho.cor}`} role="status">
                  {faixaDoTrabalho.girando && <Loader2 size={14} className="shrink-0 animate-spin" />}
                  <span className="min-w-0 flex-1">{faixaDoTrabalho.texto}</span>
                  {faixaDoTrabalho.reimprimir && podeEditar && (
                    <button
                      type="button"
                      onClick={() => reimprimir(trabalho.saquinhoIds)}
                      disabled={pendente}
                      className="shrink-0 rounded-md border border-current px-2.5 py-1 text-xs font-medium hover:bg-white/60 disabled:opacity-50"
                    >
                      Reimprimir
                    </button>
                  )}
                </div>
              )}

              {aba === "imprimir" && lote && (
                <>
                  <table className="w-full text-sm">
                    <thead className="text-left text-xs text-suave">
                      <tr>
                        <th className="pb-1 font-medium">Saquinho de</th>
                        <th className="pb-1 font-medium">Quantos</th>
                        {saquinhosZip.length > 0 && <th className="pb-1 font-medium">Saquinho zip</th>}
                        <th className="pb-1 text-right font-medium">Peças</th>
                      </tr>
                    </thead>
                    <tbody>
                      {linhas.map((linha, indice) => (
                        <tr key={indice}>
                          <td className="py-1 pr-3">
                            {linha.fixo ? (
                              <span className="tabular-nums">{linha.unidades} un.</span>
                            ) : (
                              <span className="inline-flex items-center gap-1">
                                <input
                                  aria-label="Unidades por saquinho"
                                  inputMode="numeric"
                                  autoFocus
                                  value={linha.unidades}
                                  onChange={(evento) =>
                                    setLinhas(linhas.map((l, i) => (i === indice ? { ...l, unidades: evento.target.value.replace(/\D/g, "") } : l)))
                                  }
                                  className="w-16 rounded-md border border-borda px-2 py-1 text-right tabular-nums"
                                />
                                un.
                              </span>
                            )}
                          </td>
                          <td className="py-1 pr-3">
                            <input
                              aria-label={`Saquinhos de ${linha.unidades || "?"} un.`}
                              inputMode="numeric"
                              placeholder="0"
                              value={linha.quantos}
                              disabled={!podeEditar}
                              onChange={(evento) =>
                                setLinhas(linhas.map((l, i) => (i === indice ? { ...l, quantos: evento.target.value.replace(/\D/g, "") } : l)))
                              }
                              className="w-20 rounded-md border border-borda px-2 py-1 text-right tabular-nums disabled:bg-fundo"
                            />
                          </td>
                          {saquinhosZip.length > 0 && (
                            <td className="py-1 pr-3">
                              <select
                                aria-label={`Saquinho zip dos saquinhos de ${linha.unidades || "?"} un.`}
                                title="A primeira impressão desconta 1 deste saquinho do estoque de insumos"
                                value={linha.insumoId}
                                disabled={!podeEditar}
                                onChange={(evento) => setLinhas(linhas.map((l, i) => (i === indice ? { ...l, insumoId: evento.target.value } : l)))}
                                className="w-40 rounded-md border border-borda bg-superficie px-2 py-1 disabled:bg-fundo"
                              >
                                <option value="">Sem saquinho</option>
                                {saquinhosZip.map((saquinho) => (
                                  <option key={saquinho.id} value={saquinho.id}>
                                    {saquinho.nome}
                                  </option>
                                ))}
                              </select>
                            </td>
                          )}
                          <td className="py-1 text-right tabular-nums text-suave">{inteiro(linha.unidades) * inteiro(linha.quantos) || "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {podeEditar && (
                    <button
                      type="button"
                      onClick={() => setLinhas([...linhas, { unidades: "", quantos: "", fixo: false, insumoId: dados.produto.saquinhoId ?? "" }])}
                      className="inline-flex items-center gap-1 text-sm text-acento hover:underline"
                    >
                      <Plus size={14} /> Outro tamanho
                    </button>
                  )}
                  <p className={`text-sm tabular-nums ${totalPecas > semEtiqueta ? "rounded-md bg-amber-50 px-3 py-2 text-amber-800" : "text-suave"}`}>
                    {totalPecas} de {pecas(semEtiqueta)} do lote ainda sem etiqueta
                    {totalPecas > semEtiqueta ? ` (passa ${pecas(totalPecas - semEtiqueta)})` : ""}
                  </p>
                </>
              )}

              {aba === "saquinhos" && (
                <>
                  {saquinhos.length === 0 ? (
                    <p className="py-4 text-center text-sm text-suave">Nenhum saquinho neste lote.</p>
                  ) : (
                    <div className="max-h-[45vh] overflow-y-auto rounded-md border border-borda">
                      <table className="w-full text-sm">
                        <thead className="sticky top-0 bg-fundo text-left text-xs font-semibold uppercase text-suave">
                          <tr>
                            <th className="w-8 px-3 py-2">
                              <input
                                type="checkbox"
                                aria-label="Marcar todos"
                                checked={marcaveis.length > 0 && marcaveis.every((s) => marcados.has(s.id))}
                                onChange={(evento) => setMarcados(new Set(evento.target.checked ? marcaveis.map((s) => s.id) : []))}
                              />
                            </th>
                            <th className="px-3 py-2">Nº</th>
                            <th className="px-3 py-2">Código</th>
                            <th className="px-3 py-2 text-right">Tamanho</th>
                            <th className="px-3 py-2">Impresso em</th>
                            <th className="px-3 py-2">Situação</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-borda">
                          {saquinhos.map((s) => {
                            const situacao = situacaoDoSaquinho(s);
                            return (
                              <tr key={s.id} className={marcados.has(s.id) ? "bg-emerald-50" : "hover:bg-fundo"}>
                                <td className="px-3 py-1.5">
                                  <input type="checkbox" aria-label={`Marcar ${s.codigo}`} disabled={Boolean(s.canceladoEm)} checked={marcados.has(s.id)} onChange={() => alternar(s.id)} />
                                </td>
                                <td className="px-3 py-1.5 tabular-nums">{s.numero}</td>
                                <td className="px-3 py-1.5 font-mono text-xs">{s.codigo}</td>
                                <td className="px-3 py-1.5 text-right tabular-nums">{s.unidades} un.</td>
                                <td className="whitespace-nowrap px-3 py-1.5 text-suave">{dataHora(s.impressoEm)}</td>
                                <td className={`px-3 py-1.5 ${situacao.cor}`}>{situacao.texto}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                  {podeEditar && saquinhos.length > 0 && (
                    <div className="flex items-center gap-2">
                      <span className="flex-1 text-sm text-suave">{escolhidos.length ? `${escolhidos.length} marcado(s)` : "Marque saquinhos para reimprimir ou cancelar."}</span>
                      <button
                        type="button"
                        onClick={() => reimprimir(escolhidos.map((s) => s.id))}
                        disabled={pendente || !escolhidos.length}
                        className="rounded-md border border-borda px-3 py-1.5 text-sm hover:bg-fundo disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        Reimprimir
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmarCancelar(true)}
                        disabled={pendente || !escolhidos.length}
                        className="rounded-md border border-rose-200 px-3 py-1.5 text-sm text-rose-700 hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        Cancelar
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>

            <footer className="flex flex-wrap items-center gap-3 border-t border-borda px-5 py-3">
              <span className="flex flex-1 items-center gap-2 text-sm text-suave">
                <span className={`size-2 rounded-full ${dados.conectada ? "bg-emerald-500" : "bg-slate-300"}`} aria-hidden="true" />
                {dados.conectada ? "Impressora conectada" : "Impressora desligada"}
              </span>
              <button
                type="button"
                onClick={baixarPdf}
                disabled={!podeEditar || pendente || !idsDoPdf.length}
                title={idsDoPdf.length ? "As mesmas etiquetas em PDF, para imprimir pelo navegador" : "Imprima ou marque saquinhos na aba Saquinhos"}
                className="inline-flex items-center gap-1.5 rounded-md border border-borda px-3 py-2 text-sm hover:bg-fundo disabled:cursor-not-allowed disabled:opacity-50"
              >
                <FileDown size={14} /> Baixar PDF
              </button>
              {aba === "imprimir" && (
                <button
                  type="button"
                  onClick={imprimir}
                  disabled={!podeEditar || pendente || !lote || totalEtiquetas === 0}
                  title={!podeEditar ? "Sem permissão para editar" : !lote ? "Crie um lote antes" : totalEtiquetas === 0 ? "Informe quantos saquinhos" : undefined}
                  className="inline-flex items-center gap-1.5 rounded-md bg-acento px-4 py-2 text-sm font-medium text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {pendente ? <Loader2 size={14} className="animate-spin" /> : <Printer size={14} />}
                  Imprimir {etiquetas(totalEtiquetas)}
                </button>
              )}
            </footer>
          </>
        )}

        {!dados && erro && <p className="m-5 rounded-md bg-rose-50 px-3 py-2 text-sm text-rose-700">{erro}</p>}
      </section>

      {confirmarCancelar && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/50 p-4" {...propsDoFundo(() => setConfirmarCancelar(false))}>
          <section role="alertdialog" aria-modal="true" aria-labelledby="cancelar-saquinhos-titulo" className="w-full max-w-md rounded-lg border border-borda bg-superficie p-5 shadow-2xl">
            <h3 id="cancelar-saquinhos-titulo" className="font-semibold">
              Cancelar {escolhidos.length === 1 ? "1 saquinho" : `${escolhidos.length} saquinhos`}?
            </h3>
            <p className="mt-1 text-sm text-suave">O número não volta a ser usado.</p>
            <ul className="mt-3 max-h-48 overflow-y-auto rounded-md border border-borda px-3 py-2 font-mono text-xs">
              {escolhidos.map((s) => (
                <li key={s.id}>{s.codigo}</li>
              ))}
            </ul>
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" autoFocus onClick={() => setConfirmarCancelar(false)} className="rounded-md border border-borda px-3 py-1.5 text-sm hover:bg-fundo">
                Voltar
              </button>
              <button type="button" onClick={cancelar} disabled={pendente} className="rounded-md bg-rose-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-rose-700 disabled:opacity-50">
                Cancelar saquinhos
              </button>
            </div>
          </section>
        </div>
      )}

      {perguntarSaida && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/50 p-4" {...propsDoFundo(() => setPerguntarSaida(false))}>
          <section role="alertdialog" aria-modal="true" aria-labelledby="sair-etiquetas-titulo" className="w-full max-w-sm rounded-lg border border-borda bg-superficie p-5 shadow-2xl">
            <h3 id="sair-etiquetas-titulo" className="font-semibold">
              Sair sem imprimir?
            </h3>
            <p className="mt-1 text-sm text-suave">As quantidades digitadas se perdem.</p>
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" autoFocus onClick={() => setPerguntarSaida(false)} className="rounded-md border border-borda px-3 py-1.5 text-sm hover:bg-fundo">
                Continuar editando
              </button>
              <button type="button" onClick={aoFechar} className="rounded-md bg-rose-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-rose-700">
                Sair sem imprimir
              </button>
            </div>
          </section>
        </div>
      )}

      {concluido && <ConclusaoDoEnvio titulo={concluido.titulo} mensagem={concluido.mensagem} aoFechar={() => setConcluido(null)} />}
    </div>
  );
}
