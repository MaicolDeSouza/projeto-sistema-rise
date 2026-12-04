import { prisma } from "@/lib/db";
import { RECUSA_DO_INSUMO, ehInsumo } from "@/lib/insumos/cadastro";
import { urlDe } from "@/lib/arquivos";
import { config } from "@/lib/integracoes/config";
import { RascunhoLISchema } from "./esquema";
import { rascunhoDaLI, rascunhoInicialLI } from "./rascunho";
import { slugDe } from "./slug";

/**
 * O anuncio da Loja Integrada no banco: um por produto (indice parcial `Anuncio_um_por_produto`,
 * so no SQL), com o rascunho em `dados` e o vinculo (`idExterno`, `urlExterna`) nas colunas.
 * Fica aqui, e nao nas Server Actions, porque as acoes, as paginas e o teste
 * (scripts/teste-li-sync.js) leem as mesmas funcoes.
 *
 * Diferente do Mercado Livre, o anuncio da LI vinculado (PUBLICADO) continua editavel: e
 * dele que o Sincronizar le o que vai para a loja.
 *
 * Onde mora cada campo: titulo em coluna (a descricao, as categorias e o SEO sao do cadastro do PRODUTO, nao do anuncio);
 * slug, marca, destaque e videoUrl no JSON `dados`.
 */

const CANAL = "LOJA_INTEGRADA";
const POR_PAGINA = 100;

const numero = (valor) => (valor === null || valor === undefined ? null : Number(valor));

const aindaNaoConferido = (sku) => `O produto ${sku} ainda não foi Conferido. Só produto Conferido vira anúncio.`;

const CAMPOS_DO_CONTEXTO = {
  id: true,
  sku: true,
  tituloBase: true,
  descricaoBase: true,
  marca: true,
  modelo: true,
  ean: true,
  ncm: true,
  origem: true,
  tipoProducao: true,
  pesoKg: true,
  alturaCm: true,
  larguraCm: true,
  comprimentoCm: true,
  precoVenda: true,
  garantiaMeses: true,
  numeroHomologacao: true,
  videoUrl: true,
  conferido: true,
  blingId: true,
  // O saldo do Bling (o virtual, lido pelo Rise): a aba Divergencias compara o estoque da loja com ele (05/11/2026).
  blingSaldo: true,
  // Categorias e SEO da loja sao DO PRODUTO (25/10/2026): a LI le daqui, o rascunho do anuncio nao os guarda mais.
  categoriasLI: true,
  seoTituloLI: true,
  seoDescricaoLI: true,
};

/** O produto como `rascunho.js`, `validacao.js` e `campos.js` o leem, com Decimal em Number. */
export async function contextoDoProduto(produtoId) {
  if (typeof produtoId !== "string" || produtoId === "") return null;
  const p = await prisma.produto.findUnique({ where: { id: produtoId }, select: CAMPOS_DO_CONTEXTO });
  if (!p) return null;
  return {
    ...p,
    pesoKg: numero(p.pesoKg),
    alturaCm: numero(p.alturaCm),
    larguraCm: numero(p.larguraCm),
    comprimentoCm: numero(p.comprimentoCm),
    precoVenda: numero(p.precoVenda),
  };
}

/**
 * Os documentos e o certificado do produto com endereco PUBLICO, para o bloco "Documentos" da
 * descricao. Sem `APP_URL_PUBLICA` (o Rise ainda roda so no PC) devolve nada: um link para o
 * localhost na loja quebraria para todo cliente.
 *
 * Produto com composicao (kit) leva tambem os das PECAS, depois dos dele, na ordem da composicao (pedido do dono
 * em 10/10/2026): o kit nao tem documento proprio, e o datasheet de cada peca e o que o cliente procura. O
 * endereco de cada arquivo e o da peca (a pasta e a do SKU dela).
 */
