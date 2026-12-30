import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";

import { emDinheiro } from "../../dinheiro.js";
import { colunaDate } from "../banco.js";
import { centavos, diaDe } from "../regras.js";
import { porNaFatura, refazerFatura, tirarDaFatura, travarCartao } from "./fatura.js";
import { DESFAZEM_CONTA, contasEsperadasDoPedidoDeCompra } from "./parcelasDoPedido.js";
import { contaEncerrada, pagaPelaFatura, statusPeloPago } from "./regras.js";

/**
 * A sincronizacao das contas a pagar com o pedido de compra (spec 2026-12-25-contas-a-pagar-design.md, secao 6.1):
 * compara as que ele deveria ter (`parcelasDoPedido.js`) com as gravadas e escreve a diferenca.
 */

export const DO_SISTEMA = "sistema";
const TEXTO_DO_FIM = {
  parcelaSobrou: "O pedido não tem mais esta parcela.",
  pedirDevolucao: "Pedido cancelado: pedir devolução ao fornecedor.",
  conferirReembolso: "Compra cancelada depois de paga na fatura: confira o estorno.",
};

const temPagamento = (conta) => conta.pagamentos.length > 0;
/** So a entrada tem pagamento do sistema: ele nao se desfaz a mao, entao segue o que o pedido diz. */
const soDoSistema = (conta) => temPagamento(conta) && !conta.editadaAMao && conta.pagamentos.every((pagamento) => pagamento.automatico);

const COMPARAR = {
  valor: centavos,
  valorPago: centavos,
  valorDaOrigem: (valor) => (valor === null ? null : centavos(valor)),
  vencimento: diaDe,
  vencimentoOriginal: diaDe,
  quitadaEm: (instante) => (instante ? new Date(instante).getTime() : null),
  // Sem o `em`: o mesmo aviso a cada leitura nao e uma mudanca, e o que fica e a data do primeiro.
  aviso: (aviso) => (aviso ? `${aviso.tipo}|${aviso.texto}` : null),
};

/** So os campos que mudam de verdade: sem diferenca nao ha `update`, e o `atualizadoEm` nao sobe a cada leitura. */
export function diferencas(conta, dados) {
  return Object.fromEntries(
    Object.entries(dados).filter(([campo, novo]) => {
      const como = COMPARAR[campo] ?? ((valor) => valor ?? null);
      return como(novo) !== como(conta[campo]);
    }),
  );
}

/** A conta que o dono pagou ou editou: o valor e o vencimento ficam, e o pedido so mexe no aviso e na base dele. */
export function soOAviso(conta, esperada) {
  const dados = { parcelas: esperada.parcelas };
  let aviso = conta.aviso;
  // A parcela encerrada voltou a existir no pedido: volta a dever o que falta.
  if (contaEncerrada(conta)) {
    aviso = null;
  }
  // O status da conta paga pela fatura e o da fatura: ela nao tem pagamento proprio para refazer a conta.
  if (contaEncerrada(conta) && !pagaPelaFatura(conta)) {
    dados.status = statusPeloPago({ valor: conta.valor, valorPago: conta.valorPago });
    dados.quitadaEm = dados.status === "QUITADA" ? conta.quitadaEm : null;
  }
  // O que o pedido ainda pede fica como esta; o resolvido sai, e um novo nao entra na conta que o dono ja tratou.
  dados.aviso = aviso && aviso.tipo === esperada.aviso?.tipo ? aviso : null;
  if (conta.valorDaOrigem === null) {
    Object.assign(dados, { valorDaOrigem: esperada.valor, vencimentoOriginal: esperada.vencimento });
  } else if (centavos(conta.valorDaOrigem) !== centavos(esperada.valor)) {
    dados.aviso = {
      tipo: "pedidoMudou",
      texto: `O pedido mudou: parcela de ${emDinheiro(Number(conta.valorDaOrigem))} para ${emDinheiro(esperada.valor)}.`,
    };
  }
  return dados;
}

