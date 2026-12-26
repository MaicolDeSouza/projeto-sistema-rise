/**
 * A situacao da etiqueta de envio de uma venda CONFERIDA, para o selo do caminhao na lista de Vendas, o numero do botao
 * "Emitir etiquetas" e a janela dele (26/12/2026). Pura: sai dos mesmos passos da janela Conferir vendas (`passosDaVenda`),
 * entao a lista nunca diz "pronta" para uma etiqueta que a conferencia recusaria imprimir.
 *
 * - "PRONTA": da para imprimir agora (a do Mercado Livre liberada, ou a do Melhor Envio comprada e ainda nao impressa).
 * - "ESPERANDO": a nota saiu e o Mercado Livre ainda nao liberou a etiqueta (leva uns 15 minutos).
 * - null: impressa, sem etiqueta, ou falta algo antes dela (a etapa em amarelo na linha ja diz o que).
 *
 * A etiqueta do proprio Rise (motoboy e retirada) fica de fora: ela sai na conferencia, nao por este botao.
 */
export function etiquetaNaLista(passos, { origem, embalagem = true } = {}) {
  const lista = Array.isArray(passos) ? passos : [];
  const de = (id) => lista.find((p) => p.id === id);
  const imprimir = de("imprimirEtiqueta");
  if (!imprimir || !embalagem) return null;
  const doML = origem === "MERCADO_LIVRE";
  if (imprimir.estado === "aberto") return doML || de("gerarEtiqueta") ? { estado: "PRONTA", texto: "Etiqueta pronta para imprimir" } : null;
  if (doML && imprimir.estado === "fechado" && !imprimir.deFora && de("gerarNF")?.estado === "feito") return { estado: "ESPERANDO", texto: textoDaEspera(imprimir.motivo) };
  return null;
}

/** "O Mercado Livre libera em 08/12": sem o "Clique em Atualizar" da janela (na lista o Rise relê sozinho). */
export function textoDaEspera(motivo) {
  return String(motivo ?? "O Mercado Livre ainda não liberou a etiqueta.")
    .replace(/ Clique em Atualizar\.$/, "")
    .replace("libera a etiqueta em", "libera em")
    .replace(/\.$/, "");
}

/** Quantas prontas e quantas esperando, de um mapa pedido -> { etiqueta }. */
export function contarEtiquetas(conferidas) {
  const total = { prontas: 0, esperando: 0 };
  for (const { etiqueta } of conferidas?.values?.() ?? []) {
    if (etiqueta?.estado === "PRONTA") total.prontas += 1;
    else if (etiqueta?.estado === "ESPERANDO") total.esperando += 1;
  }
  return total;
}

/**
 * Em que parte da janela "Emitir etiquetas" a venda entra: "PRONTA" (imprimir), "PENDENTE" (Mercado Livre: falta a nota ou a
 * liberacao), "COMPRAR" (Melhor Envio) ou "FORA", com o texto. `motivoFora` e a regra de quem nao compra etiqueta
 * (`motivoForaDasEtiquetas`), usada no que nao e do Mercado Livre.
 */
export function grupoDaEtiqueta(venda, passos, motivoFora = null) {
  const fora = (texto) => ({ grupo: "FORA", texto });
  if (venda.status === "CANCELADO") return fora("Venda cancelada.");
  const conferencia = venda.conferencia;
  const conferida = conferencia?.situacao === "CONCLUIDA";
  const etiqueta = conferida ? etiquetaNaLista(passos, { origem: venda.origem, embalagem: conferencia.embalagemId != null }) : null;
  if (etiqueta?.estado === "PRONTA") return { grupo: "PRONTA", texto: "Pronta para imprimir" };
  if (venda.origem !== "MERCADO_LIVRE") return motivoFora ? fora(motivoFora) : { grupo: "COMPRAR", texto: null };
  if (venda.soServico) return fora("Só serviço: não tem envio.");
  if (!conferida) return fora("Venda não conferida: passe pelo Conferir vendas antes.");
  if (conferencia.embalagemId == null) return fora("Sem embalagem: escolha a embalagem na conferência.");
  if (etiqueta) return { grupo: "PENDENTE", texto: etiqueta.texto };
  const imprimir = (passos ?? []).find((p) => p.id === "imprimirEtiqueta");
  if (imprimir?.estado === "feito") return fora(imprimir.detalhe === "Já saiu" ? "Já saiu." : "Etiqueta já impressa. Para reimprimir, clique no caminhão da venda.");
  if (imprimir?.deFora) return fora(imprimir.motivo);
  return { grupo: "PENDENTE", texto: imprimir?.motivo === "Aguarde a nota." ? "Aguardando a nota fiscal" : "Sem nota fiscal: emita a nota antes" };
}
