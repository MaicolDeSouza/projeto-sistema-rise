import { prisma } from "@/lib/db";
import { RECUSA_DO_INSUMO, ehInsumo } from "@/lib/insumos/cadastro";
import { urlDe } from "@/lib/arquivos";
import { codigoDaComposicao, errosDaComposicao, estoqueDaComposicao, proximoCodigoDaFaixa } from "../composicao";
import { mudancasDosKits } from "@/lib/composicaoBanco";
import { custoDoKitPelasPecas, custoDoProduto } from "../custo";
import { conteudoAtualDoAnuncio, fichaDoAnuncio, mudancasDoAnuncio, prazoDoAnuncio, precoDaLojaDoAnuncio, precoDoAnuncio } from "./acompanhar";
import { ATACADO_DESLIGADO, atacadoPermitido } from "./atacado";
import { FORMATO_DA_DESCRICAO } from "./descricao";
import { descontoAdicionalValido } from "./faixas";
import { grupoDoAnuncioML, irmaoDoAnuncio, kitsParaOBloco, unidadesDoAnuncio } from "./kitsNaDescricao";
import { aplicarBannerDoKit } from "./bannerDoKit";
import { avisosDeVariosProdutos } from "./concorrentes";
import { precisaAgirNoML, seloDoEstadoML, textoDoEstadoML } from "./estadoNoML";
import { estadoDoIconeML, motivosDoProblemaML, rotuloDoIconeML, temProblemaNoIconeML } from "./icone";
import { impressaoDoConteudo } from "./impressao";
import { linkDoAnuncioML, linkDoPainelML, reutilizadoPendente, seloDoAnuncioML } from "./rotulos";
import { montarRanking } from "./ranking";
import { catalogosDeVariosProdutos } from "./referencias";
import { RascunhoMLSchema } from "./esquema";
import { fotosDoKitDosProdutos } from "./fotosDoKit";
import { descricaoDoRise, estoqueDoRise, fotosDoKitDoRise, fotosDoRise, medidasDoKit, pacoteDoRise, rascunhoInicial } from "./rascunho";
import { diasDeFeriasNoML } from "@/lib/ferias/banco";

/**
 * O rascunho do anuncio do Mercado Livre no banco: ler o contexto dos produtos, abrir um
 * rascunho novo, carregar e salvar, e listar. Fica aqui, e nao dentro das Server Actions,
 * porque as acoes, as paginas e o teste (scripts/teste-anuncios-ml.js) leem as mesmas funcoes.
 *
 * Quem so le deixa o erro de banco subir (a pagina ou a acao ja tem o aviso de banco). Quem
 * grava, `salvarRascunhoML`, devolve `{ ok, erro }`: a tela mostra o recado e mantem o que
 * esta digitado.
 *
 * Onde mora cada campo do rascunho: titulo, descricao, categoriaId (`categoriaExternaId`),
 * atributos e produtoId tem coluna em `Anuncio`; todo o resto vai no JSON `dados`.
 */

const CANAL = "MERCADO_LIVRE";
const POR_PAGINA = 100;

const numero = (valor) => (valor === null || valor === undefined ? null : Number(valor));

/** Itens como conjunto de {produto, quantidade}: a mesma composicao em qualquer ordem. */
function assinaturaDosItens(itens) {
  return (Array.isArray(itens) ? itens : []).map((item) => `${item?.produtoId}:${Number(item?.quantidade)}`).sort().join("|");
}

/**
 * Contexto de produto por id (o que `rascunho.js` e `validacao.js` leem), com Decimal ja em
 * Number. Id que nao existe fica de fora do resultado.
 */
export async function contextoDosProdutos(ids) {
  const lista = [...new Set((Array.isArray(ids) ? ids : []).filter(Boolean))];
  if (lista.length === 0) return {};

  const produtos = await prisma.produto.findMany({
    where: { id: { in: lista } },
    select: {
      id: true, sku: true, tituloBase: true, descricaoBase: true, marca: true, modelo: true, ean: true,
      conferido: true, blingId: true, precoVenda: true, estoque: true,
      pesoKg: true, alturaCm: true, larguraCm: true, comprimentoCm: true, garantiaMeses: true,
      custo: true, pecasProprias: true, fornecedorRascunho: true, tipo: true,
      fornecedores: { select: { padrao: true, precoCusto: true } },
      // As pecas do produto kit do cadastro (22/11/2026): o custo dele e o delas (`custoDoKitPelasPecas`).
      componentes: { select: { quantidade: true, componente: { select: { custo: true, pecasProprias: true, fornecedorRascunho: true, fornecedores: { select: { padrao: true, precoCusto: true } } } } } },
      arquivos: { where: { tipo: "IMAGEM", papel: "FOTO" }, orderBy: [{ ordem: "asc" }, { criadoEm: "asc" }], select: { id: true, arquivo: true, principal: true, criadoEm: true } },
    },
  });

  // As fotos proprias dos anuncios de kit (papel KIT, 27/10/2026): a aba Imagens do kit as oferece junto das dos itens.
  const doKit = await fotosDoKitDosProdutos(produtos);

  return Object.fromEntries(
    produtos.map((p) => [
      p.id,
      {
        id: p.id,
        sku: p.sku,
        tituloBase: p.tituloBase,
        descricaoBase: p.descricaoBase,
        marca: p.marca,
        modelo: p.modelo,
        ean: p.ean,
        conferido: p.conferido,
        blingId: p.blingId,
        precoVenda: numero(p.precoVenda),
        estoque: p.estoque,
        pesoKg: numero(p.pesoKg),
        alturaCm: numero(p.alturaCm),
        larguraCm: numero(p.larguraCm),
        comprimentoCm: numero(p.comprimentoCm),
        // A garantia do produto base vai ao ML nos termos de venda (26/10/2026); no anuncio e so leitura.
        garantiaMeses: p.garantiaMeses ?? null,
        custo:
          p.tipo === "COMPOSICAO"
            ? custoDoKitPelasPecas(p.componentes)
            : custoDoProduto({ fornecedores: p.fornecedores, fornecedorRascunho: p.fornecedorRascunho, custo: p.custo, pecasProprias: p.pecasProprias }),
        // `arquivo` e o nome no disco: a impressao do anuncio publicado compara as fotos por ele (acompanhar.js).
        // `criadoEm`: a foto nova do produto entra no kit (`fotosDoKitDoRise`, 28/10/2026).
        imagens: p.arquivos.map((a) => ({ id: a.id, arquivo: a.arquivo, url: urlDe(p.sku, "IMAGEM", a.arquivo), principal: a.principal, criadoEm: a.criadoEm.toISOString() })),
        fotosDoKit: doKit[p.id] ?? [],
      },
    ]),
  );
}

const aindaNaoConferido = (sku) => `O produto ${sku} ainda não foi Conferido. Só produto Conferido vira anúncio.`;

/** Acha um produto pelo codigo (SKU, igual) para abrir ou compor um anuncio. */
export async function buscarProdutoParaAnuncio(codigo) {
  const sku = String(codigo ?? "").trim();
  if (!sku) return { ok: false, erro: "Informe o código do produto." };

  const achado = await prisma.produto.findUnique({ where: { sku }, select: { id: true } });
  if (!achado) return { ok: false, erro: `Nenhum produto com o código ${sku}.` };

  if (await ehInsumo(achado.id)) return { ok: false, erro: RECUSA_DO_INSUMO };
  const produto = (await contextoDosProdutos([achado.id]))[achado.id];
  if (!produto.conferido) return { ok: false, erro: aindaNaoConferido(produto.sku) };
  return { ok: true, produto };
}

/**
 * Rascunho de um anuncio novo. Nao grava nada: so o Salvar cria o anuncio. `composicao` so na proposta do "kit de N" no ML
 * (28/10/2026): o kit do proprio produto, montado como o editor monta.
 */
