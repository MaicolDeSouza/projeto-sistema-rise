import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";

import { hojeEmSaoPaulo } from "../../propostas/regras.js";
import { colunaDate } from "../banco.js";
import { centavos, diaDe } from "../regras.js";
import { erroDaCategoria } from "./banco.js";
import { porNaFatura, refazerFatura, tirarDaFatura, travarCartao } from "./fatura.js";
import { SITUACOES_DO_MODELO, mesesDoModelo, validarModelo, vencimentoDoModelo } from "./modelosRegras.js";

/**
 * As contas fixas no banco (spec 2026-12-25-contas-a-pagar-design.md, secao 6.4): o modelo e as contas que ele cria, tres
 * meses por vez. Travas: modelo, cartoes, contas.
 */

const recusa = (erro) => ({ ok: false, erro });
const texto = (valor) => String(valor ?? "").trim() || null;
const NOMES = { fornecedor: { select: { nome: true } }, categoria: { select: { nome: true } }, cartao: { select: { nome: true } } };

// So a que ninguem pagou, nem em parte, nem pela fatura.
const AINDA_NAO_PAGA = { status: { in: ["ABERTA", "NA_FATURA"] }, pagamentos: { none: { desfeitoEm: null } } };
const FUTURAS = (hoje) => ({ ...AINDA_NAO_PAGA, vencimento: { gt: colunaDate(hoje) } });

const lerCorte = async (db) => diaDe((await db.configDeContasAPagar.findUnique({ where: { id: "pagar" } }))?.desde);

const paraTela = ({ id, nome, fornecedorId, nomeDoCredor, categoriaId, categoria, dia, valor, valorFixo, forma, cartaoId, cartao, status }, contasFuturas) => ({
  id, nome, fornecedorId, nomeDoCredor, categoriaId, categoria: categoria.nome, dia, valor: Number(valor), valorFixo, forma, cartaoId, cartao: cartao?.nome ?? null, status, contasFuturas,
});

export const contasQueSairiam = (modeloId, { hoje = hojeEmSaoPaulo() } = {}) => prisma.contaAPagar.count({ where: { modeloId, ...FUTURAS(hoje) } });

export async function lerModelo(id, { hoje = hojeEmSaoPaulo() } = {}) {
  const modelo = await prisma.modeloDeContaMensal.findUnique({ where: { id: String(id ?? "") }, include: NOMES });
  return modelo && paraTela(modelo, await contasQueSairiam(modelo.id, { hoje }));
}

export async function listarModelos({ hoje = hojeEmSaoPaulo() } = {}) {
  const modelos = await prisma.modeloDeContaMensal.findMany({ orderBy: [{ status: "asc" }, { nome: "asc" }], include: NOMES });
  const contagens = await prisma.contaAPagar.groupBy({ by: ["modeloId"], where: { modeloId: { not: null }, ...FUTURAS(hoje) }, _count: { _all: true } });
  const porModelo = new Map(contagens.map(({ modeloId, _count }) => [modeloId, _count._all]));
  return modelos.map((modelo) => paraTela(modelo, porModelo.get(modelo.id) ?? 0));
}

const doModelo = (modelo, mes) => {
  const vencimento = colunaDate(vencimentoDoModelo(mes, modelo.dia));
  return {
    fornecedorId: modelo.fornecedorId,
    nomeDoCredor: modelo.nomeDoCredor,
    categoriaId: modelo.categoriaId,
    descricao: modelo.nome,
    valor: modelo.valor,
    valorAConfirmar: !modelo.valorFixo,
    vencimento,
    vencimentoOriginal: vencimento,
    forma: modelo.cartaoId ? "Cartão" : modelo.forma,
  };
};

async function exigirNaFatura(tx, contaId, cartaoId, vencimento, agora, anterior = null) {
  const resultado = await porNaFatura(tx, contaId, { cartaoId, dia: diaDe(vencimento), diaAnterior: anterior && diaDe(anterior), agora });
  // O erro desfaz a transacao: uma conta de cartao fora da fatura seria paga duas vezes.
  if (!resultado.ok) throw new Error(resultado.erro);
  return resultado;
}

