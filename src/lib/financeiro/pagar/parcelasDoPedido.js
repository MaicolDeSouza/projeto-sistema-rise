import { numeroDoPedido, totaisDoPedido } from "../../compras/regras.js";
import { emDinheiro } from "../../dinheiro.js";
import { hojeEmSaoPaulo, somarDias } from "../../propostas/regras.js";
import { centavos, diaDe } from "../regras.js";

/**
 * As parcelas de um pedido de compra e as contas que ele DEVERIA ter (spec 2026-12-25-contas-a-pagar-design.md, secoes 4
 * e 6.1). So contas, sem banco: a tela do pedido importa daqui no navegador. Quem compara com as contas gravadas e
 * escreve e `doPedidoDeCompra.js`.
 */

const GERAM_CONTA = new Set(["ENVIADO", "PARCIAL", "FINALIZADO"]);
export const DESFAZEM_CONTA = new Set(["RASCUNHO", "CANCELADO"]);
const FORMAS = { PIX: "Pix", BOLETO: "Boleto", CARTAO: "Cartão" };
const AVISOS = {
  semPrazo: "Complete a forma e o vencimento.",
  semForma: "Complete a forma de pagamento.",
  dolarEstimado: "Fornecedor em dólar: valor em reais estimado pelo pedido.",
  cartaoSemFatura: "Compra no cartão: escolha o cartão no pedido.",
};

// O envio e um instante: perto da meia-noite o dia em UTC ja e o seguinte ao da loja.
const diaDoEnvio = (enviadoEm) => (enviadoEm ? hojeEmSaoPaulo(new Date(enviadoEm)) : null);

const temValor = (linha) => linha.valor !== null && linha.valor !== undefined && linha.valor !== "";

/** A data fixa; senao o envio mais o prazo. Nulo enquanto o pedido nao foi enviado e a linha nao tem data fixa. */
function vencimentoDaLinha(linha, envio) {
  const fixo = diaDe(linha.vencimento);
  if (fixo) return fixo;
  return envio ? somarDias(envio, Number(linha.dias) || 0) : null;
}

/**
 * As parcelas pelas linhas do pedido, sem a entrada. Somam exatamente o total menos a entrada; o que nao fecha volta
 * como erro, que o Salvar do pedido mostra, com a `soma` digitada e a `diferenca` (positiva = falta). Sem linhas, ou com a entrada cobrindo tudo, nao ha parcela.
 */
export function parcelasDoPedido({ total, entrada, linhas = [], enviadoEm }) {
  const recusa = (erro) => ({ ok: false, erro, parcelas: [] });
  const resto = centavos(total) - centavos(entrada);
  if (resto < 0) return recusa("A entrada passa do total do pedido.");

  const ordenadas = linhas
    .map((linha, i) => ({ ...linha, parcela: linha.parcela ?? i + 1 }))
    .sort((a, b) => a.parcela - b.parcela);
  const digitado = ordenadas.filter(temValor).reduce((soma, linha) => soma + centavos(linha.valor), 0);
  const semValor = ordenadas.filter((linha) => !temValor(linha));
  if (ordenadas.length === 0 || (resto === 0 && digitado === 0 && semValor.length === ordenadas.length)) {
    return { ok: true, parcelas: [] };
  }

  const sobra = resto - digitado;
  const cada = semValor.length ? Math.floor(sobra / semValor.length) : 0;
  const fecha = semValor.length ? cada >= 1 : sobra === 0;
  if (!fecha) {
    return {
      ...recusa(`As parcelas somam ${emDinheiro(digitado / 100)} e o pedido, menos a entrada, é ${emDinheiro(resto / 100)}.`),
      soma: digitado / 100,
      diferenca: sobra / 100,
    };
  }

  const envio = diaDoEnvio(enviadoEm);
  const ultimaSemValor = semValor.at(-1);
  const valorDe = (linha) => {
    if (temValor(linha)) return centavos(linha.valor);
    return linha === ultimaSemValor ? sobra - cada * (semValor.length - 1) : cada;
  };
  return {
    ok: true,
    parcelas: ordenadas.map((linha) => ({
      parcela: linha.parcela,
      valor: valorDe(linha) / 100,
      vencimento: vencimentoDaLinha(linha, envio),
      ...(linha.cartaoId && { cartaoId: linha.cartaoId }),
    })),
  };
}

