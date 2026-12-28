import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import { urlDe } from "@/lib/arquivos";
import { config } from "@/lib/integracoes/config";
import { clienteDoPedido } from "@/lib/pedidos/cliente";
import { STATUS_QUE_A_FOLHA_MARCA } from "@/lib/pedidos/folha/dados";
import { casarItens } from "@/lib/pedidos/itens";
import { ONDE_SO_SERVICO, SITUACOES, STATUS_QUE_JA_SAIU, ehPedidoSoDeServico, condicaoDaSituacao, foraDoFaturamento, situacaoDoPedido, statusDoEnvio, statusDoPedido } from "@/lib/pedidos/status";
import { descontoDaVenda, devolvido, divergenciaAceitaVale, estimativaPelasContas, estimativaValida, lucroDivergente, lucroFechado, parcelasDaEstimativa, parcelasDoReal } from "@/lib/pedidos/lucro";
import { codigoVendido } from "@/lib/pedidos/codigo";
import { conferirComMercadoPago, mercadoPagoParaTela } from "@/lib/pedidos/mercadoPago";
import { calcularPecas } from "@/lib/pedidos/pecas";
import { fimDoDiaEmSaoPaulo } from "@/lib/pedidos/despacho";
import { horaDaVendaDoBling } from "@/lib/pedidos/horaDaVenda";
import { linkDaNotaNoBling } from "@/lib/pedidos/nf";
import { retornoParaTela, valorDaNotaDeVenda } from "@/lib/pedidos/notaDeRetornoRegras";
import { envioQueVale, freteCombinadoDaVenda } from "@/lib/pedidos/freteCombinado";
import { condicaoCombinada, pagamentoQueVale } from "@/lib/pedidos/pagamentoCombinado";
import { comEnvioAMao, envioComAMao } from "@/lib/pedidos/envioAMaoRegras";
import { emailsDaNotaDaVenda, extrasGuardados, extrasQueFicam, GARANTIA_PADRAO_DA_VENDA, listaDeEmails, MAXIMO_DE_EMAILS_DA_NOTA, vendaSemNf } from "@/lib/pedidos/extras";
import { custoDaEtiquetaDoPedido } from "@/lib/frete/lucro";
import { dadosDosPassos } from "@/lib/conferencia/dosPassos";
import { aoLerPedido } from "@/lib/insumos/gatilhos";
import { registrarUltimaVendaDoPedido } from "@/lib/promocoes/ultimaVenda";
import { contasEsperadasDoPedido, moverContasDoCarrinho, sincronizarContasDoPedido, tentarSincronizarContas } from "@/lib/financeiro/doPedido";
import { contasDaVenda, resumoDasContasDaVenda } from "@/lib/financeiro/regras";
import { NOTA_AUTORIZADA } from "@/lib/conferencia/passos";
import { hojeEmSaoPaulo } from "@/lib/propostas/regras";

/**
 * O pedido de venda no banco (spec 5.8): aplicar uma leitura (ML, LI ou Bling) sem duplicar, a lista, a leitura de um
 * pedido e as acoes do operador. Tudo o que vem da origem e recalculado a cada leitura; o que o Rise decidiu uma vez
 * (estimativa, custo congelado, frete manual, cliente vinculado) nunca e apagado por uma releitura.
 */

const STATUS_QUE_SEPARAM = new Set(["PAGO", "AGUARDANDO_PECAS", "EM_SEPARACAO"]);
const STATUS_COM_PECAS = new Set(["PAGO", "EM_SEPARACAO"]);

const numero = (valor) => (valor === null || valor === undefined ? null : Number(valor));
const jsonOuNulo = (valor) => (valor === null || valor === undefined ? Prisma.DbNull : valor);
const dataOuNula = (valor) => (valor ? new Date(valor) : null);

/**
 * O conflito de duas transacoes serializaveis no mesmo instante. Chega de dois jeitos: `P2034` quando o Prisma traduz, e
 * `DriverAdapterError` com o codigo 40001 do Postgres quando ele estoura num SQL cru dentro da transacao (adaptador pg;
 * visto em 05/12/2026 com duas vendas gravadas ao mesmo tempo, que derrubavam uma delas sem repetir).
 */
export function ehConflitoDeSerializacao(erro) {
  return erro?.code === "P2034" || erro?.cause?.originalCode === "40001" || erro?.cause?.kind === "TransactionWriteConflict";
}

const TENTATIVAS_DA_TRANSACAO = 4;

/**
 * Uma transacao serializavel; o conflito de serializacao e repetido, ate 4 tentativas. O P2002 tambem (25/12/2026): duas
 * gravacoes que criam a mesma linha ao mesmo tempo (a conta a receber da mesma parcela, por exemplo) podem estourar no indice
 * unico em vez do 40001, e a tentativa seguinte ja encontra a linha da outra. A pausa sorteada, maior a cada volta, separa
 * gravacoes que recomecariam juntas e bateriam de novo.
 */
export async function transacao(corpo) {
  for (let tentativa = 0; ; tentativa += 1) {
    try {
      // Folga de tempo: o padrao do Prisma (5 s) fecha a transacao de um pedido com muitos itens no meio da gravacao. A
      // leitura do ML e do Mercado Pago fica FORA daqui (em `leitura.js`), para a rede nunca segurar a transacao.
      return await prisma.$transaction(corpo, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, maxWait: 10000, timeout: 20000 });
    } catch (erro) {
      const repete = ehConflitoDeSerializacao(erro) || erro?.code === "P2002";
      if (!repete || tentativa + 1 >= TENTATIVAS_DA_TRANSACAO) throw erro;
      await new Promise((seguir) => setTimeout(seguir, Math.random() * 40 * (tentativa + 1)));
    }
  }
}

function cabecalhoDe(n) {
  const comprador = n.comprador ?? {};
  return {
    canal: n.canal ?? n.origem,
    numero: n.numero ?? n.idExterno,
    packId: n.packId ?? null,
    pedidosDoCarrinho: Array.isArray(n.pedidosDoCarrinho) ? n.pedidosDoCarrinho.map(String) : [],
    carrinho: jsonOuNulo(n.carrinho ?? null),
    dataDaVenda: new Date(n.dataDaVenda),
    atualizadoNaOrigemEm: dataOuNula(n.atualizadoNaOrigemEm),
    nomeDoComprador: comprador.nome ?? null,
    documentoDoComprador: comprador.documento ?? null,
    emailDoComprador: comprador.email ?? null,
    telefoneDoComprador: comprador.telefone ?? null,
    // Segue a origem (a LI pode apagar); `observacoes`, a do Rise, fica de fora de proposito: nenhuma leitura a toca.
    observacaoDoCliente: n.observacaoDoCliente ?? null,
    enderecoDeEntrega: jsonOuNulo(n.enderecoDeEntrega),
    statusDaOrigem: n.statusDaOrigem ?? null,
    statusDaOrigemDetalhe: n.statusDaOrigemDetalhe ?? null,
    pagamento: n.pagamento ?? [],
    envio: n.envio ?? {},
    totalProdutos: n.totais?.totalProdutos ?? 0,
    desconto: n.totais?.desconto ?? 0,
    freteCobrado: n.totais?.freteCobrado ?? 0,
    total: n.totais?.total ?? 0,
    nf: jsonOuNulo(n.nf),
  };
}

/** O historico gravado e o lido, unidos pelo instante (uma origem que esqueceu um passo nao o apaga). */
function unirHistorico(gravado, lido) {
  const porInstante = new Map();
  for (const passo of [...(Array.isArray(gravado) ? gravado : []), ...(Array.isArray(lido) ? lido : [])]) {
    const em = passo?.em ? new Date(passo.em) : null;
    if (!em || Number.isNaN(em.getTime())) continue;
    porInstante.set(em.toISOString(), { em: em.toISOString(), statusDaOrigem: passo.statusDaOrigem ?? null });
  }
  return [...porInstante.values()].sort((a, b) => a.em.localeCompare(b.em));
}

/**
 * O frete que a proposta de origem cobrou do cliente (02/12/2026): so a proposta CIF (no FOB o cliente paga direto a
 * transportadora). Entra como o "Frete pago" estimado do pedido do Bling gerado por ela; sem proposta, null.
 */
async function freteDaPropostaDoPedido(tx, idExterno) {
  if (!idExterno) return null;
  // Sem `.catch` aqui dentro: engolido, o conflito (40001) deixa a transacao morta, e a consulta seguinte falha com o 25P02, que
  // ninguem repete.
  const proposta = await tx.propostaParaCliente.findFirst({ where: { pedidoDeVendaBlingId: String(idExterno), fretePorConta: "CIF" }, select: { frete: true } });
  const valor = Number(proposta?.frete ?? 0);
  return valor > 0 ? valor : null;
}

async function taxasDoCanal(tx, origem) {
  const linha = await tx.configCanal.findUnique({ where: { canal: origem }, select: { taxas: true } });
  return linha?.taxas ?? null;
}

/**
 * A conta a receber da venda do Bling a libera para separar? (regra do dono em 25/12/2026: "se lancei conta ai libera e nao ao
 * pagamento"). Roda ANTES de `sincronizarContasDoPedido`, na mesma transacao: na primeira leitura vale a conta que vai nascer
 * logo abaixo. A venda so de servico nao tem o que separar e nela "liberada" quer dizer Concluida: so com tudo recebido.
 */
async function vendaLiberadaPelaConta(tx, pedido) {
  if (pedido.origem !== "BLING") return false;
  const contas = await tx.contaFinanceira.findMany({ where: { pedidoId: pedido.id, origem: "VENDA" }, select: { status: true, parcela: true, canceladaAMao: true } });
  const vivas = contas.filter((conta) => conta.status !== "CANCELADA");
  if (ehPedidoSoDeServico(pedido.itens)) return vivas.length > 0 && vivas.every((conta) => conta.status === "QUITADA");
  if (vivas.length > 0) return true;
  const canceladas = new Set(contas.filter((conta) => conta.canceladaAMao).map((conta) => conta.parcela));
  // O status gravado pode ser o de antes (cancelada que voltou): aqui so interessa se a venda viva tem conta a lancar.
  return contasEsperadasDoPedido({ ...pedido, status: "AGUARDANDO_PAGAMENTO" }).contas.some((conta) => !canceladas.has(conta.parcela));
}

/**
 * Recalcula o real, a estimativa (so quando ainda nao existe), o status, as pecas, o envio e os avisos de um pedido ja
 * gravado com itens. E o miolo de `aplicarPedidoLido` e das acoes que mudam uma entrada do calculo (frete manual).
 */
