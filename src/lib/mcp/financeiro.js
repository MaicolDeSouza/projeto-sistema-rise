import { z } from "zod";

import { prisma } from "@/lib/db";
import { emDinheiro } from "@/lib/dinheiro";
import { MAXIMO_DO_LOTE, desfazerBaixa, erroDoDesfazer, erroDosDados, receberConta as receber, receberContas as receberLote } from "@/lib/financeiro/baixa";
import {
  INCLUDE_DA_CONTA,
  anotarCobranca as anotar,
  cancelarConta,
  conferirCobranca,
  conferirContaBancaria,
  criarContasManuais,
  dadosDaConfig,
  editarConta,
  erroDoCancelamento,
  lerConfigFinanceira,
  lerConta,
  listarContas,
  listarContasBancarias,
  mudancasDaEdicao,
  resumoDasContas,
  salvarConfigFinanceira,
  salvarContaBancaria,
} from "@/lib/financeiro/banco";
import { centavos, contaParaTela, diaDe, efeitoDoDesfazer, falta, numeroDaConta, numeroDigitado, parcelasManuais, situacaoDaConta, statusPeloRecebido, validarBaixa, validarContaManual } from "@/lib/financeiro/regras";
import { hojeEmSaoPaulo } from "@/lib/propostas/regras";
import { ErroDeFerramenta } from "@/lib/riseAi/ferramentas/erro";
import { mascararDadosPessoais, temDadoEscondido } from "@/lib/riseAi/mascarar";

import { CONFIRMO, ESCRITA, LEITURA, acharCliente, exigir, exigirOk, previa } from "./doisPassos.js";
import { acharPedido } from "./pedidosDeVenda.js";

/**
 * Contas a receber pelo MCP (spec 2026-12-25-contas-a-receber-design.md, secao 10): o que a tela Financeiro > Contas a
 * receber faz, pelas MESMAS funcoes de `lib/financeiro/` e com o mesmo acesso. O que grava tem dois passos (doisPassos.js),
 * e a previa recusa pelas mesmas regras da gravacao. Anexar fica so na tela: o MCP nao recebe arquivo.
 *
 * Do cliente sai so o nome. O `documento` da conta (numero do boleto) sai como `numeroDoDocumento`, para nao se passar pelo
 * CPF/CNPJ. Todo texto que alguem digita sai por `livre` (telefone, e-mail e CPF/CNPJ mascarados): uma anotacao de cobranca
 * costuma ter o telefone do cliente, e a resposta vai para a nuvem do assistente. No banco fica como foi digitado.
 */

const TEXTO = (maximo) => z.string().trim().max(maximo);
const livre = (texto) => (texto ? mascararDadosPessoais(texto).texto : (texto ?? null));
/*
 * O assistente le as anotacoes mascaradas; regravar uma delas apagaria o telefone de verdade, e a previa (mascarada dos dois
 * lados) nao mostraria a diferenca. So o texto que CHEGA e conferido: mudar outro campo nao toca na anotacao.
 */
function recusarEscondido(...textos) {
  if (textos.some(temDadoEscondido)) throw new ErroDeFerramenta("O texto traz um dado escondido (telefone, e-mail ou CPF). Escreva o texto completo ou edite na tela do Rise.");
}
/** O que se diz junto de "o valor que falta mudou": sem isso o assistente so refaz a previa e confirma por cima. */
const MUDOU = " Peça a prévia de novo. Confira os recebimentos com lerContaAReceber e mostre a nova prévia à pessoa antes de confirmar.";
const CONTA = TEXTO(40).min(1).describe("A conta: CR-0012, 12 ou o id");

const GRUPOS = { aPrazo: ["A_PRAZO", "OUTRO"], mercadoLivre: "MERCADO_LIVRE", lojaIntegrada: "LOJA_INTEGRADA", todas: undefined };
const NOME_DO_GRUPO = { A_PRAZO: "A prazo", MERCADO_LIVRE: "Mercado Livre", LOJA_INTEGRADA: "Loja Integrada", OUTRO: "Digitada à mão" };
const SITUACOES = ["abertas", "atrasadas", "hoje", "seteDias", "recebidasNoMes", "recebidas", "canceladas", "todas"];
const ORDENS = ["vencimento", "cliente", "descricao", "parcela", "valor", "falta", "situacao"];

// ---- Acesso (o da tela: `app/financeiro/receber/acoes.js`) ----

function exigirVer(pode) {
  exigir(pode, "dado.financeiro", "ver", "ver o Financeiro");
  exigir(pode, "tela.financeiro.receber", "ver", "ver as contas a receber");
}

function exigirNivel(pode, nivel, motivo) {
  exigirVer(pode);
  exigir(pode, "tela.financeiro.receber", nivel, motivo);
}

function exigirBaixa(pode) {
  exigirVer(pode);
  exigir(pode, "acao.financeiro.baixar", "executar", "receber nem desfazer recebimento de contas");
}

/** Sem o dado pessoal o cliente so se acha pelo nome: aceitar o CPF diria de quem ele e (a regra do listarClientes). */
const clienteDaConta = (referencia, pode) => acharCliente(referencia, { soPorNome: !pode("dado.pessoalDoCliente", "ver") });

