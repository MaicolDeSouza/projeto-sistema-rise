import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { prisma } from "@/lib/db";
import { lerDadosDaEmpresa } from "@/lib/compras/empresa";
import { lerXmlDaNfe, pareceXml } from "@/lib/compras/notaFiscalXml";
import { emDinheiro } from "@/lib/dinheiro";
import { urlDe } from "@/lib/arquivos";
import { lerCodigoBipado } from "@/lib/etiquetas/codigo";
import { enviosDoRiseDasVendas, produtosDasVendas } from "@/lib/pedidos/folha/banco";
import { codigoDaVenda, envioDaFolha, linhasDaVenda, observacoesDaFolha, prazoDaFolha } from "@/lib/pedidos/folha/dados";
import { RECUSAS, chaveDaLinha, faltaNaLinha, podeConferir, resumoDaConferencia, situacaoDaLinha, sincronizarLinhas, tipoDoBipe } from "@/lib/conferencia/regras";
import { RECUSAS_DA_EMBALAGEM, chaveDaEmbalagem, lerPeso, tiposDoCanal } from "@/lib/conferencia/embalagem";
import { listarCaixas } from "@/lib/frete/caixas";
import { pacoteSugerido } from "@/lib/frete/cotacao";
import { consumirInsumo, devolverConsumo } from "@/lib/insumos/consumo";
import { aplicarPedidoLido } from "@/lib/pedidos/banco";
import { lerPedidoDaOrigem } from "@/lib/pedidos/leitura";
import { clienteML } from "@/lib/canaisDeVenda/ml/cliente";
import { NOTA_AUTORIZADA } from "@/lib/conferencia/passos";
import { MENSAGENS_DA_NOTA, emissaoEmCurso } from "@/lib/conferencia/notaBling";

/**
 * Conferencia de vendas, entrega 1 (05/12/2026, spec 2026-12-05-conferencia-de-vendas-design.md): abrir a venda pela folha,
 * bipar os saquinhos, o OK, o Desfazer e o Reabrir. Cada escrita e uma transacao que trava a conferencia (`FOR UPDATE`):
 * duas abas ou o leitor repetindo o Enter nunca passam do pedido. O saquinho e marcado com `updateMany ... where
 * linhaDaConferenciaId null`, entao o mesmo saquinho nunca conta em duas vendas. Nada aqui muda o status da venda nem o
 * saldo de produto (a baixa continua sendo a de cada canal).
 */

const travar = (tx, conferenciaId) => tx.$queryRaw`SELECT "id" FROM "ConferenciaDeVenda" WHERE "id" = ${conferenciaId} FOR UPDATE`;
const SOLTAR_SAQUINHO = { linhaDaConferenciaId: null, saiuEm: null, saiuPor: null };
const ZERAR_LINHA = { bipada: 0, aceita: 0, aceitaPor: null, aceitaEm: null };
const SEM_EMBALAGEM = { embalagemId: null, pesoKg: null, embalagemPor: null, embalagemEm: null, chaveDoInsumo: null };

/**
 * Devolve ao estoque o insumo das embalagens que sairam (troca, Desfazer, Reabrir). Roda depois da transacao da
 * conferencia: a devolucao abre a sua, e uma falha nela nao desfaz a contagem (o consumo continua marcado e o erro vai ao
 * log, como nos outros gatilhos dos Insumos).
 */
async function devolverEmbalagens(chaves) {
  for (const chave of chaves) {
    const resposta = await devolverConsumo(chave);
    if (!resposta.ok) console.error("[conferencia] devolucao da embalagem", chave, resposta.erro);
  }
}

/** A venda pelo que foi bipado ou digitado: o numero do Rise (PV311 ou 311) e, sem ele, o numero do pedido no canal, exato. */
async function acharVenda(entrada) {
  const limpo = String(entrada ?? "").trim();
  if (!limpo) return { erro: "Bipe a folha ou digite o número da venda." };
  const tipo = tipoDoBipe(limpo);
  if (tipo?.tipo === "venda") {
    const venda = await prisma.pedidoDeVenda.findUnique({ where: { numeroDaVenda: tipo.numeroDaVenda }, select: { id: true } });
    if (venda) return { id: venda.id };
    // "PV" so pode ser o numero do Rise; so digitos ainda pode ser o numero do canal (LI e Bling).
    if (/^pv/i.test(limpo)) return { erro: `Venda ${tipo.numeroDaVenda} não encontrada.` };
  }
  const doCanal = await prisma.pedidoDeVenda.findMany({ where: { numero: limpo }, select: { id: true }, take: 2 });
  if (doCanal.length > 1) return { erro: `Há mais de uma venda com o número ${limpo}. Bipe a folha.` };
  if (doCanal.length === 1) return { id: doCanal[0].id };
  return { erro: `Venda ${limpo} não encontrada.` };
}

const lerPedido = (pedidoId) =>
  prisma.pedidoDeVenda.findUnique({
    where: { id: pedidoId },
    include: {
      itens: { orderBy: { ordem: "asc" } },
      conferencia: {
        include: {
          linhas: { include: { saquinhos: { select: { codigo: true }, orderBy: { saiuEm: "asc" } } } },
          embalagem: { select: { id: true, numero: true, tipo: true, nome: true, comprimentoCm: true, larguraCm: true, alturaCm: true } },
        },
      },
    },
  });

