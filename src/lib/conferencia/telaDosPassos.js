/**
 * Regras PURAS da tela dos passos da venda (entrega 3a, Task 7): o que o popup "Conferir vendas" e a tela da venda
 * decidem a partir do retrato, sem banco e sem rede. Moram aqui para o teste as alcancar sem o React; o desenho fica em
 * `PassosDaVenda.jsx` e `RodapeDoPedido.jsx`.
 */

import { NOTA_AUTORIZADA } from "./passos.js";

// So nestes canais quem manda o e-mail da nota e o Rise (o ML entrega a nota dele ao comprador).
const CANAIS_DO_EMAIL = new Set(["BLING", "LOJA_INTEGRADA"]);

export const COMO_VAI_NA_TELA = Object.freeze([
  { valor: "TRANSPORTADORA", rotulo: "Transportadora" },
  { valor: "MOTOBOY", rotulo: "Motoboy" },
  { valor: "RETIRADA", rotulo: "Retirar na loja" },
]);

/**
 * O passo que leva o UNICO botao em destaque: o primeiro aberto, ou o "incerta" (o Verificar e o proximo passo dela).
 * Esperando nao entra: o Atualizar e secundario, quem resolve e a Sefaz.
 */
export function passoEmDestaque(passos) {
  return (passos ?? []).find((p) => p.estado === "aberto" || p.estado === "incerta")?.id ?? null;
}

export const notaAutorizada = (nota) => NOTA_AUTORIZADA.has(String(nota?.status ?? "").toLowerCase());

/** O "Reenviar e-mail" da nota: so com a nota autorizada e no canal em que o Rise manda o e-mail. */
export const podeReenviarEmail = (canal, nota) => CANAIS_DO_EMAIL.has(canal) && notaAutorizada(nota);

/**
 * O aviso ambar do e-mail da nota, em uma linha, ou null (enviado, enviando ou ainda nao tentado). Ruling R13: a 3a falha
 * encerra as tentativas; o aviso fica ate o Reenviar dar certo.
 */
export function avisoDoEmail(nota) {
  const resultado = String(nota?.emailResultado ?? "");
  if (resultado === "SEM_EMAIL") return "Cliente sem e-mail: a nota não foi enviada.";
  if (resultado === "TRAVA") return "E-mail da nota não enviado (trava EMAIL_ENVIO).";
  if (resultado.startsWith("FALHA")) {
    const motivo = resultado.replace(/^FALHA:?\s*/, "").replace(/\.$/, "");
    return motivo ? `E-mail da nota não enviado: ${motivo}.` : "E-mail da nota não enviado.";
  }
  return null;
}

/**
 * O menu ⋮ do passo 1: sem a nota feita, achar a nota emitida fora do Rise (Buscar) ou anexar o XML (Informar). Na
 * "incerta" de um gerar-nfe sem resposta (sem `notaEm`), tambem o "Conferi no Bling: não há nota" (revisao final, I-5): o
 * Verificar sem nota nao libera o Gerar, e esta e a saida quando o painel do Bling mostra que nao ha nota.
 */
export function opcoesDaNota(passo, { canal, nota } = {}) {
  if (!passo) return [];
  if (passo.estado === "feito") return podeReenviarEmail(canal, nota) ? ["reenviarEmail"] : [];
  // So o "Gerar NF" do Bling deixa a venda "incerta"; o servidor confere a origem de novo.
  const semNota = passo.estado === "incerta" && nota?.incerta && !nota?.em;
  return ["buscarNota", "informarNota", ...(semNota ? ["semNotaNoBling"] : [])];
}

/**
 * O menu ⋮ do passo 3: "Informar etiqueta" (a comprada fora do Rise) so na venda por transportadora, nunca no ML (a
 * etiqueta e dele) e so enquanto o passo nao esta feito. Vale tambem para a LI com o passo fechado pelo Enviali (R18).
 */
export function podeInformarEtiqueta(passo, { canal, comoVai } = {}) {
  if (!passo || passo.id !== "gerarEtiqueta") return false;
  if (canal === "MERCADO_LIVRE" || comoVai !== "TRANSPORTADORA") return false;
  return passo.estado !== "feito";
}

// Onde se cancela a nota de cada canal (o Rise nunca cancela nota).
const PAINEL_DA_NOTA = { BLING: "no painel do Bling", LOJA_INTEGRADA: "no painel da Loja Integrada", MERCADO_LIVRE: "no Mercado Livre" };
// Etiqueta do Melhor Envio que ja custou: o reabrir nao a cancela.
const ETIQUETA_PAGA = new Set(["A_POSTAR", "POSTADO"]);

/**
 * O aviso do "Reabrir conferência" quando a venda ja tem a nota autorizada ou a etiqueta (comprada no Rise ou informada a
 * mao), ou null (revisao final, I-2). Reabrir para trocar um item nao mexe na nota nem na etiqueta: sem o aviso, quem
 * reabre acha que a nota acompanha a troca.
 */
export function avisoDoReabrir({ origem, nf, envio, etiquetaManual } = {}) {
  const temEtiqueta = ETIQUETA_PAGA.has(envio?.status) || Boolean(etiquetaManual);
  if (notaAutorizada(nf)) {
    const numero = nf?.numero ? ` ${nf.numero}` : "";
    return `Esta venda já tem a nota${numero}${temEtiqueta ? " e a etiqueta" : ""}. Reabrir não muda a nota: para corrigir, cancele ${PAINEL_DA_NOTA[origem] ?? "no painel do canal"}.`;
  }
  return temEtiqueta ? "Esta venda já tem a etiqueta. Reabrir não muda a etiqueta: para trocar, cancele a etiqueta antes." : null;
}

/** "Como vai" so aparece fora do ML (lá todo envio e pela etiqueta do proprio ML). */
export const mostraComoVai = (canal) => canal !== "MERCADO_LIVRE";

// R19: o leitor de codigo de barras "digita" o codigo e fecha com Enter, em rajada (poucos ms entre as teclas). Um bipe que
// chega logo depois de a janela "Gerar NF" abrir nao pode emitir nota: so vale o Enter que vem com a janela aberta ha um
// tempo e sem tecla logo antes. O clique no botao nao passa por aqui.
export const ENTER_DEPOIS_DE_ABRIR_MS = 600;
export const ENTER_DEPOIS_DE_TECLA_MS = 300;

export function enterConfirma({ abertoEm, ultimaTeclaEm, agora } = {}) {
  if (typeof abertoEm !== "number" || typeof agora !== "number") return false;
  if (agora - abertoEm < ENTER_DEPOIS_DE_ABRIR_MS) return false;
  return typeof ultimaTeclaEm !== "number" || agora - ultimaTeclaEm >= ENTER_DEPOIS_DE_TECLA_MS;
}
