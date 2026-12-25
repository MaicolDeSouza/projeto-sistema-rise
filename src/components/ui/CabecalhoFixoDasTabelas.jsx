"use client";

import { useEffect } from "react";

import { alfaDaCor, cabeNaCaixa, tipoDaCaixa } from "@/lib/cabecalhoFixo";

/**
 * O CABECALHO DE TODA TABELA ACOMPANHA A ROLAGEM, em todo o Rise (pedido do dono em 06/12/2026: "os titulos das tabelas
 * nao acompanham a rolagem da pagina em tabelas grandes... deve ser sempre assim nas proximas").
 *
 * A regra do globals.css ja prende todo `table > thead` (`position: sticky`). Sozinha ela nao basta: o sticky prende na
 * primeira caixa de rolagem acima da tabela, e quase toda tabela do Rise mora numa `div` com `overflow-x-auto`, que
 * nunca rola de pe. Este componente, um so no layout, faz o que o CSS nao sabe fazer:
 *
 *  1. MEDE cada caixa lateral: se a tabela cabe nela, marca a caixa com `data-tabela-cabe` (o globals.css troca a
 *     rolagem por `overflow: clip`, que nao prende o sticky e ainda corta os cantos arredondados).
 *  2. Se a tabela NAO cabe (Produtos em 1440 px passa 30 px), a rolagem de lado fica e o cabecalho acompanha por uma
 *     animacao ligada a rolagem (`data-tabela-rola-de-lado` na caixa, `data-cabecalho-acompanha` no <thead>): o
 *     navegador desce o cabecalho o tanto que a caixa subiu, sem script a cada rolagem (por isso nao treme). Aqui so
 *     se medem o inicio e o curso. Navegador sem `animation-timeline` fica com o cabecalho parado, como era.
 *  3. Da ao cabecalho sem cor propria o FUNDO do que esta atras da tabela (`--fundo-do-cabecalho`); transparente, as
 *     linhas apareceriam por tras dele ao rolar.
 *  4. No celular, desce o cabecalho a altura da barra do menu (`data-barra-do-topo`, no Sidebar), que tambem fica
 *     presa no alto. So quando quem rola e a pagina: dentro de janela o topo e o alto da area que rola (desfeito o
 *     preenchimento dela, que o sticky descontaria).
 *
 * Nenhuma tela precisa mudar, e tabela nova ja nasce assim. O que este componente NAO resolve e fica por conta da
 * tela: caixa com `overflow-hidden` em volta da tabela (usar `overflow-clip`) e <thead> com cor meio transparente.
 */
const CABE = "data-tabela-cabe";
const ROLA = "data-tabela-rola-de-lado";
const ACOMPANHA = "data-cabecalho-acompanha";
const BARRA = "[data-barra-do-topo]";
const TOPO_FIXO = "[data-topo-fixo]";

function classesDe(elemento) {
  // Em SVG o className e um objeto, nao texto.
  return typeof elemento.className === "string" ? elemento.className : "";
}

/** Grava a propriedade de estilo so quando muda: mexer no estilo a toa refaz o desenho da tabela inteira. */
function por(elemento, propriedade, valor) {
  if (elemento.style.getPropertyValue(propriedade) === valor) return;
  if (valor) elemento.style.setProperty(propriedade, valor);
  else elemento.style.removeProperty(propriedade);
}

/** A cor opaca mais proxima atras da tabela (o cartao branco, o fundo cinza da pagina). */
function fundoDeTras(tabela) {
  for (let atras = tabela; atras; atras = atras.parentElement) {
    const cor = getComputedStyle(atras).backgroundColor;
    if (alfaDaCor(cor) >= 1) return cor;
  }
  return "#ffffff";
}

