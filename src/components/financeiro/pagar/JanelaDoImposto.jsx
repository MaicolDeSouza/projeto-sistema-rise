"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";

import { impostoDoMesAcao } from "@/app/financeiro/pagar/acoes";
import Janela from "@/components/ferramentas/licencas/Janela";
import { CLASSE_BOTAO, CLASSE_PRINCIPAL } from "@/components/ferramentas/licencas/formato";
import BolhaDeAjuda from "@/components/ui/BolhaDeAjuda";
import { emDinheiro } from "@/lib/dinheiro";
import { calcularImposto, mesPorExtenso, somarMeses } from "@/lib/financeiro/pagar/impostoRegras";
import { CAMINHO_DA_LISTA_A_PAGAR } from "@/lib/financeiro/pagar/lista";
import { lerNumeroBrasileiro } from "@/lib/importacao/numeros";
import { dataBR, hojeEmSaoPaulo } from "@/lib/propostas/regras";

import { CAMPO, Campo } from "../Campos";
import { chamar } from "../formato";

const MESES_NA_LISTA = 13;
const quantas = (n) => (n === 1 ? "1 nota" : `${n} notas`);

function Linha({ rotulo, ajuda, valor, className = "" }) {
  return (
    <div className={`flex items-center justify-between gap-4 py-1.5 ${className}`}>
      <dt className="flex items-center gap-1.5">
        {rotulo}
        {ajuda && <BolhaDeAjuda variante="inline" texto={ajuda} />}
      </dt>
      <dd className="tabular-nums">{valor}</dd>
    </div>
  );
}

/** Quanto de Simples pagar num mes: notas de venda menos notas de retorno, vezes a aliquota (26/12/2026). So calcula. */
export default function JanelaDoImposto({ editar, aoCriarConta, aoFechar }) {
  const agora = hojeEmSaoPaulo().slice(0, 7);
  // O imposto que se paga agora e o do mes que ja fechou.
  const [mes, setMes] = useState(() => somarMeses(agora, -1));
  const [lido, setLido] = useState(null); // a resposta, com o mes que ela responde
  const [aliquota, setAliquota] = useState(null);

  useEffect(() => {
    let vale = true;
    chamar(() => impostoDoMesAcao(mes)).then((resposta) => vale && setLido({ ...resposta, pedido: mes }));
    return () => {
      vale = false;
    };
  }, [mes]);

  const dados = lido?.pedido === mes ? lido : null;
  const digitada = aliquota ?? (dados?.ok ? (dados.aliquota * 100).toLocaleString("pt-BR") : "");
  const percentual = lerNumeroBrasileiro(digitada);
  const valida = percentual > 0 && percentual < 100;
  const conta = dados?.ok && valida ? calcularImposto({ vendas: dados.vendas, retornos: dados.totalDosRetornos, aliquota: percentual / 100 }) : null;
  const impedimento = !conta ? "Informe a alíquota" : dados.contaJaCriada ? `A conta deste mês já existe: ${dados.contaJaCriada}` : mes === agora ? "O mês ainda não fechou" : conta.imposto <= 0 ? "Sem imposto a pagar neste mês" : null;

  return (
    <Janela
      titulo="Imposto do mês"
      aoFechar={aoFechar}
      largura="max-w-md"
      rodape={
        <>
          {dados?.contaJaCriada && (
            <a href={`${CAMINHO_DA_LISTA_A_PAGAR}?${new URLSearchParams({ situacao: "todas", busca: dados.contaJaCriada })}`} className="text-sm font-medium text-acento hover:underline">
              Ver {dados.contaJaCriada}
            </a>
          )}
          <button type="button" onClick={aoFechar} className={`${CLASSE_BOTAO} ml-auto`}>
            Fechar
          </button>
          {editar && (
            <button
              type="button"
              disabled={Boolean(impedimento)}
              title={impedimento ?? undefined}
              onClick={() => aoCriarConta({ nome: "Simples Nacional", descricao: dados.descricao, categoriaId: "impostos", valor: conta.imposto, primeiroVencimento: dados.vencimento })}
              className={CLASSE_PRINCIPAL}
            >
              Criar conta a pagar
            </button>
          )}
        </>
      }
    >
      <div className="grid grid-cols-2 gap-4">
        <Campo rotulo="Mês">
          <select autoFocus value={mes} onChange={(evento) => setMes(evento.target.value)} className={CAMPO}>
            {Array.from({ length: MESES_NA_LISTA }, (_, indice) => somarMeses(agora, -indice)).map((opcao) => (
              <option key={opcao} value={opcao}>
                {mesPorExtenso(opcao)}
                {opcao === agora ? " (parcial)" : ""}
              </option>
            ))}
          </select>
        </Campo>
        <Campo rotulo="Alíquota (%)" ajuda="A do Simples muda com o faturamento: confira com o contador.">
          <input inputMode="decimal" maxLength={6} value={digitada} disabled={!dados?.ok} onChange={(evento) => setAliquota(evento.target.value.replace(/[^\d.,]/g, ""))} aria-invalid={Boolean(dados?.ok) && !valida} className={`${CAMPO} tabular-nums`} />
        </Campo>
      </div>

      {!dados && (
        <p role="status" className="flex items-center gap-2 py-10 text-sm text-suave">
          <Loader2 size={15} className="animate-spin" aria-hidden="true" /> Somando as notas…
        </p>
      )}
      {dados && !dados.ok && (
        <p role="alert" className="mt-4 text-sm text-red-700">
          {dados.erro}
        </p>
      )}
      {dados?.ok && (
        <>
          <dl className="mt-4 divide-y divide-borda text-sm">
            <Linha
              rotulo={`Notas de venda (${dados.quantasVendas})`}
              valor={emDinheiro(dados.vendas)}
              ajuda={
                <>
                  <span className="block">As notas autorizadas das vendas que estão no Rise, pela data da nota.</span>
                  {dados.peloTotalDaVenda > 0 && <span className="mt-1 block">Em {quantas(dados.peloTotalDaVenda)} o Rise não tem o valor da nota e usa o total da venda.</span>}
                </>
              }
            />
            <Linha rotulo={`Notas de retorno (${dados.retornos.length})`} valor={`-${emDinheiro(dados.totalDosRetornos)}`} ajuda="Descontam no mês em que a nota de retorno foi emitida, mesmo com a venda de outro mês." />
            {dados.retornos.length > 0 && (
              <ul className="max-h-32 space-y-1 overflow-y-auto py-1.5 pl-3 text-xs text-suave tabular-nums">
                {dados.retornos.map(({ pedidoId, venda, numero, data, valor }) => (
                  <li key={pedidoId} className="flex justify-between gap-4">
                    <a href={`/pedidos/${pedidoId}`} target="_blank" rel="noreferrer" className="hover:text-acento hover:underline">
                      Venda {venda}
                      {numero ? ` · nota ${numero}` : ""} · {dataBR(data)}
                    </a>
                    <span>{emDinheiro(valor)}</span>
                  </li>
                ))}
              </ul>
            )}
            <Linha rotulo="Base do imposto" valor={emDinheiro(conta?.base ?? 0)} />
            <Linha rotulo="Imposto a pagar" valor={conta ? emDinheiro(conta.imposto) : "—"} className="text-base font-semibold" />
          </dl>
        </>
      )}
    </Janela>
  );
}
