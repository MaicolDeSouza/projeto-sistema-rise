import { prisma } from "@/lib/db";
import { diaEmSP, prazoDeFerias, validarFerias } from "@/lib/ferias/regras";

/**
 * As Ferias da loja sao INDEPENDENTES por canal desde 15/12/2026 (pedido do dono: "Deixar independente as ferias do ml
 * e da Li", Opcao 1: cada canal com as proprias datas e o proprio ligar/desligar). Cada canal guarda as suas em
 * `ConfigCanal.ferias` da PROPRIA linha (MERCADO_LIVRE e LOJA_INTEGRADA), no mesmo formato:
 * { ultimoDiaDePostagem, volta, agendadoEm, desligarPedidoEm?, encerradoEm?, ...o que a rotina anota }, e o Mercado
 * Livre tem ainda `modo`: "prazo" | "modoFerias". O que foi APLICADO em cada anuncio e produto fica nas duas tabelas.
 *
 * De 06 a 15/12/2026 era uma configuracao so na linha MERCADO_LIVRE ({ ..., ml: modo, li: boolean }); lida aqui, a do ML
 * vira `modo`. Com `li: true` e a linha da LI vazia, a LI herda as datas da antiga: em 14/12/2026 havia ferias agendadas
 * assim na VPS, a rotina travou 731 produtos e, com o `li` ignorado, a LI ficou "Sem ferias" com tudo sob consulta e
 * nada para soltar (corrigido a mao na VPS em 15/12/2026, scripts/ferias-li-orfas.js).
 */

export const CANAIS_DE_FERIAS = { ml: "MERCADO_LIVRE", li: "LOJA_INTEGRADA" };
export const NOME_DO_CANAL = { ml: "Mercado Livre", li: "Loja Integrada" };
const MODOS_DO_ML = ["prazo", "modoFerias"];

function linhaDo(canal) {
  const linha = CANAIS_DE_FERIAS[canal];
  if (!linha) throw new Error(`Canal de férias desconhecido: ${canal}`);
  return linha;
}

/** As ferias gravadas do canal ("ml" | "li"), ou nulo. */
export async function lerFerias(canal) {
  const linha = await prisma.configCanal.findUnique({ where: { canal: linhaDo(canal) }, select: { ferias: true } });
  const ferias = linha?.ferias;
  if (!ferias || typeof ferias !== "object" || Array.isArray(ferias)) return canal === "li" ? feriasAntigasDaLI() : null;
  if (canal !== "ml") return ferias;
  const { li: _antigo, ml: modoAntigo, ...resto } = ferias;
  return { ...resto, modo: resto.modo ?? modoAntigo ?? "prazo" };
}

/** As ferias da LI que ainda moram no formato antigo (linha MERCADO_LIVRE com `li: true`), ou nulo. */
async function feriasAntigasDaLI() {
  const linha = await prisma.configCanal.findUnique({ where: { canal: CANAIS_DE_FERIAS.ml }, select: { ferias: true } });
  const antiga = linha?.ferias;
  if (!antiga || typeof antiga !== "object" || antiga.li !== true) return null;
  const { ultimoDiaDePostagem, volta, agendadoEm, desligarPedidoEm, encerradoEm, ligadoEm, liConferidaEm, resumoDaLI } = antiga;
  const herdadas = { ultimoDiaDePostagem, volta, agendadoEm, desligarPedidoEm, encerradoEm, ligadoEm, liConferidaEm, resumoDaLI };
  return Object.fromEntries(Object.entries(herdadas).filter(([, valor]) => valor !== undefined));
}

async function gravarLinha(linha, ferias) {
  // `null` puro e recusado pelo Prisma num Json?; o SQL cru grava o nulo de verdade.
  const texto = ferias ? JSON.stringify(ferias) : null;
  await prisma.$executeRaw`
    INSERT INTO "ConfigCanal" ("canal", "ferias", "atualizadoEm") VALUES (${linha}::"Canal", ${texto}::jsonb, now())
    ON CONFLICT ("canal") DO UPDATE SET "ferias" = ${texto}::jsonb, "atualizadoEm" = now()`;
}

