"use client";

import { useRef } from "react";
import Link from "next/link";
import { FileText, Loader2, Trash2, Undo2, Upload } from "lucide-react";

import { CLASSE_BOTAO } from "@/components/ferramentas/licencas/formato";
import BolhaDeAjuda from "@/components/ui/BolhaDeAjuda";
import EscolhaEntreOpcoes from "@/components/ui/EscolhaEntreOpcoes";
import { emDinheiro } from "@/lib/dinheiro";
import { porQueOValorNaoMuda } from "@/lib/financeiro/regras";
import { dataBR, somarDias } from "@/lib/propostas/regras";

import { CAMPO, Campo, CampoDeDinheiro, Dado } from "./Campos";
import { ACEITA_NO_ANEXO, TIPOS_DE_ANEXO, diaEHora } from "./formato";

/** As quatro abas da `JanelaDaConta`. So desenham: o estado e as acoes moram na janela, que sobrevive a troca de aba. */

const LISTA = "divide-y divide-borda rounded-md border border-borda text-sm";

/** `itens` ausente = a leitura da conta ainda nao chegou. */
function Lista({ itens, vazio, desenhar }) {
  if (itens?.length > 0) return <ul className={LISTA}>{itens.map(desenhar)}</ul>;
  return <p className="py-6 text-center text-sm text-suave">{itens ? vazio : "Carregando…"}</p>;
}

const DE_PONTA_A_PONTA = "col-span-2 sm:col-span-6";
const METADE = "col-span-2 sm:col-span-3";
const UM_TERCO = "sm:col-span-2";

/** Na conta de venda, cliente, descricao e forma vem dela: a releitura da venda desfaria a edicao. */
export function AbaDados({ conta, campos, editar, ocupado, acesso, aoMudar }) {
  const daVenda = conta.origem === "VENDA";
  const valorTravado = porQueOValorNaoMuda(conta);
  const comOriginal = conta.vencimentoOriginal !== campos.vencimento;

  return (
    <fieldset disabled={ocupado} className="grid min-w-0 grid-cols-2 gap-x-4 gap-y-3.5 sm:grid-cols-6">
      <Dado rotulo="Cliente" className={METADE}>
        {acesso.verCliente && conta.clienteId ? (
          <Link href={`/cadastros/clientes/${conta.clienteId}`} target="_blank" rel="noopener noreferrer" className="text-acento hover:underline">
            {conta.nomeDaPessoa}
          </Link>
        ) : (
          conta.nomeDaPessoa
        )}
      </Dado>
      {editar && !daVenda ? (
        <Campo rotulo="Descrição" className={METADE}>
          <input maxLength={200} value={campos.descricao} onChange={(evento) => aoMudar("descricao", evento.target.value)} className={CAMPO} />
        </Campo>
      ) : (
        <Dado rotulo={daVenda ? "Venda" : "Descrição"} className={METADE}>
          {acesso.verVenda && conta.pedido ? (
            <Link href={`/pedidos/${conta.pedido.id}?aba=pagamento`} target="_blank" rel="noopener noreferrer" className="text-acento hover:underline">
              {conta.descricao}
            </Link>
          ) : (
            (conta.descricao ?? "—")
          )}
        </Dado>
      )}

      {editar && !valorTravado ? (
        <Campo rotulo="Valor" className={UM_TERCO}>
          <CampoDeDinheiro valor={campos.valor} aoMudar={(texto) => aoMudar("valor", texto)} />
        </Campo>
      ) : (
        <Dado rotulo="Valor" className={UM_TERCO}>
          <span className="flex items-center gap-1.5 tabular-nums">
            {emDinheiro(conta.valor)}
            {editar && <BolhaDeAjuda variante="inline" texto={valorTravado} />}
          </span>
        </Dado>
      )}
      {editar ? (
        <Campo rotulo="Vencimento" nota={comOriginal ? `original: ${dataBR(conta.vencimentoOriginal)}` : null} className={UM_TERCO}>
          <input type="date" value={campos.vencimento} onChange={(evento) => aoMudar("vencimento", evento.target.value)} className={`${CAMPO} tabular-nums`} />
        </Campo>
      ) : (
        <Dado rotulo="Vencimento" className={UM_TERCO}>
          <span className="tabular-nums">{dataBR(conta.vencimento)}</span>
          {comOriginal && <span className="text-suave tabular-nums"> (original: {dataBR(conta.vencimentoOriginal)})</span>}
        </Dado>
      )}
      {editar && !daVenda ? (
        <Campo rotulo="Forma" className={UM_TERCO}>
          <input maxLength={60} value={campos.forma} onChange={(evento) => aoMudar("forma", evento.target.value)} className={CAMPO} />
        </Campo>
      ) : (
        <Dado rotulo="Forma" className={UM_TERCO}>
          {conta.forma ?? "—"}
        </Dado>
      )}

      {editar ? (
        <>
          <Campo rotulo="Documento" ajuda="O nosso número do boleto, o código do Pix ou o que ajudar a achar o pagamento no banco." className={DE_PONTA_A_PONTA}>
            <input maxLength={120} value={campos.documento} onChange={(evento) => aoMudar("documento", evento.target.value)} className={CAMPO} />
          </Campo>
          <Campo rotulo="Observações" className={DE_PONTA_A_PONTA}>
            <textarea rows={3} maxLength={2000} value={campos.observacoes} onChange={(evento) => aoMudar("observacoes", evento.target.value)} className={`${CAMPO} resize-y`} />
          </Campo>
        </>
      ) : (
        <>
          {conta.documento && (
            <Dado rotulo="Documento" className={DE_PONTA_A_PONTA}>
              {conta.documento}
            </Dado>
          )}
          {conta.observacoes && (
            <Dado rotulo="Observações" className={DE_PONTA_A_PONTA}>
              <span className="break-words whitespace-pre-line">{conta.observacoes}</span>
            </Dado>
          )}
        </>
      )}
    </fieldset>
  );
}

