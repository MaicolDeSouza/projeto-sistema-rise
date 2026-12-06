import { recusarRota, sessaoDeAcessos } from "@/lib/acessos/servidor";
import { arquivoDaNotaDaConferencia } from "@/lib/conferencia/paraImprimir";

export const dynamic = "force-dynamic";

/** So letras, numeros e hifen no nome do arquivo: o numero vem do XML que a pessoa anexou. */
const paraNome = (texto) => String(texto ?? "").replace(/[^A-Za-z0-9-]+/g, "").slice(0, 30) || "nota";

/**
 * Os arquivos da nota informada pelo XML (Task 3c), que nao tem link no canal: `?tipo=pdf` abre inline para imprimir e
 * `?tipo=xml` baixa como `NF-<numero>.xml`. O arquivo sai da conferencia do endereco (`arquivosDaNota`: so vale com a chave
 * da nota atual da venda); nenhuma chave nem caminho da consulta e lido.
 */
export async function GET(requisicao, { params }) {
  const sessao = await sessaoDeAcessos().catch(() => null);
  if (!sessao?.pode("acao.pedidos.conferir", "executar")) return recusarRota();
  const { id } = await params;
  const xml = new URL(requisicao.url).searchParams.get("tipo") === "xml";
  const arquivo = await arquivoDaNotaDaConferencia(id, xml ? "xml" : "pdf");
  if (!arquivo) return new Response("Arquivo da nota não encontrado.", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "private, no-store" } });
  return new Response(arquivo.bytes, {
    headers: {
      "Content-Type": xml ? "application/xml; charset=utf-8" : "application/pdf",
      "Content-Length": String(arquivo.bytes.length),
      "Content-Disposition": xml ? `attachment; filename="NF-${paraNome(arquivo.numero)}.xml"` : `inline; filename="NF-${paraNome(arquivo.numero)}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
