import { prisma } from "@/lib/db";
import { canalPorId } from "@/lib/canais";
import { TIPOS_UNICOS, nomeDoSaquinho, validarCamposDoInsumo } from "@/lib/insumos/regras";

/**
 * Insumos no cadastro de Produto (spec 2026-12-03-insumos-design.md, secao 5): o que o Salvar confere e grava quando a
 * chave Insumo muda, e as listas que a tela usa (saquinhos, caixas). Tudo recebe o `tx` do Salvar: o produto e o
 * insumo dele nascem juntos ou nao nascem.
 */

/** A frase de toda recusa de canal ou de Bling para um insumo (a Tarefa 10 a usa em cada porta). */
export const RECUSA_DO_INSUMO = "Insumo não vai para canal de venda nem para o Bling.";

/** O Salvar lanca isto DENTRO da transacao quando a conferencia recusa: desfaz o que ja gravou e leva os erros a tela. */
export class RecusaDoInsumo extends Error {
  constructor(erros) {
    super(Object.values(erros)[0] ?? "Revise os campos do insumo.");
    this.erros = erros;
  }
}

export async function ehInsumo(produtoId, tx = prisma) {
  if (!produtoId) return false;
  const produto = await tx.produto.findUnique({ where: { id: produtoId }, select: { insumo: true } });
  return Boolean(produto?.insumo);
}

const lista = (itens) => [...new Set(itens)].join(", ");

/**
 * O que impede um produto de virar insumo, em frases para a tela (vazio = pode). Insumo nao e mercadoria: quem ja e
 * peca de kit, tem anuncio ou esta no Bling continuaria sendo vendido com o estoque fora do ERP.
 *
 * @returns {Promise<string[]>}
 */
export async function impedimentosDoInsumo(produtoId, tx = prisma) {
  if (!produtoId) return [];
  const frases = [];

  const kits = await tx.produtoComponente.findMany({ where: { componenteId: produtoId }, select: { kit: { select: { sku: true } } } });
  if (kits.length > 0) frases.push(`É peça ${kits.length === 1 ? "do kit" : "dos kits"} ${lista(kits.map((item) => item.kit.sku))}.`);

  const proprias = await tx.pecaPropriaDoProduto.findMany({ where: { componenteId: produtoId }, select: { produto: { select: { sku: true } } } });
  if (proprias.length > 0) frases.push(`Está na lista personalizada de ${lista(proprias.map((item) => item.produto.sku))}.`);

  const anuncios = await tx.anuncio.findMany({ where: { produtoId }, select: { canal: true } });
  const canais = [...new Set(anuncios.map((anuncio) => anuncio.canal))].filter((canal) => canal !== "BLING");
  for (const canal of canais) {
    const nome = canalPorId(canal)?.nome ?? canal;
    // "na Loja Integrada", "no Mercado Livre": o artigo acompanha o nome do canal.
    frases.push(`Tem anúncio ${/^(loja|shopee)/i.test(nome) ? "na" : "no"} ${nome}.`);
  }

  const produto = await tx.produto.findUnique({ where: { id: produtoId }, select: { blingId: true } });
  if (produto?.blingId || anuncios.some((anuncio) => anuncio.canal === "BLING")) frases.push("Está vinculado ao Bling.");

  return frases;
}

const produtos = (quantos) => `${quantos} ${quantos === 1 ? "produto" : "produtos"}`;

/**
 * A conferencia do Salvar. `dados` traz o que o formulario mandou (`insumo`, `insumoTipo`, as medidas, o rendimento, o
 * `saquinhoId`) e o que o Salvar ja decidiu (`tipo`, `pecasProprias`, `servico`, `ativo`); o que nao vier e lido do
 * produto gravado. `saquinhoId` ausente (`undefined`) quer dizer "nao mexer", nunca "limpar".
 *
 * @returns {Promise<{ ok: true, gravar: object, caixaDeEnvioId: string | null, ligou: boolean } | { ok: false, erros: Record<string, string> }>}
 */
