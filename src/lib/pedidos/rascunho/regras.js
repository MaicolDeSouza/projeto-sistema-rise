/**
 * Regras puras do rascunho de venda (spec 2026-12-23-venda-editavel-design.md; pedido do dono em 23/12/2026: "Criar um
 * botao para clonar venda, onde a venda sera clonada, ai sim e possivel editar os dados"). O rascunho vive so no Rise ate o
 * "Confirmar venda", que cria o pedido no Bling pelo mesmo corpo da proposta (`montarCorpoDoPedido`).
 *
 * Item do rascunho: { produtoId|null, sku, titulo, quantidade, precoUnitario, descontoPercentual, precoDeOrigem|null,
 * idNoBling? },
 * sempre em UNIDADES DO PRODUTO DO RISE (o kit do anuncio vira quantidade x pecas), porque e isso que o Bling baixa.
 */

import { cotacaoDoFreteValida } from "@/lib/propostas/esquema";
import { FALTA_O_PAGAMENTO, pagamentoDefinido } from "@/lib/pedidos/pagamentoGuardado";
import { brutoDoItemEmCentavos, conferirParcelasManuais, descontoConferidoDoItem, descontoEmReaisDosItens, diferencaDasParcelasManuais, FRETES_COM_TRANSPORTE, totalDoItem as totalDoItemDaProposta } from "@/lib/propostas/regras";

export const FRETES_DO_RASCUNHO = ["A_COMBINAR", "CIF", "FOB", "GRATIS", "RETIRA"];
export const MAXIMO_DE_PARCELAS = 12;
export const MAXIMO_DE_ITENS = 200;

const centavos = (valor) => Math.round((Number(valor) || 0) * 100);
const reais = (emCentavos) => emCentavos / 100;
const quatroCasas = (valor) => Math.round((Number(valor) || 0) * 10_000) / 10_000;
const texto = (valor, maximo) => {
  const aparado = String(valor ?? "").trim();
  return aparado ? aparado.slice(0, maximo) : null;
};

/** O total da linha: quantidade x preco, menos o desconto dela (em % ou em R$, a mesma conta da proposta). */
export function totalDoItem(item) {
  return totalDoItemDaProposta(item);
}

/** O desconto geral em reais: o digitado, ou o percentual sobre os produtos JA com o desconto dos itens (24/12/2026). */
export function descontoGeralEmReais({ itens = [], descontoGeral = 0, descontoGeralTipo = "VALOR", descontoGeralPercentual = 0 }) {
  if (descontoGeralTipo !== "PERCENTUAL") return reais(Math.max(0, centavos(descontoGeral)));
  const produtos = itens.reduce((soma, item) => soma + centavos(totalDoItem(item)), 0);
  return reais(Math.round((produtos * Math.min(100, Math.max(0, Number(descontoGeralPercentual) || 0))) / 100));
}

/**
 * `produtos` ja vem com o desconto de cada linha (como na proposta); `desconto` e so o desconto geral, limitado aos
 * produtos; o frete so entra no total quando e por nossa conta e cobrado do cliente (CIF), igual a proposta (no FOB o
 * cliente paga a transportadora; no Frete gratis a loja paga). Para a tela (24/12/2026): `bruto` e o preco cheio,
 * `descontoDosItens` a soma dos descontos das linhas e `descontoTotal` = itens + geral.
 */
export function totaisDoRascunho({ itens = [], descontoGeral = 0, descontoGeralTipo = "VALOR", descontoGeralPercentual = 0, frete = 0, fretePorConta = "A_COMBINAR" }) {
  const produtos = itens.reduce((soma, item) => soma + centavos(totalDoItem(item)), 0);
  const bruto = itens.reduce((soma, item) => soma + brutoDoItemEmCentavos(item), 0);
  const desconto = Math.min(produtos, centavos(descontoGeralEmReais({ itens, descontoGeral, descontoGeralTipo, descontoGeralPercentual })));
  const freteNoTotal = fretePorConta === "CIF" ? Math.max(0, centavos(frete)) : 0;
  const dosItens = Math.max(0, bruto - produtos);
  return {
    produtos: reais(produtos),
    desconto: reais(desconto),
    bruto: reais(bruto),
    descontoDosItens: reais(dosItens),
    descontoTotal: reais(dosItens + desconto),
    descontoEmReaisDosItens: descontoEmReaisDosItens(itens),
    frete: reais(freteNoTotal),
    total: reais(Math.max(0, produtos - desconto + freteNoTotal)),
  };
}

const parcelasMarcadas = (lista) => {
  const numeros = [...new Set((Array.isArray(lista) ? lista : []).map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= 48))].sort((a, b) => a - b);
  return numeros.length ? numeros : null;
};

