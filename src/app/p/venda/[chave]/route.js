import { dadosDoDocumentoDaVenda } from "@/lib/pedidos/documento";
import { vendaPelaChavePublica } from "@/lib/pedidos/linkPublico";
import { htmlDaProposta } from "@/lib/propostas/paginaPublica";

/**
 * O link publico da venda (24/12/2026): o cliente abre sem login, e quem autoriza e a CHAVE (43 caracteres aleatorios;
 * o Caddy so deixa passar esse formato). Le do banco a cada visita. A mesma pagina da proposta, com o conteudo do
 * pedido de venda; HTML sem script e sem nada de fora (CSP fechada).
 */
export async function GET(_requisicao, { params }) {
  const { chave } = await params;
  const venda = await vendaPelaChavePublica(chave);
  if (!venda) return new Response("Pedido não encontrado.", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
  const { empresa, extras } = await dadosDoDocumentoDaVenda(venda);
  return new Response(htmlDaProposta(null, empresa, { ...extras, baixar: { href: `/p/venda/${chave}/pdf`, rotulo: "Baixar PDF" } }), {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex, nofollow",
      "Referrer-Policy": "no-referrer",
      "Content-Security-Policy": "default-src 'none'; img-src data:; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    },
  });
}
