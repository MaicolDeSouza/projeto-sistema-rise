"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Package } from "lucide-react";

import BolhaDeAjuda from "@/components/ui/BolhaDeAjuda";
import CabecalhoOrdenavel, { parametrosDaOrdenacao } from "@/components/ui/CabecalhoOrdenavel";
import FotoComLupa from "@/components/ui/FotoComLupa";

import { abreviarPagamento, abrirNoCanal, dataCompleta, diaMes, hora, linhasDoMercadoPago, linkNoBling, linkNoCanal, moedaComSinal, moeda } from "./formato";
import CopiarCodigo from "./CopiarCodigo";
import { DescricaoDiversos, FotosDaVenda } from "./DiversosDaVenda";
import FiltroDaColuna from "./FiltroDaColuna";
import IconeDoCanalDoPedido from "./IconeDoCanalDoPedido";
import { COR_DA_SITUACAO, TEXTO_DA_SITUACAO, TEXTO_DO_STATUS, TEXTO_DO_STATUS_DO_ENVIO, situacaoDoPedido } from "./textos";
import { situacaoDoDespacho } from "@/lib/pedidos/despacho";
import { vaiNaFolha } from "@/lib/pedidos/folha/dados";
import { horaDaVendaConhecida } from "@/lib/pedidos/horaDaVenda";
import { TEXTO_DA_ETAPA } from "@/lib/conferencia/passos";

// O prazo de envio (08/11/2026): vermelho atrasado, ambar hoje, o resto discreto.
const COR_DO_DESPACHO = { atrasado: "font-semibold text-red-700", hoje: "font-semibold text-amber-700", amanha: "text-suave", depois: "text-suave" };
const DICA_DO_PRAZO = {
  MERCADO_LIVRE: "Prazo do Mercado Livre para deixar na agência; passar dele conta na reputação",
  LOJA_INTEGRADA: "Loja Integrada: 24 horas depois do pagamento",
  BLING: "Bling: a data prevista do pedido de venda",
};

/** "falta 2× 900211 (previsão 12/11)", uma peca por linha: o `title` do status Aguardando peças. */
function textoDasFaltas(faltas) {
  return (faltas ?? []).map((peca) => `falta ${peca.falta}× ${peca.sku ?? "peça"}${peca.previsao ? ` (previsão ${peca.previsao})` : ""}`).join("\n");
}

