import { prisma } from "@/lib/db";
import { clienteML } from "@/lib/canaisDeVenda/ml/cliente";
import { textoDoMotivo, TEXTO_DO_GRUPO } from "@/lib/pedidos/reclamacoesTextos";
import { LIMITE_DE_RECLAMACOES, podeBloquear } from "@/lib/clientes/reclamacoes-regras";

/**
 * Pos-venda (04/12/2026, etapa 3): a contagem de reclamacoes de um cliente (historico inteiro, abertas e fechadas) e o
 * Bloquear/Desbloquear comprador.
 *
 * Bloquear grava no Rise e, quando o cliente tem o `mlCompradorId`, manda o ML parar de aceitar compras dele
 * (`POST /users/{vendedor}/order_blacklist`). O Desbloquear e o "desfazer" do Bloquear (spec 6): limpa o Rise e tira
 * do ML so quando o bloqueio la tinha dado certo.
 */

// A regra pura mora em reclamacoes-regras.js (a tela de cliente nao pode importar este arquivo: ele le o banco).
export { LIMITE_DE_RECLAMACOES, podeBloquear };

const TRAVA = "mlBlacklist";

/**
 * Todas as reclamacoes do cliente, da mais nova para a mais antiga: as do ML (pelo pedido do cliente) e as da Loja 4hobby
 * (`ReclamacaoLoja`, canal "LOJA", Task 7). Reclamacao sem pedido ligado ao cliente nao conta: sem o pedido nao ha como
 * saber de quem e.
 */
export async function reclamacoesDoCliente(clienteId) {
  const pedido = { clienteId: String(clienteId) };
  const [ml, loja] = await Promise.all([
    prisma.reclamacaoML.findMany({ where: { pedido }, orderBy: { abertaEm: "desc" } }),
    prisma.reclamacaoLoja.findMany({ where: { pedido }, include: { pedido: { select: { numero: true } } }, orderBy: { abertaEm: "desc" } }),
  ]);
  const doML = ml.map((r) => ({
    id: r.id,
    canal: "ML",
    pedidoId: r.pedidoId,
    pedidoNumero: r.pedidoNumero,
    abertaEm: r.abertaEm,
    // O ML guarda o codigo em ingles ("repentant_buyer"): a tela e o relatorio mostram o texto em portugues.
    motivo: textoDoMotivo({ nome: r.motivoNome, detalhe: r.motivoDetalhe }) ?? r.motivoNome ?? "",
    grupo: r.grupo,
    status: r.status,
    link: r.pedidoId ? `/pedidos/${r.pedidoId}` : null,
  }));
  const daLoja = loja.map((r) => ({
    id: r.id,
    canal: "LOJA",
    pedidoId: r.pedidoId,
    pedidoNumero: r.pedido.numero,
    abertaEm: r.abertaEm,
    // So o grupo em texto: o "motivo mais comum" do relatorio conta motivos iguais, e a frase livre nunca se repete.
    // A descricao fica na janela da reclamacao (o link).
    motivo: TEXTO_DO_GRUPO[r.motivo] ?? r.motivo,
    grupo: r.motivo,
    status: r.status,
    // A tela do Pos-venda (Task 8) abre a janela da reclamacao por este parametro.
    link: `/atendimento?canal=loja&abrir=${r.id}`,
  }));
  return [...doML, ...daLoja].sort((a, b) => b.abertaEm - a.abertaEm);
}

/** Motivo mais frequente; empate vence o da reclamacao mais recente. `lista` ja vem da mais nova para a mais antiga. */
function motivoMaisComumDe(lista) {
  const contagem = new Map();
  for (const r of lista) {
    if (!r.motivo) continue;
    contagem.set(r.motivo, (contagem.get(r.motivo) ?? 0) + 1);
  }
  let melhor = null;
  let maior = 0;
  // A ordem de insercao do Map segue a da lista (mais nova primeiro): `>` estrito mantem o mais recente no empate.
  for (const [motivo, n] of contagem) {
    if (n > maior) {
      melhor = motivo;
      maior = n;
    }
  }
  return melhor;
}

