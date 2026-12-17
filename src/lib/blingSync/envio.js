import { validar } from "@/lib/anuncios/canais/bling";
import {
  assinaturaDoRise,
  camposDoVinculo,
  diferencas,
  diferencasDoVinculo,
  fornecedoresSemCnpj,
  normalizarDoBling,
  normalizarDoRise,
  normalizarFornecedoresDoRise,
  pecasDoRise,
} from "@/lib/blingSync/campos";
import { clienteBling } from "@/lib/blingSync/cliente";
import { assinaturaDasFotos } from "@/lib/blingSync/estado";
import { montarCorpoDeCadastro, montarCorpoDeFotos, montarCorpoParcial } from "@/lib/blingSync/corpo";
import { fotosDoBling, fotosDoRise, md5DasFotosDoBling, md5DasFotosDoRise, planoDasFotos } from "@/lib/blingSync/fotos";
import { config } from "@/lib/integracoes/config";
import { buscarNoBling, codigosDasPecasNoBling, lerProdutoDoRise } from "@/lib/blingSync/leitura";
import { ajusteLiquido } from "@/lib/blingSync/estoque";
import { iniciarProgresso } from "@/lib/blingSync/progresso";
import { lerSaldosDoBling } from "@/lib/blingSync/saldos";
import { prisma } from "@/lib/db";
import { RECUSA_DO_INSUMO } from "@/lib/insumos/cadastro";

/**
 * O ENVIO do Rise para o Bling: os campos de um produto que ja exista la (`sincronizarProduto`), o
 * cadastro de um produto novo (`cadastrarNoBling`), com os fornecedores e a copia de seguranca, e os
 * ajustes de estoque pendentes (`enviarAjustesDeEstoque`). E a parte da sincronizacao que ESCREVE no
 * Bling, e a conta e real (1.007 anuncios e estoque de verdade), entao a ordem de cada passo e o que
 * protege:
 *
 * - `cliente.exigirEscrita(sku)` vem ANTES de qualquer chamada: com a trava fechada (BLING_ESCRITA
 *   ou o codigo fora de BLING_ESCRITA_CODIGOS) nada sai, nem leitura, e nao fica meio envio.
 * - O alvo de toda escrita e o id que a busca por codigo DESTE envio achou (Emenda 11), nunca um
 *   `blingId` guardado: o guardado pode ser de um produto apagado e recriado no Bling.
 * - Escrita nunca e repetida aqui: se o Bling processou e a resposta se perdeu, repetir duplicaria.
 * - So depois de tudo dar certo o Rise grava `blingAssinatura` e `blingSincronizadoEm` (o icone
 *   verde). Qualquer falha devolve `ok: false` dizendo o que falhou, e o selo continua aceso.
 *
 * O cliente entra por parametro (`clienteBling()` por padrao), como em toda a sincronizacao: o
 * teste passa o Bling falso. Nenhuma das duas funcoes lanca para a tela: erro vira `ok: false` com
 * `erro` em portugues.
 */

/// O Bling recusa nome com mais de 120 caracteres (`ProdutosDadosDTO`). O Rise recusa antes, com a
/// razao, em vez de cortar: um nome cortado no meio mudaria o anuncio sem ninguem decidir.
const LIMITE_DO_NOME = 120;

/// Copias de seguranca guardadas por produto; as mais velhas saem a cada envio.
const COPIAS_GUARDADAS = 3;

/// Erro cuja mensagem ja esta pronta para a tela.
class FalhaDoEnvio extends Error {}

const mensagemDe = (erro) => erro?.message ?? String(erro);

function textoDaFalha(erro) {
  return erro instanceof FalhaDoEnvio ? erro.message : `Erro inesperado no envio ao Bling: ${mensagemDe(erro)}`;
}

/// So os digitos (o Bling guarda o documento do contato assim).
const digitos = (valor) => String(valor ?? "").replace(/\D/g, "");