// ---- A conta ----

/** A referencia como a pessoa a reconhece ("12" vira "CR-0012"). */
const nomeDaReferencia = (texto) => (numeroDigitado(texto) ? numeroDaConta(numeroDigitado(texto)) : String(texto).trim());

async function acharConta(referencia) {
  const texto = String(referencia ?? "").trim();
  const numero = numeroDigitado(texto);
  const conta = await prisma.contaFinanceira.findFirst({ where: { tipo: "RECEBER", ...(numero ? { numero } : { id: texto }) }, include: INCLUDE_DA_CONTA });
  if (!conta) throw new ErroDeFerramenta(`Conta ${nomeDaReferencia(texto)} não encontrada.`);
  return conta;
}

/** Dinheiro como numero (para somar) e como a tela o escreve. */
const dinheiro = (nome, valor) => ({ [nome]: valor, [`${nome}Texto`]: emDinheiro(valor) });

/** Quem e a conta, no comeco de toda resposta. `conta` e `venda` tambem marcam a linha do registro de atividades. */
const identificacao = (c) => ({ conta: c.codigo, venda: c.pedido?.numeroDaVenda ?? null, cliente: livre(c.nomeDaPessoa) });

/** `c` e a conta de `contaParaTela`. */
function contaParaMostrar(c, hoje) {
  const situacao = situacaoDaConta(c, hoje);
  return {
    ...identificacao(c),
    grupo: NOME_DO_GRUPO[c.grupo] ?? c.grupo,
    descricao: livre(c.descricao),
    parcela: `${c.parcela}/${c.parcelas}`,
    ...dinheiro("valor", c.valor),
    ...dinheiro("recebido", c.valorBaixado),
    ...dinheiro("falta", c.falta),
    vencimento: c.vencimento,
    situacao: situacao.texto,
    ...(situacao.chave === "ATRASADA" && { diasDeAtraso: situacao.dias }),
    forma: livre(c.forma),
    numeroDoDocumento: c.documento,
    proximoContato: c.proximoContato,
    temAnexo: c.temAnexo,
    aviso: c.aviso?.texto ?? null,
  };
}

// ---- Leitura ----

export async function resumoDasContasAReceber(_, { pode }) {
  exigirVer(pode);
  const numeros = async (grupo) => {
    const resumo = await resumoDasContas({ grupo });
    const um = ({ valor, n }) => ({ ...dinheiro("valor", valor), n });
    return { atrasadas: um(resumo.atrasadas), venceHoje: um(resumo.hoje), proximos7Dias: um(resumo.seteDias), aReceber: um(resumo.aReceber), recebidoNoMes: um(resumo.recebidoNoMes) };
  };
  const [geral, aPrazo, mercadoLivre, lojaIntegrada] = await Promise.all([undefined, GRUPOS.aPrazo, GRUPOS.mercadoLivre, GRUPOS.lojaIntegrada].map(numeros));
  return { geral, aPrazo, mercadoLivre, lojaIntegrada };
}

export async function listarContasAReceber({ grupo, situacao, busca, cliente, venda, de, ate, ordenar, direcao, pagina = 1, limite = 25 }, { pode }) {
  exigirVer(pode);
  // Data torta seria ignorada pelo filtro, e a lista inteira passaria por "o periodo pedido".
  for (const data of [de, ate]) if (data && !diaDe(data)) throw new ErroDeFerramenta(`Data inválida: ${data}. Use AAAA-MM-DD.`);
  const clienteId = cliente ? (await clienteDaConta(cliente, pode)).id : undefined;
  const pedidoId = venda ? await acharPedido(venda) : undefined;
  // Quem pergunta por UMA venda quer as contas dela, recebidas ou do ML: os filtros de partida esconderiam.
  const doGrupo = grupo ?? (venda ? "todas" : "aPrazo");
  const daSituacao = situacao ?? (venda ? "todas" : "abertas");
  const hoje = hojeEmSaoPaulo();
  const { contas, total } = await listarContas(
    { grupo: GRUPOS[doGrupo], situacao: daSituacao, busca, clienteId, pedidoId, de, ate, ordenar, direcao, pagina, porPagina: limite },
    { hoje },
  );
  return { total, pagina, contas: contas.map((conta) => contaParaMostrar(conta, hoje)) };
}

export async function lerContaAReceber({ conta }, { pode }) {
  exigirVer(pode);
  const c = await lerConta((await acharConta(conta)).id);
  return {
    ...contaParaMostrar(c, hojeEmSaoPaulo()),
    vencimentoOriginal: c.vencimentoOriginal,
    observacoes: livre(c.observacoes),
    editadaAMao: c.editadaAMao,
    motivoDoCancelamento: livre(c.motivoDoCancelamento),
    criadaPor: c.criadoPor,
    criadaEm: c.criadoEm,
    recebimentos: c.baixas.map((b) => ({
      id: b.id,
      ...dinheiro("valor", b.valor),
      data: b.data,
      forma: livre(b.forma),
      contaBancaria: b.contaBancaria,
      automatica: b.automatica,
      observacao: livre(b.observacao),
      registradoPor: b.criadoPor,
      registradoEm: b.criadoEm,
      desfeitoEm: b.desfeitaEm,
      desfeitoPor: b.desfeitaPor,
    })),
    cobrancas: c.cobrancas.map(({ em, quem, texto, proximoContato }) => ({ em, quem, texto: livre(texto), proximoContato })),
    anexos: c.anexos.map((a) => ({ tipo: a.tipo, nome: livre(a.nomeOriginal), enviadoEm: a.enviadoEm })),
  };
}

