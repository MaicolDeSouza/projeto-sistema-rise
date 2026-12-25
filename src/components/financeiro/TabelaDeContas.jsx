"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Paperclip } from "lucide-react";

import CabecalhoOrdenavel, { parametrosDaOrdenacao } from "@/components/ui/CabecalhoOrdenavel";
import { emDinheiro } from "@/lib/dinheiro";
import { situacaoDaConta } from "@/lib/financeiro/regras";
import { dataBR } from "@/lib/propostas/regras";

import SituacaoDaConta from "./SituacaoDaConta";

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

/** "18/12 (7 d)" na atrasada. O ano so quando esta longe: "02/01" em dezembro e o mes que vem. */
function Vencimento({ conta, hoje }) {
  const { chave, dias } = situacaoDaConta(conta, hoje);
  const inteira = dataBR(conta.vencimento);
  const atrasada = chave === "ATRASADA";
  return (
    <span title={inteira} className={`whitespace-nowrap tabular-nums ${atrasada ? "font-medium text-red-700" : ""}`}>
      {Math.abs(dias) > LONGE ? inteira : inteira.slice(0, 5)}
      {atrasada && ` (${dias} d)`}
    </span>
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
 */
export default function TabelaDeContas({ contas, hoje, ordenar, direcao, podeVerVenda, podeVerCliente }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  function trocarOrdem(campo) {
    const texto = parametrosDaOrdenacao(searchParams, campo, ordenar, direcao).toString();
    router.push(texto ? `${pathname}?${texto}` : pathname, { scroll: false });
  }

  return (
    <div className="overflow-x-auto rounded-lg border border-borda bg-superficie">
      <table className="w-full min-w-[60rem] table-fixed text-sm">
        <colgroup>
          {COLUNAS.map(({ campo, largura }) => (
            <col key={campo} style={largura ? { width: largura } : undefined} />
          ))}
        </colgroup>
        <thead className="border-b border-borda bg-fundo text-left text-xs tracking-wide text-suave uppercase">
          <tr>
            {COLUNAS.map(({ campo, rotulo }) => (
              <CabecalhoOrdenavel key={campo} campo={campo} rotulo={rotulo} ordenar={ordenar} direcao={direcao} aoClicar={trocarOrdem} className="px-2! whitespace-nowrap" />
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-borda">
          {contas.map((conta) => {
            const cancelada = conta.status === "CANCELADA";
            const descricao = conta.descricao ?? conta.codigo;
            // O codigo ("CR-0012") e o que a busca e o Claude usam: fica na dica.
            const dica = conta.descricao ? `${conta.codigo} · ${conta.descricao}` : conta.codigo;
            return (
              <tr key={conta.id} className={`transition-colors hover:bg-fundo ${cancelada ? "text-suave" : ""}`}>
                <td className="px-2 py-2.5">
                  <Vencimento conta={conta} hoje={hoje} />
                </td>
                <td className="truncate px-2 py-2.5 font-medium">
                  {podeVerCliente && conta.clienteId ? (
                    <Link href={`/cadastros/clientes/${conta.clienteId}`} className={link}>
                      {conta.nomeDaPessoa}
                    </Link>
                  ) : (
                    conta.nomeDaPessoa
                  )}
                </td>
                <td className="truncate px-2 py-2.5" title={dica}>
                  {podeVerVenda && conta.pedido ? (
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
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
