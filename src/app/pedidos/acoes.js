"use server";

import { revalidatePath } from "next/cache";

import { negarSemAcesso, sessaoDeAcessos } from "@/lib/acessos/servidor";
import { salvarRascunhoDoPedido } from "@/lib/frete/envios";
import { cancelarEtiquetaDoEnviali, gerarEtiquetaDoEnviali, prepararEtiquetaDoEnviali } from "@/lib/frete/enviali";
import { projetarClientesDaBusca } from "@/lib/pedidos/projecao";
import {
  aceitarDivergenciaDoLucro,
  buscarClientesParaVincular,
  criarClienteDoPedido,
  desmarcarDaFolha,
  marcarEmSeparacao,
  marcarParaAFolha,
  resumoDosCanais,
  salvarCustoDoFreteManual,
  salvarExtrasDaVenda,
  salvarObservacoes,
  vincularCliente,
} from "@/lib/pedidos/banco";
import { marcarVendaComoEntregue } from "@/lib/pedidos/entrega";
import { marcarVendaComoPaga } from "@/lib/pedidos/pago";
import { progressoMercadoLider, salvarMetaMercadoLider } from "@/lib/pedidos/mercadoLiderML";
import { MAXIMO_DA_FOLHA } from "@/lib/pedidos/folha/banco";
import { conferirPeriodo } from "@/lib/pedidos/periodoDasMetricas";
import { marcarNotaDeDevolucao } from "@/lib/pedidos/reclamacoesML";

/**
 * As acoes da tela do pedido de venda. Cada uma confere a acao de Acessos antes (`acao.pedidos.*` em executar); a regra
 * mora em `lib/pedidos/banco.js`, onde o teste a alcanca sem o Next. Nada daqui escreve no ML, na LI ou no Bling.
 */

const ehId = (valor) => typeof valor === "string" && valor !== "";
const INVALIDO = { ok: false, erro: "Pedido inválido." };

async function protegendo(trabalho) {
  try {
    return await trabalho();
  } catch (erro) {
    console.error("[pedidos de venda]", erro);
    return { ok: false, erro: "Não foi possível concluir. Tente de novo." };
  }
}

function revalidar(id, resultado) {
  if (resultado?.ok) {
    revalidatePath(`/pedidos/${id}`);
    revalidatePath("/pedidos");
  }
  return resultado;
}

/** Guarda a cotacao escolhida como rascunho do envio do pedido (modulo de frete, fase 1). */
export async function salvarRascunhoDoEnvioAcao(id, dados) {
  const negado = await negarSemAcesso("acao.envios.cotarNoPedido", "executar");
  if (negado) return negado;
  if (!ehId(id)) return INVALIDO;
  return protegendo(async () => {
    const login = (await sessaoDeAcessos()).login ?? null;
    const resultado = await salvarRascunhoDoPedido(id, { pacote: dados?.pacote, servico: dados?.servico, cotadoEm: dados?.cotadoEm }, login);
    return revalidar(id, resultado.ok ? { ok: true } : resultado);
  });
}

/**
 * "Marcar como pago" / "Desmarcar pago" dos tres pontinhos da lista (24/12/2026): muda a situacao do pedido no Bling
 * ("Em andamento" / "Em aberto"); as duas travas do Bling passam la dentro, antes do envio.
 */
export async function marcarVendaComoPagaAcao(id, pago) {
  const negado = await negarSemAcesso("acao.pedidos.editar", "executar");
  if (negado) return negado;
  if (!ehId(id)) return INVALIDO;
  return protegendo(async () => revalidar(id, await marcarVendaComoPaga(id, Boolean(pago), { quem: (await sessaoDeAcessos()).login ?? "pc" })));
}

