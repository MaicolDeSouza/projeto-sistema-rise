import { z } from "zod";

import { comAtividade } from "@/lib/atividades/banco";
import { prisma } from "@/lib/db";
import { CODIGO_ERRADO, codigoConfere, descritorDoPagamento, desfazerPagamentoCombinado, previaDoPagamento, salvarPagamentoCombinado } from "@/lib/pedidos/alterarPagamento";
import { conferirFrete, descritorDoFrete, desfazerFreteCombinado, salvarFreteCombinado } from "@/lib/pedidos/alterarFrete";
import { freteDeAgora, NOME_DO_FRETE } from "@/lib/pedidos/freteCombinado";
import { lerPedidoDeVenda, marcarEmSeparacao, salvarExtrasDaVenda, vincularCliente } from "@/lib/pedidos/banco";
import { lerParaEnvioAMao, marcarEnvioAMao } from "@/lib/pedidos/envioAMao";
import { NOME_DO_PASSO, motivoDoPasso } from "@/lib/pedidos/envioAMaoRegras";
import { extrasGuardados } from "@/lib/pedidos/extras";
import { marcarParcela } from "@/lib/pedidos/parcelas";
import { descritorDoRetorno, desfazerNotaDeRetorno, lerVendaDoRetorno, prepararNotaDeRetorno, salvarNotaDeRetorno } from "@/lib/pedidos/notaDeRetorno";
import { textoDoRetorno } from "@/lib/pedidos/notaDeRetornoRegras";
import { TEXTO_DO_STATUS } from "@/lib/pedidos/status";
import { hojeEmSaoPaulo } from "@/lib/propostas/regras";
import { ErroDeFerramenta } from "@/lib/riseAi/ferramentas/erro";

import { CONFIRMO, ESCRITA, ESCRITA_FORA, acharCliente, clienteParaMostrar, exigir, exigirOk, previa } from "./doisPassos.js";
import { acharPedido } from "./pedidosDeVenda.js";

/**
 * Pedidos de venda pelo MCP, a escrita (26/11/2026, grupo "Pedidos de venda"): as acoes da tela do pedido que a
 * conversa pede (em separacao, os passos do envio a mao, o Pago de uma parcela, Sem NF, vincular o cliente e a nota de retorno), pelas MESMAS funcoes de
 * `lib/pedidos` e com o acesso de cada uma (`acao.pedidos.*` em executar). So o passo Entregue (25/12/2026) escreve fora do
 * Rise: muda a situacao do pedido no Bling, com a trava por codigo de la.
 */

const TEXTO = (maximo) => z.string().trim().max(maximo);
const PEDIDO = TEXTO(60).min(1).describe("O número do pedido (o do canal ou o do Bling)");

async function lerResumo(id) {
  const pedido = await prisma.pedidoDeVenda.findUnique({
    where: { id },
    select: { id: true, numero: true, canal: true, origem: true, extrasDoRise: true, status: true, emSeparacao: true, total: true, nomeDoComprador: true, cliente: { select: { nome: true, documento: true } } },
  });
  return pedido;
}

const status = (codigo) => TEXTO_DO_STATUS[codigo] ?? codigo;

export async function marcarPedidoEmSeparacao({ pedido, ligado = true, confirmo }, { pode }) {
  exigir(pode, "acao.pedidos.marcarSeparacao", "executar", "marcar pedidos em separação");
  const atual = await lerResumo(await acharPedido(pedido));
  if (Boolean(atual.emSeparacao) === Boolean(ligado)) throw new ErroDeFerramenta(`O pedido ${atual.numero} ${ligado ? "já está" : "não está"} em separação.`);
  const resumo = { pedido: atual.numero, canal: atual.canal, statusAtual: status(atual.status), emSeparacao: ligado ? "liga" : "desliga" };
  if (!confirmo) return previa(resumo);
  const feito = exigirOk(await marcarEmSeparacao(atual.id, Boolean(ligado)));
  return { gravado: true, ...resumo, statusNovo: status(feito.status) };
}

