/**
 * Insumos (spec 2026-12-03-insumos-design.md): as regras PURAS, sem banco. Insumo e o material da operacao (saquinho zip,
 * etiqueta, ribbon, caixa de envio): um Produto com a chave `insumo`, com estoque so no Rise. Quem grava e quem dispara a
 * baixa mora em `consumo.js`, `cadastro.js` e `gatilhos.js`; aqui fica o que da para conferir sem banco.
 */

export const TIPOS_DE_INSUMO = ["SAQUINHO_ZIP", "ETIQUETA_DE_ESTOQUE", "RIBBON", "ETIQUETA_DE_ENVIO", "CAIXA_DE_ENVIO", "OUTRO"];

export const ROTULO_DO_TIPO = {
  SAQUINHO_ZIP: "Saquinho zip",
  ETIQUETA_DE_ESTOQUE: "Etiqueta de estoque",
  RIBBON: "Ribbon",
  ETIQUETA_DE_ENVIO: "Etiqueta de envio",
  CAIXA_DE_ENVIO: "Caixa de envio",
  OUTRO: "Outro",
};

// Para a coluna Tipo da lista, que e estreita.
export const ROTULO_CURTO_DO_TIPO = {
  SAQUINHO_ZIP: "Saquinho",
  ETIQUETA_DE_ESTOQUE: "Etiq. est.",
  RIBBON: "Ribbon",
  ETIQUETA_DE_ENVIO: "Etiq. envio",
  CAIXA_DE_ENVIO: "Caixa",
  OUTRO: "Outro",
};

/**
 * Insumo nunca e tratado como mercadoria (spec, secao 9): toda consulta que LISTA ou CONTA produtos para vender, anunciar
 * ou somar no estoque da loja espalha esta condicao no `where`. Uma constante so, para a guarda do teste achar quem usa.
 */
export const SO_MERCADORIA = Object.freeze({ insumo: false });

// Tipos com UM insumo ativo so: a baixa automatica precisa saber de qual produto descontar sem perguntar a ninguem.
export const TIPOS_UNICOS = ["ETIQUETA_DE_ESTOQUE", "RIBBON", "ETIQUETA_DE_ENVIO"];

const inteiro = (valor) => Math.max(0, Math.floor(Number(valor) || 0));

/**
 * Quantas etiquetas o rolo gasta para imprimir `quantas`: a linha sai inteira, entao 3 etiquetas num rolo de 2 colunas
 * gastam 4.
 */
export function etiquetasFisicas(quantas, colunas) {
  const porLinha = Number.isInteger(colunas) && colunas >= 1 ? colunas : 1;
  return Math.ceil(inteiro(quantas) / porLinha) * porLinha;
}

/**
 * O contador do ribbon: soma as etiquetas ao que o rolo atual ja imprimiu e devolve quantos rolos viraram. Sem rendimento
 * nao ha conta a fazer (o contador fica como esta).
 */
export function girarRibbon({ usado, rendimento, etiquetas }) {
  const antes = inteiro(usado);
  if (!Number.isInteger(rendimento) || rendimento < 1) return { usado: antes, rolos: 0 };
  const total = antes + inteiro(etiquetas);
  return { usado: total % rendimento, rolos: Math.floor(total / rendimento) };
}

/** Quanto do rolo atual ainda falta usar, em % inteiro de 0 a 100. */
export function restoDoRibbon({ usado, rendimento }) {
  if (!Number.isInteger(rendimento) || rendimento < 1) return null;
  const resto = Math.round(((rendimento - inteiro(usado)) / rendimento) * 100);
  return Math.min(100, Math.max(0, resto));
}

/**
 * A chave da etiqueta 10x15 de uma venda lida. O carrinho do ML (pack) sai numa etiqueta so, entao os pedidos do mesmo
 * pack dividem a chave; nos outros canais e uma por pedido.
 */
export function chaveDaEtiquetaDoPedido({ origem, packId, id }) {
  return origem === "MERCADO_LIVRE" && packId ? `pack:${packId}:etiqueta` : `pedido:${id}:etiqueta`;
}

