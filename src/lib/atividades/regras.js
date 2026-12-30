import { mascararDadosPessoais } from "@/lib/riseAi/mascarar";

/**
 * Regras puras do registro de atividades (spec 2026-12-06-registro-de-atividades-design.md): o que entra numa linha,
 * cortado e sem segredo, e como a tela e o chat mostram. Sem banco, para o teste alcancar tudo.
 */

/** Os tipos de alvo: a marca "tipo:codigo" em `relacionados` e o que a busca por codigo procura. */
export const TIPOS = ["produto", "pedidoDeVenda", "pedidoDeCompra", "anuncio", "cliente", "conta"];

/** Um ano: a rotina diaria apaga o que passou disso, para a tabela parar de crescer. */
export const RETENCAO_DIAS = 365;

const MAXIMO_DO_TEXTO = 300;
const MAXIMO_DO_PAR = 8192;

// Nome de chave que guarda segredo: a linha diz que mudou, nunca o valor.
const CHAVE_DE_SEGREDO = /senha|token|segredo|chave|secret|password/i;
// Chaves de CODIGO nao passam pela mascara: medido em 06/12/2026, ela le "MLB7933718444" como telefone e a copia do
// produto excluido perderia justamente o que o dono procura.
const CHAVE_DE_CODIGO = /^(sku|skus|ean|gtin|codigo|codigos|idExterno|mlb|itemId|ncm|cest|numero|numeroDoDocumento|id|alvoCodigo)$/i;

/** "produto:101001" — a marca que a busca por codigo acha. Codigo vazio nao vira marca. */
export function marca(tipo, codigo) {
  const limpo = String(codigo ?? "").trim();
  return limpo ? `${tipo}:${limpo}` : null;
}

const ehDecimal = (valor) => Boolean(valor) && typeof valor === "object" && !Array.isArray(valor) && typeof valor.toFixed === "function";

// Decimal, Date e numero comparados como texto: o Prisma devolve Decimal e o formulario manda texto.
function comoTexto(valor) {
  if (valor === null || valor === undefined) return null;
  if (valor instanceof Date) return valor.toISOString();
  if (ehDecimal(valor)) return String(valor);
  if (typeof valor === "object") return JSON.stringify(valor);
  return String(valor);
}

const simples = (valor) => (valor instanceof Date || ehDecimal(valor) ? comoTexto(valor) : valor);

/** So os campos que mudaram, nos dois lados. Nada mudou: `null`. */
export function mudancas(antes, depois, campos) {
  const de = {};
  const para = {};
  for (const campo of campos) {
    const a = antes?.[campo] ?? null;
    const b = depois?.[campo] ?? null;
    if (comoTexto(a) === comoTexto(b)) continue;
    de[campo] = simples(a);
    para[campo] = simples(b);
  }
  return Object.keys(de).length ? { antes: de, depois: para } : null;
}

function limitarTexto(texto, chave) {
  const cortado = texto.length > MAXIMO_DO_TEXTO ? texto.slice(0, MAXIMO_DO_TEXTO) : texto;
  return chave && CHAVE_DE_CODIGO.test(chave) ? cortado : mascararDadosPessoais(cortado).texto;
}

/** O valor como entra no registro: texto cortado em 300, dado pessoal mascarado e chave de segredo fora. */
export function limitar(valor, chave = null) {
  if (valor === null || valor === undefined) return null;
  if (typeof valor === "string") return limitarTexto(valor, chave);
  if (valor instanceof Date || ehDecimal(valor)) return comoTexto(valor);
  if (typeof valor === "bigint") return String(valor);
  if (Array.isArray(valor)) return valor.map((item) => limitar(item, chave));
  if (typeof valor === "object") {
    const saida = {};
    for (const [nome, item] of Object.entries(valor)) {
      if (CHAVE_DE_SEGREDO.test(nome)) continue;
      saida[nome] = limitar(item, nome);
    }
    return saida;
  }
  return valor;
}

/** O par antes/depois limitado; passando de 8 KB juntos, fica so a lista dos campos (a linha nunca incha a tabela). */
export function limitarPar(antes, depois) {
  const a = limitar(antes ?? null);
  const d = limitar(depois ?? null);
  if (Buffer.byteLength(JSON.stringify({ antes: a, depois: d }), "utf8") <= MAXIMO_DO_PAR) return { antes: a, depois: d };
  const campos = [...new Set([...Object.keys(a ?? {}), ...Object.keys(d ?? {})])];
  return { antes: { campos }, depois: null };
}

