import { Prisma } from "@/generated/prisma/client";
import { marca } from "@/lib/atividades/regras";
import { prisma } from "@/lib/db";
import { emDinheiro } from "@/lib/dinheiro";
import { sincronizarContasDoPedido } from "@/lib/financeiro/doPedido";
import { lerPedidoDeVenda, transacao } from "@/lib/pedidos/banco";
import {
  combinadoDaVenda,
  combinadoParaGuardar,
  condicaoCombinada,
  impedimentoDeAlterarPagamento,
  linhasDoCombinado,
  linhasDoPagamento,
  pagamentoQueVale,
  parcelasRecebidas,
  totalDoPagamento,
} from "@/lib/pedidos/pagamentoCombinado";
import { impedimentosDeEditar } from "@/lib/pedidos/rascunho/edicao";
import { MAXIMO_DE_PARCELAS } from "@/lib/pedidos/rascunho/regras";
import { dataBR, hojeEmSaoPaulo } from "@/lib/propostas/regras";

/**
 * Mudar o pagamento da venda que ja tem nota (pedido do dono em 27/12/2026: "um botao para alterar isso em pagamentos e um
 * aviso e solicitacao do codigo"). Grava so no Rise (`pagamentoCombinado.js`) e, na MESMA transacao, refaz as contas a
 * receber da venda. O Bling e a nota nao mudam.
 */

/** O codigo que o dono escolheu. E uma pausa contra o clique sem querer, nao uma senha: quem manda e o acesso do login. */
const CODIGO_DA_ALTERACAO = "123";
export const codigoConfere = (codigo) => String(codigo ?? "").trim() === CODIGO_DA_ALTERACAO;
export const CODIGO_ERRADO = "Código incorreto.";

const CONTAS = { where: { origem: "VENDA" }, orderBy: { numero: "asc" }, include: { baixas: { where: { desfeitaEm: null }, select: { id: true } } } };
const PARA_ALTERAR = { id: true, canal: true, origem: true, status: true, statusDoEnvio: true, nf: true, total: true, pagamento: true, extrasDoRise: true, contasFinanceiras: CONTAS };

/** O retrato de uma conta sem recebimento, para o Desfazer devolve-la ao que era. */
const retratoDaConta = (conta) => ({
  id: conta.id,
  status: conta.status,
  valor: Number(conta.valor),
  valorDaVenda: conta.valorDaVenda === null ? null : Number(conta.valorDaVenda),
  vencimento: conta.vencimento.toISOString(),
  vencimentoOriginal: conta.vencimentoOriginal.toISOString(),
  forma: conta.forma,
  parcelas: conta.parcelas,
  aviso: conta.aviso ?? null,
  editadaAMao: conta.editadaAMao,
  canceladaAMao: conta.canceladaAMao,
});

const objeto = (valor) => (valor && typeof valor === "object" && !Array.isArray(valor) ? valor : {});

/** O que veio da tela ou do MCP, no formato das regras; devolve a frase quando nao serve. */
function conferirEscolha(dados) {
  const texto = (valor, maximo) => (typeof valor === "string" ? valor.trim().slice(0, maximo) || null : null);
  const manuais = Array.isArray(dados?.parcelasManuais) ? dados.parcelasManuais : null;
  const parcelas = Number(dados?.parcelas ?? 1);
  const percentual = Number(dados?.entradaPercentual ?? 0);
  const valor = Number(dados?.entradaValor ?? 0);
  if (!manuais && (!Number.isInteger(parcelas) || parcelas < 1 || parcelas > MAXIMO_DE_PARCELAS)) return { erro: `As parcelas vão de 1 a ${MAXIMO_DE_PARCELAS}.` };
  if (!(percentual >= 0 && percentual <= 100)) return { erro: "A entrada vai de 0 a 100%." };
  if (!(valor >= 0)) return { erro: "Valor da entrada inválido." };
  return {
    escolha: {
      formaPagamento: texto(dados?.formaPagamento, 60),
      condicaoNome: manuais ? null : texto(dados?.condicaoNome, 120),
      parcelas,
      entradaTipo: dados?.entradaTipo === "VALOR" ? "VALOR" : "PERCENTUAL",
      entradaPercentual: percentual,
      entradaValor: valor,
      parcelasManuais: manuais,
    },
    mesmasParcelas: dados?.mesmasParcelas === true && !manuais,
  };
}

