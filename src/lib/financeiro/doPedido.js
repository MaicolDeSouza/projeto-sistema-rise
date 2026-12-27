import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import { emDinheiro } from "@/lib/dinheiro";
import { CONTA_DO_MERCADO_PAGO, CONTA_DO_PAGALI, centavos, contaEncerrada, statusPeloRecebido } from "@/lib/financeiro/regras";
import { pagoEmNoHistoricoDaLI } from "@/lib/pedidos/despacho";
import { pagamentoQueVale } from "@/lib/pedidos/pagamentoCombinado";
import { taxaCobradaNaLI } from "@/lib/pedidos/lucro";
import { dinheiro, texto } from "@/lib/pedidos/normalizado";
import { formaDoPagamentoLI } from "@/lib/pedidos/pagamentoLI";
import { STATUS } from "@/lib/pedidos/status";
import { dataBR, dataISO, hojeEmSaoPaulo, somarDias } from "@/lib/propostas/regras";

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
  extrasDoRise: true,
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
  // O pagamento combinado depois da nota passa na frente das parcelas do Bling.
  const parcelas = lista(pagamentoQueVale(pedido));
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

/** O dinheiro esta so preso: pela marca do pedido (rotina das reclamacoes) ou pelo Mercado Pago, que as vezes sabe antes. */
const emMediacao = (pedido) => Boolean(pedido.emMediacao || pedido.mercadoPago?.emMediacao);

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
  // O resumo marca "estornado" tambem no pagamento em mediacao, e ali o dinheiro so esta preso: a conta espera o fim dela.
  const estornado = Boolean(mp?.estornado) && !emMediacao(pedido);
  // Resumo gravado antes de 25/12/2026 nao tem o campo: vale como estorno total.
  const parcial = mp?.estornoParcial === true;
  return {
    valor: Math.max(0, dinheiro(credito ? credito.liquido : semCredito)),
    vencimento,
    // O pedido traz tambem as tentativas recusadas de cartao.
    forma: texto((pagamentos.find((p) => p?.status === "approved") ?? pagamentos[0])?.forma),
    quitar: credito?.liberado ? { data: vencimento, contaBancariaId: CONTA_DO_MERCADO_PAGO } : null,
    estornada: estornado && !parcial,
    estornoParcial: estornado && parcial,
  };
}

// Onde o dinheiro da Loja Integrada cai, por quem o recebeu (`pagamentoLI.js`).
const CONTA_DO_INTERMEDIARIO = { PAGALI: CONTA_DO_PAGALI, MERCADO_PAGO: CONTA_DO_MERCADO_PAGO };

/**
 * Loja Integrada: uma conta por venda. Com o credito lido no Pagali (Pix) ou no Mercado Pago (cartao), o liquido, o dia e a
 * baixa sao os dele. Sem ele, o que foi pago menos a taxa cadastrada do meio de pagamento, no dia do repasse, a espera do dono.
 */
function daLojaIntegrada(pedido, diaDaVenda, { taxasLI, repasseLI }) {
  const pagamento = lista(pedido.pagamento)[0];
  // As mesmas chaves das Taxas de venda ("pix", "boleto", "cartao_credito").
  const tipo = pagamento?.tipo ?? pagamento?.forma ?? null;
  const pagoEm = pagoEmNoHistoricoDaLI(pedido.historico);
  const prazo = Math.trunc(Number(repasseLI?.[formaDoPagamentoLI(tipo) ?? String(tipo ?? "").toLowerCase()])) || 0;
  const lido = pedido.mercadoPago;
  const contaBancariaId = CONTA_DO_INTERMEDIARIO[lido?.origem];
  const credito = contaBancariaId && !lido.estornado && Number(lido.liquido) > 0 && lido.liberacao ? lido : null;
  const vencimento = credito ? diaEmSaoPaulo(credito.liberacao) : somarDias(pagoEm ? diaEmSaoPaulo(pagoEm) : diaDaVenda, prazo);
  return {
    valor: dinheiro(credito ? credito.liquido : Number(pedido.total) - (taxaCobradaNaLI(taxasLI, tipo, pedido.total) ?? 0)),
    vencimento,
    forma: texto(pagamento?.forma),
    quitar: credito?.liberado ? { data: vencimento, contaBancariaId } : null,
    // O estorno na LI nunca foi medido (25/12/2026): total ou parcial, so avisa, e o dono decide.
    estornoParcial: Boolean(lido?.estornado) && !emMediacao(pedido),
  };
}