/**
 * Para onde vai a conta de um pedido no cartao: `por` numa fatura, `tirar` da que esta, ou null = fica como esta. Com
 * dinheiro proprio ou fatura paga nada se move.
 */
function movimentoNoCartao(conta, { cartao }) {
  if (temPagamento(conta) || pagaPelaFatura(conta)) return null;
  if (!cartao) return conta.status === "NA_FATURA" ? { tirar: true } : null;
  // Fora da fatura e com o mesmo cartao: foi o dono quem tirou, e o Salvar do pedido nao desfaz isso.
  // `diaAnterior`: a data do envio so muda passando pelo rascunho, que cancela as contas.
  return conta.status === "NA_FATURA" || conta.cartaoId !== cartao.cartaoId ? { por: { ...cartao, diaAnterior: cartao.dia } } : null;
}

/** O que o cartao acrescenta aos campos da conta viva. */
function comOCartao(conta, { cartao }, dados) {
  const naFatura = conta.status === "NA_FATURA";
  // Este aviso e da fatura, nao do pedido: tira-lo aqui faria cada leitura escrever de novo.
  if (naFatura && cartao && conta.aviso?.tipo === "faturaJaPaga" && dados.aviso?.tipo !== "pedidoMudou") return { ...dados, aviso: conta.aviso };
  // Sem cartao no pedido, esquecer o antigo: se ele voltar a ser escolhido, a conta entra na fatura.
  return !naFatura && !cartao && !conta.faturaId ? { ...dados, cartaoId: null, mesDaFatura: null } : dados;
}

/**
 * Decide, sem escrever: `mudancas` leva os campos novos de cada conta viva; `criar`, as que faltam; `desfazer`, os
 * pagamentos do sistema que o pedido desmentiu; `pagar`, a conta (viva ou nova) que ganha o pagamento da entrada;
 * `faturas`, as contas (vivas ou novas) que entram, mudam ou saem de uma fatura de cartao.
 */
