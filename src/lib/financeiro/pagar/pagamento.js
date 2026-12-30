import { prisma } from "@/lib/db";
import { emDinheiro } from "@/lib/dinheiro";
import { erroDosDados } from "@/lib/financeiro/baixa";
import { colunaDate, recusa } from "@/lib/financeiro/banco";
import { centavos, diaDe, erroDoValor } from "@/lib/financeiro/regras";
import { texto } from "@/lib/pedidos/normalizado";
import { hojeEmSaoPaulo } from "@/lib/propostas/regras";

import { acompanharOPedido, comContaAPagarTravada, comPedidoEContaTravados, contaGravada, gravarComStatus } from "./banco.js";
import { sincronizarContasDoPedidoDeCompra } from "./doPedidoDeCompra.js";
import { sincronizarContaDoSite } from "./doSite.js";
import { refazerFatura } from "./fatura.js";
import { faltaAPagar, pagamentoAPagarParaTela, porQueNaoEntraNoLote, saiDoBanco, validarPagamento } from "./regras.js";

/**
 * O registro do pagamento de uma conta e o desfazer dele (spec 2026-12-25-contas-a-pagar-design.md, secao 8). O Rise so
 * ANOTA: nenhum dinheiro sai daqui. O pagamento desfeito FICA na tabela, com quem e quando; so deixa de somar.
 */

/** `valorPago` e sempre a soma dos pagamentos vivos, refeita na mesma transacao: nunca "o de antes mais este". */
async function refazerASoma(tx, conta, dados = {}) {
  const { _sum } = await tx.pagamentoDeContaAPagar.aggregate({ where: { contaId: conta.id, desfeitoEm: null }, _sum: { valor: true } });
  const valorPago = _sum.valor ?? 0;
  if (conta.origem !== "FATURA") return gravarComStatus(tx, conta, { ...dados, valorPago });
  await tx.contaAPagar.update({ where: { id: conta.id }, data: { valorPago } });
  await refazerFatura(tx, conta.id);
}

/** Grava o pagamento numa conta ja travada e conferida. */
async function registrar(tx, conta, dados, quem, hoje, daConta) {
  const { ok, erro } = validarPagamento(dados, conta, hoje);
  if (!ok) return recusa(erro);
  const { id } = await tx.pagamentoDeContaAPagar.create({
    data: {
      contaId: conta.id,
      valor: centavos(dados.valor) / 100,
      juros: centavos(dados.juros) / 100,
      desconto: centavos(dados.desconto) / 100,
      valorEmReais: saiDoBanco(dados),
      data: colunaDate(diaDe(dados.data)),
      forma: texto(dados.forma) ?? conta.forma,
      contaBancariaId: dados.contaBancariaId || null,
      observacao: texto(dados.observacao),
      criadoPor: quem,
    },
    select: { id: true },
  });
  await refazerASoma(tx, conta, daConta);
  return { ok: true, id };
}

/** Depois da trava: e o que separa o pagamento repetido sem querer de dois pagamentos de verdade. */
function seMudou(conta, faltaVista) {
  // A cancelada tem recusa propria, que explica melhor.
  if (conta.status === "CANCELADA" || faltaVista == null || centavos(faltaVista) === centavos(faltaAPagar(conta))) return null;
  return { ...recusa(`A conta mudou: falta ${emDinheiro(faltaAPagar(conta))}.`), mudou: true };
}

const semValor = (valor) => valor == null || valor === "";

/**
 * Quem confirma o valor viu a conta a confirmar; se ela ja nao esta, outro pagamento chegou antes. O `seMudou` nao basta: na
 * estimativa de 500 confirmada em 1.000 e paga em 500, o que falta continua 500, e o pedido repetido entraria de novo.
 */
function seJaConfirmada(conta, valorConfirmado) {
  if (conta.status === "CANCELADA" || conta.valorAConfirmar || semValor(valorConfirmado)) return null;
  return { ...recusa(`A conta mudou: o valor já foi confirmado e falta ${emDinheiro(faltaAPagar(conta))}.`), mudou: true };
}

