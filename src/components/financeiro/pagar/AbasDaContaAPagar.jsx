"use client";

import { useRef } from "react";
import Link from "next/link";
import { FileText, Loader2, Trash2, Undo2, Upload } from "lucide-react";

import { CLASSE_BOTAO } from "@/components/ferramentas/licencas/formato";
import CampoComLista from "@/components/propostas/CampoComLista";
import BolhaDeAjuda from "@/components/ui/BolhaDeAjuda";
import EscolhaEntreOpcoes from "@/components/ui/EscolhaEntreOpcoes";
import { numeroDoPedido } from "@/lib/compras/regras";
import { emDinheiro } from "@/lib/dinheiro";
import { mesPorExtenso } from "@/lib/financeiro/pagar/faturaRegras";
import { porQueOValorNaoMuda } from "@/lib/financeiro/pagar/regras";
import { FORMAS_DE_PAGAMENTO, dataBR } from "@/lib/propostas/regras";

import { CAMPO, Campo, CampoDeDinheiro, Dado } from "../Campos";
import { ACEITA_NO_ANEXO, diaEHora } from "../formato";
import { TIPOS_DE_ANEXO_A_PAGAR } from "./anexos";
import { SEM_ACESSO_PARA_EDITAR, dinheiroDa, porQueNaoPaga } from "./contasDaTela";

/** As abas da `JanelaDaContaAPagar`. So desenham: o estado e as acoes moram na janela, que sobrevive a troca de aba. */

const LISTA = "divide-y divide-borda rounded-md border border-borda text-sm";
const FORMAS = FORMAS_DE_PAGAMENTO.map((nome) => ({ id: nome, nome }));
const LINK = "text-acento hover:underline";
const INTEIRA = "col-span-2 sm:col-span-6";
const METADE = "col-span-2 sm:col-span-3";
const UM_TERCO = "sm:col-span-2";

/** `itens` ausente = a leitura da conta ainda nao chegou. */
function Lista({ itens, vazio, desenhar }) {
  if (itens?.length > 0) return <ul className={LISTA}>{itens.map(desenhar)}</ul>;
  return <p className="py-6 text-center text-sm text-suave">{itens ? vazio : "Carregando…"}</p>;
}

/** O que a pessoa nao muda aqui, com o motivo na bolha. */
function Travado({ rotulo, motivo, className, children }) {
  return (
    <Dado rotulo={rotulo} className={className}>
      <span className="flex items-center gap-1.5 tabular-nums">
        <span className="truncate">{children}</span>
        {motivo && <BolhaDeAjuda variante="inline" texto={motivo} />}
      </span>
    </Dado>
  );
}

/**
 * Na conta de pedido de compra a forma e a descricao vem dele; a categoria e do dono em qualquer uma.
 */
