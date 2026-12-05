import { z } from "zod";

import { clienteLI } from "@/lib/canaisDeVenda/li/cliente";
import { prisma } from "@/lib/db";
import { ErroDeFerramenta } from "@/lib/riseAi/ferramentas/erro";

import { CONFIRMO, ESCRITA_FORA, LEITURA, exigir, previa } from "./doisPassos.js";

/**
 * Cupom, faixa e lista de espera da Loja Integrada pelo MCP (pedido do dono em 05/12/2026, Opcao 1: "cupom, faixa por
 * Codigo HTML e lista de espera"). Ficaram fora da Central de promocoes (spec 2026-12-04, "Fora desta entrega").
 *
 * - CUPOM: `/v1/cupom` (criar, listar, alterar). A LI nao apaga cupom pela API: "excluir" e desativar (`ativo: false`).
 * - FAIXA: a API NAO tem os banners do painel; o que ela tem e o "Codigo HTML" (`/v1/codigo_html`), um trecho que a loja
 *   poe antes do `</head>` ou do `</body>` de uma pagina. A faixa e um JavaScript que cria uma barra no TOPO da pagina.
 *   So mexemos nos codigos que o Rise criou (descricao "Rise · Faixa · <nome>"); os outros (Google, tema, o chat) nunca.
 *   Tambem nao ha DELETE: remover troca o conteudo por um comentario (o codigo fica vazio no painel).
 * - LISTA DE ESPERA: `/v3/marketing/awaiting/list` (o "avise-me"), com o estoque do Rise ao lado.
 *
 * Tudo o que grava tem os DOIS PASSOS de `doisPassos.js` e passa pela trava da LI (`LI_ESCRITA`), que o cliente HTTP
 * confere antes de todo verbo que nao e GET. Acesso: a Central de promocoes (ver para ler, editar para gravar) e, na
 * lista de espera, a tela da Loja Integrada. O cliente da LI vem do contexto quando o teste injeta o falso.
 */

const FUSO_SP = "-03:00"; // o Brasil esta sem horario de verao desde 2019
const PREFIXO_FAIXA = "Rise · Faixa · ";
const MARCA_DA_FAIXA = "// rise-faixa ";

const liDo = (contexto) => contexto?.li ?? clienteLI();

/** Toda falha da LI (trava, rede, HTTP) vira erro de ferramenta com o motivo: o generico "tente de novo" escondia a trava. */
async function chamarLI(acao, descricao) {
  let resposta;
  try {
    resposta = await acao();
  } catch (erro) {
    throw new ErroDeFerramenta(`Loja Integrada: não foi possível concluir ${descricao}. ${erro?.message ?? ""}`.trim());
  }
  if (resposta?.ok) return resposta.dados;
  const status = resposta?.status;
  if (status === 401 || status === 403) throw new ErroDeFerramenta("A Loja Integrada recusou o acesso: confira o Personal Token em Integrações.");
  if (status === 429) throw new ErroDeFerramenta("A Loja Integrada recusou por limite de chamadas (100 por minuto). Tente de novo em instantes.");
  const dados = resposta?.dados;
  const detalhe = dados?.error_message ?? dados?.detail ?? dados?.message ?? (dados?.error ? JSON.stringify(dados.error) : null);
  throw new ErroDeFerramenta(`A Loja Integrada recusou ${descricao} (HTTP ${status ?? "?"}${detalhe ? `: ${String(detalhe).slice(0, 300)}` : ""}).`);
}

/** Todas as paginas de uma listagem do /v1 (`meta.next`, no maximo 100 por pagina). */
async function listarTudo(li, caminho, descricao, { maxPaginas = 20 } = {}) {
  const itens = [];
  for (let pagina = 0; pagina < maxPaginas; pagina += 1) {
    const dados = await chamarLI(() => li.get(caminho, { limit: 100, offset: pagina * 100 }), descricao);
    const lote = dados?.objects ?? [];
    itens.push(...lote);
    if (!dados?.meta?.next || !lote.length) break;
  }
  return itens;
}

const idDoRecurso = (item) => item?.id ?? (Number(String(item?.resource_uri ?? "").match(/(\d+)\/?$/)?.[1]) || null);

// ---------- datas ----------

