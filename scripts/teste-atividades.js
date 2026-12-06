import "dotenv/config";

/**
 * Testes do registro de atividades (spec docs/superpowers/specs/2026-12-06-registro-de-atividades-design.md).
 *
 *   npm run teste:atividades
 *   npm run teste:atividades -- --manter   (deixa linhas zz-at para conferir a tela)
 *
 * Regras puras, o registrador no banco, as acoes de Produtos e o MCP. Postgres local, SEM rede; so escreve produtos
 * ZZ-AT-* e atividades de logins zz-at-* (e as do "pc" que apontam para ZZ-AT-*), apagados no comeco e no fim.
 */

// O Next le o AsyncLocalStorage do global (dentro dele quem poe e o servidor): sem isto o "work store" do noNext, abaixo,
// nao existe e o revalidatePath das acoes lanca. Tem de vir antes de qualquer import do Next.
globalThis.AsyncLocalStorage = (await import("node:async_hooks")).AsyncLocalStorage;

const { register } = await import("node:module");
const { pathToFileURL } = await import("node:url");
register(new URL("./resolver-alias.js", import.meta.url), pathToFileURL("./"));

const regras = await import("../src/lib/atividades/regras.js");

const MANTER = process.argv.includes("--manter");

let falhas = 0;
let total = 0;
function conferir(nome, obtido, esperado) {
  total++;
  const ok = JSON.stringify(obtido) === JSON.stringify(esperado);
  if (!ok) falhas++;
  console.log(`${ok ? "ok   " : "FALHA"} ${nome}${ok ? "" : ` -> obtido ${JSON.stringify(obtido)}, esperado ${JSON.stringify(esperado)}`}`);
}

// --- regras puras ---------------------------------------------------------------------------------------------------
conferir("marca: apara o codigo", regras.marca("produto", " 101001 "), "produto:101001");
conferir("marca: vazio nao vira marca", regras.marca("produto", ""), null);
conferir(
  "mudancas: so o campo diferente",
  regras.mudancas({ precoVenda: "10.00", nome: "A" }, { precoVenda: "12.00", nome: "A" }, ["precoVenda", "nome"]),
  { antes: { precoVenda: "10.00" }, depois: { precoVenda: "12.00" } },
);
conferir("mudancas: nada mudou e null", regras.mudancas({ nome: "A" }, { nome: "A" }, ["nome"]), null);
conferir("mudancas: Date igual nao conta", regras.mudancas({ em: new Date(0) }, { em: new Date(0) }, ["em"]), null);
conferir("limitar: corta em 300", regras.limitar("x".repeat(500)).length, 300);
const limitado = regras.limitar({ obs: "ligar 54988990008", senhaDoPortal: "abc" });
conferir("limitar: telefone mascarado", limitado.obs.includes("54988990008"), false);
conferir("limitar: chave de segredo sai", "senhaDoPortal" in limitado, false);
conferir("limitar: codigo do ML nao e mascarado", regras.limitar({ idExterno: "MLB7933718444" }).idExterno, "MLB7933718444");
conferir("limitar: EAN fica", regras.limitar({ ean: "7891234567890" }).ean, "7891234567890");
const grande = Object.fromEntries(Array.from({ length: 200 }, (_, i) => [`campo${i}`, "y".repeat(299)]));
const par = regras.limitarPar(grande, null);
conferir("limitarPar: acima de 8 KB fica so a lista dos campos", [par.antes.campos.length, par.depois], [200, null]);
conferir("limitarPar: pequeno passa inteiro", regras.limitarPar({ a: 1 }, { a: 2 }), { antes: { a: 1 }, depois: { a: 2 } });
conferir("rotulo: acao conhecida", regras.rotuloDaAcao("produto.excluir"), "Excluir produto");
conferir("rotulo: acao do MCP", regras.rotuloDaAcao("mcp.ajustarEstoque"), "Claude: ajustarEstoque");
conferir("dataEmSP: 13:02Z e 10:02 em SP", regras.dataEmSP(new Date("2026-12-06T13:02:11Z")), "06/12/2026 10:02:11");

