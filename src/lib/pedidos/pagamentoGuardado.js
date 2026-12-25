import { diasDasParcelas, inicioDosPrazos, parcelasDoPagamento, planoDaCondicao, somarDias } from "@/lib/propostas/regras";

/**
 * A condicao de pagamento que o dono escolheu na venda (reclamacao dele em 25/12/2026: "mudei para entrada + parcelas mas
 * volta dizendo sobre o bling"). O Bling so guarda as parcelas (data, valor, forma), nunca a condicao: o Rise guarda a
 * escolha em `PedidoDeVenda.extrasDoRise.pagamento`, junto dos vencimentos que ela gerou. Enquanto as parcelas do Bling
 * tiverem esses vencimentos, a escolha vale; mudadas la, as linhas do Bling aparecem como "Personalizado". Puro, sem banco.
 */

const centavos = (valor) => Math.round((Number(valor) || 0) * 100);
const texto = (valor) => String(valor ?? "").trim() || null;

/** So o que descreve o pagamento, num formato em que duas escolhas iguais dao objetos iguais. */
export function camposDoPagamento(dados) {
  const formaPagamento = texto(dados?.formaPagamento);
  if (Array.isArray(dados?.parcelasManuais)) {
    return {
      formaPagamento,
      condicaoNome: null,
      parcelas: Math.max(1, dados.parcelasManuais.filter((parcela) => !parcela.entrada).length),
      entradaTipo: "PERCENTUAL",
      entradaPercentual: 0,
      entradaValor: 0,
      parcelasManuais: dados.parcelasManuais.map((parcela) => ({ entrada: Boolean(parcela.entrada), vencimento: String(parcela.vencimento ?? "").slice(0, 10), valor: centavos(parcela.valor) / 100 })),
    };
  }
  const emReais = dados?.entradaTipo === "VALOR" && centavos(dados.entradaValor) > 0;
  return {
    formaPagamento,
    condicaoNome: texto(dados?.condicaoNome),
    parcelas: Number(dados?.parcelas) || 1,
    entradaTipo: emReais ? "VALOR" : "PERCENTUAL",
    entradaPercentual: emReais || dados?.entradaTipo === "VALOR" ? 0 : centavos(dados?.entradaPercentual) / 100,
    entradaValor: emReais ? centavos(dados.entradaValor) / 100 : 0,
    parcelasManuais: null,
  };
}

export const mesmoPagamento = (a, b) => JSON.stringify(camposDoPagamento(a)) === JSON.stringify(camposDoPagamento(b));

/** O pagamento da venda esta definido? (regra do dono em 25/12/2026: "uma venda nao pode ser salva sem definir a contas") */
export const pagamentoDefinido = (dados) => Boolean(texto(dados?.condicaoNome)) || (Array.isArray(dados?.parcelasManuais) && dados.parcelasManuais.length > 0);
export const FALTA_O_PAGAMENTO = "Escolha a condição de pagamento: é ela que define as contas a receber da venda.";

export const vencimentosDe = (parcelasDoBling) => (parcelasDoBling ?? []).map((parcela) => String(parcela?.dataVencimento ?? "").slice(0, 10));

export const pagamentoParaGuardar = (dados, vencimentos) => ({ ...camposDoPagamento(dados), vencimentos });

/** A escolha de um registro antigo (rascunho salvo ou proposta), com os vencimentos que ela gerou no dia em que foi ao Bling. */
export function escolhaDoDia(dados, { total, dia }) {
  const vencimentos = parcelasDoPagamento({ ...dados, total, hoje: dia, inicio: inicioDosPrazos({ condicaoNome: dados.condicaoNome, itens: dados.itens ?? [] }, dia) }).map((parcela) => parcela.vencimento);
  return pagamentoParaGuardar(dados, vencimentos);
}

/** As parcelas do pedido do Bling como a tela as lista: a entrada e reconhecida pelo texto que o Rise poe nela. */
export function linhasDoBling(pedidoDoBling) {
  return (pedidoDoBling?.parcelas ?? []).map((parcela, indice) => ({
    entrada: indice === 0 && /^entrada\b/i.test(String(parcela?.observacoes ?? "")),
    vencimento: String(parcela?.dataVencimento ?? "").slice(0, 10),
    valor: centavos(parcela?.valor) / 100,
  }));
}

