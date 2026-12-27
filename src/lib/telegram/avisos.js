import { readFile } from "node:fs/promises";
import { prisma } from "@/lib/db";
import { contarConferidasParadas } from "@/lib/conferencia/paradas";
import { caminhoDe } from "@/lib/arquivos";
import { permissoesDoLogin } from "@/lib/acessos/banco";
import { pcSemResposta, sinalDoVigiaDoPc } from "@/lib/coleta/fila";
import { hojeEmSaoPaulo } from "@/lib/ferramentas/cotacao";
import { lerSegredo } from "@/lib/integracoes/conexoes";
import { lucroQueConta } from "@/lib/pedidos/banco";
import { pagoEmNoHistoricoDaLI } from "@/lib/pedidos/despacho";
import { lerConfiguracao } from "@/lib/riseAi/configuracao";
import { ESCOPOS, estadoDoOrcamento, mesDeSaoPaulo } from "@/lib/riseAi/orcamento";
import { limitesDoDia } from "@/lib/riseAi/revisao";
import { coletarSaude, itensEmFalha } from "@/lib/saude/coletar";
import { avisoDeCatalogoPendente, textoDoAvisoDeCatalogo } from "@/lib/canaisDeVenda/ml/estadoNoML";
import { situacaoDoSaldo } from "@/lib/frete/saldo";
import { aCaminhoDosProdutos } from "@/lib/compras/banco";
import { notasDesde } from "@/lib/compras/sefaz/banco";
import { entraNaListaDeMinimo } from "@/lib/compras/regras";
import { avisosDasFerias } from "@/lib/ferias/avisos";
import { avisoDasContasAReceber } from "@/lib/financeiro/avisos";
import { avisoDasContasAPagar } from "@/lib/financeiro/pagar/avisos";
import { dadosDoAvisoDeFalha } from "@/lib/promocoes/falha";
import { listarParaCentral } from "@/lib/promocoes/lista";
import { DIAS_PARADO } from "@/lib/promocoes/regras";

import { ROTULO_DO_BOTAO, TIPOS_DE_AVISO } from "./avisosTipos";
import { textoDoMotivo } from "@/lib/pedidos/reclamacoesTextos";
import { MAXIMO_DE_FOTOS, criarClienteTelegram } from "./cliente";
import { SERVICO_TELEGRAM } from "./estado";
import { limiteDeLinhasDoTipo, mensagemDoAviso } from "./texto";

/**
 * Os avisos do Telegram (Rise AI, Entrega C1), mandados pelo worker NORMAL a cada minuto (o unico processo longo da VPS).
 *
 * Cada fato vira uma linha de `AvisoTelegram` com uma `chave` unica (`<fato>:<chatId>`): reinicio do worker, volta do
 * processo ou duas voltas no mesmo minuto nunca mandam o mesmo aviso duas vezes. A rotina grava primeiro o que e devido
 * e depois manda o que ainda nao saiu, ate 3 tentativas por aviso. Nunca lanca: falha do Telegram ou do banco vira o
 * resultado, e o worker segue.
 */

export const AVISOS_TELEGRAM_MS = 60 * 1000;
/** Mensagens por volta: o Telegram recusa rajada a um mesmo chat (429), e o que sobra sai no minuto seguinte. */
export const MAXIMO_POR_VOLTA = 10;
const PAUSA_ENTRE_MENSAGENS_MS = 1000;
const TENTATIVAS = 3;
const HORA_DO_RESUMO = 20;
/** A marca de que a linha de base dos produtos zerados ja foi tirada (ver `produtosZerados`). */
export const CHAVE_DA_BASE = "produto-zerou-base";
const CHAT_DA_BASE = "base";
const UM_DIA_MS = 24 * 60 * 60 * 1000;

