"use client";

import { useState } from "react";
import { Boxes, Package } from "lucide-react";

/// Lado da previa das fotos: o mesmo da `FotoComLupa`, para a grade caber onde hoje cabe uma foto so.
const LADO_PREVIA = 260;
/// Acima disto a grade mostra 8 fotos e o ultimo quadrado diz "+N".
const MAXIMO_DE_FOTOS = 9;
/// O quadro nao rola (o mouse nao entra nele): acima disto, "e mais N" e o resto fica na venda aberta.
const MAXIMO_DE_LINHAS = 12;

/**
 * Onde abrir uma caixa fixa de `largura` x `altura` a partir de uma celula da lista: ACIMA da linha (<tr>), para nao
 * cobrir a propria linha; sem espaco em cima, embaixo. Nunca passa da borda da tela (a regra da `FotoComLupa`).
 */
function posicaoDaCaixa(celula, largura, altura) {
  const caixa = celula.getBoundingClientRect();
  const linha = celula.closest("tr")?.getBoundingClientRect() ?? caixa;
  const emCima = linha.top - altura - 4;
  const topo = emCima >= 8 ? emCima : Math.max(8, Math.min(linha.bottom + 4, window.innerHeight - altura - 8));
  const esquerda = Math.max(8, Math.min(caixa.left, window.innerWidth - largura - 8));
  return { topo, esquerda };
}

const colunasDaGrade = (quantas) => (quantas <= 1 ? 1 : quantas <= 4 ? 2 : 3);

/**
 * A foto da venda de VARIOS produtos (pedido do dono em 23/12/2026): uma imagem padrao no lugar da foto do 1o item e, ao
 * passar o mouse, a previa do tamanho de sempre com a foto de cada produto dividida em grade (2 lado a lado, 2x2, 3x3;
 * acima de 9, oito fotos e "+N"). O clique nao e segurado: ele sobe e abre a venda, como o resto da linha.
 */
export function FotosDaVenda({ itens }) {
  const [previa, setPrevia] = useState(null);
  const passou = itens.length > MAXIMO_DE_FOTOS;
  const visiveis = passou ? itens.slice(0, MAXIMO_DE_FOTOS - 1) : itens;
  const colunas = colunasDaGrade(itens.length);
  const linhas = Math.ceil(Math.min(itens.length, MAXIMO_DE_FOTOS) / colunas);

  return (
    <>
      <span
        onMouseEnter={(evento) => setPrevia(posicaoDaCaixa(evento.currentTarget, LADO_PREVIA, LADO_PREVIA))}
        onMouseLeave={() => setPrevia(null)}
        role="img"
        aria-label={`Venda com ${itens.length} produtos`}
        className="flex h-9 w-9 items-center justify-center rounded border border-borda bg-fundo text-suave group-hover:border-acento group-hover:text-acento"
      >
        <Boxes size={18} aria-hidden="true" />
      </span>
      {previa && (
        <div
          className="pointer-events-none fixed z-[60] grid gap-1 rounded-lg border border-borda bg-white p-2 shadow-2xl"
          style={{ top: previa.topo, left: previa.esquerda, width: LADO_PREVIA, height: LADO_PREVIA, gridTemplateColumns: `repeat(${colunas}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${linhas}, minmax(0, 1fr))` }}
        >
          {visiveis.map((item, indice) =>
            item.foto ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={indice} src={item.foto} alt="" className="h-full min-h-0 w-full min-w-0 object-contain" />
            ) : (
              <span key={indice} className="flex min-h-0 min-w-0 items-center justify-center rounded bg-zinc-100 text-zinc-400">
                <Package size={22} aria-hidden="true" />
              </span>
            ),
          )}
          {passou && (
            <span className="flex min-h-0 min-w-0 items-center justify-center rounded bg-zinc-100 text-sm font-semibold text-zinc-600 tabular-nums">
              +{itens.length - visiveis.length}
            </span>
          )}
        </div>
      )}
    </>
  );
}

