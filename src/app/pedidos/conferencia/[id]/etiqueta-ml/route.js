import { recusarRota, sessaoDeAcessos } from "@/lib/acessos/servidor";
import { etiquetaDoMLParaImprimir } from "@/lib/conferencia/paraImprimir";

// O PDF e baixado do ML a cada pedido, com o envio como esta naquele instante.
export const dynamic = "force-dynamic";

const CABECALHOS_DE_TEXTO = { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };

/**
 * A etiqueta 10x15 do Mercado Livre da venda, aberta pelo botao Imprimir etiqueta da conferencia. O Rise so baixa o PDF do ML
 * e o serve; a etiqueta so passa a contar como impressa depois do PDF baixado (`etiquetaDoMLParaImprimir`). Mesmo acesso da
 * compra da etiqueta, o que a acao `imprimirEtiquetaAcao` ja exige.
 */
export async function GET(_requisicao, { params }) {
  const sessao = await sessaoDeAcessos().catch(() => null);
  // As duas permissoes, como a acao `imprimirEtiquetaAcao`: quem so compra etiqueta nao marca impressa pela URL.
  if (!sessao?.pode("acao.envios.comprarEtiqueta", "executar") || !sessao.pode("acao.pedidos.conferir", "executar")) return recusarRota();
  const { id } = await params;
  const r = await etiquetaDoMLParaImprimir(id, { login: sessao.login ?? null });
  if (!r.ok) return new Response(r.erro, { status: 409, headers: CABECALHOS_DE_TEXTO });
  const nome = `Etiqueta-ML-${String(r.numeroDaVenda ?? "venda").replace(/[^A-Za-z0-9-]+/g, "")}.pdf`;
  return new Response(r.bytes, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Length": String(r.bytes.length),
      "Content-Disposition": `inline; filename="${nome}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
