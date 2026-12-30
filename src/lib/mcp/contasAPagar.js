import { z } from "zod";

import { numeroDoPedido } from "@/lib/compras/regras";
import { prisma } from "@/lib/db";
import { emDinheiro } from "@/lib/dinheiro";
import { erroDosDados } from "@/lib/financeiro/baixa";
import { listarContasBancarias } from "@/lib/financeiro/banco";
import { anexosDoPedidoDeCompra } from "@/lib/financeiro/pagar/arquivos";
import {
  cancelarContaAPagar as cancelar,
  comAlertaDoPedido,
  conferirCategoria,
  criarContasAPagarManuais,
  editarContaAPagar as editar,
  erroDoCancelamentoAPagar,
  lerConfigDoAPagar,
  lerContaAPagar as ler,
  listarCategorias,
  listarContasAPagar as listar,
  mudancasDaEdicaoAPagar,
  reabrirContaAPagar as reabrir,
  resumoDasContasAPagar as resumoDoTopo,
  salvarCategoria,
  salvarConfigDoAPagar,
} from "@/lib/financeiro/pagar/banco";
import { SITES, conferirCartao, conferirPadraoDoSite, lerPadroesDosSites, listarCartoes, salvarCartao, salvarPadraoDoSite } from "@/lib/financeiro/pagar/cartoes";
import { DENTRO_DA_FATURA } from "@/lib/financeiro/pagar/fatura";
import { faturaDaData } from "@/lib/financeiro/pagar/faturaRegras";
import { ORIGENS_DA_LISTA, SITUACOES_DA_LISTA } from "@/lib/financeiro/pagar/lista";
import { impostoDoMes as calcularImpostoDoMes } from "@/lib/financeiro/pagar/imposto";
import { listarModelos } from "@/lib/financeiro/pagar/modelos";
import { SITUACOES_DO_MODELO } from "@/lib/financeiro/pagar/modelosRegras";
import { MAXIMO_DO_LOTE, desfazerPagamento as desfazer, erroDoDesfazerAPagar, pagarConta as pagar, pagarContas as pagarLote } from "@/lib/financeiro/pagar/pagamento";
import { contaAPagarParaTela, efeitoDoDesfazer, faltaAPagar, juntarAlertas, numeroDaContaAPagar, porQueNaoEntraNoLote, saiDoBanco, statusPeloPago, validarContaManual, validarPagamento } from "@/lib/financeiro/pagar/regras";
import { centavos, diaDe, erroDoValor, parcelasManuais } from "@/lib/financeiro/regras";
import { hojeEmSaoPaulo } from "@/lib/propostas/regras";
import { ErroDeFerramenta } from "@/lib/riseAi/ferramentas/erro";
import { mascararDadosPessoais, temDadoEscondido } from "@/lib/riseAi/mascarar";

import { CARTAO, PADRAO_DO_SITE, acharCartao, acharContaBancaria, chave, escolhaDoSite, escolhaPorExtenso, naoAchou } from "./cartoes.js";
import { acharFornecedor, acharPedido } from "./compras.js";
import { CONFIRMO, ESCRITA, LEITURA, exigir, exigirOk, previa } from "./doisPassos.js";

/**
 * Contas a pagar pelo MCP (spec 2026-12-25-contas-a-pagar-design.md, secao 11), no molde de `financeiro.js`: o que a tela
 * Financeiro > Contas a pagar faz, pelas MESMAS funcoes de `lib/financeiro/pagar/` e com o mesmo acesso. O que grava tem
 * dois passos, e a previa recusa pelas mesmas regras da gravacao. Anexar fica so na tela: o MCP nao recebe arquivo.
 *
 * O Rise so ANOTA o pagamento; o texto diz isso em toda parte, senao o assistente contaria que o boleto foi pago.
 * Do credor sai so o nome, e o texto que alguem digita sai mascarado (`livre`). No banco fica como foi digitado. A excecao
 * e o numero do documento, que sai inteiro, como no receber: o numero de um boleto pode parecer um telefone, e mascarado
 * ninguem acharia o boleto.
 */

export const TEXTO = (maximo) => z.string().trim().max(maximo);
export const livre = (texto) => (texto ? mascararDadosPessoais(texto).texto : (texto ?? null));
/** O assistente le a anotacao mascarada; regravada, ela apagaria o telefone de verdade. */
export function recusarEscondido(...textos) {
  if (textos.some(temDadoEscondido)) throw new ErroDeFerramenta("O texto traz um dado escondido (telefone, e-mail ou CPF). Escreva o texto completo ou edite na tela do Rise.");
}
export const falhar = (erro) => {
  throw new ErroDeFerramenta(erro);
};
/** O que se diz junto de "a conta mudou": sem isso o assistente so refaz a previa e confirma por cima. */
const MUDOU = " Peça a prévia de novo. Confira os pagamentos com lerContaAPagar e mostre a nova prévia à pessoa antes de confirmar.";
export const CONTA = TEXTO(40).min(1).describe("A conta: CP-0012, 12 ou o id");
export const SO_REGISTRA = "O Rise só registra: nenhum dinheiro é pago nem transferido daqui.";

const ORDENS = ["vencimento", "credor", "descricao", "categoria", "parcela", "valor", "falta", "situacao"];

// ---- Acesso (o da tela: `app/financeiro/pagar/acoes.js`) ----

function exigirVer(pode) {
  exigir(pode, "dado.financeiro", "ver", "ver o Financeiro");
  exigir(pode, "tela.financeiro.pagar", "ver", "ver as contas a pagar");
}

export function exigirNivel(pode, nivel, motivo) {
  exigirVer(pode);
  exigir(pode, "tela.financeiro.pagar", nivel, motivo);
}

function exigirPagar(pode) {
  exigirVer(pode);
  exigir(pode, "acao.financeiro.pagar", "executar", "registrar nem desfazer pagamento de contas");
}

/** O CNPJ e do cadastro: aceita-lo de quem nao o ve la diria de quem ele e. */
export async function fornecedorDaConta(referencia, pode) {
  const soDigitos = referencia.replace(/\D/g, "").length === 14 && /^[\d./\-\s]+$/.test(referencia);
  if (soDigitos && !pode("tela.cadastros.fornecedores", "ver")) falhar("Informe o fornecedor pelo nome.");
  return acharFornecedor(referencia);
}

// ---- A conta ----

const numeroDigitado = (texto) => Number(/^(?:cp)?[\s-]*(\d{1,9})$/i.exec(String(texto ?? "").trim())?.[1]) || null;
/** A referencia como a pessoa a reconhece ("12" vira "CP-0012"). */
const nomeDaReferencia = (texto) => (numeroDigitado(texto) ? numeroDaContaAPagar(numeroDigitado(texto)) : String(texto).trim());

/** A linha do banco, com o que a tela mostra ao lado e os pagamentos vivos (as regras da edicao olham para eles). */
const INCLUDE = {
  categoria: { select: { nome: true } },
  pedidoDeCompra: { select: { id: true, numero: true } },
  cartao: { select: { nome: true } },
  fatura: { select: { id: true, numero: true } },
  pagamentos: { where: { desfeitoEm: null }, select: { automatico: true, desfeitoEm: true } },
  _count: { select: { anexos: true, contasDaFatura: { where: DENTRO_DA_FATURA } } },
};

