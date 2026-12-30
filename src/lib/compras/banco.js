import { prisma } from "@/lib/db";
import { urlDe } from "@/lib/arquivos";
import { estoqueDosFornecedores } from "@/lib/estoqueDoFornecedor";
import {
  PODE_EXCLUIR,
  STATUS_ABERTOS,
  STATUS_A_CAMINHO,
  aCaminho,
  caixasPara,
  entraNaListaDeMinimo,
  fatorDoItem,
  estadoDoCarrinho,
  faltaLancar,
  numeroDoPedido,
  podeIrPara,
  precoInicialDoItem,
  quantidadeSugerida,
  totaisDoPedido,
} from "@/lib/compras/regras";
import { conferirPedido } from "@/lib/compras/esquema";
import {
  ACOES_DO_PEDIDO,
  acoesDoPedido,
  alertasDoPedido,
  avisosDoPedido,
  diasAte,
  entregaPeloRastreio,
  faseDoPedido,
  formatarDataCurta,
  prazoDoPedido,
  prazosDosItens,
  previsaoEmDatas,
  resumoDoAtraso,
} from "@/lib/compras/aliexpress/regras";
import { apagarComprovanteDoDisco, apagarNotaFiscalDoDisco, apagarPastaDoPedido, apagarPropostaDoPedido, guardarComprovante, guardarNotaFiscal, moverPropostaParaPedido } from "@/lib/compras/arquivos";
import { chaveNoPdf, dadosDaChave } from "@/lib/compras/chaveNoPdf";
import { chaveTemDanfe } from "@/lib/compras/danfe/ler";
import { lerXmlDaNfe } from "@/lib/compras/notaFiscalXml";
import { soltarNotas } from "@/lib/compras/sefaz/soltar";
import { nomeDoCanal } from "@/lib/compras/aliexpress/casamento";
import { rastreioParaTela } from "@/lib/compras/rastreioJT/banco";
import { alertaDoRastreio, codigoDaJT, faseDoRastreio } from "@/lib/compras/rastreioJT/regras";
import { colunaDate } from "@/lib/financeiro/banco";
import { sincronizarContasDoPedidoDeCompra } from "@/lib/financeiro/pagar/doPedidoDeCompra";
import { sincronizarContaDoSite } from "@/lib/financeiro/pagar/doSite";
import { erroDasParcelasDoPedido, linhasPelosPrazos } from "@/lib/financeiro/pagar/parcelasDoPedido";
import { situacaoDaContaAPagar } from "@/lib/financeiro/pagar/regras";
import { hojeEmSaoPaulo } from "@/lib/propostas/regras";
import { diaDe } from "@/lib/financeiro/regras";

/**
 * Banco do modulo Compras (spec 2026-10-26-modulo-compras-design.md). Sem conferencia de acesso: quem chama (as
 * Server Actions de src/app/compras/acoes.js) confere. As contas moram em regras.js.
 */

const QUANTIDADE_MAXIMA = 9_999_999;

const numero = (valor) => (valor === null || valor === undefined ? null : Number(valor));

/** O estoque a caminho de cada produto: o que falta lancar dos itens de pedidos enviados ou parciais. */
export async function aCaminhoDosProdutos(ids) {
  const resultado = new Map(ids.map((id) => [id, 0]));
  if (ids.length === 0) return resultado;
  const itens = await prisma.itemDoPedidoDeCompra.findMany({
    where: { produtoId: { in: ids }, pedido: { status: { in: STATUS_A_CAMINHO } } },
    select: { produtoId: true, quantidade: true, quantidadeLancada: true, fator: true, pedido: { select: { status: true } } },
  });
  for (const id of ids) {
    resultado.set(id, aCaminho(itens.filter((item) => item.produtoId === id).map((item) => ({ ...item, status: item.pedido.status }))));
  }
  return resultado;
}

/** Os pedidos abertos em que cada produto esta (para o carrinho da lista do minimo). */
export async function itensAbertosDosProdutos(ids) {
  const resultado = new Map(ids.map((id) => [id, []]));
  if (ids.length === 0) return resultado;
  const itens = await prisma.itemDoPedidoDeCompra.findMany({
    where: { produtoId: { in: ids }, pedido: { status: { in: STATUS_ABERTOS } } },
    select: { produtoId: true, pedido: { select: { id: true, numero: true, status: true, fornecedor: { select: { nome: true } } } } },
    orderBy: { pedido: { numero: "asc" } },
  });
  for (const item of itens) {
    resultado.get(item.produtoId).push({
      pedidoId: item.pedido.id,
      numero: item.pedido.numero,
      status: item.pedido.status,
      fornecedor: item.pedido.fornecedor.nome,
    });
  }
  return resultado;
}

const ORDENS = {
  codigo: (linha) => linha.sku,
  estoque: (linha) => linha.estoque,
  falta: (linha) => linha.falta,
};

/**
 * A lista "abaixo do estoque minimo". O banco ja corta pela comparacao de colunas (estoque < minimo); o estoque a
 * caminho e somado depois, em memoria, e pode tirar linhas. Ordenar e paginar em memoria e de proposito: a lista e
 * pequena (so o que esta abaixo do minimo), e o a caminho nao existe como coluna para o banco ordenar.
 */
export async function listarAbaixoDoMinimo({ busca, pagina = 1, porPagina = 25, ordenar, direcao = "asc" } = {}) {
  const palavras = String(busca ?? "").trim().split(/\s+/).filter(Boolean);
  const candidatos = await prisma.produto.findMany({
    where: {
      // O insumo entra sem ser conferido (ver `entraNaListaDeMinimo`).
      OR: [{ conferido: true }, { insumo: true }],
      ativo: true,
      tipo: "SIMPLES",
      pecasProprias: false,
      estoqueMinimo: { not: null },
      estoque: { lt: prisma.produto.fields.estoqueMinimo },
      AND: palavras.map((palavra) => ({
        OR: [{ sku: { contains: palavra, mode: "insensitive" } }, { tituloBase: { contains: palavra, mode: "insensitive" } }],
      })),
    },
    select: {
      id: true, sku: true, tituloBase: true, estoque: true, estoqueMinimo: true, estoqueMaximo: true,
      conferido: true, insumo: true, ativo: true, tipo: true, pecasProprias: true,
      arquivos: { where: { tipo: "IMAGEM", papel: "FOTO" }, orderBy: { ordem: "asc" }, take: 1, select: { arquivo: true } },
    },
  });
  const ids = candidatos.map((produto) => produto.id);
  const [caminhos, abertos] = await Promise.all([aCaminhoDosProdutos(ids), itensAbertosDosProdutos(ids)]);

  const linhas = candidatos
    .filter((produto) => entraNaListaDeMinimo(produto, caminhos.get(produto.id)))
    .map((produto) => {
      const emPedidos = abertos.get(produto.id) ?? [];
      const carrinho = estadoDoCarrinho(emPedidos);
      return {
        id: produto.id,
        sku: produto.sku,
        nome: produto.tituloBase,
        foto: produto.arquivos[0] ? urlDe(produto.sku, "IMAGEM", produto.arquivos[0].arquivo) : null,
        estoque: produto.estoque,
        aCaminho: caminhos.get(produto.id) ?? 0,
        minimo: produto.estoqueMinimo,
        maximo: produto.estoqueMaximo,
        falta: produto.estoqueMinimo - produto.estoque - (caminhos.get(produto.id) ?? 0),
        insumo: Boolean(produto.insumo),
        carrinho: carrinho ? { ...carrinho, pedidos: emPedidos } : null,
      };
    });

  const chave = ORDENS[ordenar] ?? ORDENS.falta;
  const sentido = ordenar && direcao === "desc" ? -1 : 1;
  // Sem ordem escolhida: quem mais falta primeiro, depois o codigo.
  const padrao = !ORDENS[ordenar];
  linhas.sort((a, b) => {
    const [x, y] = [chave(a), chave(b)];
    if (x === y) return a.sku.localeCompare(b.sku);
    if (padrao) return y - x;
    return (x < y ? -1 : 1) * sentido;
  });

  const total = linhas.length;
  const inicio = (Math.max(1, pagina) - 1) * porPagina;
  return { linhas: linhas.slice(inicio, inicio + porPagina), total };
}

export async function contarAbaixoDoMinimo() {
  return (await listarAbaixoDoMinimo({ porPagina: 1 })).total;
}

/** O custo da linha com o IPI, so para ordenar do mais barato ao mais caro (sem preco vai para o fim). */
const custoParaOrdenar = (linha) =>
  linha.precoUnitario === null ? Number.POSITIVE_INFINITY : linha.precoUnitario * (1 + (linha.ipiPercentual ?? 0) / 100);

/**
 * Os fornecedores de um produto para o popup "Fornecedores" da lista do minimo: os dados do vinculo, o estoque e o
 * preco da ultima coleta, e se o produto ja esta no rascunho daquele fornecedor.
 */
export async function fornecedoresParaCompra(produtoId) {
  const produto = await prisma.produto.findUnique({
    where: { id: produtoId },
    select: {
      id: true, sku: true, tituloBase: true, estoqueMinimo: true, estoqueMaximo: true,
      fornecedores: { include: { fornecedor: { select: { id: true, nome: true } } } },
    },
  });
  if (!produto) return null;

  const vinculos = produto.fornecedores.map((vinculo) => ({
    id: vinculo.id, nome: vinculo.fornecedor.nome, codigo: vinculo.codigo, link: vinculo.link, descricao: vinculo.descricao,
  }));
  const coleta = vinculos.length ? await estoqueDosFornecedores(vinculos) : { ok: true, itens: {} };
  const coletados = coleta.ok ? coleta.itens : {};

  const rascunhos = await prisma.itemDoPedidoDeCompra.findMany({
    where: { produtoId, pedido: { status: "RASCUNHO" } },
    select: { pedido: { select: { id: true, numero: true, fornecedorId: true } } },
  });

  const linhas = produto.fornecedores.map((vinculo) => {
    const coletado = coletados[vinculo.id] ?? null;
    const preco = precoInicialDoItem({
      precoFornecedor: precoDaCaixa(vinculo),
      coletado: coletado ? { precoNormal: coletado.precoNormal, impostos: coletado.impostos } : null,
    });
    const rascunho = rascunhos.find((item) => item.pedido.fornecedorId === vinculo.fornecedorId)?.pedido ?? null;
    const fator = fatorDoItem(vinculo);
    return {
      vinculoId: vinculo.id,
      fornecedorId: vinculo.fornecedorId,
      fornecedor: vinculo.fornecedor.nome,
      descricao: vinculo.descricao,
      codigo: vinculo.codigo,
      link: vinculo.link,
      padrao: vinculo.padrao,
      ...preco,
      // Fator (06/11/2026): o preco e o da caixa e a quantidade sugerida ja vem em caixas (o maximo / fator, para cima).
      fator,
      sugerida: caixasPara(quantidadeSugerida({ estoqueMinimo: produto.estoqueMinimo, estoqueMaximo: produto.estoqueMaximo }), fator),
      coletadoId: coletado?.coletadoId ?? null,
      estoqueFornecedor: coletado
        ? { quantidade: coletado.quantidade, estoqueStatus: coletado.estoqueStatus, ativo: coletado.ativo }
        : null,
      noRascunho: rascunho ? { pedidoId: rascunho.id, numero: rascunho.numero } : null,
    };
  });
  linhas.sort((a, b) => custoParaOrdenar(a) - custoParaOrdenar(b) || a.fornecedor.localeCompare(b.fornecedor));

  return {
    produto: {
      id: produto.id,
      sku: produto.sku,
      nome: produto.tituloBase,
      minimo: produto.estoqueMinimo,
      maximo: produto.estoqueMaximo,
      sugerida: quantidadeSugerida({ estoqueMinimo: produto.estoqueMinimo, estoqueMaximo: produto.estoqueMaximo }),
    },
    linhas,
  };
}

