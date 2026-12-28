"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CircleCheck, Copy, ExternalLink, FileDown, Link2, Loader2, Plus, Undo2, X } from "lucide-react";

import { pacoteSugeridoAcao } from "@/app/frete/acoes";
import {
  abrirEdicaoNaVendaAcao,
  clienteDaVendaAcao,
  conferirConfirmacaoAcao,
  conferirEdicaoAcao,
  confirmarVendaAcao,
  excluirRascunhoAcao,
  liberarRascunhoAcao,
  salvarEdicaoNoBlingAcao,
  salvarRascunhoAcao,
} from "@/app/pedidos/rascunhos/acoes";
import JanelaDeCotacao from "@/components/frete/JanelaDeCotacao";
import SecaoDoAnuncio from "@/components/anuncios/ml/SecaoDoAnuncio";
import AbaAnexos from "@/components/pedidos/AbaAnexos";
import AbasDoFimDaVenda from "@/components/pedidos/AbasDoFimDaVenda";
import AnexosDaVenda from "@/components/pedidos/AnexosDaVenda";
import CartaoNotaFiscal from "@/components/pedidos/CartaoNotaFiscal";
import { CampoDoVendedor } from "@/components/pedidos/ExtrasDaVenda";
import StatusDoEnvio from "@/components/pedidos/StatusDoEnvio";
import CartaoDoCliente from "@/components/pedidos/CartaoDoCliente";
import { BOTAO_DO_TOPO, CANCELAR_DO_TOPO, SALVAR_DO_TOPO } from "@/components/pedidos/estilosDoTopo";
import { moeda } from "@/components/pedidos/formato";
import PagoDaParcela from "@/components/pedidos/PagoDaParcela";
import { contasVivas, NomeDaParcela, PagoDaConta, RecebidoEmParte } from "@/components/pedidos/ParcelasDaVenda";
import { acoesDoComprovante, comprovanteDaParcela, useVendaAberta } from "@/components/pedidos/VendaAberta";
import { CartaoFrete } from "@/components/propostas/BlocosDaProposta";
import CartaoPagamento from "@/components/propostas/CartaoPagamento";
import { doTexto, soDecimal } from "@/components/propostas/formato";
import { QuadroDosTotais } from "@/components/propostas/PecasDosTotais";
import NoTopo from "@/components/ui/AcoesNoTopo";
import BolhaDeAjuda from "@/components/ui/BolhaDeAjuda";
import Card from "@/components/ui/Card";
import ConclusaoDoEnvio from "@/components/ui/ConclusaoDoEnvio";
import { irParaALista } from "@/components/ui/ListaLembrada";
import { esquecerVendaSalva, marcarVendaSalva } from "@/lib/pedidos/avisoDeSalvo";
import { FALTA_O_PAGAMENTO, linhasNoTotal, mesmoPagamento, pagamentoDefinido } from "@/lib/pedidos/pagamentoGuardado";
import { totaisDoRascunho, totalDoItem } from "@/lib/pedidos/rascunho/regras";
import { GARANTIAS_DA_PROPOSTA } from "@/lib/propostas/regras";

import ItensDoRascunho, { itemDaTela, itensParaSalvar, precoEmTexto } from "./ItensDoRascunho";
import BuscaDoCliente from "./BuscaDoCliente";
import { JanelaDesfazerEdicao, JanelaSairSemSalvar } from "./JanelasDoRascunho";
import { PEDIDO_DE_SAIDA } from "./SetaDeSair";

const ABAS = [
  // Uma aba so (pedido do dono em 23/12/2026): pagamento e frete ficam na mesma tela do cliente e dos itens.
  { id: "geral", rotulo: "Geral" },
];
const ESPERA_MS = 800;

/** A moldura da tela propria (cartao com a aba). Dentro da venda pronta os cartoes entram soltos na aba Geral dela. */
function Moldura({ naVenda, children }) {
  return naVenda ? <div className="space-y-4">{children}</div> : <Card className="p-0">{children}</Card>;
}
const CAMPO = "w-full rounded-md border border-borda bg-superficie px-2.5 py-2 text-sm outline-none transition-colors focus:border-acento disabled:bg-fundo disabled:text-suave";
const ROTULO = "mb-1 block text-xs font-medium text-suave";
const DEPOIS_DE_CONFIRMAR = "Disponível depois de confirmar a venda";
// Mudar um destes refaz as parcelas: as marcadas como pagas na venda nova deixam de ser as mesmas.
const REFAZEM_AS_PARCELAS = new Set(["condicaoPagamentoId", "parcelas", "entradaTipo", "entradaPercentual", "entradaValor"]);

/** O rascunho lido do servidor como o formulario da tela (numeros digitaveis viram texto com virgula). */
function formularioDo(rascunho) {
  return {
    clienteId: rascunho.clienteId ?? null,
    itens: rascunho.itens.map(itemDaTela),
    // Desconto geral em R$ ou % (24/12/2026): o campo mostra o numero do tipo escolhido.
    descontoGeralTipo: rascunho.descontoGeralTipo === "PERCENTUAL" ? "PERCENTUAL" : "VALOR",
    descontoGeral: rascunho.descontoGeralTipo === "PERCENTUAL" ? String(Number(rascunho.descontoGeralPercentual) || 0).replace(".", ",") : precoEmTexto(rascunho.descontoGeral),
    frete: precoEmTexto(rascunho.frete),
    fretePorConta: rascunho.fretePorConta ?? "A_COMBINAR",
    transportadoraId: "",
    transportadoraNome: rascunho.transportadoraNome ?? "",
    cotacaoDoFrete: rascunho.cotacaoDoFrete ?? null,
    formaPagamento: rascunho.formaPagamento ?? "",
    condicaoNome: rascunho.condicaoNome ?? "",
    parcelas: String(rascunho.parcelas ?? 1),
    entradaTipo: rascunho.entradaTipo === "VALOR" ? "VALOR" : "PERCENTUAL",
    entradaPercentual: Number(rascunho.entradaPercentual) > 0 ? String(rascunho.entradaPercentual).replace(".", ",") : "",
    entradaValor: precoEmTexto(rascunho.entradaValor) === "0,00" ? "" : precoEmTexto(rascunho.entradaValor),
    parcelasManuais: Array.isArray(rascunho.parcelasManuais) ? rascunho.parcelasManuais.map((parcela) => ({ entrada: Boolean(parcela.entrada), vencimento: parcela.vencimento ?? "", valor: precoEmTexto(parcela.valor) })) : null,
    ocCliente: rascunho.ocCliente ?? "",
    observacoesNf: rascunho.observacoesNf ?? "",
    observacoesInternas: rascunho.observacoesInternas ?? "",
    garantia: rascunho.garantia ?? "",
    vendedor: rascunho.vendedor ?? "",
    // Venda nova: as parcelas ja pagas (valem no Confirmar) e a chave "Sem NF". Na venda que existe os dois moram fora daqui.
    parcelasPagas: Array.isArray(rascunho.parcelasPagas) ? rascunho.parcelasPagas : [],
    semNf: Boolean(rascunho.semNf),
  };
}

