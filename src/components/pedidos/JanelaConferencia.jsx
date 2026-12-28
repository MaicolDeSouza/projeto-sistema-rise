"use client";

import { useEffect, useLayoutEffect, useRef, useState, useTransition } from "react";
import { ArrowRight, Check, Clock, Lock, Minus, ScanBarcode, Volume2, VolumeX, X } from "lucide-react";

import { abrirConferenciaAcao, aceitarLinhaAcao, biparAcao, desfazerLinhaAcao, escolherEmbalagemAcao, reabrirConferenciaAcao, tirarEmbalagemAcao } from "@/app/pedidos/conferencia/acoes";
import FotoComLupa from "@/components/ui/FotoComLupa";
import { etapasDaConferencia } from "@/lib/conferencia/etapas";
import { tipoDoBipe } from "@/lib/conferencia/regras";
import { ligarSom, somLigado, tocar } from "@/lib/conferencia/sons";
import { propsDoFundo } from "@/lib/fundoDaJanela";

import BlocoDaEmbalagem from "./BlocoDaEmbalagem";
import PassosDaVenda from "./PassosDaVenda";
import { NOME_DO_CANAL } from "./formato";

/**
 * "Conferir vendas" (05/12/2026, spec 2026-12-05-conferencia-de-vendas-design.md, entrega 1). Desde 26/12/2026 sao 5
 * etapas numa lista (desenho aprovado pelo dono): Folha lida, Conferir as pecas, Embalagem, Nota fiscal e Etiqueta de envio.
 * Nesta janela o operador precisa ver primeiro em que etapa esta, e a acao principal e a dela: so a etapa de agora (azul)
 * fica aberta e tem botoes; a concluida fecha numa linha verde com o resumo e abre no clique, para corrigir. A regra de cada
 * etapa e pura (`etapasDaConferencia`) e sai do retrato do servidor, entao ela avanca sozinha.
 *
 * O campo de bipe aparece nas etapas 1 e 2; depois ele continua ouvindo o leitor, sem ser desenhado: bipar outra folha
 * troca de venda em qualquer etapa.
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

const ESTILO_DA_ETAPA = {
  feita: { circulo: "bg-emerald-600 text-white", barra: "bg-emerald-600", titulo: "text-texto", lado: "text-emerald-700" },
  agora: { circulo: "bg-acento text-white", barra: "bg-acento", titulo: "text-texto", lado: "text-acento" },
  adiada: { circulo: "bg-amber-400 text-amber-950", barra: "bg-amber-400", titulo: "text-texto", lado: "text-amber-700" },
  aguardando: { circulo: "bg-borda text-suave", barra: "bg-zinc-400", titulo: "text-texto", lado: "text-suave" },
  fora: { circulo: "bg-borda text-suave", barra: "bg-zinc-400", titulo: "text-texto", lado: "text-suave" },
  pendente: { circulo: "border-2 border-borda text-suave", barra: "bg-borda", titulo: "text-suave", lado: "text-suave" },
};
const LADO_DA_ETAPA = { feita: "Concluído", agora: "Fazer agora", adiada: "Pendente", aguardando: "Aguardando", fora: "Fora do Rise", pendente: "Pendente" };

/**
 * O campo do leitor. Ele muda de lugar com a etapa, e trocar de lugar o remonta: o foco (e o fim do que ja foi digitado)
 * volta no mesmo instante, antes de pintar, para o leitor nao perder tecla.
 */
