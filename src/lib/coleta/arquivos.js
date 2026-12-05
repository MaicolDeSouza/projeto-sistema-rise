import { impostosDaFicha, precoComImpostos, semImpostos } from "./impostos";
import { mesclarNoExistente } from "./mesclar";
import { comoNumero, comoTexto } from "./texto-html";
import { normalizarPagina } from "./normalizar";
import { juntarComAPatolastore } from "./patolastore";
import { estoqueAoVivoDaBenser, horaDaLeitura, previsoesDaBenser } from "./benser-ao-vivo";
import { PAGINA_INICIAL_DA_TESPO, documentosDasEsteirasDoSite, juntarDocumentosDasEsteiras } from "./tespo";
import { brutosDaNightech, ehCatalogoDaNightech } from "./portal-nightech";

/**
 * Leitura de arquivo trazido do fornecedor.
 *
 * Caminho diferente da coleta, de proposito. Coleta abre o site do terceiro,
 * respeita robots.txt e ritmo, e deduz onde o dado esta. Aqui o operador ja
 * trouxe o arquivo: nao ha rede, nao ha educacao a respeitar, e os campos
 * costumam vir nomeados.
 *
 * Serve principalmente o fornecedor de portal fechado — a Benser publica
 * catalogo so depois do login, a Santana Import so mostra preco a cliente
 * cadastrado. Salvar a pagina ou baixar o catalogo e o unico caminho, e nao
 * envolve credencial nenhuma do nosso lado.
 *
 * O produto sai no MESMO formato da coleta. Muitos leitores, uma forma so —
 * senao a tela e a comparacao passariam a precisar saber de onde veio a linha.
 */

/// Quantos produtos um arquivo pode render. Catalogo de fornecedor grande passa
/// de mil itens; o teto existe para um arquivo corrompido nao virar um milhao
/// de linhas vazias.
const MAXIMO_PRODUTOS = 20000;

/// Nomes de campo que cada coisa costuma ter, em ordem de preferencia. E o
/// mapeamento declarativo do plano: fornecedor novo entra somando nome de
/// coluna aqui, ou num ajuste proprio, nunca escrevendo leitor novo.
const CAMPOS = {
  codigo: [
    "sku",
    "codigo",
    "cod",
    "reference",
    "referencia",
    "code",
    "id_produto",
    // Planilha de importador costuma chamar assim.
    "part_number",
    "partnumber",
  ],
  nome: ["desc", "descricao", "descrição", "nome", "name", "titulo", "título", "produto"],
  descricao: ["info", "detalhe", "detalhes", "descricao_longa", "observacao", "observação"],
  preco: [
    "preco",
    "price",
    "valor",
    "vlr",
    "preco_unitario",
    "valor_unitario",
    "valor_unit",
    "preco_unit",
  ],

  // Fornecedor que cobra diferente pelo que ainda vai chegar. Nem todos tem:
  // na Benser o preco e o mesmo nas duas listas na maioria dos itens.
  precoReserva: [
    "preco_reserva",
    "valor_reserva",
    "preco_encomenda",
    "preco_previsao",
  ],
  // Pronta entrega: o que da para despachar hoje.
  estoque: [
    "estoque",
    "saldo",
    "quantidade",
    "qtde",
    "qtd",
    "stock",
    "disponivel",
  ],

  // A chegar: comprado e ainda em transito. Fornecedor que trabalha com
  // importacao publica as duas colunas na mesma linha — a Benser separa em
  // dois arquivos, outros mandam num so.
  estoqueAChegar: [
    "reserva",
    "a_chegar",
    "achegar",
    "previsto",
    "previsao",
    "encomenda",
    "chegando",
    "em_transito",
    "transito",
    "futuro",
    "previsao",
  ],

  /// Colunas que PARECEM estoque e nao sao. A planilha da Nightech tem
  /// "QUANTIDADE DO PEDIDO", que e quanto o comprador esta pedindo — ler isso
  /// como saldo do fornecedor mostraria zero em produto com 4618 em estoque.
  ignorar: [
    "quantidade_do_pedido",
    "qtde_pedido",
    "valor_bruto",
    "total",
    "subtotal",
  ],
  ncm: ["ncm"],
  ean: ["ean", "gtin", "codigo_barras", "cod_barras", "barras"],
  ipi: ["ipi"],
  categoria: ["cat", "categoria", "category", "grupo", "linha"],
  multiplo: ["multiplo", "múltiplo", "multiplo_de_venda", "embalagem", "caixa", "pack"],
  marca: ["marca", "brand", "fabricante"],
  encapsulamento: ["encapsulamento"],
};

/**
 * Normaliza um nome de coluna para comparar: sem acento, sem pontuacao, em
 * minusculas, separado por sublinhado. "VALOR UNIT. (R$)" vira "valor_unit_r".
 */
