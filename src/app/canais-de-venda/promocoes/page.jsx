import Link from "next/link";
import { Check, Mail } from "lucide-react";

import NavegacaoDoTopo from "@/components/mercados/NavegacaoDoTopo";
import Paginacao from "@/components/mercados/Paginacao";
import AbaCampanhasML from "@/components/promocoes/AbaCampanhasML";
import TabelaDePromocoes from "@/components/promocoes/TabelaDePromocoes";
import BolhaDeAjuda from "@/components/ui/BolhaDeAjuda";
import CampoBusca from "@/components/ui/CampoBusca";
import { LembrarLista } from "@/components/ui/ListaLembrada";
import PageHeader from "@/components/ui/PageHeader";
import { exigirAcessoNaPagina } from "@/lib/acessos/servidor";
import { prisma } from "@/lib/db";
import { emDinheiro } from "@/lib/dinheiro";
import { porPaginaDaUrl } from "@/lib/porPagina";
import { COLUNAS_DAS_CAMPANHAS, listarCampanhas } from "@/lib/promocoes/campanhas";
import { COLUNAS_DA_CENTRAL, listarParaCentral } from "@/lib/promocoes/lista";

export const metadata = { title: "Central de promoções | Sistema Rise" };
export const dynamic = "force-dynamic";

const CAMINHO = "/canais-de-venda/promocoes";

/**
 * Central de promocoes, aba Produtos (spec 2026-12-04-central-de-promocoes, secao 6). Linha-guia: nesta tela o operador
 * precisa ver primeiro quanto dinheiro esta parado e em quais produtos, e a acao principal e por em promocao.
 *
 * A aba mora na URL (`?aba=campanhas`; sem ela, Produtos). Os filtros sao links (o estado mora na URL, como a busca): "Parados +90 dias" nasce ligado e `?parados=0` o desliga.
 */