/** "2026-12-26" ou "26/12/2026" -> "2026-12-26"; recusa data que nao existe. */
export function dataIso(texto) {
  const limpo = String(texto ?? "").trim();
  const iso = limpo.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const br = limpo.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  const [ano, mes, dia] = iso ? [iso[1], iso[2], iso[3]] : br ? [br[3], br[2], br[1]] : [];
  if (!ano) throw new ErroDeFerramenta(`Data inválida: ${limpo}. Use DD/MM/AAAA.`);
  const data = new Date(`${ano}-${mes}-${dia}T12:00:00Z`);
  if (Number.isNaN(data.getTime()) || data.toISOString().slice(0, 10) !== `${ano}-${mes}-${dia}`) throw new ErroDeFerramenta(`Data inválida: ${limpo}.`);
  return `${ano}-${mes}-${dia}`;
}

const hojeEmSP = (agora = Date.now()) => new Date(agora - 3 * 3600_000).toISOString().slice(0, 10);
const dataBr = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : null);

// ---------- cupom ----------

// Os cupons feitos no painel da loja usam 999999 como "sem limite" de usos e nenhum limite por cliente (medido em 05/12/2026).
const SEM_LIMITE = 999999;

/** "21/02/2026" quando vale o dia todo (o painel grava 23:59:59); com outra hora, a hora junto, para ninguem achar que vale o dia. */
function textoDaValidade(validade) {
  if (!validade) return "sem validade";
  const texto = String(validade);
  const hora = texto.slice(11, 16);
  return hora && hora !== "23:59" ? `${dataBr(texto.slice(0, 10))} até ${hora}` : dataBr(texto.slice(0, 10));
}

const dinheiro = (valor) => (valor === null || valor === undefined || valor === "" ? null : Number(valor).toFixed(2));
const reais = (valor) => `R$${Number(valor).toFixed(2).replace(".", ",")}`;

/** O cupom como a LI devolve, no formato que a pessoa le. */
export function cupomParaMostrar(cupom) {
  const tipo = cupom.tipo;
  const valor = Number(cupom.valor ?? 0);
  return {
    codigo: cupom.codigo,
    descricao: cupom.descricao ?? null,
    desconto: tipo === "frete_gratis" ? "frete grátis" : tipo === "porcentagem" ? `${valor}%` : reais(valor),
    valorMinimo: cupom.valor_minimo ? reais(cupom.valor_minimo) : null,
    validade: textoDaValidade(cupom.validade),
    ativo: Boolean(cupom.ativo),
    usos: !cupom.quantidade || cupom.quantidade >= SEM_LIMITE ? `${cupom.quantidade_usada ?? 0} (sem limite)` : `${cupom.quantidade_usada ?? 0} de ${cupom.quantidade}`,
    porCliente: cupom.quantidade_por_cliente ?? "sem limite",
    cumulativo: Boolean(cupom.cumulativo),
    produtos: cupom.condicao_produto === "todos_produtos" ? "todos" : `${(cupom.produtos ?? []).length + (cupom.categorias ?? []).length} selecionado(s)`,
    clientes: cupom.condicao_cliente === "todos_clientes" ? "todos" : "selecionados",
  };
}

const codigoDoCupom = (texto) => String(texto ?? "").trim().toUpperCase();

async function acharCupom(li, codigo) {
  const procurado = codigoDoCupom(codigo);
  const todos = await listarTudo(li, "/cupom", "a leitura dos cupons");
  return todos.find((cupom) => codigoDoCupom(cupom.codigo) === procurado) ?? null;
}

/** SKUs do Rise -> ids dos produtos na LI (o `idExterno` do anuncio LOJA_INTEGRADA). Recusa o que nao esta na loja. */
async function idsNaLoja(skus) {
  const pedidos = [...new Set(skus.map((sku) => String(sku).trim()).filter(Boolean))];
  const anuncios = await prisma.anuncio.findMany({
    where: { canal: "LOJA_INTEGRADA", produto: { sku: { in: pedidos, mode: "insensitive" } } },
    select: { idExterno: true, produto: { select: { sku: true } } },
  });
  const porSku = new Map(anuncios.filter((a) => /^\d+$/.test(String(a.idExterno ?? ""))).map((a) => [a.produto.sku.toUpperCase(), a.idExterno]));
  const fora = pedidos.filter((sku) => !porSku.has(sku.toUpperCase()));
  if (fora.length) throw new ErroDeFerramenta(`Sem anúncio na Loja Integrada: ${fora.join(", ")}. O cupom só vale para produto que está na loja.`);
  return pedidos.map((sku) => porSku.get(sku.toUpperCase()));
}

