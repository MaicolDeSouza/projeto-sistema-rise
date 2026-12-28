import { readFile, stat } from "node:fs/promises";
import path from "node:path";

import { prisma } from "@/lib/db";
import { arquivosDaNota } from "@/lib/conferencia/banco";
import { NOTA_AUTORIZADA } from "@/lib/conferencia/passos";
import { enviarEmail } from "@/lib/email/enviar";
import { config } from "@/lib/integracoes/config";
import { listaDeEmails } from "@/lib/pedidos/extras";
import { baixarArquivoDaNota, pdfDoXmlDaNota, xmlDaNotaDoBling } from "@/lib/pedidos/notaGuardada";

/**
 * O e-mail da nota fiscal ao cliente (conferencia de vendas, entrega 3a, Task 4): o PDF e o XML anexados, uma vez por nota.
 * So Bling e Loja Integrada (o ML manda a propria nota). O Rise emite a nota com `enviarEmail=false` no Bling: quem manda
 * e este arquivo, para o texto e o remetente serem os da 4hobby.
 *
 * Tres caminhos chegam aqui, e os tres sao seguros juntos:
 *  - o gancho `aoAutorizarDaNota` (atalho: a nota acabou de ser autorizada pelo Gerar NF, Buscar nota ou Informar nota);
 *  - a passada do worker por ESTADO (`enviarEmailsDaNotaPendentes`), porque a leitura normal de 5 min pode autorizar a nota
 *    antes de qualquer gancho (ruling R11);
 *  - o botao "Reenviar" (`reenviar: true`).
 * O que impede o e-mail em dobro e a RESERVA: um `updateMany` condicional marca a linha "ENVIANDO" e so quem a ganhou manda.
 */

export const TENTATIVAS_DO_EMAIL = 3;
/** Depois da 1a falha tenta em 10 min; depois da 2a, em 1 h; a 3a falha encerra e avisa no Telegram. */
const ESPERAS_MS = [10 * 60 * 1000, 60 * 60 * 1000];
/** Uma reserva que ninguem concluiu (processo morto no meio) volta a valer depois disto. */
const VALIDADE_DA_RESERVA_MS = 5 * 60 * 1000;
const LIMITE_DO_ARQUIVO = 5 * 1024 * 1024;
const CANAIS_QUE_RECEBEM = new Set(["BLING", "LOJA_INTEGRADA"]);
const PASTA_DAS_NOTAS = "dados/notas/";
const EMAIL_VALIDO = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;

export const ASSUNTO_DA_NOTA = (numeroDaVenda) => `Nota fiscal da sua compra na 4hobby (Venda ${numeroDaVenda})`;

/**
 * Os e-mails da nota (cadastro do cliente) primeiro, depois os mesmos do aviso de postagem; sem repetir. Sem os do rastreio,
 * o 1o VALIDO entre o do canal e o do cliente (revisao final, M-1): pegar o do canal so por estar preenchido deixava um
 * e-mail invalido do canal esconder o do cliente, e o "Reenviar" depois de corrigir o cadastro nunca chegava.
 */
export function destinatariosDaNota(pedido) {
  // Os e-mails digitados no cartao Nota fiscal da venda (24/12/2026) valem so para ela e passam na frente do cadastro.
  const daVenda = pedido?.extrasDoRise?.emailsNf;
  if (typeof daVenda === "string" && listaDeEmails(daVenda).validos.length) return listaDeEmails(daVenda).validos;
  const cliente = pedido?.cliente ?? {};
  const doRastreio = (cliente.emailsRastreio ?? []).filter(Boolean);
  const doComprador = [pedido?.emailDoComprador, cliente.email].map((email) => String(email ?? "").trim()).find((email) => EMAIL_VALIDO.test(email));
  const lista = [...(cliente.emailsNotaFiscal ?? []), ...(doRastreio.length ? doRastreio : [doComprador])];
  const vistos = new Set();
  return lista
    .map((email) => String(email ?? "").trim())
    .filter((email) => EMAIL_VALIDO.test(email) && !vistos.has(email.toLowerCase()) && vistos.add(email.toLowerCase()));
}