/**
 * O proximo numero de pedido. Sob trava do Postgres: dois rascunhos criados no mesmo instante leriam o mesmo MAX.
 * Precisa rodar DENTRO da transacao que cria o pedido (a trava vale ate o commit).
 */
export async function proximoNumero(tx) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('compras.numero'))`;
  const maior = await tx.pedidoDeCompra.aggregate({ _max: { numero: true } });
  return (maior._max.numero ?? 0) + 1;
}

/** O rascunho aberto do fornecedor, ou um novo. Sob a trava do fornecedor: nunca dois rascunhos do mesmo. */
async function rascunhoDoFornecedor(tx, fornecedorId) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`compras.rascunho.${fornecedorId}`}))`;
  // So o rascunho feito no Rise: a compra do ML aguardando pagamento tambem e RASCUNHO e nao recebe a reposicao (11/11/2026).
  const aberto = await tx.pedidoDeCompra.findFirst({
    where: { fornecedorId, status: "RASCUNHO", origem: "RISE" },
    orderBy: { numero: "asc" },
    select: { id: true, numero: true },
  });
  if (aberto) return { ...aberto, criado: false };
  // O pedido novo ja nasce com a forma e os prazos combinados com o fornecedor.
  const { formaDePagamentoPadrao, prazosDePagamento } = await tx.fornecedor.findUniqueOrThrow({
    where: { id: fornecedorId },
    select: { formaDePagamentoPadrao: true, prazosDePagamento: true },
  });
  const linhas = linhasPelosPrazos(prazosDePagamento);
  const novo = await tx.pedidoDeCompra.create({
    data: {
      fornecedorId,
      numero: await proximoNumero(tx),
      formaPagamento: formaDePagamentoPadrao,
      parcelas: Math.max(1, linhas.length),
      parcelasDoPagamento: { create: linhas },
    },
    select: { id: true, numero: true },
  });
  return { ...novo, criado: true };
}

function quantidadeValida(valor) {
  const quantidade = Number(valor);
  return Number.isInteger(quantidade) && quantidade >= 1 && quantidade <= QUANTIDADE_MAXIMA ? quantidade : null;
}

/**
 * O preco da CAIXA do fornecedor (o item do pedido e em caixas desde 06/11/2026). Linha antiga sem `precoFornecedor`:
 * o custo gravado e por unidade do Rise, entao vezes o fator.
 */
function precoDaCaixa(vinculo) {
  if (vinculo.precoFornecedor !== null && vinculo.precoFornecedor !== undefined) return numero(vinculo.precoFornecedor);
  const custo = numero(vinculo.precoCusto);
  return custo === null ? null : Math.round(custo * fatorDoItem(vinculo) * 10000) / 10000;
}

/** O preco e o IPI com que um item nasce a partir de um vinculo (a coleta do fornecedor, quando houver). */
async function precoDoVinculo(vinculo, nomeDoFornecedor) {
  const coleta = await estoqueDosFornecedores([{ id: vinculo.id, nome: nomeDoFornecedor, codigo: vinculo.codigo, link: vinculo.link, descricao: vinculo.descricao }]);
  const coletado = coleta.ok ? coleta.itens[vinculo.id] : null;
  return precoInicialDoItem({
    precoFornecedor: precoDaCaixa(vinculo),
    coletado: coletado ? { precoNormal: coletado.precoNormal, impostos: coletado.impostos } : null,
  });
}

/**
 * "Adicionar ao pedido" do popup: o item entra no rascunho aberto do fornecedor do vinculo (ou num novo). O mesmo
 * produto de novo no mesmo rascunho nao vira segundo item (duas abas, clique duplo): devolve `jaEstava`.
 */
export async function adicionarAoPedido({ produtoId, vinculoId, quantidade }) {
  const qtde = quantidadeValida(quantidade);
  if (qtde === null) return { ok: false, erro: "Informe a quantidade, em número inteiro maior que zero." };

  const vinculo = await prisma.produtoFornecedor.findFirst({
    where: { id: vinculoId, produtoId },
    include: { fornecedor: { select: { id: true, nome: true, prazoEntregaDias: true } }, produto: { select: { tipo: true } } },
  });
  if (!vinculo) return { ok: false, erro: "Fornecedor não encontrado neste produto. Recarregue a página." };
  if (vinculo.produto.tipo === "COMPOSICAO") return { ok: false, erro: "Kit não entra em pedido de compra: compre as peças." };

  // A coleta e lida FORA da transacao: a trava do fornecedor fica so o tempo de gravar.
  const preco = await precoDoVinculo(vinculo, vinculo.fornecedor.nome);

  try {
    const resultado = await prisma.$transaction(async (tx) => {
      const pedido = await rascunhoDoFornecedor(tx, vinculo.fornecedorId);
      const existente = await tx.itemDoPedidoDeCompra.findUnique({
        where: { pedidoId_produtoId: { pedidoId: pedido.id, produtoId } },
        select: { id: true },
      });
      if (existente) return { ok: true, pedidoId: pedido.id, numero: pedido.numero, criado: false, jaEstava: true };

      const maiorOrdem = await tx.itemDoPedidoDeCompra.aggregate({ where: { pedidoId: pedido.id }, _max: { ordem: true } });
      await tx.itemDoPedidoDeCompra.create({
        data: {
          pedidoId: pedido.id,
          produtoId,
          vinculoId: vinculo.id,
          nomeNoFornecedor: vinculo.descricao,
          codigoNoFornecedor: vinculo.codigo,
          link: vinculo.link,
          quantidade: qtde,
          fator: fatorDoItem(vinculo),
          precoUnitario: preco.precoUnitario,
          ipiPercentual: preco.ipiPercentual,
          prazoDias: vinculo.fornecedor.prazoEntregaDias,
          ordem: (maiorOrdem._max.ordem ?? -1) + 1,
        },
      });
      return { ok: true, pedidoId: pedido.id, numero: pedido.numero, criado: pedido.criado };
    });

    const outros = await prisma.itemDoPedidoDeCompra.findMany({
      where: { produtoId, pedido: { status: "RASCUNHO", id: { not: resultado.pedidoId } } },
      select: { pedido: { select: { numero: true, fornecedor: { select: { nome: true } } } } },
    });
    if (outros.length) {
      resultado.avisoOutroRascunho = `Também está no ${outros
        .map((item) => `${numeroDoPedido(item.pedido.numero)} (${item.pedido.fornecedor.nome})`)
        .join(", ")}.`;
    }
    return resultado;
  } catch (erro) {
    return { ok: false, erro: `Não foi possível adicionar: ${erro.message}` };
  }
}

/**
 * Varios itens de uma vez no rascunho do fornecedor (o pedido montado pela conversa do MCP, 26/10/2026). Cada item:
 * `{ produtoId, vinculoId, quantidade, precoUnitario?, ipiPercentual? }`, ja conferidos por quem chama. Item novo nasce
 * com o preco informado ou, sem ele, o do vinculo (como o popup); item que ja estava no rascunho troca a quantidade e
 * so troca o preco/IPI quando vierem (o digitado na tela nao e apagado por um preco calculado).
 */
export async function colocarItensNoRascunho(fornecedorId, itens) {
  const fornecedor = await prisma.fornecedor.findUnique({ where: { id: String(fornecedorId ?? "") }, select: { id: true, nome: true, prazoEntregaDias: true } });
  if (!fornecedor) return { ok: false, erro: "Fornecedor não encontrado." };
  if (!Array.isArray(itens) || itens.length === 0) return { ok: false, erro: "Informe ao menos um item." };
  for (const item of itens) {
    if (quantidadeValida(item.quantidade) === null) return { ok: false, erro: "Informe a quantidade, em número inteiro maior que zero." };
  }

  const vinculos = await prisma.produtoFornecedor.findMany({
    where: { id: { in: itens.map((item) => item.vinculoId).filter(Boolean) }, fornecedorId: fornecedor.id },
  });
  const vinculoDe = new Map(vinculos.map((vinculo) => [vinculo.id, vinculo]));
  // O preco do vinculo (com a coleta) e lido FORA da transacao, como no popup.
  const padroes = new Map();
  for (const item of itens) {
    const vinculo = vinculoDe.get(item.vinculoId);
    if (item.precoUnitario === undefined && vinculo) padroes.set(item.produtoId, await precoDoVinculo(vinculo, fornecedor.nome));
  }

  try {
    return await prisma.$transaction(async (tx) => {
      const pedido = await rascunhoDoFornecedor(tx, fornecedor.id);
      const maiorOrdem = await tx.itemDoPedidoDeCompra.aggregate({ where: { pedidoId: pedido.id }, _max: { ordem: true } });
      let ordem = (maiorOrdem._max.ordem ?? -1) + 1;
      const resultado = [];
      for (const item of itens) {
        const vinculo = vinculoDe.get(item.vinculoId) ?? null;
        const informado = {
          ...(item.precoUnitario !== undefined ? { precoUnitario: item.precoUnitario } : {}),
          ...(item.ipiPercentual !== undefined ? { ipiPercentual: item.ipiPercentual ?? 0 } : {}),
        };
        const existente = await tx.itemDoPedidoDeCompra.findUnique({
          where: { pedidoId_produtoId: { pedidoId: pedido.id, produtoId: item.produtoId } },
          select: { id: true },
        });
        if (existente) {
          await tx.itemDoPedidoDeCompra.update({ where: { id: existente.id }, data: { quantidade: Number(item.quantidade), ...informado } });
          resultado.push({ produtoId: item.produtoId, acao: "atualizado" });
          continue;
        }
        const padrao = padroes.get(item.produtoId) ?? { precoUnitario: null, ipiPercentual: 0 };
        await tx.itemDoPedidoDeCompra.create({
          data: {
            pedidoId: pedido.id,
            produtoId: item.produtoId,
            vinculoId: vinculo?.id ?? null,
            nomeNoFornecedor: vinculo?.descricao ?? null,
            codigoNoFornecedor: vinculo?.codigo ?? null,
            link: vinculo?.link ?? null,
            quantidade: Number(item.quantidade),
            fator: fatorDoItem(vinculo),
            precoUnitario: padrao.precoUnitario,
            ipiPercentual: padrao.ipiPercentual,
            ...informado,
            prazoDias: fornecedor.prazoEntregaDias,
            ordem: ordem++,
          },
        });
        resultado.push({ produtoId: item.produtoId, acao: "novo" });
      }
      return { ok: true, pedidoId: pedido.id, numero: pedido.numero, criado: pedido.criado, itens: resultado };
    });
  } catch (erro) {
    return { ok: false, erro: `Não foi possível montar o pedido: ${erro.message}` };
  }
}

