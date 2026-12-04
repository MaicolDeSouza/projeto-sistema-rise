import { prisma } from "@/lib/db";
import { ehKit, propagarLocalizacaoDaPeca, recalcularKitsDaPeca } from "@/lib/composicaoBanco";
import { acompanharPrecoDeTabela } from "@/lib/promocoes/precoDuranteAPromocao";
import { MAXIMO_ESTOQUE, MOTIVOS, MOTIVOS_DO_SISTEMA, novoSaldo, tipoValido } from "@/lib/estoque";

/**
 * A logica de banco da edicao rapida da lista de Produtos (pedido do dono em
 * 30/09/2026). Fica aqui, e nao dentro das Server Actions, porque `revalidatePath`
 * so existe dentro do Next: o teste (scripts/teste-estoque.js) chama estas funcoes
 * direto, e as acoes so acrescentam a revalidacao da tela.
 *
 * SO NO BANCO LOCAL. Nada disto chega ao Bling nem aos canais: a escrita neles esta
 * desligada, e o Mercado Livre e a Loja Integrada leem estoque e preco pelo Bling.
 */

const MAXIMO_LOCALIZACAO = 40;
const MAXIMO_OBSERVACAO = 200;
const MAXIMO_PRECO = 9_999_999.99;

function falha(erro) {
  if (erro?.code === "P2025") {
    return { ok: false, erro: "Produto não encontrado. Ele pode ter sido excluído." };
  }
  console.error("[edicao rapida]", erro);
  return { ok: false, erro: "Não foi possível salvar. Tente de novo." };
}

/**
 * Texto vazio limpa a localizacao. KIT nao se edita aqui: a localizacao dele e automatica, a das pecas (pedido do
 * dono em 10/10/2026). E a peca que muda de lugar leva junto os kits que a usam, na mesma transacao.
 */
export async function gravarLocalizacao(id, texto) {
  const valor = String(texto ?? "").trim();
  if (valor.length > MAXIMO_LOCALIZACAO) {
    return { ok: false, erro: `Use até ${MAXIMO_LOCALIZACAO} caracteres.` };
  }

  try {
    if (await ehKit(id)) {
      return { ok: false, erro: "A localização de um kit vem das peças dele. Mude a localização da peça." };
    }
    await prisma.$transaction(async (tx) => {
      await tx.produto.update({ where: { id }, data: { localizacao: valor || null } });
      await propagarLocalizacaoDaPeca(id, tx);
    });
    return { ok: true };
  } catch (erro) {
    return falha(erro);
  }
}

/**
 * O preco de venda e UM SO por produto: os conectores leem `Produto.precoVenda`, nao
 * ha preco por canal no banco. Vazio nao limpa aqui (o cadastro completo faz isso).
 */
export async function gravarPrecoVenda(id, valor) {
  const numero = Number(String(valor ?? "").trim().replace(",", "."));
  if (!Number.isFinite(numero) || numero <= 0) {
    return { ok: false, erro: "Informe o preço de venda." };
  }
  if (numero > MAXIMO_PRECO) {
    return { ok: false, erro: "Preço acima do limite permitido." };
  }

  try {
    // Na mesma transacao: durante uma promocao da Loja e balcao, a devolucao tem de mandar o preco novo (`precoAntes.bling`).
    await prisma.$transaction(async (tx) => {
      await tx.produto.update({ where: { id }, data: { precoVenda: numero.toFixed(2) } });
      await acompanharPrecoDeTabela(tx, id, numero);
    });
    return { ok: true };
  } catch (erro) {
    return falha(erro);
  }
}

/**
 * Entrada, saida ou balanco, gravando o movimento junto.
 *
 * A linha do produto e TRAVADA (`FOR UPDATE`) antes de ler o saldo: dois ajustes ao
 * mesmo tempo (duas abas, dois cliques) leriam o mesmo saldo e o segundo apagaria o
 * primeiro. Numa transacao so, o saldo novo e o movimento nascem juntos ou nao nascem.
 *
 * @param {string} id
 * @param {{tipo: string, quantidade: number|string, motivo?: string, observacao?: string}} dados
 */
export async function gravarAjusteDeEstoque(id, dados = {}) {
  try {
    const resultado = await prisma.$transaction((tx) => ajustarEstoqueNaTransacao(tx, id, dados));
    if (!resultado.ok) return resultado;
    return { ok: true, saldoAnterior: resultado.saldoAnterior, saldoNovo: resultado.saldoNovo };
  } catch (erro) {
    return falha(erro);
  }
}

