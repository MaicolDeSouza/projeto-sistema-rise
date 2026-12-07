import { prisma } from "@/lib/db";
import { diaEmSP, prazoDeFerias, validarFerias } from "@/lib/ferias/regras";

/**
 * A configuracao das Ferias da loja mora em `ConfigCanal.ferias` da linha MERCADO_LIVRE (uma so para todos os canais):
 * { ultimoDiaDePostagem, volta, ml: "prazo" | "modoFerias", li: boolean, estado, agendadoEm, desligarPedidoEm?,
 *   encerradoEm?, ...o que a rotina anota }. O que foi APLICADO em cada anuncio e produto fica nas duas tabelas.
 */

const CANAL = "MERCADO_LIVRE";
const OPCOES_DO_ML = ["prazo", "modoFerias"];

/** As ferias gravadas, ou nulo. */
export async function lerFerias() {
  const linha = await prisma.configCanal.findUnique({ where: { canal: CANAL }, select: { ferias: true } });
  const ferias = linha?.ferias;
  return ferias && typeof ferias === "object" && !Array.isArray(ferias) ? ferias : null;
}

async function gravar(ferias) {
  // `null` puro e recusado pelo Prisma num Json?; o SQL cru grava o nulo de verdade.
  const texto = ferias ? JSON.stringify(ferias) : null;
  await prisma.$executeRaw`
    INSERT INTO "ConfigCanal" ("canal", "ferias", "atualizadoEm") VALUES ('MERCADO_LIVRE'::"Canal", ${texto}::jsonb, now())
    ON CONFLICT ("canal") DO UPDATE SET "ferias" = ${texto}::jsonb, "atualizadoEm" = now()`;
}

/**
 * Agenda as ferias: confere as datas, esvazia o que sobrou de umas ferias anteriores e grava "agendada". Quem ja tem
 * ferias ligadas ou saindo nao reagenda por cima (o que esta aplicado nos canais se perderia).
 */
export async function agendarFerias({ ultimoDiaDePostagem, volta, ml, li }, { agora = Date.now() } = {}) {
  const conferidas = validarFerias({ ultimoDiaDePostagem, volta, hoje: diaEmSP(agora) });
  if (!conferidas.ok) return conferidas;
  if (!OPCOES_DO_ML.includes(ml)) return { ok: false, erro: "Escolha o que fazer no Mercado Livre." };
  const pendentes =
    (await prisma.feriasDoAnuncioML.count({ where: { prazoAplicado: { not: null } } })) +
    (await prisma.feriasDoProdutoLI.count({ where: { bloqueado: true } }));
  if (pendentes) return { ok: false, erro: "Ainda há férias aplicadas nos canais: desligue antes de agendar de novo." };
  await prisma.$transaction([prisma.feriasDoAnuncioML.deleteMany({}), prisma.feriasDoProdutoLI.deleteMany({})]);
  await gravar({ ultimoDiaDePostagem, volta, ml, li: Boolean(li), estado: "agendada", agendadoEm: new Date(agora).toISOString() });
  return { ok: true };
}

/** "Desligar agora": so anota o pedido; quem desfaz nos canais e a rotina do worker. */
export async function pedirDesligamento({ agora = Date.now() } = {}) {
  const ferias = await lerFerias();
  if (!ferias) return { ok: false, erro: "Não há férias agendadas." };
  if (!ferias.desligarPedidoEm) await gravar({ ...ferias, desligarPedidoEm: new Date(agora).toISOString() });
  return { ok: true };
}

/** Junta `parcial` ao que esta gravado (a rotina anota a ultima rodada, o resumo, o encerramento). */
export async function gravarFerias(parcial) {
  const ferias = await lerFerias();
  if (!ferias) return null;
  const novo = { ...ferias, ...parcial };
  await gravar(novo);
  return novo;
}

/**
 * O prazo de ferias que os envios do Rise ao Mercado Livre levam hoje (Publicar, Sincronizar, Enviar mudancas): 0 fora
 * das ferias e quando o dono escolheu o modo ferias do proprio ML (ai o Rise nao mexe em prazo).
 */
export async function diasDeFeriasNoML(agora = Date.now()) {
  const ferias = await lerFerias();
  return ferias?.ml === "prazo" ? prazoDeFerias(ferias, agora) : 0;
}

/** Apaga a configuracao (cancelar um agendamento que ainda nao ligou). */
export async function cancelarFerias() {
  await gravar(null);
}
