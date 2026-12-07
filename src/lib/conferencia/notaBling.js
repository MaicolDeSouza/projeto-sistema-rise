import { prisma } from "@/lib/db";
import { config, notaLiberada } from "@/lib/integracoes/config";
import { clienteBling } from "@/lib/blingSync/cliente";
import { nfDoBling } from "@/lib/pedidos/bling";
import { podeConferir } from "@/lib/conferencia/regras";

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

// Quem caiu no meio de uma emissao (processo reiniciado) solta a trava depois disso; uma emissao normal leva segundos.
export const TRAVA_DO_CLIQUE_MS = 2 * 60 * 1000;
const LEITURAS = 5;
const ENTRE_LEITURAS_MS = 3000;

// `situacao` da NF-e do Bling (SITUACAO_DA_NFE em pedidos/bling.js).
const AUTORIZADA = new Set([5, 6]);
const REENVIAR = new Set([1, 4]); // pendente e rejeitada: a MESMA nota volta para a Sefaz
const REJEITADA = 4;
// Sem volta pelo Rise: outra nota para a mesma venda e decisao de quem cuida do fiscal, no painel do Bling.
const SEM_VOLTA = { 2: "cancelada", 9: "denegada", 11: "bloqueada" };
// O `status` gravado em PedidoDeVenda.nf (texto do Bling ou do canal) que ja vale como nota emitida.
const NF_AUTORIZADA = new Set(["autorizada", "emitida_danfe", "authorized"]);

const esperarDeVerdade = (ms) => new Promise((resolver) => setTimeout(resolver, ms));
const semGancho = async () => {};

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

export const lerConferencia = (conferenciaId) =>
  prisma.conferenciaDeVenda.findUnique({
    where: { id: String(conferenciaId ?? "") },
    include: {
      pedido: {
        select: {
          id: true,
          origem: true,
          idExterno: true,
          numero: true,
          numeroDaVenda: true,
          status: true,
          nf: true,
          // O Mercado Livre emite a nota pelos pedidos ATIVOS do carrinho (notaML.js); o Bling nao usa.
          carrinho: true,
          itens: { orderBy: { ordem: "asc" }, select: { codigoNaOrigem: true, produto: { select: { sku: true } } } },
        },
      },
    },
  });

export const autorizadaNoPedido = (pedido) => NF_AUTORIZADA.has(String(pedido?.nf?.status ?? "").toLowerCase());
export const emissaoEmCurso = (conferencia, agora = Date.now()) => conferencia.notaEmissaoEm && agora - new Date(conferencia.notaEmissaoEm).getTime() < TRAVA_DO_CLIQUE_MS;

/** Os codigos da venda para a segunda trava do Bling (BLING_ESCRITA_CODIGOS; vazia libera todos), como a proposta faz. */
export function codigosDaVenda(pedido) {
  const codigos = [...new Set((pedido.itens ?? []).map((item) => String(item.produto?.sku ?? item.codigoNaOrigem ?? "").trim()))];
  return codigos.length ? codigos : [""];
}

export async function gravar(conferenciaId, { nf, ...campos }) {
  await prisma.conferenciaDeVenda.update({ where: { id: conferenciaId }, data: { ...campos, ...(nf ? { pedido: { update: { nf } } } : {}) } });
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
  const { pode, motivo } = podeConferir(conferencia.pedido.status);
  if (!pode) return motivo;
  return null;
}

/**
 * A trava do clique (`notaEmissaoEm`), gravada por `updateMany` condicional: so um clique passa (as 2 min soltam a trava de
 * quem caiu no meio). Devolve o instante gravado, ou null quando outra emissao esta com ela ou ha duvida (`notaIncerta`).
 * Compartilhada com a emissao do Mercado Livre (notaML.js): o mesmo clique duplo, a mesma regra.
 * @returns {Promise<Date|null>}
 */
export async function pegarTravaDoClique(id) {
  const trava = new Date();
  const pegou = await prisma.conferenciaDeVenda.updateMany({
    where: { id, notaIncerta: false, OR: [{ notaEmissaoEm: null }, { notaEmissaoEm: { lt: new Date(trava.getTime() - TRAVA_DO_CLIQUE_MS) } }] },
    data: { notaEmissaoEm: trava },
  });
  return pegou.count ? trava : null;
}

/** Solta so a trava que este clique pegou: se ela venceu e outro clique pegou a dele, a dele fica. */
export async function soltarTravaDoClique(id, trava) {
  await prisma.conferenciaDeVenda.updateMany({ where: { id, notaEmissaoEm: trava }, data: { notaEmissaoEm: null } });
}

/**
 * Gera (ou retoma) a nota da venda do Bling. Ordem fixa: recusas, trava do clique, leitura do pedido e da nota,
 * gerar-nfe so sem nota, enviar sem o e-mail do Bling, ate 5 leituras com 3 s entre elas.
 * @param {string} conferenciaId
 * @param {{ login?: string|null, bling?: object, esperar?: (ms: number) => Promise<void>, travas?: object, aoAutorizar?: (conferenciaId: string) => Promise<void> }} [opcoes]
 * @returns {Promise<{ ok: true, aguardando?: true, conferencia: object } | { ok: false, erro: string, conferencia?: object }>}
 */
