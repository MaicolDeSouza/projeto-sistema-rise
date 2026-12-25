import { prisma } from "@/lib/db";

/**
 * A maquina de "SAIR UMA NOTA SO" que o Bling (`notaBling.js`) e o Mercado Livre (`notaML.js`) compartilham. Nota fiscal e ato
 * sem Desfazer, entao o que impede a 2a nota (clique duplo, duas abas, canal lento, resposta perdida) mora num lugar so e cada
 * canal guarda apenas o que e dele: ler a nota, classificar e fazer o POST.
 *
 * - trava do clique (`notaEmissaoEm`) por `updateMany` condicional: so um clique passa; 2 min soltam a de quem caiu no meio;
 * - releitura da conferencia COM a trava na mao, dentro do try/finally que a solta, e so quem a pegou a solta;
 * - "incerta" gravada ANTES do POST que cria a nota (`marcarIncertaAntesDoPost`) e tirada so com a resposta;
 * - o Verificar sem nota nao libera o Gerar (`registrarVerificarSemNota`); so a nota achada ou o "Conferi no canal: nao ha
 *   nota" (`liberarIncertaSemNota`) tiram a duvida.
 * As mensagens vem de cada canal (`mensagens`), porque a frase fala do Bling ou do Mercado Livre.
 */

// Quem caiu no meio de uma emissao (processo reiniciado) solta a trava depois disso; uma emissao normal leva segundos.
export const TRAVA_DO_CLIQUE_MS = 2 * 60 * 1000;

// O `status` gravado em PedidoDeVenda.nf (texto do Bling ou do canal) que ja vale como nota emitida.
export const NF_AUTORIZADA = new Set(["autorizada", "emitida_danfe", "authorized"]);

export const semGancho = async () => {};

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
          extrasDoRise: true,
          // O Mercado Livre emite a nota pelos pedidos ATIVOS do carrinho (notaML.js); o Bling nao usa.
          carrinho: true,
          itens: { orderBy: { ordem: "asc" }, select: { codigoNaOrigem: true, produto: { select: { sku: true } } } },
        },
      },
    },
  });

export const autorizadaNoPedido = (pedido) => NF_AUTORIZADA.has(String(pedido?.nf?.status ?? "").toLowerCase());
export const emissaoEmCurso = (conferencia, agora = Date.now()) => conferencia.notaEmissaoEm && agora - new Date(conferencia.notaEmissaoEm).getTime() < TRAVA_DO_CLIQUE_MS;

/** Os codigos da venda para a segunda trava de escrita do canal (a lista de codigos liberados; vazia libera todos). */
export function codigosDaVenda(pedido) {
  const codigos = [...new Set((pedido.itens ?? []).map((item) => String(item.produto?.sku ?? item.codigoNaOrigem ?? "").trim()))];
  return codigos.length ? codigos : [""];
}

export async function gravar(conferenciaId, { nf, ...campos }) {
  await prisma.conferenciaDeVenda.update({ where: { id: conferenciaId }, data: { ...campos, ...(nf ? { pedido: { update: { nf } } } : {}) } });
}

// Nenhuma emissao no ar: sem trava do clique, ou a trava venceu (quem a pegou caiu no meio).
export const semEmissaoNoAr = () => ({ OR: [{ notaEmissaoEm: null }, { notaEmissaoEm: { lt: new Date(Date.now() - TRAVA_DO_CLIQUE_MS) } }] });

/**
 * A trava do clique (`notaEmissaoEm`), gravada por `updateMany` condicional: so um clique passa. Devolve o instante gravado,
 * ou null quando outra emissao esta com ela ou ha duvida (`notaIncerta`).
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
 * "Incerta" e a trava renovada ANTES do POST que cria a nota, na mesma escrita: se o processo cair aqui, ninguem gera outra
 * ate o Verificar, mesmo depois que a trava do clique vencer. Devolve a trava renovada, ou null se a trava deixou de ser deste clique.
 * @returns {Promise<Date|null>}
 */
