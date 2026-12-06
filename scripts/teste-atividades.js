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

// --- fim ------------------------------------------------------------------------------------------------------------
console.log(`\n${total - falhas} de ${total} ok${falhas ? `, ${falhas} FALHA(S)` : ""}${MANTER ? " (dados mantidos)" : ""}`);
process.exit(falhas ? 1 : 0);
