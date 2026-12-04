"use server";

import { negarSemAcessos, sessaoDeAcessos } from "@/lib/acessos/servidor";
import { acessosDoEditorML, projetarContextoML } from "@/lib/acessos/projecoes";

import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/db";
import { LIMITE_TITULO } from "@/lib/anuncios/canais/mercadolivre";
import { clienteBling } from "@/lib/blingSync/cliente";
import { prepararPublicacaoML, publicarAnuncioML, validarNoML } from "@/lib/canaisDeVenda/ml/publicar";
import { enviarMudancasML } from "@/lib/canaisDeVenda/ml/atualizar";
import { FAIXAS_PADRAO, lerRecomendacaoDeAtacado } from "@/lib/canaisDeVenda/ml/atacado";
import { conferirExclusaoML, excluirAnuncioML } from "@/lib/canaisDeVenda/ml/excluir";
import { clienteML } from "@/lib/canaisDeVenda/ml/cliente";
import { enviarDadosFiscaisDoAnuncio, situacaoFiscalDoAnuncio } from "@/lib/canaisDeVenda/ml/fiscalNoML";
import { igualarPrecoDosOutros, outrosAnunciosDoAnuncio } from "@/lib/canaisDeVenda/ml/outrosAnuncios";
import {
  buscarCatalogos,
  catalogosDosMeusAnuncios,
  sugerirCatalogos,
  comResumo,
  contarVendedores,
  lerConcorrentesDoCatalogo,
  lerDisputaDoCatalogo,
  lerVendedores,
  topDoCatalogo,
} from "@/lib/canaisDeVenda/ml/catalogo";
import {
  acompanharCatalogoML,
  lerConcorrentesML,
  marcarConcorrentesMLVistos,
  pararDeAcompanharML,
  relerCatalogoDoProduto,
  seguirCatalogoDosAnuncios,
} from "@/lib/canaisDeVenda/ml/concorrentes";
import { LIMITES_ML, RascunhoMLSchema } from "@/lib/canaisDeVenda/ml/esquema";
import { preencherFicha, sugerirCategoria, sugerirTitulos } from "@/lib/canaisDeVenda/ml/inteligencia";
import { lucroComMinimo, lucroDaLojaDoRascunho, ordenarAnunciosDoProduto, VARIANTES, varianteDoRascunho, variantesDoProduto } from "@/lib/canaisDeVenda/ml/faixas";
import { clonarVarianteML } from "@/lib/canaisDeVenda/ml/variantes";
import { ehKitMisto, RECUSA_DO_KIT_MISTO } from "@/lib/canaisDeVenda/ml/kitsNaDescricao";
import { anunciosDoSkuNaConta, candidatosParaReaproveitar, reaproveitarAnuncioML } from "@/lib/canaisDeVenda/ml/reaproveitar";
import { completarComLinhasGravadas, marcarDuplicados, sincronizarForaDoRiseDoProduto, verificarAnunciosAntigosML } from "@/lib/canaisDeVenda/ml/anunciosAntigos";
import { lerCategoria, lerCategoriaCompleta, lerCustosDoAnuncio, precoPelaFaixaNoML, precoPorMargemNoML, textoDoErroML } from "@/lib/canaisDeVenda/ml/leitura";
import {
  anunciosDeComposicaoDoProduto,
  anunciosMLDoProduto,
  buscarProdutoParaAnuncio,
  carregarAnuncioML,
  clonarRascunhoML,
  codigoEmUso,
  contextoDosProdutos,
  marcarCatalogoVistoML,
  novoRascunhoML,
  salvarPresoML,
  salvarPublicadoML,
  salvarRascunhoML,
  sugerirCodigoDeKit,
} from "@/lib/canaisDeVenda/ml/banco";
import { buscarCatalogosDoProduto } from "@/lib/canaisDeVenda/ml/catalogosDoProduto";
import { adicionarReferenciaML, catalogosUsadosDoProduto, lerReferenciasML, relerReferenciasDoProduto, removerReferenciaML } from "@/lib/canaisDeVenda/ml/referencias";

/**
 * Acoes do servidor do canal Mercado Livre (Canais de Venda). Finas, no molde de
 * `produtos/acoes-edicao-rapida.js`: a regra e a gravacao moram em `lib/canaisDeVenda`, onde o
 * teste (scripts/teste-anuncios-ml.js) as alcanca sem o Next, e aqui ficam so o que depende
 * do servidor do Next: conferir o que vem do navegador, revalidar a tela e nao deixar
 * excecao nenhuma chegar ao cliente.
 *
 * Toda acao devolve `{ ok, ... }`. Acao que so le nao revalida. So o Publicar e o "Validar no ML"
 * (fase 3) escrevem fora do banco local, e sempre sob as travas ML_PUBLICACAO e BLING_ESCRITA (e as
 * listas de codigos liberados), conferidas antes da primeira escrita.
 */

const PEDIDO_INVALIDO = { ok: false, erro: "Pedido inválido." };

// Um id e texto que o navegador manda: tipo errado ou vazio nao pode chegar a consulta.
// O Prisma le `where: { id: undefined }` como "sem filtro", entao um id ausente nao e so um
// "nao achou": poderia devolver o registro de qualquer um.
const ehId = (valor) => typeof valor === "string" && valor !== "";

// O anuncio novo ainda nao tem id: a tela manda `null` (nunca `undefined`).
const ehIdOuNulo = (valor) => valor === null || ehId(valor);

/**
 * Cobre a chamada inteira: o que a lib deixa subir (falha de banco ao ler, bug) vira recado
 * generico, com o erro no log do servidor. Excecao solta chegaria ao navegador como uma tela
 * de erro do Next, e o que o operador digitou no editor se perderia.
 */
async function protegendo(trabalho) {
  try {
    return await trabalho();
  } catch (erro) {
    console.error("[canais de venda]", erro);
    return { ok: false, erro: "Não foi possível concluir. Tente de novo." };
  }
}

/**
 * Acao que grava. A lista do canal mostra o que acabou de mudar. A lista de Produtos NAO e revalidada aqui (09/11/2026, pedido
 * do dono): com ela filtrada pelo "!", o envio que tirava o "!" fazia a linha sumir levando o popup do ML e a tela dos passos.
 * O popup atualiza a lista quando fecha (`LinhaProduto`, `router.refresh`).
 */
function revalidando(resultado) {
  if (resultado.ok) {
    revalidatePath("/canais-de-venda/mercado-livre");
  }
  return resultado;
}

/**
 * O que o editor recebe ao abrir (pop-up e pagina): os acessos dele (somente leitura, publicar, custos, concorrentes) e o
 * contexto sem o custo dos produtos quando a pessoa nao ve o custo (Acessos: o dado nao sai do servidor).
 */
async function comAcessosDoEditor(resultado) {
  if (!resultado?.ok) return resultado;
  const { pode } = await sessaoDeAcessos();
  return { ...resultado, contexto: projetarContextoML(resultado.contexto, pode), acessos: acessosDoEditorML(pode) };
}