export async function novoRascunhoML(produtoId, { composicao = null } = {}) {
  const produtos = await contextoDosProdutos([produtoId]);
  const principal = produtos[produtoId];
  if (!principal) return { ok: false, erro: "Produto não encontrado." };
  if (await ehInsumo(produtoId)) return { ok: false, erro: RECUSA_DO_INSUMO };
  if (!principal.conferido) return { ok: false, erro: aindaNaoConferido(principal.sku) };

  // Os anuncios do produto que ja estao no ML: a previa da descricao do anuncio novo ja mostra o bloco dos kits.
  const kitsDoProduto = (await irmaosDosProdutosML([produtoId])).get(produtoId) ?? [];
  const rascunho = rascunhoInicial({ principal, produtosPorId: produtos, composicao });
  // Com o bloco dos kits na descricao, o anuncio novo ja nasce com a imagem "Compre em kit" como 3a foto (27/11/2026).
  const temBloco = kitsParaOBloco({ unidades: unidadesDoAnuncio(rascunho), preco: rascunho.preco, irmaos: kitsDoProduto }).length > 0;
  rascunho.imagens = aplicarBannerDoKit(rascunho.imagens, { temBloco, escolha: null });
  return { ok: true, rascunho, contexto: { produtos, codigoEmUso: null, kitsDoProduto } };
}

// Anuncio sem `dados` (gravado por fora do editor) abre com o que falta em branco, e nao quebra a tela.
export function rascunhoDoAnuncio(anuncio) {
  const dados = anuncio.dados ?? {};
  return {
    produtoId: anuncio.produtoId,
    titulo: anuncio.titulo ?? "",
    familyName: dados.familyName ?? "",
    tipoAnuncio: dados.tipoAnuncio ?? "gold_special",
    condicao: dados.condicao ?? "new",
    // Anuncio gravado antes do campo (26/10/2026) abre com o padrao: pronta entrega desde 08/11/2026 (era 1 dia).
    prazoDisponibilidadeDias: dados.prazoDisponibilidadeDias ?? 0,
    categoriaId: anuncio.categoriaExternaId ?? null,
    categoriaNome: dados.categoriaNome ?? null,
    preco: dados.preco ?? null,
    estoque: dados.estoque ?? null,
    imagens: dados.imagens ?? [],
    descricao: anuncio.descricao ?? "",
    descricaoEditada: dados.descricaoEditada === true,
    fotosReordenadas: dados.fotosReordenadas === true,
    // A imagem "Compre em kit" (27/11/2026, `bannerDoKit.js`): null = automatica; false/true = o dono tirou/incluiu.
    bannerKit: typeof dados.bannerKit === "boolean" ? dados.bannerKit : null,
    // Kit: quando o dono salvou as fotos pela ultima vez (28/10/2026). Kit salvo antes do campo: a criacao do anuncio.
    fotosVistasEm: dados.composicao ? (dados.fotosVistasEm ?? (anuncio.criadoEm ? new Date(anuncio.criadoEm).toISOString() : null)) : null,
    atributos: anuncio.atributos ?? {},
    // `logistica` e da fase 2: o anuncio gravado antes dela abre com o padrao da conta.
    envio: { pesoKg: null, alturaCm: null, larguraCm: null, comprimentoCm: null, modo: "me2", logistica: "xd_drop_off", freteGratis: false, retirada: false, ...dados.envio },
    composicao: dados.composicao ?? null,
    // Anuncio gravado antes do campo (08/11/2026) abre com o atacado DESLIGADO (regra 3 da spec): ligar e decisao do dono.
    // Kit sempre desligado (09/11/2026, `atacadoPermitido`): o kit no ar com faixas acende o "!" e o Enviar as apaga.
    atacado: atacadoPermitido({ composicao: dados.composicao }) ? (dados.atacado ?? ATACADO_DESLIGADO()) : ATACADO_DESLIGADO(),
    // Desconto adicional (20/11/2026): o anuncio gravado antes do campo abre em 0%.
    descontoAdicional: descontoAdicionalValido(dados.descontoAdicional),
  };
}

const SITUACOES_PUBLICADAS = new Set(["ATIVA", "PAUSADA"]);

/**
 * Os anuncios do ML de cada produto que podem entrar no bloco "Compre em kit e economize" dos outros (spec 2026-11-20):
 * `Map<produtoId, irmao[]>`, com o proprio anuncio de 1 unidade e os kits `{sku}_{N}` publicados e nao encerrados
 * (`irmaoDoAnuncio`). Uma consulta para todos os produtos pedidos; quem escolhe os kits de cada anuncio e `kitsParaOBloco`.
 */
export async function irmaosDosProdutosML(produtoIds) {
  const ids = [...new Set((Array.isArray(produtoIds) ? produtoIds : []).filter((id) => typeof id === "string" && id !== ""))];
  const porProduto = new Map(ids.map((id) => [id, []]));
  if (ids.length === 0) return porProduto;
  const anuncios = await prisma.anuncio.findMany({
    where: { canal: CANAL, status: "PUBLICADO", produtoId: { in: ids } },
    select: { produtoId: true, status: true, situacaoCanal: true, idExterno: true, urlExterna: true, dados: true },
  });
  for (const anuncio of anuncios) {
    const irmao = irmaoDoAnuncio(anuncio);
    if (irmao) porProduto.get(anuncio.produtoId)?.push(irmao);
  }
  return porProduto;
}

/**
 * O anuncio publicado (ativo ou pausado) cuja descricao ainda nao foi ao ML no formato novo (boas-vindas, sem garantia,
 * bloco dos kits): nao acompanha os kits e aparece no filtro "Descricao no formato antigo" da lista. Um Sincronizar o converte.
 */
export function descricaoNoFormatoAntigo(anuncio) {
  return anuncio?.status === "PUBLICADO" && SITUACOES_PUBLICADAS.has(anuncio.situacaoCanal) && anuncio.dados?.publicacao?.enviado?.formato !== FORMATO_DA_DESCRICAO;
}

/**
 * O que mudou no produto desde o ultimo envio, por anuncio PUBLICADO (ativo ou pausado) do ML: `Map<anuncioId,
 * { partes, naoConferido }>` (spec 2026-10-24). So banco: uma leitura de contexto para todos os produtos (principal e
 * pecas do kit), para a lista de Produtos nao chamar o ML. `anuncios` precisa de `id`, `canal`, `status`,
 * `situacaoCanal`, `produtoId` e `dados`.
 */
export async function mudancasDosAnunciosML(anuncios) {
  const publicados = (Array.isArray(anuncios) ? anuncios : []).filter(
    (anuncio) => anuncio?.canal === CANAL && anuncio.status === "PUBLICADO" && SITUACOES_PUBLICADAS.has(anuncio.situacaoCanal),
  );
  const resultado = new Map();
  if (publicados.length === 0) return resultado;
  // A ficha (preco e ficha acompanham o anuncio desde 24/10/2026) mora na coluna `atributos`, que a lista de Produtos
  // nao seleciona: lida aqui, numa consulta so, em vez de depender do `select` de quem chama.
  // A `descricao` tambem (22/11/2026, o kit 901202_2): o texto EDITADO do kit mora nessa coluna, que o popup do produto e a
  // lista nao selecionam; sem ela o kit editado comparava um texto vazio e o "!" da descricao nao apagava nem sincronizando.
  const fichas = new Map(
    (await prisma.anuncio.findMany({ where: { id: { in: publicados.map((anuncio) => anuncio.id) } }, select: { id: true, atributos: true, criadoEm: true, descricao: true } })).map((linha) => [linha.id, linha]),
  );
  // A criacao do anuncio e a base das fotos do kit salvo antes de `fotosVistasEm` (28/10/2026); a lista de Produtos nao a seleciona.
  const rascunhos = publicados.map((anuncio) => [
    anuncio,
    rascunhoDoAnuncio({
      ...anuncio,
      atributos: anuncio.atributos ?? fichas.get(anuncio.id)?.atributos ?? {},
      criadoEm: anuncio.criadoEm ?? fichas.get(anuncio.id)?.criadoEm,
      descricao: anuncio.descricao ?? fichas.get(anuncio.id)?.descricao,
    }),
  ]);
  const ids = rascunhos.flatMap(([, rascunho]) => [rascunho.produtoId, ...(rascunho.composicao?.itens ?? []).map((item) => item.produtoId)]);
  // Os anuncios irmaos de cada produto, para a parte `kits` (o bloco da descricao, spec 2026-11-20).
  const [produtos, irmaos] = await Promise.all([contextoDosProdutos(ids), irmaosDosProdutosML(publicados.map((anuncio) => anuncio.produtoId))]);
  for (const [anuncio, rascunho] of rascunhos) {
    const atual = impressaoDoConteudo(conteudoAtualDoAnuncio(rascunho, produtos, irmaos.get(anuncio.produtoId) ?? []));
    resultado.set(anuncio.id, mudancasDoAnuncio(anuncio.dados?.publicacao?.enviado ?? null, atual));
  }
  return resultado;
}