export function AbaDados({ conta, campos, categorias, editar, ocupado, acesso, aoMudar }) {
  const doPedido = conta.origem === "COMPRA";
  const linkDoFornecedor = `/cadastros/fornecedores/${conta.fornecedorId}`;
  const linkDoPedido = `/compras/pedidos/${conta.pedido?.id}`;
  const daFatura = conta.origem === "FATURA";
  const travado = porQueOValorNaoMuda(conta);
  const valorTravado = daFatura ? "O valor da fatura é a soma das compras." : travado;
  const formaTravada = conta.origem === "SITE" ? "Troque em “Como foi paga”, no pedido de compra." : doPedido ? "A forma de pagamento desta conta vem do pedido de compra." : conta.cartaoId && !daFatura ? "Esta conta é do cartão." : null;
  const comOriginal = conta.vencimentoOriginal !== campos.vencimento;
  const texto = (campo) => ({ value: campos[campo], onChange: (evento) => aoMudar(campo, evento.target.value) });

  return (
    <fieldset disabled={ocupado} className="grid min-w-0 grid-cols-2 gap-x-4 gap-y-3.5 sm:grid-cols-6">
      <Dado rotulo="A quem pagar" className={METADE}>
        {acesso.verFornecedor && conta.fornecedorId ? (
          <Link href={linkDoFornecedor} target="_blank" rel="noopener noreferrer" className={LINK}>
            {conta.credor}
          </Link>
        ) : (
          conta.credor
        )}
      </Dado>
      {conta.pedido && (
        <Dado rotulo="Pedido de compra" className={METADE}>
          {acesso.verPedido ? (
            <Link href={linkDoPedido} target="_blank" rel="noopener noreferrer" className={LINK}>
              {numeroDoPedido(conta.pedido.numero)}
            </Link>
          ) : (
            numeroDoPedido(conta.pedido.numero)
          )}
        </Dado>
      )}
      {conta.fatura && (
        <Dado rotulo="Na fatura" className={METADE}>
          <Link href={`/financeiro/pagar?conta=${conta.fatura.id}`} target="_blank" rel="noopener noreferrer" className={LINK}>
            {conta.cartao} · {mesPorExtenso(conta.mesDaFatura)}
          </Link>
        </Dado>
      )}
      {!doPedido &&
        (editar && !daFatura ? (
          <Campo rotulo="Descrição" className={conta.pedido ? INTEIRA : METADE}>
            <input maxLength={200} {...texto("descricao")} className={CAMPO} />
          </Campo>
        ) : (
          <Dado rotulo="Descrição" className={conta.pedido ? INTEIRA : METADE}>
            {conta.descricao ?? "—"}
          </Dado>
        ))}

      {editar && !daFatura ? (
        <Campo rotulo="Categoria" className={METADE}>
          <select {...texto("categoriaId")} className={CAMPO}>
            {/* A desativada depois continua valendo na conta que ja a tem. */}
            {categorias
              .filter(({ id, ativa }) => ativa || id === conta.categoriaId)
              .map(({ id, nome }) => (
                <option key={id} value={id}>
                  {nome}
                </option>
              ))}
          </select>
        </Campo>
      ) : (
        <Dado rotulo="Categoria" className={METADE}>
          {conta.categoria}
        </Dado>
      )}
      {editar && !formaTravada ? (
        <Campo rotulo="Forma" solto className={METADE}>
          <CampoComLista opcoes={FORMAS} id={campos.forma} texto={campos.forma} editar={!ocupado} aoMudar={(escolha) => aoMudar("forma", escolha.texto.slice(0, 60))} rotuloDaSeta="Ver as formas" className={CAMPO} />
        </Campo>
      ) : (
        <Travado rotulo="Forma" motivo={editar ? formaTravada : null} className={METADE}>
          {conta.forma ?? "—"}
        </Travado>
      )}

      {editar && !valorTravado ? (
        <Campo rotulo="Valor" nota={conta.valorAConfirmar ? "estimado" : null} className={UM_TERCO}>
          <CampoDeDinheiro valor={campos.valor} aoMudar={(valor) => aoMudar("valor", valor)} />
        </Campo>
      ) : (
        <Travado rotulo="Valor" motivo={editar ? valorTravado : null} className={UM_TERCO}>
          {dinheiroDa(conta, conta.valor)}
        </Travado>
      )}
      {editar && !travado ? (
        <Campo rotulo="Vencimento" nota={comOriginal ? `original: ${dataBR(conta.vencimentoOriginal)}` : null} className={UM_TERCO}>
          <input type="date" {...texto("vencimento")} className={`${CAMPO} tabular-nums`} />
        </Campo>
      ) : (
        <Travado rotulo="Vencimento" motivo={editar ? travado : null} className={UM_TERCO}>
          {dataBR(conta.vencimento)}
          {comOriginal && <span className="text-suave"> (original: {dataBR(conta.vencimentoOriginal)})</span>}
        </Travado>
      )}

      {editar ? (
        <>
          <Campo rotulo="Documento" ajuda="O número da nota, do boleto ou o que ajudar a achar o pagamento no banco." className={`col-span-2 ${UM_TERCO}`}>
            <input maxLength={120} {...texto("documento")} className={CAMPO} />
          </Campo>
          <Campo rotulo="Observações" className={INTEIRA}>
            <textarea rows={3} maxLength={2000} {...texto("observacoes")} className={`${CAMPO} resize-y`} />
          </Campo>
        </>
      ) : (
        <>
          <Dado rotulo="Documento" className={`col-span-2 ${UM_TERCO}`}>
            {conta.documento ?? "—"}
          </Dado>
          {conta.observacoes && (
            <div className={INTEIRA}>
              <p className="mb-1 text-xs font-medium text-suave">Observações</p>
              <p className="text-sm break-words whitespace-pre-line">{conta.observacoes}</p>
            </div>
          )}
        </>
      )}
    </fieldset>
  );
}

/** "Saiu do banco R$512,50 (juros R$12,50)": o que abateu da conta e o que o extrato mostra podem ser diferentes. */
function saida({ valorEmReais, juros, desconto }) {
  const partes = [juros > 0 && `juros ${emDinheiro(juros)}`, desconto > 0 && `desconto ${emDinheiro(desconto)}`].filter(Boolean);
  return `Saiu do banco ${emDinheiro(valorEmReais)}${partes.length > 0 ? ` (${partes.join(", ")})` : ""}`;
}