/** Rascunho novo de anuncio simples para o produto. Nao grava: so o Salvar cria o anuncio. */
export async function abrirNovoAnuncioML(produtoId) {
  const negado = await negarSemAcessos(["tela.canaisDeVenda.mercadoLivre", "ver"]);
  if (negado) return negado;
  if (!ehId(produtoId)) return PEDIDO_INVALIDO;
  return protegendo(async () => comAcessosDoEditor(await novoRascunhoML(produtoId)));
}

export async function abrirAnuncioML(id) {
  const negado = await negarSemAcessos(["tela.canaisDeVenda.mercadoLivre", "ver"]);
  if (negado) return negado;
  if (!ehId(id)) return PEDIDO_INVALIDO;
  return protegendo(async () => comAcessosDoEditor(await carregarAnuncioML(id)));
}

/**
 * Ao abrir o editor de um anuncio publicado (pedido do dono em 22/11/2026: o 200502 mostrava "inativo" e o estoque de uma
 * leitura de 2 minutos antes da correcao no ML): rele ESTE anuncio no ML (estado, estoque x Bling, faturamento e fiscal, a
 * mesma rotina do worker) e devolve o anuncio relido, para as Divergencias mostrarem o ML de agora. So GET no ML.
 */
export async function relerAnuncioNoMLAcao(id) {
  const negado = await negarSemAcessos(["tela.canaisDeVenda.mercadoLivre", "ver"]);
  if (negado) return negado;
  if (!ehId(id)) return PEDIDO_INVALIDO;
  return protegendo(async () => {
    const { relerEstadosML } = await import("@/lib/canaisDeVenda/ml/relerEstadoML");
    await relerEstadosML({ ml: clienteML(), bling: clienteBling(), anuncioIds: [id], espera: 0, seguirCatalogo: false });
    return comAcessosDoEditor(await carregarAnuncioML(id));
  });
}

/** Rascunho novo copiado de um anuncio (Clonar). Nao grava: so o Salvar cria o anuncio. */
export async function clonarAnuncioML(id) {
  const negado = await negarSemAcessos(["tela.canaisDeVenda.mercadoLivre", "editar"]);
  if (negado) return negado;
  if (!ehId(id)) return PEDIDO_INVALIDO;
  return protegendo(async () => comAcessosDoEditor(await clonarRascunhoML(id)));
}

/**
 * A variante que falta (08/11/2026): um clone do anuncio `id` com o tipo e o frete da variante e o preco pelo lucro da loja.
 * Nada e gravado; o mesmo retorno do Clonar, mais `aviso` quando o preco nao pode ser calculado.
 */
export async function criarVarianteMLAcao(id, variante) {
  const negado = await negarSemAcessos(["tela.canaisDeVenda.mercadoLivre", "editar"]);
  if (negado) return negado;
  if (!ehId(id) || !VARIANTES.includes(variante)) return PEDIDO_INVALIDO;
  return protegendo(async () => comAcessosDoEditor(await clonarVarianteML(id, variante, { ml: await clienteML() })));
}

/**
 * Os anuncios do SKU do produto que ja existem na conta do ML e ainda nao sao do Rise (definicao 4 do dono em 08/11/2026):
 * a janela "Novo anuncio" oferece reaproveitar um deles antes de publicar outro. `{ ok, sku, candidatos }`.
 */
export async function anunciosDoSkuMLAcao(produtoId) {
  const negado = await negarSemAcessos(["tela.canaisDeVenda.mercadoLivre", "editar"]);
  if (negado) return negado;
  if (!ehId(produtoId)) return PEDIDO_INVALIDO;
  return protegendo(async () => {
    const produto = (await contextoDosProdutos([produtoId]))[produtoId];
    if (!produto) return { ok: false, erro: "Produto não encontrado." };
    // Com os kits do codigo (`{sku}_{N}`, 09/11/2026): a busca tambem pesquisa pelo nome, para a quantidade fora da lista.
    const naConta = await anunciosDoSkuNaConta(clienteML(), produto.sku, { titulo: produto.tituloBase });
    if (!naConta.ok) return naConta;
    const doRise = await anunciosMLDoProduto(produtoId);
    const idsDoRise = new Set(doRise.map((anuncio) => anuncio.idExterno).filter(Boolean));
    // "duplicado" (09/11/2026): o Rise ja tem a mesma variante, e o ML nao aceita anuncio duplicado; o dono decide na linha.
    // Com as linhas da verificacao da conta (09/11/2026): o anuncio que a busca por SKU nao acha, mas a verificacao achou, tambem entra.
    const itens = await completarComLinhasGravadas(clienteML(), produtoId, naConta.itens, { idsDoRise }).catch(() => naConta.itens);
    const candidatos = marcarDuplicados(candidatosParaReaproveitar(itens, { idsDoRise, sku: produto.sku }), doRise);
    // A leitura ao vivo acerta o "!" dos anuncios antigos deste produto (09/11/2026: o anuncio excluido no ML ficava com o "!"
    // ate a proxima verificacao). Falhar aqui nao derruba o popup.
    await sincronizarForaDoRiseDoProduto(produtoId, candidatos).catch(() => false);
    // As variantes contando o que a conta ja tem fora do Rise (08/11/2026): o "Faltam" do popup nao pede o que ja esta no ar.
    // O kit nao conta como a variante de 1 unidade.
    return { ok: true, sku: produto.sku, candidatos, variantes: variantesDoProduto({ precoVenda: produto.precoVenda, anuncios: doRise, naConta: candidatos }) };
  });
}

/**
 * O botao "Verificar anuncios antigos" da lista do ML (pedido do dono em 09/11/2026): le a conta inteira (so GET) e grava os
 * anuncios dos produtos conferidos que o Rise ainda nao tem; o icone do ML na lista de Produtos acende o "!" por eles.
 */
export async function verificarAnunciosAntigosMLAcao() {
  const negado = await negarSemAcessos(["tela.canaisDeVenda.mercadoLivre", "editar"]);
  if (negado) return negado;
  return revalidando(await protegendo(() => verificarAnunciosAntigosML()));
}

/** Adota o anuncio `itemId` do ML como anuncio PUBLICADO do produto (nada e escrito no ML). */
export async function reaproveitarAnuncioMLAcao(produtoId, itemId) {
  const negado = await negarSemAcessos(["tela.canaisDeVenda.mercadoLivre", "editar"]);
  if (negado) return negado;
  if (!ehId(produtoId) || !/^MLB\d{6,15}$/.test(String(itemId ?? ""))) return PEDIDO_INVALIDO;
  return revalidando(await protegendo(() => reaproveitarAnuncioML(produtoId, itemId, { ml: clienteML() })));
}

/**
 * Os anuncios ML do produto, com o que a janela da lista precisa saber dele: se ainda e
 * Conferido (so Conferido vira anuncio) e o nome para o titulo da janela.
 */