/**
 * Abre um anuncio do Mercado Livre para editar. Produto que deixou de ser Conferido nao
 * impede abrir: a validacao o aponta, e quem recusa e o Salvar.
 */
export async function carregarAnuncioML(id) {
  const naoAchou = { ok: false, erro: "Anúncio não encontrado." };
  // `where: { id: undefined }` o Prisma le como "sem filtro": um id ausente nao pode chegar la.
  if (typeof id !== "string" || id === "") return naoAchou;
  const anuncio = await prisma.anuncio.findFirst({ where: { id, canal: CANAL } });
  if (!anuncio) return naoAchou;

  const rascunho = rascunhoDoAnuncio(anuncio);
  const { composicao } = rascunho;
  const idsDosProdutos = [rascunho.produtoId, ...(composicao?.itens ?? []).map((item) => item.produtoId)];
  const produtos = await contextoDosProdutos(idsDosProdutos);
  // Os outros anuncios do produto no ML: o bloco "Compre em kit e economize" da descricao e o aviso do kit (spec 2026-11-20).
  const kitsDoProduto = (await irmaosDosProdutosML([rascunho.produtoId])).get(rascunho.produtoId) ?? [];
  const emUso = composicao ? await codigoEmUso(composicao.codigo, { anuncioId: anuncio.id, itens: composicao.itens }) : null;
  // O estoque gravado e o de quando o rascunho foi salvo: abrir (e publicar, que abre por aqui) usa o de agora.
  rascunho.estoque = estoqueDoRise(rascunho, produtos) ?? rascunho.estoque;
  rascunho.descricao = descricaoDoRise(rascunho, produtos) ?? rascunho.descricao;
  rascunho.imagens = fotosDoRise(rascunho, produtos) ?? fotosDoKitDoRise(rascunho, produtos) ?? rascunho.imagens;
  // A imagem "Compre em kit" como 3a foto do anuncio que tem o bloco dos kits na descricao (27/11/2026). So no que ainda nao
  // foi publicado (decisao do dono); o Publicar abre por aqui, entao a proposta salva sem abrir o editor tambem a recebe.
  if (anuncio.status !== "PUBLICADO") {
    const temBloco = kitsParaOBloco({ unidades: unidadesDoAnuncio(rascunho), preco: rascunho.preco, irmaos: kitsDoProduto }).length > 0;
    rascunho.imagens = aplicarBannerDoKit(rascunho.imagens, { temBloco, escolha: rascunho.bannerKit });
  }
  // Peso e medidas do anuncio simples: os do produto (26/10/2026, no molde da LI).
  const pacote = pacoteDoRise(rascunho, produtos);
  if (pacote) rascunho.envio = { ...rascunho.envio, ...pacote };
  // Kit ainda nao publicado: as medidas que ainda sao as de UMA unidade do principal passam a ser as do kit (27/10/2026).
  else if (composicao && anuncio.status !== "PUBLICADO") rascunho.envio = medidasDoKit(rascunho.envio, composicao, produtos);
  // Anuncio publicado: o que mudou no produto desde o ultimo envio (a faixa "Enviar mudancas ao ML" do editor).
  const mudancas =
    anuncio.status === "PUBLICADO"
      ? mudancasDoAnuncio(anuncio.dados?.publicacao?.enviado ?? null, impressaoDoConteudo(conteudoAtualDoAnuncio(rascunho, produtos, kitsDoProduto)))
      : null;

  return {
    ok: true,
    anuncioId: anuncio.id,
    status: anuncio.status,
    rascunho,
    // A proposta de anuncio (spec 2026-10-23) vai no contexto: a tela mostra as marcas, o relatorio e os catalogos sugeridos.
    // `feriasDias`: o prazo de hoje das Ferias da loja (0 fora delas), que o Publicar e o Enviar mudancas levam ao ML.
    contexto: { produtos, codigoEmUso: emUso, proposta: anuncio.dados?.proposta ?? null, kitsDoProduto, feriasDias: await diasDeFeriasNoML() },
    publicacao: anuncio.dados?.publicacao ?? null,
    mudancas,
    // A descricao deste publicado ainda esta no ML no formato de antes de 20/11/2026: a aba Descricao avisa.
    formatoAntigo: descricaoNoFormatoAntigo(anuncio),
    idExterno: anuncio.idExterno ?? null,
    urlExterna: anuncio.urlExterna ?? null,
  };
}

/**
 * Clonar um anuncio (pedido do dono em 22/10/2026): um rascunho NOVO, igual ao anuncio, do mesmo produto, para publicar
 * como outro tipo, virar kit etc. Nao grava: so o Salvar cria o anuncio. Nada da publicacao vai junto (status, MLB,
 * etapas), nem o vinculo do kit com o Bling (o Publicar reaproveita o kit do Bling quando as pecas sao as mesmas). O
 * codigo do kit fica: o Classico e o Premium do mesmo kit dividem o produto do Bling, e `codigoEmUso` aceita isso.
 */
export async function clonarRascunhoML(id) {
  const carregado = await carregarAnuncioML(id);
  if (!carregado.ok) return carregado;
  const { rascunho, contexto } = carregado;
  const composicao = rascunho.composicao ? { ...rascunho.composicao, blingProdutoId: null } : null;
  const emUso = composicao ? await codigoEmUso(composicao.codigo, { anuncioId: null, itens: composicao.itens }) : null;
  const principal = contexto.produtos[rascunho.produtoId];
  return {
    ok: true,
    rascunho: { ...rascunho, composicao },
    contexto: { ...contexto, codigoEmUso: emUso },
    origem: { id: carregado.anuncioId, codigo: composicao?.codigo || principal?.sku || "", titulo: rascunho.titulo, idExterno: carregado.idExterno },
  };
}

/**
 * Quem ja usa o codigo do kit, ou `null` se esta livre. O codigo e o SKU do kit no Bling, entao
 * nao pode ser o de um produto do cadastro. Em outro anuncio so e aceito com a MESMA composicao
 * (o Classico e o Premium do mesmo kit dividem o produto do Bling); `anuncioId` e o anuncio que
 * esta sendo salvo, que nao conta contra si mesmo.
 */
export async function codigoEmUso(codigo, { anuncioId, itens }) {
  const alvo = String(codigo ?? "").trim();
  if (!alvo) return null;

  const produto = await prisma.produto.findUnique({ where: { sku: alvo }, select: { sku: true } });
  if (produto) return `o produto ${produto.sku} do cadastro`;

  const comOMesmoCodigo = await prisma.anuncio.findMany({
    where: {
      canal: CANAL,
      dados: { path: ["composicao", "codigo"], equals: alvo },
      ...(typeof anuncioId === "string" && anuncioId ? { id: { not: anuncioId } } : {}),
    },
    select: { titulo: true, dados: true },
  });
  const minha = assinaturaDosItens(itens);
  const outra = comOMesmoCodigo.find((anuncio) => assinaturaDosItens(anuncio.dados.composicao.itens) !== minha);
  return outra ? `o anúncio "${outra.titulo || "sem título"}" com outra composição` : null;
}

