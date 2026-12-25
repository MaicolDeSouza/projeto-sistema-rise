import { stat } from "node:fs/promises";
import path from "node:path";

import { recusarRota, sessaoDeAcessos } from "@/lib/acessos/servidor";
import { TIPO_POR_EXTENSAO, cabecalhoDeArquivo, fluxoDeArquivo } from "@/lib/arquivos";
import { prisma } from "@/lib/db";
import { caminhoDoAnexo } from "@/lib/financeiro/arquivos";
import { lerAnexoDaVenda } from "@/lib/pedidos/anexos";

/**
 * Um anexo de conta, com o nome real. O caminho sai do banco e passa pela validacao de `caminhoDoAnexo`; o navegador nunca
 * escolhe o arquivo. So PDF, JPG e PNG entram (conferidos pelos bytes), e o `nosniff` impede que virem outra coisa aqui.
 */
export async function GET(_requisicao, { params }) {
  const sessao = await sessaoDeAcessos().catch(() => null);
  if (!sessao?.pode("tela.financeiro.receber", "ver") || !sessao.pode("dado.financeiro", "ver")) return recusarRota();
  const { id } = await params;
  const anexo = await prisma.anexoDeConta.findUnique({ where: { id: String(id ?? "") } });
  if (!anexo) {
    // O comprovante do clipe da parcela mora na venda; aqui so sai o que tem parcela (os outros anexos dela nao sao da conta).
    const daVenda = await prisma.anexoDaVenda.findFirst({ where: { id: String(id ?? ""), grupo: "COMPROVANTE", parcela: { not: null }, pedidoId: { not: null } }, select: { id: true } });
    const lido = daVenda ? await lerAnexoDaVenda(daVenda.id) : null;
    if (!lido) return new Response("Não encontrado", { status: 404 });
    return new Response(lido.bytes, {
      headers: { "Content-Type": lido.tipo, "Content-Disposition": cabecalhoDeArquivo(lido.nomeOriginal, "inline"), "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
    });
  }

  try {
    const absoluto = caminhoDoAnexo(anexo);
    const info = await stat(absoluto);
    if (!info.isFile()) return new Response("Não encontrado", { status: 404 });
    return new Response(fluxoDeArquivo(absoluto), {
      headers: {
        "Content-Type": TIPO_POR_EXTENSAO[path.extname(absoluto)] ?? "application/octet-stream",
        "Content-Length": String(info.size),
        "Content-Disposition": cabecalhoDeArquivo(anexo.nomeOriginal, "inline"),
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (erro) {
    if (erro.code === "ENOENT") return new Response("Não encontrado", { status: 404 });
    throw erro;
  }
}
