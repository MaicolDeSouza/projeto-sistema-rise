import { porQueNaoEntraNoLote } from "@/lib/financeiro/pagar/regras";

/** O que a tela de Contas a pagar reparte entre a tabela, o pe e os botoes do cabecalho. Puro: sem React e sem as acoes. */

/** Enquanto a janela de um botao nao existe, ele fica a vista, apagado, com isto na dica. */
export const SEM_JANELA = "Em breve";
export const SEM_ACESSO_PARA_PAGAR = "Você não tem acesso para pagar contas.";

export const podeSerPaga = (conta) => (conta.status === "ABERTA" || conta.status === "PARCIAL") && conta.falta > 0;

/** A que da para marcar. A de valor a confirmar e a em dolar so se pagam sozinhas, pelo botao da linha. */
export const entraNoLote = (conta) => podeSerPaga(conta) && !porQueNaoEntraNoLote(conta);

/** Por que os botoes de pagar estao apagados para esta pessoa; null = pode. */
export const porQueNaoPaga = (acesso, aoPagar) => (!acesso.pagar ? SEM_ACESSO_PARA_PAGAR : aoPagar ? null : SEM_JANELA);
