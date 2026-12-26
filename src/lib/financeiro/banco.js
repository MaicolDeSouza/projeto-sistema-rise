import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import { emDinheiro } from "@/lib/dinheiro";
import {
  porQueNaoDesativa,
  centavos,
  cobrancaParaTela,
  contaParaTela,
  diaDe,
  erroDoValor,
  errosDeTamanho,
  falta,
  linhasPorVenda,
  parcelasManuais,
  porQueOValorNaoMuda,
  situacaoDaConta,
  statusPeloRecebido,
  totaisDoTopo,
  validarContaManual,
} from "@/lib/financeiro/regras";
import { texto } from "@/lib/pedidos/normalizado";
import { hojeEmSaoPaulo, somarDias } from "@/lib/propostas/regras";
import { escaparLike } from "@/lib/texto";

/**
 * As contas a receber no banco (spec 2026-12-25-contas-a-receber-design.md, secoes 5 e 7): ler, criar a mao, editar, cancelar,
 * anotar cobranca e a configuracao. A baixa mora em `baixa.js`; a conta que nasce da venda, em `doPedido.js`.
 *
 * Quem grava devolve `{ ok: true, ... }` ou `{ ok: false, erro }`, e a tela, as acoes e o MCP chamam estas mesmas funcoes.
 */

export const recusa = (erro) => ({ ok: false, erro });
export const colunaDate = (dia) => (dia ? new Date(`${dia}T00:00:00Z`) : null);

const CONTATO_INVALIDO = "Informe uma data válida para o próximo contato.";

/** O que toda linha de conta mostra alem dela mesma; as baixas contadas sao as automaticas vivas (`porQueOValorNaoMuda`). */
export const INCLUDE_DA_CONTA = Object.freeze({
  // Os comprovantes que a venda guarda por parcela (o clipe) sao tambem anexos da conta daquela parcela.
  pedido: { select: { id: true, numeroDaVenda: true, anexos: { where: { grupo: "COMPROVANTE", parcela: { not: null } }, orderBy: { criadoEm: "asc" }, select: { id: true, parcela: true, nomeOriginal: true, criadoPor: true, criadoEm: true } } } },
  cliente: { select: { id: true, nome: true } },
  _count: { select: { anexos: true, baixas: { where: { automatica: true, desfeitaEm: null } } } },
});

/**
 * Roda `corpo(tx, conta)` com a conta travada. A leitura vem DEPOIS da trava: no clique duplo, o segundo espera o primeiro e
 * decide pelo que ele deixou.
 */
