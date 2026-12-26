import Link from "next/link";
import { TriangleAlert } from "lucide-react";

import { emDinheiro } from "@/lib/dinheiro";

import { textoDaAtencao } from "./contasDaTela";

// A cor so aparece quando ha o que olhar: um zero vermelho ensinaria a ignorar o vermelho.
const NUMEROS = [
  { chave: "atrasadas", situacao: "atrasadas", rotulo: "Atrasadas", cor: "text-red-700" },
  { chave: "hoje", situacao: "hoje", rotulo: "Vence hoje", cor: "text-amber-700" },
  { chave: "seteDias", situacao: "seteDias", rotulo: "Próximos 7 dias" },
  { chave: "aPagar", situacao: "abertas", rotulo: "A pagar (total)" },
  // Sem a contagem: o valor e o que saiu do banco no mes, e a lista que abre e de contas (uma pode ter parte paga antes).
  { chave: "pagoNoMes", situacao: "pagasNoMes", rotulo: "Pago no mês", semContagem: true },
];

/**
 * Os cinco numeros da origem escolhida; cada um abre a lista das contas que o formam. `enderecoDe(situacao)` monta o link:
 * ele tira a busca e o periodo, que os numeros nao olham, para a lista fechar com o numero clicado.
 *
 * Embaixo, so quando ha alguma, as contas que pedem atencao: a diferenca do pedido que mudou depois de pago nao esta em nenhum dos cinco.
 */
export default function TopoDasContasAPagar({ resumo, situacao, enderecoDe }) {
  const { n: comAviso } = resumo.pedemAtencao;
  const vendoAvisos = situacao === "pedemAtencao";
  return (
    <>
      <nav data-tour="topo" aria-label="Resumo das contas" className={`${comAviso > 0 ? "mb-2" : "mb-4"} grid grid-cols-2 gap-px overflow-clip rounded-lg border border-borda bg-borda sm:grid-cols-3 lg:grid-cols-5`}>
        {NUMEROS.map(({ chave, situacao: destino, rotulo, cor = "", semContagem }) => {
          const { valor, n } = resumo[chave];
          const ativo = situacao === destino;
          return (
            <Link
              key={chave}
              href={enderecoDe(destino)}
              scroll={false}
              aria-current={ativo ? "true" : undefined}
              className={`px-4 py-3 transition-colors last:max-lg:col-span-full focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-acento ${ativo ? "bg-sky-50 shadow-[inset_0_-2px_0_var(--color-acento)]" : "bg-superficie hover:bg-fundo"}`}
            >
              <span className={`block text-xs ${ativo ? "font-medium text-texto" : "text-suave"}`}>{rotulo}</span>
              <span className="mt-0.5 flex items-baseline gap-1.5 whitespace-nowrap tabular-nums">
                <span className={`text-lg font-semibold ${n > 0 ? cor : ""}`}>{emDinheiro(valor)}</span>
                {!semContagem && <span className="text-sm text-suave">({n})</span>}
              </span>
            </Link>
          );
        })}
      </nav>
      {comAviso > 0 && (
        <Link
          data-tour="atencao"
          href={enderecoDe("pedemAtencao")}
          scroll={false}
          aria-current={vendoAvisos ? "true" : undefined}
          className={`mb-4 flex w-fit items-center gap-1.5 rounded-md border px-3 py-1.5 text-sm font-medium text-amber-900 transition-colors focus-visible:outline-2 focus-visible:outline-acento ${vendoAvisos ? "border-amber-400 bg-amber-100" : "border-amber-200 bg-amber-50 hover:bg-amber-100"}`}
        >
          <TriangleAlert size={14} aria-hidden="true" />
          {textoDaAtencao(comAviso)}
        </Link>
      )}
    </>
  );
}
