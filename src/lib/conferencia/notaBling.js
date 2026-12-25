import { config, notaLiberada } from "@/lib/integracoes/config";
import { clienteBling } from "@/lib/blingSync/cliente";
import { nfDoBling } from "@/lib/pedidos/bling";
import { SEM_NF, vendaSemNf } from "@/lib/pedidos/extras";
import { podeConferir } from "@/lib/conferencia/regras";
import {
  TRAVA_DO_CLIQUE_MS,
  autorizadaNoPedido,
  codigosDaVenda,
  emissaoEmCurso,
  emitirComTrava,
  gravar,
  lerConferencia,
  liberarIncertaSemNota,
  marcarIncertaAntesDoPost,
  marcarNotaPerdida,
  pegarTravaDoClique,
  recusaDoConferi,
  registrarVerificarSemNota,
  semEmissaoNoAr,
  semGancho,
  soltarTravaDoClique,
} from "@/lib/conferencia/notaComum";

// A maquina de "uma nota so" mora em notaComum.js (o Bling e o Mercado Livre a dividem); estas saidas ficam aqui porque
// quem ja importava delas (banco.js, testes) continua importando de notaBling.
export { TRAVA_DO_CLIQUE_MS, autorizadaNoPedido, codigosDaVenda, emissaoEmCurso, gravar, lerConferencia, pegarTravaDoClique, semEmissaoNoAr, soltarTravaDoClique };

/**
 * Conferencia de vendas, entrega 3a: o "Gerar NF" da venda do Bling (plano 2026-12-06, Task 3). Nota fiscal e ato sem
 * Desfazer, entao a regra aqui e SAIR UMA NOTA SO, mesmo com clique duplo, duas abas, Bling lento ou resposta perdida:
 *
 * - le antes de escrever: o pedido do Bling (e o id ja guardado no `PedidoDeVenda.nf`) diz se ja ha nota; autorizada
 *   termina sem escrever, pendente ou rejeitada e REENVIADA (a mesma), e so sem nota o `gerar-nfe` cria outra;
 * - trava do clique: `notaEmissaoEm` gravado por `updateMany` condicional (so um clique passa; 2 min soltam a trava de
 *   quem caiu no meio), solto no `finally` so por quem a pegou;
 * - "incerta" gravada ANTES do POST que cria a nota e tirada so com a resposta: se o processo cair ou a resposta se
 *   perder (tempo esgotado, rede, 500/502/504), a venda fica com o Verificar (so leitura) e nenhuma emissao passa ate ele;
 * - o Bling e chamado sem o e-mail dele (`enviarEmail=false`): quem manda e o Rise (`aoAutorizar`, ligado na Task 4).
 *
 * O contrato do Bling usado aqui (gerar-nfe, enviar, a situacao e a rejeicao) NUNCA foi medido: e o da documentacao v3,
 * lido de forma defensiva. Na 1a nota real: o `notaFiscal.id` do pedido logo depois do gerar-nfe e o formato da rejeicao.
 * A nota mora no pedido (`PedidoDeVenda.nf`, a mesma forma da leitura, `nfDoBling`); a conferencia guarda so o controle.
 */

export const MENSAGENS_DA_NOTA = Object.freeze({
  expirou: "O acesso ao Bling expirou. Reconecte em Configurações › Integrações.",
  semPermissao: "O Bling não deu permissão de nota ao Rise.",
  naoRespondeu: "O Bling não respondeu. Tente de novo em 1 minuto.",
  incerta: "Não sei se o Bling criou a nota. Clique em Verificar.",
  perdida: "O Rise já enviou uma nota desta venda e não a acha no Bling. Confira no painel do Bling e use Buscar nota.",
  verifiqueAntes: "Verifique antes: não sei se o Bling criou a nota.",
  semResposta: "O Bling não respondeu ao Gerar NF e a nota ainda não aparece. Confira no painel do Bling: com nota, use Buscar nota; sem nota, use ⋮ › Conferi no Bling: não há nota.",
  emAndamento: "Outra emissão desta nota está em andamento.",
  naoEhBling: "Esta venda não é do Bling.",
  semEmbalagem: "Escolha a embalagem.",
  naoAchada: "Conferência não encontrada.",
  rejeitada: "Nota rejeitada pela Sefaz.",
  semVolta: (numero, situacao) => `A nota ${numero ?? ""} está ${situacao} no Bling. Resolva no painel do Bling.`.replace("  ", " "),
});
const M = MENSAGENS_DA_NOTA;

const LEITURAS = 5;
const ENTRE_LEITURAS_MS = 3000;

