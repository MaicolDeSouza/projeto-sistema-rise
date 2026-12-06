"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { prisma } from "@/lib/db";
import { negarSemAcesso, podeAgora } from "@/lib/acessos/servidor";
import { PARCEIROS } from "@/lib/cadastros";
import { recursoDaSecao } from "@/lib/secoesDeCadastros";
import {
  cnpjOpcional,
  decimal,
  ehUrlSegura,
  errosPorCampo,
  exigirCnpjSalvoEstrangeiro,
  lerCampos,
  marcado,
  opcional,
} from "@/lib/validacao";

/**
 * Acoes da secao Cadastros (fornecedores, concorrentes, transportadoras e
 * marcas). Clientes tem as suas em `acoes-clientes.js`.
 *
 * Este arquivo so exporta funcao assincrona: num modulo "use server", uma
 * constante exportada faz o Next recusar o modulo inteiro.
 *
 * Tudo aqui grava so no banco local — nenhuma chamada a marketplace ou ERP.
 */

const site = opcional(z.string().refine(ehUrlSegura, "Informe um endereço http ou https."));

const BaseSchema = z.object({
  nome: z.string().min(1, "Informe o nome."),
  site,
  telefone: opcional(z.string()),
  email: opcional(z.string().email("Informe um e-mail válido.")),
  observacoes: opcional(z.string()),
});

const prazoEntregaDias = opcional(
  z.coerce
    .number({ message: "Informe um número válido." })
    .int("Use um número inteiro.")
    .min(0, "Não pode ser negativo."),
);

// CNPJ obrigatorio, salvo fornecedor estrangeiro: so o nome vale para quem nao tem.
const FornecedorSchema = exigirCnpjSalvoEstrangeiro(
  BaseSchema.extend({
    fonteId: opcional(z.string()),
    cnpj: cnpjOpcional(),
    estrangeiro: marcado(),
    contato: opcional(z.string()),
    prazoEntregaDias,
    condicoesPagamento: opcional(z.string()),
    pedidoMinimo: decimal(),
    // Lista em moeda estrangeira (NexMind, 04/11/2026): a moeda e o fator de importacao (frete + impostos). Ausente =
    // lista em reais e sem fator.
    moedaLista: z.preprocess((valor) => (valor === "USD" ? "USD" : "BRL"), z.enum(["BRL", "USD"])),
    fatorImportacao: opcional(
      z.coerce.number({ message: "Informe um número válido." }).min(1, "Use 1 ou mais (1 = sem acréscimo).").max(20, "Fator alto demais."),
    ),
  }),
);

// Concorrente nao tem os campos de negociacao: nao se compra dele. O zod
// descarta o que nao esta no schema, entao um POST com "cnpj" nao grava nada.
const ConcorrenteSchema = BaseSchema.extend({ fonteId: opcional(z.string()) });

// A transportadora NAO esta aqui: ganhou formulario em abas e a acao propria em
// `acoes-transportadoras.js`.
const ESQUEMAS = {
  fornecedores: FornecedorSchema,
  concorrentes: ConcorrenteSchema,
};

/**
 * Cadastro simples de nome + observacao (marca). Marca e sempre em MAIUSCULAS,
 * como o campo Marca do produto (pedido do dono em 16/09/2026). O parametro
 * `maiusculas` sobrou de quando a condicao de pagamento (que mantinha o que foi
 * escrito) usava o mesmo esquema.
 */
const cadastroSimples = (mensagem, maiusculas) =>
  z.object({
    nome: z
      .string()
      .trim()
      .min(1, mensagem)
      .transform((valor) => (maiusculas ? valor.toLocaleUpperCase("pt-BR") : valor)),
    observacoes: opcional(z.string().trim()),
  });

const MarcaSchema = cadastroSimples("Informe o nome da marca.", true);

/**
 * Cada secao e uma rota (`/cadastros/fornecedores`, `/marcas`...). Revalidar so
 * "/cadastros" atingiria so a raiz (a pagina dos cartoes); o tipo "layout" cobre
 * tudo o que vive embaixo dela.
 */
function revalidarCadastros() {
  revalidatePath("/cadastros", "layout");
}

/** Opcoes da mesma lista "Fonte de coleta" do cadastro completo. */
export async function fontesParaCadastroRapidoFornecedor() {
  if (!(await podeAgora("tela.cadastros.fornecedores", "editar"))) return [];
  return prisma.fonteColeta.findMany({
    where: { tipo: "FORNECEDOR" },
    orderBy: { nome: "asc" },
    select: { id: true, nome: true, dominio: true },
  });
}

export async function fontesParaCadastroRapidoConcorrente() {
  if (!(await podeAgora("tela.cadastros.concorrentes", "editar"))) return [];
  return prisma.fonteColeta.findMany({
    where: { tipo: { in: ["CONCORRENTE", "OUTRO"] } },
    orderBy: { nome: "asc" },
    select: { id: true, nome: true, dominio: true },
  });
}

// ---------------------------------------------------------------------------
// Fornecedores, concorrentes e transportadoras
// ---------------------------------------------------------------------------

