import "dotenv/config";

/**
 * Testes das notas de compra pela SEFAZ (spec 2026-12-26-notas-de-compra-pela-sefaz-design.md). SEM rede: as respostas sao
 * montadas aqui no formato medido no piloto, com CNPJ, nomes e chaves inventados.
 *
 *   npm run teste:notas-sefaz
 *
 * No banco so escreve dados ZZ e a linha "zz-teste" do cursor; apaga tudo no fim.
 */

const { register } = await import("node:module");
const { pathToFileURL } = await import("node:url");
const { gzipSync } = await import("node:zlib");
register(new URL("./resolver-alias.js", import.meta.url), pathToFileURL("./"));

const { chaveNoPdf, chaveNoTexto, digitoDaChave } = await import("../src/lib/compras/chaveNoPdf.js");

let falhas = 0;
function conferir(nome, obtido, esperado) {
  const ok = JSON.stringify(obtido) === JSON.stringify(esperado);
  if (!ok) falhas++;
  console.log(`${ok ? "ok   " : "FALHA"} ${nome}${ok ? "" : ` -> obtido ${JSON.stringify(obtido)}, esperado ${JSON.stringify(esperado)}`}`);
}

const LOJA = "99888777000166";
const VENDEDOR = "11222333000181";
const nsu = (n) => String(n).padStart(15, "0");
const chaveDe = (numero, cnpj = VENDEDOR, modelo = "55") => {
  const primeiros = `352612${cnpj}${modelo}001${String(numero).padStart(9, "0")}1${String(numero).padStart(8, "0")}`;
  return primeiros + digitoDaChave(primeiros);
};

const resumoXml = ({ numero, valor, data = "2026-12-18T10:00:00-03:00", cnpj = VENDEDOR, nome = "ZZ VENDEDOR LTDA", modelo = "55" }) =>
  `<resNFe xmlns="http://www.portalfiscal.inf.br/nfe" versao="1.01"><chNFe>${chaveDe(numero, cnpj, modelo)}</chNFe><CNPJ>${cnpj}</CNPJ><xNome>${nome}</xNome><dhEmi>${data}</dhEmi><tpNF>1</tpNF><vNF>${valor}</vNF><cSitNFe>1</cSitNFe></resNFe>`;

const notaXml = ({ numero, valor, data = "2026-12-18T10:00:00-03:00", cnpj = VENDEDOR, nome = "ZZ VENDEDOR LTDA", pedidoML = null, itens = [["ZZ Gerador", 3, 112.9]] }) =>
  `<nfeProc xmlns="http://www.portalfiscal.inf.br/nfe" versao="4.00"><NFe><infNFe Id="NFe${chaveDe(numero, cnpj)}" versao="4.00"><ide><mod>55</mod><serie>1</serie><nNF>${numero}</nNF><dhEmi>${data}</dhEmi></ide><emit><CNPJ>${cnpj}</CNPJ><xNome>${nome}</xNome></emit><dest><CNPJ>${LOJA}</CNPJ></dest>${itens
    .map(([item, quantidade, preco], i) => `<det nItem="${i + 1}"><prod><cProd>P${i + 1}</cProd><xProd>${item}</xProd><uCom>UN</uCom><qCom>${quantidade}.0000</qCom><vUnCom>${preco}</vUnCom><vProd>${(quantidade * preco).toFixed(2)}</vProd></prod>${pedidoML ? `<infAdProd>xPed:${pedidoML} Total aproximado de tributos: R$10,00</infAdProd>` : ""}</det>`)
    .join("")}<total><ICMSTot><vNF>${valor}</vNF></ICMSTot></total></infNFe></NFe><protNFe><infProt><chNFe>${chaveDe(numero, cnpj)}</chNFe></infProt></protNFe></nfeProc>`;

const eventoXml = (numero, tipo) => `<resEvento xmlns="http://www.portalfiscal.inf.br/nfe" versao="1.01"><chNFe>${chaveDe(numero)}</chNFe><dhEvento>2026-12-20T09:00:00-03:00</dhEvento><tpEvento>${tipo}</tpEvento><xEvento>x</xEvento></resEvento>`;

/** A resposta SOAP com os documentos comprimidos, como a SEFAZ manda. */
function resposta({ cStat = 138, ult, max = ult, docs = [] }) {
  const zips = docs.map(([n, esquema, xml]) => `<docZip NSU="${nsu(n)}" schema="${esquema}_v1.01.xsd">${gzipSync(xml).toString("base64")}</docZip>`).join("");
  return `<?xml version="1.0"?><soap:Envelope><soap:Body><nfeDistDFeInteresseResult><retDistDFeInt><cStat>${cStat}</cStat><xMotivo>motivo ${cStat}</xMotivo><ultNSU>${nsu(ult)}</ultNSU><maxNSU>${nsu(max)}</maxNSU>${zips ? `<loteDistDFeInt>${zips}</loteDistDFeInt>` : ""}</retDistDFeInt></nfeDistDFeInteresseResult></soap:Body></soap:Envelope>`;
}

// ---- Regras puras ----
const { lerResposta, documentoParaNota, depoisDaResposta, proximas4h, comoLigar, sugerir } = await import("../src/lib/compras/sefaz/regras.js");

