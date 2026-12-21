import { prisma } from "@/lib/db";
import { lerFerias } from "@/lib/ferias/banco";
import { diaEmSP, estadoDasFerias, prazoDeFerias } from "@/lib/ferias/regras";

/**
 * Os avisos das Ferias da loja no Telegram (spec 2026-12-06-ferias-da-loja-design.md), no formato da rotina comum
 * (`[{ chave, dados }]`; a chave nao repete por destinatario). Tudo sai do que a rotina das ferias ja anotou em
 * `ConfigCanal.ferias` de cada canal: aqui nada e escrito e nenhum canal e chamado. Desde 15/12/2026 as ferias do ML e
 * da LI sao independentes, entao cada canal tem os proprios avisos:
 *
 * - `ferias-rodada-ml:<dia>`: o prazo do dia no Mercado Livre. `ferias-rodada-li:<dia>`: o bloqueio da Loja Integrada,
 *   uma vez quando liga (a conferencia de hora em hora nao gera aviso).
 * - `ferias-venda:<pedidoId>`: a 1a venda do Mercado Livre depois de ligar as ferias DO ML, uma vez.
 * - `ferias-saida-<ml|li>:<dia>:<ok|pendente>`: a volta do canal; presa e completa sao dois avisos.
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

async function rodadaDoML(ferias, agora) {
  // Depois de desligadas quem fala e o aviso da saida.
  if (ferias.modo !== "prazo" || estadoDasFerias(ferias, agora) !== "ligada" || !ferias.resumoDaRodada) return [];
  const resumo = ferias.resumoDaRodada;
  const comErro = resumo.falhas
    ? await prisma.feriasDoAnuncioML.findMany({ where: { erro: { not: null } }, select: { titulo: true }, orderBy: { itemId: "asc" }, take: MAXIMO_DE_TITULOS })
    : [];
  return [{ chave: `ferias-rodada-ml:${resumo.dia}`, dados: { fato: "rodadaML", dias: resumo.dias, comPrazo: resumo.comPrazo ?? 0, falhas: resumo.falhas ?? 0, titulos: comErro.map((linha) => linha.titulo) } }];
}

function rodadaDaLI(ferias, agora) {
  if (estadoDasFerias(ferias, agora) !== "ligada" || !ferias.resumoDaLI) return [];
  const resumo = ferias.resumoDaLI;
  return [{ chave: `ferias-rodada-li:${resumo.dia}`, dados: { fato: "rodadaLI", bloqueados: resumo.bloqueados ?? 0, falhas: resumo.falhas ?? 0 } }];
}

async function avisoDaPrimeiraVenda(ferias, agora) {
  if (!ferias.ligadoEm || estadoDasFerias(ferias, agora) !== "ligada") return [];
  const venda = await prisma.pedidoDeVenda.findFirst({
    where: { canal: "MERCADO_LIVRE", dataDaVenda: { gte: new Date(ferias.ligadoEm) }, status: { not: "CANCELADO" } },
    orderBy: [{ dataDaVenda: "asc" }, { id: "asc" }],
    select: { id: true, numero: true },
  });
  if (!venda) return [];
  return [{ chave: `ferias-venda:${venda.id}`, dados: { fato: "venda", pedidoId: venda.id, numero: venda.numero, dias: ferias.modo === "prazo" ? prazoDeFerias(ferias, agora) : null } }];
}

function avisoDaSaida(canal, ferias) {
  const resumo = ferias.resumoDaSaida;
  if (!resumo) return [];
  const pendentes = Number(resumo.pendentes) || 0;
  return [{ chave: `ferias-saida-${canal}:${resumo.dia}:${pendentes ? "pendente" : "ok"}`, dados: { fato: "saida", canal, feitos: resumo.feitos ?? 0, pendentes } }];
}

function lembretesDoModoFerias(ferias, agora) {
  if (ferias.modo !== "modoFerias") return [];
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

/**
 * Anuncio que segue ATIVO no ML durante o modo ferias (pedido do dono em 19/12/2026). Um aviso por conferencia que acha
 * algum (a chave e a hora dela): enquanto houver ativo, o dono e lembrado de hora em hora.
 */
function anunciosAtivosNasFerias(ferias, agora) {
  const conferencia = ferias.ativosNoML;
  if (ferias.modo !== "modoFerias" || estadoDasFerias(ferias, agora) !== "ligada" || !(Number(conferencia?.total) > 0)) return [];
  return [{ chave: `ferias-ativos-ml:${conferencia.em}`, dados: { fato: "ativosML", total: Number(conferencia.total), itens: conferencia.itens ?? [], pausados: conferencia.pausados, falhas: conferencia.falhas } }];
}

/** Os avisos devidos agora, dos dois canais. Canal sem ferias gravadas nao avisa nada. */
export async function avisosDasFerias({ agora = Date.now() } = {}) {
  const doML = await lerFerias("ml");
  const daLI = await lerFerias("li");
  return [
    ...(doML ? [...(await rodadaDoML(doML, agora)), ...(await avisoDaPrimeiraVenda(doML, agora)), ...avisoDaSaida("ml", doML), ...lembretesDoModoFerias(doML, agora), ...anunciosAtivosNasFerias(doML, agora)] : []),
    ...(daLI ? [...rodadaDaLI(daLI, agora), ...avisoDaSaida("li", daLI)] : []),
  ];
}