// ---------------------------------------------------------------------------
// O pedido: listar, ler, criar, salvar, itens e status
// ---------------------------------------------------------------------------

/** As linhas do pagamento como a tela as le e o Salvar as recebe; o numero da parcela e a posicao. */
const linhasDoPagamento = (linhas) =>
  (linhas ?? []).map((linha) => ({ parcela: linha.parcela, dias: linha.dias, vencimento: diaDe(linha.vencimento), valor: numero(linha.valor), ...(linha.cartaoId && { cartaoId: linha.cartaoId }) }));

/** Como o dono disse que a compra de site foi paga; `forma` nula = o padrao do site. */
const comoFoiPagaDo = ({ parcelasDoPagamento }) => {
  const linha = parcelasDoPagamento?.find(({ parcela }) => parcela === 1);
  return { forma: linha?.formaDoSite ?? null, cartaoId: linha?.cartaoId ?? null, contaBancariaId: linha?.contaBancariaId ?? null };
};

/** O pedido com os numeros como numero (o Prisma devolve Decimal), pronto para a tela e o PDF. */
function pedidoParaTela(pedido) {
  const itens = pedido.itens.map((item) => ({
    id: item.id,
    produtoId: item.produtoId,
    vinculoId: item.vinculoId,
    sku: item.produto.sku,
    nome: item.produto.tituloBase,
    // Onde o produto mora no estoque ("M2"), ao lado do codigo: quem recebe a compra guarda sem abrir o cadastro.
    localizacao: item.produto.localizacao?.trim() || null,
    foto: item.produto.arquivos?.[0] ? urlDe(item.produto.sku, "IMAGEM", item.produto.arquivos[0].arquivo) : null,
    nomeNoFornecedor: item.nomeNoFornecedor,
    codigoNoFornecedor: item.codigoNoFornecedor,
    observacao: item.observacao ?? null,
    link: item.link,
    quantidade: item.quantidade,
    fator: item.fator ?? 1,
    precoUnitario: numero(item.precoUnitario),
    ipiPercentual: numero(item.ipiPercentual) ?? 0,
    prazoDias: item.prazoDias,
    ordem: item.ordem,
    quantidadeLancada: item.quantidadeLancada,
    estoqueAtual: item.produto.estoque,
    lancamentos: (item.lancamentos ?? []).map((lancamento) => ({
      id: lancamento.id,
      quantidade: lancamento.quantidade,
      lancadoEm: lancamento.lancadoEm,
      movimentoId: lancamento.movimentoId,
    })),
  }));
  const editaveis = {
    icmsSt: numero(pedido.icmsSt) ?? 0,
    descontoTipo: pedido.descontoTipo,
    descontoValor: numero(pedido.descontoValor) ?? 0,
    frete: numero(pedido.frete) ?? 0,
    entrada: numero(pedido.entrada) ?? 0,
    imposto: numero(pedido.imposto) ?? 0,
  };
  return {
    id: pedido.id,
    numero: pedido.numero,
    codigo: numeroDoPedido(pedido.numero),
    status: pedido.status,
    fornecedor: pedido.fornecedor,
    ...editaveis,
    formaPagamento: pedido.formaPagamento,
    parcelas: pedido.parcelas,
    parcelasDoPagamento: linhasDoPagamento(pedido.parcelasDoPagamento),
    comoFoiPaga: pedido.origem === "RISE" ? null : comoFoiPagaDo(pedido),
    // Cancelado nao tem mais o que acertar.
    erroDasParcelas: pedido.status === "CANCELADO" ? null : erroDasParcelasDoPedido(pedido),
    // As contas a pagar que nasceram do pedido; as canceladas ficam so no Financeiro.
    contas: (pedido.contasAPagar ?? []).map((conta) => ({
      id: conta.id,
      numero: conta.numero,
      parcela: conta.parcela,
      valor: Number(conta.valor),
      valorPago: Number(conta.valorPago),
      vencimento: diaDe(conta.vencimento),
      status: conta.status,
      aviso: conta.aviso,
      situacao: situacaoDaContaAPagar(conta, hojeEmSaoPaulo()),
    })),
    transportadoraId: pedido.transportadoraId,
    transportadora: pedido.transportadora,
    transportadoraNome: pedido.transportadoraNome,
    fretePorConta: pedido.fretePorConta,
    rastreio: pedido.rastreio,
    propostaNumero: pedido.propostaNumero,
    propostaArquivo: pedido.propostaArquivo,
    propostaNomeOriginal: pedido.propostaNomeOriginal,
    comprovantes: (pedido.comprovantes ?? []).map((c) => ({ id: c.id, nomeOriginal: c.nomeOriginal, enviadoEm: c.enviadoEm, enviadoPor: c.enviadoPor })),
    notasFiscais: (pedido.notasFiscais ?? []).map(notaParaTela),
    observacoes: pedido.observacoes,
    observacoesFornecedor: pedido.observacoesFornecedor,
    enviadoEm: pedido.enviadoEm,
    finalizadoEm: pedido.finalizadoEm,
    canceladoEm: pedido.canceladoEm,
    criadoEm: pedido.criadoEm,
    atualizadoEm: pedido.atualizadoEm,
    itens,
    totais: totaisDoPedido({ itens, ...editaveis }),
    origem: pedido.origem,
    aliexpress: blocoDoAliExpress(pedido.aliexpress, pedido.origem),
    // O rastreio da J&T pelo PacoteVicio (23/11/2026), so o do codigo que esta no pedido.
    rastreioJT: rastreioParaTela(rastreioJTVigente(pedido)),
    // Os avisos ambar do pedido do AliExpress: os mesmos motivos do "!" da lista (atraso, rastreio, situacao la, sem
    // produto, entregue) mais o Virtual pendente, que so a tela do pedido resolve.
    avisos: pedido.aliexpress
      ? [
          ...motivosDoPedido(pedido, itens).alertas,
          // Chegou (no AliExpress ou so pelo rastreio) e falta lancar: o aviso ambar fica so aqui; na lista e a Situacao.
          ...avisosDoPedido({
            entregueEm: pedido.aliexpress.entregueEm ?? entregaPeloRastreio(pedido.aliexpress.pacotes),
            canceladoNoAliExpressEm: pedido.aliexpress.canceladoNoAliExpressEm,
            faltaLancar: ["ENVIADO", "PARCIAL"].includes(pedido.status) ? itens.reduce((soma, item) => soma + faltaLancar(item), 0) : 0,
            virtualErros: pedido.aliexpress.linhas.filter((linha) => linha.virtualErro).length,
            canal: nomeDoCanal(pedido.origem),
          }),
        ]
      : [],
  };
}

/**
 * O prazo de entrega e os motivos do "!" de um pedido (pedido do dono em 29/10/2026), iguais na lista e na tela do
 * pedido. `itens` precisa de quantidade, quantidadeLancada e prazoDias; o AliExpress, de pacotes e linhas.
 */
function motivosDoPedido(pedido, itens) {
  const ali = pedido.aliexpress;
  const jt = rastreioJTVigente(pedido)?.situacao ? rastreioJTVigente(pedido) : null;
  const falta = itens.reduce((soma, item) => soma + faltaLancar(item), 0);
  const entregueJT = jt?.situacao === "delivered" ? (jt.entregueEm ?? jt.situacaoEm ?? new Date()) : null;
  const prazo = prazoDoPedido({
    status: pedido.status,
    enviadoEm: pedido.enviadoEm,
    prazosDosItens: itens.map((item) => item.prazoDias),
    pacotes: ali?.pacotes ?? [],
  });
  // O prazo de CADA item (pedido do dono em 10/12/2026): no AliExpress e no ML, o pacote do item (pela linha que o liga).
  const pacotePorId = new Map((ali?.pacotes ?? []).map((pacote) => [pacote.id, pacote]));
  const pacotesPorItem = {};
  for (const linha of ali?.linhas ?? []) {
    const pacote = pacotePorId.get(linha.pacoteId);
    if (linha.itemId && pacote) (pacotesPorItem[linha.itemId] ??= []).push(pacote);
  }
  const prazos = prazosDosItens({
    status: pedido.status,
    enviadoEm: pedido.enviadoEm,
    itens,
    pacotes: ali?.pacotes ?? [],
    pacotesPorItem,
    entregueEm: ali?.entregueEm ?? entregueJT,
  });
  const atraso = resumoDoAtraso(prazos);
  const alertas = alertasDoPedido({
    status: pedido.status,
    atraso,
    prazoFim: prazo?.fim ?? null,
    entregueEm: ali?.entregueEm ?? entregueJT,
    canceladoNoAliExpressEm: ali?.canceladoNoAliExpressEm ?? null,
    faltaLancar: falta,
    estoqueLancado: itens.some((item) => item.quantidadeLancada > 0),
    linhasPendentes: ali ? pendentesPorAnuncio(ali.linhas, pedido.origem).length : 0,
    ultimosEventos: (ali?.pacotes ?? []).map((pacote) => ({ codigo: pacote.ultimoCodigo, descricao: pacote.ultimoEvento, em: pacote.ultimoEventoEm })),
    statusNoAliExpress: ali?.statusTexto ?? null,
    rastreioLidoEm: ali?.rastreioLidoEm ?? null,
    canal: nomeDoCanal(pedido.origem),
    alertaJT: jt ? alertaDoRastreio(jt) : null,
  });
  const fase = faseDoPedido({
    origem: pedido.origem,
    status: pedido.status,
    faltaLancar: falta,
    entregueEm: ali?.entregueEm ?? entregueJT,
    pacotes: ali?.pacotes ?? [],
    prazoFim: prazo?.fim ?? null,
    rastreioLidoEm: ali?.rastreioLidoEm ?? null,
    statusNoAliExpress: ali?.statusTexto ?? null,
    faseJT: jt ? faseDoRastreio({ situacao: jt.situacao, faltaLancar: falta }) : null,
    itensAtrasados: atraso.itens,
  });
  return { prazo, alertas, fase, prazos, atraso };
}

/** O rastreio da J&T que vale: so o do pedido feito no Rise e do MESMO codigo que esta no pedido (trocado = recomeca). */
function rastreioJTVigente(pedido) {
  const linha = pedido.origem === "RISE" ? pedido.rastreioJT : null;
  return linha && linha.codigo === codigoDaJT(pedido.rastreio) ? linha : null;
}

/** Os enderecos do pedido e do rastreio no canal. ML: a lista de compras (a pagina da compra pede login e muda de formato) e,
 * com codigo dos Correios, o rastreio deles. */
function linksDoCanal(ali, origem) {
  if (origem !== "MERCADO_LIVRE") {
    return {
      linkDoPedido: `https://www.aliexpress.com/p/order/detail.html?orderId=${ali.externoId}`,
      linkDoRastreio: `https://www.aliexpress.com/p/tracking/index.html?tradeOrderId=${ali.externoId}`,
    };
  }
  const correios = (ali.pacotes ?? []).map((pacote) => pacote.codigo).find((codigo) => /^[A-Z]{2}\d{9}[A-Z]{2}$/.test(codigo ?? ""));
  const compras = "https://myaccount.mercadolivre.com.br/my_purchases/list";
  return { linkDoPedido: compras, linkDoRastreio: correios ? `https://rastreamento.correios.com.br/app/index.php?objeto=${correios}` : compras };
}