/** "Marcar como entregue" / "Desfazer entrega" do topo da venda do Bling (25/12/2026): escreve a situacao no Bling. */
export async function marcarVendaComoEntregueAcao(id, entregue) {
  const negado = await negarSemAcesso("acao.pedidos.editar", "executar");
  if (negado) return negado;
  if (!ehId(id)) return INVALIDO;
  return protegendo(async () => revalidar(id, await marcarVendaComoEntregue(id, Boolean(entregue), { quem: (await sessaoDeAcessos()).login ?? "pc" })));
}

export async function marcarEmSeparacaoAcao(id, ligado) {
  const negado = await negarSemAcesso("acao.pedidos.marcarSeparacao", "executar");
  if (negado) return negado;
  if (!ehId(id)) return INVALIDO;
  return protegendo(async () => revalidar(id, await marcarEmSeparacao(id, Boolean(ligado))));
}

// As vendas marcadas na lista: ids de verdade, e nao mais do que cabe numa folha.
function conferirIdsDaFolha(ids) {
  if (!Array.isArray(ids) || ids.length === 0 || !ids.every(ehId)) return INVALIDO;
  if (ids.length > MAXIMO_DA_FOLHA) return { ok: false, erro: `Marque no máximo ${MAXIMO_DA_FOLHA} vendas por folha.` };
  return null;
}

/**
 * O clique em "Imprimir folha de separacao": marca em separacao as vendas pagas da lista e devolve as que ESTE clique
 * marcou (o Desfazer do aviso devolve so elas). O PDF abre pelo link do botao, numa rota que so le.
 */
export async function imprimirFolhaAcao(ids) {
  const negado = await negarSemAcesso("acao.pedidos.marcarSeparacao", "executar");
  if (negado) return negado;
  const recusa = conferirIdsDaFolha(ids);
  if (recusa) return recusa;
  return protegendo(async () => {
    const resultado = await marcarParaAFolha(ids);
    revalidatePath("/pedidos");
    return resultado;
  });
}

/** O Desfazer do aviso da folha: as vendas que o clique marcou voltam ao status de antes. */
export async function desfazerFolhaAcao(ids) {
  const negado = await negarSemAcesso("acao.pedidos.marcarSeparacao", "executar");
  if (negado) return negado;
  const recusa = conferirIdsDaFolha(ids);
  if (recusa) return recusa;
  return protegendo(async () => {
    const resultado = await desmarcarDaFolha(ids);
    revalidatePath("/pedidos");
    return resultado;
  });
}

/**
 * As observacoes do Rise na venda (saem na folha de separacao). Quem edita Vendas grava; o Desfazer da tela chama a
 * mesma acao com o texto de antes.
 */
export async function salvarObservacoesAcao(id, texto) {
  const negado = await negarSemAcesso("tela.pedidos", "editar");
  if (negado) return negado;
  if (!ehId(id)) return INVALIDO;
  return protegendo(async () => revalidar(id, await salvarObservacoes(id, texto)));
}

/**
 * Observacao e prazo de um item, ou a garantia, na venda pronta (24/12/2026): so no Rise, em qualquer canal e depois da
 * nota. O Desfazer da tela chama a mesma acao com `{ tudo: <o que havia antes> }`.
 */
export async function salvarExtrasDaVendaAcao(id, mudanca) {
  const negado = await negarSemAcesso("tela.pedidos", "editar");
  if (negado) return negado;
  if (!ehId(id) || !mudanca || typeof mudanca !== "object") return INVALIDO;
  return protegendo(async () => revalidar(id, await salvarExtrasDaVenda(id, mudanca)));
}

export async function salvarCustoDoFreteManualAcao(id, valor) {
  const negado = await negarSemAcesso("acao.pedidos.editarCustoDoFrete", "executar");
  if (negado) return negado;
  if (!ehId(id)) return INVALIDO;
  return protegendo(async () => revalidar(id, await salvarCustoDoFreteManual(id, valor)));
}

