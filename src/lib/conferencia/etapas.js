import { textoDaEspera } from "./etiquetaNaLista.js";

/**
 * As 5 etapas da janela "Conferir vendas" (desenho aprovado pelo dono em 26/12/2026): Folha lida, Conferir as pecas,
 * Embalagem, Nota fiscal e Etiqueta de envio. Pura: sai do mesmo retrato que o servidor devolve a cada clique, entao a tela
 * nunca guarda em que etapa esta (bipar a folha de novo abre direto na que falta).
 *
 * Estados: "feita" (verde) | "agora" (azul, so uma) | "pendente" (cinza) | "adiada" (ambar: "Deixar para depois" na nota) |
 * "aguardando" (relogio: o Mercado Livre ainda nao liberou) | "fora" (o Rise nao faz esta etapa; `texto` diz o motivo).
 */
const TITULOS = { folha: "Folha lida", pecas: "Conferir as peças", embalagem: "Embalagem", nota: "Nota fiscal", etiqueta: "Etiqueta de envio" };
export const ETAPAS = Object.freeze(Object.keys(TITULOS));
export const PASSOS_DA_ETAPA = Object.freeze({ nota: ["gerarNF", "imprimirNF"], etiqueta: ["gerarEtiqueta", "imprimirEtiqueta"] });

const TIPO = { CAIXA: "Caixa", SAQUINHO: "Saquinho" };
const quantos = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

function resumoDasPecas(linhas) {
  const comPeca = linhas.filter((linha) => !linha.servico);
  return `${quantos(comPeca.length, "item", "itens")} · ${quantos(comPeca.reduce((soma, linha) => soma + linha.pedida, 0), "peça", "peças")}`;
}

function resumoDaEmbalagem(embalagem) {
  const peso = embalagem.pesoKg === null || embalagem.pesoKg === undefined ? null : `${Number(embalagem.pesoKg).toLocaleString("pt-BR", { minimumFractionDigits: 3, maximumFractionDigits: 3 })} kg`;
  return [`${TIPO[embalagem.tipo] ?? "Embalagem"} ${embalagem.numero}`, peso].filter(Boolean).join(" · ");
}

/** Os passos do servidor que pertencem a etapa. */
export const passosDaEtapa = (passos, etapa) => (passos ?? []).filter((p) => PASSOS_DA_ETAPA[etapa]?.includes(p.id));

function situacaoDaNota(conferencia) {
  const passos = passosDaEtapa(conferencia.passos, "nota");
  if (passos.length === 0 || passos.some((p) => p.estado !== "feito")) return { estado: "falta" };
  if (passos[0].detalhe === "Sem NF") return { estado: "feita", resumo: "Sem NF" };
  return { estado: "feita", resumo: conferencia.nota?.numero ? `Nota ${conferencia.nota.numero} autorizada` : "Nota autorizada" };
}

function situacaoDaEtiqueta(conferencia) {
  const passos = passosDaEtapa(conferencia.passos, "etiqueta");
  if (passos.length === 0) return { estado: "falta" };
  if (passos.every((p) => p.estado === "feito")) return { estado: "feita", resumo: passos.at(-1).detalhe ?? "Impressa" };
  const parado = passos.find((p) => p.estado !== "feito");
  if (parado.deFora) return { estado: "fora", texto: parado.motivo };
  if (conferencia.canal === "MERCADO_LIVRE" && parado.estado === "fechado") return { estado: "aguardando", texto: `${textoDaEspera(parado.motivo).replace("ainda não liberou a etiqueta", "ainda não liberou")}. Imprima depois, na lista de Vendas.` };
  return { estado: "falta" };
}

/**
 * @param {object|null} conferencia o retrato (`lib/conferencia/banco.js`), ou null com a janela esperando a folha
 * @param {{ notaAdiada?: boolean }} opcoes `notaAdiada`: a pessoa clicou em "Deixar para depois" nesta venda
 * @returns {{ etapas: Array<{ id, numero, titulo, estado, resumo?, texto? }>, atual: string|null, terminou: boolean }}
 *   `terminou`: nada mais a fazer agora nesta venda (aparece o "Próxima venda" ou o "Fechar")
 */
export function etapasDaConferencia(conferencia, { notaAdiada = false } = {}) {
  const achadas = { folha: { estado: "falta" }, pecas: { estado: "falta" }, embalagem: { estado: "falta" }, nota: { estado: "falta" }, etiqueta: { estado: "falta" } };
  if (conferencia) {
    const linhas = conferencia.linhas ?? [];
    achadas.folha = { estado: "feita" };
    if (conferencia.situacao === "CONCLUIDA") achadas.pecas = { estado: "feita", resumo: resumoDasPecas(linhas) };
    else achadas.pecas = { estado: "falta", texto: `${conferencia.resumo?.completas ?? 0} de ${quantos(conferencia.resumo?.total ?? linhas.length, "item", "itens")}` };
    if (conferencia.embalagem) achadas.embalagem = { estado: "feita", resumo: resumoDaEmbalagem(conferencia.embalagem) };
    achadas.nota = situacaoDaNota(conferencia);
    // Sem a nota a etiqueta nunca e a vez dela, nem a que o Mercado Livre vai liberar depois.
    achadas.etiqueta = achadas.nota.estado === "feita" ? situacaoDaEtiqueta(conferencia) : passosDaEtapa(conferencia.passos, "etiqueta").every((p) => p.estado === "feito") && conferencia.passos ? situacaoDaEtiqueta(conferencia) : { estado: "falta" };
    if (notaAdiada && achadas.nota.estado === "falta" && conferencia.embalagem) achadas.nota = { estado: "adiada" };
  }
  let atual = null;
  let parou = Boolean(conferencia?.somenteLeitura);
  const etapas = ETAPAS.map((id, i) => {
    const achada = achadas[id];
    let { estado } = achada;
    if (estado === "adiada") parou = true;
    if (estado === "falta") {
      estado = parou ? "pendente" : "agora";
      if (!parou) atual = id;
      parou = true;
    }
    const titulo = id === "pecas" && estado === "feita" ? "Peças conferidas" : id === "folha" && !conferencia ? "Ler a folha" : TITULOS[id];
    return { ...achada, id, numero: i + 1, titulo, estado };
  });
  return { etapas, atual, terminou: Boolean(conferencia) && atual === null };
}
