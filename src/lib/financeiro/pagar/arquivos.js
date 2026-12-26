import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";

import { prisma } from "@/lib/db";
import { recusa } from "@/lib/financeiro/banco";
import { anexoParaTela } from "@/lib/financeiro/regras";
import { NOME_GERADO_DO_ARQUIVO, prepararArquivo } from "@/lib/propostas/arquivos";

import { comContaAPagarTravada } from "./banco.js";

/**
 * Os anexos de uma conta a pagar: boleto, nota fiscal, comprovante e outros. Gravam na hora e em QUALQUER situacao da conta:
 * o boleto vem antes do pagamento e o comprovante, muitas vezes, depois da baixa.
 * Arquivo em dados/financeiro/pagar/<contaId>/, com nome gerado por nos (o nome real fica no banco e volta no download).
 */

export const RAIZ_A_PAGAR = path.join(process.cwd(), "dados", "financeiro", "pagar");
const TIPOS = ["BOLETO", "NOTA_FISCAL", "COMPROVANTE", "OUTRO"];
const MAXIMO_POR_CONTA = 20;
// `prepararArquivo` tambem aceita planilha e zip; aqui so o que um boleto, uma nota ou um comprovante costuma ser.
const FORMATOS = [".pdf", ".jpg", ".png"];
const ID_DA_CONTA = /^[a-z0-9]{10,40}$/;

export function caminhoDoAnexoAPagar({ contaId, arquivo }) {
  if (!ID_DA_CONTA.test(contaId ?? "") || !NOME_GERADO_DO_ARQUIVO.test(arquivo ?? "")) throw new Error("Caminho de anexo inválido.");
  return path.join(RAIZ_A_PAGAR, contaId, arquivo);
}

export async function anexarNaContaAPagar(contaId, { bytes, nomeOriginal, tipo } = {}, quem) {
  if (!TIPOS.includes(tipo)) return recusa("Escolha o tipo do anexo.");
  if (!bytes?.length) return recusa("Nenhum arquivo enviado.");
  const preparado = await prepararArquivo({ name: nomeOriginal, size: bytes.length, arrayBuffer: async () => bytes }, "anexo");
  // A recusa de tamanho dele serve; a de formato fala em planilha, que aqui nao entra.
  if (bytes.length > 20 * 1024 * 1024) return recusa(preparado.erro);
  if (preparado.erro || !FORMATOS.includes(path.extname(preparado.nome))) return recusa("Envie o anexo em PDF, JPG ou PNG.");

  let gravado = null;
  try {
    // Com a conta travada: dois envios juntos nao passam do limite, e conta que nao existe nao ganha pasta.
    return await comContaAPagarTravada(String(contaId ?? ""), async (tx, conta) => {
      if ((await tx.anexoDeContaAPagar.count({ where: { contaId: conta.id } })) >= MAXIMO_POR_CONTA) return recusa(`Esta conta já tem ${MAXIMO_POR_CONTA} anexos.`);
      const destino = caminhoDoAnexoAPagar({ contaId: conta.id, arquivo: preparado.nome });
      await mkdir(path.dirname(destino), { recursive: true });
      gravado = destino;
      await writeFile(destino, preparado.bytes);
      const anexo = await tx.anexoDeContaAPagar.create({
        data: { contaId: conta.id, tipo, arquivo: preparado.nome, nomeOriginal: preparado.nomeOriginal, enviadoPor: quem },
      });
      return { ok: true, anexo: anexoParaTela(anexo) };
    });
  } catch (erro) {
    // Sem a linha no banco o arquivo ficaria no disco para sempre, sem ninguem saber dele.
    if (gravado) await rm(gravado, { force: true });
    throw erro;
  }
}

export async function excluirAnexoDaContaAPagar(anexoId) {
  const id = String(anexoId ?? "");
  const anexo = id ? await prisma.anexoDeContaAPagar.findUnique({ where: { id } }) : null;
  // A linha primeiro: se o disco falhar sobra um arquivo sem dono, e nunca um anexo na tela que nao baixa.
  const { count } = anexo ? await prisma.anexoDeContaAPagar.deleteMany({ where: { id: anexo.id } }) : { count: 0 };
  if (!count) return recusa("Anexo não encontrado.");
  await rm(caminhoDoAnexoAPagar(anexo), { force: true });
  return { ok: true };
}

/**
 * Os comprovantes e as notas que ja estao no pedido de compra, so para mostrar na conta: o arquivo continua sendo dele, e
 * quem o entrega sao as rotas do Compras, com o acesso de la (`tela.compras.pedidos`).
 */
export async function anexosDoPedidoDeCompra(pedidoDeCompraId) {
  // Sem este retorno, o filtro sem pedido traria os anexos de todos.
  if (!pedidoDeCompraId) return [];
  const consulta = { where: { pedidoId: pedidoDeCompraId }, orderBy: { enviadoEm: "asc" }, select: { id: true, arquivo: true, nomeOriginal: true } };
  const comprovantes = await prisma.comprovanteDePagamentoCompra.findMany(consulta);
  const notas = await prisma.notaFiscalCompra.findMany(consulta);
  const paraTela = (tipo, pasta) => (anexo) => ({
    tipo,
    nomeOriginal: anexo.nomeOriginal ?? anexo.arquivo,
    url: `/api/compras/${pedidoDeCompraId}/${pasta}/${anexo.id}`,
  });
  return [...comprovantes.map(paraTela("COMPROVANTE", "comprovantes")), ...notas.map(paraTela("NOTA_FISCAL", "notas"))];
}
