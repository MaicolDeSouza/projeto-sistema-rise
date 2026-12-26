/**
 * O catalogo de recursos do Rise: tudo o que se pode VER ou MEXER e que uma funcao libera (spec
 * docs/superpowers/specs/2026-10-12-acessos-design.md, §3). Fonte unica, como `blocos.js`: a matriz de permissoes, a
 * resolucao dos niveis, as paginas e as acoes leem daqui. SEM imports: o navegador, o servidor e o teste o usam.
 *
 * Cada recurso: `{ id, rotulo, tipo, grupo, pai?, delegavel, dica? }`.
 * - `tipo` decide os niveis validos (`NIVEIS_POR_TIPO`).
 * - `grupo` e o `href` do bloco do menu (`blocos.js`) onde o recurso aparece na matriz, ou "dados" para os dados
 *   sensiveis, que atravessam varios blocos ("custo" aparece em sete lugares: nao e um campo de uma aba).
 * - `pai` e o recurso de que este depende: tela `nenhum` derruba as sub-telas, os cartoes e as acoes dela.
 *   O pai vem SEMPRE antes do filho na lista (a resolucao percorre em ordem).
 * - Todo bloco tem uma TELA DE ENTRADA (`tipo: "tela"`, sem `pai`, `grupo` = o href): e ela que decide se o bloco
 *   aparece no menu.
 * - `delegavel: false` = so Administrador, conferido em codigo; nunca aparece na matriz.
 *
 * Mudar um `id` depois de gravado apaga a permissao em silencio (a resolucao ignora o que nao esta aqui): renomear
 * pede uma migracao dos dados `PermissaoDaFuncao`/`ExcecaoDoUsuario`.
 */

/** Os niveis validos de cada tipo, do menor para o maior. Cada nivel inclui os anteriores. */
export const NIVEIS_POR_TIPO = {
  tela: ["nenhum", "ver", "editar", "excluir"],
  dado: ["nenhum", "ver", "editar"],
  capacidade: ["nenhum", "ver", "editar"],
  cartao: ["nenhum", "ver"],
  acao: ["nenhum", "executar"],
};

const ORDEM = { nenhum: 0, ver: 1, executar: 1, editar: 2, excluir: 3 };

/** 0 nenhum, 1 ver ou executar, 2 editar, 3 excluir; -1 para o que nao e nivel (fica abaixo de tudo: falha fechada). */
export function ordemDoNivel(nivel) {
  return Object.hasOwn(ORDEM, nivel) ? ORDEM[nivel] : -1;
}

const tela = (id, rotulo, grupo, extra = {}) => ({ id, rotulo, tipo: "tela", grupo, delegavel: true, ...extra });
const sub = (id, rotulo, pai, extra = {}) => ({ id, rotulo, tipo: "tela", pai, delegavel: true, ...extra });
const cartao = (id, rotulo, pai) => ({ id, rotulo, tipo: "cartao", pai, delegavel: true });
const acao = (id, rotulo, pai, dica) => ({ id, rotulo, tipo: "acao", pai, delegavel: true, ...(dica ? { dica } : {}) });
const capacidade = (id, rotulo, pai, dica) => ({ id, rotulo, tipo: "capacidade", pai, delegavel: true, ...(dica ? { dica } : {}) });
/** Uma capacidade que so o Administrador tem (conferido em codigo): nunca aparece na matriz nem vale numa funcao ou excecao. */
const naoDelegavel = (id, rotulo, pai, dica) => ({ id, rotulo, tipo: "capacidade", pai, delegavel: false, ...(dica ? { dica } : {}) });
const dado = (id, rotulo, dica) => ({ id, rotulo, tipo: "dado", grupo: "dados", delegavel: true, dica });