export async function acharConta(referencia) {
  const texto = String(referencia ?? "").trim();
  const numero = numeroDigitado(texto);
  const conta = await prisma.contaAPagar.findUnique({ where: numero ? { numero } : { id: texto }, include: INCLUDE });
  return conta ?? falhar(`Conta ${nomeDaReferencia(texto)} não encontrada.`);
}

/** Dinheiro como numero (para somar) e como a tela o escreve. */
export const dinheiro = (nome, valor, moeda = "BRL") => ({ [nome]: valor, [`${nome}Texto`]: emDinheiro(valor, { currency: moeda }) });

/** Quem e a conta, no comeco de toda resposta. `conta` e `pedido` tambem marcam a linha do registro de atividades. */
export const identificacao = (c) => ({ conta: c.codigo, pedido: c.pedido ? numeroDoPedido(c.pedido.numero) : null, credor: livre(c.credor) });

/** `c` e a conta de `contaAPagarParaTela`. */
const contaParaMostrar = (c) => ({
  ...identificacao(c),
  origem: c.origem,
  descricao: livre(c.descricao),
  categoria: c.categoria,
  parcela: c.parcela,
  ...dinheiro("valor", c.valor, c.moeda),
  // O valor e uma estimativa: so se paga informando o certo (valorConfirmado).
  ...(c.valorAConfirmar && { valorAConfirmar: true }),
  ...dinheiro("pago", c.valorPago, c.moeda),
  ...dinheiro("falta", c.falta, c.moeda),
  vencimento: c.vencimento,
  situacao: c.situacao.texto,
  ...(c.situacao.chave === "ATRASADA" && { diasDeAtraso: c.situacao.dias }),
  forma: livre(c.forma),
  cartao: c.cartao,
  mesDaFatura: c.mesDaFatura,
  numeroDoDocumento: c.documento,
  temAnexo: c.temAnexo,
  aviso: c.aviso?.texto ?? null,
});

/** A categoria pelo nome, sem diferenca de maiusculas. Desativada, serve para filtrar e nao para conta nova. */
export async function acharCategoria(nome, { paraConta = false } = {}) {
  const todas = await listarCategorias();
  const achada = todas.find((categoria) => chave(categoria.nome) === chave(nome)) ?? naoAchou("Categoria", nome, todas.filter(({ ativa }) => ativa));
  if (paraConta && !achada.ativa) falhar(`A categoria ${achada.nome} está desativada.`);
  return achada;
}

const cartaoParaMostrar = ({ nome, diaDoFechamento, diaDoVencimento, ativo }) => ({ nome, diaDoFechamento, diaDoVencimento, ativo });
export const contaFixaParaMostrar = (m) => ({ nome: livre(m.nome), credor: livre(m.nomeDoCredor), categoria: m.categoria, dia: m.dia, valor: m.valor, valorFixo: m.valorFixo, forma: livre(m.forma), cartao: m.cartao });

// ---- Leitura ----

export async function resumoDasContasAPagar(_, { pode }) {
  exigirVer(pode);
  const resumo = await resumoDoTopo();
  const um = ({ valor, n }) => ({ ...dinheiro("valor", valor), n });
  return { atrasadas: um(resumo.atrasadas), venceHoje: um(resumo.hoje), proximos7Dias: um(resumo.seteDias), aPagar: um(resumo.aPagar), pagoNoMes: um(resumo.pagoNoMes), pedemAtencao: resumo.pedemAtencao };
}

export async function listarContasAPagar({ origem, situacao, categoria, fornecedor, pedido, busca, de, ate, ordenar, direcao, pagina = 1, limite = 25 }, { pode }) {
  exigirVer(pode);
  // Data torta seria ignorada pelo filtro, e a lista inteira passaria por "o periodo pedido".
  for (const data of [de, ate]) if (data && !diaDe(data)) falhar(`Data inválida: ${data}. Use AAAA-MM-DD.`);
  const filtro = {
    origem,
    // Quem pergunta por UM pedido quer as contas dele, pagas ou nao.
    situacao: situacao ?? (pedido ? "todas" : "abertas"),
    categoriaId: categoria ? (await acharCategoria(categoria)).id : undefined,
    fornecedorId: fornecedor ? (await fornecedorDaConta(fornecedor, pode)).id : undefined,
    pedidoDeCompraId: pedido ? await acharPedido(pedido) : undefined,
  };
  const { contas, total } = await listar({ ...filtro, busca, de, ate, ordenar, direcao, pagina, porPagina: limite });
  return { total, pagina, contas: contas.map(contaParaMostrar) };
}

export async function lerContaAPagar({ conta }, { pode }) {
  exigirVer(pode);
  const c = await ler((await acharConta(conta)).id);
  // Os arquivos do pedido sao dado do Compras, como na janela da conta.
  const doPedido = c.pedido && pode("tela.compras.pedidos", "ver") ? await anexosDoPedidoDeCompra(c.pedido.id) : null;
  return {
    ...contaParaMostrar(c),
    // A de dentro se paga pela fatura; a fatura traz o que tem dentro.
    fatura: c.fatura?.codigo ?? null,
    ...(c.comprasDaFatura && {
      comprasDaFatura: c.comprasDaFatura.map((compra) => ({
        conta: numeroDaContaAPagar(compra.numero),
        pedido: compra.pedido ? numeroDoPedido(compra.pedido.numero) : null,
        credor: livre(compra.credor),
        descricao: livre(compra.descricao),
        categoria: compra.categoria,
        parcela: compra.parcela,
        ...dinheiro("valor", compra.valor),
        ajuste: compra.ajuste,
        aviso: compra.aviso?.texto ?? null,
      })),
    }),
    vencimentoOriginal: c.vencimentoOriginal,
    observacoes: livre(c.observacoes),
    editadaAMao: c.editadaAMao,
    motivoDoCancelamento: livre(c.motivoDoCancelamento),
    criadaPor: c.criadoPor,
    criadaEm: c.criadoEm,
    pagamentos: c.pagamentos.map((p) => ({
      id: p.id,
      ...dinheiro("valor", p.valor, c.moeda),
      ...dinheiro("juros", p.juros),
      ...dinheiro("desconto", p.desconto),
      ...dinheiro("saiDoBanco", p.valorEmReais),
      data: p.data,
      forma: livre(p.forma),
      contaBancaria: p.contaBancaria,
      automatico: p.automatico,
      observacao: livre(p.observacao),
      registradoPor: p.criadoPor,
      registradoEm: p.criadoEm,
      desfeitoEm: p.desfeitoEm,
      desfeitoPor: p.desfeitoPor,
    })),
    // O que Desfazer o ultimo pagamento causa na conta que segue o pedido; null = ela so volta a dever.
    seDesfizer: c.seDesfizer,
    anexos: c.anexos.map((a) => ({ tipo: a.tipo, nome: livre(a.nomeOriginal), enviadoEm: a.enviadoEm })),
    ...(doPedido && { anexosDoPedido: doPedido.map((a) => ({ tipo: a.tipo, nome: livre(a.nomeOriginal) })) }),
  };
}