function comoChave(texto) {
  return String(texto)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

/**
 * Acha, num objeto, a primeira chave que casa com um dos nomes conhecidos.
 *
 * Casa por PREFIXO: a Nightech escreve "PREVISÃO 20/09" e "VALOR UNIT. (R$)",
 * com a data e a moeda coladas no nome. Exigir igualdade exata perderia as
 * duas — e a data no cabecalho muda a cada planilha.
 *
 * Colunas em CAMPOS.ignorar sao descartadas antes: ha nome que parece estoque
 * e nao e ("QUANTIDADE DO PEDIDO" e o pedido do comprador).
 */
function valorDe(objeto, nomes) {
  const chaves = Object.keys(objeto).map((original) => ({
    original,
    normalizada: comoChave(original),
  }));

  const uteis = chaves.filter(
    ({ normalizada }) => !CAMPOS.ignorar.some((ruim) => normalizada.startsWith(ruim)),
  );

  for (const nome of nomes) {
    const achada = uteis.find(
      ({ normalizada }) => normalizada === nome || normalizada.startsWith(`${nome}_`),
    );

    if (achada) {
      const valor = objeto[achada.original];
      if (valor !== "" && valor !== null && valor !== undefined) return valor;
    }
  }
  return null;
}

/**
 * Um objeto solto vira produto no formato da coleta.
 *
 * Campo ausente fica null, nunca inventado — a mesma regra da coleta. O codigo
 * e a excecao combinada: sem ele o produto sai da estrutura de acesso, entao
 * entra como N/A, e a origem registra que a marcacao foi nossa.
 */
function comoProduto(bruto, { fonte, origem, imagens, modalidade, previsoes }) {
  const codigo = comoTexto(valorDe(bruto, CAMPOS.codigo));
  const nome = comoTexto(valorDe(bruto, CAMPOS.nome));
  if (!nome) return null;

  const deReserva = modalidade === "RESERVA";
  // Em montagem e a terceira situacao (01/11/2026): nem pronta entrega nem a chegar. Preco e quantidade da linha vao
  // para campos proprios, e nada dela entra nos outros dois.
  const deMontagem = modalidade === "MONTAGEM";
  const foraDaPronta = deReserva || deMontagem;

  const preco = comoNumero(valorDe(bruto, CAMPOS.preco));
  const precoReserva = comoNumero(valorDe(bruto, CAMPOS.precoReserva));
  const estoque = comoNumero(valorDe(bruto, CAMPOS.estoque));
  const aChegar = comoNumero(valorDe(bruto, CAMPOS.estoqueAChegar));

  // Fichas que o leitor do arquivo ja montou (o catalogo de esteiras da Tespo traz as medidas em colunas).
  const especificacoes = Array.isArray(bruto.especificacoes) ? bruto.especificacoes.map((linha) => ({ ...linha })) : [];
  const ipi = valorDe(bruto, CAMPOS.ipi);
  if (ipi !== null) especificacoes.push({ nome: "IPI", valor: String(ipi) });
  const encapsulamento = comoTexto(valorDe(bruto, CAMPOS.encapsulamento));
  if (encapsulamento) especificacoes.push({ nome: "Encapsulamento", valor: encapsulamento });

  // Multiplo de venda e regra de COMPRA, nao caracteristica do produto (o dono,
  // 17/09/2026): vai para `multiploVenda`, com caixa propria na tela.
  const multiplo = comoNumero(valorDe(bruto, CAMPOS.multiplo));

  // O IPI da planilha ja virou especificacao acima; daqui ele vira imposto de
  // verdade, com percentual, e produz o preco com impostos.
  const impostos = impostosDaFicha(especificacoes);

  return {
    name: nome,
    code: codigo ?? "N/A",
    mpn: null,
    ean: comoTexto(valorDe(bruto, CAMPOS.ean)),
    brand: comoTexto(valorDe(bruto, CAMPOS.marca)),
    model: null,
    category: comoTexto(valorDe(bruto, CAMPOS.categoria)),
    ncm: comoTexto(valorDe(bruto, CAMPOS.ncm)),
    // So o leitor que ja sabe o endereco o informa (`urlDoFornecedor`): as esteiras da Tespo apontam para a pagina inicial,
    // porque o site nao tem pagina por produto. Os outros leitores seguem sem endereco.
    url: typeof bruto.urlDoFornecedor === "string" && /^https?:\/\//i.test(bruto.urlDoFornecedor) ? bruto.urlDoFornecedor : null,
    // A foto vem do mapa da pagina salva, casada pelo codigo. Sem codigo
    // nao ha como casar, e ficar sem foto e melhor que mostrar a de outro.
    images:
      Array.isArray(bruto.imagens) && bruto.imagens.length > 0
        ? bruto.imagens.filter((endereco) => typeof endereco === "string")
        : codigo && imagens?.get(codigo)
          ? [imagens.get(codigo)]
          : [],
    prices: {
      // `normal` e sempre o de PRONTA ENTREGA. O que se paga pelo que ainda
      // vai chegar fica separado: os dois costumam divergir, e um campo so
      // esconderia a diferenca com dois numeros igualmente plausiveis.
      //
      // Num arquivo que E a lista de reserva, o preco da linha e o de reserva:
      // nao ha preco de pronta entrega ali para guardar.
      normal: foraDaPronta ? null : preco,
      // So o leitor que sabe qual e o promocional o informa (portal da Nightech, 04/12/2026); os outros seguem sem.
      promotional: !foraDaPronta && typeof bruto.precoPromocional === "number" ? bruto.precoPromocional : null,
      reserva: deReserva ? preco : deMontagem ? null : precoReserva,
      comImpostos: foraDaPronta ? null : precoComImpostos(preco, impostos),
      // So nas listas com modalidade (pagina do portal): a planilha comum nao ganha a chave, e a assinatura dos
      // produtos dela nao muda.
      ...(modalidade ? { montagem: deMontagem ? preco : null } : {}),
      // Lista em moeda estrangeira (NexMind): o `normal` acima esta em DOLAR ate `lerArquivo` converter (moeda.js).
      ...(bruto.moeda ? { moeda: bruto.moeda } : {}),
    },
    taxes: impostos,
    multiploVenda: multiplo > 0 ? Math.round(multiplo) : null,
    // Estoque negativo e informacao, nao erro: quer dizer vendido a descoberto.
    //
    // `quantity` e sempre a PRONTA ENTREGA — o que da para despachar hoje. O
    // que esta comprado e em transito fica em `aChegar`, separado: somar os
    // dois num numero so prometeria entrega que o fornecedor nao tem.
    stock: {
      status:
        foraDaPronta || estoque === null
          ? "UNKNOWN"
          : estoque > 0
            ? "IN_STOCK"
            : "OUT_OF_STOCK",
      // Na lista de reserva a quantidade da linha e o que VAI chegar, nao o
      // que ha em casa. Trocar os dois prometeria entrega imediata de algo que
      // ainda esta em transito.
      quantity: foraDaPronta ? null : estoque,
      aChegar: deReserva ? estoque : deMontagem ? null : aChegar,
      ...(modalidade
        ? {
            emMontagem: deMontagem ? estoque : null,
            // A carga e a previsao que a pagina da reserva escreve para o `loc` do item.
            aChegarPrevisao: deReserva ? (previsoes?.get(String(bruto.loc ?? "").toUpperCase()) ?? null) : null,
          }
        : // A previsao que o leitor ja montou (portal da Nightech). So entra com valor: as outras listas nao ganham a
          // chave e a assinatura delas nao muda.
          typeof bruto.aChegarPrevisao === "string" && bruto.aChegarPrevisao
          ? { aChegarPrevisao: bruto.aChegarPrevisao }
          : {}),
    },
    description: comoTexto(valorDe(bruto, CAMPOS.descricao)) ?? nome,
    specifications: semImpostos(especificacoes),
    // Documentos que o leitor do arquivo ja achou (as esteiras da Tespo: desenho e modelo 3D do site).
    documentos: Array.isArray(bruto.documentos) ? bruto.documentos.map((documento) => ({ ...documento })) : [],
    variants: [],
    seo: {},
    collectedAt: new Date().toISOString(),
    origens: {
      code: codigo ? origem : "sem codigo no arquivo — marcado N/A",
      name: origem,
      ...(preco !== null ? { price: origem } : {}),
    },
    fonte,
  };
}

// ---------------------------------------------------------------------------
// HTML
// ---------------------------------------------------------------------------

/** Recorta um literal JSON equilibrado, ignorando colchetes dentro de string. */
function recortarJson(texto, inicio) {
  let profundidade = 0;
  let emTexto = false;
  let escapado = false;

  for (let i = inicio; i < texto.length; i++) {
    const c = texto[i];
    if (emTexto) {
      if (escapado) escapado = false;
      else if (c === "\\") escapado = true;
      else if (c === '"') emTexto = false;
      continue;
    }
    if (c === '"') emTexto = true;
    else if (c === "[" || c === "{") profundidade++;
    else if (c === "]" || c === "}") {
      profundidade--;
      if (profundidade === 0) return texto.slice(inicio, i + 1);
    }
  }
  return null;
}

/**
 * Array de produtos embutido num <script> da pagina salva.
 *
 * E o caso da Benser: o portal monta a tela por JavaScript e leva o catalogo
 * inteiro junto, 1592 produtos com sku, desc, preco, estoque, ncm e ipi. Salvar
 * a pagina traz tudo de uma vez, sem login e sem raspagem.
 */
function arrayEmbutido(html) {
  // Procura o primeiro objeto que tenha cara de produto e recua ate o "[".
  const marca = /\{\s*"(sku|codigo|reference)"\s*:/i.exec(html);
  if (!marca) return [];

  const abertura = html.lastIndexOf("[", marca.index);
  if (abertura === -1) return [];

  const bruto = recortarJson(html, abertura);
  if (!bruto) return [];

  try {
    const lista = JSON.parse(bruto);
    return Array.isArray(lista) ? lista : [];
  } catch {
    return [];
  }
}

/**
 * Fotos embutidas na pagina salva, por codigo do produto.
 *
 * A Benser leva o catalogo inteiro no HTML, e as fotos junto: um mapa de
 * '"09-010": "data:image/jpeg;base64,..."' com uma imagem por SKU, cerca de
 * 6 kB cada. Salvar a pagina traz produto e foto de uma vez.
 *
 * Ficam como data URI mesmo. Gravar em disco seria melhor para o catalogo
 * inteiro — sao 10 MB —, mas a previa mostra tres produtos, e escrever
 * arquivo so para exibir tres miniaturas criaria lixo para limpar depois.
 */
function imagensEmbutidas(html) {
  const porCodigo = new Map();

  const padrao = /"([^"]{2,24})"\s*:\s*"(data:image\/[a-z]+;base64,[A-Za-z0-9+/=]+)"/gi;
  for (const achado of html.matchAll(padrao)) {
    if (!porCodigo.has(achado[1])) porCodigo.set(achado[1], achado[2]);
  }

  return porCodigo;
}
/** Linhas de <table>, com o cabecalho virando nome de campo. */
function linhasDeTabela(html) {
  const tabelas = html.match(/<table[\s\S]*?<\/table>/gi) ?? [];
  const itens = [];

  for (const tabela of tabelas) {
    const linhas = tabela.match(/<tr[\s\S]*?<\/tr>/gi) ?? [];
    if (linhas.length < 2) continue;

    const celulas = (linha) =>
      [...linha.matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi)].map((m) => comoTexto(m[1]) ?? "");

    const cabecalho = celulas(linhas[0]);
    if (cabecalho.length < 2) continue;

    for (const linha of linhas.slice(1)) {
      const valores = celulas(linha);
      if (valores.length !== cabecalho.length) continue;

      const objeto = {};
      cabecalho.forEach((nome, i) => {
        objeto[nome] = valores[i];
      });
      itens.push(objeto);
    }
  }

  return itens;
}

