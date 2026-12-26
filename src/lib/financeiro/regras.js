import { emDinheiro } from "../dinheiro.js";
import { dataISO, diasEntre } from "../propostas/regras.js";

/**
 * Regras das contas a receber (spec 2026-12-25-contas-a-receber-design.md, secoes 4, 7 e 8). So contas, sem banco: a
 * tela importa daqui no navegador, e o servidor, o MCP e o Telegram leem as MESMAS contas.
 *
 * Entradas do Prisma entram como vem: dinheiro em Decimal e coluna DATE como Date a 00:00 UTC. O dia de uma coluna DATE
 * e o dia UTC dela, nunca convertido para Sao Paulo (voltaria um dia). `hoje` e sempre "AAAA-MM-DD" de Sao Paulo, de
 * quem chama (`hojeEmSaoPaulo`).
 */

/** Dinheiro em centavos inteiros: somar ponto flutuante perde o centavo, e aqui ele decide se a conta esta quitada. */
export const centavos = (valor) => Math.round(Number(valor ?? 0) * 100);

/** "AAAA-MM-DD" de um texto ou Date; nulo quando nao e uma data de verdade ("2027-02-30" nao e). */
export function diaDe(data) {
  const texto = data instanceof Date ? (Number.isNaN(data.getTime()) ? "" : data.toISOString().slice(0, 10)) : String(data ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(texto)) return null;
  const lida = new Date(`${texto}T00:00:00Z`);
  return !Number.isNaN(lida.getTime()) && lida.toISOString().slice(0, 10) === texto ? texto : null;
}

/** Id semeado na migration: a baixa automatica acha a conta bancaria por ele, e nao pelo nome, que o dono pode trocar na tela. */
export const CONTA_DO_MERCADO_PAGO = "mercado-pago";
/** Onde cai o Pix da Loja Integrada, antes de o dinheiro ir para o banco (escolha do dono, 25/12/2026). */
export const CONTA_DO_PAGALI = "pagali";
const DONO_DAS_BAIXAS = { [CONTA_DO_MERCADO_PAGO]: "Mercado Pago", [CONTA_DO_PAGALI]: "Pagali" };

/** Por que a conta bancaria nao pode ser desativada; null = pode. */
export const porQueNaoDesativa = (id) => (DONO_DAS_BAIXAS[id] ? `Esta conta recebe as baixas automáticas do ${DONO_DAS_BAIXAS[id]} e não pode ser desativada.` : null);

export const numeroDaConta = (numero, tipo = "RECEBER") => `${tipo === "PAGAR" ? "CP" : "CR"}-${String(numero).padStart(4, "0")}`;

/** O numero escrito por uma pessoa ("CR-0012", "cr 12", "12"); null quando nao e um numero de conta (um id, por exemplo). */
export function numeroDigitado(texto) {
  const [, numero] = /^(?:cr)?[\s-]*(\d{1,9})$/i.exec(String(texto ?? "").trim()) ?? [];
  return Number(numero) || null;
}

// Conta fechada (recebida ou cancelada) nao cobra nada, mesmo com menos recebido que o valor: a da venda cancelada depois de uma
// parte recebida mandaria cobrar um cliente a quem a loja deve.
const faltaEmCentavos = (conta) => (["QUITADA", "CANCELADA"].includes(conta.status) ? 0 : Math.max(0, centavos(conta.valor) - centavos(conta.valorBaixado)));

export const falta = (conta) => faltaEmCentavos(conta) / 100;

// Os avisos (`doPedido.js`) de que a venda, ou a parcela, acabou com dinheiro ja recebido.
const AVISOS_QUE_ENCERRAM = new Set(["vendaCancelada", "devolvidaML", "estornado", "parcelaSobrou"]);

/** A venda desta conta acabou: o que entrou fica anotado, e nao ha mais nada a receber dela. */
export const contaEncerrada = (conta) => AVISOS_QUE_ENCERRAM.has(conta.aviso?.tipo);

/** So este pede uma acao com dinheiro: a loja deve ao cliente. No Mercado Livre quem devolve e ele (`devolvidaML`). */
export const avisoGrave = (aviso) => aviso?.tipo === "vendaCancelada";

