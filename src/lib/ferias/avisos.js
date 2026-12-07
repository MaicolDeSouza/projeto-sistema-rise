import { prisma } from "@/lib/db";
import { lerFerias } from "@/lib/ferias/banco";
import { diaEmSP, estadoDasFerias, prazoDeFerias } from "@/lib/ferias/regras";

/**
 * Os avisos das Ferias da loja no Telegram (spec 2026-12-06-ferias-da-loja-design.md), no formato da rotina comum
 * (`[{ chave, dados }]`; a chave nao repete por destinatario). Tudo sai do que a rotina das ferias ja anotou em
 * `ConfigCanal.ferias`: aqui nada e escrito e nenhum canal e chamado.
 *
 * - `ferias-rodada:<dia>`: o resumo da rodada do dia (prazo no Mercado Livre e bloqueio na Loja Integrada).
 * - `ferias-venda:<pedidoId>`: a 1a venda do Mercado Livre depois de ligar, uma vez.
 * - `ferias-saida:<dia>:<ok|pendente>`: a volta; presa e completa sao dois avisos, porque o resumo e gravado duas vezes.
 * - `ferias-ligar-modo:<ultimo dia>` e `ferias-desligar-modo:<volta>`: so quando o dono escolheu o modo ferias do
 *   proprio Mercado Livre, que o Rise nao liga nem desliga.
 */

const HORA_DE_LIGAR = "18:00";
const HORA_DE_DESLIGAR = "08:00";
const MAXIMO_DE_TITULOS = 3;

/** O instante de uma hora de Sao Paulo num dia (o Brasil nao tem horario de verao desde 2019). */
const instanteEmSP = (dia, hora) => new Date(`${dia}T${hora}:00-03:00`).getTime();

/** O dia seguinte ou anterior de um "AAAA-MM-DD". */
function somarDias(dia, quantos) {
  const data = new Date(`${dia}T12:00:00Z`);
  data.setUTCDate(data.getUTCDate() + quantos);
  return data.toISOString().slice(0, 10);
}

async function avisoDaRodada(ferias, agora) {
  // Depois de desligadas quem fala e o aviso da saida.
  if (estadoDasFerias(ferias, agora) !== "ligada") return [];
  const doML = ferias.ml === "prazo" ? ferias.resumoDaRodada : null;
  const daLI = ferias.li ? ferias.resumoDaLI : null;
  if (ferias.ml === "prazo" && !doML) return [];
  if (!doML && !daLI) return [];
  // No 1o dia o Mercado Livre termina minutos antes da loja: o aviso espera a 1a volta dela, para sair um so.
  if (ferias.li && !ferias.liConferidaEm) return [];
  const comErro = doML?.falhas
    ? await prisma.feriasDoAnuncioML.findMany({ where: { erro: { not: null } }, select: { titulo: true }, orderBy: { itemId: "asc" }, take: MAXIMO_DE_TITULOS })
    : [];
  return [
    {
      chave: `ferias-rodada:${doML?.dia ?? daLI.dia}`,
      dados: {
        fato: "rodada",
        dias: doML?.dias ?? null,
        comPrazo: doML?.comPrazo ?? 0,
        falhasML: doML?.falhas ?? 0,
        // `null` = a loja nao entra nestas ferias; `-1` = entra, mas o bloqueio ainda nao foi aplicado (trava fechada).
        bloqueados: ferias.li ? (daLI?.bloqueados ?? -1) : null,
        falhasLI: daLI?.falhas ?? 0,
        titulos: comErro.map((linha) => linha.titulo),
      },
    },
  ];
}

async function avisoDaPrimeiraVenda(ferias, agora) {
  if (!ferias.ligadoEm || estadoDasFerias(ferias, agora) !== "ligada") return [];
  const venda = await prisma.pedidoDeVenda.findFirst({
    where: { canal: "MERCADO_LIVRE", dataDaVenda: { gte: new Date(ferias.ligadoEm) }, status: { not: "CANCELADO" } },
    orderBy: [{ dataDaVenda: "asc" }, { id: "asc" }],
    select: { id: true, numero: true },
  });
  if (!venda) return [];
  return [{ chave: `ferias-venda:${venda.id}`, dados: { fato: "venda", pedidoId: venda.id, numero: venda.numero, dias: ferias.ml === "prazo" ? prazoDeFerias(ferias, agora) : null } }];
}

function avisoDaSaida(ferias) {
  const resumo = ferias.resumoDaSaida;
  if (!resumo) return [];
  const pendentes = Number(resumo.pendentes) || 0;
  return [{ chave: `ferias-saida:${resumo.dia}:${pendentes ? "pendente" : "ok"}`, dados: { fato: "saida", anuncios: resumo.anuncios ?? 0, produtos: resumo.produtos ?? 0, pendentes } }];
}

function lembretesDoModoFerias(ferias, agora) {
  if (ferias.ml !== "modoFerias") return [];
  const avisos = [];
  const estado = estadoDasFerias(ferias, agora);
  if ((estado === "agendada" || estado === "ligada") && agora >= instanteEmSP(ferias.ultimoDiaDePostagem, HORA_DE_LIGAR)) {
    avisos.push({
      chave: `ferias-ligar-modo:${ferias.ultimoDiaDePostagem}`,
      dados: { fato: "ligarModo", de: somarDias(ferias.ultimoDiaDePostagem, 1), ate: somarDias(ferias.volta, -1) },
    });
  }
  // Ferias que chegaram a ligar: na volta (ou no Desligar agora) o modo do ML continua ligado ate o dono desligar.
  if (ferias.ligadoEm && (ferias.desligarPedidoEm || agora >= instanteEmSP(ferias.volta, HORA_DE_DESLIGAR))) {
    avisos.push({ chave: `ferias-desligar-modo:${ferias.volta}`, dados: { fato: "desligarModo", hoje: diaEmSP(agora) === ferias.volta } });
  }
  return avisos;
}

/** Os avisos devidos agora. Sem ferias gravadas, nenhum. */
export async function avisosDasFerias({ agora = Date.now() } = {}) {
  const ferias = await lerFerias();
  if (!ferias) return [];
  return [...(await avisoDaRodada(ferias, agora)), ...(await avisoDaPrimeiraVenda(ferias, agora)), ...avisoDaSaida(ferias), ...lembretesDoModoFerias(ferias, agora)];
}
