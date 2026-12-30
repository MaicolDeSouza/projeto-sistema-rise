import "dotenv/config";
import v8 from "node:v8";

/**
 * O processo que VARRE. Quem o sobe e o supervisor (scripts/worker.js), que o
 * religa quando cai — nao rode este arquivo direto, rode `npm run worker`.
 *
 * Reescrito em 16/09/2026. O desenho, e o defeito que cada parte fecha:
 *
 * UM WORKER POR VEZ, garantido pelo Postgres (pg_try_advisory_lock numa conexao
 * propria). A trava morre junto com a conexao, entao processo morto nunca a deixa
 * presa. Antes, dois workers subiam sem se ver — um laco de shell de uma sessao
 * antiga religou um worker enquanto outro rodava, e os dois disputaram a fila.
 *
 * ATE `COLETA_PARALELO` VARREDURAS AO MESMO TEMPO (5), cada uma numa loja. O
 * job e pego de forma atomica (fila.pegarProximoJob).
 *
 * SINAL DE VIDA POR RELOGIO, e nao por andamento: a cada SINAL_MS o worker marca
 * a si mesmo e a cada job seu. Loja lenta nao parece worker morto, e worker morto
 * aparece em dois minutos.
 *
 * VIGIA DE VARREDURA PARADA: sem abrir pagina ha SEM_ATIVIDADE_MS, a varredura e
 * cancelada e volta a fila. E a rede de seguranca para o que nenhum teto previu —
 * a leitura do corpo sem teto de tempo prendeu o worker assim, para sempre.
 *
 * ENCERRAR NAO GASTA TENTATIVA: o job volta a fila como estava, e o lote aberto e
 * gravado antes de sair (coletar.js).
 *
 * RETOMADA: a data de inicio da varredura fica no job. A tentativa seguinte — depois
 * de queda, encerramento ou recolhimento — nao reabre os produtos que os lotes ja
 * gravaram desde entao: continua de onde parou (com lote de 10, perde ate 9).
 *
 * ERRO FATAL (excecao fora de qualquer try, como o assert interno do undici que
 * derrubou o worker na Casa da Robotica) devolve os jobs e sai com codigo 1; o
 * supervisor religa.
 */

const { register } = await import("node:module");
const { pathToFileURL } = await import("node:url");
register(new URL("./resolver-alias.js", import.meta.url), pathToFileURL("./"));

const os = await import("node:os");
const { randomUUID } = await import("node:crypto");
const { existsSync, rmSync } = await import("node:fs");
const { default: pg } = await import("pg");

const { prisma } = await import("../src/lib/db.js");
const { varrerFonte } = await import("../src/lib/coleta/coletar.js");
const { coletaPausada } = await import("../src/lib/coleta/controle.js");
const { ultimaRespostaDe } = await import("../src/lib/coleta/buscar.js");
const fila = await import("../src/lib/coleta/fila.js");
const { tirarFotoMensal } = await import("../src/lib/coleta/fotos.js");
const { limparTemporariosAntigos } = await import("../src/lib/arquivos.js");
const { limparAtividadesAntigas } = await import("../src/lib/atividades/banco.js");
const { servidorEhWindows } = await import("../src/lib/copiaLocal.js");
const { rodarSincronizacaoDeEstoque } = await import("../src/lib/riseAi/estoqueAutomatico.js");
const { conferirRotinaSemanal } = await import("../src/lib/relatorios/rotina.js");
const { relerConcorrentesML } = await import("../src/lib/canaisDeVenda/ml/relerCatalogo.js");
const { ativarAnunciosAguardandoEstoque } = await import("../src/lib/canaisDeVenda/ml/aguardandoEstoque.js");
const { relerEstadosML } = await import("../src/lib/canaisDeVenda/ml/relerEstadoML.js");
const { relerMonitorLI } = await import("../src/lib/canaisDeVenda/li/monitor.js");
const { rodarPromocoes } = await import("../src/lib/promocoes/rotina.js");
const { rodarFerias, FERIAS_MS } = await import("../src/lib/ferias/rotina.js");
const { rodarEspelhoDasPromocoes } = await import("../src/lib/promocoes/espelhoML.js");
const { rodarAvisosDoTelegram, AVISOS_TELEGRAM_MS } = await import("../src/lib/telegram/avisos.js");
const { registrarRotina, registrarMemoria } = await import("../src/lib/saude/registro.js");
const { rodarLeituraDePedidos, processarNotificacoes } = await import("../src/lib/pedidos/leitura.js");
const { rodarEmailsDaNota } = await import("../src/lib/conferencia/emailDaNota.js");
const { guardarNotasDoBling } = await import("../src/lib/pedidos/notaGuardada.js");
const { recalcularPecasDosPedidosAbertos } = await import("../src/lib/pedidos/banco.js");
const { lerComprasDoML } = await import("../src/lib/compras/mercadoLivre/compras.js");
const { deveLerAgora: deveLerNotas, lerNotasDaSefaz } = await import("../src/lib/compras/sefaz/leitura.js");
const { rodarContasFixas } = await import("../src/lib/financeiro/pagar/modelos.js");
const { diaDaRotina } = await import("../src/lib/financeiro/pagar/modelosRegras.js");
const { ligarSozinhas: ligarNotasDeCompra } = await import("../src/lib/compras/sefaz/banco.js");
const { rodarRastreioDasCompras } = await import("../src/lib/compras/rastreioJT/banco.js");
const { lerReclamacoesML } = await import("../src/lib/pedidos/reclamacoesML.js");
const { rodarAtendimentoML, ATENDIMENTO_ML_MS } = await import("../src/lib/atendimentoML/perguntas.js");
const { vencerPropostas } = await import("../src/lib/propostas/banco.js");
const { rodarRastreioDosEnvios } = await import("../src/lib/frete/rastreio.js");
const { lerEGravarSaldo } = await import("../src/lib/frete/saldo.js");

/// Os avisos do Telegram (Rise AI, Entrega C1): a cada minuto, so o worker normal. A rotina nao faz nada com o bot
/// desligado, sem token ou sem ninguem vinculado, e nunca lanca. Desde 19/11/2026 roda num relogio PROPRIO
/// (`ligarRelogioDosAvisos`, ligado na partida), e nao dentro da volta: o monitor da LI segurava a volta ~8 min e o
/// aviso do 130506 saiu 7 min atrasado.
const { ligarRelogioDosAvisos } = await import("../src/lib/telegram/relogio.js");
let relogioDosAvisos = null;
/// O bot do Telegram ESCUTANDO (Atendimento do ML, 24/11/2026): o worker le as atualizacoes em espera longa, num relogio
/// proprio. So na VPS (`RISE_PRODUCAO`): o PC e uma copia do banco, e dois leitores do mesmo bot se atropelam e roubam as
/// mensagens um do outro. `TELEGRAM_ESCUTAR=1` liga no PC, para testar com um bot de teste.
const { rodarEntradaDoTelegram, clienteDoBotCadastrado, ENTRADA_DO_TELEGRAM_MS } = await import("../src/lib/telegram/entrada.js");
const ESCUTAR_O_TELEGRAM = Boolean(process.env.RISE_PRODUCAO) || process.env.TELEGRAM_ESCUTAR === "1";
/// Sem token cadastrado, ou com o Telegram fora do ar, a rodada espera isto antes de tentar de novo (nao gira em falso).
const PAUSA_DA_ENTRADA_MS = 10 * 1000;
let relogioDaEntrada = null;
/// O que o bot faz com um clique ou um texto de quem pode responder: hoje, so as perguntas do Atendimento do ML.
const { avisarPerguntasNovas, atualizarAvisoFechado, criarTratadoresDoAtendimento } = await import("../src/lib/atendimentoML/telegram.js");
const tratadoresDoTelegram = criarTratadoresDoAtendimento();

/// A batida do healthchecks.io (HEALTHCHECKS_WORKER_URL, opcional): a pane do proprio worker nao tem como avisar pelo
/// Telegram, entao quem avisa e o e-mail do healthchecks quando a batida para. So o worker normal.
const PING_HEALTHCHECKS_MS = 5 * 60 * 1000;
let healthchecksBatidoEm = 0;