/** O catalogo, na ordem do menu. Quem nao tem `grupo` herda o do pai (preenchido abaixo). */
const LISTA = [
  tela("tela.painel", "Painel", "/"),
  cartao("cartao.painel.produtos", "Painel › Produtos cadastrados", "tela.painel"),
  cartao("cartao.painel.anunciosPublicados", "Painel › Anúncios publicados", "tela.painel"),
  cartao("cartao.painel.anunciosComErro", "Painel › Anúncios com erro", "tela.painel"),
  cartao("cartao.painel.blocos", "Painel › Blocos do sistema", "tela.painel"),

  tela("tela.indicadores", "Indicadores", "/indicadores"),
  sub("tela.indicadores.estoque", "Indicadores › Estoque", "tela.indicadores"),

  tela("tela.cadastros", "Cadastros", "/cadastros"),
  sub("tela.cadastros.clientes", "Cadastros › Clientes", "tela.cadastros"),
  acao("acao.clientes.bloquear", "Bloquear e desbloquear cliente", "tela.cadastros.clientes", "Bloquear comprador do Mercado Livre (lista de bloqueio do vendedor) e desfazer."),
  sub("tela.cadastros.fornecedores", "Cadastros › Fornecedores", "tela.cadastros"),
  sub("tela.cadastros.concorrentes", "Cadastros › Concorrentes", "tela.cadastros"),
  sub("tela.cadastros.transportadoras", "Cadastros › Transportadoras", "tela.cadastros"),
  sub("tela.cadastros.marcas", "Cadastros › Marcas", "tela.cadastros"),
  sub("tela.cadastros.condicoes", "Cadastros › Condições de pagamento", "tela.cadastros"),
  // Modulo de frete (spec 2026-11-18): as caixas em que a loja despacha, para a cotacao sugerir a caixa.
  sub("tela.cadastros.caixasDeEnvio", "Cadastros › Embalagens de envio", "tela.cadastros"),

  tela("tela.anuncios", "Anúncios", "/anuncios"),

  tela("tela.canaisDeVenda", "Canais de Venda", "/canais-de-venda"),
  sub("tela.canaisDeVenda.mercadoLivre", "Canais de Venda › Mercado Livre", "tela.canaisDeVenda"),
  sub("tela.canaisDeVenda.mercadoLivre.frases", "Canais de Venda › Mercado Livre › Frases fixas", "tela.canaisDeVenda.mercadoLivre"),
  acao("acao.mercadoLivre.publicar", "Publicar no Mercado Livre", "tela.canaisDeVenda.mercadoLivre"),
  sub("tela.canaisDeVenda.promocoes", "Canais de Venda › Central de promoções", "tela.canaisDeVenda"),
  sub("tela.canaisDeVenda.ferias", "Canais de Venda › Férias", "tela.canaisDeVenda"),
  sub("tela.canaisDeVenda.lojaIntegrada", "Canais de Venda › Loja Integrada", "tela.canaisDeVenda"),
  acao("acao.lojaIntegrada.sincronizar", "Cadastrar e sincronizar na Loja Integrada", "tela.canaisDeVenda.lojaIntegrada"),
  acao("acao.canaisDeVenda.proporAnuncio", "Propor anúncio (proposta automática)", "tela.canaisDeVenda", "Montar a proposta de anúncio da Loja Integrada e do Mercado Livre pelo Claude ou ChatGPT (MCP); nunca envia ao canal."),

  tela("tela.produtos", "Produtos", "/produtos"),
  sub("tela.produtos.cadastro", "Produtos › cadastro", "tela.produtos"),
  sub("tela.produtos.canais", "Produtos › anúncios do produto", "tela.produtos"),
  acao("acao.produtos.sincronizarBling", "Sincronizar com o Bling", "tela.produtos", "Envio de campos, fornecedores e ajustes de estoque, e o botão Sincronizar estoque."),
  acao("acao.produtos.marcarConferido", "Marcar Conferido", "tela.produtos"),
  acao("acao.produtos.gerarTextoComIA", "Gerar título e descrição com IA", "tela.produtos.cadastro", "Chamada paga à Anthropic."),
  acao("acao.produtos.proporCadastro", "Propor cadastro (proposta automática)", "tela.produtos.cadastro", "Montar a proposta de cadastro pelo Claude ou ChatGPT (MCP); nunca altera o produto."),
  acao("acao.fotos.nanoBanana", "Gerar foto com Nano Banana", "tela.produtos.cadastro", "Chamada paga ao Google."),
  acao("acao.fotos.photoroom", "Melhorar foto com Photoroom", "tela.produtos.cadastro", "Chamada paga ao Photoroom."),

  // Compras (spec 2026-10-26-modulo-compras-design.md): logo depois de Produtos, como no menu.
  tela("tela.compras", "Compras", "/compras"),
  sub("tela.compras.estoqueMinimo", "Compras › Abaixo do estoque mínimo", "tela.compras"),
  sub("tela.compras.pedidos", "Compras › Pedidos de compra", "tela.compras"),
  acao("acao.compras.lancarEstoque", "Lançar estoque do pedido no Bling", "tela.compras.pedidos", "Grava a entrada no Rise e manda ao Bling; o Desfazer manda a saída."),
  sub("tela.compras.estudos", "Compras › Estudos de viabilidade", "tela.compras"),
  sub("tela.compras.importacao", "Compras › Estudos de importação", "tela.compras"),
  acao("acao.compras.casarAliExpress", "Casar item do AliExpress com produto", "tela.compras.pedidos", "Cria o item do pedido, grava o vínculo anúncio+opção do fornecedor Ali e manda a entrada no depósito Virtual do Bling."),

  tela("tela.scraper", "Scraper", "/mercados"),
  sub("tela.scraper.fontes", "Scraper › Fontes", "tela.scraper"),
  acao("acao.scraper.varrer", "Varrer fontes", "tela.scraper.fontes"),

  tela("tela.riseAi", "Rise AI", "/rise-ai"),
  // O id e o do antigo chat (saiu da tela em 20/10/2026): mudar o id apagaria a permissao em silencio.
  capacidade("riseAi.chat", "Rise AI › Acesso pelo Claude e ChatGPT", "tela.riseAi", "Ver = ver as próprias conexões; editar = conectar e consultar pelo Claude ou ChatGPT."),
  capacidade("riseAi.revisao", "Rise AI › Revisão do dia", "tela.riseAi", "Lê as conversas de todos e aprova as sugestões."),
  capacidade("riseAi.conhecimento", "Rise AI › Conhecimento", "tela.riseAi", "Ensina a IA: notas e correções."),
  capacidade("riseAi.consumo", "Rise AI › Consumo", "tela.riseAi"),
  capacidade("riseAi.configuracoes", "Rise AI › Configurações", "tela.riseAi", "Modelos, chaves e limites."),
  capacidade("riseAi.configuracoes.modelos", "Rise AI › Configurações › Modelos", "riseAi.configuracoes", "Modelo padrão e reserva, chaves, tempos e limites."),
  capacidade("riseAi.configuracoes.orcamentos", "Rise AI › Configurações › Orçamentos", "riseAi.configuracoes", "Quanto a IA pode gastar por mês com os clientes."),
  // A aba Canais da internet saiu com o chat (20/10/2026) e voltou em 22/10/2026 só com o Telegram (Entrega C1), não
  // delegável: o bot manda avisos com dado da loja a quem estiver vinculado, e isso é só do Administrador.
  naoDelegavel("riseAi.configuracoes.canais", "Rise AI › Configurações › Canais (Telegram e chat da loja)", "riseAi.configuracoes", "O bot do Telegram (vínculo das pessoas e avisos) e o chat da loja (ligar, textos, limites e chaves). Só do Administrador."),
  capacidade("riseAi.configuracoes.atendimento", "Rise AI › Configurações › Atendimento", "riseAi.configuracoes", "O prompt das respostas ao cliente."),
  naoDelegavel("riseAi.configuracoes.promptCliente", "Rise AI › Configurações › Atendimento › Prompt das respostas ao cliente", "riseAi.configuracoes.atendimento"),

  tela("tela.pedidos", "Vendas", "/pedidos"),
  // Pedidos de venda (spec 2026-11-04): o que o operador faz num pedido lido do ML, da LI ou do Bling.
  acao("acao.pedidos.marcarSeparacao", "Marcar pedido em separação", "tela.pedidos"),
  // Conferencia de vendas (05/12/2026): separada do "Marcar em separacao" para liberar uma sem a outra.
  acao("acao.pedidos.conferir", "Conferir vendas (bipar a folha e as peças)", "tela.pedidos"),
  acao("acao.pedidos.editarCustoDoFrete", "Digitar o custo real do frete (Bling)", "tela.pedidos"),
  acao("acao.pedidos.vincularCliente", "Vincular cliente ao pedido", "tela.pedidos"),
  acao("acao.pedidos.editar", "Editar venda e rascunhos de venda (Nova venda, Clonar, Confirmar)", "tela.pedidos", "Confirmar cria o pedido no Bling; depende também da trava BLING_ESCRITA."),
  // "Aceitar divergência" do lucro com o código do Conferido (09/11/2026).
  acao("acao.pedidos.aceitarDivergencia", "Aceitar a divergência do lucro de um pedido", "tela.pedidos"),
  acao("acao.pedidos.emitirNF", "Emitir NF pela conferência e pelo pedido", "tela.pedidos", "Desligada pela trava NFE_EMISSAO e, por canal, pela NFE_EMISSAO_CANAIS (lista vazia nega todos)."),
  acao("acao.pedidos.baixarNF", "Baixar NF e XML do pedido", "tela.pedidos"),
  acao("acao.pedidos.marcarNotaDeDevolucao", "Registrar a nota de retorno (devolução) de uma venda", "tela.pedidos"),
  // Cartao MercadoLider das Metricas de faturamento (03/12/2026): a meta e digitada porque o ML nao a publica na API.
  acao("acao.pedidos.metaMercadoLider", "Editar a meta do MercadoLíder nas métricas", "tela.pedidos"),
  // Atendimento do ML (spec 2026-11-24): o dono pediu "apenas eu" e, pelo MCP, "apenas Maicol e futuramente a Andrea".
  // Sao delegaveis para ele liberar a Andrea com um clique, mas NAO entram na funcao Atendimento (semeadura.js).
  // Pos-venda mora em Canais de Venda (cartao), nao e mais um bloco do menu: por isso e sub-tela dele e herda o grupo.
  sub("tela.atendimento", "Canais de Venda › Pós-venda", "tela.canaisDeVenda"),
  acao("acao.atendimentoML.responder", "Responder perguntas do Mercado Livre (tela e Telegram)", "tela.atendimento", "Publica a resposta no Mercado Livre. Não dá para editar depois de enviada."),
  acao("acao.atendimentoML.mcp", "Atendimento do Mercado Livre pelo Claude ou ChatGPT (MCP)", "tela.atendimento", "Ler as perguntas e responder pelo assistente, com confirmação em dois passos."),
  // Pos-venda, Loja 4hobby (04/12/2026, spec 5.4): abrir, anotar, encerrar e reabrir a reclamacao de uma venda do Bling ou da LI.
  acao("acao.posVenda.reclamacaoLoja", "Abrir e acompanhar reclamações da Loja 4hobby", "tela.atendimento", "Abrir a reclamação no pedido, anotar o que o cliente disse e o que respondemos, encerrar e reabrir."),
  // Modulo de frete (18/11/2026): cotar no pedido grava o rascunho do envio (sem gastar saldo; comprar e a fase 2).
  acao("acao.envios.cotarNoPedido", "Cotar frete e escolher o serviço no pedido", "tela.pedidos"),
  // Modulo de frete, fase 2 (19/11/2026): a lista de Envios, comprar e cancelar etiqueta (gasta saldo; o dono pediu "so
  // ele e a Andrea") e avisar o cliente.
  tela("tela.envios", "Envios", "/envios"),
  acao("acao.envios.comprarEtiqueta", "Comprar e cancelar etiqueta de frete", "tela.envios", "Gasta o saldo da carteira do Melhor Envio."),
  acao("acao.envios.avisarCliente", "Reenviar o e-mail e marcar o WhatsApp do envio", "tela.envios"),
  // Propostas para cliente (spec 2026-11-12): ver = a lista e o PDF; editar = criar e mudar; excluir = o rascunho.
  tela("tela.propostas", "Propostas", "/propostas"),
  acao("acao.propostas.pedidoDeVenda", "Gerar pedido de venda no Bling pela proposta", "tela.propostas", "Cria o pedido de venda no Bling a partir da proposta aprovada."),
  tela("tela.estoque", "Estoque", "/estoque"),
  // Ordem de producao (spec 2026-10-26-producao-pecas-proprias-design.md): a lista e a ordem; editar = criar ordem.
  sub("tela.estoque.producao", "Estoque › Ordens de produção", "tela.estoque"),
  acao("acao.producao.movimentar", "Dar baixa, concluir ou cancelar ordem de produção", "tela.estoque.producao", "Grava os movimentos no Rise e manda ao Bling."),
  // Mapa do estoque (spec 2026-11-12): ver = o desenho; editar = colunas, modelos de caixinha e a caixinha do produto.
  sub("tela.estoque.mapa", "Estoque › Mapa do estoque", "tela.estoque"),
  // Etiquetas de estoque (spec 2026-12-02): ver = lotes e saquinhos; editar = criar lote e imprimir.
  sub("tela.estoque.etiquetas", "Estoque › Etiquetas", "tela.estoque"),
  // Insumos (spec 2026-12-03): ver = a lista; editar = ajustar o estoque do insumo e registrar a troca do ribbon.
  sub("tela.estoque.insumos", "Estoque › Insumos", "tela.estoque"),
  tela("tela.financeiro", "Financeiro", "/financeiro"),
  // Contas a receber (spec 2026-12-25): ver = a lista e os anexos; editar = criar, mudar, anexar e anotar cobranca;
  // excluir = cancelar conta. Tudo tambem exige `dado.financeiro`, conferido em codigo.
  sub("tela.financeiro.receber", "Financeiro › Contas a receber", "tela.financeiro"),
  acao("acao.financeiro.baixar", "Receber e desfazer recebimento de contas", "tela.financeiro.receber"),
  // Contas a pagar (spec 2026-12-25), nos mesmos niveis do receber: ver, editar (criar, mudar, anexar, configurar) e
  // excluir = cancelar conta. Tudo tambem exige `dado.financeiro`.
  sub("tela.financeiro.pagar", "Financeiro › Contas a pagar", "tela.financeiro"),
  acao("acao.financeiro.pagar", "Registrar e desfazer pagamento de contas", "tela.financeiro.pagar"),
  tela("tela.relatorios", "Relatórios", "/relatorios"),

  tela("tela.ferramentas", "Ferramentas", "/ferramentas"),
  sub("tela.ferramentas.imagemParaSvg", "Ferramentas › Imagem para SVG", "tela.ferramentas"),
  sub("tela.ferramentas.cotacaoDolar", "Ferramentas › Cotação do dólar", "tela.ferramentas"),
  // Cotar frete sem pedido nem proposta (modulo de frete): nao grava nada nem gasta saldo.
  sub("tela.ferramentas.frete", "Ferramentas › Cotar frete", "tela.ferramentas"),
  // Licencas Softwares (spec 2026-11-05): com so `ver` tudo e visivel e nada e editavel; o arquivo da licenca (Mach3)
  // e o produto em si, por isso baixar e uma acao a parte.
  sub("tela.ferramentas.licencas", "Ferramentas › Licenças Softwares", "tela.ferramentas"),
  acao("acao.ferramentas.licencas.arquivo", "Baixar o arquivo da licença", "tela.ferramentas.licencas", "Entrega o zip com o arquivo de licença (Mach3) e o PDF de instruções."),

  tela("tela.configuracoes", "Configurações", "/configuracoes"),
  sub("tela.configuracoes.usuarios", "Configurações › Usuários e funções", "tela.configuracoes", { delegavel: false }),
  sub("tela.integracoes", "Configurações › Integrações", "tela.configuracoes"),
  // O acrescimo de embalagem e o peso extra da cotacao (modulo de frete); o texto do aviso ao cliente vem na fase 2.
  sub("tela.configuracoes.envios", "Configurações › Envios", "tela.configuracoes"),
  // As medidas do rolo, a impressora, o destino do QR e a chave do programa de impressao (etiquetas de estoque).
  sub("tela.configuracoes.etiquetas", "Configurações › Etiquetas", "tela.configuracoes"),
  acao("acao.vps.deploy", "Atualizar a VPS e o banco do PC", "tela.integracoes", "Só no Rise do PC."),

  dado("dado.custo", "Custo e fornecedores", "Cadastro, lista de Produtos, kit, indicadores, lupa de referências, custos do Mercado Livre e chat do Rise AI."),
  dado("dado.margem", "Margem", "Margem e sua cor no preço de venda, custos do Mercado Livre e posição de preço."),
  dado("dado.localizacao", "Localização no estoque", "Lista de Produtos, cadastro e kit."),
  dado("dado.estoqueExato", "Estoque exato", "A quantidade; sem ela, só disponível, poucas unidades ou em falta."),
  dado("dado.concorrentes", "Concorrentes e seus preços", "Aba Fornecedores / Concorrentes, Scraper e posição de preço."),
  dado("dado.pessoalDoCliente", "Dados pessoais do cliente", "CPF, endereço e telefone, no cadastro de clientes e nas conversas."),
  dado("dado.financeiro", "Financeiro", "Faturamento, contas e valores do estoque."),
];

