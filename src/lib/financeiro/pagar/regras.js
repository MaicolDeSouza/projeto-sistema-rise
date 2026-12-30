import { numeroDoPedido } from "../../compras/regras.js";
import { emDinheiro } from "../../dinheiro.js";
import { dataISO, diasEntre } from "../../propostas/regras.js";
import { centavos, diaDe, erroDoValor, errosDeTamanho, numeroDaConta } from "../regras.js";

/**
 * Regras das contas a pagar (spec 2026-12-25-contas-a-pagar-design.md, secoes 5, 8 e 9). Sem banco: a tela importa daqui
 * no navegador, e o servidor, o MCP e o Telegram leem as MESMAS contas.
 *
 * As entradas do Prisma entram como vem (Decimal e coluna DATE a 00:00 UTC); `hoje` e sempre "AAAA-MM-DD" de Sao Paulo,
 * de quem chama (`hojeEmSaoPaulo`).
 */

export const numeroDaContaAPagar = (numero) => numeroDaConta(numero, "PAGAR");

// A compra acabou (ou a parcela deixou de existir) com dinheiro ja pago: o que se cobra e do fornecedor, nao da loja.
const AVISOS_QUE_ENCERRAM = new Set(["pedirDevolucao", "parcelaSobrou", "conferirReembolso"]);

export const contaEncerrada = (conta) => AVISOS_QUE_ENCERRAM.has(conta.aviso?.tipo);

/** O dinheiro dela saiu no pagamento da fatura: a conta de dentro nao tem pagamento proprio. */
export const pagaPelaFatura = (conta) => conta.status === "QUITADA" && Boolean(conta.faturaId);

// A cancelada tambem nao deve nada, como no receber.
const faltaEmCentavos = (conta) =>
  conta.status === "CANCELADA" || contaEncerrada(conta) || pagaPelaFatura(conta) ? 0 : Math.max(0, centavos(conta.valor) - centavos(conta.valorPago));

export const faltaAPagar = (conta) => faltaEmCentavos(conta) / 100;

/**
 * O status pelo que ja foi pago. A encerrada fica paga enquanto houver pagamento e cancelada quando o ultimo se desfaz:
 * nunca volta a ser devida. Cancelada a mao e na fatura sao decididas por quem chama, nao passam por aqui.
 */
export function statusPeloPago({ origem, valor, valorPago, aviso = null }) {
  const pago = centavos(valorPago);
  // Zerada por um credito, a fatura continua recebendo compra: ninguem a pagou.
  if (origem === "FATURA" && pago === 0) return "ABERTA";
  if (contaEncerrada({ aviso })) return pago > 0 ? "QUITADA" : "CANCELADA";
  if (pago >= centavos(valor)) return "QUITADA";
  return pago > 0 ? "PARCIAL" : "ABERTA";
}

/** Por que a conta nao entra no lote; null = entra. A tela apaga a caixa com a mesma frase que o servidor recusa. */
export function porQueNaoEntraNoLote(conta) {
  if (conta.status === "QUITADA") return "A conta já está paga.";
  if (conta.moeda === "USD") return "Conta em dólar não entra no lote.";
  // Fechada, a recusa certa e a do pagamento.
  return conta.valorAConfirmar && conta.status !== "CANCELADA" ? "Confirme o valor antes de pagar em lote." : null;
}

/** Por que o valor e o vencimento desta conta (com `pagamentos`) nao mudam a mao; null = mudam. */
export function porQueOValorNaoMuda(conta) {
  if (contaEncerrada(conta)) return "A conta está encerrada: não há mais nada a pagar dela.";
  if (pagaPelaFatura(conta)) return "A fatura desta compra já está paga.";
  // A entrada que o pedido pagou sozinho: solta dele, o pagamento automatico ficaria preso, porque nao se desfaz a mao.
  const daEntrada = conta.parcela === 0 || conta.parcela === "Entrada";
  const automatica = daEntrada && conta.pagamentos?.some((pagamento) => pagamento.automatico && !pagamento.desfeitoEm);
  return automatica ? "A entrada segue o pedido: mude no pedido de compra." : null;
}

