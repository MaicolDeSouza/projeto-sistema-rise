import { prisma } from "@/lib/db";
import { carregarAnuncioML } from "@/lib/canaisDeVenda/ml/banco";
import { clienteML } from "@/lib/canaisDeVenda/ml/cliente";
import { unidadesDoAnuncio } from "@/lib/canaisDeVenda/ml/kitsNaDescricao";
import { IMPOSTO_PADRAO } from "@/lib/margem";
import { SITUACOES_ABERTAS } from "@/lib/promocoes/banco";
import { custoDoAnuncioML, lerAmostrasDoAnuncioML, SITUACOES_VIVAS } from "@/lib/promocoes/ml";

/**
 * A aba "Campanhas do ML" da Central (spec 2026-12-04, secao 6): a lista dos convites que o worker guardou em `CampanhaML` e,
 * ao abrir um, os anuncios candidatos com o que a janela precisa para contar o lucro (so dado, como `janela.js`). Sem
 * conferencia de acesso: quem chama (a pagina e a acao) confere. A lista nao fala com o ML; so a janela le taxas e frete.
 */

export const COLUNAS_DAS_CAMPANHAS = ["nome", "tipo", "periodo", "candidatos"];

const LEITURAS_AO_MESMO_TEMPO = 5;

const comoData = (valor) => (valor ? new Date(valor) : null);

/** Convite que ainda vale: situacao viva e fim no futuro. */
function aberta(campanha, agora) {
  return SITUACOES_VIVAS.includes(campanha.situacao) && (!campanha.fim || campanha.fim.getTime() > agora.getTime());
}

/**
 * As campanhas abertas, ordenadas e paginadas em memoria (sao poucas: uma conta tem dezenas de convites no maximo).
 * Sem candidato do Rise a campanha nao interessa e nao aparece.
 */
export async function listarCampanhas({ ordenar = null, direcao = "asc", pagina = 1, por = 100, agora = new Date() } = {}) {
  const todas = await prisma.campanhaML.findMany();
  const linhas = todas
    .filter((c) => aberta(c, agora))
    .map((c) => ({
      id: c.id,
      nome: c.nome,
      tipo: c.tipo,
      inicio: comoData(c.inicio),
      fim: comoData(c.fim),
      candidatos: Array.isArray(c.candidatos) ? c.candidatos.length : 0,
      lidoEm: c.lidoEm,
    }))
    .filter((c) => c.candidatos > 0);

  const chave = { nome: (c) => c.nome.toLowerCase(), tipo: (c) => c.tipo, periodo: (c) => c.fim?.getTime() ?? Infinity, candidatos: (c) => c.candidatos };
  const campo = COLUNAS_DAS_CAMPANHAS.includes(ordenar) ? ordenar : "periodo";
  const sinal = ordenar && direcao === "desc" ? -1 : 1;
  linhas.sort((a, b) => {
    const x = chave[campo](a);
    const y = chave[campo](b);
    return (x < y ? -1 : x > y ? 1 : 0) * sinal || a.nome.localeCompare(b.nome);
  });

  const tamanho = Math.max(1, Number(por) || 100);
  const totalPaginas = Math.max(1, Math.ceil(linhas.length / tamanho));
  const atual = Math.min(Math.max(1, Number.parseInt(pagina, 10) || 1), totalPaginas);
  return { linhas: linhas.slice((atual - 1) * tamanho, atual * tamanho), total: linhas.length, pagina: atual, totalPaginas, por: tamanho };
}

async function emLotes(itens, fazer) {
  const saida = [];
  for (let i = 0; i < itens.length; i += LEITURAS_AO_MESMO_TEMPO) {
    saida.push(...(await Promise.all(itens.slice(i, i + LEITURAS_AO_MESMO_TEMPO).map(fazer))));
  }
  return saida;
}

/** O menor preco que o anuncio pode ter na campanha: o minimo da faixa (DEAL) ou o sugerido. As taxas so sao lidas dele para cima. */
const menorPrecoNaCampanha = (candidato) => candidato?.precoMinimo ?? candidato?.precoSugerido ?? null;

/** A campanha aberta com os seus anuncios do Rise (do banco, sem o ML). */
async function lerCampanhaEAnuncios(campanhaId, agora) {
  const campanha = await prisma.campanhaML.findUnique({ where: { id: String(campanhaId ?? "") } });
  if (!campanha) return { erro: "Não encontrei esta campanha." };
  if (!aberta(campanha, agora)) return { erro: "Esta campanha já foi encerrada." };
  const candidatos = Array.isArray(campanha.candidatos) ? campanha.candidatos : [];
  const anuncios = await prisma.anuncio.findMany({
    where: { id: { in: candidatos.map((c) => String(c?.anuncioId ?? "")) } },
    select: { id: true, status: true, titulo: true, idExterno: true, dados: true, produto: { select: { id: true, sku: true, tituloBase: true, conferido: true, servico: true, insumo: true } } },
  });
  return { campanha, candidatos, porId: new Map(anuncios.map((a) => [a.id, a])) };
}

/**
 * Abre uma campanha: cada candidato com o preco que o ML sugere (ou a faixa), SEM as taxas. Antes lia o custo e as taxas de
 * todos ao abrir, e a 12.12 (198 anuncios, ~14 leituras do ML cada) levava uns 6 minutos (pedido do dono em 04/12/2026,
 * Opcao 1: a lista na hora, 10 por pagina, e as taxas so dos anuncios da pagina, pelo `lerTaxasDaCampanha`). O anuncio que
 * nao pode entrar ja vem com o `erro` (a caixa fica desabilitada com o motivo).
 */
