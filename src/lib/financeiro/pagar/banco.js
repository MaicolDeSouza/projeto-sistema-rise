import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import { emDinheiro } from "@/lib/dinheiro";
import { colunaDate, recusa } from "@/lib/financeiro/banco";
import { anexoParaTela, centavos, diaDe, erroDoValor, errosDeTamanho, parcelasManuais } from "@/lib/financeiro/regras";
import { texto } from "@/lib/pedidos/normalizado";
import { hojeEmSaoPaulo, somarDias } from "@/lib/propostas/regras";
import { escaparLike } from "@/lib/texto";

import { contaSemPagamento, sincronizarContasDoPedidoDeCompra } from "./doPedidoDeCompra.js";
import { sincronizarContaDoSite, sincronizarSitesDepois } from "./doSite.js";
import { rodarContasFixas } from "./modelos.js";
import { ID_DA_CONFIG, listarCartoes } from "./cartoes.js";
import { comprasDaFatura } from "./comprasDaFatura.js";
import { DENTRO_DA_FATURA, entrarNaFaturaDoMes, porNaFatura, refazerFatura, travarCartao } from "./fatura.js";
import { porQueNaoSaiDaFatura } from "./faturaRegras.js";
import { ORIGENS_DA_LISTA } from "./lista.js";
import {
  alertaDoPedidoQueMudou,
  contaAPagarParaTela,
  erroDaReabertura,
  faltaAPagar,
  pagamentoAPagarParaTela,
  porQueACategoriaNaoDesativa,
  pagaPelaFatura,
  porQueOValorNaoMuda,
  situacaoDaContaAPagar,
  statusPeloPago,
  totaisDoTopoAPagar,
  validarContaManual,
} from "./regras.js";

/**
 * As contas a pagar no banco (spec 2026-12-25-contas-a-pagar-design.md, secoes 5, 8 e 9): ler, criar a mao, editar,
 * cancelar, categorias e a configuracao. O pagamento mora em `pagamento.js`; a conta que nasce do pedido, em
 * `doPedidoDeCompra.js`.
 *
 * Quem grava devolve `{ ok: true, ... }` ou `{ ok: false, erro }`, e a tela, as acoes e o MCP chamam estas mesmas funcoes.
 */

/** O que toda linha de conta mostra alem dela mesma. */
const INCLUDE_DA_CONTA = Object.freeze({
  categoria: { select: { nome: true } },
  pedidoDeCompra: { select: { id: true, numero: true } },
  cartao: { select: { nome: true } },
  fatura: { select: { id: true, numero: true } },
  _count: { select: { anexos: true, contasDaFatura: { where: DENTRO_DA_FATURA } } },
});

/** Fechada quando nao ha o que pagar: nela o alerta nao diria nada. */
const aindaSePaga = ({ status, falta }) => (status === "ABERTA" || status === "PARCIAL") && falta > 0;

/**
 * Poe `alertaDoPedido` em cada conta (a de `contaAPagarParaTela`, lida com o pedido): a frase, quando OUTRA conta do mesmo
 * pedido ja foi paga e ele mudou depois (R34). A paga nao muda de valor, entao a diferenca so aparece aqui; null = nada.
 */
export async function comAlertaDoPedido(contas) {
  const pedidos = [...new Set(contas.filter((conta) => conta.pedido && aindaSePaga(conta)).map((conta) => conta.pedido.id))];
  const pagas = pedidos.length
    ? await prisma.contaAPagar.findMany({
        where: { pedidoDeCompraId: { in: pedidos }, status: { not: "CANCELADA" }, valorPago: { gt: 0 }, aviso: { path: ["tipo"], equals: "pedidoMudou" } },
        orderBy: { numero: "asc" },
        select: { id: true, numero: true, pedidoDeCompraId: true },
      })
    : [];
  return contas.map((conta) => {
    const outras = aindaSePaga(conta) ? pagas.filter((paga) => paga.pedidoDeCompraId === conta.pedido?.id && paga.id !== conta.id) : [];
    return { ...conta, alertaDoPedido: outras.length ? alertaDoPedidoQueMudou(conta.pedido.numero, outras.map(({ numero }) => numero)) : null };
  });
}

/**
 * A conta como a tela a le, DEPOIS de gravada: dentro da transacao as relacoes seriam lidas ao mesmo tempo na mesma
 * conexao, o que o driver do Postgres nao aceita bem.
 */
export async function contaGravada(id, hoje) {
  const gravada = await prisma.contaAPagar.findUniqueOrThrow({ where: { id }, include: INCLUDE_DA_CONTA });
  const [conta] = await comAlertaDoPedido([contaAPagarParaTela(gravada, hoje)]);
  return conta;
}

async function travar(tx, contaId, corpo, antes) {
  // O cartao antes da conta, como em `fatura.js`.
  if (antes?.cartaoId) await travarCartao(tx, antes.cartaoId);
  await tx.$queryRaw`SELECT id FROM "ContaAPagar" WHERE id = ${contaId} FOR UPDATE`;
  const conta = await tx.contaAPagar.findUnique({ where: { id: contaId } });
  if (!conta) return recusa("Conta não encontrada.");
  // Entrou num cartao (ou trocou) enquanto esperava: o cartao certo nao esta travado.
  if (conta.cartaoId && conta.cartaoId !== antes?.cartaoId) return recusa("A conta mudou agora mesmo. Tente de novo.");
  return corpo(tx, conta);
}

