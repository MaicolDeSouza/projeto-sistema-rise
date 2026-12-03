"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Loader2, Printer } from "lucide-react";

import { estadoDoTrabalhoAcao, imprimirTesteAcao } from "@/app/configuracoes/etiquetas/acoes";

const TEXTO = {
  PENDENTE: "Na fila",
  IMPRIMINDO: "Imprimindo…",
  IMPRESSO: "Impresso",
  FALHOU: "Falhou",
  SEM_CONFIRMACAO: "Sem confirmação da impressora",
};
const COR = { IMPRESSO: "text-emerald-700", FALHOU: "text-red-600", SEM_CONFIRMACAO: "text-amber-700" };
const FIM = new Set(["IMPRESSO", "FALHOU", "SEM_CONFIRMACAO"]);

/**
 * A acao principal de Configuracoes > Etiquetas: uma linha de calibracao com a etiqueta de exemplo. Acompanha o trabalho
 * a cada 2 s (ate 3 min) e mostra o estado ao lado, em uma linha.
 */
export default function BotaoImprimirTeste({ podeEditar }) {
  const [pendente, iniciar] = useTransition();
  const [trabalho, setTrabalho] = useState(null); // { id, situacao, erro, desligado }
  const relogio = useRef(null);

  useEffect(() => () => clearInterval(relogio.current), []);

  function acompanhar(id) {
    clearInterval(relogio.current);
    const ate = Date.now() + 3 * 60_000;
    relogio.current = setInterval(async () => {
      const resposta = await estadoDoTrabalhoAcao(id);
      const lido = resposta?.trabalho;
      if (lido) setTrabalho((atual) => ({ ...atual, ...lido }));
      if (!lido || FIM.has(lido.situacao) || Date.now() > ate) clearInterval(relogio.current);
    }, 2000);
  }

  function imprimir() {
    iniciar(async () => {
      const resposta = await imprimirTesteAcao();
      if (!resposta?.ok || !resposta.trabalhoId) {
        setTrabalho({ situacao: "FALHOU", erro: resposta?.erro ?? "Não foi possível pôr na fila." });
        return;
      }
      setTrabalho({ id: resposta.trabalhoId, situacao: "PENDENTE", erro: null, desligado: !resposta.conectada });
      acompanhar(resposta.trabalhoId);
    });
  }

  const situacao = trabalho?.situacao;
  const linha = !trabalho
    ? null
    : situacao === "PENDENTE" && trabalho.desligado
      ? "Na fila: o programa do PC está desligado"
      : `${TEXTO[situacao] ?? situacao}${trabalho.erro ? `: ${trabalho.erro}` : ""}`;

  return (
    <div className="flex items-center gap-3">
      {linha && (
        <span role="status" className={`max-w-xs truncate text-sm ${COR[situacao] ?? "text-suave"}`} title={linha}>
          {linha}
        </span>
      )}
      <button
        type="button"
        onClick={imprimir}
        disabled={!podeEditar || pendente}
        title={podeEditar ? "Imprime uma linha com a etiqueta de exemplo para conferir o rolo" : "Sem permissão para editar"}
        className="inline-flex items-center gap-1.5 rounded bg-acento px-4 py-2 text-sm font-medium text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {pendente ? <Loader2 size={14} className="animate-spin" /> : <Printer size={14} />}
        Imprimir teste
      </button>
    </div>
  );
}