/**
 * O que junta linhas na tela: no ML, o mesmo anuncio e a mesma opcao (a compra dividida em pacotes traz uma linha por
 * pacote, 26/12/2026); no AliExpress cada linha e uma.
 */
const anuncioDaLinha = (origem) => (linha) => (origem === "MERCADO_LIVRE" ? `${linha.productId}|${linha.skuId ?? ""}` : linha.id);

/** As linhas sem produto, uma por anuncio e opcao (casar uma casa as iguais), com a quantidade somada. */
function pendentesPorAnuncio(linhas, origem) {
  return Object.values(Object.groupBy(linhas.filter((linha) => !linha.itemId), anuncioDaLinha(origem)));
}

/** O que a tela mostra do AliExpress (e da compra do ML): cabecalho, linhas sem produto, opcao e rastreio por item, Virtual pendente. */
function blocoDoAliExpress(ali, origem = "ALIEXPRESS") {
  if (!ali) return null;
  const opcaoPorItem = {};
  const rastreioPorItem = {};
  for (const linha of ali.linhas) {
    if (!linha.itemId) continue;
    if (linha.opcao) opcaoPorItem[linha.itemId] = opcaoPorItem[linha.itemId] ? `${opcaoPorItem[linha.itemId]} · ${linha.opcao}` : linha.opcao;
    if (linha.pacote && !(rastreioPorItem[linha.itemId] ?? []).some((pacote) => pacote.codigo === linha.pacote.codigo)) {
      rastreioPorItem[linha.itemId] = [
        ...(rastreioPorItem[linha.itemId] ?? []),
        {
          codigo: linha.pacote.codigo,
          transportadora: linha.pacote.transportadora,
          ultimoEvento: linha.pacote.ultimoEvento,
          ultimoEventoEm: linha.pacote.ultimoEventoEm,
          previsaoTexto: linha.pacote.previsaoTexto,
          previsao: previsaoEmDatas(linha.pacote.previsaoInicio, linha.pacote.previsaoFim) ?? linha.pacote.previsaoTexto,
        },
      ];
    }
  }
  return {
    numero: ali.externoId,
    loja: ali.loja,
    statusTexto: ali.statusTexto,
    dataDoPedido: ali.dataDoPedido,
    entregueEm: ali.entregueEm,
    canceladoNoAliExpressEm: ali.canceladoNoAliExpressEm,
    canal: nomeDoCanal(origem),
    ...linksDoCanal(ali, origem),
    linhasPendentes: pendentesPorAnuncio(ali.linhas, origem).map((iguais) => {
      const [linha] = iguais;
      const comprada = iguais.reduce((soma, uma) => soma + uma.quantidadeComprada, 0);
      const pago = iguais.reduce((soma, uma) => soma + uma.quantidadeComprada * Number(uma.precoComprado), 0);
      return {
        id: linha.id,
        titulo: linha.titulo,
        opcao: linha.opcao,
        urlDaFoto: linha.urlDaFoto,
        urlDoItem: linha.urlDoItem,
        quantidadeComprada: comprada,
        precoComprado: iguais.length > 1 && comprada ? Math.round((pago / comprada) * 10000) / 10000 : numero(linha.precoComprado),
        productId: linha.productId,
        skuId: linha.skuId,
      };
    }),
    linhaPorItem: Object.fromEntries(ali.linhas.filter((linha) => linha.itemId).map((linha) => [linha.itemId, linha.id])),
    // Fator editavel na tela (pedido do dono em 29/10/2026): so no item que veio de UM anuncio e opcao (duas opcoes que viraram o
    // mesmo produto teriam dois fatores; essas trocam pelo "Trocar produto").
    fatorPorItem: Object.fromEntries(
      Object.entries(Object.groupBy(ali.linhas.filter((linha) => linha.itemId), (linha) => linha.itemId))
        .filter(([, linhas]) => linhas.every((linha) => anuncioDaLinha(origem)(linha) === anuncioDaLinha(origem)(linhas[0]) && linha.fator === linhas[0].fator))
        .map(([itemId, [linha]]) => [itemId, { linhaId: linha.id, fator: linha.fator }]),
    ),
    // "Site do produto" no cartao Fornecedor: a pagina do anuncio de cada linha (pedido do dono em 29/10/2026).
    produtosNoSite: Object.values(Object.groupBy(ali.linhas.filter((linha) => linha.urlDoItem), anuncioDaLinha(origem))).map(([linha]) => ({ titulo: linha.titulo, opcao: linha.opcao, url: linha.urlDoItem })),
    opcaoPorItem,
    rastreioPorItem,
    // Os pacotes do pedido, para o bloco Frete (pedido do dono em 29/10/2026): transportadora, codigo, ultimo evento e
    // previsao em datas; `itens` diz quais produtos foram em cada um (so importa com mais de um pacote).
    pacotes: (ali.pacotes ?? []).map((pacote) => ({
      codigo: pacote.codigo,
      transportadora: pacote.transportadora,
      status: pacote.ultimoEvento,
      statusEm: pacote.ultimoEventoEm ? new Date(pacote.ultimoEventoEm).toISOString() : null,
      previsao: previsaoEmDatas(pacote.previsaoInicio, pacote.previsaoFim) ?? pacote.previsaoTexto,
      itens: [...new Set(ali.linhas.filter((linha) => linha.pacoteId === pacote.id && linha.item).map((linha) => linha.item.produto.sku))],
    })),
    virtualPendentes: ali.linhas.filter((linha) => linha.virtualErro).map((linha) => ({ linhaId: linha.id, titulo: linha.titulo, erro: linha.virtualErro })),
  };
}

const FOTO_PRINCIPAL = { where: { tipo: "IMAGEM", papel: "FOTO" }, orderBy: { ordem: "asc" }, take: 1, select: { arquivo: true } };

const INCLUIR_NO_PEDIDO = {
  fornecedor: {
    // moeda e fator: o PDF do fornecedor estrangeiro sai em ingles e em dolar, sem o fator (pedido do dono em 06/11/2026).
    select: { id: true, nome: true, cnpj: true, contato: true, telefone: true, email: true, prazoEntregaDias: true, condicoesPagamento: true, moedaLista: true, fatorImportacao: true },
  },
  transportadora: { select: { id: true, nome: true, nomeFantasia: true, urlRastreamento: true } },
  // Comprovantes de pagamento (09/11/2026), do mais antigo ao mais novo.
  comprovantes: { orderBy: { enviadoEm: "asc" }, select: { id: true, nomeOriginal: true, enviadoEm: true, enviadoPor: true } },
  // Notas fiscais (11/11/2026), da mais antiga a mais nova.
  notasFiscais: { orderBy: { enviadoEm: "asc" }, select: { id: true, nomeOriginal: true, arquivo: true, numero: true, serie: true, chave: true, emitidaEm: true, valorTotal: true, emitenteNome: true, enviadoEm: true, enviadoPor: true, recebida: { select: { canceladaEm: true } } } },
  itens: {
    orderBy: { ordem: "asc" },
    include: {
      produto: { select: { sku: true, tituloBase: true, tipo: true, estoque: true, localizacao: true, arquivos: FOTO_PRINCIPAL } },
      lancamentos: { where: { desfeitoEm: null }, orderBy: { lancadoEm: "asc" } },
    },
  },
  rastreioJT: true,
  parcelasDoPagamento: { orderBy: { parcela: "asc" } },
  contasAPagar: {
    where: { origem: { in: ["COMPRA", "SITE"] }, status: { not: "CANCELADA" } },
    orderBy: { parcela: "asc" },
    select: { id: true, numero: true, parcela: true, valor: true, valorPago: true, vencimento: true, status: true, valorAConfirmar: true, aviso: true },
  },
  // Pedido importado do AliExpress (spec 2026-10-28): os dados crus, as linhas (casadas e pendentes) e os pacotes.
  aliexpress: {
    include: {
      linhas: { orderBy: { externoLinhaId: "asc" }, include: { pacote: true, item: { select: { produto: { select: { sku: true } } } } } },
      pacotes: { orderBy: { codigo: "asc" } },
    },
  },
};

export async function lerPedido(id) {
  const pedido = await prisma.pedidoDeCompra.findUnique({ where: { id: String(id ?? "") }, include: INCLUIR_NO_PEDIDO });
  return pedido ? pedidoParaTela(pedido) : null;
}

/**
 * Colunas que ordenam a lista (pedido do dono em 07/11/2026: "adicionar filtro a estas colunas"). Total, prazo e
 * quantidade sao calculados por pedido, entao com uma coluna escolhida a lista inteira do filtro vem do banco, ordena em
 * memoria e so depois pagina (sao dezenas de pedidos, nao milhares).
 */
const ORDEM_DOS_PEDIDOS = {
  numero: (linha) => linha.numero,
  criado: (linha) => linha.compradoEm.getTime(),
  fornecedor: (linha) => linha.fornecedor.toLocaleLowerCase("pt-BR"),
  codigo: (linha) => (linha.produtos.length === 1 ? linha.produtos[0].sku : linha.produtos.length ? "~diversos" : null),
  produto: (linha) => (linha.produtos.length === 1 ? linha.produtos[0].nome.toLocaleLowerCase("pt-BR") : linha.produtos.length ? linha.produtos.length : null),
  quantidade: (linha) => linha.produtos.reduce((soma, produto) => soma + (Number(produto.quantidade) || 0), 0),
  total: (linha) => linha.total,
  prazo: (linha) => linha.prazoFimMs,
  situacao: (linha) => ["RASCUNHO", "ENVIADO", "PARCIAL", "FINALIZADO", "CANCELADO"].indexOf(linha.status),
};
export const COLUNAS_DOS_PEDIDOS = Object.keys(ORDEM_DOS_PEDIDOS);

/** O que o `motivosDoPedido` precisa do AliExpress/ML na lista (a linha liga o item ao pacote DELE: prazo por item). */
const ALIEXPRESS_DA_LISTA = {
  select: {
    loja: true,
    dataDoPedido: true,
    statusTexto: true,
    entregueEm: true,
    canceladoNoAliExpressEm: true,
    rastreioLidoEm: true,
    linhas: { select: { id: true, itemId: true, pacoteId: true, productId: true, skuId: true } },
    pacotes: { select: { id: true, codigo: true, previsaoInicio: true, previsaoFim: true, ultimoEvento: true, ultimoCodigo: true, ultimoEventoEm: true } },
  },
};
const RASTREIO_JT_DA_LISTA = { select: { codigo: true, situacao: true, situacaoEm: true, entregueEm: true, eventos: true } };

export const ORIGENS_DO_PEDIDO = ["RISE", "ALIEXPRESS", "MERCADO_LIVRE"];