// `situacao` da NF-e do Bling (SITUACAO_DA_NFE em pedidos/bling.js).
const AUTORIZADA = new Set([5, 6]);
const REENVIAR = new Set([1, 4]); // pendente e rejeitada: a MESMA nota volta para a Sefaz
const REJEITADA = 4;
// Sem volta pelo Rise: outra nota para a mesma venda e decisao de quem cuida do fiscal, no painel do Bling.
const SEM_VOLTA = { 2: "cancelada", 9: "denegada", 11: "bloqueada" };

const esperarDeVerdade = (ms) => new Promise((resolver) => setTimeout(resolver, ms));

function mensagemDoBling(dados) {
  const erro = dados?.error ?? {};
  const campos = (Array.isArray(erro.fields) ? erro.fields : []).map((campo) => String(campo?.msg ?? "").trim()).filter(Boolean);
  const texto = campos.length ? campos.join("; ") : String(erro.description ?? erro.message ?? "").trim();
  return texto ? texto.slice(0, 300) : null;
}

/**
 * A frase da tela para uma falha do Bling: a resposta (`{ status, dados }`) ou o erro lancado. `repetirSeguro` diz se e
 * certo que o Bling NAO fez o pedido; depois de um POST, falso vira "incerta" (o Verificar).
 * @returns {{ mensagem: string, repetirSeguro: boolean }}
 */
export function erroDoBling(erro) {
  const status = Number(erro?.status);
  if (!Number.isFinite(status) || erro instanceof Error) {
    const texto = String(erro?.message ?? erro ?? "");
    // Recusas de antes do pedido sair: a trava de escrita e o token (renovacao recusada ou sem conexao).
    if (/Escrita bloqueada/i.test(texto)) return { mensagem: texto, repetirSeguro: true };
    if (/oauth\/token/i.test(texto)) return { mensagem: M.naoRespondeu, repetirSeguro: true };
    if (/n[aã]o conectado|Token do Bling|pedido de token|Reconecte/i.test(texto)) return { mensagem: M.expirou, repetirSeguro: true };
    // Tempo esgotado ou rede caida: o pedido pode ter chegado ao Bling.
    return { mensagem: M.naoRespondeu, repetirSeguro: false };
  }
  if (status === 401) return { mensagem: M.expirou, repetirSeguro: true };
  if (status === 403) return { mensagem: M.semPermissao, repetirSeguro: true };
  // 429 (limite) e 503 (fora do ar) nao processaram; 500, 502 e 504 podem ter processado antes de cair.
  if (status === 429 || status === 503) return { mensagem: M.naoRespondeu, repetirSeguro: true };
  if (status >= 500) return { mensagem: M.naoRespondeu, repetirSeguro: false };
  return { mensagem: mensagemDoBling(erro.dados) ?? `O Bling recusou (HTTP ${status}).`, repetirSeguro: true };
}

/** O motivo da rejeicao que a nota traz (nome do campo nao medido: os provaveis, nesta ordem). */
function motivoDaRejeicao(nfe) {
  for (const chave of ["motivoRejeicao", "mensagemRejeicao", "mensagemSefaz", "xMotivo", "motivo"]) {
    const texto = String(nfe?.[chave] ?? "").trim();
    if (texto) return texto.slice(0, 300);
  }
  return M.rejeitada;
}

/** O id da nota que o gerar-nfe devolveu (`data.id` ou `data.idNotaFiscal`), ou null. */
function idDaNota(dados) {
  const dado = dados?.data ?? {};
  for (const valor of [dado.id, dado.idNotaFiscal]) {
    const id = Number(valor);
    if (Number.isSafeInteger(id) && id > 0) return id;
  }
  return null;
}

/** `{ dados }` da leitura, ou `{ erro, naoAchada }`. Leitura repete sozinha no httpClient; aqui so traduz a falha. */
async function ler(cliente, caminho) {
  let resposta;
  try {
    resposta = await cliente.get(caminho);
  } catch (erro) {
    return { erro: erroDoBling(erro).mensagem };
  }
  if (!resposta?.ok) return { erro: erroDoBling(resposta ?? {}).mensagem, naoAchada: resposta?.status === 404 };
  return { dados: resposta.dados };
}

/**
 * A nota da venda no Bling agora: o `notaFiscal.id` do pedido e, sem ele, o id ja gravado no `PedidoDeVenda.nf` (o
 * gerar-nfe o grava na hora; se o pedido do Bling nao mostrar a nota logo, o clique seguinte ainda a acha).
 * @returns {Promise<{ nfe: object|null, erro?: string }>}
 */
