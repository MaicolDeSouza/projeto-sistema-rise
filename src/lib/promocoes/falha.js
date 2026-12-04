import { emDinheiro } from "@/lib/dinheiro";

/**
 * O que o aviso `promocaoFalhou` do Telegram diz (spec 2026-12-04-central-de-promocoes, secao 7.4): em que momento a
 * promocao falhou e em que lugar o preco da promocao FICOU. Regra pura, sem banco: o aviso (avisos.js), a tela e o teste
 * leem a mesma conta.
 *
 * O momento vem do prefixo do `Promocao.erro` que a rotina grava ("Ao aplicar: ...", "Ao devolver: ...", "Conferência: ...").
 */

export const PREFIXO_DO_ERRO = { aplicar: "Ao aplicar", devolver: "Ao devolver", conferir: "Conferência" };

const LUGARES = [
  ["bling", "Bling"],
  ["li", "Loja Integrada"],
  // O grupo ML grava o mesmo formato em `passos.ml` (o preco do ML e o da promocao enquanto ela esta no anuncio).
  ["ml", "Mercado Livre"],
];

export const comPrefixo = (momento, texto) => `${PREFIXO_DO_ERRO[momento]}: ${texto}`;

export function momentoDoErro(erro) {
  const texto = String(erro ?? "");
  if (texto.startsWith(PREFIXO_DO_ERRO.devolver)) return "devolver";
  if (texto.startsWith(PREFIXO_DO_ERRO.conferir)) return "conferir";
  return "aplicar";
}

/**
 * Os lugares onde o preco da promocao esta escrito e nao voltou: o passo foi aplicado e nao foi devolvido. Na falha ao
 * APLICAR os outros lugares seguem no preco de antes, e dizer so o que ficou promocional e o que a pessoa precisa saber.
 */
export function lugaresComPrecoDaPromocao(promocao) {
  const preco = Number(promocao?.precoPromocional);
  return LUGARES.filter(([chave]) => promocao?.passos?.[chave]?.aplicadoEm && !promocao.passos[chave].devolvidoEm).map(([chave, nome]) => {
    // A conferencia guarda o preco que LEU (`encontrado`): e ele que ficou no lugar, e nao o que a promocao pediu.
    const encontrado = promocao.passos[chave].encontrado;
    const ficou = encontrado !== null && encontrado !== undefined && Number.isFinite(Number(encontrado)) ? Number(encontrado) : preco;
    return `${nome} ${Number.isFinite(ficou) ? emDinheiro(ficou) : ""}`.trim();
  });
}

/** Os `dados` do aviso `promocaoFalhou` de uma promocao FALHOU (com o produto carregado). */
export function dadosDoAvisoDeFalha(promocao) {
  return {
    sku: promocao.produto?.sku ?? "",
    nome: promocao.produto?.tituloBase ?? "",
    momento: momentoDoErro(promocao.erro),
    ficou: lugaresComPrecoDaPromocao(promocao).join("; "),
    erro: String(promocao.erro ?? "").replace(/^[^:]+:\s*/, ""),
  };
}
