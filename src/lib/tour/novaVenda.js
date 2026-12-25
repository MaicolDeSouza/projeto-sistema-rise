/**
 * Passo a passo da tela do rascunho de venda (Nova venda, Clonar venda e Editar venda), aberto so pelo botao "?" do
 * cabecalho. Cada passo acende o elemento com `data-tour="<alvo>"`; o que pode nao estar na tela (venda ja confirmada,
 * botao que so aparece no CIF/FOB) usa `pularSemAlvo`. Mudou um botao de lugar ou de nome, mude o texto aqui.
 */
export const PASSOS_DA_NOVA_VENDA = [
  {
    titulo: "Nova venda, passo a passo",
    texto: "Esta tela é o rascunho da venda. Tudo fica só no Rise até você clicar em Confirmar venda. Use Avançar para ver cada parte.",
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
    texto: "Em cada linha ajuste a quantidade, o preço e o desconto em %. Quantidade acima do estoque fica em vermelho. Item sem cadastro entra pelo nome digitado.",
  },
  {
    alvo: "totais",
    titulo: "3. Confira os totais",
    texto: "Aqui ficam o subtotal, o desconto geral e o total da venda. O desconto aceita valor (50) ou percentual (5%).",
  },
  {
    alvo: "pagamento",
    titulo: "4. Pagamento",
    texto: "Escolha a condição e a forma de pagamento. As parcelas aparecem logo abaixo, com vencimento e valor. Em Personalizado você digita cada parcela.",
  },
  {
    alvo: "frete",
    titulo: "5. Frete",
    texto: "Escolha CIF, FOB, Cliente retira ou A combinar, a transportadora e o valor. O frete só soma no total no CIF.",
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
  },
  {
    alvo: "internas",
    titulo: "Observações internas",
    texto: "Anotações só para a equipe. Não vão para a nota fiscal.",
  },
  {
    alvo: "salvo",
    titulo: "Salva sozinha",
    texto: "Você não precisa salvar: o rascunho grava sozinho logo depois que você para de digitar. Aqui aparece Salvo ou Salvando.",
    pularSemAlvo: true,
  },
  {
    alvo: "confirmar",
    titulo: "7. Confirmar venda",
    texto: "Quando estiver tudo certo, clique aqui. O Rise cria o pedido no Bling e a venda aparece na lista de Vendas.",
    pularSemAlvo: true,
  },
  {
    alvo: "excluir",
    titulo: "Desistiu?",
    texto: "Exclui o rascunho. Nada foi para o Bling ainda, então não muda nada lá.",
    pularSemAlvo: true,
  },
  {
    alvo: "ajuda",
    titulo: "Pronto!",
    texto: "Para ver este passo a passo de novo, clique neste botão ?.",
  },
];
