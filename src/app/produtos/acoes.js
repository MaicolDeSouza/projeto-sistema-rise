"use server";

import { comAtividade } from "@/lib/atividades/banco";
import { descritorDaExclusao, descritorDoArquivo, descritorDoConcorrente, descritorDoFornecedor, descritorDoProduto } from "@/lib/atividades/produtos";

import { nomeDoCanal, situacaoNoCanal } from "@/lib/canaisDeVenda/anuncioNoCanal";
import { clienteLojaIntegrada } from "@/lib/integracoes/lojaIntegrada/client";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { negarSemAcesso, podeAgora, sessaoDeAcessos } from "@/lib/acessos/servidor";
import { FornecedorDoProdutoSchema } from "@/lib/validacao";

import { Prisma } from "@/generated/prisma/client";
import { acompanharPrecoDeTabela } from "@/lib/promocoes/precoDuranteAPromocao";
import { prisma } from "@/lib/db";
import { RecusaDoInsumo, aplicarInsumoNoSalvar, conferirInsumoNoSalvar } from "@/lib/insumos/cadastro";
import { estoqueDosFornecedores } from "@/lib/estoqueDoFornecedor";
import { buscarProdutoPorCodigo } from "@/lib/buscaPorCodigo";
import { buscarReferencias } from "@/lib/buscaPorPalavras";
import { custoDoFornecedor } from "@/lib/coleta/impostos";
import {
  descricoesDasPecas,
  documentosDasPecas,
  gravarComposicaoDoCadastro,
  kitsQueUsam,
  localizacaoDoKitNoSalvar,
  pecaDeOrigemParaKit,
  pecasParaKit,
  prepararComposicaoDoCadastro,
  propagarLocalizacaoDaPeca,
} from "@/lib/composicaoBanco";
import {
  buscarPecasProprias,
  gravarPecasProprias,
  prepararPecasDoCadastro,
  produtosQueUsamComoPeca,
  recalcularCustoDosProdutosQueUsam,
} from "@/lib/producao/pecas";
import { listarDocumentosDasReferencias } from "@/lib/documentosReferencias";
import { lerCamposDasReferencias, lerDetalhesDasReferencias } from "@/lib/camposDasReferencias";
import {
  gerarDescricao,
  gerarTitulos,
  limparPromptDaDescricao,
  MAXIMO_PROMPT_DESCRICAO,
  MAXIMO_REFERENCIAS,
} from "@/lib/ia/anuncio";
import { corrigirDescricaoDoSalvar, criarCorrecoesDoCadastro } from "@/lib/ia/correcoesBanco";
import { normalizarDescricao } from "@/lib/ia/revisaoDescricao";
import { gastoDoFormulario, novoGasto, resumoDoGasto, somarResumos } from "@/lib/ia/gasto";
import { fotosDaPropostaDepoisDoSalvar, marcarSecoesAplicadas, registrarDecisoesDoSalvar } from "@/lib/proposta/banco";
import { conferirComProposta } from "@/lib/proposta/conferir";
import { modeloDaDescricao } from "@/lib/ia/modelosDaDescricao";
import * as bibliotecaDePrompts from "@/lib/ia/promptsDescricao";
import { normalizar } from "@/lib/texto";
import { problemaDoEanInterno } from "@/lib/eanInterno";
import { LIMITES_LI } from "@/lib/canaisDeVenda/li/esquema";
import { tituloSeoPadrao } from "@/lib/canaisDeVenda/li/seo";
import { descartarLote } from "@/lib/imagens/lote";
import { padronizarImagem } from "@/lib/imagens/padronizar";
import { reconciliarImagensDoProduto } from "@/lib/imagens/produto";
import { importarPorCodigoDoBling } from "@/lib/integracoes/importarBling";
import { UNIDADES } from "@/lib/unidades";
import { clienteML } from "@/lib/canaisDeVenda/ml/cliente";
import { conferirEanNoML } from "@/lib/canaisDeVenda/ml/eanNoCatalogo";
import { proximoCodigoLivre } from "@/lib/proposta/codigo";
import { salvarFotoManual } from "@/lib/producao/fotosManuais";
import { normalizarAdicionais } from "@/lib/custoAdicionalRegras";
import { custosDosProdutos, produtosQueDependem, recalcularQuemUsa, recalcularVinculos, vinculosDoProduto } from "@/lib/custoAdicional";
import { podeRemoverFornecedor } from "@/lib/fornecedorPadrao";
import { garantirPadraoDoUnico } from "@/lib/fornecedorPadraoBanco";
import {
  MAXIMO_IMAGENS,
  apagarArquivo,
  apagarArquivoTemporario,
  apagarPastaProduto,
  copiarParaTemporario,
  moverTemporarios,
  renomearPastaProduto,
  salvarArquivo,
  salvarArquivoTemporario,
  skuValido,
} from "@/lib/arquivos";

/**
 * Server Actions do cadastro de produtos.
 *
 * Grava apenas no banco local e em dados/produtos. Nenhuma ESCRITA em Bling,
 * Mercado Livre ou Loja Integrada — a publicacao entra na etapa seguinte. A
 * importacao so le o Bling, e a IA (titulo e descricao) so recebe dados do banco.
 */

/*
  ACESSO (pedido do dono em 20/10/2026): toda acao exportada confere o acesso na PRIMEIRA linha, no servidor. Esconder o
  botao na tela nao protege nada: a acao e chamavel do console. `negarSemAcesso` devolve a recusa no formato `{ ok: false,
  erro }` que estas acoes ja usam, e as que devolvem lista usam `podeAgora`. As regras vem de `acessosDoCadastro`
  (src/lib/acessos/produto.js): as ferramentas de referencia exigem Editar, Custo e Concorrentes; as de IA, Editar e a
  acao de gerar texto. O teste:acessos confere que nenhuma acao exportada daqui fica sem a conferencia.
*/

/** A peca do kit leva o custo e o fornecedor dela; quem nao ve Custo recebe a peca sem os dois. */
async function semCustoDasPecas(pecas) {
  if (await podeAgora("dado.custo", "ver")) return pecas;
  return pecas.map((peca) => ({ ...peca, custo: null, fornecedor: null }));
}

/** As ferramentas que vem de fornecedores e concorrentes (lupa, listas de escolha, "$"): Editar, Custo e Concorrentes. */
async function negarSemReferencias() {
  return (
    (await negarSemAcesso("tela.produtos.cadastro", "editar")) ??
    (await negarSemAcesso("dado.custo", "ver")) ??
    (await negarSemAcesso("dado.concorrentes", "ver"))
  );
}

/** Criar descricao e titulo com IA (chamada paga): Editar e a acao de gerar texto; com referencias, tambem as delas. */
async function negarSemIA(comReferencias = false) {
  return (
    (await negarSemAcesso("tela.produtos.cadastro", "editar")) ??
    (await negarSemAcesso("acao.produtos.gerarTextoComIA", "executar")) ??
    (comReferencias ? await negarSemReferencias() : null)
  );
}

/** Marca, modelo e homologacao das referencias marcadas, para escolher. */
export async function camposDasReferencias(ids) {
  const negado = await negarSemReferencias();
  if (negado) return negado;
  try {
    return { ok: true, ...(await lerCamposDasReferencias(ids)) };
  } catch (erro) {
    return { ok: false, erro: erro.message };
  }
}

/// Faixa dos codigos gerados automaticamente: 25xxxx, pedido do dono em 16/09/2026 (constantes em
/// src/lib/proposta/codigo.js).

/**
 * O proximo codigo livre da faixa 25xxxx: o maior ja usado mais um.
 *
 * "Maior mais um", e nao "primeiro buraco": codigo de produto excluido nao volta
 * a ser usado, senao um anuncio antigo ou uma planilha de fornecedor apontaria
 * para outra peca. Dois cadastros abertos ao mesmo tempo podem receber o mesmo
 * numero; o SKU e unico no banco, e o segundo Salvar e recusado com a mensagem de
 * codigo repetido.
 */
export async function gerarSku() {
  const negado = await negarSemAcesso("tela.produtos.cadastro", "editar");
  if (negado) return negado;
  try {
    // A regra mora em src/lib/proposta/codigo.js: a proposta (roteiro unico) usa a mesma.
    const sku = await proximoCodigoLivre();
    if (!sku) return { ok: false, erro: "A faixa 25xxxx acabou (259999 já existe)." };
    return { ok: true, sku };
  } catch (erro) {
    return { ok: false, erro: erro.message };
  }
}

/** Produtos da Rise, de fornecedores e de concorrentes com este codigo. */
export async function buscarPorCodigo(codigo) {
  const negado = await negarSemReferencias();
  if (negado) return negado;
  try {
    return { ok: true, resultados: await buscarProdutoPorCodigo(codigo) };
  } catch (erro) {
    return { ok: false, erro: erro.message };
  }
}

/** Fornecedores e concorrentes com todas as palavras, para marcar como referencia. */
export async function buscarPorPalavras(termo, vinculos = {}) {
  const negado = await negarSemReferencias();
  if (negado) return negado;
  try {
    return { ok: true, ...(await buscarReferencias(termo, vinculos)) };
  } catch (erro) {
    return { ok: false, erro: erro.message };
  }
}

/** Opcoes de titulo no padrao da loja, escritas pela IA a partir das referencias. */
export async function criarTitulosIA(ids, palavras) {
  const negado = await negarSemIA((ids ?? []).length > 0);
  if (negado) return negado;
  // O gasto volta tambem no erro: a chamada que falhou no meio ja foi cobrada.
  const gasto = novoGasto();
  try {
    return { ok: true, opcoes: await gerarTitulos(ids, palavras, gasto), gasto: resumoDoGasto(gasto) };
  } catch (erro) {
    return { ok: false, erro: erro.message, gasto: resumoDoGasto(gasto) };
  }
}

/** O texto e a ficha de cada referencia marcada, para a janela "Criar descricao". */
export async function detalhesDasReferencias(ids) {
  const negado = await negarSemReferencias();
  if (negado) return negado;
  try {
    return { ok: true, itens: await lerDetalhesDasReferencias(ids) };
  } catch (erro) {
    return { ok: false, erro: erro.message };
  }
}

/** O custo de um produto coletado de FORNECEDOR pela regra unica (`custoDoFornecedor`), a partir da linha do banco (Decimal). */
function custoDoItemColetado(item) {
  const numero = (valor) => (valor == null ? null : Number(valor));
  return custoDoFornecedor(
    {
      comImpostos: numero(item.precoComImpostos),
      normal: numero(item.precoNormal),
      promotional: numero(item.precoPromocional),
      reserva: numero(item.precoReserva),
      montagem: numero(item.precoMontagem),
    },
    Array.isArray(item.impostos) ? item.impostos : [],
  );
}

/** Busca leve para vincular um item coletado pela coluna Codigo. */
export async function buscarItemColetadoPorCodigo(codigoBruto, tipo) {
  const negado =
    (await negarSemAcesso("tela.produtos.cadastro", "editar")) ??
    (await negarSemAcesso(tipo === "FORNECEDOR" ? "dado.custo" : "dado.concorrentes", "ver"));
  if (negado) return negado;
  const codigo = String(codigoBruto ?? "").trim().slice(0, 100);
  if (!codigo) return { ok: false, erro: "Informe o código antes de buscar." };
  const tipos = tipo === "FORNECEDOR" ? ["FORNECEDOR"] : ["CONCORRENTE", "OUTRO"];
  try {
    const itens = await prisma.produtoColetado.findMany({
      where: {
        OR: ["codigo", "ean", "mpn"].map((campo) => ({ [campo]: { equals: codigo, mode: "insensitive" } })),
        fonte: { tipo: { in: tipos } },
      },
      select: {
        id: true, nome: true, codigo: true, url: true,
        precoNormal: true, precoPromocional: true, precoComImpostos: true,
        precoReserva: true, precoMontagem: true, impostos: true,
        fonte: { select: { nome: true, tipo: true } },
      },
      orderBy: { vistoEm: "desc" },
      take: 30,
    });
    const numero = (valor) => (valor == null ? null : Number(valor));
    return { ok: true, itens: itens.map((item) => ({
      id: item.id, fonte: item.fonte.nome, tipo: item.fonte.tipo,
      nome: item.nome, codigo: item.codigo, url: item.url,
      // FORNECEDOR: o custo COM imposto, que e o que se paga (pedido do dono em 23/10/2026: "ja deve vir com o valor
      // com imposto"), pela MESMA regra do resto do sistema (`custoDoFornecedor`: com impostos, normal, preco da reserva
      // ou da montagem com o IPI, promocional; o dono em 09/11/2026: o 64-997, so em montagem, vinha vazio). Concorrente:
      // o preco normal de vitrine.
      preco: item.fonte.tipo === "FORNECEDOR" ? custoDoItemColetado(item) : numero(item.precoNormal),
    })) };
  } catch (erro) {
    return { ok: false, erro: erro.message };
  }
}

/**
 * Produtos de FORNECEDOR pelo nome, enquanto o operador digita a descricao na janela do fornecedor (pedido do dono em
 * 06/11/2026: "procurar produto por nome para adicionar a lista de fornecedores", resultado durante a escrita). Todas
 * as palavras sao exigidas, em qualquer ordem, contra o `buscaTexto` (nome, marca, codigo e EAN ja normalizados, com
 * indice de trigramas). Com o fornecedor escolhido, so a fonte dele (a de mesmo nome ou a ligada ao cadastro); sem
 * fonte para ele, todos os fornecedores. O preco devolvido e o mesmo da busca por codigo.
 */