function preparar(pedido, { escolha, mesmasParcelas }, { itens, hoje }) {
  const trava = impedimentoDeAlterarPagamento(pedido, impedimentosDeEditar(pedido));
  if (trava) return { linhas: null, erro: trava };
  const atuais = linhasDoPagamento(pagamentoQueVale(pedido));
  // So a forma mudou: refazer pela condicao contaria os prazos a partir de hoje e mexeria nas datas.
  if (mesmasParcelas && atuais.length) return { linhas: atuais, erro: null };
  return linhasDoCombinado(escolha, { total: totalDoPagamento(pedido), hoje, itens, atuais, recebidas: parcelasRecebidas(pedido.contasFinanceiras) });
}

const itensDaVenda = async (id) => (await lerPedidoDeVenda(id))?.itens ?? [];

/** A previa do MCP: as parcelas de agora e as que ficariam, sem gravar nada. */
export async function previaDoPagamento(id, dados, { hoje = hojeEmSaoPaulo() } = {}) {
  const pedido = await prisma.pedidoDeVenda.findUnique({ where: { id: String(id ?? "") }, select: PARA_ALTERAR });
  if (!pedido) return { ok: false, erro: "Venda não encontrada." };
  const conferida = conferirEscolha(dados);
  if (conferida.erro) return { ok: false, erro: conferida.erro };
  const feito = preparar(pedido, conferida, { itens: await itensDaVenda(pedido.id), hoje });
  return feito.erro ? { ok: false, erro: feito.erro } : { ok: true, antes: linhasDoPagamento(pagamentoQueVale(pedido)), depois: feito.linhas };
}

/** @returns {Promise<{ ok: true, em: string } | { ok: false, erro: string }>} `em` identifica esta alteracao para o Desfazer. */
export async function salvarPagamentoCombinado(id, dados, { quem = null, hoje = hojeEmSaoPaulo() } = {}) {
  if (!codigoConfere(dados?.codigo)) return { ok: false, erro: CODIGO_ERRADO };
  const conferida = conferirEscolha(dados);
  if (conferida.erro) return { ok: false, erro: conferida.erro };
  const chave = String(id ?? "");
  const itens = await itensDaVenda(chave);
  return transacao(async (tx) => {
    const pedido = await tx.pedidoDeVenda.findUnique({ where: { id: chave }, select: PARA_ALTERAR });
    if (!pedido) return { ok: false, erro: "Venda não encontrada." };
    const feito = preparar(pedido, conferida, { itens, hoje });
    if (feito.erro) return { ok: false, erro: feito.erro };

    const semBaixa = pedido.contasFinanceiras.filter((conta) => conta.baixas.length === 0);
    const { antes: _deAntes, ...combinadoDeAntes } = combinadoDaVenda(pedido) ?? {};
    const em = new Date().toISOString();
    const combinado = {
      ...combinadoParaGuardar(conferida.escolha, feito.linhas, { em, por: quem }),
      antes: { combinado: combinadoDeAntes.linhas ? combinadoDeAntes : null, contas: semBaixa.map(retratoDaConta) },
    };
    await tx.pedidoDeVenda.update({ where: { id: pedido.id }, data: { extrasDoRise: { ...objeto(pedido.extrasDoRise), pagamentoCombinado: combinado } } });
    // A conta editada ou cancelada a mao nao acompanharia a venda: quem mudou o pagamento quer que todas acompanhem.
    await tx.contaFinanceira.updateMany({ where: { id: { in: semBaixa.map((conta) => conta.id) } }, data: { editadaAMao: false, canceladaAMao: false } });
    await sincronizarContasDoPedido(pedido.id, tx);
    return { ok: true, em };
  });
}

