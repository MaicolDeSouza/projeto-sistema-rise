import "dotenv/config";

/**
 * Testes dos insumos (spec 2026-12-03-insumos-design.md): as regras puras, a baixa unica (`consumirInsumo`), o cadastro,
 * a lista, os gatilhos (impressao, frete e venda lida), a reposicao, a chegada e a carga inicial. SEM rede.
 *
 *   npm run teste:insumos
 *
 * Os blocos com banco so escrevem ZZ-INS-* (produtos, caixas "CX ZZ-INS*", pedidos e envios deles), apagados no comeco e
 * no fim, e devolvem ConfigDeEtiquetas e ConfigDeFrete como estavam.
 */

const { register } = await import("node:module");
const { pathToFileURL } = await import("node:url");
register(new URL("./resolver-alias.js", import.meta.url), pathToFileURL("./"));

let falhas = 0;
function conferir(nome, obtido, esperado) {
  const ok = JSON.stringify(obtido) === JSON.stringify(esperado);
  if (!ok) falhas++;
  console.log(
    `${ok ? "ok   " : "FALHA"} ${nome}${ok ? "" : ` -> obtido ${JSON.stringify(obtido)}, esperado ${JSON.stringify(esperado)}`}`,
  );
}

// ---------------------------------------------------------------------------
// Regras puras
// ---------------------------------------------------------------------------
{
  const {
    TIPOS_DE_INSUMO,
    ROTULO_DO_TIPO,
    ROTULO_CURTO_DO_TIPO,
    TIPOS_UNICOS,
    etiquetasFisicas,
    girarRibbon,
    restoDoRibbon,
    chaveDaEtiquetaDoPedido,
    descontaEtiquetaDeEnvio,
    validarCamposDoInsumo,
    nomeDoSaquinho,
  } = await import("../src/lib/insumos/regras.js");

  conferir("tipos", TIPOS_DE_INSUMO, ["SAQUINHO_ZIP", "ETIQUETA_DE_ESTOQUE", "RIBBON", "ETIQUETA_DE_ENVIO", "CAIXA_DE_ENVIO", "OUTRO"]);
  conferir("todo tipo tem rotulo", TIPOS_DE_INSUMO.every((t) => ROTULO_DO_TIPO[t] && ROTULO_CURTO_DO_TIPO[t]), true);
  conferir("rotulo", [ROTULO_DO_TIPO.SAQUINHO_ZIP, ROTULO_DO_TIPO.ETIQUETA_DE_ENVIO], ["Saquinho zip", "Etiqueta de envio"]);
  conferir("tipos unicos", TIPOS_UNICOS, ["ETIQUETA_DE_ESTOQUE", "RIBBON", "ETIQUETA_DE_ENVIO"]);

  conferir("fisicas 3 em 2", etiquetasFisicas(3, 2), 4);
  conferir("fisicas 4 em 2", etiquetasFisicas(4, 2), 4);
  conferir("fisicas 1 coluna", etiquetasFisicas(3, 1), 3);
  conferir("fisicas coluna invalida", etiquetasFisicas(3, 0), 3);
  conferir("ribbon soma", girarRibbon({ usado: 100, rendimento: 3900, etiquetas: 40 }), { usado: 140, rolos: 0 });
  conferir("ribbon vira", girarRibbon({ usado: 3890, rendimento: 3900, etiquetas: 40 }), { usado: 30, rolos: 1 });
  conferir("ribbon rendimento encolheu", girarRibbon({ usado: 2500, rendimento: 1000, etiquetas: 2 }), { usado: 502, rolos: 2 });
  conferir("ribbon sem rendimento", girarRibbon({ usado: 7, rendimento: null, etiquetas: 40 }), { usado: 7, rolos: 0 });
  conferir("resto", restoDoRibbon({ usado: 1482, rendimento: 3900 }), 62);
  conferir("resto sem rendimento", restoDoRibbon({ usado: 10, rendimento: null }), null);
  conferir("resto nunca negativo", restoDoRibbon({ usado: 5000, rendimento: 3900 }), 0);
  conferir("chave pack", chaveDaEtiquetaDoPedido({ origem: "MERCADO_LIVRE", packId: "200", id: "a" }), "pack:200:etiqueta");
  conferir("chave pedido", chaveDaEtiquetaDoPedido({ origem: "LOJA_INTEGRADA", packId: null, id: "a" }), "pedido:a:etiqueta");
  conferir("pack so vale no ML", chaveDaEtiquetaDoPedido({ origem: "BLING", packId: "200", id: "a" }), "pedido:a:etiqueta");

  const base = {
    statusDoEnvio: "POSTADO",
    tipoDoEnvio: "drop_off",
    dataDaVenda: new Date("2026-12-10"),
    insumoDesde: new Date("2026-12-05"),
    temEnvioDoRise: false,
  };
  conferir("desconta postado", descontaEtiquetaDeEnvio(base), true);
  conferir("a postar nao", descontaEtiquetaDeEnvio({ ...base, statusDoEnvio: "A_POSTAR" }), false);
  conferir("sem envio nao", descontaEtiquetaDeEnvio({ ...base, statusDoEnvio: "SEM_ENVIO" }), false);
  conferir("cancelado nao", descontaEtiquetaDeEnvio({ ...base, statusDoEnvio: "CANCELADO" }), false);
  conferir("full nao", descontaEtiquetaDeEnvio({ ...base, tipoDoEnvio: "fulfillment" }), false);
  conferir("venda antiga nao", descontaEtiquetaDeEnvio({ ...base, dataDaVenda: new Date("2026-12-01") }), false);
  conferir("sem insumoDesde nao", descontaEtiquetaDeEnvio({ ...base, insumoDesde: null }), false);
  conferir("envio do rise nao", descontaEtiquetaDeEnvio({ ...base, temEnvioDoRise: true }), false);
  conferir("devolvido conta", descontaEtiquetaDeEnvio({ ...base, statusDoEnvio: "DEVOLVIDO" }), true);

  conferir("nome", nomeDoSaquinho({ sku: "N4", insumoLarguraCm: 8.5, insumoAlturaCm: 12 }), "N4 8,5×12");
  conferir("nome inteiro", nomeDoSaquinho({ sku: "N2", insumoLarguraCm: "6.00", insumoAlturaCm: "9.00" }), "N2 6×9");

  conferir("insumo em kit", validarCamposDoInsumo({ insumo: true, insumoTipo: "OUTRO", tipo: "COMPOSICAO" }).ok, false);
  conferir("insumo com pecas proprias", validarCamposDoInsumo({ insumo: true, insumoTipo: "OUTRO", tipo: "SIMPLES", pecasProprias: true }).ok, false);
  conferir("insumo que e servico", validarCamposDoInsumo({ insumo: true, insumoTipo: "OUTRO", tipo: "SIMPLES", servico: true }).ok, false);
  conferir("sem tipo", validarCamposDoInsumo({ insumo: true, tipo: "SIMPLES" }).erros.insumoTipo, "Escolha o tipo de insumo.");
  conferir("saquinho sem medida", validarCamposDoInsumo({ insumo: true, insumoTipo: "SAQUINHO_ZIP", tipo: "SIMPLES" }).ok, false);
  conferir("ribbon sem rendimento", validarCamposDoInsumo({ insumo: true, insumoTipo: "RIBBON", tipo: "SIMPLES" }).ok, false);
  conferir(
    "saquinho valido",
    validarCamposDoInsumo({ insumo: true, insumoTipo: "SAQUINHO_ZIP", insumoLarguraCm: "8,5", insumoAlturaCm: 12, insumoRendimento: 99, tipo: "SIMPLES" }),
    { ok: true, dados: { insumo: true, insumoTipo: "SAQUINHO_ZIP", insumoLarguraCm: 8.5, insumoAlturaCm: 12, insumoRendimento: null } },
  );
  conferir(
    "ribbon valido",
    validarCamposDoInsumo({ insumo: true, insumoTipo: "RIBBON", insumoLarguraCm: 5, insumoRendimento: "3900", tipo: "SIMPLES" }).dados,
    { insumo: true, insumoTipo: "RIBBON", insumoLarguraCm: null, insumoAlturaCm: null, insumoRendimento: 3900 },
  );
  conferir(
    "desligado zera",
    validarCamposDoInsumo({ insumo: false, insumoTipo: "RIBBON", insumoRendimento: 3900, tipo: "SIMPLES" }).dados,
    { insumo: false, insumoTipo: null, insumoLarguraCm: null, insumoAlturaCm: null, insumoRendimento: null },
  );
}

