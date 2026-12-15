import { z } from "zod";

import { NOME_DO_CANAL, agendarFerias, cancelarFerias, lerFerias, pedirDesligamento } from "@/lib/ferias/banco";
import { resumoDasFerias } from "@/lib/ferias/lista";
import { diaEmSP, diasEntre, estadoDasFerias, validarFerias } from "@/lib/ferias/regras";
import { config } from "@/lib/integracoes/config";
import { ErroDeFerramenta } from "@/lib/riseAi/ferramentas/erro";

import { CONFIRMO, ESCRITA, LEITURA, exigir, exigirOk, previa } from "./doisPassos.js";
import { dataIso } from "./lojaIntegradaMarketing.js";

/**
 * As Ferias da loja pelo MCP (pedido do dono em 15/12/2026: ler se o modo ferias / sob consulta esta ligado em cada
 * canal, ligar, desligar e agendar inicio e fim, "seguir o padrao das outras ferramentas de escrita do Rise"). Cada canal
 * e independente (ML e LI com as proprias datas, Opcao 1 do dono no mesmo dia), entao toda escrita pede o canal.
 *
 * Como as acoes da tela, nada aqui fala com o Mercado Livre nem com a Loja Integrada: so grava a decisao em
 * `ConfigCanal.ferias`, e quem aplica e desfaz nos canais e a rotina do worker (a cada 5 min). Escrita em DOIS PASSOS
 * (`doisPassos.js`); o registro de atividades e o do servidor (`mcp.agendarFerias`, so com confirmo). Acesso: o da tela
 * (tela.canaisDeVenda.ferias: ver para ler, editar para gravar).
 */

const RECURSO = "tela.canaisDeVenda.ferias";
const CANAIS = { mercadoLivre: "ml", lojaIntegrada: "li" };
const CANAL = z.enum(["mercadoLivre", "lojaIntegrada"]).describe('"mercadoLivre" ou "lojaIntegrada": as férias de cada canal são independentes');
const DATA = z.string().trim().min(1).max(20);

const dataBr = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : null);
const agoraDo = (contexto) => contexto?.mcp?.agora ?? Date.now();

const SITUACAO = {
  nenhuma: "Sem férias",
  agendada: "Agendadas",
  ligada: "Ligadas",
  saindo: "Desligando (a rotina está desfazendo)",
  encerrada: "Encerradas",
};

const MODOS = {
  prazo: "O Rise ajusta o prazo de disponibilidade dos anúncios todo dia, para a venda vencer no dia da volta",
  modoFerias: "Modo férias do próprio Mercado Livre: o dono liga e desliga no painel do ML; o Rise só lembra pelo Telegram",
};

function travaDo(canal) {
  return canal === "ml" ? Boolean(config.travas.mlPublicacao) : Boolean(config.travas.liEscrita);
}

/** "hoje" ou DD/MM/AAAA (ou AAAA-MM-DD) -> AAAA-MM-DD. */
function diaDe(texto, agora) {
  return /^hoje$/i.test(String(texto ?? "").trim()) ? diaEmSP(agora) : dataIso(texto);
}

function canalDoArgumento(canal) {
  const curto = CANAIS[canal];
  if (!curto) throw new ErroDeFerramenta('Informe o canal: "mercadoLivre" ou "lojaIntegrada".');
  return curto;
}

function retratoDoCanal(canal, resumo) {
  const { ferias, estado } = resumo;
  const base = {
    canal: NOME_DO_CANAL[canal],
    situacao: SITUACAO[estado] ?? estado,
    estado,
    ultimoDiaDePostagem: dataBr(ferias?.ultimoDiaDePostagem),
    volta: dataBr(ferias?.volta),
    ligamEm: estado === "agendada" ? `${dataBr(ferias.ultimoDiaDePostagem)} às 00:00` : null,
    dias: ferias?.ultimoDiaDePostagem && ferias?.volta ? diasEntre(ferias.ultimoDiaDePostagem, ferias.volta) : null,
    agendadoEm: ferias?.agendadoEm ?? null,
    desligamentoPedidoEm: ferias?.desligarPedidoEm ?? null,
    encerradoEm: ferias?.encerradoEm ?? null,
    escritaNoCanalLiberada: travaDo(canal),
  };
  if (canal === "ml") {
    return {
      ...base,
      modo: ferias?.modo ?? null,
      oQueFaz: ferias?.modo ? MODOS[ferias.modo] : null,
      prazoDeHoje: resumo.prazoDeHoje || null,
      anunciosNaLista: resumo.total,
      anunciosComPrazo: resumo.comPrazo,
      falhas: resumo.falhas,
      ...(estado === "ligada" && ferias?.modo === "modoFerias" ? { lembrete: "O modo férias do ML é ligado pelo dono no painel do Mercado Livre." } : {}),
    };
  }
  return {
    ...base,
    oQueFaz: ferias ? "Produtos com estoque ficam \"sob consulta\" na Loja Integrada (sem compra) até a volta" : null,
    produtosNaLista: resumo.total,
    produtosBloqueados: resumo.bloqueados,
    falhas: resumo.falhas,
  };
}

