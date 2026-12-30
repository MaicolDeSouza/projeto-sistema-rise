import { prisma } from "@/lib/db";
import { recusa } from "@/lib/financeiro/banco";
import { centavos, diaDe } from "@/lib/financeiro/regras";
import { texto } from "@/lib/pedidos/normalizado";
import { urlDe } from "@/lib/arquivos";
import { hojeEmSaoPaulo } from "@/lib/propostas/regras";

import { comContaAPagarTravada, contaGravada, erroDaCategoria } from "./banco.js";
import { DENTRO_DA_FATURA, entrarNaFaturaDoMes, refazerFatura, tirarDaFatura } from "./fatura.js";
import { validarAjuste } from "./faturaRegras.js";

/** O que a tela e o MCP fazem com a fatura do cartao. Quem fez fica no registro de atividades. */

const comAConta = async (resultado, id, hoje) => (resultado.ok ? { ...resultado, conta: await contaGravada(id, hoje) } : resultado);

/** Tira a compra da fatura: ela volta a ser paga sozinha, no vencimento dela. */
export async function tirarContaDaFatura(contaId, { hoje = hojeEmSaoPaulo() } = {}) {
  return comAConta(await comContaAPagarTravada(contaId, (tx) => tirarDaFatura(tx, contaId)), contaId, hoje);
}

/** O Desfazer do "Tirar": volta a fatura do mesmo mes, menos se ela foi paga nesse meio tempo. */
export async function devolverContaAFatura(contaId, { hoje = hojeEmSaoPaulo() } = {}) {
  const resultado = await comContaAPagarTravada(contaId, async (tx, conta) => {
    const foiTirada = conta.origem !== "FATURA" && conta.cartaoId && conta.mesDaFatura && !conta.faturaId;
    if (!foiTirada) return recusa("A conta não foi tirada de uma fatura.");
    const paga = await tx.contaAPagar.count({ where: { origem: "FATURA", cartaoId: conta.cartaoId, mesDaFatura: conta.mesDaFatura, status: "QUITADA" } });
    if (paga > 0) return recusa("A fatura já está paga.");
    return entrarNaFaturaDoMes(tx, contaId, await tx.cartaoDeCredito.findUniqueOrThrow({ where: { id: conta.cartaoId } }), conta.mesDaFatura);
  });
  return comAConta(resultado, contaId, hoje);
}

/** Linha que nao e compra (anuidade, IOF, estorno); negativo abate da fatura. Devolve a fatura e o id do ajuste. */
export async function ajustarFatura(faturaId, { descricao, valor, categoriaId = "taxas" }, quem, { hoje = hojeEmSaoPaulo() } = {}) {
  const { ok, erros } = validarAjuste({ descricao, valor, categoriaId });
  if (!ok) return { ok: false, erro: Object.values(erros)[0], erros };
  const naCategoria = await erroDaCategoria(categoriaId);
  if (naCategoria) return { ok: false, erro: naCategoria, erros: { categoriaId: naCategoria } };
  const resultado = await comContaAPagarTravada(faturaId, async (tx, fatura) => {
    if (fatura.origem !== "FATURA") return recusa("Esta conta não é uma fatura.");
    if (fatura.status === "CANCELADA") return recusa("A fatura está cancelada.");
    if (fatura.status === "QUITADA") return recusa("A fatura já está paga.");
    const { id } = await tx.contaAPagar.create({
      data: {
        origem: "AJUSTE",
        nomeDoCredor: fatura.nomeDoCredor,
        descricao: texto(descricao),
        categoriaId,
        valor: centavos(valor) / 100,
        vencimento: fatura.vencimento,
        vencimentoOriginal: fatura.vencimento,
        status: "NA_FATURA",
        faturaId,
        cartaoId: fatura.cartaoId,
        mesDaFatura: fatura.mesDaFatura,
        criadoPor: quem,
      },
      select: { id: true },
    });
    await refazerFatura(tx, faturaId);
    return { ok: true, ajusteId: id };
  });
  return comAConta(resultado, faturaId, hoje);
}

/** Apaga de vez: o ajuste e uma linha digitada, nunca um pagamento. */
export async function excluirAjusteDaFatura(contaId, { hoje = hojeEmSaoPaulo() } = {}) {
  const resultado = await comContaAPagarTravada(contaId, async (tx, conta) => {
    if (conta.origem !== "AJUSTE") return recusa("Só o ajuste pode ser excluído.");
    if (conta.status === "QUITADA") return recusa("A fatura já está paga.");
    await tx.contaAPagar.delete({ where: { id: contaId } });
    await refazerFatura(tx, conta.faturaId);
    return { ok: true, faturaId: conta.faturaId };
  });
  return resultado.ok ? comAConta(resultado, resultado.faturaId, hoje) : resultado;
}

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
