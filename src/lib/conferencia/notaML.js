import { prisma } from "@/lib/db";
import { config, notaLiberada } from "@/lib/integracoes/config";
import { clienteML } from "@/lib/canaisDeVenda/ml/cliente";
import { nfDoML } from "@/lib/pedidos/ml";
import { podeConferir } from "@/lib/conferencia/regras";
import { buscarNotaDaConferencia } from "@/lib/conferencia/banco";
import {
  MENSAGENS_DA_NOTA as MB,
  autorizadaNoPedido,
  codigosDaVenda,
  emissaoEmCurso,
  gravar,
  lerConferencia,
  pegarTravaDoClique,
  semEmissaoNoAr,
  soltarTravaDoClique,
} from "@/lib/conferencia/notaBling";

/**
 * Conferencia de vendas, entrega 3: o "Gerar NF" da venda do Mercado Livre, pelo emissor de notas do proprio ML
 * (`POST /users/{vendedor}/invoices/orders`). Nota fiscal e ato sem Desfazer, entao a regra e a do Bling (`notaBling.js`):
 * SAIR UMA NOTA SO, mesmo com clique duplo, duas abas, ML lento ou resposta perdida.
 *
 * - le antes de escrever: `GET /users/{vendedor}/invoices/orders/{pedido}` diz se o ML ja tem a nota; so o 404 deixa o POST sair.
 *   Nota ja la (autorizada ou nao) nunca recebe outro POST: a autorizada e gravada, a outra vira erro com a saida (o faturador);
 * - a mesma trava do clique do Bling (`notaEmissaoEm`, `pegarTravaDoClique`): so um clique passa, 2 min soltam a de quem caiu;
 * - "incerta" gravada ANTES do POST e tirada so com a resposta: se o processo cair ou a resposta se perder (429, 5xx, rede,
 *   tempo esgotado, 409 ou 2xx sem situacao), a venda fica com o Verificar (so leitura) e nenhuma emissao passa ate ele. O
 *   POST e de uma tentativa so (`mlPost`): repetir uma escrita cuja resposta se perdeu e como criar a nota duas vezes;
 * - o Verificar sem nota NAO libera o Gerar (o POST pode ter criado a nota sem o GET ja mostra-la); so a nota achada ou o
 *   "Conferi no Mercado Livre: nao ha nota" tiram a duvida.
 *
 * O contrato do emissor do ML (o corpo `{ orders: [...] }`, a resposta do POST e o nome dos status de espera e de recusa)
 * NUNCA foi medido numa nota real: e o da documentacao, lido de forma defensiva. Na 1a nota real: a resposta do POST e os
 * status que o GET devolve enquanto a Sefaz responde. A nota mora no pedido (`PedidoDeVenda.nf`, `nfDoML`).
 */

export const MENSAGENS_DA_NOTA_ML = Object.freeze({
  naoEhML: "Esta venda não é do Mercado Livre.",
  naoConcluida: "Conclua a conferência antes de gerar a nota.",
  cancelada: "A venda foi cancelada no Mercado Livre.",
  semPedido: "Nenhum pedido ativo nesta venda.",
  semEmbalagem: MB.semEmbalagem,
  emAndamento: MB.emAndamento,
  naoAchada: MB.naoAchada,
  expirou: "O acesso ao Mercado Livre expirou. Reconecte em Configurações › Integrações.",
  naoRespondeu: "O Mercado Livre não respondeu. Tente de novo em 1 minuto.",
  incerta: "Não sei se o Mercado Livre criou a nota. Clique em Verificar.",
  verifiqueAntes: "Verifique antes: não sei se o Mercado Livre criou a nota.",
  perdida: "O Rise já enviou uma nota desta venda e não a acha no Mercado Livre. Confira no faturador do Mercado Livre e use Buscar nota.",
  semResposta: "O Mercado Livre não respondeu ao Gerar NF e a nota ainda não aparece. Confira no faturador do Mercado Livre: com nota, use Buscar nota; sem nota, use ⋮ › Conferi no Mercado Livre: não há nota.",
  semPermissao: (status) => `O acesso do Rise ao Mercado Livre não permite emitir nota (HTTP ${status}).`,
  outraSituacao: (status) => `O Mercado Livre tem a nota desta venda com a situação ${status}. Confira no faturador do Mercado Livre.`,
  recusada: (mensagem, codigo) => {
    const texto = String(mensagem ?? "").trim().replace(/[.\s]+$/, "").slice(0, 300);
    const tem = texto ? texto : "O Mercado Livre recusou a nota";
    return `${tem}${codigo ? ` (código ${codigo})` : ""}. Corrija no Mercado Livre e clique em Gerar NF de novo.`;
  },
});
const M = MENSAGENS_DA_NOTA_ML;