/// Os concorrentes do ML pelo catalogo (spec 2026-10-21): conferido de hora em hora, roda de verdade uma vez por dia de
/// Sao Paulo (`relerConcorrentesML` decide). So LEITURA do ML. So o worker normal.
const RELER_CONCORRENTES_ML_MS = 60 * 60 * 1000;
let concorrentesRelidosEm = 0;
/// Os pedidos de venda (04/11/2026, spec 5.2): a cada 5 min le o que mudou no ML, na LI e no Bling desde o cursor de
/// cada origem. So LEITURA. So o worker normal: o do PC grava no banco da VPS e nao pode se passar por ele.
const LER_PEDIDOS_MS = 5 * 60 * 1000;
let pedidosLidosEm = 0;
/// As compras que a conta da loja faz no Mercado Livre (11/11/2026, spec 2026-11-11-compras-do-mercado-livre): a cada 30
/// min viram pedidos de compra do fornecedor "ML". So LEITURA no ML; no Bling, so o deposito Virtual. So o worker normal.
const LER_COMPRAS_ML_MS = 30 * 60 * 1000;
/// Reclamacoes do Mercado Livre (20/11/2026): a cada 15 min; a mediacao aberta tira a venda do faturamento e avisa.
const LER_RECLAMACOES_ML_MS = 15 * 60 * 1000;
let reclamacoesMLLidasEm = 0;
/// As perguntas dos anuncios do ML (24/11/2026, Atendimento do ML): a notificacao traz a pergunta em segundos (fila
/// abaixo); esta rotina, a cada 5 min, e a rede de seguranca e fecha a que foi respondida pelo app do ML. So LEITURA.
let atendimentoMLLidoEm = 0;
let comprasMLLidasEm = 0;
/// O rastreio dos envios comprados pelo Rise (modulo de frete, fase 2): a cada 15 min, como na spec (sem webhook).
const RASTREIO_DOS_ENVIOS_MS = 15 * 60 * 1000;
let enviosRastreadosEm = 0;
/// O rastreio da J&T nos pedidos de compra (23/11/2026, PacoteVicio): confere a cada 30 min quem venceu; cada pedido e
/// lido a cada 6 h. So LEITURA. Sem PACOTEVICIO_API_KEY nao consulta nada.
const RASTREIO_DAS_COMPRAS_MS = 30 * 60 * 1000;
let comprasRastreadasEm = 0;
const SALDO_DO_FRETE_MS = 60 * 60 * 1000;
let saldoDoFreteLidoEm = 0;
/// Propostas para cliente (12/11/2026): a aberta com a validade vencida vira Vencida. A lista tambem vence ao abrir; o
/// worker cobre o "!" e os numeros dos filtros de quem nao abriu a lista.
const VENCE_PROPOSTAS_MS = 60 * 60 * 1000;
let propostasVencidasEm = 0;
/// Anuncios do ML publicados sem estoque (pausados, `aguardandoEstoque`): de hora em hora o worker os ativa quando o ML
/// ja mostra estoque (Opcao 2 do dono em 24/10/2026). Escreve no ML (passa pelas travas). So o worker normal.
const ATIVA_AGUARDANDO_ESTOQUE_MS = 60 * 60 * 1000;
let aguardandoEstoqueEm = 0;
/// O intervalo dos canais (pedido do dono em 25/10/2026: 15 min enquanto ha poucos produtos; se pesar, volta a 60): o
/// estoque do Bling, o estado no ML e a Loja Integrada rodam juntos, nesta ordem, para o ML e a LI serem comparados com um
/// saldo do Bling de segundos antes (com o Bling de hora em hora, uma venda acenderia o "!" de estoque a toa).
/// `MONITOR_CANAIS_MINUTOS` no .env muda sem deploy (de 5 a 1440; fora disso, 15); reiniciar o worker.
const MINUTOS_DOS_CANAIS = (() => {
  const minutos = Number.parseInt(process.env.MONITOR_CANAIS_MINUTOS ?? "", 10);
  return Number.isFinite(minutos) && minutos >= 5 && minutos <= 1440 ? minutos : 15;
})();
const INTERVALO_DOS_CANAIS_MS = MINUTOS_DOS_CANAIS * 60 * 1000;

/// O estado no ML (pausado, em revisao, inativo...) dos anuncios que o Rise publicou: relido a cada INTERVALO_DOS_CANAIS_MS (opcao 1 do
/// dono em 24/10/2026; os 1.007 antigos da conta ficam de fora). So LEITURA do ML. So o worker normal.
const RELER_ESTADO_ML_MS = INTERVALO_DOS_CANAIS_MS;
let estadoMLRelidoEm = 0;
/// A Loja Integrada comparada com o Rise e o estoque com o Bling (opcao 1 do dono em 25/10/2026): a cada INTERVALO_DOS_CANAIS_MS, uma
/// rotina separada da do ML (se uma falha, a outra segue). So LEITURA da LI. So o worker normal.
const RELER_MONITOR_LI_MS = INTERVALO_DOS_CANAIS_MS;
let monitorLIRelidoEm = 0;
let monitorLIEmCurso = false;
// As notas de compra (26/12/2026): uma leitura da SEFAZ por dia, depois das 4h. A cada 10 min so se olha se esta na hora.
const CONFERIR_NOTAS_MS = 10 * 60 * 1000;
const LER_NOTAS_MS = 24 * 60 * 60 * 1000;
let notasConferidasEm = 0;
let notasEmCurso = false;
/// As contas fixas do Contas a pagar: uma vez por dia, a partir das 6h de Sao Paulo. SEM `await`, como o monitorLI. So o worker normal.
const CONTAS_FIXAS_MS = 24 * 60 * 60 * 1000;
let contasFixasDoDia = null;
let contasFixasEmCurso = false;
/// O espelho das promocoes do ML (Central de promocoes): ~1 GET por anuncio Conferido, minutos por rodada. SEM `await` e uma por vez,
/// como o monitorLI (deploy 168: rotina que leva minutos nao entra com `await` no laco).
const ESPELHO_PROMOCOES_MS = INTERVALO_DOS_CANAIS_MS;
let espelhoPromocoesRelidoEm = 0;
let espelhoPromocoesEmCurso = false;

/// O e-mail da nota fiscal ao cliente (conferencia de vendas, entrega 3a): as vendas conferidas de Bling e Loja Integrada com a nota
/// autorizada e o e-mail sem resolver, a cada 5 min. SEM `await` e uma por vez (baixa PDF e XML e fala com o SMTP: nao pode segurar o laco).
const EMAIL_DA_NOTA_MS = 5 * 60 * 1000;
let emailDaNotaRodadoEm = 0;
let emailDaNotaEmCurso = false;

/// O XML das notas do Bling guardado no Rise (28/12/2026), a cada 10 min. SEM `await` e uma por vez: baixa arquivo da internet.
const NOTAS_DO_BLING_MS = 10 * 60 * 1000;
let notasDoBlingEm = 0;
let notasDoBlingEmCurso = false;

/// A Central de promocoes (04/12/2026): aplica a AGENDADA que chegou, devolve a que passou do fim e confere uma vez por dia
/// as encerradas. A cada 5 min, SEM `await` e uma por vez como o monitorLI: uma volta com muitas promocoes fala com o Bling
/// (3 req/s) e com a LI, e nao pode segurar o laco (regra do deploy 168). So o worker normal.
const PROMOCOES_MS = 5 * 60 * 1000;
let promocoesRodadaEm = 0;
let promocoesEmCurso = false;

/// As Ferias da loja (06/12/2026): entre as duas datas agendadas, poe o prazo do dia nos anuncios do Mercado Livre e
/// bloqueia as compras na Loja Integrada; na volta (ou no "Desligar agora") desfaz. A cada 5 min, SEM `await` e uma por
/// vez: a rodada do 1o dia troca centenas de anuncios e leva minutos (regra do deploy 168). So o worker normal.
let feriasRodadaEm = 0;
let feriasEmCurso = false;

/// A rodada semanal (todo sabado 00:00, horario de Sao Paulo) e o relatorio dela: conferida a cada minuto, o que e barato
/// (uma consulta). `RELATORIO_SEMANAL=false` desliga. So o worker normal, o da VPS.
const CONFERE_ROTINA_SEMANAL_MS = 60 * 1000;
let rotinaSemanalConferidaEm = 0;

/// De quanto em quanto tempo se confere se a foto mensal e devida. A foto e uma por
/// mes, entao a conferencia e barata; a hora so evita consultar o banco a cada volta.
const CONFERE_FOTO_MS = 60 * 60 * 1000;
let fotoConferidaEm = 0;

/// Linha de memoria no log, de hora em hora e no fim de cada varredura. O worker da VPS caiu 6 vezes por falta de heap
/// na rodada de 20/10/2026 e nenhuma linha mostrava a memoria subindo: so o "heap out of memory" do Node.
const REGISTRA_MEMORIA_MS = 60 * 60 * 1000;
let memoriaRegistradaEm = 0;

/// De quanto em quanto tempo se apaga o que sobrou em dados/temporarios (pastas de cadastro abandonado, com mais de 24 h;
/// pedido do dono em 10/10/2026). Antes so se limpava quando alguem enviava foto ou documento, e sem envio o lixo ficava no
/// disco da VPS. A primeira volta do worker ja limpa (`0`), que cobre o que sobrou de antes de ele ligar.
const LIMPA_TEMPORARIOS_MS = 60 * 60 * 1000;
let temporariosLimposEm = 0;

/// O registro de atividades guarda 12 meses (spec 2026-12-06): uma vez por dia sai o que passou disso. A primeira volta ja
/// limpa (`0`), como a dos temporarios.
const LIMPA_ATIVIDADES_MS = 24 * 60 * 60 * 1000;
let atividadesLimpasEm = 0;

/// De quanto em quanto tempo o worker le o estoque do Bling e o grava no Rise (pedido do dono em 11/10/2026, para o Rise AI
/// responder estoque com um numero recente). So LEITURA do Bling; `ESTOQUE_AUTOMATICO_BLING=false` desliga.
/// A primeira volta ja le (`0`): um deploy ou um reinicio nao deixa o numero velho.
const SINCRONIZA_ESTOQUE_MS = INTERVALO_DOS_CANAIS_MS;
let estoqueSincronizadoEm = 0;

