"use client";

import { useEffect, useRef, useState } from "react";
import { Plus, Search, Trash2 } from "lucide-react";

import { buscarProdutosDoRascunhoAcao } from "@/app/pedidos/rascunhos/acoes";
import { moeda } from "@/components/pedidos/formato";
import { doTexto, paraTexto, soDecimal, soDigitos } from "@/components/propostas/formato";
import FotoComLupa from "@/components/ui/FotoComLupa";
import { totalDoItem } from "@/lib/pedidos/rascunho/regras";

/** O valor unitario na tela: sempre com os centavos (12,00), ate 4 casas quando o preco por peca de um kit as tem. */
export const precoEmTexto = (valor) => (Number(valor) || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 4, useGrouping: false });

let proximaChave = 0;
const chaveNova = () => `item-${++proximaChave}`;

/** O item do banco (numeros) como linha da tela: os campos digitaveis viram texto, com virgula. */
export function itemDaTela(item) {
  return { ...item, chave: chaveNova(), quantidade: String(item.quantidade ?? 1), precoUnitario: precoEmTexto(item.precoUnitario), descontoPercentual: paraTexto(item.descontoPercentual ?? 0, 2) };
}

/** A linha da tela de volta aos numeros que o Salvar confere. */
export function itemParaSalvar(item) {
  return {
    ...(item.idNoBling ? { idNoBling: item.idNoBling } : {}),
    produtoId: item.produtoId ?? null,
    sku: item.sku ?? null,
    titulo: item.titulo,
    quantidade: Number(item.quantidade),
    precoUnitario: doTexto(item.precoUnitario) ?? 0,
    descontoPercentual: doTexto(item.descontoPercentual) ?? 0,
    precoDeOrigem: item.precoDeOrigem ?? null,
  };
}

const doProduto = (produto) => ({
  chave: chaveNova(),
  produtoId: produto.id,
  sku: produto.sku,
  titulo: produto.titulo,
  quantidade: "1",
  precoUnitario: precoEmTexto(produto.preco),
  descontoPercentual: "0",
  precoDeOrigem: null,
  foto: produto.foto,
  localizacao: produto.localizacao,
  estoque: produto.estoque,
  precoDeHoje: produto.preco,
  existe: true,
  noBling: produto.noBling,
});

const CAMPO = "w-full rounded-md border border-borda bg-superficie px-2 py-1.5 text-right text-sm tabular-nums outline-none transition-colors focus:border-acento disabled:bg-fundo disabled:text-suave";

/**
 * A busca de produto: digita o codigo ou o nome e escolhe na lista. Serve ao "Adicionar item" e ao "Trocar" do item sem
 * produto do Rise (o que veio de um anuncio que o Rise nao conhece).
 */
function BuscaDeProduto({ aoEscolher, aoFechar = null, rotulo = "Adicionar item pelo código ou nome" }) {
  const [texto, setTexto] = useState("");
  const [produtos, setProdutos] = useState(null);
  const relogio = useRef(null);
  const pedido = useRef(0);

  useEffect(() => () => clearTimeout(relogio.current), []);

  function digitar(valor) {
    setTexto(valor);
    clearTimeout(relogio.current);
    if (valor.trim().length < 2) {
      setProdutos(null);
      return;
    }
    // So a resposta da ultima busca vale: a anterior pode chegar depois.
    const este = ++pedido.current;
    relogio.current = setTimeout(async () => {
      const resposta = await buscarProdutosDoRascunhoAcao(valor);
      if (este === pedido.current) setProdutos(resposta?.produtos ?? []);
    }, 250);
  }

  function escolher(produto) {
    aoEscolher(produto);
    setTexto("");
    setProdutos(null);
  }

  return (
    <div className="relative">
      <div className="relative">
        <Search size={15} aria-hidden="true" className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-suave" />
        <input
          type="search"
          value={texto}
          autoFocus={Boolean(aoFechar)}
          onChange={(evento) => digitar(evento.target.value)}
          onKeyDown={(evento) => {
            if (evento.key === "Escape" && aoFechar) aoFechar();
            if (evento.key === "Enter" && produtos?.length === 1) escolher(produtos[0]);
          }}
          aria-label={rotulo}
          placeholder={rotulo}
          className="w-full rounded-md border border-borda bg-superficie py-2 pr-3 pl-8 text-sm outline-none focus:border-acento"
        />
      </div>
      {produtos && (
        <ul className="absolute top-full right-0 z-30 mt-1 max-h-72 w-full min-w-[26rem] divide-y divide-borda overflow-y-auto rounded-md border border-borda bg-superficie shadow-lg">
          {produtos.map((produto) => (
            <li key={produto.id}>
              <button type="button" onClick={() => escolher(produto)} className="flex w-full items-center gap-3 px-3 py-2 text-left text-sm transition-colors hover:bg-fundo">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {produto.foto ? <img src={produto.foto} alt="" className="h-9 w-9 shrink-0 rounded border border-borda object-contain" /> : <span className="h-9 w-9 shrink-0 rounded border border-borda bg-fundo" />}
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{produto.titulo}</span>
                  <span className="block text-xs text-suave tabular-nums">
                    {produto.sku}
                    {produto.localizacao ? ` · ${produto.localizacao}` : ""}
                    {produto.estoque === null ? "" : ` · ${produto.estoque} em estoque`}
                    {produto.noBling ? "" : " · sem cadastro no Bling"}
                  </span>
                </span>
                <span className="shrink-0 tabular-nums">{moeda.format(produto.preco)}</span>
              </button>
            </li>
          ))}
          {produtos.length === 0 && <li className="px-3 py-2.5 text-sm text-suave">Nenhum produto com esse código ou nome.</li>}
        </ul>
      )}
    </div>
  );
}

