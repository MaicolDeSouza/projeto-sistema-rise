"use client";

import { useEffect, useRef, useState } from "react";
import { Search, X } from "lucide-react";

import { buscarClientesDoRascunhoAcao, conferirConfirmacaoAcao, conferirEdicaoAcao, confirmarVendaAcao, desfazerEdicaoAcao, excluirRascunhoAcao, salvarEdicaoNoBlingAcao } from "@/app/pedidos/rascunhos/acoes";
import { moeda } from "@/components/pedidos/formato";
import SeloDoNivel from "@/components/pedidos/SeloDoNivel";
import { propsDoFundo } from "@/lib/fundoDaJanela";

const FUNDO = "fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4";
const JANELA = "flex max-h-[85vh] w-full flex-col rounded-lg bg-superficie shadow-xl";
const SECUNDARIO = "rounded-md px-3 py-2 text-sm text-suave transition-colors hover:bg-fundo hover:text-texto";
const nada = () => {};

function Cabecalho({ id, titulo, aoFechar }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-borda px-5 py-3">
      <h2 id={id} className="text-base font-semibold">
        {titulo}
      </h2>
      <button type="button" onClick={aoFechar} aria-label="Fechar" className="-mr-2 rounded p-2.5 text-suave transition-colors hover:bg-fundo hover:text-texto">
        <X size={16} aria-hidden="true" />
      </button>
    </div>
  );
}

function useEsc(aoFechar) {
  useEffect(() => {
    const aoTeclar = (evento) => evento.key === "Escape" && aoFechar();
    window.addEventListener("keydown", aoTeclar);
    return () => window.removeEventListener("keydown", aoTeclar);
  }, [aoFechar]);
}

/** Escolher (ou trocar) o cliente do rascunho: busca no cadastro pelo nome ou pelo CPF/CNPJ. */
export function JanelaEscolherCliente({ aoEscolher, aoFechar }) {
  const [texto, setTexto] = useState("");
  const [clientes, setClientes] = useState(null);
  const relogio = useRef(null);
  const pedido = useRef(0);
  useEsc(aoFechar);
  useEffect(() => () => clearTimeout(relogio.current), []);

  function digitar(valor) {
    setTexto(valor);
    clearTimeout(relogio.current);
    if (valor.trim().length < 2) {
      setClientes(null);
      return;
    }
    const este = ++pedido.current;
    relogio.current = setTimeout(async () => {
      const resposta = await buscarClientesDoRascunhoAcao(valor);
      if (este === pedido.current) setClientes(resposta?.clientes ?? []);
    }, 250);
  }

  return (
    <div className={FUNDO} {...propsDoFundo(aoFechar)}>
      <div role="dialog" aria-modal="true" aria-labelledby="titulo-escolher-cliente" className={`${JANELA} max-w-lg`}>
        <Cabecalho id="titulo-escolher-cliente" titulo="Cliente da venda" aoFechar={aoFechar} />
        <div className="overflow-y-auto px-5 py-4">
          <div className="relative">
            <Search size={15} aria-hidden="true" className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-suave" />
            <input
              type="search"
              autoFocus
              value={texto}
              onChange={(evento) => digitar(evento.target.value)}
              aria-label="Buscar cliente pelo nome ou CPF/CNPJ"
              placeholder="Nome ou CPF/CNPJ"
              className="w-full rounded-md border border-borda bg-superficie py-2 pr-3 pl-8 text-sm outline-none focus:border-acento"
            />
          </div>
          {clientes && (
            <ul className="mt-3 max-h-64 divide-y divide-borda overflow-y-auto rounded-md border border-borda">
              {clientes.map((cliente) => (
                <li key={cliente.id}>
                  <button type="button" onClick={() => aoEscolher(cliente)} className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm transition-colors hover:bg-fundo">
                    <span className="flex min-w-0 items-center gap-1.5">
                      <span className="truncate">{cliente.nome}</span>
                      <SeloDoNivel nivel={cliente.nivel} />
                    </span>
                    <span className="shrink-0 text-xs text-suave tabular-nums">{cliente.documento ?? "sem documento"}</span>
                  </button>
                </li>
              ))}
              {clientes.length === 0 && <li className="px-3 py-2.5 text-sm text-suave">Nenhum cliente com esse nome ou documento.</li>}
            </ul>
          )}
        </div>
        <div className="flex items-center justify-between gap-2 border-t border-borda px-5 py-3">
          <a href="/cadastros/clientes/novo" target="_blank" rel="noreferrer" className="text-sm text-acento hover:underline">
            Cadastrar cliente novo
          </a>
          <button type="button" onClick={aoFechar} className={SECUNDARIO}>
            Cancelar
          </button>
        </div>
      </div>
    </div>
  );
}

