import { emDinheiro, formatoDeMoeda } from "../dinheiro.js";

/**
 * Regras das Propostas para cliente (spec 2026-11-12-propostas-para-cliente-design.md). So contas e listas, sem banco:
 * a tela, o servidor, o PDF e o teste leem as MESMAS contas, para o total da tela nunca divergir do PDF do cliente.
 *
 * Dinheiro em centavos inteiros (a mesma razao de compras/regras.js: ponto flutuante perde o meio-centavo).
 */

export { lerDesconto } from "../compras/regras.js";

export const FUSO = "America/Sao_Paulo";

/** Primeiro numero de proposta (decisao do dono: 2026, 2027, 2028... sem prefixo de ano). */
export const PRIMEIRO_NUMERO = 2026;
/** Validade padrao (decisao do dono: 15 dias, editavel em cada proposta). */
export const VALIDADE_PADRAO_DIAS = 15;
// Card "Condicoes da proposta" (pedido do dono em 17/11/2026): as opcoes de cada campo e o que a proposta nova ja traz.
// Todos aceitam tambem o que for digitado. Ate ali a garantia padrao era "Garantia de 90 dias contra defeito de fabricacao."
export const GARANTIA_PADRAO = "90 dias";
export const GARANTIAS_DA_PROPOSTA = ["90 dias", "6 meses"];
export const DIAS_DE_VALIDADE = [5, 10, 15, 30];
export const DIAS_ATE_O_CONTATO = [5, 10, 15, 30];
export const PROXIMO_CONTATO_PADRAO_DIAS = 10;
export const VENDEDORES_DA_PROPOSTA = ["Andrea", "Maicol"];
export const VENDEDOR_PADRAO = "Andrea";

/**
 * A garantia "direto e reto" (pedido do dono em 17/11/2026: so "90 dias" ou "6 meses", sem "contra defeito de
 * fabricacao"): o primeiro "N dias/meses/anos" do texto; texto sem prazo fica inteiro; vazio fica vazio. O PDF usa a mesma
 * conta (`prazoDaGarantia` em conteudo.js, desde 13/11/2026).
 */
export function garantiaCurta(garantia) {
  const texto = String(garantia ?? "").trim();
  const achado = texto.match(/(\d+)\s*(dias?|m[eê]s|meses|anos?)(?![a-zà-ú])/i);
  return achado ? `${achado[1]} ${achado[2].toLowerCase()}` : texto;
}

/** Dias de `de` ate `ate` (datas AAAA-MM-DD); negativo = ja passou. */
export function diasEntre(de, ate) {
  return Math.round((Date.parse(ate) - Date.parse(de)) / 86_400_000);
}

export const SITUACOES = {
  RASCUNHO: "Rascunho",
  ENVIADA: "Enviada",
  EM_NEGOCIACAO: "Em negociação",
  APROVADA: "Aprovada",
  RECUSADA: "Recusada",
  VENCIDA: "Vencida",
};

/** Cor do ponto da situacao na lista e no topo. */
export const COR_DA_SITUACAO = {
  RASCUNHO: "bg-zinc-400",
  ENVIADA: "bg-sky-500",
  EM_NEGOCIACAO: "bg-amber-500",
  APROVADA: "bg-emerald-500",
  RECUSADA: "bg-red-500",
  VENCIDA: "bg-zinc-600",
};

/** "Aberta" = ainda pode virar venda: e o que conta para o "!" de contato e para vencer sozinha. */
export const SITUACOES_ABERTAS = ["RASCUNHO", "ENVIADA", "EM_NEGOCIACAO"];

/**
 * Para onde cada situacao pode ir pelos botoes. Aprovada e Recusada so "Reabrir" (volta a Em negociacao); Vencida volta
 * a Em negociacao trocando a validade (mudarValidade) ou pelo Reabrir.
 */
export const PROXIMAS_SITUACOES = {
  RASCUNHO: ["ENVIADA", "EM_NEGOCIACAO", "APROVADA", "RECUSADA"],
  ENVIADA: ["EM_NEGOCIACAO", "APROVADA", "RECUSADA"],
  EM_NEGOCIACAO: ["ENVIADA", "APROVADA", "RECUSADA"],
  APROVADA: ["EM_NEGOCIACAO"],
  RECUSADA: ["EM_NEGOCIACAO"],
  VENCIDA: ["EM_NEGOCIACAO"],
};

/** Situacoes em que a proposta nao se edita (so "Reabrir"). */
export const SO_LEITURA = ["APROVADA", "RECUSADA"];

export const MOTIVOS_DE_RECUSA = {
  PRECO: "Preço",
  PRAZO: "Prazo",
  COMPROU_DE_OUTRO: "Comprou de outro",
  DESISTIU: "Desistiu",
  OUTRO: "Outro",
};

/** O tipo de frete com a explicacao curta entre parenteses (pedido do dono), igual na tela e no PDF. */
export const TEXTO_DO_FRETE = {
  CIF: "CIF (frete por nossa conta)",
  FOB: "FOB (frete por conta do cliente)",
  GRATIS: "Frete grátis",
  RETIRA: "Cliente retira",
  A_COMBINAR: "A combinar",
};

/**
 * Os botoes do frete na tela; o PDF segue com TEXTO_DO_FRETE. Em 24/12/2026 o dono pediu "retirar a escrita (cliente
 * paga)" do FOB (que ele mesmo tinha pedido em 17/11/2026) e o botao "Frete gratis": a loja despacha e paga, o cliente nao
 * e cobrado (o valor digitado ou simulado fica guardado como custo nosso e nunca entra no total).
 */