/** Corpo curto no molde do aviso de postagem: nome, nota, o que segue em anexo e a assinatura. */
export function textoDoEmailDaNota({ nome, numero, numeroDaVenda, anexos }) {
  const primeiro = String(nome ?? "").trim().split(/\s+/)[0] || "cliente";
  // Nota informada a mao pode nao ter PDF: o texto diz so o que de fato segue.
  const qual = anexos.pdf && anexos.xml ? "o PDF e o XML" : anexos.pdf ? "o PDF" : "o XML";
  return [`Olá, ${primeiro}!`, `Segue em anexo ${qual} da nota fiscal ${numero ?? ""} da sua compra na 4hobby (Venda ${numeroDaVenda}).`.replace("fiscal  da", "fiscal da"), "Obrigado pela compra!", "Equipe 4hobby"].join("\n\n");
}

const caminhoSeguro = (caminho) => typeof caminho === "string" && caminho.startsWith(PASTA_DAS_NOTAS) && !caminho.includes("..");

async function lerDoDisco(caminho) {
  if (!caminhoSeguro(caminho)) throw new Error("caminho de arquivo inválido");
  const absoluto = path.resolve(process.cwd(), caminho);
  if ((await stat(absoluto)).size > LIMITE_DO_ARQUIVO) throw new Error("arquivo acima de 5 MB");
  return readFile(absoluto);
}

/**
 * Junta o PDF e o XML da nota. A ordem e fixa (ruling R4/R12): primeiro os arquivos que a pessoa informou, lidos SO por
 * `arquivosDaNota` (que confere a chave da nota atual); depois a nota do Bling guardada no Rise, com o PDF montado do XML
 * (o link do PDF do Bling abre uma pagina que pede o CNPJ); por fim os links do canal. Sem origem para um arquivo ele fica
 * de fora (o texto diz); link que nao e https ou que falha no download LANCA (vira FALHA e tenta de novo). O link que nao
 * devolve um PDF de verdade fica de fora: pagina de site nunca vai ao cliente com nome de PDF.
 */
