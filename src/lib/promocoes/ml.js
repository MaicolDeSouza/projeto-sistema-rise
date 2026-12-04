import { emDinheiro } from "@/lib/dinheiro";
import { custoDaComposicao } from "@/lib/canaisDeVenda/composicao";
import { lerFreteDoVendedor, lerTaxas } from "@/lib/canaisDeVenda/ml/leitura";
import { LIMITE_DO_FRETE_GRATIS } from "@/lib/canaisDeVenda/ml/custos";

/**
 * Aplica e devolve a promocao do grupo ML (spec 2026-12-04-central-de-promocoes, secoes 7.3 e 7.4) e le o que o ML cobra
 * para o piso. Como `lojaBalcao.js`, estas funcoes NAO tocam no banco e NAO lancam: devolvem `{ situacao, passos, ... }` e a
 * rotina grava. A promocao e de UM anuncio (`Promocao.mlb`): o anuncio de 1 unidade e cada kit tem a sua.
 *
 * O preco do anuncio NUNCA e mudado por aqui: o ML mostra o riscado sozinho e devolve o preco quando a promocao sai. Por isso
 * nao ha `PUT /items` neste arquivo, e o teste confere o `price` do item antes e depois.
 *
 * `passos.ml` segue o formato dos outros lugares: `{ aplicadoEm, devolvidoEm, erro }`. `falha.js` conta o lugar como
 * "preco da promocao ficou" quando `aplicadoEm && !devolvidoEm`, entao o bloqueio de nova promocao e o Sair funcionam igual.
 * `precoAntes.ml` e o `price` do item lido antes de escrever (so informacao: nada volta por ele).
 */

const centavos = (valor) => Math.round((Number(valor) + Number.EPSILON) * 100) / 100;
const copiaPassos = (passos) => JSON.parse(JSON.stringify(passos ?? {}));
const tem = (objeto, chave) => Object.prototype.hasOwnProperty.call(objeto ?? {}, chave);

/** Promocao viva no ML: em andamento ou agendada. As encerradas ficam na lista por um tempo e nao contam. */
const SITUACOES_VIVAS = ["started", "pending"];

// ---------------------------------------------------------------------------
// O corpo
// ---------------------------------------------------------------------------

const textoDeSP = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });

/**
 * A data como texto de Sao Paulo com o offset escrito, "2026-12-04T15:00:00-03:00". O Brasil esta em UTC-3 o ano todo (sem
 * horario de verao desde 2019). ATENCAO: o formato que o ML aceita NAO foi medido ao vivo (a medicao da Tarefa 1,
 * `dados/diag/medir-promocao-ml.mjs`, nunca rodou); e o que a spec manda e o que o script mandaria. Se a medicao mostrar
 * outro, so esta funcao muda.
 */
