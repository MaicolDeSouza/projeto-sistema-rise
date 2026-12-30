import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import { escaparLike } from "@/lib/texto";
import { recusa } from "@/lib/financeiro/banco";

import { sincronizarSitesDepois } from "./doSite.js";
import { validarCartao } from "./faturaRegras.js";

/**
 * Os cartoes de credito e como cada site costuma ser pago (spec 2026-12-25-contas-a-pagar-design.md, secao 5). Do cartao o Rise
 * guarda so o nome e os dias: numero e validade nunca passam por aqui.
 */

const SELECT = { id: true, nome: true, diaDoFechamento: true, diaDoVencimento: true, ativo: true, ordem: true };
const REPETIDO = "Já existe um cartão com este nome.";

/** Chave do site -> a coluna da configuracao e o nome na tela. */
export const SITES = {
  aliexpress: { coluna: "padraoAliExpress", nome: "AliExpress" },
  mercadoLivre: { coluna: "padraoMercadoLivre", nome: "Mercado Livre" },
};

export const ID_DA_CONFIG = "pagar";

export function listarCartoes({ soAtivos = false } = {}) {
  return prisma.cartaoDeCredito.findMany({ where: soAtivos ? { ativo: true } : {}, orderBy: [{ ordem: "asc" }, { nome: "asc" }], select: SELECT });
}

const comErros = (erros) => ({ ok: false, erro: Object.values(erros)[0], erros });
const numeroDoDia = (dia) => (dia === "" || dia == null ? null : Number(dia));

/** O que a criacao (sem `id`) ou a mudanca gravaria, ou a recusa; nao grava nada. */
export async function conferirCartao({ id, nome, diaDoFechamento, diaDoVencimento, ativo } = {}) {
  const atual = id ? await prisma.cartaoDeCredito.findUnique({ where: { id: String(id) }, select: SELECT }) : null;
  if (id && !atual) return recusa("Cartão não encontrado.");
  const dados = {
    nome: nome === undefined && atual ? atual.nome : String(nome ?? "").trim(),
    diaDoFechamento: diaDoFechamento === undefined && atual ? atual.diaDoFechamento : numeroDoDia(diaDoFechamento),
    diaDoVencimento: diaDoVencimento === undefined && atual ? atual.diaDoVencimento : numeroDoDia(diaDoVencimento),
    ativo: ativo === undefined ? atual?.ativo ?? true : Boolean(ativo),
  };
  const { ok, erros } = validarCartao(dados);
  if (!ok) return comErros(erros);
  const outro = await prisma.cartaoDeCredito.findFirst({ where: { nome: { equals: escaparLike(dados.nome), mode: "insensitive" }, ...(id && { id: { not: String(id) } }) }, select: { id: true } });
  if (outro) return comErros({ nome: REPETIDO });
  if (atual?.ativo && !dados.ativo) {
    const config = await prisma.configDeContasAPagar.findUnique({ where: { id: ID_DA_CONFIG } });
    const sites = Object.values(SITES).filter(({ coluna }) => config?.[coluna]?.cartaoId === atual.id);
    if (sites.length) return comErros({ ativo: `Este cartão é o padrão do ${sites.map((site) => site.nome).join(" e do ")}. Troque o padrão na aba Sites antes de desativar.` });
  }
  return { ok: true, dados, atual };
}

/** Cria (sem `id`) ou muda so o que veio. Os dias novos valem para as proximas faturas: a que ja existe fica com a data dela. */
export async function salvarCartao(pedido = {}) {
  const conferido = await conferirCartao(pedido);
  if (!conferido.ok) return conferido;
  try {
    if (conferido.atual) return { ok: true, cartao: await prisma.cartaoDeCredito.update({ where: { id: conferido.atual.id }, data: conferido.dados, select: SELECT }) };
    const { _max } = await prisma.cartaoDeCredito.aggregate({ _max: { ordem: true } });
    return { ok: true, cartao: await prisma.cartaoDeCredito.create({ data: { ...conferido.dados, ordem: (_max.ordem ?? 0) + 1 }, select: SELECT }) };
  } catch (erro) {
    if (erro?.code === "P2002") return comErros({ nome: REPETIDO });
    throw erro;
  }
}

/** O padrao de um site como se grava, ou a recusa. `null` = sem padrao: a conta da compra fica em aberto, perguntando como foi paga. */
export async function conferirPadraoDoSite(site, padrao) {
  if (!Object.hasOwn(SITES, site)) return recusa("Site desconhecido.");
  if (!padrao?.forma) return { ok: true, padrao: null };
  if (padrao.forma === "CARTAO") {
    const cartao = padrao.cartaoId && (await prisma.cartaoDeCredito.findUnique({ where: { id: String(padrao.cartaoId) }, select: { ativo: true } }));
    return cartao?.ativo ? { ok: true, padrao: { forma: "CARTAO", cartaoId: String(padrao.cartaoId), contaBancariaId: null } } : recusa("Escolha um cartão ativo.");
  }
  if (padrao.forma !== "PIX_OU_SALDO") return recusa("Escolha Cartão ou Pix ou saldo.");
  if (!padrao.contaBancariaId) return recusa("Escolha a conta bancária.");
  const banco = await prisma.contaBancaria.findUnique({ where: { id: String(padrao.contaBancariaId) }, select: { ativa: true } });
  return banco?.ativa ? { ok: true, padrao: { forma: "PIX_OU_SALDO", cartaoId: null, contaBancariaId: String(padrao.contaBancariaId) } } : recusa("Escolha uma conta bancária ativa.");
}

export async function salvarPadraoDoSite(site, padrao) {
  const conferido = await conferirPadraoDoSite(site, padrao);
  if (!conferido.ok) return conferido;
  const dados = { [SITES[site].coluna]: conferido.padrao ?? Prisma.DbNull };
  await prisma.configDeContasAPagar.upsert({ where: { id: ID_DA_CONFIG }, create: { id: ID_DA_CONFIG, ...dados }, update: dados });
  // As compras que esperavam o padrao.
  if (conferido.padrao) sincronizarSitesDepois();
  return { ok: true, config: await lerPadroesDosSites() };
}

export async function lerPadroesDosSites() {
  const config = await prisma.configDeContasAPagar.findUnique({ where: { id: ID_DA_CONFIG } });
  return { padraoAliExpress: config?.padraoAliExpress ?? null, padraoMercadoLivre: config?.padraoMercadoLivre ?? null };
}
