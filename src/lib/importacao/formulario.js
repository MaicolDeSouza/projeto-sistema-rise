import { automaticosDosItens, cenarioComAutomaticos, despesasDaConta, naturezaDe, PERCENTUAL_ACOMODACAO_PADRAO, PERCENTUAL_EMBALAGEM_PADRAO } from "@/lib/importacao/automaticos";
import { formatarNcm, lerNumeroBrasileiro, ncmSoDigitos, percentualParaFracao } from "@/lib/importacao/numeros";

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
 *
 * Com `tabela`, o item gravado como TABELA (ou SEM_NCM) e conferido contra a tabela de HOJE: valem as aliquotas GRAVADAS
 * (e as que o PDF, o Excel e a lista mostram), nunca as da tabela mexida depois. Se alguma difere, as cinco nascem tocadas
 * com o valor gravado e `tabelaMudou` guarda o que mudou, para a tela acender o "!" e oferecer "Usar tabela atual".
 */
export function itemParaFormulario(item, tabela) {
  const editada = item.origemAliquotas === "EDITADA";
  const mudou = !editada && item.id && tabela ? diferencasDaTabela(item, tabela) : [];
  const gravadas = editada || mudou.length > 0;
  return {
    chave: item.id ?? novaChave(),
    descricao: item.descricao ?? "",
    nomeNoFornecedor: item.nomeNoFornecedor ?? null,
    produtoId: item.produtoId ?? null,
    produtoColetadoId: item.produtoColetadoId ?? null,
    ncm: formatarNcm(item.ncm ?? ""),
    quantidade: emTexto(item.quantidade),
    precoUsd: emTexto(item.precoUsd, 4),
    pesoKg: emTexto(item.pesoKg),
    // O que veio do sistema (cadastro x fator): o peso digitado diferente dele fica ambar; o volume vazio e automatico.
    pesoSistemaKg: item.pesoSistemaKg ?? null,
    volume: emTexto(item.volumeM3),
    volumeSistemaM3: item.volumeSistemaM3 ?? null,
    // O peso / o volume do sistema sao os da peca COM embalagem do cadastro (09/12/2026): ficam fora dos % do cenario.
    pesoEmbalado: Boolean(item.pesoEmbalado),
    volumeEmbalado: Boolean(item.volumeEmbalado),
    st: Boolean(item.st),
    // Riscado no Comparativo ("Sem"), gravado no Salvar (Opcao 1 do dono, 06/12/2026).
    simulado: Boolean(item.simulado),
    mva: Number(item.mva) > 0 ? emPercentual(item.mva) : "",
    aliq: Object.fromEntries(ALIQUOTAS.map(([campo]) => [campo, gravadas ? emPercentual(item[campo]) : null])),
    tabelaMudou: mudou.length ? mudou : null,
  };
}

/** O que mudou na tabela de NCM desde que o item foi gravado: [{ campo, rotulo, salvo, atual }] em fracao (vazio = igual). */
function diferencasDaTabela(item, tabela) {
  const linha = linhaDaTabela(item, tabela);
  return ALIQUOTAS.flatMap(([campo, rotulo]) => {
    const salvo = Number(item[campo]) || 0;
    const atual = linha ? Number(linha[campo]) || 0 : 0;
    return Math.abs(salvo - atual) < 1e-9 ? [] : [{ campo, rotulo, salvo, atual }];
  });
}

/** "A tabela de NCM mudou depois deste estudo: II era 10,8%, agora 12%", ou null quando a tabela nao mudou. */
export function avisoDaTabela(item) {
  if (!item.tabelaMudou?.length) return null;
  const partes = item.tabelaMudou.map((d) => `${d.rotulo} era ${emPercentual(d.salvo)}%, agora ${emPercentual(d.atual)}%`);
  return `A tabela de NCM mudou depois deste estudo: ${partes.join("; ")}`;
}

/** "Usar tabela atual": solta as cinco aliquotas (voltam a herdar da tabela de hoje) e apaga o aviso. Quem chama marca o formulario como alterado. */
export const usarTabelaAtual = (item) => ({ ...item, aliq: Object.fromEntries(ALIQUOTAS.map(([campo]) => [campo, null])), tabelaMudou: null });

/** Peso digitado (ambar): diferente do que veio do sistema, ou digitado num item sem peso do sistema. */
export function pesoDigitado(item) {
  const peso = lerNumeroBrasileiro(item.pesoKg);
  if (embranco(item.pesoKg)) return false;
  if (item.pesoSistemaKg === null || item.pesoSistemaKg === undefined) return true;
  return peso === null || Math.abs(peso - Number(item.pesoSistemaKg)) > 1e-9;
}

export function itemEmBranco() {
  return itemParaFormulario({ id: null, quantidade: 1, origemAliquotas: "TABELA" });
}

