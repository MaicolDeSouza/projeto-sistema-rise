"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Paperclip } from "lucide-react";

import BolhaDeAjuda from "@/components/ui/BolhaDeAjuda";
import CabecalhoOrdenavel, { parametrosDaOrdenacao } from "@/components/ui/CabecalhoOrdenavel";
import { numeroDoPedido } from "@/lib/compras/regras";
import { emDinheiro } from "@/lib/dinheiro";
import { contaEncerrada, porQueNaoEntraNoLote } from "@/lib/financeiro/pagar/regras";
import { dataBR } from "@/lib/propostas/regras";

import SituacaoDaContaAPagar from "./SituacaoDaContaAPagar";
import { entraNoLote, podeSerPaga, porQueNaoPaga } from "./contasDaTela";

// Larguras fixas: a lista nao muda de lugar a cada filtro. A descricao fica com o que sobra, e o credor cresce com a tela.
const COLUNAS = [
  { campo: "vencimento", rotulo: "Vencimento", largura: "7rem" },
  { campo: "credor", rotulo: "A quem pagar", largura: "17%" },
  { campo: "descricao", rotulo: "Descrição" },
  { campo: "categoria", rotulo: "Categoria", largura: "7rem" },
  { campo: "parcela", rotulo: "Parc.", largura: "4.75rem" },
  { campo: "valor", rotulo: "Valor", largura: "6.75rem" },
  { campo: "falta", rotulo: "Falta", largura: "6.75rem" },
  { campo: "situacao", rotulo: "Situação", largura: "9.25rem" },
];

const link = "rounded hover:text-acento hover:underline focus-visible:outline-2 focus-visible:outline-acento";
const LONGE = 180;

/**
 * "22/12 (3 d)" na atrasada: os dias ja dizem o ano, e com ele o texto passaria da coluna. Nas outras o ano aparece so
 * quando esta longe ("02/01" em dezembro e o mes que vem). Com `aoAbrir`, e o botao que abre a conta pelo teclado.
 */
function Vencimento({ conta, aoAbrir }) {
  const { chave, dias } = conta.situacao;
  const inteira = dataBR(conta.vencimento);
  const atrasada = chave === "ATRASADA";
  const texto = `${!atrasada && Math.abs(dias) > LONGE ? inteira : inteira.slice(0, 5)}${atrasada ? ` (${dias} d)` : ""}`;
  const classe = `whitespace-nowrap tabular-nums ${atrasada ? "font-medium text-red-700" : ""}`;
  if (!aoAbrir) {
    return (
      <span title={inteira} className={classe}>
        {texto}
      </span>
    );
  }
  return (
    <button type="button" onClick={aoAbrir} title={inteira} aria-label={`Abrir a conta ${conta.codigo}, vencimento ${inteira}`} className={`${classe} ${link}`}>
      {texto}
    </button>
  );
}

/** O "!" da conta. Vermelho so quando ha dinheiro ja pago para pedir de volta. */
function Aviso({ conta }) {
  return (
    <BolhaDeAjuda texto={conta.aviso.texto} variante="inline-direita" className="shrink-0">
      <span className="sr-only">Aviso: {conta.aviso.texto}</span>
      <span aria-hidden="true" className={`flex h-4 w-4 items-center justify-center rounded-full text-[10px] leading-none font-bold ${contaEncerrada(conta) ? "bg-red-600 text-white" : "bg-amber-400 text-amber-950"}`}>
        !
      </span>
    </BolhaDeAjuda>
  );
}

const CAIXA = "block h-4 w-4 cursor-pointer accent-emerald-600 disabled:cursor-not-allowed";

