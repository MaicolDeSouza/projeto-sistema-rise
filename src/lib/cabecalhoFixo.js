/**
 * CABECALHO DA TABELA ACOMPANHA A ROLAGEM: as regras puras (pedido do dono em 06/12/2026). Quem mexe na tela e o
 * `CabecalhoFixoDasTabelas` (components/ui), montado uma vez no layout; a regra de CSS mora no globals.css.
 *
 * O problema que isto resolve: o `position: sticky` do <thead> prende na PRIMEIRA caixa de rolagem acima dele, e quase
 * toda tabela do Rise mora numa `div` com `overflow-x-auto` (rolagem de lado para tela estreita). Essa caixa nunca rola
 * de pe, entao o cabecalho ficava preso nela e nao seguia a pagina.
 */

// Rolagem de pe declarada na classe (com ou sem variante: `md:overflow-y-auto`). Essa caixa rola de verdade (corpo de
// janela, painel): o cabecalho prende NELA, e ela nunca pode perder a rolagem.
const ROLA_DE_PE = /(^|\s)(\S+:)?overflow-(y-)?(auto|scroll)(\s|$)/;
// A caixa que so existe para a tabela rolar de lado.
const SO_DE_LADO = /(^|\s)overflow-x-(auto|scroll)(\s|$)/;
// `visible` e `clip` nao criam caixa de rolagem: o sticky passa por elas.
const LIVRE = new Set(["visible", "clip"]);

/**
 * O que a caixa acima da tabela e para o cabecalho preso:
 *  - "livre":   nao prende nada; segue para a de cima.
 *  - "lateral": so rola de lado. Quando a tabela CABE nela, a rolagem lateral pode sair e o cabecalho segue a pagina.
 *  - "outra":   rola de pe (janela) ou corta (`overflow-hidden`). O cabecalho prende nela e a busca para.
 *
 * `marcada` = a caixa ja esta sem a rolagem lateral por nossa causa: o `overflow` calculado dela e `clip`, e sem este
 * aviso ela pareceria "livre" e nunca mais seria medida (a tabela pode deixar de caber quando a janela encolhe).
 */
export function tipoDaCaixa({ classes = "", overflowX, overflowY, marcada = false }) {
  const lateral = SO_DE_LADO.test(classes) && !ROLA_DE_PE.test(classes);
  if (marcada) return lateral ? "lateral" : "livre";
  if (LIVRE.has(overflowX) && LIVRE.has(overflowY)) return "livre";
  return lateral ? "lateral" : "outra";
}

/** A tabela cabe na caixa? 1 px de folga: larguras quebradas (zoom do navegador) arredondam para lados diferentes. */
export function cabeNaCaixa(larguraDoConteudo, larguraDaCaixa) {
  return larguraDoConteudo - larguraDaCaixa <= 1;
}

/**
 * Opacidade de uma cor calculada pelo navegador (`rgb(...)`, `rgba(...)`, `color(srgb ... / 0.7)`, `oklab(... / 0.7)`).
 * O cabecalho preso precisa de fundo OPACO, senao as linhas aparecem por tras dele.
 */
export function alfaDaCor(cor) {
  const texto = String(cor ?? "").trim().toLowerCase();
  if (!texto || texto === "transparent") return 0;
  const comBarra = texto.match(/\/\s*([\d.]+)(%?)\s*\)$/);
  if (comBarra) return Number(comBarra[1]) / (comBarra[2] ? 100 : 1);
  const antiga = texto.match(/^(?:rgba|hsla)\((?:[^,]+,){3}\s*([\d.]+)(%?)\s*\)$/);
  if (antiga) return Number(antiga[1]) / (antiga[2] ? 100 : 1);
  return 1;
}