// ---------------------------------------------------------------------------
// Planilha (XLSX)
// ---------------------------------------------------------------------------

/// Ate onde procurar o cabecalho. Planilha de fornecedor comeca com logo,
/// data e total do pedido — a Nightech poe os nomes de coluna na LINHA 6.
const LINHAS_ATE_CABECALHO = 20;

/**
 * Acha a linha de cabecalho: a que tem mais nomes de coluna reconheciveis.
 *
 * Assumir a linha 1 quebraria em toda planilha com cabecalho decorado, que e a
 * maioria — e o erro seria silencioso, porque o leitor acharia colunas chamadas
 * "" e devolveria produtos vazios.
 */
function acharCabecalho(folha) {
  const conhecidos = Object.values(CAMPOS).flat();
  let melhor = { linha: 1, pontos: 0 };

  const ate = Math.min(LINHAS_ATE_CABECALHO, folha.rowCount);
  for (let n = 1; n <= ate; n++) {
    let pontos = 0;

    folha.getRow(n).eachCell({ includeEmpty: false }, (celula) => {
      const chave = comoChave(celula.text ?? "");
      if (!chave) return;
      if (conhecidos.some((nome) => chave === nome || chave.startsWith(`${nome}_`))) {
        pontos++;
      }
    });

    if (pontos > melhor.pontos) melhor = { linha: n, pontos };
  }

  return melhor.pontos >= 2 ? melhor.linha : null;
}

/**
 * Fotos embutidas na planilha, por LINHA.
 *
 * Excel nao guarda imagem dentro da celula: ela flutua sobre a folha, ancorada
 * a uma posicao. O ExcelJS devolve as ancoras separadas das linhas, e o
 * `imageId` de cada uma aponta para o binario em `workbook.model.media`.
 *
 * Medido no catalogo da Nightech: 459 ancoras para 431 arquivos — imagem
 * repetida em produtos parecidos —, todas na coluna da IMAGEM, uma por linha
 * de produto.
 *
 * Vira data URI porque a previa mostra tres produtos. Para a importacao
 * completa isso precisa ir para disco, como ja acontece com dados/produtos.
 */
function imagensDaPlanilha(pasta, folha) {
  const porLinha = new Map();

  for (const ancorada of folha.getImages?.() ?? []) {
    const linha = Math.round(ancorada.range?.tl?.nativeRow ?? -1) + 1;
    if (linha < 1 || porLinha.has(linha)) continue;

    const media = pasta.model?.media?.[Number(ancorada.imageId)];
    if (!media?.buffer) continue;

    const tipo = media.extension === "png" ? "image/png" : "image/jpeg";
    const base64 = Buffer.from(media.buffer).toString("base64");
    porLinha.set(linha, `data:${tipo};base64,${base64}`);
  }

  return porLinha;
}
/**
 * Linhas de uma planilha, com o cabecalho virando nome de campo.
 *
 * Le a PRIMEIRA folha. Fornecedor que manda varias abas costuma separar por
 * linha de produto, e adivinhar qual vale seria escolher por ele.
 */
async function lerPlanilha(bytes) {
  const ExcelJS = (await import("exceljs")).default;

  const pasta = new ExcelJS.Workbook();
  await pasta.xlsx.load(bytes);

  const folha = pasta.worksheets[0];
  if (!folha) return { itens: [], imagens: null, aviso: "A planilha não tem nenhuma folha." };

  const linhaCabecalho = acharCabecalho(folha);
  if (!linhaCabecalho) {
    return {
      itens: [],
      imagens: null,
      aviso:
        `Não reconheci o cabeçalho nas primeiras ${LINHAS_ATE_CABECALHO} linhas da folha "${folha.name}".`,
    };
  }

  const nomes = new Map();
  folha.getRow(linhaCabecalho).eachCell({ includeEmpty: false }, (celula, coluna) => {
    const nome = (celula.text ?? "").trim();
    if (nome) nomes.set(coluna, nome);
  });

  const fotosPorLinha = imagensDaPlanilha(pasta, folha);

  const itens = [];
  const imagens = new Map();

  for (let n = linhaCabecalho + 1; n <= folha.rowCount; n++) {
    const linha = folha.getRow(n);
    const objeto = {};
    let preenchidas = 0;

    for (const [coluna, nome] of nomes) {
      const celula = linha.getCell(coluna);
      // .text resolve formula e formatacao; .value traria o objeto cru.
      const valor = (celula.text ?? "").trim();
      objeto[nome] = valor;
      if (valor) preenchidas++;
    }

    // Linha de total ou separador tem uma celula so preenchida.
    if (preenchidas < 2) continue;

    itens.push(objeto);

    // A foto e casada pela LINHA e guardada pelo CODIGO, que e como o resto do
    // leitor procura imagem. Sem codigo nao ha como guardar.
    const foto = fotosPorLinha.get(n);
    const codigo = foto ? comoTexto(valorDe(objeto, CAMPOS.codigo)) : null;
    if (codigo && !imagens.has(codigo)) imagens.set(codigo, foto);
  }

  return { itens, imagens, aviso: null, folha: folha.name, linhaCabecalho };
}
// ---------------------------------------------------------------------------
// PDF
// ---------------------------------------------------------------------------

/**
 * Linhas de catalogo em PDF.
 *
 * A extracao de tabela da biblioteca devolve vazio nos catalogos testados — o
 * PDF da Santana Import tem 65 paginas "com tabela" e nenhuma linha. O que
 * funciona e o texto: as colunas chegam separadas por tabulacao.
 *
 *   "020-2160 \t 2K X 1600V \t 10"
 *
 * A linha so vira produto quando comeca por algo com cara de codigo. Sem esse
 * ancoradouro, entram titulo de secao, rodape e texto de garantia — o catalogo
 * da Santana tem 9465 linhas e so 581 sao produto.
 */
