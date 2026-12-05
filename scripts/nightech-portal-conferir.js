/**
 * Confere o catalogo do portal B2B da Nightech SEM GRAVAR NADA (04/12/2026): entra com NIGHTECH_SENHA, baixa
 * `/api/catalogo`, le pelo mesmo `lerArquivo` da varredura e compara com o que o banco tem da fonte Nightech (codigos em
 * comum, preco e estoque diferentes, os que so existem de um lado). Serve para conferir a senha e o leitor antes do
 * primeiro "Atualizar dados" pelo portal.
 *
 *   node scripts/nightech-portal-conferir.js
 *
 * NA VPS (o arquivo viaja pela entrada do comando):
 *
 *   ssh -i ~/.ssh/rise_vps rise@179.199.150.221 \
 *     "cd /srv/rise/app && docker compose exec -T worker node --input-type=module -" < scripts/nightech-portal-conferir.js
 */
import { existsSync } from "node:fs";
import { register } from "node:module";
import { pathToFileURL } from "node:url";

const RAIZ = existsSync("/app/scripts/resolver-alias.js") ? "/app" : process.cwd();
if (RAIZ !== "/app") await import("dotenv/config");
register(pathToFileURL(`${RAIZ}/scripts/resolver-alias.js`), pathToFileURL(`${RAIZ}/`));

const { prisma } = await import(pathToFileURL(`${RAIZ}/src/lib/db.js`).href);
const { baixarCatalogoDaNightech } = await import(pathToFileURL(`${RAIZ}/src/lib/coleta/portal-nightech.js`).href);
const { lerArquivo } = await import(pathToFileURL(`${RAIZ}/src/lib/coleta/arquivos.js`).href);

try {
  const baixado = await baixarCatalogoDaNightech({ senha: process.env.NIGHTECH_SENHA });
  if (baixado.erro) {
    console.log(`ERRO: ${baixado.erro}`);
    process.exitCode = 1;
  } else {
    const [arquivo] = baixado.arquivos;
    const lido = await lerArquivo({ nome: arquivo.nome, bytes: arquivo.bytes, fonte: { name: "Nightech", type: "FORNECEDOR" } });
    const produtos = lido.produtos;
    const comEstoque = produtos.filter((p) => p.stock?.quantity > 0).length;
    const aChegar = produtos.filter((p) => p.stock?.aChegar > 0).length;
    console.log(`Portal: ${(arquivo.bytes.length / 1024).toFixed(0)} KB, ${produtos.length} produtos (${comEstoque} com estoque, ${aChegar} a chegar), origem "${lido.origem}"`);
    if (lido.avisos?.length) console.log(`Avisos: ${lido.avisos.join(" | ")}`);

    const fonte = await prisma.fonteColeta.findFirst({ where: { dominio: { contains: "nightech" } }, select: { id: true, nome: true, dominio: true, listaArquivos: true, listaEnviadaEm: true } });
    if (!fonte) {
      console.log("Fonte Nightech não encontrada no banco.");
    } else {
      const noBanco = await prisma.produtoColetado.findMany({
        where: { fonteId: fonte.id },
        select: { codigo: true, precoNormal: true, quantidade: true, aChegar: true },
      });
      const doBanco = new Map(noBanco.filter((p) => p.codigo && p.codigo !== "N/A").map((p) => [p.codigo, p]));
      const doPortal = new Map(produtos.map((p) => [p.code, p]));
      const comuns = [...doPortal.keys()].filter((c) => doBanco.has(c));
      const precoDiferente = comuns.filter((c) => Number(doBanco.get(c).precoNormal ?? NaN) !== doPortal.get(c).prices?.normal);
      const estoqueDiferente = comuns.filter((c) => (doBanco.get(c).quantidade ?? null) !== (doPortal.get(c).stock?.quantity ?? null));
      const soNoPortal = [...doPortal.keys()].filter((c) => !doBanco.has(c));
      const soNoBanco = [...doBanco.keys()].filter((c) => !doPortal.has(c));
      const nomes = Array.isArray(fonte.listaArquivos) ? fonte.listaArquivos.map((a) => a?.nome ?? a) : fonte.listaArquivos;
      console.log(`Banco (${fonte.nome}, ${fonte.dominio}): ${noBanco.length} produtos; lista atual: ${JSON.stringify(nomes)} de ${fonte.listaEnviadaEm?.toISOString?.() ?? "—"}`);
      console.log(`Em comum pelo código: ${comuns.length}; preço diferente: ${precoDiferente.length}; estoque diferente: ${estoqueDiferente.length}`);
      console.log(`Só no portal: ${soNoPortal.length} (ex.: ${soNoPortal.slice(0, 8).join(", ")})`);
      console.log(`Só no banco: ${soNoBanco.length} (ex.: ${soNoBanco.slice(0, 8).join(", ")})`);
      for (const c of precoDiferente.slice(0, 5)) console.log(`  preço ${c}: banco ${doBanco.get(c).precoNormal} → portal ${doPortal.get(c).prices?.normal}`);
      for (const c of estoqueDiferente.slice(0, 5)) console.log(`  estoque ${c}: banco ${doBanco.get(c).quantidade} → portal ${doPortal.get(c).stock?.quantity}`);
    }
    const exemplo = produtos.find((p) => p.stock?.aChegarPrevisao);
    if (exemplo) console.log(`Exemplo: ${exemplo.code} · R$${exemplo.prices.normal} · ${exemplo.stock.quantity} un. · ${exemplo.stock.aChegarPrevisao}`);
  }
} finally {
  await prisma.$disconnect();
}