export async function documentosDoProduto(produto) {
  const base = String(config.appUrlPublica ?? "").trim().replace(/\/+$/, "");
  if (!base || !produto?.id || !produto?.sku) return [];
  const pecas = await prisma.produtoComponente.findMany({
    where: { kitId: produto.id },
    orderBy: [{ ordem: "asc" }, { criadoEm: "asc" }],
    select: { componente: { select: { id: true, sku: true } } },
  });
  const donos = [{ id: produto.id, sku: produto.sku }, ...pecas.map((linha) => linha.componente)];
  const arquivos = await prisma.produtoArquivo.findMany({
    where: { produtoId: { in: donos.map((dono) => dono.id) }, tipo: { in: ["DOCUMENTO", "CERTIFICADO"] } },
    orderBy: [{ tipo: "asc" }, { ordem: "asc" }, { criadoEm: "asc" }],
    select: { produtoId: true, tipo: true, arquivo: true, nomeOriginal: true },
  });
  // O mesmo documento anexado ao kit e ainda na peca (o "Anexar a este produto") sai uma vez so: vence o do kit.
  const vistos = new Set();
  return donos
    .flatMap((dono) =>
      arquivos
        .filter((a) => a.produtoId === dono.id)
        .map((a) => ({ url: `${base}${urlDe(dono.sku, a.tipo, a.arquivo)}`, nome: a.nomeOriginal ?? a.arquivo })),
    )
    .filter((documento) => {
      const chave = documento.nome.trim().toLowerCase();
      if (vistos.has(chave)) return false;
      vistos.add(chave);
      return true;
    });
}

/** O id do produto pelo SKU exato (a pagina "Novo anuncio" recebe o codigo digitado). */
export async function idDoProdutoPeloSku(sku) {
  const codigo = String(sku ?? "").trim();
  if (!codigo) return null;
  const achado = await prisma.produto.findUnique({ where: { sku: codigo }, select: { id: true } });
  return achado?.id ?? null;
}

export async function anuncioLIDoProduto(produtoId) {
  if (typeof produtoId !== "string" || produtoId === "") return null;
  return prisma.anuncio.findFirst({ where: { canal: CANAL, produtoId }, orderBy: { criadoEm: "asc" } });
}

// Anuncio sem `dados` (gravado por fora do editor) abre com o que falta em branco.
// Com o `produto` (o contexto do cadastro), o NOME e a MARCA sao os dele (pedido do dono em 26/10/2026: a aba nao edita mais o
// nome e so mostra a marca); sem ele, ficam os guardados. O `ativo` guardado vale; sem ele (anuncio de antes do liga/desliga) vem
// da ultima situacao conhecida da loja, para o Sincronizar nao reativar o que o dono pausou la.
export function rascunhoDoAnuncio(anuncio, produto = null) {
  const dados = anuncio?.dados ?? {};
  const doProduto = (valor) => String(valor ?? "").trim();
  const titulo = doProduto(produto?.tituloBase) || (anuncio.titulo ?? "");
  return {
    produtoId: anuncio.produtoId,
    titulo,
    // O slug e sempre o do nome (07/10/2026): o guardado em `dados` e de antes da regra e nao vale.
    slug: slugDe(titulo),
    marca: doProduto(produto?.marca) || (dados.marca ?? ""),
    destaque: Boolean(dados.destaque),
    ativo: typeof dados.ativo === "boolean" ? dados.ativo : anuncio.situacaoCanal !== "PAUSADA",
    videoUrl: dados.videoUrl ?? null,
    imagens: Array.isArray(dados.imagens) ? dados.imagens : [],
  };
}

// O endereco da loja que a aba SEO mostra antes do slug (LI_DOMINIO). Sem a variavel, o da 4hobby.
function dominioDaLoja() {
  const dominio = String(config.lojaIntegrada?.dominio ?? "").trim().replace(/\/+$/, "");
  if (!dominio) return "https://www.4hobby.com.br";
  return /^https?:\/\//i.test(dominio) ? dominio.replace(/^http:/i, "https:") : `https://${dominio}`;
}

/**
 * As fotos do produto para a aba Imagens: so as do carrossel (`papel: FOTO`; a reserva nunca entra), a
 * principal na frente. O endereco e o local (o envio a LI espera a VPS, que dara um endereco publico).
 */
export async function fotosDoProduto(produto) {
  if (!produto?.id || !produto?.sku) return [];
  const fotos = await prisma.produtoArquivo.findMany({
    where: { produtoId: produto.id, tipo: "IMAGEM", papel: "FOTO" },
    orderBy: [{ principal: "desc" }, { ordem: "asc" }, { criadoEm: "asc" }],
    select: { id: true, arquivo: true, principal: true },
  });
  return fotos.map((foto) => ({ id: foto.id, principal: foto.principal, arquivo: foto.arquivo, url: urlDe(produto.sku, "IMAGEM", foto.arquivo) }));
}

