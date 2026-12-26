import { stat } from "node:fs/promises";
import path from "node:path";

import { recusarRota, sessaoDeAcessos } from "@/lib/acessos/servidor";
import { TIPO_POR_EXTENSAO, cabecalhoDeArquivo, fluxoDeArquivo } from "@/lib/arquivos";
import { prisma } from "@/lib/db";
import { caminhoDoAnexoAPagar } from "@/lib/financeiro/pagar/arquivos";

/**
 * Um anexo de conta a pagar, com o nome real. O caminho sai do banco e passa pela validacao de `caminhoDoAnexoAPagar`; o
 * navegador nunca escolhe o arquivo. So PDF, JPG e PNG entram (conferidos pelos bytes), e o `nosniff` impede que virem
 * outra coisa aqui.
 */
export async function GET(_requisicao, { params }) {
  const sessao = await sessaoDeAcessos().catch(() => null);
  if (!sessao?.pode("tela.financeiro.pagar", "ver") || !sessao.pode("dado.financeiro", "ver")) return recusarRota();
  const { id } = await params;
  const anexo = await prisma.anexoDeContaAPagar.findUnique({ where: { id: String(id ?? "") } });
  if (!anexo) return new Response("Não encontrado", { status: 404 });

  try {
    const absoluto = caminhoDoAnexoAPagar(anexo);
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
