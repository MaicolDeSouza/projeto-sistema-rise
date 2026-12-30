import { prisma } from "@/lib/db";
import { ErroDeUso } from "@/lib/riseAi/erros";
import { limitesDoDia } from "@/lib/riseAi/revisao";

import { FERRAMENTAS_DO_ESTOQUE } from "./estoque.js";
import { FERRAMENTAS_DE_FRETE_ESCRITA } from "./frete.js";

/**
 * As consultas que cada pessoa fez ao Rise pelo Claude/ChatGPT num dia, para a Revisao (pedido do dono em 20/10/2026:
 * "sempre salvar o historico de conversa no Rise"). O Rise so recebe a pergunta e a resposta quando o modelo chama
 * `anotarDuvida`, e o claude.ai nem sempre chama; o que sempre chega e cada consulta (a `ChamadaMcp`). Aqui elas viram a
 * lista do dia por pessoa, com o que foi pesquisado e se ficou coberta por uma anotacao.
 *
 * Coberta = a mesma regra do `anotarDuvida` (`chamadasRecentes`): a anotacao leva as consultas desde a anotacao anterior,
 * no maximo as dos 30 minutos antes dela, do mesmo login e do mesmo cliente.
 */

const FUSO = "America/Sao_Paulo";
const ANOTAR = "anotarDuvida";
// A proposta de cadastro nao e duvida de atendimento: aparece na lista, mas nao espera anotacao (spec 2026-10-21).
// E o roteiro da analise de fornecedor (07/11/2026).
const DA_PROPOSTA = new Set(["roteiroDaAnaliseDeFornecedor", "roteiroDaProposta", "lerParaProposta", "lerProposta", "baixarCandidatas", "folhaDeContato", "gravarSecao", "situacaoDoProduto", "lerParaPropostaML", "lerCategoriaML", "gravarPropostaML", ...FERRAMENTAS_DO_ESTOQUE.map((ferramenta) => ferramenta.nome), ...FERRAMENTAS_DE_FRETE_ESCRITA.map((ferramenta) => ferramenta.nome)]);
const JANELA_MS = 30 * 60 * 1000;
const hora = (data) => new Intl.DateTimeFormat("pt-BR", { timeZone: FUSO, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(data);

const lista = (valor) => (Array.isArray(valor) ? valor.join(", ") : String(valor ?? ""));
const RESUMOS = {
  buscarProdutos: (a) => `buscou: ${a.termos}`,
  consultarProduto: (a) => `ficha de ${a.sku}`,
  consultarEstoque: (a) => `estoque de ${lista(a.skus)}`,
  consultarPreco: (a) => `preço de ${lista(a.skus)}`,
  compararProdutos: (a) => `comparou ${lista(a.skus)}`,
  buscarProdutosSimilares: (a) => `parecidos com ${a.sku}`,
  buscarConhecimento: (a) => `conhecimento: ${a.termos}`,
  buscarNoMercado: (a) => `mercado: ${a.termos}`,
  filtrarProdutos: (a) => ["filtros: " + (lista(a.filtros) || "nenhum"), a.termos].filter(Boolean).join(" · "),
  anunciosDoProduto: (a) => `anúncios de ${a.sku}`,
  historicoDePreco: (a) => (a.sku ? `histórico de ${a.sku}` : `histórico de ${a.codigo} em ${a.fonte}`),
  listarFornecedores: (a) => `fornecedores${a.termos ? `: ${a.termos}` : ""}`,
  listarConcorrentes: (a) => `concorrentes${a.termos ? `: ${a.termos}` : ""}`,
  listarTransportadoras: (a) => `transportadoras${a.termos ? `: ${a.termos}` : ""}`,
  listarMarcas: (a) => `marcas${a.termos ? `: ${a.termos}` : ""}`,
  listarClientes: (a) => `clientes${a.termos ? `: ${a.termos}` : ""}`,
  roteiroDaProposta: (a) => (a?.canal && a.canal !== "produto" ? `proposta ${a.canal.toUpperCase()}: leu o roteiro` : "proposta: leu o roteiro"),
  lerParaProposta: (a) => `proposta de ${a.sku}: leitura`,
  lerProposta: (a) => `proposta de ${a.sku}: conferência`,
  baixarCandidatas: (a) => `proposta de ${a.sku}: ${Array.isArray(a.ids) ? a.ids.length : 0} foto(s) baixada(s)`,
  folhaDeContato: (a) => `proposta de ${a.sku}: folha de fotos${a.pagina ? ` (página ${a.pagina})` : ""}`,
  gravarSecao: (a) => `proposta de ${a.sku}: gravou ${a.secao}`,
  situacaoDoProduto: (a) => `situação de ${a.sku}`,
  lerParaPropostaML: (a) => `proposta ML de ${a.sku}: leitura`,
  lerCategoriaML: (a) => `proposta ML: categoria ${a.categoriaId}`,
  gravarPropostaML: (a) => `proposta ML de ${a.sku}: gravou`,
  reaproveitarAnuncioML: (a) => `proposta ML de ${a.sku}: reaproveitou ${a.itemId}`,
  sincronizarComBling: (a) => `Bling: sincronizou ${a.sku}`,
  sincronizarComLojaIntegrada: (a) => `Loja Integrada: sincronizou ${a.sku}`,
  criarProduto: (a) => `criou produto: ${a.nome}`,
  criarKit: (a) => `criou kit: ${a.nome}`,
  lerFerias: () => "férias da loja",
  agendarFerias: (a) => `férias ${a.canal === "lojaIntegrada" ? "da LI" : "do ML"}: ${a.ultimoDiaDePostagem} a ${a.volta}${a.modo ? ` (${a.modo})` : ""} (${a.confirmo ? "agendou" : "prévia"})`,
  desligarFerias: (a) => `férias ${a.canal === "lojaIntegrada" ? "da LI" : "do ML"}: desligar (${a.confirmo ? "desligou" : "prévia"})`,
  lerMapaDoEstoque: (a) => (a.coluna ? `mapa do estoque: coluna ${a.coluna}` : a.estoque ? `mapa do estoque: Estoque ${a.estoque}` : "mapa do estoque: resumo"),
  lerCaixinhaDoProduto: (a) => `caixinha de ${a.sku}`,
  moverProdutoNoEstoque: (a) => `estoque: moveu ${a.sku} para ${String(a.coluna ?? "").toUpperCase()}${a.prateleira}${a.posicao ? ` (${a.posicao}ª)` : ""}`,
  gravarOrdemPelasFotos: (a) => `estoque: fotos da coluna ${String(a.coluna ?? "").toUpperCase()} (${a.confirmar ? "gravou" : "simulou"})`,
  roteiroDaAnaliseDeFornecedor: (a) => (a?.parte === "modelo" ? "análise de fornecedor: leu o modelo da página" : "análise de fornecedor: leu o roteiro"),
  cotarFrete: (a) => `frete: cotou para ${a.cep}`,
  cotarFreteDoPedido: (a) => `frete: cotou o pedido ${a.pedido}`,
  lerEnvio: (a) => `envio ${a.envio}`,
  listarEnvios: (a) => ["envios", lista(a.situacao), a.termos].filter(Boolean).join(": "),
  imprimirEtiqueta: (a) => `etiqueta de ${a.envio}: link de impressão`,
  prepararEtiqueta: (a) => `etiqueta do pedido ${a.pedido}: preparou`,
  comprarEtiqueta: (a) => `etiqueta ${a.envio}: comprou por R$${a.valorConfirmado}`,
  cancelarEtiqueta: (a) => `etiqueta ${a.envio}: cancelou`,
  reenviarAvisoAoCliente: (a) => `envio ${a.envio}: reenviou o aviso`,
  resumoDasContasAReceber: () => "contas a receber: resumo",
  listarContasAReceber: (a) => `contas a receber: lista${a.busca ? ` (${a.busca})` : a.cliente ? ` de ${a.cliente}` : a.venda ? ` da venda ${a.venda}` : ""}`,
  lerContaAReceber: (a) => `contas a receber: ${a.conta}`,
  criarContaAReceber: (a) => `contas a receber: nova conta de ${a.cliente ?? a.nome} (${a.confirmo ? "criou" : "prévia"})`,
  editarContaAReceber: (a) => `contas a receber: edição da ${a.conta} (${a.confirmo ? "gravou" : "prévia"})`,
  receberConta: (a) => `contas a receber: recebimento da ${a.conta} (${a.confirmo ? "gravou" : "prévia"})`,
  desfazerRecebimento: (a) => `contas a receber: desfazer recebimento (${a.confirmo ? "desfez" : "prévia"})`,
  cancelarContaAReceber: (a) => `contas a receber: cancelamento da ${a.conta} (${a.confirmo ? "cancelou" : "prévia"})`,
  anotarCobranca: (a) => `contas a receber: cobrança da ${a.conta} (${a.confirmo ? "anotou" : "prévia"})`,
  receberContas: (a) => `contas a receber: recebimento em lote de ${lista(a.contas)} (${a.confirmo ? "gravou" : "prévia"})`,
  lerConfiguracaoDoFinanceiro: () => "financeiro: configuração",
  configurarFinanceiro: (a) => `financeiro: configuração (${a.confirmo ? "gravou" : "prévia"})`,
  listarNotasDeCompra: (a) => `notas de compra: lista${a.termos ? ` (${a.termos})` : ""}`,
  lerNotaDeCompra: (a) => `notas de compra: NF ${a.nota}`,
  ligarNotaAoPedido: (a) => `notas de compra: NF ${a.nota} no ${a.pedido} (${a.confirmo ? "ligou" : "prévia"})`,
  desfazerLigacaoDaNota: (a) => `notas de compra: tirar a NF ${a.nota} do pedido (${a.confirmo ? "desfez" : "prévia"})`,
  marcarNotaSemPedido: (a) => `notas de compra: NF ${a.nota} ${a.semPedido === false ? "de volta a Sem pedido" : "não é de pedido"} (${a.confirmo ? "gravou" : "prévia"})`,
  resumoDasContasAPagar: () => "contas a pagar: resumo",
  listarContasAPagar: (a) => `contas a pagar: lista${a.busca ? ` (${a.busca})` : a.fornecedor ? ` de ${a.fornecedor}` : a.pedido ? ` do pedido ${a.pedido}` : ""}`,
  lerContaAPagar: (a) => `contas a pagar: ${a.conta}`,
  lerConfiguracaoDoAPagar: () => "contas a pagar: configuração",
  impostoDoMes: ({ mes }) => `contas a pagar: imposto do mês ${mes ?? ""}`.trim(),
  criarContaAPagar: (a) => `contas a pagar: nova conta de ${a.fornecedor ?? a.nome} (${a.confirmo ? "criou" : "prévia"})`,
  editarContaAPagar: (a) => `contas a pagar: edição da ${a.conta} (${a.confirmo ? "gravou" : "prévia"})`,
  pagarConta: (a) => `contas a pagar: pagamento da ${a.conta} (${a.confirmo ? "gravou" : "prévia"})`,
  pagarContas: (a) => `contas a pagar: pagamento em lote de ${lista(a.contas)} (${a.confirmo ? "gravou" : "prévia"})`,
  desfazerPagamento: (a) => `contas a pagar: desfazer pagamento (${a.confirmo ? "desfez" : "prévia"})`,
  cancelarContaAPagar: (a) => `contas a pagar: cancelamento da ${a.conta} (${a.confirmo ? "cancelou" : "prévia"})`,
  reabrirContaAPagar: (a) => `contas a pagar: reabertura da ${a.conta} (${a.confirmo ? "reabriu" : "prévia"})`,
  configurarContasAPagar: (a) => `contas a pagar: configuração (${a.confirmo ? "gravou" : "prévia"})`,
  salvarContaFixa: (a) => `contas a pagar: conta fixa ${a.contaFixa ?? a.nome} (${a.confirmo ? "gravou" : "prévia"})`,
  ajustarFatura: (a) => `contas a pagar: fatura, ${a.acao} em ${a.conta} (${a.confirmo ? "gravou" : "prévia"})`,
  definirPagamentoDoPedidoDeCompra: (a) => `pedido de compra ${a.pedido}: como foi paga (${a.confirmo ? "gravou" : "prévia"})`,
  listarCuponsLI: () => "Loja Integrada: cupons",
  criarCupomLI: (a) => `Loja Integrada: cupom ${String(a.codigo).toUpperCase()} (${a.confirmo ? "criou" : "prévia"})`,
  alterarCupomLI: (a) => `Loja Integrada: cupom ${String(a.codigo).toUpperCase()} (${a.confirmo ? "alterou" : "prévia"})`,
  listarFaixasLI: () => "Loja Integrada: faixas",
  publicarFaixaLI: (a) => `Loja Integrada: faixa "${a.nome}" (${a.confirmo ? "publicou" : "prévia"})`,
  removerFaixaLI: (a) => `Loja Integrada: faixa "${a.nome}" (${a.confirmo ? "removeu" : "prévia"})`,
  consultarAtividades: (a) => `atividades${a.codigo ? ` de ${a.codigo}` : ""}${a.login ? ` de ${a.login}` : ""}`,
  listaDeEsperaLI: (a) => `Loja Integrada: lista de espera${a.termo ? `: ${a.termo}` : ""}`,
};
const ROTULOS_CORTADOS = { buscarProdutos: "buscou", buscarNoMercado: "mercado", buscarConhecimento: "conhecimento" };

/** "buscou: sensor ultrassonico", "preço de 100101, 100103"... Ferramenta nova ou argumento estranho nunca quebra a tela. */
export function resumoDaChamada(ferramenta, argumentos) {
  if (argumentos?.cortado) return `${ROTULOS_CORTADOS[ferramenta] ?? ferramenta} (argumentos longos)`;
  const resumir = RESUMOS[ferramenta];
  if (!resumir || !argumentos || typeof argumentos !== "object") return ferramenta;
  try {
    return resumir(argumentos);
  } catch {
    return ferramenta;
  }
}

/**
 * @returns {Promise<{ login: string, cliente: string, total: number, semAnotacao: number,
 *   chamadas: { hora: string, ferramenta: string, resumo: string, ok: boolean, erro: string | null, anotada: boolean }[] }[]>}
 *   uma entrada por pessoa e cliente, a de consulta mais recente primeiro; as chamadas na ordem do dia
 */
export async function consultasDoDia(dia, { administrador = false } = {}) {
  if (!administrador) throw new ErroDeUso("Só administradores do Rise AI podem ver a revisão.");
  const { inicio, fim } = limitesDoDia(dia);
  // A anotacao do comeco do dia pode cobrir consulta da noite anterior; a janela de 30 min basta para buscar as do dia.
  const linhas = await prisma.chamadaMcp.findMany({
    where: { quando: { gte: new Date(inicio.getTime() - JANELA_MS), lt: fim } },
    orderBy: [{ quando: "asc" }, { id: "asc" }],
    select: { login: true, clienteId: true, clienteNome: true, ferramenta: true, argumentos: true, ok: true, erro: true, quando: true },
  });

  const grupos = new Map();
  for (const linha of linhas) {
    const chave = `${linha.login}\u0000${linha.clienteId ?? ""}`;
    if (!grupos.has(chave)) grupos.set(chave, { login: linha.login, cliente: linha.clienteNome, pendentes: [], chamadas: [], ultima: 0 });
    const grupo = grupos.get(chave);
    if (linha.ferramenta === ANOTAR) {
      for (const pendente of grupo.pendentes) if (linha.quando - pendente.quando <= JANELA_MS) pendente.anotada = true;
      grupo.pendentes = [];
      continue;
    }
    const item = { quando: linha.quando, hora: hora(linha.quando), ferramenta: linha.ferramenta, resumo: resumoDaChamada(linha.ferramenta, linha.argumentos), ok: linha.ok, erro: linha.erro ?? null, anotada: false };
    if (DA_PROPOSTA.has(linha.ferramenta)) item.proposta = true;
    else grupo.pendentes.push(item);
    if (linha.quando >= inicio) {
      grupo.chamadas.push(item);
      grupo.ultima = linha.quando.getTime();
    }
  }

  return [...grupos.values()]
    .filter((grupo) => grupo.chamadas.length > 0)
    .sort((a, b) => b.ultima - a.ultima)
    .map((grupo) => ({
      login: grupo.login,
      cliente: grupo.cliente,
      total: grupo.chamadas.length,
      semAnotacao: grupo.chamadas.filter((item) => !item.anotada && !item.proposta).length,
      chamadas: grupo.chamadas.map(({ quando, ...item }) => {
        void quando;
        return item;
      }),
    }));
}
