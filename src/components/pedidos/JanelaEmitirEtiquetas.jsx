"use client";

import { useEffect, useRef, useState } from "react";
import { Printer, Tag } from "lucide-react";

import { comprarEtiquetaAcao } from "@/app/envios/acoes";
import { imprimirEtiquetasDoLoteAcao, lerLoteDeEtiquetasAcao, prepararEtiquetaDoLoteAcao } from "@/app/pedidos/lote/acoes";
import { moeda } from "@/components/pedidos/formato";

import { BOTAO_PRINCIPAL, BOTAO_SECUNDARIO, ForaDoLote, LinhaDoLote, Moldura, PerguntaDeCancelar, Progresso, contar, useFila } from "./PecasDoLote";

/**
 * "Emitir etiquetas" de varias vendas (pedido do dono em 24/12/2026, no desenho aprovado): ANTES de gastar, a janela
 * prepara cada venda (cota o servico que o cliente comprou) e mostra servico, caixa e preco, o custo total e o saldo do
 * Melhor Envio; sem saldo, nao comeca. Depois compra UMA por vez (Na fila / Comprando… / Etiqueta pronta / Recusada),
 * com "Imprimir as prontas (N)" e "Cancelar as que faltam". Cada compra passa pela mesma acao do frete (trava
 * FRETE_COMPRA e a conferencia do saldo de la). Venda do Mercado Livre fica de fora: a etiqueta e do ML.
 */
