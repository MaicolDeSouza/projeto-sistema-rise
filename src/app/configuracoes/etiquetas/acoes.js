"use server";

import { revalidatePath } from "next/cache";

import { executarComAcesso } from "@/lib/acessos/servidor";
import { gerarChaveDaImpressora } from "@/lib/etiquetas/chave";
import { salvarConfigDeEtiquetas } from "@/lib/etiquetas/config";
import { enfileirarTeste, estadoDaImpressora, estadoDoTrabalho } from "@/lib/etiquetas/fila";

/** Configuracoes > Etiquetas (etiquetas de estoque): as medidas do rolo, a chave do programa do PC e a linha de teste. */

const quem = (sessao) => (sessao?.login ? String(sessao.login) : "pc");

export async function salvarConfigDeEtiquetasAcao(dados) {
  return executarComAcesso("tela.configuracoes.etiquetas", "editar", async () => {
    const resultado = await salvarConfigDeEtiquetas(dados);
    if (resultado.ok) revalidatePath("/configuracoes/etiquetas");
    return resultado;
  });
}

/** A chave nova volta UMA vez, para a pessoa copiar ao .env do PC; o banco guarda so o hash. */
export async function gerarChaveDaImpressoraAcao() {
  return executarComAcesso("tela.configuracoes.etiquetas", "editar", async () => {
    const { chave } = await gerarChaveDaImpressora();
    revalidatePath("/configuracoes/etiquetas");
    return { chave };
  });
}

export async function imprimirTesteAcao() {
  return executarComAcesso("tela.configuracoes.etiquetas", "editar", async (sessao) => {
    const resultado = await enfileirarTeste({ pedidoPor: quem(sessao) });
    const impressora = await estadoDaImpressora(new Date());
    return { ...resultado, conectada: impressora.conectada };
  });
}

/** O botao Imprimir teste acompanha o trabalho ate a impressora responder. */
export async function estadoDoTrabalhoAcao(id) {
  return executarComAcesso("tela.configuracoes.etiquetas", "ver", async () => ({ trabalho: await estadoDoTrabalho(id) }));
}
