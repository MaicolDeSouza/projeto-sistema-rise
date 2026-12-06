/**
 * Regra PURA dos quatro passos da venda na janela "Conferir vendas" (Gerar NF, Imprimir NF, Gerar etiqueta, Imprimir
 * etiqueta) e a sugestao do "Como vai". Sem banco e sem rede: quem chama passa os dados ja lidos, inclusive as travas
 * (`{ nota: { ok, motivo? }, etiqueta: { ok, motivo? } }`, calculadas por `notaLiberada` e pela trava do frete).
 *
 * Estados: "feito" | "aberto" (a pessoa pode agir) | "fechado" (falta algo antes; `motivo` diz o que) | "esperando"
 * (a Sefaz ainda nao respondeu) | "incerta" (nao se sabe se o Bling criou a nota; a tela mostra "Verificar").
 */

import { SEM_PACOTE_NA_LI } from "../pedidos/status.js";

// Situacoes da nota que valem como autorizada: as do Bling (SITUACAO_DA_NFE) e a do canal ("authorized").
const NOTA_AUTORIZADA = new Set(["autorizada", "emitida_danfe", "authorized"]);

// Situacoes em que a Sefaz (ou o Bling) ainda nao fechou a nota. "pendente" e ambigua: o Bling a usa para a nota ainda
// em digitacao, entao so conta como espera depois que o Rise mandou emitir (`notaEmissaoEm`).
const NOTA_ESPERANDO = new Set(["enviada_aguardando_protocolo", "aguardando_recibo", "registrada", "consulta_situacao", "processing"]);
const NOTA_ESPERANDO_SE_EMITIDA = new Set(["pendente", "pending"]);

const NOTA_RECUSADA = new Set(["rejeitada", "denegada"]);

// Etiqueta comprada no Melhor Envio: ainda nao postada ou ja postada.
const ETIQUETA_COMPRADA = new Set(["A_POSTAR", "POSTADO"]);

const MOTOBOY = /moto ?boy|motoqueiro/i;

const MOTIVO_ETIQUETA_TRAVADA = "Compra de etiqueta desligada (FRETE_COMPRA).";

const NOTA_DA_ORIGEM = {
  MERCADO_LIVRE: "Nota do Mercado Livre: próxima entrega.",
  LOJA_INTEGRADA: "Nota da Loja Integrada: próxima entrega.",
};

/** "TRANSPORTADORA" | "MOTOBOY" | "RETIRADA": o que o envio do pedido diz, quando a conferencia ainda nao escolheu. */
export function comoVaiSugerido(pedido) {
  // O ML sempre despacha por transportadora (o envio e dele).
  if (pedido?.origem === "MERCADO_LIVRE") return "TRANSPORTADORA";
  const envio = pedido?.envio ?? {};
  const tipo = String(envio.tipo ?? "").toLowerCase();
  if (tipo && SEM_PACOTE_NA_LI.has(tipo)) return "RETIRADA";
  if ([envio.tipo, envio.servico, envio.transportadora].some((t) => MOTOBOY.test(String(t ?? "")))) return "MOTOBOY";
  return "TRANSPORTADORA";
}

function passo(id, rotulo, estado, extra = {}) {
  return { id, rotulo, estado, ...extra };
}

function estadoDaNota({ conferencia, nf, travas, embalagem, origem }) {
  const status = String(nf?.status ?? "").toLowerCase();
  if (NOTA_AUTORIZADA.has(status)) {
    return { estado: "feito", detalhe: `Nota ${nf.numero}, série ${nf.serie}` };
  }
  if (NOTA_ESPERANDO.has(status) || (NOTA_ESPERANDO_SE_EMITIDA.has(status) && conferencia.notaEmissaoEm)) {
    return { estado: "esperando", detalhe: "Aguardando a Sefaz." };
  }
  if (!embalagem) return { estado: "fechado", motivo: "Escolha a embalagem." };
  if (NOTA_DA_ORIGEM[origem]) return { estado: "fechado", motivo: NOTA_DA_ORIGEM[origem] };
  if (travas?.nota && travas.nota.ok === false) return { estado: "fechado", motivo: travas.nota.motivo ?? "Emissão de nota desligada." };
  // O pedido pode ter dito "criei" sem o Bling confirmar: vence o aberto, para a pessoa verificar antes de gerar de novo.
  if (conferencia.notaIncerta) return { estado: "incerta", detalhe: "Não sei se o Bling criou a nota." };
  const erro = conferencia.notaErro || (NOTA_RECUSADA.has(status) ? "Nota rejeitada pela Sefaz." : null);
  return erro ? { estado: "aberto", detalhe: erro } : { estado: "aberto" };
}