/**
 * O mesmo ajuste DENTRO de uma transacao de quem chama (o lancamento do pedido de compra trava o item do pedido e
 * grava o movimento na mesma transacao: um lancamento sem movimento, ou o contrario, nunca existe). Devolve tambem o
 * id do movimento criado. As validacoes e as mensagens sao as de `gravarAjusteDeEstoque`.
 *
 * @returns {Promise<{ok: true, saldoAnterior: number, saldoNovo: number, movimentoId: string} | {ok: false, erro: string}>}
 */
export async function ajustarEstoqueNaTransacao(tx, id, dados = {}) {
  const { tipo, quantidade, motivo, observacao } = dados;

  if (!tipoValido(tipo)) return { ok: false, erro: "Escolha entrada, saída ou balanço." };

  const numero = Number(quantidade);
  if (quantidade === "" || quantidade === null || !Number.isInteger(numero) || numero < 0) {
    return { ok: false, erro: "Informe a quantidade, em número inteiro." };
  }
  if (numero > MAXIMO_ESTOQUE) {
    return { ok: false, erro: `Quantidade acima do limite de ${MAXIMO_ESTOQUE}.` };
  }
  if (tipo !== "BALANCO" && numero === 0) {
    return { ok: false, erro: "A quantidade precisa ser maior que zero." };
  }

  const motivoLimpo = String(motivo ?? "").trim();
  // A baixa automatica de insumo usa motivos proprios ("Consumo"), que o popup nao oferece e a mao ninguem grava.
  const motivosAceitos = dados.doSistema === true ? (MOTIVOS_DO_SISTEMA[tipo] ?? []) : MOTIVOS[tipo];
  if (motivoLimpo && !motivosAceitos.includes(motivoLimpo)) {
    return { ok: false, erro: "Motivo inválido para esta operação." };
  }
  const observacaoLimpa = String(observacao ?? "").trim();
  if (observacaoLimpa.length > MAXIMO_OBSERVACAO) {
    return { ok: false, erro: `A observação aceita até ${MAXIMO_OBSERVACAO} caracteres.` };
  }

  const linhas = await tx.$queryRaw`SELECT "estoque", "tipo"::text AS "tipo", "pecasProprias", "insumo" FROM "Produto" WHERE "id" = ${id} FOR UPDATE`;
  if (linhas.length === 0) {
    return { ok: false, erro: "Produto não encontrado. Ele pode ter sido excluído." };
  }
  // Kit: o estoque e calculado pelas pecas (decisao do dono em 07/10/2026). Um ajuste aqui seria
  // apagado no proximo recalculo, e no Bling o kit nem recebe lancamento.
  if (linhas[0].tipo === "COMPOSICAO") {
    return { ok: false, erro: "O estoque de um kit é calculado pelas peças. Ajuste o estoque das peças." };
  }

  // Peca propria (26/10/2026): a entrada do produto montado so vem da ordem de producao concluida; saida e balanco
  // continuam (venda fora dos canais, contagem).
  if (linhas[0].pecasProprias && tipo === "ENTRADA" && !dados.ordemDeProducao) {
    return { ok: false, erro: "A entrada deste produto vem da ordem de produção." };
  }

  const anterior = linhas[0].estoque;
  const novo = novoSaldo(tipo, anterior, numero);
  if (novo < 0) {
    return { ok: false, erro: `A saída (${numero}) é maior que o saldo (${anterior}).` };
  }
  if (novo > MAXIMO_ESTOQUE) {
    return { ok: false, erro: `O saldo passaria do limite de ${MAXIMO_ESTOQUE}.` };
  }

  await tx.produto.update({ where: { id }, data: { estoque: novo } });
  const movimento = await tx.movimentoEstoque.create({
    data: {
      produtoId: id,
      tipo,
      quantidade: numero,
      saldoAnterior: anterior,
      saldoNovo: novo,
      motivo: motivoLimpo || null,
      observacao: observacaoLimpa || null,
      // Insumo so existe no Rise: o movimento ja nasce "tratado", para o envio de ajustes ao Bling nunca o pegar.
      ...(linhas[0].insumo ? { enviadoAoBlingEm: new Date() } : {}),
    },
    select: { id: true },
  });
  // Os kits que usam esta peca mudam junto, na mesma transacao: uma queda no meio nao deixa a
  // peca com um saldo e o kit com outro.
  await recalcularKitsDaPeca(id, tx);

  return { ok: true, saldoAnterior: anterior, saldoNovo: novo, movimentoId: movimento.id };
}
