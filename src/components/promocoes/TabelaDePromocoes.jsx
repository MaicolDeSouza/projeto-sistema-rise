"use client";

import Link from "next/link";
import { useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Mail } from "lucide-react";

import { reabrirPromocaoAcao } from "@/app/canais-de-venda/promocoes/acoes";
import JanelaPromocao from "@/components/promocoes/JanelaPromocao";
import JanelaSairDaPromocao from "@/components/promocoes/JanelaSairDaPromocao";
import CabecalhoOrdenavel, { parametrosDaOrdenacao } from "@/components/ui/CabecalhoOrdenavel";
import FotoComLupa from "@/components/ui/FotoComLupa";
import { emDinheiro } from "@/lib/dinheiro";
import { diaDaPromocao, ultimoDiaDaPromocao } from "@/components/promocoes/datas";

const numero = new Intl.NumberFormat("pt-BR");
const ROTULO_DO_CANAL = { MERCADO_LIVRE: "Mercado Livre", LOJA_INTEGRADA: "Loja Integrada", BLING: "Bling" };

/** O texto curto da celula de um canal (spec secao 6): "agendada para dd/mm", "R$X até dd/mm", "falhou". */
function textoDoEstado(estado) {
  switch (estado.situacao) {
    case "AGENDADA":
      return `agendada para ${diaDaPromocao(estado.inicio)}`;
    case "APLICANDO":
      return "aplicando…";
    case "ATIVA":
      return `${emDinheiro(estado.preco)} até ${ultimoDiaDaPromocao(estado.fim)}`;
    case "DEVOLVENDO":
      return "devolvendo…";
    case "FALHOU":
      return "falhou";
    case "CANCELADA":
      return "cancelada";
    default:
      return estado.situacao.toLowerCase();
  }
}

/**
 * O desfazer do Sair de uma AGENDADA: reabre a cancelada como nova AGENDADA (o servidor confere o piso de novo). A recusa
 * fica na propria celula, em vermelho, com o motivo (regra 8: resposta ao clique e estado).
 */
function Reabrir({ estado, podeEditar }) {
  const router = useRouter();
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState(null);
  async function reabrir() {
    setOcupado(true);
    setErro(null);
    const resposta = await reabrirPromocaoAcao(estado.id);
    setOcupado(false);
    if (!resposta?.ok) setErro(resposta?.erro ?? "Não foi possível reabrir.");
    else router.refresh();
  }
  return (
    <span className="flex flex-col">
      <span className="flex items-center gap-2 whitespace-nowrap text-suave" title={estado.prefixo ?? undefined}>
        <span>cancelada</span>
        <button
          type="button"
          onClick={reabrir}
          disabled={!podeEditar || ocupado}
          title={!podeEditar ? "Sem permissão para reabrir a promoção." : `Reabrir: ${emDinheiro(estado.preco)} até ${ultimoDiaDaPromocao(estado.fim)}`}
          className="text-acento hover:underline disabled:cursor-not-allowed disabled:opacity-50 disabled:no-underline"
        >
          {ocupado ? "Reabrindo…" : "Reabrir"}
        </button>
      </span>
      {erro && (
        <span className="max-w-56 truncate text-xs text-red-700" role="alert" title={erro}>
          {erro}
        </span>
      )}
    </span>
  );
}

function Estado({ estado, prefixo = null, podeEditar = false }) {
  if (estado.reabrivel) return <Reabrir estado={{ ...estado, prefixo }} podeEditar={podeEditar} />;
  const falhou = estado.situacao === "FALHOU";
  const doPainel = estado.origem === "ML_PAINEL";
  const titulo = [prefixo, falhou ? estado.motivo : null, doPainel ? "Criada no painel do Mercado Livre: encerre por lá." : null].filter(Boolean).join("\n");
  return (
    <span className={`flex items-center gap-1 whitespace-nowrap ${falhou ? "font-medium text-red-700" : estado.situacao === "ATIVA" ? "text-emerald-800" : ""}`} title={titulo || undefined}>
      {falhou && (
        <span className="grid h-4 w-4 place-items-center rounded-full bg-red-600 text-[10px] font-bold text-white" aria-label="Falhou">
          !
        </span>
      )}
      <span className="tabular-nums">{textoDoEstado(estado)}</span>
      {doPainel && <span className="text-[11px] text-suave">(painel)</span>}
    </span>
  );
}

/**
 * A tabela da aba Produtos. Linha-guia: o operador ve primeiro o dinheiro parado (ordem padrao) e a acao da linha e
 * Promocao; com promocao do Rise aberta (ou falhada com preco preso), Sair.
 */