/** Marca ou desmarca tudo o que entra no lote nesta pagina. */
function MarcarTodas({ todas, marcadas, aoMarcar }) {
  const algumas = marcadas.length > 0 && marcadas.length < todas.length;
  const cheia = todas.length > 0 && marcadas.length === todas.length;
  return (
    <input
      type="checkbox"
      aria-label="Marcar todas as contas desta página"
      disabled={todas.length === 0}
      title={todas.length === 0 ? "Nenhuma conta desta página entra no pagamento em lote." : undefined}
      checked={cheia}
      ref={(caixa) => {
        if (caixa) caixa.indeterminate = algumas;
      }}
      onChange={() => aoMarcar(cheia ? [] : todas)}
      className={CAIXA}
    />
  );
}

/**
 * A lista de contas a pagar (spec, secao 9). O operador ve primeiro o que esta atrasado e o que vence hoje: a cor fica so no
 * vencimento e na situacao deles. A ordem mora na URL; `ordenar`/`direcao` sao os que valem, com ou sem eles la.
 *
 * O Pagar aparece em toda conta que deve algo; sem acesso (ou sem `aoPagar`) fica apagado com o motivo na dica. O
 * quadradinho so existe para quem paga. `aoAbrir` nulo = a linha nao abre nada.
 */