/** Os passos do envio marcados a mao (25/12/2026), so na venda do Bling sem etiqueta do Rise: a mesma funcao da tela. Entregue ESCREVE no Bling. */
export async function marcarEnvioDoPedido({ pedido, passo, desfazer = false, data, rastreio, confirmo }, { pode, usuario }) {
  exigir(pode, "acao.pedidos.editar", "executar", "editar vendas");
  const atual = await lerParaEnvioAMao(await acharPedido(pedido));
  const { oferta } = atual;
  const motivo = desfazer ? (oferta.motivo ?? (oferta.desfazer === passo ? null : oferta.desfazer ? `O passo atual é ${NOME_DO_PASSO[oferta.desfazer]}: desfaça esse primeiro` : "Nenhum passo foi marcado à mão nesta venda")) : motivoDoPasso(passo, oferta);
  if (motivo) throw new ErroDeFerramenta(`${motivo}.`);
  if (!desfazer && data && data > hojeEmSaoPaulo()) throw new ErroDeFerramenta("A data não pode ser futura.");
  const noBling = passo !== "ENTREGUE" ? "não muda" : desfazer ? "volta à situação de antes" : "passa para Atendido";
  const resumo = {
    pedido: atual.numero,
    statusAtual: status(atual.status),
    passo: NOME_DO_PASSO[passo],
    acao: desfazer ? "desfazer" : "marcar",
    ...(desfazer ? {} : { data: data ?? hojeEmSaoPaulo(), ...(rastreio === undefined ? {} : { rastreio: rastreio || null }) }),
    noBling,
  };
  if (!confirmo) return previa(resumo);
  exigirOk(await marcarEnvioAMao(atual.id, { passo, dia: data ?? null, rastreio, desfazer }, { quem: usuario ?? null }));
  const depois = await lerResumo(atual.id);
  return { gravado: true, ...resumo, statusNovo: status(depois.status) };
}

/** O "Pago" de uma parcela (25/12/2026): recebe a conta dela, ou desfaz. So no Rise; o acesso e o do Receber do Financeiro. */
export async function marcarParcelaPaga({ pedido, parcela = 1, pago = true, data, confirmo }, { pode, usuario }) {
  exigir(pode, "dado.financeiro", "ver", "ver os valores do Financeiro");
  exigir(pode, "acao.financeiro.baixar", "executar", "receber contas");
  const atual = await lerResumo(await acharPedido(pedido));
  if (atual.origem !== "BLING") throw new ErroDeFerramenta("O pagamento desta venda vem do canal de venda.");
  const hoje = hojeEmSaoPaulo();
  if (data && data > hoje) throw new ErroDeFerramenta("A data do pagamento não pode ser futura.");
  const contas = (await lerPedidoDeVenda(atual.id)).contas.filter((conta) => conta.status !== "CANCELADA");
  const conta = contas.find((c) => c.parcela === parcela);
  if (!conta) throw new ErroDeFerramenta(contas.length ? `A venda tem ${contas.length} parcela(s); não há a parcela ${parcela}.` : `O pedido ${atual.numero} não tem conta a receber.`);
  if ((conta.status === "QUITADA") === pago) throw new ErroDeFerramenta(`A parcela ${parcela} do pedido ${atual.numero} ${pago ? "já está" : "não está"} paga.`);
  const vencimento = String(conta.vencimento).slice(0, 10);
  const dia = data ?? (vencimento < hoje ? vencimento : hoje);
  const resumo = { pedido: atual.numero, cliente: atual.cliente?.nome ?? atual.nomeDoComprador ?? null, parcela: `${parcela} de ${conta.parcelas}`, conta: conta.codigo, valor: conta.valor, vencimento, acao: pago ? `receber R$${Number(conta.falta).toFixed(2).replace(".", ",")} com a data ${dia}` : "desfazer o recebimento" };
  if (!confirmo) return previa(resumo);
  exigirOk(await marcarParcela(atual.id, conta.id, pago, { data: dia, quem: usuario ?? null, hoje }));
  return { gravado: true, ...resumo };
}

/** A chave "Sem NF" da venda (25/12/2026): so no Rise; o imposto sai do lucro e a nota nao e emitida por ele. */
export async function marcarVendaSemNF({ pedido, semNf = true, confirmo }, { pode }) {
  exigir(pode, "tela.pedidos", "editar", "editar vendas");
  const atual = await lerResumo(await acharPedido(pedido));
  if (atual.origem !== "BLING") throw new ErroDeFerramenta("A nota desta venda é do canal de venda.");
  if ((extrasGuardados(atual.extrasDoRise)?.semNf === true) === semNf) throw new ErroDeFerramenta(`O pedido ${atual.numero} ${semNf ? "já está" : "não está"} marcado como Sem NF.`);
  const resumo = { pedido: atual.numero, semNf, efeito: semNf ? "o imposto sai do lucro e o Emitir NF fica apagado" : "o imposto volta ao lucro e a nota pode ser emitida" };
  if (!confirmo) return previa(resumo);
  exigirOk(await salvarExtrasDaVenda(atual.id, { semNf }));
  return { gravado: true, ...resumo };
}