export async function listarAnunciosDoProdutoML(produtoId) {
  const negado = await negarSemAcessos(["tela.canaisDeVenda.mercadoLivre", "ver"]);
  if (negado) return negado;
  if (!ehId(produtoId)) return PEDIDO_INVALIDO;
  return protegendo(async () => {
    // Os anuncios dos kits de composicao que usam este produto vem junto, no fim (pedido do dono em 22/11/2026: "varios
    // caminhos abrem o mesmo anuncio"); as variantes continuam contando so os do proprio produto.
    const [produtos, anuncios, deComposicao] = await Promise.all([contextoDosProdutos([produtoId]), anunciosMLDoProduto(produtoId), anunciosDeComposicaoDoProduto(produtoId)]);
    // Excluido depois de a lista de Produtos ter carregado: a janela diz isso em vez de abrir vazia.
    // `hasOwn` porque o id vem do navegador: "constructor" acharia a funcao do objeto, nao um produto.
    if (!Object.hasOwn(produtos, produtoId)) return { ok: false, erro: "Produto não encontrado. Ele pode ter sido excluído." };

    const { id, sku, tituloBase, conferido, precoVenda } = produtos[produtoId];
    // Os avisos de concorrencia so com o dado Concorrentes; sem editar, a janela nao oferece anuncio novo.
    const { pode } = await sessaoDeAcessos();
    const acessos = acessosDoEditorML(pode);
    const semConcorrencia = (lista) => (acessos.concorrentes ? lista : lista.map((anuncio) => ({ ...anuncio, avisosML: [] })));
    // As variantes pelas faixas (08/11/2026): o que o produto deve ter no ML pelo preco da loja, e o que ainda falta.
    // A ordem fixa das linhas (pedido do dono em 09/11/2026): base nas 4 variantes, depois os kits (`ordenarAnunciosDoProduto`);
    // os kits de composicao que usam o produto vem A PARTE, ja em ordem de codigo: a janela decide abrir direto, o "Novo anuncio"
    // e a variante de origem so pelos anuncios do proprio produto (achado da revisao de 22/11/2026: juntos, a peca sem anuncio
    // proprio abria direto o anuncio do kit e pulava a conferencia da conta do ML).
    return {
      ok: true,
      produto: { id, sku, tituloBase, conferido },
      anuncios: ordenarAnunciosDoProduto(semConcorrencia(anuncios)),
      deComposicao: semConcorrencia(deComposicao),
      acessos,
      variantes: variantesDoProduto({ precoVenda, anuncios }),
    };
  });
}

/** `id` e o anuncio que ja existe, ou `null` para criar um novo. */
export async function salvarAnuncioML(id, rascunho) {
  const negado = await negarSemAcessos(["tela.canaisDeVenda.mercadoLivre", "editar"]);
  if (negado) return negado;
  if (!ehIdOuNulo(id)) return PEDIDO_INVALIDO;
  // Kit de produtos diferentes so pelo cadastro (pedido do dono em 22/11/2026). A recusa mora na porta da tela, e nao no
  // `salvarRascunhoML`: o legado misto continua lido, publicado e excluido, e os testes da publicacao o montam por la.
  if (ehKitMisto(rascunho?.composicao)) return { ok: false, erro: RECUSA_DO_KIT_MISTO };
  return protegendo(async () => revalidando(await salvarRascunhoML(id, rascunho)));
}

/**
 * Salvar do anuncio PUBLICADO (pedido do dono em 24/10/2026): so o preco e a ficha tecnica; o servidor ignora o resto.
 * Nada vai ao ML aqui: o "!" acende e o "Enviar mudancas ao ML" leva.
 */
/**
 * "Marcar como revisado" da aba Divergencias (pedido do dono em 25/10/2026): o dono conferiu o catalogo em que o anuncio
 * esta (entrou, saiu, trocou) e o "!" da lista de Produtos apaga; uma mudanca nova no ML o acende de novo. E uma decisao,
 * nao so uma leitura: pede editar o canal.
 */
export async function marcarCatalogoVistoMLAcao(id) {
  const negado = await negarSemAcessos(["tela.canaisDeVenda.mercadoLivre", "editar"]);
  if (negado) return negado;
  if (!ehId(id)) return PEDIDO_INVALIDO;
  const marcou = await marcarCatalogoVistoML(id);
  // A lista de Produtos se atualiza quando o popup do ML fecha (09/11/2026).
  return { ok: true, marcou };
}

export async function salvarPublicadoMLAcao(id, { preco, atributos, prazoDisponibilidadeDias, imagens, fotosReordenadas, descricao, descricaoEditada, atacado, descontoAdicional } = {}) {
  const negado = await negarSemAcessos(["tela.canaisDeVenda.mercadoLivre", "editar"]);
  if (negado) return negado;
  if (!ehId(id)) return PEDIDO_INVALIDO;
  return protegendo(async () =>
    revalidando(await salvarPublicadoML(id, { preco, atributos, prazoDisponibilidadeDias, imagens, fotosReordenadas, descricao, descricaoEditada, atacado, descontoAdicional })),
  );
}

/**
 * A recomendacao de desconto de atacado do ML para o preco do anuncio (botao "Recomendação do ML" do cartao de atacado, so
 * no anuncio que ja existe no ML). So calcula: nada e gravado no anuncio. `quantidades` padrao: as faixas de sempre.
 */
export async function recomendacaoDeAtacadoMLAcao(anuncioId, { preco, quantidades } = {}) {
  const negado = await negarSemAcessos(["tela.canaisDeVenda.mercadoLivre", "editar"]);
  if (negado) return negado;
  if (!ehId(anuncioId)) return PEDIDO_INVALIDO;
  const valor = Number(preco);
  if (!(valor > 0) || valor > 10_000_000) return { ok: false, erro: "Informe o preço de venda maior que zero." };
  const pedidas = Array.isArray(quantidades) ? quantidades : FAIXAS_PADRAO;
  const lista = [...new Set(pedidas.map(Number).filter((q) => Number.isInteger(q) && q >= 1 && q <= 100))].sort((a, b) => a - b).slice(0, 5);
  if (lista.length === 0) return PEDIDO_INVALIDO;
  try {
    const anuncio = await prisma.anuncio.findUnique({ where: { id: anuncioId }, select: { canal: true, idExterno: true } });
    if (anuncio?.canal !== "MERCADO_LIVRE" || !anuncio.idExterno) return { ok: false, erro: "O anúncio ainda não existe no Mercado Livre." };
    const recomendacoes = await lerRecomendacaoDeAtacado(clienteML(), { itemId: anuncio.idExterno, preco: valor, quantidades: lista });
    return { ok: true, recomendacoes };
  } catch (erro) {
    return falhaDeLeitura(erro, "recomendacao de atacado");
  }
}

/** O Salvar com a publicacao parada depois de criado no ML (27/10/2026): so o que o Retomar manda (preco, ficha; no kit, descricao, fotos e medidas). */
export async function salvarPresoMLAcao(id, rascunho) {
  const negado = await negarSemAcessos(["tela.canaisDeVenda.mercadoLivre", "editar"]);
  if (negado) return negado;
  if (!ehId(id)) return PEDIDO_INVALIDO;
  return protegendo(async () => revalidando(await salvarPresoML(id, rascunho)));
}

