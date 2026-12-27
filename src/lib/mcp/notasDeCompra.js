import { z } from "zod";

import { buscarPedidosParaNota, desfazerLigacao, lerNota, ligarNota, listarNotas, marcarSemPedido, semValores } from "@/lib/compras/sefaz/banco";
import { situacaoDaLeitura } from "@/lib/compras/sefaz/leitura";
import { numeroDoPedido } from "@/lib/compras/regras";
import { prisma } from "@/lib/db";
import { RESTRITO } from "@/lib/riseAi/busca";

import { acharPedido } from "./compras.js";
import { CONFIRMO, ESCRITA, LEITURA, exigir, exigirOk, previa } from "./doisPassos.js";

/**
 * Compras › Notas fiscais pelo MCP, com o acesso e as funcoes da tela. O "Ler agora" fica de fora de proposito: a SEFAZ
 * bloqueia o CNPJ por 1 hora quando a consulta se repete, e uma conversa pode repetir.
 */

const TELA = "tela.compras.pedidos";
const SITUACAO = { PENDENTE: "Sem pedido", LIGADA: "Ligada a pedido", SEM_PEDIDO: "Não é de pedido" };
const COMO = { NUMERO_ML: "pelo número da compra do Mercado Livre", VALOR: "pelo valor e pela data", ANEXO: "já estava anexada no pedido", MANUAL: "à mão" };

const BASE_PUBLICA = () => process.env.APP_URL_PUBLICA || "https://rise.4hobby.com.br";

function paraConversa(nota, pode, { comItens = false } = {}) {
  const veCusto = pode("dado.custo", "ver");
  const vista = veCusto ? nota : semValores(nota);
  return {
    nota: nota.numero,
    chave: nota.chave,
    emitente: nota.emitenteNome,
    cnpj: nota.emitenteCnpj,
    emitidaEm: nota.emitidaEm,
    valor: veCusto ? nota.valorTotal : RESTRITO,
    situacao: SITUACAO[nota.situacao],
    pedido: nota.pedido?.codigo ?? null,
    ...(nota.pedido ? { comoLigou: COMO[nota.ligadaPor] ?? null } : {}),
    ...(nota.sugestao ? { sugestaoDePedido: nota.sugestao.codigo } : {}),
    // O PDF traz os precos: so para quem ve custo. O endereco pede o login do Rise.
    ...(veCusto && nota.temXml ? { pdf: `${BASE_PUBLICA()}/api/compras/notas-recebidas/${nota.id}/pdf` } : {}),
    ...(nota.canceladaEm ? { cancelada: true } : {}),
    ...(nota.temXml ? {} : { aviso: "Só o resumo: o XML ainda não chegou da SEFAZ." }),
    ...(comItens ? { itens: veCusto ? vista.itens : vista.itens.map((item) => ({ ...item, valorUnitario: RESTRITO, total: RESTRITO })) } : {}),
  };
}

async function listarNotasDeCompra({ situacao = "todas", termos, limite = 25 }, { pode }) {
  exigir(pode, TELA, "ver", "ver as notas de compra");
  const [{ linhas, total, contagens }, leitura] = await Promise.all([listarNotas({ situacao, busca: termos, porPagina: limite }), situacaoDaLeitura()]);
  return { total, semPedido: contagens.pendentes, ligadas: contagens.ligadas, naoEDePedido: contagens.sem, ultimaLeitura: leitura.lidaEm, ultimoProblema: leitura.ultimoErro, notas: linhas.map((nota) => paraConversa(nota, pode)) };
}

async function lerNotaDeCompra({ nota }, { pode }) {
  exigir(pode, TELA, "ver", "ver as notas de compra");
  return paraConversa(exigirOk(await lerNota(nota)).nota, pode, { comItens: true });
}

const quem = (usuario) => ({ login: usuario, origem: "mcp" });

async function ligarNotaAoPedido({ nota: referencia, pedido, confirmo }, { pode, usuario }) {
  exigir(pode, TELA, "editar", "ligar notas a pedidos");
  const { nota } = exigirOk(await lerNota(referencia));
  const pedidoId = await acharPedido(pedido);
  const { numero } = await prisma.pedidoDeCompra.findUnique({ where: { id: pedidoId }, select: { numero: true } });
  const codigo = numeroDoPedido(numero);
  if (confirmo !== true) {
    const [doPedido] = await buscarPedidosParaNota(codigo);
    const total = doPedido?.total ?? null;
    return previa({
      nota: paraConversa(nota, pode),
      pedido: { codigo, fornecedor: doPedido?.fornecedor ?? null, total: pode("dado.custo", "ver") ? total : RESTRITO },
      vaiFazer: `Anexar a NF ${nota.numero} no ${codigo}.`,
    });
  }
  exigirOk(await ligarNota(nota.id, pedidoId, quem(usuario)));
  return { gravado: true, nota: nota.numero, pedido: codigo };
}

