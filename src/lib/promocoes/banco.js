import { prisma } from "@/lib/db";
import { custoDoProduto } from "@/lib/canaisDeVenda/custo";
import { IMPOSTO_PADRAO } from "@/lib/margem";
import { emDinheiro } from "@/lib/dinheiro";
import { lerTaxas } from "@/lib/pedidos/taxas";
import { carregarAnuncioML } from "@/lib/canaisDeVenda/ml/banco";
import { clienteML } from "@/lib/canaisDeVenda/ml/cliente";
import { custoDoAnuncioML, lerFaixasDoAnuncioML, SITUACOES_VIVAS } from "@/lib/promocoes/ml";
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
 * @param {{ login?: string, agora?: Date, taxasLI?: object|null, ml?: object }} [opcoes] `taxasLI` e `ml` sao injecoes do teste
 *   (padrao: as Taxas gravadas do canal Loja Integrada e o `clienteML()`, que aqui so LE: taxas e frete do anuncio).
 */
export async function criarPromocao(dados, { login = null, agora = new Date(), taxasLI, ml = null } = {}) {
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

    // O que o ML cobra neste anuncio (comissao, tarifa fixa e frete por faixa de preco) e o custo do que ele vende (o do
    // produto ou a soma das pecas do kit, como o editor). A leitura do ML e uma so por chamada; o piso e conta em memoria.
    const carregado = await carregarAnuncioML(anuncio.id);
    if (!carregado?.ok) recusar("Não consegui abrir este anúncio.");
    const custo = custoDoAnuncioML(carregado);
    let faixas;
    try {
      // So do preco da promocao para cima: o lucro nele e exato e o piso nunca sai abaixo do real (`precosDasAmostras`).
      faixas = await lerFaixasDoAnuncioML(ml ?? clienteML(), carregado.rascunho, precoAtual, { desde: precoPromocional });
    } catch (erro) {
      recusar(`Não consegui ler as taxas do Mercado Livre deste anúncio: ${erro?.message ?? erro}`);
    }
    // O limite da varredura e o preco do anuncio: a promocao nunca passa dele (e o ML exige 5% abaixo).
    piso = pisoML({ custo, taxas: faixas.taxas, frete: faixas.frete, imposto: IMPOSTO_PADRAO, mlBancaPercentual: mlBancaPercentual ?? 0, limite: precoAtual });
  }

  const conferido = validarPromocao({ grupo, precoPromocional, precoAtual, piso, inicio, fim, agora, campanhaId: grupo === "ML" ? (dados.campanhaId ?? null) : null });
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
// Entrar em campanha do ML (em lote)
// ---------------------------------------------------------------------------

/**
 * Entra numa campanha (convite) do ML com varios anuncios de uma vez (spec 6, aba Campanhas do ML). Cada anuncio ganha a SUA
 * Promocao AGENDADA, pelo mesmo `criarPromocao` (que recalcula o piso no servidor): o anuncio que daria prejuizo e recusado
 * mesmo que o cliente o mande marcado, e a recusa de um nao desfaz os outros.
 *
 * Nada do que a tela manda alem do anuncio e do preco vale: o tipo, o id da campanha, o periodo e o % que o ML banca
 * (`meli_percentage`) vem da `CampanhaML` gravada, e o anuncio precisa constar entre os candidatos dela.
 *
 * @param {string} campanhaId
 * @param {{ anuncioId: string, preco: number|string }[]} anuncios
 * @returns {Promise<{ anuncioId: string, ok: boolean, id?: string, situacao?: string, erro?: string }[]>} uma por anuncio, na ordem pedida
 */
