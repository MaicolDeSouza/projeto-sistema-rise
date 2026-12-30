"use client";

import BolhaDeAjuda from "@/components/ui/BolhaDeAjuda";
import EscolhaEntreOpcoes from "@/components/ui/EscolhaEntreOpcoes";

import { CAMPO } from "../Campos";

export const SITES_DE_COMPRA = [
  { id: "aliexpress", coluna: "padraoAliExpress", nome: "AliExpress" },
  { id: "mercadoLivre", coluna: "padraoMercadoLivre", nome: "Mercado Livre" },
];
const FORMAS = [
  { valor: "", rotulo: "Sem padrão" },
  { valor: "CARTAO", rotulo: "Cartão" },
  { valor: "PIX_OU_SALDO", rotulo: "Pix ou saldo" },
];
const AJUDA =
  "Como você costuma pagar as compras de cada site. No cartão, a compra entra na fatura do mês. No Pix ou saldo, nasce paga, com a data da compra. Sem padrão, a conta fica em aberto, com o aviso para dizer como foi paga. Numa compra diferente, troque em \"Como foi paga\", no pedido.";

/** Como cada site e pago. So entram na lista os ativos e o que ja estava escolhido. */
export default function AbaDosSites({ padroes, cartoes, contasBancarias, erros, desligado, aoMudar }) {
  return (
    <fieldset disabled={desligado} className="space-y-4">
      <p className="flex items-center gap-1.5 text-sm text-suave">
        Como as compras dos sites são pagas
        <BolhaDeAjuda variante="inline" texto={AJUDA} />
      </p>
      {SITES_DE_COMPRA.map(({ id, nome }) => {
        const padrao = padroes[id];
        const erro = erros[`site-${id}`];
        const noCartao = padrao.forma === "CARTAO";
        const campo = noCartao ? "cartaoId" : "contaBancariaId";
        const opcoes = noCartao ? cartoes.filter((cartao) => cartao.ativo || cartao.id === padrao.cartaoId) : contasBancarias.filter((conta) => conta.ativa || conta.id === padrao.contaBancariaId);
        return (
          <div key={id} className="border-t border-borda pt-3">
            <p className="mb-1.5 text-sm font-medium">{nome}</p>
            <div className="flex flex-wrap items-center gap-3">
              <EscolhaEntreOpcoes nome={`forma-${id}`} rotulo={`Como as compras do ${nome} são pagas`} opcoes={FORMAS} valor={padrao.forma} aoMudar={(forma) => aoMudar(id, { forma, cartaoId: null, contaBancariaId: null })} />
              {padrao.forma && (
                <select
                  aria-label={`${noCartao ? "Cartão" : "Conta bancária"} do ${nome}`}
                  value={padrao[campo] ?? ""}
                  onChange={(evento) => aoMudar(id, { ...padrao, [campo]: evento.target.value || null })}
                  aria-invalid={Boolean(erro)}
                  className={`${CAMPO} w-48`}
                >
                  <option value="">{noCartao ? "Escolha o cartão" : "Escolha a conta"}</option>
                  {opcoes.map((opcao) => (
                    <option key={opcao.id} value={opcao.id}>
                      {opcao.nome}
                    </option>
                  ))}
                </select>
              )}
            </div>
            {noCartao && opcoes.length === 0 && <p className="mt-1 text-xs text-suave">Cadastre e salve o cartão na aba Cartões primeiro.</p>}
            {erro && <p className="mt-1 text-xs text-red-700">{erro}</p>}
          </div>
        );
      })}
    </fieldset>
  );
}
