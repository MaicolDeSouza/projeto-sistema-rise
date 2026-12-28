/**
 * O que so o Rise guarda NA VENDA (`PedidoDeVenda.extrasDoRise`), conferido. Puro, sem banco.
 *
 * - `garantia` e `itens` (prazo e observacao de cada item): editados na venda (24/12/2026). `itens` nulo = a venda ainda
 *   le do registro de trabalho ou da proposta.
 * - `vendedor` e `emailsNf` (24/12/2026, pedidos do dono: Vendedor na venda e os e-mails que recebem o XML e o DANFE):
 *   salvos na hora, em qualquer canal e depois da nota. Texto vazio = o dono apagou de proposito; ausente = nunca mexeu
 *   (vale o da proposta, ou os e-mails do cadastro do cliente).
 * - `semNf` (25/12/2026): a venda sai sem nota fiscal e o imposto nao entra no lucro. So grava `true`.
 * - `pagamento` (25/12/2026): a condicao que o dono escolheu, porque o Bling so guarda as parcelas (`pagamentoGuardado.js`).
 * - `pagamentoCombinado` (27/12/2026): o pagamento mudado depois da nota, que o Bling nao aceita (`pagamentoCombinado.js`).
 * - `freteCombinado` (27/12/2026): o frete mudado depois da nota, pelo mesmo motivo (`freteCombinado.js`).
 * - `envioAMao` (25/12/2026): os passos do envio marcados a mao e o rastreio digitado (`envioAMaoRegras.js`).
 */

import { envioAMaoGuardado } from "./envioAMaoRegras";

export const GARANTIA_PADRAO_DA_VENDA = "90 dias";
export const MAXIMO_DE_EMAILS_DA_NOTA = 10;
const EMAIL_VALIDO = /^[^\s@,;]+@[^\s@,;]+[.][^\s@,;]+$/;

export function extrasGuardados(bruto) {
  if (!bruto || typeof bruto !== "object" || Array.isArray(bruto)) return null;
  return {
    garantia: typeof bruto.garantia === "string" ? bruto.garantia : null,
    itens: Array.isArray(bruto.itens)
      ? bruto.itens.map((item) => ({
          sku: item?.sku ?? null,
          prontaEntrega: item?.prontaEntrega !== false,
          prazoDiasUteis: item?.prontaEntrega === false ? Number(item?.prazoDiasUteis) || null : null,
          observacao: typeof item?.observacao === "string" && item.observacao.trim() ? item.observacao : null,
        }))
      : null,
    ...(typeof bruto.vendedor === "string" ? { vendedor: bruto.vendedor } : {}),
    ...(typeof bruto.emailsNf === "string" ? { emailsNf: bruto.emailsNf } : {}),
    ...(bruto.semNf === true ? { semNf: true } : {}),
    ...(bruto.pagamento && typeof bruto.pagamento === "object" ? { pagamento: bruto.pagamento } : {}),
    ...(Array.isArray(bruto.pagamentoCombinado?.linhas) ? { pagamentoCombinado: bruto.pagamentoCombinado } : {}),
    ...(typeof bruto.freteCombinado?.porConta === "string" ? { freteCombinado: bruto.freteCombinado } : {}),
    ...(entregaGuardada(bruto.entregue) ? { entregue: entregaGuardada(bruto.entregue) } : {}),
    ...(envioAMaoGuardado(bruto.envioAMao) ? { envioAMao: envioAMaoGuardado(bruto.envioAMao) } : {}),
  };
}

/** Venda marcada "Sem NF" (25/12/2026)? So a do Bling: no Mercado Livre e na Loja Integrada a nota e do canal. */
export const vendaSemNf = (pedido) => pedido?.origem === "BLING" && extrasGuardados(pedido.extrasDoRise)?.semNf === true;
export const SEM_NF = "Venda marcada como Sem NF.";

/** A entrega marcada a mao (25/12/2026, `lib/pedidos/entrega.js`): { em, por, situacaoAntes }; null sem data valida. */
export function entregaGuardada(entregue) {
  if (typeof entregue?.em !== "string" || Number.isNaN(Date.parse(entregue.em))) return null;
  return { em: entregue.em, por: typeof entregue.por === "string" ? entregue.por : null, situacaoAntes: Number(entregue.situacaoAntes) || null };
}

/** O que continua na venda depois do Salvar que manda tudo ao Bling (vendedor, e-mails, Sem NF, condicao, entrega, envio a mao); null sem nada. O pagamento e o frete combinados nao: o Salvar os leva ao Bling. */
export function extrasQueFicam(bruto) {
  const guardados = extrasGuardados(bruto);
  if (!guardados) return null;
  const fica = {};
  if (typeof guardados.vendedor === "string") fica.vendedor = guardados.vendedor;
  if (typeof guardados.emailsNf === "string") fica.emailsNf = guardados.emailsNf;
  if (guardados.entregue) fica.entregue = guardados.entregue;
  if (guardados.envioAMao) fica.envioAMao = guardados.envioAMao;
  if (guardados.semNf) fica.semNf = true;
  if (guardados.pagamento) fica.pagamento = guardados.pagamento;
  return Object.keys(fica).length ? fica : null;
}

/** "a@x.com; b@y.com" em lista, sem repetir. `invalidos` traz o que nao e e-mail (a tela recusa com o texto digitado). */
export function listaDeEmails(texto) {
  const vistos = new Set();
  const validos = [];
  const invalidos = [];
  for (const parte of String(texto ?? "").split(/[;,\n]/)) {
    const email = parte.trim();
    if (!email) continue;
    if (!EMAIL_VALIDO.test(email)) invalidos.push(email);
    else if (!vistos.has(email.toLowerCase())) {
      vistos.add(email.toLowerCase());
      validos.push(email);
    }
  }
  return { validos, invalidos };
}

/** Os e-mails que a venda mostra no cartao Nota fiscal: os digitados nela, senao os de NF do cadastro, senao o principal. */
export function emailsDaNotaDaVenda({ extras, cliente, emailDoComprador }) {
  if (typeof extras?.emailsNf === "string") return { texto: extras.emailsNf, digitado: true };
  const doCadastro = (cliente?.emailsNotaFiscal ?? []).map((email) => String(email ?? "").trim()).filter(Boolean);
  const principal = [cliente?.email, emailDoComprador].map((email) => String(email ?? "").trim()).find(Boolean);
  const lista = doCadastro.length ? doCadastro : principal ? [principal] : [];
  return { texto: listaDeEmails(lista.join("; ")).validos.join("; "), digitado: false };
}
