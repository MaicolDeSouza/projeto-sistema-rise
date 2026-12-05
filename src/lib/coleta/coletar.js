import { guardarArquivosOriginais, lerArquivosOriginais } from "./arquivo";
import { esgotarForaDaLista, juntarListas, lerArquivo } from "./arquivos";
import { baixarListasDaBenser, PAGINAS_DA_BENSER } from "./benser-ao-vivo";
import { baixarCatalogoDaNightech } from "./portal-nightech";
import { prisma } from "@/lib/db";
import {
  atualizarTotaisDasCategorias,
  enderecosGravadosDesde,
  gravarColeta,
  lerProdutosDaFonte,
} from "./banco";
import { colherProdutos, colherVariasUrls, enderecoComparavel } from "./colher";
import { enderecosDaVarredura } from "./enderecos";
import { buscarBytes, podeVisitar } from "./buscar";
import { conciliar, quedaSuspeita } from "./conciliar";
import { converterProdutosDoSite } from "./moeda";
import { catalogoJsDoEndereco, catalogoShopifyDoEndereco, portalDoEndereco, regrasDoFornecedor } from "./fornecedores";
import { colherCatalogoJs } from "./catalogo-js";
import { colherCatalogoShopify } from "./catalogo-shopify";
import { colherPortal } from "./portal-addsuite";
import { decifrar } from "@/lib/crypto";

/**
 * Orquestracao da coleta: colher ou reprocessar, conciliar, gravar no banco.
 *
 * Um caminho so para o botao "Atualizar dados", o worker e a linha de comando —
 * nao existe "modo manual" com codigo proprio para divergir do automatico.
 */

/// NINGUEM TEM COTA — o dono decidiu em 15/09/2026 que de toda fonte, fornecedor
/// ou concorrente, se pega o catalogo inteiro. Antes eram 20 por concorrente.
///
/// O numero existe so para a colheita ter onde parar: loja que publique dezenas
/// de milhares de itens nao pode prender o worker para sempre. Nao e politica, e
/// freio — quem o encostar aparece na tela com "produtos no site" maior que o
/// coletado.
const TETO_POR_FONTE = 20000;

/// Teto de paginas abertas numa varredura. Nem toda pagina aberta vira produto:
/// categoria, busca e paginacao entram na conta. A 1 requisicao a cada 2 s sao
/// umas onze horas no pior caso, e a loja que pede 10 s entre visitas (Eletrogate,
/// Impacto CNC) chega ao teto muito antes disso — a varredura seguinte recomeca e
/// o site vai sendo coberto aos poucos.
const ORCAMENTO_PAGINAS = 20000;

/// Produtos por gravacao durante a varredura — 10, escolha do dono em 16/09/2026.
/// Numa loja que pede 10 s entre visitas, uns 2 minutos de trabalho: o que se
/// perde, no maximo, se o worker cair.
const LOTE_GRAVACAO = 10;

/**
 * Endereco inicial da fonte. O dominio e guardado sem protocolo e a loja e
 * visitada por https; dominio gravado COM protocolo vale como esta — e o que deixa
 * o teste do worker varrer uma loja falsa em http://127.0.0.1.
 */