async function recalcular(tx, pedido, { normalizado, taxas, agora, avisosDosItens = [], criado = false }) {
  const n = normalizado;
  const origem = pedido.origem;
  const itens = pedido.itens;
  const avisos = new Set(avisosDosItens);
  const semNf = vendaSemNf(pedido);

  // Estimativa do ML (pedido do dono em 09/11/2026, Opcao 2): a CONTA DO EDITOR guardada no Publicar ou no envio de preco
  // (`ContaDoEditorML`), a ultima antes da venda; achada, fica congelada. Sem conta, vazia ("—") e sem aviso: e tentada de
  // novo a cada leitura e preenchida quando o produto e publicado (`preencherEstimativasDoProduto`). Ate 09/11/2026 era a
  // taxa do anuncio relida no dia da venda, so com rascunho no Rise, e a venda sem rascunho ganhava o aviso `semEstimativa`.
  // LI e Bling: o "Lucro na loja", congelado na primeira leitura (a de kit antiga e refeita: `estimativaValida`).
  let estimativa;
  if (origem === "MERCADO_LIVRE") {
    // A venda de carrinho (04/12/2026) congela a estimativa junto com os itens que ela contou: um pedido do carrinho
    // cancelado ou devolvido tira itens da venda, e a estimativa e refeita sem eles.
    const chaveDosItens = (n.pedidosDoCarrinho?.length ?? 0) > 1 ? itens.map((item) => `${item.idNaOrigem ?? ""}|${item.quantidade}`).sort().join(",") : null;
    const congelada = pedido.estimativa?.origem === "contaDoEditor" && (chaveDosItens === null || pedido.estimativa.chaveDosItens === chaveDosItens);
    estimativa = congelada ? pedido.estimativa : await estimativaPelaContaDoEditor(tx, itens, pedido.dataDaVenda, agora);
    if (estimativa && chaveDosItens) estimativa = { ...estimativa, chaveDosItens };
  } else {
    const freteDaProposta = origem === "BLING" ? await freteDaPropostaDoPedido(tx, pedido.idExterno) : null;
    estimativa = estimativaValida(pedido.estimativa, itens, { freteDaProposta, semNf, desconto: descontoDaVenda(origem, n.totais) }) ? pedido.estimativa : null;
    if (!estimativa) {
      estimativa = parcelasDaEstimativa({ origem, itens, totais: n.totais, custosML: null, taxas, freteDaProposta, semNf, calculadoEm: agora });
      estimativa = { ...estimativa, calculadoEm: new Date(estimativa.calculadoEm).toISOString() };
    }
  }

  // Real: refeito ate o lucro fechar; a devolucao do ML reabre e zera (so o frete de retorno fica, como prejuizo).
  let real = pedido.real ?? null;
  let fechado = Boolean(pedido.lucroFechado);
  // Fechado sem o desconto geral de agora (o de antes de 26/12/2026, ou o que mudou no canal): refeito uma vez, e fecha de novo.
  if (fechado && real && pedido.status !== "DEVOLVIDO" && (numero(real.desconto) ?? 0) !== descontoDaVenda(origem, n.totais)) fechado = false;
  const devolucao = origem === "MERCADO_LIVRE" ? (n.devolucao ?? null) : null;
  if (devolucao) {
    real = devolvido(devolucao.custoDoRetorno);
    fechado = false;
  } else if (!fechado) {
    real = parcelasDoReal({
      // Loja Integrada: a taxa lida agora ou, quando a leitura nao trouxe (falha), a guardada.
      taxaCobrada: origem === "LOJA_INTEGRADA" ? ((n.mercadoPago ?? pedido.mercadoPago)?.taxa ?? null) : null,
      origem,
      itens,
      totais: n.totais,
      envio: n.envio,
      pagamento: n.pagamento,
      custoDoFreteManual: numero(pedido.custoDoFreteManual),
      // Sem isto, a leitura do Bling a cada 5 min apagaria do lucro a etiqueta comprada pelo Rise.
      custoDaEtiqueta: await custoDaEtiquetaDoPedido(tx, pedido.id),
      taxas,
      estimativa,
      semNf,
    });
  }

  // Status do pedido, depois as pecas (so sobre PAGO e EM_SEPARACAO), depois o envio.
  const decisao = statusDoPedido({
    origem,
    statusDaOrigem: n.statusDaOrigem,
    tags: n.tags ?? [],
    envio: n.envio ?? {},
    devolucao,
    anterior: criado ? null : pedido.status,
    emSeparacao: pedido.emSeparacao,
    entregueEm: n.envio?.historico?.entregueEm ?? null,
    entregueAMao: extrasGuardados(pedido.extrasDoRise)?.entregue?.em ?? null,
    contaLancada: await vendaLiberadaPelaConta(tx, pedido),
    agora,
  });
  const envioDoCanal = statusDoEnvio({ origem, envio: n.envio ?? {}, devolucao });
  // Os passos marcados a mao na venda do Bling (25/12/2026) valem por cima da leitura, antes das pecas: o que ja saiu nao espera peca.
  const marcas = origem === "BLING" ? extrasGuardados(pedido.extrasDoRise) : null;
  const comMarca = comEnvioAMao({ status: decisao.status, statusDoEnvio: envioDoCanal }, { envioAMao: marcas?.envioAMao, entregueAMao: marcas?.entregue });
  let status = comMarca.status;
  const envio = comMarca.statusDoEnvio;
  if (decisao.desconhecido) avisos.add("statusDesconhecido");
  let pecas = null;
  if (STATUS_COM_PECAS.has(status)) {
    pecas = await calcularPecas(tx, { ...pedido, itens, status });
    if (pecas.falta) status = "AGUARDANDO_PECAS";
  }
  if (!devolucao && !fechado) fechado = lucroFechado({ status, real });

  if ((n.tags ?? []).includes("fraud_risk_detected")) avisos.add("fraude");
  if (!devolucao && lucroDivergente(estimativa?.lucro, real?.lucro)) avisos.add("lucroDivergente");
  if (status === "DEVOLVIDO" && NOTA_AUTORIZADA.has(String(n.nf?.status ?? "").toLowerCase())) avisos.add("nfACancelar");
  if (!pedido.clienteId) avisos.add("clienteSemDocumento");
  // O `avisos` e refeito a cada leitura; o de cliente bloqueado e um fato da criacao do pedido (ver `aplicarPedidoLido`) e
  // fica, mesmo que o dono desbloqueie o cliente depois.
  if (pedido.avisos?.includes("clienteBloqueado") || avisosDosItens.includes("clienteBloqueado")) avisos.add("clienteBloqueado");

  // O Mercado Pago (ML, 09/11/2026, lib/pedidos/mercadoPago.js; LI, com o Pagali, 25/12/2026, pagamentoLI.js): o lido agora ou, quando a leitura nao trouxe (falha, ou
  // cliente sem `mp`), o guardado. Bate com o Real: o lucro sai sem "~"; diverge: fica com "~" e liga o "!".
  const { conferencia: _conferenciaAntiga, ...guardadoMP } = pedido.mercadoPago ?? {};
  const resumoMP = n.mercadoPago ?? (pedido.mercadoPago ? guardadoMP : null);
  const packId = n.packId ?? pedido.packId ?? null;
  const carrinho = origem === "MERCADO_LIVRE" && resumoMP && packId ? (await tx.pedidoDeVenda.count({ where: { origem, packId } })) > 1 : false;
  const conferenciaMP = origem === "MERCADO_LIVRE" ? conferirComMercadoPago({ real, mercadoPago: resumoMP, status, carrinho }) : null;
  if (conferenciaMP?.estado === "diverge") avisos.add("lucroDiferenteDoMercadoPago");
  // Divergencia aceita (Tarefa 7, 09/11/2026): apagada enquanto os valores forem os do aceite; mudou, o "!" volta.
  if (divergenciaAceitaVale(pedido.divergenciaAceita, { lucroEstimado: estimativa?.lucro, lucroReal: real?.lucro, liquidoMP: conferenciaMP?.liquidoMP })) {
    for (const chave of AVISOS_DE_DIVERGENCIA) avisos.delete(chave);
  }

  // Reclamacao aberta no ML (20/11/2026; a rotina `reclamacoesML` liga e desliga `emMediacao`): o aviso fica e o lucro nao
  // fecha enquanto ela durar, mesmo com a leitura do pedido a cada 5 minutos.
  if (pedido.emMediacao) {
    avisos.add("emMediacao");
    fechado = false;
  }
  // Nota de devolucao do ML (20/11/2026; a rotina `reclamacoesML` mantem `notaDeDevolucao`): devolucao postada sem a nota
  // liga o aviso; com a nota em jogo, o "cancele a NF" sai (a NF de venda nao se cancela depois que a mercadoria circulou).
  if (pedido.notaDeDevolucao === "FALTA") avisos.add("notaDeDevolucao");
  if (pedido.notaDeDevolucao) avisos.delete("nfACancelar");

  const despacharAte = n.envio?.despacharAte ? new Date(n.envio.despacharAte) : null;
  const dados = {
    status,
    statusDoEnvio: envio,
    despacharAte: despacharAte && !Number.isNaN(despacharAte.getTime()) ? despacharAte : null,
    estimativa,
    real: jsonOuNulo(real),
    lucroEstimado: estimativa?.lucro ?? null,
    lucroReal: real?.lucro ?? null,
    lucroFechado: fechado,
    mercadoPago: jsonOuNulo(resumoMP ? { ...resumoMP, conferencia: conferenciaMP } : null),
    pecas: jsonOuNulo(pecas),
    avisos: [...avisos],
    historico: unirHistorico(pedido.historico, n.historico),
  };
  await tx.pedidoDeVenda.update({ where: { id: pedido.id }, data: dados });
  // Para a baixa dos insumos vale o envio do canal: a marca a mao nao gasta etiqueta 10x15 da loja.
  return { status, avisos: dados.avisos, statusDoEnvio: envioDoCanal };
}


/**
 * A venda de um carrinho do ML (04/12/2026, spec 2026-12-04-carrinho-ml-uma-venda): antes dela os pedidos do carrinho eram
 * gravados um por um. Aqui as linhas antigas viram a venda do carrinho: a MAIS ANTIGA fica (o id, o `criadoEm` e o aviso
 * de nova venda ja enviado com ele) e passa a ter o numero do carrinho; as outras entregam itens (com o custo congelado),
 * envios do Rise, licencas, reclamacoes, conversas do atendimento e contas a receber a ela e saem. O lucro e refeito do
 * zero, porque a estimativa, o real, o resumo do Mercado Pago e o aceite de divergencia eram de um pedido so.
 */
async function juntarCarrinhoNoBanco(tx, n) {
  const packId = String(n.idExterno);
  const linhas = await tx.pedidoDeVenda.findMany({
    where: { origem: "MERCADO_LIVRE", idExterno: { in: [packId, ...n.pedidosDoCarrinho.map(String)] } },
    orderBy: { criadoEm: "asc" },
    select: { id: true, idExterno: true, clienteId: true, blingPedidoId: true, blingNumero: true, emSeparacao: true, emMediacao: true, notaDeDevolucao: true, notaDeRetorno: { select: { emitidaEm: true } } },
  });
  if (linhas.length === 0) return;
  const destino = linhas.find((l) => l.idExterno === packId) ?? linhas[0];
  const outras = linhas.filter((l) => l.id !== destino.id);
  if (outras.length === 0 && destino.idExterno === packId) return;
  const ids = outras.map((o) => o.id);
  // Antes do delete: a chave da conta e SetNull, e a conta de uma venda apagada ficaria sem venda para sempre. Mesmo sem
  // outra linha: a venda de um pedido so passa a ser a do carrinho.
  await moverContasDoCarrinho(tx, ids, destino.id);
  if (ids.length > 0) {
    const para = { in: ids };
    await tx.itemDoPedidoDeVenda.updateMany({ where: { pedidoId: para }, data: { pedidoId: destino.id } });
    await tx.envio.updateMany({ where: { pedidoDeVendaId: para }, data: { pedidoDeVendaId: destino.id } });
    await tx.linhaDeLicenca.updateMany({ where: { pedidoDeVendaId: para }, data: { pedidoDeVendaId: destino.id } });
    await tx.reclamacaoML.updateMany({ where: { pedidoId: para }, data: { pedidoId: destino.id } });
    await tx.reclamacaoLoja.updateMany({ where: { pedidoId: para }, data: { pedidoId: destino.id } });
    await tx.atendimentoML.updateMany({ where: { pedidoId: para }, data: { pedidoId: destino.id } });
    // A venda tem uma nota de retorno so: a do destino fica; sem ela, vai a de outra linha, antes do delete em cascata.
    const comRetorno = outras.find((o) => o.notaDeRetorno?.emitidaEm) ?? outras.find((o) => o.notaDeRetorno);
    if (comRetorno && !destino.notaDeRetorno) await tx.notaDeRetorno.update({ where: { pedidoId: comRetorno.id }, data: { pedidoId: destino.id } });
    await tx.pedidoDeVenda.deleteMany({ where: { id: para } });
  }
  const algum = (campo) => linhas.find((l) => l[campo])?.[campo] ?? null;
  const nota = linhas.some((l) => l.notaDeDevolucao === "FALTA") ? "FALTA" : algum("notaDeDevolucao");
  const bling = linhas.find((l) => l.blingPedidoId) ?? null;
  await tx.pedidoDeVenda.update({
    where: { id: destino.id },
    data: {
      idExterno: packId,
      clienteId: destino.clienteId ?? algum("clienteId"),
      blingPedidoId: bling?.blingPedidoId ?? null,
      blingNumero: bling?.blingNumero ?? null,
      emSeparacao: linhas.some((l) => l.emSeparacao),
      emMediacao: linhas.some((l) => l.emMediacao),
      notaDeDevolucao: nota,
      estimativa: Prisma.DbNull,
      real: Prisma.DbNull,
      lucroEstimado: null,
      lucroReal: null,
      lucroFechado: false,
      mercadoPago: Prisma.DbNull,
      divergenciaAceita: Prisma.DbNull,
    },
  });
}

/**
 * Grava (ou atualiza) um pedido normalizado. Devolve `{ id, criado, status, avisos }`, ou `{ ignorado: true }` para
 * pedido vendido antes do corte (`config.pedidos.desde`). `cliente` e o cliente do ML (a estimativa le as taxas do
 * anuncio); `taxas` sao as Taxas do canal (lidas de ConfigCanal quando nao vierem).
 *
 * Depois de gravar, e fora da transacao, avisa os insumos (`aoLer`, 04/12/2026): a venda postada pela loja gasta uma
 * etiqueta 10x15. A baixa que falha nunca derruba a leitura, e o que a funcao devolve nao muda. `aoLer` so e trocado
 * no teste.
 *
 * Tambem fora da transacao grava a ultima venda dos produtos do pedido (`aoLerUltimaVenda`, Central de promocoes): o "parado"
 * e um dado de apoio, entao a falha vai so ao log e nunca impede o pedido de ser lido.
 */
export async function aplicarPedidoLido(normalizado, { cliente = null, taxas = null, agora = new Date(), aoLer = aoLerPedido, aoLerUltimaVenda = registrarUltimaVendaDoPedido } = {}) {
  const n = normalizado;
  if (!n?.origem || !n?.idExterno) throw new Error("Pedido sem origem ou sem idExterno.");
  const dataDaVenda = new Date(n.dataDaVenda);
  if (Number.isNaN(dataDaVenda.getTime())) throw new Error(`Pedido ${n.idExterno} sem data da venda.`);
  if (dataDaVenda < config.pedidos.desde) return { ignorado: true };


  const { doEnvio, vendidoEm, ...aplicado } = await transacao(async (tx) => {
    if (n.origem === "MERCADO_LIVRE" && (n.pedidosDoCarrinho?.length ?? 0) > 1) await juntarCarrinhoNoBanco(tx, n);
    const chave = { origem_idExterno: { origem: n.origem, idExterno: String(n.idExterno) } };
    const existente = await tx.pedidoDeVenda.findUnique({ where: chave, select: { id: true, clienteId: true, dataDaVenda: true, nf: true } });
    const cabecalho = cabecalhoDe(n);
    // Leitura sem nota NAO apaga a nota gravada (ruling R8, 06/12/2026): o "Gerar NF" da conferencia grava o id da nota no
    // pedido logo depois do gerar-nfe, e o pedido do Bling pode ainda nao mostra-la (nao medido). Apagar aqui faria o
    // proximo clique gerar uma SEGUNDA nota fiscal. Leitura que traz nota substitui, como sempre. A nota informada a mao
    // pelo XML (`nf.manual`, sem idExterno) tem a mesma protecao: o canal que nao a le nunca a apaga.
    if (!n.nf && (existente?.nf?.idExterno || existente?.nf?.manual)) delete cabecalho.nf;
    // O Bling so tem a data (30/11/2026): a hora e a de quando a proposta gerou o pedido ou a da 1a leitura no mesmo dia.
    if (n.origem === "BLING") {
      const proposta = await tx.propostaParaCliente.findFirst({ where: { pedidoDeVendaBlingId: String(n.idExterno) }, select: { pedidoDeVendaEm: true } });
      cabecalho.dataDaVenda = horaDaVendaDoBling({ lida: cabecalho.dataDaVenda, guardada: existente?.dataDaVenda ?? null, geradoPelaPropostaEm: proposta?.pedidoDeVendaEm ?? null, agora });
    }
    const gravado = existente
      ? await tx.pedidoDeVenda.update({ where: { id: existente.id }, data: cabecalho })
      : await tx.pedidoDeVenda.create({ data: { ...cabecalho, origem: n.origem, idExterno: String(n.idExterno), status: "AGUARDANDO_PAGAMENTO", historico: [] } });

    // Cliente: so quando o pedido ainda nao tem um (a vinculacao manual do operador vence a leitura).
    const avisos = [];
    let clienteId = gravado.clienteId;
    if (!clienteId) {
      const resultado = await clienteDoPedido(tx, n);
      clienteId = resultado.clienteId;
      avisos.push(...resultado.avisos.filter((aviso) => aviso !== "clienteSemDocumento"));
      if (clienteId) await tx.pedidoDeVenda.update({ where: { id: gravado.id }, data: { clienteId } });
    }

    // Pos-venda (04/12/2026): o pedido NOVO de um cliente bloqueado nasce com o aviso `clienteBloqueado` (o "!" vermelho de
    // Vendas e o aviso do Telegram). So na criacao: reler um pedido antigo de quem foi bloqueado depois nao o acende, porque
    // aquela venda foi aceita quando o cliente ainda estava livre.
    if (!existente && clienteId) {
      const dono = await tx.cliente.findUnique({ where: { id: clienteId }, select: { bloqueadoEm: true } });
      if (dono?.bloqueadoEm) avisos.push("clienteBloqueado");
    }

    // Itens: regravados a cada leitura (a origem pode mudar quantidade e preco), com o custo congelado preservado.
    const anteriores = await tx.itemDoPedidoDeVenda.findMany({ where: { pedidoId: gravado.id }, select: { idNaOrigem: true, codigoNaOrigem: true, custoUnitarioCongelado: true, custoOrigem: true } });
    const custoAnterior = new Map(anteriores.map((item) => [`${item.idNaOrigem ?? ""}|${item.codigoNaOrigem ?? ""}`, item]));
    const casados = await casarItens(tx, n);
    avisos.push(...casados.avisos);
    await tx.itemDoPedidoDeVenda.deleteMany({ where: { pedidoId: gravado.id } });
    const itens = casados.itens.map((item, indice) => {
      const antes = custoAnterior.get(`${item.idNaOrigem ?? ""}|${item.codigoNaOrigem ?? ""}`);
      const custo = antes?.custoUnitarioCongelado !== null && antes?.custoUnitarioCongelado !== undefined ? numero(antes.custoUnitarioCongelado) : item.custoUnitarioCongelado;
      return {
        pedidoId: gravado.id,
        ordem: indice,
        produtoId: item.produtoId ?? null,
        anuncioId: item.anuncioId ?? null,
        codigoNaOrigem: item.codigoNaOrigem ?? null,
        idNaOrigem: item.idNaOrigem === null || item.idNaOrigem === undefined ? null : String(item.idNaOrigem),
        titulo: item.titulo ?? "",
        quantidade: Math.max(0, Math.round(Number(item.quantidade ?? 0))),
        quantidadeDoKit: Math.max(1, Math.round(Number(item.quantidadeDoKit ?? 1))),
        precoUnitario: item.precoUnitario ?? 0,
        desconto: item.desconto ?? 0,
        total: item.total ?? 0,
        comissao: item.comissao ?? null,
        custoUnitarioCongelado: custo,
        custoOrigem: antes?.custoOrigem ?? item.custoOrigem ?? null,
        conferido: Boolean(item.conferido),
      };
    });
    if (itens.length > 0) await tx.itemDoPedidoDeVenda.createMany({ data: itens });

    const pedido = await tx.pedidoDeVenda.findUnique({ where: { id: gravado.id }, include: { itens: { orderBy: { ordem: "asc" } } } });
    const taxasDaVenda = taxas ?? (await taxasDoCanal(tx, n.origem));
    const resultado = await recalcular(tx, pedido, {
      normalizado: n,
      taxas: taxasDaVenda,
      agora,
      avisosDosItens: avisos,
      criado: !existente,
    });
    // Contas a receber: dentro da transacao e sem captura, para a venda e as contas dela nunca ficarem diferentes.
    await sincronizarContasDoPedido(gravado.id, tx, { agora, taxasLI: taxasDaVenda });
    const { statusDoEnvio: doEnvio, ...calculado } = resultado;
    return { id: gravado.id, criado: !existente, ...calculado, doEnvio, vendidoEm: cabecalho.dataDaVenda };
  });

  try {
    await aoLer({ id: aplicado.id, origem: n.origem, packId: n.packId ?? null, dataDaVenda: vendidoEm, statusDoEnvio: doEnvio, tipoDoEnvio: n.envio?.tipo ?? null });
  } catch (erro) {
    console.error("[pedidos] baixa dos insumos:", erro?.message ?? erro);
  }
  try {
    await aoLerUltimaVenda({ pedidoId: aplicado.id, normalizado: n, status: aplicado.status, em: vendidoEm });
  } catch (erro) {
    console.error("[pedidos] ultima venda:", erro?.message ?? erro);
  }
  return aplicado;
}

