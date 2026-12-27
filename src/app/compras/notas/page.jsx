import BotaoLerNotas from "@/components/compras/notas/BotaoLerNotas";
import TabelaDeNotas from "@/components/compras/notas/TabelaDeNotas";
import NavegacaoDoTopo from "@/components/mercados/NavegacaoDoTopo";
import Paginacao from "@/components/mercados/Paginacao";
import CampoBusca from "@/components/ui/CampoBusca";
import PageHeader from "@/components/ui/PageHeader";
import TourGuiado from "@/components/ui/TourGuiado";
import { exigirAcessoNaPagina } from "@/lib/acessos/servidor";
import { COLUNAS_DAS_NOTAS, SITUACOES_DAS_NOTAS, listarNotas, semValores } from "@/lib/compras/sefaz/banco";
import { situacaoDaLeitura } from "@/lib/compras/sefaz/leitura";
import { porPaginaDaUrl } from "@/lib/porPagina";
import { PASSOS_DAS_NOTAS } from "@/lib/tour/notasDeCompra";

export const metadata = { title: "Notas fiscais de compra | Sistema Rise" };
export const dynamic = "force-dynamic";

export default async function NotasDeCompraPage({ searchParams }) {
  const acesso = await exigirAcessoNaPagina("tela.compras.pedidos", "ver");
  const params = await searchParams;
  const situacao = Object.hasOwn(SITUACOES_DAS_NOTAS, String(params?.situacao)) ? params.situacao : "pendentes";
  const busca = typeof params?.q === "string" ? params.q : "";
  const paginaPedida = Math.max(1, Number.parseInt(params?.pagina, 10) || 1);
  const porPagina = porPaginaDaUrl(params?.por);
  const veCusto = acesso.pode("dado.custo", "ver");
  const ordenar = COLUNAS_DAS_NOTAS.includes(params?.ordenar) && (veCusto || params.ordenar !== "valor") ? params.ordenar : null;
  const direcao = params?.direcao === "desc" ? "desc" : "asc";
  const [{ linhas, total, contagens }, leitura] = await Promise.all([listarNotas({ situacao, busca, pagina: paginaPedida, porPagina, ordenar, direcao }), situacaoDaLeitura()]);
  const totalPaginas = Math.max(1, Math.ceil(total / porPagina));
  const pagina = Math.min(paginaPedida, totalPaginas);
  const podeEditar = acesso.pode("tela.compras.pedidos", "editar");

  return (
    <>
      <PageHeader
        titulo="Notas fiscais de compra"
        descricao={total === 1 ? "1 nota." : `${total} notas.`}
        voltarPara="/compras"
        voltarRotulo="Voltar a Compras"
        acao={
          <div className="flex items-center gap-2">
            <BotaoLerNotas leitura={leitura} podeLer={podeEditar} />
            <TourGuiado passos={PASSOS_DAS_NOTAS} rotulo="Passo a passo de Notas fiscais de compra" />
          </div>
        }
        somenteLeitura={podeEditar ? null : "Você pode ver as notas, mas não ligar a pedidos."}
      />
      <div className="mb-3 flex flex-wrap items-start gap-3">
        <div data-tour="busca" className="w-full max-w-sm">
          <CampoBusca valorInicial={busca} rotulo="Buscar por número, emitente, CNPJ, chave ou pedido (PC-0075)" className="" />
        </div>
        <NavegacaoDoTopo pagina={pagina} totalPaginas={totalPaginas} total={total} porPagina={porPagina} />
      </div>
      <TabelaDeNotas linhas={veCusto ? linhas : linhas.map(semValores)} situacao={situacao} contagens={contagens} veCusto={veCusto} podeEditar={podeEditar} />
      {totalPaginas > 1 && (
        <div className="mt-4">
          <Paginacao pagina={pagina} totalPaginas={totalPaginas} total={total} primeiro={(pagina - 1) * porPagina + 1} ultimo={Math.min(pagina * porPagina, total)} />
        </div>
      )}
    </>
  );
}
