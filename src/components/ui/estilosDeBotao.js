/**
 * As cores dos botoes pequenos de uma faixa, padrao do Rise (pedido do dono em 26/12/2026: "botões que tem ação podem
 * ficar em azul e botões que sao apenas informações podem ficar pretos normais e botões nao ativos ficam em cinza"):
 *
 * - `BOTAO_DE_ACAO` (azul): FAZ algo (imprime, emite, abre janela). Sem poder clicar agora fica cinza, com o motivo no
 *   `title`. O azul CHEIO nao mora aqui: e so da acao principal da tela (o Salvar).
 * - `botaoDeFiltro(ativo)` (preto): so mostra ou filtra. Ligado, fundo preto com letra branca, para nao parecer acao.
 */
const BASE =
  "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs whitespace-nowrap transition-[background-color,border-color,color,scale] duration-150 active:scale-[0.97] focus-visible:ring-2 focus-visible:ring-acento focus-visible:ring-offset-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:active:scale-100";

export const BOTAO_DE_ACAO = `${BASE} border-acento bg-superficie font-semibold text-acento hover:bg-acento/5 disabled:border-zinc-300 disabled:bg-zinc-100 disabled:text-zinc-500 disabled:hover:bg-zinc-100`;

export function botaoDeFiltro(ativo) {
  return `${BASE} font-medium ${ativo ? "border-zinc-900 bg-zinc-900 text-white hover:bg-zinc-800" : "border-borda bg-superficie text-texto hover:border-zinc-400 hover:bg-fundo"}`;
}