/** O endereco publico de uma foto do produto, que a LI baixa (`null` sem APP_URL_PUBLICA: o PC nao e alcancavel). */
export function urlPublicaDaFoto(sku, arquivo) {
  const base = String(config.appUrlPublica ?? "").trim().replace(/\/+$/, "");
  return base && sku && arquivo ? `${base}${urlDe(sku, "IMAGEM", arquivo)}` : null;
}

/** Guarda em `Anuncio.dados.fotosLI` o que o Rise mandou a loja (arquivo do Rise + id da imagem na LI). */
export async function gravarFotosEnviadasLI(anuncioId, fotosLI) {
  const anuncio = await prisma.anuncio.findUnique({ where: { id: anuncioId }, select: { dados: true } });
  await prisma.anuncio.update({ where: { id: anuncioId }, data: { dados: { ...(anuncio?.dados ?? {}), fotosLI } } });
}

async function contextoDoEditor(produto) {
  const [documentos, fotos] = await Promise.all([documentosDoProduto(produto), fotosDoProduto(produto)]);
  return { produto, documentos, fotos, urlPublica: Boolean(String(config.appUrlPublica ?? "").trim()), dominioDaLoja: dominioDaLoja() };
}

export async function novoRascunhoLI(produtoId) {
  const produto = await contextoDoProduto(produtoId);
  if (!produto) return { ok: false, erro: "Produto não encontrado." };
  if (await ehInsumo(produtoId)) return { ok: false, erro: RECUSA_DO_INSUMO };
  if (!produto.conferido) return { ok: false, erro: aindaNaoConferido(produto.sku) };
  const contexto = await contextoDoEditor(produto);
  return { ok: true, rascunho: rascunhoInicialLI(produto, { fotos: contexto.fotos }), contexto };
}

/** Abre o anuncio para editar. Produto que deixou de ser Conferido abre; quem recusa e o Salvar. */
export async function carregarAnuncioLI(id) {
  const naoAchou = { ok: false, erro: "Anúncio não encontrado." };
  // `where: { id: undefined }` o Prisma le como "sem filtro": um id ausente nao pode chegar la.
  if (typeof id !== "string" || id === "") return naoAchou;
  const anuncio = await prisma.anuncio.findFirst({ where: { id, canal: CANAL } });
  if (!anuncio) return naoAchou;
  const produto = await contextoDoProduto(anuncio.produtoId);
  return {
    ok: true,
    anuncioId: anuncio.id,
    status: anuncio.status,
    rascunho: rascunhoDoAnuncio(anuncio, produto),
    contexto: await contextoDoEditor(produto),
    vinculo: {
      idExterno: anuncio.idExterno,
      urlExterna: anuncio.urlExterna,
      situacaoCanal: anuncio.situacaoCanal,
      sincronizadoEm: anuncio.sincronizadoEm,
      erro: anuncio.erro,
    },
  };
}

function colunasEDados(rascunho) {
  const { produtoId, titulo, ...dados } = rascunho;
  return {
    colunas: { produtoId, titulo },
    dados,
  };
}

/**
 * Grava o rascunho. Sem `anuncioId` e com um anuncio da LI ja existente para o produto, atualiza
 * esse (um por produto). O produto de um anuncio existente nao muda pelo que vem da tela.
 */
