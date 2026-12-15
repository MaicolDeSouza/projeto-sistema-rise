import { prisma } from "@/lib/db";
import { lerConfigDeEtiquetas } from "@/lib/etiquetas/config";
import { consumirInsumo, consumirInsumoEmLote, consumirRibbon, devolverConsumo, insumoDoTipo } from "@/lib/insumos/consumo";
import { chaveDaEtiquetaDoPedido, descontaEtiquetaDeEnvio, etiquetasFisicas } from "@/lib/insumos/regras";

/**
 * Os gatilhos da baixa automatica (spec 2026-12-03-insumos-design.md, secao 7): o que cada fato do Rise gasta de insumo.
 *
 * Quem chama (a fila de impressao, a compra do frete, a leitura do pedido) chama DEPOIS de gravar o proprio trabalho e
 * fora da propria transacao. Cada baixa mora no seu try/catch: faltar o cadastro de um insumo, ou uma baixa falhar, nunca
 * impede a etiqueta de sair nem as outras baixas de acontecerem.
 */

const avisar = (onde, erro) => console.error(`[insumos] gatilho ${onde}`, erro);

/**
 * A impressora confirmou um trabalho (`registrarResultado`, depois de gravar IMPRESSO).
 *
 * - etiqueta 50x30: a linha sai inteira, entao 3 etiquetas em 2 colunas gastam 4; a pagina de teste e uma linha;
 * - ribbon: so no modo RIBBON, as mesmas etiquetas fisicas somadas ao contador do rolo;
 * - saquinho zip: 1 por saquinho que tem insumo escolhido, com a chave do SAQUINHO (a reimpressao bate nela e nao desconta),
 *   numa baixa so por insumo.
 *
 * @param {{ id: string, tipo: string, saquinhoIds: string[] }} trabalho
 */
export async function aoImprimir(trabalho, { consumir = consumirInsumo, consumirLote = consumirInsumoEmLote } = {}) {
  // A etiqueta 10x15 do Mercado Livre (e o teste dela) sai em outra impressora, termica direta: nao gasta a etiqueta
  // 50x30 nem o ribbon. O rolo 10x15 (etiqueta de envio) tem a baixa propria, pelo pedido (mais abaixo): contar aqui
  // tambem descontaria duas vezes, e de novo a cada reimpressao.
  if (trabalho?.tipo === "ETIQUETA_ML" || trabalho?.tipo === "TESTE_ML") return;
  const saquinhoIds = Array.isArray(trabalho?.saquinhoIds) ? trabalho.saquinhoIds : [];
  let config = null;
  let fisicas = 0;

  try {
    config = await lerConfigDeEtiquetas();
    fisicas = etiquetasFisicas(trabalho.tipo === "TESTE" ? config.colunas : saquinhoIds.length, config.colunas);
    const etiqueta = fisicas > 0 ? await insumoDoTipo("ETIQUETA_DE_ESTOQUE") : null;
    if (etiqueta) await consumir({ chave: `trabalho:${trabalho.id}:etiqueta`, produtoId: etiqueta.id, quantidade: fisicas, origem: "impressao" });
  } catch (erro) {
    avisar("etiqueta", erro);
  }

  try {
    if (config?.modoDeImpressao === "RIBBON" && fisicas > 0) await consumirRibbon({ chave: `trabalho:${trabalho.id}:ribbon`, etiquetas: fisicas });
  } catch (erro) {
    avisar("ribbon", erro);
  }

  let comSaquinho = [];
  try {
    if (saquinhoIds.length) {
      comSaquinho = await prisma.saquinho.findMany({ where: { id: { in: saquinhoIds }, insumoId: { not: null } }, orderBy: { sequencial: "asc" }, select: { id: true, insumoId: true } });
    }
  } catch (erro) {
    avisar("saquinhos", erro);
  }
  // Uma baixa por insumo, e nao por saquinho: 500 saquinhos numa impressao eram 500 transacoes e 500 movimentos. Cada
  // saquinho continua com a sua chave (a reimpressao bate nela); o que muda e que saem juntos, num movimento so.
  const porInsumo = new Map();
  for (const saquinho of comSaquinho) porInsumo.set(saquinho.insumoId, [...(porInsumo.get(saquinho.insumoId) ?? []), `saquinho:${saquinho.id}`]);
  for (const [produtoId, chaves] of porInsumo) {
    try {
      await consumirLote({ chaves, produtoId, origem: "saquinho", observacao: `trabalho:${trabalho.id}:saquinhos` });
    } catch (erro) {
      avisar("saquinhos", erro);
    }
  }
}