/**
 * Roda `corpo(tx, conta)` com a conta travada. A leitura vem DEPOIS da trava: no clique duplo, o segundo espera o
 * primeiro e decide pelo que ele deixou.
 */
export async function comContaAPagarTravada(contaId, corpo) {
  const antes = await prisma.contaAPagar.findUnique({ where: { id: contaId }, select: { cartaoId: true } });
  return prisma.$transaction((tx) => travar(tx, contaId, corpo, antes));
}

const NASCEM_DO_PEDIDO = new Set(["COMPRA", "SITE"]);

/**
 * O mesmo, para quem pode chamar a sincronizacao do pedido: trava o pedido ANTES da conta, como ela faz. Na ordem
 * contraria, um Salvar do pedido no mesmo instante travaria os dois para sempre.
 */
export async function comPedidoEContaTravados(contaId, corpo) {
  const antes = await prisma.contaAPagar.findUnique({ where: { id: contaId }, select: { origem: true, pedidoDeCompraId: true, cartaoId: true } });
  return prisma.$transaction(async (tx) => {
    if (NASCEM_DO_PEDIDO.has(antes?.origem) && antes.pedidoDeCompraId) {
      await tx.$queryRaw`SELECT id FROM "PedidoDeCompra" WHERE id = ${antes.pedidoDeCompraId} FOR UPDATE`;
    }
    return travar(tx, contaId, corpo, antes);
  });
}

/** So a conta que nasceu do pedido o acompanha: a digitada e do dono, mesmo ligada a ele. */
const acompanha = (conta) => conta.origem === "COMPRA" && Boolean(conta.pedidoDeCompraId);

export async function acompanharOPedido(tx, conta) {
  if (acompanha(conta)) await sincronizarContasDoPedidoDeCompra(conta.pedidoDeCompraId, tx);
  else if (conta.origem === "SITE" && conta.pedidoDeCompraId) await sincronizarContaDoSite(conta.pedidoDeCompraId, tx);
}

// Dentro da fatura quem decide o status e ela.
const statusCom = (conta, dados) => (conta.status === "NA_FATURA" || pagaPelaFatura(conta) ? conta.status : statusPeloPago({ ...conta, ...dados }));

/** Regrava a conta travada com o status do que ja foi pago nela. */
export async function gravarComStatus(tx, conta, dados) {
  const status = statusCom(conta, dados);
  const quitadaEm = status === "QUITADA" ? conta.quitadaEm ?? new Date() : null;
  // Desfeito o ultimo pagamento de uma encerrada: nao ha mais o que pedir de volta.
  const semAviso = status === "CANCELADA" ? { aviso: Prisma.DbNull } : {};
  await tx.contaAPagar.update({ where: { id: conta.id }, data: { ...dados, ...semAviso, status, quitadaEm } });
}

// ---- Listar ----

const ABERTAS = { status: { in: ["ABERTA", "PARCIAL"] } };

/** Na conta paga, so estes avisos ainda pedem algo de alguem: a diferenca deles nao esta em nenhum total. */
const AVISOS_QUE_FICAM_NA_PAGA = ["pedidoMudou", "pedirDevolucao", "parcelaSobrou", "faturaVazia", "faturaPagaAMais", "conferirReembolso"];

/**
 * A conta que pede atencao: em aberto, com qualquer aviso; paga, so com os de cima (R35). O "dolar estimado" de um pedido ja
 * pago nao tem mais o que resolver, e prenderia a contagem para sempre.
 */
const PEDEM_ATENCAO = {
  OR: [
    { status: { notIn: ["CANCELADA", "QUITADA"] }, aviso: { not: Prisma.DbNull } },
    { status: "QUITADA", OR: AVISOS_QUE_FICAM_NA_PAGA.map((tipo) => ({ aviso: { path: ["tipo"], equals: tipo } })) },
  ],
};

/** Os pagamentos vivos do mes de `hoje`, pelo dia em que o dinheiro saiu: o "Pago no mes" do topo e a lista que ele abre. */
function pagoNoMesDe(hoje) {
  const [ano, mes] = hoje.split("-").map(Number);
  return { desfeitoEm: null, data: { gte: new Date(Date.UTC(ano, mes - 1, 1)), lt: new Date(Date.UTC(ano, mes, 1)) } };
}

/** Cada situacao do filtro em SQL. A coluna Situacao sai de `situacaoDaContaAPagar`: mudar uma pede mudar a outra (ha teste). */
const FILTRO_DA_SITUACAO = {
  abertas: () => ABERTAS,
  atrasadas: (hoje) => ({ ...ABERTAS, vencimento: { lt: colunaDate(hoje) } }),
  hoje: (hoje) => ({ ...ABERTAS, vencimento: colunaDate(hoje) }),
  // Comeca amanha, como no topo: o de hoje ja tem o numero dele.
  seteDias: (hoje) => ({ ...ABERTAS, vencimento: { gt: colunaDate(hoje), lte: colunaDate(somarDias(hoje, 7)) } }),
  // Inclusive a vencida e a de hoje: a coluna mostra o que vence, o filtro mostra o que falta confirmar.
  aConfirmar: () => ({ ...ABERTAS, valorAConfirmar: true }),
  pedemAtencao: () => PEDEM_ATENCAO,
  // A parcial tambem: o dinheiro dela saiu no mes.
  pagasNoMes: (hoje) => ({ pagamentos: { some: pagoNoMesDe(hoje) } }),
  pagas: () => ({ status: "QUITADA" }),
  naFatura: () => ({ status: "NA_FATURA" }),
  canceladas: () => ({ status: "CANCELADA" }),
  todas: () => ({}),
};

