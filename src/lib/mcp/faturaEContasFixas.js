import { z } from "zod";

import { lerConfigDoAPagar } from "@/lib/financeiro/pagar/banco";
import { ajustarFatura as ajustar, devolverContaAFatura, excluirAjusteDaFatura, tirarContaDaFatura } from "@/lib/financeiro/pagar/faturaAcoes";
import { conferirModelo, contasQueSairiam, listarModelos, mudarSituacaoDoModelo, salvarModelo } from "@/lib/financeiro/pagar/modelos";
import { SITUACOES_DO_MODELO, mesesDoModelo, vencimentoDoModelo } from "@/lib/financeiro/pagar/modelosRegras";
import { hojeEmSaoPaulo } from "@/lib/propostas/regras";

import { CARTAO, acharCartao, chave, naoAchou } from "./cartoes.js";
import { CONTA, SO_REGISTRA, TEXTO, acharCategoria, acharConta, contaFixaParaMostrar, dinheiro, exigirNivel, falhar, fornecedorDaConta, identificacao, livre, recusarEscondido } from "./contasAPagar.js";
import { CONFIRMO, ESCRITA, exigirOk, previa } from "./doisPassos.js";

/** A fatura do cartao e as contas fixas pelo MCP: as mesmas funcoes e o mesmo acesso da tela, em dois passos. */

// ---- A fatura ----

const ACOES_DA_FATURA = {
  ajuste: (conta, dados, quem, opcoes) => ajustar(conta.id, dados, quem, opcoes),
  excluirAjuste: (conta, _, __, opcoes) => excluirAjusteDaFatura(conta.id, opcoes),
  tirar: (conta, _, __, opcoes) => tirarContaDaFatura(conta.id, opcoes),
  devolver: (conta, _, __, opcoes) => devolverContaAFatura(conta.id, opcoes),
};
const NA_PROPRIA_FATURA = new Set(["ajuste", "excluirAjuste"]);

export async function ajustarFatura({ acao, conta, descricao, valor, categoria, confirmo }, { pode, usuario }) {
  exigirNivel(pode, "editar", "mudar a fatura do cartão");
  recusarEscondido(descricao);
  const atual = await acharConta(conta);
  const daCategoria = categoria ? await acharCategoria(categoria, { paraConta: true }) : null;
  const dados = { descricao, valor, categoriaId: daCategoria?.id };
  const { conta: depois, fatura } = exigirOk(await ACOES_DA_FATURA[acao](atual, dados, usuario, { simular: !confirmo }));
  const resumo = {
    acao,
    ...identificacao(depois),
    ...(NA_PROPRIA_FATURA.has(acao) ? {} : { situacao: depois.situacao.texto, vencimento: depois.vencimento }),
    ...(acao === "ajuste" && { ajuste: { descricao: livre(descricao), ...dinheiro("valor", valor) } }),
    ...(acao === "excluirAjuste" && { ajusteExcluido: { descricao: livre(atual.descricao), ...dinheiro("valor", Number(atual.valor)) } }),
    faturaDepois: { conta: fatura.codigo, mesDaFatura: fatura.mesDaFatura, ...dinheiro("valor", fatura.valor), situacao: fatura.situacao.texto },
    registro: SO_REGISTRA,
  };
  if (!confirmo) return previa(resumo);
  // Para o registro de atividades: a conta e a fatura dela.
  return { gravado: true, ...resumo, codigos: [...new Set([depois.codigo, fatura.codigo])] };
}

// ---- As contas fixas ----

const SITUACOES = Object.fromEntries(Object.entries(SITUACOES_DO_MODELO).map(([situacao, nome]) => [nome.toLowerCase(), situacao]));

async function acharContaFixa(referencia) {
  const todas = await listarModelos();
  const achadas = todas.filter((modelo) => modelo.id === referencia || chave(modelo.nome) === chave(referencia));
  if (achadas.length > 1) falhar(`Há ${achadas.length} contas fixas com o nome ${referencia}: mande o id, que vem em lerConfiguracaoDoAPagar.`);
  return achadas[0] ?? naoAchou("Conta fixa", referencia, todas);
}

