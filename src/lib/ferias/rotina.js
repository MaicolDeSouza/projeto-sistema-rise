import { prisma } from "@/lib/db";
import { clienteLI } from "@/lib/canaisDeVenda/li/cliente";
import { clienteML } from "@/lib/canaisDeVenda/ml/cliente";
import { gravarFerias, lerFerias } from "@/lib/ferias/banco";
import { bloquearNaLI, liberarNaLI } from "@/lib/ferias/li";
import { anunciosAtivosNoML, aplicarPrazoNoML, pausarNoML, retirarPrazoDoML } from "@/lib/ferias/ml";
import { diaEmSP, estadoDasFerias, prazoDeFerias } from "@/lib/ferias/regras";

/**
 * A rotina das Ferias da loja no worker (spec 2026-12-06-ferias-da-loja-design.md). A cada volta olha, CANAL POR CANAL
 * (as ferias do ML e da LI sao independentes desde 15/12/2026), em que ponto as ferias estao e faz so o que falta.
 * Nunca lanca, e o worker a chama SEM `await` (a rodada do 1o dia leva minutos).
 *
 * - ML ligada (modo "prazo"): a rodada do prazo quando o dia virou, e de hora em hora uma conferencia (anuncio que
 *   voltou a ativo sem prazo, PUT que tinha falhado). No "modoFerias" o Rise nao mexe no prazo: de hora em hora confere
 *   se sobrou algum ativo (19/12/2026), PAUSA o que achar (21/12/2026) e avisa no Telegram.
 * - LI ligada: o bloqueio, conferido de hora em hora (o Bling pode regravar o preco e desfazer).
 * - saindo (Desligar agora, ou chegou o dia da volta): devolve o prazo / libera a loja; com nada pendente, encerra.
 */

export const FERIAS_MS = 5 * 60 * 1000;
const HORA = 60 * 60 * 1000;

const passou = (desde, agora, quanto) => !desde || agora - new Date(desde).getTime() >= quanto;

const contarML = async () => ({
  comPrazo: await prisma.feriasDoAnuncioML.count({ where: { prazoAplicado: { not: null } } }),
  falhas: await prisma.feriasDoAnuncioML.count({ where: { erro: { not: null } } }),
});
const contarLI = async () => ({
  bloqueados: await prisma.feriasDoProdutoLI.count({ where: { bloqueado: true } }),
  falhas: await prisma.feriasDoProdutoLI.count({ where: { erro: { not: null } } }),
});

// No 429 e na falha nada e anotado: a volta seguinte continua (a rodada so escreve onde falta). Com a trava fechada a
// conferencia fica anotada, para tentar de hora em hora e nao a cada volta.
const anotavel = (resultado) => resultado.parou !== "429" && resultado.parou !== "erro";

// Quantos anuncios ativos a conferencia guarda para o aviso (o total vai a parte).
const ATIVOS_GUARDADOS = 10;

/**
 * Modo ferias do proprio ML: o Rise nao mexe nos anuncios, mas de hora em hora le se sobrou algum ATIVO (pedido do dono
 * em 19/12/2026) e anota em `ativosNoML`, de onde sai o aviso do Telegram. Falha de leitura nao anota: tenta na volta
 * seguinte.
 */
async function conferirAtivos(ferias, { ml, agora, pausa }) {
  if (!passou(ferias.ativosNoML?.em, agora, HORA)) return null;
  const lidos = await anunciosAtivosNoML(ml);
  if (!lidos.ok) return { parou: lidos.parou };
  // Desde 21/12/2026 o que segue ativo e pausado na hora (pedido do dono): algo de fora reativava os pausados. Os ids
  // pausados pelo Rise ficam em `pausadosNasFerias`, para saber na volta quais foram eles (o modo ferias do ML nao os
  // reativa: pausa pela API e outra pausa).
  const { pausados, falhas } = lidos.itens.length ? await pausarNoML(ml, lidos.itens, pausa) : { pausados: [], falhas: 0 };
  const jaPausados = Array.isArray(ferias.pausadosNasFerias) ? ferias.pausadosNasFerias : [];
  await gravarFerias("ml", {
    ativosNoML: { em: new Date(agora).toISOString(), total: lidos.itens.length, pausados: pausados.length, falhas, itens: lidos.itens.slice(0, ATIVOS_GUARDADOS) },
    ...(pausados.length ? { pausadosNasFerias: [...new Set([...jaPausados, ...pausados])] } : {}),
  });
  return { ativos: lidos.itens.length, pausados: pausados.length, falhas };
}

