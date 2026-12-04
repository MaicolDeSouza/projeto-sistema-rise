"use server";

import { revalidatePath } from "next/cache";

import { executarComAcesso } from "@/lib/acessos/servidor";
import { prisma } from "@/lib/db";
import { enfileirarSaquinhos, estadoDaImpressora, estadoDoTrabalho } from "@/lib/etiquetas/fila";
import { criarLoteManual, lotesDoProduto } from "@/lib/etiquetas/lotes";
import { cancelarSaquinhos, criarSaquinhos, marcarReimpressao, saquinhosDoLote, tamanhosSugeridos } from "@/lib/etiquetas/saquinhos";
import { saquinhosParaEscolha } from "@/lib/insumos/cadastro";

/**
 * A janela "Imprimir etiquetas" (Estoque > Etiquetas, o pedido de compra e o menu da lista de Produtos). Ver = ler o produto,
 * os lotes e os saquinhos; editar = imprimir, reimprimir, cancelar e criar lote manual. Etiqueta nunca mexe no estoque.
 */

const RECURSO = "tela.estoque.etiquetas";
const quem = (sessao) => (sessao?.login ? String(sessao.login) : "pc");
const ids = (lista) => (Array.isArray(lista) ? lista.map(String).filter(Boolean).slice(0, 500) : []);

/**
 * Tudo o que a janela mostra: o produto, os lotes que valem (o mais recente primeiro), os tamanhos e os saquinhos do lote.
 * `lancamentoId` (o botao Etiquetas do item do pedido de compra) abre no lote daquele lancamento; lancamento de antes das
 * etiquetas nao tem lote e cai no mais recente.
 */
export async function lerJanelaDeEtiquetasAcao(produtoId, loteId = null, lancamentoId = null) {
  return executarComAcesso(RECURSO, "ver", async () => {
    if (!loteId && lancamentoId) {
      const doLancamento = await prisma.loteDeEstoque.findUnique({ where: { lancamentoId: String(lancamentoId) }, select: { id: true } });
      loteId = doLancamento?.id ?? null;
    }
    const produto = await prisma.produto.findUnique({
      where: { id: String(produtoId ?? "") },
      select: { id: true, sku: true, tituloBase: true, localizacao: true, estoque: true, unidade: true, saquinhoId: true },
    });
    if (!produto) return { ok: false, erro: "Produto não encontrado. Recarregue a página." };
    // O lote desfeito nao aparece: as etiquetas dele ja foram canceladas e ele nao recebe outras.
    const [lotes, tamanhos, impressora, saquinhosZip] = await Promise.all([
      lotesDoProduto(produto.id).then((todos) => todos.filter((lote) => !lote.desfeitoEm)),
      tamanhosSugeridos(produto.id),
      estadoDaImpressora(new Date()),
      saquinhosParaEscolha(),
    ]);
    const lote = lotes.find((item) => item.id === loteId) ?? lotes[0] ?? null;
    const saquinhos = lote ? await saquinhosDoLote(lote.id) : [];
    return {
      produto: {
        id: produto.id,
        sku: produto.sku,
        nome: produto.tituloBase,
        localizacao: produto.localizacao,
        estoque: produto.estoque,
        unidade: produto.unidade,
        // O saquinho padrao que saiu de uso (inativo) nao esta na lista: a janela abre em "Sem saquinho".
        saquinhoId: saquinhosZip.some((saquinho) => saquinho.id === produto.saquinhoId) ? produto.saquinhoId : null,
      },
      // Os saquinhos zip (insumos) que cada linha pode escolher; vazio = o seletor nao aparece.
      saquinhosZip,
      lotes,
      loteId: lote?.id ?? null,
      tamanhos,
      saquinhos: saquinhos.map((s) => ({
        id: s.id,
        numero: s.numero,
        unidades: s.unidades,
        codigo: s.codigo,
        impressoEm: s.impressoEm,
        reimpressoes: s.reimpressoes,
        canceladoEm: s.canceladoEm,
      })),
      conectada: impressora.conectada,
    };
  });
}

export async function criarLoteManualAcao(produtoId, dados = {}) {
  return executarComAcesso(RECURSO, "editar", async (sessao) => {
    const resultado = await criarLoteManual(produtoId, { quantidade: dados?.quantidade, observacao: dados?.observacao, criadoPor: quem(sessao) });
    if (!resultado.ok) return resultado;
    revalidatePath("/estoque/etiquetas");
    return { loteId: resultado.lote.id };
  });
}

/** Cria os saquinhos ("Imprimir N etiquetas") e poe na fila de uma vez; o numero de cada um ja fica guardado. */
export async function imprimirSaquinhosAcao(loteId, linhas) {
  return executarComAcesso(RECURSO, "editar", async (sessao) => {
    const criados = await criarSaquinhos(loteId, linhas, { criadoPor: quem(sessao) });
    if (!criados.ok) return criados;
    const saquinhoIds = criados.saquinhos.map((s) => s.id);
    const fila = await enfileirarSaquinhos(saquinhoIds, { pedidoPor: quem(sessao) });
    revalidatePath("/estoque/etiquetas");
    if (!fila.ok) return { ok: false, erro: fila.erro, saquinhoIds };
    const impressora = await estadoDaImpressora(new Date());
    return { trabalhoId: fila.trabalhoId, saquinhoIds, conectada: impressora.conectada };
  });
}

/** Mesmo numero, mais uma impressao (a termica direta apaga). Cancelado nao reimprime. */
export async function reimprimirSaquinhosAcao(saquinhoIds) {
  return executarComAcesso(RECURSO, "editar", async (sessao) => {
    const validos = await prisma.saquinho.findMany({ where: { id: { in: ids(saquinhoIds) }, canceladoEm: null }, select: { id: true } });
    if (!validos.length) return { ok: false, erro: "Escolha saquinhos não cancelados para reimprimir." };
    const lista = validos.map((s) => s.id);
    const fila = await enfileirarSaquinhos(lista, { pedidoPor: quem(sessao) });
    if (!fila.ok) return { ok: false, erro: fila.erro };
    await marcarReimpressao(lista);
    const impressora = await estadoDaImpressora(new Date());
    return { trabalhoId: fila.trabalhoId, saquinhoIds: lista, conectada: impressora.conectada };
  });
}

export async function cancelarSaquinhosAcao(saquinhoIds) {
  return executarComAcesso(RECURSO, "editar", async () => {
    const resultado = await cancelarSaquinhos(ids(saquinhoIds));
    revalidatePath("/estoque/etiquetas");
    return resultado;
  });
}

/**
 * "Baixar PDF" de um lote que ainda esta na fila: o trabalho sai da fila antes, senao o programa do PC imprimiria depois as
 * mesmas etiquetas que ja sairam no PDF (duas etiquetas com o mesmo numero sao pior que uma a menos). So o PENDENTE sai; o que
 * o programa ja pegou fica, e a janela avisa.
 */
export async function retirarDaFilaAcao(trabalhoId) {
  return executarComAcesso(RECURSO, "editar", async () => {
    const { count } = await prisma.trabalhoDeImpressao.deleteMany({ where: { id: String(trabalhoId ?? ""), situacao: "PENDENTE" } });
    return { retirado: count === 1 };
  });
}

/** A janela acompanha o trabalho ate a impressora responder. */
export async function estadoDoTrabalhoAcao(id) {
  return executarComAcesso(RECURSO, "ver", async () => ({ trabalho: await estadoDoTrabalho(id) }));
}
