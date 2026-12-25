import { anexarAcao } from "@/app/financeiro/receber/acoes";
import { emDinheiro } from "@/lib/dinheiro";

export { podeSerRecebida, valorDoCampo, valorParaCampo } from "./contasDaJanela";

/** O que as janelas do Financeiro repartem: palavras, datas com hora, a chamada das acoes e o envio do anexo. */

/** As palavras que mudam entre receber e pagar; o a pagar acrescenta a dele. */
export const PALAVRAS = {
  RECEBER: { verbo: "Receber", feito: "Recebido", recebimento: "recebimento", preposicao: "de" },
};

const QUANDO = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });

/** Instante -> "25/12/2026 14:03" em Sao Paulo. */
export const diaEHora = (iso) => (iso ? QUANDO.format(new Date(iso)).replace(",", "") : "");

/** "1 conta" / "3 contas". */
export const quantasContas = (n) => (n === 1 ? "1 conta" : `${n} contas`);

/** De que conta se trata, numa linha: "Venda 311 · OC 2822 · parcela 1/3". */
export const resumoDaConta = (conta) => [conta.descricao ?? conta.codigo, conta.parcelas > 1 && `parcela ${conta.parcela}/${conta.parcelas}`].filter(Boolean).join(" · ");

export const somaDoQueFalta = (contas) => emDinheiro(contas.reduce((soma, conta) => soma + Math.round(conta.falta * 100), 0) / 100);

/**
 * Chama a acao sem lancar: a rede que cai no meio vira uma frase, e nao uma janela travada em "Salvando…". `incerta` (daqui ou do
 * `concluir` das acoes) = pode ter gravado mesmo assim.
 */
export async function chamar(acao) {
  try {
    return (await acao()) ?? { ok: false, erro: "Não foi possível concluir." };
  } catch {
    return { ok: false, incerta: true, erro: "Sem resposta do Rise. Confira a conta antes de tentar de novo." };
  }
}

export const TIPOS_DE_ANEXO = [
  { valor: "BOLETO", rotulo: "Boleto" },
  { valor: "COMPROVANTE", rotulo: "Comprovante" },
  { valor: "OUTRO", rotulo: "Outro" },
];
export const ACEITA_NO_ANEXO = "application/pdf,image/jpeg,image/png";

/** O tamanho e conferido aqui tambem: acima do limite do servidor web a recusa chegaria sem frase nenhuma. */
export const erroDoArquivo = (arquivo) => (arquivo.size > 20 * 1024 * 1024 ? "O arquivo passa de 20 MB." : null);

export async function enviarAnexo(contaId, tipo, arquivo) {
  const erro = erroDoArquivo(arquivo);
  if (erro) return { ok: false, erro };
  const dados = new FormData();
  dados.set("contaId", contaId);
  dados.set("tipo", tipo);
  dados.set("arquivo", arquivo);
  return chamar(() => anexarAcao(dados));
}