function planejar(contas, esperado, agora) {
  const vivas = contas.filter((conta) => conta.status !== "CANCELADA");
  const plano = { mudancas: new Map(), criar: [], desfazer: [], pagar: new Map(), faturas: new Map() };
  const cancelar = (conta) => {
    // Na fatura, quem cancela e a saida dela: a soma da fatura precisa ser refeita junto.
    if (conta.status === "NA_FATURA") plano.faturas.set(conta, { cancelar: true });
    else plano.mudancas.set(conta, { status: "CANCELADA", aviso: null });
  };
  // Paga dentro da fatura: o dinheiro ja saiu e nao ha pagamento proprio; fica paga, so com o aviso.
  const soAvisar = (conta, tipo) => plano.mudancas.set(conta, { aviso: { tipo, texto: TEXTO_DO_FIM[tipo] } });
  // Acabou com dinheiro ja pago: fica como paga. Aberta, o Rise mandaria pagar o resto do que nao existe mais.
  const encerrar = (conta, tipo) =>
    plano.mudancas.set(conta, { status: "QUITADA", quitadaEm: conta.quitadaEm ?? agora, aviso: { tipo, texto: TEXTO_DO_FIM[tipo] } });

  if (esperado.cancelar) {
    for (const conta of vivas) {
      if (pagaPelaFatura(conta)) {
        if (esperado.encerrar) soAvisar(conta, "conferirReembolso");
      } else if (!temPagamento(conta)) cancelar(conta);
      // De volta ao rascunho a paga espera o novo envio como esta.
      else if (esperado.encerrar) encerrar(conta, "pedirDevolucao");
    }
    return plano;
  }

  const canceladasAMao = new Set(contas.filter((conta) => conta.canceladaAMao && conta.status === "CANCELADA").map((conta) => conta.parcela));
  const esperadas = new Set();
  for (const esperada of esperado.contas) {
    esperadas.add(esperada.parcela);
    const conta = vivas.find((viva) => viva.parcela === esperada.parcela);
    if (!conta) {
      if (canceladasAMao.has(esperada.parcela)) continue;
      plano.criar.push(esperada);
      if (esperada.cartao) plano.faturas.set(esperada, { por: esperada.cartao });
      if (esperada.quitar) plano.pagar.set(esperada, { data: esperada.quitar.data, contaBancariaId: null });
      continue;
    }
    // Sem a categoria: ela so vem do fornecedor ao nascer, e depois o dono pode trocar.
    const { parcelas, valor, vencimento, forma, aviso, credor } = esperada;
    const doPedido = { parcelas, valor, valorDaOrigem: valor, vencimento, vencimentoOriginal: vencimento, forma, aviso, ...credor };
    if (esperada.quitar && soDoSistema(conta) && centavos(conta.valor) !== centavos(valor)) {
      // A entrada foi corrigida no pedido: o pagamento dela tambem, com o dia e a conta bancaria que ja tinha.
      const [antigo] = conta.pagamentos;
      plano.mudancas.set(conta, doPedido);
      plano.desfazer.push(...conta.pagamentos.map((pagamento) => pagamento.id));
      plano.pagar.set(conta, { data: diaDe(antigo.data), contaBancariaId: antigo.contaBancariaId });
    } else if (temPagamento(conta) || conta.editadaAMao || pagaPelaFatura(conta)) {
      plano.mudancas.set(conta, soOAviso(conta, esperada));
    } else {
      plano.mudancas.set(conta, doPedido);
      if (esperada.quitar) plano.pagar.set(conta, { data: esperada.quitar.data, contaBancariaId: null });
    }
    plano.mudancas.set(conta, comOCartao(conta, esperada, plano.mudancas.get(conta)));
    const movimento = movimentoNoCartao(conta, esperada);
    if (movimento) plano.faturas.set(conta, movimento);
  }

  for (const conta of vivas) {
    if (esperadas.has(conta.parcela)) continue;
    if (pagaPelaFatura(conta)) soAvisar(conta, "parcelaSobrou");
    else if (!temPagamento(conta)) cancelar(conta);
    else if (soDoSistema(conta)) {
      // O pedido nao tem mais entrada: o pagamento que ele mesmo criou nunca existiu.
      cancelar(conta);
      Object.assign(plano.mudancas.get(conta), { valorPago: 0, quitadaEm: null });
      plano.desfazer.push(...conta.pagamentos.map((pagamento) => pagamento.id));
    } else encerrar(conta, "parcelaSobrou");
  }
  return plano;
}

/** As contas ja gravadas do mapa; as que ainda vao nascer nao tem id. */
const contasVivasEm = (faturas) => [...faturas.keys()].filter(({ id }) => id);

export const comOInstante = (aviso, agora) => (aviso ? { ...aviso, em: agora.toISOString() } : Prisma.DbNull);
const jaPaga = (valor, agora) => ({ status: "QUITADA", valorPago: valor, quitadaEm: agora });
const pagamentoDaEntrada = ({ valor, forma }, { data, contaBancariaId }) => ({
  create: { valor, valorEmReais: valor, data: colunaDate(data), forma, contaBancariaId, automatico: true, criadoPor: DO_SISTEMA },
});

/**
 * O que o pedido, como esta gravado, manda fazer com as contas dele; nao escreve nada. Sem `plano`, nenhuma conta muda.
 * `hipotese` troca uma conta antes de decidir: e a previa de `contaSemPagamento`.
 */
