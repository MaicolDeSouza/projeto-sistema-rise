import { comoVaiSugerido, ETIQUETA_SEM_NF } from "@/lib/conferencia/passos";
import { passosDaConferencia } from "@/lib/conferencia/dosPassos";
import { modoDaEtiquetaDoML } from "@/lib/conferencia/etiquetaDireta";
import { grupoDaEtiqueta } from "@/lib/conferencia/etiquetaNaLista";
import { NF_AUTORIZADA } from "@/lib/conferencia/notaComum";
import { prisma } from "@/lib/db";
import { lerEnviosDosPedidos } from "@/lib/frete/envios";
import { config, notaLiberada } from "@/lib/integracoes/config";
import { SEM_NF, vendaSemNf } from "@/lib/pedidos/extras";
import { ONDE_SO_SERVICO } from "@/lib/pedidos/status";

/**
 * As filas "Emitir NF (N)" e "Emitir etiquetas (N)" da lista de Vendas (pedidos do dono em 24/12/2026: varias vendas
 * de uma vez, com o estado de cada uma, como no envio de anuncio aos canais). Aqui so a LEITURA: quem entra na fila e
 * quem fica de fora, com o motivo. A emissao e a compra continuam nas acoes da conferencia e do frete, uma venda por
 * vez (a janela chama uma, espera, chama a proxima), com as mesmas travas e recusas de la.
 *
 * As duas dependem da conferencia da venda (e la que moram a embalagem, o "Como vai" e os passos): venda nao conferida
 * fica de fora com o motivo.
 */

export const MAXIMO_DO_LOTE = 50;
const notaAutorizada = (nf) => NF_AUTORIZADA.has(String(nf?.status ?? "").toLowerCase());
const NOME = { MERCADO_LIVRE: "Mercado Livre", LOJA_INTEGRADA: "Loja Integrada", SHOPEE: "Shopee" };

/** Por que a venda nao entra na fila de notas, ou null. Pura. */
export function motivoForaDasNotas(venda) {
  if (venda.status === "CANCELADO") return "Venda cancelada.";
  if (notaAutorizada(venda.nf)) return `Já tem a nota fiscal${venda.nf?.numero ? ` ${venda.nf.numero}` : ""}.`;
  if (vendaSemNf(venda)) return SEM_NF;
  if (!["BLING", "MERCADO_LIVRE"].includes(venda.origem)) return `Venda da ${NOME[venda.origem] ?? "loja"}: a nota é emitida lá.`;
  if (venda.conferencia?.situacao !== "CONCLUIDA") return "Venda não conferida: passe pelo Conferir vendas antes.";
  if (!venda.conferencia.embalagemId) return "Sem embalagem: escolha a embalagem na conferência.";
  return null;
}

/** Por que a venda nao entra na fila de etiquetas, ou null. Pura. `envio` = o envio vivo do Rise, se houver. */
export function motivoForaDasEtiquetas(venda, envio = null) {
  if (venda.status === "CANCELADO") return "Venda cancelada.";
  if (venda.soServico) return "Só serviço: não tem envio.";
  if (venda.origem === "MERCADO_LIVRE") return "Venda do Mercado Livre: a etiqueta é do ML, não se compra.";
  if (envio && envio.status !== "RASCUNHO") return "Já tem etiqueta.";
  if (venda.conferencia?.etiquetaManual) return "Etiqueta já informada à mão.";
  if (venda.conferencia?.situacao !== "CONCLUIDA") return "Venda não conferida: passe pelo Conferir vendas antes.";
  const comoVai = venda.conferencia.comoVai ?? comoVaiSugerido(venda);
  if (comoVai === "RETIRADA") return "Cliente retira: não tem etiqueta.";
  if (comoVai === "MOTOBOY") return "Vai por motoboy: não tem etiqueta.";
  if (!venda.conferencia.embalagemId) return "Sem embalagem (caixa): escolha na conferência.";
  if (vendaSemNf(venda) && !notaAutorizada(venda.nf)) return ETIQUETA_SEM_NF;
  if (!notaAutorizada(venda.nf)) return "Sem nota fiscal autorizada: emita a nota antes.";
  return null;
}

async function lerVendas(ids, db) {
  const lista = [...new Set((Array.isArray(ids) ? ids : []).filter((id) => typeof id === "string" && id))].slice(0, MAXIMO_DO_LOTE);
  if (!lista.length) return [];
  const [vendas, servicos] = await Promise.all([
    db.pedidoDeVenda.findMany({
      where: { id: { in: lista } },
      select: {
        id: true,
        numeroDaVenda: true,
        origem: true,
        status: true,
        total: true,
        nf: true,
        extrasDoRise: true,
        envio: true,
        nomeDoComprador: true,
        cliente: { select: { nome: true } },
        // Inteira: os passos da venda (a etiqueta pronta, pendente ou impressa) saem dela.
        conferencia: true,
      },
    }),
    db.pedidoDeVenda.findMany({ where: { id: { in: lista }, ...ONDE_SO_SERVICO }, select: { id: true } }),
  ]);
  const soServico = new Set(servicos.map((p) => p.id));
  const porId = new Map(vendas.map((venda) => [venda.id, { ...venda, soServico: soServico.has(venda.id) }]));
  // Na ordem em que a lista da tela mandou.
  return lista.map((id) => porId.get(id)).filter(Boolean);
}

