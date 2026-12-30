import { prisma } from "@/lib/db";

import { colunaDate } from "../banco.js";
import { centavos, diaDe } from "../regras.js";
import { DO_SISTEMA, comOInstante, diferencas, soOAviso, travarCartoesDoPedido } from "./doPedidoDeCompra.js";
import { FORMA_NA_CONTA, PADRAO_DA_ORIGEM, contaEsperadaDoSite, formaEscolhida } from "./doSiteRegras.js";
import { porNaFatura, refazerFatura, tirarDaFatura } from "./fatura.js";
import { pagaPelaFatura } from "./regras.js";

/**
 * A sincronizacao da conta de uma compra de site com o pedido importado (spec 2026-12-25-contas-a-pagar-design.md, secao 6.3).
 * Uma conta por compra. Roda a cada leitura do site: sem diferenca, nao escreve nada.
 */

const CONFERIR_REEMBOLSO = { tipo: "conferirReembolso", texto: "Compra cancelada no site depois de paga: confira o reembolso." };
const VAZIO = { criadas: 0, atualizadas: 0, canceladas: 0, avisos: 0 };

const pagaPorAlguem = (conta) => conta.pagamentos.some(({ automatico }) => !automatico);

/** Como a conta esta paga hoje. A que o dono tirou da fatura guarda o cartao, e continua sendo "cartao". */
function formaAtual(conta) {
  const [pagamento] = conta.pagamentos;
  if (pagamento?.automatico) return { tipo: "PIX_OU_SALDO", contaBancariaId: pagamento.contaBancariaId };
  return conta.cartaoId ? { tipo: "CARTAO", cartaoId: conta.cartaoId } : null;
}

/** `undefined` em `data` nao mexe no campo; o aviso ganha o instante e as datas viram coluna DATE. */
function paraGravar(dados, agora) {
  const data = { ...dados };
  if ("aviso" in data) data.aviso = comOInstante(data.aviso, agora);
  for (const campo of ["vencimento", "vencimentoOriginal"]) if (campo in data) data[campo] = colunaDate(data[campo]);
  return data;
}

async function cancelar(tx, conta, agora) {
  if (conta.pagamentos.length > 0 || pagaPelaFatura(conta)) {
    // O dinheiro ja saiu: fica como paga, para o reembolso ser conferido. A paga em parte nao deve mais o resto.
    const mudou = diferencas(conta, { aviso: CONFERIR_REEMBOLSO, status: "QUITADA", quitadaEm: conta.quitadaEm ?? agora });
    if (Object.keys(mudou).length === 0) return VAZIO;
    await tx.contaAPagar.update({ where: { id: conta.id }, data: paraGravar(mudou, agora) });
    return { ...VAZIO, avisos: 1 };
  }
  if (conta.status === "NA_FATURA") await tirarDaFatura(tx, conta.id, { cancelar: true, agora });
  else await tx.contaAPagar.update({ where: { id: conta.id }, data: paraGravar({ status: "CANCELADA", aviso: null }, agora) });
  return { ...VAZIO, canceladas: 1 };
}

const desfazerOsDoSistema = (tx, contaId, agora) =>
  tx.pagamentoDeContaAPagar.updateMany({ where: { contaId, automatico: true, desfeitoEm: null }, data: { desfeitoEm: agora, desfeitoPor: DO_SISTEMA } });

/** Paga na hora da compra: o pagamento e do sistema, no dia dela. Devolve se escreveu. */
async function pagarNaHora(tx, conta, { valor, vencimento, forma }, agora) {
  const [atual] = conta.pagamentos;
  if (atual && centavos(atual.valor) === centavos(valor) && atual.contaBancariaId === forma.contaBancariaId && conta.status === "QUITADA") return false;
  if (conta.status === "NA_FATURA") await tirarDaFatura(tx, conta.id, { agora });
  await desfazerOsDoSistema(tx, conta.id, agora);
  const nome = FORMA_NA_CONTA.PIX_OU_SALDO;
  await tx.contaAPagar.update({
    where: { id: conta.id },
    data: {
      status: "QUITADA",
      valorPago: valor,
      quitadaEm: conta.quitadaEm ?? agora,
      forma: nome,
      cartaoId: null,
      mesDaFatura: null,
      pagamentos: { create: { valor, valorEmReais: valor, data: colunaDate(vencimento), forma: nome, contaBancariaId: forma.contaBancariaId, automatico: true, criadoPor: DO_SISTEMA } },
    },
  });
  return true;
}

