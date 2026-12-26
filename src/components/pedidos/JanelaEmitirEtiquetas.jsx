"use client";

import { useEffect, useRef, useState } from "react";
import { Clock, ExternalLink, Printer, Tag } from "lucide-react";

import { comprarEtiquetaAcao } from "@/app/envios/acoes";
import { imprimirEtiquetaDiretoAcao } from "@/app/pedidos/conferencia/acoes";
import { imprimirEtiquetasDoLoteAcao, lerLoteDeEtiquetasAcao, prepararEtiquetaDoLoteAcao } from "@/app/pedidos/lote/acoes";
import { moeda } from "@/components/pedidos/formato";

import { BOTAO_PRINCIPAL, BOTAO_SECUNDARIO, ForaDoLote, LinhaDoLote, Moldura, PerguntaDeCancelar, Progresso, contar, useFila } from "./PecasDoLote";

/**
 * "Emitir etiquetas" de varias vendas (pedido do dono em 24/12/2026, no desenho aprovado): ANTES de gastar, a janela
 * prepara cada venda (cota o servico que o cliente comprou) e mostra servico, caixa e preco, o custo total e o saldo do
 * Melhor Envio; sem saldo, nao comeca. Depois compra UMA por vez (Na fila / Comprando… / Etiqueta pronta / Recusada),
 * com "Imprimir as prontas (N)" e "Cancelar as que faltam". Cada compra passa pela mesma acao do frete (trava
 * FRETE_COMPRA e a conferencia do saldo de la).
 *
 * Desde 26/12/2026 tambem imprime: "Prontas para imprimir" (as do Mercado Livre liberadas, num arquivo so, e as do Melhor
 * Envio compradas e nao impressas) e "Pendentes", cada uma com o motivo. A do Mercado Livre nunca se compra. Com a impressora
 * do ML e o programa do PC no ar (`modoML` "DIRETO") elas vao para a impressora uma a uma, sem abrir PDF.
 */

/** Uma parte da lista com o titulo e a conta; sem venda nenhuma ela some. */
function Parte({ titulo, linhas, children }) {
  if (linhas.length === 0) return null;
  return (
    <section className="mt-4 first:mt-0">
      <h3 className="mb-1.5 text-xs font-semibold tracking-wide text-suave uppercase">
        {titulo} ({linhas.length})
      </h3>
      <ul className="divide-y divide-borda rounded-md border border-borda">{linhas.map(children)}</ul>
    </section>
  );
}

