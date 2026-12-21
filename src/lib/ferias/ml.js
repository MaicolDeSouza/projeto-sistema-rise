import { prisma } from "@/lib/db";
import { prazoDoAnuncioNasFerias } from "@/lib/ferias/regras";

/**
 * Ferias da loja no Mercado Livre: a rodada que poe o prazo de disponibilidade (`MANUFACTURING_TIME`) do dia em todos
 * os anuncios ativos da conta, e a que devolve o que cada um tinha antes (spec 2026-12-06-ferias-da-loja-design.md).
 *
 * O cliente vem por parametro (o teste passa o ML falso). As duas funcoes NAO lancam por recusa do ML: contam a falha,
 * guardam o erro na linha e seguem; so param no 429 (a volta seguinte continua) e na trava de escrita fechada.
 *
 * Retomar e de graca: a rodada le cada anuncio e so escreve onde o prazo lido difere do alvo, entao repetir depois de
 * uma queda nao troca duas vezes nem pula ninguem.
 */

const TERMO = "MANUFACTURING_TIME";
const CAMPOS = "id,title,status,sale_terms,seller_custom_field,shipping,attributes";
// Na leitura em lote cada campo leva o prefixo "body.": medido em 07/12/2026, sem ele o ML devolve so o `id` de cada
// anuncio, sem o corpo, e a rotina nao aplicaria nada.
const CAMPOS_DO_LOTE = CAMPOS.split(",").map((campo) => `body.${campo}`).join(",");
const POR_PAGINA = 100;
const POR_LOTE = 20;
const TETO_DE_PAGINAS = 200;

const esperar = (ms) => (ms > 0 ? new Promise((resolver) => setTimeout(resolver, ms)) : Promise.resolve());

/** O prazo de disponibilidade que o anuncio tem no ML, em dias ("13 dias" -> 13), ou nulo. */
export function prazoNoItem(item) {
  const termo = (Array.isArray(item?.sale_terms) ? item.sale_terms : []).find((linha) => linha?.id === TERMO);
  const dias = parseInt(String(termo?.value_name ?? ""), 10);
  return Number.isFinite(dias) && dias > 0 ? dias : null;
}

/** O corpo do PUT: so o termo do prazo (termo ausente o ML mantem, entao a garantia fica). */
function corpoDoPrazo(dias) {
  return { sale_terms: [dias > 0 ? { id: TERMO, value_name: `${dias} dias` } : { id: TERMO, value_id: null, value_name: null }] };
}

function skuDoItem(item) {
  const atributo = (Array.isArray(item?.attributes) ? item.attributes : []).find((linha) => linha?.id === "SELLER_SKU");
  return String(item?.seller_custom_field ?? atributo?.value_name ?? "").trim() || null;
}

function textoDoErro(resposta, oQue) {
  const motivo = resposta?.dados?.message ?? resposta?.dados?.error ?? resposta?.erro ?? "sem resposta";
  return `O Mercado Livre recusou ${oQue} (${resposta?.status ?? "sem status"}): ${String(motivo).slice(0, 200)}`;
}

/** Os ids dos anuncios ATIVOS da conta (`search_type=scan`, a pagina seguinte pelo `scroll_id`, ate vir vazia). */
async function idsAtivos(ml) {
  const caminho = `/users/${encodeURIComponent(String(await ml.usuarioId()))}/items/search`;
  const ids = new Set();
  let scroll = null;
  for (let pagina = 0; pagina < TETO_DE_PAGINAS; pagina += 1) {
    const resposta = await ml.get(caminho, { search_type: "scan", status: "active", limit: POR_PAGINA, ...(scroll ? { scroll_id: scroll } : {}) });
    if (!resposta?.ok) return { ok: false, resposta };
    const resultados = Array.isArray(resposta.dados?.results) ? resposta.dados.results : [];
    if (resultados.length === 0) break;
    for (const id of resultados) ids.add(String(id));
    scroll = resposta.dados?.scroll_id ?? null;
    if (!scroll) break;
  }
  return { ok: true, ids: [...ids] };
}

