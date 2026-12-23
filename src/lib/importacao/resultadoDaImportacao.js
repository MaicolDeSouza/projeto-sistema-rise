import { margemSemImposto } from "@/lib/margem";

/**
 * "Se fechar esta importacao" (pedido do dono em 06/12/2026, Opcao 1): o faturamento, o custo, o lucro e o % final de
 * vender tudo o que o estudo traz pelo preco de venda de hoje no Rise. Puro (sem banco).
 *
 * - Faturamento: quantidade x fator x preco de venda (o fator passa a unidade do fornecedor para a do Rise: pacote de 10).
 * - Custo: o "Pesa no total" do item (custo por peca x quantidade, com frete, impostos e despesas do cenario e regime).
 * - % = MARGEM, lucro / faturamento (desde 23/12/2026; era o markup sobre o custo), a mesma conta da bolha do "Vale importar?". Nao
 *   desconta comissao, frete ao cliente nem imposto da venda.
 * - Item sem preco de venda (ou sem custo calculado) sai das DUAS contas, para nao inflar nem afundar o resultado, e volta
 *   em `fora` para a tela dizer quais sao.
 *
 * @param {Array<{ id: string, descricao?: string, quantidade: number, fator?: number|null, venda: number|null, custo: number|null }>} itens
 * @returns {{ faturamento: number, custo: number, lucro: number, markup: number|null, contados: number,
 *   fora: Array<{ id: string, descricao?: string, motivo: "sem-venda"|"sem-custo" }> }}
 */
export function resultadoDaImportacao(itens) {
  let faturamento = 0;
  let custo = 0;
  let contados = 0;
  const fora = [];
  for (const item of itens ?? []) {
    if (!(item.venda > 0)) {
      fora.push({ id: item.id, descricao: item.descricao, motivo: "sem-venda" });
      continue;
    }
    if (!(item.custo > 0) || !(item.quantidade > 0)) {
      fora.push({ id: item.id, descricao: item.descricao, motivo: "sem-custo" });
      continue;
    }
    const fator = item.fator > 0 ? item.fator : 1;
    faturamento += item.quantidade * fator * item.venda;
    custo += item.custo;
    contados += 1;
  }
  // Centavos: a soma de muitos itens em ponto flutuante deixa resto (61200.00000001).
  faturamento = Math.round(faturamento * 100) / 100;
  custo = Math.round(custo * 100) / 100;
  const lucro = Math.round((faturamento - custo) * 100) / 100;
  return { faturamento, custo, lucro, markup: contados > 0 ? margemSemImposto(faturamento, custo) : null, contados, fora };
}