async function notaAtual(cliente, pedido) {
  const lido = await ler(cliente, `/pedidos/vendas/${pedido.idExterno}`);
  if (lido.erro) return { erro: lido.erro };
  const doPedido = Number(lido.dados?.data?.notaFiscal?.id ?? 0);
  const guardado = pedido.nf?.origem === "BLING" ? Number(pedido.nf?.idExterno ?? 0) : 0;
  const notaId = doPedido > 0 ? doPedido : guardado > 0 ? guardado : 0;
  if (!notaId) return { nfe: null };
  const nota = await ler(cliente, `/nfe/${notaId}`);
  // So o id guardado pode sumir (nota pendente apagada no painel); a nota que o pedido aponta tem que existir.
  if (nota.naoAchada && doPedido <= 0) return { nfe: null };
  if (nota.erro) return { erro: nota.erro };
  return { nfe: nota.dados?.data ?? null };
}

/** A recusa antes de qualquer chamada ao Bling (o texto), ou null. */
function recusaAntes(conferencia, travas) {
  const trava = notaLiberada("BLING", travas);
  if (!trava.ok) return trava.motivo;
  if (!conferencia.embalagemId) return M.semEmbalagem;
  if (conferencia.pedido.origem !== "BLING") return M.naoEhBling;
  if (vendaSemNf(conferencia.pedido)) return SEM_NF;
  const { pode, motivo } = podeConferir(conferencia.pedido.status);
  if (!pode) return motivo;
  return null;
}

/**
 * Gera (ou retoma) a nota da venda do Bling. Ordem fixa: recusas, trava do clique, leitura do pedido e da nota,
 * gerar-nfe so sem nota, enviar sem o e-mail do Bling, ate 5 leituras com 3 s entre elas.
 * @param {string} conferenciaId
 * @param {{ login?: string|null, bling?: object, esperar?: (ms: number) => Promise<void>, travas?: object, aoAutorizar?: (conferenciaId: string) => Promise<void> }} [opcoes]
 * @returns {Promise<{ ok: true, aguardando?: true, conferencia: object } | { ok: false, erro: string, conferencia?: object }>}
 */
export async function emitirNotaDaConferencia(conferenciaId, { login = null, bling = null, esperar = esperarDeVerdade, travas = config.travas, aoAutorizar = semGancho, _antesDaTrava = null } = {}) {
  return emitirComTrava(conferenciaId, {
    mensagens: M,
    recusarAntes: (conferencia) => recusaAntes(conferencia, travas),
    obterCliente: () => bling ?? clienteBling(),
    aoAutorizar,
    antesDaTrava: _antesDaTrava,
    emitir: (ctx) => emitirDoBling(ctx, { login, esperar }),
  });
}

