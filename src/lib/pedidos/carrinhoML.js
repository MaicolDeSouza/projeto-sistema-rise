import { dinheiro } from "./normalizado";

/**
 * O carrinho do Mercado Livre como UMA venda (pedido do dono em 04/12/2026, spec 2026-12-04-carrinho-ml-uma-venda): o
 * comprador poe varios anuncios no carrinho, paga uma vez e o ML cria um pedido por anuncio, todos com o mesmo `pack_id`
 * e UM envio. Gravados um por um, cada pedido levava o frete inteiro do envio (o 900211_10 + 900211_20 de 04/12/2026 saiu
 * com R$13,71 em cada e lucro de -R$1,58 e R$1,47, quando o carrinho deu R$13,60) e Vendas mostrava dois envios.
 *
 * Puro: recebe os pedidos ja normalizados (`normalizarPedidoML`, cada um com o mesmo envio) e devolve um normalizado so,
 * com `idExterno = numero = packId`. O que e do envio (frete cobrado, custo da loja, rastreio) entra UMA vez; o que e do
 * pedido (itens com a comissao, pagamentos) e somado so dos pedidos ATIVOS.
 */

/** A situacao de um pedido dentro do carrinho: o devolvido e o cancelado saem da conta da venda. */
export function situacaoNoCarrinho(normalizado) {
  if (normalizado?.devolucao) return "DEVOLVIDO";
  if (String(normalizado?.statusDaOrigem ?? "") === "cancelled") return "CANCELADO";
  return "ATIVO";
}

const quando = (valor) => {
  const data = valor ? new Date(valor) : null;
  return data && !Number.isNaN(data.getTime()) ? data : null;
};

/**
 * Junta os pedidos de um carrinho. `pedidos` sao os normalizados (2 ou mais); `mercadoPago` e o resumo do Mercado Pago do
 * carrinho inteiro (ja calculado pela leitura com os pagamentos dos pedidos ativos e o do frete uma vez), ou null.
 */
