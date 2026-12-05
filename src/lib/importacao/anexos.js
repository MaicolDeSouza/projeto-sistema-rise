import { randomUUID } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";

import { prisma } from "@/lib/db";

/**
 * Anexos do estudo de importacao (05/12/2026, pedido do dono: "ter a opcao de fazer upload de arquivos, como o estudo da
 * CBW"). No molde dos comprovantes do Compras: direto na pasta dados/importacao/<estudoId>/, nome gerado por nos, o nome
 * real no banco. O formato e conferido pelos BYTES (o tipo que o navegador diz e o nome sao dados de terceiro); o nome so
 * desempata entre os formatos que tem os mesmos bytes (zip: xlsx ou docx; OLE: xls ou doc; texto: csv ou txt).
 */

export const RAIZ_IMPORTACAO = path.join(process.cwd(), "dados", "importacao");
const TAMANHO_MAXIMO = 20 * 1024 * 1024;
const ID = /^[a-z0-9]{10,40}$/;
const NOME_GERADO = /^[0-9a-f]{32}\.(pdf|xlsx|xls|csv|docx|doc|jpg|png|webp|txt)$/;

export const TIPO_DO_ANEXO = {
  ".pdf": "application/pdf",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".xls": "application/vnd.ms-excel",
  ".csv": "text/csv; charset=utf-8",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".doc": "application/msword",
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".txt": "text/plain; charset=utf-8",
};

const extensaoDoNome = (nome) => path.extname(String(nome ?? "")).toLowerCase();

const comeca = (bytes, assinatura) => bytes.length >= assinatura.length && assinatura.every((b, n) => bytes[n] === b);

// Texto: sem byte nulo nos primeiros 8 KB (binario sempre tem).
const pareceTexto = (bytes) => !bytes.subarray(0, 8192).includes(0);

/** A extensao certa pelos bytes (e pelo nome, so para desempatar), ou null quando o formato nao e aceito. */
export function formatoDoAnexo(bytes, nome) {
  const ext = extensaoDoNome(nome);
  if (bytes.subarray(0, 5).toString("latin1") === "%PDF-") return ".pdf";
  if (comeca(bytes, [0xff, 0xd8, 0xff])) return ".jpg";
  if (comeca(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return ".png";
  if (bytes.subarray(0, 4).toString("latin1") === "RIFF" && bytes.subarray(8, 12).toString("latin1") === "WEBP") return ".webp";
  if (comeca(bytes, [0x50, 0x4b, 0x03, 0x04])) return ext === ".docx" ? ".docx" : ext === ".xlsx" ? ".xlsx" : null;
  if (comeca(bytes, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) return ext === ".doc" ? ".doc" : ext === ".xls" ? ".xls" : null;
  if ((ext === ".csv" || ext === ".txt") && pareceTexto(bytes)) return ext;
  return null;
}

export function caminhoDoAnexo(estudoId, nome) {
  if (!ID.test(estudoId ?? "") || !NOME_GERADO.test(nome ?? "")) throw new Error("Caminho de anexo inválido.");
  return path.join(RAIZ_IMPORTACAO, estudoId, nome);
}

const anexoParaTela = (a) => ({ id: a.id, nomeOriginal: a.nomeOriginal, tamanho: a.tamanho, enviadoPor: a.enviadoPor, enviadoEm: a.enviadoEm });

export async function listarAnexos(estudoId) {
  const anexos = await prisma.anexoEstudoImportacao.findMany({ where: { estudoId }, orderBy: { enviadoEm: "asc" } });
  return anexos.map(anexoParaTela);
}

/** Anexa um arquivo ao estudo. Grava o arquivo e depois a linha; se a linha falhar, o arquivo sai. Devolve a lista. */
export async function anexarAoEstudo(estudoId, arquivo, quem = null) {
  const estudo = await prisma.estudoImportacao.findFirst({ where: { id: String(estudoId ?? ""), excluidoEm: null }, select: { id: true } });
  if (!estudo) return { ok: false, erro: "Estudo não encontrado." };
  if (!arquivo || typeof arquivo.arrayBuffer !== "function" || !arquivo.size) return { ok: false, erro: "Nenhum arquivo enviado." };
  if (arquivo.size > TAMANHO_MAXIMO) return { ok: false, erro: `"${arquivo.name}" tem ${(arquivo.size / 1024 / 1024).toFixed(1)} MB; o limite é 20 MB.` };
  const bytes = Buffer.from(await arquivo.arrayBuffer());
  const formato = formatoDoAnexo(bytes, arquivo.name);
  if (!formato) return { ok: false, erro: `"${arquivo.name}" não foi aceito: envie PDF, Excel, CSV, Word, imagem (JPG, PNG, WebP) ou TXT.` };
  const nome = `${randomUUID().replaceAll("-", "")}${formato}`;
  const destino = caminhoDoAnexo(estudo.id, nome);
  await mkdir(path.dirname(destino), { recursive: true });
  await writeFile(destino, bytes);
  try {
    await prisma.anexoEstudoImportacao.create({
      data: { estudoId: estudo.id, arquivo: nome, nomeOriginal: String(arquivo.name ?? "").slice(0, 200) || nome, tamanho: bytes.length, enviadoPor: quem },
    });
  } catch (erro) {
    await rm(destino, { force: true }).catch(() => {});
    throw erro;
  }
  return { ok: true, anexos: await listarAnexos(estudo.id) };
}

/** Exclui um anexo (a linha e o arquivo). Devolve a lista. */
export async function excluirAnexo(estudoId, anexoId) {
  const anexo = await prisma.anexoEstudoImportacao.findFirst({ where: { id: String(anexoId ?? ""), estudoId: String(estudoId ?? "") } });
  if (!anexo) return { ok: false, erro: "Anexo não encontrado." };
  await prisma.anexoEstudoImportacao.delete({ where: { id: anexo.id } });
  await rm(caminhoDoAnexo(anexo.estudoId, anexo.arquivo), { force: true }).catch((erro) => console.error("[importacao] anexo não apagado do disco:", erro.message));
  return { ok: true, anexos: await listarAnexos(anexo.estudoId) };
}