/** O formulario no formato que o Salvar confere. */
function entradaDo(formulario) {
  const itens = itensParaSalvar(formulario.itens);
  // Em %, o servidor (e os totais) fazem a conta sobre os produtos ja com o desconto dos itens.
  const emPercentual = formulario.descontoGeralTipo === "PERCENTUAL";
  const digitado = doTexto(formulario.descontoGeral) ?? 0;
  return {
    ...formulario,
    itens,
    descontoGeral: emPercentual ? 0 : digitado,
    descontoGeralPercentual: emPercentual ? digitado : 0,
    frete: doTexto(formulario.frete) ?? 0,
    parcelas: Number(formulario.parcelas) || 1,
    entradaPercentual: doTexto(formulario.entradaPercentual) ?? 0,
    entradaValor: doTexto(formulario.entradaValor) ?? 0,
  };
}

/**
 * A venda nova na tela (pedido do dono em 23/12/2026: a venda criada no Rise, ou clonada, e editavel). Nesta tela o
 * operador ve primeiro o cliente e os itens; a acao principal e "Confirmar venda".
 *
 * Sem rascunho (pedido do dono em 24/12/2026: "ou eu comeco uma venda e finalizo ou nao finalizo e nao salva nada"): o que
 * e digitado continua indo ao servidor 0,8 s depois da ultima tecla, porque o Confirmar, o Simular frete, a foto e os
 * anexos leem de la, mas e um registro de TRABALHO, sem "Salvo" na tela: sair sem confirmar (seta, Cancelar) o apaga, e o
 * que ficou para tras com a aba fechada sai sozinho em 24 h (`limparVendasEsquecidas`). So o erro de validacao aparece.
 *
 * `naVenda` ({ pedidoId, assinatura }): a venda do Bling que abre JA EDITAVEL na propria tela dela (pedido do dono em
 * 24/12/2026: "ao abrir a venda quero que ja fique totalmente editavel assim como e no Bling hoje"). O formulario vem do
 * pedido lido ao vivo no Bling, sem registro no banco: nada e gravado enquanto o operador so olha. Na 1a mudanca o
 * registro de trabalho e criado (para a foto, o Simular frete e o Salvar terem de onde ler), nada e mandado a cada tecla,
 * e o "Salvar", sempre a vista no topo, so acende depois de alguma mudanca. Os cartoes entram na aba Geral da venda, sem a
 * moldura e sem os Anexos (que moram na aba Anexos da venda); `extra` sao os cartoes da venda que vem depois deles.
 */
