import { sessaoDeAcessos } from "@/lib/acessos/servidor";
import { prisma } from "@/lib/db";
import { Prisma } from "@/generated/prisma/client";

import { RETENCAO_DIAS, TIPOS, inicioDoDiaEmSP, limitarPar, marca } from "./regras";

const DIA = 24 * 60 * 60 * 1000;

// Quem fez: o login da requisicao (tela) ou o que o MCP ja autenticou. O nome vem do cadastro, copiado na hora.
async function quemFez(quem, db) {
  let login = quem?.login ?? null;
  let nome = quem?.nome ?? null;
  if (!login) {
    const sessao = await sessaoDeAcessos();
    login = sessao.login ?? "pc";
    nome = nome ?? sessao.usuario?.nome ?? null;
  }
  if (!nome && login !== "pc") {
    const usuario = await db.usuarioRise?.findUnique({ where: { login }, select: { nome: true } }).catch(() => null);
    nome = usuario?.nome ?? null;
  }
  return { login, nome: nome ?? login };
}

/**
 * Grava uma linha do registro. NUNCA lanca: o registro e um espelho, e falhar aqui nao pode derrubar nem atrasar o
 * trabalho da pessoa (spec, "O que seria um fracasso"). A falha vai so para o log do servidor.
 */
export async function registrarAtividade(linha, { db = prisma, quem = null } = {}) {
  try {
    const { login, nome } = await quemFez(quem, db);
    const alvo = linha.alvo ?? null;
    const marcaDoAlvo = alvo ? marca(alvo.tipo, alvo.codigo) : null;
    const relacionados = [...new Set([marcaDoAlvo, ...(linha.relacionados ?? [])].filter(Boolean))];
    const { antes, depois } = limitarPar(linha.antes, linha.depois);
    await db.atividade.create({
      data: {
        login,
        nome,
        origem: linha.origem ?? "tela",
        acao: String(linha.acao),
        resultado: linha.resultado ?? "ok",
        mensagem: linha.mensagem ? String(linha.mensagem).slice(0, 500) : null,
        alvoTipo: alvo?.tipo ?? null,
        alvoId: alvo?.id ? String(alvo.id) : null,
        alvoCodigo: alvo?.codigo ? String(alvo.codigo) : null,
        relacionados,
        resumo: String(linha.resumo ?? linha.acao).slice(0, 300),
        antes: antes ?? Prisma.DbNull,
        depois: depois ?? Prisma.DbNull,
      },
    });
  } catch (erro) {
    console.error(`[atividades] ${linha?.acao ?? "?"} nao registrada:`, erro?.message ?? erro);
  }
}

// A frase que a pessoa viu na recusa: o `erro` ou, no formulario, os erros por campo.
function mensagemDaRecusa(resultado) {
  if (resultado?.erro) return String(resultado.erro);
  if (resultado?.erros && typeof resultado.erros === "object") {
    return Object.entries(resultado.erros).map(([campo, frase]) => `${campo}: ${frase}`).join("; ");
  }
  return null;
}

/**
 * O involucro das acoes: le o "antes", roda o trabalho e grava a linha com ok, recusado ({ ok: false }) ou erro
 * (lancou; a excecao segue para o chamador). Devolve o resultado do trabalho sem mexer.
 *
 * @param {string} acao
 * @param {{ ler?: () => Promise<any>, linha: (resultado: any, antes: any) => object }} descritor
 * @param {() => Promise<any>} trabalho
 */
export async function comAtividade(acao, { ler, linha }, trabalho, opcoes = {}) {
  let antes = null;
  try {
    antes = ler ? await ler() : null;
  } catch (erro) {
    console.error(`[atividades] ${acao}: leitura do antes falhou:`, erro?.message ?? erro);
  }
  // A linha pode ler o banco DEPOIS do trabalho (o Salvar compara o produto gravado com o de antes).
  const montar = async (resultado) => {
    try {
      return (await linha(resultado, antes)) ?? {};
    } catch (erro) {
      console.error(`[atividades] ${acao}: linha nao montada:`, erro?.message ?? erro);
      return {};
    }
  };
  let resultado;
  try {
    resultado = await trabalho();
  } catch (erro) {
    await registrarAtividade({ ...(await montar(null)), acao, resultado: "erro", mensagem: erro?.message ?? String(erro) }, opcoes);
    throw erro;
  }
  const recusado = resultado && resultado.ok === false;
  await registrarAtividade({ ...(await montar(resultado)), acao, resultado: recusado ? "recusado" : "ok", mensagem: recusado ? mensagemDaRecusa(resultado) : null }, opcoes);
  return resultado;
}