/** O rotulo de cada acao na tela e no chat. */
export const ROTULOS_DAS_ACOES = {
  "ferias.agendar": "Agendar férias",
  "ferias.desligar": "Desligar as férias",
  "ferias.cancelar": "Cancelar o agendamento das férias",
  "produto.excluir": "Excluir produto",
  "produto.salvar": "Salvar produto",
  "produto.preco": "Preço de venda",
  "produto.localizacao": "Localização",
  "produto.ajustarEstoque": "Ajustar estoque",
  "produto.conferido": "Conferido",
  "produto.naoAnunciar": "Não anunciar",
  "produto.fornecedor.salvar": "Salvar fornecedor do produto",
  "produto.fornecedor.padrao": "Fornecedor padrão",
  "produto.fornecedor.remover": "Remover fornecedor do produto",
  "produto.concorrente.salvar": "Salvar concorrente do produto",
  "produto.concorrente.remover": "Remover concorrente do produto",
  "produto.arquivo.remover": "Remover arquivo",
  "produto.imagemPrincipal": "Foto principal",
  "produto.bling.sincronizar": "Sincronizar com o Bling",
  "produto.bling.cadastrar": "Cadastrar no Bling",
  "produto.bling.enviarEstoque": "Enviar estoque ao Bling",
  "produto.li.sincronizar": "Sincronizar com a Loja Integrada",
  "produto.li.cadastrar": "Cadastrar na Loja Integrada",
  "produto.li.completar": "Completar cadastro na Loja Integrada",
  "conta.receber": "Receber conta",
  "conta.receberLote": "Receber contas marcadas",
  "conta.desfazerBaixa": "Desfazer recebimento",
  "conta.criar": "Criar conta a receber",
  "conta.editar": "Editar conta a receber",
  "conta.cancelar": "Cancelar conta a receber",
  "conta.cobranca": "Anotar cobrança",
  "conta.anexar": "Anexar na conta",
  "conta.excluirAnexo": "Excluir anexo da conta",
  "conta.bancaria": "Conta bancária",
  "conta.config": "Configuração do Financeiro",
  "notaDeCompra.ligar": "Ligar nota ao pedido de compra",
  "notaDeCompra.desfazer": "Tirar nota do pedido de compra",
  "notaDeCompra.semPedido": "Nota que não é de pedido",
  "contaAPagar.pagar": "Pagar conta",
  "contaAPagar.pagarLote": "Pagar contas marcadas",
  "contaAPagar.desfazerPagamento": "Desfazer pagamento",
  "contaAPagar.criar": "Criar conta a pagar",
  "contaAPagar.editar": "Editar conta a pagar",
  "contaAPagar.cancelar": "Cancelar conta a pagar",
  "contaAPagar.reabrir": "Reabrir conta a pagar",
  "contaAPagar.anexar": "Anexar na conta a pagar",
  "contaAPagar.excluirAnexo": "Excluir anexo da conta a pagar",
  "contaAPagar.categoria": "Categoria de despesa",
  "contaAPagar.config": "Configuração de Contas a pagar",
  "contaAPagar.cartao": "Cartão de crédito",
  "contaAPagar.site": "Padrão de pagamento do site",
  "contaAPagar.tirarDaFatura": "Tirar compra da fatura",
  "contaAPagar.devolverAFatura": "Devolver compra à fatura",
  "contaAPagar.ajusteDaFatura": "Ajuste da fatura",
  "contaAPagar.excluirAjuste": "Excluir ajuste da fatura",
  "contaAPagar.comoFoiPaga": "Como foi paga a compra do site",
  "contaAPagar.contaFixa": "Conta fixa",
  "contaAPagar.situacaoDaContaFixa": "Pausar, reativar ou encerrar conta fixa",
  "pedidoDeVenda.pagamento": "Pagamento alterado",
  "pedidoDeVenda.desfazerPagamento": "Desfazer pagamento alterado",
  "pedidoDeVenda.frete": "Frete alterado",
  "pedidoDeVenda.desfazerFrete": "Desfazer frete alterado",
  "pedidoDeVenda.notaDeRetorno": "Nota de retorno",
  "pedidoDeVenda.desfazerNotaDeRetorno": "Desfazer nota de retorno",
  "integracao.pagali.guardar": "Guardar a chave do Pagali",
  "integracao.pagali.remover": "Remover a chave do Pagali",
};

export function rotuloDaAcao(acao) {
  const texto = String(acao ?? "");
  if (ROTULOS_DAS_ACOES[texto]) return ROTULOS_DAS_ACOES[texto];
  if (texto.startsWith("mcp.")) return `Claude: ${texto.slice(4)}`;
  return texto;
}

const FORMATO_SP = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: false,
});

/** "06/12/2026 10:02:11", sempre em Sao Paulo (o servidor da VPS roda em UTC). */
export function dataEmSP(data) {
  return FORMATO_SP.format(new Date(data)).replace(",", "");
}

/** O inicio do dia "AAAA-MM-DD" em Sao Paulo (UTC-3, sem horario de verao desde 2019). */
export function inicioDoDiaEmSP(dia) {
  return new Date(`${dia}T00:00:00-03:00`);
}