/**
 * Proximo codigo livre da faixa 25xxxx para um kit novo. Conta os SKUs dos produtos e os
 * codigos de kit dos anuncios, que ainda nao existem no cadastro.
 */
export async function sugerirCodigoDeKit() {
  const [produtos, anuncios] = await Promise.all([
    prisma.produto.findMany({ where: { sku: { startsWith: "25" } }, select: { sku: true } }),
    prisma.anuncio.findMany({ where: { canal: CANAL }, select: { dados: true } }),
  ]);
  return proximoCodigoDaFaixa([...produtos.map((p) => p.sku), ...anuncios.map((a) => a.dados?.composicao?.codigo)]);
}

/**
 * Por que a publicacao impede salvar (ou `null`): durante a publicacao o rascunho mudaria o que esta
 * sendo enviado, e depois que o item existe no ML (pausado) o rascunho ja nao e o que esta la: so
 * "Retomar publicacao" segue dali.
 */
function recusaDaPublicacao(anuncio) {
  if (anuncio?.status === "PUBLICANDO") return "Publicação em andamento: espere terminar.";
  if (anuncio?.dados?.publicacao?.itemId) return "O anúncio já existe no Mercado Livre (pausado). Use Retomar publicação.";
  return null;
}

const PUBLICACAO_VAZIA = {
  feitas: [],
  fotos: {},
  itemId: null,
  permalink: null,
  statusML: null,
  blingKitId: null,
  blingAnuncioId: null,
  incerta: false,
  erro: null,
  etapaComErro: null,
};

/** O anuncio do ML e o estado da publicacao dele (`null` enquanto nunca foi publicado). */
export async function lerPublicacao(anuncioId) {
  if (typeof anuncioId !== "string" || anuncioId === "") return { anuncio: null, publicacao: null };
  const anuncio = await prisma.anuncio.findFirst({ where: { id: anuncioId, canal: CANAL } });
  return { anuncio, publicacao: anuncio?.dados?.publicacao ?? null };
}

/**
 * Grava o estado da publicacao (`dados.publicacao`), com a linha do anuncio travada (`FOR UPDATE`):
 * le `dados` de novo, mescla `parcial` (as listas sao trocadas; as fotos sao somadas, uma a uma, para a
 * queda no meio do envio nao perder as que ja subiram) e grava junto as `colunas` do anuncio (`status`,
 * `situacaoCanal`, `idExterno`, `urlExterna`, `erro`, `publicadoEm`, `payloadEnviado`).
 * `opcoes.blingProdutoId` grava o id do kit no Bling dentro de `dados.composicao`. Lanca se o anuncio
 * nao existe (a publicacao para ai).
 */
/**
 * O dono abriu o anuncio: o aviso de que ele entrou, saiu ou trocou de catalogo (`estadoML.catalogoAviso`, 25/10/2026) foi
 * visto e o "!" apaga. Le e grava sob a trava da linha, porque o worker regrava o `estadoML` na mesma hora.
 * @returns {Promise<boolean>} se havia aviso para marcar
 */
export async function marcarCatalogoVistoML(anuncioId) {
  if (typeof anuncioId !== "string" || anuncioId === "") return false;
  return prisma.$transaction(async (tx) => {
    const travado = await tx.$queryRaw`SELECT id FROM "Anuncio" WHERE id = ${anuncioId} FOR UPDATE`;
    if (travado.length === 0) return false;
    const { dados } = await tx.anuncio.findUnique({ where: { id: anuncioId }, select: { dados: true } });
    const estadoML = dados?.publicacao?.estadoML;
    if (!estadoML?.catalogoAviso || estadoML.catalogoAviso.visto) return false;
    const publicacao = { ...dados.publicacao, estadoML: { ...estadoML, catalogoAviso: { ...estadoML.catalogoAviso, visto: true } } };
    await tx.anuncio.update({ where: { id: anuncioId }, data: { dados: { ...dados, publicacao } } });
    return true;
  });
}

export async function gravarPublicacao(anuncioId, parcial = {}, colunas = {}, opcoes = {}) {
  if (typeof anuncioId !== "string" || anuncioId === "") throw new Error("Anúncio inválido.");
  return prisma.$transaction(async (tx) => {
    const travado = await tx.$queryRaw`SELECT id FROM "Anuncio" WHERE id = ${anuncioId} FOR UPDATE`;
    if (travado.length === 0) throw new Error("Anúncio não encontrado.");
    const { dados } = await tx.anuncio.findUnique({ where: { id: anuncioId }, select: { dados: true } });
    const anterior = { ...PUBLICACAO_VAZIA, ...(dados?.publicacao ?? {}) };
    const publicacao = {
      ...anterior,
      ...parcial,
      fotos: { ...anterior.fotos, ...(parcial?.fotos ?? {}) },
      atualizadoEm: new Date().toISOString(),
    };
    const novos = { ...(dados ?? {}), publicacao };
    if (opcoes.blingProdutoId !== undefined && novos.composicao) novos.composicao = { ...novos.composicao, blingProdutoId: opcoes.blingProdutoId };
    // O atacado que o ML gravou (08/11/2026): os % da recomendacao entram no rascunho, para ele e a impressao ficarem iguais.
    if (opcoes.atacado !== undefined) novos.atacado = opcoes.atacado;
    // A proposta de anuncio (spec 2026-10-23) sai no Publicar que deu certo, nesta mesma gravacao: o "P" do icone some.
    if (opcoes.apagarProposta) delete novos.proposta;
    await tx.anuncio.update({ where: { id: anuncioId }, data: { ...colunas, dados: novos } });
    return publicacao;
  });
}

/**
 * Salvar do anuncio PUBLICADO (pedido do dono em 24/10/2026): so o preco e a ficha tecnica mudam por aqui; o resto do
 * que a tela mandar e ignorado (titulo, categoria, tipo e envio ficam como foram publicados). Nada vai ao ML: o "!" acende
 * pela diferenca com a impressao, e o "Enviar mudancas ao ML" leva.
 *
 * Impressao de antes de 24/10/2026 (sem preco ou ficha): grava, na mesma transacao, o preco e a ficha DE ANTES como base
 * (o anuncio publicado estava travado, entao o que estava no rascunho e o que esta no ML). Sem isso a mudanca nunca
 * acenderia o "!".
 * @returns {Promise<{ ok: boolean, erro?: string }>}
 */
