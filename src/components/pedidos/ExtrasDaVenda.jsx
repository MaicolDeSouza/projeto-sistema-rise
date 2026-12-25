"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Lock } from "lucide-react";

import { salvarExtrasDaVendaAcao } from "@/app/pedidos/acoes";
import { GARANTIAS_DA_PROPOSTA, textoDoPrazo, VENDEDORES_DA_PROPOSTA } from "@/lib/propostas/regras";

/**
 * O que so o Rise guarda da venda e continua editavel depois da nota fiscal e em qualquer canal (pedido do dono em
 * 24/12/2026): a observacao e o prazo de cada item, e a garantia. Nada disto vai ao Bling, ao ML ou a LI: aparece na
 * venda, no PDF e no link publico. Cada gravacao devolve o que havia antes, e o Desfazer o regrava (toda acao com desfazer).
 */

const CAMPO = "w-full rounded-md border border-borda bg-superficie px-2 py-1.5 text-sm outline-none transition-colors focus:border-acento";
const BOTAO = "rounded-md border border-borda bg-superficie px-2.5 py-1 text-xs font-medium transition-[background-color,scale] duration-150 hover:bg-fundo active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50";

export function useGravarExtras(pedidoId) {
  const router = useRouter();
  const [erro, setErro] = useState(null);
  const [anterior, setAnterior] = useState(undefined);
  const [ocupado, iniciar] = useTransition();
  const gravar = (mudanca, depois = () => {}) => {
    setErro(null);
    iniciar(async () => {
      const resposta = await salvarExtrasDaVendaAcao(pedidoId, mudanca).catch(() => null);
      if (!resposta?.ok) return setErro(resposta?.erro ?? "Não foi possível salvar.");
      // `undefined` = sem Desfazer a oferecer (acabou de desfazer); nulo e um valor valido (a venda nao guardava nada).
      setAnterior("tudo" in mudanca ? undefined : (resposta.anterior ?? null));
      depois();
      router.refresh();
    });
  };
  return { gravar, erro, ocupado, anterior, desfazer: () => gravar({ tudo: anterior }) };
}

export function Salvo({ gravacao, texto = "Salvo" }) {
  if (gravacao.erro)
    return (
      <span role="alert" className="text-xs text-red-700">
        {gravacao.erro}
      </span>
    );
  if (gravacao.anterior === undefined) return null;
  return (
    <span role="status" className="inline-flex items-center gap-1 text-xs text-suave">
      {texto}
      <button type="button" onClick={gravacao.desfazer} disabled={gravacao.ocupado} className="rounded px-1.5 py-0.5 font-semibold text-acento hover:bg-fundo disabled:opacity-50">
        Desfazer
      </button>
    </span>
  );
}

/** O prazo e a observacao de um item da venda pronta: lidos por todos, editados por quem edita Vendas. */
export function ExtrasDoItem({ pedidoId, indice, item, podeEditar = false }) {
  const [aberto, setAberto] = useState(false);
  const [observacao, setObservacao] = useState(item.observacaoDoItem ?? "");
  const [comPrazo, setComPrazo] = useState(item.prontaEntrega === false);
  const [dias, setDias] = useState(item.prazoDiasUteis ? String(item.prazoDiasUteis) : "");
  const gravacao = useGravarExtras(pedidoId);
  const temPrazo = item.prontaEntrega === false && Number(item.prazoDiasUteis) > 0;

  function abrir() {
    setObservacao(item.observacaoDoItem ?? "");
    setComPrazo(item.prontaEntrega === false);
    setDias(item.prazoDiasUteis ? String(item.prazoDiasUteis) : "");
    setAberto(true);
  }
  const salvar = () => gravacao.gravar({ item: { indice, observacao, prontaEntrega: !comPrazo, prazoDiasUteis: comPrazo ? Number(dias) : null } }, () => setAberto(false));

  return (
    <>
      <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-suave">
        {/* O prazo do item (24/12/2026): so o que nao e pronta entrega; o geral fica no cartao Dados para a NF. */}
        {temPrazo && <span className="tabular-nums">Prazo: {textoDoPrazo(item)}</span>}
        {podeEditar && !aberto && (
          <>
            {/* "Adicionar OBS" embaixo do nome, como na proposta (pedido do dono em 24/12/2026); o prazo abre o mesmo quadro. */}
            <button type="button" onClick={abrir} title="Observação deste item: fica só no Rise (venda, PDF e link) e pode mudar mesmo depois da nota" className="font-medium text-acento hover:underline">
              {item.observacaoDoItem ? "Editar Observações" : "+ Adicionar Observações"}
            </button>
            <button type="button" onClick={abrir} title="Prazo deste item, em dias corridos: fica só no Rise e pode mudar mesmo depois da nota" className="font-medium text-acento hover:underline">
              Alterar prazo
            </button>
          </>
        )}
        <Salvo gravacao={gravacao} />
      </span>
      {!aberto && item.observacaoDoItem && <p className="mt-1.5 rounded border border-amber-200 bg-amber-50 px-2 py-1 text-xs whitespace-pre-line text-amber-900">{item.observacaoDoItem}</p>}
      {aberto && (
        <div className="mt-1.5 space-y-1.5 rounded-md border border-amber-200 bg-amber-50/60 p-2">
          <textarea
            rows={2}
            maxLength={500}
            value={observacao}
            autoFocus
            onChange={(evento) => setObservacao(evento.target.value)}
            placeholder="Observação deste item (aparece no PDF e no link)"
            aria-label={`Observação de ${item.titulo}`}
            className={`${CAMPO} resize-y text-xs`}
          />
          <div className="flex flex-wrap items-center gap-2">
            <select value={comPrazo ? "dias" : "pronta"} onChange={(evento) => (setComPrazo(evento.target.value === "dias"), evento.target.value === "dias" && !dias && setDias("5"))} aria-label={`Prazo de ${item.titulo}`} className={`${CAMPO} w-auto text-xs`}>
              <option value="pronta">Pronta entrega</option>
              <option value="dias">Dias corridos</option>
            </select>
            {comPrazo && <input inputMode="numeric" value={dias} onChange={(evento) => setDias(evento.target.value.replace(/\D/g, "").slice(0, 3))} aria-label={`Dias corridos de ${item.titulo}`} className={`${CAMPO} w-16 text-xs tabular-nums`} />}
            <button type="button" onClick={salvar} disabled={gravacao.ocupado} className={`${BOTAO} ml-auto border-acento text-acento`}>
              {gravacao.ocupado ? "Salvando…" : "Salvar"}
            </button>
            <button type="button" onClick={() => setAberto(false)} disabled={gravacao.ocupado} className={BOTAO}>
              Cancelar
            </button>
          </div>
        </div>
      )}
    </>
  );
}

