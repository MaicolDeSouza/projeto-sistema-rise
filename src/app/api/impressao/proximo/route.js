import { conferirChaveDaImpressora } from "@/lib/etiquetas/chave";
import { pegarProximoTrabalho } from "@/lib/etiquetas/fila";

export const dynamic = "force-dynamic";

/**
 * O proximo trabalho da fila para o programa de impressao do PC: 204 quando nao ha nada, senao os bytes prontos na
 * linguagem da impressora (base64). Pegar marca o trabalho como IMPRIMINDO; ele nunca volta a fila sozinho.
 */
export async function GET(requisicao) {
  const chave = await conferirChaveDaImpressora(requisicao);
  if (!chave.ok) return Response.json({ erro: chave.erro }, { status: chave.status });
  const trabalho = await pegarProximoTrabalho(new Date());
  if (!trabalho) return new Response(null, { status: 204 });
  return Response.json({ id: trabalho.id, impressora: trabalho.impressora, bytes: trabalho.bytes.toString("base64") });
}