const fotoDe = (produto) => {
  const arquivo = produto?.arquivos?.[0]?.arquivo;
  return arquivo ? urlDe(produto.sku, "IMAGEM", arquivo) : null;
};

/**
 * O que a janela mostra: o cabecalho da venda (pelas funcoes da folha) e as linhas na ordem da folha, com o que foi
 * contado. Sem conferencia gravada (venda so para leitura), as linhas vem zeradas.
 */
async function retrato(pedidoId) {
  const pedido = await lerPedido(pedidoId);
  if (!pedido) return null;
  const [produtosPorId, enviosDoRise] = await Promise.all([produtosDasVendas([pedido]), enviosDoRiseDasVendas([pedido])]);
  const daVenda = linhasDaVenda(pedido.itens, produtosPorId, { faltas: pedido.pecas?.pecas ?? [] });
  const conferencia = pedido.conferencia;
  const gravadas = new Map((conferencia?.linhas ?? []).map((linha) => [linha.chave, linha]));
  const { pode, motivo } = podeConferir(pedido.status);
  const linhas = daVenda.map((daFolha) => {
    const chave = chaveDaLinha(daFolha);
    const gravada = gravadas.get(chave);
    const contada = {
      pedida: gravada?.pedida ?? daFolha.quantidade,
      bipada: gravada?.bipada ?? 0,
      aceita: gravada?.aceita ?? 0,
      servico: daFolha.servico,
    };
    return {
      id: gravada?.id ?? null,
      chave,
      produtoId: daFolha.produtoId,
      codigo: daFolha.codigo,
      titulo: daFolha.titulo,
      localizacao: daFolha.localizacao,
      foto: daFolha.produtoId && !daFolha.servico ? fotoDe(produtosPorId.get(daFolha.produtoId)) : null,
      ...contada,
      falta: faltaNaLinha(contada),
      faltaNoEstoque: daFolha.falta,
      situacao: situacaoDaLinha(contada),
      aceitaPor: gravada?.aceitaPor ?? null,
      aceitaEm: gravada?.aceitaEm ?? null,
      saquinhos: (gravada?.saquinhos ?? []).map((s) => s.codigo),
    };
  });
  const concluida = conferencia?.situacao === "CONCLUIDA";
  return {
    id: conferencia?.id ?? null,
    pedidoId: pedido.id,
    numeroDaVenda: pedido.numeroDaVenda,
    codigo: codigoDaVenda(pedido.numeroDaVenda),
    canal: pedido.canal,
    numero: pedido.numero,
    cliente: pedido.nomeDoComprador ?? pedido.enderecoDeEntrega?.nome ?? "",
    envio: envioDaFolha(pedido, enviosDoRise.get(pedido.id) ?? null),
    prazo: prazoDaFolha(pedido.despacharAte),
    observacoes: observacoesDaFolha(pedido),
    status: pedido.status,
    somenteLeitura: !pode,
    motivo,
    situacao: conferencia?.situacao ?? "ABERTA",
    concluidaPor: conferencia?.concluidaPor ?? null,
    concluidaEm: conferencia?.concluidaEm ?? null,
    resumo: resumoDaConferencia(linhas),
    linhas,
    embalagem: embalagemDoRetrato(conferencia),
    ...(concluida && pode ? await sugestaoDeEmbalagem(pedido.canal, linhas) : { sugestao: null, embalagens: [] }),
  };
}

const numero = (valor) => (valor === null || valor === undefined ? null : Number(valor));

function embalagemDoRetrato(conferencia) {
  const embalagem = conferencia?.embalagem;
  if (!embalagem) return null;
  return {
    id: embalagem.id,
    numero: embalagem.numero,
    tipo: embalagem.tipo,
    nome: embalagem.nome,
    comprimentoCm: numero(embalagem.comprimentoCm),
    larguraCm: numero(embalagem.larguraCm),
    alturaCm: numero(embalagem.alturaCm),
    pesoKg: numero(conferencia.pesoKg),
    por: conferencia.embalagemPor,
    em: conferencia.embalagemEm,
  };
}

/**
 * Com tudo verde: a embalagem sugerida para as pecas da venda (a regra do frete, so com as embalagens do canal), o peso do
 * pacote e as embalagens que a pessoa pode escolher. Item fora do Rise entra em `semMedida` pelo codigo do canal.
 */
