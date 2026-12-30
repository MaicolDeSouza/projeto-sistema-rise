"use client";

import { useState } from "react";

import { buscarFornecedoresAcao, salvarModeloAcao } from "@/app/financeiro/pagar/acoes";
import Janela from "@/components/ferramentas/licencas/Janela";
import { CLASSE_BOTAO, CLASSE_PRINCIPAL } from "@/components/ferramentas/licencas/formato";
import CampoComLista from "@/components/propostas/CampoComLista";
import { validarModelo } from "@/lib/financeiro/pagar/modelosRegras";
import { FORMAS_DE_PAGAMENTO } from "@/lib/propostas/regras";

import { CAMPO, Campo, CampoDeDinheiro } from "../Campos";
import { chamar, valorDoCampo, valorParaCampo } from "../formato";
import CampoDeBusca from "./CampoDeBusca";

const FORMAS = FORMAS_DE_PAGAMENTO.map((nome) => ({ id: nome, nome }));
const VAZIA = { nome: "", fornecedorId: null, nomeDoCredor: "", categoriaId: "", dia: "", valor: null, valorFixo: true, forma: "", cartaoId: "" };
const CAMPOS = Object.keys(VAZIA);
const doFornecedor = ({ nome, documento }) => ({ nome, detalhe: documento });

