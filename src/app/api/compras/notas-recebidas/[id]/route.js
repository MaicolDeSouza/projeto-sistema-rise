import { recusarRota, sessaoDeAcessos } from "@/lib/acessos/servidor";
import { cabecalhoDeArquivo } from "@/lib/arquivos";
import { prisma } from "@/lib/db";

/** O XML de uma nota recebida da SEFAZ, sempre como download em texto puro (o mesmo cuidado da nota anexada no pedido). */
export async function GET(_requisicao, { params }) {
  const sessao = await sessaoDeAcessos().catch(() => null);
  // O XML traz os precos de compra: quem nao ve custo nao o baixa.
  if (!sessao?.pode("tela.compras.pedidos", "ver") || !sessao.pode("dado.custo", "ver")) return recusarRota();
  const { id } = await params;
  const nota = await prisma.notaRecebida.findUnique({ where: { id: String(id ?? "") }, select: { chave: true, xml: true } });
  if (!nota?.xml) return new Response("Não encontrado", { status: 404 });
  return new Response(nota.xml, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Content-Disposition": cabecalhoDeArquivo(`NFe${nota.chave}.xml`, "attachment"),
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    },
  });
}