async function criarConta(tx, modelo, mes, agora) {
  const dados = doModelo(modelo, mes);
  const { id } = await tx.contaAPagar.create({ data: { ...dados, origem: "MODELO", modeloId: modelo.id, mesDoModelo: mes, criadoPor: modelo.criadoPor } });
  if (modelo.cartaoId) await exigirNaFatura(tx, id, modelo.cartaoId, dados.vencimento, agora);
}

/** Leva a conta para o que o modelo diz agora. `voltou` = estava cancelada pela pausa. */
async function acertarConta(tx, conta, modelo, agora, { voltou = false } = {}) {
  const dados = doModelo(modelo, conta.mesDoModelo);
  await tx.contaAPagar.update({ where: { id: conta.id }, data: dados });
  if (!modelo.cartaoId) {
    if (conta.faturaId) await tirarDaFatura(tx, conta.id, { agora });
    if (conta.cartaoId) await tx.contaAPagar.update({ where: { id: conta.id }, data: { cartaoId: null, mesDaFatura: null } });
    return;
  }
  // Fora da fatura e com o mesmo cartao: foi o dono quem tirou.
  if (!voltou && !conta.faturaId && conta.cartaoId === modelo.cartaoId) return;
  const { faturaId } = await exigirNaFatura(tx, conta.id, modelo.cartaoId, dados.vencimento, agora, conta.vencimento);
  // Na mesma fatura o `porNaFatura` nao escreve nada, e o valor pode ter mudado.
  if (faturaId === conta.faturaId) await refazerFatura(tx, faturaId, { agora });
}

/** Cria as contas dos proximos meses que faltam. A que o dono cancelou naquele mes nao renasce. Devolve quantas criou. */
export async function garantirContasDoModelo(tx, modelo, { hoje, desde, agora = new Date() }) {
  if (!desde) return 0;
  const meses = mesesDoModelo(hoje).filter((mes) => vencimentoDoModelo(mes, modelo.dia) >= desde);
  const existentes = await tx.contaAPagar.findMany({ where: { modeloId: modelo.id, mesDoModelo: { in: meses }, OR: [{ status: { not: "CANCELADA" } }, { canceladaAMao: true }] }, select: { mesDoModelo: true } });
  const jaTem = new Set(existentes.map(({ mesDoModelo }) => mesDoModelo));
  const faltam = meses.filter((mes) => !jaTem.has(mes));
  for (const mes of faltam) await criarConta(tx, modelo, mes, agora);
  return faltam.length;
}

async function travar(tx, id, cartaoNovo = null) {
  await tx.$queryRaw`SELECT "id" FROM "ModeloDeContaMensal" WHERE "id" = ${id} FOR UPDATE`;
  const modelo = await tx.modeloDeContaMensal.findUnique({ where: { id } });
  if (!modelo) return null;
  const contas = await tx.contaAPagar.findMany({ where: { modeloId: id, cartaoId: { not: null } }, distinct: ["cartaoId"], select: { cartaoId: true } });
  // Sempre na mesma ordem: dois modelos com os mesmos dois cartoes nao se esperam para sempre.
  const cartoes = new Set([...contas.map(({ cartaoId }) => cartaoId), modelo.cartaoId, cartaoNovo].filter(Boolean));
  for (const cartaoId of [...cartoes].sort()) await travarCartao(tx, cartaoId);
  await tx.$queryRaw`SELECT "id" FROM "ContaAPagar" WHERE "modeloId" = ${id} ORDER BY "id" FOR UPDATE`;
  return modelo;
}