const lida = lerResposta(resposta({ ult: 12, max: 40, docs: [[11, "resNFe", resumoXml({ numero: 7, valor: "338.70" })], [12, "procNFe", notaXml({ numero: 7, valor: "338.70", pedidoML: "2000020294356182" })]] }));
conferir("resposta: situacao e cursor", [lida.cStat, lida.ultNSU, lida.maxNSU, lida.documentos.map((d) => [d.nsu, d.esquema])], [138, nsu(12), nsu(40), [[nsu(11), "resNFe"], [nsu(12), "procNFe"]]]);
conferir("resposta que nao e da SEFAZ", lerResposta("<html>fora do ar</html>"), null);

const resumo = documentoParaNota(lida.documentos[0], LOJA);
conferir("resumo vira nota sem XML", [resumo.tipo, resumo.dados.chave, resumo.dados.numero, resumo.dados.valorTotal, resumo.dados.xml, resumo.dados.emitenteNome], ["nota", chaveDe(7), "7", 338.7, null, "ZZ VENDEDOR LTDA"]);
const completa = documentoParaNota(lida.documentos[1], LOJA);
conferir("XML completo: itens e numero da venda do ML", [completa.dados.numerosDoML, completa.dados.itens], [["2000020294356182"], [{ codigo: "P1", nome: "ZZ Gerador", ncm: null, quantidade: 3, unidade: "UN", valorUnitario: 112.9, total: 338.7 }]]);
conferir("nota da propria loja fica de fora", documentoParaNota({ nsu: nsu(1), esquema: "resNFe", xml: resumoXml({ numero: 8, valor: "1", cnpj: LOJA }) }, LOJA), null);
conferir("modelo diferente de 55 fica de fora", documentoParaNota({ nsu: nsu(1), esquema: "resNFe", xml: resumoXml({ numero: 8, valor: "1", modelo: "65" }) }, LOJA), null);
conferir("cancelamento", documentoParaNota({ nsu: nsu(1), esquema: "resEvento", xml: eventoXml(7, "110111") }, LOJA), { tipo: "cancelamento", chave: chaveDe(7), em: new Date("2026-12-20T09:00:00-03:00") });
conferir("cancelamento por substituicao tambem", documentoParaNota({ nsu: nsu(1), esquema: "procEventoNFe", xml: eventoXml(7, "110112") }, LOJA)?.tipo, "cancelamento");
conferir("CT-e e outros eventos sao ignorados", documentoParaNota({ nsu: nsu(1), esquema: "resEvento", xml: eventoXml(7, "610600") }, LOJA), null);

const DEZ_H = new Date("2026-12-27T10:00:00-03:00");
conferir("4h de amanha", proximas4h(DEZ_H).toISOString(), "2026-12-28T07:00:00.000Z");
conferir("de madrugada, antes das 4h: hoje", proximas4h(new Date("2026-12-27T01:00:00-03:00")).toISOString(), "2026-12-27T07:00:00.000Z");
conferir("as 4h em ponto: amanha", proximas4h(new Date("2026-12-27T04:00:00-03:00")).toISOString(), "2026-12-28T07:00:00.000Z");
const passo = (r, feitas = 1) => { const p = depoisDaResposta(r, { feitas, agora: DEZ_H }); return [p.seguir, p.bloqueio, p.proximaPermitidaEm?.toISOString() ?? null]; };
conferir("ha mais na fila: segue", passo({ cStat: 138, ultNSU: nsu(12), maxNSU: nsu(40) }), [true, false, null]);
conferir("fim da fila: espera 1 hora", passo({ cStat: 138, ultNSU: nsu(40), maxNSU: nsu(40) }), [false, false, "2026-12-27T14:00:00.000Z"]);
conferir("nada novo: espera 1 hora", passo({ cStat: 137, ultNSU: nsu(40), maxNSU: nsu(40) }), [false, false, "2026-12-27T14:00:00.000Z"]);
conferir("bloqueio: so amanha as 4h", passo({ cStat: 656, ultNSU: nsu(12), maxNSU: nsu(40) }), [false, true, "2026-12-28T07:00:00.000Z"]);
conferir("outro codigo: para ate amanha, sem ser bloqueio", passo({ cStat: 215, ultNSU: null, maxNSU: null }), [false, false, "2026-12-28T07:00:00.000Z"]);
conferir("teto de 30 chamadas: para", passo({ cStat: 138, ultNSU: nsu(12), maxNSU: nsu(40) }, 30)[0], false);