export const ROTULO_DO_FRETE = {
  CIF: "CIF",
  FOB: "FOB",
  GRATIS: "Frete grátis",
  RETIRA: "Cliente retira",
  A_COMBINAR: "A combinar",
};

/** Tipos de frete com transporte de verdade: transportadora, valor e simulacao fazem sentido. */
export const FRETES_COM_TRANSPORTE = ["CIF", "FOB", "GRATIS"];

export const FORMAS_DE_PAGAMENTO = ["PIX", "Boleto", "Cartão de crédito", "Transferência", "Dinheiro", "A combinar"];

/** Unidades da proposta: as do cadastro (lib/unidades.js) e as que o cliente costuma pedir. */
export const UNIDADES_DA_PROPOSTA = ["UN", "PC", "MT", "KG", "CX", "PAR", "RL", "KIT", "HR"];

/** O que cada unidade quer dizer, para quem monta a proposta (pedido do dono em 17/11/2026: "UN (unitário)"). */
export const UNIDADE_POR_EXTENSO = {
  UN: "unitário",
  PC: "peça",
  MT: "metro",
  KG: "quilo",
  CX: "caixa",
  PAR: "par",
  RL: "rolo",
  KIT: "kit",
  HR: "hora",
};

/**
 * O nome do item que o CLIENTE le no PDF e no link (decisao do dono em 17/11/2026): a descricao do cliente quando
 * preenchida; senao o nome do produto do Rise (ou o nome digitado do item sem cadastro, que mora no mesmo campo).
 */
export function nomeDoItemParaOCliente(item) {
  return String(item?.descricaoCliente ?? "").trim() || String(item?.nomeInterno ?? "").trim();
}

const centavos = (valor) => Math.round((Number(valor) || 0) * 100);
const reais = (emCentavos) => emCentavos / 100;

/** "Proposta 2026". */
export function numeroDaProposta(numero) {
  return `Proposta ${numero}`;
}

/**
 * Nome do arquivo do PDF (pedido do dono em 24/11/2026): "Proposta comercial 2027 - Fundacao Coppetec.pdf", sem acento,
 * com as maiusculas do cadastro. Sem acento porque e-mail e WhatsApp trocam letra acentuada por "_"; os caracteres que o
 * Windows recusa em nome de arquivo saem; o nome do cliente para em 60 letras, cortado na palavra.
 */
export function nomeDoPdfDaProposta(numero, clienteNome, { assinado = false } = {}) {
  let cliente = String(clienteNome ?? "")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/[^\x20-\x7e]/g, "")
    .replace(/[\\/:*?"<>|]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (cliente.length > 60) cliente = cliente.slice(0, 61).replace(/\s+\S*$/, "") || cliente.slice(0, 60);
  cliente = cliente.replace(/[\s.]+$/, "");
  return `Proposta comercial ${numero}${cliente ? ` - ${cliente}` : ""}${assinado ? " (assinada)" : ""}.pdf`;
}

/** Data de hoje (AAAA-MM-DD) em Sao Paulo: perto da meia-noite o UTC ja e "amanha". */
export function hojeEmSaoPaulo(agora = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: FUSO, year: "numeric", month: "2-digit", day: "2-digit" }).format(agora);
}

/** Soma dias a uma data AAAA-MM-DD sem depender do fuso da maquina. */
export function somarDias(data, dias) {
  const [ano, mes, dia] = data.split("-").map(Number);
  return new Date(Date.UTC(ano, mes - 1, dia + dias)).toISOString().slice(0, 10);
}

/** Uma coluna @db.Date (Date em UTC meia-noite) ou texto como AAAA-MM-DD; nulo fica nulo. */
export function dataISO(valor) {
  if (!valor) return null;
  if (typeof valor === "string") return valor.slice(0, 10);
  return valor.toISOString().slice(0, 10);
}

/** "12/11/2026". */
export function dataBR(valor) {
  const iso = dataISO(valor);
  if (!iso) return "";
  const [ano, mes, dia] = iso.split("-");
  return `${dia}/${mes}/${ano}`;
}

export function validadePadrao(hoje = hojeEmSaoPaulo()) {
  return somarDias(hoje, VALIDADE_PADRAO_DIAS);
}

/** O preco cheio da linha (quantidade x unitario), em centavos. O unitario tem 4 casas: multiplica antes de arredondar. */
export function brutoDoItemEmCentavos({ quantidade, precoUnitario }) {
  return Math.round((Number(quantidade) || 0) * (Number(precoUnitario) || 0) * 100);
}

/** O desconto do item foi digitado em reais? (24/12/2026: a coluna de desconto escolhe R$ ou %, como a Entrada.) */
export const descontoDoItemEmReais = (item) => item?.descontoTipo === "VALOR";

/**
 * Total da linha. Desconto em %: quantidade x unitario x (1 - desconto%). Desconto em R$ (`descontoTipo: "VALOR"`,
 * `descontoValor` = reais tirados da LINHA inteira, nunca mais que ela): o cheio menos o valor. O % guardado junto do
 * desconto em reais e so o equivalente arredondado, para quem mostra; a conta usa o valor.
 */
export function totalDoItem(item) {
  const { quantidade, precoUnitario, descontoPercentual = 0 } = item;
  if (descontoDoItemEmReais(item)) {
    const cheio = brutoDoItemEmCentavos(item);
    return reais(cheio - Math.min(cheio, Math.max(0, centavos(item.descontoValor))));
  }
  const bruto = (Number(quantidade) || 0) * (Number(precoUnitario) || 0);
  const desconto = Math.min(100, Math.max(0, Number(descontoPercentual) || 0));
  return reais(Math.round(bruto * (1 - desconto / 100) * 100));
}

