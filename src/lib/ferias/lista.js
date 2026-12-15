import { urlDe } from "@/lib/arquivos";
import { prisma } from "@/lib/db";
import { lerFerias } from "@/lib/ferias/banco";
import { estadoDasFerias, prazoDeFerias } from "@/lib/ferias/regras";

/**
 * O que a tela Canais de Venda › Ferias le (spec 2026-12-06-ferias-da-loja-design.md): o resumo do topo e as duas listas
 * do que foi aplicado, uma por canal. So leitura; quem escreve e a rotina do worker.
 */

export const COLUNAS_DO_ML = ["titulo", "sku", "prazoAplicado", "prazoOriginal", "conferidoEm"];
export const COLUNAS_DA_LI = ["titulo", "sku", "conferidoEm"];

/**
 * O resumo do topo, POR CANAL (as ferias do ML e da LI sao independentes desde 15/12/2026): as ferias gravadas de cada
 * um, em que ponto estao e quanto ja foi aplicado.
 */
export async function resumoDasFerias({ agora = Date.now() } = {}) {
  const [doML, daLI] = await Promise.all([lerFerias("ml"), lerFerias("li")]);
  const [mlTotal, comPrazo, mlFalhas, liTotal, bloqueados, liFalhas] = await Promise.all([
    prisma.feriasDoAnuncioML.count(),
    prisma.feriasDoAnuncioML.count({ where: { prazoAplicado: { not: null } } }),
    prisma.feriasDoAnuncioML.count({ where: { erro: { not: null } } }),
    prisma.feriasDoProdutoLI.count(),
    prisma.feriasDoProdutoLI.count({ where: { bloqueado: true } }),
    prisma.feriasDoProdutoLI.count({ where: { erro: { not: null } } }),
  ]);
  return {
    ml: {
      ferias: doML,
      estado: estadoDasFerias(doML, agora),
      prazoDeHoje: doML?.modo === "prazo" ? prazoDeFerias(doML, agora) : 0,
      total: mlTotal,
      comPrazo,
      falhas: mlFalhas,
    },
    li: { ferias: daLI, estado: estadoDasFerias(daLI, agora), total: liTotal, bloqueados, falhas: liFalhas },
  };
}

/**
 * A foto e o produto de cada codigo. O kit do Mercado Livre leva o codigo "<produto>_<N>": sem produto com esse codigo,
 * vale o do produto base, para a linha nao ficar sem foto.
 */
async function produtosDosCodigos(codigos) {
  const base = (sku) => sku.replace(/_\d+$/, "");
  const procurados = [...new Set(codigos.filter(Boolean).flatMap((sku) => [sku, base(sku)]))];
  if (!procurados.length) return () => null;
  const produtos = await prisma.produto.findMany({
    where: { sku: { in: procurados } },
    select: { id: true, sku: true, arquivos: { where: { tipo: "IMAGEM", papel: "FOTO" }, orderBy: { ordem: "asc" }, take: 1, select: { arquivo: true } } },
  });
  const porSku = new Map(produtos.map((produto) => [produto.sku, produto]));
  return (sku) => (sku ? (porSku.get(sku) ?? porSku.get(base(sku)) ?? null) : null);
}

async function listar({ modelo, colunas, campoDoTitulo, chave, situacaoDe, pagina, porPagina, ordenar, direcao, soFalhas, busca }) {
  const texto = String(busca ?? "").trim();
  const where = {
    ...(soFalhas ? { erro: { not: null } } : {}),
    ...(texto
      ? { OR: [{ [campoDoTitulo]: { contains: texto, mode: "insensitive" } }, { sku: { contains: texto, mode: "insensitive" } }, { [chave]: { contains: texto, mode: "insensitive" } }] }
      : {}),
  };
  const coluna = colunas.includes(ordenar) ? ordenar : "titulo";
  const campo = coluna === "titulo" ? campoDoTitulo : coluna;
  const sentido = direcao === "desc" ? "desc" : "asc";
  // Vazio (sem codigo, sem prazo) vai para o fim nas duas direcoes; o titulo desempata para a pagina nao embaralhar.
  const orderBy = [campo === campoDoTitulo ? { [campo]: sentido } : { [campo]: { sort: sentido, nulls: "last" } }, { [campoDoTitulo]: "asc" }, { [chave]: "asc" }];

  const tamanho = Math.min(Math.max(Number(porPagina) || 25, 1), 100);
  const total = await modelo.count({ where });
  const totalPaginas = Math.max(1, Math.ceil(total / tamanho));
  const atual = Math.min(Math.max(Math.trunc(Number(pagina)) || 1, 1), totalPaginas);
  const registros = await modelo.findMany({ where, orderBy, skip: (atual - 1) * tamanho, take: tamanho });
  const produtoDe = await produtosDosCodigos(registros.map((registro) => registro.sku));

  const linhas = registros.map((registro) => {
    const produto = produtoDe(registro.sku);
    return {
      id: registro[chave],
      titulo: registro[campoDoTitulo],
      sku: registro.sku,
      produtoId: produto?.id ?? null,
      foto: produto?.arquivos[0] ? urlDe(produto.sku, "IMAGEM", produto.arquivos[0].arquivo) : null,
      conferidoEm: registro.conferidoEm,
      erro: registro.erro,
      tentativas: registro.tentativas,
      situacao: situacaoDe(registro),
      ...(modelo === prisma.feriasDoAnuncioML ? { prazoAplicado: registro.prazoAplicado, prazoOriginal: registro.prazoOriginal } : {}),
    };
  });
  return { total, pagina: atual, totalPaginas, linhas };
}

/** Os anuncios do Mercado Livre que a rotina ja viu: `situacao` = "falhou" | "comPrazo" | "semPrazo". */
export function listarFeriasDoML(opcoes = {}) {
  return listar({
    ...opcoes,
    modelo: prisma.feriasDoAnuncioML,
    colunas: COLUNAS_DO_ML,
    campoDoTitulo: "titulo",
    chave: "itemId",
    situacaoDe: (registro) => (registro.erro ? "falhou" : registro.prazoAplicado != null ? "comPrazo" : "semPrazo"),
  });
}

/** Os produtos da Loja Integrada: `situacao` = "falhou" | "bloqueado" | "jaEra" (ja era sob consulta) | "liberado". */
export function listarFeriasDaLI(opcoes = {}) {
  return listar({
    ...opcoes,
    modelo: prisma.feriasDoProdutoLI,
    colunas: COLUNAS_DA_LI,
    campoDoTitulo: "nome",
    chave: "idExterno",
    situacaoDe: (registro) => (registro.erro ? "falhou" : registro.bloqueado ? "bloqueado" : registro.sobConsultaOriginal ? "jaEra" : "liberado"),
  });
}
