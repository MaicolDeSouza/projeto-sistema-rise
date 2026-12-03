import { randomBytes, timingSafeEqual } from "node:crypto";

import { prisma } from "@/lib/db";
import { hashDoSegredo } from "@/lib/mcp/oauth.js";

/**
 * A chave do programa de impressao do PC (`npm run impressao:pc`), no molde da chave da extensao do AliExpress: o programa
 * manda a chave em `Authorization: Bearer` e so le a fila de impressao. O banco guarda so o HASH (sha256), em
 * `ConfigDeEtiquetas.chaveHash`: um dump vazado nao entrega a chave. Gerar de novo troca o hash e a anterior para de valer.
 */

const ID = "etiquetas";
const RECUSA = { ok: false, status: 401, erro: "Chave do programa de impressão ausente ou inválida." };

export async function gerarChaveDaImpressora() {
  const chave = `rise_imp_${randomBytes(24).toString("base64url")}`;
  await prisma.configDeEtiquetas.upsert({
    where: { id: ID },
    create: { id: ID, chaveHash: hashDoSegredo(chave) },
    update: { chaveHash: hashDoSegredo(chave) },
  });
  return { chave };
}

export async function conferirChaveDaImpressora(request) {
  const autorizacao = request.headers.get("authorization") ?? "";
  const chave = /^Bearer\s+(\S+)$/i.exec(autorizacao.trim())?.[1];
  if (!chave) return RECUSA;
  const guardado = (await prisma.configDeEtiquetas.findUnique({ where: { id: ID }, select: { chaveHash: true } }))?.chaveHash;
  if (!guardado) return RECUSA;
  const esperado = Buffer.from(guardado, "hex");
  const recebido = Buffer.from(hashDoSegredo(chave), "hex");
  // Comparacao em tempo constante: os dois hashes tem sempre 32 bytes.
  return esperado.length === recebido.length && timingSafeEqual(esperado, recebido) ? { ok: true } : RECUSA;
}