const semGancho = async () => {};

// O status que o emissor do ML da a nota autorizada (o unico nome medido: a fatura real de 04/11/2026).
const AUTORIZADA = "authorized";
const statusDe = (nf) => String(nf?.status ?? "").trim().toLowerCase();

/**
 * Os pedidos do ML que a nota cobre: os ATIVOS do carrinho (o cancelado e o devolvido saem da conta, como na venda) ou o
 * proprio pedido. A venda de carrinho guarda cada pedido em `carrinho[].pedido` (a chave que a leitura grava; `idExterno`
 * tambem vale, como o plano chamou). Vazia = nada a faturar.
 * @returns {string[]}
 */
export function pedidosDaNota(pedido) {
  const carrinho = Array.isArray(pedido?.carrinho) ? pedido.carrinho : [];
  if (carrinho.length === 0) return pedido?.idExterno ? [String(pedido.idExterno)] : [];
  return carrinho
    .filter((item) => item?.situacao === "ATIVO")
    .map((item) => String(item.pedido ?? item.idExterno ?? "").trim())
    .filter(Boolean);
}

/** A origem da venda desta conferencia (a acao escolhe o emissor por ela), ou null. */
export async function origemDaConferencia(conferenciaId) {
  const achada = await prisma.conferenciaDeVenda.findUnique({ where: { id: String(conferenciaId ?? "") }, select: { pedido: { select: { origem: true } } } });
  return achada?.pedido?.origem ?? null;
}

/** Erros que saem antes do pedido ir ao ML (trava de escrita, token): e certo que o ML nao fez nada. */
const ERRO_DE_ANTES = /Escrita bloqueada|oauth\/token|n[aã]o conectado|Token do Mercado Livre|pedido de token|Reconecte/i;

/** A frase da tela para uma falha na LEITURA da nota (resposta ou erro lancado). */
function erroDaLeitura(erro) {
  const status = Number(erro?.status);
  if (Number.isFinite(status) && !(erro instanceof Error)) {
    if (status === 401 || status === 403) return M.semPermissao(status);
    return M.naoRespondeu;
  }
  const texto = String(erro?.message ?? erro ?? "");
  return ERRO_DE_ANTES.test(texto) && !/Escrita bloqueada/i.test(texto) ? M.expirou : M.naoRespondeu;
}

/**
 * A frase da tela para uma falha do POST que cria a nota, e se e certo que o ML NAO a criou (`seguro`). Depois de um POST,
 * "nao seguro" vira "incerta" (o Verificar). 401/403 e 4xx de recusa nao criaram; 429, 5xx, 409, rede e tempo esgotado podem
 * ter criado (o ML pode ter processado antes de cair, ou ja ter a nota).
 * @returns {{ mensagem: string, seguro: boolean }}
 */
function erroDoPost(erro) {
  const status = Number(erro?.status);
  if (!Number.isFinite(status) || erro instanceof Error) {
    const texto = String(erro?.message ?? erro ?? "");
    if (/Escrita bloqueada/i.test(texto)) return { mensagem: texto, seguro: true };
    if (ERRO_DE_ANTES.test(texto)) return { mensagem: M.expirou, seguro: true };
    return { mensagem: M.naoRespondeu, seguro: false };
  }
  if (status === 401 || status === 403) return { mensagem: M.semPermissao(status), seguro: true };
  if (status === 409 || status === 429 || status >= 500) return { mensagem: M.naoRespondeu, seguro: false };
  if (status >= 400) {
    const dados = erro?.dados ?? {};
    const mensagem = typeof dados.message === "string" && dados.message.trim() ? dados.message : null;
    return { mensagem: M.recusada(mensagem ?? `O Mercado Livre recusou (HTTP ${status})`, dados.error_code ?? null), seguro: true };
  }
  return { mensagem: M.naoRespondeu, seguro: false };
}

/** A fatura dentro da resposta do POST: o proprio corpo, `invoice` ou a 1a de `invoices` (o formato nao foi medido). */
function faturaDaResposta(dados) {
  if (Array.isArray(dados)) return dados[0] ?? null;
  if (dados?.invoice && typeof dados.invoice === "object") return dados.invoice;
  if (Array.isArray(dados?.invoices)) return dados.invoices[0] ?? null;
  return dados && typeof dados === "object" ? dados : null;
}

