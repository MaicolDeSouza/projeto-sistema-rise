import { centavos, erroDoValor } from "../regras.js";

/**
 * Regras da fatura do cartao (spec 2026-12-25-contas-a-pagar-design.md, secao 6.2). Sem banco: a tela usa as mesmas contas.
 *
 * Tudo em texto "AAAA-MM-DD" e numero de ano, mes e dia. `Date` local mudaria o dia conforme o fuso da maquina, e um dia
 * de diferenca no fechamento joga a compra para a fatura errada.
 */

const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const doisDigitos = (numero) => String(numero).padStart(2, "0");
const textoDoMes = (ano, mes) => `${ano}-${doisDigitos(mes)}`;
const partesDoMes = (mes) => mes.split("-").map(Number);

function somarMeses(mes, quantos) {
  const [ano, numero] = partesDoMes(mes);
  const total = ano * 12 + (numero - 1) + quantos;
  return textoDoMes(Math.floor(total / 12), (total % 12) + 1);
}

export const mesSeguinte = (mes) => somarMeses(mes, 1);

export function ultimoDiaDoMes(ano, mes) {
  if (mes === 2) return ano % 4 === 0 && (ano % 100 !== 0 || ano % 400 === 0) ? 29 : 28;
  return [4, 6, 9, 11].includes(mes) ? 30 : 31;
}

/** O dia pedido naquele mes; dia 31 em mes curto e o ultimo dia dele. */
export const diaNoMes = (ano, mes, dia) => `${textoDoMes(ano, mes)}-${doisDigitos(Math.min(dia, ultimoDiaDoMes(ano, mes)))}`;

/** Em que fatura do cartao a compra de `dia` cai; `mesesAFrente` e o da parcela (a 2a cai na fatura seguinte a da 1a). */
export function faturaDaData(dia, { diaDoFechamento, diaDoVencimento }, mesesAFrente = 0) {
  const mesDaCompra = dia.slice(0, 7);
  // No proprio dia do fechamento a compra ainda entra.
  const fechou = dia > diaNoMes(...partesDoMes(mesDaCompra), diaDoFechamento);
  const mesDoFechamento = somarMeses(mesDaCompra, (fechou ? 1 : 0) + mesesAFrente);
  const mesDaFatura = diaDoVencimento > diaDoFechamento ? mesDoFechamento : mesSeguinte(mesDoFechamento);
  return {
    mesDaFatura,
    vencimento: diaNoMes(...partesDoMes(mesDaFatura), diaDoVencimento),
    fechamento: diaNoMes(...partesDoMes(mesDoFechamento), diaDoFechamento),
  };
}

/** "2027-01" -> "jan/2027". */
export function mesPorExtenso(mesDaFatura) {
  const [ano, mes] = partesDoMes(mesDaFatura);
  return `${MESES[mes - 1]}/${ano}`;
}

export function descricaoDaFatura(mesDaFatura, quantas) {
  return `Fatura ${mesPorExtenso(mesDaFatura)} · ${quantas} ${quantas === 1 ? "compra" : "compras"}`;
}

const resultado = (erros) => ({ ok: Object.keys(erros).length === 0, erros });
const diaValido = (dia) => Number.isInteger(dia) && dia >= 1 && dia <= 31;

/** O cartao tem so nome e os dois dias: numero, validade e codigo nunca entram no Rise. */
export function validarCartao({ nome, diaDoFechamento, diaDoVencimento }) {
  const erros = {};
  const texto = String(nome ?? "").trim();
  if (!texto) erros.nome = "Informe o nome do cartão.";
  else if (texto.length > 40) erros.nome = "O nome do cartão tem no máximo 40 caracteres.";
  if (!diaValido(diaDoFechamento)) erros.diaDoFechamento = "Informe um dia de 1 a 31.";
  if (!diaValido(diaDoVencimento)) erros.diaDoVencimento = "Informe um dia de 1 a 31.";
  return resultado(erros);
}

/** O ajuste da fatura (anuidade, IOF, estorno): negativo abate. */
export function validarAjuste({ descricao, valor, categoriaId }) {
  const erros = {};
  const texto = String(descricao ?? "").trim();
  if (!texto) erros.descricao = "Informe a descrição.";
  else if (texto.length > 120) erros.descricao = "A descrição tem no máximo 120 caracteres.";
  if (!centavos(valor)) erros.valor = "Informe um valor diferente de zero.";
  else if (erroDoValor(Math.abs(valor))) erros.valor = erroDoValor(Math.abs(valor));
  if (!categoriaId) erros.categoriaId = "Escolha a categoria.";
  return resultado(erros);
}

/** Por que a conta nao sai da fatura; null = sai. */
export function porQueNaoSaiDaFatura(conta, fatura) {
  if (fatura.status === "QUITADA") return "A fatura já está paga.";
  return conta.origem === "AJUSTE" ? "Ajuste não sai da fatura: exclua o ajuste." : null;
}
