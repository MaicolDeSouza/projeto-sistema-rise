import { Prisma } from "@/generated/prisma/client";

import { emDinheiro } from "../../dinheiro.js";
import { colunaDate, recusa } from "../banco.js";
import { centavos } from "../regras.js";
import { descricaoDaFatura, diaNoMes, faturaDaData, mesPorExtenso, mesSeguinte, porQueNaoSaiDaFatura } from "./faturaRegras.js";
import { statusPeloPago } from "./regras.js";

/**
 * A fatura do cartao no banco (spec 2026-12-25-contas-a-pagar-design.md, secao 6.5). Tudo aqui roda dentro da transacao de
 * quem chama; as acoes da tela e do MCP estao em `faturaAcoes.js`.
 *
 * Quem mexe em fatura ou em conta de cartao trava o CARTAO antes da conta. Sem uma ordem so, pagar a fatura e mudar uma
 * compra dela no mesmo instante travariam um ao outro.
 */

/** As contas que somam na fatura. A cancelada guarda o `faturaId` so para voltar a ela se for reaberta. */
export const DENTRO_DA_FATURA = { status: { in: ["NA_FATURA", "QUITADA"] } };

/** Os avisos que so existem por causa da fatura: saem quando ela deixa de ser o motivo. */
const AVISOS_DO_CARTAO = ["faturaJaPaga", "cartaoSemFatura"];

const MESES_A_TENTAR = 12;

export async function travarCartao(tx, cartaoId) {
  await tx.$queryRaw`SELECT id FROM "CartaoDeCredito" WHERE id = ${cartaoId} FOR UPDATE`;
  return tx.cartaoDeCredito.findUnique({ where: { id: cartaoId } });
}

const comAviso = (aviso) => ({ aviso: aviso ?? Prisma.DbNull });

function avisoDaFatura(fatura, valor, vazia, agora) {
  const pago = centavos(fatura.valorPago);
  const aMais = pago - centavos(valor);
  if (pago === 0 || aMais <= 0) return null;
  const [tipo, texto] = vazia
    ? ["faturaVazia", "Fatura sem compras e com pagamento: desfaça o pagamento."]
    : ["faturaPagaAMais", `A fatura foi paga com ${emDinheiro(aMais / 100)} a mais do que as compras dela somam.`];
  // A mesma situacao guarda a data em que comecou.
  return fatura.aviso?.tipo === tipo && fatura.aviso.texto === texto ? fatura.aviso : { tipo, texto, em: agora.toISOString() };
}

/** Refaz valor, descricao e status pela soma do que esta dentro, e leva o status dela as compras. */
export async function refazerFatura(tx, faturaId, { agora = new Date() } = {}) {
  const fatura = await tx.contaAPagar.findUniqueOrThrow({ where: { id: faturaId } });
  const dentro = await tx.contaAPagar.findMany({ where: { faturaId, ...DENTRO_DA_FATURA }, select: { valor: true, origem: true } });
  const valor = dentro.reduce((soma, conta) => soma + centavos(conta.valor), 0) / 100;
  const vazia = dentro.length === 0;
  // Fatura vazia nao existe; a que tem pagamento fica, para o dinheiro dela nao sumir da tela.
  const status = vazia && centavos(fatura.valorPago) === 0 ? "CANCELADA" : statusPeloPago({ origem: "FATURA", valor, valorPago: fatura.valorPago });
  const quitadaEm = status === "QUITADA" ? fatura.quitadaEm ?? agora : null;
  await tx.contaAPagar.update({
    where: { id: faturaId },
    data: {
      valor,
      descricao: descricaoDaFatura(fatura.mesDaFatura, dentro.filter(({ origem }) => origem !== "AJUSTE").length),
      status,
      quitadaEm,
      ...comAviso(avisoDaFatura(fatura, valor, vazia, agora)),
    },
  });
  await tx.contaAPagar.updateMany({ where: { faturaId, ...DENTRO_DA_FATURA }, data: { status: status === "QUITADA" ? "QUITADA" : "NA_FATURA", quitadaEm } });
}

const faturaDoMes = (tx, cartaoId, mesDaFatura) => tx.contaAPagar.findFirst({ where: { origem: "FATURA", cartaoId, mesDaFatura, status: { not: "CANCELADA" } } });

function criarFatura(tx, cartao, mesDaFatura) {
  const vencimento = colunaDate(diaNoMes(...mesDaFatura.split("-").map(Number), cartao.diaDoVencimento));
  return tx.contaAPagar.create({
    data: { origem: "FATURA", nomeDoCredor: cartao.nome, categoriaId: "outras", cartaoId: cartao.id, mesDaFatura, valor: 0, vencimento, vencimentoOriginal: vencimento },
  });
}

function porQueNaoEntraNaFatura(conta) {
  if (conta.origem === "FATURA") return "Uma fatura não entra em outra.";
  if (conta.faturaId && conta.status === "QUITADA") return "A fatura já está paga.";
  if (centavos(conta.valorPago) > 0) return "A conta já tem pagamento: desfaça antes de pôr na fatura.";
  if (conta.moeda !== "BRL") return "Conta em dólar não entra na fatura: lance um ajuste em reais.";
  return conta.status === "CANCELADA" ? "A conta está cancelada." : null;
}

