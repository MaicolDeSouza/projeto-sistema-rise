import { z } from "zod";

import { listarContasBancarias } from "@/lib/financeiro/banco";
import { listarCartoes } from "@/lib/financeiro/pagar/cartoes";
import { FORMA_NA_CONTA } from "@/lib/financeiro/pagar/doSiteRegras";
import { ErroDeFerramenta } from "@/lib/riseAi/ferramentas/erro";

/** Cartao, conta bancaria e "como foi paga" pelo NOME: o que Contas a pagar e Compras usam no MCP. */

export const chave = (nome) => String(nome ?? "").trim().toLocaleLowerCase("pt-BR");

export function naoAchou(oQue, nome, opcoes, { feminino = true } = {}) {
  const [encontrado, as] = feminino ? ["encontrada", "As"] : ["encontrado", "Os"];
  const nomes = opcoes.map((opcao) => opcao.nome).join(", ");
  throw new ErroDeFerramenta(`${oQue} "${nome}" não ${encontrado}. ${nomes ? `${as} que existem: ${nomes}.` : ""}`.trim());
}

/** O cartao pelo nome, tambem o desativado: quem grava e que o recusa, dizendo por que. */
export async function acharCartao(nome) {
  if (!nome) return null;
  const todos = await listarCartoes();
  return todos.find((cartao) => chave(cartao.nome) === chave(nome)) ?? naoAchou("Cartão", nome, todos.filter(({ ativo }) => ativo), { feminino: false });
}

export async function acharContaBancaria(nome) {
  if (!nome) return null;
  const ativas = await listarContasBancarias({ soAtivas: true });
  return ativas.find((banco) => chave(banco.nome) === chave(nome)) ?? naoAchou("Conta bancária", nome, ativas);
}

export const CARTAO = z.string().trim().min(1).max(100).describe("Cartão de crédito, pelo nome (veja em lerConfiguracaoDoAPagar)");
const FORMA_DO_SITE = "CARTAO entra na fatura do cartão; PIX_OU_SALDO já nasce paga";
const COM_QUE = {
  cartao: CARTAO.optional().describe("Obrigatório com CARTAO, pelo nome"),
  contaBancaria: z.string().trim().max(100).optional().describe("Obrigatória com PIX_OU_SALDO, pelo nome"),
};
export const PADRAO_DO_SITE = z.object({ forma: z.enum(["CARTAO", "PIX_OU_SALDO"]).describe(FORMA_DO_SITE), ...COM_QUE });
export const COMO_FOI_PAGA = { forma: z.enum(["CARTAO", "PIX_OU_SALDO", "PADRAO"]).describe(`${FORMA_DO_SITE}; PADRAO volta ao padrão do site`), ...COM_QUE };

/** O que a pessoa disse, com os ids que a gravacao usa. */
export async function escolhaDoSite({ forma, cartao, contaBancaria }) {
  if (forma === "CARTAO") return { forma, cartaoId: (await acharCartao(cartao))?.id ?? null };
  if (forma === "PIX_OU_SALDO") return { forma, contaBancariaId: (await acharContaBancaria(contaBancaria))?.id ?? null };
  return { forma: null };
}

/** `{ forma, cartaoId, contaBancariaId }` por extenso; null = sem escolha. */
export async function escolhaPorExtenso(escolha) {
  if (!escolha?.forma) return null;
  const nomeEm = (lista, id) => lista.find((item) => item.id === id)?.nome ?? null;
  return {
    forma: FORMA_NA_CONTA[escolha.forma],
    cartao: escolha.cartaoId ? nomeEm(await listarCartoes(), escolha.cartaoId) : null,
    contaBancaria: escolha.contaBancariaId ? nomeEm(await listarContasBancarias(), escolha.contaBancariaId) : null,
  };
}
