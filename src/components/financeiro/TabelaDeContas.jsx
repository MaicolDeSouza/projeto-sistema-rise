"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Paperclip } from "lucide-react";

import CabecalhoOrdenavel, { parametrosDaOrdenacao } from "@/components/ui/CabecalhoOrdenavel";
import { emDinheiro } from "@/lib/dinheiro";
import { situacaoDaConta } from "@/lib/financeiro/regras";
import { dataBR } from "@/lib/propostas/regras";

import SituacaoDaConta from "./SituacaoDaConta";
import { podeSerRecebida } from "./formato";

// Larguras fixas: a lista nao muda de lugar a cada filtro. Cliente e descricao dividem o que sobra.
const COLUNAS = [
  { campo: "vencimento", rotulo: "Vencimento", largura: "7.25rem" },
  { campo: "cliente", rotulo: "Cliente" },
  { campo: "descricao", rotulo: "Venda / Descrição" },
  { campo: "parcela", rotulo: "Parcela", largura: "5.5rem" },
  { campo: "valor", rotulo: "Valor", largura: "6.25rem" },
  { campo: "falta", rotulo: "Falta", largura: "6.5rem" },
  { campo: "situacao", rotulo: "Situação", largura: "11.5rem" },
];

const link = "rounded hover:text-acento hover:underline focus-visible:outline-2 focus-visible:outline-acento";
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
      className={`whitespace-nowrap tabular-nums ${link} ${atrasada ? "font-medium text-red-700" : ""}`}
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

/** O "!" da conta. Vermelho so quando ha dinheiro do cliente para devolver. */
function Aviso({ aviso }) {
  const grave = aviso.tipo === "vendaCancelada";
  return (
    <span
      role="img"
      title={aviso.texto}
      aria-label={`Aviso: ${aviso.texto}`}
      className={`flex h-4 w-4 shrink-0 cursor-help items-center justify-center rounded-full text-[10px] leading-none font-bold ${grave ? "bg-red-600 text-white" : "bg-amber-400 text-amber-950"}`}
    >
      !
    </span>
  );
}

/**
 * A lista de contas (spec, secao 7). O operador ve primeiro o que esta atrasado e o que vence hoje: a cor fica so no vencimento
 * e na situacao deles. Todas as colunas ordenam no banco; `ordenar`/`direcao` sao os que valem, com ou sem eles na URL.
 *
 * O quadradinho e o Receber so existem para quem recebe, e quando ha o que receber na pagina.
 */
export default function TabelaDeContas({ contas, hoje, ordenar, direcao, acesso, marcadas, aoMarcar, aoAbrir, aoReceber }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  function trocarOrdem(campo) {
    const texto = parametrosDaOrdenacao(searchParams, campo, ordenar, direcao).toString();
    router.push(texto ? `${pathname}?${texto}` : pathname, { scroll: false });
  }

  const recebiveis = acesso.receber ? contas.filter(podeSerRecebida).map(({ id }) => id) : [];
  const recebe = recebiveis.length > 0;

  // O clique num link, botao ou quadradinho e dele; e quem arrasta para copiar um texto nao quer a janela.
  function clicarNaLinha(evento, id) {
    if (evento.target.closest("a, button, input, label") || window.getSelection()?.toString()) return;
    aoAbrir(id);
  }

  return (
    <div className={`overflow-x-auto border border-borda bg-superficie ${marcadas.length > 0 ? "rounded-t-lg" : "rounded-lg"}`}>
      <table className="w-full min-w-[64rem] table-fixed text-sm">
        <colgroup>
          {recebe && <col style={{ width: "2.25rem" }} />}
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
          {contas.map((conta) => {
            const cancelada = conta.status === "CANCELADA";
            const descricao = conta.descricao ?? conta.codigo;
            // O codigo ("CR-0012") e o que a busca e o Claude usam: fica na dica.
            const dica = conta.descricao ? `${conta.codigo} · ${conta.descricao}` : conta.codigo;
            const recebivel = recebe && podeSerRecebida(conta);
            const marcada = marcadas.includes(conta.id);
            return (
              <tr
                key={conta.id}
                data-tour="conta"
                onClick={(evento) => clicarNaLinha(evento, conta.id)}
                className={`cursor-pointer transition-colors ${marcada ? "bg-sky-50" : "hover:bg-fundo"} ${cancelada ? "text-suave" : ""}`}
              >
                {recebe && (
                  <td className="p-0">
                    {recebivel && (
                      // O alvo e a celula inteira: errar o quadradinho abriria a conta.
                      <label className="flex cursor-pointer py-3 pl-3">
                        <input
                          type="checkbox"
                          aria-label={`Marcar a conta ${conta.codigo} de ${conta.nomeDaPessoa}`}
                          checked={marcada}
                          onChange={() => aoMarcar(marcada ? marcadas.filter((id) => id !== conta.id) : [...marcadas, conta.id])}
                          className={CAIXA}
                        />
                      </label>
                    )}
                  </td>
                )}
                <td className="px-2 py-2.5">
                  <Vencimento conta={conta} hoje={hoje} aoAbrir={() => aoAbrir(conta.id)} />
                </td>
                <td className="truncate px-2 py-2.5 font-medium">
                  {acesso.verCliente && conta.clienteId ? (
                    <Link href={`/cadastros/clientes/${conta.clienteId}`} className={link}>
                      {conta.nomeDaPessoa}
                    </Link>
                  ) : (
                    conta.nomeDaPessoa
                  )}
                </td>
                <td className="truncate px-2 py-2.5" title={dica}>
                  {acesso.verVenda && conta.pedido ? (
                    <Link href={`/pedidos/${conta.pedido.id}?aba=pagamento`} className={`text-acento ${link}`}>
                      {descricao}
                    </Link>
                  ) : (
                    descricao
                  )}
                </td>
                <td className="px-2 py-2.5 tabular-nums">
                  {conta.parcela}/{conta.parcelas}
                </td>
                <td className="px-2 py-2.5 whitespace-nowrap tabular-nums">{emDinheiro(conta.valor)}</td>
                <td className="px-2 py-2.5 whitespace-nowrap tabular-nums">
                  {cancelada || conta.falta === 0 ? <span className="text-suave">—</span> : <span className="font-medium">{emDinheiro(conta.falta)}</span>}
                </td>
                <td className="px-2 py-2.5">
                  <span className="flex items-center gap-2">
                    <SituacaoDaConta conta={conta} hoje={hoje} />
                    {conta.temAnexo && (
                      <span role="img" title="Tem anexo" aria-label="Tem anexo" className="shrink-0 text-suave">
                        <Paperclip size={14} aria-hidden="true" />
                      </span>
                    )}
                    {conta.aviso && <Aviso aviso={conta.aviso} />}
                  </span>
                </td>
                {recebe && (
                  <td className="py-1.5 pr-3 text-right">
                    {recebivel && (
                      <button
                        type="button"
                        data-tour="receber"
                        onClick={() => aoReceber(conta)}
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
          })}
        </tbody>
      </table>
    </div>
  );
}
