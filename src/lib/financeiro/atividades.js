import { marca, mudancas } from "@/lib/atividades/regras";
import { prisma } from "@/lib/db";
import { emDinheiro } from "@/lib/dinheiro";
import { lerConfigFinanceira } from "@/lib/financeiro/banco";
import { diaDe, numeroDaConta } from "@/lib/financeiro/regras";

/**
 * Os descritores do registro de atividades para as acoes do Financeiro (`comAtividade(acao, descritor, trabalho)`). Toda linha
 * leva a marca da conta ("conta:CR-0001") e, quando ela nasceu de uma venda, a da venda: perguntar pela venda 311 mostra quem
 * deu baixa nela.
 */

const LEITURA = {
  id: true, tipo: true, numero: true, nomeDaPessoa: true, descricao: true, valor: true, valorBaixado: true, vencimento: true, forma: true, documento: true,
  observacoes: true, proximoContato: true, status: true, motivoDoCancelamento: true, pedido: { select: { numeroDaVenda: true } },
};
const CAMPOS = ["descricao", "valor", "valorBaixado", "vencimento", "forma", "numeroDoDocumento", "observacoes", "proximoContato", "status", "motivoDoCancelamento"];

/**
 * A conta como entra no registro. Coluna DATE vira o dia escrito: como instante UTC, o MCP a passaria para Brasilia e mostraria a
 * vespera. O numero do boleto vai com nome de codigo: "documento" seria mascarado quando parece telefone ou CPF.
 */
const paraORegistro = (conta) =>
  conta && { ...conta, vencimento: diaDe(conta.vencimento), proximoContato: diaDe(conta.proximoContato), numeroDoDocumento: conta.documento };

const lerConta = async (id) => (id ? paraORegistro(await prisma.contaFinanceira.findUnique({ where: { id: String(id) }, select: LEITURA })) : null);
const codigoDe = (conta) => (conta ? numeroDaConta(conta.numero, conta.tipo) : "—");
const comNome = (conta) => (conta ? `${codigoDe(conta)} (${conta.nomeDaPessoa})` : "—");
const alvoDe = (conta) => (conta ? { tipo: "conta", id: conta.id, codigo: codigoDe(conta) } : null);
const marcasDe = (contas) => contas.flatMap((conta) => [marca("conta", codigoDe(conta)), marca("pedidoDeVenda", conta.pedido?.numeroDaVenda)]).filter(Boolean);
const recusou = (resultado) => resultado?.ok !== true;
const reais = (valor) => emDinheiro(Number(valor));
const quantas = (n, uma, varias) => `${n} ${n === 1 ? uma : varias}`;

/** Acao sobre UMA conta: o que mudou nela. `resumo(conta, resultado)` monta a frase; `depois(resultado)` acrescenta o detalhe. */
export function descritorDaConta(id, resumo, depois = () => null) {
  return {
    ler: () => lerConta(id),
    linha: async (resultado, antes) => {
      const conta = await lerConta(id);
      const diferenca = antes ? mudancas(antes, conta, CAMPOS) : null;
      const detalhe = recusou(resultado) ? null : depois(resultado);
      return {
        alvo: alvoDe(conta ?? antes),
        relacionados: marcasDe([conta ?? antes].filter(Boolean)),
        resumo: resumo(comNome(conta ?? antes), resultado),
        antes: diferenca?.antes ?? null,
        depois: diferenca || detalhe ? { ...diferenca?.depois, ...detalhe } : null,
      };
    },
  };
}

export const descritorDoRecebimento = (id) =>
  descritorDaConta(
    id,
    (conta, resultado) => (recusou(resultado) ? `Tentou receber a conta ${conta}` : `Recebeu ${reais(resultado.baixa.valor)} da conta ${conta}`),
    ({ baixa }) => ({ recebimento: { valor: baixa.valor, data: baixa.data, forma: baixa.forma, contaBancaria: baixa.contaBancaria } }),
  );

/** O lote e UMA linha, com a marca de todas as contas; as recusadas entram com o motivo. `ids` vazio (barrado) nao le nada. */
export function descritorDoLote(ids, pedidas = ids.length) {
  return {
    ler: () => prisma.contaFinanceira.findMany({ where: { id: { in: ids } }, select: LEITURA, orderBy: { numero: "asc" } }),
    linha: (resultado, antes) => {
      const contas = antes ?? [];
      const codigo = (id) => codigoDe(contas.find((conta) => conta.id === id));
      const recebidas = resultado?.recebidas ?? [];
      const recusadas = resultado?.recusadas ?? [];
      const fora = recusadas.length ? ` · ${quantas(recusadas.length, "recusada", "recusadas")}` : "";
      return {
        relacionados: marcasDe(contas),
        resumo: recebidas.length ? `Recebeu ${quantas(recebidas.length, "conta", "contas")} (${reais(resultado.total)})${fora}` : `Tentou receber ${quantas(pedidas, "conta", "contas")}`,
        depois: { recebidas: recebidas.map(({ id, valor }) => ({ conta: codigo(id), valor })), recusadas: recusadas.map(({ id, erro }) => ({ conta: codigo(id), erro })) },
      };
    },
  };
}