async function emitirDoBling(ctx, { login, esperar }) {
  const { id, cliente, conferencia, falhar, incerta } = ctx;
  const pedido = conferencia.pedido;
  const atual = await notaAtual(cliente, pedido);
  if (atual.erro) return falhar(atual.erro);
  let nfe = atual.nfe;
  let notaId = nfe ? Number(nfe.id) : null;

  if (nfe) {
    const situacao = Number(nfe.situacao);
    if (AUTORIZADA.has(situacao)) {
      // Emitida fora do Rise (painel do Bling): grava sem escrever nada no Bling.
      await gravar(id, { nf: nfDoBling(nfe), notaErro: null, notaIncerta: false, notaOrigem: conferencia.notaOrigem ?? "CANAL" });
      return { autorizou: true };
    }
    if (SEM_VOLTA[situacao]) return falhar(M.semVolta(nfe.numero, SEM_VOLTA[situacao]), { nf: nfDoBling(nfe) });
    await gravar(id, { nf: nfDoBling(nfe) });
  } else if (conferencia.notaEm) {
    // Ruling R8: o Rise ja mandou uma nota desta venda a Sefaz (`notaEm`) e agora nem o pedido do Bling nem o id gravado
    // a acham. Nota enviada nao some (cancelada continua no Bling), entao o mais provavel e o Rise ter perdido o id:
    // gerar de novo seria a 2a nota fiscal. Fica "incerta" (Verificar); sem a nota, resolve-se no painel do Bling e no
    // Buscar/Informar nota.
    // A frase diz a saida (R10): o Verificar so le, e sem a nota o Gerar recusaria de novo sem a pessoa saber por que.
    return marcarNotaPerdida(id, M);
  } else {
    // Sem nota: cria. "Incerta" e a trava renovada ANTES do POST, na mesma escrita: se o processo cair aqui, ninguem
    // gera outra ate o Verificar, mesmo depois que a trava do clique vencer.
    const renovada = await marcarIncertaAntesDoPost(id, ctx.trava);
    if (!renovada) return { erro: M.emAndamento };
    ctx.trava = renovada;
    let resposta;
    try {
      resposta = await cliente.post(`/pedidos/vendas/${pedido.idExterno}/gerar-nfe`);
    } catch (erro) {
      const falha = erroDoBling(erro);
      if (!falha.repetirSeguro) return incerta();
      return falhar(falha.mensagem, { notaIncerta: false });
    }
    if (!resposta?.ok) {
      const falha = erroDoBling(resposta ?? {});
      if (!falha.repetirSeguro) return incerta();
      return falhar(falha.mensagem, { notaIncerta: false });
    }
    notaId = idDaNota(resposta.dados);
    // Respondeu "ok" sem um id que o Rise entenda: a nota provavelmente existe.
    if (!notaId) return incerta();
    // O id vai ja para o pedido: o proximo clique retoma esta nota mesmo se o pedido do Bling nao a mostrar.
    await gravar(id, { notaIncerta: false, nf: nfDoBling({ id: notaId, situacao: 1 }) });
    nfe = { id: notaId, situacao: 1 };
  }

  if (REENVIAR.has(Number(nfe.situacao))) {
    let envio;
    try {
      envio = await cliente.post(`/nfe/${notaId}/enviar?enviarEmail=false`);
    } catch (erro) {
      const falha = erroDoBling(erro);
      if (!falha.repetirSeguro) return incerta();
      return falhar(falha.mensagem);
    }
    if (!envio?.ok) {
      const falha = erroDoBling(envio ?? {});
      if (envio?.status === 401 || envio?.status === 403 || envio?.status === 429 || envio?.status >= 500) {
        if (!falha.repetirSeguro) return incerta();
        return falhar(falha.mensagem);
      }
      // Os outros 4xx do enviar sao a recusa (a rejeicao da Sefaz, com o codigo): a nota fica e o clique seguinte a
      // reenvia. Relida para gravar a situacao dela.
      const relida = await ler(cliente, `/nfe/${notaId}`);
      return falhar(falha.mensagem, relida.dados?.data ? { nf: nfDoBling(relida.dados.data) } : {});
    }
    await gravar(id, { notaOrigem: "RISE", notaPor: login, notaEm: new Date(), notaErro: null });
  }

  // A Sefaz responde em segundos (ate ~30 s): 5 leituras, 3 s entre elas.
  let ultima = null;
  let erroDaLeitura = null;
  for (let leitura = 0; leitura < LEITURAS; leitura += 1) {
    if (leitura > 0) await esperar(ENTRE_LEITURAS_MS);
    const lida = await ler(cliente, `/nfe/${notaId}`);
    if (lida.erro) {
      erroDaLeitura = lida.erro;
      continue;
    }
    ultima = lida.dados?.data ?? null;
    const situacao = Number(ultima?.situacao);
    if (AUTORIZADA.has(situacao) || situacao === REJEITADA || SEM_VOLTA[situacao]) break;
  }
  if (!ultima) return falhar(erroDaLeitura ?? M.naoRespondeu);

  const situacao = Number(ultima.situacao);
  const nf = nfDoBling(ultima);
  if (AUTORIZADA.has(situacao)) {
    await gravar(id, { nf, notaErro: null, notaIncerta: false, notaOrigem: conferencia.notaOrigem ?? "RISE" });
    return { autorizou: true };
  }
  if (situacao === REJEITADA) return falhar(motivoDaRejeicao(ultima), { nf });
  if (SEM_VOLTA[situacao]) return falhar(M.semVolta(ultima.numero, SEM_VOLTA[situacao]), { nf });
  // Ainda na Sefaz: a situacao fica gravada e o passo mostra "Aguardando a Sefaz" com o Atualizar.
  await gravar(id, { nf });
  return { aguardando: true };
}

