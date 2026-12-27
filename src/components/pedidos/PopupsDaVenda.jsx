"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Download, ExternalLink, Loader2, Mail, Printer, Undo2, X } from "lucide-react";

import { imprimirEtiquetaAcao as imprimirDoEnvioAcao } from "@/app/envios/acoes";
import { imprimirEtiquetaAcao as imprimirDaConferenciaAcao, reenviarEmailDaNotaAcao } from "@/app/pedidos/conferencia/acoes";
import { lerVendaDoPopupAcao } from "@/app/pedidos/acoesDoPopup";
import { CAMINHO_DA_LISTA } from "@/lib/financeiro/lista";
import { motivoSemRetorno, textoDoRetorno } from "@/lib/pedidos/notaDeRetornoRegras";
import { retratoDoEnvio } from "@/lib/pedidos/retratoDoEnvio";
import { dataBR } from "@/lib/propostas/regras";

import { linhasDasParcelas } from "./AbaPagamento";
import CopiarCodigo from "./CopiarCodigo";
import JanelaNotaDeRetorno from "./JanelaNotaDeRetorno";
import { abrirNoCanal, dataCompleta, linkDoRastreio, linkNoBling, linkNoCanal, NOME_DO_CANAL } from "./formato";
import ParcelasDaVenda, { FaltaReceber } from "./ParcelasDaVenda";
import PassosDoEnvio from "./PassosDoEnvio";
import { destinatariosDaNota, estadoDaNota, motivoDeNaoBaixar, motivoDeNaoEnviarNota } from "./regrasDaNota";
import { AVISOS_GRAVES, TEXTO_DA_SITUACAO, TEXTO_DO_AVISO, situacaoDoPedido } from "./textos";
import useLugarFlutuante from "./useLugarFlutuante";
import { VendaAberta, useVendaAberta } from "./VendaAberta";

const BOTAO = "inline-flex items-center gap-1.5 rounded-md border border-borda bg-superficie px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-[background-color,scale] duration-150 hover:bg-fundo active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:bg-superficie disabled:active:scale-100";
const SITUACAO_DA_NOTA = { sem: "Sem nota", cancelada: "Cancelada", rejeitada: "Recusada pela Sefaz", autorizada: "Autorizada", emitida: "Emitida" };

/** Um botao do popup. `acao` = a mesma dos tres pontinhos ({ rotulo, icone, aoClicar, href, motivo, perigo, dica }). */
function Botao({ acao, aoUsar }) {
  if (!acao) return null;
  const Icone = acao.icone;
  const classe = `${BOTAO} ${acao.perigo ? "text-red-700" : ""}`;
  const conteudo = (
    <>
      {Icone && <Icone size={14} aria-hidden="true" />} {acao.rotulo}
    </>
  );
  const clicar = () => {
    aoUsar?.();
    acao.aoClicar?.();
  };
  if (acao.href && !acao.motivo)
    return (
      <a href={acao.href} target="_blank" rel="noopener noreferrer" onClick={clicar} title={acao.dica} className={classe}>
        {conteudo}
      </a>
    );
  return (
    <button type="button" onClick={clicar} disabled={Boolean(acao.motivo) || acao.ocupado} title={acao.motivo ?? acao.dica} className={classe}>
      {conteudo}
    </button>
  );
}

const Botoes = ({ children }) => <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-borda pt-3">{children}</div>;

function Dados({ itens }) {
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
      {itens
        .filter(([, valor]) => valor)
        .map(([rotulo, valor]) => (
          <div key={rotulo} className="contents">
            <dt className="text-suave">{rotulo}</dt>
            <dd className="min-w-0 text-right font-medium break-words tabular-nums">{valor}</dd>
          </div>
        ))}
    </dl>
  );
}

const Recusa = ({ children }) =>
  children ? (
    <p role="alert" className="mt-2 text-sm text-red-600">
      {children}
    </p>
  ) : null;