// ---- Escrita ----

export async function criarContaAReceber({ cliente, nome, confirmo, ...dados }, { pode, usuario }) {
  exigirNivel(pode, "editar", "criar contas a receber");
  recusarEscondido(nome, dados.descricao, dados.forma, dados.observacoes);
  if (cliente && nome) throw new ErroDeFerramenta("Informe o cliente cadastrado ou o nome, não os dois.");
  const cadastrado = cliente ? await clienteDaConta(cliente, pode) : null;
  const conta = { ...dados, nome, clienteId: cadastrado?.id };
  const { ok, erros } = validarContaManual(conta);
  if (!ok) throw new ErroDeFerramenta(Object.values(erros)[0]);
  const parcelas = parcelasManuais(conta);
  const resumo = {
    cliente: livre(cadastrado?.nome ?? nome),
    descricao: livre(dados.descricao),
    forma: livre(dados.forma),
    numeroDoDocumento: dados.documento || null,
    observacoes: livre(dados.observacoes),
    ...dinheiro("total", centavos(dados.valor) / 100),
  };
  if (!confirmo) {
    return previa({
      ...resumo,
      ...(!cadastrado && { aviso: "Nome digitado: a conta não fica ligada a um cliente do cadastro." }),
      parcelas: parcelas.map((p) => ({ parcela: `${p.parcela}/${parcelas.length}`, ...dinheiro("valor", p.valor), vencimento: p.vencimento })),
    });
  }
  const { contas } = exigirOk(await criarContasManuais(conta, usuario));
  const hoje = hojeEmSaoPaulo();
  return { gravado: true, ...resumo, codigos: contas.map((c) => c.codigo), contas: contas.map((c) => contaParaMostrar(c, hoje)) };
}

const EDITAVEIS = ["vencimento", "valor", "descricao", "forma", "documento", "observacoes", "proximoContato"];
const NOME_NA_EDICAO = { documento: "numeroDoDocumento" };
const DIGITADOS = new Set(["descricao", "forma", "observacoes"]);

/** O que o valor novo faz com a situacao: quita ou reabre a conta. Vazio quando nao muda. */
function efeitoDoValor(antes, depois, hoje) {
  const status = statusPeloRecebido(depois);
  if ((status === "QUITADA") === (antes.status === "QUITADA")) return {};
  const aviso = status === "QUITADA" ? "Com esse valor a conta fica quitada." : `Com esse valor a conta reabre: volta a faltar ${emDinheiro(falta({ ...depois, status }))}.`;
  return { situacaoDepois: situacaoDaConta({ ...depois, status }, hoje).texto, aviso };
}

export async function editarContaAReceber({ conta, confirmo, ...dados }, { pode }) {
  exigirNivel(pode, "editar", "editar contas a receber");
  recusarEscondido(dados.descricao, dados.forma, dados.observacoes);
  const atual = await acharConta(conta);
  if (!EDITAVEIS.some((campo) => dados[campo] !== undefined)) throw new ErroDeFerramenta("Nada a mudar: informe vencimento, valor, descrição, forma, documento, observações ou próximo contato.");
  const { mudar } = exigirOk(mudancasDaEdicao(atual, dados));
  const antes = contaParaTela(atual);
  const depois = contaParaTela({ ...atual, ...mudar });
  const mudados = EDITAVEIS.filter((campo) => mudar[campo] !== undefined && antes[campo] !== depois[campo]);
  if (!mudados.length) throw new ErroDeFerramenta("Nada a mudar: a conta já está assim.");
  const lado = (c) => Object.fromEntries(mudados.map((campo) => [NOME_NA_EDICAO[campo] ?? campo, DIGITADOS.has(campo) ? livre(c[campo]) : c[campo]]));
  const { aviso: efeito, ...situacao } = efeitoDoValor(antes, depois, hojeEmSaoPaulo());
  const avisos = [efeito, mudar.editadaAMao && "A conta deixa de acompanhar o valor e o vencimento da venda."].filter(Boolean);
  const resumo = { ...identificacao(antes), antes: lado(antes), depois: lado(depois), ...situacao, ...(avisos.length && { aviso: avisos.join(" ") }) };
  if (!confirmo) return previa(resumo);
  exigirOk(await editarConta(atual.id, dados));
  return { gravado: true, ...resumo };
}