/**
 * Registra o pagamento de uma conta, inteiro ou em parte. `valor` e o que ABATE dela; sem `forma`, vale a da conta.
 * `faltaVista` (opcional) e o que faltava quando a pessoa olhou, antes de `valorConfirmado`: diferente do que falta
 * agora, recusa com `mudou: true`. `valorConfirmado` so vale na conta a confirmar, e vira o valor dela; na que ja foi
 * confirmada, recusa do mesmo jeito.
 */
export async function pagarConta(contaId, dados, quem, { hoje = hojeEmSaoPaulo() } = {}) {
  const erro = await erroDosDados(dados);
  if (erro) return recusa(erro);
  const resultado = await comContaAPagarTravada(contaId, async (tx, conta) => {
    const mudou = seMudou(conta, dados.faltaVista) ?? seJaConfirmada(conta, dados.valorConfirmado);
    if (mudou) return mudou;
    if (!conta.valorAConfirmar || conta.status === "CANCELADA") return registrar(tx, conta, dados, quem, hoje);
    if (semValor(dados.valorConfirmado)) return recusa("Confirme o valor da conta.");
    const erroNoValor = erroDoValor(dados.valorConfirmado);
    if (erroNoValor) return recusa(erroNoValor);
    const confirmado = { valor: centavos(dados.valorConfirmado) / 100, valorAConfirmar: false };
    return registrar(tx, { ...conta, ...confirmado }, dados, quem, hoje, confirmado);
  });
  if (!resultado.ok) return resultado;
  const [conta, pagamento] = await Promise.all([
    contaGravada(contaId, hoje),
    prisma.pagamentoDeContaAPagar.findUniqueOrThrow({ where: { id: resultado.id }, include: { contaBancaria: { select: { nome: true } } } }),
  ]);
  return { ok: true, conta, pagamento: pagamentoAPagarParaTela(pagamento) };
}

export const MAXIMO_DO_LOTE = 200;

/**
 * Registra o pagamento do que falta de cada conta, com a mesma data, forma e conta de saida. Uma transacao por conta: a
 * que falha nao desfaz as outras, e volta em `recusadas` com o motivo. `ok` e falso quando nenhuma foi paga.
 * `faltasVistas` (opcional) e um mapa id -> o que faltava na tela.
 */
export async function pagarContas(ids, { data, forma, contaBancariaId, observacao, faltasVistas } = {}, quem, { hoje = hojeEmSaoPaulo() } = {}) {
  const unicos = [...new Set(ids)];
  if (unicos.length === 0) return recusa("Escolha ao menos uma conta.");
  if (unicos.length > MAXIMO_DO_LOTE) return recusa(`Pague no máximo ${MAXIMO_DO_LOTE} contas por vez.`);
  const erro = await erroDosDados({ contaBancariaId, forma, observacao });
  if (erro) return recusa(erro);

  const pagas = [];
  const recusadas = [];
  for (const id of unicos) {
    let resultado;
    try {
      resultado = await comContaAPagarTravada(id, async (tx, conta) => {
        const mudou = seMudou(conta, faltasVistas?.[id]);
        if (mudou) return mudou;
        const fora = porQueNaoEntraNoLote(conta);
        if (fora) return recusa(fora);
        const valor = faltaAPagar(conta);
        const registrado = await registrar(tx, conta, { valor, data, forma, contaBancariaId, observacao }, quem, hoje);
        return registrado.ok ? { ok: true, valor } : registrado;
      });
    } catch (falhou) {
      // O banco caiu no meio: as que ja entraram precisam aparecer como pagas.
      console.error(`[financeiro] pagar a conta ${id}:`, falhou?.message ?? falhou);
      resultado = recusa("Não foi possível pagar esta conta. Confira antes de tentar de novo.");
    }
    if (resultado.ok) pagas.push({ id, valor: resultado.valor });
    else recusadas.push({ id, erro: resultado.erro, ...(resultado.mudou && { mudou: true }) });
  }
  const total = pagas.reduce((soma, { valor }) => soma + centavos(valor), 0) / 100;
  if (pagas.length === 0) return { ...recusa(recusadas[0].erro), pagas, recusadas, total };
  return { ok: true, pagas, recusadas, total };
}

