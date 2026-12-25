import Link from "next/link";
import { MessageSquareWarning, ShoppingCart } from "lucide-react";

import { diaIso } from "@/components/pedidos/formato";
import { BotaoNovaVenda } from "@/components/pedidos/rascunho/BotoesDoRascunho";
import VendasComSelecao from "@/components/pedidos/VendasComSelecao";
import { SITUACOES, STATUS, TEXTO_DO_STATUS_DO_ENVIO } from "@/components/pedidos/textos";
import NavegacaoDoTopo from "@/components/mercados/NavegacaoDoTopo";
import { LembrarLista } from "@/components/ui/ListaLembrada";
import Paginacao from "@/components/mercados/Paginacao";
import AvisoBanco from "@/components/ui/AvisoBanco";
import EmptyState from "@/components/ui/EmptyState";
import PageHeader from "@/components/ui/PageHeader";
import TourGuiado from "@/components/ui/TourGuiado";
import { PASSOS_DE_VENDAS } from "@/lib/tour/vendas";
import { exigirAcessoNaPagina } from "@/lib/acessos/servidor";
import ResumoDosCanais from "@/components/pedidos/ResumoDosCanais";
import { etapasDasConferidasParadas, etapasSemFalhar } from "@/lib/conferencia/paradas";
import { contarEmSeparacao, contarEnviosDeHoje, listarPedidosDeVenda, opcoesDasColunas } from "@/lib/pedidos/banco";
import { projetarLinhaDaLista } from "@/lib/pedidos/projecao";
import { vendasSemRespostaDoBling } from "@/lib/pedidos/rascunho/banco";
import { porPaginaDaUrl } from "@/lib/porPagina";

export const metadata = { title: "Vendas | Sistema Rise" };
export const dynamic = "force-dynamic";

const CANAIS = ["BLING", "LOJA_INTEGRADA", "MERCADO_LIVRE"];
const ORDENACOES = ["canal", "numero", "data", "cliente", "total", "status", "lucro", "venda"];
const DESPACHOS = ["hoje", "separacao"];

const lista = (valor) => [valor ?? []].flat().map(String);
const umDe = (valor) => String((Array.isArray(valor) ? valor[0] : valor) ?? "").trim();
const ehDia = (texto) => /^\d{4}-\d{2}-\d{2}$/.test(texto);

/**
 * O mesmo dia do mes anterior ("2026-11-07" -> "2026-10-07"; 31/03 -> 28 ou 29/02): o inicio do periodo padrao de 1
 * mes (pedido do dono em 07/11/2026: "Por padrao de marcar inicio e fim em periodo de 1 mes").
 */
function umMesAntes(dia) {
  const [ano, mes, d] = dia.split("-").map(Number);
  const anoAntes = mes === 1 ? ano - 1 : ano;
  const mesAntes = mes === 1 ? 12 : mes - 1;
  const ultimoDia = new Date(Date.UTC(anoAntes, mesAntes, 0)).getUTCDate();
  return `${anoAntes}-${String(mesAntes).padStart(2, "0")}-${String(Math.min(d, ultimoDia)).padStart(2, "0")}`;
}


/**
 * Pedidos de venda (spec 5.10): os pedidos do ML, da LI e do Bling que o worker le a cada 5 minutos. Nesta tela o
 * operador ve primeiro os pedidos que pedem acao e a acao principal e abrir o pedido. Periodo padrao: os ultimos 30
 * dias (`desde`/`ate` na URL, dias de Sao Paulo). O lucro so aparece para quem ve custo (`dado.custo`).
 *
 * Folha de separacao (05/12/2026): o operador marca as vendas e imprime a folha (`VendasComSelecao`); o "Enviar hoje" lista
 * so o que falta imprimir e o "Em separacao", o que ja foi impresso e ainda nao saiu.
 */