export async function buscarItemColetadoPorNome(textoBruto, fornecedorBruto) {
  const negado =
    (await negarSemAcesso("tela.produtos.cadastro", "editar")) ??
    (await negarSemAcesso("dado.custo", "ver"));
  if (negado) return negado;
  const palavras = normalizar(String(textoBruto ?? "").slice(0, 200)).split(/\s+/).filter(Boolean).slice(0, 8);
  if (palavras.join("").length < 3) return { ok: true, itens: [], daFonte: null };
  const fornecedor = String(fornecedorBruto ?? "").trim().slice(0, 200);
  try {
    let fontes = [];
    if (fornecedor) {
      const cadastro = await prisma.fornecedor.findFirst({
        where: { nome: { equals: fornecedor, mode: "insensitive" } },
        select: { fonteId: true },
      });
      fontes = await prisma.fonteColeta.findMany({
        where: {
          tipo: "FORNECEDOR",
          OR: [{ nome: { equals: fornecedor, mode: "insensitive" } }, ...(cadastro?.fonteId ? [{ id: cadastro.fonteId }] : [])],
        },
        select: { id: true, nome: true },
      });
    }
    const itens = await prisma.produtoColetado.findMany({
      where: {
        AND: palavras.map((palavra) => ({ buscaTexto: { contains: palavra } })),
        fonte: fontes.length ? { id: { in: fontes.map((fonte) => fonte.id) } } : { tipo: "FORNECEDOR" },
      },
      select: {
        id: true, nome: true, codigo: true, url: true, miniatura: true, ausenteDesde: true,
        precoNormal: true, precoPromocional: true, precoComImpostos: true, precoOriginal: true,
        precoReserva: true, precoMontagem: true, impostos: true,
        fonte: { select: { nome: true } },
      },
      // O que ainda esta na lista do fornecedor vem antes do que saiu dela.
      orderBy: [{ ausenteDesde: { sort: "desc", nulls: "first" } }, { vistoEm: "desc" }],
      take: 20,
    });
    const numero = (valor) => (valor == null ? null : Number(valor));
    return {
      ok: true,
      daFonte: fontes.length ? fontes.map((fonte) => fonte.nome).join(", ") : null,
      itens: itens.map((item) => ({
        id: item.id, fonte: item.fonte.nome, nome: item.nome, codigo: item.codigo, url: item.url,
        temFoto: Boolean(item.miniatura),
        foraDaLista: item.ausenteDesde !== null,
        preco: custoDoItemColetado(item),
        // Lista em dolar (NexMind): o valor de origem, para a janela mostrar "US$ 3,96" embaixo dos reais.
        precoOriginal: item.precoOriginal ?? null,
      })),
    };
  } catch (erro) {
    return { ok: false, erro: erro.message };
  }
}

/** Documentos publicados pelas referencias escolhidas na lupa. */
export async function documentosDasReferencias(ids, produtoId = null) {
  const negado = await negarSemReferencias();
  if (negado) return negado;
  try {
    const referencias = new Set();
    if (produtoId) {
      const produto = await prisma.produto.findUnique({
        where: { id: produtoId },
        select: {
          tituloBase: true,
          fornecedores: {
            select: { codigo: true, link: true, fornecedor: { select: { nome: true } } },
          },
          concorrentes: { select: { produtoColetadoId: true } },
        },
      });
      if (!produto) return { ok: false, erro: "Produto não encontrado." };
      const concorrentes = produto.concorrentes.map((item) => item.produtoColetadoId).filter(Boolean);
      for (const id of concorrentes) referencias.add(id);
      if (produto.tituloBase && produto.fornecedores.length) {
        const ligados = await buscarReferencias(produto.tituloBase, {
          limite: 0,
          fornecedoresLigados: produto.fornecedores.map((item) => ({
            nome: item.fornecedor.nome, codigo: item.codigo, link: item.link,
          })),
          idsConcorrentesLigados: concorrentes,
        });
        for (const item of ligados.itens) if (item.vinculado) referencias.add(item.id);
      }
    }
    // Em produtos salvos, a aba de fornecedores/concorrentes e a fonte atual.
    // Marcacoes antigas da lupa podem permanecer no estado do formulario apos uma exclusao.
    if (!produtoId) {
      for (const id of Array.isArray(ids) ? ids : []) referencias.add(id);
    }
    return { ok: true, itens: await listarDocumentosDasReferencias([...referencias]) };
  } catch (erro) {
    return { ok: false, erro: erro.message };
  }
}

/**
 * As referencias da janela "Criar descricao": SO os fornecedores e concorrentes cadastrados no produto (a aba
 * Fornecedores / Concorrentes, salva ou nao) e os marcados na lupa. O formulario manda os ids; aqui so se le.
 *
 * Ate 07/10/2026 esta funcao procurava o Nome no catalogo coletado inteiro e trazia o mais parecido de cada
 * loja, e a janela mostrava descricoes de concorrentes que nao estavam na aba do produto (o dono viu isso e
 * pediu para valer em todo produto). Sem referencia, a lista vem vazia e a janela diz o que fazer.
 */
export async function buscarDescricoesParaProduto(idsReferencias = []) {
  const negado = await negarSemIA((idsReferencias ?? []).length > 0);
  if (negado) return negado;
  try {
    const ids = [...new Set((Array.isArray(idsReferencias) ? idsReferencias : []).filter((id) => typeof id === "string" && id))]
      .slice(0, MAXIMO_REFERENCIAS);
    const itens = ids.length > 0 ? await lerDetalhesDasReferencias(ids) : [];
    return {
      ok: true,
      itens,
      encontrados: itens.length,
      fontes: new Set(itens.map((item) => `${item.tipo}:${item.fonte}`)).size,
      limite: MAXIMO_REFERENCIAS,
    };
  } catch (erro) {
    return { ok: false, erro: erro.message };
  }
}

/**
 * Descricao no modelo da loja, escrita pela IA a partir das referencias marcadas.
 * `produto` leva o Nome e o Codigo do formulario: titulo e "Itens inclusos (Cod:)".
 * `modelo` e o id escolhido na janela (Opus 5.5 ou GPT 6.1 Sol): conferido aqui contra a lista, nunca aceito como veio.
 */
export async function criarDescricaoIA(ids, produto, instrucoes, modelo, promptNome = null) {
  const negado = await negarSemIA((ids ?? []).length > 0);
  if (negado) return negado;
  const gasto = novoGasto();
  try {
    const modeloIA = modeloDaDescricao(modelo);
    if (modeloIA === null) return { ok: false, erro: "Modelo de IA desconhecido. Escolha um da lista." };
    // `instrucoes` e o prompt da caixa da janela (o escolhido na lista, ou editado so para esta geracao). Sem ele,
    // o prompt marcado como padrao na biblioteca.
    let prompt;
    if (instrucoes === undefined) {
      prompt = await bibliotecaDePrompts.textoDoPromptPadrao();
    } else {
      const conferido = limparPromptDaDescricao(instrucoes);
      if (!conferido.ok) return conferido;
      prompt = conferido.texto;
    }
    // `promptNome`: o prompt escolhido na janela, para as Correcoes da descricao dele valerem junto com as de todas.
    const escopo = typeof promptNome === "string" && promptNome.trim() ? promptNome.trim().slice(0, 120) : null;
    return { ok: true, ...(await gerarDescricao(ids, { ...produto, modeloIA, promptNome: escopo }, prompt, gasto)), gasto: resumoDoGasto(gasto) };
  } catch (erro) {
    return { ok: false, erro: erro.message, gasto: resumoDoGasto(gasto) };
  }
}

/*
  A BIBLIOTECA DE PROMPTS da janela "Criar descricao" (pedido do dono em 09/10/2026): varios prompts com nome, um
  marcado como padrao, e o "Padrao do sistema" (o do codigo) sempre primeiro. As regras moram em
  lib/ia/promptsDescricao.js; aqui cada acao devolve tambem a LISTA atualizada, para a tela redesenhar o seletor.
*/

/** Roda `acao` e, dando certo, junta a lista atualizada a resposta. */
async function comALista(acao) {
  try {
    const resposta = await acao();
    if (!resposta.ok) return resposta;
    return { ...resposta, prompts: await bibliotecaDePrompts.listarPromptsDaDescricao() };
  } catch (erro) {
    return { ok: false, erro: erro.message };
  }
}

/** A lista de prompts e o teto de caracteres, para a janela abrir com o padrao escolhido. */
export async function promptsDaDescricao() {
  const negado = await negarSemIA();
  if (negado) return negado;
  return comALista(async () => ({ ok: true, maximo: MAXIMO_PROMPT_DESCRICAO }));
}

/** "Salvar como novo". */
export async function criarPromptDaDescricao(nome, texto) {
  const negado = await negarSemIA();
  if (negado) return negado;
  return comALista(() => bibliotecaDePrompts.criarPromptDaDescricao(nome, texto));
}

/** "Salvar": nome e texto do prompt escolhido. */
export async function salvarPromptDaDescricao(id, nome, texto) {
  const negado = await negarSemIA();
  if (negado) return negado;
  return comALista(() => bibliotecaDePrompts.salvarPromptDaDescricao(id, nome, texto));
}

export async function excluirPromptDaDescricao(id) {
  const negado = await negarSemIA();
  if (negado) return negado;
  return comALista(() => bibliotecaDePrompts.excluirPromptDaDescricao(id));
}

/** "Usar como padrão": o que ja vem escolhido ao abrir a janela. */
export async function definirPromptPadraoDaDescricao(id) {
  const negado = await negarSemIA();
  if (negado) return negado;
  return comALista(() => bibliotecaDePrompts.definirPromptPadraoDaDescricao(id));
}

/**
 * Importa do Bling UM produto, pelo codigo que o operador digitou (pedido do dono em 07/10/2026; antes
 * o botao trazia o catalogo inteiro). O codigo vem do navegador: so texto, e a lib confere o resto.
 */
export async function importarDoBlingPorCodigo(codigo) {
  const negado = await negarSemAcesso("tela.produtos.cadastro", "editar");
  if (negado) return negado;
  if (typeof codigo !== "string") return { ok: false, erro: "Informe o código do produto no Bling." };
  try {
    const resultado = await importarPorCodigoDoBling(codigo);
    if (resultado.ok) revalidatePath("/produtos");
    return resultado;
  } catch (erro) {
    // P2002: o mesmo SKU foi gravado no meio (dois cliques, duas abas); o produto ja existe.
    if (erro?.code === "P2002") return { ok: false, erro: "Este código acabou de ser importado. Atualize a lista." };
    console.error("[importar do Bling]", erro);
    return { ok: false, erro: `Não foi possível importar: ${erro.message}` };
  }
}

const opcional = (esquema) =>
  z.preprocess((valor) => (valor === "" ? null : valor), esquema.nullable());

const decimal = () =>
  opcional(
    z.coerce
      .number({ message: "Informe um número válido." })
      .min(0, "Não pode ser negativo."),
  );

/** Aceita apenas http/https — protocolo perigoso em campo que vira link. */
function ehUrlSegura(valor) {
  if (!valor) return true;
  try {
    return ["http:", "https:"].includes(new URL(valor).protocol);
  } catch {
    return false;
  }
}

