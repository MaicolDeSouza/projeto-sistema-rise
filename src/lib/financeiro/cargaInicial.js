import { prisma } from "@/lib/db";
import { sincronizarContasDoPedido } from "@/lib/financeiro/doPedido";
import { centavos, diaDe, totaisDoTopo } from "@/lib/financeiro/regras";
import { aplicarPedidoLido, transacao } from "@/lib/pedidos/banco";
import { apoioDoBling, lerPedidoDaOrigem } from "@/lib/pedidos/leitura";
import { hojeEmSaoPaulo } from "@/lib/propostas/regras";

/**
 * Carga inicial das contas a receber (spec 2026-12-25-contas-a-receber-design.md, secao 6): as vendas que ja estavam no Rise
 * viram contas pela MESMA sincronizacao da leitura. Roda por `scripts/financeiro-carga-inicial.js`; repetir e inofensivo.
 */

/** A partir de quando o ML e a Loja Integrada geram conta (decisao do dono). A prazo nao tem corte: entra tudo o que ha. */
export const DESDE_PADRAO = "2026-12-01";

const ID_DA_CONFIG = "financeiro";
const GRUPO_DA_ORIGEM = { BLING: "A_PRAZO", MERCADO_LIVRE: "MERCADO_LIVRE", LOJA_INTEGRADA: "LOJA_INTEGRADA" };
const PASSO_DO_PROGRESSO = 20;

// Lancado de proposito no fim de cada transacao da simulacao: e o que manda o banco desfazer tudo.
const DESFAZER = new Error("simulacao desfeita");

const progredir = (aviso, feitas, total, passo) => (feitas % passo === 0 || feitas === total) && aviso(`${feitas} de ${total} venda(s)`);
const colunaDate = (dia) => new Date(`${dia}T00:00:00Z`);
/** O motivo em uma linha. Do Prisma (que traz `clientVersion`) so a ultima: antes dela vem a consulta, com o nome do cliente. */
function emUmaLinha(erro) {
  const texto = String(erro?.message ?? erro).trim();
  return (erro?.clientVersion ? texto.split("\n").at(-1) : texto).trim().replace(/\s+/g, " ").slice(0, 200);
}

/** O corte que vale: o ja gravado (as contas de antes nasceram por ele) ou o pedido. */
export async function lerCorte(desde, agora = new Date()) {
  const pedido = diaDe(desde);
  if (!pedido) throw new Error("A data do corte precisa ser um dia no formato AAAA-MM-DD.");
  // Gravado, um corte no futuro calaria o ML e a Loja Integrada ate la.
  if (pedido > hojeEmSaoPaulo(agora)) throw new Error("A data do corte não pode ser no futuro.");
  const config = await prisma.configFinanceira.findUnique({ where: { id: ID_DA_CONFIG } });
  return { config, dia: diaDe(config?.desde) ?? pedido, jaGravado: Boolean(config?.desde) };
}

/** Grava o corte so se ainda nao houver um (o banco decide, e nao a leitura de antes) e devolve o que ficou valendo. */
async function gravarCorte({ dia }) {
  await prisma.configFinanceira.createMany({ data: [{ id: ID_DA_CONFIG }], skipDuplicates: true });
  const { count } = await prisma.configFinanceira.updateMany({ where: { id: ID_DA_CONFIG, desde: null }, data: { desde: colunaDate(dia) } });
  const config = await prisma.configFinanceira.findUnique({ where: { id: ID_DA_CONFIG } });
  return { config, dia: diaDe(config.desde), jaGravado: count === 0 };
}

/**
 * A transacao desfeita apaga a conta, mas a sequencia do Postgres nao volta: cada simulacao queimaria um numero por conta, e a
 * primeira conta de verdade sairia "CR-1401". A trava espera quem esta criando conta agora (o numero dela ja saiu da
 * sequencia) e segura as proximas; o MAX vem numa consulta depois dela, senao nao enxergaria a conta que acabou de entrar.
 */
async function devolverNumeros() {
  await prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`LOCK TABLE "ContaFinanceira" IN SHARE ROW EXCLUSIVE MODE`;
      await tx.$executeRaw`SELECT setval(pg_get_serial_sequence('"ContaFinanceira"', 'numero'), (SELECT COALESCE(MAX(numero), 0) + 1 FROM "ContaFinanceira"), false)`;
    },
    { maxWait: 10000, timeout: 30000 },
  );
}

