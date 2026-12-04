import { prisma } from "@/lib/db";
import { linkDoQr } from "@/lib/etiquetas/codigo";
import { impressaoDaConfig, lerConfigDeEtiquetas, medidasDaConfig } from "@/lib/etiquetas/config";
import { desenharLinha } from "@/lib/etiquetas/desenho";
import { bytesDaLinguagem } from "@/lib/etiquetas/linguagem";
import { dadosParaDesenho } from "@/lib/etiquetas/saquinhos";
import { aoImprimir } from "@/lib/insumos/gatilhos";

/**
 * A fila de impressao (spec, "Impressao > Como funciona"): o Rise grava os bytes prontos na linguagem da impressora, o
 * programa do PC (`npm run impressao:pc`) pega um trabalho por vez, manda a impressora e devolve o resultado.
 *
 * O que nunca acontece: imprimir em dobro sozinho. Trabalho pego e sem resultado por mais de 2 min vira SEM_CONFIRMACAO (o
 * programa caiu no meio, a impressora pode ou nao ter impresso) e nao volta para a fila: o operador olha o rolo e manda
 * reimprimir se faltou.
 */

const SEM_CONFIRMACAO_DEPOIS_MS = 2 * 60_000;
const CONECTADA_ATE_MS = 30_000;

// Sem endereco publico (o Rise do PC), o QR aponta para a VPS.
const BASE_PUBLICA = () => process.env.APP_URL_PUBLICA || "https://rise.4hobby.com.br";

async function bytesDasEtiquetas(etiquetas, config) {
  const medidas = medidasDaConfig(config);
  const linhas = [];
  for (let i = 0; i < etiquetas.length; i += medidas.colunas) {
    linhas.push(await desenharLinha(etiquetas.slice(i, i + medidas.colunas), medidas));
  }
  return bytesDaLinguagem(config.linguagem, linhas, medidas, impressaoDaConfig(config));
}

/** Desenha os saquinhos (na ordem dos numeros), converte e poe na fila. */
export async function enfileirarSaquinhos(saquinhoIds, { pedidoPor = null } = {}) {
  const etiquetas = await dadosParaDesenho(saquinhoIds);
  if (!etiquetas.length) return { ok: false, erro: "Nenhum saquinho para imprimir." };
  const config = await lerConfigDeEtiquetas();
  const bytes = await bytesDasEtiquetas(etiquetas, config);
  const trabalho = await prisma.trabalhoDeImpressao.create({
    data: {
      tipo: "SAQUINHOS",
      saquinhoIds: etiquetas.map((e) => e.id),
      bytes,
      linguagem: config.linguagem,
      impressora: config.impressora,
      pedidoPor,
    },
    select: { id: true },
  });
  return { ok: true, trabalhoId: trabalho.id };
}

/** Uma linha de calibracao com a etiqueta de exemplo do desenho aprovado em todas as colunas. */
export async function enfileirarTeste({ pedidoPor = null } = {}) {
  const config = await lerConfigDeEtiquetas();
  const exemplo = {
    nome: "Módulo Relé 1 Canal 5V 10A com Optoacoplador para Arduino R3",
    sku: "100101",
    unidades: 5,
    unidadeDoProduto: "UN",
    localizacao: "M2",
    lote: 3,
    numero: 1,
    codigoDeBarras: "100101_5-3-1",
    linkQr: linkDoQr("100101", BASE_PUBLICA()),
  };
  const bytes = await bytesDasEtiquetas(Array.from({ length: config.colunas }, () => exemplo), config);
  const trabalho = await prisma.trabalhoDeImpressao.create({
    data: { tipo: "TESTE", saquinhoIds: [], bytes, linguagem: config.linguagem, impressora: config.impressora, pedidoPor },
    select: { id: true },
  });
  return { ok: true, trabalhoId: trabalho.id };
}

/**
 * O proximo trabalho para o programa do PC. Antes, todo IMPRIMINDO pego ha mais de 2 min vira SEM_CONFIRMACAO. O pendente
 * mais antigo e pego com FOR UPDATE SKIP LOCKED: dois programas (ou dois pedidos do mesmo) nunca levam o mesmo trabalho.
 * @returns {Promise<{ id: string, impressora: string | null, bytes: Buffer } | null>}
 */
