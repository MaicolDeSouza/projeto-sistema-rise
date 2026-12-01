import { FileText } from "lucide-react";

import { dataCompleta } from "./formato";

const TAMANHO = (bytes) => (bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1).replace(".", ",")} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

/**
 * Aba Anexos (30/11/2026, pedido do dono): os anexos da proposta que gerou o pedido (a OC do cliente primeiro, depois os
 * gerais, como e-mails e a cotacao), lidos da proposta: anexar la ja aparece aqui. O download e o da proposta.
 */
export default function AbaAnexos({ proposta }) {
  const anexos = [...(proposta?.anexos ?? [])].sort((a, b) => (a.tipo === "OC" ? 0 : 1) - (b.tipo === "OC" ? 0 : 1));
  if (anexos.length === 0) {
    return (
      <p className="p-5 text-sm text-suave">
        A proposta {proposta?.numero} não tem anexos.{" "}
        <a href={`/propostas/${proposta?.numero}`} className="text-acento hover:underline">
          Anexar na proposta
        </a>
      </p>
    );
  }
  return (
    <ul className="max-w-3xl divide-y divide-borda px-5 py-2">
      {anexos.map((anexo) => (
        <li key={anexo.id} className="flex items-center gap-3 py-3">
          <FileText size={16} aria-hidden="true" className="shrink-0 text-suave" />
          <a href={`/api/propostas/anexos/${anexo.id}`} target="_blank" rel="noopener" className="min-w-0 flex-1 truncate text-[15px] font-medium text-acento hover:underline" title={anexo.nomeOriginal}>
            {anexo.nomeOriginal}
          </a>
          {anexo.tipo === "OC" && <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-xs font-semibold text-emerald-800">OC</span>}
          <span className="shrink-0 text-sm text-suave tabular-nums">{TAMANHO(anexo.tamanho)}</span>
          <span className="shrink-0 text-sm text-suave tabular-nums">{dataCompleta(anexo.criadoEm)}</span>
        </li>
      ))}
    </ul>
  );
}
