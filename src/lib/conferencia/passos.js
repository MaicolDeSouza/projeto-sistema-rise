/**
 * Regra PURA dos quatro passos da venda na janela "Conferir vendas" (Gerar NF, Imprimir NF, Gerar etiqueta, Imprimir
 * etiqueta) e a sugestao do "Como vai". Sem banco e sem rede: quem chama passa os dados ja lidos, inclusive as travas
 * (`{ nota: { ok, motivo? }, etiqueta: { ok, motivo? } }`, calculadas por `notaLiberada` e pela trava do frete).
 *
 * Estados: "feito" | "aberto" (a pessoa pode agir) | "fechado" (falta algo antes; `motivo` diz o que) | "esperando"
 * (a Sefaz ainda nao respondeu) | "incerta" (nao se sabe se o Bling criou a nota; a tela mostra "Verificar").
 * O `gerarNF` pode trazer ainda `erro` (a recusa da Sefaz ou do Bling, mostrada mesmo com o passo fechado) e
 * `podeReenviar` (esperando: a tela oferece "Enviar de novo" a MESMA nota).
 */

import { vendaSemNf } from "../pedidos/extras.js";
import { envioQueVale, freteCombinadoDaVenda } from "../pedidos/freteCombinado.js";
import { SEM_PACOTE_NA_LI } from "../pedidos/status.js";

// Situacoes da nota que valem como autorizada: as do Bling (SITUACAO_DA_NFE) e a do canal ("authorized").
export const NOTA_AUTORIZADA = new Set(["autorizada", "emitida_danfe", "authorized"]);

// Situacoes em que a Sefaz (ou o Bling) ainda nao fechou a nota. "pendente" e ambigua: o Bling a usa para a nota ainda
// em digitacao, entao so conta como espera depois que o Rise mandou a nota a Sefaz (`notaEm`, ruling R9; o `notaEmissaoEm`
// e so a trava do clique, solta no fim da emissao).
const NOTA_ESPERANDO = new Set(["enviada_aguardando_protocolo", "aguardando_recibo", "registrada", "consulta_situacao", "processing"]);
const NOTA_ESPERANDO_SE_EMITIDA = new Set(["pendente", "pending"]);

const NOTA_RECUSADA = new Set(["rejeitada", "denegada"]);
// ML: os nomes de recusa da nota do canal NAO foram medidos numa nota real; estes quatro (ingles, minusculo) sao o palpite
// seguro. Qualquer outro status fora das autorizadas, ja pedido pelo Rise, segue "esperando" com o Atualizar.
const NOTA_RECUSADA_DO_ML = new Set(["rejected", "denied", "cancelled", "error"]);

// Etiqueta comprada no Melhor Envio: ainda nao postada ou ja postada.
const ETIQUETA_COMPRADA = new Set(["A_POSTAR", "POSTADO"]);

const MOTOBOY = /moto ?boy|motoqueiro/i;

/** O Melhor Envio e comprado aqui sempre com a chave da nota: a venda Sem NF vai com declaracao de conteudo, por fora. */
export const ETIQUETA_SEM_NF = "Venda sem nota fiscal: compre a etiqueta fora do Rise e informe o rastreio aqui.";
const MOTIVO_ETIQUETA_TRAVADA = "Compra de etiqueta desligada (FRETE_COMPRA).";

// So a LI segue sem nota pelo Rise; o ML ganhou o Gerar NF (a trava NFE_EMISSAO_CANAIS decide, via `travas.nota`).
const NOTA_DA_ORIGEM = {
  LOJA_INTEGRADA: "Nota da Loja Integrada: próxima entrega.",
};

/** "TRANSPORTADORA" | "MOTOBOY" | "RETIRADA": o que o envio do pedido diz, quando a conferencia ainda nao escolheu. */
export function comoVaiSugerido(pedido) {
  // O ML sempre despacha por transportadora (o envio e dele).
  if (pedido?.origem === "MERCADO_LIVRE") return "TRANSPORTADORA";
  // O frete combinado depois da nota (27/12/2026) vale mais que o do Bling.
  if (freteCombinadoDaVenda(pedido)?.porConta === "RETIRA") return "RETIRADA";
  const envio = envioQueVale(pedido) ?? {};
  const tipo = String(envio.tipo ?? "").toLowerCase();
  if (tipo && SEM_PACOTE_NA_LI.has(tipo)) return "RETIRADA";
  if ([envio.tipo, envio.servico, envio.transportadora].some((t) => MOTOBOY.test(String(t ?? "")))) return "MOTOBOY";
  return "TRANSPORTADORA";
}

