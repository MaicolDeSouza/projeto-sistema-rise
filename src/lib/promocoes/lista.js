import { urlDe } from "@/lib/arquivos";
import { prisma } from "@/lib/db";
import { lugaresComPrecoDaPromocao } from "@/lib/promocoes/falha";
import { DIAS_PARADO } from "@/lib/promocoes/regras";

/**
 * A lista da Central de promocoes, aba Produtos (spec 2026-12-04-central-de-promocoes, secao 6). Sem conferencia de
 * acesso: quem chama (a pagina) confere.
 *
 * Filtro, ordem e contagem sao feitos NO BANCO antes de paginar: sao ~1.300 conferidos e a ordem padrao ("Parado (R$)")
 * depende do custo, que mora em tres lugares. O custo segue a MESMA ordem do `custoDoProduto` (peca propria = so o do
 * cadastro; senao fornecedor padrao, rascunho do Bling, cadastro), e o "parado" a mesma regra do `ehParado`.
 */

export const COLUNAS_DA_CENTRAL = ["produto", "ultimaVenda", "estoque", "parado"];
export const POR_PAGINA_DA_CENTRAL = 100;

const ABERTAS = ["AGENDADA", "APLICANDO", "ATIVA", "DEVOLVENDO"];
const DIA_MS = 86400000;
/// FALHOU sem preco da promocao em lugar nenhum (falhou ao aplicar) aparece por uma semana; com preco preso, ate resolver.
const FALHA_VISIVEL_MS = 7 * DIA_MS;

const ORDEM = {
  produto: `c."sku"`,
  estoque: `c."estoque"`,
  parado: `c."dinheiroParado"`,
  ultimaVenda: `c."ultimaVendaEm"`,
};

const escaparLike = (texto) => String(texto).replace(/[\\%_]/g, (c) => "\\" + c);
const numero = (valor) => (valor === null || valor === undefined ? null : Number(valor));

/**
 * O SQL comum: os produtos que entram na Central (conferido, nem Servico nem Insumo) com o custo, o "parado", o dinheiro
 * parado, se tem promocao aberta e quantos convites do ML. `$1` = agora; a busca e o `kitsDe` filtram depois
 * (`ondeDaBusca`).
 *
 * O kit (COMPOSICAO) fica sem custo proprio: o estoque dele sai das pecas. Pedido do dono em 04/12/2026 (Opcao 1: "os kits
 * de composicao entram na promocao, pois e uma forma de vender o item parado que compoe o kit"): o kit com estoque e com
 * alguma peca parada conta como parado, com o R$ parado DESSAS pecas (a ordem o poe ao lado delas), mas o topo nao o soma
 * (as mesmas pecas contariam duas vezes). A conta das pecas corre sobre o catalogo inteiro, antes da busca: buscar o kit
 * pelo nome nao pode esconder a peca parada dele.
 */
