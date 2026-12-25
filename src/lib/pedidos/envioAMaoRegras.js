import { hojeEmSaoPaulo } from "@/lib/propostas/regras";

/**
 * Os passos do envio marcados A MAO (pedido do dono em 25/12/2026: "para transportadora que nao possuem etiquetas via API
 * deve ser possivel marcar manualmente"): so a venda do Bling (inclui a criada pelo Rise) sem etiqueta comprada pelo Rise.
 * Postado e Em transito ficam so no Rise (`extrasDoRise.envioAMao`); Entregue e a marca de `entrega.js`, que tambem passa o
 * pedido para "Atendido" no Bling. Regras puras, sem banco: a tela, o MCP e o servidor decidem igual.
 */
export const PASSOS_A_MAO = ["POSTADO", "EM_TRANSITO", "ENTREGUE"];
export const NOME_DO_PASSO = { POSTADO: "Postado", EM_TRANSITO: "Em trânsito", ENTREGUE: "Entregue" };
export const NIVEL_DO_PASSO = { POSTADO: 2, EM_TRANSITO: 3, ENTREGUE: 4 };
export const MAXIMO_DO_RASTREIO = 60;
// Com a compra em curso a etiqueta ja pode existir no Melhor Envio: conta como comprada.
export const STATUS_COM_ETIQUETA = ["COMPRANDO", "A_POSTAR", "POSTADO", "ENTREGUE", "NAO_ENTREGUE", "COM_PROBLEMA"];

const CHAVE = { POSTADO: "postado", EM_TRANSITO: "transito" };
const NIVEL_DO_ENVIO = { SEM_ENVIO: 0, A_POSTAR: 1, POSTADO: 2, EM_TRANSITO: 3, ENTREGUE: 4 };
const JA_ENTREGUE = new Set(["ENTREGUE", "FINALIZADO"]);
const NAO_SAIU = new Set(["AGUARDANDO_PAGAMENTO", "PAGO", "AGUARDANDO_PECAS", "EM_SEPARACAO"]);

function passoGuardado(passo) {
  if (typeof passo?.em !== "string" || Number.isNaN(Date.parse(passo.em))) return null;
  return { em: passo.em, por: typeof passo.por === "string" ? passo.por : null };
}

/** A marca conferida: { postado, transito, rastreio, statusAntes }; null sem nada valido. */
export function envioAMaoGuardado(bruto) {
  if (!bruto || typeof bruto !== "object" || Array.isArray(bruto)) return null;
  const postado = passoGuardado(bruto.postado);
  const transito = passoGuardado(bruto.transito);
  const rastreio = typeof bruto.rastreio === "string" && bruto.rastreio.trim() ? bruto.rastreio.trim() : null;
  if (!postado && !transito && !rastreio) return null;
  return { postado, transito, rastreio, statusAntes: typeof bruto.statusAntes === "string" ? bruto.statusAntes : null };
}

/** O status e o envio com a marca por cima do que o Bling diz. Nunca regride: o que ja andou mais (ou acabou) fica como esta. */
export function comEnvioAMao({ status, statusDoEnvio }, { envioAMao = null, entregueAMao = null } = {}) {
  if (status === "CANCELADO" || status === "DEVOLVIDO") return { status, statusDoEnvio };
  if (JA_ENTREGUE.has(status)) return { status, statusDoEnvio: entregueAMao ? "ENTREGUE" : statusDoEnvio };
  const passo = envioAMao?.transito ? "EM_TRANSITO" : envioAMao?.postado ? "POSTADO" : null;
  if (!passo) return { status, statusDoEnvio };
  return {
    status: NAO_SAIU.has(status) ? "ENVIADO" : status,
    statusDoEnvio: (NIVEL_DO_ENVIO[statusDoEnvio] ?? 0) >= NIVEL_DO_ENVIO[passo] ? statusDoEnvio : passo,
  };
}

/** O `envio` que a tela, o PDF e o MCP mostram: o rastreio digitado e a data de postagem marcada entram no do canal. */
export function envioComAMao(envio, envioAMao) {
  if (!envioAMao) return envio;
  return {
    ...(envio ?? {}),
    ...(envioAMao.rastreio ? { rastreio: envioAMao.rastreio } : {}),
    ...(envioAMao.postado ? { historico: { ...(envio?.historico ?? {}), postadoEm: envioAMao.postado.em } } : {}),
  };
}