async function mudarSituacao(atual, situacao, confirmo, usuario) {
  const nova = SITUACOES[situacao];
  if (atual.status === nova) falhar(`A conta fixa já está ${situacao}.`);
  const sai = nova !== "ATIVO";
  const resumo = {
    contaFixa: livre(atual.nome),
    antes: { situacao: SITUACOES_DO_MODELO[atual.status] },
    depois: { situacao: SITUACOES_DO_MODELO[nova] },
    ...(sai && { contasQueSaem: await contasQueSairiam(atual.id) }),
    efeito: sai ? "As contas futuras ainda não pagas saem; as vencidas, as pagas e as editadas à mão ficam." : "As contas dos próximos meses voltam.",
    registro: SO_REGISTRA,
  };
  if (!confirmo) return previa(resumo);
  const { canceladas, criadas } = exigirOk(await mudarSituacaoDoModelo(atual.id, nova, usuario));
  return { gravado: true, ...resumo, contasQueSairam: canceladas, contasCriadas: criadas };
}

/** So o que veio, com os ids. Trocar quem recebe solta o outro jeito de dizer isso; sair do cartao solta a forma. */
async function mudancasDaFixa({ fornecedor, credor, categoria, cartao, ...dados }, pode) {
  const cadastrado = fornecedor ? await fornecedorDaConta(fornecedor, pode) : null;
  return {
    ...dados,
    ...(cadastrado && { fornecedorId: cadastrado.id }),
    ...(credor && { fornecedorId: null, nomeDoCredor: credor }),
    ...(categoria && { categoriaId: (await acharCategoria(categoria)).id }),
    ...(cartao && { cartaoId: (await acharCartao(cartao)).id }),
    ...(cartao === null && { cartaoId: null, forma: dados.forma ?? null }),
  };
}

export async function salvarContaFixa({ contaFixa, situacao, confirmo, ...dados }, { pode, usuario }) {
  exigirNivel(pode, "editar", "mudar as contas fixas");
  recusarEscondido(dados.nome, dados.credor, dados.forma);
  if (dados.fornecedor && dados.credor) falhar("Informe o fornecedor cadastrado ou o nome de quem recebe, não os dois.");
  const atual = contaFixa ? await acharContaFixa(contaFixa) : null;
  if (situacao) {
    if (!atual) falhar("Informe a conta fixa.");
    if (Object.values(dados).some((valor) => valor !== undefined)) falhar("Mude a situação num pedido separado dos outros dados.");
    return mudarSituacao(atual, situacao, confirmo, usuario);
  }

  const pedido = { id: atual?.id, ...(await mudancasDaFixa(dados, pode)) };
  const { dados: gravaria } = exigirOk(await conferirModelo(pedido));
  const nomeDaCategoria = dados.categoria ? (await acharCategoria(dados.categoria)).nome : atual?.categoria;
  const nomeDoCartao = gravaria.cartaoId ? (dados.cartao ? (await acharCartao(dados.cartao)).nome : atual?.cartao) : null;
  const depois = contaFixaParaMostrar({ ...gravaria, categoria: nomeDaCategoria, cartao: nomeDoCartao });
  const antes = atual && contaFixaParaMostrar(atual);
  const mudados = Object.keys(depois).filter((campo) => !antes || antes[campo] !== depois[campo]);
  if (!mudados.length) falhar("Nada a mudar: a conta fixa já está assim.");
  const lado = (conta) => conta && Object.fromEntries(mudados.map((campo) => [campo, conta[campo]]));
  const { desde } = await lerConfigDoAPagar();
  const vencimentos = desde ? mesesDoModelo(hojeEmSaoPaulo()).map((mes) => vencimentoDoModelo(mes, gravaria.dia)).filter((dia) => dia >= desde) : [];
  const avisos = [
    atual?.status === "ATIVO" && "As contas ainda não pagas deste mês em diante acompanham a mudança, menos as editadas à mão.",
    !desde && "A data de corte está vazia: nenhuma conta nasce até ela ser preenchida (configurarContasAPagar, desde).",
    !gravaria.valorFixo && "O valor é uma estimativa: cada conta pede a confirmação antes de pagar.",
  ].filter(Boolean);
  const resumo = { contaFixa: livre(atual?.nome ?? gravaria.nome), antes: lado(antes), depois: lado(depois), ...(!atual && { contasQueNascem: vencimentos }), ...(avisos.length && { aviso: avisos.join(" ") }), registro: SO_REGISTRA };
  if (!confirmo) return previa(resumo);
  const { criadas, mudadas } = exigirOk(await salvarModelo(pedido, usuario));
  return { gravado: true, ...resumo, contasCriadas: criadas, contasMudadas: mudadas };
}

