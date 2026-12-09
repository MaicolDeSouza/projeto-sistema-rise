"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Check, Copy, ImageOff, Plus, Search, Trash2 } from "lucide-react";

import FotoComLupa from "@/components/ui/FotoComLupa";
import BolhaDeAjuda from "@/components/ui/BolhaDeAjuda";
import { emDinheiro, formatoDeMoeda } from "@/lib/dinheiro";
import { volumesDosItens } from "@/lib/importacao/automaticos";
import {
  ALIQUOTAS,
  aliquotaEmTexto,
  avisoDaTabela,
  digitarAliquota,
  emTexto,
  itemEmBranco,
  itemParaFormulario,
  origemDasAliquotas,
  pesoDigitado,
  resolverAliquota,
  usarTabelaAtual,
} from "@/lib/importacao/formulario";
import { formatarNcm, lerNumeroBrasileiro } from "@/lib/importacao/numeros";
import JanelaBuscaNaLista from "./JanelaBuscaNaLista";

const dolar2 = formatoDeMoeda({ currency: "USD" });
const quilos = (n) => `${n.toLocaleString("pt-BR", { maximumFractionDigits: 2 })} kg`;
const metros = (n) => n.toLocaleString("pt-BR", { minimumFractionDigits: 4, maximumFractionDigits: 4 });

const celula = "w-full rounded border border-borda bg-fundo px-1 py-1 text-sm outline-none focus:border-acento disabled:opacity-60";
// Ambar escuro (Opcao 1 do dono): o valor digitado a mao, diferente do que veio do sistema.
const DIGITADO = "!text-amber-700 font-medium";
const MENSAGEM_SEM_NCM = "NCM sem alíquotas na tabela: as alíquotas contam como 0%. Cadastre o NCM em Alíquotas por NCM.";

/** O NCM inteiro com o botao de copiar (copia com os pontos; o icone vira um check verde por 1,5 s). */
function CelulaNcm({ item, semAliquota, mudarItem }) {
  const [copiado, setCopiado] = useState(false);
  const ncm = formatarNcm(item.ncm);
  async function copiar() {
    try {
      await navigator.clipboard.writeText(ncm);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 1500);
    } catch {
      setCopiado(false);
    }
  }
  return (
    <div className="flex items-center gap-0.5">
      <input
        value={item.ncm}
        onChange={(e) => mudarItem(item.chave, { ncm: e.target.value })}
        aria-label="NCM"
        placeholder="0000.00.00"
        title={semAliquota ? (item.ncm.trim() ? "Sem alíquota na tabela de NCM" : "Sem NCM: o custo está sem impostos") : undefined}
        className={`${celula} tabular-nums ${semAliquota ? "!border-amber-400 bg-amber-50" : ""}`}
      />
      <button
        type="button"
        onClick={copiar}
        disabled={!item.ncm.trim()}
        aria-label="Copiar o NCM"
        title={copiado ? "Copiado" : "Copiar o NCM"}
        className={`shrink-0 rounded p-0.5 hover:bg-fundo disabled:invisible ${copiado ? "text-emerald-600" : "text-suave hover:text-texto"}`}
      >
        {copiado ? <Check size={13} /> : <Copy size={13} />}
      </button>
    </div>
  );
}

/** A foto do item (a do Rise, ou a da lista do fornecedor), com o lugar vazio quando nao ha. */
export function FotoDoItem({ url, alt, tamanho = "h-9 w-9" }) {
  if (!url) {
    return (
      <span className={`flex shrink-0 items-center justify-center rounded border border-borda bg-fundo text-suave ${tamanho}`} aria-hidden="true">
        <ImageOff size={13} />
      </span>
    );
  }
  return <FotoComLupa src={url} alt={alt} className={tamanho} />;
}

