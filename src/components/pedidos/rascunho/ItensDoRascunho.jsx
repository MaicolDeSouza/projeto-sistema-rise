"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ImagePlus, Loader2, PackagePlus, Plus, Search, Trash2, X } from "lucide-react";

import { buscarProdutosDoRascunhoAcao, enviarFotoDoItemAcao } from "@/app/pedidos/rascunhos/acoes";
import SecaoDoAnuncio from "@/components/anuncios/ml/SecaoDoAnuncio";
import { moeda } from "@/components/pedidos/formato";
import { doTexto, paraTexto, soDecimal, soDigitos } from "@/components/propostas/formato";
import { ComSimbolo, espacoDoSimbolo, RealOuPercentual } from "@/components/propostas/PecasDosTotais";
import { dicaDaQuantidade } from "@/components/estoque/EstoqueVirtual";
import DicaRapida from "@/components/ui/DicaRapida";
import FotoComLupa from "@/components/ui/FotoComLupa";
import { totalDoItem } from "@/lib/pedidos/rascunho/regras";

/** O valor unitario na tela: sempre com os centavos (12,00), ate 4 casas quando o preco por peca de um kit as tem. */
export const precoEmTexto = (valor) => (Number(valor) || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 4, useGrouping: false });

let proximaChave = 0;
const chaveNova = () => `item-${++proximaChave}`;

/** O item do banco (numeros) como linha da tela: os campos digitaveis viram texto, com virgula. */
export function itemDaTela(item) {
  // Prazo e observacao do item (24/12/2026), como na proposta: sem prazo gravado, pronta entrega.
  const pronta = item.prontaEntrega !== false || !(Number(item.prazoDiasUteis) > 0);
  return { ...item, prontaEntrega: pronta, prazoDiasUteis: pronta ? "" : String(item.prazoDiasUteis), observacao: item.observacao ?? "", chave: chaveNova(), quantidade: String(item.quantidade ?? 1), precoUnitario: precoEmTexto(item.precoUnitario), descontoPercentual: paraTexto(item.descontoPercentual ?? 0, 2), descontoTipo: item.descontoTipo === "VALOR" ? "VALOR" : "PERCENTUAL", descontoValor: item.descontoTipo === "VALOR" ? precoEmTexto(item.descontoValor) : "" };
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
    // Desconto do item em R$ (24/12/2026): o valor sai da linha inteira; em % os dois campos novos ficam no padrao.
    descontoTipo: item.descontoTipo === "VALOR" ? "VALOR" : "PERCENTUAL",
    descontoValor: item.descontoTipo === "VALOR" ? (doTexto(item.descontoValor) ?? 0) : 0,
    precoDeOrigem: item.precoDeOrigem ?? null,
    ...(!item.produtoId && item.fotoDoItem ? { fotoDoItem: item.fotoDoItem } : {}),
    prontaEntrega: item.prontaEntrega !== false || !(Number(item.prazoDiasUteis) > 0),
    prazoDiasUteis: item.prontaEntrega === false ? Number(item.prazoDiasUteis) || 0 : 0,
    observacao: String(item.observacao ?? "").trim(),
  };
}

/** A linha que o "Adicionar item" acabou de criar e ainda nao tem produto nem nome: so existe na tela. */
const emBranco = (item) => !item.produtoId && !String(item.titulo ?? "").trim();

/** O que vai ao Salvar: a linha em branco fica de fora (senao o gravar sozinho acusaria "sem descricao" a cada tecla). */
export const itensParaSalvar = (itens) => itens.filter((item) => !emBranco(item)).map(itemParaSalvar);

const doProduto = (produto) => ({
  chave: chaveNova(),
  produtoId: produto.id,
  sku: produto.sku,
  titulo: produto.titulo,
  quantidade: "1",
  precoUnitario: precoEmTexto(produto.preco),
  descontoPercentual: "0",
  descontoTipo: "PERCENTUAL",
  descontoValor: "",
  precoDeOrigem: null,
  foto: produto.foto,
  localizacao: produto.localizacao,
  estoque: produto.estoque,
  aCaminho: produto.aCaminho ?? null,
  precoDeHoje: produto.preco,
  existe: true,
  noBling: produto.noBling,
  prontaEntrega: true,
  prazoDiasUteis: "",
  observacao: "",
});