// ---- Leitura ----

export const FOTO_PRINCIPAL = { where: { tipo: "IMAGEM", papel: "FOTO" }, orderBy: { ordem: "asc" }, take: 1, select: { arquivo: true } };
const PRODUTO_DA_LINHA = { select: { id: true, sku: true, tituloBase: true, localizacao: true, servico: true, arquivos: FOTO_PRINCIPAL } };

function fotoDe(produto) {
  const arquivo = produto?.arquivos?.[0]?.arquivo;
  return arquivo ? urlDe(produto.sku, "IMAGEM", arquivo) : null;
}

const ORDENACOES = {
  canal: (d) => ({ canal: d }),
  numero: (d) => ({ numero: d }),
  data: (d) => ({ dataDaVenda: d }),
  cliente: (d) => ({ nomeDoComprador: d }),
  total: (d) => ({ total: d }),
  status: (d) => ({ status: d }),
  lucro: (d) => ({ lucroReal: d }),
  venda: (d) => ({ numeroDaVenda: d }),
};

function filtroDaLista({ busca, desde, ate, canais, status, envio, situacoes, codigos, locais, soComAviso, clienteId, despacho, agora = new Date() }) {
  const where = {};
  // A aba Pedidos do cadastro do cliente lista so os dele.
  if (clienteId) where.clienteId = clienteId;
  const e = [];
  const texto = String(busca ?? "").trim();
  // O codigo das barras da folha de separacao ("PV311") e UMA venda, e so ela: misturado com a busca por texto, o "311"
  // traria tambem todo cliente com 311 no CPF. E vale fora do periodo: a tela sempre manda o ultimo mes, e a folha na mao
  // pode ser de uma venda de antes dele.
  const daFolha = /^pv\s*(\d{1,9})$/i.exec(texto);
  // "Enviar hoje" (pedido do dono em 08/11/2026): a postar com o prazo do ML ate o fim de hoje, os atrasados juntos. Ignora
  // o periodo: a venda de 40 dias atras que ainda nao saiu tambem e envio de hoje.
  if (despacho === "hoje") {
    // A venda fica aqui ate a POSTAGEM (decisao do dono em 26/12/2026; de 05/12 ate ali ela saia ao imprimir a folha): a em
    // separacao tambem aparece no "Em separacao". O ML, a LI (24 h) e o Bling (data prevista) podem ter prazo em pedido nao
    // pago, e esse nao e envio de hoje.
    where.status = { in: [...STATUS_QUE_A_FOLHA_MARCA, "EM_SEPARACAO"] };
    where.statusDoEnvio = { in: ["A_POSTAR", "SEM_ENVIO"] };
    where.despacharAte = { lte: fimDoDiaEmSaoPaulo(agora) };
    // Servico nao vai a agencia (04/12/2026): o Bling pode dar data prevista ao pedido so de servico.
    e.push({ NOT: ONDE_SO_SERVICO });
  } else if (despacho === "separacao") {
    // "Em separacao" (05/12/2026): as vendas impressas na folha, ate o canal avisar a postagem. Ignora o periodo como o
    // "Enviar hoje": o pacote separado e esquecido ha 40 dias nao pode sumir da tela. E a CONFERIDA que ainda nao saiu, em
    // qualquer outra situacao (conferida sem imprimir a folha): e por aqui que se acha a que parou no meio das etapas, desde
    // que o botao "Conferidas paradas" saiu (26/12/2026).
    e.push({
      OR: [
        { status: "EM_SEPARACAO", statusDoEnvio: { in: ["A_POSTAR", "SEM_ENVIO"] } },
        { status: { notIn: STATUS_QUE_JA_SAIU }, conferencia: { is: { situacao: "CONCLUIDA" } } },
      ],
    });
    e.push({ NOT: ONDE_SO_SERVICO });
  } else if ((desde || ate) && !daFolha) where.dataDaVenda = { ...(desde ? { gte: new Date(desde) } : {}), ...(ate ? { lte: new Date(ate) } : {}) };
  if (Array.isArray(canais) && canais.length > 0) where.canal = { in: canais };
  if (Array.isArray(status) && status.length > 0) where.status = { in: status };
  else if (typeof status === "string" && status) where.status = status;
  if (Array.isArray(envio) && envio.length > 0 && despacho !== "hoje" && despacho !== "separacao") where.statusDoEnvio = { in: envio };
  // A coluna Status (08/11/2026): o status unico, pedido + envio. Varias marcadas valem juntas (OU).
  const condicoes = (Array.isArray(situacoes) ? situacoes : []).map(condicaoDaSituacao).filter(Boolean);
  if (condicoes.length > 0) e.push({ OR: condicoes });
  // Filtro das colunas Codigo e Local (pedido do dono em 07/11/2026): vale QUALQUER item do pedido, nao so o 1o que a
  // linha mostra. O codigo e o SKU do produto do Rise ou, sem produto, o codigo que veio do canal.
  if (Array.isArray(codigos) && codigos.length > 0) {
    // O codigo VENDIDO (`codigoVendido`, 09/11/2026): o kit pelo codigo do anuncio (910207_20), o resto pelo SKU do produto.
    e.push({ itens: { some: { OR: [{ quantidadeDoKit: 1, produto: { sku: { in: codigos } } }, { quantidadeDoKit: { gt: 1 }, codigoNaOrigem: { in: codigos } }, { produtoId: null, codigoNaOrigem: { in: codigos } }] } } });
  }
  if (Array.isArray(locais) && locais.length > 0) e.push({ itens: { some: { produto: { localizacao: { in: locais } } } } });
  // "Só com aviso" tambem traz o que a coluna Canal pinta de vermelho com "!" (24/12/2026): a nota recusada pela Sefaz e
  // o envio que nao chegou (nao entregue ou devolvido).
  if (soComAviso) {
    e.push({
      OR: [
        { avisos: { isEmpty: false } },
        { statusDoEnvio: { in: ["NAO_ENTREGUE", "DEVOLVIDO"] } },
        { nf: { path: ["status"], string_contains: "reje" } },
        { nf: { path: ["status"], string_contains: "error" } },
      ],
    });
  }
  if (daFolha) e.push({ numeroDaVenda: Number(daFolha[1]) });
  else if (texto) {
    const contem = { contains: texto, mode: "insensitive" };
    // A busca acha tambem pelo nome do produto do Rise e pelo codigo ou nome das PECAS dele (pedido do dono em
    // 07/11/2026): as do kit (composicao) e as pecas proprias (ordem de producao), cadastradas ou digitadas.
    const peloProduto = {
      OR: [
        { sku: contem },
        { tituloBase: contem },
        { componentes: { some: { componente: { OR: [{ sku: contem }, { tituloBase: contem }] } } } },
        { pecasDoProduto: { some: { OR: [{ codigoManual: contem }, { descricao: contem }, { componente: { OR: [{ sku: contem }, { tituloBase: contem }] } }] } } },
      ],
    };
    const ou = [
      { numero: contem },
      // O numero de um pedido do ML dentro de um carrinho (04/12/2026): a venda tem o numero do carrinho.
      { pedidosDoCarrinho: { has: texto } },
      { nomeDoComprador: contem },
      { itens: { some: { OR: [{ codigoNaOrigem: contem }, { titulo: contem }, { produto: peloProduto }] } } },
    ];
    const digitos = texto.replace(/\D/g, "");
    if (digitos.length >= 3) ou.push({ documentoDoComprador: { contains: digitos.replace(/(\d{3})(?=\d)/g, "$1") } }, { documentoDoComprador: { contains: digitos } });
    // O numero da venda no Rise (05/12/2026). Ate 9 digitos: o numero do canal com 16 nao cabe na coluna inteira.
    if (/^\d{1,9}$/.test(texto)) ou.push({ numeroDaVenda: Number(texto) });
    e.push({ OR: ou });
  }
  if (e.length > 0) where.AND = e;
  return where;
}

/**
 * O numero do botao "Enviar hoje": quantas vendas tem de ir a agencia ate o fim de hoje (atrasadas juntas) e quantas delas
 * ainda nao sairam na folha de separacao (a mesma regra do `faltaImprimirAFolha`), o que deixa o numero amarelo.
 */
export async function contarEnviosDeHoje(agora = new Date()) {
  const where = filtroDaLista({ despacho: "hoje", agora });
  const [total, semFolha] = await Promise.all([
    prisma.pedidoDeVenda.count({ where }),
    prisma.pedidoDeVenda.count({ where: { AND: [where, { status: { in: STATUS_QUE_A_FOLHA_MARCA } }, { NOT: { conferencia: { is: { situacao: "CONCLUIDA" } } } }] } }),
  ]);
  return { total, semFolha };
}

/** O numero do botao "Em separacao": quantas vendas impressas ainda nao sairam, e quantas delas ja passaram do prazo. */
export async function contarEmSeparacao(agora = new Date()) {
  const where = filtroDaLista({ despacho: "separacao", agora });
  const [total, atrasadas] = await Promise.all([
    prisma.pedidoDeVenda.count({ where }),
    prisma.pedidoDeVenda.count({ where: { ...where, despacharAte: { lt: agora } } }),
  ]);
  return { total, atrasadas };
}

// Qtd. em KITS vendidos (09/11/2026): o "20x Chave" vendido uma vez e 1x, nao 20x (as 20 unidades ficam no estoque e nas pecas).
function itemDaLinha(item) {
  return {
    titulo: item.titulo,
    quantidade: Math.round(item.quantidade / (item.quantidadeDoKit || 1)),
    unidades: item.quantidade,
    unidadesPorKit: item.quantidadeDoKit ?? 1,
    sku: codigoVendido({ sku: item.produto?.sku, codigoNaOrigem: item.codigoNaOrigem, quantidadeDoKit: item.quantidadeDoKit }),
    localizacao: item.produto?.localizacao ?? null,
    produtoId: item.produtoId,
    foto: fotoDe(item.produto),
  };
}

