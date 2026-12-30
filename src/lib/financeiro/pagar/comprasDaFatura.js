import { urlDe } from "@/lib/arquivos";
import { prisma } from "@/lib/db";
import { diaDe } from "@/lib/financeiro/regras";

import { DENTRO_DA_FATURA } from "./fatura.js";

// Compra de site com produto ainda nao casado: a foto do anuncio.
function fotoDaCompra(pedido) {
  const produto = pedido?.itens[0]?.produto;
  const arquivo = produto?.arquivos[0]?.arquivo;
  return arquivo ? urlDe(produto.sku, "IMAGEM", arquivo) : pedido?.aliexpress?.linhas[0]?.urlDaFoto ?? null;
}

/** O que esta dentro da fatura, com a foto do 1o produto da compra. */
export async function comprasDaFatura(faturaId) {
  const contas = await prisma.contaAPagar.findMany({
    where: { faturaId, ...DENTRO_DA_FATURA },
    orderBy: { numero: "asc" },
    include: {
      categoria: { select: { nome: true } },
      pedidoDeCompra: {
        select: {
          id: true,
          numero: true,
          itens: { orderBy: { ordem: "asc" }, take: 1, select: { produto: { select: { sku: true, arquivos: { where: { tipo: "IMAGEM", papel: "FOTO" }, orderBy: { ordem: "asc" }, take: 1, select: { arquivo: true } } } } } },
          aliexpress: { select: { linhas: { where: { urlDaFoto: { not: null } }, take: 1, select: { urlDaFoto: true } } } },
        },
      },
    },
  });
  return contas.map((conta) => ({
    id: conta.id,
    numero: conta.numero,
    credor: conta.nomeDoCredor,
    descricao: conta.descricao,
    categoriaId: conta.categoriaId,
    categoria: conta.categoria.nome,
    parcela: conta.parcelas > 1 ? `${conta.parcela}/${conta.parcelas}` : null,
    valor: Number(conta.valor),
    ajuste: conta.origem === "AJUSTE",
    vencimento: diaDe(conta.vencimento),
    pedido: conta.pedidoDeCompra ? { id: conta.pedidoDeCompra.id, numero: conta.pedidoDeCompra.numero } : null,
    foto: fotoDaCompra(conta.pedidoDeCompra),
    aviso: conta.aviso ?? null,
  }));
}
