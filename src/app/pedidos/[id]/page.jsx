import { notFound } from "next/navigation";

import { dataCompleta } from "@/components/pedidos/formato";
import IconeDoCanalDoPedido from "@/components/pedidos/IconeDoCanalDoPedido";
import PedidoDeVenda from "@/components/pedidos/PedidoDeVenda";
import { COR_DO_STATUS, textoDoStatus } from "@/components/pedidos/textos";
import BolhaDeAjuda from "@/components/ui/BolhaDeAjuda";
import SetaDeSair from "@/components/pedidos/rascunho/SetaDeSair";
import TopoDaVenda from "@/components/pedidos/TopoDaVenda";
import { LugarNaDescricao } from "@/components/ui/AcoesNoTopo";
import { exigirAcessoNaPagina } from "@/lib/acessos/servidor";
import { ordenarCondicoes } from "@/lib/condicoesDePagamento";
import { comACaminho } from "@/lib/compras/estoqueVirtual";
import { prisma } from "@/lib/db";
import { config } from "@/lib/integracoes/config";
import { linkDoWhatsappDoEnvio } from "@/lib/frete/aviso";
import { listarCaixas } from "@/lib/frete/caixas";
import { lerConfigDeFrete } from "@/lib/frete/configuracao";
import { cotacaoDaPropostaDoPedido, cotacaoParaATela, envioParaATela, lerEnvioDoPedido } from "@/lib/frete/envios";
import { envialiParaATela } from "@/lib/frete/enviali";
import { lerPedidoDeVenda } from "@/lib/pedidos/banco";
import { diaEmSaoPaulo, horaDaVendaConhecida } from "@/lib/pedidos/horaDaVenda";
import { permissoesDaVenda } from "@/lib/pedidos/permissoes";
import { impedimentoDeAlterarFrete } from "@/lib/pedidos/freteCombinado";
import { impedimentoDeAlterarPagamento } from "@/lib/pedidos/pagamentoCombinado";
import { projetarPedido } from "@/lib/pedidos/projecao";
import { impedimentosDeEditar } from "@/lib/pedidos/rascunho/edicao";
import { vendaEditavelParaATela } from "@/lib/pedidos/rascunho/editar";
import { reclamacaoDoPedido } from "@/lib/posVenda/reclamacoesLoja";
import { FORMAS_DE_PAGAMENTO, hojeEmSaoPaulo } from "@/lib/propostas/regras";

export const dynamic = "force-dynamic";

/** Muda a cada leitura da venda no servidor: e por ela que a tela sabe que a releitura pedida pelo Salvar ja chegou. */
const marcaDaLeitura = () => Date.now();

export async function generateMetadata({ params }) {
  const { id } = await params;
  const pedido = await lerPedidoDeVenda(id).catch(() => null);
  return { title: pedido ? `Venda ${pedido.numeroDaVenda} | Sistema Rise` : "Venda | Sistema Rise" };
}

/** O que o cartao Frete editavel oferece: as transportadoras do cadastro e as caixas da simulacao. */
const opcoesDoFrete = () =>
  Promise.all([prisma.transportadora.findMany({ where: { ativo: true }, orderBy: { nome: "asc" }, select: { id: true, nome: true, nomeFantasia: true } }), listarCaixas({ soAtivas: true })]);

/**
 * Um pedido de venda (spec 5.10). Nesta tela o operador ve primeiro o status, o cliente e os avisos do pedido; a acao
 * principal e o Salvar, no topo preso. O que ele pode fazer vem de Acessos (`acao.pedidos.*`), e o lucro so com `dado.custo`.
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

  const pode = { ...permissoesDaVenda(acesso.pode), verPropostas };
  // A venda do Bling sem nota, nao enviada e nao cancelada abre JA EDITAVEL (pedido do dono em 24/12/2026): o pedido e
  // lido ao vivo no Bling (so leitura; nada e gravado ao abrir) e vira o formulario da aba Geral. A que nao pode ser
  // editada (nota, enviada, cancelada, venda de loja) abre so leitura com o motivo (`trava`).
  let edicaoNaTela = null;
  let trava = null;
  const motivoFixo = impedimentosDeEditar(pedido)[0] ?? null;
  if (motivoFixo) {
    trava = { motivo: motivoFixo, definitiva: true };
    // As opcoes do "Alterar pagamento" (27/12/2026): so quando ele existe para esta venda e este login.
    if (pode.editarVenda && !impedimentoDeAlterarPagamento(bruto, [motivoFixo])) {
      const condicoes = await prisma.condicaoPagamento.findMany({ where: { ativo: true }, select: { id: true, nome: true } });
      trava.pagamento = { formas: FORMAS_DE_PAGAMENTO, condicoes: ordenarCondicoes(condicoes).map((c) => c.nome) };
    }
    // E as do "Alterar frete", do mesmo dia.
    if (pode.editarVenda && !impedimentoDeAlterarFrete(bruto, [motivoFixo])) {
      const [transportadoras, caixas] = await opcoesDoFrete();
      trava.frete = JSON.parse(JSON.stringify({ transportadoras, caixas }));
    }
  }
  else if (pode.editarVenda) {
    const lida = await vendaEditavelParaATela(bruto).catch(() => ({ ok: false, erro: "Não foi possível ler o pedido no Bling agora." }));
    if (!lida.ok) trava = { motivo: lida.erro, definitiva: false, presa: lida.presa ?? null };
    else {
      const [condicoes, [transportadoras, caixas]] = await Promise.all([prisma.condicaoPagamento.findMany({ where: { ativo: true }, select: { id: true, nome: true } }), opcoesDoFrete()]);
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
            // O CEP da simulacao e dado do cliente, como o endereco.
            cotacaoDoFrete: lida.rascunho.cotacaoDoFrete && !acesso.pode("dado.pessoalDoCliente", "ver") ? { ...lida.rascunho.cotacaoDoFrete, cepDestino: null } : lida.rascunho.cotacaoDoFrete,
            itens: (await comACaminho(lida.rascunho.itens, { pode: verEstoque })).map((item) => ({ ...item, localizacao: verLocal ? item.localizacao : null, estoque: verEstoque ? item.estoque : null })),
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
      <TopoDaVenda
        // A seta pergunta antes de descartar o que foi mudado (quem tem o Salvar do topo ouve o pedido de saida).
        voltar={<SetaDeSair rotulo="Voltar aos pedidos" />}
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
              {textoDoStatus(pedido)}
              {pedido.statusDaOrigem && <BolhaDeAjuda variante="inline" texto={`No canal: ${pedido.statusDaOrigem}`} />}
            </span>
            <LugarNaDescricao />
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
            {/* De que proposta veio: quem ve Propostas tem o botao "Abrir proposta" (27/12/2026); os demais, so o numero. */}
            {pedido.proposta && !verPropostas && <span>Proposta {pedido.proposta.numero}</span>}
            {pedido.proposta?.oc && <span>OC do cliente {pedido.proposta.oc}</span>}
          </span>
        }
      />
      <PedidoDeVenda
        lidoEm={marcaDaLeitura()}
        pedido={pedido}
        veCusto={acesso.pode("dado.custo", "ver")}
        pode={pode}
        frete={frete}
        abaInicial={typeof abaInicial === "string" ? abaInicial : null}
        reclamacaoLoja={reclamacaoLoja}
        edicaoNaTela={edicaoNaTela}
        trava={trava}
        enviali={enviali}
        hoje={hojeEmSaoPaulo()}
      />
    </>
  );
}
