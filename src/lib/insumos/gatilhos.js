import { prisma } from "@/lib/db";
import { lerConfigDeEtiquetas } from "@/lib/etiquetas/config";
import { consumirInsumo, consumirRibbon, devolverConsumo, insumoDoTipo } from "@/lib/insumos/consumo";
import { etiquetasFisicas } from "@/lib/insumos/regras";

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
 * - saquinho zip: 1 por saquinho que tem insumo escolhido, com a chave do SAQUINHO (a reimpressao bate nela e nao desconta).
 *
 * @param {{ id: string, tipo: string, saquinhoIds: string[] }} trabalho
 */
export async function aoImprimir(trabalho, { consumir = consumirInsumo } = {}) {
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
  for (const saquinho of comSaquinho) {
    try {
      await consumir({ chave: `saquinho:${saquinho.id}`, produtoId: saquinho.insumoId, quantidade: 1, origem: "saquinho" });
    } catch (erro) {
      avisar("saquinho", erro);
    }
  }
}

/**
 * A etiqueta do frete foi comprada (`comprarEtiqueta`, depois de gravar A_POSTAR).
 *
 * - caixa: 1 do insumo ligado a caixa do envio (`CaixaDeEnvio.insumoId`); "Outra medida" e caixa sem insumo nao gastam;
 * - etiqueta 10x15: 1 por pacote, so quando a etiqueta sai na termica (`ConfigDeFrete.formatoDeImpressao` "TERMICA";
 *   A4 ou vazio e folha comum, que nao e insumo controlado).
 *
 * @param {{ id: string, caixaDeEnvioId?: string | null }} envio
 */
export async function aoComprarEtiqueta(envio, { consumir = consumirInsumo } = {}) {
  if (!envio?.id) return;

  try {
    const caixa = envio.caixaDeEnvioId ? await prisma.caixaDeEnvio.findUnique({ where: { id: envio.caixaDeEnvioId }, select: { insumoId: true } }) : null;
    if (caixa?.insumoId) await consumir({ chave: `envio:${envio.id}:caixa`, produtoId: caixa.insumoId, quantidade: 1, origem: "envio" });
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