// As chaves chegam da URL: sem o `hasOwn`, "constructor" acharia o que todo objeto herda.
const daTabela = (tabela, chave, padrao) => (Object.hasOwn(tabela, chave ?? "") ? tabela[chave] : padrao);

const daOrigem = (origem) => {
  const { origens } = daTabela(ORIGENS_DA_LISTA, origem, ORIGENS_DA_LISTA.todas);
  return origens ? { origem: { in: origens } } : {};
};

/** O codigo escrito na busca ("CP-0012", "cp 12", "PC-73") aponta UMA conta ou UM pedido; null = busca por texto. */
function codigoDaBusca(busca) {
  const [, letras, numero] = /^(cp|pc)[\s-]*(\d{1,9})$/i.exec(busca) ?? [];
  if (!letras) return null;
  return letras.toLowerCase() === "pc" ? { pedidoDeCompra: { numero: Number(numero) } } : { numero: Number(numero) };
}

function buscaPorTexto(busca) {
  const contem = { contains: escaparLike(busca), mode: "insensitive" };
  const ou = [{ nomeDoCredor: contem }, { descricao: contem }, { documento: contem }];
  // Ate 9 digitos: o numero de uma compra do ML (16) nao cabe na coluna inteira.
  if (/^\d{1,9}$/.test(busca)) ou.push({ numero: Number(busca) });
  return { OR: ou };
}

function filtroDasContas({ origem, situacao, busca, de, ate, categoriaId, fornecedorId, pedidoDeCompraId }, hoje) {
  const digitado = String(busca ?? "").trim();
  const base = { ...(fornecedorId && { fornecedorId }), ...(pedidoDeCompraId && { pedidoDeCompraId }) };
  // Quem digita o codigo quer aquela conta, mesmo paga ou de outra origem: a tela abre em "Em aberto", e ela pareceria
  // nao existir. O mesmo do receber.
  const codigo = codigoDaBusca(digitado);
  if (codigo) return { ...base, ...codigo };

  const [desde, fim] = [diaDe(de), diaDe(ate)];
  return {
    ...base,
    ...(categoriaId && { categoriaId }),
    AND: [
      daTabela(FILTRO_DA_SITUACAO, situacao, FILTRO_DA_SITUACAO.abertas)(hoje),
      daOrigem(origem),
      desde || fim ? { vencimento: { ...(desde && { gte: colunaDate(desde) }), ...(fim && { lte: colunaDate(fim) }) } } : {},
      digitado ? buscaPorTexto(digitado) : {},
    ],
  };
}

const ORDEM_NO_BANCO = {
  vencimento: (sentido) => ({ vencimento: sentido }),
  credor: (sentido) => ({ nomeDoCredor: sentido }),
  descricao: (sentido) => ({ descricao: { sort: sentido, nulls: "last" } }),
  categoria: (sentido) => ({ categoria: { nome: sentido } }),
  parcela: (sentido) => ({ parcela: sentido }),
  valor: (sentido) => ({ valor: sentido }),
};

// O que pede acao primeiro.
const URGENCIA = ["ATRASADA", "VENCE_HOJE", "A_CONFIRMAR", "PARCIAL", "A_VENCER", "NA_FATURA", "PAGA", "CANCELADA"];

/** As ordens que nao sao uma coluna, em memoria sobre os ids: o SQL cru repetiria o filtro e a regra numa segunda versao. */
const ORDEM_EM_MEMORIA = {
  falta: (conta) => centavos(faltaAPagar(conta)),
  situacao: (conta, hoje) => URGENCIA.indexOf(situacaoDaContaAPagar(conta, hoje).chave),
};
const CAMPOS_DA_ORDEM = { id: true, numero: true, status: true, valor: true, valorPago: true, vencimento: true, valorAConfirmar: true, aviso: true };

/**
 * Uma pagina da lista. O numero desempata sempre: sem ele, duas contas iguais trocariam de pagina entre um clique e outro.
 *
 * @returns {Promise<{ contas: object[], total: number }>}
 */
