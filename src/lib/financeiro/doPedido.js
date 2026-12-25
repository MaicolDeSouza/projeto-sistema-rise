import { pagoEmNoHistoricoDaLI } from "@/lib/pedidos/despacho";
import { taxaCobradaNaLI } from "@/lib/pedidos/lucro";
import { dinheiro, texto } from "@/lib/pedidos/normalizado";
import { STATUS } from "@/lib/pedidos/status";
import { dataISO, hojeEmSaoPaulo, somarDias } from "@/lib/propostas/regras";

/**
 * As contas a receber de uma venda (spec 2026-12-25-contas-a-receber-design.md, secoes 4 e 6).
 */

/** O que `contasEsperadasDoPedido` le da linha de `PedidoDeVenda`; quem le o pedido espalha esta lista no `select`. */
export const SELECT_DO_PEDIDO = Object.freeze({
  origem: true,
  status: true,
  dataDaVenda: true,
  total: true,
  numeroDaVenda: true,
  pagamento: true,
  historico: true,
  mercadoPago: true,
  real: true,
  estimativa: true,
  emMediacao: true,
});

// A lista de STATUS esta na ordem da vida do pedido: de "PAGO" em diante, todos ja foram pagos (cancelado e devolvido
// saem antes, em `contasEsperadasDoPedido`).
const PAGO_EM_DIANTE = new Set(STATUS.slice(STATUS.indexOf("PAGO")));

const lista = (valor) => (Array.isArray(valor) ? valor : []);
const diaEmSaoPaulo = (instante) => hojeEmSaoPaulo(new Date(instante));

/** Bling: o cliente deve parcela a parcela, no vencimento dela. A soma das parcelas vale mais que o total do pedido. */
function doBling(pedido, diaDaVenda) {
  const parcelas = lista(pedido.pagamento);
  if (parcelas.length === 0) return [{ valor: dinheiro(pedido.total), vencimento: diaDaVenda, forma: null }];
  return parcelas.map((parcela, indice) => ({
    parcela: indice + 1,
    parcelas: parcelas.length,
    valor: dinheiro(parcela?.valor),
    // Ja vem como o dia da nota ("AAAA-MM-DD", sem fuso para converter); o "0000-00-00" do Bling chega nulo.
    vencimento: dataISO(parcela?.vencimento) ?? diaDaVenda,
    forma: texto(parcela?.forma),
  }));
}

/** Mercado Livre: uma conta so, do que o Mercado Pago credita. */
function doMercadoLivre(pedido, diaDaVenda) {
  const mp = pedido.mercadoPago;
  // Estornado, o que sobra aprovado e so o pagamento do frete: o liquido e a liberacao dele nao sao os da venda.
  const credito = mp && !mp.estornado && mp.liquido !== null && mp.liquido !== undefined ? mp : null;
  // Sem o credito lido, a mesma conta que a conferencia do Mercado Pago bate ao centavo (`conferirComMercadoPago`): parte
  // da receita, e nao do `total`, que leva o frete do comprador (o frete da loja ja vem com ele descontado).
  const parcelas = [pedido.real, pedido.estimativa].find((p) => Number(p?.receita) > 0);
  const semCredito = parcelas ? Number(parcelas.receita) - Number(parcelas.comissao ?? 0) - Number(parcelas.tarifaFixa ?? 0) - Number(parcelas.frete ?? 0) : pedido.total;
  const vencimento = credito?.liberacao ? diaEmSaoPaulo(credito.liberacao) : diaDaVenda;
  const pagamentos = lista(pedido.pagamento);
  return {
    valor: Math.max(0, dinheiro(credito ? credito.liquido : semCredito)),
    vencimento,
    // O pedido traz tambem as tentativas recusadas de cartao.
    forma: texto((pagamentos.find((p) => p?.status === "approved") ?? pagamentos[0])?.forma),
    quitar: credito?.liberado ? { data: vencimento, contaBancaria: "Mercado Pago" } : null,
    // O resumo marca "estornado" tambem no pagamento em mediacao, e ali o dinheiro so esta preso: a conta espera o fim dela.
    estornada: Boolean(mp?.estornado) && !pedido.emMediacao,
  };
}

