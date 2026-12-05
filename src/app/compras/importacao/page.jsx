import Link from "next/link";
import { notFound } from "next/navigation";
import { Percent } from "lucide-react";

import NovoEstudoDeImportacao, { TabelaEstudosDeImportacao } from "@/components/compras/importacao/TabelaEstudosDeImportacao";
import NavegacaoDoTopo from "@/components/mercados/NavegacaoDoTopo";
import Paginacao from "@/components/mercados/Paginacao";
import CampoBusca from "@/components/ui/CampoBusca";
import { LembrarLista } from "@/components/ui/ListaLembrada";
import PageHeader from "@/components/ui/PageHeader";
import { exigirAcessoNaPagina } from "@/lib/acessos/servidor";
import { prisma } from "@/lib/db";
import { COLUNAS_DOS_ESTUDOS_DE_IMPORTACAO, listarEstudos } from "@/lib/importacao/banco";
import { porPaginaDaUrl } from "@/lib/porPagina";

export const metadata = { title: "Estudos de importação | Sistema Rise" };
export const dynamic = "force-dynamic";

/** Compras › Estudos de importação (spec 2026-12-05). O estudo mostra custo da mercadoria: sem `dado.custo`, a tela não abre (404). */
export default async function EstudosDeImportacaoPage({ searchParams }) {
  const acesso = await exigirAcessoNaPagina("tela.compras.importacao", "ver");
  if (!acesso.pode("dado.custo", "ver")) notFound();
  const params = await searchParams;
  const busca = typeof params?.q === "string" ? params.q : "";
  const paginaPedida = Math.max(1, Number.parseInt(params?.pagina, 10) || 1);
  const POR_PAGINA = porPaginaDaUrl(params?.por);
  const ordenar = COLUNAS_DOS_ESTUDOS_DE_IMPORTACAO.includes(params?.ordenar) ? params.ordenar : null;
  const direcao = params?.direcao === "desc" ? "desc" : "asc";

  const podeEditar = acesso.pode("tela.compras.importacao", "editar");
  const [{ linhas, total }, fornecedores] = await Promise.all([
    listarEstudos({ busca, ordenar, direcao, pagina: paginaPedida, porPagina: POR_PAGINA }),
    podeEditar ? prisma.fornecedor.findMany({ where: { ativo: true }, orderBy: { nome: "asc" }, select: { id: true, nome: true } }) : [],
  ]);
  const totalPaginas = Math.max(1, Math.ceil(total / POR_PAGINA));
  const pagina = Math.min(paginaPedida, totalPaginas);

  return (
    <>
      <LembrarLista caminho="/compras/importacao" />
      <PageHeader
        titulo="Estudos de importação"
        descricao={total === 1 ? "1 estudo." : `${total} estudos.`}
        voltarPara="/compras"
        voltarRotulo="Voltar a Compras"
        somenteLeitura={podeEditar ? null : "Você pode ver os estudos, mas não mexer neles."}
        acao={
          <div className="flex items-center gap-2">
            <Link
              href="/compras/importacao/ncm"
              title="Alíquotas por NCM"
              className="inline-flex items-center gap-1.5 rounded-md border border-borda px-3 py-2 text-sm text-suave transition-colors hover:bg-fundo hover:text-texto"
            >
              <Percent size={15} aria-hidden="true" />
              Alíquotas por NCM
            </Link>
            {podeEditar && <NovoEstudoDeImportacao fornecedores={fornecedores} />}
          </div>
        }
      />
      <div className="mb-3 flex flex-wrap items-start gap-3">
        <CampoBusca valorInicial={busca} rotulo="Buscar por título, fornecedor ou EI-0001" className="w-full max-w-sm" />
        <NavegacaoDoTopo pagina={pagina} totalPaginas={totalPaginas} total={total} porPagina={POR_PAGINA} />
      </div>
      <TabelaEstudosDeImportacao linhas={linhas} podeExcluir={acesso.pode("tela.compras.importacao", "excluir")} podeEditar={podeEditar} />
      {totalPaginas > 1 && (
        <div className="mt-4">
          <Paginacao pagina={pagina} totalPaginas={totalPaginas} total={total} primeiro={(pagina - 1) * POR_PAGINA + 1} ultimo={Math.min(pagina * POR_PAGINA, total)} />
        </div>
      )}
    </>
  );
}