/**
 * Confere o que a tela mandou. Devolve os dados limpos ou a lista de erros, cada um com a `linha` (indice do item) ou
 * null quando e do rascunho inteiro: a tela aponta o campo.
 */
export function validarRascunho(entrada = {}) {
  const erros = [];
  const brutos = Array.isArray(entrada.itens) ? entrada.itens : [];
  if (brutos.length > MAXIMO_DE_ITENS) erros.push({ linha: null, texto: `No máximo ${MAXIMO_DE_ITENS} itens por venda.` });
  const itens = brutos.slice(0, MAXIMO_DE_ITENS).map((item, linha) => {
    const quantidade = Number(item?.quantidade);
    const precoUnitario = Number(item?.precoUnitario);
    const descontoPercentual = Number(item?.descontoPercentual ?? 0);
    if (!Number.isInteger(quantidade) || quantidade < 1) erros.push({ linha, texto: "A quantidade precisa ser um número inteiro a partir de 1." });
    if (!Number.isFinite(precoUnitario) || precoUnitario < 0) erros.push({ linha, texto: "O valor unitário não pode ser negativo." });
    if (!Number.isFinite(descontoPercentual) || descontoPercentual < 0 || descontoPercentual > 100) erros.push({ linha, texto: "O desconto vai de 0 a 100%." });
    // Desconto em R$ na linha (24/12/2026): nunca maior que a propria linha.
    const emReais = item?.descontoTipo === "VALOR";
    const descontoValor = emReais ? Number(item?.descontoValor ?? 0) : 0;
    if (emReais && (!Number.isFinite(descontoValor) || descontoValor < 0)) erros.push({ linha, texto: "O desconto não pode ser negativo." });
    else if (emReais && centavos(descontoValor) > brutoDoItemEmCentavos({ quantidade, precoUnitario })) erros.push({ linha, texto: "O desconto é maior que o total do item." });
    const titulo = texto(item?.titulo, 300);
    if (!titulo) erros.push({ linha, texto: "O item está sem descrição." });
    const origem = item?.precoDeOrigem;
    return {
      // So na edicao de uma venda do Bling: a linha do pedido de la, que o Salvar manda de volta para o Bling mante-la.
      ...(item?.idNoBling ? { idNoBling: String(item.idNoBling).slice(0, 30) } : {}),
      produtoId: item?.produtoId ? String(item.produtoId) : null,
      sku: texto(item?.sku, 80),
      titulo,
      quantidade,
      precoUnitario: quatroCasas(precoUnitario),
      ...descontoConferidoDoItem({ quantidade, precoUnitario, descontoPercentual, descontoTipo: emReais ? "VALOR" : "PERCENTUAL", descontoValor }),
      precoDeOrigem: origem === null || origem === undefined || origem === "" || !Number.isFinite(Number(origem)) ? null : quatroCasas(origem),
      // Foto do item SEM cadastro (23/12/2026): so o nome gerado pelo Rise; com produto, a foto e a do cadastro.
      ...(!item?.produtoId && /^[0-9a-f]{32}\.jpg$/.test(item?.fotoDoItem ?? "") ? { fotoDoItem: item.fotoDoItem } : {}),
      // Prazo e observacao do item (24/12/2026), como na proposta: SO no Rise (PDF, link e a tela da venda); nada
      // disto vai ao Bling nem a nota. So entram quando preenchidos, para o item antigo continuar igual.
      ...(item?.prontaEntrega === false && Number.isInteger(Number(item?.prazoDiasUteis)) && Number(item.prazoDiasUteis) > 0 ? { prontaEntrega: false, prazoDiasUteis: Math.min(999, Number(item.prazoDiasUteis)) } : {}),
      ...(texto(item?.observacao, 500) ? { observacao: texto(item.observacao, 500) } : {}),
    };
  });
  // O desconto geral em % (24/12/2026) vira reais aqui, sobre os produtos ja com o desconto dos itens; a coluna em
  // reais continua sendo a que o resto do Rise le.
  const descontoGeralTipo = entrada.descontoGeralTipo === "PERCENTUAL" ? "PERCENTUAL" : "VALOR";
  const descontoGeralPercentual = descontoGeralTipo === "PERCENTUAL" ? Number(entrada.descontoGeralPercentual ?? 0) : 0;
  if (!Number.isFinite(descontoGeralPercentual) || descontoGeralPercentual < 0 || descontoGeralPercentual > 100) erros.push({ linha: null, texto: "O desconto geral vai de 0 a 100%." });
  const descontoGeral = descontoGeralTipo === "PERCENTUAL" ? (erros.length ? 0 : descontoGeralEmReais({ itens, descontoGeralTipo, descontoGeralPercentual })) : Number(entrada.descontoGeral ?? 0);
  const frete = Number(entrada.frete ?? 0);
  const parcelas = Number(entrada.parcelas ?? 1);
  const fretePorConta = FRETES_DO_RASCUNHO.includes(entrada.fretePorConta) ? entrada.fretePorConta : "A_COMBINAR";
  if (!Number.isFinite(descontoGeral) || descontoGeral < 0) erros.push({ linha: null, texto: "O desconto geral não pode ser negativo." });
  if (!Number.isFinite(frete) || frete < 0) erros.push({ linha: null, texto: "O frete não pode ser negativo." });
  if (!Number.isInteger(parcelas) || parcelas < 1 || parcelas > MAXIMO_DE_PARCELAS) erros.push({ linha: null, texto: `As parcelas vão de 1 a ${MAXIMO_DE_PARCELAS}.` });
  // A entrada e o Personalizado, como na proposta (23/12/2026).
  const entradaTipo = entrada.entradaTipo === "VALOR" ? "VALOR" : "PERCENTUAL";
  const entradaPercentual = entradaTipo === "PERCENTUAL" ? Number(entrada.entradaPercentual ?? 0) : 0;
  const entradaValor = entradaTipo === "VALOR" ? Number(entrada.entradaValor ?? 0) : 0;
  if (!Number.isFinite(entradaPercentual) || entradaPercentual < 0 || entradaPercentual > 100) erros.push({ linha: null, texto: "Entrada de 0 a 100%." });
  if (!Number.isFinite(entradaValor) || entradaValor < 0) erros.push({ linha: null, texto: "Entrada inválida." });
  const comTransporte = FRETES_COM_TRANSPORTE.includes(fretePorConta);
  if (entrada.cotacaoDoFrete && !cotacaoDoFreteValida(entrada.cotacaoDoFrete)) erros.push({ linha: null, texto: "Simulação de frete inválida." });
  const manuais = conferirParcelasManuais(entrada.parcelasManuais);
  if (manuais.erro) erros.push({ linha: null, texto: manuais.erro });
  if (!erros.length && centavos(descontoGeral) > centavos(totaisDoRascunho({ itens }).produtos)) erros.push({ linha: null, texto: "O desconto geral é maior que o total dos produtos." });
  if (erros.length) return { ok: false, erros };
  return {
    ok: true,
    dados: {
      clienteId: entrada.clienteId ? String(entrada.clienteId) : null,
      itens,
      descontoGeral: reais(centavos(descontoGeral)),
      descontoGeralTipo,
      descontoGeralPercentual: Math.round(descontoGeralPercentual * 100) / 100,
      frete: reais(centavos(frete)),
      fretePorConta,
      // Transportadora e simulacao so fazem sentido com transporte (CIF ou FOB). A simulacao fica guardada mesmo com
      // o frete trocado a mao: na venda ela e um registro do que foi simulado (a tela mostra o valor dela).
      transportadoraNome: comTransporte ? texto(entrada.transportadoraNome, 120) : null,
      cotacaoDoFrete: comTransporte && entrada.cotacaoDoFrete ? entrada.cotacaoDoFrete : null,
      formaPagamento: texto(entrada.formaPagamento, 60),
      condicaoNome: manuais.parcelas ? null : texto(entrada.condicaoNome, 120),
      parcelas: manuais.parcelas ? Math.max(1, manuais.parcelas.filter((parcela) => !parcela.entrada).length) : parcelas,
      entradaTipo: manuais.parcelas ? "PERCENTUAL" : entradaTipo,
      entradaPercentual: manuais.parcelas ? 0 : Math.round(entradaPercentual * 100) / 100,
      entradaValor: manuais.parcelas ? 0 : reais(centavos(entradaValor)),
      parcelasManuais: manuais.parcelas,
      ocCliente: texto(entrada.ocCliente, 60),
      observacoesNf: texto(entrada.observacoesNf, 2000),
      observacoesInternas: texto(entrada.observacoesInternas, 2000),
      garantia: texto(entrada.garantia, 120),
      vendedor: texto(entrada.vendedor, 120),
      // Venda nova: as parcelas marcadas como pagas antes de confirmar (25/12/2026), pelo numero da linha.
      parcelasPagas: parcelasMarcadas(entrada.parcelasPagas),
      semNf: entrada.semNf === true,
    },
  };
}