function linhasDePdf(texto) {
  const itens = [];

  for (const linhaBruta of texto.split("\n")) {
    const colunas = linhaBruta.split("\t").map((c) => c.trim()).filter(Boolean);
    if (colunas.length < 2) continue;

    // Codigo: comeca a linha, tem digito e separador ou e alfanumerico curto.
    const codigo = colunas[0];
    const ehCodigo =
      /^[A-Z0-9]{2,}[-.][A-Z0-9-]{2,}$/i.test(codigo) ||
      /^[A-Z]{1,4}\d{3,}$/i.test(codigo);
    if (!ehCodigo) continue;

    const numeros = colunas.slice(2).map(comoNumero).filter((n) => n !== null);

    itens.push({
      sku: codigo,
      desc: colunas[1],
      // A terceira coluna do catalogo da Santana e o multiplo de venda. Nao e
      // preco: o catalogo impresso nao traz preco, que la e so para cliente
      // cadastrado.
      multiplo: numeros[0] ?? null,
    });
  }

  return itens;
}

/**
 * CATALOGO DE ESTEIRAS PORTA-CABOS EM PDF (Tespo Injetados, 13/10/2026).
 *
 * Cada item e uma linha de tabela com o codigo de 5 digitos no inicio, e o texto extraido do PDF
 * a parte em DUAS linhas:
 *
 *   03154 ESTEIRA PORTA CABOS
 *   T10.10.R18mm 10,6X10,6 15X13 46 18 20 49 107gr
 *
 * A primeira traz codigo e tipo; a segunda, o modelo, a medida interna (Li x Ai), a externa
 * (Le x Ae) e os numeros da tabela (altura H, raio R, passo P, elos por metro e peso por metro).
 * O conjunto terminal vem numa linha so: "03155 CJ. TERMINAL T10.10 10,6X10,6 15X13". O leitor de
 * linhas tabuladas da Santana achava 4 itens dos 118 deste catalogo. Unidade: milimetros (o
 * proprio catalogo diz "Unidade de medida: milimetros").
 *
 * So entra o que tem codigo no inicio da linha. Os acessorios citados dentro do texto ("Separador
 * de cabos (Cod. 03860)") nao tem medida nem nome proprio, e ficam de fora: inventar um nome para
 * eles seria chute.
 *
 * Tabela sem preco por desenho do fornecedor. Fica de fora quando o texto nao tem o cabecalho
 * "MEDIDA INTERNA": catalogo de outro fornecedor com codigo de 5 digitos nao pode ser lido assim.
 *
 * @returns {Array<{sku, desc, categoria, marca, especificacoes}>}
 */
export function esteirasDoPdf(texto) {
  if (!/MEDIDA INTERNA/i.test(texto ?? "")) return [];

  const linhas = texto.split("\n").map((linha) => linha.replace(/\t+/g, " ").replace(/\s+/g, " ").trim());
  const medida = String.raw`\d+(?:[.,]\d+)?\s*[xX]\s*\d+(?:[.,]\d+)?`;
  const reMedidas = new RegExp(`(${medida})\\s+(${medida})`);
  const itens = [];
  const vistos = new Set();

  for (let i = 0; i < linhas.length; i++) {
    const abre = /^(\d{5})\s+(.+)$/.exec(linhas[i]);
    if (!abre) continue;
    const [, codigo, resto] = abre;
    if (vistos.has(codigo)) continue;

    const ehTerminal = /^(?:CJ|CONJ|CONJUNTO)\b/i.test(resto);
    const ehEsteira = /^ESTEIRA PORTA CABOS\b/i.test(resto);
    if (!ehTerminal && !ehEsteira) continue;

    // A linha de baixo: a segunda metade da esteira. O terminal nao precisa dela.
    const seguinte = ehEsteira ? (linhas[i + 1] ?? "") : "";
    const junto = ehEsteira ? `${resto} ${seguinte}` : resto;

    const compacta = (valor) => valor.replace(/\s+/g, "").replace(/x/i, "x").toUpperCase().replace("X", " x ");
    const achou = reMedidas.exec(junto);
    const umaSo = achou ? null : new RegExp(medida).exec(junto);
    if (!achou && !umaSo) continue;

    const encontrada = achou ?? umaSo;
    const antes = junto.slice(0, encontrada.index).trim();
    const depois = junto.slice(encontrada.index + encontrada[0].length).trim();

    const especificacoes = [];
    if (achou) {
      especificacoes.push({ nome: "Medida interna (Li x Ai)", valor: `${compacta(achou[1])} mm` });
      especificacoes.push({ nome: "Medida externa (Le x Ae)", valor: `${compacta(achou[2])} mm` });
    } else {
      // Linha com UMA medida so (T15.18: "25,3X23"): o modelo "T<Li>.<Ai>" diz se ela e a interna ou a externa.
      const modelo = /\bT\s*(\d+(?:[.,]\d+)?)\.(\d+(?:[.,]\d+)?)/i.exec(antes);
      const valor = compacta(umaSo[0]);
      const ehInterna = modelo && valor === compacta(`${modelo[1]}x${modelo[2]}`);
      especificacoes.push({ nome: ehInterna ? "Medida interna (Li x Ai)" : "Medida externa (Le x Ae)", valor: `${valor} mm` });
    }

    if (ehEsteira) {
      const peso = /(\d+(?:[.,]\d+)?)\s*(kg|gr|g)\b/i.exec(depois);
      const numeros = (peso ? depois.slice(0, peso.index) : depois).match(/\d+(?:[.,]\d+)?/g) ?? [];
      // Os dois ultimos numeros antes do peso sao o passo e os elos por metro; com quatro, altura e raio
      // vem na frente (algumas linhas do catalogo perdem essas duas colunas e o raio so esta no modelo).
      // Tres numeros sao ambiguos (falta uma coluna e nao da para saber qual): ficam so o peso e as medidas.
      if (numeros.length === 2 || numeros.length >= 4) {
        const [passo, elos] = numeros.slice(-2);
        if (numeros.length >= 4) {
          especificacoes.push({ nome: "Altura (H)", valor: `${numeros[numeros.length - 4]} mm` });
          especificacoes.push({ nome: "Raio (R)", valor: `${numeros[numeros.length - 3]} mm` });
        }
        especificacoes.push({ nome: "Passo (P)", valor: `${passo} mm` });
        especificacoes.push({ nome: "Elos por metro", valor: elos });
      }
      if (peso) especificacoes.push({ nome: "Peso por metro", valor: `${peso[1]} ${peso[2].toLowerCase() === "kg" ? "kg" : "g"}` });
    }

    vistos.add(codigo);
    itens.push({
      sku: codigo,
      desc: ehEsteira ? antes.replace(/\s+/g, " ") : antes,
      categoria: ehEsteira ? "Esteira porta-cabos" : "Terminal de fixação",
      marca: "Tespo",
      urlDoFornecedor: PAGINA_INICIAL_DA_TESPO,
      especificacoes,
    });
  }

  return itens;
}

/**
 * ORCAMENTO em PDF (R&AC, 10/10/2026): "50 RAC4042 - CH.GANGORRA ...<tab>2,65 132,28" =
 * quantidade, codigo, descricao abreviada, unitario e total. Nao e tabela de precos: cada
 * valor vale para a QUANTIDADE pedida, e so entram os itens do orcamento.
 *
 * O unitario fica COMO IMPRESSO (decisao do dono): ele vem arredondado ao centavo e pode
 * divergir do total / quantidade (0,18 x 300 = 54,00 contra 52,91 no papel). A quantidade orcada
 * NAO vira faixa de preco na tela (o dono tirou em 10/10/2026); so o preco fica.
 *
 * @returns {Array<{sku, desc, preco, unidades_orcadas}>}
 */