export async function lerConfiguracaoDoAPagar(_, { pode }) {
  exigirVer(pode);
  const [{ desde }, categorias, bancos, cartoes, padroes, modelos] = await Promise.all([lerConfigDoAPagar(), listarCategorias(), listarContasBancarias(), listarCartoes(), lerPadroesDosSites(), listarModelos()]);
  const nomeEAtiva = ({ nome, ativa }) => ({ nome, ativa });
  const padraoDosSites = {};
  for (const [site, { coluna }] of Object.entries(SITES)) padraoDosSites[site] = await escolhaPorExtenso(padroes[coluna]);
  return {
    desde,
    categorias: categorias.map(nomeEAtiva),
    contasBancarias: bancos.map(nomeEAtiva),
    cartoes: cartoes.map(cartaoParaMostrar),
    padraoDosSites,
    contasFixas: modelos.map((modelo) => ({ id: modelo.id, ...contaFixaParaMostrar(modelo), situacao: SITUACOES_DO_MODELO[modelo.status], contasFuturas: modelo.contasFuturas })),
  };
}

// ---- Escrita ----

export async function criarContaAPagar({ fornecedor, nome, categoria, pedido, cartao, confirmo, ...dados }, { pode, usuario }) {
  exigirNivel(pode, "editar", "criar contas a pagar");
  recusarEscondido(nome, dados.descricao, dados.forma, dados.observacoes);
  if (fornecedor && nome) falhar("Informe o fornecedor cadastrado ou o nome, não os dois.");
  if (pedido) exigir(pode, "tela.compras.pedidos", "ver", "ligar a conta a um pedido de compra");
  const cadastrado = fornecedor ? await fornecedorDaConta(fornecedor, pode) : null;
  const daCategoria = await acharCategoria(categoria, { paraConta: true });
  const pedidoDeCompraId = pedido ? await acharPedido(pedido) : undefined;
  const doPedido = pedidoDeCompraId ? await prisma.pedidoDeCompra.findUnique({ where: { id: pedidoDeCompraId }, select: { numero: true } }) : null;
  const noCartao = await acharCartao(cartao);
  if (noCartao && !noCartao.ativo) falhar(`O cartão ${noCartao.nome} está desativado.`);
  const conta = { ...dados, nome, fornecedorId: cadastrado?.id, categoriaId: daCategoria.id, pedidoDeCompraId, cartaoId: noCartao?.id };
  const { ok, erros } = validarContaManual(conta);
  if (!ok) falhar(Object.values(erros)[0]);
  const resumo = {
    credor: livre(cadastrado?.nome ?? nome),
    pedido: doPedido ? numeroDoPedido(doPedido.numero) : null,
    categoria: daCategoria.nome,
    descricao: livre(dados.descricao),
    forma: livre(dados.forma) || (noCartao ? "Cartão" : null),
    ...(noCartao && { cartao: noCartao.nome }),
    numeroDoDocumento: dados.documento || null,
    observacoes: livre(dados.observacoes),
    ...dinheiro("total", centavos(dados.valor) / 100),
  };
  if (!confirmo) {
    const parcelas = parcelasManuais(conta);
    return previa({
      ...resumo,
      ...(!cadastrado && { aviso: "Nome digitado: a conta não fica ligada a um fornecedor do cadastro." }),
      parcelas: parcelas.map((p) => ({ parcela: `${p.parcela}/${parcelas.length}`, ...dinheiro("valor", p.valor), vencimento: p.vencimento, ...(noCartao && { fatura: faturaDaData(p.vencimento, noCartao).mesDaFatura }) })),
    });
  }
  const { contas } = exigirOk(await criarContasAPagarManuais(conta, usuario));
  return { gravado: true, ...resumo, codigos: contas.map((c) => c.codigo), contas: contas.map(contaParaMostrar) };
}

const DEIXA_DE_ACOMPANHAR = {
  COMPRA: "A conta deixa de acompanhar o valor e o vencimento do pedido de compra.",
  SITE: "A conta deixa de acompanhar o valor e a data da compra no site.",
  MODELO: "A conta deixa de acompanhar as mudanças da conta fixa.",
};
const NOME_NA_EDICAO = { documento: "numeroDoDocumento", categoriaId: "categoria" };
const DIGITADOS = new Set(["descricao", "forma", "observacoes"]);
const EDITAVEIS = ["descricao", "categoriaId", "valor", "vencimento", "forma", "documento", "observacoes"];

/** O que o valor novo faz com a situacao: quita ou reabre a conta. Vazio quando nao muda. */
function efeitoDoValor(atual, mudar, hoje) {
  if (!("valor" in mudar) || atual.status === "NA_FATURA") return {};
  const depois = { ...atual, ...mudar };
  const status = statusPeloPago(depois);
  if ((status === "QUITADA") === (atual.status === "QUITADA")) return {};
  const conta = contaAPagarParaTela({ ...depois, status }, hoje);
  return { situacaoDepois: conta.situacao.texto, efeito: status === "QUITADA" ? "Com esse valor a conta fica paga." : `Com esse valor a conta reabre: volta a faltar ${emDinheiro(conta.falta, { currency: conta.moeda })}.` };
}

export async function editarContaAPagar({ conta, categoria, confirmo, ...dados }, { pode, usuario }) {
  exigirNivel(pode, "editar", "editar contas a pagar");
  recusarEscondido(dados.descricao, dados.forma, dados.observacoes);
  const atual = await acharConta(conta);
  if (categoria === undefined && !EDITAVEIS.some((campo) => dados[campo] !== undefined)) falhar("Nada a mudar: informe descrição, categoria, valor, vencimento, forma, documento ou observações.");
  // A categoria que a conta ja tem continua valendo, mesmo desativada depois.
  const nova = categoria === undefined ? null : await acharCategoria(categoria, { paraConta: chave(categoria) !== chave(atual.categoria?.nome) });
  const pedido = { ...dados, ...(nova && { categoriaId: nova.id }) };
  const { mudar } = exigirOk(mudancasDaEdicaoAPagar(atual, pedido));
  const mudados = EDITAVEIS.filter((campo) => campo in mudar);
  if (!mudados.length) falhar("Nada a mudar: a conta já está assim.");
  const hoje = hojeEmSaoPaulo();
  const antes = contaAPagarParaTela(atual, hoje);
  const depois = contaAPagarParaTela({ ...atual, ...mudar, ...(nova && { categoria: nova }) }, hoje);
  const valorDe = (c, campo) => (campo === "categoriaId" ? c.categoria : DIGITADOS.has(campo) ? livre(c[campo]) : c[campo]);
  const lado = (c) => Object.fromEntries(mudados.map((campo) => [NOME_NA_EDICAO[campo] ?? campo, valorDe(c, campo)]));
  const { efeito, ...situacao } = efeitoDoValor(atual, mudar, hoje);
  const avisos = [
    efeito,
    mudar.editadaAMao && !atual.editadaAMao && DEIXA_DE_ACOMPANHAR[atual.origem],
    "valor" in mudar && atual.valorAConfirmar && "O valor deixa de ser uma estimativa.",
  ].filter(Boolean);
  const resumo = { ...identificacao(antes), antes: lado(antes), depois: lado(depois), ...situacao, ...(avisos.length && { aviso: avisos.join(" ") }) };
  if (!confirmo) return previa(resumo);
  exigirOk(await editar(atual.id, pedido, usuario));
  return { gravado: true, ...resumo };
}