export async function listarContasAPagar({ ordenar, direcao, pagina = 1, porPagina = 25, ...filtro } = {}, { hoje = hojeEmSaoPaulo() } = {}) {
  const where = filtroDasContas(filtro, hoje);
  const sentido = direcao === "desc" ? "desc" : "asc";
  const take = Math.max(1, Number(porPagina) || 25);
  const skip = (Math.max(1, Number(pagina) || 1) - 1) * take;

  const chaveDe = daTabela(ORDEM_EM_MEMORIA, ordenar, null);
  if (chaveDe) {
    const todas = await prisma.contaAPagar.findMany({ where, select: CAMPOS_DA_ORDEM });
    const sinal = sentido === "desc" ? -1 : 1;
    const ids = todas
      .map((conta) => ({ id: conta.id, numero: conta.numero, chave: chaveDe(conta, hoje) }))
      .sort((a, b) => sinal * (a.chave - b.chave) || a.numero - b.numero)
      .slice(skip, skip + take)
      .map((conta) => conta.id);
    const daPagina = new Map((await prisma.contaAPagar.findMany({ where: { id: { in: ids } }, include: INCLUDE_DA_CONTA })).map((conta) => [conta.id, conta]));
    return { contas: await comAlertaDoPedido(ids.filter((id) => daPagina.has(id)).map((id) => contaAPagarParaTela(daPagina.get(id), hoje))), total: todas.length };
  }

  const ordem = daTabela(ORDEM_NO_BANCO, ordenar, null)?.(sentido) ?? ORDEM_NO_BANCO.vencimento("asc");
  const [contas, total] = await Promise.all([
    prisma.contaAPagar.findMany({ where, orderBy: [ordem, { numero: "asc" }], skip, take, include: INCLUDE_DA_CONTA }),
    prisma.contaAPagar.count({ where }),
  ]);
  return { contas: await comAlertaDoPedido(contas.map((conta) => contaAPagarParaTela(conta, hoje))), total };
}

/** Quantas contas pedem atencao: a mesma contagem no topo, no cartao do Financeiro, no MCP e no Telegram. */
export const contarContasPedindoAtencao = ({ origem } = {}) => prisma.contaAPagar.count({ where: { ...daOrigem(origem), ...PEDEM_ATENCAO } });

/**
 * Os cinco numeros do topo, cada um `{ valor, n }`. "Pago no mes" soma o que saiu do banco, pelo dia do pagamento; o `n`
 * dele conta CONTAS, e nao pagamentos, para bater com a lista que o clique abre. `pedemAtencao` so tem `n`.
 */
export async function resumoDasContasAPagar({ origem } = {}, { hoje = hojeEmSaoPaulo() } = {}) {
  const conta = daOrigem(origem);
  const doMes = pagoNoMesDe(hoje);
  const [abertas, pago, n, atencao] = await Promise.all([
    prisma.contaAPagar.findMany({ where: { ...conta, ...ABERTAS }, select: { status: true, valor: true, valorPago: true, vencimento: true, valorAConfirmar: true, aviso: true } }),
    prisma.pagamentoDeContaAPagar.aggregate({ where: { ...doMes, conta }, _sum: { valorEmReais: true } }),
    prisma.contaAPagar.count({ where: { ...conta, pagamentos: { some: doMes } } }),
    contarContasPedindoAtencao({ origem }),
  ]);
  return { ...totaisDoTopoAPagar(abertas, hoje), pagoNoMes: { valor: Number(pago._sum.valorEmReais ?? 0), n }, pedemAtencao: { n: atencao } };
}

/**
 * O que Desfazer o ULTIMO pagamento causa na conta que acompanha o pedido: `{ status, valor, motivo }`. Null quando nao ha o
 * que prever: a conta so volta a dever o que foi desfeito.
 */
async function seDesfizer(conta) {
  const vivos = conta.pagamentos.filter(({ desfeitoEm }) => !desfeitoEm);
  if (conta.status === "CANCELADA" || vivos.length !== 1 || vivos[0].automatico || !acompanha(conta)) return null;
  const semNada = { valorPago: 0 };
  return contaSemPagamento({ ...conta, ...semNada, status: statusCom(conta, semNada) });
}

/** A conta inteira (janela da conta, MCP), com os pagamentos desfeitos tambem; null quando nao existe. */
export async function lerContaAPagar(id, { hoje = hojeEmSaoPaulo() } = {}) {
  const conta = await prisma.contaAPagar.findUnique({
    where: { id },
    include: {
      ...INCLUDE_DA_CONTA,
      fornecedor: { select: { id: true, nome: true } },
      pagamentos: { orderBy: [{ data: "asc" }, { criadoEm: "asc" }], include: { contaBancaria: { select: { nome: true } } } },
      anexos: { orderBy: { enviadoEm: "asc" } },
    },
  });
  if (!conta) return null;
  const [naTela] = await comAlertaDoPedido([contaAPagarParaTela(conta, hoje)]);
  return {
    ...naTela,
    fornecedor: conta.fornecedor,
    pagamentos: conta.pagamentos.map(pagamentoAPagarParaTela),
    seDesfizer: await seDesfizer(conta),
    comprasDaFatura: conta.origem === "FATURA" ? await comprasDaFatura(id) : null,
    anexos: conta.anexos.map(anexoParaTela),
    criadoPor: conta.criadoPor,
    criadoEm: conta.criadoEm.toISOString(),
  };
}

// ---- Criar, editar, cancelar ----

/** Por que uma conta nao pode ENTRAR nesta categoria; null = pode. */
export async function erroDaCategoria(categoriaId) {
  const categoria = await prisma.categoriaDeDespesa.findUnique({ where: { id: String(categoriaId ?? "") }, select: { nome: true, ativa: true } });
  if (!categoria) return "Categoria não encontrada.";
  return categoria.ativa ? null : `A categoria ${categoria.nome} está desativada.`;
}

const ACHADOS = 8;

/** Os fornecedores do cadastro para a conta digitada. Com uma letra so viria meio cadastro. */
export async function buscarFornecedores(digitado) {
  const nome = texto(digitado) ?? "";
  if (nome.length < 2) return [];
  const achados = await prisma.fornecedor.findMany({ where: { ativo: true, nome: { contains: escaparLike(nome), mode: "insensitive" } }, orderBy: { nome: "asc" }, take: ACHADOS, select: { id: true, nome: true, cnpj: true } });
  return achados.map(({ cnpj, ...fornecedor }) => ({ ...fornecedor, documento: cnpj }));
}