/**
 * Os valores das parcelas num total novo: cada uma na proporcao de antes e os centavos que sobram na ultima. A parcela que ja
 * tem recebimento (`recebidas`, numeros a partir do 1) fica como esta e a diferenca vai para as outras: a conta recebida nao
 * muda mais, e redistribuir por ela deixaria parte da venda sem cobranca (visto em 25/12/2026). Com todas recebidas, ou com o
 * recebido maior que o total novo, vale a proporcao em todas e a conta mostra o aviso de que a venda mudou.
 */
export function valoresNoTotal(valores, total, recebidas = []) {
  const antes = valores.map(centavos);
  const soma = (lista) => lista.reduce((total_, valor) => total_ + valor, 0);
  const fixas = new Set(recebidas);
  let livres = antes.map((_, indice) => indice).filter((indice) => !fixas.has(indice + 1));
  let alvo = centavos(total) - soma(antes.filter((_, indice) => fixas.has(indice + 1)));
  if (!livres.length || alvo <= 0) {
    livres = antes.map((_, indice) => indice);
    alvo = centavos(total);
  }
  const base = soma(livres.map((indice) => antes[indice]));
  const novos = [...antes];
  let resto = alvo;
  livres.forEach((indice, ordem) => {
    const valor = ordem === livres.length - 1 ? resto : base > 0 ? Math.round((antes[indice] * alvo) / base) : Math.floor(alvo / livres.length);
    novos[indice] = valor;
    resto -= valor;
  });
  return novos.map((valor) => valor / 100);
}

/** As linhas do Bling no total de agora, com o rotulo da tela (a mesma conta que o Salvar faz). */
export function linhasNoTotal(linhas, total, recebidas = []) {
  const valores = valoresNoTotal(linhas.map((linha) => linha.valor), total, recebidas);
  let numero = 0;
  return linhas.map((linha, indice) => ({ ...linha, valor: valores[indice], rotulo: linha.entrada ? "Entrada" : `Parcela ${(numero += 1)}` }));
}

/**
 * O pagamento com que a venda abre na tela. `guardados` = as escolhas conhecidas, a mais nova primeiro; `condicoes` = os nomes
 * da lista (para reconhecer a do pedido feito direto no Bling); `forma` = o nome da forma no Bling. Pedido sem parcela abre
 * sem condicao, e a venda so e salva depois de escolher uma.
 */
export function pagamentoDaVenda(pedidoDoBling, { guardados = [], condicoes = [], forma = null } = {}) {
  const linhas = linhasDoBling(pedidoDoBling);
  const vencimentos = linhas.map((linha) => linha.vencimento);
  if (!linhas.length) return camposDoPagamento({ formaPagamento: forma });
  const iguais = (lista) => Array.isArray(lista) && lista.length === vencimentos.length && lista.every((dia, i) => dia === vencimentos[i]);
  const escolhido = guardados.find((guardado) => pagamentoDefinido(guardado) && iguais(guardado.vencimentos));
  if (escolhido) {
    // Os valores sao os que estao no Bling hoje (o total pode ter mudado depois da escolha).
    const manuais = escolhido.parcelasManuais?.map((parcela, i) => ({ ...linhas[i], entrada: parcela.entrada })) ?? null;
    return camposDoPagamento({ ...escolhido, parcelasManuais: manuais, formaPagamento: escolhido.formaPagamento ?? forma });
  }
  const diaDoPedido = String(pedidoDoBling?.data ?? "").slice(0, 10);
  const doMesmoJeito = condicoes.filter((nome) => {
    const plano = planoDaCondicao(nome);
    if (!plano || plano.entradaPercentual > 0 || linhas[0].entrada || /receb|entrega|aceite/i.test(nome) || !diaDoPedido) return false;
    return iguais(diasDasParcelas(nome, plano.parcelas).map((dias) => somarDias(diaDoPedido, dias)));
  });
  const condicaoNome = doMesmoJeito.find((nome) => /vista/i.test(nome)) ?? doMesmoJeito[0] ?? null;
  if (condicaoNome) return camposDoPagamento({ condicaoNome, parcelas: linhas.length, formaPagamento: forma });
  return camposDoPagamento({ parcelasManuais: linhas, formaPagamento: forma });
}