/** O que sai do banco, por extenso: a pessoa confere o numero do comprovante dela, e le que o Rise nao paga. */
function textoDoRegistro({ valor, juros = 0, desconto = 0 }) {
  const partes = [juros > 0 && `mais ${emDinheiro(juros)} de juros`, desconto > 0 && `menos ${emDinheiro(desconto)} de desconto`].filter(Boolean);
  const conta = partes.length ? ` (${emDinheiro(valor)} ${partes.join(" e ")})` : "";
  return `Sai do banco: ${emDinheiro(saiDoBanco({ valor, juros, desconto }))}${conta}. ${SO_REGISTRA}`;
}

/** A conta com o valor que a pessoa confirmou, ou a recusa: a mesma ordem de `pagarConta` no banco. */
function comValorConfirmado(conta, valorConfirmado) {
  if (conta.status === "CANCELADA") return conta;
  if (!conta.valorAConfirmar) return valorConfirmado === undefined ? conta : falhar("O valor desta conta já foi confirmado: não mande valorConfirmado.");
  if (valorConfirmado === undefined) falhar("Confirme o valor da conta: o de agora é uma estimativa. Pergunte à pessoa e mande valorConfirmado.");
  const erro = erroDoValor(valorConfirmado);
  return erro ? falhar(erro) : { ...conta, valor: centavos(valorConfirmado) / 100, valorAConfirmar: false };
}

/** Sem `valor`, o segundo passo paga o que a pessoa viu: o que falta AGORA pode ja ser outro. */
function valorDoSegundoPasso(conta, { valor, valorConfirmado, faltaVista }) {
  if (valor !== undefined) return valor;
  return valorConfirmado === undefined ? faltaVista : (centavos(valorConfirmado) - centavos(conta.valorPago)) / 100;
}

export async function pagarConta({ conta, valor, juros, desconto, valorConfirmado, data, forma, contaBancaria, observacao, faltaVista, confirmo }, { pode, usuario }) {
  exigirPagar(pode);
  recusarEscondido(forma, observacao);
  if (confirmo && faltaVista === undefined) falhar("Mande a faltaVista da prévia (o valor que faltava quando a pessoa confirmou).");
  const atual = await acharConta(conta);
  const hoje = hojeEmSaoPaulo();
  const antes = contaAPagarParaTela(atual, hoje);
  const banco = await acharContaBancaria(contaBancaria);
  const montar = (abate) => ({ valor: abate, juros: juros ?? 0, desconto: desconto ?? 0, data: data ?? hoje, forma, contaBancariaId: banco?.id, observacao });
  const resumir = (pagamento) => ({
    ...identificacao(antes),
    ...(valorConfirmado !== undefined && dinheiro("valorConfirmado", valorConfirmado)),
    ...dinheiro("valor", pagamento.valor),
    ...dinheiro("juros", pagamento.juros),
    ...dinheiro("desconto", pagamento.desconto),
    ...dinheiro("saiDoBanco", saiDoBanco(pagamento)),
    registro: textoDoRegistro(pagamento),
    data: pagamento.data,
    forma: livre(forma || antes.forma),
    contaBancaria: banco?.nome ?? "não informada",
    observacao: livre(observacao),
  });

  if (!confirmo) {
    const efetiva = comValorConfirmado(atual, valorConfirmado);
    if (valor === undefined && atual.status === "QUITADA") falhar("A conta já está paga.");
    const pagamento = montar(valor ?? faltaAPagar(efetiva));
    const erro = await erroDosDados(pagamento);
    if (erro) falhar(erro);
    exigirOk(validarPagamento(pagamento, efetiva, hoje));
    const [{ alertaDoPedido }] = await comAlertaDoPedido([antes]);
    return previa({ ...resumir(pagamento), ...(alertaDoPedido && { alerta: alertaDoPedido }), faltaVista: antes.falta, faltaDepois: (centavos(faltaAPagar(efetiva)) - centavos(pagamento.valor)) / 100 });
  }
  const pagamento = montar(valorDoSegundoPasso(atual, { valor, valorConfirmado, faltaVista }));
  const resultado = await pagar(atual.id, { ...pagamento, valorConfirmado, faltaVista }, usuario, { hoje });
  if (!resultado.ok) falhar(resultado.mudou ? resultado.erro + MUDOU : resultado.erro);
  return { gravado: true, ...resumir(pagamento), ...dinheiro("falta", resultado.conta.falta), situacao: resultado.conta.situacao.texto };
}

/** As contas do pedido, sem repetir ("12" e "CP-0012" sao a mesma); a que nao existe vem com o erro. */
async function acharContas(referencias) {
  const achadas = new Map();
  for (const referencia of referencias) {
    try {
      const conta = await acharConta(referencia);
      achadas.set(conta.id, { codigo: numeroDaContaAPagar(conta.numero), conta });
    } catch (erro) {
      if (erro?.name !== "ErroDeFerramenta") throw erro;
      achadas.set(referencia, { codigo: nomeDaReferencia(referencia), erro: erro.message });
    }
  }
  return [...achadas.values()];
}

const somar = (itens) => itens.reduce((soma, { valor }) => soma + centavos(valor), 0) / 100;
const juntarErros = (itens) => itens.map(({ conta, erro }) => `${conta}: ${erro}`).join(" ");