export async function lerFeriasDaLoja(_argumentos, contexto) {
  exigir(contexto?.pode, RECURSO, "ver", "ver as férias da loja (tela Canais de Venda › Férias)");
  const agora = agoraDo(contexto);
  const resumo = await resumoDasFerias({ agora });
  return {
    hoje: dataBr(diaEmSP(agora)),
    mercadoLivre: retratoDoCanal("ml", resumo.ml),
    lojaIntegrada: retratoDoCanal("li", resumo.li),
    shopee: { canal: "Shopee", situacao: "Ainda não integrada ao Rise" },
    tela: "/canais-de-venda/ferias",
  };
}

export async function agendarFeriasDaLoja(argumentos, contexto) {
  exigir(contexto?.pode, RECURSO, "editar", "agendar as férias da loja (precisa editar Canais de Venda › Férias)");
  const canal = canalDoArgumento(argumentos.canal);
  const nome = NOME_DO_CANAL[canal];
  const agora = agoraDo(contexto);
  const hoje = diaEmSP(agora);
  const ultimoDiaDePostagem = diaDe(argumentos.ultimoDiaDePostagem, agora);
  const volta = diaDe(argumentos.volta, agora);
  if (ultimoDiaDePostagem < hoje) throw new ErroDeFerramenta(`O dia em que as férias ligam (${dataBr(ultimoDiaDePostagem)}) já passou. Use "hoje" ou uma data futura.`);
  if (canal !== "ml" && argumentos.modo) throw new ErroDeFerramenta("O modo é só do Mercado Livre; na Loja Integrada as férias deixam os produtos sob consulta.");
  const modo = canal === "ml" ? (argumentos.modo ?? "prazo") : undefined;

  const conferidas = validarFerias({ ultimoDiaDePostagem, volta, hoje, teto: canal === "ml" ? undefined : null });
  if (!conferidas.ok) throw new ErroDeFerramenta(conferidas.erro);
  const antes = await lerFerias(canal);
  const estadoAntes = estadoDasFerias(antes, agora);
  if (estadoAntes === "ligada" || estadoAntes === "saindo") {
    throw new ErroDeFerramenta(`As férias do ${nome} estão ${estadoAntes === "ligada" ? "ligadas" : "sendo desligadas"}: desligue (e espere a rotina terminar) antes de agendar de novo.`);
  }

  const ligamHoje = ultimoDiaDePostagem === hoje;
  const conteudo = {
    canal: nome,
    ultimoDiaDePostagem: dataBr(ultimoDiaDePostagem),
    volta: dataBr(volta),
    dias: diasEntre(ultimoDiaDePostagem, volta),
    ...(modo ? { modo, oQueFaz: MODOS[modo] } : { oQueFaz: "Produtos com estoque ficam \"sob consulta\" na Loja Integrada (sem compra) até a volta" }),
    situacaoDepois: ligamHoje
      ? "Ligam AGORA: o Rise começa a aplicar no canal em até 5 minutos."
      : `Agendadas: ligam sozinhas em ${dataBr(ultimoDiaDePostagem)} às 00:00 e desligam em ${dataBr(volta)} às 00:00.`,
    ...(estadoAntes === "agendada"
      ? { substitui: `O agendamento de ${dataBr(antes.ultimoDiaDePostagem)} a ${dataBr(antes.volta)} deste canal é trocado por este.` }
      : {}),
    outroCanal: `As férias do ${NOME_DO_CANAL[canal === "ml" ? "li" : "ml"]} não mudam (cada canal é independente).`,
    ...(travaDo(canal) || modo === "modoFerias"
      ? {}
      : { aviso: `A escrita no ${nome} está travada neste servidor: a rotina não conseguirá aplicar até a trava abrir.` }),
  };
  if (!argumentos.confirmo) return previa(conteudo);
  exigirOk(await agendarFerias(canal, { ultimoDiaDePostagem, volta, modo }, { agora }));
  return { gravado: true, ...conteudo };
}