// --- o MCP (puro): o que vira linha e o que nao vira ----------------------------------------------------------------
const { atividadeDaChamadaMcp } = await import("../src/lib/mcp/atividades.js");
const doAjuste = (argumentos, extra = {}) =>
  atividadeDaChamadaMcp({ nome: "ajustarEstoque", argumentos, resultado: { ok: true }, gravadora: true, temConfirmo: true, ...extra });
conferir("mcp: previa (sem confirmo) nao vira linha", doAjuste({ sku: "ZZ-AT-9", quantidade: 2 }), null);
const doMcp = doAjuste({ sku: "ZZ-AT-9", quantidade: 2, confirmo: true });
conferir("mcp: com confirmo vira linha do produto, origem mcp", [doMcp?.relacionados, doMcp?.origem, doMcp?.acao, doMcp?.resultado], [["produto:ZZ-AT-9"], "mcp", "mcp.ajustarEstoque", "ok"]);
conferir("mcp: ferramenta de leitura nao vira linha", doAjuste({ sku: "ZZ-AT-9", confirmo: true }, { gravadora: false }), null);
conferir("mcp: anotarDuvida nao vira linha", atividadeDaChamadaMcp({ nome: "anotarDuvida", argumentos: {}, resultado: { ok: true }, gravadora: true, temConfirmo: false }), null);
const recusadaMcp = atividadeDaChamadaMcp({ nome: "gravarSecao", argumentos: { sku: "ZZ-AT-9" }, resultado: { ok: false, erro: "Sem permissão" }, gravadora: true, temConfirmo: false });
conferir("mcp: recusa guarda a mensagem", [recusadaMcp?.resultado, recusadaMcp?.mensagem], ["recusado", "Sem permissão"]);
const falhaInterna = atividadeDaChamadaMcp({ nome: "gravarSecao", argumentos: { sku: "ZZ-AT-9" }, resultado: { ok: false, erro: "Não foi possível concluir agora.", interno: true }, gravadora: true, temConfirmo: false });
conferir("mcp: falha interna e erro, nao recusa", falhaInterna?.resultado, "erro");
const doPedido = atividadeDaChamadaMcp({ nome: "marcarPedidoEmSeparacao", argumentos: { pedido: "311", confirmo: true }, resultado: { ok: true }, gravadora: true, temConfirmo: true });
conferir("mcp: pedido de venda pelo argumento pedido", doPedido?.relacionados, ["pedidoDeVenda:311"]);
const deItens = atividadeDaChamadaMcp({
  nome: "montarPedidoDeCompra",
  argumentos: { fornecedor: "X", itens: [{ sku: "A1" }, { codigo: "B2" }] },
  resultado: { ok: true, resultado: { pedido: { codigo: "PC-0043" } } },
  gravadora: true,
  temConfirmo: false,
});
conferir("mcp: itens e o pedido de compra que a resposta trouxe", deItens?.relacionados, ["produto:A1", "produto:B2", "pedidoDeCompra:PC-0043"]);
const daProposta = atividadeDaChamadaMcp({ nome: "gerarPedidoDeVendaDaProposta", argumentos: { numero: 2038, confirmo: true }, resultado: { ok: true }, gravadora: true, temConfirmo: true });
conferir("mcp: o numero da proposta nao vira pedido de venda", daProposta?.relacionados, []);

// --- registrador e consulta no banco --------------------------------------------------------------------------------
const { prisma } = await import("../src/lib/db.js");
const banco = await import("../src/lib/atividades/banco.js");

const DIA = 24 * 60 * 60 * 1000;
async function limparDados() {
  await prisma.atividade.deleteMany({
    where: { OR: [{ login: { startsWith: "zz-at-" } }, { alvoCodigo: { startsWith: "ZZ-AT-" } }, { relacionados: { hasSome: ["produto:ZZ-AT-6"] } }] },
  });
  await prisma.produtoComponente.deleteMany({ where: { kit: { sku: { startsWith: "ZZ-AT-" } } } });
  await prisma.produto.deleteMany({ where: { sku: { startsWith: "ZZ-AT-" } } });
}
await limparDados();

