"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Check, CheckCheck, FileDown, Loader2, MoreVertical, RotateCcw, Send, Ship, Undo2 } from "lucide-react";

import { adicionarItemAcao, desfazerCasamentoAliExpressAcao, mudarStatusAcao, reabrirPedidoAcao, salvarPedidoAcao } from "@/app/compras/acoes";
import { iniciarEstudoDoPedidoAcao } from "@/app/compras/importacao/acoes";
import SecaoDoAnuncio from "@/components/anuncios/ml/SecaoDoAnuncio";
import { marcarTelaIniciada } from "@/components/mercados/NavegacaoDoTopo";
import { faltaLancar } from "@/lib/compras/regras";
import { ehDaJT } from "@/lib/compras/rastreioJT/regras";
import { lerListaDaTela, pedirVoltaNaRolagem } from "@/lib/ultimaListaDaTela";
import { AvisosAliExpress, ResumoAliExpress } from "./AliExpressDoPedido";
import BlocoItens from "./BlocoItens";
import ComoFoiPaga from "./ComoFoiPaga";
import ComprovantesDePagamento from "./ComprovantesDePagamento";
import NotasFiscais from "./NotasFiscais";
import RastreioDaJT from "./RastreioDaJT";
import { BlocoFrete, BlocoObservacoes, BlocoPagamento, BlocoProposta, BlocoTotais } from "./BlocosDoPedido";
import { comLinhas, entradaDoFormulario, formularioDoPedido, pagamentoDoFormulario, porQueNaoSalva, previaDoPagamento, totaisDoFormulario } from "./formato";
import ParcelasDoPedido from "./ParcelasDoPedido";
import Pergunta from "./Pergunta";
import SeloDoStatus from "./SeloDoStatus";
import TrilhaDoStatus from "./TrilhaDoStatus";

/**
 * O editor do pedido de compra. Linha-guia: o operador ve primeiro os ITENS e o TOTAL; a acao principal muda com a
 * situacao (rascunho: marcar como enviado; enviado ou parcial: finalizar). Os cartoes seguem a ordem do pedido do
 * Bling: fornecedor, itens, totais, pagamento, frete, proposta, observacoes.
 *
 * `extras` deixa as tarefas seguintes acrescentarem a coluna de chegada (lancar estoque), o arquivo da proposta e o
 * link do PDF sem reescrever este componente.
 */
