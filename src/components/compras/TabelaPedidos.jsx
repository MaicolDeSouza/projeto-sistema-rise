"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ClipboardList, Plus, Trash2 } from "lucide-react";

import { excluirPedidoAcao } from "@/app/compras/acoes";
import CabecalhoOrdenavel, { parametrosDaOrdenacao } from "@/components/ui/CabecalhoOrdenavel";
import { PODE_EXCLUIR } from "@/lib/compras/regras";

import JanelaNovoPedido from "./JanelaNovoPedido";
import Pergunta from "./Pergunta";
import { CelulaDoProduto, JanelaProdutosDoPedido } from "./ProdutosDoPedido";
import SeloDoStatus, { TEXTO_DO_STATUS } from "./SeloDoStatus";
import { formatoDeMoeda } from "@/lib/dinheiro";

/**
 * O prazo com os dias que faltam (pedido do dono em 07/11/2026: "10 dias (21/11)"), so no pedido a caminho. Hoje e
 * atrasado em vermelho: e o que pede acao.
 */
function TextoDoPrazo({ prazo, faltam, atraso }) {
  // Atraso POR ITEM (pedido do dono em 10/12/2026): o item atrasado mais antigo manda, mesmo com o fim do pedido ainda
  // longe; com mais de um produto no pedido, diz quantos atrasaram (a janela dos produtos mostra quais).
  if (atraso.itens > 0) {
    return (
      <span className="font-medium text-rose-600">
        {atraso.dias === 1 ? "1 dia atrasado" : `${atraso.dias} dias atrasado`} ({atraso.desde})
        {atraso.de > 1 && ` · ${atraso.itens === 1 ? "1 item" : `${atraso.itens} itens`}`}
      </span>
    );
  }
  if (!prazo) return "—";
  // Passou do prazo mas ja chegou (aguardando conferencia): so a data, sem vermelho; atraso e so o de cima.
  if (faltam === null || faltam === undefined || faltam < 0) return prazo;
  if (faltam === 0) return <span className="font-medium text-rose-600">Hoje ({prazo})</span>;
  return (
    <span className="text-texto">
      {faltam === 1 ? "1 dia" : `${faltam} dias`} <span className="text-suave">({prazo})</span>
    </span>
  );
}

const moeda = formatoDeMoeda();
const DIA = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo" });
const FILTROS = ["RASCUNHO", "ENVIADO", "PARCIAL", "FINALIZADO", "CANCELADO"];
// "Pede ação" e Origem (pedido do dono em 10/12/2026). O `dica` vai no title: o que o botao traz, sem texto fixo na tela.
const ACOES = [
  { valor: "ATRASADO", rotulo: "Atrasados", dica: "Pedido com item que passou do prazo e ainda não chegou", urgente: true },
  { valor: "CONFERENCIA", rotulo: "Aguardando conferência", dica: "Chegou e falta lançar no estoque" },
  { valor: "ALERTA", rotulo: "Com alerta", dica: "Pedido com o “!” na Situação: atraso, rastreio com problema ou parado, disputa, item sem produto" },
  { valor: "SEM_PRAZO", rotulo: "Sem prazo", dica: "Pedido de fornecedor a caminho com item sem prazo: esse item nunca aparece como atrasado" },
];
const ORIGENS = [
  { valor: "RISE", rotulo: "Fornecedores", dica: "Pedidos feitos no Rise" },
  { valor: "ALIEXPRESS", rotulo: "AliExpress" },
  { valor: "MERCADO_LIVRE", rotulo: "Mercado Livre" },
];