/** Por que a conta cancelada nao volta; null = pode. O pedido de compra ainda decide depois (`reabrirContaAPagar`). */
export function erroDaReabertura(conta) {
  if (conta.status !== "CANCELADA") return "A conta não está cancelada.";
  // A que a sincronizacao cancelou volta sozinha se o pedido voltar a pedi-la.
  return conta.canceladaAMao ? null : "Só a conta cancelada à mão pode ser reaberta.";
}

/**
 * `dias` = hoje menos o vencimento: positivo e atraso. Atrasada e vence hoje ganham de parcial e de a confirmar, porque
 * sao o que pede acao primeiro. `tom` e a cor do ponto.
 */
export function situacaoDaContaAPagar(conta, hoje) {
  const dias = diasEntre(diaDe(conta.vencimento), hoje);
  const como = (chave, texto, tom) => ({ chave, texto, tom, dias });

  if (conta.status === "CANCELADA") return como("CANCELADA", "Cancelada", "cinza");
  if (conta.status === "QUITADA") return como("PAGA", "Paga", "verde");
  // Quem vence e a fatura: a de dentro nunca atrasa.
  if (conta.status === "NA_FATURA") return como("NA_FATURA", "Na fatura", "cinza");
  if (dias > 0) return como("ATRASADA", "Atrasada", "vermelho");
  if (dias === 0) return como("VENCE_HOJE", "Vence hoje", "ambar");
  if (conta.valorAConfirmar) return como("A_CONFIRMAR", "A confirmar", "ambar");
  if (conta.status === "PARCIAL") return como("PARCIAL", "Parcial", "azul");
  return como("A_VENCER", "A vencer", "cinza");
}

const MAXIMO_DE_PARCELAS = 60;

const MAXIMO_DE_PRAZOS = 12;

/** "28/35/42" -> [28, 35, 42], em ordem e sem repetir; vazio -> []; o que nao serve -> { erro }. */
export function prazosDoTexto(texto) {
  const limpo = String(texto ?? "").trim();
  if (!limpo) return [];
  const partes = limpo.split(/[/,\s]+/).filter(Boolean);
  if (partes.length === 0 || partes.some((parte) => !/^\d+$/.test(parte))) return { erro: "Prazos: use dias separados por barra, como 28/35/42." };
  const prazos = [...new Set(partes.map(Number))].sort((a, b) => a - b);
  if (prazos.at(-1) > 365) return { erro: "Prazos: cada um vai de 0 a 365 dias." };
  return prazos.length > MAXIMO_DE_PRAZOS ? { erro: `Prazos: use até ${MAXIMO_DE_PRAZOS}.` } : prazos;
}

/** A conta digitada. Os nomes dos campos sao os de `parcelasManuais`, que divide as parcelas depois. */
export function validarContaManual(dados) {
  const erros = {};
  // Campo vazio e uma parcela; zero digitado e recusado.
  const quantas = Number(dados.parcelas === "" || dados.parcelas == null ? 1 : dados.parcelas);
  const parcelasValidas = Number.isInteger(quantas) && quantas >= 1 && quantas <= MAXIMO_DE_PARCELAS;

  if (!dados.fornecedorId && !String(dados.nome ?? "").trim()) erros.nome = "Informe o fornecedor ou o nome.";
  if (!dados.categoriaId) erros.categoria = "Escolha a categoria.";
  const erroNoValor = erroDoValor(dados.valor);
  if (erroNoValor) erros.valor = erroNoValor;
  else if (parcelasValidas && centavos(dados.valor) < quantas) erros.valor = "O valor é pequeno demais para tantas parcelas.";
  if (!diaDe(dados.primeiroVencimento)) erros.vencimento = "Informe um vencimento válido.";
  if (!parcelasValidas) erros.parcelas = `Informe de 1 a ${MAXIMO_DE_PARCELAS} parcelas.`;
  Object.assign(erros, errosDeTamanho(dados));
  return { ok: Object.keys(erros).length === 0, erros };
}