/**
 * Leva de vez a parte da LI do formato antigo para a linha da LI e tira o `li` da linha do ML. Roda antes de toda
 * gravacao: sem isso, o primeiro Salvar do ML (que grava sem o `li`) apagaria a heranca da LI no meio das ferias, e
 * um Cancelar da LI (linha nula) faria a antiga reaparecer.
 */
async function separarFeriasAntigasDaLI() {
  const herdadas = await feriasAntigasDaLI();
  if (!herdadas) return;
  const daLI = await prisma.configCanal.findUnique({ where: { canal: CANAIS_DE_FERIAS.li }, select: { ferias: true } });
  if (!daLI?.ferias) await gravarLinha(CANAIS_DE_FERIAS.li, herdadas);
  await gravarLinha(CANAIS_DE_FERIAS.ml, await lerFerias("ml"));
}

async function gravar(canal, ferias) {
  await separarFeriasAntigasDaLI();
  await gravarLinha(linhaDo(canal), ferias);
}

/** Quantos anuncios/produtos ainda tem as ferias aplicadas no canal. */
export function pendentesNoCanal(canal) {
  return canal === "ml"
    ? prisma.feriasDoAnuncioML.count({ where: { prazoAplicado: { not: null } } })
    : prisma.feriasDoProdutoLI.count({ where: { bloqueado: true } });
}

/**
 * Agenda as ferias de UM canal: confere as datas, esvazia a tabela que sobrou das ferias anteriores DELE e grava
 * "agendada". Canal com ferias ligadas ou saindo nao reagenda por cima (o que esta aplicado se perderia).
 */
export async function agendarFerias(canal, { ultimoDiaDePostagem, volta, modo }, { agora = Date.now() } = {}) {
  linhaDo(canal);
  const conferidas = validarFerias({ ultimoDiaDePostagem, volta, hoje: diaEmSP(agora), teto: canal === "ml" ? undefined : null });
  if (!conferidas.ok) return conferidas;
  if (canal === "ml" && !MODOS_DO_ML.includes(modo)) return { ok: false, erro: "Escolha o que fazer no Mercado Livre." };
  if (await pendentesNoCanal(canal)) return { ok: false, erro: `Ainda há férias aplicadas no ${NOME_DO_CANAL[canal]}: desligue antes de agendar de novo.` };
  if (canal === "ml") await prisma.feriasDoAnuncioML.deleteMany({});
  else await prisma.feriasDoProdutoLI.deleteMany({});
  await gravar(canal, { ultimoDiaDePostagem, volta, ...(canal === "ml" ? { modo } : {}), estado: "agendada", agendadoEm: new Date(agora).toISOString() });
  return { ok: true };
}

/** "Desligar agora" de um canal: so anota o pedido; quem desfaz no canal e a rotina do worker. */
export async function pedirDesligamento(canal, { agora = Date.now() } = {}) {
  const ferias = await lerFerias(canal);
  if (!ferias) return { ok: false, erro: `Não há férias agendadas no ${NOME_DO_CANAL[canal]}.` };
  if (!ferias.desligarPedidoEm) await gravar(canal, { ...ferias, desligarPedidoEm: new Date(agora).toISOString() });
  return { ok: true };
}

/** Junta `parcial` ao que esta gravado no canal (a rotina anota a ultima rodada, o resumo, o encerramento). */
export async function gravarFerias(canal, parcial) {
  const ferias = await lerFerias(canal);
  if (!ferias) return null;
  const novo = { ...ferias, ...parcial };
  await gravar(canal, novo);
  return novo;
}

/**
 * O prazo de ferias que os envios do Rise ao Mercado Livre levam hoje (Publicar, Sincronizar, Enviar mudancas): 0 fora
 * das ferias do ML e quando o dono escolheu o modo ferias do proprio ML (ai o Rise nao mexe em prazo).
 */
export async function diasDeFeriasNoML(agora = Date.now()) {
  const ferias = await lerFerias("ml");
  return ferias?.modo === "prazo" ? prazoDeFerias(ferias, agora) : 0;
}

/** Apaga a configuracao do canal (cancelar um agendamento que ainda nao ligou). */
export async function cancelarFerias(canal) {
  await gravar(canal, null);
}
