import https from "node:https";

import forge from "node-forge";

import { config } from "@/lib/integracoes/config";
import { certificadoParaAssinar } from "@/lib/propostas/certificado";

/**
 * A consulta das notas emitidas contra o CNPJ da loja (NFeDistribuicaoDFe, medida no piloto de 26/12/2026). So CONSULTA: nao
 * existe aqui, de proposito, nenhuma funcao de manifestacao do destinatario.
 *
 * O certificado A1 sai do cofre direto para a memoria: o .pfx, a senha e a chave nunca vao a disco nem a log.
 */

const NS = "http://www.portalfiscal.inf.br/nfe/wsdl/NFeDistribuicaoDFe";
const HOST = "www1.nfe.fazenda.gov.br";
const CAMINHO = "/NFeDistribuicaoDFe/NFeDistribuicaoDFe.asmx";
/** Rio Grande do Sul, a UF da loja. */
const UF_DO_AUTOR = 43;
const TEMPO_LIMITE_MS = 45_000;
const TAMANHO_MAXIMO = 20 * 1024 * 1024;

export class SefazDesligada extends Error {
  constructor() {
    super("A leitura da SEFAZ está desligada neste computador (SEFAZ_NOTAS).");
    this.name = "SefazDesligada";
  }
}

function chaveECertificado({ pfx, senha }) {
  const p12 = forge.pkcs12.pkcs12FromAsn1(forge.asn1.fromDer(forge.util.createBuffer(pfx.toString("binary"))), false, senha);
  const { pkcs8ShroudedKeyBag, keyBag, certBag } = forge.pki.oids;
  const chave = [pkcs8ShroudedKeyBag, keyBag].flatMap((tipo) => p12.getBags({ bagType: tipo })[tipo] ?? [])[0]?.key;
  const certificados = (p12.getBags({ bagType: certBag })[certBag] ?? []).map((bolsa) => bolsa.cert).filter(Boolean);
  const daLoja = certificados.find((certificado) => chave && certificado.publicKey.n.equals(chave.n));
  if (!daLoja) throw new Error("O certificado digital não tem a chave da loja.");
  // O da loja primeiro e a cadeia depois: a SEFAZ recusa a conexao sem os intermediarios.
  const cert = [daLoja, ...certificados.filter((certificado) => certificado !== daLoja)].map((certificado) => forge.pki.certificateToPem(certificado)).join("\n");
  return { key: forge.pki.privateKeyToPem(chave), cert };
}

const envelope = (cnpj, ultNSU) =>
  `<?xml version="1.0" encoding="utf-8"?><soap12:Envelope xmlns:soap12="http://www.w3.org/2003/05/soap-envelope"><soap12:Body><nfeDistDFeInteresse xmlns="${NS}"><nfeDadosMsg><distDFeInt xmlns="http://www.portalfiscal.inf.br/nfe" versao="1.01"><tpAmb>1</tpAmb><cUFAutor>${UF_DO_AUTOR}</cUFAutor><CNPJ>${cnpj}</CNPJ><distNSU><ultNSU>${ultNSU}</ultNSU></distNSU></distDFeInt></nfeDadosMsg></nfeDistDFeInteresse></soap12:Body></soap12:Envelope>`;

/** `{ cnpj, consultar(ultNSU) }`. Lanca `SefazDesligada` com a trava fechada, antes de abrir o certificado. */
export async function abrirClienteSefaz() {
  if (!config.travas.sefazNotas) throw new SefazDesligada();
  const guardado = await certificadoParaAssinar();
  if (!guardado?.cnpj) throw new Error("O certificado digital da loja não está cadastrado ou venceu (Configurações › Empresa).");
  const cnpj = String(guardado.cnpj).replace(/\D/g, "");
  const tls = chaveECertificado(guardado);

  async function consultar(ultNSU) {
    if (!config.travas.sefazNotas) throw new SefazDesligada();
    if (!/^\d{15}$/.test(ultNSU) || Number(ultNSU) === 0) throw new Error("A posição da fila da SEFAZ é inválida.");
    const corpo = envelope(cnpj, ultNSU);
    return new Promise((resolver, recusar) => {
      const pedido = https.request(
        { host: HOST, path: CAMINHO, method: "POST", ...tls, timeout: TEMPO_LIMITE_MS, headers: { "Content-Type": `application/soap+xml; charset=utf-8; action="${NS}/nfeDistDFeInteresse"`, "Content-Length": Buffer.byteLength(corpo) } },
        (resposta) => {
          const partes = [];
          let tamanho = 0;
          resposta.on("data", (parte) => {
            tamanho += parte.length;
            if (tamanho > TAMANHO_MAXIMO) pedido.destroy(new Error("resposta grande demais"));
            else partes.push(parte);
          });
          resposta.on("error", recusar);
          resposta.on("end", () => {
            if (resposta.statusCode !== 200) recusar(new Error(`a SEFAZ respondeu HTTP ${resposta.statusCode}`));
            else resolver(Buffer.concat(partes).toString("utf8"));
          });
        },
      );
      pedido.on("timeout", () => pedido.destroy(new Error("a SEFAZ não respondeu a tempo")));
      pedido.on("error", recusar);
      pedido.end(corpo);
    });
  }

  return { cnpj, consultar };
}
