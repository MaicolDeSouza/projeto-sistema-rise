import { rascunhoVale } from "@/lib/fornecedorRascunho";
import { escolherFornecedores, estoqueDoVinculo } from "@/lib/importacao/fornecedoresDoItem";
import { DA_PROPRIA_LOJA, situacaoDeEstoque } from "@/lib/estoqueDoConcorrente";
import { prisma } from "@/lib/db";
import { garantirCotacaoDoDia } from "@/lib/cotacaoDoDia";
import { compararCenarios, DIVISOR_PADRAO } from "@/lib/importacao/calculo";
import { fatorDoItem, numeroDoPedido } from "@/lib/compras/regras";
import { formatarNcm, ncmSoDigitos } from "@/lib/importacao/numeros";
import { automaticosDosItens, cenarioComAutomaticos, despesasDaConta, NATUREZAS, naturezaDe, PERCENTUAL_ACOMODACAO_PADRAO, PERCENTUAL_EMBALAGEM_PADRAO } from "@/lib/importacao/automaticos";
import { urlDe } from "@/lib/arquivos";

/**
 * Banco do Estudo de importacao (spec 2026-12-05-estudo-de-importacao-design.md). Sem conferencia de acesso: quem chama
 * (as Server Actions) confere. So LE Produto, Fornecedor e PedidoDeCompra, nunca grava neles. O que se grava sao as
 * entradas; o resultado e sempre recalculado por calculo.js, sem arredondar (quem mostra arredonda).
 */

export const COLUNAS_DOS_ESTUDOS_DE_IMPORTACAO = ["numero", "titulo", "fornecedor", "criadoEm", "mercadoriaUsd"];

const TIPOS = ["AEREO", "MARITIMO", "COURIER"];
const REGIMES = ["SIMPLES", "PRESUMIDO", "REAL"];
const RATEIOS = ["VALOR", "PESO"];
const MOEDAS = ["USD", "BRL"];
const ENTRA = ["FRETE", "BASE_ICMS", "OUTRAS"];
const ALIQUOTAS = ["ii", "ipi", "pis", "cofins", "icms"];
const ICMS_REMESSA_PADRAO = 0.17;
const IOF_PADRAO = 3.5;

// Prisma devolve Decimal; a conta e a tela querem Number.
const num = (v) => (v === null || v === undefined ? null : Number(v));
const vazio = (v) => v === null || v === undefined || v === "" || (typeof v === "number" && Number.isNaN(v));
const paraNumero = (v) => (typeof v === "string" ? Number(v.replace(",", ".")) : Number(v));

function erro(texto) {
  return new Error(texto);
}

// ---------- numeracao ----------

/**
 * O proximo numero do estudo. Sob trava do Postgres, no molde de `proximoNumero` de compras/banco.js: dois estudos criados
 * no mesmo instante leriam o mesmo MAX. Precisa rodar DENTRO da transacao que cria o estudo (a trava vale ate o commit).
 * Conta tambem os excluidos: o numero e unico e nunca volta.
 */
