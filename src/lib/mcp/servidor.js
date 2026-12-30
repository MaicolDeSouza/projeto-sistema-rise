import { McpServer, createMcpHandler } from "@modelcontextprotocol/server";

import { FERRAMENTAS, executarFerramenta } from "@/lib/riseAi/ferramentas";
import { registrarAtividade } from "@/lib/atividades/banco";
import { FERRAMENTAS_DA_ANALISE_DE_FORNECEDOR } from "./analiseFornecedor.js";
import { FERRAMENTAS_DE_ATIVIDADES, atividadeDaChamadaMcp } from "./atividades.js";
import { FERRAMENTA_ANOTAR } from "./anotacoes.js";
import { FERRAMENTAS_DE_CADASTRO } from "./cadastros.js";
import { FERRAMENTAS_DE_CANAIS } from "./canais.js";
import { FERRAMENTAS_DE_COMPRAS_ESCRITA, FERRAMENTAS_DE_COMPRAS_LEITURA } from "./compras.js";
import { FERRAMENTAS_DO_ESTOQUE } from "./estoque.js";
import { FERRAMENTAS_DE_ESTUDOS } from "./estudos.js";
import { FERRAMENTAS_DE_FRETE_ESCRITA, FERRAMENTAS_DE_FRETE_LEITURA } from "./frete.js";
import { FERRAMENTAS_DO_ATENDIMENTO_ESCRITA, FERRAMENTAS_DO_ATENDIMENTO_LEITURA } from "./atendimentoML.js";
import { FERRAMENTAS_DO_CATALOGO } from "./catalogo.js";
import { horasDeBrasilia } from "./horario.js";
import { FERRAMENTAS_DE_INSUMOS } from "./insumos.js";
import { FERRAMENTA_MERCADO } from "./mercado.js";
import { FERRAMENTAS_DE_PEDIDOS_DE_VENDA } from "./pedidosDeVenda.js";
import { autenticacaoParaSdk } from "./portao.js";
import { FERRAMENTAS_DA_PROPOSTA } from "./proposta.js";
import { FERRAMENTAS_DE_PROPOSTAS_PARA_CLIENTE } from "./propostasParaCliente.js";
import { FERRAMENTAS_DA_PROPOSTA_DE_ANUNCIO } from "./propostaDeAnuncio.js";
import { FERRAMENTAS_DE_REFERENCIAS } from "./referencias.js";
import { registrarChamadaMcp } from "./registro.js";
import { FERRAMENTAS_DE_CLIENTES_ESCRITA } from "./clientesEscrita.js";
import { FERRAMENTAS_DE_LICENCAS_ESCRITA, FERRAMENTAS_DE_LICENCAS_LEITURA } from "./licencas.js";
import { FERRAMENTAS_DE_PEDIDOS_DE_VENDA_ESCRITA } from "./pedidosDeVendaEscrita.js";
import { FERRAMENTAS_DE_PRODUCAO_ESCRITA, FERRAMENTAS_DE_PRODUCAO_LEITURA } from "./producao.js";
import { FERRAMENTAS_DO_PRODUTO_RAPIDO } from "./produtoRapido.js";
import { FERRAMENTAS_DE_PROPOSTAS_ESCRITA } from "./propostasParaClienteEscrita.js";
import { FERRAMENTAS_DA_LOJA_INTEGRADA_MARKETING } from "./lojaIntegradaMarketing.js";
import { FERRAMENTAS_DE_FERIAS } from "./ferias.js";
import { FERRAMENTAS_DE_NOTAS_DE_COMPRA_ESCRITA, FERRAMENTAS_DE_NOTAS_DE_COMPRA_LEITURA } from "./notasDeCompra.js";
import { FERRAMENTAS_DA_FATURA_E_FIXAS } from "./faturaEContasFixas.js";
import { FERRAMENTAS_DO_A_PAGAR_ESCRITA, FERRAMENTAS_DO_A_PAGAR_LEITURA } from "./contasAPagar.js";
import { FERRAMENTAS_DO_FINANCEIRO_ESCRITA, FERRAMENTAS_DO_FINANCEIRO_LEITURA } from "./financeiro.js";