export async function conferirInsumoNoSalvar(tx, { produtoId = null, dados = {}, caixaDeEnvioId = null } = {}) {
  const atual = produtoId
    ? await tx.produto.findUnique({
        where: { id: produtoId },
        select: { insumo: true, insumoTipo: true, insumoDesde: true, tipo: true, pecasProprias: true, servico: true, ativo: true },
      })
    : null;

  const validado = validarCamposDoInsumo({
    ...dados,
    tipo: dados.tipo ?? atual?.tipo ?? "SIMPLES",
    pecasProprias: dados.pecasProprias ?? atual?.pecasProprias ?? false,
    servico: dados.servico ?? atual?.servico ?? false,
  });
  if (!validado.ok) return { ok: false, erros: validado.erros };

  const campos = validado.dados;
  const erros = {};
  const noSaquinho = produtoId ? await tx.produto.count({ where: { saquinhoId: produtoId } }) : 0;

  if (campos.insumo) {
    const impedimentos = await impedimentosDoInsumo(produtoId, tx);
    if (impedimentos.length > 0) erros.insumo = impedimentos.join(" ");

    // Tipo unico: a baixa automatica precisa saber de QUAL produto descontar sem perguntar. Inativo nao disputa.
    const ativo = dados.ativo ?? atual?.ativo ?? true;
    if (ativo && TIPOS_UNICOS.includes(campos.insumoTipo)) {
      const outro = await tx.produto.findFirst({
        where: { insumo: true, insumoTipo: campos.insumoTipo, ativo: true, ...(produtoId ? { NOT: { id: produtoId } } : {}) },
        select: { sku: true, tituloBase: true },
      });
      if (outro) erros.insumoTipo = `Já existe um insumo deste tipo: ${outro.tituloBase} (${outro.sku}).`;
    }

    if (campos.insumoTipo === "CAIXA_DE_ENVIO") {
      const caixa = caixaDeEnvioId
        ? await tx.caixaDeEnvio.findUnique({ where: { id: caixaDeEnvioId }, select: { insumoId: true, insumo: { select: { sku: true, tituloBase: true } } } })
        : null;
      if (!caixaDeEnvioId) erros.caixaDeEnvioId = "Escolha a caixa de envio.";
      else if (!caixa) erros.caixaDeEnvioId = "Caixa não encontrada. Recarregue a página.";
      else if (caixa.insumoId && caixa.insumoId !== produtoId) {
        erros.caixaDeEnvioId = `Esta caixa já tem insumo: ${caixa.insumo.tituloBase} (${caixa.insumo.sku}).`;
      }
    }

    // O campo Saquinho dos produtos so lista saquinho: o que esta em uso nao vira outro tipo por baixo deles.
    if (atual?.insumoTipo === "SAQUINHO_ZIP" && campos.insumoTipo !== "SAQUINHO_ZIP" && noSaquinho > 0) {
      erros.insumoTipo = `Este insumo está ligado ao campo Saquinho de ${produtos(noSaquinho)}. Solte o vínculo antes.`;
    }
  } else if (atual?.insumo) {
    const caixa = await tx.caixaDeEnvio.findFirst({ where: { insumoId: produtoId }, select: { nome: true } });
    const ligado = [caixa ? `à caixa ${caixa.nome}` : null, noSaquinho > 0 ? `ao campo Saquinho de ${produtos(noSaquinho)}` : null].filter(Boolean);
    if (ligado.length > 0) erros.insumo = `Este insumo está ligado ${ligado.join(" e ")}. Solte o vínculo antes.`;
  }

  const gravar = { ...campos };
  // A data em que o tipo foi definido: a venda de antes dela nao desconta etiqueta de envio (regras.js).
  const mesmoTipo = Boolean(atual?.insumo && atual.insumoTipo === campos.insumoTipo && atual.insumoDesde);
  if (!campos.insumo) gravar.insumoDesde = null;
  else if (!mesmoTipo) gravar.insumoDesde = new Date();
  // O contador do rolo so vale enquanto o insumo e ribbon; quem vira ribbon comeca um rolo novo.
  if (!(campos.insumoTipo === "RIBBON" && atual?.insumoTipo === "RIBBON")) gravar.insumoUsado = 0;

  // Insumo nao tem pagina na loja: e pelo endereco dela que o chat da loja e o QR da etiqueta enxergam um produto.
  if (campos.insumo) gravar.urlLojaIntegrada = null;
  if (campos.insumo) gravar.saquinhoId = null;
  else if (dados.saquinhoId !== undefined) {
    const id = String(dados.saquinhoId ?? "").trim() || null;
    if (id) {
      // O proprio produto nao serve: ao desligar a chave de um saquinho ele ainda consta como insumo no banco.
      const saquinho = id === produtoId ? null : await tx.produto.findFirst({ where: { id, insumo: true, insumoTipo: "SAQUINHO_ZIP" }, select: { id: true } });
      if (!saquinho) erros.saquinhoId = "Saquinho não encontrado.";
    }
    gravar.saquinhoId = id;
  }

  if (Object.keys(erros).length > 0) return { ok: false, erros };
  return {
    ok: true,
    gravar,
    caixaDeEnvioId: campos.insumoTipo === "CAIXA_DE_ENVIO" ? caixaDeEnvioId : null,
    ligou: campos.insumo && !atual?.insumo,
  };
}

