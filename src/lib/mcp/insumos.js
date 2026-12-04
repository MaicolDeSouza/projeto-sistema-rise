import { z } from "zod";

import { listarInsumos as listarInsumosDoRise } from "@/lib/insumos/lista";
import { ROTULO_DO_TIPO } from "@/lib/insumos/regras";

import { LEITURA, exigir } from "./doisPassos.js";

/**
 * Os insumos pelo MCP (pedido do dono em 04/12/2026: "veja se tem necessidade de acrescentar alguma coisa no mcp"): a lista
 * de Estoque > Insumos, pela MESMA funcao da tela e com o acesso dela. Insumo (saquinho, etiqueta, ribbon, caixa de envio)
 * e material da operacao: so existe no Rise, entao esta ferramenta so le o banco. O ajuste de estoque do insumo e o
 * `ajustarEstoque` de sempre (`produtoRapido.js`), que nele grava so no Rise; a reposicao e a de Compras
 * (`produtosAbaixoDoMinimo` traz o insumo marcado). "Troquei o ribbon" fica so na tela: e um gesto de quem esta na
 * impressora, com Desfazer ao lado.
 */

export async function listarInsumos({ termos, soAbaixoDoMinimo, limite = 50 }, { pode }) {
  exigir(pode, "tela.estoque.insumos", "ver", "ver os insumos (precisa da tela Estoque > Insumos)");
  // Sao dezenas de linhas: le todas (a lista ja vem com quem esta acabando primeiro) e corta aqui, para o total ser o do filtro.
  const { linhas } = await listarInsumosDoRise({ busca: termos, porPagina: Number.MAX_SAFE_INTEGER });
  const escolhidas = soAbaixoDoMinimo ? linhas.filter((linha) => linha.abaixo) : linhas;
  return {
    total: escolhidas.length,
    insumos: escolhidas.slice(0, limite).map((linha) => ({
      sku: linha.sku,
      nome: linha.nome,
      tipo: ROTULO_DO_TIPO[linha.tipo] ?? ROTULO_DO_TIPO.OUTRO,
      estoque: linha.estoque,
      // Campo sem valor nao vem: "minimo: null" leria como minimo zero.
      ...(linha.minimo === null ? {} : { minimo: linha.minimo }),
      aCaminho: linha.aCaminho,
      abaixoDoMinimo: linha.abaixo,
      ...(linha.resto === null ? {} : { restoDoRolo: linha.resto }),
      ...(linha.link ? { linkDeCompra: linha.link } : {}),
      ...(linha.ativo ? {} : { inativo: true }),
    })),
  };
}

export const FERRAMENTAS_DE_INSUMOS = [
  {
    nome: "listarInsumos",
    descricao: [
      "Lista os insumos: os materiais que a loja USA e não vende (saquinhos zip, etiquetas de estoque e de envio, ribbon, caixas de envio).",
      "Traz o estoque, o mínimo, o que está a caminho em pedidos de compra enviados, se está abaixo do mínimo (abaixoDoMinimo), o resto do rolo do ribbon em % (restoDoRolo) e o link de compra do fornecedor padrão. Quem está acabando vem primeiro.",
      "Insumo só existe no Rise: não tem anúncio, não vai ao Bling nem à loja. Para dar entrada ou acertar o saldo use ajustarEstoque (no insumo ele grava só no Rise); para comprar, o pedido de compra de sempre.",
    ].join(" "),
    esquema: z.object({
      termos: z.string().trim().max(120).optional().describe("Palavras do nome ou do código (todas exigidas); vazio = todos"),
      soAbaixoDoMinimo: z.boolean().optional().describe("true = só os que estão abaixo do mínimo (o que precisa comprar)"),
      limite: z.number().int().min(1).max(200).optional().describe("Quantos devolver (padrão 50). O total vem junto"),
    }),
    anotacoes: LEITURA,
    executar: listarInsumos,
  },
];