const descricaoDaVenda = (numeroDaVenda, oc) => `Venda ${numeroDaVenda}${oc ? ` · OC ${oc}` : ""}`;

/**
 * As contas que uma venda deveria ter agora. Pura: quem compara com as gravadas e escreve e a sincronizacao.
 *
 * `pedido` e a linha do banco com os campos de `SELECT_DO_PEDIDO` (Decimal e Date como o Prisma os da). `oc` e a ordem de
 * compra do cliente: ela NAO e coluna do pedido, mora na proposta que o gerou (`PropostaParaCliente.ocCliente`, pelo
 * `pedidoDeVendaBlingId`). `taxasLI` e o `ConfigCanal.taxas` da Loja Integrada e `config` a linha de `ConfigFinanceira`.
 *
 * `gera: false` com `cancelar: false` quer dizer "nao mexa em nada" (nao paga, antes do corte), e nao que as gravadas devam
 * sair. `gera: true` sem contas e a venda que vale zero: a conta aberta que existir sobrou. `estornada: true` pede o
 * cancelamento da conta que existir, nunca a criacao de uma; `estornoParcial: true` pede so o aviso.
 *
 * @returns {{ gera: boolean, cancelar: boolean, contas: { parcela: number, parcelas: number, grupo: string, valor: number,
 *   vencimento: string, forma: string|null, descricao: string, quitar: { data: string, contaBancariaId: string }|null,
 *   estornada: boolean, estornoParcial: boolean }[] }}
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

  const descricao = descricaoDaVenda(pedido.numeroDaVenda, texto(oc));
  const contas = esperadas
    // Conta de zero nao se recebe; a estornada fica, porque e ela que manda cancelar (ou avisar) a conta gravada.
    .filter((conta) => conta.valor > 0 || conta.estornada || conta.estornoParcial)
    .map(({ parcela = 1, parcelas = 1, valor, vencimento, forma, quitar = null, estornada = false, estornoParcial = false }) => ({
      parcela, parcelas, grupo, valor, vencimento, forma, descricao, quitar, estornada, estornoParcial,
    }));
  return { gera: true, cancelar: false, contas };
}

// ---- Sincronizar com o banco (secao 6) ----

const SEM_NOME = "Sem nome";
const DO_SISTEMA = "sistema";

// `carrinhoJuntado` so marca a conta que veio de outra venda; os demais nascem e somem conforme a venda e o Mercado Pago.
const TEXTO_DO_AVISO = {
  vendaCancelada: "Venda cancelada com valor recebido: devolver ao cliente",
  // No Mercado Livre quem devolve e ele: mandar o dono pagar o cliente seria pagar duas vezes.
  devolvidaML: "Venda cancelada ou devolvida: o Mercado Livre devolve ao cliente. Confira o estorno no Mercado Pago.",
  estornado: "Estornado pelo Mercado Pago",
  estornoParcial: "Estorno parcial no Mercado Pago: confira o valor",
  estornoDaLI: "Estorno na Loja Integrada: confira o valor",
  canceladaComEstorno: "Venda cancelada e com estorno: confira se o dinheiro já voltou ao cliente",
  parcelaSobrou: "A venda mudou: esta parcela não existe mais",
  carrinhoJuntado: "Recebida antes de os pedidos do carrinho virarem uma venda só",
};

const textoDoEstornoParcial = (pedido) => TEXTO_DO_AVISO[pedido.origem === "LOJA_INTEGRADA" ? "estornoDaLI" : "estornoParcial"];

const colunaDate = (dia) => new Date(`${dia}T00:00:00Z`);
const temBaixa = (conta) => conta.baixas.length > 0;
const somaDe = (linhas) => linhas.reduce((soma, linha) => soma + centavos(linha.valor), 0);

const COMPARAR = {
  valor: centavos,
  valorBaixado: centavos,
  valorDaVenda: (valor) => (valor === null ? null : centavos(valor)),
  vencimento: dataISO,
  vencimentoOriginal: dataISO,
  quitadaEm: (instante) => (instante ? new Date(instante).getTime() : null),
  // Sem o `em`: o mesmo aviso a cada leitura nao e uma mudanca, e o que fica e a data do primeiro.
  aviso: (aviso) => (aviso ? `${aviso.tipo}|${aviso.texto}` : null),
};

/** So os campos que mudam de verdade: sem diferenca nao ha `update`, e o `atualizadoEm` nao sobe a cada leitura. */
function diferencas(conta, dados) {
  return Object.fromEntries(
    Object.entries(dados).filter(([campo, novo]) => {
      const como = COMPARAR[campo] ?? ((valor) => valor ?? null);
      return como(novo) !== como(conta[campo]);
    }),
  );
}