/** Loja Integrada: uma conta por venda, do que foi pago menos a taxa do meio de pagamento, no dia do repasse. */
function daLojaIntegrada(pedido, diaDaVenda, { taxasLI, repasseLI }) {
  const pagamento = lista(pedido.pagamento)[0];
  // As mesmas chaves das Taxas de venda ("pix", "boleto", "cartao_credito").
  const tipo = pagamento?.tipo ?? pagamento?.forma ?? null;
  const pagoEm = pagoEmNoHistoricoDaLI(pedido.historico);
  const prazo = Math.trunc(Number(repasseLI?.[String(tipo ?? "").toLowerCase()])) || 0;
  return {
    valor: dinheiro(Number(pedido.total) - (taxaCobradaNaLI(taxasLI, tipo, pedido.total) ?? 0)),
    vencimento: somarDias(pagoEm ? diaEmSaoPaulo(pagoEm) : diaDaVenda, prazo),
    forma: texto(pagamento?.forma),
  };
}

/**
 * As contas que uma venda deveria ter agora. Pura: quem compara com as gravadas e escreve e a sincronizacao.
 *
 * `pedido` e a linha do banco com os campos de `SELECT_DO_PEDIDO` (Decimal e Date como o Prisma os da). `oc` e a ordem de
 * compra do cliente: ela NAO e coluna do pedido, mora na proposta que o gerou (`PropostaParaCliente.ocCliente`, pelo
 * `pedidoDeVendaBlingId`). `taxasLI` e o `ConfigCanal.taxas` da Loja Integrada e `config` a linha de `ConfigFinanceira`.
 *
 * `gera: false` com `cancelar: false` quer dizer "nenhuma conta a criar" (nao paga, antes do corte, valor zero), e nao que
 * as gravadas devam sair. `estornada: true` pede o cancelamento da conta que existir, nunca a criacao de uma.
 *
 * @returns {{ gera: boolean, cancelar: boolean, contas: { parcela: number, parcelas: number, grupo: string, valor: number,
 *   vencimento: string, forma: string|null, descricao: string, quitar: { data: string, contaBancaria: string }|null,
 *   estornada: boolean }[] }}
 */
export function contasEsperadasDoPedido(pedido, { taxasLI = null, config = null, oc = null } = {}) {
  const semConta = (cancelar = false) => ({ gera: false, cancelar, contas: [] });
  if (pedido.status === "CANCELADO" || pedido.status === "DEVOLVIDO") return semConta(true);

  const diaDaVenda = diaEmSaoPaulo(pedido.dataDaVenda);
  let grupo;
  let esperadas;
  if (pedido.origem === "BLING") {
    // A prazo gera antes do pagamento e sem corte de data: e a cobranca que o dono faz.
    grupo = "A_PRAZO";
    esperadas = doBling(pedido, diaDaVenda);
  } else {
    const desde = dataISO(config?.desde);
    if (!desde || diaDaVenda < desde || !PAGO_EM_DIANTE.has(pedido.status)) return semConta();
    grupo = pedido.origem;
    if (grupo === "MERCADO_LIVRE") esperadas = [doMercadoLivre(pedido, diaDaVenda)];
    else if (grupo === "LOJA_INTEGRADA") esperadas = [daLojaIntegrada(pedido, diaDaVenda, { taxasLI, repasseLI: config.repasseLI })];
    else return semConta();
  }

  const ordemDeCompra = texto(oc);
  const descricao = `Venda ${pedido.numeroDaVenda}${ordemDeCompra ? ` · OC ${ordemDeCompra}` : ""}`;
  const contas = esperadas
    // Conta de zero nao se recebe; a estornada fica, porque e ela que manda cancelar a conta gravada.
    .filter((conta) => conta.valor > 0 || conta.estornada)
    .map(({ parcela = 1, parcelas = 1, valor, vencimento, forma, quitar = null, estornada = false }) => ({ parcela, parcelas, grupo, valor, vencimento, forma, descricao, quitar, estornada }));
  return { gera: contas.length > 0, cancelar: false, contas };
}