const linhaNova = () => ({ chave: chaveNova(), produtoId: null, sku: null, titulo: "", quantidade: "1", precoUnitario: "0,00", descontoPercentual: "0", descontoTipo: "PERCENTUAL", descontoValor: "", precoDeOrigem: null, foto: null, fotoDoItem: null, localizacao: null, estoque: null, precoDeHoje: null, existe: false, noBling: false, prontaEntrega: true, prazoDiasUteis: "", observacao: "" });

// As mesmas caixas dos itens da proposta: o campo ocupa a celula inteira.
const CELULA =
  "w-full rounded border border-borda bg-superficie px-2 py-1.5 text-sm focus:border-acento focus:outline-none focus:ring-2 focus:ring-acento/20 disabled:bg-fundo disabled:text-suave";

/**
 * O campo Produto da linha, igual ao dos itens da proposta (pedido do dono em 23/12/2026): digita o codigo ou uma palavra
 * do nome e escolhe na lista. Na linha SEM produto o que se digita ja e o nome do item (item sem cadastro no Rise); na
 * linha com produto, digitar so busca, e a ultima opcao da lista troca o produto pelo texto digitado. A lista abre por
 * cima da pagina (fixa, no <body>): dentro da tabela ela ficaria cortada.
 */
function CampoDoProduto({ item, bloqueado, focar, aoEscolher, aoNomeLivre }) {
  const [editando, setEditando] = useState(false);
  const [texto, setTexto] = useState("");
  const [achados, setAchados] = useState(null);
  const [buscando, setBuscando] = useState(false);
  const [marcado, setMarcado] = useState(-1);
  const vez = useRef(0);
  const campoRef = useRef(null);
  const caixaRef = useRef(null);
  const listaRef = useRef(null);
  const idDaLista = useId();
  const comProduto = Boolean(item.produtoId) && item.existe;
  const atual = item.titulo ?? "";

  useEffect(() => {
    const termo = texto.trim();
    if (!editando || termo.length < 2) return undefined;
    const minha = ++vez.current;
    const relogio = setTimeout(async () => {
      setBuscando(true);
      const resposta = await buscarProdutosDoRascunhoAcao(termo);
      // So a resposta da ultima busca vale: a anterior pode chegar depois.
      if (minha !== vez.current) return;
      setAchados(resposta?.produtos ?? []);
      setMarcado(-1);
      setBuscando(false);
    }, 300);
    return () => clearTimeout(relogio);
  }, [texto, editando]);

  const valor = editando ? texto : atual;
  const termo = texto.trim();
  const aberta = editando && termo.length >= 2 && achados !== null && !buscando;
  const virarAvulso = comProduto && Boolean(termo) && termo !== atual;

  // A lista fica fixa na tela, colada embaixo do campo, e acompanha a rolagem (a mesma conta da proposta).
  useLayoutEffect(() => {
    if (!aberta) return undefined;
    function posicionar() {
      const lista = listaRef.current;
      const ancora = caixaRef.current;
      if (!lista || !ancora) return;
      const alvo = ancora.getBoundingClientRect();
      const largura = Math.max(alvo.width, 448);
      const esquerda = Math.min(alvo.left, document.documentElement.clientWidth - largura - 8);
      Object.assign(lista.style, { left: `${Math.max(8, esquerda)}px`, top: `${alvo.bottom + 4}px`, width: `${largura}px`, visibility: "visible" });
    }
    posicionar();
    window.addEventListener("scroll", posicionar, true);
    window.addEventListener("resize", posicionar);
    return () => {
      window.removeEventListener("scroll", posicionar, true);
      window.removeEventListener("resize", posicionar);
    };
  }, [aberta, achados]);

  function fechar() {
    vez.current++;
    setEditando(false);
    setAchados(null);
    setBuscando(false);
  }
  function escolher(produto) {
    aoEscolher(produto);
    fechar();
    campoRef.current?.blur();
  }
  function digitar(novo) {
    setTexto(novo);
    if (novo.trim().length < 2) setAchados(null);
    if (!comProduto) aoNomeLivre(novo);
  }
  function tecla(evento) {
    if (evento.key === "Enter") evento.preventDefault();
    if (!aberta) return;
    if (evento.key === "ArrowDown") {
      evento.preventDefault();
      setMarcado((i) => Math.min(i + 1, achados.length - 1));
    } else if (evento.key === "ArrowUp") {
      evento.preventDefault();
      setMarcado((i) => Math.max(i - 1, 0));
    } else if (evento.key === "Enter") {
      // Um achado so (o codigo digitado inteiro) entra direto no Enter.
      const alvo = achados[marcado] ?? (achados.length === 1 ? achados[0] : null);
      if (alvo) escolher(alvo);
    } else if (evento.key === "Escape") {
      evento.stopPropagation();
      fechar();
    }
  }

  return (
    <div ref={caixaRef} className="relative">
      <Search size={14} aria-hidden="true" className="pointer-events-none absolute top-2.5 left-2.5 text-suave" />
      <textarea
        ref={campoRef}
        rows={1}
        autoFocus={focar}
        value={valor}
        disabled={bloqueado}
        placeholder="Buscar no Rise pelo código ou nome"
        aria-label="Produto"
        role="combobox"
        aria-expanded={aberta}
        aria-controls={idDaLista}
        aria-autocomplete="list"
        onFocus={() => {
          setTexto(atual);
          setEditando(true);
        }}
        onBlur={fechar}
        onChange={(evento) => digitar(evento.target.value.replace(/[\r\n]+/g, " ").slice(0, 300))}
        onKeyDown={tecla}
        className={`${CELULA} field-sizing-content min-h-9 resize-none pl-7 font-medium`}
      />
      {buscando && <Loader2 size={14} aria-hidden="true" className="absolute top-2.5 right-2.5 animate-spin text-suave" />}
      {aberta &&
        createPortal(
          <ul ref={listaRef} id={idDaLista} role="listbox" style={{ position: "fixed", left: 0, top: 0, visibility: "hidden" }} className="z-50 max-h-80 overflow-y-auto rounded-md border border-borda bg-superficie py-1 shadow-lg">
            {achados.length === 0 && (
              <li className="px-3 py-2 text-sm text-suave">{comProduto ? "Nenhum produto no Rise com esse texto." : "Nenhum produto no Rise: o nome digitado fica como item sem cadastro."}</li>
            )}
            {achados.map((produto, indice) => (
              <li key={produto.id} role="option" aria-selected={indice === marcado}>
                <button
                  type="button"
                  onMouseDown={(evento) => evento.preventDefault()}
                  onClick={() => escolher(produto)}
                  className={`flex w-full items-center gap-3 px-3 py-1.5 text-left text-sm hover:bg-fundo ${indice === marcado ? "bg-fundo" : ""}`}
                >
                  {produto.foto ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={produto.foto} alt="" className="h-8 w-8 shrink-0 rounded object-contain outline outline-1 -outline-offset-1 outline-black/10" />
                  ) : (
                    <span className="h-8 w-8 shrink-0 rounded bg-fundo" />
                  )}
                  <span className="w-20 shrink-0 font-mono text-xs">{produto.sku}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{produto.titulo}</span>
                    {(produto.estoque !== null || !produto.noBling) && (
                      <span className="block text-xs text-suave tabular-nums">
                        {[produto.estoque === null ? null : `${produto.estoque} em estoque`, produto.noBling ? null : "sem cadastro no Bling"].filter(Boolean).join(" · ")}
                      </span>
                    )}
                  </span>
                  <span className="shrink-0 text-suave tabular-nums">{moeda.format(produto.preco)}</span>
                </button>
              </li>
            ))}
            {virarAvulso && (
              <li className="border-t border-borda">
                <button
                  type="button"
                  onMouseDown={(evento) => evento.preventDefault()}
                  onClick={() => {
                    aoNomeLivre(termo);
                    fechar();
                    campoRef.current?.blur();
                  }}
                  className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-suave hover:bg-fundo hover:text-texto"
                >
                  <PackagePlus size={15} aria-hidden="true" /> Usar “{termo}” como item sem cadastro
                </button>
              </li>
            )}
          </ul>,
          document.body,
        )}
    </div>
  );
}

