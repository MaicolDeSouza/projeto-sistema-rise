"use client";

import { useEffect, useState, useTransition } from "react";
import { Loader2, Trash2, X } from "lucide-react";

import {
  adicionarNotaAcao,
  encerrarReclamacaoLojaAcao,
  excluirNotaAcao,
  lerReclamacaoLojaAcao,
  reabrirReclamacaoLojaAcao,
} from "@/app/atendimento/acoes-loja";
import { CLASSE_CAMPO } from "@/components/cadastros/Campo";
import Pergunta from "@/components/compras/Pergunta";
import { propsDoFundo } from "@/lib/fundoDaJanela";
import { TEXTO_DO_GRUPO } from "@/lib/pedidos/reclamacoesTextos";

const FUSO = "America/Sao_Paulo";
const BOTAO = "inline-flex items-center gap-1.5 rounded-md px-3 py-2 text-sm font-medium transition-[background-color,opacity,transform] duration-150 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50";
const TEXTO_DO_CANAL = { BLING: "Bling", LOJA_INTEGRADA: "Loja Integrada" };
const QUEM = { CLIENTE: "Cliente", LOJA: "Nós" };

const dataHora = (em) => (em ? new Intl.DateTimeFormat("pt-BR", { timeZone: FUSO, day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(em)) : "");

// Esc na captura, como o `Pergunta` (e antes de qualquer ouvinte da pagina). Varios ouvintes no mesmo `document` rodam
// todos; por isso a janela de baixo recebe um `aoEsc` vazio enquanto um popup esta aberto (`semPopup`).
function useEsc(aoEsc) {
  useEffect(() => {
    const ouvir = (evento) => {
      if (evento.key !== "Escape") return;
      evento.stopPropagation();
      aoEsc();
    };
    document.addEventListener("keydown", ouvir, true);
    return () => document.removeEventListener("keydown", ouvir, true);
  }, [aoEsc]);
}

/** Uma fala da linha do tempo: o cliente a esquerda, a loja a direita (o mesmo desenho das conversas do ML). */
function Balao({ texto, de, autor, em, aoExcluir }) {
  const daLoja = de === "LOJA";
  return (
    <div className={`group flex flex-col ${daLoja ? "items-end" : "items-start"}`}>
      <p className={`max-w-[85%] rounded-lg px-3 py-2 text-sm leading-relaxed whitespace-pre-wrap ${daLoja ? "bg-acento/10" : "border border-borda bg-superficie"}`}>{texto}</p>
      <span className="mt-0.5 flex items-center gap-1.5 text-[11px] text-suave tabular-nums">
        {QUEM[de]} · {autor ? `${autor} · ` : ""}
        {dataHora(em)}
        {aoExcluir && (
          <button type="button" onClick={aoExcluir} title="Excluir esta nota" aria-label="Excluir esta nota" className="rounded p-0.5 text-suave hover:bg-fundo hover:text-red-600 focus-visible:text-red-600">
            <Trash2 size={12} aria-hidden="true" />
          </button>
        )}
      </span>
    </div>
  );
}

/** Encerrar: a resolucao e obrigatoria; "Aberta por engano" e um atalho para a que e so desfazer uma abertura errada. */
function JanelaEncerrar({ porEngano, ocupado, erro, aoEncerrar, aoRecuar }) {
  const [resolucao, setResolucao] = useState("");
  useEsc(aoRecuar);
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/50 p-4" {...propsDoFundo(aoRecuar)}>
      <section role="dialog" aria-modal="true" aria-label="Encerrar reclamação" className="w-full max-w-md rounded-lg border border-borda bg-superficie p-5 shadow-2xl">
        <h2 className="font-semibold">Encerrar a reclamação</h2>
        <label className="mt-3 block text-sm font-semibold">
          Como foi resolvida
          <textarea autoFocus rows={3} value={resolucao} onChange={(e) => setResolucao(e.target.value)} className={`${CLASSE_CAMPO} mt-1 border-borda font-normal`} />
        </label>
        <button type="button" onClick={() => setResolucao(porEngano)} className="mt-2 rounded-full border border-borda px-3 py-1 text-xs font-medium text-suave hover:text-texto">
          {porEngano}
        </button>
        {erro && (
          <p role="alert" className="mt-3 text-sm text-red-600">
            {erro}
          </p>
        )}
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={aoRecuar} className={`${BOTAO} border border-borda hover:bg-fundo`}>
            Cancelar
          </button>
          <button type="button" onClick={() => aoEncerrar(resolucao)} disabled={ocupado || !resolucao.trim()} title={!resolucao.trim() ? "Escreva como foi resolvida" : undefined} className={`${BOTAO} bg-acento text-white hover:bg-acento/90`}>
            {ocupado && <Loader2 size={14} className="animate-spin" aria-hidden="true" />}
            Encerrar
          </button>
        </div>
      </section>
    </div>
  );
}

