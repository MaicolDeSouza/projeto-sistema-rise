import { recusarRota, sessaoDeAcessos } from "@/lib/acessos/servidor";
import { listarAnexos } from "@/lib/importacao/anexos";
import { lerEstudo } from "@/lib/importacao/banco";
import { excelDoEstudo } from "@/lib/importacao/exportar";

export const dynamic = "force-dynamic";

/** O Excel do estudo GRAVADO, com o mesmo acesso da pagina e do PDF (leva o custo da mercadoria). */
export async function GET(_requisicao, { params }) {
  const sessao = await sessaoDeAcessos().catch(() => null);
  if (!sessao?.pode("tela.compras.importacao", "ver") || !sessao.pode("dado.custo", "ver")) return recusarRota();
  const { id } = await params;
  const lido = await lerEstudo(id);
  if (!lido) return new Response("Não encontrado", { status: 404 });
  const bytes = await excelDoEstudo(lido, { anexos: await listarAnexos(lido.estudo.id) });
  return new Response(bytes, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Length": String(bytes.length),
      "Content-Disposition": `attachment; filename="EI-${String(lido.estudo.numero).padStart(4, "0")}.xlsx"`,
      "Cache-Control": "private, no-store",
    },
  });
}