async function sugestaoDeEmbalagem(canal, linhas) {
  const tipos = tiposDoCanal(canal);
  const daVenda = linhas.filter((linha) => !linha.servico);
  const itens = daVenda.filter((linha) => linha.produtoId).map((linha) => ({ produtoId: linha.produtoId, quantidade: linha.pedida }));
  const fora = daVenda.filter((linha) => !linha.produtoId).map((linha) => ({ produtoId: null, codigo: linha.codigo }));
  const [pacote, caixas] = await Promise.all([itens.length ? pacoteSugerido(itens, { tipos }) : null, listarCaixas({ soAtivas: true })]);
  const semMedida = [...(pacote?.semMedida ?? []), ...fora];
  const completa = Boolean(pacote) && semMedida.length === 0;
  return {
    sugestao: {
      embalagemId: completa ? pacote.caixaId : null,
      motivo: completa ? pacote.motivo : null,
      pesoKg: completa ? pacote.pesoKg : null,
      pesoDosItensKg: completa ? pacote.pesoDosItensKg : null,
      percentualDePesoExtra: pacote?.percentualDePesoExtra ?? 0,
      semMedida,
    },
    embalagens: caixas
      .filter((caixa) => tipos.includes(caixa.tipo))
      .map(({ id, numero: n, tipo, nome, comprimentoCm, larguraCm, alturaCm, pesoVazioKg }) => ({ id, numero: n, tipo, nome, comprimentoCm, larguraCm, alturaCm, pesoVazioKg })),
  };
}

/**
 * Conclui com tudo verde; volta a aberta quando uma linha deixou de estar completa, e ai a embalagem escolhida sai (a chave
 * do insumo vai para `soltas`, devolvida depois da transacao). Devolve se ficou concluida.
 */
async function acertarSituacao(tx, conferenciaId, login, soltas = []) {
  const [conferencia, linhas] = await Promise.all([
    tx.conferenciaDeVenda.findUnique({ where: { id: conferenciaId }, select: { situacao: true, chaveDoInsumo: true } }),
    tx.linhaDaConferencia.findMany({ where: { conferenciaId } }),
  ]);
  const { concluida } = resumoDaConferencia(linhas);
  if (concluida && conferencia.situacao !== "CONCLUIDA") {
    await tx.conferenciaDeVenda.update({ where: { id: conferenciaId }, data: { situacao: "CONCLUIDA", concluidaPor: login, concluidaEm: new Date() } });
  } else if (!concluida && conferencia.situacao === "CONCLUIDA") {
    await tx.conferenciaDeVenda.update({ where: { id: conferenciaId }, data: { situacao: "ABERTA", concluidaPor: null, concluidaEm: null, ...SEM_EMBALAGEM } });
    if (conferencia.chaveDoInsumo) soltas.push(conferencia.chaveDoInsumo);
  }
  return concluida;
}

/** A conferencia da venda, criada na primeira abertura; o `@unique` de `pedidoId` resolve duas aberturas ao mesmo tempo. */
async function garantirConferencia(pedidoId, login) {
  try {
    return await prisma.conferenciaDeVenda.upsert({ where: { pedidoId }, create: { pedidoId, iniciadaPor: login }, update: {}, select: { id: true } });
  } catch (erro) {
    if (erro?.code !== "P2002") throw erro;
    return prisma.conferenciaDeVenda.findUnique({ where: { pedidoId }, select: { id: true } });
  }
}

/**
 * As linhas gravadas seguem a venda de agora: a linha que saiu e apagada, a que ficou com mais pecas contadas do que o novo
 * pedido volta a zero, e as duas liberam os saquinhos.
 */
async function alinharComAVenda(pedido, conferenciaId, login) {
  const produtosPorId = await produtosDasVendas([pedido]);
  const daVenda = linhasDaVenda(pedido.itens, produtosPorId, { faltas: pedido.pecas?.pecas ?? [] });
  const soltas = [];
  await prisma.$transaction(async (tx) => {
    await travar(tx, conferenciaId);
    const gravadas = await tx.linhaDaConferencia.findMany({ where: { conferenciaId } });
    const { criar, atualizar, apagar } = sincronizarLinhas(gravadas, daVenda);
    if (!criar.length && !atualizar.length && !apagar.length && gravadas.length) return;
    if (criar.length) await tx.linhaDaConferencia.createMany({ data: criar.map((linha) => ({ ...linha, conferenciaId })), skipDuplicates: true });
    for (const { id, pedida, zerar } of atualizar) {
      if (zerar) await tx.saquinho.updateMany({ where: { linhaDaConferenciaId: id }, data: SOLTAR_SAQUINHO });
      await tx.linhaDaConferencia.update({ where: { id }, data: zerar ? { pedida, ...ZERAR_LINHA } : { pedida } });
    }
    if (apagar.length) {
      await tx.saquinho.updateMany({ where: { linhaDaConferenciaId: { in: apagar } }, data: SOLTAR_SAQUINHO });
      await tx.linhaDaConferencia.deleteMany({ where: { id: { in: apagar } } });
    }
    await acertarSituacao(tx, conferenciaId, login, soltas);
  });
  await devolverEmbalagens(soltas);
}

/**
 * Abre a venda bipada ou digitada. A que pode ser conferida ganha a conferencia (na primeira vez) e as linhas da venda de
 * agora; a cancelada, devolvida, enviada ou sem pagamento abre so para leitura, sem gravar nada.
 * @returns {Promise<{ ok: true, conferencia: object } | { ok: false, erro: string }>}
 */
export async function abrirConferencia(entrada, { login = null } = {}) {
  const achada = await acharVenda(entrada);
  if (achada.erro) return { ok: false, erro: achada.erro };
  const pedido = await lerPedido(achada.id);
  if (podeConferir(pedido.status).pode) {
    const { id } = await garantirConferencia(pedido.id, login);
    await alinharComAVenda(pedido, id, login);
  }
  return { ok: true, conferencia: await retrato(pedido.id) };
}