function PopupDoCanal({ linha, acoes, fechar }) {
  const avisos = linha.avisos ?? [];
  const grave = avisos.some((aviso) => AVISOS_GRAVES.has(aviso));
  const noCanal = linkNoCanal(linha);
  const noBling = linha.origem !== "BLING" ? linkNoBling(linha) : null;
  return (
    <>
      {avisos.length > 0 && (
        <ul className={`mb-3 space-y-1 rounded-md border px-3 py-2 text-sm ${grave ? "border-red-200 bg-red-50 text-red-800" : "border-amber-200 bg-amber-50 text-amber-900"}`}>
          {avisos.map((aviso) => (
            <li key={aviso}>{TEXTO_DO_AVISO[aviso] ?? aviso}</li>
          ))}
        </ul>
      )}
      <Dados
        itens={[
          [linha.origem === "BLING" ? "Pedido no Bling" : "Pedido", linha.numero],
          ["Pedido no Bling", linha.origem !== "BLING" ? linha.blingNumero : null],
          ["No carrinho", linha.pedidosNoCarrinho > 1 ? `${linha.pedidosNoCarrinho} pedidos, um envio` : null],
          ["Situação", TEXTO_DA_SITUACAO[situacaoDoPedido(linha)]],
        ]}
      />
      <Botoes>
        <Botao aoUsar={fechar} acao={noCanal && { rotulo: abrirNoCanal(linha.origem), icone: ExternalLink, href: noCanal }} />
        <Botao aoUsar={fechar} acao={noBling && { rotulo: "Abrir no Bling", icone: ExternalLink, href: noBling }} />
        <Botao aoUsar={fechar} acao={acoes.clonar} />
      </Botoes>
    </>
  );
}

function PopupDaNota({ venda, acoes, fechar, reler }) {
  const { pedido, pode } = venda;
  const [enviando, setEnviando] = useState(false);
  const [noRetorno, setNoRetorno] = useState(false);
  const [recado, setRecado] = useState(null); // { ok, texto }
  const [ocupado, iniciar] = useTransition();
  const { nf } = pedido;
  const estado = estadoDaNota(nf);
  const nota = pedido.conferencia?.nota ?? null;
  const enviada = String(nota?.emailResultado ?? "") === "ENVIADO";

  const enviar = () =>
    iniciar(async () => {
      const resposta = await reenviarEmailDaNotaAcao(pedido.conferencia.id).catch(() => null);
      setEnviando(false);
      setRecado(resposta?.ok ? { ok: true, texto: resposta.mensagem ?? "Nota enviada ao cliente." } : { ok: false, texto: resposta?.erro ?? "Não foi possível enviar." });
      if (resposta?.ok) reler();
    });

  if (enviando)
    return (
      <>
        <p className="text-sm">O XML e o DANFE da nota {nf?.numero ?? ""} vão para:</p>
        <ul className="mt-1.5 space-y-0.5 text-sm font-medium">
          {destinatariosDaNota(pedido).map((email) => (
            <li key={email} className="break-all">
              {email}
            </li>
          ))}
        </ul>
        <Botoes>
          <Botao acao={{ rotulo: "Voltar", aoClicar: () => setEnviando(false), ocupado }} />
          <button type="button" onClick={enviar} disabled={ocupado} className={`${BOTAO} border-acento! bg-acento! text-white`}>
            {ocupado ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Mail size={14} aria-hidden="true" />} Enviar
          </button>
        </Botoes>
      </>
    );

  // Na nota cancelada so aparece com um registro para desfazer.
  const botaoDoRetorno = (
    <Botao acao={{ rotulo: "Nota de retorno", icone: Undo2, dica: "O cliente devolveu: registrar a nota de retorno", aoClicar: () => (setRecado(null), setNoRetorno(true)), motivo: pode.notaDeRetorno ? (pedido.retorno?.aMao ? null : motivoSemRetorno(nf)) : "Sem permissão para registrar a nota de retorno" }} />
  );

  return (
    <>
      <Dados
        itens={[
          ["Número", nf?.numero],
          ["Situação", pedido.semNf && estado === "sem" ? "Venda marcada como Sem NF" : SITUACAO_DA_NOTA[estado]],
          ["Emitida em", nf?.emitidaEm ? dataCompleta(nf.emitidaEm) : null],
          ["Enviada ao cliente", estado === "autorizada" && pedido.origem !== "MERCADO_LIVRE" ? (enviada ? (nota?.emailEm ? dataCompleta(nota.emailEm) : "Sim") : "Não") : null],
        ]}
      />
      {pedido.retorno && (
        <p className={`mt-2 flex gap-2 text-sm font-medium ${pedido.retorno.estado === "FALTA" ? "text-red-700" : "text-emerald-700"}`}>
          <Undo2 size={14} aria-hidden="true" className="mt-0.5 shrink-0" />
          <span className="min-w-0">
            {[textoDoRetorno(pedido.retorno), pedido.retorno.data && `em ${dataBR(pedido.retorno.data)}`].filter(Boolean).join(" ")}
            {pedido.retorno.nomeDoXml && pode.baixarNF && (
              <a href={`/api/pedidos/${pedido.id}/nota-de-retorno`} className="ml-2 whitespace-nowrap font-normal text-acento hover:underline">
                Baixar XML
              </a>
            )}
          </span>
        </p>
      )}
      {recado && (recado.ok ? <p role="status" className="mt-2 text-sm text-emerald-700">{recado.texto}</p> : <Recusa>{recado.texto}</Recusa>)}
      <Botoes>
        {["autorizada", "emitida"].includes(estado) ? (
          <>
            <Botao acao={{ rotulo: "Imprimir DANFE", icone: Printer, href: `/api/pedidos/${pedido.id}/nf?tipo=pdf`, motivo: motivoDeNaoBaixar(nf, "pdf", pode) }} />
            <Botao acao={{ rotulo: "Baixar XML", icone: Download, href: `/api/pedidos/${pedido.id}/nf?tipo=xml`, motivo: motivoDeNaoBaixar(nf, "xml", pode) }} />
            <Botao acao={{ rotulo: "Enviar ao cliente", icone: Mail, aoClicar: () => (setRecado(null), setEnviando(true)), motivo: motivoDeNaoEnviarNota(pedido, pode) }} />
            {botaoDoRetorno}
            <Botao aoUsar={fechar} acao={acoes.cancelarNota && { ...acoes.cancelarNota, perigo: true }} />
          </>
        ) : (
          <>
            <Botao aoUsar={fechar} acao={{ ...acoes.emitirNota, motivo: acoes.emitirNota.motivo ?? (pedido.semNf ? "Venda marcada como Sem NF" : null) }} />
            {pedido.retorno?.aMao && botaoDoRetorno}
          </>
        )}
      </Botoes>
      {noRetorno && <JanelaNotaDeRetorno venda={pedido} hoje={venda.hoje} aoFechar={() => setNoRetorno(false)} aoMudar={reler} />}
    </>
  );
}

