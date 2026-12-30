"use client";

import { useState } from "react";

import Janela from "@/components/ferramentas/licencas/Janela";
import { CLASSE_BOTAO, CLASSE_PRINCIPAL } from "@/components/ferramentas/licencas/formato";
import EscolhaEntreOpcoes from "@/components/ui/EscolhaEntreOpcoes";
import { validarAjuste } from "@/lib/financeiro/pagar/faturaRegras";

import { CAMPO, Campo, CampoDeDinheiro } from "../Campos";
import { valorDoCampo } from "../formato";

// Escolher vale mais que digitar o sinal: "-10" num estorno e facil de esquecer.
const SENTIDOS = [
  { valor: "1", rotulo: "Aumenta" },
  { valor: "-1", rotulo: "Abate" },
];

/** Uma linha digitada na fatura (anuidade, IOF, estorno). `salvar(dados)` devolve a resposta do servidor. */
export default function JanelaDoAjuste({ categorias, salvar, aoFechar }) {
  const [campos, setCampos] = useState({ descricao: "", valor: "", sentido: "1", categoriaId: "taxas" });
  const [erros, setErros] = useState({});
  const [erro, setErro] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const mudar = (novos) => {
    setErros({});
    setErro(null);
    setCampos((atuais) => ({ ...atuais, ...novos }));
  };

  async function enviar(evento) {
    evento.preventDefault();
    if (ocupado) return;
    const dados = { descricao: campos.descricao, categoriaId: campos.categoriaId, valor: (valorDoCampo(campos.valor) ?? 0) * Number(campos.sentido) };
    const conferido = validarAjuste(dados);
    if (!conferido.ok) return setErros(conferido.erros);
    setOcupado(true);
    const resposta = await salvar(dados);
    // Deu certo: quem abriu ja fechou esta janela.
    if (resposta.ok) return;
    setOcupado(false);
    if (resposta.erros) setErros(resposta.erros);
    else setErro(resposta.erro);
  }

  return (
    <Janela
      titulo="Ajuste da fatura"
      alterado={!ocupado && Boolean(campos.descricao || campos.valor)}
      aoFechar={ocupado ? () => {} : aoFechar}
      rodape={(pedirFechar) => (
        <>
          <button type="button" onClick={pedirFechar} disabled={ocupado} className={`${CLASSE_BOTAO} ml-auto`}>
            Cancelar
          </button>
          <button type="submit" form="form-ajuste" disabled={ocupado} className={CLASSE_PRINCIPAL}>
            {ocupado ? "Salvando…" : "Salvar ajuste"}
          </button>
        </>
      )}
    >
      <form id="form-ajuste" onSubmit={enviar} noValidate>
        <fieldset disabled={ocupado} className="grid min-w-0 grid-cols-2 gap-x-4 gap-y-3.5">
          <Campo rotulo="Descrição" erro={erros.descricao} className="col-span-2">
            <input autoFocus maxLength={120} value={campos.descricao} onChange={(evento) => mudar({ descricao: evento.target.value })} placeholder="Ex.: Anuidade" aria-invalid={Boolean(erros.descricao)} className={CAMPO} />
          </Campo>
          <Campo rotulo="Na fatura" ajuda="Aumenta: anuidade, IOF, juros. Abate: estorno, crédito, cashback." solto>
            <EscolhaEntreOpcoes nome="sentido-do-ajuste" rotulo="O ajuste aumenta ou abate a fatura" opcoes={SENTIDOS} valor={campos.sentido} aoMudar={(sentido) => mudar({ sentido })} />
          </Campo>
          <Campo rotulo="Valor" erro={erros.valor}>
            <CampoDeDinheiro valor={campos.valor} aoMudar={(valor) => mudar({ valor })} aria-invalid={Boolean(erros.valor)} />
          </Campo>
          <Campo rotulo="Categoria" erro={erros.categoriaId} className="col-span-2">
            <select value={campos.categoriaId} onChange={(evento) => mudar({ categoriaId: evento.target.value })} aria-invalid={Boolean(erros.categoriaId)} className={CAMPO}>
              {categorias
                .filter(({ id, ativa }) => ativa || id === campos.categoriaId)
                .map(({ id, nome }) => (
                  <option key={id} value={id}>
                    {nome}
                  </option>
                ))}
            </select>
          </Campo>
        </fieldset>
      </form>
      {erro && (
        <p role="alert" className="mt-3 text-sm text-red-700">
          {erro}
        </p>
      )}
    </Janela>
  );
}