export async function salvarRascunhoLI(anuncioId, entrada) {
  const lido = RascunhoLISchema.safeParse(entrada);
  if (!lido.success) return { ok: false, erro: "O rascunho chegou incompleto. Recarregue a tela." };
  const rascunho = lido.data;
  // O slug e sempre o do nome: o que a tela mandar nao vale (decisao do dono em 07/10/2026).
  rascunho.slug = slugDe(rascunho.titulo);

  try {
    let existente = null;
    if (anuncioId !== null && anuncioId !== undefined) {
      if (typeof anuncioId === "string" && anuncioId !== "") {
        existente = await prisma.anuncio.findFirst({
          where: { id: anuncioId, canal: CANAL },
          select: { id: true, produtoId: true, dados: true },
        });
      }
      if (!existente) return { ok: false, erro: "Anúncio não encontrado." };
      rascunho.produtoId = existente.produtoId;
    } else if (rascunho.produtoId) {
      existente = await prisma.anuncio.findFirst({
        where: { canal: CANAL, produtoId: rascunho.produtoId },
        select: { id: true, produtoId: true, dados: true },
      });
    }

    if (!rascunho.produtoId) return { ok: false, erro: "O rascunho chegou sem o produto. Recarregue a tela." };
    const produto = await prisma.produto.findUnique({ where: { id: rascunho.produtoId }, select: { sku: true, conferido: true } });
    if (!produto) return { ok: false, erro: "O produto do anúncio foi excluído." };
    if (!produto.conferido) {
      return { ok: false, erro: `O produto ${produto.sku} não está mais Conferido. Confira o cadastro antes de salvar o anúncio.` };
    }

    const { colunas, dados } = colunasEDados(rascunho);
    if (!existente) {
      const criado = await prisma.anuncio.create({ data: { ...colunas, canal: CANAL, status: "RASCUNHO", dados }, select: { id: true } });
      return { ok: true, id: criado.id };
    }
    // O que o editor nao conhece fica como estava no JSON.
    await prisma.anuncio.update({ where: { id: existente.id }, data: { ...colunas, dados: { ...(existente.dados ?? {}), ...dados } } });
    return { ok: true, id: existente.id };
  } catch (erro) {
    console.error("[canais de venda]", erro);
    return { ok: false, erro: "Não foi possível salvar. Tente de novo." };
  }
}

/**
 * Liga o produto ao que ja existe na LI com o mesmo SKU. Cria o anuncio (a partir do produto)
 * se nao havia rascunho. O destaque vem da LI (`rascunhoDaLI`; o slug segue o nome) e as categorias vao para o
 * PRODUTO quando ele nao tem nenhuma; o vinculo e o link da loja no produto sao gravados juntos.
 */
export async function vincularPeloSku(produtoId, { idItemExterno, url, ativo, slug, categorias, destaque }) {
  const produto = await contextoDoProduto(produtoId);
  if (!produto) throw new Error("Produto não encontrado para vincular.");
  const existente = await anuncioLIDoProduto(produtoId);
  const base = existente ? rascunhoDoAnuncio(existente, produto) : rascunhoInicialLI(produto, { fotos: await fotosDoProduto(produto) });
  const rascunho = rascunhoDaLI(base, { slug, categorias, destaque, ativo });
  const { colunas, dados } = colunasEDados(rascunho);
  const vinculo = {
    idExterno: String(idItemExterno),
    urlExterna: url ?? null,
    situacaoCanal: ativo ? "ATIVA" : "PAUSADA",
    status: "PUBLICADO",
    erro: null,
  };

  const anuncio = await prisma.$transaction(async (tx) => {
    const gravado = existente
      ? await tx.anuncio.update({
          where: { id: existente.id },
          data: { ...colunas, ...vinculo, dados: { ...(existente.dados ?? {}), ...dados } },
          select: { id: true },
        })
      : await tx.anuncio.create({ data: { ...colunas, ...vinculo, canal: CANAL, dados }, select: { id: true } });
    if (url) await tx.produto.update({ where: { id: produtoId }, data: { urlLojaIntegrada: url } });
    // As categorias que o dono escolheu na loja viram as do PRODUTO, mas so se o produto ainda nao tem nenhuma: o que ele
    // marcou no cadastro vale mais do que o que a loja tem (25/10/2026).
    if (Array.isArray(categorias) && categorias.length > 0 && (produto.categoriasLI ?? []).length === 0) {
      await tx.produto.update({ where: { id: produtoId }, data: { categoriasLI: categorias.map(String) } });
    }
    return gravado;
  });
  return { anuncioId: anuncio.id };
}

// As colunas que ordenam a lista da LI (pedido do dono em 28/10/2026, o mesmo filtro de coluna do ML e de Produtos). Preco e
// estoque sao os do produto: a LI recebe o preco de venda dele, e o estoque e o do Bling, que o Rise espelha no produto.
const ORDEM_DA_LISTA_LI = {
  titulo: (direcao) => ({ titulo: { sort: direcao, nulls: "last" } }),
  codigo: (direcao) => ({ produto: { sku: direcao } }),
  preco: (direcao) => ({ produto: { precoVenda: { sort: direcao, nulls: "last" } } }),
  estoque: (direcao) => ({ produto: { estoque: direcao } }),
  situacao: (direcao) => ({ status: direcao }),
};