/**
 * Os numeros dos botoes de filtro da lista. Situacao: um `groupBy` com a busca e a origem. "Pede acao": le so os pedidos
 * a caminho (sem foto nem preco: so o que o `motivosDoPedido` usa) e conta cada acao pelas mesmas regras da linha.
 */
async function contarParaOsFiltros({ doStatus, daOrigem, daBusca, soACaminho }) {
  const [grupos, abertos] = await Promise.all([
    prisma.pedidoDeCompra.groupBy({ by: ["status"], where: { AND: [daOrigem, daBusca] }, _count: { _all: true } }),
    prisma.pedidoDeCompra.findMany({
      where: { AND: [doStatus, daOrigem, daBusca, soACaminho] },
      select: {
        status: true,
        origem: true,
        enviadoEm: true,
        rastreio: true,
        itens: { select: { id: true, quantidade: true, quantidadeLancada: true, prazoDias: true } },
        rastreioJT: RASTREIO_JT_DA_LISTA,
        aliexpress: ALIEXPRESS_DA_LISTA,
      },
    }),
  ]);
  const acao = Object.fromEntries(ACOES_DO_PEDIDO.map((uma) => [uma, 0]));
  for (const pedido of abertos) {
    const { atraso, fase, alertas } = motivosDoPedido(pedido, pedido.itens);
    for (const uma of acoesDoPedido({ origem: pedido.origem, atraso, fase, alertas })) acao[uma] += 1;
  }
  return { status: Object.fromEntries(grupos.map((grupo) => [grupo.status, grupo._count._all])), acao };
}

/**
 * A lista de pedidos de compra. Filtros: situacao (`status`), busca, origem e "Pede acao" (`acao`: atrasados, aguardando
 * conferencia, com alerta, sem prazo; pedido do dono em 10/12/2026). Os de "Pede acao" somam entre si e sao calculados
 * por pedido (prazo de cada item, rastreio), entao filtram em memoria como a ordenacao; so existem no pedido a caminho,
 * e e so esse conjunto que vem do banco. Com `contar`, devolve tambem `contagens` (por situacao e por acao) para os
 * botoes de filtro: a de situacao ignora o filtro de situacao e a de acao ignora o de acao, senao o botao so contaria o
 * que ja esta marcado.
 */
export async function listarPedidos({ status, busca, acao = [], origem = [], contar = false, pagina = 1, porPagina = 25, ordenar = null, direcao = "asc" } = {}) {
  const chave = ORDEM_DOS_PEDIDOS[ordenar] ? ordenar : null;
  const acoes = [acao ?? []].flat().filter((valor) => ACOES_DO_PEDIDO.includes(valor));
  const origens = [origem ?? []].flat().filter((valor) => ORIGENS_DO_PEDIDO.includes(valor));
  const texto = String(busca ?? "").trim();
  // O numero do pedido e Int: o numero do AliExpress (16 digitos) estouraria a consulta, e nao e numero de pedido do Rise.
  const numeroBuscado = /^(pc-?)?\d{1,9}$/i.test(texto) ? Number(texto.replace(/\D/g, "")) : null;
  const doStatus = status?.length ? { status: { in: status } } : {};
  const daOrigem = origens.length ? { origem: { in: origens } } : {};
  const soACaminho = { status: { in: STATUS_A_CAMINHO } };
  const daBusca = {
    ...(texto
      ? {
          OR: [
            { fornecedor: { nome: { contains: texto, mode: "insensitive" } } },
            ...(numeroBuscado ? [{ numero: numeroBuscado }] : []),
            ...(/^\d{6,}$/.test(texto) ? [{ aliexpress: { externoId: { contains: texto } } }] : []),
            // Pelo produto (pedido do dono em 29/10/2026): codigo ou nome do Rise nos itens, nome e codigo no fornecedor,
            // e o titulo do item do AliExpress ainda sem produto.
            { itens: { some: { produto: { sku: { contains: texto, mode: "insensitive" } } } } },
            { itens: { some: { produto: { tituloBase: { contains: texto, mode: "insensitive" } } } } },
            { itens: { some: { nomeNoFornecedor: { contains: texto, mode: "insensitive" } } } },
            { itens: { some: { codigoNoFornecedor: { contains: texto, mode: "insensitive" } } } },
            { aliexpress: { linhas: { some: { titulo: { contains: texto, mode: "insensitive" } } } } },
            // Pelo rastreio (pedido do dono em 11/11/2026): o digitado no pedido, os pacotes do AliExpress e o envio do ML
            // (o mesmo pacote em dois pedidos do AliExpress traz os dois). E pela nota fiscal: numero e chave lidos do XML.
            { rastreio: { contains: texto, mode: "insensitive" } },
            { aliexpress: { pacotes: { some: { OR: [{ codigo: { contains: texto, mode: "insensitive" } }, { codigoOrigem: { contains: texto, mode: "insensitive" } }] } } } },
            { notasFiscais: { some: { OR: [{ numero: texto.replace(/^0+(?=\d)/, "") }, { chave: { contains: texto.replace(/\s/g, "") } }] } } },
          ],
        }
      : {}),
  };
  // "Pede acao" so existe no pedido a caminho: com ele ligado, so esse conjunto (dezenas) vem do banco.
  const where = { AND: [doStatus, daOrigem, daBusca, ...(acoes.length ? [soACaminho] : [])] };
  const emMemoria = Boolean(chave) || acoes.length > 0;
  const [contados, pedidos, contagens] = await Promise.all([
    prisma.pedidoDeCompra.count({ where }),
    prisma.pedidoDeCompra.findMany({
      where,
      orderBy: { numero: "desc" },
      ...(emMemoria ? {} : { skip: (Math.max(1, pagina) - 1) * porPagina, take: porPagina }),
      include: {
        fornecedor: { select: { nome: true } },
        itens: { orderBy: { ordem: "asc" }, select: { id: true, quantidade: true, quantidadeLancada: true, prazoDias: true, precoUnitario: true, ipiPercentual: true, produto: { select: { sku: true, tituloBase: true, arquivos: { where: { tipo: "IMAGEM", papel: "FOTO" }, orderBy: { ordem: "asc" }, take: 1, select: { arquivo: true } } } } } },
        rastreioJT: RASTREIO_JT_DA_LISTA,
        aliexpress: ALIEXPRESS_DA_LISTA,
      },
    }),
    contar ? contarParaOsFiltros({ doStatus, daOrigem, daBusca, soACaminho }) : null,
  ]);
  const calculadas = pedidos.map((pedido) => {
    const { prazo, alertas, fase, prazos, atraso } = motivosDoPedido(pedido, pedido.itens);
    return {
      id: pedido.id,
      numero: pedido.numero,
      codigo: numeroDoPedido(pedido.numero),
      fornecedor: pedido.fornecedor.nome,
      status: pedido.status,
      itens: pedido.itens.length,
      // Coluna Produtos (pedido do dono em 29/10/2026): nome e codigo do Rise; com varios, a tela abre a lista.
      // A foto (miniatura com zoom na janela dos produtos, pedido do dono em 07/11/2026). O prazo e o que falta de
      // cada item (10/12/2026): a janela dos produtos diz QUAIS itens atrasaram.
      produtos: pedido.itens.map((item, indice) => ({
        sku: item.produto.sku,
        nome: item.produto.tituloBase,
        quantidade: item.quantidade,
        foto: item.produto.arquivos?.[0] ? urlDe(item.produto.sku, "IMAGEM", item.produto.arquivos[0].arquivo) : null,
        falta: prazos[indice].falta,
        prazo: prazos[indice].fim ? formatarDataCurta(prazos[indice].fim) : null,
        prazoFaltam: prazos[indice].faltam,
        atrasado: prazos[indice].atrasado,
        semPrazo: prazos[indice].semPrazo,
      })),
      total: totaisDoPedido({
        itens: pedido.itens.map((item) => ({ ...item, precoUnitario: numero(item.precoUnitario), ipiPercentual: numero(item.ipiPercentual) })),
        icmsSt: numero(pedido.icmsSt),
        descontoTipo: pedido.descontoTipo,
        descontoValor: numero(pedido.descontoValor),
        frete: numero(pedido.frete),
        imposto: numero(pedido.imposto),
      }).total,
      enviadoEm: pedido.enviadoEm,
      // Coluna "Criado em" (pedido do dono em 27/12/2026): no importado (AliExpress, ML) vale o dia da COMPRA, nao o da leitura.
      compradoEm: pedido.aliexpress?.dataDoPedido ?? pedido.criadoEm,
      atualizadoEm: pedido.atualizadoEm,
      origem: pedido.origem,
      loja: pedido.aliexpress?.loja ?? null,
      aCaminho: STATUS_A_CAMINHO.includes(pedido.status),
      prazo: prazo?.texto ?? null,
      // A coluna ordena pelo vencimento que pede acao primeiro: o do item atrasado mais antigo, senao o fim do pedido.
      prazoFimMs: (atraso.maisAntigo ?? prazo?.fim) ? new Date(atraso.maisAntigo ?? prazo.fim).getTime() : null,
      // Dias que faltam so no pedido a caminho (ENVIADO/PARCIAL): no fechado o prazo ja nao conta (07/11/2026).
      prazoFaltam: prazo?.fim && STATUS_A_CAMINHO.includes(pedido.status) ? diasAte(prazo.fim) : null,
      // O atraso por item (10/12/2026): quantos itens passaram do proprio prazo, ha quantos dias e desde quando.
      atrasoItens: atraso.itens,
      atrasoDias: atraso.maisAntigo ? -diasAte(atraso.maisAntigo) : null,
      atrasoDesde: atraso.maisAntigo ? formatarDataCurta(atraso.maisAntigo) : null,
      acoes: acoesDoPedido({ origem: pedido.origem, atraso, fase, alertas }),
      alertas,
      fase,
    };
  });
  const todas = acoes.length ? calculadas.filter((linha) => linha.acoes.some((uma) => acoes.includes(uma))) : calculadas;
  const total = acoes.length ? todas.length : contados;
  const extra = contagens ? { contagens } : {};
  if (!emMemoria) return { total, linhas: todas, ...extra };
  const inicio = (Math.max(1, pagina) - 1) * porPagina;
  if (!chave) return { total, linhas: todas.slice(inicio, inicio + porPagina), ...extra };
  // Vazio sempre no fim, nas duas direcoes; empate desfeito pelo numero mais novo primeiro.
  const valor = ORDEM_DOS_PEDIDOS[chave];
  const sinal = direcao === "desc" ? -1 : 1;
  todas.sort((a, b) => {
    const [x, y] = [valor(a), valor(b)];
    if (x === null || x === undefined) return y === null || y === undefined ? b.numero - a.numero : 1;
    if (y === null || y === undefined) return -1;
    if (typeof x === "number" && typeof y === "number") {
      if (x !== y) return (x - y) * sinal;
    } else {
      const comparado = String(x).localeCompare(String(y), "pt-BR", { numeric: true });
      if (comparado) return comparado * sinal;
    }
    return b.numero - a.numero;
  });
  return { total, linhas: todas.slice(inicio, inicio + porPagina), ...extra };
}

