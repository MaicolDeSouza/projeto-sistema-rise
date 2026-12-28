import { recusarRota, sessaoDeAcessos } from "@/lib/acessos/servidor";
import { prisma } from "@/lib/db";
import { baixarDoML, destinoDaNF } from "@/lib/pedidos/nf";
import { arquivoDaNotaDoBling } from "@/lib/pedidos/notaGuardada";

/** So letras, numeros e hifen no nome do arquivo: o numero da NF vem do canal. */
const paraNome = (texto) => String(texto ?? "").replace(/[^A-Za-z0-9-]+/g, "").slice(0, 30) || "pedido";

/**
 * "Baixar NF" e "Baixar XML" da aba Nota fiscal (fase 2 dos Pedidos de venda, spec 5.8): `?tipo=pdf|xml`. O ML passa
 * pelo Rise (o documento exige o token do vendedor); a LI redireciona para o link dela. A do Bling sai do XML guardado no
 * Rise (`notaGuardada.js`), porque o link do PDF dele pede o CNPJ do cliente; o link so sobra quando o XML falha.
 */
export async function GET(requisicao, { params }) {
  const sessao = await sessaoDeAcessos().catch(() => null);
  if (!sessao?.pode("acao.pedidos.baixarNF", "executar")) return recusarRota();
  const { id } = await params;
  const tipo = new URL(requisicao.url).searchParams.get("tipo") === "xml" ? "xml" : "pdf";

  const pedido = await prisma.pedidoDeVenda.findUnique({ where: { id: String(id) }, select: { numero: true, nf: true } });
  if (!pedido) return new Response("Pedido não encontrado.", { status: 404 });

  const destino = destinoDaNF(pedido.nf, tipo);
  if (destino.erro) return new Response(destino.erro, { status: 404 });
  if (destino.tipo === "redirecionar") return Response.redirect(destino.url, 302);
  const nome = `NF-${paraNome(pedido.nf?.numero ?? pedido.numero)}.${tipo}`;

  if (destino.tipo === "rise") {
    const bytes = await arquivoDaNotaDoBling(pedido.nf, tipo).catch((erro) => {
      console.error("[pedidos] arquivo da nota do Bling", erro?.message ?? erro);
      return null;
    });
    if (!bytes) return destino.reserva ? Response.redirect(destino.reserva, 302) : new Response("Não foi possível ler a nota no Bling agora. Tente de novo em alguns minutos.", { status: 502, headers: { "Content-Type": "text/plain; charset=utf-8" } });
    return new Response(bytes, {
      headers: {
        "Content-Type": tipo === "xml" ? "application/xml; charset=utf-8" : "application/pdf",
        "Content-Length": String(bytes.length),
        // O PDF abre na aba, pronto para imprimir; o XML so baixa.
        "Content-Disposition": `${tipo === "xml" ? "attachment" : "inline"}; filename="${nome}"`,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
      },
    });
  }

  try {
    const { bytes, tipoDeConteudo } = await baixarDoML(destino.caminho);
    return new Response(bytes, {
      headers: {
        "Content-Type": tipoDeConteudo,
        "Content-Length": String(bytes.length),
        "Content-Disposition": `attachment; filename="${nome}"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (erro) {
    return new Response(erro?.message ?? "Não foi possível baixar do Mercado Livre.", { status: 502 });
  }
}
