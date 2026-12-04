import { prisma } from "@/lib/db";
import { GRUPOS } from "@/lib/pedidos/reclamacoesTextos";

/**
 * Pos-venda (04/12/2026, etapa 4): a reclamacao da Loja 4hobby. O dono abre a mao, num pedido do Bling ou da Loja
 * Integrada, para guardar a historia do caso (o que o cliente disse, o que respondemos, como acabou). A do Mercado Livre
 * nasce no ML e vem pela rotina `reclamacoesML`; por isso o pedido do ML e recusado aqui.
 *
 * Cada acao tem o seu desfazer (spec 6): `excluirNota` desfaz `adicionarNota` e `reabrirReclamacaoLoja` desfaz
 * `encerrarReclamacaoLoja`. O acesso (`acao.posVenda.reclamacaoLoja`) e conferido pelas Server Actions da tela, nao aqui.
 *
 * Todas devolvem `{ ok: true, ... }` ou `{ ok: false, erro }` com o texto que a tela mostra.
 */

export const RESOLUCAO_ABERTA_POR_ENGANO = "Aberta por engano";
export const STATUS = ["ABERTA", "ENCERRADA"];
export const AUTORES = ["CLIENTE", "LOJA"];
const POR_PAGINA_PADRAO = 25;

const recusa = (erro) => ({ ok: false, erro });
const aparar = (texto) => String(texto ?? "").trim();

/** Abre a reclamacao num pedido da loja. @returns {Promise<{ok: boolean, reclamacao?: object, erro?: string}>} */
export async function abrirReclamacaoLoja({ pedidoId, grupo, descricao, por }) {
  if (!GRUPOS.includes(grupo)) return recusa("Escolha o motivo da reclamação.");
  const texto = aparar(descricao);
  if (!texto) return recusa("Conte o que o cliente disse.");
  const pedido = pedidoId ? await prisma.pedidoDeVenda.findUnique({ where: { id: String(pedidoId) }, select: { id: true, canal: true } }) : null;
  if (!pedido) return recusa("Pedido não encontrado.");
  // O ML tem reclamacao propria, lida do ML: abrir outra aqui contaria a mesma venda duas vezes.
  if (pedido.canal === "MERCADO_LIVRE") return recusa("A reclamação do Mercado Livre nasce no Mercado Livre.");
  const reclamacao = await prisma.reclamacaoLoja.create({
    data: { pedidoId: pedido.id, motivo: grupo, descricao: texto, abertaPor: String(por ?? "") },
  });
  return { ok: true, reclamacao };
}

/** Escreve uma nota na linha do tempo. `de` diz quem falou: o cliente ou a loja. */
export async function adicionarNota({ reclamacaoId, texto, de, por }) {
  if (!AUTORES.includes(de)) return recusa("Diga se a nota é do cliente ou da loja.");
  const limpo = aparar(texto);
  if (!limpo) return recusa("Escreva a nota.");
  const reclamacao = reclamacaoId ? await prisma.reclamacaoLoja.findUnique({ where: { id: String(reclamacaoId) }, select: { status: true } }) : null;
  if (!reclamacao) return recusa("Reclamação não encontrada.");
  // Encerrada fecha a historia; para anotar mais, reabre antes (o desfazer do Encerrar).
  if (reclamacao.status !== "ABERTA") return recusa("A reclamação está encerrada. Reabra para anotar.");
  const nota = await prisma.reclamacaoLojaNota.create({ data: { reclamacaoId: String(reclamacaoId), texto: limpo, de, autor: String(por ?? "") } });
  return { ok: true, nota };
}

/** O desfazer da nota escrita errado: qualquer usuario com o acesso da tela pode (spec 6 nao limita ao autor). */
export async function excluirNota({ notaId, reclamacaoId, por }) {
  void por;
  // So a nota DESTA reclamacao e so enquanto ela esta aberta: a historia de um caso encerrado nao se reescreve.
  const apagadas = await prisma.reclamacaoLojaNota.deleteMany({ where: { id: String(notaId ?? ""), reclamacaoId: String(reclamacaoId ?? ""), reclamacao: { status: "ABERTA" } } });
  return apagadas.count ? { ok: true } : recusa("Nota não encontrada.");
}

/** Encerra com a resolucao (obrigatoria). So encerra quem esta aberta: o `updateMany` com o status evita dois cliques. */
export async function encerrarReclamacaoLoja({ id, resolucao, por }) {
  const texto = aparar(resolucao);
  if (!texto) return recusa("Escreva como a reclamação foi resolvida.");
  const mudou = await prisma.reclamacaoLoja.updateMany({
    where: { id: String(id ?? ""), status: "ABERTA" },
    data: { status: "ENCERRADA", resolucao: texto, encerradaEm: new Date(), encerradaPor: String(por ?? "") },
  });
  if (!mudou.count) return recusa(await motivoDaRecusa(id, "ENCERRADA"));
  return { ok: true, reclamacao: await prisma.reclamacaoLoja.findUnique({ where: { id: String(id) } }) };
}