/** `{ fatura }` (200), `{ naoAchada: true }` (404) ou `{ erro }`: a leitura da nota do pedido no emissor do ML. */
async function lerNota(cliente, pedidoId) {
  try {
    const vendedor = await cliente.usuarioId();
    const resposta = await cliente.get(`/users/${vendedor}/invoices/orders/${pedidoId}`);
    if (resposta?.ok) return { fatura: resposta.dados ?? {} };
    if (resposta?.status === 404) return { naoAchada: true };
    return { erro: erroDaLeitura(resposta ?? {}) };
  } catch (erro) {
    return { erro: erroDaLeitura(erro) };
  }
}

/** A recusa antes de qualquer chamada ao ML (o texto), ou null. */
function recusaAntes(conferencia, travas) {
  const { pedido } = conferencia;
  if (pedido.origem !== "MERCADO_LIVRE") return M.naoEhML;
  if (conferencia.situacao !== "CONCLUIDA") return M.naoConcluida;
  if (!conferencia.embalagemId) return M.semEmbalagem;
  const trava = notaLiberada("MERCADO_LIVRE", travas);
  if (!trava.ok) return trava.motivo;
  if (pedido.status === "CANCELADO") return M.cancelada;
  return null;
}

/**
 * As recusas que valem so para uma nota NOVA (depois de saber que o pedido ainda nao tem a autorizada): venda que nao esta
 * mais nas maos de quem confere e carrinho sem pedido ativo. Uma nota ja autorizada nunca vira erro por a venda ter andado.
 */
function recusaDeNotaNova(pedido) {
  const { pode, motivo } = podeConferir(pedido.status);
  if (!pode) return motivo;
  if (pedidosDaNota(pedido).length === 0) return M.semPedido;
  return null;
}

/**
 * Gera (ou retoma) a nota da venda do Mercado Livre. Ordem fixa: recusas, trava do clique, leitura da nota, POST so com o
 * 404, "incerta" gravada antes do POST. A trava de escrita e a lista de codigos (`exigirEscrita`) valem para cada item.
 * @param {string} conferenciaId
 * @param {{ login?: string|null, ml?: object, travas?: object, aoAutorizar?: (conferenciaId: string) => Promise<void> }} [opcoes]
 * @returns {Promise<{ ok: true, aguardando?: true, conferencia: object } | { ok: false, erro: string, conferencia?: object }>}
 */
