import { prisma } from "@/lib/db";
import { clienteBling } from "@/lib/blingSync/cliente";
import { lerProposta } from "@/lib/propostas/banco";
import { enviarClienteAoBling } from "@/lib/propostas/cliente";
import { descontoDoItemEmReais, descontoEmReaisDosItens, diasDasParcelas, diferencaDasParcelasManuais, hojeEmSaoPaulo, inicioDosPrazos, itensComFreteDiluido, parcelasDoPagamento, prazoGeral, somarDiasUteis, textoDoPagamento, TEXTO_DO_FRETE } from "@/lib/propostas/regras";

/**
 * A proposta APROVADA vira pedido de venda no Bling (spec 2026-11-12, extra B). O pedido volta sozinho para Vendas pela
 * leitura do Bling a cada 5 min (lib/pedidos/), e a proposta guarda o id para nunca duplicar.
 *
 * Exige o cliente com CPF/CNPJ (e o contato no Bling, criado aqui se faltar) e TODO item com produto do Rise que exista
 * no Bling (`blingId`): item avulso e recusado com o motivo, para o operador cadastrar o produto antes.
 *
 * NUNCA MEDIDO: o corpo exato que o Bling aceita em `POST /pedidos/vendas`. O primeiro envio real e no produto de teste
 * (ZZ-TESTE-BLING), com o OK do dono. As parcelas vao desde 30/12/2026 (pedido do dono no 18409 do SENAI: sem elas o Bling
 * punha uma parcela a vista vencendo no dia, sem forma, e o pedido ficava diferente da OC): vencimento pelos dias da
 * condicao, forma casada pelo nome com as formas do Bling, soma igual ao total. O pagamento combinado continua nas internas.
 */

/**
 * fretePorConta do Bling: 0 remetente (CIF), 1 destinatario (FOB), 9 sem transporte (cliente retira). O Frete gratis
 * (24/12/2026) e por conta do remetente e vai sem valor (os totais nao o somam).
 */
const FRETE_NO_BLING = { CIF: 0, FOB: 1, GRATIS: 0, RETIRA: 9 };