export async function vincularClienteAcao(id, clienteId) {
  const negado = await negarSemAcesso("acao.pedidos.vincularCliente", "executar");
  if (negado) return negado;
  if (!ehId(id) || !ehId(clienteId)) return INVALIDO;
  return protegendo(async () => revalidar(id, await vincularCliente(id, clienteId)));
}

export async function criarClienteDoPedidoAcao(id) {
  const negado = await negarSemAcesso("acao.pedidos.vincularCliente", "executar");
  if (negado) return negado;
  if (!ehId(id)) return INVALIDO;
  return protegendo(async () => revalidar(id, await criarClienteDoPedido(id)));
}

export async function buscarClientesAcao(texto) {
  const negado = await negarSemAcesso("acao.pedidos.vincularCliente", "executar");
  if (negado) return { ...negado, clientes: [] };
  return protegendo(async () => {
    // Sem o dado pessoal, a janela lista so nome e nivel (o CPF/CNPJ nao vai ao navegador).
    const { pode } = await sessaoDeAcessos();
    return { ok: true, clientes: projetarClientesDaBusca(await buscarClientesParaVincular(String(texto ?? "").slice(0, 80)), pode) };
  });
}

/**
 * "Aceitar divergência" do lucro (pedido do dono em 09/11/2026): o codigo do Conferido e pedido na tela; aqui vale o acesso
 * da acao. Guarda quem aceitou (o login, ou "pc" no PC sem login) e os valores do momento.
 */
export async function aceitarDivergenciaAcao(id) {
  const negado = await negarSemAcesso("acao.pedidos.aceitarDivergencia", "executar");
  if (negado) return negado;
  if (!ehId(id)) return INVALIDO;
  const sessao = await sessaoDeAcessos();
  const quem = sessao?.login ? String(sessao.login) : sessao?.ambiente === "pc" ? "pc" : null;
  return protegendo(async () => revalidar(id, await aceitarDivergenciaDoLucro(id, quem)));
}

/** Marca (ou desfaz) a nota de devolucao de uma reclamacao do ML, com o numero e o login de quem marcou (20/11/2026). */
export async function marcarNotaDeDevolucaoAcao(reclamacaoId, numero, emitida) {
  const negado = await negarSemAcesso("acao.pedidos.marcarNotaDeDevolucao", "executar");
  if (negado) return negado;
  if (!ehId(reclamacaoId)) return { ok: false, erro: "Reclamação inválida." };
  const sessao = await sessaoDeAcessos();
  const quem = sessao?.login ? String(sessao.login) : sessao?.ambiente === "pc" ? "pc" : null;
  return protegendo(async () => {
    const resultado = await marcarNotaDeDevolucao({ reclamacaoId, numero: typeof numero === "string" ? numero : null, por: quem, emitida: emitida !== false });
    if (resultado.ok) {
      revalidatePath("/pedidos/reclamacoes");
      if (resultado.pedidoId) revalidar(resultado.pedidoId, { ok: true });
    }
    return resultado.ok ? { ok: true } : resultado;
  });
}

/**
 * As Metricas de faturamento de Vendas (pedido do dono em 25/11/2026): as caixinhas por canal e a Geral de um periodo
 * proprio (mes atual, mes anterior ou datas), sem os outros filtros da lista. Dias "AAAA-MM-DD" de Sao Paulo. O lucro so
 * vai para quem ve custo (`dado.custo`), como na lista.
 */
export async function metricasDeFaturamentoAcao(desde, ate) {
  const negado = await negarSemAcesso("tela.pedidos", "ver");
  if (negado) return negado;
  const periodo = conferirPeriodo({ desde, ate });
  if (!periodo.ok) return periodo;
  return protegendo(async () => {
    const sessao = await sessaoDeAcessos();
    const resumo = await resumoDosCanais(
      // O dia inteiro de Sao Paulo nas duas pontas (o Brasil nao tem horario de verao: -03:00 o ano todo).
      { desde: new Date(`${desde}T00:00:00.000-03:00`), ate: new Date(`${ate}T23:59:59.999-03:00`) },
      { comLucro: Boolean(sessao?.pode("dado.custo", "ver")) },
    );
    return { ok: true, resumo };
  });
}

