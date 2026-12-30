import { marca, mudancas } from "@/lib/atividades/regras";
import { numeroDoPedido } from "@/lib/compras/regras";
import { prisma } from "@/lib/db";
import { emDinheiro } from "@/lib/dinheiro";
import { diaDe } from "@/lib/financeiro/regras";

import { lerConfigDoAPagar } from "./banco.js";
import { SITES, lerPadroesDosSites } from "./cartoes.js";
import { lerModelo } from "./modelos.js";
import { numeroDaContaAPagar } from "./regras.js";

/**
 * Os descritores do registro de atividades para as acoes de Contas a pagar (`comAtividade(acao, descritor, trabalho)`),
 * no molde dos do receber. Toda linha leva a marca da conta ("conta:CP-0001") e, quando ela e de um pedido de compra, a
 * dele: perguntar pelo PC-0073 mostra quem pagou.
 */

const LEITURA = {
  id: true, numero: true, nomeDoCredor: true, descricao: true, valor: true, valorPago: true, valorAConfirmar: true, vencimento: true, forma: true, documento: true,
  observacoes: true, status: true, motivoDoCancelamento: true, categoria: { select: { nome: true } }, pedidoDeCompra: { select: { numero: true } },
};
const CAMPOS = ["descricao", "categoria", "valor", "valorPago", "valorAConfirmar", "vencimento", "forma", "numeroDoDocumento", "observacoes", "status", "motivoDoCancelamento"];

/**
 * A conta como entra no registro. Coluna DATE vira o dia escrito: como instante UTC, o MCP a passaria para Brasilia e
 * mostraria a vespera. O numero do boleto vai com nome de codigo: "documento" seria mascarado quando parece telefone.
 */
const paraORegistro = (conta) => conta && { ...conta, categoria: conta.categoria?.nome ?? null, vencimento: diaDe(conta.vencimento), numeroDoDocumento: conta.documento };

const lerConta = async (id) => (id ? paraORegistro(await prisma.contaAPagar.findUnique({ where: { id: String(id) }, select: LEITURA })) : null);
const codigoDe = (conta) => (conta ? numeroDaContaAPagar(conta.numero) : "—");
const comNome = (conta) => (conta ? `${codigoDe(conta)} (${conta.nomeDoCredor})` : "—");
const alvoDe = (conta) => (conta ? { tipo: "conta", id: conta.id, codigo: codigoDe(conta) } : null);
const marcaDoPedido = (pedido) => (pedido ? marca("pedidoDeCompra", numeroDoPedido(pedido.numero)) : null);
const marcasDe = (contas) => contas.filter(Boolean).flatMap((conta) => [marca("conta", codigoDe(conta)), marcaDoPedido(conta.pedidoDeCompra)]).filter(Boolean);
const recusou = (resultado) => resultado?.ok !== true;
const reais = (valor) => emDinheiro(Number(valor));
const quantas = (n, uma, varias) => `${n} ${n === 1 ? uma : varias}`;

/** Acao sobre UMA conta: o que mudou nela. `resumo(conta, resultado)` monta a frase; `depois(resultado)` acrescenta o detalhe. */
export function descritorDaContaAPagar(id, resumo, depois = () => null) {
  return {
    ler: () => lerConta(id),
    linha: async (resultado, antes) => {
      const conta = await lerConta(id);
      const diferenca = antes ? mudancas(antes, conta, CAMPOS) : null;
      const detalhe = recusou(resultado) ? null : depois(resultado);
      return {
        alvo: alvoDe(conta ?? antes),
        relacionados: marcasDe([conta ?? antes]),
        resumo: resumo(comNome(conta ?? antes), resultado),
        antes: diferenca?.antes ?? null,
        depois: diferenca || detalhe ? { ...diferenca?.depois, ...detalhe } : null,
      };
    },
  };
}

export const descritorDoPagamento = (id) =>
  descritorDaContaAPagar(
    id,
    (conta, resultado) => (recusou(resultado) ? `Tentou pagar a conta ${conta}` : `Pagou ${reais(resultado.pagamento.valor)} da conta ${conta}`),
    ({ pagamento: { valor, juros, desconto, valorEmReais, data, forma, contaBancaria } }) => ({ pagamento: { valor, juros, desconto, valorEmReais, data, forma, contaBancaria } }),
  );

/** O lote e UMA linha, com a marca de todas as contas; as recusadas entram com o motivo. `ids` vazio (barrado) nao le nada. */
export function descritorDoLoteAPagar(ids, pedidas = ids.length) {
  return {
    ler: () => prisma.contaAPagar.findMany({ where: { id: { in: ids } }, select: LEITURA, orderBy: { numero: "asc" } }),
    linha: (resultado, antes) => {
      const contas = antes ?? [];
      const codigo = (id) => codigoDe(contas.find((conta) => conta.id === id));
      const pagas = resultado?.pagas ?? [];
      const recusadas = resultado?.recusadas ?? [];
      const fora = recusadas.length ? ` · ${quantas(recusadas.length, "recusada", "recusadas")}` : "";
      return {
        relacionados: marcasDe(contas),
        resumo: pagas.length ? `Pagou ${quantas(pagas.length, "conta", "contas")} (${reais(resultado.total)})${fora}` : `Tentou pagar ${quantas(pedidas, "conta", "contas")}`,
        depois: { pagas: pagas.map(({ id, valor }) => ({ conta: codigo(id), valor })), recusadas: recusadas.map(({ id, erro }) => ({ conta: codigo(id), erro })) },
      };
    },
  };
}

