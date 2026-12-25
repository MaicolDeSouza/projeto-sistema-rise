import { notFound } from "next/navigation";

import { dataCompleta } from "@/components/pedidos/formato";
import IconeDoCanalDoPedido from "@/components/pedidos/IconeDoCanalDoPedido";
import PedidoDeVenda from "@/components/pedidos/PedidoDeVenda";
import { COR_DO_STATUS, TEXTO_DO_STATUS } from "@/components/pedidos/textos";
import BolhaDeAjuda from "@/components/ui/BolhaDeAjuda";
import SetaDeSair from "@/components/pedidos/rascunho/SetaDeSair";
import { LugarDasAcoesNoTopo } from "@/components/ui/AcoesNoTopo";
import { SetaParaLista } from "@/components/ui/ListaLembrada";
import PageHeader from "@/components/ui/PageHeader";
import { exigirAcessoNaPagina } from "@/lib/acessos/servidor";
import { ordenarCondicoes } from "@/lib/condicoesDePagamento";
import { prisma } from "@/lib/db";
import { config } from "@/lib/integracoes/config";
import { linkDoWhatsappDoEnvio } from "@/lib/frete/aviso";
import { listarCaixas } from "@/lib/frete/caixas";
import { lerConfigDeFrete } from "@/lib/frete/configuracao";
import { cotacaoDaPropostaDoPedido, cotacaoParaATela, envioParaATela, lerEnvioDoPedido } from "@/lib/frete/envios";
import { envialiParaATela } from "@/lib/frete/enviali";
import { lerPedidoDeVenda } from "@/lib/pedidos/banco";
import { diaEmSaoPaulo, horaDaVendaConhecida } from "@/lib/pedidos/horaDaVenda";
import { projetarPedido } from "@/lib/pedidos/projecao";
import { impedimentosDeEditar } from "@/lib/pedidos/rascunho/edicao";
import { ultimaEdicaoDaVenda, vendaEditavelParaATela } from "@/lib/pedidos/rascunho/editar";
import { reclamacaoDoPedido } from "@/lib/posVenda/reclamacoesLoja";
import { FORMAS_DE_PAGAMENTO, hojeEmSaoPaulo } from "@/lib/propostas/regras";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }) {
  const { id } = await params;
  const pedido = await lerPedidoDeVenda(id).catch(() => null);
  return { title: pedido ? `Venda ${pedido.numeroDaVenda} | Sistema Rise` : "Venda | Sistema Rise" };
}

/**
 * Um pedido de venda (spec 5.10). Nesta tela o operador ve primeiro o status, o cliente e os avisos do pedido; a acao
 * principal e marcar em separacao. O que ele pode fazer vem de Acessos (`acao.pedidos.*`), e o lucro so com `dado.custo`.
 */