/// Codigo de saida quando ja ha outro worker no ar. O supervisor nao religa.
const SAIDA_OUTRO_WORKER = 3;
/// Codigo de saida do encerramento pedido por `npm run worker:parar`. O supervisor
/// tambem sai, em vez de religar.
const SAIDA_PARADO = 4;
/// Configuracao que nao adianta tentar de novo (modos que se contradizem, ou o do PC apontado para o banco errado).
/// O supervisor tambem sai, em vez de religar.
const SAIDA_CONFIGURACAO = 5;
/// O worker do PC varreu tudo o que era dele e saiu de proposito (COLETA_PC_SAIR=1, o padrao do `npm run worker:pc`).
/// O supervisor sai junto, em vez de religar.
const SAIDA_CONCLUIDO = 6;

/// Pedido de parada: um arquivo, criado por scripts/parar-worker.js. E o jeito de
/// encerrar do jeito certo sem Ctrl+C — no Windows, matar o processo nao da ao
/// worker a chance de devolver os jobs.
const PEDIDO_DE_PARADA = new URL("../dados/worker.parar", import.meta.url);

/// Volta do laco principal quando nao ha vaga nem job: recolher largados,
/// enfileirar vencidas, pegar job.
const VOLTA_MS = 5 * 1000;

/// Quanto se espera a varredura cancelada terminar sozinha (gravando o lote
/// aberto) antes de da-la por presa.
const GRACA_MS = 60 * 1000;

const WORKER_ID = randomUUID();
const PARALELO = fila.paraleloConfigurado();
/// So estas fontes (COLETA_FONTES), ou todas.
const FONTES = fila.fontesConfiguradas();
/// Worker do PC (COLETA_SO_PC=1): so as fontes marcadas `varridaNoPc`, gravando no banco da VPS por um tunel.
const SO_NO_PC = fila.soNoPcConfigurado();
/// O worker do PC termina sozinho quando nao ha mais job aberto das fontes dele. Sem isto ele ficaria esperando, como o
/// da VPS; `npm run worker:pc -- --ficar` desliga.
const SAIR_AO_ACABAR = SO_NO_PC && process.env.COLETA_PC_SAIR === "1";
/// So esta fonte (o "Varrer agora" da linha, no Rise do PC, que roda `worker-pc.js --fonte=<id>`). Sem ela, o worker do
/// PC poe na fila todas as marcadas, como no `npm run worker:pc` do terminal.
const FONTE_DO_PC = SO_NO_PC ? String(process.env.COLETA_PC_FONTE ?? "").trim() || null : null;

/** Hostname que a varredura visita: o dominio da fonte, com ou sem protocolo. */
function hostnameDa(fonte) {
  try {
    const endereco = /^https?:\/\//i.test(fonte.dominio) ? fonte.dominio : `https://${fonte.dominio}`;
    return new URL(endereco).hostname;
  } catch {
    return fonte.dominio;
  }
}

/** @type {Map<string, {controle: AbortController, estado: object, fonteNome: string}>} */
const emCurso = new Map();

let encerrando = false;
/// Varredura que nao terminou nem depois de cancelada: a promessa segue viva e
/// pode escrever no banco. O processo precisa sair para mata-la.
let precisaReiniciar = false;
let trava = null;
let acordar = () => {};

const hora = () => new Date().toLocaleTimeString("pt-BR");
const log = (texto) => console.log(`[${hora()}] ${texto}`);
/// "heap 412 MB de 2048 MB · rss 530 MB". O teto e o que o Node vai respeitar (NODE_OPTIONS ou o deduzido do limite
/// do conteiner): e contra ele que se le o heap.
const memoriaEmUso = () => {
  const { heapUsed, rss } = process.memoryUsage();
  const mb = (bytes) => Math.round(bytes / 1024 / 1024);
  return `heap ${mb(heapUsed)} MB de ${mb(v8.getHeapStatistics().heap_size_limit)} MB · rss ${mb(rss)} MB`;
};
const logErro = (texto) => console.error(`[${hora()}] ${texto}`);
const dormir = (ms) => new Promise((resolver) => setTimeout(resolver, ms));
const mensagem = (erro) => String(erro?.message ?? erro);

/**
 * Roda uma rotina do worker normal e grava o resultado para a Saude do Rise (`RotinaDoWorker`). Quem lanca continua
 * lancando (o `try` da volta trata, como antes); so passa por aqui o worker normal, porque o do PC grava no banco da VPS
 * e nao pode se passar por ele.
 */
async function rodarRotina(id, intervaloMs, rotina) {
  const inicio = Date.now();
  let retorno;
  try {
    retorno = await rotina();
  } catch (erro) {
    await registrarRotina(id, { motivo: "erro", erro: mensagem(erro) }, { inicio, intervaloMs, agora: Date.now() });
    throw erro;
  }
  await registrarRotina(id, retorno, { inicio, intervaloMs, agora: Date.now() });
  return retorno;
}

// ---------------------------------------------------------------------------
// Trava: um worker por vez
// ---------------------------------------------------------------------------

async function obterTrava() {
  const cliente = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await cliente.connect();
  const { rows } = await cliente.query("SELECT pg_try_advisory_lock($1) AS ok", [
    fila.travaDoWorker(FONTES, SO_NO_PC),
  ]);
  if (!rows[0].ok) {
    await cliente.end();
    return null;
  }
  // Conexao da trava caiu = trava perdida: outro worker pode subir. Sair e o
  // unico jeito de nao haver dois varrendo.
  cliente.on("error", (erro) => fatal(new Error(`conexao da trava caiu: ${mensagem(erro)}`)));
  cliente.on("end", () => {
    if (!encerrando) fatal(new Error("conexao da trava foi encerrada"));
  });
  return cliente;
}

// ---------------------------------------------------------------------------
// Uma varredura
// ---------------------------------------------------------------------------

async function concluir(job, fonte, resultado) {
  const eraMeu = await fila.encerrarJob(job.id, WORKER_ID, {
    status: resultado.erro ? "FALHOU" : "CONCLUIDO",
    erro: resultado.erro ?? null,
    payload: { ...job.payload, ...resultado },
  });
  if (!eraMeu) {
    log(`${fonte.nome}: terminou, mas o job ja nao era deste worker — nada gravado na fila`);
    return;
  }

  await prisma.fonteColeta.update({
    where: { id: fonte.id },
    data: {
      ultimaVarreduraEm: new Date(),
      proximaVarreduraEm: null,
      /*
        SO ESCREVE QUANDO A VARREDURA PROVOU O TOTAL. Espalhar o resultado inteiro
        gravaria `null` na varredura que nao conseguiu medir o catalogo, APAGANDO
        um numero bom da semana passada. Nao saber quantos sao nao e saber que sao
        zero.
      */
      ...(typeof resultado.produtosNoSite === "number"
        ? {
            produtosNoSite: resultado.produtosNoSite,
            produtosNoSiteParcial: resultado.produtosNoSiteParcial ?? false,
          }
        : {}),
    },
  });

  // Na via de arquivo o `total` e a contagem de ARQUIVOS: "X/Y produtos" nao
  // quereria dizer nada.
  const viaArquivo = resultado.contagem !== undefined;
  const quanto = viaArquivo
    ? `${resultado.produtos} produto(s)`
    : `${resultado.produtos} produto(s) em ${resultado.visitas ?? 0} pagina(s)`;
  log(
    `${fonte.nome}: ${resultado.erro ? "FALHOU" : "concluida"} · ${quanto}` +
      (resultado.gravacao
        ? ` · ${resultado.gravacao.novos} novo(s), ${resultado.gravacao.precosMudaram} mudanca(s) de preco`
        : "") +
      (resultado.erro ? ` · ${resultado.erro}` : "") +
      ` · ${memoriaEmUso()}`,
  );
}

/**
 * O que fazer com o job quando a varredura nao terminou por conta propria.
 *
 * O payload devolvido e o ATUAL (com `inicioDaColeta`), e nao o do momento em que
 * o job foi pego: e a data de inicio que permite a proxima tentativa retomar.
 */
async function interromper(job, fonteNome, motivo, erro, payloadAtual = job.payload) {
  if (motivo?.tipo === "posse-perdida") {
    log(`${fonteNome}: o job deixou de ser deste worker — varredura abandonada`);
    return;
  }

  if (motivo?.tipo === "encerrando" || motivo?.tipo === "pausa") {
    await fila.encerrarJob(job.id, WORKER_ID, {
      status: "PENDENTE",
      erro: motivo?.tipo === "pausa"
        ? "varredura pausada pelo operador; continua ao retomar"
        : "worker encerrado no meio da varredura; recomeca na proxima partida",
      proximaTentativaEm: new Date(),
      devolverTentativa: true,
      payload: { ...payloadAtual, total: 0, feitas: 0 },
    });
    log(`${fonteNome}: devolvida a fila (${motivo?.tipo === "pausa" ? "pausada" : "worker encerrando"})`);
    return;
  }

  // Parada pelo vigia ou erro da propria varredura: gasta a tentativa.
  const texto = motivo?.tipo === "parada" ? motivo.mensagem : mensagem(erro);
  const esgotou = job.tentativas >= job.maxTentativas;
  await fila.encerrarJob(job.id, WORKER_ID, {
    status: esgotou ? "FALHOU" : "PENDENTE",
    erro: texto,
    proximaTentativaEm: new Date(Date.now() + fila.esperaAposFalhaMs(job.tentativas)),
    payload: { ...payloadAtual, total: 0, feitas: 0 },
  });
  const fonteId = job.fonteId ?? job.payload?.fonteId;
  if (esgotou && fonteId) await fila.adiarFonte(fonteId);

  logErro(
    `${fonteNome}: ${texto} · ` +
      (esgotou
        ? `tentativas esgotadas (${job.tentativas}/${job.maxTentativas}); fonte adiada`
        : `tenta de novo em ${fila.esperaAposFalhaMs(job.tentativas) / 60000} min`),
  );
}

