/**
 * Passo a passo da tela Contas a pagar, aberto so pelo botao "?" do cabecalho (regra em `TourGuiado`). Cada passo acende o
 * elemento com `data-tour="<alvo>"`. O que depende do acesso ou de haver conta na lista usa `pularSemAlvo`. Mudou o botao de
 * lugar ou de nome: mude o texto aqui.
 */
export const PASSOS_DAS_CONTAS_A_PAGAR = [
  {
    titulo: "Contas a pagar",
    texto: "Aqui fica todo o dinheiro que a loja ainda vai pagar. Com a data de início preenchida na engrenagem, o pedido de compra enviado ao fornecedor a partir dela vira conta, uma por parcela. Use Avançar ou a seta do teclado.",
  },
  {
    alvo: "topo",
    pularSemAlvo: true,
    titulo: "Quanto falta pagar",
    texto: "O que está atrasado, o que vence hoje, o que vence nos próximos 7 dias, tudo o que falta e o que já saiu no mês. Clique num número para ver as contas dele.",
  },
  {
    alvo: "atencao",
    pularSemAlvo: true,
    titulo: "Contas que pedem atenção",
    texto: "São as contas em aberto com o \"!\" e as já pagas cujo pedido mudou depois: essa diferença não está em nenhum total. Clique para ver só elas.",
  },
  { alvo: "origens", titulo: "De onde vem a conta", texto: "Fornecedores são os pedidos de compra. Em Outras ficam as contas que você digita, como a luz e o contador. Todas mostra tudo junto." },
  { alvo: "situacao", titulo: "Situação", texto: "Escolha o que a lista mostra. Ela abre em \"Em aberto\"; para ver as que já foram pagas, escolha \"Pagas\"." },
  { alvo: "busca", titulo: "Buscar uma conta", texto: "Digite a quem pagar, o número do pedido (PC-0073) ou o número da conta (CP-0012)." },
  { alvo: "periodo", titulo: "Período", texto: "Mostra só as contas que vencem entre as duas datas." },
  {
    alvo: "conta",
    pularSemAlvo: true,
    titulo: "Abrir a conta",
    texto: "Clique em qualquer lugar da linha para abrir a conta; o número do pedido abre o pedido em outra aba. Na conta ficam o vencimento, os pagamentos já feitos, com o Desfazer, e o boleto, a nota e o comprovante.",
  },
  {
    alvo: "compras-da-fatura",
    pularSemAlvo: true,
    titulo: "Compras da fatura",
    texto: "Tudo o que entrou neste cartão no mês. Tire a compra que não é desta fatura e use o Ajuste para a anuidade, o IOF ou um estorno.",
  },
  {
    alvo: "pagar",
    pularSemAlvo: true,
    titulo: "Pagar",
    texto: "Pagou no banco? Clique aqui e registre o valor, o dia e a conta de onde saiu. O Rise só anota: quem paga é você, no banco. Se pagou uma parte, digite essa parte.",
  },
  {
    alvo: "marcar",
    pularSemAlvo: true,
    titulo: "Marcar várias contas",
    texto: "Marque o quadradinho de cada conta paga no mesmo dia. Este aqui marca todas da página.",
  },
  { alvo: "pagar-marcadas", pularSemAlvo: true, titulo: "Pagar marcadas", texto: "Registra de uma vez o pagamento de todas as contas marcadas, cada uma pelo que falta nela." },
  {
    alvo: "imposto",
    titulo: "Imposto do mês",
    texto: "Soma as notas de venda do mês, desconta as notas de retorno e mostra quanto dá de imposto. Dali você já cria a conta a pagar.",
  },
  {
    alvo: "contas-fixas",
    titulo: "Contas fixas",
    texto: "Para o que se paga todo mês, como aluguel e internet. Cadastre uma vez, e o Rise cria as contas dos próximos meses.",
  },
  {
    alvo: "nova-conta",
    pularSemAlvo: true,
    titulo: "Nova conta",
    texto: "Para o que não veio de um pedido de compra: contador, luz, conserto. Se for em parcelas, o Rise cria uma conta para cada mês.",
  },
  {
    alvo: "ajustes",
    pularSemAlvo: true,
    titulo: "Categorias e ajustes",
    texto: "Aqui ficam as categorias de despesa, os cartões de crédito, como cada site é pago, os bancos e a data a partir da qual os pedidos de compra viram conta sozinhos.",
  },
  { alvo: "ajuda", titulo: "Pronto!", texto: "Para ver este passo a passo de novo, clique neste botão \"?\"." },
];
