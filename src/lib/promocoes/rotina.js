import { prisma } from "@/lib/db";
import { clienteBling } from "@/lib/blingSync/cliente";
import { clienteLI } from "@/lib/canaisDeVenda/li/cliente";
import { clienteML } from "@/lib/canaisDeVenda/ml/cliente";
import { aplicarLojaBalcao, conferirDevolvida, devolverLojaBalcao } from "@/lib/promocoes/lojaBalcao";
import { MAXIMO_DE_TENTATIVAS, ESPERA_ENTRE_TENTATIVAS_MS, SITUACOES_ABERTAS, pegarParaAplicar, pegarParaDevolver } from "@/lib/promocoes/banco";
import { comPrefixo, lugaresComPrecoDaPromocao } from "@/lib/promocoes/falha";
import { aplicarML, conferirDevolvidaML, devolverML } from "@/lib/promocoes/ml";

const GRUPOS = ["LOJA_BALCAO", "ML"];

/**
 * A rotina `promocoes` do worker (spec 2026-12-04-central-de-promocoes, secao 7.4), a cada 5 minutos:
 *   1. AGENDADA que chegou -> aplica (APLICANDO antes de escrever, pelo `pegarParaAplicar`);
 *   2. ATIVA que passou do fim (ou saiu pelo "Sair") -> devolve;
 *   3. uma vez por dia, confere que as ENCERRADA dos ultimos 7 dias tem o preco de volta.
 *
 * Nunca lanca (como as outras rotinas): um erro inesperado volta em `{ motivo: "erro", erro }` para a Saude do Rise.
 * Dois grupos: LOJA_BALCAO (Bling e LI, `lojaBalcao.js`) e ML (um anuncio, `ml.js`); cada promocao pega vai pelo seu `grupo`.
 */

const DIA_MS = 24 * 60 * 60 * 1000;
const JANELA_DA_CONFERENCIA_MS = 7 * DIA_MS;
/// Teto de promocoes por volta: uma lista enorme de uma vez (carga) nao pode prender o worker; as demais saem na volta seguinte.
const TETO_POR_VOLTA = 50;
/// Folga entre a devolucao e a primeira conferencia: o canal pode mostrar o preco antigo por um tempo (cache da LI).
const ESPERA_DA_CONFERENCIA_MS = 60 * 60 * 1000;

/** Quando a promocao foi devolvida: o ultimo `devolvidoEm` dos passos; sem nenhum, o `fim`. */
function devolvidaEm(promocao) {
  const datas = Object.values(promocao.passos ?? {}).map((passo) => Date.parse(passo?.devolvidoEm)).filter(Number.isFinite);
  return datas.length ? Math.max(...datas) : new Date(promocao.fim).getTime();
}

const mensagem = (erro) => String(erro?.message ?? erro);

/** AGENDADA cujo fim ja passou antes de ser aplicada (o worker ficou parado): nao ha o que aplicar, vira CANCELADA. */
const doEscopo = (filtro) => (filtro?.skuPrefixo ? { produto: { sku: { startsWith: String(filtro.skuPrefixo) } } } : {});

async function expirarAgendadas(agora, filtro) {
  await prisma.promocao.updateMany({
    where: { grupo: { in: GRUPOS }, origem: "RISE", situacao: "AGENDADA", fim: { lte: agora }, ...doEscopo(filtro) },
    data: { situacao: "CANCELADA", erro: "Passou do fim sem chegar a ser aplicada.", atualizadoEm: agora },
  });
}

/**
 * APLICANDO ou DEVOLVENDO com as 3 tentativas gastas e a locacao vencida: a volta caiu no meio (a rotina nunca fecha a
 * tentativa sem gravar). Nao ha mais quem pegue, entao fecha como FALHOU para o aviso sair em vez de ficar preso.
 */
async function fecharEsgotadas(agora, filtro) {
  const presas = await prisma.promocao.findMany({
    where: { grupo: { in: GRUPOS }, origem: "RISE", situacao: { in: ["APLICANDO", "DEVOLVENDO"] }, tentativas: { gte: MAXIMO_DE_TENTATIVAS }, proximaTentativaEm: { lte: agora }, ...doEscopo(filtro) },
    select: { id: true, situacao: true, grupo: true },
  });
  let falhas = 0;
  for (const p of presas) {
    const momento = p.situacao === "APLICANDO" ? "aplicar" : "devolver";
    const { count } = await prisma.promocao.updateMany({
      where: { id: p.id, situacao: p.situacao },
      data: { situacao: "FALHOU", proximaTentativaEm: null, erro: comPrefixo(momento, `a rotina caiu no meio nas 3 tentativas. ${p.grupo === "ML" ? "Conferir a promoção no painel do Mercado Livre." : "Conferir à mão o preço no Bling e na Loja Integrada."}`), atualizadoEm: agora },
    });
    falhas += count;
  }
  return falhas;
}