function ListaDeItens({ itens }) {
  return (
    <ul className="max-h-56 divide-y divide-borda overflow-y-auto rounded-md border border-borda text-sm">
      {itens.map((item, indice) => (
        <li key={indice} className="flex items-center gap-3 px-3 py-1.5">
          <span className="w-10 shrink-0 text-right tabular-nums">{item.quantidade}×</span>
          <span className="w-24 shrink-0 text-suave tabular-nums">{item.sku ?? "—"}</span>
          <span className="min-w-0 flex-1 truncate">{item.titulo}</span>
          {item.total !== undefined && <span className="shrink-0 tabular-nums">{moeda.format(item.total)}</span>}
        </li>
      ))}
      {itens.length === 0 && <li className="px-3 py-2 text-suave">Sem itens.</li>}
    </ul>
  );
}

/**
 * "Confirmar venda": mostra o que vai ao Bling e o que impede (cliente, itens sem produto, produto fora do Bling). O
 * botao so acende sem impedimento; a falha fica em vermelho aqui dentro, e o sucesso vira o popup com OK na tela.
 */
export function JanelaConfirmarVenda({ numero, antesDeAbrir, aoConfirmar, aoFechar, edicao = false }) {
  const [conferencia, setConferencia] = useState(null);
  const [erro, setErro] = useState(null);
  const [enviando, setEnviando] = useState(false);
  useEsc(enviando ? nada : aoFechar);

  useEffect(() => {
    let vivo = true;
    (async () => {
      // O que foi digitado e gravado antes de conferir: a janela mostra o que REALMENTE vai ao Bling.
      const salvo = await antesDeAbrir();
      if (!vivo) return;
      if (salvo?.ok === false) {
        setErro(salvo.erro);
        return;
      }
      // Na edicao de uma venda do Bling a mesma janela confere e salva pelo PUT (entrega 2, 23/12/2026).
      const resposta = await (edicao ? conferirEdicaoAcao : conferirConfirmacaoAcao)(numero);
      if (!vivo) return;
      if (resposta?.ok) setConferencia(resposta);
      else setErro(resposta?.erro ?? "Não foi possível conferir o rascunho.");
    })();
    return () => {
      vivo = false;
    };
    // So ao abrir: a janela e montada a cada clique em "Confirmar venda".
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function confirmar() {
    setEnviando(true);
    setErro(null);
    const resultado = await (edicao ? salvarEdicaoNoBlingAcao : confirmarVendaAcao)(numero);
    setEnviando(false);
    if (resultado?.ok) aoConfirmar(resultado);
    else setErro(resultado?.erro ?? (edicao ? "Não foi possível salvar no Bling." : "Não foi possível confirmar a venda."));
  }

  const impedimentos = conferencia?.impedimentos ?? [];
  const pode = Boolean(conferencia) && impedimentos.length === 0 && !enviando;

  return (
    <div className={FUNDO} {...propsDoFundo(enviando ? nada : aoFechar)}>
      <div role="dialog" aria-modal="true" aria-labelledby="titulo-confirmar-venda" className={`${JANELA} max-w-xl`}>
        <Cabecalho id="titulo-confirmar-venda" titulo={edicao ? `Salvar a Venda ${conferencia?.resumo?.venda ?? ""} no Bling` : `Confirmar a venda do rascunho ${numero}`} aoFechar={enviando ? nada : aoFechar} />
        <div className="space-y-3 overflow-y-auto px-5 py-4 text-sm">
          {!conferencia && !erro && <p className="text-suave">Conferindo…</p>}
          {conferencia && (
            <>
              {edicao ? (
                <p>
                  Altera o pedido de venda no <strong>Bling</strong> de <strong>{conferencia.resumo.cliente ?? "(sem cliente)"}</strong>: ele fica com os itens abaixo.{" "}
                  {conferencia.resumo.pagamento === "novo" ? "As parcelas são refeitas pelo pagamento escolhido." : "As parcelas do Bling são mantidas, ajustadas ao total."} Dá para desfazer depois.
                </p>
              ) : (
                <p>
                  Cria o pedido de venda no <strong>Bling</strong> para <strong>{conferencia.resumo.cliente ?? "(sem cliente)"}</strong>. Depois disso o rascunho fecha e a venda aparece em Vendas.
                </p>
              )}
              <ListaDeItens itens={conferencia.resumo.itens} />
              <p className="flex items-center justify-between font-semibold">
                <span>Total</span>
                <span className="tabular-nums">
                  {edicao && conferencia.resumo.totalAntes !== conferencia.resumo.total && <span className="mr-2 font-normal text-suave line-through">{moeda.format(conferencia.resumo.totalAntes)}</span>}
                  {moeda.format(conferencia.resumo.total)}
                </span>
              </p>
              {impedimentos.length > 0 && (
                <ul role="alert" className="space-y-1 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-red-800">
                  {impedimentos.map((motivo) => (
                    <li key={motivo}>{motivo}</li>
                  ))}
                </ul>
              )}
            </>
          )}
          {erro && (
            <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-red-800">
              {erro}
            </p>
          )}
        </div>
        <div className="flex items-center justify-end gap-2 border-t border-borda px-5 py-3">
          <button type="button" onClick={aoFechar} disabled={enviando} className={`${SECUNDARIO} disabled:opacity-50`}>
            Cancelar
          </button>
          <button
            type="button"
            onClick={confirmar}
            disabled={!pode}
            title={impedimentos.length > 0 ? impedimentos.join(" ") : undefined}
            className="rounded-md bg-acento px-3.5 py-2 text-sm font-semibold text-white transition-[background-color,transform] duration-150 hover:bg-acento/90 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50 disabled:active:scale-100"
          >
            {edicao ? (enviando ? "Salvando no Bling…" : "Salvar no Bling") : enviando ? "Criando no Bling…" : "Confirmar venda"}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Excluir o rascunho: lista o que sai (cliente e itens) antes de apagar de vez. */
export function JanelaExcluirRascunho({ numero, cliente, itens, aoExcluir, aoFechar, edicao = null }) {
  const [erro, setErro] = useState(null);
  const [apagando, setApagando] = useState(false);
  useEsc(aoFechar);

  async function excluir() {
    setApagando(true);
    const resultado = await excluirRascunhoAcao(numero);
    setApagando(false);
    if (resultado?.ok) aoExcluir();
    else setErro(resultado?.erro ?? "Não foi possível excluir.");
  }

  return (
    <div className={FUNDO} {...propsDoFundo(aoFechar)}>
      <div role="alertdialog" aria-modal="true" aria-labelledby="titulo-excluir-rascunho" className={`${JANELA} max-w-lg`}>
        <Cabecalho id="titulo-excluir-rascunho" titulo={edicao ? `Descartar a edição da Venda ${edicao.venda ?? ""}?` : `Excluir o rascunho ${numero}?`} aoFechar={aoFechar} />
        <div className="space-y-3 overflow-y-auto px-5 py-4 text-sm">
          <p>
            Cliente: <strong>{cliente ?? "(sem cliente)"}</strong>. {edicao ? "O que foi mudado nesta tela some de vez; a venda e o Bling ficam como estão." : "O rascunho some de vez; nenhuma venda e nada no Bling muda."}
          </p>
          <ListaDeItens itens={itens} />
          {erro && (
            <p role="alert" className="text-red-700">
              {erro}
            </p>
          )}
        </div>
        <div className="flex items-center justify-end gap-2 border-t border-borda px-5 py-3">
          <button type="button" autoFocus onClick={aoFechar} className={SECUNDARIO}>
            Cancelar
          </button>
          <button type="button" onClick={excluir} disabled={apagando} className="rounded-md bg-red-600 px-3.5 py-2 text-sm font-semibold text-white transition-colors hover:bg-red-700 disabled:opacity-50">
            {edicao ? (apagando ? "Descartando…" : "Descartar edição") : apagando ? "Excluindo…" : "Excluir rascunho"}
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * "Desfazer alteração" (toda acao nova nasce com desfazer, regra do dono de 02/12/2026): devolve ao Bling o pedido como era
 * quando a edicao abriu. O que alguem tenha mudado no Bling depois desta alteracao tambem volta atras, e a janela avisa.
 */
export function JanelaDesfazerEdicao({ numero, venda, totalAntes, aoDesfazer, aoFechar }) {
  const [erro, setErro] = useState(null);
  const [enviando, setEnviando] = useState(false);
  useEsc(enviando ? nada : aoFechar);

  async function desfazer() {
    setEnviando(true);
    setErro(null);
    const resultado = await desfazerEdicaoAcao(numero);
    setEnviando(false);
    if (resultado?.ok) aoDesfazer(resultado);
    else setErro(resultado?.erro ?? "Não foi possível desfazer.");
  }

  return (
    <div className={FUNDO} {...propsDoFundo(enviando ? nada : aoFechar)}>
      <div role="alertdialog" aria-modal="true" aria-labelledby="titulo-desfazer-edicao" className={`${JANELA} max-w-lg`}>
        <Cabecalho id="titulo-desfazer-edicao" titulo={`Desfazer a alteração da Venda ${venda ?? ""}?`} aoFechar={enviando ? nada : aoFechar} />
        <div className="space-y-3 overflow-y-auto px-5 py-4 text-sm">
          <p>
            O pedido volta no <strong>Bling</strong> ao que era antes desta alteração{totalAntes !== null && totalAntes !== undefined ? <> (total de <strong className="tabular-nums">{moeda.format(totalAntes)}</strong>)</> : null}: cliente, itens, frete, desconto, observações e parcelas.
          </p>
          <p className="text-suave">O que tenha sido mudado no Bling depois desta alteração também volta atrás.</p>
          {erro && (
            <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-red-800">
              {erro}
            </p>
          )}
        </div>
        <div className="flex items-center justify-end gap-2 border-t border-borda px-5 py-3">
          <button type="button" autoFocus onClick={aoFechar} disabled={enviando} className={`${SECUNDARIO} disabled:opacity-50`}>
            Cancelar
          </button>
          <button type="button" onClick={desfazer} disabled={enviando} className="rounded-md bg-acento px-3.5 py-2 text-sm font-semibold text-white transition-[background-color,transform] duration-150 hover:bg-acento/90 active:scale-[0.97] disabled:opacity-50">
            {enviando ? "Desfazendo…" : "Desfazer alteração"}
          </button>
        </div>
      </div>
    </div>
  );
}