// Postado ou adiante: a etiqueta ja foi impressa e colada. Devolvido tambem gastou a dele.
const ENVIO_QUE_GASTOU_ETIQUETA = new Set(["POSTADO", "EM_TRANSITO", "ENTREGUE", "NAO_ENTREGUE", "DEVOLVIDO"]);

/**
 * A venda lida desconta uma etiqueta 10x15? So a que foi postada pela loja: o Full e etiquetado pelo ML, a venda de
 * antes do cadastro do insumo ja tinha a etiqueta fora da contagem, e o envio comprado pelo Rise ja descontou na compra.
 */
export function descontaEtiquetaDeEnvio({ statusDoEnvio, tipoDoEnvio, dataDaVenda, insumoDesde, temEnvioDoRise }) {
  if (!ENVIO_QUE_GASTOU_ETIQUETA.has(statusDoEnvio)) return false;
  if (tipoDoEnvio === "fulfillment") return false;
  if (!insumoDesde || !dataDaVenda) return false;
  if (!(new Date(dataDaVenda).getTime() > new Date(insumoDesde).getTime())) return false;
  return !temEnvioDoRise;
}

function numero(valor) {
  if (valor === null || valor === undefined || valor === "") return null;
  const lido = Number(String(valor).trim().replace(",", "."));
  return Number.isFinite(lido) ? lido : NaN;
}

const VAZIO = { insumoTipo: null, insumoLarguraCm: null, insumoAlturaCm: null, insumoRendimento: null };

/**
 * Os campos do insumo no Salvar do produto. Desligado, tudo zera; ligado, so ficam os campos do tipo escolhido (o
 * formulario mantem os outros montados e escondidos, e o servidor e quem zera).
 */
export function validarCamposDoInsumo({ insumo, insumoTipo, insumoLarguraCm, insumoAlturaCm, insumoRendimento, tipo, pecasProprias, servico }) {
  if (!insumo) return { ok: true, dados: { insumo: false, ...VAZIO } };

  const erros = {};
  if (tipo && tipo !== "SIMPLES") erros.insumo = "Kit não pode ser insumo.";
  else if (pecasProprias) erros.insumo = "Produto com peças próprias não pode ser insumo.";
  else if (servico) erros.insumo = "Serviço não pode ser insumo.";

  if (!insumoTipo) erros.insumoTipo = "Escolha o tipo de insumo.";
  else if (!TIPOS_DE_INSUMO.includes(insumoTipo)) erros.insumoTipo = "Tipo de insumo inválido.";

  const dados = { insumo: true, ...VAZIO, insumoTipo: insumoTipo ?? null };
  if (insumoTipo === "SAQUINHO_ZIP") {
    const largura = numero(insumoLarguraCm);
    const altura = numero(insumoAlturaCm);
    if (!(largura > 0 && largura <= 999)) erros.insumoLarguraCm = "Informe a largura do saquinho, em cm.";
    if (!(altura > 0 && altura <= 999)) erros.insumoAlturaCm = "Informe a altura do saquinho, em cm.";
    dados.insumoLarguraCm = largura;
    dados.insumoAlturaCm = altura;
  }
  if (insumoTipo === "RIBBON") {
    const rendimento = numero(insumoRendimento);
    if (!(Number.isInteger(rendimento) && rendimento >= 1 && rendimento <= 9_999_999)) erros.insumoRendimento = "Informe quantas etiquetas um rolo imprime.";
    dados.insumoRendimento = rendimento;
  }

  return Object.keys(erros).length ? { ok: false, erros } : { ok: true, dados };
}

const medida = (valor) => String(Number(valor)).replace(".", ",");

/** "N4 8,5×12": o nome do saquinho nos seletores (o codigo do fabricante e a medida, largura × altura). */
export function nomeDoSaquinho({ sku, insumoLarguraCm, insumoAlturaCm }) {
  return `${sku} ${medida(insumoLarguraCm)}×${medida(insumoAlturaCm)}`;
}
