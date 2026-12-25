import { z } from "zod";

import { prisma } from "@/lib/db";
import { emDinheiro } from "@/lib/dinheiro";
import { desfazerBaixa, erroDoDesfazer, erroDosDados, receberConta as receber } from "@/lib/financeiro/baixa";
import {
  INCLUDE_DA_CONTA,
  anotarCobranca as anotar,
  cancelarConta,
  conferirCobranca,
  criarContasManuais,
  editarConta,
  erroDoCancelamento,
  lerConta,
  listarContas,
  listarContasBancarias,
  mudancasDaEdicao,
  resumoDasContas,
} from "@/lib/financeiro/banco";
import { centavos, contaParaTela, diaDe, numeroDaConta, numeroDigitado, parcelasManuais, situacaoDaConta, validarBaixa, validarContaManual } from "@/lib/financeiro/regras";
import { hojeEmSaoPaulo } from "@/lib/propostas/regras";
import { ErroDeFerramenta } from "@/lib/riseAi/ferramentas/erro";

import { CONFIRMO, ESCRITA, LEITURA, acharCliente, exigir, exigirOk, previa } from "./doisPassos.js";
import { acharPedido } from "./pedidosDeVenda.js";

/**
 * Contas a receber pelo MCP (spec 2026-12-25-contas-a-receber-design.md, secao 10): o que a tela Financeiro > Contas a
 * receber faz, pelas MESMAS funcoes de `lib/financeiro/` e com o mesmo acesso. O que grava tem dois passos (doisPassos.js),
 * e a previa recusa pelas mesmas regras da gravacao. Anexar fica so na tela: o MCP nao recebe arquivo.
 *
 * Do cliente sai so o nome. O `documento` da conta (numero do boleto) sai como `numeroDoDocumento`, para nao se passar pelo
 * CPF/CNPJ.
 */

const TEXTO = (maximo) => z.string().trim().max(maximo);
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

// ---- A conta ----

async function acharConta(referencia) {
  const texto = String(referencia ?? "").trim();
  const numero = numeroDigitado(texto);
  const conta = await prisma.contaFinanceira.findFirst({ where: { tipo: "RECEBER", ...(numero ? { numero } : { id: texto }) }, include: INCLUDE_DA_CONTA });
  if (!conta) throw new ErroDeFerramenta(`Conta ${numero ? numeroDaConta(numero) : texto} não encontrada.`);
  return conta;
}

/** Dinheiro como numero (para somar) e como a tela o escreve. */
const dinheiro = (nome, valor) => ({ [nome]: valor, [`${nome}Texto`]: emDinheiro(valor) });

/** Quem e a conta, no comeco de toda resposta. `conta` e `venda` tambem marcam a linha do registro de atividades. */
const identificacao = (c) => ({ conta: c.codigo, venda: c.pedido?.numeroDaVenda ?? null, cliente: c.nomeDaPessoa });

/** `c` e a conta de `contaParaTela`. */
function contaParaMostrar(c, hoje) {
  const situacao = situacaoDaConta(c, hoje);
  return {
    ...identificacao(c),
    grupo: NOME_DO_GRUPO[c.grupo] ?? c.grupo,
    descricao: c.descricao,
    parcela: `${c.parcela}/${c.parcelas}`,
    ...dinheiro("valor", c.valor),
    ...dinheiro("recebido", c.valorBaixado),
    ...dinheiro("falta", c.falta),
    vencimento: c.vencimento,
    situacao: situacao.texto,
    ...(situacao.chave === "ATRASADA" && { diasDeAtraso: situacao.dias }),
    forma: c.forma,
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
  const clienteId = cliente ? (await acharCliente(cliente)).id : undefined;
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
    observacoes: c.observacoes,
    editadaAMao: c.editadaAMao,
    motivoDoCancelamento: c.motivoDoCancelamento,
    criadaPor: c.criadoPor,
    criadaEm: c.criadoEm,
    recebimentos: c.baixas.map((b) => ({
      id: b.id,
      ...dinheiro("valor", b.valor),
      data: b.data,
      forma: b.forma,
      contaBancaria: b.contaBancaria,
      automatica: b.automatica,
      observacao: b.observacao,
      registradoPor: b.criadoPor,
      registradoEm: b.criadoEm,
      desfeitoEm: b.desfeitaEm,
      desfeitoPor: b.desfeitaPor,
    })),
    cobrancas: c.cobrancas.map(({ em, quem, texto, proximoContato }) => ({ em, quem, texto, proximoContato })),
    anexos: c.anexos.map((a) => ({ tipo: a.tipo, nome: a.nomeOriginal, enviadoEm: a.enviadoEm })),
  };
}

// ---- Escrita ----

