"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Loader2, Search, UserPlus, X } from "lucide-react";

import { buscarClienteDaVendaAcao, usarContatoDoBlingNaVendaAcao } from "@/app/pedidos/rascunhos/acoes";
import SeloDoNivel from "@/components/pedidos/SeloDoNivel";
import BolhaDeAjuda from "@/components/ui/BolhaDeAjuda";
import CadastroRapidoCliente from "./CadastroRapidoCliente";

/**
 * A busca do cliente do rascunho de venda, igual a da proposta (pedido do dono em 23/12/2026: "mudar a busca do cliente
 * como feito em proposta"): um campo so dentro do cartao Cliente, que procura pelo nome, CPF ou CNPJ primeiro no Rise e
 * depois no Bling, com a lista abrindo embaixo. O contato do Bling escolhido e copiado para o cadastro do Rise. Diferente
 * da proposta, a venda nao tem cliente provisorio: sem CPF/CNPJ o contato nao entra (o pedido do Bling precisa do cadastro).
 * `aoCancelar` existe so no "Trocar cliente": volta ao cliente que ja estava.
 */
export default function BuscaDoCliente({ aoEscolher, aoCancelar = null }) {
  const [texto, setTexto] = useState("");
  const [achados, setAchados] = useState(null);
  const [buscando, setBuscando] = useState(false);
  const [erro, setErro] = useState(null);
  const [ocupado, iniciar] = useTransition();
  const vez = useRef(0);
  // "Cadastrar cliente": o popup de cadastro rapido, no molde do de fornecedor em Produtos.
  const [cadastrando, setCadastrando] = useState(false);

  useEffect(() => {
    const termo = texto.trim();
    if (termo.length < 2) return undefined;
    const minha = ++vez.current;
    const relogio = setTimeout(async () => {
      setBuscando(true);
      const resposta = await buscarClienteDaVendaAcao(termo);
      if (minha !== vez.current) return;
      setAchados(resposta);
      setBuscando(false);
    }, 350);
    return () => clearTimeout(relogio);
  }, [texto]);

  const escolherDoBling = (blingId) =>
    iniciar(async () => {
      setErro(null);
      const resposta = await usarContatoDoBlingNaVendaAcao(blingId);
      if (!resposta?.ok) return setErro(resposta?.erro ?? "Não foi possível usar o contato do Bling.");
      aoEscolher(resposta.cliente);
    });

  const aberta = achados && texto.trim().length >= 2;
  const nada = aberta && achados.rise.length === 0 && achados.bling.length === 0 && !achados.erroBling;
  const linha = "flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm transition-colors hover:bg-fundo disabled:opacity-50";

  return (
    <section aria-label="Cliente" className="rounded-lg border border-borda">
      <div className="flex min-h-11 items-center justify-between gap-3 border-b border-borda px-4 py-2.5">
        <span className="flex items-center gap-1.5">
          <h3 className="text-sm font-semibold">Cliente</h3>
          <BolhaDeAjuda variante="inline" texto="Busque pelo nome, CPF ou CNPJ: primeiro no Rise, depois no Bling. O contato do Bling escolhido entra no cadastro de clientes do Rise." />
        </span>
        {aoCancelar && (
          <button type="button" onClick={aoCancelar} className="inline-flex items-center gap-1 text-xs text-suave transition-colors hover:text-texto">
            <X size={14} aria-hidden="true" /> Manter o cliente atual
          </button>
        )}
      </div>
      <div className="p-4">
        <div className="flex flex-wrap items-start gap-2">
        <div className="relative w-full max-w-xl">
          <Search size={16} aria-hidden="true" className="pointer-events-none absolute top-2.5 left-2.5 text-suave" />
          <input
            value={texto}
            autoFocus={Boolean(aoCancelar)}
            onChange={(evento) => setTexto(evento.target.value)}
            placeholder="Buscar cliente por nome, CPF ou CNPJ"
            aria-label="Buscar cliente"
            className="w-full rounded-md border border-borda bg-superficie py-2 pr-8 pl-8 text-sm focus:border-acento focus:ring-2 focus:ring-acento/20 focus:outline-none"
          />
          {(buscando || ocupado) && <Loader2 size={16} aria-hidden="true" className="absolute top-2.5 right-2.5 animate-spin text-suave" />}
          {aberta && (
            <div className="absolute z-20 mt-1 max-h-80 w-full overflow-y-auto rounded-md border border-borda bg-superficie py-1 shadow-lg">
              {nada && (
                <p className="px-3 py-2 text-sm text-suave">
                  Nada achado.{" "}
                  <button type="button" onClick={() => setCadastrando(true)} className="text-acento hover:underline">
                    Cadastrar cliente novo
                  </button>
                </p>
              )}
              {achados.rise.map((cliente) => (
                <button key={cliente.id} type="button" disabled={ocupado} onClick={() => aoEscolher(cliente)} className={linha}>
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span className="truncate">{cliente.nome}</span>
                    <SeloDoNivel nivel={cliente.nivel} />
                  </span>
                  <span className="shrink-0 text-xs text-suave tabular-nums">{cliente.documento ? `${cliente.documento} · ` : ""}Rise</span>
                </button>
              ))}
              {achados.bling.map((contato) => (
                <button key={contato.blingId} type="button" disabled={ocupado} onClick={() => escolherDoBling(contato.blingId)} className={linha}>
                  <span className="min-w-0 truncate">{contato.nome}</span>
                  <span className="shrink-0 text-xs text-suave tabular-nums">{contato.documento ?? "sem documento"} · Bling</span>
                </button>
              ))}
              {achados.erroBling && <p className="px-3 py-2 text-xs text-amber-700">{achados.erroBling}</p>}
            </div>
          )}
        </div>
          <button type="button" data-tour="cadastrar-cliente" onClick={() => setCadastrando(true)} className="inline-flex items-center gap-1.5 rounded-md border border-borda bg-superficie px-3 py-2 text-sm font-medium transition-colors hover:border-acento hover:text-acento">
            <UserPlus size={15} aria-hidden="true" /> Cadastrar cliente
          </button>
        </div>
        {cadastrando && (
          <CadastroRapidoCliente
            textoInicial={texto.trim()}
            aoFechar={() => setCadastrando(false)}
            aoCadastrar={(cliente) => {
              setCadastrando(false);
              aoEscolher(cliente);
            }}
          />
        )}
        {erro && (
          <p role="alert" className="mt-2 text-sm text-rose-600">
            {erro}
          </p>
        )}
      </div>
    </section>
  );
}