/**
 * A etiqueta do frete foi comprada (`comprarEtiqueta`, depois de gravar A_POSTAR).
 *
 * - caixa: 1 do insumo ligado a caixa do envio (`CaixaDeEnvio.insumoId`); "Outra medida" e caixa sem insumo nao gastam, e
 *   a venda cuja conferencia ja escolheu a embalagem tambem nao (a baixa dela e da conferencia: uma embalagem por venda);
 * - etiqueta 10x15: 1 por pacote, so quando a etiqueta sai na termica (`ConfigDeFrete.formatoDeImpressao` "TERMICA";
 *   A4 ou vazio e folha comum, que nao e insumo controlado).
 *
 * @param {{ id: string, caixaDeEnvioId?: string | null, pedidoDeVendaId?: string | null }} envio
 */
export async function aoComprarEtiqueta(envio, { consumir = consumirInsumo } = {}) {
  if (!envio?.id) return;

  try {
    const caixa = envio.caixaDeEnvioId ? await prisma.caixaDeEnvio.findUnique({ where: { id: envio.caixaDeEnvioId }, select: { insumoId: true } }) : null;
    const embaladaNaConferencia =
      caixa?.insumoId && envio.pedidoDeVendaId
        ? Boolean((await prisma.conferenciaDeVenda.findUnique({ where: { pedidoId: envio.pedidoDeVendaId }, select: { embalagemId: true } }))?.embalagemId)
        : false;
    if (caixa?.insumoId && !embaladaNaConferencia) await consumir({ chave: `envio:${envio.id}:caixa`, produtoId: caixa.insumoId, quantidade: 1, origem: "envio" });
  } catch (erro) {
    avisar("caixa do envio", erro);
  }

  try {
    const frete = await prisma.configDeFrete.findUnique({ where: { id: "frete" }, select: { formatoDeImpressao: true } });
    const etiqueta = frete?.formatoDeImpressao === "TERMICA" ? await insumoDoTipo("ETIQUETA_DE_ENVIO") : null;
    if (etiqueta) await consumir({ chave: `envio:${envio.id}:etiqueta`, produtoId: etiqueta.id, quantidade: 1, origem: "envio" });
  } catch (erro) {
    avisar("etiqueta do envio", erro);
  }
}

/**
 * A etiqueta foi cancelada antes de postar (`cancelarEtiqueta`): a caixa volta ao estoque. A 10x15 nao volta, porque ja
 * foi impressa.
 * @param {{ id: string }} envio
 */
export async function aoCancelarEtiqueta(envio) {
  if (!envio?.id) return;
  try {
    await devolverConsumo(`envio:${envio.id}:caixa`);
  } catch (erro) {
    avisar("devolucao da caixa", erro);
  }
}

// O envio do Rise que chegou a ter etiqueta: a 10x15 dele saiu (ou nao, na folha A4) na compra. Rascunho, cancelado e
// expirado nao contam, porque o pacote pode ter sido postado por fora.
const ENVIO_DO_RISE_COM_ETIQUETA = ["A_POSTAR", "POSTADO", "ENTREGUE", "NAO_ENTREGUE", "COM_PROBLEMA"];

/**
 * A leitura gravou um pedido de venda (`aplicarPedidoLido`, depois da transacao): a venda postada pela loja gasta uma
 * etiqueta 10x15. A chave e a da venda (do carrinho, no ML), entao ler o mesmo pedido de 5 em 5 minutos desconta uma vez.
 *
 * A ordem das perguntas e a do custo: primeiro o que se responde sem banco (a maioria das leituras e de venda ainda nao
 * postada), depois o insumo, depois se a venda ja foi contada, e so entao o envio do Rise.
 *
 * @param {{ id: string, origem: string, packId: string|null, dataDaVenda: Date, statusDoEnvio: string, tipoDoEnvio: string|null }} pedido
 */
export async function aoLerPedido(pedido, { consumir = consumirInsumo } = {}) {
  if (!pedido?.id) return;
  try {
    const { id, origem, packId, dataDaVenda, statusDoEnvio, tipoDoEnvio } = pedido;
    const desconta = (insumoDesde, temEnvioDoRise) => descontaEtiquetaDeEnvio({ statusDoEnvio, tipoDoEnvio, dataDaVenda, insumoDesde, temEnvioDoRise });
    if (!desconta(new Date(0), false)) return;
    const etiqueta = await insumoDoTipo("ETIQUETA_DE_ENVIO");
    if (!etiqueta || !desconta(etiqueta.insumoDesde, false)) return;
    const chave = chaveDaEtiquetaDoPedido({ origem, packId, id });
    if (await prisma.consumoDeInsumo.findUnique({ where: { chave }, select: { id: true } })) return;
    const temEnvioDoRise = (await prisma.envio.count({ where: { pedidoDeVendaId: id, status: { in: ENVIO_DO_RISE_COM_ETIQUETA } } })) > 0;
    if (!desconta(etiqueta.insumoDesde, temEnvioDoRise)) return;
    await consumir({ chave, produtoId: etiqueta.id, quantidade: 1, origem: "venda" });
  } catch (erro) {
    avisar("etiqueta da venda", erro);
  }
}