const PORID = new Map();
for (const recurso of LISTA) {
  if (!recurso.grupo) recurso.grupo = PORID.get(recurso.pai)?.grupo;
  PORID.set(recurso.id, recurso);
}

/** @type {{ id: string, rotulo: string, tipo: keyof NIVEIS_POR_TIPO, grupo: string, pai?: string, delegavel: boolean, dica?: string }[]} */
export const RECURSOS = Object.freeze(LISTA.map((recurso) => Object.freeze(recurso)));

/** Os ids que so o Administrador tem (conferido em codigo). */
export const NAO_DELEGAVEIS = RECURSOS.filter((recurso) => !recurso.delegavel).map((recurso) => recurso.id);

export function recursoPorId(id) {
  return PORID.get(id) ?? null;
}

/** `true` so para um nivel valido do tipo daquele recurso (recurso desconhecido: `false`). */
export function validarNivel(id, nivel) {
  const recurso = PORID.get(id);
  return Boolean(recurso) && NIVEIS_POR_TIPO[recurso.tipo].includes(nivel);
}

/** O maior nivel valido do tipo ("excluir" para tela, "executar" para acao...). */
export function maiorNivel(tipo) {
  return NIVEIS_POR_TIPO[tipo].at(-1);
}

/**
 * Os grupos da matriz de permissoes, na ordem do menu e com os dados sensiveis por ultimo: `[{ grupo, rotulo,
 * recursos }]`. O rotulo e o da tela de entrada do bloco. O que nao e delegavel fica de fora.
 */
export function gruposDaMatriz() {
  const grupos = new Map();
  for (const recurso of RECURSOS) {
    if (!recurso.delegavel || recurso.grupo === "dados") continue;
    if (!grupos.has(recurso.grupo)) grupos.set(recurso.grupo, { grupo: recurso.grupo, rotulo: recurso.rotulo, recursos: [] });
    grupos.get(recurso.grupo).recursos.push(recurso);
  }
  const dados = RECURSOS.filter((recurso) => recurso.grupo === "dados");
  return [...grupos.values(), { grupo: "dados", rotulo: "Dados sensíveis", recursos: dados }];
}
