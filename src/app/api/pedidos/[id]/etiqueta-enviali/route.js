import { recusarRota, sessaoDeAcessos } from "@/lib/acessos/servidor";
import { pdfDaEtiquetaDoEnviali } from "@/lib/frete/enviali";

/**
 * "Imprimir etiqueta" da venda da Loja Integrada (24/12/2026): o PDF da etiqueta do Enviali passa pelo Rise, porque o
 * Enviali exige o token da loja. Mesmo acesso da compra de etiqueta; a trava ENVIALI_ETIQUETA fechada devolve o motivo.
 */
export async function GET(_requisicao, { params }) {
  const sessao = await sessaoDeAcessos().catch(() => null);
  if (!sessao?.pode("acao.envios.comprarEtiqueta", "executar")) return recusarRota();
  const { id } = await params;
  const pdf = await pdfDaEtiquetaDoEnviali(String(id)).catch((erro) => ({ ok: false, erro: erro?.message ?? "Não foi possível ler o Enviali." }));
  if (!pdf.ok) return new Response(pdf.erro, { status: 409, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  return new Response(pdf.bytes, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Length": String(pdf.bytes.length),
      "Content-Disposition": `inline; filename="etiqueta-${String(pdf.numero).replace(/[^A-Za-z0-9-]+/g, "")}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
