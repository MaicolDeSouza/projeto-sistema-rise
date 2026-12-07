/**
 * Mercado Livre FALSO para os testes da fase 2 do canal ML (plano de 08/10/2026).
 *
 * Nao e um servidor: e um objeto em memoria com o mesmo contrato do `clienteML()`
 * (`get`, `usuarioId`), porque as leituras de `src/lib/canaisDeVenda/ml/leitura.js` recebem o
 * cliente por parametro. Testa a mesma logica sem rede, sem token e sem banco. Por isso este
 * arquivo NAO importa nada de `src/`.
 *
 * Responde, no formato do `requisitar` (`{ ok, status, duracaoMs, dados }`), aos endpoints de
 * leitura da fase 2, com os formatos medidos na investigacao de 03/10/2026
 * (`docs/superpowers/investigacoes/2026-10-01-ml-bling-para-fases-2-e-3.md`, A1 a A5):
 *
 *   GET /users/me                                  GET /sites/MLB/domain_discovery/search?q=
 *   GET /categories/{id}                           GET /categories/{id}/attributes
 *   GET /sites/MLB/listing_prices                  GET /users/{id}/shipping_options/free
 *   GET /trends/MLB/{id}                           GET /items/{id}
 *   GET /products/search?q=                        GET /products/{id}
 *   GET /products/{id}/items                       GET /users/{id}  (concorrentes pelo catalogo, 21/10/2026)
 *
 * E as escritas da fase 3 (publicar): POST /items/validate, POST /pictures/items/upload,
 * POST /items, POST /items/{id}/description e PUT /items/{id}. Escrita sem `exigirEscrita(codigo)`
 * aceita antes LANCA, como no Bling falso. Opcoes: `codigosLiberados`, `falhas` (uma vez cada:
 * `{ metodo, caminho (prefixo), status, dados?, lancar? }`), `ignorarPausado` e `validacao`.
 *
 * Nota fiscal pelo emissor do ML (conferencia, entrega 3, 07/12/2026): POST /users/{id}/invoices/orders com { orders: [ids] } cria
 * uma fatura por pedido (status `opcoes.statusDaNotaEmitida`, "authorized" por padrao) e o GET /users/{id}/invoices/orders/{pedido}
 * seguinte a devolve; antes, 404. O contrato real do POST NUNCA foi medido: o corpo e a resposta aqui sao os da documentacao.
 * Falhas programaveis como nas outras rotas (`falhas`, exposta no retorno para o teste empilhar), e na leitura (`metodo: "GET"`
 * com `/invoices` no caminho). Uma 2a emissao do mesmo pedido cria uma 2a fatura (o teste conta `faturas`: nota em dobro aparece).
 *
 * Promocao do vendedor (Central de promocoes, 04/12/2026): GET/POST/DELETE /seller-promotions/items/{MLB}. A recusa de
 * menos de 5% abaixo do preco e o 400 que o ML da (regra da spec); o formato das datas (-03:00) ainda NAO foi medido ao vivo.
 * A promocao nunca muda o `price` do item: o ML mostra o riscado sozinho. Leituras do espelho: GET /seller-promotions/users/{id}
 * (`opcoes.campanhas`) e GET /seller-promotions/promotions/{id}/items (`opcoes.candidatosDeCampanha`, por id da campanha).
 *
 * Caminho que ele nao conhece LANCA um erro: e erro do teste ou do falso, e esconder isso
 * atras de um 404 faria o teste passar sem provar nada.
 */

const USUARIO_PADRAO = "212386247";

// Atributos crus de MLB99779, na forma de `/categories/{id}/attributes` (A2). A ordem e
// misturada de proposito: quem normaliza e que poe obrigatorios e condicionais na frente.
const ATRIBUTOS_DA_PLACA = [
  {
    id: "MICROCONTROLLER",
    name: "Microcontrolador",
    tags: {},
    value_type: "list",
    values: [
      { id: "9001", name: "ATmega328P" },
      { id: "9002", name: "ATmega2560" },
    ],
  },
  { id: "BRAND", name: "Marca", tags: { required: true, catalog_required: true }, value_type: "string" },
  {
    id: "GTIN",
    name: "Código universal de produto",
    tags: { multivalued: true, variation_attribute: true, conditional_required: true },
    value_type: "string",
    hint: "Pode ser um EAN, UPC ou outro GTIN",
  },
  { id: "PACKAGE_HEIGHT", name: "Altura da embalagem", tags: { hidden: true, read_only: true }, value_type: "number_unit" },
  { id: "MODEL", name: "Modelo", tags: { required: true, catalog_required: true }, value_type: "string" },
  { id: "SELLER_SKU", name: "SKU", tags: { hidden: true, variation_attribute: true }, value_type: "string" },
  {
    id: "EMPTY_GTIN_REASON",
    name: "Motivo de GTIN vazio",
    tags: { hidden: true, variation_attribute: true, conditional_required: true },
    value_type: "list",
    values: [
      { id: "17055158", name: "O produto é uma peça artesanal" },
      { id: "17055159", name: "O produto é um kit ou pack" },
      { id: "17055160", name: "O produto não tem código cadastrado" },
      { id: "17055161", name: "Outro motivo" },
    ],
  },
  {
    id: "INCLUDES_USB_CABLE",
    name: "Inclui cabo USB",
    tags: {},
    value_type: "boolean",
    values: [
      { id: "242085", name: "Sim" },
      { id: "242084", name: "Não" },
    ],
  },
  {
    id: "OPERATING_VOLTAGE",
    name: "Tensão de operação",
    tags: {},
    value_type: "number_unit",
    allowed_units: [{ id: "V", name: "V" }],
    hint: "Ex.: 5 V",
  },
  { id: "SELLER_PACKAGE_WEIGHT", name: "Peso do pacote", tags: { hidden: true }, value_type: "number_unit", allowed_units: [{ id: "g", name: "g" }] },
  { id: "IS_KIT", name: "É kit", tags: { hidden: true }, value_type: "boolean", values: [{ id: "242085", name: "Sim" }, { id: "242084", name: "Não" }] },
];

export const CATEGORIAS_PADRAO = {
  MLB99779: {
    nome: "Placas de Microcontroladores",
    caminho: ["Eletrônicos, Áudio e Vídeo", "Componentes Eletrônicos", "Placas de Microcontroladores"],
    dominio: { id: "MLB-MICROCONTROLLER_BOARDS", nome: "Placas de microcontroladores" },
    folha: true,
    limiteTitulo: 60,
    maxFotos: 12,
    atributos: ATRIBUTOS_DA_PLACA,
  },
  MLB1648: {
    nome: "Informática",
    caminho: ["Informática"],
    dominio: { id: "MLB-COMPUTERS", nome: "Informática" },
    folha: false,
    limiteTitulo: 60,
    maxFotos: 12,
    atributos: [],
  },
};

// Os primeiros termos sao os observados em MLB99779 (A5); o resto completa os 40 da resposta real.
const TENDENCIAS_DA_PLACA = [
  "raspberry pi",
  "raspberry pi 4",
  "raspberry pi 5",
  "cardputer m5stack",
  "arduino uno",
  "kit arduino",
  "digispark",
  "arduino",
  ...Array.from({ length: 32 }, (_, indice) => `termo ${indice + 9}`),
];

