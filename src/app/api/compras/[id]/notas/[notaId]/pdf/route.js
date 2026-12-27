import { readFile } from "node:fs/promises";

import { recusarRota, sessaoDeAcessos } from "@/lib/acessos/servidor";
import { caminhoDaNotaFiscal } from "@/lib/compras/arquivos";
import { danfeEmPdf, respostaDoDanfe } from "@/lib/compras/danfe/pdf";
import { prisma } from "@/lib/db";

/** O DANFE do XML anexado num pedido de compra, montado na hora. O mesmo acesso do arquivo anexado. */
export async function GET(_requisicao, { params }) {
  const sessao = await sessaoDeAcessos().catch(() => null);
  if (!sessao?.pode("tela.compras.pedidos", "ver")) return recusarRota();
  const { id, notaId } = await params;
  const nota = await prisma.notaFiscalCompra.findFirst({
    where: { id: String(notaId ?? ""), pedidoId: String(id ?? "") },
    select: { pedidoId: true, arquivo: true, recebida: { select: { canceladaEm: true } } },
  });
  if (!nota?.arquivo.endsWith(".xml")) return new Response("Não encontrado", { status: 404 });
  try {
    const xml = await readFile(caminhoDaNotaFiscal(nota.pedidoId, nota.arquivo), "utf8");
    return respostaDoDanfe(await danfeEmPdf(xml, { cancelada: Boolean(nota.recebida?.canceladaEm) }));
  } catch (erro) {
    if (erro.code === "ENOENT") return new Response("Não encontrado", { status: 404 });
    throw erro;
  }
}
