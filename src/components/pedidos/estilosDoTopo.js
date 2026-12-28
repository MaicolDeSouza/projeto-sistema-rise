/**
 * Os botoes do topo da venda, num estilo so (pedido do dono em 25/12/2026: "os botoes devem ter o mesmo padrao. uns estao
 * envoltos outros estao sem envolvimento"). Salvar e Cancelar sao os do cadastro de Produtos.
 */
export const SALVAR_DO_TOPO =
  "inline-flex items-center gap-1.5 rounded bg-acento px-4 py-2 text-sm font-medium whitespace-nowrap text-white transition-[opacity,transform] duration-150 hover:opacity-90 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50 disabled:active:scale-100";
export const CANCELAR_DO_TOPO = "inline-flex items-center rounded border border-borda px-4 py-2 text-sm whitespace-nowrap transition-colors hover:bg-superficie disabled:cursor-not-allowed disabled:opacity-50";
// 13 px e margem curta: com o "Conferir venda" (27/12/2026) os oito botoes so cabem assim numa linha a 1366 px.
export const BOTAO_DO_TOPO =
  "inline-flex items-center gap-1.5 rounded border border-borda bg-superficie px-1.5 py-1.5 text-[13px] whitespace-nowrap text-texto transition-colors hover:border-slate-400 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-borda";