function enderecoDaFonte(fonte) {
  if (/^https?:\/\//i.test(fonte.dominio)) return `${fonte.dominio.replace(/\/+$/, "")}/`;
  return `https://${fonte.dominio}/`;
}

/** Quantos produtos colher desta fonte. O mesmo para todas, desde 15/09/2026. */
export function limiteDaFonte() {
  return TETO_POR_FONTE;
}

/**
 * Aplica a lista de um fornecedor sobre o que ja esta no banco.
 *
 * Separado da leitura dos arquivos para ser testavel sem eles: e aqui que moram
 * as duas regras que custaram caro — a trava de queda e o ausente que fica.
 */
export async function aplicarListaDoFornecedor({
  fonte,
  produtos,
  listaEnviadaEm,
  comecou = Date.now(),
  arquivos = 0,
  zerarAusentes = false,
}) {
  const anteriores = await lerProdutosDaFonte(fonte.id);

  // TRAVA: lista muito menor que a anterior nao e aplicada. So compara lista com
  // lista — `ultimaColetaOrigem` diz de onde veio a coleta guardada.
  const queda = quedaSuspeita({
    anteriores,
    novos: produtos,
    origemAnterior: fonte.ultimaColetaOrigem,
  });

  if (queda) {
    return {
      total: arquivos,
      feitas: 0,
      produtos: 0,
      erro:
        `a lista nova tem ${queda.agora} produto(s) contra ${queda.antes} da anterior — ` +
        `${queda.percentual}% sumiriam. Confira se o conjunto está completo ` +
        `(a Fortek manda duas listas) e envie de novo.`,
    };
  }

  const { produtos: conciliados, resumo: contagem } = conciliar({
    anteriores,
    novos: produtos,
    dataDaLista: listaEnviadaEm ? new Date(listaEnviadaEm).toISOString() : undefined,
    zerarAusentes,
  });

  const resumo =
    `${conciliados.length} produto(s) · ${contagem.novos} novo(s), ` +
    `${contagem.atualizados} atualizado(s), ${contagem.ausentes} ausente(s) da lista · ` +
    `lista de ${new Date(listaEnviadaEm ?? Date.now()).toLocaleDateString("pt-BR")}`;

  const gravacao = await gravarColeta({
    fonte,
    produtos: conciliados,
    origem: "arquivo",
    resumo,
    duracaoMs: Date.now() - comecou,
  });

  return {
    total: arquivos,
    feitas: arquivos,
    produtos: gravacao.gravados,
    visitas: 0,
    resumo,
    contagem,
    gravacao,
    /*
      Para fornecedor que manda lista, O CATALOGO E A LISTA. Nao ha vitrine
      para contar: o total do fornecedor e o que a lista declara, ja conciliado
      com o que estava guardado — inclusive os ausentes, que continuam sendo
      produtos dele, so sem saldo confirmado nesta remessa.
    */
    produtosNoSite: gravacao.gravados,
    produtosNoSiteParcial: false,
    erro: null,
  };
}

/**
 * Reprocessa a ultima lista que o fornecedor mandou.
 *
 * ARQUIVO NAO SE ATUALIZA SOZINHO — ele e uma foto do dia em que o fornecedor
 * mandou. O que a varredura faz e ler de novo o que esta guardado, com os
 * leitores de hoje. Por isso o resumo diz a data da LISTA, e nao so a do
 * reprocessamento.
 */
/**
 * O fator de importacao do fornecedor da fonte (NexMind, 04/11/2026), para a lista em dolar sair em reais com frete e
 * impostos. So o FATOR vem do cadastro: a lista diz sozinha em que moeda esta (o "US$" de cada preco), e a cotacao do dia
 * so e buscada por `lerArquivo` quando a lista e mesmo em dolar. O fornecedor e o ligado a fonte (`fonteId`) ou, na
 * falta, o de mesmo nome.
 */
export async function cambioDoFornecedor({ id = null, nome = null } = {}) {
  const ou = [id ? { fonteId: id } : null, nome ? { nome } : null].filter(Boolean);
  const fornecedor = ou.length
    ? await prisma.fornecedor.findFirst({ where: { OR: ou }, select: { fatorImportacao: true } })
    : null;
  return { fator: fornecedor?.fatorImportacao != null ? Number(fornecedor.fatorImportacao) : 1 };
}

async function reprocessarArquivos(fonte, aoProgredir, sinal) {
  const comecou = Date.now();
  const regras = regrasDoFornecedor({ nome: fonte.nome, url: `https://${fonte.dominio}` });
  const guardados = await lerArquivosOriginais(fonte.dominio, fonte.listaArquivos);

  if (guardados.length === 0) {
    return {
      total: fonte.listaArquivos?.length ?? 0,
      feitas: 0,
      produtos: 0,
      erro: "os arquivos da lista não estão mais em disco — envie a lista de novo",
    };
  }

  const lidos = [];
  const cambio = await cambioDoFornecedor(fonte);

  for (const arquivo of guardados) {
    sinal?.throwIfAborted();
    const leitura = await lerArquivo({
      nome: arquivo.nome,
      bytes: arquivo.bytes,
      fonte: { name: fonte.nome, type: fonte.tipo },
      cambio,
    });
    lidos.push(leitura);

    if (aoProgredir) await aoProgredir({ total: guardados.length, feitas: lidos.length });
  }

  // A pronta entrega vem primeiro: em juntarListas quem chega antes vence, e o
  // preco a manter e o dela — medido na Fortek, onde o 65-276 custa 79,90 na
  // reserva e 82,90 na pronta entrega. Depois a reserva, e por ultimo o em montagem.
  const ordem = { RESERVA: 1, MONTAGEM: 2 };
  const ordenados = [...lidos].sort((a, b) => (ordem[a.modalidade] ?? 0) - (ordem[b.modalidade] ?? 0));

  const listas = ordenados.map((leitura) => leitura.produtos);
  let produtos =
    listas.length > 1
      ? juntarListas(listas, { sufixoDeCarga: regras.sufixoDeCarga })
      : (listas[0] ?? []);

  if (produtos.length === 0) {
    return {
      total: guardados.length,
      feitas: 0,
      produtos: 0,
      erro: "nenhum produto reconhecido nos arquivos guardados",
    };
  }

  // Fortek (01/11/2026, pedido do dono): item que nao esta na Pronta Entrega do portal fica com pronta entrega ZERO —
  // o que so esta a chegar ou em montagem nao esta disponivel hoje. Sem isso ficava "nao informado". Vale tambem para o
  // que saiu de todas as listas (`zerarAusentes` na conciliacao).
  const prontaZeraOQueFalta = Boolean(regras.listasDoPortalBenser);
  if (prontaZeraOQueFalta) {
    for (const produto of produtos) {
      if (typeof produto.stock?.quantity === "number") continue;
      produto.stock = { ...produto.stock, quantity: 0, status: "OUT_OF_STOCK" };
    }
  }

  // Site + arquivo, quando a regra do fornecedor diz que sao o mesmo catalogo
  // pela metade: a Nightech publica foto, texto e endereco no site e preco e
  // saldo na planilha. Mesmo codigo = um produto.
  const sitePermitido = regras.mesclarSiteComArquivo &&
    !fonte.dominio.endsWith(".invalid") &&
    (await podeVisitar(enderecoDaFonte(fonte))).permitido;
  if (sitePermitido) {
    sinal?.throwIfAborted();
    // R&AC: o "site" e o arquivo de catalogo (sem pagina por produto), lido pelo leitor proprio.
    const catalogoJs = catalogoJsDoEndereco(fonte.dominio);
    const doSite = catalogoJs
      ? await colherCatalogoJs({
          urlBase: enderecoDaFonte(fonte),
          caminho: catalogoJs.caminho,
          caminhoFamilias: catalogoJs.familias,
          fonte: { name: fonte.nome, type: fonte.tipo },
          sinal,
        })
      : await colherProdutos({
      url: enderecoDaFonte(fonte),
      nome: fonte.nome,
      tipo: fonte.tipo,
      limite: limiteDaFonte(),
      orcamento: ORCAMENTO_PAGINAS,
      sinal,
      // Sinal de vida durante a navegacao do site, que leva de minutos a horas:
      // sem ele o job ficava sem noticia e a tela dava o worker por morto. O
      // `feitas` continua sendo o de arquivos; so `visitadas` anda. Aqui NAO se
      // grava em lotes: a trava de queda precisa da lista inteira, mesclada.
      aoProgredir: aoProgredir
        ? ({ visitadas }) =>
            aoProgredir({ total: guardados.length, feitas: lidos.length, visitadas })
        : undefined,
    });

    // Site ANTES do arquivo: quem chega primeiro vence, e a foto e a descricao
    // de venda sao do site.
    if (doSite.produtos.length > 0) {
      const codigosDaLista = produtos.map((produto) => produto.code);
      produtos = juntarListas([doSite.produtos, produtos]);
      // Nightech: o que o site tem e a planilha nao tem esta esgotado, nao "disponivel" (05/11/2026).
      if (regras.foraDaListaEsgotado) esgotarForaDaLista(produtos, codigosDaLista);
    }
  }

  // Cancelada depois de ler tudo, a lista NAO e aplicada pela metade.
  sinal?.throwIfAborted();

  return aplicarListaDoFornecedor({
    fonte,
    produtos,
    listaEnviadaEm: fonte.listaEnviadaEm,
    comecou,
    arquivos: guardados.length,
    // Fortek e Nightech: o que saiu da lista fica com 0, e nao "nao informado".
    zerarAusentes: prontaZeraOQueFalta || Boolean(regras.foraDaListaEsgotado),
  });
}

/**
 * Varredura de uma fonte, gravando no banco.
 *
 * USA O MESMO CAMINHO DO "TESTAR FONTE" — colherProdutos —, mudando so o
 * limite. Houve um periodo com duas trilhas: a tela mostrava o que o
 * normalizador completo extraia e a gravacao guardava o que um extrator antigo
 * entendia, entao o que o operador aprovava no cadastro nao era o que ficava
 * guardado. Com uma funcao so, a divergencia deixa de ser possivel.
 */
/**
 * @param {object} fonte
 * @param {Function} [aoProgredir]
 * @param {object} [opcoes]
 * @param {AbortSignal} [opcoes.sinal]
 * @param {Date} [opcoes.inicioDaVarredura] quando ESTA varredura comecou, guardado
 *   no job. Numa retomada e a data da primeira tentativa: o que foi gravado desde
 *   entao nao e aberto de novo, e a coleta fecha com essa data.
 */
/**
 * Varredura de fornecedor com PORTAL DE LOGIN, pelas categorias cadastradas na
 * fonte (a Santana, 17/09/2026). Grava em lotes como a varredura de site, e fecha
 * a coleta com a data do inicio.
 *
 * SEM RETOMADA por enquanto: a lista da categoria e lida pagina a pagina, e
 * pular pagina ja lida nao funciona num site cuja paginacao repete e pula
 * produtos. Uma queda recomeca a categoria, mas os lotes gravados ficam.
 */
async function varrerPortal(fonte, portal, aoProgredir, { sinal, inicioDaVarredura }) {
  const comecou = Date.now();
  const inicio = inicioDaVarredura ?? new Date();
  const categorias = Array.isArray(fonte.categorias) ? fonte.categorias : [];

  if (categorias.length === 0) {
    return { total: 0, feitas: 0, produtos: 0, erro: "nenhuma categoria cadastrada nesta fonte" };
  }
  if (!fonte.credencialCifrada) {
    return { total: 0, feitas: 0, produtos: 0, erro: "fonte sem login guardado — informe em Categorias" };
  }

  let buffer = [];
  let gravacoes = Promise.resolve();
  let gravados = 0;
  const acumulado = { novos: 0, atualizados: 0, inalterados: 0, precosMudaram: 0, semChave: 0 };
  // Uma pagina da lista inteira por lote: com 30 s entre pedidos, a queda custa
  // no maximo uma pagina.
  const lote = portal.porPagina;

  const gravarLote = (produtos) => {
    gravacoes = gravacoes.then(async () => {
      try {
        const parcial = await gravarColeta({ fonte, produtos, origem: "site", fecharColeta: false });
        gravados += parcial.gravados;
        for (const campo of Object.keys(acumulado)) acumulado[campo] += parcial[campo] ?? 0;
      } catch (erro) {
        console.error(`lote de ${produtos.length} produto(s) nao gravado: ${erro.message}`);
        buffer = produtos.concat(buffer);
      }
    });
  };

  let colheita;
  try {
    colheita = await colherPortal({
      credencial: decifrar(fonte.credencialCifrada),
      categorias,
      fonte: { name: fonte.nome, type: fonte.tipo },
      ritmoMs: portal.ritmoMs,
      porPagina: portal.porPagina,
      limite: limiteDaFonte(),
      sinal,
      aoGuardar: (produto) => {
        buffer.push(produto);
        if (buffer.length >= lote) {
          const produtos = buffer;
          buffer = [];
          gravarLote(produtos);
        }
      },
      aoProgredir: aoProgredir
        ? ({ total, feitas, visitadas }) =>
            aoProgredir({ total: total ?? fonte.produtosNoSite ?? 0, feitas, visitadas, retomados: 0 })
        : undefined,
    });
  } catch (erro) {
    // O que ja foi lido fica gravado; a coleta nao fecha.
    await gravacoes;
    if (buffer.length > 0) {
      await gravarColeta({ fonte, produtos: buffer, origem: "site", fecharColeta: false }).catch((falha) =>
        console.error(`lote final de ${buffer.length} nao gravado: ${falha.message}`),
      );
    }
    throw erro;
  }

  await gravacoes;

  const resumo =
    `${colheita.produtos} produto(s) em ${categorias.length} categoria(s) · ${colheita.visitas} pedido(s) ao portal` +
    ` · ${colheita.porCategoria.map((c) => `${c.url.split("/").pop()} ${c.lidos}/${c.total ?? "?"}`).join(", ")}`;

  const final = await gravarColeta({
    fonte,
    produtos: buffer,
    origem: "site",
    resumo,
    duracaoMs: Date.now() - comecou,
    inicioDaColeta: inicio,
    totalDaColeta: colheita.produtos,
  });

  await atualizarTotaisDasCategorias(fonte.id, colheita.porCategoria);

  return {
    total: colheita.produtosNoSite ?? colheita.produtos,
    feitas: colheita.produtos,
    produtos: colheita.produtos,
    visitas: colheita.visitas,
    resumo,
    gravacao: {
      gravados: gravados + final.gravados,
      novos: acumulado.novos + final.novos,
      atualizados: acumulado.atualizados + final.atualizados,
      inalterados: acumulado.inalterados + final.inalterados,
      precosMudaram: acumulado.precosMudaram + final.precosMudaram,
      semChave: acumulado.semChave + final.semChave,
    },
    produtosNoSite: colheita.produtosNoSite,
    produtosNoSiteParcial: false,
  };
}

/**
 * Varredura de fornecedor cujo catalogo e UM arquivo JavaScript (R&AC, 10/10/2026).
 *
 * Le o arquivo, junta com o que ja esta guardado e grava de uma vez: a trava de queda
 * (lista muito menor que a anterior) precisa da lista inteira, como na lista de arquivo.
 */
async function varrerCatalogoJs(fonte, catalogo, aoProgredir, sinal) {
  return varrerCatalogoDeLista(fonte, aoProgredir, sinal, {
    colher: () =>
      colherCatalogoJs({
        urlBase: enderecoDaFonte(fonte),
        caminho: catalogo.caminho,
        caminhoFamilias: catalogo.familias,
        fonte: { name: fonte.nome, type: fonte.tipo },
        sinal,
      }),
    resumoDe: (quantos) => `${quantos} produto(s) do catálogo do site (arquivo ${catalogo.caminho}) · sem preço: o site vende por orçamento`,
  });
}

/**
 * Loja Shopify por tras de um site proprio (Prado): o catalogo em JSON e a lista inteira,
 * com preco. Mesmo caminho de gravacao do catalogo em arquivo.
 */
async function varrerCatalogoShopify(fonte, catalogo, aoProgredir, sinal) {
  return varrerCatalogoDeLista(fonte, aoProgredir, sinal, {
    colher: () =>
      colherCatalogoShopify({
        loja: catalogo.loja,
        urlProduto: catalogo.urlProduto,
        supabase: catalogo.supabase ?? null,
        fonte: { name: fonte.nome, type: fonte.tipo },
        sinal,
      }),
    resumoDe: (quantos) => `${quantos} produto(s) do catálogo do Shopify (${catalogo.loja}), sem abrir página`,
  });
}

/// O que o catalogo em arquivo (R&AC) e o do Shopify (Prado) tem em comum: uma lista inteira
/// lida de uma vez, a trava de queda e a gravacao de uma vez.
async function varrerCatalogoDeLista(fonte, aoProgredir, sinal, { colher, resumoDe }) {
  const comecou = Date.now();
  const colheita = await colher();

  if (colheita.erro) return { total: 0, feitas: 0, produtos: 0, visitas: colheita.visitas, erro: colheita.erro };

  if (aoProgredir) await aoProgredir({ total: colheita.produtos.length, feitas: colheita.produtos.length, visitadas: colheita.visitas });
  sinal?.throwIfAborted();

  const anteriores = await lerProdutosDaFonte(fonte.id);
  // O catalogo e uma lista inteira, como a de arquivo: a trava de queda vale (ela so
  // compara lista com lista, entao a origem e dada como "arquivo").
  const queda = quedaSuspeita({ anteriores, novos: colheita.produtos, origemAnterior: "arquivo" });
  if (queda) {
    return {
      total: colheita.produtos.length,
      feitas: 0,
      produtos: 0,
      visitas: colheita.visitas,
      erro: `o catálogo novo tem ${queda.agora} produto(s) contra ${queda.antes} da coleta anterior — ${queda.percentual}% sumiriam. Confira o site antes de tentar de novo.`,
    };
  }

  const resumo = resumoDe(colheita.produtos.length);
  const gravacao = await gravarColeta({
    fonte,
    produtos: colheita.produtos,
    origem: "site",
    resumo,
    duracaoMs: Date.now() - comecou,
    inicioDaColeta: new Date(comecou),
    totalDaColeta: colheita.produtos.length,
  });

  return {
    total: colheita.produtos.length,
    feitas: colheita.produtos.length,
    produtos: gravacao.gravados,
    visitas: colheita.visitas,
    resumo,
    gravacao,
    produtosNoSite: colheita.produtos.length,
    produtosNoSiteParcial: false,
    erro: null,
  };
}

export async function varrerFonte(fonte, aoProgredir, { sinal = null, inicioDaVarredura = null, enderecoUnico = null } = {}) {
  const comecou = Date.now();

  // PORTAL COM LOGIN, por categoria: tem caminho proprio, e vem antes da lista
  // de arquivo porque o portal ja traz preco.
  const portal = portalDoEndereco(fonte.dominio);
  if (portal && fonte.ativa && fonte.robotsPermite) {
    return varrerPortal(fonte, portal, aoProgredir, { sinal, inicioDaVarredura });
  }

  // FORNECEDOR COM LISTA NAO SE VARRE: reprocessa.
  //
  // A Fortek e um portal atras de login — varrer devolve zero. E onde ha lista
  // enviada, ela e a fonte melhor de qualquer jeito: traz preco e saldo, que a
  // vitrine de atacado nao publica.
  //
  // A Fortek e a excecao (01/11/2026): as tres listas do portal sao baixadas aqui, guardadas como se o operador as
  // tivesse enviado (continuam baixaveis na tela) e reprocessadas pelo mesmo caminho. Falha ao baixar nao toca no
  // que esta gravado: a varredura termina com erro e o relatorio semanal mostra.
  const regras = fonte.tipo === "FORNECEDOR" ? regrasDoFornecedor({ nome: fonte.nome, url: `https://${fonte.dominio}` }) : {};
  if (regras.listasDoPortalBenser && fonte.ativa) {
    const baixadas = await baixarListasDaBenser({ buscar: buscarBytes, sinal });
    if (baixadas.erro) {
      return { total: PAGINAS_DA_BENSER.length, feitas: 0, produtos: 0, erro: baixadas.erro };
    }
    sinal?.throwIfAborted();
    const listaArquivos = await guardarArquivosOriginais(fonte.dominio, baixadas.arquivos);
    const listaEnviadaEm = new Date();
    await prisma.fonteColeta.update({ where: { id: fonte.id }, data: { listaArquivos, listaEnviadaEm } });
    return reprocessarArquivos({ ...fonte, listaArquivos, listaEnviadaEm }, aoProgredir, sinal);
  }

  // Nightech (04/12/2026, pedido do dono): o catalogo vem do portal B2B, com a senha de NIGHTECH_SENHA, no lugar da
  // planilha por e-mail. Mesmo molde da Fortek: guardado como lista enviada e reprocessado. Falha nao toca no gravado.
  if (regras.catalogoDoPortalNightech && fonte.ativa) {
    const baixado = await baixarCatalogoDaNightech({ senha: process.env.NIGHTECH_SENHA, sinal });
    if (baixado.erro) return { total: 1, feitas: 0, produtos: 0, erro: baixado.erro };
    sinal?.throwIfAborted();
    const listaArquivos = await guardarArquivosOriginais(fonte.dominio, baixado.arquivos);
    const listaEnviadaEm = new Date();
    await prisma.fonteColeta.update({ where: { id: fonte.id }, data: { listaArquivos, listaEnviadaEm } });
    return reprocessarArquivos({ ...fonte, listaArquivos, listaEnviadaEm }, aoProgredir, sinal);
  }

  if (fonte.tipo === "FORNECEDOR" && fonte.ativa && fonte.listaArquivos?.length > 0) {
    return reprocessarArquivos(fonte, aoProgredir, sinal);
  }

  const limite = limiteDaFonte();
  const catalogoJs = catalogoJsDoEndereco(fonte.dominio);
  if (catalogoJs && fonte.ativa && fonte.robotsPermite) {
    return varrerCatalogoJs(fonte, catalogoJs, aoProgredir, sinal);
  }
  const catalogoShopify = catalogoShopifyDoEndereco(fonte.dominio);
  if (catalogoShopify && fonte.ativa && fonte.robotsPermite) {
    return varrerCatalogoShopify(fonte, catalogoShopify, aoProgredir, sinal);
  }

  // Pausada e bloqueada nao se varre. "Pausar mantem tudo que ja foi coletado"
  // e uma promessa da tela: varrer assim mesmo a quebraria.
  if (!fonte.robotsPermite || !fonte.ativa) {
    return {
      total: limite,
      feitas: 0,
      produtos: 0,
      erro: fonte.robotsPermite ? "fonte pausada" : "robots.txt do site nos barra",
    };
  }

  // A barra anda contra o tamanho conhecido do catalogo: contra o teto de 20.000,
  // uma loja de 400 itens terminaria parecendo parada em 2%.
  const esperado = fonte.produtosNoSite ?? limite;

  /*
    GRAVA EM LOTES, DURANTE A VARREDURA — pedido do dono em 16/09/2026.

    Gravar so no fim custou varreduras inteiras: a Casa da Robotica tinha aberto
    1.157 paginas quando o Node derrubou o worker, e nada foi salvo; o Eletrogate
    passou de 2.000 produtos em memoria com dias de navegacao ainda pela frente.
    Agora a queda perde no maximo o lote aberto.

    Os lotes sao gravados EM FILA (`gravacoes`), um depois do outro: produto e
    achado dentro de chamada que ninguem aguarda, e duas transacoes da mesma fonte
    ao mesmo tempo tentariam criar a mesma chave. O lote sai do buffer ANTES de
    gravar, entao nenhum produto entra em dois.
  */
  const inicio = inicioDaVarredura ?? new Date();
  // RETOMADA (16/09/2026): o que os lotes ja salvaram desde o inicio desta
  // varredura. Com lote de 10, a queda custa no maximo 9 produtos, e nao a loja.
  const jaColetadas = inicioDaVarredura
    ? new Set((await enderecosGravadosDesde(fonte.id, inicioDaVarredura)).map(enderecoComparavel))
    : null;
  let buffer = [];
  let gravacoes = Promise.resolve();
  const acumulado = { novos: 0, atualizados: 0, inalterados: 0, precosMudaram: 0, semChave: 0 };
  let gravadosEmLote = 0;

  /*
    SITE EM MOEDA ESTRANGEIRA (SparkFun e Adafruit, 08/11/2026, pedido do dono): o normalizador deixa `prices.moeda`
    quando a pagina declara "USD", e o preco e convertido em reais AQUI, antes de cada gravacao, com a PTAX do dia e o
    fator do fornecedor ligado a fonte (a mesma regra da lista em dolar da NexMind). A cotacao e o fator sao buscados uma
    vez por varredura, e so quando aparece produto em dolar: loja em real nao paga a consulta ao Banco Central.
  */
  let cambioDoSite = null;
  const obterCambio = async () => {
    cambioDoSite ??= (async () => {
      const [{ garantirCotacaoDoDia }, { fator }] = await Promise.all([import("@/lib/cotacaoDoDia"), cambioDoFornecedor(fonte)]);
      return { cotacao: await garantirCotacaoDoDia(), fator };
    })();
    return cambioDoSite;
  };
  const gravarDoSite = async (args) => {
    await converterProdutosDoSite(args.produtos, obterCambio);
    return gravarColeta(args);
  };

  const gravarLote = (lote) => {
    gravacoes = gravacoes.then(async () => {
      try {
        const parcial = await gravarDoSite({
          fonte,
          produtos: lote,
          origem: "site",
          fecharColeta: false,
        });
        gravadosEmLote += parcial.gravados;
        for (const campo of Object.keys(acumulado)) acumulado[campo] += parcial[campo] ?? 0;
      } catch (erro) {
        // Lote que falhou volta para a gravacao final, em vez de sumir.
        console.error(`lote de ${lote.length} produto(s) nao gravado: ${erro.message}`);
        buffer = lote.concat(buffer);
      }
    });
  };

  // OS ENDERECOS DA FONTE (20/10/2026): a lista de categorias que o operador cadastrou, uma colheita por endereco; sem
  // lista, a loja inteira como sempre foi (com o filtro de texto antigo da Secao, se a fonte tiver um).
  const comLista = Array.isArray(fonte.categorias) && fonte.categorias.some((item) => item?.url);
  const todosOsEnderecos = enderecosDaVarredura(fonte.categorias, enderecoDaFonte(fonte));
  // "Varrer so este endereco": uma categoria da lista. Varredura parcial NAO fecha a coleta da fonte (o resto da loja nao foi
  // visto agora e apareceria como "nao visto desde" na tela).
  const soUm = comLista && enderecoUnico ? todosOsEnderecos.filter((item) => item.url === enderecoUnico) : [];
  const parcial = soUm.length > 0 && todosOsEnderecos.length > 1;
  const enderecos = soUm.length > 0 ? soUm : todosOsEnderecos;

  let colheita;
  try {
    colheita = await (comLista ? colherVariasUrls : colherProdutos)({
      ...(comLista
        ? { enderecos }
        : { url: enderecoDaFonte(fonte) }),
      nome: fonte.nome,
      tipo: fonte.tipo,
      limite,
      orcamento: ORCAMENTO_PAGINAS,
      sinal,
      jaColetadas,
      // Os produtos ja vao para o banco em lotes (`aoGuardar`); daqui para baixo so se conta `colheita.produtos`.
      // Reter a lista inteira ate o fim (18 mil produtos na Mamute) derrubou o worker da VPS por falta de heap.
      reterProdutos: false,
      // O andamento e contado em PRODUTOS, nao em paginas abertas: e o numero que
      // o operador pediu ("20 de cada"), e paginas abertas sobem sem parar em
      // loja que exige muita navegacao ate achar produto.
      // `visitadas` vai junto: e o sinal de vida do worker no trecho em que ele
      // abre pagina atras de pagina sem achar produto novo (ver worker.js).
      aoProgredir: aoProgredir
        ? ({ produtos, visitadas, retomados }) =>
            aoProgredir({ total: esperado, feitas: produtos, visitadas, retomados: retomados ?? 0 })
        : undefined,
      aoGuardar: (produto) => {
        buffer.push(produto);
        if (buffer.length >= LOTE_GRAVACAO) {
          const lote = buffer;
          buffer = [];
          gravarLote(lote);
        }
      },
    });
  } catch (erro) {
    /*
      CANCELADA OU QUEBRADA NO MEIO: o que ja foi achado e gravado antes de sair.

      Sem isto, o lote aberto (ate 9 produtos) sumia, e os lotes em voo terminavam
      depois de o worker ja ter dado o job por encerrado — escrevendo no banco com
      outra varredura da mesma fonte talvez ja em andamento. A coleta NAO e fechada
      (`fecharColeta: false`): a lista da tela continua mostrando a anterior.
    */
    await gravacoes;
    if (buffer.length > 0) {
      await gravarDoSite({ fonte, produtos: buffer, origem: "site", fecharColeta: false }).catch(
        (falha) => console.error(`lote final de ${buffer.length} nao gravado: ${falha.message}`),
      );
    }
    throw erro;
  }

  // Os lotes em voo terminam antes da gravacao final.
  await gravacoes;

  const retomados = colheita.retomados ?? 0;

  if (colheita.produtos.length === 0 && retomados === 0) {
    return {
      total: esperado,
      feitas: 0,
      produtos: 0,
      visitas: colheita.visitas,
      erro: colheita.motivo ?? "nenhum produto válido",
    };
  }

  const resumo =
    `${colheita.produtos.length} produto(s) em ${colheita.visitas} página(s) · ` +
    `formatos: ${colheita.formatos.join(", ")}` +
    (colheita.ritmoMs ? ` · site pede ${colheita.ritmoMs / 1000}s entre visitas` : "") +
    (retomados > 0 ? ` · ${retomados} retomado(s) de antes de uma interrupcao` : "");

  // A gravacao final leva so o que sobrou no buffer, e FECHA a coleta com a data
  // do inicio e o total da varredura inteira.
  const final = await gravarDoSite({
    fonte,
    produtos: buffer,
    origem: "site",
    ...(parcial ? { fecharColeta: false } : {}),
    resumo,
    duracaoMs: Date.now() - comecou,
    inicioDaColeta: inicio,
    totalDaColeta: gravadosEmLote + buffer.length + retomados,
  });

  const gravacao = {
    gravados: gravadosEmLote + final.gravados,
    novos: acumulado.novos + final.novos,
    atualizados: acumulado.atualizados + final.atualizados,
    inalterados: acumulado.inalterados + final.inalterados,
    precosMudaram: acumulado.precosMudaram + final.precosMudaram,
    semChave: acumulado.semChave + final.semChave,
  };

  // Quantos produtos cada endereco da lista rendeu, para a tela de Enderecos mostrar ao lado do link. So os que a
  // varredura mediu: o total de um endereco que nao disse quantos tem nao apaga o numero bom da vez anterior.
  if (comLista && Array.isArray(colheita.porUrl)) {
    await atualizarTotaisDasCategorias(
      fonte.id,
      colheita.porUrl.map((item) => ({ url: item.url, total: item.produtosNoSite ?? item.produtos, lidos: item.produtos })),
    ).catch((falha) => console.error(`totais dos enderecos nao gravados: ${falha.message}`));
  }

  return {
    total: esperado,
    feitas: colheita.produtos.length + retomados,
    produtos: gravacao.gravados + retomados,
    retomados,
    visitas: colheita.visitas,
    resumo,
    gravacao,
    /*
      O TAMANHO DO CATALOGO, que a colheita ja mede a cada varredura.

      Vem `null` quando a varredura nao provou o total (ver `produtosNoSite` em
      colher.js: endereco no sitemap nao e produto). Quem grava decide o que
      fazer com o null — aqui nao se inventa numero.
    */
    produtosNoSite: colheita.produtosNoSite ?? null,
    produtosNoSiteParcial: colheita.produtosNoSiteParcial ?? false,
    // Colheita que ficou abaixo do pedido nao e erro: a loja pode nao ter 20
    // produtos legiveis. Dizer quantos vieram e mais util que falhar.
    erro: null,
  };
}
