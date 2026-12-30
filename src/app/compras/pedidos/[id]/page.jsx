import { notFound } from "next/navigation";

import EditorDoPedidoCompleto from "@/components/compras/EditorDoPedidoCompleto";
import { exigirAcessoNaPagina } from "@/lib/acessos/servidor";
import { lerPedido } from "@/lib/compras/banco";
import { semContasAPagar, semPrecos } from "@/lib/compras/projecao";
import { prisma } from "@/lib/db";
import { listarCartoes } from "@/lib/financeiro/pagar/cartoes";
import { listarContasBancarias } from "@/lib/financeiro/banco";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }) {
  const { id } = await params;
  const pedido = await lerPedido(id).catch(() => null);
  return { title: pedido ? `${pedido.codigo} · ${pedido.fornecedor.nome} | Sistema Rise` : "Pedido de compra | Sistema Rise" };
}

export default async function PedidoPage({ params }) {
  const acesso = await exigirAcessoNaPagina("tela.compras.pedidos", "ver");
  const { id } = await params;
  const lido = await lerPedido(id);
  if (!lido) notFound();
  const veContas = acesso.pode("dado.financeiro", "ver") && acesso.pode("tela.financeiro.pagar", "ver");
  const comContas = veContas ? lido : semContasAPagar(lido);
  const pedido = acesso.pode("dado.custo", "ver") ? comContas : semPrecos(comContas);

  const buscaDasTransportadoras = prisma.transportadora.findMany({
    where: { OR: [{ ativo: true }, ...(pedido.transportadoraId ? [{ id: pedido.transportadoraId }] : [])] },
    orderBy: { nome: "asc" },
    select: { id: true, nome: true, nomeFantasia: true, urlRastreamento: true },
  });
  const [transportadoras, cartoes, contasBancarias] = await Promise.all([buscaDasTransportadoras, listarCartoes(), pedido.comoFoiPaga ? listarContasBancarias() : []]);

  return (
    <EditorDoPedidoCompleto
      key={pedido.id}
      pedidoInicial={JSON.parse(JSON.stringify(pedido))}
      transportadoras={transportadoras}
      // O desativado vai junto: a parcela que ja o usa precisa mostrar o nome dele.
      cartoes={cartoes.map(({ id, nome, ativo }) => ({ id, nome, ativo }))}
      contasBancarias={contasBancarias.map(({ id, nome, ativa }) => ({ id, nome, ativa }))}
      podeEditar={acesso.pode("tela.compras.pedidos", "editar")}
      podeLancar={acesso.pode("acao.compras.lancarEstoque", "executar")}
      podeIniciarEstudo={acesso.pode("tela.compras.importacao", "editar") && acesso.pode("dado.custo", "ver")}
      podeCasar={acesso.pode("acao.compras.casarAliExpress", "executar")}
      podeEtiquetas={acesso.pode("tela.estoque.etiquetas", "ver")}
      podeImprimirEtiquetas={acesso.pode("tela.estoque.etiquetas", "editar")}
    />
  );
}
