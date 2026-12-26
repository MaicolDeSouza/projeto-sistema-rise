import { lerXmlDaNfe } from "@/lib/compras/notaFiscalXml";
import { NOTA_AUTORIZADA } from "@/lib/conferencia/passos";
import { emDinheiro } from "@/lib/dinheiro";
import { centavos, diaDe, erroDoValor } from "@/lib/financeiro/regras";
import { dataBR, hojeEmSaoPaulo } from "@/lib/propostas/regras";

/**
 * A nota de retorno (devolucao) de uma venda (pedido do dono em 26/12/2026: "para nao pagar imposto sobre o produto que havia
 * sido gerada a nf"). So contas, sem banco: a janela, a acao e o MCP conferem pela mesma regra.
 */

export const MAXIMO_DO_XML = 700_000;
const MAXIMO_DO_NUMERO = 20;

/**
 * O valor da nota de venda: o da propria nota quando o canal o informa; senao o total da venda sem os servicos, que saem
 * sem nota. `itens` com `custoOrigem` e `total`.
 */
export function valorDaNotaDeVenda({ nf, total, itens = [] }) {
  if (nf?.valor > 0) return Number(nf.valor);
  const servicos = itens.filter((item) => item.custoOrigem === "servico").reduce((soma, item) => soma + centavos(item.total), 0);
  return Math.max(0, centavos(total) - servicos) / 100;
}

/** Por que a venda nao tem nota de retorno; null quando pode ter. */
export const motivoSemRetorno = (nf) => (NOTA_AUTORIZADA.has(String(nf?.status ?? "").toLowerCase()) ? null : "Só a venda com nota autorizada tem nota de retorno.");

/** O que o XML da nota de retorno preenche na janela, ou o motivo de ele nao servir. */
export function lerXmlDoRetorno(xml, { chaveDaVenda = null } = {}) {
  if (String(xml ?? "").length > MAXIMO_DO_XML) return { ok: false, erro: "O XML é grande demais para uma nota." };
  const nota = lerXmlDaNfe(xml);
  if (!nota) return { ok: false, erro: "Este arquivo não é o XML de uma nota fiscal." };
  if (nota.chave && nota.chave === chaveDaVenda) return { ok: false, erro: "Este é o XML da nota de venda, não o da nota de retorno." };
  return { ok: true, nota: { numero: nota.numero, data: nota.emitidaEm ? hojeEmSaoPaulo(nota.emitidaEm) : null, valor: nota.valorTotal, chave: nota.chave } };
}

/**
 * Confere o digitado. Sem numero = o cliente devolveu e a nota falta (o resto e ignorado). Com numero, a data e o valor sao
 * obrigatorios: sao eles que entram no imposto do mes.
 * @returns {{ ok: true, dados: { numero, emitidaEm: string|null, valor } } | { ok: false, erro, erros }}
 */
export function conferirNotaDeRetorno({ numero, data, valor } = {}, { nf, valorDaVenda, hoje = hojeEmSaoPaulo() }) {
  const digitado = String(numero ?? "").trim();
  if (!digitado) return { ok: true, dados: { numero: null, emitidaEm: null, valor: null } };
  const erros = {};
  if (digitado.length > MAXIMO_DO_NUMERO) erros.numero = `O número tem no máximo ${MAXIMO_DO_NUMERO} caracteres.`;
  const dia = diaDe(data);
  const diaDaVenda = nf?.emitidaEm ? hojeEmSaoPaulo(new Date(nf.emitidaEm)) : null;
  if (!dia) erros.data = "Informe a data da nota.";
  else if (dia > hoje) erros.data = "A data não pode ser futura.";
  else if (diaDaVenda && dia < diaDaVenda) erros.data = `A nota de venda é de ${dataBR(diaDaVenda)}.`;
  const noValor = erroDoValor(valor);
  if (noValor) erros.valor = noValor;
  else if (centavos(valor) > centavos(valorDaVenda)) erros.valor = `A nota de venda é de ${emDinheiro(valorDaVenda)}.`;
  if (Object.keys(erros).length) return { ok: false, erro: Object.values(erros)[0], erros };
  return { ok: true, dados: { numero: digitado, emitidaEm: dia, valor: centavos(valor) / 100 } };
}

/** O registro como a tela e o MCP o leem; null sem devolucao nenhuma. `estado` e o `notaDeDevolucao` da venda. */
export function retornoParaTela({ notaDeDevolucao: estado, notaDeRetorno: nota }) {
  if (!estado) return null;
  return {
    estado,
    numero: nota?.numero ?? null,
    data: diaDe(nota?.emitidaEm),
    valor: nota?.valor == null ? null : Number(nota.valor),
    nomeDoXml: nota?.nomeDoXml ?? null,
    registradaPor: nota?.registradaPor ?? null,
    // Sem registro no Rise a falta vem da devolucao postada no Mercado Livre: nao ha o que desfazer aqui.
    aMao: Boolean(nota),
  };
}

/** Uma linha: "Nota de retorno 912 emitida, R$50,00" / "Falta a nota de retorno"; null sem devolucao. */
export function textoDoRetorno(retorno) {
  if (!retorno) return null;
  if (retorno.estado === "FALTA") return "Falta a nota de retorno";
  return `Nota de retorno${retorno.numero ? ` ${retorno.numero}` : ""} emitida${retorno.valor == null ? "" : `, ${emDinheiro(retorno.valor)}`}`;
}
