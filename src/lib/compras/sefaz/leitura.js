import { prisma } from "@/lib/db";
import { config } from "@/lib/integracoes/config";

import { ligarSozinhas } from "./banco";
import { SefazDesligada, abrirClienteSefaz } from "./cliente";
import { depoisDaResposta, documentoParaNota, lerResposta, proximas4h } from "./regras";

/**
 * A leitura diaria da fila da SEFAZ. O cursor (`ultNSU`) anda na mesma transacao que grava o lote: cair no meio nunca perde
 * nota, e a volta seguinte continua do ultimo lote inteiro.
 */

/** Onde o piloto parou em 26/12/2026. Nunca 0: reler a fila desde o comeco e o que bloqueia o CNPJ. */
const NSU_INICIAL = "000000000003835";
const HORA = 60 * 60 * 1000;
const DIA = 24 * HORA;

const dormir = (ms) => new Promise((ok) => setTimeout(ok, ms));

async function gravarDocumento(tx, documento, cnpj) {
  const lido = documentoParaNota(documento, cnpj);
  if (!lido) return 0;
  if (lido.tipo === "cancelamento") {
    await tx.notaRecebida.updateMany({ where: { chave: lido.chave, canceladaEm: null }, data: { canceladaEm: lido.em } });
    return 0;
  }
  const existente = await tx.notaRecebida.findUnique({ where: { chave: lido.dados.chave }, select: { id: true, xml: true } });
  if (!existente) {
    await tx.notaRecebida.create({ data: lido.dados });
    return 1;
  }
  // O XML completa o resumo; o resumo relido nunca apaga o XML.
  if (lido.dados.xml && !existente.xml) await tx.notaRecebida.update({ where: { id: existente.id }, data: lido.dados });
  return 0;
}

/** Grava os documentos de um lote. Tambem e a porta da carga inicial (`scripts/notas-sefaz-carga.js`). Devolve as novas. */
export async function gravarLote(tx, documentos, cnpj) {
  let novas = 0;
  for (const documento of documentos) novas += await gravarDocumento(tx, documento, cnpj);
  return novas;
}

/**
 * Le a fila ate o fim. Uma leitura por vez, tambem entre o botao e a rotina: quem comeca reserva a proxima hora na linha do
 * cursor, num UPDATE so. Se o processo cair no meio, a hora reservada e a espera que a SEFAZ pede de qualquer jeito.
 *
 * @param {{ cliente?: { cnpj: string, consultar: (nsu: string) => Promise<string> }, relogio?: () => Date, pausaMs?: number, linha?: string }} [opcoes]
 */