/** `valor` e o que ABATE da conta; juros e desconto so mudam o que sai do banco. */
export function validarPagamento({ valor, juros = 0, desconto = 0, data }, conta, hoje) {
  const recusa = (erro) => ({ ok: false, erro });
  if (conta.status === "CANCELADA") return recusa("A conta está cancelada.");
  if (conta.status === "NA_FATURA") return recusa("Esta conta é paga pela fatura do cartão.");
  const pedido = centavos(valor);
  if (!(pedido > 0)) return recusa("Informe um valor maior que zero.");
  // Negado de `>=` para o texto que nao vira numero ser recusado junto.
  if (!(centavos(juros) >= 0 && centavos(desconto) >= 0)) return recusa("Juros e desconto não podem ser negativos.");
  if (pedido > faltaEmCentavos(conta)) return recusa(`O valor passa do que falta (${emDinheiro(faltaAPagar(conta))}).`);
  // Juros nao tem a falta como teto: sem limite, o total que sai do banco estouraria a coluna.
  if (centavos(juros) > 0 && erroDoValor(juros)) return recusa("O valor de juros é alto demais.");
  if (centavos(desconto) > pedido) return recusa("O desconto não pode passar do valor.");
  const dia = diaDe(data);
  if (!dia) return recusa("Informe a data do pagamento.");
  if (dia > hoje) return recusa("A data não pode ser no futuro.");
  return { ok: true, erro: null };
}

/** O que sai do banco em reais. */
export const saiDoBanco = ({ valor, juros = 0, desconto = 0 }) => (centavos(valor) + centavos(juros) - centavos(desconto)) / 100;

/** Os numeros do topo, pelo que FALTA de cada conta aberta ou parcial. "Sete dias" comeca amanha: hoje tem o seu. */
export function totaisDoTopoAPagar(contas, hoje) {
  const somas = { atrasadas: [0, 0], hoje: [0, 0], seteDias: [0, 0], aPagar: [0, 0] };
  const somar = (chave, valor) => {
    somas[chave][0] += valor;
    somas[chave][1] += 1;
  };

  for (const conta of contas) {
    if (conta.status !== "ABERTA" && conta.status !== "PARCIAL") continue;
    const valor = faltaEmCentavos(conta);
    const { dias } = situacaoDaContaAPagar(conta, hoje);
    somar("aPagar", valor);
    if (dias > 0) somar("atrasadas", valor);
    if (dias === 0) somar("hoje", valor);
    if (dias < 0 && dias >= -7) somar("seteDias", valor);
  }

  return Object.fromEntries(Object.entries(somas).map(([chave, [valor, n]]) => [chave, { valor: valor / 100, n }]));
}

/** A conta como sai do servidor, para a tela e o MCP: Decimal e Date nao passam do servidor para o navegador. */
export function contaAPagarParaTela(conta, hoje) {
  return {
    id: conta.id,
    numero: conta.numero,
    codigo: numeroDaContaAPagar(conta.numero),
    origem: conta.origem,
    status: conta.status,
    credor: conta.nomeDoCredor,
    fornecedorId: conta.fornecedorId,
    pedido: conta.pedidoDeCompra ? { id: conta.pedidoDeCompra.id, numero: conta.pedidoDeCompra.numero } : null,
    descricao: conta.descricao,
    categoriaId: conta.categoriaId,
    // As categorias de verdade estao nas compras de dentro.
    categoria: conta.origem === "FATURA" ? "(várias)" : conta.categoria?.nome ?? null,
    cartaoId: conta.cartaoId,
    cartao: conta.cartao?.nome ?? null,
    // A cancelada guarda o `faturaId` so para poder voltar.
    faturaId: conta.status === "CANCELADA" ? null : conta.faturaId,
    mesDaFatura: conta.mesDaFatura,
    fatura: conta.fatura && conta.status !== "CANCELADA" ? { id: conta.fatura.id, codigo: numeroDaContaAPagar(conta.fatura.numero) } : null,
    /** Quantas linhas a fatura tem dentro; nulo nas outras contas. */
    compras: conta.origem === "FATURA" ? conta._count?.contasDaFatura ?? 0 : null,
    // A entrada do pedido e a parcela 0, fora da contagem das parcelas.
    parcela: conta.parcela === 0 ? "Entrada" : `${conta.parcela}/${conta.parcelas}`,
    moeda: conta.moeda,
    valor: Number(conta.valor),
    valorPago: Number(conta.valorPago),
    falta: faltaAPagar(conta),
    valorAConfirmar: conta.valorAConfirmar,
    vencimento: dataISO(conta.vencimento),
    vencimentoOriginal: dataISO(conta.vencimentoOriginal),
    forma: conta.forma,
    documento: conta.documento,
    observacoes: conta.observacoes,
    editadaAMao: conta.editadaAMao,
    canceladaAMao: conta.canceladaAMao,
    motivoDoCancelamento: conta.motivoDoCancelamento,
    quitadaEm: conta.quitadaEm ? new Date(conta.quitadaEm).toISOString() : null,
    situacao: situacaoDaContaAPagar(conta, hoje),
    temAnexo: (conta.anexos?.length ?? conta._count?.anexos ?? 0) > 0,
    aviso: conta.aviso ?? null,
  };
}

