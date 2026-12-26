import { ArrowDownToLine, ArrowUpFromLine, ChartNoAxesCombined } from "lucide-react";

import { textoDaAtencao } from "@/components/financeiro/pagar/contasDaTela";
import CartaoDeAtalho from "@/components/ui/CartaoDeAtalho";
import GradeDeCartoes from "@/components/ui/GradeDeCartoes";
import PageHeader from "@/components/ui/PageHeader";
import { exigirAcessoNaPagina } from "@/lib/acessos/servidor";
import { emDinheiro } from "@/lib/dinheiro";
import { resumoDasContas } from "@/lib/financeiro/banco";
import { CAMINHO_DA_LISTA, GRUPOS_DA_LISTA } from "@/lib/financeiro/lista";
import { resumoDasContasAPagar } from "@/lib/financeiro/pagar/banco";
import { CAMINHO_DA_LISTA_A_PAGAR } from "@/lib/financeiro/pagar/lista";

export const metadata = { title: "Financeiro | Sistema Rise" };
// O detalhe do cartao e vivo (o que esta atrasado agora).
export const dynamic = "force-dynamic";

// So as contas que a loja cobra: as do ML e da Loja Integrada esperam o intermediario.
const resumoDoReceber = () => resumoDasContas({ grupo: GRUPOS_DA_LISTA.prazo.grupos });

const noVencimento = ({ atrasadas, hoje }) => {
  if (atrasadas.n > 0) {
    return (
      <span className="font-medium text-red-700">
        {atrasadas.n} {atrasadas.n === 1 ? "atrasada" : "atrasadas"} · {emDinheiro(atrasadas.valor)}
      </span>
    );
  }
  return hoje.n > 0 ? `${hoje.n} ${hoje.n === 1 ? "vence" : "vencem"} hoje` : null;
};

/**
 * O que esta atrasado ou vence hoje e, no a pagar, quantas contas pedem atencao: com alguma nao esta "tudo em dia", mesmo sem
 * nada a vencer. A falha nao derruba a pagina.
 */
async function detalheDasContas(lerResumo, quais) {
  try {
    const resumo = await lerResumo();
    const vencimento = noVencimento(resumo);
    const comAviso = resumo.pedemAtencao?.n ?? 0;
    if (comAviso === 0) return vencimento ?? "Tudo em dia";
    return (
      <>
        {vencimento}
        {vencimento && " · "}
        <span className="font-medium text-amber-700">{textoDaAtencao(comAviso)}</span>
      </>
    );
  } catch (erro) {
    console.error("[financeiro] detalhe das contas não lido:", quais, erro?.message ?? erro);
    return undefined;
  }
}

/**
 * O bloco Financeiro: uma grade de cartoes. O operador ve primeiro se ha conta atrasada; a acao principal e abrir a lista.
 * O cartao some para quem nao tem a tela dele ou o dado financeiro (la seria 404).
 */
export default async function FinanceiroPage() {
  const acesso = await exigirAcessoNaPagina("tela.financeiro", "ver");
  const veDado = acesso.pode("dado.financeiro", "ver");
  const veReceber = veDado && acesso.pode("tela.financeiro.receber", "ver");
  const vePagar = veDado && acesso.pode("tela.financeiro.pagar", "ver");
  const [detalheReceber, detalhePagar] = await Promise.all([
    veReceber ? detalheDasContas(resumoDoReceber, "a receber") : null,
    vePagar ? detalheDasContas(resumoDasContasAPagar, "a pagar") : null,
  ]);

  return (
    <>
      <PageHeader titulo="Financeiro" descricao="O que a loja tem a receber e a pagar." />

      <GradeDeCartoes pagina="financeiro" className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {veReceber && (
          <CartaoDeAtalho
            href={CAMINHO_DA_LISTA}
            icone={ArrowDownToLine}
            titulo="Contas a receber"
            descricao="Quem deve, quanto e o que já venceu, de todas as vendas."
            detalhe={detalheReceber}
          />
        )}
        {vePagar && (
          <CartaoDeAtalho
            href={CAMINHO_DA_LISTA_A_PAGAR}
            icone={ArrowUpFromLine}
            titulo="Contas a pagar"
            descricao="Fornecedores, impostos e despesas, com os vencimentos."
            detalhe={detalhePagar}
          />
        )}
        <CartaoDeAtalho href="/financeiro/fluxo" emBreve icone={ChartNoAxesCombined} titulo="Fluxo de caixa" descricao="O que entra e o que sai em cada semana." />
      </GradeDeCartoes>
    </>
  );
}