export async function entrarNaCampanha(campanhaId, anuncios, { login = null, agora = new Date(), ml = null } = {}) {
  const campanha = await prisma.campanhaML.findUnique({ where: { id: String(campanhaId ?? "") } });
  if (!campanha) recusar("Não encontrei esta campanha.");
  if (!SITUACOES_VIVAS.includes(campanha.situacao) || (campanha.fim && campanha.fim.getTime() <= new Date(agora).getTime())) recusar("Esta campanha já foi encerrada.");
  if (!Array.isArray(anuncios) || anuncios.length === 0) recusar("Marque ao menos um anúncio.");

  const candidatos = Array.isArray(campanha.candidatos) ? campanha.candidatos : [];
  // O periodo e o da campanha, limitado aos 14 dias de toda promocao (`validarPromocao`).
  const inicio = campanha.inicio && campanha.inicio.getTime() > new Date(agora).getTime() ? campanha.inicio : new Date(agora);
  const limite = fimDaPromocao(inicio);
  const fim = campanha.fim && campanha.fim.getTime() < limite.getTime() ? campanha.fim : limite;

  const resultados = [];
  for (const pedido of anuncios) {
    const anuncioId = String(pedido?.anuncioId ?? "");
    const candidato = candidatos.find((c) => c?.anuncioId === anuncioId);
    try {
      if (!candidato) recusar("Este anúncio não é candidato desta campanha.");
      const preco = centavos(pedido?.preco);
      const minimo = numero(candidato.precoMinimo);
      const maximo = numero(candidato.precoMaximo);
      // Convite so com o preco sugerido (SMART, PRICE_MATCHING): o ML so aceita esse preco; qualquer outro ele recusaria.
      if (minimo === null && maximo === null) {
        const sugerido = numero(candidato.precoSugerido);
        if (sugerido === null) recusar("O convite não traz preço: não dá para entrar por aqui.");
        if (preco !== centavos(sugerido)) recusar(`Este convite só aceita o preço sugerido pelo ML (${emDinheiro(sugerido)}).`);
      }
      if ((minimo !== null && preco < minimo) || (maximo !== null && preco > maximo)) {
        recusar(`O preço está fora da faixa do convite (${emDinheiro(minimo ?? 0)} a ${emDinheiro(maximo ?? preco)}).`);
      }
      const criada = await criarPromocao(
        {
          produtoId: candidato.produtoId,
          grupo: "ML",
          anuncioId,
          precoPromocional: preco,
          inicio,
          fim,
          tipoML: campanha.tipo,
          campanhaId: campanha.id,
          mlBancaPercentual: numero(candidato.meli_percentage) ?? 0,
        },
        { login, agora, ml },
      );
      resultados.push({ anuncioId, ok: true, id: criada.id, situacao: criada.situacao });
    } catch (erro) {
      // Recusa de regra (Error simples, com o texto que a pessoa le); erro do banco ou inesperado segue para quem chamou.
      if (erro instanceof Error && !erro.code && erro.constructor === Error) resultados.push({ anuncioId, ok: false, erro: erro.message });
      else throw erro;
    }
  }
  return resultados;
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
  // A promocao espelhada do painel do ML e do dono: o Rise nao a aplica nem a devolve, entao sair dela daqui nao teria efeito.
  const dona = await prisma.promocao.findUnique({ where: { id }, select: { origem: true } });
  if (dona && dona.origem !== "RISE") recusar("Promoção criada no painel do Mercado Livre: encerre por lá.");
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

  const lida = await prisma.promocao.findUnique({ where: { id }, select: { situacao: true, grupo: true, passos: true, precoPromocional: true } });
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
    FALHOU: lida.grupo === "ML" ? "Esta promoção falhou: confira o anúncio no painel do Mercado Livre." : "Esta promoção falhou: confira os preços à mão no Bling e na Loja Integrada.",
  }[lida.situacao];
  return recusar(motivo ?? "Não foi possível sair desta promoção.");
}

// ---------------------------------------------------------------------------
// Reabrir a cancelada (desfazer do Sair)
// ---------------------------------------------------------------------------