/** Quanto a linha perdeu de desconto, em reais (cheio - total), seja ele em % ou em R$. */
export function descontoDoItem(item) {
  return reais(Math.max(0, brutoDoItemEmCentavos(item) - centavos(totalDoItem(item))));
}

/**
 * Os campos de desconto de um item, conferidos: `{ descontoTipo, descontoValor, descontoPercentual }`. Em R$ o percentual
 * e o equivalente (2 casas) e o valor para no cheio da linha; em % o valor fica 0.
 */
export function descontoConferidoDoItem(item) {
  if (!descontoDoItemEmReais(item)) return { descontoTipo: "PERCENTUAL", descontoValor: 0, descontoPercentual: Math.round(Math.min(100, Math.max(0, Number(item?.descontoPercentual) || 0)) * 100) / 100 };
  const cheio = brutoDoItemEmCentavos(item);
  const valor = Math.min(cheio, Math.max(0, centavos(item.descontoValor)));
  return { descontoTipo: "VALOR", descontoValor: reais(valor), descontoPercentual: cheio > 0 ? Math.round((valor / cheio) * 10_000) / 100 : 0 };
}

/**
 * A soma, em reais, dos descontos de item digitados em R$. O Bling so guarda desconto de item em %, entao no pedido de
 * venda esses reais vao somados ao desconto GERAL (o total fica exato; em % com 2 casas um desconto de R$3,00 numa linha
 * grande viraria R$2,99).
 */
export function descontoEmReaisDosItens(itens = []) {
  return reais(itens.reduce((soma, item) => soma + (descontoDoItemEmReais(item) ? centavos(descontoDoItem(item)) : 0), 0));
}

/**
 * Os totais da proposta. O frete so soma com CIF (no FOB o cliente paga direto a transportadora; Retira e A combinar
 * nao tem valor; no Frete gratis a loja paga). O desconto geral incide sobre o subtotal; o total nunca fica negativo.
 * Custo e lucro (com a margem) so quando TODO item tem custo: com um item sem custo o lucro do total mentiria.
 *
 * Para a tela (pedido do dono em 24/12/2026: "Em subtotal deve mostrar os precos de todos os produtos sem desconto, em
 * desconto deve somar desconto aplicado em cada produto e desconto geral"): `bruto` e o preco cheio dos produtos,
 * `descontoDosItens` a soma dos descontos das linhas e `descontoTotal` = itens + geral. `subtotal` e `desconto` continuam
 * sendo os produtos ja com o desconto das linhas e so o desconto geral (o geral em % vale depois dos itens), que e o que
 * o PDF, o pedido do Bling e as parcelas leem.
 */
export function totaisDaProposta({ itens = [], descontoTipo = null, descontoValor = 0, fretePorConta = "A_COMBINAR", frete = 0, freteDiluido = false }) {
  let subtotal = 0;
  let bruto = 0;
  let custo = 0;
  let todosComCusto = itens.length > 0;
  for (const item of itens) {
    subtotal += centavos(totalDoItem(item));
    bruto += brutoDoItemEmCentavos(item);
    if (item.custoUnitario === null || item.custoUnitario === undefined || item.custoUnitario === "") todosComCusto = false;
    else custo += Math.round((Number(item.quantidade) || 0) * (Number(item.custoUnitario) || 0) * 100);
  }
  const desconto = Math.min(
    subtotal,
    descontoTipo === "PERCENTUAL" ? Math.round((subtotal * (Number(descontoValor) || 0)) / 100) : centavos(descontoValor),
  );
  // Frete diluido: o frete que entra e o que cabe nos precos arredondados (a soma das linhas com o frete menos o subtotal).
  const freteNoTotal =
    fretePorConta !== "CIF"
      ? 0
      : freteDiluido && centavos(frete) > 0 && subtotal > 0
        ? itensComFreteDiluido(itens, frete).reduce((soma, item) => soma + centavos(totalDoItem(item)), 0) - subtotal
        : centavos(frete);
  const total = Math.max(0, subtotal - desconto + freteNoTotal);
  const vendaSemFrete = subtotal - desconto;
  return {
    subtotal: reais(subtotal),
    desconto: reais(desconto),
    bruto: reais(bruto),
    descontoDosItens: reais(Math.max(0, bruto - subtotal)),
    descontoTotal: reais(Math.max(0, bruto - subtotal) + desconto),
    descontoEmReaisDosItens: descontoEmReaisDosItens(itens),
    frete: reais(freteNoTotal),
    total: reais(total),
    numeroDeItens: itens.length,
    custo: todosComCusto ? reais(custo) : null,
    lucro: todosComCusto ? reais(vendaSemFrete - custo) : null,
    // MARGEM: lucro / venda (pedido do dono em 23/12/2026: "Quero que mude tudo para margem"; era o markup, lucro / custo).
    // A chave `markup` ficou porque a tela e o PDF a leem.
    markup: todosComCusto && custo > 0 && vendaSemFrete > 0 ? ((vendaSemFrete - custo) / vendaSemFrete) * 100 : null,
  };
}

/**
 * Os itens com o frete do CIF diluido no preco (pedido do dono em 17/11/2026: "diluido proporcionalmente em cada produto
 * da cotacao"): cada item com valor leva uma parte do frete proporcional ao total dele, o ultimo leva o resto dos
 * centavos, e o preco unitario novo (4 casas) ja considera a quantidade e o desconto do item. Sem frete, os itens voltam
 * iguais. O total da proposta nao muda; quem mostra troca o "Frete" do quadro por "Incluso nos produtos".
 */
