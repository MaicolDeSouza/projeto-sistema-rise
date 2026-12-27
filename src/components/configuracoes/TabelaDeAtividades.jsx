"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Search, X } from "lucide-react";

import FiltroDaColuna from "@/components/pedidos/FiltroDaColuna";
import CabecalhoOrdenavel, { parametrosDaOrdenacao } from "@/components/ui/CabecalhoOrdenavel";
import { propsDoFundo } from "@/lib/fundoDaJanela";

/**
 * A lista do registro de atividades (Configuracoes > Atividades, spec 2026-12-06). Linha-guia: o operador ve primeiro
 * quem fez o que e quando; a acao principal e filtrar por codigo ou pessoa. Quem, Acao e Resultado filtram pelo menu do
 * cabecalho (so o que existe no banco); so Quando ordena. A linha abre a janela com a mensagem e o antes/depois.
 */

export const TEXTO_DO_RESULTADO = { ok: "Feito", recusado: "Recusado", erro: "Erro" };
const COR_DO_RESULTADO = { ok: "bg-emerald-500", recusado: "bg-amber-500", erro: "bg-rose-500" };
const TEXTO_DA_ORIGEM = { tela: "Tela", mcp: "Claude", worker: "Rotina" };

function useFiltrar() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  return (mudancas) => {
    const params = new URLSearchParams(searchParams);
    for (const [parametro, valores] of Object.entries(mudancas)) {
      params.delete(parametro);
      for (const valor of [valores].flat()) if (valor) params.append(parametro, valor);
    }
    params.delete("pagina");
    const texto = params.toString();
    router.push(texto ? `${pathname}?${texto}` : pathname);
  };
}

/** Codigo e periodo, no topo: aplicam no Enter ou no Filtrar (digitar letra a letra recarregaria a lista a cada tecla). */
export function FiltrosDoTopo({ codigo, de, ate }) {
  const filtrar = useFiltrar();
  const [texto, setTexto] = useState(codigo);
  const [inicio, setInicio] = useState(de);
  const [fim, setFim] = useState(ate);
  const campo = "rounded-md border border-borda bg-superficie px-2.5 py-1.5 text-sm outline-none focus:border-acento focus:ring-2 focus:ring-acento/20";
  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(evento) => {
        evento.preventDefault();
        filtrar({ codigo: texto.trim(), de: inicio, ate: fim });
      }}
    >
      <label className="flex items-center gap-2 rounded-md border border-borda bg-superficie px-2.5 focus-within:border-acento focus-within:ring-2 focus-within:ring-acento/20">
        <Search size={15} aria-hidden="true" className="text-suave" />
        <input value={texto} onChange={(evento) => setTexto(evento.target.value)} placeholder="Código" aria-label="Código do produto ou do pedido" className="w-40 py-1.5 text-sm outline-none" />
      </label>
      <input type="date" value={inicio} onChange={(evento) => setInicio(evento.target.value)} aria-label="De" title="De" className={campo} />
      <span className="text-sm text-suave">a</span>
      <input type="date" value={fim} onChange={(evento) => setFim(evento.target.value)} aria-label="Até" title="Até" className={campo} />
      <button type="submit" className="rounded-md bg-acento px-3 py-1.5 text-sm font-medium text-white transition-[background-color,transform] duration-150 hover:bg-acento/90 active:scale-[0.96]">
        Filtrar
      </button>
    </form>
  );
}

function Resultado({ resultado }) {
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <span aria-hidden="true" className={`h-2 w-2 rounded-full ${COR_DO_RESULTADO[resultado] ?? "bg-slate-400"}`} />
      {TEXTO_DO_RESULTADO[resultado] ?? resultado}
    </span>
  );
}

const comoTexto = (valor) => (valor === null || valor === undefined || valor === "" ? "—" : typeof valor === "object" ? JSON.stringify(valor) : String(valor));

// Antes e depois lado a lado, campo a campo. Linha grande demais guardou so a lista dos campos (`{ campos: [...] }`).
function camposDe(antes, depois) {
  if (antes && Array.isArray(antes.campos) && depois === null) return antes.campos.map((campo) => [campo, "(grande demais para guardar)", ""]);
  const chaves = [...new Set([...Object.keys(antes ?? {}), ...Object.keys(depois ?? {})])];
  return chaves.map((chave) => [chave, comoTexto(antes?.[chave]), comoTexto(depois?.[chave])]);
}

