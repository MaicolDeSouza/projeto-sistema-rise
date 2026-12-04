import Link from "next/link";
import { Plus, ShieldAlert } from "lucide-react";

import TabelaAnunciosML from "@/components/anuncios/ml/TabelaAnunciosML";
import Paginacao from "@/components/mercados/Paginacao";
import AvisoBanco from "@/components/ui/AvisoBanco";
import CampoBusca from "@/components/ui/CampoBusca";
import LinkDeVolta from "@/components/ui/LinkDeVolta";
import PageHeader from "@/components/ui/PageHeader";
import { exigirAcessoNaPagina } from "@/lib/acessos/servidor";
import { contarAbertas } from "@/lib/atendimentoML/banco";
import { listarAnunciosML } from "@/lib/canaisDeVenda/ml/banco";
import { ultimaVerificacaoML } from "@/lib/canaisDeVenda/ml/anunciosAntigos";
import BotaoVerificarAnunciosAntigos from "@/components/anuncios/ml/BotaoVerificarAnunciosAntigos";

export const dynamic = "force-dynamic";
export const metadata = { title: "Mercado Livre | Sistema Rise" };

const POR_PAGINA = 100;

// Parametro repetido na URL (`?q=a&q=b`) chega como lista; vale o primeiro.
const textoDe = (valor) => String((Array.isArray(valor) ? valor[0] : valor) ?? "").trim();

/**
 * Lista dos anuncios do Mercado Livre (Canais de Venda): busca por titulo, codigo do produto
 * ou codigo do kit, 100 por pagina. Cada linha abre o editor do anuncio.
 */
export default async function MercadoLivrePage({ searchParams }) {
  // Acessos: a lista em ver; Novo anuncio com editar, a coluna Concorrencia com o dado.
  const { pode } = await exigirAcessoNaPagina("tela.canaisDeVenda.mercadoLivre", "ver");
  const podeEditar = pode("tela.canaisDeVenda.mercadoLivre", "editar");
  const verConcorrencia = pode("dado.concorrentes", "ver");
  const verReclamacoes = pode("tela.atendimento", "ver");
  const reclamacoesAbertas = verReclamacoes ? await contarAbertas("RECLAMACAO").catch(() => 0) : 0;
  const params = await searchParams;
  const busca = textoDe(params?.q);
  const ordenar = textoDe(params?.ordenar);
  const direcao = textoDe(params?.direcao) === "desc" ? "desc" : "asc";
  // "Descricao no formato antigo" (20/11/2026): so os publicados que ainda nao foram ao ML com as boas-vindas e o bloco dos kits.
  const formato = textoDe(params?.formato) === "antigo" ? "antigo" : "";

  let lista = null;
  let erro = null;
  // A ultima "Verificar anuncios antigos" (09/11/2026), so para o `title` do botao: sem ela o botao funciona igual.
  let ultima = null;
  try {
    [lista, ultima] = await Promise.all([listarAnunciosML({ busca, pagina: textoDe(params?.pagina), ordenar, direcao, formato }), podeEditar ? ultimaVerificacaoML().catch(() => null) : null]);
  } catch (e) {
    erro = e;
  }

  const botao = "inline-flex items-center gap-1.5 rounded px-3 py-2 text-sm font-medium";
  const primeiro = lista ? (lista.pagina - 1) * POR_PAGINA + 1 : 0;
  const ultimo = lista ? (lista.pagina - 1) * POR_PAGINA + lista.linhas.length : 0;

  return (
    <>
      <LinkDeVolta href="/canais-de-venda" rotulo="Canais de Venda" />
      <PageHeader
        titulo="Mercado Livre"
        somenteLeitura={podeEditar ? null : "Seu acesso ao Mercado Livre é de leitura"}
        descricao="Anúncios criados a partir dos produtos Conferidos. A publicação no Mercado Livre entra numa próxima etapa."
        acao={
          <div className="flex flex-wrap items-center gap-2">
            {/* Varredura provisoria dos anuncios antigos da conta (09/11/2026): secundario, ao lado da acao principal. */}
            {/* Reclamacoes do ML (04/12/2026, Opcao 1 do dono): a aba do Atendimento, com as abertas em vermelho. */}
            {verReclamacoes && (
              <Link
                href="/atendimento?tipo=reclamacoes"
                title={reclamacoesAbertas ? `${reclamacoesAbertas} ${reclamacoesAbertas === 1 ? "reclamação aberta" : "reclamações abertas"}` : "Nenhuma reclamação aberta"}
                className={`${botao} border border-borda bg-superficie text-texto hover:bg-fundo`}
              >
                <ShieldAlert size={16} className={reclamacoesAbertas ? "text-red-600" : "text-suave"} aria-hidden="true" />
                Reclamações
                {reclamacoesAbertas > 0 && <span className="rounded-full bg-red-600 px-1.5 text-xs font-semibold text-white tabular-nums">{reclamacoesAbertas}</span>}
              </Link>
            )}
            {podeEditar && <BotaoVerificarAnunciosAntigos ultima={ultima} />}
            {podeEditar && (
            <Link href="/canais-de-venda/mercado-livre/novo" className={`${botao} bg-acento text-white hover:opacity-90`}>
              <Plus size={16} />
              Novo anúncio
            </Link>
            )}
          </div>
        }
      />

      {erro && <AvisoBanco erro={erro} />}

      {lista && (
        <>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex w-full max-w-2xl flex-wrap items-center gap-3">
              <CampoBusca valorInicial={busca} rotulo="Buscar por título ou código" className="w-full max-w-sm" />
              {/* O filtro do formato antigo (pedido do dono em 20/11/2026, para voltar depois nos que faltam): some quando todos
                  ja foram convertidos (regra 4), menos enquanto esta ligado. */}
              {(lista.formatoAntigo > 0 || formato) && (
                <Link
                  href={formato ? "/canais-de-venda/mercado-livre" : "/canais-de-venda/mercado-livre?formato=antigo"}
                  aria-pressed={Boolean(formato)}
                  title="Anúncios publicados cuja descrição ainda não foi ao Mercado Livre com as boas-vindas e o bloco dos kits. Abra o anúncio e sincronize para converter."
                  className={`rounded border px-2.5 py-1.5 text-xs whitespace-nowrap tabular-nums transition-colors duration-150 ${formato ? "border-emerald-500 bg-emerald-50 font-medium text-emerald-800" : "border-borda text-suave hover:bg-fundo"}`}
                >
                  Descrição no formato antigo ({lista.formatoAntigo})
                </Link>
              )}
            </div>
            <Paginacao
              compacto
              pagina={lista.pagina}
              totalPaginas={lista.totalPaginas}
              primeiro={primeiro}
              ultimo={ultimo}
              total={lista.total}
            />
          </div>

          <TabelaAnunciosML linhas={lista.linhas} busca={busca} ordenar={ordenar} direcao={direcao} verConcorrencia={verConcorrencia} podeClonar={podeEditar} />

          {lista.linhas.length > 0 && (
            <>
              <Paginacao
                pagina={lista.pagina}
                totalPaginas={lista.totalPaginas}
                primeiro={primeiro}
                ultimo={ultimo}
                total={lista.total}
              />
              <p className="mt-3 text-xs text-suave">{lista.total} anúncio(s)</p>
            </>
          )}
        </>
      )}
    </>
  );
}
