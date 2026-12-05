import { prisma } from "@/lib/db";
import { custoDoProduto } from "@/lib/canaisDeVenda/custo";
import { carregarAnuncioML } from "@/lib/canaisDeVenda/ml/banco";
import { clienteML } from "@/lib/canaisDeVenda/ml/cliente";
import { unidadesDoAnuncio } from "@/lib/canaisDeVenda/ml/kitsNaDescricao";
import { IMPOSTO_PADRAO } from "@/lib/margem";
import { lerTaxas } from "@/lib/pedidos/taxas";
import { SITUACOES_ABERTAS } from "@/lib/promocoes/banco";
import { custoDoAnuncioML, lerAmostrasDoAnuncioML, SITUACOES_VIVAS } from "@/lib/promocoes/ml";

/**
 * Cada convite ganha o que a campanha gravada (`CampanhaML`, do worker) diz dele: o periodo, o preco do candidato e se da
 * para entrar por aqui (pedido do dono em 04/12/2026: entrar na campanha pela janela, sem ir ao painel do ML). O "Entrar"
 * chama o `entrarNaCampanha`, que so aceita anuncio que esta nos candidatos da campanha gravada; por isso a janela confere
 * o mesmo antes, e o convite que o worker ainda nao gravou (ou ja encerrou) vem com o motivo no lugar do botao.
 */
export async function juntarCampanhasAosConvites(anuncios, agora = new Date()) {
  const ids = [...new Set(anuncios.flatMap((a) => a.convites.map((c) => c.id).filter(Boolean)))];
  const campanhas = ids.length ? await prisma.campanhaML.findMany({ where: { id: { in: ids.map(String) } }, select: { id: true, inicio: true, fim: true, situacao: true, candidatos: true } }) : [];
  const porId = new Map(campanhas.map((c) => [c.id, c]));
  for (const anuncio of anuncios) {
    anuncio.convites = anuncio.convites.map((convite) => {
      const campanha = convite.id ? porId.get(String(convite.id)) : null;
      if (!campanha) return { ...convite, inicio: null, fim: null, motivo: "Campanha ainda não lida pelo Rise: entre pelo painel do ML." };
      const viva = SITUACOES_VIVAS.includes(campanha.situacao) && (!campanha.fim || campanha.fim.getTime() > agora.getTime());
      const candidato = (Array.isArray(campanha.candidatos) ? campanha.candidatos : []).find((c) => c?.anuncioId === anuncio.id);
      const precos = candidato
        ? { precoSugerido: candidato.precoSugerido ?? convite.precoSugerido, precoMinimo: candidato.precoMinimo ?? null, precoMaximo: candidato.precoMaximo ?? null, mlBancaPercentual: candidato.meli_percentage ?? convite.mlBancaPercentual }
        : {};
      return {
        ...convite,
        ...precos,
        inicio: campanha.inicio?.toISOString() ?? null,
        fim: campanha.fim?.toISOString() ?? null,
        motivo: !viva ? "Esta campanha já foi encerrada." : !candidato ? "O ML não lista este anúncio como candidato da campanha." : null,
      };
    });
  }
}

/**
 * O que a janela "Promocao" da Central precisa para contar o lucro e o piso NA TELA (spec 2026-12-04, secao 6): so dado,
 * nada de funcao, porque atravessa do servidor para o navegador. As contas sao as de `regras.js` (as mesmas do
 * `criarPromocao`, que confere de novo no servidor). Sem conferencia de acesso: quem chama (a acao) confere.
 *
 * O ML e lido aqui (as taxas e o frete do anuncio em poucos precos, `lerAmostrasDoAnuncioML`), uma vez por abertura.
 * Falha num anuncio vira o `erro` dele e os outros seguem.
 */