function CelulaDoLucro({ linha }) {
  // Venda cancelada nao tem lucro; a devolvida ja tem o real (so o frete de retorno, como prejuizo), e o estimado
  // mostraria um lucro que nao existe mais.
  if (linha.status === "CANCELADO") return <span className="text-suave" title="Venda cancelada">—</span>;
  // Sem "~" e sempre o lucro REAL (pedido do dono em 09/11/2026, Opcao 1): a comissao e o frete que o ML informou; o estimado
  // so quando o real ainda nao existe (item sem custo). Divergencia (do estimado ou do Mercado Pago): o "!" ao lado.
  const mp = linha.mercadoPago ?? null;
  const conferido = mp?.estado === "bate" && linha.lucroReal !== null && linha.status !== "DEVOLVIDO";
  const temReal = linha.lucroReal !== null && linha.lucroReal !== undefined;
  const valor = temReal ? linha.lucroReal : linha.lucroEstimado;
  const divergente = linha.avisos?.includes("lucroDivergente") || linha.avisos?.includes("lucroDiferenteDoMercadoPago");
  if (valor === null || valor === undefined) return <span className="text-suave">—</span>;
  const negativo = valor < 0;
  const titulo =
    linha.status === "DEVOLVIDO"
      ? "Devolvido: a venda saiu do balanço e o frete de retorno fica como prejuízo"
      : !temReal
        ? "Lucro estimado (o real ainda não saiu: item sem custo)"
        : conferido
          ? "Lucro real"
          : linha.lucroFechado
            ? "Lucro real (fechado)"
            : `Lucro real até agora${linha.lucroEstimado !== null && linha.lucroEstimado !== undefined ? `; estimado: ${moeda.format(linha.lucroEstimado)}` : ""}`;
  // A explicacao abre ao passar o mouse ou clicar no lucro (BolhaDeAjuda com o valor como gatilho), nunca fixa na tela.
  const dica = [titulo, linha.avisos?.includes("lucroDivergente") ? "O real está diferente do estimado." : null, ...linhasDoMercadoPago(mp)].filter(Boolean);
  const cor = negativo ? "text-red-600" : valor > 0 ? "text-emerald-700" : "text-suave";
  // O % embaixo (pedido do dono em 05/11/2026) e a MARGEM: lucro ÷ receita dos produtos (desde 23/12/2026, pedido do dono:
  // "Quero que mude tudo para margem"; era o markup, lucro ÷ custo total). O devolvido saiu do balanco (receita zero) e nao tem %.
  const receita = linha.totalProdutos ?? linha.total;
  const custoTotal = receita - valor;
  const percentual = linha.status !== "DEVOLVIDO" && receita > 0 && custoTotal > 0 ? (valor / receita) * 100 : null;
  return (
    <BolhaDeAjuda variante="inline" texto={dica.map((linhaDaDica) => <span key={linhaDaDica} className="block">{linhaDaDica}</span>)}>
    <span className="inline-flex flex-col items-start">
      <span className="inline-flex items-center gap-1">
        {divergente && (
          <span aria-hidden="true" className="flex h-3.5 w-3.5 items-center justify-center rounded-full bg-amber-400 text-[9px] leading-none font-bold text-amber-950">
            !
          </span>
        )}
        {/* Verde quando deu lucro, vermelho quando deu prejuizo (pedido do dono em 04/11/2026); sem "~" desde 09/11/2026. */}
        <span className={`font-medium ${cor}`}>
          {moedaComSinal(valor)}
        </span>
      </span>
      {percentual !== null && (
        <span className={`text-xs ${cor}`}>{percentual.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%</span>
      )}
    </span>
    </BolhaDeAjuda>
  );
}

/**
 * Um produto da venda na coluna Descricao: o nome com o copiar (23/12/2026) e, embaixo, o codigo com o copiar e a
 * localizacao. `maisQuantos` e o "e mais N" da linha que mostra so o 1o item.
 */
function ItemDaVenda({ item, maisQuantos = 0 }) {
  return (
    <>
      {/* A linha inteira abre a venda (pedido do dono em 23/12/2026), entao o nome deixou de ser link; para copiar, o
          botao ao lado dele, igual ao do codigo. Codigo e localizacao embaixo do nome (duas colunas a menos). */}
      <span className="flex min-w-0 items-center">
        <span className="min-w-0 truncate">{item?.titulo ?? "—"}</span>
        {item?.titulo && <CopiarCodigo codigo={item.titulo} oQue="título" />}
      </span>
      <span className="flex h-5 min-w-0 items-center gap-1 text-xs text-suave">
        {item?.sku ? (
          <>
            <span className="select-text font-mono">{item.sku}</span>
            <CopiarCodigo codigo={item.sku} />
          </>
        ) : null}
        {item?.localizacao && (
          <span className="truncate" title="Localização no estoque">
            {item?.sku ? "· " : ""}
            <span className="font-mono">{item.localizacao}</span>
          </span>
        )}
        {maisQuantos > 0 && <span className="whitespace-nowrap">· e mais {maisQuantos}</span>}
      </span>
    </>
  );
}

// O numero do pedido e o "Bling N" abrem o pedido no sistema de origem, em outra aba (pedido do dono em 04/11/2026).
const linkExterno = "rounded hover:text-acento hover:underline focus-visible:outline-2 focus-visible:outline-acento";

/** Os ultimos 6 digitos do pedido (o numero inteiro fica na dica); numero curto aparece inteiro. */
const abreviarPedido = (numero) => {
  const texto = String(numero ?? "");
  return texto.length > 8 ? `…${texto.slice(-6)}` : texto;
};

/**
 * A lista de Vendas, na ordem do dono (04/11/2026): Foto, Qtd. ("2x"), Descrição, Código, Local, Total, Lucro, Status,
 * Data, Pedido (abreviado; abre o pedido no canal, e o "Bling N" no Bling) e Canal. Desde 08/11/2026 (pedido do dono,
 * Opcao 1) a coluna Status mostra UM status, o pedido e o envio juntos (`situacaoDoPedido`), com o prazo de envio embaixo
 * quando ha; o status do canal, o servico e o rastreio ficam na dica. So o Status filtra por um menu de marcar (Codigo e Local
 * viraram uma linha embaixo do nome, sem filtro, em 09/11/2026; Cliente entrou depois da foto)
 * (`FiltroDaColuna`). Linha-guia: o operador ve primeiro os pedidos que pedem acao (fundo ambar); a linha abre o pedido no Rise. Um
 * pedido com varios itens mostra "Diversos (N itens)" com o quadro dos itens ao passar o mouse (`DiversosDaVenda`,
 * 23/12/2026), e a linha INTEIRA abre o pedido (links, botoes e o quadradinho nao abrem). Ordenam: data, total, lucro e pedido (no banco, antes de paginar).
 *
 * `ordenavel={false}` deixa os cabecalhos parados e sem filtro (a aba Pedidos do cadastro do cliente).
 *
 * Folha de separacao (05/12/2026): a coluna Venda (o numero da venda no Rise, o das barras da folha) antes de Pedido;
 * com `selecao` ({ marcadas, aoAlternar, aoAlternarTodas }), a 1a coluna traz o quadradinho nas vendas que podem ir na
 * folha; e a linha que traz `itens` (o filtro "Enviar hoje") mostra todos os produtos da venda, um por linha.
 */
export default function TabelaPedidosDeVenda({ linhas, ordenar, direcao, veLucro, ordenavel = true, opcoes = null, filtros = null, agora = null, selecao = null }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  function trocarOrdenacao(campo) {
    const texto = parametrosDaOrdenacao(searchParams, campo, ordenar, direcao).toString();
    router.push(texto ? `${pathname}?${texto}` : pathname);
  }

  // `mudancas`: { parametro: [valores] } (parametro repetido na URL; lista vazia tira o filtro).
  function filtrar(mudancas) {
    const params = new URLSearchParams(searchParams);
    for (const [parametro, valores] of Object.entries(mudancas)) {
      params.delete(parametro);
      for (const valor of valores) params.append(parametro, valor);
    }
    params.delete("pagina");
    const texto = params.toString();
    router.push(texto ? `${pathname}?${texto}` : pathname);
  }

  const cabecalho = (campo, rotulo, className = "") =>
    ordenavel ? (
      <CabecalhoOrdenavel campo={campo} rotulo={rotulo} ordenar={ordenar} direcao={direcao} aoClicar={trocarOrdenacao} className={`px-2! ${className}`} />
    ) : (
      <th className={`px-2 py-2.5 font-medium ${className}`}>{rotulo}</th>
    );
  const fixo = (rotulo, className = "") => <th className={`px-2 py-2.5 font-medium ${className}`}>{rotulo}</th>;
  const filtravel = ordenavel && opcoes && filtros;
  // A coluna Cliente (09/11/2026) so na lista de Vendas: na aba Pedidos do cadastro do cliente (`ordenavel={false}`) todos
  // os pedidos sao do mesmo cliente.
  const comCliente = ordenavel;
  const comoOpcoes = (valores, textos = null, cores = null) => valores.map((valor) => ({ valor, texto: textos?.[valor] ?? valor, cor: cores?.[valor] }));
  // A opcao marcada que saiu da lista (outro filtro a escondeu) continua no menu, para poder desmarcar.
  const comAtuais = (valores, atuais) => [...valores, ...atuais.filter((valor) => !valores.includes(valor))];
  // O quadradinho do cabecalho: todas as marcaveis DESTA pagina.
  const marcaveis = selecao ? linhas.filter(vaiNaFolha).length : 0;
  const todasMarcadas = marcaveis > 0 && selecao.marcadas.size === marcaveis;
  const quadradinho = "h-4 w-4 cursor-pointer rounded border-borda accent-acento disabled:cursor-not-allowed disabled:opacity-40";

  return (
    <div className="overflow-x-auto rounded-lg border border-borda bg-superficie">
      {/* Larguras FIXAS (pedido do dono em 04/11/2026: ao filtrar, as colunas mudavam de lugar e a leitura se perdia). So a
          Descricao ocupa o que sobra; o que nao cabe numa coluna e cortado com reticencias (`truncate`) e abre ao passar
          o mouse. */}
      {/* Largura minima: as colunas fixas somam ~56rem, e numa tela estreita a Descricao sumia (ficava com 0). Abaixo disso a
          tabela rola de lado e a Descricao guarda ~10rem. A coluna Venda (4.25rem) e o quadradinho (2rem) entraram em
          05/12/2026; para a lista nao rolar de lado em 1366 px com o menu aberto (1060 px), o Cliente cedeu 1rem e a Data
          0.5rem, e com o quadradinho a Descricao guarda 9rem. */}
      <table data-tour="tabela" className={`w-full table-fixed text-sm ${selecao ? "min-w-[66.25rem]" : "min-w-[66rem]"}`}>
        <colgroup>
          {selecao && <col style={{ width: "2rem" }} />}
          <col style={{ width: "3.25rem" }} />
          {/* Cliente logo depois da foto (pedido do dono em 09/11/2026); fora da aba Pedidos do proprio cliente. */}
          {comCliente && <col style={{ width: "8rem" }} />}
          <col style={{ width: "2.75rem" }} />
          {/* Codigo e localizacao moram embaixo do nome desde 09/11/2026 (pedido do dono: "seriam 02 colunas a menos"). */}
          <col />
          {/* Total com 8rem: cabe ate "R$ 1.234,56 c/ frete" (05/11/2026); o que passar corta e abre ao passar o mouse. */}
          <col style={{ width: "8rem" }} />
          {veLucro && <col style={{ width: "5.75rem" }} />}
          {/* Status unico com o prazo embaixo (08/11/2026): cabe "Aguardando pagamento" e "Atrasado: era sex 07/11 até 16:30". */}
          <col style={{ width: "10.25rem" }} />
          {/* Data em cima e hora embaixo (09/11/2026). */}
          <col style={{ width: "4rem" }} />
          {/* Venda: o numero da venda no Rise, em negrito; a largura e a do cabecalho com a seta de ordenar. */}
          <col style={{ width: "4.25rem" }} />
          <col style={{ width: "5.75rem" }} />
          <col style={{ width: "3.25rem" }} />
        </colgroup>
        <thead className="border-b border-borda bg-fundo text-left text-xs tracking-wide text-suave uppercase">
          {/* Divisoria entre as colunas (pedido do dono em 04/11/2026: pareciam todas juntas). */}
          <tr className="divide-x divide-borda">
            {selecao && (
              <th className="px-1 py-2.5 text-center" data-tour="marcar">
                <input
                  type="checkbox"
                  aria-label="Marcar todas"
                  title={marcaveis === 0 ? "Nenhuma venda desta página pode ir na folha de separação" : todasMarcadas ? "Desmarcar todas" : "Marcar todas as vendas desta página que podem ir na folha de separação"}
                  checked={todasMarcadas}
                  disabled={marcaveis === 0}
                  ref={(caixa) => {
                    if (caixa) caixa.indeterminate = selecao.marcadas.size > 0 && !todasMarcadas;
                  }}
                  onChange={selecao.aoAlternarTodas}
                  className={`${quadradinho} align-middle`}
                />
              </th>
            )}
            {fixo(<span className="sr-only">Foto</span>, "w-px")}
            {comCliente && fixo("Cliente")}
            {fixo("Qtd.", "w-px whitespace-nowrap text-right")}
            {fixo("Descrição")}
            {cabecalho("total", "Total", "w-px whitespace-nowrap")}
            {veLucro && cabecalho("lucro", "Lucro", "w-px whitespace-nowrap")}
            {filtravel ? (
              <FiltroDaColuna
                rotulo="Status"
                className="whitespace-nowrap"
                grupos={[{ parametro: "situacao", opcoes: comoOpcoes(comAtuais(opcoes.situacoes ?? [], filtros.situacoes), TEXTO_DA_SITUACAO, COR_DA_SITUACAO), atuais: filtros.situacoes }]}
                aoMudar={filtrar}
              />
            ) : (
              fixo("Status", "w-px whitespace-nowrap")
            )}
            {cabecalho("data", "Data", "w-px whitespace-nowrap")}
            {cabecalho("venda", "Venda", "w-px whitespace-nowrap")}
            {cabecalho("numero", "Pedido", "w-px whitespace-nowrap")}
            {fixo("Canal", "w-px")}
          </tr>
        </thead>
        <tbody className="divide-y divide-borda">
          {linhas.map((linha) => {
            const pedeAcao = linha.avisos?.length > 0 || linha.status === "AGUARDANDO_PECAS";
            const href = `/pedidos/${linha.id}`;
            const situacao = situacaoDoPedido(linha);
            const envioDetalhe = linha.envio?.servico ?? linha.envio?.transportadora ?? null;
            // A dica guarda o que a coluna deixou de mostrar: o status do pedido e o do envio, o servico, o rastreio, as
            // pecas em falta e a situacao escrita pelo canal.
            const tituloDoStatus = [
              `Pedido: ${TEXTO_DO_STATUS[linha.status] ?? linha.status}`,
              // Servico nao tem envio (04/12/2026): a dica nao fala dele.
              linha.soServico ? "Só serviço, sem envio" : `Envio: ${TEXTO_DO_STATUS_DO_ENVIO[linha.statusDoEnvio] ?? linha.statusDoEnvio}${envioDetalhe ? ` · ${envioDetalhe}` : ""}`,
              linha.envio?.rastreio ? `Rastreio: ${linha.envio.rastreio}` : null,
              linha.status === "AGUARDANDO_PECAS" && linha.faltas?.length > 0 ? textoDasFaltas(linha.faltas) : null,
              linha.statusDaOrigem ? `No canal: ${linha.statusDaOrigem}` : null,
            ]
              .filter(Boolean)
              .join("\n");
            const pagamento = abreviarPagamento(linha.pagamento);
            const noCanal = linkNoCanal(linha);
            const noBling = linha.origem !== "BLING" ? linkNoBling(linha) : null;
            const parar = (evento) => evento.stopPropagation();
            // "Enviar hoje": todos os produtos da venda, um por linha, cada um com 2,5rem para a Qtd. ficar ao lado do seu.
            const itens = Array.isArray(linha.itens) && linha.itens.length > 1 ? linha.itens : null;
            const marcada = selecao?.marcadas.has(linha.id) ?? false;
            // Venda de varios produtos (23/12/2026): "Diversos (N itens)" no lugar do 1o item; no "Enviar hoje" (`itens`)
            // continua um produto por linha, que e a lista de quem separa.
            const diversos = !itens && Array.isArray(linha.diversos) && linha.diversos.length > 1 ? linha.diversos : null;
            // A linha inteira abre a venda na aba Dados do cliente (pedido do dono em 23/12/2026). Nao abre quando o
            // clique foi num link, botao ou quadradinho (cada um faz so o seu) nem quando ele terminou uma selecao de
            // texto. Ctrl/Cmd + clique abre em outra aba, como um link.
            const abrir = (evento) => {
              if (evento.target.closest("a, button, input, label")) return;
              if (String(window.getSelection?.() ?? "").trim()) return;
              if (evento.ctrlKey || evento.metaKey) window.open(`${href}?aba=geral`, "_blank", "noopener");
              else router.push(`${href}?aba=geral`);
            };
            return (
              <tr
                key={linha.id}
                onClick={abrir}
                className={`group cursor-pointer divide-x divide-borda transition-colors ${marcada ? "bg-acento/10 hover:bg-acento/20" : pedeAcao ? "bg-amber-50 hover:bg-amber-200/70" : "hover:bg-sky-100/80"}`}
              >
                {selecao && (
                  <td className="px-1 py-2 text-center">
                    {vaiNaFolha(linha) && (
                      // O rotulo cobre a celula inteira: o alvo do clique e maior que o quadradinho.
                      <label className="-mx-1 -my-2 flex cursor-pointer items-center justify-center px-1 py-2">
                        <input
                          type="checkbox"
                          aria-label={`Marcar a venda ${linha.numeroDaVenda} para a folha de separação`}
                          checked={marcada}
                          onChange={() => selecao.aoAlternar(linha.id)}
                          className={quadradinho}
                        />
                      </label>
                    )}
                  </td>
                )}
                <td className={`px-2 py-2 ${itens ? "align-top" : ""}`}>
                  {diversos ? (
                    <FotosDaVenda itens={diversos} />
                  ) : linha.item?.foto ? (
                    <FotoComLupa src={linha.item.foto} alt={linha.item.titulo} className="h-9 w-9" />
                  ) : (
                    <span className="flex h-9 w-9 items-center justify-center rounded border border-borda bg-fundo text-suave">
                      <Package size={15} aria-hidden="true" />
                    </span>
                  )}
                </td>
                {/* O cliente abre o pedido na aba Dados do cliente (pedido do dono em 09/11/2026). */}
                {comCliente && (
                  <td className="max-w-0 px-2 py-2">
                    <Link
                      href={`${href}?aba=geral`}
                      title="Abrir o pedido na aba Dados do cliente"
                      className="block truncate hover:text-acento hover:underline focus-visible:outline-2 focus-visible:outline-acento"
                    >
                      {linha.cliente?.nome ?? linha.nomeDoComprador ?? "—"}
                    </Link>
                  </td>
                )}
                {/* "1x" e o kit vendido; as unidades do kit ficam so na dica (pedido do dono em 09/11/2026: o "20 un." embaixo
                    deixava confuso). */}
                {itens ? (
                  <>
                    <td className="whitespace-nowrap px-2 py-2 text-right align-top font-medium tabular-nums">
                      {itens.map((item, indice) => (
                        <span key={indice} className="block h-10 leading-5" title={item.unidadesPorKit > 1 ? `Kit de ${item.unidadesPorKit} unidades` : undefined}>
                          {item.quantidade ? `${item.quantidade}x` : "—"}
                        </span>
                      ))}
                    </td>
                    <td className="max-w-0 px-2 py-2 align-top">
                      {itens.map((item, indice) => (
                        <div key={indice} className="h-10">
                          <ItemDaVenda item={item} />
                        </div>
                      ))}
                    </td>
                  </>
                ) : diversos ? (
                  <>
                    {/* A quantidade de cada produto fica no quadro; a de um so aqui enganaria (decisao do dono). */}
                    <td className="px-2 py-2 text-right text-suave" title="Vários produtos: a quantidade de cada um aparece ao passar o mouse na descrição">
                      —
                    </td>
                    <td className="max-w-0 px-2 py-2">
                      <DescricaoDiversos itens={diversos} />
                    </td>
                  </>
                ) : (
                  <>
                    <td
                      className="whitespace-nowrap px-2 py-2 text-right font-medium tabular-nums"
                      title={linha.item?.unidadesPorKit > 1 ? `Kit de ${linha.item.unidadesPorKit} unidades` : undefined}
                    >
                      {linha.item?.quantidade ? `${linha.item.quantidade}x` : "—"}
                    </td>
                    <td className="max-w-0 px-2 py-2">
                      {/* Com `itens` (o "Enviar hoje") a venda de um produto so nao tem "e mais N" a mostrar. */}
                      <ItemDaVenda item={linha.item} maisQuantos={Array.isArray(linha.itens) ? 0 : linha.quantidadeDeItens - 1} />
                    </td>
                  </>
                )}
                {/* Em cima o valor do anuncio (os produtos); embaixo, so quando o cliente pagou frete, o total com o frete
                    (pedido do dono em 04/11/2026). A forma de pagamento fica na dica (tem aba propria no pedido). */}
                <td className="whitespace-nowrap px-2 py-2 text-left tabular-nums" title={pagamento ? `Pagamento: ${pagamento}` : undefined}>
                  {moeda.format(linha.totalProdutos ?? linha.total ?? 0)}
                  {Number(linha.freteCobrado) > 0 && <span className="block truncate text-xs text-suave">{moeda.format(linha.total ?? 0)} c/ frete</span>}
                </td>
                {veLucro && (
                  <td className="whitespace-nowrap px-2 py-2 text-left tabular-nums">
                    <CelulaDoLucro linha={linha} />
                  </td>
                )}
                {/* Status: UM status (pedido do dono em 08/11/2026: "em vendas o status tem 02 informacoes. Quero apenas 1",
                    Opcao 1) e, embaixo, o prazo de envio de cada canal ("com relacao ao prazo quero que mostre [na coluna]
                    de status"). O resto vai para a dica. */}
                <td className="max-w-0 px-2 py-2">
                  <span className="flex min-w-0 items-center gap-1.5" title={tituloDoStatus}>
                    <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${COR_DA_SITUACAO[situacao] ?? "bg-zinc-300"}`} />
                    <span className="truncate">{TEXTO_DA_SITUACAO[situacao] ?? situacao}</span>
                  </span>
                  {/* So com o "agora" do servidor (a lista de Pedidos): a aba do cliente nao mostra, para nao divergir na hidratacao. */}
                  {(() => {
                    const despacho = agora && !linha.soServico ? situacaoDoDespacho(linha, agora) : null;
                    if (!despacho) return null;
                    return (
                      <span className={`block truncate text-xs ${COR_DO_DESPACHO[despacho.chave]}`} title={DICA_DO_PRAZO[linha.origem] ?? "Prazo de envio"}>
                        {despacho.texto}
                      </span>
                    );
                  })()}
                </td>
                {/* Data em cima e hora embaixo (pedido do dono em 09/11/2026). */}
                <td className="whitespace-nowrap px-2 py-2 tabular-nums" title={dataCompleta(linha.dataDaVenda)}>
                  <span className="block">{diaMes(linha.dataDaVenda) || "—"}</span>
                  {/* Pedido do Bling sem hora conhecida (o Bling so tem a data): sem a linha da hora. */}
                  {horaDaVendaConhecida(linha) && <span className="block text-xs text-suave">{hora(linha.dataDaVenda)}</span>}
                </td>
                <td className="truncate px-2 py-2 font-semibold tabular-nums" title={linha.numeroDaVenda ? `Venda ${linha.numeroDaVenda} no Rise (o número da folha de separação)` : undefined}>
                  <span className="block">{linha.numeroDaVenda ?? "—"}</span>
                  {/* Conferencia de vendas, entrega 1: a venda bipada e fechada na janela "Conferir vendas". */}
                  {/* Conferida que parou no meio (Tarefa 7b): a etapa no lugar do selo, em ambar (pede acao). */}
                  {linha.conferida && linha.etapaParada ? (
                    <span className="block text-[11px] font-medium text-amber-700" title="Conferida, mas parou nesta etapa">
                      {TEXTO_DA_ETAPA[linha.etapaParada] ?? "Parada"}
                    </span>
                  ) : (
                    linha.conferida && <span className="block text-[11px] font-medium text-emerald-700">Conferida</span>
                  )}
                </td>
                <td className="truncate px-2 py-2 text-left font-mono text-xs font-semibold">
                  {noCanal ? (
                    <a href={noCanal} target="_blank" rel="noreferrer" onClick={parar} title={`${abrirNoCanal(linha.origem)}: ${linha.numero}`} className={linkExterno}>
                      {linha.origem === "MERCADO_LIVRE" && <span className="mr-1 font-sans font-semibold text-suave">ML</span>}
                      {abreviarPedido(linha.numero)}
                    </a>
                  ) : (
                    <span title={linha.numero}>{abreviarPedido(linha.numero)}</span>
                  )}
                  {/* Carrinho do ML (04/12/2026): uma venda com N pedidos do ML, um envio e uma etiqueta. */}
                  {linha.pedidosNoCarrinho > 1 && (
                    <span className="block font-sans text-[11px] font-medium text-acento" title={`Carrinho do Mercado Livre: ${linha.pedidosNoCarrinho} pedidos, um envio`}>
                      Carrinho ({linha.pedidosNoCarrinho})
                    </span>
                  )}
                  {noBling && (
                    <a href={noBling} target="_blank" rel="noreferrer" onClick={parar} title="Abrir no Bling" className={`block font-sans text-[11px] font-normal text-suave ${linkExterno}`}>
                      Bling {linha.blingNumero}
                    </a>
                  )}
                </td>
                <td className="px-2 py-2">
                  <IconeDoCanalDoPedido canal={linha.canal} avisos={linha.avisos} doRise={linha.doRise} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