/**
 * Cria (`id` nulo) ou atualiza um fornecedor, concorrente ou transportadora.
 * `slug` e o trecho da URL.
 */
/** A moeda ou o fator de importacao do fornecedor mudou? (`Decimal` do Prisma compara pelo numero.) */
function mudouOCambio(antes, depois) {
  const fator = (valor) => (valor === null || valor === undefined ? null : Number(valor));
  return antes.moedaLista !== depois.moedaLista || fator(antes.fatorImportacao) !== fator(depois.fatorImportacao);
}

/**
 * O fator de importacao so entra quando a lista e lida (`cambioDoFornecedor` em coleta/coletar.js), e salvar o
 * fornecedor nao relia nada: a NexMind foi de 2,2 para 3,2 e os custos ficaram no 2,2 (pedido do dono em 06/12/2026,
 * Opcao 1). Agora a troca da moeda ou do fator poe a lista dele na fila; a gravacao refaz o custo dos vinculos e os
 * rascunhos de compra (`atualizarCustosDosVinculos`). So a fonte com LISTA enviada, que se rele em segundos: a de site
 * seria uma varredura de horas disparada por um Salvar, e fica para a proxima varredura dela.
 *
 * @returns {Promise<boolean>} se a lista foi posta na fila
 */
async function relerListaDoFornecedor(fornecedor) {
  try {
    const fonte = await prisma.fonteColeta.findFirst({
      where: {
        tipo: "FORNECEDOR",
        ativa: true,
        ...(fornecedor.fonteId
          ? { id: fornecedor.fonteId }
          : { nome: { equals: fornecedor.nome, mode: "insensitive" } }),
      },
      select: { id: true, nome: true, listaArquivos: true },
    });
    if (!fonte || !(fonte.listaArquivos?.length > 0)) return false;
    const { enfileirar } = await import("@/lib/coleta/fila");
    return (await enfileirar([fonte])) > 0;
  } catch (erro) {
    // O cadastro ja foi salvo; a releitura e um extra e nunca desfaz o Salvar.
    console.error("[cadastros] releitura da lista do fornecedor:", erro?.message ?? erro);
    return false;
  }
}

export async function salvarParceiro(slug, id, _anterior, formData) {
  // O recurso sai do tipo da URL; tipo desconhecido cai no bloco inteiro e, logo abaixo, em "Cadastro desconhecido".
  const negado = await negarSemAcesso(recursoDaSecao(slug) ?? "tela.cadastros", "editar");
  if (negado) return negado;
  const config = PARCEIROS[slug];
  if (!config || !ESQUEMAS[slug]) return { ok: false, erro: "Cadastro desconhecido." };

  const analise = ESQUEMAS[slug].safeParse(lerCampos(formData));
  if (!analise.success) return { ok: false, erros: errosPorCampo(analise) };

  const dados = { ...analise.data, ativo: formData.get("ativo") === "on" };

  // A tela so oferece fontes do mesmo tipo, mas o valor vem do navegador.
  if (dados.fonteId) {
    const fonte = await prisma.fonteColeta.findUnique({
      where: { id: dados.fonteId },
      select: { tipo: true },
    });
    if (!fonte || !config.tiposDeFonte.includes(fonte.tipo)) {
      return { ok: false, erros: { fonteId: `Escolha uma fonte de ${config.singular}.` } };
    }
  }

  const modelo = prisma[config.modelo];

  try {
    if ((slug === "fornecedores" || slug === "concorrentes") && !id) {
      const existente = await modelo.findFirst({
        where: { nome: { equals: dados.nome, mode: "insensitive" } },
        select: { id: true },
      });
      if (existente) return { ok: false, erros: { nome: `Este ${config.singular} já está cadastrado. Selecione-o na lista.` } };
    }
    const antes =
      slug === "fornecedores" && id
        ? await prisma.fornecedor.findUnique({ where: { id }, select: { moedaLista: true, fatorImportacao: true } })
        : null;
    const salvo = id
      ? await modelo.update({ where: { id }, data: dados })
      : await modelo.create({ data: dados });

    const relendoLista = antes && mudouOCambio(antes, salvo) ? await relerListaDoFornecedor(salvo) : false;

    revalidarCadastros();
    return { ok: true, id: salvo.id, relendoLista };
  } catch (erro) {
    if (erro?.code === "P2002") {
      return {
        ok: false,
        erros: { nome: `Já existe ${config.artigo} ${config.singular} com este nome.` },
      };
    }
    if (erro?.code === "P2025") {
      return { ok: false, erro: "Este cadastro não existe mais. Volte para a lista." };
    }
    return { ok: false, erro: erro?.message ?? "Não foi possível salvar." };
  }
}

/**
 * O que ainda usa o cadastro e impede a exclusao, ou `null` se nada usa.
 *
 * Fornecedor que abastece produto e transportadora preferida por cliente NAO sao
 * apagados: os dois vinculos sao `Restrict` de proposito (apagar levaria o
 * historico de custo, ou esconderia a preferencia do cliente sem ninguem ver). Em
 * vez de deixar o banco estourar um erro de chave, a contagem vira o recado.
 */
