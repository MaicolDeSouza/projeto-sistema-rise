import { IMPOSTO_PADRAO, lucroLiquido } from "@/lib/margem";
import { custosDoAnuncio } from "@/lib/canaisDeVenda/ml/custos";
import { formaDoPagamentoLI } from "@/lib/pedidos/pagamentoLI";

/**
 * Lucro estimado, lucro real e a devolucao de um pedido (spec 5.6). Puro: quem le o banco e o ML e a Tarefa 8/10.
 *
 * A formula e a mesma de `custosDoAnuncio`: lucro = receita − desconto geral (Bling e LI) − comissao − tarifaFixa − frete − imposto − custo, com a
 * receita = total dos produtos (o frete cobrado do comprador nao entra; o frete pago entra como custo). A estimativa e
 * congelada na primeira leitura e nunca recalculada; o real e refeito a cada leitura ate o lucro fechar.
 * Cada parcela sai arredondada a 2 casas, como no editor, para a aba Lucro bater centavo a centavo com ele.
 */

/** Tolerancia da divergencia: R$ 1,00 ou 5% do estimado, o que for maior. */
export const TOLERANCIA = { reais: 1, fracao: 0.05 };

const dinheiro = (valor) => Math.round((Number(valor ?? 0) + Number.EPSILON) * 100) / 100;
const numeroOuNulo = (valor) => (valor === undefined || valor === null || valor === "" || !Number.isFinite(Number(valor)) ? null : Number(valor));

function receitaDe(itens, totais) {
  const doPedido = numeroOuNulo(totais?.totalProdutos);
  if (doPedido !== null) return dinheiro(doPedido);
  if (itens.length > 0) return dinheiro(itens.reduce((soma, item) => soma + Number(item?.total ?? 0), 0));
  return dinheiro(totais?.total ?? 0);
}

/**
 * O desconto GERAL da venda (26/12/2026, pedido do dono na Venda 386: os 3% do Pix nao saiam do lucro). O do item ja vem no
 * total da linha. So Bling e Loja Integrada: no ML o preco vendido ja e o da venda.
 */
export function descontoDaVenda(origem, totais) {
  if (origem === "MERCADO_LIVRE") return 0;
  return dinheiro(Math.max(0, numeroOuNulo(totais?.desconto) ?? 0));
}

/** O que a loja recebeu pelos produtos, ja sem o desconto geral: a base da margem. */
export const receitaComDesconto = (venda) => dinheiro(Number(venda.totalProdutos ?? venda.total ?? 0) - (venda.totalProdutos === null || venda.totalProdutos === undefined ? 0 : descontoDaVenda(venda.origem, venda)));

/** O imposto sobre o que foi pago de fato: sem os servicos (sem nota) e sem a parte do desconto que coube aos produtos. */
function impostoDe(receita, linhas, desconto) {
  const comNota = receita - totalDosServicos(linhas);
  const descontoDosProdutos = receita > 0 ? desconto * (comNota / receita) : 0;
  return dinheiro(Math.max(0, comNota - descontoDosProdutos) * IMPOSTO_PADRAO);
}

/** Soma do custo congelado; null quando algum item nao tem custo (o lucro desse pedido fica em aberto). */
function custoDe(itens) {
  let soma = 0;
  for (const item of itens) {
    const unitario = numeroOuNulo(item?.custoUnitarioCongelado);
    if (unitario === null) return null;
    soma += unitario * Number(item?.quantidade ?? 0);
  }
  return dinheiro(soma);
}

const lista = (valor) => (Array.isArray(valor) ? valor : []);

/**
 * Linha de servico (25/11/2026): o item gravou `custoOrigem` "servico" (ver `custoCongeladoDoProduto`). Decisao do dono:
 * por enquanto todo servico sai SEM nota, entao nao paga o imposto padrao e o lucro dele e o valor da linha (ja com o
 * desconto) menos o custo. Quando houver NF de servico, e aqui que o imposto entra.
 */
export const ehServico = (item) => item?.custoOrigem === "servico";
const totalDosServicos = (itens) => dinheiro(itens.filter(ehServico).reduce((soma, item) => soma + Number(item?.total ?? 0), 0));