export function descritorDoDesfazerAPagar(pagamentoId) {
  return {
    ler: () =>
      pagamentoId ? prisma.pagamentoDeContaAPagar.findUnique({ where: { id: String(pagamentoId) }, select: { valor: true, valorEmReais: true, data: true, forma: true, conta: { select: LEITURA } } }) : null,
    linha: (resultado, antes) => ({
      alvo: alvoDe(antes?.conta),
      relacionados: marcasDe([antes?.conta]),
      resumo: antes ? `${recusou(resultado) ? "Tentou desfazer" : "Desfez"} o pagamento de ${reais(antes.valor)} da conta ${comNome(antes.conta)}` : "Tentou desfazer um pagamento",
      antes: antes ? { valor: antes.valor, valorEmReais: antes.valorEmReais, data: diaDe(antes.data), forma: antes.forma, status: antes.conta.status } : null,
      depois: recusou(resultado) ? null : { status: resultado.conta.status },
    }),
  };
}

export const DESCRITOR_DE_CRIAR_A_PAGAR = {
  linha: (resultado) => {
    if (recusou(resultado)) return { resumo: "Tentou criar conta a pagar" };
    const { contas } = resultado;
    const [primeira] = contas;
    return {
      alvo: { tipo: "conta", id: primeira.id, codigo: primeira.codigo },
      relacionados: [...contas.map(({ codigo }) => marca("conta", codigo)), marcaDoPedido(primeira.pedido)].filter(Boolean),
      resumo: `Criou ${quantas(contas.length, "conta", "contas")} a pagar de ${primeira.credor} (${reais(contas.reduce((soma, { valor }) => soma + Math.round(valor * 100), 0) / 100)})`,
      depois: {
        descricao: primeira.descricao, categoria: primeira.categoria, forma: primeira.forma,
        parcelas: contas.map(({ codigo, valor, vencimento }) => ({ conta: codigo, valor, vencimento })),
      },
    };
  },
};

export function descritorDoAnexoAPagarExcluido(anexoId) {
  return {
    ler: () => (anexoId ? prisma.anexoDeContaAPagar.findUnique({ where: { id: String(anexoId) }, select: { tipo: true, nomeOriginal: true, conta: { select: LEITURA } } }) : null),
    linha: (resultado, antes) => ({
      alvo: alvoDe(antes?.conta),
      relacionados: marcasDe([antes?.conta]),
      resumo: `${recusou(resultado) ? "Tentou excluir" : "Excluiu"} um anexo da conta ${comNome(antes?.conta)}`,
      antes: antes ? { tipo: antes.tipo, nomeOriginal: antes.nomeOriginal } : null,
    }),
  };
}

export function descritorDaCategoria(dados) {
  return {
    ler: () => (dados?.id ? prisma.categoriaDeDespesa.findUnique({ where: { id: String(dados.id) }, select: { nome: true, ativa: true } }) : null),
    linha: (resultado, antes) => {
      const gravada = resultado?.categoria ?? null;
      const diferenca = antes && gravada ? mudancas(antes, gravada, ["nome", "ativa"]) : null;
      return {
        resumo: `${recusou(resultado) ? "Tentou salvar" : "Salvou"} a categoria de despesa ${gravada?.nome ?? antes?.nome ?? ""}`.trim(),
        antes: diferenca?.antes ?? null,
        depois: diferenca?.depois ?? (antes || !gravada ? null : { nome: gravada.nome, ativa: gravada.ativa }),
      };
    },
  };
}

export const DESCRITOR_DA_CONFIG_DO_A_PAGAR = {
  ler: lerConfigDoAPagar,
  linha: (resultado, antes) => {
    const diferenca = resultado?.config ? mudancas(antes, resultado.config, ["desde"]) : null;
    return { resumo: recusou(resultado) ? "Tentou salvar a configuração de Contas a pagar" : "Salvou a configuração de Contas a pagar", ...diferenca };
  },
};

export function descritorDoCartao(dados) {
  const campos = ["nome", "diaDoFechamento", "diaDoVencimento", "ativo"];
  const select = Object.fromEntries(campos.map((campo) => [campo, true]));
  return {
    ler: () => (dados?.id ? prisma.cartaoDeCredito.findUnique({ where: { id: String(dados.id) }, select }) : null),
    linha: (resultado, antes) => {
      const gravado = resultado?.cartao ?? null;
      const diferenca = antes && gravado ? mudancas(antes, gravado, campos) : null;
      return {
        resumo: `${recusou(resultado) ? "Tentou salvar" : "Salvou"} o cartão ${gravado?.nome ?? antes?.nome ?? ""}`.trim(),
        antes: diferenca?.antes ?? null,
        depois: diferenca?.depois ?? (antes || !gravado ? null : Object.fromEntries(campos.map((campo) => [campo, gravado[campo]]))),
      };
    },
  };
}

