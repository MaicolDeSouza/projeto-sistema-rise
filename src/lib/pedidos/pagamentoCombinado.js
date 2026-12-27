import { condicaoDeUmaParcela, conferirParcelasManuais, inicioDosPrazos, parcelasDoPagamento } from "@/lib/propostas/regras";
import { camposDoPagamento, FALTA_O_PAGAMENTO, pagamentoDefinido, valoresNoTotal } from "./pagamentoGuardado";

/**
 * O pagamento combinado com o cliente DEPOIS da nota (pedido do dono em 27/12/2026). O Bling nao deixa mudar a venda que ja
 * tem nota, entao o novo pagamento mora so no Rise, em `extrasDoRise.pagamentoCombinado`: a escolha (`camposDoPagamento`), as
 * `linhas` que ela gerou e `antes`, o que o Desfazer regrava. A releitura do Bling nao mexe nele. Puro, sem banco.
 */

const centavos = (valor) => Math.round((Number(valor) || 0) * 100);
const dia = (valor) => String(valor ?? "").slice(0, 10);
const lista = (valor) => (Array.isArray(valor) ? valor : []);
const somaDasLinhas = (linhas) => linhas.reduce((soma, linha) => soma + centavos(linha?.valor), 0);

/** O combinado gravado na venda, ou null. */
export function combinadoDaVenda(pedido) {
  const combinado = pedido?.extrasDoRise?.pagamentoCombinado;
  return pedido?.origem === "BLING" && Array.isArray(combinado?.linhas) && combinado.linhas.length ? combinado : null;
}

/** Quanto as parcelas da venda somam: as do Bling ou, sem elas, o total (a mesma conta das contas a receber). */
export function totalDoPagamento(pedido) {
  const doBling = lista(pedido?.pagamento);
  return (doBling.length ? somaDasLinhas(doBling) : centavos(pedido?.total)) / 100;
}

const nomeDaCondicao = (combinado) => combinado.condicaoNome ?? "Personalizado";

/** O combinado so vale enquanto fecha com o total: mudado o total no Bling, as parcelas de la voltam a mandar. */
export function combinadoQueVale(pedido) {
  const combinado = combinadoDaVenda(pedido);
  return combinado && somaDasLinhas(combinado.linhas) === centavos(totalDoPagamento(pedido)) ? combinado : null;
}

/** As parcelas que valem para a venda, no formato de `PedidoDeVenda.pagamento`. */
export function pagamentoQueVale(pedido) {
  const combinado = combinadoQueVale(pedido);
  if (!combinado) return pedido?.pagamento ?? null;
  const nome = nomeDaCondicao(combinado);
  return combinado.linhas.map((linha, indice) => ({
    forma: combinado.formaPagamento ?? null,
    tipo: null,
    parcelas: combinado.linhas.length,
    parcela: indice + 1,
    vencimento: dia(linha.vencimento),
    observacao: linha.entrada ? `Entrada · ${nome}` : nome,
    valor: Number(linha.valor),
    valorPago: null,
    status: null,
    aprovadoEm: null,
  }));
}

/** A condicao que a tela mostra quando ha combinado; null deixa a de sempre. */
export function condicaoCombinada(pedido) {
  const combinado = combinadoQueVale(pedido);
  return combinado ? nomeDaCondicao(combinado) : null;
}

/** As parcelas de agora como linhas ({ entrada, vencimento, valor }), para a tela e para travar as recebidas. */
export const linhasDoPagamento = (pagamento) =>
  lista(pagamento).map((parcela, indice) => ({
    entrada: indice === 0 && /^entrada\b/i.test(String(parcela?.observacao ?? "")),
    vencimento: dia(parcela?.vencimento),
    valor: centavos(parcela?.valor) / 100,
  }));

/** Os numeros das parcelas em que ja entrou dinheiro. */
export const parcelasRecebidas = (contas) =>
  lista(contas)
    .filter((conta) => conta.status !== "CANCELADA" && Number(conta.valorBaixado) > 0)
    .map((conta) => conta.parcela);

