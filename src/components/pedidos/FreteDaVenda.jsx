"use client";

import { useState } from "react";

import { pacoteSugeridoAcao } from "@/app/frete/acoes";
import { desfazerNoRiseAcao } from "@/app/pedidos/acoes";
import SecaoDoAnuncio from "@/components/anuncios/ml/SecaoDoAnuncio";
import JanelaDeCotacao from "@/components/frete/JanelaDeCotacao";
import { CartaoFrete } from "@/components/propostas/BlocosDaProposta";
import { BOTAO_DE_ACAO } from "@/components/ui/estilosDeBotao";
import { cotacaoEscolhida, freteDeAgora, freteSemTransporte, motivosDosTipos, NOME_DO_FRETE, nomeDaCotacao } from "@/lib/pedidos/freteCombinado";

import { Dado } from "./AbaGeral";
import { Travado } from "./ExtrasDaVenda";
import { moeda } from "./formato";
import JanelaDoCodigo, { CancelarAlteracao, Pendente } from "./JanelaDoCodigo";
import StatusDoEnvio from "./StatusDoEnvio";
import { useCampoDaVenda } from "./VendaAberta";

const POR_CONTA = { CIF: "CIF (a loja despacha, o cliente paga)", FOB: "FOB (o cliente paga à transportadora)", GRATIS: "Frete grátis", RETIRA: "Cliente retira", A_COMBINAR: "A combinar" };

/** O formulario do cartao na abertura: o frete que a venda tem hoje. */
function formularioDe(pedido, cobrado) {
  const { porConta, transportadora, cotacao } = freteDeAgora(pedido);
  return { fretePorConta: porConta, transportadoraId: "", transportadoraNome: transportadora ?? "", frete: cobrado.toFixed(2).replace(".", ","), cotacaoDoFrete: cotacao };
}

/** O formulario no formato do servidor. */
const dadosDe = ({ fretePorConta, transportadoraNome, cotacaoDoFrete }) =>
  freteSemTransporte(fretePorConta) ? { porConta: fretePorConta, transportadora: null, cotacao: null } : { porConta: fretePorConta, transportadora: transportadoraNome.trim() || null, cotacao: cotacaoDoFrete };

/** A janela "Simular frete" na abertura: a embalagem da conferencia ou, sem ela, a sugestao pelos itens. */
async function simulacaoInicial(pedido) {
  const entrega = pedido.enderecoDeEntrega ?? {};
  const base = {
    cepDestino: entrega.cep ?? "",
    cidadeDestino: entrega.cidade ? `${entrega.cidade}${entrega.uf ? ` (${entrega.uf})` : ""}` : null,
    valorDeclarado: pedido.totalProdutos,
    aviso: entrega.cep ? null : "A venda não tem CEP de entrega: informe o CEP de destino.",
  };
  const embalada = pedido.conferencia?.embalagem;
  if (embalada) return { ...base, caixaId: embalada.id, pesoKg: embalada.pesoKg, comprimentoCm: embalada.comprimentoCm, larguraCm: embalada.larguraCm, alturaCm: embalada.alturaCm };
  const todos = pedido.itens ?? [];
  const itens = todos.filter((item) => item.produtoId).map((item) => ({ produtoId: item.produtoId, quantidade: item.quantidade, valorUnitario: item.precoUnitario }));
  const semCadastro = todos.length - itens.length;
  const sugerido = itens.length ? await pacoteSugeridoAcao(itens).catch(() => null) : null;
  const completo = sugerido?.ok && sugerido.incompletos === 0 && semCadastro === 0;
  return {
    ...base,
    // Faltando peso ou medida de algum item, a caixa e o peso ficam para o operador.
    caixaId: completo ? (sugerido.caixaId ?? undefined) : undefined,
    pesoKg: completo ? sugerido.pesoKg : null,
    incompletos: sugerido?.ok ? sugerido.incompletos + semCadastro : todos.length,
    motivo: sugerido?.ok ? sugerido.motivo : null,
  };
}

