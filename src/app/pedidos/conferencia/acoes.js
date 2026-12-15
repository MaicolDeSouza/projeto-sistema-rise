"use server";

import { revalidatePath } from "next/cache";

import { negarSemAcesso, sessaoDeAcessos } from "@/lib/acessos/servidor";
import { abrirConferencia, aceitarLinha, bipar, buscarNotaDaConferencia, desfazerLinha, escolherComoVai, escolherEmbalagem, informarEtiqueta, informarNotaPeloXml, marcarEtiquetaImpressa, marcarNotaImpressa, prepararEtiquetaDaConferencia, reabrirConferencia, retratoDaConferencia, tirarEmbalagem, tirarEtiquetaInformada } from "@/lib/conferencia/banco";
import { aoAutorizarDaNota, enviarEmailDaNota, mensagemDoReenvio } from "@/lib/conferencia/emailDaNota";
import { atualizarNotaDaConferencia, confirmarSemNotaNoBling, emitirNotaDaConferencia } from "@/lib/conferencia/notaBling";
import { atualizarNotaDoML, confirmarSemNotaNoML, emitirNotaDoML, origemDaConferencia } from "@/lib/conferencia/notaML";
import { retratoPeloAcesso } from "@/lib/conferencia/regras";
import { imprimirEtiquetaDoMLDireto } from "@/lib/conferencia/etiquetaDireta";
import { cancelarEtiquetaDaConferencia, estadoDaEtiquetaDaConferencia } from "@/lib/etiquetas/fila";

/**
 * As acoes da janela "Conferir vendas" (05/12/2026, spec 2026-12-05-conferencia-de-vendas-design.md). Cada uma confere
 * `acao.pedidos.conferir` antes; a regra mora em `lib/conferencia/banco.js`, onde o teste a alcanca sem o Next. Nada daqui
 * escreve no ML, na LI ou no Bling, nem muda o status da venda.
 */

const ehTexto = (valor) => typeof valor === "string" && valor.trim() !== "" && valor.length <= 200;
const INVALIDO = { ok: false, erro: "Leitura inválida. Bipe de novo." };

const ACESSO = "acao.pedidos.conferir";

async function protegendo(trabalho) {
  try {
    const sessao = await sessaoDeAcessos();
    const resultado = await trabalho(sessao.login ?? null);
    // O selo "Conferida" da lista e da venda segue a situacao.
    if (resultado?.conferencia) {
      revalidatePath("/pedidos");
      revalidatePath(`/pedidos/${resultado.conferencia.pedidoId}`);
    }
    return { ...resultado, conferencia: retratoPeloAcesso(resultado?.conferencia ?? null, (recurso, nivel) => sessao.pode(recurso, nivel)) };
  } catch (erro) {
    console.error("[conferencia de vendas]", erro);
    return { ok: false, erro: "Não foi possível concluir. Tente de novo." };
  }
}

export async function abrirConferenciaAcao(entrada) {
  const negado = await negarSemAcesso(ACESSO, "executar");
  if (negado) return negado;
  if (!ehTexto(entrada)) return INVALIDO;
  return protegendo((login) => abrirConferencia(entrada, { login }));
}

export async function biparAcao(conferenciaId, texto) {
  const negado = await negarSemAcesso(ACESSO, "executar");
  if (negado) return negado;
  if (!ehTexto(conferenciaId) || !ehTexto(texto)) return INVALIDO;
  return protegendo((login) => bipar(conferenciaId, texto, { login }));
}

export async function aceitarLinhaAcao(linhaId) {
  const negado = await negarSemAcesso(ACESSO, "executar");
  if (negado) return negado;
  if (!ehTexto(linhaId)) return INVALIDO;
  return protegendo((login) => aceitarLinha(linhaId, { login }));
}

export async function desfazerLinhaAcao(linhaId) {
  const negado = await negarSemAcesso(ACESSO, "executar");
  if (negado) return negado;
  if (!ehTexto(linhaId)) return INVALIDO;
  return protegendo((login) => desfazerLinha(linhaId, { login }));
}

/** Com a nota ou a etiqueta, a 1a chamada volta `confirmar` (o aviso); a tela pergunta e chama de novo com `confirmado`. */
export async function reabrirConferenciaAcao(conferenciaId, confirmado = false) {
  const negado = await negarSemAcesso(ACESSO, "executar");
  if (negado) return negado;
  if (!ehTexto(conferenciaId) || typeof confirmado !== "boolean") return INVALIDO;
  return protegendo((login) => reabrirConferencia(conferenciaId, { login, confirmado }));
}

