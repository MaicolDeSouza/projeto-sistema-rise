import { hojeEmSaoPaulo } from "../../propostas/regras.js";
import { centavos, diaDe } from "../regras.js";

/**
 * A conta que uma compra de site (AliExpress, Mercado Livre) DEVERIA ter (spec 2026-12-25-contas-a-pagar-design.md, secao
 * 6.3). So contas, sem banco: quem compara com a gravada e escreve e `doSite.js`.
 */

/** Origem do pedido -> a coluna do padrao do site na configuracao. */
export const PADRAO_DA_ORIGEM = { ALIEXPRESS: "padraoAliExpress", MERCADO_LIVRE: "padraoMercadoLivre" };
/** Origem do pedido -> a chave do site na tela e nas acoes. */
export const SITE_DA_ORIGEM = { ALIEXPRESS: "aliexpress", MERCADO_LIVRE: "mercadoLivre" };
export const FORMA_NA_CONTA = { CARTAO: "Cartão", PIX_OU_SALDO: "Pix ou saldo" };

const GERAM_CONTA = new Set(["ENVIADO", "PARCIAL", "FINALIZADO"]);
const SEM_PADRAO = { tipo: "semPadrao", texto: "Diga como esta compra foi paga." };
const NADA = { gera: false, cancelar: false, conta: null };

const comoForma = (forma, { cartaoId, contaBancariaId }) => {
  if (forma === "CARTAO" && cartaoId) return { tipo: "CARTAO", cartaoId };
  return forma === "PIX_OU_SALDO" ? { tipo: "PIX_OU_SALDO", contaBancariaId: contaBancariaId ?? null } : null;
};

/** Como o dono disse que ESTA compra foi paga; null = vale o padrao do site. */
export function formaEscolhida({ parcelasDoPagamento = [] }) {
  const linha = parcelasDoPagamento.find(({ parcela }) => parcela === 1);
  return linha ? comoForma(linha.formaDoSite, linha) : null;
}

/**
 * O valor e o que o site cobrou (`totalInformado`), nunca a soma dos itens: cupom e imposto so aparecem no total.
 * `acompanhado` = ja existe conta viva, e o corte nao a abandona.
 */
export function contaEsperadaDoSite(pedido, { config, acompanhado }) {
  const { origem, status, aliexpress } = pedido;
  const coluna = PADRAO_DA_ORIGEM[origem];
  if (!coluna || !aliexpress) return NADA;
  if (status === "CANCELADO" || aliexpress.canceladoNoAliExpressEm) return { ...NADA, cancelar: true };

  const vencimento = hojeEmSaoPaulo(new Date(aliexpress.dataDoPedido));
  const desde = diaDe(config?.desde);
  const valor = centavos(aliexpress.totalInformado) / 100;
  if (!GERAM_CONTA.has(status) || valor <= 0 || !(acompanhado || (desde && vencimento >= desde))) return NADA;

  const padrao = config?.[coluna];
  const forma = formaEscolhida(pedido) ?? (padrao ? comoForma(padrao.forma, padrao) : null);
  return {
    gera: true,
    cancelar: false,
    conta: {
      valor,
      vencimento,
      descricao: [aliexpress.loja, aliexpress.externoId].filter(Boolean).join(" · "),
      categoriaId: pedido.fornecedor?.categoriaDeDespesaId ?? "mercadoria",
      forma,
      aviso: forma ? null : SEM_PADRAO,
    },
  };
}
