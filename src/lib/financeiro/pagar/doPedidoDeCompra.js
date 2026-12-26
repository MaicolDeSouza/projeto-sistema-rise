import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";

import { numeroDoPedido, totaisDoPedido } from "../../compras/regras.js";
import { emDinheiro } from "../../dinheiro.js";
import { hojeEmSaoPaulo, somarDias } from "../../propostas/regras.js";
import { colunaDate } from "../banco.js";
import { centavos, diaDe } from "../regras.js";
import { contaEncerrada, statusPeloPago } from "./regras.js";

/**
 * As contas de um pedido de compra (spec 2026-12-25-contas-a-pagar-design.md, secoes 4 e 6.1): primeiro as que ele
 * DEVERIA ter, so com contas, e no fim a sincronizacao, que as compara com as gravadas e escreve.
 */

const GERAM_CONTA = new Set(["ENVIADO", "PARCIAL", "FINALIZADO"]);
const DESFAZEM_CONTA = new Set(["RASCUNHO", "CANCELADO"]);
const FORMAS = { PIX: "Pix", BOLETO: "Boleto", CARTAO: "Cartão" };
const AVISOS = {
  semPrazo: "Complete a forma e o vencimento.",
  semForma: "Complete a forma de pagamento.",
  dolarEstimado: "Fornecedor em dólar: valor em reais estimado pelo pedido.",
  cartaoSemFatura: "Compra no cartão: confira o vencimento pela fatura.",
};

// O envio e um instante: perto da meia-noite o dia em UTC ja e o seguinte ao da loja.
const diaDoEnvio = (enviadoEm) => (enviadoEm ? hojeEmSaoPaulo(new Date(enviadoEm)) : null);

const temValor = (linha) => linha.valor !== null && linha.valor !== undefined && linha.valor !== "";

/** A data fixa; senao o envio mais o prazo. Nulo enquanto o pedido nao foi enviado e a linha nao tem data fixa. */
function vencimentoDaLinha(linha, envio) {
  const fixo = diaDe(linha.vencimento);
  if (fixo) return fixo;
  return envio ? somarDias(envio, Number(linha.dias) || 0) : null;
}

/**
 * As parcelas pelas linhas do pedido, sem a entrada. Somam exatamente o total menos a entrada; o que nao fecha volta
 * como erro, que o Salvar do pedido mostra. Sem linhas, ou com a entrada cobrindo tudo, nao ha parcela.
 */
export function parcelasDoPedido({ total, entrada, linhas = [], enviadoEm }) {
  const recusa = (erro) => ({ ok: false, erro, parcelas: [] });
  const resto = centavos(total) - centavos(entrada);
  if (resto < 0) return recusa("A entrada passa do total do pedido.");

  const ordenadas = linhas
    .map((linha, i) => ({ ...linha, parcela: linha.parcela ?? i + 1 }))
    .sort((a, b) => a.parcela - b.parcela);
  const digitado = ordenadas.filter(temValor).reduce((soma, linha) => soma + centavos(linha.valor), 0);
  const semValor = ordenadas.filter((linha) => !temValor(linha));
  if (ordenadas.length === 0 || (resto === 0 && digitado === 0 && semValor.length === ordenadas.length)) {
    return { ok: true, parcelas: [] };
  }

  const sobra = resto - digitado;
  const cada = semValor.length ? Math.floor(sobra / semValor.length) : 0;
  const fecha = semValor.length ? cada >= 1 : sobra === 0;
  if (!fecha) {
    return recusa(`As parcelas somam ${emDinheiro(digitado / 100)} e o pedido, menos a entrada, é ${emDinheiro(resto / 100)}.`);
  }

  const envio = diaDoEnvio(enviadoEm);
  const ultimaSemValor = semValor.at(-1);
  const valorDe = (linha) => {
    if (temValor(linha)) return centavos(linha.valor);
    return linha === ultimaSemValor ? sobra - cada * (semValor.length - 1) : cada;
  };
  return {
    ok: true,
    parcelas: ordenadas.map((linha) => ({
      parcela: linha.parcela,
      valor: valorDe(linha) / 100,
      vencimento: vencimentoDaLinha(linha, envio),
    })),
  };
}

/** Por que as parcelas do pedido nao fecham com o total; null = fecham. No pedido de site as linhas dizem outra coisa. */
export function erroDasParcelasDoPedido(pedido) {
  if (pedido.origem !== "RISE") return null;
  const { total } = totaisDoPedido(pedido);
  return parcelasDoPedido({ total, entrada: pedido.entrada, linhas: pedido.parcelasDoPagamento }).erro ?? null;
}

/** O pedido novo nasce com uma linha por prazo do fornecedor. */
export const linhasPelosPrazos = (prazos) => (prazos ?? []).map((dias, i) => ({ parcela: i + 1, dias }));

