/**
 * Os parametros da URL do Pos-venda (`/atendimento`), em regra pura (sem imports: a tela e o teste a usam).
 */

/**
 * Qual aba de canal abre: "loja" so quando a URL pede exatamente `?canal=loja`; todo o resto e "ml". O padrao
 * e o ML porque os links antigos (Telegram, o botao Reclamacoes do canal ML, o "Conversa" de Vendas) nao tem
 * `canal` e sempre abriram o ML. A Shopee esta desabilitada, entao `?canal=shopee` tambem cai no ML.
 */
export function canalDaUrl(params) {
  return params?.canal === "loja" ? "loja" : "ml";
}