/**
 * A descricao da venda de VARIOS produtos (pedido do dono em 23/12/2026): "Diversos (7 itens)" no lugar do titulo do 1o
 * item (que fazia a venda parecer de um produto so), os codigos embaixo e, ao passar o mouse, um quadro com uma linha
 * por produto: Codigo, Qtd., Descricao e Localizacao. O quadro so mostra (o mouse nao entra nele); copiar e na venda aberta.
 */
export function DescricaoDiversos({ itens }) {
  const [quadro, setQuadro] = useState(null);
  const visiveis = itens.slice(0, MAXIMO_DE_LINHAS);
  const resto = itens.length - visiveis.length;
  const codigos = itens.map((item) => item.sku).filter(Boolean);

  function abrir(evento) {
    const largura = Math.min(640, window.innerWidth - 16);
    const celula = evento.currentTarget.getBoundingClientRect();
    const linha = evento.currentTarget.closest("tr")?.getBoundingClientRect() ?? celula;
    const esquerda = Math.max(8, Math.min(celula.left, window.innerWidth - largura - 8));
    // A altura do quadro depende do numero de itens, entao ele e preso pela BASE logo acima da linha (nunca a cobre);
    // sem espaco em cima (estimado por ~32 px a linha), abre embaixo dela.
    const estimada = 44 + (visiveis.length + (resto > 0 ? 1 : 0)) * 32;
    setQuadro(linha.top - estimada - 4 >= 8 ? { base: window.innerHeight - linha.top + 4, esquerda, largura } : { topo: linha.bottom + 4, esquerda, largura });
  }

  return (
    <div onMouseEnter={abrir} onMouseLeave={() => setQuadro(null)}>
      <span className="block font-medium">
        Diversos <span className="font-normal text-suave">({itens.length} itens)</span>
      </span>
      {/* Sem `truncate`: a bolha global do texto cortado abriria por cima do quadro. O corte e so visual. */}
      <span className="block h-5 overflow-hidden font-mono text-xs leading-5 whitespace-nowrap text-suave" style={{ maskImage: "linear-gradient(to right, black 85%, transparent)" }}>
        {codigos.join(" · ")}
      </span>
      {quadro && (
        <div
          role="tooltip"
          className="pointer-events-none fixed z-[60] overflow-hidden rounded-lg border border-borda bg-white shadow-2xl"
          style={{ top: quadro.topo, bottom: quadro.base, left: quadro.esquerda, width: quadro.largura }}
        >
          {/* Tabela dentro de celula de tabela: o cabecalho fixo global ja a deixa parada. */}
          <table className="w-full table-fixed text-sm">
            <colgroup>
              <col style={{ width: "8rem" }} />
              <col style={{ width: "3.5rem" }} />
              <col />
              <col style={{ width: "6rem" }} />
            </colgroup>
            <thead className="bg-fundo text-left text-xs tracking-wide text-suave uppercase">
              <tr>
                <th className="px-3 py-2 font-medium">Código</th>
                <th className="px-2 py-2 text-right font-medium">Qtd.</th>
                <th className="px-3 py-2 font-medium">Descrição</th>
                <th className="px-3 py-2 font-medium">Localização</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-borda">
              {visiveis.map((item, indice) => (
                <tr key={indice}>
                  <td className="overflow-hidden px-3 py-1.5 font-mono text-xs whitespace-nowrap">{item.sku ?? "—"}</td>
                  <td className="px-2 py-1.5 text-right font-medium tabular-nums">{item.quantidade ? `${item.quantidade}x` : "—"}</td>
                  <td className="overflow-hidden px-3 py-1.5 text-ellipsis whitespace-nowrap">{item.titulo ?? "—"}</td>
                  <td className="overflow-hidden px-3 py-1.5 font-mono text-xs whitespace-nowrap">{item.localizacao ?? "—"}</td>
                </tr>
              ))}
              {resto > 0 && (
                <tr>
                  <td colSpan={4} className="px-3 py-1.5 text-xs text-suave">
                    e mais {resto} {resto === 1 ? "item" : "itens"} (abra a venda para ver todos)
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