// O codigo como foi digitado, em maiusculas e em minusculas: o Rise compara SKU sem caixa (121503_10Z e 121503_10z).
const grafias = (codigo) => [...new Set([codigo, String(codigo).toUpperCase(), String(codigo).toLowerCase()])];

/**
 * As marcas que contam a historia de um codigo. Produto que trocou de SKU: a linha do Salvar tem o antigo e o novo, e o
 * que veio depois so tem o novo; sem seguir a troca, perguntar pelo antigo mostraria o Salvar e esconderia a exclusao
 * (revisao final de 06/12/2026). Segue ate 3 trocas encadeadas.
 */
async function marcasDoCodigo(codigo, tipo) {
  const tipos = tipo ? [tipo] : TIPOS;
  const marcas = new Set(tipos.flatMap((t) => grafias(codigo).map((g) => marca(t, g))).filter(Boolean));
  if (!tipos.includes("produto")) return [...marcas];
  for (let volta = 0; volta < 3; volta++) {
    const trocas = await prisma.atividade.findMany({ where: { acao: "produto.salvar", relacionados: { hasSome: [...marcas] } }, select: { relacionados: true } });
    const antes = marcas.size;
    for (const { relacionados } of trocas) for (const item of relacionados) if (item.startsWith("produto:")) marcas.add(item);
    if (marcas.size === antes) break;
  }
  return [...marcas];
}

function onde({ codigo, marcas, login, acao, resultado, de, ate }) {
  const filtro = {};
  if (codigo) filtro.relacionados = { hasSome: marcas };
  // Um valor (o MCP) ou varios (o menu de marcar da tela, `?quem=A&quem=B`); lista vazia = todos.
  const umOuVarios = (valor, ajustar = (v) => v) => {
    const valores = [valor].flat().filter(Boolean).map((v) => ajustar(String(v)));
    return valores.length === 0 ? undefined : valores.length === 1 ? valores[0] : { in: valores };
  };
  const logins = umOuVarios(login, (v) => v.toLowerCase());
  if (logins) filtro.login = logins;
  const acoes = umOuVarios(acao);
  if (acoes) filtro.acao = acoes;
  const resultados = umOuVarios(resultado);
  if (resultados) filtro.resultado = resultados;
  if (de || ate) {
    filtro.quando = {};
    if (de) filtro.quando.gte = inicioDoDiaEmSP(de);
    if (ate) filtro.quando.lt = new Date(inicioDoDiaEmSP(ate).getTime() + DIA);
  }
  return filtro;
}

/** A lista do registro, mais recente primeiro (ou em ordem de tempo, `direcao: "asc"`, para contar a historia). */
export async function listarAtividades({ pagina = 1, porPagina = 100, direcao = "desc", ...filtros } = {}) {
  const marcas = filtros.codigo ? await marcasDoCodigo(filtros.codigo, filtros.tipo) : null;
  const where = onde({ ...filtros, marcas });
  const total = await prisma.atividade.count({ where });
  const totalPaginas = Math.max(1, Math.ceil(total / porPagina));
  const atual = Math.min(Math.max(Number.parseInt(pagina, 10) || 1, 1), totalPaginas);
  const linhas = await prisma.atividade.findMany({
    where,
    orderBy: [{ quando: direcao === "asc" ? "asc" : "desc" }, { id: "asc" }],
    skip: (atual - 1) * porPagina,
    take: porPagina,
  });
  return { linhas, total, pagina: atual, totalPaginas };
}

/** Os valores que existem para os filtros da tela (quem e acao), sem varrer a tabela inteira na memoria. */
export async function opcoesDosFiltros() {
  const [quem, acoes] = await Promise.all([
    prisma.atividade.groupBy({ by: ["login", "nome"], orderBy: { nome: "asc" } }),
    prisma.atividade.groupBy({ by: ["acao"], orderBy: { acao: "asc" } }),
  ]);
  return { quem: quem.map(({ login, nome }) => ({ login, nome })), acoes: acoes.map(({ acao }) => acao) };
}

/** Apaga o que passou de 12 meses (rotina diaria do worker). Devolve quantas linhas saíram. */
export async function limparAtividadesAntigas({ agora = Date.now(), db = prisma } = {}) {
  const { count } = await db.atividade.deleteMany({ where: { quando: { lt: new Date(agora - RETENCAO_DIAS * DIA) } } });
  return count;
}