async function juntarArquivos(conferencia, pedido, baixar) {
  const nf = pedido.nf ?? {};
  const manuais = arquivosDaNota(conferencia, pedido);
  const buscar = async (manual, link, conteudoDireto) => {
    if (manual) return lerDoDisco(manual);
    const texto = String(link ?? "").trim();
    if (conteudoDireto && texto.startsWith("<")) return Buffer.from(texto);
    if (!texto) return null;
    if (!/^https:\/\//i.test(texto)) throw new Error("o link do arquivo não é https");
    return baixar(texto);
  };
  const doBling = nf.origem === "BLING" && !manuais;
  const xml = doBling ? await xmlDaNotaDoBling(nf, { baixar }) : await buscar(manuais?.xml ?? null, nf.urlXml || nf.xml, true);
  const montado = doBling && xml ? await pdfDoXmlDaNota(nf, xml) : null;
  if (montado) return { pdf: montado, xml };
  const pdf = await buscar(manuais?.pdf ?? null, nf.urlPdf, false);
  return { pdf: pdf && ehPdf(pdf) ? pdf : null, xml };
}

const ehPdf = (bytes) => Buffer.from(bytes).subarray(0, 4).toString("latin1") === "%PDF";

/** Assunto, texto e anexos do e-mail da nota de uma venda; null sem PDF nem XML. O envio e o script de teste usam o mesmo. */
export async function montarEmailDaNota(conferencia, pedido, { baixar = baixarArquivoDaNota } = {}) {
  const { pdf, xml } = await juntarArquivos(conferencia, pedido, baixar);
  if (!pdf && !xml) return null;
  const numero = pedido.nf?.numero ?? "";
  const base = `NF-${String(numero || pedido.nf?.chave || "nota").replace(/[^\w.-]/g, "")}`;
  return {
    assunto: ASSUNTO_DA_NOTA(pedido.numeroDaVenda),
    texto: textoDoEmailDaNota({ nome: pedido.nomeDoComprador, numero, numeroDaVenda: pedido.numeroDaVenda, anexos: { pdf: Boolean(pdf), xml: Boolean(xml) } }),
    anexos: [...(pdf ? [{ nome: `${base}.pdf`, conteudo: pdf, tipo: "application/pdf" }] : []), ...(xml ? [{ nome: `${base}.xml`, conteudo: xml, tipo: "application/xml" }] : [])],
  };
}

/** A nota tem trava propria (28/12/2026): liberar a nota ao cliente nao liga junto o aviso automatico de postagem do frete. */
const travasDaNota = () => ({ ...config.travas, emailEnvio: config.travas.emailEnvio || config.travas.emailDaNota });

const gravar = (id, dados) => prisma.conferenciaDeVenda.update({ where: { id }, data: dados });
const resposta = (resultado, extra = {}) => ({ ok: resultado === "ENVIADO" || resultado === "TRAVA" || resultado === "SEM_EMAIL", resultado, ...extra });

/**
 * Manda o e-mail da nota da venda conferida. Sem `reenviar`, uma nota so sai uma vez (resultado ENVIADO, TRAVA e SEM_EMAIL
 * nao repetem sozinhos; FALHA repete pela agenda). `transporte`, `baixar` e `travas` so o teste passa.
 * @returns {Promise<{ ok: boolean, resultado: string|null, erro?: string, jaTratado?: true }>}
 */
export async function enviarEmailDaNota(conferenciaId, { reenviar = false, transporte = undefined, baixar = baixarArquivoDaNota, travas = travasDaNota(), agora = undefined, relogio = undefined } = {}) {
  // O relogio e lido NA HORA de cada marca (reserva, falha, resultado): numa passada longa a reserva de uma venda do fim nao pode
  // nascer com a hora do comeco, ja vencida. `agora` fixo so o teste passa.
  const hora = relogio ?? (agora !== undefined ? () => new Date(agora) : () => new Date());
  const conferencia = await prisma.conferenciaDeVenda.findUnique({
    where: { id: String(conferenciaId ?? "") },
    include: { pedido: { include: { cliente: { select: { email: true, emailsRastreio: true, emailsNotaFiscal: true } } } } },
  });
  if (!conferencia) return { ok: false, resultado: null, erro: "Conferência não encontrada." };
  const { pedido } = conferencia;
  if (!CANAIS_QUE_RECEBEM.has(pedido.origem)) return { ok: false, resultado: null, erro: "Este canal manda a própria nota ao cliente." };
  if (!NOTA_AUTORIZADA.has(String(pedido.nf?.status ?? "").toLowerCase())) return { ok: false, resultado: null, erro: "A nota ainda não está autorizada." };

  // A reserva: so quem a ganha segue. O que vale pegar depende do pedido (primeiro envio, nova tentativa, reenvio).
  const naReserva = hora();
  const vencida = { emailDaNotaResultado: "ENVIANDO", emailDaNotaEm: { lt: new Date(naReserva.getTime() - VALIDADE_DA_RESERVA_MS) } };
  const podePegar = reenviar
    ? [{ emailDaNotaResultado: null }, { emailDaNotaResultado: { not: "ENVIANDO" } }, vencida]
    : [{ emailDaNotaResultado: null }, { emailDaNotaResultado: { startsWith: "FALHA" }, emailDaNotaProximaEm: { lte: naReserva }, emailDaNotaTentativas: { lt: TENTATIVAS_DO_EMAIL } }, vencida];
  const reservada = await prisma.conferenciaDeVenda.updateMany({
    where: { id: conferencia.id, OR: podePegar },
    data: { emailDaNotaResultado: "ENVIANDO", emailDaNotaEm: naReserva },
  });
  if (reservada.count === 0) {
    const atual = await prisma.conferenciaDeVenda.findUnique({ where: { id: conferencia.id }, select: { emailDaNotaResultado: true } });
    return { ok: true, resultado: atual?.emailDaNotaResultado ?? null, jaTratado: true };
  }

  const tentativasAntes = reenviar ? 0 : (conferencia.emailDaNotaTentativas ?? 0);
  const falhou = async (motivo) => {
    const tentativas = tentativasAntes + 1;
    const quando = hora();
    const proxima = tentativas < TENTATIVAS_DO_EMAIL ? new Date(quando.getTime() + ESPERAS_MS[tentativas - 1]) : null;
    const texto = `FALHA: ${String(motivo).slice(0, 180)}`;
    await gravar(conferencia.id, { emailDaNotaResultado: texto, emailDaNotaEm: quando, emailDaNotaTentativas: tentativas, emailDaNotaProximaEm: proxima });
    return { ok: false, resultado: "FALHA", erro: texto };
  };
  const registrar = async (resultado) => {
    await gravar(conferencia.id, { emailDaNotaResultado: resultado, emailDaNotaEm: hora(), emailDaNotaProximaEm: null, emailDaNotaTentativas: tentativasAntes + (resultado === "ENVIADO" ? 1 : 0) });
    return resposta(resultado);
  };

  try {
    // A trava de e-mail fecha antes de qualquer trabalho: o PC nunca baixa nem manda nada a cliente de verdade.
    if (!travas?.emailEnvio) return await registrar("TRAVA");
    const para = destinatariosDaNota(pedido);
    if (para.length === 0) return await registrar("SEM_EMAIL");

    const mensagem = await montarEmailDaNota(conferencia, pedido, { baixar });
    if (!mensagem) return await falhou("a nota ainda não tem PDF nem XML para anexar");
    const enviado = await enviarEmail({ para: para.join(", "), ...mensagem }, { transporte, travas });
    if (enviado.trava) return await registrar("TRAVA");
    if (!enviado.ok) return await falhou(enviado.erro);
    console.info(`[conferencia] e-mail da nota da venda ${pedido.numeroDaVenda} enviado`);
    return await registrar("ENVIADO");
  } catch (erro) {
    // Nada de exceção deixa a reserva presa: o motivo vai para a linha e a agenda tenta de novo.
    return falhou(erro?.message ?? erro);
  }
}

// ---- O gancho (atalho) ----

const emCurso = new Set();

/**
 * O gancho real de `aoAutorizar`: dispara o e-mail SEM esperar (a resposta da acao nao fica presa em download e SMTP) e nunca
 * lanca. A passada do worker apanha o que o atalho perder.
 */
export function aoAutorizarDaNota(conferenciaId, opcoes = {}) {
  const trabalho = enviarEmailDaNota(conferenciaId, opcoes)
    .catch((erro) => console.error("[conferencia] e-mail da nota", conferenciaId, erro?.message ?? erro))
    .finally(() => emCurso.delete(trabalho));
  emCurso.add(trabalho);
}

/** So o teste usa: espera os e-mails disparados pelo gancho terminarem. */
export async function esperarEmailsDoGancho() {
  while (emCurso.size) await Promise.allSettled([...emCurso]);
}

// ---- A passada do worker, por estado (ruling R11) ----

/**
 * Manda o e-mail das vendas conferidas de Bling e Loja Integrada com a nota autorizada e o e-mail ainda sem resolver
 * (nunca tentado, ou FALHA com a proxima tentativa vencida e menos de 3 feitas). So as concluidas de `desde` em diante: o
 * deploy nao manda e-mail das vendas antigas (a rotina grava `desde` na primeira passada). Janela de 7 dias, `limite`
 * por volta; nunca lanca.
 */
export async function enviarEmailsDaNotaPendentes({ desde, agora = undefined, relogio = undefined, limite = 10, transporte = undefined, baixar = undefined, travas = undefined } = {}) {
  // Cada venda le o relogio na hora da sua propria reserva (ver `enviarEmailDaNota`); aqui o relogio so escolhe quem entra.
  const hora = relogio ?? (agora !== undefined ? () => new Date(agora) : () => new Date());
  const inicio = hora();
  const resultado = { vistos: 0, enviados: 0, falhas: 0, erros: [] };
  try {
    const candidatas = await prisma.conferenciaDeVenda.findMany({
      where: {
        concluidaEm: { gte: new Date(Math.max(new Date(desde).getTime(), inicio.getTime() - 7 * 24 * 60 * 60 * 1000)) },
        pedido: { origem: { in: [...CANAIS_QUE_RECEBEM] } },
        OR: [
          { emailDaNotaResultado: null },
          { emailDaNotaResultado: { startsWith: "FALHA" }, emailDaNotaProximaEm: { lte: inicio }, emailDaNotaTentativas: { lt: TENTATIVAS_DO_EMAIL } },
          { emailDaNotaResultado: "ENVIANDO", emailDaNotaEm: { lt: new Date(inicio.getTime() - VALIDADE_DA_RESERVA_MS) } },
        ],
      },
      orderBy: { concluidaEm: "asc" },
      select: { id: true, pedido: { select: { nf: true } } },
    });
    const prontas = candidatas.filter((c) => NOTA_AUTORIZADA.has(String(c.pedido?.nf?.status ?? "").toLowerCase())).slice(0, limite);
    for (const { id } of prontas) {
      resultado.vistos += 1;
      const r = await enviarEmailDaNota(id, { relogio: hora, transporte, ...(baixar ? { baixar } : {}), ...(travas ? { travas } : {}) });
      if (r.resultado === "ENVIADO") resultado.enviados += 1;
      else if (r.resultado === "FALHA") {
        resultado.falhas += 1;
        if (resultado.erros.length < 5) resultado.erros.push(`${id}: ${r.erro}`);
      }
    }
  } catch (erro) {
    resultado.erros.push(String(erro?.message ?? erro));
  }
  return resultado;
}

const LINHA_DO_MARCO = "emailsDaNota-desde";

/**
 * A rotina do worker: a 1a passada grava o instante em que o e-mail por estado comecou a valer (o deploy), e dali em diante
 * so as vendas conferidas depois dele entram. Nunca lanca.
 */
export async function rodarEmailsDaNota({ agora = undefined, ...opcoes } = {}) {
  try {
    let linha = await prisma.rotinaDoWorker.findUnique({ where: { id: LINHA_DO_MARCO } });
    if (!linha) {
      linha = await prisma.rotinaDoWorker.upsert({ where: { id: LINHA_DO_MARCO }, create: { id: LINHA_DO_MARCO, dados: { desde: new Date(agora ?? Date.now()).toISOString() } }, update: {} });
    }
    return await enviarEmailsDaNotaPendentes({ desde: linha.dados?.desde ?? new Date(agora ?? Date.now()), ...(agora !== undefined ? { agora } : {}), ...opcoes });
  } catch (erro) {
    return { vistos: 0, enviados: 0, falhas: 1, erros: [String(erro?.message ?? erro)] };
  }
}

/**
 * A resposta curta do "Reenviar e-mail" para a tela, a partir do que `enviarEmailDaNota` devolveu. So o ENVIADO e sucesso:
 * trava, cliente sem e-mail e falha sao frases que a pessoa precisa ler.
 * @returns {{ ok: true, mensagem: string } | { ok: false, erro: string }}
 */
export function mensagemDoReenvio(resposta) {
  if (resposta?.jaTratado) return { ok: false, erro: "O e-mail já está sendo enviado." };
  if (resposta?.resultado === "ENVIADO") return { ok: true, mensagem: "E-mail enviado ao cliente." };
  if (resposta?.resultado === "TRAVA") return { ok: false, erro: "O envio de e-mail está desligado neste ambiente." };
  if (resposta?.resultado === "SEM_EMAIL") return { ok: false, erro: "O cliente não tem e-mail cadastrado." };
  if (resposta?.resultado === "FALHA") return { ok: false, erro: `Não consegui enviar: ${String(resposta.erro ?? "").replace(/^FALHA:\s*/, "").replace(/\.$/, "")}.` };
  return { ok: false, erro: resposta?.erro ?? "Não foi possível enviar o e-mail." };
}