const semAcento = (texto) =>
  String(texto ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

// Os prazos e as parcelas moram em regras.js desde 23/12/2026 (a tela tambem mostra as parcelas, e este arquivo le o banco).
export { diasDasParcelas, inicioDosPrazos, somarDiasUteis };

/**
 * As parcelas do pedido no Bling: as de `parcelasDoPagamento` (a entrada vence hoje e o resto se divide pelos prazos, com
 * a diferenca na ultima; no Personalizado, as digitadas). A observacao e o resumo da condicao (o Bling corta em ~150
 * caracteres). `formaId` = a forma de pagamento do Bling; sem ela, a parcela vai sem forma.
 */
export function parcelasDoPedido(proposta, { total, hoje = hojeEmSaoPaulo(), formaId = null }) {
  const manual = Array.isArray(proposta.parcelasManuais);
  const observacoes = manual ? "" : String(textoDoPagamento({ ...proposta, pagamentoTexto: null }).split("\n")[0] ?? "").slice(0, 150);
  const forma = formaId ? { formaPagamento: { id: Number(formaId) } } : {};
  return parcelasDoPagamento({ ...proposta, total, hoje, inicio: inicioDosPrazos(proposta, hoje) })
    .filter((parcela) => parcela.valor > 0)
    .map((parcela) => ({
      dataVencimento: parcela.vencimento,
      valor: parcela.valor,
      observacoes: parcela.entrada ? `Entrada${observacoes ? ` · ${observacoes}` : ""}`.slice(0, 150) : observacoes,
      ...forma,
    }));
}

/**
 * A forma de pagamento do Bling para a da proposta, pelo nome (as formas sao da conta: "Deposito Bancario/Transferencia",
 * "Boleto ...", "Cartao ...", "Dinheiro"): o nome contido primeiro, depois o grupo (Pix/TED/transferencia vao para deposito).
 * Sem casar, ou com o Bling fora, null: o pedido sai sem forma, como antes.
 */
export function escolherFormaDoBling(formas = [], formaPagamento) {
  const alvo = semAcento(formaPagamento).trim();
  if (!alvo) return null;
  const ativas = formas.filter((forma) => forma?.id && forma?.descricao);
  const direta = ativas.find((forma) => semAcento(forma.descricao).includes(alvo));
  if (direta) return direta.id;
  const GRUPOS = [
    [/pix|transfer|deposito|ted\b|doc\b/, /deposito|transfer|pix/],
    [/boleto/, /boleto/],
    [/cart|credito|debito/, /cart/],
    [/dinheiro|especie/, /dinheiro/],
  ];
  for (const [daProposta, doBling] of GRUPOS) {
    if (daProposta.test(alvo)) return ativas.find((forma) => doBling.test(semAcento(forma.descricao)) && !/devolu/.test(semAcento(forma.descricao)))?.id ?? null;
  }
  return null;
}

export async function formaDoBlingPara(bling, formaPagamento) {
  if (!String(formaPagamento ?? "").trim()) return null;
  try {
    const resposta = await bling.get("/formas-pagamentos", { situacao: 1, limite: 100 });
    return escolherFormaDoBling(Array.isArray(resposta?.dados?.data) ? resposta.dados.data : [], formaPagamento);
  } catch {
    return null;
  }
}

export function montarCorpoDoPedido(proposta, { blingContatoId, produtosNoBling, hoje = hojeEmSaoPaulo(), formaId = null }) {
  const totais = proposta.totais;
  // Frete diluido (17/11/2026): os itens vao com o frete no preco e o pedido vai sem frete (o total e o mesmo).
  const diluido = Boolean(proposta.freteDiluido) && proposta.fretePorConta === "CIF" && totais.frete > 0;
  const itensDoPedido = diluido ? itensComFreteDiluido(proposta.itens, totais.frete) : proposta.itens;
  const pagamento = textoDoPagamento(proposta);
  const descontoNoBling = Math.round(((Number(totais.desconto) || 0) + descontoEmReaisDosItens(itensDoPedido)) * 100) / 100;
  const internas = [
    // O rascunho de venda (23/12/2026) usa este mesmo corpo e diz de onde veio (`origemDoTexto`).
    proposta.origemDoTexto ?? `Gerado pela Proposta ${proposta.numero} do Rise.`,
    pagamento ? `Pagamento: ${pagamento.replace(/\n/g, " · ")}` : null,
    `Prazo: ${prazoGeral(proposta.itens)}`,
    `Frete: ${TEXTO_DO_FRETE[proposta.fretePorConta]}`,
    proposta.observacoesInternas,
  ]
    .filter(Boolean)
    .join("\n");
  return {
    data: hoje,
    contato: { id: Number(blingContatoId) },
    ...(proposta.ocCliente ? { numeroPedidoCompra: proposta.ocCliente } : {}),
    itens: itensDoPedido.map((item) => ({
      // Sem produto (so o rascunho de venda manda, 23/12/2026; a proposta recusa o avulso antes): a linha vai solta, so
      // com a descricao, e o Bling nao baixa estoque de nada.
      ...(item.produtoId ? { produto: { id: Number(produtosNoBling.get(item.produtoId)) } } : {}),
      ...((item.sku ?? item.codigoInterno) ? { codigo: item.sku ?? item.codigoInterno } : {}),
      descricao: item.nomeInterno ?? item.descricaoCliente,
      // Fator (17/11/2026): a proposta conta em kits do cliente; o Bling baixa o produto do Rise, entao a quantidade vai
      // em unidades do Rise (x fator) e o valor por unidade (/ fator, 4 casas). O total da linha fica o mesmo.
      unidade: item.unidade,
      quantidade: Number(item.quantidade) * (Number(item.fator) || 1),
      valor: Math.round((Number(item.precoUnitario) / (Number(item.fator) || 1)) * 10_000) / 10_000,
      // No Bling o desconto do item e percentual (o mesmo que a leitura dos pedidos usa). O desconto digitado em R$
      // (24/12/2026) nao cabe em % de 2 casas sem errar centavos: a linha vai cheia e os reais dela entram no geral.
      desconto: descontoDoItemEmReais(item) ? 0 : item.descontoPercentual || 0,
    })),
    ...(descontoNoBling > 0 ? { desconto: { valor: descontoNoBling, unidade: "REAL" } } : {}),
    ...(FRETE_NO_BLING[proposta.fretePorConta] !== undefined
      ? {
          transporte: {
            fretePorConta: FRETE_NO_BLING[proposta.fretePorConta],
            ...(totais.frete > 0 && !diluido ? { frete: totais.frete } : {}),
            ...(proposta.transportadoraNome ? { contato: { nome: proposta.transportadoraNome } } : {}),
          },
        }
      : {}),
    ...(proposta.observacoesNf ? { observacoes: proposta.observacoesNf } : {}),
    observacoesInternas: internas,
    // O total do pedido no Bling = itens - desconto + frete (o diluido ja esta nos itens): e o total da proposta.
    parcelas: parcelasDoPedido(proposta, { total: totais.total, hoje, formaId }),
  };
}

/** O que impede o envio, em frases para a tela (o popup lista antes de o operador confirmar). */
export function impedimentosDoPedido(proposta, produtosNoBling) {
  const motivos = [];
  if (proposta.situacao !== "APROVADA") motivos.push("A proposta precisa estar aprovada.");
  if (!proposta.clienteId) motivos.push("O cliente não está cadastrado: informe o CPF/CNPJ e salve.");
  if (!proposta.itens.length) motivos.push("A proposta não tem itens.");
  // Pagamento personalizado (23/12/2026): o Bling recusa parcelas que nao somam o total.
  if (Array.isArray(proposta.parcelasManuais) && (proposta.parcelasManuais.length === 0 || diferencaDasParcelasManuais(proposta.parcelasManuais, proposta.totais?.total) !== 0)) motivos.push("As parcelas do pagamento personalizado não fecham com o total da proposta.");
  const avulsos = proposta.itens.filter((item) => !item.produtoId).length;
  if (avulsos) motivos.push(`${avulsos} item(ns) sem produto do Rise: cadastre o produto e troque o item.`);
  const foraDoBling = proposta.itens.filter((item) => item.produtoId && !produtosNoBling.get(item.produtoId)).map((item) => item.sku ?? item.codigoInterno);
  if (foraDoBling.length) motivos.push(`Sem cadastro no Bling: ${foraDoBling.join(", ")}.`);
  return motivos;
}

async function produtosNoBlingDa(proposta, db) {
  const ids = proposta.itens.map((item) => item.produtoId).filter(Boolean);
  const produtos = await db.produto.findMany({ where: { id: { in: ids } }, select: { id: true, blingId: true } });
  return new Map(produtos.map((p) => [p.id, p.blingId || null]));
}

/** O que a janela mostra antes de confirmar: os impedimentos (vazio = pode enviar). */
export async function conferirPedidoDeVenda(numero, { db = prisma } = {}) {
  const proposta = await lerProposta(numero);
  if (!proposta) return { ok: false, erro: "Proposta não encontrada." };
  return { ok: true, impedimentos: impedimentosDoPedido(proposta, await produtosNoBlingDa(proposta, db)) };
}

/**
 * Gera o pedido no Bling. Clique duplo e repetir nao duplicam: a proposta e marcada "em envio" (`pedidoDeVendaEm` sem id)
 * antes do POST, e quem chega depois recusa. Falha antes do POST solta a marca; falha DEPOIS do POST (rede, 5xx) deixa
 * a marca e pede para conferir no Bling, porque ele pode ter gravado.
 */
export async function gerarPedidoDeVenda(numero, { bling = clienteBling(), db = prisma, exigirEscrita, agora = new Date() } = {}) {
  const proposta = await lerProposta(numero);
  if (!proposta) return { ok: false, erro: "Proposta não encontrada." };
  if (proposta.pedidoDeVendaBlingId) return { ok: true, blingPedidoId: proposta.pedidoDeVendaBlingId, jaExistia: true };
  const produtosNoBling = await produtosNoBlingDa(proposta, db);
  const impedimentos = impedimentosDoPedido(proposta, produtosNoBling);
  if (impedimentos.length) return { ok: false, erro: impedimentos.join(" ") };

  const marca = await db.propostaParaCliente.updateMany({
    where: { id: proposta.id, pedidoDeVendaBlingId: null, pedidoDeVendaEm: null },
    data: { pedidoDeVendaEm: agora },
  });
  if (marca.count === 0) {
    return { ok: false, erro: "O pedido desta proposta já está sendo gerado (ou ficou sem resposta do Bling). Confira no Bling antes de tentar de novo." };
  }
  const soltar = () => db.propostaParaCliente.update({ where: { id: proposta.id }, data: { pedidoDeVendaEm: null } });

  try {
    for (const item of proposta.itens) (exigirEscrita ?? ((codigo) => bling.exigirEscrita(codigo)))(item.sku ?? item.codigoInterno);
  } catch (erro) {
    await soltar();
    return { ok: false, erro: erro.message };
  }
  const contato = await enviarClienteAoBling(proposta.clienteId, { bling, db, exigirEscrita: () => {} });
  if (!contato.ok) {
    await soltar();
    return { ok: false, erro: contato.erro };
  }

  const formaId = await formaDoBlingPara(bling, proposta.formaPagamento);
  const corpo = montarCorpoDoPedido(proposta, { blingContatoId: contato.blingContatoId, produtosNoBling, formaId });
  let resposta;
  try {
    resposta = await bling.post("/pedidos/vendas", corpo);
  } catch (erro) {
    return { ok: false, erro: `Falha ao criar o pedido no Bling: ${erro?.message ?? erro}. Ele pode ter sido criado: confira no Bling antes de tentar de novo.` };
  }
  if (!resposta?.ok) {
    if ((resposta?.status ?? 0) < 500) await soltar();
    const detalhe = resposta?.dados?.error?.description ?? resposta?.dados?.error?.message ?? "";
    return { ok: false, erro: `O Bling recusou o pedido (HTTP ${resposta?.status ?? "?"}${detalhe ? `: ${detalhe}` : ""}).` };
  }
  const id = String(resposta.dados?.data?.id ?? "");
  if (!/^\d+$/.test(id)) return { ok: false, erro: "O Bling aceitou o pedido mas não devolveu o id. Confira no Bling." };
  await db.propostaParaCliente.update({ where: { id: proposta.id }, data: { pedidoDeVendaBlingId: id, pedidoDeVendaEm: agora } });
  return { ok: true, blingPedidoId: id };
}
