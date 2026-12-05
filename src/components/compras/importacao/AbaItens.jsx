"use client";

import { useState } from "react";
import { Plus, Search, Trash2 } from "lucide-react";

import BolhaDeAjuda from "@/components/ui/BolhaDeAjuda";
import { emDinheiro, formatoDeMoeda } from "@/lib/dinheiro";
import { ALIQUOTAS, aliquotaEmTexto, avisoDaTabela, digitarAliquota, itemEmBranco, itemParaFormulario, origemDasAliquotas, resolverAliquota, usarTabelaAtual } from "@/lib/importacao/formulario";
import { lerNumeroBrasileiro } from "@/lib/importacao/numeros";
import JanelaBuscaNaLista from "./JanelaBuscaNaLista";

const dolar2 = formatoDeMoeda({ currency: "USD" });
const dolar4 = formatoDeMoeda({ currency: "USD", minimumFractionDigits: 4, maximumFractionDigits: 4 });
const quilos = (n) => `${n.toLocaleString("pt-BR", { maximumFractionDigits: 3 })} kg`;

const celula = "w-full rounded border border-borda bg-fundo px-1 py-1 text-sm outline-none focus:border-acento disabled:opacity-60";
const MENSAGEM_SEM_NCM = "NCM sem alíquotas na tabela: as alíquotas contam como 0%. Cadastre o NCM em Alíquotas por NCM.";

/**
 * A aba Itens: uma linha por mercadoria. As alíquotas mostram de onde vêm pela cor: tabela de NCM = normal, digitada à
 * mão = âmbar, NCM que a tabela não tem = vermelho. O que a pessoa não mexe continua herdando da tabela ao salvar.
 */
