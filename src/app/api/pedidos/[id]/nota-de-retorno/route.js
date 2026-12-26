import { recusarRota, sessaoDeAcessos } from "@/lib/acessos/servidor";
import { lerXmlDaNotaDeRetorno } from "@/lib/pedidos/notaDeRetorno";

/** O XML da nota de retorno guardado na venda (26/12/2026). Mesmo acesso do XML da nota de venda. */
export async function GET(_requisicao, { params }) {
  const sessao = await sessaoDeAcessos().catch(() => null);
  if (!sessao?.pode("acao.pedidos.baixarNF", "executar")) return recusarRota();
  const nota = await lerXmlDaNotaDeRetorno((await params).id);
  if (!nota?.xml) return new Response("Esta venda não tem o XML da nota de retorno.", { status: 404 });
  const numero = String(nota.numero ?? "").replace(/[^A-Za-z0-9-]+/g, "");
  return new Response(nota.xml, {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Content-Disposition": `attachment; filename="NF-retorno-${numero || "sem-numero"}.xml"`,
      // O arquivo veio de fora: o navegador so o baixa, nunca o abre como pagina.
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    },
  });
}
