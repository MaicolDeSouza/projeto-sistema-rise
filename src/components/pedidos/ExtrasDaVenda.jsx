"use client";

import { useState } from "react";
import { Lock } from "lucide-react";

import { GARANTIAS_DA_PROPOSTA, textoDoPrazo, VENDEDORES_DA_PROPOSTA } from "@/lib/propostas/regras";

import { useCampoDaVenda } from "./VendaAberta";

/**
 * O que so o Rise guarda da venda e continua editavel depois da nota fiscal e em qualquer canal (pedido do dono em
 * 24/12/2026): a observacao e o prazo de cada item, e a garantia. Nada disto vai ao Bling, ao ML ou a LI: aparece na
 * venda, no PDF e no link publico. Nenhum campo grava sozinho (25/12/2026, pedido do dono: um unico Salvar): `useCampoDaVenda`
 * guarda a mudanca e o Salvar do topo leva todas; o Desfazer esta no aviso da lista.
 */

const CAMPO = "w-full rounded-md border border-borda bg-superficie px-2 py-1.5 text-sm outline-none transition-colors focus:border-acento";
const BOTAO = "rounded-md border border-borda bg-superficie px-2.5 py-1 text-xs font-medium transition-[background-color,scale] duration-150 hover:bg-fundo active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50";

/** O prazo e a observacao de um item da venda pronta: lidos por todos, editados por quem edita Vendas. */
export function ExtrasDoItem({ indice, item, podeEditar = false }) {
  const [aberto, setAberto] = useState(false);
  const [extras, mudarExtras, mudou] = useCampoDaVenda(`item:${indice}`, {
    observacao: item.observacaoDoItem ?? "",
    prontaEntrega: item.prontaEntrega !== false,
    prazoDiasUteis: item.prontaEntrega === false && Number(item.prazoDiasUteis) > 0 ? Number(item.prazoDiasUteis) : null,
  });
  const mudar = (campos) => {
    const novo = { ...extras, ...campos };
    mudarExtras(novo, !novo.prontaEntrega && !(novo.prazoDiasUteis > 0) ? `Informe os dias do prazo de ${item.titulo}.` : null);
  };
  const observacao = extras.observacao.trim();
  const temPrazo = !extras.prontaEntrega && extras.prazoDiasUteis > 0;

  return (
    <>
      <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-suave">
        {/* O prazo do item (24/12/2026): so o que nao e pronta entrega; o geral fica no cartao Dados para a NF. */}
        {temPrazo && <span className="tabular-nums">Prazo: {textoDoPrazo(extras)}</span>}
        {podeEditar && !aberto && (
          <>
            {/* "Adicionar OBS" embaixo do nome, como na proposta (pedido do dono em 24/12/2026); o prazo abre o mesmo quadro. */}
            <button type="button" onClick={() => setAberto(true)} title="Observação deste item: fica só no Rise (venda, PDF e link) e pode mudar mesmo depois da nota" className="font-medium text-acento hover:underline">
              {observacao ? "Editar Observações" : "+ Adicionar Observações"}
            </button>
            <button type="button" onClick={() => setAberto(true)} title="Prazo deste item, em dias corridos: fica só no Rise e pode mudar mesmo depois da nota" className="font-medium text-acento hover:underline">
              Alterar prazo
            </button>
          </>
        )}
        {mudou && !aberto && <span className="text-amber-700">Falta salvar</span>}
      </span>
      {!aberto && observacao && <p className="mt-1.5 rounded border border-amber-200 bg-amber-50 px-2 py-1 text-xs whitespace-pre-line text-amber-900">{observacao}</p>}
      {aberto && (
        <div className="mt-1.5 space-y-1.5 rounded-md border border-amber-200 bg-amber-50/60 p-2">
          <textarea
            rows={2}
            maxLength={500}
            value={extras.observacao}
            autoFocus
            onChange={(evento) => mudar({ observacao: evento.target.value })}
            placeholder="Observação deste item (aparece no PDF e no link)"
            aria-label={`Observação de ${item.titulo}`}
            className={`${CAMPO} resize-y text-xs`}
          />
          <div className="flex flex-wrap items-center gap-2">
            <select value={extras.prontaEntrega ? "pronta" : "dias"} onChange={(evento) => mudar(evento.target.value === "dias" ? { prontaEntrega: false, prazoDiasUteis: 5 } : { prontaEntrega: true, prazoDiasUteis: null })} aria-label={`Prazo de ${item.titulo}`} className={`${CAMPO} w-auto text-xs`}>
              <option value="pronta">Pronta entrega</option>
              <option value="dias">Dias corridos</option>
            </select>
            {!extras.prontaEntrega && (
              <input inputMode="numeric" value={extras.prazoDiasUteis ?? ""} onChange={(evento) => mudar({ prazoDiasUteis: Number(evento.target.value.replace(/\D/g, "").slice(0, 3)) || null })} aria-label={`Dias corridos de ${item.titulo}`} className={`${CAMPO} w-16 text-xs tabular-nums`} />
            )}
            <button type="button" onClick={() => setAberto(false)} title="Fecha o quadro; o que mudou vai no Salvar da venda" className={`${BOTAO} ml-auto`}>
              Fechar
            </button>
          </div>
        </div>
      )}
    </>
  );
}

