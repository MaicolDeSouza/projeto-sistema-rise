"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { CircleCheck, Lock, ScanBarcode, Volume2, VolumeX, X } from "lucide-react";

import { abrirConferenciaAcao, aceitarLinhaAcao, biparAcao, desfazerLinhaAcao, escolherEmbalagemAcao, reabrirConferenciaAcao, tirarEmbalagemAcao } from "@/app/pedidos/conferencia/acoes";
import FotoComLupa from "@/components/ui/FotoComLupa";
import { tipoDoBipe } from "@/lib/conferencia/regras";
import { ligarSom, somLigado, tocar } from "@/lib/conferencia/sons";
import { propsDoFundo } from "@/lib/fundoDaJanela";

import BlocoDaEmbalagem from "./BlocoDaEmbalagem";
import PassosDaVenda from "./PassosDaVenda";
import { NOME_DO_CANAL } from "./formato";

/**
 * "Conferir vendas" (05/12/2026, spec 2026-12-05-conferencia-de-vendas-design.md, entrega 1). Nesta janela o operador
 * precisa ver primeiro o que falta (as linhas vermelhas) e a acao principal e bipar.
 *
 * O campo de bipe fica sempre com o foco: o leitor funciona como teclado e termina com Enter, e um Enter num botao focado
 * "clicaria" o botao. Por isso os botoes da janela nao pegam o foco no clique (`naoRoubarFoco`) e o foco volta ao campo
 * depois de cada resposta. Nao ha "Sair sem salvar?": cada bipe ja foi gravado no servidor.
 */