const ProdutoSchema = z.object({
  // O SKU vira nome de pasta em dados/produtos: precisa ser seguro como caminho.
  sku: z
    .string()
    .trim()
    .min(1, "O SKU é obrigatório.")
    .refine(skuValido, "Use apenas letras, números, ponto, hífen e sublinhado."),
  tituloBase: z.string().trim().min(1, "O nome do produto é obrigatório."),
  localizacao: opcional(z.string().trim()),
  precoVenda: decimal(),
  unidade: z.enum(UNIDADES).catch("UN"),
  ativo: z.coerce.boolean(),
  servico: z.coerce.boolean(),
  // Sem o campo (formulario aberto antes dele) nao grava nada: um padrao aqui transformaria um kit em
  // simples e apagaria as pecas (ver `prepararComposicaoDoCadastro`).
  tipo: z.preprocess(
    (valor) => (valor === "" || valor === null ? undefined : valor),
    z.enum(["SIMPLES", "COMPOSICAO"], { message: "Escolha Simples ou Com composição." }).optional(),
  ),

  // Sempre em MAIUSCULAS (pedido do dono em 16/09/2026). A tela ja converte ao
  // digitar; aqui e a garantia para o que chegar por outro caminho.
  marca: opcional(z.string().trim().transform((valor) => valor.toLocaleUpperCase("pt-BR"))),
  modelo: opcional(z.string().trim().transform((valor) => valor.toLocaleUpperCase("pt-BR"))),
  // As regras do texto da loja (pedidos do dono em 03/11/2026): linha em branco depois do titulo e o valor de cada
  // especificacao com maiuscula. A tela ja as aplica na IA e no editor; aqui e a garantia para o texto digitado ou colado.
  descricaoBase: opcional(z.string().transform(normalizarDescricao)),
  numeroHomologacao: opcional(z.string().trim()),
  videoUrl: opcional(z.string().trim()),

  ean: opcional(z.string().trim()),
  garantiaMeses: opcional(z.coerce.number().int().min(0)),

  pesoKg: decimal(),
  alturaCm: decimal(),
  larguraCm: decimal(),
  comprimentoCm: decimal(),
  // A peca com a embalagem em que chega (09/12/2026): so o estudo de importacao le. Sem comparar com a peca nua de cima:
  // o dono informa o que mediu. `optional`: quem monta o formulario por codigo (testes, clone antigo) nao manda estes
  // campos, e sem ele o campo ausente seria recusado; ausente nao mexe no que esta gravado.
  pesoEmbaladoKg: decimal().optional(),
  alturaEmbaladaCm: decimal().optional(),
  larguraEmbaladaCm: decimal().optional(),
  comprimentoEmbaladoCm: decimal().optional(),

  estoqueMinimo: opcional(z.coerce.number().int().min(0)),
  estoqueMaximo: opcional(z.coerce.number().int().min(0)),

  // So http/https: colar "javascript:" num campo que vira <a> e o caminho
  // classico de injecao.
  urlLojaIntegrada: opcional(
    z.string().trim().refine(ehUrlSegura, "Informe um endereço http ou https."),
  ),

  origem: opcional(z.coerce.number().int().min(0).max(8)),
  // Sem o campo (formulario antigo aberto) nao grava nada: o banco ja nasce com REVENDA, e
  // um padrao aqui sobrescreveria FABRICACAO_PROPRIA no proximo Salvar.
  tipoProducao: z.preprocess(
    (valor) => (valor === "" || valor === null ? undefined : valor),
    z.enum(["REVENDA", "FABRICACAO_PROPRIA"], { message: "Escolha Revenda ou Fabricação própria." }).optional(),
  ),
  ncm: opcional(z.string().trim()),
  cest: opcional(z.string().trim()),
  spedTipoItem: opcional(z.string().trim()),
  percentualTributos: decimal(),

  // Categorias e SEO da Loja Integrada, DO PRODUTO (pedido do dono em 25/10/2026). Campo AUSENTE nao grava nada (o `.optional()`
  // deixa `undefined`, que o Prisma ignora): formulario antigo ou sem acesso a aba nunca apaga o que esta gravado. As categorias
  // chegam como JSON (campo oculto da aba); texto que nao e JSON de ids e recusado, nunca vira lista vazia em silencio.
  categoriasLI: z
    .preprocess((valor) => {
      if (valor === undefined) return undefined;
      if (typeof valor !== "string") return valor;
      try {
        return JSON.parse(valor);
      } catch {
        return null;
      }
    }, z.array(z.string().trim().min(1).max(LIMITES_LI.idDeCategoria), { message: "Revise as categorias da loja: a lista veio num formato inválido." }).max(LIMITES_LI.categorias, `Marque no máximo ${LIMITES_LI.categorias} categorias da loja.`).optional())
    .transform((lista) => (lista ? [...new Set(lista)] : lista)),
  seoTituloLI: z.preprocess((valor) => (valor === "" ? null : valor), z.string().trim().max(LIMITES_LI.seoTitulo, "O Tag Title está longo demais.").nullable().optional()),
  seoDescricaoLI: z.preprocess((valor) => (valor === "" ? null : valor), z.string().trim().max(LIMITES_LI.seoDescription, "A Meta Description está longa demais.").nullable().optional()),
});

function errosPorCampo(resultado) {
  const erros = {};
  for (const problema of resultado.error.issues) {
    const campo = problema.path[0];
    if (campo && !erros[campo]) erros[campo] = problema.message;
  }
  return erros;
}

/**
 * Move os arquivos do lote temporario para o produto recem-criado e registra
 * cada um. A lista (tipo, nome, nome original) vem do navegador; o que decide se
 * o arquivo existe, o tamanho e o formato e o disco (`moverTemporarios`).
 */
async function gravarTemporarios(produto, formData) {
  const lote = String(formData.get("loteTemporario") ?? "");
  if (!lote) return;

  let lista = [];
  try {
    lista = JSON.parse(String(formData.get("arquivosTemporarios") ?? "[]"));
  } catch {
    lista = [];
  }
  if (!Array.isArray(lista) || lista.length === 0) return;

  const nomesOriginais = new Map(
    lista.map((item) => [item?.nome, String(item?.nomeOriginal ?? "").slice(0, 200) || null]),
  );
  const movidos = await moverTemporarios(lote, produto.sku, lista);

  // Produto que ja existe (desde 10/10/2026 os documentos dele tambem esperam o Salvar): os novos vao depois
  // dos que ja estao.
  const ultimos = await prisma.produtoArquivo.groupBy({
    by: ["tipo"],
    where: { produtoId: produto.id, tipo: { in: ["DOCUMENTO", "CERTIFICADO"] } },
    _max: { ordem: true },
  });
  const ordemPorTipo = Object.fromEntries(ultimos.map((linha) => [linha.tipo, (linha._max.ordem ?? -1) + 1]));
  for (const item of movidos) {
    const ordem = ordemPorTipo[item.tipo] ?? 0;
    ordemPorTipo[item.tipo] = ordem + 1;
    await prisma.produtoArquivo.create({
      data: {
        produtoId: produto.id,
        tipo: item.tipo,
        arquivo: item.nome,
        nomeOriginal: nomesOriginais.get(item.nome) ?? null,
        mimeType: item.mimeType,
        tamanhoBytes: item.tamanhoBytes,
        ordem,
      },
    });
  }
}

/**
 * A ordem dos documentos e do certificado que o dono deu na tela (setas e arrastar, pedido do dono em 24/10/2026). Do
 * navegador vem `{ DOCUMENTO: [chave...], CERTIFICADO: [...] }`, com "id:<id>" para o gravado e "tmp:<nome>" para o que
 * acabou de entrar (o arquivo movido do lote guarda o mesmo nome). So mexe nas linhas DESTE produto e do tipo; o que nao
 * esta na lista fica no fim, na ordem de antes. Roda DEPOIS de `gravarTemporarios`.
 */
async function aplicarOrdemDosArquivos(produto, formData) {
  let ordem = {};
  try {
    ordem = JSON.parse(String(formData.get("ordemDosArquivos") || "{}"));
  } catch {
    return;
  }
  for (const tipo of ["DOCUMENTO", "CERTIFICADO"]) {
    const chaves = Array.isArray(ordem?.[tipo]) ? ordem[tipo].map(String).slice(0, 200) : [];
    if (chaves.length === 0) continue;
    const posicao = new Map(chaves.map((chave, indice) => [chave, indice]));
    const linhas = await prisma.produtoArquivo.findMany({
      where: { produtoId: produto.id, tipo },
      orderBy: [{ ordem: "asc" }, { criadoEm: "asc" }],
      select: { id: true, arquivo: true, ordem: true },
    });
    const peso = (linha, indice) => posicao.get(`id:${linha.id}`) ?? posicao.get(`tmp:${linha.arquivo}`) ?? chaves.length + indice;
    const ordenadas = linhas.map((linha, indice) => ({ linha, peso: peso(linha, indice) })).sort((a, b) => a.peso - b.peso);
    for (const [indice, { linha }] of ordenadas.entries()) {
      if (linha.ordem !== indice) await prisma.produtoArquivo.update({ where: { id: linha.id }, data: { ordem: indice } });
    }
  }
}

/**
 * Os documentos e certificados que o dono excluiu na tela (pedido do dono em 10/10/2026: toda mudanca no produto
 * so vale no Salvar, documentos inclusive). Do navegador vem so a lista de ids: so sai o que e DESTE produto e
 * e documento ou certificado. A linha sai do banco e o arquivo do disco.
 */
async function excluirDocumentosMarcados(produto, formData) {
  let ids = [];
  try {
    ids = JSON.parse(String(formData.get("documentosExcluidos") ?? "[]"));
  } catch {
    ids = [];
  }
  if (!Array.isArray(ids) || ids.length === 0) return;
  const registros = await prisma.produtoArquivo.findMany({
    where: { id: { in: ids.map(String).slice(0, 200) }, produtoId: produto.id, tipo: { in: ["DOCUMENTO", "CERTIFICADO"] } },
    select: { id: true, tipo: true, arquivo: true },
  });
  for (const registro of registros) {
    await prisma.produtoArquivo.delete({ where: { id: registro.id } });
    await apagarArquivo(produto.sku, registro.tipo, registro.arquivo);
  }
}

/**
 * As fotos do painel de imagens do cadastro novo: saem do lote temporario (ja padronizadas)
 * para a pasta do produto, NA ORDEM em que o painel mostra, com a principal marcada.
 *
 * O navegador manda so `[{ base, principal, finalizada }]`. Cada `base` e conferida (UUID sem
 * hifens) e so entra a foto que EXISTE no lote; tamanho e tipo sao lidos do disco, nao do que o
 * navegador disse.
 *
 * SO AS VALIDADAS FICAM (pedido do dono em 04/10/2026): foto com `finalizada: false` nao e gravada, e as
 * candidatas que sobram no lote temporario nunca chegam ao produto. Campo ausente mantem a foto.
 *
 * Desde a reserva (Nano Banana, 05/10/2026) o produto novo usa o MESMO Salvar do produto que ja existe
 * (`reconciliarImagensDoProduto`): sem linhas, toda foto e "nova", e as versoes geradas (pagas) que nao foram
 * escolhidas vao para a reserva em vez de sumir. A primeira da lista e a principal.
 */
async function gravarImagensDoLote(produto, formData) {
  const lote = String(formData.get("loteTemporario") ?? "");
  if (!lote) return;

  let lista = [];
  try {
    lista = JSON.parse(String(formData.get("imagensDoLote") ?? "[]"));
  } catch {
    lista = [];
  }
  if (!Array.isArray(lista) || lista.length === 0) return;

  await reconciliarImagensDoProduto({ produto: { id: produto.id, sku: produto.sku }, lote, itens: lista });
}

/**
 * As fotos do painel de um produto que JA EXISTE: o painel de fotos e o mesmo do cadastro novo (pedido do
 * dono em 21/09/2026), e o Salvar aplica o resultado ao produto (ver `reconciliarImagensDoProduto`).
 *
 * So age quando o navegador diz que o painel CARREGOU (`fotosDoPainelProntas`). Sem isso, um painel que
 * falhou ao abrir mandaria uma lista vazia, e o Salvar apagaria todas as fotos do produto.
 */
async function gravarImagensDoPainel(produto, formData) {
  if (String(formData.get("fotosDoPainelProntas") ?? "") !== "1") return null;

  const lote = String(formData.get("loteTemporario") ?? "");
  if (!lote) return null;

  const ler = (campo) => {
    try {
      const valor = JSON.parse(String(formData.get(campo) ?? "[]"));
      return Array.isArray(valor) ? valor : [];
    } catch {
      return [];
    }
  };

  return reconciliarImagensDoProduto({
    produto,
    lote,
    itens: ler("imagensDoLote"),
    preservar: ler("arquivosPreservados").filter((id) => typeof id === "string"),
    // Ids de RESERVA que o dono excluiu na tela; o servidor so aceita os deste produto.
    reservaExcluida: ler("reservaExcluida").filter((id) => typeof id === "string"),
  });
}

/** Envio de documento ou certificado num produto que ainda nao foi salvo. */
export async function enviarArquivoTemporario(lote, tipo, formData) {
  const negado = await negarSemAcesso("tela.produtos.cadastro", "editar");
  if (negado) return negado;
  try {
    const resultado = await salvarArquivoTemporario(lote, tipo, formData.get("arquivo"));
    if (!resultado.ok) return resultado;
    return {
      ok: true,
      arquivo: { tipo, nome: resultado.nome, nomeOriginal: resultado.nomeOriginal },
    };
  } catch (erro) {
    return { ok: false, erro: erro.message };
  }
}

/**
 * Os documentos e o certificado do produto de origem, copiados para o lote do cadastro novo (o "Clonar" da
 * lista, pedido do dono em 09/10/2026). Entram como se tivessem sido enviados agora: aparecem na aba Documentos,
 * podem ser removidos, e o Salvar os move para o clone. Do navegador vem so o id; os arquivos saem do banco.
 */
export async function copiarDocumentosParaClone(lote, produtoId) {
  const negado = await negarSemAcesso("tela.produtos.cadastro", "editar");
  if (negado) return negado;
  try {
    const produto = await prisma.produto.findUnique({
      where: { id: String(produtoId ?? "") },
      select: {
        sku: true,
        arquivos: {
          where: { tipo: { in: ["DOCUMENTO", "CERTIFICADO"] } },
          orderBy: { ordem: "asc" },
          select: { tipo: true, arquivo: true, nomeOriginal: true },
        },
      },
    });
    if (!produto) return { ok: false, erro: "Produto de origem não encontrado." };

    const temporarios = [];
    let faltaram = 0;
    for (const item of produto.arquivos) {
      const nome = await copiarParaTemporario(lote, produto.sku, item.tipo, item.arquivo);
      if (nome) temporarios.push({ tipo: item.tipo, nome, nomeOriginal: item.nomeOriginal ?? nome });
      else faltaram++;
    }
    return { ok: true, temporarios, faltaram };
  } catch (erro) {
    return { ok: false, erro: erro.message };
  }
}

export async function removerArquivoTemporario(lote, tipo, nome) {
  const negado = await negarSemAcesso("tela.produtos.cadastro", "editar");
  if (negado) return negado;
  try {
    await apagarArquivoTemporario(lote, tipo, nome);
    return { ok: true };
  } catch (erro) {
    return { ok: false, erro: erro.message };
  }
}

export async function salvarProduto(id, _estadoAnterior, formData) {
  // Registro de atividades (06/12/2026): quem fez, quando e o que mudou.
  return comAtividade("produto.salvar", descritorDoProduto(id, ({ antes, depois, diferenca, resultado }) => resultado?.ok === false ? `Tentou salvar o produto ${antes?.sku ?? formData?.get?.("sku") ?? "novo"}` : !antes ? `Criou o produto ${depois?.sku ?? "—"}` : `Salvou o produto ${(depois ?? antes).sku} (${Object.keys(diferenca?.antes ?? {}).length} campo(s))`), () => salvarProdutoSemRegistro(id, _estadoAnterior, formData));
}