/** A lista de pedidos: `{ linhas, total }`, com o cliente, o primeiro item (com foto) e quantos itens ha. */
export async function listarPedidosDeVenda({ busca, desde, ate, canais, status, envio, situacoes, codigos, locais, soComAviso = false, clienteId, despacho, etapas, agora, ordenar, direcao, pagina = 1, porPagina = 25 } = {}) {
  const where = filtroDaLista({ busca, desde, ate, canais, status, envio, situacoes, codigos, locais, soComAviso, clienteId, despacho, agora });
  const sentido = direcao === "asc" ? "asc" : "desc";
  const orderBy = ORDENACOES[ordenar] ? [ORDENACOES[ordenar](sentido), { dataDaVenda: "desc" }] : [{ dataDaVenda: "desc" }];
  const take = Math.max(1, Number(porPagina) || 25);
  const skip = Math.max(0, (Math.max(1, Number(pagina) || 1) - 1) * take);
  const [total, pedidos] = await Promise.all([
    prisma.pedidoDeVenda.count({ where }),
    prisma.pedidoDeVenda.findMany({
      where,
      orderBy,
      skip,
      take,
      include: {
        cliente: { select: { id: true, nome: true, nivel: true } },
        // No "Enviar hoje" a linha mostra TODOS os produtos da venda (05/12/2026): e a lista de quem vai separar.
        // Fora dele a linha mostra o 1o produto, mas a venda de varios produtos ("Diversos", 23/12/2026) abre o quadro e a
        // grade de fotos com todos ao passar o mouse: os itens vem sempre, e a linha recebe so o que mostra.
        itens: { orderBy: { ordem: "asc" }, include: { produto: PRODUTO_DA_LINHA } },
        _count: { select: { itens: true } },
        // O selo "Conferida" embaixo do numero da venda (conferencia de vendas, entrega 1).
        conferencia: { select: { situacao: true } },
        // A seta de retorno do icone da nota (26/12/2026); o XML fica no banco.
        notaDeRetorno: { omit: { xml: true } },
        // O icone das contas a receber (25/12/2026): tudo pago, falta receber ou vencida.
        contasFinanceiras: { where: { tipo: "RECEBER", status: { not: "CANCELADA" } }, select: { status: true, grupo: true, valor: true, valorBaixado: true, vencimento: true } },
      },
    }),
  ]);
  // A venda veio de um anuncio que o Rise criou? (o "R" no icone do canal, pedido do dono em 04/11/2026)
  const ids = pedidos.map((p) => p.id);
  const [comAnuncio, soDeServico] = ids.length
    ? await Promise.all([
        prisma.itemDoPedidoDeVenda.findMany({ where: { pedidoId: { in: ids }, anuncioId: { not: null } }, select: { pedidoId: true }, distinct: ["pedidoId"] }),
        // Pedido so de servico (04/12/2026): Em aberto / Concluido no lugar das situacoes de envio.
        prisma.pedidoDeVenda.findMany({ where: { id: { in: ids }, ...ONDE_SO_SERVICO }, select: { id: true } }),
      ])
    : [[], []];
  const doRise = new Set(comAnuncio.map((i) => i.pedidoId));
  const servicos = new Set(soDeServico.map((p) => p.id));
  const hoje = hojeEmSaoPaulo();
  const linhas = pedidos.map((p) => {
    const primeiro = p.itens[0] ?? null;
    // O rastreio digitado a mao (25/12/2026) aparece como o do canal.
    const envio = p.origem === "BLING" ? envioComAMao(envioQueVale(p), extrasGuardados(p.extrasDoRise)?.envioAMao) : p.envio;
    return {
      id: p.id,
      numeroDaVenda: p.numeroDaVenda,
      origem: p.origem,
      canal: p.canal,
      numero: p.numero,
      idExterno: p.idExterno,
      blingNumero: p.blingNumero,
      blingPedidoId: p.blingPedidoId,
      pedidosNoCarrinho: Array.isArray(p.pedidosDoCarrinho) ? p.pedidosDoCarrinho.length : 0,
      // O icone da nota na coluna Canal (24/12/2026): so a situacao e o numero, nunca a chave nem os links.
      // `noBling` (24/12/2026): o endereco da nota no painel do Bling, para o "Cancelar NF" dos tres pontinhos.
      nf: p.nf ? { status: p.nf.status ?? null, numero: p.nf.numero ?? null, noBling: linkDaNotaNoBling(p.nf) } : null,
      retorno: retornoParaTela(p),
      contas: resumoDasContasDaVenda(p.contasFinanceiras, hoje),
      dataDaVenda: p.dataDaVenda,
      cliente: p.cliente ? { id: p.cliente.id, nome: p.cliente.nome, nivel: p.cliente.nivel } : null,
      nomeDoComprador: p.nomeDoComprador,
      status: p.status,
      statusDaOrigem: p.statusDaOrigem,
      statusDoEnvio: p.statusDoEnvio,
      emMediacao: p.emMediacao,
      despacharAte: p.despacharAte,
      emSeparacao: p.emSeparacao,
      // So o que a linha mostra: a forma e as parcelas do 1o pagamento, o tipo e o rastreio do envio, as pecas em falta.
      pagamento: (Array.isArray(p.pagamento) ? pagamentoQueVale(p) : []).slice(0, 1).map((pg) => ({ forma: pg?.forma ?? null, tipo: pg?.tipo ?? null, parcelas: pg?.parcelas ?? 1 })),
      envio: { tipo: envio?.tipo ?? null, servico: envio?.servico ?? null, transportadora: envio?.transportadora ?? null, rastreio: envio?.rastreio ?? null },
      faltas: (p.pecas?.pecas ?? []).filter((peca) => peca.falta > 0).map((peca) => ({ sku: peca.sku, falta: peca.falta, previsao: peca.previsao ?? null })),
      total: numero(p.total),
      // A coluna Total mostra o valor do anuncio (os produtos) e, embaixo, o total com o frete que o cliente pagou.
      totalProdutos: numero(p.totalProdutos),
      desconto: numero(p.desconto),
      freteCobrado: numero(p.freteCobrado),
      lucroEstimado: numero(p.lucroEstimado),
      lucroReal: numero(p.lucroReal),
      lucroFechado: p.lucroFechado,
      mercadoPago: mercadoPagoParaTela(p.mercadoPago),
      avisos: p.avisos,
      quantidadeDeItens: p._count.itens,
      doRise: doRise.has(p.id),
      soServico: servicos.has(p.id),
      conferida: p.conferencia?.situacao === "CONCLUIDA",
      // Onde a conferida parou (`etapasDasConferidasParadas`, que a tela calcula uma vez); sem o mapa, nunca se sabe.
      etapaParada: etapas?.get(p.id) ?? null,
      item: primeiro ? itemDaLinha(primeiro) : null,
      ...(despacho === "hoje" ? { itens: p.itens.map(itemDaLinha) } : {}),
      // Venda de varios produtos fora do "Enviar hoje": todos, para o quadro e a grade de fotos do "Diversos (N itens)".
      ...(despacho !== "hoje" && p.itens.length > 1 ? { diversos: p.itens.map(itemDaLinha) } : {}),
    };
  });
  return { linhas, total };
}

const ORDEM_DO_STATUS = ["AGUARDANDO_PAGAMENTO", "PAGO", "AGUARDANDO_PECAS", "EM_SEPARACAO", "ENVIADO", "ENTREGUE", "FINALIZADO", "CANCELADO", "DEVOLVIDO"];
const ORDEM_DO_ENVIO = ["SEM_ENVIO", "A_POSTAR", "POSTADO", "EM_TRANSITO", "ENTREGUE", "NAO_ENTREGUE", "DEVOLVIDO", "CANCELADO"];

/**
 * As opcoes do filtro das colunas Status e Envio (pedido do dono em 04/11/2026: cada clique no cabecalho passa para a
 * proxima): os valores que EXISTEM na lista com os outros filtros, sem o da propria coluna, na ordem da tabela.
 */
export async function opcoesDasColunas(filtro = {}) {
  const ondeSituacao = filtroDaLista({ ...filtro, situacoes: undefined });
  const [porStatus, porEnvio, porSituacaoProduto, porSituacaoServico, itensPorCodigo, itensPorLocal] = await Promise.all([
    prisma.pedidoDeVenda.groupBy({ by: ["status"], where: filtroDaLista({ ...filtro, status: undefined }) }),
    prisma.pedidoDeVenda.groupBy({ by: ["statusDoEnvio"], where: filtroDaLista({ ...filtro, envio: undefined }) }),
    // O pedido so de servico tem situacao propria (Em aberto / Concluido): conta separado do resto.
    prisma.pedidoDeVenda.groupBy({ by: ["status", "statusDoEnvio", "emMediacao"], where: { AND: [ondeSituacao, { NOT: ONDE_SO_SERVICO }] }, _count: { _all: true } }),
    prisma.pedidoDeVenda.groupBy({ by: ["status", "statusDoEnvio", "emMediacao"], where: { AND: [ondeSituacao, ONDE_SO_SERVICO] }, _count: { _all: true } }),
    // Codigo e Local (07/11/2026): os valores dos itens dos pedidos da lista, sem o filtro da propria coluna.
    prisma.itemDoPedidoDeVenda.findMany({
      where: { pedido: filtroDaLista({ ...filtro, codigos: undefined }) },
      select: { codigoNaOrigem: true, quantidadeDoKit: true, produto: { select: { sku: true } } },
    }),
    prisma.itemDoPedidoDeVenda.findMany({
      where: { pedido: filtroDaLista({ ...filtro, locais: undefined }), produto: { localizacao: { not: null } } },
      select: { produto: { select: { localizacao: true } } },
    }),
  ]);
  const status = new Set(porStatus.map((g) => g.status));
  const envio = new Set(porEnvio.map((g) => g.statusDoEnvio));
  const porSituacao = [...porSituacaoProduto, ...porSituacaoServico.map((g) => ({ ...g, soServico: true }))];
  const situacoes = new Set(porSituacao.map(situacaoDoPedido));
  // O numero de cada botao de situacao (pedido do dono em 12/11/2026, "como no Enviar hoje"): os pedidos da lista com os
  // outros filtros, sem o da propria situacao, para o numero nao mudar ao ligar ou desligar o botao.
  const contagemDasSituacoes = Object.fromEntries(SITUACOES.map((v) => [v, 0]));
  for (const g of porSituacao) contagemDasSituacoes[situacaoDoPedido(g)] += g._count._all;
  const ordenados = (valores) => [...new Set(valores.filter((v) => typeof v === "string" && v.trim()))].sort((a, b) => a.localeCompare(b, "pt-BR", { numeric: true }));
  return {
    status: ORDEM_DO_STATUS.filter((v) => status.has(v)),
    envio: ORDEM_DO_ENVIO.filter((v) => envio.has(v)),
    situacoes: SITUACOES.filter((v) => situacoes.has(v)),
    contagemDasSituacoes,
    codigos: ordenados(itensPorCodigo.map((i) => codigoVendido({ sku: i.produto?.sku, codigoNaOrigem: i.codigoNaOrigem, quantidadeDoKit: i.quantidadeDoKit }))),
    locais: ordenados(itensPorLocal.map((i) => i.produto?.localizacao)),
  };
}

/**
 * O lucro do periodo (pedido do dono em 04/11/2026), sobre a lista filtrada inteira (nao so a pagina), pela regra da
 * coluna Lucro: cancelado nao entra; devolvido e fechado entram com o real; os outros com o estimado (ou o real).
 * `semLucro` conta os pedidos sem lucro calculado (item sem custo).
 */
/** O lucro que conta de um pedido (a regra da coluna Lucro): null quando nao ha lucro calculado; cancelado nao chama. */
export function lucroQueConta(p) {
  return p.lucroFechado || p.status === "DEVOLVIDO" ? numero(p.lucroReal) : (numero(p.lucroEstimado) ?? numero(p.lucroReal));
}

export async function resumoDaLista(filtro = {}) {
  const pedidos = await prisma.pedidoDeVenda.findMany({
    where: filtroDaLista(filtro),
    select: { status: true, emMediacao: true, lucroFechado: true, lucroEstimado: true, lucroReal: true },
  });
  let lucro = 0;
  let semLucro = 0;
  for (const p of pedidos) {
    // Cancelado e em mediacao no ML nao entram no lucro do periodo (20/11/2026).
    if (foraDoFaturamento(p)) continue;
    const valor = lucroQueConta(p);
    if (valor === null) semLucro += 1;
    else lucro += valor;
  }
  return { lucro: Math.round(lucro * 100) / 100, pedidos: pedidos.length, semLucro };
}

/** Os canais das caixinhas de Vendas, na ordem que o dono pediu em 12/11/2026. */
export const CANAIS_DO_RESUMO = ["MERCADO_LIVRE", "BLING", "LOJA_INTEGRADA"];

const centavos = (valor) => Math.round(valor * 100) / 100;

/**
 * As caixinhas por canal de Vendas (pedido do dono em 12/11/2026): vendas em R$ (com a quantidade), lucro em R$ (com a
 * margem, `sobreAVenda`) e ticket medio de cada canal, mais o ticket medio geral. Seguem os filtros da lista MENOS o de canal: as
 * caixinhas existem para comparar os canais, e filtrar um zeraria as outras.
 * - Vendas e ticket: o `total` pago pelo cliente (com o frete cobrado); cancelado e devolvido nao entram (o dinheiro
 *   nao ficou, e um cancelado de R$ 0 puxaria a media para baixo).
 * - Lucro: a regra da coluna Lucro e do "Lucro no período" (`lucroQueConta`; devolvido entra com o prejuizo do frete).
 * - Margem (`sobreAVenda`): lucro / faturamento. O `custo` somado (o que o cliente pagou menos o lucro) ficou para a Geral.
 * `comLucro` falso (login sem `dado.custo`) nao devolve lucro nem margem.
 */