/** As vendas que a carga olha, na ordem da numeracao delas. `prefixo` (do numero) so o teste usa. */
function vendasDaCarga(dia, prefixo) {
  return prisma.pedidoDeVenda.findMany({
    where: {
      ...(prefixo && { numero: { startsWith: prefixo } }),
      OR: [{ origem: "BLING" }, { origem: { in: ["MERCADO_LIVRE", "LOJA_INTEGRADA"] }, dataDaVenda: { gte: new Date(`${dia}T00:00:00-03:00`) } }],
    },
    orderBy: { numeroDaVenda: "asc" },
    select: { id: true, origem: true, idExterno: true, numeroDaVenda: true, status: true, pagamento: true, mercadoPago: true },
  });
}

/**
 * A venda foi lida por uma versao antiga do Rise e a conta dela sairia errada? O que decide e a CHAVE que faltava gravar, e nao
 * o valor: depois de relida, a venda deixa de contar mesmo que a origem repita o mesmo dado.
 * - "semVencimento": Bling lido antes de 30/11/2026, parcela sem a data; a conta cairia no dia da venda.
 * - "estorno": resumo do Mercado Pago de antes de 25/12/2026, que chamava de estorno ate o Pix vencido de uma venda paga no
 *   cartao; a conta nao nasceria.
 */
function porQueReler({ origem, status, pagamento, mercadoPago }) {
  if (status === "CANCELADO" || status === "DEVOLVIDO") return null;
  if (origem === "BLING") return Array.isArray(pagamento) && pagamento.some((parcela) => parcela && !("vencimento" in parcela)) ? "semVencimento" : null;
  if (origem === "MERCADO_LIVRE") return mercadoPago?.estornado && !("emMediacao" in mercadoPago) ? "estorno" : null;
  return null;
}

/**
 * Sincroniza uma venda e devolve as contas vivas dela; sem `confirmar`, desfaz a transacao depois de olhar. A transacao e a da
 * leitura dos pedidos (serializavel, repete no conflito): o worker pode estar gravando a mesma venda.
 */
async function carregarVenda(pedidoId, confirmar, opcoes) {
  let lida;
  try {
    await transacao(async (tx) => {
      const { criadas } = await sincronizarContasDoPedido(pedidoId, tx, opcoes);
      const contas = await tx.contaFinanceira.findMany({
        where: { pedidoId, origem: "VENDA", status: { not: "CANCELADA" } },
        select: { grupo: true, status: true, valor: true, valorBaixado: true, vencimento: true },
      });
      lida = { criadas, contas };
      if (!confirmar) throw DESFAZER;
    });
  } catch (erro) {
    if (erro !== DESFAZER) throw erro;
  }
  return lida;
}

/**
 * Cria as contas das vendas que ja estao no Rise. Sem `confirmar`, cada venda roda numa transacao que e desfeita: o resultado
 * e o mesmo que o `confirmar` daria, e nada fica no banco. Venda que falha nao para as outras.
 *
 * `porGrupo` e como as contas FICAM (as vivas, inclusive as que ja existiam); `criadas` e `novas` sao so as desta vez.
 * `antigas` conta as vendas que `relerVendasAntigas` ainda precisa reler e as contas que dependem delas.
 *
 * @returns {Promise<{ pedidos: number, desde: { dia: string, jaGravado: boolean }, criadas: number, quitadas: number,
 *   porGrupo: Record<string, { contas: number, novas: number, total: number, aReceber: number, recebido: number,
 *   atrasadas: { valor: number, n: number } }>, antigas: Record<string, { vendas: number, contas: number }>,
 *   falhas: { pedidoId: string, numeroDaVenda: number, erro: string }[], numerosNaoDevolvidos: string|null }>}
 */
