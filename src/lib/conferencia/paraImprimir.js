import { readFile } from "node:fs/promises";
import path from "node:path";

import { prisma } from "@/lib/db";
import { arquivosDaNota } from "@/lib/conferencia/banco";
import { comoVaiSugerido } from "@/lib/conferencia/passos";
import { passosDaConferencia } from "@/lib/conferencia/dosPassos";
import { baixarDoML } from "@/lib/pedidos/nf";
import { dadosDaEtiquetaDoRise, pdfDaEtiquetaDoRise } from "@/lib/conferencia/etiquetaDoRise";
import { consumirInsumo, insumoDoTipo } from "@/lib/insumos/consumo";

/**
 * O que as rotas de impressao da conferencia servem (entrega 3a, Task 6). Fica fora de `banco.js` (que ja e enorme) e so
 * LE a conferencia: quem marca "impressa" e o clique em `marcarEtiquetaImpressa` / `marcarNotaImpressa`.
 */

const PASTA_DAS_NOTAS = path.resolve(process.cwd(), "dados", "notas");

/**
 * O PDF da etiqueta do Rise da conferencia, ou null quando nao ha (conferencia que nao existe, que nao foi concluida ou cuja
 * venda vai por transportadora). A 10x15 do estoque baixa AQUI, quando o PDF e de fato pedido (e quando a pessoa imprime, nao
 * quando clica), com a chave `conferencia:<id>:etiquetaRise`: reabrir a etiqueta e imprimir de novo nao baixa outra. Faltar
 * etiqueta no estoque nunca impede de imprimir (`consumirInsumo` nao lanca; so devolve o erro).
 * @returns {Promise<Buffer|null>}
 */
export async function etiquetaDoRiseDaConferencia(conferenciaId, { consumir = consumirInsumo, insumo = insumoDoTipo } = {}) {
  const conferencia = await prisma.conferenciaDeVenda.findUnique({ where: { id: String(conferenciaId ?? "") }, include: { pedido: true } });
  if (!conferencia || conferencia.situacao !== "CONCLUIDA") return null;
  const comoVai = conferencia.comoVai ?? comoVaiSugerido(conferencia.pedido);
  const dados = dadosDaEtiquetaDoRise({ pedido: conferencia.pedido, conferencia: { ...conferencia, comoVai } });
  if (!dados) return null;
  const bytes = await pdfDaEtiquetaDoRise(dados);
  // Mesmo insumo que o frete baixa na compra da etiqueta do Melhor Envio (`aoComprarEtiqueta`): a 10x15.
  const etiqueta = await insumo("ETIQUETA_DE_ENVIO").catch(() => null);
  if (etiqueta) await consumir({ chave: `conferencia:${conferencia.id}:etiquetaRise`, produtoId: etiqueta.id, quantidade: 1, origem: "conferencia" });
  return bytes;
}

/**
 * Um dos arquivos (XML ou PDF) da nota informada a mao, ou null. O arquivo e SEMPRE derivado da conferencia (e so vale com a
 * chave igual a da nota atual da venda: `arquivosDaNota`); nunca de um caminho ou chave vindo de fora. O caminho gravado
 * ainda tem de cair dentro de `dados/notas`.
 * @param {"pdf"|"xml"} tipo
 * @returns {Promise<{ bytes: Buffer, numero: string } | null>}
 */
export async function arquivoDaNotaDaConferencia(conferenciaId, tipo) {
  const conferencia = await prisma.conferenciaDeVenda.findUnique({ where: { id: String(conferenciaId ?? "") }, include: { pedido: { select: { nf: true } } } });
  if (!conferencia) return null;
  const arquivos = arquivosDaNota(conferencia, conferencia.pedido);
  const relativo = tipo === "xml" ? arquivos?.xml : arquivos?.pdf;
  if (!relativo) return null;
  const completo = path.resolve(process.cwd(), relativo);
  if (!completo.startsWith(PASTA_DAS_NOTAS + path.sep)) return null;
  try {
    return { bytes: await readFile(completo), numero: String(conferencia.pedido.nf?.numero ?? "") };
  } catch {
    return null;
  }
}

/** A resposta HTTP da rota da etiqueta (404 quando a venda nao tem etiqueta do Rise). Aqui para o teste injetar o insumo. */
export async function respostaDaEtiquetaDoRise(conferenciaId, opcoes = {}) {
  const bytes = await etiquetaDoRiseDaConferencia(conferenciaId, opcoes);
  if (!bytes) return new Response("Esta venda não tem etiqueta do Rise.", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "private, no-store" } });
  return new Response(bytes, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Length": String(bytes.length),
      "Content-Disposition": 'inline; filename="etiqueta-do-rise.pdf"',
      "Cache-Control": "private, no-store",
    },
  });
}

