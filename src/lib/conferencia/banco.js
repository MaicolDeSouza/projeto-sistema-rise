import { prisma } from "@/lib/db";
import { urlDe } from "@/lib/arquivos";
import { lerCodigoBipado } from "@/lib/etiquetas/codigo";
import { enviosDoRiseDasVendas, produtosDasVendas } from "@/lib/pedidos/folha/banco";
import { codigoDaVenda, envioDaFolha, linhasDaVenda, observacoesDaFolha, prazoDaFolha } from "@/lib/pedidos/folha/dados";
import { RECUSAS, chaveDaLinha, faltaNaLinha, podeConferir, resumoDaConferencia, situacaoDaLinha, sincronizarLinhas, tipoDoBipe } from "@/lib/conferencia/regras";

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
      conferencia: { include: { linhas: { include: { saquinhos: { select: { codigo: true }, orderBy: { saiuEm: "asc" } } } } } },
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
  };
}

/** Conclui com tudo verde; volta a aberta quando uma linha deixou de estar completa. Devolve se ficou concluida. */
async function acertarSituacao(tx, conferenciaId, login) {
  const [conferencia, linhas] = await Promise.all([
    tx.conferenciaDeVenda.findUnique({ where: { id: conferenciaId }, select: { situacao: true } }),
    tx.linhaDaConferencia.findMany({ where: { conferenciaId } }),
  ]);
  const { concluida } = resumoDaConferencia(linhas);
  if (concluida && conferencia.situacao !== "CONCLUIDA") {
    await tx.conferenciaDeVenda.update({ where: { id: conferenciaId }, data: { situacao: "CONCLUIDA", concluidaPor: login, concluidaEm: new Date() } });
  } else if (!concluida && conferencia.situacao === "CONCLUIDA") {
    await tx.conferenciaDeVenda.update({ where: { id: conferenciaId }, data: { situacao: "ABERTA", concluidaPor: null, concluidaEm: null } });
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
    await acertarSituacao(tx, conferenciaId, login);
  });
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

// A escrita, com a recusa ja respondida com o retrato atual (a segunda pessoa ve a contagem de agora).
async function responder(resultado) {
  const conferencia = resultado.pedidoId ? await retrato(resultado.pedidoId) : null;
  if (resultado.erro) return { ok: false, erro: resultado.erro, conferencia };
  return { ok: true, ...(resultado.som ? { som: resultado.som } : {}), conferencia };
}

/** Le a conferencia travada e confere se a venda ainda pode ser conferida. */
async function conferenciaTravada(tx, conferenciaId) {
  await travar(tx, conferenciaId);
  const conferencia = await tx.conferenciaDeVenda.findUnique({
    where: { id: conferenciaId },
    include: { pedido: { select: { id: true, status: true } }, linhas: true },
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
    const concluida = await acertarSituacao(tx, conferencia.id, login);
    return { pedidoId, som: concluida ? "concluida" : saquinho.unidades === falta ? "linha" : "certo" };
  });
  return responder(resultado);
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
  const resultado = await prisma.$transaction(async (tx) => {
    const travada = await linhaTravada(tx, linhaId);
    if (travada.erro) return travada;
    const { linha, conferencia, pedidoId } = travada;
    if (faltaNaLinha(linha) === 0) return { erro: RECUSAS.linhaCompleta, pedidoId };
    await tx.linhaDaConferencia.update({ where: { id: linha.id }, data: { aceita: linha.pedida - linha.bipada, aceitaPor: login, aceitaEm: new Date() } });
    await acertarSituacao(tx, conferencia.id, login);
    return { pedidoId };
  });
  return responder(resultado);
}

/** O Desfazer da linha: a contagem volta a zero e os saquinhos dela ficam livres. */
export async function desfazerLinha(linhaId, { login = null } = {}) {
  const resultado = await prisma.$transaction(async (tx) => {
    const travada = await linhaTravada(tx, linhaId);
    if (travada.erro) return travada;
    const { linha, conferencia, pedidoId } = travada;
    await tx.saquinho.updateMany({ where: { linhaDaConferenciaId: linha.id }, data: SOLTAR_SAQUINHO });
    await tx.linhaDaConferencia.update({ where: { id: linha.id }, data: ZERAR_LINHA });
    await acertarSituacao(tx, conferencia.id, login);
    return { pedidoId };
  });
  return responder(resultado);
}

/** Reabrir conferencia: tudo volta a pendente e os saquinhos ficam livres. Nao desfaz nota nem etiqueta (entrega 3). */
export async function reabrirConferencia(conferenciaId, { login = null } = {}) {
  const resultado = await prisma.$transaction(async (tx) => {
    const travada = await conferenciaTravada(tx, String(conferenciaId ?? ""));
    if (travada.erro) return travada;
    const { conferencia } = travada;
    const ids = conferencia.linhas.map((linha) => linha.id);
    await tx.saquinho.updateMany({ where: { linhaDaConferenciaId: { in: ids } }, data: SOLTAR_SAQUINHO });
    await tx.linhaDaConferencia.updateMany({ where: { conferenciaId: conferencia.id }, data: ZERAR_LINHA });
    await acertarSituacao(tx, conferencia.id, login);
    return { pedidoId: conferencia.pedido.id };
  });
  return responder(resultado);
}
