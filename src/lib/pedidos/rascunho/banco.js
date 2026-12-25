import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import { urlDe } from "@/lib/arquivos";
import { precoEmVigor } from "@/lib/promocoes/regras";
import { lerPedidoDeVenda } from "@/lib/pedidos/banco";
import { anexosDoRascunho, apagarArquivosDosAnexosDoRascunho } from "@/lib/pedidos/anexos";
import { apagarFotosDoRascunho, fotosDoRascunho, urlDaFoto } from "./fotos";
import { GARANTIA_PADRAO } from "@/lib/propostas/regras";
import { itensDoClone, totaisDoRascunho, totalDoItem, validarRascunho } from "./regras";

/**
 * O rascunho de venda no banco (spec 2026-12-23-venda-editavel-design.md). Nada aqui toca em PedidoDeVenda nem fala com
 * o Bling: quem envia e o `confirmar.js`.
 */

const numero = (valor) => (valor === null || valor === undefined ? null : Number(valor));

const CLIENTE_DA_TELA = {
  select: {
    id: true,
    nome: true,
    nivel: true,
    documento: true,
    telefone: true,
    email: true,
    enderecos: { select: { tipo: true, cep: true, uf: true, cidade: true, bairro: true, logradouro: true, numero: true, complemento: true } },
  },
};

const PROMOCAO_EM_VIGOR = { where: { grupo: "LOJA_BALCAO", situacao: "ATIVA" }, orderBy: { criadoEm: "desc" }, take: 1, select: { grupo: true, situacao: true, precoPromocional: true } };
const PRODUTO_DO_ITEM = {
  id: true,
  sku: true,
  tituloBase: true,
  precoVenda: true,
  promocoes: PROMOCAO_EM_VIGOR,
  estoque: true,
  localizacao: true,
  ativo: true,
  blingId: true,
  arquivos: { where: { tipo: "IMAGEM", papel: "FOTO" }, orderBy: { ordem: "asc" }, take: 1, select: { arquivo: true } },
};

const fotoDe = (produto) => (produto?.arquivos?.[0] ? urlDe(produto.sku, "IMAGEM", produto.arquivos[0].arquivo) : null);
const semProduto = { foto: null, localizacao: null, estoque: null, precoDeHoje: null, noBling: false };

/** Ainda aberto para editar: nem confirmando, nem ja virou venda. */
const ABERTO = { confirmandoEm: null, blingPedidoId: null };
const JA_VIROU_VENDA = "Este rascunho já virou venda.";

/**
 * O proximo numero ("Rascunho 12"). Sob trava do Postgres, como a proposta: dois rascunhos criados no mesmo instante
 * leriam o mesmo MAX. Roda DENTRO da transacao que cria.
 */
