/**
 * Passo a passo da tela Contas a receber, aberto so pelo botao "?" do cabecalho (regra em `TourGuiado`). Cada passo acende o
 * elemento com `data-tour="<alvo>"`. O que depende do acesso ou de haver conta na lista usa `pularSemAlvo`. Mudou o botao de
 * lugar ou de nome: mude o texto aqui.
 */
export const PASSOS_DAS_CONTAS = [
  {
    titulo: "Contas a receber",
    texto: "Aqui fica todo o dinheiro que a loja ainda vai receber. Cada venda vira conta sozinha. Na venda a prazo, uma por parcela. Use Avançar ou a seta do teclado.",
  },
  {
    alvo: "topo",
    pularSemAlvo: true,
    titulo: "Quanto falta receber",
    texto: "O que está atrasado, o que vence hoje, o que vence nos próximos 7 dias, tudo o que falta e o que já entrou no mês. Clique num número para ver as contas dele.",
  },
  { alvo: "grupos", titulo: "De onde vem o dinheiro", texto: "A prazo é o que você cobra do cliente. Mercado Livre e Loja Integrada pagam a loja depois. Todas mostra tudo junto." },
  { alvo: "situacao", titulo: "Situação", texto: "Escolha o que a lista mostra. Ela abre em \"Em aberto\"; para ver as que já foram pagas, escolha \"Recebidas\"." },
  { alvo: "busca", titulo: "Buscar uma conta", texto: "Digite o nome do cliente, o número da venda ou o número da conta (CR-0012)." },
  { alvo: "periodo", titulo: "Período", texto: "Mostra só as contas que vencem entre as duas datas." },
  {
    alvo: "conta",
    pularSemAlvo: true,
    titulo: "Abrir a conta",
    texto: "Clique em qualquer lugar da linha para abrir a conta. O número da venda abre a venda em outra aba do navegador. Na conta ficam o vencimento, os pagamentos que já entraram, o boleto, o comprovante e o que foi combinado com o cliente.",
  },
  {
    alvo: "parcelas",
    pularSemAlvo: true,
    titulo: "Venda parcelada",
    texto: "As parcelas da mesma venda ficam juntas numa linha só, que mostra quantas já foram pagas e quanto falta. Clique nesta setinha para ver cada parcela.",
  },
  {
    alvo: "receber",
    pularSemAlvo: true,
    titulo: "Receber",
    texto: "O cliente pagou? Clique aqui e confira o valor, o dia e o banco. Se ele pagou só uma parte, digite essa parte: o resto continua na lista.",
  },
  {
    alvo: "marcar",
    pularSemAlvo: true,
    titulo: "Receber várias de uma vez",
    texto: "Marque o quadradinho de cada conta; o da venda parcelada marca todas as parcelas em aberto dela. Embaixo da lista aparece a soma e o botão Receber marcadas. Este quadradinho marca todas da página.",
  },
  {
    alvo: "nova-conta",
    pularSemAlvo: true,
    titulo: "Nova conta",
    texto: "Para um dinheiro que não veio de uma venda do Rise. Se for em parcelas, o Rise cria uma conta para cada mês.",
  },
  {
    alvo: "ajustes",
    pularSemAlvo: true,
    titulo: "Bancos e ajustes",
    texto: "Aqui ficam os bancos em que o dinheiro entra, a hora do aviso no Telegram e em quantos dias a Loja Integrada paga.",
  },
  { alvo: "ajuda", titulo: "Pronto!", texto: "Para ver este passo a passo de novo, clique neste botão \"?\"." },
];
