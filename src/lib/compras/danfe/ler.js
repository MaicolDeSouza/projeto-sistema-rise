import { bloco, tag } from "@/lib/compras/notaFiscalXml";

/**
 * Tudo o que o DANFE mostra, tirado do XML da NF-e (pedido do dono em 27/12/2026: a SEFAZ so entrega o XML, e o Rise monta o
 * PDF dele). Puro. Campo que nao veio fica null ou vazio; nada e calculado nem inventado aqui.
 */

const blocos = (trecho, nome) => String(trecho ?? "").match(new RegExp(`<(?:[\\w-]+:)?${nome}[\\s>][\\s\\S]*?</(?:[\\w-]+:)?${nome}>`, "g")) ?? [];

function numero(trecho, nome) {
  const texto = tag(trecho, nome);
  return texto !== null && Number.isFinite(Number(texto)) ? Number(texto) : null;
}

function endereco(trecho) {
  const rua = [tag(trecho, "xLgr"), tag(trecho, "nro")].filter(Boolean).join(", ");
  return {
    logradouro: [rua, tag(trecho, "xCpl")].filter(Boolean).join(" - "),
    bairro: tag(trecho, "xBairro"),
    municipio: tag(trecho, "xMun"),
    uf: tag(trecho, "UF"),
    cep: tag(trecho, "CEP"),
    telefone: tag(trecho, "fone"),
  };
}

const documento = (trecho) => tag(trecho, "CNPJ") ?? tag(trecho, "CPF") ?? tag(trecho, "idEstrangeiro");

function item(det) {
  const prod = bloco(det, "prod");
  const imposto = bloco(det, "imposto");
  const icms = bloco(imposto, "ICMS");
  const ipi = bloco(imposto, "IPI");
  return {
    codigo: tag(prod, "cProd"),
    nome: tag(prod, "xProd"),
    complemento: tag(det, "infAdProd"),
    ncm: tag(prod, "NCM"),
    // A origem e o CST (ou CSOSN) andam juntos na coluna, como no DANFE.
    cst: `${tag(icms, "orig") ?? ""}${tag(icms, "CST") ?? tag(icms, "CSOSN") ?? ""}`,
    cfop: tag(prod, "CFOP"),
    unidade: tag(prod, "uCom"),
    quantidade: numero(prod, "qCom"),
    valorUnitario: numero(prod, "vUnCom"),
    total: numero(prod, "vProd"),
    baseIcms: numero(icms, "vBC"),
    valorIcms: numero(icms, "vICMS"),
    aliquotaIcms: numero(icms, "pICMS"),
    valorIpi: numero(ipi, "vIPI"),
    aliquotaIpi: numero(ipi, "pIPI"),
  };
}

/** Local de retirada ou de entrega diferente do endereco da nota: o DANFE o escreve nas informacoes complementares. */
function outroLocal(rotulo, trecho) {
  if (!trecho) return null;
  const e = endereco(trecho);
  return `${rotulo}: ${[tag(trecho, "xNome"), documento(trecho), e.logradouro, e.bairro, [e.municipio, e.uf].filter(Boolean).join("/"), e.cep].filter(Boolean).join(", ")}`;
}

/** A nota tem PDF? So o modelo 55 (o DANFE da NFC-e e outro desenho). O modelo mora na chave, posicoes 21 e 22. */
export const chaveTemDanfe = (chave) => String(chave ?? "").length === 44 && String(chave).slice(20, 22) === "55";