export async function contarPedidosPorStatus() {
  const grupos = await prisma.pedidoDeCompra.groupBy({ by: ["status"], _count: { _all: true } });
  const contagem = { RASCUNHO: 0, ENVIADO: 0, PARCIAL: 0, FINALIZADO: 0, CANCELADO: 0 };
  for (const grupo of grupos) contagem[grupo.status] = grupo._count._all;
  return contagem;
}

/** Um pedido novo para o fornecedor; se ja ha rascunho dele, devolve o rascunho (um por fornecedor). */
export async function criarPedido(fornecedorId) {
  const fornecedor = await prisma.fornecedor.findUnique({ where: { id: String(fornecedorId ?? "") }, select: { id: true } });
  if (!fornecedor) return { ok: false, erro: "Fornecedor não encontrado." };
  const pedido = await prisma.$transaction((tx) => rascunhoDoFornecedor(tx, fornecedor.id));
  return { ok: true, pedidoId: pedido.id, numero: pedido.numero, jaExistia: !pedido.criado };
}

/** "+ Adicionar outro item": so em rascunho. Usa o vinculo do produto com o fornecedor do pedido, quando existe. */
export async function adicionarItem(pedidoId, produtoId) {
  const pedido = await prisma.pedidoDeCompra.findUnique({
    where: { id: String(pedidoId ?? "") },
    include: { fornecedor: { select: { nome: true, prazoEntregaDias: true } } },
  });
  if (!pedido) return { ok: false, erro: "Pedido não encontrado." };
  if (pedido.status !== "RASCUNHO") return { ok: false, erro: "Pedido já enviado: não aceita item novo." };
  const produto = await prisma.produto.findUnique({ where: { id: String(produtoId ?? "") }, select: { id: true, tipo: true } });
  if (!produto) return { ok: false, erro: "Produto não encontrado." };
  if (produto.tipo === "COMPOSICAO") return { ok: false, erro: "Kit não entra em pedido de compra: compre as peças." };

  const vinculo = await prisma.produtoFornecedor.findFirst({
    where: { produtoId: produto.id, fornecedorId: pedido.fornecedorId },
    orderBy: [{ padrao: "desc" }, { criadoEm: "asc" }],
  });
  const preco = vinculo ? await precoDoVinculo(vinculo, pedido.fornecedor.nome) : { precoUnitario: null, ipiPercentual: 0 };

  try {
    const maiorOrdem = await prisma.itemDoPedidoDeCompra.aggregate({ where: { pedidoId: pedido.id }, _max: { ordem: true } });
    const item = await prisma.itemDoPedidoDeCompra.create({
      data: {
        pedidoId: pedido.id,
        produtoId: produto.id,
        vinculoId: vinculo?.id ?? null,
        nomeNoFornecedor: vinculo?.descricao ?? null,
        codigoNoFornecedor: vinculo?.codigo ?? null,
        link: vinculo?.link ?? null,
        quantidade: 1,
        fator: fatorDoItem(vinculo),
        precoUnitario: preco.precoUnitario,
        ipiPercentual: preco.ipiPercentual,
        prazoDias: pedido.fornecedor.prazoEntregaDias,
        ordem: (maiorOrdem._max.ordem ?? -1) + 1,
      },
    });
    return { ok: true, itemId: item.id };
  } catch (erro) {
    if (erro?.code === "P2002") return { ok: false, erro: "Este produto já está no pedido." };
    return { ok: false, erro: `Não foi possível adicionar: ${erro.message}` };
  }
}

/** A busca do "+ Adicionar outro item": nome, codigo do Rise e codigo/nome no fornecedor do pedido. */
export async function buscarItensParaPedido(pedidoId, texto) {
  const termo = String(texto ?? "").trim();
  if (termo.length < 2) return [];
  const pedido = await prisma.pedidoDeCompra.findUnique({
    where: { id: String(pedidoId ?? "") },
    select: { fornecedorId: true, itens: { select: { produtoId: true } } },
  });
  if (!pedido) return [];
  const contem = { contains: termo, mode: "insensitive" };
  const produtos = await prisma.produto.findMany({
    where: {
      tipo: "SIMPLES",
      ativo: true,
      OR: [
        { sku: contem },
        { tituloBase: contem },
        { fornecedores: { some: { fornecedorId: pedido.fornecedorId, OR: [{ codigo: contem }, { descricao: contem }] } } },
      ],
    },
    orderBy: { sku: "asc" },
    take: 20,
    select: {
      id: true,
      sku: true,
      tituloBase: true,
      arquivos: FOTO_PRINCIPAL,
      fornecedores: { where: { fornecedorId: pedido.fornecedorId }, orderBy: { padrao: "desc" }, take: 1, select: { codigo: true, descricao: true } },
    },
  });
  const noPedido = new Set(pedido.itens.map((item) => item.produtoId));
  return produtos.map((produto) => ({
    produtoId: produto.id,
    sku: produto.sku,
    nome: produto.tituloBase,
    foto: produto.arquivos[0] ? urlDe(produto.sku, "IMAGEM", produto.arquivos[0].arquivo) : null,
    vinculo: produto.fornecedores[0] ?? null,
    jaNoPedido: noPedido.has(produto.id),
  }));
}

/** O que ainda muda no pedido finalizado. */
const CAMPOS_DO_PAGAMENTO = new Set(["formaPagamento", "entrada", "parcelas", "parcelasDoPagamento"]);

const SO_QUEM_VE_CUSTO_POE_PIX = "Só quem vê o preço de compra pode mudar para Pix um pedido com parcelas. Recarregue o pedido para ver a forma atual.";

/** Recusa depois de ja ter escrito: so um erro lancado desfaz a transacao. */
class PedidoRecusado extends Error {}

/** O que `erroDasParcelasDoPedido` le, como esta no banco. */
const PARA_CONFERIR_O_PAGAMENTO = {
  origem: true, icmsSt: true, descontoTipo: true, descontoValor: true, frete: true, imposto: true, entrada: true,
  itens: { select: { quantidade: true, precoUnitario: true, ipiPercentual: true } },
  parcelasDoPagamento: { orderBy: { parcela: "asc" } },
};

/**
 * As linhas e a quantidade de parcelas que ficam no pedido. Quem so manda a quantidade ou a forma (a tela, o MCP) nao
 * conhece as linhas: mudou uma das duas, os prazos gravados ja nao descrevem o pagamento e saem, sem inventar outros.
 * `linhas` nulo = nao mexer nelas.
 *
 * Quem nao ve custo nunca as solta: a tela dessa pessoa recebe as linhas sem valor e pode estar aberta desde antes de o
 * dono mudar o pagamento. A quantidade dela e ignorada, e o Pix (que as soltaria) recusa.
 */
function pagamentoNovo(dados, atual, veCusto) {
  // Na compra de site a linha guarda como ela foi paga, e quem a muda e o "Como foi paga" (Contas a pagar).
  if (atual.origem !== "RISE") return { linhas: null, parcelas: dados.parcelas === undefined ? undefined : (dados.parcelas ?? 1) };
  const gravadas = linhasDoPagamento(atual.parcelasDoPagamento);
  if (!veCusto && gravadas.length > 0) {
    if (dados.formaPagamento === "PIX" && atual.formaPagamento !== "PIX") return { erro: SO_QUEM_VE_CUSTO_POE_PIX };
    return { linhas: null, parcelas: gravadas.length };
  }
  let linhas = null;
  if (dados.parcelasDoPagamento) {
    const forma = dados.formaPagamento === undefined ? atual.formaPagamento : dados.formaPagamento;
    linhas = dados.parcelasDoPagamento.map(({ cartaoId, ...linha }, i) => {
      // Quem nao manda o cartao nao o conhece: vale o que a mesma parcela ja tinha. Fora do cartao a escolha nao serve.
      const cartao = cartaoId === undefined ? gravadas[i]?.cartaoId : cartaoId;
      return { parcela: i + 1, ...linha, ...(forma === "CARTAO" && cartao && { cartaoId: cartao }) };
    });
  }
  else if (gravadas.length > 0) {
    const outraQuantidade = dados.parcelas !== undefined && (dados.parcelas ?? 1) !== atual.parcelas;
    const virouPix = dados.formaPagamento === "PIX" && atual.formaPagamento !== "PIX";
    if (outraQuantidade || virouPix) linhas = [];
  }
  if (linhas && JSON.stringify(linhas) === JSON.stringify(gravadas)) linhas = null;

  const ficam = linhas ?? gravadas;
  let parcelas;
  if (ficam.length > 0) parcelas = ficam.length;
  else if (dados.formaPagamento === "PIX") parcelas = 1;
  else if (dados.parcelas !== undefined) parcelas = dados.parcelas ?? 1;
  else if (linhas) parcelas = 1;
  return { linhas, parcelas };
}

/**
 * Salvar o pedido. Em RASCUNHO grava tudo (os itens que nao vieram saem; a ordem e a da lista). Depois de ENVIADO o
 * PDF ja foi ao fornecedor: so prazo dos itens, frete, rastreio, proposta, observacoes e o pagamento (entrada, forma e
 * parcelas, que costumam se definir depois do envio) mudam, e o resto recebido e ignorado. FINALIZADO aceita so o
 * pagamento (PC-0026 foi finalizado sem a forma) e CANCELADO recusa. As contas a pagar acompanham na mesma transacao.
 *
 * `veCusto` vem de quem conferiu o acesso (a acao, o MCP), nunca de dentro da `entrada`, que o navegador escreve.
 */