function baseSql() {
  return `
    WITH base AS (
      SELECT p."id", p."sku", p."tituloBase", p."estoque", p."ultimaVendaEm", (p."tipo" = 'COMPOSICAO') AS "kit",
        CASE
          WHEN p."tipo" = 'COMPOSICAO' THEN NULL
          WHEN p."pecasProprias" THEN CASE WHEN p."custo" > 0 THEN p."custo" END
          ELSE COALESCE(fp."v", rb."v", CASE WHEN p."custo" > 0 THEN p."custo" END)
        END AS "custo",
        EXISTS (SELECT 1 FROM "Promocao" pr WHERE pr."produtoId" = p."id" AND pr."situacao" IN ('AGENDADA', 'APLICANDO', 'ATIVA', 'DEVOLVENDO')) AS "emPromocao",
        COALESCE(cv."n", 0)::int AS "convites"
      FROM "Produto" p
      LEFT JOIN LATERAL (
        SELECT pf."precoCusto" AS "v" FROM "ProdutoFornecedor" pf
         WHERE pf."produtoId" = p."id" AND pf."padrao" AND pf."precoCusto" > 0 LIMIT 1
      ) fp ON true
      LEFT JOIN LATERAL (
        SELECT r."v" FROM (
          SELECT CASE WHEN trim(p."fornecedorRascunho"->>'precoCusto') ~ '^[0-9]+(\\.[0-9]+)?$'
                      THEN trim(p."fornecedorRascunho"->>'precoCusto')::numeric END AS "v"
        ) r WHERE r."v" > 0
      ) rb ON true
      LEFT JOIN LATERAL (
        SELECT SUM(jsonb_array_length(a."dados"->'promocoes'->'convites')) AS "n" FROM "Anuncio" a
         WHERE a."produtoId" = p."id" AND a."canal" = 'MERCADO_LIVRE' AND jsonb_typeof(a."dados"->'promocoes'->'convites') = 'array'
      ) cv ON true
      WHERE p."conferido" AND NOT p."servico" AND NOT p."insumo"
    ),
    calc AS (
      SELECT b.*,
        -- O mesmo corte do ehParado: dias inteiros > 90, isto e, 91 dias ou mais desde a ultima venda (ou nunca vendeu).
        (NOT b."kit" AND b."estoque" > 0 AND (b."ultimaVendaEm" IS NULL OR b."ultimaVendaEm" <= $1::timestamp - interval '${DIAS_PARADO + 1} days')) AS "paradoProprio"
      FROM base b
    ),
    calc2 AS (
      SELECT calc.*, CASE WHEN calc."paradoProprio" AND calc."custo" > 0 THEN round(calc."estoque" * calc."custo", 2) ELSE 0 END AS "dinheiroProprio"
      FROM calc
    ),
    -- As pecas paradas de cada kit (o R$ delas e os codigos, para a linha do kit dizer por que esta parado).
    kp AS (
      SELECT pc."kitId", SUM(pe."dinheiroProprio") AS "dinheiro", array_agg(pe."sku" ORDER BY pe."sku") AS "pecas"
        FROM "ProdutoComponente" pc JOIN calc2 pe ON pe."id" = pc."componenteId"
       WHERE pe."paradoProprio"
       GROUP BY pc."kitId"
    ),
    -- Em quantos kits da Central cada peca esta (o "em N kits" da linha da peca).
    nk AS (
      SELECT pc."componenteId", COUNT(*)::int AS "n"
        FROM "ProdutoComponente" pc JOIN base k ON k."id" = pc."kitId"
       GROUP BY pc."componenteId"
    ),
    c AS (
      SELECT calc2.*,
        CASE WHEN calc2."kit" THEN (calc2."estoque" > 0 AND kp."kitId" IS NOT NULL) ELSE calc2."paradoProprio" END AS "parado",
        CASE WHEN calc2."kit" THEN (CASE WHEN calc2."estoque" > 0 THEN COALESCE(kp."dinheiro", 0) ELSE 0 END) ELSE calc2."dinheiroProprio" END AS "dinheiroParado",
        COALESCE(kp."pecas", ARRAY[]::text[]) AS "pecasParadas",
        COALESCE(nk."n", 0) AS "kits"
      FROM calc2
      LEFT JOIN kp ON kp."kitId" = calc2."id"
      LEFT JOIN nk ON nk."componenteId" = calc2."id"
    )`;
}

/** O filtro da busca e do `kitsDe` sobre o `c` (fica fora do `baseSql` para a conta das pecas valer no catalogo todo). */
function ondeDaBusca(palavras, { kitsDe = false } = {}) {
  const partes = palavras.map((_, i) => `(c."sku" ILIKE $${i + 2} OR c."tituloBase" ILIKE $${i + 2})`);
  if (kitsDe) partes.push(`c."id" IN (SELECT pc."kitId" FROM "ProdutoComponente" pc WHERE pc."componenteId" = $${palavras.length + 2})`);
  return partes;
}