/** Poe na fatura do dia da compra. Devolve `{ mudou, aviso }`. */
async function porNoCartao(tx, conta, { vencimento, diaAnterior, forma }, agora) {
  // Fora da fatura e com o mesmo cartao: foi o dono quem tirou.
  if (conta.status === "ABERTA" && conta.cartaoId === forma.cartaoId) return { mudou: false, aviso: null };
  if (conta.pagamentos.length > 0) {
    await desfazerOsDoSistema(tx, conta.id, agora);
    await tx.contaAPagar.update({ where: { id: conta.id }, data: { status: "ABERTA", valorPago: 0, quitadaEm: null } });
  }
  const { ok, faturaId, aviso } = await porNaFatura(tx, conta.id, { cartaoId: forma.cartaoId, dia: vencimento, diaAnterior, agora });
  return { mudou: Boolean(ok) && faturaId !== conta.faturaId, aviso: ok ? aviso : null };
}

/** De volta ao padrao de um site que nao tem padrao: a conta espera de novo que digam como foi paga. */
async function soltarForma(tx, conta, agora) {
  if (!conta.forma && !conta.cartaoId && conta.pagamentos.length === 0) return false;
  if (conta.status === "NA_FATURA") await tirarDaFatura(tx, conta.id, { agora });
  await desfazerOsDoSistema(tx, conta.id, agora);
  await tx.contaAPagar.update({ where: { id: conta.id }, data: { status: "ABERTA", valorPago: 0, quitadaEm: null, forma: null, cartaoId: null, mesDaFatura: null } });
  return true;
}

/** Leva a conta ja gravada para a forma decidida. */
async function aplicarForma(tx, conta, esperada, { agora, peloPadrao }) {
  if (!esperada.forma) return { mudou: peloPadrao ? await soltarForma(tx, conta, agora) : false, aviso: null };
  if (esperada.forma.tipo === "CARTAO") return porNoCartao(tx, conta, esperada, agora);
  return { mudou: await pagarNaHora(tx, conta, esperada, agora), aviso: null };
}

async function criar(tx, pedido, esperada, agora) {
  const { valor, vencimento, descricao, categoriaId, forma, aviso } = esperada;
  const dia = colunaDate(vencimento);
  const conta = await tx.contaAPagar.create({
    data: {
      origem: "SITE",
      fornecedorId: pedido.fornecedor.id,
      nomeDoCredor: pedido.fornecedor.nome,
      pedidoDeCompraId: pedido.id,
      parcela: 1,
      parcelas: 1,
      categoriaId,
      descricao,
      valor,
      valorDaOrigem: valor,
      vencimento: dia,
      vencimentoOriginal: dia,
      forma: forma ? FORMA_NA_CONTA[forma.tipo] : null,
      aviso: comOInstante(aviso, agora),
    },
  });
  const { aviso: daFatura } = await aplicarForma(tx, { ...conta, pagamentos: [] }, esperada, { agora });
  return { ...VAZIO, criadas: 1, avisos: aviso || daFatura ? 1 : 0 };
}

async function acompanhar(tx, conta, pedido, daRegra, { agora, peloPadrao }) {
  // A escolha feita NESTA compra manda. Sem ela, vale a forma com que a conta ja esta: trocar o padrao do site nao pode
  // mexer nas compras antigas; so quem pede o padrao nesta compra (`peloPadrao`) o recebe.
  const forma = peloPadrao ? daRegra.forma : (formaEscolhida(pedido) ?? formaAtual(conta) ?? daRegra.forma);
  const esperada = { ...daRegra, forma, aviso: forma ? null : daRegra.aviso };
  const doDono = pagaPorAlguem(conta) || pagaPelaFatura(conta);

  let dados;
  if (doDono || conta.editadaAMao) dados = soOAviso(conta, { ...esperada, parcelas: 1 });
  else {
    const { valor, vencimento, aviso } = esperada;
    dados = { valor, valorDaOrigem: valor, vencimento, vencimentoOriginal: vencimento, aviso };
  }
  if (!doDono && forma) dados.forma = FORMA_NA_CONTA[forma.tipo];
  // O aviso da fatura e dela: tira-lo aqui faria cada leitura escrever de novo.
  if (conta.status === "NA_FATURA" && forma?.tipo === "CARTAO" && conta.aviso?.tipo === "faturaJaPaga" && !dados.aviso) delete dados.aviso;

  const mudou = diferencas(conta, dados);
  const campos = Object.keys(mudou);
  if (campos.length > 0) await tx.contaAPagar.update({ where: { id: conta.id }, data: paraGravar(mudou, agora) });
  // O valor que o dono editou fica: e ele que o Pix registra.
  const comoFicou = { ...conta, ...mudou };
  const movimento = doDono ? { mudou: false, aviso: null } : await aplicarForma(tx, comoFicou, { ...esperada, valor: Number(comoFicou.valor), diaAnterior: diaDe(conta.vencimentoOriginal) }, { agora, peloPadrao });
  if ("valor" in mudou && conta.status === "NA_FATURA" && !movimento.mudou) await refazerFatura(tx, conta.faturaId, { agora });

  const atualizada = movimento.mudou || campos.some((campo) => campo !== "aviso");
  return { ...VAZIO, atualizadas: atualizada ? 1 : 0, avisos: mudou.aviso || (movimento.mudou && movimento.aviso) ? 1 : 0 };
}