export async function pagarContas({ contas, data, forma, contaBancaria, observacao, faltasVistas, confirmo }, { pode, usuario }) {
  exigirPagar(pode);
  recusarEscondido(forma, observacao);
  if (confirmo && !faltasVistas?.length) falhar("Mande as faltasVistas da prévia (o que faltava em cada conta quando a pessoa confirmou).");
  const banco = await acharContaBancaria(contaBancaria);
  const hoje = hojeEmSaoPaulo();
  const comum = { data: data ?? hoje, forma, contaBancariaId: banco?.id, observacao };
  const erroComum = await erroDosDados(comum);
  if (erroComum) falhar(erroComum);
  const achadas = await acharContas(contas);
  const motivo = (item) => item.erro ?? porQueNaoEntraNoLote(item.conta) ?? validarPagamento({ valor: faltaAPagar(item.conta), data: comum.data }, item.conta, hoje).erro;
  const resumo = { data: comum.data, forma: livre(forma) || "a de cada conta", contaBancaria: banco?.nome ?? "não informada", observacao: livre(observacao) };

  if (!confirmo) {
    const podem = achadas.filter((item) => !motivo(item)).map((item) => contaAPagarParaTela(item.conta, hoje));
    const naoPodem = achadas.filter(motivo).map((item) => ({ conta: item.codigo, erro: motivo(item) }));
    if (!podem.length) falhar(juntarErros(naoPodem));
    const total = somar(podem.map((c) => ({ valor: c.falta })));
    const alertas = juntarAlertas(await comAlertaDoPedido(podem)).map(({ texto, contas: quais }) => ({ alerta: texto, contas: quais }));
    return previa({
      ...resumo,
      contas: podem.map((c) => ({ ...identificacao(c), ...dinheiro("falta", c.falta) })),
      ...(alertas.length && { alertas }),
      naoPodem,
      ...dinheiro("total", total),
      registro: textoDoRegistro({ valor: total }),
      faltasVistas: podem.map((c) => ({ conta: c.codigo, valor: c.falta })),
    });
  }

  const vistas = new Map(faltasVistas.map(({ conta, valor }) => [nomeDaReferencia(conta).toUpperCase(), valor]));
  const vistasPorId = {};
  const recusadas = [];
  for (const item of achadas) {
    const visto = vistas.get(item.codigo.toUpperCase()) ?? vistas.get(String(item.conta?.id).toUpperCase());
    if (item.conta && visto !== undefined) vistasPorId[item.conta.id] = visto;
    // Sem o valor visto a conta nao entra, mesmo que agora possa: a pessoa nao a viu na previa.
    else recusadas.push({ conta: item.codigo, erro: motivo(item) ?? "Sem faltaVista desta conta: peça a prévia de novo." });
  }
  const ids = Object.keys(vistasPorId);
  const lote = ids.length ? await pagarLote(ids, { ...comum, faltasVistas: vistasPorId }, usuario, { hoje }) : { pagas: [], recusadas: [], total: 0 };
  if (!lote.recusadas) falhar(lote.erro);
  const porId = new Map(achadas.filter((item) => item.conta).map((item) => [item.conta.id, item]));
  for (const { id, erro, mudou } of lote.recusadas) recusadas.push({ conta: porId.get(id).codigo, erro: mudou ? erro + MUDOU : erro });
  if (!lote.pagas.length) falhar(juntarErros(recusadas));
  return {
    gravado: true,
    ...resumo,
    pagas: lote.pagas.map(({ id, valor }) => ({ conta: porId.get(id).codigo, ...dinheiro("valor", valor) })),
    recusadas,
    ...dinheiro("total", lote.total),
    registro: textoDoRegistro({ valor: lote.total }),
    // Para o registro de atividades: todas as contas do lote e os pedidos delas.
    codigos: [...porId.values()].map((item) => item.codigo),
    pedidos: [...porId.values()].map((item) => item.conta.pedidoDeCompra).filter(Boolean).map((pedido) => numeroDoPedido(pedido.numero)),
  };
}

export async function desfazerPagamento({ pagamento, confirmo }, { pode, usuario }) {
  exigirPagar(pode);
  const achado = await prisma.pagamentoDeContaAPagar.findUnique({ where: { id: pagamento }, include: { contaBancaria: { select: { nome: true } } } });
  if (!achado) falhar("Pagamento não encontrado. Veja os ids com lerContaAPagar.");
  const conta = await ler(achado.contaId);
  const erro = erroDoDesfazerAPagar(conta, achado);
  if (erro) falhar(erro);
  const valor = Number(achado.valor);
  const resumo = {
    ...identificacao(conta),
    ...dinheiro("valor", valor, conta.moeda),
    ...dinheiro("saiDoBanco", Number(achado.valorEmReais)),
    data: diaDe(achado.data),
    contaBancaria: achado.contaBancaria?.nome ?? null,
    registradoPor: achado.criadoPor,
    registradoEm: achado.criadoEm,
  };
  if (!confirmo) return previa({ ...resumo, efeito: efeitoDoDesfazer(conta, valor) });
  const { conta: depois } = exigirOk(await desfazer(achado.id, usuario));
  return { gravado: true, ...resumo, ...dinheiro("falta", depois.falta, depois.moeda), situacao: depois.situacao.texto };
}

const resumoDaConta = (c) => ({ ...identificacao(c), descricao: livre(c.descricao), ...dinheiro("valor", c.valor, c.moeda), vencimento: c.vencimento });

export async function cancelarContaAPagar({ conta, motivo, confirmo }, { pode, usuario }) {
  exigirNivel(pode, "excluir", "cancelar contas a pagar");
  recusarEscondido(motivo);
  const atual = await acharConta(conta);
  const erro = erroDoCancelamentoAPagar({ ...atual, compras: atual._count.contasDaFatura }, atual.pagamentos.length, motivo);
  if (erro) falhar(erro);
  const resumo = { ...resumoDaConta(contaAPagarParaTela(atual, hojeEmSaoPaulo())), motivo: livre(motivo) };
  if (!confirmo) return previa(resumo);
  const { conta: depois } = exigirOk(await cancelar(atual.id, motivo, usuario));
  return { gravado: true, ...resumo, situacao: depois.situacao.texto };
}

/** O que a reabertura faz nas outras contas do pedido. A criada na previa ainda nao tem codigo. */
const outraConta = ({ codigo, parcela, valor, vencimento, situacao, aviso, oQue }) => ({
  conta: codigo ?? "nova",
  parcela,
  oQueAcontece: oQue,
  ...dinheiro("valor", valor),
  vencimento,
  situacao,
  aviso,
});

export async function reabrirContaAPagar({ conta, confirmo }, { pode, usuario }) {
  exigirNivel(pode, "excluir", "reabrir contas a pagar");
  const atual = await acharConta(conta);
  const antes = contaAPagarParaTela(atual, hojeEmSaoPaulo());
  const { conta: depois, outras } = exigirOk(await reabrir(atual.id, usuario, { simular: !confirmo }));
  const mudou = depois.valor !== antes.valor || depois.vencimento !== antes.vencimento;
  const avisos = [
    mudou && `A conta volta como o pedido de compra está agora: era ${emDinheiro(antes.valor, { currency: antes.moeda })} com vencimento em ${antes.vencimento}.`,
    depois.aviso && `Ela volta com o aviso: ${depois.aviso.texto}`,
    outras.length > 0 && "Reabrir também mexe em outras contas do mesmo pedido: veja outrasContas e conte à pessoa.",
  ].filter(Boolean);
  const resumo = {
    ...resumoDaConta({ ...depois, pedido: antes.pedido }),
    motivoDoCancelamento: livre(antes.motivoDoCancelamento),
    ...(avisos.length && { aviso: avisos.join(" ") }),
    ...(outras.length && { outrasContas: outras.map(outraConta) }),
  };
  return confirmo ? { gravado: true, ...resumo, situacao: depois.situacao.texto } : previa({ ...resumo, situacaoDepois: depois.situacao.texto });
}

