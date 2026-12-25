import { notFound } from "next/navigation";

import EditorDoRascunho from "@/components/pedidos/rascunho/EditorDoRascunho";
import { dataCompleta } from "@/components/pedidos/formato";
import SetaDeSair from "@/components/pedidos/rascunho/SetaDeSair";
import { LugarDasAcoesNoTopo } from "@/components/ui/AcoesNoTopo";
import PageHeader from "@/components/ui/PageHeader";
import TourGuiado from "@/components/ui/TourGuiado";
import { exigirAcessoNaPagina } from "@/lib/acessos/servidor";
import { ordenarCondicoes } from "@/lib/condicoesDePagamento";
import { prisma } from "@/lib/db";
import { listarCaixas } from "@/lib/frete/caixas";
import { lerRascunho } from "@/lib/pedidos/rascunho/banco";
import { FORMAS_DE_PAGAMENTO } from "@/lib/propostas/regras";
import { PASSOS_DA_NOVA_VENDA } from "@/lib/tour/novaVenda";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }) {
  const { numero } = await params;
  return { title: (await lerRascunho(numero).catch(() => null))?.edicao ? "Edição de venda | Sistema Rise" : "Nova venda | Sistema Rise" };
}

/**
 * O rascunho de venda (pedido do dono em 23/12/2026). Nesta tela o operador ve primeiro o cliente e os itens, e a acao
 * principal e "Confirmar venda", que cria o pedido no Bling. So abre para quem edita vendas (`acao.pedidos.editar`).
 */
export default async function RascunhoDeVendaPage({ params }) {
  const acesso = await exigirAcessoNaPagina("acao.pedidos.editar", "executar");
  const { numero } = await params;
  const rascunho = await lerRascunho(numero);
  if (!rascunho) notFound();
  const verLocal = acesso.pode("dado.localizacao", "ver");
  const verEstoque = acesso.pode("dado.estoqueExato", "ver");
  const verPessoal = acesso.pode("dado.pessoalDoCliente", "ver");
  const condicoes = ordenarCondicoes(await prisma.condicaoPagamento.findMany({ where: { ativo: true }, select: { id: true, nome: true } }));
  // Para o cartao Frete: as transportadoras do cadastro e as caixas de envio do "Simular frete".
  const [transportadoras, caixas] = await Promise.all([
    prisma.transportadora.findMany({ where: { ativo: true }, orderBy: { nome: "asc" }, select: { id: true, nome: true, nomeFantasia: true } }),
    listarCaixas({ soAtivas: true }),
  ]);
  // So o que a tela mostra vai ao navegador, ja sem o que este login nao ve.
  const paraATela = JSON.parse(
    JSON.stringify({
      ...rascunho,
      itens: rascunho.itens.map((item) => ({ ...item, localizacao: verLocal ? item.localizacao : null, estoque: verEstoque ? item.estoque : null })),
      // O numero da proposta de origem aparece para todos; o link, so para quem ve Propostas.
      verPropostas: acesso.pode("tela.propostas", "ver"),
      cliente: rascunho.cliente && !verPessoal ? { id: rascunho.cliente.id, nome: rascunho.cliente.nome, nivel: rascunho.cliente.nivel, enderecos: [] } : rascunho.cliente,
    }),
  );

  return (
    <>
      <PageHeader
        voltar={<SetaDeSair rotulo={rascunho.edicao ? "Voltar à venda" : "Voltar às vendas"} />}
        acao={<LugarDasAcoesNoTopo />}
        titulo={
          // O "?" do passo a passo ao lado do titulo: a direita fica a barra de acoes da venda (`LugarDasAcoesNoTopo`).
          <span className="inline-flex items-center gap-2 tabular-nums">
            {rascunho.edicao ? `Edição da Venda ${rascunho.edicao.venda ?? ""}` : "Nova venda"}
            <TourGuiado passos={PASSOS_DA_NOVA_VENDA} rotulo="Passo a passo da nova venda" />
          </span>
        }
        descricao={
          <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="inline-flex items-center gap-1.5 font-medium text-texto">
              <span aria-hidden="true" className={`h-2 w-2 rounded-full ${rascunho.blingPedidoId ? "bg-emerald-600" : "bg-amber-500"}`} />
              {rascunho.edicao
                ? rascunho.edicao.desfeitoEm
                  ? "Alteração desfeita"
                  : rascunho.blingPedidoId
                    ? "Salva no Bling"
                    : rascunho.confirmandoEm
                      ? "Sem resposta do Bling"
                      : "Nada mudou no Bling ainda"
                : rascunho.blingPedidoId
                  ? "Venda confirmada"
                  : rascunho.confirmandoEm
                    ? "Sem resposta do Bling"
                    : "Ainda não confirmada: nada fica guardado"}
            </span>
            {rascunho.edicao?.pedidoId && (
              <a href={`/pedidos/${rascunho.edicao.pedidoId}?aba=geral`} className="text-acento hover:underline">
                Abrir a Venda {rascunho.edicao.venda ?? ""}
              </a>
            )}
            {rascunho.clonadoDoPedidoId && (
              <a href={`/pedidos/${rascunho.clonadoDoPedidoId}?aba=geral`} className="text-acento hover:underline">
                Clonado da Venda {rascunho.clonadoDaVenda ?? ""}
              </a>
            )}
            <span>
              {rascunho.edicao ? "Aberta" : "Criado"} por {rascunho.criadoPor || "—"} em {dataCompleta(rascunho.criadoEm)}
            </span>
          </span>
        }
      />
      <EditorDoRascunho rascunho={paraATela} formas={FORMAS_DE_PAGAMENTO} condicoes={condicoes.map((c) => c.nome)} transportadoras={transportadoras} caixas={JSON.parse(JSON.stringify(caixas))} />
    </>
  );
}
