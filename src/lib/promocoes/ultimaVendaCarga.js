import { prisma } from "@/lib/db";
import { classificarLojaDoBling, normalizarPedidoBling } from "@/lib/pedidos/bling";
import { baseDoCodigoDeKit } from "@/lib/pedidos/itens";
import { statusDoPedido } from "@/lib/pedidos/status";
import { gravarUltimaVenda, vendasDoPedido } from "@/lib/promocoes/ultimaVenda";

/**
 * Carga unica da ultima venda (spec 5): os pedidos do Rise so existem desde 01/11/2026, entao a data de cada produto vem dos
 * pedidos de venda do Bling dos ultimos 12 meses (o Bling recebe ML e LI, todas as lojas). SO LE o Bling; a unica escrita e
 * `Produto.ultimaVendaEm/ultimaVendaCanal` no banco do Rise, por `gravarUltimaVenda` (que so avanca, entao repetir e inofensivo).
 *
 * O Bling e o banco entram por parametro para o teste usar o Bling falso; o script (`scripts/ultima-venda-carga-inicial.js`)
 * passa o `clienteBling()`, que ja respeita a fila de 3 req/s da conta.
 */

const PAGINA = 100;
const TETO_DE_PAGINAS = 200;

const formatoSP = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" });
/** "2026-12-04" no fuso de Sao Paulo: o Bling filtra por dia. */
const diaSP = (data) => formatoSP.format(data);

/** Soma `meses` a um "AAAA-MM-DD" sem passar por Date (sem fuso para errar o dia). O dia 31 que nao existe vira o ultimo do mes. */
function somarMeses(dia, meses) {
  const [ano, mes, d] = dia.split("-").map(Number);
  const indice = ano * 12 + (mes - 1) + meses;
  const novoAno = Math.floor(indice / 12);
  const novoMes = (indice % 12) + 1;
  const ultimo = new Date(Date.UTC(novoAno, novoMes, 0)).getUTCDate();
  return `${String(novoAno).padStart(4, "0")}-${String(novoMes).padStart(2, "0")}-${String(Math.min(d, ultimo)).padStart(2, "0")}`;
}

const fimDoMes = (dia) => {
  const [ano, mes] = dia.split("-").map(Number);
  return `${String(ano).padStart(4, "0")}-${String(mes).padStart(2, "0")}-${String(new Date(Date.UTC(ano, mes, 0)).getUTCDate()).padStart(2, "0")}`;
};

/** As janelas de um mes cada, do dia de 12 meses atras ate hoje: `[{ de, ate }]` em "AAAA-MM-DD". Pura. */
export function janelasDosUltimosMeses(agora, meses = 12) {
  const hoje = diaSP(agora);
  const janelas = [];
  let de = somarMeses(hoje, -meses);
  while (de <= hoje) {
    const ate = fimDoMes(de) < hoje ? fimDoMes(de) : hoje;
    janelas.push({ de, ate });
    de = somarMeses(`${de.slice(0, 7)}-01`, 1);
  }
  return janelas;
}

function exigir(resposta, rota) {
  if (!resposta?.ok) {
    const motivo = resposta?.dados?.error?.description ?? resposta?.dados?.error?.message ?? `HTTP ${resposta?.status}`;
    throw new Error(`${rota}: ${motivo}`);
  }
  return resposta.dados;
}

/** As situacoes do modulo Vendas (id -> nome), para saber quais pedidos estao cancelados sem abrir o detalhe. */
async function situacoesDeVendas(bling) {
  const modulos = exigir(await bling.get("/situacoes/modulos"), "GET /situacoes/modulos")?.data ?? [];
  const vendas = modulos.find((m) => String(m?.nome ?? "").toLowerCase() === "vendas");
  if (!vendas) return [];
  return exigir(await bling.get(`/situacoes/modulos/${vendas.id}`), `GET /situacoes/modulos/${vendas.id}`)?.data ?? [];
}

const estaCancelado = (situacoes, situacaoId) => {
  const nome = situacoes.find((s) => String(s.id) === String(situacaoId))?.nome ?? null;
  return statusDoPedido({ origem: "BLING", statusDaOrigem: nome }).status === "CANCELADO" && nome !== null;
};

/** O canal da venda pela loja do Bling: o espelho do ML ou da LI e venda desse canal; o resto fica como Bling. */
function canalDaLoja(lojaId) {
  const classe = classificarLojaDoBling(lojaId);
  if (classe === "espelhoML") return "MERCADO_LIVRE";
  if (classe === "espelhoLI") return "LOJA_INTEGRADA";
  return "BLING";
}

/** Os produtos que casam por codigo ou id do Bling, com as pecas dos kits. Uma consulta so (uns 1.300 produtos). */
async function mapaDeProdutos(db) {
  const produtos = await db.produto.findMany({
    select: { id: true, sku: true, blingId: true, componentes: { select: { componenteId: true } } },
  });
  const porSku = new Map(produtos.map((p) => [p.sku.toLowerCase(), p]));
  const porBlingId = new Map(produtos.filter((p) => p.blingId).map((p) => [String(p.blingId), p]));
  const skus = new Map(produtos.map((p) => [p.id, p.sku]));
  return { porSku, porBlingId, skus };
}