export async function lerNotasDaSefaz({ cliente = null, relogio = () => new Date(), pausaMs = 3000, linha = "sefaz" } = {}) {
  let aberto = cliente;
  try {
    aberto ??= await abrirClienteSefaz();
  } catch (erro) {
    return { ok: false, motivo: erro instanceof SefazDesligada ? "desligada" : "erro", erro: erro.message };
  }

  await prisma.leituraDaSefaz.createMany({ data: [{ id: linha, ultNSU: NSU_INICIAL }], skipDuplicates: true });
  const inicio = relogio();
  const reservada = await prisma.leituraDaSefaz.updateMany({
    where: { id: linha, OR: [{ proximaPermitidaEm: null }, { proximaPermitidaEm: { lte: inicio } }] },
    data: { proximaPermitidaEm: new Date(inicio.getTime() + HORA) },
  });
  if (reservada.count === 0) return { ok: false, motivo: "espera", erro: "A SEFAZ pede 1 hora entre uma leitura e outra." };

  const { ultNSU: partida, bloqueios } = await prisma.leituraDaSefaz.findUnique({ where: { id: linha } });
  let ultNSU = partida;
  let lidas = 0;
  let notas = 0;
  try {
    for (let feitas = 1; ; feitas++) {
      const resposta = lerResposta(await aberto.consultar(ultNSU));
      if (!resposta) throw new Error("a SEFAZ devolveu uma resposta que não é a da consulta");
      const passo = depoisDaResposta(resposta, { feitas, agora: relogio() });
      if (resposta.cStat !== 137 && resposta.cStat !== 138) {
        const erro = passo.bloqueio
          ? "Outro programa está consultando a SEFAZ com o CNPJ da loja, e ela bloqueou a consulta por 1 hora."
          : `A SEFAZ recusou a consulta (${resposta.cStat}: ${resposta.motivo ?? "sem motivo"}).`;
        const seguidos = passo.bloqueio ? bloqueios + 1 : bloqueios;
        await prisma.leituraDaSefaz.update({ where: { id: linha }, data: { ultimoErro: erro, bloqueios: seguidos, proximaPermitidaEm: passo.proximaPermitidaEm } });
        const ligadas = await ligarSozinhas();
        // Um bloqueio isolado se resolve no dia seguinte (aviso amarelo na Saude); dois seguidos pedem o dono.
        if (passo.bloqueio && seguidos < 2) return { ok: true, falhas: 1, motivo: "bloqueio", erro, lidas, notas, ligadas };
        return { ok: false, motivo: passo.bloqueio ? "bloqueio" : "erro", erro, lidas, notas, ligadas };
      }
      const avancou = Boolean(resposta.ultNSU) && resposta.ultNSU > ultNSU;
      notas += await prisma.$transaction(
        async (tx) => {
          const novas = await gravarLote(tx, resposta.documentos, aberto.cnpj);
          await tx.leituraDaSefaz.update({ where: { id: linha }, data: { ...(avancou ? { ultNSU: resposta.ultNSU } : {}), maxNSU: resposta.maxNSU } });
          return novas;
        },
        { timeout: 60_000, maxWait: 60_000 },
      );
      lidas += resposta.documentos.length;
      if (avancou) ultNSU = resposta.ultNSU;
      // Sem avancar, pedir de novo seria repetir a mesma consulta, que e o que a SEFAZ bloqueia.
      if (!passo.seguir || !avancou) {
        const agora = relogio();
        await prisma.leituraDaSefaz.update({
          where: { id: linha },
          data: { lidaEm: agora, ultimoErro: null, bloqueios: 0, proximaPermitidaEm: passo.proximaPermitidaEm ?? new Date(agora.getTime() + HORA) },
        });
        break;
      }
      await dormir(pausaMs);
    }
  } catch (falha) {
    const erro = `Não foi possível ler as notas da SEFAZ: ${falha?.message ?? falha}`;
    await prisma.leituraDaSefaz.update({ where: { id: linha }, data: { ultimoErro: erro, proximaPermitidaEm: proximas4h(relogio()) } });
    return { ok: false, motivo: "erro", erro, lidas, notas, ligadas: await ligarSozinhas() };
  }
  return { ok: true, lidas, notas, ligadas: await ligarSozinhas() };
}

/** Esta na hora da leitura do dia? Passou das 4h de Brasilia e a ultima foi antes delas. */
export async function deveLerAgora(agora = new Date(), linha = "sefaz") {
  if (!config.travas.sefazNotas) return false;
  const leitura = await prisma.leituraDaSefaz.findUnique({ where: { id: linha } });
  if (leitura?.proximaPermitidaEm && leitura.proximaPermitidaEm > agora) return false;
  const ultimas4h = new Date(proximas4h(agora).getTime() - DIA);
  return !leitura?.lidaEm || leitura.lidaEm < ultimas4h;
}

const HORARIO = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

/** Para o cabecalho da tela: quando leu, se o "Ler agora" pode e, quando nao, por que. */
export async function situacaoDaLeitura(agora = new Date(), linha = "sefaz") {
  const leitura = await prisma.leituraDaSefaz.findUnique({ where: { id: linha } });
  const base = { lidaEm: leitura?.lidaEm?.toISOString() ?? null, ultimoErro: leitura?.ultimoErro ?? null };
  if (!config.travas.sefazNotas) return { ...base, podeLer: false, motivo: "A leitura da SEFAZ está desligada neste computador." };
  if (leitura?.proximaPermitidaEm && leitura.proximaPermitidaEm > agora) return { ...base, podeLer: false, motivo: `Pode ler de novo a partir de ${HORARIO.format(leitura.proximaPermitidaEm)}.` };
  return { ...base, podeLer: true, motivo: null };
}
