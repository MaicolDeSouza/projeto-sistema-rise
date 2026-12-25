"use client";

import { useEffect, useState } from "react";

import { BarraDeAbas, Painel } from "@/components/cadastros/Abas";
import NoTopo from "@/components/ui/AcoesNoTopo";
import Card from "@/components/ui/Card";

import AbaGeral from "./AbaGeral";
import AbaHistorico from "./AbaHistorico";
import AbaPecas from "./AbaPecas";
import BarraDeAcoesDaVenda from "./BarraDeAcoesDaVenda";
import { VendedorDaVenda } from "./ExtrasDaVenda";
import JanelaVincularCliente from "./JanelaVincularCliente";
import { FaltaReceber } from "./ParcelasDaVenda";
import SalvarDaVendaTravada from "./SalvarDaVendaTravada";
import { ABA_DO_AVISO, AVISOS_GRAVES, TEXTO_DO_AVISO } from "./textos";
import { useVendaAberta, VendaAberta } from "./VendaAberta";

const semErro = () => false;

/**
 * A tela de um pedido de venda (spec 5.10): os avisos no topo e as abas lado a lado (todas montadas, so escondidas, no
 * molde do cadastro de Cliente). Os botoes moram no topo preso: Salvar e Cancelar vem do editor da venda editavel ou, nas
 * outras, do `SalvarDaVendaTravada`; um Salvar so para tudo o que muda na tela (`VendaAberta`, 25/12/2026). Peças so aparece com falta ou Aguardando peças; o lucro (so para quem ve custo) abre
 * pelo olho do cartao Totais.
 */
export default function PedidoDeVenda(tela) {
  return (
    <VendaAberta pedido={tela.pedido}>
      <TelaDaVenda {...tela} />
    </VendaAberta>
  );
}

function TelaDaVenda({ pedido, veCusto, pode, frete = null, enviali = null, abaInicial = null, reclamacaoLoja = null, edicaoNaTela = null, trava = null, hoje = null }) {
  const [vinculando, setVinculando] = useState(false);
  // Com mudanca por salvar, a barra nao deixa marcar a entrega: a venda entregue trava e o digitado se perderia.
  const [editorMudou, setEditorMudou] = useState(false);
  const porSalvar = useVendaAberta().mudou || editorMudou;
  const mostrarPecas = pedido.status === "AGUARDANDO_PECAS" || Boolean(pedido.pecas?.falta);
  // O "!" ao lado da aba onde mora cada aviso (pedido do dono em 09/11/2026); a faixa do topo continua dizendo qual e.
  const abasComAviso = new Set((pedido.avisos ?? []).map((chave) => ABA_DO_AVISO[chave]).filter(Boolean));
  const abas = [
    // "Geral", com o desenho da venda nova (pedido do dono em 24/12/2026): cliente, itens, totais, pagamento, frete,
    // dados da NF e observacoes numa aba so. As abas "Itens" (23/12), "Pagamento" e "Envio" sairam; os links antigos
    // `?aba=itens|pagamento|envio` caem aqui (o `envio` rola ate o cartao Frete).
    { id: "geral", rotulo: "Geral" },
    mostrarPecas && { id: "pecas", rotulo: "Peças" },
    { id: "historico", rotulo: "Histórico" },
    // As abas "Nota fiscal" e "Anexos" sairam em 24/12/2026 (10 tarefas do dono): a nota tem cartao proprio na Geral e
    // os anexos sao uma aba do ultimo cartao dela. Os links antigos `?aba=nf|anexos` caem na Geral.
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
      {!edicaoNaTela && <SalvarDaVendaTravada numeroDaVenda={pedido.numeroDaVenda} podeSalvar={Boolean(pode.editar || pode.editarCustoDoFrete)} />}
      <NoTopo onde="descricao">
        <FaltaReceber hoje={hoje} />
      </NoTopo>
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
            hoje={hoje}
            pedido={pedido}
            podeVincular={pode.vincularCliente}
            aoVincular={() => setVinculando(true)}
            pode={pode}
            frete={frete}
            enviali={enviali}
            veCusto={Boolean(veCusto)}
            podeAceitar={Boolean(pode.aceitarDivergencia)}
            abrirLucro={abaInicial === "lucro"}
            edicaoNaTela={edicaoNaTela}
            aoAlterar={() => setEditorMudou(true)}
            trava={trava}
          />
        </Painel>
        {mostrarPecas && (
          <Painel id="pecas" aba={aba}>
            <AbaPecas pecas={pedido.pecas} />
          </Painel>
        )}
        <Painel id="historico" aba={aba}>
          <AbaHistorico historico={pedido.historico} />
        </Painel>
      </Card>

      <BarraDeAcoesDaVenda pedido={pedido} podeSeparar={pode.marcarSeparacao} reclamacaoLoja={reclamacaoLoja} podeReclamar={Boolean(pode.reclamarNaLoja)} podeEditar={Boolean(pode.editarVenda)} porSalvar={porSalvar} />

      {/* O Vendedor no topo, na linha logo abaixo dos botoes e alinhado com eles (pedido do dono em 25/12/2026). */}
      {(pode.editar || pedido.vendedor) && (
        <NoTopo onde="fim">
          <VendedorDaVenda vendedor={pedido.vendedor} podeEditar={Boolean(pode.editar)} emLinha />
        </NoTopo>
      )}

      {vinculando && <JanelaVincularCliente pedido={pedido} aoFechar={() => setVinculando(false)} />}
    </>
  );
}