const nota = (extra = {}) => ({ id: "n1", numerosDoML: [], valorTotal: 59.22, emitidaEm: new Date("2026-11-13T12:00:00-03:00"), emitenteCnpj: VENDEDOR, ...extra });
const pedido = (extra = {}) => ({ id: "p1", status: "ENVIADO", compras: ["2000019489275140"], total: 59.22, dataDaCompra: new Date("2026-11-11T20:00:00-03:00"), temNota: false, ...extra });
const ligar = (n, ps, ns = [n]) => comoLigar(n, ps, ns);
conferir("liga pelo numero da venda do ML, mesmo com outro valor", ligar(nota({ numerosDoML: ["2000019489275140"], valorTotal: 1 }), [pedido({ temNota: true })]), { pedidoId: "p1", por: "NUMERO_ML" });
conferir("numero de compra que o Rise nao tem: nao cai no valor", ligar(nota({ numerosDoML: ["2000019489279999"] }), [pedido()]), null);
conferir("dois numeros de pedidos diferentes: nao escolhe", ligar(nota({ numerosDoML: ["1", "2"] }), [pedido({ compras: ["1"] }), pedido({ id: "p2", compras: ["2"] })]), null);
conferir("liga pelo valor unico", ligar(nota(), [pedido(), pedido({ id: "p2", total: 60 })]), { pedidoId: "p1", por: "VALOR" });
conferir("mesmo valor em dois pedidos: nao liga", ligar(nota(), [pedido(), pedido({ id: "p2" })]), null);
conferir("duas notas do mesmo valor: nao liga", ligar(nota(), [pedido()], [nota(), nota({ id: "n2" })]), null);
conferir("nota emitida antes da compra: nao liga", ligar(nota({ emitidaEm: new Date("2026-11-10T12:00:00-03:00") }), [pedido()]), null);
conferir("nota 11 dias depois: nao liga", ligar(nota({ emitidaEm: new Date("2026-11-22T21:00:00-03:00") }), [pedido()]), null);
conferir("nota no mesmo dia, mais cedo que a compra: liga (o dia e o que vale)", ligar(nota({ emitidaEm: new Date("2026-11-11T00:00:00-03:00") }), [pedido()])?.por, "VALOR");
conferir("pedido que ja tem nota nao entra pelo valor", ligar(nota(), [pedido({ temNota: true })]), null);
conferir("pedido cancelado nao entra", ligar(nota({ numerosDoML: ["2000019489275140"] }), [pedido({ status: "CANCELADO" })]), null);

const fornecedores = [{ id: "f1", cnpj: "17.142.314/0001-21", outros: [] }, { id: "f2", cnpj: "30.715.071/0001-31", outros: ["34550877000178"] }];
const deCompra = (extra) => ({ id: "c1", fornecedorId: "f1", status: "FINALIZADO", total: 100, data: new Date("2026-11-11T12:00:00-03:00"), ...extra });
const daFilial = nota({ emitenteCnpj: "17142314000393", valorTotal: 90, emitidaEm: new Date("2026-11-11T12:00:00-03:00") });
conferir("sugere pela filial (8 primeiros digitos)", sugerir(daFilial, [deCompra()], fornecedores), "c1");
conferir("sugere pelo CNPJ aprendido", sugerir(nota({ emitenteCnpj: "34550877000178" }), [deCompra({ id: "c2", fornecedorId: "f2" })], fornecedores), "c2");
conferir("entre dois, o de valor igual vem antes do mais proximo", sugerir(daFilial, [deCompra(), deCompra({ id: "c3", total: 90, data: new Date("2026-11-01T12:00:00-03:00") })], fornecedores), "c3");
conferir("fornecedor desconhecido: sem sugestao", sugerir(nota({ emitenteCnpj: "55555555000155" }), [deCompra()], fornecedores), null);
conferir("rascunho e cancelado nao sao sugeridos", sugerir(daFilial, [deCompra({ status: "RASCUNHO" }), deCompra({ id: "c4", status: "CANCELADO" })], fornecedores), null);
conferir("pedido longe da nota (mais de 45 dias) nao e sugerido", sugerir(daFilial, [deCompra({ data: new Date("2026-09-01T12:00:00-03:00") })], fornecedores), null);

