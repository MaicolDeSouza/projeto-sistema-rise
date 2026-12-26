import { config } from "@/lib/integracoes/config";
import { prisma } from "@/lib/db";
import { lerEnviosDosPedidos } from "@/lib/frete/envios";
import { etiquetaNaLista } from "@/lib/conferencia/etiquetaNaLista";
import { passosDaConferencia } from "@/lib/conferencia/dosPassos";
import { TEXTO_DA_ETAPA, etapaParada } from "@/lib/conferencia/passos";
import { STATUS_QUE_JA_SAIU } from "@/lib/pedidos/status";

/**
 * As vendas conferidas paradas no meio (Tarefa 7b: nenhuma venda some no meio das etapas depois da conferencia). Uma
 * fonte so para a etapa escrita na linha da lista de Vendas e para a linha do resumo das 20h do Telegram. O botao de filtro
 * "Conferidas paradas" saiu em 26/12/2026 (pedido do dono): toda parada aparece no "Em separação", com a etapa em amarelo.
 *
 * A venda que ja saiu nao esta parada (`STATUS_QUE_JA_SAIU`): o que faltou nela nao se resolve mais pela conferencia. Isso
 * tambem deixa de fora as conferencias concluidas antes das etapas existirem.
 *
 * So le o banco e a configuracao (as travas): nenhuma chamada ao Bling, ao ML, a LI nem ao Melhor Envio.
 */

export { TEXTO_DA_ETAPA };

/**
 * Pedido de venda -> a etapa em que a conferida parou. Pre-filtra no banco (conferencia concluida e venda ainda no balcao) e
 * calcula os passos na memoria; sem rede.
 * @returns {Promise<Map<string, string>>} id do pedido -> etapa (so as paradas)
 */
export async function etapasDasConferidasParadas(opcoes) {
  return new Map([...(await conferidasNoBalcao(opcoes))].filter(([, conferida]) => conferida.etapa).map(([id, conferida]) => [id, conferida.etapa]));
}

/**
 * Toda venda conferida que ainda nao saiu -> { etapa, etiqueta }: onde ela parou (ou null) e a situacao da etiqueta de envio
 * (`etiquetaNaLista`: pronta, esperando o Mercado Livre ou null). Uma conta so para a linha, o selo do caminhao e o numero do
 * botao Emitir etiquetas.
 * @returns {Promise<Map<string, { etapa: string|null, etiqueta: { estado: string, texto: string }|null }>>}
 */
export async function conferidasNoBalcao({ travas = config.travas } = {}) {
  const conferencias = await prisma.conferenciaDeVenda.findMany({
    where: { situacao: "CONCLUIDA", pedido: { status: { notIn: STATUS_QUE_JA_SAIU } } },
    include: { pedido: { select: { id: true, origem: true, nf: true, extrasDoRise: true, envio: true } } },
  });
  // Os envios de todas numa consulta so (nada de uma leitura por venda).
  const envios = await lerEnviosDosPedidos(conferencias.map((c) => c.pedido.id));
  const mapa = new Map();
  for (const conferencia of conferencias) {
    const { passos } = await passosDaConferencia(conferencia, conferencia.pedido, { travas, envio: envios.get(conferencia.pedido.id) ?? null });
    mapa.set(conferencia.pedido.id, {
      etapa: etapaParada(passos, conferencia),
      etiqueta: etiquetaNaLista(passos, { origem: conferencia.pedido.origem, embalagem: conferencia.embalagemId != null }),
    });
  }
  return mapa;
}

/**
 * A mesma conta, mas que NUNCA derruba quem a usa para enfeitar a tela (a etapa e o selo na linha): falhou, volta o mapa vazio
 * e o erro vai para o log. `ler` so o teste troca.
 */
export async function conferidasSemFalhar(ler = conferidasNoBalcao) {
  try {
    return await ler();
  } catch (erro) {
    console.error("[conferidas paradas] nao consegui calcular:", erro);
    return new Map();
  }
}

/** Quantas conferidas estao paradas (a mesma conta da linha). */
export async function contarConferidasParadas(opcoes) {
  return (await etapasDasConferidasParadas(opcoes)).size;
}
