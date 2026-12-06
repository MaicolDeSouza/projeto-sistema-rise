import { prisma } from "@/lib/db";

import { marca, mudancas } from "./regras";

/**
 * Os descritores do registro de atividades para as acoes de Produtos (`comAtividade(acao, descritor, trabalho)`): o que
 * ler antes, e como montar a linha depois. Ficam fora das acoes para elas so ganharem uma linha cada.
 */

// O que nao conta como "mudou" no Salvar: carimbos que todo Salvar troca.
const IGNORAR = new Set(["id", "criadoEm", "atualizadoEm"]);

const alvoDe = (produto, id = null) => (produto ? { tipo: "produto", id: produto.id ?? id, codigo: produto.sku } : id ? { tipo: "produto", id, codigo: null } : null);
const real = (valor) => (valor === null || valor === undefined || valor === "" ? "—" : String(valor));

async function produtoInteiro(id) {
  if (!id) return null;
  return prisma.produto.findUnique({ where: { id } });
}

const produtoCurto = (id) => (id ? prisma.produto.findUnique({ where: { id }, select: { id: true, sku: true, tituloBase: true } }) : null);

/** A copia do produto que vai ser excluido: o que o dono quer saber depois ("tinha estoque? estava anunciado?"). */
export function descritorDaExclusao(id) {
  return {
    ler: () =>
      prisma.produto.findUnique({
        where: { id },
        select: {
          id: true, sku: true, tituloBase: true, ean: true, estoque: true, precoVenda: true, custo: true, localizacao: true,
          fornecedores: { where: { padrao: true }, select: { codigo: true, precoCusto: true, fornecedor: { select: { nome: true } } } },
          anuncios: { select: { canal: true, idExterno: true, status: true } },
        },
      }),
    linha: (resultado, antes) => ({
      alvo: alvoDe(antes, id),
      resumo: resultado?.ok === false ? `Tentou excluir o produto ${real(antes?.sku)}` : `Excluiu o produto ${real(antes?.sku)} (${real(antes?.tituloBase)})`,
      antes: antes
        ? {
            sku: antes.sku, nome: antes.tituloBase, ean: antes.ean, estoque: antes.estoque, precoVenda: antes.precoVenda, custo: antes.custo,
            localizacao: antes.localizacao,
            fornecedorPadrao: antes.fornecedores[0] ? { nome: antes.fornecedores[0].fornecedor?.nome, codigo: antes.fornecedores[0].codigo, custo: antes.fornecedores[0].precoCusto } : null,
            anuncios: antes.anuncios,
          }
        : null,
    }),
  };
}

/**
 * Descritor das acoes que mudam campos do proprio produto (Salvar, preco, localizacao, estoque, conferido): le o produto
 * inteiro antes e depois e grava so o que mudou. `resumo(antes, depois, diferenca)` monta a frase.
 */
export function descritorDoProduto(id, resumo) {
  return {
    ler: () => produtoInteiro(id),
    linha: async (resultado, antes) => {
      const depois = (await produtoInteiro(id ?? resultado?.id)) ?? null;
      const campos = Object.keys(depois ?? antes ?? {}).filter((campo) => !IGNORAR.has(campo));
      const diferenca = antes ? mudancas(antes, depois, campos) : null;
      const base = depois ?? antes;
      return {
        alvo: alvoDe(base, id ?? resultado?.id ?? null),
        // SKU trocado: o codigo antigo continua achando a historia do produto.
        relacionados: [marca("produto", antes?.sku), marca("produto", depois?.sku)].filter(Boolean),
        resumo: resumo({ antes, depois, diferenca, resultado }),
        antes: diferenca?.antes ?? null,
        depois: diferenca?.depois ?? (antes ? null : depois ? { sku: depois.sku, nome: depois.tituloBase, precoVenda: depois.precoVenda, estoque: depois.estoque } : null),
      };
    },
  };
}

/** Acao sobre o produto que fala com fora (Bling, Loja Integrada, "nao anunciar"): grava o que a acao devolveu. */
export function descritorSimples(id, resumo, depois = (resultado) => resultado) {
  return {
    ler: () => produtoCurto(id),
    linha: (resultado, antes) => ({ alvo: alvoDe(antes, id), resumo: resumo(antes?.sku ?? "—", resultado), depois: resultado ? depois(resultado) : null }),
  };
}