// A tabela chega com as chaves como estao no banco ("8473.30.49") e o NCM do item pode vir sem pontos ("84733049"):
// o indice por digitos (feito uma vez por tabela) faz os dois casarem.
const indicesPorDigitos = new WeakMap();
function indiceDaTabela(tabela) {
  let indice = indicesPorDigitos.get(tabela);
  if (!indice) {
    indice = new Map(Object.entries(tabela).map(([ncm, linha]) => [ncmSoDigitos(ncm), linha]));
    indicesPorDigitos.set(tabela, indice);
  }
  return indice;
}

/** A linha da tabela de NCM do item (`tabela` = { "8473.30.49": { ii, ipi, ... } } em fracao), com ou sem pontos no NCM, ou null. */
export function linhaDaTabela(item, tabela) {
  const digitos = ncmSoDigitos(item.ncm);
  return digitos ? indiceDaTabela(tabela).get(digitos) ?? null : null;
}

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
    volumeM3: embranco(item.volume) ? null : lerNumeroBrasileiro(item.volume),
    volumeSistemaM3: item.volumeSistemaM3 ?? null,
    // Fora do % de embalagem so enquanto o peso for o embalado do cadastro; digitado por cima (ambar), volta a ganhar o %.
    pesoEmbalado: Boolean(item.pesoEmbalado) && !embranco(item.pesoKg) && !pesoDigitado(item),
    volumeEmbalado: Boolean(item.volumeEmbalado),
    // NCM vazio ou fora da tabela, sem aliquota digitada: o 0% nao e de verdade (aviso "sem aliquota").
    semAliquota: origemDasAliquotas(item, tabela) === "SEM_NCM",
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
    ncm: embranco(item.ncm) ? null : formatarNcm(item.ncm),
    quantidade: numeroObrigatorio(item.quantidade, `A quantidade do item ${n} precisa ser um número, como 10.`),
    precoUsd: numeroObrigatorio(item.precoUsd, `O preço do item ${n} precisa ser um número, como 1,2345.`),
    pesoKg: embranco(item.pesoKg) ? null : numeroObrigatorio(item.pesoKg, `O peso do item ${n} precisa ser um número, como 0,25.`),
    pesoSistemaKg: item.pesoSistemaKg ?? null,
    volumeM3: embranco(item.volume) ? null : numeroObrigatorio(item.volume, `O volume do item ${n} precisa ser um número, como 0,0125.`),
    volumeSistemaM3: item.volumeSistemaM3 ?? null,
    pesoEmbalado: Boolean(item.pesoEmbalado),
    volumeEmbalado: Boolean(item.volumeEmbalado),
    st: item.st,
    simulado: Boolean(item.simulado),
    mva: embranco(item.mva) ? 0 : percentualParaFracao(numeroObrigatorio(item.mva, `O MVA do item ${n} precisa ser um número, como 40.`)),
  };
  for (const [campo, rotulo] of ALIQUOTAS) {
    dado[campo] = item.aliq[campo] === null || embranco(item.aliq[campo]) ? null : percentualParaFracao(numeroObrigatorio(String(item.aliq[campo]).replace("%", ""), `O ${rotulo} do item ${n} precisa ser um número, como 10,8.`));
  }
  return dado;
}

// ---------- cenarios ----------

export function despesaParaFormulario(d) {
  return { chave: novaChave(), nome: d.nome ?? "", moeda: d.moeda ?? "USD", valor: emTexto(d.valor), entra: d.entra ?? "OUTRAS", natureza: naturezaDe(d) };
}

/** Despesa fixa comum do estudo na tela: como as outras, mais o id que liga os cenarios a ela. */
export const fixaParaFormulario = (d) => ({ ...despesaParaFormulario(d), id: d.id ?? novaChave() });

/** Mudanca de um cenario numa fixa (EDITADA, REMOVIDA, EXTRA), com o valor em texto. */
export const mudancaParaFormulario = (m) => ({ id: m.id, estado: m.estado, nome: m.nome ?? "", moeda: m.moeda ?? "USD", valor: emTexto(m.valor), entra: m.entra ?? "OUTRAS", natureza: naturezaDe(m) });

/** Le o valor digitado de uma despesa (texto invalido conta 0: a conta nao quebra a cada tecla). */
export const valorDaDespesa = (v) => (typeof v === "number" ? v : lerNumeroBrasileiro(v) ?? 0);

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
    pesoBrutoManual: Boolean(c.pesoBrutoManual),
    volumeManual: Boolean(c.volumeManual),
    fixas: (c.fixas ?? []).map(mudancaParaFormulario),
  };
}

/**
 * Em branco vale o mesmo padrao que o banco poe ao gravar (IOF 3,5%, ICMS da remessa 17%, divisor do tipo). Com `extra`
 * ({ comuns, automaticos }) entram as despesas fixas do estudo e o peso bruto e o volume que seguem os itens.
 */
