"use client";

import { useEffect, useState } from "react";

import { liberarPagamentoAcao } from "@/app/pedidos/acoes";
import { propsDoFundo } from "@/lib/fundoDaJanela";

const SECUNDARIO = "rounded-md border border-borda px-3.5 py-2 text-sm font-medium transition-colors hover:bg-fundo disabled:opacity-50";
const nada = () => {};

/**
 * O aviso e o codigo do "Alterar pagamento" e do "Alterar frete" da venda com nota (pedido do dono em 27/12/2026: "um aviso e
 * solicitacao do codigo para alteracao"). `alterado` = a alteracao que ja existe ({ desfaz }) e da o link de desfazer.
 */
export default function JanelaDoCodigo({ titulo, aviso, alterado, aoFechar, aoLiberar, aoDesfazer }) {
  const [codigo, setCodigo] = useState("");
  const [erro, setErro] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const fechar = ocupado ? nada : aoFechar;

  useEffect(() => {
    const tecla = (evento) => evento.key === "Escape" && fechar();
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [fechar]);

  async function conferir(seguir) {
    if (ocupado) return;
    setOcupado(true);
    setErro(null);
    const resposta = await liberarPagamentoAcao(codigo).catch(() => null);
    const feito = resposta?.ok ? await seguir(codigo) : resposta;
    if (feito?.ok) return;
    setOcupado(false);
    setErro(feito?.erro ?? "Sem resposta do servidor. Tente de novo.");
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" {...propsDoFundo(fechar)}>
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby="titulo-da-alteracao"
        className="w-full max-w-md rounded-lg bg-superficie shadow-xl"
        onSubmit={(evento) => {
          evento.preventDefault();
          conferir(aoLiberar);
        }}
      >
        <div className="px-5 pt-4 pb-5">
          <h2 id="titulo-da-alteracao" className="text-base font-semibold">
            {titulo}
          </h2>
          <p className="mt-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">{aviso}</p>
          <label className="mt-4 block text-xs font-medium text-suave" htmlFor="codigo-da-alteracao">
            Código para alteração
          </label>
          <input
            id="codigo-da-alteracao"
            type="password"
            inputMode="numeric"
            autoComplete="off"
            autoFocus
            value={codigo}
            onChange={(evento) => setCodigo(evento.target.value.slice(0, 20))}
            aria-invalid={Boolean(erro)}
            className="mt-1 w-32 rounded-md border border-borda px-3 py-2 text-sm tabular-nums focus:border-acento focus:outline-none"
          />
          {erro && (
            <p role="alert" className="mt-1.5 text-sm text-rose-600">
              {erro}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-borda px-5 py-3">
          {alterado?.desfaz && (
            <button type="button" disabled={ocupado || !codigo} onClick={() => conferir(aoDesfazer)} title={codigo ? undefined : "Digite o código"} className="mr-auto text-sm font-medium text-rose-600 hover:underline disabled:opacity-50 disabled:hover:no-underline">
              Desfazer a última alteração
            </button>
          )}
          <button type="button" disabled={ocupado} onClick={aoFechar} className={SECUNDARIO}>
            Cancelar
          </button>
          <button type="submit" disabled={ocupado || !codigo} className="rounded-md bg-acento px-3.5 py-2 text-sm font-semibold text-white disabled:opacity-50">
            {ocupado ? "Conferindo…" : "Continuar"}
          </button>
        </div>
      </form>
    </div>
  );
}

/** Leva a escolha ao Salvar do topo depois de desenhar: o cartao muda varios campos de uma vez, e so o conjunto conta. */
export function Pendente({ valor, erro = null, mudar }) {
  const chave = JSON.stringify([valor, erro]);
  useEffect(() => {
    mudar(valor, valor ? erro : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `mudar` e outra funcao a cada desenho; so a escolha importa.
  }, [chave]);
  return null;
}

/** O "Cancelar alteração" no canto do cartao em edicao. */
export function CancelarAlteracao({ aoCancelar }) {
  return (
    <button type="button" onClick={aoCancelar} className="text-sm font-medium text-suave hover:text-texto hover:underline">
      Cancelar alteração
    </button>
  );
}