/** Quem paga: o cliente vinculado ou, sem ele, o nome que veio no pedido (como a lista de Vendas mostra). */
function quemPaga(pedido, conta = null) {
  // Cliente apagado do cadastro: o nome copiado na conta e tudo o que resta dele.
  if (conta && !pedido.clienteId && conta.nomeDaPessoa !== SEM_NOME) return {};
  return { clienteId: pedido.clienteId, nomeDaPessoa: pedido.cliente?.nome ?? texto(pedido.nomeDoComprador) ?? SEM_NOME };
}

/**
 * O que mudou NA VENDA desde a ultima vez em que a conta a acompanhou; null = nada. So importa na conta que nao se mexe mais
 * (recebida ou editada pelo dono), e a comparacao e com a base guardada (`valorDaVenda` e `vencimentoOriginal`), nunca com o
 * valor e o vencimento da conta: o que o dono trocou nao e mudanca da venda.
 */
function oQueMudou(conta, esperada, status) {
  if (centavos(conta.valorDaVenda) !== centavos(esperada.valor)) return `A venda mudou: parcela de ${emDinheiro(Number(conta.valorDaVenda))} para ${emDinheiro(esperada.valor)}`;
  // O vencimento so na conta a prazo e ainda nao recebida: no ML e na LI a data e a do intermediario, e anda sozinha ate o
  // dinheiro cair.
  const antes = dataISO(conta.vencimentoOriginal);
  if (conta.grupo !== "A_PRAZO" || status === "QUITADA" || antes === esperada.vencimento) return null;
  return `A venda mudou: vencimento de ${dataBR(antes)} para ${dataBR(esperada.vencimento)}`;
}

/** A OC mora na proposta que gerou o pedido do Bling ou no rascunho de venda (o da ultima edicao vale mais). */
async function ordemDeCompraDaVenda(tx, pedido) {
  if (pedido.origem !== "BLING") return null;
  const rascunho = await tx.rascunhoDeVenda.findFirst({ where: { blingPedidoId: pedido.idExterno, desfeitoEm: null }, orderBy: { numero: "desc" }, select: { ocCliente: true } });
  if (texto(rascunho?.ocCliente)) return texto(rascunho.ocCliente);
  const proposta = await tx.propostaParaCliente.findFirst({ where: { pedidoDeVendaBlingId: pedido.idExterno }, select: { ocCliente: true } });
  return texto(proposta?.ocCliente);
}

/**
 * Decide, sem escrever, o que muda nas contas da venda. `mudancas` leva os campos novos de cada conta viva; `quitadas` as que
 * o Mercado Pago ja pagou (conta viva ou esperada -> `quitar`); `desfeitas` as baixas automaticas que o estorno derruba.
 */