const linha = (venda, motivo, extra = {}) => ({
  id: venda.id,
  numeroDaVenda: venda.numeroDaVenda,
  cliente: venda.cliente?.nome ?? venda.nomeDoComprador ?? "Sem nome",
  total: Number(venda.total) || 0,
  conferenciaId: motivo ? null : venda.conferencia?.id ?? null,
  motivo,
  ...extra,
});

/**
 * A trava da nota e por canal: com um canal liberado, a venda do outro fica de fora com o motivo; com todos os canais
 * marcados fechados, a janela inteira fica bloqueada.
 * @returns {Promise<{ ok: true, bloqueio: string|null, vendas: object[] }>}
 */
export async function lerLoteDeNotas(ids, { db = prisma, travas = config.travas } = {}) {
  const lidas = (await lerVendas(ids, db)).map((venda) => ({ venda, motivo: motivoForaDasNotas(venda), trava: notaLiberada(venda.origem, travas) }));
  const aptas = lidas.filter((lida) => !lida.motivo);
  const travada = aptas.length > 0 ? aptas.every((lida) => !lida.trava.ok) && aptas[0].trava.motivo : null;
  const bloqueio = travada || (travas.nfe ? null : notaLiberada("BLING", travas).motivo);
  return { ok: true, bloqueio, vendas: lidas.map(({ venda, motivo, trava }) => linha(venda, motivo ?? (bloqueio || trava.ok ? null : trava.motivo))) };
}

/**
 * Cada venda com o `grupo` (`grupoDaEtiqueta`): PRONTA (imprimir), PENDENTE, COMPRAR ou FORA. `motivo` continua sendo o de quem
 * nao se compra. `modoML`: "DIRETO" (sai na impressora do ML pelo programa do PC) ou "PDF".
 * @returns {Promise<{ ok: true, bloqueio: string|null, modoML: string, vendas: object[] }>}
 */
export async function lerLoteDeEtiquetas(ids, { db = prisma, travas = config.travas } = {}) {
  const vendas = await lerVendas(ids, db);
  const envios = await lerEnviosDosPedidos(vendas.map((venda) => venda.id), db);
  return {
    ok: true,
    bloqueio: travas.freteCompra ? null : "Compra de etiqueta desligada (FRETE_COMPRA).",
    modoML: await modoDaEtiquetaDoML(),
    vendas: await Promise.all(
      vendas.map(async (venda) => {
        const envio = envios.get(venda.id) ?? null;
        const passos = venda.conferencia?.situacao === "CONCLUIDA" ? (await passosDaConferencia(venda.conferencia, venda, { travas, envio })).passos : [];
        const { grupo, texto } = grupoDaEtiqueta(venda, passos, motivoForaDasEtiquetas(venda, envio));
        return linha(venda, grupo === "COMPRAR" ? null : texto, { grupo, origem: venda.origem, conferenciaId: venda.conferencia?.id ?? null, envioId: grupo === "PRONTA" && venda.origem !== "MERCADO_LIVRE" ? (envio?.id ?? null) : null });
      }),
    ),
  };
}

/** O numero da nota da venda depois de emitir (so o que a fila mostra). */
export async function notaDaVenda(pedidoId, { db = prisma } = {}) {
  const venda = await db.pedidoDeVenda.findUnique({ where: { id: String(pedidoId ?? "") }, select: { nf: true } });
  return { autorizada: notaAutorizada(venda?.nf), numero: venda?.nf?.numero ?? null };
}

/** O rascunho de etiqueta preparado: servico, caixa e preco, para a fila mostrar ANTES de gastar. */
export async function etiquetaPreparada(envioId, { db = prisma } = {}) {
  const envio = await db.envio.findUnique({ where: { id: String(envioId ?? "") }, select: { id: true, servicoNome: true, transportadoraNome: true, precoCotado: true, caixaDeEnvio: { select: { nome: true } }, comprimentoCm: true, larguraCm: true, alturaCm: true } });
  if (!envio) return null;
  const medidas = [envio.comprimentoCm, envio.larguraCm, envio.alturaCm].map((m) => Number(m) || 0);
  return {
    envioId: envio.id,
    servico: [envio.transportadoraNome, envio.servicoNome].filter(Boolean).join(" · ") || "—",
    caixa: envio.caixaDeEnvio?.nome ?? (medidas.every(Boolean) ? `${medidas.join("x")} cm` : "—"),
    preco: Number(envio.precoCotado) || 0,
  };
}