/** O que a criacao (sem `id`) ou a mudanca gravaria, ou a recusa; nao grava nada. Na mudanca, so o que veio troca. */
export async function conferirModelo({ id, ...pedido } = {}) {
  const comErros = (erros) => ({ ok: false, erro: Object.values(erros)[0], erros });
  const atual = id ? await prisma.modeloDeContaMensal.findUnique({ where: { id: String(id) } }) : null;
  if (id && !atual) return recusa("Conta fixa não encontrada.");
  const veio = Object.fromEntries(Object.entries(pedido).filter(([, valor]) => valor !== undefined));
  const dados = { valorFixo: true, ...(atual && { ...atual, valor: Number(atual.valor) }), ...veio };
  const { ok, erros } = validarModelo(dados);
  if (!ok) return comErros(erros);

  // O que ja estava no modelo continua valendo, mesmo desativado depois.
  if (dados.categoriaId !== atual?.categoriaId) {
    const naCategoria = await erroDaCategoria(dados.categoriaId);
    if (naCategoria) return comErros({ categoria: naCategoria });
  }
  const fornecedor = dados.fornecedorId ? await prisma.fornecedor.findUnique({ where: { id: dados.fornecedorId }, select: { id: true, nome: true } }) : null;
  if (dados.fornecedorId && !fornecedor) return comErros({ credor: "Fornecedor não encontrado." });
  const cartao = dados.cartaoId ? await prisma.cartaoDeCredito.findUnique({ where: { id: dados.cartaoId } }) : null;
  if (dados.cartaoId && !cartao) return comErros({ cartao: "Cartão não encontrado." });
  if (cartao && !cartao.ativo && cartao.id !== atual?.cartaoId) return comErros({ cartao: `O cartão ${cartao.nome} está desativado.` });

  return {
    ok: true,
    atual,
    dados: {
      nome: texto(dados.nome),
      fornecedorId: fornecedor?.id ?? null,
      nomeDoCredor: fornecedor?.nome ?? texto(dados.nomeDoCredor),
      categoriaId: dados.categoriaId,
      dia: Number(dados.dia),
      valor: centavos(dados.valor) / 100,
      valorFixo: Boolean(dados.valorFixo),
      forma: cartao ? "Cartão" : texto(dados.forma),
      cartaoId: cartao?.id ?? null,
    },
  };
}

/** Cria (sem `id`) ou muda o modelo, e leva a mudanca as contas deste mes em diante que ninguem pagou nem editou. */
export async function salvarModelo(pedido, quem, { hoje = hojeEmSaoPaulo(), agora = new Date() } = {}) {
  const conferido = await conferirModelo(pedido);
  if (!conferido.ok) return conferido;
  const { dados, atual } = conferido;
  const resultado = await prisma.$transaction(async (tx) => {
    if (atual && !(await travar(tx, atual.id, dados.cartaoId))) return null;
    const modelo = atual ? await tx.modeloDeContaMensal.update({ where: { id: atual.id }, data: dados }) : await tx.modeloDeContaMensal.create({ data: { ...dados, criadoPor: quem } });
    const abertas = atual ? await tx.contaAPagar.findMany({ where: { modeloId: modelo.id, ...AINDA_NAO_PAGA, editadaAMao: false, mesDoModelo: { gte: hoje.slice(0, 7) } } }) : [];
    for (const conta of abertas) await acertarConta(tx, conta, modelo, agora);
    const criadas = modelo.status === "ATIVO" ? await garantirContasDoModelo(tx, modelo, { hoje, desde: await lerCorte(tx), agora }) : 0;
    return { id: modelo.id, criadas, mudadas: abertas.length };
  });
  if (!resultado) return recusa("Conta fixa não encontrada.");
  const { id, criadas, mudadas } = resultado;
  return { ok: true, modelo: await lerModelo(id, { hoje }), criadas, mudadas };
}

async function cancelarFuturas(tx, modelo, hoje, agora) {
  const motivoDoCancelamento = modelo.status === "PAUSADO" ? "Conta fixa pausada." : "Conta fixa encerrada.";
  const contas = await tx.contaAPagar.findMany({ where: { modeloId: modelo.id, ...FUTURAS(hoje) } });
  for (const { id, faturaId } of contas) {
    if (faturaId) await tirarDaFatura(tx, id, { cancelar: true, agora });
    await tx.contaAPagar.update({ where: { id }, data: { status: "CANCELADA", aviso: Prisma.DbNull, motivoDoCancelamento } });
  }
  return contas.length;
}