export async function listarCuponsLI({ apenasAtivos }, contexto) {
  exigir(contexto?.pode, "tela.canaisDeVenda.promocoes", "ver", "ver os cupons da Loja Integrada (precisa da Central de promoções)");
  const todos = await listarTudo(liDo(contexto), "/cupom", "a leitura dos cupons");
  const hoje = hojeEmSP(contexto?.mcp?.agora);
  const lista = todos
    .filter((cupom) => !apenasAtivos || cupom.ativo)
    .map((cupom) => ({ ...cupomParaMostrar(cupom), vencido: Boolean(cupom.validade && String(cupom.validade).slice(0, 10) < hoje) }))
    .sort((a, b) => Number(b.ativo) - Number(a.ativo) || a.codigo.localeCompare(b.codigo));
  return { total: lista.length, cupons: lista };
}

export async function criarCupomLI(argumentos, contexto) {
  exigir(contexto?.pode, "tela.canaisDeVenda.promocoes", "editar", "criar cupom na Loja Integrada (precisa editar a Central de promoções)");
  const { codigo, descricao, tipo, valor, valorMinimo, validade, quantidade, quantidadePorCliente, cumulativo, skus, confirmo } = argumentos;
  const li = liDo(contexto);
  const codigoFinal = codigoDoCupom(codigo);
  if (!/^[A-Z0-9_-]{3,30}$/.test(codigoFinal)) throw new ErroDeFerramenta(`Código de cupom inválido: ${codigo}. Use de 3 a 30 letras, números, "-" ou "_".`);
  if (tipo !== "frete_gratis" && !(Number(valor) > 0)) throw new ErroDeFerramenta("Informe o valor do desconto (maior que zero).");
  if (tipo === "porcentagem" && Number(valor) > 100) throw new ErroDeFerramenta("Desconto em porcentagem acima de 100%.");
  const validadeIso = validade ? dataIso(validade) : null;
  if (validadeIso && validadeIso < hojeEmSP(contexto?.mcp?.agora)) throw new ErroDeFerramenta(`A validade ${dataBr(validadeIso)} já passou.`);

  const achado = await acharCupom(li, codigoFinal);
  if (achado) throw new ErroDeFerramenta(`Já existe o cupom ${achado.codigo} na Loja Integrada (${achado.ativo ? "ativo" : "desativado"}). Use alterarCupomLI.`);
  const produtos = skus?.length ? await idsNaLoja(skus) : [];

  const corpo = {
    codigo: codigoFinal,
    descricao: descricao?.trim() || `Criado pelo Rise (MCP) por ${contexto?.usuario ?? "?"}`,
    tipo,
    valor: tipo === "frete_gratis" ? "0.00" : dinheiro(valor),
    valor_minimo: dinheiro(valorMinimo),
    validade: validadeIso,
    quantidade: quantidade ?? SEM_LIMITE,
    quantidade_por_cliente: quantidadePorCliente ?? null,
    quantidade_usada: 0,
    cumulativo: Boolean(cumulativo),
    aplicar_no_total: false,
    ativo: true,
    condicao_cliente: "todos_clientes",
    condicao_produto: produtos.length ? "produtos_selecionados" : "todos_produtos",
    ...(produtos.length ? { produtos } : {}),
  };
  const mostrar = { ...cupomParaMostrar(corpo), produtos: produtos.length ? skus.join(", ") : "todos" };
  if (!confirmo) {
    return previa({
      vaiCriar: mostrar,
      avisos: [
        ...(produtos.length ? [] : ["Vale para TODOS os produtos da loja, inclusive os de lucro baixo."]),
        ...(validadeIso ? [] : ["Sem validade: fica valendo até ser desativado."]),
      ],
    });
  }

  const criado = await chamarLI(() => li.post("/cupom", corpo), "a criação do cupom");
  // A documentacao da LI e ambigua no formato da validade (ISO no exemplo, DD/MM no texto) e o painel grava 23:59:59;
  // a data so pela API ainda nao foi medida: confere o dia e a hora que ficaram gravados.
  const gravada = criado?.validade ? String(criado.validade) : null;
  const avisos = [];
  if (validadeIso && gravada?.slice(0, 10) !== validadeIso) avisos.push(`A Loja Integrada gravou a validade ${textoDaValidade(gravada)} em vez de ${dataBr(validadeIso)}: confira no painel.`);
  else if (validadeIso && gravada && gravada.slice(11, 16) !== "23:59") avisos.push(`A validade ficou ${textoDaValidade(gravada)}: no último dia o cupom pode não valer. Ajuste a hora no painel ou ponha um dia a mais.`);
  return { gravado: true, cupomId: idDoRecurso(criado), cupom: cupomParaMostrar(criado ?? corpo), ...(avisos.length ? { avisos } : {}) };
}