/**
 * Foto, links e o icone da LI das linhas DA PAGINA (28/10/2026): a foto principal do produto (a mesma que vai a loja) e o
 * icone pela MESMA conta da lista de Produtos (`iconesDosProdutos`), para o "!" de uma tela nunca discordar da outra.
 */
async function comFotoEIconeLI(linhas) {
  // Import na hora: iconesDaListaDeProdutos importa este arquivo (documentosDoProduto), e o ciclo no topo quebraria a carga.
  const { INCLUDE_DOS_ICONES, iconesDosProdutos } = await import("@/lib/iconesDaListaDeProdutos");
  const ids = [...new Set(linhas.map((linha) => linha.produtoId))];
  const produtos = await prisma.produto.findMany({ where: { id: { in: ids } }, include: INCLUDE_DOS_ICONES });
  const icones = await iconesDosProdutos(produtos);
  const principais = new Map(
    (
      await prisma.produtoArquivo.findMany({
        where: { produtoId: { in: ids }, tipo: "IMAGEM", papel: "FOTO" },
        orderBy: [{ principal: "desc" }, { ordem: "asc" }],
        select: { produtoId: true, arquivo: true, produto: { select: { sku: true } } },
      })
    ).reverse().map((arquivo) => [arquivo.produtoId, arquivo]),
  );
  return linhas.map((linha) => {
    const foto = principais.get(linha.produtoId);
    const iconeLI = icones.get(linha.produtoId)?.iconeLI ?? null;
    return {
      ...linha,
      fotoUrl: foto ? urlDe(foto.produto.sku, "IMAGEM", foto.arquivo) : null,
      linkDaLoja: /^https?:\/\//i.test(String(linha.urlExterna ?? "")) ? linha.urlExterna : null,
      linkDoPainel: /^\d+$/.test(String(linha.idExterno ?? "")) ? `https://app.lojaintegrada.com.br/catalogo/produto/${linha.idExterno}/editar` : null,
      icone: iconeLI,
    };
  });
}

/** Lista dos anuncios da LI, 100 por pagina, o mais recente primeiro (ou pela coluna escolhida); busca sem caixa em titulo e SKU. */
export async function listarAnunciosLI({ busca, pagina, ordenar = "", direcao = "asc" } = {}) {
  const termo = String(busca ?? "").trim();
  const where = {
    canal: CANAL,
    ...(termo
      ? {
          OR: [
            { titulo: { contains: termo, mode: "insensitive" } },
            { produto: { sku: { contains: termo, mode: "insensitive" } } },
          ],
        }
      : {}),
  };
  const total = await prisma.anuncio.count({ where });
  // Pagina fora do intervalo (link antigo, lista que encolheu) cai na mais proxima, nao numa tela vazia.
  const totalPaginas = Math.max(1, Math.ceil(total / POR_PAGINA));
  const pedida = Number.parseInt(pagina, 10);
  const atual = Math.min(Math.max(Number.isFinite(pedida) ? pedida : 1, 1), totalPaginas);
  const anuncios = await prisma.anuncio.findMany({
    where,
    // Ordem pela coluna, com o id de desempate (sem ele, linhas iguais trocariam de pagina entre um clique e outro).
    orderBy: ORDEM_DA_LISTA_LI[ordenar] ? [ORDEM_DA_LISTA_LI[ordenar](direcao === "desc" ? "desc" : "asc"), { id: "asc" }] : { atualizadoEm: "desc" },
    skip: (atual - 1) * POR_PAGINA,
    take: POR_PAGINA,
    select: {
      id: true,
      titulo: true,
      status: true,
      idExterno: true,
      urlExterna: true,
      sincronizadoEm: true,
      atualizadoEm: true,
      produtoId: true,
      produto: { select: { sku: true, precoVenda: true, estoque: true } },
    },
  });
  return {
    linhas: await comFotoEIconeLI(anuncios.map((a) => ({
      id: a.id,
      produtoId: a.produtoId,
      sku: a.produto.sku,
      preco: a.produto.precoVenda === null ? null : Number(a.produto.precoVenda),
      estoque: a.produto.estoque,
      titulo: a.titulo ?? "",
      status: a.status,
      idExterno: a.idExterno,
      urlExterna: a.urlExterna,
      sincronizadoEm: a.sincronizadoEm,
      atualizadoEm: a.atualizadoEm,
    }))),
    total,
    pagina: atual,
    totalPaginas,
  };
}
