import { situacaoDeEstoque } from "@/lib/estoqueDoConcorrente";

/**
 * Os fornecedores de um item do estudo, para a bolha do "Vale importar?" (pedido do dono em 06/12/2026): o importado
 * pode sair mais caro que o fornecedor atual e ainda compensar, porque o atual esta sem estoque. Puro (sem banco).
 */

/**
 * O estoque do vinculo pela ultima varredura do fornecedor (o que `estoqueDosFornecedores` devolve), na regra da aba
 * Fornecedores (`situacaoDeEstoque`). Sem saldo mas com unidades a chegar vira "a-chegar". Sem leitura: "nao-informado".
 * @returns {{ estoque: "em-estoque"|"sem-estoque"|"a-chegar"|"fora-da-coleta"|"nao-informado", quantidade: number|null, aChegar: number|null }}
 */
export function estoqueDoVinculo(lido) {
  if (!lido) return { estoque: "nao-informado", quantidade: null, aChegar: null };
  const estado = situacaoDeEstoque(lido);
  const aChegar = lido.aChegar > 0 ? lido.aChegar : null;
  return {
    estoque: estado === "sem-estoque" && aChegar ? "a-chegar" : estado,
    quantidade: lido.quantidade > 0 ? lido.quantidade : null,
    aChegar,
  };
}

/**
 * Ate `maximo` fornecedores, do menor para o maior custo (sem custo no fim). O atual (padrao do produto) entra sempre:
 * fora dos mais baratos, toma o lugar do ultimo.
 * @param {Array<{ nome: string, custo: number|null, atual: boolean }>} lista
 */
export function escolherFornecedores(lista, maximo = 3) {
  const ordenados = [...(lista ?? [])].sort((a, b) => (a.custo ?? Infinity) - (b.custo ?? Infinity));
  const escolhidos = ordenados.slice(0, maximo);
  const atual = ordenados.find((f) => f.atual);
  if (atual && !escolhidos.includes(atual)) escolhidos[escolhidos.length - 1] = atual;
  return escolhidos;
}

/**
 * O fornecedor contra o custo importado do estudo. "acima": comprar dele sai mais caro que importar; "abaixo": sai mais
 * barato. Diferenca menor que meio centavo e "igual".
 * A `fracao` e QUANTO O IMPORTADO CUSTA A MAIS (ou a menos) QUE O FORNECEDOR, sobre o custo do fornecedor (pedido do dono
 * em 06/12/2026, Opcao 1: "gostaria de saber quanto mais caro esta o produto importado em relacao aos outros
 * fornecedores"): importado R$14,66 contra a Fortek a R$7,84 = importado +87%. Ate ali era a diferenca sobre o importado
 * (a Fortek 47% abaixo), que o dono conferiu na calculadora e nao era a pergunta dele.
 * @returns {{ direcao: "acima"|"abaixo"|"igual", fracao: number } | null}
 */
export function contraOEstudo(custo, importado) {
  if (!(custo > 0) || !(importado > 0)) return null;
  const diferenca = custo - importado;
  if (Math.abs(diferenca) < 0.005) return { direcao: "igual", fracao: 0 };
  return { direcao: diferenca > 0 ? "acima" : "abaixo", fracao: Math.abs(diferenca) / custo };
}

/**
 * Os concorrentes que vendem ABAIXO do custo importado e estao em estoque, do mais barato, ate `maximo` (pedido do dono
 * em 06/12/2026, Opcao 2: aparecem na bolha do "Vale importar?" e acendem o "!" do item). O preco e o de venda deles, o
 * NORMAL (regra do projeto): abaixo do custo importado, a loja nao compete com eles nem vendendo sem lucro. "Nao
 * informado" fica de fora: o dono pediu os que "tenham em estoque".
 * @param {Array<{ nome: string, preco: number|null, estoque: string }>} lista
 */
export function concorrentesMaisBaratos(lista, importado, maximo = 3) {
  if (!(importado > 0)) return [];
  return (lista ?? [])
    .filter((c) => c.estoque === "em-estoque" && contraOEstudo(c.preco, importado)?.direcao === "abaixo")
    .sort((a, b) => a.preco - b.preco)
    .slice(0, maximo);
}