/** Devolve o pagamento e as contas ao que eram antes da ultima alteracao. `em` (o da resposta do salvar) recusa a de outra pessoa. */
export async function desfazerPagamentoCombinado(id, { em = null } = {}) {
  return transacao(async (tx) => {
    const pedido = await tx.pedidoDeVenda.findUnique({ where: { id: String(id ?? "") }, select: PARA_ALTERAR });
    const combinado = combinadoDaVenda(pedido);
    if (!combinado?.antes) return { ok: false, erro: "Não há alteração de pagamento para desfazer." };
    if (em && combinado.em !== em) return { ok: false, erro: "O pagamento desta venda já foi alterado de novo." };
    const retratos = new Map((combinado.antes.contas ?? []).map((conta) => [conta.id, conta]));
    const naoTinhaBaixa = (conta) => retratos.has(conta.id) || conta.criadoEm.toISOString() >= combinado.em;
    if (pedido.contasFinanceiras.some((conta) => conta.baixas.length > 0 && naoTinhaBaixa(conta))) {
      return { ok: false, erro: "Uma parcela foi recebida depois da alteração: desfaça o recebimento antes." };
    }
    const extras = { ...objeto(pedido.extrasDoRise) };
    if (combinado.antes.combinado) extras.pagamentoCombinado = combinado.antes.combinado;
    else delete extras.pagamentoCombinado;
    await tx.pedidoDeVenda.update({ where: { id: pedido.id }, data: { extrasDoRise: extras } });
    for (const conta of pedido.contasFinanceiras.filter((c) => c.baixas.length === 0)) {
      const { id: contaId, vencimento, vencimentoOriginal, aviso, ...resto } = retratos.get(conta.id) ?? {};
      // Sem retrato, a conta nasceu da alteracao: sai com ela.
      const data = contaId
        ? { ...resto, vencimento: new Date(vencimento), vencimentoOriginal: new Date(vencimentoOriginal), aviso: aviso ?? Prisma.DbNull }
        : { status: "CANCELADA", aviso: Prisma.DbNull };
      await tx.contaFinanceira.update({ where: { id: conta.id }, data });
    }
    await sincronizarContasDoPedido(pedido.id, tx);
    return { ok: true };
  });
}

async function resumoDoPagamento(id) {
  const venda = await prisma.pedidoDeVenda.findUnique({ where: { id }, select: { id: true, numeroDaVenda: true, origem: true, total: true, pagamento: true, extrasDoRise: true } });
  if (!venda) return null;
  const parcelas = pagamentoQueVale(venda) ?? [];
  return {
    id: venda.id,
    codigo: String(venda.numeroDaVenda),
    pagamento: { condicao: condicaoCombinada(venda) ?? parcelas[0]?.observacao ?? null, forma: parcelas[0]?.forma ?? null, parcelas: parcelas.map((parcela) => `${dataBR(parcela.vencimento)} ${emDinheiro(Number(parcela.valor))}`) },
  };
}

/** A linha do registro de atividades, igual na tela e no MCP: o pagamento antes e depois. */
export const descritorDoPagamento = (id) => ({
  ler: () => (id ? resumoDoPagamento(id) : null),
  linha: async (_resultado, antes) => {
    const venda = (id && (await resumoDoPagamento(id))) || antes;
    if (!venda) return { resumo: "Pagamento: venda não encontrada" };
    return {
      alvo: { tipo: "pedidoDeVenda", id: venda.id, codigo: venda.codigo },
      relacionados: [marca("pedidoDeVenda", venda.codigo)].filter(Boolean),
      resumo: `Venda ${venda.codigo}: ${venda.pagamento.condicao ?? "pagamento"}, ${venda.pagamento.parcelas.join("; ")}`,
      antes: { pagamento: antes?.pagamento ?? null },
      depois: { pagamento: venda.pagamento },
    };
  },
});