/** O saquinho pelo que o leitor devolveu, nas tres formas (o normal sem diferenca de caixa). */
function acharSaquinho(tx, lido, texto) {
  const include = {
    lote: { select: { produtoId: true, desfeitoEm: true, produto: { select: { sku: true } } } },
    linhaDaConferencia: { select: { conferenciaId: true, conferencia: { select: { pedido: { select: { numeroDaVenda: true } } } } } },
  };
  if (lido.forma === "interno") return tx.saquinho.findUnique({ where: { sequencial: lido.sequencial }, include });
  if (lido.forma === "compacta") return tx.saquinho.findFirst({ where: { numero: lido.numero, lote: { numero: lido.lote, produto: { sku: lido.sku } } }, include });
  return tx.saquinho.findFirst({ where: { codigo: { equals: String(texto).trim(), mode: "insensitive" } }, include });
}

// A escrita, com a recusa ja respondida com o retrato atual (a segunda pessoa ve a contagem de agora). As embalagens que
// sairam na transacao voltam ao estoque antes do retrato.
async function responder(resultado, soltas = []) {
  await devolverEmbalagens(soltas);
  const conferencia = resultado.pedidoId ? await retrato(resultado.pedidoId) : null;
  if (resultado.erro) return { ok: false, erro: resultado.erro, conferencia };
  return { ok: true, ...(resultado.som ? { som: resultado.som } : {}), conferencia };
}

/** Le a conferencia travada e confere se a venda ainda pode ser conferida. */
async function conferenciaTravada(tx, conferenciaId) {
  await travar(tx, conferenciaId);
  const conferencia = await tx.conferenciaDeVenda.findUnique({
    where: { id: conferenciaId },
    include: { pedido: { select: { id: true, status: true, canal: true } }, linhas: true },
  });
  if (!conferencia) return { erro: "Conferência não encontrada. Bipe a folha de novo." };
  const { pode, motivo } = podeConferir(conferencia.pedido.status);
  if (!pode) return { erro: motivo, pedidoId: conferencia.pedido.id };
  return { conferencia };
}

/**
 * Um bipe de etiqueta. Recusa (faixa vermelha, nada gravado): codigo que nao e do Rise, saquinho cancelado, produto fora da
 * venda, saquinho ja bipado nesta ou em outra venda, linha completa, mais unidades do que falta.
 * @returns {Promise<{ ok: true, som: "certo"|"linha"|"concluida", conferencia: object } | { ok: false, erro: string, conferencia: object|null }>}
 */
export async function bipar(conferenciaId, texto, { login = null } = {}) {
  const lido = lerCodigoBipado(texto);
  const soltas = [];
  const resultado = await prisma.$transaction(async (tx) => {
    const travada = await conferenciaTravada(tx, String(conferenciaId ?? ""));
    if (travada.erro) return travada;
    const { conferencia } = travada;
    const pedidoId = conferencia.pedido.id;
    if (!lido) return { erro: RECUSAS.naoEhEtiqueta, pedidoId };
    const saquinho = await acharSaquinho(tx, lido, texto);
    if (!saquinho) return { erro: RECUSAS.naoEhEtiqueta, pedidoId };
    if (saquinho.canceladoEm || saquinho.lote.desfeitoEm) return { erro: RECUSAS.cancelado, pedidoId };
    const linha = conferencia.linhas.find((l) => l.produtoId === saquinho.lote.produtoId && !l.servico);
    if (!linha) return { erro: RECUSAS.foraDaVenda(saquinho.lote.produto.sku), pedidoId };
    if (saquinho.linhaDaConferencia) {
      if (saquinho.linhaDaConferencia.conferenciaId === conferencia.id) return { erro: RECUSAS.jaBipado, pedidoId };
      return { erro: RECUSAS.outraVenda(saquinho.linhaDaConferencia.conferencia.pedido.numeroDaVenda), pedidoId };
    }
    const falta = faltaNaLinha(linha);
    if (falta === 0) return { erro: RECUSAS.linhaCompleta, pedidoId };
    if (saquinho.unidades > falta) return { erro: RECUSAS.maisQueFalta(saquinho.unidades, falta), pedidoId };
    const marcado = await tx.saquinho.updateMany({ where: { id: saquinho.id, linhaDaConferenciaId: null }, data: { linhaDaConferenciaId: linha.id, saiuEm: new Date(), saiuPor: login } });
    if (marcado.count === 0) return { erro: RECUSAS.jaBipado, pedidoId };
    await tx.linhaDaConferencia.update({ where: { id: linha.id }, data: { bipada: { increment: saquinho.unidades } } });
    const concluida = await acertarSituacao(tx, conferencia.id, login, soltas);
    return { pedidoId, som: concluida ? "concluida" : saquinho.unidades === falta ? "linha" : "certo" };
  });
  return responder(resultado, soltas);
}