/** A garantia da venda no cartao Dados para a NF: texto para quem le, campo com Salvar para quem edita Vendas. */
export function GarantiaDaVenda({ pedidoId, garantia = null, podeEditar = false }) {
  const [texto, setTexto] = useState(garantia ?? "");
  const gravacao = useGravarExtras(pedidoId);
  if (!podeEditar) return garantia;
  const mudou = texto.trim() !== (garantia ?? "");
  return (
    <span className="flex flex-wrap items-center gap-2">
      <input list="garantias-da-venda-pronta" value={texto} maxLength={120} onChange={(evento) => setTexto(evento.target.value)} placeholder="Escolha ou digite a garantia" aria-label="Garantia" className={`${CAMPO} max-w-56`} />
      <datalist id="garantias-da-venda-pronta">
        {GARANTIAS_DA_PROPOSTA.map((opcao) => (
          <option key={opcao} value={opcao} />
        ))}
      </datalist>
      {mudou && (
        <button type="button" onClick={() => gravacao.gravar({ garantia: texto })} disabled={gravacao.ocupado} className={`${BOTAO} border-acento text-acento`}>
          {gravacao.ocupado ? "Salvando…" : "Salvar"}
        </button>
      )}
      {!mudou && <Salvo gravacao={gravacao} texto="Garantia salva" />}
    </span>
  );
}

/**
 * O campo Vendedor, igual ao da proposta (pedido do dono em 24/12/2026): a mesma lista, e da para digitar outro nome.
 * So o campo: na venda nova ele e do formulario; na venda que ja existe, o `VendedorDaVenda` salva na hora.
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

/** O vendedor da venda que ja existe: so no Rise (PDF e link), em qualquer canal e depois da nota; Salvar e Desfazer. */
export function VendedorDaVenda({ pedidoId, vendedor = null, podeEditar = false, emLinha = false }) {
  const [texto, setTexto] = useState(vendedor ?? "");
  const gravacao = useGravarExtras(pedidoId);
  if (!podeEditar) {
    if (!emLinha || !vendedor) return vendedor;
    return (
      <span className="text-sm whitespace-nowrap">
        <span className="text-suave">Vendedor</span> {vendedor}
      </span>
    );
  }
  const mudou = texto.trim() !== (vendedor ?? "");
  return (
    <span className="flex flex-wrap items-center gap-2">
      <CampoDoVendedor valor={texto} aoMudar={setTexto} emLinha={emLinha} />
      {mudou && (
        <button type="button" onClick={() => gravacao.gravar({ vendedor: texto })} disabled={gravacao.ocupado} className={`${BOTAO} border-acento text-acento`}>
          {gravacao.ocupado ? "Salvando…" : "Salvar"}
        </button>
      )}
      {!mudou && <Salvo gravacao={gravacao} texto="Vendedor salvo" />}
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
