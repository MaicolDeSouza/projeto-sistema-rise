"use client";

import { useRef, useState } from "react";
import { FileText, Loader2, Paperclip, Trash2 } from "lucide-react";

import { anexarNaVendaAcao, excluirAnexoDaVendaAcao } from "@/app/pedidos/acoesDosAnexos";
import { propsDoFundo } from "@/lib/fundoDaJanela";

/**
 * Os anexos da venda em tres grupos, cada um com o seu "Anexar" (desenho aprovado pelo dono em 24/12/2026): OC do
 * cliente, Comprovante de pagamento e Diversos. O nome abre o arquivo; a lixeira pergunta antes. Usado na venda nova
 * (`dono = { rascunho: numero }`) e na aba Anexos da venda pronta (`dono = { pedido: id }`). So no Rise. A lista e de quem
 * chama (`anexos` + `aoMudar`): o clipe das parcelas mexe na mesma.
 *
 * `daProposta` ({ numero, anexos }, 27/12/2026, pedido do dono): os arquivos da proposta que gerou a venda entram no quadro
 * deles (a OC em "OC do cliente", os demais em "Geral"), lidos de la sem copia. A linha diz "Proposta N" e nao tem lixeira:
 * excluir aqui apagaria o arquivo da proposta.
 */

export const GRUPOS = [
  { id: "OC", rotulo: "OC do cliente" },
  { id: "COMPROVANTE", rotulo: "Comprovante de pagamento" },
  // "Geral" na tela (pedido do dono em 24/12/2026); o id gravado continua DIVERSOS.
  { id: "DIVERSOS", rotulo: "Geral" },
];

/** O quadro da venda de cada tipo de anexo da proposta; tipo desconhecido vai para "Geral". */
const GRUPO_DO_TIPO = { OC: "OC", PAGAMENTO: "COMPROVANTE" };

