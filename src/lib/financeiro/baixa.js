import { prisma } from "@/lib/db";
import { colunaDate, comContaTravada, gravarComStatus, recusa } from "@/lib/financeiro/banco";
import { baixaParaTela, centavos, diaDe, falta, validarBaixa } from "@/lib/financeiro/regras";
import { texto } from "@/lib/pedidos/normalizado";
import { hojeEmSaoPaulo } from "@/lib/propostas/regras";

/**
 * O recebimento de uma conta e o desfazer dele (spec 2026-12-25-contas-a-receber-design.md, secao 8). A baixa desfeita FICA na
 * tabela, com quem e quando; so deixa de somar.
 */

/** `valorBaixado` e sempre a soma das baixas vivas, refeita aqui na mesma transacao: nunca "o de antes mais este". */
async function refazerASoma(tx, conta) {
  const { _sum } = await tx.baixaDeConta.aggregate({ where: { contaId: conta.id, desfeitaEm: null }, _sum: { valor: true } });
  return gravarComStatus(tx, conta, { valorBaixado: _sum.valor ?? 0 });
}

async function erroDaContaBancaria(id) {
  if (!id) return null;
  const conta = await prisma.contaBancaria.findUnique({ where: { id }, select: { nome: true, ativa: true } });
  if (!conta) return "Conta bancária não encontrada.";
  return conta.ativa ? null : `A conta bancária ${conta.nome} está desativada.`;
}

/** `valor` ausente = tudo o que falta, medido depois da trava (o lote). */
function baixar(contaId, { valor, data, forma, contaBancariaId, observacao }, quem, hoje) {
  return comContaTravada(contaId, async (tx, conta) => {
    if (valor === undefined && conta.status === "QUITADA") return recusa("A conta já está recebida.");
    const pedido = valor === undefined ? falta(conta) : valor;
    const { ok, erro } = validarBaixa({ valor: pedido, data }, conta, hoje);
    if (!ok) return recusa(erro);
    const baixa = await tx.baixaDeConta.create({
      data: {
        contaId,
        valor: centavos(pedido) / 100,
        data: colunaDate(diaDe(data)),
        forma: texto(forma) ?? conta.forma,
        contaBancariaId: contaBancariaId || null,
        observacao: texto(observacao),
        criadoPor: quem,
      },
      include: { contaBancaria: { select: { nome: true } } },
    });
    return { ok: true, conta: await refazerASoma(tx, conta), baixa: baixaParaTela(baixa) };
  });
}

/** Recebe uma conta, inteira ou em parte. Sem `forma`, vale a da conta. */
export async function receberConta(contaId, dados, quem, { hoje = hojeEmSaoPaulo() } = {}) {
  const erro = await erroDaContaBancaria(dados.contaBancariaId);
  // `valor: null`: so o lote recebe sem dizer quanto; aqui a falta do valor e erro, e nao "tudo".
  return erro ? recusa(erro) : baixar(contaId, { ...dados, valor: dados.valor ?? null }, quem, hoje);
}

const MAXIMO_DO_LOTE = 200;

/**
 * Recebe o que falta de cada conta, com a mesma data, forma e conta bancaria. Uma transacao por conta: a que falha nao desfaz
 * as outras, e volta em `recusadas` com o motivo. `ok` e falso quando nenhuma foi recebida.
 */
export async function receberContas(ids, { data, forma, contaBancariaId, observacao }, quem, { hoje = hojeEmSaoPaulo() } = {}) {
  const unicos = [...new Set(ids)];
  if (unicos.length === 0) return recusa("Escolha ao menos uma conta.");
  if (unicos.length > MAXIMO_DO_LOTE) return recusa(`Receba no máximo ${MAXIMO_DO_LOTE} contas por vez.`);
  const erro = await erroDaContaBancaria(contaBancariaId);
  if (erro) return recusa(erro);

  const recebidas = [];
  const recusadas = [];
  for (const id of unicos) {
    let resultado;
    try {
      resultado = await baixar(id, { data, forma, contaBancariaId, observacao }, quem, hoje);
    } catch (falhou) {
      // O banco caiu no meio: as que ja entraram precisam aparecer como recebidas.
      console.error(`[financeiro] receber a conta ${id}:`, falhou?.message ?? falhou);
      resultado = recusa("Não foi possível receber esta conta. Confira antes de tentar de novo.");
    }
    if (resultado.ok) recebidas.push({ id, valor: resultado.baixa.valor });
    else recusadas.push({ id, erro: resultado.erro });
  }
  const total = recebidas.reduce((soma, { valor }) => soma + centavos(valor), 0) / 100;
  if (recebidas.length === 0) return { ...recusa(recusadas[0].erro), recebidas, recusadas, total };
  return { ok: true, recebidas, recusadas, total };
}

export async function desfazerBaixa(baixaId, quem) {
  const naoAchada = recusa("Recebimento não encontrado.");
  const { contaId } = (await prisma.baixaDeConta.findUnique({ where: { id: baixaId }, select: { contaId: true } })) ?? {};
  if (!contaId) return naoAchada;
  return comContaTravada(contaId, async (tx, conta) => {
    // Relida depois da trava: dois cliques em Desfazer.
    const baixa = await tx.baixaDeConta.findUnique({ where: { id: baixaId } });
    if (!baixa) return naoAchada;
    if (baixa.desfeitaEm) return recusa("Este recebimento já foi desfeito.");
    if (baixa.automatica) return recusa("Baixa automática do Mercado Pago não se desfaz à mão.");
    if (conta.status === "CANCELADA") return recusa("A conta está cancelada.");
    await tx.baixaDeConta.update({ where: { id: baixaId }, data: { desfeitaEm: new Date(), desfeitaPor: quem } });
    return { ok: true, conta: await refazerASoma(tx, conta) };
  });
}
