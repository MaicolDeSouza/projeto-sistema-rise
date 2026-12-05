import { recusarRota, sessaoDeAcessos } from "@/lib/acessos/servidor";
import { listarAnexos } from "@/lib/importacao/anexos";
import { lerEstudo } from "@/lib/importacao/banco";
import { pdfDoEstudo } from "@/lib/importacao/exportar";

export const dynamic = "force-dynamic";

/**
 * O PDF do estudo GRAVADO (a tela so liga o botao com o estudo salvo). Leva custo da mercadoria: o mesmo acesso da
 * pagina, `tela.compras.importacao` em ver e `dado.custo` em ver. Gerado na hora; nada fica gravado.
 */
export async function GET(_requisicao, { params }) {
  const sessao = await sessaoDeAcessos().catch(() => null);
  if (!sessao?.pode("tela.compras.importacao", "ver") || !sessao.pode("dado.custo", "ver")) return recusarRota();
  const { id } = await params;
  const lido = await lerEstudo(id);
  if (!lido) return new Response("Não encontrado", { status: 404 });
  const bytes = await pdfDoEstudo(lido, { anexos: await listarAnexos(lido.estudo.id) });
  return new Response(bytes, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Length": String(bytes.length),
      "Content-Disposition": `inline; filename="EI-${String(lido.estudo.numero).padStart(4, "0")}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