/**
 * O status da conta pelo que ja entrou nela: a baixa, o Desfazer, a edicao e a releitura da venda decidem por aqui. A encerrada
 * fica recebida enquanto houver dinheiro nela e cancelada quando o ultimo recebimento se desfaz; nunca volta a ser cobrada.
 */
export function statusPeloRecebido({ valor, valorBaixado, aviso = null }) {
  const recebido = centavos(valorBaixado);
  if (contaEncerrada({ aviso })) return recebido > 0 ? "QUITADA" : "CANCELADA";
  if (recebido >= centavos(valor)) return "QUITADA";
  return recebido > 0 ? "PARCIAL" : "ABERTA";
}

// So quem a loja cobra fica "Atrasada": ML e Loja Integrada vencidas esperam o intermediario, e um vermelho ali faria o
// dono parar de confiar na tela (o dinheiro pode ja ter entrado e a leitura ainda nao).
const ESPERA_DO_GRUPO = {
  MERCADO_LIVRE: ["AGUARDANDO_LIBERACAO", "Aguardando liberação"],
  LOJA_INTEGRADA: ["AGUARDANDO_REPASSE", "Aguardando repasse"],
};

/**
 * `dias` = hoje menos o vencimento: positivo e atraso, zero e hoje, negativo e o que falta para vencer.
 * `tom` e a cor do ponto: vermelho, ambar, cinza, azul ou verde.
 */
export function situacaoDaConta(conta, hoje) {
  const dias = diasEntre(diaDe(conta.vencimento), hoje);
  const como = (chave, texto, tom) => ({ chave, texto, tom, dias });

  if (conta.status === "CANCELADA") return como("CANCELADA", "Cancelada", "cinza");
  if (conta.status === "QUITADA") return como("RECEBIDA", "Recebida", "verde");

  const parcial = conta.status === "PARCIAL";
  if (dias > 0) {
    const espera = ESPERA_DO_GRUPO[conta.grupo];
    if (espera) return como(...espera, "ambar");
    return como("ATRASADA", parcial ? "Atrasada (parcial)" : "Atrasada", "vermelho");
  }
  if (parcial) return como("PARCIAL", "Parcial", "azul");
  if (dias === 0) return como("VENCE_HOJE", "Vence hoje", "ambar");
  return como("A_VENCER", "A vencer", "cinza");
}

/** O mesmo dia `meses` depois; mes curto fica no ultimo dia (31/01 + 1 = 28/02, e o seguinte volta ao 31). */
function mesesDepois(dia, meses) {
  const [ano, mes, doMes] = dia.split("-").map(Number);
  const ultimo = new Date(Date.UTC(ano, mes + meses, 0)).getUTCDate();
  return new Date(Date.UTC(ano, mes - 1 + meses, Math.min(doMes, ultimo))).toISOString().slice(0, 10);
}

// Campo vazio e uma parcela; zero digitado nao vira uma em silencio, e recusado.
const quantasParcelas = (parcelas) => Number(parcelas === "" || parcelas == null ? 1 : parcelas);

/** Parcelas mensais da conta digitada a mao; o resto dos centavos vai na ultima, para a soma fechar o total. */
export function parcelasManuais({ valor, parcelas, primeiroVencimento }) {
  const quantas = quantasParcelas(parcelas);
  const total = centavos(valor);
  const cada = Math.floor(total / quantas);
  const primeiro = diaDe(primeiroVencimento);
  return Array.from({ length: quantas }, (_, i) => ({
    parcela: i + 1,
    valor: (i === quantas - 1 ? total - cada * (quantas - 1) : cada) / 100,
    vencimento: mesesDepois(primeiro, i),
  }));
}

/** O que acontece com a conta se este recebimento (de `valor` reais) for desfeito: a pergunta da tela e a previa do MCP. */
export function efeitoDoDesfazer(conta, valor) {
  const status = statusPeloRecebido({ ...conta, valorBaixado: (centavos(conta.valorBaixado) - centavos(valor)) / 100 });
  if (status === "CANCELADA") return "A conta fica cancelada.";
  return contaEncerrada(conta) ? "A conta continua encerrada, com o aviso." : "O valor volta a faltar na conta.";
}