export async function emitirNotaDoML(conferenciaId, { login = null, ml = null, travas = config.travas, aoAutorizar = semGancho, _antesDaTrava = null } = {}) {
  let conferencia = await lerConferencia(conferenciaId);
  if (!conferencia) return { ok: false, erro: M.naoAchada };
  const id = conferencia.id;
  const recusa = recusaAntes(conferencia, travas);
  if (recusa) return { ok: false, erro: recusa, conferencia };
  // Nota ja no pedido (emitida pelo Rise, achada no canal ou informada pelo XML): nunca outra.
  if (autorizadaNoPedido(conferencia.pedido)) return { ok: true, conferencia };
  const recusaNova = recusaDeNotaNova(conferencia.pedido);
  if (recusaNova) return { ok: false, erro: recusaNova, conferencia };
  if (conferencia.notaIncerta) return { ok: false, erro: M.verifiqueAntes, conferencia };
  if (emissaoEmCurso(conferencia)) return { ok: false, erro: M.emAndamento, conferencia };

  const cliente = ml ?? clienteML();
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
    // Releitura com a trava na mao: entre a leitura do topo e a trava, outro clique pode ter feito uma emissao INTEIRA (nota
    // gravada no pedido). Decidir pela leitura velha levaria ao POST de uma 2a nota quando o GET ainda nao a mostra.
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
    await reler(id, cliente);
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
    const pedidos = pedidosDaNota(pedido);
    const lida = await lerNota(cliente, pedidos[0]);
    if (lida.erro) return falhar(lida.erro);

    if (lida.fatura) {
      // O ML ja tem a nota desta venda: nunca outro POST.
      const nf = nfDoML(lida.fatura);
      if (statusDe(nf) === AUTORIZADA) {
        // Emitida fora do Rise (faturador do ML): grava sem escrever nada no ML.
        await gravar(id, { nf, notaErro: null, notaIncerta: false, notaOrigem: conferencia.notaOrigem ?? "CANAL" });
        return { autorizou: true };
      }
      // Pendente, rejeitada ou de nome que o Rise nao conhece: o faturador do ML e quem resolve; o Rise nao cria outra.
      return falhar(M.outraSituacao(statusDe(nf) || "desconhecida"), { nf, notaEm: conferencia.notaEm ?? new Date(), notaIncerta: false });
    }

    if (conferencia.notaEm || pedido.nf?.origem === "MERCADO_LIVRE") {
      // O Rise ja mandou uma nota desta venda e agora o ML nao a mostra: nota enviada nao some, entao o mais provavel e a
      // leitura estar atrasada. Gerar de novo seria a 2a nota fiscal: fica "incerta" (Verificar) com a saida a vista.
      await gravar(id, { notaIncerta: true, notaErro: M.perdida });
      return { erro: M.perdida };
    }

    // Sem nota: cria. "Incerta" e a trava renovada ANTES do POST, na mesma escrita: se o processo cair aqui, ninguem gera
    // outra ate o Verificar, mesmo depois que a trava do clique vencer.
    const renovada = new Date();
    const antes = await prisma.conferenciaDeVenda.updateMany({ where: { id, notaEmissaoEm: trava }, data: { notaIncerta: true, notaEmissaoEm: renovada } });
    if (!antes.count) return { erro: M.emAndamento };
    trava = renovada;

    let resposta;
    try {
      const vendedor = await cliente.usuarioId();
      resposta = await cliente.post(`/users/${vendedor}/invoices/orders`, { orders: pedidos.map(Number) });
    } catch (erro) {
      const falha = erroDoPost(erro);
      if (!falha.seguro) return incerta();
      return falhar(falha.mensagem, { notaIncerta: false });
    }
    if (!resposta?.ok) {
      const falha = erroDoPost(resposta ?? {});
      if (!falha.seguro) return incerta();
      return falhar(falha.mensagem, { notaIncerta: false });
    }

    const nf = nfDoML(faturaDaResposta(resposta.dados));
    // Respondeu "ok" sem uma situacao que o Rise entenda: a nota provavelmente existe.
    if (!nf || !statusDe(nf)) return incerta();
    const campos = { nf, notaErro: null, notaIncerta: false, notaOrigem: conferencia.notaOrigem ?? "RISE", notaPor: login, notaEm: new Date() };
    await gravar(id, campos);
    // Autorizada na hora vira "feito"; outra situacao fica "Aguardando a Sefaz" (o passo mostra o Atualizar).
    return statusDe(nf) === AUTORIZADA ? { autorizou: true } : { aguardando: true };
  }
}

/** Relê a venda no canal para o envio gravado trazer o substatus novo (a etiqueta sai depois da nota); falha so vai ao log. */
async function reler(id, cliente) {
  try {
    await buscarNotaDaConferencia(id, { ml: cliente });
  } catch (erro) {
    console.error("[conferencia] reler a venda depois da nota do ML", id, erro?.message ?? erro);
  }
}

/** Grava a nota que a leitura achou (Verificar, Atualizar, Conferi no ML) e tira a "incerta". */
async function gravarNotaLida(conferencia, fatura, { aoAutorizar, cliente }) {
  const id = conferencia.id;
  const antesAutorizada = autorizadaNoPedido(conferencia.pedido);
  const nf = nfDoML(fatura);
  const autorizada = statusDe(nf) === AUTORIZADA;
  // Fora da autorizada o `notaErro` de uma duvida some (a nota foi achada); o erro de uma recusa anterior fica, e o passo
  // mostra a situacao que o ML tem.
  const notaErro = autorizada ? null : conferencia.notaIncerta ? null : conferencia.notaErro;
  await gravar(id, { nf, notaIncerta: false, notaErro, ...(autorizada ? { notaOrigem: conferencia.notaOrigem ?? "CANAL" } : {}) });
  if (autorizada && !antesAutorizada) {
    try {
      await aoAutorizar(id);
    } catch (erro) {
      console.error("[conferencia] depois da nota autorizada", id, erro?.message ?? erro);
    }
    await reler(id, cliente);
  }
  return { ok: true, achou: true, conferencia: await lerConferencia(id) };
}