/** O botao "Novo pedido" do cabecalho da pagina (a janela mora aqui para nao repetir a lista de fornecedores). */
export function BotaoNovoPedido({ fornecedores }) {
  const [aberto, setAberto] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setAberto(true)}
        className="inline-flex items-center gap-1.5 rounded-md bg-acento px-3.5 py-2 text-sm font-semibold text-white transition-[background-color,transform] duration-150 hover:bg-acento/90 active:scale-[0.97]"
      >
        <Plus size={16} /> Novo pedido
      </button>
      {aberto && <JanelaNovoPedido fornecedores={fornecedores} aoFechar={() => setAberto(false)} />}
    </>
  );
}

/**
 * A lista de pedidos de compra. Linha-guia: o operador ve primeiro a situacao e o fornecedor de cada pedido; a acao
 * principal e abrir um. Os botoes de filtro no topo sao parametros repetidos na URL (nenhum = todos): a situacao
 * (`?status=`) e, na segunda linha, o que pede acao (`?acao=`, que somam entre si) e a origem (`?origem=`). Cada grupo
 * vale junto com os outros. O numero em cada botao vem de `contagens` (so aparece quando ha algum).
 */
export default function TabelaPedidos({ linhas, status, acao = [], origem = [], contagens = null, veCusto, podeExcluir = false }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [excluindo, setExcluindo] = useState(null);
  const [produtosAbertos, setProdutosAbertos] = useState(null);
  const [erroAoExcluir, setErroAoExcluir] = useState(null);
  const [ocupado, iniciar] = useTransition();

  const confirmarExclusao = () =>
    iniciar(async () => {
      const resposta = await excluirPedidoAcao(excluindo.id);
      setExcluindo(null);
      if (!resposta?.ok) setErroAoExcluir(resposta?.erro ?? "Não foi possível excluir.");
      router.refresh();
    });

  // Liga ou desliga um botao de filtro do grupo (`status`, `acao` ou `origem`); sem grupo ("Todos"), limpa os tres.
  function alternar(grupo, filtro) {
    const params = new URLSearchParams(searchParams);
    if (!grupo) {
      for (const nome of ["status", "acao", "origem"]) params.delete(nome);
    } else {
      const atuais = new Set(params.getAll(grupo));
      if (atuais.has(filtro)) atuais.delete(filtro);
      else atuais.add(filtro);
      params.delete(grupo);
      for (const valor of atuais) params.append(grupo, valor);
    }
    params.delete("pagina");
    router.push(`${pathname}?${params}`);
  }
  const semFiltro = status.length === 0 && acao.length === 0 && origem.length === 0;

  const ordenar = searchParams.get("ordenar");
  const direcao = searchParams.get("direcao") === "desc" ? "desc" : "asc";
  const coluna = (campo, rotulo) => ({
    campo,
    rotulo,
    ordenar,
    direcao,
    aoClicar: (escolhida) => router.push(`${pathname}?${parametrosDaOrdenacao(searchParams, escolhida, ordenar, direcao)}`),
  });

  const chip = (ativo) =>
    `rounded-full border px-3 py-1 text-xs font-medium transition-colors ${ativo ? "border-acento bg-acento/10 text-acento" : "border-borda text-suave hover:text-texto"}`;

  // O numero do botao: so quando ha algum (regra 4: sem dado, some). No "Atrasados" vai em vermelho: e o que pede acao.
  const quantos = (numero, urgente = false) =>
    numero > 0 ? <span className={`ml-1.5 tabular-nums ${urgente ? "font-semibold text-rose-600" : "opacity-70"}`}>{numero}</span> : null;
  const botoes = (grupo, opcoes, ligados, contagem) =>
    opcoes.map((opcao) => (
      <button
        key={opcao.valor}
        type="button"
        onClick={() => alternar(grupo, opcao.valor)}
        className={chip(ligados.includes(opcao.valor))}
        aria-pressed={ligados.includes(opcao.valor)}
        title={opcao.dica}
      >
        {opcao.rotulo}
        {quantos(contagem?.[opcao.valor], opcao.urgente)}
      </button>
    ));

  return (
    <>
      <div className="mb-3 space-y-1.5">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filtrar pela situação">
          <button type="button" onClick={() => alternar(null)} className={chip(semFiltro)} aria-pressed={semFiltro}>
            Todos
          </button>
          {botoes("status", FILTROS.map((filtro) => ({ valor: filtro, rotulo: TEXTO_DO_STATUS[filtro] })), status, contagens?.status)}
        </div>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5">
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filtrar pelo que pede ação">
            <span className="text-xs text-suave">Pede ação</span>
            {botoes("acao", ACOES, acao, contagens?.acao)}
          </div>
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filtrar pela origem">
            <span className="text-xs text-suave">Origem</span>
            {botoes("origem", ORIGENS, origem)}
          </div>
        </div>
      </div>

      {linhas.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-lg border border-borda bg-superficie px-6 py-12 text-center">
          <ClipboardList size={30} className="text-suave" />
          <p className="font-medium">{semFiltro ? "Nenhum pedido aqui." : "Nenhum pedido com esses filtros."}</p>
          {semFiltro && <p className="text-sm text-suave">Os rascunhos nascem sozinhos pela lista do estoque mínimo, ou pelo botão Novo pedido.</p>}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-borda bg-superficie">
          <table className="w-full text-sm">
            <thead className="border-b border-borda bg-fundo text-left text-xs tracking-wide text-suave uppercase">
              {/* Filtro de coluna = cabecalho que ordena (pedido do dono em 07/11/2026; padrao do Rise). */}
              <tr>
                <CabecalhoOrdenavel {...coluna("numero", "Número")} className="w-px whitespace-nowrap" />
                <CabecalhoOrdenavel {...coluna("criado", "Criado em")} className="w-px whitespace-nowrap" />
                <CabecalhoOrdenavel {...coluna("fornecedor", "Fornecedor")} className="w-40" />
                <CabecalhoOrdenavel {...coluna("codigo", "Código")} className="w-32" />
                <CabecalhoOrdenavel {...coluna("produto", "Produto")} />
                <CabecalhoOrdenavel {...coluna("quantidade", "Quantidade")} className="w-28 text-right" />
                {veCusto && <CabecalhoOrdenavel {...coluna("total", "Total")} className="w-32 text-right" />}
                <CabecalhoOrdenavel {...coluna("prazo", "Prazo de entrega")} className="w-36" />
                <CabecalhoOrdenavel {...coluna("situacao", "Situação")} className="w-px" />
                {podeExcluir && <th className="w-12 px-2 py-2.5"><span className="sr-only">Excluir</span></th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-borda">
              {linhas.map((linha) => (
                // Rascunho com a linha em laranja claro e a borda a esquerda (07/11/2026): o PC a fechar salta na lista.
                <tr
                  key={linha.id}
                  className={`cursor-pointer ${linha.status === "RASCUNHO" ? "bg-orange-50 shadow-[inset_3px_0_0_var(--color-orange-400)] hover:bg-orange-100/70" : "hover:bg-fundo/60"}`}
                  onClick={() => router.push(`/compras/pedidos/${linha.id}`)}>
                  <td className="whitespace-nowrap px-3 py-2.5 font-mono text-xs font-semibold">
                    <Link href={`/compras/pedidos/${linha.id}`} className="hover:text-acento" onClick={(evento) => evento.stopPropagation()}>
                      {linha.codigo}
                    </Link>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 tabular-nums text-suave">{DIA.format(new Date(linha.compradoEm))}</td>
                  {/* So o nome do fornecedor (pedido do dono em 29/10/2026: a etiqueta AliExpress saiu; a loja fica no title). */}
                  <td className="max-w-0 truncate px-3 py-2.5" title={linha.loja ? `${linha.fornecedor} · ${linha.loja}` : undefined}>
                    {linha.fornecedor}
                  </td>
                  <td className="max-w-0 px-2 py-2.5">
                    <CelulaDoProduto produtos={linha.produtos} coluna="codigo" aoAbrir={() => setProdutosAbertos(linha)} />
                  </td>
                  <td className="max-w-0 px-2 py-2.5">
                    <CelulaDoProduto produtos={linha.produtos} coluna="nome" aoAbrir={() => setProdutosAbertos(linha)} />
                  </td>
                  <td className="px-2 py-2.5">
                    <CelulaDoProduto produtos={linha.produtos} coluna="quantidade" aoAbrir={() => setProdutosAbertos(linha)} />
                  </td>
                  {veCusto && <td className="px-3 py-2.5 text-right tabular-nums">{moeda.format(linha.total)}</td>}
                  <td className="whitespace-nowrap px-3 py-2.5 tabular-nums text-suave">
                    <TextoDoPrazo prazo={linha.prazo} faltam={linha.prazoFaltam} atraso={{ itens: linha.atrasoItens, dias: linha.atrasoDias, desde: linha.atrasoDesde, de: linha.itens }} />
                  </td>
                  <td className="px-3 py-2.5">
                    <span className="flex items-center gap-1.5">
                      <SeloDoStatus status={linha.status} fase={linha.fase} />
                      {/* O "!" junta os motivos (atraso, rastreio, situacao no AliExpress, sem produto, entregue): um por linha. */}
                      {linha.alertas?.length > 0 && (
                        <span
                          className="inline-flex h-4 w-4 shrink-0 cursor-help items-center justify-center rounded-full bg-amber-500 text-[10px] font-bold text-white"
                          title={linha.alertas.join("\n")}
                          aria-label={linha.alertas.join(" ")}
                        >
                          !
                        </span>
                      )}
                    </span>
                  </td>
                  {podeExcluir && (
                    <td className="px-2 py-1.5" onClick={(evento) => evento.stopPropagation()}>
                      {(() => {
                        // Pedido do AliExpress nao se apaga: a proxima importacao o recriaria (cancelado fica no historico).
                        const doAliExpress = linha.origem !== "RISE";
                        const pode = PODE_EXCLUIR.includes(linha.status) && !doAliExpress;
                        const motivo = doAliExpress
                          ? `Pedido do ${linha.origem === "MERCADO_LIVRE" ? "Mercado Livre" : "AliExpress"} não se apaga`
                          : pode
                          ? `Excluir ${linha.codigo}`
                          : linha.status === "ENVIADO"
                            ? "Pedido enviado: cancele antes de excluir"
                            : "Pedido com estoque lançado guarda o histórico e não é excluído";
                        return (
                          <button
                            type="button"
                            disabled={!pode}
                            onClick={() => setExcluindo(linha)}
                            aria-label={motivo}
                            title={motivo}
                            className="inline-flex rounded-md p-2 text-suave transition-colors hover:bg-rose-50 hover:text-rose-600 disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-suave"
                          >
                            <Trash2 size={16} />
                          </button>
                        );
                      })()}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {erroAoExcluir && <p className="mt-3 text-sm text-rose-600" role="alert">{erroAoExcluir}</p>}
      {produtosAbertos && (
        <JanelaProdutosDoPedido codigo={produtosAbertos.codigo} produtos={produtosAbertos.produtos} aCaminho={produtosAbertos.aCaminho} aoFechar={() => setProdutosAbertos(null)} />
      )}
      {excluindo && (
        <Pergunta
          titulo={`Excluir ${excluindo.codigo}?`}
          confirmar="Excluir pedido"
          destrutiva
          ocupado={ocupado}
          aoRecuar={() => setExcluindo(null)}
          aoConfirmar={confirmarExclusao}
        >
          Pedido de {excluindo.fornecedor}, com {excluindo.itens} {excluindo.itens === 1 ? "item" : "itens"}. O pedido, os itens e o arquivo da proposta
          somem; não dá para desfazer.
        </Pergunta>
      )}
    </>
  );
}