async function desfazerLigacaoDaNota({ nota: referencia, confirmo }, { pode, usuario }) {
  exigir(pode, TELA, "editar", "desfazer a ligação de notas");
  const { nota } = exigirOk(await lerNota(referencia));
  if (nota.situacao !== "LIGADA") exigirOk({ ok: false, erro: "Esta nota não está ligada a um pedido." });
  if (confirmo !== true) return previa({ nota: paraConversa(nota, pode), vaiFazer: `Tirar a NF ${nota.numero} do ${nota.pedido?.codigo}. Ela volta para Sem pedido e o Rise não a liga de novo sozinho.` });
  exigirOk(await desfazerLigacao(nota.id, quem(usuario)));
  return { gravado: true, nota: nota.numero, pedido: nota.pedido?.codigo ?? null };
}

async function marcarNotaSemPedido({ nota: referencia, semPedido = true, confirmo }, { pode, usuario }) {
  exigir(pode, TELA, "editar", "marcar notas");
  const { nota } = exigirOk(await lerNota(referencia));
  if (confirmo !== true) return previa({ nota: paraConversa(nota, pode), vaiFazer: semPedido ? `Marcar a NF ${nota.numero} como "Não é de pedido".` : `Voltar a NF ${nota.numero} para "Sem pedido".` });
  exigirOk(await marcarSemPedido(nota.id, semPedido, quem(usuario)));
  return { gravado: true, nota: nota.numero, situacao: semPedido ? SITUACAO.SEM_PEDIDO : SITUACAO.PENDENTE };
}

const NOTA = z.string().trim().min(1).max(60).describe("Número da nota (ex.: 133084) ou a chave de acesso de 44 dígitos");
const PEDIDO = z.string().trim().min(1).max(40).describe("Pedido de compra (ex.: PC-0075)");

export const FERRAMENTAS_DE_NOTAS_DE_COMPRA_LEITURA = [
  {
    nome: "listarNotasDeCompra",
    descricao: "Lista as notas fiscais que os fornecedores emitiram contra o CNPJ da loja (lidas da SEFAZ uma vez por dia), da mais nova à mais antiga, com emitente, valor, o pedido de compra em que está ou a sugestão de pedido, e quando foi a última leitura.",
    esquema: z.object({
      situacao: z.enum(["pendentes", "ligadas", "sem", "todas"]).optional().describe("pendentes = sem pedido; ligadas; sem = marcadas como não sendo de pedido; vazio = todas"),
      termos: z.string().trim().max(120).optional().describe("Número da nota, emitente, CNPJ, chave ou pedido (PC-0075)"),
      limite: z.number().int().min(1).max(100).optional().describe("Quantas devolver (padrão 25)"),
    }),
    anotacoes: LEITURA,
    executar: listarNotasDeCompra,
  },
  { nome: "lerNotaDeCompra", descricao: "Lê uma nota fiscal de compra recebida da SEFAZ, com os itens (código, produto, NCM, quantidade e valores), o pedido em que está ou a sugestão e o link do PDF (DANFE), que abre com o login do Rise.", esquema: z.object({ nota: NOTA }), anotacoes: LEITURA, executar: lerNotaDeCompra },
];

export const FERRAMENTAS_DE_NOTAS_DE_COMPRA_ESCRITA = [
  {
    nome: "ligarNotaAoPedido",
    descricao: "Anexa uma nota recebida da SEFAZ num pedido de compra. Dois passos: sem confirmo devolve a prévia com a nota e o pedido; com confirmo: true grava. Só quando a pessoa pedir. Tem volta: desfazerLigacaoDaNota.",
    esquema: z.object({ nota: NOTA, pedido: PEDIDO, confirmo: CONFIRMO }),
    anotacoes: ESCRITA,
    executar: ligarNotaAoPedido,
  },
  {
    nome: "desfazerLigacaoDaNota",
    descricao: "Tira uma nota recebida da SEFAZ do pedido de compra em que está; ela volta para Sem pedido e o Rise não a liga de novo sozinho. Dois passos: sem confirmo devolve a prévia; com confirmo: true desfaz. Só quando a pessoa pedir.",
    esquema: z.object({ nota: NOTA, confirmo: CONFIRMO }),
    anotacoes: ESCRITA,
    executar: desfazerLigacaoDaNota,
  },
  {
    nome: "marcarNotaSemPedido",
    descricao: "Marca uma nota como não sendo de pedido de compra (frete, material de escritório, serviço), ou a devolve para Sem pedido com semPedido: false. Dois passos: sem confirmo devolve a prévia; com confirmo: true grava. Só quando a pessoa pedir.",
    esquema: z.object({ nota: NOTA, semPedido: z.boolean().optional().describe("false = desfazer a marca"), confirmo: CONFIRMO }),
    anotacoes: ESCRITA,
    executar: marcarNotaSemPedido,
  },
];
