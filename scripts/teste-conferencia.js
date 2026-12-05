import "dotenv/config";

/**
 * Testes da conferencia de vendas, entrega 1 (spec 2026-12-05-conferencia-de-vendas-design.md): tabelas, regras puras,
 * bipe, OK, desfazer e reabrir no banco, e o corte pelo acesso. Postgres local, SEM rede.
 *
 *   npm run teste:conferencia
 *   npm run teste:conferencia -- --manter (deixa as vendas e os saquinhos ZZ-CONF-* para conferir a tela)
 *
 * So escreve produtos ZZ-CONF-* (com os lotes e saquinhos deles) e vendas ZZ-CONF-*, apagados no comeco e no fim.
 */

const { register } = await import("node:module");
const { pathToFileURL } = await import("node:url");
register(new URL("./resolver-alias.js", import.meta.url), pathToFileURL("./"));

const manter = process.argv.includes("--manter");

const { prisma } = await import("../src/lib/db.js");
const { RECURSOS } = await import("../src/lib/acessos/recursos.js");

let falhas = 0;
function conferir(nome, obtido, esperado) {
  const ok = JSON.stringify(obtido) === JSON.stringify(esperado);
  if (!ok) falhas++;
  console.log(`${ok ? "ok   " : "FALHA"} ${nome}${ok ? "" : ` -> obtido ${JSON.stringify(obtido)}, esperado ${JSON.stringify(esperado)}`}`);
}

const ZZ = { sku: { startsWith: "ZZ-CONF-" } };

async function limpar() {
  await prisma.pedidoDeVenda.deleteMany({ where: { numero: { startsWith: "ZZ-CONF-" } } });
  await prisma.produtoComponente.deleteMany({ where: { kit: ZZ } });
  await prisma.produto.deleteMany({ where: ZZ });
}