/**
 * @param {{ busca?: string, parados?: boolean, emPromocao?: boolean, comConvite?: boolean, ordenar?: string|null,
 *   direcao?: "asc"|"desc", pagina?: number|string, por?: number, agora?: Date, kitsDe?: string|null, kits?: boolean }} [filtros]
 * @returns {Promise<{ linhas: object[], total: number, pagina: number, totalPaginas: number, por: number,
 *   resumo: { dinheiroParado: number, parados: number, kitsParados: number, emPromocao: number, convites: number } }>}
 */
export async function listarParaCentral({
  busca = "",
  parados = true,
  emPromocao = false,
  comConvite = false,
  ordenar = null,
  direcao = "desc",
  pagina = 1,
  por = POR_PAGINA_DA_CENTRAL,
  agora = new Date(),
  // So os kits que levam esta peca (o "em N kits" da linha da peca); ignora o filtro Parados, para o kit sem estoque aparecer.
  kitsDe = null,
  // false = so produtos, sem os kits (o relatorio de domingo: o kit repetiria o R$ das pecas nos 10 de maior R$).
  kits = true,
} = {}) {
  const palavras = String(busca ?? "").trim().split(/\s+/).filter(Boolean);
  const parametros = [agora.toISOString(), ...palavras.map((p) => `%${escaparLike(p)}%`), ...(kitsDe ? [String(kitsDe)] : [])];
  const base = baseSql();
  const daBusca = ondeDaBusca(palavras, { kitsDe: Boolean(kitsDe) });
  if (!kits) daBusca.push(`NOT c."kit"`);
  // O topo segue a busca, mas nao o `kitsDe`: ver os kits de uma peca nao muda quanto esta parado na loja.
  const doResumo = ondeDaBusca(palavras);
  const ondeDaBuscaSql = doResumo.length ? `WHERE ${doResumo.join(" AND ")}` : "";

  const filtros = [
    ...daBusca,
    parados && !kitsDe ? `c."parado"` : null,
    emPromocao ? `c."emPromocao"` : null,
    comConvite ? `c."convites" > 0` : null,
  ].filter(Boolean);
  const onde = filtros.length ? `WHERE ${filtros.join(" AND ")}` : "";

  // O resumo e da busca inteira, nao dos filtros: a linha de cima diz quanto esta parado na loja toda. O kit fica fora do R$
  // e da contagem (as pecas dele ja estao la) e e contado a parte.
  const [resumo] = await prisma.$queryRawUnsafe(
    `${base}
     SELECT COALESCE(SUM(c."dinheiroParado") FILTER (WHERE NOT c."kit"), 0)::float AS "dinheiroParado",
            COUNT(*) FILTER (WHERE c."parado" AND NOT c."kit")::int AS "parados",
            COUNT(*) FILTER (WHERE c."parado" AND c."kit")::int AS "kitsParados",
            COUNT(*) FILTER (WHERE c."emPromocao")::int AS "emPromocao",
            COALESCE(SUM(c."convites"), 0)::int AS "convites",
            (SELECT COUNT(*)::int FROM c ${onde}) AS "total"
       FROM c ${ondeDaBuscaSql}`,
    ...parametros,
  );

  const total = resumo?.total ?? 0;
  const tamanho = Math.max(1, Number(por) || POR_PAGINA_DA_CENTRAL);
  const totalPaginas = Math.max(1, Math.ceil(total / tamanho));
  const atual = Math.min(Math.max(1, Number.parseInt(pagina, 10) || 1), totalPaginas);

  const coluna = ORDEM[ordenar] ?? ORDEM.parado;
  const sentido = ORDEM[ordenar] ? (direcao === "asc" ? "ASC" : "DESC") : "DESC";
  // Sem venda e o mais parado: vem primeiro na crescente (a mais antiga) e por ultimo na decrescente.
  const nulos = coluna === ORDEM.ultimaVenda ? (sentido === "ASC" ? "NULLS FIRST" : "NULLS LAST") : "NULLS LAST";
  const pagina1 = await prisma.$queryRawUnsafe(
    `${base}
     SELECT c."id", c."custo"::float AS "custo", c."parado", c."dinheiroParado"::float AS "dinheiroParado", c."pecasParadas", c."kits"
       FROM c ${onde}
      ORDER BY ${coluna} ${sentido} ${nulos}, c."sku" ASC
      LIMIT ${tamanho} OFFSET ${(atual - 1) * tamanho}`,
    ...parametros,
  );

  const linhas = await montarLinhas(pagina1, agora);
  return {
    linhas,
    total,
    pagina: atual,
    totalPaginas,
    por: tamanho,
    resumo: {
      dinheiroParado: Math.round((resumo?.dinheiroParado ?? 0) * 100) / 100,
      parados: resumo?.parados ?? 0,
      kitsParados: resumo?.kitsParados ?? 0,
      emPromocao: resumo?.emPromocao ?? 0,
      convites: resumo?.convites ?? 0,
    },
  };
}