/** Remover arquivo e trocar a foto principal: o arquivo e o produto dele. */
export function descritorDoArquivo(arquivoId, resumo) {
  return {
    ler: () => prisma.produtoArquivo.findUnique({ where: { id: arquivoId }, select: { tipo: true, arquivo: true, nomeOriginal: true, principal: true, produto: { select: { id: true, sku: true } } } }),
    linha: (resultado, antes) => ({
      alvo: alvoDe(antes?.produto),
      resumo: resumo(antes?.produto?.sku ?? "—", antes),
      antes: antes ? { tipo: antes.tipo, arquivo: antes.arquivo, nomeOriginal: antes.nomeOriginal, principal: antes.principal } : null,
    }),
  };
}

const LEITURA_DO_FORNECEDOR = { codigo: true, precoCusto: true, precoFornecedor: true, padrao: true, fator: true, fornecedor: { select: { nome: true } }, produto: { select: { id: true, sku: true } } };
const comoFornecedor = (v) => (v ? { fornecedor: v.fornecedor?.nome, codigo: v.codigo, precoFornecedor: v.precoFornecedor, custo: v.precoCusto, padrao: v.padrao, fator: v.fator } : null);

/** Os vinculos de fornecedor do produto (salvar, padrao, remover): o vinculo antes e depois. */
export function descritorDoFornecedor({ produtoId = null, vinculoId = null }, verbo) {
  const ler = () => (vinculoId ? prisma.produtoFornecedor.findUnique({ where: { id: vinculoId }, select: LEITURA_DO_FORNECEDOR }) : null);
  return {
    ler,
    linha: async (resultado, antes) => {
      const depois = verbo === "remover" ? null : await (vinculoId ? ler() : prisma.produtoFornecedor.findFirst({ where: { produtoId }, orderBy: { atualizadoEm: "desc" }, select: LEITURA_DO_FORNECEDOR }));
      const produto = antes?.produto ?? depois?.produto ?? (await produtoCurto(produtoId));
      const nome = antes?.fornecedor?.nome ?? depois?.fornecedor?.nome ?? "—";
      const frase = { salvar: "Salvou o fornecedor", padrao: "Marcou como padrão o fornecedor", remover: "Removeu o fornecedor" }[verbo];
      const diferenca = antes && depois ? mudancas(comoFornecedor(antes), comoFornecedor(depois), Object.keys(comoFornecedor(depois))) : null;
      return {
        alvo: alvoDe(produto, produtoId),
        resumo: `${frase} ${nome} do ${produto?.sku ?? "—"}`,
        antes: diferenca?.antes ?? comoFornecedor(antes),
        depois: diferenca?.depois ?? comoFornecedor(depois),
      };
    },
  };
}

const LEITURA_DO_CONCORRENTE = {
  fonteManual: true, nomeManual: true, codigoManual: true, precoManual: true, linkManual: true,
  produtoColetado: { select: { nome: true, fonte: { select: { nome: true } } } },
  produto: { select: { id: true, sku: true } },
};
const comoConcorrente = (v) => (v ? { loja: v.produtoColetado?.fonte?.nome ?? v.fonteManual, nome: v.produtoColetado?.nome ?? v.nomeManual, codigo: v.codigoManual, preco: v.precoManual, link: v.linkManual } : null);

/** Os vinculos de concorrente do produto (salvar, remover). */
export function descritorDoConcorrente({ produtoId = null, vinculoId = null }, verbo) {
  const ler = () => (vinculoId ? prisma.produtoConcorrente.findUnique({ where: { id: vinculoId }, select: LEITURA_DO_CONCORRENTE }) : null);
  return {
    ler,
    linha: async (resultado, antes) => {
      const depois = verbo === "remover" ? null : await (vinculoId ? ler() : prisma.produtoConcorrente.findFirst({ where: { produtoId }, orderBy: { atualizadoEm: "desc" }, select: LEITURA_DO_CONCORRENTE }));
      const produto = antes?.produto ?? depois?.produto ?? (await produtoCurto(produtoId));
      const loja = comoConcorrente(antes ?? depois)?.loja ?? "—";
      return {
        alvo: alvoDe(produto, produtoId),
        resumo: `${verbo === "remover" ? "Removeu" : "Salvou"} o concorrente ${loja} do ${produto?.sku ?? "—"}`,
        antes: comoConcorrente(antes),
        depois: comoConcorrente(depois),
      };
    },
  };
}