/** As mudancas de categoria ja conferidas: `{ pedido: { id?, nome?, ativa? }, antes, depois }`, na ordem em que vieram. */
async function conferirCategorias(mudancas) {
  if (!mudancas?.length) return [];
  const todas = await listarCategorias();
  const mexidas = new Set();
  const nomes = new Set();
  const conferidas = [];
  for (const { categoria, nome, ativa } of mudancas) {
    const atual = categoria ? (todas.find((outra) => chave(outra.nome) === chave(categoria)) ?? naoAchou("Categoria", categoria, todas)) : null;
    const pedido = { id: atual?.id, nome, ativa };
    const { dados } = exigirOk(await conferirCategoria(pedido));
    // Duas vezes a mesma categoria ou o mesmo nome no mesmo pedido so falharia no meio da gravacao.
    if (atual && mexidas.has(atual.id)) falhar(`A categoria ${atual.nome} aparece duas vezes.`);
    if (dados.nome && nomes.has(chave(dados.nome))) falhar("Já existe uma categoria com este nome.");
    if (atual) mexidas.add(atual.id);
    if (dados.nome) nomes.add(chave(dados.nome));
    const antes = atual ? { nome: atual.nome, ativa: atual.ativa } : null;
    const depois = { nome: dados.nome ?? antes?.nome, ativa: dados.ativa ?? antes?.ativa ?? true };
    if (antes && antes.nome === depois.nome && antes.ativa === depois.ativa) continue;
    conferidas.push({ pedido, antes, depois });
  }
  return conferidas;
}

/** Os cartoes ja conferidos, no molde das categorias. */
async function conferirCartoes(mudancas) {
  const conferidos = [];
  const vistos = new Set();
  for (const { cartao, ...dados } of mudancas ?? []) {
    const atual = await acharCartao(cartao);
    const pedido = { id: atual?.id, ...dados };
    const { dados: depois } = exigirOk(await conferirCartao(pedido));
    // Duas vezes o mesmo cartao ou o mesmo nome no mesmo pedido so falharia no meio da gravacao.
    if (vistos.has(atual?.id) || vistos.has(chave(depois.nome))) falhar(`O cartão ${depois.nome} aparece duas vezes.`);
    vistos.add(atual?.id ?? chave(depois.nome)).add(chave(depois.nome));
    const antes = atual ? cartaoParaMostrar(atual) : null;
    if (JSON.stringify(antes) !== JSON.stringify(cartaoParaMostrar(depois))) conferidos.push({ pedido, antes, depois: cartaoParaMostrar(depois) });
  }
  return conferidos;
}

/** O padrao de cada site que mudou: `{ site, coluna, nome, padrao, antes, depois }`. */
async function conferirSites(pedidos) {
  const gravados = await lerPadroesDosSites();
  const conferidos = [];
  for (const [site, { coluna, nome }] of Object.entries(SITES)) {
    if (pedidos[coluna] === undefined) continue;
    const { padrao } = exigirOk(await conferirPadraoDoSite(site, pedidos[coluna] && (await escolhaDoSite(pedidos[coluna]))));
    const [antes, depois] = [await escolhaPorExtenso(gravados[coluna]), await escolhaPorExtenso(padrao)];
    if (JSON.stringify(antes) !== JSON.stringify(depois)) conferidos.push({ site, coluna, nome, padrao, antes, depois });
  }
  return conferidos;
}

/*
 * O corte e cada categoria sao gravacoes separadas, ja conferidas: so uma corrida para no meio, e entao a recusa diz o que
 * entrou, senao o assistente diria que nada foi salvo.
 */
async function gravarConfiguracao(corte, categorias, cartoes, sites) {
  const salvos = [];
  try {
    if (corte) {
      exigirOk(await salvarConfigDoAPagar(corte));
      salvos.push("a data de corte");
    }
    for (const { pedido, depois } of categorias) {
      exigirOk(await salvarCategoria(pedido));
      salvos.push(`a categoria ${depois.nome}`);
    }
    for (const { pedido, depois } of cartoes) {
      exigirOk(await salvarCartao(pedido));
      salvos.push(`o cartão ${depois.nome}`);
    }
    for (const { site, nome, padrao } of sites) {
      exigirOk(await salvarPadraoDoSite(site, padrao));
      salvos.push(`o padrão do ${nome}`);
    }
  } catch (erro) {
    if (!salvos.length) throw erro;
    if (erro?.name !== "ErroDeFerramenta") console.error("[mcp] configurarContasAPagar parou no meio:", erro);
    const motivo = erro?.name === "ErroDeFerramenta" ? erro.message : "Falha ao gravar.";
    falhar(`${motivo} Já ficou salvo: ${salvos.join(", ")}. O resto não foi gravado: confira com lerConfiguracaoDoAPagar.`);
  }
}

export async function configurarContasAPagar({ desde, categorias, cartoes, confirmo, ...sites }, { pode }) {
  exigirNivel(pode, "editar", "configurar as contas a pagar");
  const config = await lerConfigDoAPagar();
  const dia = diaDe(desde);
  if (desde && !dia) falhar("Informe uma data válida.");
  const corte = desde !== undefined && dia !== config.desde ? { desde: dia } : null;
  const conferidas = await conferirCategorias(categorias);
  const dosCartoes = await conferirCartoes(cartoes);
  const dosSites = await conferirSites(sites);
  if (!corte && !conferidas.length && !dosCartoes.length && !dosSites.length) falhar("Nada a mudar: informe a data de corte, uma categoria, um cartão ou o padrão de um site.");
  const lado = (qual) => ({
    ...(corte && { desde: qual === "antes" ? config.desde : dia }),
    ...(conferidas.length && { categorias: conferidas.map((c) => c[qual]) }),
    ...(dosCartoes.length && { cartoes: dosCartoes.map((c) => c[qual]) }),
    ...Object.fromEntries(dosSites.map((site) => [site.coluna, site[qual]])),
  });
  const avisos = [
    corte && `${dia ? `O pedido de compra enviado a partir de ${dia} passa a gerar conta sozinho. As compras do AliExpress e do Mercado Livre desde essa data e as contas fixas viram conta agora.` : "Nenhuma conta nasce mais sozinha: nem de pedido, nem de site, nem de conta fixa."} As contas que já existem não são apagadas.`,
    dosCartoes.some(({ antes }) => antes) && "Os dias novos do cartão valem para as próximas faturas: a que já existe fica com a data dela.",
    dosSites.length > 0 && "O padrão do site vale para as compras novas e as que esperavam por ele; as que já têm forma não mudam.",
  ].filter(Boolean);
  const resumo = {
    antes: lado("antes"),
    depois: lado("depois"),
    ...(avisos.length && { aviso: avisos.join(" ") }),
  };
  if (!confirmo) return previa(resumo);
  await gravarConfiguracao(corte, conferidas, dosCartoes, dosSites);
  return { gravado: true, ...resumo };
}

// ---- As ferramentas ----

const DIA_DO_PAGAMENTO = TEXTO(10).optional().describe("Quando o dinheiro saiu, AAAA-MM-DD; padrão hoje");
const DE_ONDE_SAIU = TEXTO(100).optional().describe("De onde saiu, pelo nome: Banrisul, Nubank, Caixa...");

