/**
 * A diferenca entre dois textos, linha a linha, no jeito do GitHub (pedido do dono em 22/11/2026, Opcao 2: "o que saiu ficar
 * em vermelho e o que entrou ficar em verde"): as divergencias do Bling e da Loja Integrada mostram numa coluna so o que sai
 * (o valor de la, "-") e o que entra (o do Rise, "+"). Puro, sem imports: a tela e o teste leem o mesmo arquivo.
 *
 * Cada linha volta `{ tipo: "igual" | "sai" | "entra", partes: [{ texto, mudou }] }`. Nas linhas trocadas aos pares (a 1a que
 * sai com a 1a que entra do mesmo bloco), so as PALAVRAS diferentes vem com `mudou`, para o olho achar a troca ("CABO") sem
 * reler a linha inteira. Num bloco, primeiro todas as que saem, depois todas as que entram (como o GitHub).
 */

// Acima disso a comparacao linha a linha (quadratica) vira so "sai tudo, entra tudo": texto de descricao nunca chega perto.
const MAXIMO_DE_LINHAS = 2000;
const MAXIMO_DE_PALAVRAS = 400;

const linhasDe = (texto) => (texto === null || texto === undefined || texto === "" ? [] : String(texto).replace(/\r\n?/g, "\n").split("\n"));

/** As operacoes que levam `a` a `b` pela maior subsequencia comum: [["igual"|"sai"|"entra", item], ...]. */
function operacoes(a, b) {
  const n = a.length;
  const m = b.length;
  // tabela[i][j] = tamanho da maior subsequencia comum de a[i..] e b[j..]
  const tabela = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      tabela[i][j] = a[i] === b[j] ? tabela[i + 1][j + 1] + 1 : Math.max(tabela[i + 1][j], tabela[i][j + 1]);
    }
  }
  const saida = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      saida.push(["igual", a[i]]);
      i++;
      j++;
    } else if (tabela[i + 1][j] >= tabela[i][j + 1]) {
      saida.push(["sai", a[i++]]);
    } else {
      saida.push(["entra", b[j++]]);
    }
  }
  while (i < n) saida.push(["sai", a[i++]]);
  while (j < m) saida.push(["entra", b[j++]]);
  return saida;
}

// Junta pedacos vizinhos de mesma marca: menos <span> na tela e o teste le o trecho inteiro.
function juntar(partes) {
  const saida = [];
  for (const parte of partes) {
    const ultima = saida.at(-1);
    if (ultima && ultima.mudou === parte.mudou) ultima.texto += parte.texto;
    else saida.push({ ...parte });
  }
  return saida;
}

/** As palavras de uma linha que sai contra a que entra no lugar dela: o que mudou de cada lado. */
function palavrasTrocadas(saiu, entrou) {
  const a = saiu.split(/(\s+)/).filter((token) => token !== "");
  const b = entrou.split(/(\s+)/).filter((token) => token !== "");
  if (a.length > MAXIMO_DE_PALAVRAS || b.length > MAXIMO_DE_PALAVRAS) {
    return { sai: [{ texto: saiu, mudou: true }], entra: [{ texto: entrou, mudou: true }] };
  }
  const sai = [];
  const entra = [];
  for (const [tipo, token] of operacoes(a, b)) {
    if (tipo === "igual") {
      sai.push({ texto: token, mudou: false });
      entra.push({ texto: token, mudou: false });
    } else if (tipo === "sai") sai.push({ texto: token, mudou: true });
    else entra.push({ texto: token, mudou: true });
  }
  return { sai: juntar(sai), entra: juntar(entra) };
}

/**
 * @param {string|null|undefined} antes o que esta la (sai)
 * @param {string|null|undefined} depois o que vai (entra)
 * @returns {{ tipo: "igual"|"sai"|"entra", partes: { texto: string, mudou: boolean }[] }[]}
 */
export function diferencaDeTexto(antes, depois) {
  const a = linhasDe(antes);
  const b = linhasDe(depois);
  const ops =
    a.length > MAXIMO_DE_LINHAS || b.length > MAXIMO_DE_LINHAS
      ? [...a.map((linha) => ["sai", linha]), ...b.map((linha) => ["entra", linha])]
      : operacoes(a, b);

  const saida = [];
  let k = 0;
  while (k < ops.length) {
    if (ops[k][0] === "igual") {
      saida.push({ tipo: "igual", partes: [{ texto: ops[k][1], mudou: false }] });
      k++;
      continue;
    }
    // Um bloco de trocas: as que saem e as que entram ate a proxima linha igual.
    const saem = [];
    const entram = [];
    while (k < ops.length && ops[k][0] !== "igual") {
      (ops[k][0] === "sai" ? saem : entram).push(ops[k][1]);
      k++;
    }
    const pares = Math.min(saem.length, entram.length);
    const partesQueSaem = saem.map((linha, i) => (i < pares ? palavrasTrocadas(linha, entram[i]).sai : [{ texto: linha, mudou: false }]));
    const partesQueEntram = entram.map((linha, i) => (i < pares ? palavrasTrocadas(saem[i], linha).entra : [{ texto: linha, mudou: false }]));
    for (const partes of partesQueSaem) saida.push({ tipo: "sai", partes });
    for (const partes of partesQueEntram) saida.push({ tipo: "entra", partes });
  }
  return saida;
}