/**
 * O cartao MercadoLider das Metricas de faturamento (03/12/2026): le no ML a reputacao e as vendas da janela da meta e
 * calcula o quanto falta e a previsao. So le o ML. `podeEditar` diz se a engrenagem da meta aparece.
 */
export async function progressoMercadoLiderAcao(forcar = false) {
  const negado = await negarSemAcesso("tela.pedidos", "ver");
  if (negado) return negado;
  const sessao = await sessaoDeAcessos();
  try {
    const progresso = await progressoMercadoLider({ forcar: forcar === true });
    return { ok: true, progresso, podeEditar: Boolean(sessao?.pode("acao.pedidos.metaMercadoLider", "executar")) };
  } catch (erro) {
    console.error("[mercadoLider]", erro);
    return { ok: false, erro: erro?.message?.startsWith("Mercado Livre") ? erro.message : "Não foi possível ler o Mercado Livre." };
  }
}

/** Grava a meta do MercadoLider digitada pelo dono (o ML nao a publica na API). */
export async function salvarMetaMercadoLiderAcao(entrada) {
  const negado = await negarSemAcesso("acao.pedidos.metaMercadoLider", "executar");
  if (negado) return negado;
  return protegendo(() => salvarMetaMercadoLider(entrada));
}

/**
 * "Link público" e WhatsApp da barra da venda (24/12/2026): a chave e criada no 1o clique e nunca muda. Quem ve a venda
 * pode mandar o pedido ao cliente dela (a pagina so tem o que ele ja sabe da propria compra).
 */
export async function linkPublicoDaVendaAcao(id) {
  const negado = await negarSemAcesso("tela.pedidos", "ver");
  if (negado) return negado;
  if (typeof id !== "string" || !id || id.length > 60) return { ok: false, erro: "Venda inválida." };
  try {
    const { linkPublicoDaVenda } = await import("@/lib/pedidos/linkPublico");
    return await linkPublicoDaVenda(id);
  } catch (erro) {
    console.error("[link público da venda]", erro);
    return { ok: false, erro: "Não foi possível criar o link." };
  }
}

/** "Gerar etiqueta" da venda da Loja Integrada, passo 1: cota no Enviali e devolve servico, preco, prazo e saldo. */
export async function prepararEtiquetaDoEnvialiAcao(id) {
  const negado = await negarSemAcesso("acao.envios.comprarEtiqueta", "executar");
  if (negado) return negado;
  if (!ehId(id)) return INVALIDO;
  return protegendo(async () => {
    const pronto = await prepararEtiquetaDoEnviali(id);
    return pronto.ok ? { ok: true, servico: pronto.servico, preco: pronto.preco, prazo: pronto.prazo, saldo: pronto.saldo } : pronto;
  });
}

/** Passo 2: compra a etiqueta no Enviali pelo preco que a janela mostrou (gasta o saldo da carteira). */
export async function gerarEtiquetaDoEnvialiAcao(id, precoConfirmado) {
  const negado = await negarSemAcesso("acao.envios.comprarEtiqueta", "executar");
  if (negado) return negado;
  if (!ehId(id) || !Number.isFinite(Number(precoConfirmado))) return INVALIDO;
  return protegendo(async () => revalidar(id, await gerarEtiquetaDoEnviali(id, { precoConfirmado: Number(precoConfirmado) })));
}

/** "Cancelar etiqueta" do Enviali (ate 2 dias uteis; o valor volta depois). */
export async function cancelarEtiquetaDoEnvialiAcao(id) {
  const negado = await negarSemAcesso("acao.envios.comprarEtiqueta", "executar");
  if (negado) return negado;
  if (!ehId(id)) return INVALIDO;
  return protegendo(async () => revalidar(id, await cancelarEtiquetaDoEnviali(id)));
}