async function executar(job) {
  const fonteNome = job.payload?.fonteNome ?? job.id;
  const controle = new AbortController();
  const estado = { payload: { ...job.payload }, ultimaAtividade: Date.now() };
  emCurso.set(job.id, { controle, estado, fonteNome });
  // Job pego no instante em que o encerramento comecou (a consulta ja estava em
  // voo): nasce cancelado e volta a fila, em vez de segurar a saida por uma
  // varredura inteira.
  if (encerrando) controle.abort({ tipo: "encerrando" });

  try {
    const fonte = await prisma.fonteColeta.findUnique({
      where: { id: job.fonteId ?? job.payload?.fonteId },
    });
    if (!fonte) {
      await fila.encerrarJob(job.id, WORKER_ID, { status: "FALHOU", erro: "Fonte nao existe mais." });
      return;
    }

    estado.hostname = hostnameDa(fonte);

    /*
      RETOMADA: a data de inicio da varredura mora no job e sobrevive a queda,
      ao encerramento e ao recolhimento. Tentativa nova de um job que ja tinha
      comecado continua de onde os lotes pararam; job novo (ou velho demais)
      comeca agora. Gravada ja, antes de colher: uma queda no primeiro minuto
      tambem precisa dela.
    */
    const anterior = Date.parse(job.payload?.inicioDaColeta ?? "");
    const retomando = Number.isFinite(anterior) && Date.now() - anterior < fila.RETOMADA_VALE_MS;
    const inicioDaVarredura = retomando ? new Date(anterior) : new Date();
    estado.payload = {
      ...estado.payload,
      inicioDaColeta: inicioDaVarredura.toISOString(),
      retomados: 0,
      segundosPorProduto: null,
    };
    await fila.sinalDoJob(job.id, WORKER_ID, estado.payload);

    log(
      `${fonte.nome}: ${retomando ? "retomando" : "varrendo"} (${fonte.dominio}) · ` +
        `tentativa ${job.tentativas}/${job.maxTentativas}`,
    );

    // O andamento so vai para a MEMORIA; quem grava e o relogio do sinal de vida.
    // Gravar a cada pagina eram milhares de escritas so para mover uma barra.
    const varredura = varrerFonte(
      fonte,
      ({ total, feitas, visitadas, retomados = 0 }) => {
        const agora = Date.now();
        // Retomados: produtos ja gravados antes de uma interrupcao, contados sem
        // abrir a pagina (a colheita informa quantos).
        const novos = feitas - retomados;

        // SEGUNDOS POR PRODUTO, medidos entre o primeiro e o ultimo produto NOVO
        // desta passada: a descoberta (catalogo, sitemap) e os retomados, que nao
        // custam visita, nao entram na conta.
        if (novos >= 1 && !estado.primeiroNovoEm) estado.primeiroNovoEm = agora;
        const segundosPorProduto =
          novos >= 2 ? (agora - estado.primeiroNovoEm) / 1000 / (novos - 1) : null;

        estado.payload = {
          ...estado.payload,
          total,
          feitas,
          visitadas: visitadas ?? estado.payload.visitadas ?? null,
          retomados,
          segundosPorProduto:
            segundosPorProduto === null ? null : Math.round(segundosPorProduto * 10) / 10,
        };
        estado.ultimaAtividade = agora;
      },
      {
        sinal: controle.signal,
        inicioDaVarredura: retomando ? inicioDaVarredura : null,
        enderecoUnico: job.payload?.endereco ?? null,
      },
    ).then(
      (resultado) => ({ resultado }),
      (erro) => ({ erro }),
    );

    const cancelado = new Promise((resolver) =>
      controle.signal.addEventListener("abort", () => resolver(null), { once: true }),
    );

    let desfecho = await Promise.race([varredura, cancelado]);
    if (desfecho === null) {
      // Cancelada: espera ela sair sozinha, gravando o lote aberto. Se nao sair,
      // esta presa num await que nenhum sinal alcanca.
      desfecho = await Promise.race([varredura, dormir(GRACA_MS).then(() => ({ presa: true }))]);
    }

    const motivo = controle.signal.aborted ? controle.signal.reason : null;

    if (desfecho.presa) {
      precisaReiniciar = true;
      await interromper(job, fonte.nome, motivo, new Error("varredura nao respondeu ao cancelamento"), estado.payload);
      logErro(`${fonte.nome}: varredura presa mesmo cancelada — o worker vai reiniciar`);
      return;
    }

    if (desfecho.erro || motivo) {
      await interromper(job, fonte.nome, motivo, desfecho.erro, estado.payload);
      return;
    }

    await concluir(job, fonte, desfecho.resultado);
  } catch (erro) {
    // Falha no banco ao encerrar: o job continua PROCESSANDO sem sinal e e
    // recolhido em dois minutos. Nada a fazer aqui alem de registrar.
    logErro(`${fonteNome}: erro ao encerrar o job: ${mensagem(erro)}`);
  } finally {
    emCurso.delete(job.id);
    acordar();
  }
}

// ---------------------------------------------------------------------------
// Relogios
// ---------------------------------------------------------------------------

/**
 * Sinal de vida do worker e dos jobs, e o vigia. Agendado DEPOIS de terminar
 * (setTimeout, nao setInterval): banco lento nao empilha sinais.
 */
async function sinalDeVida() {
  try {
    await fila.sinalDoWorker(WORKER_ID);

    if (coletaPausada()) {
      for (const { controle } of emCurso.values()) {
        if (!controle.signal.aborted) controle.abort({ tipo: "pausa" });
      }
    }

    for (const [jobId, { controle, estado, fonteNome }] of emCurso) {
      if (controle.signal.aborted) continue;

      const aindaMeu = await fila.sinalDoJob(jobId, WORKER_ID, estado.payload);
      if (!aindaMeu) {
        controle.abort({ tipo: "posse-perdida" });
        continue;
      }

      // Atividade = andamento em produtos OU qualquer resposta do site (catalogo,
      // sitemap, robots): fase de descoberta longa nao e varredura parada.
      const ultima = Math.max(estado.ultimaAtividade, ultimaRespostaDe(estado.hostname));
      const parada = Date.now() - ultima;
      if (parada > fila.SEM_ATIVIDADE_MS) {
        const minutos = Math.round(parada / 60000);
        logErro(`${fonteNome}: ${minutos} min sem resposta do site — cancelando`);
        controle.abort({ tipo: "parada", mensagem: `varredura parada: ${minutos} min sem resposta do site` });
      }
    }
  } catch (erro) {
    // Banco fora por instantes nao derruba nada: o sinal seguinte tenta de novo.
    logErro(`sinal de vida nao gravado: ${mensagem(erro)}`);
  }

  if (!encerrando) setTimeout(sinalDeVida, fila.SINAL_MS);
}

