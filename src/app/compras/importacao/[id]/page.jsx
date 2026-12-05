import { notFound } from "next/navigation";

import EditorDoEstudo from "@/components/compras/importacao/EditorDoEstudo";
import { exigirAcessoNaPagina } from "@/lib/acessos/servidor";
import { lerEstudo, listarAliquotas, listarModelos } from "@/lib/importacao/banco";

export const dynamic = "force-dynamic";

const rotuloDoNumero = (numero) => `EI-${String(numero).padStart(4, "0")}`;

export async function generateMetadata({ params }) {
  const { id } = await params;
  const lido = await lerEstudo(id).catch(() => null);
  return { title: lido ? `${rotuloDoNumero(lido.estudo.numero)} · ${lido.estudo.titulo} | Sistema Rise` : "Estudo de importação | Sistema Rise" };
}

/** Compras › Estudos de importação › um estudo. Mostra custo da mercadoria: sem `dado.custo`, a tela não abre (404). */
export default async function EstudoDeImportacaoPage({ params }) {
  const acesso = await exigirAcessoNaPagina("tela.compras.importacao", "ver");
  if (!acesso.pode("dado.custo", "ver")) notFound();
  const { id } = await params;
  const lido = await lerEstudo(id);
  if (!lido) notFound();
  const [modelos, aliquotas] = await Promise.all([listarModelos(), listarAliquotas()]);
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
      podeEditar={acesso.pode("tela.compras.importacao", "editar")}
      podeExcluirModelo={acesso.pode("tela.compras.importacao", "excluir")}
    />
  );
}
