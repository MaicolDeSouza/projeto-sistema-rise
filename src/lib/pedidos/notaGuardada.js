import { mkdir, readFile, rename, stat, unlink, writeFile } from "node:fs/promises";
import path from "node:path";

import sharp from "sharp";

import { obter } from "@/lib/coleta/http";
import { logoDaEmpresa } from "@/lib/compras/dadosDoPdf";
import { danfeEmPdf } from "@/lib/compras/danfe/pdf";
import { lerXmlDaNfe, pareceXml, tag } from "@/lib/compras/notaFiscalXml";
import { NOTA_AUTORIZADA } from "@/lib/conferencia/passos";
import { prisma } from "@/lib/db";

/**
 * A nota do Bling guardada no Rise (pedido do dono em 28/12/2026). O link do PDF do Bling abre uma pagina que pede o CNPJ do
 * cliente, e nao um PDF; o link do XML vem livre. O Rise guarda o XML em `dados/notas/<chave>.xml` (a mesma pasta da nota
 * informada a mao, ja no backup) e monta o PDF dele com o gerador das notas de compra.
 */

const PASTA = path.join(process.cwd(), "dados", "notas");
const LIMITE_DO_ARQUIVO = 5 * 1024 * 1024;
const TEMPO_DO_DOWNLOAD_MS = 30 * 1000;
const DIAS_DA_PASSADA = 15;

/** So https e pela rede publica (o `obter` barra IP interno, tambem no redirecionamento), ate 5 MB. */
export async function baixarArquivoDaNota(url) {
  const resposta = await obter(url, { sinal: AbortSignal.timeout(TEMPO_DO_DOWNLOAD_MS), tetoDoCorpo: (status) => (status === 200 ? LIMITE_DO_ARQUIVO + 1 : 0) });
  if (resposta.status !== 200 || !resposta.bytes) throw new Error(`o link respondeu ${resposta.status}`);
  if (resposta.truncado || resposta.bytes.length > LIMITE_DO_ARQUIVO) throw new Error("arquivo acima de 5 MB");
  return Buffer.from(resposta.bytes);
}

/** A chave vira nome de arquivo: so 44 digitos passam. */
const chaveValida = (chave) => (/^\d{44}$/.test(String(chave ?? "")) ? String(chave) : null);
const arquivoDe = (chave, pasta) => path.join(pasta, `${chave}.xml`);
const chaveDoXml = (bytes) => lerXmlDaNfe(bytes.toString("utf8"))?.chave ?? null;

async function lerGuardado(chave, pasta) {
  try {
    const bytes = await readFile(arquivoDe(chave, pasta));
    return chaveDoXml(bytes) === chave ? bytes : null;
  } catch {
    return null;
  }
}

/** Escreve ao lado e renomeia: quem le nunca encontra o arquivo pela metade. Falhar aqui nao impede de abrir a nota. */
async function guardar(chave, bytes, pasta) {
  const destino = arquivoDe(chave, pasta);
  const provisorio = `${destino}.${process.pid}-${Date.now()}.tmp`;
  try {
    await mkdir(pasta, { recursive: true });
    await writeFile(provisorio, bytes);
    await rename(provisorio, destino);
    return true;
  } catch (erro) {
    console.error("[nota] nao foi possivel guardar o XML", erro?.message ?? erro);
    await unlink(provisorio).catch(() => {});
    return false;
  }
}

/**
 * O XML da nota do Bling: o guardado ou, na falta dele, o do link, que passa a ficar guardado. So guarda o XML da propria nota
 * (mesma chave) e com o protocolo da Sefaz: o de uma nota ainda sem autorizacao mudaria depois. Lanca quando o link falha.
 * @returns {Promise<Buffer|null>} null quando a nota nao tem de onde tirar o XML.
 */