export function cenarioParaConta(f, extra = {}) {
  const numero = (texto, padrao) => lerNumeroBrasileiro(texto) ?? padrao;
  const icms = lerPercentual(f.icmsRemessa);
  const conta = {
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
    despesas: despesasDaConta(
      f.despesas.map((d) => ({ nome: d.nome, moeda: d.moeda, entra: d.entra, natureza: naturezaDe(d), valor: valorDaDespesa(d.valor) })),
      (extra.comuns ?? []).map((d) => ({ ...d, valor: valorDaDespesa(d.valor) })),
      (f.fixas ?? []).map((m) => ({ ...m, valor: valorDaDespesa(m.valor) })),
    ),
    pesoBrutoManual: f.pesoBrutoManual,
    volumeManual: f.volumeManual,
  };
  return extra.automaticos ? cenarioComAutomaticos(conta, extra.automaticos) : conta;
}

/** Peso bruto (+ % de embalagem) e volume (+ % de acomodacao) automaticos dos itens do formulario; os dois digitados em %. */
export function automaticosDoFormulario(itensConta, percentualTexto, acomodacaoTexto) {
  const p = lerNumeroBrasileiro(String(percentualTexto ?? "").replace("%", ""));
  const a = lerNumeroBrasileiro(String(acomodacaoTexto ?? "").replace("%", ""));
  return automaticosDosItens(itensConta, p === null ? PERCENTUAL_EMBALAGEM_PADRAO : percentualParaFracao(p), a === null ? PERCENTUAL_ACOMODACAO_PADRAO : percentualParaFracao(a));
}

export function despesasParaEnvio(despesas, rotulo) {
  return despesas.map((d, n) => ({
    nome: d.nome,
    moeda: d.moeda,
    entra: d.entra,
    natureza: naturezaDe(d),
    valor: embranco(d.valor) ? 0 : numeroObrigatorio(d.valor, `O valor da despesa ${n + 1} (${rotulo}) precisa ser um número, como 35,50.`),
  }));
}

/** O cenario para o Salvar. Peso bruto e volume automaticos vao com o valor de agora (`automaticos`), para o banco ficar igual a tela. */
export function cenarioParaEnvio(f, automaticos = null) {
  const nome = NOME_DO_CENARIO[f.tipo];
  const opcional = (texto, mensagem) => (embranco(texto) ? null : numeroObrigatorio(texto, mensagem));
  return {
    tipo: f.tipo,
    ativo: f.ativo,
    pesoBrutoKg: !f.pesoBrutoManual && automaticos ? automaticos.pesoBrutoKg : opcional(f.pesoBrutoKg, `O peso bruto do cenário ${nome} precisa ser um número, como 90.`),
    volumeM3: !f.volumeManual && automaticos ? automaticos.volumeM3 : opcional(f.volumeM3, `O volume do cenário ${nome} precisa ser um número, como 2,5.`),
    divisor: opcional(f.divisor, `O divisor do cenário ${nome} precisa ser um número inteiro, como 167.`),
    tarifaUsd: opcional(f.tarifaUsd, `A tarifa do cenário ${nome} precisa ser um número, como 8,5.`),
    seguroUsd: opcional(f.seguroUsd, `O seguro do cenário ${nome} precisa ser um número, como 35.`),
    iofPercentual: opcional(f.iofPercentual, `O IOF do cenário ${nome} precisa ser um número, como 3,5.`),
    iofSobreMercadoria: f.iofSobreMercadoria,
    icmsRemessa: embranco(f.icmsRemessa) ? null : percentualParaFracao(numeroObrigatorio(String(f.icmsRemessa).replace("%", ""), `O ICMS da remessa do cenário ${nome} precisa ser um número, como 17.`)),
    despesas: despesasParaEnvio(f.despesas, nome),
    pesoBrutoManual: f.pesoBrutoManual,
    volumeManual: f.volumeManual,
    fixas: (f.fixas ?? []).map((m, n) =>
      m.estado === "REMOVIDA"
        ? { id: m.id, estado: "REMOVIDA" }
        : { id: m.id, estado: m.estado, nome: m.nome, moeda: m.moeda, entra: m.entra, natureza: naturezaDe(m), valor: embranco(m.valor) ? 0 : numeroObrigatorio(m.valor, `O valor da despesa fixa ${n + 1} (${nome}) precisa ser um número, como 35,50.`) },
    ),
  };
}

/** As fixas comuns do estudo para o Salvar (e para o "Salvar como padrão"). */
export const fixasParaEnvio = (fixas) => despesasParaEnvio(fixas, "despesas fixas").map((d, n) => ({ id: fixas[n].id, ...d }));
