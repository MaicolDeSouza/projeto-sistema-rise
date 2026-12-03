import { conferirChaveDaImpressora } from "@/lib/etiquetas/chave";
import { registrarSinal } from "@/lib/etiquetas/fila";

export const dynamic = "force-dynamic";

/**
 * O sinal de vida do programa de impressao do PC (`npm run impressao:pc`), com a versao e as impressoras do Windows dele.
 * Autenticado pela chave da impressora, sem sessao: o programa nao tem o login do Rise.
 */
export async function POST(requisicao) {
  const chave = await conferirChaveDaImpressora(requisicao);
  if (!chave.ok) return Response.json({ erro: chave.erro }, { status: chave.status });
  const corpo = await requisicao.json().catch(() => ({}));
  await registrarSinal({ versao: corpo?.versao, impressoras: corpo?.impressoras });
  return Response.json({ ok: true });
}