export function orcamentoDoPdf(texto) {
  const numero = (valor) => Number(valor.replace(/\./g, "").replace(",", "."));
  const linha = /^([\d.]+)\s+([A-Z]{2,5}\d+)\s+-\s+(.+?)\s*\t\s*([\d.]+,\d+)\s+([\d.]+,\d+)\s*$/;
  const itens = [];
  const vistos = new Set();

  for (const linhaBruta of texto.split("\n")) {
    const achado = linha.exec(linhaBruta.trim());
    if (!achado) continue;
    const quantidade = numero(achado[1]);
    const preco = numero(achado[4]);
    if (!(quantidade > 0) || !(preco > 0) || vistos.has(achado[2])) continue;
    vistos.add(achado[2]);
    // `unidades_orcadas`, e nao `qtd`/`quantidade`: o leitor generico leria esses nomes (por prefixo) como ESTOQUE.
    itens.push({ sku: achado[2], desc: achado[3].trim(), preco, unidades_orcadas: quantidade });
  }

  return itens;
}

/**
 * ORCAMENTO DE VENDA em PDF (Patola, 20/10/2026): "Item Qtde Codigo Descricao Unit.R$ Total R$ Subst.Tributaria IPI%".
 * Cada item e "01 <tab>20 PB-108 TE PB-108 TE.CX E TP ... 9,92 <tab>198,40 <tab>0,00 <tab>9,75", e a descricao pode quebrar
 * em duas linhas antes dos valores. O codigo pode ter mais de uma palavra ("PB-108 TE"), e a descricao SEMPRE recomeca pelo
 * codigo ("PB-108 TE.CX..."): o codigo e o que vem antes da segunda aparicao da primeira palavra.
 *
 * O unitario e o preco SEM IPI (o orcamento destaca o IPI a parte) e vira o preco normal; o IPI vira imposto, e a tela mostra
 * o preco com impostos. A quantidade e a do orcamento, nao estoque (`unidades_orcadas`).
 *
 * @returns {Array<{sku, desc, preco, ipi, unidades_orcadas}>}
 */
export function orcamentoDeVendaDoPdf(texto) {
  const numero = (valor) => Number(valor.replace(/\./g, "").replace(",", "."));
  if (!/Unit\.R\$[\s\S]*Total R\$/i.test(texto)) return [];

  const corpo = texto.split(/\nItem\b[^\n]*Unit\.R\$/i)[1] ?? "";
  const ate = corpo.search(/\nTotal\s*\n?\s*Mercadorias/i);
  const linhas = (ate >= 0 ? corpo.slice(0, ate) : corpo).split("\n");

  const blocos = [];
  for (const bruta of linhas) {
    const linha = bruta.trim();
    if (!linha) continue;
    if (/^\d{2}\s+\d[\d.]*\s+\S/.test(linha)) blocos.push(linha);
    else if (blocos.length > 0 && !/^(Subst|Tributaria|IPI%?)\b/i.test(linha)) blocos[blocos.length - 1] += ` ${linha}`;
  }

  const fim = /^\d{2}\s+([\d.]+)\s+(.+?)\s+([\d.]+,\d{2})\s+([\d.]+,\d{2})\s+([\d.]+,\d{2})\s+([\d.]+,\d{2})$/;
  const itens = [];
  const vistos = new Set();

  for (const bloco of blocos) {
    const achado = fim.exec(bloco.replace(/\s+/g, " "));
    if (!achado) continue;
    const quantidade = numero(achado[1]);
    const preco = numero(achado[3]);
    const meio = achado[2].trim();
    if (!(quantidade > 0) || !(preco > 0)) continue;

    const primeira = meio.split(" ")[0];
    const repetida = meio.indexOf(` ${primeira}`, 1);
    const sku = (repetida > 0 ? meio.slice(0, repetida) : primeira).trim();
    const desc = (repetida > 0 ? meio.slice(repetida + 1) : meio).trim();
    if (!sku || vistos.has(sku)) continue;
    vistos.add(sku);
    itens.push({ sku, desc, preco, ipi: numero(achado[6]), unidades_orcadas: quantidade });
  }

  return itens;
}

/**
 * LISTA DE PRECOS EM DOLAR (NexMind, Shenzhen, 04/11/2026): "Product Name | Picture | Unit Price", sem codigo, sem estoque.
 * O nome quebra em ate tres linhas e termina no preco ("... With USB Cable US$2.95"); cada pagina fecha com "-- N of M --".
 * Cada item guarda a pagina e a posicao nela, para casar com a foto (a foto da linha vem na mesma ordem dentro da pagina).
 * O preco fica em DOLAR aqui (`moeda: "USD"`); quem converte para reais e `lerArquivo`, com a cotacao e o fator.
 */
export function listaEmDolarDoPdf(texto) {
  if (!/US\$\s*\d/.test(texto ?? "")) return [];
  const itens = [];
  let pagina = 1;
  let naPagina = 0;
  let acumulado = [];
  for (const bruta of String(texto).split("\n")) {
    const linha = bruta.replace(/\s+/g, " ").trim();
    const fimDaPagina = /^--\s*(\d+)\s+of\s+\d+\s*--$/i.exec(linha);
    if (fimDaPagina) {
      pagina = Number(fimDaPagina[1]) + 1;
      naPagina = 0;
      acumulado = [];
      continue;
    }
    // O cabecalho da tabela (e o do contato do fornecedor, que vem antes dele na 1a pagina) nao e produto.
    if (/^product name picture unit price$/i.test(linha)) {
      acumulado = [];
      continue;
    }
    if (!linha) continue;
    const preco = /^(.*?)\s*US\$\s*([\d.,]+)\s*$/i.exec(linha);
    if (!preco) {
      acumulado.push(linha);
      continue;
    }
    const nome = [...acumulado, preco[1]].join(" ").replace(/\s+/g, " ").trim();
    acumulado = [];
    const valor = Number(preco[2].replace(/,/g, ""));
    if (!nome || !Number.isFinite(valor)) continue;
    itens.push({ desc: nome, preco: valor, moeda: "USD", pagina, posicao: naPagina });
    naPagina++;
  }
  // Sem codigo, o produto e reconhecido pelo NOME (decisao do dono, 04/11/2026). A NexMind repete nomes (tres "2 x AA
  // Battery Case Storage Holder", com fotos e precos diferentes): sem diferenciar, o segundo reescreveria o primeiro. O
  // repetido ganha " (2)", " (3)" na ordem da lista, que e a mesma de uma lista para a outra.
  const vistos = new Map();
  for (const item of itens) {
    const vez = (vistos.get(item.desc) ?? 0) + 1;
    vistos.set(item.desc, vez);
    if (vez > 1) item.desc = `${item.desc} (${vez})`;
  }
  return itens;
}

// Operadores do pdf.js usados para saber ONDE cada foto e desenhada (numeros estaveis do `OPS` do pdf.js).
const OP_SALVAR = 10;
const OP_RESTAURAR = 11;
const OP_TRANSFORMAR = 12;
const OP_FOTO = 85; // paintImageXObject

function multiplicar(m, n) {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}

/** Pixels de uma foto do pdf.js (kind 1 = 1 bit cinza, 2 = RGB, 3 = RGBA) em JPEG de ate 300 px. */
async function fotoEmJpeg(sharp, foto) {
  const { width, height, kind, data } = foto ?? {};
  if (!width || !height || !data) return null;
  let pixels = data;
  let canais = kind === 3 ? 4 : 3;
  if (kind === 1) {
    // 1 bit por pixel, linhas alinhadas ao byte: vira RGB.
    const porLinha = Math.ceil(width / 8);
    pixels = new Uint8Array(width * height * 3);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const v = (data[y * porLinha + (x >> 3)] >> (7 - (x & 7))) & 1 ? 255 : 0;
        pixels.set([v, v, v], (y * width + x) * 3);
      }
    }
    canais = 3;
  }
  const jpeg = await sharp(Buffer.from(pixels.buffer, pixels.byteOffset, pixels.byteLength), {
    raw: { width, height, channels: canais },
  })
    .resize(300, 300, { fit: "inside", withoutEnlargement: true })
    .flatten({ background: "#ffffff" })
    .jpeg({ quality: 80 })
    .toBuffer();
  return `data:image/jpeg;base64,${jpeg.toString("base64")}`;
}

