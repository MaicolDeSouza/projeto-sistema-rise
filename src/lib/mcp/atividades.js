import { z } from "zod";

import { listarAtividades } from "@/lib/atividades/banco";
import { TIPOS, dataEmSP, marca, rotuloDaAcao } from "@/lib/atividades/regras";
import { numeroDoPedido } from "@/lib/compras/regras";
import { numeroDaContaAPagar } from "@/lib/financeiro/pagar/regras";
import { numeroDaConta, numeroDigitado } from "@/lib/financeiro/regras";
import { ErroDeFerramenta } from "@/lib/riseAi/ferramentas/erro";
import { mascararDadosPessoais } from "@/lib/riseAi/mascarar";

import { resumoDaChamada } from "./consultas.js";

/**
 * O registro de atividades no MCP (spec 2026-12-06): toda ferramenta que GRAVA vira uma linha (o "Pelo Claude" da
 * historia do produto), e `consultarAtividades` conta a historia ao dono pelo chat.
 *
 * A previa dos dois passos nao vira linha: nada mudou, e o registro e do que aconteceu. As leituras e a anotacao da
 * duvida ja ficam na ChamadaMcp.
 */

const PRODUTO_DIRETO = ["sku", "codigo"];
const PRODUTO_EM_LISTA = ["skus", "codigos"];
const ehCodigo = (valor) => typeof valor === "string" || typeof valor === "number";

function codigosDeProduto(argumentos) {
  const codigos = [];
  for (const chave of PRODUTO_DIRETO) if (ehCodigo(argumentos?.[chave])) codigos.push(argumentos[chave]);
  for (const chave of PRODUTO_EM_LISTA) if (Array.isArray(argumentos?.[chave])) codigos.push(...argumentos[chave]);
  if (Array.isArray(argumentos?.itens)) for (const item of argumentos.itens) codigos.push(item?.sku ?? item?.codigo);
  return codigos.filter(ehCodigo);
}

/*
 * O pedido: as ferramentas de pedido recebem `pedido` (o codigo PC-0012 ou o numero do canal/Bling). As de proposta
 * recebem `numero`, que e o da PROPOSTA (o pedido de venda dela ainda nem existe) e por isso ficam de fora. O pedido de
 * compra recem-criado so vem na resposta (montarPedidoDeCompra).
 */
function pedidos(nome, argumentos, resultado) {
  // Na conta a pagar o pedido e o de compra: `contasAPagar` o marca.
  if (/Proposta|ContaAPagar/.test(nome)) return [];
  if (/^(ligarNotaAoPedido|desfazerLigacaoDaNota)$/.test(nome)) return [resultado?.resultado?.pedido ?? argumentos?.pedido].map((codigo) => marca("pedidoDeCompra", codigo));
  if (/PedidoDeCompra/.test(nome)) return [argumentos?.pedido, resultado?.resultado?.pedido?.codigo].map((codigo) => marca("pedidoDeCompra", codigo));
  if (ehCodigo(argumentos?.pedido)) return [marca("pedidoDeVenda", argumentos.pedido)];
  return [];
}

/*
 * A conta a receber: o codigo vem da resposta (desfazerRecebimento so recebe o id do recebimento); na recusa nao ha
 * resposta, e vale o que a pessoa digitou. A venda da conta entra junto, como nas acoes da tela.
 */
function contas(nome, argumentos, resultado) {
  if (!/ContaAReceber|^receberContas?$|^desfazerRecebimento$|^anotarCobranca$/.test(nome)) return [];
  const dados = resultado?.resultado;
  const digitado = numeroDigitado(argumentos?.conta);
  const codigos = dados?.codigos ?? [dados?.conta ?? (digitado && numeroDaConta(digitado))];
  const digitados = [argumentos?.contas ?? []].flat().map((conta) => numeroDigitado(conta)).filter(Boolean);
  const doLote = dados ? [] : digitados.map((numero) => numeroDaConta(numero));
  return [...[...codigos, ...doLote].map((codigo) => marca("conta", codigo)), ...[dados?.venda, ...(dados?.vendas ?? [])].map((venda) => marca("pedidoDeVenda", venda))];
}

const numeroDepoisDe = (letras, texto) => Number(new RegExp(`^(?:${letras})?[\\s-]*(\\d{1,9})$`, "i").exec(String(texto ?? "").trim())?.[1]) || null;

/** A conta a pagar, no mesmo molde: da resposta e, na recusa, do que a pessoa digitou. O pedido de compra dela entra junto. */
function contasAPagar(nome, argumentos, resultado) {
  if (!/Conta(s)?APagar|^pagarContas?$|^desfazerPagamento$|^ajustarFatura$/.test(nome)) return [];
  const dados = resultado?.resultado;
  const digitados = (letras, numeroDe, ...textos) => textos.flat().map((texto) => numeroDepoisDe(letras, texto)).filter(Boolean).map(numeroDe);
  const codigos = dados ? [dados.codigos ?? dados.conta].flat() : digitados("cp", numeroDaContaAPagar, argumentos?.conta, argumentos?.contas ?? []);
  const dosPedidos = dados ? [dados.pedido, dados.pedidos ?? []].flat() : digitados("pc", numeroDoPedido, argumentos?.pedido);
  return [...codigos.map((codigo) => marca("conta", codigo)), ...dosPedidos.map((codigo) => marca("pedidoDeCompra", codigo))];
}