/** O pagamento como sai do servidor. `valor` e o que abateu da conta; `valorEmReais`, o que saiu do banco. */
export const pagamentoAPagarParaTela = (pagamento) => ({
  id: pagamento.id,
  valor: Number(pagamento.valor),
  juros: Number(pagamento.juros),
  desconto: Number(pagamento.desconto),
  valorEmReais: Number(pagamento.valorEmReais),
  data: dataISO(pagamento.data),
  forma: pagamento.forma,
  contaBancariaId: pagamento.contaBancariaId,
  contaBancaria: pagamento.contaBancaria?.nome ?? null,
  automatico: pagamento.automatico,
  observacao: pagamento.observacao,
  criadoPor: pagamento.criadoPor,
  criadoEm: new Date(pagamento.criadoEm).toISOString(),
  desfeitoEm: pagamento.desfeitoEm ? new Date(pagamento.desfeitoEm).toISOString() : null,
  desfeitoPor: pagamento.desfeitoPor,
});

const PORQUE_CANCELA = { RASCUNHO: "está em Rascunho", CANCELADO: "foi cancelado", SEM_PARCELA: "não tem mais esta parcela" };

/**
 * O que acontece com a conta ao desfazer o pagamento de `valor`, dito antes do clique. A de pedido que perde o ultimo pagamento
 * volta a segui-lo, e o servidor ja leu no que isso da (`seDesfizer`).
 */
export function efeitoDoDesfazer(conta, valor) {
  const { seDesfizer } = conta;
  const pedido = conta.pedido && numeroDoPedido(conta.pedido.numero);
  if (seDesfizer?.status === "CANCELADA") return `A conta será cancelada, porque o pedido ${pedido} ${PORQUE_CANCELA[seDesfizer.motivo]}.`;
  if (seDesfizer && seDesfizer.valor !== conta.valor) return `A conta volta a dever ${emDinheiro(seDesfizer.valor)}, o valor de agora no pedido ${pedido}.`;
  if (contaEncerrada(conta)) return conta.valorPago > valor ? "A conta continua encerrada, pelos outros pagamentos." : "Sem outro pagamento, a conta fica cancelada.";
  return `A conta volta a dever ${emDinheiro(conta.falta + valor)}.`;
}

/** O alerta ao pagar uma conta cujo pedido mudou depois de `numeros` (outras contas dele) serem pagas. Avisa, nao impede. */
export function alertaDoPedidoQueMudou(pedido, numeros) {
  const codigos = new Intl.ListFormat("pt-BR").format(numeros.map(numeroDaContaAPagar));
  const quais = numeros.length === 1 ? "outra conta dele ser paga" : "outras contas dele serem pagas";
  return `O pedido ${numeroDoPedido(pedido)} mudou depois de ${quais} (${codigos}). Confira antes de pagar.`;
}

/** Os alertas das contas que vao ser pagas juntas: `[{ texto, contas }]`, cada frase uma vez com as contas dela. */
export function juntarAlertas(contas, nomeDe = ({ codigo }) => codigo) {
  const porTexto = new Map();
  for (const conta of contas) {
    if (conta.alertaDoPedido) porTexto.set(conta.alertaDoPedido, [...(porTexto.get(conta.alertaDoPedido) ?? []), nomeDe(conta)]);
  }
  return [...porTexto].map(([texto, nomes]) => ({ texto, contas: nomes }));
}

// Semeadas com id fixo: as contas que o Rise cria sozinho entram nelas.
const CATEGORIAS_DO_AUTOMATICO = new Set(["mercadoria", "frete", "taxas", "outras"]);

/** Por que a categoria nao pode ser desativada; null = pode. */
export const porQueACategoriaNaoDesativa = (id) => (CATEGORIAS_DO_AUTOMATICO.has(id) ? "Esta categoria é usada pelas contas automáticas." : null);