/** Acha o produto pelo codigo para entrar na composicao do kit. Devolve o resultado da lib como esta. */
export async function buscarItemDeComposicao(codigo) {
  const negado = await negarSemAcessos(["tela.canaisDeVenda.mercadoLivre", "ver"]);
  if (negado) return negado;
  return protegendo(() => buscarProdutoParaAnuncio(codigo));
}

/** Quem ja usa o codigo do kit, ou `null` se esta livre. `anuncioId` e o anuncio aberto (ou `null`). */
export async function conferirCodigoDeKit(codigo, anuncioId, itens) {
  const negado = await negarSemAcessos(["tela.canaisDeVenda.mercadoLivre", "ver"]);
  if (negado) return negado;
  if (!ehIdOuNulo(anuncioId)) return PEDIDO_INVALIDO;
  return protegendo(async () => ({ ok: true, codigoEmUso: await codigoEmUso(codigo, { anuncioId, itens }) }));
}

export async function sugerirCodigoKit() {
  const negado = await negarSemAcessos(["tela.canaisDeVenda.mercadoLivre", "ver"]);
  if (negado) return negado;
  return protegendo(async () => {
    const codigo = await sugerirCodigoDeKit();
    if (codigo === null) return { ok: false, erro: "A faixa 25xxxx acabou." };
    return { ok: true, codigo };
  });
}

// ---------------------------------------------------------------------------
// Fase 2: inteligencia do ML (so leitura). Nada daqui escreve no ML nem no Bling: as leituras sao
// GET (o conector bloqueia o resto) e a IA so devolve sugestoes, que o dono aplica na tela.
// Acao que so le nao revalida. Toda acao com produto confere no servidor que ele e Conferido.
// ---------------------------------------------------------------------------

const CATEGORIA_ML = /^MLB\d+$/;
const ehCategoria = (valor) => typeof valor === "string" && CATEGORIA_ML.test(valor);

/** Erro do ML (com HTTP) ou da IA, no texto que a tela mostra. Nunca sobe ao navegador. */
function falhaDeLeitura(erro, onde) {
  console.error(`[canais de venda] ${onde}`, erro);
  return { ok: false, erro: textoDoErroML(erro) || "Não foi possível consultar o Mercado Livre." };
}

/** O produto do anuncio, so se existir e for Conferido; senao `{ erro }` com o motivo. */
async function produtoConferido(produtoId) {
  const produtos = await contextoDosProdutos([produtoId]);
  if (!Object.hasOwn(produtos, produtoId)) return { erro: "Produto não encontrado. Ele pode ter sido excluído." };
  const produto = produtos[produtoId];
  if (produto.conferido !== true) return { erro: `O produto ${produto.sku} ainda não foi Conferido. Só produto Conferido vira anúncio.` };
  return { produto };
}

/** O rascunho inteiro vem do navegador: passa pelo mesmo esquema do Salvar e pelo produto Conferido. */
async function rascunhoConferido(rascunho) {
  const lido = RascunhoMLSchema.safeParse(rascunho);
  if (!lido.success) return { erro: PEDIDO_INVALIDO.erro };
  const { erro } = await produtoConferido(lido.data.produtoId);
  if (erro) return { erro };
  if (!ehCategoria(lido.data.categoriaId)) return { erro: "Escolha a categoria do Mercado Livre antes de ler os custos." };
  if (!(Number(lido.data.preco) > 0)) return { erro: "Informe o preço de venda antes de ler os custos." };
  return { rascunho: lido.data };
}

/** A categoria com os atributos, para o editor validar e montar a ficha. */
export async function lerCategoriaML(categoriaId) {
  const negado = await negarSemAcessos(["tela.canaisDeVenda.mercadoLivre", "ver"]);
  if (negado) return negado;
  if (!ehCategoria(categoriaId)) return PEDIDO_INVALIDO;
  try {
    const categoria = await lerCategoriaCompleta(clienteML(), categoriaId);
    return categoria ? { ok: true, categoria } : { ok: false, erro: "Categoria não encontrada no Mercado Livre." };
  } catch (erro) {
    return falhaDeLeitura(erro, "ler categoria");
  }
}

/** Categorias candidatas pelo titulo (ML), com a recomendacao da IA ou a pesquisa na internet. */
export async function sugerirCategoriaML(produtoId, titulo) {
  const negado = await negarSemAcessos(["tela.canaisDeVenda.mercadoLivre", "editar"], ["acao.produtos.gerarTextoComIA", "executar"]);
  if (negado) return negado;
  if (!ehId(produtoId) || typeof titulo !== "string" || titulo.length > LIMITES_ML.titulo) return PEDIDO_INVALIDO;
  try {
    const { produto, erro } = await produtoConferido(produtoId);
    if (erro) return { ok: false, erro };
    return { ok: true, ...(await sugerirCategoria(clienteML(), { titulo: titulo.trim() || produto.tituloBase, produto })) };
  } catch (erro) {
    return falhaDeLeitura(erro, "sugerir categoria");
  }
}

// O kit chega da tela so para o pedido a IA: `{ unidades, itens: [nome] }` ou `null`.
function kitValido(kit) {
  if (kit === null || kit === undefined) return true;
  return (
    Number.isInteger(kit?.unidades) &&
    kit.unidades > 0 &&
    Array.isArray(kit.itens) &&
    kit.itens.length <= LIMITES_ML.itensDaComposicao &&
    kit.itens.every((item) => typeof item === "string" && item.length <= LIMITES_ML.titulo)
  );
}

/** Titulos pela IA, no limite da categoria (ou 60 sem ela) e com as palavras em alta dela. */
export async function sugerirTitulosML(produtoId, { categoriaId = null, kit = null } = {}) {
  const negado = await negarSemAcessos(["tela.canaisDeVenda.mercadoLivre", "editar"], ["acao.produtos.gerarTextoComIA", "executar"]);
  if (negado) return negado;
  if (!ehId(produtoId) || (categoriaId !== null && !ehCategoria(categoriaId)) || !kitValido(kit)) return PEDIDO_INVALIDO;
  try {
    const { produto, erro } = await produtoConferido(produtoId);
    if (erro) return { ok: false, erro };
    const cliente = clienteML();
    const categoria = categoriaId ? await lerCategoria(cliente, categoriaId) : null;
    const limite = Number(categoria?.limiteTitulo) > 0 ? categoria.limiteTitulo : LIMITE_TITULO;
    return { ok: true, titulos: await sugerirTitulos(cliente, { produto, kit: kit ?? null, categoriaId, limite }) };
  } catch (erro) {
    return falhaDeLeitura(erro, "sugerir titulo");
  }
}