const PADROES = {
  categorias: CATEGORIAS_PADRAO,
  descoberta: { "placa uno r3 ch340": ["MLB99779"] },
  // Classico 13% e Premium 18% (A3). Tarifa fixa so em Flex e ME1, abaixo do limite (TH).
  taxas: { percentualPorTipo: { gold_special: 13, gold_pro: 18 }, tarifaFixaPorLogistica: { self_service: 6.65, default: 6.65 }, limiteTH: 79 },
  // `listCostSemGratis`: o que o ML devolve com `free_shipping=false` (abaixo de R$ 79 e o que cobra do vendedor;
  // medido em 22/10/2026: 6,85 contra 12,95 com frete gratis).
  frete: { listCost: 8.15, listCostSemGratis: 6.85, billableWeight: 300 },
  tendencias: { MLB99779: TENDENCIAS_DA_PLACA },
  usuarioId: USUARIO_PADRAO,
};

const NOMES_DOS_TIPOS = { gold_special: "Clássico", gold_pro: "Premium" };

// Catalogo do 100101 como medido em 21/10/2026 (spec 2026-10-21-concorrentes-ml-catalogo-design.md, secao 2): 9 anuncios
// na ordem do ML, com o nosso (seller 212386247) em 4o. O MLB60092501 e um catalogo sem anuncios (404 em /items).
// `category_id` vem em cada anuncio do catalogo (medido em 22/10/2026): e a reserva da sugestao de categoria.
const anuncio = (item_id, seller_id, price, listing_type_id = "gold_special") => ({
  item_id, seller_id, price, original_price: null, listing_type_id, condition: "new", category_id: "MLB99779",
  shipping: { free_shipping: false, logistic_type: "xd_drop_off" },
});
const CATALOGOS_PADRAO = {
  MLB44072268: {
    nome: "Cabo USB compatível com placa de desenvolvimento Arduino Uno R3 ATmega328p Ch340",
    busca: "Placa Uno R3 CH340",
    dominio: "MLB-MICROCONTROLLER_BOARDS",
    fotos: ["https://http2.mlstatic.com/D_NQ_NP_822833-MLA95115011429_102025-F.jpg"],
    atributos: [
      { id: "MICROCONTROLLER", name: "Microcontrolador", value_name: "ATmega328P" },
      { id: "BRAND", name: "Marca", value_name: "Deirolab" },
      { id: "MODEL", name: "Modelo", value_name: "UNO R3 CH340" },
    ],
    itens: [
      anuncio("MLB5229650730", 141686451, 39.54),
      anuncio("MLB5434866561", 141686451, 39.54),
      anuncio("MLB4027538033", 632377333, 42.99),
      anuncio("MLB4191686159", 212386247, 49.9),
      anuncio("MLB5384989142", 23631289, 49.9),
      anuncio("MLB4790111510", 440060895, 55.8, "gold_pro"),
      anuncio("MLB4885507804", 710285816, 55.8, "gold_pro"),
      anuncio("MLB5202599258", 1005224757, 55.8, "gold_pro"),
      anuncio("MLB5000000001", 23631289, 58.9),
    ],
  },
  MLB60092501: { nome: "Kit de robótica sem anúncios abertos", dominio: "MLB-MICROCONTROLLER_BOARDS", fotos: [], atributos: [], itens: [] },
};
const VENDEDORES_PADRAO = {
  141686451: { nickname: "ARDU_ROBÓTICA EIRELI", level_id: "5_green", power_seller_status: "gold", total: 10343, city: "Juiz de Fora" },
  632377333: { nickname: "REIDOS ESPECIFICOS", level_id: "3_yellow", power_seller_status: null, total: 7924, city: "Curitiba" },
  23631289: { nickname: "LOJA DO MEIO", level_id: "4_light_green", power_seller_status: "silver", total: 2100, city: "Campinas" },
  440060895: { nickname: "PREMIUM UM", level_id: "5_green", power_seller_status: "platinum", total: 50000, city: "São Paulo" },
  710285816: { nickname: "PREMIUM DOIS", level_id: "5_green", power_seller_status: null, total: 1200, city: "Recife" },
  1005224757: { nickname: "PREMIUM TRES", level_id: "2_orange", power_seller_status: null, total: 40, city: "Natal" },
};

function resposta(status, dados) {
  return { ok: status >= 200 && status < 300, status, duracaoMs: 0, dados };
}

const naoAchou = (mensagem) => resposta(404, { message: mensagem, error: "not_found", status: 404 });
const duasCasas = (valor) => Math.round(valor * 100) / 100;

/// "/a?b=1" + { c: 2 } -> { rota: "/a", params: { b: "1", c: 2 } }. Valor vazio nao vai, como no cliente real.
function separar(caminho, params) {
  const texto = String(caminho);
  const indice = texto.indexOf("?");
  const rota = indice === -1 ? texto : texto.slice(0, indice);
  const juntos = {};
  if (indice !== -1) {
    for (const [chave, valor] of new URLSearchParams(texto.slice(indice + 1))) juntos[chave] = valor;
  }
  for (const [chave, valor] of Object.entries(params ?? {})) {
    if (valor !== undefined && valor !== null && valor !== "") juntos[chave] = valor;
  }
  return { rota, params: juntos };
}

/**
 * @param {object} [opcoes] cada chave mescla SOBRE o padrao (passar so `descoberta` mantem as
 *   categorias, as taxas e as tendencias padrao).
 */
