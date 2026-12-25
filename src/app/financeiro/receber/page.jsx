import { HandCoins } from "lucide-react";

import FiltrosDasContas from "@/components/financeiro/FiltrosDasContas";
import TabelaDeContas from "@/components/financeiro/TabelaDeContas";
import TopoDasContas from "@/components/financeiro/TopoDasContas";
import NavegacaoDoTopo from "@/components/mercados/NavegacaoDoTopo";
import Paginacao from "@/components/mercados/Paginacao";
import AvisoBanco from "@/components/ui/AvisoBanco";
import EmptyState from "@/components/ui/EmptyState";
import { LembrarLista } from "@/components/ui/ListaLembrada";
import PageHeader from "@/components/ui/PageHeader";
import { exigirAcessoNaPagina } from "@/lib/acessos/servidor";
import { listarContas, resumoDasContas } from "@/lib/financeiro/banco";
import { CAMINHO_DA_LISTA, GRUPOS_DA_LISTA, GRUPO_PADRAO, SITUACAO_PADRAO, SITUACOES_DA_LISTA } from "@/lib/financeiro/lista";
import { diaDe } from "@/lib/financeiro/regras";
import { porPaginaDaUrl } from "@/lib/porPagina";
import { hojeEmSaoPaulo } from "@/lib/propostas/regras";

export const metadata = { title: "Contas a receber | Sistema Rise" };
export const dynamic = "force-dynamic";

const ORDENACOES = ["vencimento", "cliente", "descricao", "parcela", "valor", "falta", "situacao"];

const umDe = (valor) => String((Array.isArray(valor) ? valor[0] : valor) ?? "").trim();
const daLista = (opcoes, valor, padrao) => (Object.hasOwn(opcoes, valor) ? valor : padrao);

/**
 * Contas a receber (spec 2026-12-25-contas-a-receber-design.md, secao 7). O operador ve primeiro o que esta atrasado e o que
 * vence hoje; a acao principal e receber. Abre no que ele cobra ("A prazo") e no que falta receber ("Em aberto").
 */
export default async function ContasAReceberPage({ searchParams }) {
  await exigirAcessoNaPagina("dado.financeiro", "ver");
  const acesso = await exigirAcessoNaPagina("tela.financeiro.receber", "ver");
  const params = (await searchParams) ?? {};

  const grupo = daLista(GRUPOS_DA_LISTA, umDe(params.grupo), GRUPO_PADRAO);
  const situacao = daLista(SITUACOES_DA_LISTA, umDe(params.situacao), SITUACAO_PADRAO);
  const busca = umDe(params.q);
  const de = diaDe(umDe(params.de)) ?? "";
  const ate = diaDe(umDe(params.ate)) ?? "";
  // Sem ordem na URL a lista ja vem pelo vencimento, e a coluna mostra isso.
  const ordenar = ORDENACOES.includes(umDe(params.ordenar)) ? umDe(params.ordenar) : "vencimento";
  const direcao = umDe(params.direcao) === "desc" ? "desc" : "asc";
  const porPagina = porPaginaDaUrl(umDe(params.por));
  const paginaPedida = Math.max(1, Number.parseInt(umDe(params.pagina), 10) || 1);

  const hoje = hojeEmSaoPaulo();
  const grupos = GRUPOS_DA_LISTA[grupo].grupos;
  let resumo = null;
  let lidas = { contas: [], total: 0 };
  let erro = null;
  try {
    const filtro = { grupo: grupos, situacao, busca, de, ate, ordenar, direcao, porPagina };
    [resumo, lidas] = await Promise.all([resumoDasContas({ grupo: grupos }, { hoje }), listarContas({ ...filtro, pagina: paginaPedida }, { hoje })]);
    // Pagina alem do fim (link antigo, ou a ultima conta da pagina recebida): mostra a ultima que existe.
    const ultima = Math.max(1, Math.ceil(lidas.total / porPagina));
    if (paginaPedida > ultima) lidas = await listarContas({ ...filtro, pagina: ultima }, { hoje });
  } catch (falhou) {
    erro = falhou;
  }

  const { contas, total } = lidas;
  const totalPaginas = Math.max(1, Math.ceil(total / porPagina));
  const pagina = Math.min(paginaPedida, totalPaginas);
  const filtrando = Boolean(busca || de || ate || situacao !== SITUACAO_PADRAO);

  // Os numeros nao olham a busca nem o periodo: o link deles tambem nao os leva.
  const enderecoDe = (destino) => {
    const manter = new URLSearchParams();
    for (const nome of ["grupo", "ordenar", "direcao", "por"]) if (umDe(params[nome])) manter.set(nome, umDe(params[nome]));
    if (destino !== SITUACAO_PADRAO) manter.set("situacao", destino);
    const texto = manter.toString();
    return texto ? `${CAMINHO_DA_LISTA}?${texto}` : CAMINHO_DA_LISTA;
  };

  return (
    <>
      <LembrarLista caminho={CAMINHO_DA_LISTA} />
      <PageHeader
        titulo="Contas a receber"
        descricao={erro ? null : total === 1 ? "1 conta." : `${total} contas.`}
        voltarPara="/financeiro"
        voltarRotulo="Voltar ao Financeiro"
        somenteLeitura={acesso.pode("tela.financeiro.receber", "editar") ? null : "Você pode ver as contas, mas não editar."}
      />

      {erro && <AvisoBanco erro={erro} />}
      {resumo && <TopoDasContas resumo={resumo} situacao={situacao} enderecoDe={enderecoDe} />}

      <FiltrosDasContas
        grupo={grupo}
        situacao={situacao}
        busca={busca}
        de={de}
        ate={ate}
        navegacao={<NavegacaoDoTopo pagina={pagina} totalPaginas={totalPaginas} total={total} porPagina={porPagina} />}
      />

      {contas.length > 0 ? (
        <TabelaDeContas
          contas={contas}
          hoje={hoje}
          ordenar={ordenar}
          direcao={direcao}
          podeVerVenda={acesso.pode("tela.pedidos", "ver")}
          podeVerCliente={acesso.pode("tela.cadastros.clientes", "ver")}
        />
      ) : (
        !erro && (
          <EmptyState
            icone={HandCoins}
            titulo={filtrando ? "Nenhuma conta com esses filtros." : "Nada a receber aqui."}
            descricao={filtrando ? "Mude a situação, o período ou a busca." : "Cada venda vira conta sozinha, uma por parcela."}
          />
        )
      )}

      {totalPaginas > 1 && (
        <div className="mt-4">
          <Paginacao pagina={pagina} totalPaginas={totalPaginas} total={total} primeiro={(pagina - 1) * porPagina + 1} ultimo={(pagina - 1) * porPagina + contas.length} />
        </div>
      )}
    </>
  );
}