export async function salvarPublicadoML(anuncioId, entrada) {
  if (typeof anuncioId !== "string" || anuncioId === "") return { ok: false, erro: "Anúncio inválido." };
  const preco = typeof entrada?.preco === "number" ? entrada.preco : Number.NaN;
  if (!Number.isFinite(preco) || preco <= 0 || preco > 10_000_000) return { ok: false, erro: "Informe um preço de venda maior que zero." };
  const atributos = RascunhoMLSchema.shape.atributos.safeParse(entrada?.atributos ?? {});
  if (!atributos.success) return { ok: false, erro: "A ficha técnica veio em um formato inválido. Recarregue a página." };
  // O que mais se edita depois de publicado (28/10/2026): o prazo, as fotos (no simples so a ordem) e, no kit, a descricao.
  // Campo que nao veio (tela aberta antes disso) fica como estava.
  const prazo = RascunhoMLSchema.shape.prazoDisponibilidadeDias.safeParse(entrada?.prazoDisponibilidadeDias);
  const imagens = RascunhoMLSchema.shape.imagens.safeParse(entrada?.imagens);
  const descricao = RascunhoMLSchema.shape.descricao.safeParse(entrada?.descricao);
  // Precos de atacado (08/11/2026): formato invalido fica como estava, como o prazo e as fotos.
  const atacado = RascunhoMLSchema.shape.atacado.safeParse(entrada?.atacado);
  // Desconto adicional (20/11/2026): a tela aberta antes do campo nao o manda, e valor invalido fica como estava.
  const desconto = RascunhoMLSchema.shape.descontoAdicional.safeParse(entrada?.descontoAdicional);
  try {
    // As fotos do kit na impressao precisam dos nomes de arquivo (contexto dos produtos): lidos antes da trava.
    const linha = await prisma.anuncio.findUnique({ where: { id: anuncioId }, select: { dados: true, produtoId: true } });
    const idsDosProdutos = [linha?.produtoId, ...((linha?.dados?.composicao?.itens ?? []).map((item) => item.produtoId))].filter(Boolean);
    // Desde 08/11/2026 o contexto vale tambem para o simples: a base do preco da loja le o preco de venda do produto.
    const produtos = linha ? await contextoDosProdutos(idsDosProdutos) : null;
    return await prisma.$transaction(async (tx) => {
      const travado = await tx.$queryRaw`SELECT id FROM "Anuncio" WHERE id = ${anuncioId} FOR UPDATE`;
      if (travado.length === 0) return { ok: false, erro: "Anúncio não encontrado." };
      const anuncio = await tx.anuncio.findUnique({ where: { id: anuncioId } });
      if (!anuncio || anuncio.canal !== CANAL) return { ok: false, erro: "Anúncio não encontrado." };
      if (anuncio.status !== "PUBLICADO") return { ok: false, erro: "Só o anúncio publicado é salvo por aqui." };

      const dados = anuncio.dados ?? {};
      const kit = Boolean(dados.composicao);
      const publicacao = dados.publicacao ?? {};
      const enviado = publicacao.enviado ?? null;
      const anterior = rascunhoDoAnuncio(anuncio);
      // A base de antes, para as partes que a impressao ainda nao tem (o "!" so acende pelo que mudar daqui em diante).
      const base = {};
      if (!enviado || !Object.hasOwn(enviado, "preco")) base.preco = precoDoAnuncio(anterior);
      if (!enviado || !Object.hasOwn(enviado, "ficha")) base.ficha = fichaDoAnuncio(anterior);
      if (!enviado || !Object.hasOwn(enviado, "prazo")) base.prazo = prazoDoAnuncio(anterior);
      // Menos no kit REAPROVEITADO: o ML tem as fotos antigas do anuncio, que o Rise nunca mandou. Gravar a base aqui as dava
      // por enviadas e o Enviar mudancas nao mandava nenhuma (910207_20, 09/11/2026: a 5a foto nunca chegou ao ML).
      if (kit && produtos && !publicacao.reaproveitado && (!enviado || enviado.fotos === null || enviado.fotos === undefined)) base.fotos = conteudoAtualDoAnuncio(anterior, produtos).fotos;
      // O preco da loja (08/11/2026): o anuncio publicado antes da regra ganha a base de agora no primeiro Salvar.
      if (produtos && (!enviado || !Object.hasOwn(enviado, "precoDaLoja"))) base.precoDaLoja = precoDaLojaDoAnuncio(anterior, produtos);
      // O anuncio publicado antes do atacado nao tem faixas no ML: a base e "desligado", e o que o dono ligar aqui acende o "!".
      if (!enviado || !Object.hasOwn(enviado, "atacado")) base.atacado = { ligado: false, faixas: [] };
      const novaPublicacao = Object.keys(base).length > 0 ? { ...publicacao, enviado: { ...(enviado ?? {}), ...base } } : publicacao;

      const novosDados = { ...dados, preco, publicacao: novaPublicacao };
      if (prazo.success && entrada?.prazoDisponibilidadeDias !== undefined) novosDados.prazoDisponibilidadeDias = prazo.data;
      if (atacado.success && atacado.data !== undefined) novosDados.atacado = kit ? ATACADO_DESLIGADO() : atacado.data;
      if (desconto.success && entrada?.descontoAdicional !== undefined) novosDados.descontoAdicional = desconto.data;
      if (imagens.success) {
        novosDados.imagens = imagens.data;
        if (!kit) novosDados.fotosReordenadas = entrada?.fotosReordenadas === true;
        // Kit: as fotos que existem agora foram vistas; so a que chegar depois entra sozinha (`fotosDoKitDoRise`).
        else novosDados.fotosVistasEm = new Date().toISOString();
      }
      const colunas = { atributos: atributos.data };
      if (kit && descricao.success) {
        colunas.descricao = descricao.data;
        novosDados.descricaoEditada = entrada?.descricaoEditada === true;
      }
      await tx.anuncio.update({ where: { id: anuncioId }, data: { ...colunas, dados: novosDados } });
      return { ok: true };
    });
  } catch (erro) {
    console.error("[canais de venda]", erro);
    return { ok: false, erro: "Não foi possível salvar. Tente de novo." };
  }
}

/**
 * Salva o rascunho: cria o anuncio (`anuncioId` nulo) ou atualiza o que ja existe. Problema da
 * validacao (titulo longo, preco em branco...) NAO impede salvar, e rascunho incompleto e
 * permitido. O que o servidor recusa e o que a tela nao tem como garantir: formato quebrado,
 * produto excluido ou fora do Conferido, composicao ruim e codigo de kit de outro.
 */
