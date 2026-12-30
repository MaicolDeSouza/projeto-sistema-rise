"use client";

import { useState } from "react";
import Link from "next/link";
import { AlertTriangle, CalendarDays, Hash, Plus, X } from "lucide-react";

import SituacaoDaContaAPagar from "@/components/financeiro/pagar/SituacaoDaContaAPagar";
import { numeroDaContaAPagar } from "@/lib/financeiro/pagar/regras";
import { dataBR, hojeEmSaoPaulo } from "@/lib/propostas/regras";
import { comCartaoNaLinha, moeda, soDecimal, soDigitos, trocarPrazoOuData } from "./formato";

const MAXIMO = 24;
const CENTAVOS = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const CAMPO =
  "h-9 min-w-0 rounded-md border border-borda bg-superficie px-2.5 text-sm tabular-nums placeholder:text-slate-400 focus:border-acento focus:outline-none focus:ring-2 focus:ring-acento/20 disabled:bg-fundo disabled:text-suave aria-[invalid=true]:border-rose-500";
const ICONE =
  "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-suave transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-acento/40 disabled:cursor-not-allowed disabled:opacity-40";

/** A diferenca em poucas palavras; a frase inteira vai no `title` do Salvar. */
function textoDaDiferenca({ erro, diferenca }) {
  if (diferenca === undefined) return erro;
  if (diferenca === 0) return "Não sobra valor para a parcela em branco";
  return diferenca > 0 ? `Faltam ${moeda.format(diferenca)}` : `Passam ${moeda.format(-diferenca)}`;
}

function ContaDaParcela({ conta, aoAbrir }) {
  const href = `/financeiro/pagar?conta=${conta.id}`;
  return (
    <div className="flex flex-col gap-0.5 whitespace-nowrap text-xs">
      <span className="inline-flex items-center gap-1">
        <Link href={href} onNavigate={(evento) => aoAbrir(evento, href)} className="font-mono text-sm font-medium text-acento hover:underline">
          {numeroDaContaAPagar(conta.numero)}
        </Link>
        {conta.aviso && (
          <span role="img" title={conta.aviso.texto} aria-label={conta.aviso.texto} className="text-amber-600">
            <AlertTriangle size={13} aria-hidden="true" />
          </span>
        )}
      </span>
      <SituacaoDaContaAPagar situacao={conta.situacao} />
    </div>
  );
}

/** Uma conta que nao e de nenhuma linha: a entrada, a do pedido sem parcelas e a que sobrou. */
function LinhaSoDaConta({ conta, editavel, comCartao, aoAbrir }) {
  return (
    <tr className="border-t border-borda">
      <td className="py-2 pr-2 tabular-nums text-suave">{conta.parcela === 0 ? "" : conta.parcela}</td>
      <td className="py-2 pr-2">{conta.parcela === 0 ? "Entrada" : dataBR(conta.vencimento)}</td>
      <td className="py-2 pr-2 text-right tabular-nums">{moeda.format(conta.valor)}</td>
      {comCartao && <td />}
      <td className="px-2 py-2">
        <ContaDaParcela conta={conta} aoAbrir={aoAbrir} />
      </td>
      {editavel && <td />}
    </tr>
  );
}

/**
 * As parcelas do pedido a fornecedor: prazo em dias depois do envio ou data fixa, e o valor (em branco = divide o que
 * falta por igual). `previa` e a conta do servidor feita aqui enquanto se digita (`previaDoPagamento`); nula para quem
 * nao ve o preco de compra, que tambem nao edita (`porQueNaoMuda`): o servidor descartaria as linhas dessa pessoa calado.
 *
 * `cartoes` so chega com a forma Cartao: cada parcela diz em que cartao caiu, e e ele que leva a conta para a fatura.
 *
 * `contas` so chega a quem ve o Contas a pagar. Pagar nao e aqui: o numero leva a conta.
 */