export async function impostoDoMes({ mes, aliquotaPercentual }, { pode }) {
  exigirVer(pode);
  const { ok: _ok, vendas, totalDosRetornos, base, imposto, aliquota, retornos, ...resto } = exigirOk(await calcularImpostoDoMes({ mes, ...(aliquotaPercentual && { aliquota: aliquotaPercentual / 100 }) }));
  return {
    ...resto,
    aliquotaPercentual: Math.round(aliquota * 10000) / 100,
    ...dinheiro("notasDeVenda", vendas),
    ...dinheiro("notasDeRetorno", totalDosRetornos),
    ...dinheiro("base", base),
    ...dinheiro("imposto", imposto),
    retornos: retornos.map(({ pedidoId: _id, valor, ...nota }) => ({ ...nota, ...dinheiro("valor", valor) })),
  };
}

export const FERRAMENTAS_DO_A_PAGAR_LEITURA = [
  {
    nome: "impostoDoMes",
    descricao: "O imposto do Simples de um mês, como a janela Imposto do mês de Contas a pagar: notas de venda autorizadas emitidas no mês, menos as notas de retorno emitidas no mês, vezes a alíquota (padrão 6%). Conta só as vendas que estão no Rise; peloTotalDaVenda = em quantas notas valeu o total da venda, por falta do valor da nota. contaJaCriada = a conta a pagar desse mês, se já existe; para criar, criarContaAPagar com a descricao e o vencimento daqui e a categoria Impostos.",
    esquema: z.object({
      mes: TEXTO(7).regex(/^\d{4}-\d{2}$/).describe("AAAA-MM"),
      aliquotaPercentual: z.number().positive().max(99).optional().describe("Ex.: 6 para 6%"),
    }),
    anotacoes: LEITURA,
    executar: impostoDoMes,
  },
  {
    nome: "resumoDasContasAPagar",
    descricao: "Os cinco números de Financeiro > Contas a pagar: atrasadas, vence hoje, próximos 7 dias, a pagar no total e pago no mês, em valor e quantidade. pedemAtencao = quantas contas em aberto têm aviso, mais as já pagas em que o pedido mudou, foi cancelado ou perdeu a parcela depois do pagamento (essa diferença não está em nenhum total); liste-as com listarContasAPagar, situacao pedemAtencao.",
    esquema: z.object({}),
    anotacoes: LEITURA,
    executar: resumoDasContasAPagar,
  },
  {
    nome: "listarContasAPagar",
    descricao: "As contas a pagar, com o total. Sem filtro: as em aberto de todas as origens, por vencimento. Com pedido: todas as contas dele. valorAConfirmar = o valor ainda é uma estimativa. Conta no cartão traz cartao e mesDaFatura (situacao naFatura = as que estão dentro de uma fatura; a fatura é uma conta à parte).",
    esquema: z.object({
      origem: z.enum(Object.keys(ORIGENS_DA_LISTA)).optional().describe("Padrão todas; fornecedores = as que nasceram de pedido de compra"),
      situacao: z.enum(Object.keys(SITUACOES_DA_LISTA)).optional().describe("Padrão abertas; hoje = vence hoje; seteDias = de amanhã a 7 dias; pedemAtencao = as em aberto com aviso e as pagas cujo pedido mudou, foi cancelado ou perdeu a parcela"),
      categoria: TEXTO(100).optional().describe("Categoria de despesa, pelo nome"),
      fornecedor: TEXTO(160).optional().describe("Credor do cadastro (nome ou CNPJ); para nome digitado à mão use busca"),
      pedido: TEXTO(40).optional().describe("Pedido de compra: PC-0073 ou 73"),
      busca: TEXTO(120).optional().describe("Credor, descrição, número do boleto, CP-0012 ou PC-0073"),
      de: TEXTO(10).optional().describe("Vencimento desde, AAAA-MM-DD"),
      ate: TEXTO(10).optional().describe("Vencimento até, AAAA-MM-DD"),
      ordenar: z.enum(ORDENS).optional(),
      direcao: z.enum(["asc", "desc"]).optional(),
      pagina: z.number().int().min(1).optional(),
      limite: z.number().int().min(1).max(100).optional().describe("Padrão 25"),
    }),
    anotacoes: LEITURA,
    executar: listarContasAPagar,
  },
  {
    nome: "lerContaAPagar",
    descricao: "Uma conta a pagar inteira: dados, pagamentos (com o id, para desfazerPagamento), o que desfazer causa quando ela segue um pedido de compra (seDesfizer) e a lista dos anexos (só tipo, nome e data). A compra que está numa fatura de cartão traz fatura (o código dela), e a fatura traz comprasDaFatura.",
    esquema: z.object({ conta: CONTA }),
    anotacoes: LEITURA,
    executar: lerContaAPagar,
  },
  {
    nome: "lerConfiguracaoDoAPagar",
    descricao: "A configuração de Contas a pagar: desde quando o pedido de compra enviado gera conta sozinho (vazio = desligado), as categorias de despesa e as contas bancárias (nome e se está ativa), os cartões de crédito com os dias, como as compras do AliExpress e do Mercado Livre são pagas (padraoDosSites) e as contas fixas de todo mês.",
    esquema: z.object({}),
    anotacoes: LEITURA,
    executar: lerConfiguracaoDoAPagar,
  },
];