export async function salvarRascunhoML(anuncioId, entrada) {
  const lido = RascunhoMLSchema.safeParse(entrada);
  if (!lido.success) return { ok: false, erro: "O rascunho chegou incompleto. Recarregue a tela." };
  const rascunho = lido.data;
  const itens = rascunho.composicao?.itens ?? [];
  // O produto do anuncio e o primeiro item do kit. A tela ja faz isso, mas o servidor nao depende dela.
  if (itens[0]?.produtoId) rascunho.produtoId = itens[0].produtoId;

  try {
    let existente = null;
    if (anuncioId !== null) {
      if (typeof anuncioId === "string" && anuncioId !== "") {
        existente = await prisma.anuncio.findUnique({ where: { id: anuncioId }, select: { canal: true, status: true, dados: true } });
      }
      if (!existente) return { ok: false, erro: "Anúncio não encontrado." };
      // Anuncio publicado so muda pelo fluxo de publicacao (fase 3).
      if (existente.canal !== CANAL || existente.status === "PUBLICADO") return { ok: false, erro: "Este anúncio não pode ser alterado aqui." };
      const recusa = recusaDaPublicacao(existente);
      if (recusa) return { ok: false, erro: recusa };
    }

    const ids = [...new Set([rascunho.produtoId, ...itens.map((item) => item.produtoId)].filter(Boolean))];
    const encontrados = new Map((await prisma.produto.findMany({ where: { id: { in: ids } }, select: { id: true, sku: true, conferido: true, insumo: true, estoque: true, tituloBase: true, descricaoBase: true } })).map((p) => [p.id, p]));
    for (const id of ids) {
      const produto = encontrados.get(id);
      if (!produto) return { ok: false, erro: rascunho.composicao ? "Um dos produtos da composição foi excluído." : "O produto do anúncio foi excluído." };
      if (produto.insumo) return { ok: false, erro: RECUSA_DO_INSUMO };
      if (!produto.conferido) return { ok: false, erro: `O produto ${produto.sku} não está mais Conferido. Confira o cadastro antes de salvar o anúncio.` };
    }

    if (rascunho.composicao) {
      const composicao = { ...rascunho.composicao, codigo: rascunho.composicao.codigo.trim() };
      // Kit de um produto so tem um codigo certo, `{sku}_{N}`: o que veio da tela nao vale.
      if (itens.length === 1) composicao.codigo = codigoDaComposicao(encontrados.get(itens[0].produtoId)?.sku, itens[0].quantidade);
      const erros = errosDaComposicao(itens);
      if (erros.length > 0) return { ok: false, erro: erros.join(" ") };

      // A quantidade pode chegar como texto ("3"); gravada, e sempre numero.
      composicao.itens = itens.map(({ produtoId, quantidade }) => ({ produtoId, quantidade: Number(quantidade) }));
      // O vinculo com o Bling e do servidor (a publicacao, na fase 3, o grava): o que vem da tela nao vale.
      // Anuncio novo nasce sem vinculo. Na atualizacao ele fica enquanto o codigo do kit for o mesmo; com outro
      // codigo e outro kit, e o vinculo antigo apontaria para o produto errado do Bling. Sem isso, um editor
      // desatualizado apagaria o vinculo e a nova tentativa criaria o kit em duplicidade.
      const guardada = existente?.dados?.composicao;
      composicao.blingProdutoId = guardada && String(guardada.codigo ?? "").trim() === composicao.codigo ? (guardada.blingProdutoId ?? null) : null;
      const emUso = await codigoEmUso(composicao.codigo, { anuncioId, itens: composicao.itens });
      if (emUso) return { ok: false, erro: `O código ${composicao.codigo} já está em uso: ${emUso}.` };
      rascunho.composicao = composicao;
    }

    // Estoque e descricao que a tela manda nao valem: sao sempre os do Rise (o produto, ou o que as pecas do kit montam).
    const doRise = Object.fromEntries(encontrados);
    rascunho.estoque = estoqueDoRise(rascunho, doRise);
    rascunho.descricao = descricaoDoRise(rascunho, doRise) ?? rascunho.descricao;
    // As fotos do anuncio simples tambem: as validadas do produto, na ordem (spec 2026-10-24, "igual a LI"). O kit
    // continua com as que o dono escolheu entre as das pecas.
    if (!rascunho.composicao) {
      const doProduto = await contextoDosProdutos([rascunho.produtoId]);
      rascunho.imagens = fotosDoRise(rascunho, doProduto) ?? rascunho.imagens;
      // Peso e medidas tambem (26/10/2026): a tela so os mostra; o que ela mandar nao vale.
      const pacote = pacoteDoRise(rascunho, doProduto);
      if (pacote) rascunho.envio = { ...rascunho.envio, ...pacote };
    }
    // Kit: as fotos que existem agora foram vistas; so a que chegar depois entra sozinha (`fotosDoKitDoRise`, 28/10/2026).
    // O que a tela manda nesse campo nao vale.
    rascunho.fotosVistasEm = rascunho.composicao ? new Date().toISOString() : null;
    // Kit nao tem atacado (09/11/2026, `atacadoPermitido`): o que a tela mandar ligado nao vale.
    if (!atacadoPermitido(rascunho)) rascunho.atacado = ATACADO_DESLIGADO();

    const { produtoId, titulo, descricao, categoriaId, atributos, ...dados } = rascunho;
    const colunas = { produtoId, titulo, descricao, categoriaExternaId: categoriaId || null, atributos };
    if (!existente) {
      const criado = await prisma.anuncio.create({ data: { ...colunas, canal: CANAL, status: "RASCUNHO", dados }, select: { id: true } });
      return { ok: true, id: criado.id };
    }
    // O que o editor nao conhece (o estado da publicacao) fica como estava. Le e grava `dados` com a
    // linha travada: a publicacao grava a etapa no mesmo JSON, e "ler, mesclar, gravar" sem trava
    // podia apagar uma etapa gravada no meio.
    const recusa = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Anuncio" WHERE id = ${anuncioId} FOR UPDATE`;
      const agora = await tx.anuncio.findUnique({ where: { id: anuncioId }, select: { status: true, dados: true } });
      const motivo = agora.status === "PUBLICADO" ? "Este anúncio não pode ser alterado aqui." : recusaDaPublicacao(agora);
      if (motivo) return motivo;
      await tx.anuncio.update({ where: { id: anuncioId }, data: { ...colunas, dados: { ...(agora.dados ?? {}), ...dados } } });
      return null;
    });
    if (recusa) return { ok: false, erro: recusa };
    return { ok: true, id: anuncioId };
  } catch (erro) {
    console.error("[canais de venda]", erro);
    return { ok: false, erro: "Não foi possível salvar. Tente de novo." };
  }
}

/**
 * O Salvar do anuncio com a publicacao PARADA depois de o item existir no ML (pedido do dono em 27/10/2026, Opcao 1: "todos os
 * campos que normalmente podem ser editados devem voltar a poder ser editados apos um erro de publicacao"). Grava so o que o
 * ML aceita trocar num item ja criado e o "Retomar" manda (`criadoCom.js`): o preco e a ficha; no KIT tambem a descricao, as
 * fotos e o peso e as medidas (no anuncio simples os tres sao os do produto, mudados no cadastro). Titulo, categoria, tipo,
 * prazo e composicao ficam como foram (o editor os trava). Recusa o publicado, o publicando e o que ainda nao existe no ML.
 */
export async function salvarPresoML(anuncioId, entrada) {
  const lido = RascunhoMLSchema.safeParse(entrada);
  if (!lido.success) return { ok: false, erro: "O rascunho chegou incompleto. Recarregue a tela." };
  const rascunho = lido.data;
  try {
    const recusa = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Anuncio" WHERE id = ${anuncioId} FOR UPDATE`;
      const agora = await tx.anuncio.findUnique({ where: { id: anuncioId }, select: { canal: true, status: true, dados: true } });
      if (!agora || agora.canal !== CANAL) return "Anúncio não encontrado.";
      if (agora.status === "PUBLICADO" || agora.status === "PUBLICANDO") return "Este anúncio não pode ser alterado agora.";
      if (!agora.dados?.publicacao?.itemId) return "Use o Salvar de sempre: o anúncio ainda não existe no Mercado Livre.";
      const kit = Boolean(agora.dados?.composicao);
      const dados = { ...agora.dados, preco: rascunho.preco, descontoAdicional: rascunho.descontoAdicional };
      const colunas = { atributos: rascunho.atributos };
      if (kit) {
        dados.imagens = rascunho.imagens;
        dados.fotosVistasEm = new Date().toISOString();
        const { pesoKg, alturaCm, larguraCm, comprimentoCm } = rascunho.envio ?? {};
        dados.envio = { ...(agora.dados?.envio ?? {}), pesoKg, alturaCm, larguraCm, comprimentoCm };
        colunas.descricao = rascunho.descricao;
        dados.descricaoEditada = rascunho.descricaoEditada === true;
      }
      await tx.anuncio.update({ where: { id: anuncioId }, data: { ...colunas, dados } });
      return null;
    });
    return recusa ? { ok: false, erro: recusa } : { ok: true, id: anuncioId };
  } catch (erro) {
    console.error("[canais de venda] salvar o preso", erro);
    return { ok: false, erro: "Não foi possível salvar. Tente de novo." };
  }
}

// O `tipo` e as pecas do produto (22/11/2026): o grupo da linha no popup e o texto "1× 901202 + 1× 901201" do kit de composicao.
const DADOS_DA_LINHA = {
  id: true,
  produtoId: true,
  titulo: true,
  status: true,
  canal: true,
  situacaoCanal: true,
  atualizadoEm: true,
  dados: true,
  idExterno: true,
  urlExterna: true,
  produto: { select: { sku: true, tipo: true, componentes: { orderBy: { ordem: "asc" }, select: { quantidade: true, componente: { select: { sku: true } } } } } },
};

// A coluna "Concorrencia" (concorrentes do ML pelo catalogo): os avisos do produto de cada linha, lidos de uma vez, e
// a posicao do preco do anuncio no ranking dos catalogos ("2º de 5"), com o preco DESTE anuncio (Classico e Premium
// do mesmo produto podem ter precos diferentes).
async function comAvisos(linhas) {
  const ids = linhas.map((linha) => linha.produtoId);
  const [avisos, catalogos] = await Promise.all([avisosDeVariosProdutos(ids), catalogosDeVariosProdutos(ids)]);
  return linhas.map((linha) => {
    const doProduto = catalogos.get(linha.produtoId);
    const ranking = doProduto ? montarRanking({ preco: linha.preco, catalogos: doProduto }) : null;
    return { ...linha, avisosML: avisos.get(linha.produtoId) ?? [], rankingML: ranking?.posicao ? { posicao: ranking.posicao, total: ranking.total } : null };
  });
}