/** Entrega 2: a embalagem da venda conferida e o peso do pacote (o calculado ou o da balanca). */
export async function escolherEmbalagemAcao(conferenciaId, embalagemId, pesoKg) {
  const negado = await negarSemAcesso(ACESSO, "executar");
  if (negado) return negado;
  if (!ehTexto(conferenciaId) || !ehTexto(embalagemId) || !["string", "number"].includes(typeof pesoKg)) return INVALIDO;
  return protegendo((login) => escolherEmbalagem(conferenciaId, { embalagemId, pesoKg }, { login }));
}

export async function tirarEmbalagemAcao(conferenciaId) {
  const negado = await negarSemAcesso(ACESSO, "executar");
  if (negado) return negado;
  if (!ehTexto(conferenciaId)) return INVALIDO;
  return protegendo(() => tirarEmbalagem(conferenciaId));
}

/**
 * Entrega 3a: "Buscar nota" (a nota emitida fora do Rise, a mao no painel do Bling ou do ML). So le a venda no canal; nada e
 * escrito la. O e-mail ao cliente (Bling e Loja Integrada) sai pelo gancho `aoAutorizarDaNota`, sem esperar.
 */
export async function buscarNotaAcao(conferenciaId) {
  const negado = await negarSemAcesso(ACESSO, "executar");
  if (negado) return negado;
  if (!ehTexto(conferenciaId)) return INVALIDO;
  return protegendo(() => buscarNotaDaConferencia(conferenciaId, { aoAutorizar: aoAutorizarDaNota }));
}

/**
 * Entrega 3a: "Informar nota" pelo XML (e o PDF, se houver), para a nota emitida onde o Rise nao le. FormData com `xml`,
 * `pdf` (opcional) e `forcarValor` ("1" no "Usar assim mesmo"; so o valor diferente pode ser forcado). Quem informa a nota
 * e quem a emite: a mesma permissao do Gerar NF. O e-mail ao cliente sai pelo gancho `aoAutorizarDaNota`, sem esperar.
 */
export async function informarNotaAcao(conferenciaId, formData) {
  const negado = (await negarSemAcesso("acao.pedidos.emitirNF", "executar")) ?? (await negarSemAcesso(ACESSO, "executar"));
  if (negado) return negado;
  if (!ehTexto(conferenciaId) || !(formData instanceof FormData)) return INVALIDO;
  const arquivo = async (campo) => {
    const dado = formData.get(campo);
    return dado && typeof dado === "object" && typeof dado.arrayBuffer === "function" && dado.size > 0 ? Buffer.from(await dado.arrayBuffer()) : null;
  };
  const xml = await arquivo("xml");
  const pdf = await arquivo("pdf");
  const forcarValor = formData.get("forcarValor") === "1";
  return protegendo((login) => informarNotaPeloXml(conferenciaId, { xml, pdf }, { login, forcarValor, aoAutorizar: aoAutorizarDaNota }));
}

// A emissao e o atualizar devolvem o registro cru da conferencia; a tela trabalha com o retrato (com os passos de agora).
async function comRetrato(resposta, conferenciaId) {
  return { ...resposta, conferencia: await retratoDaConferencia(conferenciaId) };
}

/**
 * Entrega 3a e 3: "Gerar NF". A venda do Mercado Livre emite pelo emissor do ML (`notaML.js`); as demais seguem o Bling
 * (`notaBling.js`, que recusa quem nao e do Bling como sempre). A regra e as travas moram nessas duas bibliotecas. Quem emite
 * a nota tambem confere, como o Informar nota. O e-mail ao cliente sai pelo gancho `aoAutorizarDaNota` (que filtra o canal),
 * sem esperar. Uma excecao do banco ou do canal vira a frase de sempre do `protegendo`: o botao nunca fica mudo.
 */
export async function emitirNotaAcao(conferenciaId) {
  const negado = (await negarSemAcesso("acao.pedidos.emitirNF", "executar")) ?? (await negarSemAcesso(ACESSO, "executar"));
  if (negado) return negado;
  if (!ehTexto(conferenciaId)) return INVALIDO;
  return protegendo(async (login) => {
    const resposta =
      (await origemDaConferencia(conferenciaId)) === "MERCADO_LIVRE"
        ? await emitirNotaDoML(conferenciaId, { login, aoAutorizar: aoAutorizarDaNota })
        : await emitirNotaDaConferencia(conferenciaId, { login, aoAutorizar: aoAutorizarDaNota });
    return comRetrato(resposta, conferenciaId);
  });
}

