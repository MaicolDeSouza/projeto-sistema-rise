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

/**
 * Os ajustes da impressao (Configuracoes > Etiquetas, 03/12/2026): o modo (ribbon ou termica direta), o contraste e a
 * velocidade. Campo ausente ou nulo nao manda comando: a impressora usa o que estiver gravado nela. O modo vai sempre que
 * escolhido, porque a impressora de ribbon em modo direto (ou o contrario) sai em branco ou fraca, sem erro.
 * @typedef {{ modo?: "RIBBON" | "DIRETA", contraste?: number | null, velocidade?: number | null }} AjustesDaImpressao
 */

const temNumero = (valor) => Number.isInteger(valor);

/** TSPL: uma etiqueta por linha do rolo, com a imagem no BITMAP. No BITMAP do TSPL 0 = ponto preto, entao os bits invertem. */
export function bytesTspl(linhas, medidas, ajustes = {}) {
  const preparo =
    (ajustes.modo === "RIBBON" ? "SET RIBBON ON\r\n" : ajustes.modo === "DIRETA" ? "SET RIBBON OFF\r\n" : "") +
    (temNumero(ajustes.contraste) ? `DENSITY ${ajustes.contraste}\r\n` : "") +
    (temNumero(ajustes.velocidade) ? `SPEED ${ajustes.velocidade}\r\n` : "");
  const partes = [];
  for (const { largura, altura, bits } of linhas) {
    const cabecalho =
      `SIZE ${mm(larguraDoRolo(medidas))} mm,${mm(medidas.alturaMm)} mm\r\n` +
      `GAP ${mm(medidas.vaoMm ?? VAO_PADRAO_MM)} mm,0 mm\r\n` +
      preparo +
      "DIRECTION 1\r\nCLS\r\n" +
      `BITMAP 0,0,${largura / 8},${altura},0,`;
    const invertidos = Buffer.alloc(bits.length);
    for (let i = 0; i < bits.length; i++) invertidos[i] = ~bits[i] & 0xff;
    partes.push(Buffer.from(cabecalho, "latin1"), invertidos, Buffer.from("\r\nPRINT 1,1\r\n", "latin1"));
  }
  return Buffer.concat(partes);
}

/**
 * ZPL: `^GFA` em hexadecimal, 1 = ponto preto (o mesmo sentido do desenho). O contraste (`~SD`, comando de til, vale na
 * hora) vai uma vez antes da primeira etiqueta; o modo (`^MTT` ribbon, `^MTD` direta) e a velocidade (`^PR`) em cada uma.
 */
export function bytesZpl(linhas, medidas, ajustes = {}) {
  const contraste = temNumero(ajustes.contraste) ? `~SD${String(ajustes.contraste).padStart(2, "0")}` : "";
  const preparo =
    (ajustes.modo === "RIBBON" ? "^MTT" : ajustes.modo === "DIRETA" ? "^MTD" : "") +
    (temNumero(ajustes.velocidade) ? `^PR${ajustes.velocidade}` : "");
  const partes = linhas.map(({ largura, altura, bits }) => {
    const porLinha = largura / 8;
    return `^XA${preparo}^PW${largura}^LL${altura}^FO0,0^GFA,${bits.length},${bits.length},${porLinha},${bits.toString("hex").toUpperCase()}^FS^XZ`;
  });
  return Buffer.from(contraste + partes.join(""), "latin1");
}

/**
 * @param {"TSPL" | "ZPL"} linguagem
 * @param {AjustesDaImpressao} [ajustes]
 */
export function bytesDaLinguagem(linguagem, linhas, medidas, ajustes = {}) {
  if (linguagem === "TSPL") return bytesTspl(linhas, medidas, ajustes);
  if (linguagem === "ZPL") return bytesZpl(linhas, medidas, ajustes);
  throw new Error(`Linguagem de impressora desconhecida: ${linguagem}.`);
}
