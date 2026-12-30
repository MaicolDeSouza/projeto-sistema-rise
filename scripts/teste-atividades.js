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
const doPagar = (nome, argumentos, resultado) => atividadeDaChamadaMcp({ nome, argumentos: { ...argumentos, confirmo: true }, resultado, gravadora: true, temConfirmo: true })?.relacionados;
conferir("mcp: a conta a pagar e o pedido de compra dela", doPagar("pagarConta", { conta: "12" }, { ok: true, resultado: { conta: "CP-0012", pedido: "PC-0073" } }), ["conta:CP-0012", "pedidoDeCompra:PC-0073"]);
conferir("mcp: recusada, vale o digitado, e o pedido e de compra", doPagar("criarContaAPagar", { pedido: "73" }, { ok: false, erro: "x" }), ["pedidoDeCompra:PC-0073"]);
conferir("mcp: CR digitada numa conta a pagar nao vira CP", doPagar("pagarConta", { conta: "CR-0012" }, { ok: false, erro: "x" }), []);
const comCpf = atividadeDaChamadaMcp({
  nome: "criarContaAReceber",
  argumentos: { cliente: "111.444.777-35", confirmo: true },
  resultado: { ok: false, erro: "Nenhum cliente com o documento 111.444.777-35. CR-0012, venda 2000019705429742, pedido 27516123587, código 2000001001011." },
  gravadora: true,
  temConfirmo: true,
});
conferir("mcp: o resumo mascara o CPF", [comCpf?.resumo?.includes("111.444.777-35"), comCpf?.resumo?.includes("***.***.***-35")], [false, true]);
conferir("mcp: a mensagem mascara o CPF e nao estraga os codigos", comCpf?.mensagem, "Nenhum cliente com o documento ***.***.***-35. CR-0012, venda 2000019705429742, pedido 27516123587, código 2000001001011.");
const comMlb = atividadeDaChamadaMcp({
  nome: "criarContaAReceber",
  argumentos: { nome: "MLB7933718444 (54) 98899-0008 111.444.777-35 mlb5298650152", confirmo: true },
  resultado: { ok: false, erro: "O anúncio MLB7933718444 já está no Rise; CPF 111.444.777-35, fone 54988990008, anúncio MLB7933718444." },
  gravadora: true,
  temConfirmo: true,
});
conferir("mcp: o codigo do anuncio do ML sobrevive no resumo, e o telefone e o CPF ao lado saem", comMlb?.resumo, "Pelo Claude: contas a receber: nova conta de MLB7933718444 (54) 9****-**08 ***.***.***-35 mlb5298650152 (criou)");
conferir("mcp: o codigo do anuncio do ML sobrevive na mensagem", comMlb?.mensagem, "O anúncio MLB7933718444 já está no Rise; CPF ***.***.***-35, fone (54) 9****-**08, anúncio MLB7933718444.");
const comEmail = atividadeDaChamadaMcp({
  nome: "criarContaAReceber",
  argumentos: { nome: "ana.mlb1234567890@zz.com.br mlb1234567890@zz.com.br MLB123456789", confirmo: true },
  resultado: { ok: false, erro: "x" },
  gravadora: true,
  temConfirmo: true,
});
conferir("mcp: um e-mail com mlb no meio e mascarado inteiro", [/mlb1234567890|zz\.com/i.test(comEmail?.resumo ?? "x"), comEmail?.resumo?.includes("MLB123456789")], [false, true]);
conferir("limitar: itemId e codigo", regras.limitar({ itemId: "MLB7933718444" }), { itemId: "MLB7933718444" });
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
// As linhas sem conta (argumento torto, configuracao) so se reconhecem pela hora: as do dono, de antes, ficam.
const COMECO = new Date();
async function limparAcessos() {
  await prisma.usuarioRise.deleteMany({ where: { login: "zz-at-parcial" } });
  await prisma.funcaoRise.deleteMany({ where: { nome: "ZZ AT Papel" } });
}
async function limparFinanceiro() {
  await limparAcessos();
  const { rm } = await import("node:fs/promises");
  const contas = await prisma.contaFinanceira.findMany({ where: { nomeDaPessoa: { startsWith: "ZZ AT" } }, select: { id: true, numero: true } });
  for (const { id } of contas) await rm(`dados/financeiro/${id}`, { recursive: true, force: true });
  const marcas = contas.map(({ numero }) => regras.marca("conta", `CR-${String(numero).padStart(4, "0")}`));
  await prisma.atividade.deleteMany({ where: { OR: [{ relacionados: { hasSome: marcas } }, { acao: { startsWith: "conta." }, alvoCodigo: null, quando: { gte: COMECO } }] } });
  await prisma.contaFinanceira.deleteMany({ where: { nomeDaPessoa: { startsWith: "ZZ AT" } } });
  await prisma.pedidoDeVenda.deleteMany({ where: { numero: { startsWith: "ZZ-AT-" } } });
  await prisma.contaBancaria.deleteMany({ where: { nome: { startsWith: "ZZ AT" } } });
}
async function limparAPagar() {
  await limparAcessos();
  const { rm, rmdir } = await import("node:fs/promises");
  const contas = await prisma.contaAPagar.findMany({ where: { nomeDoCredor: { startsWith: "ZZ AT" } }, select: { id: true, numero: true } });
  for (const { id } of contas) await rm(`dados/financeiro/pagar/${id}`, { recursive: true, force: true });
  // So sai vazia: anexo que nao e do teste segura a pasta.
  await rmdir("dados/financeiro/pagar").catch(() => {});
  const marcas = contas.map(({ numero }) => regras.marca("conta", `CP-${String(numero).padStart(4, "0")}`));
  await prisma.atividade.deleteMany({ where: { OR: [{ relacionados: { hasSome: marcas } }, { acao: { startsWith: "contaAPagar." }, alvoCodigo: null, quando: { gte: COMECO } }] } });
  await prisma.contaAPagar.deleteMany({ where: { nomeDoCredor: { startsWith: "ZZ AT" } } });
  await prisma.pedidoDeCompra.deleteMany({ where: { fornecedor: { nome: { startsWith: "ZZ AT" } } } });
  await prisma.fornecedor.deleteMany({ where: { nome: { startsWith: "ZZ AT" } } });
  await prisma.categoriaDeDespesa.deleteMany({ where: { nome: { startsWith: "ZZ AT" } } });
}
async function limparDados() {
  await limparFinanceiro();
  await limparAPagar();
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

// --- acoes do Financeiro (contas a receber, 25/12/2026) -------------------------------------------------------------
{
  const financeiro = await import("../src/app/financeiro/receber/acoes.js");
  const { hojeEmSaoPaulo } = await import("../src/lib/propostas/regras.js");
  const HOJE = hojeEmSaoPaulo();
  const pedido = await prisma.pedidoDeVenda.create({
    data: {
      origem: "BLING", canal: "BLING", idExterno: "ZZ-AT-V1", numero: "ZZ-AT-V1", dataDaVenda: new Date(), atualizadoNaOrigemEm: new Date(), nomeDoComprador: "ZZ AT Comprador",
      enderecoDeEntrega: {}, status: "PAGO", statusDaOrigem: "x", pagamento: [], envio: {}, historico: [], totalProdutos: 100, desconto: 0, freteCobrado: 0, total: 100,
    },
  });
  const criadas = await noNext(() => financeiro.criarContasAcao({ nome: "ZZ AT Cliente", descricao: "Conserto", valor: 100, parcelas: 2, primeiroVencimento: HOJE }));
  const [primeira, segunda] = criadas.contas ?? [];
  await prisma.contaFinanceira.update({ where: { id: primeira.id }, data: { pedidoId: pedido.id } });
  const daConta = async (conta) => (await banco.listarAtividades({ codigo: conta.codigo, tipo: "conta", direcao: "asc" })).linhas;

  const [criou] = await daConta(segunda);
  conferir("financeiro: criar registra todas as parcelas numa linha", [criou?.acao, criou?.alvoCodigo, criou?.relacionados, criou?.resumo], ["conta.criar", primeira.codigo, criadas.contas.map((c) => `conta:${c.codigo}`), "Criou 2 contas a receber de ZZ AT Cliente (R$100,00)"]);

  const recebeu = await noNext(() => financeiro.receberContaAcao(primeira.id, { valor: 20, data: HOJE, faltaVista: 50 }));
  const doReceber = (await daConta(primeira)).at(-1);
  conferir("financeiro: receber registra a conta e a venda", [recebeu.ok, doReceber?.acao, doReceber?.relacionados, doReceber?.antes?.valorBaixado, doReceber?.depois?.valorBaixado, doReceber?.depois?.status], [true, "conta.receber", [`conta:${primeira.codigo}`, `pedidoDeVenda:${pedido.numeroDaVenda}`], "0", "20", "PARCIAL"]);
  conferir("financeiro: a venda acha o recebimento", (await banco.listarAtividades({ codigo: String(pedido.numeroDaVenda), tipo: "pedidoDeVenda" })).linhas[0]?.acao, "conta.receber");

  const mudou = await noNext(() => financeiro.receberContaAcao(primeira.id, { valor: 50, data: HOJE, faltaVista: 50 }));
  conferir("financeiro: falta que mudou volta com mudou", mudou, { ok: false, erro: "O valor que falta mudou (era R$50,00, agora R$30,00).", mudou: true });
  conferir("financeiro: e a recusa fica registrada", [(await daConta(primeira)).at(-1)?.resultado, (await daConta(primeira)).at(-1)?.mensagem], ["recusado", mudou.erro]);

  const lote = await noNext(() => financeiro.receberContasAcao([primeira.id, segunda.id], { data: HOJE, faltaVista: { [primeira.id]: 1, [segunda.id]: 50 } }));
  const doLote = (await daConta(segunda)).at(-1);
  conferir("financeiro: lote numa linha so, com a recusada", [lote.recebidas.length, lote.recusadas[0]?.mudou, doLote?.acao, doLote?.resumo, doLote?.relacionados.includes(`conta:${primeira.codigo}`)], [1, true, "conta.receberLote", "Recebeu 1 conta (R$50,00) · 1 recusada", true]);

  await noNext(() => financeiro.desfazerBaixaAcao(recebeu.baixa.id));
  conferir("financeiro: a data do recebimento desfeito e o dia", (await daConta(primeira)).at(-1)?.antes?.data, HOJE);
  await noNext(() => financeiro.editarContaAcao(primeira.id, { documento: "54988990008", vencimento: "2027-03-01" }));
  // O MCP passa toda hora UTC para Brasilia: um vencimento gravado como instante apareceria na vespera.
  const { horasDeBrasilia } = await import("../src/lib/mcp/horario.js");
  const doEditar = horasDeBrasilia((await daConta(primeira)).at(-1));
  conferir("financeiro: vencimento e o dia, tambem pelo MCP", [doEditar?.antes?.vencimento, doEditar?.depois?.vencimento], [HOJE, "2027-03-01"]);
  conferir("financeiro: numero do boleto que parece telefone nao e mascarado", doEditar?.depois?.numeroDoDocumento, "54988990008");
  await noNext(() => financeiro.anotarCobrancaAcao(primeira.id, { texto: "Prometeu pagar" }));
  const formulario = new FormData();
  formulario.set("contaId", primeira.id);
  formulario.set("tipo", "BOLETO");
  formulario.set("arquivo", new File([Buffer.from("%PDF-1.4 teste")], "boleto 529.982.247-25.pdf"));
  const anexou = await noNext(() => financeiro.anexarAcao(formulario));
  const lida = await noNext(() => financeiro.lerContaAcao(primeira.id));
  conferir("financeiro: ler traz a conta inteira", [lida.ok, lida.conta?.anexos.length, lida.conta?.baixas[0]?.desfeitaPor, lida.conta?.cobrancas[0]?.texto], [true, 1, "pc", "Prometeu pagar"]);
  conferir("financeiro: ler nao registra", (await daConta(primeira)).some((l) => l.acao.includes("ler")), false);
  await noNext(() => financeiro.excluirAnexoAcao(anexou.anexo?.id));
  conferir("financeiro: o CPF no nome do anexo nao entra no registro", JSON.stringify(await daConta(primeira)).includes("529.982"), false);
  await noNext(() => financeiro.cancelarContaAcao(primeira.id, "venda desfeita"));
  conferir(
    "financeiro: cada acao com o nome dela",
    (await daConta(primeira)).map((l) => l.acao),
    ["conta.criar", "conta.receber", "conta.receber", "conta.receberLote", "conta.desfazerBaixa", "conta.editar", "conta.cobranca", "conta.anexar", "conta.excluirAnexo", "conta.cancelar"],
  );

  const semConta = await noNext(() => financeiro.receberContaAcao(null, null));
  conferir("financeiro: argumento torto e recusado, nao derruba", semConta.ok, false);
  conferir("financeiro: objeto no lugar do id tambem", (await noNext(() => financeiro.receberContaAcao({ contains: "" }, { valor: 1, data: HOJE, contaBancariaId: { x: 1 } }))).ok, false);

  console.log("(a proxima linha de erro e do teste)");
  conferir("financeiro: o que falha antes do lote comecar tambem volta como frase", await noNext(() => financeiro.receberContasAcao([Object.create(null)], { data: HOJE })).catch((erro) => erro.name), { ok: false, incerta: true, erro: "Não foi possível concluir. Confira a conta antes de tentar de novo." });

  await noNext(() => financeiro.salvarContaBancariaAcao({ nome: "ZZ AT Banco" }));
  const { config } = await lerConfig();
  await noNext(() => financeiro.salvarConfigFinanceiraAcao({ telegramHora: config.telegramHora }));
  const doDinheiro = await prisma.atividade.findMany({ where: { acao: { in: ["conta.bancaria", "conta.config"] } }, orderBy: { quando: "desc" }, take: 2 });
  conferir("financeiro: conta bancaria e configuracao", doDinheiro.map((l) => [l.acao, l.resultado, l.resumo]), [["conta.config", "ok", "Salvou a configuração do Financeiro"], ["conta.bancaria", "ok", "Salvou a conta bancária ZZ AT Banco"]]);

  // Quem nao tem o acesso e barrado em TODA acao, e nada e gravado.
  process.env.RISE_SIMULAR_LOGIN = "zz-at-sem-acesso";
  const barradas = {};
  for (const [nome, acao] of Object.entries(financeiro)) barradas[nome] = await noNext(() => acao(segunda.id, { nome: "ZZ AT Barrada", valor: 1, texto: "x" }));
  delete process.env.RISE_SIMULAR_LOGIN;
  conferir("financeiro: sem acesso, as 13 acoes recusam", Object.values(barradas).map((r) => [r.ok, r.erro.startsWith("Sem permissão")]), Array(13).fill([false, true]));

  // Com acesso pela metade: cada nivel libera so o dele, e sem o dado financeiro nada passa.
  const comAcesso = async (permissoes, trabalho) => {
    const papel = await prisma.funcaoRise.create({ data: { nome: "ZZ AT Papel", permissoes: { create: Object.entries(permissoes).map(([recurso, nivel]) => ({ recurso, nivel })) } } });
    await prisma.usuarioRise.create({ data: { login: "zz-at-parcial", nome: "ZZ AT Parcial", funcoes: { create: { funcaoId: papel.id } } } });
    process.env.RISE_SIMULAR_LOGIN = "zz-at-parcial";
    try {
      return await trabalho();
    } finally {
      delete process.env.RISE_SIMULAR_LOGIN;
      await limparAcessos();
    }
  };
  const [aberta] = (await noNext(() => financeiro.criarContasAcao({ nome: "ZZ AT Aberta", valor: 10, parcelas: 1, primeiroVencimento: HOJE }))).contas;
  const soEditar = await comAcesso({ "tela.financeiro": "ver", "tela.financeiro.receber": "editar", "dado.financeiro": "ver" }, () =>
    noNext(async () => [
      await financeiro.editarContaAcao(aberta.id, { observacoes: "ok" }),
      await financeiro.cancelarContaAcao(aberta.id, "sem poder"),
      await financeiro.receberContaAcao(aberta.id, { valor: 10, data: HOJE }),
      await financeiro.receberContasAcao([aberta.id], { data: HOJE }),
    ]),
  );
  conferir("financeiro: quem so edita nao cancela nem recebe", soEditar.map((r) => [r.ok, r.erro?.startsWith("Sem permissão") ?? null]), [[true, null], [false, true], [false, true], [false, true]]);
  const loteBarrado = (await prisma.atividade.findMany({ where: { login: "zz-at-parcial", acao: "conta.receberLote" } }))[0];
  conferir("financeiro: lote barrado nao le as contas", [loteBarrado?.resultado, loteBarrado?.relacionados, loteBarrado?.resumo], ["recusado", [], "Tentou receber 1 conta"]);
  const semODado = await comAcesso({ "tela.financeiro": "excluir", "tela.financeiro.receber": "excluir", "acao.financeiro.baixar": "executar" }, () =>
    noNext(async () => {
      const respostas = [];
      for (const acao of Object.values(financeiro)) respostas.push(await acao(aberta.id, { nome: "ZZ AT Barrada", valor: 1, data: HOJE, texto: "x" }));
      return respostas;
    }),
  );
  conferir("financeiro: tudo menos o dado financeiro, as 13 recusam", semODado.map((r) => r.erro?.startsWith("Sem permissão") ?? r), Array(13).fill(true));

  async function lerConfig() {
    const { lerConfigFinanceira } = await import("../src/lib/financeiro/banco.js");
    return { config: await lerConfigFinanceira() };
  }
  await limparFinanceiro();
}

// --- acoes de Contas a pagar (25/12/2026) ---------------------------------------------------------------------------
{
  const pagar = await import("../src/app/financeiro/pagar/acoes.js").catch((erro) => ({ falhou: erro.code }));
  conferir("a pagar: o arquivo de acoes existe", pagar.falhou ?? null, null);
  if (!pagar.falhou) await conferirAPagar(pagar);
  await limparAPagar();
}

async function conferirAPagar(pagar) {
  const { hojeEmSaoPaulo } = await import("../src/lib/propostas/regras.js");
  const { lerConfigDoAPagar } = await import("../src/lib/financeiro/pagar/banco.js");
  const HOJE = hojeEmSaoPaulo();
  const NOMES = Object.keys(pagar).length;
  const fornecedor = await prisma.fornecedor.create({ data: { nome: "ZZ AT Fornecedor" } });
  const { _max } = await prisma.pedidoDeCompra.aggregate({ _max: { numero: true } });
  const pedido = await prisma.pedidoDeCompra.create({ data: { numero: (_max.numero ?? 0) + 1, fornecedorId: fornecedor.id } });
  const pc = `PC-${String(pedido.numero).padStart(4, "0")}`;
  const nova = { nome: "ZZ AT Credor", categoriaId: "outras", descricao: "Aluguel", valor: 100, parcelas: 2, primeiroVencimento: HOJE, pedidoDeCompraId: pedido.id };
  const criadas = await noNext(() => pagar.criarContasAPagarAcao(nova));
  const [primeira, segunda] = criadas.contas ?? [];
  const daConta = async (conta) => (await banco.listarAtividades({ codigo: conta.codigo, tipo: "conta", direcao: "asc" })).linhas;
  const [criou] = await daConta(segunda);
  conferir(
    "a pagar: criar registra as parcelas e o pedido numa linha",
    [criou?.acao, criou?.alvoCodigo, criou?.relacionados, criou?.resumo],
    ["contaAPagar.criar", primeira.codigo, [...criadas.contas.map((c) => `conta:${c.codigo}`), `pedidoDeCompra:${pc}`], "Criou 2 contas a pagar de ZZ AT Credor (R$100,00)"],
  );

  // R23: sem o que faltava na tela, um pagamento parcial repetido entraria duas vezes.
  const semFalta = await noNext(() => pagar.pagarContaAcao(primeira.id, { valor: 20, data: HOJE }));
  conferir("a pagar: pagar sem faltaVista recusa com frase, e registra", [semFalta.ok, /quanto falta/.test(semFalta.erro), (await daConta(primeira)).at(-1)?.resultado], [false, true, "recusado"]);
  conferir("a pagar: faltaVista em branco tambem recusa", (await noNext(() => pagar.pagarContaAcao(primeira.id, { valor: 20, data: HOJE, faltaVista: "" }))).erro, semFalta.erro);
  for (const [nome, faltasVistas] of [["sem o mapa", undefined], ["com uma conta fora dele", { [primeira.id]: 50 }]]) {
    const r = await noNext(() => pagar.pagarContasAcao([primeira.id, segunda.id], { data: HOJE, faltasVistas }));
    conferir(`a pagar: lote ${nome} recusa inteiro`, [r.ok, /quanto falta/.test(r.erro), await prisma.pagamentoDeContaAPagar.count({ where: { conta: { nomeDoCredor: "ZZ AT Credor" } } })], [false, true, 0]);
  }

  const pagou = await noNext(() => pagar.pagarContaAcao(primeira.id, { valor: 20, juros: 2, desconto: 1, data: HOJE, faltaVista: 50 }));
  const doPagar = (await daConta(primeira)).at(-1);
  conferir(
    "a pagar: pagar registra a conta, o pedido e o que saiu do banco",
    [pagou.ok, doPagar?.acao, doPagar?.relacionados, doPagar?.antes?.valorPago, doPagar?.depois?.valorPago, doPagar?.depois?.status, doPagar?.depois?.pagamento?.valorEmReais, doPagar?.resumo],
    [true, "contaAPagar.pagar", [`conta:${primeira.codigo}`, `pedidoDeCompra:${pc}`], "0", "20", "PARCIAL", 21, `Pagou R$20,00 da conta ${primeira.codigo} (ZZ AT Credor)`],
  );
  conferir("a pagar: o pedido de compra acha o pagamento", (await banco.listarAtividades({ codigo: pc, tipo: "pedidoDeCompra" })).linhas[0]?.acao, "contaAPagar.pagar");
  const mudou = await noNext(() => pagar.pagarContaAcao(primeira.id, { valor: 20, data: HOJE, faltaVista: 50 }));
  conferir("a pagar: o mesmo pagamento de novo volta com mudou", [mudou.ok, mudou.mudou, (await daConta(primeira)).at(-1)?.mensagem], [false, true, mudou.erro]);

  const lote = await noNext(() => pagar.pagarContasAcao([primeira.id, segunda.id], { data: HOJE, faltasVistas: { [primeira.id]: 1, [segunda.id]: 50 } }));
  const doLote = (await daConta(segunda)).at(-1);
  conferir(
    "a pagar: lote numa linha so, com a recusada",
    [lote.pagas.length, lote.recusadas[0]?.mudou, doLote?.acao, doLote?.resumo, doLote?.relacionados.includes(`conta:${primeira.codigo}`)],
    [1, true, "contaAPagar.pagarLote", "Pagou 1 conta (R$50,00) · 1 recusada", true],
  );

  await noNext(() => pagar.desfazerPagamentoAcao(pagou.pagamento.id));
  const doDesfazer = (await daConta(primeira)).at(-1);
  conferir("a pagar: desfazer guarda o dia e o status de antes", [doDesfazer?.acao, doDesfazer?.antes?.data, doDesfazer?.antes?.status, doDesfazer?.depois?.status], ["contaAPagar.desfazerPagamento", HOJE, "PARCIAL", "ABERTA"]);
  await noNext(() => pagar.editarContaAPagarAcao(primeira.id, { documento: "54988990008", vencimento: "2027-03-01", categoriaId: "taxas" }));
  const doEditar = (await daConta(primeira)).at(-1);
  conferir(
    "a pagar: editar mostra dia, boleto sem mascara e o nome da categoria",
    [doEditar?.antes?.vencimento, doEditar?.depois?.vencimento, doEditar?.depois?.numeroDoDocumento, Boolean(doEditar?.antes?.categoria) && doEditar.antes.categoria !== doEditar?.depois?.categoria],
    [HOJE, "2027-03-01", "54988990008", true],
  );
  const formulario = new FormData();
  formulario.set("contaId", primeira.id);
  formulario.set("tipo", "NOTA_FISCAL");
  formulario.set("arquivo", new File([Buffer.from("%PDF-1.4 teste")], "nota 529.982.247-25.pdf"));
  const anexou = await noNext(() => pagar.anexarNaContaAPagarAcao(formulario));
  await prisma.comprovanteDePagamentoCompra.create({ data: { pedidoId: pedido.id, arquivo: `${"a".repeat(32)}.pdf`, nomeOriginal: "pix ZZ.pdf" } });
  const lida = await noNext(() => pagar.lerContaAPagarAcao(primeira.id));
  conferir("a pagar: ler traz a conta e os arquivos do pedido", [lida.ok, lida.conta?.anexos.length, lida.conta?.pagamentos[0]?.desfeitoPor, lida.conta?.anexosDoPedido?.map((a) => a.nomeOriginal)], [true, 1, "pc", ["pix ZZ.pdf"]]);
  await noNext(() => pagar.excluirAnexoDaContaAPagarAcao(anexou.anexo?.id));
  conferir("a pagar: o CPF no nome do anexo nao entra no registro", JSON.stringify(await daConta(primeira)).includes("529.982"), false);
  await noNext(() => pagar.cancelarContaAPagarAcao(primeira.id, "servico desfeito"));
  const reaberta = await noNext(() => pagar.reabrirContaAPagarAcao(primeira.id));
  const doReabrir = (await daConta(primeira)).at(-1);
  conferir("a pagar: reabrir registra o status de antes e o de depois", [reaberta.ok, doReabrir?.antes?.status, doReabrir?.depois?.status, doReabrir?.resumo], [true, "CANCELADA", "ABERTA", `Reabriu a conta ${primeira.codigo} (ZZ AT Credor)`]);
  conferir(
    "a pagar: cada acao com o nome dela, e ler nao registra",
    (await daConta(primeira)).map((l) => l.acao.replace("contaAPagar.", "")),
    ["criar", "pagar", "pagar", "pagarLote", "pagarLote", "pagar", "pagar", "pagarLote", "desfazerPagamento", "editar", "anexar", "excluirAnexo", "cancelar", "reabrir"],
  );
  conferir("a pagar: toda acao tem nome na tela Atividades", (await daConta(primeira)).filter((l) => regras.rotuloDaAcao(l.acao) === l.acao).length, 0);

  conferir("a pagar: argumento torto e recusado, nao derruba", (await noNext(() => pagar.pagarContaAcao(null, null))).ok, false);
  console.log("(a proxima linha de erro e do teste)");
  conferir("a pagar: o que falha antes do lote comecar volta como frase", (await noNext(() => pagar.pagarContasAcao([Object.create(null)], { data: HOJE })).catch((erro) => erro.name)).incerta, true);

  await noNext(() => pagar.salvarCategoriaAcao({ nome: "ZZ AT Categoria" }));
  await noNext(async () => pagar.salvarConfigDoAPagarAcao({ desde: (await lerConfigDoAPagar()).desde }));
  const gerais = await prisma.atividade.findMany({ where: { acao: { in: ["contaAPagar.categoria", "contaAPagar.config"] } }, orderBy: { quando: "desc" }, take: 2 });
  conferir("a pagar: categoria e configuracao", gerais.map((l) => [l.resultado, l.resumo]), [["ok", "Salvou a configuração de Contas a pagar"], ["ok", "Salvou a categoria de despesa ZZ AT Categoria"]]);

  // Cada nivel libera so o dele, e sem o dado financeiro nada passa.
  const comAcesso = async (permissoes, trabalho) => {
    const papel = await prisma.funcaoRise.create({ data: { nome: "ZZ AT Papel", permissoes: { create: Object.entries(permissoes).map(([recurso, nivel]) => ({ recurso, nivel })) } } });
    await prisma.usuarioRise.create({ data: { login: "zz-at-parcial", nome: "ZZ AT Parcial", funcoes: { create: { funcaoId: papel.id } } } });
    process.env.RISE_SIMULAR_LOGIN = "zz-at-parcial";
    try {
      return await noNext(trabalho);
    } finally {
      delete process.env.RISE_SIMULAR_LOGIN;
      await limparAcessos();
    }
  };
  const barrada = (r) => r.ok === false && r.erro?.startsWith("Sem permissão") === true;
  const [aberta] = (await noNext(() => pagar.criarContasAPagarAcao({ ...nova, valor: 10, parcelas: 1 }))).contas;
  const emTodas = async () => {
    const respostas = [];
    for (const acao of Object.values(pagar)) respostas.push(barrada(await acao(aberta.id, { nome: "ZZ AT Barrada", valor: 1, data: HOJE, faltaVista: 10 })));
    return respostas;
  };
  conferir("a pagar: sem acesso nenhum, todas recusam", await comAcesso({ "tela.painel": "ver" }, emTodas), Array(NOMES).fill(true));
  conferir(
    "a pagar: tudo menos o dado financeiro, todas recusam",
    await comAcesso({ "tela.financeiro": "excluir", "tela.financeiro.pagar": "excluir", "acao.financeiro.pagar": "executar" }, emTodas),
    Array(NOMES).fill(true),
  );
  const VER = { "tela.financeiro": "ver", "dado.financeiro": "ver" };
  const tentar = async () => {
    const lidaAgora = await pagar.lerContaAPagarAcao(aberta.id);
    return [
      lidaAgora.ok && lidaAgora.conta.anexosDoPedido.length,
      !barrada(await pagar.editarContaAPagarAcao(aberta.id, { observacoes: "ok" })),
      !barrada(await pagar.cancelarContaAPagarAcao(aberta.id, "x")),
      !barrada(await pagar.reabrirContaAPagarAcao(aberta.id)),
      !barrada(await pagar.pagarContaAcao(aberta.id, { valor: 1, data: HOJE, faltaVista: 999 })),
      !barrada(await pagar.pagarContasAcao([aberta.id], { data: HOJE, faltasVistas: { [aberta.id]: 999 } })),
    ];
  };
  const buscar = async () => [await pagar.buscarFornecedoresAcao("ZZ AT Forn"), await pagar.buscarPedidosDeCompraAcao(pc)];
  const [semCadastro, semCompras] = await comAcesso({ ...VER, "tela.financeiro.pagar": "editar" }, buscar);
  conferir("a pagar: sem Compras a busca de pedido recusa; o CNPJ so com o cadastro", [semCadastro.fornecedores.map((f) => Object.keys(f)), barrada(semCompras), semCompras.pedidos], [[["id", "nome"]], true, []]);
  const [comCadastro, comCompras] = await comAcesso({ ...VER, "tela.financeiro.pagar": "editar", "tela.compras": "ver", "tela.compras.pedidos": "ver", "tela.cadastros": "ver", "tela.cadastros.fornecedores": "ver" }, buscar);
  conferir("a pagar: com os acessos a busca traz os dois", [Object.keys(comCadastro.fornecedores[0]), comCompras.pedidos.map((p) => p.id)], [["id", "nome", "documento"], [pedido.id]]);
  conferir("a pagar: quem so ve le, sem os arquivos do pedido", await comAcesso({ ...VER, "tela.financeiro.pagar": "ver" }, tentar), [0, false, false, false, false, false]);
  conferir("a pagar: quem edita nao cancela nem paga; com Compras ve os arquivos", await comAcesso({ ...VER, "tela.financeiro.pagar": "editar", "tela.compras": "ver", "tela.compras.pedidos": "ver" }, tentar), [1, true, false, false, false, false]);
  conferir("a pagar: excluir libera cancelar e reabrir", await comAcesso({ ...VER, "tela.financeiro.pagar": "excluir" }, tentar), [0, true, true, true, false, false]);
  conferir("a pagar: quem paga nao edita", await comAcesso({ ...VER, "tela.financeiro.pagar": "ver", "acao.financeiro.pagar": "executar" }, tentar), [0, false, false, false, true, true]);
}

// Guarda estatico: toda acao da lista passa pelo comAtividade (acao nova de Produtos nao nasce sem registro).
const { readFileSync } = await import("node:fs");
const ACOES_QUE_REGISTRAM = {
  "src/app/produtos/acoes.js": ["salvarProduto", "removerArquivo", "definirImagemPrincipal", "excluirProduto", "alternarConferido", "salvarFornecedorDoProduto", "definirFornecedorPadrao", "removerFornecedorDoProduto", "salvarConcorrenteDoProduto", "removerConcorrenteDoProduto"],
  "src/app/produtos/acoes-edicao-rapida.js": ["salvarLocalizacao", "salvarPrecoVenda", "ajustarEstoque"],
  "src/app/produtos/acoes-nao-anunciar.js": ["marcarNaoAnunciar"],
  "src/app/produtos/acoes-bling.js": ["sincronizarComBling", "cadastrarProdutoNoBling", "enviarEstoqueAoBling"],
  "src/app/produtos/acoes-li.js": ["sincronizarComLI", "cadastrarProdutoNaLI", "completarCadastroNaLI"],
  "src/app/financeiro/receber/acoes.js": ["receberContaAcao", "receberContasAcao", "desfazerBaixaAcao", "criarContasAcao", "editarContaAcao", "cancelarContaAcao", "anotarCobrancaAcao", "anexarAcao", "excluirAnexoAcao", "salvarContaBancariaAcao", "salvarConfigFinanceiraAcao"],
  "src/app/financeiro/pagar/acoes.js": ["tirarDaFaturaAcao", "devolverAFaturaAcao", "ajustarFaturaAcao", "excluirAjusteAcao", "pagarContaAcao", "pagarContasAcao", "desfazerPagamentoAcao", "criarContasAPagarAcao", "editarContaAPagarAcao", "cancelarContaAPagarAcao", "reabrirContaAPagarAcao", "anexarNaContaAPagarAcao", "excluirAnexoDaContaAPagarAcao", "salvarCategoriaAcao", "salvarConfigDoAPagarAcao", "salvarCartaoAcao", "salvarPadraoDoSiteAcao", "salvarModeloAcao", "mudarSituacaoDoModeloAcao"],
  "src/app/compras/acoes.js": ["definirComoFoiPagaAcao"],
  "src/app/integracoes/acoes.js": ["salvarChavesAction", "desconectarAction"],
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
conferir("guarda: as acoes de Produtos, do Financeiro e da chave do Pagali registram", semRegistro, []);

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