async function salvarProdutoSemRegistro(id, _estadoAnterior, formData) {
  const negado = await negarSemAcesso("tela.produtos.cadastro", "editar");
  if (negado) return negado;
  // O que a pessoa nao pode ver nao vale no Salvar (pedido do dono em 20/10/2026): a tela nao desenha a secao e nao manda
  // a lista, e se mandasse ela seria ignorada. O Salvar RECONCILIA a lista inteira (remove quem saiu), entao uma lista
  // ausente quer dizer "nao mexer", nunca "esvaziar": sem isto, salvar apagaria fornecedores e concorrentes que a pessoa
  // nem via. Ver `gravarFornecedoresRascunho` e `gravarConcorrentesRascunho`.
  if (!(await podeAgora("dado.custo", "ver"))) {
    formData.delete("fornecedoresRascunho");
    formData.delete("pecasProprias");
  }
  if (!(await podeAgora("dado.concorrentes", "ver"))) formData.delete("concorrentesRascunho");
  const bruto = Object.fromEntries(formData.entries());
  const resultado = ProdutoSchema.safeParse({
    ...bruto,
    ativo: bruto.ativo === "on",
    servico: bruto.servico === "on",
  });

  if (!resultado.success) {
    const erros = errosPorCampo(resultado);
    // Categorias e SEO moram nas ultimas abas: o recado vai tambem ao lado do Salvar, porque o dono pode nao estar nelas.
    const emAbaEscondida = erros.categoriasLI ?? erros.seoTituloLI ?? erros.seoDescricaoLI;
    return { ok: false, erros, ...(emAbaEscondida ? { erro: emAbaEscondida } : {}) };
  }

  const dados = resultado.data;

  // Tag Title vazio grava o nome cortado em 70 (11/11/2026): a aba SEO MOSTRA esse padrao, mas so o preenche quando e
  // aberta. Salvando sem abrir a aba o banco ficava vazio, a tela parecia preenchida e o envio a LI travava (121607,
  // 190602 e 190608). O padrao agora e dado, igual ao que a tela mostra.
  if (!dados.seoTituloLI?.trim()) dados.seoTituloLI = tituloSeoPadrao(dados.tituloBase) || null;

  // As Correcoes da descricao (TROCAs de todas as descricoes) valem tambem no texto digitado ou colado no cadastro
  // (spec 2026-11-07). As de um prompt so valem na geracao e na proposta: o Salvar nao sabe que prompt escreveu o texto.
  if (typeof dados.descricaoBase === "string" && dados.descricaoBase) {
    dados.descricaoBase = (await corrigirDescricaoDoSalvar(dados.descricaoBase)).texto;
  }

  // EAN da faixa interna (prefixo 2) com digito verificador errado e recusado: esse codigo e nosso, gerado pelo botao, e
  // errado so pode ser digitacao. Os codigos de fabricante nao sao conferidos aqui: ha codigos reais gravados que nao vale
  // arriscar barrar (pedido do dono em 23/10/2026).
  const problemaInterno = problemaDoEanInterno(dados.ean);
  if (problemaInterno) return { ok: false, erro: problemaInterno, erros: { ean: problemaInterno } };

  // O mesmo GTIN/EAN em dois produtos e recusado (pedido do dono em 09/10/2026, ao criar o "Clonar", que copia o
  // EAN): o codigo de barras identifica UM produto, e a NF-e e os canais o leem como tal. Conferido aqui, e nao
  // por indice unico no banco, porque ja havia EAN repetido gravado (5 grupos em 09/10/2026): esses produtos
  // passam a pedir a correcao no proximo Salvar, e o resto do sistema continua lendo.
  if (dados.ean) {
    const outro = await prisma.produto.findFirst({
      where: { ean: dados.ean, ...(id ? { NOT: { id } } : {}) },
      select: { sku: true, tituloBase: true },
    });
    if (outro) {
      // A mensagem vai tambem ao lado do Salvar: o campo pode estar numa aba que o dono nao esta vendo.
      const erro = `Este GTIN/EAN já está no produto ${outro.sku} (${outro.tituloBase}).`;
      return { ok: false, erro, erros: { ean: erro } };
    }
  }

  // Lista personalizada LIGADA (pedido do dono em 28/10/2026): o produto deixa de ter a lista de fornecedores comum. O
  // Salvar nao pede para cadastrar o fornecedor dela e a esvazia (o "[]" faz `gravarFornecedoresRascunho` remover as
  // linhas e o rascunho do Bling ser limpo). So quando o campo veio: sem ele a pessoa nao ve custo e nada muda.
  if (formData.get("fornecedoresRascunho") !== null) {
    try {
      if (JSON.parse(String(formData.get("pecasProprias") ?? "null"))?.ligado === true) formData.set("fornecedoresRascunho", "[]");
    } catch {
      // Lista personalizada invalida: `prepararPecasDoCadastro` recusa com o recado mais abaixo.
    }
  }

  try {
    let fornecedoresPendentes = [];
    try {
      fornecedoresPendentes = JSON.parse(String(formData.get("fornecedoresRascunho") ?? "[]"));
    } catch {
      return { ok: false, erro: "Revise os fornecedores antes de salvar." };
    }
    if (!Array.isArray(fornecedoresPendentes)) return { ok: false, erro: "Revise os fornecedores antes de salvar." };
    for (const item of fornecedoresPendentes) {
      const nome = String(item?.nome ?? "").trim();
      if (!nome) continue;
      const cadastrado = await prisma.fornecedor.findFirst({
        where: { nome: { equals: nome, mode: "insensitive" } },
        select: { id: true },
      });
      if (!cadastrado) return { ok: false, erro: `Cadastre o fornecedor "${nome}" antes de salvar o produto.` };
    }
    let concorrentesPendentes = [];
    try {
      concorrentesPendentes = JSON.parse(String(formData.get("concorrentesRascunho") ?? "[]"));
    } catch {
      return { ok: false, erro: "Revise os concorrentes antes de salvar." };
    }
    if (!Array.isArray(concorrentesPendentes)) return { ok: false, erro: "Revise os concorrentes antes de salvar." };
    for (const item of concorrentesPendentes) {
      if (!ConcorrenteSchema.safeParse(item).success) return { ok: false, erro: "Revise os dados dos concorrentes antes de salvar." };
      const coletado = item?.produtoColetadoId
        ? await prisma.produtoColetado.findUnique({
            where: { id: item.produtoColetadoId },
            select: { fonte: { select: { nome: true } } },
          })
        : null;
      if (item?.produtoColetadoId && !coletado) return { ok: false, erro: "Um produto de concorrente não foi encontrado. Revise a lista." };
      const nome = String(coletado?.fonte.nome ?? item?.fonteManual ?? "").trim();
      const cadastrado = await prisma.concorrente.findFirst({
        where: { nome: { equals: nome, mode: "insensitive" } },
        select: { id: true },
      });
      if (!cadastrado) return { ok: false, erro: `Cadastre o concorrente "${nome}" antes de salvar o produto.` };
    }
    // A composicao e conferida antes de gravar, e gravada na MESMA transacao do produto: o kit nunca existe
    // sem as pecas (nem um produto que virou simples com pecas penduradas).
    const composicao = await prepararComposicaoDoCadastro({
      produtoId: id,
      tipo: dados.tipo,
      campo: formData.get("composicao"),
    });
    if (!composicao.ok) return { ok: false, erro: composicao.erro };

    // Pecas proprias (26/10/2026): conferidas antes de gravar e gravadas na mesma transacao do produto. Ligadas, o
    // custo e o total das pecas (gravarPecasProprias o escreve depois do update, por cima do que o formulario mandou).
    const pecasDoCadastro = await prepararPecasDoCadastro({
      produtoId: id,
      tipo: composicao.tipo,
      campo: formData.get("pecasProprias"),
    });
    if (!pecasDoCadastro.ok) return { ok: false, erro: pecasDoCadastro.erro };

    // Insumo (03/12/2026): a chave, o tipo e o saquinho padrao. Sem o campo `insumo` no envio (formulario aberto antes
    // dele) nada muda: ausente nao e "desligar". Conferido AQUI, antes de a pasta mudar de nome, e de novo dentro da
    // transacao, que e quem vale (dois Salvar ao mesmo tempo do mesmo tipo unico).
    const pedidoDoInsumo =
      formData.get("insumo") === null
        ? null
        : {
            dados: {
              insumo: bruto.insumo === "on",
              insumoTipo: String(bruto.insumoTipo ?? "") || null,
              insumoLarguraCm: bruto.insumoLarguraCm,
              insumoAlturaCm: bruto.insumoAlturaCm,
              insumoRendimento: bruto.insumoRendimento,
              saquinhoId: formData.get("saquinhoId") === null ? undefined : String(bruto.saquinhoId),
              tipo: composicao.tipo,
              pecasProprias: pecasDoCadastro.gravar?.pecasProprias,
              servico: dados.servico,
              ativo: dados.ativo,
            },
            caixaDeEnvioId: String(bruto.caixaDeEnvioId ?? "") || null,
          };
    if (pedidoDoInsumo) {
      const previa = await conferirInsumoNoSalvar(prisma, { produtoId: id, ...pedidoDoInsumo });
      if (!previa.ok) return { ok: false, erros: previa.erros, erro: Object.values(previa.erros)[0] };
    }
    const gravarInsumo = async (tx, produtoId) => {
      if (!pedidoDoInsumo) return;
      const conferido = await conferirInsumoNoSalvar(tx, { produtoId, ...pedidoDoInsumo });
      if (!conferido.ok) throw new RecusaDoInsumo(conferido.erros);
      await aplicarInsumoNoSalvar(tx, produtoId, conferido);
    };

    // Kit: a localizacao e automatica, a das pecas (pedido do dono em 10/10/2026). O campo vem travado na tela, mas
    // quem decide e o servidor, lendo as pecas agora. Produto simples grava o digitado.
    const localizacaoDoKit = await localizacaoDoKitNoSalvar(id, composicao);
    if (localizacaoDoKit !== undefined) dados.localizacao = localizacaoDoKit;

    // Gasto com IA desta edicao (descricao e titulo gerados desde que a tela abriu; pedido do dono em 12/10/2026):
    // SOMA ao total ja guardado no produto, na mesma transacao do Salvar (um Salvar que falha nao conta, e o
    // seguinte nao conta duas vezes). Gerar e nao salvar nao entra.
    const gastoDaEdicao = gastoDoFormulario(formData.get("gastoIA"));
    const comGasto = (guardado) =>
      gastoDaEdicao ? { gastoIA: { ...somarResumos(guardado ?? null, gastoDaEdicao), atualizadoEm: new Date().toISOString() } } : {};

    if (!id) {
      const produto = await prisma.$transaction(async (tx) => {
        const criado = await tx.produto.create({ data: { ...dados, ...comGasto(null) } });
        await gravarComposicaoDoCadastro(criado.id, composicao, tx);
        if (pecasDoCadastro.gravar) await gravarPecasProprias(tx, criado.id, pecasDoCadastro.gravar);
        await gravarInsumo(tx, criado.id);
        return criado;
      });

      // Fotos do painel de imagens (ja padronizadas, no lote temporario): saem do lote
      // para a pasta do produto, que so agora tem nome (o SKU). Como os documentos abaixo,
      // falha aqui NAO vira erro do Salvar: o produto ja existe.
      let avisoImagens = null;
      try {
        await gravarImagensDoLote(produto, formData);
      } catch (erro) {
        console.error("Falha ao gravar as fotos do cadastro novo:", erro.message);
        avisoImagens = "O produto foi salvo, mas as fotos não foram gravadas. Envie de novo.";
      }

      // Documentos e certificado enviados antes de salvar: saem da pasta
      // temporaria para a do produto, que so agora tem nome (o SKU).
      //
      // Falha aqui NAO vira erro do Salvar: o produto ja existe. Devolver erro
      // deixava a tela em "Novo produto" com o cadastro criado por tras, e o
      // segundo Salvar batia em "SKU ja existe" (visto em 16/09/2026, com o
      // servidor ainda sem conhecer o tipo DOCUMENTO).
      let avisoArquivos = null;
      try {
        await gravarTemporarios(produto, formData);
        await aplicarOrdemDosArquivos(produto, formData);
      } catch (erro) {
        console.error("Falha ao gravar documentos do cadastro novo:", erro.message);
        avisoArquivos = "O produto foi salvo, mas os documentos enviados antes de salvar não foram gravados. Envie de novo.";
      }

      // O lote acabou: os originais das fotos, as previas e o que sobrou dos documentos nao
      // servem mais (o original so existe ate o Salvar, decisao do dono em 21/09/2026).
      await descartarLote(String(formData.get("loteTemporario") ?? "")).catch(() => {});

      // Fornecedores adicionados na aba antes de o produto existir: o mesmo
      // motivo do try/catch acima — o produto ja foi criado, entao uma falha
      // aqui vira aviso, nao erro do Salvar.
      let avisoFornecedores = null;
      try {
        await gravarFornecedoresRascunho(produto, formData);
      } catch (erro) {
        console.error("Falha ao gravar fornecedores do cadastro novo:", erro.message);
        avisoFornecedores = "O produto foi salvo, mas os fornecedores adicionados antes de salvar não foram gravados. Adicione de novo.";
      }

      // Mesmo motivo de fornecedores: o produto ja existe, entao uma falha
      // aqui vira aviso, nao erro do Salvar.
      let avisoConcorrentes = null;
      try {
        await gravarConcorrentesRascunho(produto, formData);
      } catch (erro) {
        console.error("Falha ao gravar concorrentes do cadastro novo:", erro.message);
        avisoConcorrentes = "O produto foi salvo, mas os concorrentes adicionados antes de salvar não foram gravados. Adicione de novo.";
      }

      revalidatePath("/produtos");
      return {
        ok: true,
        id: produto.id,
        avisoImagens,
        avisoArquivos,
        avisoFornecedores,
        avisoConcorrentes,
      };
    }

    // O produto ANTES de gravar: o SKU (a pasta) e os campos que a proposta pode trocar (o valor de antes vira o
    // "Original" da lista do icone; pedido do dono em 24/10/2026).
    const anterior = await prisma.produto.findUnique({
      where: { id },
      select: {
        sku: true, descricaoBase: true, precoVenda: true, ean: true, unidade: true, marca: true, modelo: true,
        garantiaMeses: true, numeroHomologacao: true, pesoKg: true, comprimentoCm: true, larguraCm: true, alturaCm: true,
        origem: true, tipoProducao: true, ncm: true, cest: true, percentualTributos: true, spedTipoItem: true,
      },
    });

    // Os arquivos moram numa pasta com o nome do SKU. Se o SKU mudou, a pasta
    // precisa acompanhar — e a renomeacao vem ANTES da gravacao: se ela falhar
    // (ja existe pasta com o nome novo), o banco nao fica apontando para uma
    // pasta que nao existe.
    if (anterior && anterior.sku !== dados.sku) {
      const movida = await renomearPastaProduto(anterior.sku, dados.sku);
      if (!movida.ok) return { ok: false, erros: { sku: movida.erro } };
    }

    const produto = await prisma.$transaction(async (tx) => {
      const guardado = gastoDaEdicao
        ? (await tx.produto.findUnique({ where: { id }, select: { gastoIA: true } }))?.gastoIA
        : null;
      // O Salvar e a confirmacao do dono: apaga o "!" do NCM trocado fora do cadastro (22/11/2026).
      const salvo = await tx.produto.update({ where: { id }, data: { ...dados, ...comGasto(guardado), ncmAviso: Prisma.DbNull } });
      await gravarComposicaoDoCadastro(id, composicao, tx);
      if (pecasDoCadastro.gravar) await gravarPecasProprias(tx, id, pecasDoCadastro.gravar);
      await gravarInsumo(tx, id);
      // Promocao da Loja e balcao no ar: a devolucao ao Bling manda o preco NOVO, nao o de antes da promocao.
      await acompanharPrecoDeTabela(tx, id, salvo.precoVenda);
      // Peca que mudou de lugar (ou de codigo) leva junto os kits que a usam (no mesmo commit da peca).
      if (composicao.tipo !== "COMPOSICAO") await propagarLocalizacaoDaPeca(id, tx);
      return salvo;
    });

    // Fotos: o painel (ja padronizado, no lote temporario) vira o que o produto tem. A renomeacao da
    // pasta veio antes, entao `produto.sku` ja e o nome da pasta certa. Diferente do cadastro novo, o
    // produto ja existia, entao uma falha aqui e DEVOLVIDA como erro: o lote fica, e um segundo Salvar
    // tenta de novo (a operacao refaz a comparacao com o que esta gravado, e nao duplica nada).
    // Os nomes das fotos ANTES do Salvar: e por eles que a proposta conhece as fotos atuais (ver o fim desta acao).
    const nomesDasFotosAntes = new Map(
      (
        await prisma.produtoArquivo.findMany({
          where: { produtoId: id, tipo: "IMAGEM", papel: "FOTO" },
          select: { id: true, arquivo: true },
        })
      ).map((linha) => [linha.id, linha.arquivo]),
    );
    try {
      await gravarImagensDoPainel(produto, formData);
    } catch (erro) {
      console.error("Falha ao gravar as fotos do produto:", erro.message);
      return {
        ok: false,
        erro: "Os dados foram salvos, mas as fotos não foram gravadas. Clique em Salvar de novo.",
        // O gasto com IA ja entrou no produto: a tela o zera, para o segundo Salvar nao somar de novo.
        gastoGravado: Boolean(gastoDaEdicao),
      };
    }
    // Documentos e certificado: os excluidos na tela saem e os enviados (ou anexados) entram, so agora (pedido do
    // dono em 10/10/2026). DEPOIS das fotos: mover os temporarios apaga o lote inteiro no fim.
    try {
      await excluirDocumentosMarcados(produto, formData);
      await gravarTemporarios(produto, formData);
      await aplicarOrdemDosArquivos(produto, formData);
    } catch (erro) {
      console.error("Falha ao gravar os documentos do produto:", erro.message);
      return {
        ok: false,
        erro: "Os dados e as fotos foram salvos, mas os documentos não foram gravados. Clique em Salvar de novo.",
        gastoGravado: Boolean(gastoDaEdicao),
      };
    }
    await descartarLote(String(formData.get("loteTemporario") ?? "")).catch(() => {});

    // Fornecedores e concorrentes da aba: pedido do dono em 22/09/2026, "so
    // quero que salve quando eu clicar no botao salvar do produto" — a tabela
    // edita so em memoria, e AQUI e o unico lugar que grava, reconciliando
    // com o que ja existe (soma, atualiza e REMOVE quem saiu da lista; ver as
    // duas funcoes, abaixo). Falha aqui nao derruba o Salvar: o produto e as
    // fotos ja estao gravados.
    let avisoFornecedores = null;
    try {
      await gravarFornecedoresRascunho(produto, formData);
    } catch (erro) {
      console.error("Falha ao gravar os fornecedores do produto:", erro.message);
      avisoFornecedores = "O produto foi salvo, mas os fornecedores não foram atualizados. Confira a aba e salve de novo.";
    }

    let avisoConcorrentes = null;
    try {
      await gravarConcorrentesRascunho(produto, formData);
    } catch (erro) {
      console.error("Falha ao gravar os concorrentes do produto:", erro.message);
      avisoConcorrentes = "O produto foi salvo, mas os concorrentes não foram atualizados. Confira a aba e salve de novo.";
    }

    // O fornecedor extraido na importacao do Bling ja foi confirmado pela
    // chamada acima (ele entra no MESMO rascunho, ver `fornecedoresRascunho`
    // em FormularioProduto.jsx) — so falta limpar a marca no Produto, senao
    // ele reaparece na proxima abertura como se ainda estivesse pendente. Se a gravacao
    // dos fornecedores falhou (o fornecedor do Bling sem cadastro, por exemplo), o
    // rascunho FICA: apagar aqui perderia o unico registro dele (25/10/2026).
    if (produto.fornecedorRascunho && !avisoFornecedores) {
      await prisma.produto
        .update({ where: { id }, data: { fornecedorRascunho: Prisma.DbNull } })
        .catch((erro) => console.error("Falha ao limpar o fornecedor em rascunho:", erro.message));
    }

    // Proposta automatica: as secoes que o dono aplicou ao formulario ficam marcadas com o produto GRAVADO (o
    // Conferido avisa das que faltam). Falha aqui nao derruba o Salvar: o pior e o Conferido perguntar a toa.
    try {
      const aplicadas = JSON.parse(String(formData.get("propostaAplicada") || "[]"));
      if (Array.isArray(aplicadas) && aplicadas.length > 0) await marcarSecoesAplicadas(id, aplicadas.map(String));
    } catch (erro) {
      console.error("Falha ao marcar as secoes aplicadas da proposta:", erro.message);
    }
    // As TROCAs que o dono marcou no popup "O que mudou na descricao" viram Correcoes da descricao, com o produto GRAVADO.
    // Repetida ou falha so vai para o log: o produto ja esta salvo e o Salvar nao volta atras por causa delas.
    try {
      const marcadas = JSON.parse(String(formData.get("correcoesDaDescricao") || "[]"));
      if (Array.isArray(marcadas) && marcadas.length > 0) {
        const quem = (await sessaoDeAcessos()).login ?? "pc";
        const { recusadas } = await criarCorrecoesDoCadastro(marcadas, { quem, produtoSku: dados.sku });
        for (const item of recusadas) console.error("Correcao da descricao recusada no Salvar:", item.erro);
      }
    } catch (erro) {
      console.error("Falha ao criar as correcoes da descricao:", erro.message);
    }
    // Proposta, campo a campo e fotos (pedido do dono em 23/10/2026): o que o dono editou nao volta ao valor da
    // proposta na abertura seguinte, e a janela "Fotos da proposta" passa a mostrar a escolha e a ordem que ele salvou.
    try {
      const lerLista = (campo) => {
        const valor = JSON.parse(String(formData.get(campo) || "[]"));
        return Array.isArray(valor) ? valor : [];
      };
      await registrarDecisoesDoSalvar(id, lerLista("propostaPreenchidos").map(String), anterior ?? {});
      if (String(formData.get("fotosDoPainelProntas") ?? "") === "1") {
        const aplicouFotos = lerLista("propostaAplicada").includes("fotos");
        await fotosDaPropostaDepoisDoSalvar(id, lerLista("imagensDoLote"), nomesDasFotosAntes, aplicouFotos);
      }
    } catch (erro) {
      console.error("Falha ao guardar as decisoes da proposta:", erro.message);
    }
    // Este produto pode ser peca propria de outro: o custo de quem o usa acompanha (fornecedor ou custo novo).
    try {
      await recalcularCustoDosProdutosQueUsam(id);
    } catch (erro) {
      console.error("Falha ao recalcular o custo de quem usa a peca:", erro.message);
    }

    revalidatePath("/produtos");
    revalidatePath(`/produtos/${id}`);
    return { ok: true, id: produto.id, avisoFornecedores, avisoConcorrentes };
  } catch (erro) {
    if (erro instanceof RecusaDoInsumo) return { ok: false, erros: erro.erros, erro: erro.message };
    // P2002 = violacao de unicidade; o unico campo unico aqui e o SKU.
    if (erro.code === "P2002") {
      return {
        ok: false,
        erros: { sku: `Já existe um produto com o SKU "${dados.sku}".` },
      };
    }
    return { ok: false, erro: erro.message };
  }
}