export async function lerParaPromocao(produtoId, { ml = null, taxasLI } = {}) {
  const produto = await prisma.produto.findUnique({
    where: { id: String(produtoId ?? "") },
    select: {
      id: true, sku: true, tituloBase: true, tipo: true, conferido: true, servico: true, insumo: true, blingId: true, precoVenda: true,
      custo: true, pecasProprias: true, fornecedorRascunho: true, fornecedores: { select: { padrao: true, precoCusto: true } },
      anuncios: { select: { id: true, canal: true, status: true, idExterno: true, titulo: true, dados: true } },
      promocoes: { where: { situacao: { in: SITUACOES_ABERTAS } }, select: { grupo: true, anuncioId: true, situacao: true, origem: true } },
    },
  });
  if (!produto) return { ok: false, erro: "Não encontrei o produto." };
  if (!produto.conferido) return { ok: false, erro: "Só produto Conferido entra em promoção." };
  if (produto.servico || produto.insumo) return { ok: false, erro: "Serviço e Insumo não entram em promoção." };

  const custo = custoDoProduto({ fornecedores: produto.fornecedores, fornecedorRascunho: produto.fornecedorRascunho, custo: produto.custo, pecasProprias: produto.pecasProprias }).valor;
  const noBling = Boolean(produto.blingId);
  const naLI = produto.anuncios.some((a) => a.canal === "LOJA_INTEGRADA" && a.idExterno);
  const lojaAberta = produto.promocoes.some((p) => p.grupo === "LOJA_BALCAO");
  // O motivo de a aba nao aplicar: vai no `title` do Aplicar.
  const motivoLoja =
    produto.tipo === "COMPOSICAO"
      ? "Kit ainda não entra na promoção da Loja e balcão."
      : !noBling && !naLI
        ? "Nem a Loja Integrada nem o Bling têm este produto."
        : lojaAberta
          ? "Este produto já tem uma promoção da Loja e balcão aberta."
          : null;

  const publicados = produto.anuncios.filter((a) => a.canal === "MERCADO_LIVRE" && a.status === "PUBLICADO" && a.idExterno);
  const cliente = publicados.length ? (ml ?? clienteML()) : null;
  const anuncios = await Promise.all(
    publicados.map(async (anuncio) => {
      const preco = Number(anuncio.dados?.preco);
      const aberta = produto.promocoes.find((p) => p.grupo === "ML" && p.anuncioId === anuncio.id);
      const base = {
        id: anuncio.id,
        mlb: anuncio.idExterno,
        titulo: anuncio.titulo ?? anuncio.dados?.titulo ?? anuncio.idExterno,
        codigo: anuncio.dados?.composicao?.codigo ?? produto.sku,
        // Nulo no kit misto (nao e N do mesmo produto): a tela mostra so "Kit".
        unidades: unidadesDoAnuncio({ produtoId: produto.id, composicao: anuncio.dados?.composicao }),
        preco: Number.isFinite(preco) && preco > 0 ? preco : null,
        convites: (Array.isArray(anuncio.dados?.promocoes?.convites) ? anuncio.dados.promocoes.convites : []).map((c) => ({
          id: c.id ?? null,
          tipo: c.tipo ?? null,
          nome: c.nome ?? c.tipo ?? "Convite",
          precoSugerido: c.precoSugerido ?? null,
          precoMinimo: c.precoMinimo ?? null,
          precoMaximo: c.precoMaximo ?? null,
          mlBancaPercentual: c.meli_percentage ?? null,
        })),
        custo: null,
        amostras: null,
        erro: aberta ? (aberta.origem === "ML_PAINEL" ? "Já tem promoção criada no painel do Mercado Livre." : "Já tem uma promoção aberta.") : null,
      };
      if (base.erro) return base;
      if (!base.preco) return { ...base, erro: "Não sei o preço atual do anúncio." };
      try {
        const carregado = await carregarAnuncioML(anuncio.id);
        if (!carregado?.ok) return { ...base, erro: "Não consegui abrir este anúncio." };
        const custoDoAnuncio = custoDoAnuncioML(carregado);
        if (!(custoDoAnuncio > 0)) return { ...base, erro: "Sem custo para conferir o piso." };
        const amostras = await lerAmostrasDoAnuncioML(cliente, carregado.rascunho, base.preco);
        return { ...base, custo: custoDoAnuncio, amostras };
      } catch (erro) {
        return { ...base, erro: `Não consegui ler as taxas do Mercado Livre: ${erro?.message ?? erro}` };
      }
    }),
  );
  await juntarCampanhasAosConvites(anuncios);
  // A unidade primeiro, depois os kits do menor para o maior: e a ordem em que o dono pensa o desconto.
  anuncios.sort((a, b) => (a.unidades ?? 999) - (b.unidades ?? 999) || String(a.codigo).localeCompare(String(b.codigo)));

  return {
    ok: true,
    produto: { id: produto.id, sku: produto.sku, nome: produto.tituloBase, kit: produto.tipo === "COMPOSICAO" },
    imposto: IMPOSTO_PADRAO,
    loja: {
      precoTabela: produto.precoVenda === null ? null : Number(produto.precoVenda),
      custo,
      noBling,
      naLI,
      taxasLI: naLI ? (taxasLI === undefined ? await lerTaxas("LOJA_INTEGRADA") : taxasLI) : null,
      motivo: motivoLoja,
    },
    ml: { anuncios },
  };
}
