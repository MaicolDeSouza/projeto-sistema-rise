import { Banknote } from "lucide-react";

import AcoesDoAPagar from "@/components/financeiro/pagar/AcoesDoAPagar";
import ContasAPagarComJanelas from "@/components/financeiro/pagar/ContasAPagarComJanelas";
import FiltrosDasContasAPagar from "@/components/financeiro/pagar/FiltrosDasContasAPagar";
import TopoDasContasAPagar from "@/components/financeiro/pagar/TopoDasContasAPagar";
import { textoDaListaVazia } from "@/components/financeiro/pagar/contasDaTela";
import NavegacaoDoTopo from "@/components/mercados/NavegacaoDoTopo";
import Paginacao from "@/components/mercados/Paginacao";
import AvisoBanco from "@/components/ui/AvisoBanco";
import EmptyState from "@/components/ui/EmptyState";
import { LembrarLista } from "@/components/ui/ListaLembrada";
import PageHeader from "@/components/ui/PageHeader";
import { exigirAcessoNaPagina } from "@/lib/acessos/servidor";
import { lerConfigFinanceira, listarContasBancarias } from "@/lib/financeiro/banco";
import { lerConfigDoAPagar, listarCategorias, listarContasAPagar, resumoDasContasAPagar } from "@/lib/financeiro/pagar/banco";
import { CAMINHO_DA_LISTA_A_PAGAR, ORIGEM_PADRAO, ORIGENS_DA_LISTA, SITUACAO_PADRAO, SITUACOES_DA_LISTA } from "@/lib/financeiro/pagar/lista";
import { listarModelos } from "@/lib/financeiro/pagar/modelos";
import { diaDe } from "@/lib/financeiro/regras";
import { porPaginaDaUrl } from "@/lib/porPagina";
import { hojeEmSaoPaulo } from "@/lib/propostas/regras";

export const metadata = { title: "Contas a pagar | Sistema Rise" };
export const dynamic = "force-dynamic";

const ORDENACOES = ["vencimento", "credor", "descricao", "categoria", "parcela", "valor", "falta", "situacao"];

// Mais que isto nao e pagina de verdade, e o numero gigante numa URL derrubaria a consulta.
const PAGINA_MAXIMA = 100_000;

const umDe = (valor) => String((Array.isArray(valor) ? valor[0] : valor) ?? "").trim();
const daLista = (opcoes, valor, padrao) => (Object.hasOwn(opcoes, valor) ? valor : padrao);

/**
 * Contas a pagar (spec 2026-12-25-contas-a-pagar-design.md, secao 9). O operador ve primeiro o que esta atrasado e o que
 * vence hoje; a acao principal e Pagar. Abre em todas as origens, no que falta pagar ("Em aberto").
 */
