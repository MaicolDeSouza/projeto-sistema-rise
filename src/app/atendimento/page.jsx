import Link from "next/link";

import AjustesDoAtendimento from "@/components/atendimento/AjustesDoAtendimento";
import { SITUACAO_DO_ATENDIMENTO } from "@/components/atendimento/formatos";
import TabelaDePerguntas from "@/components/atendimento/TabelaDePerguntas";
import NavegacaoDoTopo from "@/components/mercados/NavegacaoDoTopo";
import Paginacao from "@/components/mercados/Paginacao";
import CampoBusca from "@/components/ui/CampoBusca";
import LinkDeVolta from "@/components/ui/LinkDeVolta";
import TabelaDeReclamacoesLoja from "@/components/posVenda/TabelaDeReclamacoesLoja";
import PageHeader from "@/components/ui/PageHeader";
import { exigirAcessoNaPagina } from "@/lib/acessos/servidor";
import { contagemPorStatus, contarAbertas, listarAtendimentos } from "@/lib/atendimentoML/banco";
import { canalDaUrl } from "@/lib/atendimentoML/parametros";
import { mensagemDePosVendaLiberada, TEXTO_DA_TRAVA_DE_MENSAGENS } from "@/lib/atendimentoML/posVenda";
import { respostaDePerguntaLiberada, TEXTO_DA_TRAVA } from "@/lib/atendimentoML/enviar";
import { mensagemDeReclamacaoLiberada, TEXTO_DA_TRAVA_DE_RECLAMACOES } from "@/lib/atendimentoML/reclamacoes";
import { porPaginaDaUrl } from "@/lib/porPagina";
import { COLUNAS_ORDENAVEIS, contagemReclamacoesLoja, listarReclamacoesLoja, RESOLUCAO_ABERTA_POR_ENGANO } from "@/lib/posVenda/reclamacoesLoja";
import { lerConfiguracao } from "@/lib/riseAi/configuracao";

export const metadata = { title: "Pós-venda | Sistema Rise" };
export const dynamic = "force-dynamic";

const ORDENAVEIS = ["recebidaEm", "itemId", "idExterno", "textoDoCliente", "status"];

// As tres abas (`?tipo=mensagens`, `?tipo=reclamacoes`): as perguntas dos anuncios, as mensagens de quem ja comprou
// (fase 2) e as reclamacoes (fase 3).
const ABAS = [
  { tipo: "PERGUNTA", rotulo: "Perguntas", parametro: null },
  { tipo: "POS_VENDA", rotulo: "Mensagens", parametro: "mensagens" },
  { tipo: "RECLAMACAO", rotulo: "Reclamações", parametro: "reclamacoes" },
];
const esperando = (quantas, uma, varias) => (quantas === 0 ? null : quantas === 1 ? `1 ${uma}` : `${quantas} ${varias}`);

// As abas de canal, como as abas do cadastro de Produto (border-b-2, a ativa em border-acento). A Shopee ainda nao
// existe: fica desabilitada com o motivo no `title` (regra 8 do padrao visual).
const CLASSE_DA_ABA = (ativa) => `-mb-px inline-flex items-center border-b-2 px-4 py-2.5 text-sm font-medium transition-colors ${ativa ? "border-acento text-acento" : "border-transparent text-suave hover:text-texto"}`;

function CabecalhoDoPosVenda({ canal, descricao, acao }) {
  return (
    <>
      <LinkDeVolta href="/canais-de-venda" rotulo="Canais de Venda" />
      <PageHeader titulo="Pós-venda" descricao={descricao} acao={acao} />
      <nav className="mb-4 flex gap-1 border-b border-borda" aria-label="Canal">
        <Link href="/atendimento?canal=ml" aria-current={canal === "ml" ? "page" : undefined} className={CLASSE_DA_ABA(canal === "ml")}>
          Mercado Livre
        </Link>
        <Link href="/atendimento?canal=loja" aria-current={canal === "loja" ? "page" : undefined} className={CLASSE_DA_ABA(canal === "loja")}>
          Loja 4hobby
        </Link>
        <span aria-disabled="true" title="Em breve" className="-mb-px inline-flex cursor-not-allowed items-center border-b-2 border-transparent px-4 py-2.5 text-sm font-medium text-suave opacity-50">
          Shopee
        </span>
      </nav>
    </>
  );
}

/**
 * A aba Loja 4hobby (spec 5.4): as reclamacoes que o dono abre a mao nos pedidos do Bling e da Loja Integrada. Aqui o
 * operador ve primeiro as abertas e a acao principal e abrir uma e anotar o andamento. A lista segue o padrao das listas do
 * Rise: busca, chips de situacao, cabecalho que ordena e 25/100 por pagina.
 */
