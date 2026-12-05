import { lerNumeroBrasileiro, percentualParaFracao } from "@/lib/importacao/numeros";

/**
 * O estudo como a tela o edita (texto digitado) e de volta para a conta e para o Salvar. Puro: sem banco e sem rede,
 * serve ao cliente. A tela guarda o que a pessoa DIGITOU; so aqui o texto vira numero, no formato brasileiro, e as
 * aliquotas viram fracao. O banco (`paraNumero`) nao entende "1.234,56", por isso a conversao e feita antes de enviar.
 */

export const ALIQUOTAS = [
  ["ii", "II"],
  ["ipi", "IPI"],
  ["pis", "PIS"],
  ["cofins", "COFINS"],
  ["icms", "ICMS"],
];
export const NOME_DO_CENARIO = { AEREO: "Aéreo", MARITIMO: "Marítimo", COURIER: "Courier" };
export const IOF_PADRAO = 3.5;
export const ICMS_REMESSA_PADRAO = 0.17;

/** Numero para o campo de digitar: virgula decimal, sem milhar (o "1.234" digitado seria ambiguo). */
export const emTexto = (n, casas = 6) =>
  n === null || n === undefined || !Number.isFinite(Number(n)) ? "" : Number(n).toLocaleString("pt-BR", { maximumFractionDigits: casas, useGrouping: false });

/** 0.108 -> "10,8" (o arredondamento tira o ruido do ponto flutuante). */
export const emPercentual = (fracao) => emTexto(Math.round(Number(fracao) * 100 * 1e4) / 1e4, 4);

const lerPercentual = (texto) => lerNumeroBrasileiro(String(texto ?? "").replace("%", ""));
const embranco = (texto) => String(texto ?? "").trim() === "";
let sequencia = 0;
export const novaChave = () => `novo-${++sequencia}`;

// ---------- itens ----------

/**
 * `aliq[campo]` e o texto que a pessoa digitou naquela aliquota, ou null quando ela NAO mexeu: so o que foi tocado vai ao
 * banco (o resto fica vazio para ele continuar herdando da tabela de NCM). O item que ja era EDITADA nasce com as cinco
 * tocadas: os valores gravados nao vem da tabela e nao podem voltar a ela so porque uma foi mexida.
 */
export function itemParaFormulario(item) {
  const editada = item.origemAliquotas === "EDITADA";
  return {
    chave: item.id ?? novaChave(),
    descricao: item.descricao ?? "",
    nomeNoFornecedor: item.nomeNoFornecedor ?? null,
    produtoId: item.produtoId ?? null,
    produtoColetadoId: item.produtoColetadoId ?? null,
    ncm: item.ncm ?? "",
    quantidade: emTexto(item.quantidade),
    precoUsd: emTexto(item.precoUsd, 4),
    pesoKg: emTexto(item.pesoKg),
    st: Boolean(item.st),
    mva: Number(item.mva) > 0 ? emPercentual(item.mva) : "",
    aliq: Object.fromEntries(ALIQUOTAS.map(([campo]) => [campo, editada ? emPercentual(item[campo]) : null])),
  };
}

export function itemEmBranco() {
  return itemParaFormulario({ id: null, quantidade: 1, origemAliquotas: "TABELA" });
}

/** A linha da tabela de NCM do item (`tabela` = { "8473.30.49": { ii, ipi, ... } } em fracao), ou null. */
export const linhaDaTabela = (item, tabela) => (String(item.ncm ?? "").trim() ? tabela[String(item.ncm).trim()] ?? null : null);

/** O texto que a celula mostra: o digitado, ou o da tabela do NCM, ou 0 (sem NCM na tabela). */
export function aliquotaEmTexto(item, campo, tabela) {
  if (item.aliq[campo] !== null) return item.aliq[campo];
  const linha = linhaDaTabela(item, tabela);
  return linha ? emPercentual(linha[campo]) : "0";
}