function JanelaDaAtividade({ linha, aoFechar }) {
  useEffect(() => {
    const tecla = (evento) => {
      if (evento.key === "Escape") aoFechar();
    };
    document.addEventListener("keydown", tecla);
    return () => document.removeEventListener("keydown", tecla);
  }, [aoFechar]);
  const campos = camposDe(linha.antes, linha.depois);
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-slate-900/50 p-4 pt-[10vh]" {...propsDoFundo(aoFechar)}>
      <section role="dialog" aria-modal="true" aria-labelledby="atividade-titulo" className="flex max-h-[75vh] w-full max-w-3xl flex-col rounded-lg border border-borda bg-superficie shadow-2xl">
        <header className="flex items-start justify-between gap-3 border-b border-borda px-4 py-3">
          <div className="min-w-0">
            <h2 id="atividade-titulo" className="font-semibold">{linha.acao}</h2>
            <p className="text-sm text-suave">
              {linha.quem} · {linha.quando} · {TEXTO_DA_ORIGEM[linha.origem] ?? linha.origem}
            </p>
          </div>
          <button type="button" onClick={aoFechar} aria-label="Fechar" className="-m-1 rounded p-2 text-suave hover:bg-fundo">
            <X size={18} />
          </button>
        </header>
        <div className="space-y-3 overflow-y-auto p-4 text-sm">
          <div className="flex items-center gap-3">
            <Resultado resultado={linha.resultado} />
            <span>{linha.resumo}</span>
          </div>
          {linha.mensagem && <p className={`rounded-md px-3 py-2 ${linha.resultado === "erro" ? "bg-rose-50 text-rose-800" : "bg-amber-50 text-amber-800"}`}>{linha.mensagem}</p>}
          {campos.length > 0 && (
            <table className="w-full table-fixed text-left">
              <thead className="border-b border-borda text-xs tracking-wide text-suave uppercase">
                <tr>
                  <th className="w-1/4 py-1.5 pr-2 font-medium">Campo</th>
                  <th className="py-1.5 pr-2 font-medium">Antes</th>
                  <th className="py-1.5 font-medium">Depois</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-borda">
                {campos.map(([campo, antes, depois]) => (
                  <tr key={campo} className="align-top">
                    <td className="py-1.5 pr-2 font-medium break-words">{campo}</td>
                    <td className="py-1.5 pr-2 break-words text-suave">{antes}</td>
                    <td className="py-1.5 break-words">{depois}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>
    </div>
  );
}

/**
 * @param {{ linhas: object[], opcoes: { quem: { login: string, nome: string }[], acoes: { valor: string, texto: string }[] },
 *   filtros: { quem: string[], acao: string[], resultado: string[] }, ordenar: string | null, direcao: string }} props
 */
export default function TabelaDeAtividades({ linhas, opcoes, filtros, ordenar, direcao }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const filtrar = useFiltrar();
  const [aberta, setAberta] = useState(null);

  function trocarOrdenacao(campo) {
    const texto = parametrosDaOrdenacao(searchParams, campo, ordenar, direcao).toString();
    router.push(texto ? `${pathname}?${texto}` : pathname);
  }

  // A opcao marcada que saiu da lista continua no menu, para poder desmarcar.
  const comAtuais = (lista, atuais) => [...lista, ...atuais.filter((valor) => !lista.some((opcao) => opcao.valor === valor)).map((valor) => ({ valor, texto: valor }))];

  return (
    <>
      <div className="overflow-x-auto rounded-lg border border-borda bg-superficie">
        <table className="w-full text-sm">
          <thead className="border-b border-borda bg-fundo text-left text-xs tracking-wide text-suave uppercase">
            <tr>
              <CabecalhoOrdenavel campo="quando" rotulo="Quando" ordenar={ordenar} direcao={direcao} aoClicar={trocarOrdenacao} className="w-px whitespace-nowrap" />
              <FiltroDaColuna
                rotulo="Quem"
                className="w-px whitespace-nowrap"
                grupos={[{ parametro: "quem", opcoes: comAtuais(opcoes.quem.map((pessoa) => ({ valor: pessoa.login, texto: pessoa.nome })), filtros.quem), atuais: filtros.quem }]}
                aoMudar={filtrar}
              />
              <FiltroDaColuna rotulo="Ação" className="w-px whitespace-nowrap" grupos={[{ parametro: "acao", opcoes: comAtuais(opcoes.acoes, filtros.acao), atuais: filtros.acao }]} aoMudar={filtrar} />
              <th className="w-px px-3 py-2.5 font-medium whitespace-nowrap">Onde</th>
              <th className="px-3 py-2.5 font-medium">Resumo</th>
              <FiltroDaColuna
                rotulo="Resultado"
                className="w-px whitespace-nowrap"
                alinhar="direita"
                grupos={[{ parametro: "resultado", opcoes: Object.entries(TEXTO_DO_RESULTADO).map(([valor, texto]) => ({ valor, texto, cor: COR_DO_RESULTADO[valor] })), atuais: filtros.resultado }]}
                aoMudar={filtrar}
              />
            </tr>
          </thead>
          <tbody className="divide-y divide-borda">
            {linhas.length === 0 && (
              <tr>
                <td colSpan={6} className="px-3 py-10 text-center text-suave">
                  Nenhuma atividade no filtro.
                </td>
              </tr>
            )}
            {linhas.map((linha) => (
              <tr
                key={linha.id}
                onClick={() => setAberta(linha)}
                onKeyDown={(evento) => {
                  if (evento.key === "Enter") setAberta(linha);
                }}
                tabIndex={0}
                title="Ver o que mudou"
                className="cursor-pointer hover:bg-fundo/60 focus-visible:bg-fundo/60 focus-visible:outline-none"
              >
                <td className="px-3 py-2 whitespace-nowrap tabular-nums">{linha.quando}</td>
                <td className="px-3 py-2 whitespace-nowrap">{linha.quem}</td>
                <td className="max-w-56 truncate px-3 py-2 whitespace-nowrap">{linha.acao}</td>
                <td className="px-3 py-2 whitespace-nowrap">
                  {linha.codigo && linha.alvoTipo === "produto" ? (
                    <Link href={`/produtos?q=${encodeURIComponent(linha.codigo)}`} target="_blank" rel="noopener noreferrer" onClick={(evento) => evento.stopPropagation()} className="text-acento hover:underline">
                      {linha.codigo}
                    </Link>
                  ) : (
                    (linha.codigo ?? "—")
                  )}
                </td>
                <td className="max-w-0 truncate px-3 py-2" title={linha.mensagem ? `${linha.resumo} — ${linha.mensagem}` : linha.resumo}>
                  {linha.resumo}
                </td>
                <td className="px-3 py-2">
                  <Resultado resultado={linha.resultado} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {aberta && <JanelaDaAtividade linha={aberta} aoFechar={() => setAberta(null)} />}
    </>
  );
}
