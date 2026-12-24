import { recusarRota, sessaoDeAcessos } from "@/lib/acessos/servidor";
import { lerAnexoDaVenda } from "@/lib/pedidos/anexos";

/** Download de um anexo da venda (quem ve Vendas). O nome real volta no cabecalho; PDF e imagem abrem na aba. */
export async function GET(_requisicao, { params }) {
  const sessao = await sessaoDeAcessos().catch(() => null);
  if (!sessao?.pode("tela.pedidos", "ver")) return recusarRota();
  const { id } = await params;
  const anexo = await lerAnexoDaVenda(id);
  if (!anexo) return new Response("Não encontrado", { status: 404 });
  const nome = anexo.nomeOriginal.replace(/["\\\r\n]/g, "_");
  return new Response(anexo.bytes, {
    headers: {
      "Content-Type": anexo.tipo,
      "Content-Length": String(anexo.bytes.length),
      "Content-Disposition": `${/^(message|text)\/|ms-outlook/.test(anexo.tipo) ? "attachment" : "inline"}; filename="${nome.replace(/[^\x20-\x7e]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(nome)}`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