export async function desligarFeriasDaLoja(argumentos, contexto) {
  exigir(contexto?.pode, RECURSO, "editar", "desligar as férias da loja (precisa editar Canais de Venda › Férias)");
  const canal = canalDoArgumento(argumentos.canal);
  const nome = NOME_DO_CANAL[canal];
  const agora = agoraDo(contexto);
  const ferias = await lerFerias(canal);
  const estado = estadoDasFerias(ferias, agora);
  if (estado === "nenhuma" || estado === "encerrada") throw new ErroDeFerramenta(`Não há férias agendadas nem ligadas no ${nome}.`);
  if (estado === "saindo") throw new ErroDeFerramenta(`As férias do ${nome} já estão sendo desligadas: a rotina está desfazendo no canal.`);

  const conteudo =
    estado === "agendada"
      ? {
          canal: nome,
          acao: "Cancelar o agendamento",
          ultimoDiaDePostagem: dataBr(ferias.ultimoDiaDePostagem),
          volta: dataBr(ferias.volta),
          situacaoDepois: "Sem férias: nada foi aplicado no canal ainda, então nada precisa ser desfeito.",
        }
      : {
          canal: nome,
          acao: "Desligar agora",
          ultimoDiaDePostagem: dataBr(ferias.ultimoDiaDePostagem),
          volta: dataBr(ferias.volta),
          situacaoDepois:
            canal === "ml"
              ? "Desligando: o Rise devolve o prazo de cada anúncio nas próximas voltas da rotina (a cada 5 minutos)."
              : "Desligando: o Rise libera as compras dos produtos nas próximas voltas da rotina (a cada 5 minutos).",
          ...(canal === "ml" && ferias.modo === "modoFerias" ? { lembrete: "O modo férias do Mercado Livre continua ligado: o dono desliga no painel do ML." } : {}),
        };
  if (!argumentos.confirmo) return previa(conteudo);
  if (estado === "agendada") await cancelarFerias(canal);
  else exigirOk(await pedirDesligamento(canal, { agora }));
  return { gravado: true, ...conteudo };
}

export const FERRAMENTAS_DE_FERIAS = [
  {
    nome: "lerFerias",
    descricao:
      "Lê as férias da loja em cada canal (independentes): no Mercado Livre o prazo de disponibilidade ajustado pelo Rise ou o modo férias do ML; na Loja Integrada os produtos sob consulta. Traz a situação (sem férias, agendadas, ligadas, desligando, encerradas), as datas, quantos anúncios/produtos estão com as férias aplicadas e as falhas. Shopee ainda não é integrada.",
    esquema: z.object({}),
    anotacoes: LEITURA,
    executar: lerFeriasDaLoja,
  },
  {
    nome: "agendarFerias",
    descricao:
      "Agenda (ou liga hoje) as férias de UM canal, em dois passos: sem confirmo devolve a prévia; com confirmo: true grava. As férias ligam às 00:00 do ultimoDiaDePostagem (\"ligar em 19/12\" = 19/12) e desligam às 00:00 do dia da volta. No Mercado Livre escolha o modo (\"prazo\", o padrão, ou \"modoFerias\") e o período tem no máximo 60 dias. Troca um agendamento que ainda não ligou; com as férias do canal ligadas, desligue antes.",
    esquema: z.object({
      canal: CANAL,
      ultimoDiaDePostagem: DATA.describe('Dia em que as férias LIGAM (00:00), o último dia de postagem: "hoje" ou DD/MM/AAAA'),
      volta: DATA.describe("Dia em que volta a postar e as férias DESLIGAM (00:00): DD/MM/AAAA"),
      modo: z.enum(["prazo", "modoFerias"]).optional().describe('Só no Mercado Livre: "prazo" (o Rise ajusta o prazo dos anúncios, padrão) ou "modoFerias" (o dono liga o modo férias no painel do ML)'),
      confirmo: CONFIRMO,
    }),
    anotacoes: ESCRITA,
    executar: agendarFeriasDaLoja,
  },
  {
    nome: "desligarFerias",
    descricao:
      "Desliga as férias de UM canal, em dois passos: sem confirmo devolve a prévia; com confirmo: true grava. Agendadas que ainda não ligaram são canceladas; ligadas são desligadas agora (a rotina do Rise desfaz no canal em poucos minutos). Use só quando a pessoa pedir.",
    esquema: z.object({ canal: CANAL, confirmo: CONFIRMO }),
    anotacoes: ESCRITA,
    executar: desligarFeriasDaLoja,
  },
];