/**
 * So relê o retrato, sem gravar nada. A tela usa ao fechar a compra da etiqueta: o `abrirConferencia` alinha com a venda e
 * acerta a situacao, e numa venda mudada reabria a conferencia concluida e soltava a embalagem logo depois da compra.
 */
export async function lerConferenciaAcao(conferenciaId) {
  const negado = await negarSemAcesso(ACESSO, "executar");
  if (negado) return negado;
  if (!ehTexto(conferenciaId)) return INVALIDO;
  return protegendo(async () => {
    const conferencia = await retratoDaConferencia(conferenciaId);
    return conferencia ? { ok: true, conferencia } : { ok: false, erro: "Conferência não encontrada. Bipe a folha de novo." };
  });
}

/** O "Atualizar" (Sefaz demorando) e o "Verificar" (nota incerta): so le o canal que emite (Bling ou emissor do ML). */
export async function atualizarNotaAcao(conferenciaId) {
  const negado = await negarSemAcesso(ACESSO, "executar");
  if (negado) return negado;
  if (!ehTexto(conferenciaId)) return INVALIDO;
  return protegendo(async () => {
    const resposta =
      (await origemDaConferencia(conferenciaId)) === "MERCADO_LIVRE"
        ? await atualizarNotaDoML(conferenciaId, { aoAutorizar: aoAutorizarDaNota })
        : await atualizarNotaDaConferencia(conferenciaId, { aoAutorizar: aoAutorizarDaNota });
    return comRetrato(resposta, conferenciaId);
  });
}

/**
 * "Conferi no Bling / no Mercado Livre: não há nota": tira a marca do envio sem resposta (relendo o canal antes). Libera o
 * Gerar, entao vale a mesma permissao de quem emite a nota. O canal da venda escolhe o emissor.
 */
export async function confirmarSemNotaNoCanalAcao(conferenciaId) {
  const negado = (await negarSemAcesso("acao.pedidos.emitirNF", "executar")) ?? (await negarSemAcesso(ACESSO, "executar"));
  if (negado) return negado;
  if (!ehTexto(conferenciaId)) return INVALIDO;
  return protegendo(async (login) => {
    const resposta =
      (await origemDaConferencia(conferenciaId)) === "MERCADO_LIVRE"
        ? await confirmarSemNotaNoML(conferenciaId, { login, aoAutorizar: aoAutorizarDaNota })
        : await confirmarSemNotaNoBling(conferenciaId, { login, aoAutorizar: aoAutorizarDaNota });
    return comRetrato(resposta, conferenciaId);
  });
}

/** "Imprimir NF": grava quem e quando na 1a vez e devolve o link do arquivo que o canal deu. */
export async function imprimirNotaAcao(conferenciaId) {
  const negado = await negarSemAcesso(ACESSO, "executar");
  if (negado) return negado;
  if (!ehTexto(conferenciaId)) return INVALIDO;
  return protegendo((login) => marcarNotaImpressa(conferenciaId, { login }));
}

/** "Reenviar e-mail" da nota ao cliente (Bling e Loja Integrada), com a frase curta do que aconteceu. */
export async function reenviarEmailDaNotaAcao(conferenciaId) {
  const negado = await negarSemAcesso(ACESSO, "executar");
  if (negado) return negado;
  if (!ehTexto(conferenciaId)) return INVALIDO;
  return protegendo(async () => comRetrato(mensagemDoReenvio(await enviarEmailDaNota(conferenciaId, { reenviar: true })), conferenciaId));
}

/** O "Como vai" da venda: TRANSPORTADORA, MOTOBOY ou RETIRADA. */
export async function escolherComoVaiAcao(conferenciaId, comoVai) {
  const negado = await negarSemAcesso(ACESSO, "executar");
  if (negado) return negado;
  if (!ehTexto(conferenciaId) || typeof comoVai !== "string") return INVALIDO;
  return protegendo((login) => escolherComoVai(conferenciaId, comoVai, { login }));
}