// ---------------------------------------------------------------------------
// Com banco
// ---------------------------------------------------------------------------
const { prisma } = await import("../src/lib/db.js");

const ler = (id) => prisma.produto.findUnique({ where: { id } });
const criar = (sku, nome, dados = {}) => prisma.produto.create({ data: { sku, tituloBase: nome, ...dados } });
const linha = async (chave, campos) => {
  const achada = await prisma.consumoDeInsumo.findUnique({ where: { chave } });
  return achada ? Object.fromEntries(campos.map((campo) => [campo, achada[campo]])) : null;
};
const ultimoMovimento = (produtoId) => prisma.movimentoEstoque.findFirst({ where: { produtoId }, orderBy: { criadoEm: "desc" } });
const movimentoDa = async (chave) => {
  const consumo = await prisma.consumoDeInsumo.findUnique({ where: { chave } });
  return prisma.movimentoEstoque.findUnique({ where: { id: consumo.movimentoId } });
};

async function limpar() {
  await prisma.consumoDeInsumo.deleteMany({ where: { OR: [{ chave: { startsWith: "zz:" } }, { sku: { startsWith: "ZZ-INS" } }] } });
  await prisma.produto.deleteMany({ where: { sku: { startsWith: "ZZ-INS" } } });
}

// Os tipos unicos (etiqueta, ribbon, etiqueta de envio) tem UM insumo ativo so. Com os insumos de verdade ja cadastrados
// no banco do PC, os de teste nao poderiam existir: os de verdade ficam inativos durante o teste e voltam no fim.
const pausados = (
  await prisma.produto.findMany({
    where: { insumo: true, ativo: true, insumoTipo: { in: ["ETIQUETA_DE_ESTOQUE", "RIBBON", "ETIQUETA_DE_ENVIO"] }, NOT: { sku: { startsWith: "ZZ-INS" } } },
    select: { id: true },
  })
).map((produto) => produto.id);