/**
 * As fotos da lista em dolar, casadas PELA POSICAO NA PAGINA (medido em 04/11/2026): a lista de imagens do PDF nao vem
 * na ordem das linhas, e a mesma foto e desenhada em duas linhas (o "Ai-Thinker ESP-01" e o "ESP-01" usam a mesma). O
 * centro de cada foto desenhada cai na altura do preco do seu produto (ESP-01: foto em 661, preco em 657); cada produto
 * fica com a foto mais proxima da linha do preco dele, ate meia linha de distancia. Pagina em que o numero de precos nao
 * bate com o de produtos lidos do texto fica sem foto: foto de outro produto e pior que nenhuma.
 */
async function fotosDaListaEmDolar(bytes, itens) {
  const avisos = [];
  const { PDFParse } = await import("pdf-parse");
  const sharp = (await import("sharp")).default;
  const leitor = new PDFParse({ data: new Uint8Array(bytes) });
  const jpegs = new Map();
  try {
    const documento = await leitor.load();
    const paginas = [...new Set(itens.map((item) => item.pagina))];
    for (const numero of paginas) {
      if (numero > documento.numPages) continue;
      const daPagina = itens.filter((item) => item.pagina === numero).sort((a, b) => a.posicao - b.posicao);
      const pagina = await documento.getPage(numero);
      const texto = await pagina.getTextContent();
      const precos = texto.items.filter((trecho) => /US\$\s*\d/.test(trecho.str ?? "")).map((trecho) => trecho.transform[5]);
      if (precos.length !== daPagina.length) {
        avisos.push(`página ${numero}: ${precos.length} preço(s) para ${daPagina.length} produto(s), ficou sem foto`);
        pagina.cleanup();
        continue;
      }

      const operacoes = await pagina.getOperatorList();
      const desenhadas = [];
      const pilha = [];
      let ctm = [1, 0, 0, 1, 0, 0];
      operacoes.fnArray.forEach((operador, i) => {
        if (operador === OP_SALVAR) pilha.push(ctm);
        else if (operador === OP_RESTAURAR) ctm = pilha.pop() ?? ctm;
        else if (operador === OP_TRANSFORMAR) ctm = multiplicar(ctm, operacoes.argsArray[i]);
        else if (operador === OP_FOTO) desenhadas.push({ nome: operacoes.argsArray[i]?.[0], centro: ctm[5] + ctm[3] / 2 });
      });

      // Meia distancia entre duas linhas: mais longe que isso, a foto e de outra linha (ou nao e de produto).
      const passo = precos.length > 1
        ? Math.min(...precos.slice(1).map((y, i) => Math.abs(precos[i] - y)))
        : 100;
      for (const [indice, item] of daPagina.entries()) {
        const melhor = desenhadas
          .map((foto) => ({ ...foto, distancia: Math.abs(foto.centro - precos[indice]) }))
          .filter((foto) => foto.distancia < passo / 2)
          .sort((a, b) => a.distancia - b.distancia)[0];
        if (!melhor?.nome) continue;
        try {
          if (!jpegs.has(melhor.nome)) {
            const dados = pagina.objs.has(melhor.nome) ? pagina.objs.get(melhor.nome) : pagina.commonObjs.get(melhor.nome);
            jpegs.set(melhor.nome, await fotoEmJpeg(sharp, dados));
          }
          const jpeg = jpegs.get(melhor.nome);
          if (jpeg) item.imagens = [jpeg];
        } catch {
          // Foto que nao se le: o produto fica sem foto, nunca com a de outro.
        }
      }
      pagina.cleanup();
    }
  } finally {
    await leitor.destroy?.();
  }
  return avisos;
}

/** Catalogos com colunas visuais podem perder todos os separadores no getText(). */
async function linhasDeTabelaVisualPdf(leitor) {
  const documento = await leitor.load();
  const primeira = await documento.getPage(1);
  const conteudo = await primeira.getTextContent();
  const titulos = ["Item", "Encapsulamento", "Marca", "Embalagem"];
  const colunas = titulos.map((titulo) =>
    conteudo.items.find((item) => item.str?.trim() === titulo)?.transform?.[4],
  );
  if (colunas.some((x) => !Number.isFinite(x))) return [];
  const [itemX, encapsulamentoX, marcaX, embalagemX] = colunas;
  if (!(itemX < encapsulamentoX && encapsulamentoX < marcaX && marcaX < embalagemX)) return [];

  const itens = [];
  for (let numero = 1; numero <= documento.numPages; numero++) {
    const pagina = await documento.getPage(numero);
    const texto = numero === 1 ? conteudo : await pagina.getTextContent();
    const linhas = [];
    for (const trecho of texto.items) {
      const valor = trecho.str?.trim();
      if (!valor) continue;
      const x = trecho.transform?.[4];
      const y = trecho.transform?.[5];
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      let linha = linhas.find((atual) => Math.abs(atual.y - y) < 1.2);
      if (!linha) {
        linha = { y, colunas: [[], [], [], []] };
        linhas.push(linha);
      }
      const indice = x >= embalagemX - 3 ? 3 : x >= marcaX - 3 ? 2 : x >= encapsulamentoX - 3 ? 1 : 0;
      linha.colunas[indice].push({ x, valor });
    }

    for (const linha of linhas) {
      const [item, encapsulamento, marca, embalagem] = linha.colunas.map((partes) =>
        partes.sort((a, b) => a.x - b.x).map(({ valor }) => valor).join(" ").trim(),
      );
      // O numero da embalagem e multiplo de compra, nao quantidade em estoque.
      const pacote = /^(\d+)\s*pe[cç]as$/i.exec(embalagem);
      if (!item || !encapsulamento || !marca || !pacote) continue;
      const primeiroTermo = item.split(/\s+/)[0];
      const sku = /\d/.test(primeiroTermo) ? primeiroTermo : item;
      itens.push({ sku, desc: item, encapsulamento, marca, multiplo: Number(pacote[1]) });
    }
    pagina.cleanup();
  }
  const ocorrencias = new Map();
  for (const item of itens) ocorrencias.set(item.sku, (ocorrencias.get(item.sku) ?? 0) + 1);
  for (const item of itens) {
    if (ocorrencias.get(item.sku) > 1) {
      // O catalogo reaproveita codigos para variantes SMD/DIP e fabricantes.
      item.sku = `${item.desc} ${item.encapsulamento} ${item.marca}`;
    }
  }
  return itens;
}

async function textoDoPdf(bytes) {
  const { PDFParse } = await import("pdf-parse");
  const leitor = new PDFParse({ data: new Uint8Array(bytes) });

  try {
    const { text } = await leitor.getText();
    return { texto: text ?? "", tabela: await linhasDeTabelaVisualPdf(leitor) };
  } finally {
    await leitor.destroy?.();
  }
}

function sitePublicadoNoPdf(texto) {
  const dominio = /\bwww\.([a-z0-9.-]+\.[a-z]{2,})\b/i.exec(texto)?.[0];
  return dominio ? `https://${dominio}` : null;
}

// ---------------------------------------------------------------------------