/** Sugestoes da IA para os atributos em branco da categoria. Nao grava: o dono escolhe na tela. */
export async function preencherFichaML(produtoId, { categoriaId, atributos, internet } = {}) {
  const negado = await negarSemAcessos(["tela.canaisDeVenda.mercadoLivre", "editar"], ["acao.produtos.gerarTextoComIA", "executar"]);
  if (negado) return negado;
  const valores = RascunhoMLSchema.shape.atributos.safeParse(atributos ?? {});
  if (!ehId(produtoId) || !ehCategoria(categoriaId) || !valores.success || typeof internet !== "boolean") return PEDIDO_INVALIDO;
  try {
    const { produto, erro } = await produtoConferido(produtoId);
    if (erro) return { ok: false, erro };
    return { ok: true, sugestoes: await preencherFicha(clienteML(), { produto, categoriaId, valoresAtuais: valores.data, internet }) };
  } catch (erro) {
    return falhaDeLeitura(erro, "preencher ficha");
  }
}

/** Comissao, tarifa fixa e frete do vendedor para o rascunho como esta na tela. */
export async function lerCustosML(rascunho) {
  const negado = await negarSemAcessos(["tela.canaisDeVenda.mercadoLivre", "ver"], ["dado.custo", "ver"], ["dado.margem", "ver"]);
  if (negado) return negado;
  try {
    const conferido = await rascunhoConferido(rascunho);
    if (conferido.erro) return { ok: false, erro: conferido.erro };
    return { ok: true, custosML: await lerCustosDoAnuncio(clienteML(), conferido.rascunho) };
  } catch (erro) {
    return falhaDeLeitura(erro, "ler custos");
  }
}

/**
 * O preco que da a margem pedida com as taxas reais do ML. O custo vem da tela (e o mesmo que ela
 * mostra, do fornecedor padrao ou a soma do kit): serve so a uma sugestao, que o dono confere.
 */
export async function precoPorMargemML(rascunho, { custo, margem } = {}) {
  const negado = await negarSemAcessos(["tela.canaisDeVenda.mercadoLivre", "ver"], ["dado.custo", "ver"], ["dado.margem", "ver"]);
  if (negado) return negado;
  const valor = Number(margem?.valor);
  if (
    !(Number(custo) > 0) ||
    !["percentual", "reais"].includes(margem?.tipo) ||
    !Number.isFinite(valor) ||
    valor < 0 ||
    valor > 1_000_000
  ) {
    return PEDIDO_INVALIDO;
  }
  try {
    const conferido = await rascunhoConferido({ ...rascunho, preco: Number(rascunho?.preco) > 0 ? rascunho.preco : 1 });
    if (conferido.erro) return { ok: false, erro: conferido.erro };
    const resultado = await precoPorMargemNoML(clienteML(), conferido.rascunho, { custo: Number(custo), margem: { tipo: margem.tipo, valor } });
    return resultado ? { ok: true, ...resultado } : { ok: false, erro: "Lucro inatingível com estas taxas." };
  } catch (erro) {
    return falhaDeLeitura(erro, "preco por margem");
  }
}

/**
 * O botao "Preco pelo lucro da loja" (definicoes do dono em 08/11/2026): o preco da variante do rascunho
 * (ou da pedida) que deixa no ML o mesmo lucro em R$ que o produto deixa na loja, com as faixas (72-79 sobe
 * para 79 com frete gratis). O lucro e o custo saem do produto no banco, nunca do navegador.
 */
export async function precoPelaFaixaMLAcao(rascunho, { variante } = {}) {
  const negado = await negarSemAcessos(["tela.canaisDeVenda.mercadoLivre", "ver"], ["dado.custo", "ver"], ["dado.margem", "ver"]);
  if (negado) return negado;
  if (variante !== undefined && !["classico_sem_frete", "classico_frete_gratis", "premium_sem_frete", "premium_frete_gratis"].includes(variante)) return PEDIDO_INVALIDO;
  const lido = RascunhoMLSchema.safeParse({ ...rascunho, preco: Number(rascunho?.preco) > 0 ? rascunho.preco : 1 });
  if (!lido.success) return PEDIDO_INVALIDO;
  if (!ehCategoria(lido.data.categoriaId)) return { ok: false, erro: "Sem categoria: escolha a categoria na aba Geral." };
  try {
    const ids = [lido.data.produtoId, ...(lido.data.composicao?.itens ?? []).map((item) => item.produtoId)];
    const produtos = await contextoDosProdutos(ids);
    const produto = produtos[lido.data.produtoId];
    if (!produto) return { ok: false, erro: "Produto não encontrado. Ele pode ter sido excluído." };
    // `custo` no contexto e `{ valor, origem }` (custoDoProduto); kit = soma do custo de cada peca vezes a quantidade, como
    // a aba Preco conta (custoDaComposicao): peca sem custo derruba o total.
    const custoDe = (id) => Number(produtos[id]?.custo?.valor);
    const custo = lido.data.composicao?.itens?.length
      ? lido.data.composicao.itens.reduce((soma, item) => (soma === null || !(custoDe(item.produtoId) > 0) ? null : soma + custoDe(item.produtoId) * Number(item.quantidade)), 0)
      : custoDe(lido.data.produtoId);
    if (!(custo > 0)) return { ok: false, erro: "Sem custo do produto." };
    const lucro = lucroDaLojaDoRascunho(lido.data, Object.values(produtos));
    if (lucro === null) return { ok: false, erro: "Sem preço de venda do produto." };
    // Lucro da loja abaixo de R$ 5: o preco do ML sobe ate deixar R$ 5 (pedido do dono em 11/11/2026), e a tela avisa.
    const alvo = lucroComMinimo(lucro);
    // O "Desconto adicional" do anuncio (20/11/2026) sai do preco calculado; `resultado.desconto` diz quanto e se algum limite segurou.
    const resultado = await precoPelaFaixaNoML(clienteML(), lido.data, { custo, lucro: alvo.lucro, variante: variante ?? varianteDoRascunho(lido.data), desconto: lido.data.descontoAdicional });
    // No preco minimo de R$ 19 (27/11/2026) o lucro e o do preco final, maior que o alvo.
    return resultado
      ? { ok: true, ...resultado, lucro: resultado.precoMinimo && resultado.lucroNoPreco != null ? resultado.lucroNoPreco : alvo.lucro, lucroDaLoja: lucro, minimoAplicado: alvo.subiu }
      : { ok: false, erro: "Lucro inatingível com estas taxas." };
  } catch (erro) {
    return falhaDeLeitura(erro, "preco pela faixa");
  }
}

// ---------------------------------------------------------------------------
// Publicar (fase 3)
// ---------------------------------------------------------------------------

const clientes = () => ({ ml: clienteML(), bling: clienteBling() });

/** A pre-checagem e o resumo da janela de confirmacao. So le o ML, o Bling e o banco. */
export async function prepararPublicacaoMLAcao(anuncioId) {
  const negado = await negarSemAcessos(["tela.canaisDeVenda.mercadoLivre", "editar"]);
  if (negado) return negado;
  if (!ehId(anuncioId)) return { ...PEDIDO_INVALIDO, motivos: [PEDIDO_INVALIDO.erro] };
  return protegendo(() => prepararPublicacaoML(anuncioId, clientes()));
}