async function AbaLoja({ acesso, params }) {
  const status = params?.status === "ABERTA" || params?.status === "ENCERRADA" ? params.status : null;
  const busca = typeof params?.q === "string" ? params.q : "";
  const ordenar = COLUNAS_ORDENAVEIS.includes(params?.ordenar) ? params.ordenar : null;
  const direcao = params?.direcao === "desc" ? "desc" : "asc";
  const porPagina = porPaginaDaUrl(params?.por);
  const [lista, contagem] = await Promise.all([
    listarReclamacoesLoja({ status, busca, ordenar, direcao, pagina: Math.max(1, Number.parseInt(params?.pagina, 10) || 1), porPagina }),
    contagemReclamacoesLoja(),
  ]);
  const linhas = lista.itens.map((r) => ({
    id: r.id,
    numero: r.numero,
    motivo: r.motivo,
    status: r.status,
    abertaEm: r.abertaEm.toISOString(),
    notas: r._count.notas,
    pedido: { numero: r.pedido.numero, canal: r.pedido.canal, comprador: r.pedido.nomeDoComprador ?? null },
  }));
  const abertas = contagem.ABERTA;
  const pode = acesso.pode("acao.posVenda.reclamacaoLoja", "executar");
  return (
    <>
      <CabecalhoDoPosVenda canal="loja" descricao={abertas === 0 ? "Nenhuma reclamação aberta." : `${abertas} ${abertas === 1 ? "reclamação aberta" : "reclamações abertas"}.`} />
      {!pode && <p className="mb-3 text-sm text-amber-700">Você vê as reclamações, mas não tem a permissão de abrir e anotar.</p>}
      <div className="mb-3 flex flex-wrap items-start gap-3">
        <CampoBusca valorInicial={busca} rotulo="Buscar pelo número, pelo pedido ou pelo cliente" className="w-full max-w-sm" />
        <NavegacaoDoTopo pagina={lista.pagina} totalPaginas={lista.paginas} total={lista.total} porPagina={porPagina} />
      </div>
      <TabelaDeReclamacoesLoja linhas={linhas} status={status} contagem={contagem} abrirId={typeof params?.abrir === "string" ? params.abrir : null} pode={pode} resolucaoPorEngano={RESOLUCAO_ABERTA_POR_ENGANO} />
      {lista.paginas > 1 && (
        <div className="mt-4">
          <Paginacao pagina={lista.pagina} totalPaginas={lista.paginas} total={lista.total} primeiro={(lista.pagina - 1) * porPagina + 1} ultimo={Math.min(lista.pagina * porPagina, lista.total)} />
        </div>
      )}
    </>
  );
}

/**
 * Pos-venda (antes "Atendimento ML"; spec 2026-12-04-pos-venda-design.md, 5.5), com as abas de canal. O canal Mercado Livre e
 * o atendimento do ML, fase 1: as perguntas dos anuncios (spec 2026-11-24-atendimento-ml-design.md). Nesta tela o dono ve
 * primeiro as perguntas que esperam resposta, a mais antiga no alto; a acao principal e abrir a pergunta e responder.
 * So para quem tem `acao.atendimentoML.responder` (o dono pediu "apenas eu").
 */