/** A promocao que a celula mostra: a aberta; sem ela, a FALHOU que ainda pede atencao. */
function estadoDaPromocao(promocao, precoVolta = null) {
  return {
    grupo: promocao.grupo,
    // O preco que volta ao sair (o de tabela na Loja e balcao; o do anuncio no ML): o popup do Sair lista.
    precoVolta,
    id: promocao.id,
    situacao: promocao.situacao,
    origem: promocao.origem,
    preco: Number(promocao.precoPromocional),
    inicio: promocao.inicio,
    fim: promocao.fim,
    mlb: promocao.mlb ?? null,
    anuncioId: promocao.anuncioId ?? null,
    // O motivo da falha: o erro geral ou o do lugar que falhou (passos.{bling,li,ml}.erro).
    motivo:
      promocao.situacao === "FALHOU"
        ? [promocao.erro, ...["bling", "li", "ml"].map((lugar) => promocao.passos?.[lugar]?.erro)].filter(Boolean).join(" · ") || "Falhou sem motivo gravado."
        : null,
    // Sair: so a do Rise, aberta (AGENDADA/ATIVA) ou FALHOU com o preco da promocao preso num lugar.
    saivel:
      promocao.origem === "RISE" &&
      (promocao.situacao === "AGENDADA" || promocao.situacao === "ATIVA" || (promocao.situacao === "FALHOU" && lugaresComPrecoDaPromocao(promocao).length > 0)),
    // Reabrir (o desfazer do Sair de uma AGENDADA): a lista so mostra a CANCELADA que ainda da para reabrir (`visivel`).
    reabrivel: promocao.situacao === "CANCELADA",
  };
}

/** CANCELADA do Rise que ainda nao passou do fim e nao foi reaberta: aparece com o Reabrir (pedido do dono em 04/12/2026). */
const reabrivel = (promocao, agora) =>
  promocao.situacao === "CANCELADA" && promocao.origem === "RISE" && !promocao.passos?.reabertaComo && new Date(promocao.fim).getTime() > agora.getTime();

function visivel(promocao, agora) {
  if (ABERTAS.includes(promocao.situacao)) return true;
  if (reabrivel(promocao, agora)) return true;
  if (promocao.situacao !== "FALHOU") return false;
  return lugaresComPrecoDaPromocao(promocao).length > 0 || agora.getTime() - new Date(promocao.atualizadoEm).getTime() < FALHA_VISIVEL_MS;
}