function conferirTabela(tabela, topoDaPagina, vigiar) {
  const cabecalho = Array.from(tabela.children).find((filho) => filho.tagName === "THEAD");
  if (!cabecalho) return;
  // Tabela dentro de celula de outra tabela: o globals.css a deixa parada (prenderia por cima do cabecalho de fora).
  if (tabela.parentElement?.closest("table")) return;
  // Vigiada mesmo escondida: a aba que abre muda o tamanho dela e a conferencia roda de novo.
  vigiar(tabela);
  if (tabela.getClientRects().length === 0) return;

  const retanguloDaTabela = tabela.getBoundingClientRect();
  let quemRolaEAPagina = true;
  // A caixa lateral em que a tabela NAO cabe: a rolagem de lado fica, e o cabecalho acompanha por animacao.
  let caixaQueRola = null;
  let respiroDaCaixa = 0;
  for (let caixa = tabela.parentElement; caixa && caixa !== document.body; caixa = caixa.parentElement) {
    const estilo = getComputedStyle(caixa);
    const marcada = caixa.hasAttribute(CABE);
    const tipo = tipoDaCaixa({ classes: classesDe(caixa), overflowX: estilo.overflowX, overflowY: estilo.overflowY, marcada });
    if (tipo === "livre") {
      if (marcada) caixa.removeAttribute(CABE);
      continue;
    }
    if (tipo === "lateral") {
      vigiar(caixa);
      // A largura da propria tabela entra na conta da caixa dela: sem a rolagem (clip), nem todo navegador soma no
      // `scrollWidth` o que passa da caixa.
      const conteudo = caixaQueRola ? caixa.scrollWidth : Math.max(caixa.scrollWidth, Math.ceil(retanguloDaTabela.width));
      const cabe = cabeNaCaixa(conteudo, caixa.clientWidth);
      if (cabe !== marcada) caixa.toggleAttribute(CABE, cabe);
      if (cabe) {
        caixa.removeAttribute(ROLA);
        continue;
      }
      if (!caixaQueRola) {
        // Segue subindo so para saber quem rola de pe (a pagina ou uma janela), por causa da barra do celular.
        caixaQueRola = caixa;
        continue;
      }
    }
    quemRolaEAPagina = false;
    // O sticky conta o alto da caixa que rola DEPOIS do preenchimento dela: no fundo de uma janela (`pt-[6vh]`) o
    // cabecalho pararia 46 px abaixo do alto, com as linhas passando por cima. O topo negativo desfaz o preenchimento.
    respiroDaCaixa = parseFloat(estilo.paddingTop) || 0;
    break;
  }

  const topo = quemRolaEAPagina && topoDaPagina > 0 ? `${topoDaPagina}px` : "";
  const topoPreso = respiroDaCaixa > 0 ? `-${respiroDaCaixa}px` : topo;
  por(cabecalho, "top", caixaQueRola ? "" : topoPreso);
  por(cabecalho, "--fundo-do-cabecalho", fundoDeTras(tabela));

  if (caixaQueRola) {
    // O cabecalho comeca a descer quando o alto DELE chega ao alto da area visivel (`inicio` = o que ha na caixa antes
    // da tabela: borda, uma barra de botoes) e para quando encosta no fim da tabela (`curso`).
    const inicio = Math.max(0, Math.round(retanguloDaTabela.top - caixaQueRola.getBoundingClientRect().top));
    const curso = Math.max(0, tabela.offsetHeight - cabecalho.offsetHeight);
    caixaQueRola.setAttribute(ROLA, "");
    por(caixaQueRola, "--topo-do-cabecalho", topo);
    por(cabecalho, "--inicio-do-cabecalho", `${inicio}px`);
    por(cabecalho, "--curso-do-cabecalho", `${curso}px`);
    cabecalho.setAttribute(ACOMPANHA, "");
  } else if (cabecalho.hasAttribute(ACOMPANHA)) {
    cabecalho.removeAttribute(ACOMPANHA);
    por(cabecalho, "--inicio-do-cabecalho", "");
    por(cabecalho, "--curso-do-cabecalho", "");
  }
}

export default function CabecalhoFixoDasTabelas() {
  useEffect(() => {
    let agendado = 0;
    const vigiados = new WeakSet();

    const conferir = () => {
      agendado = 0;
      const barra = document.querySelector(BARRA);
      const daBarra = barra && barra.getClientRects().length > 0 ? barra.offsetHeight : 0;
      // O topo preso de uma tela (o da venda, 25/12/2026): o cabecalho para embaixo dele. No celular ele rola e nao conta.
      const topoFixo = document.querySelector(TOPO_FIXO);
      if (topoFixo) vigiar(topoFixo);
      const doTopoFixo = topoFixo && getComputedStyle(topoFixo).position === "sticky" ? topoFixo.offsetHeight : 0;
      const topoDaPagina = daBarra + doTopoFixo;
      for (const tabela of document.querySelectorAll("table")) conferirTabela(tabela, topoDaPagina, vigiar);
    };
    // setTimeout, e nao requestAnimationFrame: este para em aba ou painel em segundo plano (a mesma razao da
    // TravaDaRolagem). 80 ms juntam a rajada de mudancas de uma tela que esta montando.
    const agendar = () => {
      if (!agendado) agendado = setTimeout(conferir, 80);
    };

    const medidor = new ResizeObserver(agendar);
    function vigiar(elemento) {
      if (vigiados.has(elemento)) return;
      vigiados.add(elemento);
      medidor.observe(elemento);
    }

    const observador = new MutationObserver(agendar);
    observador.observe(document.body, { childList: true, subtree: true });
    window.addEventListener("resize", agendar);
    conferir();
    return () => {
      observador.disconnect();
      medidor.disconnect();
      window.removeEventListener("resize", agendar);
      if (agendado) clearTimeout(agendado);
    };
  }, []);

  return null;
}