export function itensComFreteDiluido(itens = [], frete = 0) {
  const freteEmCentavos = centavos(frete);
  const totais = itens.map((item) => centavos(totalDoItem(item)));
  const soma = totais.reduce((a, b) => a + b, 0);
  if (!(freteEmCentavos > 0) || !(soma > 0)) return itens;
  const ultimo = totais.findLastIndex((total) => total > 0);
  let distribuido = 0;
  return itens.map((item, indice) => {
    if (!(totais[indice] > 0)) return item;
    const parte = indice === ultimo ? freteEmCentavos - distribuido : Math.round((freteEmCentavos * totais[indice]) / soma);
    distribuido += parte;
    // Desconto em R$ na linha (24/12/2026): o valor continua sendo tirado depois, entao o preco novo e o que faz
    // quantidade x preco - desconto dar o total com o frete.
    if (descontoDoItemEmReais(item)) {
      const quantidade = Number(item.quantidade) || 0;
      if (!(quantidade > 0)) return item;
      return { ...item, precoUnitario: Math.round((totais[indice] + parte + centavos(descontoDoItem(item))) / quantidade + Number.EPSILON) / 100 };
    }
    const unidades = (Number(item.quantidade) || 0) * (1 - (Number(item.descontoPercentual) || 0) / 100);
    if (!(unidades > 0)) return item;
    // Em centavos (o dono, 17/11/2026, ao ver "c/ frete R$ 41,888"): o preco com frete e arredondado para o centavo, e o
    // total da proposta passa a ser a soma das linhas (totaisDaProposta com freteDiluido), entao o frete embutido pode
    // diferir uns centavos do digitado, mas tela, PDF e pedido do Bling fecham iguais.
    return { ...item, precoUnitario: Math.round(((totais[indice] + parte) / unidades) + Number.EPSILON) / 100 };
  });
}

/** Margem do item (lucro sobre a venda, desde 23/12/2026; o nome ficou), com o desconto do item. Sem custo ou sem venda = null. */
export function markupDoItem(item) {
  const custo = Number(item.custoUnitario);
  if (!(custo > 0)) return null;
  const venda = totalDoItem(item) / (Number(item.quantidade) || 1);
  return venda > 0 ? ((venda - custo) / venda) * 100 : null;
}

/**
 * "Pronta entrega" ou "10 dias". O prazo do item e sempre em dias CORRIDOS (pedido do dono em 24/12/2026: "todos os dias
 * do prazo devem ser usados sempre dias corridos", na venda e na proposta); ate ali o texto dizia "dias úteis". O campo
 * `prazoDiasUteis` guarda o nome antigo da coluna, e o numero gravado nao mudou.
 */
export function textoDoPrazo({ prontaEntrega, prazoDiasUteis }) {
  if (prontaEntrega || !(Number(prazoDiasUteis) > 0)) return "Pronta entrega";
  const dias = Number(prazoDiasUteis);
  return `${dias} ${dias === 1 ? "dia" : "dias"}`;
}

/** O prazo geral da proposta = o maior dos itens ("Pronta entrega" quando todos sao). */
export function prazoGeral(itens = []) {
  let maior = 0;
  for (const item of itens) if (!item.prontaEntrega && Number(item.prazoDiasUteis) > maior) maior = Number(item.prazoDiasUteis);
  return textoDoPrazo({ prontaEntrega: maior === 0, prazoDiasUteis: maior });
}

/**
 * O "Prazo de entrega" da faixa do PDF e do link (pedido do dono em 17/11/2026, Opcao 2): com os itens em prazos
 * diferentes, "Varia por item" e embaixo "Veja a coluna Prazo"; com todos iguais, o prazo deles.
 */
export function prazoDaFaixa(itens = []) {
  const textos = new Set(itens.map((item) => textoDoPrazo(item)));
  return textos.size > 1 ? "Varia por item\nVeja a coluna Prazo" : prazoGeral(itens);
}

export function estaAberta(situacao) {
  return SITUACOES_ABERTAS.includes(situacao);
}

/** O "!" de contato: aberta e a data de contato chegou (hoje ou ja passou). */
export function precisaContato({ situacao, proximoContato }, hoje = hojeEmSaoPaulo()) {
  const data = dataISO(proximoContato);
  return estaAberta(situacao) && Boolean(data) && data <= hoje;
}

/** Vence sozinha: aberta e a validade ja passou (o dia da validade ainda vale). */
export function deveVencer({ situacao, validadeAte }, hoje = hojeEmSaoPaulo()) {
  const data = dataISO(validadeAte);
  return estaAberta(situacao) && Boolean(data) && data < hoje;
}

export function podeIrPara(de, para) {
  return (PROXIMAS_SITUACOES[de] ?? []).includes(para);
}