/** Os pedidos de compra que a conta digitada pode ligar: pelo numero ("PC-73", "73") ou pelo fornecedor, o mais novo primeiro. */
export async function buscarPedidosDeCompra(digitado) {
  const busca = texto(digitado) ?? "";
  if (!busca) return [];
  // Mais de 9 digitos nao cabem na coluna inteira.
  const [, numero] = /^(?:pc[\s-]*)?(\d{1,9})$/i.exec(busca) ?? [];
  if (!numero && busca.length < 2) return [];
  const where = numero ? { numero: Number(numero) } : { fornecedor: { nome: { contains: escaparLike(busca), mode: "insensitive" } } };
  const achados = await prisma.pedidoDeCompra.findMany({ where, orderBy: { numero: "desc" }, take: ACHADOS, select: { id: true, numero: true, fornecedor: { select: { nome: true } } } });
  return achados.map(({ fornecedor, ...pedido }) => ({ ...pedido, fornecedor: fornecedor.nome }));
}

/** Desfaz a transacao inteira quando uma parcela nao cabe em fatura nenhuma. */
class RecusaDoCartao extends Error {}

/** Conta digitada (aluguel, contador): uma por parcela, mensais. `erros` diz o campo; `erro` e o primeiro deles. */
export async function criarContasAPagarManuais(dados, quem, { hoje = hojeEmSaoPaulo() } = {}) {
  const comErros = (erros) => ({ ok: false, erro: Object.values(erros)[0], erros });
  const { ok, erros } = validarContaManual(dados);
  if (!ok) return comErros(erros);
  const { fornecedorId, pedidoDeCompraId, categoriaId } = dados;
  const naCategoria = await erroDaCategoria(categoriaId);
  if (naCategoria) return comErros({ categoria: naCategoria });
  const fornecedor = fornecedorId ? await prisma.fornecedor.findUnique({ where: { id: fornecedorId }, select: { id: true, nome: true } }) : null;
  if (fornecedorId && !fornecedor) return comErros({ nome: "Fornecedor não encontrado." });
  const pedido = pedidoDeCompraId ? await prisma.pedidoDeCompra.findUnique({ where: { id: pedidoDeCompraId }, select: { id: true } }) : null;
  if (pedidoDeCompraId && !pedido) return comErros({ pedido: "Pedido de compra não encontrado." });

  const { cartaoId } = dados;
  const cartao = cartaoId ? await prisma.cartaoDeCredito.findUnique({ where: { id: cartaoId } }) : null;
  if (cartaoId && !cartao) return comErros({ cartao: "Cartão não encontrado." });
  if (cartao && !cartao.ativo) return comErros({ cartao: `O cartão ${cartao.nome} está desativado.` });

  const parcelas = parcelasManuais(dados);
  // Um INSERT so: parcelamento pela metade seria pior que nenhum, e os numeros saem em sequencia.
  const criar = (tx) => tx.contaAPagar.createManyAndReturn({
    data: parcelas.map(({ parcela, valor, vencimento }) => ({
      origem: "MANUAL",
      fornecedorId: fornecedor?.id ?? null,
      nomeDoCredor: fornecedor?.nome ?? texto(dados.nome),
      pedidoDeCompraId: pedido?.id ?? null,
      categoriaId,
      descricao: texto(dados.descricao),
      parcela,
      parcelas: parcelas.length,
      valor,
      vencimento: colunaDate(vencimento),
      vencimentoOriginal: colunaDate(vencimento),
      forma: texto(dados.forma) ?? (cartao ? "Cartão" : null),
      documento: texto(dados.documento),
      observacoes: texto(dados.observacoes),
      criadoPor: quem,
    })),
    select: { id: true, vencimento: true },
  });
  let criadas;
  try {
    criadas = await prisma.$transaction(async (tx) => {
      const novas = await criar(tx);
      // Cada parcela digitada ja tem a data dela: e essa data que diz a fatura, sem contar meses de novo.
      for (const { id, vencimento } of cartao ? novas : []) {
        const { ok: entrou, erro } = await porNaFatura(tx, id, { cartaoId, dia: diaDe(vencimento) });
        if (!entrou) throw new RecusaDoCartao(erro);
      }
      return novas;
    });
  } catch (erro) {
    if (erro instanceof RecusaDoCartao) return comErros({ cartao: erro.message });
    throw erro;
  }
  const contas = await prisma.contaAPagar.findMany({ where: { id: { in: criadas.map(({ id }) => id) } }, orderBy: { numero: "asc" }, include: INCLUDE_DA_CONTA });
  return { ok: true, contas: contas.map((conta) => contaAPagarParaTela(conta, hoje)) };
}

const DO_MODELO = ["valor", "vencimento", "forma", "descricao", "categoriaId"];

/**
 * O que a edicao mudaria numa conta (a linha do banco ou a de `lerContaAPagar`, sempre com `pagamentos`), ou a recusa;
 * nao grava nada. Separado para a previa do MCP recusar com as mesmas regras da gravacao. Muda so os campos presentes em
 * `dados`; vazio limpa o texto. A categoria nova e conferida a parte (`erroDaCategoria`), porque esta no banco.
 */
