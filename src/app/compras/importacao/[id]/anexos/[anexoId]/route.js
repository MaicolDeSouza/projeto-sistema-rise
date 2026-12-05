import { stat } from "node:fs/promises";
import path from "node:path";

import { recusarRota, sessaoDeAcessos } from "@/lib/acessos/servidor";
import { cabecalhoDeArquivo, fluxoDeArquivo } from "@/lib/arquivos";
import { prisma } from "@/lib/db";
import { caminhoDoAnexo, TIPO_DO_ANEXO } from "@/lib/importacao/anexos";

export const dynamic = "force-dynamic";

/**
 * Um anexo do estudo de importacao, com o nome real (mesmo acesso da pagina do estudo). `?baixar=1` baixa; sem ele o
 * navegador abre (PDF, imagem). O caminho sai do banco e passa por `caminhoDoAnexo`; o navegador nunca escolhe o arquivo.
 */
export async function GET(requisicao, { params }) {
  const sessao = await sessaoDeAcessos().catch(() => null);
  if (!sessao?.pode("tela.compras.importacao", "ver") || !sessao.pode("dado.custo", "ver")) return recusarRota();
  const { id, anexoId } = await params;
  const anexo = await prisma.anexoEstudoImportacao.findFirst({ where: { id: String(anexoId ?? ""), estudoId: String(id ?? "") } });
  if (!anexo) return new Response("Não encontrado", { status: 404 });
  try {
    const absoluto = caminhoDoAnexo(anexo.estudoId, anexo.arquivo);
    const info = await stat(absoluto);
    if (!info.isFile()) return new Response("Não encontrado", { status: 404 });
    const baixar = new URL(requisicao.url).searchParams.get("baixar") === "1";
    return new Response(fluxoDeArquivo(absoluto), {
      headers: {
        "Content-Type": TIPO_DO_ANEXO[path.extname(absoluto)] ?? "application/octet-stream",
        "Content-Length": String(info.size),
        "Content-Disposition": cabecalhoDeArquivo(anexo.nomeOriginal, baixar ? "attachment" : "inline"),
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
      },
    });
  } catch (erro) {
    if (erro.code === "ENOENT") return new Response("Não encontrado", { status: 404 });
    throw erro;
  }
}