/**
 * Os itens do rascunho de venda: uma linha por produto, com quantidade, valor unitario e desconto digitaveis. Sempre em
 * unidades do produto do Rise (e o que o Bling baixa do estoque). `erros`: indice da linha → frase do Salvar.
 */
export default function ItensDoRascunho({ itens, aoMudar, bloqueado, erros = {} }) {
  const [trocando, setTrocando] = useState(null);

  const mudarItem = (chave, campos) => aoMudar(itens.map((item) => (item.chave === chave ? { ...item, ...campos } : item)));
  const adicionar = (produto) => {
    // O mesmo produto de novo soma na linha que ja existe, em vez de repetir a linha.
    const igual = itens.find((item) => item.produtoId === produto.id);
    if (igual) mudarItem(igual.chave, { quantidade: String((Number(igual.quantidade) || 0) + 1) });
    else aoMudar([...itens, doProduto(produto)]);
  };
  const trocar = (chave, produto) => {
    const antigo = itens.find((item) => item.chave === chave);
    aoMudar(itens.map((item) => (item.chave === chave ? { ...doProduto(produto), chave, quantidade: antigo.quantidade, precoUnitario: antigo.precoUnitario, descontoPercentual: antigo.descontoPercentual, precoDeOrigem: antigo.precoDeOrigem } : item)));
    setTrocando(null);
  };

  return (
    <section aria-label="Itens" className="rounded-lg border border-borda">
      <div className="flex items-center justify-between gap-3 border-b border-borda px-4 py-2.5">
        <h3 className="text-sm font-semibold">
          Itens <span className="font-normal text-suave tabular-nums">({itens.length})</span>
        </h3>
        {!bloqueado && (
          <div className="w-full max-w-sm">
            <BuscaDeProduto aoEscolher={adicionar} />
          </div>
        )}
      </div>
      {itens.length === 0 ? (
        <p className="flex items-center gap-2 px-4 py-6 text-sm text-suave">
          <Plus size={15} aria-hidden="true" /> Nenhum item ainda. Busque o produto pelo código ou pelo nome.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-fundo text-left text-xs font-medium text-suave">
              <tr>
                <th className="w-14 py-2 pl-4" aria-label="Foto" />
                <th className="px-2 py-2">Código</th>
                <th className="px-2 py-2">Descrição</th>
                <th className="px-2 py-2">Local</th>
                <th className="w-20 px-2 py-2 text-right">Qtd.</th>
                <th className="w-28 px-2 py-2 text-right">Valor unit.</th>
                <th className="w-20 px-2 py-2 text-right">Desc. %</th>
                <th className="w-28 px-2 py-2 text-right">Total</th>
                <th className="w-10 py-2 pr-4" aria-label="Remover" />
              </tr>
            </thead>
            <tbody className="divide-y divide-borda">
              {itens.map((item, indice) => {
                const semProduto = !item.produtoId || !item.existe;
                const precoDigitado = doTexto(item.precoUnitario) ?? 0;
                const mudouDeHoje = item.precoDeHoje !== null && item.precoDeHoje !== undefined && Math.abs(precoDigitado - item.precoDeHoje) >= 0.005;
                const poucoEstoque = item.estoque !== null && item.estoque !== undefined && Number(item.quantidade) > item.estoque;
                return (
                  <tr key={item.chave} className={erros[indice] ? "bg-red-50" : undefined}>
                    <td className="py-2 pl-4">{item.foto ? <FotoComLupa src={item.foto} alt={item.titulo} className="h-10 w-10" /> : <span className="block h-10 w-10 rounded border border-borda bg-fundo" />}</td>
                    <td className="px-2 py-2 whitespace-nowrap tabular-nums">
                      {item.produtoId && item.existe ? (
                        <a href={`/produtos/${item.produtoId}`} target="_blank" rel="noreferrer" className="text-acento hover:underline">
                          {item.sku}
                        </a>
                      ) : (
                        (item.sku ?? "—")
                      )}
                    </td>
                    <td className="max-w-0 px-2 py-2">
                      <span className="block truncate">{item.titulo}</span>
                      {semProduto && (
                        <span className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-amber-800">
                          {item.produtoId ? "Produto apagado do Rise." : "Sem produto do Rise."}
                          {!bloqueado && trocando !== item.chave && (
                            <button type="button" onClick={() => setTrocando(item.chave)} className="rounded border border-amber-300 bg-white px-1.5 py-0.5 font-semibold transition-colors hover:bg-amber-100">
                              Trocar item
                            </button>
                          )}
                        </span>
                      )}
                      {!semProduto && !item.noBling && <span className="mt-0.5 block text-xs text-amber-800">Sem cadastro no Bling.</span>}
                      {trocando === item.chave && (
                        <div className="mt-1.5 max-w-md">
                          <BuscaDeProduto aoEscolher={(produto) => trocar(item.chave, produto)} aoFechar={() => setTrocando(null)} rotulo="Produto do Rise para este item" />
                        </div>
                      )}
                      {erros[indice] && (
                        <span role="alert" className="mt-0.5 block text-xs text-red-700">
                          {erros[indice]}
                        </span>
                      )}
                    </td>
                    <td className="px-2 py-2 whitespace-nowrap text-suave">{item.localizacao ?? "—"}</td>
                    <td className="px-2 py-2">
                      <input
                        inputMode="numeric"
                        value={item.quantidade}
                        disabled={bloqueado}
                        onChange={(evento) => mudarItem(item.chave, { quantidade: soDigitos(evento.target.value, 5) })}
                        aria-label={`Quantidade de ${item.titulo}`}
                        title={poucoEstoque ? `Só ${item.estoque} em estoque` : item.estoque === null || item.estoque === undefined ? undefined : `${item.estoque} em estoque`}
                        className={`${CAMPO} ${poucoEstoque ? "border-amber-400 bg-amber-50" : ""}`}
                      />
                    </td>
                    <td className="px-2 py-2">
                      <input
                        inputMode="decimal"
                        value={item.precoUnitario}
                        disabled={bloqueado}
                        onChange={(evento) => mudarItem(item.chave, { precoUnitario: soDecimal(evento.target.value) })}
                        aria-label={`Valor unitário de ${item.titulo}`}
                        className={CAMPO}
                      />
                      {mudouDeHoje && !bloqueado && (
                        <button
                          type="button"
                          onClick={() => mudarItem(item.chave, { precoUnitario: precoEmTexto(item.precoDeHoje) })}
                          title="Usar o preço de hoje do produto"
                          className="mt-0.5 block w-full text-right text-xs text-acento tabular-nums hover:underline"
                        >
                          Hoje {moeda.format(item.precoDeHoje)}
                        </button>
                      )}
                    </td>
                    <td className="px-2 py-2">
                      <input
                        inputMode="decimal"
                        value={item.descontoPercentual}
                        disabled={bloqueado}
                        onChange={(evento) => mudarItem(item.chave, { descontoPercentual: soDecimal(evento.target.value).slice(0, 6) })}
                        aria-label={`Desconto em % de ${item.titulo}`}
                        className={CAMPO}
                      />
                    </td>
                    <td className="px-2 py-2 text-right font-medium whitespace-nowrap tabular-nums">{moeda.format(totalDoItem(itemParaSalvar(item)))}</td>
                    <td className="py-2 pr-4 text-right">
                      {!bloqueado && (
                        <button
                          type="button"
                          onClick={() => aoMudar(itens.filter((outro) => outro.chave !== item.chave))}
                          aria-label={`Remover ${item.titulo}`}
                          title="Remover item"
                          className="rounded p-1.5 text-suave transition-colors hover:bg-red-50 hover:text-red-600"
                        >
                          <Trash2 size={15} aria-hidden="true" />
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
    </section>
  );
}