/**
 * O "Atualizar" (Sefaz demorando) e o "Verificar" (nota incerta): SO LE o pedido e a nota no Bling e grava o que achou.
 * Achou a nota: grava no pedido e tira a "incerta". Sem nota, nada e liberado (revisao final, I-5):
 *  - com `notaEm` (o Rise ja enviou uma nota e ela sumiu) a "incerta" sai e o erro da nota perdida fica: o Gerar continua
 *    recusando pela 2a guarda do R8, e o passo mostra a saida (R10);
 *  - sem `notaEm` a duvida e um gerar-nfe sem resposta. O Bling pode ter criado a nota sem liga-la ainda ao pedido (o
 *    `notaFiscal.id` do pedido logo depois do gerar-nfe NUNCA foi medido): tirar a "incerta" aqui reabria o Gerar e um 2o
 *    clique criaria a 2a nota fiscal. A marca fica, com a frase da saida; so a tiram a nota achada (este Verificar, o
 *    Buscar, a leitura), o Informar nota ou o `confirmarSemNotaNoBling` (a pessoa conferiu no painel).
 * Sem nota, a marca "incerta" so muda se nenhuma emissao esta no ar (o POST de quem pegou a trava pode estar a caminho); a nota achada
 * e gravada sempre. Nunca escreve no Bling.
 * @returns {Promise<{ ok: true, achou: boolean, conferencia: object } | { ok: false, erro: string, conferencia?: object }>}
 */
export async function atualizarNotaDaConferencia(conferenciaId, { bling = null, aoAutorizar = semGancho } = {}) {
  const conferencia = await lerConferencia(conferenciaId);
  if (!conferencia) return { ok: false, erro: M.naoAchada };
  const id = conferencia.id;
  if (conferencia.pedido.origem !== "BLING") return { ok: false, erro: M.naoEhBling, conferencia };

  const atual = await notaAtual(bling ?? clienteBling(), conferencia.pedido);
  if (atual.erro) return { ok: false, erro: atual.erro, conferencia };

  if (!atual.nfe) {
    await registrarVerificarSemNota(id, conferencia, M);
    return { ok: true, achou: false, conferencia: await lerConferencia(id) };
  }
  return gravarNotaLida(conferencia, atual.nfe, aoAutorizar);
}

/**
 * "Conferi no painel do Bling: não há nota" (revisao final, I-5): a pessoa abriu o painel do Bling e a venda nao tem nota,
 * entao a marca do gerar-nfe sem resposta sai e o Gerar volta. Antes de soltar, LE o Bling de novo: se a nota apareceu,
 * ela e gravada como no Verificar e nada e liberado. Recusa com `notaEm` (o Rise ja enviou uma nota: a saida e o Buscar ou
 * o Informar, R8/R10) e com uma emissao no ar. Nunca escreve no Bling.
 * @returns {Promise<{ ok: true, achou: boolean, conferencia: object } | { ok: false, erro: string, conferencia?: object }>}
 */
export async function confirmarSemNotaNoBling(conferenciaId, { login = null, bling = null, aoAutorizar = semGancho } = {}) {
  const conferencia = await lerConferencia(conferenciaId);
  if (!conferencia) return { ok: false, erro: M.naoAchada };
  const id = conferencia.id;
  if (conferencia.pedido.origem !== "BLING") return { ok: false, erro: M.naoEhBling, conferencia };
  const recusa = recusaDoConferi(conferencia, M);
  if (recusa) return recusa;

  const atual = await notaAtual(bling ?? clienteBling(), conferencia.pedido);
  if (atual.erro) return { ok: false, erro: atual.erro, conferencia };
  if (atual.nfe) return gravarNotaLida(conferencia, atual.nfe, aoAutorizar);

  return liberarIncertaSemNota(id, { login, canal: "Bling", mensagens: M });
}

/** Grava a nota que a leitura achou no Bling (Verificar, Atualizar, Conferi no painel) e tira a "incerta". */
async function gravarNotaLida(conferencia, nfe, aoAutorizar) {
  const id = conferencia.id;
  const antesAutorizada = autorizadaNoPedido(conferencia.pedido);
  const situacao = Number(nfe.situacao);
  const autorizada = AUTORIZADA.has(situacao);
  const notaErro = autorizada ? null : situacao === REJEITADA ? motivoDaRejeicao(nfe) : SEM_VOLTA[situacao] ? M.semVolta(nfe.numero, SEM_VOLTA[situacao]) : conferencia.notaIncerta ? null : conferencia.notaErro;
  await gravar(id, { nf: nfDoBling(nfe), notaIncerta: false, notaErro, ...(autorizada ? { notaOrigem: conferencia.notaOrigem ?? "CANAL" } : {}) });
  if (autorizada && !antesAutorizada) {
    try {
      await aoAutorizar(id);
    } catch (erro) {
      console.error("[conferencia] depois da nota autorizada", id, erro?.message ?? erro);
    }
  }
  return { ok: true, achou: true, conferencia: await lerConferencia(id) };
}