// ---- As ferramentas ----

export const FERRAMENTAS_DA_FATURA_E_FIXAS = [
  {
    nome: "salvarContaFixa",
    descricao: `A conta que se paga todo mês (internet, aluguel, contador): cria, muda, ou troca a situação. Ativa, o Rise cria sozinho as contas dos próximos 3 meses. Para mudar, mande contaFixa e só o que muda. Pausar ou encerrar tira as contas futuras ainda não pagas (a prévia diz quantas), e ativa as traz de volta. ${SO_REGISTRA} Dois passos: sem confirmo devolve a prévia; com confirmo: true grava.`,
    esquema: z.object({
      contaFixa: TEXTO(200).min(1).optional().describe("A que vai mudar, pelo nome ou id (veja em lerConfiguracaoDoAPagar); vazio = criar"),
      nome: TEXTO(200).min(1).optional().describe("O nome (novo). Obrigatório ao criar"),
      fornecedor: TEXTO(160).optional().describe("Fornecedor do cadastro (nome ou CNPJ)"),
      credor: TEXTO(200).optional().describe("Nome de quem recebe, quando não há cadastro"),
      categoria: TEXTO(100).min(1).optional().describe("Categoria de despesa, pelo nome. Obrigatória ao criar"),
      dia: z.number().int().optional().describe("Dia do vencimento, 1 a 31 (no mês curto vale o último dia). Obrigatório ao criar"),
      valor: z.number().optional().describe("Em reais. Obrigatório ao criar"),
      valorFixo: z.boolean().optional().describe("Padrão true; false = varia todo mês (luz, água): a conta nasce com o valor a confirmar"),
      forma: TEXTO(100).optional().describe("Ex.: Boleto, Pix"),
      cartao: CARTAO.nullable().optional().describe("Paga no cartão, pelo nome; null tira do cartão"),
      situacao: z.enum(Object.keys(SITUACOES)).optional().describe("Sozinha, sem os outros dados"),
      confirmo: CONFIRMO,
    }),
    anotacoes: ESCRITA,
    executar: salvarContaFixa,
  },
  {
    nome: "ajustarFatura",
    descricao: `Acerta a fatura do cartão no Rise para bater com a do banco. acao: "ajuste" lança anuidade, IOF ou estorno (valor negativo abate) na fatura; "excluirAjuste" apaga um ajuste; "tirar" tira uma compra da fatura, e ela volta a ser paga sozinha; "devolver" a põe de volta. Fatura paga não muda. ${SO_REGISTRA} Dois passos: sem confirmo mostra como a fatura fica; com confirmo: true grava.`,
    esquema: z.object({
      acao: z.enum(Object.keys(ACOES_DA_FATURA)),
      conta: CONTA.describe("Em ajuste, a fatura; nas outras, a compra ou o ajuste (CP-0012, veja comprasDaFatura em lerContaAPagar)"),
      descricao: TEXTO(120).optional().describe("Só no ajuste, obrigatória"),
      valor: z.number().optional().describe("Só no ajuste, em reais; negativo abate"),
      categoria: TEXTO(100).optional().describe("Só no ajuste, pelo nome; padrão: taxas"),
      confirmo: CONFIRMO,
    }),
    anotacoes: ESCRITA,
    executar: ajustarFatura,
  },
];