export default function AbaItens({ f, mudar, tabela, taxa, fornecedorId }) {
  const [buscando, setBuscando] = useState(false);

  const mudarItem = (chave, parcial) => mudar((atual) => ({ itens: atual.itens.map((i) => (i.chave === chave ? { ...i, ...parcial } : i)) }));
  const mudarAliquota = (item, campo, texto) => mudar((atual) => ({ itens: atual.itens.map((i) => (i.chave === item.chave ? digitarAliquota(i, campo, texto) : i)) }));
  // So ao sair do campo o vazio e o valor igual ao da tabela voltam a "herdar" (resolver no meio da digitacao comia o texto).
  const soltarAliquota = (item, campo) => mudar((atual) => ({ itens: atual.itens.map((i) => (i.chave === item.chave ? resolverAliquota(i, campo, tabela) : i)) }));
  // "Usar tabela atual": o item volta a herdar a tabela de hoje (mudar() marca o formulario como alterado).
  const usarTabela = (item) => mudar((atual) => ({ itens: atual.itens.map((i) => (i.chave === item.chave ? usarTabelaAtual(i) : i)) }));
  const remover = (chave) => mudar((atual) => ({ itens: atual.itens.filter((i) => i.chave !== chave) }));
  const acrescentar = (novos) => mudar((atual) => ({ itens: [...atual.itens, ...novos] }));

  const total = f.itens.reduce((s, i) => s + (lerNumeroBrasileiro(i.quantidade) ?? 0) * (lerNumeroBrasileiro(i.precoUsd) ?? 0), 0);
  const pesos = f.itens.map((i) => {
    const peso = lerNumeroBrasileiro(i.pesoKg);
    return peso === null ? null : peso * (lerNumeroBrasileiro(i.quantidade) ?? 0);
  });
  const quilosTotal = pesos.reduce((s, p) => s + (p ?? 0), 0);
  const semPeso = pesos.filter((p) => p === null).length;

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setBuscando(true)}
          disabled={!fornecedorId}
          title={fornecedorId ? undefined : "Este estudo não tem fornecedor"}
          className="inline-flex items-center gap-1.5 rounded-md border border-acento px-3 py-1.5 text-sm font-semibold text-acento hover:bg-acento/5 disabled:opacity-50"
        >
          <Search size={15} aria-hidden="true" /> Buscar na lista do fornecedor
        </button>
        <button type="button" onClick={() => acrescentar([itemEmBranco()])} className="inline-flex items-center gap-1.5 rounded-md border border-borda px-3 py-1.5 text-sm hover:bg-fundo">
          <Plus size={15} aria-hidden="true" /> Adicionar linha
        </button>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[880px] table-fixed border-collapse text-sm">
          <colgroup>
            <col />
            <col className="w-[84px]" />
            <col className="w-[46px]" />
            <col className="w-[70px]" />
            <col className="w-[88px]" />
            <col className="w-[54px]" />
            {ALIQUOTAS.map(([campo]) => (
              <col key={campo} className="w-[46px]" />
            ))}
            <col className="w-[30px]" />
            <col className="w-[48px]" />
            <col className="w-[26px]" />
          </colgroup>
          <thead>
            <tr className="border-b border-borda text-left text-[11px] uppercase text-suave">
              <th className="px-1 py-2 font-medium">Descrição</th>
              <th className="px-1 py-2 font-medium">NCM</th>
              <th className="px-1 py-2 text-right font-medium">Qtd</th>
              <th className="px-1 py-2 text-right font-medium">US$ un.</th>
              <th className="px-1 py-2 text-right font-medium">Total</th>
              <th className="px-1 py-2 text-right font-medium" title="Peso unitário em kg">Peso kg</th>
              {ALIQUOTAS.map(([campo, rotulo]) => (
                <th key={campo} className="px-1 py-2 text-right font-medium" title={`${rotulo} em %`}>
                  {rotulo}
                </th>
              ))}
              <th className="px-1 py-2 text-center font-medium">ST</th>
              <th className="px-1 py-2 text-right font-medium" title="MVA em %">MVA</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {f.itens.length === 0 && (
              <tr>
                <td colSpan={14} className="px-1 py-6 text-center text-suave">
                  Nenhum item ainda.
                </td>
              </tr>
            )}
            {f.itens.map((item) => {
              const origem = origemDasAliquotas(item, tabela);
              const avisoTabela = avisoDaTabela(item);
              const totalDoItem = (lerNumeroBrasileiro(item.quantidade) ?? 0) * (lerNumeroBrasileiro(item.precoUsd) ?? 0);
              // Preço 0 num item com descrição: no estudo do pedido é o item sem preço (a linha nova em branco não acende).
              const semPreco = item.descricao.trim() !== "" && (lerNumeroBrasileiro(item.precoUsd) ?? 0) === 0;
              return (
                <tr key={item.chave} className="border-b border-borda/60 align-top">
                  <td className="px-1 py-1">
                    <input value={item.descricao} onChange={(e) => mudarItem(item.chave, { descricao: e.target.value })} aria-label="Descrição" title={item.descricao} className={`${celula} truncate`} />
                  </td>
                  <td className="px-1 py-1">
                    <input value={item.ncm} onChange={(e) => mudarItem(item.chave, { ncm: e.target.value })} aria-label="NCM" placeholder="0000.00.00" className={celula} />
                  </td>
                  <td className="px-1 py-1">
                    <input value={item.quantidade} onChange={(e) => mudarItem(item.chave, { quantidade: e.target.value })} aria-label="Quantidade" inputMode="numeric" className={`${celula} text-right tabular-nums`} />
                  </td>
                  <td className="px-1 py-1" title={semPreco ? "Sem preço no pedido" : undefined}>
                    <input value={item.precoUsd} onChange={(e) => mudarItem(item.chave, { precoUsd: e.target.value })} aria-label="Preço unitário em dólar" inputMode="decimal" className={`${celula} text-right tabular-nums${semPreco ? " !border-amber-500 bg-amber-50" : ""}`} />
                  </td>
                  <td className="whitespace-nowrap px-1 py-2 text-right tabular-nums">{dolar2.format(totalDoItem)}</td>
                  <td className="px-1 py-1">
                    <input value={item.pesoKg} onChange={(e) => mudarItem(item.chave, { pesoKg: e.target.value })} aria-label="Peso unitário em kg" inputMode="decimal" className={`${celula} text-right tabular-nums`} />
                  </td>
                  {ALIQUOTAS.map(([campo, rotulo], posicao) => {
                    const tocada = item.aliq[campo] !== null;
                    const cor = tocada ? "border-amber-400 bg-amber-50" : origem === "SEM_NCM" ? "border-red-300 bg-red-50 text-red-700" : "";
                    return (
                      <td key={campo} className={`px-1 py-1${posicao === 0 && avisoTabela ? " relative" : ""}`}>
                        {posicao === 0 && avisoTabela && (
                          <button
                            type="button"
                            onClick={() => usarTabela(item)}
                            aria-label="Usar tabela atual"
                            title={`${avisoTabela}. Clique para usar a tabela atual.`}
                            className="absolute -left-0.5 top-0 z-10 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-amber-500 text-[10px] font-bold leading-none text-white hover:bg-amber-600"
                          >
                            !
                          </button>
                        )}
                        <input
                          value={aliquotaEmTexto(item, campo, tabela)}
                          onChange={(e) => mudarAliquota(item, campo, e.target.value)}
                          onBlur={() => soltarAliquota(item, campo)}
                          aria-label={`${rotulo} em %`}
                          title={avisoTabela ? `${avisoTabela}. Vale o que foi gravado no estudo.` : tocada ? "Alíquota digitada neste item; a tabela de NCM não vale para ela." : origem === "SEM_NCM" ? MENSAGEM_SEM_NCM : "Vem da tabela de alíquotas por NCM."}
                          inputMode="decimal"
                          className={`${celula} text-right tabular-nums ${cor}`}
                        />
                      </td>
                    );
                  })}
                  <td className="px-1 py-2 text-center">
                    <input type="checkbox" checked={item.st} onChange={(e) => mudarItem(item.chave, { st: e.target.checked })} aria-label="Substituição tributária" />
                  </td>
                  <td className="px-1 py-1">
                    <input
                      value={item.mva}
                      onChange={(e) => mudarItem(item.chave, { mva: e.target.value })}
                      disabled={!item.st}
                      title={item.st ? undefined : "O MVA só vale com ST"}
                      aria-label="MVA em %"
                      inputMode="decimal"
                      className={`${celula} text-right tabular-nums`}
                    />
                  </td>
                  <td className="py-1.5">
                    <button type="button" onClick={() => remover(item.chave)} aria-label="Remover a linha" title="Remover a linha" className="rounded p-1 text-suave hover:bg-fundo hover:text-red-600">
                      <Trash2 size={15} />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-borda font-semibold">
              <td colSpan={4} className="px-1 py-2 text-right">
                Total
              </td>
              <td className="whitespace-nowrap px-1 py-2 text-right tabular-nums">{dolar2.format(total)}</td>
              <td className="whitespace-nowrap px-1 py-2 text-right tabular-nums" title={semPeso ? `${semPeso} item(ns) sem peso` : undefined}>
                {quilos(quilosTotal)}
              </td>
              <td colSpan={8} className="px-1 py-2 text-left font-normal text-suave">
                {emDinheiro(total * taxa)} na cotação do dólar
              </td>
            </tr>
          </tfoot>
        </table>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-borda pt-3 text-sm">
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={f.rateio === "PESO"} onChange={(e) => mudar({ rateio: e.target.checked ? "PESO" : "VALOR" })} />
          <span>Ratear pelo peso</span>
          <BolhaDeAjuda
            variante="inline"
            texto="Frete e despesas são divididos entre os itens pelo valor de cada um (como a CBW). Marcado, a divisão é pelo peso; precisa do peso de todos os itens."
          />
        </label>
        <label className="flex items-center gap-2">
          <span className="font-medium">Embalagem (US$)</span>
          <input value={f.embalagemUsd} onChange={(e) => mudar({ embalagemUsd: e.target.value })} inputMode="decimal" className={`${celula} w-24 text-right tabular-nums`} />
          <BolhaDeAjuda variante="inline" texto="Custo de embalagem do pedido (Packaging cost da CBW), dividido entre os itens pelo valor e somado à mercadoria." />
        </label>
        <label className="flex min-w-64 flex-1 items-center gap-2">
          <span className="font-medium">Observação</span>
          <input value={f.observacao} onChange={(e) => mudar({ observacao: e.target.value })} aria-label="Observação do estudo" className={`${celula} w-full`} />
        </label>
      </div>

      {buscando && (
        <JanelaBuscaNaLista
          fornecedorId={fornecedorId}
          aoFechar={() => setBuscando(false)}
          aoAdicionar={(achados) => {
            acrescentar(
              achados.map((a) =>
                itemParaFormulario({
                  id: null,
                  descricao: a.nome,
                  nomeNoFornecedor: a.nome,
                  produtoId: a.produtoId ?? null,
                  produtoColetadoId: a.produtoColetadoId,
                  ncm: a.ncm,
                  quantidade: 1,
                  precoUsd: a.precoUsd === null ? null : Math.round(a.precoUsd * 1e4) / 1e4,
                  pesoKg: a.pesoKg ?? null,
                  origemAliquotas: "TABELA",
                }),
              ),
            );
            setBuscando(false);
          }}
        />
      )}
    </div>
  );
}
