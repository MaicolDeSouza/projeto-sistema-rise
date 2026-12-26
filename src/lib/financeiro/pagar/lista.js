/**
 * O que a lista de contas a pagar aceita na URL, com os nomes da tela (spec 2026-12-25-contas-a-pagar-design.md, secao 9).
 * Sem imports: a pagina, os filtros no navegador e quem monta um link para ela leem daqui.
 */

export const CAMINHO_DA_LISTA_A_PAGAR = "/financeiro/pagar";

/** `origens: null` = todas. O ajuste so existe dentro da fatura, entao nao tem botao proprio. */
export const ORIGENS_DA_LISTA = {
  todas: { rotulo: "Todas", origens: null },
  fornecedores: { rotulo: "Fornecedores", origens: ["COMPRA"] },
  sites: { rotulo: "Sites", origens: ["SITE"] },
  cartoes: { rotulo: "Cartões", origens: ["FATURA"] },
  fixas: { rotulo: "Fixas", origens: ["MODELO"] },
  outras: { rotulo: "Outras", origens: ["MANUAL", "FRETE", "BLING"] },
};

/** As chaves sao as de `FILTRO_DA_SITUACAO` (banco.js). */
export const SITUACOES_DA_LISTA = {
  abertas: "Em aberto",
  atrasadas: "Atrasadas",
  hoje: "Vencem hoje",
  seteDias: "Próximos 7 dias",
  aConfirmar: "A confirmar",
  pedemAtencao: "Pedem atenção",
  pagasNoMes: "Pagas no mês",
  pagas: "Pagas",
  naFatura: "Na fatura",
  canceladas: "Canceladas",
  todas: "Todas",
};

export const ORIGEM_PADRAO = "todas";
export const SITUACAO_PADRAO = "abertas";