/**
 * O que o pedido deveria ter em Contas a pagar. `gera: false` nao manda cancelar nada: quem manda e `cancelar`. Com
 * `erro` (as linhas nao fecham) nao ha contas, e quem sincroniza nao deve mexer em nenhuma.
 */
export function contasEsperadasDoPedidoDeCompra(pedido, { fornecedor, config } = {}) {
  const envio = diaDoEnvio(pedido.enviadoEm);
  const desde = diaDe(config?.desde);
  const gera = pedido.origem === "RISE" && GERAM_CONTA.has(pedido.status) && !!desde && !!envio && envio >= desde;
  const resposta = (contas, erro = null) => ({
    gera,
    cancelar: DESFAZEM_CONTA.has(pedido.status),
    encerrar: pedido.status === "CANCELADO",
    erro,
    contas,
  });
  if (!gera) return resposta([]);

  const { total } = totaisDoPedido(pedido);
  const linhas = pedido.parcelasDoPagamento ?? [];
  const divisao = parcelasDoPedido({ total, entrada: pedido.entrada, linhas, enviadoEm: pedido.enviadoEm });
  if (!divisao.ok) return resposta([], divisao.erro);

  const entrada = centavos(pedido.entrada);
  const resto = centavos(total) - entrada;
  const semLinhas = linhas.length === 0;
  // Sem linhas o pedido vence inteiro no dia do envio; nada a criar quando a entrada ja cobriu tudo.
  const parcelas = semLinhas && resto > 0 ? [{ parcela: 1, valor: resto / 100, vencimento: envio }] : divisao.parcelas;

  // Um aviso por conta: o primeiro da lista e o que o dono precisa resolver antes dos outros.
  const chave =
    (semLinhas && (!pedido.formaPagamento || pedido.formaPagamento === "BOLETO") && "semPrazo") ||
    (!pedido.formaPagamento && "semForma") ||
    (fornecedor?.moedaLista === "USD" && "dolarEstimado") ||
    (pedido.formaPagamento === "CARTAO" && "cartaoSemFatura") ||
    null;

  const numero = numeroDoPedido(pedido.numero);
  const conta = ({ parcela, valor, vencimento }, mais) => ({
    parcela,
    parcelas: Math.max(1, parcelas.length),
    valor,
    vencimento,
    forma: FORMAS[pedido.formaPagamento] ?? null,
    descricao: numero,
    categoriaId: fornecedor?.categoriaDeDespesaId ?? "mercadoria",
    quitar: null,
    // Faltar so a forma e o mesmo aviso, com o texto do que falta.
    aviso: chave ? { tipo: chave === "semForma" ? "semPrazo" : chave, texto: AVISOS[chave] } : null,
    ...mais,
  });

  // A entrada ja foi paga ao fazer o pedido: nasce quitada e sem nada a resolver.
  const daEntrada =
    entrada > 0
      ? [conta({ parcela: 0, valor: entrada / 100, vencimento: envio }, { descricao: `${numero} · Entrada`, quitar: { data: envio }, aviso: null })]
      : [];
  return resposta([...daEntrada, ...parcelas.map((p) => conta(p))]);
}

// ---- Sincronizar com o banco (secao 6.1) ----