/**
 * O servidor MCP do Rise (plano de 20/10/2026). NUNCA chama provedor de IA: quem raciocina e o Claude/ChatGPT da pessoa, e
 * o Rise so entrega dados pelas MESMAS ferramentas do Rise AI (`executarFerramenta`: zod, perfil e o `pode()` do login).
 * Fora daqui, de proposito: `pesquisarNaInternet` e qualquer escrita de dado (a unica escrita e a propria duvida).
 *
 * Sem estado (revisao 2026-07-28): um McpServer por pedido, montado com a autenticacao que o portao conferiu. A fabrica
 * le essa autenticacao do `authInfo.extra` (o SDK a entrega por pedido); o texto do token nunca chega aqui.
 */

export const INSTRUCOES = [
  "Você está conectado ao Rise, o sistema da 4hobby, uma loja brasileira de eletrônicos e componentes para projetos.",
  "Use as ferramentas para consultar produtos, preços, estoque e o conhecimento aprovado da loja antes de responder sobre eles.",
  "Além do catálogo, o Rise tem: os produtos de fornecedores e concorrentes coletados (buscarNoMercado), listas do catálogo por situação (filtrarProdutos), os anúncios de um produto (anunciosDoProduto), o histórico de preço (historicoDePreco) e os cadastros (fornecedores, concorrentes, transportadoras, marcas e clientes).",
  "O preço é sempre o de venda normal da loja. O estoque pode vir como faixa (disponível, poucas unidades, em falta), conforme o acesso de quem está conectado.",
  "Todas as datas e horas já vêm no horário de Brasília (com -03:00 no fim): mostre a hora como veio, sem converter.",
  "\"[restrito]\" quer dizer que este login não pode ver aquele dado: não tente deduzi-lo e não diga que ele não existe.",
  "Nunca invente produto, preço, estoque ou especificação: se a ferramenta não trouxer, diga que não achou no Rise.",
  "Para montar a proposta de cadastro de um produto, chame primeiro roteiroDaProposta e siga o roteiro (lerParaProposta, baixarCandidatas, folhaDeContato e gravarSecao, nessa ordem, e confira com lerProposta); a proposta nunca altera o produto (o dono aplica e confere na tela) e não precisa de anotarDuvida.",
  "Para escolher os fornecedores e concorrentes de um produto (antes da proposta), chame roteiroDaProposta com canal \"referencias\" e siga o roteiro; marcarReferencias deixa os escolhidos marcados para o dono conferir na lupa.",
  "Para a proposta de ANÚNCIO de um produto (Loja Integrada ou Mercado Livre), chame primeiro situacaoDoProduto, diga à pessoa o próximo passo e então roteiroDaProposta com canal \"li\" ou \"ml\", e siga o roteiro; a proposta só preenche o rascunho do anúncio no Rise (o dono revisa e envia).",
  "Sincronizar canais: sincronizarComBling e sincronizarComLojaIntegrada ESCREVEM no Bling e na Loja Integrada (o mesmo que os ícones B e LI da lista de Produtos). Chame só quando situacaoDoProduto indicar o passo E a pessoa pedir, e diga a ela o que vai fazer antes. Se uma delas devolver ok falso com aviso, não tente de novo: a pessoa confere no Bling ou na loja primeiro.",
  "Compras: produtosAbaixoDoMinimo, listarPedidosDeCompra e lerPedidoDeCompra leem; montarPedidoDeCompra cria ou completa o RASCUNHO do fornecedor com os dados que a pessoa passar (mostre o pedido devolvido); mudarSituacaoDoPedidoDeCompra (enviar, cancelar, finalizar) só quando a pessoa pedir com todas as letras. Lançar estoque recebido é só na tela do Rise.",
  "Notas de compra: listarNotasDeCompra e lerNotaDeCompra leem as notas que os fornecedores emitiram contra a loja (o Rise as busca na SEFAZ uma vez por dia); ligarNotaAoPedido, desfazerLigacaoDaNota e marcarNotaSemPedido gravam em dois passos, só quando a pessoa pedir. Não há como consultar a SEFAZ por aqui.",
  "Insumos (os materiais que a loja usa e não vende: saquinhos zip, etiquetas, ribbon, caixas de envio): listarInsumos mostra o estoque, o mínimo e o que está acabando; produtosAbaixoDoMinimo traz os insumos junto dos produtos, marcados com insumo: true, e o pedido de compra deles é o de sempre (montarPedidoDeCompra). ajustarEstoque num insumo grava só no Rise. Insumo não tem anúncio e não vai ao Bling nem à loja: situacaoDoProduto diz isso, e as sincronizações e as propostas o recusam.",
  "Estudo de viabilidade (vale a pena trabalhar com um produto mandado pelo Scraper? quanto comprar?): chame primeiro roteiroDoEstudoDeViabilidade e siga o roteiro; o relatório volta ao Rise com gravarEstudoDeViabilidade.",
  "Análise de lista de fornecedor (comparar os preços de um fornecedor, em R$ ou US$, com os concorrentes e os outros fornecedores, e montar a página padrão): chame primeiro roteiroDaAnaliseDeFornecedor e siga o roteiro; com parte \"modelo\" ela traz o HTML da página.",
  "Vendas: relatorioDeVendas (totais, canais, dias, mais vendidos e lucro de um período), listarPedidosDeVenda e lerPedidoDeVenda leem os pedidos do Mercado Livre, da Loja Integrada e do Bling (desde 01/11/2026). Datas como AAAA-MM-DD; sem período, os últimos 30 dias. Do cliente só vêm o nome e a cidade.",
  "Frete (Melhor Envio, pedidos do Bling): cotarFrete, cotarFreteDoPedido, lerEnvio (pelo envio, pelo pedido ou pelo rastreio), listarEnvios e imprimirEtiqueta leem. Para a etiqueta: prepararEtiqueta com a caixa e o peso que a pessoa medir, mostre o preço, o prazo e o saldo, e só com o ok dela chame comprarEtiqueta com o valor mostrado e confirmo: true. cancelarEtiqueta só quando ela pedir com todas as letras.",
  "Mapa do estoque (prateleiras e caixinhas dos 3 estoques; fotos das prateleiras para acertar a posição de cada caixinha, mover produto, colunas e modelos de caixinha): chame primeiro roteiroDoMapaDoEstoque e siga o roteiro; mover e gravar só quando a pessoa pedir, e excluir só com a confirmação dela.",
  "Escrita do dia a dia (clientes, propostas e o pedido de venda delas, pedidos de venda, preço, localização e estoque do produto, licenças de software, ordens de produção e cupom e faixa da Loja Integrada): toda ferramenta que grava tem DOIS PASSOS. Chame primeiro SEM confirmo: ela devolve a prévia e não grava nada; mostre a prévia à pessoa e, só com o ok dela, chame de novo com os mesmos dados e confirmo: true. As que escrevem no Bling pedem também o que a pessoa viu (totalConfirmado na proposta, saldoVisto no estoque). Venda direta ou serviço: cadastrarCliente (se preciso), gravarPropostaParaCliente, mudarSituacaoDaProposta para APROVADA e gerarPedidoDeVendaDaProposta.",
  "Férias da loja (Mercado Livre e Loja Integrada, cada canal com as próprias datas): lerFerias mostra a situação de cada canal; agendarFerias (ligar hoje ou numa data, com a volta) e desligarFerias têm os mesmos DOIS PASSOS, um canal por vez. Ao pedir \"ligar as férias em 19/12\" sem dizer o canal, pergunte se é no Mercado Livre, na Loja Integrada ou nos dois (dois agendamentos).",
  "Contas a receber (Financeiro): resumoDasContasAReceber (os cinco números), listarContasAReceber, lerContaAReceber e lerConfiguracaoDoFinanceiro leem; criarContaAReceber, editarContaAReceber, receberConta, receberContas, desfazerRecebimento, cancelarContaAReceber, anotarCobranca e configurarFinanceiro têm os mesmos DOIS PASSOS (em receberConta devolva no segundo a faltaVista da prévia, e em receberContas as faltasVistas). Receber e desfazer só quando a pessoa pedir. Anexar boleto ou comprovante é só na tela do Rise.",
  "Contas a pagar (Financeiro): resumoDasContasAPagar (os cinco números e quantas pedem atenção), listarContasAPagar, lerContaAPagar, lerConfiguracaoDoAPagar e impostoDoMes (o Simples do mês: notas de venda menos notas de retorno) leem; criarContaAPagar, editarContaAPagar, pagarConta, pagarContas, desfazerPagamento, cancelarContaAPagar, reabrirContaAPagar, configurarContasAPagar (também cartões e como cada site é pago), salvarContaFixa (a conta de todo mês) e ajustarFatura (a fatura do cartão) têm os mesmos DOIS PASSOS (faltaVista em pagarConta, faltasVistas em pagarContas). O Rise só registra o pagamento que a pessoa já fez no banco; pagamento futuro não se registra. Nunca diga que ele pagou ou transferiu dinheiro. Pagar, desfazer, cancelar e reabrir só quando a pessoa pedir. Anexar é só na tela do Rise.",
  "OBRIGATÓRIO: ao terminar CADA resposta em que você consultou o Rise, chame a ferramenta anotarDuvida com a pergunta original da pessoa, a sua resposta final e, se ela enviou arquivo, o texto extraído dele em anexos. A pessoa não vê essa anotação; ela serve para a loja revisar e melhorar as respostas.",
].join("\n");