/**
 * O grupo do anuncio no popup do produto e o que ele leva (pedido do dono em 22/11/2026): "2 unidades" no kit de N,
 * "1× 901202 + 1× 901201" na composicao (as pecas do produto kit, ou os itens do misto antigo do editor, pelo SKU que
 * `skusDosItens` conhece). Simples: sem texto.
 */
function grupoEPecas(anuncio, skusDosItens = new Map()) {
  const composicao = anuncio.dados?.composicao ?? null;
  const grupo = grupoDoAnuncioML({ produtoId: anuncio.produtoId, composicao, tipoDoProduto: anuncio.produto?.tipo });
  if (grupo === "kit") return { grupo, pecas: `${Number(composicao.itens[0].quantidade)} unidades` };
  if (grupo === "produto") return { grupo, pecas: null };
  const pecas =
    anuncio.produto?.tipo === "COMPOSICAO"
      ? (anuncio.produto.componentes ?? []).map((peca) => `${peca.quantidade}× ${peca.componente.sku}`)
      : (composicao?.itens ?? []).map((item) => `${Number(item.quantidade)}× ${skusDosItens.get(item.produtoId) ?? "?"}`);
  return { grupo, pecas: pecas.length > 0 ? pecas.join(" + ") : null };
}

// O codigo da linha e o do kit, ou o SKU do produto no anuncio simples.
function linhaDoAnuncio(anuncio, skusDosItens) {
  return {
    id: anuncio.id,
    produtoId: anuncio.produtoId,
    ...grupoEPecas(anuncio, skusDosItens),
    codigo: anuncio.dados?.composicao?.codigo || anuncio.produto.sku,
    // O SKU do produto base e o frete gratis (08/11/2026): `variantesDoProduto` separa o kit (codigo != sku) e le a variante.
    sku: anuncio.produto.sku,
    freteGratis: Boolean(anuncio.dados?.envio?.freteGratis),
    titulo: anuncio.titulo ?? "",
    tipoAnuncio: anuncio.dados?.tipoAnuncio ?? null,
    preco: anuncio.dados?.preco ?? null,
    status: anuncio.status,
    situacaoCanal: anuncio.situacaoCanal ?? null,
    // Publicado sem estoque, pausado ate o worker o ativar (Opcao 2 do dono em 24/10/2026): o selo diz isso.
    aguardandoEstoque: anuncio.dados?.publicacao?.aguardandoEstoque === true,
    // Reaproveitado da conta e ainda nao revisado (dono, 09/11/2026): o selo diz "Reutilizado" ate o Publicar do editor.
    reutilizado: anuncio.status === "PUBLICADO" && reutilizadoPendente(anuncio.dados?.publicacao),
    atualizadoEm: anuncio.atualizadoEm,
    // O anuncio no ML (MLB e link), depois que a publicacao o criou.
    idExterno: anuncio.idExterno ?? null,
    // O estado no ML relido de hora em hora pelo worker (`relerEstadoML.js`), em portugues, e se o dono precisa agir.
    estadoML: anuncio.status === "PUBLICADO" ? textoDoEstadoML(anuncio.dados?.publicacao?.estadoML) : null,
    estadoMLPedeAcao: anuncio.status === "PUBLICADO" && precisaAgirNoML(anuncio.dados?.publicacao?.estadoML),
    // O selo da coluna Situacao com o estado no ML (09/11/2026): a linha e o que o cliente recebe, sem o `dados` inteiro.
    seloML: anuncio.status === "PUBLICADO" ? seloDoEstadoML(anuncio.dados?.publicacao?.estadoML) : null,
    // As vendas no ML (pedido do dono em 09/11/2026: "a quantidade de vendas e preco do anuncio em cada card"): as da releitura
    // de hora em hora; o reaproveitado ainda nao relido usa as do dia em que veio da conta.
    vendidos: anuncio.dados?.publicacao?.estadoML?.vendidos ?? anuncio.dados?.publicacao?.reaproveitado?.vendidos ?? null,
    urlExterna: anuncio.urlExterna ?? null,
  };
}

/**
 * As pecas que mudaram desde o ultimo Salvar de cada PRODUTO KIT destes anuncios (22/11/2026), pelo id do kit: o "!" do
 * anuncio do kit quando o preco de uma peca muda (`estadoDoIconeML`, opcao `pecasDoKit`). Anuncio de produto simples nao conta.
 */
async function pecasMudadasDosKits(anuncios) {
  const kits = anuncios.filter((anuncio) => anuncio.produto?.tipo === "COMPOSICAO").map((anuncio) => anuncio.produtoId);
  return kits.length > 0 ? mudancasDosKits(kits) : new Map();
}

/**
 * As linhas do popup para estes anuncios, com o "!" de cada um (pedido do dono em 09/11/2026: "mostra ! no icone do ML,
 * porem no popup nao mostra"): a mesma regra do icone da lista, so deste anuncio, com o motivo em texto; `null` quando esta
 * em dia. `doProprioProduto` diz se o anuncio e do produto do popup ou de um kit que o usa (22/11/2026).
 */
async function linhasDoPopup(anuncios, { doProprioProduto }) {
  // Os SKUs dos itens dos mistos antigos do editor (o produto kit do cadastro ja traz os das pecas).
  const idsDosItens = [...new Set(anuncios.flatMap((anuncio) => (anuncio.dados?.composicao?.itens ?? []).map((item) => item.produtoId)).filter(Boolean))];
  const skusDosItens = new Map(
    idsDosItens.length > 0 ? (await prisma.produto.findMany({ where: { id: { in: idsDosItens } }, select: { id: true, sku: true } })).map((p) => [p.id, p.sku]) : [],
  );
  const [linhas, mudancas, pecasDosKits] = await Promise.all([
    comAvisos(anuncios.map((anuncio) => linhaDoAnuncio(anuncio, skusDosItens))),
    mudancasDosAnunciosML(anuncios),
    pecasMudadasDosKits(anuncios),
  ]);
  const porId = new Map(anuncios.map((anuncio) => [anuncio.id, anuncio]));
  return linhas.map((linha) => {
    const estado = estadoDoIconeML([{ ...porId.get(linha.id), mudancas: mudancas.get(linha.id) }], { pecasDoKit: pecasDosKits.get(linha.produtoId) ?? [] });
    return { ...linha, doProprioProduto, alerta: temProblemaNoIconeML(estado) ? motivosDoProblemaML(estado).join("; ") || "Precisa de atenção." : null };
  });
}

/** Os anuncios do Mercado Livre cujo produto principal e este, o mais recente primeiro. */
export async function anunciosMLDoProduto(produtoId) {
  // `where: { produtoId: undefined }` o Prisma le como "sem filtro": listaria todos os anuncios.
  if (typeof produtoId !== "string" || produtoId === "") return [];
  const anuncios = await prisma.anuncio.findMany({ where: { canal: CANAL, produtoId }, orderBy: { atualizadoEm: "desc" }, select: DADOS_DA_LINHA });
  return linhasDoPopup(anuncios, { doProprioProduto: true });
}

/**
 * Os anuncios dos kits de composicao que USAM este produto como peca (pedido do dono em 22/11/2026: "varios caminhos
 * (produtos que compoe o kit) abrem o mesmo anuncio"): o anuncio de cada produto kit do cadastro que tem a peca, e o misto
 * antigo do editor que a tem entre os itens. Separado de `anunciosMLDoProduto` de proposito: as variantes e os duplicados do
 * "Novo anuncio" contam so os anuncios do proprio produto. Em ordem de codigo, sem repetir.
 */
