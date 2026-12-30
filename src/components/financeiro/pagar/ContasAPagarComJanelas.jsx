"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";

import ContasAPagarNaTela from "./ContasAPagarNaTela";
import JanelaDaContaAPagar from "./JanelaDaContaAPagar";
import JanelaDePagamento from "./JanelaDePagamento";

/**
 * A lista com as janelas que ela abre. Elas ficam FORA da lista: com a lista vazia ela so desenha o vazio, e a ultima conta
 * paga sai dali antes de a pessoa ler o resultado.
 *
 * A conta aberta mora na URL (`?conta=<id>`), para um link abrir direto nela. O endereco muda sem ir ao servidor: a lista de
 * tras e a mesma.
 */
export default function ContasAPagarComJanelas({ contas, contasBancarias, categorias, acesso, ordenar, direcao, children }) {
  const searchParams = useSearchParams();
  const aberta = searchParams.get("conta");
  const [abaInicial, setAbaInicial] = useState("dados");
  // { contas, aoPagar }: as contas e o que a lista faz com as que ficaram pagas.
  const [pagando, setPagando] = useState(null);

  function abrir(id, aba = "dados") {
    setAbaInicial(aba);
    const params = new URLSearchParams(searchParams);
    params.delete("conta");
    if (id) params.set("conta", id);
    const texto = params.toString();
    window.history.replaceState(null, "", texto ? `?${texto}` : window.location.pathname);
  }

  return (
    <>
      <ContasAPagarNaTela contas={contas} acesso={acesso} ordenar={ordenar} direcao={direcao} aoPagar={(escolhidas, aoPagar) => setPagando({ contas: escolhidas, aoPagar })} aoAbrir={(id) => abrir(id)}>
        {children}
      </ContasAPagarNaTela>

      {pagando && (
        <JanelaDePagamento
          contas={pagando.contas}
          contasBancarias={contasBancarias}
          podeAnexar={acesso.editar}
          aoFechar={() => setPagando(null)}
          aoPagar={pagando.aoPagar}
          aoVerAnexos={(id) => abrir(id, "anexos")}
        />
      )}
      {aberta && (
        <JanelaDaContaAPagar
          key={aberta}
          id={aberta}
          inicial={contas.find(({ id }) => id === aberta) ?? null}
          abaInicial={abaInicial}
          contasBancarias={contasBancarias}
          categorias={categorias}
          acesso={acesso}
          aoAbrir={abrir}
          aoFechar={() => abrir(null)}
        />
      )}
    </>
  );
}
