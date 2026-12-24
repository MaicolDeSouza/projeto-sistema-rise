import { nomeDoPdfDaVenda, pdfDaVenda } from "@/lib/pedidos/documento";
import { vendaPelaChavePublica } from "@/lib/pedidos/linkPublico";

/** O PDF do pedido de venda pelo link publico (24/12/2026): quem autoriza e a CHAVE do link, a mesma da pagina. */
export async function GET(_requisicao, { params }) {
  const { chave } = await params;
  const venda = await vendaPelaChavePublica(chave);
  if (!venda) return new Response("Pedido não encontrado.", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
  const { bytes, assinado } = await pdfDaVenda(venda);
  return new Response(bytes, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Length": String(bytes.length),
      "Content-Disposition": `attachment; filename="${nomeDoPdfDaVenda(venda, { assinado })}"`,
      "Referrer-Policy": "no-referrer",
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
}