/** As contas que a pausa cancelou voltam elas mesmas: a editada a mao e os anexos nao se perdem. */
async function trazerDeVolta(tx, modelo, hoje, agora) {
  const contas = await tx.contaAPagar.findMany({ where: { modeloId: modelo.id, status: "CANCELADA", canceladaAMao: false, vencimento: { gt: colunaDate(hoje) } }, orderBy: { numero: "desc" } });
  const vivas = await tx.contaAPagar.findMany({ where: { modeloId: modelo.id, status: { not: "CANCELADA" } }, select: { mesDoModelo: true } });
  const jaTem = new Set(vivas.map(({ mesDoModelo }) => mesDoModelo));
  let voltaram = 0;
  for (const conta of contas) {
    if (jaTem.has(conta.mesDoModelo)) continue;
    jaTem.add(conta.mesDoModelo);
    voltaram += 1;
    await tx.contaAPagar.update({ where: { id: conta.id }, data: { status: "ABERTA", motivoDoCancelamento: null } });
    if (!conta.editadaAMao) await acertarConta(tx, conta, modelo, agora, { voltou: true });
    else if (conta.cartaoId) await exigirNaFatura(tx, conta.id, conta.cartaoId, conta.vencimento, agora);
  }
  return voltaram;
}

/** Pausar e encerrar cancelam as contas futuras; ativar de novo e o desfazer dos dois. */
export async function mudarSituacaoDoModelo(id, situacao, quem, { hoje = hojeEmSaoPaulo(), agora = new Date() } = {}) {
  if (!Object.hasOwn(SITUACOES_DO_MODELO, situacao)) return recusa("Situação desconhecida.");
  const resultado = await prisma.$transaction(async (tx) => {
    const antes = await travar(tx, String(id ?? ""));
    if (!antes) return recusa("Conta fixa não encontrada.");
    if (antes.status === situacao) return { ok: true, canceladas: 0, criadas: 0 };
    const modelo = await tx.modeloDeContaMensal.update({ where: { id: antes.id }, data: { status: situacao } });
    if (situacao !== "ATIVO") return { ok: true, canceladas: await cancelarFuturas(tx, modelo, hoje, agora), criadas: 0 };
    const voltaram = await trazerDeVolta(tx, modelo, hoje, agora);
    return { ok: true, canceladas: 0, criadas: voltaram + (await garantirContasDoModelo(tx, modelo, { hoje, desde: await lerCorte(tx), agora })) };
  });
  return resultado.ok ? { ...resultado, modelo: await lerModelo(id, { hoje }) } : resultado;
}

/** A rotina diaria do worker. Um modelo com problema nao para os outros, e nada daqui derruba o worker. */
export async function rodarContasFixas({ hoje = hojeEmSaoPaulo() } = {}) {
  let criadas = 0;
  let falhas = 0;
  try {
    const desde = await lerCorte(prisma);
    const modelos = desde ? await prisma.modeloDeContaMensal.findMany({ where: { status: "ATIVO" }, orderBy: { criadoEm: "asc" }, select: { id: true, nome: true } }) : [];
    for (const { id, nome } of modelos) {
      try {
        criadas += await prisma.$transaction(async (tx) => {
          const modelo = await travar(tx, id);
          // Pausado entre a lista e a trava.
          return modelo?.status === "ATIVO" ? garantirContasDoModelo(tx, modelo, { hoje, desde }) : 0;
        });
      } catch (erro) {
        falhas += 1;
        console.error(`[financeiro] conta fixa ${nome}:`, erro?.message ?? erro);
      }
    }
  } catch (erro) {
    falhas += 1;
    console.error("[financeiro] contas fixas:", erro?.message ?? erro);
  }
  return { ok: true, criadas, falhas };
}
