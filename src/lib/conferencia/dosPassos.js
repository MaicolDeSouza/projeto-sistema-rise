import { config, notaLiberada } from "@/lib/integracoes/config";
import { envioParaATela, lerEnvioDoPedido } from "@/lib/frete/envios";
import { comoVaiSugerido, passosDaVenda } from "@/lib/conferencia/passos";
import { destinoDaNF, linkDaNotaNoBling } from "@/lib/pedidos/nf";

/**
 * Os passos da venda conferida lidos do banco (entrega 3a): junta o que `passosDaVenda` (regra pura) precisa, o envio vivo
 * do Rise e as travas. Fica fora de `banco.js` porque a tela da venda (`pedidos/banco.js`) tambem o usa, e `banco.js` ja
 * importa `pedidos/banco.js`.
 */

/** As travas como `passosDaVenda` as espera. `travas` so o teste injeta. */
export function travasDosPassos(origem, travas = config.travas) {
  return {
    nota: notaLiberada(origem, travas),
    // Sem `motivo`, o passo usa o texto padrao da trava de compra.
    etiqueta: travas.freteCompra ? { ok: true } : { ok: false },
  };
}

/**
 * Os passos de uma conferencia (registro do banco com as colunas) e do pedido (`origem`, `nf`, `envio`, `id`).
 * @returns {Promise<{ passos: object[], envio: object|null }>} `envio` e o envio vivo do Rise, ja sem remetente e destinatario.
 */
export async function passosDaConferencia(conferencia, pedido, { travas = config.travas, envio: envioLido } = {}) {
  // `envioLido` (opcional): quem calcula muitas vendas de uma vez le os envios numa consulta so (conferidas paradas).
  const envio = envioLido !== undefined ? envioLido : await lerEnvioDoPedido(pedido.id);
  const passos = passosDaVenda({ conferencia, pedido, envio, travas: travasDosPassos(pedido.origem, travas) });
  return { passos, envio: envioParaATela(envio) };
}

/** A nota da venda como a tela a mostra: a do pedido e o que a conferencia sabe dela (nada de link nem de dado do cliente). */
export function notaParaATela(conferencia, pedido) {
  const nf = pedido?.nf ?? null;
  return {
    numero: nf?.numero ?? null,
    serie: nf?.serie ?? null,
    chave: nf?.chave ?? null,
    status: nf?.status ?? null,
    origem: nf?.origem ?? null,
    manual: Boolean(nf?.manual),
    // O PDF que o canal deu para imprimir (o link em si fica no servidor).
    temPdf: nf ? !destinoDaNF(nf, "pdf").erro : false,
    // A nota no painel do Bling: o "Abrir no Bling" e a excecao declarada ao Desfazer (cancelar nota e la).
    noBling: linkDaNotaNoBling(nf),
    erro: conferencia.notaErro ?? null,
    incerta: Boolean(conferencia.notaIncerta),
    origemDaEmissao: conferencia.notaOrigem ?? null,
    por: conferencia.notaPor ?? null,
    em: conferencia.notaEm ?? null,
    impressaPor: conferencia.notaImpressaPor ?? null,
    impressaEm: conferencia.notaImpressaEm ?? null,
    emailResultado: conferencia.emailDaNotaResultado ?? null,
    emailEm: conferencia.emailDaNotaEm ?? null,
  };
}

/**
 * Tudo o que a tela precisa dos passos de uma venda conferida: `passos`, `comoVai` (a escolha ou a sugestao), quem escolheu,
 * a `nota`, a etiqueta informada a mao e o `envio` do Rise. Null enquanto a conferencia nao esta concluida.
 */
export async function dadosDosPassos(conferencia, pedido, opcoes = {}) {
  if (!conferencia || conferencia.situacao !== "CONCLUIDA") return null;
  const { passos, envio } = await passosDaConferencia(conferencia, pedido, opcoes);
  return {
    passos,
    comoVai: conferencia.comoVai ?? comoVaiSugerido(pedido),
    comoVaiPor: conferencia.comoVaiPor ?? null,
    nota: notaParaATela(conferencia, pedido),
    envio,
    etiquetaManual: conferencia.etiquetaManual ?? null,
    etiquetaImpressaPor: conferencia.etiquetaImpressaPor ?? null,
    etiquetaImpressaEm: conferencia.etiquetaImpressaEm ?? null,
  };
}