/**
 * Publica, ou retoma da etapa que falhou. `recriar` so com o dono tendo conferido no ML que a criacao
 * incerta nao chegou la. Revalida sempre: mesmo a publicacao que falhou mudou o status do anuncio.
 */
export async function publicarAnuncioMLAcao(anuncioId, { recriar = false } = {}) {
  const negado = await negarSemAcessos(["acao.mercadoLivre.publicar", "executar"]);
  if (negado) return negado;
  if (!ehId(anuncioId)) return PEDIDO_INVALIDO;
  return protegendo(async () => {
    const resultado = await publicarAnuncioML(anuncioId, { ...clientes(), recriar: recriar === true });
    revalidatePath("/canais-de-venda/mercado-livre");
    return resultado;
  });
}

/**
 * Os outros anuncios da conta com o mesmo SKU (fora do Rise), lidos logo depois do Publicar para o popup "Outros anuncios
 * deste produto" (pedido do dono em 05/11/2026). So le o ML.
 */
export async function outrosAnunciosMLAcao(anuncioId) {
  const negado = await negarSemAcessos(["tela.canaisDeVenda.mercadoLivre", "ver"]);
  if (negado) return negado;
  if (!ehId(anuncioId)) return PEDIDO_INVALIDO;
  return protegendo(() => outrosAnunciosDoAnuncio(anuncioId, { ml: clienteML() }));
}

/** Iguala ao preco do anuncio do Rise os outros anuncios marcados no popup. A permissao do Publicar: escreve no ML. */
export async function igualarPrecoDosOutrosMLAcao(anuncioId, itemIds) {
  const negado = await negarSemAcessos(["acao.mercadoLivre.publicar", "executar"]);
  if (negado) return negado;
  const ids = Array.isArray(itemIds) ? itemIds : [];
  if (!ehId(anuncioId) || ids.length === 0 || ids.length > 50 || !ids.every((item) => /^MLB\d{6,15}$/.test(String(item)))) return PEDIDO_INVALIDO;
  return protegendo(() => igualarPrecoDosOutros(anuncioId, ids, { ml: clienteML() }));
}

/** "Validar no ML": sobe as fotos que faltam e roda o validador do ML, sem criar o anuncio. */
export async function validarNoMLAcao(anuncioId) {
  const negado = await negarSemAcessos(["tela.canaisDeVenda.mercadoLivre", "editar"]);
  if (negado) return negado;
  if (!ehId(anuncioId)) return PEDIDO_INVALIDO;
  return protegendo(() => validarNoML(anuncioId, clientes()));
}

/**
 * "Enviar mudancas ao ML" (spec 2026-10-24): leva ao anuncio publicado o que mudou no produto (descricao, fotos, peso e
 * medidas). A mesma permissao do Publicar: os dois escrevem no item do ML.
 */
// `moverBling` (08/11/2026): o OK do dono, por anuncio, para o vinculo do anuncio reaproveitado sair da loja ML_4h do Bling e
// entrar na Rise_ML; sem ele o resultado traz `pedeBling` e o editor pergunta.
export async function enviarMudancasMLAcao(anuncioId, { moverBling = false, confirmarPromocao = false } = {}) {
  const negado = await negarSemAcessos(["acao.mercadoLivre.publicar", "executar"]);
  if (negado) return negado;
  if (!ehId(anuncioId)) return PEDIDO_INVALIDO;
  return protegendo(async () => {
    const resultado = await enviarMudancasML(anuncioId, { ml: clienteML(), bling: clienteBling(), moverBling: moverBling === true, confirmarPromocao: confirmarPromocao === true });
    revalidatePath("/canais-de-venda/mercado-livre");
    return resultado;
  });
}

/** A situacao dos dados fiscais do anuncio publicado (aba Status). So le o ML. */
export async function situacaoFiscalMLAcao(anuncioId) {
  const negado = await negarSemAcessos(["tela.canaisDeVenda.mercadoLivre", "ver"]);
  if (negado) return negado;
  if (!ehId(anuncioId)) return PEDIDO_INVALIDO;
  return protegendo(() => situacaoFiscalDoAnuncio(anuncioId, { ml: clienteML() }));
}

/**
 * "Enviar dados fiscais" (05/11/2026): cadastra ou corrige no ML os dados fiscais do SKU do anuncio publicado e o vincula.
 * Escreve no ML: o mesmo acesso do Publicar.
 */
export async function enviarDadosFiscaisMLAcao(anuncioId) {
  const negado = await negarSemAcessos(["acao.mercadoLivre.publicar", "executar"]);
  if (negado) return negado;
  if (!ehId(anuncioId)) return PEDIDO_INVALIDO;
  return protegendo(() => enviarDadosFiscaisDoAnuncio(anuncioId, { ml: clienteML() }));
}

// ---------------------------------------------------------------------------
// Excluir o anuncio (Opcao 1 do dono em 28/10/2026): sem venda, apaga no ML, no Bling e no Rise; com venda, encerra no ML,
// tira do Bling e fica no Rise como Encerrado. Rascunho (sem MLB) pede so o editar; o resto escreve no ML e no Bling, e pede
// o mesmo acesso do Publicar.
// ---------------------------------------------------------------------------

/** O que a exclusao vai fazer, para a pergunta da tela. So le o ML e o banco. */
export async function conferirExclusaoMLAcao(anuncioId) {
  const negado = await negarSemAcessos(["tela.canaisDeVenda.mercadoLivre", "editar"]);
  if (negado) return negado;
  if (!ehId(anuncioId)) return PEDIDO_INVALIDO;
  return protegendo(() => conferirExclusaoML(anuncioId, { ml: clienteML() }));
}

export async function excluirAnuncioMLAcao(anuncioId) {
  const negado = await negarSemAcessos(["tela.canaisDeVenda.mercadoLivre", "editar"]);
  if (negado) return negado;
  if (!ehId(anuncioId)) return PEDIDO_INVALIDO;
  return protegendo(async () => {
    const conferido = await conferirExclusaoML(anuncioId, { ml: clienteML() });
    if (conferido.ok && conferido.destino !== "rascunho") {
      const semPublicar = await negarSemAcessos(["acao.mercadoLivre.publicar", "executar"]);
      if (semPublicar) return semPublicar;
    }
    const resultado = await excluirAnuncioML(anuncioId, clientes());
    // Revalida sempre: mesmo a exclusao que parou no meio mudou o anuncio no ML ou no Bling.
    revalidatePath("/canais-de-venda/mercado-livre");
    return resultado;
  });
}

// ---------------------------------------------------------------------------
// Concorrentes do ML pelo catalogo (spec 2026-10-21-concorrentes-ml-catalogo-design.md). So GET no ML; gravam so as
// tabelas de concorrentes do banco local. Nao revalidam: o bloco do editor recebe a tela pronta na resposta.
// ---------------------------------------------------------------------------

const LIMITE_DO_TERMO = 120;
const ehCatalogo = (valor) => typeof valor === "string" && /^MLB\d{1,15}$/.test(valor.trim());

