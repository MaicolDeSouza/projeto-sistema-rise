import { notFound } from "next/navigation";

import EditorDoEstudo from "@/components/compras/importacao/EditorDoEstudo";
import { exigirAcessoNaPagina, sessaoDeAcessos } from "@/lib/acessos/servidor";
import { prisma } from "@/lib/db";
import { listarAnexos } from "@/lib/importacao/anexos";
import { infoDosItens, lerEstudo, listarAliquotas, listarModelos } from "@/lib/importacao/banco";

export const dynamic = "force-dynamic";

const rotuloDoNumero = (numero) => `EI-${String(numero).padStart(4, "0")}`;

export async function generateMetadata({ params }) {
  const generico = { title: "Estudo de importação | Sistema Rise" };
  // O titulo e dado do estudo: so com acesso, e so numero e titulo (sem a conta inteira do lerEstudo).
  const acesso = await sessaoDeAcessos().catch(() => null);
  if (!acesso?.pode("tela.compras.importacao", "ver") || !acesso.pode("dado.custo", "ver")) return generico;
  const { id } = await params;
  const linha = await prisma.estudoImportacao.findFirst({ where: { id, excluidoEm: null }, select: { numero: true, titulo: true } }).catch(() => null);
  return linha ? { title: `${rotuloDoNumero(linha.numero)} · ${linha.titulo} | Sistema Rise` } : generico;
}

/** Compras › Estudos de importação › um estudo. Mostra custo da mercadoria: sem `dado.custo`, a tela não abre (404). */
export default async function EstudoDeImportacaoPage({ params }) {
  const acesso = await exigirAcessoNaPagina("tela.compras.importacao", "ver");
  if (!acesso.pode("dado.custo", "ver")) notFound();
  const { id } = await params;
  const lido = await lerEstudo(id);
  if (!lido) notFound();
  const [modelos, aliquotas, info, anexos, pedido] = await Promise.all([
    listarModelos(),
    listarAliquotas(),
    infoDosItens(id),
    listarAnexos(id),
    lido.estudo.pedidoDeCompraOrigemId
      ? prisma.pedidoDeCompra.findUnique({ where: { id: lido.estudo.pedidoDeCompraOrigemId }, select: { id: true, numero: true, status: true } })
      : null,
  ]);
  // A tabela de NCM vai inteira (umas dezenas de linhas): o editor herda as alíquotas dela ao vivo, sem ir ao servidor.
  const tabela = Object.fromEntries(aliquotas.map((a) => [a.ncm, { ii: a.ii, ipi: a.ipi, pis: a.pis, cofins: a.cofins, icms: a.icms }]));

  return (
    <EditorDoEstudo
      key={lido.estudo.id}
      estudo={JSON.parse(JSON.stringify(lido.estudo))}
      itens={JSON.parse(JSON.stringify(lido.itens))}
      cenarios={JSON.parse(JSON.stringify(lido.cenarios))}
      modelos={JSON.parse(JSON.stringify(modelos))}
      tabela={tabela}
      info={JSON.parse(JSON.stringify(info))}
      anexos={JSON.parse(JSON.stringify(anexos))}
      pedidoDeOrigem={pedido ? { id: pedido.id, numero: pedido.numero, rascunho: pedido.status === "RASCUNHO" } : null}
      podeExcluir={acesso.pode("tela.compras.importacao", "excluir")}
      podeEditarPedido={acesso.pode("tela.compras.pedidos", "editar")}
      podeEditar={acesso.pode("tela.compras.importacao", "editar")}
      podeExcluirModelo={acesso.pode("tela.compras.importacao", "excluir")}
    />
  );
}