async function sincronizar(tx, pedidoId, opcoes) {
  const { agora } = opcoes;
  // Pedido, cartoes, contas: a mesma ordem do pedido a fornecedor.
  await tx.$queryRaw`SELECT "id" FROM "PedidoDeCompra" WHERE "id" = ${pedidoId} FOR UPDATE`;
  const pedido = await tx.pedidoDeCompra.findUnique({
    where: { id: pedidoId },
    include: { fornecedor: { select: { id: true, nome: true, categoriaDeDespesaId: true } }, parcelasDoPagamento: true, aliexpress: true },
  });
  if (!pedido || !(pedido.origem in PADRAO_DA_ORIGEM)) return VAZIO;
  const config = await tx.configDeContasAPagar.findUnique({ where: { id: "pagar" } });
  await travarCartoesDoPedido(tx, pedidoId, [config?.[PADRAO_DA_ORIGEM[pedido.origem]]?.cartaoId]);
  await tx.$queryRaw`SELECT "id" FROM "ContaAPagar" WHERE "pedidoDeCompraId" = ${pedidoId} ORDER BY "id" FOR UPDATE`;
  const contas = await tx.contaAPagar.findMany({
    where: { pedidoDeCompraId: pedidoId, origem: "SITE" },
    include: { pagamentos: { where: { desfeitoEm: null }, orderBy: { criadoEm: "asc" } } },
  });

  const viva = contas.find(({ status }) => status !== "CANCELADA");
  const esperado = contaEsperadaDoSite(pedido, { config, acompanhado: Boolean(viva) });
  if (esperado.cancelar) return viva ? cancelar(tx, viva, agora) : VAZIO;
  if (!esperado.gera) return VAZIO;
  if (viva) return acompanhar(tx, viva, pedido, esperado.conta, opcoes);
  // A que o dono cancelou nao renasce.
  return contas.some(({ canceladaAMao }) => canceladaAMao) ? VAZIO : criar(tx, pedido, esperado.conta, agora);
}

/** @returns {Promise<{ criadas: number, atualizadas: number, canceladas: number, avisos: number }>} */
export async function sincronizarContaDoSite(pedidoId, tx = prisma, { agora = new Date(), peloPadrao = false } = {}) {
  const opcoes = { agora, peloPadrao };
  if (tx !== prisma) return sincronizar(tx, pedidoId, opcoes);
  return prisma.$transaction((propria) => sincronizar(propria, pedidoId, opcoes));
}

/** Para as importacoes, depois de gravar as compras: o erro daqui nunca derruba a leitura do site. */
export async function tentarSincronizarContasDoSite(pedidoIds) {
  for (const pedidoId of new Set(pedidoIds)) {
    try {
      await sincronizarContaDoSite(pedidoId);
    } catch (erro) {
      console.error(`[financeiro] conta da compra ${pedidoId}:`, erro?.message ?? erro);
    }
  }
}

/** As compras do corte para ca que ainda nao tem conta, ou que esperam o dono dizer como foram pagas. */
export async function sincronizarContasDosSites({ desde } = {}) {
  const corte = desde ?? diaDe((await prisma.configDeContasAPagar.findUnique({ where: { id: "pagar" } }))?.desde);
  if (!corte) return;
  const viva = { origem: "SITE", status: { not: "CANCELADA" } };
  const pedidos = await prisma.pedidoDeCompra.findMany({
    where: {
      origem: { in: Object.keys(PADRAO_DA_ORIGEM) },
      status: { in: ["ENVIADO", "PARCIAL", "FINALIZADO"] },
      // Um dia de folga no banco: quem compara o dia de Sao Paulo e a regra.
      aliexpress: { dataDoPedido: { gte: colunaDate(corte) }, canceladoNoAliExpressEm: null },
      OR: [{ contasAPagar: { none: { origem: "SITE", OR: [viva, { canceladaAMao: true }] } } }, { contasAPagar: { some: { ...viva, aviso: { path: ["tipo"], equals: "semPadrao" } } } }],
    },
    orderBy: { numero: "asc" },
    select: { id: true },
  });
  await tentarSincronizarContasDoSite(pedidos.map(({ id }) => id));
}

let fila = Promise.resolve();

/** Depois de um Salvar do botao de ajustes: sem segurar a tela, e uma passada por vez. */
export function sincronizarSitesDepois() {
  fila = fila.then(() => sincronizarContasDosSites()).catch((erro) => console.error("[financeiro] contas dos sites:", erro?.message ?? erro));
}
