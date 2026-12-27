import { recusarRota, sessaoDeAcessos } from "@/lib/acessos/servidor";
import { danfeEmPdf, respostaDoDanfe } from "@/lib/compras/danfe/pdf";
import { prisma } from "@/lib/db";

/** O DANFE de uma nota recebida da SEFAZ, montado do XML na hora (nada e guardado). O mesmo acesso do XML. */
export async function GET(_requisicao, { params }) {
  const sessao = await sessaoDeAcessos().catch(() => null);
  if (!sessao?.pode("tela.compras.pedidos", "ver") || !sessao.pode("dado.custo", "ver")) return recusarRota();
  const { id } = await params;
  const nota = await prisma.notaRecebida.findUnique({ where: { id: String(id ?? "") }, select: { xml: true, canceladaEm: true } });
  if (!nota?.xml) return new Response("Não encontrado", { status: 404 });
  return respostaDoDanfe(await danfeEmPdf(nota.xml, { cancelada: Boolean(nota.canceladaEm) }));
}