// O que o PUT do cupom aceita: o PUT substitui o cupom, entao vai TUDO o que ja esta gravado, com a mudanca por cima.
const CHAVES_DO_CUPOM = ["limite_desconto", "aplicar_no_total", "ativo", "codigo", "condicao_cliente", "condicao_produto", "cumulativo", "descricao", "id_externo", "quantidade", "quantidade_por_cliente", "tipo", "valor", "valor_minimo"];

export function corpoDoCupomParaPut(atual, mudancas) {
  const corpo = Object.fromEntries(CHAVES_DO_CUPOM.filter((chave) => chave in atual).map((chave) => [chave, atual[chave]]));
  corpo.validade = atual.validade ? String(atual.validade).slice(0, 10) : null;
  for (const lista of ["produtos", "categorias", "clientes", "grupos"]) if ((atual[lista] ?? []).length) corpo[lista] = atual[lista].map(String);
  return { ...corpo, ...mudancas };
}

export async function alterarCupomLI(argumentos, contexto) {
  exigir(contexto?.pode, "tela.canaisDeVenda.promocoes", "editar", "alterar cupom na Loja Integrada (precisa editar a Central de promoções)");
  const { codigo, ativo, validade, valor, valorMinimo, quantidade, descricao, confirmo } = argumentos;
  const li = liDo(contexto);
  const achado = await acharCupom(li, codigo);
  if (!achado) throw new ErroDeFerramenta(`Cupom ${codigoDoCupom(codigo)} não encontrado na Loja Integrada. Veja a lista com listarCuponsLI.`);
  const id = idDoRecurso(achado);
  const atual = await chamarLI(() => li.get(`/cupom/${id}`), "a leitura do cupom");

  const mudancas = {};
  if (ativo !== undefined && Boolean(ativo) !== Boolean(atual.ativo)) mudancas.ativo = Boolean(ativo);
  if (validade !== undefined) {
    const nova = validade === "" ? null : dataIso(validade);
    if (nova !== (atual.validade ? String(atual.validade).slice(0, 10) : null)) mudancas.validade = nova;
  }
  if (valor !== undefined) {
    if (atual.tipo === "frete_gratis") throw new ErroDeFerramenta("Cupom de frete grátis não tem valor.");
    if (!(Number(valor) > 0) || (atual.tipo === "porcentagem" && Number(valor) > 100)) throw new ErroDeFerramenta(`Valor inválido: ${valor}.`);
    if (dinheiro(valor) !== dinheiro(atual.valor)) mudancas.valor = dinheiro(valor);
  }
  if (valorMinimo !== undefined && dinheiro(valorMinimo || null) !== dinheiro(atual.valor_minimo ?? null)) mudancas.valor_minimo = dinheiro(valorMinimo || null);
  if (quantidade !== undefined && quantidade !== atual.quantidade) {
    if (quantidade < (atual.quantidade_usada ?? 0)) throw new ErroDeFerramenta(`O cupom já foi usado ${atual.quantidade_usada} vezes: a quantidade não pode ser menor que isso.`);
    mudancas.quantidade = quantidade;
  }
  if (descricao !== undefined && descricao.trim() !== (atual.descricao ?? "")) mudancas.descricao = descricao.trim();
  if (!Object.keys(mudancas).length) throw new ErroDeFerramenta("Nada a mudar: o cupom já está assim.");

  const depois = { ...atual, ...mudancas };
  if (!confirmo) return previa({ cupom: atual.codigo, antes: cupomParaMostrar(atual), depois: cupomParaMostrar(depois) });

  const gravado = await chamarLI(() => li.put(`/cupom/${id}`, corpoDoCupomParaPut(atual, mudancas)), "a alteração do cupom");
  return { gravado: true, cupom: cupomParaMostrar(gravado ?? depois) };
}

// ---------- faixa ----------

export const PAGINAS_DA_FAIXA = {
  todas: "loja/todas_exceto_checkout",
  inicial: "loja/index",
  produto: "loja/produto_detalhar",
  categoria: "loja/categoria_listar",
  carrinho: "loja/carrinho_index",
};
const PAGINA_POR_VALOR = Object.fromEntries(Object.entries(PAGINAS_DA_FAIXA).map(([nome, valor]) => [valor, nome]));

