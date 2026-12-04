import { emDinheiro } from "@/lib/dinheiro";
import { custosDoAnuncio } from "@/lib/canaisDeVenda/ml/custos";
import { IMPOSTO_PADRAO } from "@/lib/margem";

/**
 * Regras puras da Central de promocoes (spec 2026-12-04-central-de-promocoes-design.md, secoes 5 e 8): quem esta parado,
 * o piso de lucro de cada canal e o periodo. Sem banco e sem rede, para a tela e o servidor contarem igual.
 */

export const DIAS_PARADO = 90;
export const DIAS_MAXIMOS = 14;
// O ML so aceita promocao pelo menos 5% abaixo do preco do anuncio.
export const DESCONTO_MINIMO_ML = 0.05;

const DIA_MS = 86400000;
const centavos = (valor) => Math.round((Number(valor) + Number.EPSILON) * 100) / 100;
const numeroOuZero = (valor) => (Number.isFinite(Number(valor)) ? Number(valor) : 0);
/** Sobe ao proximo centavo: o piso arredondado para baixo daria prejuizo. O ruido do ponto flutuante sai antes de subir. */
const centavoAcima = (valor) => Math.ceil(Math.round(valor * 100 * 1e6) / 1e6) / 100;

/** Dias inteiros desde a ultima venda; nulo quando nunca vendeu (a tela diz "sem venda em 12 meses"). */
export function diasParado(produto, agora = new Date()) {
  if (!produto?.ultimaVendaEm) return null;
  return Math.floor((agora.getTime() - new Date(produto.ultimaVendaEm).getTime()) / DIA_MS);
}

/** Parado = conferido, nao e Servico nem Insumo, tem estoque e a ultima venda foi ha MAIS de 90 dias (ou nunca). */
export function ehParado(produto, agora = new Date()) {
  if (!produto?.conferido || produto.servico || produto.insumo) return false;
  if (!(Number(produto.estoque) > 0)) return false;
  const dias = diasParado(produto, agora);
  return dias === null || dias > DIAS_PARADO;
}

/** Estoque x custo (o `custoDoProduto`, o mesmo do lucro); sem custo nao ha o que somar. */
export function dinheiroParado(produto, custo) {
  if (!(Number(custo) > 0) || !(Number(produto?.estoque) > 0)) return 0;
  return centavos(Number(produto.estoque) * Number(custo));
}

/**
 * Menor preco com lucro >= 0 na Loja Integrada e no balcao. Imposto sobre o preco (como o lucro do pedido). A LI usa o
 * meio de pagamento MAIS CARO das Taxas, porque na promocao nao se sabe como o comprador vai pagar e o piso nunca pode
 * dar prejuizo (o lucro do pedido, em `parcelasDoReal`, aplica `percentual * total + fixa` do meio que ele usou).
 * Sem taxas cadastradas a LI fica igual ao balcao.
 */
export function pisoLojaBalcao({ custo, taxasLI, imposto = IMPOSTO_PADRAO }) {
  const valor = Number(custo);
  if (!(valor > 0)) return { li: null, balcao: null };

  const resolver = (percentual, fixa) => {
    const parte = 1 - imposto - percentual;
    if (!(parte > 0)) return null;
    let preco = centavoAcima((valor + fixa) / parte);
    // Confere pelo mesmo arredondamento do centavo e sobe se faltar um.
    const lucro = (p) => p * (1 - imposto - percentual) - fixa - valor;
    while (lucro(preco) < -1e-9) preco = centavoAcima(preco + 0.01);
    return preco;
  };

  const balcao = resolver(0, 0);
  const meios = Array.isArray(taxasLI?.pagamento) && taxasLI.pagamento.length ? taxasLI.pagamento : taxasLI?.padrao ? [taxasLI.padrao] : [];
  let li = balcao;
  for (const meio of meios) {
    const preco = resolver(numeroOuZero(meio.percentual), numeroOuZero(meio.fixa));
    if (preco !== null && (li === null || preco > li)) li = preco;
  }
  return { li, balcao };
}

/**
 * Menor preco do anuncio do ML com lucro >= 0. A comissao e a tarifa fixa chegam lidas do anuncio (a tarifa fixa depende da
 * faixa de preco no ML: quem chama passa a da faixa em que a promocao cai, como o `custosDoAnuncio` ja espera).
 *
 * `mlBancaPercentual` (`meli_percentage` do convite): o ML cobre essa % DO PRECO DA PROMOCAO, entao a receita do vendedor
 * e `p * (1 + mlBancaPercentual/100)` enquanto a comissao e o imposto seguem sobre o `p` que o comprador paga:
 * `lucro(p) = custosDoAnuncio(p).lucro + p * mlBancaPercentual/100`. Primeira regra simples; a Tarefa 11 confere com dado real.
 * Nulo sem custo (o `custosDoAnuncio` nao calcula lucro sem ele) ou quando nenhum preco chega la.
 */
