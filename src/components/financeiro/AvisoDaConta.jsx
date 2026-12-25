import { avisoGrave } from "@/lib/financeiro/regras";

/** O "!" da conta. Vermelho so quando ha dinheiro do cliente para devolver. */
export default function AvisoDaConta({ aviso }) {
  const grave = avisoGrave(aviso);
  return (
    <span
      role="img"
      title={aviso.texto}
      aria-label={`Aviso: ${aviso.texto}`}
      className={`flex h-4 w-4 shrink-0 cursor-help items-center justify-center rounded-full text-[10px] leading-none font-bold ${grave ? "bg-red-600 text-white" : "bg-amber-400 text-amber-950"}`}
    >
      !
    </span>
  );
}