export async function enviarArquivo(produtoId, tipo, _estadoAnterior, formData) {
  const negado = await negarSemAcesso("tela.produtos.cadastro", "editar");
  if (negado) return negado;
  const produto = await prisma.produto.findUnique({
    where: { id: produtoId },
    select: { sku: true },
  });
  if (!produto) return { ok: false, erro: "Produto não encontrado." };

  if (tipo === "IMAGEM") {
    // So FOTO conta no limite: a reserva fica guardada a parte (Nano Banana).
    const quantas = await prisma.produtoArquivo.count({
      where: { produtoId, tipo: "IMAGEM", papel: "FOTO" },
    });
    if (quantas >= MAXIMO_IMAGENS) {
      return {
        ok: false,
        erro: `Limite de ${MAXIMO_IMAGENS} imagens por produto. Remova uma antes de enviar outra.`,
      };
    }
  }

  // Foto enviada DEPOIS de o produto existir tambem vai para o padrao (1024x1024, fundo
  // branco, JPEG), decisao do dono em 21/09/2026: o mesmo produto nao pode ter uma foto no
  // padrao e outra fora dele. Documento e certificado seguem sem mexer nos bytes.
  let arquivo = formData.get("arquivo");
  if (tipo === "IMAGEM" && arquivo && typeof arquivo.arrayBuffer === "function" && arquivo.size) {
    const padrao = await padronizarImagem(Buffer.from(await arquivo.arrayBuffer()));
    if (!padrao.ok) return { ok: false, erro: padrao.erro };
    const nome = String(arquivo.name ?? "foto").replace(/\.[^.]+$/, "");
    arquivo = new File([padrao.bytes], `${nome}.jpg`, { type: padrao.mimeType });
  }

  const resultado = await salvarArquivo(produto.sku, tipo, arquivo);
  if (!resultado.ok) return { ok: false, erro: resultado.erro };

  const ultimo = await prisma.produtoArquivo.findFirst({
    where: { produtoId, tipo, papel: "FOTO" },
    orderBy: { ordem: "desc" },
    select: { ordem: true },
  });

  // A primeira imagem vira a principal sozinha: sem isso o produto ficaria sem
  // nenhuma marcada e a listagem nao teria o que mostrar.
  const primeira =
    tipo === "IMAGEM" &&
    (await prisma.produtoArquivo.count({
      where: { produtoId, tipo: "IMAGEM", papel: "FOTO" },
    })) === 0;

  await prisma.produtoArquivo.create({
    data: {
      produtoId,
      tipo,
      principal: primeira,
      arquivo: resultado.nome,
      nomeOriginal: resultado.nomeOriginal,
      mimeType: resultado.mimeType,
      tamanhoBytes: resultado.tamanhoBytes,
      ordem: (ultimo?.ordem ?? -1) + 1,
    },
  });

  revalidatePath("/produtos");
  revalidatePath(`/produtos/${produtoId}`);
  return { ok: true };
}

export async function removerArquivo(arquivoId) {
  // Registro de atividades (06/12/2026): quem fez, quando e o que mudou.
  return comAtividade("produto.arquivo.remover", descritorDoArquivo(arquivoId, (sku, arquivo) => `Removeu ${arquivo?.tipo === "IMAGEM" ? "a foto" : "o arquivo"} ${arquivo?.nomeOriginal ?? arquivo?.arquivo ?? ""} do ${sku}`), () => removerArquivoSemRegistro(arquivoId));
}