export function descritorDoDesfazer(baixaId) {
  return {
    ler: () => (baixaId ? prisma.baixaDeConta.findUnique({ where: { id: String(baixaId) }, select: { valor: true, data: true, forma: true, conta: { select: LEITURA } } }) : null),
    linha: (resultado, antes) => ({
      alvo: alvoDe(antes?.conta),
      relacionados: marcasDe([antes?.conta].filter(Boolean)),
      resumo: antes ? `${recusou(resultado) ? "Tentou desfazer" : "Desfez"} o recebimento de ${reais(antes.valor)} da conta ${comNome(antes.conta)}` : "Tentou desfazer um recebimento",
      antes: antes ? { valor: antes.valor, data: diaDe(antes.data), forma: antes.forma, status: antes.conta.status } : null,
      depois: recusou(resultado) ? null : { status: resultado.conta.status },
    }),
  };
}

export const DESCRITOR_DE_CRIAR = {
  linha: (resultado) => {
    if (recusou(resultado)) return { resumo: "Tentou criar conta a receber" };
    const { contas } = resultado;
    const [primeira] = contas;
    return {
      alvo: { tipo: "conta", id: primeira.id, codigo: primeira.codigo },
      relacionados: contas.map(({ codigo }) => marca("conta", codigo)),
      resumo: `Criou ${quantas(contas.length, "conta", "contas")} a receber de ${primeira.nomeDaPessoa} (${reais(contas.reduce((soma, { valor }) => soma + valor, 0))})`,
      depois: { descricao: primeira.descricao, forma: primeira.forma, parcelas: contas.map(({ codigo, valor, vencimento }) => ({ conta: codigo, valor, vencimento })) },
    };
  },
};

export function descritorDoAnexoExcluido(anexoId) {
  return {
    ler: async () => {
      if (!anexoId) return null;
      const daConta = await prisma.anexoDeConta.findUnique({ where: { id: String(anexoId) }, select: { tipo: true, nomeOriginal: true, conta: { select: LEITURA } } });
      if (daConta) return daConta;
      // O comprovante do clipe da parcela mora na venda.
      const daVenda = await prisma.anexoDaVenda.findUnique({ where: { id: String(anexoId) }, select: { nomeOriginal: true, parcela: true, pedidoId: true } });
      const conta = daVenda?.parcela && daVenda.pedidoId ? await prisma.contaFinanceira.findFirst({ where: { pedidoId: daVenda.pedidoId, parcela: daVenda.parcela, origem: "VENDA" }, select: LEITURA }) : null;
      return conta ? { tipo: "COMPROVANTE", nomeOriginal: daVenda.nomeOriginal, conta } : null;
    },
    linha: (resultado, antes) => ({
      alvo: alvoDe(antes?.conta),
      relacionados: marcasDe([antes?.conta].filter(Boolean)),
      resumo: `${recusou(resultado) ? "Tentou excluir" : "Excluiu"} um anexo da conta ${comNome(antes?.conta)}`,
      antes: antes ? { tipo: antes.tipo, nomeOriginal: antes.nomeOriginal } : null,
    }),
  };
}

export function descritorDaContaBancaria(dados) {
  return {
    ler: () => (dados?.id ? prisma.contaBancaria.findUnique({ where: { id: String(dados.id) }, select: { nome: true, ativa: true } }) : null),
    linha: (resultado, antes) => {
      const gravada = resultado?.contaBancaria ?? null;
      const diferenca = antes && gravada ? mudancas(antes, gravada, ["nome", "ativa"]) : null;
      return {
        resumo: `${recusou(resultado) ? "Tentou salvar" : "Salvou"} a conta bancária ${gravada?.nome ?? antes?.nome ?? ""}`.trim(),
        antes: diferenca?.antes ?? null,
        depois: diferenca?.depois ?? (antes || !gravada ? null : { nome: gravada.nome, ativa: gravada.ativa }),
      };
    },
  };
}

export const DESCRITOR_DA_CONFIG = {
  ler: lerConfigFinanceira,
  linha: (resultado, antes) => {
    const diferenca = resultado?.config ? mudancas(antes, resultado.config, ["repasseLI", "telegramHora", "desde"]) : null;
    return { resumo: recusou(resultado) ? "Tentou salvar a configuração do Financeiro" : "Salvou a configuração do Financeiro", ...diferenca };
  },
};
