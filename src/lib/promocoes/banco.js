import { prisma } from "@/lib/db";
import { custoDoProduto } from "@/lib/canaisDeVenda/custo";
import { IMPOSTO_PADRAO } from "@/lib/margem";
import { emDinheiro } from "@/lib/dinheiro";
import { lerTaxas } from "@/lib/pedidos/taxas";
import { lugaresComPrecoDaPromocao } from "@/lib/promocoes/falha";
import { fimDaPromocao, pisoLojaBalcao, pisoML, validarPromocao } from "@/lib/promocoes/regras";

/**
 * O registro da promocao (spec 2026-12-04-central-de-promocoes, secoes 7.1, 7.4 e 7.5): criar, sair e pegar uma para o
 * worker aplicar ou devolver. O que escreve no Bling e na LI mora em `lojaBalcao.js`; a volta do worker, em `rotina.js`.
 *
 * Quem decide e o servidor: `criarPromocao` recalcula o piso e recusa o que a tela deixaria passar. Erro de regra e um
 * `Error` com o texto que a pessoa le (a tela mostra `erro.message`).
 */

/** Promocao aberta: ocupa o indice unico parcial (um por produto na loja, um por anuncio no ML). */
export const SITUACOES_ABERTAS = ["AGENDADA", "APLICANDO", "ATIVA", "DEVOLVENDO"];

/** Tentativas de aplicar ou devolver antes de FALHOU, e a espera entre elas (spec 7.4: "3 tentativas com espera"). */
export const MAXIMO_DE_TENTATIVAS = 3;
export const ESPERA_ENTRE_TENTATIVAS_MS = 10 * 60 * 1000;

const centavos = (valor) => Math.round((Number(valor) + Number.EPSILON) * 100) / 100;
const numero = (valor) => (valor === null || valor === undefined ? null : Number(valor));

// ---------------------------------------------------------------------------
// O piso do ML pelo que o Rise ja guardou (sem rede)
// ---------------------------------------------------------------------------

/// A partir deste preco o ML nao cobra tarifa fixa e o frete gratis e obrigatorio (`LIMITE_DO_FRETE_GRATIS`).
const LIMITE_DA_TARIFA_FIXA = 79;
/// A maior tarifa fixa do ML abaixo de R$79 (R$6,75 na faixa de R$50 a R$79). Usada so quando o anuncio foi lido ACIMA de
/// R$79 (sem tarifa) e a promocao cai abaixo: o piso nunca pode ficar menor que o real, entao vale a maior.
const TARIFA_FIXA_MAXIMA_ABAIXO_DE_79 = 6.75;

/**
 * As taxas e o frete do anuncio do ML em funcao do preco, como funcoes puras para o `pisoML` (que as chama uma vez por
 * centavo, sem rede). Saem da ULTIMA conta do editor gravada no anuncio (`ContaDoEditorML`: o `lerCustosDoAnuncio` do
 * Publicar ou do envio de preco). A comissao e o frete ficam os lidos; so a tarifa fixa muda de lado dos R$79.
 *
 * ATENCAO (Tarefa 7): e uma aproximacao CONSERVADORA para o piso nao dar prejuizo. A Tarefa 7, que fala com o ML, pode
 * trocar isto por uma leitura de `listing_prices` por faixa. Sem conta gravada devolve null (piso desconhecido).
 */
export function faixasDoAnuncioML(conta) {
  if (!conta) return null;
  const precoLido = Number(conta.preco);
  const percentual = Number(conta.percentual);
  const tarifaLida = Number(conta.tarifaFixa);
  const frete = Number(conta.frete);
  if (![precoLido, percentual, tarifaLida, frete].every(Number.isFinite)) return null;
  return {
    taxas: (preco) => ({
      percentual,
      tarifaFixa: preco >= LIMITE_DA_TARIFA_FIXA ? 0 : precoLido < LIMITE_DA_TARIFA_FIXA ? tarifaLida : TARIFA_FIXA_MAXIMA_ABAIXO_DE_79,
    }),
    frete: () => frete,
  };
}