export async function lerParaCampanha(campanhaId, { agora = new Date() } = {}) {
  const lido = await lerCampanhaEAnuncios(campanhaId, agora);
  if (lido.erro) return { ok: false, erro: lido.erro };
  const { campanha, candidatos, porId } = lido;
  const abertas = await prisma.promocao.findMany({
    where: { anuncioId: { in: [...porId.keys()] }, situacao: { in: SITUACOES_ABERTAS } },
    select: { anuncioId: true, origem: true, campanhaId: true },
  });

  const itens = candidatos
    .map((candidato) => {
      const anuncio = porId.get(String(candidato?.anuncioId ?? ""));
      if (!anuncio || anuncio.status !== "PUBLICADO" || !anuncio.idExterno || !anuncio.produto.conferido || anuncio.produto.servico || anuncio.produto.insumo) return null;
      const preco = Number(anuncio.dados?.preco);
      const aberta = abertas.find((p) => p.anuncioId === anuncio.id);
      const base = {
        anuncioId: anuncio.id,
        mlb: anuncio.idExterno,
        titulo: anuncio.titulo ?? anuncio.dados?.titulo ?? anuncio.idExterno,
        sku: anuncio.produto.sku,
        codigo: anuncio.dados?.composicao?.codigo ?? anuncio.produto.sku,
        unidades: unidadesDoAnuncio({ produtoId: anuncio.produto.id, composicao: anuncio.dados?.composicao }),
        preco: Number.isFinite(preco) && preco > 0 ? preco : null,
        // O que o ML sugere; sem sugestao (DEAL), a faixa: a janela parte do maximo (o menor desconto).
        precoSugerido: candidato.precoSugerido ?? null,
        precoMinimo: candidato.precoMinimo ?? null,
        precoMaximo: candidato.precoMaximo ?? null,
        mlBancaPercentual: candidato.meli_percentage ?? 0,
        erro: aberta ? (aberta.campanhaId === campanha.id ? "Já está nesta campanha." : "Já tem uma promoção aberta.") : null,
      };
      if (!base.erro && !base.preco) base.erro = "Não sei o preço atual do anúncio.";
      return base;
    })
    .filter(Boolean);
  // A unidade primeiro, depois os kits do menor para o maior, agrupados pelo produto.
  itens.sort((a, b) => a.sku.localeCompare(b.sku) || (a.unidades ?? 999) - (b.unidades ?? 999) || String(a.codigo).localeCompare(String(b.codigo)));
  return {
    ok: true,
    campanha: { id: campanha.id, nome: campanha.nome, tipo: campanha.tipo, inicio: comoData(campanha.inicio), fim: comoData(campanha.fim) },
    imposto: IMPOSTO_PADRAO,
    anuncios: itens,
  };
}

/// Quantos anuncios a janela pede de uma vez (uma pagina dela).
export const TAXAS_POR_PEDIDO = 10;

/**
 * O custo e as leituras de taxa e frete de alguns anuncios da campanha (os da pagina aberta na janela), para ela contar o
 * lucro. So os candidatos desta campanha; os precos lidos vao do menor preco possivel nela (`menorPrecoNaCampanha`) ao atual.
 * Falha num anuncio vira o `erro` dele e os outros seguem.
 *
 * @returns {Promise<{ ok: true, taxas: Record<string, { custo?: number, amostras?: object[], erro?: string }> } | { ok: false, erro: string }>}
 */
export async function lerTaxasDaCampanha(campanhaId, anuncioIds, { ml = null, agora = new Date() } = {}) {
  const lido = await lerCampanhaEAnuncios(campanhaId, agora);
  if (lido.erro) return { ok: false, erro: lido.erro };
  const pedidos = [...new Set((Array.isArray(anuncioIds) ? anuncioIds : []).map(String))].slice(0, TAXAS_POR_PEDIDO);
  const cliente = ml ?? clienteML();
  const taxas = {};
  await emLotes(pedidos, async (id) => {
    const candidato = lido.candidatos.find((c) => String(c?.anuncioId ?? "") === id);
    const anuncio = lido.porId.get(id);
    if (!candidato || !anuncio) return (taxas[id] = { erro: "Este anúncio não está nesta campanha." });
    const preco = Number(anuncio.dados?.preco);
    if (!(preco > 0)) return (taxas[id] = { erro: "Não sei o preço atual do anúncio." });
    try {
      const carregado = await carregarAnuncioML(anuncio.id);
      if (!carregado?.ok) return (taxas[id] = { erro: "Não consegui abrir este anúncio." });
      const custo = custoDoAnuncioML(carregado);
      if (!(custo > 0)) return (taxas[id] = { erro: "Sem custo para conferir o piso." });
      taxas[id] = { custo, amostras: await lerAmostrasDoAnuncioML(cliente, carregado.rascunho, preco, { desde: menorPrecoNaCampanha(candidato) }) };
    } catch (erro) {
      taxas[id] = { erro: `Não consegui ler as taxas do Mercado Livre: ${erro?.message ?? erro}` };
    }
  });
  return { ok: true, taxas };
}
