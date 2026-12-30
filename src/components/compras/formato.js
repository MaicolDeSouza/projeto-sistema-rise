import { lerDesconto, totaisDoPedido } from "@/lib/compras/regras";
import { formatoDeMoeda } from "@/lib/dinheiro";
import { parcelasDoPedido } from "@/lib/financeiro/pagar/parcelasDoPedido";
import { diasEntre, somarDias } from "@/lib/propostas/regras";

/**
 * Os campos do editor do pedido sao TEXTO (o operador digita "4,35"); estas funcoes passam do pedido do servidor para
 * o formulario e de volta, e fazem a conta dos totais enquanto se digita. A conta e a de regras.js, a mesma do PDF.
 */

export const moeda = formatoDeMoeda();
export const moedaUnitaria = formatoDeMoeda({ minimumFractionDigits: 2, maximumFractionDigits: 4 });

/** 4.35 -> "4,35"; null -> "". */
export function paraTexto(valor, casasMaximas = 2) {
  if (valor === null || valor === undefined || valor === "") return "";
  return Number(valor).toLocaleString("pt-BR", { minimumFractionDigits: 0, maximumFractionDigits: casasMaximas, useGrouping: false });
}

/** "4,35" -> 4.35; "" -> null; texto invalido -> null (o servidor recusa com a mensagem do campo). */
export function doTexto(texto) {
  const limpo = String(texto ?? "").trim();
  if (!limpo) return null;
  const numero = Number(limpo.includes(",") ? limpo.replace(/\./g, "").replace(",", ".") : limpo);
  return Number.isFinite(numero) ? numero : null;
}

export function textoDoDesconto(tipo, valor) {
  if (!valor) return "";
  return tipo === "PERCENTUAL" ? `${paraTexto(valor)}%` : paraTexto(valor);
}

/** O formulario a partir do pedido do servidor. */
export function formularioDoPedido(pedido) {
  return {
    itens: pedido.itens.map((item) => ({
      ...item,
      quantidade: String(item.quantidade),
      precoUnitario: paraTexto(item.precoUnitario, 4),
      ipiPercentual: paraTexto(item.ipiPercentual),
      prazoDias: item.prazoDias === null || item.prazoDias === undefined ? "" : String(item.prazoDias),
      fator: String(item.fator ?? 1),
    })),
    icmsSt: paraTexto(pedido.icmsSt),
    desconto: textoDoDesconto(pedido.descontoTipo, pedido.descontoValor),
    frete: paraTexto(pedido.frete),
    entrada: paraTexto(pedido.entrada),
    // So leitura: o imposto vem do AliExpress (importacao), a tela nao o edita.
    imposto: Number(pedido.imposto) || 0,
    formaPagamento: pedido.formaPagamento ?? null,
    parcelas: String(pedido.parcelas ?? 1),
    // Uma linha e em dias OU em data: `porData` diz qual, para a data ainda em branco nao virar prazo.
    parcelasDoPagamento: (pedido.parcelasDoPagamento ?? []).map((linha) => ({
      porData: Boolean(linha.vencimento),
      dias: linha.dias === null || linha.dias === undefined ? "" : String(linha.dias),
      vencimento: linha.vencimento ?? "",
      valor: paraTexto(linha.valor),
      cartaoId: linha.cartaoId ?? "",
    })),
    // A compra de site (AliExpress, Mercado Livre) nao tem parcelas aqui: o Salvar nem as manda.
    doSite: pedido.origem !== "RISE",
    transportadoraId: pedido.transportadoraId ?? "",
    transportadoraNome: pedido.transportadoraNome ?? "",
    fretePorConta: pedido.fretePorConta ?? "CIF",
    rastreio: pedido.rastreio ?? "",
    propostaNumero: pedido.propostaNumero ?? "",
    observacoes: pedido.observacoes ?? "",
    observacoesFornecedor: pedido.observacoesFornecedor ?? "",
    // O arquivo da proposta so muda no Salvar: o enviado espera no lote; o excluido so e riscado.
    propostaTemporaria: null,
    removerProposta: false,
  };
}

const linhasParaSalvar = (linhas) => linhas.map(({ dias, vencimento, valor, cartaoId }) => ({ dias, vencimento, valor, cartaoId: cartaoId || null }));

/** So o pagamento: e o que ainda muda no pedido finalizado, e o servidor recusa qualquer outro campo junto. */
export const pagamentoDoFormulario = ({ formaPagamento, entrada, parcelas, parcelasDoPagamento }) => ({
  formaPagamento,
  entrada,
  parcelas,
  parcelasDoPagamento: linhasParaSalvar(parcelasDoPagamento),
});

/**
 * O formulario com outras linhas: a quantidade de parcelas e a das linhas. O pedido de antes da tabela diz "3" sem ter
 * linha nenhuma: por e tirar uma devolve o "3" do `base` (o salvo), senao o formulario ficaria alterado.
 */
export function comLinhas(formulario, linhas, base = null) {
  const semNenhuma = base?.parcelasDoPagamento.length === 0 ? base.parcelas : "1";
  return { ...formulario, parcelasDoPagamento: linhas, parcelas: linhas.length ? String(linhas.length) : semNenhuma };
}

