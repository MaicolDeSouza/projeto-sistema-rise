import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";

import { prisma } from "@/lib/db";
import { prepararArquivo } from "@/lib/propostas/arquivos";

/**
 * Foto do item SEM cadastro do rascunho de venda (pedido do dono em 23/12/2026: "quando for um item nao cadastrado deve
 * ser possivel adicionar foto"), no molde da foto do item avulso da proposta: a imagem vai na hora para
 * dados/rascunhos-de-venda/<id>/fotos/, padronizada em JPG de ate 600 px, e o item guarda so o NOME gerado
 * (`fotoDoItem`) no proximo Salvar. Fica so no Rise: o pedido do Bling nao leva foto. A pasta sai com o rascunho.
 */

const RAIZ = path.join(process.cwd(), "dados", "rascunhos-de-venda");
const ID = /^[a-z0-9]{10,40}$/;
export const NOME_DA_FOTO = /^[0-9a-f]{32}\.jpg$/;
const IMAGENS = [".jpg", ".png", ".webp"];

function caminho(rascunhoId, nome) {
  if (!ID.test(rascunhoId ?? "") || !NOME_DA_FOTO.test(nome ?? "")) throw new Error("Caminho de foto inválido.");
  return path.join(RAIZ, rascunhoId, "fotos", nome);
}

/** Endereco da foto para a tela (a rota confere o acesso). */
export const urlDaFoto = (numero, nome) => `/api/pedidos/rascunhos/${numero}/fotos/${nome}`;

export async function gravarFotoDoItem(numeroDoRascunho, arquivo) {
  const rascunho = await prisma.rascunhoDeVenda.findUnique({ where: { numero: Number(numeroDoRascunho) || 0 }, select: { id: true, numero: true } });
  if (!rascunho) return { ok: false, erro: "Rascunho não encontrado." };
  if (!arquivo || typeof arquivo.arrayBuffer !== "function" || !arquivo.size) return { ok: false, erro: "Nenhuma imagem enviada." };
  const preparado = await prepararArquivo(arquivo, "foto");
  if (preparado.erro) return { ok: false, erro: preparado.erro };
  if (!IMAGENS.includes(path.extname(preparado.nome))) return { ok: false, erro: `${preparado.nomeOriginal}: envie uma imagem (JPG, PNG ou WebP).` };
  const { default: sharp } = await import("sharp");
  let bytes;
  try {
    bytes = await sharp(preparado.bytes).rotate().resize(600, 600, { fit: "inside", withoutEnlargement: true }).flatten({ background: "#ffffff" }).jpeg({ quality: 85 }).toBuffer();
  } catch {
    return { ok: false, erro: `${preparado.nomeOriginal}: não foi possível ler a imagem.` };
  }
  const nome = `${preparado.nome.slice(0, 32)}.jpg`;
  const destino = caminho(rascunho.id, nome);
  await mkdir(path.dirname(destino), { recursive: true });
  await writeFile(destino, bytes);
  return { ok: true, fotoDoItem: nome, foto: urlDaFoto(rascunho.numero, nome) };
}

/** Os bytes da foto. Nulo quando o nome nao vale ou o arquivo nao existe. */
export async function lerFotoDoItem(rascunhoId, nome) {
  try {
    return await readFile(caminho(rascunhoId, nome));
  } catch {
    return null;
  }
}

/** Os nomes de foto que existem na pasta do rascunho: o Salvar so guarda no item um nome que esta la. */
export async function fotosDoRascunho(rascunhoId) {
  if (!ID.test(rascunhoId ?? "")) return new Set();
  const nomes = await readdir(path.join(RAIZ, rascunhoId, "fotos")).catch(() => []);
  return new Set(nomes.filter((nome) => NOME_DA_FOTO.test(nome)));
}

export async function apagarFotosDoRascunho(rascunhoId) {
  if (ID.test(rascunhoId ?? "")) await rm(path.join(RAIZ, rascunhoId), { recursive: true, force: true }).catch(() => {});
}