// ---- O PDF da nota (DANFE) ----
{
  const { lerDanfe, chaveTemDanfe } = await import("../src/lib/compras/danfe/ler.js");
  const { danfeEmPdf, respostaDoDanfe } = await import("../src/lib/compras/danfe/pdf.js");
  const { PDFParse } = await import("pdf-parse");
  const lerPdf = async (bytes) => {
    const leitor = new PDFParse({ data: new Uint8Array(bytes) });
    const { text, total } = await leitor.getText();
    await leitor.destroy();
    return { texto: text.replace(/\s+/g, " "), folhas: total };
  };
  const tributo = "<imposto><ICMS><ICMS00><orig>1</orig><CST>00</CST><vBC>338.70</vBC><pICMS>12.00</pICMS><vICMS>40.64</vICMS></ICMS00></ICMS><IPI><IPITrib><CST>50</CST><vBC>338.70</vBC><pIPI>3.25</pIPI><vIPI>11.01</vIPI></IPITrib></IPI><PIS><PISAliq><CST>01</CST></PISAliq></PIS></imposto>";
  const cheia = (opcoes = {}, { complementar = "Obs &amp; aviso", extra = "" } = {}) =>
    notaXml({ numero: 7, valor: "338.70", ...opcoes })
      .replaceAll("</prod>", `</prod>${tributo}`)
      .replace("</total>", `</total><transp><modFrete>0</modFrete><vol><qVol>2</qVol><pesoB>1.500</pesoB></vol><vol><qVol>1</qVol><pesoB>0.500</pesoB></vol></transp><cobr><dup><nDup>001</nDup><dVenc>2027-01-15</dVenc><vDup>169.35</vDup></dup><dup><nDup>002</nDup><dVenc>2027-02-15</dVenc><vDup>169.35</vDup></dup></cobr><infAdic><infCpl>${complementar}</infCpl></infAdic>${extra}`)
      .replace("<infProt>", "<infProt><dhRecbto>2026-12-18T10:01:02-03:00</dhRecbto><nProt>143260000000001</nProt>");
  const nota = lerDanfe(cheia());
  conferir("DANFE: o imposto do item sai do ICMS e do IPI, sem misturar", [nota.itens[0].cst, nota.itens[0].aliquotaIcms, nota.itens[0].valorIcms, nota.itens[0].aliquotaIpi, nota.itens[0].valorIpi], ["100", 12, 40.64, 3.25, 11.01]);
  conferir("DANFE: volumes somados, parcelas e texto", [nota.volumes.quantidade, nota.volumes.pesoBruto, nota.duplicatas.map((d) => d.valor), nota.complementares], [3, 2, [169.35, 169.35], ["Obs & aviso"]]);
  const uma = await danfeEmPdf(cheia());
  const lidoDoPdf = await lerPdf(uma.bytes);
  conferir("PDF de uma folha com chave, protocolo, parcela e item", [uma.folhas, lidoDoPdf.folhas, [chaveDe(7).replace(/(.{4})(?=.)/g, "$1 "), "143260000000001 - 18/12/2026 10:01:02", "VENC. 15/02/2027", "ZZ Gerador", "Nº 000.000.007", "FOLHA 1/1"].filter((parte) => !lidoDoPdf.texto.includes(parte))], [1, 1, []]);
  const muitos = Array.from({ length: 150 }, (_, i) => [`ZZ Item ${i + 1} fim`, 1, 1]);
  const longa = await danfeEmPdf(cheia({ itens: muitos }, { complementar: `${"palavra ".repeat(620)}ULTIMA` }));
  const doLongo = await lerPdf(longa.bytes);
  conferir("PDF de varias folhas: nenhum item nem texto se perde", [longa.folhas === doLongo.folhas && longa.folhas > 1, muitos.filter(([nome]) => !doLongo.texto.includes(nome)).length, (doLongo.texto.match(/palavra/g) ?? []).length, doLongo.texto.includes("ULTIMA"), doLongo.texto.includes(`FOLHA ${longa.folhas}/${longa.folhas}`)], [true, 0, 620, true, true]);
  const curtaComTexto = await danfeEmPdf(cheia({}, { complementar: `${"palavra ".repeat(620)}ULTIMA` }));
  conferir("um item e texto longo: o texto continua noutra folha", [curtaComTexto.folhas, (await lerPdf(curtaComTexto.bytes)).texto.includes("ULTIMA")], [2, true]);
  conferir("nota cancelada sai com o aviso; a outra nao", [(await lerPdf((await danfeEmPdf(cheia(), { cancelada: true })).bytes)).texto.includes("NOTA CANCELADA"), lidoDoPdf.texto.includes("CANCELADA")], [true, false]);
  const { default: sharp } = await import("sharp");
  const logo = await sharp({ create: { width: 160, height: 86, channels: 3, background: "#000000" } }).png().toBuffer();
  const imagensDe = (danfe) => (danfe.bytes.toString("latin1").match(/\/Subtype \/Image/g) ?? []).length;
  const comLogo = await danfeEmPdf(cheia({ itens: muitos }), { logo });
  conferir("logo: uma imagem so, mesmo em varias folhas; sem logo ou com logo ilegivel a nota sai igual", [comLogo.folhas > 1, imagensDe(comLogo), imagensDe(uma), (await danfeEmPdf(cheia(), { logo: Buffer.from("nada") })).folhas], [true, 1, 0, 1]);
  const textoComLogo = (await lerPdf(comLogo.bytes)).texto;
  conferir("com logo, o nome, a chave e os itens continuam na nota", [chaveDe(7).replace(/(.{4})(?=.)/g, "$1 "), "ZZ Item 150 fim", `FOLHA 1/${comLogo.folhas}`].filter((parte) => !textoComLogo.includes(parte)), []);
  conferir("sem protocolo, o PDF diz",(await lerPdf((await danfeEmPdf(notaXml({ numero: 7, valor: "1" }))).bytes)).texto.includes("sem o protocolo"), true);
  const emGrupos = chaveDe(7).replace(/(.{4})(?=.)/g, "$1 ");
  conferir("a chave sai do PDF", [await chaveNoPdf(uma.bytes), await chaveNoPdf(longa.bytes)], [chaveDe(7), chaveDe(7)]);
  conferir("chave colada no telefone; duas chaves, digito errado e PDF quebrado nao", [chaveNoTexto(`(11) 3333-4444\n${emGrupos}\n12`), chaveNoTexto(`${chaveDe(7)} ref ${chaveDe(8)}`), chaveNoTexto(chaveDe(7).slice(0, 43) + ((Number(chaveDe(7)[43]) + 1) % 10)), await chaveNoPdf(Buffer.from("%PDF-1.4 x"))], [chaveDe(7), null, null, null]);
  conferir("so a NF-e (modelo 55) tem PDF", [await danfeEmPdf("<a/>"), await danfeEmPdf(notaXml({ numero: 7, valor: "1" }).replace("<mod>55", "<mod>65")), chaveTemDanfe(chaveDe(7)), chaveTemDanfe(chaveDe(7, VENDEDOR, "65")), respostaDoDanfe(null).status], [null, null, true, false, 422]);
}