const COR = /^#[0-9a-fA-F]{6}$/;
function urlSegura(texto, campo) {
  if (!texto) return null;
  let url;
  try {
    url = new URL(String(texto).trim());
  } catch {
    throw new ErroDeFerramenta(`${campo} inválido: ${texto}.`);
  }
  if (url.protocol !== "https:") throw new ErroDeFerramenta(`${campo} precisa começar com https://.`);
  return url.toString();
}

const idDaFaixa = (nome) =>
  "rise-faixa-" +
  String(nome)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

// JSON dentro de <script>: o "<" escapado impede um "</script>" no texto de fechar o bloco antes da hora. (U+2028 e U+2029 ja
// sao validos em string de JavaScript desde o ES2019.)
const jsonNoScript = (valor) => JSON.stringify(valor).replace(/</g, "\\u003c");

/**
 * O JavaScript da faixa. A LI poe o codigo do tipo "javascript" dentro de um <script> antes do </body>; ele cria a barra e
 * a coloca como o PRIMEIRO elemento da pagina. O texto entra por `textContent` (nunca HTML), o link e a imagem so https.
 * Com `ate`, a propria pagina deixa de mostrar a faixa depois das 23:59 desse dia (horario de Brasilia), mesmo que
 * ninguem a remova. A 1a linha guarda os dados para a listagem ler de volta.
 */
export function scriptDaFaixa({ nome, texto, imagemUrl, link, corFundo, corTexto, ate }) {
  const dados = { nome, texto: texto ?? null, imagemUrl: imagemUrl ?? null, link: link ?? null, corFundo, corTexto, ate: ate ?? null };
  const fim = ate ? new Date(`${ate}T23:59:59${FUSO_SP}`).getTime() : null;
  return [
    MARCA_DA_FAIXA + jsonNoScript(dados),
    "(function () {",
    `  var d = ${jsonNoScript({ id: idDaFaixa(nome), ...dados, fim })};`,
    "  if (d.fim && Date.now() > d.fim) return;",
    "  if (!document.body || document.getElementById(d.id)) return;",
    "  var faixa = document.createElement('div');",
    "  faixa.id = d.id;",
    "  faixa.style.cssText = 'width:100%;box-sizing:border-box;text-align:center;font-size:15px;line-height:1.35;font-weight:600;position:relative;z-index:50;';",
    "  faixa.style.background = d.corFundo;",
    "  faixa.style.color = d.corTexto;",
    "  var alvo = faixa;",
    "  if (d.link) { var a = document.createElement('a'); a.href = d.link; a.style.color = 'inherit'; a.style.textDecoration = 'none'; a.style.display = 'block'; faixa.appendChild(a); alvo = a; }",
    "  if (d.imagemUrl) { var img = document.createElement('img'); img.src = d.imagemUrl; img.alt = d.texto || ''; img.style.cssText = 'display:block;width:100%;height:auto;margin:0 auto;'; alvo.appendChild(img); }",
    "  else { alvo.style.padding = '9px 12px'; alvo.textContent = d.texto; }",
    "  document.body.insertBefore(faixa, document.body.firstChild);",
    "})();",
  ].join("\n");
}

/** Os dados gravados na 1a linha do codigo; null se nao for faixa do Rise ou se foi removida. */
export function lerDadosDaFaixa(conteudo) {
  const primeira = String(conteudo ?? "").split("\n")[0];
  if (!primeira.startsWith(MARCA_DA_FAIXA)) return null;
  try {
    return JSON.parse(primeira.slice(MARCA_DA_FAIXA.length));
  } catch {
    return null;
  }
}

const ehDoRise = (codigo) => String(codigo?.descricao ?? "").startsWith(PREFIXO_FAIXA);
const nomeDaFaixa = (codigo) => String(codigo.descricao).slice(PREFIXO_FAIXA.length);

function faixaParaMostrar(codigo, agora) {
  const dados = lerDadosDaFaixa(codigo.conteudo);
  const venceu = Boolean(dados?.ate && dados.ate < hojeEmSP(agora));
  return {
    nome: nomeDaFaixa(codigo),
    situacao: !dados ? "removida" : venceu ? "vencida (não aparece mais)" : "no ar",
    pagina: PAGINA_POR_VALOR[codigo.pagina_publicacao] ?? codigo.pagina_publicacao,
    ...(dados ? { texto: dados.texto, imagemUrl: dados.imagemUrl, link: dados.link, ate: dataBr(dados.ate) ?? "sem data" } : {}),
    alteradaEm: codigo.data_modificacao ?? null,
  };
}

