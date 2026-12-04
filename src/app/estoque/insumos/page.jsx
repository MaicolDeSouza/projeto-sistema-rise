import Link from "next/link";
import { Plus } from "lucide-react";

import TabelaDeInsumos from "@/components/insumos/TabelaDeInsumos";
import NavegacaoDoTopo from "@/components/mercados/NavegacaoDoTopo";
import Paginacao from "@/components/mercados/Paginacao";
import CampoBusca from "@/components/ui/CampoBusca";
import { LembrarLista } from "@/components/ui/ListaLembrada";
import PageHeader from "@/components/ui/PageHeader";
import { exigirAcessoNaPagina } from "@/lib/acessos/servidor";
import { COLUNAS_DOS_INSUMOS, listarInsumos } from "@/lib/insumos/lista";
import { porPaginaDaUrl } from "@/lib/porPagina";

export const metadata = { title: "Insumos | Sistema Rise" };
export const dynamic = "force-dynamic";

/**
 * Estoque > Insumos (spec 2026-12-03-insumos-design.md, secao 6). Linha-guia: nesta tela o operador precisa ver primeiro
 * o que esta acabando e a acao principal e Novo insumo.
 */
export default async function InsumosPage({ searchParams }) {
  const acesso = await exigirAcessoNaPagina("tela.estoque.insumos", "ver");
  const podeEditar = acesso.pode("tela.estoque.insumos", "editar");
  // O insumo e um produto: abrir a linha e o "Novo insumo" pedem o cadastro de Produtos.
  const podeAbrir = acesso.pode("tela.produtos.cadastro", "ver");
  const podeCadastrar = acesso.pode("tela.produtos.cadastro", "editar");
  const params = await searchParams;
  const busca = typeof params?.q === "string" ? params.q : "";
  const ordenar = COLUNAS_DOS_INSUMOS.includes(params?.ordenar) ? params.ordenar : null;
  const direcao = params?.direcao === "desc" ? "desc" : "asc";
  const POR_PAGINA = porPaginaDaUrl(params?.por);

  const { linhas, total, pagina, totalPaginas } = await listarInsumos({ busca, ordenar, direcao, pagina: params?.pagina, porPagina: POR_PAGINA });

  return (
    <>
      <LembrarLista caminho="/estoque/insumos" />
      <PageHeader
        titulo="Insumos"
        descricao={total === 1 ? "1 insumo." : `${total} insumos.`}
        voltarPara="/estoque"
        voltarRotulo="Voltar a Estoque"
        somenteLeitura={podeEditar ? null : "Você pode ver os insumos, mas não ajustar o estoque."}
        acao={
          podeCadastrar ? (
            <Link
              href="/produtos/novo?insumo=1"
              className="inline-flex items-center gap-1.5 rounded bg-acento px-3 py-2 text-sm font-medium text-white hover:opacity-90"
            >
              <Plus size={15} />
              Novo insumo
            </Link>
          ) : null
        }
      />
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <CampoBusca valorInicial={busca} rotulo="Buscar por código ou nome" className="w-full max-w-sm" />
        <NavegacaoDoTopo pagina={pagina} totalPaginas={totalPaginas} total={total} porPagina={POR_PAGINA} />
      </div>
      <TabelaDeInsumos linhas={linhas} ordenar={ordenar} direcao={direcao} podeEditar={podeEditar} podeAbrir={podeAbrir} comBusca={Boolean(busca.trim())} />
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