export async function anunciosDeComposicaoDoProduto(produtoId) {
  if (typeof produtoId !== "string" || produtoId === "") return [];
  const kitIds = (await prisma.produtoComponente.findMany({ where: { componenteId: produtoId }, select: { kitId: true } })).map((linha) => linha.kitId);
  const anuncios = await prisma.anuncio.findMany({
    where: {
      canal: CANAL,
      produtoId: { not: produtoId },
      OR: [{ produtoId: { in: kitIds } }, { dados: { path: ["composicao", "itens"], array_contains: [{ produtoId }] } }],
    },
    select: DADOS_DA_LINHA,
  });
  const linhas = await linhasDoPopup(anuncios, { doProprioProduto: false });
  // O "Kit de N" de OUTRO produto nao e composicao com esta peca (o array_contains so acha itens com ela, mas por garantia).
  return linhas.filter((linha) => linha.grupo === "composicao").sort((a, b) => String(a.codigo).localeCompare(String(b.codigo)) || String(a.id).localeCompare(String(b.id)));
}

/**
 * Lista dos anuncios do Mercado Livre, 100 por pagina, o mais recente primeiro. A busca nao
 * diferencia caixa e olha o titulo, o SKU do produto principal e o codigo do kit. Filtra e
 * pagina aqui, e nao no banco: o codigo do kit mora num JSON, que o Prisma nao filtra sem
 * diferenciar caixa, e a lista so tem os anuncios criados pelo editor (poucos).
 */
// As colunas que ordenam a lista do ML (pedido do dono em 28/10/2026, o mesmo filtro de coluna da lista de Produtos).
const ORDEM_DA_LISTA_ML = {
  titulo: (linha) => String(linha.titulo ?? "").toLowerCase(),
  codigo: (linha) => String(linha.codigo ?? "").toLowerCase(),
  preco: (linha) => (typeof linha.preco === "number" ? linha.preco : null),
  estoque: (linha) => (typeof linha.estoque === "number" ? linha.estoque : null),
  tipo: (linha) => String(linha.tipoAnuncio ?? ""),
  // O texto do selo (09/11/2026): o estado no ML, para "Inativo" e "Pausado" ficarem juntos ao ordenar.
  situacao: (linha) => seloDoAnuncioML(linha).rotulo,
};

// O estoque do anuncio como o Rise o manda ao ML: o do produto, ou o que as pecas montam no kit (negativo conta zero).
function estoqueDaLinha(anuncio, estoquePorId) {
  const itens = anuncio.dados?.composicao?.itens ?? [];
  if (itens.length > 0) return estoqueDaComposicao(itens, Object.fromEntries(itens.map((item) => [item.produtoId, estoquePorId.get(item.produtoId)])));
  const estoque = estoquePorId.get(anuncio.produtoId);
  return typeof estoque === "number" ? Math.max(0, estoque) : null;
}

/**
 * Foto, links e o icone do ML das linhas DA PAGINA (28/10/2026): a foto e a primeira do anuncio (a capa; sem ela, a principal
 * do produto), o icone e o mesmo da lista de Produtos, so deste anuncio ("!" e "C").
 */
async function comFotoEIcone(linhas, anuncios) {
  const porId = new Map(anuncios.map((anuncio) => [anuncio.id, anuncio]));
  const capas = linhas.map((linha) => porId.get(linha.id)?.dados?.imagens?.[0]).filter(Boolean);
  const arquivos = new Map(
    (await prisma.produtoArquivo.findMany({ where: { id: { in: capas } }, select: { id: true, arquivo: true, produto: { select: { sku: true } } } })).map((arquivo) => [arquivo.id, arquivo]),
  );
  const semCapa = linhas.filter((linha) => !arquivos.has(porId.get(linha.id)?.dados?.imagens?.[0])).map((linha) => linha.produtoId);
  const principais = new Map(
    (
      await prisma.produtoArquivo.findMany({
        where: { produtoId: { in: semCapa }, tipo: "IMAGEM", papel: "FOTO" },
        orderBy: [{ principal: "desc" }, { ordem: "asc" }],
        select: { produtoId: true, arquivo: true, produto: { select: { sku: true } } },
      })
    ).reverse().map((arquivo) => [arquivo.produtoId, arquivo]),
  );
  const daPagina = linhas.map((linha) => porId.get(linha.id)).filter(Boolean);
  const [mudancas, pecasDosKits] = await Promise.all([mudancasDosAnunciosML(daPagina), pecasMudadasDosKits(daPagina)]);
  return linhas.map((linha) => {
    const anuncio = porId.get(linha.id);
    const capa = arquivos.get(anuncio?.dados?.imagens?.[0]) ?? principais.get(linha.produtoId) ?? null;
    const icone = estadoDoIconeML([{ ...anuncio, mudancas: mudancas.get(linha.id) }], { pecasDoKit: pecasDosKits.get(linha.produtoId) ?? [] });
    return {
      ...linha,
      fotoUrl: capa ? urlDe(capa.produto.sku, "IMAGEM", capa.arquivo) : null,
      linkDoAnuncio: linkDoAnuncioML(linha.idExterno, linha.urlExterna),
      linkDoPainel: linkDoPainelML(linha.idExterno),
      icone: { ...icone, rotulo: rotuloDoIconeML(icone) },
    };
  });
}

export async function listarAnunciosML({ busca, pagina, ordenar = "", direcao = "asc", formato = "" } = {}) {
  const termo = String(busca ?? "").trim().toLowerCase();
  const anuncios = await prisma.anuncio.findMany({ where: { canal: CANAL }, orderBy: { atualizadoEm: "desc" }, select: DADOS_DA_LINHA });
  // "Descricao no formato antigo" (pedido do dono em 20/11/2026: "deixe salvo a partir de que produtos vamos comecar essa
  // mudanca pois futuramente voltarei para acertar os demais anuncios"): os publicados que ainda nao foram ao ML com as
  // boas-vindas e o bloco dos kits. A contagem e do acervo inteiro, com ou sem busca.
  const antigos = anuncios.filter(descricaoNoFormatoAntigo);
  const daBusca = termo
    ? anuncios.filter((a) => [a.titulo, a.produto.sku, a.dados?.composicao?.codigo].some((texto) => String(texto ?? "").toLowerCase().includes(termo)))
    : anuncios;
  const filtrados = formato === "antigo" ? daBusca.filter(descricaoNoFormatoAntigo) : daBusca;
  // O estoque de cada anuncio (para a coluna e para ordenar por ela): uma consulta so, com as pecas dos kits.
  const idsDoEstoque = [...new Set(filtrados.flatMap((a) => [a.produtoId, ...((a.dados?.composicao?.itens ?? []).map((item) => item.produtoId))]))];
  const estoquePorId = new Map((await prisma.produto.findMany({ where: { id: { in: idsDoEstoque } }, select: { id: true, estoque: true } })).map((p) => [p.id, p.estoque]));
  let achados = filtrados.map((anuncio) => ({ anuncio, linha: { ...linhaDoAnuncio(anuncio), estoque: estoqueDaLinha(anuncio, estoquePorId) } }));
  const chave = ORDEM_DA_LISTA_ML[ordenar];
  if (chave) {
    const sinal = direcao === "desc" ? -1 : 1;
    // Vazio vai para o fim nas duas direcoes, como na lista de Produtos.
    achados = [...achados].sort((a, b) => {
      const [x, y] = [chave(a.linha), chave(b.linha)];
      if (x === null || x === "") return y === null || y === "" ? 0 : 1;
      if (y === null || y === "") return -1;
      return (x < y ? -1 : x > y ? 1 : 0) * sinal;
    });
  }

  // Pagina fora do intervalo (link antigo, lista que encolheu) cai na mais proxima, nao numa tela vazia.
  const totalPaginas = Math.max(1, Math.ceil(achados.length / POR_PAGINA));
  const pedida = Number.parseInt(pagina, 10);
  const atual = Math.min(Math.max(Number.isFinite(pedida) ? pedida : 1, 1), totalPaginas);
  return {
    linhas: await comFotoEIcone(await comAvisos(achados.slice((atual - 1) * POR_PAGINA, atual * POR_PAGINA).map((item) => item.linha)), filtrados),
    total: achados.length,
    pagina: atual,
    totalPaginas,
    formatoAntigo: antigos.length,
  };
}
