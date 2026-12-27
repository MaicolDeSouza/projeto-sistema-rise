/**
 * A chave de acesso escrita no PDF de uma nota (o DANFE do fornecedor), para o Rise achar o XML dela sozinho (pedido do dono
 * em 27/12/2026). So le o TEXTO do PDF: foto ou PDF escaneado nao tem chave que se leia.
 */

const UFS = new Set(["11", "12", "13", "14", "15", "16", "17", "21", "22", "23", "24", "25", "26", "27", "28", "29", "31", "32", "33", "35", "41", "42", "43", "50", "51", "52", "53"]);
const FOLHAS = 5;

/** O ultimo digito da chave, calculado dos 43 primeiros (modulo 11, pesos de 2 a 9 da direita para a esquerda). */
export function digitoDaChave(primeiros) {
  const soma = [...String(primeiros)].reverse().reduce((total, d, i) => total + Number(d) * ((i % 8) + 2), 0);
  const digito = 11 - (soma % 11);
  return String(digito >= 10 ? 0 : digito);
}

function chaveValida(chave) {
  const mes = Number(chave.slice(4, 6));
  return UFS.has(chave.slice(0, 2)) && mes >= 1 && mes <= 12 && chave.slice(20, 22) === "55" && digitoDaChave(chave.slice(0, 43)) === chave[43];
}

/**
 * A chave no texto, com ou sem espacos no meio. Ela pode vir colada em outros numeros (o telefone na linha de cima), entao
 * cada janela de 44 digitos e conferida. Duas chaves diferentes (a nota cita outra) devolvem null: ligar a errada e pior.
 */
export function chaveNoTexto(texto) {
  const achadas = new Set();
  for (const [trecho] of String(texto ?? "").matchAll(/\d(?:[\s.\-/]*\d){43,}/g)) {
    const digitos = trecho.replace(/\D/g, "");
    for (let i = 0; i + 44 <= digitos.length; i++) {
      const chave = digitos.slice(i, i + 44);
      if (chaveValida(chave)) achadas.add(chave);
    }
  }
  return achadas.size === 1 ? [...achadas][0] : null;
}

/** O que a propria chave diz da nota: { chave, numero, serie, emitenteCnpj }. */
export const dadosDaChave = (chave) => ({ chave, numero: String(Number(chave.slice(25, 34))), serie: String(Number(chave.slice(22, 25))), emitenteCnpj: chave.slice(6, 20) });

/** Le a chave dos bytes de um PDF. Nunca lanca: PDF que nao se le fica anexado sem a chave. */
export async function chaveNoPdf(bytes) {
  let leitor = null;
  try {
    const { PDFParse } = await import("pdf-parse");
    // Copia: o leitor toma posse dos bytes que recebe.
    leitor = new PDFParse({ data: new Uint8Array(bytes).slice() });
    const { text } = await leitor.getText({ first: FOLHAS });
    return chaveNoTexto(text);
  } catch (erro) {
    console.error("[compras] chave do PDF não lida:", erro?.message ?? erro);
    return null;
  } finally {
    await leitor?.destroy?.().catch(() => {});
  }
}