export default async function ContasAPagarPage({ searchParams }) {
  await exigirAcessoNaPagina("dado.financeiro", "ver");
  const acesso = await exigirAcessoNaPagina("tela.financeiro.pagar", "ver");
  const params = (await searchParams) ?? {};

  const origem = daLista(ORIGENS_DA_LISTA, umDe(params.origem), ORIGEM_PADRAO);
  const situacao = daLista(SITUACOES_DA_LISTA, umDe(params.situacao), SITUACAO_PADRAO);
  const busca = umDe(params.busca);
  const de = diaDe(umDe(params.de)) ?? "";
  const ate = diaDe(umDe(params.ate)) ?? "";
  // Sem ordem na URL a lista ja vem pelo vencimento, e a coluna mostra isso.
  const ordenar = ORDENACOES.includes(umDe(params.ordenar)) ? umDe(params.ordenar) : "vencimento";
  const direcao = umDe(params.direcao) === "desc" ? "desc" : "asc";
  const porPagina = porPaginaDaUrl(umDe(params.por));
  const paginaPedida = Math.min(PAGINA_MAXIMA, Math.max(1, Number.parseInt(umDe(params.pagina), 10) || 1));

  const hoje = hojeEmSaoPaulo();
  let resumo = null;
  let lidas = { contas: [], total: 0 };
  let ajustes = null;
  let erro = null;
  try {
    const filtro = { origem, situacao, busca, de, ate, ordenar, direcao, porPagina };
    const verBancos = acesso.pode("tela.financeiro.receber", "ver");
    const [topo, lista, categorias, config, contasBancarias, financeira, contasFixas] = await Promise.all([
      resumoDasContasAPagar({ origem }, { hoje }),
      listarContasAPagar({ ...filtro, pagina: paginaPedida }, { hoje }),
      listarCategorias(),
      lerConfigDoAPagar(),
      listarContasBancarias(),
      // A configuracao de Contas a receber: so para quem ve aquela tela.
      verBancos ? lerConfigFinanceira() : null,
      listarModelos({ hoje }),
    ]);
    [resumo, lidas] = [topo, lista];
    ajustes = { categorias, config, contasBancarias, financeira, contasFixas };
    // Pagina alem do fim (link antigo, ou a ultima conta da pagina paga): mostra a ultima que existe.
    const ultima = Math.max(1, Math.ceil(lidas.total / porPagina));
    if (paginaPedida > ultima) lidas = await listarContasAPagar({ ...filtro, pagina: ultima }, { hoje });
  } catch (falhou) {
    erro = falhou;
  }

  const { contas, total } = lidas;
  const totalPaginas = Math.max(1, Math.ceil(total / porPagina));
  const pagina = Math.min(paginaPedida, totalPaginas);
  const filtrando = Boolean(busca || de || ate || situacao !== SITUACAO_PADRAO || origem !== ORIGEM_PADRAO);

  const naTela = {
    editar: acesso.pode("tela.financeiro.pagar", "editar"),
    excluir: acesso.pode("tela.financeiro.pagar", "excluir"),
    pagar: acesso.pode("acao.financeiro.pagar", "executar"),
    verPedido: acesso.pode("tela.compras.pedidos", "ver"),
    editarBancos: acesso.pode("tela.financeiro.receber", "editar"),
    verFornecedor: acesso.pode("tela.cadastros.fornecedores", "ver"),
  };

  // Os numeros nao olham a busca nem o periodo: o link deles tambem nao os leva.
  const enderecoDe = (destino) => {
    const manter = new URLSearchParams();
    for (const nome of ["origem", "ordenar", "direcao", "por"]) if (umDe(params[nome])) manter.set(nome, umDe(params[nome]));
    if (destino !== SITUACAO_PADRAO) manter.set("situacao", destino);
    const texto = manter.toString();
    return texto ? `${CAMINHO_DA_LISTA_A_PAGAR}?${texto}` : CAMINHO_DA_LISTA_A_PAGAR;
  };

  return (
    <>
      <LembrarLista caminho={CAMINHO_DA_LISTA_A_PAGAR} />
      <PageHeader
        titulo="Contas a pagar"
        descricao={erro ? null : total === 1 ? "1 conta." : `${total} contas.`}
        voltarPara="/financeiro"
        voltarRotulo="Voltar ao Financeiro"
        somenteLeitura={naTela.editar || naTela.pagar ? null : "Você pode ver as contas, mas não editar nem pagar."}
        acao={ajustes && <AcoesDoAPagar {...ajustes} acesso={naTela} />}
      />

      {erro && <AvisoBanco erro={erro} />}
      {resumo && <TopoDasContasAPagar resumo={resumo} situacao={situacao} enderecoDe={enderecoDe} />}

      <FiltrosDasContasAPagar
        origem={origem}
        situacao={situacao}
        busca={busca}
        de={de}
        ate={ate}
        navegacao={<NavegacaoDoTopo pagina={pagina} totalPaginas={totalPaginas} total={total} porPagina={porPagina} />}
      />

      {ajustes && (
        <ContasAPagarComJanelas contas={contas} contasBancarias={ajustes.contasBancarias} categorias={ajustes.categorias} acesso={naTela} ordenar={ordenar} direcao={direcao}>
          <EmptyState
            icone={Banknote}
            titulo={filtrando ? "Nenhuma conta com esses filtros." : "Nada a pagar aqui."}
            descricao={filtrando ? "Mude a origem, a situação, o período ou a busca." : textoDaListaVazia({ desde: ajustes.config.desde, editar: naTela.editar })}
          />
        </ContasAPagarComJanelas>
      )}

      {totalPaginas > 1 && (
        <div className="mt-4">
          <Paginacao pagina={pagina} totalPaginas={totalPaginas} total={total} primeiro={(pagina - 1) * porPagina + 1} ultimo={(pagina - 1) * porPagina + contas.length} />
        </div>
      )}
    </>
  );
}