/**
 * A estimativa (o numero que o editor mostrava no dia da venda). ML: `custosDoAnuncio` por item, com as taxas lidas
 * do anuncio (`custosML = { percentual, tarifaFixa, frete }`), vezes a quantidade. LI e Bling: o "Lucro na loja"
 * (`lucroLiquido`) por item, mais o frete padrao das Taxas quando o dono o configurar.
 */
export function parcelasDaEstimativa({ origem, itens, totais, custosML = null, taxas = null, freteDaProposta = null, semNf = false, calculadoEm = new Date() }) {
  const linhas = lista(itens);
  const vazio = { receita: 0, comissao: 0, tarifaFixa: 0, frete: 0, imposto: 0, custo: null, lucro: null, calculadoEm, origem: null };
  if (origem === "MERCADO_LIVRE") {
    if (!custosML) return vazio;
    let comissao = 0;
    let tarifaFixa = 0;
    let frete = 0;
    let imposto = 0;
    let receita = 0;
    let custo = 0;
    let lucro = 0;
    let semCusto = false;
    for (const item of linhas) {
      // Por KIT vendido (09/11/2026): a `quantidade` e em unidades do produto (20 no "Kit de 20"), e o preco e o do kit.
      // Multiplicar o preco do kit pelas 20 unidades deu R$ 243,60 de lucro numa venda de R$ 23,90.
      const { kits, custoDoKit } = porKit(item);
      const unitario = custosDoAnuncio({
        preco: item?.precoUnitario,
        custo: custoDoKit,
        percentual: custosML.percentual,
        tarifaFixa: custosML.tarifaFixa,
        frete: custosML.frete,
      });
      if (!unitario) continue;
      receita += Number(item?.precoUnitario ?? 0) * kits;
      comissao += unitario.comissao * kits;
      tarifaFixa += unitario.tarifaFixa * kits;
      frete += unitario.frete * kits;
      imposto += unitario.imposto * kits;
      if (unitario.lucro === null) semCusto = true;
      else {
        custo += custoDoKit * kits;
        lucro += unitario.lucro * kits;
      }
    }
    return {
      receita: dinheiro(receita),
      comissao: dinheiro(comissao),
      tarifaFixa: dinheiro(tarifaFixa),
      frete: dinheiro(frete),
      imposto: dinheiro(imposto),
      custo: semCusto ? null : dinheiro(custo),
      lucro: semCusto ? null : dinheiro(lucro),
      calculadoEm,
      origem: "editorML",
      porKit: true,
    };
  }

  // LI e Bling: o "Lucro na loja" do editor (preco liquido de imposto menos o custo), sem taxa.
  const receita = receitaDe(linhas, totais);
  const desconto = descontoDaVenda(origem, totais);
  const custo = custoDe(linhas);
  // Pedido do Bling gerado por proposta CIF (02/12/2026, pedido do dono no 18409): o frete estimado e o que a proposta
  // cobrou do cliente, e nao o frete padrao das Taxas (que dava R$ 0,00 e o lucro estimado saia R$ 35 acima do real).
  const pelaProposta = numeroOuNulo(freteDaProposta);
  const frete = dinheiro(pelaProposta !== null && pelaProposta > 0 ? pelaProposta : (taxas?.padrao?.frete ?? 0));
  // Venda "Sem NF" (pedido do dono em 25/12/2026): sem nota nao ha imposto na conta.
  const imposto = semNf ? 0 : impostoDe(receita, linhas, desconto);
  // O imposto que o desconto poupou: a soma por item, logo abaixo, cobra os 6% do preco cheio.
  const impostoPoupado = semNf ? 0 : impostoDe(receita, linhas, 0) - imposto;
  let lucro = 0;
  let semCusto = custo === null;
  for (const item of linhas) {
    const { kits, custoDoKit } = porKit(item);
    if (ehServico(item)) {
      lucro += Number(item?.total ?? 0) - (custoDoKit ?? 0) * kits;
      continue;
    }
    // O preco que conta e o PAGO por kit (o total da linha / kits), nao o `precoUnitario`: desde 26/11/2026 o item do Bling
    // traz no `precoUnitario` o preco cheio e o desconto a parte, e o lucro sairia sobre um preco que o cliente nao pagou.
    const pago = kits > 0 && item?.total !== undefined && item?.total !== null ? Number(item.total) / kits : Number(item?.precoUnitario);
    const doKit = custoDoKit === null ? null : semNf ? pago - custoDoKit : lucroLiquido(pago, custoDoKit);
    if (doKit === null) semCusto = true;
    else lucro += doKit * kits;
  }
  return {
    receita,
    desconto,
    comissao: 0,
    tarifaFixa: 0,
    frete,
    imposto,
    custo,
    lucro: semCusto ? null : dinheiro(lucro - frete - desconto + impostoPoupado),
    calculadoEm,
    origem: "lucroNaLoja",
    porKit: true,
    ...(pelaProposta !== null && pelaProposta > 0 ? { freteDaProposta: true } : {}),
    ...(semNf ? { semNf: true } : {}),
  };
}

