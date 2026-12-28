/**
 * O aviso depois de um Salvar ("Venda N salva. Desfazer") ou de um Confirmar ("Venda N criada"), por 15 s (25/12/2026). O
 * Salvar grava direto, sem janela, e desde 28/12/2026 FICA na venda (pedido do dono: "pode manter na mesma tela do
 * pedido"), com o aviso ao lado dos botoes do topo; o Confirmar, e o Salvar de quem ja estava saindo, voltam para a lista,
 * onde ele aparece no alto. A marca fica na sessao do navegador para atravessar a troca de tela. O Desfazer existe porque
 * toda acao nasce com desfazer (regra do dono de 02/12/2026). So no navegador.
 */
const CHAVE = "rise:venda-salva";
export const TEMPO_DO_AVISO_MS = 15000;

// O sessionStorage nao avisa mudanca na propria aba, e na venda o aviso ja esta montado quando o Salvar o marca.
const ouvintes = new Set();
const avisarOuvintes = () => ouvintes.forEach((ouvinte) => ouvinte());
export function ouvirAvisoDeVenda(ouvinte) {
  ouvintes.add(ouvinte);
  return () => ouvintes.delete(ouvinte);
}

/** `aviso`: { tipo: "salva" | "criada", venda (o numero), edicao (o numero do registro que o Desfazer usa; null sem),
 * rise: { pedidoId, anterior } do que ficou so no Rise, naoRecebidas (parcelas marcadas que nao viraram recebimento) }. */
export function marcarVendaSalva(aviso) {
  try {
    sessionStorage.setItem(CHAVE, JSON.stringify({ ...aviso, em: Date.now() }));
  } catch {
    // Sem armazenamento (navegacao privada restrita): a tela so nao mostra o aviso.
  }
  avisarOuvintes();
}

/** O texto guardado (string: o `useSyncExternalStore` precisa do mesmo valor a cada leitura); null sem aviso ou vencido. */
export function lerAvisoDeVenda() {
  try {
    const texto = sessionStorage.getItem(CHAVE);
    if (!texto) return null;
    const em = Number(JSON.parse(texto)?.em);
    return em > Date.now() - TEMPO_DO_AVISO_MS ? texto : null;
  } catch {
    return null;
  }
}

export function esquecerVendaSalva() {
  try {
    sessionStorage.removeItem(CHAVE);
  } catch {
    // Nada a limpar.
  }
  avisarOuvintes();
}