export async function listarFaixasLI(_argumentos, contexto) {
  exigir(contexto?.pode, "tela.canaisDeVenda.promocoes", "ver", "ver as faixas da Loja Integrada (precisa da Central de promoções)");
  const todos = await listarTudo(liDo(contexto), "/codigo_html", "a leitura dos códigos HTML");
  const doRise = todos.filter(ehDoRise);
  return {
    faixas: doRise.map((codigo) => faixaParaMostrar(codigo, contexto?.mcp?.agora)),
    outrosCodigosNaLoja: todos.length - doRise.length,
    observacao: "Os outros códigos HTML da loja (tema, Google, chat) não são do Rise e não são mexidos por aqui.",
  };
}

async function acharFaixa(li, nome) {
  const todos = await listarTudo(li, "/codigo_html", "a leitura dos códigos HTML");
  const procurado = `${PREFIXO_FAIXA}${nome}`.toLowerCase();
  return todos.find((codigo) => String(codigo.descricao ?? "").toLowerCase() === procurado) ?? null;
}

export async function publicarFaixaLI(argumentos, contexto) {
  exigir(contexto?.pode, "tela.canaisDeVenda.promocoes", "editar", "publicar faixa na Loja Integrada (precisa editar a Central de promoções)");
  const nomePedido = String(argumentos.nome ?? "").trim();
  const texto = argumentos.texto?.trim() || null;
  const imagemUrl = urlSegura(argumentos.imagemUrl, "Endereço da imagem");
  const link = urlSegura(argumentos.link, "Link");
  if (!texto && !imagemUrl) throw new ErroDeFerramenta("Informe o texto da faixa ou o endereço da imagem.");
  const corFundo = argumentos.corFundo ?? "#111827";
  const corTexto = argumentos.corTexto ?? "#ffffff";
  if (!COR.test(corFundo) || !COR.test(corTexto)) throw new ErroDeFerramenta("Cor inválida: use o formato #RRGGBB.");
  const ate = argumentos.ate ? dataIso(argumentos.ate) : null;
  if (ate && ate < hojeEmSP(contexto?.mcp?.agora)) throw new ErroDeFerramenta(`A data final ${dataBr(ate)} já passou.`);
  const pagina = argumentos.pagina ?? "todas";

  const li = liDo(contexto);
  const existente = await acharFaixa(li, nomePedido);
  // Substituir mantem o nome que ja esta na loja ("recesso" acha e troca a "Recesso", sem renomear).
  const nome = existente ? nomeDaFaixa(existente) : nomePedido;
  const corpo = {
    conteudo: scriptDaFaixa({ nome, texto, imagemUrl, link, corFundo, corTexto, ate }),
    tipo: "javascript",
    descricao: `${PREFIXO_FAIXA}${nome}`,
    pagina_publicacao: PAGINAS_DA_FAIXA[pagina],
    local_publicacao: "rodape",
  };
  const mostrar = { nome, texto, imagemUrl, link, pagina, corFundo, corTexto, ate: dataBr(ate) ?? "sem data (fica até remover)", posicao: "topo da página, acima do cabeçalho da loja" };
  if (!argumentos.confirmo) {
    return previa({
      vai: existente ? "SUBSTITUIR a faixa de mesmo nome" : "criar a faixa",
      faixa: mostrar,
      ...(existente ? { antes: faixaParaMostrar(existente, contexto?.mcp?.agora) } : {}),
      avisos: ["A faixa entra pelo Código HTML da loja, não pelos banners do painel: confira a aparência na loja depois de publicar."],
    });
  }

  const gravado = existente
    ? await chamarLI(() => li.put(`/codigo_html/${idDoRecurso(existente)}`, corpo), "a troca da faixa")
    : await chamarLI(() => li.post("/codigo_html", corpo), "a criação da faixa");
  return { gravado: true, acao: existente ? "substituída" : "criada", codigoHtmlId: idDoRecurso(gravado) ?? idDoRecurso(existente), faixa: mostrar };
}