/**
 * Por que o valor da conta nao pode ser mudado a mao; null = pode. `conta` como `contaParaTela` a devolve. O do ML e o que o
 * Mercado Pago credita: mudado a mao, a baixa automatica registraria dinheiro que nunca entrou. A excecao e o estorno parcial, em
 * que o Rise nao sabe quanto sobrou nem da baixa sozinho. Com baixa automatica viva, nunca: ela ja e o valor.
 */
export function porQueOValorNaoMuda(conta) {
  if (conta.status === "CANCELADA") return "A conta está cancelada.";
  if (contaEncerrada(conta)) return "A conta está encerrada: não há mais nada a receber dela.";
  if (conta.temBaixaAutomatica && conta.grupo === "LOJA_INTEGRADA") return "O valor desta conta vem do Pagali ou do Mercado Pago.";
  if (conta.temBaixaAutomatica || (conta.grupo === "MERCADO_LIVRE" && conta.aviso?.tipo !== "estornoParcial")) return "O valor desta conta vem do Mercado Pago.";
  return null;
}

export const valorEditavel = (conta) => porQueOValorNaoMuda(conta) === null;

const MAXIMO_DE_PARCELAS = 60;
const LIMITES = {
  nome: [160, "O nome tem"],
  descricao: [200, "A descrição tem"],
  documento: [120, "O documento tem"],
  forma: [60, "A forma tem"],
  observacoes: [2000, "As observações têm"],
  // A da baixa.
  observacao: [500, "A observação tem"],
};
/** O maior valor de uma conta; a coluna guarda ate 9.999.999.999,99, e um valor desses so pode ser erro de digitacao. */
const VALOR_MAXIMO = 9_999_999.99;
const VALOR_ZERADO = "Informe um valor maior que zero.";

/** O que ha de errado com o valor de uma conta (a nova e a editada); null = nada. */
export function erroDoValor(valor) {
  const total = centavos(valor);
  if (!(total > 0)) return VALOR_ZERADO;
  return total > centavos(VALOR_MAXIMO) ? "O valor é alto demais." : null;
}

/** Os textos longos demais, por campo (`{ documento: "O documento tem no máximo 120 caracteres." }`); so olha os de LIMITES. */
export function errosDeTamanho(dados) {
  return Object.fromEntries(
    Object.entries(LIMITES)
      .filter(([campo, [maximo]]) => String(dados[campo] ?? "").trim().length > maximo)
      .map(([campo, [maximo, inicio]]) => [campo, `${inicio} no máximo ${maximo} caracteres.`]),
  );
}

export function validarContaManual(dados) {
  const erros = {};
  const quantas = quantasParcelas(dados.parcelas);
  const parcelasValidas = Number.isInteger(quantas) && quantas >= 1 && quantas <= MAXIMO_DE_PARCELAS;

  if (!dados.clienteId && !String(dados.nome ?? "").trim()) erros.nome = "Informe o cliente ou o nome.";
  const erroNoValor = erroDoValor(dados.valor);
  if (erroNoValor) erros.valor = erroNoValor;
  else if (parcelasValidas && centavos(dados.valor) < quantas) erros.valor = "O valor é pequeno demais para tantas parcelas.";
  if (!diaDe(dados.primeiroVencimento)) erros.vencimento = "Informe um vencimento válido.";
  if (!parcelasValidas) erros.parcelas = `Informe de 1 a ${MAXIMO_DE_PARCELAS} parcelas.`;
  Object.assign(erros, errosDeTamanho(dados));
  return { ok: Object.keys(erros).length === 0, erros };
}

export function validarBaixa({ valor, data }, conta, hoje) {
  const recusa = (erro) => ({ ok: false, erro });
  if (conta.status === "CANCELADA") return recusa("A conta está cancelada.");
  const pedido = centavos(valor);
  if (!(pedido > 0)) return recusa(VALOR_ZERADO);
  if (pedido > faltaEmCentavos(conta)) return recusa(`O valor passa do que falta (${emDinheiro(falta(conta))}).`);
  const dia = diaDe(data);
  if (!dia) return recusa("Informe a data do recebimento.");
  if (dia > hoje) return recusa("A data não pode ser no futuro.");
  return { ok: true, erro: null };
}