/** A conta bancaria pelo nome, sem diferenca de maiusculas, entre as ativas. */
async function acharContaBancaria(nome) {
  if (!nome) return null;
  const ativas = await listarContasBancarias({ soAtivas: true });
  const achada = ativas.find((banco) => banco.nome.toLocaleLowerCase("pt-BR") === nome.toLocaleLowerCase("pt-BR"));
  if (!achada) throw new ErroDeFerramenta(`Conta bancária "${nome}" não encontrada. As ativas: ${ativas.map((banco) => banco.nome).join(", ")}.`);
  return achada;
}

export async function receberConta({ conta, valor, data, forma, contaBancaria, observacao, faltaVista, confirmo }, { pode, usuario }) {
  exigirBaixa(pode);
  recusarEscondido(forma, observacao);
  const atual = await acharConta(conta);
  const antes = contaParaTela(atual);
  const banco = await acharContaBancaria(contaBancaria);
  const hoje = hojeEmSaoPaulo();
  const pedido = {
    // Sem valor no segundo passo, vale o que a pessoa viu: o que falta AGORA pode ja ser outro.
    valor: valor ?? (confirmo ? faltaVista : antes.falta),
    data: data ?? hoje,
    forma,
    contaBancariaId: banco?.id,
    observacao,
  };
  const resumo = { ...identificacao(antes), ...dinheiro("valor", pedido.valor), data: pedido.data, forma: livre(forma || antes.forma), contaBancaria: banco?.nome ?? "não informada", observacao: livre(observacao) };
  if (!confirmo) {
    if (valor === undefined && atual.status === "QUITADA") throw new ErroDeFerramenta("A conta já está recebida.");
    const erro = await erroDosDados(pedido);
    if (erro) throw new ErroDeFerramenta(erro);
    exigirOk(validarBaixa(pedido, atual, hoje));
    return previa({ ...resumo, faltaVista: antes.falta, faltaDepois: (centavos(antes.falta) - centavos(pedido.valor)) / 100 });
  }
  if (faltaVista === undefined) throw new ErroDeFerramenta("Mande a faltaVista da prévia (o valor que faltava quando a pessoa confirmou).");
  const resultado = await receber(atual.id, { ...pedido, faltaVista }, usuario, { hoje });
  if (!resultado.ok) throw new ErroDeFerramenta(resultado.mudou ? resultado.erro + MUDOU : resultado.erro);
  return { gravado: true, ...resumo, ...dinheiro("falta", resultado.conta.falta), situacao: situacaoDaConta(resultado.conta, hoje).texto };
}

/** As contas do pedido, sem repetir ("12" e "CR-0012" sao a mesma); a que nao existe vem com o erro. */
async function acharContas(referencias) {
  const achadas = new Map();
  for (const referencia of referencias) {
    try {
      const conta = await acharConta(referencia);
      achadas.set(conta.id, { codigo: numeroDaConta(conta.numero), conta });
    } catch (erro) {
      if (erro?.name !== "ErroDeFerramenta") throw erro;
      achadas.set(referencia, { codigo: nomeDaReferencia(referencia), erro: erro.message });
    }
  }
  return [...achadas.values()];
}

/** Por que esta conta nao pode receber o que falta nesta data; null = pode. */
function erroDaBaixaInteira(conta, data, hoje) {
  if (conta.status === "QUITADA") return "A conta já está recebida.";
  const { ok, erro } = validarBaixa({ valor: conta.status === "CANCELADA" ? 0 : contaParaTela(conta).falta, data }, conta, hoje);
  return ok ? null : erro;
}

const somar = (itens) => itens.reduce((soma, { valor }) => soma + centavos(valor), 0) / 100;

