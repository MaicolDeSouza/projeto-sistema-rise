import { config } from "@/lib/integracoes/config";
import { prisma } from "@/lib/db";
import { lerEnviosDosPedidos } from "@/lib/frete/envios";
import { passosDaConferencia } from "@/lib/conferencia/dosPassos";
import { TEXTO_DA_ETAPA, etapaParada } from "@/lib/conferencia/passos";

/**
 * As vendas conferidas paradas no meio (Tarefa 7b: nenhuma venda some no meio das etapas depois da conferencia). Uma
 * fonte so para o filtro "Conferidas paradas" da lista de Vendas, para a etapa na linha e para a linha do resumo das 20h
 * do Telegram.
 *
 * So le o banco e a configuracao (as travas): nenhuma chamada ao Bling, ao ML, a LI nem ao Melhor Envio.
 */

export { TEXTO_DA_ETAPA };

// A venda que ja saiu (ou foi cancelada ou devolvida) nao esta parada: o que faltou nela nao se resolve mais pela conferencia.
// Isso tambem deixa de fora as conferencias concluidas antes das etapas existirem.
const STATUS_QUE_JA_SAIU = ["ENVIADO", "ENTREGUE", "FINALIZADO", "CANCELADO", "DEVOLVIDO"];

/**
 * Pedido de venda -> a etapa em que a conferida parou. Pre-filtra no banco (conferencia concluida e venda ainda no balcao) e
 * calcula os passos na memoria; sem rede.
 * @returns {Promise<Map<string, string>>} id do pedido -> etapa (so as paradas)
 */
export async function etapasDasConferidasParadas({ travas = config.travas } = {}) {
  const conferencias = await prisma.conferenciaDeVenda.findMany({
    where: { situacao: "CONCLUIDA", pedido: { status: { notIn: STATUS_QUE_JA_SAIU } } },
    include: { pedido: { select: { id: true, origem: true, nf: true, extrasDoRise: true, envio: true } } },
  });
  // Os envios de todas numa consulta so (nada de uma leitura por venda).
  const envios = await lerEnviosDosPedidos(conferencias.map((c) => c.pedido.id));
  const mapa = new Map();
  for (const conferencia of conferencias) {
    const { passos } = await passosDaConferencia(conferencia, conferencia.pedido, { travas, envio: envios.get(conferencia.pedido.id) ?? null });
    const etapa = etapaParada(passos, conferencia);
    if (etapa) mapa.set(conferencia.pedido.id, etapa);
  }
  return mapa;
}

/**
 * A mesma conta, mas que NUNCA derruba quem a usa para enfeitar a tela (linha e numero do botao): falhou, volta o mapa vazio
 * e o erro vai para o log. `ler` so o teste troca.
 */
export async function etapasSemFalhar(ler = etapasDasConferidasParadas) {
  try {
    return await ler();
  } catch (erro) {
    console.error("[conferidas paradas] nao consegui calcular:", erro);
    return new Map();
  }
}

/** Quantas conferidas estao paradas (a mesma conta do filtro). */
export async function contarConferidasParadas(opcoes) {
  return (await etapasDasConferidasParadas(opcoes)).size;
}