/** Clientes com 2+ reclamacoes e ainda nao bloqueados: a lista do relatorio de domingo. */
export async function clientesParaBloquear() {
  const clientes = await prisma.cliente.findMany({
    where: { bloqueadoEm: null, pedidosDeVenda: { some: { OR: [{ reclamacoes: { some: {} } }, { reclamacoesLoja: { some: {} } }] } } },
    select: { id: true, nome: true },
  });
  const resultado = [];
  for (const c of clientes) {
    const lista = await reclamacoesDoCliente(c.id);
    if (!podeBloquear(lista.length)) continue;
    resultado.push({ id: c.id, nome: c.nome, total: lista.length, motivoMaisComum: motivoMaisComumDe(lista) });
  }
  return resultado.sort((a, b) => b.total - a.total || a.nome.localeCompare(b.nome));
}

function textoDoErro(resposta) {
  const detalhe = resposta?.dados?.message ?? resposta?.dados?.error ?? "";
  return `O Mercado Livre respondeu ${resposta?.status ?? "erro"}${detalhe ? `: ${detalhe}` : ""}.`;
}

/** A tela so oferece o Bloquear com 2 reclamacoes ou mais; o servidor confere o mesmo, porque a acao aceita qualquer id. */
export async function clienteTemReclamacoesParaBloquear(clienteId) {
  return podeBloquear((await reclamacoesDoCliente(clienteId)).length);
}

/**
 * Bloqueia o cliente. Sem `mlCompradorId` grava so no Rise ("sem-id", e o ML nao e chamado). Com id, o ML vem primeiro:
 * se ele recusar, nada e gravado (o dono ve o erro e decide) e a trava de escrita fechada tambem recusa.
 * @returns {Promise<{ ok: boolean, bloqueioMl?: string, erro?: string }>}
 */
export async function bloquearCliente(clienteId, { por, ml = clienteML() } = {}) {
  const cliente = await prisma.cliente.findUnique({ where: { id: String(clienteId) } });
  if (!cliente) return { ok: false, erro: "Cliente não encontrado." };
  if (cliente.bloqueadoEm) return { ok: true, bloqueioMl: cliente.bloqueioMl ?? "sem-id" };

  let bloqueioMl = "sem-id";
  if (cliente.mlCompradorId) {
    try {
      ml.exigirEscrita(TRAVA);
      const vendedor = await ml.usuarioId();
      const resposta = await ml.post(`/users/${vendedor}/order_blacklist`, { user_id: Number(cliente.mlCompradorId) });
      if (!resposta?.ok) return { ok: false, erro: textoDoErro(resposta) };
      bloqueioMl = "ok";
    } catch (erro) {
      return { ok: false, erro: erro?.message ?? "Não foi possível bloquear no Mercado Livre." };
    }
  }

  await prisma.cliente.update({
    where: { id: cliente.id },
    data: { bloqueadoEm: new Date(), bloqueadoPor: por ?? null, bloqueioMl },
  });
  return { ok: true, bloqueioMl };
}

/**
 * Desfaz o bloqueio. O DELETE no ML so sai quando o bloqueio la tinha dado certo (`bloqueioMl === "ok"`); se o ML
 * recusar, o cliente continua bloqueado no Rise para os dois lados nao divergirem.
 * @returns {Promise<{ ok: boolean, erro?: string }>}
 */
export async function desbloquearCliente(clienteId, { por, ml = clienteML() } = {}) {
  void por;
  const cliente = await prisma.cliente.findUnique({ where: { id: String(clienteId) } });
  if (!cliente) return { ok: false, erro: "Cliente não encontrado." };
  if (!cliente.bloqueadoEm) return { ok: true };

  if (cliente.bloqueioMl === "ok" && cliente.mlCompradorId) {
    try {
      ml.exigirEscrita(TRAVA);
      const vendedor = await ml.usuarioId();
      const resposta = await ml.delete(`/users/${vendedor}/order_blacklist/${cliente.mlCompradorId}`);
      // 404: o comprador ja nao estava na lista do ML (tirado la fora); o resultado e o mesmo que se queria.
      if (!resposta?.ok && resposta?.status !== 404) return { ok: false, erro: textoDoErro(resposta) };
    } catch (erro) {
      return { ok: false, erro: erro?.message ?? "Não foi possível desbloquear no Mercado Livre." };
    }
  }

  await prisma.cliente.update({
    where: { id: cliente.id },
    data: { bloqueadoEm: null, bloqueadoPor: null, bloqueioMl: null },
  });
  return { ok: true };
}
