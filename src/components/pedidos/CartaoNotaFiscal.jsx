"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Download, FileText, Loader2, Mail, Printer } from "lucide-react";

import { emitirNotaAcao, reenviarEmailDaNotaAcao } from "@/app/pedidos/conferencia/acoes";
import SecaoDoAnuncio from "@/components/anuncios/ml/SecaoDoAnuncio";
import { NOTA_AUTORIZADA } from "@/lib/conferencia/passos";
import { avisoDoEmail } from "@/lib/conferencia/telaDosPassos";
import { propsDoFundo } from "@/lib/fundoDaJanela";
import { listaDeEmails } from "@/lib/pedidos/extras";

import { Travado } from "./ExtrasDaVenda";
import { dataCompleta, NOME_DO_CANAL } from "./formato";
import { JanelaCancelarNota } from "./JanelasDaLinha";
import PassosEmLinha from "./PassosEmLinha";
import { PERIGOSO, PRINCIPAL, SECUNDARIO } from "./StatusDoEnvio";
import { useCampoDaVenda, useVendaAberta } from "./VendaAberta";

const CAMPO = "w-full rounded-md border border-borda bg-superficie px-2.5 py-1.5 text-sm outline-none transition-colors focus:border-acento disabled:bg-fundo disabled:text-suave";
const ROTULO = "mb-1 block text-xs font-medium text-suave";
const estadoDaNota = (nf) => {
  const status = String(nf?.status ?? "").toLowerCase();
  if (!nf) return "sem";
  if (/cancel/.test(status)) return "cancelada";
  if (/reje|rejected|deneg/.test(status)) return "rejeitada";
  // O Bling chama a autorizada de "emitida_danfe" depois que o DANFE sai (25/12/2026: ela aparecia so como Emitida).
  if (NOTA_AUTORIZADA.has(status)) return "autorizada";
  return "emitida";
};
const temArquivo = (nf, tipo) => (tipo === "pdf" ? Boolean(nf?.urlPdf) : Boolean(nf?.urlXml) || /^https?:\/\//i.test(String(nf?.xml ?? "")));

/** Os e-mails que recebem o XML e o DANFE: pre-preenchidos pelo cadastro, o digitado vale so para esta venda. */
function EmailsDaNota({ pedido, podeEditar }) {
  const [texto, mudar, mudou] = useCampoDaVenda("emailsNf", pedido.emailsDaNota?.texto ?? "");
  const invalido = listaDeEmails(texto).invalidos[0] ?? null;
  return (
    <div className="min-w-0 flex-1">
      <label htmlFor="emails-da-nota" className={ROTULO}>
        E-mails para receber o XML e o DANFE
      </label>
      <input
        id="emails-da-nota"
        value={texto}
        maxLength={600}
        disabled={!podeEditar}
        title={podeEditar ? "Vários e-mails separados por ponto e vírgula. O digitado aqui vale só para esta venda." : "Sem permissão para editar a venda"}
        onChange={(evento) => {
          const errado = listaDeEmails(evento.target.value).invalidos[0];
          mudar(evento.target.value, errado ? `E-mail inválido para a nota: ${errado}` : null);
        }}
        placeholder="financeiro@cliente.com.br; compras@cliente.com.br"
        aria-invalid={Boolean(invalido)}
        className={`${CAMPO} ${invalido ? "border-red-400" : ""}`}
      />
      {invalido && <p className="mt-1 text-xs text-red-600">E-mail inválido: {invalido}</p>}
      {!mudou && !pedido.emailsDaNota?.digitado && texto && <p className="mt-1 text-xs text-suave">Do cadastro do cliente.</p>}
    </div>
  );
}

/** A chave "Sem NF" (pedido do dono em 25/12/2026): a venda sai sem nota e o imposto nao entra no lucro. */
function ChaveSemNf({ ligado, motivo = null, aoMudar }) {
  return (
    <label className={`inline-flex items-center gap-2 text-sm ${motivo ? "cursor-not-allowed text-suave" : "cursor-pointer"}`} title={motivo ?? "Venda sem nota fiscal: o imposto sai da conta do lucro"}>
      <button
        type="button"
        role="switch"
        aria-checked={ligado}
        aria-label="Venda sem nota fiscal"
        disabled={Boolean(motivo)}
        onClick={() => aoMudar(!ligado)}
        className={`relative h-6 w-11 shrink-0 rounded-full transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-acento focus-visible:ring-offset-1 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 ${ligado ? "bg-emerald-600" : "bg-slate-300"}`}
      >
        <span className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow-sm transition-transform duration-150 ${ligado ? "translate-x-5" : ""}`} />
      </button>
      Sem NF
    </label>
  );
}

/**
 * O cartao Nota fiscal da venda (desenho aprovado pelo dono em 24/12/2026: "tem que ter um card específico apenas para NF
 * com opção de gerar NF e cancelar NF"). Em cima, o que vai na nota (`campos`: a OC, as observacoes, vindos do formulario
 * da venda nova ou editavel; na venda travada, o texto) e os e-mails que recebem o XML e o DANFE, com o "Enviar NF ao
 * cliente". Embaixo, "Status da nota" (Emitida, Autorizada, Enviada ao cliente) e, a direita, a acao da vez: "Emitir NF"
 * antes; "Cancelar NF", "Baixar XML" e "Imprimir DANFE" depois.
 *
 * A emissao e o e-mail usam as acoes da conferencia de vendas (mesmas travas e regras): a venda precisa estar conferida.
 * A API do Bling nao cancela nota (so o painel, com o motivo): o "Cancelar NF" leva a nota no painel do Bling.
 * `pedido` nulo = a venda nova, que ainda nao existe: a chave "Sem NF" dela e do formulario (`semNfDaVendaNova`).
 */
export default function CartaoNotaFiscal({ pedido = null, campos = null, pode = {}, travaDosCampos = null, semNfDaVendaNova = null, className = "" }) {
  const router = useRouter();
  const [janela, setJanela] = useState(null); // emitir | email | cancelar
  const [erro, setErro] = useState(null);
  const [aviso, setAviso] = useState(null);
  const emailPendente = Boolean(useVendaAberta()?.pendentes.emailsNf);
  const [semNfDaVenda, mudarSemNf] = useCampoDaVenda("semNf", Boolean(pedido?.semNf));
  const [ocupado, iniciar] = useTransition();

  const nf = pedido?.nf ?? null;
  const estado = estadoDaNota(nf);
  const conferencia = pedido?.conferencia ?? null;
  const nota = conferencia?.nota ?? null;
  const enviada = String(nota?.emailResultado ?? "") === "ENVIADO";
  const erroDaEmissao = estado === "sem" ? (nota?.erro ?? null) : null;
  const passos = [
    { rotulo: erroDaEmissao ? "Não emitida" : "Emitida", feito: estado !== "sem" || Boolean(erroDaEmissao), vermelho: Boolean(erroDaEmissao), detalhe: nf?.emitidaEm ? dataCompleta(nf.emitidaEm) : null },
    {
      rotulo: estado === "cancelada" ? "Cancelada" : estado === "rejeitada" ? "Rejeitada" : "Autorizada",
      feito: ["autorizada", "cancelada", "rejeitada"].includes(estado),
      vermelho: estado === "cancelada" || estado === "rejeitada",
      detalhe: nf?.numero ? `nº ${nf.numero}` : null,
    },
    { rotulo: "Enviada ao cliente", feito: estado === "autorizada" && enviada, detalhe: enviada && nota?.emailEm ? dataCompleta(nota.emailEm) : null },
  ];

  const canal = pedido?.origem;
  const conferida = conferencia?.situacao === "CONCLUIDA" && Boolean(conferencia?.id);
  const podeEmitirDeNovo = estado === "sem" || estado === "cancelada" || estado === "rejeitada";
  const semNf = semNfDaVendaNova
    ? { ligado: semNfDaVendaNova.ligado, motivo: semNfDaVendaNova.bloqueado ? "Só para leitura" : null, aoMudar: semNfDaVendaNova.aoMudar }
    : canal === "BLING" && podeEmitirDeNovo
      ? { ligado: semNfDaVenda, motivo: pode.editar ? null : "Sem permissão para editar a venda", aoMudar: mudarSemNf }
      : null;
  const motivoDeNaoEmitir = semNf?.ligado
    ? "Venda marcada como Sem NF"
    : !pedido
    ? "Disponível depois de confirmar a venda"
    : !pode.emitirNF
      ? "Sem permissão para emitir nota fiscal"
      : pedido.status === "CANCELADO"
        ? "Venda cancelada."
        : canal === "LOJA_INTEGRADA"
          ? "A nota da Loja Integrada é emitida lá; o Rise só mostra."
          : !conferida
            ? "Venda não conferida: passe pelo Conferir vendas antes de emitir a nota."
            : null;

  const destinatarios = listaDeEmails(pedido?.emailsDaNota?.texto ?? "").validos;
  const motivoDeNaoEnviar = !pedido
    ? "Disponível depois de confirmar a venda"
    : canal === "MERCADO_LIVRE"
      ? "O Mercado Livre envia a nota ao comprador."
      : estado !== "autorizada"
        ? "Disponível depois da nota autorizada"
        : !conferida
          ? "Venda não conferida: o envio da nota usa a conferência da venda."
          : !pode.conferir
            ? "Sem permissão para enviar a nota (conferir vendas)"
            : emailPendente
              ? "Salve os e-mails antes de enviar"
              : destinatarios.length === 0
                ? "Informe ao menos um e-mail"
                : null;

  function agir(acao, depois = () => {}) {
    setErro(null);
    setAviso(null);
    setJanela(null);
    iniciar(async () => {
      const resposta = await acao().catch(() => null);
      if (!resposta?.ok) setErro(resposta?.erro ?? "Não foi possível concluir.");
      else depois(resposta);
      router.refresh();
    });
  }

  const linhaDaNota = pedido ? { nf: { numero: nf?.numero ?? null, noBling: pedido.nfNoBling ?? nota?.noBling ?? null }, numeroDaVenda: pedido.numeroDaVenda, cliente: pedido.cliente, nomeDoComprador: pedido.nomeDoComprador } : null;
  const motivoDeNaoCancelar = !linhaDaNota?.nf.noBling ? `Esta nota é cancelada no emissor (${NOME_DO_CANAL[nf?.origem] ?? NOME_DO_CANAL[canal] ?? "canal"}).` : !pode.emitirNF ? "Sem permissão para cancelar nota fiscal" : null;
  const avisoEmail = estado === "autorizada" && !enviada ? avisoDoEmail(nota) : null;

  return (
    <SecaoDoAnuncio
      titulo="Nota fiscal"
      className={className}
      ajuda="As observações saem na nota fiscal. A nota autorizada vai por e-mail ao cliente com o XML e o DANFE. A emissão usa a conferência da venda; o cancelamento é feito no painel do Bling, que pede o motivo."
      acao={travaDosCampos ? <Travado motivo={travaDosCampos} /> : null}
    >
      {campos}
      <div className={`flex flex-wrap items-end gap-3 ${campos ? "mt-3" : ""}`}>
        {pedido && pedido.emailsDaNota ? (
          <EmailsDaNota pedido={pedido} podeEditar={Boolean(pode.editar)} />
        ) : (
          <div className="min-w-0 flex-1">
            <span className={ROTULO}>E-mails para receber o XML e o DANFE</span>
            <input disabled value="" readOnly title={pedido ? "Sem permissão para ver os dados pessoais do cliente" : "Disponível depois de confirmar a venda: vem do cadastro do cliente"} placeholder={pedido ? "Restrito" : "Vem do cadastro do cliente, depois de confirmar"} className={CAMPO} />
          </div>
        )}
        <button type="button" onClick={() => setJanela("email")} disabled={Boolean(motivoDeNaoEnviar) || ocupado} title={motivoDeNaoEnviar ?? "Envia o XML e o DANFE aos e-mails ao lado; pergunta antes"} className={SECUNDARIO}>
          <Mail size={15} aria-hidden="true" /> {enviada ? "Enviar de novo" : "Enviar NF ao cliente"}
        </button>
      </div>

      <div className="mt-4 space-y-3 border-t border-borda pt-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-xs font-semibold tracking-wide text-suave uppercase">Status da nota</h4>
          {nf?.chave && (
            <span className="font-mono text-[11px] break-all text-suave" title="Chave de acesso">
              {nf.chave}
            </span>
          )}
        </div>
        <PassosEmLinha rotulo="Status da nota" passos={passos} />
        {erroDaEmissao && (
          <p role="alert" className="text-sm text-red-700">
            {erroDaEmissao}
          </p>
        )}
        {avisoEmail && <p className="text-sm text-amber-700">{avisoEmail}</p>}
        {aviso && (
          <p role="status" className="text-sm text-emerald-700">
            {aviso}
          </p>
        )}
        {erro && (
          <p role="alert" className="text-sm text-red-600">
            {erro}
          </p>
        )}
        <div className="flex flex-wrap items-center justify-end gap-2">
          {estado === "autorizada" && (
            <button type="button" onClick={() => setJanela("cancelar")} disabled={Boolean(motivoDeNaoCancelar)} title={motivoDeNaoCancelar ?? "Abre a nota no painel do Bling, onde ela é cancelada com o motivo"} className={PERIGOSO}>
              Cancelar NF
            </button>
          )}
          {nf &&
            estado !== "sem" &&
            [
              ["xml", "Baixar XML", Download],
              ["pdf", "Imprimir DANFE", Printer],
            ].map(([tipo, rotulo, Icone]) => {
              const motivo = !pode.baixarNF ? "Sem permissão para baixar NF e XML." : !temArquivo(nf, tipo) ? "Este canal não deu o arquivo." : null;
              const classe = tipo === "pdf" && estado === "autorizada" ? PRINCIPAL : SECUNDARIO;
              return motivo ? (
                <button key={tipo} type="button" disabled title={motivo} className={classe}>
                  <Icone size={14} aria-hidden="true" /> {rotulo}
                </button>
              ) : (
                <a key={tipo} href={`/api/pedidos/${pedido.id}/nf?tipo=${tipo}`} target="_blank" rel="noopener noreferrer" className={classe}>
                  <Icone size={14} aria-hidden="true" /> {rotulo}
                </a>
              );
            })}
          {semNf && <ChaveSemNf {...semNf} />}
          {podeEmitirDeNovo && (
            <button type="button" onClick={() => setJanela("emitir")} disabled={Boolean(motivoDeNaoEmitir) || ocupado} title={motivoDeNaoEmitir ?? "Emite a nota fiscal desta venda; pergunta antes"} className={PRINCIPAL}>
              {ocupado ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <FileText size={15} aria-hidden="true" />}
              {erroDaEmissao || estado !== "sem" ? "Emitir de novo" : "Emitir NF"}
            </button>
          )}
        </div>
      </div>

      {(janela === "emitir" || janela === "email") && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" {...propsDoFundo(() => setJanela(null))}>
          <div role="alertdialog" aria-modal="true" aria-labelledby="titulo-da-nota" className="w-full max-w-md rounded-lg bg-superficie p-5 shadow-xl">
            <h3 id="titulo-da-nota" className="text-base font-semibold">
              {janela === "emitir" ? "Emitir a nota fiscal?" : "Enviar a nota ao cliente?"}
            </h3>
            {janela === "emitir" ? (
              <p className="mt-2 text-sm">
                Venda {pedido.numeroDaVenda} · {pedido.cliente?.nome ?? pedido.nomeDoComprador ?? "sem nome"}. A nota é emitida {canal === "MERCADO_LIVRE" ? "no emissor do Mercado Livre" : "no Bling"} e não tem desfazer: para anular, só cancelando a nota.
              </p>
            ) : (
              <>
                <p className="mt-2 text-sm">O XML e o DANFE da nota {nf?.numero ?? ""} vão para:</p>
                <ul className="mt-1.5 space-y-0.5 text-sm font-medium">
                  {destinatarios.map((email) => (
                    <li key={email} className="break-all">
                      {email}
                    </li>
                  ))}
                </ul>
              </>
            )}
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={() => setJanela(null)} autoFocus className={SECUNDARIO}>
                Voltar
              </button>
              <button
                type="button"
                className={PRINCIPAL}
                onClick={() =>
                  janela === "emitir"
                    ? agir(() => emitirNotaAcao(conferencia.id))
                    : agir(
                        () => reenviarEmailDaNotaAcao(conferencia.id),
                        (resposta) => setAviso(resposta.mensagem ?? "Nota enviada ao cliente."),
                      )
                }
              >
                {janela === "emitir" ? "Emitir NF" : "Enviar"}
              </button>
            </div>
          </div>
        </div>
      )}
      {janela === "cancelar" && linhaDaNota && <JanelaCancelarNota linha={linhaDaNota} aoFechar={() => setJanela(null)} />}
    </SecaoDoAnuncio>
  );
}
