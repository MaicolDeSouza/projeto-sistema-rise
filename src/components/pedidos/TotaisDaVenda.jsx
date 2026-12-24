"use client";

import { useState } from "react";
import { Eye, EyeOff } from "lucide-react";

import SecaoDoAnuncio from "@/components/anuncios/ml/SecaoDoAnuncio";

import AbaLucro from "./AbaLucro";
import { moeda, moedaComSinal } from "./formato";

const numero = (valor) => (valor === null || valor === undefined ? null : Number(valor));

/**
 * O lucro que a venda mostra: o REAL quando ja existe, senao o estimado (a mesma escolha da coluna Lucro da lista). A
 * margem e o lucro ÷ a receita dos produtos (regra de 23/12/2026). Venda cancelada nao tem lucro; a devolvida tem o
 * prejuizo do frete de retorno e nenhuma margem (a receita saiu do balanco).
 */
export function lucroDaVenda(pedido) {
  if (pedido.status === "CANCELADO") return null;
  const real = numero(pedido.real?.lucro ?? pedido.lucroReal);
  const estimado = numero((pedido.estimativa?.origem ? pedido.estimativa.lucro : null) ?? pedido.lucroEstimado);
  const lucro = real ?? estimado;
  if (lucro === null || Number.isNaN(lucro)) return null;
  const receita = Number(pedido.totalProdutos ?? pedido.total) || 0;
  const margem = pedido.status !== "DEVOLVIDO" && receita > 0 ? (lucro / receita) * 100 : null;
  return { lucro, margem, estimado: real === null };
}

/**
 * O cartao Totais da venda pronta. Desde 24/12/2026 (pedido do dono: "a aba lucro deve sair e ... deve ter um olho onde
 * ao clicar ira trazer informacoes financeiras ... se deu prejuizo o valor total deve ficar em vermelho") o lucro mora
 * aqui: o OLHO ao lado do "Total da venda" abre, dentro do cartao, o lucro, a margem e a conta parcela a parcela (a
 * antiga aba Lucro, com as taxas do canal e o Aceitar divergencia). So para quem ve custo: sem `dado.custo` o pedido ja
 * chega sem os lucros, e nem o olho nem o vermelho aparecem. Abre sozinho quando ha aviso de lucro ou o link antigo
 * `?aba=lucro`, para o aviso nao apontar para algo escondido.
 */
export default function TotaisDaVenda({ pedido, totais, veCusto = false, podeAceitar = false, abrirLucro = false }) {
  const resultado = veCusto ? lucroDaVenda(pedido) : null;
  const avisoDeLucro = (pedido.avisos ?? []).some((chave) => chave === "lucroDivergente" || chave === "lucroDiferenteDoMercadoPago");
  const [aberto, setAberto] = useState(abrirLucro || avisoDeLucro);
  const prejuizo = Boolean(resultado && resultado.lucro < 0);
  const corDoLucro = !resultado ? "" : resultado.lucro < 0 ? "text-red-600" : resultado.lucro > 0 ? "text-emerald-700" : "text-suave";

  return (
    <SecaoDoAnuncio titulo="Totais" ajuda="Subtotal: os produtos pelo preço cheio. Desconto: o dos itens mais o geral. Frete: o cobrado do cliente.">
      <div className="grid items-start gap-4 sm:grid-cols-[minmax(0,1fr)_auto]">
        <dl className="grid max-w-80 grid-cols-[1fr_auto] gap-x-4 gap-y-0.5 rounded-md border border-borda bg-fundo/50 px-3 py-2.5 text-sm tabular-nums">
          <dt className="text-suave">Subtotal</dt>
          <dd className="text-right">{moeda.format(totais.subtotal)}</dd>
          <dt className="text-suave">Desconto</dt>
          <dd className="text-right">− {moeda.format(totais.desconto)}</dd>
          <dt className="text-suave">Frete</dt>
          <dd className="text-right">{moeda.format(totais.frete)}</dd>
        </dl>
        <div
          className={`flex min-w-48 items-center gap-3 self-stretch rounded-lg border px-4 py-4 ${prejuizo ? "border-red-200 bg-red-50" : "border-emerald-200 bg-emerald-50"}`}
          title={prejuizo ? "Esta venda deu prejuízo" : undefined}
        >
          {veCusto && (
            <button
              type="button"
              onClick={() => setAberto((valor) => !valor)}
              aria-expanded={aberto}
              aria-controls="lucro-da-venda"
              title={aberto ? "Esconder o lucro e a margem" : "Ver o lucro e a margem desta venda"}
              aria-label={aberto ? "Esconder o lucro e a margem" : "Ver o lucro e a margem desta venda"}
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-md transition-[background-color,scale] duration-150 active:scale-[0.96] focus-visible:outline-2 focus-visible:outline-acento ${
                prejuizo ? "text-red-700 hover:bg-red-100" : "text-emerald-700 hover:bg-emerald-100"
              }`}
            >
              {aberto ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
            </button>
          )}
          <div className="ml-auto text-right">
            <p className={`text-xs font-medium ${prejuizo ? "text-red-700" : "text-emerald-700"}`}>Total da venda</p>
            <p className={`text-2xl font-semibold tabular-nums ${prejuizo ? "text-red-700" : "text-emerald-800"}`}>{moeda.format(totais.total)}</p>
          </div>
        </div>
      </div>

      {veCusto && aberto && (
        <div id="lucro-da-venda" className="-mx-4 mt-4 -mb-4 border-t border-borda">
          <dl className="flex flex-wrap gap-x-10 gap-y-2 px-5 pt-4 text-sm">
            <div>
              <dt className="text-xs text-suave">{resultado?.estimado ? "Lucro estimado" : "Lucro"}</dt>
              <dd className={`text-lg font-semibold tabular-nums ${corDoLucro}`}>{resultado ? moedaComSinal(resultado.lucro) : <span className="text-suave">—</span>}</dd>
            </div>
            <div>
              <dt className="text-xs text-suave">Margem</dt>
              <dd className={`text-lg font-semibold tabular-nums ${corDoLucro}`}>
                {resultado?.margem !== null && resultado?.margem !== undefined ? `${resultado.margem.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%` : <span className="text-suave">—</span>}
              </dd>
            </div>
          </dl>
          <AbaLucro pedido={pedido} podeAceitar={podeAceitar} />
        </div>
      )}
    </SecaoDoAnuncio>
  );
}
