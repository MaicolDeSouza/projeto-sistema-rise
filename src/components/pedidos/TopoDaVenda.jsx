import { LugarDasAcoesNoTopo } from "@/components/ui/AcoesNoTopo";
import PageHeader from "@/components/ui/PageHeader";

/**
 * O topo da venda (pronta e nova), PRESO no alto enquanto a pagina rola (pedido do dono em 25/12/2026: "quero que fique
 * fixos essas linhas no rise. Deve sempre ter botao de salvar e cancelar"). Quatro linhas: o titulo com os dados da venda,
 * Salvar e Cancelar, os demais botoes e o Vendedor.
 *
 * So prende no computador (`lg`): no celular os botoes quebram em varias linhas e o topo tomaria a tela inteira. O
 * `data-topo-fixo` e por onde o `CabecalhoFixoDasTabelas` acha a altura dele, para o cabecalho da tabela de itens prender
 * logo abaixo, e nao atras. O fundo precisa ser opaco (o conteudo passa por tras) e as margens negativas desfazem o
 * preenchimento do <main>, para o fundo ir de ponta a ponta.
 */
export default function TopoDaVenda(cabecalho) {
  return (
    <div data-topo-fixo className="z-30 -mx-4 mb-4 border-b border-borda bg-fundo px-4 pb-3 lg:sticky lg:top-0 lg:-mx-8 lg:-mt-8 lg:px-8 lg:pt-4">
      <PageHeader {...cabecalho} margem="mb-3" />
      <LugarDasAcoesNoTopo />
    </div>
  );
}
