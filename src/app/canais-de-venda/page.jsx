import CartaoDeAtalho from "@/components/ui/CartaoDeAtalho";
import GradeDeCartoes from "@/components/ui/GradeDeCartoes";
import PageHeader from "@/components/ui/PageHeader";
import { exigirAcessoNaPagina } from "@/lib/acessos/servidor";
import { contarAbertas } from "@/lib/atendimentoML/banco";
import { contagemReclamacoesLoja } from "@/lib/posVenda/reclamacoesLoja";
import { canaisVisiveis, detalheDoPosVenda } from "@/lib/canaisDeVenda/catalogo";

export const metadata = { title: "Canais de Venda | Sistema Rise" };

/**
 * Pagina do bloco Canais de Venda: uma grade de cartoes, um por canal, no desenho de
 * Ferramentas e de Cadastros. A barra lateral so tem o icone e o texto; a lista dos canais
 * mora aqui. Canal sem tela ainda (`emBreve`) aparece, mas nao e clicavel.
 */
export default async function CanaisDeVendaPage() {
  // Acessos: o bloco em ver, e so os cartoes dos canais que a pessoa ve (o "em breve" nao tem tela e fica).
  const { pode } = await exigirAcessoNaPagina("tela.canaisDeVenda", "ver");
  const canais = canaisVisiveis(pode);
  // Pos-venda: o que espera resposta; as reclamacoes somam as do ML e as abertas da Loja 4hobby. Falha do banco nao derruba a grade.
  const contar = (tipo) => contarAbertas(tipo).catch(() => 0);
  const daLoja = () => contagemReclamacoesLoja().then((c) => c.ABERTA).catch(() => 0);
  const [perguntas, mensagens, reclamacoesML, reclamacoesLoja] = canais.some((canal) => canal.recurso === "tela.atendimento")
    ? await Promise.all([contar("PERGUNTA"), contar("POS_VENDA"), contar("RECLAMACAO"), daLoja()])
    : [0, 0, 0, 0];
  const reclamacoes = reclamacoesML + reclamacoesLoja;
  const detalheDe = (canal) => (canal.recurso === "tela.atendimento" ? detalheDoPosVenda({ perguntas, mensagens, reclamacoes }) : canal.detalhe);

  return (
    <>
      <PageHeader titulo="Canais de Venda" descricao="Crie e gerencie anúncios por canal. Escolha um para abrir." />

      <GradeDeCartoes pagina="canais-de-venda" className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {canais.map((canal) => (
          <CartaoDeAtalho
            key={canal.href}
            href={canal.href}
            icone={canal.icone}
            titulo={canal.rotulo}
            descricao={canal.resumo}
            detalhe={detalheDe(canal)}
            emBreve={canal.emBreve}
          />
        ))}
      </GradeDeCartoes>
    </>
  );
}
