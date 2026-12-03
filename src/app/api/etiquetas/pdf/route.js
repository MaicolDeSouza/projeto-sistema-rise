import { recusarRota, sessaoDeAcessos } from "@/lib/acessos/servidor";
import { prisma } from "@/lib/db";
import { lerConfigDeEtiquetas, medidasDaConfig } from "@/lib/etiquetas/config";
import { pdfDasEtiquetas } from "@/lib/etiquetas/desenho";
import { dadosParaDesenho } from "@/lib/etiquetas/saquinhos";

export const dynamic = "force-dynamic";

/**
 * O PDF de reserva das etiquetas (`?ids=a,b`): a mesma imagem da impressao direta, uma pagina por linha do rolo. Para quando o
 * programa do PC esta fora do ar. Baixar conta como imprimir: quem ainda nao tinha `impressoEm` ganha agora (por isso pede
 * editar, como o Imprimir). O cancelado fica de fora.
 */
export async function GET(requisicao) {
  const sessao = await sessaoDeAcessos().catch(() => null);
  if (!sessao?.pode("tela.estoque.etiquetas", "editar")) return recusarRota();

  const pedidos = (new URL(requisicao.url).searchParams.get("ids") ?? "").split(",").map((id) => id.trim()).filter(Boolean).slice(0, 500);
  const validos = pedidos.length
    ? await prisma.saquinho.findMany({ where: { id: { in: pedidos }, canceladoEm: null }, select: { id: true } })
    : [];
  if (!validos.length) return new Response("Nenhum saquinho para imprimir.", { status: 404 });

  const config = await lerConfigDeEtiquetas();
  const etiquetas = await dadosParaDesenho(validos.map((s) => s.id));
  const bytes = await pdfDasEtiquetas(etiquetas, medidasDaConfig(config));
  await prisma.saquinho.updateMany({ where: { id: { in: etiquetas.map((e) => e.id) }, impressoEm: null }, data: { impressoEm: new Date() } });

  const nome = `etiquetas-${etiquetas[0].sku.replace(/[^A-Za-z0-9_-]+/g, "-")}-lote-${etiquetas[0].lote}.pdf`;
  return new Response(bytes, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Length": String(bytes.length),
      "Content-Disposition": `inline; filename="${nome}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