export function tamanhoDoArquivo(bytes) {
  const n = Number(bytes) || 0;
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} MB`;
  return `${Math.max(1, Math.round(n / 1024)).toLocaleString("pt-BR")} KB`;
}

function Grupo({ grupo, anexos, daProposta, proposta, podeEditar, ocupado, aoAnexar, aoPedirExclusao }) {
  const campo = useRef(null);
  return (
    <div className="min-w-0 rounded-md border border-borda">
      <div className="flex items-center justify-between gap-2 border-b border-borda bg-fundo px-3 py-1.5">
        <span className="truncate text-xs font-semibold text-texto">
          {grupo.rotulo} <span className="font-normal text-suave tabular-nums">({anexos.length + daProposta.length})</span>
        </span>
        {podeEditar && (
          <>
            <input
              ref={campo}
              type="file"
              multiple
              hidden
              aria-label={`Adicionar em ${grupo.rotulo}`}
              onChange={(evento) => {
                aoAnexar(grupo.id, [...(evento.target.files ?? [])]);
                evento.target.value = "";
              }}
            />
            <button
              type="button"
              disabled={ocupado}
              onClick={() => campo.current?.click()}
              title="PDF, imagem, planilha, e-mail ou texto, até 20 MB cada"
              className="inline-flex shrink-0 items-center gap-1 rounded-md border border-acento px-2 py-1 text-xs font-medium text-acento transition-colors hover:bg-acento hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
            >
              {ocupado ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : <Paperclip size={12} aria-hidden="true" />} Adicionar
            </button>
          </>
        )}
      </div>
      {anexos.length + daProposta.length === 0 ? (
        <p className="px-3 py-2.5 text-xs text-suave">Nenhum arquivo.</p>
      ) : (
        <ul className="divide-y divide-borda">
          {daProposta.map((anexo) => (
            <li key={`proposta-${anexo.id}`} className="flex items-center gap-2 px-3 py-1.5 text-sm">
              <FileText size={14} aria-hidden="true" className="shrink-0 text-suave" />
              <a href={`/api/propostas/anexos/${anexo.id}`} target="_blank" rel="noreferrer" className="min-w-0 flex-1 truncate text-acento hover:underline">
                {anexo.nomeOriginal}
              </a>
              <a href={`/propostas/${proposta}`} target="_blank" rel="noreferrer" title="Arquivo da proposta: para excluir, abra a proposta" className="shrink-0 rounded bg-fundo px-1.5 py-0.5 text-xs text-suave tabular-nums hover:text-acento">
                Proposta {proposta}
              </a>
              <span className="shrink-0 text-xs text-suave tabular-nums">{tamanhoDoArquivo(anexo.tamanho)}</span>
            </li>
          ))}
          {anexos.map((anexo) => (
            <li key={anexo.id} className="flex items-center gap-2 px-3 py-1.5 text-sm">
              <FileText size={14} aria-hidden="true" className="shrink-0 text-suave" />
              <a href={`/api/pedidos/anexos/${anexo.id}`} target="_blank" rel="noreferrer" className="min-w-0 flex-1 truncate text-acento hover:underline">
                {anexo.nomeOriginal}
              </a>
              <span className="shrink-0 text-xs text-suave tabular-nums">{tamanhoDoArquivo(anexo.tamanho)}</span>
              {podeEditar && (
                <button type="button" onClick={() => aoPedirExclusao(anexo)} aria-label={`Excluir ${anexo.nomeOriginal}`} title="Excluir anexo" className="shrink-0 rounded p-1 text-suave transition-colors hover:bg-red-50 hover:text-red-600">
                  <Trash2 size={14} aria-hidden="true" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function AnexosDaVenda({ dono, anexos, daProposta = null, podeEditar = true, aoMudar }) {
  const [ocupado, setOcupado] = useState(null);
  const [erro, setErro] = useState(null);
  const [excluindo, setExcluindo] = useState(null);
  const [apagando, setApagando] = useState(false);

  async function anexar(grupo, arquivos) {
    if (!arquivos.length) return;
    setErro(null);
    setOcupado(grupo);
    const dados = new FormData();
    if (dono.pedido) dados.set("pedido", dono.pedido);
    else dados.set("rascunho", String(dono.rascunho));
    dados.set("grupo", grupo);
    for (const arquivo of arquivos) dados.append("arquivos", arquivo);
    const resultado = await anexarNaVendaAcao(dados).catch(() => null);
    setOcupado(null);
    if (resultado?.ok) aoMudar(resultado.anexos);
    else setErro(resultado?.erro ?? "Não foi possível anexar. O arquivo pode ser grande demais.");
  }

  async function excluir() {
    setApagando(true);
    const resultado = await excluirAnexoDaVendaAcao({ ...dono, anexoId: excluindo.id }).catch(() => null);
    setApagando(false);
    if (resultado?.ok) {
      aoMudar(resultado.anexos);
      setExcluindo(null);
    } else setErro(resultado?.erro ?? "Não foi possível excluir.");
  }

  return (
    <>
      {/* Um grupo por linha: o cartao das abas tem meia largura (24/12/2026) e tres lado a lado cortariam os titulos. */}
      <div className="grid gap-2.5">
        {GRUPOS.map((grupo) => (
          <Grupo key={grupo.id} grupo={grupo} anexos={anexos.filter((anexo) => (GRUPOS.some((g) => g.id === anexo.grupo) ? anexo.grupo : "DIVERSOS") === grupo.id)} proposta={daProposta?.numero} daProposta={(daProposta?.anexos ?? []).filter((anexo) => (GRUPO_DO_TIPO[anexo.tipo] ?? "DIVERSOS") === grupo.id)} podeEditar={podeEditar} ocupado={ocupado === grupo.id} aoAnexar={anexar} aoPedirExclusao={setExcluindo} />
        ))}
      </div>
      {erro && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {erro}
        </p>
      )}
      {excluindo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" {...propsDoFundo(() => setExcluindo(null))}>
          <div role="alertdialog" aria-modal="true" aria-labelledby="titulo-excluir-anexo" className="w-full max-w-md rounded-lg bg-superficie shadow-xl">
            <h2 id="titulo-excluir-anexo" className="border-b border-borda px-5 py-3 text-base font-semibold">
              Excluir este anexo?
            </h2>
            <p className="px-5 py-4 text-sm">
              <strong className="break-all">{excluindo.nomeOriginal}</strong> ({tamanhoDoArquivo(excluindo.tamanho)}) sai da venda de vez.
            </p>
            <div className="flex items-center justify-end gap-2 border-t border-borda px-5 py-3">
              <button type="button" autoFocus onClick={() => setExcluindo(null)} className="rounded-md px-3 py-2 text-sm text-suave transition-colors hover:bg-fundo hover:text-texto">
                Cancelar
              </button>
              <button type="button" onClick={excluir} disabled={apagando} className="rounded-md bg-red-600 px-3.5 py-2 text-sm font-semibold text-white transition-colors hover:bg-red-700 disabled:opacity-50">
                {apagando ? "Excluindo…" : "Excluir anexo"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
