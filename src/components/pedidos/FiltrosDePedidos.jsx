"use client";

import Image from "next/image";
import { CirclePause, FilePen, PackageCheck, Truck } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import CampoBusca from "@/components/ui/CampoBusca";
import { CANAIS } from "@/lib/canais";

import { SITUACOES, TEXTO_DA_SITUACAO } from "./textos";

// Os canais que tem pedido lido pelo Rise; a Shopee aparece desligada ate ter integracao.
const CANAIS_DO_FILTRO = CANAIS.filter((canal) => ["BLING", "LOJA_INTEGRADA", "MERCADO_LIVRE", "SHOPEE"].includes(canal.id));
const LIGAVEIS = new Set(["BLING", "LOJA_INTEGRADA", "MERCADO_LIVRE"]);

/** O numero do botao de situacao: o selo cinza ao lado do texto; o ambar fica para o "Enviar hoje", que pede acao. */
function Contagem({ valor }) {
  if (!valor) return null;
  return <span className="rounded-full bg-zinc-200 px-1.5 text-[11px] leading-4 font-semibold tabular-nums text-zinc-700">{valor}</span>;
}

/** "2026-11-07" menos N dias, em dia de calendario (sem fuso: a conta e so de datas). */
function diasAntes(dia, n) {
  const [ano, mes, d] = dia.split("-").map(Number);
  return new Date(Date.UTC(ano, mes - 1, d - n)).toISOString().slice(0, 10);
}

/**
 * Os filtros da lista de Pedidos de venda, todos na URL (sobrevivem a recarga e vao num link): busca (`q`), periodo
 * (`desde`/`ate`, padrao 1 mes, decidido pela pagina; atalhos Hoje e 7 dias), canais e status (parametro repetido; nenhum = todos) e "Só com
 * !" (`aviso=1`). Cada mudanca volta a pagina 1. `navegacao` e a paginacao do topo, posta no canto direito da 1a linha;
 * `acaoPrincipal` (o botao de imprimir a folha de separacao, quando ha venda marcada) vem logo antes dela; `conferir`
 * (o botao Conferir vendas) mora na faixa "Processo de despacho".
 */