/**
 * Quantos kits a linha vendeu e o custo de um kit (09/11/2026). `quantidadeDoKit` 1 (ou ausente) e o item comum: um kit
 * de uma unidade. Custo nulo continua nulo (o lucro fica em aberto).
 */
function porKit(item) {
  const unidades = Math.max(1, Math.round(Number(item?.quantidadeDoKit ?? 1)) || 1);
  const kits = Number(item?.quantidade ?? 0) / unidades;
  const custo = item?.custoUnitarioCongelado;
  return { kits, custoDoKit: custo === null || custo === undefined || custo === "" ? null : Number(custo) * unidades };
}

/**
 * A estimativa gravada ainda vale? A de um pedido com kit feita antes de 09/11/2026 (sem `porKit`) multiplicava o preco do
 * kit pelas unidades e e refeita na proxima leitura; o resto continua congelado como sempre.
 */
export function estimativaValida(estimativa, itens, { freteDaProposta = null, semNf = false, desconto = 0 } = {}) {
  if (!estimativa?.origem) return false;
  // O desconto geral mudou, ou a estimativa e de antes de ele entrar na conta (26/12/2026): refeita com ele.
  if (estimativa.origem === "lucroNaLoja" && dinheiro(estimativa.desconto) !== dinheiro(desconto)) return false;
  // Ligar ou desligar o "Sem NF" muda o imposto: a estimativa congelada do outro jeito e refeita.
  if (estimativa.origem === "lucroNaLoja" && Boolean(estimativa.semNf) !== Boolean(semNf)) return false;
  // A estimativa congelada antes de 02/12/2026 num pedido de proposta CIF saiu sem o frete: e refeita uma vez, com ele.
  if (Number(freteDaProposta) > 0 && estimativa.origem === "lucroNaLoja" && !estimativa.freteDaProposta) return false;
  const temKit = lista(itens).some((item) => Number(item?.quantidadeDoKit ?? 1) > 1);
  return !temKit || estimativa.porKit === true;
}

/**
 * A taxa de uma forma de pagamento nas Taxas do canal (lista `[{ tipo, percentual, fixa }]` ou objeto por tipo). A LI manda
 * `instantPayment` onde o cadastro diz "pix".
 */
function taxaDoPagamento(taxas, tipo) {
  const chave = formaDoPagamentoLI(tipo) ?? String(tipo ?? "").toLowerCase();
  if (!chave) return null;
  const pagamento = taxas?.pagamento;
  if (Array.isArray(pagamento)) return pagamento.find((t) => String(t?.tipo ?? "").toLowerCase() === chave) ?? null;
  if (pagamento && typeof pagamento === "object") return pagamento[chave] ?? pagamento[tipo] ?? null;
  return null;
}

/**
 * Quanto o meio de pagamento da LI cobra: incide sobre o que o comprador pagou (produtos + frete). Nula sem taxa cadastrada
 * para a forma. O lucro real e a conta a receber da venda leem daqui, para darem o mesmo centavo.
 */
export function taxaCobradaNaLI(taxas, tipo, pago) {
  const taxa = taxaDoPagamento(taxas, tipo);
  return taxa ? dinheiro(Number(pago) * Number(taxa.percentual ?? 0) + Number(taxa.fixa ?? 0)) : null;
}