export async function salvarPedido(id, entrada, { veCusto = true } = {}) {
  const conferido = conferirPedido(entrada);
  if (!conferido.ok) return conferido;
  const { dados, desconto } = conferido;
  const pedidoId = String(id ?? "");

  // A proposta nova sai do lote ANTES da transacao (nome novo, nunca sobrescreve); a antiga so e apagada depois do commit.
  let propostaNova = null;
  const temporaria = entrada?.propostaTemporaria;
  if (temporaria?.nome) {
    try {
      propostaNova = { nome: await moverPropostaParaPedido(pedidoId, temporaria.lote, temporaria.nome), nomeOriginal: temporaria.nomeOriginal ?? null };
    } catch (erro) {
      return { ok: false, erro: `Não foi possível guardar a proposta: ${erro.message}` };
    }
  }
  const removerProposta = entrada?.removerProposta === true;

  let propostaAntiga = null;
  try {
    const resultado = await prisma.$transaction(async (tx) => {
      const [linha] = await tx.$queryRaw`SELECT "status"::text AS "status", "propostaArquivo" FROM "PedidoDeCompra" WHERE "id" = ${pedidoId} FOR UPDATE`;
      if (!linha) return { ok: false, erro: "Pedido não encontrado." };
      if (linha.status === "CANCELADO") return { ok: false, erro: "Pedido fechado: não muda mais." };
      if (linha.status === "FINALIZADO" && Object.keys(entrada ?? {}).some((campo) => entrada[campo] !== undefined && !CAMPOS_DO_PAGAMENTO.has(campo))) {
        return { ok: false, erro: "Pedido finalizado: só o pagamento pode mudar." };
      }
      const rascunho = linha.status === "RASCUNHO";
      const atual = await tx.pedidoDeCompra.findUnique({
        where: { id: pedidoId },
        select: { origem: true, entrada: true, formaPagamento: true, parcelas: true, parcelasDoPagamento: { orderBy: { parcela: "asc" } } },
      });

      const { linhas, parcelas, erro: recusa } = pagamentoNovo(dados, atual, veCusto);
      if (recusa) return { ok: false, erro: recusa };
      const cartoes = [...new Set((linhas ?? []).map((nova) => nova.cartaoId).filter(Boolean))];
      if (cartoes.length > 0 && (await tx.cartaoDeCredito.count({ where: { id: { in: cartoes } } })) < cartoes.length) {
        return { ok: false, erro: "Cartão não encontrado." };
      }

      const pedido = {};
      if (propostaNova || removerProposta) {
        propostaAntiga = linha.propostaArquivo;
        pedido.propostaArquivo = propostaNova?.nome ?? null;
        pedido.propostaNomeOriginal = propostaNova?.nomeOriginal ?? null;
      }
      const definir = (campo, valor) => {
        if (valor !== undefined) pedido[campo] = valor;
      };
      definir("transportadoraId", dados.transportadoraId);
      definir("transportadoraNome", dados.transportadoraNome);
      definir("fretePorConta", dados.fretePorConta);
      definir("rastreio", dados.rastreio);
      definir("propostaNumero", dados.propostaNumero);
      definir("observacoes", dados.observacoes);
      definir("observacoesFornecedor", dados.observacoesFornecedor);
      // A entrada pode ser paga depois de o pedido sair: muda ate no finalizado.
      if (dados.entrada !== undefined) pedido.entrada = dados.entrada ?? 0;
      // A forma e as parcelas tambem (pedido do dono em 10/11/2026: o pedido saiu do rascunho sem a forma marcada e o
      // pagamento so se definiu depois do envio). O PDF e montado na hora, entao passa a trazer a condicao nova.
      definir("formaPagamento", dados.formaPagamento);
      definir("parcelas", parcelas);
      if (rascunho) {
        if (dados.icmsSt !== undefined) pedido.icmsSt = dados.icmsSt ?? 0;
        if (dados.frete !== undefined) pedido.frete = dados.frete ?? 0;
        if (desconto) {
          pedido.descontoTipo = desconto.valor ? desconto.tipo : null;
          pedido.descontoValor = desconto.valor;
        }
      }
      // Transportadora do cadastro tira o texto livre.
      if (pedido.transportadoraId) pedido.transportadoraNome = null;
      await tx.pedidoDeCompra.update({ where: { id }, data: pedido });
      if (linhas) {
        await tx.parcelaDoPedidoDeCompra.deleteMany({ where: { pedidoId } });
        await tx.parcelaDoPedidoDeCompra.createMany({ data: linhas.map((nova) => ({ ...nova, pedidoId, vencimento: colunaDate(nova.vencimento) })) });
      }

      if (dados.itens) {
        const atuais = await tx.itemDoPedidoDeCompra.findMany({
          where: { pedidoId: id },
          select: { id: true, fator: true, quantidadeLancada: true, _count: { select: { linhasAliExpress: true } } },
        });
        const recebidos = new Map(dados.itens.map((item, indice) => [item.id, { ...item, ordem: indice }]));
        for (const atual of atuais) {
          const item = recebidos.get(atual.id);
          if (!item) {
            if (rascunho) await tx.itemDoPedidoDeCompra.delete({ where: { id: atual.id } });
            continue;
          }
          const data = { prazoDias: item.prazoDias ?? null };
          /*
            FATOR DO ITEM (pedido do dono em 22/11/2026): o item copia o fator do vinculo quando nasce, e o cabo flat do
            PC-0024 entrou com 1 antes de o dono pôr 5 no produto (lancaria 5 m em vez de 25). Muda em qualquer pedido
            aberto, mas so enquanto nada foi lancado (o estoque ja lancado foi multiplicado pelo fator antigo) e nunca no
            item do AliExpress, cujas linhas ja convertem para unidades do Rise e ficam com 1.
          */
          if (item.fator != null && item.fator !== atual.fator && atual.quantidadeLancada === 0 && atual._count.linhasAliExpress === 0) {
            data.fator = item.fator;
          }
          if (rascunho) {
            // Campo de preco AUSENTE (quem nao ve custo) mantem o gravado; vazio de proposito vira null.
            Object.assign(data, {
              quantidade: item.quantidade,
              ...(item.precoUnitario !== undefined ? { precoUnitario: item.precoUnitario } : {}),
              ...(item.ipiPercentual !== undefined ? { ipiPercentual: item.ipiPercentual ?? 0 } : {}),
              ordem: item.ordem,
              ...(item.nomeNoFornecedor !== undefined ? { nomeNoFornecedor: item.nomeNoFornecedor } : {}),
              ...(item.codigoNoFornecedor !== undefined ? { codigoNoFornecedor: item.codigoNoFornecedor } : {}),
              ...(item.observacao !== undefined ? { observacao: item.observacao } : {}),
            });
          }
          await tx.itemDoPedidoDeCompra.update({ where: { id: atual.id }, data });
        }
      }

      // So quem mexeu no pagamento e barrado: a tela manda tudo a cada Salvar, e o rastreio nao pode esperar a conta
      // fechar. No rascunho a entrada costuma vir antes dos precos, com as linhas junto: com o total ainda em zero nao ha
      // contra o que conferir, e quem confere e o envio.
      const mudouAEntrada = pedido.entrada !== undefined && pedido.entrada !== Number(atual.entrada);
      if (linhas?.length || (mudouAEntrada && !rascunho)) {
        const gravado = await tx.pedidoDeCompra.findUnique({ where: { id: pedidoId }, select: PARA_CONFERIR_O_PAGAMENTO });
        const erro = rascunho && totaisDoPedido(gravado).total === 0 ? null : erroDasParcelasDoPedido(gravado);
        if (erro) throw new PedidoRecusado(erro);
      }
      // Rascunho nao tem conta a criar, e a que ja foi paga espera o novo envio.
      if (!rascunho) await sincronizarContasDoPedidoDeCompra(pedidoId, tx);
      return { ok: true };
    });
    if (!resultado.ok) {
      if (propostaNova) await apagarPropostaDoPedido(pedidoId, propostaNova.nome).catch(() => {});
      return resultado;
    }
    if (propostaAntiga && propostaAntiga !== propostaNova?.nome) {
      await apagarPropostaDoPedido(pedidoId, propostaAntiga).catch((erro) => console.error("[compras] proposta antiga não apagada:", erro.message));
    }
    return resultado;
  } catch (erro) {
    if (propostaNova) await apagarPropostaDoPedido(pedidoId, propostaNova.nome).catch(() => {});
    return { ok: false, erro: erro instanceof PedidoRecusado ? erro.message : `Não foi possível salvar: ${erro.message}` };
  }
}

/**
 * Exclui o pedido (pedido do dono em 26/10/2026: lixeira na lista). So rascunho e cancelado: o enviado conta como
 * estoque a caminho (cancele antes), e o parcial e o finalizado guardam o historico do estoque que foi lancado.
 * Leva junto os itens e o arquivo da proposta.
 */
export async function excluirPedido(id) {
  const pedidoId = String(id ?? "");
  try {
    const resultado = await prisma.$transaction(async (tx) => {
      const [linha] = await tx.$queryRaw`SELECT "status"::text AS "status", "numero", "origem"::text AS "origem" FROM "PedidoDeCompra" WHERE "id" = ${pedidoId} FOR UPDATE`;
      if (!linha) return { ok: false, erro: "Pedido não encontrado. Ele pode já ter sido excluído." };
      // Importado (AliExpress, Mercado Livre) nao se apaga: a proxima leitura o recriaria; cancelado fica no historico.
      if (linha.origem !== "RISE") return { ok: false, erro: "Pedido importado não se apaga: a próxima leitura o recriaria." };
      if (!PODE_EXCLUIR.includes(linha.status)) {
        return {
          ok: false,
          erro: linha.status === "ENVIADO" ? "Pedido enviado: cancele antes de excluir." : "Pedido com estoque lançado não é excluído: ele guarda o histórico.",
        };
      }
      const vivos = await tx.lancamentoDoItemDeCompra.count({ where: { item: { pedidoId }, desfeitoEm: null } });
      if (vivos) return { ok: false, erro: "Pedido com estoque lançado não é excluído: ele guarda o histórico." };
      // Sem o pedido, ninguem mais acerta a conta que ja teve pagamento: ela se encerra antes, como no cancelamento.
      if (linha.status === "RASCUNHO") {
        await tx.pedidoDeCompra.update({ where: { id: pedidoId }, data: { status: "CANCELADO" } });
        await sincronizarContasDoPedidoDeCompra(pedidoId, tx);
      }
      await soltarNotas(tx, { pedidoId });
      await tx.pedidoDeCompra.delete({ where: { id: pedidoId } });
      return { ok: true, numero: linha.numero };
    });
    if (resultado.ok) await apagarPastaDoPedido(pedidoId).catch((erro) => console.error("[compras] pasta do pedido não apagada:", erro.message));
    return resultado;
  } catch (erro) {
    return { ok: false, erro: `Não foi possível excluir: ${erro.message}` };
  }
}

/** Cada uma so mexe no pedido que e dela: a do fornecedor nao toca na compra de site, e vice-versa. */
async function sincronizarContas(pedidoId, tx) {
  await sincronizarContasDoPedidoDeCompra(pedidoId, tx);
  await sincronizarContaDoSite(pedidoId, tx);
}

/** As mudancas de situacao que o dono faz pela tela. PARCIAL <-> ENVIADO e so pelo lancamento (lancamento.js). */
const PELO_DONO = { RASCUNHO: ["ENVIADO", "CANCELADO"], ENVIADO: ["RASCUNHO", "FINALIZADO", "CANCELADO"], PARCIAL: ["FINALIZADO"] };

