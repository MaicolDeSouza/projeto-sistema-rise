"use client";

import { useState, useTransition } from "react";

import { salvarObservacoesAcao } from "@/app/pedidos/acoes";

const MAXIMO = 500;
// A contagem so aparece perto do teto: longe dele e ruido (regra 2 do padrao visual).
const AVISAR_A_PARTIR_DE = 400;

/**
 * As observacoes da venda na aba Dados do cliente (05/12/2026): a do cliente (o que ele escreveu ao comprar na Loja
 * Integrada), so para ler, e a do Rise, que quem edita Vendas escreve. Desde 24/12/2026 (pedido do dono: "esse campo
 * nao existe mais") a do Rise nao e mais o "recado para quem separa": e a observacao interna da venda que nao se edita
 * (ML, LI, Bling com nota), fica so no Rise e NAO sai na folha de separacao; a do cliente continua saindo. Salvar
 * devolve o texto de antes, e o Desfazer o regrava. Quem nao edita le o texto; sem nenhuma, nao desenha nada.
 */
export default function ObservacoesDaVenda({ pedidoId, doCliente = null, doRise = null, podeEditar = false }) {
  // `salvo` e o que esta no banco pelo que esta tela sabe: o botao Salvar so acende com o texto diferente dele.
  const [salvo, setSalvo] = useState(doRise ?? "");
  const [texto, setTexto] = useState(doRise ?? "");
  const [aviso, setAviso] = useState(null);
  const [erro, setErro] = useState(null);
  const [ocupado, iniciar] = useTransition();

  function gravar(novo, depois) {
    setErro(null);
    iniciar(async () => {
      const resposta = await salvarObservacoesAcao(pedidoId, novo);
      if (!resposta?.ok) {
        setErro(resposta?.erro ?? "Não foi possível salvar.");
        return;
      }
      const gravado = novo.trim();
      setSalvo(gravado);
      setTexto(gravado);
      depois(resposta.anterior ?? "");
    });
  }

  // Envio manual: o React 19 limparia a caixa depois de uma action de formulario.
  function salvar(evento) {
    evento.preventDefault();
    gravar(texto, (anterior) => setAviso({ anterior }));
  }

  if (!podeEditar) {
    if (!doCliente && !salvo) return null;
    return (
      <div className="space-y-1.5 font-normal whitespace-pre-line">
        {doCliente && (
          <p>
            <span className="text-suave">Cliente:</span> {doCliente}
          </p>
        )}
        {salvo && <p>{salvo}</p>}
      </div>
    );
  }

  const mudou = texto.trim() !== salvo;
  return (
    <form onSubmit={salvar} className="space-y-2 font-normal">
      {doCliente && (
        <p className="whitespace-pre-line">
          <span className="text-suave">Cliente:</span> {doCliente}
        </p>
      )}
      <textarea
        value={texto}
        onChange={(evento) => {
          setTexto(evento.target.value);
          setAviso(null);
        }}
        rows={2}
        maxLength={MAXIMO}
        aria-label="Observações da venda"
        placeholder="Observações internas"
        className="block w-full resize-y rounded-md border border-borda bg-superficie px-3 py-2 text-sm transition-[border-color,box-shadow] duration-150 outline-none placeholder:text-suave focus:border-acento focus:ring-2 focus:ring-acento/20"
      />
      <div className="flex min-h-8 items-center gap-3 text-sm">
        <button
          type="submit"
          disabled={!mudou || ocupado}
          title={mudou ? undefined : "Nada a salvar"}
          className="rounded-md border border-borda bg-superficie px-3 py-1.5 text-sm font-medium transition-[background-color,scale] duration-150 hover:bg-fundo active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50 disabled:active:scale-100"
        >
          Salvar
        </button>
        {aviso && !mudou && (
          <span role="status" className="inline-flex items-center gap-1 text-suave">
            Observações salvas
            <button type="button" onClick={() => gravar(aviso.anterior, () => setAviso(null))} disabled={ocupado} className="rounded px-2 py-1 font-semibold text-acento hover:bg-fundo disabled:opacity-50">
              Desfazer
            </button>
          </span>
        )}
        {erro && (
          <span role="alert" className="text-red-700">
            {erro}
          </span>
        )}
        {texto.length >= AVISAR_A_PARTIR_DE && (
          <span className="ml-auto text-xs text-suave tabular-nums">
            {texto.length}/{MAXIMO}
          </span>
        )}
      </div>
    </form>
  );
}