export async function marcarIncertaAntesDoPost(id, trava) {
  const renovada = new Date();
  const antes = await prisma.conferenciaDeVenda.updateMany({ where: { id, notaEmissaoEm: trava }, data: { notaIncerta: true, notaEmissaoEm: renovada } });
  return antes.count ? renovada : null;
}

/** O Rise ja mandou uma nota e o canal nao a mostra: nao gera outra; fica "incerta" com a saida (a frase) a vista. */
export async function marcarNotaPerdida(id, mensagens) {
  await gravar(id, { notaIncerta: true, notaErro: mensagens.perdida });
  return { erro: mensagens.perdida };
}

/**
 * Esqueleto da emissao, igual nos dois canais. Ordem fixa: conferencia, recusas do canal, nota ja autorizada (ok), recusas de
 * nota nova, "incerta", emissao em curso, trava de escrita por codigo, trava do clique, releitura com a trava, `emitir`,
 * soltar a trava, gancho. `emitir(ctx)` e do canal: le a nota, classifica e faz o POST, e devolve `{ erro }`,
 * `{ autorizou }`, `{ aguardando }` ou `{}`; `ctx` traz `id`, `conferencia` (a releitura), `cliente`, `trava` (a que vale agora:
 * quem renova com `marcarIncertaAntesDoPost` a grava de volta), `falhar(mensagem, campos)` e `incerta()`.
 * @returns {Promise<{ ok: true, aguardando?: true, conferencia: object } | { ok: false, erro: string, conferencia?: object }>}
 */
export async function emitirComTrava(conferenciaId, { mensagens, recusarAntes, recusarNotaNova = () => null, obterCliente, aoAutorizar = semGancho, depoisDeAutorizar = null, antesDaTrava = null, emitir }) {
  let conferencia = await lerConferencia(conferenciaId);
  if (!conferencia) return { ok: false, erro: mensagens.naoAchada };
  const id = conferencia.id;
  const recusa = recusarAntes(conferencia);
  if (recusa) return { ok: false, erro: recusa, conferencia };
  // Nota ja no pedido (emitida pelo Rise, achada no canal ou informada pelo XML): nunca outra.
  if (autorizadaNoPedido(conferencia.pedido)) return { ok: true, conferencia };
  const recusaNova = recusarNotaNova(conferencia);
  if (recusaNova) return { ok: false, erro: recusaNova, conferencia };
  if (conferencia.notaIncerta) return { ok: false, erro: mensagens.verifiqueAntes, conferencia };
  if (emissaoEmCurso(conferencia)) return { ok: false, erro: mensagens.emAndamento, conferencia };

  const cliente = obterCliente();
  try {
    for (const codigo of codigosDaVenda(conferencia.pedido)) cliente.exigirEscrita(codigo);
  } catch (erro) {
    return { ok: false, erro: erro?.message ?? String(erro), conferencia };
  }

  // So para o teste: o instante entre a leitura acima e a trava (onde outro clique pode ter emitido inteiro).
  if (antesDaTrava) await antesDaTrava();

  // So um clique passa: o outro (ou a outra aba) acha a trava gravada e recusa.
  const trava = await pegarTravaDoClique(id);
  if (!trava) {
    // A outra emissao em curso vence: a "incerta" dela (gravada antes do POST) nao e a duvida de um POST perdido.
    const atual = await lerConferencia(id);
    return { ok: false, erro: atual && !emissaoEmCurso(atual) && atual.notaIncerta ? mensagens.verifiqueAntes : mensagens.emAndamento, conferencia: atual };
  }

  const ctx = {
    id,
    cliente,
    conferencia,
    trava,
    async falhar(mensagem, campos = {}) {
      await gravar(id, { notaErro: mensagem, ...campos });
      return { erro: mensagem };
    },
    // A resposta se perdeu depois de um POST: fica "incerta" ate o Verificar.
    async incerta() {
      await gravar(id, { notaIncerta: true, notaErro: null });
      return { erro: mensagens.incerta };
    },
  };

  let resultado;
  try {
    // Releitura com a trava na mao: entre a leitura do topo e a trava, outro clique pode ter feito uma emissao INTEIRA (id
    // gravado no pedido, `notaEm`, trava solta). Decidir pela leitura velha levaria ao POST da 2a nota quando o canal ainda
    // nao mostra a primeira.
    ctx.conferencia = await lerConferencia(id);
    resultado = !ctx.conferencia ? { erro: mensagens.naoAchada } : autorizadaNoPedido(ctx.conferencia.pedido) ? {} : await emitir(ctx);
  } finally {
    await soltarTravaDoClique(id, ctx.trava);
  }
  if (resultado.autorizou) {
    try {
      await aoAutorizar(id);
    } catch (erro) {
      console.error("[conferencia] depois da nota autorizada", id, erro?.message ?? erro);
    }
    if (depoisDeAutorizar) await depoisDeAutorizar(id, cliente);
  }
  const final = await lerConferencia(id);
  if (resultado.erro) return { ok: false, erro: resultado.erro, conferencia: final };
  return { ok: true, ...(resultado.aguardando ? { aguardando: true } : {}), conferencia: final };
}

