/**
 * O que a lista de contas a receber aceita na URL, com os nomes da tela (spec 2026-12-25-contas-a-receber-design.md, secao 7).
 * Sem imports: a pagina, os filtros no navegador e quem monta um link para ela leem daqui.
 */

export const CAMINHO_DA_LISTA = "/financeiro/receber";

/** `grupos: null` = todos. "A prazo" leva junto as contas criadas a mao: as duas o dono cobra. */
export const GRUPOS_DA_LISTA = {
  prazo: { rotulo: "A prazo", grupos: ["A_PRAZO", "OUTRO"] },
  ml: { rotulo: "Mercado Livre", grupos: ["MERCADO_LIVRE"] },
  li: { rotulo: "Loja Integrada", grupos: ["LOJA_INTEGRADA"] },
  todas: { rotulo: "Todas", grupos: null },
};

/** As chaves sao as de `FILTRO_DA_SITUACAO` (banco.js). */
export const SITUACOES_DA_LISTA = {
  abertas: "Em aberto",
  atrasadas: "Atrasadas",
  hoje: "Vencem hoje",
  seteDias: "Próximos 7 dias",
  recebidasNoMes: "Recebidas no mês",
  recebidas: "Recebidas",
  canceladas: "Canceladas",
  todas: "Todas",
};

export const GRUPO_PADRAO = "prazo";
export const SITUACAO_PADRAO = "abertas";