// As acoes da etiqueta gastam saldo ou mexem no que ja foi comprado: valem as duas permissoes, a de comprar etiqueta e a de conferir.
const negarSemAcessoAEtiqueta = async () => (await negarSemAcesso("acao.envios.comprarEtiqueta", "executar")) ?? (await negarSemAcesso(ACESSO, "executar"));

/** Prepara a etiqueta do Melhor Envio com a chave da nota; a compra segue na janela de compra (valor e saldo antes de gastar). */
export async function prepararEtiquetaAcao(conferenciaId) {
  const negado = await negarSemAcessoAEtiqueta();
  if (negado) return negado;
  if (!ehTexto(conferenciaId)) return INVALIDO;
  return protegendo((login) => prepararEtiquetaDaConferencia(conferenciaId, { login }));
}

/** "Informar etiqueta": a comprada fora do Rise (rastreio e transportadora). `FormData` ou objeto. */
export async function informarEtiquetaAcao(conferenciaId, dados) {
  const negado = await negarSemAcessoAEtiqueta();
  if (negado) return negado;
  const rastreio = dados instanceof FormData ? dados.get("rastreio") : dados?.rastreio;
  const transportadora = dados instanceof FormData ? dados.get("transportadora") : dados?.transportadora;
  if (!ehTexto(conferenciaId) || typeof rastreio !== "string" || (transportadora != null && typeof transportadora !== "string")) return INVALIDO;
  return protegendo((login) => informarEtiqueta(conferenciaId, { rastreio, transportadora }, { login }));
}

/** O Desfazer da etiqueta informada a mao. */
export async function tirarEtiquetaInformadaAcao(conferenciaId) {
  const negado = await negarSemAcessoAEtiqueta();
  if (negado) return negado;
  if (!ehTexto(conferenciaId)) return INVALIDO;
  return protegendo(() => tirarEtiquetaInformada(conferenciaId));
}

/** "Imprimir etiqueta": o link da pagina do Melhor Envio, ou a etiqueta do Rise (motoboy e retirada). */
export async function imprimirEtiquetaAcao(conferenciaId) {
  const negado = await negarSemAcessoAEtiqueta();
  if (negado) return negado;
  if (!ehTexto(conferenciaId)) return INVALIDO;
  return protegendo((login) => marcarEtiquetaImpressa(conferenciaId, { login }));
}

/**
 * Venda do ML com a impressora do ML no ar: a etiqueta vai direto para a fila do programa do PC, sem abrir o PDF. A venda so
 * conta como impressa quando a impressora responde. `abrirPdf` na recusa = a tela oferece o PDF (o caminho de hoje).
 */
export async function imprimirEtiquetaDiretoAcao(conferenciaId) {
  const negado = await negarSemAcessoAEtiqueta();
  if (negado) return negado;
  if (!ehTexto(conferenciaId)) return INVALIDO;
  return protegendo(async (login) => ({ ...(await imprimirEtiquetaDoMLDireto(conferenciaId, { login })), conferencia: await retratoDaConferencia(conferenciaId) }));
}

/**
 * A tela pergunta a cada segundo enquanto a etiqueta imprime: so o trabalho, leve. O retrato inteiro volta quando o trabalho
 * termina (o passo pode ter virado "feito"), e nao a cada segundo.
 */
export async function estadoDaEtiquetaAcao(conferenciaId) {
  const negado = await negarSemAcessoAEtiqueta();
  if (negado) return negado;
  if (!ehTexto(conferenciaId)) return INVALIDO;
  return protegendo(async () => {
    const trabalho = await estadoDaEtiquetaDaConferencia(conferenciaId);
    const terminou = trabalho && !["PENDENTE", "IMPRIMINDO"].includes(trabalho.situacao);
    return { ok: true, trabalho, ...(terminou ? { conferencia: await retratoDaConferencia(conferenciaId) } : {}) };
  });
}

/** O Cancelar de quando o programa do PC nao pegou a etiqueta: tira da fila o que ainda nao foi para a impressora. */
export async function cancelarEtiquetaAcao(conferenciaId) {
  const negado = await negarSemAcessoAEtiqueta();
  if (negado) return negado;
  if (!ehTexto(conferenciaId)) return INVALIDO;
  return protegendo(async () => ({ ...(await cancelarEtiquetaDaConferencia(conferenciaId)), conferencia: await retratoDaConferencia(conferenciaId) }));
}