export default function EditorDoRascunho({ rascunho, formas, condicoes, transportadoras = [], caixas = [], naVenda = null, venda = null }) {
  const router = useRouter();
  const bloqueado = !rascunho.aberto;
  // As mudancas que ficam so no Rise (vendedor, e-mails da nota, Sem NF, custo do frete) e as contas; nulo na venda nova.
  const aberta = useVendaAberta();
  // Edicao de uma venda do Bling (entrega 2, 23/12/2026): a mesma tela, com "Salvar no Bling" no lugar do Confirmar.
  const edicao = rascunho.edicao ?? null;
  const noBling = `https://www.bling.com.br/vendas.php#edit/${encodeURIComponent(rascunho.blingPedidoId ?? edicao?.blingId ?? "")}`;
  const [formulario, setFormulario] = useState(() => formularioDo(rascunho));
  const [aba, setAba] = useState("geral");
  const [estado, setEstado] = useState("salvo"); // salvo | pendente | salvando | erro
  const [erro, setErro] = useState(null);
  const [errosDasLinhas, setErrosDasLinhas] = useState({});
  const [janela, setJanela] = useState(null); // sair | desfazer
  // O Salvar e o Confirmar venda gravam direto (25/12/2026): `enviando` gira o botao e trava a tela; `falha` e a recusa.
  const [enviando, setEnviando] = useState(false);
  const [falha, setFalha] = useState(null);
  const [saindo, setSaindo] = useState(false);
  // "Trocar cliente" abre a busca no proprio cartao (como na proposta); o cliente so muda quando outro e escolhido.
  const [trocandoCliente, setTrocandoCliente] = useState(false);
  const [desfeita, setDesfeita] = useState(null);
  const [concluida, setConcluida] = useState(null);
  const [liberando, setLiberando] = useState(false);
  // Na venda que abre ja editavel: o Salvar so acende depois de uma mudanca, e o cliente trocado e lido por acao.
  const [mudou, setMudou] = useState(false);
  const mudouAlgo = mudou || Boolean(aberta?.mudou);
  // Os anexos da venda nova, partilhados pelo clipe das parcelas e pela aba Anexos (na venda que existe, `aberta.anexos`).
  const [anexos, setAnexos] = useState(rascunho.anexos ?? []);
  const [clienteEscolhido, setClienteEscolhido] = useState(null);
  const cliente = clienteEscolhido ?? rascunho.cliente;
  const [numero, setNumero] = useState(rascunho.numero ?? null);
  const numeroAtual = useRef(rascunho.numero ?? null);
  const criando = useRef(null);

  // O formulario mais novo fora do render: o relogio do Salvar le daqui, e nunca um valor preso num fechamento antigo.
  const atual = useRef(formulario);
  const relogio = useRef(null);
  const pendente = useRef(false);
  const emCurso = useRef(null);
  // Algo foi digitado, escolhido ou anexado nesta abertura da tela: e o que decide se a saida pergunta antes.
  const alterado = useRef(false);

  /** O registro de trabalho: o da pagina ou, na venda editada na propria tela, o criado na primeira mudanca. */
  const garantirNumero = useCallback(async () => {
    if (numeroAtual.current) return { ok: true, numero: numeroAtual.current };
    if (!naVenda) return { ok: false, erro: "Venda inválida." };
    if (!criando.current) {
      criando.current = abrirEdicaoNaVendaAcao(naVenda.pedidoId, naVenda.assinatura)
        .catch(() => ({ ok: false, erro: "Não foi possível começar a edição. Tente de novo." }))
        .then((resposta) => {
          if (resposta?.ok) {
            numeroAtual.current = resposta.numero;
            setNumero(resposta.numero);
          } else {
            criando.current = null;
            setErro(resposta?.erro ?? "Não foi possível começar a edição.");
            setEstado("erro");
          }
          return resposta;
        });
    }
    return criando.current;
  }, [naVenda]);

  const salvarAgora = useCallback(async () => {
    clearTimeout(relogio.current);
    // Um Salvar por vez: o segundo espera o primeiro e so entao manda o que mudou depois.
    if (emCurso.current) await emCurso.current;
    if (!pendente.current) return { ok: true, numero: numeroAtual.current };
    const registro = await garantirNumero();
    if (!registro?.ok) return registro;
    pendente.current = false;
    setEstado("salvando");
    const envio = salvarRascunhoAcao(numeroAtual.current, entradaDo(atual.current));
    emCurso.current = envio;
    const resultado = await envio;
    emCurso.current = null;
    if (resultado?.ok) {
      setErro(null);
      setErrosDasLinhas({});
      setEstado(pendente.current ? "pendente" : "salvo");
    } else {
      setErro(resultado?.erro ?? "Não foi possível salvar.");
      setErrosDasLinhas(Object.fromEntries((resultado?.erros ?? []).filter((e) => e.linha !== null).map((e) => [e.linha, e.texto])));
      setEstado("erro");
      // Na venda editada na propria tela nao ha relogio: o proximo Salvar precisa mandar de novo.
      pendente.current = true;
    }
    return { ...resultado, numero: numeroAtual.current };
  }, [garantirNumero]);

  const mudar = useCallback(
    (campos) => {
      atual.current = { ...atual.current, ...campos };
      setFormulario(atual.current);
      alterado.current = true;
      pendente.current = true;
      setEstado("pendente");
      clearTimeout(relogio.current);
      if (naVenda) {
        // Nada vai ao servidor a cada tecla: so o registro de trabalho nasce agora (e avisa cedo se a venda mudou no Bling).
        setMudou(true);
        // Como no `mudarCampo` da VendaAberta: com algo digitado, o Desfazer do Salvar anterior o perderia.
        esquecerVendaSalva();
        garantirNumero();
        return;
      }
      relogio.current = setTimeout(salvarAgora, ESPERA_MS);
    },
    [salvarAgora, naVenda, garantirNumero],
  );

  // Sair da tela (ou fechar a aba) com algo por gravar: grava na hora, sem esperar o relogio.
  useEffect(() => {
    const aoSair = () => {
      if (pendente.current && !naVenda) salvarAgora();
    };
    window.addEventListener("pagehide", aoSair);
    return () => {
      window.removeEventListener("pagehide", aoSair);
      aoSair();
    };
  }, [salvarAgora, naVenda]);

  /**
   * Sair sem confirmar (seta do cabecalho e o Cancelar da barra): o registro de trabalho e apagado e nada fica guardado.
   * O rascunho antigo (de antes de 24/12/2026, `temporario` falso) so sai com o ok do dono: aqui a tela apenas fecha.
   */
  const sair = useCallback(async () => {
    setSaindo(true);
    clearTimeout(relogio.current);
    pendente.current = false;
    if (emCurso.current) await emCurso.current;
    if (criando.current) await criando.current;
    if (!bloqueado && rascunho.temporario && numeroAtual.current) await excluirRascunhoAcao(numeroAtual.current).catch(() => null);
    if (edicao && !naVenda) return router.push(`/pedidos/${edicao.pedidoId}?aba=geral`);
    irParaALista(router, "/pedidos");
  }, [bloqueado, edicao, naVenda, rascunho.temporario, router]);

  const pedirSaida = useCallback(() => {
    if (bloqueado || (!alterado.current && !aberta?.mudou)) sair();
    else setJanela("sair");
  }, [bloqueado, sair, aberta?.mudou]);

  useEffect(() => {
    window.addEventListener(PEDIDO_DE_SAIDA, pedirSaida);
    return () => window.removeEventListener(PEDIDO_DE_SAIDA, pedirSaida);
  }, [pedirSaida]);

  /**
   * Simular frete (pedido do dono em 23/12/2026): a janela abre com o que o Rise sabe (CEP de entrega do cliente, caixa
   * e peso sugeridos pelos itens com cadastro, valor dos produtos), tudo editavel; o que falta fica em branco, com o
   * aviso do cotador. "ver simulação" reabre com os numeros da simulacao guardada. Escolher um servico preenche o frete
   * e a transportadora e guarda a simulacao no rascunho.
   */
  const [simulacao, setSimulacao] = useState(null);
  async function abrirSimulacao(guardada) {
    const salva = guardada ? atual.current.cotacaoDoFrete : null;
    if (salva) return setSimulacao({ ...salva, incompletos: 0 });
    const endereco = cliente?.enderecos?.find((e) => e.tipo === "ENTREGA") ?? cliente?.enderecos?.find((e) => e.tipo === "GERAL") ?? null;
    const linhas = itensParaSalvar(atual.current.itens);
    const itens = linhas.filter((item) => item.produtoId).map((item) => ({ produtoId: item.produtoId, quantidade: item.quantidade, valorUnitario: item.quantidade ? totalDoItem(item) / item.quantidade : 0 }));
    const semCadastro = linhas.length - itens.length;
    const sugerido = itens.length ? await pacoteSugeridoAcao(itens).catch(() => null) : null;
    const completo = sugerido?.ok && sugerido.incompletos === 0 && semCadastro === 0;
    setSimulacao({
      cepDestino: endereco?.cep ?? "",
      cidadeDestino: endereco?.cidade ? `${endereco.cidade}${endereco.uf ? ` (${endereco.uf})` : ""}` : null,
      // Faltando peso ou medida de algum item, a caixa e o peso NAO sao preenchidos: o operador informa.
      caixaId: completo ? (sugerido.caixaId ?? undefined) : undefined,
      pesoKg: completo ? sugerido.pesoKg : null,
      valorDeclarado: sugerido?.ok && sugerido.valorDeclarado && semCadastro === 0 ? sugerido.valorDeclarado : totaisDoRascunho(entradaDo(atual.current)).produtos,
      incompletos: sugerido?.ok ? sugerido.incompletos + semCadastro : linhas.length,
      motivo: sugerido?.ok ? sugerido.motivo : null,
      aviso: endereco?.cep ? null : cliente ? "O cliente não tem CEP no cadastro: informe o CEP de destino." : "Venda sem cliente: informe o CEP de destino.",
    });
  }
  function usarFrete(servico, pacote, cotadoEm) {
    mudar({
      frete: precoEmTexto(servico.valorACobrar),
      transportadoraId: "",
      transportadoraNome: `${servico.transportadora} ${servico.servicoNome}`,
      cotacaoDoFrete: {
        cotadoEm,
        provedor: "MELHOR_ENVIO",
        servicoId: servico.servicoId,
        servicoNome: servico.servicoNome,
        transportadora: servico.transportadora,
        prazoDias: servico.prazoDias,
        preco: servico.preco,
        valorCobrado: servico.valorACobrar,
        cepDestino: pacote.cepDestino,
        caixaId: pacote.caixaId,
        caixaNome: pacote.caixaNome,
        pesoKg: pacote.pesoKg,
        comprimentoCm: pacote.comprimentoCm,
        larguraCm: pacote.larguraCm,
        alturaCm: pacote.alturaCm,
        valorDeclarado: pacote.valorDeclarado,
      },
    });
    setSimulacao(null);
  }

  // Escreve uma linha nas observacoes da nota (OC ou proposta). Apagado quando a linha ja esta la, com o motivo.
  function botaoDeIncluir(linha, vazio = "") {
    const ja = Boolean(linha) && formulario.observacoesNf.split("\n").some((escrita) => escrita.trim() === linha);
    const cabe = Boolean(linha) && formulario.observacoesNf.length + linha.length + 1 <= 2000;
    const motivo = bloqueado ? "Só para leitura" : !linha ? vazio : ja ? "Já está nas observações da nota" : !cabe ? "As observações da nota estão cheias" : "Escreve esta linha nas observações da nota fiscal";
    return (
      <button
        type="button"
        disabled={bloqueado || !linha || ja || !cabe}
        title={motivo}
        onClick={() => mudar({ observacoesNf: `${formulario.observacoesNf.trimEnd()}${formulario.observacoesNf.trim() ? "\n" : ""}${linha}` })}
        className="inline-flex shrink-0 items-center gap-1 rounded-md border border-acento px-2.5 text-sm font-medium whitespace-nowrap text-acento hover:bg-acento hover:text-white disabled:cursor-not-allowed disabled:border-borda disabled:text-suave disabled:hover:bg-transparent disabled:hover:text-suave"
      >
        <Plus size={14} /> Incluir nas observações
      </button>
    );
  }

  async function escolherCliente(cliente) {
    setTrocandoCliente(false);
    mudar({ clienteId: cliente.id });
    if (naVenda) {
      // Sem reler a pagina (ela releria o pedido no Bling e o digitado se perderia): o cartao le o cliente por acao.
      const lido = await clienteDaVendaAcao(cliente.id).catch(() => null);
      return setClienteEscolhido(lido?.ok ? lido.cliente : { id: cliente.id, nome: cliente.nome ?? "Cliente escolhido", nivel: cliente.nivel ?? null, enderecos: [] });
    }
    // O cartao le o cliente do servidor (com endereco e contatos): grava e rele a pagina.
    const resultado = await salvarAgora();
    if (resultado?.ok) router.refresh();
  }

  async function liberar() {
    setLiberando(true);
    const resultado = await liberarRascunhoAcao(numeroAtual.current);
    setLiberando(false);
    if (resultado?.ok) router.refresh();
    else setErro(resultado?.erro ?? "Não foi possível liberar.");
  }

  /**
   * "Salvar" (venda do Bling) e "Confirmar venda" (venda nova) SEM janela (pedido do dono em 25/12/2026: "ao clicar
   * salvar, pode salvar no bling direto sem me mostrar, caso fique pensando mostrar uma animacao ... e depois retorne
   * para tela de venda direto"; depois, "opcao 2": o Confirmar tambem). Os mesmos passos da janela que saiu: grava o
   * digitado, confere (o que impede vira o aviso vermelho e nada vai ao Bling) e envia. Deu certo, o Salvar
   * FICA na venda, relida (pedido do dono em 28/12/2026: "pode manter na mesma tela do pedido"; de 25 a 28/12 voltava para a
   * lista). O Confirmar, e o Salvar da pergunta "Salvar as mudanças?" (`eSair`), voltam para a LISTA como ela estava. Um
   * Salvar so (25/12/2026): primeiro o que fica so no Rise, depois o pedido no Bling, e o Bling nem e chamado quando nada do
   * formulario mudou. "Venda N salva. Desfazer" ou "Venda N criada" e do `AvisoDeVendaSalva`.
   */
  async function gravar(eSair) {
    if (enviando) return;
    const terminar = () => (aberta && !eSair ? aberta.reler() : irParaALista(router, "/pedidos"));
    setEnviando(true);
    setFalha(null);
    setJanela(null);
    let noRise = null;
    const recusar = (texto) => {
      setEnviando(false);
      setFalha(noRise ? `${texto} O que fica só no Rise já foi salvo.` : texto);
      window.scrollTo({ top: 0, behavior: "smooth" });
    };
    const numeroDaVenda = venda?.pedido?.numeroDaVenda ?? edicao?.venda ?? null;
    try {
      if (aberta) {
        const feito = await aberta.salvar();
        if (!feito.ok) return recusar(feito.erro);
        if (feito.anterior) noRise = { pedidoId: aberta.pedidoId, anterior: feito.anterior };
        if (!mudou) {
          marcarVendaSalva({ tipo: "salva", venda: numeroDaVenda, edicao: null, rise: noRise });
          return terminar();
        }
      }
      const salvo = await salvarAgora();
      if (salvo?.ok === false) return recusar(salvo.erro ?? "Não foi possível salvar.");
      const numeroCerto = salvo?.numero ?? numeroAtual.current;
      const conferencia = await (edicao ? conferirEdicaoAcao : conferirConfirmacaoAcao)(numeroCerto);
      if (!conferencia?.ok) return recusar(conferencia?.erro ?? "Não foi possível conferir a venda.");
      if (conferencia.impedimentos?.length) return recusar(conferencia.impedimentos.join(" "));
      const resultado = await (edicao ? salvarEdicaoNoBlingAcao : confirmarVendaAcao)(numeroCerto);
      if (!resultado?.ok) return recusar(resultado?.erro ?? (edicao ? "Não foi possível salvar no Bling." : "Não foi possível confirmar a venda."));
      alterado.current = false;
      if (edicao) {
        marcarVendaSalva({ tipo: "salva", venda: numeroDaVenda, edicao: numeroCerto, rise: noRise });
        return terminar();
      }
      if (resultado.pedidoId) {
        marcarVendaSalva({ tipo: "criada", venda: resultado.venda ?? null, edicao: null, naoRecebidas: resultado.parcelasNaoRecebidas?.length ?? 0 });
        return irParaALista(router, "/pedidos");
      }
      // Raro: o pedido nasceu no Bling mas a venda ainda nao foi lida. So ai sobra um aviso, para nao parecer que falhou.
      setEnviando(false);
      setConcluida(resultado);
    } catch {
      recusar("Sem resposta do servidor. Confira a venda antes de tentar de novo.");
    }
  }

  const totais = totaisDoRascunho(entradaDo(formulario));
  const semResposta = bloqueado && !rascunho.blingPedidoId;
  const entrada = entradaDo(formulario);
  const faltaPagamento = totais.total > 0 && !pagamentoDefinido(entrada) ? FALTA_O_PAGAMENTO : null;
  // O pagamento nao foi mexido (a forma nao conta): valem as parcelas que o pedido tem no Bling, no total de agora.
  const doBling = rascunho.pagamentoAtual ?? null;
  // As linhas do Personalizado sao texto com virgula na tela ("38,91"): sem virar numero, pareceriam sempre mexidas.
  const naTela = { ...entrada, formaPagamento: doBling?.campos.formaPagamento, parcelasManuais: entrada.parcelasManuais?.map((linha) => ({ ...linha, valor: doTexto(linha.valor) ?? 0 })) ?? null };
  const recebidas = contasVivas(aberta?.contas).filter((conta) => conta.falta < conta.valor).map((conta) => conta.parcela);
  const linhasAtuais = doBling?.linhas?.length && mesmoPagamento(naTela, doBling.campos) ? linhasNoTotal(doBling.linhas, totais.total, recebidas) : null;
  const contaDa = (parcela) => contasVivas(aberta?.contas).find((conta) => conta.parcela === parcela) ?? null;
  const mudarAnexos = (lista) => {
    alterado.current = true;
    setAnexos(lista);
  };
  const comprovante = () => acoesDoComprovante({ rascunho: numero }, mudarAnexos);
  const parcelasDaVenda = {
    linhas: linhasAtuais,
    nome: (linha, parcela) => <NomeDaParcela rotulo={linha.rotulo} conta={contaDa(parcela)} podeAbrir={Boolean(venda?.pode?.abrirConta)} />,
    embaixo: (_linha, parcela) => <RecebidoEmParte conta={contaDa(parcela)} />,
    pago: (linha, parcela, quantas) =>
      venda ? (
        <PagoDaConta linha={linha} parcela={parcela} quantas={quantas} pode={venda.pode ?? {}} />
      ) : (
        <PagoDaParcela
          rotulo={linha.rotulo}
          ligado={formulario.parcelasPagas.includes(parcela)}
          motivo={bloqueado ? "Só para leitura" : null}
          dica={formulario.parcelasPagas.includes(parcela) ? "Paga: a conta já nasce recebida ao confirmar a venda" : "Marcar como paga: vale ao confirmar a venda"}
          aoMudar={async (pago) => {
            const outras = atual.current.parcelasPagas.filter((n) => n !== parcela);
            mudar({ parcelasPagas: pago ? [...outras, parcela] : outras });
            return { ok: true };
          }}
          anexo={comprovanteDaParcela(anexos, parcela)}
          motivoDoClipe={bloqueado ? "Só para leitura" : null}
          aoAnexar={(arquivo, antigo) => comprovante().anexar(parcela, arquivo, antigo)}
          aoExcluir={(anexo) => comprovante().excluir(anexo)}
        />
      ),
  };
  const mudarPagamento = (campoDoPagamento, valor) => {
    const antes = atual.current.parcelasManuais;
    // So trocar a data de uma parcela (a condicao vira Personalizado com as mesmas linhas) mantem as marcadas.
    const outras = campoDoPagamento === "parcelasManuais" ? !valor || (antes && antes.length !== valor.length) : REFAZEM_AS_PARCELAS.has(campoDoPagamento) && !antes;
    mudar({ [campoDoPagamento === "condicaoPagamentoId" ? "condicaoNome" : campoDoPagamento]: valor, ...(outras && !venda ? { parcelasPagas: [] } : {}) });
  };
  const campo = (nome) => ({ value: formulario[nome], disabled: bloqueado, onChange: (evento) => mudar({ [nome]: evento.target.value }) });

  return (
    <>
      {/* Enquanto grava, a tela fica travada (nada de clique no meio do envio ao Bling). */}
      {enviando && <div className="fixed inset-0 z-40 cursor-wait bg-superficie/40" aria-hidden="true" />}
      {falha && (
        <div role="alert" className="mb-3 flex items-start justify-between gap-3 rounded-md border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-800">
          <span>
            <strong className="font-semibold">{edicao ? "Não foi salvo." : "A venda não foi confirmada."}</strong> {falha}
          </span>
          <button type="button" onClick={() => setFalha(null)} aria-label="Fechar o aviso" className="-mr-1 shrink-0 rounded p-1 transition-colors hover:bg-red-100">
            <X size={15} aria-hidden="true" />
          </button>
        </div>
      )}
      {edicao && rascunho.blingPedidoId && (
        <div className={`mb-3 flex flex-wrap items-center justify-between gap-3 rounded-md border px-4 py-2.5 text-sm ${edicao.desfeitoEm ? "border-borda bg-fundo text-texto" : "border-emerald-200 bg-emerald-50 text-emerald-900"}`}>
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {edicao.desfeitoEm ? <Undo2 size={16} aria-hidden="true" /> : <CircleCheck size={16} aria-hidden="true" />}
            {edicao.desfeitoEm ? "Esta alteração foi desfeita: a venda voltou ao que era antes dela." : "Esta alteração foi salva no Bling."}
            <a href={`/pedidos/${edicao.pedidoId}?aba=geral`} className="font-semibold underline">
              Abrir a venda
            </a>
            <a href={noBling} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold underline">
              <ExternalLink size={13} aria-hidden="true" /> Abrir no Bling
            </a>
          </span>
          {!edicao.desfeitoEm && (
            <button type="button" onClick={() => setJanela("desfazer")} className="inline-flex items-center gap-1.5 rounded-md border border-emerald-300 bg-white px-3 py-1.5 text-xs font-semibold transition-colors hover:bg-emerald-100">
              <Undo2 size={13} aria-hidden="true" /> Desfazer alteração
            </button>
          )}
        </div>
      )}
      {!edicao && rascunho.blingPedidoId && (
        <p className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-900">
          <CircleCheck size={16} aria-hidden="true" /> Esta venda já foi confirmada e não muda mais por aqui.
          {rascunho.pedidoId && (
            <a href={`/pedidos/${rascunho.pedidoId}?aba=geral`} className="font-semibold underline">
              Abrir a venda
            </a>
          )}
          <a href={`https://www.bling.com.br/vendas.php#edit/${encodeURIComponent(rascunho.blingPedidoId)}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold underline">
            <ExternalLink size={13} aria-hidden="true" /> Abrir no Bling
          </a>
        </p>
      )}
      {semResposta && (
        <div role="alert" className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-md border border-amber-300 bg-amber-50 px-4 py-2.5 text-sm text-amber-900">
          {edicao ? (
            <span>
              O Salvar ficou sem resposta do Bling. Confira{" "}
              <a href={noBling} target="_blank" rel="noreferrer" className="font-semibold underline">
                a venda no Bling
              </a>{" "}
              para ver se a alteração entrou antes de tentar de novo.
            </span>
          ) : (
            <span>
              O Confirmar ficou sem resposta do Bling. Confira em{" "}
              <a href="https://www.bling.com.br/vendas.php" target="_blank" rel="noreferrer" className="font-semibold underline">
                Vendas do Bling
              </a>{" "}
              se o pedido foi criado antes de tentar de novo.
            </span>
          )}
          <button
            type="button"
            onClick={liberar}
            disabled={liberando}
            title={edicao ? "Só depois de conferir no Bling que a alteração NÃO entrou: a edição volta a ser editável" : "Só depois de conferir no Bling que o pedido NÃO foi criado: a venda volta a ser editável"}
            className="rounded-md border border-amber-400 bg-white px-3 py-1.5 text-xs font-semibold transition-colors hover:bg-amber-100 disabled:opacity-50"
          >
            {liberando ? "Liberando…" : edicao ? "Não entrou: liberar edição" : "Não foi criado: liberar a venda"}
          </button>
        </div>
      )}

      <Moldura naVenda={Boolean(naVenda)}>
        <div role="tablist" aria-label="Seções da venda" hidden={Boolean(naVenda)} className="flex gap-1 border-b border-borda px-3">
          {ABAS.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={aba === item.id}
              onClick={() => setAba(item.id)}
              className={`-mb-px border-b-2 px-3 py-2.5 text-sm font-medium transition-colors ${aba === item.id ? "border-acento text-acento" : "border-transparent text-suave hover:text-texto"}`}
            >
              {item.rotulo}
            </button>
          ))}
        </div>

        <div role={naVenda ? undefined : "tabpanel"} hidden={aba !== "geral"} className={naVenda ? "space-y-4" : "space-y-4 p-4"}>
          {/* Os `data-tour` desta tela sao os alvos do passo a passo da nova venda (`src/lib/tour/novaVenda.js`). */}
          <div data-tour="cliente">
          {!bloqueado && (!cliente || trocandoCliente) ? (
            <BuscaDoCliente aoEscolher={escolherCliente} aoCancelar={cliente ? () => setTrocandoCliente(false) : null} />
          ) : (
            <CartaoDoCliente
              pedido={{ cliente, enderecoDeEntrega: null, nomeDoComprador: "Cliente não escolhido" }}
              podeVincular={false}
              aoVincular={null}
              aoTrocar={bloqueado ? null : () => setTrocandoCliente(true)}
              semCliente="Venda sem cliente."
            />
          )}
          </div>
          <div data-tour="itens">
          <ItensDoRascunho numero={numero} itens={formulario.itens} aoMudar={(itens) => mudar({ itens })} bloqueado={bloqueado} erros={errosDasLinhas} />
          </div>
          {/* Totais (pedidos do dono em 23 e 24/12/2026): o desconto geral numa linha discreta, em R$ ou %, e a faixa com
              Subtotal (preco cheio), Desconto (itens + geral) e Frete, sempre a vista; o total em destaque a direita. */}
          <div data-tour="totais">
          <SecaoDoAnuncio titulo="Totais" ajuda="Subtotal: os produtos pelo preço cheio. Desconto: o dos itens mais o geral (o geral em % vale depois dos descontos dos itens e nunca sobre o frete). O frete soma no total só no CIF.">
            <div className="grid items-start gap-4 sm:grid-cols-[minmax(0,1fr)_auto]">
              <QuadroDosTotais
                idDoCampo="desconto-geral-da-venda"
                tipo={formulario.descontoGeralTipo}
                valor={formulario.descontoGeral}
                editar={!bloqueado}
                aoMudarTipo={(tipo) => mudar({ descontoGeralTipo: tipo, descontoGeral: "" })}
                aoMudarValor={(texto) => mudar({ descontoGeral: texto })}
                linhas={[
                  ["Subtotal", moeda.format(totais.bruto)],
                  ["Desconto", `− ${moeda.format(totais.descontoTotal)}`],
                  ["Frete", moeda.format(totais.frete)],
                ]}
              />
              <div className="flex min-w-48 flex-col justify-center self-stretch rounded-lg border border-emerald-200 bg-emerald-50 px-5 py-4 sm:text-right">
                <p className="text-xs font-medium text-emerald-700">Total da venda</p>
                <p className="text-2xl font-semibold tabular-nums text-emerald-800">{moeda.format(totais.total)}</p>
              </div>
            </div>
          </SecaoDoAnuncio>
          </div>
        </div>

        <div hidden={aba !== "geral"} className={naVenda ? "grid items-start gap-4 lg:grid-cols-2" : "grid gap-4 px-4 pb-4 lg:grid-cols-2"}>
          <div data-tour="pagamento" className="min-w-0">
          <CartaoPagamento
            formulario={{ ...formulario, condicaoPagamentoId: formulario.condicaoNome }}
            condicoes={[...new Set([...condicoes, formulario.condicaoNome].filter(Boolean))].map((nome) => ({ id: nome, nome }))}
            formas={formas}
            total={totais.total}
            editar={!bloqueado}
            aoMudar={mudarPagamento}
            comTextoLivre={false}
            comResumo={false}
            semCondicao="Escolha a condição"
            semForma="Não informada"
            daVenda={parcelasDaVenda}
            ajuda={`Cada parcela abaixo vira uma conta a receber e vai para o pedido no Bling. Escolher outra condição refaz os vencimentos a partir de hoje; mudar uma data mantém as outras. ${
              venda ? "O Pago e o clipe do comprovante gravam na hora; o resto vai no Salvar." : "O Pago vale ao confirmar a venda. Pagou outro dia? Ponha a data na parcela antes de marcar."
            }`}
          />
          </div>

          {/* Um cartao Frete so (desenho aprovado pelo dono em 24/12/2026): em cima o combinado com o cliente; abaixo de
              uma linha, o Status do envio com os botoes da etiqueta. O `id` recebe os links antigos `?aba=envio`. */}
          <div id="frete" data-tour="frete" className="min-w-0 scroll-mt-24 lg:scroll-mt-60">
          <CartaoFrete
            rodape={
              <StatusDoEnvio
                pedido={venda?.pedido ?? null}
                frete={venda?.frete ?? null}
                podeCotar={Boolean(venda?.pode?.cotarFrete)}
                podeEditarFrete={Boolean(venda?.pode?.editarCustoDoFrete)}
                semTransporte={!["CIF", "FOB", "GRATIS"].includes(formulario.fretePorConta) || Boolean(venda?.pedido?.soServico)}
                podeMarcar={Boolean(venda?.pode?.editarVenda)}
                porSalvar={mudouAlgo}
              />
            }
            formulario={formulario}
            transportadoras={transportadoras}
            editar={!bloqueado}
            erros={{}}
            aoMudar={(campoDoFrete, valor) => mudar({ [campoDoFrete]: valor })}
            aoCotar={abrirSimulacao}
            rotuloDoCotar="Simular frete"
            cotarNoFob
            simulacaoSalva
            comDiluir={false}
            aviso={venda?.pedido?.freteNoPreco ? `${moeda.format(venda.pedido.freteNoPreco.valor)} já está no preço dos itens (Proposta ${venda.pedido.freteNoPreco.proposta})` : null}
            ajuda={
              edicao
                ? "O valor do frete soma no total só no CIF. A transportadora trocada aqui vai ao pedido no Bling no Salvar; sem transporte (cliente retira, a combinar) a do Bling é mantida."
                : "O valor do frete soma no total só no CIF. Simular frete abre com o CEP, a caixa e o peso que o Rise conhece; a simulação escolhida fica guardada."
            }
            tituloDoLivre="Nome digitado: fica só nesta venda, sem entrar no cadastro de transportadoras."
          />
          </div>

          {/* Nota fiscal em cartao proprio (desenho aprovado pelo dono em 24/12/2026): em cima o que vai na nota (a OC e a
              proposta de origem escrevem a sua linha nas observacoes dela) e os e-mails; embaixo o Status da nota. */}
          <CartaoNotaFiscal
            pedido={venda?.pedido ?? null}
            pode={venda?.pode ?? {}}
            semNfDaVendaNova={venda || edicao ? null : { ligado: formulario.semNf, bloqueado, aoMudar: (semNf) => mudar({ semNf }) }}
            campos={
              <div data-tour="nf" className="grid gap-3">
                <div>
                  <label htmlFor="oc-do-cliente" className={ROTULO}>
                    OC do cliente
                  </label>
                  <div className="flex gap-1.5">
                    <input id="oc-do-cliente" {...campo("ocCliente")} maxLength={60} className={CAMPO} />
                    {botaoDeIncluir(formulario.ocCliente.trim() ? `Pedido de compra (OC): ${formulario.ocCliente.trim()}` : null, "Digite a OC do cliente")}
                  </div>
                </div>
                {rascunho.propostaDeOrigem ? (
                  <div>
                    <span className={ROTULO}>Proposta de origem</span>
                    <div className="flex gap-1.5">
                      <span className={`${CAMPO} bg-fundo tabular-nums`}>
                        {rascunho.verPropostas ? (
                          <a href={`/propostas/${rascunho.propostaDeOrigem}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-acento hover:underline">
                            Proposta {rascunho.propostaDeOrigem} <ExternalLink size={13} />
                          </a>
                        ) : (
                          `Proposta ${rascunho.propostaDeOrigem}`
                        )}
                      </span>
                      {botaoDeIncluir(`Venda a partir da proposta: ${rascunho.propostaDeOrigem}`)}
                    </div>
                  </div>
                ) : null}
                <label>
                  <span className={ROTULO}>Observações da nota fiscal</span>
                  <textarea rows={3} maxLength={2000} {...campo("observacoesNf")} className={CAMPO} />
                </label>
              </div>
            }
          />

          {/* O ultimo cartao (pedido do dono em 24/12/2026): abas Observacoes internas, Anexos e Garantia. Os anexos da
              venda nova ficam com o registro de trabalho e passam a venda no Confirmar; saindo sem confirmar, somem. */}
          <AbasDoFimDaVenda
            quantosAnexos={venda ? (aberta?.anexos.length ?? 0) + (venda.pedido.proposta?.anexos?.length ?? 0) : anexos.length}
            observacoes={
              venda ? (
                // So a caixa do pedido (pedido do dono em 24/12/2026: o "Recado para quem separa" nao existe mais).
                <>
                  <label htmlFor="observacoes-internas-da-venda" className={ROTULO}>
                    Observações internas <span className="font-normal">· ficam no pedido no Bling, só para a loja; vão no Salvar</span>
                  </label>
                  <textarea id="observacoes-internas-da-venda" rows={3} maxLength={2000} {...campo("observacoesInternas")} className={CAMPO} />
                </>
              ) : (
                <>
                  <label htmlFor="observacoes-internas-da-venda" className={ROTULO}>
                    Observações internas <span className="font-normal">· não saem na nota; ficam no pedido, só para a loja</span>
                  </label>
                  <textarea id="observacoes-internas-da-venda" data-tour="internas" rows={3} maxLength={2000} {...campo("observacoesInternas")} className={CAMPO} />
                </>
              )
            }
            anexos={
              venda ? (
                <AbaAnexos pedido={venda.pedido} podeEditar={Boolean(venda.pode?.editarVenda)} />
              ) : (
                <AnexosDaVenda dono={{ rascunho: numero }} anexos={anexos} podeEditar={!bloqueado || Boolean(rascunho.pedidoId)} aoMudar={mudarAnexos} />
              )
            }
            garantia={
              <div className="max-w-sm">
                <label htmlFor="garantia-da-venda" className={ROTULO}>
                  Garantia <span className="font-normal">· sai no PDF e no link da venda</span>
                </label>
                <input id="garantia-da-venda" list="garantias-da-venda" {...campo("garantia")} maxLength={120} placeholder="Escolha ou digite a garantia" className={CAMPO} />
                <datalist id="garantias-da-venda">
                  {GARANTIAS_DA_PROPOSTA.map((garantia) => (
                    <option key={garantia} value={garantia} />
                  ))}
                </datalist>
              </div>
            }
          />
        </div>
      </Moldura>

      {/* O topo preso (pedido do dono em 25/12/2026: "deve sempre ter botao de salvar e cancelar", os dois numa linha so
          deles e os demais botoes embaixo). Na venda que ja existe os demais botoes sao os da `BarraDeAcoesDaVenda`; na
          venda nova ficam apagados, porque so existem depois de confirmar. */}
      {/* O Vendedor no topo, na linha logo abaixo dos botoes (pedido do dono em 25/12/2026). Na venda que ja existe quem o desenha e a
          propria venda (vai no mesmo Salvar); aqui, na venda nova, ele vai com o Confirmar. */}
      {!venda && (
        <NoTopo onde="fim">
          <CampoDoVendedor emLinha valor={formulario.vendedor} desabilitado={bloqueado} aoMudar={(vendedor) => mudar({ vendedor: vendedor.slice(0, 120) })} />
        </NoTopo>
      )}
      <NoTopo onde="principal">
        {!bloqueado && (
          <button
            type="button"
            data-tour="confirmar"
            onClick={() => gravar(false)}
            disabled={saindo || enviando || (Boolean(naVenda) && !mudouAlgo) || Boolean(faltaPagamento)}
            aria-busy={enviando}
            title={naVenda && !mudouAlgo ? "Nada mudou nesta tela" : (faltaPagamento ?? (naVenda ? "Salva tudo o que mudou nesta venda" : undefined))}
            className={SALVAR_DO_TOPO}
          >
            {enviando && <Loader2 size={16} aria-hidden="true" className="animate-spin" />}
            {enviando ? (edicao ? "Salvando…" : "Confirmando…") : edicao ? "Salvar" : "Confirmar venda"}
          </button>
        )}
        <button type="button" data-tour="cancelar" onClick={pedirSaida} disabled={saindo || enviando} className={CANCELAR_DO_TOPO}>
          {bloqueado ? "Voltar" : "Cancelar"}
        </button>
        {estado === "erro" && (
          <span role="alert" className="max-w-xl text-sm text-red-600">
            {erro}
          </span>
        )}
      </NoTopo>
      {!naVenda && (
        <NoTopo>
          <button type="button" disabled title={DEPOIS_DE_CONFIRMAR} className={BOTAO_DO_TOPO}>
            <FileDown size={15} aria-hidden="true" /> Gerar PDF
          </button>
          <button type="button" disabled title={DEPOIS_DE_CONFIRMAR} className={BOTAO_DO_TOPO}>
            <Link2 size={15} aria-hidden="true" /> Link público
          </button>
          {rascunho.blingPedidoId || edicao ? (
            <a href={noBling} target="_blank" rel="noreferrer" className={BOTAO_DO_TOPO}>
              <ExternalLink size={15} aria-hidden="true" /> Abrir no Bling
            </a>
          ) : (
            <button type="button" disabled title={DEPOIS_DE_CONFIRMAR} className={BOTAO_DO_TOPO}>
              <ExternalLink size={15} aria-hidden="true" /> Abrir no Bling
            </button>
          )}
          <button type="button" disabled title={DEPOIS_DE_CONFIRMAR} className={BOTAO_DO_TOPO}>
            <Copy size={15} aria-hidden="true" /> Clonar venda
          </button>
        </NoTopo>
      )}

      <JanelaDeCotacao
        aberta={Boolean(simulacao)}
        aoFechar={() => setSimulacao(null)}
        titulo="Simular frete"
        caixas={caixas}
        inicial={simulacao ?? {}}
        aoEscolher={usarFrete}
        rotuloDaEscolha="Usar este frete"
      />
      {janela === "sair" && (
        <JanelaSairSemSalvar
          edicao={Boolean(edicao)}
          saindo={saindo}
          motivoDeNaoSalvar={faltaPagamento}
          aoSalvar={() => gravar(true)}
          aoContinuar={() => setJanela(null)}
          aoSair={sair}
        />
      )}
      {janela === "desfazer" && edicao && (
        <JanelaDesfazerEdicao
          numero={numero}
          venda={edicao.venda}
          totalAntes={edicao.totalAntes}
          aoFechar={() => setJanela(null)}
          aoDesfazer={(resultado) => {
            setJanela(null);
            setDesfeita(resultado);
          }}
        />
      )}
      {desfeita && <ConclusaoDoEnvio titulo="Alteração desfeita" mensagem="O pedido voltou no Bling ao que era antes desta alteração." aoFechar={() => router.push(`/pedidos/${desfeita.pedidoId}?aba=geral`)} />}
      {/* So quando o pedido nasceu no Bling e a venda ainda nao foi lida pelo Rise (sem tela para onde ir). */}
      {concluida && !edicao && (
        <ConclusaoDoEnvio
          titulo="Venda criada"
          mensagem="O pedido de venda foi criado no Bling."
          linhas={[`Total: ${moeda.format(totais.total)}`, `${formulario.itens.length} ${formulario.itens.length === 1 ? "item" : "itens"}`]}
          aviso="A venda ainda não apareceu em Vendas; ela entra sozinha em até 5 minutos."
          aoFechar={() => router.push("/pedidos")}
        />
      )}
    </>
  );
}
