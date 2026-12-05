"use server";

import { revalidatePath } from "next/cache";

import { negarSemAcesso, negarSemAcessos, sessaoDeAcessos } from "@/lib/acessos/servidor";
import { anexarAoEstudo, excluirAnexo } from "@/lib/importacao/anexos";
import {
  buscarNaListaDoFornecedor,
  criarEstudo,
  criarEstudoDoPedido,
  excluirAliquota,
  excluirEstudo,
  excluirModelo,
  infoDosProdutos,
  restaurarEstudo,
  salvarPadraoDasFixas,
  tirarItensDoPedidoDeOrigem,
  salvarAliquota,
  salvarEstudo,
  salvarModelo,
} from "@/lib/importacao/banco";
import { lerNumeroBrasileiro, percentualParaFracao } from "@/lib/importacao/numeros";

/** Acoes das telas Estudos de importacao e Aliquotas por NCM. So exporta funcao assincrona (modulo "use server"). */

const RECURSO = "tela.compras.importacao";

// As mensagens que o banco lanca com `new Error(texto)` ja sao para a pessoa; erro do Prisma ou de rede tem outro nome.
const mensagemDe = (erro, padrao) => (erro?.name === "Error" && erro.message ? erro.message : padrao);

export async function novoEstudoAcao({ titulo, fornecedorId } = {}) {
  const negado = await negarSemAcesso(RECURSO, "editar");
  if (negado) return negado;
  try {
    const { id, numero } = await criarEstudo({ titulo, fornecedorId: fornecedorId || null });
    revalidatePath("/compras", "layout");
    return { ok: true, id, numero };
  } catch (erro) {
    console.error("[importacao] novo estudo falhou:", erro);
    return { ok: false, erro: mensagemDe(erro, "Não foi possível criar o estudo agora.") };
  }
}

/** "Iniciar estudo de importação" do pedido de compra: copia o pedido para um estudo novo (o pedido não muda). */
export async function iniciarEstudoDoPedidoAcao(pedidoId) {
  // O estudo copia custo e preco do pedido: alem de editar estudos, a pessoa precisa ver o pedido e o dado de custo.
  const negado = await negarSemAcessos([RECURSO, "editar"], ["tela.compras.pedidos", "ver"], ["dado.custo", "ver"]);
  if (negado) return negado;
  try {
    const { id, numero } = await criarEstudoDoPedido(String(pedidoId ?? ""));
    revalidatePath("/compras", "layout");
    return { ok: true, id, numero };
  } catch (erro) {
    console.error("[importacao] estudo do pedido falhou:", erro);
    return { ok: false, erro: mensagemDe(erro, "Não foi possível iniciar o estudo agora.") };
  }
}

export async function excluirEstudoAcao(id) {
  const negado = await negarSemAcesso(RECURSO, "excluir");
  if (negado) return negado;
  try {
    await excluirEstudo(id);
    revalidatePath("/compras", "layout");
    return { ok: true };
  } catch (erro) {
    console.error("[importacao] excluir estudo falhou:", erro);
    return { ok: false, erro: "Não foi possível excluir o estudo." };
  }
}

export async function restaurarEstudoAcao(id) {
  const negado = await negarSemAcesso(RECURSO, "editar");
  if (negado) return negado;
  try {
    await restaurarEstudo(id);
    revalidatePath("/compras", "layout");
    return { ok: true };
  } catch (erro) {
    console.error("[importacao] restaurar estudo falhou:", erro);
    return { ok: false, erro: "Não foi possível desfazer a exclusão." };
  }
}

const CAMPOS_DE_PERCENTUAL = [
  ["ii", "II"],
  ["ipi", "IPI"],
  ["pis", "PIS"],
  ["cofins", "COFINS"],
  ["icms", "ICMS"],
];

/** `dados` traz os percentuais como a pessoa digitou ("10,8"); aqui viram fracao (0,108). Vazio vale 0. */
export async function salvarAliquotaAcao(dados = {}) {
  const negado = await negarSemAcesso(RECURSO, "editar");
  if (negado) return negado;
  const fracoes = {};
  for (const [campo, rotulo] of CAMPOS_DE_PERCENTUAL) {
    const texto = String(dados[campo] ?? "").replace("%", "").trim();
    if (!texto) {
      fracoes[campo] = 0;
      continue;
    }
    const n = lerNumeroBrasileiro(texto);
    if (n === null) return { ok: false, erro: `O ${rotulo} precisa ser um número, como 10,8.` };
    fracoes[campo] = percentualParaFracao(n);
  }
  try {
    await salvarAliquota({ ncm: dados.ncm, observacao: dados.observacao, ...fracoes });
    revalidatePath("/compras", "layout");
    return { ok: true };
  } catch (erro) {
    console.error("[importacao] salvar aliquota falhou:", erro);
    return { ok: false, erro: mensagemDe(erro, "Não foi possível salvar o NCM.") };
  }
}

export async function excluirAliquotaAcao(ncm) {
  const negado = await negarSemAcesso(RECURSO, "excluir");
  if (negado) return negado;
  try {
    await excluirAliquota(ncm);
    revalidatePath("/compras", "layout");
    return { ok: true };
  } catch (erro) {
    console.error("[importacao] excluir aliquota falhou:", erro);
    return { ok: false, erro: "Não foi possível excluir o NCM." };
  }
}

// O editor do estudo mexe em custo de mercadoria: alem de editar a tela, a pessoa precisa ver o dado de custo.
// A conferencia fica escrita em cada acao (o guarda estatico de Acessos le as primeiras linhas de cada export).

