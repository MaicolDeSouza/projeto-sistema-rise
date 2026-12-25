import { prisma } from "@/lib/db";
import { emDinheiro } from "@/lib/dinheiro";
import { colunaDate, comContaTravada, gravarComStatus, recusa } from "@/lib/financeiro/banco";
import { baixaParaTela, centavos, diaDe, errosDeTamanho, falta, validarBaixa } from "@/lib/financeiro/regras";
import { texto } from "@/lib/pedidos/normalizado";
import { ONDE_SO_SERVICO } from "@/lib/pedidos/status";
import { hojeEmSaoPaulo } from "@/lib/propostas/regras";

/**
 * O recebimento de uma conta e o desfazer dele (spec 2026-12-25-contas-a-receber-design.md, secao 8). A baixa desfeita FICA na
 * tabela, com quem e quando; so deixa de somar.
 */

/**
 * A venda so de servico do Bling, em aberto la, nao tem o que separar: vira Concluida quando tudo foi recebido e volta a Em
 * aberto no desfazer (25/12/2026). Nas outras vendas o recebimento nao muda a situacao.
 */
async function acertarVendaDeServico(tx, pedidoId) {
  if (!pedidoId) return;
  const venda = await tx.pedidoDeVenda.findFirst({
    where: { id: pedidoId, origem: "BLING", statusDaOrigem: { equals: "em aberto", mode: "insensitive" }, status: { in: ["AGUARDANDO_PAGAMENTO", "PAGO"] }, ...ONDE_SO_SERVICO },
    select: { status: true, contasFinanceiras: { where: { origem: "VENDA", status: { not: "CANCELADA" } }, select: { status: true } } },
  });
  if (!venda) return;
  const status = venda.contasFinanceiras.length && venda.contasFinanceiras.every((conta) => conta.status === "QUITADA") ? "PAGO" : "AGUARDANDO_PAGAMENTO";
  if (status !== venda.status) await tx.pedidoDeVenda.update({ where: { id: pedidoId }, data: { status } });
}

/** `valorBaixado` e sempre a soma das baixas vivas, refeita aqui na mesma transacao: nunca "o de antes mais este". */
async function refazerASoma(tx, conta) {
  const { _sum } = await tx.baixaDeConta.aggregate({ where: { contaId: conta.id, desfeitaEm: null }, _sum: { valor: true } });
  const gravada = await gravarComStatus(tx, conta, { valorBaixado: _sum.valor ?? 0 });
  await acertarVendaDeServico(tx, conta.pedidoId);
  return gravada;
}

/** O que ja se sabe estar errado antes de travar conta nenhuma. */
export async function erroDosDados({ contaBancariaId, forma, observacao }) {
  const [longo] = Object.values(errosDeTamanho({ forma, observacao }));
  if (longo || !contaBancariaId) return longo ?? null;
  const conta = await prisma.contaBancaria.findUnique({ where: { id: contaBancariaId }, select: { nome: true, ativa: true } });
  if (!conta) return "Conta bancária não encontrada.";
  return conta.ativa ? null : `A conta bancária ${conta.nome} está desativada.`;
}

/** `valor` ausente = tudo o que falta, medido depois da trava (o lote). */
function baixar(contaId, { valor, data, forma, contaBancariaId, observacao, faltaVista }, quem, hoje) {
  return comContaTravada(contaId, async (tx, conta) => {
    // Depois da trava: e o que separa o recebimento parcial repetido sem querer de dois recebimentos de verdade.
    if (conta.status !== "CANCELADA" && faltaVista != null && centavos(faltaVista) !== centavos(falta(conta))) {
      return { ...recusa(`O valor que falta mudou (era ${emDinheiro(Number(faltaVista))}, agora ${emDinheiro(falta(conta))}).`), mudou: true };
    }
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

/**
 * Recebe uma conta, inteira ou em parte. Sem `forma`, vale a da conta. `faltaVista` (opcional) e o que faltava quando a
 * pessoa olhou: diferente do que falta agora, recusa com `mudou: true`.
 */
export async function receberConta(contaId, dados, quem, { hoje = hojeEmSaoPaulo() } = {}) {
  const erro = await erroDosDados(dados);
  // `valor: null`: so o lote recebe sem dizer quanto; aqui a falta do valor e erro, e nao "tudo".
  return erro ? recusa(erro) : baixar(contaId, { ...dados, valor: dados.valor ?? null }, quem, hoje);
}

export const MAXIMO_DO_LOTE = 200;

/**
 * Recebe o que falta de cada conta, com a mesma data, forma e conta bancaria. Uma transacao por conta: a que falha nao desfaz
 * as outras, e volta em `recusadas` com o motivo. `ok` e falso quando nenhuma foi recebida. `faltaVista` (opcional) e um mapa
 * id -> o que faltava na tela.
 */
export async function receberContas(ids, { data, forma, contaBancariaId, observacao, faltaVista }, quem, { hoje = hojeEmSaoPaulo() } = {}) {
  const unicos = [...new Set(ids)];
  if (unicos.length === 0) return recusa("Escolha ao menos uma conta.");
  if (unicos.length > MAXIMO_DO_LOTE) return recusa(`Receba no máximo ${MAXIMO_DO_LOTE} contas por vez.`);
  const erro = await erroDosDados({ contaBancariaId, forma, observacao });
  if (erro) return recusa(erro);

  const recebidas = [];
  const recusadas = [];
  for (const id of unicos) {
    let resultado;
    try {
      resultado = await baixar(id, { data, forma, contaBancariaId, observacao, faltaVista: faltaVista?.[id] }, quem, hoje);
    } catch (falhou) {
      // O banco caiu no meio: as que ja entraram precisam aparecer como recebidas.
      console.error(`[financeiro] receber a conta ${id}:`, falhou?.message ?? falhou);
      resultado = recusa("Não foi possível receber esta conta. Confira antes de tentar de novo.");
    }
    if (resultado.ok) recebidas.push({ id, valor: resultado.baixa.valor });
    else recusadas.push({ id, erro: resultado.erro, ...(resultado.mudou && { mudou: true }) });
  }
  const total = recebidas.reduce((soma, { valor }) => soma + centavos(valor), 0) / 100;
  if (recebidas.length === 0) return { ...recusa(recusadas[0].erro), recebidas, recusadas, total };
  return { ok: true, recebidas, recusadas, total };
}

/** Por que o recebimento nao pode ser desfeito; null = pode. */
export function erroDoDesfazer(conta, baixa) {
  if (baixa.desfeitaEm) return "Este recebimento já foi desfeito.";
  if (baixa.automatica) return "Baixa automática do Mercado Pago não se desfaz à mão.";
  return conta.status === "CANCELADA" ? "A conta está cancelada." : null;
}

export async function desfazerBaixa(baixaId, quem) {
  const naoAchada = recusa("Recebimento não encontrado.");
  const { contaId } = (await prisma.baixaDeConta.findUnique({ where: { id: baixaId }, select: { contaId: true } })) ?? {};
  if (!contaId) return naoAchada;
  return comContaTravada(contaId, async (tx, conta) => {
    // Relida depois da trava: dois cliques em Desfazer.
    const baixa = await tx.baixaDeConta.findUnique({ where: { id: baixaId } });
    if (!baixa) return naoAchada;
    const erro = erroDoDesfazer(conta, baixa);
    if (erro) return recusa(erro);
    await tx.baixaDeConta.update({ where: { id: baixaId }, data: { desfeitaEm: new Date(), desfeitaPor: quem } });
    return { ok: true, conta: await refazerASoma(tx, conta) };
  });
}