async function proximoNumero(tx) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('importacao.numero'))`;
  const maior = await tx.estudoImportacao.aggregate({ _max: { numero: true } });
  return (maior._max.numero ?? 0) + 1;
}

// ---------- despesas ----------

const ESTADOS_DA_FIXA = ["EDITADA", "REMOVIDA", "EXTRA"];

/** As despesas fixas comuns: como as outras, mais um id (o cenario aponta para ele ao mudar so a dele). */
function conferirFixas(fixas) {
  if (!Array.isArray(fixas)) throw erro("As despesas fixas precisam ser uma lista.");
  const conferidas = conferirDespesas(fixas);
  return conferidas.map((d, n) => ({ id: String(fixas[n]?.id || `f${n + 1}`), ...d }));
}

/** O que um cenario muda nas fixas. A removida nao precisa de nome: guarda so o id. */
function conferirMudancasDasFixas(mudancas) {
  if (!Array.isArray(mudancas)) throw erro("As mudanças das despesas fixas precisam ser uma lista.");
  return mudancas.map((m, n) => {
    if (!ESTADOS_DA_FIXA.includes(m?.estado)) throw erro(`A despesa fixa ${n + 1} tem um estado desconhecido.`);
    const id = String(m.id ?? "").trim();
    if (!id) throw erro(`A despesa fixa ${n + 1} está sem identificação.`);
    if (m.estado === "REMOVIDA") return { id, estado: "REMOVIDA" };
    return { id, estado: m.estado, ...conferirDespesas([m])[0] };
  });
}

function conferirDespesas(despesas) {
  if (!Array.isArray(despesas)) throw erro("As despesas precisam ser uma lista.");
  return despesas.map((d, n) => {
    const nome = String(d?.nome ?? "").trim();
    if (!nome) throw erro(`A despesa ${n + 1} está sem nome.`);
    if (!MOEDAS.includes(d.moeda)) throw erro(`A moeda da despesa "${nome}" precisa ser USD ou BRL.`);
    if (!ENTRA.includes(d.entra)) throw erro(`Onde a despesa "${nome}" entra na conta precisa ser FRETE, BASE_ICMS ou OUTRAS.`);
    const valor = paraNumero(d.valor);
    if (!Number.isFinite(valor) || valor < 0) throw erro(`O valor da despesa "${nome}" precisa ser um número igual ou maior que zero.`);
    if (d.natureza !== undefined && d.natureza !== null && !NATUREZAS.some(([v]) => v === d.natureza)) throw erro(`A despesa "${nome}" precisa ser fixa ou variar com o peso, o valor ou os NCMs.`);
    return { nome, moeda: d.moeda, valor, entra: d.entra, natureza: naturezaDe(d) };
  });
}

// ---------- estudos ----------

/**
 * Cria o estudo com a cotacao do dia e os 3 cenarios (o aereo ligado, os outros desligados, ate o dono querer comparar).
 * `cotacao` ({ valor, data?, origem? }) e so para o teste, que nao tem rede; sem ele busca `garantirCotacaoDoDia`, que nunca
 * lanca (sem rede cai na ultima ou na fixa).
 * @returns {Promise<{ id: string, numero: number }>}
 */
export async function criarEstudo({ titulo, fornecedorId = null, pedidoDeCompraOrigemId = null, cotacao } = {}) {
  const nome = String(titulo ?? "").trim();
  if (!nome) throw erro("Informe o título do estudo.");
  const c = cotacao ?? (await garantirCotacaoDoDia());
  if (!Number.isFinite(c.valor) || c.valor <= 0) throw erro("A cotação do dólar precisa ser maior que zero.");
  // O estudo novo nasce com as despesas fixas padrao ("Salvar como padrao"); os gravados antes nao mudam.
  const padrao = await lerPadraoDasFixas();
  return prisma.$transaction(async (tx) => {
    const numero = await proximoNumero(tx);
    const estudo = await tx.estudoImportacao.create({
      data: {
        numero,
        titulo: nome,
        fornecedorId,
        pedidoDeCompraOrigemId,
        cotacao: c.valor,
        cotacaoData: c.data ? new Date(`${String(c.data).slice(0, 10)}T12:00:00Z`) : null,
        cotacaoOrigem: c.origem ?? null,
        despesasFixas: padrao,
        cenarios: {
          create: TIPOS.map((tipo) => ({
            tipo,
            ativo: tipo === "AEREO",
            divisor: DIVISOR_PADRAO[tipo] ?? null,
            iofPercentual: IOF_PADRAO,
            icmsRemessa: ICMS_REMESSA_PADRAO,
          })),
        },
      },
      select: { id: true, numero: true },
    });
    return estudo;
  });
}

function itemParaConta(i) {
  return {
    id: i.id,
    descricao: i.descricao,
    quantidade: i.quantidade,
    precoUsd: num(i.precoUsd),
    pesoKg: num(i.pesoKg),
    volumeM3: num(i.volumeM3),
    volumeSistemaM3: num(i.volumeSistemaM3),
    // Fora do % de embalagem so enquanto o peso da linha for o embalado que veio do cadastro: digitado por cima, volta a
    // ganhar o % (a mesma regra do ambar da tela, `pesoDigitado`).
    pesoEmbalado: Boolean(i.pesoEmbalado) && i.pesoKg !== null && i.pesoSistemaKg !== null && Math.abs(num(i.pesoKg) - num(i.pesoSistemaKg)) < 1e-9,
    volumeEmbalado: Boolean(i.volumeEmbalado),
    ii: num(i.ii),
    ipi: num(i.ipi),
    pis: num(i.pis),
    cofins: num(i.cofins),
    icms: num(i.icms),
    st: i.st,
    mva: num(i.mva),
    // NCM vazio ou fora da tabela quando o item foi gravado: as aliquotas sao 0 de mentira (aviso "sem aliquota").
    semAliquota: i.origemAliquotas === "SEM_NCM",
  };
}

function cenarioParaConta(c) {
  return {
    id: c.id,
    tipo: c.tipo,
    ativo: c.ativo,
    pesoBrutoKg: num(c.pesoBrutoKg),
    volumeM3: num(c.volumeM3),
    // Sem divisor gravado a conta usa o padrao do tipo (undefined, nao null: `||` e o que decide la).
    divisor: c.divisor ?? undefined,
    tarifaUsd: num(c.tarifaUsd),
    seguroUsd: num(c.seguroUsd),
    iofPercentual: num(c.iofPercentual),
    iofSobreMercadoria: c.iofSobreMercadoria,
    icmsRemessa: num(c.icmsRemessa),
    despesas: Array.isArray(c.despesas) ? c.despesas : [],
    pesoBrutoManual: Boolean(c.pesoBrutoManual),
    volumeManual: Boolean(c.volumeManual),
    fixas: Array.isArray(c.fixas) ? c.fixas : [],
  };
}

/**
 * Os cenarios como a conta os recebe: peso bruto e volume automaticos (soma dos itens + % de embalagem) quando nao foram
 * digitados, e as despesas da rota mais as fixas do estudo que valem em cada um. O mesmo que o editor faz ao vivo.
 */
function cenariosDaConta(cenarios, itensConta, { percentualEmbalagem, percentualAcomodacao, despesasFixas }) {
  const automaticos = automaticosDosItens(itensConta, percentualEmbalagem, percentualAcomodacao);
  return cenarios.map((c) => ({ ...cenarioComAutomaticos(c, automaticos), despesas: despesasDaConta(c.despesas, despesasFixas, c.fixas) }));
}

/** O estudo como a tela e a conta querem (numeros, nao Decimal), com o resultado de cada cenario ligado. Excluido = null. */
export async function lerEstudo(id) {
  const bruto = await prisma.estudoImportacao.findUnique({
    where: { id },
    include: {
      fornecedor: { select: { id: true, nome: true } },
      itens: { orderBy: { ordem: "asc" } },
      cenarios: true,
    },
  });
  if (!bruto || bruto.excluidoEm) return null;
  const { itens: itensBrutos, cenarios: cenariosBrutos, fornecedor, ...resto } = bruto;
  const estudo = {
    ...resto,
    cotacao: num(resto.cotacao),
    embalagemUsd: num(resto.embalagemUsd),
    percentualEmbalagem: num(resto.percentualEmbalagem),
    percentualAcomodacao: num(resto.percentualAcomodacao),
    despesasFixas: Array.isArray(resto.despesasFixas) ? resto.despesasFixas : [],
    fornecedor,
  };
  const itens = itensBrutos.map((i) => ({
    ...i,
    precoUsd: num(i.precoUsd),
    pesoKg: num(i.pesoKg),
    pesoSistemaKg: num(i.pesoSistemaKg),
    volumeM3: num(i.volumeM3),
    volumeSistemaM3: num(i.volumeSistemaM3),
    ii: num(i.ii),
    ipi: num(i.ipi),
    pis: num(i.pis),
    cofins: num(i.cofins),
    icms: num(i.icms),
    mva: num(i.mva),
  }));
  const cenarios = TIPOS.flatMap((tipo) => cenariosBrutos.filter((c) => c.tipo === tipo)).map(cenarioParaConta);
  const itensConta = itens.map(itemParaConta);
  const cenariosConta = cenariosDaConta(cenarios, itensConta, estudo);
  // Uma conta por cenario, como o editor faz: se um lancar (ICMS de 100% e afins) so ele carrega o erro e os outros calculam.
  const resultados = [];
  const errosDeCalculo = [];
  for (const cenario of cenariosConta) {
    try {
      resultados.push(
        ...compararCenarios({
          taxa: estudo.cotacao,
          embalagemUsd: estudo.embalagemUsd,
          rateio: estudo.rateio,
          itens: itensConta,
          cenarios: [cenario],
        }),
      );
    } catch (e) {
      errosDeCalculo.push({ tipo: cenario.tipo, erro: e.message });
    }
  }
  const erroDeCalculo = errosDeCalculo.length ? errosDeCalculo.map((e) => `${e.tipo}: ${e.erro}`).join(" | ") : null;
  return { estudo, itens, cenarios, cenariosConta, resultados, erroDeCalculo, errosDeCalculo };
}

/** Normaliza um item vindo da tela e decide a origem das aliquotas (TABELA, EDITADA ou SEM_NCM). */
function prepararItem(bruto, n, tabela) {
  const descricao = String(bruto.descricao ?? "").trim();
  if (!descricao) throw erro(`O item ${n + 1} está sem descrição.`);
  const quantidade = paraNumero(bruto.quantidade);
  if (!Number.isInteger(quantidade) || quantidade <= 0) throw erro(`A quantidade do item ${n + 1} precisa ser um número inteiro maior que zero.`);
  const precoUsd = paraNumero(bruto.precoUsd);
  if (!Number.isFinite(precoUsd) || precoUsd < 0) throw erro(`O preço do item ${n + 1} precisa ser um número igual ou maior que zero.`);
  const pesoKg = vazio(bruto.pesoKg) ? null : paraNumero(bruto.pesoKg);
  if (pesoKg !== null && (!Number.isFinite(pesoKg) || pesoKg < 0)) throw erro(`O peso do item ${n + 1} precisa ser um número igual ou maior que zero.`);
  const opcional = (v, rotulo) => {
    if (vazio(v)) return null;
    const x = paraNumero(v);
    if (!Number.isFinite(x) || x < 0) throw erro(`${rotulo} do item ${n + 1} precisa ser um número igual ou maior que zero.`);
    return x;
  };
  const pesoSistemaKg = opcional(bruto.pesoSistemaKg, "O peso do sistema");
  const volumeM3 = opcional(bruto.volumeM3, "O volume");
  const volumeSistemaM3 = opcional(bruto.volumeSistemaM3, "O volume do sistema");
  const ncm = vazio(bruto.ncm) ? null : formatarNcm(bruto.ncm);
  const linha = ncm ? tabela.get(ncmSoDigitos(ncm)) ?? null : null;

  const dado = {};
  let algumaDigitada = false;
  let todasDigitadas = true;
  for (const campo of ALIQUOTAS) {
    if (vazio(bruto[campo])) {
      todasDigitadas = false;
      dado[campo] = linha ? num(linha[campo]) : 0;
    } else {
      const v = paraNumero(bruto[campo]);
      if (!Number.isFinite(v) || v < 0 || v >= 1) throw erro(`A alíquota ${campo.toUpperCase()} do item ${n + 1} precisa estar entre 0 e 100%.`);
      algumaDigitada = true;
      dado[campo] = v;
    }
  }
  let origemAliquotas;
  if (!algumaDigitada) origemAliquotas = linha ? "TABELA" : "SEM_NCM";
  else {
    // Preenchida igual a tabela continua "tabela" (quem regrava o estudo inteiro nao vira "editada" sem editar nada).
    const igual = todasDigitadas && linha && ALIQUOTAS.every((campo) => Math.abs(dado[campo] - num(linha[campo])) < 1e-9);
    origemAliquotas = igual ? "TABELA" : "EDITADA";
  }
  const mva = vazio(bruto.mva) ? 0 : paraNumero(bruto.mva);
  if (!Number.isFinite(mva) || mva < 0) throw erro(`O MVA do item ${n + 1} precisa ser um número igual ou maior que zero.`);

  return {
    ordem: n,
    descricao,
    nomeNoFornecedor: vazio(bruto.nomeNoFornecedor) ? null : String(bruto.nomeNoFornecedor),
    produtoId: bruto.produtoId || null,
    produtoColetadoId: bruto.produtoColetadoId || null,
    ncm,
    quantidade,
    precoUsd,
    pesoKg,
    pesoSistemaKg,
    volumeM3,
    volumeSistemaM3,
    // A marca so vale junto do numero do sistema a que ela se refere.
    pesoEmbalado: Boolean(bruto.pesoEmbalado) && pesoSistemaKg !== null,
    volumeEmbalado: Boolean(bruto.volumeEmbalado) && volumeSistemaM3 !== null,
    ...dado,
    origemAliquotas,
    st: Boolean(bruto.st),
    mva,
    simulado: Boolean(bruto.simulado),
  };
}

function prepararCenario(bruto) {
  if (!TIPOS.includes(bruto?.tipo)) throw erro("Tipo de cenário desconhecido.");
  const dado = { tipo: bruto.tipo, ativo: bruto.ativo !== false };
  const numeros = { pesoBrutoKg: 0, tarifaUsd: 0, seguroUsd: 0, iofPercentual: IOF_PADRAO };
  for (const [campo, padrao] of Object.entries(numeros)) {
    const v = vazio(bruto[campo]) ? padrao : paraNumero(bruto[campo]);
    if (!Number.isFinite(v) || v < 0) throw erro(`O campo ${campo} do cenário ${bruto.tipo} precisa ser um número igual ou maior que zero.`);
    dado[campo] = v;
  }
  if (!vazio(bruto.volumeM3)) {
    const v = paraNumero(bruto.volumeM3);
    if (!Number.isFinite(v) || v < 0) throw erro(`O volume do cenário ${bruto.tipo} precisa ser um número igual ou maior que zero.`);
    dado.volumeM3 = v;
  } else dado.volumeM3 = null;
  if (!vazio(bruto.divisor)) {
    const v = paraNumero(bruto.divisor);
    if (!Number.isInteger(v) || v <= 0) throw erro(`O divisor do cenário ${bruto.tipo} precisa ser um número inteiro maior que zero.`);
    dado.divisor = v;
  } else dado.divisor = DIVISOR_PADRAO[bruto.tipo] ?? null;
  const icms = vazio(bruto.icmsRemessa) ? ICMS_REMESSA_PADRAO : paraNumero(bruto.icmsRemessa);
  if (!Number.isFinite(icms) || icms < 0 || icms >= 1) throw erro("A alíquota de ICMS da remessa precisa estar entre 0 e 100%.");
  dado.icmsRemessa = icms;
  dado.iofSobreMercadoria = Boolean(bruto.iofSobreMercadoria);
  dado.despesas = conferirDespesas(bruto.despesas ?? []);
  dado.fixas = conferirMudancasDasFixas(bruto.fixas ?? []);
  // Sem a marca (quem grava pelo codigo, como o teste e o MCP), peso e volume informados contam como digitados.
  dado.pesoBrutoManual = bruto.pesoBrutoManual === undefined ? dado.pesoBrutoKg > 0 : Boolean(bruto.pesoBrutoManual);
  dado.volumeManual = bruto.volumeManual === undefined ? dado.volumeM3 !== null : Boolean(bruto.volumeManual);
  return dado;
}

/**
 * Um Salvar para tudo, numa transacao: o cabecalho, a lista inteira de itens (na ordem dada; troca a anterior) e os
 * cenarios mencionados (os outros ficam como estao). Qualquer erro de validacao antes de gravar nao muda nada.
 */
export async function salvarEstudo(id, { cabecalho = {}, itens, cenarios } = {}) {
  const atual = await prisma.estudoImportacao.findUnique({ where: { id }, select: { id: true, excluidoEm: true } });
  if (!atual || atual.excluidoEm) throw erro("Estudo não encontrado.");

  const dadoCabecalho = {};
  if (cabecalho.titulo !== undefined) {
    const t = String(cabecalho.titulo ?? "").trim();
    if (!t) throw erro("Informe o título do estudo.");
    dadoCabecalho.titulo = t;
  }
  if (cabecalho.cotacao !== undefined) {
    const v = paraNumero(cabecalho.cotacao);
    if (!Number.isFinite(v) || v <= 0) throw erro("A cotação do dólar precisa ser maior que zero.");
    dadoCabecalho.cotacao = v;
  }
  if (cabecalho.cotacaoData !== undefined) dadoCabecalho.cotacaoData = cabecalho.cotacaoData ? new Date(cabecalho.cotacaoData) : null;
  if (cabecalho.embalagemUsd !== undefined) {
    const v = vazio(cabecalho.embalagemUsd) ? 0 : paraNumero(cabecalho.embalagemUsd);
    if (!Number.isFinite(v) || v < 0) throw erro("A embalagem precisa ser um número igual ou maior que zero.");
    dadoCabecalho.embalagemUsd = v;
  }
  if (cabecalho.rateio !== undefined) {
    if (!RATEIOS.includes(cabecalho.rateio)) throw erro("O rateio precisa ser por valor ou por peso.");
    dadoCabecalho.rateio = cabecalho.rateio;
  }
  if (cabecalho.regimeDaVisao !== undefined) {
    if (!REGIMES.includes(cabecalho.regimeDaVisao)) throw erro("O regime precisa ser Simples, Presumido ou Real.");
    dadoCabecalho.regimeDaVisao = cabecalho.regimeDaVisao;
  }
  if (cabecalho.observacao !== undefined) dadoCabecalho.observacao = String(cabecalho.observacao ?? "").trim() || null;
  if (cabecalho.percentualEmbalagem !== undefined) {
    const v = vazio(cabecalho.percentualEmbalagem) ? PERCENTUAL_EMBALAGEM_PADRAO : paraNumero(cabecalho.percentualEmbalagem);
    if (!Number.isFinite(v) || v < 0 || v > 5) throw erro("O % de embalagem precisa estar entre 0 e 500%.");
    dadoCabecalho.percentualEmbalagem = v;
  }
  if (cabecalho.percentualAcomodacao !== undefined) {
    const v = vazio(cabecalho.percentualAcomodacao) ? PERCENTUAL_ACOMODACAO_PADRAO : paraNumero(cabecalho.percentualAcomodacao);
    if (!Number.isFinite(v) || v < 0 || v > 20) throw erro("O % de acomodação precisa estar entre 0 e 2000%.");
    dadoCabecalho.percentualAcomodacao = v;
  }
  if (cabecalho.despesasFixas !== undefined) dadoCabecalho.despesasFixas = conferirFixas(cabecalho.despesasFixas);

  let itensPreparados = null;
  if (itens !== undefined) {
    // A tabela e pequena (dezenas de linhas): le inteira e casa por digitos, porque o produto guarda "84733049" e a linha "8473.30.49".
    const linhas = itens.some((i) => !vazio(i.ncm)) ? await prisma.aliquotaNcm.findMany() : [];
    const tabela = new Map(linhas.map((l) => [ncmSoDigitos(l.ncm), l]));
    itensPreparados = itens.map((i, n) => prepararItem(i, n, tabela));
  }
  const cenariosPreparados = (cenarios ?? []).map(prepararCenario);

  await prisma.$transaction(
    async (tx) => {
      await tx.estudoImportacao.update({ where: { id }, data: dadoCabecalho });
      if (itensPreparados) {
        await tx.itemEstudoImportacao.deleteMany({ where: { estudoId: id } });
        if (itensPreparados.length) await tx.itemEstudoImportacao.createMany({ data: itensPreparados.map((i) => ({ ...i, estudoId: id })) });
      }
      for (const c of cenariosPreparados) {
        const { tipo, ...dado } = c;
        await tx.cenarioEstudoImportacao.upsert({
          where: { estudoId_tipo: { estudoId: id, tipo } },
          create: { estudoId: id, tipo, ...dado },
          update: dado,
        });
      }
    },
    { timeout: 60000, maxWait: 10000 },
  );
}

/**
 * A lista de estudos (nao excluidos). Poucos estudos e contas leves: le tudo, calcula o melhor cenario, ordena e pagina em
 * memoria (a coluna "mercadoriaUsd" nem existe no banco).
 */
export async function listarEstudos({ busca, ordenar, direcao, pagina = 1, porPagina = 100 } = {}) {
  const termo = String(busca ?? "").trim();
  const e = termo.replace(/^ei-?/i, "");
  const numeroBuscado = /^\d+$/.test(e) && /^ei/i.test(termo) ? Number(e) : null;
  const where = { excluidoEm: null };
  if (termo) {
    where.OR = [
      { titulo: { contains: termo, mode: "insensitive" } },
      { fornecedor: { nome: { contains: termo, mode: "insensitive" } } },
      ...(numeroBuscado !== null ? [{ numero: numeroBuscado }] : []),
    ];
  }
  const estudos = await prisma.estudoImportacao.findMany({
    where,
    include: { fornecedor: { select: { nome: true } }, itens: { orderBy: { ordem: "asc" } }, cenarios: true },
  });
  const todas = estudos.map((s) => {
    const itens = s.itens.map(itemParaConta);
    const mercadoriaUsd = itens.reduce((t, i) => t + i.quantidade * i.precoUsd, 0);
    const regime = REGIMES.includes(s.regimeDaVisao) ? s.regimeDaVisao.toLowerCase() : "simples";
    let melhor = null;
    try {
      const resultados = compararCenarios({
        taxa: num(s.cotacao),
        embalagemUsd: num(s.embalagemUsd),
        rateio: s.rateio,
        itens,
        cenarios: cenariosDaConta(s.cenarios.map(cenarioParaConta), itens, {
          percentualEmbalagem: num(s.percentualEmbalagem),
          percentualAcomodacao: num(s.percentualAcomodacao),
          despesasFixas: Array.isArray(s.despesasFixas) ? s.despesasFixas : [],
        }),
      });
      // So conta cenario com algum valor: um cenario ligado e vazio nao e "o melhor".
      for (const r of resultados) {
        if (!(r.totais[regime] > 0)) continue;
        if (!melhor || r.totais[regime] < melhor.total) melhor = { tipo: r.tipo, multiplicador: r.multiplicador[regime], total: r.totais[regime] };
      }
    } catch {
      melhor = null;
    }
    return {
      id: s.id,
      numero: s.numero,
      titulo: s.titulo,
      fornecedor: s.fornecedor?.nome ?? null,
      criadoEm: s.criadoEm,
      mercadoriaUsd,
      melhor: melhor && { tipo: melhor.tipo, multiplicador: melhor.multiplicador },
    };
  });

  const coluna = COLUNAS_DOS_ESTUDOS_DE_IMPORTACAO.includes(ordenar) ? ordenar : "numero";
  const sentido = ordenar && direcao === "asc" ? 1 : ordenar ? -1 : -1; // sem ordem pedida, o mais novo primeiro
  const chave = (l) => {
    const v = l[coluna];
    return typeof v === "string" ? v.toLocaleLowerCase("pt-BR") : v instanceof Date ? v.getTime() : v;
  };
  todas.sort((a, b) => {
    const x = chave(a);
    const y = chave(b);
    // Sem valor (fornecedor vazio) vai sempre para o fim, nos dois sentidos.
    if (x === null || x === undefined) return y === null || y === undefined ? 0 : 1;
    if (y === null || y === undefined) return -1;
    return (x < y ? -1 : x > y ? 1 : 0) * sentido || b.numero - a.numero;
  });
  const total = todas.length;
  const tamanho = Math.max(1, Number(porPagina) || 100);
  const ultima = Math.max(1, Math.ceil(total / tamanho));
  const atual = Math.min(Math.max(1, Number(pagina) || 1), ultima);
  return { linhas: todas.slice((atual - 1) * tamanho, atual * tamanho), total };
}

/** Exclui sem apagar: o estudo some da lista e volta com `restaurarEstudo` (regra do Desfazer). */
export async function excluirEstudo(id) {
  await prisma.estudoImportacao.updateMany({ where: { id, excluidoEm: null }, data: { excluidoEm: new Date() } });
}

export async function restaurarEstudo(id) {
  await prisma.estudoImportacao.updateMany({ where: { id, excluidoEm: { not: null } }, data: { excluidoEm: null } });
}

// ---------- modelos de despesas ----------

export async function listarModelos(tipo) {
  if (tipo !== undefined && tipo !== null && !TIPOS.includes(tipo)) throw erro("Tipo de cenário desconhecido.");
  return prisma.modeloDespesasImportacao.findMany({ where: tipo ? { tipo } : {}, orderBy: [{ tipo: "asc" }, { nome: "asc" }] });
}

/** Sem `id` cria; com `id` troca o modelo. */
export async function salvarModelo({ id, nome, tipo, despesas }) {
  const n = String(nome ?? "").trim();
  if (!n) throw erro("Informe o nome do modelo.");
  if (!TIPOS.includes(tipo)) throw erro("Tipo de cenário desconhecido.");
  const dado = { nome: n, tipo, despesas: conferirDespesas(despesas ?? []) };
  return id ? prisma.modeloDespesasImportacao.update({ where: { id }, data: dado }) : prisma.modeloDespesasImportacao.create({ data: dado });
}

export async function excluirModelo(id) {
  await prisma.modeloDespesasImportacao.deleteMany({ where: { id } });
}

// ---------- tabela de aliquotas por NCM ----------

export async function listarAliquotas({ busca } = {}) {
  const termo = String(busca ?? "").trim();
  const linhas = await prisma.aliquotaNcm.findMany({
    where: termo ? { OR: [{ ncm: { contains: termo } }, { observacao: { contains: termo, mode: "insensitive" } }] } : {},
    orderBy: { ncm: "asc" },
  });
  return linhas.map((l) => ({ ...l, ii: num(l.ii), ipi: num(l.ipi), pis: num(l.pis), cofins: num(l.cofins), icms: num(l.icms) }));
}

/** Alíquotas em fracao (0.108 = 10,8%); quem digita percentual converte antes com `percentualParaFracao`. */
export async function salvarAliquota({ ncm, ii = 0, ipi = 0, pis = 0, cofins = 0, icms = 0, observacao }) {
  const codigo = formatarNcm(ncm);
  if (!codigo) throw erro("Informe o NCM.");
  const dado = { observacao: String(observacao ?? "").trim() || null };
  for (const [campo, valor] of Object.entries({ ii, ipi, pis, cofins, icms })) {
    const v = paraNumero(valor);
    if (!Number.isFinite(v) || v < 0 || v >= 1) throw erro(`A alíquota ${campo.toUpperCase()} precisa estar entre 0 e 100%.`);
    dado[campo] = v;
  }
  // Linha ja existente com o mesmo NCM escrito de outro jeito (com ou sem pontos) e a mesma linha: atualiza, nao duplica.
  const existente = (await prisma.aliquotaNcm.findMany({ select: { ncm: true } })).find((l) => ncmSoDigitos(l.ncm) === ncmSoDigitos(codigo));
  const chave = existente?.ncm ?? codigo;
  return prisma.aliquotaNcm.upsert({ where: { ncm: chave }, create: { ncm: chave, ...dado }, update: dado });
}

export async function excluirAliquota(ncm) {
  await prisma.aliquotaNcm.deleteMany({ where: { ncm } });
}

// ---------- itens pela lista do fornecedor e pelo pedido de compra ----------

/**
 * Peso do produto e POR UNIDADE DO RISE, mas o estudo compra na unidade do fornecedor (a caixa): o peso do item e o da
 * unidade do fornecedor, ou seja, peso x fator. Sem isso 50 caixas de 5000 pesariam como 50 pecas e o frete sairia errado.
 */
const pesoPorUnidadeDoFornecedor = (pesoKg, item) => (pesoKg === null ? null : Math.round(pesoKg * fatorDoItem(item) * 1e6) / 1e6);

/** Volume de uma unidade do fornecedor (m3) pelas medidas do cadastro (cm) x fator; sem as tres medidas, null. So le o Produto. */
function volumePorUnidadeDoFornecedor(produto, item) {
  const [a, l, c] = [num(produto?.alturaCm), num(produto?.larguraCm), num(produto?.comprimentoCm)];
  if (!(a > 0 && l > 0 && c > 0)) return null;
  return Math.round(((a * l * c) / 1e6) * fatorDoItem(item) * 1e10) / 1e10;
}

const MEDIDAS = { alturaCm: true, larguraCm: true, comprimentoCm: true, pesoEmbaladoKg: true, alturaEmbaladaCm: true, larguraEmbaladaCm: true, comprimentoEmbaladoCm: true };

/**
 * Peso e volume do item do estudo pelo cadastro do produto, por unidade do fornecedor (x fator). A medida COM embalagem
 * (pedido do dono em 09/12/2026) vale no lugar da peca nua e marca o item, para a conta nao somar os % de embalagem e de
 * acomodacao em cima dela. Peso e volume sao independentes: so o peso embalado preenchido marca so o peso. So le o Produto.
 */
function medidasDoCadastro(produto, item) {
  const embalado = num(produto?.pesoEmbaladoKg);
  const pesoEmbalado = embalado !== null && embalado > 0;
  const pesoKg = pesoPorUnidadeDoFornecedor(pesoEmbalado ? embalado : num(produto?.pesoKg), item);
  const volumeEmbalado = volumePorUnidadeDoFornecedor(
    { alturaCm: produto?.alturaEmbaladaCm, larguraCm: produto?.larguraEmbaladaCm, comprimentoCm: produto?.comprimentoEmbaladoCm },
    item,
  );
  return {
    pesoKg,
    pesoSistemaKg: pesoKg,
    pesoEmbalado: pesoEmbalado && pesoKg !== null,
    volumeSistemaM3: volumeEmbalado ?? volumePorUnidadeDoFornecedor(produto, item),
    volumeEmbalado: volumeEmbalado !== null,
  };
}

const semCodigo = (c) => !c || String(c).trim() === "" || String(c).trim().toUpperCase() === "N/A";

/**
 * O preco do coletado em dolar. Lista em dolar ja traz o valor original (`precoOriginal.valor`, o que a lista dizia);
 * lista em reais divide pelo dolar. Regra do dono: preco NORMAL, o promocional so na falta dele (`normal ?? promocional`).
 */
function precoUsdDoColetado(c, cotacao) {
  const original = c.precoOriginal;
  if (original && original.moeda === "USD" && original.valor != null && Number.isFinite(Number(original.valor))) return Number(original.valor);
  const reais = num(c.precoNormal) ?? num(c.precoPromocional);
  if (reais === null || !cotacao) return null;
  return reais / cotacao;
}

/**
 * Acha o coletado do vinculo, pela mesma regra do custo que segue a varredura (`atualizarCustosDosVinculos`): pelo codigo;
 * vinculo sem codigo ("N/A" conta como sem) casa com o item sem codigo da fonte de mesmo nome. Nunca "N/A" com "N/A".
 */
function coletadoDoVinculo(vinculo, coletados) {
  if (!vinculo) return null;
  const achados = semCodigo(vinculo.codigo)
    ? coletados.filter((c) => String(c.codigo ?? "").toUpperCase() === "N/A" && c.nome === vinculo.descricao)
    : coletados.filter((c) => String(c.codigo ?? "").toLowerCase() === String(vinculo.codigo).toLowerCase());
  return achados.sort((a, b) => b.vistoEm - a.vistoEm)[0] ?? null;
}

/**
 * A busca da lista do fornecedor (os `ProdutoColetado` da fonte dele), para montar o estudo item a item. Traz o produto do
 * Rise quando o vinculo do fornecedor aponta para o coletado (por codigo, ou pelo nome na lista sem codigo): dele vem o
 * NCM e o peso. So le.
 * `cotacao` (numero) e so para o teste; lista em reais sem ele busca o dolar do dia.
 */
export async function buscarNaListaDoFornecedor({ fornecedorId, busca, limite = 30, cotacao } = {}) {
  const fornecedor = await prisma.fornecedor.findUnique({ where: { id: fornecedorId }, select: { fonteId: true } });
  if (!fornecedor?.fonteId) return [];
  const palavras = String(busca ?? "").trim().split(/\s+/).filter(Boolean);
  const where = {
    fonteId: fornecedor.fonteId,
    AND: palavras.map((p) => ({ OR: [{ nome: { contains: p, mode: "insensitive" } }, { codigo: { contains: p, mode: "insensitive" } }] })),
  };
  const coletados = await prisma.produtoColetado.findMany({ where, orderBy: [{ nome: "asc" }, { id: "asc" }], take: Math.max(1, Number(limite) || 30) });
  if (!coletados.length) return [];
  const vinculos = await prisma.produtoFornecedor.findMany({
    where: { fornecedorId },
    include: { produto: { select: { id: true, ncm: true, pesoKg: true, ...MEDIDAS } } },
    orderBy: { criadoEm: "asc" },
  });
  let dolar = cotacao ?? null;
  if (!dolar && coletados.some((c) => c.precoOriginal?.moeda !== "USD")) dolar = (await garantirCotacaoDoDia()).valor;
  return coletados.map((c) => {
    const vinculo = vinculos.find((v) => coletadoDoVinculo(v, [c]));
    return {
      produtoColetadoId: c.id,
      nome: c.nome,
      codigo: c.codigo,
      precoUsd: precoUsdDoColetado(c, dolar),
      ncm: vinculo?.produto.ncm ?? c.ncm ?? null,
      fotoUrl: c.miniatura ?? null,
      ...(vinculo
        ? {
            produtoId: vinculo.produto.id,
            // pesoKg, pesoSistemaKg, volumeSistemaM3 e as duas marcas de "veio com embalagem".
            ...medidasDoCadastro(vinculo.produto, vinculo),
          }
        : {}),
    };
  });
}

/**
 * Copia um pedido de compra para um estudo novo (so le o pedido). Cada item vem na ordem do pedido, na unidade do
 * fornecedor. O preco em dolar e o da lista do fornecedor quando o vinculo acha o coletado; senao e o `precoUnitario` do
 * pedido (que ja tem o fator da importacao dentro) em dolar: ÷ cotacao ÷ fator do fornecedor. Sem coluna para a origem do
 * preco, ela volta no resultado (`origensDoPreco`: "LISTA", "PEDIDO_CONVERTIDO" ou "SEM_PRECO" quando o pedido nao tem preco, um por item).
 * @returns {Promise<{ id: string, numero: number, origensDoPreco: string[] }>}
 */
export async function criarEstudoDoPedido(pedidoDeCompraId, { cotacao } = {}) {
  const pedido = await prisma.pedidoDeCompra.findUnique({
    where: { id: pedidoDeCompraId },
    include: { fornecedor: true, itens: { orderBy: { ordem: "asc" }, include: { produto: { select: { id: true, sku: true, tituloBase: true, ncm: true, pesoKg: true, ...MEDIDAS } } } } },
  });
  if (!pedido) throw erro("Pedido de compra não encontrado.");
  const c = cotacao ?? (await garantirCotacaoDoDia());
  if (!Number.isFinite(c.valor) || c.valor <= 0) throw erro("A cotação do dólar precisa ser maior que zero.");
  const fator = num(pedido.fornecedor.fatorImportacao) ?? 1;

  const coletados = pedido.fornecedor.fonteId ? await prisma.produtoColetado.findMany({ where: { fonteId: pedido.fornecedor.fonteId } }) : [];
  const vinculos = await prisma.produtoFornecedor.findMany({
    where: { fornecedorId: pedido.fornecedorId, produtoId: { in: pedido.itens.map((i) => i.produtoId) } },
    orderBy: { criadoEm: "asc" },
  });

  const origensDoPreco = [];
  const itens = pedido.itens.map((item) => {
    const vinculo = vinculos.find((v) => v.id === item.vinculoId) ?? vinculos.find((v) => v.produtoId === item.produtoId);
    const coletado = coletadoDoVinculo(vinculo, coletados);
    const daLista = coletado ? precoUsdDoColetado(coletado, c.valor) : null;
    // Preco nulo no pedido nunca vira US$ convertido: a coluna do estudo nao aceita nulo, entao fica o piso 0 e a
    // origem "SEM_PRECO" (a observacao do estudo avisa para conferir).
    const doPedido = num(item.precoUnitario);
    const usd = daLista ?? (doPedido != null ? doPedido / c.valor / fator : 0);
    origensDoPreco.push(daLista !== null ? "LISTA" : doPedido != null ? "PEDIDO_CONVERTIDO" : "SEM_PRECO");
    const nome = coletado?.nome ?? item.nomeNoFornecedor ?? vinculo?.descricao ?? null;
    return {
      descricao: nome || item.produto.tituloBase,
      nomeNoFornecedor: nome,
      produtoId: item.produtoId,
      produtoColetadoId: coletado?.id ?? null,
      ncm: item.produto.ncm,
      quantidade: item.quantidade,
      precoUsd: usd,
      ...medidasDoCadastro(item.produto, item),
    };
  });

  // O que nao veio da lista do fornecedor fica dito na observacao do estudo (sem coluna propria para a origem do preco).
  const rotulos = pedido.itens.map((i) => i.produto.sku || i.produto.tituloBase);
  const avisos = [];
  const convertidos = rotulos.filter((_, n) => origensDoPreco[n] === "PEDIDO_CONVERTIDO");
  const semPreco = rotulos.filter((_, n) => origensDoPreco[n] === "SEM_PRECO");
  if (convertidos.length) avisos.push(`Preço convertido do pedido (sem item na lista do fornecedor): ${convertidos.join(", ")}.`);
  if (semPreco.length) avisos.push(`Sem preço no pedido (conferir): ${semPreco.join(", ")}.`);

  const estudo = await criarEstudo({ titulo: `Pedido ${numeroDoPedido(pedido.numero)}`, fornecedorId: pedido.fornecedorId, pedidoDeCompraOrigemId: pedido.id, cotacao: c });
  try {
    // Pelo mesmo caminho do Salvar: as aliquotas vem da tabela do NCM e a origem delas fica registrada.
    await salvarEstudo(estudo.id, { itens, ...(avisos.length ? { cabecalho: { observacao: avisos.join(" ") } } : {}) });
  } catch (e) {
    await prisma.estudoImportacao.deleteMany({ where: { id: estudo.id } });
    throw e;
  }
  return { ...estudo, origensDoPreco };
}

// ---------- despesas fixas padrao ----------

/** As despesas fixas que todo estudo novo traz (lista vazia enquanto o dono nao salvar um padrao). */
export async function lerPadraoDasFixas() {
  const linha = await prisma.padraoDespesasFixasImportacao.findUnique({ where: { id: "padrao" } });
  return Array.isArray(linha?.despesas) ? linha.despesas : [];
}

/** "Salvar como padrao": as fixas comuns deste estudo viram as dos estudos NOVOS (os gravados nao mudam). */
export async function salvarPadraoDasFixas(despesas) {
  const conferidas = conferirFixas(despesas ?? []);
  await prisma.padraoDespesasFixasImportacao.upsert({ where: { id: "padrao" }, create: { id: "padrao", despesas: conferidas }, update: { despesas: conferidas } });
  return conferidas;
}

// ---------- o que a tela mostra de cada item ----------

// Os fornecedores do produto para a bolha do "Vale importar?": custo por unidade do Rise de cada vinculo, qual e o atual
// (o padrao; sem padrao, o rascunho do Bling, a regra da aba Fornecedores) e o estoque da ultima varredura de cada um.
const SELECAO_DOS_FORNECEDORES = {
  fornecedorRascunho: true,
  fornecedores: { select: { id: true, fornecedorId: true, padrao: true, precoCusto: true, codigo: true, link: true, descricao: true, fornecedor: { select: { nome: true, fonteId: true } } } },
  // Os concorrentes do produto (aba Fornecedores / Concorrentes), para os que vendem abaixo do custo importado (06/12/2026).
  concorrentes: {
    select: {
      fonteManual: true,
      precoManual: true,
      produtoColetado: { select: { precoNormal: true, precoPromocional: true, quantidade: true, estoqueStatus: true, ausenteDesde: true, fonte: { select: { nome: true } } } },
    },
  },
};

/**
 * Os concorrentes de um produto com preco e estoque: `[{ nome, preco, estoque }]`. Preco NORMAL, o promocional so na falta
 * dele (regra do projeto). O digitado a mao nao tem leitura de estoque ("nao-informado"), e a propria loja (4hobby) sai.
 */
function concorrentesDoProduto(p) {
  return (p.concorrentes ?? [])
    .map((c) => {
      const pc = c.produtoColetado;
      const situacao = pc ? { quantidade: pc.quantidade, estoqueStatus: pc.estoqueStatus, ativo: pc.ausenteDesde === null } : null;
      return {
        nome: pc?.fonte?.nome ?? c.fonteManual ?? "Concorrente",
        preco: pc ? num(pc.precoNormal ?? pc.precoPromocional) : num(c.precoManual),
        estoque: situacaoDeEstoque(situacao),
      };
    })
    .filter((c) => !DA_PROPRIA_LOJA.test(c.nome));
}

/**
 * O que a ultima varredura diz de cada vinculo, numa leitura so (`{ [vinculoId]: { quantidade, aChegar, estoqueStatus, ativo } }`).
 * Mesmo casamento de `estoqueDosFornecedores` (a aba Fornecedores): pelo link; senao pelo codigo (sem caixa) na lista do
 * fornecedor; sem codigo nem link, pela descricao = nome do item na lista. A lista do fornecedor e a fonte ligada ao cadastro
 * dele ou a fonte FORNECEDOR de mesmo nome. Nao usa `estoqueDosFornecedores` de proposito: ela monta um OR por vinculo com
 * comparacao sem caixa, e os 371 vinculos do estudo da NexMind levavam ~17 s na VPS (06/12/2026).
 */
async function estoqueDosVinculos(vinculos) {
  if (!vinculos.length) return {};
  const nomes = [...new Set(vinculos.map((v) => v.fornecedor.nome))];
  const fontes = await prisma.fonteColeta.findMany({
    where: { tipo: "FORNECEDOR", OR: [{ id: { in: vinculos.map((v) => v.fornecedor.fonteId).filter(Boolean) } }, ...nomes.map((nome) => ({ nome: { equals: nome, mode: "insensitive" } }))] },
    select: { id: true, nome: true },
  });
  if (!fontes.length) return {};
  const minusculo = (t) => String(t ?? "").trim().toLocaleLowerCase("pt-BR");
  // As fontes de cada fornecedor (pelo id do cadastro e pelo nome).
  const fontesDe = (v) => new Set(fontes.filter((f) => f.id === v.fornecedor.fonteId || minusculo(f.nome) === minusculo(v.fornecedor.nome)).map((f) => f.id));
  const links = [...new Set(vinculos.map((v) => v.link).filter(Boolean))];
  const codigos = [...new Set(vinculos.filter((v) => !semCodigo(v.codigo)).map((v) => String(v.codigo).trim()))];
  const descricoes = [...new Set(vinculos.filter((v) => semCodigo(v.codigo) && !v.link && v.descricao?.trim()).map((v) => v.descricao.trim()))];
  const coletados = await prisma.produtoColetado.findMany({
    where: {
      fonteId: { in: fontes.map((f) => f.id) },
      OR: [
        ...(links.length ? [{ url: { in: links } }] : []),
        ...(codigos.length ? [{ codigo: { in: codigos, mode: "insensitive" } }] : []),
        ...(descricoes.length ? [{ nome: { in: descricoes, mode: "insensitive" } }] : []),
      ],
    },
    select: { fonteId: true, url: true, codigo: true, nome: true, quantidade: true, aChegar: true, estoqueStatus: true, ausenteDesde: true },
    orderBy: { vistoEm: "desc" },
  });
  return Object.fromEntries(
    vinculos.map((v) => {
      const daFonte = fontesDe(v);
      const doFornecedor = coletados.filter((c) => daFonte.has(c.fonteId));
      const achado =
        (v.link && doFornecedor.find((c) => c.url === v.link)) ||
        (!semCodigo(v.codigo) && doFornecedor.find((c) => minusculo(c.codigo) === minusculo(v.codigo))) ||
        (semCodigo(v.codigo) && !v.link && v.descricao?.trim() && doFornecedor.find((c) => minusculo(c.nome) === minusculo(v.descricao))) ||
        null;
      return [v.id, achado ? { quantidade: achado.quantidade, aChegar: achado.aChegar, estoqueStatus: achado.estoqueStatus, ativo: achado.ausenteDesde === null } : null];
    }),
  );
}

/**
 * Por produto, ate 3 fornecedores do menor para o maior custo: { [produtoId]: [{ nome, custo, atual, estoque, quantidade, aChegar }] }.
 * O fornecedor DO ESTUDO fica de fora (pedido do dono em 06/12/2026): o custo dele no Rise e a lista vezes o fator, uma
 * estimativa da mesma importacao que o estudo calcula de verdade. Sai mesmo sendo o padrao; o rascunho do Bling sai pelo nome.
 */
async function fornecedoresDosProdutos(produtos, fornecedorDoEstudo = null) {
  const doEstudo = (v) => fornecedorDoEstudo && v.fornecedorId === fornecedorDoEstudo.id;
  const outros = produtos.map((p) => ({ ...p, outros: p.fornecedores.filter((v) => !doEstudo(v)) }));
  const lidos = await estoqueDosVinculos(outros.flatMap((p) => p.outros));
  const mesmoNome = (nome) => fornecedorDoEstudo && String(nome ?? "").trim().toLocaleLowerCase("pt-BR") === fornecedorDoEstudo.nome.trim().toLocaleLowerCase("pt-BR");
  return Object.fromEntries(
    outros.map((p) => {
      const lista = p.outros.map((v) => ({ nome: v.fornecedor.nome, custo: num(v.precoCusto), atual: v.padrao, ...estoqueDoVinculo(lidos[v.id]) }));
      if (rascunhoVale(p.fornecedores, p.fornecedorRascunho) && !mesmoNome(p.fornecedorRascunho.nome)) {
        lista.push({ nome: p.fornecedorRascunho.nome, custo: num(p.fornecedorRascunho.precoCusto), atual: true, ...estoqueDoVinculo(null) });
      }
      return [p.id, escolherFornecedores(lista)];
    }),
  );
}

/** O fornecedor do estudo (id e nome), para a bolha nao o mostrar. */
async function fornecedorDoEstudo(fornecedorId) {
  return fornecedorId ? prisma.fornecedor.findUnique({ where: { id: fornecedorId }, select: { id: true, nome: true } }) : null;
}

/**
 * Foto, nome e codigo no Rise, custo de hoje e fator de cada item, so para a tela (nada disso entra na conta).
 * Foto: a primeira do produto do Rise; sem vinculo, a miniatura do item na lista do fornecedor. O fator converte o custo
 * do Rise (por unidade do Rise) para a unidade do fornecedor: o do item do pedido de origem, senao o do vinculo.
 * @returns {Promise<{ [itemId: string]: { fotoUrl, sku, nome, custo, precoVenda, fornecedores, fator } }>}
 */
export async function infoDosItens(estudoId) {
  const estudo = await prisma.estudoImportacao.findUnique({
    where: { id: estudoId },
    select: { fornecedorId: true, pedidoDeCompraOrigemId: true, itens: { select: { id: true, produtoId: true, produtoColetadoId: true } } },
  });
  if (!estudo) return {};
  const idsProdutos = [...new Set(estudo.itens.map((i) => i.produtoId).filter(Boolean))];
  const idsColetados = [...new Set(estudo.itens.map((i) => i.produtoColetadoId).filter(Boolean))];
  const [produtos, coletados, doPedido, vinculos] = await Promise.all([
    idsProdutos.length
      ? prisma.produto.findMany({
          where: { id: { in: idsProdutos } },
          select: { id: true, sku: true, tituloBase: true, custo: true, precoVenda: true, ...SELECAO_DOS_FORNECEDORES, arquivos: { where: { tipo: "IMAGEM", papel: "FOTO" }, orderBy: { ordem: "asc" }, take: 1, select: { arquivo: true } } },
        })
      : [],
    idsColetados.length ? prisma.produtoColetado.findMany({ where: { id: { in: idsColetados } }, select: { id: true, miniatura: true } }) : [],
    estudo.pedidoDeCompraOrigemId ? prisma.itemDoPedidoDeCompra.findMany({ where: { pedidoId: estudo.pedidoDeCompraOrigemId }, select: { produtoId: true, fator: true } }) : [],
    estudo.fornecedorId && idsProdutos.length
      ? prisma.produtoFornecedor.findMany({ where: { fornecedorId: estudo.fornecedorId, produtoId: { in: idsProdutos } }, select: { produtoId: true, fator: true }, orderBy: { criadoEm: "asc" } })
      : [],
  ]);
  const produtoPorId = new Map(produtos.map((p) => [p.id, p]));
  const fornecedoresPorId = await fornecedoresDosProdutos(produtos, await fornecedorDoEstudo(estudo.fornecedorId));
  const miniaturaPorId = new Map(coletados.map((c) => [c.id, c.miniatura]));
  return Object.fromEntries(
    estudo.itens.map((i) => {
      const p = i.produtoId ? produtoPorId.get(i.produtoId) : null;
      const fator = fatorDoItem(doPedido.find((x) => x.produtoId === i.produtoId) ?? vinculos.find((x) => x.produtoId === i.produtoId));
      return [
        i.id,
        {
          fotoUrl: p?.arquivos[0] ? urlDe(p.sku, "IMAGEM", p.arquivos[0].arquivo) : miniaturaPorId.get(i.produtoColetadoId) ?? null,
          sku: p?.sku ?? null,
          nome: p?.tituloBase ?? null,
          custo: num(p?.custo),
          // O preco de venda normal da loja, para a bolha do "Vale importar?" mostrar o lucro de cada caminho (06/12/2026).
          precoVenda: num(p?.precoVenda),
          fornecedores: p ? fornecedoresPorId[p.id] : [],
          concorrentes: p ? concorrentesDoProduto(p) : [],
          fator,
        },
      ];
    }),
  );
}

/** O mesmo, para os produtos que a busca na lista acabou de trazer (o item ainda nao foi gravado). */
export async function infoDosProdutos(produtoIds, fornecedorId) {
  const ids = [...new Set((produtoIds ?? []).filter(Boolean))];
  if (!ids.length) return {};
  const [produtos, vinculos] = await Promise.all([
    prisma.produto.findMany({
      where: { id: { in: ids } },
      select: { id: true, sku: true, tituloBase: true, custo: true, precoVenda: true, ...SELECAO_DOS_FORNECEDORES, arquivos: { where: { tipo: "IMAGEM", papel: "FOTO" }, orderBy: { ordem: "asc" }, take: 1, select: { arquivo: true } } },
    }),
    fornecedorId ? prisma.produtoFornecedor.findMany({ where: { fornecedorId, produtoId: { in: ids } }, select: { produtoId: true, fator: true }, orderBy: { criadoEm: "asc" } }) : [],
  ]);
  const fornecedoresPorId = await fornecedoresDosProdutos(produtos, await fornecedorDoEstudo(fornecedorId));
  return Object.fromEntries(
    produtos.map((p) => [
      p.id,
      {
        fotoUrl: p.arquivos[0] ? urlDe(p.sku, "IMAGEM", p.arquivos[0].arquivo) : null,
        sku: p.sku,
        nome: p.tituloBase,
        custo: num(p.custo),
        precoVenda: num(p.precoVenda),
        fornecedores: fornecedoresPorId[p.id],
        concorrentes: concorrentesDoProduto(p),
        fator: fatorDoItem(vinculos.find((v) => v.produtoId === p.id)),
      },
    ]),
  );
}

// ---------- tirar itens do pedido de compra de origem ----------

/**
 * "Tirar do pedido tambem" (Custo por peca): apaga do pedido de compra de origem os itens destes produtos. So com o pedido
 * em Rascunho (enviado ao fornecedor nao muda pelo estudo). Devolve quantos sairam.
 */
export async function tirarItensDoPedidoDeOrigem(estudoId, produtoIds) {
  const estudo = await prisma.estudoImportacao.findUnique({ where: { id: estudoId }, select: { pedidoDeCompraOrigem: { select: { id: true, status: true } } } });
  const pedido = estudo?.pedidoDeCompraOrigem;
  if (!pedido) throw erro("Este estudo não veio de um pedido de compra.");
  if (pedido.status !== "RASCUNHO") throw erro("O pedido de compra não está em Rascunho; tire os itens nele.");
  const ids = [...new Set((produtoIds ?? []).filter(Boolean).map(String))];
  if (!ids.length) return 0;
  const { count } = await prisma.itemDoPedidoDeCompra.deleteMany({ where: { pedidoId: pedido.id, produtoId: { in: ids }, quantidadeLancada: 0 } });
  return count;
}