export async function receberContas({ contas, data, forma, contaBancaria, observacao, faltasVistas, confirmo }, { pode, usuario }) {
  exigirBaixa(pode);
  recusarEscondido(forma, observacao);
  const banco = await acharContaBancaria(contaBancaria);
  const hoje = hojeEmSaoPaulo();
  const comum = { data: data ?? hoje, forma, contaBancariaId: banco?.id, observacao };
  const erroComum = await erroDosDados(comum);
  if (erroComum) throw new ErroDeFerramenta(erroComum);
  const achadas = await acharContas(contas);
  const motivo = (item) => item.erro ?? erroDaBaixaInteira(item.conta, comum.data, hoje);
  const resumo = { data: comum.data, forma: livre(forma) || "a de cada conta", contaBancaria: banco?.nome ?? "não informada", observacao: livre(observacao) };

  if (!confirmo) {
    const podem = achadas.filter((item) => !motivo(item)).map((item) => contaParaTela(item.conta));
    const total = somar(podem.map((c) => ({ valor: c.falta })));
    return previa({
      ...resumo,
      contas: podem.map((c) => ({ ...identificacao(c), ...dinheiro("falta", c.falta) })),
      naoPodem: achadas.filter(motivo).map((item) => ({ conta: item.codigo, erro: motivo(item) })),
      ...dinheiro("total", total),
      faltasVistas: podem.map((c) => ({ conta: c.codigo, valor: c.falta })),
    });
  }

  if (!faltasVistas?.length) throw new ErroDeFerramenta("Mande as faltasVistas da prévia (o que faltava em cada conta quando a pessoa confirmou).");
  const vistas = new Map(faltasVistas.map(({ conta, valor }) => [nomeDaReferencia(conta).toUpperCase(), valor]));
  const faltaVista = {};
  const recusadas = [];
  for (const item of achadas) {
    const visto = vistas.get(item.codigo.toUpperCase()) ?? vistas.get(String(item.conta?.id).toUpperCase());
    if (item.conta && visto !== undefined) faltaVista[item.conta.id] = visto;
    // Sem o valor visto a conta nao entra, mesmo que agora possa: a pessoa nao a viu na previa.
    else recusadas.push({ conta: item.codigo, erro: motivo(item) ?? "Sem faltaVista desta conta: peça a prévia de novo." });
  }
  const ids = Object.keys(faltaVista);
  const lote = ids.length ? await receberLote(ids, { ...comum, faltaVista }, usuario, { hoje }) : { recebidas: [], recusadas: [] };
  if (!lote.recusadas) throw new ErroDeFerramenta(lote.erro);
  const porId = new Map(achadas.filter((item) => item.conta).map((item) => [item.conta.id, item]));
  for (const { id, erro, mudou } of lote.recusadas) recusadas.push({ conta: porId.get(id).codigo, erro: mudou ? erro + MUDOU : erro });
  if (!lote.recebidas.length) throw new ErroDeFerramenta(recusadas.map((r) => `${r.conta}: ${r.erro}`).join(" "));
  const recebidas = lote.recebidas.map(({ id, valor }) => ({ conta: porId.get(id).codigo, ...dinheiro("valor", valor) }));
  return {
    gravado: true,
    ...resumo,
    recebidas,
    recusadas,
    ...dinheiro("total", lote.total),
    // Para o registro de atividades: todas as contas do lote e as vendas delas.
    codigos: achadas.filter((item) => item.conta).map((item) => item.codigo),
    vendas: achadas.map((item) => item.conta?.pedido?.numeroDaVenda).filter(Boolean),
  };
}

export async function lerConfiguracaoDoFinanceiro(_, { pode }) {
  exigirVer(pode);
  const [config, bancos] = await Promise.all([lerConfigFinanceira(), listarContasBancarias()]);
  return {
    contasBancarias: bancos.map(({ nome, ativa }) => ({ nome, ativa })),
    telegramHora: config.telegramHora,
    repasseDaLojaIntegrada: config.repasseLI,
    desde: config.desde,
  };
}

/** As mudancas de contas bancarias ja conferidas: `{ id?, nome?, ativa?, antes, depois }`, na ordem em que vieram. */
async function conferirBancarias(mudancas) {
  if (!mudancas?.length) return [];
  const bancos = await listarContasBancarias();
  const chave = (nome) => String(nome ?? "").trim().toLocaleLowerCase("pt-BR");
  const mexidas = new Set();
  const nomes = new Set();
  const conferidas = [];
  for (const { conta, nome, ativa } of mudancas) {
    const atual = conta ? bancos.find((banco) => chave(banco.nome) === chave(conta)) : null;
    if (conta && !atual) throw new ErroDeFerramenta(`Conta bancária "${conta}" não encontrada. As que existem: ${bancos.map((banco) => banco.nome).join(", ")}.`);
    const pedido = { id: atual?.id, nome, ativa };
    const { dados } = exigirOk(await conferirContaBancaria(pedido));
    // Duas vezes a mesma conta ou o mesmo nome no mesmo pedido so falharia no meio da gravacao.
    if (atual && mexidas.has(atual.id)) throw new ErroDeFerramenta(`A conta bancária ${atual.nome} aparece duas vezes.`);
    if (dados.nome && nomes.has(chave(dados.nome))) throw new ErroDeFerramenta("Já existe uma conta bancária com este nome.");
    if (atual) mexidas.add(atual.id);
    if (dados.nome) nomes.add(chave(dados.nome));
    const antes = atual ? { nome: atual.nome, ativa: atual.ativa } : null;
    const depois = { nome: dados.nome ?? antes?.nome, ativa: dados.ativa ?? antes?.ativa ?? true };
    if (antes && antes.nome === depois.nome && antes.ativa === depois.ativa) continue;
    conferidas.push({ pedido, antes, depois });
  }
  return conferidas;
}

/*
 * A configuracao e cada conta bancaria sao gravacoes separadas, ja conferidas: so uma corrida para no meio, e entao a
 * recusa diz o que entrou, senao o assistente diria que nada foi salvo.
 */
async function gravarConfiguracao(parcial, bancarias) {
  const salvos = [];
  try {
    if (Object.keys(parcial).length) {
      exigirOk(await salvarConfigFinanceira(parcial));
      if ("telegramHora" in parcial) salvos.push("a hora do aviso");
      if ("repasseLI" in parcial) salvos.push("o prazo do repasse");
    }
    for (const { pedido, depois } of bancarias) {
      exigirOk(await salvarContaBancaria(pedido));
      salvos.push(`a conta bancária ${depois.nome}`);
    }
  } catch (erro) {
    if (!salvos.length) throw erro;
    if (erro?.name !== "ErroDeFerramenta") console.error("[mcp] configurarFinanceiro parou no meio:", erro);
    const motivo = erro?.name === "ErroDeFerramenta" ? erro.message : "Falha ao gravar.";
    throw new ErroDeFerramenta(`${motivo} Já ficou salvo: ${salvos.join(", ")}. O resto não foi gravado: confira com lerConfiguracaoDoFinanceiro.`);
  }
}