/** O "Alterar pagamento" da venda com nota (27/12/2026): so no Rise, com o mesmo codigo da tela e as contas a receber junto. */
export async function alterarPagamentoDaVenda({ pedido, condicao, parcelas, entrada, entradaPercentual, linhas, forma, desfazer = false, codigo, confirmo }, { pode, usuario }) {
  exigir(pode, "acao.pedidos.editar", "executar", "alterar o pagamento de vendas");
  const id = await acharPedido(pedido);
  const venda = await lerPedidoDeVenda(id);
  if (confirmo && !codigoConfere(codigo)) throw new ErroDeFerramenta(`${CODIGO_ERRADO} Peça o código de alteração à pessoa.`);
  const deAgora = { condicao: venda.condicaoDePagamento ?? null, forma: venda.pagamento?.[0]?.forma ?? null, parcelas: (venda.pagamento ?? []).map((p) => ({ vencimento: p.vencimento, valor: p.valor })) };
  if (desfazer) {
    if (!venda.pagamentoAlterado?.desfaz) throw new ErroDeFerramenta("Não há alteração de pagamento para desfazer.");
    const resumo = { pedido: venda.numero, pagamentoAtual: deAgora, efeito: "o pagamento e as contas a receber voltam ao que eram antes da última alteração" };
    if (!confirmo) return previa(resumo);
    exigirOk(await comAtividade("pedidoDeVenda.desfazerPagamento", descritorDoPagamento(id), () => desfazerPagamentoCombinado(id, { em: venda.pagamentoAlterado.em })));
    return { gravado: true, ...resumo };
  }
  let condicaoNome = null;
  if (condicao && !linhas) {
    const ativas = await prisma.condicaoPagamento.findMany({ where: { ativo: true }, select: { nome: true } });
    condicaoNome = ativas.find((c) => c.nome.toLowerCase() === condicao.toLowerCase())?.nome ?? null;
    if (!condicaoNome) throw new ErroDeFerramenta(`Condição não encontrada. As da lista: ${ativas.map((c) => c.nome).join(", ")}.`);
  }
  const dados = {
    codigo,
    formaPagamento: forma ?? deAgora.forma,
    condicaoNome: condicaoNome ?? venda.condicaoDePagamento ?? null,
    // So a forma muda: as datas e os valores ficam.
    mesmasParcelas: !condicaoNome && !linhas,
    parcelas: parcelas ?? 1,
    entradaTipo: entrada ? "VALOR" : "PERCENTUAL",
    entradaValor: entrada ?? 0,
    entradaPercentual: entradaPercentual ?? 0,
    parcelasManuais: linhas?.map((linha) => ({ entrada: linha.entrada === true, vencimento: linha.vencimento, valor: linha.valor })) ?? null,
  };
  const calculado = exigirOk(await previaDoPagamento(id, dados));
  const resumo = {
    pedido: venda.numero,
    pagamentoAtual: deAgora,
    vaiFicar: { condicao: linhas ? "Personalizado" : dados.condicaoNome, forma: dados.formaPagamento, parcelas: calculado.depois.map(({ vencimento, valor }) => ({ vencimento, valor })) },
    efeito: "as contas a receber acompanham; o pedido no Bling e a nota fiscal continuam com o pagamento de antes",
  };
  if (!confirmo) return previa({ ...resumo, falta: "o código de alteração, que a pessoa informa" });
  exigirOk(await comAtividade("pedidoDeVenda.pagamento", descritorDoPagamento(id), () => salvarPagamentoCombinado(id, dados, { quem: usuario ?? null })));
  return { gravado: true, ...resumo };
}

