import { prisma } from "@/lib/db";
import { recusa } from "@/lib/financeiro/banco";
import { centavos } from "@/lib/financeiro/regras";
import { texto } from "@/lib/pedidos/normalizado";
import { hojeEmSaoPaulo } from "@/lib/propostas/regras";

import { comContaAPagarTravada, contaGravada, erroDaCategoria } from "./banco.js";
import { entrarNaFaturaDoMes, refazerFatura, tirarDaFatura } from "./fatura.js";
import { validarAjuste } from "./faturaRegras.js";
import { contaAPagarParaTela } from "./regras.js";

/**
 * O que a tela e o MCP fazem com a fatura do cartao. Quem fez fica no registro de atividades. Com `simular` (a previa do
 * MCP) tudo acontece dentro da transacao e volta atras: a previa recusa pelas mesmas regras e mostra a fatura como ficaria.
 */

class FimDaSimulacao extends Error {}

/** Roda `corpo`, que devolve `{ ok, faturaId }`; `fatura` e ela depois da mudanca e `conta`, a conta `mostrar(resultado)`. */
async function agir(contaId, corpo, { hoje, simular, mostrar = () => contaId }) {
  let simulado = null;
  try {
    const resultado = await comContaAPagarTravada(contaId, async (tx, conta) => {
      const feito = await corpo(tx, conta);
      if (!feito.ok) return feito;
      const ler = async (id) => contaAPagarParaTela(await tx.contaAPagar.findUniqueOrThrow({ where: { id } }), hoje);
      const comFatura = { ...feito, fatura: await ler(feito.faturaId) };
      if (!simular) return comFatura;
      simulado = { ...comFatura, conta: await ler(mostrar(feito)) };
      throw new FimDaSimulacao();
    });
    return resultado.ok ? { ...resultado, conta: await contaGravada(mostrar(resultado), hoje) } : resultado;
  } catch (erro) {
    if (erro instanceof FimDaSimulacao) return simulado;
    throw erro;
  }
}

/** Tira a compra da fatura: ela volta a ser paga sozinha, no vencimento dela. */
export function tirarContaDaFatura(contaId, { hoje = hojeEmSaoPaulo(), simular } = {}) {
  return agir(contaId, async (tx, conta) => ({ ...(await tirarDaFatura(tx, contaId)), faturaId: conta.faturaId }), { hoje, simular });
}

/** O Desfazer do "Tirar": volta a fatura do mesmo mes, menos se ela foi paga nesse meio tempo. */
export function devolverContaAFatura(contaId, { hoje = hojeEmSaoPaulo(), simular } = {}) {
  return agir(contaId, async (tx, conta) => {
    const foiTirada = conta.origem !== "FATURA" && conta.cartaoId && conta.mesDaFatura && !conta.faturaId;
    if (!foiTirada) return recusa("A conta não foi tirada de uma fatura.");
    const paga = await tx.contaAPagar.count({ where: { origem: "FATURA", cartaoId: conta.cartaoId, mesDaFatura: conta.mesDaFatura, status: "QUITADA" } });
    if (paga > 0) return recusa("A fatura já está paga.");
    return entrarNaFaturaDoMes(tx, contaId, await tx.cartaoDeCredito.findUniqueOrThrow({ where: { id: conta.cartaoId } }), conta.mesDaFatura);
  }, { hoje, simular });
}

/** Linha que nao e compra (anuidade, IOF, estorno); negativo abate da fatura. Devolve a fatura e o id do ajuste. */
export async function ajustarFatura(faturaId, { descricao, valor, categoriaId = "taxas" }, quem, { hoje = hojeEmSaoPaulo(), simular } = {}) {
  const { ok, erros } = validarAjuste({ descricao, valor, categoriaId });
  if (!ok) return { ok: false, erro: Object.values(erros)[0], erros };
  const naCategoria = await erroDaCategoria(categoriaId);
  if (naCategoria) return { ok: false, erro: naCategoria, erros: { categoriaId: naCategoria } };
  return agir(faturaId, async (tx, fatura) => {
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
    return { ok: true, faturaId, ajusteId: id };
  }, { hoje, simular });
}

/** Apaga de vez: o ajuste e uma linha digitada, nunca um pagamento. */
export function excluirAjusteDaFatura(contaId, { hoje = hojeEmSaoPaulo(), simular } = {}) {
  return agir(contaId, async (tx, conta) => {
    if (conta.origem !== "AJUSTE") return recusa("Só o ajuste pode ser excluído.");
    if (conta.status === "QUITADA") return recusa("A fatura já está paga.");
    await tx.contaAPagar.delete({ where: { id: contaId } });
    await refazerFatura(tx, conta.faturaId);
    return { ok: true, faturaId: conta.faturaId };
  }, { hoje, simular, mostrar: ({ faturaId }) => faturaId });
}