export async function emitirNotaDaConferencia(conferenciaId, { login = null, bling = null, esperar = esperarDeVerdade, travas = config.travas, aoAutorizar = semGancho, _antesDaTrava = null } = {}) {
  let conferencia = await lerConferencia(conferenciaId);
  if (!conferencia) return { ok: false, erro: M.naoAchada };
  const id = conferencia.id;
  const recusa = recusaAntes(conferencia, travas);
  if (recusa) return { ok: false, erro: recusa, conferencia };
  // Nota ja no pedido (emitida pelo Rise, achada no canal ou informada pelo XML): nunca outra.
  if (autorizadaNoPedido(conferencia.pedido)) return { ok: true, conferencia };
  if (conferencia.notaIncerta) return { ok: false, erro: M.verifiqueAntes, conferencia };
  if (emissaoEmCurso(conferencia)) return { ok: false, erro: M.emAndamento, conferencia };

  const cliente = bling ?? clienteBling();
  try {
    for (const codigo of codigosDaVenda(conferencia.pedido)) cliente.exigirEscrita(codigo);
  } catch (erro) {
    return { ok: false, erro: erro?.message ?? String(erro), conferencia };
  }

  // So para o teste: o instante entre a leitura acima e a trava (onde outro clique pode ter emitido inteiro).
  if (_antesDaTrava) await _antesDaTrava();

  // So um clique passa: o outro (ou a outra aba) acha a trava gravada e recusa.
  let trava = await pegarTravaDoClique(id);
  if (!trava) {
    // A outra emissao em curso vence: a "incerta" dela (gravada antes do POST) nao e a duvida de um POST perdido.
    const atual = await lerConferencia(id);
    return { ok: false, erro: atual && !emissaoEmCurso(atual) && atual.notaIncerta ? M.verifiqueAntes : M.emAndamento, conferencia: atual };
  }

  let resultado;
  try {
    // Releitura com a trava na mao: entre a leitura do topo e a trava, outro clique pode ter feito uma emissao INTEIRA
    // (id gravado no pedido, `notaEm`, trava solta). Decidir pela leitura velha, sem o id e sem o `notaEm`, levaria ao
    // gerar-nfe da 2a nota quando o pedido do Bling ainda nao mostra a primeira.
    conferencia = await lerConferencia(id);
    resultado = !conferencia ? { erro: M.naoAchada } : autorizadaNoPedido(conferencia.pedido) ? {} : await emitir();
  } finally {
    await soltarTravaDoClique(id, trava);
  }
  if (resultado.autorizou) {
    try {
      await aoAutorizar(id);
    } catch (erro) {
      console.error("[conferencia] depois da nota autorizada", id, erro?.message ?? erro);
    }
  }
  const final = await lerConferencia(id);
  if (resultado.erro) return { ok: false, erro: resultado.erro, conferencia: final };
  return { ok: true, ...(resultado.aguardando ? { aguardando: true } : {}), conferencia: final };

  async function falhar(mensagem, campos = {}) {
    await gravar(id, { notaErro: mensagem, ...campos });
    return { erro: mensagem };
  }

  // A resposta se perdeu depois de um POST: fica "incerta" ate o Verificar.
  async function incerta() {
    await gravar(id, { notaIncerta: true, notaErro: null });
    return { erro: M.incerta };
  }

  async function emitir() {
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
      await gravar(id, { notaIncerta: true, notaErro: M.perdida });
      return { erro: M.perdida };
    } else {
      // Sem nota: cria. "Incerta" e a trava renovada ANTES do POST, na mesma escrita: se o processo cair aqui, ninguem
      // gera outra ate o Verificar, mesmo depois que a trava do clique vencer.
      const renovada = new Date();
      const antes = await prisma.conferenciaDeVenda.updateMany({ where: { id, notaEmissaoEm: trava }, data: { notaIncerta: true, notaEmissaoEm: renovada } });
      if (!antes.count) return { erro: M.emAndamento };
      trava = renovada;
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
 * Nada muda enquanto uma emissao esta em curso (o POST de quem pegou a trava pode estar no ar). Nunca escreve no Bling.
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
    // Condicional: uma emissao que pegou a trava agora grava "incerta" antes do POST, e isto nao pode apaga-la.
    await prisma.conferenciaDeVenda.updateMany({
      where: { id, notaIncerta: true, ...semEmissaoNoAr() },
      data: conferencia.notaEm ? { notaIncerta: false, notaErro: M.perdida } : { notaErro: M.semResposta },
    });
    return { ok: true, achou: false, conferencia: await lerConferencia(id) };
  }
  return gravarNotaLida(conferencia, atual.nfe, aoAutorizar);
}

// Nenhuma emissao no ar: sem trava do clique, ou a trava venceu (quem a pegou caiu no meio).
export const semEmissaoNoAr = () => ({ OR: [{ notaEmissaoEm: null }, { notaEmissaoEm: { lt: new Date(Date.now() - TRAVA_DO_CLIQUE_MS) } }] });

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
  if (autorizadaNoPedido(conferencia.pedido) || !conferencia.notaIncerta) return { ok: true, achou: false, conferencia };
  if (conferencia.notaEm) return { ok: false, erro: M.perdida, conferencia };
  if (emissaoEmCurso(conferencia)) return { ok: false, erro: M.emAndamento, conferencia };

  const atual = await notaAtual(bling ?? clienteBling(), conferencia.pedido);
  if (atual.erro) return { ok: false, erro: atual.erro, conferencia };
  if (atual.nfe) return gravarNotaLida(conferencia, atual.nfe, aoAutorizar);

  const soltou = await prisma.conferenciaDeVenda.updateMany({
    where: { id, notaIncerta: true, notaEm: null, ...semEmissaoNoAr() },
    data: { notaIncerta: false, notaErro: null },
  });
  if (!soltou.count) return { ok: false, erro: M.emAndamento, conferencia: await lerConferencia(id) };
  // Sem coluna propria: o log guarda quem assumiu que o Bling nao tem nota (o Gerar seguinte pode criar uma).
  console.info("[conferencia] sem nota no Bling, conferido no painel por", login ?? "?", id);
  return { ok: true, achou: false, conferencia: await lerConferencia(id) };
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
