import { prisma } from "@/lib/db";
import { linkDoQr } from "@/lib/etiquetas/codigo";
import { impressaoDaConfig, impressaoMLDaConfig, lerConfigDeEtiquetas, medidasDaConfig } from "@/lib/etiquetas/config";
import { desenharLinha } from "@/lib/etiquetas/desenho";
import { bytesDaEtiqueta10x15, linhasDoPdf, pdfDeTeste10x15 } from "@/lib/etiquetas/etiqueta10x15";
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

/**
 * A etiqueta 10x15 do Mercado Livre (15/12/2026) usa a mesma fila, com duas regras proprias:
 * - vai para a impressora do ML (`impressoraML`), nunca para a de estoque;
 * - parada na fila por mais de 2 min, VENCE. A etiqueta de estoque pode esperar o programa voltar; a do ML nao: quem
 *   clicou ja desistiu e abriu o PDF, e a etiqueta sairia sozinha horas depois, em dobro, com a venda ja postada.
 */
const TIPOS_10X15 = ["ETIQUETA_ML", "TESTE_ML"];
const VENCE_DEPOIS_MS = 2 * 60_000;

export const MENSAGENS_DA_ETIQUETA_10X15 = {
  semImpressora: "Escolha a impressora da etiqueta do Mercado Livre em Configurações › Etiquetas.",
  semTeste: "Não consegui montar a etiqueta de teste.",
  venceu: "O programa do PC não pegou a etiqueta em 2 minutos.",
  cancelado: "Cancelado.",
};

// Trabalho vivo = ainda pode sair da impressora. E o que o indice unico parcial do banco cobre (um por conferencia).
const VIVAS = ["PENDENTE", "IMPRIMINDO"];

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

/** A etiqueta do ML (ou o teste 10x15) que ninguem pegou em 2 min vira FALHOU e perde os bytes. @returns {Promise<number>} quantas */
export async function vencerEtiquetasParadas(agora = new Date()) {
  const { count } = await prisma.trabalhoDeImpressao.updateMany({
    where: { tipo: { in: TIPOS_10X15 }, situacao: "PENDENTE", criadoEm: { lt: new Date(agora.getTime() - VENCE_DEPOIS_MS) } },
    data: { situacao: "FALHOU", erro: MENSAGENS_DA_ETIQUETA_10X15.venceu, bytes: null, terminadoEm: agora },
  });
  return count;
}

/**
 * O que o tempo decide sozinho: o pego ha mais de 2 min sem resposta vira SEM_CONFIRMACAO (todos os tipos) e a etiqueta do
 * ML parada vence. Roda quando o programa pede o proximo e tambem quando a tela pergunta pela etiqueta de uma venda: com o
 * programa caido ninguem pediria o proximo, a tela ficaria em "Imprimindo" para sempre e a venda nao poderia imprimir de novo.
 */
async function fecharTrabalhosParados(agora) {
  await prisma.trabalhoDeImpressao.updateMany({
    where: { situacao: "IMPRIMINDO", pegoEm: { lt: new Date(agora.getTime() - SEM_CONFIRMACAO_DEPOIS_MS) } },
    data: { situacao: "SEM_CONFIRMACAO", bytes: null, terminadoEm: agora },
  });
  await vencerEtiquetasParadas(agora);
}

const trabalhoVivoDa = (conferenciaId) =>
  prisma.trabalhoDeImpressao.findFirst({ where: { conferenciaId, situacao: { in: VIVAS } }, select: { id: true } });

/**
 * Poe na fila uma etiqueta 10x15 ja desenhada (`linhasDoPdf`). A venda que ja tem um trabalho vivo recebe ELE de volta
 * (`jaNaFila`): clicar duas vezes nao imprime duas etiquetas. Dois cliques no mesmo instante passam os dois pela leitura;
 * ai quem segura e o indice unico do banco, e o que perdeu a corrida devolve o trabalho do outro.
 *
 * @param {{ tipo: "ETIQUETA_ML" | "TESTE_ML", linhas: Array<{ largura: number, altura: number, bits: Buffer }>, conferenciaId?: string | null, pedidoPor?: string | null }} pedido
 * @returns {Promise<{ ok: true, trabalhoId: string, jaNaFila: boolean } | { ok: false, erro: string }>}
 */
export async function enfileirarEtiqueta10x15({ tipo, linhas, conferenciaId = null, pedidoPor = null }, agora = new Date()) {
  const impressao = impressaoMLDaConfig(await lerConfigDeEtiquetas());
  if (!impressao.impressora) return { ok: false, erro: MENSAGENS_DA_ETIQUETA_10X15.semImpressora };
  await fecharTrabalhosParados(agora);
  const doOutroClique = async () => {
    const vivo = conferenciaId ? await trabalhoVivoDa(conferenciaId) : null;
    return vivo ? { ok: true, trabalhoId: vivo.id, jaNaFila: true } : null;
  };
  const jaNaFila = await doOutroClique();
  if (jaNaFila) return jaNaFila;
  try {
    const trabalho = await prisma.trabalhoDeImpressao.create({
      data: {
        tipo,
        saquinhoIds: [],
        bytes: bytesDaEtiqueta10x15(linhas, impressao),
        linguagem: impressao.linguagem,
        impressora: impressao.impressora,
        conferenciaId,
        pedidoPor,
      },
      select: { id: true },
    });
    return { ok: true, trabalhoId: trabalho.id, jaNaFila: false };
  } catch (erro) {
    const outro = erro?.code === "P2002" ? await doOutroClique() : null;
    if (outro) return outro;
    throw erro;
  }
}

