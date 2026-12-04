import { emDinheiro } from "@/lib/dinheiro";
import { custosDoAnuncio, LIMITE_DO_FRETE_GRATIS } from "@/lib/canaisDeVenda/ml/custos";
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
 * Menor preco do anuncio do ML com lucro >= 0. No ML a comissao, a tarifa fixa e o frete dependem do PRECO (faixas do
 * `listing_prices`; frete gratis obrigatorio a partir de R$79), e o lucro nao e monotono: a taxa pula na borda da faixa.
 * Por isso `taxas(p) -> { percentual, tarifaFixa }` e `frete(p) -> number` sao funcoes que quem chama monta com o que
 * `leitura.js`/`faixas.js` leram (aqui nao ha rede), e o piso e o PRIMEIRO centavo, de baixo para cima, com lucro >= 0
 * sob a faixa do proprio preco. A varredura vai de ~custo ate `limite` (padrao: 5x o custo, no minimo R$100; com `limite`
 * passe o preco do anuncio); sem preco que chegue la, nulo.
 *
 * `mlBancaPercentual` (`meli_percentage` do convite): o ML cobre essa % DO PRECO DA PROMOCAO, entao a receita do vendedor
 * e `p * (1 + mlBancaPercentual/100)` enquanto a comissao e o imposto seguem sobre o `p` que o comprador paga:
 * `lucro(p) = custosDoAnuncio(p).lucro + p * mlBancaPercentual/100`. Primeira regra simples; a Tarefa 11 confere com dado real.
 * Nulo sem custo (o `custosDoAnuncio` nao calcula lucro sem ele).
 */
export function pisoML({ custo, taxas, frete, imposto = IMPOSTO_PADRAO, mlBancaPercentual = 0, limite = null }) {
  if (!(Number(custo) > 0) || typeof taxas !== "function") return null;
  const banca = numeroOuZero(mlBancaPercentual) / 100;
  const lucro = (preco) => {
    const t = taxas(preco) ?? {};
    const custos = custosDoAnuncio({
      preco,
      custo,
      percentual: t.percentual,
      tarifaFixa: t.tarifaFixa,
      frete: typeof frete === "function" ? frete(preco) : frete,
      imposto,
    });
    return custos ? custos.lucro + centavos(preco * banca) : -Infinity;
  };

  // Abaixo de custo/(1+banca) nem a receita cobre o custo, com qualquer taxa.
  const inicio = Math.max(1, Math.floor((Number(custo) / (1 + banca)) * 100));
  const fim = Math.round((Number(limite) > 0 ? Number(limite) : Math.max(Number(custo) * 5, 100)) * 100);
  for (let c = inicio; c <= fim; c++) {
    const preco = c / 100;
    if (lucro(preco) >= 0) return preco;
  }
  return null;
}

/**
 * As faixas do anuncio do ML (`taxas(p)` e `frete(p)`, o que o `pisoML` pede) a partir das leituras feitas em poucos precos
 * (`lerAmostrasDoAnuncioML`). Pura, para a janela da Central contar igual ao servidor. Abaixo de R$79 a tarifa fixa e a
 * MAIOR lida (degraus do ML); cada preco usa a amostra do mesmo lado dos R$79 com preco igual ou maior (passou da ultima,
 * vale a ultima): o piso nunca fica menor que o real.
 *
 * @param {{ preco: number, percentual: number, tarifaFixa: number, frete: number }[]} amostras em ordem crescente de preco
 */
export function faixasDasAmostras(amostras) {
  const lista = Array.isArray(amostras) ? amostras : [];
  const abaixo = lista.filter((a) => a.preco < LIMITE_DO_FRETE_GRATIS);
  const tarifaAbaixo = Math.max(0, ...abaixo.map((a) => a.tarifaFixa));
  const seguinte = (preco) => lista.find((a) => a.preco >= preco && a.preco >= LIMITE_DO_FRETE_GRATIS === preco >= LIMITE_DO_FRETE_GRATIS) ?? lista.at(-1);
  return {
    taxas: (preco) => {
      const amostra = seguinte(preco);
      return { percentual: amostra?.percentual, tarifaFixa: preco >= LIMITE_DO_FRETE_GRATIS ? amostra?.tarifaFixa : tarifaAbaixo };
    },
    frete: (preco) => seguinte(preco)?.frete,
  };
}

/**
 * Lucro em R$ da Loja e balcao num preco (a mesma conta do `pisoLojaBalcao`): balcao = preco menos imposto e custo; LI =
 * tambem a taxa do meio de pagamento MAIS CARO. Nulo sem custo.
 */
