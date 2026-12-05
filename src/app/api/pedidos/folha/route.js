import { recusarRota, sessaoDeAcessos } from "@/lib/acessos/servidor";
import { lerVendasDaFolha } from "@/lib/pedidos/folha/banco";
import { folhaPeloAcesso, montarFolha } from "@/lib/pedidos/folha/dados";
import { pdfDaFolha } from "@/lib/pedidos/folha/pdf";

// O PDF e montado a cada pedido, com o que o banco tem naquele instante.
export const dynamic = "force-dynamic";

/** "20261205-1830" em Sao Paulo, para o nome do arquivo. */
function carimbo(agora) {
  const partes = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(agora)
      .map((parte) => [parte.type, parte.value]),
  );
  return `${partes.year}${partes.month}${partes.day}-${partes.hour}${partes.minute}`;
}

/**
 * A folha de separacao em PDF das vendas pedidas em `?ids=a,b,c` (spec 2026-12-05-folha-de-separacao-design.md). SO LE:
 * abrir o mesmo endereco de novo nao marca nada; quem poe a venda "em separacao" e a acao do botao da lista. Venda que ja
 * saiu ou foi cancelada fica fora do papel. O endereco do cliente e a prateleira so saem para quem os ve na tela
 * (`dado.pessoalDoCliente` e `dado.localizacao`).
 */
export async function GET(requisicao) {
  const sessao = await sessaoDeAcessos().catch(() => null);
  if (!sessao?.pode("tela.pedidos", "ver")) return recusarRota();
  const ids = (new URL(requisicao.url).searchParams.get("ids") ?? "").split(",");
  const lido = await lerVendasDaFolha(ids);
  const { enviosDoRise, fotos } = lido;
  const { pedidos, produtosPorId } = folhaPeloAcesso(lido, (recurso, nivel) => sessao.pode(recurso, nivel));
  if (!pedidos.length) return new Response("Nenhuma venda para imprimir.", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "private, no-store" } });

  const agora = new Date();
  const bytes = await pdfDaFolha(montarFolha(pedidos, produtosPorId, { agora, enviosDoRise }), { fotos });
  return new Response(bytes, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Length": String(bytes.length),
      "Content-Disposition": `inline; filename="folha-de-separacao-${carimbo(agora)}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
