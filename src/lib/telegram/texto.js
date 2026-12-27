import { TEXTO_DO_GRUPO, textoDaReputacao } from "@/lib/pedidos/reclamacoesTextos";
import { emDinheiro } from "@/lib/dinheiro";
import { mascararDadosPessoais } from "@/lib/riseAi/mascarar";

/**
 * O texto dos avisos do Telegram (spec do agente, §5a.7): texto puro, sem `parse_mode`, no maximo 4 linhas, com o
 * trecho de dado de cliente mascarado e cortado, e com `@`, `://` e a barra no comeco da linha neutralizados, para o
 * aviso nunca virar um comando, uma mencao ou um link que nao e nosso. Regras puras: a tela, o worker e o teste leem.
 */

export const LIMITE_DE_LINHAS = 4;
export const LIMITE_DO_TRECHO = 120;
/// A nova venda lista os produtos (pedido do dono em 19/11/2026): cabecalho, cliente, ate 8 itens, "e mais N", a linha
/// do envio (24/11/2026) e o total. Com 50 caracteres por nome o texto cabe nos 1.024 da legenda de uma foto do
/// Telegram; se um dia passar (codigos e nomes todos no teto), o Telegram recusa a foto e o aviso sai em texto.
export const MAXIMO_DE_ITENS_DA_VENDA = 8;
export const LIMITE_DE_LINHAS_DA_VENDA = MAXIMO_DE_ITENS_DA_VENDA + 5;
/// O resumo das 20h abre com as vendas (19/11/2026): titulo, total, ate 4 canais, lucro, consultas e IA. A linha das
/// varreduras saiu em 20/11/2026 (pedido do dono: "pode remover a varredura da mensagem").
/// Desde 22/11/2026 (pedido do dono: "A mensagem de produto zerado deve mostrar junto com o relatorio das 20hrs") o
/// resumo fecha com os produtos que zeraram: uma linha de titulo, ate 15 produtos e "e mais N".
export const MAXIMO_DE_CANAIS_DO_RESUMO = 4;
export const MAXIMO_DE_ZERADOS_DO_RESUMO = 15;
/// Mais uma linha desde a Tarefa 7b: "N vendas conferidas paradas", so quando ha alguma.
export const LIMITE_DE_LINHAS_DO_RESUMO = MAXIMO_DE_CANAIS_DO_RESUMO + 5 + 1 + MAXIMO_DE_ZERADOS_DO_RESUMO + 2;
/// O relatorio de parados (04/12/2026): titulo, total, novos, cabecalho + 10 produtos, cabecalho + 5 sem venda + "e mais N".
export const LIMITE_DE_LINHAS_DOS_PARADOS = 22;
/// Contas a receber (25/12/2026): os totais, ate 5 contas e "e mais N".
export const MAXIMO_DE_CONTAS_DO_AVISO = 5;
export const LIMITE_DE_LINHAS_DAS_CONTAS = MAXIMO_DE_CONTAS_DO_AVISO + 2;
/// Contas a pagar: os totais e ate 5 contas (sem "e mais N": os totais ja contam todas).
export const LIMITE_DE_LINHAS_DAS_CONTAS_A_PAGAR = MAXIMO_DE_CONTAS_DO_AVISO + 1;
const LIMITE_POR_TIPO = { novaVenda: LIMITE_DE_LINHAS_DA_VENDA, resumoDoDia: LIMITE_DE_LINHAS_DO_RESUMO, produtosParados: LIMITE_DE_LINHAS_DOS_PARADOS, contasAReceber: LIMITE_DE_LINHAS_DAS_CONTAS, contasAPagar: LIMITE_DE_LINHAS_DAS_CONTAS_A_PAGAR };

/** Quantas linhas o aviso de um tipo pode ter: 4, menos os que listam (venda, resumo, parados, contas). */
export function limiteDeLinhasDoTipo(tipo) {
  return LIMITE_POR_TIPO[tipo] ?? LIMITE_DE_LINHAS;
}

/**
 * `@` vira U+FF20 (o Telegram nao faz mencao), `://` vira `:∕∕` (U+2215, nao vira link) e `/` no comeco de uma
 * linha vira `∕` (nao vira comando). O resto do texto fica como esta.
 */
