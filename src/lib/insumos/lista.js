import { randomUUID } from "node:crypto";

import { ajustarEstoqueNaTransacao } from "@/lib/ajusteRapido";
import { urlDe } from "@/lib/arquivos";
import { aCaminhoDosProdutos } from "@/lib/compras/banco";
import { prisma } from "@/lib/db";
import { ROTULO_CURTO_DO_TIPO, restoDoRibbon } from "@/lib/insumos/regras";

/**
 * A lista de Estoque > Insumos (spec 2026-12-03-insumos-design.md, secao 6) e o "Troquei o ribbon". Sem conferencia de
 * acesso: quem chama (a pagina e as acoes de src/app/estoque/insumos) confere.
 */

export const COLUNAS_DOS_INSUMOS = ["nome", "codigo", "tipo", "estoque", "minimo"];

const ORIGEM_DA_TROCA = "troca-do-ribbon";

const porNome = (a, b) => a.nome.localeCompare(b.nome, "pt-BR", { numeric: true, sensitivity: "base" }) || a.sku.localeCompare(b.sku);

const CHAVES = {
  nome: (linha) => linha.nome,
  codigo: (linha) => linha.sku,
  tipo: (linha) => ROTULO_CURTO_DO_TIPO[linha.tipo] ?? "",
  estoque: (linha) => linha.estoque,
  minimo: (linha) => linha.minimo,
};

function comparar(x, y) {
  if (typeof x === "number" && typeof y === "number") return x - y;
  return String(x).localeCompare(String(y), "pt-BR", { numeric: true, sensitivity: "base" });
}