const erro = (frase) => ({ linhas: null, erro: frase });

/**
 * As linhas do pagamento novo, conferidas. A parcela ja recebida (`recebidas`, numeros a partir do 1) fica com o numero, a data
 * e o valor de agora (`atuais`): a conta dela nao muda mais, e a diferenca vai para as outras.
 * @returns {{ linhas: { entrada: boolean, vencimento: string, valor: number, rotulo: string }[]|null, erro: string|null }}
 */
export function linhasDoCombinado(dados, { total, hoje, itens = [], atuais = [], recebidas = [] }) {
  if (!pagamentoDefinido(dados)) return erro(FALTA_O_PAGAMENTO);
  const manuais = Array.isArray(dados.parcelasManuais);
  if (manuais) {
    const conferidas = conferirParcelasManuais(dados.parcelasManuais);
    if (conferidas.erro) return erro(conferidas.erro);
  }
  const escolha = !manuais && condicaoDeUmaParcela(dados.condicaoNome) ? { ...dados, parcelas: 1, entradaPercentual: 0, entradaValor: 0 } : dados;
  let linhas = parcelasDoPagamento({ ...escolha, total, hoje, inicio: inicioDosPrazos({ condicaoNome: escolha.condicaoNome, itens }, hoje) });
  const presas = recebidas.filter((numero) => atuais[numero - 1]);
  for (const numero of presas) {
    const antes = atuais[numero - 1];
    const agora = linhas[numero - 1];
    if (!agora) return erro(`A parcela ${numero} já foi recebida e precisa continuar.`);
    const mudou = centavos(agora.valor) !== centavos(antes.valor) || dia(agora.vencimento) !== dia(antes.vencimento);
    if (manuais && mudou) return erro(`A parcela ${numero} já foi recebida: a data e o valor dela não mudam.`);
  }
  if (!manuais && presas.length) {
    const fixas = linhas.map((linha, indice) => (presas.includes(indice + 1) ? { ...linha, vencimento: atuais[indice].vencimento, valor: atuais[indice].valor } : linha));
    const valores = valoresNoTotal(fixas.map((linha) => linha.valor), total, presas);
    linhas = fixas.map((linha, indice) => ({ ...linha, valor: valores[indice] }));
    if (presas.some((numero) => centavos(linhas[numero - 1].valor) !== centavos(atuais[numero - 1].valor))) {
      return erro("Já há parcela recebida: escolha uma condição que deixe parcela para o que falta, ou use Personalizado.");
    }
  }
  if (linhas.some((linha) => centavos(linha.valor) <= 0)) return erro("Há parcela sem valor.");
  if (somaDasLinhas(linhas) !== centavos(total)) return erro("As parcelas não fecham com o total da venda.");
  return { linhas, erro: null };
}

/** O que se grava de uma escolha: sem `antes`, que quem grava acrescenta. */
export const combinadoParaGuardar = (dados, linhas, { em, por }) => ({
  ...camposDoPagamento(dados),
  linhas: linhas.map(({ entrada, vencimento, valor }) => ({ entrada: Boolean(entrada), vencimento: dia(vencimento), valor: centavos(valor) / 100 })),
  em,
  por,
});

/** Por que o pagamento desta venda nao se altera por aqui; null = pode. `trava` = os motivos de `impedimentosDeEditar`. */
export function impedimentoDeAlterarPagamento(pedido, trava) {
  if (pedido?.origem !== "BLING") return "O pagamento desta venda é do canal: só muda lá.";
  if (pedido.status === "CANCELADO" || pedido.status === "DEVOLVIDO") return "Venda cancelada ou devolvida: o pagamento não muda.";
  if (!trava?.length) return "Esta venda ainda pode ser editada: mude o pagamento no próprio cartão.";
  return null;
}
