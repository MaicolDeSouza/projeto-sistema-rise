"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, ExternalLink, Loader2, MessageCircle, Printer, ShoppingCart, X } from "lucide-react";

import { imprimirEtiquetaAcao as imprimirDoEnvioAcao, marcarWhatsappAcao, reenviarEmailAcao } from "@/app/envios/acoes";
import { pacoteSugeridoAcao } from "@/app/frete/acoes";
import { salvarRascunhoDoEnvioAcao } from "@/app/pedidos/acoes";
import { imprimirEtiquetaAcao as imprimirDaConferenciaAcao } from "@/app/pedidos/conferencia/acoes";
import JanelaDeCancelamento from "@/components/frete/JanelaDeCancelamento";
import JanelaDeCompra from "@/components/frete/JanelaDeCompra";
import JanelaDeCotacao from "@/components/frete/JanelaDeCotacao";
import { servicoCompravel } from "@/lib/frete/regras";
import { etiquetaDoRise, PASSOS_DO_ENVIO, retratoDoEnvio } from "@/lib/pedidos/retratoDoEnvio";

import EtiquetaDoEnviali from "./EtiquetaDoEnviali";
import { dataCompleta, linkDoRastreio, moeda } from "./formato";
import PassosDoEnvio from "./PassosDoEnvio";
import PassosEmLinha from "./PassosEmLinha";
import { useCampoDaVenda, useVendaAberta } from "./VendaAberta";

export const BOTAO_DO_CARTAO = "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium whitespace-nowrap transition-[background-color,scale] duration-150 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50 disabled:active:scale-100";
export const PRINCIPAL = `${BOTAO_DO_CARTAO} bg-acento text-white hover:bg-acento/90`;
export const SECUNDARIO = `${BOTAO_DO_CARTAO} border border-borda bg-superficie hover:bg-fundo`;
export const PERIGOSO = `${BOTAO_DO_CARTAO} border border-red-200 bg-superficie text-red-700 hover:bg-red-50`;
/** Depois disto uma compra "em curso" caiu no meio: o botao retoma (o servidor confere de novo). */
const COMPRA_PARADA_MS = 2 * 60 * 1000;