export function pisoML({ custo, percentual, tarifaFixa, frete, imposto = IMPOSTO_PADRAO, mlBancaPercentual = 0 }) {
  if (!(Number(custo) > 0)) return null;
  const banca = numeroOuZero(mlBancaPercentual) / 100;
  const lucro = (preco) => {
    const custos = custosDoAnuncio({ preco, custo, percentual, tarifaFixa, frete, imposto });
    return custos ? custos.lucro + centavos(preco * banca) : -Infinity;
  };

  const parte = 1 + banca - numeroOuZero(percentual) - imposto;
  if (!(parte > 0)) return null;
  // Forma fechada como ponto de partida; os arredondamentos de centavo do `custosDoAnuncio` pedem o ajuste fino abaixo.
  let preco = Math.max(0.01, centavoAcima((Number(custo) + numeroOuZero(tarifaFixa) + numeroOuZero(frete)) / parte));
  for (let i = 0; i < 1000 && lucro(preco) < 0; i++) preco = centavoAcima(preco + 0.01);
  for (let i = 0; i < 1000 && preco > 0.01 && lucro(centavos(preco - 0.01)) >= 0; i++) preco = centavos(preco - 0.01);
  return preco;
}

/**
 * Confere uma promocao antes de gravar (a tela e o servidor usam esta). `piso` e o preco minimo do grupo (para
 * LOJA_BALCAO, o maior entre LI e balcao, quem chama escolhe). `lucroNoPreco` e opcional: com ele o motivo diz o
 * prejuizo em reais; sem, diz o piso.
 */
export function validarPromocao({ grupo, precoPromocional, precoAtual, piso, inicio, fim, agora = new Date(), lucroNoPreco = null }) {
  const preco = Number(precoPromocional);
  const onde = grupo === "ML" ? "no ML" : "na Loja e balcão";
  if (!(preco > 0)) return { ok: false, motivo: "informe o preço da promoção" };

  if (Number.isFinite(Number(piso)) && piso !== null && centavos(preco) < Number(piso)) {
    const perda = Number(lucroNoPreco);
    return {
      ok: false,
      motivo: lucroNoPreco !== null && Number.isFinite(perda) && perda < 0 ? `prejuízo de ${emDinheiro(Math.abs(perda))} ${onde}` : `abaixo do piso de ${emDinheiro(piso)} ${onde}`,
    };
  }

  if (grupo === "ML" && Number(precoAtual) > 0 && centavos(preco) > centavos(Number(precoAtual) * (1 - DESCONTO_MINIMO_ML))) {
    return { ok: false, motivo: `o ML exige pelo menos 5% abaixo de ${emDinheiro(precoAtual)}` };
  }

  const comeco = new Date(inicio);
  const termino = new Date(fim);
  if (Number.isNaN(comeco.getTime()) || Number.isNaN(termino.getTime())) return { ok: false, motivo: "informe o início e o fim" };
  if (termino.getTime() <= comeco.getTime()) return { ok: false, motivo: "o fim precisa ser depois do início" };
  if (termino.getTime() - comeco.getTime() > DIAS_MAXIMOS * DIA_MS) return { ok: false, motivo: `dura mais de ${DIAS_MAXIMOS} dias` };
  if (termino.getTime() <= new Date(agora).getTime()) return { ok: false, motivo: "o fim já passou" };
  return { ok: true };
}

const diaDeSaoPaulo = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" });

/**
 * O fim da promocao: 00:00 de Sao Paulo do dia seguinte ao ultimo dia (inicio + 14 dias de promocao = o 15o dia a partir do
 * dia do inicio). Sao Paulo e UTC-3 o ano todo (sem horario de verao desde 2019), entao 00:00 SP = 03:00 UTC. O dia e o
 * de SP, e nao o UTC: um inicio as 22h de SP ja e o dia seguinte em UTC e contaria um dia a mais.
 */
export function fimDaPromocao(inicio) {
  const [ano, mes, dia] = diaDeSaoPaulo.format(new Date(inicio)).split("-").map(Number);
  return new Date(Date.UTC(ano, mes - 1, dia + DIAS_MAXIMOS + 1, 3, 0, 0, 0));
}

/**
 * O preco que vale hoje para o PROPRIO produto. EXCECAO explicita a regra "preco sempre o NORMAL" do CLAUDE.md: so a
 * promocao da Loja e balcao em andamento (`ATIVA`) vira o preco em vigor, porque e ela que a loja esta cobrando agora. A
 * promocao do ML nao mexe no preco do Rise (so no anuncio), e precos de concorrente e fornecedor continuam normais.
 */
export function precoEmVigor(produto, promocaoLojaAtiva) {
  if (promocaoLojaAtiva?.grupo === "LOJA_BALCAO" && promocaoLojaAtiva.situacao === "ATIVA" && Number(promocaoLojaAtiva.precoPromocional) > 0) {
    return Number(promocaoLojaAtiva.precoPromocional);
  }
  return Number(produto?.precoVenda);
}