export async function criarContaAReceber({ cliente, nome, confirmo, ...dados }, { pode, usuario }) {
  exigirNivel(pode, "editar", "criar contas a receber");
  if (cliente && nome) throw new ErroDeFerramenta("Informe o cliente cadastrado ou o nome, não os dois.");
  const cadastrado = cliente ? await acharCliente(cliente) : null;
  const conta = { ...dados, nome, clienteId: cadastrado?.id };
  const { ok, erros } = validarContaManual(conta);
  if (!ok) throw new ErroDeFerramenta(Object.values(erros)[0]);
  const parcelas = parcelasManuais(conta);
  const resumo = { cliente: cadastrado?.nome ?? nome, descricao: dados.descricao ?? null, forma: dados.forma ?? null, ...dinheiro("total", centavos(dados.valor) / 100) };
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

const EDITAVEIS = ["vencimento", "valor", "documento", "observacoes", "proximoContato"];
const NOME_NA_EDICAO = { documento: "numeroDoDocumento" };

export async function editarContaAReceber({ conta, confirmo, ...dados }, { pode }) {
  exigirNivel(pode, "editar", "editar contas a receber");
  const atual = await acharConta(conta);
  if (!EDITAVEIS.some((campo) => dados[campo] !== undefined)) throw new ErroDeFerramenta("Nada a mudar: informe vencimento, valor, documento, observações ou próximo contato.");
  const { mudar } = exigirOk(mudancasDaEdicao(atual, dados));
  const antes = contaParaTela(atual);
  const depois = contaParaTela({ ...atual, ...mudar });
  const mudados = EDITAVEIS.filter((campo) => mudar[campo] !== undefined && antes[campo] !== depois[campo]);
  if (!mudados.length) throw new ErroDeFerramenta("Nada a mudar: a conta já está assim.");
  const lado = (c) => Object.fromEntries(mudados.map((campo) => [NOME_NA_EDICAO[campo] ?? campo, c[campo]]));
  const resumo = { ...identificacao(antes), antes: lado(antes), depois: lado(depois) };
  if (!confirmo) return previa({ ...resumo, ...(mudar.editadaAMao && { aviso: "A conta deixa de acompanhar o valor e o vencimento da venda." }) });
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
  const resumo = { ...identificacao(antes), ...dinheiro("valor", pedido.valor), data: pedido.data, forma: forma || antes.forma, contaBancaria: banco?.nome ?? "não informada", observacao: observacao ?? null };
  if (!confirmo) {
    if (valor === undefined && atual.status === "QUITADA") throw new ErroDeFerramenta("A conta já está recebida.");
    const erro = await erroDosDados(pedido);
    if (erro) throw new ErroDeFerramenta(erro);
    exigirOk(validarBaixa(pedido, atual, hoje));
    return previa({ ...resumo, faltaVista: antes.falta, faltaDepois: (centavos(antes.falta) - centavos(pedido.valor)) / 100 });
  }
  if (faltaVista === undefined) throw new ErroDeFerramenta("Mande a faltaVista da prévia (o valor que faltava quando a pessoa confirmou).");
  const resultado = await receber(atual.id, { ...pedido, faltaVista }, usuario, { hoje });
  if (!resultado.ok) throw new ErroDeFerramenta(resultado.mudou ? `${resultado.erro} Peça a prévia de novo.` : resultado.erro);
  return { gravado: true, ...resumo, ...dinheiro("falta", resultado.conta.falta), situacao: situacaoDaConta(resultado.conta, hoje).texto };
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
  if (!confirmo) return previa(resumo);
  const { conta } = exigirOk(await desfazerBaixa(baixa.id, usuario));
  return { gravado: true, ...resumo, ...dinheiro("falta", conta.falta), situacao: situacaoDaConta(conta, hojeEmSaoPaulo()).texto };
}

export async function cancelarContaAReceber({ conta, motivo, confirmo }, { pode }) {
  exigirNivel(pode, "excluir", "cancelar contas a receber");
  const atual = await acharConta(conta);
  const vivas = await prisma.baixaDeConta.count({ where: { contaId: atual.id, desfeitaEm: null } });
  const erro = erroDoCancelamento(atual, vivas, motivo);
  if (erro) throw new ErroDeFerramenta(erro);
  const antes = contaParaTela(atual);
  const resumo = { ...identificacao(antes), descricao: antes.descricao, ...dinheiro("valor", antes.valor), vencimento: antes.vencimento, motivo };
  if (!confirmo) return previa(resumo);
  exigirOk(await cancelarConta(atual.id, motivo));
  return { gravado: true, ...resumo, situacao: "Cancelada" };
}

export async function anotarCobranca({ conta, texto, proximoContato, confirmo }, { pode, usuario }) {
  exigirNivel(pode, "editar", "anotar cobranças");
  const antes = contaParaTela(await acharConta(conta));
  const { conversa, dia } = exigirOk(conferirCobranca({ texto, proximoContato }));
  const resumo = { ...identificacao(antes), texto: conversa, proximoContato: dia };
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
    descricao: "Muda vencimento, valor, número do documento, observações ou próximo contato de uma conta (texto vazio limpa). Dois passos: sem confirmo devolve antes e depois; com confirmo: true grava.",
    esquema: z.object({
      conta: CONTA,
      vencimento: TEXTO(10).optional().describe("AAAA-MM-DD"),
      valor: z.number().optional(),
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
];
