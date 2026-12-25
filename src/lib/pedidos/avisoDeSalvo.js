/**
 * O aviso "Salvo. Desfazer" da venda (25/12/2026). O Salvar grava direto, sem janela (pedido do dono: "ao clicar salvar,
 * pode salvar no bling direto sem me mostrar ... e depois retorne para tela de venda direto"), e a tela da venda e
 * relida inteira; a marca atravessa essa releitura na sessao do navegador, e a venda mostra a linha discreta com o
 * Desfazer (toda acao nasce com desfazer, regra do dono de 02/12/2026). So no navegador.
 */
const CHAVE = "rise:venda-salva";

export function marcarVendaSalva(pedidoId) {
  try {
    sessionStorage.setItem(CHAVE, String(pedidoId));
  } catch {
    // Sem armazenamento (navegacao privada restrita): a venda so nao mostra a linha; o Desfazer continua nos tres pontinhos.
  }
}

export function vendaAcabouDeSerSalva(pedidoId) {
  try {
    return sessionStorage.getItem(CHAVE) === String(pedidoId);
  } catch {
    return false;
  }
}

export function esquecerVendaSalva() {
  try {
    sessionStorage.removeItem(CHAVE);
  } catch {
    // Nada a limpar.
  }
}