export default function TabelaDeContasAPagar({ contas, ordenar, direcao, acesso, marcadas, aoMarcar, aoAbrir = null, aoPagar = null }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  function trocarOrdem(campo) {
    const texto = parametrosDaOrdenacao(searchParams, campo, ordenar, direcao).toString();
    router.push(texto ? `${pathname}?${texto}` : pathname, { scroll: false });
  }

  const pagaveis = contas.filter(entraNoLote).map(({ id }) => id);
  const temPagar = contas.some(podeSerPaga);
  const marca = temPagar && acesso.pagar;
  const motivo = porQueNaoPaga(acesso, aoPagar);

  // O clique num link, botao, quadradinho ou aviso e dele; e quem arrasta para copiar um texto nao quer a janela.
  function clicarNaLinha(evento, id) {
    if (evento.target.closest("a, button, input, label") || window.getSelection()?.toString()) return;
    aoAbrir(id);
  }

  return (
    <div className={`overflow-x-auto border border-borda bg-superficie ${temPagar ? "rounded-t-lg" : "rounded-lg"}`}>
      <table className="w-full min-w-[64rem] table-fixed text-sm">
        <colgroup>
          {marca && <col style={{ width: "2.25rem" }} />}
          {COLUNAS.map(({ campo, largura }) => (
            <col key={campo} style={largura ? { width: largura } : undefined} />
          ))}
          {temPagar && <col style={{ width: "5rem" }} />}
        </colgroup>
        <thead className="border-b border-borda bg-fundo text-left text-xs tracking-wide text-suave uppercase">
          <tr>
            {marca && (
              <th data-tour="marcar" className="py-2.5 pl-3">
                <MarcarTodas todas={pagaveis} marcadas={marcadas} aoMarcar={aoMarcar} />
              </th>
            )}
            {COLUNAS.map(({ campo, rotulo }) => (
              <CabecalhoOrdenavel key={campo} campo={campo} rotulo={rotulo} ordenar={ordenar} direcao={direcao} aoClicar={trocarOrdem} className="px-2! whitespace-nowrap" />
            ))}
            {temPagar && (
              <th>
                <span className="sr-only">Pagar</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody className="divide-y divide-borda">
          {contas.map((conta) => {
            const cancelada = conta.status === "CANCELADA";
            const descricao = conta.descricao ?? conta.codigo;
            const pedido = conta.pedido ? numeroDoPedido(conta.pedido.numero) : null;
            // O codigo ("CP-0012") e o que a busca e o Claude usam: fica na dica, com o pedido que a descricao nao diz.
            const dica = [conta.codigo, conta.descricao, pedido && !descricao.includes(pedido) && pedido].filter(Boolean).join(" · ");
            const pagavel = podeSerPaga(conta);
            const foraDoLote = porQueNaoEntraNoLote(conta);
            const marcada = marcadas.includes(conta.id);
            // Ainda nao se sabe o valor certo: o "~" diz isso antes de a pessoa pagar.
            const dinheiro = (valor) => `${conta.valorAConfirmar ? "~" : ""}${emDinheiro(valor, { currency: conta.moeda })}`;
            return (
              <tr
                key={conta.id}
                data-tour="conta"
                onClick={aoAbrir ? (evento) => clicarNaLinha(evento, conta.id) : undefined}
                className={`transition-colors ${aoAbrir ? "cursor-pointer" : ""} ${marcada ? "bg-emerald-50" : "hover:bg-fundo"} ${cancelada ? "text-suave" : ""}`}
              >
                {marca && (
                  <td className="p-0">
                    {pagavel && (
                      // O alvo e a celula inteira: errar o quadradinho abriria a conta.
                      <label title={foraDoLote ?? undefined} className={`flex py-3 pl-3 ${foraDoLote ? "cursor-not-allowed" : "cursor-pointer"}`}>
                        <input
                          type="checkbox"
                          aria-label={`Marcar a conta ${conta.codigo} de ${conta.credor}`}
                          disabled={Boolean(foraDoLote)}
                          title={foraDoLote ?? undefined}
                          checked={marcada}
                          onChange={() => aoMarcar(marcada ? marcadas.filter((id) => id !== conta.id) : [...marcadas, conta.id])}
                          className={CAIXA}
                        />
                      </label>
                    )}
                  </td>
                )}
                <td className="px-2 py-2.5">
                  <Vencimento conta={conta} aoAbrir={aoAbrir && (() => aoAbrir(conta.id))} />
                </td>
                <td className="truncate px-2 py-2.5 font-medium">
                  {acesso.verFornecedor && conta.fornecedorId ? (
                    <Link href={`/cadastros/fornecedores/${conta.fornecedorId}`} className={link}>
                      {conta.credor}
                    </Link>
                  ) : (
                    conta.credor
                  )}
                </td>
                <td className="truncate px-2 py-2.5" title={dica}>
                  {acesso.verPedido && pedido ? (
                    <Link href={`/compras/pedidos/${conta.pedido.id}`} className={`text-acento ${link}`}>
                      {descricao}
                    </Link>
                  ) : (
                    descricao
                  )}
                </td>
                <td className="truncate px-2 py-2.5">{conta.categoria}</td>
                <td className="px-2 py-2.5 whitespace-nowrap tabular-nums">{conta.parcela}</td>
                <td className="px-2 py-2.5 whitespace-nowrap tabular-nums">{dinheiro(conta.valor)}</td>
                <td className="px-2 py-2.5 whitespace-nowrap tabular-nums">
                  {conta.falta === 0 ? <span className="text-suave">—</span> : <span className="font-medium">{dinheiro(conta.falta)}</span>}
                </td>
                <td className="px-2 py-2.5">
                  <span className="flex items-center gap-2">
                    <SituacaoDaContaAPagar situacao={conta.situacao} />
                    {conta.temAnexo && (
                      <span role="img" title="Tem anexo" aria-label="Tem anexo" className="shrink-0 text-suave">
                        <Paperclip size={14} aria-hidden="true" />
                      </span>
                    )}
                    {conta.aviso && <Aviso conta={conta} />}
                  </span>
                </td>
                {temPagar && (
                  <td className="py-1.5 pr-3 text-right">
                    {pagavel && (
                      <button
                        type="button"
                        data-tour="pagar"
                        disabled={Boolean(motivo)}
                        onClick={() => aoPagar(conta)}
                        title={motivo ?? undefined}
                        aria-label={`Pagar a conta ${conta.codigo} de ${conta.credor}`}
                        className="rounded-md border border-acento/50 bg-superficie px-2.5 py-1 text-sm font-medium text-acento transition-[background-color,color,scale] duration-150 enabled:hover:bg-acento enabled:hover:text-white enabled:active:scale-[0.96] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-acento disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        Pagar
                      </button>
                    )}
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