async function laco() {
  while (!encerrando) {
    try {
      if (!coletaPausada()) {
        for (const { fonteNome, desfecho } of await fila.recolherLargados({ fontes: FONTES, soNoPc: SO_NO_PC })) {
          log(`${fonteNome}: largada sem sinal — ${desfecho}`);
        }

        for (const fonteNome of await fila.fecharEsgotados({ fontes: FONTES, soNoPc: SO_NO_PC })) {
          logErro(`${fonteNome}: tentativas esgotadas — marcada como falha`);
        }

        // O operador inicia as varreduras manualmente. Nao ha ciclo automatico.
        while (!coletaPausada() && !encerrando && !precisaReiniciar && emCurso.size < PARALELO) {
          const job = await fila.pegarProximoJob(WORKER_ID, { fontes: FONTES, soNoPc: SO_NO_PC });
          if (!job) break;
          // Nao aguardado: as varreduras correm juntas. `executar` nunca rejeita.
          executar(job);
        }
      }

      // A memoria, em todo modo do worker (ver REGISTRA_MEMORIA_MS).
      if (Date.now() - memoriaRegistradaEm >= REGISTRA_MEMORIA_MS) {
        memoriaRegistradaEm = Date.now();
        log(`memoria: ${memoriaEmUso()} · ${emCurso.size} varredura(s) em curso`);
        if (!FONTES && !SO_NO_PC) {
          const mb = (bytes) => Math.round(bytes / 1024 / 1024);
          const { heapUsed, rss } = process.memoryUsage();
          await registrarMemoria({ heapMb: mb(heapUsed), limiteMb: mb(v8.getHeapStatistics().heap_size_limit), rssMb: mb(rss) });
        }
      }
      // Fora do `coletaPausada`: pausar a coleta nao pode custar a foto do mes. O
      // worker de teste (COLETA_FONTES) nao a tira, para nao gravar no banco de verdade. O do PC tambem nao: a foto
      // e do worker da VPS, que roda sempre.
      if (!FONTES && !SO_NO_PC && Date.now() - fotoConferidaEm >= CONFERE_FOTO_MS) {
        fotoConferidaEm = Date.now();
        const foto = await rodarRotina("fotoMensal", CONFERE_FOTO_MS, () => tirarFotoMensal());
        if (foto.tirou) {
          log(`foto mensal ${foto.mes}: ${foto.coleta} produto(s) de fornecedor/concorrente, ${foto.produtos} da loja`);
        }
      }
      // A rodada semanal e o relatorio. A abertura respeita a pausa da coleta (pausar nao pode ser desfeito por um relogio);
      // gerar o PDF de uma rodada ja aberta nao.
      if (!FONTES && !SO_NO_PC && process.env.RELATORIO_SEMANAL !== "false" && Date.now() - rotinaSemanalConferidaEm >= CONFERE_ROTINA_SEMANAL_MS) {
        rotinaSemanalConferidaEm = Date.now();
        const rotina = await rodarRotina("rotinaSemanal", CONFERE_ROTINA_SEMANAL_MS, async () => {
          const resultado = await conferirRotinaSemanal({ pausada: coletaPausada() });
          const falhou = (resultado.fechadas ?? []).find((fechada) => !fechada.ok);
          return falhou ? { ...resultado, ok: false, erro: `relatório ${falhou.semana}: ${falhou.erro}` } : resultado;
        });
        if (rotina.abertura?.aberta) log(`rodada semanal ${rotina.abertura.semana}: ${rotina.abertura.enfileiradas} de ${rotina.abertura.fontes} fonte(s) na fila`);
        for (const fechada of rotina.fechadas ?? []) log(`relatório semanal ${fechada.semana}: ${fechada.ok ? "gerado" : `falhou (${fechada.erro})`}`);
      }
      // Os temporarios do cadastro de produto (fora do `coletaPausada`, como a foto). So o worker normal: o de teste e o do PC
      // nao mexem na pasta de dados do site.
      if (!FONTES && !SO_NO_PC && Date.now() - temporariosLimposEm >= LIMPA_TEMPORARIOS_MS) {
        temporariosLimposEm = Date.now();
        const apagados = await rodarRotina("temporarios", LIMPA_TEMPORARIOS_MS, () => limparTemporariosAntigos());
        if (apagados > 0) log(`temporarios: ${apagados} pasta(s) de cadastro abandonado apagada(s)`);
      }
      // O registro de atividades com mais de 12 meses. So o worker normal (o do PC grava no banco da VPS e nao precisa).
      if (!FONTES && !SO_NO_PC && Date.now() - atividadesLimpasEm >= LIMPA_ATIVIDADES_MS) {
        atividadesLimpasEm = Date.now();
        const apagadas = await rodarRotina("atividades", LIMPA_ATIVIDADES_MS, () => limparAtividadesAntigas());
        if (apagadas > 0) log(`atividades: ${apagadas} linha(s) com mais de 12 meses apagada(s)`);
      }
      // O estoque do Bling (fora do `coletaPausada`, como a foto): so o worker normal. O de teste e o do PC nao mexem nos
      // produtos do banco da VPS. `rodarSincronizacaoDeEstoque` nunca lanca e nao faz nada com o Bling desconectado.
      if (!FONTES && !SO_NO_PC && Date.now() - estoqueSincronizadoEm >= SINCRONIZA_ESTOQUE_MS) {
        estoqueSincronizadoEm = Date.now();
        const estoque = await rodarRotina("estoqueBling", SINCRONIZA_ESTOQUE_MS, () => rodarSincronizacaoDeEstoque());
        if (estoque.rodou) {
          log(`estoque do Bling: ${estoque.atualizados} atualizados, ${estoque.semCodigoNoBling} sem codigo, ${estoque.falhas} falhas`);
          // Com o saldo novo, os pedidos abertos refazem o "Aguardando pecas" (08/11/2026); falha aqui nao derruba a volta.
          try {
            const pecas = await recalcularPecasDosPedidosAbertos();
            if (pecas.mudados > 0) log(`pecas dos pedidos abertos: ${pecas.mudados} de ${pecas.conferidos} mudaram`);
          } catch (erro) {
            logErro(`pecas dos pedidos abertos nao recalculadas: ${erro?.message ?? erro}`);
          }
        } else if (estoque.motivo === "erro") logErro(`estoque do Bling nao lido: ${estoque.erro}`);
        else log(`estoque do Bling nao lido: ${estoque.motivo}`);
      }
      // Os pedidos de venda (fora do `coletaPausada`): so o worker normal. Uma origem fora do ar nao para as outras, e a
      // rotina so lanca quando o banco cai (o `try` da volta trata).
      if (!FONTES && !SO_NO_PC && Date.now() - pedidosLidosEm >= LER_PEDIDOS_MS) {
        pedidosLidosEm = Date.now();
        const pedidos = await rodarRotina("pedidos", LER_PEDIDOS_MS, () => rodarLeituraDePedidos());
        if (pedidos.motivo === "erro") logErro(`pedidos de venda nao lidos: ${pedidos.erro}`);
        else if (pedidos.lidos > 0 || pedidos.erros > 0 || pedidos.reconferidos > 0) log(`pedidos de venda: ${pedidos.lidos} lido(s), ${pedidos.criados} novo(s), ${pedidos.reconferidos ?? 0} reconferido(s), ${pedidos.erros} falha(s)`);
        if (pedidos.reconferirErros?.length > 0) logErro(`pedidos de venda: reconferir falhou: ${pedidos.reconferirErros.join("; ")}`);
        if (pedidos.mercadoPagoConferidos > 0) log(`pedidos de venda: ${pedidos.mercadoPagoConferidos} conferido(s) no Mercado Pago`);
        if (pedidos.mercadoPagoErros?.length > 0) logErro(`pedidos de venda: Mercado Pago nao conferido: ${pedidos.mercadoPagoErros.join("; ")}`);
      }
      if (!FONTES && !SO_NO_PC && Date.now() - propostasVencidasEm >= VENCE_PROPOSTAS_MS) {
        propostasVencidasEm = Date.now();
        const vencidas = await rodarRotina("propostas", VENCE_PROPOSTAS_MS, async () => ({ ok: true, vencidas: await vencerPropostas() }));
        if (vencidas.vencidas > 0) log(`propostas para cliente: ${vencidas.vencidas} vencida(s)`);
      }
      if (!FONTES && !SO_NO_PC && Date.now() - comprasMLLidasEm >= LER_COMPRAS_ML_MS) {
        comprasMLLidasEm = Date.now();
        const compras = await rodarRotina("comprasML", LER_COMPRAS_ML_MS, () => lerComprasDoML());
        // So LEITURA do ML; falha vira linha vermelha na Saude e a proxima volta tenta de novo.
        if (Date.now() - reclamacoesMLLidasEm >= LER_RECLAMACOES_ML_MS) {
          reclamacoesMLLidasEm = Date.now();
          const reclamacoes = await rodarRotina("reclamacoesML", LER_RECLAMACOES_ML_MS, () => lerReclamacoesML());
          if (reclamacoes?.novas || reclamacoes?.atualizadas) log(`reclamações do ML: ${reclamacoes.novas} nova(s), ${reclamacoes.atualizadas} atualizada(s), ${reclamacoes.abertas} pedido(s) em mediação`);
        }
        if (compras.ok !== false) {
          // Depois da leitura, que junta a compra dividida: pedido com nota nao se junta. `ligarSozinhas` nunca lanca.
          const ligadas = await ligarNotasDeCompra();
          if (ligadas > 0) log(`notas de compra: ${ligadas} ligada(s) ao pedido`);
        }
        if (compras.ok === false) logErro(`compras do ML nao lidas: ${compras.erro}`);
        else if (compras.novas > 0 || compras.pendentes > 0 || compras.virtualPendentes > 0) log(`compras do ML: ${compras.lidas} lida(s), ${compras.novas} nova(s), ${compras.pendentes} sem produto, ${compras.virtualPendentes} sem Virtual`);
        for (const aviso of compras.avisos ?? []) log(`compras do ML: ${aviso}`);
      }
      // `rodarRastreioDosEnvios` nunca lanca pelo provedor: fora do ar devolve ok false e nenhum envio muda.
      if (!FONTES && !SO_NO_PC && Date.now() - enviosRastreadosEm >= RASTREIO_DOS_ENVIOS_MS) {
        enviosRastreadosEm = Date.now();
        const envios = await rodarRotina("envios", RASTREIO_DOS_ENVIOS_MS, () => rodarRastreioDosEnvios());
        if (envios.ok === false) logErro(`envios: rastreio nao lido: ${envios.erro}`);
        else if (envios.mudados > 0 || envios.expirados > 0) log(`envios: ${envios.mudados} mudaram de ${envios.consultados}, ${envios.avisados} aviso(s), ${envios.expirados} expirado(s)`);
      }
      // `rodarRastreioDasCompras` so lanca quando o banco cai; PacoteVicio fora do ar vira erro no pedido e nova tentativa.
      if (!FONTES && !SO_NO_PC && Date.now() - comprasRastreadasEm >= RASTREIO_DAS_COMPRAS_MS) {
        comprasRastreadasEm = Date.now();
        const jt = await rodarRotina("rastreioCompras", RASTREIO_DAS_COMPRAS_MS, () => rodarRastreioDasCompras());
        if (jt.teto) logErro("rastreio da J&T: teto do mes atingido; o botao do pedido ainda consulta");
        if (jt.consultados > 0) log(`rastreio da J&T: ${jt.consultados} consultado(s), ${jt.mudados} mudaram, ${jt.entregues} entregue(s), ${jt.problemas} com problema, ${jt.erros} falha(s)`);
      }
      // O saldo da carteira do Melhor Envio, de hora em hora (pedido do dono em 23/11/2026): abaixo do limite, a rotina do
      // Telegram manda o aviso com o botao "Adicionar saldo". Falha so vai ao log; o saldo gravado fica.
      if (!FONTES && !SO_NO_PC && Date.now() - saldoDoFreteLidoEm >= SALDO_DO_FRETE_MS) {
        saldoDoFreteLidoEm = Date.now();
        const lido = await lerEGravarSaldo();
        if (lido.ok && lido.baixoDesde) log(`frete: saldo do Melhor Envio R$${lido.saldo} abaixo do limite R$${lido.limite}`);
      }
      // `rodarAtendimentoML` nunca lanca: ML fora do ar vira linha vermelha na Saude e a proxima volta tenta de novo.
      if (!FONTES && !SO_NO_PC && Date.now() - atendimentoMLLidoEm >= ATENDIMENTO_ML_MS) {
        atendimentoMLLidoEm = Date.now();
        const atendimento = await rodarRotina("atendimentoML", ATENDIMENTO_ML_MS, () => rodarAtendimentoML());
        if (atendimento?.novas || atendimento?.fechadas) log(`perguntas do ML: ${atendimento.novas} nova(s), ${atendimento.fechadas} fechada(s) fora do Rise`);
        const mensagens = atendimento?.posVenda;
        if (mensagens?.novas || mensagens?.reabertas || mensagens?.fechadas) log(`mensagens do ML: ${mensagens.novas} nova(s), ${mensagens.reabertas} reaberta(s), ${mensagens.fechadas} respondida(s) fora do Rise`);
        // A pergunta respondida pelo app do ML perde os botoes no Telegram (`atualizarAvisoFechado` nunca lanca).
        for (const id of atendimento?.fechadasIds ?? []) await atualizarAvisoFechado(id);
      }
      // A fila dos webhooks (fase 2): a cada volta, para a venda nova aparecer em segundos e nao em ate 5 min. A linha
      // que falha conta tentativa e desiste na 5a; a rotina acima continua cobrindo o pedido.
      if (!FONTES && !SO_NO_PC) {
        const fila = await processarNotificacoes().catch((erro) => ({ processadas: 0, erros: 0, falhou: erro?.message ?? String(erro) }));
        if (fila.falhou) logErro(`fila dos webhooks nao lida: ${fila.falhou}`);
        else if (fila.processadas > 0 || fila.erros > 0) log(`webhooks de pedidos: ${fila.processadas} processada(s), ${fila.erros} falha(s)`);
      }
      // Os concorrentes do ML (fora do `coletaPausada`, como a foto): so o worker normal. `relerConcorrentesML` nunca lanca.
      if (!FONTES && !SO_NO_PC && Date.now() - concorrentesRelidosEm >= RELER_CONCORRENTES_ML_MS) {
        concorrentesRelidosEm = Date.now();
        const rodada = await rodarRotina("concorrentesML", RELER_CONCORRENTES_ML_MS, () => relerConcorrentesML());
        if (rodada.parou) logErro(`concorrentes do ML: rodada parada (${rodada.parou}); tenta de novo na proxima hora`);
        else if (rodada.rodou) log(`concorrentes do ML: ${rodada.produtos} produto(s), ${rodada.ok} ok, ${rodada.falhas} falha(s)`);
        else if (rodada.motivo === "erro") logErro(`concorrentes do ML nao lidos: ${rodada.erro}`);
      }
      // Anuncios do ML esperando estoque (fora do `coletaPausada`). `ativarAnunciosAguardandoEstoque` nunca lanca.
      if (!FONTES && !SO_NO_PC && Date.now() - aguardandoEstoqueEm >= ATIVA_AGUARDANDO_ESTOQUE_MS) {
        aguardandoEstoqueEm = Date.now();
        const espera = await rodarRotina("aguardandoEstoque", ATIVA_AGUARDANDO_ESTOQUE_MS, () => ativarAnunciosAguardandoEstoque());
        if (espera.parou) logErro(`anuncios do ML sem estoque: rodada parada (${espera.parou}); tenta de novo na proxima hora`);
        else if (espera.conferidos) log(`anuncios do ML sem estoque: ${espera.conferidos} conferido(s), ${espera.ativados} ativado(s), ${espera.falhas} falha(s)`);
      }
      // O estado dos anuncios do Rise no ML (fora do `coletaPausada`). `relerEstadosML` nunca lanca.
      if (!FONTES && !SO_NO_PC && Date.now() - estadoMLRelidoEm >= RELER_ESTADO_ML_MS) {
        estadoMLRelidoEm = Date.now();
        const estados = await rodarRotina("estadoML", RELER_ESTADO_ML_MS, () => relerEstadosML());
        if (estados.parou) logErro(`estado dos anuncios do ML: rodada parada (${estados.parou}); tenta de novo na proxima rodada`);
        else if (estados.conferidos) log(`estado dos anuncios do ML: ${estados.conferidos} conferido(s), ${estados.mudaram} mudaram, ${estados.falhas} falha(s)`);
        // O apto a faturar (11/11/2026), na mesma rodada: so aparece no log quando perguntou a alguem.
        const fatura = estados.faturamento;
        if (fatura?.parou) logErro(`faturamento dos anuncios do ML: parado (${fatura.parou})`);
        else if (fatura?.conferidos) log(`faturamento dos anuncios do ML: ${fatura.conferidos} conferido(s), ${fatura.mudaram} mudaram, ${fatura.falhas} falha(s)`);
      }
      // As notas da SEFAZ, SEM `await`: a fila pode levar minutos. So onde SEFAZ_NOTAS esta ligada (a VPS).
      if (!FONTES && !SO_NO_PC && !encerrando && !notasEmCurso && Date.now() - notasConferidasEm >= CONFERIR_NOTAS_MS) {
        notasConferidasEm = Date.now();
        notasEmCurso = true;
        deveLerNotas()
          .then(async (hora) => {
            if (!hora) return;
            const lidas = await rodarRotina("notasSefaz", LER_NOTAS_MS, () => lerNotasDaSefaz());
            if (lidas.erro) logErro(`notas de compra: ${lidas.erro}`);
            else log(`notas de compra: ${lidas.lidas} documento(s), ${lidas.notas} nota(s) nova(s), ${lidas.ligadas} ligada(s)`);
          })
          .catch((erro) => logErro(`notas de compra: ${mensagem(erro)}`))
          .finally(() => {
            notasEmCurso = false;
          });
      }
      // As contas fixas. `rodarContasFixas` nunca lanca, e repetir no mesmo dia (worker reiniciado) nao cria nada.
      const diaDasFixas = FONTES || SO_NO_PC || encerrando || contasFixasEmCurso ? null : diaDaRotina(new Date(), contasFixasDoDia);
      if (diaDasFixas) {
        contasFixasDoDia = diaDasFixas;
        contasFixasEmCurso = true;
        rodarRotina("contasFixas", CONTAS_FIXAS_MS, () => rodarContasFixas())
          .then(({ criadas, falhas }) => {
            if (criadas || falhas) log(`contas fixas: ${criadas} conta(s) criada(s), ${falhas} falha(s)`);
          })
          .catch((erro) => logErro(`contas fixas: ${mensagem(erro)}`))
          .finally(() => {
            contasFixasEmCurso = false;
          });
      }
      // A Loja Integrada x Rise x Bling (fora do `coletaPausada`). `relerMonitorLI` nunca lanca.
      if (!FONTES && !SO_NO_PC && !encerrando && !monitorLIEmCurso && Date.now() - monitorLIRelidoEm >= RELER_MONITOR_LI_MS) {
        // SEM `await` (02/12/2026): a rodada le um produto por vez com espera entre eles, e com 134 anuncios passou a
        // levar ~10 min a cada 15. Esperando por ela, o laco ficava parado 2/3 do tempo: os pedidos (5 min) so eram
        // lidos a cada 15, a "Rodada semanal" parecia parada (aviso diario da Saude no Telegram) e a batida do
        // healthchecks atrasava. Uma rodada por vez: a seguinte so comeca depois de a anterior terminar.
        monitorLIRelidoEm = Date.now();
        monitorLIEmCurso = true;
        rodarRotina("monitorLI", RELER_MONITOR_LI_MS, () => relerMonitorLI())
          .then((loja) => {
            if (loja.parou) logErro(`loja integrada: rodada parada (${loja.parou}); tenta de novo na proxima rodada`);
            else if (loja.conferidos) log(`loja integrada: ${loja.conferidos} conferido(s), ${loja.mudaram} mudaram, ${loja.falhas} falha(s)`);
          })
          .catch((erro) => logErro(`loja integrada: ${mensagem(erro)}`))
          .finally(() => {
            monitorLIEmCurso = false;
          });
      }
      // O espelho das promocoes do ML (so leitura), fora do `coletaPausada`. `rodarEspelhoDasPromocoes` nunca lanca.
      if (!FONTES && !SO_NO_PC && !encerrando && !espelhoPromocoesEmCurso && Date.now() - espelhoPromocoesRelidoEm >= ESPELHO_PROMOCOES_MS) {
        espelhoPromocoesRelidoEm = Date.now();
        espelhoPromocoesEmCurso = true;
        rodarRotina("promocoesML", ESPELHO_PROMOCOES_MS, () => rodarEspelhoDasPromocoes())
          .then((espelho) => {
            if (espelho.parou) logErro(`promocoes do ML: rodada parada (${espelho.parou}); tenta de novo na proxima rodada`);
            else if (espelho.conferidos) log(`promocoes do ML: ${espelho.conferidos} conferido(s), ${espelho.mudaram} mudaram, ${espelho.falhas} falha(s), ${espelho.campanhas} campanha(s)`);
          })
          .catch((erro) => logErro(`promocoes do ML: ${mensagem(erro)}`))
          .finally(() => {
            espelhoPromocoesEmCurso = false;
          });
      }
      // O e-mail da nota (fora do `coletaPausada`). `rodarEmailsDaNota` nunca lanca.
      if (!FONTES && !SO_NO_PC && !encerrando && !emailDaNotaEmCurso && Date.now() - emailDaNotaRodadoEm >= EMAIL_DA_NOTA_MS) {
        emailDaNotaRodadoEm = Date.now();
        emailDaNotaEmCurso = true;
        rodarRotina("emailsDaNota", EMAIL_DA_NOTA_MS, async () => {
          const r = await rodarEmailsDaNota();
          return r.erros.length ? { ...r, aviso: `${r.erros.length} erro(s)` } : r;
        })
          .then((r) => {
            if (r.enviados || r.falhas) log(`e-mail da nota: ${r.enviados} enviado(s), ${r.falhas} falha(s)`);
            if (r.erros?.length) logErro(`e-mail da nota: ${r.erros.join("; ")}`);
          })
          .catch((erro) => logErro(`e-mail da nota: ${mensagem(erro)}`))
          .finally(() => {
            emailDaNotaEmCurso = false;
          });
      }
      // O XML das notas do Bling (fora do `coletaPausada`). `guardarNotasDoBling` nunca lanca.
      if (!FONTES && !SO_NO_PC && !encerrando && !notasDoBlingEmCurso && Date.now() - notasDoBlingEm >= NOTAS_DO_BLING_MS) {
        notasDoBlingEm = Date.now();
        notasDoBlingEmCurso = true;
        guardarNotasDoBling()
          .then((r) => {
            if (r.guardadas) log(`notas do Bling: ${r.guardadas} guardada(s)`);
            if (r.erros.length) logErro(`notas do Bling: ${r.erros.join("; ")}`);
          })
          .catch((erro) => logErro(`notas do Bling: ${mensagem(erro)}`))
          .finally(() => {
            notasDoBlingEmCurso = false;
          });
      }
      // A Central de promocoes (fora do `coletaPausada`). `rodarPromocoes` nunca lanca.
      if (!FONTES && !SO_NO_PC && !encerrando && !promocoesEmCurso && Date.now() - promocoesRodadaEm >= PROMOCOES_MS) {
        promocoesRodadaEm = Date.now();
        promocoesEmCurso = true;
        rodarRotina("promocoes", PROMOCOES_MS, () => rodarPromocoes())
          .then((promocoes) => {
            if (promocoes.motivo === "erro") logErro(`promocoes: ${promocoes.erro}`);
            else if (promocoes.aplicadas || promocoes.devolvidas || promocoes.falhas || promocoes.conferidas) {
              log(`promocoes: ${promocoes.aplicadas} aplicada(s), ${promocoes.devolvidas} devolvida(s), ${promocoes.conferidas} conferida(s), ${promocoes.falhas} falha(s)`);
            }
          })
          .catch((erro) => logErro(`promocoes: ${mensagem(erro)}`))
          .finally(() => {
            promocoesEmCurso = false;
          });
      }
      // As Ferias da loja (fora do `coletaPausada`). `rodarFerias` nunca lanca.
      if (!FONTES && !SO_NO_PC && !encerrando && !feriasEmCurso && Date.now() - feriasRodadaEm >= FERIAS_MS) {
        feriasRodadaEm = Date.now();
        feriasEmCurso = true;
        rodarRotina("ferias", FERIAS_MS, async () => {
          const r = await rodarFerias();
          const falhas = (r.ml?.falhas ?? 0) + (r.li?.falhas ?? 0);
          const travada = r.ml?.parou === "trava" || r.li?.parou === "trava";
          const aviso = [falhas ? `${falhas} falha(s)` : null, travada ? "escrita travada neste ambiente" : null].filter(Boolean).join("; ");
          return aviso ? { ...r, aviso } : r;
        })
          .then((r) => {
            if (r.motivo === "erro") logErro(`ferias: ${r.erro}`);
            else if (r.ml || r.li) {
              const doML = r.ml ? `ML ${r.ml.trocados ?? r.ml.devolvidos ?? 0} trocado(s), ${r.ml.falhas} falha(s)${r.ml.parou ? `, parou (${r.ml.parou})` : ""}` : null;
              const daLI = r.li ? `LI ${r.li.bloqueados ?? r.li.liberados ?? 0} trocado(s), ${r.li.falhas} falha(s)${r.li.parou ? `, parou (${r.li.parou})` : ""}` : null;
              log(`ferias (${r.estado}): ${[doML, daLI].filter(Boolean).join("; ")}`);
            }
          })
          .catch((erro) => logErro(`ferias: ${mensagem(erro)}`))
          .finally(() => {
            feriasEmCurso = false;
          });
      }
      if (!FONTES && !SO_NO_PC && process.env.HEALTHCHECKS_WORKER_URL && Date.now() - healthchecksBatidoEm >= PING_HEALTHCHECKS_MS) {
        healthchecksBatidoEm = Date.now();
        fetch(process.env.HEALTHCHECKS_WORKER_URL, { signal: AbortSignal.timeout(10000) }).catch(() => {});
      }
    } catch (erro) {
      logErro(`erro na volta do worker: ${mensagem(erro)}`);
    }

    // So o worker normal atende o pedido: o de teste (COLETA_FONTES) nao o consome.
    if (!FONTES && existsSync(PEDIDO_DE_PARADA)) {
      await sair(SAIDA_PARADO, "pedido de parada (npm run worker:parar)");
      return;
    }

    if (precisaReiniciar && emCurso.size === 0) {
      await sair(1, "reiniciando por varredura presa");
      return;
    }

    // Worker do PC: nada varrendo e nada na fila das fontes dele = acabou. Fonte que falhou com tentativa pendente
    // ainda conta como aberta, entao o worker espera a espera crescente passar e tenta de novo, como o da VPS.
    if (SAIR_AO_ACABAR && !encerrando && emCurso.size === 0 && !coletaPausada() && (await fila.jobsAbertosDoPc()) === 0) {
      await sair(SAIDA_CONCLUIDO, "todas as fontes marcadas para o PC foram varridas");
      return;
    }

    // Dorme ate a proxima volta OU ate uma varredura liberar vaga.
    await new Promise((resolver) => {
      const relogio = setTimeout(resolver, VOLTA_MS);
      acordar = () => {
        clearTimeout(relogio);
        resolver();
      };
    });
  }
}

