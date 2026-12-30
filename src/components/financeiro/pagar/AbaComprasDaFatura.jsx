"use client";

import { useState } from "react";
import Link from "next/link";
import { Plus, Trash2 } from "lucide-react";

import CabecalhoOrdenavel from "@/components/ui/CabecalhoOrdenavel";
import FotoComLupa from "@/components/ui/FotoComLupa";
import { BOTAO_DE_ACAO } from "@/components/ui/estilosDeBotao";
import { emDinheiro } from "@/lib/dinheiro";
import { numeroDoPedido } from "@/lib/compras/regras";

const COLUNAS = [
  ["descricao", "Descrição"],
  ["categoria", "Categoria"],
  ["valor", "Valor"],
];
const textoDa = ({ credor, descricao, ajuste }) => (ajuste ? descricao : [credor, descricao].filter(Boolean).join(" · "));
const chaveDe = (compra, campo) => (campo === "descricao" ? textoDa(compra) : compra[campo]);

/** O que esta dentro da fatura do cartao: cada compra se tira dela, e o ajuste digitado se exclui. */
export default function AbaComprasDaFatura({ compras, porQueNao, verPedido, ocupado, aoAjustar, aoTirar, aoExcluirAjuste }) {
  const [ordem, setOrdem] = useState({ campo: null, direcao: "asc" });
  const parado = Boolean(porQueNao) || ocupado;
  const motivo = porQueNao ?? undefined;
  const ordenar = (campo) => setOrdem((atual) => ({ campo, direcao: atual.campo === campo && atual.direcao === "asc" ? "desc" : "asc" }));
  const sinal = ordem.direcao === "asc" ? 1 : -1;
  const linhas = ordem.campo
    ? [...(compras ?? [])].sort((a, b) => sinal * (ordem.campo === "valor" ? a.valor - b.valor : chaveDe(a, ordem.campo).localeCompare(chaveDe(b, ordem.campo), "pt-BR")))
    : (compras ?? []);

  return (
    <>
      <div className="mb-2 flex justify-end">
        <button type="button" onClick={aoAjustar} disabled={parado} title={motivo} className={BOTAO_DE_ACAO}>
          <Plus size={14} aria-hidden="true" />
          Ajuste
        </button>
      </div>
      {linhas.length === 0 ? (
        <p className="py-6 text-center text-sm text-suave">{compras ? "Nenhuma compra nesta fatura." : "Carregando…"}</p>
      ) : (
        <div className="overflow-x-auto rounded border border-borda">
          <table className="w-full table-fixed text-sm">
            <thead className="bg-fundo text-left text-xs text-suave">
              <tr>
                <th className="w-14 px-3 py-2.5 font-medium uppercase">Foto</th>
                {COLUNAS.map(([campo, rotulo]) => (
                  <CabecalhoOrdenavel key={campo} campo={campo} rotulo={rotulo} ordenar={ordem.campo} direcao={ordem.direcao} aoClicar={ordenar} className={{ categoria: "w-36", valor: "w-28" }[campo] ?? ""} />
                ))}
                <th className="w-32 px-3 py-2">
                  <span className="sr-only">Ações</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {linhas.map((compra) => {
                const texto = textoDa(compra);
                const pedido = compra.pedido && verPedido ? compra.pedido : null;
                return (
                  <tr key={compra.id} className="border-t border-borda">
                    <td className="px-3 py-1.5">{compra.foto && <FotoComLupa src={compra.foto} alt={texto} className="h-9 w-9" />}</td>
                    <td className="truncate px-3 py-1.5" title={[pedido && numeroDoPedido(pedido.numero), texto, compra.aviso?.texto].filter(Boolean).join(" · ")}>
                      {pedido ? (
                        <Link href={`/compras/pedidos/${pedido.id}`} target="_blank" rel="noopener noreferrer" className="text-acento hover:underline">
                          {texto}
                        </Link>
                      ) : (
                        texto
                      )}
                      {compra.parcela && <span className="text-suave"> {compra.parcela}</span>}
                    </td>
                    <td className="truncate px-3 py-1.5">{compra.categoria}</td>
                    <td className={`px-3 py-1.5 whitespace-nowrap tabular-nums ${compra.valor < 0 ? "text-emerald-700" : ""}`}>{emDinheiro(compra.valor)}</td>
                    <td className="px-3 py-1.5 text-right">
                      {compra.ajuste ? (
                        <button
                          type="button"
                          onClick={() => aoExcluirAjuste(compra)}
                          disabled={parado}
                          title={motivo ?? "Excluir ajuste"}
                          aria-label={`Excluir o ajuste ${texto}`}
                          className="rounded p-2 text-suave transition-colors hover:bg-red-50 hover:text-red-700 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <Trash2 size={15} aria-hidden="true" />
                        </button>
                      ) : (
                        <button type="button" onClick={() => aoTirar(compra)} disabled={parado} title={motivo ?? "Esta compra passa a ser paga sozinha"} aria-label={`Tirar ${texto} da fatura`} className={BOTAO_DE_ACAO}>
                          Tirar da fatura
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