export default async function PedidosDeVendaPage({ searchParams }) {
  const acesso = await exigirAcessoNaPagina("tela.pedidos", "ver");
  const params = await searchParams;

  const busca = umDe(params?.q);
  // Periodo padrao: de hoje a 1 mes atras, as DUAS pontas preenchidas no calendario (o "ate" ficava em branco).
  const hoje = diaIso(new Date());
  const desde = ehDia(umDe(params?.desde)) ? umDe(params.desde) : umMesAntes(hoje);
  const ate = ehDia(umDe(params?.ate)) ? umDe(params.ate) : hoje;
  const canais = lista(params?.canal).filter((canal) => CANAIS.includes(canal));
  const status = lista(params?.status).filter((valor) => STATUS.includes(valor));
  const envio = lista(params?.envio).filter((valor) => valor in TEXTO_DO_STATUS_DO_ENVIO);
  // O status unico da coluna Status (08/11/2026); `status` e `envio` continuam valendo para link antigo.
  const situacoes = lista(params?.situacao).filter((valor) => SITUACOES.includes(valor));
  // Filtros das colunas Codigo e Local (parametro repetido, como o canal).
  const codigos = lista(params?.codigo).map((v) => v.trim().slice(0, 100)).filter(Boolean).slice(0, 50);
  const locais = lista(params?.local).map((v) => v.trim().slice(0, 100)).filter(Boolean).slice(0, 50);
  const soComAviso = umDe(params?.aviso) === "1";
  // "Conferidas paradas" (Tarefa 7b): as conferidas que pararam no meio das etapas, ignorando o periodo.
  const soParadas = umDe(params?.parada) === "1";
  // "Enviar hoje" (08/11/2026): a postar ate o fim de hoje, atrasados juntos; ignora o periodo. "Em separacao"
  // (05/12/2026): as impressas na folha que ainda nao sairam.
  const despacho = DESPACHOS.includes(umDe(params?.despacho)) ? umDe(params.despacho) : "";
  const agora = new Date();
  const ordenar = ORDENACOES.includes(umDe(params?.ordenar)) ? umDe(params.ordenar) : "";
  const direcao = umDe(params?.direcao) === "asc" ? "asc" : "desc";
  const porPagina = porPaginaDaUrl(umDe(params?.por));
  const paginaPedida = Math.max(1, Number.parseInt(umDe(params?.pagina), 10) || 1);
  const veLucro = acesso.pode("dado.custo", "ver");
  // Imprimir a folha marca a venda em separacao: sem essa acao, nem quadradinho nem botao.
  const podeImprimir = acesso.pode("acao.pedidos.marcarSeparacao", "executar");
  const podeConferir = acesso.pode("acao.pedidos.conferir", "executar");
  // Sem rascunhos desde 24/12/2026 (pedido do dono): a venda nova so existe depois do Confirmar. O `?rascunhos=1` antigo
  // e ignorado; o que sobra para mostrar aqui e a venda que ficou sem resposta do Bling, num aviso com o link.
  const podeEditarVenda = acesso.pode("acao.pedidos.editar", "executar");

  let resultado = null;
  // As opcoes do filtro de Status e Envio e as caixinhas dos canais saem do mesmo filtro da lista (sem a pagina).
  let opcoes = null;
  let enviosDeHoje = null;
  // Pedido -> etapa em que a conferida parou: uma conta so, para o filtro, o numero do botao e a linha.
  let etapas = new Map();
  let emSeparacao = null;
  let semResposta = [];
  let erro = null;
  try {
    // Com o filtro ligado a conta DECIDE a lista: falhou, o erro da lista aparece. Sem ele ela so enfeita (a linha e o numero
    // do botao): corre junto com as outras leituras e, se falhar, a lista carrega sem ela.
    if (soParadas) etapas = await etapasDasConferidasParadas();
    const etapasEmParalelo = soParadas ? null : etapasSemFalhar();
    const filtro = {
      busca,
      // O dia inteiro de Sao Paulo nas duas pontas (o Brasil nao tem horario de verao: -03:00 o ano todo).
      desde: new Date(`${desde}T00:00:00.000-03:00`),
      ate: new Date(`${ate}T23:59:59.999-03:00`),
      canais,
      status,
      envio,
      situacoes,
      codigos,
      locais,
      soComAviso,
      despacho: despacho || undefined,
      paradas: soParadas ? [...etapas.keys()] : undefined,
      agora,
      ordenar: ordenar || undefined,
      direcao,
      porPagina,
    };
    let lidas;
    [resultado, opcoes, enviosDeHoje, emSeparacao, lidas] = await Promise.all([
      listarPedidosDeVenda({ ...filtro, pagina: paginaPedida }),
      opcoesDasColunas(filtro),
      contarEnviosDeHoje(agora),
      contarEmSeparacao(agora),
      etapasEmParalelo,
    ]);
    if (lidas) etapas = lidas;
    if (podeEditarVenda) semResposta = await vendasSemRespostaDoBling();
    // Pagina alem do fim (link antigo, filtro que encolheu a lista): mostra a ultima que existe.
    const ultima = Math.max(1, Math.ceil(resultado.total / porPagina));
    if (paginaPedida > ultima) resultado = await listarPedidosDeVenda({ ...filtro, pagina: ultima });
  } catch (e) {
    erro = e;
  }

  const total = resultado?.total ?? 0;
  const totalPaginas = Math.max(1, Math.ceil(total / porPagina));
  const pagina = Math.min(paginaPedida, totalPaginas);
  // Sem `dado.custo`, o lucro nao vai nem no conteudo da pagina (a coluna some, e o numero tambem).
  const linhas = (resultado?.linhas ?? []).map((linha) => projetarLinhaDaLista({ ...linha, etapaParada: etapas.get(linha.id) ?? null }, acesso.pode));
  const filtrando = Boolean(busca || canais.length || status.length || envio.length || situacoes.length || codigos.length || locais.length || soComAviso || soParadas || despacho || umDe(params?.desde) || umDe(params?.ate));

  return (
    <>
      <LembrarLista caminho="/pedidos" />
      <PageHeader
        titulo="Vendas"
        descricao={total === 1 ? "1 pedido no período." : `${total} pedidos no período.`}
        acao={
          <span className="inline-flex flex-wrap items-center justify-end gap-2">
            {/* As reclamacoes do Mercado Livre por motivo e efeito na reputacao (20/11/2026). */}
            <TourGuiado passos={PASSOS_DE_VENDAS} rotulo="Passo a passo da tela Vendas" />
            <Link href="/pedidos/reclamacoes" data-tour="reclamacoes" className="inline-flex items-center gap-1.5 rounded border border-borda px-3 py-1.5 text-sm text-acento hover:bg-fundo">
              <MessageSquareWarning size={14} />
              Reclamações
            </Link>
            {podeEditarVenda && (
              <span data-tour="nova-venda" className="inline-flex">
                <BotaoNovaVenda />
              </span>
            )}
          </span>
        }
      />

      {erro && <AvisoBanco erro={erro} />}

      {semResposta.length > 0 && (
        <p role="alert" className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-amber-300 bg-amber-50 px-4 py-2.5 text-sm text-amber-900">
          {semResposta.length === 1 ? "Uma venda ficou sem resposta do Bling ao confirmar:" : `${semResposta.length} vendas ficaram sem resposta do Bling ao confirmar:`}
          {semResposta.map((presa) => (
            <Link key={presa.numero} href={`/pedidos/rascunhos/${presa.numero}`} className="font-semibold underline">
              {presa.editaDaVenda ? `edição da Venda ${presa.editaDaVenda}` : "abrir a venda"}
            </Link>
          ))}
        </p>
      )}

      {/* As Metricas de faturamento (25/11/2026) tem o periodo delas, sem os filtros da lista; nascem no mes atual. */}
      <ResumoDosCanais hoje={hoje} />

      <VendasComSelecao
        // O endereco dos filtros: outro filtro, outra busca ou outra pagina zera a marcacao da folha.
        chave={JSON.stringify(params ?? {})}
        pode={{
          imprimir: podeImprimir,
          conferir: podeConferir,
          editar: podeEditarVenda,
          // Nota e etiqueta saem pela conferencia da venda: valem as duas permissoes, como nas acoes.
          emitirNF: podeConferir && acesso.pode("acao.pedidos.emitirNF", "executar"),
          etiqueta: podeConferir && acesso.pode("acao.envios.comprarEtiqueta", "executar"),
        }}
        filtros={{
          busca,
          desde,
          ate,
          hoje,
          canais,
          situacoes,
          soComAviso,
          contagemDasSituacoes: opcoes?.contagemDasSituacoes ?? null,
          enviarHoje: { ativo: despacho === "hoje", total: enviosDeHoje },
          emSeparacao: { ativo: despacho === "separacao", total: emSeparacao?.total ?? 0, atrasadas: emSeparacao?.atrasadas ?? 0 },
          paradas: { ativo: soParadas, total: etapas.size },
        }}
        // O "Lucro no período" que morava aqui saiu em 12/11/2026: a caixinha Geral do ResumoDosCanais mostra o lucro.
        navegacao={<NavegacaoDoTopo pagina={pagina} totalPaginas={totalPaginas} total={total} porPagina={porPagina} />}
        tabela={linhas.length > 0 ? { linhas, ordenar, direcao, veLucro, opcoes, filtros: { situacoes, codigos, locais }, agora: agora.toISOString() } : null}
      >
        {!erro && linhas.length === 0 ? (
          <EmptyState
            icone={ShoppingCart}
            titulo={filtrando ? "Nenhum pedido com esses filtros." : "Nenhum pedido lido ainda."}
            descricao={filtrando ? "Mude o período ou tire um filtro." : "O worker lê o ML, a LI e o Bling a cada 5 minutos."}
          />
        ) : (
          linhas.length > 0 &&
          totalPaginas > 1 && (
            <div className="mt-4">
              <Paginacao pagina={pagina} totalPaginas={totalPaginas} total={total} primeiro={(pagina - 1) * porPagina + 1} ultimo={(pagina - 1) * porPagina + linhas.length} />
            </div>
          )
        )}
      </VendasComSelecao>
    </>
  );
}
