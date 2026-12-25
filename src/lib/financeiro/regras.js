import { emDinheiro } from "../dinheiro.js";
import { diasEntre } from "../propostas/regras.js";

/**
 * Regras das contas a receber (spec 2026-12-25-contas-a-receber-design.md, secoes 4, 7 e 8). So contas, sem banco: a
 * tela importa daqui no navegador, e o servidor, o MCP e o Telegram leem as MESMAS contas.
 *
 * Entradas do Prisma entram como vem: dinheiro em Decimal e coluna DATE como Date a 00:00 UTC. O dia de uma coluna DATE
 * e o dia UTC dela, nunca convertido para Sao Paulo (voltaria um dia). `hoje` e sempre "AAAA-MM-DD" de Sao Paulo, de
 * quem chama (`hojeEmSaoPaulo`).
 */

/** Dinheiro em centavos inteiros: somar ponto flutuante perde o centavo, e aqui ele decide se a conta esta quitada. */
export const centavos = (valor) => Math.round(Number(valor ?? 0) * 100);

/** "AAAA-MM-DD" de um texto ou Date; nulo quando nao e uma data de verdade ("2027-02-30" nao e). */
function diaDe(data) {
  const texto = data instanceof Date ? (Number.isNaN(data.getTime()) ? "" : data.toISOString().slice(0, 10)) : String(data ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(texto)) return null;
  const lida = new Date(`${texto}T00:00:00Z`);
  return !Number.isNaN(lida.getTime()) && lida.toISOString().slice(0, 10) === texto ? texto : null;
}

export const numeroDaConta = (numero, tipo = "RECEBER") => `${tipo === "PAGAR" ? "CP" : "CR"}-${String(numero).padStart(4, "0")}`;

const faltaEmCentavos = (conta) => Math.max(0, centavos(conta.valor) - centavos(conta.valorBaixado));

export const falta = (conta) => faltaEmCentavos(conta) / 100;

// So quem a loja cobra fica "Atrasada": ML e Loja Integrada vencidas esperam o intermediario, e um vermelho ali faria o
// dono parar de confiar na tela (o dinheiro pode ja ter entrado e a leitura ainda nao).
const ESPERA_DO_GRUPO = {
  MERCADO_LIVRE: ["AGUARDANDO_LIBERACAO", "Aguardando liberação"],
  LOJA_INTEGRADA: ["AGUARDANDO_REPASSE", "Aguardando repasse"],
};

/**
 * `dias` = hoje menos o vencimento: positivo e atraso, zero e hoje, negativo e o que falta para vencer.
 * `tom` e a cor do ponto: vermelho, ambar, cinza, azul ou verde.
 */
export function situacaoDaConta(conta, hoje) {
  const dias = diasEntre(diaDe(conta.vencimento), hoje);
  const como = (chave, texto, tom) => ({ chave, texto, tom, dias });

  if (conta.status === "CANCELADA") return como("CANCELADA", "Cancelada", "cinza");
  if (conta.status === "QUITADA") return como("RECEBIDA", "Recebida", "verde");

  const parcial = conta.status === "PARCIAL";
  if (dias > 0) {
    const espera = ESPERA_DO_GRUPO[conta.grupo];
    if (espera) return como(...espera, "ambar");
    return como("ATRASADA", parcial ? "Atrasada (parcial)" : "Atrasada", "vermelho");
  }
  if (parcial) return como("PARCIAL", "Parcial", "azul");
  if (dias === 0) return como("VENCE_HOJE", "Vence hoje", "ambar");
  return como("A_VENCER", "A vencer", "cinza");
}

/** O mesmo dia `meses` depois; mes curto fica no ultimo dia (31/01 + 1 = 28/02, e o seguinte volta ao 31). */
function mesesDepois(dia, meses) {
  const [ano, mes, doMes] = dia.split("-").map(Number);
  const ultimo = new Date(Date.UTC(ano, mes + meses, 0)).getUTCDate();
  return new Date(Date.UTC(ano, mes - 1 + meses, Math.min(doMes, ultimo))).toISOString().slice(0, 10);
}

