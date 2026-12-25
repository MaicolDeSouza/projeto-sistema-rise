/**
 * O aviso no alto da lista de Vendas depois de um Salvar ("Venda N salva. Desfazer") ou de um Confirmar ("Venda N
 * criada"), por 15 s (25/12/2026). O Salvar grava direto, sem janela, e volta para a LISTA (pedido do dono: "quando eu
 * salvo nao esta voltando para a tela de vendas"); a marca atravessa a troca de tela na sessao do navegador. O Desfazer
 * existe porque toda acao nasce com desfazer (regra do dono de 02/12/2026). So no navegador.
 */
const CHAVE = "rise:venda-salva";
export const TEMPO_DO_AVISO_MS = 15000;

/** `aviso`: { tipo: "salva" | "criada", venda (o numero), edicao (o numero do registro que o Desfazer usa; null sem),
 * rise: { pedidoId, anterior } do que ficou so no Rise, naoRecebidas (parcelas marcadas que nao viraram recebimento) }. */
export function marcarVendaSalva(aviso) {
  try {
    sessionStorage.setItem(CHAVE, JSON.stringify({ ...aviso, em: Date.now() }));
  } catch {
    // Sem armazenamento (navegacao privada restrita): a lista so nao mostra o aviso.
  }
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
}
