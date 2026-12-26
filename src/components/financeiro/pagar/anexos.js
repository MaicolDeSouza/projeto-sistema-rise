import { anexarNaContaAPagarAcao } from "@/app/financeiro/pagar/acoes";

import { chamar, erroDoArquivo } from "../formato";

export const TIPOS_DE_ANEXO_A_PAGAR = [
  { valor: "BOLETO", rotulo: "Boleto" },
  { valor: "NOTA_FISCAL", rotulo: "Nota fiscal" },
  { valor: "COMPROVANTE", rotulo: "Comprovante" },
  { valor: "OUTRO", rotulo: "Outro" },
];

/** O `enviarAnexo` do receber chama a acao de la; este e o mesmo, com a do a pagar. */
export async function enviarAnexoAPagar(contaId, tipo, arquivo) {
  const erro = erroDoArquivo(arquivo);
  if (erro) return { ok: false, erro };
  const dados = new FormData();
  dados.set("contaId", contaId);
  dados.set("tipo", tipo);
  dados.set("arquivo", arquivo);
  return chamar(() => anexarNaContaAPagarAcao(dados));
}
