import { recusarRota, sessaoDeAcessos } from "@/lib/acessos/servidor";
import { etiquetasDoMLParaImprimir } from "@/lib/conferencia/paraImprimir";

// O PDF e baixado do ML a cada pedido, com os envios como estao naquele instante.
export const dynamic = "force-dynamic";

/**
 * As etiquetas do Mercado Livre de varias vendas num PDF so (`?ids=` das conferencias), abertas pelo "Imprimir N" da janela
 * Emitir etiquetas. O arquivo unico vem do proprio ML; as vendas so contam como impressas depois do PDF baixado. As duas
 * permissoes, como na rota de uma etiqueta so.
 */
export async function GET(requisicao) {
  const sessao = await sessaoDeAcessos().catch(() => null);
  if (!sessao?.pode("acao.envios.comprarEtiqueta", "executar") || !sessao.pode("acao.pedidos.conferir", "executar")) return recusarRota();
  const ids = (new URL(requisicao.url).searchParams.get("ids") ?? "").split(",").filter(Boolean);
  const r = await etiquetasDoMLParaImprimir(ids, { login: sessao.login ?? null });
  if (!r.ok) return new Response(r.erro, { status: 409, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
  return new Response(r.bytes, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Length": String(r.bytes.length),
      "Content-Disposition": `inline; filename="Etiquetas-ML-${r.quantas}.pdf"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
