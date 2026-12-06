import TabelaDeAtividades, { FiltrosDoTopo } from "@/components/configuracoes/TabelaDeAtividades";
import NavegacaoDoTopo from "@/components/mercados/NavegacaoDoTopo";
import Paginacao from "@/components/mercados/Paginacao";
import PageHeader from "@/components/ui/PageHeader";
import { exigirAcessoNaPagina } from "@/lib/acessos/servidor";
import { listarAtividades, opcoesDosFiltros } from "@/lib/atividades/banco";
import { dataEmSP, rotuloDaAcao } from "@/lib/atividades/regras";
import { porPaginaDaUrl } from "@/lib/porPagina";

export const metadata = { title: "Atividades | Sistema Rise" };
export const dynamic = "force-dynamic";

const RESULTADOS = ["ok", "recusado", "erro"];
const DIA = /^\d{4}-\d{2}-\d{2}$/;
const lista = (valor) => [valor ?? []].flat().filter((item) => typeof item === "string" && item);

/**
 * Configuracoes > Atividades (spec 2026-12-06): quem fez o que no Rise e quando, para o dono entender os erros da equipe.
 * So o Administrador (o mesmo recurso nao delegavel de Usuarios e da Saude): o registro mostra o trabalho de todos.
 */
export default async function AtividadesPage({ searchParams }) {
  await exigirAcessoNaPagina("tela.configuracoes.usuarios", "ver");
  const params = await searchParams;
  const filtros = {
    quem: lista(params?.quem),
    acao: lista(params?.acao),
    resultado: lista(params?.resultado).filter((valor) => RESULTADOS.includes(valor)),
  };
  const codigo = typeof params?.codigo === "string" ? params.codigo.trim() : "";
  const de = DIA.test(params?.de ?? "") ? params.de : "";
  const ate = DIA.test(params?.ate ?? "") ? params.ate : "";
  // So o Quando ordena (CabecalhoOrdenavel); sem ordem escolhida, o mais recente primeiro.
  const ordenar = params?.ordenar === "quando" ? "quando" : null;
  const direcao = ordenar && params?.direcao === "asc" ? "asc" : "desc";
  const porPagina = porPaginaDaUrl(params?.por);

  const [resultado, opcoes] = await Promise.all([
    listarAtividades({
      pagina: params?.pagina,
      porPagina,
      direcao,
      codigo: codigo || undefined,
      login: filtros.quem,
      acao: filtros.acao,
      resultado: filtros.resultado,
      de: de || undefined,
      ate: ate || undefined,
    }),
    opcoesDosFiltros(),
  ]);
  const { linhas, total, pagina, totalPaginas } = resultado;

  // So o que a tela desenha vai ao navegador, com a hora ja em Sao Paulo.
  const paraTela = linhas.map((linha) => ({
    id: linha.id,
    quando: dataEmSP(linha.quando),
    quem: linha.nome,
    origem: linha.origem,
    acao: rotuloDaAcao(linha.acao),
    alvoTipo: linha.alvoTipo,
    codigo: linha.alvoCodigo,
    resumo: linha.resumo,
    resultado: linha.resultado,
    mensagem: linha.mensagem,
    antes: linha.antes,
    depois: linha.depois,
  }));

  return (
    <>
      <PageHeader titulo="Atividades" descricao={total === 1 ? "1 atividade." : `${total} atividades.`} voltarPara="/configuracoes" voltarRotulo="Configurações" />
      <div className="mb-3 flex flex-wrap items-start gap-3">
        <FiltrosDoTopo key={`${codigo}|${de}|${ate}`} codigo={codigo} de={de} ate={ate} />
        <NavegacaoDoTopo pagina={pagina} totalPaginas={totalPaginas} total={total} porPagina={porPagina} />
      </div>
      <TabelaDeAtividades
        linhas={paraTela}
        opcoes={{ quem: opcoes.quem, acoes: opcoes.acoes.map((valor) => ({ valor, texto: rotuloDaAcao(valor) })) }}
        filtros={filtros}
        ordenar={ordenar}
        direcao={direcao}
      />
      {totalPaginas > 1 && (
        <div className="mt-4">
          <Paginacao pagina={pagina} totalPaginas={totalPaginas} total={total} primeiro={(pagina - 1) * porPagina + 1} ultimo={Math.min(pagina * porPagina, total)} />
        </div>
      )}
    </>
  );
}
