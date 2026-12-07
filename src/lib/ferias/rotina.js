import { prisma } from "@/lib/db";
import { clienteLI } from "@/lib/canaisDeVenda/li/cliente";
import { clienteML } from "@/lib/canaisDeVenda/ml/cliente";
import { gravarFerias, lerFerias } from "@/lib/ferias/banco";
import { bloquearNaLI, liberarNaLI } from "@/lib/ferias/li";
import { aplicarPrazoNoML, retirarPrazoDoML } from "@/lib/ferias/ml";
import { diaEmSP, estadoDasFerias, prazoDeFerias } from "@/lib/ferias/regras";

/**
 * A rotina das Ferias da loja no worker (spec 2026-12-06-ferias-da-loja-design.md). A cada volta olha em que ponto as
 * ferias estao e faz so o que falta. Nunca lanca, e o worker a chama SEM `await` (a rodada do 1o dia leva minutos).
 *
 * - ligada: a rodada do prazo no Mercado Livre quando o dia virou, e de hora em hora uma conferencia (anuncio que
 *   voltou a ativo sem prazo, PUT que tinha falhado); o bloqueio da Loja Integrada, tambem conferido de hora em hora
 *   (o Bling pode regravar o preco e desfazer).
 * - saindo (Desligar agora, ou chegou o dia da volta): devolve o prazo e libera a loja; com nada pendente, encerra.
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

async function voltaLigada(ferias, { ml, li, agora, pausaMs }) {
  const resultado = {};
  const hoje = diaEmSP(agora);
  // O "Desligar agora" no meio de uma rodada: cada lote pergunta, e a rodada para antes de por mais prazo.
  const continuar = async () => estadoDasFerias(await lerFerias(), agora) === "ligada";
  if (!ferias.ligadoEm) await gravarFerias({ ligadoEm: new Date(agora).toISOString() });

  if (ferias.ml === "prazo") {
    const dias = prazoDeFerias(ferias, agora);
    if (ferias.prazoDaUltimaRodada !== dias || passou(ferias.mlConferidoEm, agora, HORA)) {
      resultado.ml = await aplicarPrazoNoML({ ml, dias, agora, continuar, ...(pausaMs === undefined ? {} : { pausaMs }) });
      if (resultado.ml.parou === "desligado") return resultado;
      // No 429 nada e anotado: a volta seguinte continua (a rodada so escreve onde falta). Com a trava fechada a
      // conferencia fica anotada, para tentar de hora em hora e nao a cada volta.
      if (resultado.ml.parou !== "429" && resultado.ml.parou !== "erro") {
        await gravarFerias({
          mlConferidoEm: new Date(agora).toISOString(),
          ...(resultado.ml.parou ? {} : { prazoDaUltimaRodada: dias, resumoDaRodada: { dia: hoje, dias, ...(await contarML()) } }),
        });
      }
    }
  }

  if (ferias.li && passou(ferias.liConferidaEm, agora, HORA)) {
    if (!(await continuar())) return resultado;
    resultado.li = await bloquearNaLI({ li, agora, continuar, ...(pausaMs === undefined ? {} : { pausaMs }) });
    if (resultado.li.parou === "desligado") return resultado;
    if (resultado.li.parou !== "429" && resultado.li.parou !== "erro") {
      const atual = await lerFerias();
      await gravarFerias({
        liConferidaEm: new Date(agora).toISOString(),
        ...(resultado.li.parou ? {} : { resumoDaLI: { dia: atual?.resumoDaLI?.dia ?? hoje, ...(await contarLI()) } }),
      });
    }
  }
  return resultado;
}

async function voltaSaindo(ferias, { ml, li, agora, pausaMs }) {
  const resultado = {};
  const pausa = pausaMs === undefined ? {} : { pausaMs };
  if ((await contarML()).comPrazo > 0) resultado.ml = await retirarPrazoDoML({ ml, agora, ...pausa });
  if ((await contarLI()).bloqueados > 0) resultado.li = await liberarNaLI({ li, agora, ...pausa });

  const pendentes = (await contarML()).comPrazo + (await contarLI()).bloqueados;
  const anterior = ferias.saida ?? { desde: new Date(agora).toISOString(), dia: diaEmSP(agora), anuncios: 0, produtos: 0 };
  const saida = { ...anterior, anuncios: anterior.anuncios + (resultado.ml?.devolvidos ?? 0), produtos: anterior.produtos + (resultado.li?.liberados ?? 0) };
  const resumo = { dia: saida.dia, anuncios: saida.anuncios, produtos: saida.produtos, pendentes };
  // Ferias que nunca ligaram (desligadas ainda agendadas) encerram caladas: nao ha o que resumir.
  const houveFerias = Boolean(ferias.ligadoEm);
  if (pendentes === 0) {
    await gravarFerias({ saida, encerradoEm: new Date(agora).toISOString(), ...(houveFerias ? { resumoDaSaida: resumo } : {}) });
  } else {
    // Presa por falha: depois de uma hora o resumo sai mesmo assim, com os pendentes, para o aviso chegar ao dono.
    await gravarFerias({ saida, ...(passou(saida.desde, agora, HORA) ? { resumoDaSaida: resumo } : {}) });
  }
  return resultado;
}

/**
 * Uma volta da rotina.
 * @returns {Promise<{ ok: boolean, estado?: string, ml?: object, li?: object, motivo?: string, erro?: string }>}
 */
export async function rodarFerias({ agora = Date.now(), ml = null, li = null, pausaMs } = {}) {
  try {
    const ferias = await lerFerias();
    const estado = estadoDasFerias(ferias, agora);
    if (estado !== "ligada" && estado !== "saindo") return { ok: true, estado };
    const clientes = { ml: ml ?? clienteML(), li: li ?? clienteLI(), agora, pausaMs };
    const feito = estado === "ligada" ? await voltaLigada(ferias, clientes) : await voltaSaindo(ferias, clientes);
    return { ok: true, estado, ...feito };
  } catch (erro) {
    return { ok: false, motivo: "erro", erro: String(erro?.message ?? erro) };
  }
}