/**
 * Os itens de uma venda (formato de `lerPedidoDeVenda`) como itens de rascunho. A venda guarda kits do anuncio
 * (`quantidade` x `quantidadeDoKit` pecas, `precoUnitario` por kit, `desconto` em R$ na linha); o rascunho guarda pecas do
 * produto do Rise, com o preco por peca e o desconto em %. Item sem produto do Rise vem com `produtoId` nulo: o Confirmar
 * recusa ate o operador trocar.
 */
export function itensDoClone(pedido) {
  return (pedido?.itens ?? []).map((item) => {
    const porKit = Math.max(1, Number(item.quantidadeDoKit) || 1);
    // Na venda gravada a `quantidade` ja vem em PECAS (kits x pecas do kit, `casarItens`); o preco e o do kit.
    const pecas = Math.max(1, Number(item.quantidade) || 1);
    const kits = pecas / porKit;
    const cheio = (Number(item.precoUnitario) || 0) * kits;
    const precoUnitario = quatroCasas((Number(item.precoUnitario) || 0) / porKit);
    const desconto = Number(item.desconto) || 0;
    return {
      produtoId: item.produtoId ?? null,
      sku: item.produto?.sku ?? item.codigoNaOrigem ?? null,
      titulo: item.produto?.tituloBase ?? item.titulo,
      quantidade: pecas,
      precoUnitario,
      descontoPercentual: cheio > 0 && desconto > 0 ? Math.min(100, Math.round((desconto / cheio) * 10_000) / 100) : 0,
      precoDeOrigem: precoUnitario,
    };
  });
}