async function montarLinhas(pagina, agora) {
  const ids = pagina.map((linha) => linha.id);
  if (ids.length === 0) return [];
  const produtos = await prisma.produto.findMany({
    where: { id: { in: ids } },
    select: {
      id: true, sku: true, tituloBase: true, estoque: true, precoVenda: true, tipo: true, ultimaVendaEm: true, ultimaVendaCanal: true,
      arquivos: { where: { tipo: "IMAGEM", papel: "FOTO" }, orderBy: { ordem: "asc" }, take: 1, select: { arquivo: true } },
      anuncios: { where: { canal: "MERCADO_LIVRE" }, select: { id: true, status: true, idExterno: true, titulo: true, dados: true } },
      promocoes: {
        where: { situacao: { in: [...ABERTAS, "FALHOU", "CANCELADA"] } },
        orderBy: { criadoEm: "desc" },
        select: { id: true, grupo: true, situacao: true, origem: true, precoPromocional: true, inicio: true, fim: true, mlb: true, anuncioId: true, erro: true, passos: true, atualizadoEm: true },
      },
    },
  });
  const porId = new Map(produtos.map((produto) => [produto.id, produto]));

  return pagina.map((calc) => {
    const produto = porId.get(calc.id);
    const promocoes = produto.promocoes.filter((promocao) => visivel(promocao, agora));
    // Aberta antes de falhada, falhada antes de cancelada: a celula mostra o que esta valendo (ou o que pede atencao).
    const primeiro = (lista) =>
      lista.find((p) => ABERTAS.includes(p.situacao)) ?? lista.find((p) => p.situacao === "FALHOU") ?? lista[0] ?? null;
    const daLoja = primeiro(promocoes.filter((p) => p.grupo === "LOJA_BALCAO"));
    // No ML cada anuncio tem a sua: uma por anuncio (a aberta, ou a falhada).
    const doML = [];
    const vistos = new Set();
    for (const promocao of promocoes.filter((p) => p.grupo === "ML")) {
      const chave = promocao.anuncioId ?? promocao.mlb ?? promocao.id;
      if (vistos.has(chave)) continue;
      vistos.add(chave);
      doML.push(primeiro(promocoes.filter((p) => p.grupo === "ML" && (p.anuncioId ?? p.mlb ?? p.id) === chave)));
    }
    const convites = produto.anuncios.flatMap((anuncio) =>
      (Array.isArray(anuncio.dados?.promocoes?.convites) ? anuncio.dados.promocoes.convites : []).map((convite) => ({
        id: convite.id ?? null,
        nome: convite.nome ?? convite.tipo ?? "Convite",
        tipo: convite.tipo ?? null,
        mlb: anuncio.idExterno,
      })),
    );
    const dias = produto.ultimaVendaEm ? Math.floor((agora.getTime() - produto.ultimaVendaEm.getTime()) / DIA_MS) : null;
    const loja = daLoja ? estadoDaPromocao(daLoja, numero(produto.precoVenda)) : null;
    const precoDoAnuncio = new Map(produto.anuncios.map((anuncio) => [anuncio.id, numero(anuncio.dados?.preco)]));
    const tituloDoAnuncio = new Map(produto.anuncios.map((anuncio) => [anuncio.id, anuncio.titulo ?? anuncio.idExterno]));
    const ml = doML.map((promocao) => ({ ...estadoDaPromocao(promocao, precoDoAnuncio.get(promocao.anuncioId) ?? null), titulo: tituloDoAnuncio.get(promocao.anuncioId) ?? promocao.mlb }));
    return {
      id: produto.id,
      sku: produto.sku,
      nome: produto.tituloBase,
      foto: produto.arquivos[0] ? urlDe(produto.sku, "IMAGEM", produto.arquivos[0].arquivo) : null,
      kit: produto.tipo === "COMPOSICAO",
      precoVenda: numero(produto.precoVenda),
      estoque: produto.estoque,
      ultimaVendaEm: produto.ultimaVendaEm,
      ultimaVendaCanal: produto.ultimaVendaCanal,
      diasParado: dias,
      parado: Boolean(calc.parado),
      custo: numero(calc.custo),
      dinheiroParado: Number(calc.dinheiroParado ?? 0),
      // Kit: as pecas paradas que o poem na lista. Peca: em quantos kits da Central ela esta.
      pecasParadas: calc.pecasParadas ?? [],
      kits: Number(calc.kits ?? 0),
      anunciosML: produto.anuncios.filter((anuncio) => anuncio.status === "PUBLICADO" && anuncio.idExterno).length,
      loja,
      ml: { promocoes: ml, convites },
      falhou: [loja, ...ml].some((estado) => estado?.situacao === "FALHOU"),
      saiveis: [loja, ...ml].filter((estado) => estado?.saivel).length,
    };
  });
}