export async function removerFaixaLI({ nome, confirmo }, contexto) {
  exigir(contexto?.pode, "tela.canaisDeVenda.promocoes", "editar", "remover faixa da Loja Integrada (precisa editar a Central de promoções)");
  const li = liDo(contexto);
  const existente = await acharFaixa(li, String(nome).trim());
  if (!existente) throw new ErroDeFerramenta(`Faixa "${nome}" não encontrada. Veja as faixas com listarFaixasLI.`);
  if (!lerDadosDaFaixa(existente.conteudo)) throw new ErroDeFerramenta(`A faixa "${nomeDaFaixa(existente)}" já está removida.`);
  if (!confirmo) return previa({ vaiRemover: faixaParaMostrar(existente, contexto?.mcp?.agora), comoRemove: "O código fica vazio na loja (a API não apaga); a faixa some na hora." });

  const corpo = {
    conteudo: `// Faixa removida pelo Rise em ${dataBr(hojeEmSP(contexto?.mcp?.agora))} (${contexto?.usuario ?? "?"})`,
    tipo: "javascript",
    descricao: existente.descricao,
    pagina_publicacao: existente.pagina_publicacao,
    local_publicacao: existente.local_publicacao ?? "rodape",
  };
  await chamarLI(() => li.put(`/codigo_html/${idDoRecurso(existente)}`, corpo), "a remoção da faixa");
  return { gravado: true, removida: nomeDaFaixa(existente) };
}

// ---------- lista de espera ----------

const itemDeEspera = (item) => ({
  sku: item.sku ?? null,
  nome: item.produto_nome ?? item.produtoNome ?? null,
  inscricoes: item.inscricoes ?? 0,
  estoque: item.estoque ?? null,
  variacao: Boolean(item.is_variation ?? item.isVariation),
});

export async function listaDeEsperaLI({ termo, limite }, contexto) {
  exigir(contexto?.pode, "tela.canaisDeVenda.lojaIntegrada", "ver", "ver a lista de espera da Loja Integrada");
  const li = liDo(contexto);
  const teto = limite ?? 50;
  const itens = [];
  let total = 0;
  for (let pagina = 1; itens.length < teto && pagina <= 10; pagina += 1) {
    const dados = await chamarLI(
      () => li.get("/v3/marketing/awaiting/list", { page: pagina, pageSize: 50, order: 5, s: termo?.trim() || undefined }, { base: "raiz" }),
      "a leitura da lista de espera",
    );
    // Medido em 05/12/2026: a resposta real vem em `results`/`total_records` com os campos em snake_case; a documentacao
    // mostra `items`/`total` em camelCase. Lemos os dois.
    total = dados?.total_records ?? dados?.total ?? total;
    const lote = (dados?.results ?? dados?.items ?? []).map(itemDeEspera);
    itens.push(...lote);
    if (lote.length < 50) break;
  }
  const escolhidos = itens.slice(0, teto);
  const skus = [...new Set(escolhidos.map((item) => item.sku).filter(Boolean))];
  const doRise = skus.length
    ? await prisma.produto.findMany({ where: { sku: { in: skus, mode: "insensitive" } }, select: { sku: true, estoque: true, tituloBase: true } })
    : [];
  const porSku = new Map(doRise.map((produto) => [produto.sku.toUpperCase(), produto]));
  return {
    totalDeProdutosComEspera: total,
    produtos: escolhidos.map((item) => {
      const produto = porSku.get(String(item.sku ?? "").toUpperCase());
      return {
        sku: item.sku,
        nome: item.nome ?? produto?.tituloBase ?? null,
        clientesEsperando: item.inscricoes,
        estoqueNaLoja: item.estoque,
        estoqueNoRise: produto ? produto.estoque : "fora do Rise",
        ...(item.variacao ? { variacao: true } : {}),
      };
    }),
    observacao: "A lista mostra quantos clientes esperam cada produto, sem os e-mails.",
  };
}

// ---------- registro ----------

const TEXTO = (maximo) => z.string().trim().max(maximo);
const DATA = TEXTO(10).describe("DD/MM/AAAA");