const ANDREA = { quem: { login: "zz-at-andrea", nome: "Andrea" } };
await banco.registrarAtividade({ acao: "produto.excluir", alvo: { tipo: "produto", id: "x", codigo: "ZZ-AT-R1" }, resumo: "Excluiu" }, ANDREA);
const gravada = await prisma.atividade.findFirst({ where: { login: "zz-at-andrea", acao: "produto.excluir" } });
conferir("registrar: grava com a marca do alvo, origem tela e ok", [gravada?.relacionados, gravada?.origem, gravada?.resultado, gravada?.nome], [["produto:ZZ-AT-R1"], "tela", "ok", "Andrea"]);

let lancou = false;
try {
  await banco.registrarAtividade({ acao: "x", resumo: "x" }, { ...ANDREA, db: { atividade: { create: () => { throw new Error("fora"); } } } });
} catch {
  lancou = true;
}
conferir("registrar: banco fora do ar nao lanca", lancou, false);

const recusa = { ok: false, erro: "Tem anúncio publicado" };
const devolvido = await banco.comAtividade(
  "produto.excluir",
  { linha: () => ({ alvo: { tipo: "produto", id: "y", codigo: "ZZ-AT-R2" }, resumo: "Tentou excluir" }) },
  async () => recusa,
  ANDREA,
);
const recusada = await prisma.atividade.findFirst({ where: { login: "zz-at-andrea", alvoCodigo: "ZZ-AT-R2" } });
conferir("comAtividade: recusa grava recusado com a frase", [recusada?.resultado, recusada?.mensagem, devolvido === recusa], ["recusado", "Tem anúncio publicado", true]);

const porCampo = await banco.comAtividade("produto.salvar", { linha: () => ({ alvo: { tipo: "produto", codigo: "ZZ-AT-R3" }, resumo: "Salvou" }) }, async () => ({ ok: false, erros: { sku: "Já existe" } }), ANDREA);
const deCampo = await prisma.atividade.findFirst({ where: { login: "zz-at-andrea", alvoCodigo: "ZZ-AT-R3" } });
conferir("comAtividade: erro por campo vira a mensagem", [porCampo.ok, deCampo?.mensagem], [false, "sku: Já existe"]);

let chegou = null;
try {
  await banco.comAtividade("produto.preco", { linha: () => ({ alvo: { tipo: "produto", codigo: "ZZ-AT-R4" }, resumo: "Preço" }) }, async () => {
    throw new Error("quebrou");
  }, ANDREA);
} catch (erro) {
  chegou = erro.message;
}
const comErro = await prisma.atividade.findFirst({ where: { login: "zz-at-andrea", alvoCodigo: "ZZ-AT-R4" } });
conferir("comAtividade: trabalho que lanca grava erro e relanca", [chegou, comErro?.resultado, comErro?.mensagem], ["quebrou", "erro", "quebrou"]);

const leituraQuebrada = await banco.comAtividade(
  "produto.preco",
  { ler: async () => { throw new Error("ler"); }, linha: (_r, antes) => ({ alvo: { tipo: "produto", codigo: "ZZ-AT-R9" }, resumo: "Preço", antes }) },
  async () => ({ ok: true }),
  ANDREA,
);
const semAntes = await prisma.atividade.findFirst({ where: { login: "zz-at-andrea", alvoCodigo: "ZZ-AT-R9" } });
conferir("comAtividade: ler que lanca nao impede o trabalho", [leituraQuebrada.ok, semAntes?.resultado, semAntes?.antes], [true, "ok", null]);

conferir("listar: acha pelo codigo", (await banco.listarAtividades({ codigo: "ZZ-AT-R1" })).linhas.map((l) => l.acao), ["produto.excluir"]);
conferir("listar: com outro tipo nao acha", (await banco.listarAtividades({ codigo: "ZZ-AT-R1", tipo: "pedidoDeVenda" })).total, 0);