async function removerArquivoSemRegistro(arquivoId) {
  const negado = await negarSemAcesso("tela.produtos.cadastro", "editar");
  if (negado) return negado;
  const registro = await prisma.produtoArquivo.findUnique({
    where: { id: arquivoId },
    include: { produto: { select: { sku: true } } },
  });
  // A RESERVA nao se exclui por aqui: o arquivo mora em reserva/ (nao em imagens/) e a exclusao e decidida
  // na tela e aplicada pelo Salvar (`reservaExcluida`). Apagar so a linha deixaria o arquivo orfao.
  if (!registro || registro.papel !== "FOTO") return { ok: false, erro: "Arquivo não encontrado." };

  await prisma.produtoArquivo.delete({ where: { id: arquivoId } });
  await apagarArquivo(registro.produto.sku, registro.tipo, registro.arquivo);

  // Removeu a principal? Outra assume, senao o produto fica sem imagem na lista
  // mesmo tendo fotos.
  if (registro.principal) {
    const proxima = await prisma.produtoArquivo.findFirst({
      where: { produtoId: registro.produtoId, tipo: "IMAGEM", papel: "FOTO" },
      orderBy: { ordem: "asc" },
      select: { id: true },
    });
    if (proxima) {
      await prisma.produtoArquivo.update({
        where: { id: proxima.id },
        data: { principal: true },
      });
    }
  }

  revalidatePath("/produtos");
  revalidatePath(`/produtos/${registro.produtoId}`);
  return { ok: true };
}

/**
 * Marca qual imagem e a principal.
 *
 * NAO reordena nada e NAO chama revalidatePath. Antes, escolher a principal
 * movia a imagem para a posicao 0 e empurrava as outras — o que fazia as
 * miniaturas dancarem e custava de 500ms a 3s por clique, porque forcava o
 * servidor a re-renderizar a pagina inteira.
 *
 * A tela ja trocou a imagem grande em estado de cliente antes de chamar isto;
 * aqui so persiste. E a lista de produtos e force-dynamic, entao reconsulta o
 * banco na proxima visita sem precisar de revalidacao.
 */
export async function definirImagemPrincipal(arquivoId) {
  // Registro de atividades (06/12/2026): quem fez, quando e o que mudou.
  return comAtividade("produto.imagemPrincipal", descritorDoArquivo(arquivoId, (sku) => `Trocou a foto principal do ${sku}`), () => definirImagemPrincipalSemRegistro(arquivoId));
}

async function definirImagemPrincipalSemRegistro(arquivoId) {
  const negado = await negarSemAcesso("tela.produtos.cadastro", "editar");
  if (negado) return negado;
  const escolhida = await prisma.produtoArquivo.findUnique({
    where: { id: arquivoId },
    select: { id: true, produtoId: true, tipo: true, papel: true },
  });

  // A reserva nunca e foto principal.
  if (!escolhida || escolhida.tipo !== "IMAGEM" || escolhida.papel !== "FOTO") {
    return { ok: false, erro: "Imagem não encontrada." };
  }

  // Uma principal por produto: desmarcar e marcar na mesma transacao, senao
  // uma falha no meio deixaria duas (ou nenhuma).
  await prisma.$transaction([
    prisma.produtoArquivo.updateMany({
      where: { produtoId: escolhida.produtoId, tipo: "IMAGEM", papel: "FOTO" },
      data: { principal: false },
    }),
    prisma.produtoArquivo.update({
      where: { id: arquivoId },
      data: { principal: true },
    }),
  ]);

  return { ok: true };
}

export async function excluirProduto(id) {
  // Registro de atividades (06/12/2026): quem fez, quando e o que mudou.
  return comAtividade("produto.excluir", descritorDaExclusao(id), () => excluirProdutoSemRegistro(id));
}

async function excluirProdutoSemRegistro(id) {
  const negado = await negarSemAcesso("tela.produtos", "excluir");
  if (negado) return negado;
  const produto = await prisma.produto.findUnique({
    where: { id },
    include: { anuncios: true },
  });
  if (!produto) return { ok: false, erro: "Produto não encontrado." };

  // Apagar um produto cujo anuncio esta no ar deixaria o anuncio orfao: vivo la
  // fora e invisivel aqui dentro.
  const publicados = produto.anuncios.filter(
    (anuncio) => anuncio.status === "PUBLICADO",
  );

  // Antes de barrar, confere no CANAL se o anuncio ainda existe (Opcao 2 do dono em 24/10/2026): o que a loja ja
  // apagou (LI 404; ML 404 ou encerrado) nao barra mais. O que existe, ou que nao deu para conferir, continua barrando.
  const sumidos = [];
  const barram = [];
  for (const anuncio of publicados) {
    const situacao = await situacaoNoCanal(anuncio, { li: clienteLojaIntegrada, ml: clienteML() });
    if (situacao === "sumiu") sumidos.push(anuncio);
    else barram.push({ anuncio, situacao });
  }
  if (barram.length > 0) {
    const canais = [...new Set(barram.map(({ anuncio }) => nomeDoCanal(anuncio.canal)))].join(", ");
    const semConferir = barram.some(({ situacao }) => situacao === "desconhecido");
    return {
      ok: false,
      erro:
        `Este produto tem anúncio publicado em: ${canais}. Encerre os anúncios antes de excluir, senão eles ficam órfãos no canal.` +
        (semConferir ? " (Não foi possível conferir no canal se o anúncio ainda existe.)" : ""),
    };
  }

  // Peca de kit: apagar deixaria o kit sem o que vende. O banco ja recusa (Restrict), mas o
  // erro dele nao diz QUAIS kits; aqui o recado nomeia cada um, para o operador saber onde tirar.
  const comoPeca = await produtosQueUsamComoPeca(id);
  if (comoPeca.length > 0) {
    return { ok: false, erro: `Este produto está na lista personalizada de ${comoPeca.join(", ")}. Tire-o da lista antes de excluir.` };
  }

  const kits = await kitsQueUsam(id);
  if (kits.length > 0) {
    const nomes = kits.map((kit) => kit.sku).join(", ");
    return {
      ok: false,
      erro: `Este produto é peça ${kits.length === 1 ? "do kit" : "dos kits"} ${nomes}. Tire-o da composição antes de excluir.`,
    };
  }

  await prisma.produto.delete({ where: { id } });
  await apagarPastaProduto(produto.sku);

  revalidatePath("/produtos");
  const aviso = sumidos.length
    ? `O anúncio em ${[...new Set(sumidos.map((anuncio) => nomeDoCanal(anuncio.canal)))].join(", ")} já não existia no canal.`
    : null;
  return { ok: true, ...(aviso ? { aviso } : {}) };
}

/**
 * Exclui varios produtos de uma vez (selecao por caixa na lista, pedido do
 * dono em 18/09/2026, no padrao do Bling — substituiu o botao "Excluir
 * produto" de dentro do cadastro). Cada um passa pela MESMA regra de
 * `excluirProduto` (recusa produto com anuncio publicado): um produto
 * bloqueado nao impede os outros de serem excluidos, e a tela recebe quais
 * foram e quais nao, com o motivo.
 */
export async function excluirProdutos(ids) {
  const resultados = [];
  for (const id of ids) {
    const resultado = await excluirProduto(id);
    resultados.push({ id, ...resultado });
  }

  return {
    ok: resultados.every((item) => item.ok),
    excluidos: resultados.filter((item) => item.ok).length,
    falhas: resultados.filter((item) => !item.ok).map(({ ok: _ok, ...falha }) => falha),
    // "O anuncio em Loja Integrada ja nao existia no canal." (o Excluir conferiu e seguiu).
    avisos: resultados.map((item) => item.aviso).filter(Boolean),
  };
}

/**
 * Liga/desliga "produto totalmente conferido" (pedido do dono em 22/09/2026).
 * Antes vivia so no navegador (ConferidoProduto.jsx) e sumia ao recarregar;
 * agora grava de verdade, para a contagem "(N verificados)" da lista ser real.
 */
export async function alternarConferido(id, valor, opcoes = {}) {
  // Registro de atividades (06/12/2026): quem fez, quando e o que mudou.
  return comAtividade("produto.conferido", descritorDoProduto(id, ({ antes, resultado }) => `${resultado?.ok === false ? "Tentou marcar" : valor ? "Marcou" : "Desmarcou"} o ${antes?.sku ?? "—"} como conferido`), () => alternarConferidoSemRegistro(id, valor, opcoes));
}

async function alternarConferidoSemRegistro(id, valor, opcoes = {}) {
  const negado = await negarSemAcesso("acao.produtos.marcarConferido", "executar");
  if (negado) return negado;
  try {
    // O Conferido aprova e apaga a proposta automatica; com secao nao aplicada devolve `pendentes` e nao confere ate
    // o dono confirmar (`apagarProposta`). Ver src/lib/proposta/conferir.js.
    const resultado = await conferirComProposta(id, valor, { apagarProposta: opcoes?.apagarProposta === true });
    if (resultado.ok) revalidatePath("/produtos");
    return resultado;
  } catch (erro) {
    return { ok: false, erro: erro.message };
  }
}

// ---------------------------------------------------------------------------
// Fornecedores
// ---------------------------------------------------------------------------

// O esquema da linha de fornecedor mora em `lib/validacao.js` (`FornecedorDoProdutoSchema`) desde 29/10/2026: a copia local
// de `opcional` (acima) recusa campo ausente, e a linha do rascunho do Bling, sem `observacao`, era descartada no Salvar.

/**
 * O custo do produto vem do fornecedor marcado como padrao.
 *
 * Gravado em vez de calculado na leitura porque `Produto.custo` ja e lido em
 * outros lugares — a validacao do Bling e o editor de anuncios. Calcular ali
 * exigiria mudar todos.
 */
async function recalcularCusto(produtoId) {
  // Peca propria: o custo e o total das pecas, gravado no Salvar; o fornecedor nao o substitui.
  const { pecasProprias } = (await prisma.produto.findUnique({ where: { id: produtoId }, select: { pecasProprias: true } })) ?? {};
  if (pecasProprias) return;
  const padrao = await prisma.produtoFornecedor.findFirst({
    where: { produtoId, padrao: true },
    select: { precoCusto: true },
  });

  await prisma.produto.update({
    where: { id: produtoId },
    data: { custo: padrao?.precoCusto ?? null },
  });
}

/**
 * Reconcilia os fornecedores do produto com a lista inteira que veio da aba
 * (`Fornecedores.jsx`, sempre em modo rascunho desde 22/09/2026 — "so quero
 * que salve quando eu clicar no botao salvar do produto"). Nao e mais so
 * "somar": soma, atualiza e REMOVE. A lista enviada e a verdade inteira —
 * fornecedor que saiu dela (o operador clicou na lixeira) e apagado aqui,
 * nao antes; ate o Salvar, a lixeira so tira a linha da tela.
 *
 * Identidade = `fornecedorId` (achado pelo NOME, unico por loja) — nao o id
 * local do vinculo, que pode ser um id de verdade (linha ja existia) ou um
 * uuid do navegador (linha nova). Funciona igual nos dois casos.
 */