/** O botao "Imprimir teste 10x15": a pagina de teste pelo mesmo caminho da etiqueta de verdade (PDF, imagem, fila). */
export async function enfileirarTesteML({ pedidoPor = null } = {}) {
  // A impressora antes do desenho: sem ela nao ha por que montar a pagina.
  if (!impressaoMLDaConfig(await lerConfigDeEtiquetas()).impressora) return { ok: false, erro: MENSAGENS_DA_ETIQUETA_10X15.semImpressora };
  const lido = await linhasDoPdf(await pdfDeTeste10x15());
  if (!lido.ok) return { ok: false, erro: MENSAGENS_DA_ETIQUETA_10X15.semTeste };
  return enfileirarEtiqueta10x15({ tipo: "TESTE_ML", linhas: lido.linhas, pedidoPor });
}

/**
 * O proximo trabalho para o programa do PC. Antes, todo IMPRIMINDO pego ha mais de 2 min vira SEM_CONFIRMACAO e a etiqueta
 * do ML parada ha mais de 2 min vence. O pendente mais antigo e pego com FOR UPDATE SKIP LOCKED: dois programas (ou dois
 * pedidos do mesmo) nunca levam o mesmo trabalho.
 * @returns {Promise<{ id: string, impressora: string | null, bytes: Buffer } | null>}
 */
export async function pegarProximoTrabalho(agora = new Date()) {
  await fecharTrabalhosParados(agora);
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
  const trabalho = await prisma.trabalhoDeImpressao.findUnique({
    where: { id: String(id ?? "") },
    select: { id: true, tipo: true, situacao: true, saquinhoIds: true, conferenciaId: true, pedidoPor: true },
  });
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
  // A etiqueta do ML so conta como impressa AQUI, quando a impressora respondeu (e nao no clique): quem pediu e o login
  // gravado no trabalho. Reimprimir nao troca quem imprimiu primeiro nem quando. Nunca derruba a resposta ao programa:
  // a etiqueta ja saiu, e a conferencia pode ter sido apagada no meio.
  if (ok && trabalho.tipo === "ETIQUETA_ML" && trabalho.conferenciaId) {
    try {
      await prisma.conferenciaDeVenda.updateMany({
        where: { id: trabalho.conferenciaId, etiquetaImpressaEm: null },
        data: { etiquetaImpressaPor: trabalho.pedidoPor, etiquetaImpressaEm: agora },
      });
    } catch (falha) {
      console.error("[etiquetas] marcar a etiqueta do ML", trabalho.id, falha);
    }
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

/** Quem acompanha um trabalho (o botao de teste) ja ve o que o tempo decidiu, mesmo com o programa do PC desligado. */
export async function estadoDoTrabalho(id, agora = new Date()) {
  await fecharTrabalhosParados(agora);
  const trabalho = await prisma.trabalhoDeImpressao.findUnique({ where: { id: String(id ?? "") }, select: { situacao: true, erro: true } });
  return trabalho ? { situacao: trabalho.situacao, erro: trabalho.erro } : null;
}

/**
 * A ultima etiqueta do ML pedida para a venda (a tela pergunta a cada segundo enquanto imprime), ja com o que o tempo
 * decidiu. `null` = nunca foi pedida pelo Rise.
 * @returns {Promise<{ id: string, situacao: string, erro: string | null, criadoEm: Date } | null>}
 */
export async function estadoDaEtiquetaDaConferencia(conferenciaId, agora = new Date()) {
  const id = String(conferenciaId ?? "");
  if (!id) return null;
  await fecharTrabalhosParados(agora);
  return prisma.trabalhoDeImpressao.findFirst({
    where: { conferenciaId: id, tipo: "ETIQUETA_ML" },
    orderBy: { criadoEm: "desc" },
    select: { id: true, situacao: true, erro: true, criadoEm: true },
  });
}

/**
 * Tira da fila a etiqueta que o programa ainda nao pegou (o botao Cancelar de quando ele nao responde). A que ja esta na
 * impressora nao se cancela: `cancelado: false`. Se o programa pegar no mesmo instante, um dos dois perde no banco (a
 * condicao PENDENTE vale para ambos) e nunca acontece de cancelar E imprimir.
 */
export async function cancelarEtiquetaDaConferencia(conferenciaId) {
  const id = String(conferenciaId ?? "");
  if (!id) return { ok: true, cancelado: false };
  const { count } = await prisma.trabalhoDeImpressao.updateMany({
    where: { conferenciaId: id, tipo: "ETIQUETA_ML", situacao: "PENDENTE" },
    data: { situacao: "FALHOU", erro: MENSAGENS_DA_ETIQUETA_10X15.cancelado, bytes: null, terminadoEm: new Date() },
  });
  return { ok: true, cancelado: count > 0 };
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