function aliquotaEmFracao(item, campo, tabela) {
  if (item.aliq[campo] !== null) {
    const n = lerPercentual(item.aliq[campo]);
    if (n !== null) return percentualParaFracao(n);
  }
  const linha = linhaDaTabela(item, tabela);
  return linha ? Number(linha[campo]) : 0;
}

/** De onde vem as aliquotas na tela: TABELA (normal), EDITADA (ambar) ou SEM_NCM (vermelho). */
export function origemDasAliquotas(item, tabela) {
  if (ALIQUOTAS.some(([campo]) => item.aliq[campo] !== null)) return "EDITADA";
  return linhaDaTabela(item, tabela) ? "TABELA" : "SEM_NCM";
}

/** Digitando: guarda o texto CRU (inclusive vazio, "10," e "10,80"); resolver no meio da digitacao devolveria o valor da tabela e comeria o que a pessoa escreve. */
export const digitarAliquota = (item, campo, texto) => ({ ...item, aliq: { ...item.aliq, [campo]: texto } });

/** Saiu do campo: vazio, ou igual ao que a tabela daria, volta a nao tocada (continua herdando da tabela). */
export function resolverAliquota(item, campo, tabela) {
  const texto = item.aliq[campo];
  if (texto === null) return item;
  const n = lerPercentual(texto);
  const linha = linhaDaTabela(item, tabela);
  const igualATabela = n !== null && linha && Math.abs(percentualParaFracao(n) - Number(linha[campo])) < 1e-9;
  return embranco(texto) || igualATabela ? { ...item, aliq: { ...item.aliq, [campo]: null } } : item;
}

/** O item no formato da conta (calculo.js). Texto invalido conta como zero: a tela nao pode quebrar a cada tecla. */
export function itemParaConta(item, tabela) {
  const mva = lerNumeroBrasileiro(item.mva);
  return {
    id: item.chave,
    descricao: item.descricao,
    quantidade: lerNumeroBrasileiro(item.quantidade) ?? 0,
    precoUsd: lerNumeroBrasileiro(item.precoUsd) ?? 0,
    pesoKg: lerNumeroBrasileiro(item.pesoKg),
    ...Object.fromEntries(ALIQUOTAS.map(([campo]) => [campo, aliquotaEmFracao(item, campo, tabela)])),
    st: item.st,
    mva: mva === null ? 0 : percentualParaFracao(mva),
  };
}

function numeroObrigatorio(texto, mensagem) {
  const n = lerNumeroBrasileiro(texto);
  if (n === null) throw new Error(mensagem);
  return n;
}

/** O item no formato do Salvar. Texto que nao e numero recusa com a linha na mensagem; aliquota nao tocada vai null. */
export function itemParaEnvio(item, indice) {
  const n = indice + 1;
  const dado = {
    descricao: item.descricao,
    nomeNoFornecedor: item.nomeNoFornecedor,
    produtoId: item.produtoId,
    produtoColetadoId: item.produtoColetadoId,
    ncm: embranco(item.ncm) ? null : item.ncm.trim(),
    quantidade: numeroObrigatorio(item.quantidade, `A quantidade do item ${n} precisa ser um número, como 10.`),
    precoUsd: numeroObrigatorio(item.precoUsd, `O preço do item ${n} precisa ser um número, como 1,2345.`),
    pesoKg: embranco(item.pesoKg) ? null : numeroObrigatorio(item.pesoKg, `O peso do item ${n} precisa ser um número, como 0,25.`),
    st: item.st,
    mva: embranco(item.mva) ? 0 : percentualParaFracao(numeroObrigatorio(item.mva, `O MVA do item ${n} precisa ser um número, como 40.`)),
  };
  for (const [campo, rotulo] of ALIQUOTAS) {
    dado[campo] = item.aliq[campo] === null || embranco(item.aliq[campo]) ? null : percentualParaFracao(numeroObrigatorio(String(item.aliq[campo]).replace("%", ""), `O ${rotulo} do item ${n} precisa ser um número, como 10,8.`));
  }
  return dado;
}

// ---------- cenarios ----------