const DO_SISTEMA = "sistema";
const TEXTO_DO_FIM = {
  parcelaSobrou: "O pedido não tem mais esta parcela.",
  pedirDevolucao: "Pedido cancelado: pedir devolução ao fornecedor.",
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
function diferencas(conta, dados) {
  return Object.fromEntries(
    Object.entries(dados).filter(([campo, novo]) => {
      const como = COMPARAR[campo] ?? ((valor) => valor ?? null);
      return como(novo) !== como(conta[campo]);
    }),
  );
}

/** A conta que o dono pagou ou editou: o valor e o vencimento ficam, e o pedido so mexe no aviso e na base dele. */
function soOAviso(conta, esperada) {
  const dados = { parcelas: esperada.parcelas };
  let aviso = conta.aviso;
  // A parcela encerrada voltou a existir no pedido: volta a dever o que falta.
  if (contaEncerrada(conta)) {
    aviso = null;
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
 * Decide, sem escrever: `mudancas` leva os campos novos de cada conta viva; `criar`, as que faltam; `desfazer`, os
 * pagamentos do sistema que o pedido desmentiu; `pagar`, a conta (viva ou nova) que ganha o pagamento da entrada.
 */
function planejar(contas, esperado, agora) {
  const vivas = contas.filter((conta) => conta.status !== "CANCELADA");
  const plano = { mudancas: new Map(), criar: [], desfazer: [], pagar: new Map() };
  const cancelar = (conta) => plano.mudancas.set(conta, { status: "CANCELADA", aviso: null });
  // Acabou com dinheiro ja pago: fica como paga. Aberta, o Rise mandaria pagar o resto do que nao existe mais.
  const encerrar = (conta, tipo) =>
    plano.mudancas.set(conta, { status: "QUITADA", quitadaEm: conta.quitadaEm ?? agora, aviso: { tipo, texto: TEXTO_DO_FIM[tipo] } });

  if (esperado.cancelar) {
    for (const conta of vivas) {
      if (!temPagamento(conta)) cancelar(conta);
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
      if (esperada.quitar) plano.pagar.set(esperada, { data: esperada.quitar.data, contaBancariaId: null });
      continue;
    }
    const { parcelas, valor, vencimento, forma, categoriaId, aviso, credor } = esperada;
    const doPedido = { parcelas, valor, valorDaOrigem: valor, vencimento, vencimentoOriginal: vencimento, forma, categoriaId, aviso, ...credor };
    if (esperada.quitar && soDoSistema(conta) && centavos(conta.valor) !== centavos(valor)) {
      // A entrada foi corrigida no pedido: o pagamento dela tambem, com o dia e a conta bancaria que ja tinha.
      const [antigo] = conta.pagamentos;
      plano.mudancas.set(conta, doPedido);
      plano.desfazer.push(...conta.pagamentos.map((pagamento) => pagamento.id));
      plano.pagar.set(conta, { data: diaDe(antigo.data), contaBancariaId: antigo.contaBancariaId });
    } else if (temPagamento(conta) || conta.editadaAMao) {
      plano.mudancas.set(conta, soOAviso(conta, esperada));
    } else {
      plano.mudancas.set(conta, doPedido);
      if (esperada.quitar) plano.pagar.set(conta, { data: esperada.quitar.data, contaBancariaId: null });
    }
  }

  for (const conta of vivas) {
    if (esperadas.has(conta.parcela)) continue;
    if (!temPagamento(conta)) cancelar(conta);
    else if (soDoSistema(conta)) {
      // O pedido nao tem mais entrada: o pagamento que ele mesmo criou nunca existiu.
      cancelar(conta);
      Object.assign(plano.mudancas.get(conta), { valorPago: 0, quitadaEm: null });
      plano.desfazer.push(...conta.pagamentos.map((pagamento) => pagamento.id));
    } else encerrar(conta, "parcelaSobrou");
  }
  return plano;
}

const comOInstante = (aviso, agora) => (aviso ? { ...aviso, em: agora.toISOString() } : Prisma.DbNull);
const jaPaga = (valor, agora) => ({ status: "QUITADA", valorPago: valor, quitadaEm: agora });
const pagamentoDaEntrada = ({ valor, forma }, { data, contaBancariaId }) => ({
  create: { valor, valorEmReais: valor, data: colunaDate(data), forma, contaBancariaId, automatico: true, criadoPor: DO_SISTEMA },
});

async function sincronizar(tx, pedidoId, agora) {
  const resultado = { criadas: 0, atualizadas: 0, canceladas: 0, encerradas: 0, avisos: 0 };
  // A trava e o pedido, sempre antes das contas: dois Salvar juntos viram um depois do outro.
  await tx.$queryRaw`SELECT "id" FROM "PedidoDeCompra" WHERE "id" = ${pedidoId} FOR UPDATE`;
  await tx.$queryRaw`SELECT "id" FROM "ContaAPagar" WHERE "pedidoDeCompraId" = ${pedidoId} ORDER BY "id" FOR UPDATE`;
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
  if (!pedido) return resultado;

  const { fornecedor, contasAPagar } = pedido;
  const config = await tx.configDeContasAPagar.findUnique({ where: { id: "pagar" } });
  const esperado = contasEsperadasDoPedidoDeCompra(pedido, { fornecedor, config });
  if (esperado.erro) return { ...resultado, erro: esperado.erro };
  if (!esperado.gera && !esperado.cancelar) return resultado;

  const credor = { fornecedorId: fornecedor.id, nomeDoCredor: fornecedor.nome };
  const contas = esperado.contas.map((conta) => ({ ...conta, credor }));
  const plano = planejar(contasAPagar, { ...esperado, contas }, agora);

  if (plano.desfazer.length > 0) {
    await tx.pagamentoDeContaAPagar.updateMany({ where: { id: { in: plano.desfazer } }, data: { desfeitoEm: agora, desfeitoPor: DO_SISTEMA } });
  }

  for (const [conta, dados] of plano.mudancas) {
    const pagamento = plano.pagar.get(conta);
    const mudou = diferencas(conta, pagamento ? { ...dados, ...jaPaga(dados.valor, conta.quitadaEm ?? agora) } : dados);
    const campos = Object.keys(mudou);
    if (campos.length === 0) continue;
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
    await tx.contaAPagar.create({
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
