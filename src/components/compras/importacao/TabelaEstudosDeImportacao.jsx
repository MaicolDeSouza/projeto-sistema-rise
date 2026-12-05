"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Plus, Ship, Trash2, X } from "lucide-react";

import { excluirEstudoAcao, novoEstudoAcao, restaurarEstudoAcao } from "@/app/compras/importacao/acoes";
import Pergunta from "@/components/compras/Pergunta";
import BolhaDeAjuda from "@/components/ui/BolhaDeAjuda";
import CabecalhoOrdenavel, { parametrosDaOrdenacao } from "@/components/ui/CabecalhoOrdenavel";
import { formatoDeMoeda } from "@/lib/dinheiro";
import { propsDoFundo } from "@/lib/fundoDaJanela";

const dolar = formatoDeMoeda({ currency: "USD" });
const NOME_DO_CENARIO = { AEREO: "Aéreo", MARITIMO: "Marítimo", COURIER: "Courier" };
const rotuloDoNumero = (numero) => `EI-${String(numero).padStart(4, "0")}`;
const dataCurta = (valor) => (valor ? new Date(valor).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "—");
const multiplicador = (valor) => `×${Number(valor).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/**
 * A acao principal da tela: "Novo estudo". A janela pede so o titulo e o fornecedor (opcional); ao criar, vai direto para o
 * estudo (a tela dele e a Tarefa 7). Com algo digitado, fechar pergunta "Sair sem salvar?".
 */
export default function NovoEstudoDeImportacao({ fornecedores = [] }) {
  const router = useRouter();
  const [aberto, setAberto] = useState(false);
  const [titulo, setTitulo] = useState("");
  const [fornecedorId, setFornecedorId] = useState("");
  const [erro, setErro] = useState(null);
  const [saindo, setSaindo] = useState(false);
  const [ocupado, iniciar] = useTransition();
  const alterado = titulo.trim() !== "" || fornecedorId !== "";

  function abrir() {
    setTitulo("");
    setFornecedorId("");
    setErro(null);
    setAberto(true);
  }
  const fechar = () => (alterado ? setSaindo(true) : setAberto(false));
  const sairDeVez = () => {
    setSaindo(false);
    setAberto(false);
  };

  useEffect(() => {
    if (!aberto || saindo) return undefined;
    function aoTeclar(evento) {
      if (evento.key !== "Escape") return;
      evento.stopPropagation();
      if (alterado) setSaindo(true);
      else setAberto(false);
    }
    document.addEventListener("keydown", aoTeclar, true);
    return () => document.removeEventListener("keydown", aoTeclar, true);
  }, [aberto, saindo, alterado]);

  function criar(evento) {
    evento.preventDefault();
    setErro(null);
    iniciar(async () => {
      const resposta = await novoEstudoAcao({ titulo, fornecedorId });
      if (!resposta?.ok) {
        setErro(resposta?.erro ?? "Não foi possível criar o estudo.");
        return;
      }
      router.push(`/compras/importacao/${resposta.id}`);
    });
  }

  return (
    <>
      <button type="button" onClick={abrir} className="inline-flex items-center gap-1.5 rounded-md bg-acento px-3 py-2 text-sm font-semibold text-white transition-[opacity,transform] duration-150 hover:opacity-90 active:scale-[0.97]">
        <Plus size={16} aria-hidden="true" />
        Novo estudo
      </button>
      {aberto && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" {...propsDoFundo(fechar)}>
          <form role="dialog" aria-modal="true" aria-labelledby="novo-estudo-titulo" onSubmit={criar} className="w-full max-w-md rounded-lg border border-borda bg-superficie p-5 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <h2 id="novo-estudo-titulo" className="font-semibold">
                Novo estudo de importação
              </h2>
              <button type="button" onClick={fechar} aria-label="Fechar" className="rounded p-1 text-suave hover:bg-fundo hover:text-texto">
                <X size={18} />
              </button>
            </div>
            <label className="mb-3 block text-sm">
              <span className="mb-1 block font-medium">Título</span>
              <input
                autoFocus
                value={titulo}
                onChange={(evento) => setTitulo(evento.target.value)}
                maxLength={120}
                placeholder="Ex.: Módulos de rádio da NexMind"
                className="w-full rounded-md border border-borda bg-fundo px-3 py-2 outline-none focus:border-acento"
              />
            </label>
            <label className="block text-sm">
              <span className="mb-1 flex items-center gap-1 font-medium">
                Fornecedor
                <BolhaDeAjuda variante="inline" texto="Opcional. Com o fornecedor escolhido, os itens podem ser buscados na lista dele." />
              </span>
              <select value={fornecedorId} onChange={(evento) => setFornecedorId(evento.target.value)} className="w-full rounded-md border border-borda bg-fundo px-3 py-2 outline-none focus:border-acento">
                <option value="">Sem fornecedor</option>
                {fornecedores.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.nome}
                  </option>
                ))}
              </select>
            </label>
            {erro && (
              <p className="mt-3 text-sm text-rose-600" role="alert">
                {erro}
              </p>
            )}
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={fechar} className="rounded-md border border-borda px-3 py-2 text-sm hover:bg-fundo">
                Cancelar
              </button>
              <button type="submit" disabled={ocupado || !titulo.trim()} title={titulo.trim() ? undefined : "Informe o título do estudo"} className="rounded-md bg-acento px-3 py-2 text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-50">
                {ocupado ? "Criando…" : "Criar estudo"}
              </button>
            </div>
          </form>
        </div>
      )}
      {saindo && (
        <Pergunta titulo="Sair sem salvar?" confirmar="Sair sem salvar" recuar="Continuar editando" destrutiva aoConfirmar={sairDeVez} aoRecuar={() => setSaindo(false)}>
          O estudo ainda não foi criado.
        </Pergunta>
      )}
    </>
  );
}

/** A lista dos estudos. A linha leva ao estudo; a lixeira abre o popup com nº e título e, depois, a faixa com Desfazer. */
export function TabelaEstudosDeImportacao({ linhas, podeExcluir = false, podeEditar = false }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [excluindo, setExcluindo] = useState(null);
  const [excluido, setExcluido] = useState(null);
  const [erro, setErro] = useState(null);
  const [ocupado, iniciar] = useTransition();

  const ordenar = searchParams.get("ordenar");
  const direcao = searchParams.get("direcao") === "desc" ? "desc" : "asc";
  const coluna = (campo, rotulo) => ({
    campo,
    rotulo,
    ordenar,
    direcao,
    aoClicar: (escolhida) => router.push(`${pathname}?${parametrosDaOrdenacao(searchParams, escolhida, ordenar, direcao)}`),
  });

  const confirmarExclusao = () =>
    iniciar(async () => {
      const alvo = excluindo;
      const resposta = await excluirEstudoAcao(alvo.id);
      setExcluindo(null);
      if (resposta?.ok) {
        setErro(null);
        setExcluido(alvo);
      } else {
        setErro(resposta?.erro ?? "Não foi possível excluir.");
      }
      router.refresh();
    });

  const desfazer = () =>
    iniciar(async () => {
      const resposta = await restaurarEstudoAcao(excluido.id);
      if (resposta?.ok) {
        setExcluido(null);
        setErro(null);
      } else {
        setErro(resposta?.erro ?? "Não foi possível desfazer.");
      }
      router.refresh();
    });

  return (
    <>
      {excluido && (
        <div className="mb-3 flex items-center justify-between gap-3 rounded-md border border-borda bg-fundo px-3 py-2 text-sm" role="status">
          <span>
            <strong>{rotuloDoNumero(excluido.numero)}</strong> excluído
          </span>
          <span className="flex items-center gap-1">
            {podeEditar && (
              <button type="button" onClick={desfazer} disabled={ocupado} className="rounded px-2 py-1 font-semibold text-acento hover:bg-superficie disabled:opacity-50">
                Desfazer
              </button>
            )}
            <button type="button" onClick={() => setExcluido(null)} aria-label="Dispensar" className="rounded p-1 text-suave hover:bg-superficie hover:text-texto">
              <X size={16} />
            </button>
          </span>
        </div>
      )}
      {erro && (
        <p className="mb-3 text-sm text-rose-600" role="alert">
          {erro}
        </p>
      )}
      {linhas.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-lg border border-borda bg-superficie px-6 py-12 text-center">
          <Ship size={30} className="text-suave" aria-hidden="true" />
          <p className="font-medium">Nenhum estudo de importação.</p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-borda bg-superficie">
          <table className="w-full text-sm">
            <thead className="border-b border-borda bg-fundo text-left text-xs tracking-wide text-suave uppercase">
              <tr>
                <CabecalhoOrdenavel {...coluna("numero", "Nº")} className="w-24" />
                <CabecalhoOrdenavel {...coluna("titulo", "Título")} />
                <CabecalhoOrdenavel {...coluna("fornecedor", "Fornecedor")} className="w-56" />
                <CabecalhoOrdenavel {...coluna("criadoEm", "Data")} className="w-28" />
                <CabecalhoOrdenavel {...coluna("mercadoriaUsd", "Mercadoria (US$)")} className="w-40 text-right" />
                <th className="w-44 px-3 py-2.5 font-medium">Melhor cenário</th>
                {podeExcluir && (
                  <th className="w-12 px-2 py-2.5">
                    <span className="sr-only">Excluir</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-borda">
              {linhas.map((linha) => (
                <tr key={linha.id} className="cursor-pointer hover:bg-fundo/60" onClick={() => router.push(`/compras/importacao/${linha.id}`)}>
                  <td className="px-3 py-2 font-medium whitespace-nowrap tabular-nums">
                    <Link href={`/compras/importacao/${linha.id}`} onClick={(evento) => evento.stopPropagation()} className="hover:text-acento">
                      {rotuloDoNumero(linha.numero)}
                    </Link>
                  </td>
                  <td className="max-w-0 truncate px-3 py-2">{linha.titulo}</td>
                  <td className="max-w-0 truncate px-3 py-2 text-suave">{linha.fornecedor ?? "—"}</td>
                  <td className="px-3 py-2 whitespace-nowrap text-suave tabular-nums">{dataCurta(linha.criadoEm)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{dolar.format(linha.mercadoriaUsd)}</td>
                  <td className="px-3 py-2 whitespace-nowrap">{linha.melhor ? `${NOME_DO_CENARIO[linha.melhor.tipo] ?? linha.melhor.tipo} ${multiplicador(linha.melhor.multiplicador)}` : "—"}</td>
                  {podeExcluir && (
                    <td className="px-2 py-1.5" onClick={(evento) => evento.stopPropagation()}>
                      <button
                        type="button"
                        onClick={() => setExcluindo(linha)}
                        aria-label={`Excluir o estudo ${rotuloDoNumero(linha.numero)}`}
                        title="Excluir estudo"
                        className="inline-flex rounded-md p-2 text-suave transition-colors hover:bg-rose-50 hover:text-rose-600"
                      >
                        <Trash2 size={16} />
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {excluindo && (
        <Pergunta titulo="Excluir este estudo?" confirmar="Excluir estudo" destrutiva ocupado={ocupado} aoConfirmar={confirmarExclusao} aoRecuar={() => setExcluindo(null)}>
          {rotuloDoNumero(excluindo.numero)} · {excluindo.titulo}. Dá para desfazer logo depois.
        </Pergunta>
      )}
    </>
  );
}
