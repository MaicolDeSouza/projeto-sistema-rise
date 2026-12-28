import { salvarCustoDoFreteManual, salvarExtrasDaVenda, salvarObservacoes } from "@/lib/pedidos/banco";
import { prisma } from "@/lib/db";
import { desfazerFreteCombinado, salvarFreteCombinado } from "@/lib/pedidos/alterarFrete";
import { desfazerPagamentoCombinado, salvarPagamentoCombinado } from "@/lib/pedidos/alterarPagamento";

/**
 * O que o Salvar unico da venda grava so no Rise (pedido do dono em 25/12/2026: "tudo que for alterado na venda deve usar um
 * unico botao de salvar"). `mudancas` traz so o que mudou: `observacoes`, `vendedor`, `emailsNf`, `garantia`, `semNf`,
 * `custoDoFrete`, `frete` e `pagamento` (com o codigo, `alterarFrete.js` e `alterarPagamento.js`) e `itens` ([{ indice, observacao, prontaEntrega, prazoDiasUteis }]). Cada uma passa pela sua funcao de sempre.
 *
 * Uma recusada devolve as que ja entraram ao que eram: a tela diz "nao foi salvo" e isso precisa ser verdade.
 * @returns {Promise<{ ok: true, anterior: object } | { ok: false, erro: string }>} `anterior` e o que o Desfazer regrava.
 */
export async function salvarNoRise(id, mudancas, { quem = null } = {}) {
  const venda = await prisma.pedidoDeVenda.findUnique({ where: { id: String(id ?? "") }, select: { id: true, extrasDoRise: true, observacoes: true, custoDoFreteManual: true } });
  if (!venda) return { ok: false, erro: "Venda não encontrada." };
  const passos = [];
  for (const campo of ["vendedor", "emailsNf", "garantia"]) if (typeof mudancas?.[campo] === "string") passos.push(() => salvarExtrasDaVenda(venda.id, { [campo]: mudancas[campo] }));
  if (typeof mudancas?.semNf === "boolean") passos.push(() => salvarExtrasDaVenda(venda.id, { semNf: mudancas.semNf }));
  for (const item of Array.isArray(mudancas?.itens) ? mudancas.itens.slice(0, 200) : []) passos.push(() => salvarExtrasDaVenda(venda.id, { item }));
  if (typeof mudancas?.observacoes === "string") passos.push(() => salvarObservacoes(venda.id, mudancas.observacoes));
  if (mudancas && "custoDoFrete" in mudancas) passos.push(() => salvarCustoDoFreteManual(venda.id, mudancas.custoDoFrete));
  // Por ultimo: recusado, nada dele ficou gravado e so os outros voltam atras. A chave guarda o `em` para o Desfazer.
  const combinado = (chave, gravar) => {
    if (mudancas?.[chave] && typeof mudancas[chave] === "object") passos.push(async () => ({ ...(await gravar(venda.id, mudancas[chave], { quem })), chave }));
  };
  combinado("frete", salvarFreteCombinado);
  combinado("pagamento", salvarPagamentoCombinado);
  if (!passos.length) return { ok: false, erro: "Nada a salvar." };

  // So o que este Salvar toca: o Desfazer nao pode apagar o que outra pessoa mudou nos outros campos.
  const anterior = {
    ...(["vendedor", "emailsNf", "garantia", "semNf", "itens"].some((campo) => campo in mudancas) ? { extras: venda.extrasDoRise ?? null } : {}),
    ...("observacoes" in mudancas ? { observacoes: venda.observacoes ?? "" } : {}),
    ...("custoDoFrete" in mudancas ? { custoDoFrete: venda.custoDoFreteManual === null ? null : Number(venda.custoDoFreteManual) } : {}),
  };
  for (const [indice, passo] of passos.entries()) {
    const feito = await passo();
    if (feito.ok) {
      if (feito.chave) anterior[feito.chave] = feito.em;
      continue;
    }
    if (indice > 0) await desfazerNoRise(venda.id, anterior);
    return { ok: false, erro: feito.erro };
  }
  return { ok: true, anterior };
}

/** O Desfazer do Salvar: devolve o que havia antes dele (so as partes que ele tocou). */
export async function desfazerNoRise(id, anterior) {
  const passos = [];
  // Primeiro o que pode ser recusado (parcela recebida depois): sem ele, nada volta.
  if (typeof anterior?.pagamento === "string") passos.push(() => desfazerPagamentoCombinado(id, { em: anterior.pagamento }));
  if (typeof anterior?.frete === "string") passos.push(() => desfazerFreteCombinado(id, { em: anterior.frete }));
  if (anterior && "extras" in anterior) passos.push(() => salvarExtrasDaVenda(id, { tudo: anterior.extras ?? null }));
  if (typeof anterior?.observacoes === "string") passos.push(() => salvarObservacoes(id, anterior.observacoes));
  if (anterior && "custoDoFrete" in anterior) passos.push(() => salvarCustoDoFreteManual(id, anterior.custoDoFrete));
  if (!passos.length) return { ok: false, erro: "Nada a desfazer." };
  for (const passo of passos) {
    const feito = await passo();
    if (!feito.ok) return feito;
  }
  return { ok: true };
}
