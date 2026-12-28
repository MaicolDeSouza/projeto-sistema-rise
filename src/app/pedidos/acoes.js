"use server";

import { revalidatePath } from "next/cache";

import { negarSemAcesso, negarSemAcessos, sessaoDeAcessos } from "@/lib/acessos/servidor";
import { comAtividade } from "@/lib/atividades/banco";
import { descritorDaConta } from "@/lib/financeiro/atividades";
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
  vincularCliente,
} from "@/lib/pedidos/banco";
import { descritorDoFrete } from "@/lib/pedidos/alterarFrete";
import { CODIGO_ERRADO, codigoConfere, descritorDoPagamento } from "@/lib/pedidos/alterarPagamento";
import { marcarEnvioAMao } from "@/lib/pedidos/envioAMao";
import { descritorDoRetorno, desfazerNotaDeRetorno, salvarNotaDeRetorno } from "@/lib/pedidos/notaDeRetorno";
import { marcarParcela } from "@/lib/pedidos/parcelas";
import { desfazerNoRise, salvarNoRise } from "@/lib/pedidos/salvarNoRise";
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
 * O "Pago" de uma parcela da venda (25/12/2026): recebe, ou desfaz o recebimento, da conta a receber dela. Mesmo acesso do
 * Receber do Financeiro. Sem `revalidatePath` de proposito: a pagina releria o pedido no Bling e o digitado se perderia; a tela
 * usa as contas que voltam aqui.
 */
export async function marcarParcelaAcao(id, contaId, pago, data) {
  const ligar = pago === true;
  const frase = (conta, resultado) => (resultado?.ok ? (ligar ? `Marcou como paga a parcela da conta ${conta}` : `Desfez o Pago da parcela da conta ${conta}`) : `Tentou ${ligar ? "marcar como paga" : "desfazer o Pago de"} uma parcela da conta ${conta}`);
  return comAtividade(ligar ? "conta.receber" : "conta.desfazerBaixa", descritorDaConta(ehId(contaId) ? contaId : null, frase), async () => {
    const negado = await negarSemAcessos(["dado.financeiro", "ver"], ["acao.financeiro.baixar", "executar"]);
    if (negado) return negado;
    if (!ehId(id) || !ehId(contaId)) return INVALIDO;
    return protegendo(async () => marcarParcela(id, contaId, ligar, { data: typeof data === "string" ? data : null, quem: (await sessaoDeAcessos()).login ?? "pc" }));
  });
}

/**
 * O Salvar unico da venda, na parte que fica so no Rise (25/12/2026): so as chaves conhecidas passam adiante. O custo do frete
 * tem acesso proprio. Sem `revalidatePath`: o que e do Bling ainda pode ir depois, e a tela so se rele no fim do Salvar.
 */
export async function salvarNoRiseAcao(id, mudancas) {
  const comFrete = Boolean(mudancas && typeof mudancas === "object" && "custoDoFrete" in mudancas);
  const comResto = Boolean(mudancas && typeof mudancas === "object" && Object.keys(mudancas).some((chave) => chave !== "custoDoFrete"));
  const negado = await negarSemAcessos(...(comResto || !comFrete ? [["tela.pedidos", "editar"]] : []), ...(comFrete ? [["acao.pedidos.editarCustoDoFrete", "executar"]] : []));
  if (negado) return negado;
  if (!ehId(id) || !mudancas || typeof mudancas !== "object") return INVALIDO;
  const salvar = async () => protegendo(async () => salvarNoRise(id, mudancas, { quem: (await sessaoDeAcessos()).login ?? "pc" }));
  return registrarCombinados(id, mudancas, { pagamento: "pedidoDeVenda.pagamento", frete: "pedidoDeVenda.frete" }, salvar);
}

/** O pagamento e o frete mudados depois da nota pedem o acesso de editar vendas e deixam uma linha cada nas atividades. */
async function registrarCombinados(id, mudancas, nomes, trabalho) {
  if (!mudancas.pagamento && !mudancas.frete) return trabalho();
  const comAcesso = async () => (await negarSemAcesso("acao.pedidos.editar", "executar")) ?? trabalho();
  const comFrete = mudancas.frete ? () => comAtividade(nomes.frete, descritorDoFrete(id), comAcesso) : comAcesso;
  return mudancas.pagamento ? comAtividade(nomes.pagamento, descritorDoPagamento(id), comFrete) : comFrete();
}

/** O codigo que libera o "Alterar pagamento" e o "Alterar frete" na venda com nota (27/12/2026). O Salvar o confere de novo. */
export async function liberarPagamentoAcao(codigo) {
  const negado = await negarSemAcesso("acao.pedidos.editar", "executar");
  if (negado) return negado;
  return codigoConfere(codigo) ? { ok: true } : { ok: false, erro: CODIGO_ERRADO };
}

/** O Desfazer do aviso "Venda N salva" para o que ficou so no Rise. */
export async function desfazerNoRiseAcao(id, anterior) {
  const negado = await negarSemAcessos(["tela.pedidos", "editar"], ...(anterior && typeof anterior === "object" && "custoDoFrete" in anterior ? [["acao.pedidos.editarCustoDoFrete", "executar"]] : []));
  if (negado) return negado;
  if (!ehId(id) || !anterior || typeof anterior !== "object") return INVALIDO;
  const desfazer = async () => protegendo(async () => revalidar(id, await desfazerNoRise(id, anterior)));
  return registrarCombinados(id, anterior, { pagamento: "pedidoDeVenda.desfazerPagamento", frete: "pedidoDeVenda.desfazerFrete" }, desfazer);
}

/** Marca ou desfaz um passo do envio a mao (25/12/2026): Postado e Em transito so no Rise; Entregue escreve a situacao no Bling. */
export async function marcarEnvioAMaoAcao(id, { passo, dia, rastreio, desfazer } = {}) {
  const negado = await negarSemAcesso("acao.pedidos.editar", "executar");
  if (negado) return negado;
  if (!ehId(id)) return INVALIDO;
  return protegendo(async () => revalidar(id, await marcarEnvioAMao(id, { passo, dia, rastreio, desfazer: desfazer === true }, { quem: (await sessaoDeAcessos()).login ?? "pc" })));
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

/** A nota de retorno da venda, em qualquer canal (26/12/2026), com o numero ou so "o cliente devolveu". So no Rise. */
export async function salvarNotaDeRetornoAcao(id, { numero, data, valor, xml, nomeDoXml } = {}) {
  return comAtividade("pedidoDeVenda.notaDeRetorno", descritorDoRetorno(ehId(id) ? id : null), async () => {
    const negado = await negarSemAcesso("acao.pedidos.marcarNotaDeDevolucao", "executar");
    if (negado) return negado;
    if (!ehId(id)) return INVALIDO;
    return protegendo(async () => revalidar(id, await salvarNotaDeRetorno(id, { numero, data, valor, xml, nomeDoXml }, { por: (await sessaoDeAcessos()).login ?? "pc" })));
  });
}

export async function desfazerNotaDeRetornoAcao(id) {
  return comAtividade("pedidoDeVenda.desfazerNotaDeRetorno", descritorDoRetorno(ehId(id) ? id : null), async () => {
    const negado = await negarSemAcesso("acao.pedidos.marcarNotaDeDevolucao", "executar");
    if (negado) return negado;
    if (!ehId(id)) return INVALIDO;
    return protegendo(async () => revalidar(id, await desfazerNotaDeRetorno(id, { por: (await sessaoDeAcessos()).login ?? "pc" })));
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