/** O "Alterar frete" da venda com nota (27/12/2026): so no Rise, com o mesmo codigo da tela; o valor cobrado nunca muda. */
export async function alterarFreteDaVenda({ pedido, porConta, transportadora, desfazer = false, codigo, confirmo }, { pode, usuario }) {
  exigir(pode, "acao.pedidos.editar", "executar", "alterar o frete de vendas");
  const id = await acharPedido(pedido);
  const venda = await lerPedidoDeVenda(id);
  if (confirmo && !codigoConfere(codigo)) throw new ErroDeFerramenta(`${CODIGO_ERRADO} Peça o código de alteração à pessoa.`);
  const agora = freteDeAgora(venda);
  const paraMostrar = (frete) => ({ porConta: NOME_DO_FRETE[frete.porConta], transportadora: frete.transportadora });
  const falta = "o código de alteração, que a pessoa informa";
  if (desfazer) {
    if (!venda.freteAlterado?.desfaz) throw new ErroDeFerramenta("Não há alteração de frete para desfazer.");
    const resumo = { pedido: venda.numero, freteAtual: paraMostrar(agora), efeito: "o frete volta ao que era antes da última alteração" };
    if (!confirmo) return previa({ ...resumo, falta });
    exigirOk(await comAtividade("pedidoDeVenda.desfazerFrete", descritorDoFrete(id), () => desfazerFreteCombinado(id, { em: venda.freteAlterado.em })));
    return { gravado: true, ...resumo };
  }
  if (porConta === undefined && transportadora === undefined) throw new ErroDeFerramenta("Informe porConta ou transportadora.");
  // O que nao foi informado fica como esta, a simulacao inclusive.
  const dados = { codigo, porConta: porConta ?? agora.porConta, transportadora: transportadora === undefined ? agora.transportadora : transportadora || null, cotacao: agora.cotacao };
  const { frete } = exigirOk(conferirFrete(venda, dados));
  const resumo = {
    pedido: venda.numero,
    freteAtual: paraMostrar(agora),
    vaiFicar: paraMostrar(frete),
    valorDoFrete: venda.freteCobrado,
    efeito: "só no Rise; o valor cobrado, o pedido no Bling e a nota fiscal não mudam",
  };
  if (!confirmo) return previa({ ...resumo, falta });
  exigirOk(await comAtividade("pedidoDeVenda.frete", descritorDoFrete(id), () => salvarFreteCombinado(id, dados, { quem: usuario ?? null })));
  return { gravado: true, ...resumo };
}

export async function vincularClienteAoPedido({ pedido, cliente, confirmo }, { pode }) {
  exigir(pode, "acao.pedidos.vincularCliente", "executar", "vincular cliente a pedidos");
  const atual = await lerResumo(await acharPedido(pedido));
  const escolhido = await acharCliente(cliente);
  const resumo = {
    pedido: atual.numero,
    canal: atual.canal,
    nomeNoPedido: atual.nomeDoComprador ?? null,
    clienteAtual: atual.cliente ? clienteParaMostrar(atual.cliente, pode) : null,
    clienteNovo: clienteParaMostrar(escolhido, pode),
  };
  if (!confirmo) return previa(resumo);
  exigirOk(await vincularCliente(atual.id, escolhido.id));
  return { gravado: true, ...resumo };
}

/** A nota de retorno da venda em qualquer canal (26/12/2026), pela mesma regra e com o mesmo registro da janela do icone da nota. */
export async function registrarNotaDeRetorno({ pedido, numeroDaNota, data, valor, desfazer = false, confirmo }, { pode, usuario }) {
  exigir(pode, "acao.pedidos.marcarNotaDeDevolucao", "executar", "registrar a nota de retorno");
  const id = await acharPedido(pedido);
  const antes = await lerVendaDoRetorno(id);
  const situacaoAtual = textoDoRetorno(antes.retorno) ?? "sem nota de retorno";
  if (desfazer) {
    if (!antes.retorno?.aMao) throw new ErroDeFerramenta(antes.retorno ? "A devolução veio do Mercado Livre: não há o que desfazer." : `O pedido ${antes.numero} não tem nota de retorno.`);
    const resumo = { pedido: antes.numero, situacaoAtual, vaiFicar: antes.retorno.estado === "EMITIDA" ? "Falta a nota de retorno" : "sem a devolução marcada à mão" };
    if (!confirmo) return previa(resumo);
    exigirOk(await comAtividade("pedidoDeVenda.desfazerNotaDeRetorno", descritorDoRetorno(id), () => desfazerNotaDeRetorno(id, { por: usuario ?? null })));
    return { gravado: true, ...resumo };
  }
  // Como na janela: com numero, a data que falta e hoje e o valor que falta e o da nota de venda.
  const dados = { numero: numeroDaNota, data: data ?? antes.retorno?.data ?? hojeEmSaoPaulo(), valor: valor ?? antes.retorno?.valor ?? antes.valorDaNota };
  const preparado = exigirOk(await prepararNotaDeRetorno(id, dados));
  const { numero, emitidaEm } = preparado.dados;
  const resumo = {
    pedido: antes.numero,
    situacaoAtual,
    notaDeVenda: { numero: antes.nf?.numero ?? null, valor: antes.valorDaNota },
    vaiFicar: emitidaEm ? { numero, data: emitidaEm, valor: preparado.dados.valor, efeito: "o valor é descontado no imposto do mês da nota de retorno" } : "Falta a nota de retorno (o cliente devolveu)",
  };
  if (!confirmo) return previa(resumo);
  exigirOk(await comAtividade("pedidoDeVenda.notaDeRetorno", descritorDoRetorno(id), () => salvarNotaDeRetorno(id, dados, { por: usuario ?? null })));
  return { gravado: true, ...resumo };
}

