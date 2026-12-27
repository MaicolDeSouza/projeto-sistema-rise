import { prisma } from "@/lib/db";
import { prazoDoPedido } from "@/lib/compras/aliexpress/regras";
import { STATUS_A_CAMINHO, faltaLancar, fatorDoItem, numeroDoPedido } from "@/lib/compras/regras";

/**
 * O "estoque virtual" de cada produto (pedido do dono em 07/11/2026: ao passar o mouse no estoque da lista de Produtos,
 * "quantos produtos estao no estoque virtual, ou seja que tem pedido de compra e logo abaixo a previsao de entrega
 * mostrando dias faltando para chegar"): o que falta lancar dos pedidos de compra ENVIADOS ou PARCIAIS (a mesma conta do
 * "a caminho" do Compras, em unidades do Rise: caixas x fator) e, por pedido, a previsao e o fornecedor.
 *
 * A previsao e a MESMA da lista de Compras (`prazoDoPedido`): no AliExpress, o fim da previsao dos pacotes; nos outros,
 * o envio mais o prazo do item. Ate 25/11/2026 so o prazo do item contava, e o pedido do AliExpress (que nao tem prazo por
 * item) aparecia "sem prazo no pedido" com a lista dizendo "11 dias (21/11 a 06/12)" (o PC-0043 do 121605).
 */

const DIA_MS = 24 * 60 * 60 * 1000;
const DIA_ISO = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" });
const DIA_MES = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit" });

/**
 * Os itens com `aCaminho` para a dica da Qtd. (venda e proposta, 27/12/2026): { quantidade, pedidos }, vazio quando nao ha
 * compra enviada. Nulo = a dica nao fala de compra: item sem produto, kit (o que se compra sao as pecas), login sem o
 * estoque exato (`pode` falso) ou falha na leitura, que nunca derruba a tela. `campo` = onde esta o id do produto.
 */
export async function comACaminho(itens, { pode = true, campo = "produtoId" } = {}) {
  const ids = [...new Set(itens.map((item) => item?.[campo]).filter(Boolean))];
  const semNada = () => itens.map((item) => ({ ...item, aCaminho: null }));
  if (!pode || !ids.length) return semNada();
  try {
    const [virtual, kits] = await Promise.all([estoqueVirtualDosProdutos(ids), prisma.produto.findMany({ where: { id: { in: ids }, tipo: "COMPOSICAO" }, select: { id: true } })]);
    const ehKit = new Set(kits.map((kit) => kit.id));
    return itens.map((item) => ({ ...item, aCaminho: !item?.[campo] || ehKit.has(item[campo]) ? null : (virtual.get(item[campo]) ?? { quantidade: 0, pedidos: [] }) }));
  } catch (erro) {
    console.error("[estoque virtual] itens", erro);
    return semNada();
  }
}

/** Dias de calendario (Sao Paulo) de `agora` ate `data`: 0 = hoje, negativo = atrasado. */
export function diasAte(data, agora = new Date()) {
  const dia = (valor) => Date.parse(`${DIA_ISO.format(valor)}T00:00:00Z`);
  return Math.round((dia(data) - dia(agora)) / DIA_MS);
}

/** "Em 10 dias", "Amanhã", "Hoje", "Atrasada 3 dias"; sem previsao, null. */
export function textoDaPrevisao(dias) {
  if (dias === null || dias === undefined) return null;
  if (dias > 1) return `Em ${dias} dias`;
  if (dias === 1) return "Amanhã";
  if (dias === 0) return "Hoje";
  return `Atrasada ${-dias} ${dias === -1 ? "dia" : "dias"}`;
}

/**
 * @param {string[]} ids os produtos da pagina
 * @returns {Promise<Map<string, { quantidade: number, pedidos: { codigo: string, fornecedor: string|null, quantidade: number, previsao: string|null, data: string|null, dias: number|null }[] }>>}
 *   so os produtos com algo a caminho; os pedidos na ordem da previsao (sem prazo por ultimo).
 */
export async function estoqueVirtualDosProdutos(ids, agora = new Date()) {
  const resultado = new Map();
  if (!ids?.length) return resultado;
  const itens = await prisma.itemDoPedidoDeCompra.findMany({
    where: { produtoId: { in: ids }, pedido: { status: { in: STATUS_A_CAMINHO } } },
    select: { produtoId: true, quantidade: true, quantidadeLancada: true, fator: true, prazoDias: true, pedido: {
        select: {
          numero: true,
          status: true,
          enviadoEm: true,
          fornecedor: { select: { nome: true } },
          aliexpress: { select: { pacotes: { select: { previsaoInicio: true, previsaoFim: true } } } },
        },
      },
    },
  });
  for (const item of itens) {
    const unidades = faltaLancar(item) * fatorDoItem(item);
    if (unidades <= 0) continue;
    const prazo = prazoDoPedido({
      status: item.pedido.status,
      enviadoEm: item.pedido.enviadoEm,
      prazosDosItens: [item.prazoDias],
      pacotes: item.pedido.aliexpress?.pacotes ?? [],
    });
    const chegada = prazo?.fim ?? null;
    const dias = chegada ? diasAte(chegada, agora) : null;
    const atual = resultado.get(item.produtoId) ?? { quantidade: 0, pedidos: [] };
    atual.quantidade += unidades;
    atual.pedidos.push({ codigo: numeroDoPedido(item.pedido.numero), fornecedor: item.pedido.fornecedor?.nome ?? null, quantidade: unidades, previsao: textoDaPrevisao(dias), data: chegada ? DIA_MES.format(chegada) : null, dias });
    resultado.set(item.produtoId, atual);
  }
  for (const valor of resultado.values()) valor.pedidos.sort((a, b) => (a.dias ?? Infinity) - (b.dias ?? Infinity));
  return resultado;
}