/** "NOME NO RISE · código" embaixo do nome do fornecedor, numa linha; o codigo abre o produto numa aba nova. */
export function NomeNoRise({ info, produtoId }) {
  if (!produtoId || !info?.sku) return null;
  return (
    <span className="mt-0.5 flex min-w-0 items-center gap-1 text-xs text-suave">
      <span className="truncate" title={`${info.nome} · ${info.sku}`}>
        {info.nome}
      </span>
      <span aria-hidden="true">·</span>
      <Link href={`/produtos/${produtoId}`} target="_blank" rel="noreferrer" className="shrink-0 tabular-nums hover:text-acento hover:underline">
        {info.sku}
      </Link>
    </span>
  );
}

/**
 * A aba Itens: uma linha por mercadoria. As alíquotas mostram de onde vêm pela cor: tabela de NCM = normal, digitada à
 * mão = âmbar, NCM que a tabela não tem = vermelho. Peso e volume: preto quando vêm do sistema, âmbar quando digitados.
 */
export default function AbaItens({ f, mudar, tabela, taxa, itensConta, fornecedorId, infoDoItem, aoTrazerInfo, estudoId, alterado }) {
  const [buscando, setBuscando] = useState(false);
  // A linha nova a focar depois que ela aparece na tela (ref, e nao estado: o efeito so le e limpa).
  const focar = useRef(null);

  const mudarItem = (chave, parcial) => mudar((atual) => ({ itens: atual.itens.map((i) => (i.chave === chave ? { ...i, ...parcial } : i)) }));
  const mudarAliquota = (item, campo, texto) => mudar((atual) => ({ itens: atual.itens.map((i) => (i.chave === item.chave ? digitarAliquota(i, campo, texto) : i)) }));
  // So ao sair do campo o vazio e o valor igual ao da tabela voltam a "herdar" (resolver no meio da digitacao comia o texto).
  const soltarAliquota = (item, campo) => mudar((atual) => ({ itens: atual.itens.map((i) => (i.chave === item.chave ? resolverAliquota(i, campo, tabela) : i)) }));
  // "Usar tabela atual": o item volta a herdar a tabela de hoje (mudar() marca o formulario como alterado).
  const usarTabela = (item) => mudar((atual) => ({ itens: atual.itens.map((i) => (i.chave === item.chave ? usarTabelaAtual(i) : i)) }));
  const remover = (chave) => mudar((atual) => ({ itens: atual.itens.filter((i) => i.chave !== chave) }));
  const acrescentar = (novos) => mudar((atual) => ({ itens: [...atual.itens, ...novos] }));

  // "Adicionar linha" numa lista grande: rola ate a linha nova (no meio da tela) e poe o cursor na descricao.
  useEffect(() => {
    if (!focar.current) return;
    const campo = document.querySelector(`[data-item="${focar.current}"] input[aria-label="Descrição"]`);
    if (!campo) return;
    focar.current = null;
    campo.closest("tr")?.scrollIntoView({ behavior: "smooth", block: "center" });
    campo.focus({ preventScroll: true });
  }, [f.itens]);

  function adicionarLinha() {
    const nova = itemEmBranco();
    acrescentar([nova]);
    focar.current = nova.chave;
  }

  // Volume digitado igual ao automatico volta a ser automatico ao sair do campo.
  const volumes = volumesDosItens(itensConta.map((i, n) => ({ ...i, volumeM3: null, volumeSistemaM3: f.itens[n]?.volumeSistemaM3 ?? null })));
  const volumesDaTela = volumesDosItens(itensConta);
  function soltarVolume(item, n) {
    const v = lerNumeroBrasileiro(item.volume);
    const auto = volumes[n]?.valor;
    if (item.volume.trim() === "" || (v !== null && auto !== null && auto !== undefined && Math.abs(v - auto) < 5e-5)) mudarItem(item.chave, { volume: "" });
  }
  function soltarPeso(item) {
    // Digitado igual ao do sistema: normaliza o texto (o ambar some pela comparacao, nao pelo texto).
    if (!pesoDigitado(item) && item.pesoSistemaKg !== null && item.pesoKg.trim() !== "") mudarItem(item.chave, { pesoKg: emTexto(item.pesoSistemaKg) });
  }

  const total = f.itens.reduce((s, i) => s + (lerNumeroBrasileiro(i.quantidade) ?? 0) * (lerNumeroBrasileiro(i.precoUsd) ?? 0), 0);
  const pesos = f.itens.map((i) => {
    const peso = lerNumeroBrasileiro(i.pesoKg);
    return peso === null ? null : peso * (lerNumeroBrasileiro(i.quantidade) ?? 0);
  });
  const quilosTotal = pesos.reduce((s, p) => s + (p ?? 0), 0);
  const semPeso = pesos.filter((p) => p === null).length;
  const volumeTotal = volumesDaTela.reduce((s, v) => s + (v.valor ?? 0), 0);
  const estimados = volumesDaTela.filter((v) => v.origem === "ESTIMADO").length;
  const semVolume = volumesDaTela.filter((v) => v.valor === null).length;

  // NCMs que faltam na tabela (com NCM digitado): "Cadastrar NCMs que faltam".
  const faltam = [...new Set(f.itens.filter((i) => i.ncm.trim() && origemDasAliquotas(i, tabela) === "SEM_NCM").map((i) => formatarNcm(i.ncm)))];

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
        <button type="button" onClick={adicionarLinha} className="inline-flex items-center gap-1.5 rounded-md border border-borda px-3 py-1.5 text-sm hover:bg-fundo">
          <Plus size={15} aria-hidden="true" /> Adicionar linha
        </button>
        {faltam.length > 0 && <BotaoCadastrarNcms faltam={faltam} estudoId={estudoId} alterado={alterado} className="ml-auto" />}
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[1000px] table-fixed border-collapse text-sm">
          <colgroup>
            <col className="w-[26px]" />
            <col className="w-[42px]" />
            <col />
            <col className="w-[108px]" />
            <col className="w-[42px]" />
            <col className="w-[66px]" />
            <col className="w-[76px]" />
            <col className="w-[58px]" />
            <col className="w-[66px]" />
            {ALIQUOTAS.map(([campo]) => (
              <col key={campo} className="w-[42px]" />
            ))}
            <col className="w-[26px]" />
            <col className="w-[44px]" />
            <col className="w-[26px]" />
          </colgroup>
          <thead>
            <tr className="border-b border-borda text-left text-[11px] uppercase text-suave">
              <th className="px-1 py-2 text-right font-medium">#</th>
              <th className="px-1 py-2 font-medium">
                <span className="sr-only">Foto</span>
              </th>
              <th className="px-1 py-2 font-medium">Descrição</th>
              <th className="px-1 py-2 font-medium">NCM</th>
              <th className="px-1 py-2 text-right font-medium">Qtd</th>
              <th className="px-1 py-2 text-right font-medium">US$ un.</th>
              <th className="px-1 py-2 text-right font-medium">Total</th>
              <th className="px-1 py-2 text-right font-medium" title="Peso unitário em kg">
                Peso kg
              </th>
              <th className="px-1 py-2 text-right font-medium">
                <span className="inline-flex items-center gap-0.5">
                  m³
                  <BolhaDeAjuda
                    variante="inline"
                    texto={
                      <>
                        <span className="block">Volume da linha: quantidade × altura × largura × comprimento do cadastro.</span>
                        <span className="block">Cinza com &quot;~&quot;: sem medidas no cadastro, estimado pelo peso.</span>
                        <span className="block">Âmbar: digitado. Nunca muda o cadastro do produto.</span>
                      </>
                    }
                  />
                </span>
              </th>
              {ALIQUOTAS.map(([campo, rotulo]) => (
                <th key={campo} className="px-1 py-2 text-right font-medium" title={`${rotulo} em %`}>
                  {rotulo}
                </th>
              ))}
              <th className="px-1 py-2 text-center font-medium">ST</th>
              <th className="px-1 py-2 text-right font-medium" title="MVA em %">
                MVA
              </th>
              <th />
            </tr>
          </thead>
          <tbody>
            {f.itens.length === 0 && (
              <tr>
                <td colSpan={17} className="px-1 py-6 text-center text-suave">
                  Nenhum item ainda.
                </td>
              </tr>
            )}
            {f.itens.map((item, n) => {
              const origem = origemDasAliquotas(item, tabela);
              const avisoTabela = avisoDaTabela(item);
              const totalDoItem = (lerNumeroBrasileiro(item.quantidade) ?? 0) * (lerNumeroBrasileiro(item.precoUsd) ?? 0);
              // Preço 0 num item com descrição: no estudo do pedido é o item sem preço (a linha nova em branco não acende).
              const semPreco = item.descricao.trim() !== "" && (lerNumeroBrasileiro(item.precoUsd) ?? 0) === 0;
              const info = infoDoItem(item);
              const digitado = pesoDigitado(item);
              const volume = volumesDaTela[n] ?? { valor: null, origem: null };
              const volumeDigitado = item.volume.trim() !== "";
              return (
                <tr key={item.chave} data-item={item.chave} className="border-b border-borda/60 align-top">
                  <td className="px-1 py-2 text-right text-xs text-suave tabular-nums">{n + 1}</td>
                  <td className="px-1 py-1">
                    <FotoDoItem url={info?.fotoUrl} alt={item.descricao} />
                  </td>
                  <td className="px-1 py-1">
                    <input value={item.descricao} onChange={(e) => mudarItem(item.chave, { descricao: e.target.value })} aria-label="Descrição" title={item.descricao} className={`${celula} truncate`} />
                    <NomeNoRise info={info} produtoId={item.produtoId} />
                  </td>
                  <td className="px-1 py-1">
                    <CelulaNcm item={item} semAliquota={origem === "SEM_NCM"} mudarItem={mudarItem} />
                  </td>
                  <td className="px-1 py-1">
                    <input value={item.quantidade} onChange={(e) => mudarItem(item.chave, { quantidade: e.target.value })} aria-label="Quantidade" inputMode="numeric" className={`${celula} text-right tabular-nums`} />
                  </td>
                  <td className="px-1 py-1" title={semPreco ? "Sem preço no pedido" : undefined}>
                    <input value={item.precoUsd} onChange={(e) => mudarItem(item.chave, { precoUsd: e.target.value })} aria-label="Preço unitário em dólar" inputMode="decimal" className={`${celula} text-right tabular-nums${semPreco ? " !border-amber-500 bg-amber-50" : ""}`} />
                  </td>
                  <td className="whitespace-nowrap px-1 py-2 text-right tabular-nums">{dolar2.format(totalDoItem)}</td>
                  <td className="px-1 py-1">
                    <input
                      value={item.pesoKg}
                      onChange={(e) => mudarItem(item.chave, { pesoKg: e.target.value })}
                      onBlur={() => soltarPeso(item)}
                      aria-label="Peso unitário em kg"
                      inputMode="decimal"
                      title={
                        item.pesoSistemaKg !== null
                          ? `Peso do sistema${item.pesoEmbalado ? ", com embalagem (fica fora do % de embalagem)" : ""}: ${emTexto(item.pesoSistemaKg)} kg`
                          : digitado
                            ? "Peso digitado (o sistema não tem peso para este item)"
                            : undefined
                      }
                      className={`${celula} text-right tabular-nums ${digitado ? DIGITADO : ""}`}
                    />
                  </td>
                  <td className="px-1 py-1">
                    <input
                      value={volumeDigitado ? item.volume : volume.valor === null ? "" : `${volume.origem === "ESTIMADO" ? "~" : ""}${metros(volume.valor)}`}
                      onFocus={() => {
                        // Ao entrar no campo, o automatico vira texto editavel (sem o "~"); sem mexer, sai igual.
                        if (!volumeDigitado && volume.valor !== null) mudarItem(item.chave, { volume: emTexto(Math.round(volume.valor * 1e4) / 1e4, 4) });
                      }}
                      onChange={(e) => mudarItem(item.chave, { volume: e.target.value })}
                      onBlur={() => soltarVolume(item, n)}
                      aria-label="Volume da linha em m³"
                      inputMode="decimal"
                      title={
                        volumeDigitado
                          ? "Volume digitado"
                          : volume.origem === "ESTIMADO"
                            ? "Sem medidas no cadastro: estimado pelo peso"
                            : volume.origem === "CADASTRO"
                              ? volume.embalado
                                ? "Quantidade × medidas com embalagem do cadastro (fica fora do % de acomodação)"
                                : "Quantidade × medidas do cadastro"
                              : "Sem medidas nem peso para estimar"
                      }
                      className={`${celula} text-right tabular-nums ${volumeDigitado ? DIGITADO : volume.origem === "ESTIMADO" ? "text-suave" : ""}`}
                    />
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
              <td colSpan={6} className="px-1 py-2 text-right">
                Total
              </td>
              <td className="whitespace-nowrap px-1 py-2 text-right tabular-nums">{dolar2.format(total)}</td>
              <td className="whitespace-nowrap px-1 py-2 text-right tabular-nums" title={semPeso ? `${semPeso} item(ns) sem peso` : undefined}>
                {quilos(quilosTotal)}
              </td>
              <td
                className="whitespace-nowrap px-1 py-2 text-right tabular-nums"
                title={[estimados ? `${estimados} estimado(s) pelo peso` : null, semVolume ? `${semVolume} sem volume` : null].filter(Boolean).join(" · ") || undefined}
              >
                {metros(volumeTotal)}
              </td>
              <td colSpan={5} className="whitespace-nowrap px-1 py-2 text-right tabular-nums">
                <span className="inline-flex items-center gap-1">
                  {emDinheiro(total * taxa)}
                  <BolhaDeAjuda variante="inline" texto={`Total em dólar × cotação de R$${emTexto(taxa, 4)}.`} />
                </span>
              </td>
              <td colSpan={3} />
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
          aoAdicionar={(achados, rise) => {
            aoTrazerInfo(Object.fromEntries(Object.entries(rise ?? {}).map(([produtoId, dados]) => [`produto:${produtoId}`, dados])));
            acrescentar(
              achados.map((a) => ({
                ...itemParaFormulario({
                  id: null,
                  descricao: a.nome,
                  nomeNoFornecedor: a.nome,
                  produtoId: a.produtoId ?? null,
                  produtoColetadoId: a.produtoColetadoId,
                  ncm: a.ncm,
                  quantidade: 1,
                  precoUsd: a.precoUsd === null ? null : Math.round(a.precoUsd * 1e4) / 1e4,
                  pesoKg: a.pesoKg ?? null,
                  pesoSistemaKg: a.pesoKg ?? null,
                  volumeSistemaM3: a.volumeSistemaM3 ?? null,
                  pesoEmbalado: Boolean(a.pesoEmbalado),
                  volumeEmbalado: Boolean(a.volumeEmbalado),
                  origemAliquotas: "TABELA",
                }),
                // A foto da lista, para o item sem vinculo (o com vinculo usa a do Rise). So tela: nao vai ao Salvar.
                fotoUrl: a.fotoUrl ?? null,
              })),
            );
            setBuscando(false);
          }}
        />
      )}
    </div>
  );
}

/**
 * "Cadastrar NCMs que faltam": abre a tabela de NCM com os NCMs do estudo ja preenchidos, um por vez; ao voltar, o estudo
 * le a tabela de novo. Com alteracao nao salva, pede para salvar antes (sair da tela perderia o que foi digitado).
 */
export function BotaoCadastrarNcms({ faltam, estudoId, alterado, className = "" }) {
  const href = `/compras/importacao/ncm?faltam=${encodeURIComponent(faltam.join(","))}&volta=${encodeURIComponent(`/compras/importacao/${estudoId}`)}`;
  const rotulo = faltam.length === 1 ? "Cadastrar o NCM que falta" : `Cadastrar ${faltam.length} NCMs que faltam`;
  if (alterado) {
    return (
      <button type="button" disabled title="Salve o estudo antes de sair para a tabela de NCM." className={`rounded-md border border-amber-300 px-3 py-1.5 text-sm text-amber-800 opacity-60 ${className}`}>
        {rotulo}
      </button>
    );
  }
  return (
    <Link href={href} className={`rounded-md border border-amber-300 bg-amber-50 px-3 py-1.5 text-sm font-medium text-amber-800 hover:bg-amber-100 ${className}`}>
      {rotulo}
    </Link>
  );
}