function planejar(pedido, contas, esperado, agora) {
  const vivas = contas.filter((conta) => conta.status !== "CANCELADA");
  const mudancas = new Map(vivas.map((conta) => [conta, quemPaga(pedido, conta)]));
  const plano = { mudancas, criar: [], quitadas: new Map(), desfeitas: [] };
  if (!esperado || (!esperado.gera && !esperado.cancelar)) return plano;

  const mudar = (conta, dados) => Object.assign(mudancas.get(conta), dados);
  const avisar = (conta, tipo, frase = TEXTO_DO_AVISO[tipo]) => mudar(conta, { aviso: { tipo, texto: frase, em: agora.toISOString() } });
  const cancelar = (conta) => mudar(conta, { status: "CANCELADA", aviso: null });
  // A venda (ou a parcela) acabou com dinheiro ja recebido: a conta fica como recebida, com o aviso. Aberta, o que falta dela
  // seria cobrado todo dia de quem nao deve mais nada.
  const encerrar = (conta, tipo, frase) => {
    mudar(conta, { status: "QUITADA", quitadaEm: conta.quitadaEm ?? agora });
    avisar(conta, tipo, frase);
  };
  const estornar = (conta) => {
    const aMao = conta.baixas.filter((baixa) => !baixa.automatica);
    plano.desfeitas.push(...conta.baixas.filter((baixa) => baixa.automatica).map((baixa) => baixa.id));
    const recebido = somaDe(aMao);
    mudar(conta, { valorBaixado: recebido / 100 });
    // Com dinheiro anotado pelo dono a conta nao some: o aviso diz o que houve e ele decide.
    if (recebido > 0) return encerrar(conta, "estornado");
    mudar(conta, { status: "CANCELADA", quitadaEm: null });
    avisar(conta, "estornado");
  };
  // Quanto do credito do Mercado Pago ainda nao virou baixa em conta nenhuma da venda (o recebido a mao numa conta do ML e o
  // mesmo dinheiro). A baixa automatica para aqui: sem o teto, uma conta que valesse mais que o credito registraria dinheiro
  // que nunca entrou.
  let creditoLivre = 0;
  const statusDe = (conta) => mudancas.get(conta)?.status ?? conta.status;
  const quitar = (conta, comoQuitar) => {
    if (!comoQuitar || statusDe(conta) === "QUITADA") return;
    const recebido = somaDe(conta.baixas ?? []);
    const falta = Math.max(0, centavos(mudancas.get(conta)?.valor ?? conta.valor) - recebido);
    const entra = Math.min(falta, Math.max(0, creditoLivre));
    if (falta > 0 && entra === 0) return;
    creditoLivre -= entra;
    plano.quitadas.set(conta, { ...comoQuitar, entra: entra / 100, valorBaixado: (recebido + entra) / 100, status: entra === falta ? "QUITADA" : "PARCIAL" });
  };

  if (esperado.cancelar) {
    // Devolvida ou cancelada depois de o Mercado Pago tirar o dinheiro: nao ha o que devolver nem o que conferir.
    const doML = pedido.origem === "MERCADO_LIVRE";
    const estornado = doML && pedido.mercadoPago?.estornado && pedido.mercadoPago.estornoParcial !== true;
    // Na LI, "devolver ao cliente" com o estorno ja feito seria pagar duas vezes.
    const frase = !doML && pedido.mercadoPago?.estornado ? TEXTO_DO_AVISO.canceladaComEstorno : undefined;
    for (const conta of vivas) {
      if (!temBaixa(conta)) cancelar(conta);
      else if (estornado) estornar(conta);
      else encerrar(conta, doML ? "devolvidaML" : "vendaCancelada", frase);
    }
    return plano;
  }

  // A venda vale de novo: a conta encerrada volta a cobrar o que falta. O que ainda nao valer mais e encerrado outra vez abaixo.
  for (const conta of vivas.filter(contaEncerrada)) {
    const status = statusPeloRecebido({ valor: conta.valor, valorBaixado: somaDe(conta.baixas) / 100 });
    mudar(conta, { status, quitadaEm: status === "QUITADA" ? conta.quitadaEm : null, aviso: null });
  }

  // O ML tem UMA conta por venda, a parcela 1. As outras so existem por `moverContasDoCarrinho`: dinheiro que entrou, em
  // qualquer das vendas, antes de os pedidos do carrinho virarem uma so. Ele ja faz parte do credito do carrinho, entao sai da
  // parcela 1.
  const doCarrinho = pedido.origem === "MERCADO_LIVRE" ? vivas.filter((conta) => conta.parcela > 1 && temBaixa(conta)) : [];
  const jaContado = somaDe(doCarrinho);
  const tratadas = new Set(doCarrinho);
  const canceladasAMao = new Set(contas.filter((conta) => conta.canceladaAMao && conta.status === "CANCELADA").map((conta) => conta.parcela));

  for (const doPedido of esperado.contas) {
    creditoLivre = centavos(doPedido.valor) - vivas.reduce((soma, conta) => soma + somaDe(conta.baixas), 0);
    const esperada = { ...doPedido, valor: Math.max(0, centavos(doPedido.valor) - jaContado) / 100 };

    for (const conta of doCarrinho) {
      if (esperada.estornada) estornar(conta);
      else if (esperada.estornoParcial) avisar(conta, "estornoParcial");
      else {
        if (conta.aviso) avisar(conta, "carrinhoJuntado");
        quitar(conta, esperada.quitar);
      }
    }

    const conta = vivas.find((viva) => viva.parcela === esperada.parcela);
    if (!conta) {
      if (esperada.valor === 0 || esperada.estornada || canceladasAMao.has(esperada.parcela)) continue;
      plano.criar.push(esperada);
      quitar(esperada, esperada.quitar);
      continue;
    }
    tratadas.add(conta);
    if (esperada.estornada) estornar(conta);
    else if (esperada.estornoParcial) avisar(conta, "estornoParcial", textoDoEstornoParcial(pedido));
    else if (esperada.valor === 0 && !temBaixa(conta)) cancelar(conta);
    else {
      const { valor, vencimento, forma, parcelas } = esperada;
      const base = { valorDaVenda: valor, vencimentoOriginal: vencimento, aviso: null };
      // No ML o valor e sempre o que o Mercado Pago credita, e o dono so edita o vencimento: a conta segue o liquido enquanto
      // nada entrou e, liberado o dinheiro, fecha nele (o que ja se recebeu a mao faz parte).
      // A da LI entra na mesma regra quando o dinheiro caiu; antes disso o dono pode ter trocado o valor, e fica o dele.
      const doCredito = (conta.grupo === "MERCADO_LIVRE" || (conta.grupo === "LOJA_INTEGRADA" && esperada.quitar)) && statusDe(conta) !== "QUITADA";
      const fechaNoCredito = doCredito && esperada.quitar && valor > 0 && somaDe(conta.baixas) <= centavos(valor);
      if (!temBaixa(conta) && !conta.editadaAMao) mudar(conta, { ...base, valor, vencimento, forma, parcelas });
      else if (fechaNoCredito || (doCredito && !temBaixa(conta))) mudar(conta, { ...base, valor, forma, parcelas });
      // O total de parcelas ("1/2") e so leitura: acompanha a venda mesmo na conta que nao se mexe mais.
      else if (conta.valorDaVenda === null) mudar(conta, { ...base, parcelas });
      else {
        mudar(conta, { parcelas });
        const mudou = oQueMudou(conta, esperada, statusDe(conta));
        if (mudou) avisar(conta, "vendaMudou", mudou);
        else mudar(conta, { aviso: null });
      }
      if (esperada.valor > 0) quitar(conta, esperada.quitar);
    }
  }

  for (const conta of vivas) {
    if (tratadas.has(conta)) continue;
    if (temBaixa(conta)) encerrar(conta, "parcelaSobrou");
    else cancelar(conta);
  }
  return plano;
}