// ---------------------------------------------------------------------------
// Criar
// ---------------------------------------------------------------------------

function recusar(texto) {
  throw new Error(texto);
}

function custoDaLoja(produto) {
  return custoDoProduto({ fornecedores: produto.fornecedores, fornecedorRascunho: produto.fornecedorRascunho, custo: produto.custo, pecasProprias: produto.pecasProprias }).valor;
}

/** Os dois grupos conferem o produto igual: Conferido, nem Servico nem Insumo. */
function conferirProduto(produto) {
  if (!produto) recusar("Não encontrei o produto.");
  if (!produto.conferido) recusar(`O produto ${produto.sku} ainda não foi Conferido. Só produto Conferido entra em promoção.`);
  if (produto.servico) recusar(`${produto.sku} é um Serviço: não entra em promoção.`);
  if (produto.insumo) recusar(`${produto.sku} é um Insumo: não entra em promoção.`);
}

/**
 * Cria a promocao AGENDADA (o worker aplica na volta em que o `inicio` chegar). Revalida tudo no servidor.
 *
 * @param {{ produtoId: string, grupo: "LOJA_BALCAO"|"ML", anuncioId?: string, precoPromocional: number|string,
 *   inicio?: Date|string, fim?: Date|string, tipoML?: string, campanhaId?: string, mlBancaPercentual?: number }} dados
 * @param {{ login?: string, agora?: Date, taxasLI?: object|null }} [opcoes] `taxasLI` e a injecao do teste (padrao: as Taxas
 *   gravadas do canal Loja Integrada).
 */