// So endereco de site vira link na tela: o campo e texto livre do cadastro.
const linkSeguro = (link) => (/^https?:\/\//i.test(String(link ?? "").trim()) ? String(link).trim() : null);

/**
 * Ordena e pagina em memoria, de proposito: sao dezenas de insumos, e o "a caminho" (que decide o ponto vermelho e a
 * ordem padrao) nao existe como coluna para o banco ordenar. O inativo continua na lista (e por ela que se acha para
 * reativar: a lista de Produtos nao mostra insumo), mas nunca conta como "abaixo do minimo".
 *
 * @returns {Promise<{ linhas: Array<{ id: string, sku: string, nome: string, foto: string|null, tipo: string, ativo: boolean, estoque: number, minimo: number|null, aCaminho: number, abaixo: boolean, resto: number|null, link: string|null, trocaEm: Date|null }>, total: number, pagina: number, totalPaginas: number }>}
 */
export async function listarInsumos({ busca = "", ordenar = null, direcao = "asc", pagina = 1, porPagina = 25 } = {}) {
  const palavras = String(busca ?? "").trim().split(/\s+/).filter(Boolean);
  const produtos = await prisma.produto.findMany({
    where: {
      insumo: true,
      AND: palavras.map((palavra) => ({
        OR: [{ sku: { contains: palavra, mode: "insensitive" } }, { tituloBase: { contains: palavra, mode: "insensitive" } }],
      })),
    },
    select: {
      id: true, sku: true, tituloBase: true, ativo: true, estoque: true, estoqueMinimo: true,
      insumoTipo: true, insumoRendimento: true, insumoUsado: true,
      arquivos: { where: { tipo: "IMAGEM", papel: "FOTO" }, orderBy: { ordem: "asc" }, take: 1, select: { arquivo: true } },
      fornecedores: { where: { padrao: true }, take: 1, select: { link: true } },
    },
  });
  const ids = produtos.map((produto) => produto.id);
  const ribbons = produtos.filter((produto) => produto.insumoTipo === "RIBBON").map((produto) => produto.id);
  const [caminhos, trocas] = await Promise.all([aCaminhoDosProdutos(ids), ultimasTrocas(ribbons)]);

  const linhas = produtos.map((produto) => {
    const aCaminho = caminhos.get(produto.id) ?? 0;
    const minimo = produto.estoqueMinimo ?? null;
    const troca = trocas.get(produto.id);
    return {
      id: produto.id,
      sku: produto.sku,
      nome: produto.tituloBase,
      foto: produto.arquivos[0] ? urlDe(produto.sku, "IMAGEM", produto.arquivos[0].arquivo) : null,
      tipo: produto.insumoTipo,
      ativo: produto.ativo,
      estoque: produto.estoque,
      minimo,
      aCaminho,
      abaixo: produto.ativo && minimo !== null && produto.estoque + aCaminho < minimo,
      resto: produto.insumoTipo === "RIBBON" ? restoDoRibbon({ usado: produto.insumoUsado, rendimento: produto.insumoRendimento }) : null,
      link: linkSeguro(produto.fornecedores[0]?.link),
      // A troca que o Desfazer ainda alcanca (a ultima, se nao foi desfeita).
      trocaEm: troca && !troca.devolvidoEm ? troca.criadoEm : null,
    };
  });

  const chave = CHAVES[ordenar];
  if (chave) {
    const sentido = direcao === "desc" ? -1 : 1;
    linhas.sort((a, b) => {
      const [x, y] = [chave(a), chave(b)];
      // Sem minimo vai para o fim nas duas direcoes: nao e "menor que todos", so nao foi informado.
      if (x === null || y === null) return x === y ? porNome(a, b) : x === null ? 1 : -1;
      return comparar(x, y) * sentido || porNome(a, b);
    });
  } else {
    // O operador ve primeiro o que esta acabando.
    linhas.sort((a, b) => Number(b.abaixo) - Number(a.abaixo) || porNome(a, b));
  }

  const total = linhas.length;
  const tamanho = Math.max(1, Number(porPagina) || 25);
  const totalPaginas = Math.max(1, Math.ceil(total / tamanho));
  const atual = Math.min(Math.max(1, Number.parseInt(pagina, 10) || 1), totalPaginas);
  return { linhas: linhas.slice((atual - 1) * tamanho, atual * tamanho), total, pagina: atual, totalPaginas };
}

/** Quantos insumos estao abaixo do minimo (o detalhe do cartao do bloco Estoque). */
export async function contarInsumosAbaixoDoMinimo({ busca = "" } = {}) {
  const { linhas } = await listarInsumos({ busca, porPagina: Number.MAX_SAFE_INTEGER });
  return linhas.filter((linha) => linha.abaixo).length;
}

/** A ultima troca de cada ribbon (desfeita ou nao). */
async function ultimasTrocas(ids) {
  const resultado = new Map();
  if (ids.length === 0) return resultado;
  const trocas = await prisma.consumoDeInsumo.findMany({
    where: { produtoId: { in: ids }, origem: ORIGEM_DA_TROCA },
    orderBy: { criadoEm: "desc" },
    select: { produtoId: true, criadoEm: true, devolvidoEm: true },
  });
  for (const troca of trocas) if (!resultado.has(troca.produtoId)) resultado.set(troca.produtoId, troca);
  return resultado;
}

const texto = (erro) => (erro instanceof Error ? erro.message : String(erro));

/**
 * "Troquei o ribbon": o rolo acabou antes ou depois da conta do Rise. Desconta 1 rolo (0 quando o estoque ja e 0: nunca
 * fica negativo) e zera o contador do rolo atual. Guarda o contador de antes para o Desfazer.
 *
 * @returns {Promise<{ ok: true, trocaId: string } | { ok: false, erro: string }>}
 */
export async function trocarRibbon(produtoId, login) {
  try {
    return await prisma.$transaction(async (tx) => {
      // A linha travada: dois cliques seguidos entram um depois do outro, cada um com o saldo que o anterior deixou.
      const linhas = await tx.$queryRaw`SELECT "sku", "estoque", "insumo", "insumoTipo"::text AS "insumoTipo", "insumoUsado" FROM "Produto" WHERE "id" = ${String(produtoId ?? "")} FOR UPDATE`;
      const produto = linhas[0];
      if (!produto || !produto.insumo || produto.insumoTipo !== "RIBBON") return { ok: false, erro: "Este produto não é um ribbon." };

      const baixado = Math.min(1, Math.max(0, produto.estoque));
      const troca = await tx.consumoDeInsumo.create({
        data: { chave: `ribbon-troca:${randomUUID()}`, produtoId, sku: produto.sku, origem: ORIGEM_DA_TROCA, pedido: 1, baixado, usadoAntes: produto.insumoUsado },
        select: { id: true },
      });
      if (baixado > 0) {
        const ajuste = await ajustarEstoqueNaTransacao(tx, produtoId, {
          tipo: "SAIDA",
          quantidade: baixado,
          motivo: "Consumo",
          observacao: `Troca do ribbon${login ? ` (${String(login).slice(0, 60)})` : ""}`,
          doSistema: true,
        });
        if (!ajuste.ok) throw new Error(ajuste.erro);
        await tx.consumoDeInsumo.update({ where: { id: troca.id }, data: { movimentoId: ajuste.movimentoId } });
      }
      await tx.produto.update({ where: { id: produtoId }, data: { insumoUsado: 0 } });
      return { ok: true, trocaId: troca.id };
    });
  } catch (erro) {
    console.error("[insumos] troca do ribbon", produtoId, erro);
    return { ok: false, erro: texto(erro) };
  }
}

/**
 * Desfaz a ULTIMA troca do ribbon, se ela ainda nao foi desfeita: devolve o rolo e o contador de antes, somado ao que a
 * impressora gastou depois da troca (sem passar do fim do rolo). Troca mais antiga nao se desfaz: o contador de antes
 * dela ja nao descreve rolo nenhum.
 *
 * @returns {Promise<{ ok: true } | { ok: false, erro: string }>}
 */
export async function desfazerTrocaDoRibbon(produtoId) {
  try {
    return await prisma.$transaction(async (tx) => {
      const linhas = await tx.$queryRaw`SELECT "insumoUsado", "insumoRendimento" FROM "Produto" WHERE "id" = ${String(produtoId ?? "")} FOR UPDATE`;
      const produto = linhas[0];
      const troca = produto
        ? await tx.consumoDeInsumo.findFirst({
            where: { produtoId, origem: ORIGEM_DA_TROCA },
            orderBy: { criadoEm: "desc" },
            select: { id: true, baixado: true, usadoAntes: true, devolvidoEm: true },
          })
        : null;
      if (!troca || troca.devolvidoEm) return { ok: false, erro: "Não há troca do ribbon para desfazer." };

      if (troca.baixado > 0) {
        const ajuste = await ajustarEstoqueNaTransacao(tx, produtoId, {
          tipo: "ENTRADA",
          quantidade: troca.baixado,
          motivo: "Devolução de consumo",
          observacao: "Troca do ribbon desfeita",
          doSistema: true,
        });
        if (!ajuste.ok) throw new Error(ajuste.erro);
      }
      const somado = (troca.usadoAntes ?? 0) + (produto.insumoUsado ?? 0);
      const teto = Number.isInteger(produto.insumoRendimento) && produto.insumoRendimento >= 1 ? produto.insumoRendimento - 1 : somado;
      await tx.produto.update({ where: { id: produtoId }, data: { insumoUsado: Math.min(somado, teto) } });
      await tx.consumoDeInsumo.update({ where: { id: troca.id }, data: { devolvidoEm: new Date() } });
      return { ok: true };
    });
  } catch (erro) {
    console.error("[insumos] desfazer troca do ribbon", produtoId, erro);
    return { ok: false, erro: texto(erro) };
  }
}
