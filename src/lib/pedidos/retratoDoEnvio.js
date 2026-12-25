/**
 * O "Status do envio" do cartao Frete da venda (desenho aprovado pelo dono em 24/12/2026): quatro passos (Etiqueta
 * gerada, Postado, Em transito, Entregue), o rastreio, a previsao e o preco da etiqueta, iguais nos tres canais. Puro.
 *
 * A etiqueta comprada pelo Rise (Melhor Envio) manda: o Bling nao sabe dela e diria "Sem envio" com o pacote postado.
 * Sem ela vale o que o canal informou (`statusDoEnvio` e `envio.historico`).
 */

export const PASSOS_DO_ENVIO = ["Etiqueta gerada", "Postado", "Em trânsito", "Entregue"];
const COMPRADA = new Set(["A_POSTAR", "POSTADO", "ENTREGUE", "NAO_ENTREGUE", "COM_PROBLEMA"]);
const FALHA_DO_CANAL = { NAO_ENTREGUE: "Não entregue", DEVOLVIDO: "Devolvido", CANCELADO: "Envio cancelado" };
const FONTE_DO_CUSTO = { envio: "do envio do ML", etiqueta: "da etiqueta do Enviali", pedido: "do pedido", estimado: "estimativa, até postar" };

/** A etiqueta do Rise que ja foi comprada (rascunho e compra em curso nao contam); null sem ela. */
export function etiquetaDoRise(envioDoRise) {
  return envioDoRise && COMPRADA.has(envioDoRise.status) ? envioDoRise : null;
}

/**
 * @returns {{ nivel: number, falha: string|null, rastreio: string|null, link: string|null, prazo: number|string|null,
 *   prazoEmDiasUteis: boolean, custo: number|null, fonteDoCusto: string|null, servico: string|null, datas: Array, aMao: boolean[] }}
 *   `nivel` = quantos dos 4 passos ja foram (0 = nenhum); `falha` pinta de vermelho o ultimo passo alcancado.
 */
export function retratoDoEnvio(pedido, envioDoRise = null) {
  const etiqueta = etiquetaDoRise(envioDoRise);
  if (etiqueta) {
    // O Melhor Envio nao tem o estado "em transito": mais de um evento depois da postagem quer dizer que o pacote andou.
    const andou = (etiqueta.eventos ?? []).length > 1;
    return {
      nivel: { A_POSTAR: 1, POSTADO: andou ? 3 : 2, ENTREGUE: 4, NAO_ENTREGUE: 3, COM_PROBLEMA: 2 }[etiqueta.status],
      falha: etiqueta.status === "NAO_ENTREGUE" ? "Não entregue" : etiqueta.status === "COM_PROBLEMA" ? "Com problema" : null,
      rastreio: etiqueta.rastreio ?? null,
      link: etiqueta.linkDoRastreio ?? null,
      prazo: etiqueta.prazoDias ?? null,
      // O prazo da transportadora e o que ela informa, em dias uteis (nao e o prazo de entrega da venda, que e corrido).
      prazoEmDiasUteis: true,
      custo: etiqueta.custo ?? null,
      fonteDoCusto: "da etiqueta do Melhor Envio",
      servico: [etiqueta.transportadoraNome, etiqueta.servicoNome].filter(Boolean).join(" ") || null,
      datas: [],
      aMao: [],
    };
  }
  const envio = pedido?.envio ?? {};
  // Marcada como entregue no Rise (25/12/2026), sem etiqueta: o ultimo passo acende com a data da marca.
  const aMao = ["ENTREGUE", "FINALIZADO"].includes(pedido?.status) ? (pedido?.entregueAMao?.em ?? null) : null;
  const historico = aMao ? { ...envio.historico, entregueEm: aMao } : (envio.historico ?? {});
  const status = aMao ? "ENTREGUE" : (pedido?.statusDoEnvio ?? "SEM_ENVIO");
  const falha = FALHA_DO_CANAL[status] ?? null;
  const pelasDatas = historico.entregueEm ? 4 : historico.postadoEm ? 2 : historico.prontoEm ? 1 : 0;
  const nivel = falha ? (status === "CANCELADO" ? Math.min(pelasDatas, 2) : 3) : ({ A_POSTAR: 1, POSTADO: 2, EM_TRANSITO: 3, ENTREGUE: 4 }[status] ?? 0);
  const doBling = pedido?.origem === "BLING";
  const custo = doBling ? pedido?.custoDoFreteManual : envio.custoDoVendedor;
  return {
    nivel,
    falha,
    rastreio: envio.rastreio ?? null,
    link: null,
    prazo: envio.prazo ?? null,
    prazoEmDiasUteis: false,
    custo: custo === null || custo === undefined ? null : Number(custo),
    fonteDoCusto: doBling ? "informado à mão" : (FONTE_DO_CUSTO[envio.fonteDoCusto] ?? envio.fonteDoCusto ?? null),
    servico: envio.servico ?? envio.transportadora ?? null,
    datas: [historico.prontoEm ?? null, historico.postadoEm ?? null, pedido?.envioAMao?.transito?.em ?? null, historico.entregueEm ?? null],
    // Passo marcado a mao guarda o dia, e nao a hora: a tela mostra so a data dele.
    aMao: [false, Boolean(pedido?.envioAMao?.postado), Boolean(pedido?.envioAMao?.transito), Boolean(aMao)],
  };
}