export function mesclarCarrinhoML({ packId, pedidos, mercadoPago = null, mercadoPagoErro = null }) {
  const todos = [...(pedidos ?? [])].filter(Boolean).sort((a, b) => String(a.idExterno).localeCompare(String(b.idExterno)));
  if (todos.length === 0) throw new Error(`Carrinho ${packId} sem pedidos.`);
  const comSituacao = todos.map((n) => ({ n, situacao: situacaoNoCarrinho(n) }));
  const ativos = comSituacao.filter((p) => p.situacao === "ATIVO").map((p) => p.n);
  const devolvidos = comSituacao.filter((p) => p.situacao === "DEVOLVIDO").map((p) => p.n);
  // Sem ativo, a venda inteira e cancelada ou devolvida e guarda TODOS os itens (como a venda cancelada de um pedido so).
  const daConta = ativos.length > 0 ? ativos : todos;
  const base = ativos[0] ?? devolvidos[0] ?? todos[0];

  const itens = daConta.flatMap((n) => n.itens ?? []).map((item, indice) => ({ ...item, ordem: indice + 1 }));
  const totalProdutos = dinheiro(daConta.reduce((soma, n) => soma + Number(n.totais?.totalProdutos ?? 0), 0));
  const desconto = dinheiro(daConta.reduce((soma, n) => soma + Number(n.totais?.desconto ?? 0), 0));
  // O frete cobrado e do envio, o mesmo em todos os pedidos: uma vez so.
  const freteCobrado = dinheiro(base.totais?.freteCobrado ?? 0);

  // O retorno de um pedido devolvido com outros ainda ativos: o frete de volta e prejuizo da venda, somado ao da ida.
  let envio = { ...(base.envio ?? {}) };
  if (ativos.length > 0 && devolvidos.length > 0 && envio.custoDoVendedor !== null && envio.custoDoVendedor !== undefined) {
    const retornos = devolvidos.reduce((soma, n) => soma + Number(n.devolucao?.custoDoRetorno ?? 0), 0);
    envio = { ...envio, custoDoVendedor: dinheiro(Number(envio.custoDoVendedor) + retornos) };
  }
  const devolucao =
    ativos.length === 0 && devolvidos.length > 0
      ? {
          entregueEm: devolvidos.map((n) => quando(n.devolucao?.entregueEm)).filter(Boolean).sort((a, b) => b - a)[0] ?? null,
          custoDoRetorno: dinheiro(devolvidos.reduce((soma, n) => soma + Number(n.devolucao?.custoDoRetorno ?? 0), 0)),
        }
      : null;

  const datas = todos.map((n) => quando(n.dataDaVenda)).filter(Boolean).sort((a, b) => a - b);
  const atualizados = todos.map((n) => quando(n.atualizadoNaOrigemEm)).filter(Boolean).sort((a, b) => b - a);
  const porInstante = new Map();
  for (const passo of todos.flatMap((n) => n.historico ?? [])) {
    const em = quando(passo?.em);
    if (em) porInstante.set(`${em.toISOString()}|${passo.statusDaOrigem}`, { em, statusDaOrigem: passo.statusDaOrigem });
  }

  return {
    ...base,
    idExterno: String(packId),
    numero: String(packId),
    packId: String(packId),
    pedidosDoCarrinho: todos.map((n) => String(n.idExterno)),
    carrinho: comSituacao.map(({ n, situacao }) => ({
      pedido: String(n.idExterno),
      statusDaOrigem: n.statusDaOrigem ?? null,
      situacao,
      itens: (n.itens ?? []).map((item) => ({ titulo: item.titulo ?? "", quantidade: Number(item.quantidade ?? 0), total: Number(item.total ?? 0) })),
    })),
    dataDaVenda: datas[0] ?? base.dataDaVenda,
    atualizadoNaOrigemEm: atualizados[0] ?? base.atualizadoNaOrigemEm,
    statusDaOrigem: base.statusDaOrigem,
    statusDaOrigemDetalhe: base.statusDaOrigemDetalhe ?? null,
    tags: [...new Set(daConta.flatMap((n) => n.tags ?? []))],
    pagamento: daConta.flatMap((n) => n.pagamento ?? []),
    itens,
    totais: { totalProdutos, desconto, freteCobrado, total: dinheiro(totalProdutos + freteCobrado - desconto) },
    envio,
    devolucao,
    nf: todos.map((n) => n.nf).find(Boolean) ?? null,
    historico: [...porInstante.values()].sort((a, b) => a.em - b.em),
    mercadoPago,
    mercadoPagoErro,
  };
}

/**
 * O `where` do Prisma que acha a venda do ML pelo numero de um pedido do ML: o da venda de um pedido so, o do carrinho ou o
 * de qualquer pedido dentro dele (a reclamacao e a notificacao falam do pedido, a venda tem o numero do carrinho).
 */
export function ondeEstaOPedidoML(numero) {
  const n = String(numero);
  return { origem: "MERCADO_LIVRE", OR: [{ idExterno: n }, { pedidosDoCarrinho: { has: n } }] };
}

/** Os pagamentos do Mercado Pago do carrinho: os de cada pedido ativo e o do frete (o mesmo envio) uma vez so. */
export function mercadoPagoDoCarrinho(brutos) {
  const lidos = (brutos ?? []).filter(Boolean);
  if (lidos.length === 0) return null;
  const pagamentos = lidos.flatMap((b) => b.pagamentos ?? []);
  const frete = new Map();
  for (const p of lidos.flatMap((b) => b.frete ?? [])) if (p?.id) frete.set(String(p.id), p);
  const erro = lidos.map((b) => b.erro).find(Boolean) ?? null;
  return { pagamentos, frete: [...frete.values()], ...(erro ? { erro } : {}) };
}