/** Os avisos que a compra ganhou por a fatura dela estar paga: reaberta a fatura, o pedido volta a mandar na conta. */
const ESPERAVAM_A_FATURA = ["pedidoMudou", "conferirReembolso", "parcelaSobrou"];

/**
 * A fatura reaberta solta as compras que mudaram enquanto ela estava paga. Fora da transacao da fatura: a sincronizacao
 * trava o pedido antes do cartao, e aqui o cartao ja estaria travado.
 */
async function acompanharOsPedidosDaFatura(faturaId) {
  const compras = await prisma.contaAPagar.findMany({
    where: { faturaId, origem: { in: ["COMPRA", "SITE"] }, status: "NA_FATURA", pedidoDeCompraId: { not: null }, OR: ESPERAVAM_A_FATURA.map((tipo) => ({ aviso: { path: ["tipo"], equals: tipo } })) },
    select: { pedidoDeCompraId: true, origem: true },
    distinct: ["pedidoDeCompraId"],
  });
  for (const { pedidoDeCompraId, origem } of compras) {
    try {
      await (origem === "SITE" ? sincronizarContaDoSite : sincronizarContasDoPedidoDeCompra)(pedidoDeCompraId);
    } catch (falhou) {
      // O pagamento ja foi desfeito: a compra fica com o aviso ate o proximo Salvar do pedido dela.
      console.error(`[financeiro] acompanhar o pedido ${pedidoDeCompraId} da fatura:`, falhou?.message ?? falhou);
    }
  }
}

/** Por que o pagamento nao pode ser desfeito; null = pode. */
export function erroDoDesfazerAPagar(conta, pagamento) {
  if (pagamento.desfeitoEm) return "Este pagamento já foi desfeito.";
  if (pagamento.automatico) return "Pagamento automático não se desfaz à mão: mude a origem.";
  return conta.status === "CANCELADA" ? "A conta está cancelada." : null;
}

/**
 * Marca o pagamento como desfeito e refaz o status. A conta de pedido que fica sem pagamento volta a acompanhar o pedido
 * na mesma transacao: o valor novo dele entra e o aviso sai.
 */
export async function desfazerPagamento(pagamentoId, quem, { hoje = hojeEmSaoPaulo() } = {}) {
  const naoAchado = recusa("Pagamento não encontrado.");
  const { contaId } = (await prisma.pagamentoDeContaAPagar.findUnique({ where: { id: pagamentoId }, select: { contaId: true } })) ?? {};
  if (!contaId) return naoAchado;
  const resultado = await comPedidoEContaTravados(contaId, async (tx, conta) => {
    // Relido depois da trava: dois cliques em Desfazer.
    const pagamento = await tx.pagamentoDeContaAPagar.findUnique({ where: { id: pagamentoId } });
    if (!pagamento) return naoAchado;
    const erro = erroDoDesfazerAPagar(conta, pagamento);
    if (erro) return recusa(erro);
    await tx.pagamentoDeContaAPagar.update({ where: { id: pagamentoId }, data: { desfeitoEm: new Date(), desfeitoPor: quem } });
    await refazerASoma(tx, conta);
    await acompanharOPedido(tx, conta);
    return { ok: true, daFatura: conta.origem === "FATURA" };
  });
  if (resultado.daFatura) await acompanharOsPedidosDaFatura(contaId);
  return resultado.ok ? { ok: true, conta: await contaGravada(contaId, hoje) } : resultado;
}