function CampoDeBipe({ campoRef, valor, aoMudar, aoEnviar, ocupado, texto, escondido = false }) {
  useLayoutEffect(() => {
    const campo = campoRef.current;
    if (!campo || (document.activeElement && document.activeElement !== document.body)) return;
    campo.focus({ preventScroll: true });
    campo.setSelectionRange(campo.value.length, campo.value.length);
  }, [campoRef]);
  return (
    <form onSubmit={aoEnviar} className={escondido ? "sr-only" : "relative"}>
      {!escondido && <ScanBarcode size={18} aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-suave" />}
      <input
        ref={campoRef}
        value={valor}
        onChange={(evento) => aoMudar(evento.target.value)}
        placeholder={texto}
        aria-label={texto}
        aria-busy={ocupado}
        autoComplete="off"
        spellCheck={false}
        className="h-11 w-full rounded-md border border-acento bg-superficie pr-3 pl-10 font-mono text-base outline-none focus:ring-2 focus:ring-acento/30"
      />
    </form>
  );
}

/** Uma etapa da lista: o circulo, o titulo, o que dizer a direita e, aberta, o conteudo. */
function Etapa({ etapa, aberta, aoClicar, children }) {
  const estilo = ESTILO_DA_ETAPA[etapa.estado];
  const Icone = { feita: Check, aguardando: Clock, fora: Minus }[etapa.estado];
  const linha = etapa.resumo ?? (etapa.estado === "aguardando" || etapa.estado === "fora" ? etapa.texto : null);
  const cabeca = (
    <>
      <span className={`flex size-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold tabular-nums ${estilo.circulo}`}>{Icone ? <Icone size={17} strokeWidth={2.5} aria-hidden="true" /> : etapa.numero}</span>
      <span className="min-w-0 flex-1 text-left">
        <span className={`block font-semibold ${estilo.titulo}`}>{etapa.titulo}</span>
        {linha && <span className="block text-sm text-pretty text-suave tabular-nums">{linha}</span>}
      </span>
      <span className={`shrink-0 text-sm font-medium tabular-nums ${estilo.lado}`}>{etapa.estado === "agora" && etapa.texto ? etapa.texto : LADO_DA_ETAPA[etapa.estado]}</span>
    </>
  );
  return (
    <li data-etapa={etapa.id} data-estado={etapa.estado} aria-current={etapa.estado === "agora" ? "step" : undefined} className={`border-l-4 ${etapa.estado === "agora" ? "border-l-acento bg-acento/5" : "border-l-transparent"}`}>
      {aoClicar ? (
        <button type="button" onMouseDown={naoRoubarFoco} onClick={aoClicar} aria-expanded={aberta} title={aberta ? "Fechar esta etapa" : "Abrir esta etapa"} className="flex w-full items-center gap-3 px-4 py-3 transition-colors hover:bg-fundo">
          {cabeca}
        </button>
      ) : (
        <div className="flex items-center gap-3 px-4 py-3">{cabeca}</div>
      )}
      {aberta && children && <div className="pr-4 pb-4 pl-[3.75rem]">{children}</div>}
    </li>
  );
}

/** `vendaInicial` (PV311): a venda em que a janela ja abre, pelo botao "Conferir venda" de dentro dela. */
export default function JanelaConferencia({ aoFechar, vendaInicial = null }) {
  const [campo, setCampo] = useState("");
  const [conferencia, setConferencia] = useState(null);
  const [erro, setErro] = useState(null);
  const [confirmacao, setConfirmacao] = useState(null);
  // O aviso do Reabrir (venda com nota ou etiqueta, revisao final I-2): o Cancelar tem o foco.
  const [avisoReabrir, setAvisoReabrir] = useState(null);
  const cancelarReabrirRef = useRef(null);
  const [som, setSom] = useState(() => somLigado());
  // A etapa concluida que a pessoa abriu para corrigir, e se ela deixou a nota desta venda para depois. Bipar outra folha (ou
  // a mesma de novo) zera as duas: a venda abre direto na etapa que falta.
  const [aberta, setAberta] = useState(null);
  const [notaAdiada, setNotaAdiada] = useState(false);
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
    else if (!ocupado && !embalagemRef.current?.contains(ativo) && !passosRef.current?.contains(ativo)) campoRef.current?.focus({ preventScroll: true });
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
    receber(texto);
  }
  function receber(texto) {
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
          if (abrir && resposta?.ok) {
            setAberta(null);
            setNotaAdiada(false);
          }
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

  // Aberta de dentro de uma venda (27/12/2026): ela entra como se a folha tivesse sido bipada, uma vez so.
  const jaRecebeu = useRef(false);
  useEffect(() => {
    if (!vendaInicial || jaRecebeu.current) return;
    jaRecebeu.current = true;
    receber(vendaInicial);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- so ao abrir a janela; `receber` e outra funcao a cada desenho.
  }, []);

  const agir = (acao, id) => iniciar(async () => aplicar(await acao(id)));
  const escolherEmbalagem = (embalagemId, peso) => iniciar(async () => {
    const resposta = await escolherEmbalagemAcao(conferencia.id, embalagemId, peso);
    aplicar(resposta);
    // Trocada a embalagem, a etapa fecha de novo na linha verde.
    if (resposta?.ok) setAberta(null);
  });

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
  const { etapas, atual, terminou } = etapasDaConferencia(conferencia, { notaAdiada });
  // Na venda so de leitura (ja enviada, cancelada) as pecas ficam a vista.
  const naTela = aberta ?? atual ?? (conferencia?.somenteLeitura ? "pecas" : null);
  const bipando = !conferencia || naTela === "pecas";
  const voltarAoBipe = () => campoRef.current?.focus({ preventScroll: true });

  // A etapa da vez entra na parte visivel da lista quando a venda avanca.
  const listaRef = useRef(null);
  useEffect(() => {
    listaRef.current?.querySelector(`[data-etapa="${naTela}"]`)?.scrollIntoView({ block: "nearest" });
  }, [naTela]);

  function proximaVenda() {
    setConferencia(null);
    setErro(null);
    setAberta(null);
    setNotaAdiada(false);
  }

  /** Clicar numa etapa ja passada abre ou fecha; a da vez e a pendente nao tem clique (a adiada volta a ser a da vez). */
  function cliqueDaEtapa(etapa) {
    if (!conferencia || etapa.id === "folha") return undefined;
    if (etapa.id === atual) return aberta ? () => setAberta(null) : undefined;
    if (etapa.estado === "adiada") return () => setNotaAdiada(false);
    if (etapa.estado === "pendente" || (conferencia.somenteLeitura && etapa.id !== "pecas")) return undefined;
    return () => setAberta(naTela === etapa.id ? null : etapa.id);
  }

  const campoDoLeitor = (texto, escondido) => <CampoDeBipe campoRef={campoRef} valor={campo} aoMudar={setCampo} aoEnviar={enviar} ocupado={ocupado} texto={texto} escondido={escondido} />;
  const passosDaVenda = (etapa) => <PassosDaVenda key={`${conferencia.id}:${etapa}`} etapa={etapa} conferencia={conferencia} ocupado={ocupado} aoMudar={setConferencia} aoVoltarAoBipe={voltarAoBipe} blocoRef={passosRef} />;

  function conteudoDaEtapa(id) {
    if (id === "folha") return conferencia ? null : campoDoLeitor("Bipe a folha ou digite o número da venda");
    if (id === "pecas") return conteudoDasPecas();
    if (id === "embalagem" && concluida) {
      return (
        <BlocoDaEmbalagem
          key={`${conferencia.id}:${conferencia.embalagem?.id ?? ""}:${conferencia.embalagem?.pesoKg ?? ""}`}
          conferencia={conferencia}
          ocupado={ocupado}
          quando={quando}
          aoEscolher={escolherEmbalagem}
          aoTirar={() => agir(tirarEmbalagemAcao, conferencia.id)}
          aoVoltarAoBipe={voltarAoBipe}
          blocoRef={embalagemRef}
        />
      );
    }
    if (!concluida || !conferencia.embalagem || !conferencia.passos) return null;
    if (id === "nota") {
      return (
        <>
          {passosDaVenda("nota")}
          {atual === "nota" && (
            <button type="button" onMouseDown={naoRoubarFoco} onClick={() => setNotaAdiada(true)} disabled={ocupado} title="A venda continua marcada como Sem nota na lista; bipe a folha de novo para voltar aqui" className="mt-2 min-h-9 rounded text-sm text-suave underline underline-offset-2 transition-colors hover:text-texto disabled:opacity-50">
              Deixar para depois
            </button>
          )}
        </>
      );
    }
    return passosDaVenda("etiqueta");
  }

  function conteudoDasPecas() {
    return (
      <>
        {!conferencia.somenteLeitura && campoDoLeitor("Bipe a etiqueta do saquinho")}
        {concluida && (
          <p className="mt-2 flex items-center justify-between gap-3 text-sm text-suave">
            <span>
              Conferida{conferencia.concluidaPor ? ` por ${conferencia.concluidaPor}` : ""} em {quando(conferencia.concluidaEm)}
            </span>
            <button type="button" onMouseDown={naoRoubarFoco} onClick={() => reabrir()} disabled={ocupado} className="min-h-9 rounded px-2 font-semibold text-acento hover:bg-fundo disabled:opacity-50">
              Reabrir conferência
            </button>
          </p>
        )}
        <ul className="mt-2 space-y-1.5 text-sm">
          {conferencia.linhas.map((linha) => {
            const completa = linha.situacao === "completa";
            const cor = linha.servico ? "border-l-zinc-300 bg-fundo text-suave" : completa ? "border-l-emerald-600 bg-emerald-50" : "border-l-red-500 bg-red-50";
            const contada = linha.bipada + linha.aceita;
            return (
              <li key={linha.chave} className={`flex min-h-12 items-center gap-3 rounded-md border-l-4 px-2 py-1.5 ${cor}`}>
                <span className="w-12 shrink-0 truncate font-semibold" title="Local no estoque">
                  {linha.localizacao || "—"}
                </span>
                {linha.foto ? <FotoComLupa src={linha.foto} alt={linha.titulo} className="h-9 w-9 shrink-0" /> : <span className="h-9 w-9 shrink-0" />}
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{linha.titulo}</span>
                  <span className="block truncate font-mono text-xs text-suave">{linha.codigo || "—"}</span>
                </span>
                <span className="shrink-0 text-right tabular-nums">
                  {linha.servico ? (
                    "Serviço"
                  ) : (
                    <>
                      <span className={`flex items-center justify-end gap-1 font-semibold ${completa ? "text-emerald-800" : "text-red-800"}`}>
                        {contada} de {linha.pedida} {completa && <Check size={15} strokeWidth={2.5} aria-hidden="true" />}
                      </span>
                      {linha.aceita > 0 && (
                        <span className="block text-xs text-suave" title={`Aceito no OK${linha.aceitaPor ? ` por ${linha.aceitaPor}` : ""} em ${quando(linha.aceitaEm)}`}>
                          {linha.aceita} no OK
                        </span>
                      )}
                      {linha.faltaNoEstoque > 0 && <span className="block text-xs text-amber-700">faltam {linha.faltaNoEstoque} no estoque</span>}
                    </>
                  )}
                </span>
                {podeEscrever && !linha.servico && linha.id && (
                  <span className="flex w-32 shrink-0 justify-end gap-1">
                    {contada > 0 && (
                      <button type="button" onMouseDown={naoRoubarFoco} onClick={() => agir(desfazerLinhaAcao, linha.id)} disabled={ocupado} className="min-h-9 rounded-md px-2 text-xs font-semibold text-acento transition-colors hover:bg-superficie disabled:opacity-50">
                        Desfazer
                      </button>
                    )}
                    {!completa && (
                      <button type="button" onMouseDown={naoRoubarFoco} onClick={() => setConfirmacao(linha)} disabled={ocupado} className="min-h-9 rounded-md border border-borda bg-superficie px-3 font-semibold transition-[background-color,scale] duration-150 hover:bg-fundo active:scale-[0.97] disabled:opacity-50">
                        OK
                      </button>
                    )}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      </>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-slate-900/50 p-4 pt-[5vh]" {...propsDoFundo(aoFechar)}>
      <section role="dialog" aria-modal="true" aria-labelledby="conferencia-titulo" className="relative flex max-h-[90vh] w-full max-w-3xl flex-col rounded-lg border border-borda bg-superficie shadow-2xl">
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

        {!bipando && campoDoLeitor("Bipe a folha de outra venda", true)}

        {conferencia && (
          <div className="border-b border-borda bg-fundo px-5 py-3">
            <p className="text-lg font-semibold tabular-nums">Venda {conferencia.numeroDaVenda}</p>
            <p className="mt-0.5 text-sm text-suave">
              {[NOME_DO_CANAL[conferencia.canal] ?? conferencia.canal, conferencia.cliente, conferencia.envio].filter(Boolean).join(" · ")}
              {conferencia.prazo?.texto && <span className={conferencia.prazo.atrasado ? "font-semibold text-red-700" : ""}> · {conferencia.prazo.texto}</span>}
            </p>
            <div className="mt-2 flex gap-1.5" aria-hidden="true">
              {etapas.map((etapa) => (
                <span key={etapa.id} className={`h-1.5 flex-1 rounded-full transition-colors duration-300 ${ESTILO_DA_ETAPA[etapa.estado].barra}`} />
              ))}
            </div>
            {conferencia.observacoes.length > 0 && (
              <div className="mt-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                {conferencia.observacoes.map((texto) => (
                  <p key={texto} className="text-pretty">
                    {texto}
                  </p>
                ))}
              </div>
            )}
            {conferencia.somenteLeitura && (
              <p className="mt-2 flex items-center gap-2 text-sm text-suave">
                <Lock size={14} aria-hidden="true" /> {conferencia.motivo} Só leitura.
              </p>
            )}
          </div>
        )}

        {erro && (
          <p role="alert" className="mx-5 mt-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm font-medium text-red-800">
            {erro}
          </p>
        )}

        <ol ref={listaRef} aria-label="Etapas da conferência" className="min-h-0 flex-1 divide-y divide-borda overflow-y-auto">
          {etapas.map((etapa) => (
            <Etapa key={etapa.id} etapa={etapa} aberta={naTela === etapa.id} aoClicar={cliqueDaEtapa(etapa)}>
              {naTela === etapa.id ? conteudoDaEtapa(etapa.id) : null}
            </Etapa>
          ))}
        </ol>

        {terminou && (
          <div className="border-t border-borda px-5 py-3">
            {/* Sem foco: o Enter do leitor nao "clica" aqui; bipar a proxima folha tambem troca de venda. */}
            <button type="button" onMouseDown={naoRoubarFoco} onClick={conferencia.outrasAConferir === 0 ? aoFechar : proximaVenda} className="flex h-11 w-full items-center justify-center gap-2 rounded-md bg-acento font-semibold text-white transition-[background-color,scale] duration-150 hover:bg-acento/90 active:scale-[0.99]">
              {conferencia.outrasAConferir === 0 ? (
                "Fechar"
              ) : (
                <>
                  Próxima venda <ArrowRight size={17} aria-hidden="true" />
                </>
              )}
            </button>
          </div>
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