await prisma.atividade.create({ data: { login: "zz-at-noite", nome: "Noite", origem: "tela", acao: "produto.preco", resultado: "ok", resumo: "tarde da noite", relacionados: [], quando: new Date("2026-12-07T02:30:00Z") } });
conferir("listar: 23:30 de SP entra no dia 06", (await banco.listarAtividades({ login: "zz-at-noite", de: "2026-12-06", ate: "2026-12-06" })).total, 1);
conferir("listar: e nao entra no dia 07", (await banco.listarAtividades({ login: "zz-at-noite", de: "2026-12-07", ate: "2026-12-07" })).total, 0);
// Revisao final: o SKU trocado e depois excluido. Perguntar pelo codigo ANTIGO tem de trazer tambem o que veio depois.
await prisma.atividade.createMany({
  data: [
    { login: "zz-at-andrea", nome: "Andrea", origem: "tela", acao: "produto.salvar", resultado: "ok", alvoTipo: "produto", alvoCodigo: "ZZ-AT-V2", relacionados: ["produto:ZZ-AT-V1", "produto:ZZ-AT-V2"], resumo: "Trocou o SKU", quando: new Date(Date.now() - 60000) },
    { login: "zz-at-andrea", nome: "Andrea", origem: "tela", acao: "produto.excluir", resultado: "ok", alvoTipo: "produto", alvoCodigo: "ZZ-AT-V2", relacionados: ["produto:ZZ-AT-V2"], resumo: "Excluiu" },
  ],
});
conferir("listar: o codigo antigo segue a troca de SKU", (await banco.listarAtividades({ codigo: "ZZ-AT-V1", direcao: "asc" })).linhas.map((l) => l.acao), ["produto.salvar", "produto.excluir"]);
conferir("listar: o codigo sem diferenca de maiusculas", (await banco.listarAtividades({ codigo: "zz-at-v2" })).total, 2);
conferir(
  "listar: varios logins (o menu de marcar da tela)",
  (await banco.listarAtividades({ login: ["zz-at-noite", "zz-at-andrea"] })).total > (await banco.listarAtividades({ login: "zz-at-noite" })).total,
  true,
);

const AGORA = Date.now();
await prisma.atividade.createMany({
  data: [
    { login: "zz-at-velha", nome: "V", origem: "tela", acao: "x", resultado: "ok", resumo: "400 dias", relacionados: [], quando: new Date(AGORA - 400 * DIA) },
    { login: "zz-at-velha", nome: "V", origem: "tela", acao: "x", resultado: "ok", resumo: "10 dias", relacionados: [], quando: new Date(AGORA - 10 * DIA) },
  ],
});
const apagadas = await banco.limparAtividadesAntigas({ agora: AGORA });
const sobraram = (await prisma.atividade.findMany({ where: { login: "zz-at-velha" } })).map((l) => l.resumo);
conferir("limpar: apaga a de 400 dias e deixa a de 10", [apagadas >= 1, sobraram], [true, ["10 dias"]]);

// --- acoes de Produtos ----------------------------------------------------------------------------------------------
const acoes = await import("../src/app/produtos/acoes.js");
const rapida = await import("../src/app/produtos/acoes-edicao-rapida.js");
const { descritorDoProduto } = await import("../src/lib/atividades/produtos.js");
const criar = (sku, extra = {}) => prisma.produto.create({ data: { sku, tituloBase: `Produto ${sku}`, tipo: "SIMPLES", estoque: 7, ...extra } });
// A Server Action chama revalidatePath, que fora do Next pede o "work store": um store minimo deixa a acao rodar inteira.
const { workAsyncStorage } = await import("next/dist/server/app-render/work-async-storage.external.js");
const noNext = (trabalho) => workAsyncStorage.run({ route: "/teste-atividades", incrementalCache: {} }, trabalho);
const linhasDe = async (sku) => (await banco.listarAtividades({ codigo: sku, direcao: "asc" })).linhas;

const livre = await criar("ZZ-AT-1");
conferir("excluir: produto livre sai", (await noNext(() => acoes.excluirProduto(livre.id))).ok, true);
const [excluiu] = await linhasDe("ZZ-AT-1");
conferir("excluir: linha ok com a copia", [excluiu?.acao, excluiu?.resultado, excluiu?.antes?.sku, excluiu?.antes?.estoque, excluiu?.login], ["produto.excluir", "ok", "ZZ-AT-1", 7, "pc"]);