// O codigo do anuncio do ML tem 10 digitos depois do MLB, e um deles pode passar por telefone: "MLB(79) ****-**44".
// So o codigo inteiro e sozinho: partido no meio, um e-mail com "mlb12..." escaparia da mascara.
const CODIGO_DO_ML = /((?<![\w.+-])MLB\d{9,12}(?![\w@]))/i;

/** Mascara o dado pessoal de uma frase sem tocar nos codigos do ML (nos pedacos impares do `split` ficam os codigos). */
const mascararFrase = (frase) =>
  String(frase)
    .split(CODIGO_DO_ML)
    .map((pedaco, i) => (i % 2 ? pedaco : mascararDadosPessoais(pedaco).texto))
    .join("");

/**
 * A linha de uma chamada do MCP, ou null quando ela nao muda nada.
 * @param {{ nome: string, argumentos: object, resultado: { ok: boolean, erro?: string, resultado?: any }, gravadora: boolean, temConfirmo: boolean }} chamada
 */
export function atividadeDaChamadaMcp({ nome, argumentos, resultado, gravadora, temConfirmo }) {
  if (!gravadora || nome === "anotarDuvida") return null;
  if (temConfirmo && argumentos?.confirmo !== true) return null;
  const relacionados = [...codigosDeProduto(argumentos).map((codigo) => marca("produto", codigo)), ...pedidos(nome, argumentos, resultado), ...contas(nome, argumentos, resultado), ...contasAPagar(nome, argumentos, resultado)].filter(Boolean);
  return {
    acao: `mcp.${nome}`,
    origem: "mcp",
    // Falha do proprio Rise (nao a regra da ferramenta recusando) e "erro", como na tela: o dono le o recusado como erro da pessoa.
    resultado: resultado?.ok ? "ok" : resultado?.interno ? "erro" : "recusado",
    // Frases montadas com o que a pessoa digitou (o CPF no lugar do nome): o registro fica um ano. A mascara so pega numero
    // que passa na conferencia, mas um id comprido pode passar por acaso: o do ML e protegido; o do Bling (279...) nao.
    mensagem: resultado?.ok || !resultado?.erro ? null : mascararFrase(resultado.erro),
    relacionados: [...new Set(relacionados)],
    resumo: mascararFrase(`Pelo Claude: ${resumoDaChamada(nome, argumentos)}`),
    depois: argumentos ?? null,
  };
}

const LEITURA = { readOnlyHint: true, destructiveHint: false, openWorldHint: false };

async function consultarAtividades({ codigo, tipo, login, acao, resultado, de, ate, limite = 100 }, { pode }) {
  if (typeof pode !== "function" || !pode("tela.configuracoes.usuarios", "ver")) throw new ErroDeFerramenta("Só o Administrador consulta as atividades.");
  const lista = await listarAtividades({ codigo, tipo, login, acao, resultado, de, ate, porPagina: limite, direcao: "asc" });
  return {
    total: lista.total,
    linhas: lista.linhas.map((linha) => ({
      quando: dataEmSP(linha.quando),
      quem: linha.nome,
      origem: linha.origem,
      acao: rotuloDaAcao(linha.acao),
      codigo: linha.alvoCodigo,
      resumo: linha.resumo,
      resultado: linha.resultado,
      mensagem: linha.mensagem,
      antes: linha.antes,
      depois: linha.depois,
    })),
  };
}

const DIA = z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/);

export const FERRAMENTAS_DE_ATIVIDADES = [
  {
    nome: "consultarAtividades",
    descricao: [
      "O registro de atividades do Rise: quem fez o quê, quando e o que mudou (excluir, salvar, preço, estoque, Bling, Loja Integrada, e o que o Claude gravou), na ordem em que aconteceu, com o dia e a hora de Brasília.",
      "Use para perguntas como 'o produto 101001 foi excluído, o que aconteceu?': chame com codigo e conte o fluxo em ordem, com quem, dia e hora.",
      "Recusado = a pessoa tentou e o Rise não deixou (a mensagem diz por quê); erro = falhou no meio. Só o Administrador consulta.",
    ].join(" "),
    esquema: z.object({
      codigo: z.string().trim().min(1).max(60).optional().describe("O código do produto, do pedido de venda ou de compra (acha também pelo código antigo, se o SKU mudou)"),
      tipo: z.enum(TIPOS).optional().describe("Limita o código a um tipo"),
      login: z.string().trim().max(60).optional().describe("Só as de uma pessoa (o login dela)"),
      acao: z.string().trim().max(80).optional().describe('Só uma ação, ex.: "produto.excluir"'),
      resultado: z.enum(["ok", "recusado", "erro"]).optional(),
      de: DIA.optional().describe("AAAA-MM-DD, desde o começo desse dia"),
      ate: DIA.optional().describe("AAAA-MM-DD, até o fim desse dia"),
      limite: z.number().int().min(1).max(300).optional().describe("Quantas devolver (padrão 100). O total vem junto"),
    }),
    anotacoes: LEITURA,
    executar: consultarAtividades,
  },
];
