"use client";

import { useCampoDaVenda } from "./VendaAberta";

const MAXIMO = 500;
// A contagem so aparece perto do teto: longe dele e ruido (regra 2 do padrao visual).
const AVISAR_A_PARTIR_DE = 400;

/**
 * As observacoes da venda (05/12/2026): a do cliente (o que ele escreveu ao comprar na Loja Integrada), so para ler, e a do
 * Rise, que quem edita Vendas escreve. Desde 24/12/2026 (pedido do dono: "esse campo nao existe mais") a do Rise nao e mais o
 * "recado para quem separa": e a observacao interna da venda que nao se edita (ML, LI, Bling com nota), fica so no Rise e NAO
 * sai na folha de separacao; a do cliente continua saindo. Vai no Salvar da venda (25/12/2026: "as observacoes internas devem
 * ser salvas pelo salvar geral"). Quem nao edita le o texto; sem nenhuma, nao desenha nada.
 */
export default function ObservacoesDaVenda({ doCliente = null, doRise = null, podeEditar = false }) {
  const [texto, mudar] = useCampoDaVenda("observacoes", doRise ?? "");
  if (!podeEditar && !doCliente && !doRise) return null;
  return (
    <div className="space-y-2 font-normal whitespace-pre-line">
      {doCliente && (
        <p>
          <span className="text-suave">Cliente:</span> {doCliente}
        </p>
      )}
      {!podeEditar && doRise && <p>{doRise}</p>}
      {podeEditar && (
        <textarea
          value={texto}
          onChange={(evento) => mudar(evento.target.value)}
          rows={3}
          maxLength={MAXIMO}
          aria-label="Observações da venda"
          placeholder="Observações internas"
          className="block w-full resize-y rounded-md border border-borda bg-superficie px-3 py-2 text-sm transition-[border-color,box-shadow] duration-150 outline-none placeholder:text-suave focus:border-acento focus:ring-2 focus:ring-acento/20"
        />
      )}
      {podeEditar && texto.length >= AVISAR_A_PARTIR_DE && (
        <p className="text-right text-xs text-suave tabular-nums">
          {texto.length}/{MAXIMO}
        </p>
      )}
    </div>
  );
}
