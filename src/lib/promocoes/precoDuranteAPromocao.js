import { prisma } from "@/lib/db";

/**
 * O dono muda o `precoVenda` ENQUANTO a promocao da Loja e balcao esta no ar (Foco 2 da revisao): a devolucao tem de mandar o
 * preco NOVO ao Bling, nao o de antes da promocao, que ja nao e o da tabela. Aqui so o `precoAntes.bling` acompanha; o Bling
 * segue no preco da promocao ate o fim (o Sincronizar le o preco em vigor, `normalizarDoRise`) e a Loja Integrada nao
 * depende disto: o worker so mexe no `promocional` dela, e o `cheio` e o proprio preco de tabela (o Sincronizar da LI manda o
 * novo, e o `promocional` volta como estava).
 *
 * So acompanha enquanto o Bling ainda nao foi devolvido: depois disso o preco de tabela ja esta la, e o `precoAntes` e historia.
 * Quem grava o `precoVenda` chama isto na mesma transacao (`cliente` = `tx`), para os dois nascerem juntos ou nenhum.
 *
 * @param {object} cliente prisma ou a transacao
 * @param {string} produtoId
 * @param {number|string|null} precoNovo o `precoVenda` que acabou de ser gravado
 * @returns {Promise<boolean>} true quando mexeu em alguma promocao
 */
export async function acompanharPrecoDeTabela(cliente = prisma, produtoId, precoNovo) {
  const numero = Number(precoNovo);
  if (!produtoId || !(numero > 0)) return false;
  const abertas = await cliente.promocao.findMany({
    where: { produtoId, grupo: "LOJA_BALCAO", situacao: { in: ["APLICANDO", "ATIVA", "DEVOLVENDO"] } },
    select: { id: true, precoAntes: true, passos: true },
  });
  let mexeu = false;
  for (const promocao of abertas) {
    const antes = promocao.precoAntes ?? {};
    // Sem `bling` no precoAntes o Bling nunca foi lido (a aplicacao ainda nao chegou la): quando chegar, le o preco dele.
    if (!Object.hasOwn(antes, "bling") || promocao.passos?.bling?.devolvidoEm) continue;
    if (Number(antes.bling) === numero) continue;
    await cliente.promocao.update({ where: { id: promocao.id }, data: { precoAntes: { ...antes, bling: Math.round(numero * 100) / 100 } } });
    mexeu = true;
  }
  return mexeu;
}