export function mudancasDaEdicaoAPagar(conta, dados) {
  if (conta.status === "CANCELADA") return recusa("A conta está cancelada.");
  const mudar = {};
  for (const campo of ["documento", "observacoes", "forma", "descricao"]) {
    // So o que muda: a tela manda o formulario inteiro.
    if (dados[campo] !== undefined && texto(dados[campo]) !== conta[campo]) mudar[campo] = texto(dados[campo]);
  }
  // A sincronizacao reescreveria: a edicao pareceria salva e voltaria atras.
  if (conta.origem === "COMPRA" && "forma" in mudar) return recusa("A forma de pagamento desta conta vem do pedido de compra.");
  if (conta.origem === "SITE" && "forma" in mudar) return recusa("Use Como foi paga para mudar a forma desta compra.");
  const [longo] = Object.values(errosDeTamanho(mudar));
  if (longo) return recusa(longo);

  if (dados.categoriaId !== undefined && dados.categoriaId !== conta.categoriaId) {
    if (!dados.categoriaId) return recusa("Escolha a categoria.");
    mudar.categoriaId = dados.categoriaId;
  }
  // O formulario manda o valor mesmo sem mudar, e o do ajuste ou o da fatura pode ser negativo.
  if (dados.valor !== undefined && centavos(dados.valor) !== centavos(conta.valor)) {
    if (conta.origem === "FATURA") return recusa("O valor da fatura é a soma das compras.");
    if (conta.origem === "AJUSTE") return recusa("Para mudar o ajuste, exclua e lance de novo.");
    const erroNoValor = erroDoValor(dados.valor);
    if (erroNoValor) return recusa(erroNoValor);
    Object.assign(mudar, { valor: centavos(dados.valor) / 100, valorAConfirmar: false });
  }
  if (dados.vencimento !== undefined) {
    const dia = diaDe(dados.vencimento);
    if (!dia) return recusa("Informe um vencimento válido.");
    if (dia !== diaDe(conta.vencimento)) mudar.vencimento = colunaDate(dia);
  }

  if ("valor" in mudar || "vencimento" in mudar) {
    const travada = porQueOValorNaoMuda(conta);
    if (travada) return recusa(travada);
    if ("valor" in mudar && centavos(mudar.valor) < centavos(conta.valorPago)) {
      return recusa(`O valor não pode ser menor que o já pago (${emDinheiro(Number(conta.valorPago))}).`);
    }
    if (NASCEM_DO_PEDIDO.has(conta.origem)) {
      mudar.editadaAMao = true;
      // So o valor novo responde ao "o pedido mudou". Adiar o vencimento guarda a base e o aviso: sem eles a diferenca
      // sumiria da tela, e o dono pagaria a menos sem saber.
      if ("valor" in mudar) mudar.valorDaOrigem = null;
    }
  }
  // O Salvar da conta fixa reescreve tudo isto nas contas dela.
  if (conta.origem === "MODELO" && DO_MODELO.some((campo) => campo in mudar)) mudar.editadaAMao = true;
  return { ok: true, mudar };
}

/**
 * Grava o que `mudancasDaEdicaoAPagar` decidiu. Valor ou vencimento que muda numa conta de pedido a solta dele. Com valor
 * novo, a base do "o pedido mudou" e refeita aqui mesmo, senao o "!" acusaria a edicao do proprio dono, ou deixaria passar
 * a proxima mudanca do pedido. Quem editou fica no registro de atividades (a acao e o MCP passam por ele).
 */
export async function editarContaAPagar(id, dados, quem, { hoje = hojeEmSaoPaulo() } = {}) {
  if (dados.categoriaId) {
    // A que a conta ja tem continua valendo, mesmo desativada depois.
    const atual = await prisma.contaAPagar.findUnique({ where: { id }, select: { categoriaId: true } });
    const erro = atual && atual.categoriaId !== dados.categoriaId ? await erroDaCategoria(dados.categoriaId) : null;
    if (erro) return recusa(erro);
  }
  const resultado = await comPedidoEContaTravados(id, async (tx, conta) => {
    const pagamentos = await tx.pagamentoDeContaAPagar.findMany({ where: { contaId: id }, select: { automatico: true, desfeitoEm: true } });
    const edicao = mudancasDaEdicaoAPagar({ ...conta, pagamentos }, dados);
    if (!edicao.ok) return edicao;
    await gravarComStatus(tx, conta, edicao.mudar);
    if (edicao.mudar.valorDaOrigem === null) {
      await acompanharOPedido(tx, conta);
      // Parcelas que nao fecham ou pedido em rascunho: a sincronizacao nao olhou a conta. Sem a base antiga, a proxima
      // mudanca do pedido passaria calada.
      await tx.contaAPagar.updateMany({ where: { id, valorDaOrigem: null }, data: { valorDaOrigem: conta.valorDaOrigem } });
    }
    if (conta.status === "NA_FATURA" && "valor" in edicao.mudar) await refazerFatura(tx, conta.faturaId);
    return { ok: true };
  });
  return resultado.ok ? { ok: true, conta: await contaGravada(id, hoje) } : resultado;
}

const MOTIVO_MINIMO = 3;
const MOTIVO_MAXIMO = 300;