export function criarMLFalso(opcoes = {}) {
  let leiturasDaRecomendacao = 0;
  const recomendacaoVaziaAgora = () =>
    opcoes.recomendacaoVazia === true || (typeof opcoes.recomendacaoVazia === "number" && leiturasDaRecomendacao++ < opcoes.recomendacaoVazia);
  const estado = structuredClone({
    categorias: { ...PADROES.categorias, ...(opcoes.categorias ?? {}) },
    descoberta: { ...PADROES.descoberta, ...(opcoes.descoberta ?? {}) },
    taxas: {
      ...PADROES.taxas,
      ...(opcoes.taxas ?? {}),
      percentualPorTipo: { ...PADROES.taxas.percentualPorTipo, ...(opcoes.taxas?.percentualPorTipo ?? {}) },
      tarifaFixaPorLogistica: { ...PADROES.taxas.tarifaFixaPorLogistica, ...(opcoes.taxas?.tarifaFixaPorLogistica ?? {}) },
    },
    frete: { ...PADROES.frete, ...(opcoes.frete ?? {}) },
    tendencias: { ...PADROES.tendencias, ...(opcoes.tendencias ?? {}) },
    usuarioId: String(opcoes.usuarioId ?? PADROES.usuarioId),
    catalogos: { ...CATALOGOS_PADRAO, ...(opcoes.catalogos ?? {}) },
    vendedores: { ...VENDEDORES_PADRAO, ...(opcoes.vendedores ?? {}) },
    // Os anuncios do vendedor por SKU, para `/users/{id}/items/search?seller_sku=` e o `/items/{id}` deles.
    meusItens: opcoes.meusItens ?? {},
    // Anuncios antigos que so tem o `seller_custom_field` (sem o atributo SELLER_SKU): so a busca `sku=` os acha, nao a
    // `seller_sku=` (medido no MLB5298650152 do 100202 em 09/11/2026).
    porCustomField: opcoes.porCustomField ?? {},
    // As infracoes de moderacao por MLB (`/moderations/infractions/{vendedor}?related_item_id=`, medido em 09/11/2026 no
    // MLB5310914312: `{ infractions: [{ reason, remedy, date_created, ... }] }`).
    infracoes: opcoes.infracoes ?? {},
    // Os mais vendidos por categoria (`/highlights`, 23/10/2026): { MLB99779: [{ id, type, position }] }.
    destaques: opcoes.destaques ?? {},
  });
  const chamadas = [];

  function descobrir(params) {
    const termo = String(params.q ?? "").trim().toLowerCase();
    const ids = estado.descoberta[termo] ?? [];
    return resposta(
      200,
      ids
        .filter((id) => estado.categorias[id])
        .map((id) => {
          const categoria = estado.categorias[id];
          return { domain_id: categoria.dominio.id, domain_name: categoria.dominio.nome, category_id: id, category_name: categoria.nome, attributes: [] };
        }),
    );
  }

  function lerCategoria(id) {
    const categoria = estado.categorias[id];
    if (!categoria) return naoAchou(`Category ${id} not found`);
    return resposta(200, {
      id,
      name: categoria.nome,
      path_from_root: categoria.caminho.map((nome, indice) => ({ id: `${id}-${indice}`, name: nome })),
      children_categories: categoria.folha ? [] : [{ id: `${id}1`, name: "Subcategoria", total_items_in_this_category: 1 }],
      settings: {
        max_title_length: categoria.limiteTitulo,
        max_pictures_per_item: categoria.maxFotos,
        item_conditions: ["not_specified", "used", "new"],
        listing_allowed: categoria.folha,
      },
    });
  }

  function tarifa(params) {
    const preco = Number(params.price);
    const { percentualPorTipo, tarifaFixaPorLogistica, limiteTH } = estado.taxas;
    const umTipo = (tipo) => {
      const percentual = percentualPorTipo[tipo] ?? 0;
      const fixa = preco < limiteTH ? (tarifaFixaPorLogistica[params.logistic_type] ?? 0) : 0;
      return {
        listing_type_id: tipo,
        listing_type_name: NOMES_DOS_TIPOS[tipo] ?? tipo,
        sale_fee_amount: duasCasas((preco * percentual) / 100 + fixa),
        sale_fee_details: { percentage_fee: percentual, fixed_fee: fixa, gross_amount: duasCasas((preco * percentual) / 100) },
        listing_fee_amount: 0,
        currency_id: "BRL",
      };
    };
    if (!(preco > 0)) return resposta(400, { message: "price is required", error: "bad_request", status: 400 });
    return resposta(200, params.listing_type_id ? umTipo(params.listing_type_id) : Object.keys(percentualPorTipo).map(umTipo));
  }

  function frete(usuario, params) {
    if (usuario !== estado.usuarioId) return resposta(403, { message: "forbidden", error: "forbidden", status: 403 });
    if (!/^\d+x\d+x\d+,\d+$/.test(String(params.dimensions ?? ""))) {
      return resposta(400, { message: "invalid dimensions", error: "bad_request", status: 400 });
    }
    return resposta(200, {
      coverage: {
        all_country: {
          list_cost: String(params.free_shipping) === "false" ? estado.frete.listCostSemGratis : estado.frete.listCost,
          currency_id: "BRL",
          billable_weight: estado.frete.billableWeight,
          free_shipping_by_meli: true,
        },
      },
    });
  }

  function tendencias(id) {
    const termos = estado.tendencias[id];
    if (!termos) return naoAchou(`Trends for ${id} not found`);
    return resposta(
      200,
      termos.map((keyword) => ({ keyword, url: `https://lista.mercadolivre.com.br/${keyword.replace(/\s+/g, "-")}` })),
    );
  }

  // ---- Escrita (fase 3) ----
  const codigosLiberados = (opcoes.codigosLiberados ?? []).map((codigo) => String(codigo).trim().toLowerCase());
  const falhas = (opcoes.falhas ?? []).map((falha) => ({ ...falha, usada: false }));
  const itens = new Map();
  const fotos = [];
  const escritas = [];
  let escritaLiberada = false;
  let contador = 2000000001;

  /// O mesmo recado da trava real (`exigirCodigoLiberado`), para o teste conferir o texto.
  function exigirEscrita(codigo) {
    const procurado = String(codigo ?? "").trim().toLowerCase();
    if (codigosLiberados.length > 0 && !codigosLiberados.includes(procurado)) {
      throw new Error(
        `Escrita bloqueada: o código ${codigo} não está na lista de códigos liberados (ML_PUBLICACAO_CODIGOS no .env). Nenhum dado foi enviado.`,
      );
    }
    escritaLiberada = true;
  }

  // Toda escrita passa aqui: sem exigirEscrita antes, LANCA (a publicacao tem que conferir as travas
  // antes de escrever); depois, a primeira falha programada que casar responde no lugar da rota.
  function antesDeEscrever(metodo, rota, corpo, headers = null) {
    if (!escritaLiberada) throw new Error(`ML falso: ${metodo} ${rota} sem exigirEscrita(codigo) antes.`);
    // `headers` so entra no registro quando veio: os testes antigos comparam a escrita inteira.
    escritas.push({ metodo, caminho: rota, corpo: structuredClone(corpo ?? null), ...(headers ? { headers: structuredClone(headers) } : {}) });
    // `exato: true` casa so o caminho inteiro: "/items" por prefixo pegaria tambem "/items/validate".
    const casa = (item) => (item.exato ? rota === item.caminho : rota.startsWith(item.caminho));
    const falha = falhas.find((item) => !item.usada && item.metodo === metodo && casa(item));
    if (!falha) return null;
    falha.usada = true;
    if (falha.lancar) throw new Error("fetch failed (falha programada no ML falso)");
    return resposta(falha.status, falha.dados ?? { message: "falha programada", error: "erro", status: falha.status, cause: [] });
  }

  // ---- Dados fiscais (05/11/2026): o SKU com os dados e o vinculo SKU -> anuncio, nos formatos medidos na conta ----
  // As promocoes do vendedor por MLB: [{ id, type, status, price, start_date, finish_date }] (`opcoes.promocoes` semeia).
  const promocoes = new Map(Object.entries(structuredClone(opcoes.promocoes ?? {})));
  let contadorDePromocao = 1;
  // As campanhas da conta (`/seller-promotions/users/{id}`) e, por id de campanha, os itens que o ML lista nela.
  const campanhasDaConta = structuredClone(opcoes.campanhas ?? []);
  const candidatosDeCampanha = new Map(Object.entries(structuredClone(opcoes.candidatosDeCampanha ?? {})));
  const fiscais = new Map(Object.entries(structuredClone(opcoes.fiscais ?? {})));
  const ligacoes = new Map(Object.entries(opcoes.ligacoesFiscais ?? {}));
  const todosMeus = () => [...Object.values(estado.meusItens).flat(), ...Object.values(estado.porCustomField).flat()];
  const existeItem = (id) => itens.has(id) || todosMeus().some((item) => item.id === id);
  const acharItem = (id) => itens.get(id) ?? todosMeus().find((item) => item.id === id) ?? null;

  function rotasFiscaisGet(rota) {
    let partes = rota.match(/^\/items\/fiscal_information\/([^/]+)$/);
    if (partes) {
      const sku = decodeURIComponent(partes[1]);
      return fiscais.has(sku) ? resposta(200, { seller_id: estado.usuarioId, ...structuredClone(fiscais.get(sku)) }) : resposta(404, { error_code: "not_found", message: `Sku not found by sku: ${sku} and caller.id: ${estado.usuarioId}` });
    }
    partes = rota.match(/^\/items\/([^/]+)\/fiscal_information\/detail$/);
    if (partes) {
      const sku = ligacoes.get(partes[1]);
      return sku && fiscais.has(sku) ? resposta(200, { item_id: partes[1], seller_id: estado.usuarioId, sku: structuredClone(fiscais.get(sku)) }) : resposta(404, { error_code: "not_found", message: "Item not found." });
    }
    partes = rota.match(/^\/can_invoice\/items\/([^/]+)$/);
    if (partes) return resposta(200, { item_id: partes[1], seller_id: estado.usuarioId, variation_id: "", status: Boolean(ligacoes.get(partes[1]) && fiscais.has(ligacoes.get(partes[1]))) });
    return null;
  }

  function erroFiscal(campo, mensagem, codigo) {
    return resposta(400, { message: "Many errors. 1 embedded errors, see errorlist property for details", error_code: "json_validation_error", fields: [{ field: campo, message: mensagem, error_code: codigo }] });
  }

  function gravarFiscal(sku, corpo) {
    if (corpo?.type === "bundle") {
      const falta = (corpo.bundle ?? []).find((peca) => !fiscais.has(peca.sku));
      if (falta) return erroFiscal("bundle", `Sku ${falta.sku} not found.`, "10086");
      fiscais.set(sku, { ...structuredClone(corpo), sku });
      return null;
    }
    if (!/^\d{8}$/.test(String(corpo?.tax_information?.ncm ?? ""))) return erroFiscal("tax_information.ncm", "tax_information.ncm is required.", "10027");
    fiscais.set(sku, { ...structuredClone(corpo), sku, register_type: corpo.register_type ?? "final" });
    return null;
  }

  async function post(caminho, corpo, { headers } = {}) {
    const { rota } = separar(caminho);
    const falhou = antesDeEscrever("POST", rota, corpo, headers);
    if (falhou) return falhou;

    // ---- Nota fiscal pelo emissor do ML (07/12/2026): cria a fatura de cada pedido, e o GET seguinte a devolve ----
    const emissao = rota.match(/^\/users\/(\d+)\/invoices\/orders$/);
    if (emissao) {
      if (emissao[1] !== estado.usuarioId) return resposta(403, { message: "forbidden", error: "forbidden", status: 403 });
      const pedidosDaNota = Array.isArray(corpo?.orders) ? corpo.orders.map((id) => Number(id)) : [];
      if (pedidosDaNota.length === 0 || pedidosDaNota.some((id) => !Number.isSafeInteger(id) || id <= 0)) {
        return resposta(400, { message: "orders e obrigatorio", error_code: "invalid_orders", status: 400 });
      }
      const criadas = pedidosDaNota.map((pedido) => {
        contadorDeFaturas += 1;
        const numero = 5000 + contadorDeFaturas;
        const nova = {
          id: 9000 + contadorDeFaturas,
          user_id: Number(estado.usuarioId),
          order_id: pedido,
          status: opcoes.statusDaNotaEmitida ?? "authorized",
          invoice_number: String(numero),
          invoice_series: "1",
          invoice_key: String(numero).padStart(44, "4"),
          issued_date: "2026-12-07T10:00:00.000-03:00",
          pdf_url: `/users/${estado.usuarioId}/invoices/documents/pdf/${9000 + contadorDeFaturas}/authorized`,
          xml_url: `/users/${estado.usuarioId}/invoices/documents/xml/${9000 + contadorDeFaturas}/authorized`,
        };
        faturas.push(nova);
        return nova;
      });
      return resposta(201, structuredClone(criadas[0]));
    }

    // ---- Precos de atacado (08/11/2026), nos formatos medidos na conta ----
    // A recomendacao so calcula: 0,82/2,62/5,5/9,86/12,27 para 2/3/5/10/20 (o 100101 a R$ 45,90); outra quantidade, 0.
    if (rota === "/prices-per-quantity/v1/recommendations") {
      if (!existeItem(corpo?.item_id)) return naoAchou(`Item ${corpo?.item_id} not found`);
      const tabela = { 2: 0.82, 3: 2.62, 5: 5.5, 10: 9.86, 20: 12.27 };
      return resposta(200, {
        item_id: corpo.item_id,
        // O formato real (medido em 08/11/2026 no 100101): o % vem em `discount.percentage`, junto de `amount`, `profit` e `shipping`.
        // `recomendacaoVazia`: true = nunca sugere (anuncio sem frete gratis); um numero N = as N primeiras leituras voltam
        // vazias e depois vem a sugestao (o item recem-criado, medido no Premium do kit do 120920 em 09/11/2026).
        recommendations: recomendacaoVaziaAgora()
          ? []
          : (corpo?.range_item_quantities ?? []).map((quantity) => {
              const percentage = tabela[quantity] ?? 0;
              const preco = Number(corpo?.price?.standard_amount ?? 0);
              const amount = Math.round(preco * (1 - percentage / 100) * 100) / 100;
              return { is_incoherent_quantity: false, quantity, amount, discount: { amount: Math.round((preco - amount) * 100) / 100, percentage } };
            }),
      });
    }
    // Grava as faixas: exige o `X-Version` igual ao do item (409 se velho) e recusa % abaixo do recomendado (400).
    const pxq = rota.match(/^\/items\/([^/]+)\/prices\/price-per-quantity$/);
    if (pxq) {
      const item = acharItem(pxq[1]);
      if (!item) return naoAchou(`Item ${pxq[1]} not found`);
      // `recusarAtacado`: o ML recusa a gravacao (teste do Publicar, que nao pode cair por causa do atacado).
      if (opcoes.recusarAtacado) {
        return resposta(400, { message: "Item is not eligible for price per quantity", error: "bad_request", status: 400, cause: [] });
      }
      const versao = headers?.["X-Version"] ?? headers?.["x-version"];
      if (String(versao ?? "") !== String(item.version ?? "1")) {
        return resposta(409, { message: "Item version conflict", error: "conflict", status: 409, cause: [] });
      }
      const tabela = { 2: 0.82, 3: 2.62, 5: 5.5, 10: 9.86, 20: 12.27 };
      const faixas = corpo?.price_per_quantity ?? [];
      const abaixo = faixas.find((f) => Number(f.percentage) < (tabela[Number(f.conditions?.min_purchase_unit)] ?? 0));
      if (abaixo) return resposta(400, { message: "Amount above recommended", error: "bad_request", status: 400, cause: [] });
      item.price_per_quantity = faixas.map((f, indice) => ({ id: `pxq${indice + 1}`, ...structuredClone(f) }));
      // Cada gravacao sobe a versao, como no ML (o envio seguinte precisa reler).
      item.version = String(Number(item.version ?? "1") + 1);
      return resposta(200, { id: item.id, price_per_quantity: structuredClone(item.price_per_quantity) });
    }

    if (rota === "/items/fiscal_information") {
      if (fiscais.has(corpo?.sku)) return resposta(400, { message: `Sku ${corpo.sku} already exists`, error_code: "10085" });
      const erro = gravarFiscal(corpo?.sku, corpo);
      return erro ?? resposta(201, { seller_id: estado.usuarioId, ...structuredClone(fiscais.get(corpo.sku)) });
    }
    if (rota === "/items/fiscal_information/items") {
      if (!existeItem(corpo?.item_id)) return resposta(404, { message: "Item not found or does not belong to this seller.", error_code: "10095" });
      if (!fiscais.has(corpo?.sku)) return resposta(400, { message: `Sku not found by sku: ${corpo?.sku} and caller.id: ${estado.usuarioId}`, error_code: "10086" });
      ligacoes.set(corpo.item_id, corpo.sku);
      return resposta(201, { sku: corpo.sku, item_id: corpo.item_id, variation_id: corpo.variation_id ?? "", status: "active" });
    }

    const dePromocao = rota.match(/^\/seller-promotions\/items\/([^/]+)$/);
    if (dePromocao) {
      const mlb = decodeURIComponent(dePromocao[1]);
      const item = acharItem(mlb);
      if (!item) return naoAchou(`Item ${mlb} not found`);
      const recusa = (mensagem) => resposta(400, { message: mensagem, error: "bad_request", status: 400, cause: [] });
      const preco = Number(corpo?.deal_price);
      if (!(preco > 0)) return recusa("deal_price is required");
      if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}-03:00$/.test(String(corpo?.start_date ?? "")) || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}-03:00$/.test(String(corpo?.finish_date ?? ""))) {
        return recusa("invalid date format");
      }
      // A regra da spec: pelo menos 5% abaixo do preco do anuncio.
      if (preco > Math.round(Number(item.price) * 95) / 100) return recusa(`deal_price must be at least 5% below the item price (${item.price})`);
      const lista = promocoes.get(mlb) ?? [];
      if (lista.some((p) => p.type === corpo.promotion_type && ["started", "pending"].includes(p.status))) return recusa("item already has an active promotion of this type");
      // `normalizarDatas(corpo)` e `promocaoSemId`: o ML pode devolver as datas ajustadas (inicio no passado, fim no fim do dia) e
      // nao devolver id; o formato real nao foi medido, entao o teste cobre as variantes.
      const datas = opcoes.normalizarDatas?.(corpo) ?? {};
      lista.push({ ...(opcoes.promocaoSemId ? {} : { id: `P-${contadorDePromocao++}` }), type: corpo.promotion_type, status: "started", price: preco, original_price: item.price, start_date: datas.start_date ?? corpo.start_date, finish_date: datas.finish_date ?? corpo.finish_date });
      promocoes.set(mlb, lista);
      return resposta(200, structuredClone(lista.at(-1)));
    }

    if (rota === "/items/validate") {
      return opcoes.validacao ? resposta(opcoes.validacao.status, structuredClone(opcoes.validacao.dados)) : resposta(204, null);
    }
    if (rota === "/items") {
      // No modelo User Products o ML recusa `title`: ele gera o titulo a partir do family_name.
      if (corpo && "title" in corpo) {
        return resposta(400, {
          message: "title is not allowed for user products",
          error: "validation_error",
          status: 400,
          cause: [{ type: "error", code: "item.title.not_modifiable", message: "title is not allowed" }],
        });
      }
      const id = `MLB${contador++}`;
      const item = {
        id,
        status: corpo?.status === "paused" && !opcoes.ignorarPausado ? "paused" : "active",
        family_name: corpo?.family_name ?? null,
        title: corpo?.family_name ?? null,
        price: corpo?.price ?? null,
        category_id: corpo?.category_id ?? null,
        pictures: structuredClone(corpo?.pictures ?? []),
        permalink: `https://produto.mercadolivre.com.br/${id.replace("MLB", "MLB-")}-anuncio-_JM`,
        descricao: null,
        // A versao do item (header x-version de GET /items/{id}/prices no ML real), que o atacado exige no X-Version.
        version: "1",
      };
      itens.set(id, item);
      return resposta(201, structuredClone(item));
    }
    const partes = rota.match(/^\/items\/([^/]+)\/description$/);
    if (partes) {
      const item = itens.get(partes[1]);
      if (!item) return naoAchou(`Item ${partes[1]} not found`);
      item.descricao = corpo?.plain_text ?? null;
      return resposta(201, { text: "", plain_text: item.descricao });
    }
    throw new Error(`ML falso: POST ${rota} nao suportado`);
  }

  async function put(caminho, corpo) {
    const { rota } = separar(caminho);
    const falhou = antesDeEscrever("PUT", rota, corpo);
    if (falhou) return falhou;
    const doFiscal = rota.match(/^\/items\/fiscal_information\/([^/]+)$/);
    if (doFiscal) {
      const sku = decodeURIComponent(doFiscal[1]);
      if (!fiscais.has(sku)) return resposta(404, { message: `Sku not found by sku: ${sku}`, error_code: "404 NOT_FOUND" });
      const erro = gravarFiscal(sku, corpo);
      return erro ?? resposta(200, { seller_id: estado.usuarioId, ...structuredClone(fiscais.get(sku)) });
    }
    // A descricao de um anuncio ja publicado (o "Enviar mudancas ao ML", spec 2026-10-24).
    const daDescricao = rota.match(/^\/items\/([^/]+)\/description$/);
    if (daDescricao) {
      const item = acharItem(daDescricao[1]);
      if (!item) return naoAchou(`Item ${daDescricao[1]} not found`);
      item.descricao = corpo?.plain_text ?? null;
      return resposta(200, { text: "", plain_text: item.descricao });
    }
    const partes = rota.match(/^\/items\/([^/]+)$/);
    if (!partes) throw new Error(`ML falso: PUT ${rota} nao suportado`);
    // Tambem os anuncios antigos do vendedor (`meusItens`): o "igualar preco" dos outros anuncios do SKU (05/11/2026).
    const item = itens.get(partes[1]) ?? Object.values(estado.meusItens).flat().find((antigo) => antigo.id === partes[1]);
    // `recusarApagar` (09/11/2026): o ML que nao deixa apagar o anuncio (o com venda nunca foi medido).
    if (opcoes.recusarApagar && corpo?.deleted !== undefined) {
      return resposta(400, { message: "Item cannot be deleted", error: "bad_request", status: 400, cause: [] });
    }
    if (!item) return naoAchou(`Item ${partes[1]} not found`);
    // `sale_terms` e JUNTADO quando o item ja tem termos, como no ML real (medido em 06/12/2026 no MLB1899163327): termo
    // ausente do PUT fica e termo com `value_name` nulo sai. Item sem termos guarda o que foi enviado, como sempre.
    const { sale_terms: termosEnviados, ...resto } = corpo ?? {};
    Object.assign(item, resto);
    if (Array.isArray(termosEnviados)) {
      if (Array.isArray(item.sale_terms) && item.sale_terms.length > 0) {
        const porId = new Map(item.sale_terms.map((termo) => [termo.id, termo]));
        for (const termo of termosEnviados) {
          if (termo?.value_name === null || termo?.value_name === undefined) porId.delete(termo.id);
          else porId.set(termo.id, structuredClone(termo));
        }
        item.sale_terms = [...porId.values()];
      } else {
        item.sale_terms = structuredClone(termosEnviados);
      }
    }
    // `regrasDeAtributo` ({ UNITS_PER_PACK: "1" }): a regra de negocio do ML (medida em 09/11/2026 no MLB5340689634): responde
    // 200 com o aviso em `warnings` e depois troca o valor pelo exigido (aqui, na hora).
    const regras = opcoes.regrasDeAtributo ?? {};
    const avisos = [];
    for (const atributo of Array.isArray(corpo?.attributes) ? corpo.attributes : []) {
      const exigido = regras[atributo?.id];
      if (exigido === undefined || String(atributo.value_name) === String(exigido)) continue;
      avisos.push({ department: "structured-data", cause_id: 2510, code: "update.item.attribute.business_conditional.value_name", message: `Attribute [${atributo.id}] to be modified - values [(null,${atributo.value_name})] should be [(null,${exigido})]`, references: ["item.attributes[0].values"] });
      atributo.value_name = String(exigido);
    }
    return resposta(200, { ...structuredClone(item), ...(avisos.length ? { warnings: avisos } : {}) });
  }

  /// DELETE /seller-promotions/items/{MLB}?promotion_type=: tira a promocao ativa do tipo. Sem ela, 404 (como o ML).
  async function apagar(caminho, params) {
    const pedido = separar(caminho, params);
    const falhou = antesDeEscrever("DELETE", pedido.rota, pedido.params);
    if (falhou) return falhou;
    const partes = pedido.rota.match(/^\/seller-promotions\/items\/([^/]+)$/);
    if (!partes) throw new Error(`ML falso: DELETE ${pedido.rota} nao suportado`);
    const mlb = decodeURIComponent(partes[1]);
    const lista = promocoes.get(mlb) ?? [];
    const alvo = lista.find((p) => p.type === pedido.params.promotion_type && ["started", "pending"].includes(p.status));
    if (!alvo) return naoAchou(`Promotion not found for item ${mlb}`);
    promocoes.set(mlb, lista.filter((p) => p !== alvo));
    return resposta(200, { message: "deleted" });
  }

  async function upload(caminho, { bytes, nome, tipo } = {}) {
    const { rota } = separar(caminho);
    const falhou = antesDeEscrever("POST", rota, { nome, tipo, tamanho: bytes?.length ?? 0 });
    if (falhou) return falhou;
    if (rota !== "/pictures/items/upload") throw new Error(`ML falso: upload em ${rota} nao suportado`);
    const id = `999-MLB${contador++}_102026`;
    fotos.push({ id, nome });
    return resposta(200, {
      id,
      variations: [{ size: "1024x1024", url: `http://http2.mlstatic.com/D_NQ_NP_${id}-F.jpg`, secure_url: `https://http2.mlstatic.com/D_NQ_NP_${id}-F.jpg` }],
    });
  }

  // Concorrentes pelo catalogo (21/10/2026): a busca de produto de catalogo, o produto, os anuncios que competem nele e
  // o vendedor. A busca casa o termo sem caixa com o nome ou o `busca` do catalogo.
  function buscarCatalogos(params) {
    const termo = String(params.q ?? "").toLowerCase();
    const achados = Object.entries(estado.catalogos).filter(([, c]) => [c.nome, c.busca].some((texto) => String(texto ?? "").toLowerCase().includes(termo)));
    const limite = Number(params.limit ?? 10);
    const deslocamento = Number(params.offset ?? 0);
    return resposta(200, {
      keywords: params.q,
      paging: { total: achados.length, limit: limite, offset: deslocamento },
      results: achados.slice(deslocamento, deslocamento + limite).map(([id, c]) => ({
        id, catalog_product_id: id, name: c.nome, domain_id: c.dominio, status: "active",
        attributes: structuredClone(c.atributos ?? []), pictures: (c.fotos ?? []).map((url) => ({ url })),
      })),
    });
  }

  function itensDoCatalogo(id, params) {
    const catalogo = estado.catalogos[id];
    if (!catalogo || (catalogo.itens ?? []).length === 0) return naoAchou(`Product ${id} has no items`);
    const limite = Number(params.limit ?? 50);
    const deslocamento = Number(params.offset ?? 0);
    return resposta(200, {
      paging: { total: catalogo.itens.length, limit: limite, offset: deslocamento },
      results: structuredClone(catalogo.itens.slice(deslocamento, deslocamento + limite)),
    });
  }

  function vendedor(id) {
    const v = estado.vendedores[id];
    if (!v) return naoAchou(`User ${id} not found`);
    return resposta(200, {
      id: Number(id), nickname: v.nickname, permalink: `http://perfil.mercadolivre.com.br/${encodeURIComponent(v.nickname)}`,
      seller_reputation: { level_id: v.level_id ?? null, power_seller_status: v.power_seller_status ?? null, transactions: { total: v.total ?? 0 } },
      address: { city: v.city ?? null },
    });
  }

  // ---- Pedidos de venda (04/11/2026) ----
  // `pedidos`, `envios` e `faturas` vem das fixtures de scripts/lib/fixtures/pedidos/; `cobrancas` e o
  // billing_info por id de pedido. Os Maps ficam expostos para o teste mudar um pedido entre duas leituras.
  const pedidos = new Map((opcoes.pedidos ?? []).map((p) => [Number(p.id), structuredClone(p)]));
  const envios = new Map((opcoes.envios ?? []).map((e) => [Number(e.id), structuredClone(e)]));
  const faturas = (opcoes.faturas ?? []).map((f) => structuredClone(f));
  let contadorDeFaturas = 0;
  const cobrancas = structuredClone(opcoes.cobrancas ?? {});
  // GET /shipments/{id}/costs por id do envio: o custo do frete de cada lado (o `order_cost` do envio e o valor do pedido,
  // nao o frete; medido na VPS em 04/11/2026).
  const custosDosEnvios = structuredClone(opcoes.custosDosEnvios ?? {});

  // GET /orders/search: filtra pelo vendedor e pelas datas "a partir de" (criacao ou ultima atualizacao),
  // ordena por data de criacao crescente e pagina por offset/limit, como o real.
  function buscarPedidos(params) {
    const instante = (texto) => (texto ? new Date(texto).getTime() : null);
    const desdeCriacao = instante(params["order.date_created.from"]);
    const desdeAtualizacao = instante(params["order.date_last_updated.from"]);
    const lista = [...pedidos.values()]
      .filter((p) => !params.seller || String(p.seller?.id) === String(params.seller))
      .filter((p) => desdeCriacao === null || new Date(p.date_created).getTime() >= desdeCriacao)
      .filter((p) => desdeAtualizacao === null || new Date(p.last_updated).getTime() >= desdeAtualizacao)
      .sort((a, b) => new Date(a.date_created) - new Date(b.date_created));
    const offset = Number(params.offset ?? 0);
    const limit = Number(params.limit ?? 50);
    return resposta(200, {
      query: "",
      results: structuredClone(lista.slice(offset, offset + limit)),
      sort: { id: params.sort ?? "date_asc", name: "Date ascending" },
      paging: { total: lista.length, offset, limit },
    });
  }

  function rotasDePedidos(rota, params) {
    if (rota === "/orders/search") return buscarPedidos(params ?? {});
    let partes = rota.match(/^\/orders\/(\d+)$/);
    if (partes) {
      const pedido = pedidos.get(Number(partes[1]));
      return pedido ? resposta(200, structuredClone(pedido)) : naoAchou(`Order ${partes[1]} not found`);
    }
    // GET /packs/{id} (medido em 04/12/2026): os pedidos do carrinho e o envio dele, montados dos pedidos com o pack_id.
    partes = rota.match(/^\/packs\/(\d+)$/);
    if (partes) {
      const doPack = [...pedidos.values()].filter((p) => String(p.pack_id ?? "") === partes[1]);
      if (doPack.length === 0) return naoAchou(`Pack ${partes[1]} not found`);
      return resposta(200, { id: Number(partes[1]), status: "released", shipment: { id: doPack[0].shipping?.id ?? null }, orders: doPack.map((p) => ({ id: p.id, static_tags: [] })) });
    }
    partes = rota.match(/^\/orders\/(\d+)\/billing_info$/);
    if (partes) {
      const cobranca = cobrancas[partes[1]];
      return cobranca ? resposta(200, structuredClone(cobranca)) : naoAchou(`Billing info for order ${partes[1]} not found`);
    }
    partes = rota.match(/^\/orders\/(\d+)\/shipments$/);
    if (partes) {
      return resposta(200, structuredClone([...envios.values()].filter((e) => String(e.order_id) === partes[1])));
    }
    partes = rota.match(/^\/shipments\/(\d+)\/costs$/);
    if (partes) {
      const custos = custosDosEnvios[partes[1]];
      return custos ? resposta(200, structuredClone(custos)) : naoAchou(`Costs for shipment ${partes[1]} not found`);
    }
    partes = rota.match(/^\/shipments\/(\d+)$/);
    if (partes) {
      const envio = envios.get(Number(partes[1]));
      return envio ? resposta(200, structuredClone(envio)) : naoAchou(`Shipment ${partes[1]} not found`);
    }
    partes = rota.match(/^\/users\/(\d+)\/invoices\/orders\/(\d+)$/);
    if (partes) {
      // Falha programada na leitura da nota (so as que dizem /invoices: as outras leituras seguem o caminho de sempre).
      const falhaDaNota = falhas.find((item) => !item.usada && item.metodo === "GET" && String(item.caminho).includes("/invoices") && rota.startsWith(item.caminho));
      if (falhaDaNota) {
        falhaDaNota.usada = true;
        if (falhaDaNota.lancar) throw new Error(`ML falso: queda programada em GET ${rota}`);
        return resposta(falhaDaNota.status, falhaDaNota.dados ?? { message: "falha programada", status: falhaDaNota.status });
      }
      const fatura = faturas.find((f) => String(f.order_id) === partes[2]);
      return fatura ? resposta(200, structuredClone(fatura)) : naoAchou(`Invoice for order ${partes[2]} not found`);
    }
    return null;
  }

  // ---- Mercado Pago (09/11/2026): o liquido de cada venda, lido com o mesmo token do ML ----
  // `pagamentosMP`: os pagamentos como o /v1/payments/{id} devolve (o da venda e o "marketplace_shipment" do frete, com
  // `external_reference` = id do envio). Sem eles, tudo da 404 e a leitura do pedido segue como antes. Nao entra em `chamadas`,
  // para nao mudar a contagem de GETs dos testes do ML.
  const pagamentosMP = new Map((opcoes.pagamentosMP ?? []).map((p) => [String(p.id), structuredClone(p)]));
  async function mp(caminho, params = {}) {
    const partes = caminho.match(/^\/v1\/payments\/(\d+)$/);
    if (partes) {
      const pagamento = pagamentosMP.get(partes[1]);
      return pagamento ? resposta(200, structuredClone(pagamento)) : naoAchou(`Payment ${partes[1]} not found`);
    }
    if (caminho === "/v1/payments/search") {
      const lista = [...pagamentosMP.values()].filter((p) => !params?.external_reference || String(p.external_reference) === String(params.external_reference));
      return resposta(200, { paging: { total: lista.length, limit: 30, offset: 0 }, results: structuredClone(lista) });
    }
    throw new Error(`Mercado Pago falso: GET ${caminho} nao suportado`);
  }

  async function get(caminho, params, { headers } = {}) {
    const pedido = separar(caminho, params);
    // `headers` so entra no registro quando veio: os testes antigos comparam a chamada inteira.
    chamadas.push({ caminho: pedido.rota, params: pedido.params, ...(headers ? { headers: structuredClone(headers) } : {}) });
    const { rota } = pedido;
    const dePedidos = rotasDePedidos(rota, pedido.params);
    if (dePedidos) return dePedidos;

    // Falha programada tambem em leitura (o 429 da rodada diaria dos concorrentes), uma vez cada.
    const casaGet = (item) => (item.exato ? rota === item.caminho : rota.startsWith(item.caminho));
    const falhaGet = falhas.find((item) => !item.usada && item.metodo === "GET" && casaGet(item));
    if (falhaGet) {
      falhaGet.usada = true;
      if (falhaGet.lancar) throw new Error(`ML falso: queda programada em GET ${rota}`);
      return resposta(falhaGet.status, falhaGet.dados ?? { message: "Too many requests", status: falhaGet.status });
    }

    const fiscal = rotasFiscaisGet(rota);
    if (fiscal) return fiscal;

    const dePromocao = rota.match(/^\/seller-promotions\/items\/([^/]+)$/);
    if (dePromocao) {
      const mlb = decodeURIComponent(dePromocao[1]);
      if (!acharItem(mlb)) return naoAchou(`Item ${mlb} not found`);
      return resposta(200, structuredClone(promocoes.get(mlb) ?? []));
    }

    // As campanhas da conta e os anuncios candidatos de cada uma (espelho da Central de promocoes, 04/12/2026). So leitura.
    const deCampanhas = rota.match(/^\/seller-promotions\/users\/([^/]+)$/);
    if (deCampanhas) {
      if (deCampanhas[1] !== estado.usuarioId) return resposta(403, { message: "forbidden", error: "forbidden", status: 403 });
      return resposta(200, { results: structuredClone(campanhasDaConta), paging: { total: campanhasDaConta.length } });
    }
    const deCandidatos = rota.match(/^\/seller-promotions\/promotions\/([^/]+)\/items$/);
    if (deCandidatos) {
      const lista = candidatosDeCampanha.get(decodeURIComponent(deCandidatos[1]));
      if (!lista) return naoAchou(`Promotion ${deCandidatos[1]} not found`);
      const status = pedido.params?.status;
      return resposta(200, { results: structuredClone(lista.filter((x) => !status || x.status === status)), paging: { total: lista.length } });
    }

    // Precos do item (08/11/2026): a versao vai no header `x-version` (nunca no corpo, como no ML real) e as faixas de
    // atacado so vem com `show-all-prices: true`.
    const precos = rota.match(/^\/items\/([^/]+)\/prices$/);
    if (precos) {
      const item = acharItem(decodeURIComponent(precos[1]));
      if (!item) return naoAchou(`Item ${precos[1]} not found`);
      const todas = String(headers?.["show-all-prices"] ?? "") === "true";
      return {
        // O formato real (doc oficial e medicao de 08/11/2026): o preco padrao e cada faixa de atacado sao entradas de `prices[]`;
        // a faixa tem `conditions.min_purchase_unit` e o `amount` ja com o desconto. Nao existe `price_per_quantity` na leitura.
        ...resposta(200, {
          id: item.id,
          prices: [
            { id: "1", type: "standard", amount: item.price ?? null, regular_amount: null, currency_id: "BRL", conditions: { context_restrictions: [], start_time: null, end_time: null } },
            ...(todas && !opcoes.esconderAtacado
              ? (item.price_per_quantity ?? []).map((faixa) => ({
                  id: faixa.id,
                  type: "standard",
                  amount: Math.round(Number(item.price) * (1 - Number(faixa.percentage) / 100) * 100) / 100,
                  regular_amount: null,
                  currency_id: "BRL",
                  conditions: { context_restrictions: faixa.conditions?.context_restrictions ?? [], start_time: null, end_time: null, min_purchase_unit: faixa.conditions?.min_purchase_unit },
                }))
              : []),
          ],
        }),
        headers: { "x-version": String(item.version ?? "1") },
      };
    }

    if (rota === "/products/search") return buscarCatalogos(pedido.params);
    let catalogo = rota.match(/^\/products\/([^/]+)\/items$/);
    if (catalogo) return itensDoCatalogo(decodeURIComponent(catalogo[1]), pedido.params);
    catalogo = rota.match(/^\/products\/([^/]+)$/);
    if (catalogo) {
      const id = decodeURIComponent(catalogo[1]);
      const c = estado.catalogos[id];
      return c
        ? resposta(200, { id, name: c.nome, domain_id: c.dominio, permalink: `https://www.mercadolivre.com.br/p/${id}`, attributes: structuredClone(c.atributos ?? []), pictures: (c.fotos ?? []).map((url) => ({ url })) })
        : naoAchou(`Product ${id} not found`);
    }
    if (/^\/moderations\/infractions\/\d+$/.test(rota)) {
      const doItem = estado.infracoes[String(pedido.params.related_item_id ?? "")] ?? [];
      return resposta(200, { infractions: structuredClone(doItem), paging: { offset: 0, limit: 20, total: doItem.length } });
    }
    const usuario = rota.match(/^\/users\/(\d+)$/);
    if (usuario) return vendedor(usuario[1]);
    if (/^\/users\/\d+\/items\/search$/.test(rota)) {
      // A conta inteira (`search_type=scan`, botao "Verificar anuncios antigos", 09/11/2026): a 1a pagina traz todos os ids e o
      // `scroll_id`; a pagina com o `scroll_id` vem vazia, que e o fim no ML real.
      if (pedido.params.search_type === "scan") {
        // `status=active` (rodada das Ferias da loja, 06/12/2026): so os ativos, como o ML filtra.
        const todos = [...new Set(todosMeus().filter((item) => !pedido.params.status || item.status === pedido.params.status).map((item) => item.id))];
        return resposta(200, { results: pedido.params.scroll_id ? [] : todos, scroll_id: "scroll-falso", paging: { total: todos.length } });
      }
      // `sku=` (o codigo do vendedor, `seller_custom_field`): acha o que a `seller_sku=` nao acha.
      if (pedido.params.sku !== undefined) {
        const doCodigo = estado.porCustomField[String(pedido.params.sku)] ?? [];
        return resposta(200, { results: doCodigo.map((item) => item.id), paging: { total: doCodigo.length } });
      }
      const meus = estado.meusItens[String(pedido.params.seller_sku ?? "")] ?? [];
      return resposta(200, { results: meus.map((item) => item.id), paging: { total: meus.length } });
    }
    // A leitura em lote dos anuncios proprios (estado no ML, 24/10/2026). O ML real, com `attributes`, devolve so o `body`
    // do item que responde; o que nao responde vem com `status_code` e `error`.
    if (rota === "/items/bulk") {
      const ids = String(pedido.params.ids ?? "").split(",").filter(Boolean);
      // Tambem os anuncios antigos do vendedor (`meusItens`), que a verificacao dos anuncios antigos le em lote (09/11/2026).
      // Medido em 07/12/2026: campo pedido SEM o prefixo "body." nao vem (a linha volta so com o `id`, sem `body`).
      const campos = String(pedido.params.attributes ?? "").split(",").filter(Boolean);
      const semCorpo = campos.length > 0 && !campos.some((campo) => campo.startsWith("body."));
      return resposta(200, ids.map((id) => (!acharItem(id) ? { id, status_code: 404, error: { message: "Item not found" } } : semCorpo ? { id } : { body: structuredClone(acharItem(id)) })));
    }
    const meuItem = rota.match(/^\/items\/([^/]+)$/);
    // Item criado pelo teste (o worker le o status e o available_quantity dos que esperam estoque).
    if (meuItem && itens.has(decodeURIComponent(meuItem[1]))) return resposta(200, structuredClone(itens.get(decodeURIComponent(meuItem[1]))));
    if (meuItem && !itens.has(decodeURIComponent(meuItem[1]))) {
      const achado = todosMeus().find((item) => item.id === decodeURIComponent(meuItem[1]));
      if (achado) return resposta(200, structuredClone(achado));
    }

    if (rota === "/users/me") return resposta(200, { id: Number(estado.usuarioId), nickname: "LOJA FALSA", site_id: "MLB", tags: [] });
    if (rota === "/sites/MLB/domain_discovery/search") return descobrir(pedido.params);
    if (rota === "/sites/MLB/listing_prices") return tarifa(pedido.params);

    let partes = rota.match(/^\/categories\/([^/]+)\/attributes$/);
    if (partes) {
      const categoria = estado.categorias[decodeURIComponent(partes[1])];
      return categoria ? resposta(200, structuredClone(categoria.atributos)) : naoAchou("Category not found");
    }
    partes = rota.match(/^\/categories\/([^/]+)$/);
    if (partes) return lerCategoria(decodeURIComponent(partes[1]));
    partes = rota.match(/^\/users\/([^/]+)\/shipping_options\/free$/);
    if (partes) return frete(decodeURIComponent(partes[1]), pedido.params);
    partes = rota.match(/^\/items\/([^/]+)$/);
    if (partes) {
      const item = itens.get(decodeURIComponent(partes[1]));
      return item ? resposta(200, structuredClone(item)) : naoAchou(`Item ${partes[1]} not found`);
    }
    partes = rota.match(/^\/highlights\/MLB\/category\/([^/]+)$/);
    if (partes) {
      const lista = estado.destaques[decodeURIComponent(partes[1])];
      return lista
        ? resposta(200, { query_data: { highlight_type: "BEST_SELLER", criteria: "CATEGORY", id: partes[1] }, content: structuredClone(lista) })
        : naoAchou(`Dimension CATEGORY with id ${partes[1]} not found`);
    }
    partes = rota.match(/^\/trends\/MLB\/([^/]+)$/);
    if (partes) return tendencias(decodeURIComponent(partes[1]));

    throw new Error(`ML falso: GET ${rota} nao suportado`);
  }

  return {
    get,
    mp,
    pagamentosMP,
    usuarioId: async () => estado.usuarioId,
    post,
    put,
    delete: apagar,
    upload,
    exigirEscrita,
    falhas,
    promocoes,
    campanhasDaConta,
    candidatosDeCampanha,
    chamadas,
    escritas,
    itens,
    fotos,
    estado,
    pedidos,
    envios,
    faturas,
    fiscais,
    ligacoes,
  };
}