export function comContaTravada(contaId, corpo) {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "ContaFinanceira" WHERE id = ${contaId} FOR UPDATE`;
    const conta = await tx.contaFinanceira.findUnique({ where: { id: contaId }, include: INCLUDE_DA_CONTA });
    return conta ? corpo(tx, conta) : recusa("Conta não encontrada.");
  });
}

/** Regrava a conta travada com o status do que ja entrou nela, e a devolve como a tela a le. */
export async function gravarComStatus(tx, conta, dados) {
  const status = statusPeloRecebido({ ...conta, ...dados });
  const quitadaEm = status === "QUITADA" ? conta.quitadaEm ?? new Date() : null;
  // Desfeito o ultimo recebimento de uma encerrada: nao ha mais o que devolver. So o estorno continua explicando o fim dela.
  const semAviso = status === "CANCELADA" && conta.aviso?.tipo !== "estornado" ? { aviso: Prisma.DbNull } : {};
  return contaParaTela(await tx.contaFinanceira.update({ where: { id: conta.id }, data: { ...dados, ...semAviso, status, quitadaEm }, include: INCLUDE_DA_CONTA }));
}

// ---- Listar ----

// So estas a loja cobra: as do ML e da LI vencidas esperam o intermediario (`situacaoDaConta`).
const GRUPOS_QUE_ATRASAM = ["A_PRAZO", "OUTRO"];
const ABERTAS = { status: { in: ["ABERTA", "PARCIAL"] } };

/** As baixas vivas do mes de `hoje`, pelo dia em que o dinheiro entrou: o "Recebido no mes" do topo e a lista que ele abre. */
function recebidoNoMesDe(hoje) {
  const [ano, mes] = hoje.split("-").map(Number);
  return { desfeitaEm: null, data: { gte: new Date(Date.UTC(ano, mes - 1, 1)), lt: new Date(Date.UTC(ano, mes, 1)) } };
}

/** Cada situacao do filtro em SQL. A coluna Situacao sai de `situacaoDaConta`: mudar uma pede mudar a outra (ha teste). */
const FILTRO_DA_SITUACAO = {
  abertas: () => ABERTAS,
  atrasadas: (hoje) => ({ ...ABERTAS, grupo: { in: GRUPOS_QUE_ATRASAM }, vencimento: { lt: colunaDate(hoje) } }),
  hoje: (hoje) => ({ ...ABERTAS, vencimento: colunaDate(hoje) }),
  // Comeca amanha, como no topo: o de hoje ja tem o numero dele.
  seteDias: (hoje) => ({ ...ABERTAS, vencimento: { gt: colunaDate(hoje), lte: colunaDate(somarDias(hoje, 7)) } }),
  // A parcial tambem: o dinheiro dela entrou no mes.
  recebidasNoMes: (hoje) => ({ baixas: { some: recebidoNoMesDe(hoje) } }),
  recebidas: () => ({ status: "QUITADA" }),
  canceladas: () => ({ status: "CANCELADA" }),
  todas: () => ({}),
};

/** O codigo escrito na busca ("CR-0012", "cr 12", "PV311") aponta UMA conta ou UMA venda; null = busca por texto. */
function codigoDaBusca(busca) {
  const [, letras, numero] = /^(cr|pv)[\s-]*(\d{1,9})$/i.exec(busca) ?? [];
  if (!letras) return null;
  return letras.toLowerCase() === "pv" ? { pedido: { numeroDaVenda: Number(numero) } } : { numero: Number(numero) };
}

function buscaPorTexto(busca) {
  const contem = { contains: escaparLike(busca), mode: "insensitive" };
  const ou = [{ nomeDaPessoa: contem }, { descricao: contem }, { documento: contem }];
  // Ate 9 digitos: o numero de um pedido do ML (16) nao cabe na coluna inteira.
  if (/^\d{1,9}$/.test(busca)) ou.push({ numero: Number(busca) }, { pedido: { numeroDaVenda: Number(busca) } });
  return { OR: ou };
}

const doGrupo = (grupo) => (grupo ? { grupo: { in: [grupo].flat() } } : {});

function filtroDasContas({ tipo, grupo, situacao, busca, de, ate, clienteId, pedidoId }, hoje) {
  const digitado = String(busca ?? "").trim();
  const base = { tipo, ...(clienteId && { clienteId }), ...(pedidoId && { pedidoId }) };
  // Quem digita o codigo quer aquela conta, mesmo recebida ou de outro grupo: a tela abre em "A prazo" e "Em aberto", e ela
  // pareceria nao existir. O mesmo que a busca "PV311" da lista de Vendas faz com o periodo.
  const codigo = codigoDaBusca(digitado);
  if (codigo) return { ...base, ...codigo };

  const [desde, fim] = [diaDe(de), diaDe(ate)];
  return {
    ...base,
    AND: [
      (FILTRO_DA_SITUACAO[situacao] ?? FILTRO_DA_SITUACAO.abertas)(hoje),
      doGrupo(grupo),
      desde || fim ? { vencimento: { ...(desde && { gte: colunaDate(desde) }), ...(fim && { lte: colunaDate(fim) }) } } : {},
      digitado ? buscaPorTexto(digitado) : {},
    ],
  };
}

const ORDEM_NO_BANCO = {
  vencimento: (sentido) => ({ vencimento: sentido }),
  cliente: (sentido) => ({ nomeDaPessoa: sentido }),
  descricao: (sentido) => ({ descricao: { sort: sentido, nulls: "last" } }),
  parcela: (sentido) => ({ parcela: sentido }),
  valor: (sentido) => ({ valor: sentido }),
};

// O que pede acao primeiro.
const URGENCIA = ["ATRASADA", "VENCE_HOJE", "AGUARDANDO_LIBERACAO", "AGUARDANDO_REPASSE", "PARCIAL", "A_VENCER", "RECEBIDA", "CANCELADA"];

/**
 * As ordens que nao sao uma coluna. Em memoria sobre os ids: o SQL cru repetiria o filtro inteiro e a regra da situacao numa
 * segunda versao, e a loja faz uns poucos milhares de contas por ano.
 */
const ORDEM_EM_MEMORIA = {
  falta: (conta) => centavos(falta(conta)),
  situacao: (conta, hoje) => URGENCIA.indexOf(situacaoDaConta(conta, hoje).chave),
};

/** Uma pagina da lista. O numero desempata sempre: sem ele, duas contas iguais trocariam de pagina entre um clique e outro. */
export async function listarContas({ tipo = "RECEBER", ordenar, direcao, pagina = 1, porPagina = 25, ...filtro } = {}, { hoje = hojeEmSaoPaulo() } = {}) {
  const where = filtroDasContas({ tipo, ...filtro }, hoje);
  const sentido = direcao === "desc" ? "desc" : "asc";
  const take = Math.max(1, Number(porPagina) || 25);
  const skip = (Math.max(1, Number(pagina) || 1) - 1) * take;

  const chaveDe = Object.hasOwn(ORDEM_EM_MEMORIA, ordenar ?? "") ? ORDEM_EM_MEMORIA[ordenar] : null;
  if (chaveDe) {
    const todas = await prisma.contaFinanceira.findMany({ where, select: { id: true, numero: true, status: true, grupo: true, valor: true, valorBaixado: true, vencimento: true } });
    const sinal = sentido === "desc" ? -1 : 1;
    const ids = todas
      .map((conta) => ({ id: conta.id, numero: conta.numero, chave: chaveDe(conta, hoje) }))
      .sort((a, b) => sinal * (a.chave - b.chave) || a.numero - b.numero)
      .slice(skip, skip + take)
      .map((conta) => conta.id);
    const daPagina = new Map((await prisma.contaFinanceira.findMany({ where: { id: { in: ids } }, include: INCLUDE_DA_CONTA })).map((conta) => [conta.id, conta]));
    return { contas: ids.filter((id) => daPagina.has(id)).map((id) => contaParaTela(daPagina.get(id))), total: todas.length };
  }

  const ordem = Object.hasOwn(ORDEM_NO_BANCO, ordenar ?? "") ? ORDEM_NO_BANCO[ordenar](sentido) : ORDEM_NO_BANCO.vencimento("asc");
  const [contas, total] = await Promise.all([
    prisma.contaFinanceira.findMany({ where, orderBy: [ordem, { numero: "asc" }], skip, take, include: INCLUDE_DA_CONTA }),
    prisma.contaFinanceira.count({ where }),
  ]);
  return { contas: contas.map(contaParaTela), total };
}

/** Por data exata (hoje, 7 dias, periodo) e no que ja entrou, cada parcela responde por si: juntas, a data da linha seria outra. */
const agrupaPorVenda = ({ situacao, de, ate, busca }) =>
  !diaDe(de) && !diaDe(ate) && !["hoje", "seteDias", "recebidas", "recebidasNoMes", "canceladas"].includes(situacao) && !codigoDaBusca(String(busca ?? "").trim())?.numero;

const textoEmOrdem = new Intl.Collator("pt-BR").compare;
const comparar = (a, b) => (typeof a === "string" ? textoEmOrdem(a, b) : a - b);

const CHAVE_DA_LINHA = {
  vencimento: ({ conta }) => conta.vencimento.getTime(),
  cliente: ({ conta }) => conta.nomeDaPessoa,
  descricao: ({ conta }) => conta.descricao,
  parcela: ({ conta }) => conta.parcela,
  valor: ({ conta, parcelas }) => (parcelas ?? [conta]).reduce((soma, c) => soma + centavos(c.valor), 0),
  falta: ({ conta, parcelas }) => (parcelas ?? [conta]).reduce((soma, c) => soma + centavos(falta(c)), 0),
  situacao: ({ conta }, hoje) => ORDEM_EM_MEMORIA.situacao(conta, hoje),
};

/**
 * A lista da tela Contas a receber, com as parcelas da mesma venda numa linha so (pedido do dono em 26/12/2026): `linhas` de
 * `{ conta, parcelas }`, onde `conta` e a que a linha representa (a proxima em aberto) e `parcelas`, nula na conta sozinha, traz
 * as irmas tambem, ja recebidas. A pagina conta LINHAS; `quantas`, contas. O MCP e a venda seguem no `listarContas`, por parcela.
 */
export async function listarContasPorVenda({ tipo = "RECEBER", ordenar, direcao, pagina = 1, porPagina = 25, ...filtro } = {}, { hoje = hojeEmSaoPaulo() } = {}) {
  if (!agrupaPorVenda(filtro)) {
    const { contas, total } = await listarContas({ tipo, ordenar, direcao, pagina, porPagina, ...filtro }, { hoje });
    return { linhas: contas.map((conta) => ({ conta, parcelas: null })), total, quantas: total };
  }
  const campos = { id: true, numero: true, pedidoId: true, parcela: true, parcelas: true, status: true, grupo: true, valor: true, valorBaixado: true, vencimento: true, nomeDaPessoa: true, descricao: true };
  const achadas = await prisma.contaFinanceira.findMany({ where: filtroDasContas({ tipo, ...filtro }, hoje), select: campos });
  const vendas = [...new Set(achadas.filter((conta) => conta.pedidoId && conta.parcelas > 1).map((conta) => conta.pedidoId))];
  const irmas = vendas.length > 0 ? await prisma.contaFinanceira.findMany({ where: { tipo, pedidoId: { in: vendas }, status: { not: "CANCELADA" } }, select: campos }) : [];

  const chaveDe = Object.hasOwn(CHAVE_DA_LINHA, ordenar ?? "") ? CHAVE_DA_LINHA[ordenar] : CHAVE_DA_LINHA.vencimento;
  const sinal = chaveDe === CHAVE_DA_LINHA[ordenar] && direcao === "desc" ? -1 : 1;
  const linhas = linhasPorVenda(achadas, irmas)
    .map((linha) => ({ ...linha, chave: chaveDe(linha, hoje) }))
    // Sem descricao vai para o fim nos dois sentidos, como no banco.
    .sort((a, b) => (a.chave === null) - (b.chave === null) || (a.chave === null ? 0 : sinal * comparar(a.chave, b.chave)) || a.conta.numero - b.conta.numero);

  const take = Math.max(1, Number(porPagina) || 25);
  const skip = (Math.max(1, Number(pagina) || 1) - 1) * take;
  const daPagina = linhas.slice(skip, skip + take);
  const ids = daPagina.flatMap(({ conta, parcelas }) => (parcelas ?? [conta]).map(({ id }) => id));
  // O dia do ultimo recebimento vivo, para a parcela dizer "Recebida em".
  const include = { ...INCLUDE_DA_CONTA, baixas: { where: { desfeitaEm: null }, orderBy: { data: "desc" }, take: 1, select: { data: true } } };
  const lidas = new Map(
    (await prisma.contaFinanceira.findMany({ where: { id: { in: ids } }, include })).map(({ baixas, ...conta }) => [conta.id, { ...contaParaTela(conta), recebidaEm: baixas[0]?.data.toISOString().slice(0, 10) ?? null }]),
  );
  return {
    linhas: daPagina
      .filter(({ conta }) => lidas.has(conta.id))
      .map(({ conta, parcelas }) => ({ conta: lidas.get(conta.id), parcelas: parcelas && parcelas.map(({ id }) => lidas.get(id)).filter(Boolean) })),
    total: linhas.length,
    quantas: achadas.length,
  };
}

/** Os cinco numeros do topo. "Recebido no mes" soma as baixas vivas pelo dia em que o dinheiro entrou, no mes de `hoje`. */
export async function resumoDasContas({ tipo = "RECEBER", grupo } = {}, { hoje = hojeEmSaoPaulo() } = {}) {
  const conta = { tipo, ...doGrupo(grupo) };
  const [abertas, recebido] = await Promise.all([
    prisma.contaFinanceira.findMany({ where: { ...conta, ...ABERTAS }, select: { status: true, grupo: true, valor: true, valorBaixado: true, vencimento: true } }),
    prisma.baixaDeConta.aggregate({ where: { ...recebidoNoMesDe(hoje), conta }, _sum: { valor: true }, _count: true }),
  ]);
  return { ...totaisDoTopo(abertas, hoje), recebidoNoMes: { valor: Number(recebido._sum.valor ?? 0), n: recebido._count } };
}

/** A conta inteira (janela da conta, MCP), com as baixas desfeitas tambem; null quando nao existe. */
export async function lerConta(id) {
  const conta = await prisma.contaFinanceira.findUnique({
    where: { id },
    include: {
      ...INCLUDE_DA_CONTA,
      baixas: { orderBy: [{ data: "asc" }, { criadoEm: "asc" }], include: { contaBancaria: { select: { nome: true } } } },
      anexos: { orderBy: { enviadoEm: "asc" } },
      cobrancas: { orderBy: { em: "desc" } },
    },
  });
  return conta && contaParaTela(conta);
}

// ---- Criar, editar, cancelar ----

/** Conta digitada (aluguel, conserto): uma por parcela, mensais. `erros` diz o campo; `erro` e o primeiro deles. */
export async function criarContasManuais(dados, quem) {
  const comErros = (erros) => ({ ok: false, erro: Object.values(erros)[0], erros });
  const { ok, erros } = validarContaManual(dados);
  if (!ok) return comErros(erros);
  const cliente = dados.clienteId ? await prisma.cliente.findUnique({ where: { id: dados.clienteId }, select: { id: true, nome: true } }) : null;
  if (dados.clienteId && !cliente) return comErros({ nome: "Cliente não encontrado." });

  const parcelas = parcelasManuais(dados);
  // Uma transacao: parcelamento pela metade seria pior que nenhum, e os numeros saem em sequencia.
  const contas = await prisma.$transaction(
    parcelas.map(({ parcela, valor, vencimento }) =>
      prisma.contaFinanceira.create({
        data: {
          tipo: "RECEBER",
          origem: "MANUAL",
          grupo: "OUTRO",
          clienteId: cliente?.id ?? null,
          nomeDaPessoa: cliente?.nome ?? texto(dados.nome),
          descricao: texto(dados.descricao),
          parcela,
          parcelas: parcelas.length,
          valor,
          vencimento: colunaDate(vencimento),
          vencimentoOriginal: colunaDate(vencimento),
          forma: texto(dados.forma),
          documento: texto(dados.documento),
          observacoes: texto(dados.observacoes),
          criadoPor: quem,
        },
        include: INCLUDE_DA_CONTA,
      }),
    ),
  );
  return { ok: true, contas: contas.map(contaParaTela) };
}

/**
 * O que a edicao mudaria numa conta, ou a recusa; nao grava nada. Separado para a previa do MCP recusar com as mesmas regras
 * da gravacao. Muda so os campos presentes em `dados`; vazio limpa o texto.
 */
export function mudancasDaEdicao(conta, dados) {
  if (conta.status === "CANCELADA") return recusa("A conta está cancelada.");
  const mudar = {};
  for (const campo of ["documento", "observacoes", "forma", "descricao"]) {
    // So o que muda: a tela manda o formulario inteiro, e a forma que veio da venda pode passar do limite de quem digita.
    if (dados[campo] !== undefined && texto(dados[campo]) !== conta[campo]) mudar[campo] = texto(dados[campo]);
  }
  // A releitura da venda reescreveria: a edicao pareceria salva e voltaria atras.
  if (conta.origem === "VENDA" && ("forma" in mudar || "descricao" in mudar)) return recusa("Forma e descrição desta conta vêm da venda.");
  const [longo] = Object.values(errosDeTamanho(mudar));
  if (longo) return recusa(longo);

  if (dados.proximoContato !== undefined) {
    const dia = diaDe(dados.proximoContato);
    if (dados.proximoContato && !dia) return recusa(CONTATO_INVALIDO);
    mudar.proximoContato = colunaDate(dia);
  }
  if (dados.valor !== undefined) {
    const erroNoValor = erroDoValor(dados.valor);
    if (erroNoValor) return recusa(erroNoValor);
    const travado = centavos(dados.valor) !== centavos(conta.valor) && porQueOValorNaoMuda(contaParaTela(conta));
    if (travado) return recusa(travado);
    if (centavos(dados.valor) < centavos(conta.valorBaixado)) return recusa(`O valor não pode ser menor que o já recebido (${emDinheiro(Number(conta.valorBaixado))}).`);
    mudar.valor = centavos(dados.valor) / 100;
  }
  if (dados.vencimento !== undefined) {
    const dia = diaDe(dados.vencimento);
    if (!dia) return recusa("Informe um vencimento válido.");
    mudar.vencimento = colunaDate(dia);
  }

  const outroValor = mudar.valor !== undefined && centavos(mudar.valor) !== centavos(conta.valor);
  const outroVencimento = mudar.vencimento !== undefined && diaDe(mudar.vencimento) !== diaDe(conta.vencimento);
  if (conta.origem === "VENDA" && (outroValor || outroVencimento)) {
    Object.assign(mudar, { editadaAMao: true, valorDaVenda: null });
    if (conta.aviso?.tipo === "vendaMudou") mudar.aviso = Prisma.DbNull;
  }
  return { ok: true, mudar };
}

/**
 * Grava o que `mudancasDaEdicao` decidiu. Valor ou vencimento que muda DE VERDADE numa conta de venda a
 * tira de sincronia com ela: a releitura para de sobrescrever, e a base do "a venda mudou" e refeita na proxima
 * (`valorDaVenda` nulo), senao o "!" acusaria a edicao do proprio dono.
 *
 * Quem editou fica no registro de atividades (a acao e o MCP passam por ele): a conta so guarda quem a criou.
 */
export function editarConta(id, dados) {
  return comContaTravada(id, async (tx, conta) => {
    const edicao = mudancasDaEdicao(conta, dados);
    return edicao.ok ? { ok: true, conta: await gravarComStatus(tx, conta, edicao.mudar) } : edicao;
  });
}

const MOTIVO_MINIMO = 3;
const MOTIVO_MAXIMO = 300;

/** Por que a conta nao pode ser cancelada (`vivas` = recebimentos nao desfeitos); null = pode. */
export function erroDoCancelamento(conta, vivas, motivo) {
  if (conta.status === "CANCELADA") return "A conta já está cancelada.";
  if (vivas > 0) return "Desfaça os recebimentos antes de cancelar.";
  const porque = texto(motivo) ?? "";
  if (porque.length < MOTIVO_MINIMO) return "Diga o motivo do cancelamento.";
  return porque.length > MOTIVO_MAXIMO ? `O motivo tem no máximo ${MOTIVO_MAXIMO} caracteres.` : null;
}

/** `canceladaAMao` impede a conta de venda de renascer na releitura. Quem cancelou fica no registro de atividades. */
export function cancelarConta(id, motivo) {
  return comContaTravada(id, async (tx, conta) => {
    const vivas = await tx.baixaDeConta.count({ where: { contaId: id, desfeitaEm: null } });
    const erro = erroDoCancelamento(conta, vivas, motivo);
    if (erro) return recusa(erro);
    const porque = texto(motivo);
    const cancelada = await tx.contaFinanceira.update({
      where: { id },
      data: { status: "CANCELADA", canceladaAMao: true, motivoDoCancelamento: porque, aviso: Prisma.DbNull },
      include: INCLUDE_DA_CONTA,
    });
    return { ok: true, conta: contaParaTela(cancelada) };
  });
}

const MAXIMO_DA_COBRANCA = 1000;

/** O que a anotacao gravaria (`conversa` e o dia do proximo contato), ou a recusa. */
export function conferirCobranca(dados) {
  const conversa = texto(dados?.texto);
  if (!conversa) return recusa("Escreva o que foi falado.");
  if (conversa.length > MAXIMO_DA_COBRANCA) return recusa(`O texto tem no máximo ${MAXIMO_DA_COBRANCA} caracteres.`);
  const dia = diaDe(dados.proximoContato);
  if (dados.proximoContato && !dia) return recusa(CONTATO_INVALIDO);
  return { ok: true, conversa, dia };
}

/** Vale em qualquer situacao. O proximo contato da conta passa a ser o desta conversa: sem data, o antigo ja aconteceu. */
export async function anotarCobranca(contaId, dados, quem) {
  const conferida = conferirCobranca(dados);
  if (!conferida.ok) return conferida;
  const { conversa, dia } = conferida;
  const proximoContato = colunaDate(dia);
  return comContaTravada(contaId, async (tx) => {
    const cobranca = await tx.cobrancaDeConta.create({ data: { contaId, quem, texto: conversa, proximoContato } });
    const conta = await tx.contaFinanceira.update({ where: { id: contaId }, data: { proximoContato }, include: INCLUDE_DA_CONTA });
    return { ok: true, cobranca: cobrancaParaTela(cobranca), conta: contaParaTela(conta) };
  });
}

// ---- Contas bancarias e configuracao ----

const SELECT_DA_BANCARIA = { id: true, nome: true, ativa: true };

export function listarContasBancarias({ soAtivas = false } = {}) {
  return prisma.contaBancaria.findMany({ where: soAtivas ? { ativa: true } : {}, orderBy: { ordem: "asc" }, select: SELECT_DA_BANCARIA });
}

const BANCARIA_REPETIDA = "Já existe uma conta bancária com este nome.";

/** O que a criacao (sem `id`) ou a mudanca gravaria, ou a recusa; nao grava nada. */
export async function conferirContaBancaria({ id, nome, ativa } = {}) {
  const dados = {};
  if (!id || nome !== undefined) {
    dados.nome = texto(nome);
    if (!dados.nome) return recusa("Informe o nome da conta bancária.");
    const [longo] = Object.values(errosDeTamanho({ nome: dados.nome }));
    if (longo) return recusa(longo);
    const outra = await prisma.contaBancaria.findFirst({ where: { nome: { equals: escaparLike(dados.nome), mode: "insensitive" }, ...(id && { id: { not: id } }) }, select: { id: true } });
    if (outra) return recusa(BANCARIA_REPETIDA);
  }
  if (ativa !== undefined) dados.ativa = Boolean(ativa);
  if (dados.ativa === false && porQueNaoDesativa(id)) return recusa(porQueNaoDesativa(id));
  return { ok: true, dados };
}

/** Cria (sem `id`) ou muda so o que veio. Nao ha excluir: as baixas apontam para ela; quem sai de uso e desativada. */
export async function salvarContaBancaria({ id, nome, ativa } = {}) {
  const conferida = await conferirContaBancaria({ id, nome, ativa });
  if (!conferida.ok) return conferida;
  const { dados } = conferida;
  try {
    if (id) return { ok: true, contaBancaria: await prisma.contaBancaria.update({ where: { id }, data: dados, select: SELECT_DA_BANCARIA }) };
    const { _max } = await prisma.contaBancaria.aggregate({ _max: { ordem: true } });
    return { ok: true, contaBancaria: await prisma.contaBancaria.create({ data: { ...dados, ordem: (_max.ordem ?? 0) + 1 }, select: SELECT_DA_BANCARIA }) };
  } catch (erro) {
    if (erro?.code === "P2025") return recusa("Conta bancária não encontrada.");
    // Dois cliques em Salvar: o segundo passa pela conferencia e bate no nome unico.
    if (erro?.code === "P2002") return recusa(BANCARIA_REPETIDA);
    throw erro;
  }
}

const ID_DA_CONFIG = "financeiro";
const configParaTela = (config) => ({ repasseLI: config?.repasseLI ?? {}, telegramHora: config?.telegramHora ?? 8, desde: diaDe(config?.desde) });

export async function lerConfigFinanceira() {
  return configParaTela(await prisma.configFinanceira.findUnique({ where: { id: ID_DA_CONFIG } }));
}

/** O inteiro digitado (texto ou numero) entre 0 e `maximo`; null quando nao e um. Vazio nao vira zero. */
function inteiroAte(valor, maximo) {
  const lido = valor === null || String(valor).trim() === "" ? NaN : Number(valor);
  return Number.isInteger(lido) && lido >= 0 && lido <= maximo ? lido : null;
}

/** As colunas que os campos presentes gravariam, ou a recusa; nao grava nada. */
export function dadosDaConfig(parcial = {}) {
  const dados = {};
  if (parcial.telegramHora !== undefined) {
    dados.telegramHora = inteiroAte(parcial.telegramHora, 23);
    if (dados.telegramHora === null) return recusa("A hora do aviso vai de 0 a 23.");
  }
  if (parcial.repasseLI !== undefined) {
    const tabela = parcial.repasseLI;
    // Em minusculas: e assim que a venda procura a forma dela ("cartao_credito").
    const prazos = tabela && typeof tabela === "object" && !Array.isArray(tabela) ? Object.entries(tabela).map(([forma, dias]) => [forma.trim().toLowerCase(), inteiroAte(dias, 60)]) : null;
    if (!prazos || prazos.some(([, dias]) => dias === null)) return recusa("O prazo do repasse vai de 0 a 60 dias.");
    dados.repasseLI = Object.fromEntries(prazos);
  }
  if (parcial.desde !== undefined) {
    const dia = diaDe(parcial.desde);
    if (parcial.desde && !dia) return recusa("Informe uma data válida.");
    dados.desde = colunaDate(dia);
  }
  return { ok: true, dados };
}

/** Grava so os campos presentes; `repasseLI` troca a tabela inteira. */
export async function salvarConfigFinanceira(parcial = {}) {
  const conferida = dadosDaConfig(parcial);
  if (!conferida.ok) return conferida;
  const { dados } = conferida;
  const config = await prisma.configFinanceira.upsert({ where: { id: ID_DA_CONFIG }, create: { id: ID_DA_CONFIG, ...dados }, update: dados });
  return { ok: true, config: configParaTela(config) };
}