export async function criarPromocao(dados, { login = null, agora = new Date(), taxasLI } = {}) {
  const grupo = dados?.grupo;
  if (grupo !== "LOJA_BALCAO" && grupo !== "ML") recusar("Grupo de promoção desconhecido.");

  const produto = await prisma.produto.findUnique({
    where: { id: String(dados?.produtoId ?? "") },
    select: {
      id: true, sku: true, tipo: true, conferido: true, servico: true, insumo: true, blingId: true, precoVenda: true,
      custo: true, pecasProprias: true, fornecedorRascunho: true, fornecedores: { select: { padrao: true, precoCusto: true } },
      anuncios: { select: { id: true, canal: true, status: true, idExterno: true, dados: true } },
    },
  });
  conferirProduto(produto);

  // FALHOU e estado final, mas pode ter deixado o preco da promocao escrito num lugar. Criar outra agora leria esse preco como
  // o "antes" e a devolucao "restauraria" a promocao (e a conferencia diaria aceitaria). So passa depois de conferir a mao
  // ou de usar o "Sair da promocao" dela (que devolve).
  const falhadas = await prisma.promocao.findMany({
    where: { produtoId: produto.id, grupo, situacao: "FALHOU", ...(grupo === "ML" ? { anuncioId: String(dados.anuncioId ?? "") } : {}) },
    select: { passos: true, precoPromocional: true },
  });
  const lugares = falhadas.flatMap((f) => lugaresComPrecoDaPromocao(f));
  if (lugares.length) recusar(`Uma promoção anterior deste produto falhou e deixou o preço da promoção em: ${[...new Set(lugares)].join("; ")}. Confira à mão (ou use Sair da promoção nela) antes de criar outra.`);

  const inicio = dados.inicio ? new Date(dados.inicio) : new Date(agora);
  if (Number.isNaN(inicio.getTime())) recusar("Informe o início da promoção.");
  const fim = dados.fim ? new Date(dados.fim) : fimDaPromocao(inicio);
  const precoPromocional = centavos(dados.precoPromocional);

  let piso;
  let precoAtual;
  let anuncio = null;
  let mlBancaPercentual = null;

  if (grupo === "LOJA_BALCAO") {
    // Kit nao entra na Loja e balcao nesta entrega (spec 7.2): o preco dele nasce das pecas.
    if (produto.tipo === "COMPOSICAO") recusar(`${produto.sku} é um kit: a promoção da Loja e balcão ainda não vale para kit.`);
    const noBling = Boolean(produto.blingId);
    const naLI = produto.anuncios.some((a) => a.canal === "LOJA_INTEGRADA" && a.idExterno);
    if (!noBling && !naLI) recusar("Nem a Loja Integrada nem o Bling têm este produto: não há onde aplicar a promoção.");

    precoAtual = numero(produto.precoVenda);
    // A promocao precisa ser DESCONTO: igual ou acima da tabela nao e promocao e o "de/por" da LI ficaria estranho.
    if (!(precoAtual > 0) || precoPromocional >= precoAtual) recusar(`O preço da promoção precisa ficar abaixo do preço de tabela (${emDinheiro(precoAtual ?? 0)}).`);

    const custo = custoDaLoja(produto);
    const taxas = taxasLI === undefined ? await lerTaxas("LOJA_INTEGRADA") : taxasLI;
    const pisos = pisoLojaBalcao({ custo, taxasLI: taxas, imposto: IMPOSTO_PADRAO });
    // So os lugares onde ela vai ser aplicada contam: produto fora da LI nao paga a taxa da LI.
    const aplicaveis = [noBling ? pisos.balcao : undefined, naLI ? pisos.li : undefined].filter((v) => v !== undefined);
    piso = aplicaveis.length && aplicaveis.every((v) => v !== null) ? Math.max(...aplicaveis) : null;
  } else {
    anuncio = produto.anuncios.find((a) => a.id === String(dados.anuncioId ?? ""));
    if (!anuncio || anuncio.canal !== "MERCADO_LIVRE") recusar("Não encontrei este anúncio do Mercado Livre no produto.");
    if (!anuncio.idExterno || anuncio.status !== "PUBLICADO") recusar("Só anúncio já publicado no Mercado Livre entra em promoção.");

    precoAtual = numero(anuncio.dados?.preco);
    if (!(precoAtual > 0)) recusar("Não sei o preço atual do anúncio.");
    mlBancaPercentual = dados.mlBancaPercentual === null || dados.mlBancaPercentual === undefined ? null : Number(dados.mlBancaPercentual);

    // A conta do editor guarda a comissao, a tarifa e o frete do anuncio; o custo do kit vendido vem junto dela.
    const conta = await prisma.contaDoEditorML.findFirst({ where: { anuncioId: anuncio.id }, orderBy: { criadoEm: "desc" } });
    const faixas = faixasDoAnuncioML(conta);
    if (!faixas) recusar("Ainda não li as taxas deste anúncio no Mercado Livre. Abra o anúncio no editor do ML antes.");
    const custo = numero(conta.custoDoKit) ?? (custoDaLoja(produto) !== null ? custoDaLoja(produto) * Number(conta.unidadesDoKit || 1) : null);
    // O limite da varredura e o preco do anuncio: a promocao nunca passa dele (e o ML exige 5% abaixo).
    piso = pisoML({ custo, taxas: faixas.taxas, frete: faixas.frete, imposto: IMPOSTO_PADRAO, mlBancaPercentual: mlBancaPercentual ?? 0, limite: precoAtual });
  }

  const conferido = validarPromocao({ grupo, precoPromocional, precoAtual, piso, inicio, fim, agora });
  if (!conferido.ok) recusar(`Não dá para criar a promoção: ${conferido.motivo}.`);

  try {
    return await prisma.promocao.create({
      data: {
        produtoId: produto.id,
        grupo,
        anuncioId: anuncio?.id ?? null,
        mlb: anuncio?.idExterno ?? null,
        precoPromocional,
        // Vazio de proposito: o `precoAntes` e lido na hora de aplicar, quando o worker sabe o preco de cada lugar.
        precoAntes: {},
        inicio,
        fim,
        situacao: "AGENDADA",
        origem: "RISE",
        tipoML: grupo === "ML" ? (dados.tipoML ?? null) : null,
        campanhaId: grupo === "ML" ? (dados.campanhaId ?? null) : null,
        mlBancaPercentual: grupo === "ML" ? mlBancaPercentual : null,
        criadoPor: login,
      },
    });
  } catch (erro) {
    // O indice unico parcial: o banco recusa a segunda aberta mesmo com dois cliques.
    if (erro?.code === "P2002" || /unique|duplicate/i.test(String(erro?.message))) {
      recusar(grupo === "ML" ? "Este anúncio já tem uma promoção aberta." : "Este produto já tem uma promoção da Loja e balcão aberta.");
    }
    throw erro;
  }
}

