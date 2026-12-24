"use client";

import { useEffect, useState } from "react";
import { FileText } from "lucide-react";

import { emitirNotaDoLoteAcao, lerLoteDeNotasAcao } from "@/app/pedidos/lote/acoes";

import { BOTAO_PRINCIPAL, BOTAO_SECUNDARIO, ForaDoLote, LinhaDoLote, Moldura, PerguntaDeCancelar, Progresso, contar, useFila } from "./PecasDoLote";

/**
 * "Emitir NF" de varias vendas (pedido do dono em 24/12/2026, no desenho aprovado): a janela lista as vendas, separa
 * as que nao podem com o motivo e emite UMA por vez, com o estado de cada linha (Na fila / Enviando à Sefaz… / NF N
 * autorizada / Recusada: motivo), a barra "2 de 5 concluídas" e o "Cancelar as que faltam" com pergunta. Nada sai antes
 * do clique em "Emitir". Cada nota passa pela mesma acao da conferencia (travas e recusas de la).
 */
export default function JanelaEmitirNotas({ ids, aoFechar }) {
  const [lote, setLote] = useState(null);
  const [perguntando, setPerguntando] = useState(false);
  const fila = useFila();

  useEffect(() => {
    let vivo = true;
    lerLoteDeNotasAcao(ids).then((resposta) => vivo && setLote(resposta ?? { ok: false }));
    return () => {
      vivo = false;
    };
  }, [ids]);

  const vendas = lote?.ok ? lote.vendas : [];
  const aptas = vendas.filter((venda) => !venda.motivo);
  const fora = vendas.filter((venda) => venda.motivo);
  const concluidas = contar(fila.estados, "feito", "aguardando", "erro", "cancelada");
  const naFila = contar(fila.estados, "fila");

  const emitir = () =>
    fila.rodar(
      aptas,
      async (venda) => {
        const resposta = await emitirNotaDoLoteAcao(venda.id, venda.conferenciaId);
        if (!resposta?.ok) return { estado: "erro", texto: `Recusada: ${resposta?.erro ?? "sem motivo informado"}` };
        if (resposta.aguardando) return { estado: "aguardando", texto: "Enviada: a Sefaz ainda não respondeu" };
        return { estado: "feito", texto: `NF ${resposta.numero ?? ""} autorizada`.replace("  ", " ") };
      },
      "Enviando à Sefaz…",
    );

  const resumo = fila.terminou
    ? [
        [contar(fila.estados, "feito"), "autorizada", "autorizadas"],
        [contar(fila.estados, "aguardando"), "aguardando a Sefaz", "aguardando a Sefaz"],
        [contar(fila.estados, "erro"), "recusada", "recusadas"],
        [contar(fila.estados, "cancelada"), "cancelada", "canceladas"],
      ]
        .filter(([quantas]) => quantas > 0)
        .map(([quantas, uma, varias]) => `${quantas} ${quantas === 1 ? uma : varias}`)
        .join(" · ")
    : null;

  const motivoDoBotao = lote?.bloqueio ?? (aptas.length === 0 ? "Nenhuma venda marcada pode ter a nota emitida" : undefined);

  return (
    <Moldura
      id="titulo-emitir-notas"
      titulo="Emitir nota fiscal"
      travada={fila.rodando}
      aoFechar={aoFechar}
      rodape={
        <div className="flex flex-wrap items-center gap-3">
          {fila.rodando || fila.terminou ? <Progresso feitas={concluidas} total={aptas.length} /> : <span className="flex-1 text-sm text-suave">{aptas.length === 1 ? "1 venda na fila" : `${aptas.length} vendas na fila`}{fora.length > 0 ? ` · ${fora.length} de fora` : ""}</span>}
          {resumo && <span className="text-sm font-medium">{resumo}</span>}
          {fila.rodando ? (
            <button type="button" onClick={() => setPerguntando(true)} disabled={naFila === 0} title={naFila === 0 ? "Só falta a que está em andamento" : undefined} className={`${BOTAO_SECUNDARIO} text-red-600`}>
              Cancelar as que faltam
            </button>
          ) : fila.terminou ? (
            <button type="button" autoFocus onClick={aoFechar} className={BOTAO_PRINCIPAL}>
              Fechar
            </button>
          ) : (
            <>
              <button type="button" onClick={aoFechar} className={BOTAO_SECUNDARIO}>
                Fechar
              </button>
              <button type="button" onClick={emitir} disabled={!lote?.ok || Boolean(motivoDoBotao)} title={motivoDoBotao} className={BOTAO_PRINCIPAL}>
                <FileText size={15} aria-hidden="true" /> {aptas.length === 1 ? "Emitir 1 nota" : `Emitir ${aptas.length} notas`}
              </button>
            </>
          )}
        </div>
      }
    >
      {!lote ? (
        <p className="py-6 text-center text-sm text-suave">Lendo as vendas…</p>
      ) : !lote.ok ? (
        <p role="alert" className="py-6 text-center text-sm text-red-600">
          {lote.erro ?? "Não foi possível ler as vendas."}
        </p>
      ) : (
        <>
          {lote.bloqueio && (
            <p role="alert" className="mb-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
              {lote.bloqueio}
            </p>
          )}
          {aptas.length > 0 ? (
            <ul className="divide-y divide-borda rounded-md border border-borda">
              {aptas.map((venda) => (
                <LinhaDoLote key={venda.id} linha={venda} estado={fila.estados[venda.id] ?? { estado: "fila", texto: "Na fila" }} />
              ))}
            </ul>
          ) : (
            <p className="rounded-md border border-borda px-3 py-4 text-center text-sm text-suave">Nenhuma venda marcada pode ter a nota emitida por aqui.</p>
          )}
          <ForaDoLote linhas={fora} />
        </>
      )}
      {perguntando && (
        <PerguntaDeCancelar
          quantas={naFila}
          oQue={{ um: "nota", varias: "notas", feitaUm: "emitida", feitasVarias: "emitidas" }}
          aoVoltar={() => setPerguntando(false)}
          aoCancelar={() => (fila.cancelar(), setPerguntando(false))}
        />
      )}
    </Moldura>
  );
}