export async function resumoDosCanais(filtro = {}, { comLucro = false } = {}) {
  const pedidos = await prisma.pedidoDeVenda.findMany({
    where: { AND: [filtroDaLista({ ...filtro, canais: [] }), { status: { not: "CANCELADO" } }] },
    select: {
      canal: true,
      status: true,
      statusDoEnvio: true,
      emMediacao: true,
      total: true,
      lucroFechado: true,
      lucroEstimado: true,
      lucroReal: true,
      // So as linhas de servico (25/11/2026): a linha Servicos da Geral soma o total delas, ja com o desconto do item.
      itens: {
        where: { OR: [{ custoOrigem: "servico" }, { produto: { servico: true } }] },
        select: { total: true, quantidade: true, custoUnitarioCongelado: true },
      },
    },
  });
  // Servicos (pedido do dono em 25/11/2026): parte do faturamento e do lucro dos canais, mostrada a parte na Geral, que
  // passa a mostrar o "Lucro produtos" (o lucro sem a parte dos servicos). Sem NF por enquanto: o lucro do servico e o
  // valor da linha menos o custo (o mesmo de `parcelasDoReal`).
  // `noLucro*`: a parte dos servicos que esta DENTRO do lucro somado (so pedidos com lucro calculado), para tirar da Geral.
  const servicos = { pedidos: 0, faturamento: 0, lucro: 0, noLucro: 0, noCusto: 0, soServico: 0 };
  const porCanal = new Map(CANAIS_DO_RESUMO.map((canal) => [canal, { canal, pedidos: 0, faturamento: 0, lucro: 0, custo: 0, semLucro: 0 }]));
  for (const p of pedidos) {
    const soma = porCanal.get(p.canal);
    // A venda com reclamacao aberta no ML fica fora das caixinhas (faturamento e lucro) ate a mediacao fechar.
    if (!soma || foraDoFaturamento(p)) continue;
    const devolvido = p.status === "DEVOLVIDO" || p.statusDoEnvio === "DEVOLVIDO";
    const total = numero(p.total) ?? 0;
    const lucro = lucroQueConta(p);
    const doServico = devolvido ? 0 : (p.itens ?? []).reduce((s, item) => s + (numero(item.total) ?? 0), 0);
    const custoDoServico = devolvido ? 0 : (p.itens ?? []).reduce((s, item) => s + (numero(item.custoUnitarioCongelado) ?? 0) * Number(item.quantidade ?? 0), 0);
    if (!devolvido) {
      soma.pedidos += 1;
      soma.faturamento += total;
      if (p.itens?.length) {
        servicos.pedidos += 1;
        servicos.faturamento += doServico;
        servicos.lucro += doServico - custoDoServico;
      }
    }
    if (lucro === null) {
      if (!devolvido) soma.semLucro += 1;
      continue;
    }
    if (p.itens?.length && !devolvido) {
      servicos.noLucro += doServico - custoDoServico;
      servicos.noCusto += custoDoServico;
      if (Math.abs(total - doServico) < 0.005) servicos.soServico += 1;
    }
    soma.lucro += lucro;
    if (!devolvido) soma.custo += total - lucro;
  }
  const media = (valor, n) => (n > 0 ? centavos(valor / n) : null);
  // A caixinha Geral (pedido do dono em 12/11/2026) e a soma dos tres canais com as mesmas contas; a margem geral sai da
  // soma dos lucros sobre a soma das vendas, e nao da media das margens.
  const geral = [...porCanal.values()].reduce(
    (g, c) => ({ pedidos: g.pedidos + c.pedidos, faturamento: g.faturamento + c.faturamento, lucro: g.lucro + c.lucro, custo: g.custo + c.custo, semLucro: g.semLucro + c.semLucro }),
    { pedidos: 0, faturamento: 0, lucro: 0, custo: 0, semLucro: 0 },
  );
  const paraTela = (c) => ({
    pedidos: c.pedidos,
    faturamento: centavos(c.faturamento),
    ticket: media(c.faturamento, c.pedidos),
    // Lucro medio por venda (pedido do dono em 21/11/2026): o lucro dividido pelas vendas COM lucro calculado; a venda sem
    // custo nao entra no lucro, entao contar ela no divisor puxaria a media para baixo sem motivo.
    ...(comLucro
      ? {
          lucro: centavos(c.lucro),
          // MARGEM, o % do lucro sobre a VENDA (pedido do dono em 23/12/2026, opcao 1: "100 mil de faturamento e 10 mil de
          // lucro deve mostrar 10%"; e "nao usar mais markup"): o lucro dividido pelo faturamento inteiro, com as vendas sem
          // custo no divisor. O markup (lucro ÷ custo) que ficava aqui mostrava 66% num mes de 34% e saiu. Na Geral o divisor e o faturamento sem os servicos, porque o lucro e so de produtos.
          sobreAVenda: (c.faturamentoDoLucro ?? c.faturamento) > 0 ? c.lucro / (c.faturamentoDoLucro ?? c.faturamento) : null,
          semLucro: c.semLucro,
          lucroMedio: media(c.lucro, c.pedidos - c.semLucro - (c.soServico ?? 0)),
        }
      : {}),
  });
  // Na Geral, o lucro, a margem e o lucro medio sao SO de produtos: tira-se a parte dos servicos (o pedido so de servico
  // sai tambem do divisor do lucro medio). Os canais continuam com o lucro inteiro.
  const geralDeProdutos = {
    ...geral,
    lucro: geral.lucro - servicos.noLucro,
    custo: geral.custo - servicos.noCusto,
    faturamentoDoLucro: geral.faturamento - servicos.faturamento,
    soServico: servicos.soServico,
  };
  return {
    canais: [...porCanal.values()].map((c) => ({ canal: c.canal, ...paraTela(c) })),
    geral: paraTela(geralDeProdutos),
    servicos: {
      pedidos: servicos.pedidos,
      faturamento: centavos(servicos.faturamento),
      ...(comLucro ? { lucro: centavos(servicos.lucro) } : {}),
    },
  };
}

function itemParaTela(item) {
  return {
    ...item,
    precoUnitario: numero(item.precoUnitario),
    desconto: numero(item.desconto),
    total: numero(item.total),
    comissao: numero(item.comissao),
    custoUnitarioCongelado: numero(item.custoUnitarioCongelado),
    produto: item.produto ? { id: item.produto.id, sku: item.produto.sku, tituloBase: item.produto.tituloBase, localizacao: item.produto.localizacao ?? null, foto: fotoDe(item.produto) } : null,
  };
}

/** A conferencia da venda para a tela: o selo e, com a embalagem escolhida, o numero dela, as medidas e o peso do pacote. */
async function conferenciaParaTela(conferencia, pedido) {
  if (!conferencia) return null;
  const { id, situacao, concluidaPor, concluidaEm, embalagem, pesoKg } = conferencia;
  return {
    // O id leva o "Reenviar e-mail da nota" do rodape da venda a conferencia.
    id,
    situacao,
    concluidaPor,
    concluidaEm,
    embalagem: embalagem
      ? {
          id: embalagem.id,
          numero: embalagem.numero,
          tipo: embalagem.tipo,
          nome: embalagem.nome,
          comprimentoCm: numero(embalagem.comprimentoCm),
          larguraCm: numero(embalagem.larguraCm),
          alturaCm: numero(embalagem.alturaCm),
          pesoKg: numero(pesoKg),
        }
      : null,
    // Os passos da venda (nota, Como vai, etiqueta), so com a conferencia concluida.
    ...((await dadosDosPassos(conferencia, pedido)) ?? {}),
  };
}

/** Um pedido inteiro para a tela (Decimal vira numero); null quando nao existe. */
export async function lerPedidoDeVenda(id) {
  const p = await prisma.pedidoDeVenda.findUnique({
    where: { id },
    include: {
      // Os enderecos do cadastro (a aba Dados do cliente mostra o GERAL e, quando a entrega e outra, as duas).
      cliente: {
        select: {
          id: true,
          nome: true,
          nivel: true,
          documento: true,
          telefone: true,
          email: true,
          // Os e-mails de NF do cadastro preenchem o campo do cartao Nota fiscal (24/12/2026).
          emailsNotaFiscal: true,
          enderecos: { select: { tipo: true, cep: true, uf: true, cidade: true, bairro: true, logradouro: true, numero: true, complemento: true } },
        },
      },
      itens: { orderBy: { ordem: "asc" }, include: { produto: PRODUTO_DA_LINHA } },
      // A conferencia de vendas: o selo "Conferida" (entrega 1), a embalagem com o peso (entrega 2) e os passos da venda
      // (entrega 3a: as colunas da nota, do Como vai e da etiqueta alimentam `dadosDosPassos`); null quando ninguem conferiu.
      conferencia: { include: { embalagem: { select: { id: true, numero: true, tipo: true, nome: true, comprimentoCm: true, larguraCm: true, alturaCm: true } } } },
      contasFinanceiras: { where: { tipo: "RECEBER" }, orderBy: [{ parcela: "asc" }, { numero: "asc" }] },
      notaDeRetorno: { omit: { xml: true } },
    },
  });
  if (!p) return null;
  // `semAsContas`: a venda como veio do banco, sem a relacao crua (ela vai a tela ja cortada, em `contas`).
  const { contasFinanceiras, notaDeRetorno: _registro, ...semAsContas } = p;
  // Frete diluido da proposta (30/11/2026, pedido do dono no 18409 do SENAI): o cliente pagou o frete dentro do preco dos
  // itens, entao o Bling (e a NF) nao tem frete, e a aba Envio mostrava R$ 0,00 cobrado. A proposta que gerou o pedido diz
  // quanto foi; e so para a tela, o total e o lucro nao mudam (o valor ja esta nos itens).
  // A proposta de origem (30/11/2026, pedido do dono): o pedido mostra de que proposta veio, a OC do cliente e os anexos
  // dela (a OC e os e-mails), lidos de la a cada abertura: anexar na proposta depois ja aparece aqui, sem copia.
  const proposta =
    p.origem === "BLING"
      ? await prisma.propostaParaCliente.findFirst({
          where: { pedidoDeVendaBlingId: String(p.idExterno) },
          select: {
            numero: true,
            ocCliente: true,
            fretePorConta: true,
            frete: true,
            freteDiluido: true,
            transportadoraNome: true,
            cotacaoDoFrete: true,
            anexos: { orderBy: { criadoEm: "asc" }, select: { id: true, nomeOriginal: true, tipo: true, tamanho: true, criadoEm: true } },
            // Prazo, observacao do item e garantia (24/12/2026): a venda de proposta mostra os da proposta.
            garantia: true,
            // Venda que nasce de proposta ja vem com o vendedor dela (24/12/2026).
            vendedor: true,
            itens: { orderBy: { ordem: "asc" }, select: { produto: { select: { sku: true } }, prontaEntrega: true, prazoDiasUteis: true, observacao: true } },
          },
        })
      : null;
  // O que so o Rise guarda da venda (24/12/2026, pedidos do dono): os anexos, o link publico e, da venda criada ou
  // editada no Rise, o prazo e a observacao de cada item e a garantia (nada disso vai ao Bling). Vem do registro de
  // trabalho que virou a venda (o mais recente salvo); a venda de proposta le da proposta; ML e LI nao tem.
  const [anexos, doRise] = await Promise.all([
    prisma.anexoDaVenda.findMany({ where: { pedidoId: p.id }, orderBy: { criadoEm: "asc" }, select: { id: true, grupo: true, parcela: true, nomeOriginal: true, tamanho: true, criadoEm: true } }),
    prisma.rascunhoDeVenda.findFirst({
      where: { blingPedidoId: { not: null }, desfeitoEm: null, OR: [{ pedidoId: p.id }, { editaPedidoId: p.id }] },
      orderBy: { numero: "desc" },
      select: { garantia: true, vendedor: true, itens: true, ocCliente: true, fretePorConta: true, frete: true, transportadoraNome: true, cotacaoDoFrete: true },
    }),
  ]);
  // Desde 24/12/2026 (pedido do dono: observacao por item, prazo e garantia editaveis em qualquer canal e depois da
  // nota) o que foi editado na propria venda mora nela (`extrasDoRise`) e passa na frente do registro e da proposta.
  // Vendedor e e-mails da nota tambem moram ali, mas sozinhos nao contam como "itens editados na venda" (`itens` nulo).
  const daVenda = extrasGuardados(p.extrasDoRise);
  const guardados = daVenda?.itens ? daVenda : null;
  const extras = guardados
    ? guardados.itens.map((item) => ({ ...item }))
    : doRise
    ? (Array.isArray(doRise.itens) ? doRise.itens : []).map((item) => ({ sku: item.sku ?? null, prontaEntrega: item.prontaEntrega !== false, prazoDiasUteis: item.prazoDiasUteis ?? null, observacao: item.observacao ?? null }))
    : (proposta?.itens ?? []).map((item) => ({ sku: item.produto?.sku ?? null, prontaEntrega: item.prontaEntrega, prazoDiasUteis: item.prazoDiasUteis, observacao: item.observacao }));
  const temExtras = Boolean(guardados || doRise || proposta);
  const itensDaTela = p.itens.map(itemParaTela).map((item, indice) => {
    // Casa pelo codigo (o primeiro ainda nao usado) e, sem codigo, pela posicao da linha.
    const achado = extras.findIndex((extra) => extra && (item.produto?.sku ? extra.sku === item.produto.sku : !extra.sku && extras.indexOf(extra) === indice));
    const extra = achado >= 0 ? extras[achado] : null;
    if (achado >= 0) extras[achado] = null;
    return extra ? { ...item, prontaEntrega: extra.prontaEntrega, prazoDiasUteis: extra.prazoDiasUteis, observacaoDoItem: extra.observacao || null } : item;
  });
  const freteNoPreco = proposta?.freteDiluido && numero(proposta.frete) > 0 ? { valor: numero(proposta.frete), proposta: proposta.numero } : null;
  const freteCombinado = freteCombinadoDaVenda(p);
  // O Bling nao distingue "a combinar" de frete gratis (os dois sem valor): o Rise lembra do que gravou por ultimo.
  // Sem registro salvo, vale o da proposta que gerou a venda (27/12/2026, pedido do dono: "deve trazer tambem dados do
  // frete"); o "a combinar" dela nao entra, porque a tela o le como venda sem transporte. O diluido ja esta no preco dos
  // itens: valor 0, senao o frete seria cobrado duas vezes (`freteNoPreco` diz quanto foi).
  const freteSalvo = doRise
    ? {
        porConta: doRise.fretePorConta,
        valor: numero(doRise.frete),
        transportadora: doRise.transportadoraNome ?? null,
        // A venda salva antes de 27/12/2026 perdia a simulacao da proposta ao abrir: sem uma propria, vale a de la.
        cotacao: doRise.cotacaoDoFrete ?? proposta?.cotacaoDoFrete ?? null,
      }
    : proposta && proposta.fretePorConta !== "A_COMBINAR"
      ? { porConta: proposta.fretePorConta, valor: proposta.freteDiluido ? 0 : numero(proposta.frete), transportadora: proposta.transportadoraNome ?? null, cotacao: proposta.cotacaoDoFrete ?? null }
      : null;
  return {
    ...semAsContas,
    contas: contasDaVenda(contasFinanceiras),
    retorno: retornoParaTela(p),
    valorDaNota: valorDaNotaDeVenda(p),
    freteNoPreco,
    proposta: proposta ? { numero: proposta.numero, oc: proposta.ocCliente || null, anexos: proposta.anexos } : null,
    anexos,
    // Garantia de 90 dias em toda venda, de qualquer canal (pedido do dono em 24/12/2026: "90 dias em todos"): a venda
    // sem garantia gravada, e a que teve a garantia apagada, mostram o padrao na tela, no PDF e no link.
    garantia: (guardados ? guardados.garantia : doRise ? doRise.garantia : proposta?.garantia) || GARANTIA_PADRAO_DA_VENDA,
    vendedor: (typeof daVenda?.vendedor === "string" ? daVenda.vendedor : (doRise?.vendedor ?? proposta?.vendedor)) || null,
    semNf: p.origem === "BLING" && daVenda?.semNf === true,
    // O combinado depois da nota passa na frente; o do Bling fica em `pagamentoDoBling`, para quem edita o pedido de la.
    pagamento: pagamentoQueVale(p),
    pagamentoDoBling: p.pagamento,
    condicaoDePagamento: condicaoCombinada(p) ?? daVenda?.pagamento?.condicaoNome ?? null,
    pagamentoAlterado: daVenda?.pagamentoCombinado && condicaoCombinada(p) ? { em: daVenda.pagamentoCombinado.em, por: daVenda.pagamentoCombinado.por, desfaz: Boolean(daVenda.pagamentoCombinado.antes) } : null,
    entregueAMao: daVenda?.entregue ? { em: daVenda.entregue.em, por: daVenda.entregue.por } : null,
    // Os passos do envio marcados a mao (25/12/2026): o rastreio e a data de postagem ja entram no `envio`.
    envioAMao: p.origem === "BLING" ? (daVenda?.envioAMao ?? null) : null,
    // A transportadora combinada depois da nota (27/12/2026) passa na frente da do Bling.
    ...(p.origem === "BLING" ? { envio: envioComAMao(envioQueVale(p), daVenda?.envioAMao) } : {}),
    freteAlterado: freteCombinado ? { em: freteCombinado.em, por: freteCombinado.por, desfaz: Boolean(freteCombinado.antes) } : null,
    emailsDaNota: emailsDaNotaDaVenda({ extras: daVenda, cliente: p.cliente, emailDoComprador: p.emailDoComprador }),
    // O combinado depois da nota manda no tipo, na transportadora e na simulacao; o valor nunca muda.
    freteDoRise: freteCombinado
      ? { porConta: freteCombinado.porConta, valor: freteSalvo?.valor ?? null, transportadora: freteCombinado.transportadora ?? null, cotacao: freteCombinado.cotacao ?? null }
      : freteSalvo,
    ocDoCliente: doRise?.ocCliente || proposta?.ocCliente || null,
    temPrazoPorItem: temExtras,
    totalProdutos: numero(p.totalProdutos),
    desconto: numero(p.desconto),
    freteCobrado: numero(p.freteCobrado),
    total: numero(p.total),
    lucroEstimado: numero(p.lucroEstimado),
    lucroReal: numero(p.lucroReal),
    custoDoFreteManual: numero(p.custoDoFreteManual),
    itens: itensDaTela,
    conferencia: await conferenciaParaTela(p.conferencia, p),
    doRise: p.itens.some((item) => item.anuncioId),
    // So servico (04/12/2026, pedido do dono): sem aba Envio, situacao Em aberto / Concluido.
    soServico: ehPedidoSoDeServico(p.itens),
  };
}