export async function configurarFinanceiro({ telegramHora, repasseDaLojaIntegrada, contasBancarias, confirmo }, { pode }) {
  exigirNivel(pode, "editar", "configurar o Financeiro");
  const config = await lerConfigFinanceira();
  const parcial = {};
  if (telegramHora !== undefined && telegramHora !== config.telegramHora) parcial.telegramHora = telegramHora;
  if (repasseDaLojaIntegrada?.length) {
    // A gravacao troca a tabela inteira: parte da atual, para mudar uma forma sem apagar as outras.
    const tabela = { ...config.repasseLI };
    for (const { forma, dias } of repasseDaLojaIntegrada) {
      if (dias === null) delete tabela[forma.toLowerCase()];
      else tabela[forma.toLowerCase()] = dias;
    }
    const mudou = Object.keys({ ...config.repasseLI, ...tabela }).some((forma) => config.repasseLI[forma] !== tabela[forma]);
    if (mudou) parcial.repasseLI = tabela;
  }
  exigirOk(dadosDaConfig(parcial));
  const bancarias = await conferirBancarias(contasBancarias);
  if (!Object.keys(parcial).length && !bancarias.length) throw new ErroDeFerramenta("Nada a mudar: informe a hora do aviso, o prazo do repasse ou uma conta bancária.");

  const nomes = { telegramHora: "telegramHora", repasseLI: "repasseDaLojaIntegrada" };
  const antes = Object.fromEntries(Object.keys(parcial).map((campo) => [nomes[campo], config[campo]]));
  const depois = Object.fromEntries(Object.keys(parcial).map((campo) => [nomes[campo], parcial[campo]]));
  if (bancarias.length) {
    antes.contasBancarias = bancarias.map((b) => b.antes);
    depois.contasBancarias = bancarias.map((b) => b.depois);
  }
  const resumo = { antes, depois };
  if (!confirmo) return previa(resumo);
  await gravarConfiguracao(parcial, bancarias);
  return { gravado: true, ...resumo };
}

export async function desfazerRecebimento({ recebimento, confirmo }, { pode, usuario }) {
  exigirBaixa(pode);
  const baixa = await prisma.baixaDeConta.findFirst({
    where: { id: recebimento, conta: { tipo: "RECEBER" } },
    include: { conta: { include: INCLUDE_DA_CONTA }, contaBancaria: { select: { nome: true } } },
  });
  if (!baixa) throw new ErroDeFerramenta("Recebimento não encontrado. Veja os ids com lerContaAReceber.");
  const erro = erroDoDesfazer(baixa.conta, baixa);
  if (erro) throw new ErroDeFerramenta(erro);
  const resumo = {
    ...identificacao(contaParaTela(baixa.conta)),
    ...dinheiro("valor", Number(baixa.valor)),
    data: diaDe(baixa.data),
    contaBancaria: baixa.contaBancaria?.nome ?? null,
    registradoPor: baixa.criadoPor,
    registradoEm: baixa.criadoEm,
  };
  if (!confirmo) return previa({ ...resumo, efeito: efeitoDoDesfazer(contaParaTela(baixa.conta), baixa.valor) });
  const { conta } = exigirOk(await desfazerBaixa(baixa.id, usuario));
  return { gravado: true, ...resumo, ...dinheiro("falta", conta.falta), situacao: situacaoDaConta(conta, hojeEmSaoPaulo()).texto };
}

export async function cancelarContaAReceber({ conta, motivo, confirmo }, { pode }) {
  exigirNivel(pode, "excluir", "cancelar contas a receber");
  recusarEscondido(motivo);
  const atual = await acharConta(conta);
  const vivas = await prisma.baixaDeConta.count({ where: { contaId: atual.id, desfeitaEm: null } });
  const erro = erroDoCancelamento(atual, vivas, motivo);
  if (erro) throw new ErroDeFerramenta(erro);
  const antes = contaParaTela(atual);
  const resumo = { ...identificacao(antes), descricao: livre(antes.descricao), ...dinheiro("valor", antes.valor), vencimento: antes.vencimento, motivo: livre(motivo) };
  if (!confirmo) return previa(resumo);
  exigirOk(await cancelarConta(atual.id, motivo));
  return { gravado: true, ...resumo, situacao: "Cancelada" };
}

export async function anotarCobranca({ conta, texto, proximoContato, confirmo }, { pode, usuario }) {
  exigirNivel(pode, "editar", "anotar cobranças");
  recusarEscondido(texto);
  const antes = contaParaTela(await acharConta(conta));
  const { conversa, dia } = exigirOk(conferirCobranca({ texto, proximoContato }));
  const resumo = { ...identificacao(antes), texto: livre(conversa), proximoContato: dia };
  // O proximo contato da conta passa a ser o desta anotacao, mesmo vazio: a previa mostra o que sai.
  if (!confirmo) return previa({ ...resumo, proximoContatoDeHoje: antes.proximoContato });
  exigirOk(await anotar(antes.id, { texto, proximoContato }, usuario));
  return { gravado: true, ...resumo };
}

