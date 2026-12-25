import { conector as bling } from "./bling";
import { lerConexao } from "./conexoes";
import { conector as lojaIntegrada } from "./lojaintegrada";
import { conector as melhorEnvio } from "./melhorenvio";
import { conector as mercadoLivre } from "./mercadolivre";
import { conector as pagali } from "./pagali";

/**
 * Fonte unica dos conectores. A tela de Integracoes e o script de diagnostico
 * leem daqui — adicionar um marketplace novo (Shopee, Amazon) e criar o arquivo
 * do conector e acrescentar uma linha nesta lista. A tela nao muda.
 */
export const conectores = [bling, mercadoLivre, lojaIntegrada, melhorEnvio, pagali];

/**
 * Como o `npm run diagnostico` trata o conector. O opcional sem credencial nao e testado (o teste gravaria um erro numa
 * conexao que ninguem pediu, e a Saude do Rise ficaria vermelha), e o detalhe sensivel (saldo) nao vai para o terminal.
 */
export async function paraDiagnostico(conector) {
  const semCredencial = conector.soComCredencial && !(await lerConexao(conector.id).catch(() => null))?.conectadoEm;
  return { pular: Boolean(semCredencial), semDetalhe: Boolean(conector.detalheExige) };
}

export function obterConector(id) {
  return conectores.find((conector) => conector.id === id) ?? null;
}