const FUSO = "America/Sao_Paulo";
const quando = (data) => (data ? new Date(data).toLocaleString("pt-BR", { timeZone: FUSO, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "");
const pecas = (n) => (n === 1 ? "1 peça" : `${n} peças`);
const naoRoubarFoco = (evento) => evento.preventDefault();

function textoDaConfirmacao(linha) {
  if (linha.bipada === 0 && linha.aceita === 0) return `Confirmar ${pecas(linha.pedida)} de ${linha.codigo || linha.titulo} sem bipar?`;
  return `${linha.falta === 1 ? "Falta" : "Faltam"} ${pecas(linha.falta)} para completar. Aceitar assim?`;
}

export default function JanelaConferencia({ aoFechar }) {
  const [campo, setCampo] = useState("");
  const [conferencia, setConferencia] = useState(null);
  const [erro, setErro] = useState(null);
  const [confirmacao, setConfirmacao] = useState(null);
  // O aviso do Reabrir (venda com nota ou etiqueta, revisao final I-2): o Cancelar tem o foco.
  const [avisoReabrir, setAvisoReabrir] = useState(null);
  const cancelarReabrirRef = useRef(null);
  const [som, setSom] = useState(() => somLigado());
  const [ocupado, iniciar] = useTransition();
  const campoRef = useRef(null);
  const aceitarRef = useRef(null);
  const embalagemRef = useRef(null);
  const passosRef = useRef(null);
  // O leitor bipa o saquinho seguinte antes de o servidor responder o anterior: os codigos esperam aqui, em ordem, e o
  // campo ja fica livre. Sem a fila o 2o codigo ficava no campo e grudava no 3o.
  const fila = useRef([]);
  const trabalhando = useRef(false);

  // O foco volta ao campo depois de cada resposta e ao fechar a confirmacao; com ela aberta, fica no Aceitar. Quem esta
  // escolhendo a embalagem, digitando o peso da balanca ou numa janela dos passos (nota, etiqueta) fica onde esta.
  useEffect(() => {
    const ativo = document.activeElement;
    if (avisoReabrir) cancelarReabrirRef.current?.focus();
    else if (confirmacao) aceitarRef.current?.focus();
    else if (!ocupado && !embalagemRef.current?.contains(ativo) && !passosRef.current?.contains(ativo)) campoRef.current?.focus();
  }, [confirmacao, avisoReabrir, conferencia, erro, ocupado]);

  useEffect(() => {
    function tecla(evento) {
      if (evento.key !== "Escape") return;
      evento.preventDefault();
      if (avisoReabrir) setAvisoReabrir(null);
      else if (confirmacao) setConfirmacao(null);
      else aoFechar();
    }
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [confirmacao, avisoReabrir, aoFechar]);

  function aplicar(resposta) {
    if (resposta?.conferencia) setConferencia(resposta.conferencia);
    if (!resposta?.ok) {
      setErro(resposta?.erro ?? "Não foi possível concluir. Tente de novo.");
      tocar("erro");
      return;
    }
    setErro(null);
    if (resposta.som) tocar(resposta.som);
  }

  // Sem venda aberta, tudo e venda (o numero do pedido do ML tem 16 digitos e seria lido como etiqueta); com venda aberta,
  // so PV311 ou ate 9 digitos trocam de venda, e a anterior fica gravada como estava.
  function enviar(evento) {
    evento.preventDefault();
    const texto = campo.trim();
    if (!texto) return;
    setCampo("");
    fila.current.push(texto);
    if (trabalhando.current) return;
    trabalhando.current = true;
    iniciar(async () => {
      // A venda de cada bipe e a da resposta anterior (o estado da tela so muda depois desta volta).
      let atual = conferencia;
      try {
        while (fila.current.length) {
          const proximo = fila.current.shift();
          const abrir = !atual || tipoDoBipe(proximo)?.tipo === "venda";
          let resposta;
          if (!abrir && atual.somenteLeitura) resposta = { ok: false, erro: atual.motivo };
          else resposta = abrir ? await abrirConferenciaAcao(proximo) : await biparAcao(atual.id, proximo);
          if (resposta?.conferencia) atual = resposta.conferencia;
          aplicar(resposta);
        }
      } catch {
        // Sem resposta do servidor (rede): o que estava na fila nao foi conferido e precisa ser bipado de novo.
        aplicar({ ok: false, erro: "Não foi possível concluir. Bipe de novo." });
      } finally {
        fila.current = [];
        trabalhando.current = false;
      }
    });
  }

  const agir = (acao, id) => iniciar(async () => aplicar(await acao(id)));
  const escolherEmbalagem = (embalagemId, peso) => iniciar(async () => aplicar(await escolherEmbalagemAcao(conferencia.id, embalagemId, peso)));

  // Reabrir: a 1a chamada pode voltar com o aviso (`confirmar`); so a resposta ao aviso reabre de fato.
  function reabrir(confirmado = false) {
    const id = conferencia.id;
    setAvisoReabrir(null);
    iniciar(async () => {
      const resposta = await reabrirConferenciaAcao(id, confirmado);
      if (resposta?.confirmar) {
        if (resposta.conferencia) setConferencia(resposta.conferencia);
        setAvisoReabrir(resposta.confirmar);
        return;
      }
      aplicar(resposta);
    });
  }

  function aceitar() {
    const linha = confirmacao;
    setConfirmacao(null);
    agir(aceitarLinhaAcao, linha.id);
  }

  function alternarSom() {
    ligarSom(!som);
    setSom(!som);
  }

  const podeEscrever = conferencia && !conferencia.somenteLeitura && conferencia.id;
  const concluida = conferencia?.situacao === "CONCLUIDA" && !conferencia.somenteLeitura;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-slate-900/50 p-4 pt-[5vh]" {...propsDoFundo(aoFechar)}>
      <section role="dialog" aria-modal="true" aria-labelledby="conferencia-titulo" className="flex max-h-[90vh] w-full max-w-5xl flex-col rounded-lg border border-borda bg-superficie shadow-2xl">
        <header className="flex items-center justify-between gap-3 border-b border-borda px-5 py-3">
          <h2 id="conferencia-titulo" className="font-semibold text-balance">
            Conferir vendas
          </h2>
          <div className="-mr-2 flex items-center">
            <button
              type="button"
              onMouseDown={naoRoubarFoco}
              onClick={alternarSom}
              aria-pressed={som}
              aria-label={som ? "Silenciar os sons" : "Ligar os sons"}
              title={som ? "Silenciar os sons" : "Ligar os sons"}
              className="rounded p-2.5 text-suave transition-colors hover:bg-fundo hover:text-texto"
            >
              {som ? <Volume2 size={18} aria-hidden="true" /> : <VolumeX size={18} aria-hidden="true" />}
            </button>
            <button type="button" onMouseDown={naoRoubarFoco} onClick={aoFechar} aria-label="Fechar" className="rounded p-2.5 text-suave transition-colors hover:bg-fundo hover:text-texto">
              <X size={18} aria-hidden="true" />
            </button>
          </div>
        </header>

        <div className="border-b border-borda px-5 py-3">
          <form onSubmit={enviar} className="relative">
            <ScanBarcode size={18} aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-suave" />
            <input
              ref={campoRef}
              value={campo}
              onChange={(evento) => setCampo(evento.target.value)}
              placeholder="Bipe a folha ou digite o número da venda"
              aria-label="Bipe a folha ou digite o número da venda"
              aria-busy={ocupado}
              autoComplete="off"
              spellCheck={false}
              className="h-11 w-full rounded-md border border-borda bg-fundo pr-3 pl-10 font-mono text-base outline-none focus:border-acento focus:ring-2 focus:ring-acento/30"
            />
          </form>
          {erro && (
            <p role="alert" className="mt-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm font-medium text-red-800">
              {erro}
            </p>
          )}
        </div>

        {conferencia && (
          <>
            <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2 px-5 pt-4">
              <div className="min-w-0">
                <p className="text-lg font-semibold tabular-nums">Venda {conferencia.numeroDaVenda}</p>
                <p className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-sm text-suave">
                  <span>{NOME_DO_CANAL[conferencia.canal] ?? conferencia.canal}</span>
                  <span className="tabular-nums">Pedido {conferencia.numero}</span>
                  {conferencia.cliente && <span className="text-texto">{conferencia.cliente}</span>}
                  <span>{conferencia.envio}</span>
                  {conferencia.prazo?.texto && <span className={conferencia.prazo.atrasado ? "font-semibold text-red-700" : ""}>{conferencia.prazo.texto}</span>}
                </p>
              </div>
              <p className="text-sm whitespace-nowrap text-suave tabular-nums">
                <strong className="text-texto">
                  {conferencia.resumo.completas} de {conferencia.resumo.total}
                </strong>{" "}
                {conferencia.resumo.total === 1 ? "linha conferida" : "linhas conferidas"}
              </p>
            </div>

            {conferencia.observacoes.length > 0 && (
              <div className="mx-5 mt-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                {conferencia.observacoes.map((texto) => (
                  <p key={texto} className="text-pretty">
                    {texto}
                  </p>
                ))}
              </div>
            )}

            {conferencia.somenteLeitura && (
              <p className="mx-5 mt-3 flex items-center gap-2 text-sm text-suave">
                <Lock size={14} aria-hidden="true" /> {conferencia.motivo} Só leitura.
              </p>
            )}

            {concluida && (
              <div className="mx-5 mt-3 space-y-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
                <div className="flex items-center justify-between gap-3" role="status">
                  <span className="flex items-center gap-2 font-medium">
                    <CircleCheck size={16} aria-hidden="true" /> Conferida{conferencia.concluidaPor ? ` por ${conferencia.concluidaPor}` : ""} em {quando(conferencia.concluidaEm)}
                  </span>
                  <button type="button" onMouseDown={naoRoubarFoco} onClick={() => reabrir()} disabled={ocupado} className="rounded px-2 py-1 font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50">
                    Reabrir conferência
                  </button>
                </div>
                <BlocoDaEmbalagem
                  key={`${conferencia.id}:${conferencia.embalagem?.id ?? ""}:${conferencia.embalagem?.pesoKg ?? ""}`}
                  conferencia={conferencia}
                  ocupado={ocupado}
                  quando={quando}
                  aoEscolher={escolherEmbalagem}
                  aoTirar={() => agir(tirarEmbalagemAcao, conferencia.id)}
                  aoVoltarAoBipe={() => campoRef.current?.focus()}
                  blocoRef={embalagemRef}
                />
                {/* Entrega 3a: os passos da nota e da etiqueta, so com a embalagem escolhida. */}
                {conferencia.embalagem && conferencia.passos && (
                  <PassosDaVenda key={conferencia.id} conferencia={conferencia} ocupado={ocupado} aoMudar={setConferencia} aoVoltarAoBipe={() => campoRef.current?.focus()} blocoRef={passosRef} />
                )}
              </div>
            )}

            {conferencia.somenteLeitura && conferencia.embalagem && (
              <div className="mx-5 mt-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
                <BlocoDaEmbalagem conferencia={conferencia} ocupado quando={quando} aoEscolher={() => {}} aoTirar={() => {}} />
              </div>
            )}

            <div className="mt-3 min-h-0 flex-1 overflow-y-auto px-5 pb-5">
              <table className="w-full table-fixed border-separate border-spacing-y-1 text-sm">
                <colgroup>
                  <col className="w-14" />
                  <col className="w-20" />
                  <col className="w-32" />
                  <col />
                  <col className="w-32" />
                  <col className="w-28" />
                </colgroup>
                <thead className="text-left text-xs text-suave">
                  <tr>
                    <th className="px-2 font-medium">
                      <span className="sr-only">Foto</span>
                    </th>
                    <th className="px-2 font-medium">Local</th>
                    <th className="px-2 font-medium">Código</th>
                    <th className="px-2 font-medium">Produto</th>
                    <th className="px-2 text-right font-medium">Peças</th>
                    <th className="px-2 font-medium">
                      <span className="sr-only">Ações</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {conferencia.linhas.map((linha) => {
                    const completa = linha.situacao === "completa";
                    const cor = linha.servico ? "bg-fundo text-suave" : completa ? "bg-emerald-50" : "bg-red-50";
                    const borda = linha.servico ? "border-l-zinc-300" : completa ? "border-l-emerald-600" : "border-l-red-500";
                    const contada = linha.bipada + linha.aceita;
                    return (
                      <tr key={linha.chave} className={cor}>
                        <td className={`rounded-l-md border-l-4 px-2 py-1.5 ${borda}`}>{linha.foto ? <FotoComLupa src={linha.foto} alt={linha.titulo} className="h-9 w-9" /> : <span className="block h-9 w-9" />}</td>
                        <td className="truncate px-2 py-1.5 font-semibold">{linha.localizacao || "—"}</td>
                        <td className="truncate px-2 py-1.5 font-mono text-xs font-semibold">{linha.codigo || "—"}</td>
                        <td className="truncate px-2 py-1.5">{linha.titulo}</td>
                        <td className="px-2 py-1.5 text-right tabular-nums">
                          {linha.servico ? (
                            "Serviço"
                          ) : (
                            <>
                              <span className={`block font-semibold ${completa ? "text-emerald-800" : "text-red-800"}`}>
                                {contada} de {linha.pedida}
                              </span>
                              {linha.aceita > 0 && (
                                <span className="block text-xs text-suave" title={`Aceito no OK${linha.aceitaPor ? ` por ${linha.aceitaPor}` : ""} em ${quando(linha.aceitaEm)}`}>
                                  {linha.aceita} no OK
                                </span>
                              )}
                              {linha.faltaNoEstoque > 0 && <span className="block text-xs text-amber-700">faltam {linha.faltaNoEstoque} no estoque</span>}
                            </>
                          )}
                        </td>
                        <td className="rounded-r-md px-2 py-1.5 text-right whitespace-nowrap">
                          {podeEscrever && !linha.servico && linha.id && (
                            <span className="inline-flex gap-1">
                              {!completa && (
                                <button type="button" onMouseDown={naoRoubarFoco} onClick={() => setConfirmacao(linha)} disabled={ocupado} className="min-h-9 rounded-md border border-borda bg-superficie px-3 font-semibold transition-[background-color,scale] duration-150 hover:bg-fundo active:scale-[0.97] disabled:opacity-50">
                                  OK
                                </button>
                              )}
                              {contada > 0 && (
                                <button type="button" onMouseDown={naoRoubarFoco} onClick={() => agir(desfazerLinhaAcao, linha.id)} disabled={ocupado} className="min-h-9 rounded-md px-2 text-xs font-semibold text-acento transition-colors hover:bg-superficie disabled:opacity-50">
                                  Desfazer
                                </button>
                              )}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      {avisoReabrir && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/40 p-4" {...propsDoFundo(() => setAvisoReabrir(null))}>
          <section role="alertdialog" aria-modal="true" aria-labelledby="reabrir-titulo" aria-describedby="reabrir-texto" className="w-full max-w-sm rounded-lg border border-borda bg-superficie p-5 shadow-2xl">
            <h3 id="reabrir-titulo" className="font-semibold text-balance">
              Reabrir a conferência?
            </h3>
            <p id="reabrir-texto" className="mt-1 text-sm text-pretty text-suave">
              {avisoReabrir}
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button ref={cancelarReabrirRef} type="button" onClick={() => setAvisoReabrir(null)} className="rounded-md px-3 py-2 text-sm font-medium text-suave hover:bg-fundo hover:text-texto">
                Cancelar
              </button>
              <button type="button" onClick={() => reabrir(true)} className="rounded-md bg-acento px-3 py-2 text-sm font-medium text-white transition-[opacity,scale] duration-150 hover:opacity-90 active:scale-[0.97]">
                Reabrir
              </button>
            </div>
          </section>
        </div>
      )}

      {confirmacao && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/40 p-4" {...propsDoFundo(() => setConfirmacao(null))}>
          <section role="alertdialog" aria-modal="true" aria-labelledby="confirmacao-texto" className="w-full max-w-sm rounded-lg border border-borda bg-superficie p-5 shadow-2xl">
            <p id="confirmacao-texto" className="font-medium text-pretty">
              {textoDaConfirmacao(confirmacao)}
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => setConfirmacao(null)} className="rounded-md px-3 py-2 text-sm font-medium text-suave hover:bg-fundo hover:text-texto">
                Cancelar
              </button>
              <button ref={aceitarRef} type="button" onClick={aceitar} className="rounded-md bg-acento px-3 py-2 text-sm font-medium text-white transition-[opacity,scale] duration-150 hover:opacity-90 active:scale-[0.97]">
                Aceitar
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