/**
 * O arquivo e da lista de PRONTA ENTREGA ou da de RESERVA?
 *
 * Fornecedor que importa mantem duas listas. A Benser manda dois arquivos, e
 * eles se identificam sozinhos no titulo:
 *
 *   <title>Benser · Portal de Pedidos</title>   → pronta entrega
 *   <title>Benser · Lista de Reserva</title>    → reserva
 *
 * O titulo vem antes do nome do arquivo porque o nome o operador renomeia; o
 * titulo veio do fornecedor. Na duvida, PRONTA_ENTREGA — e o caso comum, e
 * marcar reserva por engano transformaria estoque disponivel em estoque
 * futuro, prometendo entrega que nao existe.
 *
 * Planilha com as DUAS colunas na mesma linha nao tem modalidade: cada linha
 * ja traz os dois numeros. Por isso so decide sobre HTML e PDF.
 */
export function modalidadeDoArquivo({ nome, texto, formato }) {
  if (formato === "xlsx") return null;

  const titulo = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(texto ?? "")?.[1] ?? "";

  const diz = (frase) =>
    frase
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();

  const marcado = `${diz(titulo)} ${diz(nome ?? "")}`;

  // "Benser · Em Montagem" (01/11/2026): a terceira lista do portal. Vem antes da reserva porque a descricao da
  // pagina copia a da Lista de Reserva — e so o titulo e o nome entram aqui, mas o nome do arquivo pode citar as duas.
  if (/\bem[\s_-]*montagem\b/.test(marcado)) return "MONTAGEM";
  if (/\breserva\b|\bencomenda\b|\ba\s*chegar\b/.test(marcado)) return "RESERVA";
  return "PRONTA_ENTREGA";
}
/** Pelo nome e pelos primeiros bytes — extensao mente, assinatura nao. */
export function formatoDoArquivo(nome, bytes) {
  if (bytes?.length > 4 && String.fromCharCode(...bytes.slice(0, 4)) === "%PDF") return "pdf";

  // XLSX e um ZIP: os dois primeiros bytes sao PK.
  if (bytes?.length > 2 && bytes[0] === 0x50 && bytes[1] === 0x4b) return "xlsx";

  const extensao = /\.([a-z0-9]+)$/i.exec(nome ?? "")?.[1]?.toLowerCase();
  if (extensao === "pdf") return "pdf";
  if (extensao === "xlsx" || extensao === "xlsm") return "xlsx";
  if (extensao === "json") return "json";
  if (extensao === "html" || extensao === "htm") return "html";

  const inicio = new TextDecoder("latin1").decode(bytes.slice(0, 400)).trim();
  if (inicio.startsWith("{") || inicio.startsWith("[")) return "json";
  if (/^<!doctype html|^<html/i.test(inicio)) return "html";

  return "desconhecido";
}

/**
 * Le o arquivo do fornecedor e devolve produtos no formato da coleta.
 *
 * @param {object} entrada
 * @param {string} entrada.nome    nome do arquivo, para descobrir o formato
 * @param {Uint8Array} entrada.bytes
 * @param {object} entrada.fonte   {name, type}
 */