/**
 * Os itens do rascunho de venda, no molde dos itens da proposta (pedido do dono em 23/12/2026: a mesma busca, a mesma
 * ordem de colunas e as colunas divididas por linhas): "Adicionar item" abre uma linha e o campo Produto busca no Rise.
 * O que nao tem cadastro entra pelo nome digitado e vai ao Bling como linha solta. Sempre em unidades do produto do Rise
 * (e o que o Bling baixa do estoque). `erros`: indice da linha que foi ao Salvar → frase.
 */
/**
 * Foto do item SEM cadastro (pedido do dono em 23/12/2026), no molde da proposta: clicar escolhe a imagem, que vai na
 * hora para a pasta do rascunho; o item guarda o nome no Salvar. Com foto, o "x" tira.
 */
function FotoDoItemLivre({ numero, item, bloqueado, aoMudar }) {
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState(null);
  async function enviar(arquivo) {
    if (!arquivo) return;
    setEnviando(true);
    setErro(null);
    const dados = new FormData();
    dados.set("numero", String(numero));
    dados.set("foto", arquivo);
    const resposta = await enviarFotoDoItemAcao(dados).catch(() => null);
    setEnviando(false);
    if (!resposta?.ok) return setErro(resposta?.erro ?? "Não foi possível enviar a foto.");
    aoMudar({ fotoDoItem: resposta.fotoDoItem, foto: resposta.foto });
  }
  if (bloqueado) return item.foto ? <FotoComLupa src={item.foto} alt={item.titulo} className="h-10 w-10" /> : <span className="block h-10 w-10 rounded border border-borda bg-fundo" />;
  return (
    <div className="relative h-10 w-10">
      <label
        className={`flex h-10 w-10 cursor-pointer items-center justify-center overflow-hidden rounded border border-dashed bg-fundo hover:border-acento hover:text-acento ${erro ? "border-rose-500 text-rose-600" : "border-borda text-suave"}`}
        title={erro ?? (item.foto ? "Trocar a foto" : "Enviar foto do item")}
      >
        {enviando ? (
          <Loader2 size={16} className="animate-spin" />
        ) : item.foto ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={item.foto} alt="" className="h-full w-full object-contain" />
        ) : (
          <ImagePlus size={16} />
        )}
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="sr-only"
          aria-label={`Foto de ${item.titulo || "item novo"}`}
          disabled={enviando}
          onChange={(e) => {
            enviar(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
      </label>
      {item.foto && !enviando && (
        <button
          type="button"
          onClick={() => aoMudar({ fotoDoItem: null, foto: null })}
          title="Tirar a foto"
          aria-label="Tirar a foto"
          className="absolute -top-1.5 -right-1.5 rounded-full border border-borda bg-superficie p-0.5 text-suave hover:text-rose-600"
        >
          <X size={10} />
        </button>
      )}
    </div>
  );
}

export default function ItensDoRascunho({ numero, itens, aoMudar, bloqueado, erros = {} }) {
  const [focar, setFocar] = useState(null);
  // A observacao aberta para digitar (pedido do dono em 24/12/2026: "Adicionar OBS" embaixo do nome, como na proposta).
  const [obsAberta, setObsAberta] = useState(null);

  const mudarItem = (chave, campos) => aoMudar(itens.map((item) => (item.chave === chave ? { ...item, ...campos } : item)));
  const adicionar = () => {
    const nova = linhaNova();
    setFocar(nova.chave);
    aoMudar([...itens, nova]);
  };
  const escolher = (chave, produto) => {
    const antigo = itens.find((item) => item.chave === chave);
    // O item que veio de um anuncio que o Rise nao conhecia guarda o preco que ja tinha; o resto entra com o de hoje.
    const guardaPreco = !antigo.produtoId && (doTexto(antigo.precoUnitario) ?? 0) > 0;
    aoMudar(
      itens.map((item) =>
        item.chave === chave
          ? { ...doProduto(produto), chave, quantidade: antigo.quantidade, prontaEntrega: antigo.prontaEntrega, prazoDiasUteis: antigo.prazoDiasUteis, observacao: antigo.observacao, ...(guardaPreco ? { precoUnitario: antigo.precoUnitario, descontoPercentual: antigo.descontoPercentual, descontoTipo: antigo.descontoTipo, descontoValor: antigo.descontoValor, precoDeOrigem: antigo.precoDeOrigem } : {}) }
          : item,
      ),
    );
  };
  // O nome digitado vira o item: sem produto, sem codigo, sem foto e sem estoque (o preco e a quantidade ficam).
  // A foto enviada para o item sem cadastro fica; a que vinha do produto trocado sai.
  const fotoLivre = (chave) => (itens.find((item) => item.chave === chave)?.fotoDoItem ? {} : { foto: null });
  const nomeLivre = (chave, texto) => mudarItem(chave, { produtoId: null, sku: null, titulo: texto, ...fotoLivre(chave), localizacao: null, estoque: null, aCaminho: null, precoDeHoje: null, existe: false, noBling: false, prontaEntrega: true, prazoDiasUteis: "", observacao: "" });

  const th = "border-l border-borda px-2 py-2 text-left font-medium first:border-l-0";
  const td = "border-l border-borda px-2 py-2.5 first:border-l-0";
  // O indice que o Salvar conhece: a linha em branco nao vai, entao nao conta.
  let enviados = 0;

  return (
    <SecaoDoAnuncio
      titulo={`Itens (${itens.length})`}
      ajuda="Digite o código ou uma palavra do nome para buscar no Rise. O que não tem cadastro entra com o nome digitado e vai ao Bling como linha solta, sem baixar estoque."
      acao={
        bloqueado ? null : (
          <button type="button" data-tour="adicionar-item" onClick={adicionar} className="inline-flex items-center gap-1 text-sm font-medium text-acento hover:underline">
            <Plus size={15} aria-hidden="true" /> Adicionar item
          </button>
        )
      }
    >
      {itens.length === 0 ? (
        <p className="py-6 text-center text-sm text-suave">Nenhum item ainda.</p>
      ) : (
        <div className="-m-4">
          {/* Sem rolagem lateral, como na proposta: table-fixed, colunas de largura fixa e o Produto com o resto. */}
          <table className="w-full table-fixed border-collapse text-sm">
            <colgroup>
              <col className="w-16" />
              <col />
              <col className="w-24" />
              <col className="w-20" />
              <col className="w-20" />
              <col className="w-28" />
              <col className="w-[72px]" />
              <col className="w-28" />
              <col className="w-36" />
              <col className="w-11" />
            </colgroup>
            <thead className="bg-[#f7f9fb] text-xs text-suave">
              <tr className="border-b border-borda">
                <th className={th}>Imagem</th>
                <th className={th}>Produto</th>
                <th className={th}>Código</th>
                <th className={th}>Local</th>
                <th className={th}>Qtd.</th>
                <th className={`${th} whitespace-nowrap`}>Preço</th>
                <th className={`${th} whitespace-nowrap`}>Desc.</th>
                <th className={th}>Total</th>
                <th className={th}>Prazo</th>
                <th className={th}>
                  <span className="sr-only">Remover</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {itens.map((item) => {
                const comProduto = Boolean(item.produtoId) && item.existe;
                const erro = emBranco(item) ? null : erros[enviados++];
                const precoDigitado = doTexto(item.precoUnitario) ?? 0;
                const mudouDeHoje = item.precoDeHoje !== null && item.precoDeHoje !== undefined && Math.abs(precoDigitado - item.precoDeHoje) >= 0.005;
                const poucoEstoque = item.estoque !== null && item.estoque !== undefined && Number(item.quantidade) > item.estoque;
                const nome = item.titulo || "item novo";
                const verObs = Boolean(item.observacao) || obsAberta === item.chave;
                return (
                  <tr key={item.chave} className={`border-b border-borda align-top last:border-b-0 ${erro ? "bg-red-50" : ""}`}>
                    <td className={td}>
                      {!item.produtoId && !emBranco(item) ? (
                        <FotoDoItemLivre numero={numero} item={item} bloqueado={bloqueado} aoMudar={(campos) => mudarItem(item.chave, campos)} />
                      ) : item.foto ? (
                        <FotoComLupa src={item.foto} alt={item.titulo} className="h-10 w-10" />
                      ) : (
                        <span className="block h-10 w-10 rounded border border-borda bg-fundo" />
                      )}
                    </td>
                    <td className={td}>
                      <CampoDoProduto
                        item={item}
                        bloqueado={bloqueado}
                        focar={focar === item.chave}
                        aoEscolher={(produto) => escolher(item.chave, produto)}
                        aoNomeLivre={(texto) => nomeLivre(item.chave, texto)}
                      />
                      {!comProduto && !emBranco(item) && <span className="mt-1 block text-xs text-suave">{item.produtoId ? "Produto apagado do Rise: vai como item sem cadastro." : "Item sem cadastro no Rise."}</span>}
                      {comProduto && !item.noBling && <span className="mt-1 block text-xs text-amber-800">Sem cadastro no Bling.</span>}
                      {erro && (
                        <span role="alert" className="mt-1 block text-xs text-red-700">
                          {erro}
                        </span>
                      )}
                      {/* Observacao do item (pedido do dono em 24/12/2026): so no Rise; sai na venda, no PDF e no link. */}
                      {verObs && (
                        <textarea
                          rows={2}
                          maxLength={500}
                          value={item.observacao}
                          disabled={bloqueado}
                          autoFocus={obsAberta === item.chave}
                          placeholder="Observação deste item (aparece no PDF e no link, não vai ao Bling)"
                          onChange={(evento) => mudarItem(item.chave, { observacao: evento.target.value })}
                          onBlur={() => setObsAberta(null)}
                          aria-label={`Observação de ${nome}`}
                          className={`${CELULA} mt-1.5 resize-y bg-amber-50/60 text-xs`}
                        />
                      )}
                      {!bloqueado && !verObs && !emBranco(item) && (
                        <button type="button" onClick={() => setObsAberta(item.chave)} title="Observação deste item: fica só no Rise e sai no PDF e no link" className="mt-1 block text-xs font-medium text-acento hover:underline">
                          + Adicionar Observações
                        </button>
                      )}
                    </td>
                    <td className={`${td} pt-4 font-mono text-xs break-all`}>
                      {comProduto ? (
                        <a href={`/produtos/${item.produtoId}`} target="_blank" rel="noreferrer" className="text-acento hover:underline">
                          {item.sku}
                        </a>
                      ) : (
                        (item.sku ?? "—")
                      )}
                    </td>
                    <td className={`${td} pt-4 text-suave`}>{item.localizacao ?? "—"}</td>
                    <td className={td}>
                      {/* O estoque e as compras a caminho, como na lista de Produtos (pedido do dono em 27/12/2026). */}
                      <DicaRapida noCampo className="block" conteudo={dicaDaQuantidade({ estoque: item.estoque, quantidade: item.quantidade, virtual: item.aCaminho })}>
                        <input
                          inputMode="numeric"
                          value={item.quantidade}
                          disabled={bloqueado}
                          onChange={(evento) => mudarItem(item.chave, { quantidade: soDigitos(evento.target.value, 5) })}
                          aria-label={`Quantidade de ${nome}`}
                          className={`${CELULA} tabular-nums ${poucoEstoque ? "border-rose-500 bg-rose-50 font-semibold text-rose-700" : ""}`}
                        />
                      </DicaRapida>
                    </td>
                    <td className={td}>
                      <input
                        inputMode="decimal"
                        value={item.precoUnitario}
                        disabled={bloqueado}
                        onChange={(evento) => mudarItem(item.chave, { precoUnitario: soDecimal(evento.target.value) })}
                        aria-label={`Preço de ${nome}`}
                        className={`${CELULA} tabular-nums`}
                      />
                      {mudouDeHoje && !bloqueado && (
                        <button
                          type="button"
                          onClick={() => mudarItem(item.chave, { precoUnitario: precoEmTexto(item.precoDeHoje) })}
                          title="Usar o preço de hoje do produto"
                          className="mt-1 block text-xs text-acento tabular-nums hover:underline"
                        >
                          Hoje {moeda.format(item.precoDeHoje)}
                        </button>
                      )}
                    </td>
                    <td className={td}>
                      {/* R$ ou % (pedido do dono em 24/12/2026, como a Entrada do Pagamento): em R$ o valor sai da linha
                          inteira. Trocar o tipo comeca o campo vazio. */}
                      <ComSimbolo tipo={item.descontoTipo === "VALOR" ? "VALOR" : "PERCENTUAL"}>
                      <input
                        inputMode="decimal"
                        value={item.descontoTipo === "VALOR" ? item.descontoValor : item.descontoPercentual}
                        disabled={bloqueado}
                        placeholder={item.descontoTipo === "VALOR" ? "0,00" : "0"}
                        onChange={(evento) => mudarItem(item.chave, item.descontoTipo === "VALOR" ? { descontoValor: soDecimal(evento.target.value).slice(0, 12) } : { descontoPercentual: soDecimal(evento.target.value).slice(0, 6) })}
                        aria-label={`Desconto em ${item.descontoTipo === "VALOR" ? "R$" : "%"} de ${nome}`}
                        className={`${CELULA} ${espacoDoSimbolo(item.descontoTipo === "VALOR" ? "VALOR" : "PERCENTUAL")} tabular-nums`}
                      />
                      </ComSimbolo>
                      <RealOuPercentual
                        className="mt-1"
                        tipo={item.descontoTipo === "VALOR" ? "VALOR" : "PERCENTUAL"}
                        editar={!bloqueado}
                        rotulo={`Desconto de ${nome} em`}
                        aoMudar={(tipo) => mudarItem(item.chave, { descontoTipo: tipo, descontoValor: "", descontoPercentual: "0" })}
                      />
                    </td>
                    <td className={`${td} pt-4 font-medium whitespace-nowrap tabular-nums`}>{moeda.format(totalDoItem(itemParaSalvar(item)))}</td>
                    <td className={td}>
                      {/* Prazo por item, como na proposta: pronta entrega ou N dias CORRIDOS (pedido do dono em 24/12/2026:
                          "todos os dias do prazo devem ser sempre dias corridos"; a coluna do banco guarda o nome antigo). */}
                      <select
                        value={item.prontaEntrega === false ? "dias" : "pronta"}
                        disabled={bloqueado}
                        onChange={(evento) => mudarItem(item.chave, evento.target.value === "dias" ? { prontaEntrega: false, prazoDiasUteis: item.prazoDiasUteis || "5" } : { prontaEntrega: true, prazoDiasUteis: "" })}
                        aria-label={`Prazo de ${nome}`}
                        className={`${CELULA} px-1 text-xs`}
                      >
                        <option value="pronta">Pronta entrega</option>
                        <option value="dias">Dias corridos</option>
                      </select>
                      {item.prontaEntrega === false && (
                        <input
                          inputMode="numeric"
                          value={item.prazoDiasUteis}
                          disabled={bloqueado}
                          onChange={(evento) => mudarItem(item.chave, { prazoDiasUteis: soDigitos(evento.target.value, 3) })}
                          aria-label={`Dias corridos de ${nome}`}
                          className={`${CELULA} mt-1 tabular-nums`}
                        />
                      )}
                    </td>
                    <td className={`${td} px-1 text-center`}>
                      {!bloqueado && (
                        <button
                          type="button"
                          onClick={() => aoMudar(itens.filter((outro) => outro.chave !== item.chave))}
                          aria-label={`Remover ${nome}`}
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
    </SecaoDoAnuncio>
  );
}