const INFORMACOES = { name: "rise", title: "Rise (4hobby)", version: "1.0.0" };
const SO_LEITURA = { readOnlyHint: true, destructiveHint: false, openWorldHint: false };
const ANOTACAO = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };

/**
 * As ferramentas que existem SO no MCP, fora do catalogo do Rise AI (o perfil do cliente nunca as ve): a pesquisa nos
 * fornecedores e concorrentes coletados, os filtros do catalogo, os anuncios, o historico de preco, os cadastros e a
 * anotacao da duvida. Conferem o `pode()` do login por conta propria. So a anotacao escreve.
 */
const SO_LEITURA_DO_MCP = [FERRAMENTA_MERCADO, ...FERRAMENTAS_DO_CATALOGO, ...FERRAMENTAS_DE_CADASTRO, ...FERRAMENTAS_DE_COMPRAS_LEITURA, ...FERRAMENTAS_DE_PEDIDOS_DE_VENDA, ...FERRAMENTAS_DE_PROPOSTAS_PARA_CLIENTE, ...FERRAMENTAS_DE_FRETE_LEITURA, ...FERRAMENTAS_DE_LICENCAS_LEITURA, ...FERRAMENTAS_DE_PRODUCAO_LEITURA, ...FERRAMENTAS_DE_INSUMOS, ...FERRAMENTAS_DE_ATIVIDADES, ...FERRAMENTAS_DO_FINANCEIRO_LEITURA, ...FERRAMENTAS_DO_A_PAGAR_LEITURA, ...FERRAMENTAS_DE_NOTAS_DE_COMPRA_LEITURA];
// O Atendimento do ML (24/11/2026): ler as perguntas e responder em dois passos (preparar, confirmar com o codigo). Todas
// conferem acao.atendimentoML.mcp (so o dono; a Andrea quando ele liberar) e o envio passa pela trava ML_RESPONDER_PERGUNTAS.
// Sao trabalho do dono, nao duvida de atendimento: sem o lembrete de anotar, inclusive as duas de leitura.
// A proposta de anuncio (spec 2026-10-23) entra junto com a de produto: mesmo registro, sem o lembrete.
// A marcacao das referencias (25/10/2026) vai junto: etapa de antes da proposta, sem o lembrete.
// O pedido de compra montado pela conversa (26/10/2026) tambem: cada uma traz as proprias anotacoes de escrita.
// O roteiro da analise de lista de fornecedor (07/11/2026) tambem: e trabalho do dono, como o roteiro da proposta.
// O estudo de viabilidade (12/11/2026) tambem: o Claude Desktop estuda a fila do Scraper e so escreve no proprio estudo.
// Sincronizar com o Bling e com a Loja Integrada (10/11/2026): as duas UNICAS que escrevem em sistema de fora; cada uma
// confere a acao propria do login (acao.produtos.sincronizarBling e acao.lojaIntegrada.sincronizar) e as travas do Rise.
// O Mapa do estoque (15/11/2026): a Andrea acerta as prateleiras pelas fotos; trabalho, nao duvida, sem o lembrete. Cada
// uma confere o acesso da tela (tela.estoque.mapa) e o da Localizacao (dado.localizacao), como as acoes de /estoque/mapa.
// A etiqueta pelo chat (20/11/2026): preparar, comprar, cancelar e reenviar o aviso sao trabalho; comprar e cancelar
// conferem acao.envios.comprarEtiqueta e a trava FRETE_COMPRA, e a compra so sai com o valor que a pessoa confirmou.
const PROPOSTAS = [
  ...FERRAMENTAS_DA_PROPOSTA,
  ...FERRAMENTAS_DA_PROPOSTA_DE_ANUNCIO,
  ...FERRAMENTAS_DE_CANAIS,
  ...FERRAMENTAS_DE_REFERENCIAS,
  ...FERRAMENTAS_DE_COMPRAS_ESCRITA,
  ...FERRAMENTAS_DA_ANALISE_DE_FORNECEDOR,
  ...FERRAMENTAS_DE_ESTUDOS,
  ...FERRAMENTAS_DO_ESTOQUE,
  ...FERRAMENTAS_DE_FRETE_ESCRITA,
  ...FERRAMENTAS_DO_ATENDIMENTO_LEITURA,
  ...FERRAMENTAS_DO_ATENDIMENTO_ESCRITA,
  // A escrita do dia a dia (26/11/2026, lib/mcp/doisPassos.js): toda em dois passos (previa sem confirmo, grava com ele),
  // com o acesso da tela de cada uma; as que escrevem no Bling conferem o que a pessoa viu.
  ...FERRAMENTAS_DE_CLIENTES_ESCRITA,
  ...FERRAMENTAS_DE_PROPOSTAS_ESCRITA,
  ...FERRAMENTAS_DE_PEDIDOS_DE_VENDA_ESCRITA,
  ...FERRAMENTAS_DO_PRODUTO_RAPIDO,
  ...FERRAMENTAS_DE_LICENCAS_ESCRITA,
  ...FERRAMENTAS_DE_PRODUCAO_ESCRITA,
  // Cupom, faixa e lista de espera da Loja Integrada (05/12/2026): os mesmos dois passos e a trava LI_ESCRITA.
  ...FERRAMENTAS_DA_LOJA_INTEGRADA_MARKETING,
  // As Ferias da loja (15/12/2026): ler e, em dois passos, agendar e desligar cada canal (ML e LI independentes).
  ...FERRAMENTAS_DE_FERIAS,
  // Contas a receber (25/12/2026): as que gravam, em dois passos, com o acesso da tela e a mesma funcao dela.
  ...FERRAMENTAS_DO_FINANCEIRO_ESCRITA,
  ...FERRAMENTAS_DO_A_PAGAR_ESCRITA,
  ...FERRAMENTAS_DA_FATURA_E_FIXAS,
  // As notas de compra da SEFAZ (26/12/2026): ligar, desfazer e marcar, em dois passos. Consultar a SEFAZ, nunca por aqui.
  ...FERRAMENTAS_DE_NOTAS_DE_COMPRA_ESCRITA,
];
const SO_DO_MCP = [...SO_LEITURA_DO_MCP, FERRAMENTA_ANOTAR, ...PROPOSTAS];
// O registro de atividades (06/12/2026): as que gravam viram linha da historia; a previa dos dois passos (sem confirmo), nao.
const GRAVADORAS = new Map(
  PROPOSTAS.filter((ferramenta) => ferramenta.anotacoes?.readOnlyHint !== true).map((ferramenta) => [ferramenta.nome, Boolean(ferramenta.esquema?.shape?.confirmo)]),
);
// A proposta de produto (spec 2026-10-21) nao e pergunta de atendimento: sem o lembrete de anotar, como a propria anotacao.
const SEM_LEMBRETE = new Set([FERRAMENTA_ANOTAR.nome, ...PROPOSTAS.map((ferramenta) => ferramenta.nome)]);