// ---- As ferramentas ----

export const FERRAMENTAS_DO_FINANCEIRO_LEITURA = [
  {
    nome: "resumoDasContasAReceber",
    descricao: "Os cinco números de Financeiro > Contas a receber (atrasadas, vence hoje, próximos 7 dias, a receber no total e recebido no mês), em valor e quantidade: geral e por grupo (a prazo, Mercado Livre, Loja Integrada).",
    esquema: z.object({}),
    anotacoes: LEITURA,
    executar: resumoDasContasAReceber,
  },
  {
    nome: "listarContasAReceber",
    descricao: "As contas a receber, com o total. Sem filtro: as em aberto do grupo a prazo (vendas a prazo e digitadas à mão), por vencimento. Com venda: todas as contas dela.",
    esquema: z.object({
      grupo: z.enum(Object.keys(GRUPOS)).optional().describe("Padrão aPrazo; todas inclui Mercado Livre e Loja Integrada"),
      situacao: z.enum(SITUACOES).optional().describe("Padrão abertas; hoje = vence hoje; seteDias = de amanhã a 7 dias"),
      busca: TEXTO(120).optional().describe("Nome, descrição, número do boleto, CR-0012 ou PV311"),
      cliente: TEXTO(120).optional().describe("Cliente do cadastro (CPF/CNPJ ou nome); para nome digitado à mão use busca"),
      venda: TEXTO(60).optional().describe("A venda: PV311, número do canal ou do Bling"),
      de: TEXTO(10).optional().describe("Vencimento desde, AAAA-MM-DD"),
      ate: TEXTO(10).optional().describe("Vencimento até, AAAA-MM-DD"),
      ordenar: z.enum(ORDENS).optional(),
      direcao: z.enum(["asc", "desc"]).optional(),
      pagina: z.number().int().min(1).optional(),
      limite: z.number().int().min(1).max(100).optional().describe("Padrão 25"),
    }),
    anotacoes: LEITURA,
    executar: listarContasAReceber,
  },
  {
    nome: "lerContaAReceber",
    descricao: "Uma conta a receber inteira: dados, recebimentos (com o id, para desfazerRecebimento), cobranças anotadas e a lista dos anexos (só tipo, nome e data).",
    esquema: z.object({ conta: CONTA }),
    anotacoes: LEITURA,
    executar: lerContaAReceber,
  },
  {
    nome: "lerConfiguracaoDoFinanceiro",
    descricao: "A configuração do Financeiro: as contas bancárias (nome e se está ativa), a hora do aviso no Telegram, o prazo do repasse da Loja Integrada por forma de pagamento (dias) e desde quando vendas do ML e da LI geram conta.",
    esquema: z.object({}),
    anotacoes: LEITURA,
    executar: lerConfiguracaoDoFinanceiro,
  },
];

