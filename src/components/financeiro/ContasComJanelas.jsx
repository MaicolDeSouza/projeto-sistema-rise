"use client";

import { useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";

import { CLASSE_PRINCIPAL } from "@/components/ferramentas/licencas/formato";

import JanelaDaConta from "./JanelaDaConta";
import JanelaDeBaixa from "./JanelaDeBaixa";
import TabelaDeContas from "./TabelaDeContas";
import { marcadasDepoisDeReceber } from "./contasDaJanela";
import { PALAVRAS, podeSerRecebida, quantasContas, somaDoQueFalta } from "./formato";

const NENHUMA = [];

/**
 * A tabela com as janelas que ela abre: receber uma, receber as marcadas e a conta inteira. Fica montada tambem com a lista
 * vazia (`children` e o vazio): a ultima conta recebida some da lista antes de a pessoa ler o resultado.
 *
 * A conta aberta mora na URL (`?conta=<id>`), para o link do Telegram e da venda abrirem direto. O endereco muda sem ir ao
 * servidor: a lista de tras e a mesma.
 */
export default function ContasComJanelas({ linhas, contasBancarias, acesso, tipo = "RECEBER", children = null, ...tabela }) {
  // Tudo o que da para marcar, receber ou abrir, inclusive as parcelas de uma venda fechada.
  const contas = useMemo(() => linhas.flatMap(({ conta, parcelas }) => parcelas ?? [conta]), [linhas]);
  const searchParams = useSearchParams();
  const aberta = searchParams.get("conta");
  const [abaInicial, setAbaInicial] = useState("dados");
  const [recebendo, setRecebendo] = useState(null);

  // Outro filtro, outra busca ou outra pagina zera a marcacao: a conta marcada sairia da tela e seria recebida sem ninguem ver.
  const semAConta = new URLSearchParams(searchParams);
  semAConta.delete("conta");
  const chave = semAConta.toString();
  const [selecao, setSelecao] = useState({ chave, ids: NENHUMA });
  const marcadas = useMemo(() => {
    const guardadas = new Set(selecao.chave === chave ? selecao.ids : NENHUMA);
    return contas.filter((conta) => guardadas.has(conta.id) && podeSerRecebida(conta));
  }, [selecao, chave, contas]);
  const marcar = (ids) => setSelecao({ chave, ids });

  function abrir(id, aba = "dados") {
    setAbaInicial(aba);
    const params = new URLSearchParams(semAConta);
    if (id) params.set("conta", id);
    const texto = params.toString();
    window.history.replaceState(null, "", texto ? `?${texto}` : window.location.pathname);
  }

  return (
    <>
      {contas.length > 0 ? (
        <TabelaDeContas
          linhas={linhas}
          acesso={acesso}
          marcadas={marcadas.map(({ id }) => id)}
          aoMarcar={marcar}
          aoAbrir={(id) => abrir(id)}
          aoReceber={(conta) => setRecebendo([conta])}
          {...tabela}
        />
      ) : (
        children
      )}

      {marcadas.length > 0 && (
        <div className="sticky bottom-0 z-10 -mt-px flex flex-wrap items-center gap-x-4 gap-y-2 rounded-b-lg border border-borda bg-superficie px-3 py-2.5 text-sm shadow-[0_-4px_12px_-6px_rgb(15_23_42/0.18)]">
          <span className="tabular-nums">
            {quantasContas(marcadas.length)}, <strong className="font-semibold">{somaDoQueFalta(marcadas)}</strong>
          </span>
          <button type="button" onClick={() => marcar(NENHUMA)} className="rounded px-1.5 py-1 text-suave hover:text-texto hover:underline">
            Desmarcar
          </button>
          <button type="button" onClick={() => setRecebendo(marcadas)} className={`${CLASSE_PRINCIPAL} ml-auto`}>
            {PALAVRAS[tipo].verbo} marcadas ({marcadas.length})
          </button>
        </div>
      )}

      {recebendo && (
        <JanelaDeBaixa
          contas={recebendo}
          contasBancarias={contasBancarias}
          podeAnexar={acesso.editar}
          tipo={tipo}
          aoFechar={() => setRecebendo(null)}
          aoReceber={(quitadas) => setSelecao((atual) => ({ ...atual, ids: marcadasDepoisDeReceber(atual.ids, quitadas) }))}
          aoVerAnexos={(id) => abrir(id, "anexos")}
        />
      )}
      {aberta && (
        <JanelaDaConta
          key={aberta}
          id={aberta}
          inicial={contas.find(({ id }) => id === aberta) ?? null}
          abaInicial={abaInicial}
          contasBancarias={contasBancarias}
          acesso={acesso}
          tipo={tipo}
          aoFechar={() => abrir(null)}
        />
      )}
    </>
  );
}
