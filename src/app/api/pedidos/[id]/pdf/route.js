import { recusarRota, sessaoDeAcessos } from "@/lib/acessos/servidor";
import { lerPedidoDeVenda } from "@/lib/pedidos/banco";
import { nomeDoPdfDaVenda, pdfDaVenda } from "@/lib/pedidos/documento";

/**
 * O PDF do pedido de venda para o cliente (24/12/2026), para quem ve Vendas. Gerado na hora a partir do banco; nada
 * fica gravado. Leva o que o cliente ja sabe da propria compra (nome, endereco, itens e valores), nunca custo ou lucro.
 */
export async function GET(_requisicao, { params }) {
  const sessao = await sessaoDeAcessos().catch(() => null);
  if (!sessao?.pode("tela.pedidos", "ver")) return recusarRota();
  const { id } = await params;
  const venda = await lerPedidoDeVenda(id);
  if (!venda) return new Response("Não encontrado", { status: 404 });
  const { bytes, assinado } = await pdfDaVenda(venda);
  return new Response(bytes, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Length": String(bytes.length),
      "Content-Disposition": `inline; filename="${nomeDoPdfDaVenda(venda, { assinado })}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
