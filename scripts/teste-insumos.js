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
  await prisma.envio.deleteMany({ where: { servicoNome: { startsWith: "ZZ-INS" } } });
  await prisma.pedidoDeVenda.deleteMany({ where: { numero: { startsWith: "ZZ-INS" } } });
  await prisma.caixaDeEnvio.deleteMany({ where: { nome: { startsWith: "CX ZZ-INS" } } });
  await prisma.pedidoDeCompra.deleteMany({ where: { fornecedor: { nome: { startsWith: "ZZ-INS" } } } });
  // As pecas antes dos produtos: a peca de um kit nao se apaga enquanto o kit a usa.
  await prisma.produtoComponente.deleteMany({ where: { kit: { sku: { startsWith: "ZZ-INS" } } } });
  await prisma.produto.deleteMany({ where: { sku: { startsWith: "ZZ-INS" } } });
  // Depois dos produtos: o vinculo com o fornecedor sai junto do produto, e so entao o fornecedor pode sair.
  await prisma.fornecedor.deleteMany({ where: { nome: { startsWith: "ZZ-INS" } } });
}

// Os tipos unicos (etiqueta, ribbon, etiqueta de envio) tem UM insumo ativo so. Com os insumos de verdade ja cadastrados
// no banco do PC, os de teste nao poderiam existir: os de verdade ficam inativos durante o teste e voltam no fim.
const pausados = (
  await prisma.produto.findMany({
    where: { insumo: true, ativo: true, insumoTipo: { in: ["ETIQUETA_DE_ESTOQUE", "RIBBON", "ETIQUETA_DE_ENVIO"] }, NOT: { sku: { startsWith: "ZZ-INS" } } },
    select: { id: true },
  })
).map((produto) => produto.id);

// A impressao le as colunas e o modo (ribbon ou direta) daqui: o teste troca e devolve no fim.
const configDeEtiquetasDeAntes = await prisma.configDeEtiquetas.findUnique({ where: { id: "etiquetas" }, select: { colunas: true, modoDeImpressao: true } });