/** A baixa que o Mercado Pago ou o Pagali deu, na conta bancaria dele. */
const baixaAutomatica = (forma, { entra, data, contaBancariaId }) => ({ valor: entra, data: colunaDate(data), forma, contaBancariaId, automatica: true, criadoPor: DO_SISTEMA });
const comoFica = ({ status, valorBaixado }, agora) => ({ status, valorBaixado, quitadaEm: status === "QUITADA" ? agora : null });

const CAMPOS_DA_VENDA = ["valor", "valorDaVenda", "vencimento", "vencimentoOriginal", "forma", "parcelas", "clienteId", "nomeDaPessoa"];

async function sincronizar(tx, pedidoId, { agora = new Date(), config, taxasLI } = {}) {
  const resultado = { criadas: 0, atualizadas: 0, canceladas: 0, quitadas: 0, avisos: 0 };
  const pedido = await tx.pedidoDeVenda.findUnique({
    where: { id: pedidoId },
    select: {
      ...SELECT_DO_PEDIDO,
      id: true,
      idExterno: true,
      clienteId: true,
      nomeDoComprador: true,
      cliente: { select: { nome: true } },
      contasFinanceiras: { where: { origem: "VENDA" }, orderBy: { numero: "asc" }, include: { baixas: { where: { desfeitaEm: null } } } },
    },
  });
  if (!pedido) return resultado;

  const contas = pedido.contasFinanceiras;
  // Em mediacao o dinheiro esta so preso: a conta gravada espera o fim dela (so quem paga acompanha a venda).
  const parada = emMediacao(pedido) && contas.some((conta) => conta.status !== "CANCELADA");
  let esperado = null;
  if (!parada) {
    // A venda a prazo nao usa nenhuma das duas, e e a maioria das leituras do Bling.
    const daConfig = config !== undefined ? config : pedido.origem === "BLING" ? null : await tx.configFinanceira.findUnique({ where: { id: "financeiro" } });
    const taxas = pedido.origem !== "LOJA_INTEGRADA" ? null : taxasLI !== undefined ? taxasLI : (await tx.configCanal.findUnique({ where: { canal: "LOJA_INTEGRADA" }, select: { taxas: true } }))?.taxas;
    esperado = contasEsperadasDoPedido(pedido, { config: daConfig, taxasLI: taxas });
  }
  const plano = planejar(pedido, contas, esperado, agora);

  if (plano.desfeitas.length > 0) {
    await tx.baixaDeConta.updateMany({ where: { id: { in: plano.desfeitas } }, data: { desfeitaEm: agora, desfeitaPor: DO_SISTEMA } });
  }

  for (const [conta, dados] of plano.mudancas) {
    const comoQuitar = plano.quitadas.get(conta);
    const mudou = diferencas(conta, comoQuitar ? { ...dados, ...comoFica(comoQuitar, agora) } : dados);
    if (Object.keys(mudou).length === 0) continue;
    if (mudou.status === "CANCELADA") resultado.canceladas += 1;
    if (mudou.status === "QUITADA") resultado.quitadas += 1;
    if (mudou.aviso) resultado.avisos += 1;
    if (CAMPOS_DA_VENDA.some((campo) => campo in mudou)) resultado.atualizadas += 1;

    const data = { ...mudou };
    if (data.aviso === null) data.aviso = Prisma.DbNull;
    for (const campo of ["vencimento", "vencimentoOriginal"]) if (data[campo]) data[campo] = colunaDate(data[campo]);
    if (comoQuitar?.entra > 0) data.baixas = { create: baixaAutomatica(dados.forma ?? conta.forma, comoQuitar) };
    await tx.contaFinanceira.update({ where: { id: conta.id }, data });
  }

  // A OC so entra na descricao de conta nova: lida aqui, nao custa nada nas releituras.
  const oc = plano.criar.length > 0 ? await ordemDeCompraDaVenda(tx, pedido) : null;
  for (const esperada of plano.criar) {
    const { parcela, parcelas, grupo, valor, forma } = esperada;
    const vencimento = colunaDate(esperada.vencimento);
    const comoQuitar = plano.quitadas.get(esperada);
    await tx.contaFinanceira.create({
      data: {
        tipo: "RECEBER",
        origem: "VENDA",
        ...quemPaga(pedido),
        pedidoId: pedido.id,
        descricao: descricaoDaVenda(pedido.numeroDaVenda, oc),
        parcela,
        parcelas,
        grupo,
        valor,
        valorDaVenda: valor,
        forma,
        vencimento,
        vencimentoOriginal: vencimento,
        ...(comoQuitar && { ...comoFica(comoQuitar, agora), baixas: { create: baixaAutomatica(forma, comoQuitar) } }),
        ...(esperada.estornoParcial && { aviso: { tipo: "estornoParcial", texto: textoDoEstornoParcial(pedido), em: agora.toISOString() } }),
      },
    });
    resultado.criadas += 1;
    if (comoQuitar) resultado.quitadas += 1;
    if (esperada.estornoParcial) resultado.avisos += 1;
  }
  return resultado;
}

