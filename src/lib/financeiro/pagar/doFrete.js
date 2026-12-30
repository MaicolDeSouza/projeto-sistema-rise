import { prisma } from "@/lib/db";

import { hojeEmSaoPaulo } from "../../propostas/regras.js";
import { colunaDate } from "../banco.js";
import { diaDe } from "../regras.js";

const FORMAS = { PIX: "Pix", BOLETO: "Boleto" };

/**
 * A conta da recarga do Melhor Envio (spec 2026-12-25-contas-a-pagar-design.md, secao 6.4). O Rise so gera a cobranca:
 * quem paga e o dono, entao ela nasce em aberto, vencendo hoje.
 */
export async function contaDaRecarga(recarga, { hoje = hojeEmSaoPaulo() } = {}) {
  if (recarga.status !== "GERADA") return { criada: false };
  const desde = diaDe((await prisma.configDeContasAPagar.findUnique({ where: { id: "pagar" } }))?.desde);
  if (!desde || hoje < desde) return { criada: false };
  const vencimento = colunaDate(hoje);
  try {
    await prisma.contaAPagar.create({
      data: {
        origem: "FRETE",
        nomeDoCredor: "Melhor Envio",
        categoriaId: "frete",
        descricao: "Recarga do Melhor Envio",
        valor: recarga.valor,
        vencimento,
        vencimentoOriginal: vencimento,
        forma: FORMAS[recarga.forma] ?? null,
        recargaId: recarga.id,
        criadoPor: recarga.pedidoPor,
      },
    });
    return { criada: true };
  } catch (erro) {
    // O indice unico da recarga: a conta ja existe.
    if (erro?.code === "P2002") return { criada: false };
    throw erro;
  }
}