/**
 * O que a venda oferece: `motivo` (nada pode ser marcado e por que), `nivel` (quantos dos 4 passos ja foram) e `desfazer`
 * (o passo marcado a mao mais adiantado: um por vez, de tras para a frente).
 */
export function ofertaDoEnvioAMao({ origem, status, statusDoEnvio, entregueAMao = null, envioAMao = null, soServico = false }, { temEtiqueta = false } = {}) {
  const entregue = JA_ENTREGUE.has(status);
  const nivel = entregue ? 4 : (NIVEL_DO_ENVIO[statusDoEnvio] ?? 0);
  const desfazer = entregue ? (entregueAMao ? "ENTREGUE" : null) : envioAMao?.transito ? "EM_TRANSITO" : envioAMao?.postado ? "POSTADO" : null;
  const motivo =
    origem !== "BLING"
      ? "O envio desta venda vem do canal de venda"
      : status === "CANCELADO"
        ? "Venda cancelada"
        : status === "DEVOLVIDO"
          ? "Venda devolvida"
          : soServico
            ? "Venda só de serviço, sem envio"
            : // Marcada antes de comprar a etiqueta: o desfazer continua aberto, senao a marca ficaria presa.
              temEtiqueta && !desfazer
              ? "Os passos acompanham a etiqueta comprada pelo Rise"
              : entregue && !entregueAMao
                ? "Venda já entregue"
                : null;
  return { motivo, nivel, desfazer: motivo ? null : desfazer, temEtiqueta };
}

/** Por que este passo nao pode ser marcado; null quando pode. O passo atual, marcado a mao, pode: troca a data e o rastreio. */
export function motivoDoPasso(passo, oferta) {
  if (oferta.motivo) return oferta.motivo;
  if (oferta.desfazer === passo) return null;
  if (oferta.temEtiqueta) return "Os passos acompanham a etiqueta comprada pelo Rise";
  if (oferta.nivel >= NIVEL_DO_PASSO[passo]) return oferta.desfazer ? "Passo já feito: desfaça o atual antes" : "Passo já feito";
  return null;
}

/** A data escolhida (AAAA-MM-DD) em instante. Hoje guarda a hora de agora; outro dia, o meio-dia de Brasilia. */
export function instanteDoPasso(dia, { agora = new Date(), aPartirDe = null, nomeDoAnterior = "a venda" } = {}) {
  const hoje = hojeEmSaoPaulo(agora);
  if (dia === null || dia === undefined || dia === "" || dia === hoje) return { ok: true, em: agora.toISOString() };
  const lida = /^\d{4}-\d{2}-\d{2}$/.test(String(dia)) ? new Date(`${dia}T12:00:00-03:00`) : null;
  if (!lida || Number.isNaN(lida.getTime()) || hojeEmSaoPaulo(lida) !== dia) return { ok: false, erro: "Data inválida." };
  if (dia > hoje) return { ok: false, erro: "A data não pode ser futura." };
  if (aPartirDe && dia < hojeEmSaoPaulo(new Date(aPartirDe))) return { ok: false, erro: `A data não pode ser antes de ${nomeDoAnterior}.` };
  return { ok: true, em: lida.toISOString() };
}

/** A marca nova com o passo escolhido. Passo pulado fica sem data: nada e inventado. */
export function marcarPasso(envioAMao, passo, { em, por = null, rastreio, statusAntes = null }) {
  const nova = { ...(envioAMao ?? {}) };
  if (CHAVE[passo]) nova[CHAVE[passo]] = { em, por };
  if (rastreio !== undefined) nova.rastreio = rastreio || null;
  nova.statusAntes = envioAMao?.statusAntes ?? statusAntes;
  return envioAMaoGuardado(nova);
}

/** A marca sem o passo desfeito; sem nenhum passo, o rastreio digitado sai junto. */
export function desfazerPasso(envioAMao, passo) {
  const nova = { ...(envioAMao ?? {}) };
  if (CHAVE[passo]) nova[CHAVE[passo]] = null;
  return nova.postado || nova.transito ? envioAMaoGuardado(nova) : null;
}