export function neutralizar(texto) {
  return String(texto ?? "")
    .replace(/@/g, "＠")
    .replace(/:\/\//g, ":∕∕")
    .replace(/(^|\n)\//g, "$1∕");
}

/** Um trecho de texto de terceiro (nome de produto, erro, mensagem): mascarado, numa linha so, cortado e neutralizado. */
export function trechoSeguro(texto, limite = LIMITE_DO_TRECHO) {
  const { texto: mascarado } = mascararDadosPessoais(String(texto ?? ""));
  const numaLinha = mascarado.replace(/\s*\r?\n\s*/g, " ").trim();
  const cortado = numaLinha.length > limite ? `${numaLinha.slice(0, limite)}…` : numaLinha;
  return neutralizar(cortado);
}

/** `1234.5` -> `1.234,50`. */
function formatarReais(valor) {
  const numero = Number(valor);
  if (!Number.isFinite(numero)) return "0,00";
  const [inteiro, centavos] = numero.toFixed(2).split(".");
  return `${inteiro.replace(/\B(?=(\d{3})+(?!\d))/g, ".")},${centavos}`;
}

/**
 * "2× 100101 Módulo Relé 5V - R$12,90 cada": o que o cliente comprou (kit conta como 1), o nosso código e o valor de
 * UMA peça (desenho do dono em 24/11/2026; até ali era o valor da linha). O unitário é o total da linha dividido pela
 * quantidade, para já levar o desconto do item; "cada" só aparece com mais de uma.
 */
function linhaDoItemDaVenda({ quantidade, sku, nome, total }) {
  const quantos = Number(quantidade) || 1;
  const produto = [sku ? trechoSeguro(sku, 20) : "", trechoSeguro(nome, 50)].filter(Boolean).join(" ");
  return `${quantos}× ${produto} - R$${formatarReais(Number(total) / quantos)}${quantos > 1 ? " cada" : ""}`;
}

/**
 * "Envio: Correios (Sedex)": a transportadora e, entre parenteses, o servico, como a Loja Integrada e o Bling gravam
 * no pedido. So um dos dois (ou os dois iguais): so ele. Nenhum: sem linha.
 */
function linhaDoEnvio(envio) {
  const transportadora = trechoSeguro(envio?.transportadora ?? "", 30);
  const servico = trechoSeguro(envio?.servico ?? "", 30);
  if (!transportadora && !servico) return "";
  if (!transportadora || !servico || transportadora.toLowerCase() === servico.toLowerCase()) return `Envio: ${transportadora || servico}`;
  return `Envio: ${transportadora} (${servico})`;
}

const DIA_COM_SEMANA = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", weekday: "long" });

/** "25/11 (quarta)": o dia de Sao Paulo do limite de despacho do Mercado Livre. Sem data (ou data invalida): vazio. */
function diaComSemana(quando) {
  const data = quando ? new Date(quando) : null;
  if (!data || Number.isNaN(data.getTime())) return "";
  const partes = Object.fromEntries(DIA_COM_SEMANA.formatToParts(data).map((parte) => [parte.type, parte.value]));
  return `${partes.day}/${partes.month} (${partes.weekday.replace(/-feira$/, "")})`;
}

const VENDAS_VAZIAS = { pedidos: 0, valor: 0, lucro: 0, semLucro: 0, canais: [] };
const quantasVendas = (quantas) => `${quantas} ${quantas === 1 ? "venda" : "vendas"}`;

/**
 * O bloco dos produtos que zeraram, no fim do resumo: "Produtos que zeraram: 2" e uma linha por produto (codigo e nome),
 * ate 15, depois "e mais N". Lista vazia: "Produtos que zeraram: nenhum". Sem lista (`null`: o aviso esta desmarcado na
 * aba Canais): sem bloco. Um numero (quem so tem a contagem): so a linha do total.
 */
function linhasDosZerados(zerados) {
  if (zerados === null || zerados === undefined) return [];
  if (!Array.isArray(zerados)) return [`Produtos que zeraram: ${Number(zerados) || 0}`];
  if (zerados.length === 0) return ["Produtos que zeraram: nenhum"];
  const resto = zerados.length - MAXIMO_DE_ZERADOS_DO_RESUMO;
  return [
    `Produtos que zeraram: ${zerados.length}`,
    ...zerados.slice(0, MAXIMO_DE_ZERADOS_DO_RESUMO).map(({ sku, nome }) => `• ${[trechoSeguro(sku, 20), trechoSeguro(nome, 50)].filter(Boolean).join(" ")}`),
    resto > 0 ? `e mais ${resto} ${resto === 1 ? "produto" : "produtos"}` : "",
  ];
}

const ESCOPO = { CLIENTES: "dos clientes", INTERNO: "interno" };
const NOME_DO_CANAL = { MERCADO_LIVRE: "Mercado Livre", LOJA_INTEGRADA: "Loja Integrada", BLING: "Bling", SHOPEE: "Shopee" };
/// Na nova venda o dono escreve a Loja Integrada como "LI" (24/11/2026); o resumo das 20h segue com o nome inteiro.
const CANAL_NA_VENDA = { ...NOME_DO_CANAL, LOJA_INTEGRADA: "LI" };

const tantos = (n, um, varios) => `${Number(n) || 0} ${Number(n) === 1 ? um : varios}`;
const diaEMes = (dia) => String(dia ?? "").slice(5).split("-").reverse().join("/");

/** Ferias da loja (07/12/2026): um tipo so, e o `fato` de quem calculou (src/lib/ferias/avisos.js) escolhe o texto. */
const FERIAS = {
  // Desde 15/12/2026 as ferias do ML e da LI sao independentes: cada canal tem o proprio aviso.
  rodadaML: ({ dias, comPrazo, falhas, titulos = [] }) => [
    `Férias no Mercado Livre: prazo de ${tantos(dias, "dia", "dias")}`,
    `${tantos(comPrazo, "anúncio", "anúncios")} com o prazo${falhas ? ` · ${tantos(falhas, "falha", "falhas")}` : ""}`,
    titulos.length ? trechoSeguro(`Falhou: ${titulos.join(", ")}`) : "",
  ],
  rodadaLI: ({ bloqueados, falhas }) => [
    "Férias na Loja Integrada ligadas",
    `${tantos(bloqueados, "produto", "produtos")} sem compra${falhas ? ` · ${tantos(falhas, "falha", "falhas")}` : ""}`,
  ],
  venda: ({ numero, dias }) => ["Venda no Mercado Livre durante as férias", `Pedido ${trechoSeguro(numero, 40)}${dias ? ` · prazo de ${tantos(dias, "dia", "dias")} no anúncio` : ""}`],
  saida: ({ canal, feitos, pendentes }) => {
    const nome = canal === "li" ? "na Loja Integrada" : "no Mercado Livre";
    return [
      pendentes ? `Férias ${nome}: a volta ficou presa` : `Férias ${nome} encerradas: tudo de volta`,
      canal === "li" ? tantos(feitos, "produto liberado", "produtos liberados") : `${tantos(feitos, "anúncio", "anúncios")} sem o prazo`,
      pendentes ? `${Number(pendentes)} ainda por desfazer: o Rise segue tentando` : "",
    ];
  },
  ligarModo: ({ de, ate }) => ["Férias da loja: ligue o modo férias no Mercado Livre", `Sem postagem de ${diaEMes(de)} a ${diaEMes(ate)}. O Rise não mexe no prazo dos anúncios.`],
  // Anuncio ativo no ML durante o modo ferias (19/12/2026): ate 3 titulos com o codigo, e "e mais N".
  // Desde 21/12/2026 a rotina pausa o que acha: a ultima linha diz se pausou todos (a conferencia de antes nao tinha os
  // numeros e fica sem ela).
  ativosML: ({ total, itens = [], pausados, falhas }) => {
    const resto = (Number(total) || 0) - Math.min(itens.length, 3);
    const pausa =
      pausados === undefined || pausados === null ? "" : Number(falhas) > 0 ? `Pausados pelo Rise: ${Number(pausados)}. Não pausou: ${Number(falhas)} (pause no ML).` : "Pausados pelo Rise.";
    return [
      `Férias: ${tantos(total, "anúncio ativo", "anúncios ativos")} no Mercado Livre`,
      trechoSeguro(itens.slice(0, 3).map(({ titulo, sku }) => (sku ? `${titulo} (${sku})` : titulo)).join(", "), 200),
      resto > 0 ? `e mais ${resto}` : "",
      pausa,
    ];
  },
  desligarModo: ({ hoje }) => ["Férias da loja: desligue o modo férias no Mercado Livre", hoje ? "A loja voltou hoje." : "As férias foram desligadas no Rise."],
};

const quantoFalta = (dias) => (dias <= 0 ? "hoje" : tantos(dias, "dia", "dias"));

/**
 * "Contas a receber: 1 vence hoje (R$380,00) · 3 atrasadas (R$1.240,00)" (so a parte que existe), as 5 mais atrasadas e
 * "e mais N". Os valores sao o que FALTA. O botao abre as atrasadas; sem nenhuma, o que vence hoje.
 */
function contasAReceber({ hoje, atrasadas, contas = [] }) {
  const partes = [
    hoje?.n > 0 ? `${tantos(hoje.n, "vence", "vencem")} hoje (${emDinheiro(hoje.valor)})` : "",
    atrasadas?.n > 0 ? `${tantos(atrasadas.n, "atrasada", "atrasadas")} (${emDinheiro(atrasadas.valor)})` : "",
  ];
  const resto = contas.length - MAXIMO_DE_CONTAS_DO_AVISO;
  return {
    linhas: [
      `Contas a receber: ${partes.filter(Boolean).join(" · ")}`,
      ...contas.slice(0, MAXIMO_DE_CONTAS_DO_AVISO).map((conta) => `• ${trechoSeguro(conta.nome, 60)} · ${emDinheiro(conta.valor)} · ${quantoFalta(conta.dias)}`),
      resto > 0 ? `e mais ${resto}` : "",
    ],
    caminho: `/financeiro/receber?situacao=${atrasadas?.n > 0 ? "atrasadas" : "hoje"}`,
  };
}

const quandoVence = (dias) => (dias === 0 ? "hoje" : `${dias > 0 ? "há" : "em"} ${tantos(Math.abs(dias), "dia", "dias")}`);

function valorDaContaAPagar({ valor, moeda, aConfirmar }) {
  if (aConfirmar) return "valor a confirmar";
  return emDinheiro(valor, moeda === "USD" ? { currency: "USD" } : {});
}

/**
 * "Contas a pagar: 2 vencem hoje (R$1.380,00) · 1 atrasada (R$240,00) · 3 nos próximos 3 dias (R$2.150,00) · 1 pede atenção" (so a parte
 * que existe) e as 5 primeiras: atrasadas, hoje, proximas. Os valores sao o que FALTA.
 */
function contasAPagar({ hoje, atrasadas, proximas, atencao = 0, contas = [] }) {
  const parte = (grupo, frase) => (grupo?.n > 0 ? `${frase(grupo.n)} (${grupo.valor === null ? "valor a confirmar" : emDinheiro(grupo.valor)})` : "");
  const partes = [
    parte(hoje, (n) => `${tantos(n, "vence", "vencem")} hoje`),
    parte(atrasadas, (n) => tantos(n, "atrasada", "atrasadas")),
    parte(proximas, (n) => `${n} nos próximos 3 dias`),
    atencao > 0 && tantos(atencao, "pede atenção", "pedem atenção"),
  ];
  return {
    linhas: [
      `Contas a pagar: ${partes.filter(Boolean).join(" · ")}`,
      ...contas.slice(0, MAXIMO_DE_CONTAS_DO_AVISO).map((conta) => `• ${trechoSeguro(conta.nome, 60)} · ${valorDaContaAPagar(conta)} · ${quandoVence(conta.dias)}`),
    ],
    caminho: "/financeiro/pagar",
  };
}

/** Cada tipo monta as linhas e diz para onde o botao "Abrir no Rise" leva. `dados` vem de quem calculou o aviso. */
const TIPOS = {
  contasAReceber,
  contasAPagar,
  // Notas de compra (26/12/2026): sem o valor, porque nem todo mundo que ve pedidos de compra ve custo.
  notasDeCompra: ({ ligadas = 0, esperam = [] }) => ({
    linhas: [
      `Notas de compra: ${[ligadas > 0 && `${tantos(ligadas, "ligada", "ligadas")} ao pedido`, esperam.length > 0 && `${tantos(esperam.length, "espera", "esperam")} você escolher o pedido`].filter(Boolean).join(" · ")}`,
      ...esperam.slice(0, 2).map((nota) => `• NF ${trechoSeguro(nota.numero, 20)} · ${trechoSeguro(nota.emitente, 60)}`),
      esperam.length > 2 ? `e mais ${esperam.length - 2}` : "",
    ],
    caminho: "/compras/notas",
  }),
  ferias: (dados) => ({
    linhas: (FERIAS[dados.fato] ?? (() => ["Férias da loja"]))(dados),
    caminho: dados.fato === "venda" ? `/pedidos/${dados.pedidoId}` : "/canais-de-venda/ferias",
  }),
  produtoZerou: ({ id, sku, nome }) => ({
    linhas: [`Produto zerou: ${sku}`, trechoSeguro(nome, 60)],
    caminho: `/produtos/${id}`,
  }),
  // Insumo abaixo do minimo (04/12/2026): o botao "Abrir reposição" leva a lista de Compras, onde ele ja esta.
  insumoMinimo: ({ sku, nome, estoque, minimo }) => ({
    linhas: ["Insumo abaixo do mínimo", `${trechoSeguro(nome, 60)} (${trechoSeguro(sku, 40)})`, `Estoque: ${Number(estoque) || 0} · mínimo: ${Number(minimo) || 0}`],
    caminho: "/compras/estoque-minimo",
  }),
  // Venda de cliente bloqueado (Pos-venda, 04/12/2026): o nome passa pelo trecho seguro; o botao abre o pedido.
  clienteBloqueado: ({ pedidoId, numero, cliente }) => ({
    linhas: [`Venda de cliente bloqueado: ${trechoSeguro(cliente, 60)} · Pedido ${trechoSeguro(numero, 40)}`],
    caminho: `/pedidos/${pedidoId}`,
  }),
  // Promocao da Central que falhou (04/12/2026): o produto, o que falhou e ONDE o preco da promocao ficou, para a pessoa ir
  // direto ao lugar certo. O botao abre a Central.
  promocaoFalhou: ({ sku, nome, momento, ficou, erro }) => ({
    linhas: [
      momento === "conferir" ? `Promoção encerrada com o preço que não voltou: ${trechoSeguro(sku, 40)}` : `Promoção falhou ao ${momento === "devolver" ? "devolver" : "aplicar"}: ${trechoSeguro(sku, 40)}`,
      trechoSeguro(nome, 60),
      ficou ? `Preço da promoção que ficou: ${trechoSeguro(ficou, 100)}` : "",
      trechoSeguro(erro),
    ],
    caminho: "/canais-de-venda/promocoes",
  }),
  // Relatorio de domingo dos produtos parados (04/12/2026): o total e o R$ parado da Central, os que passaram dos 90 dias na
  // semana, os 10 de maior R$ parado ("✉" = convite aberto do ML) e as promocoes que terminaram sem venda. O botao abre a Central.
  produtosParados: ({ dia, total = 0, dinheiro = 0, novos = 0, principais = [], semVenda = [], semVendaTotal = 0 }) => ({
    linhas: [
      `Produtos parados há mais de 90 dias · ${trechoSeguro(dia, 10)}`,
      `${total} ${total === 1 ? "produto" : "produtos"} · ${emDinheiro(Number(dinheiro) || 0)} parados`,
      `Novos nesta semana: ${novos}`,
      principais.length > 0 ? "Maiores valores parados:" : "",
      ...principais.slice(0, 10).map((p) => `• ${trechoSeguro(p.sku, 20)} ${trechoSeguro(p.nome, 40)} · ${p.dias === null || p.dias === undefined ? "sem venda" : `${p.dias} dias`} · ${emDinheiro(Number(p.valor) || 0)}${p.convite ? " ✉" : ""}`),
      semVenda.length > 0 ? "Terminaram promoção sem venda:" : "",
      ...semVenda.slice(0, 5).map((p) => `• ${trechoSeguro(p.sku, 20)} ${trechoSeguro(p.nome, 40)}`),
      semVendaTotal > semVenda.length ? `e mais ${semVendaTotal - semVenda.length}` : "",
    ],
    caminho: "/canais-de-venda/promocoes",
  }),
  orcamento: ({ escopo, estado, percentual, tetoBrl }) => ({
    linhas: [
      `IA: orçamento ${ESCOPO[escopo] ?? escopo} em ${Math.round(Number(percentual))}% do teto de R$${formatarReais(tetoBrl)}`,
      ...(estado === "esgotado" ? ["Respostas pagas param até o teto subir."] : []),
    ],
    caminho: "/rise-ai/configuracoes",
  }),
  varreduraPeloPc: ({ fonteNome, pedidoHa }) => ({
    linhas: [`Varredura pelo PC esperando: ${trechoSeguro(fonteNome, 60)}`, `Pedida há ${pedidoHa}; o Rise do PC não responde.`],
    caminho: "/mercados/fontes",
  }),
  varreduraFalhou: ({ fonteNome, erro }) => ({
    linhas: [`Varredura falhou: ${trechoSeguro(fonteNome, 60)}`, trechoSeguro(erro)],
    caminho: "/mercados/fontes",
  }),
  catalogoML: ({ anuncioId, sku, texto }) => ({
    linhas: [`Mercado Livre: anúncio do ${trechoSeguro(sku, 40)} ${trechoSeguro(texto)}`, "Confira se o catálogo é o certo para o produto."],
    caminho: `/canais-de-venda/mercado-livre/${anuncioId}`,
  }),
  // Pedidos de venda (fase 2): o nome do cliente passa pelo trecho seguro (mascara telefone/documento se vierem juntos).
  // Desde 19/11/2026 (pedido do dono) lista cada produto: quantidade, nome e valor.
  // Desde 24/11/2026 (desenho do dono) abre com "Canal de venda:": a Loja Integrada (escrita "LI") e o Bling levam o
  // numero do pedido ao lado, o Mercado Livre nao ("CASO FOR ML NAO PRECISA"); o item mostra o valor de uma peca; antes do
  // total vem o envio (LI e Bling: transportadora e servico) ou a data limite de despacho (ML: "Enviar até").
  novaVenda: ({ pedidoId, canal, numero, cliente, total, itens = [], envio = null, enviarAte = null }) => {
    const doML = canal === "MERCADO_LIVRE";
    const ate = doML ? diaComSemana(enviarAte) : "";
    return {
      linhas: [
        `Canal de venda: ${CANAL_NA_VENDA[canal] ?? canal}${doML ? "" : ` - Pedido: ${trechoSeguro(numero, 40)}`}`,
        cliente ? `Cliente: ${trechoSeguro(cliente, 60)}` : "",
        ...itens.slice(0, MAXIMO_DE_ITENS_DA_VENDA).map(linhaDoItemDaVenda),
        itens.length > MAXIMO_DE_ITENS_DA_VENDA ? `e mais ${itens.length - MAXIMO_DE_ITENS_DA_VENDA} ${itens.length - MAXIMO_DE_ITENS_DA_VENDA === 1 ? "item" : "itens"}` : "",
        doML ? (ate ? `Enviar até: ${ate}` : "") : linhaDoEnvio(envio),
        `Total: R$${formatarReais(total)}`,
      ],
      caminho: `/pedidos/${pedidoId}`,
    };
  },
  // Reclamacao aberta no ML (20/11/2026): o grupo do motivo, o que o comprador disse e o efeito na reputacao.
  reclamacaoML: ({ pedidoId, numero, total, grupo, motivo, afeta }) => ({
    linhas: [
      `Reclamação no Mercado Livre: pedido ${trechoSeguro(numero, 40)}`,
      `${TEXTO_DO_GRUPO[grupo] ?? "Reclamação"}${motivo ? `: ${trechoSeguro(motivo, 80)}` : ""}${textoDaReputacao(afeta) ? ` (${textoDaReputacao(afeta)})` : ""}`,
      `R$${formatarReais(total)} fora do faturamento e do lucro até a mediação fechar.`,
    ],
    caminho: `/pedidos/${pedidoId}`,
  }),
  // Devolucao postada (20/11/2026): emitir a nota de devolucao agora, antes de saber se o produto chega.
  notaDevolucao: ({ pedidoId, numero, total }) => ({
    linhas: [
      `Devolução postada: pedido ${trechoSeguro(numero, 40)}`,
      `Emita a nota de devolução de R$${formatarReais(total)} no faturador do Mercado Livre e marque no Rise.`,
    ],
    caminho: `/pedidos/${pedidoId}`,
  }),
  // E-mail da nota fiscal que falhou nas 3 tentativas (06/12/2026): so o numero da venda, nunca o e-mail nem o nome do cliente.
  emailDaNota: ({ pedidoId, numeroDaVenda }) => ({
    linhas: [`E-mail da nota não saiu: venda ${trechoSeguro(numeroDaVenda, 20)}`, "Falhou 3 vezes. Reenvie pelo Rise ou mande a nota ao cliente."],
    caminho: `/pedidos/${pedidoId}`,
  }),
  // Saldo da carteira do Melhor Envio abaixo do limite (23/11/2026): o botao "Adicionar saldo" abre a recarga do Rise.
  saldoFrete: ({ saldo, limite }) => ({
    linhas: [`Saldo do Melhor Envio baixo: R$${formatarReais(saldo)}`, `Limite do aviso: R$${formatarReais(limite)}. Sem saldo a etiqueta não é comprada.`],
    caminho: "/envios/saldo",
  }),
  aguardandoPecas: ({ pedidoId, numero, pecas }) => ({
    linhas: [`Pedido ${trechoSeguro(numero, 40)} aguardando peças`, trechoSeguro(pecas)],
    caminho: `/pedidos/${pedidoId}`,
  }),
  saudeDoRise: ({ rotulo, detalhe }) => ({
    linhas: [`Saúde do Rise: ${trechoSeguro(rotulo, 60)}`, trechoSeguro(detalhe)],
    caminho: "/configuracoes/saude",
  }),
  // Desde 19/11/2026 (pedido do dono) abre com as vendas do dia: o total, cada canal e o lucro. Os canais vem de quem
  // calculou (Mercado Livre, Loja Integrada e Bling sempre, mesmo com zero). Sem a linha das varreduras desde 20/11/2026.
  resumoDoDia: ({ dia, vendas = VENDAS_VAZIAS, consultas, anotadas, zerados, ia, paradas = 0 }) => ({
    linhas: [
      `Resumo de ${dia}`,
      `Vendas do dia: ${vendas.pedidos} · R$${formatarReais(vendas.valor)}`,
      ...vendas.canais.slice(0, MAXIMO_DE_CANAIS_DO_RESUMO).map((canal) => `${NOME_DO_CANAL[canal.canal] ?? canal.canal}: ${quantasVendas(canal.pedidos)}${canal.pedidos > 0 ? ` · R$${formatarReais(canal.valor)}` : ""}`),
      `Lucro do dia: R$${formatarReais(vendas.lucro)}${vendas.semLucro > 0 ? ` (fora ${quantasVendas(vendas.semLucro)} sem custo)` : ""}`,
      `Consultas pelo Claude/ChatGPT: ${consultas} (${anotadas} anotadas)`,
      `IA no mês: R$${formatarReais(ia.gastoBrl)} de R$${formatarReais(ia.tetoBrl)}`,
      // As vendas conferidas que pararam no meio das etapas (nota, etiqueta, e-mail): a mesma conta do filtro de Vendas.
      ...(Number(paradas) > 0 ? [Number(paradas) === 1 ? "1 venda conferida parada" : `${Number(paradas)} vendas conferidas paradas`] : []),
      ...linhasDosZerados(zerados),
    ],
    caminho: "/rise-ai/revisao",
  }),
};

/**
 * @param {keyof typeof TIPOS} tipo
 * @returns {{ texto: string, caminho: string }} o texto pronto (ja neutralizado inteiro: o `@` de um nome de loja
 *   tambem sai neutro) e o caminho do Rise do botao.
 */
export function mensagemDoAviso(tipo, dados) {
  const montar = TIPOS[tipo];
  if (!montar) throw new Error(`Tipo de aviso desconhecido: ${tipo}`);
  const { linhas, caminho } = montar(dados ?? {});
  const texto = neutralizar(linhas.filter((linha) => linha !== "").slice(0, limiteDeLinhasDoTipo(tipo)).join("\n"));
  return { texto, caminho };
}

/** O endereco do botao "Abrir no Rise": a `APP_URL_PUBLICA` mais o caminho; `null` sem base (o PC nao tem). */
export function linkAbrirNoRise(base, caminho) {
  const raiz = String(base ?? "").trim().replace(/\/+$/, "");
  if (!raiz) return null;
  return `${raiz}${caminho.startsWith("/") ? "" : "/"}${caminho}`;
}
