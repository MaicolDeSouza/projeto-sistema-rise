/**
 * Passo a passo da tela da venda nova (Nova venda e Clonar venda), aberto so pelo botao "?" ao lado do titulo. Cada passo
 * acende o elemento com `data-tour="<alvo>"`; o que pode nao estar na tela (botao que so aparece no CIF/FOB, venda ja
 * confirmada) usa `pularSemAlvo`. Mudou um botao de lugar ou de nome, mude o texto aqui.
 *
 * 25/12/2026: os textos acompanham a venda sem rascunho (pedido do dono em 24/12/2026): nada fica guardado ate o
 * Confirmar venda, e o Cancelar apaga o que foi digitado. Os passos "Salva sozinha" e "Excluir rascunho" sairam.
 */
export const PASSOS_DA_NOVA_VENDA = [
  {
    titulo: "Nova venda, passo a passo",
    texto: "Preencha a venda nesta tela. Nada fica guardado até você clicar em Confirmar venda. Use Avançar para ver cada parte.",
  },
  {
    alvo: "cliente",
    titulo: "1. Escolha o cliente",
    texto: "Digite o nome, o CPF ou o CNPJ. O Rise procura no Rise e no Bling. Cliente do Bling é copiado para o Rise ao ser escolhido.",
  },
  {
    alvo: "cadastrar-cliente",
    titulo: "Cliente novo",
    texto: "Não achou o cliente? Clique aqui para cadastrar na hora. A venda precisa de cliente com CPF ou CNPJ.",
    pularSemAlvo: true,
  },
  {
    alvo: "adicionar-item",
    titulo: "2. Adicione os itens",
    texto: "Cada clique abre uma linha nova. Depois digite o código ou uma palavra do nome do produto.",
    pularSemAlvo: true,
  },
  {
    alvo: "itens",
    titulo: "Quantidade, preço e desconto",
    texto: "Em cada linha ajuste a quantidade, o preço, o desconto (em R$ ou %) e o prazo. Quantidade acima do estoque fica em vermelho. Item sem cadastro entra pelo nome digitado.",
  },
  {
    alvo: "totais",
    titulo: "3. Confira os totais",
    texto: "Aqui ficam o subtotal, o desconto, o frete e o total da venda. O desconto geral pode ser em R$ ou em %.",
  },
  {
    alvo: "pagamento",
    titulo: "4. Pagamento",
    texto: "Escolha a condição e a forma de pagamento. As parcelas aparecem logo abaixo, com vencimento e valor. A data de cada uma pode ser mudada na própria linha; em Personalizado você digita também os valores. Ligue o Pago na parcela que o cliente já pagou e use o clipe para anexar o comprovante.",
  },
  {
    alvo: "frete",
    titulo: "5. Frete",
    texto: "Escolha CIF, FOB, Frete grátis, Cliente retira ou A combinar, a transportadora e o valor. O frete só soma no total no CIF.",
  },
  {
    alvo: "simular-frete",
    titulo: "Simular frete",
    texto: "Abre a cotação com o CEP do cliente, a caixa e o peso dos itens. O serviço que você escolher preenche o frete.",
    pularSemAlvo: true,
  },
  {
    alvo: "nf",
    titulo: "6. Dados para a nota fiscal",
    texto: "Digite a OC do cliente, se houver. O botão ao lado escreve a OC nas observações da nota.",
    pularSemAlvo: true,
  },
  {
    alvo: "internas",
    titulo: "Observações internas",
    texto: "Anotações só para a equipe. Não vão para a nota fiscal. Ao lado ficam os Anexos e a Garantia.",
    pularSemAlvo: true,
  },
  {
    alvo: "confirmar",
    titulo: "7. Confirmar venda",
    texto: "Quando estiver tudo certo, clique aqui. O Rise cria o pedido no Bling na hora, sem perguntar de novo, e volta para a lista de Vendas.",
    pularSemAlvo: true,
  },
  {
    alvo: "cancelar",
    titulo: "Desistiu?",
    texto: "O Cancelar sai da tela e apaga o que foi digitado. Nada foi para o Bling ainda, então não muda nada lá.",
    pularSemAlvo: true,
  },
  {
    alvo: "ajuda",
    titulo: "Pronto!",
    texto: "Para ver este passo a passo de novo, clique neste botão ?.",
  },
];
