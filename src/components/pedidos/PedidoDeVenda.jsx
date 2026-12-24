"use client";

import { useEffect, useState } from "react";

import { BarraDeAbas, Painel } from "@/components/cadastros/Abas";
import Card from "@/components/ui/Card";

import AbaAnexos from "./AbaAnexos";
import AbaGeral from "./AbaGeral";
import AbaHistorico from "./AbaHistorico";
import AbaNotaFiscal from "./AbaNotaFiscal";
import AbaPecas from "./AbaPecas";
import JanelaVincularCliente from "./JanelaVincularCliente";
import BarraDeAcoesDaVenda from "./BarraDeAcoesDaVenda";
import { ABA_DO_AVISO, AVISOS_GRAVES, TEXTO_DO_AVISO } from "./textos";

const semErro = () => false;

/**
 * A tela de um pedido de venda (spec 5.10): os avisos no topo, as abas lado a lado (todas montadas, so escondidas, no
 * molde do cadastro de Cliente) e o rodape com a unica acao de estado. Peças so aparece com falta ou Aguardando peças;
 * o lucro (so para quem ve custo) abre pelo olho do cartao Totais.
 */
export default function PedidoDeVenda({ pedido, veCusto, pode, frete = null, abaInicial = null, reclamacaoLoja = null, edicao = null, edicaoNaTela = null, trava = null }) {
  const [vinculando, setVinculando] = useState(false);
  const [quantosAnexos, setQuantosAnexos] = useState((pedido.anexos?.length ?? 0) + (pedido.proposta?.anexos?.length ?? 0));
  const mostrarPecas = pedido.status === "AGUARDANDO_PECAS" || Boolean(pedido.pecas?.falta);
  // O "!" ao lado da aba onde mora cada aviso (pedido do dono em 09/11/2026); a faixa do topo continua dizendo qual e.
  const abasComAviso = new Set((pedido.avisos ?? []).map((chave) => ABA_DO_AVISO[chave]).filter(Boolean));
  const abas = [
    // "Geral", com o desenho da venda nova (pedido do dono em 24/12/2026): cliente, itens, totais, pagamento, frete,
    // dados da NF e observacoes numa aba so. As abas "Itens" (23/12), "Pagamento" e "Envio" sairam; os links antigos
    // `?aba=itens|pagamento|envio` caem aqui (o `envio` rola ate o cartao Frete).
    { id: "geral", rotulo: "Geral" },
    mostrarPecas && { id: "pecas", rotulo: "Peças" },
    { id: "nf", rotulo: "Nota fiscal" },
    { id: "historico", rotulo: "Histórico" },
    // Anexos da venda (24/12/2026, em toda venda) e, na que veio de proposta, os da proposta (30/11/2026).
    { id: "anexos", rotulo: `Anexos (${quantosAnexos})` },
    // A aba "Lucro" saiu em 24/12/2026 (pedido do dono): o lucro abre pelo olho do cartao Totais, na aba Geral.
  ]
    .filter(Boolean)
    .map((item) =>
      abasComAviso.has(item.id)
        ? {
            ...item,
            rotulo: (
              <>
                {item.rotulo}
                <span
                  aria-label="Há aviso nesta aba"
                  className="flex h-3.5 w-3.5 items-center justify-center rounded-full bg-amber-400 text-[9px] leading-none font-bold text-amber-950"
                >
                  !
                </span>
              </>
            ),
          }
        : item,
    );
  // Abre na aba do link (`?aba=nf`), quando ela existe neste pedido; senao, Geral.
  const [aba, setAba] = useState(() => (abas.some((item) => item.id === abaInicial) ? abaInicial : "geral"));
  // Os links de Envios e da conferencia (`?aba=envio`) apontavam para a aba que saiu: levam ao cartao Frete.
  useEffect(() => {
    if (abaInicial === "envio") document.getElementById("frete")?.scrollIntoView({ block: "start" });
  }, [abaInicial]);
  const avisos = pedido.avisos ?? [];

  return (
    <>
      {avisos.length > 0 && (
        <ul className="mb-4 space-y-1.5">
          {avisos.map((chave) => {
            const grave = AVISOS_GRAVES.has(chave);
            return (
              <li
                key={chave}
                className={`flex items-center gap-2 rounded-md border px-3 py-2 text-sm ${grave ? "border-red-200 bg-red-50 text-red-800" : "border-amber-200 bg-amber-50 text-amber-900"}`}
              >
                <span aria-hidden="true" className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${grave ? "bg-red-600 text-white" : "bg-amber-400 text-amber-950"}`}>
                  !
                </span>
                {TEXTO_DO_AVISO[chave] ?? chave}
              </li>
            );
          })}
        </ul>
      )}

      <Card className="p-0">
        <BarraDeAbas abas={abas} aba={aba} aoMudar={setAba} comErro={semErro} />
        <Painel id="geral" aba={aba}>
          <AbaGeral
            pedido={pedido}
            podeVincular={pode.vincularCliente}
            aoVincular={() => setVinculando(true)}
            podeEditar={Boolean(pode.editar)}
            podeEditarFrete={pode.editarCustoDoFrete}
            frete={frete}
            podeCotarFrete={Boolean(pode.cotarFrete)}
            veCusto={Boolean(veCusto)}
            podeAceitar={Boolean(pode.aceitarDivergencia)}
            abrirLucro={abaInicial === "lucro"}
            edicaoNaTela={edicaoNaTela}
            trava={trava}
          />
        </Painel>
        {mostrarPecas && (
          <Painel id="pecas" aba={aba}>
            <AbaPecas pecas={pedido.pecas} />
          </Painel>
        )}
        <Painel id="nf" aba={aba}>
          <AbaNotaFiscal pedido={pedido} podeBaixar={pode.baixarNF} />
        </Painel>
        <Painel id="historico" aba={aba}>
          <AbaHistorico historico={pedido.historico} />
        </Painel>
        <Painel id="anexos" aba={aba}>
          <AbaAnexos pedido={pedido} podeEditar={Boolean(pode.editarVenda)} aoMudar={(lista) => setQuantosAnexos(lista.length + (pedido.proposta?.anexos?.length ?? 0))} />
        </Painel>
      </Card>

      <BarraDeAcoesDaVenda pedido={pedido} podeSeparar={pode.marcarSeparacao} podeConferir={Boolean(pode.conferir)} reclamacaoLoja={reclamacaoLoja} podeReclamar={Boolean(pode.reclamarNaLoja)} podeClonar={Boolean(pode.editarVenda)} edicao={edicao} />

      {vinculando && <JanelaVincularCliente pedido={pedido} aoFechar={() => setVinculando(false)} />}
    </>
  );
}
