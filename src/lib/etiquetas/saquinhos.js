import { irmaosDosProdutosML } from "@/lib/canaisDeVenda/ml/banco";
import { prisma } from "@/lib/db";
import { codigoDeBarras, codigoDoSaquinho, linkDoQr } from "@/lib/etiquetas/codigo";
import { codigoVendido } from "@/lib/pedidos/codigo";

/**
 * Saquinhos etiquetados (spec 2026-12-02-etiquetas-de-estoque-design.md, "Saquinhos"): numerados dentro do lote (1, 2, 3...),
 * qualquer que seja o tamanho, sem repetir nem reaproveitar (o cancelado mantem o numero). Nascem no "Imprimir"; reimprimir
 * mantem o numero. Nao mexem no estoque.
 */

export const MAXIMO_POR_VEZ = 500;

// Sem endereco publico (o Rise do PC), o QR aponta para a VPS: a etiqueta impressa no PC tambem tem de abrir no celular.
const BASE_PUBLICA_PADRAO = "https://rise.4hobby.com.br";

function inteiroPositivo(valor) {
  const numero = Number(String(valor ?? "").trim());
  return Number.isInteger(numero) && numero >= 1 ? numero : null;
}

/**
 * As linhas da janela ("20 saquinhos de 5 un."): inteiros >= 1, no maximo 500 saquinhos por vez. Tamanhos repetidos
 * juntam-se so quando o saquinho zip escolhido (`insumoId`; nulo = "Sem saquinho") e o mesmo: 5 un. no N2 e 5 un. no N4
 * sao duas linhas, porque cada uma desconta de um insumo.
 * @returns {{ ok: true, linhas: Array<{ unidades: number, quantos: number, insumoId: string | null }> } | { ok: false, erro: string }}
 */
export function validarLinhas(linhas) {
  const juntas = new Map();
  for (const linha of Array.isArray(linhas) ? linhas : []) {
    const unidades = inteiroPositivo(linha?.unidades);
    const quantos = inteiroPositivo(linha?.quantos);
    if (!unidades || !quantos) return { ok: false, erro: "Cada linha precisa de unidades por saquinho e quantidade de saquinhos (inteiros, 1 ou mais)." };
    const insumoId = String(linha?.insumoId ?? "").trim() || null;
    const chave = `${unidades}|${insumoId ?? ""}`;
    const junta = juntas.get(chave) ?? { unidades, quantos: 0, insumoId };
    junta.quantos += quantos;
    juntas.set(chave, junta);
  }
  if (juntas.size === 0) return { ok: false, erro: "Informe ao menos um tamanho de saquinho." };
  const total = [...juntas.values()].reduce((soma, linha) => soma + linha.quantos, 0);
  if (total > MAXIMO_POR_VEZ) return { ok: false, erro: `No máximo ${MAXIMO_POR_VEZ} saquinhos por vez (pedidos: ${total}).` };
  return { ok: true, linhas: [...juntas.values()] };
}

/**
 * Cria os saquinhos no lote, numerados a partir do maior + 1 na ordem das linhas. A linha do lote e travada antes de ler o
 * maior numero: dois "Imprimir" ao mesmo tempo no mesmo lote esperam um ao outro e nunca repetem numero.
 */