try {
  await limpar();

  // -------------------------------------------------------------------------
  // Banco: tabelas
  // -------------------------------------------------------------------------
  console.log("\nBanco: tabelas");
  {
    conferir("tabela da conferência existe", typeof prisma.conferenciaDeVenda?.findMany, "function");
    conferir("tabela das linhas existe", typeof prisma.linhaDaConferencia?.findMany, "function");
    const colunas = await prisma.$queryRaw`SELECT column_name FROM information_schema.columns WHERE table_name = 'Saquinho' AND column_name IN ('linhaDaConferenciaId','saiuEm','saiuPor') ORDER BY 1`;
    conferir("saquinho ganhou a marca", colunas.map((c) => c.column_name), ["linhaDaConferenciaId", "saiuEm", "saiuPor"]);
    conferir("ação de acesso nova", RECURSOS.some((r) => r.id === "acao.pedidos.conferir"), true);
  }

  // -------------------------------------------------------------------------
  // Regras (modulo puro, src/lib/conferencia/regras.js)
  // -------------------------------------------------------------------------
  console.log("\nRegras");
  {
    const { tipoDoBipe, situacaoDaLinha, faltaNaLinha, resumoDaConferencia, podeConferir, sincronizarLinhas, RECUSAS } = await import("../src/lib/conferencia/regras.js");
    conferir("PV do leitor", tipoDoBipe("PV311"), { tipo: "venda", numeroDaVenda: 311 });
    conferir("pv minúsculo com espaço", tipoDoBipe(" pv 311 "), { tipo: "venda", numeroDaVenda: 311 });
    conferir("número digitado", tipoDoBipe("311"), { tipo: "venda", numeroDaVenda: 311 });
    conferir("etiqueta normal", tipoDoBipe("100101_20-3-1"), { tipo: "etiqueta", texto: "100101_20-3-1" });
    conferir("etiqueta compacta (16 dígitos)", tipoDoBipe("1001010200030001").tipo, "etiqueta");
    conferir("etiqueta interna", tipoDoBipe("S12").tipo, "etiqueta");
    conferir("vazio", tipoDoBipe("  "), null);
    conferir("linha 20+10 de 30", situacaoDaLinha({ pedida: 30, bipada: 30, aceita: 0 }), "completa");
    conferir("linha 20 de 30", [situacaoDaLinha({ pedida: 30, bipada: 20, aceita: 0 }), faltaNaLinha({ pedida: 30, bipada: 20, aceita: 0 })], ["pendente", 10]);
    conferir("OK completa", situacaoDaLinha({ pedida: 30, bipada: 25, aceita: 5 }), "completa");
    conferir("serviço nasce resolvido", situacaoDaLinha({ pedida: 1, bipada: 0, aceita: 0, servico: true }), "completa");
    conferir("serviço não falta", faltaNaLinha({ pedida: 1, bipada: 0, aceita: 0, servico: true }), 0);
    conferir("resumo", resumoDaConferencia([{ pedida: 2, bipada: 2, aceita: 0 }, { pedida: 1, bipada: 0, aceita: 0 }, { pedida: 1, bipada: 0, aceita: 0, servico: true }]), { completas: 2, total: 3, concluida: false });
    conferir("resumo sem linhas não conclui", resumoDaConferencia([]).concluida, false);
    conferir("cancelada só lê", podeConferir("CANCELADO"), { pode: false, motivo: "Venda cancelada." });
    conferir("aguardando peças confere", podeConferir("AGUARDANDO_PECAS"), { pode: true, motivo: null });
    conferir("paga confere", podeConferir("PAGO").pode, true);
    conferir("enviada só lê", podeConferir("ENTREGUE").motivo, "Venda já enviada.");
    conferir("devolvida e sem pagamento", [podeConferir("DEVOLVIDO").motivo, podeConferir("AGUARDANDO_PAGAMENTO").motivo], ["Venda devolvida.", "Venda aguardando pagamento."]);
    conferir("recusas", [RECUSAS.foraDaVenda("100102"), RECUSAS.maisQueFalta(20, 5), RECUSAS.outraVenda(287)], ["A etiqueta é de 100102, que não está nesta venda.", "Saquinho de 20 un., faltam 5 nesta linha.", "Este saquinho já saiu na venda 287."]);
    conferir("venda que mudou", sincronizarLinhas(
      [{ id: "a", chave: "p1", pedida: 30, bipada: 20, aceita: 0 }, { id: "b", chave: "p2", pedida: 5, bipada: 0, aceita: 0 }, { id: "c", chave: "p3", pedida: 4, bipada: 4, aceita: 0 }],
      [{ produtoId: "p1", codigo: "100101", titulo: "X", quantidade: 10, servico: false }, { produtoId: "p3", codigo: "100103", titulo: "Z", quantidade: 6, servico: false }, { produtoId: "p4", codigo: "100104", titulo: "W", quantidade: 1, servico: false }],
    ), { criar: [{ chave: "p4", produtoId: "p4", codigo: "100104", titulo: "W", pedida: 1, servico: false }], atualizar: [{ id: "a", pedida: 10, zerar: true }, { id: "c", pedida: 6, zerar: false }], apagar: ["b"] });
    conferir("item fora do Rise tem chave própria", sincronizarLinhas([], [{ produtoId: null, codigo: "MLB1", titulo: "Cabo", quantidade: 2, servico: false }]).criar[0].chave, "fora:MLB1|Cabo");
    conferir("nada mudou", sincronizarLinhas([{ id: "a", chave: "p1", pedida: 3, bipada: 1, aceita: 0 }], [{ produtoId: "p1", codigo: "1", titulo: "X", quantidade: 3, servico: false }]), { criar: [], atualizar: [], apagar: [] });
  }
} finally {
  if (!manter) await limpar().catch((erro) => console.error("limpeza:", erro));
  await prisma.$disconnect();
}

console.log(falhas ? `\n${falhas} FALHA(S)` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