// A compra do frete le o formato da etiqueta (termica ou A4) e regrava o saldo: a linha do dono volta no fim.
const configDeFreteDeAntes = await prisma.configDeFrete.findUnique({ where: { id: "frete" } });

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

  // -------------------------------------------------------------------------
  // O cadastro: a chave Insumo no Salvar do produto e o saquinho padrao
  // -------------------------------------------------------------------------
  {
    await limpar();
    const { RECUSA_DO_INSUMO, aplicarInsumoNoSalvar, caixasParaEscolha, conferirInsumoNoSalvar, ehInsumo, impedimentosDoInsumo, saquinhosParaEscolha } = await import("../src/lib/insumos/cadastro.js");
    const { consumirInsumo } = await import("../src/lib/insumos/consumo.js");
    const { gravarAjusteDeEstoque } = await import("../src/lib/ajusteRapido.js");

    // O mesmo que o Salvar do produto faz dentro da transacao dele.
    const salvarComo = (id, { caixaDeEnvioId = null, ...dados }) =>
      prisma.$transaction(async (tx) => {
        const conferido = await conferirInsumoNoSalvar(tx, { produtoId: id, dados, caixaDeEnvioId });
        if (conferido.ok) await aplicarInsumoNoSalvar(tx, id, conferido);
        return conferido;
      });
    const lerCaixa = (id) => prisma.caixaDeEnvio.findUnique({ where: { id } });
    const pausa = () => new Promise((resolver) => setTimeout(resolver, 15));

    const etq = await criar("ZZ-INS-ETQ", "ZZ-INS Etiqueta", { estoque: 10 });
    const outra = await criar("ZZ-INS-OUTRA", "ZZ-INS Outra");
    const n2 = await criar("ZZ-INS-N2", "ZZ-INS Saquinho N2");
    const n4 = await criar("ZZ-INS-N4", "ZZ-INS Saquinho N4");
    const comum = await criar("ZZ-INS-COMUM", "ZZ-INS Comum");
    const cx = await criar("ZZ-INS-CX", "ZZ-INS Caixa");
    const pecaDeKit = await criar("ZZ-INS-PECA", "ZZ-INS Peca");
    const kit = await criar("ZZ-INS-KIT", "ZZ-INS Kit", { tipo: "COMPOSICAO" });
    await prisma.produtoComponente.create({ data: { kitId: kit.id, componenteId: pecaDeKit.id, quantidade: 2 } });
    const comAnuncio = await criar("ZZ-INS-ANUNCIO", "ZZ-INS Com anuncio");
    await prisma.anuncio.create({ data: { produtoId: comAnuncio.id, canal: "MERCADO_LIVRE" } });
    const doBling = await criar("ZZ-INS-BLING", "ZZ-INS Do Bling", { blingId: "zz-ins-1" });
    await prisma.anuncio.create({ data: { produtoId: doBling.id, canal: "BLING", idExterno: "zz-ins-1" } });
    const caixa = await prisma.caixaDeEnvio.create({ data: { nome: "CX ZZ-INS 1", numero: 991, comprimentoCm: 16, larguraCm: 11, alturaCm: 13, pesoVazioKg: 0.07 } });

    conferir("recusa padrao", RECUSA_DO_INSUMO, "Insumo não vai para canal de venda nem para o Bling.");
    await gravarAjusteDeEstoque(etq.id, { tipo: "ENTRADA", quantidade: 1, motivo: "Outro" });
    conferir("antes da chave o movimento e pendente", await prisma.movimentoEstoque.count({ where: { produtoId: etq.id, enviadoAoBlingEm: null } }), 1);
    conferir("vira insumo", (await salvarComo(etq.id, { insumo: true, insumoTipo: "ETIQUETA_DE_ESTOQUE" })).ok, true);
    conferir("insumoDesde gravado", [(await ler(etq.id)).insumoDesde !== null, await ehInsumo(etq.id), await ehInsumo(comum.id)], [true, true, false]);
    conferir("pendentes viram tratados ao ligar a chave", await prisma.movimentoEstoque.count({ where: { produtoId: etq.id, enviadoAoBlingEm: null } }), 0);
    conferir(
      "segundo do tipo unico e recusado",
      (await salvarComo(outra.id, { insumo: true, insumoTipo: "ETIQUETA_DE_ESTOQUE" })).erros?.insumoTipo,
      "Já existe um insumo deste tipo: ZZ-INS Etiqueta (ZZ-INS-ETQ).",
    );
    conferir("o proprio insumo unico salva de novo", (await salvarComo(etq.id, { insumo: true, insumoTipo: "ETIQUETA_DE_ESTOQUE" })).ok, true);
    conferir("tipo e obrigatorio", (await salvarComo(outra.id, { insumo: true })).erros?.insumoTipo, "Escolha o tipo de insumo.");
    conferir("dois saquinhos podem", [
      (await salvarComo(n4.id, { insumo: true, insumoTipo: "SAQUINHO_ZIP", insumoLarguraCm: "8,5", insumoAlturaCm: 12 })).ok,
      (await salvarComo(n2.id, { insumo: true, insumoTipo: "SAQUINHO_ZIP", insumoLarguraCm: 6, insumoAlturaCm: 9 })).ok,
    ], [true, true]);
    conferir("medida gravada", Number((await ler(n4.id)).insumoLarguraCm), 8.5);

    conferir("peca de kit nao vira", await impedimentosDoInsumo(pecaDeKit.id), ["É peça do kit ZZ-INS-KIT."]);
    conferir("com anuncio nao vira", await impedimentosDoInsumo(comAnuncio.id), ["Tem anúncio no Mercado Livre."]);
    conferir("do Bling nao vira", await impedimentosDoInsumo(doBling.id), ["Está vinculado ao Bling."]);
    conferir("livre vira", await impedimentosDoInsumo(comum.id), []);
    conferir("o Salvar recusa com o motivo", (await salvarComo(pecaDeKit.id, { insumo: true, insumoTipo: "OUTRO" })).erros?.insumo, "É peça do kit ZZ-INS-KIT.");
    conferir("kit nao vira", (await salvarComo(kit.id, { insumo: true, insumoTipo: "OUTRO" })).erros?.insumo, "Kit não pode ser insumo.");

    // insumoDesde: renova quando o tipo e definido ou trocado; salvar sem trocar mantem.
    await salvarComo(outra.id, { insumo: true, insumoTipo: "OUTRO" });
    const antes = await ler(outra.id);
    await pausa();
    conferir("vira ribbon", (await salvarComo(outra.id, { insumo: true, insumoTipo: "RIBBON", insumoRendimento: 3900 })).ok, true);
    const depois = await ler(outra.id);
    conferir("trocar o tipo renova o insumoDesde", [depois.insumoDesde > antes.insumoDesde, depois.insumoRendimento], [true, 3900]);
    await prisma.produto.update({ where: { id: outra.id }, data: { insumoUsado: 120 } });
    await pausa();
    await salvarComo(outra.id, { insumo: true, insumoTipo: "RIBBON", insumoRendimento: 3900 });
    const igual = await ler(outra.id);
    conferir("salvar sem trocar o tipo mantem", [igual.insumoDesde.getTime(), igual.insumoUsado], [depois.insumoDesde.getTime(), 120]);
    await salvarComo(outra.id, { insumo: true, insumoTipo: "OUTRO" });
    conferir("deixar de ser ribbon zera o contador", [(await ler(outra.id)).insumoUsado, (await ler(outra.id)).insumoRendimento], [0, null]);

    // Caixa de envio: um insumo por caixa.
    conferir("caixa e obrigatoria", (await salvarComo(cx.id, { insumo: true, insumoTipo: "CAIXA_DE_ENVIO" })).erros?.caixaDeEnvioId, "Escolha a caixa de envio.");
    conferir("vira insumo da caixa", (await salvarComo(cx.id, { insumo: true, insumoTipo: "CAIXA_DE_ENVIO", caixaDeEnvioId: caixa.id })).ok, true);
    conferir("caixa ligada", (await lerCaixa(caixa.id)).insumoId, cx.id);
    conferir(
      "caixa que ja tem insumo e recusada",
      (await salvarComo(outra.id, { insumo: true, insumoTipo: "CAIXA_DE_ENVIO", caixaDeEnvioId: caixa.id })).erros?.caixaDeEnvioId,
      "Esta caixa já tem insumo: ZZ-INS Caixa (ZZ-INS-CX).",
    );
    conferir(
      "caixas para escolha",
      [(await caixasParaEscolha(cx.id)).find((item) => item.id === caixa.id), (await caixasParaEscolha(outra.id)).find((item) => item.id === caixa.id)],
      [{ id: caixa.id, nome: "CX ZZ-INS 1", ocupada: false }, { id: caixa.id, nome: "CX ZZ-INS 1", ocupada: true }],
    );
    conferir(
      "desligar com caixa ligada e recusado",
      (await salvarComo(cx.id, { insumo: false })).erros?.insumo,
      "Este insumo está ligado à caixa CX ZZ-INS 1. Solte o vínculo antes.",
    );
    conferir("trocar o tipo solta a caixa", [(await salvarComo(cx.id, { insumo: true, insumoTipo: "OUTRO" })).ok, (await lerCaixa(caixa.id)).insumoId], [true, null]);

    // Saquinho padrao do produto.
    conferir("saquinho padrao do produto", [(await salvarComo(comum.id, { insumo: false, saquinhoId: n2.id })).ok, (await ler(comum.id)).saquinhoId], [true, n2.id]);
    conferir("sem o campo o saquinho fica", [(await salvarComo(comum.id, { insumo: false })).ok, (await ler(comum.id)).saquinhoId], [true, n2.id]);
    conferir("saquinho que nao e saquinho", (await salvarComo(comum.id, { insumo: false, saquinhoId: etq.id })).erros?.saquinhoId, "Saquinho não encontrado.");
    conferir("insumo nao guarda saquinho", [(await salvarComo(n4.id, { insumo: true, insumoTipo: "SAQUINHO_ZIP", insumoLarguraCm: 8.5, insumoAlturaCm: 12, saquinhoId: n2.id })).ok, (await ler(n4.id)).saquinhoId], [true, null]);
    conferir(
      "desligar saquinho em uso e recusado",
      (await salvarComo(n2.id, { insumo: false })).erros?.insumo,
      "Este insumo está ligado ao campo Saquinho de 1 produto. Solte o vínculo antes.",
    );
    conferir(
      "saquinho em uso nao troca de tipo",
      (await salvarComo(n2.id, { insumo: true, insumoTipo: "OUTRO" })).erros?.insumoTipo,
      "Este insumo está ligado ao campo Saquinho de 1 produto. Solte o vínculo antes.",
    );
    conferir("escolha", (await saquinhosParaEscolha()).filter((item) => item.nome.startsWith("ZZ-INS")).map((item) => item.nome), ["ZZ-INS-N2 6×9", "ZZ-INS-N4 8,5×12"]);
    conferir("o proprio produto nao e o saquinho dele", (await salvarComo(n4.id, { insumo: false, saquinhoId: n4.id })).erros?.saquinhoId, "Saquinho não encontrado.");
    conferir("desligar sem vinculo zera", [(await salvarComo(n4.id, { insumo: false })).ok, (await ler(n4.id)).insumoTipo, (await ler(n4.id)).insumoDesde], [true, null, null]);

    // Apagar o insumo solta os vinculos e mantem o historico de consumo.
    await prisma.produto.update({ where: { id: n2.id }, data: { estoque: 3 } });
    await consumirInsumo({ chave: "zz:apagar", produtoId: n2.id, quantidade: 1, origem: "teste" });
    await prisma.produto.delete({ where: { id: n2.id } });
    conferir("apagar o insumo solta o padrao", (await ler(comum.id)).saquinhoId, null);
    conferir("apagar o insumo mantem o historico", await prisma.consumoDeInsumo.count({ where: { sku: "ZZ-INS-N2", produtoId: null } }), 1);
  }

  // -------------------------------------------------------------------------
  // Tarefa 4: a lista de Estoque > Insumos e o "Troquei o ribbon"
  // -------------------------------------------------------------------------
  {
    await limpar();
    const { COLUNAS_DOS_INSUMOS, listarInsumos, contarInsumosAbaixoDoMinimo, trocarRibbon, desfazerTrocaDoRibbon } = await import("../src/lib/insumos/lista.js");

    await criar("ZZ-INS-COMUM", "ZZ-INS produto comum", { estoque: 0, estoqueMinimo: 9 });
    const rib = await criar("ZZ-INS-RIB", "ZZ-INS Ribbon", { insumo: true, insumoTipo: "RIBBON", insumoRendimento: 3900, insumoUsado: 1482, estoque: 2, estoqueMinimo: 1 });
    const rib0 = await criar("ZZ-INS-RIB0", "ZZ-INS Ribbon zerado", { insumo: true, insumoTipo: "RIBBON", insumoRendimento: 3900, insumoUsado: 100, estoque: 0, estoqueMinimo: 1 });
    // Inativo continua na lista (e por ela que se acha para reativar), mas nao pede compra.
    await criar("ZZ-INS-XIS", "ZZ-INS Xis parado", { insumo: true, insumoTipo: "OUTRO", estoque: 0, estoqueMinimo: 5, ativo: false });
    const saco = await criar("ZZ-INS-SACO", "ZZ-INS Saquinho", { insumo: true, insumoTipo: "SAQUINHO_ZIP", insumoLarguraCm: 6, insumoAlturaCm: 9, estoque: 500, estoqueMinimo: 200 });
    const fornecedor = await prisma.fornecedor.create({ data: { nome: "ZZ-INS Fornecedor" } });
    await prisma.produtoFornecedor.create({ data: { produtoId: saco.id, fornecedorId: fornecedor.id, padrao: true, link: "https://exemplo.test/saquinho" } });

    const lista = async (opcoes = {}) => (await listarInsumos({ busca: "ZZ-INS", ...opcoes })).linhas;
    const linhaDo = async (sku) => (await lista()).find((item) => item.sku === sku);

    conferir("colunas que ordenam", COLUNAS_DOS_INSUMOS, ["nome", "codigo", "tipo", "estoque", "minimo"]);
    conferir("lista so insumos", (await lista()).some((l) => l.sku === "ZZ-INS-COMUM"), false);
    conferir("abaixo do minimo primeiro", [(await lista())[0].sku, (await lista())[0].abaixo], ["ZZ-INS-RIB0", true]);
    conferir("depois pelo nome", (await lista()).map((l) => l.sku), ["ZZ-INS-RIB0", "ZZ-INS-RIB", "ZZ-INS-SACO", "ZZ-INS-XIS"]);
    conferir("total da busca", (await listarInsumos({ busca: "ZZ-INS" })).total, 4);
    conferir("inativo aparece sem pedir compra", [(await linhaDo("ZZ-INS-XIS")).ativo, (await linhaDo("ZZ-INS-XIS")).abaixo, (await linhaDo("ZZ-INS-RIB")).ativo], [false, false, true]);
    conferir("conta os que pedem compra (o cartao do bloco)", await contarInsumosAbaixoDoMinimo({ busca: "ZZ-INS" }), 1);
    conferir("ribbon mostra o resto", (await linhaDo("ZZ-INS-RIB")).resto, 62);
    conferir("so o ribbon tem resto", (await linhaDo("ZZ-INS-SACO")).resto, null);
    conferir("tipo e minimo na linha", [(await linhaDo("ZZ-INS-SACO")).tipo, (await linhaDo("ZZ-INS-SACO")).minimo, (await linhaDo("ZZ-INS-SACO")).abaixo], ["SAQUINHO_ZIP", 200, false]);
    conferir("link do fornecedor padrao", [(await linhaDo("ZZ-INS-SACO")).link, (await linhaDo("ZZ-INS-RIB")).link], ["https://exemplo.test/saquinho", null]);
    conferir("ordena pelo estoque", (await lista({ ordenar: "estoque", direcao: "desc" })).map((l) => l.estoque), [500, 2, 0, 0]);
    conferir("ordena pelo codigo", (await lista({ ordenar: "codigo", direcao: "desc" })).map((l) => l.sku), ["ZZ-INS-XIS", "ZZ-INS-SACO", "ZZ-INS-RIB0", "ZZ-INS-RIB"]);
    conferir("pagina", [(await lista({ porPagina: 2, pagina: 2 })).map((l) => l.sku), (await listarInsumos({ busca: "ZZ-INS", porPagina: 2, pagina: 2 })).total], [["ZZ-INS-SACO", "ZZ-INS-XIS"], 4]);
    conferir("busca por palavras, sem diferenca de caixa", (await listarInsumos({ busca: "zz-ins saquinho" })).linhas.map((l) => l.sku), ["ZZ-INS-SACO"]);

    conferir("troquei", [(await trocarRibbon(rib.id, "zz")).ok, (await ler(rib.id)).estoque, (await ler(rib.id)).insumoUsado], [true, 1, 0]);
    const troca = await prisma.consumoDeInsumo.findFirst({ where: { produtoId: rib.id, origem: "troca-do-ribbon" } });
    conferir("a troca fica registrada", [troca.chave.startsWith("ribbon-troca:"), troca.pedido, troca.baixado, troca.usadoAntes], [true, 1, 1, 1482]);
    const saida = await prisma.movimentoEstoque.findUnique({ where: { id: troca.movimentoId } });
    conferir("a troca e uma saida que nao espera o Bling", [saida.tipo, saida.quantidade, saida.enviadoAoBlingEm !== null], ["SAIDA", 1, true]);
    conferir("desfazer devolve rolo e contador", [(await desfazerTrocaDoRibbon(rib.id)).ok, (await ler(rib.id)).estoque, (await ler(rib.id)).insumoUsado], [true, 2, 1482]);
    conferir("desfazer sem troca", (await desfazerTrocaDoRibbon(rib.id)).ok, false);

    // Entre o "Troquei" e o "Desfazer" a impressora continuou gastando: o contador de antes soma o de agora, sem passar do rolo.
    await trocarRibbon(rib.id, "zz");
    await prisma.produto.update({ where: { id: rib.id }, data: { insumoUsado: 10 } });
    conferir("desfazer soma o que gastou depois", [(await desfazerTrocaDoRibbon(rib.id)).ok, (await ler(rib.id)).insumoUsado], [true, 1492]);
    await trocarRibbon(rib.id, "zz");
    await prisma.produto.update({ where: { id: rib.id }, data: { insumoUsado: 3000 } });
    conferir("desfazer nunca passa do rolo", [(await desfazerTrocaDoRibbon(rib.id)).ok, (await ler(rib.id)).insumoUsado, (await ler(rib.id)).estoque], [true, 3899, 2]);

    conferir("troquei com estoque 0 nao fica negativo", [(await trocarRibbon(rib0.id, "zz")).ok, (await ler(rib0.id)).estoque, (await ler(rib0.id)).insumoUsado], [true, 0, 0]);
    conferir("desfazer a troca sem rolo devolve so o contador", [(await desfazerTrocaDoRibbon(rib0.id)).ok, (await ler(rib0.id)).estoque, (await ler(rib0.id)).insumoUsado], [true, 0, 100]);
    conferir("troquei so vale para ribbon", [(await trocarRibbon(saco.id, "zz")).ok, (await ler(saco.id)).estoque], [false, 500]);
    conferir("troquei em produto que nao existe", (await trocarRibbon("zz-nao-existe", "zz")).ok, false);
  }

  // -------------------------------------------------------------------------
  // Tarefa 5: a impressao desconta a etiqueta 50x30, o ribbon e o saquinho zip
  // -------------------------------------------------------------------------
  {
    await limpar();
    const fila = await import("../src/lib/etiquetas/fila.js");
    const { criarLoteManual } = await import("../src/lib/etiquetas/lotes.js");
    const { cancelarSaquinhos, criarSaquinhos, validarLinhas } = await import("../src/lib/etiquetas/saquinhos.js");
    const { aoImprimir } = await import("../src/lib/insumos/gatilhos.js");
    const { consumirRibbon } = await import("../src/lib/insumos/consumo.js");

    await prisma.configDeEtiquetas.upsert({ where: { id: "etiquetas" }, create: { id: "etiquetas", colunas: 2, modoDeImpressao: "RIBBON" }, update: { colunas: 2, modoDeImpressao: "RIBBON" } });

    const etq = await criar("ZZ-INS-ETQ", "ZZ-INS Etiqueta 50x30", { insumo: true, insumoTipo: "ETIQUETA_DE_ESTOQUE", estoque: 100 });
    const rib = await criar("ZZ-INS-RIB", "ZZ-INS Ribbon", { insumo: true, insumoTipo: "RIBBON", insumoRendimento: 3900, insumoUsado: 3898, estoque: 2 });
    const n2 = await criar("ZZ-INS-N2", "ZZ-INS Saquinho N2", { insumo: true, insumoTipo: "SAQUINHO_ZIP", insumoLarguraCm: 6, insumoAlturaCm: 9, estoque: 50 });
    const n4 = await criar("ZZ-INS-N4", "ZZ-INS Saquinho N4", { insumo: true, insumoTipo: "SAQUINHO_ZIP", insumoLarguraCm: 8, insumoAlturaCm: 12, estoque: 50 });
    const produtoDoLote = await criar("ZZ-INS-PROD", "ZZ-INS produto etiquetado", { estoque: 300 });
    const { lote } = await criarLoteManual(produtoDoLote.id, { quantidade: 200, criadoPor: "zz-ins" });

    const situacao = async (id) => (await prisma.trabalhoDeImpressao.findUnique({ where: { id } })).situacao;
    // O que o programa do PC faz: pega o trabalho (aqui direto pelo id, para nao mexer na fila de verdade) e responde.
    async function responder(trabalhoId, resultado = "ok", opcoes) {
      await prisma.trabalhoDeImpressao.update({ where: { id: trabalhoId }, data: { situacao: "IMPRIMINDO", pegoEm: new Date() } });
      return fila.registrarResultado(trabalhoId, resultado === "ok" ? { ok: true } : { ok: false, erro: "zz" }, opcoes);
    }
    let ultimos = [];
    let ultimoTrabalho = null;
    async function imprimirDeTeste({ saquinhos, insumoId, resultado = "ok", unidades = 1 }) {
      const criados = await criarSaquinhos(lote.id, [{ unidades, quantos: saquinhos, insumoId }], { criadoPor: "zz-ins" });
      ultimos = criados.saquinhos.map((s) => s.id);
      const { trabalhoId } = await fila.enfileirarSaquinhos(ultimos, { pedidoPor: "zz-ins" });
      ultimoTrabalho = trabalhoId;
      return responder(trabalhoId, resultado);
    }
    async function reimprimirDeTeste(ids) {
      const { trabalhoId } = await fila.enfileirarSaquinhos(ids, { pedidoPor: "zz-ins" });
      return responder(trabalhoId);
    }
    async function paginaDeTeste() {
      const { trabalhoId } = await fila.enfileirarTeste({ pedidoPor: "zz-ins" });
      return responder(trabalhoId);
    }

    conferir(
      "linhas de saquinhos diferentes nao se juntam",
      validarLinhas([{ unidades: 5, quantos: 2, insumoId: "a" }, { unidades: 5, quantos: 1, insumoId: "b" }]).linhas.length,
      2,
    );
    conferir(
      "mesmo tamanho e mesmo saquinho se juntam",
      validarLinhas([{ unidades: 5, quantos: 2, insumoId: "a" }, { unidades: "5", quantos: 1, insumoId: "a" }, { unidades: 5, quantos: 4 }, { unidades: 5, quantos: 1, insumoId: "" }]).linhas,
      [{ unidades: 5, quantos: 3, insumoId: "a" }, { unidades: 5, quantos: 5, insumoId: null }],
    );

    await imprimirDeTeste({ saquinhos: 3, insumoId: n2.id });
    const primeiros = ultimos;
    const primeiroTrabalho = ultimoTrabalho;
    conferir("3 etiquetas gastam 4", (await ler(etq.id)).estoque, 96);
    conferir("ribbon virou 1 rolo", [(await ler(rib.id)).estoque, (await ler(rib.id)).insumoUsado], [1, 2]);
    conferir("3 saquinhos", (await ler(n2.id)).estoque, 47);
    conferir("o saquinho guarda o insumo escolhido", (await prisma.saquinho.findUnique({ where: { id: primeiros[0] } })).insumoId, n2.id);
    conferir("primeiro saquinho vira padrao do produto", (await ler(produtoDoLote.id)).saquinhoId, n2.id);
    conferir("as chaves do trabalho", [await linha(`trabalho:${primeiroTrabalho}:etiqueta`, ["pedido", "baixado", "origem"]), await linha(`trabalho:${primeiroTrabalho}:ribbon`, ["pedido", "baixado", "origem"]), await linha(`saquinho:${primeiros[0]}`, ["pedido", "baixado", "origem"])], [
      { pedido: 4, baixado: 4, origem: "impressao" },
      { pedido: 1, baixado: 1, origem: "ribbon" },
      { pedido: 1, baixado: 1, origem: "saquinho" },
    ]);
    conferir("resposta repetida do programa", [(await fila.registrarResultado(primeiroTrabalho, { ok: true })).status, (await ler(etq.id)).estoque], [409, 96]);

    await reimprimirDeTeste(primeiros);
    conferir("reimpressao gasta etiqueta", (await ler(etq.id)).estoque, 92);
    conferir("reimpressao nao gasta saquinho", (await ler(n2.id)).estoque, 47);
    conferir("reimpressao gasta ribbon", (await ler(rib.id)).insumoUsado, 6);
    await cancelarSaquinhos([primeiros[0]]);
    conferir("cancelar saquinho impresso nao devolve", (await ler(n2.id)).estoque, 47);

    await imprimirDeTeste({ saquinhos: 2, insumoId: null });
    conferir("sem saquinho gasta so etiqueta", [(await ler(etq.id)).estoque, (await ler(n2.id)).estoque], [90, 47]);
    await imprimirDeTeste({ saquinhos: 2, insumoId: n2.id, resultado: "falhou" });
    conferir("falhou nao desconta", [(await ler(etq.id)).estoque, (await ler(n2.id)).estoque, (await ler(rib.id)).insumoUsado], [90, 47, 8]);
    // O que falhou e reimpresso: so entao o saquinho dele sai.
    await reimprimirDeTeste(ultimos);
    conferir("a impressao que deu certo depois desconta o saquinho", [(await ler(etq.id)).estoque, (await ler(n2.id)).estoque], [88, 45]);

    await imprimirDeTeste({ saquinhos: 1, insumoId: n4.id });
    conferir("outro saquinho nao troca o padrao do produto", [(await ler(produtoDoLote.id)).saquinhoId, (await ler(n4.id)).estoque, (await ler(etq.id)).estoque], [n2.id, 49, 86]);
    conferir("saquinho que nao existe e recusado", (await criarSaquinhos(lote.id, [{ unidades: 1, quantos: 1, insumoId: etq.id }])).erro, "Saquinho não encontrado. Recarregue a página.");

    await prisma.configDeEtiquetas.update({ where: { id: "etiquetas" }, data: { modoDeImpressao: "DIRETA" } });
    const ribAntesDaDireta = await ler(rib.id);
    await paginaDeTeste();
    const ribDepoisDaDireta = await ler(rib.id);
    conferir("pagina de teste gasta uma linha", (await ler(etq.id)).estoque, 84);
    conferir("modo DIRETA nao gasta ribbon", ribDepoisDaDireta.insumoUsado, ribAntesDaDireta.insumoUsado);
    await prisma.configDeEtiquetas.update({ where: { id: "etiquetas" }, data: { modoDeImpressao: "RIBBON" } });
    await paginaDeTeste();
    conferir("pagina de teste no ribbon gasta a linha do ribbon", (await ler(rib.id)).insumoUsado, ribAntesDaDireta.insumoUsado + 2);

    const criados = await criarSaquinhos(lote.id, [{ unidades: 1, quantos: 1, insumoId: n2.id }], { criadoPor: "zz-ins" });
    const { trabalhoId: trabalho2 } = await fila.enfileirarSaquinhos(criados.saquinhos.map((s) => s.id), { pedidoPor: "zz-ins" });
    conferir(
      "baixa que lanca nao derruba a impressao",
      [(await responder(trabalho2, "ok", { aoImprimir: async () => { throw new Error("zz"); } })).ok, await situacao(trabalho2)],
      [true, "IMPRESSO"],
    );

    // O gatilho sozinho: cada baixa no seu try/catch, e a que falha nao impede as outras.
    const chamadas = [];
    const lancar = (registro) => async (dados) => {
      chamadas.push(registro(dados));
      throw new Error("zz");
    };
    await aoImprimir({ id: "zz-gatilho", tipo: "SAQUINHOS", saquinhoIds: primeiros.slice(1) }, { consumir: lancar((dados) => dados.chave), consumirLote: lancar((dados) => dados.chaves) });
    conferir("consumo que lanca nao lanca para fora, e tenta todos (os saquinhos num lote so)", chamadas, ["trabalho:zz-gatilho:etiqueta", [`saquinho:${primeiros[1]}`, `saquinho:${primeiros[2]}`]]);
    await prisma.consumoDeInsumo.deleteMany({ where: { chave: "trabalho:zz-gatilho:ribbon" } });

    // Sem insumo cadastrado, a impressao sai igual e nada e gravado.
    await prisma.produto.updateMany({ where: { id: { in: [etq.id, rib.id] } }, data: { ativo: false } });
    conferir("sem insumo de etiqueta nem ribbon a impressao sai", [(await imprimirDeTeste({ saquinhos: 1, insumoId: null })).ok, await linha(`trabalho:${ultimoTrabalho}:etiqueta`, ["pedido"]), await linha(`trabalho:${ultimoTrabalho}:ribbon`, ["pedido"])], [true, null, null]);
    conferir("ribbon sem insumo ativo", await consumirRibbon({ chave: "zz:rib-sem", etiquetas: 4 }), { ok: true, rolos: 0 });

    // Muitos saquinhos numa impressao (500 de uma vez): UMA baixa por insumo, com a linha de consumo de cada saquinho (a
    // chave dele, que a reimpressao bate). O que o estoque nao tinha sai com 0, como na baixa de um so.
    await prisma.produto.update({ where: { id: n4.id }, data: { estoque: 3 } });
    const movimentosDoN4 = async () => prisma.movimentoEstoque.count({ where: { produtoId: n4.id } });
    const movimentosAntes = await movimentosDoN4();
    await imprimirDeTeste({ saquinhos: 5, insumoId: n4.id });
    const chavesDoLote = ultimos.map((id) => `saquinho:${id}`);
    const doLote = await prisma.consumoDeInsumo.findMany({ where: { chave: { in: chavesDoLote } } });
    conferir(
      "lote de saquinhos: um consumo por saquinho, o que faltou com 0, e um movimento so",
      [
        (await ler(n4.id)).estoque,
        doLote.length,
        doLote.filter((consumo) => consumo.baixado === 1).length,
        doLote.every((consumo) => consumo.pedido === 1 && consumo.origem === "saquinho"),
        new Set(doLote.filter((consumo) => consumo.baixado > 0).map((consumo) => consumo.movimentoId)).size,
        (await movimentosDoN4()) - movimentosAntes,
        (await ultimoMovimento(n4.id)).quantidade,
      ],
      [0, 5, 3, true, 1, 1, 3],
    );
    await reimprimirDeTeste(ultimos);
    conferir("reimprimir o lote nao gasta de novo", [await prisma.consumoDeInsumo.count({ where: { chave: { in: chavesDoLote } } }), (await movimentosDoN4()) - movimentosAntes], [5, 1]);

    const ribCurto = await criar("ZZ-INS-RIBC", "ZZ-INS Ribbon curto", { insumo: true, insumoTipo: "RIBBON", insumoRendimento: 1000, insumoUsado: 2500, estoque: 1 });
    conferir("ribbon que vira mais rolos do que ha", await consumirRibbon({ chave: "zz:rib-curto", etiquetas: 2 }), { ok: true, rolos: 2 });
    conferir("rendimento encolhido com 1 rolo: estoque para em 0", [(await ler(ribCurto.id)).estoque, (await ler(ribCurto.id)).insumoUsado], [0, 502]);
    conferir("a linha do ribbon guarda pedido e baixado", await linha("zz:rib-curto", ["pedido", "baixado", "origem"]), { pedido: 2, baixado: 1, origem: "ribbon" });
    conferir("ribbon com a mesma chave nao conta de novo", [await consumirRibbon({ chave: "zz:rib-curto", etiquetas: 2 }), (await ler(ribCurto.id)).insumoUsado], [{ ok: true, rolos: 0, repetido: true }, 502]);
    await prisma.produto.update({ where: { id: ribCurto.id }, data: { insumoRendimento: null } });
    conferir("ribbon sem rendimento nao conta", [await consumirRibbon({ chave: "zz:rib-sem-rend", etiquetas: 2 }), await linha("zz:rib-sem-rend", ["pedido"])], [{ ok: true, rolos: 0 }, null]);
  }

  // -------------------------------------------------------------------------
  // Tarefa 6: os gatilhos do envio do Rise (a caixa e a etiqueta 10x15 na compra do frete)
  // -------------------------------------------------------------------------
  {
    await limpar();
    const { provedores } = await import("../src/lib/frete/provedores/registro.js");
    const { comprarEtiqueta, cancelarEtiqueta, lerEnvio } = await import("../src/lib/frete/envios.js");
    const { listarCaixas } = await import("../src/lib/frete/caixas.js");
    const { config } = await import("../src/lib/integracoes/config.js");
    const { aoComprarEtiqueta, aoCancelarEtiqueta } = await import("../src/lib/insumos/gatilhos.js");

    const cx = await criar("ZZ-INS-CX", "ZZ-INS Caixa 16x11x13", { insumo: true, insumoTipo: "CAIXA_DE_ENVIO", insumoDesde: new Date(), estoque: 10 });
    const e10 = await criar("ZZ-INS-E10", "ZZ-INS Etiqueta 10x15", { insumo: true, insumoTipo: "ETIQUETA_DE_ENVIO", insumoDesde: new Date(), estoque: 100 });
    const medidas = { comprimentoCm: 16, larguraCm: 11, alturaCm: 13, pesoVazioKg: 0.07 };
    const caixa = await prisma.caixaDeEnvio.create({ data: { nome: "CX ZZ-INS 16x11x13", numero: 992, ...medidas, insumoId: cx.id } });
    const caixaSemInsumo = await prisma.caixaDeEnvio.create({ data: { nome: "CX ZZ-INS 17x11x13", numero: 993, ...medidas, comprimentoCm: 17 } });
    const saldos = async () => [(await ler(cx.id)).estoque, (await ler(e10.id)).estoque];

    // Envio pronto para comprar (medido, com declaracao), sem pedido: so o que a compra confere.
    let numero = 99_600_000;
    const envioDeTeste = (caixaDeEnvioId = null) =>
      prisma.envio.create({
        data: {
          numero: ++numero,
          remetente: {},
          destinatario: {},
          caixaDeEnvioId,
          comprimentoCm: 16,
          larguraCm: 11,
          alturaCm: 13,
          pesoKg: 0.2,
          valorDeclarado: 10,
          medidaConferida: true,
          tipoDeDocumento: "DECLARACAO",
          itensDaDeclaracao: [{ descricao: "ZZ-INS", quantidade: 1, valorUnitario: 10 }],
          servicoId: "2",
          servicoNome: "ZZ-INS SEDEX",
          transportadoraNome: "Correios",
          precoCotado: 10,
        },
      });

    // O Melhor Envio do teste: um provedor falso no lugar do de verdade no registro (SEM rede), com a falha sob comando.
    const falso = {
      id: "MELHOR_ENVIO",
      falhar: false,
      saldo: async () => ({ saldo: 1000 }),
      async comprar(envio, { aoCriarNoCarrinho } = {}) {
        if (falso.falhar) throw new Error("zz fora do ar");
        await aoCriarNoCarrinho?.(`zz-ins-${envio.id}`, "ORD-ZZ-INS");
        return { idNoProvedor: `zz-ins-${envio.id}`, protocolo: "ORD-ZZ-INS", custo: 10, rastreio: "ZZ0000BR", validoAte: null, eventos: [] };
      },
      cancelar: async () => ({}),
    };
    const deVerdade = provedores.splice(0, provedores.length, falso);
    const travaDeAntes = config.travas.freteCompra;
    config.travas.freteCompra = true;
    const formato = (valor) => prisma.configDeFrete.upsert({ where: { id: "frete" }, update: { formatoDeImpressao: valor }, create: { id: "frete", formatoDeImpressao: valor } });
    const comFormato = async (valor, acao) => {
      await formato(valor);
      try {
        return await acao();
      } finally {
        await formato("TERMICA");
      }
    };
    const comprar = (envio, opcoes) => comprarEtiqueta(envio.id, "zz", opcoes);

    try {
      await formato("TERMICA");
      const [envio1, envio2, envio3, envio4, envio5, envio6, envio7] = [await envioDeTeste(caixa.id), await envioDeTeste(), await envioDeTeste(caixa.id), await envioDeTeste(caixa.id), await envioDeTeste(caixa.id), await envioDeTeste(caixaSemInsumo.id), await envioDeTeste()];

      conferir("a compra de teste da certo", [(await comprar(envio1)).ok, (await lerEnvio(envio1.id)).status], [true, "A_POSTAR"]);
      conferir("compra desconta a caixa e a 10x15", await saldos(), [9, 99]);
      conferir("as linhas da compra", [await linha(`envio:${envio1.id}:caixa`, ["sku", "baixado", "origem"]), await linha(`envio:${envio1.id}:etiqueta`, ["sku", "baixado", "origem"])], [{ sku: "ZZ-INS-CX", baixado: 1, origem: "envio" }, { sku: "ZZ-INS-E10", baixado: 1, origem: "envio" }]);
      conferir("comprado nao desconta de novo", [(await comprar(envio1)).ok, await saldos()], [false, [9, 99]]);
      conferir("cancelar da certo", (await cancelarEtiqueta(envio1.id, "teste", "zz")).envio?.status, "CANCELADO");
      conferir("cancelar devolve a caixa e nao a etiqueta", await saldos(), [10, 99]);
      await comprar(envio2);
      conferir("Outra medida nao desconta caixa", await saldos(), [10, 98]);
      await comFormato("A4", () => comprar(envio3));
      conferir("formato A4 nao desconta a 10x15", await saldos(), [9, 98]);
      falso.falhar = true;
      const falhou = await comprar(envio4);
      falso.falhar = false;
      conferir("compra que falha no provedor nao desconta", [falhou.ok, await saldos()], [false, [9, 98]]);
      conferir(
        "baixa que lanca nao derruba a compra",
        [(await comprar(envio5, { aoConsumir: async () => { throw new Error("zz"); } })).ok, (await lerEnvio(envio5.id)).status],
        [true, "A_POSTAR"],
      );
      conferir("a baixa que lancou nao descontou", await saldos(), [9, 98]);
      await comprar(envio6);
      conferir("caixa sem insumo so desconta a 10x15", await saldos(), [9, 97]);
      await comFormato(null, () => comprar(envio7));
      conferir("sem formato escolhido nao desconta a 10x15", await saldos(), [9, 97]);
      conferir("caixa traz o insumo", (await listarCaixas()).find((c) => c.id === caixa.id).insumo.sku, "ZZ-INS-CX");
      conferir("caixa sem insumo traz nulo", (await listarCaixas()).find((c) => c.id === caixaSemInsumo.id).insumo, null);

      // O gatilho sozinho: cada baixa no seu try/catch, e nada lanca para fora.
      const chamadas = [];
      await aoComprarEtiqueta({ id: "zz-envio", caixaDeEnvioId: caixa.id }, { consumir: async (dados) => { chamadas.push([dados.chave, dados.quantidade]); throw new Error("zz"); } });
      conferir("consumo que lanca nao lanca para fora, e tenta os dois", chamadas, [["envio:zz-envio:caixa", 1], ["envio:zz-envio:etiqueta", 1]]);
      conferir("cancelar o que nunca descontou nao lanca", await aoCancelarEtiqueta({ id: "zz-nunca" }), undefined);
      conferir("gatilho sem envio nao lanca", [await aoComprarEtiqueta(null), await aoCancelarEtiqueta(null)], [undefined, undefined]);
    } finally {
      provedores.splice(0, provedores.length, ...deVerdade);
      config.travas.freteCompra = travaDeAntes;
    }
  }

  // -------------------------------------------------------------------------
  // Tarefa 7: o gatilho da venda lida (a etiqueta 10x15 do ML, da LI e do Bling)
  // -------------------------------------------------------------------------
  {
    await limpar();
    const { aplicarPedidoLido } = await import("../src/lib/pedidos/banco.js");
    const { aoComprarEtiqueta, aoLerPedido } = await import("../src/lib/insumos/gatilhos.js");
    const { vazio } = await import("../src/lib/pedidos/normalizado.js");

    const e10 = await criar("ZZ-INS-E10", "ZZ-INS Etiqueta 10x15", { insumo: true, insumoTipo: "ETIQUETA_DE_ENVIO", insumoDesde: new Date("2026-12-05T12:00:00Z"), estoque: 50 });
    await prisma.configDeFrete.upsert({ where: { id: "frete" }, update: { formatoDeImpressao: "TERMICA" }, create: { id: "frete", formatoDeImpressao: "TERMICA" } });

    // Pedidos normalizados feitos a mao sobre a forma comum: so o que a leitura precisa para gravar e dizer onde esta o pacote.
    const normalizado = (origem, id, envio, extra = {}) => ({
      ...vazio(),
      origem,
      canal: origem,
      idExterno: `ZZ-INS-${id}`,
      numero: `ZZ-INS-${id}`,
      dataDaVenda: new Date("2026-12-10T12:00:00Z"),
      atualizadoNaOrigemEm: new Date("2026-12-10T12:00:00Z"),
      statusDaOrigem: origem === "LOJA_INTEGRADA" ? "pedido_pago" : "paid",
      totais: { totalProdutos: 10, desconto: 0, freteCobrado: 0, total: 10 },
      envio: { ...vazio().envio, ...envio },
      ...extra,
    });
    const pedidoML = ({ id, envio, pack = null, logistica = "drop_off", data = "2026-12-10" }) =>
      normalizado("MERCADO_LIVRE", id, { tipo: logistica, statusDaOrigem: envio }, { packId: pack, dataDaVenda: new Date(`${data}T12:00:00Z`) });
    const pedidoLI = ({ id, situacao, envio = "correios" }) => normalizado("LOJA_INTEGRADA", id, { tipo: envio, situacaoDoPedido: `pedido_${situacao}` });
    const pedidoBling = ({ id, rastreio = null }) => normalizado("BLING", id, { tipo: "Correios", rastreio });
    const estoque = async () => (await ler(e10.id)).estoque;
    const estoqueDepoisDe = async (...pedidos) => {
      for (const pedido of pedidos) await aplicarPedidoLido(pedido);
      return estoque();
    };
    // O envio do Rise de um pedido do Bling: comprado (desconta na compra) ou cancelado.
    const envioDoRise = (pedidoDeVendaId, status) =>
      prisma.envio.create({
        data: { numero: 99_700_000 + Math.floor(Math.random() * 99_999), pedidoDeVendaId, status, remetente: {}, destinatario: {}, comprimentoCm: 16, larguraCm: 11, alturaCm: 3, pesoKg: 0.2, valorDeclarado: 10, servicoNome: "ZZ-INS SEDEX" },
      });

    conferir("a postar nao desconta", await estoqueDepoisDe(pedidoML({ id: "A", envio: "ready_to_ship" })), 50);
    conferir("postado desconta 1", await estoqueDepoisDe(pedidoML({ id: "A", envio: "shipped" })), 49);
    const pedidoA = await prisma.pedidoDeVenda.findFirst({ where: { numero: "ZZ-INS-A" }, select: { id: true } });
    conferir("a linha da venda", await linha(`pedido:${pedidoA.id}:etiqueta`, ["sku", "baixado", "origem"]), { sku: "ZZ-INS-E10", baixado: 1, origem: "venda" });
    conferir("a mesma venda lida de novo nao repete", await estoqueDepoisDe(pedidoML({ id: "A", envio: "delivered" })), 49);
    conferir("carrinho do ML: 2 pedidos, 1 etiqueta", await estoqueDepoisDe(pedidoML({ id: "B", pack: "900", envio: "shipped" }), pedidoML({ id: "C", pack: "900", envio: "shipped" })), 48);
    conferir("a chave do carrinho", await linha("pack:900:etiqueta", ["baixado"]), { baixado: 1 });
    conferir("lido pela 1a vez ja entregue desconta", await estoqueDepoisDe(pedidoLI({ id: "L1", situacao: "entregue" })), 47);
    conferir("retirada na loja nao desconta", await estoqueDepoisDe(pedidoLI({ id: "L2", envio: "retirada", situacao: "entregue" })), 47);
    conferir("cancelado sem postar nao desconta", await estoqueDepoisDe(pedidoML({ id: "D", envio: "cancelled" })), 47);
    conferir("Full nao desconta", await estoqueDepoisDe(pedidoML({ id: "E", envio: "shipped", logistica: "fulfillment" })), 47);
    conferir("venda anterior ao insumoDesde nao desconta", await estoqueDepoisDe(pedidoML({ id: "F", envio: "shipped", data: "2026-12-01" })), 47);

    // Pedido do Bling com a etiqueta comprada no Rise: a 10x15 sai na compra, e a leitura do postado nao desconta outra.
    const lidoBling = await aplicarPedidoLido(pedidoBling({ id: "BL1" }));
    const envioComprado = await envioDoRise(lidoBling.id, "A_POSTAR");
    await aoComprarEtiqueta(envioComprado);
    conferir("pedido do Bling com envio do Rise desconta so na compra", [await estoque(), await estoqueDepoisDe(pedidoBling({ id: "BL1", rastreio: "ZZ1BR" }))], [46, 46]);
    const lidoBling2 = await aplicarPedidoLido(pedidoBling({ id: "BL2" }));
    await envioDoRise(lidoBling2.id, "CANCELADO");
    conferir("envio do Rise cancelado e postado por fora desconta", await estoqueDepoisDe(pedidoBling({ id: "BL2", rastreio: "ZZ2BR" })), 45);
    conferir("pedido do Bling sem envio do Rise, postado, desconta", await estoqueDepoisDe(pedidoBling({ id: "BL3", rastreio: "ZZ3BR" })), 44);

    const lidoG = await aplicarPedidoLido(pedidoML({ id: "G", envio: "shipped" }), { aoLer: async () => { throw new Error("zz"); } });
    conferir("baixa que lanca nao derruba a leitura", [lidoG.criado, Object.keys(lidoG).sort()], [true, ["avisos", "criado", "id", "status"]]);
    const recebidos = [];
    await aplicarPedidoLido(pedidoML({ id: "G", envio: "shipped", pack: "901" }), { aoLer: async (dados) => recebidos.push(dados) });
    conferir(
      "a leitura entrega o pedido gravado ao gatilho",
      recebidos.map((d) => [d.id === lidoG.id, d.origem, d.packId, new Date(d.dataDaVenda).toISOString(), d.statusDoEnvio, d.tipoDoEnvio]),
      [[true, "MERCADO_LIVRE", "901", "2026-12-10T12:00:00.000Z", "EM_TRANSITO", "drop_off"]],
    );

    // O gatilho sozinho: nada lanca para fora, e a venda ja contada nem chega a tentar de novo.
    const chamadas = [];
    const consumir = async (dados) => { chamadas.push(dados.chave); throw new Error("zz"); };
    const base = { origem: "LOJA_INTEGRADA", packId: null, dataDaVenda: new Date("2026-12-10T12:00:00Z"), statusDoEnvio: "POSTADO", tipoDoEnvio: "correios" };
    await aoLerPedido({ ...base, id: "zz-venda" }, { consumir });
    await aoLerPedido({ ...base, id: pedidoA.id }, { consumir });
    await aoLerPedido({ ...base, id: "zz-venda-2", statusDoEnvio: "A_POSTAR" }, { consumir });
    conferir("consumo que lanca nao lanca para fora; venda ja contada e a nao postada nem tentam", chamadas, ["pedido:zz-venda:etiqueta"]);
    conferir("gatilho sem pedido nao lanca", await aoLerPedido(null), undefined);

    await prisma.produto.update({ where: { id: e10.id }, data: { ativo: false } });
    conferir("sem insumo 10x15 a leitura segue igual", [(await aplicarPedidoLido(pedidoML({ id: "H", envio: "shipped" }))).criado, await linha("pedido:zz-nao:etiqueta", ["baixado"])], [true, null]);
  }

  // -------------------------------------------------------------------------
  // Tarefa 8: reposicao e chegada (Compras)
  // -------------------------------------------------------------------------
  {
    await limpar();
    const { listarAbaixoDoMinimo, adicionarAoPedido, mudarStatus } = await import("../src/lib/compras/banco.js");
    const { entraNaListaDeMinimo } = await import("../src/lib/compras/regras.js");
    const { lancarEstoqueDoItem, desfazerUltimoLancamento } = await import("../src/lib/compras/lancamento.js");
    const { criarBlingFalso } = await import("./lib/blingFalso.js");

    const fornecedor = await prisma.fornecedor.create({ data: { nome: "ZZ-INS Fornecedor", cnpj: null, prazoEntregaDias: 7 } });
    const n2 = await criar("ZZ-INS-N2", "ZZ-INS Saquinho N2 6x9", { insumo: true, insumoTipo: "SAQUINHO_ZIP", insumoLarguraCm: 6, insumoAlturaCm: 9, estoque: 180, estoqueMinimo: 200, estoqueMaximo: 2000 });
    await criar("ZZ-INS-COMUM", "ZZ-INS Produto comum", { estoque: 1, estoqueMinimo: 5 });
    const vinculo = await prisma.produtoFornecedor.create({
      data: { produtoId: n2.id, fornecedorId: fornecedor.id, codigo: "ZZCF-N2", descricao: "Saquinho 6x9 pacote com 1000", precoFornecedor: 35, precoCusto: 0.035, fator: 1000, padrao: true },
    });
    const blingFalso = criarBlingFalso({ produtos: [], saldos: {}, codigosLiberados: ["ZZ-INS-N2"] });
    const base = { ativo: true, tipo: "SIMPLES", pecasProprias: false, estoque: 180, estoqueMinimo: 200 };

    conferir("regra: insumo nao conferido entra; comum nao conferido nao", [entraNaListaDeMinimo({ ...base, insumo: true, conferido: false }), entraNaListaDeMinimo({ ...base, insumo: false, conferido: false })], [true, false]);
    const antes = await listarAbaixoDoMinimo({ busca: "ZZ-INS-N2" });
    conferir("insumo nao conferido entra na reposicao", [antes.total, antes.linhas[0]?.insumo], [1, true]);
    conferir("produto comum nao conferido continua fora", (await listarAbaixoDoMinimo({ busca: "ZZ-INS-COMUM" })).total, 0);

    const novo = await adicionarAoPedido({ produtoId: n2.id, vinculoId: vinculo.id, quantidade: 2 });
    await mudarStatus(novo.pedidoId, "ENVIADO");
    const item = await prisma.itemDoPedidoDeCompra.findFirst({ where: { pedidoId: novo.pedidoId } });
    conferir("o item pede pacotes com o fator do vinculo", [item.quantidade, item.fator], [2, 1000]);
    conferir("com pedido a caminho sai da lista", (await listarAbaixoDoMinimo({ busca: "ZZ-INS-N2" })).total, 0);

    const chegada = await lancarEstoqueDoItem(item.id, 1, { cliente: blingFalso });
    conferir("1 pacote soma 1000", (await ler(n2.id)).estoque, 1180);
    conferir("chegada do insumo nao chama o Bling", blingFalso.chamadas.length, 0);
    conferir("chegada do insumo nao cria lote", await prisma.loteDeEstoque.count({ where: { produtoId: n2.id } }), 0);
    conferir("retorno", [chegada.ok, chegada.bling, "virtual" in chegada, "insumo" in chegada, "loteId" in chegada], [true, { ok: true, insumo: true }, false, false, false]);
    conferir("movimento da chegada nasce tratado", (await ultimoMovimento(n2.id)).enviadoAoBlingEm !== null, true);
    const desfeito = await desfazerUltimoLancamento(item.id, { cliente: blingFalso });
    conferir("desfazer devolve sem Bling", [desfeito.ok, desfeito.bling, (await ler(n2.id)).estoque, blingFalso.chamadas.length], [true, { ok: true, insumo: true }, 180, 0]);
    conferir("movimento do desfazer nasce tratado", (await ultimoMovimento(n2.id)).enviadoAoBlingEm !== null, true);
  }

  // -------------------------------------------------------------------------
  // Tarefa 10: insumo fora de onde e mercadoria
  // -------------------------------------------------------------------------
  {
    await limpar();
    const { readFileSync } = await import("node:fs");
    const { listarProdutosParaEtiquetas } = await import("../src/lib/etiquetas/lista.js");
    const { criarLotesIniciais } = await import("../src/lib/etiquetas/lotes.js");
    const { destinoDoQr } = await import("../src/lib/etiquetas/destinoDoQr.js");
    const { cadastrarNoBling, sincronizarProduto, enviarAjustesDeEstoque, enviarCustoDoFornecedor } = await import("../src/lib/blingSync/envio.js");
    const { lerSaldoParaAjuste, ajustarESincronizar } = await import("../src/lib/blingSync/ajusteComBling.js");
    const { sincronizarEstoqueDoBling } = await import("../src/lib/blingSync/saldos.js");
    const { novoRascunhoML, buscarProdutoParaAnuncio, salvarRascunhoML } = await import("../src/lib/canaisDeVenda/ml/banco.js");
    const { novoRascunhoLI } = await import("../src/lib/canaisDeVenda/li/banco.js");
    const { sincronizarProdutoLI, cadastrarNaLI, completarCadastroLI } = await import("../src/lib/canaisDeVenda/li/envio.js");
    const { pecasParaKit, pecasPermitidas } = await import("../src/lib/composicaoBanco.js");
    const { buscarPecasProprias, prepararPecasDoCadastro } = await import("../src/lib/producao/pecas.js");
    const { buscarProdutosParaProposta } = await import("../src/lib/propostas/banco.js");
    const { gravarProposta } = await import("../src/lib/proposta/banco.js");
    const { filtrarProdutos } = await import("../src/lib/mcp/catalogo.js");
    const { buscarProdutosNoCatalogo } = await import("../src/lib/riseAi/busca.js");
    const { RECUSA_DO_INSUMO, conferirInsumoNoSalvar } = await import("../src/lib/insumos/cadastro.js");
    const { SO_MERCADORIA } = await import("../src/lib/insumos/regras.js");
    const { criarBlingFalso } = await import("./lib/blingFalso.js");

    // Conferido, ativo, com preco, NCM e endereco da loja: tudo o que faria dele mercadoria, menos a chave Insumo.
    const mercadoria = { conferido: true, ativo: true, precoVenda: 1.5, ncm: "39232190", estoque: 180 };
    const n2 = await criar("ZZ-INS-N2", "ZZ-INS Saquinho N2 6x9", { ...mercadoria, insumo: true, insumoTipo: "SAQUINHO_ZIP", insumoLarguraCm: 6, insumoAlturaCm: 9, urlLojaIntegrada: "https://www.4hobby.com.br/zz-ins-n2" });
    const comum = await criar("ZZ-INS-COMUM", "ZZ-INS Produto comum", { ...mercadoria });
    const blingFalso = criarBlingFalso({ produtos: [], saldos: {}, codigosLiberados: ["ZZ-INS-N2", "ZZ-INS-COMUM"] });
    const semCliente = { exigirEscrita() { throw new Error("o cliente nao devia ser chamado"); } };
    const erroDe = async (acao) => {
      try {
        return (await acao())?.erro ?? null;
      } catch (excecao) {
        return `lancou: ${excecao.message}`;
      }
    };
    const tudo = () => true;

    conferir("a marca das consultas de mercadoria", SO_MERCADORIA, { insumo: false });

    // Etiquetas de estoque e o QR publico.
    conferir("etiquetas: o insumo fica fora e o comum entra", [(await listarProdutosParaEtiquetas({ busca: "ZZ-INS-N2" })).total, (await listarProdutosParaEtiquetas({ busca: "ZZ-INS-COMUM" })).total], [0, 1]);
    conferir("lote inicial: so o comum", (await criarLotesIniciais({ skuComeca: "ZZ-INS" })).produtos.map((produto) => produto.sku), ["ZZ-INS-COMUM"]);
    conferir("QR do insumo e o de codigo desconhecido", await destinoDoQr("ZZ-INS-N2"), await destinoDoQr("ZZ-INS-NAO-EXISTE"));

    // Bling: toda porta recusa antes de chamar, e a leitura de saldos pula.
    conferir("Bling recusa cadastrar", await erroDe(() => cadastrarNoBling(n2.id, blingFalso)), RECUSA_DO_INSUMO);
    conferir("Bling recusa sincronizar", await erroDe(() => sincronizarProduto(n2.id, blingFalso)), RECUSA_DO_INSUMO);
    conferir("Bling recusa enviar ajustes", await erroDe(() => enviarAjustesDeEstoque(n2.id, blingFalso)), RECUSA_DO_INSUMO);
    conferir("Bling recusa o custo do fornecedor (o envio da varredura)", await erroDe(() => enviarCustoDoFornecedor(n2.id, blingFalso)), RECUSA_DO_INSUMO);
    conferir("o ajuste da lista de Produtos nao le o Bling", await erroDe(() => lerSaldoParaAjuste(n2.id, blingFalso)), RECUSA_DO_INSUMO);
    conferir("nem ajusta por ali", [await erroDe(() => ajustarESincronizar(n2.id, { tipo: "ENTRADA", quantidade: 5, motivo: "Compra" }, blingFalso)), (await ler(n2.id)).estoque], [RECUSA_DO_INSUMO, 180]);
    conferir("a leitura de saldos pula o insumo", await sincronizarEstoqueDoBling(blingFalso, { produtoIds: [n2.id] }), { atualizados: 0, semCodigoNoBling: 0, falhas: [] });
    conferir("nenhuma chamada ao Bling", blingFalso.chamadas.length, 0);

    // Canais de venda.
    conferir("ML recusa o rascunho", await erroDe(() => novoRascunhoML(n2.id)), RECUSA_DO_INSUMO);
    conferir("ML recusa o insumo como item de anuncio", await erroDe(() => buscarProdutoParaAnuncio("ZZ-INS-N2")), RECUSA_DO_INSUMO);
    const doComum = await novoRascunhoML(comum.id);
    conferir("ML: o comum segue abrindo rascunho", doComum.ok, true);
    // O Salvar nao confia na tela: um rascunho que chega apontando para o insumo e recusado e nada e gravado.
    conferir(
      "ML: o Salvar recusa rascunho com o insumo",
      [await erroDe(() => salvarRascunhoML(null, { ...doComum.rascunho, produtoId: n2.id })), await prisma.anuncio.count({ where: { produtoId: n2.id, canal: "MERCADO_LIVRE" } })],
      [RECUSA_DO_INSUMO, 0],
    );
    conferir("LI recusa o rascunho", await erroDe(() => novoRascunhoLI(n2.id)), RECUSA_DO_INSUMO);
    conferir("LI recusa sincronizar", await erroDe(() => sincronizarProdutoLI(n2.id, semCliente, semCliente)), RECUSA_DO_INSUMO);
    conferir("LI recusa cadastrar", await erroDe(() => cadastrarNaLI(n2.id, semCliente, semCliente)), RECUSA_DO_INSUMO);
    conferir("LI recusa completar o cadastro (o automatico)", await erroDe(() => completarCadastroLI(n2.id, semCliente, semCliente)), RECUSA_DO_INSUMO);

    // Pecas de kit e de lista personalizada.
    const paraKit = await pecasParaKit("ZZ-INS-N2");
    conferir("nao e oferecido como peca de kit (nem como barrado)", [paraKit.itens.length, paraKit.barrados.length], [0, 0]);
    conferir("o gravar do kit recusa", await erroDe(() => pecasPermitidas([n2.id])), "ZZ-INS-N2 é insumo e não pode ser peça de kit.");
    conferir("nao e oferecido como peca propria", [(await buscarPecasProprias("ZZ-INS-N2")).length, (await buscarPecasProprias("ZZ-INS-COMUM")).length], [0, 1]);
    conferir(
      "o gravar da lista personalizada recusa",
      await erroDe(() => prepararPecasDoCadastro({ produtoId: comum.id, tipo: "SIMPLES", campo: JSON.stringify({ ligado: true, pecas: [{ componenteId: n2.id, quantidade: 1 }] }) })),
      "ZZ-INS-N2 é insumo e não entra na lista personalizada.",
    );

    // Propostas, MCP e Rise AI.
    conferir("nao e oferecido na proposta para cliente", [(await buscarProdutosParaProposta("ZZ-INS-N2")).length, (await buscarProdutosParaProposta("ZZ-INS-COMUM")).length], [0, 1]);
    conferir("a proposta de produto recusa", await erroDe(() => gravarProposta("ZZ-INS-N2", { secao: "preco", conteudo: {} })), RECUSA_DO_INSUMO);
    const filtrado = await filtrarProdutos({ termos: "ZZ-INS-N2" }, { pode: tudo });
    conferir("MCP filtrarProdutos nao traz", [filtrado.total, filtrado.produtos.length, (await filtrarProdutos({ termos: "ZZ-INS-COMUM" }, { pode: tudo })).total], [0, 0, 1]);
    conferir("a busca do Rise AI nao traz", [(await buscarProdutosNoCatalogo("ZZ-INS-N2")).produtos.length, (await buscarProdutosNoCatalogo("ZZ-INS-COMUM")).produtos.length], [0, 1]);

    // Virar insumo limpa o endereco da loja: e por ele que o chat da loja e o QR enxergam um produto.
    const virou = await prisma.$transaction((tx) => conferirInsumoNoSalvar(tx, { produtoId: comum.id, dados: { insumo: true, insumoTipo: "OUTRO" } }));
    conferir("virar insumo apaga o endereco da loja", [virou.ok, Object.hasOwn(virou.gravar ?? {}, "urlLojaIntegrada"), virou.gravar?.urlLojaIntegrada ?? null], [true, true, null]);

    // As paginas nao se importam aqui (sao do Next): a guarda le o fonte e confere a marca em cada consulta de mercadoria.
    const fonte = (caminho) => readFileSync(new URL(`../src/app/${caminho}`, import.meta.url), "utf8");
    const usos = (caminho) => fonte(caminho).split("SO_MERCADORIA").length - 1;
    conferir(
      "as paginas que listam ou contam mercadoria usam a marca",
      ["produtos/page.jsx", "anuncios/page.jsx", "page.jsx", "indicadores/estoque/page.jsx", "cadastros/[tipo]/page.jsx"].map((caminho) => usos(caminho) >= 2),
      [true, true, true, true, true],
    );
  }

  // -------------------------------------------------------------------------
  // Tarefa 12: a carga inicial (os 7 insumos que o dono ja escolheu) e o formato da etiqueta de envio
  // -------------------------------------------------------------------------
  {
    console.log("\nCarga inicial");
    await limpar();
    const { cargaInicialDeInsumos, marcarEnvioNaTermica } = await import("../src/lib/insumos/cargaInicial.js");
    const P = "ZZ-INS-CARGA-";
    const contar = (prefixo) => prisma.produto.count({ where: { sku: { startsWith: prefixo } } });
    const porSku = (sku) => prisma.produto.findUnique({ where: { sku } });

    conferir("simular nao grava", [(await cargaInicialDeInsumos({ prefixo: P })).criar.length, await contar(P)], [7, 0]);
    const criada = await cargaInicialDeInsumos({ confirmar: true, prefixo: P });
    conferir("confirmar cria os sete, na ordem da lista", [criada.criar, criada.jaExistem, await contar(P)], [["N1", "N2", "N4", "N6", "ETQ-50X30", "RIBBON-110X65", "ETQ-10X15"].map((sku) => P + sku), [], 7]);
    conferir("segunda vez nao cria", await cargaInicialDeInsumos({ confirmar: true, prefixo: P }).then((r) => [r.criar.length, r.jaExistem.length, r.jaExistem[0]]), [0, 7, `${P}N1`]);
    const n4 = await porSku(`${P}N4`);
    conferir("nasce insumo ativo, com estoque 0, sem minimo, fora do Bling e da loja", [n4.insumo, n4.ativo, n4.estoque, n4.estoqueMinimo, n4.blingId, n4.urlLojaIntegrada, n4.conferido], [true, true, 0, null, null, null, false]);
    conferir("N4 com a medida do anuncio", [n4.tituloBase.endsWith("Saquinho zip N4 8,5×12"), n4.insumoTipo, Number(n4.insumoLarguraCm), Number(n4.insumoAlturaCm)], [true, "SAQUINHO_ZIP", 8.5, 12]);
    conferir("N6 com a medida do anuncio", [Number((await porSku(`${P}N6`)).insumoLarguraCm), Number((await porSku(`${P}N6`)).insumoAlturaCm)], [12, 17.3]);
    const rolo = await porSku(`${P}RIBBON-110X65`);
    conferir("ribbon com rendimento e o rolo no comeco", [rolo.insumoTipo, rolo.insumoRendimento, rolo.insumoUsado], ["RIBBON", 3900, 0]);
    conferir("etiqueta de estoque e a de envio com o tipo certo", [(await porSku(`${P}ETQ-50X30`)).insumoTipo, (await porSku(`${P}ETQ-10X15`)).insumoTipo], ["ETIQUETA_DE_ESTOQUE", "ETIQUETA_DE_ENVIO"]);
    conferir("insumoDesde na etiqueta de envio", (await porSku(`${P}ETQ-10X15`)).insumoDesde !== null, true);

    // Tipo unico que ja tem insumo ativo (o dono cadastrou a mao, com outro codigo): a carga nao cria um segundo.
    await limpar();
    await criar("ZZ-INS-RIB-DO-DONO", "ZZ-INS Ribbon do dono", { insumo: true, insumoTipo: "RIBBON", insumoRendimento: 1000 });
    await criar(`${P}N2`, "ZZ-INS produto comum com o codigo N2");
    const parcial = await cargaInicialDeInsumos({ confirmar: true, prefixo: P });
    conferir(
      "tipo unico ja cadastrado e codigo ja usado ficam como estao",
      [parcial.jaExistem, parcial.criar.length, (await porSku(`${P}N2`)).insumo, await prisma.produto.count({ where: { insumo: true, insumoTipo: "RIBBON", ativo: true, sku: { startsWith: "ZZ-INS" } } })],
      [[`${P}N2`, `${P}RIBBON-110X65`], 5, false, 1],
    );

    // O formato da etiqueta de envio: vazio vira termica (sem ele a 10x15 nunca descontaria no envio do Rise); o
    // escolhido pelo dono fica.
    const formato = (valor) => prisma.configDeFrete.upsert({ where: { id: "frete" }, update: { formatoDeImpressao: valor }, create: { id: "frete", formatoDeImpressao: valor } });
    const formatoAgora = async () => (await prisma.configDeFrete.findUnique({ where: { id: "frete" } }))?.formatoDeImpressao ?? null;
    await formato(null);
    conferir("formato vazio: simular diz que marca e nao grava", [await marcarEnvioNaTermica(), await formatoAgora()], [{ marcar: true, atual: null }, null]);
    conferir("formato vazio: confirmar grava termica", [await marcarEnvioNaTermica({ confirmar: true }), await formatoAgora()], [{ marcar: true, atual: null }, "TERMICA"]);
    await formato("A4");
    conferir("formato escolhido pelo dono fica", [await marcarEnvioNaTermica({ confirmar: true }), await formatoAgora()], [{ marcar: false, atual: "A4" }, "A4"]);
  }
} finally {
  await prisma.trabalhoDeImpressao.deleteMany({ where: { pedidoPor: "zz-ins" } });
  if (configDeFreteDeAntes) {
    const { id: _id, atualizadoEm: _atualizadoEm, ...linhaDoFrete } = configDeFreteDeAntes;
    await prisma.configDeFrete.update({ where: { id: "frete" }, data: linhaDoFrete });
  } else await prisma.configDeFrete.deleteMany({ where: { id: "frete" } });
  if (configDeEtiquetasDeAntes) await prisma.configDeEtiquetas.update({ where: { id: "etiquetas" }, data: { colunas: configDeEtiquetasDeAntes.colunas, modoDeImpressao: configDeEtiquetasDeAntes.modoDeImpressao } });
  else await prisma.configDeEtiquetas.deleteMany({ where: { id: "etiquetas" } });
  await limpar();
  if (pausados.length) await prisma.produto.updateMany({ where: { id: { in: pausados } }, data: { ativo: true } });
  await prisma.$disconnect();
}

console.log(falhas === 0 ? "\nTodas as asserções passaram." : `\n${falhas} asserção(ões) falharam.`);
process.exit(falhas === 0 ? 0 : 1);