// ---- Com o banco ----
const { prisma } = await import("../src/lib/db.js");
const { config } = await import("../src/lib/integracoes/config.js");
const { lerNotasDaSefaz, deveLerAgora, situacaoDaLeitura } = await import("../src/lib/compras/sefaz/leitura.js");
const { ligarSozinhas, ligarNota, desfazerLigacao, marcarSemPedido, listarNotas, lerNota, notasDesde } = await import("../src/lib/compras/sefaz/banco.js");
const { anexarNotaFiscal, excluirNotaFiscal, excluirPedido } = await import("../src/lib/compras/banco.js");

const LINHA = "zz-teste";
const FORNECEDORES = ["ZZ SEFAZ ML", "ZZ SEFAZ Fornecedor"];
const EU = { login: "zz-teste", nome: "ZZ" };

async function limpar() {
  const pedidos = await prisma.pedidoDeCompra.findMany({ where: { fornecedor: { nome: { in: FORNECEDORES } } }, select: { id: true, notasFiscais: { select: { id: true } } } });
  for (const { id, notasFiscais } of pedidos) for (const anexo of notasFiscais) await excluirNotaFiscal(id, anexo.id);
  await prisma.notaRecebida.deleteMany({ where: { emitenteNome: { startsWith: "ZZ " } } });
  await prisma.pedidoDeCompra.deleteMany({ where: { fornecedor: { nome: { in: FORNECEDORES } } } });
  await prisma.fornecedor.deleteMany({ where: { nome: { in: FORNECEDORES } } });
  await prisma.leituraDaSefaz.deleteMany({ where: { id: LINHA } });
  await prisma.atividade.deleteMany({ where: { acao: { startsWith: "notaDeCompra." }, resumo: { contains: "ZZ " } } });
}

/** A SEFAZ falsa: devolve as respostas na ordem e anota o NSU de cada consulta. Uma funcao na lista e chamada (para lancar). */
function sefazFalsa(...respostas) {
  const pedidos = [];
  return { cnpj: LOJA, pedidos, consultar: async (n) => { pedidos.push(n); const r = respostas.shift(); if (!r) throw new Error("consulta a mais"); return typeof r === "function" ? r() : r; } };
}