/**
 * O Verificar que nao achou a nota: nada e liberado.
 *  - com `notaEm` (o Rise ja enviou uma nota e ela sumiu) a "incerta" sai e a frase da nota perdida fica: o Gerar continua
 *    recusando pela guarda do `notaEm`, e o passo mostra a saida;
 *  - sem `notaEm` a duvida e um POST sem resposta: o canal pode ter criado a nota sem liga-la ainda a venda. Tirar a "incerta"
 *    reabria o Gerar e um 2o clique criaria a 2a nota fiscal. A marca fica, com a frase da saida.
 * Condicional: uma emissao que pegou a trava agora grava "incerta" antes do POST, e isto nao pode apaga-la.
 */
export async function registrarVerificarSemNota(id, conferencia, mensagens) {
  await prisma.conferenciaDeVenda.updateMany({
    where: { id, notaIncerta: true, ...semEmissaoNoAr() },
    data: conferencia.notaEm ? { notaIncerta: false, notaErro: mensagens.perdida } : { notaErro: mensagens.semResposta },
  });
}

/**
 * As recusas do "Conferi no canal: nao ha nota", ou null para seguir: sem duvida nada a fazer; com `notaEm` (o Rise ja enviou
 * uma nota: a saida e o Buscar ou o Informar) e com emissao no ar recusa.
 */
export function recusaDoConferi(conferencia, mensagens) {
  if (autorizadaNoPedido(conferencia.pedido) || !conferencia.notaIncerta) return { ok: true, achou: false, conferencia };
  if (conferencia.notaEm) return { ok: false, erro: mensagens.perdida, conferencia };
  if (emissaoEmCurso(conferencia)) return { ok: false, erro: mensagens.emAndamento, conferencia };
  return null;
}

/** Solta a "incerta" depois de reler o canal e nao achar nota (a pessoa conferiu no painel). `canal` e so para o log. */
export async function liberarIncertaSemNota(id, { login, canal, mensagens }) {
  const soltou = await prisma.conferenciaDeVenda.updateMany({
    where: { id, notaIncerta: true, notaEm: null, ...semEmissaoNoAr() },
    data: { notaIncerta: false, notaErro: null },
  });
  if (!soltou.count) return { ok: false, erro: mensagens.emAndamento, conferencia: await lerConferencia(id) };
  // Sem coluna propria: o log guarda quem assumiu que o canal nao tem nota (o Gerar seguinte pode criar uma).
  console.info(`[conferencia] sem nota no ${canal}, conferido no painel por`, login ?? "?", id);
  return { ok: true, achou: false, conferencia: await lerConferencia(id) };
}
