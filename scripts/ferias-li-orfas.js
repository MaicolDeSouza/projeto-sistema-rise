/**
 * Ferias da LI orfas (15/12/2026): as ferias de 14/12 foram agendadas no formato antigo (uma config so na linha
 * MERCADO_LIVRE, com `li: true`), a rotina travou os produtos da LI e a mudanca "ML e LI independentes" passou a
 * ignorar o `li` antigo. A LI ficou "Sem ferias" com produtos sob consulta e nada que os solte.
 *
 * Sem argumento: so le. Com --confirmo: grava na linha LOJA_INTEGRADA as datas antigas ja com o "Desligar agora"
 * pedido; a rotina do worker entra em "saindo", devolve cada produto como estava e encerra.
 *
 * Uso: ssh -i ~/.ssh/rise_vps rise@<vps> "cd /srv/rise/app && docker compose exec -T app node --input-type=module - [--confirmo]" < scripts/ferias-li-orfas.js
 */
import pg from "pg";

const confirmo = process.argv.includes("--confirmo");
const cliente = new pg.Client({ connectionString: String(process.env.DATABASE_URL).replace(/\?.*$/, "") });
await cliente.connect();
try {
  const linhas = await cliente.query(`SELECT canal, ferias FROM "ConfigCanal" WHERE ferias IS NOT NULL`);
  const li = await cliente.query(
    `SELECT count(*) FILTER (WHERE bloqueado) AS bloqueados, count(*) FILTER (WHERE "sobConsultaOriginal") AS ja_eram,
            count(*) AS total, min("conferidoEm") AS primeiro, max("conferidoEm") AS ultimo FROM "FeriasDoProdutoLI"`,
  );
  console.log(JSON.stringify({ configs: linhas.rows, produtosLI: li.rows[0] }, null, 1));

  if (confirmo) {
    const doML = linhas.rows.find((l) => l.canal === "MERCADO_LIVRE")?.ferias ?? {};
    const daLI = linhas.rows.find((l) => l.canal === "LOJA_INTEGRADA")?.ferias;
    if (daLI?.ultimoDiaDePostagem) throw new Error("A LI ja tem ferias gravadas: nada feito.");
    if (Number(li.rows[0].bloqueados) === 0) throw new Error("Nenhum produto travado: nada feito.");
    const agora = new Date().toISOString();
    const ferias = {
      ultimoDiaDePostagem: doML.ultimoDiaDePostagem ?? "2026-12-14",
      volta: doML.volta ?? "2027-01-11",
      agendadoEm: doML.agendadoEm ?? agora,
      ligadoEm: li.rows[0].primeiro ? new Date(li.rows[0].primeiro).toISOString() : agora,
      desligarPedidoEm: agora,
    };
    await cliente.query(
      `INSERT INTO "ConfigCanal" ("canal", "ferias", "atualizadoEm") VALUES ('LOJA_INTEGRADA'::"Canal", $1::jsonb, now())
       ON CONFLICT ("canal") DO UPDATE SET "ferias" = $1::jsonb, "atualizadoEm" = now()`,
      [JSON.stringify(ferias)],
    );
    console.log("GRAVADO na LI:", JSON.stringify(ferias));
  }
} finally {
  await cliente.end();
}