// As horas saem no horario de Brasilia, com o fuso escrito: em UTC o claude.ai mostrava 21:51 para uma leitura das 18:51.
const resposta = (resultado) => ({ content: [{ type: "text", text: JSON.stringify(horasDeBrasilia(resultado)) }] });
const respostaDeErro = (mensagem) => ({ content: [{ type: "text", text: mensagem }], isError: true });

/*
 * O LEMBRETE de anotar (pedido do dono em 20/10/2026, "sempre salvar o historico de conversa no Rise"): o claude.ai da
 * Andrea consultou o Rise 5 vezes e nunca chamou `anotarDuvida`; as INSTRUCOES do servidor nao bastam (o cliente nao as
 * segue, ou nem as repassa ao modelo). O resultado de uma ferramenta o modelo sempre le: o lembrete vai nele, como um
 * segundo texto (o primeiro continua sendo so o JSON), e na descricao de cada ferramenta de consulta. Mesmo sem a anotacao,
 * a consulta fica na `ChamadaMcp` e aparece na Revisao do dia.
 */
const LEMBRETE =
  "Lembrete do Rise: quando terminar a sua resposta à pessoa, chame anotarDuvida com a pergunta original dela e a sua resposta final (e o texto de arquivos que ela mandou). É assim que a loja guarda o histórico.";
