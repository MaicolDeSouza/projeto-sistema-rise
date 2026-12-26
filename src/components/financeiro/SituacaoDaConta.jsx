import { situacaoDaConta } from "@/lib/financeiro/regras";
import { dataBR } from "@/lib/propostas/regras";

const PONTO = { vermelho: "bg-red-600", ambar: "bg-amber-500", cinza: "bg-slate-400", azul: "bg-acento", verde: "bg-emerald-600" };
const TEXTO = { vermelho: "font-medium text-red-700", ambar: "text-amber-700", cinza: "text-suave", azul: "text-texto", verde: "text-emerald-700" };

/** O ponto de cor e o texto da situacao; o texto sempre junto, porque a cor sozinha nao chega a todo mundo. `recebidaEm`: o dia, na parcela; o ano so quando e outro (com ele o texto nao cabe na coluna). */
export default function SituacaoDaConta({ conta, hoje, recebidaEm = null }) {
  const { chave, texto, tom } = situacaoDaConta(conta, hoje);
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5">
      <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${PONTO[tom]}`} />
      <span className={`truncate ${TEXTO[tom]} ${chave === "CANCELADA" ? "line-through" : ""}`}>{chave === "RECEBIDA" && recebidaEm ? `${texto} em ${recebidaEm.slice(0, 4) === hoje.slice(0, 4) ? dataBR(recebidaEm).slice(0, 5) : dataBR(recebidaEm)}` : texto}</span>
    </span>
  );
}