/**
 * O lucro real com o que a origem ja contou: comissao do pedido (ML), da taxa cobrada ou, sem ela, da cadastrada (LI), frete do envio, da
 * etiqueta ou digitado (Bling). Parcela que a origem ainda nao deu fica "estimado", com o valor da estimativa, e o
 * lucro nao fecha enquanto houver uma.
 */
export function parcelasDoReal({ origem, itens, totais, envio = {}, pagamento = [], custoDoFreteManual = null, custoDaEtiqueta = null, taxas = null, taxaCobrada = null, estimativa = {}, semNf = false }) {
  const linhas = lista(itens);
  const receita = receitaDe(linhas, totais);
  const custo = custoDe(linhas);
  const desconto = descontoDaVenda(origem, totais);
  const imposto = semNf ? 0 : impostoDe(receita, linhas, desconto);
  const fontes = {};
  let comissao = 0;
  let tarifaFixa = 0;
  let frete = 0;

  if (origem === "MERCADO_LIVRE") {
    comissao = dinheiro(linhas.reduce((soma, item) => soma + Number(item?.comissao ?? 0), 0));
    fontes.comissao = "pedido";
    const doEnvio = numeroOuNulo(envio?.custoDoVendedor);
    if (doEnvio !== null && envio?.fonteDoCusto && envio.fonteDoCusto !== "estimado") {
      frete = dinheiro(doEnvio);
      fontes.frete = envio.fonteDoCusto;
    } else {
      frete = dinheiro(estimativa?.frete ?? 0);
      fontes.frete = "estimado";
    }
  } else if (origem === "LOJA_INTEGRADA") {
    const tipo = lista(pagamento)[0]?.tipo ?? lista(pagamento)[0]?.forma ?? null;
    const taxa = taxaCobradaNaLI(taxas, tipo, totais?.total ?? receita);
    // O que o Pagali ou o Mercado Pago cobrou de verdade vence a taxa cadastrada.
    const cobrada = numeroOuNulo(taxaCobrada);
    if (cobrada !== null) {
      comissao = dinheiro(cobrada);
      fontes.comissao = "cobrada";
    } else if (taxa !== null) {
      comissao = taxa;
      fontes.comissao = "config";
    } else {
      comissao = dinheiro(estimativa?.comissao ?? 0);
      fontes.comissao = "estimado";
    }
    const daEtiqueta = numeroOuNulo(envio?.custoDoVendedor);
    if (daEtiqueta !== null && envio?.fonteDoCusto && envio.fonteDoCusto !== "estimado") {
      frete = dinheiro(daEtiqueta);
      fontes.frete = envio.fonteDoCusto;
    } else {
      frete = dinheiro(estimativa?.frete ?? 0);
      fontes.frete = "estimado";
    }
  } else {
    fontes.comissao = "pedido";
    const manual = numeroOuNulo(custoDoFreteManual);
    // A etiqueta comprada pelo Rise (modulo de frete) e o que se pagou de fato: vence o valor digitado.
    const daEtiqueta = numeroOuNulo(custoDaEtiqueta);
    if (daEtiqueta !== null) {
      frete = dinheiro(daEtiqueta);
      fontes.frete = "etiqueta";
    } else if (manual !== null) {
      frete = dinheiro(manual);
      fontes.frete = "manual";
    } else {
      frete = dinheiro(estimativa?.frete ?? 0);
      fontes.frete = "estimado";
    }
  }

  const lucro = custo === null ? null : dinheiro(receita - desconto - comissao - tarifaFixa - frete - imposto - custo);
  return { receita, desconto, comissao, tarifaFixa, frete, imposto, custo, lucro, fontes };
}

/** O real de um pedido devolvido no ML: tudo sai do balanco e so o frete de retorno pago pelo vendedor fica, como prejuizo. */
export function devolvido(custoDoRetorno) {
  const frete = dinheiro(custoDoRetorno ?? 0);
  return { receita: 0, comissao: 0, tarifaFixa: 0, frete, imposto: 0, custo: 0, lucro: dinheiro(-frete), fontes: { frete: "envio" } };
}