/** O desfazer do Encerrar: volta a ABERTA e limpa a resolucao. As notas ficam. */
export async function reabrirReclamacaoLoja({ id, por }) {
  void por;
  const mudou = await prisma.reclamacaoLoja.updateMany({
    where: { id: String(id ?? ""), status: "ENCERRADA" },
    data: { status: "ABERTA", resolucao: null, encerradaEm: null, encerradaPor: null },
  });
  if (!mudou.count) return recusa(await motivoDaRecusa(id, "ABERTA"));
  return { ok: true, reclamacao: await prisma.reclamacaoLoja.findUnique({ where: { id: String(id) } }) };
}

async function motivoDaRecusa(id, queroFicar) {
  const atual = await prisma.reclamacaoLoja.findUnique({ where: { id: String(id ?? "") }, select: { status: true } });
  if (!atual) return "Reclamação não encontrada.";
  return queroFicar === "ENCERRADA" ? "A reclamação já está encerrada." : "A reclamação já está aberta.";
}

// As colunas da lista que o cabecalho ordena (padrao das listas do Rise). Sem coluna escolhida vale a ordem de trabalho:
// as abertas primeiro. Com coluna, o numero desempata (mais nova antes) para a ordem nao mudar entre uma pagina e outra.
export const COLUNAS_ORDENAVEIS = ["numero", "abertaEm", "pedido", "cliente", "motivo", "status"];
function ordemDaLista(ordenar, direcao) {
  const sentido = direcao === "desc" ? "desc" : "asc";
  const campo = {
    numero: { numero: sentido },
    abertaEm: { abertaEm: sentido },
    pedido: { pedido: { numero: sentido } },
    cliente: { pedido: { nomeDoComprador: sentido } },
    motivo: { motivo: sentido },
    status: { status: sentido },
  }[ordenar];
  if (!campo) return [{ status: "asc" }, { abertaEm: "desc" }, { numero: "desc" }];
  return ordenar === "numero" ? [campo] : [campo, { numero: "desc" }];
}

/** Quantas abertas e encerradas, para os chips da lista. */
export async function contagemReclamacoesLoja() {
  const grupos = await prisma.reclamacaoLoja.groupBy({ by: ["status"], _count: { _all: true } });
  const conta = { ABERTA: 0, ENCERRADA: 0 };
  for (const g of grupos) conta[g.status] = g._count._all;
  return conta;
}

/**
 * A reclamacao mais recente de um pedido, de qualquer situacao, para o selo "Reclamacao N" da tela do pedido. A encerrada
 * continua aparecendo (com a situacao) para o pedido nao perder o rastro do caso.
 */
export async function reclamacaoDoPedido(pedidoId) {
  return prisma.reclamacaoLoja.findFirst({
    where: { pedidoId: String(pedidoId ?? "") },
    orderBy: [{ abertaEm: "desc" }, { numero: "desc" }],
    select: { id: true, numero: true, status: true },
  });
}

const PEDIDO = { select: { id: true, numero: true, canal: true, nomeDoComprador: true, clienteId: true, total: true } };

/** Uma reclamacao com o pedido e as notas na ordem em que foram escritas. */
export async function lerReclamacaoLoja(id) {
  return prisma.reclamacaoLoja.findUnique({
    where: { id: String(id ?? "") },
    include: { pedido: PEDIDO, notas: { orderBy: [{ em: "asc" }, { id: "asc" }] } },
  });
}

/**
 * A lista da aba Loja 4hobby: as abertas primeiro (ABERTA vem antes de ENCERRADA na enum), depois a mais nova. `busca`
 * casa o numero da reclamacao, o numero do pedido ou o nome do cliente.
 */
export async function listarReclamacoesLoja({ status = null, pagina = 1, porPagina = POR_PAGINA_PADRAO, busca = "", ordenar = null, direcao = "asc" } = {}) {
  const termo = aparar(busca);
  const where = {};
  if (STATUS.includes(status)) where.status = status;
  if (termo) {
    const ou = [
      { pedido: { numero: { contains: termo, mode: "insensitive" } } },
      { pedido: { nomeDoComprador: { contains: termo, mode: "insensitive" } } },
      { pedido: { cliente: { nome: { contains: termo, mode: "insensitive" } } } },
    ];
    // O numero so entra quando a busca e um inteiro que cabe no Int do banco (senao o Prisma erra).
    if (/^\d{1,9}$/.test(termo)) ou.push({ numero: Number(termo) });
    where.OR = ou;
  }
  const tamanho = Math.max(1, Number(porPagina) || POR_PAGINA_PADRAO);
  const total = await prisma.reclamacaoLoja.count({ where });
  const paginas = Math.max(1, Math.ceil(total / tamanho));
  // A pagina vinda da URL e grampeada ao intervalo valido (padrao das listas do Rise).
  const atual = Math.min(Math.max(1, Number(pagina) || 1), paginas);
  const itens = await prisma.reclamacaoLoja.findMany({
    where,
    orderBy: ordemDaLista(ordenar, direcao),
    skip: (atual - 1) * tamanho,
    take: tamanho,
    include: { pedido: PEDIDO, _count: { select: { notas: true } } },
  });
  return { itens, total, pagina: atual, paginas, porPagina: tamanho };
}