export async function cargaInicial({ confirmar = false, desde = DESDE_PADRAO, agora = new Date(), prefixo = null, aoProgredir = () => {} } = {}) {
  let corte = await lerCorte(desde, agora);
  // Antes das contas: se a carga parar no meio, a proxima continua pelo mesmo corte.
  if (confirmar && !corte.jaGravado) corte = await gravarCorte(corte);
  const taxasLI = (await prisma.configCanal.findUnique({ where: { canal: "LOJA_INTEGRADA" }, select: { taxas: true } }))?.taxas ?? null;
  const opcoes = { agora, taxasLI, config: { ...corte.config, desde: corte.dia } };

  const vendas = await vendasDaCarga(corte.dia, prefixo);
  const contas = Object.fromEntries(Object.values(GRUPO_DA_ORIGEM).map((grupo) => [grupo, []]));
  const novas = Object.fromEntries(Object.keys(contas).map((grupo) => [grupo, 0]));
  const antigas = { semVencimento: { vendas: 0, contas: 0 }, estorno: { vendas: 0, contas: 0 } };
  const falhas = [];
  let numerosNaoDevolvidos = null;
  try {
    for (const [indice, venda] of vendas.entries()) {
      const motivo = porQueReler(venda);
      if (motivo) antigas[motivo].vendas += 1;
      try {
        const lida = await carregarVenda(venda.id, confirmar, opcoes);
        novas[GRUPO_DA_ORIGEM[venda.origem]] += lida.criadas;
        for (const conta of lida.contas) contas[conta.grupo].push(conta);
        // A do Mercado Livre e justamente a que deixa de nascer: uma por venda.
        if (motivo) antigas[motivo].contas += motivo === "estorno" ? 1 : lida.contas.length;
      } catch (erro) {
        falhas.push({ pedidoId: venda.id, numeroDaVenda: venda.numeroDaVenda, erro: emUmaLinha(erro) });
      }
      progredir(aoProgredir, indice + 1, vendas.length, PASSO_DO_PROGRESSO * 5);
    }
  } finally {
    // Falhar aqui so deixa um salto nos numeros CR: nao pode esconder o relatorio pronto nem o erro que parou a carga.
    if (!confirmar) {
      await devolverNumeros().catch((erro) => {
        numerosNaoDevolvidos = emUmaLinha(erro);
        console.error("[financeiro] numeros da simulacao nao devolvidos:", numerosNaoDevolvidos);
      });
    }
  }

  const hoje = hojeEmSaoPaulo(agora);
  const somar = (lista, campo) => lista.reduce((soma, conta) => soma + centavos(conta[campo]), 0) / 100;
  const porGrupo = Object.fromEntries(
    Object.entries(contas).map(([grupo, lista]) => {
      const { aReceber, atrasadas } = totaisDoTopo(lista, hoje);
      return [grupo, { contas: lista.length, novas: novas[grupo], total: somar(lista, "valor"), aReceber: aReceber.valor, recebido: somar(lista, "valorBaixado"), atrasadas }];
    }),
  );
  return {
    pedidos: vendas.length,
    desde: { dia: corte.dia, jaGravado: corte.jaGravado },
    criadas: Object.values(novas).reduce((soma, n) => soma + n, 0),
    quitadas: Object.values(contas).flat().filter((conta) => conta.status === "QUITADA").length,
    porGrupo,
    antigas,
    falhas,
    numerosNaoDevolvidos,
  };
}

/**
 * Relê na origem SO as vendas lidas por uma versao antiga do Rise (`porQueReler`), pela mesma leitura do worker: so GET la fora,
 * no ritmo de cada conector. GRAVA a venda relida, e com ela as contas (a prazo ja nascem aqui). Uma falha nao para as outras, e
 * a venda que falhou continua na lista da proxima vez. `ler` e `lerApoio` so o teste troca.
 */
export async function relerVendasAntigas({ desde = DESDE_PADRAO, agora = new Date(), prefixo = null, ler = lerPedidoDaOrigem, lerApoio = apoioDoBling, aoProgredir = () => {} } = {}) {
  const corte = await lerCorte(desde, agora);
  const vendas = (await vendasDaCarga(corte.dia, prefixo)).filter(porQueReler);
  const falhas = [];
  // As formas de pagamento e as situacoes do Bling sao as mesmas para todas: uma leitura por rodada, e nao tres por venda.
  let apoio = null;
  for (const [indice, venda] of vendas.entries()) {
    try {
      if (venda.origem === "BLING") apoio ??= await lerApoio();
      const lida = await ler(venda.origem, venda.idExterno, { apoio });
      if (!lida) throw new Error("a origem não devolveu a venda");
      await aplicarPedidoLido(lida, { agora });
      // A venda foi relida, mas o resumo do Mercado Pago continua o antigo.
      if (lida.mercadoPagoErro) throw new Error(`Mercado Pago: ${lida.mercadoPagoErro}`);
    } catch (erro) {
      falhas.push({ pedidoId: venda.id, numeroDaVenda: venda.numeroDaVenda, erro: emUmaLinha(erro) });
    }
    progredir(aoProgredir, indice + 1, vendas.length, PASSO_DO_PROGRESSO);
  }
  return { vendas: vendas.length, relidas: vendas.length - falhas.length, falhas };
}
