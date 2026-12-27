/**
 * Solta do pedido as notas da SEFAZ que casam com `onde`: voltam para "Sem pedido" e o CNPJ de faturamento que a ligacao
 * ensinou sai junto. Nao mexe no anexo. Fica num arquivo proprio porque `compras/banco.js` (Excluir nota, Excluir pedido) e
 * `sefaz/banco.js` (Desfazer) usam, e um importa o outro.
 */
export async function soltarNotas(tx, onde, { naoLigarSozinha = false } = {}) {
  const notas = await tx.notaRecebida.findMany({ where: { ...onde, situacao: "LIGADA" }, select: { id: true } });
  if (notas.length === 0) return;
  const ids = notas.map((nota) => nota.id);
  await tx.cnpjDeFaturamento.deleteMany({ where: { notaRecebidaId: { in: ids } } });
  await tx.notaRecebida.updateMany({
    where: { id: { in: ids } },
    data: { situacao: "PENDENTE", pedidoId: null, notaFiscalId: null, criouOAnexo: false, ligadaPor: null, ligadaEm: null, ligadaQuem: null, ...(naoLigarSozinha ? { naoLigarSozinha: true } : {}) },
  });
}
