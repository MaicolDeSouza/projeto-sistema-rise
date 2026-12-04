import { prisma } from "@/lib/db";
import { iconeBlingDoProduto, INCLUDE_DO_ICONE_BLING } from "@/lib/blingSync/estado";
import { RECUSA_DO_INSUMO } from "@/lib/insumos/cadastro";
import { ErroDeFerramenta } from "@/lib/riseAi/ferramentas/erro";

/**
 * A situacao de um produto para a proposta de anuncio (spec 2026-10-23, secao 6.1): o que falta e qual e o proximo passo.
 * A inteligencia do "proximo passo" mora AQUI, e nao na LLM: trocar de assistente tem que dar o mesmo resultado (a mesma
 * regra do roteiro unico da proposta de produto). LI antes do ML e so a ordem preferida; o "pule a LI" e pedido do dono
 * na conversa, e a gravacao do ML nao exige a LI.
 *
 * A proposta da Loja Integrada NAO existe mais (25/10/2026): categorias e SEO da loja viram a proposta do PRODUTO. O passo
 * da LI e do dono: o "Cadastrar na LI" (cria pausado, liga no Bling, grava o estoque e ativa).
 */

const MOTIVOS = {
  "proposta-do-produto": "O produto ainda não foi Conferido no Rise: o próximo passo é a proposta de cadastro do produto (com as categorias e o SEO da Loja Integrada).",
  "conferir-no-rise": "A proposta de cadastro do produto está pronta e espera o dono aplicar e marcar Conferido no Rise.",
  "sincronizar-bling": "O produto não está igual no Bling (ícone do Bling sem sincronizar ou com \"!\"): sincronize com o Bling antes, pelo ícone B da lista de Produtos ou pela ferramenta sincronizarComBling (ela escreve no Bling: só quando a pessoa pedir).",
  "cadastrar-li": "Rise e Bling estão em dia: o produto vai para a Loja Integrada pelo ícone LI da lista de Produtos ou pela ferramenta sincronizarComLojaIntegrada (cria pausado, liga no Bling, grava o estoque e ativa; ela escreve na loja: só quando a pessoa pedir). Se a pessoa pedir para pular a LI, siga para o Mercado Livre.",
  "revisar-ml": "A proposta do Mercado Livre está pronta e espera o dono revisar e publicar no editor do ML.",
  "proposta-ml": "A Loja Integrada está sincronizada: o próximo passo é a proposta do anúncio do Mercado Livre (Clássico).",
  pronto: "O produto já tem anúncio na Loja Integrada e no Mercado Livre: nada a propor.",
};

/**
 * Pura. A ordem e a da spec: Rise, Bling, LI, ML.
 *
 * @param {{ rise: { conferido: boolean, propostaPendente: boolean }, bling: { verde: boolean },
 *   li: { anuncio: "nenhum"|"rascunho"|"sincronizado" },
 *   ml: { anuncios: { status: string }[], propostaPendente: boolean } }} situacao
 * @returns {{ passo: string, motivo: string }}
 */
export function proximoPasso(situacao) {
  const passo = (() => {
    if (!situacao?.rise?.conferido) return situacao?.rise?.propostaPendente ? "conferir-no-rise" : "proposta-do-produto";
    if (!situacao?.bling?.verde) return "sincronizar-bling";
    if (situacao?.li?.anuncio !== "sincronizado") return "cadastrar-li";
    if (situacao?.ml?.propostaPendente) return "revisar-ml";
    if (!(situacao?.ml?.anuncios ?? []).some((anuncio) => anuncio.status === "PUBLICADO")) return "proposta-ml";
    return "pronto";
  })();
  return { passo, motivo: MOTIVOS[passo] };
}

/** O Bling verde: ja sincronizado e sem o "!" (o mesmo icone da lista de Produtos). */
export function blingVerde(produto) {
  const icone = iconeBlingDoProduto(produto);
  return { sincronizado: icone.cor === "verde", diferente: icone.motivos ?? [], verde: icone.cor === "verde" && !icone.divergente };
}

/** Recusa o que nao pode virar proposta de anuncio, ANTES de ler o canal ou gravar: Conferido e o Bling verde (LI e ML). */
export async function exigirProdutoPronto(sku) {
  const produto = await prisma.produto.findUnique({ where: { sku }, include: INCLUDE_DO_ICONE_BLING });
  if (!produto) throw new ErroDeFerramenta(`Produto ${sku} não encontrado.`);
  // Insumo nao e mercadoria: recusa antes das outras, que mandariam "conferir" ou "sincronizar o Bling" o que nunca vai la.
  if (produto.insumo) throw new ErroDeFerramenta(RECUSA_DO_INSUMO);
  if (!produto.conferido) throw new ErroDeFerramenta(`O produto ${sku} ainda não está Conferido no Rise: a proposta de anúncio vem depois.`);
  if (!blingVerde(produto).verde) {
    throw new ErroDeFerramenta(`O produto ${sku} não está igual no Bling (sincronize com o Bling antes; o ícone precisa estar verde e sem "!").`);
  }
  return produto;
}

/** `null` quando o SKU nao existe. Le so o banco do Rise (nenhum canal). */
export async function lerSituacaoDoProduto(sku) {
  const produto = await prisma.produto.findUnique({
    where: { sku },
    include: {
      ...INCLUDE_DO_ICONE_BLING,
      proposta: { select: { id: true } },
      anuncios: {
        where: { canal: { in: ["LOJA_INTEGRADA", "MERCADO_LIVRE"] } },
        select: { id: true, canal: true, status: true, idExterno: true, sincronizadoEm: true, dados: true },
      },
    },
  });
  if (!produto) return null;
  // O insumo nao tem caminho de anuncio: quem chama (situacaoDoProduto) responde so isto, sem passo nenhum.
  if (produto.insumo) return { sku: produto.sku, nome: produto.tituloBase, insumo: true };

  const li = produto.anuncios.find((anuncio) => anuncio.canal === "LOJA_INTEGRADA");
  const ml = produto.anuncios.filter((anuncio) => anuncio.canal === "MERCADO_LIVRE");
  return {
    sku: produto.sku,
    nome: produto.tituloBase,
    rise: { conferido: Boolean(produto.conferido), propostaPendente: Boolean(produto.proposta) },
    bling: blingVerde(produto),
    li: {
      anuncio: !li ? "nenhum" : li.idExterno && li.sincronizadoEm ? "sincronizado" : "rascunho",
    },
    ml: {
      anuncios: ml.map((anuncio) => ({ id: anuncio.id, tipo: anuncio.dados?.tipoAnuncio ?? null, status: anuncio.status })),
      propostaPendente: ml.some((anuncio) => Boolean(anuncio.dados?.proposta)),
    },
  };
}
