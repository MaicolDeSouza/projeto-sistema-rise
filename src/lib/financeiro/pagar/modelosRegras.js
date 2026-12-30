import { hojeEmSaoPaulo } from "../../propostas/regras.js";
import { erroDoValor, errosDeTamanho } from "../regras.js";
import { diaNoMes, mesSeguinte } from "./faturaRegras.js";

/**
 * Regras das contas fixas: aluguel, internet, contador (spec 2026-12-25-contas-a-pagar-design.md, secao 6.4). Sem banco: a
 * janela confere com as mesmas contas.
 */

export const SITUACOES_DO_MODELO = { ATIVO: "Ativa", PAUSADO: "Pausada", ENCERRADO: "Encerrada" };
const MESES_A_FRENTE = 3;

/** O mes de `hoje` e os seguintes: "2026-12", "2027-01"... */
export function mesesDoModelo(hoje, quantos = MESES_A_FRENTE) {
  const meses = [hoje.slice(0, 7)];
  while (meses.length < quantos) meses.push(mesSeguinte(meses.at(-1)));
  return meses;
}

export const vencimentoDoModelo = (mes, dia) => diaNoMes(...mes.split("-").map(Number), dia);

const SEIS_HORAS = 6 * 60 * 60 * 1000;

/** O dia em que a rotina do worker deve rodar agora, ou null: uma vez por dia, a partir das 6h de Sao Paulo. */
export function diaDaRotina(agora, ultimoDia) {
  // Seis horas atras ja era hoje = passou das 6h.
  const hoje = hojeEmSaoPaulo(agora);
  return hoje !== ultimoDia && hojeEmSaoPaulo(new Date(agora.getTime() - SEIS_HORAS)) === hoje ? hoje : null;
}

export function validarModelo(dados) {
  const erros = {};
  const dia = Number(dados.dia);
  if (!String(dados.nome ?? "").trim()) erros.nome = "Informe o nome da conta fixa.";
  if (!dados.fornecedorId && !String(dados.nomeDoCredor ?? "").trim()) erros.credor = "Informe o fornecedor ou o nome de quem recebe.";
  if (!dados.categoriaId) erros.categoria = "Escolha a categoria.";
  if (!Number.isInteger(dia) || dia < 1 || dia > 31) erros.dia = "Informe o dia do vencimento, de 1 a 31.";
  const noValor = erroDoValor(dados.valor);
  if (noValor) erros.valor = noValor;
  const { nome, forma } = errosDeTamanho({ nome: dados.nome, forma: dados.forma });
  const { nome: credor } = errosDeTamanho({ nome: dados.nomeDoCredor });
  Object.assign(erros, nome && { nome }, forma && { forma }, credor && { credor });
  return { ok: Object.keys(erros).length === 0, erros };
}