/** Escreve o prazo e RELE o anuncio: so conta como feito o que o ML mostra de volta. */
async function trocarPrazo(ml, itemId, dias) {
  const caminho = `/items/${encodeURIComponent(itemId)}`;
  const escrita = await ml.put(caminho, corpoDoPrazo(dias));
  if (!escrita?.ok) return { ok: false, status: escrita?.status, erro: textoDoErro(escrita, "o prazo") };
  const relido = await ml.get(caminho, { attributes: CAMPOS });
  if (!relido?.ok) return { ok: false, status: relido?.status, erro: textoDoErro(relido, "a releitura do anúncio") };
  const lido = prazoNoItem(relido.dados) ?? 0;
  if (lido !== dias) return { ok: false, erro: `O Mercado Livre respondeu ok mas o prazo ficou em ${lido} dia(s), não em ${dias}.` };
  return { ok: true };
}

async function anotarErro(itemId, erro, agora) {
  await prisma.feriasDoAnuncioML.update({ where: { itemId }, data: { erro, tentativas: { increment: 1 }, conferidoEm: new Date(agora) } });
}

/** Libera a escrita para o anuncio; devolve falso com a trava fechada (ML_PUBLICACAO ou a lista de codigos). */
function escritaLiberada(ml, sku) {
  try {
    ml.exigirEscrita(sku ?? "");
    return true;
  } catch {
    return false;
  }
}

/**
 * Os anuncios que estao ATIVOS no ML agora, para o modo ferias do proprio ML (pedido do dono em 19/12/2026: "No periodo
 * de ferias verificar se tem anuncio ativo de hora em hora. Caso tenha me avise no telegram"). So le, nunca escreve.
 * A busca da conta demora a refletir a pausa (medido em 19/12/2026: pausados ha minutos ainda vinham no `status=active`),
 * entao cada um e lido no `/items/bulk` e so conta o que o proprio anuncio diz estar ativo.
 * @returns {Promise<{ ok: true, itens: Array<{ id: string, titulo: string, sku: string | null }> } | { ok: false, parou: "429" | "erro" }>}
 */
export async function anunciosAtivosNoML(ml) {
  const lista = await idsAtivos(ml);
  if (!lista.ok) return { ok: false, parou: lista.resposta?.status === 429 ? "429" : "erro" };
  const itens = [];
  for (let inicio = 0; inicio < lista.ids.length; inicio += POR_LOTE) {
    const lote = lista.ids.slice(inicio, inicio + POR_LOTE);
    const leitura = await ml.get("/items/bulk", { ids: lote.join(","), attributes: CAMPOS_DO_LOTE });
    if (!leitura?.ok) return { ok: false, parou: leitura?.status === 429 ? "429" : "erro" };
    for (const linha of Array.isArray(leitura.dados) ? leitura.dados : []) {
      const item = linha?.body;
      if (item?.id && item.status === "active") itens.push({ id: String(item.id), titulo: String(item.title ?? item.id).slice(0, 120), sku: skuDoItem(item) });
    }
  }
  return { ok: true, itens };
}

/**
 * Pausa no ML os anuncios achados ativos no modo ferias (pedido do dono em 21/12/2026: "verificar de tempo em tempo tem
 * anuncio ativo, caso tenha, pausar o mesmo"; alguem de fora, provavelmente o Bling ao mandar estoque, reativava os
 * pausados). Cada um passa pela trava de escrita do proprio codigo; recusa ou trava fechada contam como falha e os
 * outros seguem. No 429 para: a conferencia seguinte continua.
 * @returns {Promise<{ pausados: string[], falhas: number }>}
 */