/** @returns {object|null} null quando o XML nao e de uma NF-e modelo 55. */
export function lerDanfe(texto) {
  const xml = String(texto ?? "");
  const infNFe = /<(?:[\w-]+:)?infNFe\b([^>]*)>/.exec(xml);
  const ide = bloco(xml, "ide");
  if (!infNFe || tag(ide, "mod") !== "55") return null;
  const emit = bloco(xml, "emit");
  const dest = bloco(xml, "dest");
  const total = bloco(xml, "ICMSTot");
  const ibsCbs = bloco(xml, "IBSCBSTot");
  const transp = bloco(xml, "transp");
  const transporta = bloco(transp, "transporta");
  const veiculo = bloco(transp, "veicTransp");
  const volumes = blocos(transp, "vol");
  const cobranca = bloco(xml, "cobr");
  const fatura = bloco(cobranca, "fat");
  const adicionais = bloco(xml, "infAdic");
  const protocolo = bloco(xml, "infProt");
  const somar = (campo) => volumes.reduce((soma, volume) => (numero(volume, campo) === null ? soma : (soma ?? 0) + numero(volume, campo)), null);
  const juntar = (campo) => [...new Set(volumes.map((volume) => tag(volume, campo)).filter(Boolean))].join(", ") || null;
  const valores = Object.fromEntries(["vBC", "vICMS", "vBCST", "vST", "vProd", "vFrete", "vSeg", "vDesc", "vOutro", "vIPI", "vTotTrib", "vNF"].map((campo) => [campo, numero(total, campo)]));
  return {
    chave: /Id\s*=\s*["']NFe(\w{44})["']/.exec(infNFe[1])?.[1] ?? tag(protocolo, "chNFe"),
    numero: tag(ide, "nNF"),
    serie: tag(ide, "serie"),
    entrada: tag(ide, "tpNF") === "0",
    homologacao: tag(ide, "tpAmb") === "2",
    natureza: tag(ide, "natOp"),
    emissao: tag(ide, "dhEmi") ?? tag(ide, "dEmi"),
    saida: tag(ide, "dhSaiEnt") ?? tag(ide, "dSaiEnt"),
    protocolo: tag(protocolo, "nProt") ? { numero: tag(protocolo, "nProt"), em: tag(protocolo, "dhRecbto") } : null,
    emitente: { nome: tag(emit, "xNome"), documento: documento(emit), ie: tag(emit, "IE"), iest: tag(emit, "IEST"), ...endereco(bloco(emit, "enderEmit")) },
    destinatario: { nome: tag(dest, "xNome"), documento: documento(dest), ie: tag(dest, "IE"), ...endereco(bloco(dest, "enderDest")) },
    fatura: fatura ? { numero: tag(fatura, "nFat"), original: numero(fatura, "vOrig"), desconto: numero(fatura, "vDesc"), liquido: numero(fatura, "vLiq") } : null,
    duplicatas: blocos(cobranca, "dup").map((dup) => ({ numero: tag(dup, "nDup"), vencimento: tag(dup, "dVenc"), valor: numero(dup, "vDup") })),
    valores,
    transporte: {
      modalidade: tag(transp, "modFrete"),
      nome: tag(transporta, "xNome"),
      documento: documento(transporta),
      ie: tag(transporta, "IE"),
      endereco: tag(transporta, "xEnder"),
      municipio: tag(transporta, "xMun"),
      uf: tag(transporta, "UF"),
      antt: tag(veiculo, "RNTC"),
      placa: tag(veiculo, "placa"),
      ufDaPlaca: tag(veiculo, "UF"),
    },
    volumes: { quantidade: somar("qVol"), especie: juntar("esp"), marca: juntar("marca"), numeracao: juntar("nVol"), pesoBruto: somar("pesoB"), pesoLiquido: somar("pesoL") },
    itens: blocos(xml, "det").map(item),
    complementares: [
      tag(adicionais, "infCpl"),
      outroLocal("Local de retirada", bloco(xml, "retirada")),
      outroLocal("Local de entrega", bloco(xml, "entrega")),
    ].filter(Boolean),
    ibs: numero(bloco(ibsCbs, "gIBS"), "vIBS"),
    cbs: numero(bloco(ibsCbs, "gCBS"), "vCBS"),
    fisco: tag(adicionais, "infAdFisco"),
  };
}
