// 04/12/2026: mede o preco promocional da Loja Integrada num produto de TESTE criado so para isso (Opcao 1 do dono:
// "produto de teste" inativo, medir e apagar). O ZZ-TESTE-BLING nao existe mais na LI (404). Roda NA VPS, pelo stdin:
//   ssh ... 'cd /srv/rise/app && docker compose exec -T app node --input-type=module -' < dados/diag/medir-promocao-li-produto-teste.mjs
// Cria INATIVO (nao aparece na loja), grava cheio, grava promocional no MESMO corpo do gravarPreco de producao
// (cheio, custo, promocional, sob_consulta), le de volta, tira o promocional, le, e apaga o produto.
import { register } from "node:module";
import { pathToFileURL } from "node:url";
register(pathToFileURL("/app/scripts/resolver-alias.js"), pathToFileURL("/app/"));
const { clienteLojaIntegrada: li } = await import(pathToFileURL("/app/src/lib/integracoes/lojaIntegrada/client.js").href);

const SKU = "ZZ-TESTE-PROMO-LI";
const curto = (v) => JSON.stringify(v).slice(0, 700);
const preco = async (id, rotulo) => {
  const r = await li.get(`/produto_preco/${id}`);
  console.log(rotulo, "HTTP", r?.status, curto(r?.dados));
  return r;
};

const busca = await li.get("/produto", { sku: SKU, limit: 20 });
const mesmos = (busca?.dados?.objects ?? []).filter((p) => String(p.sku).toUpperCase() === SKU);
if (mesmos.length) { console.log("recusado: ja existe produto com", SKU, curto(mesmos.map((p) => ({ id: p.id, removido: p.removido, ativo: p.ativo })))); process.exit(1); }

const criado = await li.post("/produto", { sku: SKU, tipo: "normal", ativo: false, usado: false, nome: "ZZ TESTE PROMOCAO RISE - NAO COMPRAR" });
console.log("POST /produto HTTP", criado?.status, curto(criado?.dados));
const id = criado?.dados?.id;
if (!criado?.ok || !id) { console.log("recusado: a LI nao criou o produto"); process.exit(1); }

let apagado = false;
async function apagar() {
  if (apagado) return;
  apagado = true;
  const r = await li.delete(`/produto/${id}`);
  console.log("DELETE /produto/" + id, "HTTP", r?.status, curto(r?.dados));
  const depois = await li.get(`/produto/${id}`);
  console.log("RELIDO depois do DELETE HTTP", depois?.status, curto({ removido: depois?.dados?.removido, ativo: depois?.dados?.ativo }));
}
for (const sinal of ["SIGINT", "SIGTERM"]) process.on(sinal, async () => { await apagar(); process.exit(130); });

try {
  await preco(id, "PRECO AO NASCER");
  const base = { cheio: "50.00", custo: null, promocional: null, sob_consulta: false };
  const r1 = await li.put(`/produto_preco/${id}`, base);
  console.log("PUT cheio 50 HTTP", r1?.status, curto(r1?.dados));
  await preco(id, "DEPOIS DO CHEIO");
  const r2 = await li.put(`/produto_preco/${id}`, { ...base, promocional: "45.00" });
  console.log("PUT promocional 45 HTTP", r2?.status, curto(r2?.dados));
  await preco(id, "DEPOIS DO PROMOCIONAL");
  const r3 = await li.put(`/produto_preco/${id}`, { ...base, promocional: null });
  console.log("PUT promocional null HTTP", r3?.status, curto(r3?.dados));
  await preco(id, "DEPOIS DE TIRAR O PROMOCIONAL");
} finally {
  await apagar();
}
