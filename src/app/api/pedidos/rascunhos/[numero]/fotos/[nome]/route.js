import { recusarRota, sessaoDeAcessos } from "@/lib/acessos/servidor";
import { prisma } from "@/lib/db";
import { NOME_DA_FOTO, lerFotoDoItem } from "@/lib/pedidos/rascunho/fotos";

/** A foto do item sem cadastro de um rascunho de venda, para a tela (so quem edita vendas, como a propria tela). */
export async function GET(_requisicao, { params }) {
  const sessao = await sessaoDeAcessos().catch(() => null);
  if (!sessao?.pode("acao.pedidos.editar", "executar")) return recusarRota();
  const { numero, nome } = await params;
  if (!NOME_DA_FOTO.test(nome ?? "")) return new Response("Não encontrado", { status: 404 });
  const rascunho = await prisma.rascunhoDeVenda.findUnique({ where: { numero: Number(numero) || 0 }, select: { id: true } });
  const bytes = rascunho ? await lerFotoDoItem(rascunho.id, nome) : null;
  if (!bytes) return new Response("Não encontrado", { status: 404 });
  return new Response(bytes, {
    headers: { "Content-Type": "image/jpeg", "Content-Length": String(bytes.length), "Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff" },
  });
}