// ---- Acoes do operador ----

/**
 * Refaz as pecas e o "Aguardando pecas" dos pedidos abertos (08/11/2026). As pecas eram calculadas so quando o canal
 * mudava o pedido, e o estoque vem do Bling de hora em hora: depois de cada leitura do estoque (worker) o pedido que ficou
 * sem a peca, ou que a ganhou, troca de status sozinho. Do mais antigo ao mais novo, um pedido por transacao.
 * @returns {{ conferidos: number, mudados: number }}
 */
export async function recalcularPecasDosPedidosAbertos() {
  const abertos = await prisma.pedidoDeVenda.findMany({
    where: { status: { in: [...STATUS_QUE_SEPARAM] } },
    orderBy: [{ dataDaVenda: "asc" }, { id: "asc" }],
    select: { id: true },
  });
  let mudados = 0;
  for (const { id } of abertos) {
    const mudou = await transacao(async (tx) => {
      const pedido = await tx.pedidoDeVenda.findUnique({ where: { id }, include: { itens: true } });
      if (!pedido || !STATUS_QUE_SEPARAM.has(pedido.status)) return false;
      const pecas = await calcularPecas(tx, pedido);
      const status = pecas.falta ? "AGUARDANDO_PECAS" : pedido.emSeparacao ? "EM_SEPARACAO" : "PAGO";
      // Comparacao sem a ordem das chaves (09/11/2026): o JSONB devolve as chaves em outra ordem, o `JSON.stringify` dava
      // "mudou" sempre e os 19 pedidos pagos eram regravados a cada leitura de estoque, e o `atualizadoEm` nunca parava.
      if (status === pedido.status && jsonEstavel(pecas) === jsonEstavel(pedido.pecas ?? null)) return false;
      await tx.pedidoDeVenda.update({ where: { id }, data: { status, pecas } });
      return true;
    });
    if (mudou) mudados += 1;
  }
  return { conferidos: abertos.length, mudados };
}

// O que "em separacao" grava, numa regra so para o botao do pedido e para a folha de separacao.
const AO_MARCAR_SEPARACAO = Object.freeze({ emSeparacao: true, status: "EM_SEPARACAO" });
const aoDesmarcarSeparacao = (pedido) => ({ emSeparacao: false, status: pedido.status === "EM_SEPARACAO" ? (pedido.pecas?.falta ? "AGUARDANDO_PECAS" : "PAGO") : pedido.status });

/** Liga ou desliga "em separacao" (so em PAGO, AGUARDANDO_PECAS e EM_SEPARACAO). */
export async function marcarEmSeparacao(id, ligado) {
  const pedido = await prisma.pedidoDeVenda.findUnique({ where: { id }, select: { status: true, pecas: true } });
  if (!pedido) return { ok: false, erro: "Pedido não encontrado." };
  if (!STATUS_QUE_SEPARAM.has(pedido.status)) return { ok: false, erro: "Só um pedido pago pode entrar em separação." };
  const dados = ligado ? AO_MARCAR_SEPARACAO : aoDesmarcarSeparacao(pedido);
  await prisma.pedidoDeVenda.update({ where: { id }, data: dados });
  return { ok: true, status: dados.status };
}

const idsUnicos = (ids) => [...new Set((Array.isArray(ids) ? ids : []).filter((id) => typeof id === "string" && id !== ""))];

/**
 * Imprimir a folha de separacao marca as vendas (05/12/2026): so as pagas e as que aguardam pecas; a que ja estava em
 * separacao e a que ja saiu nao mudam. Devolve as que ESTE clique marcou, que sao as que o Desfazer dele devolve. A
 * condicao do status vai no proprio UPDATE: de dois cliques ao mesmo tempo, a venda e de um so.
 * @returns {Promise<{ ok: true, marcadas: string[] }>}
 */
export async function marcarParaAFolha(ids) {
  const lista = idsUnicos(ids);
  if (lista.length === 0) return { ok: true, marcadas: [] };
  const mudadas = await prisma.pedidoDeVenda.updateManyAndReturn({ where: { id: { in: lista }, status: { in: STATUS_QUE_A_FOLHA_MARCA } }, data: AO_MARCAR_SEPARACAO, select: { id: true } });
  return { ok: true, marcadas: mudadas.map((p) => p.id) };
}

/**
 * O Desfazer da folha: cada venda ainda em separacao volta ao status de antes (aguardando pecas se falta peca, senao paga),
 * pela regra do botao do pedido. A que ja saiu ou ja foi desmarcada fica como esta.
 * @returns {Promise<{ ok: true, desmarcadas: string[] }>}
 */
export async function desmarcarDaFolha(ids) {
  const lista = idsUnicos(ids);
  if (lista.length === 0) return { ok: true, desmarcadas: [] };
  const emSeparacao = await prisma.pedidoDeVenda.findMany({ where: { id: { in: lista }, status: "EM_SEPARACAO" }, select: { id: true, status: true, pecas: true } });
  const desmarcadas = [];
  for (const pedido of emSeparacao) {
    const { count } = await prisma.pedidoDeVenda.updateMany({ where: { id: pedido.id, status: "EM_SEPARACAO" }, data: aoDesmarcarSeparacao(pedido) });
    if (count === 1) desmarcadas.push(pedido.id);
  }
  return { ok: true, desmarcadas };
}

const totaisGravados = (pedido) => ({ totalProdutos: numero(pedido.totalProdutos), desconto: numero(pedido.desconto), total: numero(pedido.total) });

/** O real do pedido do Bling com o frete digitado e a etiqueta do Rise, gravado com o aviso de divergencia. */
async function refazerRealDoBling(tx, pedido, custoDoFreteManual) {
  const real = parcelasDoReal({
    origem: pedido.origem,
    itens: pedido.itens,
    totais: totaisGravados(pedido),
    envio: pedido.envio,
    pagamento: pedido.pagamento,
    custoDoFreteManual,
    custoDaEtiqueta: await custoDaEtiquetaDoPedido(tx, pedido.id),
    taxas: await taxasDoCanal(tx, pedido.origem),
    estimativa: pedido.estimativa ?? {},
    semNf: vendaSemNf(pedido),
  });
  const avisos = new Set(pedido.avisos.filter((aviso) => aviso !== "lucroDivergente"));
  if (lucroDivergente(pedido.estimativa?.lucro, real.lucro)) avisos.add("lucroDivergente");
  await tx.pedidoDeVenda.update({
    where: { id: pedido.id },
    data: { custoDoFreteManual, real, lucroReal: real.lucro, lucroFechado: lucroFechado({ status: pedido.status, real }), avisos: [...avisos] },
  });
  return real;
}

/** So no Bling: grava o frete que o operador pagou e refaz o lucro real. */
export async function salvarCustoDoFreteManual(id, valor) {
  const custo = valor === null || valor === undefined || valor === "" ? null : Number(valor);
  if (custo !== null && !(Number.isFinite(custo) && custo >= 0)) return { ok: false, erro: "Informe um valor em reais." };
  return transacao(async (tx) => {
    const pedido = await tx.pedidoDeVenda.findUnique({ where: { id }, include: { itens: { orderBy: { ordem: "asc" } } } });
    if (!pedido) return { ok: false, erro: "Pedido não encontrado." };
    if (pedido.origem !== "BLING") return { ok: false, erro: "O frete manual só vale para pedido do Bling." };
    return { ok: true, real: await refazerRealDoBling(tx, pedido, custo) };
  });
}

export const MAXIMO_DAS_OBSERVACOES = 500;

/** Ha nota valendo (emitida e nao cancelada nem recusada)? */
const notaVale = (nf) => Boolean(nf && (nf.numero || nf.idExterno || nf.chave)) && !/cancel|rejei|reject|deneg/i.test(String(nf.status ?? ""));

/** O Confirmar e o Salvar da venda gravam nela a condicao de pagamento escolhida e, na venda nova, o "Sem NF" da tela. */
export async function guardarNaVenda(id, { pagamento = null, combinado = null, frete = null, semNf = false } = {}) {
  const atual = await prisma.pedidoDeVenda.findUnique({ where: { id }, select: { extrasDoRise: true } });
  if (!atual) return;
  const extras = { ...(atual.extrasDoRise && typeof atual.extrasDoRise === "object" && !Array.isArray(atual.extrasDoRise) ? atual.extrasDoRise : {}) };
  if (pagamento) extras.pagamento = pagamento;
  if (combinado) extras.pagamentoCombinado = combinado;
  if (frete) extras.freteCombinado = frete;
  if (semNf) extras.semNf = true;
  await prisma.pedidoDeVenda.update({ where: { id }, data: { extrasDoRise: extras } });
  if (semNf) await refazerLucroPelaNota(id);
}

const MAXIMO_DA_OBSERVACAO_DO_ITEM = 500;
const MAXIMO_DA_GARANTIA = 120;

/**
 * Observacao e prazo de um item, ou a garantia, editados NA VENDA (pedido do dono em 24/12/2026): vale em qualquer canal e
 * depois da nota fiscal, porque fica so no Rise (tela, PDF e link publico). `mudanca` = { garantia } ou { item: { indice,
 * prontaEntrega, prazoDiasUteis, observacao } } ou { tudo } (o Desfazer regrava o que havia antes, inclusive nulo). A
 * primeira gravacao copia para a venda o que ela ja mostrava (do registro de trabalho ou da proposta), para nada se perder.
 */
export async function salvarExtrasDaVenda(id, mudanca) {
  const venda = await lerPedidoDeVenda(String(id ?? ""));
  if (!venda) return { ok: false, erro: "Pedido não encontrado." };
  const anterior = (await prisma.pedidoDeVenda.findUnique({ where: { id: venda.id }, select: { extrasDoRise: true } }))?.extrasDoRise ?? null;
  let novo;
  if (mudanca && "tudo" in mudanca) {
    novo = mudanca.tudo === null ? null : extrasGuardados(mudanca.tudo);
    if (mudanca.tudo !== null && !novo) return { ok: false, erro: "Dados inválidos." };
  } else if (typeof mudanca?.semNf === "boolean") {
    if (venda.origem !== "BLING") return { ok: false, erro: "A nota desta venda é do canal de venda." };
    if (mudanca.semNf && notaVale(venda.nf)) return { ok: false, erro: "A venda já tem nota fiscal." };
    novo = { ...(anterior && typeof anterior === "object" && !Array.isArray(anterior) ? anterior : {}) };
    if (mudanca.semNf) novo.semNf = true;
    else delete novo.semNf;
  } else if (typeof mudanca?.vendedor === "string" || typeof mudanca?.emailsNf === "string") {
    // Vendedor e e-mails da nota (24/12/2026): so a chave mudada; o prazo, a observacao e a garantia ficam onde estao.
    const base = anterior && typeof anterior === "object" && !Array.isArray(anterior) ? anterior : {};
    if (typeof mudanca.vendedor === "string") {
      if (mudanca.vendedor.length > MAXIMO_DA_GARANTIA) return { ok: false, erro: `Vendedor com no máximo ${MAXIMO_DA_GARANTIA} caracteres.` };
      novo = { ...base, vendedor: mudanca.vendedor.trim() };
    } else {
      const { validos, invalidos } = listaDeEmails(mudanca.emailsNf);
      if (invalidos.length) return { ok: false, erro: `E-mail inválido: ${invalidos[0].slice(0, 80)}` };
      if (validos.length > MAXIMO_DE_EMAILS_DA_NOTA) return { ok: false, erro: `No máximo ${MAXIMO_DE_EMAILS_DA_NOTA} e-mails.` };
      novo = { ...base, emailsNf: validos.join("; ") };
    }
  } else {
    // Vendedor e e-mails da nota que a venda ja guarda continuam (o `extrasGuardados` os traz de volta).
    const mantidos = extrasQueFicam(anterior) ?? {};
    novo = {
      ...mantidos,
      garantia: venda.garantia ?? null,
      itens: venda.itens.map((item) => ({ sku: item.produto?.sku ?? null, prontaEntrega: item.prontaEntrega !== false, prazoDiasUteis: item.prontaEntrega === false ? Number(item.prazoDiasUteis) || null : null, observacao: item.observacaoDoItem ?? null })),
    };
    if (typeof mudanca?.garantia === "string") {
      if (mudanca.garantia.length > MAXIMO_DA_GARANTIA) return { ok: false, erro: `Garantia com no máximo ${MAXIMO_DA_GARANTIA} caracteres.` };
      novo.garantia = mudanca.garantia.trim() || null;
    } else if (mudanca?.item) {
      const linha = novo.itens[Number(mudanca.item.indice)];
      if (!linha) return { ok: false, erro: "Item não encontrado na venda." };
      const observacao = String(mudanca.item.observacao ?? "").trim();
      if (observacao.length > MAXIMO_DA_OBSERVACAO_DO_ITEM) return { ok: false, erro: `Observação com no máximo ${MAXIMO_DA_OBSERVACAO_DO_ITEM} caracteres.` };
      const dias = Number(mudanca.item.prazoDiasUteis);
      const comPrazo = mudanca.item.prontaEntrega === false;
      if (comPrazo && (!Number.isInteger(dias) || dias < 1 || dias > 999)) return { ok: false, erro: "O prazo vai de 1 a 999 dias." };
      Object.assign(linha, { observacao: observacao || null, prontaEntrega: !comPrazo, prazoDiasUteis: comPrazo ? dias : null });
    } else return { ok: false, erro: "Nada a salvar." };
  }
  // A entrega marcada a mao nao e editada por aqui: fica a que a venda ja tem, seja o que for que a tela mandou.
  const entregue = extrasGuardados(anterior)?.entregue ?? null;
  if (entregue) novo = { ...(novo ?? {}), entregue };
  else if (novo) delete novo.entregue;
  const envioAMao = extrasGuardados(anterior)?.envioAMao ?? null;
  if (envioAMao) novo = { ...(novo ?? {}), envioAMao };
  else if (novo) delete novo.envioAMao;
  // A condicao de pagamento tambem nao: so o Confirmar e o Salvar da venda a trocam.
  const pagamento = extrasGuardados(anterior)?.pagamento ?? null;
  if (pagamento) novo = { ...(novo ?? {}), pagamento };
  else if (novo) delete novo.pagamento;
  // Nem o pagamento combinado depois da nota: ele anda junto das contas a receber (`alterarPagamento.js`).
  const pagamentoCombinado = extrasGuardados(anterior)?.pagamentoCombinado ?? null;
  if (pagamentoCombinado) novo = { ...(novo ?? {}), pagamentoCombinado };
  else if (novo) delete novo.pagamentoCombinado;
  // Nem o frete combinado: tem o codigo e o Desfazer dele (`alterarFrete.js`).
  const freteCombinado = extrasGuardados(anterior)?.freteCombinado ?? null;
  if (freteCombinado) novo = { ...(novo ?? {}), freteCombinado };
  else if (novo) delete novo.freteCombinado;
  const mudouANota = (extrasGuardados(anterior)?.semNf === true) !== (novo?.semNf === true);
  await prisma.pedidoDeVenda.update({ where: { id: venda.id }, data: { extrasDoRise: novo ?? Prisma.DbNull } });
  if (mudouANota) await refazerLucroPelaNota(venda.id);
  return { ok: true, anterior };
}