const diaEHora = (valor) => (valor ? new Date(valor).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" }) : null);
const paraTexto = (valor) => (valor === null || valor === undefined ? "" : String(valor).replace(".", ","));

/** Um dado da linha de baixo do status (Rastreio, Previsao, Etiqueta); sem valor nao desenha (regra 4). */
function Item({ rotulo, children }) {
  if (children === null || children === undefined || children === "") return null;
  return (
    <div className="min-w-0">
      <dt className="text-xs text-suave">{rotulo}</dt>
      <dd className="mt-0.5 text-sm">{children}</dd>
    </div>
  );
}

/** O custo do frete da venda despachada por fora do Rise (pedido do Bling sem etiqueta): entra no lucro e vai no Salvar da venda. */
function CampoDoFreteManual({ pedido, podeEditar }) {
  const [valor, mudar] = useCampoDaVenda("custoDoFrete", pedido.custoDoFreteManual ?? null);
  const [texto, setTexto] = useState(paraTexto(valor));
  const [erro, setErro] = useState(null);

  function digitar(digitado) {
    const novo = digitado.replace(/[^0-9.,]/g, "");
    const limpo = novo.replace(/[.]/g, "").replace(",", ".");
    const numero = limpo === "" ? null : Number(limpo);
    const falha = numero !== null && !Number.isFinite(numero) ? "Custo do frete: use só números, como 18,90." : null;
    setTexto(novo);
    setErro(falha);
    mudar(falha ? null : numero, falha);
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <span className="relative inline-block w-32">
        <span className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-sm text-suave">R$</span>
        <input
          autoFocus
          inputMode="decimal"
          value={texto}
          aria-label="Custo do frete pago pela loja"
          disabled={!podeEditar}
          title={podeEditar ? "O que a loja pagou pelo frete: entra no lucro ao salvar a venda" : "Sem permissão para digitar o custo do frete"}
          onChange={(evento) => digitar(evento.target.value)}
          placeholder="0,00"
          className="w-full rounded-md border border-borda bg-superficie py-1 pr-2.5 pl-8 text-right text-sm tabular-nums outline-none focus:border-acento disabled:bg-fundo disabled:text-suave"
        />
      </span>
      {erro && (
        <span role="alert" className="text-xs text-red-600">
          {erro}
        </span>
      )}
    </span>
  );
}

/**
 * A parte de baixo do cartao Frete da venda: "Status do envio" (desenho aprovado pelo dono em 24/12/2026). Nesta parte o
 * operador ve primeiro em que passo o envio esta; a acao principal e a proxima da etiqueta, sempre na parte de BAIXO do
 * cartao (pedido dele: "comprar etiqueta e cancelar etiqueta deve ficar na parte inferior"): "Comprar etiqueta" antes;
 * "Cancelar etiqueta" + "Imprimir etiqueta" depois. O cancelar pergunta antes e some depois da postagem.
 *
 * Por canal: Bling compra pelo Melhor Envio (cotacao -> compra, as mesmas janelas de Envios); Mercado Livre so imprime a
 * etiqueta do ML; Loja Integrada usa o Enviali (`EtiquetaDoEnviali`, atras de trava). `pedido` nulo = a venda nova, que
 * ainda nao existe: tudo apagado com o motivo. `semTransporte` = cliente retira ou a combinar.
 */
export default function StatusDoEnvio({ pedido = null, frete = null, podeCotar = false, podeEditarFrete = false, semTransporte = false, enviali = null, podeMarcar = false, porSalvar = false }) {
  const router = useRouter();
  const aberta = useVendaAberta();
  const [inicial, setInicial] = useState(null);
  const [janela, setJanela] = useState(null); // compra | cancelar
  const [querComprar, setQuerComprar] = useState(false);
  const [informando, setInformando] = useState(false);
  const [erro, setErro] = useState(null);
  const [ocupado, iniciar] = useTransition();
  const [abrindo, iniciarAbertura] = useTransition();
  const [agora] = useState(() => Date.now());

  const titulo = <h4 className="text-xs font-semibold tracking-wide text-suave uppercase">Status do envio</h4>;
  const passosVazios = PASSOS_DO_ENVIO.map((rotulo) => ({ rotulo, feito: false }));

  if (!pedido) {
    return (
      <div className="space-y-3">
        {titulo}
        <PassosEmLinha rotulo="Status do envio" passos={passosVazios} />
        <div className="flex justify-end">
          <button type="button" disabled title="Disponível depois de confirmar a venda" className={PRINCIPAL}>
            <ShoppingCart size={15} aria-hidden="true" /> Comprar etiqueta
          </button>
        </div>
      </div>
    );
  }

  const envio = frete?.envio ?? null;
  const etiqueta = etiquetaDoRise(envio);
  const retrato = retratoDoEnvio(pedido, envio);
  const link = retrato.link ?? (etiqueta ? null : linkDoRastreio(pedido));
  // Marcar um passo a mao rele a venda: com mudanca por salvar, o digitado se perderia.
  const motivoDosPassos = !podeMarcar ? "Sem permissão para editar vendas" : porSalvar || aberta?.mudou ? "Salve ou cancele as mudanças antes" : null;
  const passos = <PassosDoEnvio pedido={pedido} envioDoRise={envio} motivo={motivoDosPassos} aoMudar={() => router.refresh()} />;
  const marcadoAMao = !etiqueta && Boolean(pedido.envioAMao?.postado || pedido.envioAMao?.transito || (pedido.entregueAMao && retrato.nivel === 4));
  // Envio cancelado antes de qualquer passo: nao ha bolinha para pintar, a falha vira uma linha.
  const falhaSolta = retrato.falha && retrato.nivel === 0 ? retrato.falha : null;
  // O Bling manda prazo 0 quando ninguem informou: "0 dias" nao diz nada.
  const previsao =
    typeof retrato.prazo === "number" && retrato.prazo > 0
      ? `${retrato.prazo} ${retrato.prazoEmDiasUteis ? (retrato.prazo === 1 ? "dia útil" : "dias úteis") : retrato.prazo === 1 ? "dia" : "dias"}`
      : retrato.prazo
        ? dataCompleta(retrato.prazo)
        : null;

  if (semTransporte && retrato.nivel === 0 && !envio) {
    return (
      <div className="space-y-2">
        {titulo}
        <p className="text-sm text-suave">Sem envio: o cliente retira ou o frete ainda está a combinar.</p>
        {/* A venda que o cliente retira tambem precisa poder ser marcada como entregue. */}
        {pedido.origem === "BLING" && !pedido.soServico && passos}
      </div>
    );
  }

  const doBling = pedido.origem === "BLING" && Boolean(frete);
  const rascunho = envio?.status === "RASCUNHO" ? envio : null;
  const comprando = envio?.status === "COMPRANDO";
  const compraParada = comprando && agora - new Date(envio.atualizadoEm).getTime() > COMPRA_PARADA_MS;
  const postado = etiqueta && etiqueta.status !== "A_POSTAR";
  const compravel = rascunho ? servicoCompravel({ transportadora: rascunho.transportadoraNome }) : { ok: true };
  const motivoDeNaoComprar = !frete?.podeComprar
    ? "Sem permissão para comprar etiqueta"
    : !frete.travaLiberada
      ? "A compra de etiquetas está travada (FRETE_COMPRA)."
      : !rascunho && !podeCotar
        ? "Sem permissão para cotar o frete"
        : !compravel.ok
          ? compravel.motivo
          : marcadoAMao
            ? "Envio marcado à mão: desfaça a marca antes de comprar a etiqueta"
            : null;

  function abrirCotacao() {
    setErro(null);
    const entrega = pedido.enderecoDeEntrega ?? {};
    iniciarAbertura(async () => {
      const base = {
        cepDestino: entrega.cep ?? "",
        cidadeDestino: entrega.cidade ? `${entrega.cidade}${entrega.uf ? ` (${entrega.uf})` : ""}` : null,
        valorDeclarado: pedido.totalProdutos,
      };
      // Recotar parte do servico ja escolhido; o primeiro cotar, da embalagem da conferencia ou da cotacao da proposta de
      // origem; sem nenhum, da sugestao pelos itens. As tres medidas vao junto (sem caixa cadastrada abre em "Outra medida").
      const medidas = (de) => ({ comprimentoCm: de.comprimentoCm, larguraCm: de.larguraCm, alturaCm: de.alturaCm });
      if (envio) return setInicial({ ...base, ...medidas(envio), caixaId: envio.caixaDeEnvioId ?? undefined, pesoKg: envio.pesoKg, valorDeclarado: envio.valorDeclarado });
      const embalada = pedido.conferencia?.embalagem;
      if (embalada) return setInicial({ ...base, ...medidas(embalada), caixaId: embalada.id, pesoKg: embalada.pesoKg });
      const daProposta = frete?.cotacaoDaProposta;
      if (daProposta) return setInicial({ ...base, ...medidas(daProposta), caixaId: daProposta.caixaId ?? undefined, pesoKg: daProposta.pesoKg });
      const itens = (pedido.itens ?? []).filter((item) => item.produtoId).map((item) => ({ produtoId: item.produtoId, quantidade: item.quantidade, valorUnitario: item.precoUnitario }));
      const sugerido = itens.length ? await pacoteSugeridoAcao(itens) : null;
      setInicial({
        ...base,
        caixaId: sugerido?.ok ? (sugerido.caixaId ?? undefined) : undefined,
        pesoKg: sugerido?.ok ? sugerido.pesoKg : null,
        incompletos: sugerido?.ok ? sugerido.incompletos + (pedido.itens ?? []).filter((item) => !item.produtoId).length : (pedido.itens ?? []).length,
        motivo: sugerido?.ok ? sugerido.motivo : null,
      });
    });
  }

  // "Comprar etiqueta" sem servico escolhido abre a cotacao; escolhido o servico, ele e guardado e a compra abre em seguida.
  function escolher(servico, pacote, cotadoEm) {
    iniciar(async () => {
      const resposta = await salvarRascunhoDoEnvioAcao(pedido.id, { pacote, servico, cotadoEm });
      if (!resposta?.ok) return setErro(resposta?.erro ?? "Não foi possível guardar o serviço.");
      setInicial(null);
      setQuerComprar(true);
      router.refresh();
    });
  }

  function imprimir(acao) {
    setErro(null);
    // A aba abre no clique (o navegador bloqueia janela aberta depois de uma espera) e recebe o endereco depois.
    const aba = window.open("about:blank", "_blank");
    iniciar(async () => {
      const resposta = await acao().catch(() => null);
      if (resposta?.ok && resposta.url && aba) aba.location.href = resposta.url;
      else {
        aba?.close();
        setErro(resposta?.erro ?? "Não foi possível abrir a etiqueta.");
      }
    });
  }

  function reenviarEmail() {
    setErro(null);
    iniciar(async () => {
      const resposta = await reenviarEmailAcao(etiqueta.id);
      if (!resposta?.ok) setErro(resposta?.erro ?? "Não foi possível reenviar.");
      router.refresh();
    });
  }

  function abrirWhatsapp() {
    window.open(frete.whatsapp, "_blank", "noopener");
    iniciar(async () => {
      await marcarWhatsappAcao(etiqueta.id);
      router.refresh();
    });
  }

  const fecharCompra = () => {
    setJanela(null);
    setQuerComprar(false);
  };
  const compraAberta = (janela === "compra" || querComprar) && (rascunho || comprando) && !motivoDeNaoComprar;

  // A etiqueta do Mercado Livre: a do ML, pela conferencia da venda (a rota so marca impressa depois de servir o PDF).
  const doML = pedido.origem === "MERCADO_LIVRE";
  const conferenciaId = pedido.conferencia?.id ?? null;
  const motivoDoML = !conferenciaId
    ? "A etiqueta do Mercado Livre sai pela conferência: passe a venda pelo Conferir vendas antes."
    : retrato.nivel >= 2
      ? "Pacote já postado."
      : retrato.falha
        ? retrato.falha
        : retrato.nivel === 0
          ? "O Mercado Livre ainda não liberou a etiqueta desta venda."
          : null;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {titulo}
        {retrato.servico && <span className="text-xs text-suave">{retrato.servico}</span>}
      </div>
      {passos}
      {falhaSolta && (
        <p className="flex items-center gap-1.5 text-sm font-medium text-red-700">
          <X size={14} aria-hidden="true" /> {falhaSolta}
        </p>
      )}
      {etiqueta?.status === "A_POSTAR" && etiqueta.validoAte && (
        <p className="text-xs text-suave">Postar até {new Date(etiqueta.validoAte).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" })}.</p>
      )}

      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <dl className="flex flex-wrap gap-x-8 gap-y-2">
          <Item rotulo="Rastreio">
            {retrato.rastreio ? (
              link ? (
                <a href={link} target="_blank" rel="noreferrer" title="Abre o rastreamento em outra aba" className="inline-flex items-center gap-1 font-mono break-all text-acento hover:underline">
                  {retrato.rastreio}
                  <ExternalLink size={13} aria-hidden="true" />
                </a>
              ) : (
                <span className="font-mono break-all">{retrato.rastreio}</span>
              )
            ) : etiqueta ? (
              <span className="text-suave">Ainda sem código</span>
            ) : null}
          </Item>
          <Item rotulo="Previsão">{previsao}</Item>
          <Item rotulo="Etiqueta">
            {retrato.custo !== null ? (
              <span className="tabular-nums" title={retrato.fonteDoCusto ? `Custo ${retrato.fonteDoCusto}` : undefined}>
                {moeda.format(retrato.custo)}
                {doBling && !etiqueta && (
                  <button type="button" onClick={() => setInformando(true)} className="ml-2 text-xs text-acento hover:underline">
                    alterar
                  </button>
                )}
              </span>
            ) : rascunho ? (
              <span className="tabular-nums text-suave">
                {[rascunho.transportadoraNome, rascunho.servicoNome].filter(Boolean).join(" ")}
                {rascunho.precoCotado !== null && rascunho.precoCotado !== undefined ? ` · ${moeda.format(rascunho.precoCotado)} cotado` : ""}
              </span>
            ) : null}
          </Item>
        </dl>

        {/* Os botoes da etiqueta, sempre na parte de baixo e a direita. */}
        <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
          {doBling && !etiqueta && !comprando && (
            <>
              {rascunho && (
                <button type="button" onClick={abrirCotacao} disabled={!podeCotar || abrindo} title={podeCotar ? "Cotar de novo e escolher outro serviço" : "Sem permissão para cotar o frete"} className={SECUNDARIO}>
                  Trocar serviço
                </button>
              )}
              <button
                type="button"
                onClick={() => (rascunho ? setJanela("compra") : abrirCotacao())}
                disabled={Boolean(motivoDeNaoComprar) || abrindo || ocupado}
                title={motivoDeNaoComprar ?? (rascunho ? "Confere o pacote e compra a etiqueta no Melhor Envio" : "Cota o frete, escolhe o serviço e compra a etiqueta no Melhor Envio")}
                className={PRINCIPAL}
              >
                {abrindo || ocupado ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <ShoppingCart size={15} aria-hidden="true" />}
                Comprar etiqueta
              </button>
            </>
          )}
          {doBling &&
            comprando &&
            (compraParada ? (
              <button type="button" onClick={() => setJanela("compra")} disabled={Boolean(motivoDeNaoComprar)} title={motivoDeNaoComprar ?? undefined} className={PRINCIPAL}>
                Tentar de novo
              </button>
            ) : (
              <span className="inline-flex items-center gap-2 text-sm text-suave">
                <Loader2 size={14} className="animate-spin" aria-hidden="true" /> Comprando a etiqueta…
              </span>
            ))}
          {doBling && etiqueta?.status === "A_POSTAR" && (
            <button type="button" onClick={() => setJanela("cancelar")} disabled={!frete.podeComprar} title={frete.podeComprar ? "Cancela a etiqueta no Melhor Envio; pergunta antes" : "Sem permissão para cancelar etiqueta"} className={PERIGOSO}>
              Cancelar etiqueta
            </button>
          )}
          {doBling && postado && frete.whatsapp && (
            <button type="button" onClick={abrirWhatsapp} disabled={!frete.podeAvisar || ocupado} title={frete.podeAvisar ? "Abre o WhatsApp com o aviso de postagem e o rastreio" : "Sem permissão para avisar o cliente"} className={SECUNDARIO}>
              <MessageCircle size={14} aria-hidden="true" /> Avisar no WhatsApp
            </button>
          )}
          {doBling && (etiqueta?.status === "A_POSTAR" || etiqueta?.status === "POSTADO") && (
            <button type="button" onClick={() => imprimir(() => imprimirDoEnvioAcao(etiqueta.id))} disabled={ocupado} className={etiqueta.status === "A_POSTAR" ? PRINCIPAL : SECUNDARIO}>
              {ocupado ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Printer size={14} aria-hidden="true" />}
              Imprimir etiqueta
            </button>
          )}
          {doML && (
            <button type="button" onClick={() => imprimir(() => imprimirDaConferenciaAcao(conferenciaId))} disabled={Boolean(motivoDoML) || ocupado} title={motivoDoML ?? "Abre a etiqueta do Mercado Livre"} className={PRINCIPAL}>
              {ocupado ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Printer size={14} aria-hidden="true" />}
              Imprimir etiqueta
            </button>
          )}
          {pedido.origem === "LOJA_INTEGRADA" && <EtiquetaDoEnviali pedido={pedido} enviali={enviali} postado={retrato.nivel >= 2} />}
        </div>
      </div>

      {/* Venda do Bling despachada por fora do Rise: o custo do frete entra no lucro pelo que for digitado aqui. */}
      {doBling && !etiqueta && (retrato.custo === null || informando) && (
        <p className="text-xs text-suave">
          {informando ? (
            <span className="inline-flex flex-wrap items-center gap-2">
              Custo do frete pago pela loja <CampoDoFreteManual pedido={pedido} podeEditar={podeEditarFrete} />
            </span>
          ) : (
            <button type="button" onClick={() => setInformando(true)} title="Para a venda despachada por fora do Rise: o valor entra no lucro" className="text-acento hover:underline">
              Informar custo do frete
            </button>
          )}
        </p>
      )}

      {/* O aviso de postagem ao cliente (e-mail e WhatsApp), numa linha. */}
      {doBling && postado && (
        <p className="text-xs text-suave">
          {etiqueta.avisoEmailEm ? (
            `E-mail ao cliente enviado em ${diaEHora(etiqueta.avisoEmailEm)}.`
          ) : etiqueta.avisoEmailErro ? (
            <span className="inline-flex flex-wrap items-center gap-1.5 text-amber-700">
              <AlertTriangle size={13} aria-hidden="true" /> {etiqueta.avisoEmailErro}
              {frete.temEmail && frete.podeAvisar && (
                <button type="button" onClick={reenviarEmail} disabled={ocupado} className="font-medium text-acento hover:underline disabled:opacity-50">
                  Reenviar e-mail
                </button>
              )}
            </span>
          ) : (
            "E-mail ao cliente sai na próxima consulta do rastreio."
          )}
          {etiqueta.avisoWhatsappEm ? ` WhatsApp aberto em ${diaEHora(etiqueta.avisoWhatsappEm)}.` : ""}
        </p>
      )}
      {envio?.ultimoErro && !postado && (
        <p role="alert" className="text-sm text-red-600">
          {envio.ultimoErro}
        </p>
      )}
      {erro && (
        <p role="alert" className="text-sm text-red-600">
          {erro}
        </p>
      )}

      {doBling && (
        <JanelaDeCotacao aberta={Boolean(inicial)} aoFechar={() => setInicial(null)} titulo={`Comprar etiqueta · Pedido ${pedido.numero}`} caixas={frete.caixas} inicial={inicial ?? {}} aoEscolher={escolher} rotuloDaEscolha="Escolher e comprar" />
      )}
      {compraAberta && (
        <JanelaDeCompra
          envio={envio}
          caixas={frete.caixas}
          chaveDaNota={pedido.nf?.chave ?? null}
          retomar={comprando}
          aoFechar={fecharCompra}
          aoConcluir={() => {
            fecharCompra();
            router.refresh();
          }}
        />
      )}
      {janela === "cancelar" && etiqueta && (
        <JanelaDeCancelamento
          envio={etiqueta}
          aoFechar={() => setJanela(null)}
          aoConcluir={() => {
            setJanela(null);
            router.refresh();
          }}
        />
      )}
    </div>
  );
}