// Campo vazio e uma parcela; zero digitado nao vira uma em silencio, e recusado.
const quantasParcelas = (parcelas) => Number(parcelas === "" || parcelas == null ? 1 : parcelas);

/** Parcelas mensais da conta digitada a mao; o resto dos centavos vai na ultima, para a soma fechar o total. */
export function parcelasManuais({ valor, parcelas, primeiroVencimento }) {
  const quantas = quantasParcelas(parcelas);
  const total = centavos(valor);
  const cada = Math.floor(total / quantas);
  const primeiro = diaDe(primeiroVencimento);
  return Array.from({ length: quantas }, (_, i) => ({
    parcela: i + 1,
    valor: (i === quantas - 1 ? total - cada * (quantas - 1) : cada) / 100,
    vencimento: mesesDepois(primeiro, i),
  }));
}

const MAXIMO_DE_PARCELAS = 60;
const MAXIMO_DA_DESCRICAO = 200;
const VALOR_ZERADO = "Informe um valor maior que zero.";

export function validarContaManual(dados) {
  const erros = {};
  const total = centavos(dados.valor);
  const quantas = quantasParcelas(dados.parcelas);
  const parcelasValidas = Number.isInteger(quantas) && quantas >= 1 && quantas <= MAXIMO_DE_PARCELAS;

  if (!dados.clienteId && !String(dados.nome ?? "").trim()) erros.nome = "Informe o cliente ou o nome.";
  if (!(total > 0)) erros.valor = VALOR_ZERADO;
  else if (parcelasValidas && total < quantas) erros.valor = "O valor é pequeno demais para tantas parcelas.";
  if (!diaDe(dados.primeiroVencimento ?? dados.vencimento)) erros.vencimento = "Informe um vencimento válido.";
  if (!parcelasValidas) erros.parcelas = `Informe de 1 a ${MAXIMO_DE_PARCELAS} parcelas.`;
  if (String(dados.descricao ?? "").trim().length > MAXIMO_DA_DESCRICAO) {
    erros.descricao = `A descrição tem no máximo ${MAXIMO_DA_DESCRICAO} caracteres.`;
  }
  return { ok: Object.keys(erros).length === 0, erros };
}

export function validarBaixa({ valor, data }, conta, hoje) {
  const recusa = (erro) => ({ ok: false, erro });
  if (conta.status === "CANCELADA") return recusa("A conta está cancelada.");
  const pedido = centavos(valor);
  if (!(pedido > 0)) return recusa(VALOR_ZERADO);
  if (pedido > faltaEmCentavos(conta)) return recusa(`O valor passa do que falta (${emDinheiro(falta(conta))}).`);
  const dia = diaDe(data);
  if (!dia) return recusa("Informe a data do recebimento.");
  if (dia > hoje) return recusa("A data não pode ser no futuro.");
  return { ok: true, erro: null };
}

/**
 * Os numeros do topo, pelo que FALTA de cada conta aberta ou parcial. "Proximos 7 dias" comeca amanha: o de hoje ja tem
 * o numero dele. "Recebido no mes" sai das baixas, no banco.
 */
export function totaisDoTopo(contas, hoje) {
  const somas = { atrasadas: [0, 0], hoje: [0, 0], seteDias: [0, 0], aReceber: [0, 0] };
  const somar = (chave, valor) => {
    somas[chave][0] += valor;
    somas[chave][1] += 1;
  };

  for (const conta of contas) {
    if (conta.status !== "ABERTA" && conta.status !== "PARCIAL") continue;
    const valor = faltaEmCentavos(conta);
    const { chave, dias } = situacaoDaConta(conta, hoje);
    somar("aReceber", valor);
    if (chave === "ATRASADA") somar("atrasadas", valor);
    if (dias === 0) somar("hoje", valor);
    if (dias < 0 && dias >= -7) somar("seteDias", valor);
  }

  return Object.fromEntries(Object.entries(somas).map(([chave, [valor, n]]) => [chave, { valor: valor / 100, n }]));
}