/** O Pago marcado no popup muda a cor do "$" da linha: a lista e relida (a acao da parcela nao a invalida). */
function AcompanharALista({ contas }) {
  const router = useRouter();
  const agora = useVendaAberta().contas;
  useEffect(() => {
    if (agora !== contas) router.refresh();
  }, [agora, contas, router]);
  return null;
}

function PopupDasContas({ venda }) {
  const { pedido, pode, hoje } = venda;
  const contas = pedido.contas ?? [];
  const linhas = linhasDasParcelas(pedido);
  return (
    <VendaAberta pedido={{ ...pedido, anexos: pedido.anexos ?? [] }}>
      <AcompanharALista contas={pedido.contas ?? null} />
      {!contas.length && !linhas.length ? <p className="text-sm text-suave">Sem conta a receber.</p> : <div className="[&>div]:mt-0"><ParcelasDaVenda linhas={linhas} origem={pedido.origem} hoje={hoje} pode={pode} /></div>}
      <div className="mt-2 text-sm empty:hidden">
        <FaltaReceber hoje={hoje} />
      </div>
      {pode.abrirConta && contas.length > 0 && (
        <Botoes>
          <Link href={`${CAMINHO_DA_LISTA}?grupo=todas&situacao=todas&q=PV${pedido.numeroDaVenda}`} target="_blank" rel="noopener noreferrer" className={BOTAO}>
            <ExternalLink size={14} aria-hidden="true" /> Abrir contas a receber
          </Link>
        </Botoes>
      )}
    </VendaAberta>
  );
}

function PopupDoFrete({ venda, acoes, fechar, reler }) {
  const { pedido, envio, pode } = venda;
  const [erro, setErro] = useState(null);
  const [ocupado, iniciar] = useTransition();
  const retrato = retratoDoEnvio(pedido, envio);
  const link = retrato.link ?? (envio ? null : linkDoRastreio(pedido));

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

  const conferenciaId = pedido.conferencia?.id ?? null;
  const comprada = ["A_POSTAR", "POSTADO"].includes(envio?.status);
  const etiqueta = comprada
    ? { rotulo: "Imprimir etiqueta", icone: Printer, aoClicar: () => imprimir(() => imprimirDoEnvioAcao(envio.id)), ocupado }
    : pedido.origem === "MERCADO_LIVRE" && conferenciaId && retrato.nivel === 1 && !retrato.falha
      ? { rotulo: "Imprimir etiqueta", icone: Printer, aoClicar: () => imprimir(() => imprimirDaConferenciaAcao(conferenciaId)), ocupado }
      : { ...acoes.etiqueta, motivo: acoes.etiqueta.motivo ?? (retrato.nivel >= 2 ? "Pacote já postado" : null) };

  if (pedido.soServico) return <p className="text-sm text-suave">Venda só de serviço, sem envio.</p>;
  return (
    <>
      <PassosDoEnvio pedido={pedido} envioDoRise={envio} motivo={pode.editarVenda ? null : "Sem permissão para editar vendas"} aoMudar={reler} />
      <div className="mt-3">
        <Dados
          itens={[
            ["Transportadora", retrato.servico],
            [
              "Rastreio",
              retrato.rastreio && (
                <span className="group inline-flex items-center font-mono break-all">
                  {link ? (
                    <a href={link} target="_blank" rel="noreferrer" title="Abre o rastreamento em outra aba" className="text-acento hover:underline">
                      {retrato.rastreio}
                    </a>
                  ) : (
                    retrato.rastreio
                  )}
                  <CopiarCodigo codigo={retrato.rastreio} oQue="rastreio" sempre />
                </span>
              ),
            ],
          ]}
        />
      </div>
      <Recusa>{erro}</Recusa>
      <Botoes>
        <Botao aoUsar={comprada || etiqueta.rotulo === "Imprimir etiqueta" ? undefined : fechar} acao={etiqueta} />
        <Botao aoUsar={fechar} acao={acoes.folha} />
      </Botoes>
    </>
  );
}