async function recadoDeUso(slug, id) {
  if (slug === "fornecedores") {
    const usos = await prisma.produtoFornecedor.count({ where: { fornecedorId: id } });
    if (usos > 0) {
      return `Este fornecedor abastece ${usos} produto(s) do catálogo. Remova o vínculo em cada produto antes de excluir.`;
    }
  }

  if (slug === "transportadoras") {
    const usos = await prisma.cliente.count({ where: { transportadoraId: id } });
    if (usos > 0) {
      return `Esta transportadora é a preferida de ${usos} cliente(s). Troque a transportadora deles antes de excluir.`;
    }
  }

  return null;
}

/** Exclui um fornecedor, concorrente ou transportadora. A fonte ligada nao e tocada. */
export async function excluirParceiro(slug, id) {
  const negado = await negarSemAcesso(recursoDaSecao(slug) ?? "tela.cadastros", "excluir");
  if (negado) return negado;
  const config = PARCEIROS[slug];
  if (!config) return { ok: false, erro: "Cadastro desconhecido." };

  const recado = await recadoDeUso(slug, id);
  if (recado) return { ok: false, erro: recado };

  try {
    await prisma[config.modelo].delete({ where: { id } });
  } catch (erro) {
    // Ja excluido por outra aba: o resultado que o operador queria.
    if (erro?.code !== "P2025") {
      return { ok: false, erro: erro?.message ?? "Não foi possível excluir." };
    }
  }

  revalidarCadastros();
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Marcas (nome + observacao, edicao na linha)
// ---------------------------------------------------------------------------

async function salvarSimples({ modelo, esquema, id, dados, jaExiste, naoExiste }) {
  const analise = esquema.safeParse({
    nome: String(dados?.nome ?? ""),
    observacoes: String(dados?.observacoes ?? ""),
  });
  if (!analise.success) return { ok: false, erros: errosPorCampo(analise) };

  try {
    if (id) await modelo.update({ where: { id }, data: analise.data });
    else await modelo.create({ data: analise.data });

    revalidarCadastros();
    return { ok: true };
  } catch (erro) {
    if (erro?.code === "P2002") return { ok: false, erros: { nome: jaExiste } };
    if (erro?.code === "P2025") return { ok: false, erro: naoExiste };
    return { ok: false, erro: erro?.message ?? "Não foi possível salvar." };
  }
}

async function excluirSimples(modelo, id) {
  try {
    await modelo.delete({ where: { id } });
  } catch (erro) {
    if (erro?.code !== "P2025") {
      return { ok: false, erro: erro?.message ?? "Não foi possível excluir." };
    }
  }

  revalidarCadastros();
  return { ok: true };
}

/** Cria (`id` nulo) ou atualiza uma marca. Chamada pela edicao na linha. */
export async function salvarMarca(id, dados) {
  const negado = await negarSemAcesso("tela.cadastros.marcas", "editar");
  if (negado) return negado;
  return salvarSimples({
    modelo: prisma.marca,
    esquema: MarcaSchema,
    id,
    dados,
    jaExiste: "Esta marca já está cadastrada.",
    naoExiste: "Esta marca não existe mais. Atualize a página.",
  });
}

export async function excluirMarca(id) {
  const negado = await negarSemAcesso("tela.cadastros.marcas", "excluir");
  if (negado) return negado;
  return excluirSimples(prisma.marca, id);
}

/**
 * Condicoes de pagamento (voltaram em 13/11/2026, pedido do dono: a Condicao da proposta mostrava so "Sem condicao
 * da lista"). O nome fica como foi escrito ("28/56 dias", "À vista"), sem maiusculas forcadas.
 */
const CondicaoSchema = cadastroSimples("Informe o nome da condição.", false);

export async function salvarCondicao(id, dados) {
  const negado = await negarSemAcesso("tela.cadastros.condicoes", "editar");
  if (negado) return negado;
  return salvarSimples({
    modelo: prisma.condicaoPagamento,
    esquema: CondicaoSchema,
    id,
    dados,
    jaExiste: "Esta condição já está cadastrada.",
    naoExiste: "Esta condição não existe mais. Atualize a página.",
  });
}

/**
 * A condicao usada em proposta NAO e excluida: a proposta ficaria sem condicao em silencio (a relacao e SetNull) e o
 * PDF ja enviado ao cliente deixaria de bater com o Rise. Os clientes que a preferem so perdem a preferencia.
 */
export async function excluirCondicao(id) {
  const negado = await negarSemAcesso("tela.cadastros.condicoes", "excluir");
  if (negado) return negado;
  const emPropostas = await prisma.propostaParaCliente.count({ where: { condicaoPagamentoId: String(id ?? "") } });
  if (emPropostas > 0) {
    return { ok: false, erro: `Esta condição está em ${emPropostas} proposta(s) e não pode ser excluída. Renomeie-a, se precisar.` };
  }
  return excluirSimples(prisma.condicaoPagamento, id);
}
