"use client";

import { Plus, Trash2 } from "lucide-react";

import SecaoDoAnuncio from "@/components/anuncios/ml/SecaoDoAnuncio";
import {
  FORMAS_DE_PAGAMENTO,
  condicaoDeUmaParcela,
  dataBR,
  diferencaDasParcelasManuais,
  hojeEmSaoPaulo,
  inicioDosPrazos,
  parcelasDoPagamento,
  planoDaCondicao,
  somarDias,
  textoDoPagamento,
  valoresDoPagamento,
} from "@/lib/propostas/regras";
import { campo, Rotulo } from "./CartaoCliente";
import { doTexto, moeda, paraTexto, soDecimal, soDigitos } from "./formato";
import { ComSimbolo, espacoDoSimbolo } from "./PecasDosTotais";

/** O valor que a opcao "Personalizado" tem no seletor de condicao (nunca e gravado: grava-se `parcelasManuais`). */
const PERSONALIZADO = "__personalizado";
const emTexto = (valor) => Number(valor || 0).toFixed(2).replace(".", ",");
const LINHA = "grid grid-cols-[5.5rem_minmax(0,1fr)_8rem_1.75rem] items-center gap-x-3";

/** Os campos do formulario que a condicao preenche (parcelas e entrada, em texto); {} quando ela nao diz (A combinar). */
export function camposDaCondicao(condicoes, id) {
  const plano = planoDaCondicao(condicoes.find((c) => c.id === id)?.nome);
  // A condicao fala em % ("50% de entrada"): a entrada volta para %.
  return plano
    ? { parcelas: String(plano.parcelas), entradaTipo: "PERCENTUAL", entradaPercentual: plano.entradaPercentual ? paraTexto(plano.entradaPercentual) : "", entradaValor: "" }
    : {};
}

/**
 * Pagamento, o mesmo cartao na proposta e na venda (pedido do dono em 23/12/2026: "a sessao pagamento tomar como base
 * como foi feito em proposta"). Uma condicao da lista preenche as parcelas e a entrada, e logo abaixo aparecem as
 * parcelas com vencimento e valor. Condicao de uma parcela so trava Parcelas em 1 e esconde a Entrada. "Personalizado"
 * (primeira opcao) troca os dois campos por linhas digitadas a mao, com + parcela e + entrada.
 *
 * `formulario`: condicaoPagamentoId, formaPagamento, parcelas, entradaTipo, entradaPercentual, entradaValor (textos),
 * parcelasManuais (null ou [{ entrada, vencimento, valor em texto }]) e, com `comTextoLivre`, pagamentoTexto.
 */