export default function FiltrosDePedidos({ busca, desde, ate, hoje, canais, situacoes, soComAviso, contagemDasSituacoes = null, enviarHoje = null, emSeparacao = null, paradas = null, rascunhos = null, conferir = null, acaoPrincipal = null, navegacao = null }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  function ir(mudar) {
    const params = new URLSearchParams(searchParams);
    mudar(params);
    params.delete("pagina");
    const texto = params.toString();
    router.push(texto ? `${pathname}?${texto}` : pathname);
  }

  function alternarRepetido(nome, valor) {
    ir((params) => {
      const atuais = new Set(params.getAll(nome));
      if (valor === null) atuais.clear();
      else if (atuais.has(valor)) atuais.delete(valor);
      else atuais.add(valor);
      params.delete(nome);
      for (const item of atuais) params.append(nome, item);
    });
  }

  function mudarData(nome, valor) {
    ir((params) => {
      if (valor) params.set(nome, valor);
      else params.delete(nome);
    });
  }

  // Atalhos do periodo (pedido do dono em 07/11/2026: "botao clicavel para filtrar por vendas dos ultimos 7 dias e vendas
  // do dia"). O ativo fica marcado; clicar nele de novo volta ao periodo padrao de 1 mes.
  const atalhos = [
    { id: "hoje", rotulo: "Hoje", desde: hoje, dica: "Só as vendas de hoje" },
    { id: "7dias", rotulo: "7 dias", desde: diasAntes(hoje, 6), dica: "As vendas dos últimos 7 dias, com hoje" },
  ];
  function usarAtalho(atalho, ativo) {
    ir((params) => {
      if (ativo) {
        params.delete("desde");
        params.delete("ate");
      } else {
        params.set("desde", atalho.desde);
        params.set("ate", hoje);
      }
    });
  }

  const chip = (ativo) =>
    `rounded-full border px-3 py-1 text-xs font-medium transition-colors ${ativo ? "border-acento bg-acento/10 text-acento" : "border-borda text-suave hover:text-texto"}`;
  const faixa = "rounded-md border border-borda bg-fundo/50 px-3 py-2";
  const tituloDaFaixa = "mb-1.5 text-[11px] font-semibold tracking-wide text-suave uppercase";
  const campoData = "rounded-md border border-borda bg-superficie px-2 py-1.5 text-sm tabular-nums outline-none focus:border-acento";

  return (
    <div className="mb-3 space-y-2.5">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <CampoBusca valorInicial={busca} rotulo="Buscar por número, cliente, CPF/CNPJ, produto ou código (também das peças)" className="w-full max-w-xs" />

        <div className="flex items-center gap-1.5 text-sm" role="group" aria-label="Período da venda">
          <input type="date" aria-label="Vendido desde" value={desde} max={ate || undefined} onChange={(e) => mudarData("desde", e.target.value)} className={campoData} />
          <span className="text-suave">a</span>
          <input type="date" aria-label="Vendido até" value={ate} min={desde || undefined} onChange={(e) => mudarData("ate", e.target.value)} className={campoData} />
          <div className="ml-1 flex items-center gap-1">
            {atalhos.map((atalho) => {
              const ativo = desde === atalho.desde && ate === hoje;
              return (
                <button
                  key={atalho.id}
                  type="button"
                  onClick={() => usarAtalho(atalho, ativo)}
                  aria-pressed={ativo}
                  title={ativo ? "Clique para voltar ao período de 1 mês" : atalho.dica}
                  className={chip(ativo)}
                >
                  {atalho.rotulo}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center gap-1" role="group" aria-label="Filtrar pelo canal">
          {CANAIS_DO_FILTRO.map((canal) => {
            const ligavel = LIGAVEIS.has(canal.id);
            const ativo = canais.includes(canal.id);
            const dica = !ligavel ? `${canal.nome}: ainda sem pedidos no Rise` : ativo ? `${canal.nome}: clique para tirar do filtro` : `Mostrar só ${canal.nome}`;
            return (
              <button
                key={canal.id}
                type="button"
                disabled={!ligavel}
                onClick={() => alternarRepetido("canal", canal.id)}
                title={dica}
                aria-label={dica}
                aria-pressed={ativo}
                className={`flex h-9 w-9 items-center justify-center rounded-md border-2 transition-[background-color,border-color,opacity,filter] ${
                  ativo ? "border-acento bg-acento/10" : "border-transparent opacity-60 grayscale hover:bg-fundo hover:opacity-100 hover:grayscale-0"
                } disabled:cursor-not-allowed disabled:opacity-25 disabled:hover:bg-transparent disabled:hover:grayscale`}
              >
                <Image src={canal.logo} alt="" width={22} height={22} className="rounded" />
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => ir((params) => (soComAviso ? params.delete("aviso") : params.set("aviso", "1")))}
          aria-pressed={soComAviso}
          title="Mostrar só os pedidos com aviso"
          className={`inline-flex items-center gap-1.5 ${chip(soComAviso)}`}
        >
          <span aria-hidden="true" className="flex h-3.5 w-3.5 items-center justify-center rounded-full bg-amber-400 text-[9px] leading-none font-bold text-amber-950">
            !
          </span>
          Só com aviso
        </button>

        {/* "Rascunhos" (23/12/2026): as vendas ainda so no Rise (Nova venda e Clonar venda). E outra lista, entao o botao
            troca a tela inteira e sai dela limpando o endereco; some quando nao ha nenhum. */}
        {rascunhos && (rascunhos.total > 0 || rascunhos.ativo) && (
          <button
            type="button"
            onClick={() => router.push(rascunhos.ativo ? pathname : `${pathname}?rascunhos=1`)}
            aria-pressed={rascunhos.ativo}
            title="Vendas em rascunho: só existem no Rise até o Confirmar venda"
            className={`inline-flex items-center gap-1.5 ${chip(rascunhos.ativo)}`}
          >
            <FilePen size={14} aria-hidden="true" />
            Rascunhos
            {rascunhos.total > 0 && <span className="rounded-full bg-amber-400 px-1.5 text-[11px] leading-4 font-semibold tabular-nums text-amber-950">{rascunhos.total}</span>}
          </button>
        )}

        {(acaoPrincipal || navegacao) && (
          <div className="ml-auto flex items-end gap-4">
            {acaoPrincipal}
            {navegacao}
          </div>
        )}
      </div>

      {/* Duas faixas com titulo (pedido do dono em 24/12/2026: "quero dividir melhor estes status"): o que e do DESPACHO
          (enviar hoje, em separacao, conferidas paradas e o Conferir vendas) separado do STATUS do pedido. Ate ali os
          botoes do despacho ficavam soltos na linha da busca. */}
      <div className="flex flex-wrap items-stretch gap-2.5">
        {(enviarHoje || emSeparacao || paradas || conferir) && (
          <div role="group" aria-label="Processo de despacho" className={faixa}>
            <p className={tituloDaFaixa}>Processo de despacho</p>
            <div className="flex flex-wrap items-center gap-1.5">
            {/* "Enviar hoje" (pedido do dono em 08/11/2026): o que tem de ir a agencia ate o fim de hoje, atrasados juntos, pelo
                prazo que o ML deu a cada venda. Ignora o periodo. O numero e o total, com o filtro ligado ou nao. */}
            {enviarHoje && (
              <button
                type="button"
                onClick={() => ir((params) => (enviarHoje.ativo ? params.delete("despacho") : params.set("despacho", "hoje")))}
                aria-pressed={enviarHoje.ativo}
                title="Vendas ainda não impressas na folha de separação que precisam ser enviadas até o fim de hoje (as atrasadas entram): prazo do Mercado Livre, 24 h na Loja Integrada e a data prevista do pedido no Bling"
                className={`inline-flex items-center gap-1.5 ${chip(enviarHoje.ativo)}`}
              >
                <Truck size={14} aria-hidden="true" />
                Enviar hoje
                {enviarHoje.total > 0 && <span className="rounded-full bg-amber-400 px-1.5 text-[11px] leading-4 font-semibold tabular-nums text-amber-950">{enviarHoje.total}</span>}
              </button>
            )}
            {/* "Em separação" (05/12/2026): as vendas impressas na folha, ate o canal avisar a postagem. Um desliga o outro
                (o mesmo parametro). O numero fica vermelho quando alguma passou do prazo: o pacote separado e esquecido nao
                pode sumir da tela. */}
            {emSeparacao && (
              <button
                type="button"
                onClick={() => ir((params) => (emSeparacao.ativo ? params.delete("despacho") : params.set("despacho", "separacao")))}
                aria-pressed={emSeparacao.ativo}
                title={emSeparacao.atrasadas > 0 ? `${emSeparacao.atrasadas} com o prazo vencido` : "Vendas impressas na folha de separação que ainda não foram enviadas"}
                className={`inline-flex items-center gap-1.5 ${chip(emSeparacao.ativo)}`}
              >
                <PackageCheck size={14} aria-hidden="true" />
                Em separação
                {emSeparacao.total > 0 && (
                  <span className={`rounded-full px-1.5 text-[11px] leading-4 font-semibold tabular-nums ${emSeparacao.atrasadas > 0 ? "bg-red-600 text-white" : "bg-amber-400 text-amber-950"}`}>{emSeparacao.total}</span>
                )}
              </button>
            )}
            {/* "Conferidas paradas" (Tarefa 7b): a venda conferida que parou no meio (nota, etiqueta, e-mail) e ainda nao saiu.
                Ignora o periodo: a parada de 40 dias atras nao pode sumir. A etapa de cada uma aparece na linha. */}
            {paradas && (
              <button
                type="button"
                onClick={() => ir((params) => (paradas.ativo ? params.delete("parada") : params.set("parada", "1")))}
                aria-pressed={paradas.ativo}
                title="Vendas conferidas que pararam no meio das etapas (nota, etiqueta ou e-mail) e ainda não saíram"
                className={`inline-flex items-center gap-1.5 ${chip(paradas.ativo)}`}
              >
                <CirclePause size={14} aria-hidden="true" />
                Conferidas paradas
                {paradas.total > 0 && <span className="rounded-full bg-amber-400 px-1.5 text-[11px] leading-4 font-semibold tabular-nums text-amber-950">{paradas.total}</span>}
              </button>
            )}
              {conferir}
            </div>
          </div>
        )}
        <div role="group" aria-label="Status do pedido" className={`${faixa} min-w-0 flex-1 basis-[44rem]`}>
          <p className={tituloDaFaixa}>Status do pedido</p>
          {/* O numero de cada situacao (pedido do dono em 12/11/2026, "como no Enviar hoje"): os pedidos da lista com os outros
              filtros, igual com o botao ligado ou nao. Zero nao aparece (regra 4: so o que tem dado). */}
          <div className="flex flex-wrap gap-1.5">
            <button type="button" onClick={() => alternarRepetido("situacao", null)} className={`inline-flex items-center gap-1.5 ${chip(situacoes.length === 0)}`} aria-pressed={situacoes.length === 0}>
              Todos
              <Contagem valor={contagemDasSituacoes ? Object.values(contagemDasSituacoes).reduce((s, n) => s + n, 0) : 0} />
            </button>
            {SITUACOES.map((valor) => (
              <button key={valor} type="button" onClick={() => alternarRepetido("situacao", valor)} className={`inline-flex items-center gap-1.5 ${chip(situacoes.includes(valor))}`} aria-pressed={situacoes.includes(valor)}>
                {TEXTO_DA_SITUACAO[valor]}
                <Contagem valor={contagemDasSituacoes?.[valor] ?? 0} />
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
