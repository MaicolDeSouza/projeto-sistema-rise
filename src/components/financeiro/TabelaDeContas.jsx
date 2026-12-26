"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ChevronDown, ChevronRight, Paperclip } from "lucide-react";

import CabecalhoOrdenavel, { parametrosDaOrdenacao } from "@/components/ui/CabecalhoOrdenavel";
import { emDinheiro } from "@/lib/dinheiro";
import { situacaoDaConta } from "@/lib/financeiro/regras";
import { dataBR } from "@/lib/propostas/regras";

import AvisoDaConta from "./AvisoDaConta";
import SituacaoDaConta from "./SituacaoDaConta";
import { podeSerRecebida } from "./formato";

// Larguras fixas: a lista nao muda de lugar a cada filtro. Cliente e descricao dividem o que sobra.
const COLUNAS = [
  { campo: "vencimento", rotulo: "Vencimento", largura: "7.25rem" },
  { campo: "cliente", rotulo: "Cliente" },
  { campo: "descricao", rotulo: "Venda / Descrição" },
  { campo: "parcela", rotulo: "Parcela", largura: "6.25rem" },
  { campo: "valor", rotulo: "Valor", largura: "6.25rem" },
  { campo: "falta", rotulo: "Falta", largura: "6.5rem" },
  { campo: "situacao", rotulo: "Situação", largura: "11.5rem" },
];

const FOCO = "rounded focus-visible:outline-2 focus-visible:outline-acento";
const LONGE = 180;

/**
 * "18/12 (7 d)" na atrasada: os dias ja dizem o ano, e com ele o texto passaria da coluna. Nas outras o ano aparece so quando
 * esta longe ("02/01" em dezembro e o mes que vem). E o botao que abre a conta pelo teclado; com o mouse, a linha inteira abre.
 */
function Vencimento({ conta, hoje, aoAbrir }) {
  const { chave, dias } = situacaoDaConta(conta, hoje);
  const inteira = dataBR(conta.vencimento);
  const atrasada = chave === "ATRASADA";
  return (
    <button
      type="button"
      onClick={aoAbrir}
      title={inteira}
      aria-label={`Abrir a conta ${conta.codigo}, vencimento ${inteira}`}
      className={`whitespace-nowrap cursor-pointer tabular-nums ${FOCO} ${atrasada ? "font-medium text-red-700" : ""}`}
    >
      {!atrasada && Math.abs(dias) > LONGE ? inteira : inteira.slice(0, 5)}
      {atrasada && ` (${dias} d)`}
    </button>
  );
}

const CAIXA = "block h-4 w-4 cursor-pointer accent-acento";

/** Marca ou desmarca tudo o que da para receber nesta pagina. */
function MarcarTodas({ todas, marcadas, aoMarcar }) {
  const algumas = marcadas.length > 0 && marcadas.length < todas.length;
  return (
    <input
      type="checkbox"
      aria-label="Marcar todas as contas desta página"
      checked={marcadas.length === todas.length}
      ref={(caixa) => {
        if (caixa) caixa.indeterminate = algumas;
      }}
      onChange={() => aoMarcar(marcadas.length === todas.length ? [] : todas)}
      className={CAIXA}
    />
  );
}

/** O quadradinho da conta, ou o da venda: marca de uma vez todas as parcelas em aberto dela. O alvo e a celula inteira. */
function Marcar({ ids, marcadas, aoMarcar, rotulo }) {
  const quantas = ids.filter((id) => marcadas.includes(id)).length;
  const cheia = quantas === ids.length;
  return (
    <label className="flex cursor-pointer py-3 pl-3">
      <input
        type="checkbox"
        aria-label={rotulo}
        checked={cheia}
        ref={(caixa) => {
          if (caixa) caixa.indeterminate = quantas > 0 && !cheia;
        }}
        onChange={() => aoMarcar(cheia ? marcadas.filter((id) => !ids.includes(id)) : [...new Set([...marcadas, ...ids])])}
        className={CAIXA}
      />
    </label>
  );
}

const emReais = (contas, campo) => contas.reduce((soma, conta) => soma + Math.round(conta[campo] * 100), 0) / 100;

