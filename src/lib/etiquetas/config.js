import { prisma } from "@/lib/db";

/**
 * A configuracao das etiquetas (Configuracoes > Etiquetas): as medidas do rolo, a impressora e o destino do QR. Uma linha so
 * (`id` "etiquetas", semeada pela migration). As medidas podem variar meio milimetro na calibracao; o desenho nao muda.
 */

const ID = "etiquetas";

export const LINGUAGENS = ["TSPL", "ZPL"];
export const DESTINOS_DO_QR = ["loja", "fixo"];
export const MODOS_DE_IMPRESSAO = ["RIBBON", "DIRETA"];
// A escala do contraste e a de cada linguagem (TSPL DENSITY 0-15, ZPL ~SD 0-30); a velocidade, em pol/s, cabe nas duas.
export const CONTRASTE_MAXIMO = { TSPL: 15, ZPL: 30 };
export const VELOCIDADE = { minimo: 1, maximo: 6 };

export async function lerConfigDeEtiquetas() {
  return prisma.configDeEtiquetas.upsert({ where: { id: ID }, create: { id: ID }, update: {} });
}

/** As medidas no formato de `desenharLinha` e da linguagem da impressora. */
export function medidasDaConfig(config) {
  return {
    larguraMm: config.larguraMm,
    alturaMm: config.alturaMm,
    colunas: config.colunas,
    margemLateralMm: config.margemLateralMm,
    espacoEntreColunasMm: config.espacoEntreColunasMm,
    vaoMm: config.vaoMm,
    dpi: config.dpi,
  };
}

/** Os ajustes que vao no comeco dos bytes da impressora (`bytesDaLinguagem`); nulo = o que estiver gravado nela. */
export function impressaoDaConfig(config) {
  return { modo: config.modoDeImpressao, contraste: config.contraste ?? null, velocidade: config.velocidade ?? null };
}

const numero = (valor) => Number(String(valor ?? "").trim().replace(",", "."));

/** @returns {Promise<{ ok: true } | { ok: false, erros: Record<string, string> }>} */
export async function salvarConfigDeEtiquetas(dados = {}) {
  const erros = {};
  const faixa = (campo, minimo, maximo, rotulo) => {
    const valor = numero(dados[campo]);
    if (!Number.isFinite(valor) || valor < minimo || valor > maximo) erros[campo] = `${rotulo}: de ${minimo} a ${maximo} mm.`;
    return valor;
  };
  const larguraMm = faixa("larguraMm", 10, 120, "Largura da etiqueta");
  const alturaMm = faixa("alturaMm", 10, 120, "Altura da etiqueta");
  const margemLateralMm = faixa("margemLateralMm", 0, 10, "Margem lateral");
  const espacoEntreColunasMm = faixa("espacoEntreColunasMm", 0, 20, "Espaço entre colunas");
  const vaoMm = faixa("vaoMm", 0, 20, "Vão entre etiquetas");
  const colunas = numero(dados.colunas);
  if (!Number.isInteger(colunas) || colunas < 1 || colunas > 3) erros.colunas = "Colunas: de 1 a 3.";
  const dpi = numero(dados.dpi);
  if (![203, 300].includes(dpi)) erros.dpi = "Resolução: 203 ou 300 dpi.";
  const linguagem = String(dados.linguagem ?? "");
  if (!LINGUAGENS.includes(linguagem)) erros.linguagem = "Linguagem: TSPL ou ZPL.";
  const modoDeImpressao = String(dados.modoDeImpressao ?? "RIBBON");
  if (!MODOS_DE_IMPRESSAO.includes(modoDeImpressao)) erros.modoDeImpressao = "Tipo de impressão inválido.";
  // Vazio = deixar o da impressora (o que se acertou no painel dela ou no utilitario do fabricante).
  const inteiroOpcional = (campo, minimo, maximo, rotulo) => {
    const texto = String(dados[campo] ?? "").trim();
    if (!texto) return null;
    const valor = Number(texto);
    if (!Number.isInteger(valor) || valor < minimo || valor > maximo) erros[campo] = `${rotulo}: de ${minimo} a ${maximo}, ou vazio.`;
    return valor;
  };
  const contraste = inteiroOpcional("contraste", 0, CONTRASTE_MAXIMO[linguagem] ?? 15, "Contraste");
  const velocidade = inteiroOpcional("velocidade", VELOCIDADE.minimo, VELOCIDADE.maximo, "Velocidade");
  const destinoQr = String(dados.destinoQr ?? "loja");
  if (!DESTINOS_DO_QR.includes(destinoQr)) erros.destinoQr = "Destino do QR inválido.";
  const destinoFixo = String(dados.destinoFixo ?? "").trim() || null;
  if (destinoQr === "fixo" && !/^https?:\/\/[^\s]+$/i.test(destinoFixo ?? "")) {
    erros.destinoFixo = "Informe o endereço (http ou https) para onde o QR leva.";
  }
  const impressora = String(dados.impressora ?? "").trim() || null;
  if (Object.keys(erros).length) return { ok: false, erros };

  await prisma.configDeEtiquetas.upsert({
    where: { id: ID },
    create: { id: ID },
    update: {},
  });
  await prisma.configDeEtiquetas.update({
    where: { id: ID },
    data: {
      larguraMm,
      alturaMm,
      margemLateralMm,
      espacoEntreColunasMm,
      vaoMm,
      colunas,
      dpi,
      linguagem,
      modoDeImpressao,
      contraste,
      velocidade,
      destinoQr,
      destinoFixo,
      impressora,
    },
  });
  return { ok: true };
}