export function despesaParaFormulario(d) {
  return { chave: novaChave(), nome: d.nome ?? "", moeda: d.moeda ?? "USD", valor: emTexto(d.valor), entra: d.entra ?? "OUTRAS" };
}

export function cenarioParaFormulario(c) {
  return {
    tipo: c.tipo,
    ativo: Boolean(c.ativo),
    pesoBrutoKg: emTexto(c.pesoBrutoKg),
    volumeM3: emTexto(c.volumeM3),
    divisor: emTexto(c.divisor),
    tarifaUsd: emTexto(c.tarifaUsd),
    seguroUsd: emTexto(c.seguroUsd),
    iofPercentual: emTexto(c.iofPercentual ?? IOF_PADRAO),
    iofSobreMercadoria: Boolean(c.iofSobreMercadoria),
    icmsRemessa: emPercentual(c.icmsRemessa ?? ICMS_REMESSA_PADRAO),
    despesas: (c.despesas ?? []).map(despesaParaFormulario),
  };
}

/** Em branco vale o mesmo padrao que o banco poe ao gravar (IOF 3,5%, ICMS da remessa 17%, divisor do tipo). */
export function cenarioParaConta(f) {
  const numero = (texto, padrao) => lerNumeroBrasileiro(texto) ?? padrao;
  const icms = lerPercentual(f.icmsRemessa);
  return {
    tipo: f.tipo,
    ativo: f.ativo,
    pesoBrutoKg: numero(f.pesoBrutoKg, 0),
    volumeM3: numero(f.volumeM3, 0),
    divisor: numero(f.divisor, undefined),
    tarifaUsd: numero(f.tarifaUsd, 0),
    seguroUsd: numero(f.seguroUsd, 0),
    iofPercentual: numero(f.iofPercentual, IOF_PADRAO),
    iofSobreMercadoria: f.iofSobreMercadoria,
    icmsRemessa: icms === null ? ICMS_REMESSA_PADRAO : percentualParaFracao(icms),
    despesas: f.despesas.map((d) => ({ nome: d.nome, moeda: d.moeda, entra: d.entra, valor: lerNumeroBrasileiro(d.valor) ?? 0 })),
  };
}

export function despesasParaEnvio(despesas, rotulo) {
  return despesas.map((d, n) => ({
    nome: d.nome,
    moeda: d.moeda,
    entra: d.entra,
    valor: embranco(d.valor) ? 0 : numeroObrigatorio(d.valor, `O valor da despesa ${n + 1} (${rotulo}) precisa ser um número, como 35,50.`),
  }));
}

export function cenarioParaEnvio(f) {
  const nome = NOME_DO_CENARIO[f.tipo];
  const opcional = (texto, mensagem) => (embranco(texto) ? null : numeroObrigatorio(texto, mensagem));
  return {
    tipo: f.tipo,
    ativo: f.ativo,
    pesoBrutoKg: opcional(f.pesoBrutoKg, `O peso bruto do cenário ${nome} precisa ser um número, como 90.`),
    volumeM3: opcional(f.volumeM3, `O volume do cenário ${nome} precisa ser um número, como 2,5.`),
    divisor: opcional(f.divisor, `O divisor do cenário ${nome} precisa ser um número inteiro, como 167.`),
    tarifaUsd: opcional(f.tarifaUsd, `A tarifa do cenário ${nome} precisa ser um número, como 8,5.`),
    seguroUsd: opcional(f.seguroUsd, `O seguro do cenário ${nome} precisa ser um número, como 35.`),
    iofPercentual: opcional(f.iofPercentual, `O IOF do cenário ${nome} precisa ser um número, como 3,5.`),
    iofSobreMercadoria: f.iofSobreMercadoria,
    icmsRemessa: embranco(f.icmsRemessa) ? null : percentualParaFracao(numeroObrigatorio(String(f.icmsRemessa).replace("%", ""), `O ICMS da remessa do cenário ${nome} precisa ser um número, como 17.`)),
    despesas: despesasParaEnvio(f.despesas, nome),
  };
}
