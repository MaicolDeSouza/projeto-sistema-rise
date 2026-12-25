import { ArrowDownToLine, ArrowUpFromLine, ChartNoAxesCombined } from "lucide-react";

import CartaoDeAtalho from "@/components/ui/CartaoDeAtalho";
import GradeDeCartoes from "@/components/ui/GradeDeCartoes";
import PageHeader from "@/components/ui/PageHeader";
import { exigirAcessoNaPagina } from "@/lib/acessos/servidor";
import { emDinheiro } from "@/lib/dinheiro";
import { resumoDasContas } from "@/lib/financeiro/banco";
import { CAMINHO_DA_LISTA, GRUPOS_DA_LISTA } from "@/lib/financeiro/lista";

export const metadata = { title: "Financeiro | Sistema Rise" };
// O detalhe do cartao e vivo (o que esta atrasado agora).
export const dynamic = "force-dynamic";

/** So as contas que a loja cobra: as do ML e da Loja Integrada esperam o intermediario. A falha nao derruba a pagina. */
async function detalheDasContas() {
  try {
    const { atrasadas, hoje } = await resumoDasContas({ grupo: GRUPOS_DA_LISTA.prazo.grupos });
    if (atrasadas.n > 0) {
      return (
        <span className="font-medium text-red-700">
          {atrasadas.n} {atrasadas.n === 1 ? "atrasada" : "atrasadas"} · {emDinheiro(atrasadas.valor)}
        </span>
      );
    }
    if (hoje.n > 0) return `${hoje.n} ${hoje.n === 1 ? "vence" : "vencem"} hoje`;
    return "Tudo em dia";
  } catch (erro) {
    console.error("[financeiro] detalhe das contas a receber não lido:", erro?.message ?? erro);
    return undefined;
  }
}

/**
 * O bloco Financeiro: uma grade de cartoes. O operador ve primeiro se ha conta atrasada; a acao principal e abrir Contas a
 * receber, que some para quem nao tem a tela ou o dado financeiro (la seria 404).
 */
export default async function FinanceiroPage() {
  const acesso = await exigirAcessoNaPagina("tela.financeiro", "ver");
  const veReceber = acesso.pode("tela.financeiro.receber", "ver") && acesso.pode("dado.financeiro", "ver");
  const detalhe = veReceber ? await detalheDasContas() : null;

  return (
    <>
      <PageHeader titulo="Financeiro" descricao="O que a loja tem a receber." />

      <GradeDeCartoes pagina="financeiro" className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {veReceber && (
          <CartaoDeAtalho
            href={CAMINHO_DA_LISTA}
            icone={ArrowDownToLine}
            titulo="Contas a receber"
            descricao="Quem deve, quanto e o que já venceu, de todas as vendas."
            detalhe={detalhe}
          />
        )}
        <CartaoDeAtalho href="/financeiro/pagar" emBreve icone={ArrowUpFromLine} titulo="Contas a pagar" descricao="Fornecedores, impostos e despesas, com os vencimentos." />
        <CartaoDeAtalho href="/financeiro/fluxo" emBreve icone={ChartNoAxesCombined} titulo="Fluxo de caixa" descricao="O que entra e o que sai em cada semana." />
      </GradeDeCartoes>
    </>
  );
}