// Peca de kit: o Excluir barra sem falar com canal nenhum.
const peca = await criar("ZZ-AT-2");
const kit = await criar("ZZ-AT-3", { tipo: "COMPOSICAO" });
await prisma.produtoComponente.create({ data: { kitId: kit.id, componenteId: peca.id, quantidade: 2 } });
const barrado = await noNext(() => acoes.excluirProduto(peca.id));
const [tentou] = await linhasDe("ZZ-AT-2");
conferir("excluir: peca de kit barrada vira recusado com a mesma frase", [barrado.ok, tentou?.resultado, tentou?.mensagem === barrado.erro, tentou?.resumo], [false, "recusado", true, "Tentou excluir o produto ZZ-AT-2"]);

const livre2 = await criar("ZZ-AT-4");
const lote = await noNext(() => acoes.excluirProdutos([livre2.id, peca.id]));
conferir("excluir em lote: um sai, outro barrado", [lote.excluidos, lote.falhas.length], [1, 1]);
conferir(
  "excluir em lote: uma linha por produto",
  [(await linhasDe("ZZ-AT-4")).map((l) => l.resultado), (await linhasDe("ZZ-AT-2")).map((l) => l.resultado)],
  [["ok"], ["recusado", "recusado"]],
);

const gordo = await criar("ZZ-AT-5", { descricaoBase: "d".repeat(20000) });
await prisma.anuncio.createMany({ data: Array.from({ length: 30 }, () => ({ produtoId: gordo.id, canal: "MERCADO_LIVRE", idExterno: "MLB9999999999", dados: {} })) });
await noNext(() => acoes.excluirProduto(gordo.id));
const [copiaGorda] = await linhasDe("ZZ-AT-5");
conferir("excluir: copia grande cabe em 8 KB", [copiaGorda?.resultado, JSON.stringify({ antes: copiaGorda?.antes, depois: copiaGorda?.depois }).length <= 8192], ["ok", true]);

const editado = await criar("ZZ-AT-6", { precoVenda: "10.00" });
await noNext(() => rapida.salvarPrecoVenda(editado.id, "12,50"));
await noNext(() => rapida.salvarLocalizacao(editado.id, "M2"));
const edicoes = await linhasDe("ZZ-AT-6");
conferir(
  "edicao rapida: preco e localizacao registrados com antes e depois",
  edicoes.map((l) => [l.acao, l.antes?.precoVenda ?? l.antes?.localizacao ?? null, l.depois?.precoVenda ?? l.depois?.localizacao]),
  [["produto.preco", "10", "12.5"], ["produto.localizacao", null, "M2"]],
);

// SKU trocado (o descritor do Salvar): o codigo antigo continua achando a historia.
await comAtividadeTrocandoSku(editado.id);
async function comAtividadeTrocandoSku(id) {
  await banco.comAtividade("produto.salvar", descritorDoProduto(id, ({ depois }) => `Salvou o produto ${depois?.sku}`), () =>
    prisma.produto.update({ where: { id }, data: { sku: "ZZ-AT-6B" } }).then(() => ({ ok: true, id })),
  );
}
const trocou = (await linhasDe("ZZ-AT-6")).find((l) => l.acao === "produto.salvar");
// Desde a revisao final o codigo novo tambem traz o que veio antes da troca (preco, localizacao e o Salvar).
conferir("salvar: SKU trocado acha pelo antigo e pelo novo", [trocou?.antes?.sku, trocou?.depois?.sku, (await linhasDe("ZZ-AT-6B")).length], ["ZZ-AT-6", "ZZ-AT-6B", 3]);

const recusaDoSalvar = await noNext(() => acoes.salvarProduto(editado.id, null, new FormData()));
const salvarRecusado = (await linhasDe("ZZ-AT-6B")).filter((l) => l.resultado === "recusado");
conferir("salvar: formulario invalido vira recusado com os campos", [recusaDoSalvar.ok, salvarRecusado.length, Boolean(salvarRecusado[0]?.mensagem)], [false, 1, true]);

