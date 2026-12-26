import { NOTA_AUTORIZADA } from "@/lib/conferencia/passos";
import { prisma } from "@/lib/db";
import { IMPOSTO_PADRAO } from "@/lib/margem";
import { valorDaNotaDeVenda } from "@/lib/pedidos/notaDeRetornoRegras";
import { hojeEmSaoPaulo } from "@/lib/propostas/regras";

import { centavos, diaDe } from "../regras.js";
import { calcularImposto, descricaoDoImposto, mesValido, somarMeses, vencimentoDoImposto } from "./impostoRegras.js";
import { numeroDaContaAPagar } from "./regras.js";

/**
 * O imposto do mes (pedido do dono em 26/12/2026): as notas de venda AUTORIZADAS emitidas no mes menos as notas de retorno
 * emitidas no mes, vezes a aliquota. A devolucao abate a receita do mes em que a nota de RETORNO saiu, mesmo com a venda de
 * outro mes (Resolucao CGSN 140/2018, art. 17). So le; quem cria a conta e a janela Nova conta.
 */
export async function impostoDoMes({ mes, aliquota = IMPOSTO_PADRAO } = {}) {
  if (!mesValido(mes)) return { ok: false, erro: "Mês inválido: use AAAA-MM." };
  const seguinte = somarMeses(mes, 1);
  // `emitidaEm` mora no JSON da nota, em UTC: a consulta pega um dia a mais de cada lado e o dia de Sao Paulo decide.
  const candidatas = await prisma.$queryRaw`
    SELECT "id" FROM "PedidoDeVenda"
    WHERE "nf"->>'emitidaEm' >= ${`${mes}-01`} AND "nf"->>'emitidaEm' < ${`${seguinte}-02`}
      AND lower("nf"->>'status') = ANY(${[...NOTA_AUTORIZADA]})`;
  const [pedidos, notasDeRetorno, conta] = await Promise.all([
    prisma.pedidoDeVenda.findMany({ where: { id: { in: candidatas.map(({ id }) => id) } }, select: { nf: true, total: true, itens: { select: { total: true, custoOrigem: true } } } }),
    prisma.notaDeRetorno.findMany({
      where: { emitidaEm: { gte: new Date(`${mes}-01T00:00:00Z`), lt: new Date(`${seguinte}-01T00:00:00Z`) } },
      orderBy: { emitidaEm: "asc" },
      select: { numero: true, emitidaEm: true, valor: true, pedido: { select: { id: true, numeroDaVenda: true, numero: true, nf: true } } },
    }),
    prisma.contaAPagar.findFirst({ where: { descricao: descricaoDoImposto(mes), status: { not: "CANCELADA" } }, orderBy: { numero: "desc" }, select: { numero: true } }),
  ]);
  const doMes = pedidos.filter(({ nf }) => hojeEmSaoPaulo(new Date(nf.emitidaEm)).startsWith(mes));
  const vendas = doMes.reduce((soma, pedido) => soma + centavos(valorDaNotaDeVenda(pedido)), 0) / 100;
  // Nota de venda cancelada depois ja saiu da soma das vendas: o retorno dela abateria duas vezes.
  const retornos = notasDeRetorno
    .filter(({ pedido }) => NOTA_AUTORIZADA.has(String(pedido.nf?.status ?? "").toLowerCase()))
    .map(({ numero, emitidaEm, valor, pedido }) => ({ pedidoId: pedido.id, venda: pedido.numeroDaVenda ?? pedido.numero, numero, data: diaDe(emitidaEm), valor: Number(valor) }));
  const totalDosRetornos = retornos.reduce((soma, { valor }) => soma + centavos(valor), 0) / 100;
  return {
    ok: true,
    mes,
    aliquota,
    quantasVendas: doMes.length,
    // O canal nem sempre diz o total da nota: nestas valeu o total da venda.
    peloTotalDaVenda: doMes.filter(({ nf }) => !(nf.valor > 0)).length,
    vendas,
    retornos,
    totalDosRetornos,
    ...calcularImposto({ vendas, retornos: totalDosRetornos, aliquota }),
    descricao: descricaoDoImposto(mes),
    vencimento: vencimentoDoImposto(mes),
    contaJaCriada: conta ? numeroDaContaAPagar(conta.numero) : null,
  };
}