/** Produtos de catalogo parecidos com o termo (o titulo do anuncio, editavel). */
export async function buscarCatalogosMLAcao(termo) {
  const negado = await negarSemAcessos(["tela.canaisDeVenda.mercadoLivre", "ver"], ["dado.concorrentes", "ver"]);
  if (negado) return negado;
  if (typeof termo !== "string" || termo.length > LIMITE_DO_TERMO) return PEDIDO_INVALIDO;
  try {
    // Cada catalogo com "N anuncios · M vendedores": uma leitura a mais por catalogo, so GET.
    const ml = clienteML();
    return { ok: true, catalogos: await comResumo(ml, await buscarCatalogos(ml, termo)) };
  } catch (erro) {
    return falhaDeLeitura(erro, "buscar catalogo");
  }
}

/** Os catalogos dos anuncios do dono para o SKU do produto: sugeridos no topo da busca. So leitura. */
export async function catalogosDosMeusAnunciosMLAcao(produtoId) {
  const negado = await negarSemAcessos(["tela.canaisDeVenda.mercadoLivre", "ver"], ["dado.concorrentes", "ver"]);
  if (negado) return negado;
  if (!ehId(produtoId)) return PEDIDO_INVALIDO;
  try {
    const produtos = await contextoDosProdutos([produtoId]);
    const sku = produtos[produtoId]?.sku;
    if (!sku) return { ok: true, catalogos: [] };
    const ml = clienteML();
    return { ok: true, catalogos: await comResumo(ml, await catalogosDosMeusAnuncios(ml, sku)) };
  } catch (erro) {
    return falhaDeLeitura(erro, "catalogos dos meus anuncios");
  }
}

/**
 * A previa do catalogo: os anuncios na ordem do ML, com o vendedor, e quais seriam acompanhados (o top). Nao grava.
 * `disputa` (08/11/2026): quem esta ganhando e o nosso estado, pelo `price_to_win` do nosso anuncio no catalogo (o aberto,
 * `meuItemId`, ou o primeiro nosso); sem anuncio nosso no catalogo, null.
 */
export async function preverCatalogoMLAcao(catalogoId, meuItemId = null) {
  const negado = await negarSemAcessos(["tela.canaisDeVenda.mercadoLivre", "ver"], ["dado.concorrentes", "ver"]);
  if (negado) return negado;
  if (!ehCatalogo(catalogoId)) return PEDIDO_INVALIDO;
  // Id que nao e de anuncio do ML so deixa de escolher qual nosso consultar; a lista continua.
  const aberto = typeof meuItemId === "string" && /^MLB\d{6,15}$/.test(meuItemId) ? meuItemId : null;
  try {
    const ml = clienteML();
    const lido = await lerConcorrentesDoCatalogo(ml, catalogoId.trim(), { meuSellerId: await ml.usuarioId() });
    const top = topDoCatalogo(lido.itens);
    const meus = lido.itens.filter((item) => item.meu);
    const nosso = meus.find((item) => item.itemId === aberto) ?? meus[0] ?? null;
    const [vendedores, disputa] = await Promise.all([
      lerVendedores(ml, lido.itens.filter((item) => !item.meu).map((item) => item.vendedorId)),
      lerDisputaDoCatalogo(ml, nosso?.itemId),
    ]);
    return {
      ok: true,
      total: lido.total,
      disputa,
      resumo: { anuncios: lido.total, vendedores: contarVendedores(lido.itens), completo: lido.itens.length >= lido.total },
      topIds: top.map((item) => item.itemId),
      itens: lido.itens.map((item) => ({ ...item, vendedor: vendedores.get(item.vendedorId) ?? null })),
    };
  } catch (erro) {
    return falhaDeLeitura(erro, "prever catalogo");
  }
}

/**
 * A aba Catalogo (pedido do dono em 26/10/2026): os catalogos em que o dono concorre com o produto (lidos do ML) e a tela
 * dos concorrentes do acompanhado. Quem edita o canal tambem faz o Rise passar a acompanhar o catalogo do anuncio, se ainda
 * nao acompanha (o worker faz o mesmo de hora em hora). Marca os avisos como vistos.
 */
export async function catalogosDoAnuncioMLAcao(produtoId) {
  const negado = await negarSemAcessos(["tela.canaisDeVenda.mercadoLivre", "ver"], ["dado.concorrentes", "ver"]);
  if (negado) return negado;
  if (!ehId(produtoId)) return PEDIDO_INVALIDO;
  return protegendo(async () => {
    const { pode } = await sessaoDeAcessos();
    const seguido = await seguirCatalogoDosAnuncios(clienteML(), produtoId, { acompanhar: pode("tela.canaisDeVenda.mercadoLivre", "editar") });
    const tela = await lerConcorrentesML(produtoId);
    if (!tela) return { ok: false, erro: "Produto não encontrado. Ele pode ter sido excluído." };
    await marcarConcorrentesMLVistos(produtoId);
    return { ok: true, catalogos: seguido.catalogos, tela, aviso: seguido.erro ?? null };
  });
}

/**
 * "Buscar no ML" da aba Catalogo, que a aba tambem dispara sozinha ao ser aberta (pedido do dono em 26/10/2026): rele no ML
 * os anuncios do produto e procura os do dono pelo SKU, e devolve os catalogos e a tela dos concorrentes. Quem edita o canal
 * tambem faz o Rise passar a acompanhar o catalogo achado. So GET no ML.
 */
export async function buscarCatalogosDoProdutoMLAcao(produtoId) {
  const negado = await negarSemAcessos(["tela.canaisDeVenda.mercadoLivre", "ver"], ["dado.concorrentes", "ver"]);
  if (negado) return negado;
  if (!ehId(produtoId)) return PEDIDO_INVALIDO;
  return protegendo(async () => {
    const { pode } = await sessaoDeAcessos();
    const achado = await buscarCatalogosDoProduto(clienteML(), produtoId, { acompanhar: pode("tela.canaisDeVenda.mercadoLivre", "editar"), bling: clienteBling() });
    if (!achado.ok) return achado;
    const tela = await lerConcorrentesML(produtoId);
    return { ok: true, catalogos: achado.catalogos, buscadoEm: achado.buscadoEm, tela, aviso: achado.aviso };
  });
}

/** Le a tela dos concorrentes e marca como visto (os avisos passam a contar daqui). */
export async function lerConcorrentesMLAcao(produtoId) {
  const negado = await negarSemAcessos(["tela.canaisDeVenda.mercadoLivre", "ver"], ["dado.concorrentes", "ver"]);
  if (negado) return negado;
  if (!ehId(produtoId)) return PEDIDO_INVALIDO;
  return protegendo(async () => {
    const tela = await lerConcorrentesML(produtoId);
    if (!tela) return { ok: false, erro: "Produto não encontrado. Ele pode ter sido excluído." };
    await marcarConcorrentesMLVistos(produtoId);
    return { ok: true, tela };
  });
}