const semAcentoMinusculo = (texto) =>
  String(texto ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

/**
 * As parcelas e a entrada que a condicao pede, lidas do NOME dela (pedido do dono em 17/11/2026: "30/60/90 dias" = 3
 * parcelas; "50% de entrada + 50% na entrega" = entrada de 50% e 1 parcela). A condicao nao tem campos proprios para isso,
 * e o nome ja diz: "N% de entrada" e a entrada; "Nx" sao N parcelas ("Cartao em ate 12x" = 12, o maximo, que se corrige);
 * prazos com barra ("28/56") sao uma parcela cada; o resto ("30 dias", "A vista", "Antecipado") e 1 parcela sem entrada.
 * "A combinar" (ou sem nome) devolve null: nao mexe no que o operador ja pos.
 */
export function planoDaCondicao(nome) {
  const texto = semAcentoMinusculo(nome).trim();
  // "Entrada + parcelas" (23/12/2026) nao diz quantas nem quanto: fica o que o operador digitou.
  if (!texto || /combinar/.test(texto) || /entrada\s*\+\s*parcelas/.test(texto)) return null;
  const entrada = texto.match(/(\d+(?:[.,]\d+)?)\s*%\s*de\s+entrada/);
  const vezes = texto.match(/(\d+)\s*x\b/);
  const prazos = texto.match(/\d+(?:\s*\/\s*\d+)+/);
  const parcelas = vezes ? Number(vezes[1]) : prazos ? prazos[0].split("/").length : 1;
  return { parcelas: Math.min(Math.max(parcelas, 1), 48), entradaPercentual: entrada ? Math.min(Number(entrada[1].replace(",", ".")), 100) : 0 };
}

/**
 * O valor da entrada e de cada parcela (pedido do dono em 17/11/2026): a entrada sai do total e o resto se divide pelas
 * parcelas, em centavos. A ultima parcela pode diferir em 1 centavo; a tela e o PDF mostram a parcela arredondada.
 */
export function valoresDoPagamento({ total, parcelas, entradaPercentual, entradaTipo = "PERCENTUAL", entradaValor = 0 }) {
  const totalEmCentavos = centavos(total);
  // Entrada em R$ (17/11/2026): o valor digitado, nunca acima do total; em %: a porcentagem do total.
  const entrada =
    entradaTipo === "VALOR"
      ? Math.min(Math.max(centavos(entradaValor), 0), totalEmCentavos)
      : Math.round((totalEmCentavos * Math.min(Math.max(Number(entradaPercentual) || 0, 0), 100)) / 100);
  const restante = totalEmCentavos - entrada;
  const vezes = Math.max(1, Math.floor(Number(parcelas) || 1));
  return { entrada: entrada / 100, restante: restante / 100, parcela: Math.round(restante / vezes) / 100, parcelas: vezes };
}

/**
 * "Entrada + parcelas" (condicao criada a pedido do dono em 23/12/2026): o operador diz a entrada e quantas parcelas; o
 * nome nao traz prazo nenhum, entao as parcelas sao mensais a partir de 30 dias (mesmo com uma so).
 */
export const ehEntradaMaisParcelas = (nome) => /entrada\s*\+\s*parcelas/.test(semAcentoMinusculo(nome));

/**
 * Condicao de UMA parcela so ("A vista", "28 dias", "Antecipado"): a tela trava o campo Parcelas em 1 e esconde a Entrada
 * (pedido do dono em 23/12/2026). Com entrada no nome ("50% de entrada + 30 dias"), "A combinar" ou sem condicao, nao trava.
 */
export function condicaoDeUmaParcela(nome) {
  if (ehEntradaMaisParcelas(nome)) return false;
  const plano = planoDaCondicao(nome);
  return Boolean(plano) && plano.parcelas === 1 && plano.entradaPercentual === 0;
}

/**
 * Os dias de cada parcela, contados de hoje (a condicao conta da emissao da NF, que sai junto do pedido): "28 dias" = [28],
 * "30/60/90 dias" = [30, 60, 90], "3x" = [30, 60, 90] (mensal), "A vista"/"Antecipado"/sem condicao = [0]. Com N parcelas na
 * proposta e a condicao sem prazos, N mensais. Mora aqui (e nao em pedidoDeVenda.js, que le o banco) porque a tela tambem
 * mostra as parcelas (23/12/2026).
 */
export function diasDasParcelas(condicaoNome, parcelas = 1) {
  const texto = semAcentoMinusculo(condicaoNome);
  // So o numero colado em "dias": "50% de entrada + 30 dias" e [30], nao [50].
  const prazos = texto.match(/(\d+(?:\s*\/\s*\d+)*)\s*dias?\b/);
  if (prazos) return prazos[1].split("/").map((dia) => Number(dia.trim()));
  const vezes = Number(texto.match(/(\d+)\s*x\b/)?.[1] ?? parcelas) || 1;
  if (vezes <= 1 && !ehEntradaMaisParcelas(condicaoNome)) return [0];
  return Array.from({ length: Math.min(Math.max(vezes, 1), 48) }, (_, indice) => 30 * (indice + 1));
}

/** Soma dias uteis (segunda a sexta; feriado nao conta) a uma data AAAA-MM-DD. */
export function somarDiasUteis(data, dias) {
  let atual = data;
  let faltam = Math.max(0, Math.floor(Number(dias) || 0));
  while (faltam > 0) {
    atual = somarDias(atual, 1);
    const semana = new Date(`${atual}T12:00:00Z`).getUTCDay();
    if (semana !== 0 && semana !== 6) faltam -= 1;
  }
  return atual;
}

/** Dias que o cliente leva para dar o aceite depois de receber (OC da FIESC/SENAI, item 10: ate 5). Corridos desde 24/12/2026. */
const DIAS_DO_ACEITE = 5;

/**
 * De onde os prazos contam. "28 dias apos o recebimento" (pedido do dono em 30/11/2026, a OC 2822 do SENAI conta do
 * recebimento e aceite da mercadoria): da entrega estimada = hoje + o maior prazo dos itens + 5 dias de aceite, tudo em
 * dias CORRIDOS (Opcao 1 do dono em 24/12/2026; antes eram dias uteis). As outras condicoes contam da emissao da NF, que
 * sai junto do pedido (hoje).
 */
export function inicioDosPrazos(proposta, hoje = hojeEmSaoPaulo()) {
  if (!/receb|entrega|aceite/.test(semAcentoMinusculo(proposta.condicaoNome))) return hoje;
  const prazo = Math.max(0, ...(proposta.itens ?? []).map((item) => (item.prontaEntrega ? 0 : Number(item.prazoDiasUteis) || 0)));
  return somarDias(hoje, prazo + DIAS_DO_ACEITE);
}

export const MAXIMO_DE_PARCELAS_MANUAIS = 48;

/**
 * As parcelas digitadas a mao do pagamento "Personalizado" (pedido do dono em 23/12/2026), conferidas: no maximo uma
 * entrada, que vai na frente; cada linha com data AAAA-MM-DD e valor maior que zero. `null` na entrada = nao e personalizado.
 */
export function conferirParcelasManuais(lista) {
  if (!Array.isArray(lista)) return { parcelas: null, erro: null };
  if (lista.length > MAXIMO_DE_PARCELAS_MANUAIS) return { parcelas: null, erro: `No máximo ${MAXIMO_DE_PARCELAS_MANUAIS} parcelas.` };
  // O valor vem da tela como texto ("40,00") ou ja como numero (MCP, banco).
  const emNumero = (valor) => (typeof valor === "string" && valor.includes(",") ? Number(valor.replace(/\./g, "").replace(",", ".")) : Number(valor));
  const parcelas = lista.map((linha) => ({ entrada: Boolean(linha?.entrada), vencimento: String(linha?.vencimento ?? "").slice(0, 10), valor: centavos(emNumero(linha?.valor)) / 100 }));
  if (parcelas.filter((parcela) => parcela.entrada).length > 1) return { parcelas: null, erro: "Só uma entrada." };
  const invalida = parcelas.find((parcela) => !/^\d{4}-\d{2}-\d{2}$/.test(parcela.vencimento) || Number.isNaN(Date.parse(`${parcela.vencimento}T12:00:00Z`)) || !(parcela.valor > 0));
  if (invalida) return { parcelas: null, erro: "Toda parcela precisa de vencimento e de valor maior que zero." };
  return { parcelas: [...parcelas.filter((parcela) => parcela.entrada), ...parcelas.filter((parcela) => !parcela.entrada)], erro: null };
}

/** Quanto a soma das parcelas manuais passa (positivo) ou falta (negativo) do total, em reais; 0 quando nao e personalizado. */
export function diferencaDasParcelasManuais(parcelasManuais, total) {
  if (!Array.isArray(parcelasManuais)) return 0;
  return (parcelasManuais.reduce((soma, parcela) => soma + centavos(parcela?.valor), 0) - centavos(total)) / 100;
}

/**
 * As parcelas do pagamento, uma por linha, como a tela mostra e o pedido do Bling recebe: [{ entrada, rotulo, vencimento,
 * valor }]. Personalizado: as digitadas, como estao. Pela condicao: a entrada (quando ha) vence hoje e o resto se divide
 * pelos prazos, em centavos, com a diferenca na ultima (a soma tem de bater com o total). `inicio` = de onde os prazos contam.
 */
export function parcelasDoPagamento({ condicaoNome, parcelas, entradaTipo = "PERCENTUAL", entradaPercentual = 0, entradaValor = 0, parcelasManuais = null, total, hoje = hojeEmSaoPaulo(), inicio = hoje }) {
  const rotular = (lista) => {
    let numero = 0;
    return lista.map((parcela) => ({ ...parcela, rotulo: parcela.entrada ? "Entrada" : `Parcela ${(numero += 1)}` }));
  };
  if (Array.isArray(parcelasManuais)) return rotular(parcelasManuais.map((parcela) => ({ entrada: Boolean(parcela.entrada), vencimento: parcela.vencimento, valor: centavos(parcela.valor) / 100 })));
  const dias = diasDasParcelas(condicaoNome, parcelas);
  const valores = valoresDoPagamento({ total, parcelas: dias.length, entradaPercentual, entradaTipo, entradaValor });
  const lista = [];
  if (valores.entrada > 0) lista.push({ entrada: true, vencimento: hoje, valor: valores.entrada });
  let restante = centavos(valores.restante);
  dias.forEach((dia, indice) => {
    const valor = indice === dias.length - 1 ? restante : centavos(valores.parcela);
    restante -= valor;
    lista.push({ entrada: false, vencimento: somarDias(inicio, dia), valor: valor / 100 });
  });
  return rotular(lista.filter((parcela) => parcela.valor > 0));
}

const emReais = formatoDeMoeda();

/**
 * O resumo do pagamento que vai no PDF: "Boleto · entrada de 30% (R$ 507,00) · 3x de R$ 394,00" + o texto livre. Com o
 * total (`total` ou `totais.total` da proposta lida), os valores em reais entram (17/11/2026); sem ele, so "3x".
 */
// `formaNaLinhaDeBaixo` (faixa do PDF, pedido do dono em 17/11/2026): a forma sai numa linha propria, "Método: Transferência".
export function textoDoPagamento({ condicaoNome, formaPagamento, parcelas, entradaPercentual, entradaTipo = "PERCENTUAL", entradaValor = 0, parcelasManuais = null, pagamentoTexto, total, totais, formaNaLinhaDeBaixo = false }) {
  // Personalizado (23/12/2026): o resumo e a lista das parcelas digitadas, "entrada de R$40,00 em 23/12/2026 · R$60,00 em 15/01/2027".
  if (Array.isArray(parcelasManuais)) {
    const dia = (data) => String(data ?? "").split("-").reverse().join("/");
    const linhas = parcelasManuais.map((parcela) => `${parcela.entrada ? "entrada de " : ""}${emReais.format(Number(parcela.valor) || 0)} em ${dia(parcela.vencimento)}`);
    const resumoManual = [formaPagamento && !formaNaLinhaDeBaixo ? formaPagamento : "", ...linhas].filter(Boolean).join(" · ");
    return [resumoManual, formaPagamento && formaNaLinhaDeBaixo ? `Método: ${formaPagamento}` : "", String(pagamentoTexto ?? "").trim()].filter(Boolean).join("\n");
  }
  const partes = [];
  const valorTotal = Number(total ?? totais?.total);
  const valores = Number.isFinite(valorTotal) && valorTotal > 0 ? valoresDoPagamento({ total: valorTotal, parcelas, entradaPercentual, entradaTipo, entradaValor }) : null;
  const emReaisNaEntrada = entradaTipo === "VALOR";
  const temEntrada = emReaisNaEntrada ? Number(entradaValor) > 0 : Number(entradaPercentual) > 0;
  // Condicao em dias ("7 dias", "28/56 dias"): conta da emissao da nota fiscal (melhoria 7 aprovada pelo dono em 17/11/2026;
  // no mesmo dia ele pediu o formato curto "7 dias após emissão da NF", para caber numa linha).
  if (condicaoNome) partes.push(/^\s*\d+(\s*\/\s*\d+)*\s*dias?\s*$/i.test(condicaoNome) ? `${condicaoNome.trim()} após emissão da NF` : condicaoNome);
  if (formaPagamento && !formaNaLinhaDeBaixo) partes.push(formaPagamento);
  if (temEntrada && emReaisNaEntrada) partes.push(`entrada de ${emReais.format(valores ? valores.entrada : Number(entradaValor))}`);
  else if (temEntrada) {
    const pct = String(Number(entradaPercentual)).replace(".", ",");
    partes.push(valores ? `entrada de ${pct}% (${emReais.format(valores.entrada)})` : `entrada de ${pct}%`);
  }
  if (Number(parcelas) > 1) partes.push(valores ? `${Number(parcelas)}x de ${emReais.format(valores.parcela)}` : `${Number(parcelas)}x`);
  else if (valores && temEntrada) partes.push(`saldo de ${emReais.format(valores.restante)}`);
  const resumo = partes.join(" · ");
  const livre = String(pagamentoTexto ?? "").trim();
  const forma = formaPagamento && formaNaLinhaDeBaixo ? `Método: ${formaPagamento}` : "";
  return [resumo, forma, livre].filter(Boolean).join("\n");
}

/** O que falta para gerar o PDF: item sem nome (nem do Rise nem do cliente) e proposta sem item (o motivo do botao). */
export function pendenciasDoPdf({ clienteNome, itens = [], mostrarMarcaModelo = false, parcelasManuais = null, totais = null }) {
  const pendencias = [];
  if (!String(clienteNome ?? "").trim()) pendencias.push("Informe o cliente.");
  if (itens.length === 0) pendencias.push("Inclua ao menos um item.");
  // Pagamento personalizado (23/12/2026): parcelas que nao fecham com o total sairiam erradas no PDF.
  if (Array.isArray(parcelasManuais) && totais && (parcelasManuais.length === 0 || diferencaDasParcelasManuais(parcelasManuais, totais.total) !== 0)) pendencias.push("As parcelas do pagamento personalizado não fecham com o total.");
  const semNome = itens.filter((item) => !nomeDoItemParaOCliente(item)).length;
  if (semNome) pendencias.push(`${semNome} item(ns) sem o produto.`);
  // A proposta mostra Marca / Modelo (SENAI, 13/11/2026; desde 24/11/2026 a caixa e da proposta, vinda do cadastro do
  // cliente): item sem marca ou sem modelo trava o PDF.
  if (mostrarMarcaModelo) {
    const semMarca = itens.filter((item) => !String(item.marca ?? "").trim() || !String(item.modelo ?? "").trim()).length;
    if (semMarca) pendencias.push(`${semMarca} item(ns) sem marca ou modelo (Marca/Modelo no PDF está marcado).`);
  }
  return pendencias;
}

/** "Valor para faturamento mínimo: R$ 50,00" (SENAI pede neste formato; 13/11/2026). Sem valor = null. */
export function textoDoFaturamentoMinimo(valor) {
  const numero = Number(valor);
  if (!(numero > 0)) return null;
  return `Valor para faturamento mínimo: ${emDinheiro(numero).replace(/\s/g, " ")}`;
}

/** Link do WhatsApp: telefone em digitos com DDD (lib/telefone.js) e a mensagem. Sem telefone valido = null. */
export function linkDoWhatsApp(telefone, mensagem) {
  const digitos = String(telefone ?? "").replace(/\D/g, "");
  if (digitos.length < 10) return null;
  return `https://wa.me/55${digitos}?text=${encodeURIComponent(mensagem)}`;
}

export function mensagemDoWhatsApp({ numero, nome, link }) {
  const ola = nome ? `Olá, ${String(nome).split(" ")[0]}!` : "Olá!";
  return `${ola} Segue a ${numeroDaProposta(numero)} da 4hobby: ${link}`;
}

// ---------------------------------------------------------------- condicoes do cliente (24/11/2026)
// Substituem os padroes de proposta de 13/11/2026 (tabela PadraoDeProposta e camposDoPadrao, removidos).

/**
 * A regra geral, quando o cliente nao diz nada: era o padrao "Cliente comum" (13/11/2026), que deixou de ser linha do
 * banco quando as condicoes foram para o cadastro do cliente.
 */
export const CONDICOES_GERAIS = { validadeDias: 15, fretePorConta: "A_COMBINAR", garantia: "90 dias" };

const preenchido = (valor) => valor !== null && valor !== undefined && String(valor).trim() !== "";
const textoOuNulo = (valor) => (preenchido(valor) ? String(valor).trim() : null);

/**
 * O cliente tem condicoes comerciais proprias? Transportadora e condicao preferida NAO contam: muitos clientes de hoje so
 * tem uma delas, e conta-las faria a regra geral apagar o que o operador ja pos na proposta desses clientes. A observacao
 * da NF conta (senao o cliente que so tem ela nunca a levaria a proposta).
 */
export function temCondicoes(cliente) {
  if (!cliente) return false;
  const textos = [
    cliente.propostaValidadeDias,
    cliente.propostaFormaPagamento,
    cliente.propostaPagamentoTexto,
    cliente.propostaFretePorConta,
    cliente.propostaGarantia,
    cliente.propostaAc,
    cliente.propostaObservacoes,
    cliente.propostaExigencias,
    cliente.notaFiscalObservacao,
  ];
  const caixas = [cliente.propostaFreteDiluido, cliente.propostaMarcaModelo, cliente.propostaAssinar, cliente.propostaFaturamentoMinimo];
  return textos.some(preenchido) || caixas.some((caixa) => caixa === true);
}

/**
 * Os campos da proposta pelas condicoes do cliente (nomes do formulario do editor). TODOS vem: o que o cliente deixa
 * vazio sai da regra geral, senao trocar do cliente A para o B deixaria rastro de A. Transportadora e condicao so vem
 * quando o cliente tem uma (costumam sair da cotacao do frete). `cliente` nulo = so a regra geral. Texto vazio = null.
 */
export function condicoesDoCliente(cliente, { hoje = hojeEmSaoPaulo() } = {}) {
  const c = cliente ?? {};
  const fretePorConta = c.propostaFretePorConta || CONDICOES_GERAIS.fretePorConta;
  const campos = { validadeAte: somarDias(hoje, Number(c.propostaValidadeDias) || CONDICOES_GERAIS.validadeDias) };
  if (c.condicaoPagamentoId) campos.condicaoPagamentoId = c.condicaoPagamentoId;
  campos.formaPagamento = textoOuNulo(c.propostaFormaPagamento);
  campos.pagamentoTexto = textoOuNulo(c.propostaPagamentoTexto);
  campos.fretePorConta = fretePorConta;
  // Diluir o frete so existe no CIF (a mesma regra do esquema da proposta).
  campos.freteDiluido = fretePorConta === "CIF" && c.propostaFreteDiluido === true;
  if (c.transportadoraId) campos.transportadoraId = c.transportadoraId;
  campos.garantia = garantiaCurta(c.propostaGarantia || CONDICOES_GERAIS.garantia);
  // O A/C vai pelo nome: o Salvar liga ao contato do cliente com o mesmo nome, ou fica como texto (17/11/2026).
  campos.contatoId = null;
  campos.contatoNome = textoOuNulo(c.propostaAc);
  campos.observacoesCliente = textoOuNulo(c.propostaObservacoes);
  campos.observacoesNf = textoOuNulo(c.notaFiscalObservacao);
  campos.assinarDigitalmente = c.propostaAssinar === true;
  campos.mostrarMarcaModelo = c.propostaMarcaModelo === true;
  campos.mostrarFaturamentoMinimo = c.propostaFaturamentoMinimo === true;
  campos.condicoesDoClienteId = cliente?.id ?? null;
  return campos;
}

/**
 * O que muda na proposta ao ligar um cliente: a MESMA regra na tela e no Salvar (pedido do dono em 24/11/2026: "a
 * proposta deve se adequar com as condicoes salvas no cadastro", com "os campos abertos para modificacao").
 *  - cliente com condicoes, ainda nao aplicadas: as dele;
 *  - o mesmo cliente de novo: nada (o operador editou depois, e o Salvar seguinte nao pode desfazer);
 *  - cliente sem condicoes e a proposta com as de outro cliente: a regra geral (sem o "28 dias da FIESC" do anterior);
 *  - cliente sem condicoes e proposta sem marcador: nada; so a tela (`preencherVazios`) poe a transportadora e a condicao
 *    preferidas onde o campo esta vazio, como antes. No servidor isso repreencheria o campo esvaziado de proposito.
 */
export function camposAoLigarCliente(cliente, formulario = {}, { hoje = hojeEmSaoPaulo(), preencherVazios = false } = {}) {
  if (!cliente) return {};
  if (temCondicoes(cliente)) return formulario.condicoesDoClienteId === cliente.id ? {} : condicoesDoCliente(cliente, { hoje });
  if (formulario.condicoesDoClienteId) return condicoesDoCliente(null, { hoje });
  if (!preencherVazios) return {};
  const campos = {};
  if (!formulario.transportadoraId && cliente.transportadoraId) campos.transportadoraId = cliente.transportadoraId;
  if (!formulario.condicaoPagamentoId && cliente.condicaoPagamentoId) campos.condicaoPagamentoId = cliente.condicaoPagamentoId;
  return campos;
}

/** As exigencias do padrao, uma por linha (o painel do editor). */
export function linhasDasExigencias(exigencias) {
  return String(exigencias ?? "")
    .split(/\r?\n/)
    .map((linha) => linha.trim())
    .filter(Boolean);
}