/** Troca a linha entre dias e data sem perder o que ela diz. `base` = o dia do envio (ou hoje, antes dele). */
export function trocarPrazoOuData(linha, base) {
  if (!linha.porData) return { ...linha, porData: true, dias: "", vencimento: somarDias(base, Number(linha.dias) || 0) };
  const dias = linha.vencimento ? String(Math.max(0, diasEntre(base, linha.vencimento))) : "";
  return { ...linha, porData: false, dias, vencimento: "" };
}

/** O cartao de uma parcela. O primeiro escolhido preenche as que estao em branco: a compra quase sempre e num cartao so. */
export function comCartaoNaLinha(linhas, indice, cartaoId) {
  return linhas.map((linha, i) => (i === indice || (cartaoId && !linha.cartaoId) ? { ...linha, cartaoId } : linha));
}

/** As parcelas enquanto se digita, pela MESMA conta do servidor. */
export function previaDoPagamento(formulario, enviadoEm = null) {
  const { total, entrada } = totaisDoFormulario(formulario);
  const linhas = formulario.parcelasDoPagamento.map((linha) => ({ ...linha, valor: doTexto(linha.valor) }));
  return parcelasDoPedido({ total, entrada, linhas, enviadoEm });
}

/** O valor digitado que o servidor recusaria; vazio passa, porque a parcela divide igual. */
function valorDeParcelaInvalido(texto) {
  if (!String(texto ?? "").trim()) return false;
  const valor = doTexto(texto);
  return valor === null || valor < 0.01 || Math.abs(Math.round(valor * 100) - valor * 100) >= 1e-6;
}

/**
 * Por que o Salvar nao pode ir; null = pode. Barra o que o servidor recusaria e, no rascunho, tambem o total que deixou
 * de bater com os valores digitados. A diferenca que ja estava gravada nao barra: o rastreio nao espera a conta fechar.
 */
export function porQueNaoSalva(formulario, base, { rascunho = false } = {}) {
  if (formulario.doSite) return null;
  const linhas = formulario.parcelasDoPagamento;
  const semData = linhas.findIndex((linha) => linha.porData && !linha.vencimento);
  if (semData >= 0) return `Informe a data da parcela ${semData + 1}.`;
  const valorRuim = linhas.findIndex((linha) => valorDeParcelaInvalido(linha.valor));
  if (valorRuim >= 0) return `Confira o valor da parcela ${valorRuim + 1}: no mínimo R$0,01, com até 2 casas.`;

  const { erro = null } = previaDoPagamento(formulario);
  if (!erro) return null;
  const [agora, antes] = [totaisDoFormulario(formulario), totaisDoFormulario(base)];
  // Ainda sem os precos: o servidor tambem deixa passar, e quem confere e o envio.
  if (rascunho && agora.total === 0) return null;
  const mudouAsLinhas = linhas.length > 0 && JSON.stringify(linhas) !== JSON.stringify(base.parcelasDoPagamento);
  const mudouAEntrada = agora.entrada !== antes.entrada;
  const temValor = linhas.some((linha) => doTexto(linha.valor) !== null);
  const barra = mudouAsLinhas || (mudouAEntrada && !rascunho) || (temValor && (mudouAEntrada || agora.total !== antes.total));
  return barra ? erro : null;
}

/** O que vai ao `salvarPedidoAcao`: os itens so com o que a tela edita. */
export function entradaDoFormulario({ doSite, parcelasDoPagamento, ...formulario }) {
  return {
    ...formulario,
    ...(!doSite && { parcelasDoPagamento: linhasParaSalvar(parcelasDoPagamento) }),
    itens: formulario.itens.map((item) => ({
      id: item.id,
      quantidade: item.quantidade,
      precoUnitario: item.precoUnitario,
      ipiPercentual: item.ipiPercentual,
      prazoDias: item.prazoDias,
      nomeNoFornecedor: item.nomeNoFornecedor,
      codigoNoFornecedor: item.codigoNoFornecedor,
      observacao: item.observacao ?? null,
      fator: item.fator,
    })),
  };
}

/** Os totais enquanto se digita (desconto invalido conta zero; o Salvar mostra o erro no campo). */
export function totaisDoFormulario(formulario) {
  const desconto = lerDesconto(formulario.desconto);
  return totaisDoPedido({
    itens: formulario.itens.map((item) => ({
      quantidade: doTexto(item.quantidade) ?? 0,
      precoUnitario: doTexto(item.precoUnitario),
      ipiPercentual: doTexto(item.ipiPercentual) ?? 0,
    })),
    icmsSt: doTexto(formulario.icmsSt) ?? 0,
    descontoTipo: "erro" in desconto ? null : desconto.tipo,
    descontoValor: "erro" in desconto ? 0 : desconto.valor,
    frete: doTexto(formulario.frete) ?? 0,
    entrada: doTexto(formulario.entrada) ?? 0,
    imposto: Number(formulario.imposto) || 0,
  });
}

/** So digitos (quantidade, prazo, parcelas); numero com virgula (preco, IPI, valores). */
export const soDigitos = (texto, maximo = 7) => String(texto ?? "").replace(/\D/g, "").slice(0, maximo);
export const soDecimal = (texto) => String(texto ?? "").replace(/[^\d.,]/g, "").slice(0, 14);