export async function lerArquivo({ nome, bytes, fonte, cambio = null }) {
  const formato = formatoDoArquivo(nome, bytes);
  const avisos = [];
  let brutos = [];
  let origem = "arquivo do fornecedor";
  let imagensPorCodigo = null;
  let modalidade = null;
  let previsoes = null;
  let siteSugerido = null;
  let origemExtra = "";

  if (formato === "xlsx") {
    const { itens, imagens, aviso, folha, linhaCabecalho } = await lerPlanilha(bytes);
    brutos = itens;
    imagensPorCodigo = imagens ?? null;
    origem = folha
      ? `planilha do fornecedor (folha "${folha}", cabeçalho na linha ${linhaCabecalho})`
      : "planilha do fornecedor";
    if (aviso) avisos.push(aviso);
  } else if (formato === "pdf") {
    const { texto, tabela } = await textoDoPdf(bytes);
    const emDolar = listaEmDolarDoPdf(texto);
    const orcamento = emDolar.length ? [] : (() => {
      const racEAfins = orcamentoDoPdf(texto);
      return racEAfins.length ? racEAfins : orcamentoDeVendaDoPdf(texto);
    })();
    const esteiras = emDolar.length || orcamento.length || tabela.length ? [] : esteirasDoPdf(texto);
    // UNICA EXCECAO a "arquivo nao usa rede" (13/10/2026): os documentos de cada esteira (desenho da serie em PDF e os
    // modelos 3D em STEP) moram no SITE da Tespo, que nao publica os itens com codigo. Falha do site e aviso, nunca erro:
    // o catalogo vale sozinho. Ver tespo.js.
    if (esteiras.length > 0) {
      try {
        const { series, avisos: avisosDoSite } = await documentosDasEsteirasDoSite();
        const comDocumento = juntarDocumentosDasEsteiras(esteiras, series);
        avisos.push(...avisosDoSite.map((aviso) => `documentos do site da Tespo não lidos: ${aviso}`));
        if (comDocumento > 0) origemExtra = ` · ${comDocumento} com documentos do site`;
      } catch (erro) {
        avisos.push(`documentos do site da Tespo não lidos: ${erro?.message ?? erro}`);
      }
    }
    brutos = emDolar.length
      ? emDolar
      : orcamento.length ? orcamento : tabela.length ? tabela : esteiras.length ? esteiras : linhasDePdf(texto);
    if (emDolar.length > 0) {
      try {
        const semFoto = await fotosDaListaEmDolar(bytes, emDolar);
        if (semFoto.length) avisos.push(`Fotos não casadas: ${semFoto.join("; ")}.`);
      } catch (erro) {
        avisos.push(`Fotos do PDF não lidas: ${erro?.message ?? erro}.`);
      }
      origemExtra = ` · ${emDolar.filter((item) => item.imagens).length} de ${emDolar.length} com foto`;
    }
    // OUTRA EXCECAO a "arquivo nao usa rede" (20/10/2026): o orcamento da Patola so tem codigo e preco; foto, descricao e ficha
    // estao na Patolastore, casados pela referencia do fabricante. Falha da loja e aviso, nunca erro.
    if (orcamento.length > 0 && /PATOLA Eletropl/i.test(texto)) {
      try {
        const junto = await juntarComAPatolastore(brutos);
        avisos.push(...junto.avisos);
        if (junto.casados > 0) origemExtra = ` · ${junto.casados} de ${brutos.length} com foto, descrição e ficha da Patolastore`;
      } catch (erro) {
        avisos.push(`Patolastore não consultada: ${erro?.message ?? erro}`);
      }
    }
    siteSugerido = sitePublicadoNoPdf(texto);
    origem = emDolar.length
      ? `lista de preços em dólar (PDF)${origemExtra}`
      : orcamento.length
      ? `orçamento em PDF do fornecedor${origemExtra}`
      : esteiras.length
        ? `catálogo de esteiras em PDF (tabela de medidas)${origemExtra}`
        : "catalogo em PDF do fornecedor";
    if (brutos.length === 0 && texto.length > 0) {
      avisos.push(
        "O PDF tem texto, mas nenhuma linha com cara de produto. Catálogo em imagem, ou colunas em outro formato.",
      );
    }
  } else if (formato === "json") {
    try {
      const dados = JSON.parse(new TextDecoder("utf-8").decode(bytes));
      if (ehCatalogoDaNightech(dados)) {
        // O catalogo do portal da Nightech (04/12/2026, ver portal-nightech.js): disponiveis E indisponiveis, com a data
        // da carga a chegar. A leitura generica abaixo pegaria so a primeira lista e perderia a previsao.
        brutos = brutosDaNightech(dados);
        origem = "catálogo do portal Nightech";
      } else {
        const lista = Array.isArray(dados)
          ? dados
          : Object.values(dados).find((v) => Array.isArray(v)) ?? [];
        brutos = lista.map((item) => item?.Product ?? item);
        origem = "arquivo JSON do fornecedor";
      }
    } catch {
      avisos.push("O arquivo não é JSON válido.");
    }
  } else if (formato === "html") {
    // O charset importa: portal brasileiro em Latin-1 nao e raro, e decodificar
    // como UTF-8 grava texto corrompido.
    const bruto = new TextDecoder("latin1").decode(bytes.slice(0, 4096));
    const declarado =
      /<meta[^>]+charset\s*=\s*["']?([\w-]+)/i.exec(bruto)?.[1]?.toLowerCase() ?? "utf-8";

    let html;
    try {
      html = new TextDecoder(declarado).decode(bytes);
    } catch {
      html = new TextDecoder("utf-8").decode(bytes);
    }

    modalidade = modalidadeDoArquivo({ nome, texto: html, formato });
    if (modalidade === "RESERVA") previsoes = previsoesDaBenser(html);

    brutos = arrayEmbutido(html);
    origem = "catalogo embutido na pagina salva";
    imagensPorCodigo = imagensEmbutidas(html);

    // TERCEIRA EXCECAO a "arquivo nao usa rede" (22/10/2026): a pagina salva do portal da Benser traz um estoque
    // ANTIGO, que o portal troca pelo do Bling ao abrir. O Rise faz o mesmo. Falha e aviso: valem os do arquivo.
    // Ver benser-ao-vivo.js.
    if (brutos.length > 0) {
      try {
        const aoVivo = await estoqueAoVivoDaBenser(brutos, html, modalidade);
        if (aoVivo?.erro) {
          avisos.push(
            `Estoque ao vivo do portal Benser (${aoVivo.lista}) não lido: ${aoVivo.erro}. Valem os números do arquivo, que podem estar velhos.`,
          );
        } else if (aoVivo) {
          brutos = aoVivo.itens;
          const hora = horaDaLeitura(aoVivo.lidoEm);
          origem = `estoque e preço ao vivo do portal Benser (${aoVivo.lista}${hora ? `, ${hora}` : ""})`;
          avisos.push(
            `Estoque e preço lidos ao vivo do portal Benser${hora ? ` (${hora})` : ""}: ${aoVivo.estoqueMudou} estoque(s) e ${aoVivo.precoMudou} preço(s) diferentes do arquivo` +
              (aoVivo.zerouAusentes ? `; ${aoVivo.ausentes} item(ns) fora do portal ficaram com zero.` : "."),
          );
        }
      } catch (erro) {
        avisos.push(`Estoque ao vivo do portal Benser não lido: ${erro?.message ?? erro}. Valem os números do arquivo.`);
      }
    }

    if (brutos.length === 0) {
      brutos = linhasDeTabela(html);
      origem = "tabela da pagina salva";
    }

    // Ainda nada: pode ser a pagina de UM produto, e ai vale o normalizador.
    if (brutos.length === 0) {
      const { produtos } = normalizarPagina({
        html,
        url: "file://arquivo",
        fonte,
      });
      return { formato, produtos, avisos, origem: "pagina de produto salva" };
    }
  } else {
    avisos.push(`Formato não reconhecido: ${nome ?? "sem nome"}.`);
  }

  if (brutos.length > MAXIMO_PRODUTOS) {
    avisos.push(`O arquivo traz ${brutos.length} linhas; lendo as primeiras ${MAXIMO_PRODUTOS}.`);
    brutos = brutos.slice(0, MAXIMO_PRODUTOS);
  }

  const produtos = brutos
    .map((bruto) =>
      comoProduto(bruto, { fonte, origem, imagens: imagensPorCodigo, modalidade, previsoes }),
    )
    .filter(Boolean);

  // Lista em moeda estrangeira: tudo sai daqui em REAIS, em todo caminho (envio, teste e Atualizar dados). Quem chama passa
  // a cotacao e o fator do fornecedor; sem eles (o teste de um arquivo novo), o PTAX do dia e fator 1.
  if (produtos.some((produto) => produto.prices?.moeda)) {
    const { converterParaReais } = await import("./moeda");
    const usado = cambio?.cotacao
      ? cambio
      : { cotacao: await (await import("@/lib/cotacaoDoDia")).garantirCotacaoDoDia(), fator: cambio?.fator ?? 1 };
    for (const produto of produtos) if (produto.prices?.moeda) converterParaReais(produto, usado);
    if (usado.cotacao.origem !== "ptax") avisos.push("PTAX do Banco Central indisponível: preço convertido pela cotação fixa do sistema.");
  }

  return { formato, produtos, avisos, origem, modalidade, siteSugerido };
}

/**
 * Junta produtos vindos de listas diferentes do MESMO fornecedor.
 *
 * O caso e a Fortek: um arquivo de pronta entrega e outro de reserva, e o
 * mesmo item aparece nos dois com quantidades diferentes. Vira um produto so —
 * o codigo e a chave de acesso, e duas linhas com o mesmo codigo tornariam a
 * busca por codigo ambigua.
 *
 * O casamento e por codigo EXATO por padrao. `sufixoDeCarga` amplia isso para
 * o fornecedor cujo codigo carrega o lote no fim ("02-268-A" e o mesmo item que
 * "02-268"), e vem do registro em fornecedores.js — por fornecedor, medido, e
 * nunca como palpite geral: noutro catalogo o "-2" pode ser voltagem ou versao,
 * e juntar apagaria produto.
 *
 * @param {object[][]} listas
 * @param {object} [opcoes]
 * @param {RegExp} [opcoes.sufixoDeCarga]
 */
/**
 * Produto do SITE que nao esta na lista do fornecedor fica SEM ESTOQUE (pedido do dono em 05/11/2026, Nightech: "caso o
 * produto nao esteja na lista varrida deve constar como indisponivel"). A planilha e o que ele tem para vender hoje; o
 * site mostra o catalogo inteiro e diz "disponivel" em tudo, inclusive no que nao tem preco nem saldo na lista.
 *
 * `codigosDaLista` sao os codigos lidos da lista. Produto sem codigo nao e julgado. Muta e devolve.
 */
export function esgotarForaDaLista(produtos, codigosDaLista) {
  const naLista = new Set([...codigosDaLista].map((codigo) => String(codigo)));
  for (const produto of produtos) {
    if (!produto.code || produto.code === "N/A" || naLista.has(String(produto.code))) continue;
    produto.stock = { ...(produto.stock ?? {}), quantity: 0, status: "OUT_OF_STOCK" };
    produto.origens = { ...(produto.origens ?? {}), quantidade: "fora da lista do fornecedor: sem estoque" };
  }
  return produtos;
}

export function juntarListas(listas, { sufixoDeCarga } = {}) {
  // A chave de agrupamento: o codigo, sem o sufixo de carga quando o
  // fornecedor tem essa regra declarada.
  const chaveDe = (codigo) =>
    sufixoDeCarga ? String(codigo).replace(sufixoDeCarga, "") : String(codigo);

  const porChave = new Map();
  const juntos = [];

  for (const produto of listas.flat()) {
    if (!produto.code || produto.code === "N/A") {
      juntos.push(produto);
      continue;
    }

    const chave = chaveDe(produto.code);
    const existente = porChave.get(chave);

    if (!existente) {
      juntos.push(produto);
      porChave.set(chave, produto);
      continue;
    }

    // A regra de mesclagem mora em mesclar.js, compartilhada com a tela: a
    // juncao de site com planilha usa exatamente a mesma.
    mesclarNoExistente(existente, produto);
  }

  return juntos;
}
