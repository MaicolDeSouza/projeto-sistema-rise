import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";

import { prisma } from "@/lib/db";
import { comContaTravada, recusa } from "@/lib/financeiro/banco";
import { anexoParaTela } from "@/lib/financeiro/regras";
import { anexarNaVenda, excluirAnexoDaVenda } from "@/lib/pedidos/anexos";
import { NOME_GERADO_DO_ARQUIVO, prepararArquivo } from "@/lib/propostas/arquivos";

/**
 * Os anexos de uma conta: boleto, comprovante e outros (spec 2026-12-25-contas-a-receber-design.md, secao 7). Gravam na hora e
 * em QUALQUER situacao da conta: o boleto vem antes do pagamento e o comprovante, muitas vezes, depois da baixa.
 * Arquivo em dados/financeiro/<contaId>/, com nome gerado por nos (o nome real fica no banco e volta no download).
 */

export const RAIZ_FINANCEIRO = path.join(process.cwd(), "dados", "financeiro");
const TIPOS = ["BOLETO", "COMPROVANTE", "OUTRO"];
const MAXIMO_POR_CONTA = 20;
// `prepararArquivo` tambem aceita planilha e zip; aqui so o que um boleto ou um comprovante costuma ser.
const FORMATOS = [".pdf", ".jpg", ".png"];
const ID_DA_CONTA = /^[a-z0-9]{10,40}$/;

export function caminhoDoAnexo({ contaId, arquivo }) {
  if (!ID_DA_CONTA.test(contaId ?? "") || !NOME_GERADO_DO_ARQUIVO.test(arquivo ?? "")) throw new Error("Caminho de anexo inválido.");
  return path.join(RAIZ_FINANCEIRO, contaId, arquivo);
}

export async function anexarNaConta(contaId, { bytes, nomeOriginal, tipo } = {}, quem) {
  if (!TIPOS.includes(tipo)) return recusa("Escolha o tipo do anexo.");
  if (!bytes?.length) return recusa("Nenhum arquivo enviado.");
  const preparado = await prepararArquivo({ name: nomeOriginal, size: bytes.length, arrayBuffer: async () => bytes }, "anexo");
  // A recusa de tamanho dele serve; a de formato fala em planilha, que aqui nao entra.
  if (bytes.length > 20 * 1024 * 1024) return recusa(preparado.erro);
  if (preparado.erro || !FORMATOS.includes(path.extname(preparado.nome))) return recusa("Envie o anexo em PDF, JPG ou PNG.");

  // Comprovante de conta que nasceu de uma venda mora NA VENDA, com a parcela (25/12/2026): e o do clipe e o da aba Anexos dela.
  if (tipo === "COMPROVANTE") {
    const conta = await prisma.contaFinanceira.findUnique({ where: { id: String(contaId ?? "") }, select: { pedidoId: true, origem: true, parcela: true } });
    if (conta?.pedidoId && conta.origem === "VENDA") {
      const feito = await anexarNaVenda({ pedido: conta.pedidoId }, [{ name: nomeOriginal, size: bytes.length, arrayBuffer: async () => bytes }], { grupo: "COMPROVANTE", parcela: conta.parcela, quem });
      if (!feito.ok) return recusa(feito.erro);
      const novo = feito.anexos.filter((anexo) => anexo.parcela === conta.parcela).at(-1);
      return { ok: true, anexo: anexoParaTela({ id: novo.id, tipo, nomeOriginal: novo.nomeOriginal, enviadoPor: quem, enviadoEm: novo.criadoEm }) };
    }
  }

  let gravado = null;
  try {
    // Com a conta travada: dois envios juntos nao passam do limite, e conta que nao existe nao ganha pasta.
    return await comContaTravada(contaId, async (tx) => {
      if ((await tx.anexoDeConta.count({ where: { contaId } })) >= MAXIMO_POR_CONTA) return recusa(`Esta conta já tem ${MAXIMO_POR_CONTA} anexos.`);
      const destino = caminhoDoAnexo({ contaId, arquivo: preparado.nome });
      await mkdir(path.dirname(destino), { recursive: true });
      gravado = destino;
      await writeFile(destino, preparado.bytes);
      const anexo = await tx.anexoDeConta.create({
        data: { contaId, tipo, arquivo: preparado.nome, nomeOriginal: preparado.nomeOriginal, enviadoPor: quem },
      });
      return { ok: true, anexo: anexoParaTela(anexo) };
    });
  } catch (erro) {
    // Sem a linha no banco o arquivo ficaria no disco para sempre, sem ninguem saber dele.
    if (gravado) await rm(gravado, { force: true });
    throw erro;
  }
}

export async function excluirAnexo(anexoId) {
  const id = String(anexoId ?? "");
  const anexo = id ? await prisma.anexoDeConta.findUnique({ where: { id } }) : null;
  // A linha primeiro: se o disco falhar sobra um arquivo sem dono, e nunca um anexo na tela que nao baixa.
  const { count } = anexo ? await prisma.anexoDeConta.deleteMany({ where: { id: anexo.id } }) : { count: 0 };
  if (!count) {
    const daVenda = id ? await prisma.anexoDaVenda.findFirst({ where: { id, grupo: "COMPROVANTE", parcela: { not: null } }, select: { pedidoId: true } }) : null;
    const feito = daVenda?.pedidoId ? await excluirAnexoDaVenda({ pedido: daVenda.pedidoId }, id) : null;
    return feito?.ok ? { ok: true } : recusa("Anexo não encontrado.");
  }
  await rm(caminhoDoAnexo(anexo), { force: true });
  return { ok: true };
}