// Sem citar botao: o passo aberto ou feito (reimpressao de venda ja enviada) nao tem Atualizar.
const FRASE_ML_NAO_LIBEROU = "O Mercado Livre não liberou a etiqueta agora. Feche e abra a venda de novo em alguns minutos.";
const FRASE_SEM_ETIQUETA_ML = "Esta venda não tem etiqueta do Mercado Livre.";

/**
 * A etiqueta 10x15 do ML da venda, baixada do proprio ML, SEM marcar nada: o PDF (aberto no navegador) e a impressao direta
 * (pela fila, `etiquetaDireta.js`) partem daqui. So devolve bytes de PDF de verdade: o ML responde 400 enquanto a etiqueta
 * nao esta liberada, e uma pagina de erro nao pode seguir adiante. Le a conferencia e o passo na hora (o retrato da tela pode
 * estar velho): passo `feito` baixa de novo (reimpressao), `fechado` recusa sem chamar o ML.
 * @returns {Promise<{ ok: true, bytes: Uint8Array, conferencia: object } | { ok: false, erro: string }>}
 */
export async function baixarEtiquetaDoML(conferenciaId, { buscar = fetch, obterToken, passos: calcularPassos = passosDaConferencia } = {}) {
  const conferencia = await prisma.conferenciaDeVenda.findUnique({ where: { id: String(conferenciaId ?? "") }, include: { pedido: true } });
  if (!conferencia || conferencia.pedido.origem !== "MERCADO_LIVRE") return { ok: false, erro: FRASE_SEM_ETIQUETA_ML };
  if (conferencia.situacao !== "CONCLUIDA") return { ok: false, erro: "Conclua a conferência da venda primeiro." };
  const { passos } = await calcularPassos(conferencia, conferencia.pedido);
  const passo = passos.find((p) => p.id === "imprimirEtiqueta");
  if (!passo || passo.estado === "fechado") return { ok: false, erro: passo?.motivo ?? FRASE_SEM_ETIQUETA_ML };

  // O id vem do envio gravado no pedido, nunca de fora; so digitos para a consulta nao apontar para outro envio.
  const envioId = String(conferencia.pedido.envio?.id ?? "").replace(/\D/g, "");
  if (!envioId) return { ok: false, erro: FRASE_SEM_ETIQUETA_ML };
  let baixado;
  try {
    baixado = await baixarDoML(`/shipment_labels?shipment_ids=${envioId}&response_type=pdf`, { buscar, ...(obterToken ? { obterToken } : {}) });
  } catch (erro) {
    const mensagem = String(erro?.message ?? "");
    // 400 e o "ainda nao imprimivel" do ML; as outras recusas o `baixarDoML` ja diz em portugues.
    if (/HTTP 400\b/.test(mensagem)) return { ok: false, erro: FRASE_ML_NAO_LIBEROU };
    // So o texto do erro e o id do envio: sem nome, endereco ou CPF.
    console.error(`[conferencia] etiqueta do ML: envio ${envioId} nao baixou: ${mensagem}`);
    return { ok: false, erro: /^O Mercado Livre recusou/.test(mensagem) ? mensagem : "Não foi possível baixar a etiqueta do Mercado Livre." };
  }
  const bytes = baixado.bytes;
  if (!bytes || bytes.length < 5 || Buffer.from(bytes.subarray(0, 4)).toString("latin1") !== "%PDF") {
    return { ok: false, erro: "O Mercado Livre não devolveu o PDF da etiqueta. Tente de novo." };
  }
  return { ok: true, bytes, conferencia };
}

/**
 * O caminho do PDF (a rota `etiqueta-ml`): a etiqueta baixada e, com o PDF em maos, a venda passa a contar como IMPRESSA.
 * Nenhuma recusa mexe na conferencia.
 * @returns {Promise<{ ok: true, bytes: Uint8Array, numeroDaVenda: number|null } | { ok: false, erro: string }>}
 */
export async function etiquetaDoMLParaImprimir(conferenciaId, { login = null, ...opcoes } = {}) {
  const baixada = await baixarEtiquetaDoML(conferenciaId, opcoes);
  if (!baixada.ok) return baixada;
  const { conferencia, bytes } = baixada;
  // O updateMany condicional e a trava: reimprimir nao troca quem e quando, e dois cliques gravam um so.
  await prisma.conferenciaDeVenda.updateMany({ where: { id: conferencia.id, etiquetaImpressaEm: null }, data: { etiquetaImpressaPor: login, etiquetaImpressaEm: new Date() } });
  return { ok: true, bytes, numeroDaVenda: conferencia.pedido.numeroDaVenda ?? null };
}
