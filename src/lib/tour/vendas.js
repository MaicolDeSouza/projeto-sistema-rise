/**
 * Passo a passo da tela Vendas (pedido do dono em 25/12/2026: "mostrar apenas se clicado no botao de ?").
 * Cada passo acende o elemento com `data-tour="<alvo>"`; passo sem alvo (ou cujo alvo nao esta na tela, porque a
 * pessoa nao tem o acesso ou o botao so aparece em certa hora) e mostrado no meio da tela ou pulado (`pularSemAlvo`).
 * Mudou o botao de lugar ou de nome: mude o texto aqui. O texto e de tela, entao vai com acento.
 */
export const PASSOS_DE_VENDAS = [
  {
    titulo: "Bem-vindo à tela Vendas",
    texto: "Aqui ficam todas as vendas do Mercado Livre, da Loja Integrada e do Bling. Vamos ver para que serve cada parte. Use Avançar ou a seta do teclado.",
  },
  { alvo: "busca", titulo: "Buscar uma venda", texto: "Digite o número da venda, o nome ou o CPF/CNPJ do cliente, ou o código de um produto." },
  { alvo: "periodo", titulo: "Período", texto: "Escolha as datas da venda. Hoje e 7 dias são atalhos: clique de novo para voltar a 1 mês." },
  { alvo: "canais", titulo: "Canais", texto: "Clique num logo para ver só as vendas daquele canal. Clique de novo para tirar." },
  { alvo: "aviso", titulo: "Só com aviso", texto: "Mostra só as vendas com o \"!\", que pedem atenção. Passe o mouse no \"!\" para ver o motivo." },
  {
    alvo: "enviar-hoje",
    pularSemAlvo: true,
    titulo: "Enviar hoje",
    texto: "As vendas que precisam sair hoje (as atrasadas também). Elas ficam aqui até a postagem. Número amarelo: ainda há venda sem a folha impressa. Cinza: todas já impressas.",
  },
  {
    alvo: "marcar",
    pularSemAlvo: true,
    titulo: "Marcar vendas",
    texto: "Marque o quadradinho ao lado de cada venda para imprimir a folha de separação. O quadradinho daqui de cima marca todas da página; no Enviar hoje, só as que ainda estão sem folha.",
  },
  {
    alvo: "imprimir",
    pularSemAlvo: true,
    titulo: "Imprimir folha de separação",
    texto: "Com vendas marcadas, este botão abre a folha para imprimir e passa as vendas para Em separação.",
  },
  {
    alvo: "conferir",
    pularSemAlvo: true,
    titulo: "Conferir vendas",
    texto: "Leva a venda por 5 etapas: ler a folha, conferir as peças, embalagem, nota fiscal e etiqueta de envio. A azul é a de agora; a verde já está pronta e abre no clique, para corrigir.",
  },
  {
    alvo: "emitir-nf",
    pularSemAlvo: true,
    titulo: "Emitir NF",
    texto: "Com vendas marcadas, emite a nota fiscal delas, uma por vez. Serve para as vendas do Bling e do Mercado Livre que já passaram pelo Conferir vendas.",
  },
  {
    alvo: "emitir-etiquetas",
    pularSemAlvo: true,
    titulo: "Emitir etiquetas",
    texto: "O número amarelo é quantas etiquetas estão prontas para imprimir. Marque as vendas e clique: as prontas do Mercado Livre saem juntas, as pendentes mostram o motivo, e as do Bling mostram o preço antes de comprar.",
  },
  {
    alvo: "em-separacao",
    pularSemAlvo: true,
    titulo: "Em separação",
    texto: "As vendas já impressas na folha ou conferidas, esperando o envio. Embaixo do número da venda aparece em amarelo o que ainda falta nela. Número vermelho quer dizer prazo vencido.",
  },
  {
    alvo: "tabela",
    pularSemAlvo: true,
    titulo: "A lista de vendas",
    texto: "Cada linha é uma venda, com o status e o prazo de envio. O olho ao lado do Total mostra o lucro. Clique na linha para abrir a venda. Os ícones da coluna Ações abrem o canal, a nota, as contas a receber e o frete daquela venda. No caminhão, a impressora amarela quer dizer etiqueta pronta para imprimir, e o relógio cinza, que o Mercado Livre ainda não liberou. Na nota, a setinha quer dizer que o cliente devolveu: vermelha falta a nota de retorno, verde já foi emitida. Os títulos das colunas ordenam.",
  },
  { alvo: "metricas", titulo: "Métricas de faturamento", texto: "Mostra quanto vendeu e quanto lucrou em cada canal, no mês ou no período que você escolher." },
  { alvo: "reputacao", titulo: "Reputação", texto: "Sua reputação no Mercado Livre e quanto falta para o MercadoLíder." },
  { alvo: "reclamacoes", titulo: "Reclamações", texto: "As reclamações do Mercado Livre, separadas pelo motivo e por quanto afetam a reputação." },
  {
    alvo: "nova-venda",
    pularSemAlvo: true,
    titulo: "Nova venda",
    texto: "Cria uma venda à mão. Nada fica guardado até o Confirmar venda, que cria o pedido no Bling.",
  },
  { alvo: "ajuda", titulo: "Pronto!", texto: "Para ver este passo a passo de novo, clique neste botão \"?\"." },
];