/// Sem acento, sem caixa e sem espacos sobrando: e assim que um nome do Rise "e igual" ao do Bling.
function paraComparar(texto) {
  return String(texto ?? "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/// Id do Bling valido (inteiro positivo), ou null.
function idOuNull(valor) {
  const id = Number(valor);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

/// Lista `data` de uma resposta do Bling (vazia se nao veio lista).
const listaDe = (resposta) => (Array.isArray(resposta?.dados?.data) ? resposta.dados.data : []);

// ---------------------------------------------------------------------------
// Um envio por produto de cada vez
// ---------------------------------------------------------------------------

/**
 * Produtos com envio em andamento NESTE processo. O clique duplo que chega junto (antes de o
 * primeiro terminar) leria o Bling antes da escrita do outro e escreveria de novo: no cadastro,
 * dois `POST /produtos` criariam o mesmo codigo duas vezes no Bling, e dai em diante a busca so
 * diria "mais de um". O segundo pedido e recusado na hora, sem chamada nenhuma. (So vale dentro
 * de um processo; a tela tambem desabilita o botao enquanto envia.)
 */
const emAndamento = new Set();

async function umPorVez(produtoId, recusar, executar) {
  const chave = String(produtoId ?? "");
  if (emAndamento.has(chave)) {
    return recusar("Já há um envio deste produto ao Bling em andamento. Aguarde terminar e confira o resultado.");
  }
  emAndamento.add(chave);
  try {
    return await executar();
  } finally {
    emAndamento.delete(chave);
  }
}

// ---------------------------------------------------------------------------
// Leitura, trava e escrita, com a mensagem pronta
// ---------------------------------------------------------------------------

async function lerDoRise(produtoId) {
  let produto;
  try {
    produto = await lerProdutoDoRise(produtoId);
  } catch (erro) {
    throw new FalhaDoEnvio(`Não foi possível ler o produto no Rise: ${mensagemDe(erro)}`);
  }
  if (!produto) throw new FalhaDoEnvio("Produto não encontrado no Rise.");
  // Insumo so existe no Rise: toda porta de escrita no Bling le o produto por aqui, antes da trava e da 1a chamada.
  if (produto.insumo) throw new FalhaDoEnvio(RECUSA_DO_INSUMO);
  return produto;
}

/// A trava (BLING_ESCRITA e a lista de codigos liberados). Recusada, nada foi chamado.
function exigirEscrita(cliente, sku) {
  try {
    cliente.exigirEscrita(sku);
  } catch (erro) {
    throw new FalhaDoEnvio(mensagemDe(erro));
  }
}

async function buscar(cliente, sku) {
  try {
    return await buscarNoBling(cliente, sku);
  } catch (erro) {
    // `buscarNoBling` ja traduz o HTTP; aqui so se diz que nada foi enviado.
    throw new FalhaDoEnvio(`Não foi possível ler o produto no Bling, e nada foi enviado: ${mensagemDe(erro)}`);
  }
}

function recusaPorDuplicado(sku, quantidade) {
  return new FalhaDoEnvio(
    `Há mais de um produto com o código ${sku} no Bling (${quantidade} encontrados). O Rise não escolhe um sozinho: ` +
      "deixe só um com esse código no Bling e tente de novo. Nada foi enviado.",
  );
}

/// Sem caixa e sem espacos nas pontas, como a busca por codigo (`leitura.js`) e a trava compararam.
const chaveDoCodigo = (codigo) => String(codigo ?? "").trim().toLowerCase();

/**
 * Antes de CRIAR: o codigo pode existir no Bling como produto INATIVO, que a busca por codigo nao ve
 * (`GET /produtos?codigos[]=` so devolve ativos). Criar outro com o mesmo codigo duplicaria o
 * produto, e o novo nasceria sem estoque, sem fotos e sem os anuncios do ML e da Loja Integrada, que
 * continuam ligados ao inativo. Dois sinais, nesta ordem:
 * (a) a mesma busca por codigo entre os INATIVOS (`criterio=3`; medido em 05/10/2026: devolve so
 *     inativos, e codigo ativo ou inexistente volta vazio). Cobre o produto sem `blingId` guardado,
 *     como o criado a mao no Rise;
 * (b) o `blingId` guardado (pela importacao): se ele ainda aponta para um produto deste codigo que nao
 *     foi excluido (`situacao` diferente de "E"), recusa. 404 (apagado de verdade) ou produto de outro
 *     codigo: o codigo esta livre e o cadastro segue.
 * Qualquer erro nestas leituras: na duvida, nao cria.
 *
 * O `blingId` aqui e so sinal de recusa, NUNCA alvo de escrita (Emenda 11): o produto criado e os
 * vinculos usam o id que a resposta do POST devolver.
 */
async function recusarSeExisteInativo(cliente, produto) {
  const existeInativo = () =>
    new FalhaDoEnvio("Este código existe no Bling como produto inativo: reative-o lá e use Sincronizar. Nada foi criado.");

  const inativos = await ler(cliente, "/produtos", { "codigos[]": [produto.sku], criterio: 3 }, "a busca do código entre os produtos inativos");
  if (!Array.isArray(inativos.dados?.data)) {
    throw new FalhaDoEnvio("O Bling respondeu a busca entre os produtos inativos sem a lista. Nada foi criado; tente de novo.");
  }
  if (inativos.dados.data.some((item) => chaveDoCodigo(item?.codigo) === chaveDoCodigo(produto.sku))) throw existeInativo();

  const id = idOuNull(produto.blingId);
  if (!id) return;

  const naoConferido = (motivo) =>
    new FalhaDoEnvio(`Não foi possível conferir no Bling o produto já ligado a este (id ${id}): ${motivo}. Nada foi criado; tente de novo em alguns instantes.`);
  let resposta;
  try {
    resposta = await cliente.get(`/produtos/${id}`);
  } catch (erro) {
    throw naoConferido(mensagemDe(erro));
  }
  if (resposta?.status === 404) return;
  if (!resposta?.ok) throw naoConferido(`o Bling recusou a leitura (${motivoDoBling(resposta)})`);

  const lido = resposta.dados?.data;
  if (lido && chaveDoCodigo(lido.codigo) === chaveDoCodigo(produto.sku) && lido.situacao !== "E") throw existeInativo();
}

// ---------------------------------------------------------------------------
// Composicao (kit): as pecas achadas no Bling PELO CODIGO, neste envio
// ---------------------------------------------------------------------------

/**
 * O id no Bling de cada peca do kit do Rise, achado pela busca por codigo FEITA AGORA (Emenda 11): o
 * `blingId` guardado na peca nunca e usado, porque pode ser de um produto apagado e recriado la.
 * Qualquer peca que falte, se repita ou seja ela mesma um kit no Bling recusa o envio inteiro ANTES da
 * escrita: um kit com uma peca a menos no Bling venderia o que nao tem.
 *
 * @returns {Promise<{id: number, quantidade: number}[]>} na ordem de `pecasDoRise` (por codigo).
 */
async function acharPecasNoBling(cliente, produto) {
  const pecas = pecasDoRise(produto);
  if (pecas.length === 0) {
    throw new FalhaDoEnvio("O kit está sem peças no Rise: preencha a aba Composição antes de enviar. Nada foi enviado.");
  }
  const achadas = [];
  for (const peca of pecas) {
    const achado = await buscar(cliente, peca.codigo);
    if (achado.situacao === "duplicado") {
      throw new FalhaDoEnvio(`A peça ${peca.codigo} aparece ${achado.quantidade} vezes no Bling: deixe só uma com esse código. Nada foi enviado.`);
    }
    if (achado.situacao !== "existe") {
      throw new FalhaDoEnvio(`A peça ${peca.codigo} não foi achada entre os produtos ativos do Bling: cadastre-a (ou reative) lá antes do kit. Nada foi enviado.`);
    }
    if (achado.produto?.formato === "E") {
      throw new FalhaDoEnvio(`A peça ${peca.codigo} é um kit no Bling, e kit dentro de kit não é enviado. Nada foi enviado.`);
    }
    achadas.push({ id: achado.id, quantidade: peca.quantidade });
  }
  return achadas;
}

/// Os codigos das pecas do kit que JA esta no Bling (para comparar a composicao). Falhou: nada e enviado.
async function lerCodigosDasPecas(cliente, bling) {
  try {
    return await codigosDasPecasNoBling(cliente, bling);
  } catch (erro) {
    throw new FalhaDoEnvio(`Não foi possível ler a composição do kit no Bling, e nada foi enviado: ${mensagemDe(erro)}`);
  }
}

// ---------------------------------------------------------------------------
// Fotos: o Bling baixa por link, em segundo plano, e so tira foto com lista vazia (medido em 14/10/2026)
// ---------------------------------------------------------------------------

/// A leitura que confere se o Bling ja terminou: a cada 3 s, ate 60 s. O Bling responde 200 ao PATCH e baixa
/// a foto depois (alguns segundos), entao a leitura logo em seguida ainda mostra a lista antiga.
const TENTATIVAS_DAS_FOTOS = 20;
const INTERVALO_DAS_FOTOS_MS = 3000;
const esperarPadrao = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/// Quantas fotos o Bling mostra agora no produto, ate bater `quantidade` ou acabarem as tentativas.
async function aguardarFotos(cliente, idNoBling, quantidade, esperar) {
  let total = -1;
  for (let tentativa = 0; tentativa < TENTATIVAS_DAS_FOTOS; tentativa++) {
    const resposta = await ler(cliente, `/produtos/${idNoBling}`, undefined, "a conferência das fotos");
    total = fotosDoBling(resposta.dados?.data).length;
    if (total === quantidade) return { chegou: true, total };
    await esperar(INTERVALO_DAS_FOTOS_MS);
  }
  return { chegou: false, total };
}

/**
 * Decide o que fazer com as fotos ANTES de qualquer escrita: abre as do Rise (md5 do conteudo) e as do Bling
 * e compara (`planoDasFotos`). Foto do Rise que nao esta no disco recusa o envio inteiro, antes de mexer em
 * nada: apagar as do Bling e nao conseguir mandar as novas deixaria o produto sem foto.
 *
 * Sem foto no Rise, nada se faz (foto vazia nunca apaga a do Bling). Sem `APP_URL_PUBLICA` (o Rise do PC) o
 * Bling nao alcanca as fotos: o envio dos campos segue e as fotos ficam de fora, com o aviso.
 *
 * @param {object|null} bling o produto lido no Bling (`null` no cadastro: ainda nao tem foto nem video).
 */
async function prepararFotos(produto, bling, dependencias) {
  const fotosRise = fotosDoRise(produto, config.appUrlPublica);
  if (fotosRise.length === 0) return { acao: "nenhuma", enviar: [], jaTem: 0, videoUrl: "" };
  if (fotosRise.some((foto) => !foto.url)) {
    return {
      acao: "pulada",
      enviar: [],
      jaTem: 0,
      videoUrl: "",
      aviso: "As fotos não foram enviadas: este Rise não tem endereço público (APP_URL_PUBLICA) e o Bling só busca foto por link público. Use o Rise da VPS.",
    };
  }

  const md5Rise = await md5DasFotosDoRise(produto, fotosRise, { bytesDoRise: dependencias.bytesDoRise });
  const sumida = fotosRise.find((_, indice) => md5Rise[indice] === null);
  if (sumida) {
    throw new FalhaDoEnvio(`A foto ${sumida.arquivo} não abre no disco do Rise: nenhuma foto foi enviada e nada foi alterado no Bling. Reenvie a foto no cadastro do produto.`);
  }

  const doBling = fotosDoBling(bling);
  const md5Bling = await md5DasFotosDoBling(doBling, { bytesDoBling: dependencias.bytesDoBling });
  const plano = planoDasFotos(md5Rise, md5Bling);
  return {
    acao: plano.acao,
    enviar: plano.enviar.map((indice) => fotosRise[indice].url),
    // A lista inteira do PATCH no acrescentar (o Bling troca as fotos pela lista enviada, `planoDasFotos`).
    lista: (plano.lista ?? plano.enviar).map((indice) => fotosRise[indice].url),
    jaTem: doBling.length,
    videoUrl: String(bling?.midia?.video?.url ?? ""),
    // Comparadas pelo CONTEUDO (nao so pela quantidade): so assim "nenhuma" prova que o Bling tem as fotos de agora.
    conferidas: !plano.porContagem,
  };
}

/**
 * Executa o plano de `prepararFotos` no produto do Bling.
 *
 * - `acrescentar`: manda a lista inteira na ordem do Rise (o Bling troca as fotos pela lista) e espera o Bling baixar.
 * - `substituir`: manda a lista VAZIA (e a unica forma de tirar foto), espera o Bling apagar de verdade e so
 *   entao manda as do Rise. Se ele nao terminar de apagar em 60 s, para: nada novo foi enviado e o proximo
 *   Sincronizar recomeca (o estado do Bling e o que decide o plano, nao uma lembranca nossa).
 * - Depois do envio, se o Bling ainda nao mostra todas, nao e erro: ele aceitou e segue baixando. Vai como
 *   aviso, e repetir o envio seria seguro (ele nao duplica).
 *
 * @returns {Promise<{acao: string, enviadas: number, aviso?: string|null}>}
 */
async function executarFotos(cliente, idNoBling, plano, dependencias) {
  if (plano.acao === "nenhuma") return { acao: "nenhuma", enviadas: 0 };
  if (plano.acao === "pulada") return { acao: "pulada", enviadas: 0, aviso: plano.aviso };
  const esperar = dependencias.esperar ?? esperarPadrao;

  let jaTem = plano.jaTem;
  if (plano.acao === "substituir" && jaTem > 0) {
    await escrever(() => cliente.patch(`/produtos/${idNoBling}`, montarCorpoDeFotos(plano.videoUrl, [])), "a retirada das fotos antigas");
    const apagadas = await aguardarFotos(cliente, idNoBling, 0, esperar);
    if (!apagadas.chegou) {
      throw new FalhaDoEnvio(
        `O Bling ainda não terminou de apagar as fotos antigas (mostra ${apagadas.total}). Nenhuma foto nova foi enviada; sincronize de novo em alguns instantes.`,
      );
    }
    jaTem = 0;
  }

  // No acrescentar vai a lista INTEIRA (as que o Bling ja tem, que sao o comeco dela, e as que faltam): mandar so as
  // que faltam apagou 4 das 5 fotos do 910207 em 09/11/2026, e a conferencia esperou 60 s por 5 que nunca chegavam.
  const links = plano.acao === "acrescentar" ? (plano.lista ?? plano.enviar) : plano.enviar;
  await escrever(() => cliente.patch(`/produtos/${idNoBling}`, montarCorpoDeFotos(plano.videoUrl, links)), "o envio das fotos");
  const esperadas = plano.acao === "acrescentar" ? links.length : jaTem + plano.enviar.length;
  const conferido = await aguardarFotos(cliente, idNoBling, esperadas, esperar);
  return {
    acao: plano.acao,
    enviadas: plano.enviar.length,
    aviso: conferido.chegou
      ? null
      : `O Bling aceitou as fotos, mas ainda mostra ${conferido.total} de ${esperadas}: ele baixa em segundo plano. Leia o Bling de novo em instantes; reenviar é seguro (ele não duplica).`,
  };
}

/// Roda as fotos e conta o resultado em `saida.fotos` (so quando algo foi feito ou pulado). A falha do meio
/// do caminho (Bling nao terminou de apagar) sobe como FalhaDoEnvio, e o que ja foi fica na `saida`.
async function executarFotosDoEnvio(cliente, idNoBling, plano, saida, dependencias) {
  const resultado = await executarFotos(cliente, idNoBling, plano, dependencias);
  if (resultado.acao !== "nenhuma") saida.fotos = { acao: resultado.acao, enviadas: resultado.enviadas };
  return resultado;
}

/// Recusa o nome acima do limite do Bling, com o tamanho (contado em caracteres, nao em bytes).
function exigirNomeNoLimite(nome) {
  const tamanho = Array.from(String(nome ?? "")).length;
  if (tamanho > LIMITE_DO_NOME) {
    throw new FalhaDoEnvio(
      `O nome tem ${tamanho} caracteres e o Bling aceita no máximo ${LIMITE_DO_NOME}. Encurte o nome no Rise e tente de novo. Nada foi enviado.`,
    );
  }
}

/// O que o Bling disse ao recusar: HTTP, descricao e os campos apontados.
function motivoDoBling(resposta) {
  const erro = resposta?.dados?.error;
  const descricao = erro?.description ?? erro?.message ?? null;
  const campos = (Array.isArray(erro?.fields) ? erro.fields : [])
    .map((campo) => [campo?.element, campo?.msg].filter(Boolean).join(": "))
    .filter(Boolean);
  let texto = `HTTP ${resposta?.status ?? "sem status"}`;
  if (descricao) texto += `: ${descricao}`;
  if (campos.length) texto += ` (${campos.join("; ")})`;
  return texto;
}

function dicaDoStatus(status) {
  if (status === 429) return " O Bling limita a 3 chamadas por segundo na conta inteira: tente de novo em alguns instantes.";
  if (status === 401) return " Reconecte o Bling em Integrações e tente de novo.";
  // O Bling pode ter gravado e a resposta e que falhou: repetir as cegas duplicaria.
  if (status >= 500) return " O Bling pode ter gravado mesmo assim: confira no Bling antes de tentar de novo.";
  return "";
}

/// Leitura do Bling no meio do envio (contatos, vinculos). Falhou: lanca, nunca "nao achei".
async function ler(cliente, caminho, params, oQue) {
  let resposta;
  try {
    resposta = await cliente.get(caminho, params);
  } catch (erro) {
    throw new FalhaDoEnvio(`Não foi possível concluir ${oQue} no Bling: ${mensagemDe(erro)}`);
  }
  if (!resposta?.ok) {
    throw new FalhaDoEnvio(`O Bling recusou ${oQue} (${motivoDoBling(resposta)}).${dicaDoStatus(resposta?.status)}`);
  }
  return resposta;
}

/// Uma escrita, uma vez so. Falhou (recusa ou excecao): lanca com o motivo, e quem chama para.
async function escrever(chamada, oQue) {
  let resposta;
  try {
    resposta = await chamada();
  } catch (erro) {
    throw new FalhaDoEnvio(`Falha em ${oQue}: ${mensagemDe(erro)}. Se foi tempo esgotado ou rede, confira no Bling antes de tentar de novo.`);
  }
  if (!resposta?.ok) {
    throw new FalhaDoEnvio(`O Bling recusou ${oQue} (${motivoDoBling(resposta)}).${dicaDoStatus(resposta?.status)}`);
  }
  return resposta;
}

// ---------------------------------------------------------------------------
// Gravacoes no Rise
// ---------------------------------------------------------------------------

/**
 * A copia de seguranca: o produto do Bling como estava ANTES do PATCH e o resumo do que mudou. So
 * e chamada depois de o Bling aceitar (envio recusado nao deixa copia), e na mesma transacao apaga
 * as mais antigas, deixando as `COPIAS_GUARDADAS` mais recentes.
 */
async function gravarCopia(produtoId, conteudo, alteracoes) {
  try {
    await prisma.$transaction(async (tx) => {
      await tx.blingCopiaProduto.create({ data: { produtoId, conteudo, alteracoes } });
      const velhas = await tx.blingCopiaProduto.findMany({
        where: { produtoId },
        orderBy: [{ criadoEm: "desc" }, { id: "desc" }],
        skip: COPIAS_GUARDADAS,
        select: { id: true },
      });
      if (velhas.length) await tx.blingCopiaProduto.deleteMany({ where: { id: { in: velhas.map((copia) => copia.id) } } });
    });
  } catch (erro) {
    throw new FalhaDoEnvio(`Os campos foram enviados ao Bling, mas a cópia de segurança não foi gravada no Rise: ${mensagemDe(erro)}`);
  }
}

/**
 * Grava no produto o que so muda pelo envio, SEM subir o `atualizadoEm`: passar o valor atual
 * impede o `@updatedAt` do Prisma de trocar a data (sincronizar nao e editar, e a lista ordena por
 * `atualizadoEm`, entao o produto pularia para o topo). O mesmo valor no `where` e a conferencia de
 * que ninguem salvou o produto durante o envio: se salvou, nada e gravado (`count` 0), em vez de
 * apagar a data da edicao ou marcar como enviado o que mudou depois.
 */
async function gravarNoProduto(produto, dados) {
  const gravados = await prisma.produto.updateMany({
    where: { id: produto.id, atualizadoEm: produto.atualizadoEm },
    data: { ...dados, atualizadoEm: produto.atualizadoEm },
  });
  return gravados.count > 0;
}

/**
 * As fotos que o envio deixou no Bling, para o "!" de fotos (27/10/2026). So quando elas foram de fato conferidas ou
 * enviadas: envio sem link publico ("pulada") e "nenhuma" sem a conferencia pelo conteudo (produto sem foto, ou fotos
 * do Bling que nao abriram e foram contadas so pela quantidade) mantem o que estava gravado (`undefined` = nao grava).
 *
 * "nenhuma" CONFERIDA grava (17/12/2026, 121118): uma foto saiu do Rise depois do envio e o Bling ficou igual; o
 * registro velho mantinha o "!" aceso para sempre, porque so um envio de fotos o regravava e nao havia o que enviar.
 */
function fotosDoEnvio(produto, planoDasFotos) {
  if (!planoDasFotos || planoDasFotos.acao === "pulada") return undefined;
  if (planoDasFotos.acao === "nenhuma" && !planoDasFotos.conferidas) return undefined;
  return assinaturaDasFotos(produto.arquivos);
}

/// O icone verde: a data e a assinatura do que acabou de ser enviado (e as fotos, quando foram).
async function gravarSincronizado(produto, campos, fornecedores, planoDasFotos = null) {
  let gravou;
  try {
    const fotos = fotosDoEnvio(produto, planoDasFotos);
    gravou = await gravarNoProduto(produto, {
      blingSincronizadoEm: new Date(),
      // O preco de TABELA, nao o da promocao que `campos` pode carregar: a lista calcula a assinatura sem a promocao.
      blingAssinatura: assinaturaDoRise({ ...campos, preco: normalizarDoRise(produto, { tabela: true }).preco }, fornecedores),
      ...(fotos === undefined ? {} : { blingFotos: fotos }),
    });
  } catch (erro) {
    throw new FalhaDoEnvio(`O Bling recebeu o envio, mas o Rise não gravou que o produto foi sincronizado: ${mensagemDe(erro)}`);
  }
  if (!gravou) {
    throw new FalhaDoEnvio(
      "O Bling recebeu o envio, mas o produto foi alterado (ou excluído) no Rise durante o envio, então ele não foi marcado como sincronizado. Sincronize de novo para conferir.",
    );
  }
}

// ---------------------------------------------------------------------------
// Fornecedores: contato (Emenda 3) e vinculo (Emenda 4)
// ---------------------------------------------------------------------------

/// O id do tipo de contato "Fornecedor" desta conta, lido de `GET /contatos/tipos` (os ids sao da
/// conta, nunca fixos) uma vez por envio. Sem o tipo, nada e criado.
async function idDoTipoFornecedor(cliente, memoria) {
  if (memoria.idDoTipo === undefined) {
    const tipos = listaDe(await ler(cliente, "/contatos/tipos", undefined, "a leitura dos tipos de contato"));
    const tipo = tipos.find((candidato) => paraComparar(candidato?.descricao) === "fornecedor");
    memoria.idDoTipo = idOuNull(tipo?.id);
  }
  if (!memoria.idDoTipo) {
    throw new FalhaDoEnvio("o Bling não tem o tipo de contato Fornecedor (GET /contatos/tipos), então o contato não foi criado. Crie o tipo no Bling e tente de novo.");
  }
  return memoria.idDoTipo;
}

/**
 * O contato do Bling deste fornecedor (Emenda 3), nesta ordem:
 * (a) pelo CNPJ (`numeroDocumento` com os 14 digitos);
 * (b) pelo nome: entre os resultados de `pesquisa` com o nome IGUAL ao do Rise (sem acento, caixa e
 *     espacos sobrando) e SEM documento, o primeiro que `GET /contatos/{id}` confirma ser do tipo
 *     Fornecedor. E usado como esta, sem escrever nele. Contato com documento nao entra aqui: se o
 *     documento fosse este CNPJ, (a) o teria achado, entao e outra empresa com o mesmo nome;
 * (c) so entao cria, com o CNPJ e o tipo Fornecedor. Buscar so pelo CNPJ e criar duplicaria quase
 *     todos os fornecedores: 578 dos 603 contatos Fornecedor do Bling nao tem documento.
 * Qualquer leitura que falhe interrompe ESTE fornecedor: "nao achei" por erro criaria um duplicado.
 *
 * As duas buscas vao com `criterio=1` (todos os contatos): o padrao do Bling e `3`, "ultimos
 * incluidos", e um contato antigo fora dele viraria um duplicado. Contato EXCLUIDO (`situacao` "E")
 * nunca e usado: vincular o produto a ele esconderia o fornecedor.
 */
async function contatoDoFornecedor(cliente, fornecedor, memoria) {
  const naoExcluido = (contato) => contato?.situacao !== "E";
  const porDocumento = listaDe(await ler(cliente, "/contatos", { numeroDocumento: fornecedor.cnpj, criterio: 1 }, "a busca do contato pelo CNPJ"));
  const peloCnpj = porDocumento.find((contato) => digitos(contato?.numeroDocumento) === fornecedor.cnpj && idOuNull(contato?.id) && naoExcluido(contato));
  if (peloCnpj) return idOuNull(peloCnpj.id);

  const nome = paraComparar(fornecedor.nome);
  if (nome) {
    const porNome = listaDe(await ler(cliente, "/contatos", { pesquisa: fornecedor.nome, criterio: 1 }, "a busca do contato pelo nome"));
    const candidatos = porNome.filter(
      (contato) => idOuNull(contato?.id) && paraComparar(contato?.nome) === nome && !digitos(contato?.numeroDocumento) && naoExcluido(contato),
    );
    for (const candidato of candidatos) {
      const id = idOuNull(candidato.id);
      const contato = (await ler(cliente, `/contatos/${id}`, undefined, "a leitura do contato achado pelo nome")).dados?.data;
      const ehFornecedor = (Array.isArray(contato?.tiposContato) ? contato.tiposContato : []).some((tipo) => paraComparar(tipo?.descricao) === "fornecedor");
      if (ehFornecedor && naoExcluido(contato)) return id;
    }
  }

  const idDoTipo = await idDoTipoFornecedor(cliente, memoria);
  const criado = await escrever(
    () => cliente.post("/contatos", { nome: fornecedor.nome, situacao: "A", tipo: "J", numeroDocumento: fornecedor.cnpj, tiposContato: [{ id: idDoTipo }] }),
    "a criação do contato",
  );
  const id = idOuNull(criado.dados?.data?.id);
  if (!id) throw new FalhaDoEnvio("o Bling aceitou a criação do contato, mas não devolveu o id dele. Confira o contato no Bling antes de tentar de novo.");
  return id;
}

/// O vinculo do Bling ja tem o que o Rise manda? A regra mora em campos.js, a mesma da tela do Bling.
function vinculoIgual(existente, desejado) {
  return diferencasDoVinculo(existente, desejado).length === 0;
}

/**
 * Cria ou atualiza o vinculo produto-fornecedor (Emenda 4). Os vinculos do produto sao lidos uma
 * vez por envio e casados por `fornecedor.id` (e pelo `produto.id`, para nunca tocar o vinculo de
 * outro produto). Igual: nenhuma chamada. Diferente: `PUT` no mesmo vinculo, com o vinculo INTEIRO
 * como veio do Bling e os campos do Rise por cima (o que o `PUT` faz com o campo omitido nao esta
 * documentado, e o `precoCompra`, que o Rise nao tem, nao pode sumir). Ausente: `POST`.
 * Devolve true quando escreveu.
 */
async function gravarVinculo(cliente, idProduto, contatoId, fornecedor, memoria) {
  if (!memoria.vinculos) {
    memoria.vinculos = listaDe(await ler(cliente, "/produtos/fornecedores", { idProduto }, "a leitura dos fornecedores do produto"));
  }
  const desejado = camposDoVinculo(fornecedor);
  const existente = memoria.vinculos.find((vinculo) => idOuNull(vinculo?.fornecedor?.id) === contatoId && idOuNull(vinculo?.produto?.id) === idProduto);

  if (existente) {
    if (vinculoIgual(existente, desejado)) return false;
    const idVinculo = idOuNull(existente.id);
    if (!idVinculo) throw new FalhaDoEnvio("o vínculo deste fornecedor no Bling veio sem um id válido; nada foi alterado.");
    const corpo = { ...existente, ...desejado, produto: { id: idProduto }, fornecedor: { id: contatoId } };
    delete corpo.id;
    await escrever(() => cliente.put(`/produtos/fornecedores/${idVinculo}`, corpo), "a atualização do vínculo do fornecedor com o produto");
    return true;
  }

  await escrever(
    () => cliente.post("/produtos/fornecedores", { ...desejado, produto: { id: idProduto }, fornecedor: { id: contatoId } }),
    "a criação do vínculo do fornecedor com o produto",
  );
  return true;
}

/**
 * Envia os fornecedores (ja normalizados: so os de CNPJ valido, um por CNPJ) ao produto `idProduto`
 * do Bling. Um fornecedor que falha e anotado e os outros seguem; quem chama decide o que fazer com
 * as falhas (a assinatura so avanca sem nenhuma). `enviados` conta vinculos criados ou atualizados.
 */
async function enviarFornecedores(cliente, idProduto, fornecedores) {
  const resultado = { enviados: 0, falhas: [] };
  const memoria = { vinculos: null, idDoTipo: undefined, contatos: new Map() };

  for (const fornecedor of fornecedores) {
    const nome = fornecedor.nome || fornecedor.cnpj;
    try {
      const contatoId = await contatoDoFornecedor(cliente, fornecedor, memoria);
      // Dois fornecedores do Rise no mesmo contato do Bling: o segundo sobrescreveria o vinculo do
      // primeiro. Fica para o operador corrigir o cadastro.
      if (memoria.contatos.has(contatoId)) {
        throw new FalhaDoEnvio(`cai no mesmo contato do Bling que o fornecedor ${memoria.contatos.get(contatoId)}; confira os dois cadastros.`);
      }
      memoria.contatos.set(contatoId, nome);
      if (await gravarVinculo(cliente, idProduto, contatoId, fornecedor, memoria)) resultado.enviados++;
    } catch (erro) {
      resultado.falhas.push(`Fornecedor ${nome}: ${textoDaFalha(erro)}`);
    }
  }
  return resultado;
}

function falhaDosFornecedores(falhas, antes = "") {
  return new FalhaDoEnvio(
    `${antes}${falhas.length} fornecedor(es) não foram enviados ao Bling: ${falhas.join(" ")} ` +
      "Os demais foram enviados, mas o produto não foi marcado como sincronizado: corrija e sincronize de novo.",
  );
}

const avisosSemCnpj = (produto) => fornecedoresSemCnpj(produto.fornecedores).map((nome) => `Fornecedor ${nome}: sem CNPJ válido, não será enviado ao Bling.`);

// ---------------------------------------------------------------------------
// Sincronizar um produto que ja existe no Bling
// ---------------------------------------------------------------------------

/**
 * Envia ao Bling os campos que mudaram e os fornecedores do produto do Rise. O produto tem que
 * existir no Bling com o mesmo codigo (SKU); se nao existe, o pop-up oferece "Cadastrar no Bling".
 *
 * Ordem: le o Rise; `exigirEscrita(sku)`; busca por codigo; compara (so o tipo `diferente` vai); se
 * nada difere, NAO chama o PATCH; senao `PATCH /produtos/{id da busca}` so com o que mudou
 * (`montarCorpoParcial`) e, so depois de o Bling aceitar, grava a copia de seguranca; fornecedores;
 * e, so com tudo certo, `blingSincronizadoEm` e `blingAssinatura`.
 *
 * `alterados` = os campos enviados, com `de` (o valor do Bling) e `para` (o do Rise), normalizados.
 * `fornecedores.enviados` = vinculos criados ou atualizados; `avisos` = fornecedores sem CNPJ, que
 * nao vao (nao e falha).
 *
 * FOTOS (14/10/2026): o plano sai ANTES de qualquer escrita (`prepararFotos`: foto sumida do disco recusa o
 * envio inteiro) e roda depois dos campos, antes dos fornecedores. So aparece `fotos` no resultado quando algo
 * foi feito ou pulado; `aviso` leva o que o operador precisa ler (fotos puladas, Bling ainda baixando).
 *
 * @param {string} produtoId id do `Produto` no Rise (nao o SKU).
 * @param {ReturnType<typeof clienteBling>} [cliente]
 * @param {{bytesDoRise?: Function, bytesDoBling?: Function, esperar?: (ms: number) => Promise<void>}} [dependencias]
 *   o teste troca a leitura das fotos e a espera.
 * @returns {Promise<{ok: boolean, erro?: string, alterados: {campo: string, de: unknown, para: unknown}[], fornecedores: {enviados: number, avisos: string[]}, fotos?: {acao: string, enviadas: number}, aviso?: string}>}
 */
export async function sincronizarProduto(produtoId, cliente = clienteBling(), dependencias = {}) {
  const saida = { alterados: [], fornecedores: { enviados: 0, avisos: [] } };
  const falhou = (erro) => ({ ok: false, erro, ...saida });

  return umPorVez(produtoId, falhou, async () => {
    // O popup de andamento da janela do Bling le estas marcas (`progresso.js`); nao mudam o envio.
    const progresso = iniciarProgresso(produtoId, "sincronizar");
    try {
      progresso.andando("permissao");
      const produto = await lerDoRise(produtoId);
      const sku = produto.sku;
      saida.fornecedores.avisos = avisosSemCnpj(produto);

      exigirEscrita(cliente, sku);
      progresso.feita("permissao");

      progresso.andando("ler");
      const achado = await buscar(cliente, sku);
      // A busca so ve ativos: o codigo pode estar inativo no Bling, e cadastrar de novo o duplicaria.
      if (achado.situacao === "nao_existe") {
        throw new FalhaDoEnvio(
          "O código não foi achado entre os produtos ativos do Bling. Se ele está inativo lá, reative-o e use Sincronizar; senão use Cadastrar no Bling.",
        );
      }
      if (achado.situacao === "duplicado") throw recusaPorDuplicado(sku, achado.quantidade);

      const codigosDasPecas = await lerCodigosDasPecas(cliente, achado.produto);
      const campos = normalizarDoRise(produto);
      const mudaram = diferencas(campos, normalizarDoBling(achado.produto, { codigosDasPecas })).filter((diferenca) => diferenca.tipo === "diferente");

      // Composicao diferente: so troca as pecas de um produto que JA e kit no Bling. Transformar um
      // produto simples do Bling em kit (com estoque, anuncios e historico proprios) nao e feito pelo Rise.
      let pecasNoBling;
      if (mudaram.some((diferenca) => diferenca.campo === "composicao")) {
        if (achado.produto?.formato !== "E") {
          throw new FalhaDoEnvio(
            `No Bling, o código ${sku} é um produto simples, e o Rise não transforma produto simples em kit lá (ele tem estoque e anúncios próprios). Faça a composição no Bling ou use outro código. Nada foi enviado.`,
          );
        }
        pecasNoBling = await acharPecasNoBling(cliente, produto);
      }

      // As fotos: decide antes de escrever (foto sumida do disco recusa tudo, sem mexer no Bling).
      const planoDasFotos = await prepararFotos(produto, achado.produto, dependencias);
      progresso.feita("ler");

      progresso.andando("campos");
      if (mudaram.length > 0) {
        const corpo = montarCorpoParcial(achado.produto, campos, mudaram.map((diferenca) => diferenca.campo), { pecasNoBling });
        if ("nome" in corpo) exigirNomeNoLimite(corpo.nome);
        await escrever(() => cliente.patch(`/produtos/${achado.id}`, corpo), "o envio dos campos");
        saida.alterados = mudaram.map((diferenca) => ({ campo: diferenca.campo, de: diferenca.bling, para: diferenca.rise }));
        await gravarCopia(produto.id, achado.produto, saida.alterados);
      }
      progresso.feita("campos", mudaram.length > 0 ? `${mudaram.length} campo(s)` : "nada mudou");

      progresso.andando("fotos");
      const fotos = await executarFotosDoEnvio(cliente, achado.id, planoDasFotos, saida, dependencias);
      if (fotos.aviso) saida.aviso = fotos.aviso;
      progresso.feita("fotos", saida.fotos?.enviadas > 0 ? `${saida.fotos.enviadas} foto(s)` : "já iguais");

      progresso.andando("fornecedores");
      const fornecedores = normalizarFornecedoresDoRise(produto.fornecedores);
      const envio = await enviarFornecedores(cliente, achado.id, fornecedores);
      saida.fornecedores.enviados = envio.enviados;
      if (envio.falhas.length) throw falhaDosFornecedores(envio.falhas);

      await gravarSincronizado(produto, campos, fornecedores, planoDasFotos);
      progresso.feita("fornecedores", envio.enviados > 0 ? `${envio.enviados} fornecedor(es)` : "nada a enviar");

      // O estoque vai junto (pedido do dono em 22/11/2026: "o botao sincronizar com bling ja deveria sincronizar tudo"). Depois
      // do cadastro, que ja foi gravado como sincronizado: uma recusa do estoque nao desfaz os campos, so fica pendente.
      progresso.andando("estoque");
      if (produto.movimentosEstoque.length > 0) {
        const estoque = { enviados: 0, restantes: 0 };
        const estado = { aviso: null, tentou: false };
        saida.estoque = estoque;
        try {
          const lancado = await lancarPendentes(cliente, produto, {}, estoque, estado, achado);
          if (lancado.precisaDeposito) {
            estoque.precisaDeposito = lancado.precisaDeposito;
            saida.aviso = juntarAvisos(saida.aviso, "O Bling tem mais de um depósito e nenhum marcado como padrão: escolha abaixo em qual lançar o estoque.");
            progresso.feita("estoque", "escolher o depósito");
          } else {
            if (estado.aviso) saida.aviso = juntarAvisos(saida.aviso, estado.aviso);
            progresso.feita("estoque", `${estoque.enviados} ajuste(s)`);
          }
        } catch (erro) {
          throw new FalhaDoEnvio(`O cadastro foi enviado ao Bling, mas o estoque não: ${textoDaFalha(erro)}${resumoDaFalhaDoEstoque(estoque, estado)}`);
        }
      } else {
        progresso.feita("estoque", "nada a enviar");
      }
      return { ok: true, ...saida };
    } catch (erro) {
      const motivo = textoDaFalha(erro);
      progresso.falhou(motivo);
      return falhou(motivo);
    } finally {
      progresso.fim();
    }
  });
}

// ---------------------------------------------------------------------------
// So o custo do fornecedor, depois de uma varredura (23/10/2026)
// ---------------------------------------------------------------------------

/**
 * Manda ao Bling SO os vinculos de fornecedor do produto (na pratica, o custo que a varredura acabou de atualizar) e
 * regrava a assinatura, para o produto nao ficar com o "!" do Bling (pedido do dono em 23/10/2026, Opcao 1).
 *
 * Quem chama garante que o produto estava EM DIA com o Bling antes de a varredura mudar o custo
 * (`produtosEmDiaComOBling`): assim o unico conteudo novo e o custo, e regravar a assinatura nao marca como enviado
 * nenhum campo que o dono ainda nao mandou. Nenhum PATCH de produto, nenhuma foto. Mesmas travas e uma tentativa por
 * escrita, como o Sincronizar; o alvo sai da busca por codigo (Emenda 11).
 *
 * @returns {Promise<{ok: boolean, erro?: string, enviados: number}>}
 */
export async function enviarCustoDoFornecedor(produtoId, cliente = clienteBling()) {
  const falhou = (erro) => ({ ok: false, erro, enviados: 0 });

  return umPorVez(produtoId, falhou, async () => {
    try {
      const produto = await lerDoRise(produtoId);
      exigirEscrita(cliente, produto.sku);

      const achado = await buscar(cliente, produto.sku);
      if (achado.situacao === "nao_existe") throw new FalhaDoEnvio("O código não foi achado entre os produtos ativos do Bling.");
      if (achado.situacao === "duplicado") throw recusaPorDuplicado(produto.sku, achado.quantidade);

      const fornecedores = normalizarFornecedoresDoRise(produto.fornecedores);
      const envio = await enviarFornecedores(cliente, achado.id, fornecedores);
      if (envio.falhas.length) throw falhaDosFornecedores(envio.falhas);

      await gravarSincronizado(produto, normalizarDoRise(produto), fornecedores);
      return { ok: true, enviados: envio.enviados };
    } catch (erro) {
      return falhou(textoDaFalha(erro));
    }
  });
}

// ---------------------------------------------------------------------------
// Cadastrar no Bling um produto que ainda nao existe la
// ---------------------------------------------------------------------------

/**
 * Cria o produto no Bling (`POST /produtos` com `montarCorpoDeCadastro`) e grava o id dele em
 * `Produto.blingId`; depois envia os fornecedores e, com tudo certo, marca como sincronizado.
 *
 * Recusa, sem `POST`: codigo fora da trava; produto que ja existe no Bling ("use Sincronizar") ou
 * que existe mais de uma vez; codigo que existe INATIVO no Bling, pelo `blingId` guardado
 * (`recusarSeExisteInativo`); problema bloqueante de `validar` (sem nome, SKU ou preco); nome acima
 * de 120 caracteres. Se o cadastro deu certo e um fornecedor falhou, devolve `ok: false` COM o
 * `blingId`: o produto ja existe la, e o proximo passo e "Sincronizar".
 *
 * As fotos do Rise vao junto (14/10/2026): o plano sai antes do `POST` (foto sumida do disco recusa o
 * cadastro, sem criar nada) e as fotos sao enviadas depois do produto existir, com os mesmos passos de
 * `sincronizarProduto`. Foto que falha depois do cadastro devolve `ok: false` com o `blingId`: o produto ja
 * existe la, e "Sincronizar" refaz as fotos (o estado do Bling decide o que falta).
 *
 * @param {string} produtoId id do `Produto` no Rise (nao o SKU).
 * @param {ReturnType<typeof clienteBling>} [cliente]
 * @param {{bytesDoRise?: Function, bytesDoBling?: Function, esperar?: (ms: number) => Promise<void>}} [dependencias]
 * @returns {Promise<{ok: boolean, erro?: string, blingId?: number, fotos?: {acao: string, enviadas: number}, aviso?: string}>}
 */
export async function cadastrarNoBling(produtoId, cliente = clienteBling(), dependencias = {}) {
  const falhou = (erro, blingId) => ({ ok: false, erro, ...(blingId ? { blingId } : {}) });

  return umPorVez(produtoId, falhou, async () => {
    let blingId = null;
    const progresso = iniciarProgresso(produtoId, "cadastrar");
    try {
      progresso.andando("permissao");
      const produto = await lerDoRise(produtoId);
      const sku = produto.sku;

      exigirEscrita(cliente, sku);
      progresso.feita("permissao");

      progresso.andando("ler");
      const achado = await buscar(cliente, sku);
      if (achado.situacao === "existe") throw new FalhaDoEnvio(`O produto ${sku} já existe no Bling; use Sincronizar.`);
      if (achado.situacao === "duplicado") throw recusaPorDuplicado(sku, achado.quantidade);
      await recusarSeExisteInativo(cliente, produto);

      const bloqueantes = validar(produto).filter((problema) => problema.bloqueante).map((problema) => problema.problema);
      if (bloqueantes.length) throw new FalhaDoEnvio(`Não dá para cadastrar no Bling: ${bloqueantes.join(" ")}`);

      const campos = normalizarDoRise(produto);
      exigirNomeNoLimite(campos.nome);

      // Kit (pedido do dono em 07/10/2026: o kit criado no Rise vai ao Bling com a composicao): as pecas
      // sao achadas no Bling ANTES do POST; faltando uma, nada e criado.
      const pecasNoBling = produto.tipo === "COMPOSICAO" ? await acharPecasNoBling(cliente, produto) : undefined;

      // As fotos: decide antes do POST (foto sumida do disco recusa o cadastro, sem criar nada).
      const planoDasFotos = await prepararFotos(produto, null, dependencias);
      progresso.feita("ler");

      progresso.andando("cadastrar");
      const criado =await escrever(() => cliente.post("/produtos", montarCorpoDeCadastro(sku, campos, { pecasNoBling })), "o cadastro do produto");
      blingId = idOuNull(criado.dados?.data?.id);
      if (!blingId) {
        throw new FalhaDoEnvio("O Bling aceitou o cadastro, mas não devolveu o id do produto. Confira no Bling antes de tentar de novo.");
      }

      let gravou;
      try {
        gravou = await gravarNoProduto(produto, { blingId: String(blingId) });
      } catch (erro) {
        throw new FalhaDoEnvio(`O produto foi cadastrado no Bling (id ${blingId}), mas o Rise não gravou o id: ${mensagemDe(erro)}. Use Sincronizar.`);
      }
      if (!gravou) {
        throw new FalhaDoEnvio(`O produto foi cadastrado no Bling (id ${blingId}), mas foi alterado no Rise durante o envio e o id não foi gravado. Use Sincronizar.`);
      }

      progresso.feita("cadastrar", `id ${blingId}`);

      const saida = {};
      progresso.andando("fotos");
      try {
        const fotos = await executarFotosDoEnvio(cliente, blingId, planoDasFotos, saida, dependencias);
        if (fotos.aviso) saida.aviso = fotos.aviso;
      } catch (erro) {
        throw new FalhaDoEnvio(`O produto foi cadastrado no Bling (id ${blingId}), mas as fotos não foram enviadas: ${textoDaFalha(erro)} Use Sincronizar.`);
      }
      progresso.feita("fotos", saida.fotos?.enviadas > 0 ? `${saida.fotos.enviadas} foto(s)` : "sem fotos");

      progresso.andando("fornecedores");
      const fornecedores = normalizarFornecedoresDoRise(produto.fornecedores);
      const envio = await enviarFornecedores(cliente, blingId, fornecedores);
      if (envio.falhas.length) throw falhaDosFornecedores(envio.falhas, `O produto foi cadastrado no Bling (id ${blingId}), mas `);

      await gravarSincronizado(produto, campos, fornecedores, planoDasFotos);
      progresso.feita("fornecedores", envio.enviados > 0 ? `${envio.enviados} fornecedor(es)` : "nada a enviar");
      return { ok: true, blingId, ...saida };
    } catch (erro) {
      const motivo = textoDaFalha(erro);
      progresso.falhou(motivo);
      return falhou(motivo, blingId);
    } finally {
      progresso.fim();
    }
  });
}

// ---------------------------------------------------------------------------
// Ajustes de estoque: os pendentes do Rise vao ao Bling, um a um
// ---------------------------------------------------------------------------

/// A letra do `POST /estoques` para cada tipo de ajuste do Rise.
const OPERACAO_DO_AJUSTE = { ENTRADA: "E", SAIDA: "S", BALANCO: "B" };

/// O ajuste em palavras, para a mensagem: "entrada de 3", "balanco (contagem de 12)".
function descreverAjuste(movimento) {
  if (movimento.tipo === "ENTRADA") return `entrada de ${movimento.quantidade}`;
  if (movimento.tipo === "SAIDA") return `saída de ${movimento.quantidade}`;
  if (movimento.tipo === "BALANCO") return `balanço, contagem de ${movimento.quantidade}`;
  return `${movimento.tipo} de ${movimento.quantidade}`;
}

/**
 * O corpo do `POST /estoques`: SO as quatro chaves obrigatorias do contrato (investigacao de
 * 04/10/2026, §4.3). `preco`, `custo` e `observacoes` sao opcionais e ficam de fora ate o teste real
 * (Tarefa 12) dizer se fazem falta; nada de `actionEstoque` nem de outra chave do produto (Emenda 11).
 *
 * O balanco (`B`) define o saldo FISICO do deposito; quem chama ja trocou a contagem pelo fisico que deixa o virtual
 * na contagem (`balancoPeloVirtual`), e o saldo e relido no fim.
 */
function corpoDoAjuste(idProduto, idDeposito, movimento, oQue) {
  const operacao = OPERACAO_DO_AJUSTE[movimento.tipo];
  const quantidade = Number(movimento.quantidade);
  if (!operacao || !Number.isFinite(quantidade) || quantidade < 0) {
    throw new FalhaDoEnvio(`Não foi possível enviar ${oQue}: o tipo ou a quantidade estão inválidos no Rise. Nada dele foi enviado.`);
  }
  return { produto: { id: idProduto }, deposito: { id: idDeposito }, operacao, quantidade };
}

/**
 * O deposito do Bling em que os ajustes vao ser lancados, lido de `GET /depositos` (os ids sao da
 * conta, nunca fixos): o escolhido na tela (`depositoPedido`, que tem que estar na lista), senao o
 * UNICO marcado como padrao, senao o unico que existe. Com mais de um e nenhum padrao (ou mais de um
 * padrao), devolve a lista para a tela perguntar, em vez de escolher: lancar no deposito errado mexe
 * no saldo de outro lugar, sem erro nenhum.
 *
 * @returns {Promise<{id: number} | {precisaDeposito: {id: number, descricao: string}[]}>}
 */
async function escolherDeposito(cliente, depositoPedido) {
  const depositos = listaDe(await ler(cliente, "/depositos", undefined, "a leitura dos depósitos"))
    .map((deposito) => ({ id: idOuNull(deposito?.id), descricao: String(deposito?.descricao ?? ""), padrao: deposito?.padrao === true }))
    .filter((deposito) => deposito.id);

  if (depositoPedido !== undefined && depositoPedido !== null && depositoPedido !== "") {
    // O id vem da tela: so vale se o Bling o devolveu agora.
    const id = idOuNull(depositoPedido);
    if (!id) throw new FalhaDoEnvio(`O depósito informado (${depositoPedido}) não é válido. Nada foi enviado.`);
    if (!depositos.some((deposito) => deposito.id === id)) {
      throw new FalhaDoEnvio(`O depósito ${id} não está entre os depósitos do Bling. Nada foi enviado.`);
    }
    return { id };
  }

  if (depositos.length === 0) {
    throw new FalhaDoEnvio("O Bling não devolveu nenhum depósito (GET /depósitos), então não há onde lançar os ajustes. Nada foi enviado.");
  }
  const padroes = depositos.filter((deposito) => deposito.padrao);
  if (padroes.length === 1) return { id: padroes[0].id };
  if (depositos.length === 1) return { id: depositos[0].id };
  return { precisaDeposito: depositos.map(({ id, descricao }) => ({ id, descricao })) };
}

class MarcaIncompleta extends Error {}

/// Dois avisos para a tela numa frase so (o das fotos e o do estoque podem vir juntos).
const juntarAvisos = (...avisos) => avisos.filter(Boolean).join(" ") || null;

/**
 * Marca TODOS os ajustes do lancamento como enviados, numa transacao: todos ou nenhum. Um ajuste que sumiu (excluido, ou
 * marcado por outro envio) desfaz a marca dos outros, porque o lancamento que o Bling aceitou ja contava com ele. `feito`
 * diz o que aconteceu antes ("O Bling aceitou o lançamento de entrada de 2", "Os 4 ajustes se anulam").
 */
async function marcarEnviados(movimentos, feito) {
  const ids = movimentos.map((movimento) => movimento.id);
  try {
    await prisma.$transaction(async (tx) => {
      const marcados = await tx.movimentoEstoque.updateMany({ where: { id: { in: ids }, enviadoAoBlingEm: null }, data: { enviadoAoBlingEm: new Date() } });
      if (marcados.count !== ids.length) throw new MarcaIncompleta();
    });
  } catch (erro) {
    if (erro instanceof MarcaIncompleta) {
      throw new FalhaDoEnvio(`${feito}, mas algum ajuste não estava mais pendente no Rise (foi excluído, ou marcado por outro envio). Nenhum foi marcado: confira o saldo no Bling.`);
    }
    throw new FalhaDoEnvio(
      `${feito}, mas o Rise não conseguiu marcar os ajustes como enviados: ${mensagemDe(erro)}. Eles continuam pendentes aqui: ` +
        "confira o saldo no Bling antes de enviar de novo, senão o lançamento iria duas vezes.",
    );
  }
}

/**
 * O balanco do Rise define o saldo VIRTUAL (o disponivel), nao o fisico (pedido do dono em 25/11/2026: "hoje geramos
 * pedido no bling, ele da baixa e depois geramos NF sem afetar o estoque"). Na 4hobby o pedido do Bling fica "Em aberto"
 * para sempre e a reserva dele E a baixa; a contagem da prateleira e o que sobra depois dela. O `B` do Bling, porem, grava
 * o FISICO do deposito: o 121607 contado em 14, com 447 reservados, ficou com virtual -433. Aqui o Rise le os saldos ANTES
 * e manda o fisico que deixa o virtual total igual a contagem: contagem + reservas - o fisico dos outros depositos (o
 * Virtual das compras do AliExpress). As reservas sao `saldoFisicoTotal - saldoVirtualTotal`, a conta do proprio Bling.
 * Ate 25/11/2026 o balanco ia como fisico e o Rise mostrava "contagem - reservas" (regra de 09/11/2026, que saiu).
 * Sem conseguir ler, nada e lancado (lanca `FalhaDoEnvio`): mandar a contagem crua seria o erro de antes.
 */
async function balancoPeloVirtual(cliente, idNoBling, idDeposito, liquido, oQue) {
  const resposta = await ler(cliente, "/estoques/saldos", { "idsProdutos[]": [idNoBling] }, `a leitura do saldo antes de ${oQue}`);
  const item = (resposta.dados?.data ?? []).find((candidato) => idOuNull(candidato?.produto?.id) === idNoBling);
  const fisicoTotal = Number(item?.saldoFisicoTotal);
  const virtualTotal = Number(item?.saldoVirtualTotal);
  if (!item || !Number.isFinite(fisicoTotal) || !Number.isFinite(virtualTotal)) {
    throw new FalhaDoEnvio(`O Bling não devolveu o saldo deste produto antes de ${oQue}, então nada foi enviado. Tente de novo.`);
  }
  const noDeposito = (item.depositos ?? []).find((outro) => idOuNull(outro?.id) === idDeposito);
  const fisicoDoDeposito = Number(noDeposito?.saldoFisico ?? 0);
  const reservado = fisicoTotal - virtualTotal;
  const fisico = Number(liquido.quantidade) + reservado - (fisicoTotal - (Number.isFinite(fisicoDoDeposito) ? fisicoDoDeposito : 0));
  if (!Number.isFinite(fisico) || fisico < 0) {
    throw new FalhaDoEnvio(
      `Não foi possível enviar ${oQue}: para o disponível ficar em ${liquido.quantidade}, o físico do depósito teria de ser ${fisico} (os outros depósitos já têm mais). Nada foi enviado.`,
    );
  }
  return { ...liquido, quantidade: fisico };
}

/**
 * Depois de enviar: rele o saldo do produto no Bling e grava `Produto.blingSaldo` (o virtual). So o
 * `blingSaldo`: o `estoque` do Rise ja contava os ajustes. SQL cru para o `atualizadoEm` ficar como
 * estava (gravar o saldo nao e editar o produto) e para gravar mesmo se o produto foi editado durante
 * o envio. O saldo lido tem que ser do produto da busca (mesmo id e mesmo codigo, Emenda 11).
 *
 * Nunca lanca: os ajustes ja estao no Bling, e uma falha aqui so impede de guardar o saldo novo.
 * Devolve o aviso para a tela, ou null.
 */
async function relerSaldo(cliente, produto, idNoBling) {
  const aviso = (motivo) => `Os ajustes enviados já estão no Bling, mas o saldo novo não foi guardado no Rise: ${motivo} Use o botão de estoque da lista para lê-lo.`;
  try {
    const lido = await lerSaldosDoBling(cliente, [produto.sku]);
    if (!lido.ok) return aviso(lido.erro);
    const item = lido.itens.find((candidato) => candidato.id === idNoBling && chaveDoCodigo(candidato.codigo) === chaveDoCodigo(produto.sku));
    if (!item || item.saldo === null) return aviso("o Bling não devolveu o saldo deste produto.");
    const gravados = await prisma.$executeRaw`UPDATE "Produto" SET "blingSaldo" = ${item.saldo} WHERE "id" = ${produto.id}`;
    return gravados > 0 ? null : aviso("o produto não existe mais no Rise.");
  } catch (erro) {
    return aviso(`${mensagemDe(erro)}.`);
  }
}

/**
 * Envia ao Bling os ajustes de estoque PENDENTES do produto (`MovimentoEstoque` com
 * `enviadoAoBlingEm` nulo), um `POST /estoques` por ajuste: entrada `E`, saida `S`, balanco `B`.
 *
 * Ordem: le o Rise; `exigirEscrita(sku)`, antes de qualquer chamada ao Bling; sem pendentes, termina
 * ali (`ok`, 0 e 0, sem chamar o Bling); busca por codigo (o produto do lancamento e o id DESTA busca,
 * nunca o `blingId` guardado: Emenda 11); `GET /depositos` e a escolha do deposito; os pendentes NA
 * ORDEM de `criadoEm`, marcando `enviadoAoBlingEm` LOGO depois de cada um; para na PRIMEIRA falha (os
 * seguintes ficam pendentes, na mesma ordem, para o proximo envio: um balanco depois de uma saida nao
 * e o mesmo que o contrario); e, se algum foi (mesmo parando numa falha), rele o saldo e grava
 * `Produto.blingSaldo`.
 *
 * Nao cria nem apaga `MovimentoEstoque` e nao mexe no `Produto.estoque`: o estoque do Rise ja contava
 * os pendentes. Escrita nunca e repetida: se o Bling gravou e a resposta se perdeu, repetir lancaria o
 * ajuste duas vezes. Um envio por produto de cada vez (a mesma trava do resto do envio): o clique
 * duplo nao manda o mesmo ajuste duas vezes.
 *
 * - `enviados`: ajustes que o Bling aceitou nesta chamada.
 * - `restantes`: dos pendentes que esta chamada leu, os que nao foram ao Bling (0 quando ela foi
 *   recusada antes de ler o produto, como no clique duplo).
 * - `precisaDeposito`: o Bling tem mais de um deposito e nenhum padrao; a tela pergunta e chama de novo
 *   com `opcoes.depositoId`. Vem com `ok: false`: nada foi enviado.
 * - `aviso`: os ajustes foram, mas o saldo nao foi relido ou guardado (nao muda o `ok`).
 *
 * @param {string} produtoId id do `Produto` no Rise (nao o SKU).
 * @param {ReturnType<typeof clienteBling>} [cliente]
 * @param {{depositoId?: number|string}} [opcoes]
 * @returns {Promise<{ok: boolean, erro?: string, enviados: number, restantes: number, precisaDeposito?: {id: number, descricao: string}[], aviso?: string}>}
 */
export async function enviarAjustesDeEstoque(produtoId, cliente = clienteBling(), opcoes = {}) {
  const saida = { enviados: 0, restantes: 0 };
  const falhou = (erro, extra = {}) => ({ ok: false, erro, ...saida, ...extra });

  return umPorVez(produtoId, falhou, async () => {
    const estado = { aviso: null, tentou: false };
    try {
      const produto = await lerDoRise(produtoId);
      // Antes da trava: recusado por ela, a tela ainda diz quantos ficaram pendentes.
      saida.restantes = produto.movimentosEstoque.length;
      exigirEscrita(cliente, produto.sku);
      const lancado = await lancarPendentes(cliente, produto, opcoes, saida, estado);
      if (lancado.precisaDeposito) {
        return falhou(MENSAGEM_DO_DEPOSITO, { precisaDeposito: lancado.precisaDeposito });
      }
      return { ok: true, ...saida, ...(estado.aviso ? { aviso: estado.aviso } : {}) };
    } catch (erro) {
      return falhou(`${textoDaFalha(erro)}${resumoDaFalhaDoEstoque(saida, estado)}`, estado.aviso ? { aviso: estado.aviso } : {});
    }
  });
}

const MENSAGEM_DO_DEPOSITO = "O Bling tem mais de um depósito e nenhum marcado como padrão: escolha em qual lançar os ajustes. Nada foi enviado.";

/// O que ficou pendente quando o lancamento nao foi aceito (os ajustes so saem do Rise juntos).
function resumoDaFalhaDoEstoque(saida, estado) {
  return estado.tentou && saida.enviados === 0 ? ` ${saida.restantes} continua(m) pendente(s) no Rise, para o próximo envio.` : "";
}

/**
 * Leva ao Bling os ajustes pendentes do produto num lancamento SO, com o saldo liquido (`ajusteLiquido`; pedido do dono
 * em 22/11/2026). Ajustes que se anulam sao marcados sem chamar o Bling. Senao: busca por codigo (o id do lancamento e o
 * DESTA busca, nunca o `blingId` guardado: Emenda 11; quem ja buscou passa `achado`), a recusa do kit de estoque virtual,
 * o deposito, o `POST /estoques`, a marca de todos (todos ou nenhum) e a releitura do saldo. Lanca `FalhaDoEnvio`; o
 * deposito por escolher volta em `precisaDeposito`. `saida` ({enviados, restantes}) e `estado` ({aviso, tentou}) sao
 * preenchidos aqui, para quem chamou contar mesmo numa falha. A trava de escrita e de quem chama.
 */
async function lancarPendentes(cliente, produto, opcoes, saida, estado, achadoAntes = null) {
  const pendentes = produto.movimentosEstoque;
  saida.restantes = pendentes.length;
  if (pendentes.length === 0) return {};

  const liquido = ajusteLiquido(pendentes);
  if (!liquido) {
    await marcarEnviados(pendentes, `Os ${pendentes.length} ajustes se anulam`);
    saida.enviados = pendentes.length;
    saida.restantes = 0;
    return {};
  }

  const achado = achadoAntes ?? (await buscar(cliente, produto.sku));
  if (achado.situacao === "nao_existe") {
    throw new FalhaDoEnvio(
      "O código não foi achado entre os produtos ativos do Bling, então nenhum ajuste foi enviado. Se ele está inativo lá, reative-o; senão cadastre o produto no Bling antes.",
    );
  }
  if (achado.situacao === "duplicado") throw recusaPorDuplicado(produto.sku, achado.quantidade);
  // Kit (composicao) com estoque VIRTUAL: o Bling calcula o saldo pelas pecas, e lancar estoque no
  // kit nao muda o que ele vende. So o kit de estoque proprio ("F", fisico) recebe ajuste; na
  // duvida (outro valor), nao envia.
  if (achado.produto?.formato === "E" && achado.produto?.estrutura?.tipoEstoque !== "F") {
    throw new FalhaDoEnvio(
      "Este produto é uma composição (kit) no Bling, com o estoque calculado pelas peças: nenhum ajuste foi enviado. Ajuste o estoque das peças.",
    );
  }

  const deposito = await escolherDeposito(cliente, opcoes?.depositoId);
  if (deposito.precisaDeposito) return { precisaDeposito: deposito.precisaDeposito };

  const oQue = `o lançamento de ${descreverAjuste(liquido)} (o total de ${pendentes.length} ajuste(s) pendente(s))`;
  const lancado = liquido.tipo === "BALANCO" ? await balancoPeloVirtual(cliente, achado.id, deposito.id, liquido, oQue) : liquido;
  const corpo = corpoDoAjuste(achado.id, deposito.id, lancado, oQue);
  estado.tentou = true;
  let aceito = false;
  try {
    await escrever(() => cliente.post("/estoques", corpo), oQue);
    aceito = true;
    await marcarEnviados(pendentes, `O Bling aceitou ${oQue}`);
    saida.enviados = pendentes.length;
    saida.restantes = 0;
  } finally {
    if (aceito) estado.aviso = await relerSaldo(cliente, produto, achado.id);
  }
  return {};
}
