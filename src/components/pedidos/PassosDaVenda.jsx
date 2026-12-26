"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { ChevronRight, Circle, CircleCheck, ExternalLink, Loader2, Mail, MoreVertical, Printer, TriangleAlert } from "lucide-react";

import {
  atualizarNotaAcao,
  buscarNotaAcao,
  cancelarEtiquetaAcao,
  confirmarSemNotaNoCanalAcao,
  emitirNotaAcao,
  escolherComoVaiAcao,
  estadoDaEtiquetaAcao,
  imprimirEtiquetaAcao,
  imprimirEtiquetaDiretoAcao,
  imprimirNotaAcao,
  informarEtiquetaAcao,
  informarNotaAcao,
  lerConferenciaAcao,
  prepararEtiquetaAcao,
  reenviarEmailDaNotaAcao,
  tirarEtiquetaInformadaAcao,
} from "@/app/pedidos/conferencia/acoes";
import JanelaDeCompra from "@/components/frete/JanelaDeCompra";
import { emDinheiro } from "@/lib/dinheiro";
import { propsDoFundo } from "@/lib/fundoDaJanela";
import { COMO_VAI_NA_TELA, avisoDoEmail, enterConfirma, estadoDaImpressaoDireta, mostraComoVai, mostraImprimirNotaDoML, mostraLinkDoFaturador, opcoesDaNota, passoEmDestaque, podeAtualizarEtiqueta, podeInformarEtiqueta, textosDoCanal } from "@/lib/conferencia/telaDosPassos";
import { passosDaEtapa } from "@/lib/conferencia/etapas";
import { LINK_DO_FATURADOR_ML } from "@/lib/pedidos/reclamacoesTextos";

/**
 * Os passos da venda conferida (entrega 3a, Task 7; spec 2026-12-05-conferencia-de-vendas-design.md): Gerar NF, Imprimir
 * NF, Gerar etiqueta e Imprimir etiqueta. Desde 26/12/2026 moram dentro das etapas "Nota fiscal" e "Etiqueta de envio" da
 * janela (`etapa`: so os passos dela aparecem). Nesta faixa o operador precisa ver primeiro qual e
 * o proximo passo, e a acao principal e ele: o UNICO botao cheio e o do primeiro passo aberto (`passoEmDestaque`); o que ja
 * foi feito fica verde com o detalhe, o que ainda nao pode fica cinza com o motivo no `title`.
 *
 * A regra de cada passo mora no servidor (`passosDaVenda`); daqui so sai o clique, e cada acao devolve o retrato novo
 * (`aoMudar`). Como na embalagem, os botoes nao pegam o foco no clique (`naoRoubarFoco`) e o foco volta ao campo de bipe
 * depois de cada passo: o leitor e um teclado que termina com Enter. As janelas por cima (confirmacao da nota, Informar
 * nota, Informar etiqueta, compra) ouvem o Esc na CAPTURA, para o mesmo Esc nao fechar tambem a janela de conferir.
 */

const FALHA = "Não foi possível concluir. Tente de novo.";
const naoRoubarFoco = (evento) => evento.preventDefault();

const BOTAO_PRINCIPAL =
  "inline-flex h-9 items-center gap-1.5 rounded-md bg-acento px-3 text-sm font-semibold text-white transition-[background-color,scale] duration-150 hover:bg-acento/90 active:scale-[0.97] disabled:opacity-50";
const BOTAO_SECUNDARIO =
  "inline-flex h-9 items-center gap-1.5 rounded-md border border-borda bg-superficie px-3 text-sm font-semibold text-acento transition-[background-color,scale] duration-150 hover:bg-superficie active:scale-[0.97] disabled:opacity-50";
const BOTAO_DISCRETO =
  "relative inline-flex min-h-9 items-center gap-1 rounded px-2 text-sm font-semibold text-acento transition-[background-color,scale] duration-150 after:absolute after:inset-x-0 after:-inset-y-0.5 after:content-[''] hover:bg-superficie active:scale-[0.97] disabled:opacity-50";
// O icone (Imprimir de novo, ⋮) desenha 36 px para a faixa continuar densa; o `after` leva o alvo do clique a 40 px.
const BOTAO_ICONE =
  "relative inline-flex size-9 items-center justify-center rounded text-acento transition-[background-color,scale] duration-150 after:absolute after:-inset-0.5 after:content-[''] hover:bg-superficie active:scale-[0.94] disabled:opacity-50";