const FUSO = "America/Sao_Paulo";
const horaEmSaoPaulo = (agora) => Number(new Intl.DateTimeFormat("en-GB", { timeZone: FUSO, hour: "2-digit", hour12: false }).format(new Date(agora)));
const diaEMes = (dia) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}`;

/** O resumo sai a partir das 20h de Sao Paulo, uma vez por dia; religado no dia seguinte, o de ontem nao sai. Pura. */
export function deveMandarResumo({ agora, jaMandadoHoje }) {
  return !jaMandadoHoje && horaEmSaoPaulo(agora) >= HORA_DO_RESUMO;
}

/// O relatorio dos produtos parados (Central de promocoes, 04/12/2026): domingo a partir das 20h de Sao Paulo, uma vez por
/// domingo. Se o worker estava parado as 20h, sai na primeira volta depois, ainda no domingo ou na segunda; na terca o
/// domingo ja passou e nao sai atrasado.
const HORA_DO_RELATORIO = 20;
const HORA_DA_RECUPERACAO = 8;
const diaDaSemana = (dia) => new Date(`${dia}T12:00:00Z`).getUTCDay();

/** O domingo (AAAA-MM-DD, Sao Paulo) a que o relatorio de `agora` pertence: hoje, se domingo; ontem, se segunda; senao nenhum. Pura. */
export function domingoDoRelatorio(agora) {
  const hoje = hojeEmSaoPaulo(new Date(agora));
  const semana = diaDaSemana(hoje);
  if (semana === 0) return hoje;
  if (semana === 1) return new Date(new Date(`${hoje}T12:00:00Z`).getTime() - UM_DIA_MS).toISOString().slice(0, 10);
  return null;
}

/** O relatorio de parados sai no domingo a partir das 20h (ou na segunda, se o domingo passou sem sair), uma vez. Pura. */
export function deveMandarParados({ agora, jaMandadoNoDomingo }) {
  if (jaMandadoNoDomingo) return false;
  const semana = diaDaSemana(hojeEmSaoPaulo(new Date(agora)));
  // A segunda so recupera o domingo perdido a partir das 08h (decisao do plano), nao na madrugada.
  if (semana === 1) return horaEmSaoPaulo(agora) >= HORA_DA_RECUPERACAO;
  return semana === 0 && horaEmSaoPaulo(agora) >= HORA_DO_RELATORIO;
}

/**
 * A janela do resumo de um dia: das 20h da vespera as 20h do dia, em Sao Paulo (pedido do dono em 20/11/2026: "vendas
 * após as 20hrs contabiliza para o dia seguinte"). Ate ali era o dia do calendario, e a venda feita entre a hora do
 * resumo e a meia-noite nao entrava em resumo nenhum. A janela e fixa, nao "ate agora": o resumo que sai atrasado
 * (worker parado as 20h) conta o mesmo, e o que veio depois das 20h fica para o de amanha, sem repetir. Pura.
 */
export function janelaDoResumo(dia) {
  const { inicio } = limitesDoDia(dia);
  const fim = new Date(inicio.getTime() + HORA_DO_RESUMO * 60 * 60 * 1000);
  return { inicio: new Date(fim.getTime() - UM_DIA_MS), fim };
}

/** O que a sessao libera nos avisos de dinheiro: `financeiro` = o dado; `pagar` = a tela Contas a pagar. */
export const acessosDoAviso = (sessao) => ({ financeiro: sessao.pode("dado.financeiro", "ver"), pagar: sessao.pode("tela.financeiro.pagar", "ver"), compras: sessao.pode("tela.compras.pedidos", "ver") });

/**
 * Quem recebe: usuario ativo, com chat vinculado e com a aba Canais (nao delegavel: o Administrador). `financeiro` e
 * `pagar` vem de `acessosDoAviso` e cortam os avisos das contas; `compras`, o das notas de compra.
 */
export async function destinatarios({ env = process.env } = {}) {
  const usuarios = await prisma.usuarioRise.findMany({
    where: { ativo: true, telegramChatId: { not: null } },
    select: { login: true, telegramChatId: true },
    orderBy: { login: "asc" },
  });
  const lista = [];
  for (const usuario of usuarios) {
    const sessao = await permissoesDoLogin(usuario.login, { env });
    if (sessao.pode("riseAi.configuracoes.canais", "ver")) lista.push({ login: usuario.login, chatId: usuario.telegramChatId, ...acessosDoAviso(sessao) });
  }
  return lista;
}

const minutosDesde = (data, agora) => {
  const minutos = Math.max(1, Math.round((agora - new Date(data).getTime()) / 60000));
  return minutos < 60 ? `${minutos} min` : `${Math.round(minutos / 60)} h`;
};

/**
 * Produto ativo com estoque zero. Na PRIMEIRA volta com o aviso ligado, os que ja estao zerados viram a linha de base
 * (gravados como "ja enviados", sem mensagem): senao o dono receberia o catalogo inteiro de uma vez. Produto que volta a
 * ter estoque perde as linhas dele, e o proximo zero avisa de novo. O insumo fica de fora: ele nao e mercadoria, e o
 * aviso dele e o do minimo (`insumosAbaixoDoMinimo`).
 */
async function produtosZerados() {
  const zerados = await prisma.produto.findMany({ where: { ativo: true, insumo: false, estoque: { lte: 0 } }, select: { id: true, sku: true, tituloBase: true } });
  const zeradoAgora = new Set(zerados.map((produto) => produto.id));

  // Rearma quem voltou a ter estoque: as linhas de produto-zerou de quem nao esta mais zerado saem.
  const comAviso = await prisma.avisoTelegram.findMany({ where: { tipo: "produtoZerou" }, select: { id: true, chave: true } });
  const idDaChave = (chave) => chave.split(":")[1];
  const rearmar = comAviso.filter((linha) => !zeradoAgora.has(idDaChave(linha.chave))).map((linha) => linha.id);
  if (rearmar.length) await prisma.avisoTelegram.deleteMany({ where: { id: { in: rearmar } } });

  const base = await prisma.avisoTelegram.findUnique({ where: { chave: CHAVE_DA_BASE } });
  if (!base) {
    const agora = new Date();
    await prisma.avisoTelegram.createMany({
      data: zerados.map((produto) => ({ chave: `produto-zerou:${produto.id}:${CHAT_DA_BASE}`, tipo: "produtoZerou", chatId: CHAT_DA_BASE, texto: "linha de base: já estava zerado ao ligar o aviso", enviadoEm: agora })),
      skipDuplicates: true,
    });
    await prisma.avisoTelegram.create({ data: { chave: CHAVE_DA_BASE, tipo: "base", chatId: CHAT_DA_BASE, texto: "linha de base dos produtos zerados", enviadoEm: agora } });
    return [];
  }

  const rearmados = new Set(rearmar);
  const jaTratados = new Set(comAviso.filter((linha) => !rearmados.has(linha.id)).map((linha) => idDaChave(linha.chave)));
  return zerados
    .filter((produto) => !jaTratados.has(produto.id))
    .map((produto) => ({ chave: `produto-zerou:${produto.id}`, dados: { id: produto.id, sku: produto.sku, nome: produto.tituloBase } }));
}

async function orcamentosNoLimite({ agora, config }) {
  const { mes } = mesDeSaoPaulo(new Date(agora));
  const devidos = [];
  for (const escopo of ESCOPOS) {
    const estado = await estadoDoOrcamento(escopo, { agora, config });
    if (estado.nivel === "normal") continue;
    devidos.push({ chave: `orcamento:${escopo}:${mes}:${estado.nivel}`, dados: { escopo, estado: estado.nivel, percentual: estado.percentual, tetoBrl: estado.tetoBrl } });
  }
  return devidos;
}

/** Pedido de varredura pelo PC esperando, com o Rise do PC sem dar sinal (a mesma regra da tela Fontes). */
async function pedidosDoPcEsperando({ agora }) {
  const fontes = await prisma.fonteColeta.findMany({ where: { varridaNoPc: true }, select: { id: true, nome: true } });
  if (fontes.length === 0) return [];
  const nomes = new Map(fontes.map((fonte) => [fonte.id, fonte.nome]));
  const pedidos = await prisma.job.findMany({ where: { tipo: "coleta", status: "PENDENTE", fonteId: { in: [...nomes.keys()] } }, select: { id: true, fonteId: true, criadoEm: true } });
  if (pedidos.length === 0) return [];
  const sinalEm = await sinalDoVigiaDoPc();
  return pedidos
    .filter((pedido) => pcSemResposta({ pedidoEm: pedido.criadoEm, sinalEm, agora }))
    .map((pedido) => ({ chave: `pc-esperando:${pedido.id}`, dados: { fonteNome: nomes.get(pedido.fonteId) ?? "fonte", pedidoHa: minutosDesde(pedido.criadoEm, agora) } }));
}

/** Varredura que falhou nas ultimas 24 h (job de teste fica de fora, como no worker). */
async function varredurasQueFalharam({ agora }) {
  const jobs = await prisma.job.findMany({
    where: { tipo: "coleta", status: "FALHOU", atualizadoEm: { gte: new Date(agora - UM_DIA_MS), lte: new Date(agora) } },
    select: { id: true, fonteId: true, payload: true, erro: true },
  });
  const reais = jobs.filter((job) => job.payload?.teste !== true);
  if (reais.length === 0) return [];
  const fonteDoJob = (job) => job.fonteId ?? job.payload?.fonteId ?? null;
  const ids = [...new Set(reais.map(fonteDoJob).filter(Boolean))];
  const nomes = new Map((await prisma.fonteColeta.findMany({ where: { id: { in: ids } }, select: { id: true, nome: true } })).map((fonte) => [fonte.id, fonte.nome]));
  return reais.map((job) => ({ chave: `varredura-falhou:${job.id}`, dados: { fonteNome: nomes.get(fonteDoJob(job)) ?? "fonte", erro: job.erro ?? "sem mensagem de erro" } }));
}

/// Os canais que o resumo sempre mostra, nesta ordem, mesmo sem venda no dia; outro canal (Shopee) so entra com venda.
const CANAIS_DO_RESUMO = ["MERCADO_LIVRE", "LOJA_INTEGRADA", "BLING"];
const centavos = (valor) => Math.round(valor * 100) / 100;

/// Loja Integrada: o pedido nasce "aguardando pagamento" (pix, boleto) e pode ser pago dias depois, ou nunca. O aviso
/// de nova venda e o resumo das 20h so contam o pedido pago, e pelo instante do pagamento: a 1a vez que o historico de
/// situacoes da LI mostra o pedido pago (`pagoEmNoHistoricoDaLI`); sem esse passo vale a data da venda. O teto de 15
/// dias so limita as consultas: a LI cancela bem antes o pedido que ninguem pagou.
const SEM_PAGAMENTO = ["AGUARDANDO_PAGAMENTO", "CANCELADO"];
const QUINZE_DIAS_MS = 15 * UM_DIA_MS;
const pagoEmDaLI = (pedido) => pagoEmNoHistoricoDaLI(pedido.historico) ?? pedido.dataDaVenda;

/**
 * As vendas de um periodo (pedido do dono em 19/11/2026: "número de vendas em cada canal. Valor financeiro de venda e
 * lucro do dia"; o resumo passa a janela das 20h as 20h), pela regra da tela Vendas e do relatorio do MCP: cancelado nao entra, o valor e o total
 * do pedido (com o frete cobrado) e o lucro e o real do pedido fechado ou devolvido e o estimado dos outros
 * (`lucroQueConta`). `semLucro` conta as vendas sem lucro calculado (item sem custo): ficam fora da soma, e o texto diz.
 */
export async function vendasDoDia({ inicio, fim }) {
  const select = { canal: true, status: true, total: true, lucroFechado: true, lucroEstimado: true, lucroReal: true };
  // A Loja Integrada conta pelo PAGAMENTO, nao pela venda (pedido do dono em 20/11/2026: "vendas da li nao pagas nao
  // devem ser contabilizda. Se for paga depois das 20hrs entra para o dia seguinte"): so o pedido pago, no periodo em
  // que o pagamento caiu. O boleto de anteontem pago hoje e venda de hoje; o pedido de hoje ainda sem pagamento nao e
  // de dia nenhum. Os outros canais seguem pela data da venda.
  const [dosOutrosCanais, daLojaIntegrada] = await Promise.all([
    // A venda com reclamacao aberta no ML fica fora do resumo (20/11/2026), como fica fora da tela Vendas.
    prisma.pedidoDeVenda.findMany({ where: { canal: { not: "LOJA_INTEGRADA" }, dataDaVenda: { gte: inicio, lt: fim }, status: { not: "CANCELADO" }, emMediacao: false }, select }),
    prisma.pedidoDeVenda.findMany({
      where: { canal: "LOJA_INTEGRADA", dataDaVenda: { gte: new Date(inicio.getTime() - QUINZE_DIAS_MS), lt: fim }, status: { notIn: SEM_PAGAMENTO } },
      select: { ...select, dataDaVenda: true, historico: true },
    }),
  ]);
  const pedidos = [...dosOutrosCanais, ...daLojaIntegrada.filter((p) => pagoEmDaLI(p) >= inicio && pagoEmDaLI(p) < fim)];
  const porCanal = new Map(CANAIS_DO_RESUMO.map((canal) => [canal, { canal, pedidos: 0, valor: 0 }]));
  let valor = 0;
  let lucro = 0;
  let semLucro = 0;
  for (const pedido of pedidos) {
    const linha = porCanal.get(pedido.canal) ?? { canal: pedido.canal, pedidos: 0, valor: 0 };
    linha.pedidos += 1;
    linha.valor = centavos(linha.valor + Number(pedido.total));
    porCanal.set(pedido.canal, linha);
    valor += Number(pedido.total);
    const doPedido = lucroQueConta(pedido);
    if (doPedido === null) semLucro += 1;
    else lucro += doPedido;
  }
  return { pedidos: pedidos.length, valor: centavos(valor), lucro: centavos(lucro), semLucro, canais: [...porCanal.values()] };
}

/**
 * O que o resumo das 20h conta: das 20h da vespera as 20h do dia de Sao Paulo de `agora` (`janelaDoResumo`). As
 * consultas e os produtos que zeraram seguem a mesma janela das vendas, para o resumo falar de um periodo so. As
 * varreduras sairam da mensagem em 20/11/2026 (pedido do dono).
 */
export async function resumoDoDia({ agora = Date.now(), config, contarParadas = contarConferidasParadas } = {}) {
  const dia = hojeEmSaoPaulo(new Date(agora));
  const { inicio, fim } = janelaDoResumo(dia);
  const naJanela = { gte: inicio, lt: fim };
  const [vendas, consultas, anotadas, zerados, ia, paradas] = await Promise.all([
    vendasDoDia({ inicio, fim }),
    prisma.chamadaMcp.count({ where: { quando: naJanela } }),
    prisma.chamadaMcp.count({ where: { quando: naJanela, ferramenta: "anotarDuvida" } }),
    // Com o aviso "Produto que zerou" desmarcado na aba Canais ninguem anota os zerados: o resumo sai sem o bloco.
    config?.telegram?.avisos?.produtoZerou === false ? null : zeradosDaJanela(naJanela),
    estadoDoOrcamento("CLIENTES", { agora, config }),
    // A mesma conta do filtro "Conferidas paradas" da lista de Vendas; so le o banco.
    // Linha opcional: se a conta falhar, o resumo sai sem ela (nunca deixa de sair por causa dela). `contarParadas` so o teste troca.
    Promise.resolve()
      .then(() => contarParadas())
      .catch((erro) => {
        console.error("[telegram] conferidas paradas fora do resumo:", erro);
        return null;
      }),
  ]);
  return {
    dia: diaEMes(dia),
    vendas,
    consultas,
    anotadas,
    zerados,
    ia: { gastoBrl: ia.gastoBrl, tetoBrl: ia.tetoBrl },
    paradas,
  };
}

/**
 * Os produtos que zeraram no periodo e continuam zerados, para a lista do resumo das 20h (pedido do dono em 22/11/2026:
 * "A mensagem de produto zerado deve mostrar junto com o relatorio das 20hrs"). Saem das linhas `produto-zerou` que a
 * rotina anota a cada volta (`produtosZerados`): a da linha de base nao conta, e a de quem voltou a ter estoque e apagada
 * la; o filtro de estoque aqui cobre quem voltou depois da ultima volta. Por codigo.
 */
async function zeradosDaJanela(naJanela) {
  const linhas = await prisma.avisoTelegram.findMany({ where: { tipo: "produtoZerou", chatId: { not: CHAT_DA_BASE }, criadoEm: naJanela }, select: { chave: true } });
  const ids = [...new Set(linhas.map((linha) => linha.chave.split(":")[1]))];
  if (ids.length === 0) return [];
  const produtos = await prisma.produto.findMany({ where: { id: { in: ids }, ativo: true, insumo: false, estoque: { lte: 0 } }, select: { sku: true, tituloBase: true }, orderBy: { sku: "asc" } });
  return produtos.map((produto) => ({ sku: produto.sku, nome: produto.tituloBase }));
}

async function resumosDevidos({ agora, config }) {
  const dia = hojeEmSaoPaulo(new Date(agora));
  const jaMandadoHoje = (await prisma.avisoTelegram.count({ where: { chave: { startsWith: `resumo:${dia}:` } } })) > 0;
  if (!deveMandarResumo({ agora, jaMandadoHoje })) return [];
  return [{ chave: `resumo:${dia}`, dados: await resumoDoDia({ agora, config }) }];
}

/// A Saude do Rise e lida no maximo a cada 5 min (le disco, banco e conexoes; a rotina roda a cada minuto). O que ficou
/// vermelho vira um aviso por item e por dia de Sao Paulo: nada de repetir a cada volta enquanto o problema continua.
const LER_SAUDE_MS = 5 * 60 * 1000;
/// Itens que ja tem aviso proprio (pedido do PC esperando, orcamento da IA): sem eles, o mesmo fato chegaria duas vezes.
const SAUDE_COM_AVISO_PROPRIO = new Set(["pc", "orcamento-CLIENTES", "orcamento-INTERNO"]);
let saudeLidaEm = 0;

async function saudeEmVermelho({ agora }) {
  if (agora - saudeLidaEm < LER_SAUDE_MS) return [];
  saudeLidaEm = agora;
  const dia = hojeEmSaoPaulo(new Date(agora));
  return itensEmFalha(await coletarSaude({ agora }))
    .filter((item) => !SAUDE_COM_AVISO_PROPRIO.has(item.id))
    .map((item) => ({ chave: `saude:${item.id}:${dia}`, dados: { rotulo: item.rotulo, detalhe: item.detalhe } }));
}

/** Anuncio do ML que entrou, saiu ou trocou de catalogo e o dono ainda nao abriu (25/10/2026); um aviso por mudanca. */
async function catalogosDoML() {
  const anuncios = await prisma.anuncio.findMany({
    where: { canal: "MERCADO_LIVRE", status: "PUBLICADO", idExterno: { not: null } },
    select: { id: true, dados: true, produto: { select: { sku: true } } },
  });
  return anuncios
    .filter((anuncio) => avisoDeCatalogoPendente(anuncio.dados?.publicacao?.estadoML))
    .map((anuncio) => {
      const aviso = anuncio.dados.publicacao.estadoML.catalogoAviso;
      return { chave: `catalogo-ml:${anuncio.id}:${String(aviso.em ?? "").replace(/\D/g, "")}`, dados: { anuncioId: anuncio.id, sku: anuncio.produto?.sku ?? "", texto: textoDoAvisoDeCatalogo(aviso) } };
    });
}

/// Nova venda: so o pedido lido ha pouco (2 h) e vendido ha pouco (24 h). A carga inicial e as releituras criam linhas
/// de vendas antigas, e o aviso de uma venda de ontem nao serve para nada.
const DUAS_HORAS_MS = 2 * 60 * 60 * 1000;
const SETE_DIAS_MS = 7 * UM_DIA_MS;

/// Loja Integrada: o aviso so sai com o pagamento aprovado (pedido do dono em 20/11/2026: "Nos pedidos da Li apenas me
/// enviar se o pagamento tiver sido aprovado"). O pedido da LI nasce "aguardando pagamento" (pix, boleto) e pode ser pago
/// dias depois, ou nunca; a regra do "lido ha pouco" o avisaria sem pagamento e perderia o que foi pago mais tarde. Por
/// isso a LI vai por outra consulta: pedido ja pago (ou adiante) cujo pagamento foi nas ultimas 24 h, pelo historico de
/// situacoes da LI (`pagoEmNoHistoricoDaLI`); sem o passo no historico vale a data da venda. O que foi pago ha mais
/// tempo (carga inicial, releitura) nao avisa, e a chave do aviso impede a repeticao (`pagoEmDaLI`, acima).
async function novasVendas({ agora }) {
  const select = {
    id: true,
    canal: true,
    numero: true,
    nomeDoComprador: true,
    total: true,
    dataDaVenda: true,
    // 24/11/2026 (desenho do dono): a LI e o Bling mostram a transportadora e o servico; o ML, a data limite de despacho.
    envio: true,
    despacharAte: true,
    itens: { orderBy: { ordem: "asc" }, select: { titulo: true, quantidade: true, quantidadeDoKit: true, total: true, produto: { select: { sku: true } } } },
  };
  const [lidasHaPouco, daLojaIntegrada] = await Promise.all([
    prisma.pedidoDeVenda.findMany({
      where: { canal: { not: "LOJA_INTEGRADA" }, criadoEm: { gte: new Date(agora - DUAS_HORAS_MS) }, dataDaVenda: { gte: new Date(agora - UM_DIA_MS) }, status: { not: "CANCELADO" } },
      select,
    }),
    prisma.pedidoDeVenda.findMany({
      where: { canal: "LOJA_INTEGRADA", dataDaVenda: { gte: new Date(agora - QUINZE_DIAS_MS) }, status: { notIn: SEM_PAGAMENTO } },
      select: { ...select, historico: true },
    }),
  ]);
  const pagasHaPouco = daLojaIntegrada.filter((p) => pagoEmDaLI(p).getTime() >= agora - UM_DIA_MS);
  const pedidos = [...lidasHaPouco, ...pagasHaPouco].sort((a, b) => a.dataDaVenda - b.dataDaVenda);
  return pedidos.map((p) => ({
    chave: `nova-venda:${p.id}`,
    dados: {
      pedidoId: p.id,
      canal: p.canal,
      numero: p.numero,
      cliente: p.nomeDoComprador,
      total: Number(p.total),
      itens: p.itens.map(itemDoAviso),
      envio: { transportadora: p.envio?.transportadora ?? null, servico: p.envio?.servico ?? null },
      enviarAte: p.despacharAte ? p.despacharAte.toISOString() : null,
    },
  }));
}

/// Reclamacao aberta no Mercado Livre (20/11/2026, Opcao 1 do dono): um aviso por reclamacao de pedido que o Rise tem, aberta
/// nos ultimos 3 dias (o worker pode ter ficado parado; a chave impede a repeticao). A fechada nao avisa.
const TRES_DIAS_MS = 3 * UM_DIA_MS;
const ESPERA_DA_CONVERSA_MS = 10 * 60 * 1000;
async function reclamacoesAbertas({ agora }) {
  const lidas = await prisma.reclamacaoML.findMany({
    where: { status: "opened", pedidoId: { not: null }, abertaEm: { gte: new Date(agora - TRES_DIAS_MS) } },
    orderBy: { abertaEm: "asc" },
    select: { id: true, tipo: true, abertaEm: true, grupo: true, motivoNome: true, motivoDetalhe: true, afetaReputacao: true, pedido: { select: { id: true, numero: true, total: true } } },
  });
  // Atendimento do ML, fase 3 (25/11/2026): a reclamacao com conversa ganha o aviso COM BOTOES do atendimento, pelo mesmo
  // interruptor; este aqui, sem botoes, nao sai para ela (seriam dois avisos da mesma reclamacao). A reclamacao
  // `mediations` recem-aberta espera 10 min: e o tempo de a rotina do atendimento (5 min) criar a linha dela.
  const comConversa = new Set((await prisma.atendimentoML.findMany({ where: { tipo: "RECLAMACAO", idExterno: { in: lidas.map((r) => r.id) } }, select: { idExterno: true } })).map((a) => a.idExterno));
  const abertas = lidas.filter((r) => !comConversa.has(r.id) && (r.tipo !== "mediations" || r.abertaEm.getTime() <= agora - ESPERA_DA_CONVERSA_MS));
  return abertas.map((r) => ({
    chave: `reclamacao-ml:${r.pedido.id}:${r.id}`,
    dados: { pedidoId: r.pedido.id, numero: r.pedido.numero, total: Number(r.pedido.total), grupo: r.grupo, motivo: textoDoMotivo({ nome: r.motivoNome, detalhe: r.motivoDetalhe }), afeta: r.afetaReputacao },
  }));
}

/// Devolucao postada pelo cliente sem a nota de devolucao marcada (20/11/2026, pedido do dono: emitir na postagem). Um aviso
/// por reclamacao de pedido que o Rise tem, postada nos ultimos 3 dias (a chave impede a repeticao); marcada, nao avisa.
async function devolucoesSemNota({ agora }) {
  const postadas = await prisma.reclamacaoML.findMany({
    where: { pedidoId: { not: null }, notaDevolucaoEm: null, devolucaoStatus: { in: ["shipped", "pending_delivered", "delivered", "not_delivered"] }, devolucaoPostadaEm: { gte: new Date(agora - TRES_DIAS_MS) } },
    orderBy: { devolucaoPostadaEm: "asc" },
    select: { id: true, pedido: { select: { id: true, numero: true, total: true } } },
  });
  return postadas.map((r) => ({ chave: `nota-devolucao:${r.pedido.id}:${r.id}`, dados: { pedidoId: r.pedido.id, numero: r.pedido.numero, total: Number(r.pedido.total) } }));
}

/// O e-mail da nota fiscal que falhou nas 3 tentativas (06/12/2026): UM aviso por venda (a chave e a venda), nos ultimos 3 dias.
async function emailsDaNotaQueFalharam({ agora }) {
  const falhas = await prisma.conferenciaDeVenda.findMany({
    where: { emailDaNotaResultado: { startsWith: "FALHA" }, emailDaNotaTentativas: { gte: 3 }, emailDaNotaEm: { gte: new Date(agora - TRES_DIAS_MS) } },
    orderBy: { emailDaNotaEm: "asc" },
    select: { pedido: { select: { id: true, numeroDaVenda: true } } },
  });
  return falhas.map((f) => ({ chave: `email-nota:${f.pedido.id}`, dados: { pedidoId: f.pedido.id, numeroDaVenda: f.pedido.numeroDaVenda } }));
}

/// O item como o cliente comprou: a `quantidade` do banco e em unidades do produto, entao 1 "Kit de 20" esta gravado
/// como 20; o aviso mostra 1 (o titulo do anuncio ja diz que e kit).
function itemDoAviso(item) {
  const kit = Number(item.quantidadeDoKit) > 1 ? Number(item.quantidadeDoKit) : 1;
  const vendidos = item.quantidade % kit === 0 ? item.quantidade / kit : item.quantidade;
  return { quantidade: vendidos, sku: item.produto?.sku ?? null, nome: item.titulo, total: Number(item.total) };
}

/// O Telegram recusa foto acima de 10 MB. As do Rise sao padronizadas e ficam bem abaixo; uma antiga pode passar.
const MAXIMO_DA_FOTO_BYTES = 10 * 1024 * 1024;
const TIPO_DA_FOTO = { png: "image/png", webp: "image/webp" };

async function lerFotoDoDisco(sku, arquivo) {
  const caminho = caminhoDe(sku, "IMAGEM", arquivo);
  if (!caminho) throw new Error(`caminho inválido para a foto ${arquivo}`);
  return readFile(caminho);
}

/**
 * As fotos do aviso de nova venda (pedido do dono em 19/11/2026: uma foto por produto vendido): a principal de cada
 * produto, na ordem dos itens, sem repetir produto e ate 10 (o album do Telegram). Item que nao esta no Rise, produto
 * sem foto e arquivo que nao abre ficam de fora: a foto e complemento, e o aviso sai so em texto quando nenhuma serve.
 * Lida na hora do envio, porque a linha do aviso guarda so o texto.
 *
 * @returns {Promise<Array<{ bytes: Buffer, nome: string, tipo: string }>>}
 */
export async function fotosDaVenda(pedidoId, { lerFoto = lerFotoDoDisco } = {}) {
  const itens = await prisma.itemDoPedidoDeVenda.findMany({ where: { pedidoId, produtoId: { not: null } }, orderBy: { ordem: "asc" }, select: { produtoId: true } });
  const produtoIds = [...new Set(itens.map((item) => item.produtoId))].slice(0, MAXIMO_DE_FOTOS);
  if (produtoIds.length === 0) return [];
  const arquivos = await prisma.produtoArquivo.findMany({
    where: { produtoId: { in: produtoIds }, tipo: "IMAGEM", papel: "FOTO" },
    orderBy: [{ principal: "desc" }, { ordem: "asc" }],
    select: { produtoId: true, arquivo: true, produto: { select: { sku: true } } },
  });
  const fotos = [];
  for (const produtoId of produtoIds) {
    const arquivo = arquivos.find((linha) => linha.produtoId === produtoId);
    if (!arquivo) continue;
    try {
      const bytes = await lerFoto(arquivo.produto.sku, arquivo.arquivo);
      if (!bytes?.length || bytes.length > MAXIMO_DA_FOTO_BYTES) continue;
      const extensao = String(arquivo.arquivo).split(".").pop().toLowerCase();
      fotos.push({ bytes, nome: arquivo.arquivo, tipo: TIPO_DA_FOTO[extensao] ?? "image/jpeg" });
    } catch {
      // Foto que sumiu do disco: o aviso segue com as outras (ou so com o texto).
    }
  }
  return fotos;
}

/** "falta 2× 900211 (previsão 12/11); falta 1× 100101" a partir do `pecas` gravado no pedido. */
function linhaDasFaltas(pecas) {
  return (pecas?.pecas ?? [])
    .filter((peca) => Number(peca?.falta) > 0)
    .map((peca) => `falta ${peca.falta}× ${peca.sku ?? "peça"}${peca.previsao ? ` (previsão ${peca.previsao})` : ""}`)
    .join("; ");
}

/// Nos primeiros minutos de uma venda de canal o Rise ainda nao viu a copia dela no Bling, e o saldo ja lido sem a
/// unidade parece falta (22/11/2026, o alarme falso do pedido 2000019705429742). A copia e a releitura do pedido chegam
/// em poucos minutos e desfazem o "Aguardando pecas"; o aviso espera esse tempo, e a falta de verdade avisa 15 min depois.
const ESPERA_DAS_PECAS_MS = 15 * 60 * 1000;

/** Pedido parado esperando peca, vendido na ultima semana e ha mais de 15 min: um aviso por pedido (a chave nao repete). */
async function pedidosAguardandoPecas({ agora }) {
  const pedidos = await prisma.pedidoDeVenda.findMany({
    where: { status: "AGUARDANDO_PECAS", dataDaVenda: { gte: new Date(agora - SETE_DIAS_MS), lte: new Date(agora - ESPERA_DAS_PECAS_MS) } },
    select: { id: true, numero: true, pecas: true },
  });
  return pedidos.map((p) => ({ chave: `aguardando-pecas:${p.id}`, dados: { pedidoId: p.id, numero: p.numero, pecas: linhaDasFaltas(p.pecas) } }));
}

/**
 * O saldo da carteira do Melhor Envio abaixo do limite (pedido do dono em 23/11/2026): UM aviso por queda. A chave leva o
 * instante em que o saldo caiu (`saldoBaixoDesde`, gravado pelo worker), entao so volta a avisar depois de o saldo subir
 * acima do limite e cair de novo.
 */
async function saldoDoFreteBaixo() {
  const situacao = await situacaoDoSaldo();
  if (!situacao.baixoDesde || situacao.saldo === null) return [];
  return [{ chave: `saldo-frete:${new Date(situacao.baixoDesde).toISOString()}`, dados: { saldo: situacao.saldo, limite: situacao.limite } }];
}

/**
 * Insumo (saquinho, etiqueta, ribbon, caixa) abaixo do estoque minimo (04/12/2026): a mesma conta da reposicao de Compras
 * (`entraNaListaDeMinimo`: estoque mais o que ja esta a caminho abaixo do minimo). UM aviso por queda: a linha fica
 * enquanto ele esta abaixo, e sai quando volta ao minimo (ou ganha um pedido a caminho que cobre), para a proxima queda
 * avisar de novo. Sem linha de base: sao poucos, e o que ja esta abaixo ao ligar o aviso e justamente o que comprar.
 */
async function insumosAbaixoDoMinimo() {
  const candidatos = await prisma.produto.findMany({
    where: { insumo: true, ativo: true, estoqueMinimo: { not: null }, estoque: { lt: prisma.produto.fields.estoqueMinimo } },
    select: { id: true, sku: true, tituloBase: true, estoque: true, estoqueMinimo: true, insumo: true, conferido: true, ativo: true, tipo: true, pecasProprias: true },
    orderBy: { sku: "asc" },
  });
  const caminhos = await aCaminhoDosProdutos(candidatos.map((produto) => produto.id));
  const abaixo = candidatos.filter((produto) => entraNaListaDeMinimo(produto, caminhos.get(produto.id)));
  const abaixoAgora = new Set(abaixo.map((produto) => produto.id));

  const comAviso = await prisma.avisoTelegram.findMany({ where: { tipo: "insumoMinimo" }, select: { id: true, chave: true } });
  const rearmar = comAviso.filter((linha) => !abaixoAgora.has(linha.chave.split(":")[1])).map((linha) => linha.id);
  if (rearmar.length) await prisma.avisoTelegram.deleteMany({ where: { id: { in: rearmar } } });

  return abaixo.map((produto) => ({
    chave: `insumo-minimo:${produto.id}`,
    dados: { id: produto.id, sku: produto.sku, nome: produto.tituloBase, estoque: produto.estoque, minimo: produto.estoqueMinimo },
  }));
}

/**
 * Promocao da Central que FALHOU na ultima semana (04/12/2026): nao aplicou, nao devolveu ou, depois de encerrada, o preco
 * nao voltou (a conferencia diaria). UM aviso por promocao (a chave nao repete). A rotina grava o `atualizadoEm` do
 * instante da falha, entao a janela de 7 dias conta a partir dela.
 */
async function promocoesQueFalharam({ agora }) {
  const promocoes = await prisma.promocao.findMany({
    where: { situacao: "FALHOU", atualizadoEm: { gte: new Date(agora - SETE_DIAS_MS) } },
    select: { id: true, precoPromocional: true, passos: true, erro: true, produto: { select: { sku: true, tituloBase: true } } },
    orderBy: { atualizadoEm: "asc" },
  });
  const falhas = promocoes.map((p) => ({ chave: `promocao-falhou:${p.id}`, dados: dadosDoAvisoDeFalha(p) }));
  // Meia aplicacao que a rotina desfez sozinha (vai a DEVOLVENDO, nao a FALHOU): o dono precisa saber que a promocao nao
  // entrou. A marca `aplicacaoFalhou` fica nos passos depois de ENCERRADA; chave propria para uma falha posterior da mesma
  // promocao (devolucao ou conferencia) ainda ter o seu aviso.
  const desfeitas = await prisma.promocao.findMany({
    where: { situacao: { in: ["DEVOLVENDO", "ENCERRADA", "FALHOU"] }, atualizadoEm: { gte: new Date(agora - SETE_DIAS_MS) } },
    select: { id: true, passos: true, produto: { select: { sku: true, tituloBase: true } } },
    orderBy: { atualizadoEm: "asc" },
  });
  for (const p of desfeitas) {
    const marca = p.passos?.aplicacaoFalhou;
    if (!marca || !(Date.parse(marca.em) >= agora - SETE_DIAS_MS)) continue;
    falhas.push({
      chave: `promocao-desfeita:${p.id}`,
      dados: { sku: p.produto?.sku ?? "", nome: p.produto?.tituloBase ?? "", momento: "aplicar", ficou: marca.ficou ?? "", erro: `${marca.erro} O Rise está devolvendo o preço de antes.` },
    });
  }
  return falhas;
}

/**
 * Venda de cliente bloqueado (Pos-venda, 04/12/2026): o pedido NOVO que a leitura marcou com `clienteBloqueado` (so nasce no
 * pedido criado com o cliente ja bloqueado). Lido ha pouco (2 h), como a nova venda: a carga inicial e as releituras nao
 * avisam, e a chave impede a repeticao.
 */
async function vendasDeClienteBloqueado({ agora }) {
  const pedidos = await prisma.pedidoDeVenda.findMany({
    where: { avisos: { has: "clienteBloqueado" }, criadoEm: { gte: new Date(agora - DUAS_HORAS_MS) }, status: { not: "CANCELADO" } },
    orderBy: { criadoEm: "asc" },
    select: { id: true, numero: true, nomeDoComprador: true },
  });
  return pedidos.map((p) => ({ chave: `cliente-bloqueado:${p.id}`, dados: { pedidoId: p.id, numero: p.numero, cliente: p.nomeDoComprador } }));
}

const MAXIMO_SEM_VENDA = 5;

/**
 * O relatorio de domingo: os MESMOS numeros da Central (`listarParaCentral`: o "parado" e o R$ parado pela mesma conta da
 * lista), os 10 de maior R$ parado, os que passaram dos 90 dias nesta semana e as promocoes que terminaram sem venda.
 *
 * @returns {Promise<{ dados: object, texto: string, botao: string }>} `texto` e o aviso pronto e `botao` o caminho do botao.
 */
export async function relatorioDeParados({ agora = Date.now() } = {}) {
  const instante = new Date(agora);
  const domingo = domingoDoRelatorio(agora) ?? hojeEmSaoPaulo(instante);
  // Sem os kits: o kit parado repete o R$ das pecas dele e tomaria lugares dos 10 de maior R$ (o total nao os soma).
  const lista = await listarParaCentral({ parados: true, por: 10, agora: instante, kits: false });
  // Parado agora = ultima venda ha 91 dias ou mais; nao parado ha 7 dias = ultima venda depois de agora - 98 dias. Quem
  // nunca vendeu nao tem data e ja era parado.
  const corte = (DIAS_PARADO + 1) * UM_DIA_MS;
  const novos = await prisma.produto.count({
    where: { conferido: true, servico: false, insumo: false, estoque: { gt: 0 }, ultimaVendaEm: { gt: new Date(agora - SETE_DIAS_MS - corte), lte: new Date(agora - corte) } },
  });
  // Terminou na semana do relatorio: a janela de 7 dias termina no domingo 20h de Sao Paulo (a hora do envio), e NAO em
  // `agora`, entao o envio de domingo e o de segunda cobrem o mesmo intervalo e nada sai duas vezes. O fim efetivo e o `fim`
  // (o Sair ja grava fim = agora); com `fim` no futuro (o espelho do ML fecha antes do prazo) vale o ultimo `devolvidoEm`.
  // Nunca o `atualizadoEm`: a conferencia diaria o renova em toda ENCERRADA recente.
  const fimDaJanela = new Date(`${domingo}T${HORA_DO_RELATORIO + 3}:00:00.000Z`);
  const inicioDaJanela = new Date(fimDaJanela.getTime() - SETE_DIAS_MS);
  const encerradas = await prisma.promocao.findMany({
    where: { situacao: "ENCERRADA", fim: { gte: inicioDaJanela } },
    select: { fim: true, inicio: true, passos: true, produto: { select: { id: true, sku: true, tituloBase: true, ultimaVendaEm: true } } },
  });
  const comFimEfetivo = encerradas
    .map((promocao) => {
      const devolvidos = Object.values(promocao.passos ?? {}).map((passo) => Date.parse(passo?.devolvidoEm)).filter(Number.isFinite);
      const efetivo = promocao.fim.getTime() <= agora ? promocao.fim.getTime() : devolvidos.length > 0 ? Math.max(...devolvidos) : null;
      return { ...promocao, efetivo };
    })
    .filter((promocao) => promocao.efetivo !== null && promocao.efetivo > inicioDaJanela.getTime() && promocao.efetivo <= fimDaJanela.getTime())
    .sort((x, y) => y.efetivo - x.efetivo);
  const semVenda = [];
  const vistos = new Set();
  for (const { inicio, produto } of comFimEfetivo) {
    if (vistos.has(produto.id)) continue;
    vistos.add(produto.id);
    if (!produto.ultimaVendaEm || produto.ultimaVendaEm < inicio) semVenda.push({ sku: produto.sku, nome: produto.tituloBase });
  }
  const dados = {
    dia: diaEMes(domingo),
    total: lista.resumo.parados,
    dinheiro: lista.resumo.dinheiroParado,
    novos,
    principais: lista.linhas.map((linha) => ({ sku: linha.sku, nome: linha.nome, dias: linha.diasParado, valor: linha.dinheiroParado, convite: linha.ml.convites.length > 0 })),
    semVenda: semVenda.slice(0, MAXIMO_SEM_VENDA),
    semVendaTotal: semVenda.length,
  };
  const { texto, caminho } = mensagemDoAviso("produtosParados", dados);
  return { dados, texto, botao: caminho };
}

/** Uma vez por domingo: a chave leva a data do domingo, entao a segunda (worker parado no domingo) usa a mesma e nao repete. */
async function relatoriosDeParadosDevidos({ agora }) {
  const domingo = domingoDoRelatorio(agora);
  if (!domingo) return [];
  const jaMandadoNoDomingo = (await prisma.avisoTelegram.count({ where: { chave: { startsWith: `produtos-parados:${domingo}:` } } })) > 0;
  if (!deveMandarParados({ agora, jaMandadoNoDomingo })) return [];
  const { dados } = await relatorioDeParados({ agora });
  return [{ chave: `produtos-parados:${domingo}`, dados }];
}

async function contasAReceberDevidas({ agora }) {
  const aviso = await avisoDasContasAReceber({ agora });
  return aviso ? [{ chave: aviso.chave, dados: aviso.dados }] : [];
}

async function contasAPagarDevidas({ agora }) {
  const aviso = await avisoDasContasAPagar({ agora });
  return aviso ? [{ chave: aviso.chave, dados: aviso }] : [];
}

const HORA_DAS_NOTAS = 8;

/** As notas do ultimo dia, as 8h: a leitura e as 4h, e ninguem quer o aviso de madrugada. Um por dia, so quando ha nota. */
async function notasDeCompraDoDia({ agora }) {
  if (horaEmSaoPaulo(agora) < HORA_DAS_NOTAS) return [];
  const dia = hojeEmSaoPaulo(new Date(agora));
  const dados = await notasDesde(new Date(Date.parse(`${dia}T${HORA_DAS_NOTAS + 3}:00:00.000Z`) - UM_DIA_MS));
  return dados ? [{ chave: `notas-compra:${dia}`, dados }] : [];
}

const CALCULO = {
  notasDeCompra: notasDeCompraDoDia,
  contasAReceber: contasAReceberDevidas,
  contasAPagar: contasAPagarDevidas,
  produtosParados: relatoriosDeParadosDevidos,
  novaVenda: novasVendas,
  clienteBloqueado: vendasDeClienteBloqueado,
  reclamacaoML: reclamacoesAbertas,
  notaDevolucao: devolucoesSemNota,
  emailDaNota: emailsDaNotaQueFalharam,
  saldoFrete: saldoDoFreteBaixo,
  aguardandoPecas: pedidosAguardandoPecas,
  catalogoML: () => catalogosDoML(),
  saudeDoRise: saudeEmVermelho,
  resumoDoDia: resumosDevidos,
  produtoZerou: () => produtosZerados(),
  orcamento: orcamentosNoLimite,
  varreduraPeloPc: pedidosDoPcEsperando,
  varreduraFalhou: varredurasQueFalharam,
  // A pergunta do ML tem botoes proprios: quem a manda e `avisarPerguntasNovas` (atendimentoML/telegram.js). Aqui o tipo
  // so existe para o interruptor da aba Canais.
  perguntaML: () => [],
  mensagemML: () => [],
  insumoMinimo: () => insumosAbaixoDoMinimo(),
  promocaoFalhou: promocoesQueFalharam,
  ferias: avisosDasFerias,
};

// Os tipos que nao vao a todos os destinatarios.
const QUEM_PODE = {
  contasAReceber: (destino) => destino.financeiro,
  contasAPagar: (destino) => destino.financeiro && destino.pagar,
  notasDeCompra: (destino) => destino.compras,
};

/** Os avisos devidos de um tipo, ainda SEM o destinatario (a chave final e `<chave>:<chatId>`). */
export function avisosDevidos(tipo, contexto) {
  return CALCULO[tipo](contexto);
}

/** O caminho do botao "Abrir no Rise", tirado da chave (o texto gravado nao guarda o link). */
export function caminhoDoAviso(chave, texto = "") {
  const [fato, id] = chave.split(":");
  // A chave e uma por dia: se ha atrasada, quem diz e a 1a linha do proprio aviso (os nomes vem depois dela).
  if (fato === "contas-receber") return `/financeiro/receber?situacao=${texto.split("\n")[0].includes("atrasada") ? "atrasadas" : "hoje"}`;
  if (fato === "contas-pagar") return "/financeiro/pagar";
  if (fato === "notas-compra") return "/compras/notas";
  if (fato === "nova-venda" || fato === "aguardando-pecas" || fato === "reclamacao-ml" || fato === "nota-devolucao" || fato === "email-nota" || fato === "cliente-bloqueado") return `/pedidos/${id}`;
  if (fato === "produto-zerou") return `/produtos/${id}`;
  if (fato === "orcamento") return "/rise-ai/configuracoes";
  if (fato === "pc-esperando" || fato === "varredura-falhou") return "/mercados/fontes";
  if (fato === "resumo") return "/rise-ai/revisao";
  if (fato === "saude") return "/configuracoes/saude";
  if (fato === "saldo-frete") return "/envios/saldo";
  if (fato === "insumo-minimo") return "/compras/estoque-minimo";
  if (fato === "promocao-falhou" || fato === "promocao-desfeita" || fato === "produtos-parados") return "/canais-de-venda/promocoes";
  if (fato === "ferias-venda") return `/pedidos/${id}`;
  if (fato.startsWith("ferias-")) return "/canais-de-venda/ferias";
  if (fato === "catalogo-ml") return `/canais-de-venda/mercado-livre/${id}`;
  return null;
}

const esperar = (ms) => (ms > 0 ? new Promise((resolver) => setTimeout(resolver, ms)) : Promise.resolve());

/**
 * Uma volta da rotina. `cliente` (o teste passa o Telegram falso), `filtrarDestinatarios` (o teste fica so com os dele),
 * `pausaMs` e `lerFoto` (a foto do produto sem o disco) sao para o teste; na vida real o cliente nasce do token cadastrado.
 *
 * @returns {Promise<{ ok: boolean, mandados: number, falhas: number, motivo?: string }>}
 */
export async function rodarAvisosDoTelegram({ agora = Date.now(), env = process.env, cliente = null, filtrarDestinatarios = (lista) => lista, pausaMs = PAUSA_ENTRE_MENSAGENS_MS, lerFoto = undefined } = {}) {
  try {
    const config = await lerConfiguracao();
    if (!config.telegram?.ligado) return { ok: true, mandados: 0, falhas: 0, motivo: "desligado" };
    const segredo = await lerSegredo(SERVICO_TELEGRAM);
    if (!segredo?.token) return { ok: true, mandados: 0, falhas: 0, motivo: "sem-token" };
    const quem = filtrarDestinatarios(await destinatarios({ env }));
    if (quem.length === 0) return { ok: true, mandados: 0, falhas: 0, motivo: "sem-destinatario" };
    const bot = cliente ?? criarClienteTelegram({ token: segredo.token });

    for (const tipo of TIPOS_DE_AVISO) {
      if (!config.telegram.avisos?.[tipo]) continue;
      // Os avisos das contas exigem tambem o dado Financeiro; o das contas a pagar, ainda a tela dele.
      const corte = QUEM_PODE[tipo];
      const paraQuem = corte ? quem.filter(corte) : quem;
      const devidos = await avisosDevidos(tipo, { agora, config });
      if (devidos.length === 0) continue;
      // Produto zerado vai DENTRO do resumo das 20h, e nao numa mensagem por produto (pedido do dono em 22/11/2026): a
      // linha nasce ja tratada, como as da linha de base, com a hora desta volta, que e o que diz em que resumo ela
      // entra (`zeradosDaJanela`). Com o resumo desmarcado na aba Canais nao haveria onde mostrar: ai sai na hora.
      const noResumo = tipo === "produtoZerou" && Boolean(config.telegram.avisos?.resumoDoDia);
      const tratada = noResumo ? { criadoEm: new Date(agora), enviadoEm: new Date(agora) } : {};
      await prisma.avisoTelegram.createMany({
        data: devidos.flatMap(({ chave, dados }) => {
          const { texto } = mensagemDoAviso(tipo, dados);
          return paraQuem.map(({ chatId }) => ({ chave: `${chave}:${chatId}`, tipo, chatId, texto, ...tratada }));
        }),
        skipDuplicates: true,
      });
    }

    // Manda o que ainda nao saiu, so a quem recebe hoje (quem foi desvinculado nao recebe o atrasado).
    const pendentes = await prisma.avisoTelegram.findMany({
      where: { enviadoEm: null, tentativas: { lt: TENTATIVAS }, chatId: { in: quem.map((destino) => destino.chatId) } },
      orderBy: { criadoEm: "asc" },
      take: MAXIMO_POR_VOLTA,
    });
    let mandados = 0;
    let falhas = 0;
    for (const [indice, aviso] of pendentes.entries()) {
      if (indice > 0) await esperar(pausaMs);
      const opcoes = { caminho: caminhoDoAviso(aviso.chave, aviso.texto), limiteDeLinhas: limiteDeLinhasDoTipo(aviso.tipo), rotulo: ROTULO_DO_BOTAO[aviso.tipo] };
      let resposta = null;
      if (aviso.tipo === "novaVenda") {
        const fotos = await fotosDaVenda(aviso.chave.split(":")[1], { lerFoto }).catch(() => []);
        if (fotos.length > 0) resposta = await bot.enviarFotos(aviso.chatId, fotos, aviso.texto, opcoes);
      }
      // Sem foto, ou com a foto recusada (arquivo que o Telegram nao aceita): o texto sai do mesmo jeito. Chat que
      // bloqueou o bot nao ganha a segunda tentativa.
      if (!resposta?.ok && !resposta?.bloqueado) resposta = await bot.enviarMensagem(aviso.chatId, aviso.texto, opcoes);
      if (resposta.ok) {
        mandados++;
        await prisma.avisoTelegram.update({ where: { id: aviso.id }, data: { enviadoEm: new Date(), tentativas: { increment: 1 }, erro: null } });
      } else {
        falhas++;
        // Chat que bloqueou o bot nao recebe mais nada daquele aviso: nao adianta insistir.
        await prisma.avisoTelegram.update({
          where: { id: aviso.id },
          data: resposta.bloqueado ? { tentativas: TENTATIVAS, erro: resposta.erro } : { tentativas: { increment: 1 }, erro: resposta.erro },
        });
      }
    }
    return { ok: true, mandados, falhas };
  } catch (erro) {
    console.error("[telegram] falha na rotina de avisos:", erro?.message ?? erro);
    return { ok: false, mandados: 0, falhas: 0, motivo: "erro" };
  }
}
