import { readFile } from "node:fs/promises";
import path from "node:path";

import { prisma } from "@/lib/db";
import { arquivosDaNota } from "@/lib/conferencia/banco";
import { comoVaiSugerido } from "@/lib/conferencia/passos";
import { cancelarEtiquetaDaConferencia, estadoDaEtiquetaDaConferencia } from "@/lib/etiquetas/fila";
import { passosDaConferencia } from "@/lib/conferencia/dosPassos";
import { baixarDoML, destinoDaNF } from "@/lib/pedidos/nf";
import { arquivoDaNotaDoBling } from "@/lib/pedidos/notaGuardada";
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
 * Um dos arquivos (XML ou PDF) da nota informada a mao ou da nota do Bling, ou null. O arquivo e SEMPRE derivado da conferencia (e so vale com a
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
  if (!relativo) {
    // A nota do Bling sai do XML guardado no Rise. Por aqui (e nao pela rota da venda) porque quem confere pode nao ter o
    // acesso "Baixar NF e XML".
    const { nf } = conferencia.pedido;
    if (destinoDaNF(nf, tipo).tipo !== "rise") return null;
    const bytes = await arquivoDaNotaDoBling(nf, tipo).catch((erro) => {
      console.error("[conferencia] arquivo da nota do Bling", erro?.message ?? erro);
      return null;
    });
    return bytes ? { bytes, numero: String(nf.numero ?? "") } : null;
  }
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

const ehPdf = (bytes) => Boolean(bytes) && bytes.length >= 5 && Buffer.from(bytes.subarray(0, 4)).toString("latin1") === "%PDF";

/** A venda do ML que pode ter a etiqueta impressa agora: `{ ok, conferencia, envioId }` ou a recusa. So le o banco. */
async function etiquetaDoMLLiberada(conferenciaId, calcularPassos) {
  const conferencia = await prisma.conferenciaDeVenda.findUnique({ where: { id: String(conferenciaId ?? "") }, include: { pedido: true } });
  if (!conferencia || conferencia.pedido.origem !== "MERCADO_LIVRE") return { ok: false, erro: FRASE_SEM_ETIQUETA_ML };
  if (conferencia.situacao !== "CONCLUIDA") return { ok: false, erro: "Conclua a conferência da venda primeiro." };
  const { passos } = await calcularPassos(conferencia, conferencia.pedido);
  const passo = passos.find((p) => p.id === "imprimirEtiqueta");
  if (!passo || passo.estado === "fechado") return { ok: false, erro: passo?.motivo ?? FRASE_SEM_ETIQUETA_ML };
  // O id vem do envio gravado no pedido, nunca de fora; so digitos para a consulta nao apontar para outro envio.
  const envioId = String(conferencia.pedido.envio?.id ?? "").replace(/\D/g, "");
  return envioId ? { ok: true, conferencia, envioId } : { ok: false, erro: FRASE_SEM_ETIQUETA_ML };
}

/**
 * A etiqueta 10x15 do ML da venda, baixada do proprio ML, SEM marcar nada: o PDF (aberto no navegador) e a impressao direta
 * (pela fila, `etiquetaDireta.js`) partem daqui. So devolve bytes de PDF de verdade: o ML responde 400 enquanto a etiqueta
 * nao esta liberada, e uma pagina de erro nao pode seguir adiante. Le a conferencia e o passo na hora (o retrato da tela pode
 * estar velho): passo `feito` baixa de novo (reimpressao), `fechado` recusa sem chamar o ML.
 * @returns {Promise<{ ok: true, bytes: Uint8Array, conferencia: object } | { ok: false, erro: string }>}
 */
export async function baixarEtiquetaDoML(conferenciaId, { buscar = fetch, obterToken, passos: calcularPassos = passosDaConferencia } = {}) {
  const liberada = await etiquetaDoMLLiberada(conferenciaId, calcularPassos);
  if (!liberada.ok) return liberada;
  const { conferencia, envioId } = liberada;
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
  if (!ehPdf(bytes)) {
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

/** A etiqueta baixada sai pelo PDF: o que ainda espera a impressora do PC e cancelado, senao sairia em dobro. */
async function tirarDaFilaDaImpressora(conferenciaId) {
  const naFila = await estadoDaEtiquetaDaConferencia(conferenciaId);
  if (naFila?.situacao === "IMPRIMINDO") return { ok: false };
  if (naFila?.situacao === "PENDENTE") await cancelarEtiquetaDaConferencia(conferenciaId);
  return { ok: true };
}

const MAXIMO_DE_ETIQUETAS = 50;

/**
 * As etiquetas do ML de varias vendas num arquivo so (26/12/2026): UM pedido ao ML com todos os envios. Cada venda passa
 * pela mesma conferencia da etiqueta sozinha, na hora; a que nao pode ser impressa derruba o pedido com o numero dela, porque
 * servir um PDF com menos etiquetas do que o clique pediu faria um pacote sair sem etiqueta. So marca impressas depois do PDF.
 * O pedido com varios envios NUNCA foi medido no ML real: se ele recusar, a frase manda imprimir uma por vez.
 * @returns {Promise<{ ok: true, bytes: Uint8Array, quantas: number } | { ok: false, erro: string }>}
 */
export async function etiquetasDoMLParaImprimir(conferenciaIds, { login = null, buscar = fetch, obterToken, passos: calcularPassos = passosDaConferencia } = {}) {
  const ids = [...new Set((Array.isArray(conferenciaIds) ? conferenciaIds : []).filter((id) => typeof id === "string" && id))];
  if (ids.length === 0 || ids.length > MAXIMO_DE_ETIQUETAS) return { ok: false, erro: "Marque de 1 a 50 vendas." };
  const liberadas = [];
  for (const id of ids) {
    const liberada = await etiquetaDoMLLiberada(id, calcularPassos);
    if (!liberada.ok) return { ok: false, erro: `${await nomeDaVenda(id)}${liberada.erro}` };
    liberadas.push(liberada);
  }
  // Carrinho e envio repetido: a mesma etiqueta nao sai duas vezes.
  const envios = [...new Set(liberadas.map((l) => l.envioId))];
  let baixado;
  try {
    baixado = await baixarDoML(`/shipment_labels?shipment_ids=${envios.join(",")}&response_type=pdf`, { buscar, ...(obterToken ? { obterToken } : {}) });
  } catch (erro) {
    console.error(`[conferencia] etiquetas do ML juntas: ${envios.length} envios nao baixaram: ${erro?.message ?? erro}`);
    return { ok: false, erro: "O Mercado Livre não entregou as etiquetas juntas. Imprima uma por vez, no caminhão de cada venda." };
  }
  if (!ehPdf(baixado.bytes)) return { ok: false, erro: "O Mercado Livre não devolveu o PDF das etiquetas. Imprima uma por vez, no caminhão de cada venda." };
  for (const { conferencia } of liberadas) {
    if (!(await tirarDaFilaDaImpressora(conferencia.id)).ok) return { ok: false, erro: `Venda ${conferencia.pedido.numeroDaVenda}: a etiqueta está saindo na impressora. Espere ela terminar.` };
  }
  await prisma.conferenciaDeVenda.updateMany({ where: { id: { in: liberadas.map((l) => l.conferencia.id) }, etiquetaImpressaEm: null }, data: { etiquetaImpressaPor: login, etiquetaImpressaEm: new Date() } });
  return { ok: true, bytes: baixado.bytes, quantas: envios.length };
}

async function nomeDaVenda(conferenciaId) {
  const dona = await prisma.conferenciaDeVenda.findUnique({ where: { id: conferenciaId }, select: { pedido: { select: { numeroDaVenda: true } } } });
  return dona?.pedido?.numeroDaVenda ? `Venda ${dona.pedido.numeroDaVenda}: ` : "";
}

/**
 * A etiqueta do Melhor Envio aberta para imprimir fora da janela da conferencia (cartao Frete, popup do caminhao, Emitir
 * etiquetas) tambem conta como impressa na conferencia da venda: sem isso o selo da impressora nunca sairia do caminhao.
 */
export async function marcarImpressasPelosEnvios(envioIds, { login = null } = {}) {
  const envios = await prisma.envio.findMany({ where: { id: { in: (envioIds ?? []).map(String) }, status: { in: ["A_POSTAR", "POSTADO"] }, pedidoDeVendaId: { not: null } }, select: { pedidoDeVendaId: true } });
  if (envios.length === 0) return 0;
  const { count } = await prisma.conferenciaDeVenda.updateMany({
    where: { pedidoId: { in: envios.map((e) => e.pedidoDeVendaId) }, situacao: "CONCLUIDA", etiquetaImpressaEm: null },
    data: { etiquetaImpressaPor: login, etiquetaImpressaEm: new Date() },
  });
  return count;
}