/**
 * Deixa as contas a receber iguais ao que a venda diz agora; repetir nao escreve nada. Nunca apaga conta nem baixa.
 *
 * Com `tx`, roda dentro da transacao SERIALIZAVEL de quem grava o pedido (o conflito com outra leitura ou com uma baixa volta
 * como erro e a transacao se repete). Sem ele, abre a propria e trava a venda e depois as contas dela, a mesma ordem de quem
 * grava o pedido: duas chamadas juntas viram uma depois da outra.
 *
 * `config` (linha de `ConfigFinanceira`) e `taxasLI` (`ConfigCanal.taxas` da LI) sao lidas do banco quando nao vem.
 *
 * @returns {Promise<{ criadas: number, atualizadas: number, canceladas: number, quitadas: number, avisos: number }>}
 */
export async function sincronizarContasDoPedido(pedidoId, tx = prisma, opcoes = {}) {
  if (tx !== prisma) return sincronizar(tx, pedidoId, opcoes);
  return prisma.$transaction(async (propria) => {
    await propria.$queryRaw`SELECT id FROM "PedidoDeVenda" WHERE id = ${pedidoId} FOR UPDATE`;
    await propria.$queryRaw`SELECT id FROM "ContaFinanceira" WHERE "pedidoId" = ${pedidoId} ORDER BY id FOR UPDATE`;
    return sincronizar(propria, pedidoId, opcoes);
  });
}