/** Poe a conta na fatura de `mes` do cartao ja travado; a paga nao recebe mais nada, e a conta vai para a seguinte. */
export async function entrarNaFaturaDoMes(tx, contaId, cartao, mes, { agora = new Date() } = {}) {
  const conta = await tx.contaAPagar.findUniqueOrThrow({ where: { id: contaId } });
  const erro = porQueNaoEntraNaFatura(conta);
  if (erro) return recusa(erro);

  let mesDaFatura = mes;
  let fatura = await faturaDoMes(tx, cartao.id, mesDaFatura);
  for (let tentativa = 1; fatura?.status === "QUITADA"; tentativa += 1) {
    if (tentativa > MESES_A_TENTAR) return recusa("As próximas 12 faturas deste cartão já estão pagas.");
    mesDaFatura = mesSeguinte(mesDaFatura);
    fatura = await faturaDoMes(tx, cartao.id, mesDaFatura);
  }
  const jaPaga = mesDaFatura === mes ? null : `A fatura de ${mesPorExtenso(mes)} já estava paga: entrou na de ${mesPorExtenso(mesDaFatura)}.`;
  const deOutraCoisa = AVISOS_DO_CARTAO.includes(conta.aviso?.tipo) ? null : conta.aviso;
  const mesmoAviso = jaPaga && conta.aviso?.texto === jaPaga;
  const aviso = jaPaga ? (mesmoAviso ? conta.aviso : { tipo: "faturaJaPaga", texto: jaPaga, em: agora.toISOString() }) : deOutraCoisa;
  const resultado = { ok: true, mesDaFatura, aviso: jaPaga ? aviso : null };
  // Ja esta onde deveria: a releitura do site passa aqui todo dia e nao pode regravar.
  if (fatura && conta.status === "NA_FATURA" && conta.faturaId === fatura.id) return { ...resultado, faturaId: fatura.id };

  fatura ??= await criarFatura(tx, cartao, mesDaFatura);
  await tx.contaAPagar.update({ where: { id: contaId }, data: { status: "NA_FATURA", faturaId: fatura.id, cartaoId: cartao.id, mesDaFatura, quitadaEm: null, ...comAviso(aviso) } });
  if (conta.faturaId && conta.faturaId !== fatura.id) await refazerFatura(tx, conta.faturaId, { agora });
  await refazerFatura(tx, fatura.id, { agora });
  return { ...resultado, faturaId: fatura.id };
}

/**
 * Poe a conta na fatura do cartao em que a compra de `dia` cai; `mesesAFrente` e o da parcela. `diaAnterior` e o dia com que
 * ela entrou na fatura em que ja esta: sem mudar o dia nem o cartao, ela fica onde esta. Refazer a conta do mes levaria a
 * compra para outra fatura so porque os dias do cartao mudaram, ou porque desfizeram o pagamento da fatura anterior.
 */
export async function porNaFatura(tx, contaId, { cartaoId, dia, diaAnterior = null, mesesAFrente = 0, agora = new Date() }) {
  const cartao = await travarCartao(tx, cartaoId);
  if (!cartao) return recusa("Cartão não encontrado.");
  if (dia === diaAnterior) {
    const conta = await tx.contaAPagar.findUniqueOrThrow({ where: { id: contaId } });
    if (conta.status === "NA_FATURA" && conta.cartaoId === cartaoId) {
      return { ok: true, mesDaFatura: conta.mesDaFatura, faturaId: conta.faturaId, aviso: conta.aviso?.tipo === "faturaJaPaga" ? conta.aviso : null };
    }
  }
  return entrarNaFaturaDoMes(tx, contaId, cartao, faturaDaData(dia, cartao, mesesAFrente).mesDaFatura, { agora });
}

/**
 * Tira a conta da fatura, com o cartao ja travado. Ela guarda `cartaoId` e `mesDaFatura`: e como o "Devolver" sabe para onde
 * voltar, e como a sincronizacao sabe que foi o dono quem tirou. `cancelar` = a compra deixou de existir.
 */
export async function tirarDaFatura(tx, contaId, { cancelar = false, agora = new Date() } = {}) {
  const conta = await tx.contaAPagar.findUniqueOrThrow({ where: { id: contaId }, include: { fatura: true } });
  if (!conta.fatura || conta.status === "CANCELADA") return recusa("A conta não está numa fatura.");
  const erro = porQueNaoSaiDaFatura(conta, conta.fatura);
  if (erro) return recusa(erro);
  const semAviso = AVISOS_DO_CARTAO.includes(conta.aviso?.tipo) || cancelar ? { aviso: Prisma.DbNull } : {};
  await tx.contaAPagar.update({ where: { id: contaId }, data: { status: cancelar ? "CANCELADA" : "ABERTA", faturaId: null, ...semAviso } });
  await refazerFatura(tx, conta.faturaId, { agora });
  return { ok: true };
}