export const FERRAMENTAS_DA_LOJA_INTEGRADA_MARKETING = [
  {
    nome: "listarCuponsLI",
    descricao: "Lista os cupons de desconto da Loja Integrada: código, desconto, valor mínimo, validade, usos e se está ativo.",
    esquema: z.object({ apenasAtivos: z.boolean().optional() }),
    anotacoes: LEITURA,
    executar: listarCuponsLI,
  },
  {
    nome: "criarCupomLI",
    descricao:
      "Cria um cupom de desconto na Loja Integrada (porcentagem, valor fixo em R$ ou frete grátis), para todos os produtos ou só para os códigos (SKU) informados, para todos os clientes. Dois passos: sem confirmo devolve a prévia; com confirmo: true cria. Recusa código que já existe (use alterarCupomLI).",
    esquema: z.object({
      codigo: TEXTO(30).min(3).describe("O código que o cliente digita, ex.: NATAL10 (vai em maiúsculas)"),
      tipo: z.enum(["porcentagem", "fixo", "frete_gratis"]),
      valor: z.number().positive().optional().describe("O desconto: 10 = 10% ou R$10 (não vale para frete_gratis)"),
      valorMinimo: z.number().positive().optional().describe("Valor mínimo do pedido em R$"),
      validade: DATA.optional().describe("Último dia de uso, DD/MM/AAAA; vazio = sem validade"),
      quantidade: z.number().int().positive().max(999999).optional().describe("Quantas vezes o cupom pode ser usado no total (padrão: sem limite)"),
      quantidadePorCliente: z.number().int().positive().max(1000).optional().describe("Usos por cliente (padrão: sem limite)"),
      cumulativo: z.boolean().optional().describe("Soma com outras promoções (padrão não)"),
      skus: z.array(TEXTO(60).min(1)).max(200).optional().describe("Só estes produtos do Rise (precisam estar na loja); vazio = todos"),
      descricao: TEXTO(200).optional(),
      confirmo: CONFIRMO,
    }),
    anotacoes: ESCRITA_FORA,
    executar: criarCupomLI,
  },
  {
    nome: "alterarCupomLI",
    descricao:
      "Altera um cupom da Loja Integrada pelo código: desativar ou reativar (ativo), validade, valor, valor mínimo, quantidade de usos ou descrição. A API não apaga cupom: para tirar, desative. Dois passos: sem confirmo devolve antes e depois; com confirmo: true grava.",
    esquema: z.object({
      codigo: TEXTO(30).min(1),
      ativo: z.boolean().optional(),
      validade: TEXTO(10).optional().describe("DD/MM/AAAA; texto vazio tira a validade"),
      valor: z.number().positive().optional(),
      valorMinimo: z.number().min(0).optional().describe("0 tira o mínimo"),
      quantidade: z.number().int().positive().max(999999).optional(),
      descricao: TEXTO(200).optional(),
      confirmo: CONFIRMO,
    }),
    anotacoes: ESCRITA_FORA,
    executar: alterarCupomLI,
  },
  {
    nome: "listarFaixasLI",
    descricao: "Lista as faixas de aviso que o Rise pôs na Loja Integrada (no ar, vencidas ou removidas), com texto, página e data final.",
    esquema: z.object({}),
    anotacoes: LEITURA,
    executar: listarFaixasLI,
  },
  {
    nome: "publicarFaixaLI",
    descricao:
      "Põe uma faixa de aviso ou promoção no TOPO das páginas da Loja Integrada (texto ou imagem, com link opcional e data final opcional, depois da qual some sozinha). Não usa os banners do painel (a API não tem): entra pelo Código HTML da loja. Faixa com o mesmo nome é substituída. Dois passos: sem confirmo devolve a prévia; com confirmo: true publica.",
    esquema: z.object({
      nome: TEXTO(60).min(2).describe("Nome para achar a faixa depois, ex.: Recesso de fim de ano"),
      texto: TEXTO(200).optional(),
      imagemUrl: TEXTO(500).optional().describe("Imagem no lugar do texto (https://)"),
      link: TEXTO(500).optional().describe("Para onde a faixa leva ao clicar (https://)"),
      pagina: z.enum(["todas", "inicial", "produto", "categoria", "carrinho"]).optional().describe("Padrão: todas (menos o checkout)"),
      corFundo: TEXTO(7).optional().describe("#RRGGBB, padrão #111827"),
      corTexto: TEXTO(7).optional().describe("#RRGGBB, padrão #ffffff"),
      ate: DATA.optional().describe("Último dia em que aparece"),
      confirmo: CONFIRMO,
    }),
    anotacoes: ESCRITA_FORA,
    executar: publicarFaixaLI,
  },
  {
    nome: "removerFaixaLI",
    descricao: "Tira da Loja Integrada uma faixa que o Rise pôs (pelo nome). Dois passos: sem confirmo devolve a prévia; com confirmo: true remove.",
    esquema: z.object({ nome: TEXTO(60).min(1), confirmo: CONFIRMO }),
    anotacoes: ESCRITA_FORA,
    executar: removerFaixaLI,
  },
  {
    nome: "listaDeEsperaLI",
    descricao: "Produtos da Loja Integrada com clientes na lista de espera (\"avise-me quando chegar\"), dos mais esperados para os menos, com o estoque da loja e o do Rise.",
    esquema: z.object({
      termo: TEXTO(100).optional().describe("Filtra pelo nome ou código"),
      limite: z.number().int().positive().max(500).optional().describe("Padrão 50"),
    }),
    anotacoes: LEITURA,
    executar: listaDeEsperaLI,
  },
];