// ---------------------------------------------------------------------------
// Partida e saida
// ---------------------------------------------------------------------------

let saindo = null;

/** Encerra do jeito certo: cancela, espera gravar, devolve a fila, solta a trava. */
function sair(codigo, motivo) {
  if (saindo) return saindo;
  encerrando = true;
  acordar();

  saindo = (async () => {
    log(`encerrando (${motivo})...`);
    // Rede de seguranca: nenhum encerramento passa disso.
    setTimeout(() => process.exit(codigo), GRACA_MS + 30 * 1000).unref();

    for (const { controle } of emCurso.values()) {
      if (!controle.signal.aborted) controle.abort({ tipo: "encerrando" });
    }
    while (emCurso.size > 0) await dormir(250);
    // A rodada de avisos em curso termina antes de o banco ser solto (senao gravaria "enviado" sem conexao).
    await relogioDosAvisos?.parar();
    await relogioDaEntrada?.parar();

    try {
      await fila.encerrarWorker(WORKER_ID);
    } catch {
      // Sem banco, o registro envelhece e a tela o da por fora em um minuto.
    }
    try {
      await trava?.end();
      await prisma.$disconnect();
    } catch {
      // Saindo de qualquer jeito.
    }
    log("worker encerrado.");
    process.exit(codigo);
  })();
  return saindo;
}