/** Por que a conta nao pode ser cancelada (`vivos` = pagamentos nao desfeitos; na fatura, `compras` = o que ha dentro); null = pode. */
export function erroDoCancelamentoAPagar(conta, vivos, motivo) {
  if (conta.status === "CANCELADA") return "A conta já está cancelada.";
  if (conta.origem === "FATURA" && conta.compras > 0) return "Esvazie a fatura antes de cancelar.";
  // A de dentro tem o status da fatura.
  const naFatura = conta.faturaId ? porQueNaoSaiDaFatura(conta, conta) : null;
  if (naFatura) return naFatura;
  if (vivos > 0) return "Desfaça os pagamentos antes de cancelar.";
  const porque = texto(motivo) ?? "";
  if (porque.length < MOTIVO_MINIMO) return "Diga o motivo do cancelamento.";
  return porque.length > MOTIVO_MAXIMO ? `O motivo tem no máximo ${MOTIVO_MAXIMO} caracteres.` : null;
}

/** `canceladaAMao` impede a conta de pedido de renascer na sincronizacao. Quem cancelou fica no registro de atividades. */
export async function cancelarContaAPagar(id, motivo, quem, { hoje = hojeEmSaoPaulo() } = {}) {
  const resultado = await comContaAPagarTravada(id, async (tx, conta) => {
    const vivos = await tx.pagamentoDeContaAPagar.count({ where: { contaId: id, desfeitoEm: null } });
    const compras = await tx.contaAPagar.count({ where: { faturaId: id, ...DENTRO_DA_FATURA } });
    const erro = erroDoCancelamentoAPagar({ ...conta, compras }, vivos, motivo);
    if (erro) return recusa(erro);
    await tx.contaAPagar.update({ where: { id }, data: { status: "CANCELADA", canceladaAMao: true, motivoDoCancelamento: texto(motivo), aviso: Prisma.DbNull } });
    // Fica com o `faturaId` para voltar a ela se for reaberta.
    if (conta.status === "NA_FATURA") await refazerFatura(tx, conta.faturaId);
    return { ok: true };
  });
  return resultado.ok ? { ok: true, conta: await contaGravada(id, hoje) } : resultado;
}

/** Poe a conta reaberta de acordo com o pedido e diz por que ela nao pode voltar; null = voltou. */
async function erroDoPedidoAoReabrir(tx, conta) {
  if (!conta.pedidoDeCompraId) return "O pedido de compra desta conta não existe mais.";
  const { erro } = await sincronizarContasDoPedidoDeCompra(conta.pedidoDeCompraId, tx);
  if (erro) return erro;
  const { status } = await tx.contaAPagar.findUniqueOrThrow({ where: { id: conta.id }, select: { status: true } });
  return status === "CANCELADA" ? "O pedido de compra não tem mais esta parcela." : null;
}

const contasDoPedido = async (tx, conta) =>
  conta.origem === "COMPRA" && conta.pedidoDeCompraId
    ? tx.contaAPagar.findMany({ where: { pedidoDeCompraId: conta.pedidoDeCompraId, origem: "COMPRA", id: { not: conta.id } }, orderBy: [{ parcela: "asc" }, { numero: "asc" }] })
    : [];

/**
 * O que a reabertura fez nas OUTRAS contas do pedido: a sincronizacao acerta todas, e quem reabriu uma precisa saber. Na
 * simulacao a criada vem sem codigo: o numero dela so existe quando grava.
 */
function outrasMexidas(antes, depois, hoje, simular) {
  const comoEra = new Map(antes.map((conta) => [conta.id, conta.atualizadoEm.getTime()]));
  return depois
    .filter((conta) => comoEra.get(conta.id) !== conta.atualizadoEm.getTime())
    .map((conta) => {
      const { codigo, parcela, valor, vencimento, situacao, aviso } = contaAPagarParaTela(conta, hoje);
      const criada = !comoEra.has(conta.id);
      const oQue = criada ? "criada" : conta.status === "CANCELADA" ? "cancelada" : "mudou";
      return { codigo: criada && simular ? null : codigo, parcela, valor, vencimento, situacao: situacao.texto, aviso: aviso?.texto ?? null, oQue };
    });
}

/**
 * Desfaz o cancelamento feito a mao. A conta de pedido volta como o pedido esta AGORA: quem decide e a sincronizacao, e,
 * se ele nao a pede mais, nada muda. `simular` (a previa do MCP) faz tudo, devolve a conta como ela ficaria e volta atras:
 * uma conferencia separada seria uma segunda versao do que a sincronizacao decide. `outras` = as demais contas do pedido
 * que a reabertura criou, mudou ou cancelou.
 */