async function mlLigada(ferias, { ml, agora, pausa }) {
  if (!ferias.ligadoEm) await gravarFerias("ml", { ligadoEm: new Date(agora).toISOString() });
  if (ferias.modo !== "prazo") return conferirAtivos(ferias, { ml, agora, pausa });
  const dias = prazoDeFerias(ferias, agora);
  if (ferias.prazoDaUltimaRodada === dias && !passou(ferias.mlConferidoEm, agora, HORA)) return null;
  // O "Desligar agora" no meio de uma rodada: cada lote pergunta, e a rodada para antes de por mais prazo.
  const continuar = async () => estadoDasFerias(await lerFerias("ml"), agora) === "ligada";
  const resultado = await aplicarPrazoNoML({ ml, dias, agora, continuar, ...pausa });
  if (resultado.parou === "desligado" || !anotavel(resultado)) return resultado;
  await gravarFerias("ml", {
    mlConferidoEm: new Date(agora).toISOString(),
    ...(resultado.parou ? {} : { prazoDaUltimaRodada: dias, resumoDaRodada: { dia: diaEmSP(agora), dias, ...(await contarML()) } }),
  });
  return resultado;
}

async function liLigada(ferias, { li, agora, pausa }) {
  if (!ferias.ligadoEm) await gravarFerias("li", { ligadoEm: new Date(agora).toISOString() });
  if (!passou(ferias.liConferidaEm, agora, HORA)) return null;
  const continuar = async () => estadoDasFerias(await lerFerias("li"), agora) === "ligada";
  const resultado = await bloquearNaLI({ li, agora, continuar, ...pausa });
  if (resultado.parou === "desligado" || !anotavel(resultado)) return resultado;
  await gravarFerias("li", {
    liConferidaEm: new Date(agora).toISOString(),
    ...(resultado.parou ? {} : { resumoDaLI: { dia: ferias.resumoDaLI?.dia ?? diaEmSP(agora), ...(await contarLI()) } }),
  });
  return resultado;
}

/** A saida de um canal: desfaz o que falta e, sem pendente, encerra. `feitos` = quantos o canal ja desfez na saida. */
async function saindo(canal, ferias, { agora, desfazer, pendentes }) {
  const resultado = (await pendentes()) > 0 ? await desfazer() : null;
  const restam = await pendentes();
  const feitos = canal === "ml" ? (resultado?.devolvidos ?? 0) : (resultado?.liberados ?? 0);
  const anterior = ferias.saida ?? { desde: new Date(agora).toISOString(), dia: diaEmSP(agora), feitos: 0 };
  const saida = { ...anterior, feitos: (anterior.feitos ?? 0) + feitos };
  const resumo = { dia: saida.dia, feitos: saida.feitos, pendentes: restam };
  // Ferias que nunca ligaram (desligadas ainda agendadas) encerram caladas: nao ha o que resumir.
  const houveFerias = Boolean(ferias.ligadoEm);
  if (restam === 0) {
    await gravarFerias(canal, { saida, encerradoEm: new Date(agora).toISOString(), ...(houveFerias ? { resumoDaSaida: resumo } : {}) });
  } else {
    // Presa por falha: depois de uma hora o resumo sai mesmo assim, com os pendentes, para o aviso chegar ao dono.
    await gravarFerias(canal, { saida, ...(passou(saida.desde, agora, HORA) ? { resumoDaSaida: resumo } : {}) });
  }
  return resultado;
}

const ativo = (estado) => estado === "ligada" || estado === "saindo";

/**
 * Uma volta da rotina, nos dois canais.
 * @returns {Promise<{ ok: boolean, estado?: string, estados?: { ml: string, li: string }, ml?: object, li?: object, motivo?: string, erro?: string }>}
 */
export async function rodarFerias({ agora = Date.now(), ml = null, li = null, pausaMs } = {}) {
  try {
    const pausa = pausaMs === undefined ? {} : { pausaMs };
    const doML = await lerFerias("ml");
    const daLI = await lerFerias("li");
    const estados = { ml: estadoDasFerias(doML, agora), li: estadoDasFerias(daLI, agora) };
    const resposta = { ok: true, estado: `ML ${estados.ml}, LI ${estados.li}`, estados };

    if (ativo(estados.ml)) {
      const cliente = ml ?? clienteML();
      const feito =
        estados.ml === "ligada"
          ? await mlLigada(doML, { ml: cliente, agora, pausa })
          : await saindo("ml", doML, { agora, pendentes: async () => (await contarML()).comPrazo, desfazer: () => retirarPrazoDoML({ ml: cliente, agora, ...pausa }) });
      if (feito) resposta.ml = feito;
    }
    if (ativo(estados.li)) {
      const cliente = li ?? clienteLI();
      const feito =
        estados.li === "ligada"
          ? await liLigada(daLI, { li: cliente, agora, pausa })
          : await saindo("li", daLI, { agora, pendentes: async () => (await contarLI()).bloqueados, desfazer: () => liberarNaLI({ li: cliente, agora, ...pausa }) });
      if (feito) resposta.li = feito;
    }
    return resposta;
  } catch (erro) {
    return { ok: false, motivo: "erro", erro: String(erro?.message ?? erro) };
  }
}