export async function xmlDaNotaDoBling(nf, { baixar = baixarArquivoDaNota, pasta = PASTA } = {}) {
  const chave = chaveValida(nf?.chave);
  const guardado = chave ? await lerGuardado(chave, pasta) : null;
  if (guardado) return guardado;

  const origem = String(nf?.urlXml || nf?.xml || "").trim();
  if (!origem) return null;
  let bytes;
  if (origem.startsWith("<")) bytes = Buffer.from(origem);
  else if (/^https:\/\//i.test(origem)) bytes = Buffer.from(await baixar(origem));
  else throw new Error("o link do arquivo não é https");
  if (!pareceXml(bytes)) throw new Error("o Bling não devolveu o XML da nota");

  const doArquivo = chaveDoXml(bytes);
  // XML de OUTRA nota nunca sai como se fosse desta.
  if (chave && doArquivo && doArquivo !== chave) throw new Error("o XML do Bling é de outra nota");
  if (chave && doArquivo && tag(bytes.toString("utf8"), "nProt")) await guardar(chave, bytes, pasta);
  return bytes;
}

/** O logo de Dados da empresa, reduzido: o original (1600 px) deixaria cada nota do e-mail 20 vezes maior. Sem ele, null. */
async function logoDaNota() {
  try {
    const logo = await logoDaEmpresa();
    return logo ? await sharp(logo).resize(500, 500, { fit: "inside", withoutEnlargement: true }).png({ palette: true }).toBuffer() : null;
  } catch {
    return null;
  }
}

/**
 * O PDF (DANFE) montado do XML, com o logo da 4hobby (pedido do dono em 28/12/2026); null quando o XML nao e de NF-e modelo 55.
 * O XML nao muda no cancelamento: quem diz e a venda.
 */
export async function pdfDoXmlDaNota(nf, xml) {
  const danfe = await danfeEmPdf(Buffer.from(xml).toString("utf8"), { cancelada: /cancel/i.test(String(nf?.status ?? "")), logo: await logoDaNota() });
  return danfe ? Buffer.from(danfe.bytes) : null;
}

/**
 * O arquivo da nota do Bling para abrir ou baixar.
 * @param {"pdf"|"xml"} tipo
 * @returns {Promise<Buffer|null>}
 */
export async function arquivoDaNotaDoBling(nf, tipo, opcoes = {}) {
  const xml = await xmlDaNotaDoBling(nf, opcoes);
  return !xml || tipo === "xml" ? xml : pdfDoXmlDaNota(nf, xml);
}

/**
 * A passada do worker: guarda o XML das notas autorizadas das vendas dos ultimos 15 dias, para a nota abrir mesmo com o Bling
 * fora do ar. A de venda mais antiga e guardada na primeira vez que alguem a abre. Uma por vez e nunca lanca.
 * @returns {Promise<{ guardadas: number, erros: string[] }>}
 */
export async function guardarNotasDoBling({ limite = 20, agora = Date.now(), ...opcoes } = {}) {
  const pasta = opcoes.pasta ?? PASTA;
  const resultado = { guardadas: 0, erros: [] };
  try {
    const vendas = await prisma.pedidoDeVenda.findMany({
      where: { dataDaVenda: { gte: new Date(Number(agora) - DIAS_DA_PASSADA * 24 * 60 * 60 * 1000) }, nf: { path: ["origem"], equals: "BLING" } },
      orderBy: { dataDaVenda: "desc" },
      select: { numeroDaVenda: true, nf: true },
    });
    let tentadas = 0;
    for (const { numeroDaVenda, nf } of vendas) {
      const chave = chaveValida(nf?.chave);
      if (!chave || nf.manual || !NOTA_AUTORIZADA.has(String(nf.status ?? "").toLowerCase())) continue;
      if (await stat(arquivoDe(chave, pasta)).catch(() => null)) continue;
      if (tentadas >= limite) break;
      tentadas += 1;
      try {
        await xmlDaNotaDoBling(nf, opcoes);
        if (await stat(arquivoDe(chave, pasta)).catch(() => null)) resultado.guardadas += 1;
      } catch (erro) {
        if (resultado.erros.length < 5) resultado.erros.push(`venda ${numeroDaVenda}: ${erro?.message ?? erro}`);
      }
    }
  } catch (erro) {
    resultado.erros.push(String(erro?.message ?? erro));
  }
  return resultado;
}