export const FERRAMENTAS_DO_A_PAGAR_ESCRITA = [
  {
    nome: "criarContaAPagar",
    descricao: "Cria uma conta a pagar digitada à mão (aluguel, contador, conserto), em parcelas mensais com os centavos na última. Pedido de compra enviado não precisa quando a data de corte está preenchida (lerConfiguracaoDoAPagar): a conta nasce sozinha. Dois passos: sem confirmo devolve as parcelas; com confirmo: true cria.",
    esquema: z.object({
      fornecedor: TEXTO(160).optional().describe("Fornecedor do cadastro (nome ou CNPJ)"),
      nome: TEXTO(200).optional().describe("Nome de quem recebe, quando não há cadastro"),
      categoria: TEXTO(100).min(1).describe("Categoria de despesa, pelo nome (veja em lerConfiguracaoDoAPagar)"),
      descricao: TEXTO(300).optional(),
      valor: z.number().describe("Valor total, em reais"),
      primeiroVencimento: TEXTO(10).describe("AAAA-MM-DD"),
      parcelas: z.number().int().optional().describe("Padrão 1"),
      forma: TEXTO(100).optional().describe("Ex.: Boleto, Pix"),
      documento: TEXTO(200).optional().describe("Número do boleto ou do documento"),
      observacoes: TEXTO(3000).optional(),
      cartao: CARTAO.optional().describe("Paga no cartão, pelo nome: cada parcela entra na fatura do mês dela"),
      pedido: TEXTO(40).optional().describe("Pedido de compra a que a conta se refere: PC-0073 (o valor não passa a seguir o pedido)"),
      confirmo: CONFIRMO,
    }),
    anotacoes: ESCRITA,
    executar: criarContaAPagar,
  },
  {
    nome: "editarContaAPagar",
    descricao: "Muda descrição, categoria, valor, vencimento, forma, número do documento ou observações de uma conta (texto vazio limpa). Conta de pedido com valor ou vencimento mudado deixa de seguir o pedido. Dois passos: sem confirmo devolve antes e depois; com confirmo: true grava.",
    esquema: z.object({
      conta: CONTA,
      descricao: TEXTO(300).optional(),
      categoria: TEXTO(100).min(1).optional().describe("Pelo nome"),
      valor: z.number().optional(),
      vencimento: TEXTO(10).optional().describe("AAAA-MM-DD"),
      forma: TEXTO(100).optional().describe("Em conta de pedido, muda no pedido de compra"),
      documento: TEXTO(200).optional(),
      observacoes: TEXTO(3000).optional(),
      confirmo: CONFIRMO,
    }),
    anotacoes: ESCRITA,
    executar: editarContaAPagar,
  },
  {
    nome: "pagarConta",
    descricao: "Anota que uma conta FOI PAGA, inteira ou em parte. O Rise só registra: esta ferramenta nunca paga boleto, faz Pix nem transfere dinheiro. Dois passos: sem confirmo devolve a prévia, com o que sai do banco e a faltaVista (se vier alerta, mostre-o à pessoa antes de confirmar); com confirmo: true e a mesma faltaVista grava. Só quando a pessoa pedir.",
    esquema: z.object({
      conta: CONTA,
      valor: z.number().optional().describe("O que abate da conta, sem juros nem desconto; padrão: tudo o que falta"),
      juros: z.number().optional().describe("Juros e multa pagos a mais, em reais"),
      desconto: z.number().optional().describe("Desconto ganho, em reais"),
      valorConfirmado: z.number().optional().describe("Obrigatório quando a conta tem valorAConfirmar: o valor certo da conta, dito pela pessoa"),
      data: DIA_DO_PAGAMENTO,
      forma: TEXTO(100).optional().describe("Padrão: a da conta"),
      contaBancaria: DE_ONDE_SAIU,
      observacao: TEXTO(1000).optional(),
      faltaVista: z.number().optional().describe("Obrigatória no segundo passo: a faltaVista que a prévia devolveu"),
      confirmo: CONFIRMO,
    }),
    anotacoes: ESCRITA,
    executar: pagarConta,
  },
  {
    nome: "pagarContas",
    descricao: "Anota de uma vez o pagamento do que falta de várias contas, com a mesma data, forma e conta bancária. O Rise só registra: nunca paga nem transfere dinheiro. Dois passos: sem confirmo lista cada conta, o total e as que não podem (se vierem alertas, mostre-os à pessoa antes de confirmar); com confirmo: true e as faltasVistas da prévia grava. Só quando a pessoa pedir.",
    esquema: z.object({
      contas: z.array(CONTA).min(1).max(MAXIMO_DO_LOTE),
      data: DIA_DO_PAGAMENTO,
      forma: TEXTO(100).optional().describe("Padrão: a de cada conta"),
      contaBancaria: DE_ONDE_SAIU,
      observacao: TEXTO(1000).optional(),
      faltasVistas: z.array(z.object({ conta: CONTA, valor: z.number() })).max(MAXIMO_DO_LOTE).optional().describe("Obrigatória no segundo passo: as faltasVistas que a prévia devolveu"),
      confirmo: CONFIRMO,
    }),
    anotacoes: ESCRITA,
    executar: pagarContas,
  },
  {
    nome: "desfazerPagamento",
    descricao: "Desfaz o registro de um pagamento lançado à mão (ele continua no histórico, sem somar; nenhum dinheiro volta). O id vem de lerContaAPagar. Dois passos: sem confirmo mostra valor, data e o que acontece com a conta; com confirmo: true desfaz. Só quando a pessoa pedir.",
    esquema: z.object({ pagamento: TEXTO(40).min(1).describe("O id do pagamento"), confirmo: CONFIRMO }),
    anotacoes: ESCRITA,
    executar: desfazerPagamento,
  },
  {
    nome: "cancelarContaAPagar",
    descricao: "Cancela uma conta sem pagamento, com o motivo; a de pedido de compra não renasce sozinha (reabrirContaAPagar a traz de volta). Dois passos: sem confirmo devolve a prévia; com confirmo: true cancela. Só quando a pessoa pedir.",
    esquema: z.object({ conta: CONTA, motivo: TEXTO(1000).optional().describe("Obrigatório"), confirmo: CONFIRMO }),
    anotacoes: ESCRITA,
    executar: cancelarContaAPagar,
  },
  {
    nome: "reabrirContaAPagar",
    descricao: "Traz de volta uma conta cancelada à mão; a de pedido de compra volta com o valor e o vencimento que o pedido tem agora. Dois passos: sem confirmo mostra como ela fica; com confirmo: true reabre. Só quando a pessoa pedir.",
    esquema: z.object({ conta: CONTA, confirmo: CONFIRMO }),
    anotacoes: ESCRITA,
    executar: reabrirContaAPagar,
  },
  {
    nome: "configurarContasAPagar",
    descricao: "Muda a configuração de Contas a pagar: desde quando o pedido de compra enviado gera conta sozinho, as categorias de despesa e os cartões de crédito (criar, renomear, ativar ou desativar) e como as compras de cada site são pagas. O Rise só registra: nenhum dinheiro é pago nem transferido daqui. Só o que for informado muda. Dois passos: sem confirmo devolve antes e depois; com confirmo: true grava.",
    esquema: z.object({
      desde: TEXTO(10).nullable().optional().describe("AAAA-MM-DD; null desliga as contas automáticas novas"),
      categorias: z
        .array(
          z.object({
            categoria: TEXTO(100).optional().describe("O nome atual da categoria a mudar; vazio = criar uma"),
            nome: TEXTO(200).optional().describe("O nome novo"),
            ativa: z.boolean().optional(),
          }),
        )
        .max(20)
        .optional(),
      cartoes: z
        .array(
          z.object({
            cartao: TEXTO(100).optional().describe("O nome atual do cartão a mudar; vazio = criar um"),
            nome: TEXTO(100).optional().describe("O nome (novo). Nunca o número do cartão"),
            diaDoFechamento: z.number().int().optional().describe("1 a 31"),
            diaDoVencimento: z.number().int().optional().describe("1 a 31"),
            ativo: z.boolean().optional(),
          }),
        )
        .max(10)
        .optional(),
      padraoAliExpress: PADRAO_DO_SITE.nullable().optional().describe("Como as compras do AliExpress são pagas; null = sem padrão. Cartão novo: cadastre antes, em outra chamada"),
      padraoMercadoLivre: PADRAO_DO_SITE.nullable().optional().describe("Como as compras do Mercado Livre são pagas; null = sem padrão"),
      confirmo: CONFIRMO,
    }),
    anotacoes: ESCRITA,
    executar: configurarContasAPagar,
  },
];