/** O que impede o "Confirmar venda" (vazio = pode). `produtosNoBling`: Map do produtoId para o id no Bling (ou null). */
export function impedimentosDeConfirmar(rascunho, produtosNoBling = new Map()) {
  const motivos = [];
  const itens = rascunho?.itens ?? [];
  if (!rascunho?.clienteId) motivos.push("Escolha o cliente.");
  if (!itens.length) motivos.push("O rascunho não tem itens.");
  if (itens.length && totaisDoRascunho(rascunho).total > 0 && !pagamentoDefinido(rascunho)) motivos.push(FALTA_O_PAGAMENTO);
  // Pagamento personalizado (23/12/2026): o Bling recusa parcelas que nao somam o total.
  if (Array.isArray(rascunho?.parcelasManuais) && (rascunho.parcelasManuais.length === 0 || diferencaDasParcelasManuais(rascunho.parcelasManuais, totaisDoRascunho(rascunho).total) !== 0)) {
    motivos.push("As parcelas do pagamento personalizado não fecham com o total.");
  }
  // Item sem cadastro no Rise (pedido do dono em 23/12/2026) NAO impede: vai ao Bling como linha solta, sem produto.
  const foraDoBling = [...new Set(itens.filter((item) => item.produtoId && !produtosNoBling.get(item.produtoId)).map((item) => item.sku ?? item.titulo))];
  if (foraDoBling.length) motivos.push(`Sem cadastro no Bling: ${foraDoBling.join(", ")}.`);
  return motivos;
}

/**
 * O rascunho no formato que `montarCorpoDoPedido` (propostas/pedidoDeVenda.js) le: uma fonte so para o corpo do pedido do
 * Bling, entao o que a proposta ja acertou (parcelas pela condicao, forma, desconto, frete) vale aqui sem copia.
 */
export function comoPropostaParaOBling(rascunho) {
  const totais = totaisDoRascunho(rascunho);
  return {
    numero: rascunho.numero,
    // Sem o numero do rascunho (24/12/2026): ele deixou de existir para o operador.
    origemDoTexto: "Venda criada pelo Rise.",
    itens: (rascunho.itens ?? []).map((item) => ({
      produtoId: item.produtoId,
      sku: item.sku,
      codigoInterno: item.sku,
      nomeInterno: item.titulo,
      descricaoCliente: item.titulo,
      unidade: "UN",
      quantidade: item.quantidade,
      fator: 1,
      precoUnitario: item.precoUnitario,
      descontoPercentual: item.descontoPercentual || 0,
      descontoTipo: item.descontoTipo ?? "PERCENTUAL",
      descontoValor: item.descontoValor || 0,
      prontaEntrega: true,
    })),
    totais: { subtotal: totais.produtos, desconto: totais.desconto, frete: totais.frete, total: totais.total },
    fretePorConta: rascunho.fretePorConta ?? "A_COMBINAR",
    transportadoraNome: rascunho.transportadoraNome ?? null,
    freteDiluido: false,
    formaPagamento: rascunho.formaPagamento ?? null,
    condicaoNome: rascunho.condicaoNome ?? null,
    parcelas: rascunho.parcelas ?? 1,
    entradaPercentual: Number(rascunho.entradaPercentual) || 0,
    entradaTipo: rascunho.entradaTipo ?? "PERCENTUAL",
    entradaValor: Number(rascunho.entradaValor) || 0,
    parcelasManuais: Array.isArray(rascunho.parcelasManuais) ? rascunho.parcelasManuais : null,
    ocCliente: rascunho.ocCliente ?? null,
    observacoesNf: rascunho.observacoesNf ?? null,
    observacoesInternas: rascunho.observacoesInternas ?? null,
  };
}