/** Os pagamentos, com os desfeitos riscados: o rastro fica. */
export function AbaPagamentos({ conta, acesso, ocupado, aoDesfazer }) {
  const semAcesso = porQueNaoPaga(acesso);
  return (
    <Lista
      itens={conta.pagamentos}
      vazio="Nenhum pagamento ainda."
      desenhar={(pagamento) => {
        const desfeito = Boolean(pagamento.desfeitoEm);
        return (
          <li key={pagamento.id} className="flex items-center gap-3 px-3 py-2.5">
            <div className={`min-w-0 flex-1 ${desfeito ? "text-suave" : ""}`}>
              <p className="flex flex-wrap items-baseline gap-x-3">
                <span className={`font-semibold tabular-nums ${desfeito ? "line-through" : ""}`}>{emDinheiro(pagamento.valor, { currency: conta.moeda })}</span>
                <span className="tabular-nums">{dataBR(pagamento.data)}</span>
                <span>{[pagamento.forma, pagamento.contaBancaria].filter(Boolean).join(", ")}</span>
              </p>
              <p className={`mt-0.5 tabular-nums ${desfeito ? "line-through" : ""}`}>{saida(pagamento)}</p>
              {pagamento.observacao && <p className="mt-0.5 break-words">{pagamento.observacao}</p>}
              <p className="mt-0.5 text-xs text-suave tabular-nums">
                {pagamento.automatico ? "Pago ao fazer o pedido, registrado" : `Por ${pagamento.criadoPor}`} em {diaEHora(pagamento.criadoEm)}
                {desfeito && `. Desfeito por ${pagamento.desfeitoPor} em ${diaEHora(pagamento.desfeitoEm)}`}
              </p>
            </div>
            {!desfeito && pagamento.automatico && <BolhaDeAjuda variante="inline-direita" texto="Pagamento automático não se desfaz à mão: mude a entrada no pedido de compra." />}
            {!desfeito && !pagamento.automatico && (
              <button type="button" onClick={() => aoDesfazer(pagamento)} disabled={ocupado || Boolean(semAcesso)} title={semAcesso ?? undefined} className={`${CLASSE_BOTAO} shrink-0`}>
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

function LinhaDoAnexo({ url, nome, tipo, children }) {
  return (
    <li className="flex items-center gap-3 px-3 py-2">
      <FileText size={16} aria-hidden="true" className="shrink-0 text-suave" />
      <a href={url} target="_blank" rel="noreferrer" className="min-w-0 flex-1 truncate py-0.5 hover:text-acento hover:underline">
        {nome ?? "Arquivo"}
      </a>
      <span className="shrink-0 text-xs text-suave">{TIPOS_DE_ANEXO_A_PAGAR.find(({ valor }) => valor === tipo)?.rotulo}</span>
      {children}
    </li>
  );
}

export function AbaAnexos({ anexos, doPedido, tipo, editar, ocupado, enviando, aoEscolherTipo, aoEnviar, aoExcluir }) {
  const entrada = useRef(null);
  const motivo = editar ? null : SEM_ACESSO_PARA_EDITAR;

  function escolher(evento) {
    const arquivos = [...(evento.target.files ?? [])];
    evento.target.value = "";
    if (arquivos.length > 0) aoEnviar(arquivos);
  }

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        {editar && <EscolhaEntreOpcoes nome="tipo-do-anexo-a-pagar" rotulo="Tipo do anexo" opcoes={TIPOS_DE_ANEXO_A_PAGAR} valor={tipo} aoMudar={aoEscolherTipo} />}
        <input ref={entrada} type="file" multiple accept={ACEITA_NO_ANEXO} onChange={escolher} aria-label="Arquivo do anexo" className="hidden" />
        <button type="button" onClick={() => entrada.current?.click()} disabled={ocupado || !editar} title={motivo ?? "PDF, JPG ou PNG, até 20 MB cada"} className={CLASSE_BOTAO}>
          {enviando ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Upload size={14} aria-hidden="true" />}
          {enviando ? "Enviando…" : "Enviar arquivo"}
        </button>
      </div>
      <Lista
        itens={anexos}
        vazio="Nenhum anexo."
        desenhar={(anexo) => (
          <LinhaDoAnexo key={anexo.id} url={`/api/financeiro/pagar/anexos/${anexo.id}`} nome={anexo.nomeOriginal} tipo={anexo.tipo}>
            <span className="shrink-0 text-xs text-suave tabular-nums" title={anexo.enviadoPor ? `Enviado por ${anexo.enviadoPor}` : undefined}>
              {diaEHora(anexo.enviadoEm)}
            </span>
            <button
              type="button"
              onClick={() => aoExcluir(anexo)}
              disabled={ocupado || !editar}
              aria-label={`Excluir ${anexo.nomeOriginal ?? "o arquivo"}`}
              title={motivo ?? "Excluir"}
              className="-mr-1.5 shrink-0 rounded p-2 text-suave transition-colors hover:bg-red-50 hover:text-red-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Trash2 size={15} aria-hidden="true" />
            </button>
          </LinhaDoAnexo>
        )}
      />
      {doPedido?.length > 0 && (
        <section aria-labelledby="anexos-do-pedido" className="mt-5">
          <h3 id="anexos-do-pedido" className="mb-2 flex items-center gap-1.5 text-sm font-semibold">
            Do pedido de compra
            <BolhaDeAjuda variante="inline" texto="Estes arquivos moram no pedido de compra: para trocar ou excluir, abra o pedido." />
          </h3>
          <ul className={LISTA}>
            {doPedido.map(({ url, nomeOriginal, tipo: qual }) => (
              <LinhaDoAnexo key={url} url={url} nome={nomeOriginal} tipo={qual} />
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
