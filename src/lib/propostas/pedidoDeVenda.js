import { prisma } from "@/lib/db";
import { clienteBling } from "@/lib/blingSync/cliente";
import { lerProposta } from "@/lib/propostas/banco";
import { enviarClienteAoBling } from "@/lib/propostas/cliente";
import { hojeEmSaoPaulo, itensComFreteDiluido, prazoGeral, somarDias, textoDoPagamento, TEXTO_DO_FRETE, valoresDoPagamento } from "@/lib/propostas/regras";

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

/** fretePorConta do Bling: 0 remetente (CIF), 1 destinatario (FOB), 9 sem transporte (cliente retira). */
const FRETE_NO_BLING = { CIF: 0, FOB: 1, RETIRA: 9 };

const semAcento = (texto) =>
  String(texto ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

/**
 * Os dias de cada parcela, contados de hoje (a condicao conta da emissao da NF, que sai junto do pedido): "28 dias" = [28],
 * "30/60/90 dias" = [30, 60, 90], "3x" = [30, 60, 90] (mensal), "A vista"/"Antecipado"/sem condicao = [0]. Com N parcelas na
 * proposta e a condicao sem prazos, N mensais.
 */
export function diasDasParcelas(condicaoNome, parcelas = 1) {
  const texto = semAcento(condicaoNome);
  // So o numero colado em "dias": "50% de entrada + 30 dias" e [30], nao [50].
  const prazos = texto.match(/(\d+(?:\s*\/\s*\d+)*)\s*dias?\b/);
  if (prazos) return prazos[1].split("/").map((dia) => Number(dia.trim()));
  const vezes = Number(texto.match(/(\d+)\s*x\b/)?.[1] ?? parcelas) || 1;
  if (vezes <= 1) return [0];
  return Array.from({ length: Math.min(vezes, 48) }, (_, indice) => 30 * (indice + 1));
}

/**
 * As parcelas do pedido no Bling: a entrada (quando ha) vence hoje e o resto se divide pelos prazos, em centavos, com a
 * diferenca na ultima (a soma tem de bater com o total do pedido). A observacao e o resumo da condicao (o Bling corta em
 * ~150 caracteres). `formaId` = a forma de pagamento do Bling; sem ela, a parcela vai sem forma.
 */
/** Soma dias uteis (segunda a sexta; feriado nao conta) a uma data AAAA-MM-DD. */
export function somarDiasUteis(data, dias) {
  let atual = data;
  let faltam = Math.max(0, Math.floor(Number(dias) || 0));
  while (faltam > 0) {
    atual = somarDias(atual, 1);
    const semana = new Date(`${atual}T12:00:00Z`).getUTCDay();
    if (semana !== 0 && semana !== 6) faltam -= 1;
  }
  return atual;
}

/** Dias uteis que o cliente leva para dar o aceite depois de receber (OC da FIESC/SENAI, item 10: ate 5). */
const DIAS_UTEIS_DO_ACEITE = 5;

/**
 * De onde os prazos contam. "28 dias apos o recebimento" (pedido do dono em 30/11/2026, a OC 2822 do SENAI conta do
 * recebimento e aceite da mercadoria): da entrega estimada = hoje + o maior prazo dos itens + 5 dias uteis de aceite. As
 * outras condicoes contam da emissao da NF, que sai junto do pedido (hoje).
 */
export function inicioDosPrazos(proposta, hoje = hojeEmSaoPaulo()) {
  if (!/receb|entrega|aceite/.test(semAcento(proposta.condicaoNome))) return hoje;
  const prazo = Math.max(0, ...(proposta.itens ?? []).map((item) => (item.prontaEntrega ? 0 : Number(item.prazoDiasUteis) || 0)));
  return somarDiasUteis(hoje, prazo + DIAS_UTEIS_DO_ACEITE);
}

export function parcelasDoPedido(proposta, { total, hoje = hojeEmSaoPaulo(), formaId = null }) {
  const dias = diasDasParcelas(proposta.condicaoNome, proposta.parcelas);
  const inicio = inicioDosPrazos(proposta, hoje);
  const valores = valoresDoPagamento({ total, parcelas: dias.length, entradaPercentual: proposta.entradaPercentual, entradaTipo: proposta.entradaTipo, entradaValor: proposta.entradaValor });
  const observacoes = String(textoDoPagamento({ ...proposta, pagamentoTexto: null }).split("\n")[0] ?? "").slice(0, 150);
  const forma = formaId ? { formaPagamento: { id: Number(formaId) } } : {};
  const lista = [];
  if (valores.entrada > 0) lista.push({ dataVencimento: hoje, valor: valores.entrada, observacoes: `Entrada${observacoes ? ` · ${observacoes}` : ""}`.slice(0, 150), ...forma });
  let restante = Math.round(valores.restante * 100);
  dias.forEach((dia, indice) => {
    const ultima = indice === dias.length - 1;
    const valor = ultima ? restante : Math.round(valores.parcela * 100);
    restante -= valor;
    lista.push({ dataVencimento: somarDias(inicio, dia), valor: valor / 100, observacoes, ...forma });
  });
  return lista.filter((parcela) => parcela.valor > 0);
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
      // No Bling o desconto do item e percentual (o mesmo que a leitura dos pedidos usa).
      desconto: item.descontoPercentual || 0,
    })),
    ...(totais.desconto > 0 ? { desconto: { valor: totais.desconto, unidade: "REAL" } } : {}),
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