export function lucroLojaBalcao({ preco, custo, taxasLI, imposto = IMPOSTO_PADRAO }) {
  const p = Number(preco);
  const c = Number(custo);
  if (!(c > 0) || !(p > 0)) return { li: null, balcao: null };
  const balcao = centavos(p * (1 - imposto) - c);
  const meios = Array.isArray(taxasLI?.pagamento) && taxasLI.pagamento.length ? taxasLI.pagamento : taxasLI?.padrao ? [taxasLI.padrao] : [];
  let li = balcao;
  for (const meio of meios) {
    const lucro = centavos(p * (1 - imposto - numeroOuZero(meio.percentual)) - numeroOuZero(meio.fixa) - c);
    if (lucro < li) li = lucro;
  }
  return { li, balcao };
}

/** Lucro em R$ no ML num preco, com a parte que o ML banca (a mesma conta do `pisoML`). Nulo sem custo. */
export function lucroML({ preco, custo, taxas, frete, imposto = IMPOSTO_PADRAO, mlBancaPercentual = 0 }) {
  const p = Number(preco);
  if (!(Number(custo) > 0) || !(p > 0) || typeof taxas !== "function") return null;
  const t = taxas(p) ?? {};
  const custos = custosDoAnuncio({ preco: p, custo, percentual: t.percentual, tarifaFixa: t.tarifaFixa, frete: typeof frete === "function" ? frete(p) : frete, imposto });
  return custos ? centavos(custos.lucro + centavos(p * (numeroOuZero(mlBancaPercentual) / 100))) : null;
}

/**
 * Confere uma promocao antes de gravar (a tela e o servidor usam esta). `piso` e o preco minimo do grupo (para
 * LOJA_BALCAO, o maior entre LI e balcao, quem chama escolhe). `lucroNoPreco` e opcional: com ele o motivo diz o
 * prejuizo em reais; sem, diz o piso.
 */
export function validarPromocao({ grupo, precoPromocional, precoAtual, piso, inicio, fim, agora = new Date(), lucroNoPreco = null, campanhaId = null }) {
  const preco = Number(precoPromocional);
  const onde = grupo === "ML" ? "no ML" : "na Loja e balcão";
  if (!(preco > 0)) return { ok: false, motivo: "informe o preço da promoção" };

  // Sem piso (produto sem custo) nao da para provar que nao ha prejuizo, e a regra e nunca vender abaixo do custo.
  if (piso === null || piso === undefined || !Number.isFinite(Number(piso))) return { ok: false, motivo: "sem custo para conferir o piso" };
  if (centavos(preco) < Number(piso)) {
    const perda = Number(lucroNoPreco);
    return {
      ok: false,
      motivo: lucroNoPreco !== null && Number.isFinite(perda) && perda < 0 ? `prejuízo de ${emDinheiro(Math.abs(perda))} ${onde}` : `abaixo do piso de ${emDinheiro(piso)} ${onde}`,
    };
  }

  // Os 5% sao do desconto do vendedor (PRICE_DISCOUNT). No convite de campanha vale so a faixa do convite (conferida em `entrarNaCampanha`).
  if (grupo === "ML" && !campanhaId && Number(precoAtual) > 0 && centavos(preco) > centavos(Number(precoAtual) * (1 - DESCONTO_MINIMO_ML))) {
    return { ok: false, motivo: `o ML exige pelo menos 5% abaixo de ${emDinheiro(precoAtual)}` };
  }

  const comeco = new Date(inicio);
  const termino = new Date(fim);
  if (Number.isNaN(comeco.getTime()) || Number.isNaN(termino.getTime())) return { ok: false, motivo: "informe o início e o fim" };
  if (termino.getTime() <= comeco.getTime()) return { ok: false, motivo: "o fim precisa ser depois do início" };
  // O limite e de CALENDARIO (devolucao a 00:00 de SP do 15o dia, o `fimDaPromocao`): em milissegundos recusaria a
  // promocao padrao que nao comeca exatamente a 00:00.
  if (termino.getTime() > fimDaPromocao(comeco).getTime()) return { ok: false, motivo: `dura mais de ${DIAS_MAXIMOS} dias` };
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

/**
 * O que a acao "criar promocao" aceita da tela: so os campos que a janela manda. `tipoML`, `campanhaId` e
 * `mlBancaPercentual` ficam de fora de proposito: um % do ML forjado baixaria o piso e um `campanhaId` forjado pularia a
 * regra dos 5%. A campanha entra pelo `entrarNaCampanha`, que le os tres da `CampanhaML` gravada.
 */
export function entradaDaTela(entrada) {
  const dados = entrada ?? {};
  return {
    produtoId: String(dados.produtoId ?? ""),
    grupo: dados.grupo,
    anuncioId: dados.anuncioId ?? undefined,
    precoPromocional: dados.precoPromocional,
    inicio: dados.inicio ?? undefined,
    fim: dados.fim ?? undefined,
  };
}