async function decidir(tx, pedidoId, agora, hipotese = (conta) => conta) {
  const pedido = await tx.pedidoDeCompra.findUnique({
    where: { id: pedidoId },
    include: {
      fornecedor: { select: { id: true, nome: true, moedaLista: true, categoriaDeDespesaId: true } },
      itens: { select: { quantidade: true, precoUnitario: true, ipiPercentual: true } },
      parcelasDoPagamento: true,
      // So as que nasceram do pedido: a digitada e do dono, mesmo ligada a ele.
      contasAPagar: { where: { origem: "COMPRA" }, include: { pagamentos: { where: { desfeitoEm: null }, orderBy: { criadoEm: "asc" } } } },
    },
  });
  if (!pedido) return {};

  const { fornecedor } = pedido;
  const contasAPagar = pedido.contasAPagar.map(hipotese);
  const config = await tx.configDeContasAPagar.findUnique({ where: { id: "pagar" } });
  const esperado = contasEsperadasDoPedidoDeCompra(pedido, { fornecedor, config, acompanhado: contasAPagar.some((conta) => conta.status !== "CANCELADA") });
  if (esperado.erro) return { erro: esperado.erro };
  if (!esperado.gera && !esperado.cancelar) return {};

  const credor = { fornecedorId: fornecedor.id, nomeDoCredor: fornecedor.nome };
  const contas = esperado.contas.map((conta) => ({ ...conta, credor }));
  return { statusDoPedido: pedido.status, credor, plano: planejar(contasAPagar, { ...esperado, contas }, agora) };
}

/**
 * Como a conta de pedido fica quando perde o ultimo pagamento, sem gravar nada: a decisao e a mesma da sincronizacao, que
 * roda logo depois do Desfazer. `conta` ja vem sem o pagamento e com o status refeito. `motivo` so quando ela fica cancelada.
 */
export async function contaSemPagamento(conta) {
  const { plano, statusDoPedido } = await decidir(prisma, conta.pedidoDeCompraId, new Date(), (outra) => (outra.id === conta.id ? { ...outra, ...conta, pagamentos: [] } : outra));
  const [, mudancas] = [...(plano?.mudancas ?? [])].find(([{ id }]) => id === conta.id) ?? [];
  const { status, valor } = { ...conta, ...mudancas };
  const motivo = DESFAZEM_CONTA.has(statusDoPedido) ? statusDoPedido : "SEM_PARCELA";
  return { status, valor: Number(valor), motivo: status === "CANCELADA" ? motivo : null };
}

/** Trava os cartoes do pedido, os de agora e os das contas dele, sempre na mesma ordem: dois pedidos nao se esperam em circulo. */
export async function travarCartoesDoPedido(tx, pedidoId, outros = []) {
  const comCartao = { pedidoId, cartaoId: { not: null } };
  const linhas = await tx.parcelaDoPedidoDeCompra.findMany({ where: comCartao, select: { cartaoId: true } });
  const contas = await tx.contaAPagar.findMany({ where: { pedidoDeCompraId: pedidoId, cartaoId: { not: null } }, select: { cartaoId: true } });
  const ids = [...new Set([...linhas, ...contas].map(({ cartaoId }) => cartaoId).concat(outros.filter(Boolean)))].sort();
  for (const id of ids) await travarCartao(tx, id);
}

/** Faz um movimento de `plano.faturas`; volta com a fatura em que a conta ficou e o aviso dela. */
async function moverNaFatura(tx, contaId, { por, cancelar = false }, agora) {
  if (por) {
    const { ok, faturaId, aviso } = await porNaFatura(tx, contaId, { ...por, agora });
    return ok ? { faturaId, aviso } : { faturaId: null, aviso: null };
  }
  await tirarDaFatura(tx, contaId, { cancelar, agora });
  if (!cancelar) await tx.contaAPagar.update({ where: { id: contaId }, data: { cartaoId: null, mesDaFatura: null } });
  return { faturaId: null, aviso: null };
}