async function gravarFornecedoresRascunho(produto, formData) {
  // Campo ausente: a pessoa nao tem o dado (ou a tela nao o mandou). Nao e lista vazia: nao mexe em nada.
  if (formData.get("fornecedoresRascunho") === null) return;
  let lista = [];
  try {
    lista = JSON.parse(String(formData.get("fornecedoresRascunho") ?? "[]"));
  } catch {
    lista = [];
  }
  if (!Array.isArray(lista)) return;

  const validos = [];
  for (const item of lista) {
    const resultado = FornecedorDoProdutoSchema.safeParse(item);
    // Linha recusada e ERRO, nunca descarte (29/10/2026): descartar seguia adiante, apagava do banco o vinculo que a linha
    // representava (o `deleteMany` abaixo) e, sem erro, o Salvar limpava o rascunho do Bling. Com o erro, nada e gravado,
    // o aviso pede para conferir a aba e o rascunho fica.
    if (!resultado.success) {
      const problema = resultado.error.issues[0];
      throw new Error(`Fornecedor "${String(item?.nome ?? "").trim() || "?"}": ${problema?.path?.join(".") || "linha"} ${problema?.message ?? "inválido"}`);
    }
    // O id da linha vem junto: e ele, e nao o fornecedor, que identifica o vinculo (ver abaixo).
    validos.push({ dados: resultado.data, padrao: Boolean(item?.padrao), id: typeof item?.id === "string" ? item.id : null });
  }

  // Nenhum marcado como padrao (a linha marcada caiu na validacao)? O
  // primeiro que sobrou assume, a mesma regra do primeiro fornecedor de um
  // produto em salvarFornecedorDoProduto.
  if (validos.length > 0 && !validos.some((item) => item.padrao)) validos[0].padrao = true;

  // A IDENTIDADE DE CADA LINHA E O ID DELA (desde 23/10/2026, pedido do dono: o mesmo fornecedor pode entrar mais de uma
  // vez, por exemplo dois codigos da Fortek). Id que ja e deste produto atualiza a linha; id do navegador (linha nova)
  // cria. Ate ali a identidade era o fornecedor (upsert no unique produto+fornecedor), e a segunda linha do mesmo
  // fornecedor sobrescrevia a primeira.
  const linhasAtuais = await prisma.produtoFornecedor.findMany({
    where: { produtoId: produto.id },
    select: { id: true, precoFornecedor: true, adicionaisValor: true },
  });
  const existentes = new Set(linhasAtuais.map((linha) => linha.id));

  // Os produtos do Rise usados como adicional (o cabo): so os que existem, e nunca um que ja depende deste produto
  // (A soma B e B soma A cresceria a cada recalculo). A tela so manda o que a busca achou; isto e a defesa do servidor.
  const pedidos = [...new Set(validos.flatMap(({ dados }) =>
    normalizarAdicionais(dados.adicionais ?? [], produto.id).filter((item) => item.produtoId).map((item) => item.produtoId)))];
  const existem = pedidos.length === 0 ? new Map() : new Map(
    (await prisma.produto.findMany({ where: { id: { in: pedidos } }, select: { id: true, sku: true } })).map((item) => [item.id, item.sku]),
  );
  const dependentes = pedidos.length === 0 ? [] : await produtosQueDependem([produto.id]);
  const emCiclo = pedidos.filter((id) => dependentes.includes(id));
  if (emCiclo.length > 0) {
    throw new Error(`O produto ${existem.get(emCiclo[0]) ?? emCiclo[0]} já usa este produto como custo adicional: vincular os dois criaria um ciclo.`);
  }

  const idsMantidos = [];
  let padraoJaUsado = false;
  for (const { dados, padrao, id } of validos) {
    const { nome, precoFornecedor, adicionais, ...vinculo } = dados;
    const fornecedor = await prisma.fornecedor.findFirst({
      where: { nome: { equals: nome, mode: "insensitive" } },
    });
    if (!fornecedor) throw new Error(`Cadastre o fornecedor "${nome}" antes de vinculá-lo ao produto.`);

    // Exatamente um padrao: duas linhas marcadas (nao deveria acontecer pela tela) ficam com a primeira.
    const ehPadrao = padrao && !padraoJaUsado;
    if (ehPadrao) padraoJaUsado = true;
    // O preco do fornecedor: o que a tela mandou; tela antiga (sem o campo) manda so o `precoCusto`, que e o preco do
    // fornecedor quando a linha nao tem adicional. Linha COM adicional e tela antiga: fica o que esta gravado (o
    // `precoCusto` dela seria o total, e somar de novo dobraria o adicional).
    const atual = linhasAtuais.find((linha) => linha.id === id);
    const base = precoFornecedor !== undefined
      ? precoFornecedor
      : (atual?.adicionaisValor != null ? atual.precoFornecedor : vinculo.precoCusto);
    const dadosDaLinha = { ...vinculo, precoFornecedor: base, fornecedorId: fornecedor.id, padrao: ehPadrao };
    if (adicionais !== undefined) {
      const lista = normalizarAdicionais(adicionais, produto.id).filter((item) => !item.produtoId || existem.has(item.produtoId));
      dadosDaLinha.adicionais = lista.length > 0 ? lista : Prisma.DbNull;
      if (lista.length === 0) dadosDaLinha.adicionaisValor = null;
    }
    if (id && existentes.has(id) && !idsMantidos.includes(id)) {
      await prisma.produtoFornecedor.update({ where: { id }, data: dadosDaLinha });
      idsMantidos.push(id);
    } else {
      const criada = await prisma.produtoFornecedor.create({ data: { ...dadosDaLinha, produtoId: produto.id } });
      idsMantidos.push(criada.id);
    }
  }

  // `notIn: []` (lista vazia — todos os fornecedores foram removidos na
  // tela) apaga TODOS os vinculos do produto: e o comportamento certo, a
  // lista enviada e a verdade inteira.
  await prisma.produtoFornecedor.deleteMany({
    where: { produtoId: produto.id, id: { notIn: idsMantidos } },
  });

  // O custo do fornecedor com codigo na lista dele volta a ser o da ultima varredura, COM imposto (23/10/2026): a tela
  // aberta desde antes regravava o valor sem IPI por cima da correcao.
  const { atualizarCustosDoProduto } = await import("@/lib/coleta/banco");
  await atualizarCustosDoProduto(produto.id);
  // O total de cada linha = preco do fornecedor + adicionais com o custo DE HOJE dos produtos vinculados (24/10/2026).
  await recalcularVinculos(await vinculosDoProduto(produto.id));
  await recalcularCusto(produto.id);
  await ajustarQuemUsa(produto.id);
}

/**
 * "Ao alterar o custo do cabo no Rise automaticamente ja ajusta o preco de custo do arduino + cabo" (pedido do dono em
 * 24/10/2026): depois do Salvar deste produto, refaz o custo de quem o usa como adicional, em cadeia. Quem estava em dia
 * com o Bling recebe o custo novo do fornecedor la, como a varredura faz (para nao acender o "!"); falha do Bling nunca
 * desfaz o Salvar, so deixa o "!" no produto.
 */
async function ajustarQuemUsa(produtoId) {
  const dependentes = await produtosQueDependem([produtoId]);
  if (dependentes.length === 0) return;
  const { produtosEmDiaComOBling, enviarCustosAoBling } = await import("@/lib/blingSync/custosDaVarredura");
  const emDia = await produtosEmDiaComOBling(dependentes);
  const mudaram = await recalcularQuemUsa([produtoId]);
  const paraOBling = mudaram.filter((id) => emDia.has(id));
  if (paraOBling.length === 0) return;
  try {
    await enviarCustosAoBling(paraOBling);
  } catch (erro) {
    console.error(`[custo adicional] custo nao enviado ao Bling: ${erro.message}`);
  }
}

export async function listarFornecedores() {
  // Esta lista devolve um array (as paginas do servidor a usam): sem o dado, vazia.
  if (!(await podeAgora("dado.custo", "ver"))) return [];
  return prisma.fornecedor.findMany({
    orderBy: { nome: "asc" },
    select: { id: true, nome: true },
  });
}

/**
 * Saldo E PRECO da ultima coleta do item exato de cada fornecedor vinculado.
 *
 * O preco aqui e so REFERENCIA (22/09/2026, pedido do dono): "Preco de custo"
 * continua sendo o que o operador negociou, digitado a mao — este preco nunca
 * o sobrescreve, so aparece ao lado num icone (ver `Fornecedores.jsx`),
 * para o operador notar quando o valor coletado mudou desde a negociacao.
 */
export async function consultarEstoqueFornecedores(vinculos) {
  const negado = await negarSemAcesso("dado.custo", "ver");
  if (negado) return negado;
  return estoqueDosFornecedores(vinculos);
}

export async function listarConcorrentesCadastrados() {
  // Esta lista devolve um array (as paginas do servidor a usam): sem o dado, vazia.
  if (!(await podeAgora("dado.concorrentes", "ver"))) return [];
  return prisma.concorrente.findMany({
    orderBy: { nome: "asc" },
    select: { id: true, nome: true },
  });
}

export async function consultarSituacaoConcorrentes(ids) {
  const negado = await negarSemAcesso("dado.concorrentes", "ver");
  if (negado) return negado;
  const lista = [...new Set((Array.isArray(ids) ? ids : []).filter((id) => typeof id === "string"))].slice(0, 100);
  if (!lista.length) return { ok: true, itens: {} };
  try {
    const produtos = await prisma.produtoColetado.findMany({
      where: { id: { in: lista } },
      select: { id: true, ausenteDesde: true, quantidade: true, estoqueStatus: true },
    });
    return { ok: true, itens: Object.fromEntries(produtos.map((item) => [item.id, {
      ativo: item.ausenteDesde === null,
      quantidade: item.quantidade,
      estoqueStatus: item.estoqueStatus,
    }])) };
  } catch (erro) {
    return { ok: false, erro: erro.message };
  }
}

/**
 * O produto do Rise para o custo adicional de uma linha de fornecedor (pedido do dono em 24/10/2026: "vincular um codigo
 * do Rise, soma o valor de custo daquele produto"). Pelo codigo exato (sem diferenciar caixa); devolve o custo de HOJE
 * (fornecedor padrao, rascunho do Bling, cadastro) so para a conta da tela: o Salvar le de novo.
 */
export async function custoParaAdicional(codigo, proprioId = null) {
  const negado = (await negarSemAcesso("tela.produtos.cadastro", "editar")) ?? (await negarSemAcesso("dado.custo", "ver"));
  if (negado) return negado;
  const texto = String(codigo ?? "").trim();
  if (!texto) return { ok: false, erro: "Informe o código do produto." };
  const produto = await prisma.produto.findFirst({
    where: { sku: { equals: texto, mode: "insensitive" } },
    select: { id: true, sku: true },
  });
  if (!produto) return { ok: false, erro: `Não há produto com o código ${texto} no Rise.` };
  if (produto.id === proprioId) return { ok: false, erro: "Um produto não pode ser custo adicional dele mesmo." };
  const dado = (await custosDosProdutos([produto.id])).get(produto.id);
  return { ok: true, produtoId: produto.id, sku: dado?.sku ?? produto.sku, nome: dado?.nome ?? "", custo: dado?.custo ?? null };
}

export async function salvarFornecedorDoProduto(produtoId, vinculoId, dados) {
  // Registro de atividades (06/12/2026): quem fez, quando e o que mudou.
  return comAtividade("produto.fornecedor.salvar", descritorDoFornecedor({ produtoId, vinculoId }, "salvar"), () => salvarFornecedorDoProdutoSemRegistro(produtoId, vinculoId, dados));
}

async function salvarFornecedorDoProdutoSemRegistro(produtoId, vinculoId, dados) {
  const negado = (await negarSemAcesso("tela.produtos.cadastro", "editar")) ?? (await negarSemAcesso("dado.custo", "ver"));
  if (negado) return negado;
  const resultado = FornecedorDoProdutoSchema.safeParse(dados);
  if (!resultado.success) {
    return { ok: false, erros: errosPorCampo(resultado) };
  }

  // Este caminho (uma linha por vez, sem o Salvar do produto) nao edita os adicionais: so o preco do fornecedor, e o
  // total e refeito com os adicionais que a linha ja tem (24/10/2026).
  const { nome, precoFornecedor, adicionais: _ignorados, ...dadosDaLinha } = resultado.data;
  const vinculo = { ...dadosDaLinha, precoFornecedor: precoFornecedor ?? dadosDaLinha.precoCusto };

  try {
    const fornecedor = await prisma.fornecedor.findFirst({
      where: { nome: { equals: nome, mode: "insensitive" } },
    });
    if (!fornecedor) return { ok: false, erros: { nome: "Fornecedor não cadastrado. Cadastre-o antes de salvar." }, cadastroNecessario: true };

    if (vinculoId) {
      await prisma.produtoFornecedor.update({
        where: { id: vinculoId },
        data: { ...vinculo, fornecedorId: fornecedor.id },
      });
    } else {
      // O primeiro fornecedor vira padrao sozinho, senao o custo do produto
      // nunca se preencheria.
      const quantos = await prisma.produtoFornecedor.count({ where: { produtoId } });

      await prisma.produtoFornecedor.create({
        data: {
          ...vinculo,
          produtoId,
          fornecedorId: fornecedor.id,
          padrao: quantos === 0,
        },
      });
    }

    await recalcularVinculos(await vinculosDoProduto(produtoId));
    await recalcularCusto(produtoId);
    await ajustarQuemUsa(produtoId);
    revalidatePath(`/produtos/${produtoId}`);
    return { ok: true };
  } catch (erro) {
    if (erro.code === "P2002") {
      return {
        ok: false,
        erros: { nome: `"${nome}" já está vinculado a este produto.` },
      };
    }
    return { ok: false, erro: erro.message };
  }
}

export async function definirFornecedorPadrao(vinculoId) {
  // Registro de atividades (06/12/2026): quem fez, quando e o que mudou.
  return comAtividade("produto.fornecedor.padrao", descritorDoFornecedor({ vinculoId }, "padrao"), () => definirFornecedorPadraoSemRegistro(vinculoId));
}

async function definirFornecedorPadraoSemRegistro(vinculoId) {
  const negado = (await negarSemAcesso("tela.produtos.cadastro", "editar")) ?? (await negarSemAcesso("dado.custo", "ver"));
  if (negado) return negado;
  const alvo = await prisma.produtoFornecedor.findUnique({
    where: { id: vinculoId },
    select: { produtoId: true },
  });
  if (!alvo) return { ok: false, erro: "Fornecedor não encontrado." };

  await prisma.$transaction([
    prisma.produtoFornecedor.updateMany({
      where: { produtoId: alvo.produtoId },
      data: { padrao: false },
    }),
    prisma.produtoFornecedor.update({
      where: { id: vinculoId },
      data: { padrao: true },
    }),
  ]);

  await recalcularCusto(alvo.produtoId);
  await ajustarQuemUsa(alvo.produtoId);
  revalidatePath(`/produtos/${alvo.produtoId}`);
  return { ok: true };
}

export async function removerFornecedorDoProduto(vinculoId) {
  // Registro de atividades (06/12/2026): quem fez, quando e o que mudou.
  return comAtividade("produto.fornecedor.remover", descritorDoFornecedor({ vinculoId }, "remover"), () => removerFornecedorDoProdutoSemRegistro(vinculoId));
}