/**
 * Grava o que a aplicacao ou a devolucao fez. Tudo (passos e precoAntes) vai a cada volta, ate a que falha: eles sao a unica
 * memoria do preco de antes e do que cada lugar ja fez. O `updateMany` confere a situacao: se alguem a mudou por baixo
 * (nao pode, hoje), a gravacao nao desfaz.
 *
 * @returns {Promise<"ok"|"tentar"|"falhou"|"desfazer">} o que aconteceu com a promocao nesta volta
 */
async function gravarResultado(promocao, resultado, { momento, agora }) {
  const dados = { passos: resultado.passos, atualizadoEm: agora };
  if (resultado.precoAntes) dados.precoAntes = resultado.precoAntes;

  let destino;
  if (resultado.situacao === "ATIVA" || resultado.situacao === "ENCERRADA") {
    Object.assign(dados, { situacao: resultado.situacao, tentativas: 0, proximaTentativaEm: null, erro: null });
    destino = "ok";
  } else if (resultado.situacao === "FALHOU" || promocao.tentativas >= MAXIMO_DE_TENTATIVAS) {
    // Falha sem como tentar de novo (nenhum lugar tem o produto) ou as 3 tentativas gastas.
    const erro = comPrefixo(momento, resultado.erro ?? "falhou");
    // Meia aplicacao (o Bling aplicou e a LI nao): FALHOU deixaria o preco da promocao no lugar aplicado para sempre, passando
    // do fim, ate alguem clicar Sair. Entao desfaz sozinha, como o Sair: DEVOLVENDO com 3 tentativas novas e fim = agora.
    // `aplicacaoFalhou` guarda o que o aviso precisa dizer, porque o `erro` some quando a devolucao fecha ENCERRADA.
    const presos = momento === "aplicar" ? lugaresComPrecoDaPromocao({ passos: resultado.passos, precoPromocional: promocao.precoPromocional }) : [];
    if (presos.length) {
      dados.passos = { ...resultado.passos, aplicacaoFalhou: { em: agora.toISOString(), erro: resultado.erro ?? "falhou", ficou: presos.join("; ") } };
      const fim = new Date(promocao.fim);
      Object.assign(dados, { situacao: "DEVOLVENDO", tentativas: 0, proximaTentativaEm: null, erro, fim: fim.getTime() < agora.getTime() ? fim : agora });
      destino = "desfazer";
    } else {
      Object.assign(dados, { situacao: "FALHOU", proximaTentativaEm: null, erro });
      destino = "falhou";
    }
  } else {
    // Segue na mesma situacao e espera 10 min; o erro fica visivel na Central enquanto isso.
    Object.assign(dados, { proximaTentativaEm: new Date(agora.getTime() + ESPERA_ENTRE_TENTATIVAS_MS), erro: comPrefixo(momento, resultado.erro ?? "falhou") });
    destino = "tentar";
  }
  await prisma.promocao.updateMany({ where: { id: promocao.id, situacao: promocao.situacao }, data: dados });
  return destino;
}

