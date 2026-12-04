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

console.log(falhas === 0 ? "\nTodas as asserções passaram." : `\n${falhas} asserção(ões) falharam.`);
process.exit(falhas === 0 ? 0 : 1);
