/** Passo a passo de Notas fiscais de compra, aberto so pelo "?" (regra em `TourGuiado`). Mudou o botao: mude o texto aqui. */
export const PASSOS_DAS_NOTAS = [
  {
    titulo: "Notas fiscais de compra",
    texto: "Todo dia, às 4h, o Rise busca na SEFAZ as notas emitidas contra o CNPJ da loja. As compras do Mercado Livre são ligadas ao pedido sozinhas; nas outras, você confirma.",
  },
  { alvo: "ler", pularSemAlvo: true, titulo: "Ler agora", texto: "Busca as notas sem esperar as 4h. A SEFAZ pede 1 hora entre uma leitura e outra; antes disso o botão fica apagado." },
  { alvo: "filtros", titulo: "O que mostrar", texto: "A tela abre nas notas que ainda não têm pedido. Em \"Ligadas\" ficam as que já estão anexadas num pedido de compra." },
  { alvo: "busca", titulo: "Buscar uma nota", texto: "Pelo número da nota, nome ou CNPJ de quem emitiu, chave de acesso ou número do pedido (PC-0075)." },
  {
    alvo: "nota",
    pularSemAlvo: true,
    titulo: "Uma nota",
    texto: "Clique na linha para ver os itens; \"PDF\" abre a nota para ver ou imprimir. Com uma sugestão, \"Ligar\" anexa a nota naquele pedido; sem sugestão, você escolhe o pedido. Se ela não for de um pedido, clique em \"Não é de pedido\". Tudo tem Desfazer.",
  },
];