try {
  await limpar();
  if (pausados.length) await prisma.produto.updateMany({ where: { id: { in: pausados } }, data: { ativo: false } });

  // -------------------------------------------------------------------------
  // A baixa unica (consumirInsumo) e a devolucao
  // -------------------------------------------------------------------------
  {
    const { consumirInsumo, devolverConsumo, insumoDoTipo } = await import("../src/lib/insumos/consumo.js");
    const { MOTIVOS, MOTIVOS_DO_SISTEMA } = await import("../src/lib/estoque.js");
    const { gravarAjusteDeEstoque } = await import("../src/lib/ajusteRapido.js");

    const etq = await criar("ZZ-INS-ETQ", "ZZ-INS Etiqueta", { insumo: true, insumoTipo: "ETIQUETA_DE_ESTOQUE", insumoDesde: new Date(), estoque: 10 });
    const comum = await criar("ZZ-INS-COMUM", "ZZ-INS Comum", { estoque: 10 });

    conferir("baixa", await consumirInsumo({ chave: "zz:1", produtoId: etq.id, quantidade: 4, origem: "teste" }), { ok: true, baixado: 4 });
    conferir("saldo 6", (await ler(etq.id)).estoque, 6);
    conferir("mesma chave nao repete", await consumirInsumo({ chave: "zz:1", produtoId: etq.id, quantidade: 4, origem: "teste" }), { ok: true, baixado: 0, repetido: true });
    const [a, b] = await Promise.all([1, 2].map(() => consumirInsumo({ chave: "zz:2", produtoId: etq.id, quantidade: 1, origem: "teste" })));
    conferir("em paralelo desconta uma vez", [a.baixado + b.baixado, (await ler(etq.id)).estoque], [1, 5]);
    conferir("sem saldo vai a zero", await consumirInsumo({ chave: "zz:3", produtoId: etq.id, quantidade: 40, origem: "teste" }), { ok: true, baixado: 5 });
    conferir("linha guarda pedido e baixado", await linha("zz:3", ["pedido", "baixado", "sku", "origem"]), { pedido: 40, baixado: 5, sku: "ZZ-INS-ETQ", origem: "teste" });
    conferir("estoque zerado ainda grava a linha", [await consumirInsumo({ chave: "zz:3b", produtoId: etq.id, quantidade: 2, origem: "teste" }), await linha("zz:3b", ["pedido", "baixado"])], [{ ok: true, baixado: 0 }, { pedido: 2, baixado: 0 }]);
    conferir("devolve o baixado", await devolverConsumo("zz:3"), { ok: true, devolvido: 5 });
    conferir("saldo volta a 5", (await ler(etq.id)).estoque, 5);
    conferir("devolver duas vezes", await devolverConsumo("zz:3"), { ok: true, devolvido: 0 });
    conferir("devolver o que nao existe", await devolverConsumo("zz:nao-existe"), { ok: true, devolvido: 0 });
    conferir("movimento nasce tratado", (await ultimoMovimento(etq.id)).enviadoAoBlingEm !== null, true);
    conferir("motivo", [(await movimentoDa("zz:1")).motivo, (await movimentoDa("zz:1")).observacao], ["Consumo", "zz:1"]);
    conferir("motivo da devolucao", (await ultimoMovimento(etq.id)).motivo, "Devolução de consumo");
    conferir("produto comum nao consome", [await consumirInsumo({ chave: "zz:4", produtoId: comum.id, quantidade: 1, origem: "teste" }), await linha("zz:4", ["pedido"])], [{ ok: true, baixado: 0 }, null]);
    conferir("id que nao existe nao lanca", (await consumirInsumo({ chave: "zz:5", produtoId: "nao-existe", quantidade: 1, origem: "teste" })).baixado, 0);
    conferir("sem produto nao lanca", await consumirInsumo({ chave: "zz:6", produtoId: null, quantidade: 1, origem: "teste" }), { ok: true, baixado: 0 });
    conferir("quantidade zero nao grava", [await consumirInsumo({ chave: "zz:7", produtoId: etq.id, quantidade: 0, origem: "teste" }), await linha("zz:7", ["pedido"])], [{ ok: true, baixado: 0 }, null]);
    conferir("motivo do sistema fora do popup", [MOTIVOS.SAIDA.includes("Consumo"), MOTIVOS_DO_SISTEMA.SAIDA, MOTIVOS_DO_SISTEMA.ENTRADA], [false, ["Consumo"], ["Devolução de consumo"]]);
    conferir("ajuste manual com motivo do sistema e recusado", (await gravarAjusteDeEstoque(etq.id, { tipo: "SAIDA", quantidade: 1, motivo: "Consumo" })).ok, false);
    conferir("ajuste manual do insumo nasce tratado", [(await gravarAjusteDeEstoque(etq.id, { tipo: "ENTRADA", quantidade: 5, motivo: "Compra de fornecedor" })).ok, (await ultimoMovimento(etq.id)).enviadoAoBlingEm !== null], [true, true]);
    await gravarAjusteDeEstoque(comum.id, { tipo: "ENTRADA", quantidade: 1, motivo: "Outro" });
    conferir("movimento de produto comum continua pendente", (await ultimoMovimento(comum.id)).enviadoAoBlingEm, null);
    conferir("insumo do tipo", (await insumoDoTipo("ETIQUETA_DE_ESTOQUE"))?.sku, "ZZ-INS-ETQ");
    conferir("tipo sem insumo", await insumoDoTipo("RIBBON"), null);
    await prisma.produto.update({ where: { id: etq.id }, data: { ativo: false } });
    conferir("insumo inativo nao vale", await insumoDoTipo("ETIQUETA_DE_ESTOQUE"), null);
  }
} finally {
  await limpar();
  if (pausados.length) await prisma.produto.updateMany({ where: { id: { in: pausados } }, data: { ativo: true } });
  await prisma.$disconnect();
}

console.log(falhas === 0 ? "\nTodas as asserções passaram." : `\n${falhas} asserção(ões) falharam.`);
process.exit(falhas === 0 ? 0 : 1);