export async function pausarNoML(ml, itens, { pausaMs = 350 } = {}) {
  const pausados = [];
  let falhas = 0;
  for (const [posicao, item] of itens.entries()) {
    if (!escritaLiberada(ml, item.sku)) {
      falhas += 1;
      continue;
    }
    const resposta = await ml.put(`/items/${encodeURIComponent(item.id)}`, { status: "paused" });
    if (resposta?.status === 429) return { pausados, falhas: falhas + (itens.length - posicao) };
    if (resposta?.ok) pausados.push(item.id);
    else {
      falhas += 1;
      console.error("[ferias] pausar", item.id, textoDoErro(resposta, "a pausa"));
    }
    await esperar(pausaMs);
  }
  return { pausados, falhas };
}

/**
 * A rodada do dia: todo anuncio ativo fica com `max(prazo de antes, dias)`. A linha de cada um nasce na 1a vez com o
 * prazo que ele tinha (`prazoOriginal`), que nunca mais muda durante as ferias. Full fica de fora (o ML posta).
 *
 * @param {{ ml: object, dias: number, agora?: number, pausaMs?: number, apenas?: string[], continuar?: () => Promise<boolean> }} opcoes
 *   `apenas` restringe a rodada a esses anuncios (a medicao num so); `continuar` e perguntado a cada lote e para a
 *   rodada quando devolve falso (o "Desligar agora" no meio).
 * @returns {Promise<{ conferidos: number, trocados: number, falhas: number, parou?: "trava" | "429" | "erro" | "desligado" }>}
 */
export async function aplicarPrazoNoML({ ml, dias, agora = Date.now(), pausaMs = 350, apenas = null, continuar = null }) {
  const resultado = { conferidos: 0, trocados: 0, falhas: 0 };
  const lista = apenas ? { ok: true, ids: apenas.map(String) } : await idsAtivos(ml);
  if (!lista.ok) return { ...resultado, parou: lista.resposta?.status === 429 ? "429" : "erro" };

  for (let inicio = 0; inicio < lista.ids.length; inicio += POR_LOTE) {
    if (continuar && !(await continuar())) return { ...resultado, parou: "desligado" };
    const lote = lista.ids.slice(inicio, inicio + POR_LOTE);
    const leitura = await ml.get("/items/bulk", { ids: lote.join(","), attributes: CAMPOS_DO_LOTE });
    if (!leitura?.ok) return { ...resultado, parou: leitura?.status === 429 ? "429" : "erro" };
    const itens = (Array.isArray(leitura.dados) ? leitura.dados : []).map((linha) => linha?.body).filter((corpo) => corpo?.id);

    for (const item of itens) {
      if (item.status !== "active") continue;
      const itemId = String(item.id);
      const lido = prazoNoItem(item);
      const sku = skuDoItem(item);
      const linha =
        (await prisma.feriasDoAnuncioML.findUnique({ where: { itemId } })) ??
        (await prisma.feriasDoAnuncioML.create({ data: { itemId, titulo: String(item.title ?? itemId).slice(0, 300), sku, prazoOriginal: lido } }));
      if (item.shipping?.logistic_type === "fulfillment") continue;

      const alvo = prazoDoAnuncioNasFerias(linha.prazoOriginal, dias);
      resultado.conferidos += 1;
      if ((lido ?? 0) === alvo) {
        if (linha.prazoAplicado !== alvo || linha.erro) {
          await prisma.feriasDoAnuncioML.update({ where: { itemId }, data: { prazoAplicado: alvo, erro: null, conferidoEm: new Date(agora) } });
        }
        continue;
      }
      if (!escritaLiberada(ml, sku)) return { ...resultado, parou: "trava" };
      const troca = await trocarPrazo(ml, itemId, alvo);
      if (troca.status === 429) return { ...resultado, parou: "429" };
      if (!troca.ok) {
        resultado.falhas += 1;
        await anotarErro(itemId, troca.erro, agora);
      } else {
        resultado.trocados += 1;
        await prisma.feriasDoAnuncioML.update({ where: { itemId }, data: { prazoAplicado: alvo, erro: null, conferidoEm: new Date(agora) } });
      }
      await esperar(pausaMs);
    }
  }
  return resultado;
}