/** Para quem muda a venda fora da leitura dela: a falha vai ao log e nao desfaz o que o operador ou a rotina acabou de fazer. */
export async function tentarSincronizarContas(pedidoId) {
  try {
    await sincronizarContasDoPedido(pedidoId);
  } catch (erro) {
    console.error(`[financeiro] contas da venda ${pedidoId}:`, erro?.message ?? erro);
  }
}

/**
 * As contas das vendas absorvidas por um carrinho do ML passam para a venda que fica, ANTES de as linhas absorvidas sairem.
 * A parcela 1 passa a ser a conta do CARRINHO: a sincronizacao a cria ou a atualiza pelo que falta dele. Por isso a conta
 * absorvida sem recebimento e cancelada, e a que ja recebeu fica viva numa parcela livre a partir do 2, com aviso, e tem o
 * valor descontado do carrinho.
 *
 * Vale tambem para a conta da venda que FICA (`deIds` pode ate vir vazio: o outro pedido nunca chegou ao Rise): recebida na
 * parcela 1, ela esconderia o dinheiro dos outros pedidos; cancelada a mao, impediria a conta do carrinho de nascer.
 */
export async function moverContasDoCarrinho(tx, deIds, paraId) {
  const contas = await tx.contaFinanceira.findMany({
    where: { pedidoId: { in: [...deIds, paraId] } },
    orderBy: { numero: "asc" },
    select: { id: true, pedidoId: true, parcela: true, status: true, valor: true, aviso: true, canceladaAMao: true, baixas: { where: { desfeitaEm: null }, select: { id: true, valor: true } } },
  });
  let parcela = Math.max(1, ...contas.filter((conta) => conta.pedidoId === paraId).map((conta) => conta.parcela));
  for (const conta of contas) {
    const viva = conta.status !== "CANCELADA";
    const ocupaOCarrinho = conta.parcela === 1 && (viva ? temBaixa(conta) : conta.canceladaAMao);
    if (conta.pedidoId === paraId && !ocupaOCarrinho) continue;
    parcela += 1;
    const data = { pedidoId: paraId, parcela, parcelas: parcela };
    if (viva) {
      if (temBaixa(conta)) {
        data.aviso = { tipo: "carrinhoJuntado", texto: TEXTO_DO_AVISO.carrinhoJuntado, em: new Date().toISOString() };
        // O aviso que a encerrava sai: sem reabrir, o que falta dela sumiria do carrinho. Cancelado ele, a sincronizacao encerra de novo.
        if (contaEncerrada(conta)) {
          data.status = statusPeloRecebido({ valor: conta.valor, valorBaixado: somaDe(conta.baixas) / 100 });
          if (data.status !== "QUITADA") data.quitadaEm = null;
        }
      } else Object.assign(data, { status: "CANCELADA", aviso: Prisma.DbNull });
    }
    await tx.contaFinanceira.update({ where: { id: conta.id }, data });
  }
}
