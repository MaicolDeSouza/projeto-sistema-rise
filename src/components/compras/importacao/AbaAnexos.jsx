"use client";

import { useRef, useState, useTransition } from "react";
import { Download, FileText, Loader2, Trash2, Upload } from "lucide-react";

import { anexarAoEstudoAcao, excluirAnexoAcao } from "@/app/compras/importacao/acoes";
import Pergunta from "@/components/compras/Pergunta";

const QUANDO = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" });
const ACEITOS = ".pdf,.xlsx,.xls,.csv,.doc,.docx,.jpg,.jpeg,.png,.webp,.txt";

function tamanhoEmTexto(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} MB`;
}

/**
 * Anexos do estudo (pedido do dono: "ter a opção de fazer upload de arquivos, como o estudo da CBW"). Valem na hora, sem o
 * Salvar: arrastar para a área ou "Escolher arquivos"; um envio por arquivo, para um recusado não derrubar os outros.
 * Quem vê o estudo pode ver e anexar; excluir pede o acesso de excluir e pergunta antes, com o nome.
 */
export default function AbaAnexos({ estudoId, anexosIniciais = [], podeExcluir = false, aoMudarQuantos }) {
  const entrada = useRef(null);
  const [lista, setLista] = useState(anexosIniciais);
  const [erro, setErro] = useState(null);
  const [excluindo, setExcluindo] = useState(null);
  const [arrastando, setArrastando] = useState(false);
  const [pendente, iniciar] = useTransition();

  const trocarLista = (nova) => {
    setLista(nova);
    aoMudarQuantos?.(nova.length);
  };

  function enviar(arquivos) {
    if (arquivos.length === 0) return;
    setErro(null);
    iniciar(async () => {
      const recusados = [];
      for (const arquivo of arquivos) {
        const dados = new FormData();
        dados.set("estudoId", estudoId);
        dados.set("arquivo", arquivo);
        const resposta = await anexarAoEstudoAcao(dados);
        if (resposta?.ok) trocarLista(resposta.anexos);
        else recusados.push(resposta?.erro ?? `"${arquivo.name}": não foi possível anexar.`);
      }
      if (recusados.length > 0) setErro(recusados.join(" "));
    });
  }

  function confirmarExclusao() {
    const alvo = excluindo;
    iniciar(async () => {
      const resposta = await excluirAnexoAcao(estudoId, alvo.id);
      setExcluindo(null);
      if (resposta?.ok) {
        trocarLista(resposta.anexos);
        setErro(null);
      } else setErro(resposta?.erro ?? "Não foi possível excluir o anexo.");
    });
  }

  return (
    <div className="space-y-3">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setArrastando(true);
        }}
        onDragLeave={() => setArrastando(false)}
        onDrop={(e) => {
          e.preventDefault();
          setArrastando(false);
          enviar([...(e.dataTransfer?.files ?? [])]);
        }}
        className={`flex flex-wrap items-center justify-center gap-3 rounded-lg border-2 border-dashed px-4 py-6 text-sm transition-colors ${arrastando ? "border-acento bg-acento/5" : "border-borda"}`}
      >
        <span className="text-suave">Arraste os arquivos para cá ou</span>
        <input
          ref={entrada}
          type="file"
          multiple
          accept={ACEITOS}
          onChange={(e) => {
            const arquivos = [...(e.target.files ?? [])];
            e.target.value = "";
            enviar(arquivos);
          }}
          className="hidden"
        />
        <button
          type="button"
          onClick={() => entrada.current?.click()}
          disabled={pendente}
          title="PDF, Excel, CSV, Word, imagem (JPG, PNG, WebP) ou TXT, até 20 MB cada"
          className="inline-flex items-center gap-1.5 rounded-md border border-borda bg-superficie px-3 py-1.5 hover:bg-fundo disabled:opacity-50"
        >
          {pendente ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Upload size={14} aria-hidden="true" />}
          Escolher arquivos
        </button>
      </div>

      {erro && (
        <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {erro}
        </p>
      )}

      {lista.length === 0 ? (
        <p className="text-sm text-suave">Nenhum anexo.</p>
      ) : (
        <ul className="divide-y divide-borda rounded-md border border-borda">
          {lista.map((anexo) => (
            <li key={anexo.id} className="flex items-center gap-3 px-3 py-2 text-sm">
              <FileText size={16} className="shrink-0 text-suave" aria-hidden="true" />
              <a href={`/compras/importacao/${estudoId}/anexos/${anexo.id}`} target="_blank" rel="noreferrer" className="min-w-0 flex-1 truncate hover:text-acento hover:underline" title={anexo.nomeOriginal}>
                {anexo.nomeOriginal}
              </a>
              <span className="shrink-0 text-xs text-suave tabular-nums">{tamanhoEmTexto(anexo.tamanho)}</span>
              <span className="w-40 shrink-0 truncate text-xs text-suave tabular-nums" title={anexo.enviadoPor ? `Anexado por ${anexo.enviadoPor}` : undefined}>
                {anexo.enviadoPor ? `${anexo.enviadoPor} · ` : ""}
                {QUANDO.format(new Date(anexo.enviadoEm)).replace(",", "")}
              </span>
              <a href={`/compras/importacao/${estudoId}/anexos/${anexo.id}?baixar=1`} aria-label={`Baixar ${anexo.nomeOriginal}`} title="Baixar" className="rounded p-1 text-suave hover:bg-fundo hover:text-texto">
                <Download size={15} />
              </a>
              <button
                type="button"
                onClick={() => setExcluindo(anexo)}
                disabled={pendente || !podeExcluir}
                aria-label={`Excluir ${anexo.nomeOriginal}`}
                title={podeExcluir ? "Excluir o anexo" : "Você não pode excluir anexos de estudos"}
                className="rounded p-1 text-suave hover:bg-red-50 hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-suave"
              >
                <Trash2 size={15} />
              </button>
            </li>
          ))}
        </ul>
      )}

      {excluindo && (
        <Pergunta titulo="Excluir anexo?" confirmar="Excluir" destrutiva ocupado={pendente} aoRecuar={() => setExcluindo(null)} aoConfirmar={confirmarExclusao}>
          <span className="block truncate text-texto">{excluindo.nomeOriginal}</span>
          <span className="block">O arquivo sai do estudo e não volta.</span>
        </Pergunta>
      )}
    </div>
  );
}