/**
 * Um envio do Rise (Publicar, Sincronizar, Enviar mudancas) que levou o prazo de ferias a um anuncio: a linha passa a
 * guardar o prazo do RASCUNHO como o "de antes". Sem isto a rodada leria o prazo de ferias recem-posto como se fosse o
 * do anuncio, e a volta o deixaria com ele para sempre. Nunca lanca (nao pode derrubar um Publicar).
 */
export async function anotarEnvioNasFerias({ itemId, titulo, sku, prazoDoRascunho, feriasDias, agora = Date.now() }) {
  try {
    if (!(Number(feriasDias) > 0) || !itemId) return;
    const proprio = Number(prazoDoRascunho);
    const prazoOriginal = Number.isInteger(proprio) && proprio > 0 ? proprio : null;
    const dados = { prazoOriginal, prazoAplicado: prazoDoAnuncioNasFerias(prazoOriginal, feriasDias), erro: null, conferidoEm: new Date(agora) };
    await prisma.feriasDoAnuncioML.upsert({
      where: { itemId: String(itemId) },
      create: { itemId: String(itemId), titulo: String(titulo ?? itemId).slice(0, 300), sku: String(sku ?? "").trim() || null, ...dados },
      update: dados,
    });
  } catch (erro) {
    console.error("[ferias] anotar o envio", erro);
  }
}

/**
 * A volta: cada anuncio com prazo aplicado recebe o que tinha antes (ou fica sem prazo). Anuncio encerrado ou que
 * sumiu do ML nao tem o que devolver e a linha e liberada, para a saida nao ficar presa nele.
 *
 * @returns {Promise<{ devolvidos: number, falhas: number, pendentes: number, parou?: "trava" | "429" }>}
 */
export async function retirarPrazoDoML({ ml, agora = Date.now(), pausaMs = 350, apenas = null }) {
  const resultado = { devolvidos: 0, falhas: 0, pendentes: 0 };
  const pendentes = () => prisma.feriasDoAnuncioML.count({ where: { prazoAplicado: { not: null } } });
  const linhas = await prisma.feriasDoAnuncioML.findMany({
    where: { prazoAplicado: { not: null }, ...(apenas ? { itemId: { in: apenas.map(String) } } : {}) },
    orderBy: { itemId: "asc" },
  });
  const liberar = (itemId) => prisma.feriasDoAnuncioML.update({ where: { itemId }, data: { prazoAplicado: null, erro: null, conferidoEm: new Date(agora) } });

  for (const linha of linhas) {
    const { itemId } = linha;
    const leitura = await ml.get(`/items/${encodeURIComponent(itemId)}`, { attributes: CAMPOS });
    if (leitura?.status === 429) return { ...resultado, pendentes: await pendentes(), parou: "429" };
    if (leitura?.status === 404 || leitura?.dados?.status === "closed") {
      await liberar(itemId);
      continue;
    }
    if (!leitura?.ok) {
      resultado.falhas += 1;
      await anotarErro(itemId, textoDoErro(leitura, "a leitura do anúncio"), agora);
      continue;
    }
    const alvo = linha.prazoOriginal ?? 0;
    if ((prazoNoItem(leitura.dados) ?? 0) === alvo) {
      await liberar(itemId);
      resultado.devolvidos += 1;
      continue;
    }
    if (!escritaLiberada(ml, linha.sku)) return { ...resultado, pendentes: await pendentes(), parou: "trava" };
    const troca = await trocarPrazo(ml, itemId, alvo);
    if (troca.status === 429) return { ...resultado, pendentes: await pendentes(), parou: "429" };
    if (!troca.ok) {
      resultado.falhas += 1;
      await anotarErro(itemId, troca.erro, agora);
    } else {
      resultado.devolvidos += 1;
      await liberar(itemId);
    }
    await esperar(pausaMs);
  }
  return { ...resultado, pendentes: await pendentes() };
}