export default async function CentralDePromocoesPage({ searchParams }) {
  const acesso = await exigirAcessoNaPagina("tela.canaisDeVenda.promocoes", "ver");
  const podeEditar = acesso.pode("tela.canaisDeVenda.promocoes", "editar");
  const params = await searchParams;
  const busca = typeof params?.q === "string" ? params.q : "";
  const parados = params?.parados !== "0";
  const emPromocao = params?.promocao === "1";
  const comConvite = params?.convite === "1";
  // "em N kits" da linha da peca: lista os kits que a levam (o filtro Parados nao vale aqui).
  const kitsDe = typeof params?.kitsDe === "string" && params.kitsDe ? params.kitsDe : null;
  const pecaDosKits = kitsDe ? await prisma.produto.findUnique({ where: { id: kitsDe }, select: { sku: true } }) : null;
  const naAbaDeCampanhas = params?.aba === "campanhas";
  const colunasDaAba = naAbaDeCampanhas ? COLUNAS_DAS_CAMPANHAS : COLUNAS_DA_CENTRAL;
  const ordenar = colunasDaAba.includes(params?.ordenar) ? params.ordenar : null;
  // Produtos abre pelo dinheiro parado (maior primeiro); Campanhas, pelo convite que acaba antes (crescente).
  const direcao = params?.direcao === "asc" || (naAbaDeCampanhas && params?.direcao !== "desc") ? "asc" : "desc";
  const POR_PAGINA = porPaginaDaUrl(params?.por);

  const dadosDaAba = naAbaDeCampanhas
    ? await listarCampanhas({ ordenar, direcao, pagina: params?.pagina, por: POR_PAGINA })
    : await listarParaCentral({ busca, parados, emPromocao, comConvite, kitsDe, ordenar, direcao, pagina: params?.pagina, por: POR_PAGINA });
  const { linhas, total, pagina, totalPaginas } = dadosDaAba;
  const resumo = dadosDaAba.resumo;

  // Trocar um filtro volta a pagina 1 e mantem a busca, a ordem e o "100 por pagina".
  const hrefCom = (mudanca) => {
    const novo = new URLSearchParams();
    for (const [chave, valor] of Object.entries(params ?? {})) if (typeof valor === "string" && chave !== "pagina") novo.set(chave, valor);
    for (const [chave, valor] of Object.entries(mudanca)) {
      if (valor === null) novo.delete(chave);
      else novo.set(chave, valor);
    }
    const texto = novo.toString();
    return texto ? `${CAMINHO}?${texto}` : CAMINHO;
  };
  const filtros = [
    ...(kitsDe ? [{ rotulo: `Kits com ${pecaDosKits?.sku ?? "a peça"}`, ligado: true, href: hrefCom({ kitsDe: null }) }] : []),
    { rotulo: "Parados +90 dias", ligado: parados && !kitsDe, href: hrefCom({ parados: parados ? "0" : null }) },
    { rotulo: "Em promoção", ligado: emPromocao, href: hrefCom({ promocao: emPromocao ? null : "1" }) },
    { rotulo: "Com convite ML", ligado: comConvite, href: hrefCom({ convite: comConvite ? null : "1" }) },
  ];

  return (
    <>
      <LembrarLista caminho={CAMINHO} />
      <PageHeader
        titulo="Central de promoções"
        voltarPara="/canais-de-venda"
        voltarRotulo="Voltar a Canais de Venda"
        somenteLeitura={podeEditar ? null : "Você pode ver as promoções, mas não criar nem sair delas."}
      />

      <nav role="tablist" aria-label="Central de promoções" className="-mt-2 mb-4 flex border-b border-borda">
        {[
          { id: "produtos", rotulo: "Produtos", href: CAMINHO },
          { id: "campanhas", rotulo: "Campanhas do ML", href: `${CAMINHO}?aba=campanhas` },
        ].map((aba) => {
          const ativa = (aba.id === "campanhas") === naAbaDeCampanhas;
          return (
            <Link
              key={aba.id}
              href={aba.href}
              role="tab"
              aria-selected={ativa}
              className={`-mb-px border-b-2 px-4 py-2.5 text-sm font-medium ${ativa ? "border-acento text-texto" : "border-transparent text-suave hover:text-texto"}`}
            >
              {aba.rotulo}
            </Link>
          );
        })}
      </nav>

      {naAbaDeCampanhas ? (
        <>
      <div className="mb-3 flex justify-end">
        <NavegacaoDoTopo pagina={pagina} totalPaginas={totalPaginas} total={total} porPagina={POR_PAGINA} />
      </div>

      <AbaCampanhasML linhas={linhas} ordenar={ordenar} direcao={direcao} podeEditar={podeEditar} />
        </>
      ) : (
        <>
      <p className="mb-5 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm text-suave">
        <span>
          <strong className="text-2xl font-semibold tabular-nums tracking-tight text-amber-700">{emDinheiro(resumo.dinheiroParado)}</strong>{" "}
          parados em <span className="font-medium text-texto tabular-nums">{resumo.parados}</span> {resumo.parados === 1 ? "produto" : "produtos"}
        </span>
        {resumo.kitsParados > 0 && (
          <>
            <span aria-hidden="true">·</span>
            <span>
              <span className="font-medium text-texto tabular-nums">{resumo.kitsParados}</span> {resumo.kitsParados === 1 ? "kit" : "kits"} com peça parada
            </span>
          </>
        )}
        <span aria-hidden="true">·</span>
        <span>
          <span className="font-medium text-texto tabular-nums">{resumo.emPromocao}</span> em promoção
        </span>
        {resumo.convites > 0 && (
          <>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1">
              <Mail size={14} aria-hidden="true" />
              <span className="font-medium text-texto tabular-nums">{resumo.convites}</span> {resumo.convites === 1 ? "convite" : "convites"} do ML
            </span>
          </>
        )}
        <BolhaDeAjuda
          variante="inline"
          texto={
            <>
              <span className="block">Parado: Conferido com estoque e sem venda há mais de 90 dias (ou sem venda em 12 meses).</span>
              <span className="block">Dinheiro parado: estoque × custo.</span>
              <span className="block">Kit com peça parada entra na lista com o R$ dessa peça, mas não soma no total: a promoção do kit ajuda a vender a peça.</span>
            </>
          }
        />
      </p>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <CampoBusca valorInicial={busca} rotulo="Buscar por código ou nome" className="w-full max-w-xs" />
        {filtros.map((filtro) => (
          <Link
            key={filtro.rotulo}
            href={filtro.href}
            aria-pressed={filtro.ligado}
            className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1.5 text-sm transition-colors ${
              filtro.ligado ? "border-emerald-600 bg-emerald-50 font-medium text-emerald-800" : "border-borda text-suave hover:bg-fundo hover:text-texto"
            }`}
          >
            {filtro.ligado && <Check size={14} aria-hidden="true" />}
            {filtro.rotulo}
          </Link>
        ))}
        <div className="ml-auto">
          <NavegacaoDoTopo pagina={pagina} totalPaginas={totalPaginas} total={total} porPagina={POR_PAGINA} />
        </div>
      </div>

      <TabelaDePromocoes linhas={linhas} ordenar={ordenar} direcao={direcao} podeEditar={podeEditar} comFiltro={Boolean(busca.trim()) || parados || emPromocao || comConvite || Boolean(kitsDe)} />

        </>
      )}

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