function passo(id, rotulo, estado, extra = {}) {
  return { id, rotulo, estado, ...extra };
}

/** O que impede a pessoa de mexer na nota agora (embalagem, canal, trava), ou null. */
function bloqueioDaNota({ travas, embalagem, origem }) {
  if (!embalagem) return { estado: "fechado", motivo: "Escolha a embalagem." };
  if (NOTA_DA_ORIGEM[origem]) return { estado: "fechado", motivo: NOTA_DA_ORIGEM[origem] };
  if (travas?.nota && travas.nota.ok === false) return { estado: "fechado", motivo: travas.nota.motivo ?? "Emissão de nota desligada." };
  return null;
}

/**
 * A ordem importa (revisao final, I-1): o que a pessoa PRECISA ver vem antes do que a deixa esperando. A Sefaz processando
 * passa na frente; depois a "incerta" (o Verificar so le, entao aparece mesmo com a trava fechada) e o erro da Sefaz (a
 * linha vermelha sempre aparece; o botao de retomar segue a trava). So entao a nota "pendente" ja enviada pelo Rise vira
 * "Aguardando a Sefaz": antes, um pendente com `notaEm` escondia a rejeicao, a nota perdida (R10) e o Verificar para sempre.
 */
function estadoDaNota({ conferencia, nf, travas, embalagem, origem }) {
  const status = String(nf?.status ?? "").toLowerCase();
  if (NOTA_AUTORIZADA.has(status)) {
    return { estado: "feito", detalhe: `Nota ${nf.numero}, série ${nf.serie}` };
  }
  if (NOTA_ESPERANDO.has(status)) return { estado: "esperando", detalhe: "Aguardando a Sefaz." };
  // O pedido pode ter dito "criei" sem o Bling confirmar: vence o aberto, para a pessoa verificar antes de gerar de novo. O
  // `notaErro` gravado junto (a nota perdida, o gerar-nfe sem resposta) diz a saida.
  if (conferencia.notaIncerta) return { estado: "incerta", detalhe: conferencia.notaErro || `Não sei se o ${origem === "MERCADO_LIVRE" ? "Mercado Livre" : "Bling"} criou a nota.` };
  const bloqueio = bloqueioDaNota({ travas, embalagem, origem });
  const erro = conferencia.notaErro || ((NOTA_RECUSADA.has(status) || (origem === "MERCADO_LIVRE" && NOTA_RECUSADA_DO_ML.has(status))) ? (origem === "MERCADO_LIVRE" && status === "cancelled" ? "Nota cancelada no Mercado Livre." : "Nota rejeitada pela Sefaz.") : null);
  // Com erro o Gerar retoma a MESMA nota (o REENVIAR do notaBling); `erro` vai a parte para a tela mostrar mesmo fechado.
  if (erro) return bloqueio ? { ...bloqueio, erro } : { estado: "aberto", detalhe: erro, erro };
  // ML: o nome do status de espera do canal nao foi medido, entao qualquer nota fora das autorizadas, ja pedida pelo Rise e
  // sem erro, vale como "aguardando a Sefaz" (o Atualizar relê o pedido). Com `notaErro` ja saiu acima, como no Bling.
  if (origem === "MERCADO_LIVRE" && nf && conferencia.notaEm) return { estado: "esperando", detalhe: "Aguardando a Sefaz." };
  if (NOTA_ESPERANDO_SE_EMITIDA.has(status) && conferencia.notaEm) {
    // A Sefaz pode ter rejeitado e o Bling ter voltado a nota a "pendente" sem o Rise saber: alem do Atualizar, o "Enviar
    // de novo" (o mesmo Gerar, que reenvia esta nota e nunca cria outra), se a trava deixa.
    return { estado: "esperando", detalhe: "Aguardando a Sefaz.", ...(bloqueio ? {} : { podeReenviar: true }) };
  }
  return bloqueio ?? { estado: "aberto" };
}