/**
 * Os passos da venda, nesta ordem. Quem nao tem o passo nao o recebe: motoboy nao compra etiqueta (sem `gerarEtiqueta`) e
 * retirada nao tem etiqueta nenhuma. Venda do ML ou da LI devolve os quatro passos todos fechados nesta entrega (a nota
 * delas e a proxima), para a lista ter sempre a mesma forma.
 */
export function passosDaVenda({ conferencia, pedido, envio, travas }) {
  const c = conferencia ?? {};
  const origem = pedido?.origem;
  const embalagem = c.embalagemId != null;
  const comoVai = c.comoVai ?? comoVaiSugerido(pedido);

  const nota = estadoDaNota({ conferencia: c, nf: pedido?.nf, travas, embalagem, origem });
  const gerarNF = passo("gerarNF", "Gerar NF", nota.estado, { ...(nota.detalhe && { detalhe: nota.detalhe }), ...(nota.motivo && { motivo: nota.motivo }) });

  const notaFeita = nota.estado === "feito";

  // Sem embalagem nada mais avanca, mas o que ja foi feito continua feito.
  const semEmbalagem = { estado: "fechado", motivo: "Escolha a embalagem." };

  let imprimirNF;
  if (c.notaImpressaEm) imprimirNF = { estado: "feito" };
  else if (!embalagem) imprimirNF = semEmbalagem;
  else if (NOTA_DA_ORIGEM[origem]) imprimirNF = { estado: "fechado", motivo: NOTA_DA_ORIGEM[origem] };
  else if (notaFeita) imprimirNF = { estado: "aberto" };
  else imprimirNF = { estado: "fechado", motivo: "Gere a nota primeiro." };
  const notaImpressa = imprimirNF.estado === "feito";

  const lista = [gerarNF, passo("imprimirNF", "Imprimir NF", imprimirNF.estado, imprimirNF.motivo ? { motivo: imprimirNF.motivo } : {})];
  if (comoVai === "RETIRADA") return lista;

  let etiquetaGerada = false;
  if (comoVai === "TRANSPORTADORA") {
    let g;
    if (c.etiquetaManual) g = { estado: "feito", detalhe: "Etiqueta informada à mão" };
    else if (ETIQUETA_COMPRADA.has(envio?.status)) g = { estado: "feito", detalhe: "Etiqueta comprada" };
    else if (!embalagem) g = semEmbalagem;
    else if (!notaImpressa) g = { estado: "fechado", motivo: NOTA_DA_ORIGEM[origem] ? "Gere a nota primeiro." : notaFeita ? "Imprima a nota primeiro." : "Gere a nota primeiro." };
    else if (travas?.etiqueta && travas.etiqueta.ok === false) g = { estado: "fechado", motivo: travas.etiqueta.motivo ?? MOTIVO_ETIQUETA_TRAVADA };
    else g = { estado: "aberto" };
    etiquetaGerada = g.estado === "feito";
    lista.push(passo("gerarEtiqueta", "Gerar etiqueta", g.estado, { ...(g.detalhe && { detalhe: g.detalhe }), ...(g.motivo && { motivo: g.motivo }) }));
  }

  let imprimirEtiqueta;
  if (c.etiquetaImpressaEm) imprimirEtiqueta = { estado: "feito" };
  else if (!embalagem) imprimirEtiqueta = semEmbalagem;
  else if (comoVai === "MOTOBOY") {
    // Sem compra: a etiqueta do pacote abre logo que a nota esta impressa.
    imprimirEtiqueta = notaImpressa ? { estado: "aberto" } : { estado: "fechado", motivo: notaFeita ? "Imprima a nota primeiro." : "Gere a nota primeiro." };
  } else imprimirEtiqueta = etiquetaGerada ? { estado: "aberto" } : { estado: "fechado", motivo: notaImpressa ? "Gere a etiqueta primeiro." : "Gere a nota primeiro." };
  lista.push(passo("imprimirEtiqueta", "Imprimir etiqueta", imprimirEtiqueta.estado, imprimirEtiqueta.motivo ? { motivo: imprimirEtiqueta.motivo } : {}));

  return lista;
}