async function removerFornecedorDoProdutoSemRegistro(vinculoId) {
  const negado = (await negarSemAcesso("tela.produtos.cadastro", "editar")) ?? (await negarSemAcesso("dado.custo", "ver"));
  if (negado) return negado;
  const alvo = await prisma.produtoFornecedor.findUnique({
    where: { id: vinculoId },
    select: { produtoId: true, padrao: true },
  });
  if (!alvo) return { ok: false, erro: "Fornecedor não encontrado." };

  // O padrao so sai sozinho (pedido do dono em 08/11/2026): com outros fornecedores, o dono marca outro antes. Ate ali o
  // mais antigo assumia em silencio, e o custo do produto trocava sem ele escolher.
  const linhas = await prisma.produtoFornecedor.findMany({ where: { produtoId: alvo.produtoId }, select: { id: true, padrao: true } });
  const permitido = podeRemoverFornecedor(linhas, vinculoId);
  if (!permitido.ok) return permitido;

  await prisma.produtoFornecedor.delete({ where: { id: vinculoId } });
  // Sobrou um so: ele vira o padrao.
  await garantirPadraoDoUnico(alvo.produtoId);

  await recalcularCusto(alvo.produtoId);
  await ajustarQuemUsa(alvo.produtoId);
  revalidatePath(`/produtos/${alvo.produtoId}`);
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Concorrentes
// ---------------------------------------------------------------------------

/**
 * Vindo da lupa (`produtoColetadoId` preenchido) OU digitado a mao (os campos
 * `*Manual`) — pedido do dono em 18/09/2026. So um dos dois; `refine` exige
 * pelo menos o concorrente digitado quando nao ha produto coletado por tras.
 * O preco do que vem da lupa NAO passa por aqui: a tela le sempre o preco de
 * HOJE em ProdutoColetado, para acompanhar a proxima varredura.
 */
const ConcorrenteSchema = z
  .object({
    produtoColetadoId: opcional(z.string().trim()),
    fonteManual: opcional(z.string().trim()),
    nomeManual: opcional(z.string().trim()),
    codigoManual: opcional(z.string().trim()),
    precoManual: decimal(),
    linkManual: opcional(
      z.string().trim().refine(ehUrlSegura, "Informe um endereço http ou https."),
    ),
  })
  .refine((dados) => Boolean(dados.produtoColetadoId || dados.fonteManual), {
    message: "Informe o concorrente.",
    path: ["fonteManual"],
  });

export async function salvarConcorrenteDoProduto(produtoId, vinculoId, dados) {
  // Registro de atividades (06/12/2026): quem fez, quando e o que mudou.
  return comAtividade("produto.concorrente.salvar", descritorDoConcorrente({ produtoId, vinculoId }, "salvar"), () => salvarConcorrenteDoProdutoSemRegistro(produtoId, vinculoId, dados));
}

async function salvarConcorrenteDoProdutoSemRegistro(produtoId, vinculoId, dados) {
  const negado = (await negarSemAcesso("tela.produtos.cadastro", "editar")) ?? (await negarSemAcesso("dado.concorrentes", "ver"));
  if (negado) return negado;
  const resultado = ConcorrenteSchema.safeParse(dados);
  if (!resultado.success) {
    return { ok: false, erros: errosPorCampo(resultado) };
  }

  try {
    const coletado = resultado.data.produtoColetadoId
      ? await prisma.produtoColetado.findUnique({
          where: { id: resultado.data.produtoColetadoId },
          select: { fonte: { select: { nome: true } } },
        })
      : null;
    if (resultado.data.produtoColetadoId && !coletado) {
      return { ok: false, erro: "Produto coletado não encontrado." };
    }
    const nomeConcorrente = coletado?.fonte.nome ?? resultado.data.fonteManual;
    const cadastro = await prisma.concorrente.findFirst({
      where: { nome: { equals: nomeConcorrente, mode: "insensitive" } },
      select: { id: true },
    });
    if (!cadastro) return {
      ok: false,
      erros: { fonteManual: `Cadastre o concorrente "${nomeConcorrente}" antes de salvar.` },
      cadastroNecessario: true,
      nomeConcorrente,
    };
    if (vinculoId) {
      await prisma.produtoConcorrente.update({
        where: { id: vinculoId },
        data: resultado.data,
      });
    } else {
      await prisma.produtoConcorrente.create({
        data: { ...resultado.data, produtoId },
      });
    }

    revalidatePath(`/produtos/${produtoId}`);
    return { ok: true };
  } catch (erro) {
    // Unico caso pratico: o mesmo produto coletado marcado duas vezes.
    if (erro.code === "P2002") {
      return { ok: false, erro: "Este concorrente já está na lista." };
    }
    return { ok: false, erro: erro.message };
  }
}

export async function removerConcorrenteDoProduto(vinculoId) {
  // Registro de atividades (06/12/2026): quem fez, quando e o que mudou.
  return comAtividade("produto.concorrente.remover", descritorDoConcorrente({ vinculoId }, "remover"), () => removerConcorrenteDoProdutoSemRegistro(vinculoId));
}

async function removerConcorrenteDoProdutoSemRegistro(vinculoId) {
  const negado = (await negarSemAcesso("tela.produtos.cadastro", "editar")) ?? (await negarSemAcesso("dado.concorrentes", "ver"));
  if (negado) return negado;
  const alvo = await prisma.produtoConcorrente.findUnique({
    where: { id: vinculoId },
    select: { produtoId: true },
  });
  if (!alvo) return { ok: false, erro: "Concorrente não encontrado." };

  await prisma.produtoConcorrente.delete({ where: { id: vinculoId } });

  revalidatePath(`/produtos/${alvo.produtoId}`);
  return { ok: true };
}

/**
 * Reconcilia os concorrentes do produto com a lista inteira que veio da aba
 * (`Concorrentes.jsx`, sempre em modo rascunho desde 22/09/2026 — mesmo
 * pedido do dono que mudou Fornecedores: a tela so grava no Salvar do
 * produto). Soma, atualiza e REMOVE quem saiu da lista.
 *
 * Identidade: vindo da lupa (`produtoColetadoId`), o unique(produtoId,
 * produtoColetadoId) resolve upsert sozinho — duas linhas do mesmo
 * concorrente com produtos diferentes continuam legitimas, cada uma com o
 * proprio produtoColetadoId. Digitado a mao, NAO HA chave de negocio (o
 * mesmo concorrente pode ter duas linhas de produtos diferentes tambem) —
 * a identidade e o proprio id do vinculo, e so serve quando ele ja e um id
 * de verdade (a tela semeia o rascunho com os vinculos existentes; linha
 * nova ganha um uuid do navegador, que nunca bate com um id do banco).
 */
async function gravarConcorrentesRascunho(produto, formData) {
  // Campo ausente: a pessoa nao tem o dado (ou a tela nao o mandou). Nao e lista vazia: nao mexe em nada.
  if (formData.get("concorrentesRascunho") === null) return;
  let lista = [];
  try {
    lista = JSON.parse(String(formData.get("concorrentesRascunho") ?? "[]"));
  } catch {
    lista = [];
  }
  if (!Array.isArray(lista)) return;

  const existentes = await prisma.produtoConcorrente.findMany({
    where: { produtoId: produto.id },
    select: { id: true },
  });
  const idsExistentes = new Set(existentes.map((item) => item.id));

  const idsMantidos = [];
  for (const item of lista) {
    const resultado = ConcorrenteSchema.safeParse(item);
    if (!resultado.success) continue;
    const dados = resultado.data;

    if (dados.produtoColetadoId) {
      const gravado = await prisma.produtoConcorrente.upsert({
        where: {
          produtoId_produtoColetadoId: { produtoId: produto.id, produtoColetadoId: dados.produtoColetadoId },
        },
        update: dados,
        create: { ...dados, produtoId: produto.id },
      });
      idsMantidos.push(gravado.id);
      continue;
    }

    if (typeof item?.id === "string" && idsExistentes.has(item.id)) {
      const gravado = await prisma.produtoConcorrente.update({ where: { id: item.id }, data: dados });
      idsMantidos.push(gravado.id);
      continue;
    }

    try {
      const gravado = await prisma.produtoConcorrente.create({
        data: { ...dados, produtoId: produto.id },
      });
      idsMantidos.push(gravado.id);
    } catch (erro) {
      if (erro.code !== "P2002") throw erro;
    }
  }

  // A lista enviada e a verdade inteira: quem sumiu dela (lixeira na tela,
  // ainda nao gravada ate agora) e removido aqui.
  await prisma.produtoConcorrente.deleteMany({
    where: { produtoId: produto.id, id: { notIn: idsMantidos } },
  });
}

/**
 * A busca do "Adicionar outro item" da aba Composicao. Do navegador vem so o texto e os ids a excluir;
 * quem decide o que pode ser peca e `pecasParaKit` (simples, Conferido e vinculado ao Bling).
 */
export async function buscarPecasParaKit(termo, excluir = []) {
  const negado = await negarSemAcesso("tela.produtos.cadastro", "editar");
  if (negado) return negado;
  try {
    const { itens, barrados } = await pecasParaKit(termo, excluir);
    return { ok: true, itens: await semCustoDasPecas(itens), barrados };
  } catch (erro) {
    console.error("[composicao] busca de pecas", erro);
    return { ok: false, erro: "Não foi possível buscar os produtos. Tente de novo." };
  }
}

/** Busca de pecas proprias (26/10/2026): produto simples por codigo ou nome, com custo, foto e estoque. */
export async function buscarPecasPropriasAcao(termo, excluir = []) {
  const negado = (await negarSemAcesso("tela.produtos.cadastro", "editar")) ?? (await negarSemAcesso("dado.custo", "ver"));
  if (negado) return negado;
  try {
    return { ok: true, itens: await buscarPecasProprias(termo, excluir) };
  } catch (erro) {
    console.error("[producao] busca de pecas", erro);
    return { ok: false, erro: "Não foi possível buscar os produtos. Tente de novo." };
  }
}

/**
 * Foto de um item manual da lista personalizada (pedido do dono em 27/10/2026). Grava na hora em
 * dados/pecas-manuais/ e devolve o nome; a linha so passa a cita-la no Salvar do produto.
 */
export async function enviarFotoDaPecaManualAcao(formData) {
  const negado = (await negarSemAcesso("tela.produtos.cadastro", "editar")) ?? (await negarSemAcesso("dado.custo", "ver"));
  if (negado) return negado;
  try {
    return await salvarFotoManual(formData?.get?.("foto"));
  } catch (erro) {
    console.error("[producao] foto do item manual", erro);
    return { ok: false, erro: "Não foi possível guardar a foto. Tente de novo." };
  }
}

/**
 * O produto de origem do clone como peca do kit (pedido do dono em 10/10/2026). Do navegador vem so o id; quem
 * decide se ele pode ser peca e `pecaDeOrigemParaKit` (simples, Conferido e vinculado ao Bling).
 */
export async function pecaDeOrigemDoKit(id) {
  const negado = await negarSemAcesso("tela.produtos.cadastro", "editar");
  if (negado) return negado;
  try {
    const resultado = await pecaDeOrigemParaKit(String(id ?? ""));
    return resultado.ok ? { ...resultado, peca: (await semCustoDasPecas([resultado.peca]))[0] } : resultado;
  } catch (erro) {
    console.error("[composicao] peca de origem", erro);
    return { ok: false, sku: null, faltas: ["não foi possível ler o produto de origem"] };
  }
}

/** Documentos e certificados das pecas, para a aba Documentos tecnicos do kit (so leitura). */
export async function documentosDasPecasDoKit(ids) {
  const negado = await negarSemAcesso("tela.produtos.cadastro", "ver");
  if (negado) return negado;
  try {
    return { ok: true, pecas: await documentosDasPecas(Array.isArray(ids) ? ids : []) };
  } catch (erro) {
    console.error("[composicao] documentos das pecas", erro);
    return { ok: false, erro: "Não foi possível ler os documentos das peças." };
  }
}

/** A descricao do cadastro de cada peca, para a janela "Criar descricao" do kit. */
export async function descricoesDasPecasDoKit(ids) {
  const negado = await negarSemIA();
  if (negado) return negado;
  try {
    return { ok: true, pecas: await descricoesDasPecas(Array.isArray(ids) ? ids : []) };
  } catch (erro) {
    console.error("[composicao] descricoes das pecas", erro);
    return { ok: false, erro: "Não foi possível ler as descrições das peças." };
  }
}

/**
 * "Anexar a este produto" na aba Documentos tecnicos do kit (pedido do dono em 10/10/2026): o documento ou o
 * certificado de uma PECA e copiado para o lote do kit e entra como "a salvar"; so o Salvar o grava no kit. Do
 * navegador vem so o lote e o id do arquivo; o arquivo sai do banco e do disco. So documentos do Rise: os de
 * fornecedor e concorrente o dono baixa e confere antes.
 */
export async function anexarDocumentoDaPeca(lote, arquivoId) {
  const negado = await negarSemAcesso("tela.produtos.cadastro", "editar");
  if (negado) return negado;
  try {
    const registro = await prisma.produtoArquivo.findUnique({
      where: { id: String(arquivoId ?? "") },
      select: { tipo: true, arquivo: true, nomeOriginal: true, produto: { select: { sku: true } } },
    });
    if (!registro || !["DOCUMENTO", "CERTIFICADO"].includes(registro.tipo)) {
      return { ok: false, erro: "Documento não encontrado." };
    }
    const nome = await copiarParaTemporario(lote, registro.produto.sku, registro.tipo, registro.arquivo);
    if (!nome) return { ok: false, erro: "O arquivo desta peça não foi achado no disco." };
    return { ok: true, arquivo: { tipo: registro.tipo, nome, nomeOriginal: registro.nomeOriginal ?? nome } };
  } catch (erro) {
    return { ok: false, erro: erro.message };
  }
}

/**
 * O EAN do produto e de verdade e e deste produto? (pedido do dono em 21/10/2026, opcao 1). So leitura: confere o formato,
 * o digito verificador e o catalogo do Mercado Livre. `{ ok, aviso }`; sem conseguir falar com o ML, `aviso: null`.
 */
export async function conferirEanNoMercadoLivre(ean, sku, titulo) {
  const negado = await negarSemAcesso("tela.produtos.cadastro", "editar");
  if (negado) return negado;
  const resultado = await conferirEanNoML(clienteML(), {
    ean: String(ean ?? "").slice(0, 40),
    sku: String(sku ?? "").slice(0, 60),
    titulo: String(titulo ?? "").slice(0, 300),
  });
  return { ok: true, ...resultado };
}
