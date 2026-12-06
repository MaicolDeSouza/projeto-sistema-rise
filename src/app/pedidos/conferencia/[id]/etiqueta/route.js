import { recusarRota, sessaoDeAcessos } from "@/lib/acessos/servidor";
import { etiquetaDoRiseDaConferencia } from "@/lib/conferencia/paraImprimir";

// O PDF e feito a cada pedido, com a venda como esta naquele instante.
export const dynamic = "force-dynamic";

/**
 * A etiqueta do Rise (10x15) da venda de motoboy ou retirada, aberta pelo botao Imprimir etiqueta da conferencia. A etiqueta
 * 10x15 do estoque baixa uma vez por conferencia (a segunda impressao nao baixa). 404 quando a venda nao tem esta etiqueta.
 */
export async function GET(_requisicao, { params }) {
  const sessao = await sessaoDeAcessos().catch(() => null);
  if (!sessao?.pode("acao.pedidos.conferir", "executar")) return recusarRota();
  const { id } = await params;
  const bytes = await etiquetaDoRiseDaConferencia(id);
  if (!bytes) return new Response("Esta venda não tem etiqueta do Rise.", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "private, no-store" } });
  return new Response(bytes, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Length": String(bytes.length),
      "Content-Disposition": 'inline; filename="etiqueta-do-rise.pdf"',
      "Cache-Control": "private, no-store",
    },
  });
}