// Envio do ML ja a caminho: a etiqueta nao importa mais.
const ENVIO_DO_ML_JA_SAIU = new Set(["shipped", "delivered", "not_delivered"]);

/** "08/12" do instante ISO, no dia de Sao Paulo (a liberacao vem como meia-noite do fuso do ML). */
function diaMesEmSaoPaulo(iso) {
  const partes = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit" }).formatToParts(new Date(iso));
  const de = (tipo) => partes.find((x) => x.type === tipo)?.value;
  return `${de("day")}/${de("month")}`;
}

/** Envio gravado antes de o Rise guardar `id` e `modo`: objeto sem as duas chaves e com o status do envio (a venda tinha envio). */
function ehEnvioAntigo(envio) {
  return Boolean(envio) && typeof envio === "object" && !("id" in envio) && !("modo" in envio) && Boolean(envio.statusDaOrigem);
}

/**
 * O passo "Imprimir etiqueta" de uma venda do ML: a etiqueta e do proprio ML, o Rise so a pede e a imprime. Pura: `envio`
 * e o `pedido.envio` (id, modo, statusDaOrigem, substatus, liberaEtiquetaEm), `impressaEm` o que a conferencia gravou.
 * A ordem das regras importa: o que ja foi feito vence o que ainda falta, e o motivo mais util vem primeiro.
 * @returns {{ estado: string, motivo?: string, detalhe?: string }}
 */
export function etiquetaDoML({ envio, notaAutorizada, notaEstado, impressaEm }) {
  // Venda lida antes de o Rise guardar o id do envio: a chave nem existe (id null/vazio e outra coisa: nao tem etiqueta). Reler
  // o pedido (Atualizar) preenche o id, entao ela espera a liberacao em vez de ficar "de fora".
  const envioAntigo = ehEnvioAntigo(envio);
  if (!envio || (!envioAntigo && (!envio.id || envio.modo !== "me2"))) return { estado: "fechado", motivo: "Esta venda não tem etiqueta do Mercado Livre." };
  if (impressaEm) return { estado: "feito", detalhe: "Impressa" };
  if (ENVIO_DO_ML_JA_SAIU.has(envio.statusDaOrigem)) return { estado: "feito", detalhe: "Já saiu" };
  if (envio.statusDaOrigem === "cancelled") return { estado: "fechado", motivo: "O envio foi cancelado no Mercado Livre." };
  if (!notaAutorizada) return { estado: "fechado", motivo: notaEstado === "esperando" || notaEstado === "incerta" ? "Aguarde a nota." : "Gere a nota primeiro." };
  if (envioAntigo) return { estado: "fechado", motivo: "O Mercado Livre ainda não liberou a etiqueta. Clique em Atualizar." };
  if (envio.statusDaOrigem === "ready_to_ship" && envio.substatus === "ready_to_print") return { estado: "aberto" };
  // Impressa la (por outra pessoa ou fora do Rise): o botao segue reimprimindo.
  if (envio.statusDaOrigem === "ready_to_ship" && envio.substatus === "printed") return { estado: "feito", detalhe: "Impressa no Mercado Livre" };
  if (envio.substatus === "buffered") {
    return { estado: "fechado", motivo: envio.liberaEtiquetaEm ? `O Mercado Livre libera a etiqueta em ${diaMesEmSaoPaulo(envio.liberaEtiquetaEm)}.` : "O Mercado Livre ainda não liberou a etiqueta." };
  }
  return { estado: "fechado", motivo: "O Mercado Livre ainda não liberou a etiqueta. Clique em Atualizar." };
}

/**
 * Os passos da venda, nesta ordem. Quem nao tem o passo nao o recebe:
 * - MOTOBOY e RETIRADA nao compram etiqueta (sem `gerarEtiqueta`); `imprimirEtiqueta` e a etiqueta do proprio Rise e abre
 *   logo que a nota esta impressa (ruling R7).
 * - ML: so `gerarNF` (o emissor do ML, sob a trava do canal) e `imprimirEtiqueta` (a etiqueta do ML, `etiquetaDoML`); sem
 *   `imprimirNF` (a nota dele nao se imprime aqui) nem `gerarEtiqueta` (o ML ja gera a dele).
 * - LI: `imprimirNF` e a etiqueta do Rise funcionam como no Bling; so a compra da etiqueta de TRANSPORTADORA (Enviali) fica
 *   fechada.
 */