/**
 * As observacoes do Rise na venda (05/12/2026): o recado de quem atende para quem separa, que sai na folha de separacao.
 * Aparado; vazio vira nulo. Devolve o texto de ANTES, que e o que o Desfazer da tela regrava. A observacao do cliente
 * (`observacaoDoCliente`, lida da Loja Integrada) e outro campo e nunca e tocada aqui.
 */
export async function salvarObservacoes(id, texto) {
  if (texto !== null && texto !== undefined && typeof texto !== "string") return { ok: false, erro: "Observações inválidas." };
  const novo = (texto ?? "").trim() || null;
  if (novo && novo.length > MAXIMO_DAS_OBSERVACOES) return { ok: false, erro: `Observações com no máximo ${MAXIMO_DAS_OBSERVACOES} caracteres.` };
  return transacao(async (tx) => {
    const pedido = await tx.pedidoDeVenda.findUnique({ where: { id }, select: { observacoes: true } });
    if (!pedido) return { ok: false, erro: "Pedido não encontrado." };
    if (pedido.observacoes !== novo) await tx.pedidoDeVenda.update({ where: { id }, data: { observacoes: novo } });
    return { ok: true, anterior: pedido.observacoes ?? null };
  });
}

/** O "Sem NF" mudou: a estimativa congelada e o real sao refeitos com ou sem o imposto, mesmo com o lucro ja fechado. */
async function refazerLucroPelaNota(id) {
  await transacao(async (tx) => {
    const pedido = await tx.pedidoDeVenda.findUnique({ where: { id }, include: { itens: { orderBy: { ordem: "asc" } } } });
    if (!pedido || pedido.origem !== "BLING" || pedido.status === "DEVOLVIDO") return;
    const agora = new Date();
    const nova = parcelasDaEstimativa({
      origem: pedido.origem,
      itens: pedido.itens,
      totais: totaisGravados(pedido),
      taxas: await taxasDoCanal(tx, pedido.origem),
      freteDaProposta: await freteDaPropostaDoPedido(tx, pedido.idExterno),
      semNf: vendaSemNf(pedido),
      calculadoEm: agora.toISOString(),
    });
    await tx.pedidoDeVenda.update({ where: { id }, data: { estimativa: nova, lucroEstimado: nova.lucro } });
    await refazerRealDoBling(tx, { ...pedido, estimativa: nova }, numero(pedido.custoDoFreteManual));
  });
}

/**
 * O recalculo unico de 26/12/2026 (`scripts/lucro-com-desconto.js`): estimativa e real da venda do Bling ou da Loja Integrada com
 * o desconto geral, mesmo com o lucro fechado, so com o que esta gravado (nenhum canal e lido). `confirmo` falso so calcula. Nula
 * quando nao ha o que mudar. A divergencia aceita continua aceita: o desconto sai igual dos dois lados.
 */
export async function lucroComDesconto(id, { confirmo = false } = {}) {
  return transacao(async (tx) => {
    const pedido = await tx.pedidoDeVenda.findUnique({ where: { id }, include: { itens: { orderBy: { ordem: "asc" } } } });
    if (!pedido || pedido.origem === "MERCADO_LIVRE" || pedido.status === "DEVOLVIDO") return null;
    const desconto = descontoDaVenda(pedido.origem, totaisGravados(pedido));
    const emDia = (conta) => !conta || (numero(conta.desconto) ?? 0) === desconto;
    if (emDia(pedido.real) && emDia(pedido.estimativa)) return null;
    const semNf = vendaSemNf(pedido);
    const taxas = await taxasDoCanal(tx, pedido.origem);
    const base = { origem: pedido.origem, itens: pedido.itens, totais: totaisGravados(pedido), taxas, semNf };
    const refeita = parcelasDaEstimativa({ ...base, freteDaProposta: pedido.origem === "BLING" ? await freteDaPropostaDoPedido(tx, pedido.idExterno) : null });
    // Congelada: so o que o desconto muda. O frete padrao das Taxas de hoje pode ser outro.
    const antiga = pedido.estimativa;
    const estimativa = antiga?.origem === "lucroNaLoja" && refeita.lucro !== null ? { ...refeita, frete: antiga.frete, lucro: centavos(refeita.lucro + refeita.frete - (numero(antiga.frete) ?? 0)), calculadoEm: antiga.calculadoEm } : antiga;
    const real = pedido.real && parcelasDoReal({
      ...base,
      envio: pedido.envio,
      pagamento: pedido.pagamento,
      custoDoFreteManual: numero(pedido.custoDoFreteManual),
      custoDaEtiqueta: await custoDaEtiquetaDoPedido(tx, pedido.id),
      taxaCobrada: pedido.origem === "LOJA_INTEGRADA" ? (pedido.mercadoPago?.taxa ?? null) : null,
      estimativa: estimativa ?? {},
    });
    // Fechado: a comissao e o frete sao os do dia; so o desconto e o imposto entram na conta.
    if (real && pedido.lucroFechado) {
      Object.assign(real, { comissao: pedido.real.comissao, tarifaFixa: pedido.real.tarifaFixa, frete: pedido.real.frete, fontes: pedido.real.fontes });
      real.lucro = real.custo === null ? null : centavos(real.receita - real.desconto - real.comissao - real.tarifaFixa - real.frete - real.imposto - real.custo);
    }
    const lucros = { lucroEstimado: estimativa?.lucro ?? null, lucroReal: real?.lucro ?? null };
    const liquidoMP = pedido.mercadoPago?.conferencia?.liquidoMP ?? null;
    const aceita = divergenciaAceitaVale(pedido.divergenciaAceita, { lucroEstimado: pedido.lucroEstimado, lucroReal: pedido.lucroReal, liquidoMP });
    const avisos = new Set(pedido.avisos.filter((aviso) => aviso !== "lucroDivergente"));
    if (!aceita && lucroDivergente(lucros.lucroEstimado, lucros.lucroReal)) avisos.add("lucroDivergente");
    if (confirmo) {
      await tx.pedidoDeVenda.update({
        where: { id },
        data: { estimativa: jsonOuNulo(estimativa), real: jsonOuNulo(real), ...lucros, avisos: [...avisos], ...(aceita && { divergenciaAceita: { ...pedido.divergenciaAceita, ...lucros } }) },
      });
    }
    return { numeroDaVenda: pedido.numeroDaVenda, origem: pedido.origem, desconto, antes: { estimado: numero(pedido.lucroEstimado), real: numero(pedido.lucroReal) }, depois: { estimado: lucros.lucroEstimado, real: lucros.lucroReal } };
  });
}

/**
 * Depois de comprar ou cancelar a etiqueta pelo Rise (modulo de frete): refaz o real do pedido MESMO com o lucro
 * fechado, porque o custo do frete mudou. So o pedido do Bling usa o envio do Rise; os outros nao mudam.
 */
export async function recalcularLucroDoPedido(id) {
  return transacao(async (tx) => {
    const pedido = await tx.pedidoDeVenda.findUnique({ where: { id }, include: { itens: { orderBy: { ordem: "asc" } } } });
    if (!pedido) return { ok: false, erro: "Pedido não encontrado." };
    if (pedido.origem !== "BLING" || pedido.status === "DEVOLVIDO") return { ok: true, real: pedido.real ?? null };
    return { ok: true, real: await refazerRealDoBling(tx, pedido, numero(pedido.custoDoFreteManual)) };
  });
}

/** Liga o pedido a um cliente do cadastro (tira o aviso de cliente sem documento). */
export async function vincularCliente(id, clienteId) {
  const [pedido, cliente] = await Promise.all([
    prisma.pedidoDeVenda.findUnique({ where: { id }, select: { avisos: true } }),
    clienteId ? prisma.cliente.findUnique({ where: { id: clienteId }, select: { id: true } }) : null,
  ]);
  if (!pedido) return { ok: false, erro: "Pedido não encontrado." };
  if (!cliente) return { ok: false, erro: "Cliente não encontrado." };
  await prisma.pedidoDeVenda.update({
    where: { id },
    data: { clienteId: cliente.id, avisos: pedido.avisos.filter((aviso) => aviso !== "clienteSemDocumento") },
  });
  await tentarSincronizarContas(id);
  return { ok: true };
}

/**
 * Os clientes que a janela Vincular cliente oferece: pelo nome (sem caixa) ou pelo CPF/CNPJ (com ou sem pontos; o
 * documento e gravado formatado, entao os digitos digitados sao procurados nas duas formas). Ate 10, por nome.
 */
export async function buscarClientesParaVincular(texto) {
  const termo = String(texto ?? "").trim();
  if (!termo) return [];
  const digitos = termo.replace(/\D/g, "");
  const ou = [{ nome: { contains: termo, mode: "insensitive" } }, { documento: { contains: termo } }];
  if (digitos.length >= 3) {
    const formatado = digitos.length === 11 ? `${digitos.slice(0, 3)}.${digitos.slice(3, 6)}.${digitos.slice(6, 9)}-${digitos.slice(9)}` : null;
    const cnpj = digitos.length === 14 ? `${digitos.slice(0, 2)}.${digitos.slice(2, 5)}.${digitos.slice(5, 8)}/${digitos.slice(8, 12)}-${digitos.slice(12)}` : null;
    for (const forma of [formatado, cnpj].filter(Boolean)) ou.push({ documento: forma });
  }
  return prisma.cliente.findMany({ where: { OR: ou }, orderBy: { nome: "asc" }, take: 10, select: { id: true, nome: true, documento: true, nivel: true } });
}

/**
 * "Criar com este nome" (janela Vincular cliente): cria o cliente com o nome, o contato e o endereco de entrega do
 * pedido, mesmo sem CPF/CNPJ, e o liga ao pedido. Recusa quando o pedido ja tem cliente.
 */
export async function criarClienteDoPedido(id) {
  const resultado = await transacao(async (tx) => {
    const pedido = await tx.pedidoDeVenda.findUnique({ where: { id } });
    if (!pedido) return { ok: false, erro: "Pedido não encontrado." };
    if (pedido.clienteId) return { ok: false, erro: "Este pedido já tem cliente." };
    const normalizado = {
      origem: pedido.origem,
      canal: pedido.canal,
      numero: pedido.numero,
      comprador: { nome: pedido.nomeDoComprador, documento: pedido.documentoDoComprador, email: pedido.emailDoComprador, telefone: pedido.telefoneDoComprador },
      enderecoDeEntrega: pedido.enderecoDeEntrega ?? {},
    };
    const { clienteId } = await clienteDoPedido(tx, normalizado, { semDocumento: true });
    if (!clienteId) return { ok: false, erro: "Não foi possível criar o cliente." };
    await tx.pedidoDeVenda.update({
      where: { id },
      data: { clienteId, avisos: pedido.avisos.filter((aviso) => aviso !== "clienteSemDocumento") },
    });
    return { ok: true, clienteId };
  });
  if (resultado.ok) await tentarSincronizarContas(id);
  return resultado;
}

/**
 * Anota no pedido do ML ou da LI o espelho dele no Bling (o numero e o id de la). false quando o pedido nao existe.
 * "clone" quando o pedido ja tem OUTRO pedido do Bling ligado: e um pedido clonado no Bling, que herda a loja e o numero
 * da loja do original (26/11/2026: o 18367 clonado do 18318 trocou o numero do Bling do pedido 1418 da LI e nunca virou
 * pedido). Quem chama le esse como pedido do Bling. O mesmo espelho lido de novo (mesmo id) continua casando.
 */
export async function espelharNoBling(origem, numeroNaLoja, { blingPedidoId, blingNumero }) {
  const pedido = await prisma.pedidoDeVenda.findFirst({
    // O Bling grava no numeroLoja o numero do carrinho (pack) quando o pedido do ML tem um, senao o do pedido (medido na
    // VPS em 04/11/2026: 14 dos 15 eram o pack).
    where: { origem, OR: [{ idExterno: String(numeroNaLoja) }, { numero: String(numeroNaLoja) }, { packId: String(numeroNaLoja) }] },
    select: { id: true, avisos: true, blingPedidoId: true },
  });
  if (!pedido) return false;
  if (pedido.blingPedidoId && blingPedidoId !== null && blingPedidoId !== undefined && pedido.blingPedidoId !== String(blingPedidoId)) return "clone";
  await prisma.pedidoDeVenda.update({
    where: { id: pedido.id },
    data: {
      blingPedidoId: blingPedidoId === null || blingPedidoId === undefined ? null : String(blingPedidoId),
      blingNumero: blingNumero === null || blingNumero === undefined ? null : String(blingNumero),
      // A copia chegou ao Bling: o aviso de espelho ausente (rotina de leitura) sai junto.
      avisos: pedido.avisos.filter((aviso) => aviso !== "espelhoNoBlingAusente"),
    },
  });
  return true;
}