export default function CartaoPagamento({
  formulario,
  condicoes,
  formas = FORMAS_DE_PAGAMENTO,
  total = 0,
  itens = [],
  editar,
  erros = {},
  aoMudar,
  className = "",
  comTextoLivre = true,
  comResumo = true,
  semLista = false,
  ajuda = "A condição vem da preferida do cliente. O texto livre vai no PDF depois do resumo.",
  semCondicao = "Sem condição da lista",
  semForma = "—",
  lancarContas = false,
  pago = null,
  children = null,
}) {
  const hoje = hojeEmSaoPaulo();
  const manuais = Array.isArray(formulario.parcelasManuais) ? formulario.parcelasManuais : null;
  const condicaoNome = manuais ? null : (condicoes.find((c) => c.id === formulario.condicaoPagamentoId)?.nome ?? null);
  const parcelas = doTexto(formulario.parcelas);
  const entradaPercentual = doTexto(formulario.entradaPercentual);
  const entradaValor = doTexto(formulario.entradaValor);
  const emReais = formulario.entradaTipo === "VALOR";
  const valores = total > 0 ? valoresDoPagamento({ total, parcelas, entradaPercentual, entradaTipo: formulario.entradaTipo, entradaValor }) : null;
  const temEntrada = emReais ? entradaValor > 0 : entradaPercentual > 0;
  // Condicao de uma parcela so: trava e esconde. O que ja estava gravado diferente (proposta antiga) continua a vista.
  const umaParcela = condicaoDeUmaParcela(condicaoNome);
  const parcelasTravadas = umaParcela && (parcelas ?? 1) <= 1;
  const semEntrada = umaParcela && !temEntrada;

  const manuaisEmNumero = manuais?.map((linha) => ({ ...linha, valor: doTexto(linha.valor) ?? 0 })) ?? null;
  const lista = manuais || semLista || !(total > 0) ? [] : parcelasDoPagamento({ condicaoNome, parcelas, entradaTipo: formulario.entradaTipo, entradaPercentual, entradaValor, total, hoje, inicio: inicioDosPrazos({ condicaoNome, itens }, hoje) });
  const diferenca = manuais ? diferencaDasParcelasManuais(manuaisEmNumero, total) : 0;
  const resumo = comResumo ? textoDoPagamento({ ...formulario, condicaoNome, parcelas, entradaPercentual, entradaValor, parcelasManuais: manuaisEmNumero, total }) : "";

  // Trocar R$ <-> % converte o que ja esta digitado (pedido do dono em 17/11/2026: "o calculo deve se ajustar a opcao escolhida").
  const trocarTipoDaEntrada = (tipo) => {
    if (tipo === formulario.entradaTipo) return;
    if (tipo === "VALOR") {
      aoMudar("entradaValor", valores && valores.entrada > 0 ? paraTexto(valores.entrada) : "");
    } else {
      const pct = total > 0 && entradaValor > 0 ? Math.min((entradaValor / total) * 100, 100) : 0;
      aoMudar("entradaPercentual", pct > 0 ? paraTexto(Math.round(pct * 100) / 100) : "");
    }
    aoMudar("entradaTipo", tipo);
  };
  const escolherCondicao = (id) => {
    if (id === PERSONALIZADO) {
      // Comeca pelas parcelas que a tela ja mostrava, para o operador so ajustar.
      const base = lista.length ? lista : [{ entrada: false, vencimento: somarDias(hoje, 30), valor: total }];
      aoMudar("condicaoPagamentoId", "");
      aoMudar("parcelasManuais", base.map((parcela) => ({ entrada: parcela.entrada, vencimento: parcela.vencimento, valor: parcela.valor > 0 ? emTexto(parcela.valor) : "" })));
      return;
    }
    if (manuais) aoMudar("parcelasManuais", null);
    aoMudar("condicaoPagamentoId", id);
    for (const [campoDoFormulario, valor] of Object.entries(camposDaCondicao(condicoes, id))) aoMudar(campoDoFormulario, valor);
  };
  const mudarLinha = (indice, campos) => aoMudar("parcelasManuais", manuais.map((linha, i) => (i === indice ? { ...linha, ...campos } : linha)));
  const adicionarParcela = () => {
    const ultima = [...manuais].reverse().find((linha) => linha.vencimento)?.vencimento ?? hoje;
    aoMudar("parcelasManuais", [...manuais, { entrada: false, vencimento: somarDias(ultima, 30), valor: diferenca < 0 ? emTexto(-diferenca) : "" }]);
  };
  const adicionarEntrada = () => aoMudar("parcelasManuais", [{ entrada: true, vencimento: hoje, valor: "" }, ...manuais]);
  let numeroDaParcela = 0;

  return (
    <SecaoDoAnuncio className={className} titulo="Pagamento" ajuda={ajuda}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Rotulo texto="Condição">
          <select value={manuais ? PERSONALIZADO : formulario.condicaoPagamentoId} disabled={!editar} onChange={(e) => escolherCondicao(e.target.value)} className={campo}>
            <option value={PERSONALIZADO}>Personalizado</option>
            <option value="">{semCondicao}</option>
            {condicoes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nome}
              </option>
            ))}
          </select>
        </Rotulo>
        <Rotulo texto="Forma">
          <select value={formulario.formaPagamento} disabled={!editar} onChange={(e) => aoMudar("formaPagamento", e.target.value)} className={campo}>
            <option value="">{semForma}</option>
            {formas.map((f) => (
              <option key={f}>{f}</option>
            ))}
          </select>
        </Rotulo>
        {!manuais && (
          <Rotulo texto="Parcelas" erro={erros.parcelas}>
            <span className="flex items-center gap-2">
              <input
                inputMode="numeric"
                value={parcelasTravadas ? "1" : formulario.parcelas}
                disabled={!editar || parcelasTravadas}
                title={parcelasTravadas ? "Esta condição tem uma parcela só. Para dividir, escolha Entrada + parcelas ou Personalizado." : undefined}
                aria-invalid={Boolean(erros.parcelas)}
                onChange={(e) => aoMudar("parcelas", soDigitos(e.target.value, 2))}
                className={`${campo} tabular-nums`}
              />
              {valores && !parcelasTravadas && (
                <span className="shrink-0 text-sm text-suave tabular-nums" title="Valor de cada parcela, com a entrada já descontada">
                  ({moeda.format(valores.parcela)}
                  {valores.parcelas > 1 ? " cada" : ""})
                </span>
              )}
            </span>
          </Rotulo>
        )}
        {!manuais && !semEntrada && (
          <div>
            <div className="mb-1 flex items-center justify-between">
              <span className="text-xs font-medium text-suave">Entrada</span>
              <span className="inline-flex rounded-md border border-borda p-0.5" role="radiogroup" aria-label="Entrada em">
                {[
                  ["VALOR", "R$"],
                  ["PERCENTUAL", "%"],
                ].map(([tipo, rotulo]) => (
                  <button
                    key={tipo}
                    type="button"
                    role="radio"
                    aria-checked={formulario.entradaTipo === tipo}
                    disabled={!editar}
                    onClick={() => trocarTipoDaEntrada(tipo)}
                    className={`rounded px-2 py-0.5 text-xs font-medium transition-colors ${formulario.entradaTipo === tipo ? "bg-acento text-white" : "text-suave hover:text-texto"}`}
                  >
                    {rotulo}
                  </button>
                ))}
              </span>
            </div>
            <span className="flex items-center gap-2">
              <ComSimbolo tipo={emReais ? "VALOR" : "PERCENTUAL"} className="min-w-0 flex-1">
                <input
                  inputMode="decimal"
                  value={emReais ? formulario.entradaValor : formulario.entradaPercentual}
                  disabled={!editar}
                  aria-label={emReais ? "Entrada em R$" : "Entrada em %"}
                  placeholder={emReais ? "0,00" : "0"}
                  aria-invalid={Boolean(erros.entradaPercentual)}
                  onChange={(e) => aoMudar(emReais ? "entradaValor" : "entradaPercentual", soDecimal(e.target.value))}
                  className={`${campo} ${espacoDoSimbolo(emReais ? "VALOR" : "PERCENTUAL")} tabular-nums`}
                />
              </ComSimbolo>
              {valores && valores.entrada > 0 && (
                <span className="shrink-0 text-sm text-suave tabular-nums" title={emReais ? "A entrada em % do total" : "Valor da entrada"}>
                  ({emReais ? `${String(Math.round((valores.entrada / total) * 1000) / 10).replace(".", ",")}%` : moeda.format(valores.entrada)})
                </span>
              )}
            </span>
            {erros.entradaPercentual && <span className="mt-1 block text-xs text-rose-600">{erros.entradaPercentual}</span>}
          </div>
        )}
        {children}
      </div>

      {(lista.length > 0 || manuais) && (
        // Uma faixa envolve as parcelas e os botoes de adicionar (pedido do dono em 23/12/2026: "envolver, pois se trata
        // do mesmo assunto"), o padrao dos campos que se complementam.
        <div className="mt-3 rounded-md border border-borda bg-fundo/50 px-3 py-2.5 text-sm" aria-label="Parcelas">
          <div className={`${LINHA} pb-1 text-xs font-medium text-suave`}>
            <span>Parcela</span>
            <span>Vencimento</span>
            <span className="text-right">Valor</span>
            <span />
          </div>
          {lista.map((parcela, indice) => (
            <div key={indice} className={`${LINHA} py-1 tabular-nums`}>
              <span>{parcela.rotulo}</span>
              <span>{dataBR(parcela.vencimento)}</span>
              <span className="text-right">{moeda.format(parcela.valor)}</span>
              <span />
            </div>
          ))}
          {manuais?.map((linha, indice) => {
            const rotulo = linha.entrada ? "Entrada" : `Parcela ${(numeroDaParcela += 1)}`;
            return (
              <div key={indice} className={`${LINHA} py-1`}>
                <span>{rotulo}</span>
                <input type="date" value={linha.vencimento} disabled={!editar} aria-label={`Vencimento da ${rotulo.toLowerCase()}`} onChange={(e) => mudarLinha(indice, { vencimento: e.target.value })} className={`${campo} py-1.5 tabular-nums`} />
                <input inputMode="decimal" value={linha.valor} disabled={!editar} placeholder="0,00" aria-label={`Valor da ${rotulo.toLowerCase()}`} onChange={(e) => mudarLinha(indice, { valor: soDecimal(e.target.value) })} className={`${campo} py-1.5 text-right tabular-nums`} />
                {editar ? (
                  <button type="button" onClick={() => aoMudar("parcelasManuais", manuais.filter((_, i) => i !== indice))} aria-label={`Remover a ${rotulo.toLowerCase()}`} title="Remover" className="rounded p-1 text-suave hover:bg-rose-50 hover:text-rose-600">
                    <Trash2 className="h-4 w-4" />
                  </button>
                ) : (
                  <span />
                )}
              </div>
            );
          })}
          {manuais && editar && (
            <div className="flex flex-wrap gap-x-5 gap-y-1 py-2">
              <button type="button" onClick={adicionarParcela} className="inline-flex items-center gap-1 text-sm font-medium text-acento hover:underline">
                <Plus className="h-4 w-4" /> Adicionar parcela
              </button>
              {!manuais.some((linha) => linha.entrada) && (
                <button type="button" onClick={adicionarEntrada} className="inline-flex items-center gap-1 text-sm font-medium text-acento hover:underline">
                  <Plus className="h-4 w-4" /> Adicionar entrada
                </button>
              )}
            </div>
          )}
          {manuais && (
            <div className={`${LINHA} mt-1 border-t border-borda pt-2 font-semibold tabular-nums`}>
              <span>Soma</span>
              <span className={`text-xs font-medium ${diferenca === 0 && manuais.length ? "text-emerald-700" : "text-rose-600"}`}>
                {!manuais.length ? "Adicione as parcelas." : diferenca === 0 ? "Fecha com o total." : diferenca < 0 ? `Faltam ${moeda.format(-diferenca)} para o total.` : `Passa ${moeda.format(diferenca)} do total.`}
              </span>
              <span className="text-right">{moeda.format(manuaisEmNumero.reduce((soma, linha) => soma + linha.valor, 0))}</span>
              <span />
            </div>
          )}
          {erros.parcelasManuais && <span className="mt-1 block text-xs text-rose-600">{erros.parcelasManuais}</span>}
        </div>
      )}

      {/* So na venda (pedido do dono em 24/12/2026): a chave que vai lancar uma conta a receber por parcela no Confirmar
          venda. O Financeiro > Contas a receber ainda nao existe, entao ela nasce apagada e desligada, com o motivo;
          quando o modulo chegar, ligada nao mostra frase, so o link "Contas a receber". */}
      {/* A chave "Pago" (pedido do dono em 24/12/2026), na mesma linha: `pago` = { ligado, aoMudar, editar }. Ligada, o
          Salvar (ou o Confirmar venda) passa o pedido para "Em andamento" no Bling e o Rise mostra "Pago"; desligada,
          volta para "Em aberto". As duas chaves nao ficam ligadas juntas: com a conta lancada o status vira das baixas. */}
      {(lancarContas || pago) && (
        <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-borda pt-3 text-sm">
          {pago && (
            <span className="flex items-center gap-2" title={pago.editar ? "Ligada, o pedido vai para “Em andamento” no Bling e a venda aparece como Paga; vale no Salvar" : undefined}>
              <button
                type="button"
                role="switch"
                aria-checked={Boolean(pago.ligado)}
                aria-label="Pago"
                disabled={!pago.editar}
                onClick={() => pago.aoMudar(!pago.ligado)}
                className={`relative h-6 w-11 shrink-0 rounded-full transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-acento focus-visible:ring-offset-1 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 ${pago.ligado ? "bg-emerald-600" : "bg-slate-300"}`}
              >
                <span className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow-sm transition-transform duration-150 ${pago.ligado ? "translate-x-5" : ""}`} />
              </button>
              <span className={pago.ligado ? "font-medium text-emerald-700" : ""}>Pago</span>
            </span>
          )}
          {lancarContas && (
            <span className="flex items-center gap-2" title="Disponível com o Financeiro › Contas a receber">
              <button type="button" role="switch" aria-checked={false} aria-label="Lançar contas a receber" disabled className="relative h-6 w-11 shrink-0 cursor-not-allowed rounded-full bg-slate-300 opacity-50">
                <span className="absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow-sm" />
              </button>
              <span className="text-suave">Lançar contas a receber</span>
            </span>
          )}
        </div>
      )}

      {comTextoLivre && (
        <Rotulo texto="Texto livre" className="mt-3">
          <textarea rows={2} value={formulario.pagamentoTexto} disabled={!editar} onChange={(e) => aoMudar("pagamentoTexto", e.target.value)} className={`${campo} field-sizing-content min-h-16`} />
        </Rotulo>
      )}
      {resumo && <p className="mt-3 rounded-md bg-fundo px-3 py-2 text-sm whitespace-pre-line text-suave">{resumo}</p>}
    </SecaoDoAnuncio>
  );
}