export function passosDaVenda({ conferencia, pedido, envio, travas }) {
  const c = conferencia ?? {};
  const origem = pedido?.origem;
  const embalagem = c.embalagemId != null;
  const comoVai = c.comoVai ?? comoVaiSugerido(pedido);

  const daNota = estadoDaNota({ conferencia: c, nf: pedido?.nf, travas, embalagem, origem });
  // "Sem NF" (25/12/2026): a nota esta dispensada, e nao faltando; so nao vale para a que ja saiu ou esta na Sefaz.
  const semNf = vendaSemNf(pedido) && ["aberto", "fechado"].includes(daNota.estado);
  const nota = semNf ? { estado: "feito", detalhe: "Sem NF" } : daNota;
  const gerarNF = passo("gerarNF", "Gerar NF", nota.estado, {
    ...(nota.detalhe && { detalhe: nota.detalhe }),
    ...(nota.motivo && { motivo: nota.motivo }),
    ...(nota.erro && { erro: nota.erro }),
    ...(nota.podeReenviar && { podeReenviar: true }),
  });
  const notaFeita = nota.estado === "feito";

  // Sem embalagem nada mais avanca, mas o que ja foi feito continua feito.
  const semEmbalagem = { estado: "fechado", motivo: "Escolha a embalagem." };
  // `deFora`: passo que o Rise nao faz (a etiqueta e do canal); a conferida parada nao conta esse passo (`etapaParada`).
  const comMotivo = (id, rotulo, p) => passo(id, rotulo, p.estado, { ...(p.detalhe && { detalhe: p.detalhe }), ...(p.motivo && { motivo: p.motivo }), ...(p.deFora && { deFora: true }) });

  const lista = [gerarNF];

  if (origem === "MERCADO_LIVRE") {
    // Sem `deFora`: o Rise faz este passo, e a conferida parada conta "Etiqueta sem impressao".
    const e = etiquetaDoML({ envio: pedido?.envio, notaAutorizada: notaFeita, notaEstado: nota.estado, impressaEm: c.etiquetaImpressaEm });
    // Etiqueta que nunca vai existir (sem envio do ML, nao-me2 ou cancelado) nao e parada do Rise: `deFora`. As demais
    // esperas (nota, liberacao, Atualizar) sao do operador e contam.
    const envioDoPedido = pedido?.envio;
    const nuncaExiste = e.estado === "fechado" && (!envioDoPedido || (!ehEnvioAntigo(envioDoPedido) && (!envioDoPedido.id || envioDoPedido.modo !== "me2")) || envioDoPedido.statusDaOrigem === "cancelled");
    lista.push(comMotivo("imprimirEtiqueta", "Imprimir etiqueta", { ...(embalagem || e.estado === "feito" ? e : semEmbalagem), ...(nuncaExiste && embalagem && { deFora: true }) }));
    return lista;
  }

  let imprimirNF;
  if (semNf) imprimirNF = { estado: "feito" };
  else if (c.notaImpressaEm) imprimirNF = { estado: "feito" };
  else if (!embalagem) imprimirNF = semEmbalagem;
  else if (notaFeita) imprimirNF = { estado: "aberto" };
  else imprimirNF = { estado: "fechado", motivo: "Gere a nota primeiro." };
  const notaImpressa = imprimirNF.estado === "feito";
  if (!semNf) lista.push(comMotivo("imprimirNF", "Imprimir NF", imprimirNF));

  const motivoDaNota = notaFeita ? "Imprima a nota primeiro." : "Gere a nota primeiro.";

  // Etiqueta que o Rise nao compra: a da LI TRANSPORTADORA e do Enviali.
  const etiquetaDeFora = origem === "LOJA_INTEGRADA" && comoVai === "TRANSPORTADORA" ? "Etiqueta do Enviali: próxima entrega." : null;

  let etiquetaGerada = false;
  if (comoVai === "TRANSPORTADORA") {
    let g;
    if (c.etiquetaManual) g = { estado: "feito", detalhe: "Etiqueta informada à mão" };
    else if (ETIQUETA_COMPRADA.has(envio?.status)) g = { estado: "feito", detalhe: "Etiqueta comprada" };
    else if (!embalagem) g = semEmbalagem;
    else if (etiquetaDeFora) g = { estado: "fechado", motivo: etiquetaDeFora, deFora: true };
    else if (semNf) g = { estado: "fechado", motivo: ETIQUETA_SEM_NF };
    else if (!notaImpressa) g = { estado: "fechado", motivo: motivoDaNota };
    else if (travas?.etiqueta && travas.etiqueta.ok === false) g = { estado: "fechado", motivo: travas.etiqueta.motivo ?? MOTIVO_ETIQUETA_TRAVADA };
    else g = { estado: "aberto" };
    etiquetaGerada = g.estado === "feito";
    lista.push(comMotivo("gerarEtiqueta", "Gerar etiqueta", g));
  }

  let imprimirEtiqueta;
  if (c.etiquetaImpressaEm) imprimirEtiqueta = { estado: "feito" };
  // Etiqueta comprada fora do Rise: quem a informou ja a imprimiu la (a tela pede a confirmacao).
  else if (c.etiquetaManual && comoVai === "TRANSPORTADORA") imprimirEtiqueta = { estado: "feito", detalhe: "Já impressa fora do Rise" };
  else if (!embalagem) imprimirEtiqueta = semEmbalagem;
  else if (comoVai !== "TRANSPORTADORA") {
    // Sem compra: a etiqueta do Rise abre logo que a nota esta impressa.
    imprimirEtiqueta = notaImpressa ? { estado: "aberto" } : { estado: "fechado", motivo: motivoDaNota };
  } else if (etiquetaGerada) imprimirEtiqueta = { estado: "aberto" };
  else if (notaImpressa && etiquetaDeFora) imprimirEtiqueta = { estado: "fechado", motivo: etiquetaDeFora, deFora: true };
  else imprimirEtiqueta = { estado: "fechado", motivo: notaImpressa ? "Gere a etiqueta primeiro." : motivoDaNota };
  lista.push(comMotivo("imprimirEtiqueta", "Imprimir etiqueta", imprimirEtiqueta));

  return lista;
}