const POPUPS = {
  canal: { largura: "w-80", altura: 260, titulo: (linha) => `${NOME_DO_CANAL[linha.canal] ?? NOME_DO_CANAL[linha.origem]} · Venda ${linha.numeroDaVenda}`, Conteudo: PopupDoCanal },
  nota: { largura: "w-96", altura: 330, titulo: () => "Nota fiscal", Conteudo: PopupDaNota, le: true },
  contas: { largura: "w-[27rem]", altura: 300, titulo: () => "Contas a receber", Conteudo: PopupDasContas, le: true },
  frete: { largura: "w-96", altura: 330, titulo: () => "Frete", Conteudo: PopupDoFrete, le: true },
};

/**
 * Um icone da coluna Acoes de Vendas que abre o popup dele (desenho aprovado pelo dono em 25/12/2026: "ao clicar nos icones deve
 * mostrar popup correspondente a cada icone"). Nota, contas e frete leem a venda no clique; `acoes` sao as mesmas dos tres
 * pontinhos, com os mesmos motivos.
 */
export default function IconeComPopup({ tipo, linha, acoes, dica, className = "", children }) {
  const { largura, altura, titulo, Conteudo, le } = POPUPS[tipo];
  const { lugar, abrir, fechar, botao, caixa } = useLugarFlutuante(altura);
  const [venda, setVenda] = useState(null);
  const [erro, setErro] = useState(null);
  const [, iniciar] = useTransition();
  const nome = titulo(linha);

  const ler = () =>
    iniciar(async () => {
      const resposta = await lerVendaDoPopupAcao(linha.id).catch(() => null);
      if (resposta?.ok) {
        setErro(null);
        setVenda(resposta);
      } else setErro(resposta?.erro ?? "Sem resposta do servidor. Tente de novo.");
    });

  function alternar() {
    if (lugar) return fechar();
    abrir();
    if (!le) return;
    // Sempre relido: a venda pode ter mudado desde a ultima abertura.
    setVenda(null);
    setErro(null);
    ler();
  }

  return (
    <>
      <button
        ref={botao}
        type="button"
        onClick={alternar}
        title={lugar ? undefined : dica}
        aria-label={dica.replace(/\n/g, ". ")}
        aria-haspopup="dialog"
        aria-expanded={Boolean(lugar)}
        className={`relative shrink-0 rounded transition-[scale] duration-150 after:absolute after:-inset-x-[3px] after:-inset-y-2.5 active:scale-[0.96] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acento ${className}`}
      >
        {children}
      </button>
      {lugar && (
        // O clique no popup nao pode chegar a linha, que abre a venda.
        <div ref={caixa} role="dialog" aria-label={nome} style={lugar} onClick={(evento) => evento.stopPropagation()} className={`z-40 max-w-[calc(100vw-1rem)] cursor-default overflow-y-auto rounded-lg border border-borda bg-superficie text-left text-texto shadow-lg ${largura}`}>
          <div className="flex items-center justify-between gap-2 border-b border-borda py-2 pr-2 pl-4">
            <h3 className="text-sm font-semibold tabular-nums">{nome}</h3>
            <button type="button" onClick={fechar} aria-label="Fechar" className="rounded p-1.5 text-suave transition-colors hover:bg-fundo hover:text-texto">
              <X size={15} aria-hidden="true" />
            </button>
          </div>
          <div className="px-4 py-3">
            {erro ? (
              <Recusa>{erro}</Recusa>
            ) : le && !venda ? (
              <p role="status" className="flex items-center gap-2 py-3 text-sm text-suave">
                <Loader2 size={15} className="animate-spin" aria-hidden="true" /> Carregando…
              </p>
            ) : (
              <Conteudo linha={linha} venda={venda} acoes={acoes} fechar={fechar} reler={ler} />
            )}
          </div>
        </div>
      )}
    </>
  );
}