const CAMPOS_DA_CONTA_FIXA = ["nome", "credor", "categoria", "dia", "valor", "valorFixo", "forma", "cartao", "status"];
const paraORegistroDaContaFixa = (modelo) => modelo && { ...modelo, credor: modelo.nomeDoCredor };
const lerContaFixa = async (id) => (id ? paraORegistroDaContaFixa(await lerModelo(id)) : null);

export function descritorDaContaFixa(dados) {
  return {
    ler: () => lerContaFixa(dados?.id),
    linha: (resultado, antes) => {
      const gravado = paraORegistroDaContaFixa(resultado?.modelo ?? null);
      const diferenca = antes && gravado ? mudancas(antes, gravado, CAMPOS_DA_CONTA_FIXA) : null;
      return {
        resumo: `${recusou(resultado) ? "Tentou salvar" : "Salvou"} a conta fixa ${gravado?.nome ?? antes?.nome ?? ""}`.trim(),
        antes: diferenca?.antes ?? null,
        depois: diferenca?.depois ?? (antes || !gravado ? null : Object.fromEntries(CAMPOS_DA_CONTA_FIXA.map((campo) => [campo, gravado[campo] ?? null]))),
      };
    },
  };
}

const VERBO_DA_SITUACAO = { ATIVO: ["Reativou", "reativar"], PAUSADO: ["Pausou", "pausar"], ENCERRADO: ["Encerrou", "encerrar"] };

export function descritorDaSituacaoDaContaFixa(id, situacao) {
  const [feito, verbo] = VERBO_DA_SITUACAO[situacao] ?? ["Mudou", "mudar"];
  return {
    ler: () => lerContaFixa(id),
    linha: (resultado, antes) => {
      const { canceladas = 0, criadas = 0, modelo } = resultado ?? {};
      const contas = [canceladas && quantas(canceladas, "conta cancelada", "contas canceladas"), criadas && quantas(criadas, "conta criada", "contas criadas")].filter(Boolean).join(", ");
      return {
        resumo: recusou(resultado) ? `Tentou ${verbo} a conta fixa ${antes?.nome ?? ""}`.trim() : `${feito} a conta fixa ${modelo.nome}${contas && ` (${contas})`}`,
        ...(modelo && mudancas(antes, modelo, ["status"])),
      };
    },
  };
}

const formaPorExtenso = async (padrao, semPadrao = "sem padrão") => {
  if (!padrao?.forma) return semPadrao;
  const cartao = padrao.cartaoId ? await prisma.cartaoDeCredito.findUnique({ where: { id: padrao.cartaoId }, select: { nome: true } }) : null;
  const banco = padrao.contaBancariaId ? await prisma.contaBancaria.findUnique({ where: { id: padrao.contaBancariaId }, select: { nome: true } }) : null;
  return padrao.forma === "CARTAO" ? `Cartão ${cartao?.nome ?? "?"}` : `Pix ou saldo (${banco?.nome ?? "?"})`;
};

/** A escolha de "Como foi paga" num pedido de compra de site. */
export function descritorDoComoFoiPaga(pedidoId) {
  const ler = async () => {
    const pedido = await prisma.pedidoDeCompra.findUnique({ where: { id: String(pedidoId ?? "") }, select: { id: true, numero: true, parcelasDoPagamento: { where: { parcela: 1 } } } });
    if (!pedido) return null;
    const [linha] = pedido.parcelasDoPagamento;
    return { id: pedido.id, codigo: numeroDoPedido(pedido.numero), comoFoiPaga: await formaPorExtenso(linha && { ...linha, forma: linha.formaDoSite }, "padrão do site") };
  };
  return {
    ler,
    linha: async (resultado, antes) => {
      const agora = await ler();
      return {
        alvo: agora ? { tipo: "pedidoDeCompra", id: agora.id, codigo: agora.codigo } : null,
        resumo: recusou(resultado) ? `Tentou trocar como foi paga a compra ${agora?.codigo ?? "—"}` : `Compra ${agora.codigo}: paga com ${agora.comoFoiPaga}`,
        ...mudancas(antes, agora, ["comoFoiPaga"]),
      };
    },
  };
}

/** O padrao de pagamento de um site, com o nome do cartao ou do banco no lugar do id. */
export function descritorDoPadraoDoSite(site) {
  const alvo = Object.hasOwn(SITES, site) ? SITES[site] : null;
  return {
    ler: async () => (alvo ? { padrao: await formaPorExtenso((await lerPadroesDosSites())[alvo.coluna]) } : null),
    linha: async (resultado, antes) => ({
      resumo: `${recusou(resultado) ? "Tentou salvar" : "Salvou"} o padrão de pagamento do ${alvo?.nome ?? "site"}`,
      ...(resultado?.config && mudancas(antes, { padrao: await formaPorExtenso(resultado.config[alvo.coluna]) }, ["padrao"])),
    }),
  };
}
