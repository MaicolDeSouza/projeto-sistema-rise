/**
 * O frete combinado com o cliente DEPOIS da nota (pedido do dono em 27/12/2026). O Bling nao deixa mudar a venda que ja tem
 * nota, entao o novo mora so no Rise, em `extrasDoRise.freteCombinado`: { porConta, transportadora, cotacao, em, por, antes }.
 * O VALOR cobrado nunca muda: ele esta na nota e nas contas a receber. A releitura do Bling nao mexe nele. Puro e sem imports
 * (a regra dos passos da conferencia o usa).
 */

export const NOME_DO_FRETE = { CIF: "CIF", FOB: "FOB", GRATIS: "Frete grátis", RETIRA: "Cliente retira", A_COMBINAR: "A combinar" };
const SEM_TRANSPORTE = new Set(["RETIRA", "A_COMBINAR"]);
// Tipos em que o cliente nao paga frete a loja: com valor cobrado, contradiriam a nota.
const SEM_COBRANCA = ["GRATIS", "RETIRA", "A_COMBINAR"];

export const freteSemTransporte = (porConta) => SEM_TRANSPORTE.has(porConta);

/** O combinado gravado na venda, ou null. */
export function freteCombinadoDaVenda(pedido) {
  const combinado = pedido?.extrasDoRise?.freteCombinado;
  return pedido?.origem === "BLING" && NOME_DO_FRETE[combinado?.porConta] ? combinado : null;
}

/**
 * O envio com a transportadora combinada por cima da que o Bling informou; o rastreio e as datas ficam. So para mostrar e
 * sugerir: o `envio` gravado e o status continuam os do Bling. Repetir nao muda nada.
 */
export function envioQueVale(pedido) {
  const combinado = freteCombinadoDaVenda(pedido);
  if (!combinado) return pedido?.envio ?? null;
  const { porConta, transportadora, cotacao } = combinado;
  // A simulacao escolhida grava "Transportadora Servico"; trocado o nome a mao, o servico dela ja nao vale.
  const daSimulacao = Boolean(transportadora && cotacao && transportadora === nomeDaCotacao(cotacao));
  const semNome = freteSemTransporte(porConta) || (porConta === "GRATIS" && !transportadora);
  return {
    ...(pedido.envio ?? {}),
    transportadora: daSimulacao ? cotacao.transportadora : (transportadora ?? null),
    servico: semNome ? NOME_DO_FRETE[porConta] : daSimulacao ? cotacao.servicoNome : null,
  };
}

/** O frete da venda como ele esta agora (`pedido` = `lerPedidoDeVenda`): o ponto de partida do "Alterar frete". */
export function freteDeAgora(pedido) {
  const guardado = pedido?.freteDoRise ?? null;
  const cobrado = Number(pedido?.freteCobrado) || 0;
  const porConta = cobrado > 0 && SEM_COBRANCA.includes(guardado?.porConta ?? "A_COMBINAR") ? "CIF" : (guardado?.porConta ?? "A_COMBINAR");
  return {
    porConta,
    transportadora: (pedido?.freteAlterado ? guardado?.transportadora : (pedido?.envio?.transportadora ?? guardado?.transportadora)) ?? null,
    cotacao: guardado?.cotacao ?? null,
  };
}

/** Os tipos que zerariam o frete ja cobrado, com o motivo; vazio quando nada foi cobrado. */
export function motivosDosTipos(cobrado) {
  if (!((Number(cobrado) || 0) > 0)) return {};
  return Object.fromEntries(SEM_COBRANCA.map((tipo) => [tipo, "O frete cobrado já está na nota fiscal e nas contas a receber"]));
}

/** Por que o frete desta venda nao se altera por aqui; null = pode. `trava` = os motivos de `impedimentosDeEditar`. */
export function impedimentoDeAlterarFrete(pedido, trava) {
  if (pedido?.origem !== "BLING") return "O frete desta venda é do canal: só muda lá.";
  if (pedido.status === "CANCELADO" || pedido.status === "DEVOLVIDO") return "Venda cancelada ou devolvida: o frete não muda.";
  if (pedido.soServico) return "Venda só de serviço: não tem frete.";
  if (!trava?.length) return "Esta venda ainda pode ser editada: mude o frete no próprio cartão.";
  return null;
}

export const nomeDaCotacao = (cotacao) => `${cotacao.transportadora} ${cotacao.servicoNome}`;

/** O servico escolhido na janela "Simular frete", no formato que a venda guarda. */
export const cotacaoEscolhida = (servico, pacote, cotadoEm) => ({
  cotadoEm,
  provedor: "MELHOR_ENVIO",
  servicoId: servico.servicoId,
  servicoNome: servico.servicoNome,
  transportadora: servico.transportadora,
  prazoDias: servico.prazoDias,
  preco: servico.preco,
  valorCobrado: servico.valorACobrar,
  cepDestino: pacote.cepDestino,
  caixaId: pacote.caixaId,
  caixaNome: pacote.caixaNome,
  pesoKg: pacote.pesoKg,
  comprimentoCm: pacote.comprimentoCm,
  larguraCm: pacote.larguraCm,
  alturaCm: pacote.alturaCm,
  valorDeclarado: pacote.valorDeclarado,
});