/** Por que as parcelas do pedido nao fecham com o total; null = fecham. No pedido de site as linhas dizem outra coisa. */
export function erroDasParcelasDoPedido(pedido) {
  if (pedido.origem !== "RISE") return null;
  const { total } = totaisDoPedido(pedido);
  return parcelasDoPedido({ total, entrada: pedido.entrada, linhas: pedido.parcelasDoPagamento }).erro ?? null;
}

/** O pedido novo nasce com uma linha por prazo do fornecedor. */
export const linhasPelosPrazos = (prazos) => (prazos ?? []).map((dias, i) => ({ parcela: i + 1, dias }));

/**
 * O que o pedido deveria ter em Contas a pagar. `gera: false` nao manda cancelar nada: quem manda e `cancelar`. Com
 * `erro` (as linhas nao fecham) nao ha contas, e quem sincroniza nao deve mexer em nenhuma.
 *
 * `acompanhado` = o pedido ja tem conta viva. O corte so decide se contas NASCEM: tirado ou adiado depois, ele nao pode
 * deixar as que existem com o valor velho.
 */
export function contasEsperadasDoPedidoDeCompra(pedido, { fornecedor, config, acompanhado = false } = {}) {
  const envio = diaDoEnvio(pedido.enviadoEm);
  const desde = diaDe(config?.desde);
  const gera = pedido.origem === "RISE" && GERAM_CONTA.has(pedido.status) && !!envio && (acompanhado || (!!desde && envio >= desde));
  const resposta = (contas, erro = null) => ({
    gera,
    cancelar: DESFAZEM_CONTA.has(pedido.status),
    encerrar: pedido.status === "CANCELADO",
    erro,
    contas,
  });
  if (!gera) return resposta([]);

  const { total } = totaisDoPedido(pedido);
  const linhas = pedido.parcelasDoPagamento ?? [];
  const divisao = parcelasDoPedido({ total, entrada: pedido.entrada, linhas, enviadoEm: pedido.enviadoEm });
  if (!divisao.ok) return resposta([], divisao.erro);

  const entrada = centavos(pedido.entrada);
  const resto = centavos(total) - entrada;
  const semLinhas = linhas.length === 0;
  // Sem linhas o pedido vence inteiro no dia do envio; nada a criar quando a entrada ja cobriu tudo.
  const parcelas = semLinhas && resto > 0 ? [{ parcela: 1, valor: resto / 100, vencimento: envio }] : divisao.parcelas;

  // Um aviso por conta: o primeiro da lista e o que o dono precisa resolver antes dos outros.
  const chave =
    (semLinhas && (!pedido.formaPagamento || pedido.formaPagamento === "BOLETO") && "semPrazo") ||
    (!pedido.formaPagamento && "semForma") ||
    (fornecedor?.moedaLista === "USD" && "dolarEstimado") ||
    null;

  const numero = numeroDoPedido(pedido.numero);
  const noCartao = pedido.formaPagamento === "CARTAO";
  const avisoDe = (chave) => (chave ? { tipo: chave === "semForma" ? "semPrazo" : chave, texto: AVISOS[chave] } : null);
  const conta = ({ parcela, valor, vencimento, cartaoId }, mais) => ({
    parcela,
    parcelas: Math.max(1, parcelas.length),
    valor,
    vencimento,
    forma: FORMAS[pedido.formaPagamento] ?? null,
    descricao: numero,
    categoriaId: fornecedor?.categoriaDeDespesaId ?? "mercadoria",
    quitar: null,
    // Faltar so a forma e o mesmo aviso, com o texto do que falta.
    aviso: avisoDe(chave ?? (noCartao && !cartaoId ? "cartaoSemFatura" : null)),
    // A fatura sai do dia da compra e do numero da parcela, como no cartao; o vencimento da linha nao decide.
    cartao: noCartao && cartaoId ? { cartaoId, dia: envio, mesesAFrente: parcela - 1 } : null,
    ...mais,
  });

  // A entrada ja foi paga ao fazer o pedido: nasce quitada e sem nada a resolver.
  const daEntrada =
    entrada > 0
      ? [conta({ parcela: 0, valor: entrada / 100, vencimento: envio }, { descricao: `${numero} · Entrada`, quitar: { data: envio }, aviso: null, cartao: null })]
      : [];
  return resposta([...daEntrada, ...parcelas.map((p) => conta(p))]);
}
