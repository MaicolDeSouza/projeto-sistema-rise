"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader, ShieldAlert, X } from "lucide-react";

import { bloquearClienteAcao, desbloquearClienteAcao } from "@/app/cadastros/acoes-clientes";
import { podeBloquear as totalPedeBloqueio } from "@/lib/clientes/reclamacoes-regras";
import { propsDoFundo } from "@/lib/fundoDaJanela";

const data = (valor) => (valor ? new Date(valor).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "");
const CANAL = { ML: "Mercado Livre", LOJA: "Loja 4hobby" };
const SITUACAO = { opened: "Aberta", closed: "Fechada", ABERTA: "Aberta", ENCERRADA: "Encerrada" };

/**
 * A aba Reclamacoes do cadastro do cliente (Pos-venda, 04/12/2026): o historico inteiro e o Bloquear / Desbloquear
 * comprador, cada um com pop-up que nomeia o cliente e o total. O Desbloquear e o "desfazer" do Bloquear e aparece sempre
 * que o cliente esta bloqueado. Sem a permissao, o botao fica desabilitado com o motivo no `title` (regra 8).
 */
export default function AbaReclamacoes({ cliente, reclamacoes, bloqueio, podeBloquear }) {
  const router = useRouter();
  const [confirmando, setConfirmando] = useState(null); // "bloquear" | "desbloquear"
  const [erro, setErro] = useState("");
  const [pendente, iniciar] = useTransition();
  const total = reclamacoes.length;
  const bloqueado = Boolean(bloqueio);

  const motivoDoBotao = podeBloquear ? undefined : "Seu acesso não permite bloquear ou desbloquear clientes";

  function fechar() {
    if (!pendente) setConfirmando(null);
  }

  function confirmar() {
    const acao = confirmando === "bloquear" ? bloquearClienteAcao : desbloquearClienteAcao;
    iniciar(async () => {
      const resultado = await acao(cliente.id);
      if (resultado?.ok) {
        setConfirmando(null);
        setErro("");
        router.refresh();
      } else {
        setErro(resultado?.erro ?? "Não foi possível concluir.");
      }
    });
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-sm font-semibold">
          {total} {total === 1 ? "reclamação" : "reclamações"}
        </span>
        {bloqueado && (
          <span className="inline-flex items-center gap-1 rounded bg-red-50 px-2 py-1 text-xs font-semibold text-red-700">
            <ShieldAlert size={13} />
            Bloqueado em {data(bloqueio.em)}
            {bloqueio.por ? ` por ${bloqueio.por}` : ""}
          </span>
        )}
        {bloqueado && bloqueio.ml === "sem-id" && (
          <span className="rounded bg-amber-50 px-2 py-1 text-xs text-amber-800">
            Sem compra no Mercado Livre ligada: o bloqueio vale só no Rise
          </span>
        )}
        {bloqueado && bloqueio.ml && bloqueio.ml !== "ok" && bloqueio.ml !== "sem-id" && (
          <span className="rounded bg-amber-50 px-2 py-1 text-xs text-amber-800" title={bloqueio.ml}>
            O Mercado Livre não aceitou o bloqueio: vale só no Rise
          </span>
        )}
        <div className="ml-auto">
          {bloqueado ? (
            <button
              type="button"
              disabled={!podeBloquear}
              title={motivoDoBotao}
              onClick={() => { setErro(""); setConfirmando("desbloquear"); }}
              className="rounded border border-borda px-3 py-1.5 text-sm hover:bg-fundo disabled:cursor-not-allowed disabled:opacity-50"
            >
              Desbloquear comprador
            </button>
          ) : (
            totalPedeBloqueio(total) && (
              <button
                type="button"
                disabled={!podeBloquear}
                title={motivoDoBotao}
                onClick={() => { setErro(""); setConfirmando("bloquear"); }}
                className="rounded bg-red-600 px-3 py-1.5 text-sm font-medium text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Bloquear comprador
              </button>
            )
          )}
        </div>
      </div>

      <div className="overflow-x-auto rounded border border-borda">
        <table className="w-full text-sm">
          <thead className="bg-fundo text-left text-xs text-suave">
            <tr>
              <th className="px-3 py-2 font-medium">Data</th>
              <th className="px-3 py-2 font-medium">Canal</th>
              <th className="px-3 py-2 font-medium">Pedido</th>
              <th className="px-3 py-2 font-medium">Motivo</th>
              <th className="px-3 py-2 font-medium">Situação</th>
            </tr>
          </thead>
          <tbody>
            {reclamacoes.map((r) => (
              <tr key={`${r.canal}-${r.id}`} className="border-t border-borda">
                <td className="px-3 py-2 whitespace-nowrap">{data(r.abertaEm)}</td>
                <td className="px-3 py-2 whitespace-nowrap">{CANAL[r.canal] ?? r.canal}</td>
                <td className="px-3 py-2 whitespace-nowrap">
                  {r.link ? (
                    <Link href={r.link} className="text-acento hover:underline">
                      {r.pedidoNumero ?? "Abrir"}
                    </Link>
                  ) : (
                    (r.pedidoNumero ?? "")
                  )}
                </td>
                <td className="max-w-xs truncate px-3 py-2">{r.motivo}</td>
                <td className="px-3 py-2 whitespace-nowrap">{SITUACAO[r.status] ?? r.status}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {confirmando && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" {...propsDoFundo(fechar)}>
          <section
            role="alertdialog"
            aria-modal="true"
            aria-label={confirmando === "bloquear" ? "Bloquear comprador" : "Desbloquear comprador"}
            className="w-full max-w-md overflow-hidden rounded-lg border border-borda bg-superficie shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-borda p-3">
              <span className="text-sm font-semibold">{confirmando === "bloquear" ? "Bloquear comprador" : "Desbloquear comprador"}</span>
              <button type="button" onClick={fechar} aria-label="Cancelar" className="rounded p-1 text-suave hover:bg-fundo">
                <X size={16} />
              </button>
            </div>
            <div className="px-3 py-3 text-sm">
              <span className="block truncate font-medium">{cliente.nome}</span>
              <p className="mt-1 text-xs text-suave">
                {total} {total === 1 ? "reclamação" : "reclamações"} no histórico
              </p>
              {erro && <p className="mt-2 text-xs text-red-700">{erro}</p>}
            </div>
            <div className="flex justify-end gap-2 border-t border-borda p-3">
              <button type="button" onClick={fechar} disabled={pendente} className="rounded border border-borda px-3 py-1.5 text-sm hover:bg-fundo disabled:opacity-50">
                Cancelar
              </button>
              <button
                type="button"
                onClick={confirmar}
                disabled={pendente}
                className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50 ${confirmando === "bloquear" ? "bg-red-600" : "bg-acento"}`}
              >
                {pendente && <Loader size={13} className="animate-spin" />}
                {confirmando === "bloquear" ? "Bloquear" : "Desbloquear"}
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