/**
 * Os numeros do topo, pelo que FALTA de cada conta aberta ou parcial. "Proximos 7 dias" comeca amanha: o de hoje ja tem
 * o numero dele. "Recebido no mes" sai das baixas, no banco.
 */
export function totaisDoTopo(contas, hoje) {
  const somas = { atrasadas: [0, 0], hoje: [0, 0], seteDias: [0, 0], aReceber: [0, 0] };
  const somar = (chave, valor) => {
    somas[chave][0] += valor;
    somas[chave][1] += 1;
  };

  for (const conta of contas) {
    if (conta.status !== "ABERTA" && conta.status !== "PARCIAL") continue;
    const valor = faltaEmCentavos(conta);
    const { chave, dias } = situacaoDaConta(conta, hoje);
    somar("aReceber", valor);
    if (chave === "ATRASADA") somar("atrasadas", valor);
    if (dias === 0) somar("hoje", valor);
    if (dias < 0 && dias >= -7) somar("seteDias", valor);
  }

  return Object.fromEntries(Object.entries(somas).map(([chave, [valor, n]]) => [chave, { valor: valor / 100, n }]));
}

const instante = (data) => (data ? new Date(data).toISOString() : null);

export const baixaParaTela = (baixa) => ({
  id: baixa.id,
  valor: Number(baixa.valor),
  data: dataISO(baixa.data),
  forma: baixa.forma,
  contaBancariaId: baixa.contaBancariaId,
  contaBancaria: baixa.contaBancaria?.nome ?? null,
  automatica: baixa.automatica,
  observacao: baixa.observacao,
  criadoPor: baixa.criadoPor,
  criadoEm: instante(baixa.criadoEm),
  desfeitaEm: instante(baixa.desfeitaEm),
  desfeitaPor: baixa.desfeitaPor,
});

export const cobrancaParaTela = (cobranca) => ({
  id: cobranca.id,
  em: instante(cobranca.em),
  quem: cobranca.quem,
  texto: cobranca.texto,
  proximoContato: dataISO(cobranca.proximoContato),
});

export const anexoParaTela = (anexo) => ({
  id: anexo.id,
  tipo: anexo.tipo,
  nomeOriginal: anexo.nomeOriginal,
  enviadoPor: anexo.enviadoPor,
  enviadoEm: instante(anexo.enviadoEm),
});

/** Os comprovantes postos na venda pelo clipe da parcela desta conta (25/12/2026): um arquivo so, visto dos dois lados. */
const comprovantesDaParcela = (conta) => (conta.pedido?.anexos ?? []).filter((anexo) => anexo.parcela === conta.parcela);
const anexoDaVendaParaTela = (anexo) => anexoParaTela({ id: anexo.id, tipo: "COMPROVANTE", nomeOriginal: anexo.nomeOriginal, enviadoPor: anexo.criadoPor, enviadoEm: anexo.criadoEm });

/**
 * A conta como sai do servidor, em TODA leitura: numero para dinheiro, "AAAA-MM-DD" para o dia e o instante em ISO (Decimal
 * e Date nao passam do servidor para o navegador). `baixas`, `anexos` e `cobrancas` so entram quando vieram na leitura.
 */
