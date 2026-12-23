"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, CircleCheck, ExternalLink, Trash2, Undo2 } from "lucide-react";

import { liberarRascunhoAcao, salvarRascunhoAcao } from "@/app/pedidos/rascunhos/acoes";
import CartaoDoCliente from "@/components/pedidos/CartaoDoCliente";
import { moeda } from "@/components/pedidos/formato";
import CartaoPagamento from "@/components/propostas/CartaoPagamento";
import { doTexto, soDecimal } from "@/components/propostas/formato";
import BolhaDeAjuda from "@/components/ui/BolhaDeAjuda";
import Card from "@/components/ui/Card";
import ConclusaoDoEnvio from "@/components/ui/ConclusaoDoEnvio";
import { pagamentoFoiEscolhido } from "@/lib/pedidos/rascunho/edicao";
import { totaisDoRascunho } from "@/lib/pedidos/rascunho/regras";
import { ROTULO_DO_FRETE } from "@/lib/propostas/regras";

import ItensDoRascunho, { itemDaTela, itensParaSalvar, precoEmTexto } from "./ItensDoRascunho";
import BuscaDoCliente from "./BuscaDoCliente";
import { JanelaConfirmarVenda, JanelaDesfazerEdicao, JanelaExcluirRascunho } from "./JanelasDoRascunho";

const ABAS = [
  // Uma aba so (pedido do dono em 23/12/2026): pagamento e frete ficam na mesma tela do cliente e dos itens.
  { id: "geral", rotulo: "Geral" },
];
const ESPERA_MS = 800;
const CAMPO = "w-full rounded-md border border-borda bg-superficie px-2.5 py-2 text-sm outline-none transition-colors focus:border-acento disabled:bg-fundo disabled:text-suave";
const ROTULO = "mb-1 block text-xs font-medium text-suave";

/** O rascunho lido do servidor como o formulario da tela (numeros digitaveis viram texto com virgula). */
function formularioDo(rascunho) {
  return {
    clienteId: rascunho.clienteId ?? null,
    itens: rascunho.itens.map(itemDaTela),
    descontoGeral: precoEmTexto(rascunho.descontoGeral),
    frete: precoEmTexto(rascunho.frete),
    fretePorConta: rascunho.fretePorConta ?? "A_COMBINAR",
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
  };
}

/** O formulario no formato que o Salvar confere. */
function entradaDo(formulario) {
  return {
    ...formulario,
    itens: itensParaSalvar(formulario.itens),
    descontoGeral: doTexto(formulario.descontoGeral) ?? 0,
    frete: doTexto(formulario.frete) ?? 0,
    parcelas: Number(formulario.parcelas) || 1,
    entradaPercentual: doTexto(formulario.entradaPercentual) ?? 0,
    entradaValor: doTexto(formulario.entradaValor) ?? 0,
  };
}

/**
 * O rascunho de venda na tela (pedido do dono em 23/12/2026: a venda criada no Rise, ou clonada, e editavel). Nesta tela o
 * operador ve primeiro o cliente e os itens; a acao principal e "Confirmar venda". Nao ha botao Salvar: cada mudanca e
 * gravada sozinha 0,8 s depois da ultima tecla, e o estado ("Salvo") fica ao lado do rodape.
 */
