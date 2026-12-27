"use client";

import AnexosDaVenda from "./AnexosDaVenda";
import { useVendaAberta } from "./VendaAberta";

/**
 * Aba Anexos da venda (24/12/2026, pedido do dono): os tres quadros (OC do cliente, Comprovante de pagamento e Geral), onde
 * se anexa e se exclui em venda de qualquer canal. Na venda que veio de proposta, os arquivos dela aparecem dentro dos mesmos
 * quadros (27/12/2026; ate ali ficavam num quadro "Da proposta" a parte), lidos a cada abertura, sem copia.
 */
export default function AbaAnexos({ pedido, podeEditar = false }) {
  // A lista e a da venda aberta: o comprovante posto pelo clipe da parcela aparece aqui na hora.
  const venda = useVendaAberta();
  return <AnexosDaVenda dono={{ pedido: pedido.id }} anexos={venda.anexos} daProposta={pedido.proposta} podeEditar={podeEditar} aoMudar={venda.setAnexos} />;
}