async function sincronizar(tx, pedidoId, agora) {
  const resultado = { criadas: 0, atualizadas: 0, canceladas: 0, encerradas: 0, avisos: 0 };
  // A trava e o pedido, sempre antes das contas: dois Salvar juntos viram um depois do outro.
  await tx.$queryRaw`SELECT "id" FROM "PedidoDeCompra" WHERE "id" = ${pedidoId} FOR UPDATE`;
  await travarCartoesDoPedido(tx, pedidoId);
  await tx.$queryRaw`SELECT "id" FROM "ContaAPagar" WHERE "pedidoDeCompraId" = ${pedidoId} ORDER BY "id" FOR UPDATE`;
  const { erro, plano, credor } = await decidir(tx, pedidoId, agora);
  if (erro) return { ...resultado, erro };
  if (!plano) return resultado;

  if (plano.desfazer.length > 0) {
    await tx.pagamentoDeContaAPagar.updateMany({ where: { id: { in: plano.desfazer } }, data: { desfeitoEm: agora, desfeitoPor: DO_SISTEMA } });
  }

  const mudadas = new Map();
  for (const [conta, dados] of plano.mudancas) {
    const pagamento = plano.pagar.get(conta);
    const mudou = diferencas(conta, pagamento ? { ...dados, ...jaPaga(dados.valor, conta.quitadaEm ?? agora) } : dados);
    const campos = Object.keys(mudou);
    if (campos.length === 0) continue;
    mudadas.set(conta, mudou);
    if (mudou.status === "CANCELADA") resultado.canceladas += 1;
    else if (mudou.aviso && contaEncerrada(mudou)) resultado.encerradas += 1;
    else if (campos.some((campo) => campo !== "aviso")) resultado.atualizadas += 1;
    if (mudou.aviso) resultado.avisos += 1;

    const data = { ...mudou };
    if ("aviso" in data) data.aviso = comOInstante(data.aviso, agora);
    for (const campo of ["vencimento", "vencimentoOriginal"]) if (campo in data) data[campo] = colunaDate(data[campo]);
    if (pagamento) data.pagamentos = pagamentoDaEntrada(dados, pagamento);
    await tx.contaAPagar.update({ where: { id: conta.id }, data });
  }

  for (const esperada of plano.criar) {
    const { parcela, parcelas, valor, forma, descricao, categoriaId, aviso } = esperada;
    const vencimento = colunaDate(esperada.vencimento);
    const pagamento = plano.pagar.get(esperada);
    const criada = await tx.contaAPagar.create({
      data: {
        origem: "COMPRA",
        ...credor,
        pedidoDeCompraId: pedidoId,
        parcela,
        parcelas,
        categoriaId,
        descricao,
        valor,
        valorDaOrigem: valor,
        vencimento,
        vencimentoOriginal: vencimento,
        forma,
        aviso: comOInstante(aviso, agora),
        ...(pagamento && { ...jaPaga(valor, agora), pagamentos: pagamentoDaEntrada(esperada, pagamento) }),
      },
    });
    resultado.criadas += 1;
    if (aviso) resultado.avisos += 1;
    if (plano.faturas.has(esperada)) {
      const { aviso: daFatura } = await moverNaFatura(tx, criada.id, plano.faturas.get(esperada), agora);
      if (daFatura && !aviso) resultado.avisos += 1;
    }
  }

  // Depois dos campos: a fatura soma o valor ja corrigido.
  for (const conta of contasVivasEm(plano.faturas)) {
    const movimento = plano.faturas.get(conta);
    const { faturaId } = await moverNaFatura(tx, conta.id, movimento, agora);
    if (movimento.cancelar) resultado.canceladas += 1;
    else if (faturaId !== conta.faturaId && !mudadas.has(conta)) resultado.atualizadas += 1;
    if (faturaId && faturaId === conta.faturaId && "valor" in (mudadas.get(conta) ?? {})) await refazerFatura(tx, faturaId, { agora });
  }
  return resultado;
}

/**
 * Deixa as contas a pagar iguais ao que o pedido diz agora; repetir nao escreve nada. Nunca apaga conta nem pagamento.
 * Com `tx`, roda na transacao de quem mudou o pedido; sem ele, abre a propria. Volta com `erro` quando as parcelas do
 * pedido nao fecham com o total: ai nenhuma conta muda.
 *
 * @returns {Promise<{ criadas: number, atualizadas: number, canceladas: number, encerradas: number, avisos: number, erro?: string }>}
 */
export async function sincronizarContasDoPedidoDeCompra(pedidoId, tx = prisma, { agora = new Date() } = {}) {
  if (tx !== prisma) return sincronizar(tx, pedidoId, agora);
  return prisma.$transaction((propria) => sincronizar(propria, pedidoId, agora));
}