export default function EditorDoRascunho({ rascunho, formas, condicoes }) {
  const router = useRouter();
  const bloqueado = !rascunho.aberto;
  // Edicao de uma venda do Bling (entrega 2, 23/12/2026): a mesma tela, com "Salvar no Bling" no lugar do Confirmar.
  const edicao = rascunho.edicao ?? null;
  const noBling = `https://www.bling.com.br/vendas.php#edit/${encodeURIComponent(rascunho.blingPedidoId ?? edicao?.blingId ?? "")}`;
  const [formulario, setFormulario] = useState(() => formularioDo(rascunho));
  const [aba, setAba] = useState("geral");
  const [estado, setEstado] = useState("salvo"); // salvo | pendente | salvando | erro
  const [erro, setErro] = useState(null);
  const [errosDasLinhas, setErrosDasLinhas] = useState({});
  const [janela, setJanela] = useState(null); // confirmar | excluir | desfazer
  // "Trocar cliente" abre a busca no proprio cartao (como na proposta); o cliente so muda quando outro e escolhido.
  const [trocandoCliente, setTrocandoCliente] = useState(false);
  const [desfeita, setDesfeita] = useState(null);
  const [concluida, setConcluida] = useState(null);
  const [liberando, setLiberando] = useState(false);

  // O formulario mais novo fora do render: o relogio do Salvar le daqui, e nunca um valor preso num fechamento antigo.
  const atual = useRef(formulario);
  const relogio = useRef(null);
  const pendente = useRef(false);
  const emCurso = useRef(null);

  const salvarAgora = useCallback(async () => {
    clearTimeout(relogio.current);
    // Um Salvar por vez: o segundo espera o primeiro e so entao manda o que mudou depois.
    if (emCurso.current) await emCurso.current;
    if (!pendente.current) return { ok: true };
    pendente.current = false;
    setEstado("salvando");
    const envio = salvarRascunhoAcao(rascunho.numero, entradaDo(atual.current));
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
    }
    return resultado;
  }, [rascunho.numero]);

  const mudar = useCallback(
    (campos) => {
      atual.current = { ...atual.current, ...campos };
      setFormulario(atual.current);
      pendente.current = true;
      setEstado("pendente");
      clearTimeout(relogio.current);
      relogio.current = setTimeout(salvarAgora, ESPERA_MS);
    },
    [salvarAgora],
  );

  // Sair da tela (ou fechar a aba) com algo por gravar: grava na hora, sem esperar o relogio.
  useEffect(() => {
    const aoSair = () => {
      if (pendente.current) salvarAgora();
    };
    window.addEventListener("pagehide", aoSair);
    return () => {
      window.removeEventListener("pagehide", aoSair);
      aoSair();
    };
  }, [salvarAgora]);

  async function escolherCliente(cliente) {
    setTrocandoCliente(false);
    mudar({ clienteId: cliente.id });
    // O cartao le o cliente do servidor (com endereco e contatos): grava e rele a pagina.
    const resultado = await salvarAgora();
    if (resultado?.ok) router.refresh();
  }

  async function liberar() {
    setLiberando(true);
    const resultado = await liberarRascunhoAcao(rascunho.numero);
    setLiberando(false);
    if (resultado?.ok) router.refresh();
    else setErro(resultado?.erro ?? "Não foi possível liberar.");
  }

  const totais = totaisDoRascunho(entradaDo(formulario));
  const semResposta = bloqueado && !rascunho.blingPedidoId;
  const campo = (nome) => ({ value: formulario[nome], disabled: bloqueado, onChange: (evento) => mudar({ [nome]: evento.target.value }) });

  return (
    <>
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
          <CircleCheck size={16} aria-hidden="true" /> Este rascunho já virou venda e não muda mais.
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
            title={edicao ? "Só depois de conferir no Bling que a alteração NÃO entrou: a edição volta a ser editável" : "Só depois de conferir no Bling que o pedido NÃO foi criado: o rascunho volta a ser editável"}
            className="rounded-md border border-amber-400 bg-white px-3 py-1.5 text-xs font-semibold transition-colors hover:bg-amber-100 disabled:opacity-50"
          >
            {liberando ? "Liberando…" : edicao ? "Não entrou: liberar edição" : "Não foi criado: liberar rascunho"}
          </button>
        </div>
      )}

      <Card className="p-0">
        <div role="tablist" aria-label="Seções do rascunho" className="flex gap-1 border-b border-borda px-3">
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

        <div role="tabpanel" hidden={aba !== "geral"} className="space-y-4 p-4">
          {!bloqueado && (!rascunho.cliente || trocandoCliente) ? (
            <BuscaDoCliente aoEscolher={escolherCliente} aoCancelar={rascunho.cliente ? () => setTrocandoCliente(false) : null} />
          ) : (
            <CartaoDoCliente
              pedido={{ cliente: rascunho.cliente, enderecoDeEntrega: null, nomeDoComprador: "Cliente não escolhido" }}
              podeVincular={false}
              aoVincular={null}
              aoTrocar={bloqueado ? null : () => setTrocandoCliente(true)}
              semCliente="Venda sem cliente."
            />
          )}
          <ItensDoRascunho numero={rascunho.numero} itens={formulario.itens} aoMudar={(itens) => mudar({ itens })} bloqueado={bloqueado} erros={errosDasLinhas} />
        </div>

        <div hidden={aba !== "geral"} className="grid gap-4 px-4 pb-4 lg:grid-cols-2">
          <CartaoPagamento
            formulario={{ ...formulario, condicaoPagamentoId: formulario.condicaoNome }}
            condicoes={[...new Set([...condicoes, formulario.condicaoNome].filter(Boolean))].map((nome) => ({ id: nome, nome }))}
            formas={formas}
            total={totais.total}
            editar={!bloqueado}
            aoMudar={(campoDoPagamento, valor) => mudar({ [campoDoPagamento === "condicaoPagamentoId" ? "condicaoNome" : campoDoPagamento]: valor })}
            comTextoLivre={false}
            comResumo={false}
            semLista={Boolean(edicao) && !pagamentoFoiEscolhido(entradaDo(formulario))}
            semCondicao={edicao ? "Manter a do Bling" : "Sem condição da lista"}
            semForma={edicao ? "Manter a do Bling" : "Não informada"}
            ajuda={
              edicao
                ? "Sem forma, sem condição, sem entrada e com 1 parcela, as parcelas que a venda tem no Bling são mantidas, ajustadas ao novo total. Escolhendo algum deles, elas são refeitas como a lista abaixo."
                : "As parcelas abaixo são as que vão para o pedido no Bling. A entrada vence hoje; as demais contam de hoje. Em Personalizado você digita cada parcela."
            }
          >
            <label className="sm:col-span-2">
              <span className={ROTULO}>OC do cliente</span>
              <input {...campo("ocCliente")} maxLength={60} className={CAMPO} />
            </label>
          </CartaoPagamento>

          <section aria-label="Frete" className="rounded-lg border border-borda">
            <h3 className="border-b border-borda px-4 py-2.5 text-sm font-semibold">Frete</h3>
            <div className="grid gap-3 px-4 py-3.5 sm:grid-cols-2">
              <label>
                <span className={ROTULO}>Frete por conta</span>
                <select {...campo("fretePorConta")} className={CAMPO}>
                  {Object.entries(ROTULO_DO_FRETE).map(([valor, rotulo]) => (
                    <option key={valor} value={valor}>
                      {rotulo}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span className={ROTULO}>Frete cobrado (R$)</span>
                <input
                  inputMode="decimal"
                  {...campo("frete")}
                  onChange={(evento) => mudar({ frete: soDecimal(evento.target.value) })}
                  title={formulario.fretePorConta === "CIF" ? undefined : "Só entra no total quando o frete é CIF"}
                  className={`${CAMPO} text-right tabular-nums`}
                />
              </label>
            </div>
          </section>

          <label>
            <span className={ROTULO}>Observações da nota fiscal</span>
            <textarea rows={3} maxLength={2000} {...campo("observacoesNf")} className={CAMPO} />
          </label>
          <label>
            <span className={ROTULO}>Observações internas</span>
            <textarea rows={3} maxLength={2000} {...campo("observacoesInternas")} className={CAMPO} />
          </label>
        </div>

        <dl className="flex flex-wrap items-center justify-end gap-x-8 gap-y-1 border-t border-borda px-4 py-3 text-sm tabular-nums">
          <div className="flex gap-2">
            <dt className="text-suave">Produtos</dt>
            <dd>{moeda.format(totais.produtos)}</dd>
          </div>
          {/* O desconto geral mora junto dos totais (pedido do dono em 23/12/2026: fora do cartao de frete). */}
          <div className="flex items-center gap-2">
            <dt className="text-suave">
              <label htmlFor="desconto-geral-da-venda">Desconto geral (R$)</label>
            </dt>
            <dd>
              <input
                id="desconto-geral-da-venda"
                inputMode="decimal"
                {...campo("descontoGeral")}
                onChange={(evento) => mudar({ descontoGeral: soDecimal(evento.target.value) })}
                className={`${CAMPO} w-28 text-right tabular-nums`}
              />
            </dd>
          </div>
          {totais.frete > 0 && (
            <div className="flex gap-2">
              <dt className="text-suave">Frete</dt>
              <dd>{moeda.format(totais.frete)}</dd>
            </div>
          )}
          <div className="flex gap-2 text-base font-semibold">
            <dt>Total</dt>
            <dd>{moeda.format(totais.total)}</dd>
          </div>
        </dl>
      </Card>

      {!bloqueado && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <button type="button" onClick={() => setJanela("excluir")} className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-sm text-suave transition-colors hover:bg-red-50 hover:text-red-600">
            <Trash2 size={14} aria-hidden="true" /> {edicao ? "Descartar edição" : "Excluir rascunho"}
          </button>
          <div className="flex flex-wrap items-center gap-3">
            {estado === "erro" ? (
              <span role="alert" className="max-w-md text-sm text-red-600">
                Não salvo: {erro}
              </span>
            ) : (
              <span aria-live="polite" className="inline-flex items-center gap-1 text-sm text-suave">
                {estado === "salvo" && <Check size={14} aria-hidden="true" className="text-emerald-600" />}
                {estado === "salvo" ? "Salvo" : "Salvando…"}
              </span>
            )}
            <button
              type="button"
              onClick={() => setJanela("confirmar")}
              className="inline-flex items-center gap-1.5 rounded-md bg-acento px-3.5 py-2 text-sm font-semibold text-white transition-[background-color,transform] duration-150 hover:bg-acento/90 active:scale-[0.97]"
            >
              <CircleCheck size={16} aria-hidden="true" /> {edicao ? "Salvar no Bling" : "Confirmar venda"}
            </button>
          </div>
        </div>
      )}

      {janela === "confirmar" && (
        <JanelaConfirmarVenda
          numero={rascunho.numero}
          edicao={Boolean(edicao)}
          antesDeAbrir={salvarAgora}
          aoFechar={() => setJanela(null)}
          aoConfirmar={(resultado) => {
            setJanela(null);
            setConcluida(resultado);
          }}
        />
      )}
      {janela === "excluir" && (
        <JanelaExcluirRascunho
          numero={rascunho.numero}
          edicao={edicao}
          cliente={rascunho.cliente?.nome ?? null}
          itens={formulario.itens.map((item) => ({ quantidade: item.quantidade, sku: item.sku, titulo: item.titulo }))}
          aoFechar={() => setJanela(null)}
          aoExcluir={() => {
            pendente.current = false;
            router.push(edicao ? `/pedidos/${edicao.pedidoId}?aba=geral` : "/pedidos?rascunhos=1");
          }}
        />
      )}
      {janela === "desfazer" && edicao && (
        <JanelaDesfazerEdicao
          numero={rascunho.numero}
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
      {concluida && edicao && (
        <ConclusaoDoEnvio
          titulo="Venda alterada"
          mensagem="O pedido de venda foi alterado no Bling."
          linhas={[`Total: ${moeda.format(concluida.total ?? totais.total)}`, `${formulario.itens.length} ${formulario.itens.length === 1 ? "item" : "itens"}`]}
          aoFechar={() => router.push(`/pedidos/${concluida.pedidoId}?aba=geral`)}
        />
      )}
      {concluida && !edicao && (
        <ConclusaoDoEnvio
          titulo="Venda criada"
          mensagem="O pedido de venda foi criado no Bling."
          linhas={[`Total: ${moeda.format(totais.total)}`, `${formulario.itens.length} ${formulario.itens.length === 1 ? "item" : "itens"}`]}
          aviso={concluida.pedidoId ? null : "A venda ainda não apareceu em Vendas; ela entra sozinha em até 5 minutos."}
          aoFechar={() => router.push(concluida.pedidoId ? `/pedidos/${concluida.pedidoId}?aba=geral` : "/pedidos")}
        />
      )}
    </>
  );
}