/** Passa a acompanhar o catalogo (ou troca de catalogo) e faz a primeira leitura. So Produto Conferido. */
export async function acompanharCatalogoMLAcao(produtoId, { catalogoId, catalogoNome } = {}) {
  const negado = await negarSemAcessos(["tela.canaisDeVenda.mercadoLivre", "editar"], ["dado.concorrentes", "ver"]);
  if (negado) return negado;
  if (!ehId(produtoId) || !ehCatalogo(catalogoId) || (catalogoNome !== undefined && typeof catalogoNome !== "string")) return PEDIDO_INVALIDO;
  return protegendo(async () => {
    const { erro } = await produtoConferido(produtoId);
    if (erro) return { ok: false, erro };
    const feito = await acompanharCatalogoML(clienteML(), produtoId, { catalogoId: catalogoId.trim(), catalogoNome: String(catalogoNome ?? "").slice(0, 200) });
    await marcarConcorrentesMLVistos(produtoId);
    return { ok: feito.ok, erro: feito.erro, tela: await lerConcorrentesML(produtoId) };
  });
}

/** "Reler agora": a mesma rotina da rodada diaria, so para este produto. */
export async function relerConcorrentesMLAcao(produtoId) {
  const negado = await negarSemAcessos(["tela.canaisDeVenda.mercadoLivre", "editar"], ["dado.concorrentes", "ver"]);
  if (negado) return negado;
  if (!ehId(produtoId)) return PEDIDO_INVALIDO;
  return protegendo(async () => {
    const feito = await relerCatalogoDoProduto(clienteML(), produtoId);
    await marcarConcorrentesMLVistos(produtoId);
    return { ok: feito.ok, erro: feito.erro, tela: await lerConcorrentesML(produtoId) };
  });
}

/** Para de acompanhar: zera o catalogo; os concorrentes ficam como ausentes (nada e apagado). */
export async function pararDeAcompanharMLAcao(produtoId) {
  const negado = await negarSemAcessos(["tela.canaisDeVenda.mercadoLivre", "editar"], ["dado.concorrentes", "ver"]);
  if (negado) return negado;
  if (!ehId(produtoId)) return PEDIDO_INVALIDO;
  return protegendo(async () => {
    await pararDeAcompanharML(produtoId);
    return { ok: true, tela: await lerConcorrentesML(produtoId) };
  });
}

// --- Ranking pelos catalogos de referencia (spec 2026-10-23-ranking-catalogos-referencia-ml-design.md) ---

/** As referencias do produto (o 1o de cada catalogo marcado), para o ranking da aba Preco e custos. */
export async function lerReferenciasMLAcao(produtoId) {
  const negado = await negarSemAcessos(["tela.canaisDeVenda.mercadoLivre", "ver"], ["dado.concorrentes", "ver"]);
  if (negado) return negado;
  if (!ehId(produtoId)) return PEDIDO_INVALIDO;
  return protegendo(async () => ({ ok: true, referencias: await lerReferenciasML(produtoId) }));
}

/** Marca um catalogo como referencia e ja le o 1o. Sem nome (ID colado), o nome vem do proprio ML. So Produto Conferido. */
export async function adicionarReferenciaMLAcao(produtoId, { catalogoId, nome } = {}) {
  const negado = await negarSemAcessos(["tela.canaisDeVenda.mercadoLivre", "editar"], ["dado.concorrentes", "ver"]);
  if (negado) return negado;
  if (!ehId(produtoId) || !ehCatalogo(catalogoId) || (nome !== undefined && typeof nome !== "string")) return PEDIDO_INVALIDO;
  return protegendo(async () => {
    const { erro } = await produtoConferido(produtoId);
    if (erro) return { ok: false, erro };
    const ml = clienteML();
    let nomeDoCatalogo = String(nome ?? "").trim();
    if (!nomeDoCatalogo) {
      const lido = await ml.get(`/products/${encodeURIComponent(catalogoId.trim())}`).catch(() => null);
      nomeDoCatalogo = lido?.ok ? String(lido.dados?.name ?? "") : "";
    }
    const feito = await adicionarReferenciaML(ml, produtoId, { catalogoId: catalogoId.trim(), nome: nomeDoCatalogo.slice(0, 200) });
    return { ok: feito.ok, erro: feito.erro, aviso: feito.aviso, referencias: await lerReferenciasML(produtoId) };
  });
}

/** Tira a referencia (e o historico dela). */
export async function removerReferenciaMLAcao(produtoId, referenciaId) {
  const negado = await negarSemAcessos(["tela.canaisDeVenda.mercadoLivre", "editar"], ["dado.concorrentes", "ver"]);
  if (negado) return negado;
  if (!ehId(produtoId) || !ehId(referenciaId)) return PEDIDO_INVALIDO;
  return protegendo(async () => {
    const feito = await removerReferenciaML(produtoId, referenciaId);
    return { ok: feito.ok, erro: feito.erro, referencias: await lerReferenciasML(produtoId) };
  });
}

/** "Reler agora" das referencias: a mesma rotina da rodada diaria, so para este produto. */
export async function relerReferenciasMLAcao(produtoId) {
  const negado = await negarSemAcessos(["tela.canaisDeVenda.mercadoLivre", "editar"], ["dado.concorrentes", "ver"]);
  if (negado) return negado;
  if (!ehId(produtoId)) return PEDIDO_INVALIDO;
  return protegendo(async () => {
    const feito = await relerReferenciasDoProduto(clienteML(), produtoId);
    const erro = feito.ok ? null : feito.erro ?? (feito.falhas > 0 ? `${feito.falhas} catálogo(s) não responderam. Os preços lidos antes ficaram.` : null);
    return { ok: feito.ok, erro, referencias: await lerReferenciasML(produtoId) };
  });
}

/**
 * "Sugerir catalogos": os mais vendidos da categoria do anuncio e a busca pelo titulo, sem o catalogo do anuncio e sem as
 * referencias que o produto ja tem, cada um com o 1o colocado. Nao grava: o dono escolhe quais entram. So GET.
 */
export async function sugerirCatalogosMLAcao(produtoId, { categoriaId, titulo } = {}) {
  const negado = await negarSemAcessos(["tela.canaisDeVenda.mercadoLivre", "ver"], ["dado.concorrentes", "ver"]);
  if (negado) return negado;
  const categoriaValida = categoriaId === undefined || categoriaId === null || categoriaId === "" || (typeof categoriaId === "string" && /^MLB\d{1,15}$/.test(categoriaId.trim()));
  if (!ehId(produtoId) || !categoriaValida || (titulo !== undefined && (typeof titulo !== "string" || titulo.length > LIMITE_DO_TERMO))) return PEDIDO_INVALIDO;
  try {
    const excluir = await catalogosUsadosDoProduto(produtoId);
    if (!excluir) return { ok: false, erro: "Produto não encontrado. Ele pode ter sido excluído." };
    const ml = clienteML();
    const catalogos = await sugerirCatalogos(ml, { categoriaId: categoriaId ? categoriaId.trim() : null, titulo: titulo ?? "", excluir, meuSellerId: await ml.usuarioId() });
    return { ok: true, catalogos };
  } catch (erro) {
    return falhaDeLeitura(erro, "sugerir catalogos");
  }
}