// ---------------------------------------------------------------------------
// Sair da promocao (desfazer)
// ---------------------------------------------------------------------------

/**
 * AGENDADA -> CANCELADA sem tocar em nada; ATIVA -> DEVOLVENDO com `fim = agora` (o worker devolve na volta seguinte, pelo
 * mesmo caminho do fim). Cada mudanca e um `updateMany` condicionado a situacao: se o worker pegou a promocao no meio
 * (APLICANDO), o clique nao a cancela por baixo dele, e a pessoa e avisada.
 */
export async function sairDaPromocao(id, { login = null, agora = new Date() } = {}) {
  const cancelou = await prisma.promocao.updateMany({
    where: { id, situacao: "AGENDADA" },
    data: { situacao: "CANCELADA", encerradoPor: login, atualizadoEm: agora },
  });
  if (cancelou.count === 1) return prisma.promocao.findUnique({ where: { id } });

  const atual = await prisma.promocao.findUnique({ where: { id }, select: { fim: true } });
  if (atual) {
    const devolvendo = await prisma.promocao.updateMany({
      where: { id, situacao: "ATIVA" },
      data: {
        situacao: "DEVOLVENDO",
        // O fim nunca avanca: sair de promocao que ja passou do fim nao a estende.
        fim: atual.fim.getTime() < agora.getTime() ? atual.fim : agora,
        tentativas: 0,
        proximaTentativaEm: null,
        erro: null,
        encerradoPor: login,
        atualizadoEm: agora,
      },
    });
    if (devolvendo.count === 1) return prisma.promocao.findUnique({ where: { id } });
  }

  const lida = await prisma.promocao.findUnique({ where: { id }, select: { situacao: true, passos: true, precoPromocional: true } });
  if (!lida) recusar("Não encontrei esta promoção.");
  // FALHOU com o preco da promocao ainda num lugar tem desfazer: volta a DEVOLVENDO (3 tentativas novas) e o erro fica de historico.
  if (lida.situacao === "FALHOU" && lugaresComPrecoDaPromocao(lida).length) {
    const refeita = await prisma.promocao.updateMany({
      where: { id, situacao: "FALHOU" },
      data: { situacao: "DEVOLVENDO", tentativas: 0, proximaTentativaEm: null, encerradoPor: login, atualizadoEm: agora },
    });
    if (refeita.count === 1) return prisma.promocao.findUnique({ where: { id } });
  }
  const motivo = {
    APLICANDO: "Esta promoção está sendo aplicada agora. Tente sair dela em alguns minutos.",
    DEVOLVENDO: "Esta promoção já está sendo devolvida.",
    ENCERRADA: "Esta promoção já terminou.",
    CANCELADA: "Esta promoção já foi cancelada.",
    FALHOU: "Esta promoção falhou: confira os preços à mão no Bling e na Loja Integrada.",
  }[lida.situacao];
  return recusar(motivo ?? "Não foi possível sair desta promoção.");
}

// ---------------------------------------------------------------------------
// Pegar para o worker
// ---------------------------------------------------------------------------

const COM_O_PRODUTO = {
  produto: { select: { sku: true, tituloBase: true, blingId: true, precoVenda: true, anuncios: { select: { canal: true, idExterno: true } } } },
};