export default function TabelaDePromocoes({ linhas, ordenar, direcao, podeEditar, comFiltro }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [promocaoDe, setPromocaoDe] = useState(null);
  const [sairDe, setSairDe] = useState(null);

  const coluna = (campo, rotulo, className = "") => (
    <CabecalhoOrdenavel
      campo={campo}
      rotulo={rotulo}
      ordenar={ordenar}
      direcao={direcao}
      className={className}
      aoClicar={(escolhida) => router.push(`${pathname}?${parametrosDaOrdenacao(searchParams, escolhida, ordenar, direcao)}`)}
    />
  );

  const fechar = (mudou) => {
    setPromocaoDe(null);
    setSairDe(null);
    if (mudou) router.refresh();
  };

  return (
    <>
      <div className="overflow-x-auto rounded-lg border border-borda bg-superficie">
        <table className="w-full text-sm">
          <thead className="bg-fundo text-left text-xs text-suave">
            <tr>
              <th className="w-16 px-3 py-2.5" aria-label="Foto" />
              {coluna("produto", "Produto", "w-full")}
              {coluna("ultimaVenda", "Última venda", "whitespace-nowrap")}
              {coluna("estoque", "Estoque", "whitespace-nowrap text-right")}
              {coluna("parado", "Parado (R$)", "whitespace-nowrap text-right")}
              <th className="whitespace-nowrap px-3 py-2.5 font-medium uppercase">Loja e balcão</th>
              <th className="whitespace-nowrap px-3 py-2.5 font-medium uppercase">ML</th>
              <th className="px-3 py-2.5" aria-label="Ação" />
            </tr>
          </thead>
          <tbody className="divide-y divide-borda">
            {linhas.length === 0 && (
              <tr>
                <td colSpan={8} className="px-3 py-6 text-center text-suave">
                  {comFiltro ? "Nenhum produto com estes filtros." : "Nenhum produto Conferido."}
                </td>
              </tr>
            )}
            {linhas.map((linha) => {
              const venda = linha.ultimaVendaEm
                ? `${new Date(linha.ultimaVendaEm).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}${linha.ultimaVendaCanal ? ` · ${ROTULO_DO_CANAL[linha.ultimaVendaCanal] ?? linha.ultimaVendaCanal}` : ""}`
                : undefined;
              const convite = linha.ml.convites[0];
              const motivoPromocao = !podeEditar ? "Sem permissão para criar promoção." : undefined;
              return (
                <tr key={linha.id} className="hover:bg-fundo/60">
                  <td className="px-3 py-2">
                    {linha.foto ? <FotoComLupa src={linha.foto} alt={linha.nome} /> : <span className="block h-11 w-11 rounded border border-dashed border-borda" />}
                  </td>
                  <td className="max-w-0 px-3 py-2">
                    <Link href={`/produtos/${linha.id}`} target="_blank" rel="noopener noreferrer" className="block truncate font-medium hover:text-acento" title={linha.nome}>
                      <span className="mr-1.5 font-mono text-xs text-suave">{linha.sku}</span>
                      {linha.nome}
                    </Link>
                    {linha.kit && linha.pecasParadas.length > 0 && (
                      <span className="block truncate text-xs text-amber-700" title="O kit está aqui porque leva peça parada: a promoção do kit ajuda a vender a peça.">
                        Kit · peça parada: {linha.pecasParadas.join(", ")}
                      </span>
                    )}
                    {!linha.kit && linha.kits > 0 && (
                      <Link href={`/canais-de-venda/promocoes?kitsDe=${linha.id}`} className="text-xs text-acento hover:underline" title="Ver os kits que levam esta peça, para pôr em promoção">
                        em {numero.format(linha.kits)} {linha.kits === 1 ? "kit" : "kits"}
                      </Link>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 tabular-nums" title={venda}>
                    {linha.diasParado === null ? <span className="text-suave">sem venda em 12 meses</span> : `há ${numero.format(linha.diasParado)} ${linha.diasParado === 1 ? "dia" : "dias"}`}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{numero.format(linha.estoque)}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right font-medium tabular-nums">
                    {linha.dinheiroParado > 0 ? emDinheiro(linha.dinheiroParado) : <span className="text-suave">—</span>}
                  </td>
                  <td className="px-3 py-2">{linha.loja ? <Estado estado={linha.loja} podeEditar={podeEditar} /> : <span className="text-suave">—</span>}</td>
                  <td className="px-3 py-2">
                    {linha.ml.promocoes.length > 0 ? (
                      <span className="flex flex-col gap-0.5">
                        {linha.ml.promocoes.map((estado) => (
                          <Estado key={estado.id} estado={estado} prefixo={estado.titulo} podeEditar={podeEditar} />
                        ))}
                      </span>
                    ) : convite ? (
                      <span
                        className="inline-flex items-center gap-1 whitespace-nowrap text-sky-800"
                        title={linha.ml.convites.map((c) => `${c.nome} (${c.mlb})`).join("\n")}
                      >
                        <Mail size={14} aria-hidden="true" />
                        convite {convite.nome}
                        {linha.ml.convites.length > 1 && <span className="text-suave">+{linha.ml.convites.length - 1}</span>}
                      </span>
                    ) : (
                      <span className="text-suave">—</span>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right">
                    <span className="inline-flex items-center gap-3">
                      {linha.saiveis > 0 && (
                        <button
                          type="button"
                          disabled={!podeEditar}
                          title={!podeEditar ? "Sem permissão para sair da promoção." : undefined}
                          onClick={() => setSairDe(linha)}
                          className="text-sm text-suave hover:text-red-700 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          Sair
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={!podeEditar}
                        title={motivoPromocao}
                        onClick={() => setPromocaoDe(linha)}
                        className="rounded-md border border-acento/40 px-2.5 py-1 text-sm font-medium text-acento hover:bg-acento hover:text-white disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent disabled:hover:text-acento"
                      >
                        Promoção
                      </button>
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {promocaoDe && <JanelaPromocao linha={promocaoDe} aoFechar={fechar} />}
      {sairDe && <JanelaSairDaPromocao linha={sairDe} aoFechar={fechar} />}
    </>
  );
}
