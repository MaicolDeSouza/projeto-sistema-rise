"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";

import { definirComoFoiPagaAcao } from "@/app/compras/acoes";
import BolhaDeAjuda from "@/components/ui/BolhaDeAjuda";
import EscolhaEntreOpcoes from "@/components/ui/EscolhaEntreOpcoes";
import { numeroDaContaAPagar } from "@/lib/financeiro/pagar/regras";

const FORMAS = [
  { valor: "", rotulo: "Padrão do site" },
  { valor: "CARTAO", rotulo: "Cartão" },
  { valor: "PIX_OU_SALDO", rotulo: "Pix ou saldo" },
];
const AJUDA =
  "Diz ao Contas a pagar como esta compra foi paga. No cartão, ela entra na fatura do mês. No Pix ou saldo, a conta fica paga na data da compra. O padrão de cada site fica na engrenagem de Contas a pagar. O Rise só anota: nenhum dinheiro sai daqui.";
const AVISO_MS = 15_000;
const campoDa = (forma) => (forma === "CARTAO" ? "cartaoId" : "contaBancariaId");

/**
 * Como a compra do site foi paga. Vale na hora, com Desfazer: a forma que tem uma opcao so ja a usa; com varias, espera a
 * escolha do cartao ou da conta.
 */
export default function ComoFoiPaga({ pedidoId, atual, contas, cartoes, contasBancarias, editar, aoMudar }) {
  // A forma clicada que ainda espera o cartao ou a conta.
  const [esperando, setEsperando] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState(null);
  const [desfazer, setDesfazer] = useState(null);
  const relogio = useRef(null);
  useEffect(() => () => clearTimeout(relogio.current), []);

  const forma = esperando ?? atual.forma ?? "";
  const escolhido = esperando ? "" : (atual[campoDa(forma)] ?? "");
  const opcoesDa = (qual) => (qual === "CARTAO" ? cartoes.filter(({ id, ativo }) => ativo || id === atual.cartaoId) : contasBancarias.filter(({ id, ativa }) => ativa || id === atual.contaBancariaId));
  const conta = contas?.[0];

  async function gravar(escolha, podeDesfazer = true) {
    const antes = atual;
    clearTimeout(relogio.current);
    setErro(null);
    setDesfazer(null);
    setOcupado(true);
    let resposta;
    try {
      resposta = await definirComoFoiPagaAcao(pedidoId, escolha);
    } catch {
      resposta = { erro: "Sem resposta do Rise. Atualize a página e confira." };
    }
    setOcupado(false);
    setEsperando(null);
    if (!resposta?.ok) return setErro(resposta?.erro ?? "Não foi possível salvar.");
    aoMudar(resposta.pedido);
    if (!podeDesfazer) return;
    setDesfazer(antes);
    relogio.current = setTimeout(() => setDesfazer(null), AVISO_MS);
  }

  function trocarForma(nova) {
    if (ocupado || nova === forma) return;
    setErro(null);
    if (!nova) return atual.forma ? gravar({ forma: null }) : setEsperando(null);
    if (nova === atual.forma) return setEsperando(null);
    const opcoes = opcoesDa(nova);
    if (opcoes.length === 1) return gravar({ forma: nova, [campoDa(nova)]: opcoes[0].id });
    setEsperando(nova);
  }

  const noCartao = forma === "CARTAO";
  const opcoes = forma ? opcoesDa(forma) : [];
  return (
    <div className="mt-4 border-t border-borda pt-3">
      <p className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-suave">
        Como foi paga
        <BolhaDeAjuda variante="inline" texto={AJUDA} />
      </p>
      <fieldset disabled={!editar || ocupado} title={editar ? undefined : "Você pode ver o pedido, mas não editar."} className="flex min-w-0 flex-wrap items-center gap-3 disabled:opacity-60">
        <EscolhaEntreOpcoes nome="como-foi-paga" rotulo="Como esta compra foi paga" opcoes={FORMAS} valor={forma} aoMudar={trocarForma} />
        {forma && opcoes.length > 0 && (
          <select
            aria-label={noCartao ? "Cartão" : "Conta bancária"}
            value={escolhido}
            onChange={(evento) => evento.target.value && gravar({ forma, [campoDa(forma)]: evento.target.value })}
            className="w-44 rounded border border-borda bg-superficie px-2 py-1 text-sm"
          >
            <option value="">{noCartao ? "Escolha o cartão" : "Escolha a conta"}</option>
            {opcoes.map(({ id, nome }) => (
              <option key={id} value={id}>
                {nome}
              </option>
            ))}
          </select>
        )}
        {ocupado && <Loader2 size={15} className="animate-spin text-suave" aria-label="Salvando" />}
      </fieldset>
      {forma && opcoes.length === 0 && <p className="mt-1 text-xs text-suave">{noCartao ? "Nenhum cartão ativo: cadastre na engrenagem de Contas a pagar." : "Nenhuma conta bancária ativa: cadastre na engrenagem de Contas a pagar."}</p>}
      {erro && (
        <p role="alert" className="mt-1.5 text-sm text-red-700">
          {erro}
        </p>
      )}
      <p role="status" className="mt-1.5 flex flex-wrap items-center gap-x-3 text-sm text-suave empty:hidden">
        {conta && (
          <span>
            <Link href={`/financeiro/pagar?conta=${conta.id}`} target="_blank" rel="noopener noreferrer" className="text-acento hover:underline">
              {numeroDaContaAPagar(conta.numero)}
            </Link>{" "}
            · {conta.situacao.texto}
          </span>
        )}
        {desfazer && (
          <button type="button" onClick={() => gravar(desfazer, false)} disabled={ocupado} className="font-semibold text-acento hover:underline">
            Desfazer
          </button>
        )}
      </p>
    </div>
  );
}
