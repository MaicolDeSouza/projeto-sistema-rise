/**
 * A linha desenhada (`desenharLinha`, 1 bit por ponto, 1 = preto) na linguagem da impressora. A C3Tech IT-200 aceita TSPL,
 * EPL, ZPL e DPL; o TSPL e o nativo dela e o ZPL fica de reserva (e o da etiqueta do ML, fase 3). A etiqueta vai como
 * imagem nas duas: a fonte e o desenho nao dependem da impressora (spec, "Impressao").
 */

// Espaco entre uma linha de etiquetas e a seguinte no rolo; a impressora acha o vao pelo sensor, isto so ajuda a calibrar.
const VAO_PADRAO_MM = 3;

const mm = (valor) => Number(valor.toFixed(1)).toString();

function larguraDoRolo(medidas) {
  return 2 * medidas.margemLateralMm + medidas.colunas * medidas.larguraMm + (medidas.colunas - 1) * medidas.espacoEntreColunasMm;
}

/** TSPL: uma etiqueta por linha do rolo, com a imagem no BITMAP. No BITMAP do TSPL 0 = ponto preto, entao os bits invertem. */
export function bytesTspl(linhas, medidas) {
  const partes = [];
  for (const { largura, altura, bits } of linhas) {
    const cabecalho =
      `SIZE ${mm(larguraDoRolo(medidas))} mm,${mm(medidas.alturaMm)} mm\r\n` +
      `GAP ${mm(medidas.vaoMm ?? VAO_PADRAO_MM)} mm,0 mm\r\n` +
      "DIRECTION 1\r\nCLS\r\n" +
      `BITMAP 0,0,${largura / 8},${altura},0,`;
    const invertidos = Buffer.alloc(bits.length);
    for (let i = 0; i < bits.length; i++) invertidos[i] = ~bits[i] & 0xff;
    partes.push(Buffer.from(cabecalho, "latin1"), invertidos, Buffer.from("\r\nPRINT 1,1\r\n", "latin1"));
  }
  return Buffer.concat(partes);
}

/** ZPL: `^GFA` em hexadecimal, 1 = ponto preto (o mesmo sentido do desenho). */
export function bytesZpl(linhas) {
  const partes = linhas.map(({ largura, altura, bits }) => {
    const porLinha = largura / 8;
    return `^XA^PW${largura}^LL${altura}^FO0,0^GFA,${bits.length},${bits.length},${porLinha},${bits.toString("hex").toUpperCase()}^FS^XZ`;
  });
  return Buffer.from(partes.join(""), "latin1");
}

/** @param {"TSPL" | "ZPL"} linguagem */
export function bytesDaLinguagem(linguagem, linhas, medidas) {
  if (linguagem === "TSPL") return bytesTspl(linhas, medidas);
  if (linguagem === "ZPL") return bytesZpl(linhas, medidas);
  throw new Error(`Linguagem de impressora desconhecida: ${linguagem}.`);
}
