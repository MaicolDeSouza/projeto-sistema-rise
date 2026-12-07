"use server";

import { revalidatePath } from "next/cache";

import { executarComAcesso } from "@/lib/acessos/servidor";
import { registrarAtividade } from "@/lib/atividades/banco";
import { agendarFerias, cancelarFerias, lerFerias, pedirDesligamento } from "@/lib/ferias/banco";
import { estadoDasFerias } from "@/lib/ferias/regras";

/**
 * As acoes da tela Ferias (spec 2026-12-06-ferias-da-loja-design.md). Nenhuma fala com o Mercado Livre nem com a Loja
 * Integrada: so gravam o que o dono decidiu em `ConfigCanal.ferias`, e quem aplica e desfaz nos canais e a rotina do
 * worker. Por isso respondem na hora e nao dependem das travas de escrita.
 */

const RECURSO = "tela.canaisDeVenda.ferias";
const CAMINHO = "/canais-de-venda/ferias";

const dia = (texto) => String(texto ?? "").split("-").reverse().join("/");

async function registrar(acao, resultado, resumo, extra = {}) {
  await registrarAtividade({ acao, resultado: resultado.ok === false ? "recusa" : "ok", mensagem: resultado.erro ?? null, resumo, ...extra });
}

/** Agenda (ou troca o agendamento que ainda nao ligou). Com as ferias ligadas ou sendo desfeitas, recusa. */
export async function agendarFeriasAcao(entrada) {
  return executarComAcesso(RECURSO, "editar", async () => {
    const pedido = {
      ultimoDiaDePostagem: String(entrada?.ultimoDiaDePostagem ?? ""),
      volta: String(entrada?.volta ?? ""),
      ml: String(entrada?.ml ?? ""),
      li: Boolean(entrada?.li),
    };
    const antes = await lerFerias();
    const estado = estadoDasFerias(antes, Date.now());
    const resultado =
      estado === "ligada" || estado === "saindo" ? { ok: false, erro: "As férias estão ligadas: desligue antes de agendar de novo." } : await agendarFerias(pedido);
    await registrar("ferias.agendar", resultado, `${resultado.ok ? "Agendou" : "Tentou agendar"} férias: último dia de postagem ${dia(pedido.ultimoDiaDePostagem)}, volta em ${dia(pedido.volta)}`, {
      antes: antes ? { ultimoDiaDePostagem: antes.ultimoDiaDePostagem, volta: antes.volta, ml: antes.ml, li: antes.li } : null,
      depois: resultado.ok ? pedido : null,
    });
    revalidatePath(CAMINHO);
    return resultado;
  });
}

/** "Desligar agora": anota o pedido; a rotina devolve o prazo e libera a loja nas voltas seguintes. */
export async function desligarFeriasAcao() {
  return executarComAcesso(RECURSO, "editar", async () => {
    const resultado = await pedirDesligamento();
    await registrar("ferias.desligar", resultado, resultado.ok ? "Desligou as férias antes da volta" : "Tentou desligar as férias");
    revalidatePath(CAMINHO);
    return resultado;
  });
}

/** O desfazer do Agendar: so enquanto nada foi aplicado nos canais (estado "agendada"). */
export async function cancelarAgendamentoAcao() {
  return executarComAcesso(RECURSO, "editar", async () => {
    const ferias = await lerFerias();
    const resultado = estadoDasFerias(ferias, Date.now()) === "agendada" ? { ok: true } : { ok: false, erro: "Só dá para cancelar férias que ainda não ligaram." };
    if (resultado.ok) await cancelarFerias();
    await registrar("ferias.cancelar", resultado, resultado.ok ? `Cancelou as férias agendadas para ${dia(ferias.ultimoDiaDePostagem)}` : "Tentou cancelar o agendamento das férias");
    revalidatePath(CAMINHO);
    return resultado;
  });
}