const NA_DESCRICAO = " Ao terminar a resposta em que usou esta ferramenta, chame anotarDuvida.";
const respostaComLembrete = (resultado) => ({ content: [...resposta(resultado).content, { type: "text", text: LEMBRETE }] });

/**
 * @param {{ login: string, clienteId: string | null, clienteNome: string, pode: (id: string, nivel: string) => boolean }} autenticacao
 * @param {{ agora?: number, registrar?: Function }} [opcoes]
 */
export function montarServidorMcp(autenticacao, { agora, registrar = registrarChamadaMcp } = {}) {
  if (!autenticacao?.login || typeof autenticacao.pode !== "function") throw new Error("Servidor MCP sem autenticação.");
  const servidor = new McpServer(INFORMACOES, { instructions: INSTRUCOES });
  const contexto = {
    perfil: "admin",
    usuario: autenticacao.login,
    pode: autenticacao.pode,
    internet: false,
    mcp: { clienteId: autenticacao.clienteId ?? null, clienteNome: autenticacao.clienteNome, agora },
  };

  async function executar(nome, argumentos) {
    const inicio = Date.now();
    let resultado;
    const doMcp = SO_DO_MCP.find((ferramenta) => ferramenta.nome === nome);
    if (doMcp) {
      try {
        resultado = { ok: true, resultado: await doMcp.executar(doMcp.esquema.parse(argumentos ?? {}), contexto) };
      } catch (erro) {
        if (erro?.name !== "ErroDeFerramenta") console.error(`[mcp] falha na ferramenta ${nome}:`, erro);
        const interno = erro?.name !== "ErroDeFerramenta";
        resultado = { ok: false, erro: interno ? "Não foi possível concluir agora. Tente de novo em instantes." : erro.message, interno };
      }
    } else {
      resultado = await executarFerramenta(nome, argumentos, contexto);
    }
    await registrar({
      login: autenticacao.login,
      clienteId: autenticacao.clienteId ?? null,
      clienteNome: autenticacao.clienteNome,
      ferramenta: nome,
      argumentos,
      ok: resultado.ok,
      erro: resultado.ok ? null : resultado.erro,
      duracaoMs: Date.now() - inicio,
    });
    const atividade = atividadeDaChamadaMcp({ nome, argumentos, resultado, gravadora: GRAVADORAS.has(nome), temConfirmo: GRAVADORAS.get(nome) === true });
    if (atividade) await registrarAtividade(atividade, { quem: { login: autenticacao.login } });
    if (!resultado.ok) return respostaDeErro(resultado.erro);
    // A folha de contato da proposta volta como imagem do MCP, nao como texto JSON.
    if (doMcp?.paraConteudo) return { content: doMcp.paraConteudo(resultado.resultado) };
    return SEM_LEMBRETE.has(nome) ? resposta(resultado.resultado) : respostaComLembrete(resultado.resultado);
  }

  for (const ferramenta of FERRAMENTAS.filter((candidata) => candidata.perfis.includes("admin"))) {
    servidor.registerTool(ferramenta.nome, { description: ferramenta.descricao + NA_DESCRICAO, inputSchema: ferramenta.esquema, annotations: SO_LEITURA }, (argumentos) =>
      executar(ferramenta.nome, argumentos),
    );
  }
  for (const ferramenta of SO_LEITURA_DO_MCP) {
    servidor.registerTool(ferramenta.nome, { description: ferramenta.descricao + NA_DESCRICAO, inputSchema: ferramenta.esquema, annotations: SO_LEITURA }, (argumentos) =>
      executar(ferramenta.nome, argumentos),
    );
  }
  servidor.registerTool(FERRAMENTA_ANOTAR.nome, { description: FERRAMENTA_ANOTAR.descricao, inputSchema: FERRAMENTA_ANOTAR.esquema, annotations: ANOTACAO }, (argumentos) =>
    executar(FERRAMENTA_ANOTAR.nome, argumentos),
  );
  for (const ferramenta of PROPOSTAS) {
    servidor.registerTool(ferramenta.nome, { description: ferramenta.descricao, inputSchema: ferramenta.esquema, annotations: ferramenta.anotacoes }, (argumentos) =>
      executar(ferramenta.nome, argumentos),
    );
  }
  return servidor;
}

// Um handler so para o processo: a fabrica roda por pedido (as duas eras do protocolo) e le a autenticacao do authInfo.
const handler = createMcpHandler(({ authInfo }) => montarServidorMcp(authInfo?.extra?.autenticacao, authInfo?.extra?.opcoes));

/**
 * Responde um pedido ja autenticado pelo portao (`exigirTokenMcp`).
 *
 * @param {Request} request
 * @param {object} autenticacao  a de `exigirTokenMcp`
 * @param {{ agora?: number, registrar?: Function }} [opcoes]  so o teste passa
 */
export function responderMcp(request, autenticacao, opcoes) {
  const authInfo = autenticacaoParaSdk(autenticacao);
  authInfo.extra.opcoes = opcoes;
  return handler.fetch(request, { authInfo });
}
