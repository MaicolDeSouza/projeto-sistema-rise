"use client";

import SecaoDoAnuncio from "@/components/anuncios/ml/SecaoDoAnuncio";

import { Dado } from "./AbaGeral";
import { Travado } from "./ExtrasDaVenda";
import { moeda } from "./formato";
import StatusDoEnvio from "./StatusDoEnvio";

const POR_CONTA = { CIF: "CIF (a loja despacha, o cliente paga)", FOB: "FOB (o cliente paga à transportadora)", GRATIS: "Frete grátis", RETIRA: "Cliente retira", A_COMBINAR: "A combinar" };

/**
 * O cartao Frete da venda que NAO se edita (Mercado Livre, Loja Integrada e a venda do Bling com nota, enviada ou
 * cancelada), no desenho aprovado pelo dono em 24/12/2026: em cima o combinado com o cliente, so texto, com o selo
 * "Travado"; abaixo de uma linha, o "Status do envio" com os botoes da etiqueta do canal. Na venda editavel a parte de
 * cima e o `CartaoFrete` do formulario, com o mesmo `StatusDoEnvio` embaixo. O endereco esta no cartao Cliente.
 */
export default function FreteDaVenda({ pedido, frete = null, cobrado: valorCobrado = 0, podeCotar = false, podeEditarFrete = false, enviali = null, podeMarcar = false, motivoDaTrava = null }) {
  const envio = pedido.envio ?? {};
  const etiqueta = frete?.envio && frete.envio.status !== "RASCUNHO" ? frete.envio : null;
  const porConta = pedido.freteDoRise?.porConta ?? null;
  const semTransporte = ["RETIRA", "A_COMBINAR"].includes(porConta) || pedido.statusDoEnvio === "SEM_ENVIO";
  const cobrado = Number(valorCobrado) || 0;
  // O combinado na venda ou na proposta que a gerou (27/12/2026): preenche o que a etiqueta e o canal ainda nao disseram.
  const combinado = semTransporte ? null : pedido.freteDoRise;
  const cotacao = combinado?.cotacao ?? null;
  return (
    <div id="frete" className="min-w-0 scroll-mt-24 lg:scroll-mt-60">
      <SecaoDoAnuncio titulo="Frete" acao={<Travado motivo={motivoDaTrava ?? "O frete desta venda é o que o canal informou."} />}>
        <dl className="grid gap-x-8 gap-y-3 sm:grid-cols-3">
          <Dado rotulo="Frete por conta">{POR_CONTA[porConta] ?? null}</Dado>
          <Dado rotulo="Transportadora">{etiqueta?.transportadoraNome ?? envio.transportadora ?? combinado?.transportadora ?? null}</Dado>
          <Dado rotulo="Serviço">{etiqueta?.servicoNome ?? envio.servico ?? cotacao?.servicoNome ?? null}</Dado>
          <Dado rotulo="Valor do frete">
            <span className="tabular-nums">{cobrado > 0 ? moeda.format(cobrado) : porConta === "GRATIS" || pedido.origem !== "BLING" ? "Grátis para o cliente" : moeda.format(0)}</span>
            {porConta === "CIF" && cobrado === 0 && pedido.freteNoPreco && <span className="block text-xs text-suave">{`${moeda.format(pedido.freteNoPreco.valor)} já está no preço dos itens (Proposta ${pedido.freteNoPreco.proposta})`}</span>}
          </Dado>
          {cotacao && (
            <Dado rotulo="Simulação">
              <span className="tabular-nums">
                {cotacao.caixaNome ?? "medida digitada"} · {String(cotacao.pesoKg).replace(".", ",")} kg
                {cotacao.prazoDias ? ` · ${cotacao.prazoDias} ${cotacao.prazoDias === 1 ? "dia útil" : "dias úteis"}` : ""}
              </span>
            </Dado>
          )}
        </dl>
        <div className="mt-4 border-t border-borda pt-3.5">
          <StatusDoEnvio pedido={pedido} frete={frete} podeCotar={podeCotar} podeEditarFrete={podeEditarFrete} semTransporte={semTransporte} enviali={enviali} podeMarcar={podeMarcar} />
        </div>
      </SecaoDoAnuncio>
    </div>
  );
}