export function contaParaTela(conta) {
  return {
    id: conta.id,
    numero: conta.numero,
    codigo: numeroDaConta(conta.numero, conta.tipo),
    tipo: conta.tipo,
    origem: conta.origem,
    grupo: conta.grupo,
    pedido: conta.pedido ? { id: conta.pedido.id, numeroDaVenda: conta.pedido.numeroDaVenda } : null,
    clienteId: conta.clienteId,
    cliente: conta.cliente ? { id: conta.cliente.id, nome: conta.cliente.nome } : null,
    nomeDaPessoa: conta.nomeDaPessoa,
    descricao: conta.descricao,
    parcela: conta.parcela,
    parcelas: conta.parcelas,
    valor: Number(conta.valor),
    valorBaixado: Number(conta.valorBaixado),
    falta: falta(conta),
    vencimento: dataISO(conta.vencimento),
    vencimentoOriginal: dataISO(conta.vencimentoOriginal),
    forma: conta.forma,
    status: conta.status,
    quitadaEm: instante(conta.quitadaEm),
    documento: conta.documento,
    observacoes: conta.observacoes,
    proximoContato: dataISO(conta.proximoContato),
    canceladaAMao: conta.canceladaAMao,
    motivoDoCancelamento: conta.motivoDoCancelamento,
    editadaAMao: conta.editadaAMao,
    aviso: conta.aviso ?? null,
    criadoPor: conta.criadoPor,
    criadoEm: instante(conta.criadoEm),
    temBaixaAutomatica: (conta._count?.baixas ?? 0) > 0,
    temAnexo: (conta.anexos?.length ?? conta._count?.anexos ?? 0) + comprovantesDaParcela(conta).length > 0,
    ...(conta.baixas && { baixas: conta.baixas.map(baixaParaTela) }),
    ...(conta.anexos && { anexos: [...conta.anexos.map(anexoParaTela), ...comprovantesDaParcela(conta).map(anexoDaVendaParaTela)] }),
    ...(conta.cobrancas && { cobrancas: conta.cobrancas.map(cobrancaParaTela) }),
  };
}

/**
 * As contas achadas pelo filtro em linhas: as parcelas da mesma venda (`irmas`, todas as nao canceladas dela) viram uma, com a
 * proxima em aberto na frente; com tudo recebido, a ultima. A cancelada e a que ficou sozinha seguem como conta comum.
 */
export function linhasPorVenda(achadas, irmas) {
  const daVenda = new Map();
  for (const conta of [...irmas].sort((a, b) => new Date(a.vencimento) - new Date(b.vencimento) || a.parcela - b.parcela)) {
    daVenda.set(conta.pedidoId, [...(daVenda.get(conta.pedidoId) ?? []), conta]);
  }
  const linhas = [];
  const prontas = new Set();
  for (const conta of achadas) {
    const parcelas = conta.status === "CANCELADA" ? null : daVenda.get(conta.pedidoId);
    if (!parcelas || parcelas.length < 2) linhas.push({ conta, parcelas: null });
    else if (!prontas.has(conta.pedidoId)) {
      prontas.add(conta.pedidoId);
      linhas.push({ conta: parcelas.find((c) => c.status !== "QUITADA") ?? parcelas.at(-1), parcelas });
    }
  }
  return linhas;
}

/**
 * As contas que a tela da venda e o MCP mostram, so com o que eles usam. A cancelada pela releitura (a parcela que mudou, o
 * carrinho juntado) e historia do Financeiro: so aparece quando nao sobrou nenhuma viva. A cancelada pelo dono fica a vista.
 */
export function contasDaVenda(contas) {
  const viva = (conta) => conta.status !== "CANCELADA";
  const temViva = contas.some(viva);
  return contas
    .filter((conta) => viva(conta) || conta.canceladaAMao || !temViva)
    .map(contaParaTela)
    .map(({ id, codigo, grupo, parcela, parcelas, valor, valorBaixado, falta: aReceber, vencimento, status, aviso }) => ({ id, codigo, grupo, parcela, parcelas, valor, valorBaixado, falta: aReceber, vencimento, status, aviso }));
}

/**
 * As contas vivas de uma venda num estado so, para o icone da lista de Vendas (25/12/2026): "paga", "falta" ou "vencida", com
 * o que falta receber. Null sem conta. Vencida e so a que a loja cobra: a do ML e da LI espera o intermediario.
 */
export function resumoDasContasDaVenda(contas, hoje) {
  const vivas = (contas ?? []).filter((conta) => conta.status !== "CANCELADA");
  if (!vivas.length) return null;
  const aReceber = vivas.reduce((soma, conta) => soma + faltaEmCentavos(conta), 0);
  const vencida = vivas.some((conta) => situacaoDaConta(conta, hoje).chave === "ATRASADA");
  return { estado: aReceber === 0 ? "paga" : vencida ? "vencida" : "falta", falta: aReceber / 100 };
}
