import { BadgePercent, Handshake, MessagesSquare, Palmtree, ShoppingBag, ShoppingBasket } from "lucide-react";

/**
 * Fonte unica dos canais de venda. A pagina `/canais-de-venda` desenha um cartao por item,
 * no desenho de Ferramentas (`src/lib/ferramentas/catalogo.js`); para abrir um canal novo,
 * tire `emBreve` da entrada e crie a rota em `src/app/canais-de-venda/<canal>`. A barra
 * lateral NAO lista os canais (o bloco e so icone e texto): quem lista e a pagina.
 *
 * `emBreve` e o canal que o dono ja decidiu atender mas ainda nao tem tela: o cartao
 * aparece sem link e com o selo "em breve", para o operador ver o que vem por ai.
 *
 * @typedef {Object} CanalDeVenda
 * @property {string} href
 * @property {string} rotulo
 * @property {React.ComponentType} icone
 * @property {string} resumo   Uma frase: o que se faz no canal.
 * @property {string} [detalhe] Linha pequena no pe do cartao.
 * @property {boolean} [emBreve] Sem tela ainda: cartao sem link.
 * @property {string} [recurso] O recurso de Acessos que abre o canal (o cartao some sem `ver` nele).
 */

/** @type {CanalDeVenda[]} */
export const CANAIS_DE_VENDA = [
  {
    href: "/canais-de-venda/mercado-livre",
    recurso: "tela.canaisDeVenda.mercadoLivre",
    rotulo: "Mercado Livre",
    icone: Handshake,
    resumo: "Crie anúncios simples e kits a partir dos produtos Conferidos, com título, descrição, preço e ficha técnica.",
    detalhe: "Rascunhos · a publicação vem numa próxima etapa",
  },
  {
    href: "/canais-de-venda/loja-integrada",
    recurso: "tela.canaisDeVenda.lojaIntegrada",
    rotulo: "Loja Integrada",
    icone: ShoppingBag,
    resumo: "Anúncios da loja própria: conteúdo, SEO e dados fiscais pelo Rise; estoque e preço pelo Bling.",
    detalhe: "Sincronização sob trava · fotos e documentos na VPS",
  },
  {
    href: "/canais-de-venda/promocoes",
    recurso: "tela.canaisDeVenda.promocoes",
    rotulo: "Central de promoções",
    icone: BadgePercent,
    resumo: "Produtos parados há mais de 90 dias e promoções da Loja e balcão e do Mercado Livre.",
  },
  {
    // Ferias da loja (spec 2026-12-06): um cartao so, com o que cada canal faz enquanto ninguem posta.
    href: "/canais-de-venda/ferias",
    recurso: "tela.canaisDeVenda.ferias",
    rotulo: "Férias",
    icone: Palmtree,
    resumo: "Dias sem postagem: prazo ajustado todo dia no Mercado Livre e compras bloqueadas na Loja Integrada.",
  },
  {
    // Pos-venda (spec 2026-12-04): perguntas, mensagens e reclamacoes. Saiu do menu lateral e mora aqui.
    href: "/atendimento",
    recurso: "tela.atendimento",
    rotulo: "Pós-venda",
    icone: MessagesSquare,
    resumo: "Perguntas, mensagens e reclamações do Mercado Livre e da Loja 4hobby.",
  },
  {
    href: "/canais-de-venda/shopee",
    rotulo: "Shopee",
    icone: ShoppingBasket,
    resumo: "Anúncios na Shopee.",
    emBreve: true,
  },
];

/**
 * A linha pequena do cartao Pos-venda: so as contagens maiores que 0 ("2 perguntas · 1 mensagem · 1 reclamação abertas");
 * nenhuma, sem detalhe (undefined, e o cartao fica sem a linha).
 */
export function detalheDoPosVenda({ perguntas = 0, mensagens = 0, reclamacoes = 0 }) {
  const partes = [
    [perguntas, "pergunta", "perguntas"],
    [mensagens, "mensagem", "mensagens"],
    [reclamacoes, "reclamação", "reclamações"],
  ]
    .filter(([quantas]) => quantas > 0)
    .map(([quantas, uma, varias]) => `${quantas} ${quantas === 1 ? uma : varias}`);
  if (partes.length === 0) return undefined;
  const so1 = partes.length === 1 && partes[0].startsWith("1 ");
  return `${partes.join(" · ")} ${so1 ? "aberta" : "abertas"}`;
}

/** Os cartoes que a pessoa ve: o que nao tem `recurso` (o "em breve") fica; o resto pede `ver` no recurso. */
export function canaisVisiveis(pode) {
  return CANAIS_DE_VENDA.filter((canal) => !canal.recurso || pode(canal.recurso, "ver"));
}
