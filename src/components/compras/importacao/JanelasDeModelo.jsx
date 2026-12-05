"use client";

import { useEffect, useState, useTransition } from "react";
import { Trash2, X } from "lucide-react";

import { excluirModeloAcao, salvarModeloAcao } from "@/app/compras/importacao/acoes";
import Pergunta from "@/components/compras/Pergunta";
import { propsDoFundo } from "@/lib/fundoDaJanela";
import { despesasParaEnvio, NOME_DO_CENARIO } from "@/lib/importacao/formulario";

/** Fecha com Esc (na captura, para não fechar também a janela de baixo); some enquanto uma pergunta está aberta por cima. */
function useEscParaFechar(ativo, fechar) {
  useEffect(() => {
    if (!ativo) return undefined;
    function aoTeclar(evento) {
      if (evento.key !== "Escape") return;
      evento.stopPropagation();
      fechar();
    }
    document.addEventListener("keydown", aoTeclar, true);
    return () => document.removeEventListener("keydown", aoTeclar, true);
  });
}

function Moldura({ id, titulo, aoFechar, children }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" {...propsDoFundo(aoFechar)}>
      <section role="dialog" aria-modal="true" aria-labelledby={id} className="w-full max-w-md rounded-lg border border-borda bg-superficie p-5 shadow-2xl">
        <div className="mb-3 flex items-center justify-between">
          <h2 id={id} className="font-semibold">
            {titulo}
          </h2>
          <button type="button" onClick={aoFechar} aria-label="Fechar" className="rounded p-1 text-suave hover:bg-fundo hover:text-texto">
            <X size={18} />
          </button>
        </div>
        {children}
      </section>
    </div>
  );
}

/**
 * Os modelos de despesas do tipo do cenário. Aplicar troca a lista de despesas do cenário (o Cancelar do estudo desfaz,
 * nada é gravado até o Salvar). Excluir um modelo passa pelo popup com o nome dele.
 */
export function JanelaAplicarModelo({ tipo, modelos, podeExcluir, aoAplicar, aoExcluido, aoFechar }) {
  const [excluindo, setExcluindo] = useState(null);
  const [erro, setErro] = useState(null);
  const [ocupado, iniciar] = useTransition();
  useEscParaFechar(!excluindo, aoFechar);

  function excluir() {
    iniciar(async () => {
      const resposta = await excluirModeloAcao(excluindo.id);
      if (!resposta?.ok) {
        setErro(resposta?.erro ?? "Não foi possível excluir o modelo.");
        setExcluindo(null);
        return;
      }
      aoExcluido(excluindo.id);
      setExcluindo(null);
    });
  }

  return (
    <Moldura id="aplicar-modelo-titulo" titulo={`Aplicar modelo (${NOME_DO_CENARIO[tipo]})`} aoFechar={aoFechar}>
      {erro && (
        <p role="alert" className="mb-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {erro}
        </p>
      )}
      <ul className="max-h-72 overflow-y-auto rounded-md border border-borda">
        {modelos.map((m) => (
          <li key={m.id} className="flex items-center border-b border-borda/60 last:border-b-0">
            <button type="button" onClick={() => aoAplicar(m)} title="Troca as despesas do cenário por estas" className="min-w-0 flex-1 px-3 py-2 text-left text-sm hover:bg-fundo">
              <span className="block truncate font-medium">{m.nome}</span>
              <span className="text-xs text-suave">{(m.despesas ?? []).length} despesas</span>
            </button>
            {podeExcluir && (
              <button type="button" onClick={() => setExcluindo(m)} aria-label={`Excluir o modelo ${m.nome}`} title="Excluir o modelo" className="mr-1 rounded p-1.5 text-suave hover:bg-fundo hover:text-red-600">
                <Trash2 size={15} />
              </button>
            )}
          </li>
        ))}
      </ul>
      {excluindo && (
        <Pergunta titulo="Excluir este modelo?" confirmar="Excluir" destrutiva ocupado={ocupado} aoRecuar={() => setExcluindo(null)} aoConfirmar={excluir}>
          <span className="font-medium text-texto">{excluindo.nome}</span> ({NOME_DO_CENARIO[excluindo.tipo]}, {(excluindo.despesas ?? []).length} despesas). Os estudos que já usaram o modelo não mudam.
        </Pergunta>
      )}
    </Moldura>
  );
}

/** Guarda as despesas do cenário como modelo. Mesmo nome no mesmo tipo troca o modelo que já existe. */
export function JanelaSalvarModelo({ tipo, despesas, modelos, aoSalvo, aoFechar }) {
  const [nome, setNome] = useState("");
  const [erro, setErro] = useState(null);
  const [saindo, setSaindo] = useState(false);
  const [ocupado, iniciar] = useTransition();
  const existente = modelos.find((m) => m.nome.trim().toLowerCase() === nome.trim().toLowerCase());
  const fechar = () => (nome.trim() ? setSaindo(true) : aoFechar());
  useEscParaFechar(!saindo, fechar);

  function salvar(evento) {
    evento.preventDefault();
    setErro(null);
    let lista;
    try {
      lista = despesasParaEnvio(despesas, NOME_DO_CENARIO[tipo]);
    } catch (e) {
      setErro(e.message);
      return;
    }
    iniciar(async () => {
      const resposta = await salvarModeloAcao({ id: existente?.id, nome, tipo, despesas: lista });
      if (!resposta?.ok) {
        setErro(resposta?.erro ?? "Não foi possível salvar o modelo.");
        return;
      }
      aoSalvo(resposta.modelo);
    });
  }

  return (
    <Moldura id="salvar-modelo-titulo" titulo={`Salvar como modelo (${NOME_DO_CENARIO[tipo]})`} aoFechar={fechar}>
      <form onSubmit={salvar}>
        <label className="mb-3 block text-sm">
          <span className="mb-1 block font-medium">Nome do modelo</span>
          <input autoFocus value={nome} onChange={(e) => setNome(e.target.value)} maxLength={80} placeholder="Ex.: Aéreo GRU → Caxias" className="w-full rounded-md border border-borda bg-fundo px-3 py-2 outline-none focus:border-acento" />
        </label>
        {existente && <p className="mb-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">Já existe um modelo com este nome; ele será substituído.</p>}
        {erro && (
          <p role="alert" className="mb-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
            {erro}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={fechar} className="rounded-md border border-borda px-3 py-2 text-sm hover:bg-fundo">
            Cancelar
          </button>
          <button type="submit" disabled={ocupado || !nome.trim()} className="rounded-md bg-acento px-3 py-2 text-sm font-semibold text-white transition-[opacity,transform] duration-150 hover:opacity-90 active:scale-[0.97] disabled:opacity-50">
            Salvar modelo
          </button>
        </div>
      </form>
      {saindo && (
        <Pergunta titulo="Sair sem salvar?" confirmar="Sair sem salvar" recuar="Continuar editando" destrutiva aoRecuar={() => setSaindo(false)} aoConfirmar={aoFechar}>
          O modelo ainda não foi salvo.
        </Pergunta>
      )}
    </Moldura>
  );
}
