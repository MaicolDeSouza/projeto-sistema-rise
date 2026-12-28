import { Check } from "lucide-react";

/**
 * Passos lado a lado, ligados por uma linha (o "Status do envio" e o "Status da nota" da venda, desenho aprovado pelo
 * dono em 24/12/2026): verde com o visto = feito, vermelho com "!" = deu errado ali, cinza com o numero = ainda nao.
 * `passos`: [{ rotulo, feito, vermelho, detalhe, aoClicar, motivo, aoRecusar, dica }]. Com `aoClicar` o passo inteiro (bolinha e
 * nome) e um botao, azul enquanto nao foi feito (o envio marcado a mao; so a bolinha cinza era clicavel e ninguem achava, dono em
 * 28/12/2026); `motivo` o deixa parado e diz por que, e com `aoRecusar` o clique ainda responde, para o motivo aparecer na tela.
 * Estado e cor e icone, nunca so cor (o texto do passo diz qual e).
 */
function Passo({ passo, className, children }) {
  if (!passo.aoClicar) return <span aria-hidden="true" className={className}>{children}</span>;
  const recusado = Boolean(passo.motivo);
  return (
    <button
      type="button"
      onClick={recusado ? passo.aoRecusar : passo.aoClicar}
      disabled={recusado && !passo.aoRecusar}
      aria-disabled={recusado || undefined}
      title={passo.motivo ?? passo.dica}
      aria-label={passo.dica}
      // O `after` cobre o `li` (que e o `relative`), entao o nome tambem clica. Sem `relative` nem `scale` aqui: qualquer um dos
      // dois prenderia o `after` a bolinha, e o clique no nome se perderia no meio.
      className={`after:absolute after:inset-0 after:rounded-md focus-visible:ring-2 focus-visible:ring-acento focus-visible:ring-offset-2 focus-visible:outline-none ${recusado ? "cursor-not-allowed" : "cursor-pointer transition-shadow duration-150 hover:ring-2 hover:ring-acento hover:ring-offset-1"} ${className}`}
    >
      {children}
    </button>
  );
}

export default function PassosEmLinha({ passos, rotulo }) {
  return (
    <ol aria-label={rotulo} className="flex items-start">
      {passos.map((passo, indice) => {
        const antes = indice > 0 && passo.feito;
        const depois = indice < passos.length - 1 && passos[indice + 1].feito;
        const podeMarcar = Boolean(passo.aoClicar) && !passo.motivo && !passo.feito;
        return (
          <li key={passo.rotulo} className="relative flex min-w-0 flex-1 flex-col items-center text-center">
            <div className="flex w-full items-center">
              <span aria-hidden="true" className={`h-0.5 flex-1 ${indice === 0 ? "invisible" : antes ? "bg-emerald-500" : "bg-borda"}`} />
              <Passo
                passo={passo}
                className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] leading-none font-bold tabular-nums ${
                  passo.vermelho ? "bg-red-600 text-white" : passo.feito ? "bg-emerald-600 text-white" : podeMarcar ? "border border-acento bg-superficie text-acento" : "border border-borda bg-superficie text-suave"
                }`}
              >
                {passo.vermelho ? "!" : passo.feito ? <Check size={13} /> : indice + 1}
              </Passo>
              <span aria-hidden="true" className={`h-0.5 flex-1 ${indice === passos.length - 1 ? "invisible" : depois ? "bg-emerald-500" : "bg-borda"}`} />
            </div>
            <span className={`mt-1 px-1 text-xs text-balance ${passo.vermelho ? "font-semibold text-red-700" : passo.feito ? "font-medium text-texto" : podeMarcar ? "font-medium text-acento" : "text-suave"}`}>
              {passo.rotulo}
              <span className="sr-only">{passo.vermelho ? " (com problema)" : passo.feito ? " (feito)" : " (ainda não)"}</span>
            </span>
            {passo.detalhe && <span className="px-1 text-[11px] text-suave tabular-nums">{passo.detalhe}</span>}
          </li>
        );
      })}
    </ol>
  );
}