export default function JanelaEmitirEtiquetas({ ids, aoFechar }) {
  const [lote, setLote] = useState(null);
  // O que a preparacao trouxe de cada venda: { envioId, servico, caixa, preco } ou { motivo }.
  const [preparadas, setPreparadas] = useState({});
  const [preparando, setPreparando] = useState(true);
  const [perguntando, setPerguntando] = useState(false);
  const [erro, setErro] = useState(null);
  const [abrindo, setAbrindo] = useState(false);
  const fila = useFila();
  const vivo = useRef(true);

  useEffect(() => {
    vivo.current = true;
    (async () => {
      const resposta = (await lerLoteDeEtiquetasAcao(ids)) ?? { ok: false };
      if (!vivo.current) return;
      setLote(resposta);
      if (resposta.ok && !resposta.bloqueio) {
        for (const venda of resposta.vendas.filter((v) => !v.motivo)) {
          const pronta = await prepararEtiquetaDoLoteAcao(venda.conferenciaId).catch(() => null);
          if (!vivo.current) return;
          setPreparadas((antes) => ({ ...antes, [venda.id]: pronta?.ok ? pronta : { motivo: pronta?.erro ?? "Não foi possível preparar a etiqueta." } }));
        }
      }
      setPreparando(false);
    })();
    return () => {
      vivo.current = false;
    };
  }, [ids]);

  const vendas = lote?.ok ? lote.vendas : [];
  const candidatas = vendas.filter((venda) => !venda.motivo && !preparadas[venda.id]?.motivo);
  const aptas = candidatas.filter((venda) => preparadas[venda.id]?.envioId);
  const fora = vendas.filter((venda) => venda.motivo || preparadas[venda.id]?.motivo).map((venda) => ({ ...venda, motivo: venda.motivo ?? preparadas[venda.id].motivo }));
  const custo = aptas.reduce((soma, venda) => soma + Math.round(preparadas[venda.id].preco * 100), 0) / 100;
  const saldo = lote?.saldo ?? null;
  const concluidas = contar(fila.estados, "feito", "erro", "cancelada");
  const naFila = contar(fila.estados, "fila");
  const prontas = aptas.filter((venda) => fila.estados[venda.id]?.estado === "feito");

  const comprar = () =>
    fila.rodar(
      aptas,
      async (venda) => {
        const resposta = await comprarEtiquetaAcao(preparadas[venda.id].envioId);
        if (!resposta?.ok) return { estado: "erro", texto: `Recusada: ${resposta?.erro ?? Object.values(resposta?.erros ?? {})[0] ?? "sem motivo informado"}` };
        return { estado: "feito", texto: `Etiqueta pronta${resposta.envio?.rastreio ? ` · ${resposta.envio.rastreio}` : ""}` };
      },
      "Comprando…",
    );

  // A aba abre no clique (depois da espera o navegador a bloquearia) e recebe o endereco quando o link chega.
  async function imprimir() {
    const aba = window.open("about:blank", "_blank");
    setErro(null);
    setAbrindo(true);
    const resposta = await imprimirEtiquetasDoLoteAcao(prontas.map((venda) => preparadas[venda.id].envioId)).catch(() => null);
    setAbrindo(false);
    if (!resposta?.ok) {
      aba?.close();
      return setErro(resposta?.erro ?? "Não foi possível abrir as etiquetas.");
    }
    if (aba) aba.location.href = resposta.url;
    else window.open(resposta.url, "_blank", "noopener");
  }

  const motivoDoBotao =
    lote?.bloqueio ??
    (preparando ? "Lendo serviço, caixa e preço de cada venda…" : aptas.length === 0 ? "Nenhuma venda marcada pode ter etiqueta comprada" : saldo === null ? "Não foi possível ler o saldo do Melhor Envio" : saldo < custo ? `Saldo do Melhor Envio insuficiente: faltam ${moeda.format(custo - saldo)}` : undefined);

  const resumo = fila.terminou
    ? [
        [contar(fila.estados, "feito"), "pronta", "prontas"],
        [contar(fila.estados, "erro"), "recusada", "recusadas"],
        [contar(fila.estados, "cancelada"), "cancelada", "canceladas"],
      ]
        .filter(([quantas]) => quantas > 0)
        .map(([quantas, uma, varias]) => `${quantas} ${quantas === 1 ? uma : varias}`)
        .join(" · ")
    : null;

  return (
    <Moldura
      id="titulo-emitir-etiquetas"
      titulo="Emitir etiquetas de envio"
      largura="max-w-5xl"
      travada={fila.rodando}
      aoFechar={aoFechar}
      rodape={
        <div className="flex flex-wrap items-center gap-3">
          {fila.rodando || fila.terminou ? (
            <Progresso feitas={concluidas} total={aptas.length} />
          ) : (
            <span className="flex flex-1 flex-wrap items-center gap-x-4 gap-y-1 text-sm">
              <span>
                Custo total <strong className="tabular-nums">{moeda.format(custo)}</strong>
              </span>
              <span className={saldo !== null && saldo < custo ? "font-medium text-red-600" : "text-suave"}>
                Saldo do Melhor Envio <strong className="tabular-nums">{saldo === null ? "—" : moeda.format(saldo)}</strong>
              </span>
              {saldo !== null && saldo < custo && (
                <a href="/envios/saldo" target="_blank" rel="noopener" className="font-medium text-acento hover:underline">
                  Adicionar saldo
                </a>
              )}
            </span>
          )}
          {resumo && <span className="text-sm font-medium">{resumo}</span>}
          {erro && (
            <span role="alert" className="text-sm text-red-600">
              {erro}
            </span>
          )}
          {prontas.length > 0 && (
            <button type="button" onClick={imprimir} disabled={abrindo} className={BOTAO_SECUNDARIO}>
              <Printer size={15} aria-hidden="true" /> Imprimir as prontas ({prontas.length})
            </button>
          )}
          {fila.rodando ? (
            <button type="button" onClick={() => setPerguntando(true)} disabled={naFila === 0} title={naFila === 0 ? "Só falta a que está em andamento" : undefined} className={`${BOTAO_SECUNDARIO} text-red-600`}>
              Cancelar as que faltam
            </button>
          ) : fila.terminou ? (
            <button type="button" onClick={aoFechar} className={BOTAO_PRINCIPAL}>
              Fechar
            </button>
          ) : (
            <>
              <button type="button" onClick={aoFechar} className={BOTAO_SECUNDARIO}>
                Fechar
              </button>
              <button type="button" onClick={comprar} disabled={!lote?.ok || Boolean(motivoDoBotao)} title={motivoDoBotao} className={BOTAO_PRINCIPAL}>
                <Tag size={15} aria-hidden="true" /> {aptas.length === 1 ? "Comprar 1 etiqueta" : `Comprar ${aptas.length} etiquetas`}
              </button>
            </>
          )}
        </div>
      }
    >
      {!lote ? (
        <p className="py-6 text-center text-sm text-suave">Lendo as vendas…</p>
      ) : !lote.ok ? (
        <p role="alert" className="py-6 text-center text-sm text-red-600">
          {lote.erro ?? "Não foi possível ler as vendas."}
        </p>
      ) : (
        <>
          {lote.bloqueio && (
            <p role="alert" className="mb-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
              {lote.bloqueio}
            </p>
          )}
          {candidatas.length > 0 ? (
            <ul className="divide-y divide-borda rounded-md border border-borda">
              {candidatas.map((venda) => {
                const pronta = preparadas[venda.id];
                return (
                  <LinhaDoLote
                    key={venda.id}
                    linha={venda}
                    comTotal={false}
                    meio={
                      <>
                        <span className="w-44 shrink-0 truncate text-suave">{pronta?.servico ?? (lote.bloqueio ? "—" : "Cotando…")}</span>
                        <span className="w-28 shrink-0 truncate text-suave">{pronta?.caixa ?? ""}</span>
                        <span className="w-20 shrink-0 text-right font-medium tabular-nums" title="Preço da etiqueta">
                          {pronta?.envioId ? moeda.format(pronta.preco) : ""}
                        </span>
                      </>
                    }
                    estado={fila.estados[venda.id] ?? (fila.rodando || fila.terminou ? null : { estado: "fila", texto: pronta?.envioId ? "Na fila" : "Preparando…" })}
                  />
                );
              })}
            </ul>
          ) : (
            <p className="rounded-md border border-borda px-3 py-4 text-center text-sm text-suave">Nenhuma venda marcada pode ter etiqueta comprada por aqui.</p>
          )}
          <ForaDoLote linhas={fora} />
        </>
      )}
      {perguntando && (
        <PerguntaDeCancelar
          quantas={naFila}
          oQue={{ um: "etiqueta", varias: "etiquetas", feitaUm: "comprada", feitasVarias: "compradas" }}
          aoVoltar={() => setPerguntando(false)}
          aoCancelar={() => (fila.cancelar(), setPerguntando(false))}
        />
      )}
    </Moldura>
  );
}
