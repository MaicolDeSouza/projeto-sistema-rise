import { emDinheiro } from "@/lib/dinheiro";
import { contaEncerrada, faltaAPagar, porQueNaoEntraNoLote, validarPagamento } from "@/lib/financeiro/pagar/regras";
import { numeroDoPedido } from "@/lib/compras/regras";

import { valorDoCampo } from "../contasDaJanela";

/** O que a tela e as janelas de Contas a pagar repartem. Puro: sem React e sem as acoes. */

export const SEM_ACESSO_PARA_PAGAR = "Você não tem acesso para pagar contas.";
export const SEM_ACESSO_PARA_EDITAR = "Você pode ver as contas, mas não editar.";
export const SEM_ACESSO_PARA_CANCELAR = "Você não tem acesso para cancelar nem reabrir contas.";

export const podeSerPaga = (conta) => (conta.status === "ABERTA" || conta.status === "PARCIAL") && conta.falta > 0;

/** A que da para marcar. A de valor a confirmar e a em dolar so se pagam sozinhas, pelo botao da linha. */
export const entraNoLote = (conta) => podeSerPaga(conta) && !porQueNaoEntraNoLote(conta);

/** Por que a conta aparece riscada na janela do lote; null = entra. */
export const porQueFicaDeFora = (conta) => porQueNaoEntraNoLote(conta) ?? (podeSerPaga(conta) ? null : "Não há nada a pagar nesta conta.");

/** Por que os botoes de pagar estao apagados para esta pessoa; null = pode. */
export const porQueNaoPaga = (acesso) => (acesso.pagar ? null : SEM_ACESSO_PARA_PAGAR);

/** O dinheiro da conta; o "~" diz que ainda nao se sabe o valor certo. */
export const dinheiroDa = (conta, valor) => `${conta.valorAConfirmar ? "~" : ""}${emDinheiro(valor, { currency: conta.moeda })}`;

/** De que conta se trata, numa linha: "PC-0073 parcela 1/3", "PC-0073 entrada", "Conserto do ar". */
export function deQueConta({ pedido, descricao, parcela }) {
  const qual = parcela === "Entrada" ? "entrada" : parcela === "1/1" ? null : `parcela ${parcela}`;
  return [pedido ? numeroDoPedido(pedido.numero) : descricao, qual].filter(Boolean).join(" ");
}

/** A conta a confirmar como ela fica com o valor digitado: e contra ele que o pagamento e conferido, aqui e no servidor. */
export function comValorConfirmado(conta, confirmado) {
  if (!conta.valorAConfirmar || !(confirmado > 0)) return conta;
  const nova = { ...conta, valor: confirmado };
  return { ...nova, falta: faltaAPagar(nova) };
}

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

const NAO_ENTENDI = { valorDaConta: "o valor da conta", valor: "o valor", juros: "os juros", desconto: "o desconto" };

/** Os campos de dinheiro da janela de pagamento, ja numeros. Juros e desconto em branco sao zero. */
export const numerosDoPagamento = (campos) => ({ valor: valorDoCampo(campos.valor), juros: valorDoCampo(campos.juros) ?? 0, desconto: valorDoCampo(campos.desconto) ?? 0 });

/** Por que "Registrar pagamento" esta apagado; null = pode. */
export function porQueNaoRegistra(campos, conta, hoje) {
  if (conta.status === "QUITADA") return "Esta conta já está paga.";
  const ilegivel = Object.keys(NAO_ENTENDI).find((campo) => campos[campo].trim() && valorDoCampo(campos[campo]) === null);
  if (ilegivel) return `Não entendi ${NAO_ENTENDI[ilegivel]}. Escreva como 1.234,56.`;
  const confirmado = valorDoCampo(campos.valorDaConta);
  if (conta.valorAConfirmar && !(confirmado > 0)) return "Informe o valor da conta: o de agora é uma estimativa.";
  return validarPagamento({ ...numerosDoPagamento(campos), data: campos.data }, comValorConfirmado(conta, confirmado), hoje).erro;
}