/**
 * Excecao que escapou de tudo. O estado do processo nao e mais confiavel: devolve
 * os jobs (gastando a tentativa — a causa pode ser a loja) e sai para o supervisor
 * religar.
 */
function fatal(erro) {
  if (saindo) return;
  logErro(`ERRO FATAL: ${erro?.stack ?? mensagem(erro)}`);
  saindo = (async () => {
    encerrando = true;
    setTimeout(() => process.exit(1), 10 * 1000).unref();
    for (const { controle } of emCurso.values()) controle.abort({ tipo: "fatal" });
    try {
      // Na ultima tentativa, o job FALHA e a fonte e adiada; antes, volta a fila.
      // Devolver todos como PENDENTE, como era, deixou jobs em "tentativa 4/3".
      const meus = await prisma.job.findMany({
        where: { workerId: WORKER_ID, status: "PROCESSANDO" },
      });
      for (const job of meus) {
        const esgotou = job.tentativas >= job.maxTentativas;
        await prisma.job.updateMany({
          where: { id: job.id, workerId: WORKER_ID, status: "PROCESSANDO" },
          data: {
            status: esgotou ? "FALHOU" : "PENDENTE",
            workerId: null,
            sinalEm: null,
            erro: `o worker caiu: ${mensagem(erro)}`.slice(0, 500),
            proximaTentativaEm: new Date(Date.now() + 60 * 1000),
          },
        });
        const fonteId = job.fonteId ?? job.payload?.fonteId;
        if (esgotou && fonteId) await fila.adiarFonte(fonteId);
      }
      await fila.encerrarWorker(WORKER_ID);
    } catch {
      // O recolhimento de largados cobre, em dois minutos.
    }
    process.exit(1);
  })();
}