export default async function AtendimentoPage({ searchParams }) {
  const acesso = await exigirAcessoNaPagina("tela.atendimento", "ver");
  const params = await searchParams;
  const canal = canalDaUrl(params);
  if (canal === "loja") return <AbaLoja acesso={acesso} params={params} />;
  const tipo = params?.tipo === "mensagens" ? "POS_VENDA" : params?.tipo === "reclamacoes" ? "RECLAMACAO" : "PERGUNTA";
  const mensagens = tipo === "POS_VENDA";
  const reclamacoes = tipo === "RECLAMACAO";
  const pedido = typeof params?.status === "string" ? params.status : "ABERTA";
  const status = pedido === "todas" ? null : SITUACAO_DO_ATENDIMENTO[pedido] ? pedido : "ABERTA";
  const busca = typeof params?.q === "string" ? params.q : "";
  const paginaPedida = Math.max(1, Number.parseInt(params?.pagina, 10) || 1);
  const POR_PAGINA = porPaginaDaUrl(params?.por);
  const ordenar = ORDENAVEIS.includes(params?.ordenar) ? params.ordenar : "recebidaEm";
  // Abertas: a mais antiga primeiro (e a que mais pesa no tempo de resposta). As outras: a mais recente primeiro.
  const direcao = params?.ordenar ? (params?.direcao === "desc" ? "desc" : "asc") : status === "ABERTA" ? "asc" : "desc";

  const [{ linhas, total }, contagem, config, perguntasAbertas, mensagensAbertas, reclamacoesAbertas] = await Promise.all([
    listarAtendimentos({ tipo, status, filtros: { texto: busca }, ordenar, direcao, pagina: paginaPedida, porPagina: POR_PAGINA }),
    contagemPorStatus(tipo),
    lerConfiguracao(),
    contarAbertas("PERGUNTA"),
    contarAbertas("POS_VENDA"),
    contarAbertas("RECLAMACAO"),
  ]);
  const abertasDaAba = { PERGUNTA: perguntasAbertas, POS_VENDA: mensagensAbertas, RECLAMACAO: reclamacoesAbertas };
  const totalPaginas = Math.max(1, Math.ceil(total / POR_PAGINA));
  const pagina = Math.min(paginaPedida, totalPaginas);
  const resumo = [esperando(perguntasAbertas, "pergunta", "perguntas"), esperando(mensagensAbertas, "mensagem", "mensagens"), esperando(reclamacoesAbertas, "reclamação", "reclamações")].filter(Boolean);
  const travaDesligada = reclamacoes ? (mensagemDeReclamacaoLiberada() ? null : TEXTO_DA_TRAVA_DE_RECLAMACOES) : mensagens ? (mensagemDePosVendaLiberada() ? null : TEXTO_DA_TRAVA_DE_MENSAGENS) : respostaDePerguntaLiberada() ? null : TEXTO_DA_TRAVA;
  const podeResponder = acesso.pode("acao.atendimentoML.responder", "executar");
  // A lista vai ao navegador sem o que a janela nao mostra.
  const naTela = linhas.map((l) => ({ id: l.id, tipo: l.tipo, idExterno: l.idExterno, limite: l.limite, bloqueado: Boolean(l.bloqueio), etapa: l.etapa ?? null, pedido: l.pedido, itemId: l.itemId, textoDoCliente: l.textoDoCliente, recebidaEm: l.recebidaEm.toISOString(), status: l.status, rascunho: l.rascunho, respostaEnviada: l.respostaEnviada, respondidaEm: l.respondidaEm?.toISOString() ?? null, respondidaVia: l.respondidaVia, anuncio: l.anuncio ? { titulo: l.anuncio.titulo, unidadesDoKit: l.anuncio.unidadesDoKit, foto: l.anuncio.foto } : null }));

  return (
    <>
      <CabecalhoDoPosVenda
        canal={canal}
        descricao={resumo.length === 0 ? "Nada esperando resposta." : `${new Intl.ListFormat("pt-BR", { style: "long", type: "conjunction" }).format(resumo)} esperando resposta.`}
        acao={<AjustesDoAtendimento prompt={config.atendimentoML?.prompt ?? ""} limite={config.atendimentoML?.limiteDaPergunta ?? 2000} podeEditar={podeResponder && acesso.pode("riseAi.configuracoes", "editar")} />}
      />
      <nav className="mb-4 flex gap-1 border-b border-borda" aria-label="Tipo de atendimento">
        {ABAS.map((aba) => {
          const ativa = aba.tipo === tipo;
          return (
            <Link
              key={aba.tipo}
              href={aba.parametro ? `/atendimento?tipo=${aba.parametro}` : "/atendimento"}
              aria-current={ativa ? "page" : undefined}
              className={`-mb-px inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium transition-colors ${ativa ? "border-acento text-acento" : "border-transparent text-suave hover:text-texto"}`}
            >
              {aba.rotulo}
              {abertasDaAba[aba.tipo] > 0 && <span className="rounded-full bg-amber-100 px-1.5 text-xs font-semibold text-amber-800 tabular-nums">{abertasDaAba[aba.tipo]}</span>}
            </Link>
          );
        })}
      </nav>
      {travaDesligada && <p className="mb-3 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-800">{travaDesligada} Você pode ler, pedir sugestão e guardar o rascunho; o envio ao Mercado Livre fica bloqueado.</p>}
      {!podeResponder && <p className="mb-3 text-sm text-amber-700">Você vê {reclamacoes ? "as reclamações" : mensagens ? "as mensagens" : "as perguntas"}, mas não tem a permissão de responder.</p>}
      <div className="mb-3 flex flex-wrap items-start gap-3">
        <CampoBusca valorInicial={busca} rotulo={reclamacoes ? "Buscar na mensagem ou pelo número da reclamação" : mensagens ? "Buscar na mensagem ou pelo número do pedido" : "Buscar no texto da pergunta"} className="w-full max-w-sm" />
        <NavegacaoDoTopo pagina={pagina} totalPaginas={totalPaginas} total={total} porPagina={POR_PAGINA} />
      </div>
      <TabelaDePerguntas linhas={naTela} status={status} contagem={contagem} tipo={tipo} />
      {totalPaginas > 1 && (
        <div className="mt-4">
          <Paginacao pagina={pagina} totalPaginas={totalPaginas} total={total} primeiro={(pagina - 1) * POR_PAGINA + 1} ultimo={Math.min(pagina * POR_PAGINA, total)} />
        </div>
      )}
    </>
  );
}
