import { situacaoFoiAceita } from "./pagoRegras";

const detalhe = (resposta) => resposta?.dados?.error?.fields?.map((f) => f.msg).filter(Boolean).join(" ") || resposta?.dados?.error?.description || resposta?.dados?.error?.message || "";

/**
 * O PATCH da situacao do pedido no Bling (o Confirmar venda libera com "Em andamento"; o "Marcar como entregue" usa "Atendido").
 * So o PATCH: as travas de escrita sao de quem chama. Devolve { ok } ou { ok: false, erro, semResposta } (sem resposta = pode
 * ter entrado: conferir no Bling).
 */
export async function trocarSituacaoNoBling(bling, blingId, situacao) {
  let resposta;
  try {
    resposta = await bling.patch(`/pedidos/vendas/${blingId}/situacoes/${situacao}`);
  } catch (erro) {
    return { ok: false, semResposta: true, erro: `Falha ao mudar a situação no Bling: ${erro?.message ?? erro}. Confira a venda no Bling.` };
  }
  if (situacaoFoiAceita(resposta)) return { ok: true };
  const texto = detalhe(resposta);
  return { ok: false, erro: `O Bling recusou a mudança de situação (HTTP ${resposta?.status ?? "?"}${texto ? `: ${texto}` : ""}).` };
}