// Supervisor morto fecha a saida do worker: a proxima escrita daria EPIPE e
// derrubaria o processo no meio do encerramento, sem devolver os jobs.
process.stdout.on("error", () => {});
process.stderr.on("error", () => {});

process.on("uncaughtException", fatal);
process.on("unhandledRejection", fatal);
for (const sinal of ["SIGINT", "SIGTERM", "SIGBREAK"]) {
  process.on(sinal, () => sair(0, `sinal ${sinal}`));
}
// O supervisor pede para encerrar por mensagem: no Windows, sinal entre processos
// mata sem aviso.
process.on("message", (mensagemRecebida) => {
  if (mensagemRecebida?.tipo === "encerrar") sair(0, "pedido do supervisor");
});
// Supervisor encerrado normalmente fecha o canal. Morto a forca, no Windows nao
// da tempo: o Node poe o filho num "job object" que o mata junto com o pai
// (medido em 16/09/2026, ate com filho sem canal nenhum). Ai os jobs ficam
// PROCESSANDO e o proximo worker os recolhe na partida.
process.on("disconnect", () => sair(0, "supervisor saiu"));

const contradicao = fila.modoInvalido(FONTES, SO_NO_PC);
if (contradicao) {
  logErro(contradicao);
  await prisma.$disconnect();
  process.exit(SAIDA_CONFIGURACAO);
}
if (SO_NO_PC) {
  // O worker do PC grava no banco da VPS. Apontado para o banco local (um servidor Windows), ele varreria para uma
  // copia que a proxima `copia:atualizar` apaga, e a VPS nunca veria o resultado. O tunel e aberto por
  // `npm run worker:pc`, que passa o endereco certo so a este processo.
  const [{ versao }] = await prisma.$queryRaw`SELECT version() AS versao`;
  // COLETA_PC_PERMITIR_BANCO_LOCAL=1 e SO para provar o caminho de "terminar sozinho" contra o banco local, onde nao ha
  // nada de verdade a perder. A imagem de producao (RISE_PRODUCAO=1) a ignora, como ignora COLETA_PERMITIR_REDE_LOCAL.
  const bancoLocalPermitidoNoTeste = process.env.COLETA_PC_PERMITIR_BANCO_LOCAL === "1" && !process.env.RISE_PRODUCAO;
  if (servidorEhWindows(versao) && !bancoLocalPermitidoNoTeste) {
    logErro(
      "COLETA_SO_PC esta apontado para um banco do Windows (a copia local). O worker do PC grava no banco da VPS: " +
        "use `npm run worker:pc`.",
    );
    await prisma.$disconnect();
    process.exit(SAIDA_CONFIGURACAO);
  }
}

trava = await obterTrava();
if (!trava) {
  const outro = await fila.workerNoAr();
  logErro(
    "ja ha um worker no ar" +
      (outro ? ` (pid ${outro.pid}, desde ${outro.iniciadoEm.toLocaleString("pt-BR")})` : "") +
      ". Este nao sobe.",
  );
  await prisma.$disconnect();
  process.exit(SAIDA_OUTRO_WORKER);
}

// Pedido de parada que sobrou de antes da partida nao vale para este worker.
if (!FONTES && existsSync(PEDIDO_DE_PARADA)) {
  rmSync(PEDIDO_DE_PARADA, { force: true });
  log("pedido de parada antigo descartado");
}

await fila.registrarWorker({
  id: WORKER_ID,
  pid: process.pid,
  maquina: os.hostname(),
  paralelo: PARALELO,
});

// Com a trava na mao, todo job em andamento e de um processo que morreu.
for (const { fonteNome, desfecho } of await fila.recolherLargados({ semSinalHaMs: 0, fontes: FONTES, soNoPc: SO_NO_PC })) {
  log(`${fonteNome}: largada pelo worker anterior — ${desfecho}`);
}

log(
  `worker no ar · pid ${process.pid} · ate ${PARALELO} varreduras em paralelo` +
    (FONTES ? ` · so as fontes ${FONTES.join(", ")}` : "") +
    (SO_NO_PC ? " · so as fontes marcadas para varrer no PC" : ""),
);
if (SO_NO_PC && process.env.COLETA_PC_SO_PEDIDOS === "1") {
  // Modo "pedidos" (o vigia do Rise do PC): o pedido ja esta na fila, criado pelo "Varrer pelo PC" da tela da VPS.
  // Enfileirar aqui poria TODAS as fontes marcadas, e o dono pediu uma.
  log("modo pedidos: so o que a VPS ja pos na fila");
} else if (SO_NO_PC) {
  // Quem roda `npm run worker:pc` (ou clica "Varrer agora" no Rise do PC) esta pedindo a varredura: nao precisa
  // clicar na tela da VPS.
  const { fontes, enfileiradas } = await fila.enfileirarFontesDoPc({ fonteId: FONTE_DO_PC });
  if (FONTE_DO_PC && fontes === 0) {
    // A copia do PC achava a fonte marcada, e a VPS nao: nada a varrer, e religar repetiria a recusa.
    logErro(
      `a fonte ${FONTE_DO_PC} nao existe na VPS, nao esta marcada "Varrer pelo PC" la, ou esta pausada. ` +
        "Confira na tela Fontes da VPS e atualize a copia do PC.",
    );
    await sair(SAIDA_CONFIGURACAO, "fonte pedida nao e do PC na VPS");
  }
  log(
    fontes === 0
      ? "nenhuma fonte ativa marcada para varrer pelo PC"
      : `${fontes} fonte(s) marcada(s) para o PC; ${enfileiradas} entrou(aram) na fila agora` +
          (enfileiradas < fontes ? " (as outras ja estavam na fila ou varrendo)" : ""),
  );
}
sinalDeVida();
// Os avisos do Telegram, no relogio proprio (fora do `coletaPausada`: pausar a coleta nao cala os avisos). So o worker
// normal: o do PC e o de teste (FONTES) nao mandam aviso.
if (!FONTES && !SO_NO_PC) {
  relogioDosAvisos = ligarRelogioDosAvisos({
    intervaloMs: AVISOS_TELEGRAM_MS,
    rodar: async () => {
      if (encerrando) return;
      const avisos = await rodarRotina("telegram", AVISOS_TELEGRAM_MS, () => rodarAvisosDoTelegram());
      if (avisos.mandados || avisos.falhas) log(`telegram: ${avisos.mandados} aviso(s) mandado(s), ${avisos.falhas} falha(s)`);
      else if (avisos.motivo === "erro") logErro("telegram: a rotina de avisos falhou (ver o log acima)");
      // As perguntas novas do ML, com os botoes (Atendimento do ML). Nunca lanca; sem bot ligado nao faz nada.
      const perguntas = await avisarPerguntasNovas();
      if (perguntas.mandados || perguntas.falhas) log(`telegram: ${perguntas.mandados} pergunta(s) do ML avisada(s), ${perguntas.falhas} falha(s)`);
    },
    aoErro: (erro) => logErro(`telegram: rodada nao registrada: ${mensagem(erro)}`),
  });
}
// A escuta do bot: cada rodada e uma espera longa no Telegram (volta na hora quando chega um clique ou uma mensagem).
if (!FONTES && !SO_NO_PC && ESCUTAR_O_TELEGRAM) {
  relogioDaEntrada = ligarRelogioDosAvisos({
    intervaloMs: ENTRADA_DO_TELEGRAM_MS,
    rodar: async () => {
      if (encerrando) return;
      const cliente = await clienteDoBotCadastrado();
      if (!cliente) return void (await dormir(PAUSA_DA_ENTRADA_MS));
      const entrada = await rodarEntradaDoTelegram({ cliente, tratadores: tratadoresDoTelegram });
      if (!entrada.ok) {
        logErro(`telegram: leitura do bot falhou: ${entrada.erro}`);
        await dormir(PAUSA_DA_ENTRADA_MS);
      } else if (entrada.erros) logErro(`telegram: ${entrada.erros} atualizacao(oes) do bot nao tratada(s) (ver o log acima)`);
    },
    aoErro: (erro) => logErro(`telegram: escuta do bot: ${mensagem(erro)}`),
  });
}
await laco();