export const FERRAMENTAS_DE_PEDIDOS_DE_VENDA_ESCRITA = [
  {
    nome: "marcarPedidoEmSeparacao",
    descricao:
      "Liga (ligado: true) ou desliga a marca 'Em separação' de um pedido de venda pago, como o botão da tela do pedido. Dois passos: sem confirmo devolve a prévia; com confirmo: true grava. Não escreve no canal.",
    esquema: z.object({ pedido: PEDIDO, ligado: z.boolean().optional().describe("Padrão true"), confirmo: CONFIRMO }),
    anotacoes: ESCRITA,
    executar: marcarPedidoEmSeparacao,
  },
  {
    nome: "marcarEnvioDoPedido",
    descricao:
      "Marca à mão um passo do envio de uma venda do Bling (POSTADO, EM_TRANSITO ou ENTREGUE), com a data e o rastreio, como os passos do cartão Frete; desfazer: true tira o passo atual, um por vez. Para a transportadora sem etiqueta pelo Rise: venda com etiqueta comprada pelo Rise, do Mercado Livre ou da Loja Integrada não entra. Pode pular passo. Postado e Em trânsito ficam só no Rise; ENTREGUE passa o pedido para Atendido no Bling (o estoque não muda) e o desfazer devolve a situação de antes. Dois passos: sem confirmo devolve a prévia; com confirmo: true grava.",
    esquema: z.object({
      pedido: PEDIDO,
      passo: z.enum(["POSTADO", "EM_TRANSITO", "ENTREGUE"]),
      desfazer: z.boolean().optional().describe("true tira o passo (padrão false)"),
      data: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe("O dia em que aconteceu (AAAA-MM-DD), nunca futuro; sem ele, hoje"),
      rastreio: TEXTO(60).optional().describe("O código de rastreio da transportadora; vazio apaga o digitado"),
      confirmo: CONFIRMO,
    }),
    anotacoes: ESCRITA_FORA,
    executar: marcarEnvioDoPedido,
  },
  {
    nome: "marcarParcelaPaga",
    descricao:
      "Liga (ou desliga, com pago: false) o Pago de uma parcela de uma venda do Bling, como a chave do cartão Pagamento: recebe a conta a receber daquela parcela pelo que falta, ou desfaz o recebimento. Não muda o status da venda nem o Bling. Sem data vale o vencimento da parcela, ou hoje quando ele é futuro. Dois passos: sem confirmo devolve a prévia; com confirmo: true grava.",
    esquema: z.object({
      pedido: PEDIDO,
      parcela: z.number().int().min(1).max(48).optional().describe("O número da linha da parcela, contando a entrada (padrão 1)"),
      pago: z.boolean().optional().describe("Padrão true; false desfaz"),
      data: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe("O dia em que o cliente pagou (AAAA-MM-DD), nunca futuro"),
      confirmo: CONFIRMO,
    }),
    anotacoes: ESCRITA,
    executar: marcarParcelaPaga,
  },
  {
    nome: "marcarVendaSemNF",
    descricao:
      "Marca (ou desmarca, com semNf: false) uma venda do Bling como Sem NF, como a chave do cartão Nota fiscal: o imposto sai da conta do lucro e a nota não é emitida pelo Rise. Só no Rise; venda com nota valendo é recusada. Dois passos: sem confirmo devolve a prévia; com confirmo: true grava.",
    esquema: z.object({ pedido: PEDIDO, semNf: z.boolean().optional().describe("Padrão true; false desfaz"), confirmo: CONFIRMO }),
    anotacoes: ESCRITA,
    executar: marcarVendaSemNF,
  },
  {
    nome: "alterarPagamentoDaVenda",
    descricao:
      "Altera o pagamento de uma venda do Bling que já tem nota ou já foi enviada, como o botão Alterar pagamento da tela: as contas a receber acompanham, e o Bling e a nota continuam com o de antes. Informe a condicao (com parcelas e entrada, quando houver), ou linhas para datas e valores livres, ou só a forma. Parcela já recebida não muda. desfazer: true volta a última alteração. Exige o código de alteração, que só a pessoa sabe: peça a ela, nunca adivinhe. Dois passos: sem confirmo devolve a prévia; com confirmo: true e o codigo grava.",
    esquema: z.object({
      pedido: PEDIDO,
      condicao: TEXTO(120).optional().describe("O nome da condição de pagamento da lista do Rise"),
      parcelas: z.number().int().min(1).max(12).optional().describe("Quantas parcelas, sem contar a entrada (padrão 1)"),
      entrada: z.number().positive().optional().describe("Entrada em reais"),
      entradaPercentual: z.number().min(0).max(100).optional().describe("Entrada em %"),
      linhas: z.array(z.object({ entrada: z.boolean().optional(), vencimento: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), valor: z.number().positive() })).min(1).max(48).optional().describe("Personalizado: cada parcela com data e valor; a soma fecha com o total"),
      forma: TEXTO(60).optional().describe("PIX, Boleto, Cartão de crédito, Transferência, Dinheiro"),
      desfazer: z.boolean().optional().describe("true volta a última alteração (padrão false)"),
      codigo: TEXTO(20).optional().describe("O código de alteração informado pela pessoa"),
      confirmo: CONFIRMO,
    }),
    anotacoes: ESCRITA,
    executar: alterarPagamentoDaVenda,
  },
  {
    nome: "alterarFreteDaVenda",
    descricao:
      "Altera quem paga o frete e a transportadora de uma venda do Bling que já tem nota ou já foi enviada, como o botão Alterar frete da tela. Só no Rise: o valor do frete, o pedido no Bling e a nota não mudam. Com frete cobrado, só CIF ou FOB. O que não for informado fica como está. desfazer: true volta a última alteração. Exige o código de alteração, que só a pessoa sabe: peça a ela, nunca adivinhe. Dois passos: sem confirmo devolve a prévia; com confirmo: true e o codigo grava.",
    esquema: z.object({
      pedido: PEDIDO,
      porConta: z.enum(Object.keys(NOME_DO_FRETE)).optional().describe("CIF (a loja despacha, o cliente paga), FOB (o cliente paga à transportadora), GRATIS, RETIRA (o cliente busca) ou A_COMBINAR"),
      transportadora: TEXTO(120).optional().describe("O nome da transportadora; vazio apaga"),
      desfazer: z.boolean().optional().describe("true volta a última alteração (padrão false)"),
      codigo: TEXTO(20).optional().describe("O código de alteração informado pela pessoa"),
      confirmo: CONFIRMO,
    }),
    anotacoes: ESCRITA,
    executar: alterarFreteDaVenda,
  },
  {
    nome: "vincularClienteAoPedido",
    descricao:
      "Liga um pedido de venda a um cliente do Rise (pelo CPF/CNPJ ou nome), como o 'Vincular cliente' da tela. Dois passos: sem confirmo devolve o cliente de hoje e o novo; com confirmo: true grava.",
    esquema: z.object({ pedido: PEDIDO, cliente: TEXTO(200).min(1).describe("CPF/CNPJ ou nome do cliente"), confirmo: CONFIRMO }),
    anotacoes: ESCRITA,
    executar: vincularClienteAoPedido,
  },
  {
    nome: "registrarNotaDeRetorno",
    descricao:
      "Registra a nota de retorno (devolução) de uma venda de qualquer canal com a nota de venda autorizada, como a janela do ícone da nota em Vendas. Sem numeroDaNota: o cliente devolveu e a nota ainda falta (seta vermelha). Com numeroDaNota: a nota foi emitida (seta verde) e o valor é descontado no imposto do mês dela. desfazer: true volta um passo. Não emite nota: a emissão é no Bling ou no Mercado Livre, e o XML só entra pela tela. Dois passos: sem confirmo devolve a prévia; com confirmo: true grava.",
    esquema: z.object({
      pedido: PEDIDO,
      numeroDaNota: TEXTO(20).optional().describe("O número da nota de retorno já emitida"),
      data: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe("A data da nota de retorno (AAAA-MM-DD); sem ela, hoje"),
      valor: z.number().positive().optional().describe("O valor da nota de retorno; sem ele, o da nota de venda inteira"),
      desfazer: z.boolean().optional().describe("true volta um passo (padrão false)"),
      confirmo: CONFIRMO,
    }),
    anotacoes: ESCRITA,
    executar: registrarNotaDeRetorno,
  },
];
