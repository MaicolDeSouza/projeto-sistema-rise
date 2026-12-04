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

const LEITURAS_AO_MESMO_TEMPO = 4;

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

/**
 * Abre uma campanha: cada candidato com o preco que o ML sugere (ou a faixa), o custo e as leituras de taxa e frete para a
 * janela contar o lucro. Falha num anuncio vira o `erro` dele (a caixa fica desabilitada com o motivo) e os outros seguem.
 */
export async function lerParaCampanha(campanhaId, { ml = null, agora = new Date() } = {}) {
  const campanha = await prisma.campanhaML.findUnique({ where: { id: String(campanhaId ?? "") } });
  if (!campanha) return { ok: false, erro: "Não encontrei esta campanha." };
  if (!aberta(campanha, agora)) return { ok: false, erro: "Esta campanha já foi encerrada." };

  const candidatos = Array.isArray(campanha.candidatos) ? campanha.candidatos : [];
  const anuncios = await prisma.anuncio.findMany({
    where: { id: { in: candidatos.map((c) => String(c?.anuncioId ?? "")) } },
    select: { id: true, status: true, titulo: true, idExterno: true, dados: true, produto: { select: { id: true, sku: true, tituloBase: true, conferido: true, servico: true, insumo: true } } },
  });
  const porId = new Map(anuncios.map((a) => [a.id, a]));
  const abertas = await prisma.promocao.findMany({
    where: { anuncioId: { in: anuncios.map((a) => a.id) }, situacao: { in: SITUACOES_ABERTAS } },
    select: { anuncioId: true, origem: true, campanhaId: true },
  });
  const cliente = ml ?? clienteML();

  const lista = await emLotes(candidatos, async (candidato) => {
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
      custo: null,
      amostras: null,
      erro: aberta ? (aberta.campanhaId === campanha.id ? "Já está nesta campanha." : "Já tem uma promoção aberta.") : null,
    };
    if (base.erro) return base;
    if (!base.preco) return { ...base, erro: "Não sei o preço atual do anúncio." };
    try {
      const carregado = await carregarAnuncioML(anuncio.id);
      if (!carregado?.ok) return { ...base, erro: "Não consegui abrir este anúncio." };
      const custo = custoDoAnuncioML(carregado);
      if (!(custo > 0)) return { ...base, erro: "Sem custo para conferir o piso." };
      return { ...base, custo, amostras: await lerAmostrasDoAnuncioML(cliente, carregado.rascunho, base.preco) };
    } catch (erro) {
      return { ...base, erro: `Não consegui ler as taxas do Mercado Livre: ${erro?.message ?? erro}` };
    }
  });

  const itens = lista.filter(Boolean);
  // A unidade primeiro, depois os kits do menor para o maior, agrupados pelo produto.
  itens.sort((a, b) => a.sku.localeCompare(b.sku) || (a.unidades ?? 999) - (b.unidades ?? 999) || String(a.codigo).localeCompare(String(b.codigo)));
  return {
    ok: true,
    campanha: { id: campanha.id, nome: campanha.nome, tipo: campanha.tipo, inicio: comoData(campanha.inicio), fim: comoData(campanha.fim) },
    imposto: IMPOSTO_PADRAO,
    anuncios: itens,
  };
}