/** A conferencia diaria: as ENCERRADA dos ultimos 7 dias estao com o preco de volta? */
async function conferirEncerradas({ bling, li, ml, agora, filtro }) {
  const candidatas = await prisma.promocao.findMany({
    where: {
      grupo: { in: GRUPOS },
      origem: "RISE",
      situacao: "ENCERRADA",
      ...doEscopo(filtro),
      fim: { gte: new Date(agora.getTime() - JANELA_DA_CONFERENCIA_MS) },
      OR: [{ conferidaEm: null }, { conferidaEm: { lte: new Date(agora.getTime() - DIA_MS) } }],
    },
    include: { produto: { select: { sku: true, tituloBase: true, blingId: true, precoVenda: true, anuncios: { select: { canal: true, idExterno: true } } } } },
    orderBy: { fim: "asc" },
    take: TETO_POR_VOLTA,
  });
  let conferidas = 0;
  let falhas = 0;
  for (const p of candidatas) {
    // Devolvida ha menos de 1 h (inclusive nesta mesma volta): a leitura pode vir do cache da LI ainda com o preco da promocao
    // e acusaria um FALHOU falso. Fica para a volta seguinte, sem gravar `conferidaEm`.
    if (agora.getTime() - devolvidaEm(p) < ESPERA_DA_CONFERENCIA_MS) continue;
    // Outra promocao ja aberta no mesmo anuncio (a nova do Rise): o que o ML mostra agora e dela, nao prova nada sobre esta.
    if (p.grupo === "ML" && p.anuncioId && (await prisma.promocao.count({ where: { anuncioId: p.anuncioId, id: { not: p.id }, situacao: { in: SITUACOES_ABERTAS } } })) > 0) continue;
    const comNumeros = { ...p, precoPromocional: Number(p.precoPromocional), produto: { ...p.produto, precoVenda: Number(p.produto.precoVenda) } };
    const lida = p.grupo === "ML" ? await conferirDevolvidaML(comNumeros, { ml }) : await conferirDevolvida(comNumeros, { bling, li });
    conferidas += 1;
    if (lida.ok) {
      await prisma.promocao.update({ where: { id: p.id }, data: { conferidaEm: agora, atualizadoEm: agora } });
      continue;
    }
    // So nao conseguiu LER (rede, 429): nao prova que o preco ficou. Tenta de novo na proxima volta, sem alarme falso.
    if (lida.diferencas.every((d) => /não consegui ler/.test(d))) {
      falhas += 1;
      continue;
    }
    // O lugar cujo preco nao voltou volta a valer como aplicado e NAO devolvido (guarda o que achou): assim a falha bloqueia nova
    // promocao, o Sair a desfaz e a proxima devolucao reescreve o preco de antes.
    const passos = JSON.parse(JSON.stringify(p.passos ?? {}));
    for (const chave of Object.keys(lida.fora ?? {})) {
      const { devolvidoEm: _, ...resto } = passos[chave] ?? {};
      void _;
      // Sem `aplicadoEm` o lugar nao contaria como "preco da promocao ficou" e o aviso sairia sem dizer onde.
      passos[chave] = { ...resto, aplicadoEm: resto.aplicadoEm ?? agora.toISOString(), encontrado: lida.fora[chave] };
    }
    await prisma.promocao.update({
      where: { id: p.id },
      data: { situacao: "FALHOU", passos, erro: comPrefixo("conferir", lida.diferencas.join(" ")), atualizadoEm: agora },
    });
    falhas += 1;
  }
  return { conferidas, falhas };
}

/**
 * Uma volta da rotina.
 *
 * @param {{ bling?, ml?, li?, agora?: Date, filtro?: { skuPrefixo: string } }} [opcoes] `filtro` limita a volta aos produtos cujo
 *   SKU comeca assim (so o teste; o worker nao passa e a volta olha tudo).
 *   Os clientes sao os reais por padrao (os da escrita passam pelas
 *   travas `exigirEscrita`); o teste passa os falsos.
 * @returns {Promise<{ aplicadas: number, devolvidas: number, falhas: number, conferidas: number, motivo?: string, erro?: string }>}
 */
export async function rodarPromocoes({ bling = null, ml = null, li = null, agora = new Date(), filtro = null } = {}) {
  const resultado = { aplicadas: 0, devolvidas: 0, falhas: 0, conferidas: 0 };
  try {
    const clientes = { bling: bling ?? clienteBling(), li: li ?? clienteLI(), ml: ml ?? clienteML(), agora, filtro };

    await expirarAgendadas(agora, filtro);
    resultado.falhas += await fecharEsgotadas(agora, filtro);

    for (let i = 0; i < TETO_POR_VOLTA; i++) {
      const promocao = await pegarParaAplicar(agora, filtro);
      if (!promocao) break;
      const feito = promocao.grupo === "ML" ? await aplicarML(promocao, clientes) : await aplicarLojaBalcao(promocao, clientes);
      const destino = await gravarResultado(promocao, feito, { momento: "aplicar", agora });
      if (destino === "ok") resultado.aplicadas += 1;
      else resultado.falhas += 1;
    }

    for (let i = 0; i < TETO_POR_VOLTA; i++) {
      const promocao = await pegarParaDevolver(agora, filtro);
      if (!promocao) break;
      const feito = promocao.grupo === "ML" ? await devolverML(promocao, clientes) : await devolverLojaBalcao(promocao, clientes);
      const destino = await gravarResultado(promocao, feito, { momento: "devolver", agora });
      if (destino === "ok") resultado.devolvidas += 1;
      else resultado.falhas += 1;
    }

    const conferencia = await conferirEncerradas(clientes);
    resultado.conferidas = conferencia.conferidas;
    resultado.falhas += conferencia.falhas;
    return resultado;
  } catch (erro) {
    console.error("[promocoes] volta:", mensagem(erro));
    return { ...resultado, motivo: "erro", erro: mensagem(erro) };
  }
}