export async function mudarStatus(id, para) {
  try {
    return await prisma.$transaction(async (tx) => {
      const [linha] = await tx.$queryRaw`SELECT "status"::text AS "status", "fornecedorId" FROM "PedidoDeCompra" WHERE "id" = ${String(id ?? "")} FOR UPDATE`;
      if (!linha) return { ok: false, erro: "Pedido não encontrado." };
      if (!podeIrPara(linha.status, para) || !(PELO_DONO[linha.status] ?? []).includes(para)) {
        return { ok: false, erro: "Esta mudança de situação não é permitida." };
      }
      const itens = await tx.itemDoPedidoDeCompra.findMany({
        where: { pedidoId: id },
        select: { precoUnitario: true, produto: { select: { sku: true } }, lancamentos: { where: { desfeitoEm: null }, select: { id: true } } },
      });
      const agora = new Date();
      if (para === "ENVIADO") {
        if (itens.length === 0) return { ok: false, erro: "Pedido sem itens." };
        const semPreco = itens.filter((item) => item.precoUnitario === null).map((item) => item.produto.sku);
        if (semPreco.length) return { ok: false, erro: `Item sem preço: ${semPreco.join(", ")}.` };
        const naoFecha = erroDasParcelasDoPedido(await tx.pedidoDeCompra.findUnique({ where: { id }, select: PARA_CONFERIR_O_PAGAMENTO }));
        if (naoFecha) return { ok: false, erro: naoFecha };
        await tx.pedidoDeCompra.update({ where: { id }, data: { status: "ENVIADO", enviadoEm: agora } });
      } else if (para === "RASCUNHO") {
        // Voltar para rascunho (pedido do dono em 11/11/2026): corrigir quantidade ou preco de um pedido ja enviado e
        // mandar o PDF de novo. So sem estoque lancado (o lancamento guarda a quantidade daquela epoca) e nunca no do
        // AliExpress (la "enviado" e "comprado no site"). Sob a trava do fornecedor, como rascunhoDoFornecedor: nunca
        // dois rascunhos do mesmo fornecedor, senao a reposicao automatica escolheria um deles sem o dono saber.
        if (itens.some((item) => item.lancamentos.length)) return { ok: false, erro: "Já há estoque lançado: o pedido não volta para rascunho." };
        const doAliExpress = await tx.pedidoAliExpress.count({ where: { pedidoId: id } });
        if (doAliExpress) return { ok: false, erro: "Pedido importado do AliExpress ou do Mercado Livre não volta para rascunho." };
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`compras.rascunho.${linha.fornecedorId}`}))`;
        const outro = await tx.pedidoDeCompra.findFirst({ where: { fornecedorId: linha.fornecedorId, status: "RASCUNHO", origem: "RISE" }, select: { numero: true } });
        if (outro) return { ok: false, erro: `${numeroDoPedido(outro.numero)} já é o rascunho deste fornecedor: envie ou exclua esse antes.` };
        await tx.pedidoDeCompra.update({ where: { id }, data: { status: "RASCUNHO", enviadoEm: null } });
      } else if (para === "CANCELADO") {
        if (itens.some((item) => item.lancamentos.length)) return { ok: false, erro: "Já há estoque lançado: finalize o pedido." };
        await tx.pedidoDeCompra.update({ where: { id }, data: { status: "CANCELADO", canceladoEm: agora } });
      } else {
        await tx.pedidoDeCompra.update({ where: { id }, data: { status: "FINALIZADO", finalizadoEm: agora } });
      }
      await sincronizarContas(id, tx);
      return { ok: true };
    });
  } catch (erro) {
    return { ok: false, erro: `Não foi possível mudar a situação: ${erro.message}` };
  }
}

/**
 * "Reabrir pedido" (pedido do dono em 02/12/2026: finalizou o PC-0043 por engano e nao tinha como desfazer o lancamento).
 * O Finalizado volta a Entrega parcial quando ha estoque lancado (dali o Desfazer funciona) e a Enviado quando nao ha.
 * Fica fora do PROXIMOS_STATUS de proposito: o MCP e a importacao do AliExpress/ML continuam tratando o Finalizado como
 * fechado; so a tela, com o pop-up, reabre.
 */
export async function reabrirPedido(id) {
  try {
    return await prisma.$transaction(async (tx) => {
      const [linha] = await tx.$queryRaw`SELECT "status"::text AS "status" FROM "PedidoDeCompra" WHERE "id" = ${String(id ?? "")} FOR UPDATE`;
      if (!linha) return { ok: false, erro: "Pedido não encontrado." };
      if (linha.status !== "FINALIZADO") return { ok: false, erro: "Só se reabre pedido finalizado." };
      const vivos = await tx.lancamentoDoItemDeCompra.count({ where: { item: { pedidoId: id }, desfeitoEm: null } });
      const status = vivos ? "PARCIAL" : "ENVIADO";
      await tx.pedidoDeCompra.update({ where: { id }, data: { status, finalizadoEm: null } });
      await sincronizarContas(id, tx);
      return { ok: true, status };
    });
  } catch (erro) {
    return { ok: false, erro: `Não foi possível reabrir: ${erro.message}` };
  }
}

// ---- Comprovantes de pagamento (pedido do dono em 09/11/2026) ----

/** A lista de comprovantes do pedido, para a tela (do mais antigo ao mais novo). */
async function comprovantesDoPedido(pedidoId) {
  return prisma.comprovanteDePagamentoCompra.findMany({
    where: { pedidoId },
    orderBy: { enviadoEm: "asc" },
    select: { id: true, nomeOriginal: true, enviadoEm: true, enviadoPor: true },
  });
}

/**
 * Anexa um comprovante ao pedido, em qualquer situacao (o pagamento costuma vir depois de enviado). Grava o arquivo e depois
 * a linha; se a linha falhar, o arquivo sai. Devolve a lista atualizada.
 */
export async function anexarComprovante(pedidoId, arquivo, quem = null) {
  const pedido = await prisma.pedidoDeCompra.findUnique({ where: { id: String(pedidoId ?? "") }, select: { id: true } });
  if (!pedido) return { ok: false, erro: "Pedido não encontrado." };
  const guardado = await guardarComprovante(pedido.id, arquivo);
  if (!guardado.ok) return guardado;
  try {
    await prisma.comprovanteDePagamentoCompra.create({
      data: { pedidoId: pedido.id, arquivo: guardado.nome, nomeOriginal: guardado.nomeOriginal, enviadoPor: quem },
    });
  } catch (erro) {
    await apagarComprovanteDoDisco(pedido.id, guardado.nome).catch(() => {});
    throw erro;
  }
  return { ok: true, comprovantes: await comprovantesDoPedido(pedido.id) };
}

/** Exclui um comprovante do pedido (a linha e o arquivo). Devolve a lista atualizada. */
export async function excluirComprovante(pedidoId, comprovanteId) {
  const comprovante = await prisma.comprovanteDePagamentoCompra.findFirst({
    where: { id: String(comprovanteId ?? ""), pedidoId: String(pedidoId ?? "") },
    select: { id: true, pedidoId: true, arquivo: true },
  });
  if (!comprovante) return { ok: false, erro: "Comprovante não encontrado." };
  await prisma.comprovanteDePagamentoCompra.delete({ where: { id: comprovante.id } });
  await apagarComprovanteDoDisco(comprovante.pedidoId, comprovante.arquivo).catch((erro) => console.error("[compras] comprovante não apagado do disco:", erro.message));
  return { ok: true, comprovantes: await comprovantesDoPedido(comprovante.pedidoId) };
}

// ---- Notas fiscais (pedido do dono em 11/11/2026) ----

/** A lista de notas do pedido, para a tela (da mais antiga a mais nova), com o que foi lido do XML. */
export async function notasDoPedido(pedidoId) {
  const notas = await prisma.notaFiscalCompra.findMany({
    where: { pedidoId },
    orderBy: { enviadoEm: "asc" },
    select: { id: true, nomeOriginal: true, arquivo: true, numero: true, serie: true, chave: true, emitidaEm: true, valorTotal: true, emitenteNome: true, enviadoEm: true, enviadoPor: true, recebida: { select: { canceladaEm: true } } },
  });
  return notas.map(notaParaTela);
}

function notaParaTela(nota) {
  return {
    id: nota.id,
    nomeOriginal: nota.nomeOriginal,
    xml: nota.arquivo.endsWith(".xml"),
    // O Rise monta o PDF do XML (o DANFE e so da NF-e modelo 55).
    pdf: nota.arquivo.endsWith(".xml") && (!nota.chave || chaveTemDanfe(nota.chave)),
    numero: nota.numero,
    serie: nota.serie,
    chave: nota.chave,
    emitidaEm: nota.emitidaEm,
    valorTotal: nota.valorTotal === null ? null : Number(nota.valorTotal),
    emitenteNome: nota.emitenteNome,
    enviadoEm: nota.enviadoEm,
    enviadoPor: nota.enviadoPor,
    daSefaz: Boolean(nota.recebida),
    canceladaEm: nota.recebida?.canceladaEm ?? null,
  };
}

/**
 * Anexa uma nota fiscal ao pedido, em qualquer situacao. O XML da NF-e e lido na hora (numero, serie, chave, emissao, valor,
 * emitente); XML que nao e NF-e e recusado. Do PDF le a chave de acesso (quem traz o XML dela e o `anexarNotaAoPedido`, em
 * sefaz/banco.js). O mesmo arquivo da mesma nota duas vezes no pedido e recusado; o PDF e o XML dela convivem. Grava o arquivo
 * e depois a linha; se a linha falhar, o arquivo sai. Devolve a lista atualizada e a chave lida.
 */
export async function anexarNotaFiscal(pedidoId, arquivo, quem = null) {
  const pedido = await prisma.pedidoDeCompra.findUnique({ where: { id: String(pedidoId ?? "") }, select: { id: true } });
  if (!pedido) return { ok: false, erro: "Pedido não encontrado." };
  const guardado = await guardarNotaFiscal(pedido.id, arquivo);
  if (!guardado.ok) return guardado;
  const extensao = guardado.nome.slice(guardado.nome.lastIndexOf("."));
  const chaveDoPdf = extensao === ".pdf" ? await chaveNoPdf(await arquivo.arrayBuffer()) : null;
  const lido = guardado.xml !== null ? lerXmlDaNfe(guardado.xml) : chaveDoPdf ? dadosDaChave(chaveDoPdf) : null;
  const recusar = async (erro) => {
    await apagarNotaFiscalDoDisco(pedido.id, guardado.nome).catch(() => {});
    return { ok: false, erro };
  };
  if (guardado.xml !== null && !lido) return recusar("O XML não é de uma NF-e.");
  if (lido?.chave && (await prisma.notaFiscalCompra.count({ where: { pedidoId: pedido.id, chave: lido.chave, arquivo: { endsWith: extensao } } }))) return recusar(`A nota ${lido.numero ?? lido.chave} já está neste pedido.`);
  try {
    await prisma.notaFiscalCompra.create({
      data: { pedidoId: pedido.id, arquivo: guardado.nome, nomeOriginal: guardado.nomeOriginal, enviadoPor: quem, ...(lido ?? {}) },
    });
  } catch (erro) {
    await apagarNotaFiscalDoDisco(pedido.id, guardado.nome).catch(() => {});
    throw erro;
  }
  return { ok: true, pdf: extensao === ".pdf", chave: lido?.chave ?? null, notas: await notasDoPedido(pedido.id) };
}

/** Exclui uma nota do pedido (a linha e o arquivo). Devolve a lista atualizada. */
export async function excluirNotaFiscal(pedidoId, notaId) {
  const nota = await prisma.notaFiscalCompra.findFirst({
    where: { id: String(notaId ?? ""), pedidoId: String(pedidoId ?? "") },
    select: { id: true, pedidoId: true, arquivo: true },
  });
  if (!nota) return { ok: false, erro: "Nota fiscal não encontrada." };
  await prisma.$transaction(async (tx) => {
    // A nota que veio da SEFAZ volta para "Sem pedido", e o Rise nao a liga de novo sozinho.
    await soltarNotas(tx, { notaFiscalId: nota.id }, { naoLigarSozinha: true });
    await tx.notaFiscalCompra.delete({ where: { id: nota.id } });
  });
  await apagarNotaFiscalDoDisco(nota.pedidoId, nota.arquivo).catch((erro) => console.error("[compras] nota fiscal não apagada do disco:", erro.message));
  return { ok: true, notas: await notasDoPedido(nota.pedidoId) };
}