/**
 * A lista de contas (spec, secao 7). O operador ve primeiro o que esta atrasado e o que vence hoje: a cor fica so no vencimento
 * e na situacao deles. Todas as colunas ordenam no banco; `ordenar`/`direcao` sao os que valem, com ou sem eles na URL.
 *
 * A venda parcelada e uma linha so, fechada (pedido do dono em 26/12/2026): a setinha abre as parcelas; o resto da linha abre a
 * conta da proxima em aberto. O nome do cliente nao e link, para nao parecer que abre o cadastro: ele esta dentro da conta.
 *
 * O quadradinho e o Receber so existem para quem recebe, e quando ha o que receber na pagina.
 */
export default function TabelaDeContas({ linhas, hoje, ordenar, direcao, acesso, marcadas, aoMarcar, aoAbrir, aoReceber }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [abertas, setAbertas] = useState([]);

  function trocarOrdem(campo) {
    const texto = parametrosDaOrdenacao(searchParams, campo, ordenar, direcao).toString();
    router.push(texto ? `${pathname}?${texto}` : pathname, { scroll: false });
  }

  const idsParaReceber = (contas) => (acesso.receber ? contas.filter(podeSerRecebida).map(({ id }) => id) : []);
  const recebiveis = idsParaReceber(linhas.flatMap(({ conta, parcelas }) => parcelas ?? [conta]));
  const recebe = recebiveis.length > 0;
  const temParceladas = linhas.some(({ parcelas }) => parcelas);

  // O clique num link, botao ou quadradinho e dele; e quem arrasta para copiar um texto nao quer a janela.
  function clicarNaLinha(evento, id) {
    if (evento.target.closest("a, button, input, label") || window.getSelection()?.toString()) return;
    aoAbrir(id);
  }

  const alternar = (pedidoId) => setAbertas((atual) => (atual.includes(pedidoId) ? atual.filter((id) => id !== pedidoId) : [...atual, pedidoId]));

  /** Uma linha: a conta sozinha, a venda parcelada (`parcelas`) ou uma parcela dentro dela (`dentro`). */
  function linhaDa(conta, { parcelas = null, dentro = false } = {}) {
    const daLinha = parcelas ?? [conta];
    const cancelada = conta.status === "CANCELADA";
    const descricao = conta.descricao ?? conta.codigo;
    // O codigo ("CR-0012") e o que a busca e o Claude usam: fica na dica.
    const dica = conta.descricao ? `${conta.codigo} · ${conta.descricao}` : conta.codigo;
    const ids = recebe ? idsParaReceber(daLinha) : [];
    const marcada = ids.length > 0 && ids.every((id) => marcadas.includes(id));
    const aberta = Boolean(parcelas) && abertas.includes(conta.pedido?.id);
    const pagas = daLinha.filter(({ status }) => status === "QUITADA").length;
    const falta = emReais(daLinha, "falta");
    const aviso = daLinha.find((c) => c.aviso)?.aviso;
    const Seta = aberta ? ChevronDown : ChevronRight;
    return (
      <tr
        key={dentro ? `parcela-${conta.id}` : conta.id}
        data-tour="conta"
        onClick={(evento) => clicarNaLinha(evento, conta.id)}
        className={`cursor-pointer transition-colors ${marcada ? "bg-sky-50" : dentro ? "bg-fundo/60 hover:bg-fundo" : "hover:bg-fundo"} ${cancelada ? "text-suave" : ""}`}
      >
        {recebe && (
          <td className="p-0">
            {ids.length > 0 && (
              <Marcar
                ids={ids}
                marcadas={marcadas}
                aoMarcar={aoMarcar}
                rotulo={parcelas ? `Marcar as parcelas em aberto de ${descricao}, de ${conta.nomeDaPessoa}` : `Marcar a conta ${conta.codigo} de ${conta.nomeDaPessoa}`}
              />
            )}
          </td>
        )}
        {temParceladas && (
          <td className="p-0">
            {parcelas && (
              <button
                type="button"
                data-tour="parcelas"
                onClick={() => alternar(conta.pedido.id)}
                aria-expanded={aberta}
                aria-label={`${aberta ? "Fechar" : "Abrir"} as parcelas de ${descricao}`}
                title={aberta ? "Fechar as parcelas" : "Ver as parcelas"}
                className={`flex w-full cursor-pointer justify-center py-2.5 text-suave hover:text-texto ${FOCO}`}
              >
                <Seta size={16} aria-hidden="true" />
              </button>
            )}
          </td>
        )}
        <td className="px-2 py-2.5">
          <Vencimento conta={conta} hoje={hoje} aoAbrir={() => aoAbrir(conta.id)} />
        </td>
        <td className="truncate px-2 py-2.5 font-medium">{!dentro && conta.nomeDaPessoa}</td>
        <td className="truncate px-2 py-2.5" title={dica}>
          {dentro ? null : acesso.verVenda && conta.pedido ? (
            <Link href={`/pedidos/${conta.pedido.id}?aba=pagamento`} target="_blank" rel="noreferrer" className={`text-acento hover:underline ${FOCO}`}>
              {descricao}
            </Link>
          ) : (
            descricao
          )}
        </td>
        <td className="px-2 py-2.5 whitespace-nowrap tabular-nums">
          {parcelas ? <span className={pagas > 0 ? "text-emerald-700" : "text-suave"}>{`${pagas} de ${parcelas.length} pagas`}</span> : `${conta.parcela}/${conta.parcelas}`}
        </td>
        <td className="px-2 py-2.5 whitespace-nowrap tabular-nums">{emDinheiro(emReais(daLinha, "valor"))}</td>
        <td className="px-2 py-2.5 whitespace-nowrap tabular-nums">{cancelada || falta === 0 ? <span className="text-suave">—</span> : <span className="font-medium">{emDinheiro(falta)}</span>}</td>
        <td className="px-2 py-2.5">
          <span className="flex items-center gap-2">
            <SituacaoDaConta conta={conta} hoje={hoje} recebidaEm={dentro ? conta.recebidaEm : null} />
            {daLinha.some((c) => c.temAnexo) && (
              <span role="img" title="Tem anexo" aria-label="Tem anexo" className="shrink-0 text-suave">
                <Paperclip size={14} aria-hidden="true" />
              </span>
            )}
            {aviso && <AvisoDaConta aviso={aviso} />}
          </span>
        </td>
        {recebe && (
          <td className="py-1.5 pr-3 text-right">
            {podeSerRecebida(conta) && (
              <button
                type="button"
                data-tour="receber"
                onClick={() => aoReceber(conta)}
                title={parcelas ? `Receber a parcela ${conta.parcela}/${conta.parcelas}` : undefined}
                aria-label={`Receber a conta ${conta.codigo} de ${conta.nomeDaPessoa}`}
                className="rounded-md border border-acento/50 bg-superficie px-2.5 py-1 text-sm font-medium text-acento transition-[background-color,color,scale] duration-150 hover:bg-acento hover:text-white active:scale-[0.96] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-acento"
              >
                Receber
              </button>
            )}
          </td>
        )}
      </tr>
    );
  }

  return (
    <div className={`overflow-x-auto border border-borda bg-superficie ${marcadas.length > 0 ? "rounded-t-lg" : "rounded-lg"}`}>
      <table className="w-full min-w-[64rem] table-fixed text-sm">
        <colgroup>
          {recebe && <col style={{ width: "2.25rem" }} />}
          {temParceladas && <col style={{ width: "1.75rem" }} />}
          {COLUNAS.map(({ campo, largura }) => (
            <col key={campo} style={largura ? { width: largura } : undefined} />
          ))}
          {recebe && <col style={{ width: "6rem" }} />}
        </colgroup>
        <thead className="border-b border-borda bg-fundo text-left text-xs tracking-wide text-suave uppercase">
          <tr>
            {recebe && (
              <th data-tour="marcar" className="py-2.5 pl-3">
                <MarcarTodas todas={recebiveis} marcadas={marcadas} aoMarcar={aoMarcar} />
              </th>
            )}
            {temParceladas && (
              <th>
                <span className="sr-only">Parcelas</span>
              </th>
            )}
            {COLUNAS.map(({ campo, rotulo }) => (
              <CabecalhoOrdenavel key={campo} campo={campo} rotulo={rotulo} ordenar={ordenar} direcao={direcao} aoClicar={trocarOrdem} className="px-2! whitespace-nowrap" />
            ))}
            {recebe && (
              <th>
                <span className="sr-only">Receber</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody className="divide-y divide-borda">
          {linhas.flatMap(({ conta, parcelas }) => [
            linhaDa(conta, { parcelas }),
            ...(parcelas && abertas.includes(conta.pedido?.id) ? parcelas.map((parcela) => linhaDa(parcela, { dentro: true })) : []),
          ])}
        </tbody>
      </table>
    </div>
  );
}