const origemDaEtiqueta = (venda) => (venda.origem === "MERCADO_LIVRE" ? "Mercado Livre" : "Melhor Envio");
export default function JanelaEmitirEtiquetas({ ids, aoFechar }) {
  const [lote, setLote] = useState(null);
  // O que a preparacao trouxe de cada venda: { envioId, servico, caixa, preco } ou { motivo }.
  const [preparadas, setPreparadas] = useState({});
  const [preparando, setPreparando] = useState(true);
  const [perguntando, setPerguntando] = useState(false);
  const [erro, setErro] = useState(null);
  const [abrindo, setAbrindo] = useState(false);
  // O que ja foi mandado imprimir nesta janela: id da venda -> { estado, texto }.
  const [impressas, setImpressas] = useState({});
  const fila = useFila();
  const vivo = useRef(true);

  useEffect(() => {
    vivo.current = true;
    (async () => {
      const resposta = (await lerLoteDeEtiquetasAcao(ids)) ?? { ok: false };
      if (!vivo.current) return;
      setLote(resposta);
      if (resposta.ok && !resposta.bloqueio) {
        for (const venda of resposta.vendas.filter((v) => v.grupo === "COMPRAR")) {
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
  const aComprar = vendas.filter((venda) => venda.grupo === "COMPRAR");
  const candidatas = aComprar.filter((venda) => !preparadas[venda.id]?.motivo);
  const pendentes = vendas.filter((venda) => venda.grupo === "PENDENTE");
  const prontasDoML = vendas.filter((venda) => venda.grupo === "PRONTA" && venda.origem === "MERCADO_LIVRE");
  const prontasDoEnvio = vendas.filter((venda) => venda.grupo === "PRONTA" && venda.origem !== "MERCADO_LIVRE");
  const aptas = candidatas.filter((venda) => preparadas[venda.id]?.envioId);
  const fora = vendas.filter((venda) => venda.grupo === "FORA" || preparadas[venda.id]?.motivo).map((venda) => ({ ...venda, motivo: preparadas[venda.id]?.motivo ?? venda.motivo }));
  const bloqueio = aComprar.length > 0 ? lote.bloqueio : null;
  const custo = aptas.reduce((soma, venda) => soma + Math.round(preparadas[venda.id].preco * 100), 0) / 100;
  const saldo = lote?.saldo ?? null;
  const concluidas = contar(fila.estados, "feito", "erro", "cancelada");
  const naFila = contar(fila.estados, "fila");
  const compradas = aptas.filter((venda) => fila.estados[venda.id]?.estado === "feito");
  // O que o Melhor Envio imprime de uma vez: as que ja estavam compradas e as compradas agora.
  const doMelhorEnvio = [...prontasDoEnvio.map((venda) => ({ id: venda.id, envioId: venda.envioId })), ...compradas.map((venda) => ({ id: venda.id, envioId: preparadas[venda.id].envioId }))];
  const marcarImpressas = (ids, estado) => setImpressas((antes) => ({ ...antes, ...Object.fromEntries(ids.map((id) => [id, estado])) }));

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
  async function imprimirDoEnvio() {
    const aba = window.open("about:blank", "_blank");
    setErro(null);
    setAbrindo(true);
    const resposta = await imprimirEtiquetasDoLoteAcao(doMelhorEnvio.map((etiqueta) => etiqueta.envioId)).catch(() => null);
    setAbrindo(false);
    if (!resposta?.ok) {
      aba?.close();
      return setErro(resposta?.erro ?? "Não foi possível abrir as etiquetas.");
    }
    if (aba) aba.location.href = resposta.url;
    else window.open(resposta.url, "_blank", "noopener");
    marcarImpressas(doMelhorEnvio.map((etiqueta) => etiqueta.id), { estado: "feito", texto: "Aberta para imprimir" });
  }

  // As do Mercado Livre num arquivo so. O PDF e buscado daqui (e nao aberto direto na aba) para a recusa aparecer na janela.
  async function abrirPdfDoML() {
    const aba = window.open("about:blank", "_blank");
    setErro(null);
    setAbrindo(true);
    let falha = "Não foi possível abrir as etiquetas.";
    try {
      const resposta = await fetch(`/pedidos/conferencia/etiquetas-ml?ids=${prontasDoML.map((venda) => venda.conferenciaId).join(",")}`);
      if (resposta.ok && (resposta.headers.get("content-type") ?? "").includes("pdf")) {
        const endereco = URL.createObjectURL(await resposta.blob());
        if (aba) aba.location.href = endereco;
        else window.open(endereco, "_blank");
        marcarImpressas(prontasDoML.map((venda) => venda.id), { estado: "feito", texto: "Aberta para imprimir" });
        falha = null;
      } else if (resposta.status === 409) falha = await resposta.text();
    } catch {
      // Sem rede: a frase de sempre.
    }
    if (falha) {
      aba?.close();
      setErro(falha);
    }
    setAbrindo(false);
  }

  async function mandarParaAImpressora() {
    setErro(null);
    setAbrindo(true);
    for (const venda of prontasDoML) {
      marcarImpressas([venda.id], { estado: "fazendo", texto: "Enviando à impressora…" });
      const resposta = await imprimirEtiquetaDiretoAcao(venda.conferenciaId).catch(() => null);
      marcarImpressas([venda.id], resposta?.ok ? { estado: "feito", texto: "Na impressora" } : { estado: "erro", texto: resposta?.erro ?? "Não foi possível imprimir." });
    }
    setAbrindo(false);
  }

  const direto = lote?.modoML === "DIRETO";

  const motivoDoBotao =
    bloqueio ??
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
          ) : aComprar.length === 0 ? (
            <span className="flex-1" />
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
          {direto && prontasDoML.length > 0 && (
            <button type="button" onClick={abrirPdfDoML} disabled={abrindo} title="Abre as etiquetas do Mercado Livre em PDF, sem usar a impressora do programa do PC" className={BOTAO_SECUNDARIO}>
              <ExternalLink size={15} aria-hidden="true" /> Abrir o PDF
            </button>
          )}
          {doMelhorEnvio.length > 0 && (
            <button type="button" onClick={imprimirDoEnvio} disabled={abrindo || fila.rodando} className={prontasDoML.length === 0 && aptas.length === compradas.length ? BOTAO_PRINCIPAL : BOTAO_SECUNDARIO}>
              <Printer size={15} aria-hidden="true" /> Imprimir {doMelhorEnvio.length} do Melhor Envio
            </button>
          )}
          {fila.rodando ? (
            <button type="button" onClick={() => setPerguntando(true)} disabled={naFila === 0} title={naFila === 0 ? "Só falta a que está em andamento" : undefined} className={`${BOTAO_SECUNDARIO} text-red-600`}>
              Cancelar as que faltam
            </button>
          ) : fila.terminou ? (
            <button type="button" onClick={aoFechar} className={BOTAO_SECUNDARIO}>
              Fechar
            </button>
          ) : (
            <>
              <button type="button" onClick={aoFechar} className={BOTAO_SECUNDARIO}>
                Fechar
              </button>
              {aComprar.length > 0 && (
                <button type="button" onClick={comprar} disabled={!lote?.ok || abrindo || Boolean(motivoDoBotao)} title={motivoDoBotao} className={prontasDoML.length > 0 ? BOTAO_SECUNDARIO : BOTAO_PRINCIPAL}>
                  <Tag size={15} aria-hidden="true" /> {aptas.length === 0 ? "Comprar etiquetas" : aptas.length === 1 ? "Comprar 1 etiqueta" : `Comprar ${aptas.length} etiquetas`}
                </button>
              )}
            </>
          )}
          {prontasDoML.length > 0 && (
            <button type="button" onClick={direto ? mandarParaAImpressora : abrirPdfDoML} disabled={abrindo || fila.rodando} className={BOTAO_PRINCIPAL}>
              <Printer size={15} aria-hidden="true" /> {prontasDoML.length === 1 ? "Imprimir 1 do Mercado Livre" : `Imprimir ${prontasDoML.length} do Mercado Livre`}
            </button>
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
          {bloqueio && (
            <p role="alert" className="mb-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
              {bloqueio}
            </p>
          )}
          <Parte titulo="Prontas para imprimir" linhas={[...prontasDoML, ...prontasDoEnvio]}>
            {(venda) => <LinhaDoLote key={venda.id} linha={venda} comTotal={false} meio={<span className="w-32 shrink-0 truncate text-suave">{origemDaEtiqueta(venda)}</span>} estado={impressas[venda.id] ?? null} />}
          </Parte>
          <Parte titulo="Pendentes" linhas={pendentes}>
            {(venda) => <LinhaDoLote key={venda.id} linha={venda} comTotal={false} meio={<span className="flex w-96 shrink-0 items-center gap-1.5 text-suave" title={venda.motivo}><Clock size={15} aria-hidden="true" className="shrink-0" /><span className="truncate">{venda.motivo}</span></span>} />}
          </Parte>
          <Parte titulo="Comprar no Melhor Envio" linhas={candidatas}>
            {(venda) => {
                const pronta = preparadas[venda.id];
                return (
                  <LinhaDoLote
                    key={venda.id}
                    linha={venda}
                    comTotal={false}
                    meio={
                      <>
                        <span className="w-44 shrink-0 truncate text-suave">{pronta?.servico ?? (bloqueio ? "—" : "Cotando…")}</span>
                        <span className="w-28 shrink-0 truncate text-suave">{pronta?.caixa ?? ""}</span>
                        <span className="w-20 shrink-0 text-right font-medium tabular-nums" title="Preço da etiqueta">
                          {pronta?.envioId ? moeda.format(pronta.preco) : ""}
                        </span>
                      </>
                    }
                    estado={impressas[venda.id] ?? fila.estados[venda.id] ?? (fila.rodando || fila.terminou || bloqueio ? null : { estado: "fila", texto: pronta?.envioId ? "Na fila" : "Preparando…" })}
                  />
                );
            }}
          </Parte>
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