/**
 * Pedidos cujo aviso ja nao vale (pedido do dono em 09/11/2026: o 910207 ficou conferido e com custo, e o pedido seguiu
 * "produto nao conferido" e sem lucro). A rotina so le o que MUDOU na origem, entao um pedido antigo nunca refazia o casamento
 * com o produto. Aqui o casamento e refeito so no banco (sem rede) e devolve `{ origem, idExterno }` de quem mudaria: o
 * produto agora esta conferido, o item agora tem custo, ou o anuncio vendido agora existe no Rise (estimativa de novo).
 */
export async function pedidosParaReconferir({ limite = 40, idsExternos = null } = {}) {
  const candidatos = await prisma.pedidoDeVenda.findMany({
    where: {
      avisos: { hasSome: ["semCusto", "produtoNaoConferido", "semEstimativa", "produtoForaDoRise"] },
      // So o teste restringe: a rotina olha todos.
      ...(Array.isArray(idsExternos) ? { idExterno: { in: idsExternos.map(String) } } : {}),
    },
    orderBy: [{ dataDaVenda: "desc" }, { id: "asc" }],
    take: 300,
    select: { id: true, origem: true, idExterno: true, avisos: true, dataDaVenda: true, itens: { orderBy: { ordem: "asc" }, select: { idNaOrigem: true, codigoNaOrigem: true, quantidade: true } } },
  });
  const mudariam = [];
  for (const pedido of candidatos) {
    const agora = await casarItens(prisma, { origem: pedido.origem, itens: pedido.itens });
    const depois = new Set(agora.avisos);
    const tinha = new Set(pedido.avisos);
    const melhorou =
      (tinha.has("semCusto") && !depois.has("semCusto")) ||
      (tinha.has("produtoNaoConferido") && !depois.has("produtoNaoConferido")) ||
      (tinha.has("produtoForaDoRise") && !depois.has("produtoForaDoRise")) ||
      // A estimativa depende de ler o ML: so se tenta de novo nos 30 dias, para o aviso que nao se resolve nao custar rede para sempre.
      (tinha.has("semEstimativa") && Date.now() - new Date(pedido.dataDaVenda).getTime() < 30 * 86400000 && agora.itens.some((item) => item.anuncioId));
    if (melhorou) mudariam.push({ id: pedido.id, origem: pedido.origem, idExterno: pedido.idExterno, semCusto: tinha.has("semCusto") });
    if (mudariam.length >= limite) break;
  }
  return mudariam;
}

/** Reabre o lucro de um pedido que fechou sem custo, para a releitura refazer o real (o fechado nunca se refaz). */
export async function reabrirLucroDoPedido(id) {
  await prisma.pedidoDeVenda.update({ where: { id }, data: { lucroFechado: false } });
}

/** Releitura do Mercado Pago a cada 6 h por pedido, ate o dinheiro ser liberado. */
const INTERVALO_DO_MERCADO_PAGO_MS = 6 * 60 * 60 * 1000;
/** Venda mais velha que isso nao se confere mais (o Mercado Pago libera em ate ~30 dias). */
const JANELA_DO_MERCADO_PAGO_MS = 60 * 24 * 60 * 60 * 1000;
/** Em mediacao o dinheiro fica preso bem mais tempo que isso. */
const JANELA_DA_MEDIACAO_MS = 180 * 24 * 60 * 60 * 1000;

const ESPERA_O_ESTORNO = Prisma.sql`"mercadoPago" IS NOT NULL AND EXISTS (
  SELECT 1 FROM "ContaFinanceira" c WHERE c."pedidoId" = "PedidoDeVenda".id AND c.status <> 'CANCELADA' AND c.aviso->>'tipo' = 'devolvidaML')`;

/**
 * Pedidos do ML e da LI para reler o Mercado Pago ou o Pagali (09/11/2026): os que ainda nao tem o que o Mercado Pago creditou e os de dinheiro
 * ainda nao liberado (um estorno ou ajuste de frete muda o valor ate la). A rotina so le o que mudou no ML, e a liberacao do
 * dinheiro nao muda o pedido. Os mais antigos primeiro, um pedido no maximo a cada 6 h (`mercadoPago.lidoEm`).
 *
 * O resumo lido em mediacao (25/12/2026) entra mesmo cancelado ou com `liberado` (que ali e so o do frete), a cada 6 h e por
 * 180 dias da venda em vez de 60: a conta a receber fica parada enquanto ele disser isso, e so uma leitura nova a solta.
 *
 * Loja Integrada (25/12/2026): a venda paga entra pela mesma regra, com o Pix lido no Pagali e o cartao no Mercado Pago.
 *
 * A venda cancelada ou devolvida com a conta esperando o estorno (aviso `devolvidaML`) tambem entra, mesmo ja liberada: so a
 * leitura do estorno tira o aviso e a baixa automatica.
 */
export async function pedidosParaConferirNoMercadoPago({ limite = 10, agora = new Date(), idsExternos = null } = {}) {
  const instante = new Date(agora).getTime();
  // A fila e pela data da ULTIMA LEITURA do Mercado Pago (`mercadoPago.lidoEm`), e nao pelo `atualizadoEm` (09/11/2026, VPS):
  // o recalculo das pecas regravava os pedidos pagos a cada 15 min e os 12 sem o Mercado Pago nunca ficavam "parados" o
  // bastante para entrar. Sem o Mercado Pago (nunca lido): na proxima volta. Lido e com o dinheiro nao liberado (ou com a
  // marca de falha): a cada 6 h. O `lidoEm` e ISO em UTC, entao a comparacao de texto e a de data.
  const seisHorasAtras = new Date(instante - INTERVALO_DO_MERCADO_PAGO_MS).toISOString();
  const soEstes = Array.isArray(idsExternos) ? Prisma.sql`AND "idExterno" IN (${Prisma.join(idsExternos.map(String))})` : Prisma.empty;
  return prisma.$queryRaw`
    SELECT id, origem::text AS origem, "idExterno"
    FROM "PedidoDeVenda"
    WHERE (origem = 'MERCADO_LIVRE' OR (origem = 'LOJA_INTEGRADA' AND status <> 'AGUARDANDO_PAGAMENTO'))
      AND (status <> 'CANCELADO' OR "mercadoPago"->>'emMediacao' = 'true' OR (${ESPERA_O_ESTORNO}))
      AND ("dataDaVenda" >= ${new Date(instante - JANELA_DO_MERCADO_PAGO_MS)}
        OR ("mercadoPago"->>'emMediacao' = 'true' AND "dataDaVenda" >= ${new Date(instante - JANELA_DA_MEDIACAO_MS)}))
      AND ("mercadoPago" IS NULL
        OR ((COALESCE("mercadoPago"->>'liberado', 'false') <> 'true' OR "mercadoPago"->>'emMediacao' = 'true' OR (${ESPERA_O_ESTORNO})) AND COALESCE("mercadoPago"->>'lidoEm', '') < ${seisHorasAtras}))
      ${soEstes}
    ORDER BY ("mercadoPago" IS NULL) DESC, COALESCE("mercadoPago"->>'lidoEm', '') ASC, id ASC
    LIMIT ${limite}`;
}

/**
 * A releitura falhou (o pedido no ML ou o Mercado Pago): grava a tentativa em `mercadoPago.lidoEm`, para a proxima ser em 6 h e
 * nao a cada volta. Pedido sem nada ganha a marca com o liquido nulo (a tela nao mostra nada); o que ja tinha o Mercado Pago so
 * ganha a data e o erro. A proxima leitura boa substitui tudo. SQL cru: so mexe no JSON, nao no `atualizadoEm`.
 */
export async function marcarFalhaDoMercadoPago(id, erro, agora = new Date()) {
  const marca = JSON.stringify({ erro: String(erro).slice(0, 300), lidoEm: new Date(agora).toISOString() });
  await prisma.$executeRaw`
    UPDATE "PedidoDeVenda"
    SET "mercadoPago" = COALESCE("mercadoPago", '{"liquido": null, "liberado": false}'::jsonb) || ${marca}::jsonb
    WHERE id = ${id}`;
}

/** A releitura do pedido falhou antes do Mercado Pago (o ML nao respondeu): a mesma marca, para nao voltar a cada volta. */
export async function adiarConferenciaDoMercadoPago(id, agora = new Date(), erro = "releitura do pedido falhou") {
  await marcarFalhaDoMercadoPago(id, erro, agora);
}

/** JSON com as chaves em ordem (a do JSONB nao e a de quem gravou): compara dois valores pelo conteudo. */
function jsonEstavel(valor) {
  if (Array.isArray(valor)) return `[${valor.map(jsonEstavel).join(",")}]`;
  if (valor && typeof valor === "object") return `{${Object.keys(valor).sort().map((chave) => `${JSON.stringify(chave)}:${jsonEstavel(valor[chave])}`).join(",")}}`;
  return JSON.stringify(valor ?? null);
}

// ---- A conta do editor como estimativa (Tarefa 8) e o aceite da divergencia (Tarefa 7), 09/11/2026 ----

/** Os avisos que o "Aceitar divergencia" apaga (os de lucro); os outros pedem correcao, nao aceite. */
export const AVISOS_DE_DIVERGENCIA = ["lucroDivergente", "lucroDiferenteDoMercadoPago"];

/**
 * A conta do editor de cada item do pedido, pelo PRODUTO e pelo TAMANHO DO KIT (Opcao 1 do dono: a venda do 910207_20 usa a
 * conta do "Kit de 20" do 910207, venha de que anuncio vier): a ultima guardada ate a data da venda; sem nenhuma antes, a
 * primeira depois (a venda antiga ganha a conta de quando o produto foi publicado). Um item sem produto ou sem conta: null.
 */
async function contasDosItens(tx, itens, dataDaVenda) {
  const linhas = Array.isArray(itens) ? itens : [];
  if (linhas.length === 0) return null;
  const contas = [];
  for (const item of linhas) {
    if (!item?.produtoId) return null;
    const chave = { produtoId: item.produtoId, unidadesDoKit: Math.max(1, Number(item.quantidadeDoKit) || 1) };
    const antes = await tx.contaDoEditorML.findFirst({ where: { ...chave, criadoEm: { lte: new Date(dataDaVenda) } }, orderBy: { criadoEm: "desc" } });
    const conta = antes ?? (await tx.contaDoEditorML.findFirst({ where: chave, orderBy: { criadoEm: "asc" } }));
    if (!conta) return null;
    contas.push(conta);
  }
  return contas;
}

/** A estimativa do pedido do ML pela conta do editor; sem conta, a vazia (origem nula, "—" na tela). */
async function estimativaPelaContaDoEditor(tx, itens, dataDaVenda, agora = new Date()) {
  const calculadoEm = new Date(agora).toISOString();
  const contas = await contasDosItens(tx, itens, dataDaVenda);
  const calculada = contas ? estimativaPelasContas({ itens, contas, calculadoEm }) : null;
  return calculada ?? { receita: 0, comissao: 0, tarifaFixa: 0, frete: 0, imposto: 0, custo: null, lucro: null, calculadoEm, origem: null };
}

/**
 * Depois de guardar uma conta do editor (Publicar, Reaproveitar, envio de preco): as vendas do ML desse produto e desse
 * tamanho de kit que ainda nao tem a estimativa pela conta ganham a estimativa agora, sem esperar a releitura (pedido do dono
 * em 09/11/2026: "se eu publicar aquele produto a venda deve preencher o campo de estimativa"). A que ja tem nao muda. Refaz
 * so o aviso de divergencia do estimado, com o aceite. Devolve quantas preencheu.
 */
export async function preencherEstimativasDoProduto(produtoId, unidadesDoKit = 1, { agora = new Date() } = {}) {
  if (!produtoId) return { preenchidos: 0 };
  const candidatos = await prisma.pedidoDeVenda.findMany({
    where: { origem: "MERCADO_LIVRE", status: { not: "CANCELADO" }, itens: { some: { produtoId, quantidadeDoKit: Math.max(1, Number(unidadesDoKit) || 1) } } },
    select: { id: true, estimativa: true },
    take: 500,
  });
  let preenchidos = 0;
  // Filtro em JS: o NOT sobre a chave do JSON nao casa com a estimativa nula (ver "NOT sobre chave ausente" no CLAUDE.md).
  for (const { id } of candidatos.filter((p) => p.estimativa?.origem !== "contaDoEditor")) {
    const mudou = await transacao(async (tx) => {
      const pedido = await tx.pedidoDeVenda.findUnique({ where: { id }, include: { itens: { orderBy: { ordem: "asc" } } } });
      if (!pedido || pedido.estimativa?.origem === "contaDoEditor") return false;
      const estimativa = await estimativaPelaContaDoEditor(tx, pedido.itens, pedido.dataDaVenda, agora);
      if (!estimativa.origem) return false;
      const avisos = new Set((pedido.avisos ?? []).filter((chave) => chave !== "lucroDivergente" && chave !== "semEstimativa"));
      if (pedido.status !== "DEVOLVIDO" && lucroDivergente(estimativa.lucro, pedido.real?.lucro)) avisos.add("lucroDivergente");
      const liquidoMP = pedido.mercadoPago?.conferencia?.liquidoMP ?? null;
      if (divergenciaAceitaVale(pedido.divergenciaAceita, { lucroEstimado: estimativa.lucro, lucroReal: pedido.real?.lucro, liquidoMP })) {
        for (const chave of AVISOS_DE_DIVERGENCIA) avisos.delete(chave);
      }
      await tx.pedidoDeVenda.update({ where: { id }, data: { estimativa, lucroEstimado: estimativa.lucro ?? null, avisos: [...avisos] } });
      return true;
    });
    if (mudou) preenchidos += 1;
  }
  return { preenchidos };
}

/**
 * "Aceitar divergencia" (Tarefa 7, 09/11/2026, com o codigo do Conferido na tela): guarda quem, quando e os valores do
 * momento, e apaga os avisos de divergencia do lucro. A releitura so os acende de novo se um dos valores mudar.
 */
export async function aceitarDivergenciaDoLucro(id, quem, { agora = new Date() } = {}) {
  const pedido = await prisma.pedidoDeVenda.findUnique({ where: { id }, select: { avisos: true, lucroEstimado: true, lucroReal: true, mercadoPago: true } });
  if (!pedido) return { ok: false, erro: "Pedido não encontrado." };
  if (!(pedido.avisos ?? []).some((chave) => AVISOS_DE_DIVERGENCIA.includes(chave))) return { ok: false, erro: "Este pedido não tem divergência de lucro." };
  const aceite = {
    em: new Date(agora).toISOString(),
    por: quem ?? null,
    lucroEstimado: numero(pedido.lucroEstimado),
    lucroReal: numero(pedido.lucroReal),
    liquidoMP: pedido.mercadoPago?.conferencia?.liquidoMP ?? null,
  };
  await prisma.pedidoDeVenda.update({
    where: { id },
    data: { divergenciaAceita: aceite, avisos: pedido.avisos.filter((chave) => !AVISOS_DE_DIVERGENCIA.includes(chave)) },
  });
  return { ok: true };
}