/**
 * O cartao Frete da venda que NAO se edita (Mercado Livre, Loja Integrada e a venda do Bling com nota, enviada ou
 * cancelada), no desenho aprovado pelo dono em 24/12/2026: em cima o combinado com o cliente, so texto; abaixo de uma linha,
 * o "Status do envio" com os botoes da etiqueta do canal. Na venda editavel a parte de cima e o `CartaoFrete` do formulario,
 * com o mesmo `StatusDoEnvio` embaixo. O endereco esta no cartao Cliente.
 *
 * Na do Bling com nota ou ja enviada (`opcoes` = { transportadoras, caixas }), o botao "Alterar frete" (27/12/2026) pede o
 * codigo e troca a parte de cima pela editavel, com o valor travado; a mudanca espera o Salvar do topo. Nas demais, "Travado".
 */
export default function FreteDaVenda({ pedido, frete = null, cobrado: valorCobrado = 0, podeCotar = false, podeEditarFrete = false, enviali = null, podeMarcar = false, motivoDaTrava = null, opcoes = null }) {
  const [, mudar] = useCampoDaVenda("frete", null);
  const [janela, setJanela] = useState(false);
  const [edicao, setEdicao] = useState(null); // { codigo, formulario }
  const [simulacao, setSimulacao] = useState(null);

  const envio = pedido.envio ?? {};
  const etiqueta = frete?.envio && frete.envio.status !== "RASCUNHO" ? frete.envio : null;
  const porConta = pedido.freteDoRise?.porConta ?? null;
  const alterado = pedido.freteAlterado ?? null;
  // Mudado depois da nota, vale o tipo escolhido: o "sem envio" do Bling e o de antes.
  const semTransporte = freteSemTransporte(porConta) || (!alterado && pedido.statusDoEnvio === "SEM_ENVIO");
  const cobrado = Number(valorCobrado) || 0;
  // O combinado na venda ou na proposta que a gerou (27/12/2026): preenche o que a etiqueta e o canal ainda nao disseram.
  const combinado = semTransporte ? null : pedido.freteDoRise;
  const cotacao = combinado?.cotacao ?? null;
  // No frete alterado o servico ja vem resolvido; o nome do proprio tipo ("Frete grátis") nao se repete como servico.
  const servico = alterado ? (envio.servico === NOME_DO_FRETE[porConta] ? null : envio.servico) : (envio.servico ?? cotacao?.servicoNome);

  const status = <StatusDoEnvio pedido={pedido} frete={frete} podeCotar={podeCotar} podeEditarFrete={podeEditarFrete} semTransporte={semTransporte} enviali={enviali} podeMarcar={podeMarcar} />;

  if (opcoes && edicao) {
    const { formulario, codigo } = edicao;
    const dados = dadosDe(formulario);
    const mudou = JSON.stringify(dados) !== JSON.stringify(dadosDe(formularioDe(pedido, cobrado)));
    // O cartao muda dois campos no mesmo clique: cada um parte do que o anterior deixou.
    const preencher = (campos) => setEdicao((antes) => ({ ...antes, formulario: { ...antes.formulario, ...campos } }));
    const simular = async (guardada) => setSimulacao(guardada && formulario.cotacaoDoFrete ? { ...formulario.cotacaoDoFrete, incompletos: 0 } : await simulacaoInicial(pedido));
    return (
      <div id="frete" className="min-w-0 scroll-mt-24 lg:scroll-mt-60">
        <Pendente valor={mudou ? { ...dados, codigo } : null} mudar={mudar} />
        <CartaoFrete
          formulario={formulario}
          transportadoras={opcoes.transportadoras}
          editar
          erros={{}}
          aoMudar={(campo, valor) => preencher({ [campo]: valor })}
          aoCotar={podeCotar ? simular : null}
          rotuloDoCotar="Simular frete"
          cotarNoFob
          simulacaoSalva
          comDiluir={false}
          valorTravado="O valor não muda: já está na nota fiscal e nas contas a receber"
          motivosDoTipo={motivosDosTipos(cobrado)}
          ajuda="Vale ao clicar em Salvar, no topo. A simulação escolhida troca a transportadora, nunca o valor. O pedido no Bling e a nota fiscal continuam com o frete de antes."
          tituloDoLivre="Nome digitado: fica só nesta venda, sem entrar no cadastro de transportadoras."
          acao={
            <CancelarAlteracao
              aoCancelar={() => {
                mudar(null);
                setEdicao(null);
              }}
            />
          }
          rodape={status}
        />
        <JanelaDeCotacao
          aberta={Boolean(simulacao)}
          aoFechar={() => setSimulacao(null)}
          titulo="Simular frete"
          caixas={opcoes.caixas}
          inicial={simulacao ?? {}}
          aoEscolher={(escolhido, pacote, cotadoEm) => {
            const nova = cotacaoEscolhida(escolhido, pacote, cotadoEm);
            preencher({ transportadoraId: "", transportadoraNome: nomeDaCotacao(nova), cotacaoDoFrete: nova });
            setSimulacao(null);
          }}
          rotuloDaEscolha="Usar este frete"
        />
      </div>
    );
  }

  return (
    <div id="frete" className="min-w-0 scroll-mt-24 lg:scroll-mt-60">
      <SecaoDoAnuncio
        titulo="Frete"
        acao={
          opcoes ? (
            <button type="button" onClick={() => setJanela(true)} className={BOTAO_DE_ACAO}>
              Alterar frete
            </button>
          ) : (
            <Travado motivo={motivoDaTrava ?? "O frete desta venda é o que o canal informou."} />
          )
        }
      >
        <dl className="grid gap-x-8 gap-y-3 sm:grid-cols-3">
          <Dado rotulo="Frete por conta">{POR_CONTA[porConta] ?? null}</Dado>
          <Dado rotulo="Transportadora">{etiqueta?.transportadoraNome ?? envio.transportadora ?? combinado?.transportadora ?? null}</Dado>
          <Dado rotulo="Serviço">{etiqueta?.servicoNome ?? servico ?? null}</Dado>
          <Dado rotulo="Valor do frete">
            <span className="tabular-nums">{cobrado > 0 ? moeda.format(cobrado) : porConta === "GRATIS" || pedido.origem !== "BLING" ? "Grátis para o cliente" : moeda.format(0)}</span>
            {porConta === "CIF" && cobrado === 0 && pedido.freteNoPreco && <span className="block text-xs text-suave">{`${moeda.format(pedido.freteNoPreco.valor)} já está no preço dos itens (Proposta ${pedido.freteNoPreco.proposta})`}</span>}
          </Dado>
          {cotacao && (
            <Dado rotulo="Simulação">
              <span className="tabular-nums">
                {cotacao.caixaNome ?? "medida digitada"} · {String(cotacao.pesoKg).replace(".", ",")} kg
                {cotacao.prazoDias ? ` · ${cotacao.prazoDias} ${cotacao.prazoDias === 1 ? "dia útil" : "dias úteis"}` : ""}
              </span>
            </Dado>
          )}
        </dl>
        <div className="mt-4 border-t border-borda pt-3.5">{status}</div>
      </SecaoDoAnuncio>
      {opcoes && janela && (
        <JanelaDoCodigo
          titulo="Alterar o frete desta venda?"
          aviso="A mudança fica só no Rise. O pedido no Bling e a nota fiscal continuam com o frete de antes."
          alterado={alterado}
          aoFechar={() => setJanela(false)}
          aoLiberar={(codigo) => {
            setJanela(false);
            setEdicao({ codigo, formulario: formularioDe(pedido, cobrado) });
            return { ok: true };
          }}
          aoDesfazer={async () => {
            const feito = await desfazerNoRiseAcao(pedido.id, { frete: alterado.em }).catch(() => null);
            if (feito?.ok) window.location.reload();
            return feito;
          }}
        />
      )}
    </div>
  );
}
