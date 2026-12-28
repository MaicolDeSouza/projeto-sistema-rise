"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

import { BarraDeAbas, Painel } from "@/components/cadastros/Abas";
import NoTopo from "@/components/ui/AcoesNoTopo";
import Card from "@/components/ui/Card";

import AbaGeral from "./AbaGeral";
import AbaHistorico from "./AbaHistorico";
import AbaLucro from "./AbaLucro";
import AbaPecas from "./AbaPecas";
import AvisoDeVendaSalva from "./AvisoDeVendaSalva";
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
 * outras, do `SalvarDaVendaTravada`; um Salvar so para tudo o que muda na tela (`VendaAberta`, 25/12/2026). Peças so aparece com falta ou Aguardando peças, e Lucro, so para quem ve custo.
 */
export default function PedidoDeVenda({ lidoEm, abaInicial = null, ...tela }) {
  const router = useRouter();
  const [aba, setAba] = useState(abaInicial);
  /**
   * O Salvar FICA na venda (pedido do dono em 28/12/2026: "pode manter na mesma tela do pedido"; ate ali voltava para a
   * lista). A tela guarda muito estado do que foi lido (o formulario, as contas, o que falta salvar), entao ela e remontada
   * (`key`) com a leitura nova, e so quando ela chega (`lidoEm` mudou): ate la o botao segue "Salvando…". A aba e a rolagem
   * ficam, porque moram aqui e no navegador. As outras releituras da pagina nao remontam: perderiam o digitado.
   */
  const [releitura, setReleitura] = useState({ vez: 0, esperando: null });
  if (releitura.esperando !== null && releitura.esperando !== lidoEm) setReleitura({ vez: releitura.vez + 1, esperando: null });
  const lidoAgora = useRef(lidoEm);
  useEffect(() => {
    lidoAgora.current = lidoEm;
  }, [lidoEm]);
  const reler = useCallback(() => {
    setReleitura((antes) => ({ ...antes, esperando: lidoAgora.current }));
    router.refresh();
  }, [router]);
  // Os links de Envios e da conferencia (`?aba=envio`) apontavam para a aba que saiu: levam ao cartao Frete, so ao abrir.
  useEffect(() => {
    if (abaInicial === "envio") document.getElementById("frete")?.scrollIntoView({ block: "start" });
  }, [abaInicial]);

  return (
    <>
      <VendaAberta key={releitura.vez} pedido={tela.pedido} reler={reler}>
        <TelaDaVenda {...tela} abaEscolhida={aba} setAba={setAba} />
      </VendaAberta>
      <AvisoDeVendaSalva naVenda={tela.pedido.numeroDaVenda} aoDesfazer={reler} />
    </>
  );
}

function TelaDaVenda({ pedido, veCusto, pode, frete = null, enviali = null, abaEscolhida, setAba, reclamacaoLoja = null, edicaoNaTela = null, trava = null, hoje = null }) {
  const [vinculando, setVinculando] = useState(false);
  const mostrarPecas = pedido.status === "AGUARDANDO_PECAS" || Boolean(pedido.pecas?.falta);
  // O "!" ao lado da aba onde mora cada aviso (pedido do dono em 09/11/2026); a faixa do topo continua dizendo qual e.
  const abasComAviso = new Set((pedido.avisos ?? []).map((chave) => ABA_DO_AVISO[chave]).filter(Boolean));
  const abas = [
    // "Geral", com o desenho da venda nova (pedido do dono em 24/12/2026): cliente, itens, totais, pagamento, frete,
    // dados da NF e observacoes numa aba so. As abas "Itens" (23/12), "Pagamento" e "Envio" sairam; os links antigos
    // `?aba=itens|pagamento|envio` caem aqui (o `envio` rola ate o cartao Frete).
    { id: "geral", rotulo: "Geral" },
    // Aba propria desde 26/12/2026 (pedido do dono); o `?aba=lucro` e o "!" de divergencia caem nela.
    veCusto && { id: "lucro", rotulo: "Lucro" },
    mostrarPecas && { id: "pecas", rotulo: "Peças" },
    { id: "historico", rotulo: "Histórico" },
    // As abas "Nota fiscal" e "Anexos" sairam em 24/12/2026 (10 tarefas do dono): a nota tem cartao proprio na Geral e
    // os anexos sao uma aba do ultimo cartao dela. Os links antigos `?aba=nf|anexos` caem na Geral.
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
  const aba = abas.some((item) => item.id === abaEscolhida) ? abaEscolhida : "geral";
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
            edicaoNaTela={edicaoNaTela}
            trava={trava}
          />
        </Painel>
        {veCusto && (
          <Painel id="lucro" aba={aba}>
            <AbaLucro pedido={pedido} podeAceitar={Boolean(pode.aceitarDivergencia)} />
          </Painel>
        )}
        {mostrarPecas && (
          <Painel id="pecas" aba={aba}>
            <AbaPecas pecas={pedido.pecas} />
          </Painel>
        )}
        <Painel id="historico" aba={aba}>
          <AbaHistorico historico={pedido.historico} />
        </Painel>
      </Card>

      <BarraDeAcoesDaVenda pedido={pedido} podeSeparar={pode.marcarSeparacao} permiteConferir={Boolean(pode.conferir)} reclamacaoLoja={reclamacaoLoja} podeReclamar={Boolean(pode.reclamarNaLoja)} podeEditar={Boolean(pode.editarVenda)} verPropostas={Boolean(pode.verPropostas)} />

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
