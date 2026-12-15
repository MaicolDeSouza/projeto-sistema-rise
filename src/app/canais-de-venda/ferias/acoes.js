"use server";

import { revalidatePath } from "next/cache";

import { executarComAcesso } from "@/lib/acessos/servidor";
import { registrarAtividade } from "@/lib/atividades/banco";
import { NOME_DO_CANAL, agendarFerias, cancelarFerias, lerFerias, pedirDesligamento } from "@/lib/ferias/banco";
import { estadoDasFerias } from "@/lib/ferias/regras";

/**
 * As acoes da tela Ferias (spec 2026-12-06-ferias-da-loja-design.md), POR CANAL desde 15/12/2026 (as ferias do ML e da
 * LI sao independentes). Nenhuma fala com o Mercado Livre nem com a Loja Integrada: so gravam o que o dono decidiu em
 * `ConfigCanal.ferias` do canal, e quem aplica e desfaz nos canais e a rotina do worker. Por isso respondem na hora e
 * nao dependem das travas de escrita.
 */

const RECURSO = "tela.canaisDeVenda.ferias";
const CAMINHO = "/canais-de-venda/ferias";

const dia = (texto) => String(texto ?? "").split("-").reverse().join("/");
const canalDe = (entrada) => (entrada?.canal === "li" ? "li" : entrada?.canal === "ml" ? "ml" : null);
const SEM_CANAL = { ok: false, erro: "Escolha o canal." };

async function registrar(acao, resultado, resumo, extra = {}) {
  await registrarAtividade({ acao, resultado: resultado.ok === false ? "recusa" : "ok", mensagem: resultado.erro ?? null, resumo, ...extra });
}

const paraOHistorico = (ferias) => (ferias ? { ultimoDiaDePostagem: ferias.ultimoDiaDePostagem, volta: ferias.volta, ...(ferias.modo ? { modo: ferias.modo } : {}) } : null);

/** Agenda as ferias de um canal (ou troca o agendamento que ainda nao ligou). Com as dele ligadas ou saindo, recusa. */
export async function agendarFeriasAcao(entrada) {
  return executarComAcesso(RECURSO, "editar", async () => {
    const canal = canalDe(entrada);
    if (!canal) return SEM_CANAL;
    const pedido = {
      ultimoDiaDePostagem: String(entrada?.ultimoDiaDePostagem ?? ""),
      volta: String(entrada?.volta ?? ""),
      ...(canal === "ml" ? { modo: String(entrada?.modo ?? "") } : {}),
    };
    const antes = await lerFerias(canal);
    const estado = estadoDasFerias(antes, Date.now());
    const resultado =
      estado === "ligada" || estado === "saindo"
        ? { ok: false, erro: `As férias do ${NOME_DO_CANAL[canal]} estão ligadas: desligue antes de agendar de novo.` }
        : await agendarFerias(canal, pedido);
    await registrar(
      "ferias.agendar",
      resultado,
      `${resultado.ok ? "Agendou" : "Tentou agendar"} férias no ${NOME_DO_CANAL[canal]}: último dia de postagem ${dia(pedido.ultimoDiaDePostagem)}, volta em ${dia(pedido.volta)}`,
      { antes: paraOHistorico(antes), depois: resultado.ok ? { canal, ...pedido } : null },
    );
    revalidatePath(CAMINHO);
    return resultado;
  });
}

/** "Desligar agora" de um canal: anota o pedido; a rotina desfaz nele nas voltas seguintes. */
export async function desligarFeriasAcao(entrada) {
  return executarComAcesso(RECURSO, "editar", async () => {
    const canal = canalDe(entrada);
    if (!canal) return SEM_CANAL;
    const resultado = await pedirDesligamento(canal);
    await registrar("ferias.desligar", resultado, `${resultado.ok ? "Desligou" : "Tentou desligar"} as férias do ${NOME_DO_CANAL[canal]}`);
    revalidatePath(CAMINHO);
    return resultado;
  });
}

/** O desfazer do Agendar de um canal: so enquanto nada foi aplicado nele (estado "agendada"). */
export async function cancelarAgendamentoAcao(entrada) {
  return executarComAcesso(RECURSO, "editar", async () => {
    const canal = canalDe(entrada);
    if (!canal) return SEM_CANAL;
    const ferias = await lerFerias(canal);
    const resultado = estadoDasFerias(ferias, Date.now()) === "agendada" ? { ok: true } : { ok: false, erro: "Só dá para cancelar férias que ainda não ligaram." };
    if (resultado.ok) await cancelarFerias(canal);
    await registrar(
      "ferias.cancelar",
      resultado,
      resultado.ok ? `Cancelou as férias do ${NOME_DO_CANAL[canal]} agendadas para ${dia(ferias.ultimoDiaDePostagem)}` : `Tentou cancelar o agendamento das férias do ${NOME_DO_CANAL[canal]}`,
      { antes: resultado.ok ? paraOHistorico(ferias) : null },
    );
    revalidatePath(CAMINHO);
    return resultado;
  });
}