export const FERRAMENTAS_DO_FINANCEIRO_ESCRITA = [
  {
    nome: "criarContaAReceber",
    descricao: "Cria uma conta a receber digitada à mão (serviço, aluguel, conserto), em parcelas mensais com os centavos na última. Venda não precisa: a conta nasce sozinha. Dois passos: sem confirmo devolve as parcelas; com confirmo: true cria.",
    esquema: z.object({
      cliente: TEXTO(120).optional().describe("Cliente do cadastro (CPF/CNPJ ou nome)"),
      nome: TEXTO(200).optional().describe("Nome de quem paga, quando não há cadastro"),
      descricao: TEXTO(300).optional(),
      valor: z.number().describe("Valor total, em reais"),
      primeiroVencimento: TEXTO(10).describe("AAAA-MM-DD"),
      parcelas: z.number().int().optional().describe("Padrão 1"),
      forma: TEXTO(100).optional().describe("Ex.: Boleto, Pix"),
      documento: TEXTO(200).optional().describe("Número do boleto ou do documento"),
      observacoes: TEXTO(3000).optional(),
      confirmo: CONFIRMO,
    }),
    anotacoes: ESCRITA,
    executar: criarContaAReceber,
  },
  {
    nome: "editarContaAReceber",
    descricao: "Muda vencimento, valor, número do documento, observações ou próximo contato de uma conta, e a descrição e a forma das digitadas à mão (texto vazio limpa). Dois passos: sem confirmo devolve antes e depois; com confirmo: true grava.",
    esquema: z.object({
      conta: CONTA,
      vencimento: TEXTO(10).optional().describe("AAAA-MM-DD"),
      valor: z.number().optional(),
      descricao: TEXTO(300).optional().describe("Só em conta digitada à mão"),
      forma: TEXTO(100).optional().describe("Só em conta digitada à mão"),
      documento: TEXTO(200).optional(),
      observacoes: TEXTO(3000).optional(),
      proximoContato: TEXTO(10).optional().describe("AAAA-MM-DD"),
      confirmo: CONFIRMO,
    }),
    anotacoes: ESCRITA,
    executar: editarContaAReceber,
  },
  {
    nome: "receberConta",
    descricao: "Registra o recebimento (baixa) de uma conta, inteira ou em parte. Dois passos: sem confirmo devolve a prévia e faltaVista; com confirmo: true e a mesma faltaVista grava. Só quando a pessoa pedir.",
    esquema: z.object({
      conta: CONTA,
      valor: z.number().optional().describe("Padrão: tudo o que falta"),
      data: TEXTO(10).optional().describe("Quando o dinheiro entrou, AAAA-MM-DD; padrão hoje"),
      forma: TEXTO(100).optional().describe("Padrão: a da conta"),
      contaBancaria: TEXTO(100).optional().describe("Pelo nome: Banrisul, Nubank, Caixa..."),
      observacao: TEXTO(1000).optional(),
      faltaVista: z.number().optional().describe("Obrigatória no segundo passo: a faltaVista que a prévia devolveu"),
      confirmo: CONFIRMO,
    }),
    anotacoes: ESCRITA,
    executar: receberConta,
  },
  {
    nome: "desfazerRecebimento",
    descricao: "Desfaz um recebimento lançado à mão (ele continua no histórico, sem somar). O id vem de lerContaAReceber. Dois passos: sem confirmo mostra valor, data e quem lançou; com confirmo: true desfaz. Só quando a pessoa pedir.",
    esquema: z.object({ recebimento: TEXTO(40).min(1).describe("O id do recebimento"), confirmo: CONFIRMO }),
    anotacoes: ESCRITA,
    executar: desfazerRecebimento,
  },
  {
    nome: "cancelarContaAReceber",
    descricao: "Cancela uma conta sem recebimento, com o motivo; a de venda não renasce. Dois passos: sem confirmo devolve a prévia; com confirmo: true cancela. Só quando a pessoa pedir.",
    esquema: z.object({ conta: CONTA, motivo: TEXTO(1000).optional().describe("Obrigatório"), confirmo: CONFIRMO }),
    anotacoes: ESCRITA,
    executar: cancelarContaAReceber,
  },
  {
    nome: "anotarCobranca",
    descricao: "Anota uma conversa de cobrança numa conta e a data do próximo contato. Dois passos: sem confirmo devolve a prévia; com confirmo: true grava.",
    esquema: z.object({ conta: CONTA, texto: TEXTO(3000).optional().describe("O que foi falado"), proximoContato: TEXTO(10).optional().describe("AAAA-MM-DD"), confirmo: CONFIRMO }),
    anotacoes: ESCRITA,
    executar: anotarCobranca,
  },
  {
    nome: "receberContas",
    descricao: "Recebe de uma vez o que falta de várias contas, com a mesma data, forma e conta bancária (o Receber marcadas da tela). Dois passos: sem confirmo lista cada conta, o total e as que não podem; com confirmo: true e as faltasVistas da prévia grava. Só quando a pessoa pedir.",
    esquema: z.object({
      contas: z.array(CONTA).min(1).max(MAXIMO_DO_LOTE),
      data: TEXTO(10).optional().describe("Quando o dinheiro entrou, AAAA-MM-DD; padrão hoje"),
      forma: TEXTO(100).optional().describe("Padrão: a de cada conta"),
      contaBancaria: TEXTO(100).optional().describe("Pelo nome: Banrisul, Nubank, Caixa..."),
      observacao: TEXTO(1000).optional(),
      faltasVistas: z.array(z.object({ conta: CONTA, valor: z.number() })).max(MAXIMO_DO_LOTE).optional().describe("Obrigatória no segundo passo: as faltasVistas que a prévia devolveu"),
      confirmo: CONFIRMO,
    }),
    anotacoes: ESCRITA,
    executar: receberContas,
  },
  {
    nome: "configurarFinanceiro",
    descricao: "Muda a configuração do Financeiro: hora do aviso no Telegram, prazo do repasse da Loja Integrada por forma e contas bancárias (criar, renomear, ativar ou desativar). Só o que for informado muda. Dois passos: sem confirmo devolve antes e depois; com confirmo: true grava.",
    esquema: z.object({
      telegramHora: z.number().optional().describe("0 a 23"),
      repasseDaLojaIntegrada: z
        .array(z.object({ forma: TEXTO(60).min(1).describe("A forma como a loja a chama, ex.: cartao_credito"), dias: z.number().nullable().describe("0 a 60; null tira a forma da tabela") }))
        .max(30)
        .optional(),
      contasBancarias: z
        .array(
          z.object({
            conta: TEXTO(100).optional().describe("O nome atual da conta a mudar; vazio = criar uma"),
            nome: TEXTO(200).optional().describe("O nome novo"),
            ativa: z.boolean().optional(),
          }),
        )
        .max(20)
        .optional(),
      confirmo: CONFIRMO,
    }),
    anotacoes: ESCRITA,
    executar: configurarFinanceiro,
  },
];
