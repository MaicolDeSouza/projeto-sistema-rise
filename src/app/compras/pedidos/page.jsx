import BotaoLerComprasML from "@/components/compras/BotaoLerComprasML";
import TabelaPedidos, { BotaoNovoPedido } from "@/components/compras/TabelaPedidos";
import NavegacaoDoTopo from "@/components/mercados/NavegacaoDoTopo";
import Paginacao from "@/components/mercados/Paginacao";
import CampoBusca from "@/components/ui/CampoBusca";
import { LembrarLista } from "@/components/ui/ListaLembrada";
import PageHeader from "@/components/ui/PageHeader";
import { exigirAcessoNaPagina } from "@/lib/acessos/servidor";
import { ACOES_DO_PEDIDO } from "@/lib/compras/aliexpress/regras";
import { COLUNAS_DOS_PEDIDOS, ORIGENS_DO_PEDIDO, listarPedidos } from "@/lib/compras/banco";
import { prisma } from "@/lib/db";
import { porPaginaDaUrl } from "@/lib/porPagina";

export const metadata = { title: "Pedidos de compra | Sistema Rise" };
export const dynamic = "force-dynamic";

const STATUS = ["RASCUNHO", "ENVIADO", "PARCIAL", "FINALIZADO", "CANCELADO"];

export default async function PedidosPage({ searchParams }) {
  const acesso = await exigirAcessoNaPagina("tela.compras.pedidos", "ver");
  const params = await searchParams;
  const status = [params?.status ?? []].flat().filter((valor) => STATUS.includes(valor));
  const busca = typeof params?.q === "string" ? params.q : "";
  const paginaPedida = Math.max(1, Number.parseInt(params?.pagina, 10) || 1);
  // 25 ao abrir a tela; o botao "100 por página" (?por=100) e o padrao das listas (pedido do dono em 08/11/2026).
  const POR_PAGINA = porPaginaDaUrl(params?.por);

  // Ordem da coluna clicada (?ordenar=&direcao=, CabecalhoOrdenavel); coluna desconhecida e ignorada.
  const ordenar = COLUNAS_DOS_PEDIDOS.includes(params?.ordenar) ? params.ordenar : null;
  const direcao = params?.direcao === "desc" ? "desc" : "asc";
  // "Pede ação" e Origem (pedido do dono em 10/12/2026): parametro repetido como o da situacao; valor desconhecido sai.
  const acao = [params?.acao ?? []].flat().filter((valor) => ACOES_DO_PEDIDO.includes(valor));
  const origem = [params?.origem ?? []].flat().filter((valor) => ORIGENS_DO_PEDIDO.includes(valor));
  const { linhas, total, contagens } = await listarPedidos({ status, busca, acao, origem, contar: true, pagina: paginaPedida, porPagina: POR_PAGINA, ordenar, direcao });
  const totalPaginas = Math.max(1, Math.ceil(total / POR_PAGINA));
  const pagina = Math.min(paginaPedida, totalPaginas);

  const podeEditar = acesso.pode("tela.compras.pedidos", "editar");
  const fornecedores = podeEditar
    ? await prisma.fornecedor
        .findMany({
          where: { ativo: true },
          orderBy: { nome: "asc" },
          select: { id: true, nome: true, pedidosDeCompra: { where: { status: "RASCUNHO", origem: "RISE" }, select: { id: true }, take: 1 } },
        })
        .then((lista) => lista.map((fornecedor) => ({ id: fornecedor.id, nome: fornecedor.nome, rascunho: fornecedor.pedidosDeCompra.length > 0 })))
    : [];

  return (
    <>
      <LembrarLista caminho="/compras/pedidos" />
      <PageHeader
        titulo="Pedidos de compra"
        descricao={total === 1 ? "1 pedido." : `${total} pedidos.`}
        voltarPara="/compras"
        voltarRotulo="Voltar a Compras"
        acao={
          podeEditar ? (
            <div className="flex items-center gap-2">
              <BotaoLerComprasML />
              <BotaoNovoPedido fornecedores={fornecedores} />
            </div>
          ) : null
        }
        somenteLeitura={podeEditar ? null : "Você pode ver os pedidos, mas não editar."}
      />
      <div className="mb-3 flex flex-wrap items-start gap-3">
        <CampoBusca valorInicial={busca} rotulo="Buscar por número, fornecedor, produto, rastreio ou nota fiscal" className="w-full max-w-sm" />
        <NavegacaoDoTopo pagina={pagina} totalPaginas={totalPaginas} total={total} porPagina={POR_PAGINA} />
      </div>
      <TabelaPedidos
        linhas={linhas}
        status={status}
        acao={acao}
        origem={origem}
        contagens={contagens}
        veCusto={acesso.pode("dado.custo", "ver")}
        podeExcluir={acesso.pode("tela.compras.pedidos", "excluir")}
      />
      {totalPaginas > 1 && (
        <div className="mt-4">
          <Paginacao
            pagina={pagina}
            totalPaginas={totalPaginas}
            total={total}
            primeiro={(pagina - 1) * POR_PAGINA + 1}
            ultimo={Math.min(pagina * POR_PAGINA, total)}
          />
        </div>
      )}
    </>
  );
}
