"use client";

/**
 * Pecas que a proposta e a venda dividem (pedidos do dono em 24/12/2026): a escolha "R$ ou %" igual a da Entrada do
 * Pagamento, usada no desconto do item e no desconto geral, e o quadro dos Totais (o desconto geral numa linha discreta e,
 * numa faixa que as envolve, as linhas Subtotal, Desconto e Frete, sempre a vista).
 */

const CAMPO = "w-full rounded-md border border-borda bg-white px-2 py-1 text-sm disabled:bg-fundo disabled:text-suave";

/** Os dois botoezinhos "R$ | %" (um radiogroup de verdade: as setas e o leitor de tela entendem). */
export function RealOuPercentual({ tipo, aoMudar, editar = true, rotulo, className = "" }) {
  return (
    <span className={`inline-flex shrink-0 rounded-md border border-borda p-0.5 ${className}`} role="radiogroup" aria-label={rotulo}>
      {[
        ["VALOR", "R$"],
        ["PERCENTUAL", "%"],
      ].map(([valor, texto]) => (
        <button
          key={valor}
          type="button"
          role="radio"
          aria-checked={tipo === valor}
          disabled={!editar}
          onClick={() => tipo !== valor && aoMudar(valor)}
          className={`rounded px-1.5 py-0.5 text-xs font-medium transition-colors disabled:cursor-not-allowed ${tipo === valor ? "bg-acento text-white" : "text-suave hover:text-texto"}`}
        >
          {texto}
        </button>
      ))}
    </span>
  );
}

/**
 * O lado esquerdo do cartao Totais. `linhas` = [[rotulo, texto]] da faixa (Subtotal, Desconto, Frete); `children` = o que
 * a tela quiser mostrar abaixo da faixa (prazo e lucro da proposta).
 */
export function QuadroDosTotais({ tipo, valor, aoMudarTipo, aoMudarValor, aoSair, editar = true, erro = null, linhas, idDoCampo, children }) {
  return (
    <div className="max-w-80 space-y-2 text-sm">
      <div className="flex items-center justify-between gap-3">
        <label htmlFor={idDoCampo} className="text-xs font-medium whitespace-nowrap text-suave">
          Desconto geral
        </label>
        <span className="flex items-center gap-1.5">
          <RealOuPercentual tipo={tipo} aoMudar={aoMudarTipo} editar={editar} rotulo="Desconto geral em" />
          <input
            id={idDoCampo}
            inputMode="decimal"
            value={valor}
            disabled={!editar}
            placeholder={tipo === "PERCENTUAL" ? "0" : "0,00"}
            aria-invalid={Boolean(erro)}
            title={erro ?? undefined}
            onChange={(evento) => aoMudarValor(evento.target.value.replace(/[^\d.,]/g, "").slice(0, 12))}
            onBlur={aoSair}
            className={`${CAMPO} w-24 text-right tabular-nums ${erro ? "border-rose-400" : ""}`}
          />
        </span>
      </div>
      {erro && <p className="text-right text-xs text-rose-600">{erro}</p>}
      <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-0.5 rounded-md border border-borda bg-fundo/50 px-3 py-2.5 tabular-nums">
        {linhas.map(([rotulo, texto]) => (
          <div key={rotulo} className="contents">
            <dt className="text-suave">{rotulo}</dt>
            <dd className="text-right">{texto}</dd>
          </div>
        ))}
      </dl>
      {children}
    </div>
  );
}