export default function ParcelasDoPedido({ linhas, gravadas, previa, totalDasParcelas, erroGravado, enviadoEm, contas = [], cartoes = null, editar, porQueNaoMuda = null, erros = {}, aoMudar, aoAbrirConta }) {
  // So a linha recem-criada recebe o foco: o `autoFocus` vale ao montar.
  const [nova, setNova] = useState(null);
  const travado = !editar || Boolean(porQueNaoMuda);
  const temContas = contas.length > 0;
  const contaDa = new Map(contas.map((conta) => [conta.parcela, conta]));
  const daEntrada = contaDa.get(0);
  // Pelas linhas GRAVADAS: tirar uma linha sem salvar nao pode fazer a conta dela aparecer solta.
  const semLinha = contas.filter((conta) => conta.parcela > gravadas);
  const erro = previa ? (previa.ok ? null : textoDaDiferenca(previa)) : erroGravado;

  const soma = previa?.ok ? totalDasParcelas : previa?.soma;

  if (!editar && linhas.length === 0 && !temContas && !erro) return null;

  const mudar = (indice, mudanca) => aoMudar(linhas.map((linha, i) => (i === indice ? { ...linha, ...mudanca } : linha)));
  const trocar = (indice) => mudar(indice, trocarPrazoOuData(linhas[indice], hojeEmSaoPaulo(enviadoEm ? new Date(enviadoEm) : new Date())));
  const remover = (indice) => {
    setNova(null);
    aoMudar(linhas.filter((_, i) => i !== indice));
  };
  const adicionar = () => {
    setNova(linhas.length);
    aoMudar([...linhas, { porData: false, dias: "", vencimento: "", valor: "", cartaoId: linhas.at(-1)?.cartaoId ?? "" }]);
  };
  const porQueNaoAdiciona = porQueNaoMuda ?? (linhas.length >= MAXIMO ? `Até ${MAXIMO} parcelas` : null);

  return (
    <div className="mt-4">
      {(linhas.length > 0 || temContas) && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-suave">
                <th scope="col" className="w-7 pb-1.5 pr-2 font-medium">Nº</th>
                <th scope="col" className="pb-1.5 pr-2 font-medium">Prazo (dias) ou vencimento</th>
                <th scope="col" className="w-28 pb-1.5 pr-2 text-right font-medium">Valor (R$)</th>
                {cartoes && <th scope="col" className="pb-1.5 pr-2 font-medium">Cartão</th>}
                {temContas && <th scope="col" className="pb-1.5 pl-2 pr-2 font-medium">Conta</th>}
                {editar && <th scope="col" className="w-9 pb-1.5"><span className="sr-only">Remover</span></th>}
              </tr>
            </thead>
            <tbody>
              {daEntrada && <LinhaSoDaConta conta={daEntrada} editavel={editar} comCartao={Boolean(cartoes)} aoAbrir={aoAbrirConta} />}
              {linhas.map((linha, indice) => {
                const n = indice + 1;
                const calculada = previa?.parcelas[indice];
                const conta = contaDa.get(n);
                const erroDa = (campo) => erros[`parcelasDoPagamento.${indice}.${campo}`];
                const erroDaLinha = erroDa("dias") ?? erroDa("vencimento") ?? erroDa("valor");
                return (
                  <tr key={indice} className="border-t border-borda align-top">
                    <td className="py-2 pr-2 leading-9 tabular-nums text-suave">{n}</td>
                    <td className="py-2 pr-2">
                      <div className="flex items-center gap-1">
                        {linha.porData ? (
                          <input
                            type="date"
                            value={linha.vencimento}
                            disabled={travado}
                            title={porQueNaoMuda ?? undefined}
                            aria-label={`Vencimento da parcela ${n}`}
                            aria-invalid={Boolean(erroDa("vencimento")) || !linha.vencimento}
                            onChange={(evento) => mudar(indice, { vencimento: evento.target.value })}
                            className={`${CAMPO} w-36`}
                          />
                        ) : (
                          <input
                            inputMode="numeric"
                            value={linha.dias}
                            placeholder="0"
                            disabled={travado}
                            autoFocus={indice === nova}
                            title={porQueNaoMuda ?? "Dias depois do envio do pedido"}
                            aria-label={`Prazo em dias da parcela ${n}`}
                            aria-invalid={Boolean(erroDa("dias"))}
                            onChange={(evento) => mudar(indice, { dias: soDigitos(evento.target.value, 4) })}
                            className={`${CAMPO} w-16 text-right`}
                          />
                        )}
                        {editar && (
                          <button
                            type="button"
                            onClick={() => trocar(indice)}
                            disabled={travado}
                            title={porQueNaoMuda ?? (linha.porData ? "Trocar para prazo em dias" : "Trocar para data de vencimento")}
                            aria-label={linha.porData ? `Parcela ${n}: trocar para prazo em dias` : `Parcela ${n}: trocar para data de vencimento`}
                            className={`${ICONE} hover:bg-fundo hover:text-texto`}
                          >
                            {linha.porData ? <Hash size={16} /> : <CalendarDays size={16} />}
                          </button>
                        )}
                        {/* So depois do envio o prazo em dias vira uma data. */}
                        {!linha.porData && calculada?.vencimento && <span className="whitespace-nowrap text-xs tabular-nums text-suave">{dataBR(calculada.vencimento)}</span>}
                      </div>
                      {erroDaLinha && <p className="mt-1 text-xs text-rose-600">{erroDaLinha}</p>}
                    </td>
                    <td className="py-2 pr-2 text-right">
                      <input
                        inputMode="decimal"
                        value={linha.valor}
                        placeholder={calculada ? CENTAVOS.format(calculada.valor) : "—"}
                        disabled={travado}
                        title={porQueNaoMuda ?? "Em branco: divide por igual o que falta"}
                        aria-label={`Valor da parcela ${n}`}
                        aria-invalid={Boolean(erroDa("valor"))}
                        onChange={(evento) => mudar(indice, { valor: soDecimal(evento.target.value) })}
                        className={`${CAMPO} w-24 text-right`}
                      />
                    </td>
                    {cartoes && (
                      <td className="py-2 pr-2">
                        <select
                          value={linha.cartaoId}
                          disabled={travado || (cartoes.length === 0 && !linha.cartaoId)}
                          title={porQueNaoMuda ?? (cartoes.length === 0 ? "Cadastre o cartão em Contas a pagar, no botão da engrenagem" : undefined)}
                          aria-label={`Cartão da parcela ${n}`}
                          onChange={(evento) => aoMudar(comCartaoNaLinha(linhas, indice, evento.target.value))}
                          className={`${CAMPO} w-32`}
                        >
                          <option value="">Escolha…</option>
                          {cartoes
                            .filter(({ id, ativo }) => ativo || id === linha.cartaoId)
                            .map(({ id, nome }) => (
                              <option key={id} value={id}>
                                {nome}
                              </option>
                            ))}
                        </select>
                      </td>
                    )}
                    {temContas && <td className="px-2 py-2">{conta && <ContaDaParcela conta={conta} aoAbrir={aoAbrirConta} />}</td>}
                    {editar && (
                      <td className="py-2">
                        <button type="button" onClick={() => remover(indice)} disabled={travado} title={porQueNaoMuda ?? "Remover a parcela"} aria-label={`Remover a parcela ${n}`} className={`${ICONE} hover:bg-rose-50 hover:text-rose-600`}>
                          <X size={16} />
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })}
              {semLinha.map((conta) => (
                <LinhaSoDaConta key={conta.id} conta={conta} editavel={editar} comCartao={Boolean(cartoes)} aoAbrir={aoAbrirConta} />
              ))}
            </tbody>
          </table>
        </div>
      )}

      {erros.parcelasDoPagamento && <p className="mt-1 text-xs text-rose-600">{erros.parcelasDoPagamento}</p>}
      <div className="mt-2 flex min-h-9 flex-wrap items-center justify-between gap-x-4 gap-y-1 text-sm">
        {editar ? (
          <button
            type="button"
            onClick={adicionar}
            disabled={Boolean(porQueNaoAdiciona)}
            title={porQueNaoAdiciona ?? undefined}
            className="-ml-2 inline-flex h-9 items-center gap-1 rounded-md px-2 font-medium text-acento transition-colors hover:bg-acento/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-acento/40 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Plus size={15} /> Adicionar parcela
          </button>
        ) : (
          <span />
        )}
        <p aria-live="polite" className="flex flex-wrap items-baseline gap-x-3 tabular-nums">
          {soma !== undefined && linhas.length > 0 && <span className="text-suave">Soma {moeda.format(soma)}</span>}
          {erro && <span className="font-medium text-rose-600">{erro}</span>}
        </p>
      </div>
    </div>
  );
}
