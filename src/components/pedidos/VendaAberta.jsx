"use client";

import { createContext, useCallback, useContext, useMemo, useRef, useState } from "react";

import { marcarParcelaAcao, salvarNoRiseAcao } from "@/app/pedidos/acoes";
import { anexarComprovanteAcao, excluirComprovanteAcao } from "@/app/pedidos/acoesDosAnexos";
import { esquecerVendaSalva } from "@/lib/pedidos/avisoDeSalvo";

/**
 * O que os cartoes de uma venda aberta partilham (25/12/2026):
 *
 * - as mudancas que ficam so no Rise e esperam o Salvar do topo (pedido do dono: "tudo que for alterado na venda deve usar um
 *   unico botao de salvar e nao varios botoes perdidos no pedido"). Cada campo usa `useCampoDaVenda` e nenhum grava sozinho;
 * - as contas a receber e os comprovantes, que mudam na hora (o Pago e o clipe da parcela) e aparecem em mais de um lugar: o
 *   cartao Pagamento, o "Falta receber" do topo e a aba Anexos. Ficam aqui, e nao numa releitura da pagina, porque ela releria
 *   o pedido no Bling e o que esta digitado se perderia.
 */
const Contexto = createContext(null);
export const useVendaAberta = () => useContext(Contexto);

const aparado = (valor) => (typeof valor === "string" ? valor.trim() : valor);
const iguais = (a, b) => JSON.stringify(aparado(a) ?? null) === JSON.stringify(aparado(b) ?? null);

/** As chaves dos campos no formato que o servidor recebe: "item:2" vira uma linha de `itens`. */
function mudancasDe(pendentes) {
  const mudancas = {};
  for (const [chave, { valor }] of Object.entries(pendentes)) {
    if (chave.startsWith("item:")) (mudancas.itens ??= []).push({ ...valor, indice: Number(chave.slice(5)) });
    else mudancas[chave] = valor;
  }
  return mudancas;
}

/** `reler`: depois do Salvar, le a venda de novo no servidor e redesenha a tela do zero, no mesmo lugar (28/12/2026). */
export function VendaAberta({ pedido, reler = null, children }) {
  // `pendentes`: { chave: { valor, erro } }. `salvos`: o que ja entrou nesta abertura (o Bling pode recusar o resto depois).
  const [pendentes, setPendentes] = useState({});
  const [salvos, setSalvos] = useState({});
  const [contas, setContas] = useState(pedido.contas ?? null);
  const [anexos, setAnexos] = useState(pedido.anexos ?? []);
  const atuais = useRef(pendentes);

  const mudarPendentes = useCallback((novos) => {
    atuais.current = novos;
    setPendentes(novos);
  }, []);
  const mudarCampo = useCallback(
    (chave, valor, base, erro = null) => {
      // Mudou de novo: o "Venda N salva. Desfazer" sai, porque desfazer rele a tela e o digitado agora se perderia.
      esquecerVendaSalva();
      const { [chave]: _antes, ...outros } = atuais.current;
      mudarPendentes(iguais(valor, base) && !erro ? outros : { ...outros, [chave]: { valor, erro } });
    },
    [mudarPendentes],
  );

  /** Grava as mudancas pendentes de uma vez. Sem nenhuma, `{ ok: true, anterior: null }`. */
  const salvar = useCallback(async () => {
    const enviados = atuais.current;
    if (!Object.keys(enviados).length) return { ok: true, anterior: null };
    const erro = Object.values(enviados).find((campo) => campo.erro)?.erro;
    if (erro) return { ok: false, erro };
    const resposta = await salvarNoRiseAcao(pedido.id, mudancasDe(enviados)).catch(() => null);
    if (!resposta?.ok) return { ok: false, erro: resposta?.erro ?? "Sem resposta do servidor. Tente de novo." };
    setSalvos((antes) => ({ ...antes, ...Object.fromEntries(Object.entries(enviados).map(([chave, { valor }]) => [chave, valor])) }));
    mudarPendentes({});
    return { ok: true, anterior: resposta.anterior };
  }, [mudarPendentes, pedido.id]);

  const marcarPago = useCallback(
    async (contaId, pago, data) => {
      const resposta = await marcarParcelaAcao(pedido.id, contaId, pago, data).catch(() => null);
      if (resposta?.ok) setContas(resposta.contas);
      return resposta ?? { ok: false, erro: "Sem resposta do servidor. Tente de novo." };
    },
    [pedido.id],
  );
  const comprovante = useMemo(() => acoesDoComprovante({ pedido: pedido.id }, setAnexos), [pedido.id]);

  const valor = useMemo(
    () => ({ pedidoId: pedido.id, pendentes, salvos, mudou: Object.keys(pendentes).length > 0, mudarCampo, salvar, reler, contas, marcarPago, anexos, setAnexos, comprovante }),
    [pedido.id, pendentes, salvos, mudarCampo, salvar, reler, contas, marcarPago, anexos, comprovante],
  );
  return <Contexto value={valor}>{children}</Contexto>;
}

/**
 * Um campo da venda que espera o Salvar do topo: `[valor, mudar, mudou]`. `doServidor` e o que a pagina leu; `erro` (2o argumento de
 * `mudar`) impede o Salvar enquanto o digitado nao serve. Fora de uma venda aberta (a venda nova) o campo so mostra.
 */
export function useCampoDaVenda(chave, doServidor) {
  const venda = useVendaAberta();
  const base = venda && chave in venda.salvos ? venda.salvos[chave] : doServidor;
  const pendente = venda?.pendentes[chave];
  const mudar = (novo, erro = null) => venda?.mudarCampo(chave, novo, base, erro);
  return [pendente ? pendente.valor : base, mudar, Boolean(pendente)];
}

/** O clipe da parcela: `anexar(parcela, arquivo, antigo)` (com `antigo`, troca) e `excluir(anexo)`. `dono` = { pedido } ou { rascunho }. */
export function acoesDoComprovante(dono, aoMudar) {
  const concluir = (resposta) => {
    if (resposta?.ok) aoMudar(resposta.anexos);
    return resposta ?? { ok: false, erro: "Não foi possível concluir. O arquivo pode ser grande demais." };
  };
  return {
    async anexar(parcela, arquivo, antigo = null) {
      const dados = new FormData();
      if (dono.pedido) dados.set("pedido", dono.pedido);
      else dados.set("rascunho", String(dono.rascunho));
      dados.set("parcela", String(parcela));
      dados.set("arquivo", arquivo);
      if (antigo) dados.set("trocando", antigo.id);
      return concluir(await anexarComprovanteAcao(dados).catch(() => null));
    },
    async excluir(anexo) {
      return concluir(await excluirComprovanteAcao({ ...dono, anexoId: anexo.id }).catch(() => null));
    },
  };
}

/** O comprovante de uma parcela (o mais novo, se houver mais de um). */
export const comprovanteDaParcela = (anexos, parcela) => (anexos ?? []).filter((anexo) => anexo.grupo === "COMPROVANTE" && anexo.parcela === parcela).at(-1) ?? null;