const FUSO = "America/Sao_Paulo";
const quando = (data) => (data ? new Date(data).toLocaleString("pt-BR", { timeZone: FUSO, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "");
const quemQuando = (por, em) => (em ? `${por ? `Por ${por} ` : ""}em ${quando(em)}` : undefined);

/** O Esc da janela de cima, ouvido na captura e parado ali (a janela de conferir escuta o Esc na janela do navegador). */
function useEscNaCaptura(aoEsc) {
  const atual = useRef(aoEsc);
  useEffect(() => {
    atual.current = aoEsc;
  });
  useEffect(() => {
    function tecla(evento) {
      if (evento.key !== "Escape") return;
      evento.stopPropagation();
      evento.preventDefault();
      atual.current?.();
    }
    window.addEventListener("keydown", tecla, true);
    return () => window.removeEventListener("keydown", tecla, true);
  }, []);
}

export default function PassosDaVenda({ etapa, conferencia, ocupado: ocupadoFora, aoMudar, aoVoltarAoBipe, blocoRef }) {
  const { id, canal, passos, comoVai, nota } = conferencia;
  const daEtapa = passosDaEtapa(passos, etapa);
  const [pendente, iniciar] = useTransition();
  const [agindo, setAgindo] = useState(null);
  const [erro, setErro] = useState(null);
  const [aviso, setAviso] = useState(null);
  const [janela, setJanela] = useState(null);
  const [compra, setCompra] = useState(null);
  const ocupado = ocupadoFora || pendente;
  // R19: com uma janela destas aberta o foco e dela; a volta ao bipe so acontece quando ela fecha (fecharJanela, fecharCompra).
  const dialogoAberto = useRef(false);
  useEffect(() => {
    dialogoAberto.current = Boolean(janela || compra);
  }, [janela, compra]);
  // A venda que esta na tela e o relogio da releitura da etiqueta: a troca de venda ou o desmonte cancela o que esta de pe.
  const idAtual = useRef(id);
  const relogioDaReleitura = useRef(null);
  useEffect(() => {
    idAtual.current = id;
    return () => window.clearTimeout(relogioDaReleitura.current);
  }, [id]);
  // Desmontar (a venda trocou, `key`) deixa uma releitura ja em voo sem destino: sem isto ela voltaria com a venda antiga.
  const montado = useRef(true);
  useEffect(() => {
    montado.current = true;
    return () => { montado.current = false; };
  }, []);
  const destaque = passoEmDestaque(daEtapa);
  const passo = (passoId) => (passos ?? []).find((p) => p.id === passoId);

  // Um clique: chama a acao, troca o retrato e diz o resultado. Nunca lanca (sem rede vira a frase de sempre).
  async function chamar(qual, acao) {
    setAgindo(qual);
    try {
      const resposta = (await acao()) ?? { ok: false, erro: FALHA };
      if (resposta.conferencia) aoMudar(resposta.conferencia);
      return resposta;
    } catch {
      return { ok: false, erro: FALHA };
    } finally {
      setAgindo(null);
    }
  }

  function agir(qual, acao, depois) {
    setErro(null);
    setAviso(null);
    iniciar(async () => {
      const resposta = await chamar(qual, acao);
      if (!resposta.ok) setErro({ texto: resposta.erro ?? FALHA, link: resposta.link ?? null });
      // `depois` devolve "ficar" quando abriu uma janela por cima (a compra): o foco vai para ela, nao para o bipe.
      if (depois?.(resposta) !== "ficar" && !dialogoAberto.current) aoVoltarAoBipe?.();
    });
  }

  // O PDF e a etiqueta abrem em aba nova. A aba e aberta AINDA no clique (o navegador barra `window.open` depois de um
  // await) e recebe o endereco quando a acao responde; recusa fecha a aba.
  function imprimir(qual, acao, aoAbrir) {
    const aba = window.open("", "_blank");
    if (aba) aba.opener = null;
    agir(qual, acao, (resposta) => {
      if (resposta.ok && resposta.url) {
        if (aba) aba.location.href = resposta.url;
        else window.open(resposta.url, "_blank", "noopener");
        aoAbrir?.();
      } else aba?.close();
    });
  }

  // A etiqueta do ML so vira "impressa" quando a rota serviu o PDF (depois do clique): releitura SEM gravar, 1,5 s depois de
  // abrir a aba. Os 1,5 s sao uma aposta (heuristica): com o PDF mais lento, o passo vira "feito" no proximo Atualizar ou
  // Imprimir de novo. O relogio e da venda do clique: sai ao desmontar e ao trocar de venda, e o retrato lido de uma venda
  // que ja nao esta na tela e descartado (senao empurraria o retrato da venda antiga para a tela da nova).
  function releituraDaEtiqueta() {
    const daVenda = id;
    window.clearTimeout(relogioDaReleitura.current);
    relogioDaReleitura.current = window.setTimeout(() => {
      relogioDaReleitura.current = null;
      agir("reler", async () => {
        const resposta = await lerConferenciaAcao(daVenda);
        return montado.current && idAtual.current === daVenda ? resposta : { ok: true };
      });
    }, 1500);
  }
  // O caminho de hoje: abre o PDF do ML (ou a etiqueta do Rise) em aba nova. Na venda do ML no modo direto, e o "Abrir o PDF".
  const abrirPdfDaEtiqueta = () => imprimir("imprimirEtiqueta", () => imprimirEtiquetaAcao(id), canal === "MERCADO_LIVRE" ? releituraDaEtiqueta : undefined);

  // Venda do ML com a impressora do ML e o programa do PC no ar (15/12/2026): o clique poe a etiqueta na fila, sem aba. A
  // linha do passo acompanha o trabalho a cada 1 s ate ele terminar; a venda so vira "impressa" quando a impressora responde.
  const etiquetaDoML = conferencia.etiquetaDoML ?? null;
  const modoDireto = canal === "MERCADO_LIVRE" && etiquetaDoML?.modo === "DIRETO";
  // O que a pergunta de 1 s leu, da venda da tela; o retrato novo (de uma acao) passa por cima e zera isto. `agoraMs` e o
  // relogio da linha (os 30 s de espera do programa); anda com as perguntas e com o clique.
  const [acompanhado, setAcompanhado] = useState(null);
  const [agoraMs, setAgoraMs] = useState(() => Date.now());
  const doRetrato = etiquetaDoML?.trabalho ?? null;
  const trabalhoNaTela = acompanhado?.venda === id && acompanhado.trabalho?.id === doRetrato?.id ? acompanhado.trabalho : doRetrato;
  const trabalhoVivo = ["PENDENTE", "IMPRIMINDO"].includes(trabalhoNaTela?.situacao);
  const passoDaEtiqueta = passo("imprimirEtiqueta");
  const segundosDesdeOClique = trabalhoNaTela ? Math.max(0, (agoraMs - new Date(trabalhoNaTela.criadoEm).getTime()) / 1000) : 0;
  // O fim de um trabalho antigo (de ontem, ja resolvido pelo PDF) nao volta a assustar: com o passo feito, so o vivo aparece.
  const linhaDaImpressao =
    canal === "MERCADO_LIVRE" && (trabalhoVivo || passoDaEtiqueta?.estado !== "feito") ? estadoDaImpressaoDireta(trabalhoNaTela, segundosDesdeOClique) : null;

  const idDoVivo = trabalhoVivo ? trabalhoNaTela.id : null;
  useEffect(() => {
    if (!idDoVivo) return undefined;
    const daVenda = id;
    let ligado = true;
    let relogio = null;
    // Um `setTimeout` por vez, nunca `setInterval`: as acoes do Next andam em fila, e com a rede lenta uma pergunta por
    // segundo sem esperar a anterior empilharia chamadas (o bipe e os passos ficariam atras delas). A proxima pergunta so
    // sai 1 s depois da resposta.
    const perguntar = async () => {
      let resposta;
      try {
        resposta = await estadoDaEtiquetaAcao(daVenda);
      } catch {
        resposta = null; // Sem rede: pergunta de novo no proximo segundo.
      }
      // A venda trocou ou a janela fechou enquanto a pergunta voava: a resposta e de outra venda.
      if (!ligado || !montado.current || idAtual.current !== daVenda) return;
      setAgoraMs(Date.now());
      if (resposta?.conferencia) {
        setAcompanhado(null);
        aoMudar(resposta.conferencia);
      } else if (resposta?.trabalho) setAcompanhado({ venda: daVenda, trabalho: resposta.trabalho });
      relogio = window.setTimeout(perguntar, 1000);
    };
    relogio = window.setTimeout(perguntar, 1000);
    return () => {
      ligado = false;
      window.clearTimeout(relogio);
    };
  }, [id, idDoVivo, aoMudar]);

  function imprimirDireto() {
    agir("imprimirEtiqueta", () => imprimirEtiquetaDiretoAcao(id), (resposta) => {
      setAcompanhado(null);
      // O relogio da linha parte do clique (senao, parado desde a abertura, ja passaria dos 30 s).
      setAgoraMs(new Date().getTime());
      // A recusa da impressao direta (programa caiu, etiqueta fora de 10x15) ainda deixa o PDF de hoje como saida.
      if (!resposta.ok && resposta.abrirPdf) setErro({ texto: resposta.erro ?? FALHA, abrirPdf: true });
    });
  }

  function cancelarImpressao() {
    agir("cancelarEtiqueta", () => cancelarEtiquetaAcao(id), () => setAcompanhado(null));
  }

  const imprimirEtiqueta = modoDireto ? imprimirDireto : abrirPdfDaEtiqueta;

  function gerarEtiqueta() {
    agir("gerarEtiqueta", () => prepararEtiquetaAcao(id), (resposta) => {
      // A compra segue na janela de compra do frete: valor e saldo antes de gastar.
      const envio = resposta.conferencia?.envioDoRise;
      if (resposta.ok && envio?.id === resposta.envioId) {
        setCompra(envio);
        return "ficar";
      }
      if (resposta.ok) setErro({ texto: "Abra o envio na tela da venda para comprar a etiqueta.", link: `/pedidos/${conferencia.pedidoId}?aba=envio` });
    });
  }

  // Depois da janela de compra o envio mudou (comprado, ou o pacote conferido de novo): o retrato e relido SEM gravar. Pelo
  // abrirConferencia (que alinha com a venda), uma venda mudada reabria a conferencia concluida e soltava a embalagem.
  function fecharCompra() {
    setCompra(null);
    agir("reler", () => lerConferenciaAcao(id));
  }

  useEscNaCapturaSe(Boolean(compra));

  // A janela de compra nao pega o foco sozinha; sem isto o foco ficava no campo de bipe, atras dela.
  useEffect(() => {
    if (compra) blocoRef?.current?.querySelector('[aria-label="Comprar etiqueta"] select, [aria-label="Comprar etiqueta"] button')?.focus();
  }, [compra, blocoRef]);

  const fecharJanela = () => {
    setJanela(null);
    aoVoltarAoBipe?.();
  };

  const textos = textosDoCanal(canal);
  const comMenuDaNota = opcoesDaNota(passo("gerarNF"), { canal, nota });
  // O erro da nota aparece mesmo com o passo fechado pela trava (revisao final, I-1): so o botao de retomar segue a trava.
  const erroDaNota = passo("gerarNF")?.erro ?? (passo("gerarNF")?.estado === "aberto" ? passo("gerarNF").detalhe : null);
  const avisoEmail = passo("gerarNF")?.estado === "feito" ? avisoDoEmail(nota) : null;

  // Funcoes, nao componentes: um componente declarado aqui dentro seria outro a cada render e remontaria o botao.
  function acaoDoPasso(p) {
    const girando = agindo === p.id;
    const principal = destaque === p.id;
    const estilo = principal ? BOTAO_PRINCIPAL : BOTAO_SECUNDARIO;
    const aoClicar = {
      gerarNF: () => setJanela("gerarNF"),
      imprimirNF: () => imprimir("imprimirNF", () => imprimirNotaAcao(id)),
      gerarEtiqueta,
      imprimirEtiqueta,
    }[p.id];

    if (p.estado === "feito") {
      return (
        <span className="inline-flex min-h-9 items-center gap-1.5" title={titulosDoFeito(p, conferencia)}>
          <CircleCheck size={16} aria-hidden="true" className="shrink-0 text-emerald-700" />
          <span className="font-semibold">{p.rotulo}</span>
          {p.detalhe && <span className="text-suave tabular-nums">· {p.detalhe}</span>}
        </span>
      );
    }
    if (p.estado === "esperando") {
      return (
        <span className="inline-flex min-h-9 items-center gap-1.5">
          <Loader2 size={16} aria-hidden="true" className="shrink-0 animate-spin text-amber-700" />
          <span className="font-semibold">{p.rotulo}</span>
          <span className="text-amber-800">· {p.detalhe ?? "Aguardando a Sefaz."}</span>
          <button type="button" onMouseDown={naoRoubarFoco} onClick={() => agir("atualizar", () => atualizarNotaAcao(id))} disabled={ocupado} className={BOTAO_DISCRETO}>
            {agindo === "atualizar" && <Loader2 size={14} aria-hidden="true" className="animate-spin" />}
            Atualizar
          </button>
          {/* A Sefaz pode ter rejeitado e o Bling ter voltado a nota a pendente: o Gerar reenvia ESTA nota, nunca cria outra. */}
          {p.podeReenviar && (
            <button type="button" onMouseDown={naoRoubarFoco} onClick={() => agir("gerarNF", () => emitirNotaAcao(id))} disabled={ocupado} title="Reenvia esta mesma nota à Sefaz" className={BOTAO_DISCRETO}>
              {agindo === "gerarNF" && <Loader2 size={14} aria-hidden="true" className="animate-spin" />}
              Enviar de novo
            </button>
          )}
        </span>
      );
    }
    if (p.estado === "incerta") {
      return (
        <button type="button" onMouseDown={naoRoubarFoco} onClick={() => agir("atualizar", () => atualizarNotaAcao(id))} disabled={ocupado} title={p.detalhe} className={estilo}>
          {agindo === "atualizar" ? <Loader2 size={15} aria-hidden="true" className="animate-spin" /> : <TriangleAlert size={15} aria-hidden="true" />}
          Verificar
        </button>
      );
    }
    if (p.estado === "fechado") {
      return (
        <>
          <button type="button" disabled title={p.motivo} aria-label={`${p.rotulo}: ${p.motivo ?? ""}`} className="inline-flex h-9 cursor-not-allowed items-center gap-1.5 rounded-md px-2 text-sm font-medium text-suave">
            <Circle size={14} aria-hidden="true" className="shrink-0" />
            {p.rotulo}
          </button>
          {/* Fechado pelo estado do envio no ML: reler o pedido e o envio e o que destrava (o motivo vai no title). */}
          {podeAtualizarEtiqueta(p, { canal }) && (
            <button type="button" onMouseDown={naoRoubarFoco} onClick={() => agir("atualizarEtiqueta", () => buscarNotaAcao(id))} disabled={ocupado} title={`${p.motivo ?? ""} Relê o pedido e o envio no Mercado Livre.`.trim()} className={BOTAO_DISCRETO}>
              {agindo === "atualizarEtiqueta" && <Loader2 size={14} aria-hidden="true" className="animate-spin" />}
              Atualizar
            </button>
          )}
        </>
      );
    }
    return (
      <button type="button" onMouseDown={naoRoubarFoco} onClick={aoClicar} disabled={ocupado} className={estilo}>
        {girando && <Loader2 size={15} aria-hidden="true" className="animate-spin" />}
        {p.rotulo}
      </button>
    );
  }

  function extraDoPasso(p) {
    if (p.id === "gerarNF") {
      const itens = [
        ...comMenuDaNota.map((opcao) =>
          opcao === "buscarNota"
            ? { rotulo: "Buscar nota", aoClicar: () => agir("buscarNota", () => buscarNotaAcao(id), (r) => r.ok && !r.achou && setAviso("Nenhuma nota autorizada no canal.")) }
            : opcao === "informarNota"
              ? { rotulo: "Informar nota", aoClicar: () => setJanela("informarNota") }
              : opcao === "semNotaNoBling"
                ? { rotulo: textos.semNotaMenu, aoClicar: () => setJanela("semNotaNoBling") }
                : { rotulo: "Reenviar e-mail", aoClicar: reenviarEmail },
        ),
      ];
      return (
        <>
          {/* Opcional no ML (a nota nao e passo): so abre o PDF da nota, sem gravar impressao. */}
          {mostraImprimirNotaDoML(canal, p, nota) && (
            <a href={`/api/pedidos/${conferencia.pedidoId}/nf?tipo=pdf`} target="_blank" rel="noreferrer" onMouseDown={naoRoubarFoco} title="Abrir o PDF da nota do Mercado Livre" className={BOTAO_DISCRETO}>
              <Printer size={14} aria-hidden="true" /> Imprimir NF
            </a>
          )}
          {p.estado === "feito" && nota?.noBling && (
            <a href={nota.noBling} target="_blank" rel="noreferrer" onMouseDown={naoRoubarFoco} title="Nota emitida não se desfaz no Rise: cancele no painel do Bling." className={BOTAO_DISCRETO}>
              <ExternalLink size={14} aria-hidden="true" /> Abrir no Bling
            </a>
          )}
          {itens.length > 0 && <MenuDoPasso rotulo="Mais ações da nota" itens={itens} ocupado={ocupado} />}
        </>
      );
    }
    // Modo direto: o PDF de hoje continua a um clique, no menu do passo (impressora sem papel, programa que caiu).
    const menuDoPdf =
      p.id === "imprimirEtiqueta" && modoDireto && (p.estado === "aberto" || p.estado === "feito") ? (
        <MenuDoPasso rotulo="Mais ações da etiqueta" itens={[{ rotulo: "Abrir o PDF", aoClicar: abrirPdfDaEtiqueta }]} ocupado={ocupado} />
      ) : null;
    if (p.estado === "feito" && (p.id === "imprimirNF" || (p.id === "imprimirEtiqueta" && !conferencia.etiquetaManual))) {
      const nome = p.id === "imprimirNF" ? "a nota" : "a etiqueta";
      return (
        <>
          <button
            type="button"
            onMouseDown={naoRoubarFoco}
            onClick={() => (p.id === "imprimirNF" ? imprimir(p.id, () => imprimirNotaAcao(id)) : imprimirEtiqueta())}
            disabled={ocupado}
            aria-label={`Imprimir ${nome} de novo`}
            title={`Imprimir ${nome} de novo`}
            className={BOTAO_ICONE}
          >
            {agindo === p.id ? <Loader2 size={15} aria-hidden="true" className="animate-spin" /> : <Printer size={15} aria-hidden="true" />}
          </button>
          {menuDoPdf}
        </>
      );
    }
    if (menuDoPdf) return menuDoPdf;
    if (p.id === "gerarEtiqueta") {
      if (p.estado === "feito" && conferencia.etiquetaManual) {
        return (
          <button type="button" onMouseDown={naoRoubarFoco} onClick={() => agir("tirarEtiqueta", () => tirarEtiquetaInformadaAcao(id))} disabled={ocupado} aria-label="Desfazer a etiqueta informada" className={BOTAO_DISCRETO}>
            Desfazer
          </button>
        );
      }
      if (podeInformarEtiqueta(p, { canal, comoVai })) return <MenuDoPasso rotulo="Mais ações da etiqueta" itens={[{ rotulo: "Informar etiqueta", aoClicar: () => setJanela("informarEtiqueta") }]} ocupado={ocupado} />;
    }
    return null;
  }

  function reenviarEmail() {
    agir("reenviarEmail", () => reenviarEmailDaNotaAcao(id), (r) => r.ok && setAviso(r.mensagem ?? "E-mail enviado ao cliente."));
  }

  return (
    <div ref={blocoRef} className="space-y-1.5 text-sm">
      {etapa === "etiqueta" && mostraComoVai(canal) && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span id={`como-vai-${id}`} className="font-semibold">
            Como vai:
          </span>
          <div role="radiogroup" aria-labelledby={`como-vai-${id}`} className="inline-flex overflow-hidden rounded-md border border-borda bg-superficie text-sm">
            {COMO_VAI_NA_TELA.map((opcao) => (
              <label
                key={opcao.valor}
                onMouseDown={naoRoubarFoco}
                title={opcao.valor === comoVai && !conferencia.comoVaiPor ? "Sugerido pela forma de envio da venda" : undefined}
                className={`flex min-h-9 cursor-pointer items-center px-3 font-medium whitespace-nowrap transition-colors has-[:disabled]:cursor-not-allowed has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-acento has-[:focus-visible]:ring-inset ${
                  comoVai === opcao.valor ? "bg-acento text-white" : "text-texto hover:bg-fundo"
                }`}
              >
                <input
                  type="radio"
                  name={`como-vai-${id}`}
                  value={opcao.valor}
                  checked={comoVai === opcao.valor}
                  disabled={ocupado}
                  onChange={() => agir("comoVai", () => escolherComoVaiAcao(id, opcao.valor))}
                  className="sr-only"
                />
                {opcao.rotulo}
              </label>
            ))}
          </div>
          {agindo === "comoVai" && <Loader2 size={15} aria-label="Gravando" className="animate-spin text-emerald-800" />}
        </div>
      )}

      <ol aria-label={etapa === "nota" ? "Nota fiscal" : "Etiqueta de envio"} className="flex flex-wrap items-center gap-x-1 gap-y-1">
        {daEtapa.map((p, i) => (
          <li key={p.id} className="flex items-center gap-1">
            {i > 0 && <ChevronRight size={16} aria-hidden="true" className="mx-0.5 shrink-0 text-suave/60" />}
            {acaoDoPasso(p)}
            {extraDoPasso(p)}
          </li>
        ))}
      </ol>

      {/* Nada a clicar: o motivo a vista (o botao apagado tambem o traz no `title`). */}
      {!destaque && !daEtapa.some((p) => p.estado === "esperando") && daEtapa.find((p) => p.estado === "fechado")?.motivo && <p className="text-suave">{daEtapa.find((p) => p.estado === "fechado").motivo}</p>}
      {etapa === "nota" && passo("gerarNF")?.estado === "incerta" && (
        <p className="flex items-center gap-1.5 text-sm text-amber-800">
          <TriangleAlert size={14} aria-hidden="true" className="shrink-0" />
          <span className="truncate">{passo("gerarNF").detalhe}</span>
        </p>
      )}
      {etapa === "nota" && erroDaNota && (
        <p role="alert" className="flex items-center gap-2 text-sm font-medium text-red-700">
          <span className="min-w-0 truncate" title={erroDaNota}>
            {erroDaNota}
          </span>
          {mostraLinkDoFaturador(canal, erroDaNota) && (
            <a href={LINK_DO_FATURADOR_ML} target="_blank" rel="noreferrer" className="inline-flex shrink-0 items-center gap-1 font-semibold underline underline-offset-2 hover:text-red-900">
              <ExternalLink size={14} aria-hidden="true" /> Abrir o faturador do Mercado Livre
            </a>
          )}
        </p>
      )}
      {etapa === "nota" && avisoEmail && (
        <p className="flex items-center gap-1.5 text-sm text-amber-800">
          <Mail size={14} aria-hidden="true" className="shrink-0" />
          <span className="min-w-0 truncate" title={avisoEmail}>
            {avisoEmail}
          </span>
          <button type="button" onMouseDown={naoRoubarFoco} onClick={reenviarEmail} disabled={ocupado} className="inline-flex min-h-9 shrink-0 items-center gap-1 rounded px-2 font-semibold text-amber-900 transition-colors hover:bg-amber-100 disabled:opacity-50">
            {agindo === "reenviarEmail" && <Loader2 size={14} aria-hidden="true" className="animate-spin" />}
            Reenviar e-mail
          </button>
        </p>
      )}
      {etapa === "etiqueta" && linhaDaImpressao && (
        <p
          role={linhaDaImpressao.tom === "erro" ? "alert" : "status"}
          className={`flex items-center gap-1.5 text-sm ${linhaDaImpressao.tom === "erro" ? "font-medium text-red-700" : linhaDaImpressao.tom === "aviso" ? "text-amber-800" : "text-emerald-800"}`}
        >
          {linhaDaImpressao.tom === "neutro" ? <Loader2 size={14} aria-hidden="true" className="shrink-0 animate-spin" /> : <TriangleAlert size={14} aria-hidden="true" className="shrink-0" />}
          <span className="min-w-0 truncate" title={linhaDaImpressao.texto}>
            {linhaDaImpressao.texto}
          </span>
          {/* Os botoes nao encolhem: quem cede espaco e o texto (truncado, inteiro no title). */}
          {linhaDaImpressao.acoes.includes("cancelar") && (
            <button type="button" onMouseDown={naoRoubarFoco} onClick={cancelarImpressao} disabled={ocupado} className={`${BOTAO_DISCRETO} shrink-0 whitespace-nowrap`}>
              {agindo === "cancelarEtiqueta" && <Loader2 size={14} aria-hidden="true" className="animate-spin" />}
              Cancelar
            </button>
          )}
          {linhaDaImpressao.acoes.includes("imprimirDeNovo") && (
            <button type="button" onMouseDown={naoRoubarFoco} onClick={imprimirEtiqueta} disabled={ocupado} className={`${BOTAO_DISCRETO} shrink-0 whitespace-nowrap`}>
              Imprimir de novo
            </button>
          )}
          {linhaDaImpressao.acoes.includes("abrirPdf") && (
            <button type="button" onMouseDown={naoRoubarFoco} onClick={abrirPdfDaEtiqueta} disabled={ocupado} className={`${BOTAO_DISCRETO} shrink-0 whitespace-nowrap`}>
              <ExternalLink size={14} aria-hidden="true" /> Abrir o PDF
            </button>
          )}
        </p>
      )}
      {erro && (
        <p role="alert" className="flex flex-wrap items-center gap-x-2 text-sm font-medium text-red-700">
          {erro.texto}
          {erro.link && (
            <a href={erro.link} target="_blank" rel="noreferrer" className="font-semibold underline underline-offset-2 hover:text-red-900">
              Abrir a cotação
            </a>
          )}
          {erro.abrirPdf && (
            <button type="button" onMouseDown={naoRoubarFoco} onClick={abrirPdfDaEtiqueta} disabled={ocupado} className={BOTAO_DISCRETO}>
              <ExternalLink size={14} aria-hidden="true" /> Abrir o PDF
            </button>
          )}
        </p>
      )}
      {aviso && (
        <p role="status" className="text-sm text-emerald-800">
          {aviso}
        </p>
      )}

      {janela === "gerarNF" && (
        <ConfirmarNota
          conferencia={conferencia}
          pergunta={textos.confirmarNota}
          aoCancelar={fecharJanela}
          aoConfirmar={() => {
            setJanela(null);
            agir("gerarNF", () => emitirNotaAcao(id));
          }}
        />
      )}
      {janela === "semNotaNoBling" && (
        <ConfirmarSemNota
          textos={textos}
          aoCancelar={fecharJanela}
          aoConfirmar={() => {
            setJanela(null);
            agir("semNotaNoBling", () => confirmarSemNotaNoCanalAcao(id), (r) => r.ok && r.achou && setAviso(textos.apareceu));
          }}
        />
      )}
      {janela === "informarNota" && (
        <JanelaInformarNota
          aoEnviar={(dados) => chamar("informarNota", () => informarNotaAcao(id, dados))}
          aoFechar={(resposta) => {
            if (resposta?.aviso) setAviso(resposta.aviso);
            fecharJanela();
          }}
        />
      )}
      {janela === "informarEtiqueta" && <JanelaInformarEtiqueta aoEnviar={(dados) => chamar("informarEtiqueta", () => informarEtiquetaAcao(id, dados))} aoFechar={fecharJanela} />}
      {compra && <JanelaDeCompra envio={compra} caixas={conferencia.embalagens ?? []} chaveDaNota={nota?.chave ?? null} retomar={compra.status === "COMPRANDO"} aoFechar={fecharCompra} aoConcluir={fecharCompra} />}
    </div>
  );
}

/** O `title` do passo feito: quem e quando, quando a conferencia sabe. */
function titulosDoFeito(p, conferencia) {
  const nota = conferencia.nota ?? {};
  if (p.id === "gerarNF") return quemQuando(nota.por, nota.em);
  if (p.id === "imprimirNF") return quemQuando(nota.impressaPor, nota.impressaEm);
  if (p.id === "gerarEtiqueta" && conferencia.etiquetaManual) {
    const m = conferencia.etiquetaManual;
    return [`Rastreio ${m.rastreio}`, m.transportadora, quemQuando(m.por, m.em)].filter(Boolean).join(" · ");
  }
  if (p.id === "imprimirEtiqueta") return quemQuando(conferencia.etiquetaImpressaPor, conferencia.etiquetaImpressaEm);
  return undefined;
}

/** A janela de compra do frete nao ouve o Esc; enquanto ela esta aberta, o Esc nao chega a janela de conferir (que fecharia por baixo). */
function useEscNaCapturaSe(ligado) {
  useEffect(() => {
    if (!ligado) return undefined;
    // Sem `stopImmediatePropagation`: o OK da conclusao da compra tambem ouve o Esc na captura e precisa recebe-lo.
    const tecla = (evento) => evento.key === "Escape" && evento.stopPropagation();
    window.addEventListener("keydown", tecla, true);
    return () => window.removeEventListener("keydown", tecla, true);
  }, [ligado]);
}

/** O menu ⋮ de um passo: fecha no clique fora e no Esc (parado na captura). */
function MenuDoPasso({ rotulo, itens, ocupado }) {
  const [aberto, setAberto] = useState(false);
  const raiz = useRef(null);
  useEffect(() => {
    if (!aberto) return undefined;
    const fora = (evento) => !raiz.current?.contains(evento.target) && setAberto(false);
    const tecla = (evento) => {
      if (evento.key !== "Escape") return;
      evento.stopPropagation();
      setAberto(false);
    };
    document.addEventListener("mousedown", fora);
    window.addEventListener("keydown", tecla, true);
    return () => {
      document.removeEventListener("mousedown", fora);
      window.removeEventListener("keydown", tecla, true);
    };
  }, [aberto]);

  return (
    <div ref={raiz} className="relative">
      <button type="button" onMouseDown={naoRoubarFoco} onClick={() => setAberto(!aberto)} disabled={ocupado} aria-haspopup="menu" aria-expanded={aberto} aria-label={rotulo} title={rotulo} className={BOTAO_ICONE}>
        <MoreVertical size={16} aria-hidden="true" />
      </button>
      {aberto && (
        <div role="menu" className="absolute top-full left-0 z-20 mt-1 w-44 overflow-hidden rounded-md border border-borda bg-superficie py-1 text-sm text-texto shadow-lg">
          {itens.map((item) => (
            <button
              key={item.rotulo}
              type="button"
              role="menuitem"
              onMouseDown={naoRoubarFoco}
              onClick={() => {
                setAberto(false);
                item.aoClicar();
              }}
              className="block min-h-9 w-full px-3 text-left transition-colors hover:bg-fundo"
            >
              {item.rotulo}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * R19: o leitor de codigo de barras termina cada bipe com Enter, e um bipe logo depois de a janela abrir (ou em rajada)
 * emitiria a nota. Anota a hora em que a janela abriu (ou em que `desde` mudou) e a da ultima tecla, e devolve quem diz se
 * um Enter e deliberado (`enterConfirma`). O clique nao passa por aqui.
 */
function useEnterDeliberado(desde) {
  const marcas = useRef({ abertoEm: null, ultimaTeclaEm: null });
  useEffect(() => {
    marcas.current.abertoEm = Date.now();
  }, [desde]);
  useEffect(() => {
    function tecla(evento) {
      if (evento.key !== "Enter") marcas.current.ultimaTeclaEm = Date.now();
    }
    window.addEventListener("keydown", tecla, true);
    return () => window.removeEventListener("keydown", tecla, true);
  }, []);
  return useCallback(() => {
    const agora = Date.now();
    const deliberado = enterConfirma({ ...marcas.current, agora });
    // Um Enter tambem conta como tecla: dois Enter em rajada nao valem.
    marcas.current.ultimaTeclaEm = agora;
    return deliberado;
  }, []);
}

/**
 * "Conferi no Bling: não há nota" (revisao final, I-5): libera o Gerar depois de um gerar-nfe sem resposta. Se a pessoa se
 * enganar e a nota existir, sai a 2a nota fiscal: o Cancelar tem o foco (o Enter do leitor cai nele) e o texto diz o risco.
 */
function ConfirmarSemNota({ textos, aoConfirmar, aoCancelar }) {
  const cancelarRef = useRef(null);
  const cancelar = useRef(aoCancelar);
  useEffect(() => {
    cancelar.current = aoCancelar;
  });
  useEffect(() => {
    cancelarRef.current?.focus();
    // Esc na captura e parado ali: cancela so esta janela, nao a de conferir.
    function tecla(evento) {
      if (evento.key !== "Escape") return;
      evento.stopPropagation();
      evento.preventDefault();
      cancelar.current();
    }
    window.addEventListener("keydown", tecla, true);
    return () => window.removeEventListener("keydown", tecla, true);
  }, []);
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/40 p-4 text-texto" {...propsDoFundo(aoCancelar)}>
      <section role="alertdialog" aria-modal="true" aria-labelledby="sem-nota-titulo" aria-describedby="sem-nota-texto" className="w-full max-w-sm rounded-lg border border-borda bg-superficie p-5 shadow-2xl">
        <h3 id="sem-nota-titulo" className="font-semibold text-balance">
          {textos.semNotaTitulo}
        </h3>
        <p id="sem-nota-texto" className="mt-1 text-sm text-pretty text-suave">
          {textos.semNotaTexto}
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <button ref={cancelarRef} type="button" onClick={aoCancelar} className="min-h-9 rounded-md px-3 text-sm font-medium text-suave transition-colors hover:bg-fundo hover:text-texto">
            Cancelar
          </button>
          <button type="button" onClick={aoConfirmar} className={BOTAO_PRINCIPAL}>
            Não há nota
          </button>
        </div>
      </section>
    </div>
  );
}

/** A confirmacao do "Gerar NF": o total e os itens que vao na nota. O Enter deliberado confirma (R19), Esc cancela. */
function ConfirmarNota({ conferencia, pergunta, aoConfirmar, aoCancelar }) {
  const confirmarRef = useRef(null);
  const enterDeliberado = useEnterDeliberado("gerarNF");
  const atual = useRef({ aoConfirmar, aoCancelar });
  useEffect(() => {
    atual.current = { aoConfirmar, aoCancelar };
  });
  useEffect(() => {
    confirmarRef.current?.focus();
    function tecla(evento) {
      if (evento.key === "Escape") {
        evento.stopPropagation();
        evento.preventDefault();
        atual.current.aoCancelar();
      } else if (evento.key === "Enter") {
        evento.stopPropagation();
        // O Enter do leitor (rajada, ou logo ao abrir) morre aqui, inclusive o que acionaria o "Gerar NF" focado.
        if (!enterDeliberado()) return evento.preventDefault();
        // Enter deliberado num botao focado e o clique dele (Cancelar ou Gerar NF); fora deles, confirma.
        if (evento.target instanceof HTMLButtonElement) return;
        evento.preventDefault();
        atual.current.aoConfirmar();
      }
    }
    window.addEventListener("keydown", tecla, true);
    return () => window.removeEventListener("keydown", tecla, true);
  }, [enterDeliberado]);

  const linhas = conferencia.linhas ?? [];
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/40 p-4 text-texto" {...propsDoFundo(aoCancelar)}>
      <section role="alertdialog" aria-modal="true" aria-labelledby="gerar-nf-titulo" className="w-full max-w-md rounded-lg border border-borda bg-superficie p-5 shadow-2xl">
        <h3 id="gerar-nf-titulo" className="font-semibold text-balance">
          Gerar a nota da venda {conferencia.numeroDaVenda}?
        </h3>
        {pergunta && <p className="mt-1 text-sm font-medium text-texto">{pergunta}</p>}
        <p className="mt-1 text-sm text-suave tabular-nums">
          Total <strong className="text-texto">{emDinheiro(conferencia.total ?? 0)}</strong> · {linhas.length === 1 ? "1 item" : `${linhas.length} itens`}
        </p>
        <ul className="mt-3 max-h-60 space-y-1 overflow-y-auto border-y border-borda py-2 text-sm">
          {linhas.map((linha) => (
            <li key={linha.chave} className="flex items-baseline gap-2">
              <span className="w-10 shrink-0 text-right font-semibold tabular-nums">{linha.servico ? "—" : `${linha.pedida}×`}</span>
              <span className="shrink-0 font-mono text-xs font-semibold">{linha.codigo || "—"}</span>
              <span className="min-w-0 truncate">{linha.titulo}</span>
            </li>
          ))}
        </ul>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={aoCancelar} className="min-h-9 rounded-md px-3 text-sm font-medium text-suave transition-colors hover:bg-fundo hover:text-texto">
            Cancelar
          </button>
          <button ref={confirmarRef} type="button" onClick={aoConfirmar} className={BOTAO_PRINCIPAL}>
            Gerar NF
          </button>
        </div>
      </section>
    </div>
  );
}

const CAMPO = "mt-1 block w-full rounded-md border border-borda bg-fundo px-2 text-sm outline-none focus:border-acento focus:ring-2 focus:ring-acento/30";

/**
 * "Informar nota": o XML (e o PDF, se houver) da nota emitida onde o Rise nao le. O total diferente do da venda volta com
 * `podeForcar`, e o botao vira "Usar assim mesmo" (a mesma escolha, confirmada).
 */
function JanelaInformarNota({ aoEnviar, aoFechar }) {
  const [erro, setErro] = useState(null);
  const [podeForcar, setPodeForcar] = useState(false);
  const [pendente, iniciar] = useTransition();
  const formRef = useRef(null);
  const fechar = () => !pendente && aoFechar();
  useEscNaCaptura(fechar);
  // R19: o Enter envia o formulario (e, com o total diferente, "Usar assim mesmo"); o do leitor nao pode forcar a nota.
  const enterDeliberado = useEnterDeliberado(podeForcar);
  useEffect(() => {
    function tecla(evento) {
      if (evento.key !== "Enter" || enterDeliberado()) return;
      evento.stopPropagation();
      evento.preventDefault();
    }
    window.addEventListener("keydown", tecla, true);
    return () => window.removeEventListener("keydown", tecla, true);
  }, [enterDeliberado]);

  function enviar(evento) {
    evento.preventDefault();
    const dados = new FormData(formRef.current);
    if (podeForcar) dados.set("forcarValor", "1");
    iniciar(async () => {
      const resposta = await aoEnviar(dados);
      if (resposta.ok) return aoFechar(resposta);
      setErro(resposta.erro ?? FALHA);
      setPodeForcar(Boolean(resposta.podeForcar));
    });
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/40 p-4 text-texto" {...propsDoFundo(fechar)}>
      <form
        ref={formRef}
        onSubmit={enviar}
        onChange={() => {
          setErro(null);
          setPodeForcar(false);
        }}
        role="dialog"
        aria-modal="true"
        aria-labelledby="informar-nota-titulo"
        className="w-full max-w-md space-y-3 rounded-lg border border-borda bg-superficie p-5 shadow-2xl"
      >
        <h3 id="informar-nota-titulo" className="font-semibold">
          Informar nota
        </h3>
        <label className="block text-sm font-semibold">
          XML da nota
          <input name="xml" type="file" accept=".xml,application/xml,text/xml" required autoFocus className={`${CAMPO} py-1.5 font-normal`} />
        </label>
        <label className="block text-sm font-semibold">
          PDF da nota <span className="font-normal text-suave">(opcional)</span>
          <input name="pdf" type="file" accept=".pdf,application/pdf" className={`${CAMPO} py-1.5 font-normal`} />
        </label>
        {erro && (
          <p role="alert" className="text-sm font-medium text-red-700">
            {erro}
          </p>
        )}
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={fechar} className="min-h-9 rounded-md px-3 text-sm font-medium text-suave transition-colors hover:bg-fundo hover:text-texto">
            Cancelar
          </button>
          <button type="submit" disabled={pendente} className={BOTAO_PRINCIPAL}>
            {pendente && <Loader2 size={15} aria-hidden="true" className="animate-spin" />}
            {podeForcar ? "Usar assim mesmo" : "Informar nota"}
          </button>
        </div>
      </form>
    </div>
  );
}

/** "Informar etiqueta": a comprada fora do Rise (rastreio e transportadora), ja impressa la. */
function JanelaInformarEtiqueta({ aoEnviar, aoFechar }) {
  const [erro, setErro] = useState(null);
  const [pendente, iniciar] = useTransition();
  const fechar = () => !pendente && aoFechar();
  useEscNaCaptura(fechar);

  function enviar(evento) {
    evento.preventDefault();
    const dados = new FormData(evento.currentTarget);
    iniciar(async () => {
      const resposta = await aoEnviar({ rastreio: String(dados.get("rastreio") ?? ""), transportadora: String(dados.get("transportadora") ?? "") });
      if (resposta.ok) return aoFechar();
      setErro(resposta.erro ?? FALHA);
    });
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/40 p-4 text-texto" {...propsDoFundo(fechar)}>
      <form onSubmit={enviar} onChange={() => setErro(null)} role="dialog" aria-modal="true" aria-labelledby="informar-etiqueta-titulo" className="w-full max-w-sm space-y-3 rounded-lg border border-borda bg-superficie p-5 shadow-2xl">
        <h3 id="informar-etiqueta-titulo" className="font-semibold">
          Informar etiqueta
        </h3>
        <label className="block text-sm font-semibold">
          Código de rastreio
          <input name="rastreio" required maxLength={60} autoFocus autoComplete="off" spellCheck={false} className={`${CAMPO} h-9 font-mono font-normal`} />
        </label>
        <label className="block text-sm font-semibold">
          Transportadora <span className="font-normal text-suave">(opcional)</span>
          <input name="transportadora" maxLength={60} autoComplete="off" className={`${CAMPO} h-9 font-normal`} />
        </label>
        <label className="flex min-h-9 items-center gap-2 text-sm">
          <input name="impressa" type="checkbox" required className="size-4 accent-acento" />A etiqueta já está impressa
        </label>
        {erro && (
          <p role="alert" className="text-sm font-medium text-red-700">
            {erro}
          </p>
        )}
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={fechar} className="min-h-9 rounded-md px-3 text-sm font-medium text-suave transition-colors hover:bg-fundo hover:text-texto">
            Cancelar
          </button>
          <button type="submit" disabled={pendente} className={BOTAO_PRINCIPAL}>
            {pendente && <Loader2 size={15} aria-hidden="true" className="animate-spin" />}
            Informar etiqueta
          </button>
        </div>
      </form>
    </div>
  );
}