// Guarda estatico: toda acao da lista passa pelo comAtividade (acao nova de Produtos nao nasce sem registro).
const { readFileSync } = await import("node:fs");
const ACOES_QUE_REGISTRAM = {
  "src/app/produtos/acoes.js": ["salvarProduto", "removerArquivo", "definirImagemPrincipal", "excluirProduto", "alternarConferido", "salvarFornecedorDoProduto", "definirFornecedorPadrao", "removerFornecedorDoProduto", "salvarConcorrenteDoProduto", "removerConcorrenteDoProduto"],
  "src/app/produtos/acoes-edicao-rapida.js": ["salvarLocalizacao", "salvarPrecoVenda", "ajustarEstoque"],
  "src/app/produtos/acoes-nao-anunciar.js": ["marcarNaoAnunciar"],
  "src/app/produtos/acoes-bling.js": ["sincronizarComBling", "cadastrarProdutoNoBling", "enviarEstoqueAoBling"],
  "src/app/produtos/acoes-li.js": ["sincronizarComLI", "cadastrarProdutoNaLI", "completarCadastroNaLI"],
};
const semRegistro = [];
for (const [arquivo, nomes] of Object.entries(ACOES_QUE_REGISTRAM)) {
  const texto = readFileSync(arquivo, "utf8");
  for (const nome of nomes) {
    const inicio = texto.indexOf(`export async function ${nome}(`);
    const corpo = inicio < 0 ? "" : texto.slice(inicio, texto.indexOf("\n}\n", inicio));
    if (!corpo.includes("comAtividade(")) semRegistro.push(`${arquivo}:${nome}`);
  }
}
conferir("guarda: as acoes de Produtos registram", semRegistro, []);

// --- --manter: um conjunto variado para conferir a tela Configuracoes > Atividades --------------------------------------
if (MANTER) {
  const agora = Date.now();
  const linha = (minutos, login, nome, acao, resultado, codigo, resumo, extra = {}) => ({
    quando: new Date(agora - minutos * 60 * 1000), login, nome, origem: acao.startsWith("mcp.") ? "mcp" : "tela", acao, resultado,
    alvoTipo: "produto", alvoCodigo: codigo, relacionados: [`produto:${codigo}`], resumo, ...extra,
  });
  await prisma.atividade.createMany({
    data: [
      linha(300, "zz-at-andrea", "Andrea", "produto.salvar", "ok", "ZZ-AT-T1", "Salvou o produto ZZ-AT-T1", { antes: { precoVenda: "10.00", localizacao: "A1" }, depois: { precoVenda: "12.50", localizacao: "B3" } }),
      linha(240, "zz-at-ana", "Ana", "produto.ajustarEstoque", "recusado", "ZZ-AT-T1", "Tentou ajustar o estoque do ZZ-AT-T1", { mensagem: "Sem permissão para ajustar o estoque." }),
      linha(120, "zz-at-maicol", "Maicol", "mcp.alterarPrecoDeVenda", "ok", "ZZ-AT-T2", "Pelo Claude: preço de ZZ-AT-T2", { depois: { sku: "ZZ-AT-T2", preco: 19.9, confirmo: true } }),
      linha(60, "zz-at-andrea", "Andrea", "produto.bling.sincronizar", "erro", "ZZ-AT-T2", "Sincronizou o ZZ-AT-T2 com o Bling", { mensagem: "Bling fora do ar (503)." }),
      linha(5, "zz-at-andrea", "Andrea", "produto.excluir", "ok", "ZZ-AT-T1", "Excluiu o produto ZZ-AT-T1 (PLACA DE TESTE)", { antes: { sku: "ZZ-AT-T1", nome: "PLACA DE TESTE", estoque: 4, precoVenda: "12.50" } }),
    ],
  });
}

// --- fim ------------------------------------------------------------------------------------------------------------
if (!MANTER) await limparDados();
await prisma.$disconnect();
console.log(`\n${total - falhas} de ${total} ok${falhas ? `, ${falhas} FALHA(S)` : ""}${MANTER ? " (dados mantidos)" : ""}`);
process.exit(falhas ? 1 : 0);
