import Link from "next/link";
import { Check } from "lucide-react";

import PainelDeFerias from "@/components/ferias/PainelDeFerias";
import TabelaDeFerias from "@/components/ferias/TabelaDeFerias";
import NavegacaoDoTopo from "@/components/mercados/NavegacaoDoTopo";
import Paginacao from "@/components/mercados/Paginacao";
import CampoBusca from "@/components/ui/CampoBusca";
import PageHeader from "@/components/ui/PageHeader";
import { exigirAcessoNaPagina } from "@/lib/acessos/servidor";
import { COLUNAS_DA_LI, COLUNAS_DO_ML, listarFeriasDaLI, listarFeriasDoML, resumoDasFerias } from "@/lib/ferias/lista";
import { config } from "@/lib/integracoes/config";
import { porPaginaDaUrl } from "@/lib/porPagina";

export const metadata = { title: "Férias | Sistema Rise" };
export const dynamic = "force-dynamic";

const CAMINHO = "/canais-de-venda/ferias";

/**
 * Ferias da loja (spec 2026-12-06-ferias-da-loja-design.md). Linha-guia: nesta tela o operador precisa ver primeiro se
 * as ferias de cada canal (ML e LI sao independentes, cada um com as suas datas) estao agendadas ou ligadas; a acao
 * principal e Agendar ferias (ou Desligar agora) na linha do canal.
 *
 * A lista de baixo so existe quando a rotina ja aplicou algo: a aba (`?aba=li`), o filtro (`?falhas=1`), a busca, a
 * ordem e o "100 por pagina" moram na URL.
 */
export default async function FeriasPage({ searchParams }) {
  const acesso = await exigirAcessoNaPagina("tela.canaisDeVenda.ferias", "ver");
  const podeEditar = acesso.pode("tela.canaisDeVenda.ferias", "editar");
  const params = await searchParams;
  const resumo = await resumoDasFerias();

  const naLI = params?.aba === "li" || (params?.aba !== "ml" && resumo.ml.total === 0 && resumo.li.total > 0);
  const busca = typeof params?.q === "string" ? params.q : "";
  const soFalhas = params?.falhas === "1";
  const ordenar = (naLI ? COLUNAS_DA_LI : COLUNAS_DO_ML).includes(params?.ordenar) ? params.ordenar : null;
  const direcao = params?.direcao === "desc" ? "desc" : "asc";
  const POR_PAGINA = porPaginaDaUrl(params?.por);
  const temLista = resumo.ml.total + resumo.li.total > 0;
  const lista = temLista
    ? await (naLI ? listarFeriasDaLI : listarFeriasDoML)({ pagina: params?.pagina, porPagina: POR_PAGINA, ordenar, direcao, soFalhas, busca })
    : null;

  // Trocar de aba ou de filtro volta a pagina 1 e mantem o "100 por pagina"; a aba nova comeca sem busca nem ordem.
  const hrefCom = (mudanca, manter = ["q", "ordenar", "direcao", "falhas", "aba", "por"]) => {
    const novo = new URLSearchParams();
    for (const chave of manter) if (typeof params?.[chave] === "string") novo.set(chave, params[chave]);
    for (const [chave, valor] of Object.entries(mudanca)) {
      if (valor === null) novo.delete(chave);
      else novo.set(chave, valor);
    }
    const texto = novo.toString();
    return texto ? `${CAMINHO}?${texto}` : CAMINHO;
  };
  const abas = [
    { id: "ml", rotulo: "Mercado Livre", total: resumo.ml.total, falhas: resumo.ml.falhas },
    { id: "li", rotulo: "Loja Integrada", total: resumo.li.total, falhas: resumo.li.falhas },
  ];

  return (
    <>
      <PageHeader
        titulo="Férias"
        voltarPara="/canais-de-venda"
        voltarRotulo="Voltar a Canais de Venda"
        somenteLeitura={podeEditar ? null : "Você pode ver as férias, mas não agendar nem desligar."}
      />

      <PainelDeFerias
        key={`${resumo.ml.estado}:${resumo.ml.ferias?.agendadoEm ?? ""}:${resumo.li.estado}:${resumo.li.ferias?.agendadoEm ?? ""}`}
        resumo={resumo}
        travas={{ ml: Boolean(config.travas.mlPublicacao), li: Boolean(config.travas.liEscrita) }}
        podeEditar={podeEditar}
      />

      {lista && (
        <>
          <nav role="tablist" aria-label="Canal" className="mb-4 flex border-b border-borda">
            {abas.map((aba) => {
              const ativa = (aba.id === "li") === naLI;
              return (
                <Link
                  key={aba.id}
                  href={hrefCom({ aba: aba.id }, ["por"])}
                  role="tab"
                  aria-selected={ativa}
                  className={`-mb-px flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium ${ativa ? "border-acento text-texto" : "border-transparent text-suave hover:text-texto"}`}
                >
                  {aba.rotulo}
                  <span className="text-xs font-normal tabular-nums text-suave">{aba.total}</span>
                  {aba.falhas > 0 && <span className="h-2 w-2 rounded-full bg-red-500" title={`${aba.falhas} com falha`} aria-label={`${aba.falhas} com falha`} />}
                </Link>
              );
            })}
          </nav>

          <div className="mb-3 flex flex-wrap items-center gap-2">
            <CampoBusca valorInicial={busca} rotulo="Buscar por título ou código" className="w-full max-w-xs" />
            <Link
              href={hrefCom({ falhas: soFalhas ? null : "1" })}
              aria-pressed={soFalhas}
              className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1.5 text-sm transition-colors ${
                soFalhas ? "border-emerald-600 bg-emerald-50 font-medium text-emerald-800" : "border-borda text-suave hover:bg-fundo hover:text-texto"
              }`}
            >
              {soFalhas && <Check size={14} aria-hidden="true" />}
              Só os que falharam
            </Link>
            <div className="ml-auto">
              <NavegacaoDoTopo pagina={lista.pagina} totalPaginas={lista.totalPaginas} total={lista.total} porPagina={POR_PAGINA} />
            </div>
          </div>

          <TabelaDeFerias linhas={lista.linhas} canal={naLI ? "li" : "ml"} ordenar={ordenar} direcao={direcao} comFiltro={Boolean(busca.trim()) || soFalhas} />

          {lista.totalPaginas > 1 && (
            <div className="mt-4">
              <Paginacao
                pagina={lista.pagina}
                totalPaginas={lista.totalPaginas}
                total={lista.total}
                primeiro={(lista.pagina - 1) * POR_PAGINA + 1}
                ultimo={Math.min(lista.pagina * POR_PAGINA, lista.total)}
              />
            </div>
          )}
        </>
      )}
    </>
  );
}