/** A conferencia travada da linha pedida, com a linha relida depois da trava. */
async function linhaTravada(tx, linhaId) {
  const achada = await tx.linhaDaConferencia.findUnique({ where: { id: String(linhaId ?? "") }, select: { conferenciaId: true } });
  if (!achada) return { erro: "Linha não encontrada. Bipe a folha de novo." };
  const travada = await conferenciaTravada(tx, achada.conferenciaId);
  if (travada.erro) return travada;
  const linha = travada.conferencia.linhas.find((l) => l.id === String(linhaId));
  if (!linha) return { erro: "Linha não encontrada. Bipe a folha de novo.", pedidoId: travada.conferencia.pedido.id };
  return { conferencia: travada.conferencia, linha, pedidoId: travada.conferencia.pedido.id };
}

/** O OK: aceita o que falta na linha (produto sem etiqueta ou saquinho aberto), com quem e quando. */
export async function aceitarLinha(linhaId, { login = null } = {}) {
  const soltas = [];
  const resultado = await prisma.$transaction(async (tx) => {
    const travada = await linhaTravada(tx, linhaId);
    if (travada.erro) return travada;
    const { linha, conferencia, pedidoId } = travada;
    if (faltaNaLinha(linha) === 0) return { erro: RECUSAS.linhaCompleta, pedidoId };
    await tx.linhaDaConferencia.update({ where: { id: linha.id }, data: { aceita: linha.pedida - linha.bipada, aceitaPor: login, aceitaEm: new Date() } });
    await acertarSituacao(tx, conferencia.id, login, soltas);
    return { pedidoId };
  });
  return responder(resultado, soltas);
}

/** O Desfazer da linha: a contagem volta a zero e os saquinhos dela ficam livres. */
export async function desfazerLinha(linhaId, { login = null } = {}) {
  const soltas = [];
  const resultado = await prisma.$transaction(async (tx) => {
    const travada = await linhaTravada(tx, linhaId);
    if (travada.erro) return travada;
    const { linha, conferencia, pedidoId } = travada;
    await tx.saquinho.updateMany({ where: { linhaDaConferenciaId: linha.id }, data: SOLTAR_SAQUINHO });
    await tx.linhaDaConferencia.update({ where: { id: linha.id }, data: ZERAR_LINHA });
    await acertarSituacao(tx, conferencia.id, login, soltas);
    return { pedidoId };
  });
  return responder(resultado, soltas);
}

/** Reabrir conferencia: tudo volta a pendente e os saquinhos ficam livres. Nao desfaz nota nem etiqueta (entrega 3). */
export async function reabrirConferencia(conferenciaId, { login = null } = {}) {
  const soltas = [];
  const resultado = await prisma.$transaction(async (tx) => {
    const travada = await conferenciaTravada(tx, String(conferenciaId ?? ""));
    if (travada.erro) return travada;
    const { conferencia } = travada;
    const ids = conferencia.linhas.map((linha) => linha.id);
    await tx.saquinho.updateMany({ where: { linhaDaConferenciaId: { in: ids } }, data: SOLTAR_SAQUINHO });
    await tx.linhaDaConferencia.updateMany({ where: { conferenciaId: conferencia.id }, data: ZERAR_LINHA });
    await acertarSituacao(tx, conferencia.id, login, soltas);
    return { pedidoId: conferencia.pedido.id };
  });
  return responder(resultado, soltas);
}

/** A venda tem etiqueta do frete cuja compra ja baixou a caixa (a etiqueta comprada antes da conferencia). */
async function caixaJaBaixadaPeloFrete(pedidoId) {
  const envios = await prisma.envio.findMany({ where: { pedidoDeVendaId: pedidoId }, select: { id: true } });
  if (!envios.length) return false;
  const chaves = envios.map((envio) => `envio:${envio.id}:caixa`);
  return (await prisma.consumoDeInsumo.count({ where: { chave: { in: chaves }, devolvidoEm: null } })) > 0;
}

/**
 * A embalagem da venda conferida (tudo verde): grava a embalagem e o peso, e baixa 1 do insumo ligado a ela, com uma chave
 * nova a cada escolha. Trocar devolve o insumo da anterior; mudar so o peso nao baixa de novo. A venda cuja etiqueta do
 * frete ja baixou a caixa nao baixa outra (uma embalagem por venda).
 * @returns {Promise<{ ok: true, conferencia: object } | { ok: false, erro: string, conferencia: object|null }>}
 */