/** O banco guarda Decimal; as funcoes de `lojaBalcao.js` leem numero. */
function comNumeros(promocao) {
  if (!promocao) return null;
  return {
    ...promocao,
    precoPromocional: Number(promocao.precoPromocional),
    produto: { ...promocao.produto, precoVenda: numero(promocao.produto?.precoVenda) },
  };
}

/**
 * Pega UMA promocao do grupo LOJA_BALCAO para aplicar ou devolver, no molde do `pegarProximoJob`: um `UPDATE` com
 * `FOR UPDATE SKIP LOCKED`, entao duas voltas do worker ao mesmo tempo nunca pegam a mesma. A pega ja conta a tentativa
 * e poe `proximaTentativaEm` = agora + 10 min, que serve de LOCACAO: se a volta cair no meio, a promocao so volta a ser
 * pegavel depois da espera (e ja gastou uma das 3 tentativas), e uma segunda volta nao a toca enquanto a primeira trabalha.
 *
 * O grupo ML fica de fora ate a Tarefa 7 ligar o ML (decisao do gerente): sem isso a rotina tentaria aplicar com o
 * Bling e a LI um anuncio do ML.
 */
async function pegar(agora, para, filtro = {}) {
  const quando = new Date(agora).toISOString();
  const locacao = new Date(new Date(agora).getTime() + ESPERA_ENTRE_TENTATIVAS_MS).toISOString();
  // A primeira pega sai de AGENDADA (ou ATIVA); a propria situacao de destino e a que volta para tentar de novo.
  // O escopo (so o teste usa): sem ele a rotina olha toda promocao do banco, e o teste nao pode tocar numa real.
  const escopo = filtro?.skuPrefixo ? `AND p."produtoId" IN (SELECT "id" FROM "Produto" WHERE "sku" LIKE $3)` : "";
  const filtroInicial = para === "APLICANDO" ? `p."situacao" = 'AGENDADA' AND p."inicio" <= $1::timestamp AND p."fim" > $1::timestamp` : `p."situacao" = 'ATIVA' AND p."fim" <= $1::timestamp`;
  const linhas = await prisma.$queryRawUnsafe(
    `UPDATE "Promocao" SET
       "situacao" = '${para}'::"SituacaoDaPromocao",
       "tentativas" = "tentativas" + 1,
       "proximaTentativaEm" = $2::timestamp,
       "atualizadoEm" = $1::timestamp
     WHERE "id" = (
       SELECT p."id" FROM "Promocao" p
        WHERE p."grupo" = 'LOJA_BALCAO'
          ${escopo}
          AND (
            (${filtroInicial})
            OR (p."situacao" = '${para}' AND p."tentativas" < ${MAXIMO_DE_TENTATIVAS}
                AND (p."proximaTentativaEm" IS NULL OR p."proximaTentativaEm" <= $1::timestamp))
          )
        ORDER BY p."inicio" ASC, p."id" ASC
        LIMIT 1
        FOR UPDATE SKIP LOCKED
     )
     RETURNING "id"`,
    quando,
    locacao,
    ...(filtro?.skuPrefixo ? [`${String(filtro.skuPrefixo).replace(/[\\%_]/g, (c) => "\\" + c)}%`] : []),
  );
  if (!linhas.length) return null;
  return comNumeros(await prisma.promocao.findUnique({ where: { id: linhas[0].id }, include: COM_O_PRODUTO }));
}

/** AGENDADA com inicio chegado (ou APLICANDO que ja pode tentar de novo) -> APLICANDO, so o grupo Loja e balcao. */
export function pegarParaAplicar(agora = new Date(), filtro = {}) {
  return pegar(agora, "APLICANDO", filtro);
}

/** ATIVA com fim passado (ou DEVOLVENDO que ja pode tentar de novo, como o "Sair") -> DEVOLVENDO, so Loja e balcao. */
export function pegarParaDevolver(agora = new Date(), filtro = {}) {
  return pegar(agora, "DEVOLVENDO", filtro);
}