/** A garantia da venda: texto para quem le, campo para quem edita Vendas (vai no Salvar da venda). */
export function GarantiaDaVenda({ garantia = null, podeEditar = false }) {
  const [texto, mudar] = useCampoDaVenda("garantia", garantia ?? "");
  if (!podeEditar) return garantia;
  return (
    <span className="flex flex-wrap items-center gap-2">
      <input list="garantias-da-venda-pronta" value={texto} maxLength={120} onChange={(evento) => mudar(evento.target.value)} placeholder="Escolha ou digite a garantia" aria-label="Garantia" className={`${CAMPO} max-w-56`} />
      <datalist id="garantias-da-venda-pronta">
        {GARANTIAS_DA_PROPOSTA.map((opcao) => (
          <option key={opcao} value={opcao} />
        ))}
      </datalist>
    </span>
  );
}

/**
 * O campo Vendedor, igual ao da proposta (pedido do dono em 24/12/2026): a mesma lista, e da para digitar outro nome.
 * So o campo: na venda nova ele e do formulario; na venda que ja existe e o `VendedorDaVenda`.
 */
export function CampoDoVendedor({ valor, aoMudar, desabilitado = false, id = "vendedor-da-venda", emLinha = false }) {
  // No topo da venda o campo fica numa linha so, com o rotulo ao lado (pedido do dono em 24/12/2026).
  if (emLinha) {
    return (
      <span className="flex items-center gap-2">
        <label htmlFor={id} className="text-sm whitespace-nowrap text-suave">
          Vendedor
        </label>
        <span className="block w-60">
          <CampoDoVendedor valor={valor} aoMudar={aoMudar} desabilitado={desabilitado} id={id} />
        </span>
      </span>
    );
  }
  return (
    <>
      <input id={id} list={`${id}-opcoes`} value={valor} maxLength={120} disabled={desabilitado} onChange={(evento) => aoMudar(evento.target.value)} placeholder="Escolha ou digite o vendedor" aria-label="Vendedor" className={`${CAMPO} max-w-56 disabled:bg-fundo disabled:text-suave`} />
      <datalist id={`${id}-opcoes`}>
        {VENDEDORES_DA_PROPOSTA.map((opcao) => (
          <option key={opcao} value={opcao} />
        ))}
      </datalist>
    </>
  );
}

/** O vendedor da venda que ja existe: so no Rise (PDF e link), em qualquer canal e depois da nota; vai no Salvar da venda. */
export function VendedorDaVenda({ vendedor = null, podeEditar = false, emLinha = false }) {
  const [texto, mudar] = useCampoDaVenda("vendedor", vendedor ?? "");
  if (podeEditar) return <CampoDoVendedor valor={texto} aoMudar={mudar} emLinha={emLinha} />;
  if (!emLinha || !vendedor) return vendedor;
  return (
    <span className="text-sm whitespace-nowrap">
      <span className="text-suave">Vendedor</span> {vendedor}
    </span>
  );
}

/** O cadeado no titulo do cartao que nao muda mais, com o motivo na dica (regra 8: a recusa diz por que). */
export function Travado({ motivo }) {
  return (
    <span title={motivo} aria-label={`Não pode ser alterado: ${motivo}`} className="inline-flex items-center gap-1 text-xs text-suave">
      <Lock size={13} aria-hidden="true" /> Travado
    </span>
  );
}
