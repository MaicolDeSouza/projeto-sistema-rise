"use client";

import { FileText } from "lucide-react";

import AnexosDaVenda from "./AnexosDaVenda";
import { dataCompleta } from "./formato";
import { useVendaAberta } from "./VendaAberta";

const TAMANHO = (bytes) => (bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1).replace(".", ",")} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

/**
 * Aba Anexos da venda (24/12/2026, pedido do dono): os tres grupos da venda (OC do cliente, Comprovante de pagamento e
 * Diversos), onde se anexa e se exclui em venda de qualquer canal, e, na venda que veio de proposta, o grupo "Da
 * proposta" (30/11/2026: lidos dela a cada abertura, sem copia; anexar e excluir esses e la, na proposta).
 */
export default function AbaAnexos({ pedido, podeEditar = false }) {
  // A lista e a da venda aberta: o comprovante posto pelo clipe da parcela aparece aqui na hora.
  const venda = useVendaAberta();
  const proposta = pedido.proposta;
  const daProposta = [...(proposta?.anexos ?? [])].sort((a, b) => (a.tipo === "OC" ? 0 : 1) - (b.tipo === "OC" ? 0 : 1));
  return (
    <div className="space-y-4">
      <AnexosDaVenda dono={{ pedido: pedido.id }} anexos={venda.anexos} podeEditar={podeEditar} aoMudar={venda.setAnexos} />
      {proposta && (
        <div className="rounded-md border border-borda">
          <div className="flex items-center justify-between gap-2 border-b border-borda bg-fundo px-3 py-1.5">
            <span className="text-xs font-semibold">
              Da proposta {proposta.numero} <span className="font-normal text-suave tabular-nums">({daProposta.length})</span>
            </span>
            <a href={`/propostas/${proposta.numero}`} className="text-xs text-acento hover:underline">
              Anexar na proposta
            </a>
          </div>
          {daProposta.length === 0 ? (
            <p className="px-3 py-2.5 text-sm text-suave">Nenhum anexo na proposta.</p>
          ) : (
            <ul className="divide-y divide-borda px-3">
              {daProposta.map((anexo) => (
                <li key={anexo.id} className="flex items-center gap-3 py-2">
                  <FileText size={15} aria-hidden="true" className="shrink-0 text-suave" />
                  <a href={`/api/propostas/anexos/${anexo.id}`} target="_blank" rel="noopener" className="min-w-0 flex-1 truncate text-sm font-medium text-acento hover:underline" title={anexo.nomeOriginal}>
                    {anexo.nomeOriginal}
                  </a>
                  {anexo.tipo === "OC" && <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-xs font-semibold text-emerald-800">OC</span>}
                  <span className="shrink-0 text-xs text-suave tabular-nums">{TAMANHO(anexo.tamanho)}</span>
                  <span className="shrink-0 text-xs text-suave tabular-nums">{dataCompleta(anexo.criadoEm)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