/** Os campos de uma conta fixa. Sem `modelo`, e uma nova. */
export default function JanelaDaContaFixa({ modelo = null, categorias, cartoes, aoSalvar, aoFechar }) {
  const [campos, setCampos] = useState(() => {
    const inicial = Object.fromEntries(CAMPOS.map((campo) => [campo, modelo?.[campo] ?? VAZIA[campo]]));
    return { ...inicial, dia: String(inicial.dia), valor: valorParaCampo(inicial.valor) };
  });
  const [mexeu, setMexeu] = useState(false);
  const [erros, setErros] = useState({});
  const [erro, setErro] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  // Sem resposta numa conta fixa nova, outro Salvar poderia criar a segunda igual.
  const [naDuvida, setNaDuvida] = useState(false);

  const mudar = (novos) => {
    setMexeu(true);
    setErros({});
    setErro(null);
    setCampos((atuais) => ({ ...atuais, ...novos }));
  };

  // O que o modelo ja usa continua na lista, mesmo desativado depois.
  const asCategorias = categorias.filter(({ id, ativa }) => ativa || id === modelo?.categoriaId);
  const osCartoes = cartoes.filter(({ id, ativo }) => ativo || id === modelo?.cartaoId);

  async function salvar(evento) {
    evento.preventDefault();
    if (ocupado || naDuvida) return;
    const dados = { ...campos, id: modelo?.id, dia: Number(campos.dia), valor: valorDoCampo(campos.valor), cartaoId: campos.cartaoId || null };
    const { ok, erros: achados } = validarModelo(dados);
    if (!ok) return setErros(achados);
    setErro(null);
    setOcupado(true);
    const resposta = await chamar(() => salvarModeloAcao(dados));
    setOcupado(false);
    if (resposta.ok) return aoSalvar(resposta);
    if (resposta.erros) return setErros(resposta.erros);
    if (resposta.incerta && !modelo) setNaDuvida(true);
    setErro(resposta.incerta ? "Sem resposta do Rise. Feche esta janela e confira a lista antes de salvar de novo." : resposta.erro);
  }

  return (
    <Janela
      titulo={modelo ? modelo.nome : "Nova conta fixa"}
      alterado={mexeu && !ocupado && !naDuvida}
      aoFechar={ocupado ? () => {} : aoFechar}
      largura="max-w-xl"
      rodape={(pedirFechar) => (
        <>
          <button type="button" onClick={pedirFechar} disabled={ocupado} className={`${CLASSE_BOTAO} ml-auto`}>
            Cancelar
          </button>
          <button type="submit" form="form-conta-fixa" disabled={ocupado || naDuvida || !mexeu} title={naDuvida ? "Confira a lista antes de salvar de novo." : mexeu ? undefined : "Nada mudou."} className={CLASSE_PRINCIPAL}>
            {ocupado ? "Salvando…" : "Salvar"}
          </button>
        </>
      )}
    >
      <form id="form-conta-fixa" onSubmit={salvar} noValidate>
        <fieldset disabled={ocupado} className="grid min-w-0 grid-cols-6 gap-x-4 gap-y-3.5">
          <Campo rotulo="Nome" erro={erros.nome} className="col-span-6 sm:col-span-4">
            <input autoFocus maxLength={200} value={campos.nome} onChange={(evento) => mudar({ nome: evento.target.value })} placeholder="Ex.: Aluguel" aria-invalid={Boolean(erros.nome)} className={CAMPO} />
          </Campo>
          <Campo rotulo="Categoria" erro={erros.categoria} className="col-span-6 sm:col-span-2">
            <select value={campos.categoriaId} onChange={(evento) => mudar({ categoriaId: evento.target.value })} aria-invalid={Boolean(erros.categoria)} className={CAMPO}>
              <option value="">Escolha…</option>
              {asCategorias.map(({ id, nome }) => (
                <option key={id} value={id}>
                  {nome}
                </option>
              ))}
            </select>
          </Campo>
          <Campo rotulo="A quem pagar" erro={erros.credor} nota={campos.fornecedorId ? "Ligado ao cadastro do fornecedor" : null} className="col-span-6">
            <CampoDeBusca
              texto={campos.nomeDoCredor}
              escolhido={Boolean(campos.fornecedorId)}
              buscar={buscarFornecedoresAcao}
              chave="fornecedores"
              vazio="Nenhum fornecedor do Rise com esse nome. Vale o nome digitado."
              desenhar={doFornecedor}
              aoDigitar={(nomeDoCredor) => mudar({ nomeDoCredor, fornecedorId: null })}
              aoEscolher={({ id, nome }) => mudar({ nomeDoCredor: nome, fornecedorId: id })}
              placeholder="Fornecedor do cadastro ou outro nome"
              aria-invalid={Boolean(erros.credor)}
            />
          </Campo>
          <Campo rotulo="Vence todo dia" ajuda="Dia 31 em mês mais curto vira o último dia do mês." erro={erros.dia} className="col-span-2">
            <input inputMode="numeric" autoComplete="off" value={campos.dia} onChange={(evento) => mudar({ dia: evento.target.value.replace(/\D/g, "").slice(0, 2) })} aria-invalid={Boolean(erros.dia)} className={`${CAMPO} tabular-nums`} />
          </Campo>
          <Campo rotulo="Valor" erro={erros.valor} className="col-span-4 sm:col-span-2">
            <CampoDeDinheiro valor={campos.valor} aoMudar={(valor) => mudar({ valor })} aria-invalid={Boolean(erros.valor)} />
          </Campo>
          <Campo rotulo="O valor muda?" ajuda="Para luz e água, que mudam todo mês: a conta nasce com o valor como estimativa, e você confirma quando a fatura chegar." className="col-span-6 sm:col-span-2">
            <span className="flex items-center gap-2 py-1.5 text-sm">
              <input type="checkbox" checked={!campos.valorFixo} onChange={(evento) => mudar({ valorFixo: !evento.target.checked })} className="h-4 w-4 accent-acento" />
              Muda todo mês
            </span>
          </Campo>
          <Campo rotulo="Forma" erro={erros.forma} solto className="col-span-6 sm:col-span-3">
            {campos.cartaoId ? (
              <input value="Cartão" disabled aria-label="Forma" className={CAMPO} />
            ) : (
              <CampoComLista opcoes={FORMAS} id={campos.forma} texto={campos.forma} editar aoMudar={(escolha) => mudar({ forma: escolha.texto.slice(0, 60) })} rotuloDaSeta="Ver as formas" className={CAMPO} />
            )}
          </Campo>
          {osCartoes.length > 0 && (
            <Campo rotulo="Cartão" ajuda="Cada mês entra na fatura do cartão, pela data do vencimento." erro={erros.cartao} className="col-span-6 sm:col-span-3">
              <select value={campos.cartaoId} onChange={(evento) => mudar({ cartaoId: evento.target.value, forma: evento.target.value ? "Cartão" : "" })} aria-invalid={Boolean(erros.cartao)} className={CAMPO}>
                <option value="">Nenhum</option>
                {osCartoes.map(({ id, nome }) => (
                  <option key={id} value={id}>
                    {nome}
                  </option>
                ))}
              </select>
            </Campo>
          )}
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