export async function pegarProximoTrabalho(agora = new Date()) {
  await prisma.trabalhoDeImpressao.updateMany({
    where: { situacao: "IMPRIMINDO", pegoEm: { lt: new Date(agora.getTime() - SEM_CONFIRMACAO_DEPOIS_MS) } },
    data: { situacao: "SEM_CONFIRMACAO", bytes: null, terminadoEm: agora },
  });
  return prisma.$transaction(async (tx) => {
    const [livre] = await tx.$queryRaw`
      SELECT "id" FROM "TrabalhoDeImpressao"
      WHERE "situacao" = 'PENDENTE'
      ORDER BY "criadoEm"
      LIMIT 1
      FOR UPDATE SKIP LOCKED`;
    if (!livre) return null;
    const trabalho = await tx.trabalhoDeImpressao.update({
      where: { id: livre.id },
      data: { situacao: "IMPRIMINDO", pegoEm: agora },
      select: { id: true, impressora: true, bytes: true },
    });
    return { ...trabalho, bytes: Buffer.from(trabalho.bytes ?? []) };
  });
}

/**
 * O que o programa devolveu. Vale tambem para o SEM_CONFIRMACAO (o programa demorou e respondeu depois: a resposta dele e
 * mais certa que a suposicao). Os bytes saem em qualquer fim.
 */
export async function registrarResultado(id, { ok, erro = null } = {}, { aoImprimir: gatilho = aoImprimir } = {}) {
  const trabalho = await prisma.trabalhoDeImpressao.findUnique({ where: { id: String(id ?? "") }, select: { id: true, tipo: true, situacao: true, saquinhoIds: true } });
  if (!trabalho) return { ok: false, status: 404, erro: "Trabalho de impressão não encontrado." };
  if (!["IMPRIMINDO", "SEM_CONFIRMACAO"].includes(trabalho.situacao)) {
    return { ok: false, status: 409, erro: `O trabalho já está ${trabalho.situacao}.` };
  }
  const agora = new Date();
  await prisma.trabalhoDeImpressao.update({
    where: { id: trabalho.id },
    data: {
      situacao: ok ? "IMPRESSO" : "FALHOU",
      erro: ok ? null : String(erro ?? "A impressora recusou.").slice(0, 500),
      terminadoEm: agora,
      bytes: null,
    },
  });
  if (ok && trabalho.saquinhoIds.length) {
    await prisma.saquinho.updateMany({ where: { id: { in: trabalho.saquinhoIds }, impressoEm: null }, data: { impressoEm: agora } });
  }
  // A baixa dos insumos (etiqueta, ribbon, saquinho zip) vem DEPOIS de a impressao estar gravada e nunca a desfaz: a
  // etiqueta ja saiu da impressora, e a contagem do insumo que falhar se acerta pelo Ajustar estoque.
  if (ok) {
    try {
      await gatilho({ id: trabalho.id, tipo: trabalho.tipo, saquinhoIds: trabalho.saquinhoIds });
    } catch (falha) {
      console.error("[etiquetas] baixa dos insumos", trabalho.id, falha);
    }
  }
  return { ok: true };
}

/** O sinal de vida do programa, a cada poucos segundos, com as impressoras que o Windows dele enxerga. */
export async function registrarSinal({ versao = null, impressoras = [] } = {}) {
  const lista = (Array.isArray(impressoras) ? impressoras : [])
    .map((nome) => String(nome ?? "").trim().slice(0, 100))
    .filter(Boolean)
    .slice(0, 20);
  await prisma.configDeEtiquetas.upsert({
    where: { id: "etiquetas" },
    create: { id: "etiquetas", programaSinalEm: new Date(), programaVersao: versao ? String(versao).slice(0, 40) : null, programaImpressoras: lista },
    update: { programaSinalEm: new Date(), programaVersao: versao ? String(versao).slice(0, 40) : null, programaImpressoras: lista },
  });
}

export async function estadoDoTrabalho(id) {
  const trabalho = await prisma.trabalhoDeImpressao.findUnique({ where: { id: String(id ?? "") }, select: { situacao: true, erro: true } });
  return trabalho ? { situacao: trabalho.situacao, erro: trabalho.erro } : null;
}

/** Conectada = o programa deu sinal ha menos de 30 s. */
export async function estadoDaImpressora(agora = new Date()) {
  const [config, pendentes] = await Promise.all([lerConfigDeEtiquetas(), prisma.trabalhoDeImpressao.count({ where: { situacao: "PENDENTE" } })]);
  const sinalEm = config.programaSinalEm;
  return {
    conectada: Boolean(sinalEm) && agora.getTime() - sinalEm.getTime() < CONECTADA_ATE_MS,
    sinalEm,
    versao: config.programaVersao,
    impressoras: Array.isArray(config.programaImpressoras) ? config.programaImpressoras : [],
    pendentes,
  };
}