export function dataParaOML(data) {
  const p = Object.fromEntries(textoDeSP.formatToParts(new Date(data)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}-03:00`;
}

/**
 * O corpo do `POST /seller-promotions/items/{MLB}?app_version=v2`. Desconto do vendedor: `PRICE_DISCOUNT`. Convite de
 * campanha (`campanhaId`): o tipo do convite (`tipoML`) e o `promotion_id`. Com `agora`, um inicio que ja passou (o worker
 * aplica ate 5 min depois do inicio) comeca 1 minuto adiante: o ML nao deve receber data passada.
 */
export function corpoDaPromocaoML(promocao, { agora = null } = {}) {
  let inicio = new Date(promocao.inicio);
  if (agora && inicio.getTime() < new Date(agora).getTime()) inicio = new Date(new Date(agora).getTime() + 60 * 1000);
  return {
    promotion_type: promocao.tipoML || "PRICE_DISCOUNT",
    ...(promocao.campanhaId ? { promotion_id: promocao.campanhaId } : {}),
    deal_price: centavos(promocao.precoPromocional),
    start_date: dataParaOML(inicio),
    finish_date: dataParaOML(promocao.fim),
  };
}

// ---------------------------------------------------------------------------
// Falar com o ML (nunca lanca para fora: vira texto)
// ---------------------------------------------------------------------------

function textoDaFalha(resposta, erro) {
  if (erro) return String(erro?.message ?? erro);
  const dados = resposta?.dados;
  const causas = (Array.isArray(dados?.cause) ? dados.cause : []).map((c) => (typeof c === "string" ? c : (c?.message ?? c?.description))).filter((t) => typeof t === "string" && t);
  const base = dados?.message ?? dados?.error ?? `HTTP ${resposta?.status ?? "?"}`;
  return [base, ...causas.filter((t) => t !== base)].join(" - ");
}

/** O codigo da trava: o do kit quando o anuncio e kit, senao o SKU do produto (como o Publicar e o Enviar mudancas). */
const codigoDoAnuncio = (promocao) => promocao.anuncio?.dados?.composicao?.codigo ?? promocao.produto?.sku ?? "";

/** Erro que carrega o status, para quem decide se repete (so o 400 e definitivo). */
function erroDeResposta(resposta) {
  const erro = new Error(textoDaFalha(resposta));
  erro.status = resposta?.status ?? null;
  return erro;
}

async function promocoesDoItem(ml, mlb) {
  let resposta;
  try {
    resposta = await ml.get(`/seller-promotions/items/${encodeURIComponent(mlb)}`, { app_version: "v2" });
  } catch (erro) {
    throw new Error(textoDaFalha(null, erro));
  }
  if (!resposta?.ok) throw erroDeResposta(resposta);
  const dados = resposta.dados;
  return Array.isArray(dados) ? dados : Array.isArray(dados?.results) ? dados.results : [];
}

const mesmoInstante = (a, b) => {
  const x = new Date(a).getTime();
  const y = new Date(b).getTime();
  // Data que nao le (formato novo do ML) nao desempata: fica por conta do id e do preco.
  return Number.isNaN(x) || Number.isNaN(y) ? true : x === y;
};

/**
 * A promocao viva do anuncio que e DESTA promocao do Rise. O mesmo tipo nao basta: o anuncio pode ter outra do mesmo tipo (uma
 * nova do Rise, ou a que o dono fez no painel), e apagar essa seria uma escrita real sobre o que nao e nosso. So e nossa a que
 * bate com o que gravamos ao criar (`passos.ml.criada`: id, preco e datas enviadas); sem isso gravado (volta que caiu depois do
 * POST) vale o preco da promocao. Convite: o id da campanha.
 */
function ehNossa(item, promocao) {
  const tipo = promocao.tipoML || "PRICE_DISCOUNT";
  if (item?.type !== tipo || !SITUACOES_VIVAS.includes(item?.status)) return false;
  if (promocao.campanhaId && item?.id !== promocao.campanhaId) return false;
  const criada = promocao.passos?.ml?.criada ?? null;
  if (criada?.id && item?.id && criada.id !== item.id) return false;
  if (centavos(item?.price) !== centavos(criada?.preco ?? promocao.precoPromocional)) return false;
  if (criada?.inicio && item?.start_date && !mesmoInstante(criada.inicio, item.start_date)) return false;
  if (criada?.fim && item?.finish_date && !mesmoInstante(criada.fim, item.finish_date)) return false;
  return true;
}

const daPromocao = (lista, promocao) => lista.find((x) => ehNossa(x, promocao)) ?? null;

// ---------------------------------------------------------------------------
// Aplicar e devolver
// ---------------------------------------------------------------------------

/**
 * Cria a promocao no ML. Le as promocoes do item antes: com esta ja la (a volta anterior caiu depois do POST) so anota.
 * Recusa 400 do ML e FALHOU na hora, com a mensagem dele (a regra do ML nao muda tentando de novo); 429, 5xx e rede ficam
 * em APLICANDO para a rotina tentar de novo (3 vezes, 10 min).
 *
 * @returns {Promise<{ situacao: "ATIVA"|"APLICANDO"|"FALHOU", passos: object, precoAntes: object, erro: string|null }>}
 */
export async function aplicarML(promocao, { ml, agora = new Date() }) {
  const passos = copiaPassos(promocao.passos);
  const precoAntes = { ...(promocao.precoAntes ?? {}) };
  const passo = { ...(passos.ml ?? {}) };
  passos.ml = passo;
  if (passo.aplicadoEm) return { situacao: "ATIVA", passos, precoAntes, erro: null };

  const mlb = promocao.mlb;
  const vai = (situacao, erro) => ({ situacao, passos, precoAntes, erro });
  const falha = (situacao, texto) => {
    passo.erro = texto;
    return vai(situacao, texto);
  };
  if (!mlb) return falha("FALHOU", "A promoção não tem o código do anúncio no Mercado Livre.");

  try {
    // A trava ANTES de qualquer leitura que leve a escrita: fechada, nada sai e a volta seguinte tenta de novo.
    ml.exigirEscrita(codigoDoAnuncio(promocao));
  } catch (erro) {
    return falha("APLICANDO", textoDaFalha(null, erro));
  }

  try {
    const lista = await promocoesDoItem(ml, mlb);
    const corpo = corpoDaPromocaoML(promocao, { agora });

    // O price do item antes (so informacao; nada o escreve de volta).
    if (!tem(precoAntes, "ml")) {
      const item = await ml.get(`/items/${encodeURIComponent(mlb)}`, { attributes: "id,price,status" });
      if (!item?.ok) throw erroDeResposta(item);
      precoAntes.ml = Number.isFinite(Number(item.dados?.price)) ? centavos(item.dados.price) : null;
    }

    // Ja la (a volta anterior caiu depois do POST): so serve a que tem o preco e as datas que vamos mandar.
    const viva = lista.find((x) => ehNossa(x, { ...promocao, passos: {} }) && mesmoInstante(corpo.finish_date, x.finish_date)) ?? null;
    if (viva) {
      passo.criada = { id: viva.id ?? null, preco: corpo.deal_price, inicio: viva.start_date ?? corpo.start_date, fim: viva.finish_date ?? corpo.finish_date };
    } else {
      const resposta = await ml.post(`/seller-promotions/items/${encodeURIComponent(mlb)}?app_version=v2`, corpo);
      if (!resposta?.ok) throw erroDeResposta(resposta);
      // O que o ML criou: a devolucao e a conferencia so tocam numa promocao que bate com isto.
      passo.criada = { id: resposta.dados?.id ?? null, preco: corpo.deal_price, inicio: corpo.start_date, fim: corpo.finish_date };
    }
    passo.aplicadoEm = agora.toISOString();
    passo.erro = null;
    return vai("ATIVA", null);
  } catch (erro) {
    // 400 e a regra do ML dizendo que nao (nao eleito, desconto menor que o minimo...): repetir nao muda nada.
    return falha(erro?.status === 400 ? "FALHOU" : "APLICANDO", textoDaFalha(null, erro));
  }
}

/**
 * Tira a promocao do ML. O ML encerra sozinho no `finish_date`: se ela ja nao esta viva so anota. Estando, `DELETE` e relê
 * (so fecha ENCERRADA quando o ML nao a mostra mais). Uma promocao viva que NAO e a nossa (outro id, preco ou datas: a nova do
 * Rise ou a que o dono fez no painel) nao e tocada.
 *
 * @returns {Promise<{ situacao: "ENCERRADA"|"DEVOLVENDO"|"FALHOU", passos: object, erro: string|null }>}
 */
export async function devolverML(promocao, { ml, agora = new Date() }) {
  const passos = copiaPassos(promocao.passos);
  const passo = { ...(passos.ml ?? {}) };
  passos.ml = passo;
  if (passo.devolvidoEm) return { situacao: "ENCERRADA", passos, erro: null };

  const mlb = promocao.mlb;
  const vai = (situacao, erro) => ({ situacao, passos, erro });
  const falha = (situacao, texto) => {
    passo.erro = texto;
    return vai(situacao, texto);
  };
  if (!mlb) return falha("FALHOU", "A promoção não tem o código do anúncio no Mercado Livre.");

  try {
    const lista = await promocoesDoItem(ml, mlb);
    // So a que bate com o que criamos: outra do mesmo tipo (nova do Rise, ou a do painel) fica como esta.
    const nossa = daPromocao(lista, promocao);

    if (nossa) {
      try {
        ml.exigirEscrita(codigoDoAnuncio(promocao));
      } catch (erro) {
        return falha("DEVOLVENDO", textoDaFalha(null, erro));
      }
      const tipo = promocao.tipoML || "PRICE_DISCOUNT";
      const resposta = await ml.delete(`/seller-promotions/items/${encodeURIComponent(mlb)}`, { promotion_type: tipo, ...(promocao.campanhaId ? { promotion_id: promocao.campanhaId } : {}), app_version: "v2" });
      // 404: o ML ja tinha tirado entre a leitura e o DELETE (o fim dela), o que e o que se queria.
      if (!resposta?.ok && resposta?.status !== 404) throw erroDeResposta(resposta);
      if (daPromocao(await promocoesDoItem(ml, mlb), promocao)) {
        return falha("DEVOLVENDO", "O Mercado Livre ainda mostra a promoção depois de eu tirá-la.");
      }
    }
    passo.devolvidoEm = agora.toISOString();
    passo.erro = null;
    return vai("ENCERRADA", null);
  } catch (erro) {
    return falha(erro?.status === 400 ? "FALHOU" : "DEVOLVENDO", textoDaFalha(null, erro));
  }
}

/**
 * So le: a promocao encerrada ja saiu do anuncio? A conferencia diaria das ENCERRADA (a defesa contra "o preco que nao
 * volta"). Mesmo formato do `conferirDevolvida` da Loja e balcao; `fora.ml` e o preco que o ML ainda mostra.
 *
 * @returns {Promise<{ ok: boolean, diferencas: string[], fora: object }>}
 */
export async function conferirDevolvidaML(promocao, { ml }) {
  try {
    const viva = daPromocao(await promocoesDoItem(ml, promocao.mlb), promocao);
    if (!viva) return { ok: true, diferencas: [], fora: {} };
    const preco = Number(viva.price);
    return {
      ok: false,
      diferencas: [`Mercado Livre: a promoção${Number.isFinite(preco) ? ` de ${emDinheiro(preco)}` : ""} continua ativa no anúncio ${promocao.mlb}.`],
      fora: { ml: Number.isFinite(preco) ? preco : null },
    };
  } catch (erro) {
    return { ok: false, diferencas: [`Mercado Livre: não consegui ler as promoções (${textoDaFalha(null, erro)}).`], fora: {} };
  }
}

// ---------------------------------------------------------------------------
// O piso: o que o ML cobra em cada faixa de preco, lido UMA vez
// ---------------------------------------------------------------------------

/// Precos onde se le a comissao, a tarifa fixa e o frete (abaixo de R$79 o ML cobra tarifa fixa e frete reduzido, de R$79 em
/// diante frete gratis obrigatorio). A tarifa fixa do ML tem degraus (R$12,50, R$29, R$50 e R$79), entao o abaixo de R$79 usa a
/// MAIOR lida, e o frete cresce com o preco, entao cada preco usa o da amostra seguinte: o piso nunca fica menor que o real.
const AMOSTRAS_ABAIXO_DE_79 = [10, 25, 40, 60, 78.99];

/**
 * Taxas e frete do anuncio em funcao do preco, como as funcoes puras que o `pisoML` chama uma vez por centavo. Le o
 * `listing_prices` e o frete do ML em poucos precos (as faixas) e depois so conta em memoria. Usa a categoria, o tipo e a
 * logistica do rascunho do anuncio, como o editor (`lerCustosDoAnuncio`).
 *
 * @param {object} ml cliente do ML (`clienteML()` ou o falso)
 * @param {object} rascunho o do `carregarAnuncioML`
 * @param {number} precoAtual o preco do anuncio, que e o limite do piso (a promocao nunca passa dele)
 * @returns {Promise<{ taxas: (preco: number) => { percentual: number, tarifaFixa: number }, frete: (preco: number) => number }>}
 */
export async function lerFaixasDoAnuncioML(ml, rascunho, precoAtual) {
  const categoriaId = String(rascunho?.categoriaId ?? "").trim();
  if (!categoriaId) throw new Error("O anúncio não tem categoria: abra o anúncio no editor do ML antes.");
  const envio = rascunho?.envio ?? {};
  const tipoAnuncio = rascunho?.tipoAnuncio;
  const logistica = envio.logistica ?? "xd_drop_off";
  const limite = centavos(precoAtual);

  const precos = [...new Set([...AMOSTRAS_ABAIXO_DE_79.filter((p) => p < limite), ...(limite >= LIMITE_DO_FRETE_GRATIS ? [LIMITE_DO_FRETE_GRATIS] : []), limite])].sort((a, b) => a - b);
  // Em paralelo: toda leitura do ML passa pela fila do cliente (`limitar` em `mercadolivre.js`, 8 por segundo), entao nao ha rajada.
  const amostras = await Promise.all(
    precos.map(async (preco) => {
      const taxa = await lerTaxas(ml, { preco, categoriaId, tipoAnuncio, logistica });
      const frete = await lerFreteDoVendedor(ml, { envio, preco, tipoAnuncio, logistica });
      // Sem as medidas do pacote o ML nao calcula o frete, e frete zero faria o piso dar prejuizo.
      if (!frete) throw new Error("O anúncio está sem as medidas do pacote: o frete não pode ser calculado.");
      return { preco, percentual: taxa.percentual, tarifaFixa: taxa.tarifaFixa, frete: frete.custo };
    }),
  );

  const abaixo = amostras.filter((a) => a.preco < LIMITE_DO_FRETE_GRATIS);
  const tarifaAbaixo = Math.max(0, ...abaixo.map((a) => a.tarifaFixa));
  // A amostra do mesmo lado dos R$79 e de preco igual ou maior; passou da ultima, vale a ultima.
  const seguinte = (preco) => amostras.find((a) => a.preco >= preco && a.preco >= LIMITE_DO_FRETE_GRATIS === preco >= LIMITE_DO_FRETE_GRATIS) ?? amostras.at(-1);
  return {
    taxas: (preco) => {
      const amostra = seguinte(preco);
      return { percentual: amostra.percentual, tarifaFixa: preco >= LIMITE_DO_FRETE_GRATIS ? amostra.tarifaFixa : tarifaAbaixo };
    },
    frete: (preco) => seguinte(preco).frete,
  };
}

/**
 * O custo do que o anuncio vende (o do produto, ou a soma das pecas do kit): a mesma conta que o editor grava na conta do
 * anuncio (`guardarContaDoEditor`). Nulo quando nao ha custo (a promocao e recusada: nao da para provar o piso).
 */
export function custoDoAnuncioML(carregado) {
  const { rascunho, contexto } = carregado;
  const produtos = contexto?.produtos ?? {};
  const itens = Array.isArray(rascunho?.composicao?.itens) ? rascunho.composicao.itens : [];
  const valor = rascunho?.composicao
    ? custoDaComposicao(itens, Object.fromEntries(itens.map((item) => [item.produtoId, produtos[item.produtoId]?.custo?.valor]))).valor
    : (produtos[rascunho?.produtoId]?.custo?.valor ?? null);
  return valor === null || valor === undefined || !Number.isFinite(Number(valor)) ? null : Number(valor);
}