/** As baixas, com as desfeitas riscadas: o rastro fica. */
export function AbaRecebimentos({ baixas, desfazer, ocupado, aoDesfazer }) {
  return (
    <Lista
      itens={baixas}
      vazio="Nenhum recebimento ainda."
      desenhar={(baixa) => {
        const desfeita = Boolean(baixa.desfeitaEm);
        return (
          <li key={baixa.id} className="flex items-center gap-3 px-3 py-2.5">
            <div className={`min-w-0 flex-1 ${desfeita ? "text-suave" : ""}`}>
              <p className="flex flex-wrap items-baseline gap-x-3">
                <span className={`font-semibold tabular-nums ${desfeita ? "line-through" : ""}`}>{emDinheiro(baixa.valor)}</span>
                <span className="tabular-nums">{dataBR(baixa.data)}</span>
                <span>{[baixa.forma, baixa.contaBancaria].filter(Boolean).join(", ")}</span>
              </p>
              {baixa.observacao && <p className="mt-0.5 break-words">{baixa.observacao}</p>}
              <p className="mt-0.5 text-xs text-suave tabular-nums">
                {baixa.automatica ? "Baixa automática" : `Por ${baixa.criadoPor}`} em {diaEHora(baixa.criadoEm)}
                {desfeita && `. Desfeito por ${baixa.desfeitaPor} em ${diaEHora(baixa.desfeitaEm)}`}
              </p>
            </div>
            {!desfeita && baixa.automatica && <BolhaDeAjuda variante="inline-direita" texto="Baixa automática não se desfaz à mão." />}
            {!desfeita && !baixa.automatica && desfazer && (
              <button type="button" onClick={() => aoDesfazer(baixa)} disabled={ocupado} className={`${CLASSE_BOTAO} shrink-0`}>
                <Undo2 size={14} aria-hidden="true" />
                Desfazer
              </button>
            )}
          </li>
        );
      }}
    />
  );
}