export async function escolherEmbalagem(conferenciaId, { embalagemId, pesoKg } = {}, { login = null } = {}) {
  const peso = lerPeso(pesoKg);
  const soltas = [];
  let baixar = null;
  const resultado = await prisma.$transaction(async (tx) => {
    const travada = await conferenciaTravada(tx, String(conferenciaId ?? ""));
    if (travada.erro) return travada;
    const { conferencia } = travada;
    const pedidoId = conferencia.pedido.id;
    if (conferencia.situacao !== "CONCLUIDA") return { erro: RECUSAS_DA_EMBALAGEM.naoConcluida, pedidoId };
    const embalagem = await tx.caixaDeEnvio.findUnique({ where: { id: String(embalagemId ?? "") }, select: { id: true, ativo: true, tipo: true, insumoId: true } });
    if (!embalagem || !embalagem.ativo) return { erro: RECUSAS_DA_EMBALAGEM.naoAchada, pedidoId };
    if (!tiposDoCanal(conferencia.pedido.canal).includes(embalagem.tipo)) return { erro: RECUSAS_DA_EMBALAGEM.foraDoCanal(conferencia.pedido.canal), pedidoId };
    if (!peso) return { erro: RECUSAS_DA_EMBALAGEM.peso, pedidoId };

    const mesma = conferencia.embalagemId === embalagem.id;
    let chaveDoInsumo = conferencia.chaveDoInsumo;
    if (!mesma) {
      if (conferencia.chaveDoInsumo) soltas.push(conferencia.chaveDoInsumo);
      chaveDoInsumo = embalagem.insumoId && !(await caixaJaBaixadaPeloFrete(pedidoId)) ? chaveDaEmbalagem(conferencia.id) : null;
      if (chaveDoInsumo) baixar = { chave: chaveDoInsumo, produtoId: embalagem.insumoId };
    }
    await tx.conferenciaDeVenda.update({
      where: { id: conferencia.id },
      data: { embalagemId: embalagem.id, pesoKg: peso, embalagemPor: login, embalagemEm: new Date(), chaveDoInsumo },
    });
    return { pedidoId };
  });
  if (baixar) {
    const resposta = await consumirInsumo({ ...baixar, quantidade: 1, origem: "conferencia" });
    if (!resposta.ok) console.error("[conferencia] baixa da embalagem", baixar.chave, resposta.erro);
  }
  return responder(resultado, soltas);
}

/** O Desfazer da embalagem: ela sai da conferencia e o insumo volta ao estoque. */
export async function tirarEmbalagem(conferenciaId) {
  const soltas = [];
  const resultado = await prisma.$transaction(async (tx) => {
    const travada = await conferenciaTravada(tx, String(conferenciaId ?? ""));
    if (travada.erro) return travada;
    const { conferencia } = travada;
    if (conferencia.chaveDoInsumo) soltas.push(conferencia.chaveDoInsumo);
    await tx.conferenciaDeVenda.update({ where: { id: conferencia.id }, data: SEM_EMBALAGEM });
    return { pedidoId: conferencia.pedido.id };
  });
  return responder(resultado, soltas);
}

// Os canais em que a nota achada dispara o e-mail do Rise: o ML entrega a nota ao comprador sozinho.
const CANAIS_QUE_RECEBEM_O_EMAIL = new Set(["BLING", "LOJA_INTEGRADA"]);
const FALHA_DA_LEITURA = "Não consegui ler a venda no canal. Tente de novo em 1 minuto.";

/**
 * O "Buscar nota" (entrega 3a, Task 3b): a nota que foi emitida FORA do Rise (a mao, no painel do Bling ou do ML). So le
 * a venda na origem (nunca escreve no canal) pelo mesmo caminho da rotina de pedidos e, se a nota ja esta autorizada,
 * ela vira a nota da venda (`notaOrigem` "CANAL", so quando ainda nao ha origem: "RISE" e "MANUAL" nunca sao trocadas).
 * Sem nota, nada e gravado. Nota pendente ou rejeitada grava a situacao (a leitura do pedido ja a traz) e diz `achou: false`.
 * `aoAutorizar` e o gancho do e-mail ao cliente (so Bling e Loja Integrada; a Task 4 liga o real).
 * @returns {Promise<{ ok: true, achou: boolean, conferencia: object|null } | { ok: false, erro: string, conferencia?: object|null }>}
 */
export async function buscarNotaDaConferencia(conferenciaId, { ml = null, li = null, bling = null, aoAutorizar = async () => {} } = {}) {
  const conferencia = await prisma.conferenciaDeVenda.findUnique({
    where: { id: String(conferenciaId ?? "") },
    include: { pedido: { select: { id: true, origem: true, idExterno: true, nf: true } } },
  });
  if (!conferencia) return { ok: false, erro: MENSAGENS_DA_NOTA.naoAchada };
  const { pedido } = conferencia;
  // Uma emissao do Rise no ar grava a propria nota: o Buscar nao disputa com ela.
  if (emissaoEmCurso(conferencia)) return { ok: false, erro: MENSAGENS_DA_NOTA.emAndamento, conferencia: await retrato(pedido.id) };

  let lido;
  try {
    lido = await lerPedidoDaOrigem(pedido.origem, pedido.idExterno, { ml, li, bling });
  } catch (erro) {
    console.error("[conferencia] buscar nota", conferencia.id, erro?.message ?? erro);
    return { ok: false, erro: FALHA_DA_LEITURA, conferencia: await retrato(pedido.id) };
  }
  const achouAlgo = Boolean(lido?.nf);
  if (!achouAlgo) return { ok: true, achou: false, conferencia: await retrato(pedido.id) };

  const antesAutorizada = NOTA_AUTORIZADA.has(String(pedido.nf?.status ?? "").toLowerCase());
  const aplicado = await aplicarPedidoLido(lido, { cliente: ml ?? clienteML() });
  const autorizada = !aplicado?.ignorado && NOTA_AUTORIZADA.has(String(lido.nf.status ?? "").toLowerCase());
  if (!autorizada) return { ok: true, achou: false, conferencia: await retrato(pedido.id) };

  // A nota autorizada resolve a duvida e o erro de uma nota perdida; a origem so entra quando ainda nao ha uma.
  await prisma.conferenciaDeVenda.updateMany({ where: { id: conferencia.id, notaOrigem: null }, data: { notaOrigem: "CANAL" } });
  await prisma.conferenciaDeVenda.update({ where: { id: conferencia.id }, data: { notaIncerta: false, notaErro: null } });
  if (!antesAutorizada && CANAIS_QUE_RECEBEM_O_EMAIL.has(pedido.origem)) {
    try {
      await aoAutorizar(conferencia.id);
    } catch (erro) {
      console.error("[conferencia] depois da nota autorizada", conferencia.id, erro?.message ?? erro);
    }
  }
  return { ok: true, achou: true, conferencia: await retrato(pedido.id) };
}