/** O mesmo casamento do `casarItens` para o Bling: id do produto no Bling, depois o codigo, depois "BASE_N" = kit de N da base. */
function casar(item, { porSku, porBlingId }) {
  let produto = item.idNaOrigem ? (porBlingId.get(String(item.idNaOrigem)) ?? null) : null;
  if (!produto && item.codigoNaOrigem) produto = porSku.get(String(item.codigoNaOrigem).trim().toLowerCase()) ?? null;
  if (!produto && item.codigoNaOrigem) {
    const base = baseDoCodigoDeKit(item.codigoNaOrigem);
    produto = base ? (porSku.get(base.sku.toLowerCase()) ?? null) : null;
  }
  return produto ? { produtoId: produto.id, pecas: produto.componentes.map((c) => c.componenteId) } : null;
}

/**
 * Le os pedidos do Bling e grava (ou so simula) a ultima venda de cada produto.
 *
 * @param {object} opcoes
 * @param {{ get: Function }} opcoes.bling cliente do Bling (so `get` e usado)
 * @param {boolean} [opcoes.confirmar] `false` so conta; `true` grava
 * @param {Date} [opcoes.agora]
 * @param {number} [opcoes.meses]
 * @param {(texto: string) => void} [opcoes.aoProgredir] uma linha por mes lido
 * @param {object} [opcoes.db] prisma (o teste usa o mesmo)
 */
export async function cargaDaUltimaVenda({ bling, confirmar = false, agora = new Date(), meses = 12, aoProgredir = () => {}, db = prisma }) {
  const situacoes = await situacoesDeVendas(bling);
  const mapa = await mapaDeProdutos(db);
  const resumo = { janelas: 0, listados: 0, cancelados: 0, lidos: 0, semProduto: 0, falhas: [], porProduto: new Map() };
  const vistos = new Set();

  for (const janela of janelasDosUltimosMeses(agora, meses)) {
    resumo.janelas += 1;
    const resumos = [];
    for (let pagina = 1; pagina <= TETO_DE_PAGINAS; pagina += 1) {
      const dados = exigir(await bling.get("/pedidos/vendas", { dataInicial: janela.de, dataFinal: janela.ate, pagina, limite: PAGINA }), "GET /pedidos/vendas");
      const lista = Array.isArray(dados?.data) ? dados.data : [];
      resumos.push(...lista);
      if (lista.length < PAGINA) break;
    }

    let lidosNoMes = 0;
    for (const linha of resumos) {
      const id = linha?.id;
      if (id === undefined || id === null || vistos.has(String(id))) continue;
      vistos.add(String(id));
      resumo.listados += 1;
      // Cancelado nao e venda: o detalhe nem e pedido (cada um custa uma chamada da fila de 3 por segundo).
      if (estaCancelado(situacoes, linha?.situacao?.id)) {
        resumo.cancelados += 1;
        continue;
      }
      try {
        const pedido = exigir(await bling.get(`/pedidos/vendas/${id}`), `GET /pedidos/vendas/${id}`)?.data;
        if (!pedido) throw new Error(`GET /pedidos/vendas/${id} veio sem data`);
        const normalizado = normalizarPedidoBling({ pedido, situacoes });
        const casados = normalizado.itens.map((item) => casar(item, mapa)).filter(Boolean);
        if (casados.length === 0) resumo.semProduto += 1;
        for (const venda of vendasDoPedido(normalizado, casados, { canal: canalDaLoja(linha?.loja?.id ?? pedido?.loja?.id) })) {
          const atual = resumo.porProduto.get(venda.produtoId);
          if (!atual || venda.em > atual.em) resumo.porProduto.set(venda.produtoId, venda);
        }
        resumo.lidos += 1;
        lidosNoMes += 1;
      } catch (erro) {
        resumo.falhas.push({ id: String(id), erro: erro?.message ?? String(erro) });
      }
    }
    aoProgredir(`${janela.de} a ${janela.ate}: ${resumos.length} pedido(s) listado(s), ${lidosNoMes} lido(s)`);
  }

  // Quem ganha data: sem data hoje ou com data mais velha que a do Bling (a gravacao so avanca, a simulacao conta igual).
  const ids = [...resumo.porProduto.keys()];
  const atuais = ids.length > 0 ? await db.produto.findMany({ where: { id: { in: ids } }, select: { id: true, ultimaVendaEm: true } }) : [];
  const atualPorId = new Map(atuais.map((p) => [p.id, p.ultimaVendaEm]));
  const ganham = [...resumo.porProduto.values()].filter((v) => !atualPorId.get(v.produtoId) || atualPorId.get(v.produtoId) < v.em);
  const maisAntigos = [...ganham]
    .sort((a, b) => a.em - b.em)
    .slice(0, 10)
    .map((v) => ({ sku: mapa.skus.get(v.produtoId), em: v.em, canal: v.canal }));

  const gravados = confirmar ? await gravarUltimaVenda(db, [...resumo.porProduto.values()]) : 0;
  return {
    janelas: resumo.janelas,
    listados: resumo.listados,
    cancelados: resumo.cancelados,
    lidos: resumo.lidos,
    semProduto: resumo.semProduto,
    falhas: resumo.falhas,
    produtosComVenda: resumo.porProduto.size,
    ganham: ganham.length,
    maisAntigos,
    gravados,
  };
}
