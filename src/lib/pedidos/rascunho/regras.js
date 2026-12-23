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
import { conferirParcelasManuais, diferencaDasParcelasManuais } from "@/lib/propostas/regras";

export const FRETES_DO_RASCUNHO = ["A_COMBINAR", "CIF", "FOB", "RETIRA"];
export const MAXIMO_DE_PARCELAS = 12;
export const MAXIMO_DE_ITENS = 200;

const centavos = (valor) => Math.round((Number(valor) || 0) * 100);
const reais = (emCentavos) => emCentavos / 100;
const quatroCasas = (valor) => Math.round((Number(valor) || 0) * 10_000) / 10_000;
const texto = (valor, maximo) => {
  const aparado = String(valor ?? "").trim();
  return aparado ? aparado.slice(0, maximo) : null;
};

/** O total da linha: quantidade x preco, menos o desconto % dela. */
export function totalDoItem(item) {
  const cheio = (Number(item.quantidade) || 0) * (Number(item.precoUnitario) || 0);
  return reais(Math.round(cheio * (1 - (Number(item.descontoPercentual) || 0) / 100) * 100));
}

/**
 * `produtos` ja vem com o desconto de cada linha (como na proposta); `desconto` e so o desconto geral, limitado aos
 * produtos; o frete so entra no total quando e por nossa conta e cobrado do cliente (CIF), igual a proposta.
 */
export function totaisDoRascunho({ itens = [], descontoGeral = 0, frete = 0, fretePorConta = "A_COMBINAR" }) {
  const produtos = itens.reduce((soma, item) => soma + centavos(totalDoItem(item)), 0);
  const desconto = Math.min(produtos, Math.max(0, centavos(descontoGeral)));
  const freteNoTotal = fretePorConta === "CIF" ? Math.max(0, centavos(frete)) : 0;
  return { produtos: reais(produtos), desconto: reais(desconto), frete: reais(freteNoTotal), total: reais(Math.max(0, produtos - desconto + freteNoTotal)) };
}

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
      descontoPercentual: Math.round(descontoPercentual * 100) / 100,
      precoDeOrigem: origem === null || origem === undefined || origem === "" || !Number.isFinite(Number(origem)) ? null : quatroCasas(origem),
      // Foto do item SEM cadastro (23/12/2026): so o nome gerado pelo Rise; com produto, a foto e a do cadastro.
      ...(!item?.produtoId && /^[0-9a-f]{32}\.jpg$/.test(item?.fotoDoItem ?? "") ? { fotoDoItem: item.fotoDoItem } : {}),
    };
  });
  const descontoGeral = Number(entrada.descontoGeral ?? 0);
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
  const comTransporte = fretePorConta === "CIF" || fretePorConta === "FOB";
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
    origemDoTexto: `Gerado pelo Rascunho ${rascunho.numero} de venda do Rise.`,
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