export async function criarSaquinhos(loteId, linhas, { criadoPor = null } = {}) {
  const valida = validarLinhas(linhas);
  if (!valida.ok) return valida;
  return prisma.$transaction(
    async (tx) => {
      const [lote] = await tx.$queryRaw`
        SELECT l."id", l."numero", l."desfeitoEm", l."produtoId", p."sku"
        FROM "LoteDeEstoque" l JOIN "Produto" p ON p."id" = l."produtoId"
        WHERE l."id" = ${String(loteId ?? "")}
        FOR UPDATE OF l`;
      if (!lote) return { ok: false, erro: "Lote não encontrado. Recarregue a página." };
      if (lote.desfeitoEm) return { ok: false, erro: `O lote ${lote.numero} foi desfeito; as etiquetas dele não valem mais.` };

      // O saquinho zip de cada linha tem de ser um insumo de saquinho: e dele que a 1a impressao desconta.
      const escolhidos = [...new Set(valida.linhas.map((linha) => linha.insumoId).filter(Boolean))];
      if (escolhidos.length) {
        const achados = await tx.produto.count({ where: { id: { in: escolhidos }, insumo: true, insumoTipo: "SAQUINHO_ZIP" } });
        if (achados !== escolhidos.length) return { ok: false, erro: "Saquinho não encontrado. Recarregue a página." };
        // O primeiro escolhido vira o saquinho padrao do produto que ainda nao tem um: a proxima janela ja abre nele.
        await tx.produto.updateMany({ where: { id: lote.produtoId, saquinhoId: null, insumo: false }, data: { saquinhoId: escolhidos[0] } });
      }
      const maior = await tx.saquinho.aggregate({ where: { loteId: lote.id }, _max: { numero: true } });

      let numero = maior._max.numero ?? 0;
      const dados = [];
      for (const { unidades, quantos, insumoId } of valida.linhas) {
        for (let i = 0; i < quantos; i++) {
          numero += 1;
          const codigo = codigoDoSaquinho({ codigoVendido: codigoVendido({ sku: lote.sku, quantidadeDoKit: unidades }), lote: lote.numero, numero });
          // A forma interna (`S<sequencial>`) so se sabe depois do insert; as outras ja vao prontas.
          const barras = codigoDeBarras({ sku: lote.sku, unidades, lote: lote.numero, numero, sequencial: 0 });
          dados.push({ loteId: lote.id, numero, unidades, codigo, codigoDeBarras: barras.forma === "interno" ? "" : barras.texto, criadoPor, insumoId });
        }
      }
      const criados = await tx.saquinho.createManyAndReturn({ data: dados });
      for (const saquinho of criados) {
        if (saquinho.codigoDeBarras) continue;
        saquinho.codigoDeBarras = `S${saquinho.sequencial}`;
        await tx.saquinho.update({ where: { id: saquinho.id }, data: { codigoDeBarras: saquinho.codigoDeBarras } });
      }
      return { ok: true, saquinhos: criados.sort((x, y) => x.numero - y.numero) };
    },
    { timeout: 30_000 },
  );
}

export function saquinhosDoLote(loteId) {
  return prisma.saquinho.findMany({ where: { loteId: String(loteId ?? "") }, orderBy: { numero: "asc" } });
}

/** Cancela (nunca apaga): o numero continua ocupado. */
export async function cancelarSaquinhos(ids) {
  const lista = (Array.isArray(ids) ? ids : []).map(String);
  const resultado = await prisma.saquinho.updateMany({ where: { id: { in: lista }, canceladoEm: null }, data: { canceladoEm: new Date() } });
  return { cancelados: resultado.count };
}

/** Reimprimir mantem o numero (a termica direta apaga com sol, calor e atrito) e so conta mais uma impressao. */
export async function marcarReimpressao(ids) {
  const lista = (Array.isArray(ids) ? ids : []).map(String);
  await prisma.saquinho.updateMany({ where: { id: { in: lista } }, data: { reimpressoes: { increment: 1 } } });
}

/** Os tamanhos que a janela oferece: 1 e as quantidades dos kits do produto publicados no ML, sem repetir, em ordem. */
export async function tamanhosSugeridos(produtoId) {
  const irmaos = (await irmaosDosProdutosML([String(produtoId ?? "")])).get(String(produtoId ?? "")) ?? [];
  return [...new Set([1, ...irmaos.map((irmao) => irmao.unidades)])].sort((a, b) => a - b);
}

/** O que `desenharLinha` precisa de cada saquinho, na ordem dos numeros (produto, lote, saquinho). */
export async function dadosParaDesenho(saquinhoIds, { base = process.env.APP_URL_PUBLICA || BASE_PUBLICA_PADRAO } = {}) {
  const saquinhos = await prisma.saquinho.findMany({
    where: { id: { in: (Array.isArray(saquinhoIds) ? saquinhoIds : []).map(String) } },
    include: { lote: { select: { numero: true, produto: { select: { sku: true, tituloBase: true, localizacao: true, unidade: true } } } } },
  });
  saquinhos.sort(
    (x, y) =>
      x.lote.produto.sku.localeCompare(y.lote.produto.sku) || x.lote.numero - y.lote.numero || x.numero - y.numero,
  );
  return saquinhos.map((s) => ({
    id: s.id,
    nome: s.lote.produto.tituloBase,
    sku: s.lote.produto.sku,
    unidades: s.unidades,
    unidadeDoProduto: s.lote.produto.unidade,
    localizacao: s.lote.produto.localizacao,
    lote: s.lote.numero,
    numero: s.numero,
    codigoDeBarras: s.codigoDeBarras || s.codigo,
    linkQr: linkDoQr(s.lote.produto.sku, base),
  }));
}