// O que cada passo parado vira (a etapa gravada na lista de Vendas e usada pelo filtro e pelo resumo do Telegram).
const ETAPA_DO_PASSO = { gerarNF: "SEM_NOTA", imprimirNF: "NOTA_SEM_IMPRESSAO", gerarEtiqueta: "SEM_ETIQUETA", imprimirEtiqueta: "ETIQUETA_SEM_IMPRESSAO" };

/**
 * Onde a venda conferida parou (Tarefa 7b: nenhuma venda some no meio): o PRIMEIRO passo, na ordem da lista, que nao esta
 * "feito", ou null com tudo feito. O passo `deFora` (a etiqueta do canal) nao conta: o Rise nao tem o que fazer nele.
 * O e-mail da nota nao e passo: `conferencia.emailDaNotaResultado` com "FALHA..." (o worker ja tentou 3 vezes) vira
 * "EMAIL_PENDENTE" quando o resto esta feito. TRAVA (config fechada de proposito), SEM_EMAIL, ENVIANDO e ENVIADO nao
 * sao parada: contar a TRAVA marcaria toda venda enquanto o e-mail estiver desligado.
 */
/** O texto curto de cada etapa, como a linha da lista de Vendas o mostra (puro: a tela cliente tambem o le). */
export const TEXTO_DA_ETAPA = {
  SEM_NOTA: "Sem nota",
  NOTA_SEM_IMPRESSAO: "Nota sem impressão",
  SEM_ETIQUETA: "Sem etiqueta",
  ETIQUETA_SEM_IMPRESSAO: "Etiqueta sem impressão",
  EMAIL_PENDENTE: "E-mail pendente",
};

export function etapaParada(passos, conferencia = null) {
  const parado = (passos ?? []).find((p) => p.estado !== "feito" && !p.deFora);
  if (parado) return ETAPA_DO_PASSO[parado.id] ?? null;
  return String(conferencia?.emailDaNotaResultado ?? "").startsWith("FALHA") ? "EMAIL_PENDENTE" : null;
}