export function AbaAnexos({ anexos, tipo, editar, ocupado, enviando, aoEscolherTipo, aoEnviar, aoExcluir }) {
  const entrada = useRef(null);

  function escolher(evento) {
    const arquivos = [...(evento.target.files ?? [])];
    evento.target.value = "";
    if (arquivos.length > 0) aoEnviar(arquivos);
  }

  return (
    <>
      {editar && (
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <EscolhaEntreOpcoes nome="tipo-do-anexo" rotulo="Tipo do anexo" opcoes={TIPOS_DE_ANEXO} valor={tipo} aoMudar={aoEscolherTipo} />
          <input ref={entrada} type="file" multiple accept={ACEITA_NO_ANEXO} onChange={escolher} aria-label="Arquivo do anexo" className="hidden" />
          <button type="button" onClick={() => entrada.current?.click()} disabled={ocupado} title="PDF, JPG ou PNG, até 20 MB cada" className={CLASSE_BOTAO}>
            {enviando ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Upload size={14} aria-hidden="true" />}
            {enviando ? "Enviando…" : "Enviar arquivo"}
          </button>
        </div>
      )}
      <Lista
        itens={anexos}
        vazio="Nenhum anexo."
        desenhar={(anexo) => (
          <li key={anexo.id} className="flex items-center gap-3 px-3 py-2">
            <FileText size={16} aria-hidden="true" className="shrink-0 text-suave" />
            <a href={`/api/financeiro/anexos/${anexo.id}`} target="_blank" rel="noreferrer" className="min-w-0 flex-1 truncate hover:text-acento hover:underline">
              {anexo.nomeOriginal ?? "Arquivo"}
            </a>
            <span className="shrink-0 text-xs text-suave">{TIPOS_DE_ANEXO.find(({ valor }) => valor === anexo.tipo)?.rotulo}</span>
            <span className="shrink-0 text-xs text-suave tabular-nums" title={anexo.enviadoPor ? `Enviado por ${anexo.enviadoPor}` : undefined}>
              {diaEHora(anexo.enviadoEm)}
            </span>
            {editar && (
              <button
                type="button"
                onClick={() => aoExcluir(anexo)}
                disabled={ocupado}
                aria-label={`Excluir ${anexo.nomeOriginal ?? "o arquivo"}`}
                title="Excluir"
                className="-mr-1.5 shrink-0 rounded p-2 text-suave transition-colors hover:bg-red-50 hover:text-red-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Trash2 size={15} aria-hidden="true" />
              </button>
            )}
          </li>
        )}
      />
    </>
  );
}

export function AbaCobrancas({ cobrancas, nova, hoje, editar, ocupado, anotando, aoMudar, aoAnotar }) {
  const vazia = !nova.texto.trim();
  return (
    <>
      {editar && (
        <fieldset disabled={ocupado} className="mb-4 min-w-0 space-y-3">
          <Campo rotulo="O que foi falado">
            <textarea rows={2} maxLength={1000} value={nova.texto} onChange={(evento) => aoMudar({ ...nova, texto: evento.target.value })} className={`${CAMPO} resize-y`} />
          </Campo>
          <div className="flex flex-wrap items-end gap-2">
            <Campo rotulo="Próximo contato" className="w-40">
              <input type="date" min={hoje} value={nova.proximoContato} onChange={(evento) => aoMudar({ ...nova, proximoContato: evento.target.value })} className={`${CAMPO} tabular-nums`} />
            </Campo>
            {[2, 7, 15].map((dias) => (
              <button key={dias} type="button" onClick={() => aoMudar({ ...nova, proximoContato: somarDias(hoje, dias) })} className={`${CLASSE_BOTAO} font-normal!`}>
                +{dias} dias
              </button>
            ))}
            <button type="button" onClick={aoAnotar} disabled={vazia} title={vazia ? "Escreva o que foi falado." : undefined} className={`${CLASSE_BOTAO} ml-auto`}>
              {anotando ? "Anotando…" : "Anotar cobrança"}
            </button>
          </div>
        </fieldset>
      )}
      <Lista
        itens={cobrancas}
        vazio="Nenhuma cobrança anotada."
        desenhar={(cobranca) => (
          <li key={cobranca.id} className="px-3 py-2.5">
            <p className="text-xs text-suave tabular-nums">
              {diaEHora(cobranca.em)}, {cobranca.quem}
              {cobranca.proximoContato && `. Próximo contato: ${dataBR(cobranca.proximoContato)}`}
            </p>
            <p className="mt-0.5 break-words whitespace-pre-line">{cobranca.texto}</p>
          </li>
        )}
      />
    </>
  );
}
