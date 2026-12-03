import Paginacao from "@/components/mercados/Paginacao";
import NavegacaoDoTopo from "@/components/mercados/NavegacaoDoTopo";
import TabelaDeEtiquetas from "@/components/etiquetas/TabelaDeEtiquetas";
import CampoBusca from "@/components/ui/CampoBusca";
import { LembrarLista } from "@/components/ui/ListaLembrada";
import PageHeader from "@/components/ui/PageHeader";
import { exigirAcessoNaPagina } from "@/lib/acessos/servidor";
import { COLUNAS_DAS_ETIQUETAS, listarProdutosParaEtiquetas } from "@/lib/etiquetas/lista";
import { porPaginaDaUrl } from "@/lib/porPagina";

export const metadata = { title: "Etiquetas | Sistema Rise" };
export const dynamic = "force-dynamic";

/**
 * Estoque > Etiquetas. Linha-guia: o operador ve primeiro os produtos com estoque e quantas pecas ja tem etiqueta (ordenando
 * pela localizacao anda de prateleira em prateleira); a acao principal e abrir o produto e imprimir.
 */
export default async function EtiquetasPage({ searchParams }) {
  const acesso = await exigirAcessoNaPagina("tela.estoque.etiquetas", "ver");
  const podeEditar = acesso.pode("tela.estoque.etiquetas", "editar");
  const params = await searchParams;
  const busca = typeof params?.q === "string" ? params.q : "";
  const ordenar = COLUNAS_DAS_ETIQUETAS.includes(params?.ordenar) ? params.ordenar : null;
  const direcao = params?.direcao === "desc" ? "desc" : "asc";
  const POR_PAGINA = porPaginaDaUrl(params?.por);

  const { linhas, total, pagina, totalPaginas } = await listarProdutosParaEtiquetas({
    busca,
    ordenar,
    direcao,
    pagina: params?.pagina,
    porPagina: POR_PAGINA,
  });

  return (
    <>
      <LembrarLista caminho="/estoque/etiquetas" />
      <PageHeader
        titulo="Etiquetas"
        descricao={total === 1 ? "1 produto com estoque." : `${total} produtos com estoque.`}
        voltarPara="/estoque"
        voltarRotulo="Voltar a Estoque"
        somenteLeitura={podeEditar ? null : "Sem permissão para imprimir."}
      />
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <CampoBusca valorInicial={busca} rotulo="Buscar por código, nome ou localização" className="w-full max-w-sm" />
        <NavegacaoDoTopo pagina={pagina} totalPaginas={totalPaginas} total={total} porPagina={POR_PAGINA} />
      </div>
      <TabelaDeEtiquetas linhas={linhas} ordenar={ordenar} direcao={direcao} podeEditar={podeEditar} />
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