// ---- Informar nota pelo XML (entrega 3a, Task 3c) ----

const PASTA_DAS_NOTAS = ["dados", "notas"];
const LIMITE_DO_ARQUIVO = 5 * 1024 * 1024;
const TOLERANCIA_DO_VALOR = 0.05;
const MENSAGENS_DO_XML = Object.freeze({
  semXml: "Anexe o XML da nota.",
  naoEhXml: "O arquivo não é um XML.",
  naoEhNfe: "O XML não é de uma NF-e.",
  semChave: "O XML não traz a chave da nota.",
  pdfRuim: "O PDF não é um PDF.",
  grande: "Cada arquivo pode ter até 5 MB.",
  semEmpresa: "Cadastre o CNPJ em Configurações › Dados da empresa.",
  outraEmpresa: "A nota foi emitida por outro CNPJ, não o da empresa.",
  repetida: "Esta chave já está em outra venda.",
  outraNota: (numero) => `Esta venda já tem a nota ${numero ?? ""} autorizada.`.replace("  ", " "),
});

/**
 * Os arquivos (XML e PDF) da nota informada a mao que VALEM para a nota atual da venda, ou null. `notaArquivos` carrega a
 * chave dos arquivos; se a nota do pedido mudou depois (a leitura do canal trouxe outra, pela rotina de 5 min, pelo Buscar
 * nota ou pela releitura), os arquivos sao de outra nota e nunca devem ir ao cliente. Quem usa os arquivos (o e-mail) passa
 * por aqui, nunca le `notaArquivos` direto. `pedido` so precisa de `nf`.
 * @returns {{ chave: string, xml: string, pdf: string|null } | null}
 */
export function arquivosDaNota(conferencia, pedido) {
  const arquivos = conferencia?.notaArquivos;
  const chave = pedido?.nf?.chave;
  if (!arquivos?.xml || !arquivos.chave || !chave || arquivos.chave !== chave) return null;
  return { chave: arquivos.chave, xml: arquivos.xml, pdf: arquivos.pdf ?? null };
}

const emBytes = (valor) => (valor ? Buffer.from(valor) : null);

/**
 * "Informar nota pelo XML": a nota foi emitida onde o Rise nao le (o painel da Loja Integrada, o canal fora do ar) e a
 * pessoa anexa o XML (e, se tiver, o PDF). O XML e conferido (e NF-e, e do CNPJ da empresa, o total bate com o da venda
 * em ate R$0,05 e a chave nao esta em outra venda) e vira a nota da venda, na mesma forma que as leituras do canal gravam
 * (`PedidoDeVenda.nf`), com `status` "autorizada" para o fluxo seguir. Diferencas:
 *  - `nf.manual: true` e a marca que protege esta nota da leitura de 5 min dos pedidos (`aplicarPedidoLido`): a nota
 *    informada a mao nao tem `idExterno`, e sem a marca uma leitura sem nota a apagaria;
 *  - `nf.xml` fica null (o texto fica em `dados/notas/<chave>.xml`, apontado por `ConferenciaDeVenda.notaArquivos`), para
 *    o JSON do pedido nao carregar o arquivo inteiro. O e-mail ao cliente anexa esses arquivos (ruling R4).
 * So o valor diferente pode ser forcado (`forcarValor`, o "Usar assim mesmo"): CNPJ de outra empresa e chave repetida nunca.
 * Recusa enquanto uma emissao do Rise estiver em curso. `aoAutorizar` e o gancho do e-mail (Bling e Loja Integrada).
 * @param {{ xml?: Buffer|Uint8Array|null, pdf?: Buffer|Uint8Array|null }} arquivos
 * @returns {Promise<{ ok: true, aviso?: string, conferencia: object|null } | { ok: false, erro: string, podeForcar?: boolean, conferencia?: object|null }>}
 */