/**
 * Um Salvar para o estudo todo. Os numeros ja chegam convertidos pela tela (`lerNumeroBrasileiro`, aliquotas em fracao):
 * o `paraNumero` do banco nao entende "1.234,56". A conta nao e refeita aqui: o resultado e sempre recalculado ao ler.
 */
export async function salvarEstudoAcao(id, { cabecalho, itens, cenarios } = {}) {
  const negado = await negarSemAcessos([RECURSO, "editar"], ["dado.custo", "ver"]);
  if (negado) return negado;
  try {
    await salvarEstudo(id, { cabecalho, itens, cenarios });
    revalidatePath("/compras", "layout");
    return { ok: true };
  } catch (erro) {
    console.error("[importacao] salvar estudo falhou:", erro);
    return { ok: false, erro: mensagemDe(erro, "Não foi possível salvar o estudo agora.") };
  }
}

export async function buscarNaListaAcao(fornecedorId, busca) {
  const negado = await negarSemAcessos([RECURSO, "editar"], ["dado.custo", "ver"]);
  if (negado) return negado;
  if (!fornecedorId) return { ok: true, itens: [] };
  try {
    const itens = await buscarNaListaDoFornecedor({ fornecedorId, busca, limite: 30 });
    // Nome e codigo no Rise, foto e custo do produto vinculado: so para a tela mostrar (a conta nao usa).
    const rise = await infoDosProdutos(itens.map((i) => i.produtoId), fornecedorId);
    return { ok: true, itens: JSON.parse(JSON.stringify(itens)), rise: JSON.parse(JSON.stringify(rise)) };
  } catch (erro) {
    console.error("[importacao] busca na lista do fornecedor falhou:", erro);
    return { ok: false, erro: "Não foi possível buscar na lista do fornecedor." };
  }
}

/** `dados`: { id?, nome, tipo, despesas } com os valores ja em numero. Sem `id` cria; com `id` troca o modelo. */
export async function salvarModeloAcao(dados = {}) {
  const negado = await negarSemAcessos([RECURSO, "editar"], ["dado.custo", "ver"]);
  if (negado) return negado;
  try {
    const modelo = await salvarModelo({ id: dados.id, nome: dados.nome, tipo: dados.tipo, despesas: dados.despesas });
    return { ok: true, modelo: JSON.parse(JSON.stringify(modelo)) };
  } catch (erro) {
    console.error("[importacao] salvar modelo falhou:", erro);
    return { ok: false, erro: mensagemDe(erro, "Não foi possível salvar o modelo.") };
  }
}

export async function excluirModeloAcao(id) {
  const negado = await negarSemAcesso(RECURSO, "excluir");
  if (negado) return negado;
  try {
    await excluirModelo(id);
    return { ok: true };
  } catch (erro) {
    console.error("[importacao] excluir modelo falhou:", erro);
    return { ok: false, erro: "Não foi possível excluir o modelo." };
  }
}

/** "Salvar como padrão" das despesas fixas: os estudos NOVOS nascem com elas (os gravados não mudam). */
export async function salvarPadraoDasFixasAcao(despesas) {
  const negado = await negarSemAcessos([RECURSO, "editar"], ["dado.custo", "ver"]);
  if (negado) return negado;
  try {
    const salvas = await salvarPadraoDasFixas(despesas);
    return { ok: true, despesas: salvas };
  } catch (erro) {
    console.error("[importacao] padrão das fixas falhou:", erro);
    return { ok: false, erro: mensagemDe(erro, "Não foi possível salvar o padrão.") };
  }
}

/** "Tirar do pedido também": apaga do pedido de compra de origem (em Rascunho) os itens destes produtos. */
export async function tirarItensDoPedidoAcao(estudoId, produtoIds) {
  const negado = await negarSemAcessos([RECURSO, "editar"], ["tela.compras.pedidos", "editar"], ["dado.custo", "ver"]);
  if (negado) return negado;
  try {
    const removidos = await tirarItensDoPedidoDeOrigem(String(estudoId ?? ""), produtoIds);
    revalidatePath("/compras", "layout");
    return { ok: true, removidos };
  } catch (erro) {
    console.error("[importacao] tirar itens do pedido falhou:", erro);
    return { ok: false, erro: mensagemDe(erro, "Não foi possível tirar os itens do pedido.") };
  }
}

async function quemEsta() {
  const sessao = await sessaoDeAcessos().catch(() => null);
  return sessao?.login ? String(sessao.login) : sessao?.ambiente === "pc" ? "pc" : null;
}

/** Anexa UM arquivo ao estudo (a tela manda um por vez). Quem vê o estudo pode anexar (pedido do dono). */
export async function anexarAoEstudoAcao(formData) {
  const negado = await negarSemAcessos([RECURSO, "ver"], ["dado.custo", "ver"]);
  if (negado) return negado;
  try {
    const resultado = await anexarAoEstudo(String(formData?.get("estudoId") ?? ""), formData?.get("arquivo"), await quemEsta());
    return JSON.parse(JSON.stringify(resultado));
  } catch (erro) {
    console.error("[importacao] anexo falhou:", erro);
    return { ok: false, erro: "Não foi possível anexar o arquivo." };
  }
}

/** Exclui um anexo (a tela confirma antes, com o nome). Só quem pode excluir na tela. */
export async function excluirAnexoAcao(estudoId, anexoId) {
  const negado = await negarSemAcessos([RECURSO, "excluir"], ["dado.custo", "ver"]);
  if (negado) return negado;
  try {
    return JSON.parse(JSON.stringify(await excluirAnexo(String(estudoId ?? ""), String(anexoId ?? ""))));
  } catch (erro) {
    console.error("[importacao] excluir anexo falhou:", erro);
    return { ok: false, erro: "Não foi possível excluir o anexo." };
  }
}
