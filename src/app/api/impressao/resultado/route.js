import { conferirChaveDaImpressora } from "@/lib/etiquetas/chave";
import { registrarResultado } from "@/lib/etiquetas/fila";

export const dynamic = "force-dynamic";

/** O que a impressora fez com o trabalho (`{ id, ok, erro }`), devolvido pelo programa de impressao do PC. */
export async function POST(requisicao) {
  const chave = await conferirChaveDaImpressora(requisicao);
  if (!chave.ok) return Response.json({ erro: chave.erro }, { status: chave.status });
  const corpo = await requisicao.json().catch(() => ({}));
  const resultado = await registrarResultado(corpo?.id, { ok: corpo?.ok === true, erro: corpo?.erro });
  if (!resultado.ok) return Response.json({ erro: resultado.erro }, { status: resultado.status });
  return Response.json({ ok: true });
}