try {
  await limpar();
  const ml = await prisma.fornecedor.create({ data: { nome: FORNECEDORES[0] } });
  const outro = await prisma.fornecedor.create({ data: { nome: FORNECEDORES[1], cnpj: "17.142.314/0001-21" } });
  let proximo = ((await prisma.pedidoDeCompra.aggregate({ _max: { numero: true } }))._max.numero ?? 0) + 1;
  const compraDoML = (compras, total, data = "2026-12-17T20:00:00-03:00") =>
    prisma.pedidoDeCompra.create({
      data: {
        fornecedorId: ml.id, numero: proximo++, status: "ENVIADO", origem: "MERCADO_LIVRE", enviadoEm: new Date(data),
        aliexpress: { create: { externoId: `ZZ${compras[0]}`, statusTexto: "Pago", dataDoPedido: new Date(data), totalInformado: total, moeda: "BRL", linhas: { create: compras.map((c) => ({ externoLinhaId: `${c}:MLB1:`, productId: "MLB1", titulo: "ZZ", quantidadeComprada: 1, precoComprado: 1 })) } } },
      },
    });
  const pedidoDoRise = (preco, data) =>
    prisma.pedidoDeCompra.create({ data: { fornecedorId: outro.id, numero: proximo++, status: "ENVIADO", enviadoEm: new Date(data), frete: preco } });
  const notaDe = (n) => prisma.notaRecebida.findUnique({ where: { chave: chaveDe(n) }, include: { pedido: true } });
  const cursor = () => prisma.leituraDaSefaz.findUnique({ where: { id: LINHA } });
  let agora = new Date("2026-12-27T04:00:00-03:00");
  const ler = (cliente) => lerNotasDaSefaz({ cliente, relogio: () => agora, pausaMs: 0, linha: LINHA });

  console.log("\nLeitura da fila");
  conferir("trava desligada: nada sai", [config.travas.sefazNotas, (await lerNotasDaSefaz({ linha: LINHA })).motivo, await deveLerAgora(agora, LINHA)], [false, "desligada", false]);
  // Queda no segundo lote: o primeiro fica, com o cursor nele.
  const caiu = sefazFalsa(resposta({ ult: 3850, max: 3900, docs: [[3849, "resNFe", resumoXml({ numero: 9001, valor: "338.70" })]] }), () => { throw new Error("rede"); });
  const queda = await ler(caiu);
  conferir("queda no meio: o que veio fica e o cursor esta no lote gravado", [queda.ok, queda.notas, caiu.pedidos, (await cursor()).ultNSU], [false, 1, ["000000000003835", nsu(3850)], nsu(3850)]);
  conferir("depois de erro, so as 4h do dia seguinte", (await cursor()).proximaPermitidaEm.toISOString(), "2026-12-28T07:00:00.000Z");
  const cedo = sefazFalsa();
  conferir("antes da hora nao consulta", [(await ler(cedo)).motivo, cedo.pedidos.length], ["espera", 0]);

  agora = new Date("2026-12-28T04:00:00-03:00");
  const bloqueio = await ler(sefazFalsa(resposta({ cStat: 656, ult: 0, max: 0 })));
  conferir("bloqueio isolado: aviso, sem mexer no cursor", [bloqueio.ok, bloqueio.falhas, (await cursor()).ultNSU, (await cursor()).bloqueios], [true, 1, nsu(3850), 1]);
  agora = new Date("2026-12-29T04:00:00-03:00");
  conferir("segundo dia de bloqueio: falha", [(await ler(sefazFalsa(resposta({ cStat: 656, ult: 0, max: 0 })))).ok, (await cursor()).bloqueios], [false, 2]);

  agora = new Date("2026-12-30T04:00:00-03:00");
  const lote = resposta({ ult: 3860, docs: [
    [3851, "procNFe", notaXml({ numero: 9001, valor: "338.70", pedidoML: "99000000000001" })],
    [3852, "resNFe", resumoXml({ numero: 9001, valor: "338.70" })],
    [3853, "procNFe", notaXml({ numero: 9002, valor: "112.90", pedidoML: "99000000000002" })],
    [3854, "procNFe", notaXml({ numero: 9003, valor: "50.00" })],
    [3855, "resEvento", eventoXml(9003, "110111")],
    [3856, "resNFe", resumoXml({ numero: 9099, valor: "9.99", cnpj: LOJA })],
  ] });
  const duas = await Promise.all([ler(sefazFalsa(lote)), ler(sefazFalsa(lote))]);
  conferir("duas leituras juntas: so uma consulta", duas.map((r) => r.motivo ?? "leu").sort(), ["espera", "leu"]);
  conferir("o XML completa o resumo e o resumo repetido nao o apaga", [Boolean((await notaDe(9001)).xml), (await notaDe(9001)).numerosDoML, await prisma.notaRecebida.count({ where: { chave: chaveDe(9001) } })], [true, ["99000000000001"], 1]);
  conferir("cancelada marcada; a da propria loja fora", [Boolean((await notaDe(9003)).canceladaEm), await prisma.notaRecebida.count({ where: { chave: chaveDe(9099, LOJA) } })], [true, 0]);
  conferir("leitura boa zera o bloqueio", [(await cursor()).bloqueios, (await cursor()).ultimoErro, (await cursor()).ultNSU], [0, null, nsu(3860)]);
  conferir("com a trava desligada o botao fica apagado", (await situacaoDaLeitura(agora, LINHA)).podeLer, false);
  config.travas.sefazNotas = true;
  conferir("no mesmo dia nao le de novo", await deveLerAgora(new Date("2026-12-30T12:00:00-03:00"), LINHA), false);
  conferir("no dia seguinte, so depois das 4h", [await deveLerAgora(new Date("2026-12-31T03:59:00-03:00"), LINHA), await deveLerAgora(new Date("2026-12-31T04:00:00-03:00"), LINHA)], [false, true]);
  conferir("botao apagado por 1 hora", [(await situacaoDaLeitura(new Date("2026-12-30T04:30:00-03:00"), LINHA)).podeLer, (await situacaoDaLeitura(new Date("2026-12-30T05:01:00-03:00"), LINHA)).podeLer], [false, true]);
  config.travas.sefazNotas = false;
  agora = new Date("2026-12-31T04:00:00-03:00");
  const parada = sefazFalsa(resposta({ ult: 3860, max: 3999 }));
  conferir("fila que nao anda: nao repete a mesma consulta", [(await ler(parada)).ok, parada.pedidos.length], [true, 1]);

  console.log("\nLigacao ao pedido");
  conferir("compra ainda nao lida: a nota espera", (await notaDe(9001)).situacao, "PENDENTE");
  const junto = await compraDoML(["99000000000001", "99000000000002"], 451.6);
  await ligarSozinhas();
  conferir("lida a compra, as duas notas entram no mesmo pedido", [(await notaDe(9001)).pedidoId, (await notaDe(9002)).pedidoId, (await notaDe(9002)).ligadaPor], [junto.id, junto.id, "NUMERO_ML"]);
  conferir("viraram anexo do pedido", await prisma.notaFiscalCompra.count({ where: { pedidoId: junto.id } }), 2);
  conferir("a cancelada nao se liga", [(await notaDe(9003)).situacao, (await ligarNota((await notaDe(9003)).id, junto.id, EU)).ok], ["PENDENTE", false]);
  conferir("desfazer tira o anexo", [(await desfazerLigacao((await notaDe(9002)).id, EU)).ok, await prisma.notaFiscalCompra.count({ where: { pedidoId: junto.id } })], [true, 1]);
  await ligarSozinhas();
  conferir("desfeita nao volta sozinha", (await notaDe(9002)).situacao, "PENDENTE");
  await excluirNotaFiscal(junto.id, (await notaDe(9001)).notaFiscalId);
  await ligarSozinhas();
  conferir("apagada no pedido: volta para Sem pedido e fica la", [(await notaDe(9001)).situacao, (await notaDe(9001)).pedidoId], ["PENDENTE", null]);

  const FILIAL = "17142314000393";
  const ALHEIO = "34550877000178";
  const criar = async (n, dados) => {
    const { dados: lidos } = documentoParaNota({ nsu: nsu(n), esquema: "procNFe", xml: notaXml({ numero: n, ...dados }) }, LOJA);
    return prisma.notaRecebida.create({ data: lidos });
  };
  const deFora = await criar(9010, { valor: "90.00", cnpj: ALHEIO, nome: "ZZ ALHEIA", data: "2026-12-10T10:00:00-03:00" });
  const pc = await pedidoDoRise(100, "2026-12-09T10:00:00-03:00");
  await ligarSozinhas();
  conferir("fornecedor fora do ML nunca liga sozinho", (await lerNota(deFora.id)).nota.situacao, "PENDENTE");
  conferir("CNPJ desconhecido: sem sugestao", (await lerNota(deFora.id)).nota.sugestao, null);
  const daFilialNoBanco = await criar(9011, { valor: "91.00", cnpj: FILIAL, nome: "ZZ FILIAL", data: "2026-12-10T10:00:00-03:00" });
  conferir("filial: sugere o pedido", (await lerNota(daFilialNoBanco.id)).nota.sugestao?.id, pc.id);
  conferir("ligar a mao", (await ligarNota(deFora.id, pc.id, EU)).ok, true);
  const seguinte = await criar(9012, { valor: "92.00", cnpj: ALHEIO, nome: "ZZ ALHEIA", data: "2026-12-11T10:00:00-03:00" });
  conferir("aprendeu o CNPJ: a proxima ja vem sugerida", (await lerNota(seguinte.id)).nota.sugestao?.id, pc.id);
  conferir("dois cliques em Ligar: o segundo recusa e nao duplica", [(await ligarNota(deFora.id, pc.id, EU)).ok, await prisma.notaFiscalCompra.count({ where: { chave: deFora.chave } })], [false, 1]);
  await desfazerLigacao(deFora.id, EU);
  conferir("desfazer esquece o CNPJ aprendido", (await lerNota(seguinte.id)).nota.sugestao, null);

  await anexarNotaFiscal(pc.id, new File([seguinte.xml], "a-mao.xml"), "zz");
  await ligarSozinhas();
  const aMao = await prisma.notaRecebida.findUnique({ where: { id: seguinte.id } });
  conferir("ja anexada a mao: so liga", [aMao.situacao, aMao.ligadaPor, aMao.criouOAnexo, await prisma.notaFiscalCompra.count({ where: { chave: seguinte.chave } })], ["LIGADA", "ANEXO", false, 1]);
  conferir("em outro pedido recusa", (await ligarNota(seguinte.id, junto.id, EU)).ok, false);
  await desfazerLigacao(seguinte.id, EU);
  await ligarSozinhas();
  conferir("desfazer nao apaga o anexo do dono nem religa", [await prisma.notaFiscalCompra.count({ where: { chave: seguinte.chave } }), (await prisma.notaRecebida.findUnique({ where: { id: seguinte.id } })).situacao], [1, "PENDENTE"]);

  await ligarNota(daFilialNoBanco.id, pc.id, EU);
  await prisma.pedidoDeCompra.update({ where: { id: pc.id }, data: { status: "RASCUNHO" } });
  conferir("pedido excluido: a nota continua, sem pedido", [(await excluirPedido(pc.id)).ok, (await prisma.notaRecebida.findUnique({ where: { id: daFilialNoBanco.id } }))?.situacao], [true, "PENDENTE"]);

  conferir("nao e de pedido, e o desfazer", [(await marcarSemPedido(deFora.id, true, EU)).ok, (await marcarSemPedido(deFora.id, true, EU)).ok, (await marcarSemPedido(deFora.id, false, EU)).ok], [true, false, true]);
  const lista = await listarNotas({ situacao: "todas", busca: "ZZ ALHEIA", ordenar: "valor", direcao: "asc" });
  conferir("lista: busca, ordem e contagem", [lista.total, lista.linhas.map((l) => l.numero), lista.contagens.pendentes], [2, ["9010", "9012"], 2]);
  conferir("busca pela chave", (await listarNotas({ situacao: "todas", busca: deFora.chave })).linhas.map((l) => l.numero), ["9010"]);
  conferir("o aviso conta as novas que esperam", (await notasDesde(new Date(Date.now() - 60_000))).esperam.some((n) => n.numero === "9010"), true);

  console.log("\nPelo MCP");
  const { FERRAMENTAS_DE_NOTAS_DE_COMPRA_ESCRITA: escrita, FERRAMENTAS_DE_NOTAS_DE_COMPRA_LEITURA: leitura } = await import("../src/lib/mcp/notasDeCompra.js");
  const { RESTRITO } = await import("../src/lib/riseAi/busca.js");
  const { numeroDoPedido } = await import("../src/lib/compras/regras.js");
  const usar = (nome, argumentos, pode = () => true) => [...escrita, ...leitura].find((f) => f.nome === nome).executar(argumentos, { pode, usuario: "zz-teste" }).catch((erro) => ({ recusa: erro.message }));
  const semCusto = (recurso) => recurso !== "dado.custo";
  const codigo = numeroDoPedido(junto.numero);
  const situacao = async () => (await prisma.notaRecebida.findUnique({ where: { id: deFora.id } })).situacao;
  const lidaSemCusto = await usar("lerNotaDeCompra", { nota: deFora.chave }, semCusto);
  conferir("sem ver custo: valor e itens restritos", [lidaSemCusto.valor, lidaSemCusto.itens.every((item) => item.total === RESTRITO && item.valorUnitario === RESTRITO)], [RESTRITO, true]);
  conferir("o link do PDF so para quem ve custo", [lidaSemCusto.pdf ?? null, (await usar("lerNotaDeCompra", { nota: deFora.chave })).pdf?.endsWith(`/api/compras/notas-recebidas/${deFora.id}/pdf`) ?? (await usar("lerNotaDeCompra", { nota: deFora.chave })).aviso], [null, true]);
  conferir("so leitura nao liga", Boolean((await usar("ligarNotaAoPedido", { nota: deFora.chave, pedido: codigo, confirmo: true }, (_recurso, nivel) => nivel === "ver")).recusa), true);
  const registros = () => prisma.atividade.count({ where: { acao: { startsWith: "notaDeCompra." }, login: "zz-teste" } });
  const antesDoMcp = await registros();
  await usar("ligarNotaAoPedido", { nota: deFora.chave, pedido: codigo });
  conferir("sem confirmo nada grava", await situacao(), "PENDENTE");
  conferir("com confirmo liga", [(await usar("ligarNotaAoPedido", { nota: deFora.chave, pedido: codigo, confirmo: true })).gravado, await situacao()], [true, "LIGADA"]);
  conferir("desfaz em dois passos", [Boolean((await usar("desfazerLigacaoDaNota", { nota: deFora.chave })).gravado), await situacao(), (await usar("desfazerLigacaoDaNota", { nota: deFora.chave, confirmo: true })).gravado, await situacao()], [false, "LIGADA", true, "PENDENTE"]);
  conferir("marca e desmarca", [(await usar("marcarNotaSemPedido", { nota: deFora.chave, confirmo: true })).gravado, await situacao(), (await usar("marcarNotaSemPedido", { nota: deFora.chave, semPedido: false, confirmo: true })).gravado, await situacao()], [true, "SEM_PEDIDO", true, "PENDENTE"]);
  const { buscarPedidosParaNota } = await import("../src/lib/compras/sefaz/banco.js");
  conferir("a escolha do pedido mostra o total que o ML informou", (await buscarPedidosParaNota(codigo))[0]?.total, Number((await prisma.pedidoAliExpress.findUnique({ where: { pedidoId: junto.id } })).totalInformado));
  conferir("pelo MCP o registro nao sai em dobro", await registros(), antesDoMcp);
  // ---- O PDF anexado no pedido traz o XML ----
  const { anexarNotaAoPedido } = await import("../src/lib/compras/sefaz/banco.js");
  const { danfeEmPdf } = await import("../src/lib/compras/danfe/pdf.js");
  const notaNova = (n) => prisma.notaRecebida.findUnique({ where: { chave: chaveDe(n, ALHEIO) } });
  const pdfDe = async (xml, nome = "danfe.pdf") => new File([(await danfeEmPdf(xml)).bytes], nome);
  const doPdf = await criar(9020, { valor: "55.00", cnpj: ALHEIO, nome: "ZZ DO PDF", data: "2026-12-11T10:00:00-03:00" });
  const pcPdf = await pedidoDoRise(55, "2026-12-10T10:00:00-03:00");
  const comPdf = await anexarNotaAoPedido(pcPdf.id, await pdfDe(doPdf.xml), EU);
  conferir("PDF anexado traz o XML e liga a nota", [comPdf.ok, comPdf.aviso ?? null, comPdf.notas.map((n) => [n.xml, n.numero, n.daSefaz]), (await notaNova(9020)).pedidoId], [true, null, [[false, "9020", false], [true, "9020", true]], pcPdf.id]);
  conferir("o mesmo PDF de novo recusa", (await anexarNotaAoPedido(pcPdf.id, await pdfDe(doPdf.xml), EU)).ok, false);
  await desfazerLigacao(doPdf.id, EU);
  await ligarSozinhas();
  conferir("desfazer tira o XML, deixa o PDF e a nota nao volta sozinha", [(await prisma.notaFiscalCompra.findMany({ where: { pedidoId: pcPdf.id } })).map((n) => n.arquivo.slice(-4)), (await notaNova(9020)).situacao], [[".pdf"], "PENDENTE"]);
  const tarde = notaXml({ numero: 9021, valor: "56.00", cnpj: ALHEIO, nome: "ZZ TARDE" });
  const antes = await anexarNotaAoPedido(pcPdf.id, await pdfDe(tarde), EU);
  conferir("XML que ainda nao veio: avisa e entra quando chegar", [antes.ok, /quando chegar/.test(antes.aviso)], [true, true]);
  await criar(9021, { valor: "56.00", cnpj: ALHEIO, nome: "ZZ TARDE", data: "2026-12-11T10:00:00-03:00" });
  await ligarSozinhas();
  conferir("chegou: ligou sozinha pelo PDF", [(await notaNova(9021)).pedidoId, (await notaNova(9021)).ligadaPor], [pcPdf.id, "ANEXO"]);
  const pcOutro = await pedidoDoRise(56, "2026-12-10T10:00:00-03:00");
  conferir("nota de outro pedido: o PDF fica e o aviso diz", [(await anexarNotaAoPedido(pcOutro.id, await pdfDe(tarde), EU)).aviso?.includes("já está anexada"), (await notaNova(9021)).pedidoId], [true, pcPdf.id]);
  conferir("PDF sem chave avisa", /não pôde ser lida/.test((await anexarNotaAoPedido(pcOutro.id, new File(["%PDF-1.4 x"], "a.pdf"), EU)).aviso), true);
} finally {
  config.travas.sefazNotas = false;
  await limpar();
  await prisma.$disconnect();
}

console.log(falhas ? `\n${falhas} falha(s)` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