export default async function PedidoDeVendaPage({ params, searchParams }) {
  // A aba de abertura (09/11/2026): a linha da lista de Vendas abre "geral" (Cliente e itens; a aba "itens" saiu em 23/12/2026).
  const abaInicial = (await searchParams)?.aba;
  const acesso = await exigirAcessoNaPagina("tela.pedidos", "ver");
  const { id } = await params;
  // Dado pessoal e custo saem no servidor para quem nao os ve (o que vai ao componente de cliente chega ao navegador).
  const bruto = await lerPedidoDeVenda(id);
  const pedido = projetarPedido(bruto, acesso.pode);
  if (!pedido) notFound();
  // Os anexos da proposta (OC, e-mails) so para quem ve as propostas: o download (/api/propostas/anexos) exige o mesmo.
  const verPropostas = acesso.pode("tela.propostas", "ver");
  if (pedido.proposta && !verPropostas) pedido.proposta = { ...pedido.proposta, anexos: [] };

  const pode = {
    // Quem edita Vendas escreve as Observacoes da venda (05/12/2026); as outras acoes tem recurso proprio.
    editar: acesso.pode("tela.pedidos", "editar"),
    marcarSeparacao: acesso.pode("acao.pedidos.marcarSeparacao", "executar"),
    editarCustoDoFrete: acesso.pode("acao.pedidos.editarCustoDoFrete", "executar"),
    vincularCliente: acesso.pode("acao.pedidos.vincularCliente", "executar"),
    aceitarDivergencia: acesso.pode("acao.pedidos.aceitarDivergencia", "executar"),
    baixarNF: acesso.pode("acao.pedidos.baixarNF", "executar"),
    cotarFrete: acesso.pode("acao.envios.cotarNoPedido", "executar"),
    reclamarNaLoja: acesso.pode("acao.posVenda.reclamacaoLoja", "executar"),
    // O "Enviar NF ao cliente" e o "Emitir NF" do cartao Nota fiscal usam as acoes da conferencia.
    conferir: acesso.pode("acao.pedidos.conferir", "executar"),
    emitirNF: acesso.pode("acao.pedidos.emitirNF", "executar"),
    // "Clonar venda" (23/12/2026): quem edita vendas abre um rascunho com o cliente e os itens desta.
    editarVenda: acesso.pode("acao.pedidos.editar", "executar"),
    // O codigo da conta na aba Pagamento so vira link para quem abre Contas a receber.
    abrirConta: acesso.pode("tela.financeiro.receber", "ver"),
  };
  // "Editar venda" (23/12/2026): so a venda do Bling e so para quem edita vendas; o motivo apaga o botao (nota, enviada,
  // cancelada). A ultima alteracao salva leva a tela dela, onde mora o Desfazer.
  let edicao = null;
  if (pode.editarVenda && pedido.canal === "BLING" && pedido.origem === "BLING") {
    const ultima = await ultimaEdicaoDaVenda(pedido.id);
    edicao = { motivo: impedimentosDeEditar(pedido)[0] ?? null, ultima: ultima ? { numero: ultima.numero, desfeita: Boolean(ultima.desfeitoEm) } : null };
  }
  // A venda do Bling sem nota, nao enviada e nao cancelada abre JA EDITAVEL (pedido do dono em 24/12/2026): o pedido e
  // lido ao vivo no Bling (so leitura; nada e gravado ao abrir) e vira o formulario da aba Geral. A que nao pode ser
  // editada (nota, enviada, cancelada, venda de loja) abre so leitura com o motivo (`trava`).
  let edicaoNaTela = null;
  let trava = null;
  const motivoFixo = impedimentosDeEditar(pedido)[0] ?? null;
  if (motivoFixo) trava = { motivo: motivoFixo, definitiva: true };
  else if (pode.editarVenda) {
    const lida = await vendaEditavelParaATela(bruto).catch(() => ({ ok: false, erro: "Não foi possível ler o pedido no Bling agora." }));
    if (!lida.ok) trava = { motivo: lida.erro, definitiva: false, presa: lida.presa ?? null };
    else {
      const [condicoes, transportadoras, caixas] = await Promise.all([
        prisma.condicaoPagamento.findMany({ where: { ativo: true }, select: { id: true, nome: true } }),
        prisma.transportadora.findMany({ where: { ativo: true }, orderBy: { nome: "asc" }, select: { id: true, nome: true, nomeFantasia: true } }),
        listarCaixas({ soAtivas: true }),
      ]);
      const verLocal = acesso.pode("dado.localizacao", "ver");
      const verEstoque = acesso.pode("dado.estoqueExato", "ver");
      const cliente = lida.rascunho.cliente;
      // So o que a tela mostra vai ao navegador, ja sem o que este login nao ve (como na pagina da venda nova).
      edicaoNaTela = JSON.parse(
        JSON.stringify({
          assinatura: lida.assinatura,
          formas: FORMAS_DE_PAGAMENTO,
          condicoes: ordenarCondicoes(condicoes).map((c) => c.nome),
          transportadoras,
          caixas,
          rascunho: {
            ...lida.rascunho,
            itens: lida.rascunho.itens.map((item) => ({ ...item, localizacao: verLocal ? item.localizacao : null, estoque: verEstoque ? item.estoque : null })),
            verPropostas,
            cliente: cliente && !acesso.pode("dado.pessoalDoCliente", "ver") ? { id: cliente.id, nome: cliente.nome, nivel: cliente.nivel, enderecos: [] } : cliente,
          },
        }),
      );
    }
  }
  // A reclamacao da Loja 4hobby (a mais recente) vira o selo "Reclamacao N" no lugar do botao (so pedido do Bling e da LI).
  const reclamacaoLoja = pedido.canal === "BLING" || pedido.canal === "LOJA_INTEGRADA" ? await reclamacaoDoPedido(pedido.id) : null;
  // O envio pelo Rise (modulo de frete, fase 1): so no pedido do Bling (o ML usa o Mercado Envios e a LI o Enviali).
  // A etiqueta da Loja Integrada sai pelo Enviali (24/12/2026): a tela so le o que ja existe; gerar e cancelar ficam
  // atras da trava ENVIALI_ETIQUETA.
  const enviali = pedido.origem === "LOJA_INTEGRADA" ? await envialiParaATela(bruto).catch(() => null) : null;
  const frete =
    pedido.origem === "BLING"
      ? await Promise.all([lerEnvioDoPedido(pedido.id), listarCaixas({ soAtivas: true }), cotacaoDaPropostaDoPedido(pedido), lerConfigDeFrete()]).then(
          ([envio, caixas, cotacaoDaProposta, configDeFrete]) =>
            // So o que a aba mostra vai ao navegador: o envio sem remetente/destinatario (o link do WhatsApp sai pronto daqui,
            // e do e-mail so se diz se existe), a cotacao so com caixa e peso.
            JSON.parse(
              JSON.stringify({
                envio: envioParaATela(envio),
                caixas,
                cotacaoDaProposta: cotacaoParaATela(cotacaoDaProposta),
                podeComprar: acesso.pode("acao.envios.comprarEtiqueta", "executar"),
                podeAvisar: acesso.pode("acao.envios.avisarCliente", "executar"),
                travaLiberada: Boolean(config.travas.freteCompra),
                whatsapp: envio ? linkDoWhatsappDoEnvio(envio, pedido, configDeFrete) : null,
                temEmail: Boolean(envio?.destinatario?.email),
              }),
            ),
        )
      : null;

  return (
    <>
      <PageHeader
        // Com a venda editavel, a seta pergunta antes de descartar o que foi mudado (o editor ouve o pedido de saida).
        voltar={edicaoNaTela ? <SetaDeSair rotulo="Voltar aos pedidos" /> : <SetaParaLista caminho="/pedidos" rotulo="Voltar aos pedidos" />}
        acao={<LugarDasAcoesNoTopo />}
        titulo={
          <span className="inline-flex items-center gap-2.5">
            <IconeDoCanalDoPedido canal={pedido.canal} avisos={pedido.avisos} doRise={pedido.doRise} />
            {/* Um elemento so: solto no flex, o numero ficaria a um `gap` inteiro da palavra. */}
            <span className="tabular-nums">Venda {pedido.numeroDaVenda}</span>
          </span>
        }
        descricao={
          <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1">
            {/* O numero do canal (o do ML, da LI ou do Bling): o titulo passou a ser o da venda no Rise (05/12/2026). */}
            <span className="tabular-nums">Pedido {pedido.numero}</span>
            <span className="inline-flex items-center gap-1.5 tabular-nums">
              {/* O Bling so tem a data (30/11/2026): a hora e a da criacao pelo Rise; sem ela, so a data. */}
              Vendido em {horaDaVendaConhecida(pedido) ? dataCompleta(pedido.dataDaVenda) : diaEmSaoPaulo(pedido.dataDaVenda)?.split("-").reverse().join("/")}
              {pedido.origem === "BLING" && (
                <BolhaDeAjuda
                  variante="inline"
                  texto={horaDaVendaConhecida(pedido) ? "O Bling guarda só a data do pedido. A hora é a de quando o Rise criou o pedido (pela proposta) ou o viu pela primeira vez." : "O Bling guarda só a data do pedido, e o Rise não o viu no dia em que foi criado."}
                />
              )}
            </span>
            <span className="inline-flex items-center gap-1.5 font-medium text-texto">
              <span aria-hidden="true" className={`h-2 w-2 rounded-full ${COR_DO_STATUS[pedido.status] ?? "bg-zinc-300"}`} />
              {TEXTO_DO_STATUS[pedido.status] ?? pedido.status}
              {pedido.statusDaOrigem && <BolhaDeAjuda variante="inline" texto={`No canal: ${pedido.statusDaOrigem}`} />}
            </span>
            {/* Conferencia de vendas, entrega 1: quem fechou a conferencia e quando, na bolha. */}
            {pedido.conferencia?.situacao === "CONCLUIDA" && (
              <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700">
                <span aria-hidden="true" className="h-2 w-2 rounded-full bg-emerald-600" />
                Conferida
                <BolhaDeAjuda variante="inline" texto={`Por ${pedido.conferencia.concluidaPor ?? "—"} em ${dataCompleta(pedido.conferencia.concluidaEm)}`} />
              </span>
            )}
            {/* A embalagem escolhida na conferencia (entrega 2): o numero escrito na pilha. */}
            {pedido.conferencia?.embalagem && (
              <span title={`${pedido.conferencia.embalagem.nome} · ${String(pedido.conferencia.embalagem.pesoKg ?? "").replace(".", ",")} kg`}>
                {pedido.conferencia.embalagem.tipo === "SAQUINHO" ? "Saquinho" : "Caixa"} <strong className="tabular-nums">{pedido.conferencia.embalagem.numero}</strong>
              </span>
            )}
            {pedido.blingNumero && <span>Bling {pedido.blingNumero}</span>}
            {/* De que proposta veio e a OC do cliente (30/11/2026). */}
            {pedido.proposta &&
              (verPropostas ? (
                <a href={`/propostas/${pedido.proposta.numero}`} className="text-acento hover:underline">
                  Proposta {pedido.proposta.numero}
                </a>
              ) : (
                <span>Proposta {pedido.proposta.numero}</span>
              ))}
            {pedido.proposta?.oc && <span>OC do cliente {pedido.proposta.oc}</span>}
          </span>
        }
      />
      <PedidoDeVenda
        pedido={pedido}
        veCusto={acesso.pode("dado.custo", "ver")}
        pode={pode}
        frete={frete}
        abaInicial={typeof abaInicial === "string" ? abaInicial : null}
        reclamacaoLoja={reclamacaoLoja}
        edicao={edicao}
        edicaoNaTela={edicaoNaTela}
        trava={trava}
        enviali={enviali}
        hoje={hojeEmSaoPaulo()}
      />
    </>
  );
}