async function proximoNumero(tx) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('rascunhoDeVenda.numero'))`;
  const maior = await tx.rascunhoDeVenda.aggregate({ _max: { numero: true } });
  return (maior._max.numero ?? 0) + 1;
}

/** Cria o rascunho com o proximo numero (a edicao de venda do Bling, em `editar.js`, tambem nasce por aqui). */
export async function criarRascunhoCom(dados) {
  return prisma.$transaction(async (tx) => tx.rascunhoDeVenda.create({ data: { ...dados, numero: await proximoNumero(tx) }, select: { numero: true } }));
}

/**
 * Fim dos rascunhos (pedido do dono em 24/12/2026: "ou eu comeco uma venda e finalizo ou nao finalizo e nao salva
 * nada"). A venda nova continua tendo um registro no banco enquanto a tela esta aberta (o Confirmar, o Simular frete, a
 * foto do item e os anexos precisam dele), mas ele e de TRABALHO (`temporario`): sair sem confirmar o apaga, e o que
 * ficou para tras (aba fechada, queda de energia) sai aqui, 24 h depois da ultima mexida, na proxima venda aberta.
 * Nunca toca no rascunho antigo (`temporario` falso), no que espera resposta do Bling nem no que ja virou venda.
 */
const ESQUECIDO_HA_MS = 24 * 60 * 60 * 1000;
export async function limparVendasEsquecidas(agora = new Date()) {
  const esquecidos = await prisma.rascunhoDeVenda.findMany({ where: { temporario: true, ...ABERTO, atualizadoEm: { lt: new Date(agora.getTime() - ESQUECIDO_HA_MS) } }, select: { id: true, numero: true } });
  for (const esquecido of esquecidos) {
    await apagarArquivosDosAnexosDoRascunho(esquecido.id);
    const apagado = await prisma.rascunhoDeVenda.deleteMany({ where: { id: esquecido.id, temporario: true, ...ABERTO } });
    if (apagado.count) await apagarFotosDoRascunho(esquecido.id);
  }
  return esquecidos.length;
}

/** "Nova venda": um registro de trabalho em branco. */
export async function criarRascunho({ quem }) {
  await limparVendasEsquecidas().catch(() => 0);
  const criado = await criarRascunhoCom({ criadoPor: String(quem ?? ""), temporario: true, garantia: GARANTIA_PADRAO });
  return { ok: true, numero: criado.numero };
}

/**
 * "Clonar venda": cliente, itens (em pecas do produto, com o preco da venda), frete cobrado e observacoes. Pagamento e
 * datas NAO vem: a venda nova tem o proprio pagamento. Vale para venda de qualquer canal.
 */
export async function clonarVenda(pedidoId, { quem }) {
  const pedido = await lerPedidoDeVenda(String(pedidoId ?? ""));
  if (!pedido) return { ok: false, erro: "Venda não encontrada." };
  const frete = Number(pedido.freteCobrado) || 0;
  await limparVendasEsquecidas().catch(() => 0);
  const criado = await criarRascunhoCom({
    criadoPor: String(quem ?? ""),
    temporario: true,
    garantia: GARANTIA_PADRAO,
    // O vendedor da venda clonada vem junto (24/12/2026); o operador troca na tela se for outro.
    vendedor: pedido.vendedor ?? null,
    clienteId: pedido.clienteId ?? null,
    clonadoDoPedidoId: pedido.id,
    clonadoDaVenda: pedido.numeroDaVenda ?? null,
    itens: itensDoClone(pedido),
    frete,
    fretePorConta: frete > 0 ? "CIF" : "A_COMBINAR",
    observacoesInternas: pedido.observacoes || null,
  });
  return { ok: true, numero: criado.numero };
}

/**
 * O rascunho para a tela: o cliente como o cartao da venda le, cada item com a foto, a localizacao, o estoque e o preco
 * de hoje do produto (`existe: false` quando o produto foi apagado depois: abre sem erro e o Confirmar recusa), e os totais.
 */
/** Os itens gravados com o que a tela mostra de cada produto (foto, local, estoque, preco de hoje). `numeroDoRascunho` so para a foto do item sem cadastro. */
export async function itensParaATela(brutos, numeroDoRascunho = null) {
  const rascunho = { numero: numeroDoRascunho };
  const ids = [...new Set(brutos.map((item) => item.produtoId).filter(Boolean))];
  const produtos = ids.length ? await prisma.produto.findMany({ where: { id: { in: ids } }, select: PRODUTO_DO_ITEM }) : [];
  const porId = new Map(produtos.map((p) => [p.id, p]));
  const itens = brutos.map((item) => {
    const produto = item.produtoId ? porId.get(item.produtoId) : null;
    return {
      ...item,
      total: totalDoItem(item),
      existe: Boolean(produto),
      ...(produto
        ? { foto: fotoDe(produto), localizacao: produto.localizacao ?? null, estoque: produto.estoque ?? null, precoDeHoje: numero(precoEmVigor(produto, produto.promocoes[0])), noBling: Boolean(produto.blingId) }
        : { ...semProduto, foto: item.fotoDoItem && rascunho.numero ? urlDaFoto(rascunho.numero, item.fotoDoItem) : null }),
    };
  });
  return itens;
}

/** O cliente como o cartao da venda le (com os enderecos). */
export const clienteParaATela = (clienteId) => (clienteId ? prisma.cliente.findUnique({ where: { id: clienteId }, ...CLIENTE_DA_TELA }) : null);

export async function lerRascunho(numeroDoRascunho) {
  const rascunho = await prisma.rascunhoDeVenda.findUnique({ where: { numero: Number(numeroDoRascunho) || 0 }, include: { cliente: CLIENTE_DA_TELA } });
  if (!rascunho) return null;
  const itens = await itensParaATela(Array.isArray(rascunho.itens) ? rascunho.itens : [], rascunho.numero);
  // O pedido lido do Bling (`corpoAntes`) tem dado pessoal do contato e nunca sai daqui: quem salva le por `lerCorpoAntes`.
  const { corpoAntes, ...semCorpo } = rascunho;
  const dados = { ...semCorpo, itens, descontoGeral: numero(rascunho.descontoGeral), descontoGeralPercentual: numero(rascunho.descontoGeralPercentual) ?? 0, frete: numero(rascunho.frete), entradaPercentual: numero(rascunho.entradaPercentual), entradaValor: numero(rascunho.entradaValor), parcelasManuais: Array.isArray(rascunho.parcelasManuais) ? rascunho.parcelasManuais : null, parcelasPagas: Array.isArray(rascunho.parcelasPagas) ? rascunho.parcelasPagas : [] };
  const edicao = rascunho.editaBlingId
    ? { pedidoId: rascunho.editaPedidoId, venda: rascunho.editaDaVenda, blingId: rascunho.editaBlingId, totalAntes: numero(corpoAntes?.total), salva: Boolean(rascunho.blingPedidoId), desfeitoEm: rascunho.desfeitoEm }
    : null;
  return { ...dados, edicao, anexos: await anexosDoRascunho(rascunho), propostaDeOrigem: await propostaDeOrigem(rascunho), totais: totaisDoRascunho(dados), aberto: !rascunho.confirmandoEm && !rascunho.blingPedidoId };
}

/** O pedido como o Bling devolveu ao abrir a edicao (base do Salvar no Bling e do Desfazer). So para o servidor. */
export async function lerCorpoAntes(numeroDoRascunho) {
  const rascunho = await prisma.rascunhoDeVenda.findUnique({ where: { numero: Number(numeroDoRascunho) || 0 }, select: { corpoAntes: true } });
  return rascunho?.corpoAntes ?? null;
}

/** Salvar (a tela salva sozinha): troca tudo pelo que veio, depois de conferido. Rascunho que ja virou venda recusa. */
export async function salvarRascunho(numeroDoRascunho, entrada) {
  const conferido = validarRascunho(entrada);
  if (!conferido.ok) return { ok: false, erro: conferido.erros[0].texto, erros: conferido.erros };
  const { clienteId, parcelasManuais, parcelasPagas, cotacaoDoFrete, ...dados } = conferido.dados;
  if (clienteId && !(await prisma.cliente.findUnique({ where: { id: clienteId }, select: { id: true } }))) return { ok: false, erro: "Cliente não encontrado." };
  // A foto do item sem cadastro so fica se o arquivo existe na pasta DESTE rascunho (nome de outro rascunho nao serve).
  if (dados.itens.some((item) => item.fotoDoItem)) {
    const dono = await prisma.rascunhoDeVenda.findUnique({ where: { numero: Number(numeroDoRascunho) || 0 }, select: { id: true } });
    const existentes = await fotosDoRascunho(dono?.id);
    dados.itens = dados.itens.map(({ fotoDoItem, ...item }) => (fotoDoItem && existentes.has(fotoDoItem) ? { ...item, fotoDoItem } : item));
  }
  const gravado = await prisma.rascunhoDeVenda.updateMany({ where: { numero: Number(numeroDoRascunho) || 0, ...ABERTO }, data: { ...dados, clienteId, parcelasManuais: parcelasManuais ?? Prisma.DbNull, parcelasPagas: parcelasPagas ?? Prisma.DbNull, cotacaoDoFrete: cotacaoDoFrete ?? Prisma.DbNull } });
  if (gravado.count === 0) return { ok: false, erro: (await existe(numeroDoRascunho)) ? JA_VIROU_VENDA : "Rascunho não encontrado." };
  return { ok: true };
}

const existe = async (numeroDoRascunho) => Boolean(await prisma.rascunhoDeVenda.findUnique({ where: { numero: Number(numeroDoRascunho) || 0 }, select: { id: true } }));

/** Excluir de vez (a tela pergunta antes, com o conteudo). O que ja virou venda fica, como registro. */
export async function excluirRascunho(numeroDoRascunho) {
  const alvo = await prisma.rascunhoDeVenda.findUnique({ where: { numero: Number(numeroDoRascunho) || 0 }, select: { id: true, confirmandoEm: true, blingPedidoId: true } });
  // Os arquivos dos anexos saem antes da linha (as linhas vao em cascata); so do que ainda esta aberto.
  if (alvo && !alvo.confirmandoEm && !alvo.blingPedidoId) await apagarArquivosDosAnexosDoRascunho(alvo.id);
  const apagado = await prisma.rascunhoDeVenda.deleteMany({ where: { numero: Number(numeroDoRascunho) || 0, ...ABERTO } });
  if (apagado.count === 0) return { ok: false, erro: (await existe(numeroDoRascunho)) ? JA_VIROU_VENDA : "Rascunho não encontrado." };
  await apagarFotosDoRascunho(alvo?.id);
  return { ok: true };
}

/**
 * A proposta que gerou a venda de onde o rascunho veio (pedido do dono em 23/12/2026: "deve ser informado se a venda veio
 * de uma proposta"): a venda do Bling em edicao, ou a venda clonada. Nulo quando a venda nao nasceu de proposta.
 */
async function propostaDeOrigem(rascunho) {
  let blingId = rascunho.editaBlingId ?? null;
  if (!blingId && rascunho.clonadoDoPedidoId) {
    const venda = await prisma.pedidoDeVenda.findUnique({ where: { id: rascunho.clonadoDoPedidoId }, select: { canal: true, idExterno: true } });
    if (venda?.canal === "BLING") blingId = venda.idExterno;
  }
  if (!blingId) return null;
  const proposta = await prisma.propostaParaCliente.findFirst({ where: { pedidoDeVendaBlingId: String(blingId) }, select: { numero: true } });
  return proposta?.numero ?? null;
}

/**
 * Solta o rascunho que ficou "sem resposta do Bling" (erro de rede ou 5xx no Confirmar), depois de o operador conferir no
 * Bling que o pedido NAO foi criado: volta a ser editavel e pode ser confirmado de novo. O que ja virou venda nunca solta.
 */
export async function liberarRascunho(numeroDoRascunho) {
  const solto = await prisma.rascunhoDeVenda.updateMany({ where: { numero: Number(numeroDoRascunho) || 0, blingPedidoId: null, confirmandoEm: { not: null } }, data: { confirmandoEm: null } });
  return solto.count === 0 ? { ok: false, erro: "Este rascunho não está esperando o Bling." } : { ok: true };
}

export async function contarRascunhos() {
  return prisma.rascunhoDeVenda.count({ where: ABERTO });
}

/**
 * As vendas que ficaram SEM RESPOSTA do Bling no Confirmar (ou no Salvar da edicao): sem a lista de rascunhos, e o aviso
 * no alto de Vendas que leva o operador de volta a elas, para conferir no Bling e liberar.
 */
export async function vendasSemRespostaDoBling() {
  return prisma.rascunhoDeVenda.findMany({ where: { confirmandoEm: { not: null }, blingPedidoId: null }, orderBy: { numero: "asc" }, select: { numero: true, editaDaVenda: true, confirmandoEm: true } });
}

/** A lista do botao "Rascunhos (N)": so os abertos, do mais novo ao mais antigo, com os itens no formato do "Diversos". */
export async function listarRascunhos() {
  const rascunhos = await prisma.rascunhoDeVenda.findMany({ where: ABERTO, orderBy: { numero: "desc" }, take: 200, include: { cliente: { select: { id: true, nome: true } } } });
  const ids = [...new Set(rascunhos.flatMap((r) => (Array.isArray(r.itens) ? r.itens : []).map((item) => item.produtoId)).filter(Boolean))];
  const produtos = ids.length ? await prisma.produto.findMany({ where: { id: { in: ids } }, select: { id: true, sku: true, localizacao: true, arquivos: PRODUTO_DO_ITEM.arquivos } }) : [];
  const porId = new Map(produtos.map((p) => [p.id, p]));
  return rascunhos.map((r) => {
    const itens = (Array.isArray(r.itens) ? r.itens : []).map((item) => {
      const produto = item.produtoId ? porId.get(item.produtoId) : null;
      return { titulo: item.titulo, quantidade: item.quantidade, unidades: item.quantidade, unidadesPorKit: 1, sku: item.sku ?? null, localizacao: produto?.localizacao ?? null, produtoId: item.produtoId ?? null, foto: fotoDe(produto) };
    });
    const dados = { itens: Array.isArray(r.itens) ? r.itens : [], descontoGeral: numero(r.descontoGeral), frete: numero(r.frete), fretePorConta: r.fretePorConta };
    return { numero: r.numero, cliente: r.cliente, itens, total: totaisDoRascunho(dados).total, criadoPor: r.criadoPor, criadoEm: r.criadoEm, clonadoDoPedidoId: r.clonadoDoPedidoId, clonadoDaVenda: r.clonadoDaVenda, editaPedidoId: r.editaPedidoId, editaDaVenda: r.editaDaVenda };
  });
}

/** A busca de produto do item: todas as palavras no codigo ou no nome (ate 12, ativos primeiro). Insumo nao se vende. */
export async function buscarProdutosParaORascunho(texto) {
  const palavras = String(texto ?? "").trim().split(/\s+/).filter(Boolean).slice(0, 6);
  if (!palavras.length || palavras.join("").length < 2) return [];
  const produtos = await prisma.produto.findMany({
    where: { insumo: false, AND: palavras.map((p) => ({ OR: [{ sku: { contains: p, mode: "insensitive" } }, { tituloBase: { contains: p, mode: "insensitive" } }] })) },
    orderBy: [{ ativo: "desc" }, { sku: "asc" }],
    take: 12,
    select: PRODUTO_DO_ITEM,
  });
  return produtos.map((p) => ({ id: p.id, sku: p.sku, titulo: p.tituloBase, preco: numero(precoEmVigor(p, p.promocoes[0])) ?? 0, foto: fotoDe(p), localizacao: p.localizacao ?? null, estoque: p.estoque ?? null, noBling: Boolean(p.blingId) }));
}