/** Grava o que `conferirInsumoNoSalvar` aprovou, na mesma transacao do Salvar. */
export async function aplicarInsumoNoSalvar(tx, produtoId, conferido) {
  await tx.produto.update({ where: { id: produtoId }, data: conferido.gravar });
  await ligarCaixaAoInsumo(tx, produtoId, conferido.caixaDeEnvioId);
  if (conferido.ligou) await marcarMovimentosComoTratados(tx, produtoId);
}

/** A caixa do insumo (uma por insumo): solta a anterior e liga a escolhida. `null` so solta. */
export async function ligarCaixaAoInsumo(tx, produtoId, caixaDeEnvioId) {
  await tx.caixaDeEnvio.updateMany({
    where: { insumoId: produtoId, ...(caixaDeEnvioId ? { NOT: { id: caixaDeEnvioId } } : {}) },
    data: { insumoId: null },
  });
  if (caixaDeEnvioId) await tx.caixaDeEnvio.update({ where: { id: caixaDeEnvioId }, data: { insumoId: produtoId } });
}

/**
 * Ao ligar a chave: os ajustes de estoque que ainda esperavam o Bling deixam de esperar. Insumo so existe no Rise, e
 * sem isto o "Sincronizar estoque" tentaria lancar no ERP o saldo de um produto que nao esta la.
 */
export async function marcarMovimentosComoTratados(tx, produtoId) {
  await tx.movimentoEstoque.updateMany({ where: { produtoId, enviadoAoBlingEm: null }, data: { enviadoAoBlingEm: new Date() } });
}

/** Os saquinhos para o campo Saquinho do produto e para a janela de etiquetas: "N2 6×9", do menor para o maior. */
export async function saquinhosParaEscolha() {
  const saquinhos = await prisma.produto.findMany({
    where: { insumo: true, insumoTipo: "SAQUINHO_ZIP", ativo: true },
    orderBy: [{ insumoLarguraCm: "asc" }, { insumoAlturaCm: "asc" }, { sku: "asc" }],
    select: { id: true, sku: true, insumoLarguraCm: true, insumoAlturaCm: true },
  });
  return saquinhos.map((saquinho) => ({ id: saquinho.id, nome: nomeDoSaquinho(saquinho) }));
}

/** As caixas de envio para o campo Caixa do insumo; `ocupada` = ja e de outro insumo. */
export async function caixasParaEscolha(produtoId = null) {
  const caixas = await prisma.caixaDeEnvio.findMany({ where: { ativo: true }, orderBy: { nome: "asc" }, select: { id: true, nome: true, insumoId: true } });
  return caixas.map((caixa) => ({ id: caixa.id, nome: caixa.nome, ocupada: Boolean(caixa.insumoId && caixa.insumoId !== produtoId) }));
}