/**
 * A janela da reclamacao da Loja 4hobby (Pos-venda, spec 5.4). O operador ve primeiro a historia do caso, o que o cliente
 * disse e o que respondemos, e a acao principal e anotar o proximo passo. Encerrar e Reabrir (o desfazer) ficam ao lado.
 */
export default function JanelaReclamacaoLoja({ id, pode, resolucaoPorEngano, aoFechar }) {
  const [r, setR] = useState(null);
  const [erro, setErro] = useState(null);
  const [texto, setTexto] = useState("");
  const [de, setDe] = useState("LOJA");
  const [encerrando, setEncerrando] = useState(false);
  const [excluindo, setExcluindo] = useState(null);
  const [saindo, setSaindo] = useState(false);
  const [pendente, iniciar] = useTransition();

  useEffect(() => {
    let vivo = true;
    lerReclamacaoLojaAcao(id).then((resposta) => {
      if (!vivo) return;
      if (resposta?.ok) setR(resposta.reclamacao);
      else setErro(resposta?.erro ?? "Não foi possível abrir.");
    });
    return () => {
      vivo = false;
    };
  }, [id]);

  // Nota digitada e nao guardada: perguntar antes de descartar ("Sair sem salvar?", padrao do Rise).
  const fechar = () => {
    if (pendente) return;
    if (texto.trim()) setSaindo(true);
    else aoFechar();
  };
  const semPopup = !encerrando && !excluindo && !saindo;
  useEsc(semPopup ? fechar : () => {});

  // Roda uma acao e troca a reclamacao pela que o servidor devolve; o erro fica na janela, no lugar de quem o causou.
  function rodar(trabalho, aoDarCerto) {
    setErro(null);
    iniciar(async () => {
      const resposta = await trabalho();
      if (!resposta?.ok) return setErro(resposta?.erro ?? "Não foi possível concluir.");
      setR(resposta.reclamacao);
      aoDarCerto?.();
    });
  }

  const aberta = r?.status === "ABERTA";
  const semPermissao = "Sem permissão para anotar reclamações";
  const nota = excluindo ? r?.notas.find((n) => n.id === excluindo) : null;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/50 p-4 pt-12" {...propsDoFundo(fechar)}>
      <section role="dialog" aria-modal="true" aria-label="Reclamação da Loja 4hobby" className="flex max-h-[calc(100vh-4rem)] w-full max-w-2xl flex-col rounded-lg border border-borda bg-superficie shadow-2xl">
        <header className="flex items-start justify-between gap-4 border-b border-borda px-5 py-4">
          <div className="min-w-0">
            {r ? (
              <>
                <p className="flex items-center gap-2 text-xs text-suave">
                  Reclamação {r.numero}
                  <span className="inline-flex items-center gap-1.5 font-medium text-texto">
                    <span aria-hidden="true" className={`h-2 w-2 rounded-full ${aberta ? "bg-amber-500" : "bg-emerald-500"}`} />
                    {aberta ? "Aberta" : "Encerrada"}
                  </span>
                </p>
                <h2 className="mt-0.5 truncate font-semibold" title={TEXTO_DO_GRUPO[r.motivo] ?? r.motivo}>
                  {TEXTO_DO_GRUPO[r.motivo] ?? r.motivo}
                </h2>
                <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-suave">
                  {r.pedido && (
                    <a href={`/pedidos/${r.pedido.id}`} target="_blank" rel="noopener noreferrer" className="text-acento hover:underline">
                      Pedido {r.pedido.numero}
                    </a>
                  )}
                  {r.pedido && <span>{TEXTO_DO_CANAL[r.pedido.canal] ?? r.pedido.canal}</span>}
                  {r.pedido?.comprador && <span>{r.pedido.comprador}</span>}
                  <span className="tabular-nums">
                    Aberta {dataHora(r.abertaEm)} por {r.abertaPor || "—"}
                  </span>
                </p>
              </>
            ) : (
              <h2 className="font-semibold">Reclamação da Loja 4hobby</h2>
            )}
          </div>
          <button type="button" onClick={fechar} aria-label="Fechar" title="Fechar" className="rounded p-1 text-suave hover:bg-fundo hover:text-texto">
            <X size={18} aria-hidden="true" />
          </button>
        </header>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 py-4">
          {!r && !erro && (
            <p className="flex items-center gap-2 text-sm text-suave">
              <Loader2 size={14} className="animate-spin" aria-hidden="true" /> Abrindo a reclamação…
            </p>
          )}
          {r && (
            <>
              <Balao texto={r.descricao} de="CLIENTE" autor={r.abertaPor} em={r.abertaEm} />
              {r.notas.map((n) => (
                <Balao key={n.id} texto={n.texto} de={n.de} autor={n.autor} em={n.em} aoExcluir={aberta && pode ? () => setExcluindo(n.id) : null} />
              ))}
              {!aberta && (
                <div className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
                  <p className="font-medium">Encerrada: {r.resolucao}</p>
                  <p className="mt-0.5 text-xs tabular-nums">
                    {dataHora(r.encerradaEm)} por {r.encerradaPor || "—"}
                  </p>
                </div>
              )}
            </>
          )}
          {erro && (
            <p role="alert" className="text-sm text-red-600">
              {erro}
            </p>
          )}
        </div>

        {r && (
          <footer className="border-t border-borda px-5 py-4">
            {aberta ? (
              <>
                <div className="mb-2 flex items-center gap-1.5" role="radiogroup" aria-label="Quem falou">
                  {Object.keys(QUEM).map((chave) => (
                    <label key={chave} className={`cursor-pointer rounded-full border px-3 py-1 text-xs font-medium transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-acento ${de === chave ? "border-acento bg-acento/10 text-acento" : "border-borda text-suave hover:text-texto"}`}>
                      <input type="radio" name="de" value={chave} checked={de === chave} onChange={() => setDe(chave)} className="sr-only" />
                      {chave === "CLIENTE" ? "O cliente disse" : "Nós respondemos"}
                    </label>
                  ))}
                </div>
                <textarea
                  rows={3}
                  value={texto}
                  onChange={(e) => setTexto(e.target.value)}
                  disabled={!pode}
                  title={!pode ? semPermissao : undefined}
                  aria-label="Nota"
                  className={`${CLASSE_CAMPO} border-borda`}
                />
                <div className="mt-3 flex items-center justify-between gap-2">
                  <button type="button" onClick={() => setEncerrando(true)} disabled={!pode || pendente} title={!pode ? semPermissao : undefined} className={`${BOTAO} border border-borda hover:bg-fundo`}>
                    Encerrar
                  </button>
                  <button
                    type="button"
                    onClick={() => rodar(() => adicionarNotaAcao(r.id, texto, de), () => setTexto(""))}
                    disabled={!pode || pendente || !texto.trim()}
                    title={!pode ? semPermissao : !texto.trim() ? "Escreva a nota" : undefined}
                    className={`${BOTAO} bg-acento font-semibold text-white hover:bg-acento/90`}
                  >
                    {pendente && <Loader2 size={14} className="animate-spin" aria-hidden="true" />}
                    Adicionar nota
                  </button>
                </div>
              </>
            ) : (
              <div className="flex justify-end">
                <button type="button" onClick={() => rodar(() => reabrirReclamacaoLojaAcao(r.id))} disabled={!pode || pendente} aria-label="Reabrir reclamação" title={!pode ? semPermissao : "Volta a aberta, sem a resolução. As notas ficam."} className={`${BOTAO} border border-borda hover:bg-fundo`}>
                  {pendente && <Loader2 size={14} className="animate-spin" aria-hidden="true" />}
                  Reabrir
                </button>
              </div>
            )}
          </footer>
        )}
      </section>

      {encerrando && (
        <JanelaEncerrar
          porEngano={resolucaoPorEngano}
          ocupado={pendente}
          erro={erro}
          aoRecuar={() => (setEncerrando(false), setErro(null))}
          aoEncerrar={(resolucao) => rodar(() => encerrarReclamacaoLojaAcao(r.id, resolucao), () => setEncerrando(false))}
        />
      )}
      {nota && (
        <Pergunta titulo="Excluir esta nota?" confirmar="Excluir nota" recuar="Manter" destrutiva ocupado={pendente} aoRecuar={() => setExcluindo(null)} aoConfirmar={() => rodar(() => excluirNotaAcao(r.id, nota.id), () => setExcluindo(null))}>
          <span className="block rounded border border-borda bg-fundo px-2.5 py-2 whitespace-pre-wrap text-texto">{nota.texto}</span>
          <span className="mt-1.5 block text-xs">
            {QUEM[nota.de]} · {dataHora(nota.em)}
          </span>
        </Pergunta>
      )}
      {saindo && (
        <Pergunta titulo="Sair sem salvar?" confirmar="Sair sem salvar" recuar="Continuar editando" destrutiva aoRecuar={() => setSaindo(false)} aoConfirmar={aoFechar}>
          A nota que você digitou ainda não foi adicionada.
        </Pergunta>
      )}
    </div>
  );
}
