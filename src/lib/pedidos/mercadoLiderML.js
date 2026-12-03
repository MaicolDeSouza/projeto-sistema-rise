import { prisma } from "@/lib/db";
import { mlGet } from "@/lib/integracoes/mercadolivre";

import {
  META_PADRAO,
  avaliarReputacao,
  conferirMeta,
  diaEmSaoPaulo,
  inicioDaJanela,
  metaGravada,
  nivelDaReputacao,
  preverMeta,
  resumirVendas,
  somarDias,
} from "./mercadoLider";

/**
 * A leitura do cartao "MercadoLider" das Metricas de faturamento de Vendas (03/12/2026). So le o ML (GET): a reputacao
 * pelo /users/me e as vendas pelo /orders/search, e NAO pelos pedidos do Rise, porque a janela e de 3 meses e o Rise so
 * le pedidos desde 01/11/2026. A meta mora em ConfigCanal.mercadoLider (digitada pelo dono).
 */

// Ler 3 meses sao ~12 paginas de 50 no ML: guarda a leitura 10 minutos para abrir e fechar as metricas nao repetir.
const VALIDADE_MS = 10 * 60_000;
let guardado = null;

export async function lerMetaMercadoLider() {
  const linha = await prisma.configCanal.findUnique({ where: { canal: "MERCADO_LIVRE" }, select: { mercadoLider: true } });
  return metaGravada(linha?.mercadoLider);
}

export async function salvarMetaMercadoLider(entrada) {
  const conferida = conferirMeta(entrada);
  if (!conferida.ok) return conferida;
  await prisma.configCanal.upsert({
    where: { canal: "MERCADO_LIVRE" },
    create: { canal: "MERCADO_LIVRE", mercadoLider: conferida.meta },
    update: { mercadoLider: conferida.meta },
  });
  return { ok: true, meta: conferida.meta };
}

/** As vendas do ML desde `desde` (dia de Sao Paulo): [{ dia, valor, cancelada }], o valor sem frete (`total_amount`). */
async function vendasDoML(vendedor, desde) {
  const vendas = [];
  // Um dia antes, porque o ML filtra pelo fuso dele (-04:00); o corte exato e pelo dia de Sao Paulo, depois.
  const de = `${somarDias(desde, -1)}T00:00:00.000-03:00`;
  for (let offset = 0; offset < 10_000; offset += 50) {
    const r = await mlGet("/orders/search", { seller: vendedor, "order.date_created.from": de, sort: "date_asc", limit: 50, offset });
    if (!r.ok) throw new Error(`Mercado Livre: não foi possível ler as vendas (HTTP ${r.status}).`);
    for (const pedido of r.dados?.results ?? []) {
      vendas.push({ dia: diaEmSaoPaulo(pedido.date_created), valor: Number(pedido.total_amount) || 0, cancelada: pedido.status === "cancelled" });
    }
    const total = r.dados?.paging?.total ?? 0;
    if (offset + 50 >= total) break;
  }
  return vendas;
}

/** O cartao inteiro: meta, janela com faturamento e vendas, ritmo, previsao e reputacao. `forcar` ignora a guarda. */
export async function progressoMercadoLider({ agora = new Date(), forcar = false } = {}) {
  const meta = await lerMetaMercadoLider();
  const hoje = diaEmSaoPaulo(agora);
  if (!forcar && guardado && guardado.hoje === hoje && agora.getTime() - guardado.em < VALIDADE_MS && guardado.meses >= meta.meses) {
    return montar(guardado, meta, hoje);
  }
  const eu = await mlGet("/users/me");
  if (!eu.ok || !eu.dados?.id) throw new Error(`Mercado Livre: não foi possível ler a conta (HTTP ${eu.status}).`);
  // Le a janela maior entre a da meta e os 30 dias do ritmo; a de 12 meses (o teto da meta) cabe nos 10.000 do ML.
  const desde = [inicioDaJanela(hoje, meta.meses), somarDias(hoje, -29)].sort()[0];
  const vendas = await vendasDoML(eu.dados.id, desde);
  guardado = { hoje, em: agora.getTime(), meses: meta.meses, vendas, reputacao: eu.dados.seller_reputation ?? null, lidoEm: agora.toISOString() };
  return montar(guardado, meta, hoje);
}

function montar(leitura, meta, hoje) {
  const resumo = resumirVendas(leitura.vendas, hoje, meta);
  const previsao = preverMeta(resumo, meta);
  return {
    meta,
    metaPadrao: { ...META_PADRAO },
    janela: { desde: resumo.desde, ate: resumo.ate },
    faturamento: resumo.faturamento,
    vendas: resumo.vendas,
    ritmo: resumo.ritmo,
    previsao,
    nivel: nivelDaReputacao(leitura.reputacao),
    reputacao: avaliarReputacao(leitura.reputacao, meta),
    vendas60: leitura.reputacao?.metrics?.sales?.completed ?? null,
    lidoEm: leitura.lidoEm,
  };
}