/**
 * Reabre a promocao CANCELADA (pedido do dono em 04/12/2026: "pode ter a opcao de reabrir"; o desfazer do Sair de uma
 * AGENDADA). Cria uma NOVA AGENDADA pelo `criarPromocao`, com o preco, o fim e a campanha da cancelada, entao tudo vale de
 * novo (piso com o custo de hoje, uma aberta por lugar, 14 dias); o inicio nunca volta ao passado (vira agora). A cancelada
 * fica de historico, marcada com `passos.reabertaComo` (reabrir duas vezes recusa). So a do Rise: a CANCELADA nunca foi
 * aplicada, e a ENCERRADA (Sair de uma ATIVA) nao reabre por aqui (o preco ja voltou; para outra, Promocao).
 */
export async function reabrirPromocao(id, { login = null, agora = new Date(), taxasLI, ml = null } = {}) {
  const velha = await prisma.promocao.findUnique({ where: { id: String(id ?? "") } });
  if (!velha) recusar("Não encontrei esta promoção.");
  if (velha.origem !== "RISE") recusar("Promoção criada no painel do Mercado Livre: reabra por lá.");
  if (velha.situacao !== "CANCELADA") recusar("Só promoção cancelada pode ser reaberta.");
  if (velha.passos?.reabertaComo) recusar("Esta promoção já foi reaberta.");
  if (velha.fim.getTime() <= new Date(agora).getTime()) recusar("Esta promoção já passou do fim: crie outra em Promoção.");

  const inicio = velha.inicio.getTime() > new Date(agora).getTime() ? velha.inicio : new Date(agora);
  const nova = await criarPromocao(
    {
      produtoId: velha.produtoId,
      grupo: velha.grupo,
      anuncioId: velha.anuncioId,
      precoPromocional: Number(velha.precoPromocional),
      inicio,
      fim: velha.fim,
      // Vem do banco (a cancelada foi validada ao nascer), nunca da tela.
      tipoML: velha.tipoML,
      campanhaId: velha.campanhaId,
      mlBancaPercentual: velha.mlBancaPercentual === null ? null : Number(velha.mlBancaPercentual),
    },
    { login, agora, taxasLI, ml },
  );
  await prisma.promocao.update({
    where: { id: velha.id },
    data: { passos: { ...(velha.passos ?? {}), reabertaComo: nova.id, reabertaEm: new Date(agora).toISOString(), reabertaPor: login } },
  });
  return nova;
}

// ---------------------------------------------------------------------------
// Pegar para o worker
// ---------------------------------------------------------------------------

const COM_O_PRODUTO = {
  produto: { select: { sku: true, tituloBase: true, blingId: true, precoVenda: true, anuncios: { select: { canal: true, idExterno: true } } } },
  // O anuncio do grupo ML: o codigo do kit (`dados.composicao.codigo`) e o que a trava de escrita confere.
  anuncio: { select: { dados: true } },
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
 * So a promocao criada pelo Rise (`origem = RISE`): a espelhada do painel do ML (Tarefa 8) e do dono, e aplicar ou devolver
 * aquilo seria escrever no que nao e nosso. Os dois grupos entram (Loja e balcao e ML); a rotina despacha pelo `grupo` da promocao pega.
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
        WHERE p."grupo" IN ('LOJA_BALCAO', 'ML')
          AND p."origem" = 'RISE'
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

/** AGENDADA com inicio chegado (ou APLICANDO que ja pode tentar de novo) -> APLICANDO, de qualquer grupo. */
export function pegarParaAplicar(agora = new Date(), filtro = {}) {
  return pegar(agora, "APLICANDO", filtro);
}

/** ATIVA com fim passado (ou DEVOLVENDO que ja pode tentar de novo, como o "Sair") -> DEVOLVENDO, de qualquer grupo. */
export function pegarParaDevolver(agora = new Date(), filtro = {}) {
  return pegar(agora, "DEVOLVENDO", filtro);
}
