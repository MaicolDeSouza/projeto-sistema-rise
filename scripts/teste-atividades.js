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

// --- registrador e consulta no banco --------------------------------------------------------------------------------
const { prisma } = await import("../src/lib/db.js");
const banco = await import("../src/lib/atividades/banco.js");

const DIA = 24 * 60 * 60 * 1000;
async function limparDados() {
  await prisma.atividade.deleteMany({
    where: { OR: [{ login: { startsWith: "zz-at-" } }, { alvoCodigo: { startsWith: "ZZ-AT-" } }, { relacionados: { hasSome: ["produto:ZZ-AT-1", "produto:ZZ-AT-2", "produto:ZZ-AT-3", "produto:ZZ-AT-4", "produto:ZZ-AT-5", "produto:ZZ-AT-6", "produto:ZZ-AT-6B", "produto:ZZ-AT-9"] } }] },
  });
  await prisma.produto.deleteMany({ where: { sku: { startsWith: "ZZ-AT-" } } });
}
await limparDados();

const ANDREA = { quem: { login: "zz-at-andrea", nome: "Andrea" } };
await banco.registrarAtividade({ acao: "produto.excluir", alvo: { tipo: "produto", id: "x", codigo: "ZZ-AT-1" }, resumo: "Excluiu" }, ANDREA);
const gravada = await prisma.atividade.findFirst({ where: { login: "zz-at-andrea", acao: "produto.excluir" } });
conferir("registrar: grava com a marca do alvo, origem tela e ok", [gravada?.relacionados, gravada?.origem, gravada?.resultado, gravada?.nome], [["produto:ZZ-AT-1"], "tela", "ok", "Andrea"]);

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
  { linha: () => ({ alvo: { tipo: "produto", id: "y", codigo: "ZZ-AT-2" }, resumo: "Tentou excluir" }) },
  async () => recusa,
  ANDREA,
);
const recusada = await prisma.atividade.findFirst({ where: { login: "zz-at-andrea", alvoCodigo: "ZZ-AT-2" } });
conferir("comAtividade: recusa grava recusado com a frase", [recusada?.resultado, recusada?.mensagem, devolvido === recusa], ["recusado", "Tem anúncio publicado", true]);

const porCampo = await banco.comAtividade("produto.salvar", { linha: () => ({ alvo: { tipo: "produto", codigo: "ZZ-AT-3" }, resumo: "Salvou" }) }, async () => ({ ok: false, erros: { sku: "Já existe" } }), ANDREA);
const deCampo = await prisma.atividade.findFirst({ where: { login: "zz-at-andrea", alvoCodigo: "ZZ-AT-3" } });
conferir("comAtividade: erro por campo vira a mensagem", [porCampo.ok, deCampo?.mensagem], [false, "sku: Já existe"]);

let chegou = null;
try {
  await banco.comAtividade("produto.preco", { linha: () => ({ alvo: { tipo: "produto", codigo: "ZZ-AT-4" }, resumo: "Preço" }) }, async () => {
    throw new Error("quebrou");
  }, ANDREA);
} catch (erro) {
  chegou = erro.message;
}
const comErro = await prisma.atividade.findFirst({ where: { login: "zz-at-andrea", alvoCodigo: "ZZ-AT-4" } });
conferir("comAtividade: trabalho que lanca grava erro e relanca", [chegou, comErro?.resultado, comErro?.mensagem], ["quebrou", "erro", "quebrou"]);

const leituraQuebrada = await banco.comAtividade(
  "produto.preco",
  { ler: async () => { throw new Error("ler"); }, linha: (_r, antes) => ({ alvo: { tipo: "produto", codigo: "ZZ-AT-9" }, resumo: "Preço", antes }) },
  async () => ({ ok: true }),
  ANDREA,
);
const semAntes = await prisma.atividade.findFirst({ where: { login: "zz-at-andrea", alvoCodigo: "ZZ-AT-9" } });
conferir("comAtividade: ler que lanca nao impede o trabalho", [leituraQuebrada.ok, semAntes?.resultado, semAntes?.antes], [true, "ok", null]);

conferir("listar: acha pelo codigo", (await banco.listarAtividades({ codigo: "ZZ-AT-1" })).linhas.map((l) => l.acao), ["produto.excluir"]);
conferir("listar: com outro tipo nao acha", (await banco.listarAtividades({ codigo: "ZZ-AT-1", tipo: "pedidoDeVenda" })).total, 0);

await prisma.atividade.create({ data: { login: "zz-at-noite", nome: "Noite", origem: "tela", acao: "produto.preco", resultado: "ok", resumo: "tarde da noite", relacionados: [], quando: new Date("2026-12-07T02:30:00Z") } });
conferir("listar: 23:30 de SP entra no dia 06", (await banco.listarAtividades({ login: "zz-at-noite", de: "2026-12-06", ate: "2026-12-06" })).total, 1);
conferir("listar: e nao entra no dia 07", (await banco.listarAtividades({ login: "zz-at-noite", de: "2026-12-07", ate: "2026-12-07" })).total, 0);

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

// --- fim ------------------------------------------------------------------------------------------------------------
if (!MANTER) await limparDados();
await prisma.$disconnect();
console.log(`\n${total - falhas} de ${total} ok${falhas ? `, ${falhas} FALHA(S)` : ""}${MANTER ? " (dados mantidos)" : ""}`);
process.exit(falhas ? 1 : 0);