export async function informarNotaPeloXml(conferenciaId, arquivos = {}, { login = null, forcarValor = false, aoAutorizar = async () => {} } = {}) {
  const conferencia = await prisma.conferenciaDeVenda.findUnique({
    where: { id: String(conferenciaId ?? "") },
    include: { pedido: { select: { id: true, origem: true, total: true, nf: true } } },
  });
  if (!conferencia) return { ok: false, erro: MENSAGENS_DA_NOTA.naoAchada };
  const { pedido } = conferencia;
  const refazer = async (erro, extra = {}) => ({ ok: false, erro, ...extra, conferencia: await retrato(pedido.id) });
  if (emissaoEmCurso(conferencia)) return refazer(MENSAGENS_DA_NOTA.emAndamento);

  const xml = emBytes(arquivos?.xml);
  const pdf = emBytes(arquivos?.pdf);
  if (!xml || xml.length === 0) return refazer(MENSAGENS_DO_XML.semXml);
  if (xml.length > LIMITE_DO_ARQUIVO || (pdf?.length ?? 0) > LIMITE_DO_ARQUIVO) return refazer(MENSAGENS_DO_XML.grande);
  if (!pareceXml(xml)) return refazer(MENSAGENS_DO_XML.naoEhXml);
  const nota = lerXmlDaNfe(xml.toString("utf8"));
  if (!nota) return refazer(MENSAGENS_DO_XML.naoEhNfe);
  if (!/^\d{44}$/.test(nota.chave ?? "")) return refazer(MENSAGENS_DO_XML.semChave);
  if (pdf && pdf.length > 0 && pdf.subarray(0, 4).toString("latin1") !== "%PDF") return refazer(MENSAGENS_DO_XML.pdfRuim);

  const empresa = await lerDadosDaEmpresa();
  const cnpjDaEmpresa = String(empresa?.cnpj ?? "").replace(/\D/g, "");
  if (!cnpjDaEmpresa) return refazer(MENSAGENS_DO_XML.semEmpresa);
  if (nota.emitenteCnpj !== cnpjDaEmpresa) return refazer(MENSAGENS_DO_XML.outraEmpresa);

  // O parametro vai pelo template do Prisma ($queryRaw), nunca concatenado.
  const repetida = await prisma.$queryRaw`SELECT "id" FROM "PedidoDeVenda" WHERE "nf"->>'chave' = ${nota.chave} AND "id" <> ${pedido.id} LIMIT 1`;
  if (repetida.length > 0) return refazer(MENSAGENS_DO_XML.repetida);

  // Nota autorizada que ja esta na venda so e trocada quando e a mesma chave (informar de novo) ou uma nota informada a mao.
  const guardada = pedido.nf;
  if (guardada && NOTA_AUTORIZADA.has(String(guardada.status ?? "").toLowerCase()) && !guardada.manual && guardada.chave !== nota.chave) {
    return refazer(MENSAGENS_DO_XML.outraNota(guardada.numero));
  }

  const totalDaVenda = Number(pedido.total ?? 0);
  if (nota.valorTotal !== null && Math.abs(nota.valorTotal - totalDaVenda) > TOLERANCIA_DO_VALOR + 1e-9 && !forcarValor) {
    return refazer(`O total da nota (${emDinheiro(nota.valorTotal)}) é diferente do da venda (${emDinheiro(totalDaVenda)}).`, { podeForcar: true });
  }

  const pasta = path.join(process.cwd(), ...PASTA_DAS_NOTAS);
  await mkdir(pasta, { recursive: true });
  const caminhoXml = [...PASTA_DAS_NOTAS, `${nota.chave}.xml`].join("/");
  const caminhoPdf = pdf && pdf.length > 0 ? [...PASTA_DAS_NOTAS, `${nota.chave}.pdf`].join("/") : null;
  await writeFile(path.join(pasta, `${nota.chave}.xml`), xml);
  if (caminhoPdf) await writeFile(path.join(pasta, `${nota.chave}.pdf`), pdf);

  const antesAutorizada = NOTA_AUTORIZADA.has(String(guardada?.status ?? "").toLowerCase());
  const gravou = await prisma.$transaction(async (tx) => {
    await travar(tx, conferencia.id);
    const atual = await tx.conferenciaDeVenda.findUnique({ where: { id: conferencia.id }, select: { notaEmissaoEm: true } });
    // Uma emissao do Rise pode ter comecado entre a leitura do topo e a trava.
    if (emissaoEmCurso(atual ?? {})) return false;
    await tx.pedidoDeVenda.update({
      where: { id: pedido.id },
      data: {
        nf: {
          origem: pedido.origem,
          idExterno: null,
          numero: nota.numero,
          serie: nota.serie,
          chave: nota.chave,
          emitidaEm: nota.emitidaEm ? nota.emitidaEm.toISOString() : null,
          status: "autorizada",
          urlPdf: null,
          urlXml: null,
          xml: null,
          manual: true,
        },
      },
    });
    await tx.conferenciaDeVenda.update({
      where: { id: conferencia.id },
      data: { notaOrigem: "MANUAL", notaArquivos: { chave: nota.chave, xml: caminhoXml, pdf: caminhoPdf }, notaErro: null, notaIncerta: false, notaEm: new Date(), notaPor: login },
    });
    return true;
  });
  if (!gravou) return refazer(MENSAGENS_DA_NOTA.emAndamento);

  if (!antesAutorizada && CANAIS_QUE_RECEBEM_O_EMAIL.has(pedido.origem)) {
    try {
      await aoAutorizar(conferencia.id);
    } catch (erro) {
      console.error("[conferencia] depois da nota informada", conferencia.id, erro?.message ?? erro);
    }
  }
  return { ok: true, ...(caminhoPdf ? {} : { aviso: "PDF não informado." }), conferencia: await retrato(pedido.id) };
}