/**
 * O "Atualizar" (Sefaz demorando) e o "Verificar" (nota incerta): SO LE a nota do 1o pedido no emissor do ML e grava o que
 * achou. Achou: grava no pedido e tira a "incerta". Sem nota (404), nada e liberado:
 *  - com `notaEm` (o Rise ja enviou uma nota e ela sumiu) a "incerta" sai e a frase da nota perdida fica: o Gerar continua
 *    recusando pela guarda do `notaEm`, e o passo mostra a saida;
 *  - sem `notaEm` a duvida e um POST sem resposta: o ML pode ter criado a nota sem o GET mostra-la ainda. Tirar a "incerta"
 *    aqui reabria o Gerar e um 2o clique criaria a 2a nota fiscal. A marca fica, com a frase da saida; so a tiram a nota
 *    achada, o Informar nota ou o `confirmarSemNotaNoML` (a pessoa conferiu no faturador).
 * Nada muda enquanto uma emissao esta em curso. Nunca escreve no ML.
 * @returns {Promise<{ ok: true, achou: boolean, conferencia: object } | { ok: false, erro: string, conferencia?: object }>}
 */
export async function atualizarNotaDoML(conferenciaId, { ml = null, aoAutorizar = semGancho } = {}) {
  const conferencia = await lerConferencia(conferenciaId);
  if (!conferencia) return { ok: false, erro: M.naoAchada };
  const id = conferencia.id;
  if (conferencia.pedido.origem !== "MERCADO_LIVRE") return { ok: false, erro: M.naoEhML, conferencia };
  const pedidos = pedidosDaNota(conferencia.pedido);
  if (pedidos.length === 0) return { ok: false, erro: M.semPedido, conferencia };

  const cliente = ml ?? clienteML();
  const lida = await lerNota(cliente, pedidos[0]);
  if (lida.erro) return { ok: false, erro: lida.erro, conferencia };
  if (lida.fatura) return gravarNotaLida(conferencia, lida.fatura, { aoAutorizar, cliente });

  // Condicional: uma emissao que pegou a trava agora grava "incerta" antes do POST, e isto nao pode apaga-la.
  await prisma.conferenciaDeVenda.updateMany({
    where: { id, notaIncerta: true, ...semEmissaoNoAr() },
    data: conferencia.notaEm ? { notaIncerta: false, notaErro: M.perdida } : { notaErro: M.semResposta },
  });
  return { ok: true, achou: false, conferencia: await lerConferencia(id) };
}

/**
 * "Conferi no Mercado Livre: não há nota": a pessoa abriu o faturador do ML e a venda nao tem nota, entao a marca do POST sem
 * resposta sai e o Gerar volta. Antes de soltar, LE o ML de novo: se a nota apareceu, ela e gravada como no Verificar e nada e
 * liberado. Recusa com `notaEm` (o Rise ja enviou uma nota: a saida e o Buscar ou o Informar) e com uma emissao no ar.
 * Nunca escreve no ML.
 * @returns {Promise<{ ok: true, achou: boolean, conferencia: object } | { ok: false, erro: string, conferencia?: object }>}
 */
export async function confirmarSemNotaNoML(conferenciaId, { login = null, ml = null, aoAutorizar = semGancho } = {}) {
  const conferencia = await lerConferencia(conferenciaId);
  if (!conferencia) return { ok: false, erro: M.naoAchada };
  const id = conferencia.id;
  if (conferencia.pedido.origem !== "MERCADO_LIVRE") return { ok: false, erro: M.naoEhML, conferencia };
  if (autorizadaNoPedido(conferencia.pedido) || !conferencia.notaIncerta) return { ok: true, achou: false, conferencia };
  if (conferencia.notaEm) return { ok: false, erro: M.perdida, conferencia };
  if (emissaoEmCurso(conferencia)) return { ok: false, erro: M.emAndamento, conferencia };
  const pedidos = pedidosDaNota(conferencia.pedido);
  if (pedidos.length === 0) return { ok: false, erro: M.semPedido, conferencia };

  const cliente = ml ?? clienteML();
  const lida = await lerNota(cliente, pedidos[0]);
  if (lida.erro) return { ok: false, erro: lida.erro, conferencia };
  if (lida.fatura) return gravarNotaLida(conferencia, lida.fatura, { aoAutorizar, cliente });

  const soltou = await prisma.conferenciaDeVenda.updateMany({
    where: { id, notaIncerta: true, notaEm: null, ...semEmissaoNoAr() },
    data: { notaIncerta: false, notaErro: null },
  });
  if (!soltou.count) return { ok: false, erro: M.emAndamento, conferencia: await lerConferencia(id) };
  // Sem coluna propria: o log guarda quem assumiu que o ML nao tem nota (o Gerar seguinte pode criar uma).
  console.info("[conferencia] sem nota no Mercado Livre, conferido no faturador por", login ?? "?", id);
  return { ok: true, achou: false, conferencia: await lerConferencia(id) };
}