export default function EditorPedido({ pedidoInicial, transportadoras, cartoes = [], contasBancarias = [], podeEditar, podeCasar = false, podeIniciarEstudo = false, extras = {} }) {
  const router = useRouter();
  // A lista de pedidos como estava (100 por pagina, busca, pagina): ver src/lib/ultimaListaDaTela.js.
  const irParaALista = () => {
    marcarTelaIniciada();
    // A lista retoma tambem a altura em que estava (10/11/2026): sem o `scroll: false` o Next a rolaria para o topo.
    pedirVoltaNaRolagem("/compras/pedidos");
    router.push(lerListaDaTela("/compras/pedidos"), { scroll: false });
  };
  const [pedido, setPedido] = useState(pedidoInicial);
  const [base, setBase] = useState(() => formularioDoPedido(pedidoInicial));
  const [formulario, setFormulario] = useState(base);
  const [erros, setErros] = useState({});
  const [erroGeral, setErroGeral] = useState(null);
  const [buscando, setBuscando] = useState(false);
  const [pergunta, setPergunta] = useState(null);
  // Para onde ir depois do "Sair sem salvar": o link da conta clicado, ou a lista (nulo).
  const [destino, setDestino] = useState(null);
  const [pagamentoSalvo, setPagamentoSalvo] = useState(false);
  const [menu, setMenu] = useState(false);
  const [iniciandoEstudo, setIniciandoEstudo] = useState(false);
  const [ocupado, iniciar] = useTransition();

  const veCusto = !pedido.semPrecos;
  const fechado = ["FINALIZADO", "CANCELADO"].includes(pedido.status) || !podeEditar;
  const rascunho = pedido.status === "RASCUNHO" && !fechado;
  const aCaminho = ["ENVIADO", "PARCIAL"].includes(pedido.status) && !fechado;
  const alterado = useMemo(() => JSON.stringify(formulario) !== JSON.stringify(base), [formulario, base]);
  const totais = useMemo(() => totaisDoFormulario(formulario), [formulario]);
  const cancelado = pedido.status === "CANCELADO";
  // O pagamento do pedido a fornecedor muda ate no finalizado, com o Salvar do proprio bloco; o da compra de site, nao.
  const doFornecedor = !formulario.doSite;
  const soPagamento = pedido.status === "FINALIZADO" && podeEditar && doFornecedor;
  const editarPagamento = !fechado || soPagamento;
  // Sem ver o custo o total aqui e zero: a conta seria falsa, e quem diz se fecha e o servidor.
  const previa = useMemo(() => (veCusto && doFornecedor ? previaDoPagamento(formulario, pedido.enviadoEm) : null), [formulario, veCusto, doFornecedor, pedido.enviadoEm]);
  const motivoDoSalvar = veCusto && editarPagamento ? porQueNaoSalva(formulario, base, { rascunho }) : null;
  // O envio confere sempre, mesmo a diferenca que o rascunho deixou gravar.
  const motivoDoEnvio = rascunho ? (motivoDoSalvar ?? (previa ? previa.erro : pedido.erroDasParcelas) ?? null) : null;
  const porQueNaoMudaParcela = editarPagamento && !veCusto ? "Só quem vê o preço de compra muda as parcelas" : null;

  // Fechar a aba com alteracao nao salva: o navegador pergunta.
  useEffect(() => {
    if (!alterado) return undefined;
    const avisar = (evento) => evento.preventDefault();
    window.addEventListener("beforeunload", avisar);
    return () => window.removeEventListener("beforeunload", avisar);
  }, [alterado]);

  function aplicar(novo) {
    setPedido(novo);
    const formularioNovo = formularioDoPedido(novo);
    setBase(formularioNovo);
    setFormulario(formularioNovo);
  }

  const mudar = (campo, valor) => {
    setPagamentoSalvo(false);
    setFormulario((antes) => ({ ...antes, [campo]: valor }));
  };
  const mudarParcelas = (linhas) => {
    setPagamentoSalvo(false);
    setFormulario((antes) => comLinhas(antes, linhas, base));
    // O erro do servidor e pela posicao da linha: com uma a mais ou a menos ele marcaria a linha errada.
    setErros((antes) => Object.fromEntries(Object.entries(antes).filter(([campo]) => !campo.startsWith("parcelasDoPagamento"))));
  };
  const mudarItem = (indice, campo, valor) =>
    setFormulario((antes) => ({ ...antes, itens: antes.itens.map((item, posicao) => (posicao === indice ? { ...item, [campo]: valor } : item)) }));
  const removerItem = (indice) => setFormulario((antes) => ({ ...antes, itens: antes.itens.filter((_, posicao) => posicao !== indice) }));

  async function adicionarItem(achado) {
    const resposta = await adicionarItemAcao(pedido.id, achado.produtoId);
    if (!resposta?.ok || !resposta.item) {
      setErroGeral(resposta?.erro ?? "Não foi possível adicionar o item.");
      return;
    }
    // O item ja esta gravado: entra na base e no formulario, sem desfazer o que foi digitado nas outras linhas.
    const [itemNoFormulario] = formularioDoPedido({ ...pedido, itens: [resposta.item] }).itens;
    setBase((antes) => ({ ...antes, itens: [...antes.itens, itemNoFormulario] }));
    setFormulario((antes) => ({ ...antes, itens: [...antes.itens, itemNoFormulario] }));
    setPedido((antes) => ({ ...antes, itens: [...antes.itens, resposta.item] }));
    setBuscando(false);
    setErroGeral(null);
  }

  /** Grava; devolve o pedido salvo ou null (com os erros na tela). */
  async function salvar() {
    setErroGeral(motivoDoSalvar);
    if (motivoDoSalvar) return null;
    const resposta = await salvarPedidoAcao(pedido.id, soPagamento ? pagamentoDoFormulario(formulario) : entradaDoFormulario(formulario));
    if (!resposta?.ok) {
      setErros(resposta?.erros ?? {});
      setErroGeral(resposta?.erros ? "Confira os campos marcados em vermelho." : resposta?.erro ?? "Não foi possível salvar.");
      return null;
    }
    setErros({});
    aplicar(resposta.pedido);
    return resposta.pedido;
  }

  // "Iniciar estudo de importação": copia o pedido para um estudo novo e abre o estudo; o pedido não muda.
  const iniciarEstudo = () => {
    setMenu(false);
    setIniciandoEstudo(true);
    iniciar(async () => {
      // O estudo copia o pedido GRAVADO e a tela sai dela: grava antes (como o mudarStatus) para nao perder a edicao.
      if (alterado && !(await salvar())) {
        setIniciandoEstudo(false);
        return;
      }
      const resposta = await iniciarEstudoDoPedidoAcao(pedido.id);
      if (!resposta?.ok) {
        setIniciandoEstudo(false);
        setErroGeral(resposta?.erro ?? "Não foi possível iniciar o estudo.");
        return;
      }
      router.push(`/compras/importacao/${resposta.id}`);
    });
  };

  const mudarStatus = (para) =>
    iniciar(async () => {
      if (alterado && !(await salvar())) {
        setPergunta(null);
        return;
      }
      const resposta = await mudarStatusAcao(pedido.id, para);
      setPergunta(null);
      if (!resposta?.ok) {
        setErroGeral(resposta?.erro ?? "Não foi possível mudar a situação.");
        return;
      }
      aplicar(resposta.pedido);
      router.refresh();
    });

  // "Reabrir pedido" (pedido do dono em 02/12/2026): o Finalizado volta a Entrega parcial (com estoque lancado) ou a Enviado.
  const reabrir = () =>
    iniciar(async () => {
      if (alterado && !(await salvar())) {
        setPergunta(null);
        return;
      }
      const resposta = await reabrirPedidoAcao(pedido.id);
      setPergunta(null);
      if (!resposta?.ok) {
        setErroGeral(resposta?.erro ?? "Não foi possível reabrir o pedido.");
        return;
      }
      aplicar(resposta.pedido);
      router.refresh();
    });

  const pendentes = pedido.itens.filter((item) => faltaLancar(item) > 0);
  const casavel = podeCasar && podeEditar && !["FINALIZADO", "CANCELADO"].includes(pedido.status);
  // O rastreio da J&T (23/11/2026) pelo codigo SALVO: o digitado e ainda nao salvo nao e consultado.
  const jtSalvo =
    !pedido.aliexpress &&
    pedido.status !== "RASCUNHO" &&
    (Boolean(pedido.rastreioJT) || ehDaJT({ rastreio: pedido.rastreio, transportadora: pedido.transportadora?.nome ?? pedido.transportadoraNome }));

  // "Trocar produto" do pedido do AliExpress: o item volta a ser linha sem produto (so sem estoque lancado).
  const trocarProduto = (item) =>
    iniciar(async () => {
      const linhaId = pedido.aliexpress?.linhaPorItem?.[item.id];
      if (!linhaId) return;
      const resposta = await desfazerCasamentoAliExpressAcao(linhaId);
      if (!resposta?.ok) return setErroGeral(resposta?.erro ?? "Não foi possível trocar o produto.");
      if (resposta.pedido) aplicar(resposta.pedido);
      router.refresh();
    });

  const perguntas = {
    sair: (
      <Pergunta titulo="Sair sem salvar?" confirmar="Sair sem salvar" recuar="Continuar editando" destrutiva aoRecuar={() => setPergunta(null)} aoConfirmar={() => (destino ? router.push(destino) : irParaALista())}>
        As alterações deste pedido ainda não foram salvas e serão perdidas.
      </Pergunta>
    ),
    enviar: (
      <Pergunta titulo={`Marcar ${pedido.codigo} como enviado?`} confirmar={alterado ? "Salvar e marcar como enviado" : "Marcar como enviado"} ocupado={ocupado} aoRecuar={() => setPergunta(null)} aoConfirmar={() => mudarStatus("ENVIADO")}>
        Depois de enviado, quantidades e preços não mudam mais, e as quantidades passam a contar como estoque a caminho.
      </Pergunta>
    ),
    finalizar: (
      <Pergunta titulo={`Finalizar ${pedido.codigo}?`} confirmar="Finalizar pedido" ocupado={ocupado} aoRecuar={() => setPergunta(null)} aoConfirmar={() => mudarStatus("FINALIZADO")}>
        {pendentes.length === 0 ? (
          "Todos os itens já foram lançados no estoque."
        ) : (
          <>
            Estes itens não chegaram por inteiro e deixam de contar como estoque a caminho:
            <ul className="mt-2 list-disc space-y-0.5 pl-5 text-texto">
              {pendentes.map((item) => (
                <li key={item.id}>
                  <span className="font-mono text-xs">{item.sku}</span> · faltam {faltaLancar(item)} de {item.quantidade}
                </li>
              ))}
            </ul>
          </>
        )}
      </Pergunta>
    ),
    rascunho: (
      <Pergunta titulo={`Voltar ${pedido.codigo} para rascunho?`} confirmar={alterado ? "Salvar e voltar para rascunho" : "Voltar para rascunho"} ocupado={ocupado} aoRecuar={() => setPergunta(null)} aoConfirmar={() => mudarStatus("RASCUNHO")}>
        Quantidades e preços voltam a ser editáveis e o pedido deixa de contar como estoque a caminho. Depois de corrigir, marque como enviado de novo e mande o PDF novo ao fornecedor.
      </Pergunta>
    ),
    reabrir: (
      <Pergunta titulo={`Reabrir ${pedido.codigo}?`} confirmar={alterado ? "Salvar e reabrir" : "Reabrir pedido"} ocupado={ocupado} aoRecuar={() => setPergunta(null)} aoConfirmar={reabrir}>
        {pedido.itens.some((item) => (Number(item.quantidadeLancada) || 0) > 0)
          ? "O pedido volta a Entrega parcial. Depois use Desfazer na coluna Chegada para tirar do estoque o que foi lançado por engano."
          : "O pedido volta a Enviado e os itens voltam a contar como estoque a caminho."}
      </Pergunta>
    ),
    cancelar: (
      <Pergunta titulo={`Cancelar ${pedido.codigo}?`} confirmar="Cancelar pedido" recuar="Voltar" destrutiva ocupado={ocupado} aoRecuar={() => setPergunta(null)} aoConfirmar={() => mudarStatus("CANCELADO")}>
        O pedido de {pedido.fornecedor.nome} fica cancelado e as quantidades deixam de contar como estoque a caminho.
      </Pergunta>
    ),
  };

  const podeCancelar = !fechado && ["RASCUNHO", "ENVIADO"].includes(pedido.status);
  // "Voltar para rascunho" (pedido do dono em 11/11/2026): enviado, sem estoque lancado e fora do AliExpress; o servidor confere igual.
  const lancou = pedido.itens.some((item) => (Number(item.quantidadeLancada) || 0) > 0);
  const podeVoltarARascunho = !fechado && pedido.status === "ENVIADO" && !pedido.aliexpress;
  const perguntarSaida = (para) => {
    setDestino(para);
    setPergunta("sair");
  };
  const voltarALista = () => (alterado ? perguntarSaida(null) : irParaALista());
  const abrirConta = (evento, href) => {
    if (!alterado) return;
    evento.preventDefault();
    perguntarSaida(href);
  };
  const salvarOPagamento = () =>
    iniciar(async () => {
      if (await salvar()) setPagamentoSalvo(true);
    });
  // O Salvar volta a lista de pedidos (pedido do dono em 08/11/2026: "ao clicar em salvar deve voltar a tela principal");
  // com erro, fica na tela com os campos marcados.
  const salvarAqui = () =>
    iniciar(async () => {
      if (await salvar()) irParaALista();
    });

  // A acao da situacao mora no fim da linha da trilha (pedido do dono em 26/10/2026): o proximo passo ao lado do caminho.
  const acaoDaSituacao = rascunho ? (
    <button
      type="button"
      onClick={() => setPergunta("enviar")}
      disabled={ocupado || formulario.itens.length === 0 || Boolean(motivoDoEnvio)}
      title={formulario.itens.length === 0 ? "Pedido sem itens" : (motivoDoEnvio ?? undefined)}
      className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-acento px-3.5 py-1.5 text-sm font-semibold text-acento transition-[background-color,transform] duration-150 hover:bg-acento/5 active:scale-[0.97] disabled:opacity-50"
    >
      <Send size={15} /> Marcar como enviado
    </button>
  ) : aCaminho ? (
    <button
      type="button"
      onClick={() => setPergunta("finalizar")}
      disabled={ocupado}
      className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-acento px-3.5 py-1.5 text-sm font-semibold text-acento transition-[background-color,transform] duration-150 hover:bg-acento/5 active:scale-[0.97] disabled:opacity-50"
    >
      <CheckCheck size={15} /> Finalizar pedido
    </button>
  ) : pedido.status === "FINALIZADO" && podeEditar ? (
    <button
      type="button"
      onClick={() => setPergunta("reabrir")}
      disabled={ocupado}
      className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-borda px-3.5 py-1.5 text-sm font-semibold text-texto transition-[background-color,transform] duration-150 hover:bg-fundo active:scale-[0.97] disabled:opacity-50"
    >
      <RotateCcw size={15} /> Reabrir pedido
    </button>
  ) : null;

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            onClick={voltarALista}
            aria-label="Voltar aos pedidos"
            title="Voltar aos pedidos"
            className="rounded-md p-1.5 text-suave hover:bg-superficie hover:text-texto"
          >
            <ArrowLeft size={20} />
          </button>
          {/* O cartao "Fornecedor" saiu (07/11/2026, o nome ja esta aqui): o nome leva ao cadastro dele. */}
          <h1 className="truncate text-2xl font-semibold text-balance">
            <span className="font-mono">{pedido.codigo}</span> ·{" "}
            <Link href={`/cadastros/fornecedores/${pedido.fornecedor.id}`} target="_blank" rel="noopener noreferrer" className="hover:text-acento hover:underline" title="Abrir o cadastro do fornecedor">
              {pedido.fornecedor.nome}
            </Link>
          </h1>
          <SeloDoStatus status={pedido.status} />
        </div>
        {/* A linha do tempo no topo e os botoes no cartao de baixo (pedido do dono em 07/11/2026: "inverter"). */}
        <TrilhaDoStatus
          compacta
          status={pedido.status}
          enviadoEm={pedido.enviadoEm}
          finalizadoEm={pedido.finalizadoEm}
          canceladoEm={pedido.canceladoEm}
          rotuloEnviado={pedido.aliexpress ? `Comprado no ${pedido.aliexpress.canal ?? "AliExpress"}` : undefined}
        />
      </div>

      {/* Ordem pedida pelo dono em 07/11/2026: Salvar a esquerda, depois Cancelar, PDF e Link; a acao da situacao no fim. */}
      <div className="mb-5 flex flex-wrap items-center gap-2 rounded-lg border border-borda bg-superficie px-4 py-2.5">
          {!fechado && (
            <button
              type="button"
              onClick={salvarAqui}
              disabled={ocupado || Boolean(motivoDoSalvar)}
              title={motivoDoSalvar ?? undefined}
              className="inline-flex items-center gap-1.5 rounded bg-acento px-4 py-2 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50"
            >
              {ocupado && <Loader2 size={14} className="animate-spin" />}
              Salvar
            </button>
          )}
          <button type="button" onClick={voltarALista} className="rounded border border-borda px-4 py-2 text-sm hover:bg-fundo">
            {fechado ? "Voltar" : "Cancelar"}
          </button>
          <span className="mx-2 text-sm">
            {extras.linkDoPdf ? (
              extras.linkDoPdf({ pedido, alterado, salvar })
            ) : (
              <span className="inline-flex cursor-not-allowed items-center gap-1.5 text-suave">
                <FileDown size={16} /> Baixar PDF
              </span>
            )}
          </span>
          {(podeCancelar || podeIniciarEstudo) && (
          <div className="relative">
            <button type="button" onClick={() => setMenu((aberto) => !aberto)} aria-label="Mais ações" aria-expanded={menu} className="rounded-md p-2 text-suave hover:bg-superficie hover:text-texto">
              {iniciandoEstudo ? <Loader2 size={18} className="animate-spin" /> : <MoreVertical size={18} />}
            </button>
            {iniciandoEstudo && <span className="ml-1 text-sm text-suave">Iniciando estudo…</span>}
            {menu && (
              <div className="absolute right-0 z-20 mt-1 w-56 rounded-md border border-borda bg-superficie py-1 shadow-lg" onMouseLeave={() => setMenu(false)}>
                {podeVoltarARascunho && (
                  <button
                    type="button"
                    disabled={lancou}
                    title={lancou ? "Já há estoque lançado neste pedido" : "Para corrigir quantidades ou preços"}
                    onClick={() => {
                      setMenu(false);
                      setPergunta("rascunho");
                    }}
                    className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-fundo disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Undo2 size={15} /> Voltar para rascunho
                  </button>
                )}
                {podeIniciarEstudo && (
                  <button
                    type="button"
                    disabled={ocupado}
                    onClick={iniciarEstudo}
                    className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-fundo disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Ship size={15} /> Iniciar estudo de importação
                  </button>
                )}
                {podeCancelar && (
                  <button
                    type="button"
                    onClick={() => {
                      setMenu(false);
                      setPergunta("cancelar");
                    }}
                    className="block w-full px-3 py-2 text-left text-sm text-rose-600 hover:bg-rose-50"
                  >
                    Cancelar pedido
                  </button>
                )}
              </div>
            )}
          </div>
          )}
          {motivoDoSalvar ? (
            <span className="min-w-0 flex-1 basis-48 text-sm font-medium leading-tight text-pretty text-rose-600">{motivoDoSalvar}</span>
          ) : (
            alterado && <span className="text-sm font-medium text-amber-700">Alterações não salvas</span>
          )}
          {acaoDaSituacao && <div className="ml-auto">{acaoDaSituacao}</div>}
      </div>

      {pedido.aliexpress && <AvisosAliExpress avisos={pedido.avisos} aliexpress={pedido.aliexpress} podeCasar={casavel} aoAtualizar={aplicar} />}

      {erroGeral && <p className="mb-4 rounded-md border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-700" role="alert">{erroGeral}</p>}

      <div className="space-y-6">
        {/* O cartao Fornecedor saiu (07/11/2026); no pedido do AliExpress o resumo dele continua num cartao proprio. */}
        {pedido.aliexpress && (
          <SecaoDoAnuncio titulo={pedido.aliexpress.canal ?? "AliExpress"}>
            <ResumoAliExpress aliexpress={pedido.aliexpress} />
          </SecaoDoAnuncio>
        )}

        <BlocoItens
          pedidoId={pedido.id}
          fornecedor={pedido.fornecedor.nome}
          itens={formulario.itens}
          editar={rascunho}
          editarPrazo={rascunho || aCaminho}
          veCusto={veCusto}
          erros={erros}
          aoMudar={mudarItem}
          aoRemover={removerItem}
          aoAdicionar={adicionarItem}
          buscando={buscando}
          setBuscando={setBuscando}
          // Chegada so existe depois de enviado: no rascunho a coluna vazia so roubava espaco dos campos.
          aliexpress={pedido.aliexpress}
          podeCasar={casavel}
          aoAtualizar={aplicar}
          aoTrocarProduto={trocarProduto}
          colunaDeChegada={extras.colunaDeChegada && pedido.status !== "RASCUNHO" ? (item) => extras.colunaDeChegada(item, { pedido, aplicar, alterado }) : null}
          chegadaDeTodos={extras.chegadaDeTodos && pedido.status !== "RASCUNHO" ? extras.chegadaDeTodos({ pedido, aplicar, alterado }) : null}
        />

        {veCusto && <BlocoTotais formulario={formulario} totais={totais} editar={rascunho} erros={erros} aoMudar={mudar} />}

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* O pagamento inteiro (forma, parcelas e entrada) costuma se definir depois do envio. */}
          <BlocoPagamento
            formulario={formulario}
            editar={editarPagamento}
            erros={erros}
            aoMudar={mudar}
            totais={veCusto ? totais : null}
            editarEntrada={editarPagamento}
            // O servidor recusa o Pix desta pessoa quando ha parcelas. Vale a forma SALVA: no pedido que ja e Pix ela
            // pode clicar em Boleto e voltar atras.
            porQueNaoPix={porQueNaoMudaParcela && formulario.parcelasDoPagamento.length > 0 && base.formaPagamento !== "PIX" ? porQueNaoMudaParcela : null}
            tabelaDeParcelas={
              doFornecedor && (
                <ParcelasDoPedido
                  linhas={formulario.parcelasDoPagamento}
                  gravadas={base.parcelasDoPagamento.length}
                  previa={cancelado && !previa?.ok ? null : previa}
                  totalDasParcelas={totais.faltaPagar}
                  erroGravado={pedido.erroDasParcelas}
                  enviadoEm={pedido.enviadoEm}
                  contas={pedido.contas}
                  cartoes={formulario.formaPagamento === "CARTAO" ? cartoes : null}
                  editar={editarPagamento}
                  porQueNaoMuda={porQueNaoMudaParcela}
                  erros={erros}
                  aoMudar={mudarParcelas}
                  aoAbrirConta={abrirConta}
                />
              )
            }
          >
            {pedido.comoFoiPaga && (
              <ComoFoiPaga
                pedidoId={pedido.id}
                atual={pedido.comoFoiPaga}
                contas={pedido.contas}
                cartoes={cartoes}
                contasBancarias={contasBancarias}
                editar={podeEditar}
                // So o que esta escolha muda: o que foi digitado e nao salvo no resto do pedido fica.
                aoMudar={(novo) => setPedido((antes) => ({ ...antes, comoFoiPaga: novo.comoFoiPaga, contas: novo.contas }))}
              />
            )}
            {soPagamento && (
              <div className="mt-2 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={salvarOPagamento}
                  disabled={ocupado || !alterado || Boolean(motivoDoSalvar)}
                  title={motivoDoSalvar ?? (alterado ? undefined : "Nada mudou no pagamento")}
                  className="inline-flex items-center gap-1.5 rounded bg-acento px-4 py-2 text-sm font-medium text-white transition-[opacity,transform] duration-150 hover:opacity-90 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {ocupado && <Loader2 size={14} className="animate-spin" />}
                  Salvar pagamento
                </button>
                {pagamentoSalvo && !alterado && (
                  <span role="status" className="inline-flex items-center gap-1 text-sm font-medium text-emerald-700">
                    <Check size={15} /> Pagamento salvo
                  </span>
                )}
              </div>
            )}
            <ComprovantesDePagamento pedidoId={pedido.id} inicial={pedido.comprovantes ?? []} podeEditar={podeEditar} />
          </BlocoPagamento>
          {/* Nota fiscal num bloco proprio ao lado de Pagamento (11/11/2026, Opcao 1 do dono). */}
          <NotasFiscais pedidoId={pedido.id} inicial={pedido.notasFiscais ?? []} podeEditar={podeEditar} />
          <BlocoFrete formulario={formulario} transportadoras={transportadoras} editar={!fechado} aoMudar={mudar} aliexpress={pedido.aliexpress}>
            {jtSalvo && (
              <RastreioDaJT
                key={pedido.rastreio}
                pedidoId={pedido.id}
                inicial={pedido.rastreioJT}
                podeAtualizar={podeEditar && formulario.rastreio === (pedido.rastreio ?? "")}
                motivoSemBotao={podeEditar ? "Salve o pedido com o código novo antes de consultar." : "Sem permissão para editar pedidos de compra."}
              />
            )}
          </BlocoFrete>
          <BlocoProposta formulario={formulario} editar={!fechado} aoMudar={mudar}>
            {extras.arquivoDaProposta?.({ pedido, editar: !fechado, formulario, mudar })}
          </BlocoProposta>
          <BlocoObservacoes formulario={formulario} editar={!fechado} aoMudar={mudar} />
        </div>
      </div>

      {pergunta && perguntas[pergunta]}
      {extras.janelas?.({ pedido, aplicar })}
    </div>
  );
}