/** O real fugiu da estimativa alem da tolerancia; so compara quando os dois existem. */
export function lucroDivergente(estimado, real) {
  const a = numeroOuNulo(estimado);
  const b = numeroOuNulo(real);
  if (a === null || b === null) return false;
  return Math.abs(b - a) > Math.max(TOLERANCIA.reais, TOLERANCIA.fracao * Math.abs(a));
}

/** Fecha quando o pedido chegou (ENTREGUE/FINALIZADO) e nenhuma parcela do real e estimada. */
export function lucroFechado({ status, real }) {
  if (status !== "ENTREGUE" && status !== "FINALIZADO") return false;
  return !Object.values(real?.fontes ?? {}).some((fonte) => fonte === "estimado");
}

/**
 * A estimativa do pedido do ML pela CONTA DO EDITOR guardada (pedido do dono em 09/11/2026, Opcao 2: "quero saber se fizemos
 * o calculo do custo errado comparando com o que recebemos"). `contas[i]` e a conta do item i (`ContaDoEditorML`: preco,
 * percentual, tarifaFixa, frete e o custo de um kit), e cada linha conta por KIT vendido. Uma linha sem conta deixa o pedido
 * sem estimativa (null): metade da conta pareceria lucro planejado.
 */
export function estimativaPelasContas({ itens, contas, calculadoEm = new Date() }) {
  const linhas = lista(itens);
  if (linhas.length === 0 || !Array.isArray(contas) || contas.length !== linhas.length || contas.some((conta) => !conta)) return null;
  let receita = 0;
  let comissao = 0;
  let tarifaFixa = 0;
  let frete = 0;
  let imposto = 0;
  let custo = 0;
  let lucro = 0;
  let semCusto = false;
  for (const [indice, item] of linhas.entries()) {
    const conta = contas[indice];
    const { kits } = porKit(item);
    const custoDoKit = numeroOuNulo(conta.custoDoKit);
    const doKit = custosDoAnuncio({
      preco: Number(conta.preco),
      custo: custoDoKit,
      percentual: Number(conta.percentual),
      tarifaFixa: Number(conta.tarifaFixa),
      frete: Number(conta.frete),
    });
    if (!doKit) return null;
    receita += Number(conta.preco) * kits;
    comissao += doKit.comissao * kits;
    tarifaFixa += doKit.tarifaFixa * kits;
    frete += doKit.frete * kits;
    imposto += doKit.imposto * kits;
    if (doKit.lucro === null || custoDoKit === null) semCusto = true;
    else {
      custo += custoDoKit * kits;
      lucro += doKit.lucro * kits;
    }
  }
  const datas = contas.map((conta) => new Date(conta.criadoEm).getTime()).filter(Number.isFinite);
  return {
    receita: dinheiro(receita),
    comissao: dinheiro(comissao),
    tarifaFixa: dinheiro(tarifaFixa),
    frete: dinheiro(frete),
    imposto: dinheiro(imposto),
    custo: semCusto ? null : dinheiro(custo),
    lucro: semCusto ? null : dinheiro(lucro),
    calculadoEm,
    origem: "contaDoEditor",
    porKit: true,
    contaEm: datas.length > 0 ? new Date(Math.max(...datas)).toISOString() : null,
  };
}

/**
 * O aceite da divergencia (Tarefa 7, 09/11/2026) ainda vale? Vale enquanto o lucro estimado, o real e o liquido do Mercado
 * Pago forem os mesmos do momento do aceite (ao centavo); um deles mudou, e divergencia nova e o "!" volta.
 */
export function divergenciaAceitaVale(aceite, { lucroEstimado, lucroReal, liquidoMP }) {
  if (!aceite) return false;
  const igual = (a, b) => {
    const x = numeroOuNulo(a);
    const y = numeroOuNulo(b);
    return x === null || y === null ? x === y : Math.round(x * 100) === Math.round(y * 100);
  };
  return igual(aceite.lucroEstimado, lucroEstimado) && igual(aceite.lucroReal, lucroReal) && igual(aceite.liquidoMP, liquidoMP);
}