export async function reabrirContaAPagar(id, quem, { hoje = hojeEmSaoPaulo(), simular = false } = {}) {
  let motivo = null;
  let simulada = null;
  try {
    const resultado = await comPedidoEContaTravados(id, async (tx, conta) => {
      const erro = erroDaReabertura(conta);
      if (erro) return recusa(erro);
      const doPedido = conta.origem === "COMPRA";
      if (doPedido && conta.pedidoDeCompraId) {
        // O banco so aceita uma viva por parcela; sem esta conferencia a pessoa leria um erro cru.
        const outra = await tx.contaAPagar.count({ where: { pedidoDeCompraId: conta.pedidoDeCompraId, parcela: conta.parcela, origem: "COMPRA", status: { not: "CANCELADA" } } });
        if (outra > 0) return recusa("O pedido de compra já tem outra conta desta parcela.");
      }
      const antes = await contasDoPedido(tx, conta);
      await gravarComStatus(tx, conta, { canceladaAMao: false, motivoDoCancelamento: null });
      if (conta.faturaId) {
        const cartao = await tx.cartaoDeCredito.findUniqueOrThrow({ where: { id: conta.cartaoId } });
        const { erro: naFatura } = await entrarNaFaturaDoMes(tx, id, cartao, conta.mesDaFatura);
        if (naFatura) {
          motivo = naFatura;
          throw new Error(motivo);
        }
      }
      motivo = doPedido ? await erroDoPedidoAoReabrir(tx, conta) : null;
      // So o erro lancado desfaz o que a transacao ja escreveu; uma recusa devolvida gravaria a conta pela metade.
      if (motivo) throw new Error(motivo);
      const outras = outrasMexidas(antes, await contasDoPedido(tx, conta), hoje, simular);
      if (simular) {
        simulada = { conta: contaAPagarParaTela(await tx.contaAPagar.findUniqueOrThrow({ where: { id } }), hoje), outras };
        throw new Error("simulacao");
      }
      return { ok: true, outras };
    });
    return resultado.ok ? { ok: true, conta: await contaGravada(id, hoje), outras: resultado.outras } : resultado;
  } catch (erro) {
    if (motivo) return recusa(motivo);
    if (simulada) return { ok: true, ...simulada };
    throw erro;
  }
}

// ---- Categorias e configuracao ----

const SELECT_DA_CATEGORIA = { id: true, nome: true, ativa: true };

export function listarCategorias({ soAtivas = false } = {}) {
  return prisma.categoriaDeDespesa.findMany({ where: soAtivas ? { ativa: true } : {}, orderBy: { ordem: "asc" }, select: SELECT_DA_CATEGORIA });
}

const CATEGORIA_REPETIDA = "Já existe uma categoria com este nome.";

/** O que a criacao (sem `id`) ou a mudanca gravaria, ou a recusa; nao grava nada. */
export async function conferirCategoria({ id, nome, ativa } = {}) {
  const dados = {};
  if (!id || nome !== undefined) {
    dados.nome = texto(nome);
    if (!dados.nome) return recusa("Informe o nome da categoria.");
    const [longo] = Object.values(errosDeTamanho({ nome: dados.nome }));
    if (longo) return recusa(longo);
    const outra = await prisma.categoriaDeDespesa.findFirst({ where: { nome: { equals: escaparLike(dados.nome), mode: "insensitive" }, ...(id && { id: { not: id } }) }, select: { id: true } });
    if (outra) return recusa(CATEGORIA_REPETIDA);
  }
  if (ativa !== undefined) dados.ativa = Boolean(ativa);
  const travada = dados.ativa === false ? porQueACategoriaNaoDesativa(id) : null;
  return travada ? recusa(travada) : { ok: true, dados };
}

/** Cria (sem `id`) ou muda so o que veio. Nao ha excluir: as contas apontam para ela; quem sai de uso e desativada. */
export async function salvarCategoria({ id, nome, ativa } = {}) {
  const conferida = await conferirCategoria({ id, nome, ativa });
  if (!conferida.ok) return conferida;
  const { dados } = conferida;
  try {
    if (id) return { ok: true, categoria: await prisma.categoriaDeDespesa.update({ where: { id }, data: dados, select: SELECT_DA_CATEGORIA }) };
    const { _max } = await prisma.categoriaDeDespesa.aggregate({ _max: { ordem: true } });
    return { ok: true, categoria: await prisma.categoriaDeDespesa.create({ data: { ...dados, ordem: (_max.ordem ?? 0) + 1 }, select: SELECT_DA_CATEGORIA }) };
  } catch (erro) {
    if (erro?.code === "P2025") return recusa("Categoria não encontrada.");
    // Dois cliques em Salvar: o segundo passa pela conferencia e bate no nome unico.
    if (erro?.code === "P2002") return recusa(CATEGORIA_REPETIDA);
    throw erro;
  }
}

async function configParaTela(config) {
  return { desde: diaDe(config?.desde), cartoes: await listarCartoes(), padraoAliExpress: config?.padraoAliExpress ?? null, padraoMercadoLivre: config?.padraoMercadoLivre ?? null };
}

export async function lerConfigDoAPagar() {
  return configParaTela(await prisma.configDeContasAPagar.findUnique({ where: { id: ID_DA_CONFIG } }));
}

/** O corte: vazio desliga as contas automaticas novas. Campo ausente fica como esta. */
export async function salvarConfigDoAPagar({ desde } = {}) {
  const dia = diaDe(desde);
  if (desde && !dia) return recusa("Informe uma data válida.");
  const dados = desde === undefined ? {} : { desde: colunaDate(dia) };
  const config = await prisma.configDeContasAPagar.upsert({ where: { id: ID_DA_CONFIG }, create: { id: ID_DA_CONFIG, ...dados }, update: dados });
  if (dados.desde) {
    // Sem `await`: a tela nao espera, e nenhuma das duas lanca.
    sincronizarSitesDepois();
    rodarContasFixas();
  }
  return { ok: true, config: await configParaTela(config) };
}
