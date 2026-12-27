import { registrarAtividade } from "@/lib/atividades/banco";
import { anexarNotaFiscal, excluirNotaFiscal, listarPedidos, notasDoPedido } from "@/lib/compras/banco";
import { numeroDoPedido, totaisDoPedido } from "@/lib/compras/regras";
import { prisma } from "@/lib/db";

import { comoLigar, sugerir } from "./regras";
import { soltarNotas } from "./soltar";

/**
 * As notas recebidas da SEFAZ e o pedido de compra de cada uma. A tela, o worker e o MCP usam estas mesmas funcoes. O anexo
 * no pedido e sempre o de `anexarNotaFiscal`: uma nota ligada aqui e igual a uma anexada a mao.
 */

const RISE = { login: "rise", nome: "Rise (automático)" };
const DIA = 24 * 60 * 60 * 1000;
/** Depois disto o XML que nao veio provavelmente nao vem: a nota aparece como "Só o resumo". */
const ESPERA_DO_XML_MS = 3 * DIA;

const numero = (valor) => (valor === null || valor === undefined ? null : Number(valor));
const rotuloDaNota = (nota) => `NF ${nota.numero ?? nota.chave}${nota.emitenteNome ? ` de ${nota.emitenteNome}` : ""}`;

function atividade(acao, nota, pedido, resumo, quem) {
  // Pelo MCP a propria chamada ja vira a linha do registro.
  if (quem?.origem === "mcp") return null;
  return registrarAtividade(
    { acao, origem: quem?.origem ?? "tela", alvo: pedido ? { tipo: "pedidoDeCompra", id: pedido.id, codigo: numeroDoPedido(pedido.numero) } : null, resumo, depois: { nota: nota.numero, chave: nota.chave } },
    { quem },
  );
}

/** Anexa o XML (se a nota ainda nao esta no pedido) e marca a ligacao. Cair no meio so deixa o anexo, que a volta seguinte liga. */
async function anexarELigar(nota, pedidoId, { por, quem }) {
  const pedido = await prisma.pedidoDeCompra.findUnique({ where: { id: String(pedidoId ?? "") }, select: { id: true, numero: true, status: true, origem: true, fornecedorId: true, fornecedor: { select: { cnpj: true } } } });
  if (!pedido) return { ok: false, erro: "Pedido não encontrado." };
  if (pedido.status === "CANCELADO") return { ok: false, erro: `O ${numeroDoPedido(pedido.numero)} está cancelado.` };
  if (!nota.xml) return { ok: false, erro: "O XML desta nota ainda não chegou da SEFAZ; só o resumo." };

  // So o XML conta: o PDF da mesma nota que o dono anexou fica ao lado dele.
  const daChave = { where: { chave: nota.chave, arquivo: { endsWith: ".xml" } }, select: { id: true, pedidoId: true, pedido: { select: { numero: true } } } };
  let anexo = await prisma.notaFiscalCompra.findFirst(daChave);
  if (anexo && anexo.pedidoId !== pedido.id) return { ok: false, erro: `Esta nota já está anexada no ${numeroDoPedido(anexo.pedido.numero)}.` };
  const criou = !anexo;
  if (criou) {
    const anexada = await anexarNotaFiscal(pedido.id, new File([nota.xml], `NFe${nota.chave}.xml`), quem.login);
    if (!anexada.ok) return anexada;
    anexo = await prisma.notaFiscalCompra.findFirst({ ...daChave, where: { ...daChave.where, pedidoId: pedido.id } });
  }

  const cnpjDoCadastro = String(pedido.fornecedor.cnpj ?? "").replace(/\D/g, "");
  // Fornecedor de marketplace (ML, AliExpress) vende por muitos CNPJs: aprender o de um vendedor so daria sugestao errada.
  const aprende = por === "MANUAL" && pedido.origem === "RISE" && nota.emitenteCnpj && nota.emitenteCnpj !== cnpjDoCadastro;
  const ligou = await prisma.$transaction(async (tx) => {
    const { count } = await tx.notaRecebida.updateMany({
      where: { id: nota.id, situacao: { not: "LIGADA" } },
      data: { situacao: "LIGADA", pedidoId: pedido.id, notaFiscalId: anexo.id, criouOAnexo: criou, ligadaPor: por, ligadaEm: new Date(), ligadaQuem: quem.login, naoLigarSozinha: false },
    });
    if (count && aprende) await tx.cnpjDeFaturamento.createMany({ data: [{ fornecedorId: pedido.fornecedorId, cnpj: nota.emitenteCnpj, notaRecebidaId: nota.id }], skipDuplicates: true });
    return count > 0;
  });
  if (!ligou) {
    if (criou) await excluirNotaFiscal(pedido.id, anexo.id);
    return { ok: false, erro: "Esta nota já foi ligada a um pedido." };
  }
  await atividade("notaDeCompra.ligar", nota, pedido, `${rotuloDaNota(nota)} ligada ao ${numeroDoPedido(pedido.numero)}`, quem);
  return { ok: true, pedidoId: pedido.id, codigo: numeroDoPedido(pedido.numero) };
}

/** O pedido certo de cada nota pendente, ou null. Duas notas que disputam o mesmo pedido pelo valor ja saem null em `comoLigar`. */
async function decisoes(pendentes) {
  const candidatas = pendentes.filter((nota) => nota.xml && !nota.canceladaEm && !nota.naoLigarSozinha);
  if (candidatas.length === 0) return [];
  const [compras, anexos] = await Promise.all([
    prisma.pedidoDeCompra.findMany({
      where: { origem: "MERCADO_LIVRE", aliexpress: { isNot: null } },
      select: { id: true, status: true, aliexpress: { select: { dataDoPedido: true, totalInformado: true, linhas: { select: { externoLinhaId: true } } } }, _count: { select: { notasFiscais: true } } },
    }),
    prisma.notaFiscalCompra.findMany({ where: { chave: { in: candidatas.map((nota) => nota.chave) } }, select: { chave: true, pedidoId: true, arquivo: true } }),
  ]);
  const pedidos = compras.map(({ id, status, aliexpress, _count }) => ({
    id,
    status,
    total: numero(aliexpress.totalInformado),
    dataDaCompra: aliexpress.dataDoPedido,
    compras: aliexpress.linhas.map((linha) => linha.externoLinhaId.split(":")[0]),
    temNota: _count.notasFiscais > 0,
  }));
  return candidatas.map((nota) => {
    const daNota = anexos.filter((anexo) => anexo.chave === nota.chave);
    // O XML anexado manda; so com o PDF, ele diz o pedido quando esta num pedido so.
    const jaAnexada = daNota.find((anexo) => anexo.arquivo.endsWith(".xml")) ?? (new Set(daNota.map((anexo) => anexo.pedidoId)).size === 1 ? daNota[0] : null);
    return { nota, achado: jaAnexada ? { pedidoId: jaAnexada.pedidoId, por: "ANEXO" } : comoLigar(nota, pedidos, pendentes) };
  });
}

/**
 * Liga o que e certo (regras em `comoLigar`), mais a nota que o dono ja anexou a mao. Chamada depois de cada leitura da SEFAZ
 * e depois de cada leitura das compras do ML que deu certo: e essa que junta a compra dividida, e pedido com nota nao se
 * junta. Nunca lanca. Devolve quantas ligou.
 */
export async function ligarSozinhas() {
  let ligadas = 0;
  try {
    const pendentes = await prisma.notaRecebida.findMany({ where: { situacao: "PENDENTE", canceladaEm: null }, orderBy: { emitidaEm: "asc" } });
    for (const { nota, achado } of await decisoes(pendentes)) {
      if (!achado) continue;
      const resultado = await anexarELigar(nota, achado.pedidoId, { por: achado.por, quem: { ...RISE, origem: "worker" } });
      if (resultado.ok) ligadas++;
      else console.error(`[sefaz] NF ${nota.numero} não ligada: ${resultado.erro}`);
    }
  } catch (erro) {
    console.error("[sefaz] notas não ligadas:", erro?.message ?? erro);
  }
  return ligadas;
}

/** A simulacao da carga: a que pedido cada nota (ainda fora do banco) iria, sem gravar nada. */
export async function paraOndeIriam(notas) {
  const certas = new Map((await decisoes(notas)).map(({ nota, achado }) => [nota.id, achado]));
  const sugeridas = new Map((await comSugestoes(notas)).map((nota) => [nota.id, nota.sugestao?.codigo]));
  const pedidos = await prisma.pedidoDeCompra.findMany({ where: { id: { in: [...certas.values()].filter(Boolean).map((achado) => achado.pedidoId) } }, select: { id: true, numero: true } });
  return notas.map((nota) => {
    const achado = certas.get(nota.id);
    const pedido = achado && pedidos.find((outro) => outro.id === achado.pedidoId);
    if (pedido) return { nota, destino: `${numeroDoPedido(pedido.numero)} (${achado.por})` };
    return { nota, destino: nota.canceladaEm ? "cancelada" : sugeridas.get(nota.id) ? `sugestão ${sugeridas.get(nota.id)}` : "sem pedido" };
  });
}

/** O "Ligar" da tela e do MCP. */
export async function ligarNota(notaId, pedidoId, quem) {
  const nota = await prisma.notaRecebida.findUnique({ where: { id: String(notaId ?? "") } });
  if (!nota) return { ok: false, erro: "Nota não encontrada." };
  if (nota.canceladaEm) return { ok: false, erro: "Esta nota foi cancelada pelo fornecedor." };
  return anexarELigar(nota, pedidoId, { por: "MANUAL", quem });
}

/**
 * O "Anexar nota fiscal" do pedido. PDF com a chave legivel traz junto o XML da mesma nota, quando ela ja veio da SEFAZ
 * (pedido do dono em 27/12/2026); se ainda nao veio, `ligarSozinhas` a liga quando chegar, pela chave gravada no PDF. O PDF
 * fica anexado em todo caso, e `aviso` diz por que o XML nao veio.
 */
export async function anexarNotaAoPedido(pedidoId, arquivo, quem) {
  const anexada = await anexarNotaFiscal(pedidoId, arquivo, quem.login);
  if (!anexada.ok || !anexada.pdf) return anexada;
  if (!anexada.chave) return { ...anexada, aviso: "PDF anexado, mas a chave da nota não pôde ser lida nele: o XML não veio junto." };
  if (anexada.notas.some((nota) => nota.xml && nota.chave === anexada.chave)) return anexada;
  const nota = await prisma.notaRecebida.findUnique({ where: { chave: anexada.chave } });
  if (!nota?.xml && !nota?.canceladaEm) return { ...anexada, aviso: "PDF anexado. O XML desta nota ainda não veio da SEFAZ; quando chegar, entra sozinho neste pedido." };
  const ligada = await ligarNota(nota.id, pedidoId, quem);
  return ligada.ok ? { ...anexada, notas: await notasDoPedido(pedidoId) } : { ...anexada, aviso: `PDF anexado, mas o XML não veio junto: ${ligada.erro}` };
}

/** Solta a nota do pedido. O anexo que a ligacao criou sai; o que o dono tinha posto fica. Ela nao volta sozinha. */
export async function desfazerLigacao(notaId, quem) {
  const nota = await prisma.notaRecebida.findUnique({ where: { id: String(notaId ?? "") }, include: { pedido: { select: { id: true, numero: true } } } });
  if (!nota || nota.situacao !== "LIGADA") return { ok: false, erro: "Esta nota não está ligada a um pedido." };
  if (nota.criouOAnexo && nota.notaFiscalId) {
    const excluida = await excluirNotaFiscal(nota.pedidoId, nota.notaFiscalId);
    if (!excluida.ok) return excluida;
  } else {
    await prisma.$transaction((tx) => soltarNotas(tx, { id: nota.id }, { naoLigarSozinha: true }));
  }
  await atividade("notaDeCompra.desfazer", nota, nota.pedido, `${rotuloDaNota(nota)} tirada do ${nota.pedido ? numeroDoPedido(nota.pedido.numero) : "pedido"}`, quem);
  return { ok: true };
}

/** "Não é de pedido" (`sim` true) e o Desfazer dela (`sim` false). */
export async function marcarSemPedido(notaId, sim, quem) {
  const nota = await prisma.notaRecebida.findUnique({ where: { id: String(notaId ?? "") } });
  if (!nota) return { ok: false, erro: "Nota não encontrada." };
  const { count } = await prisma.notaRecebida.updateMany({ where: { id: nota.id, situacao: sim ? "PENDENTE" : "SEM_PEDIDO" }, data: { situacao: sim ? "SEM_PEDIDO" : "PENDENTE" } });
  if (!count) return { ok: false, erro: nota.situacao === "LIGADA" ? "Esta nota está ligada a um pedido: desfaça a ligação antes." : "A nota já estava assim." };
  await atividade("notaDeCompra.semPedido", nota, null, `${rotuloDaNota(nota)}: ${sim ? "não é de pedido" : "voltou para Sem pedido"}`, quem);
  return { ok: true };
}

// ---- Leitura ----

export const SITUACOES_DAS_NOTAS = { pendentes: "PENDENTE", ligadas: "LIGADA", sem: "SEM_PEDIDO", todas: null };
const ORDEM = { data: "emitidaEm", emitente: "emitenteNome", valor: "valorTotal" };
export const COLUNAS_DAS_NOTAS = Object.keys(ORDEM);

const DA_LISTA = {
  id: true, chave: true, numero: true, serie: true, emitenteCnpj: true, emitenteNome: true, emitidaEm: true, valorTotal: true, itens: true, canceladaEm: true,
  situacao: true, ligadaPor: true, ligadaEm: true, ligadaQuem: true, criadoEm: true, pedido: { select: { id: true, numero: true } },
};

function paraTela(nota, { comXml, agora = Date.now() }) {
  return {
    id: nota.id,
    chave: nota.chave,
    numero: nota.numero,
    serie: nota.serie,
    emitenteCnpj: nota.emitenteCnpj,
    emitenteNome: nota.emitenteNome,
    emitidaEm: nota.emitidaEm?.toISOString() ?? null,
    valorTotal: numero(nota.valorTotal),
    itens: Array.isArray(nota.itens) ? nota.itens : [],
    canceladaEm: nota.canceladaEm?.toISOString() ?? null,
    temXml: comXml,
    soResumo: !comXml && agora - nota.criadoEm.getTime() > ESPERA_DO_XML_MS,
    situacao: nota.situacao,
    ligadaPor: nota.ligadaPor,
    ligadaEm: nota.ligadaEm?.toISOString() ?? null,
    ligadaQuem: nota.ligadaQuem,
    pedido: nota.pedido ? { id: nota.pedido.id, codigo: numeroDoPedido(nota.pedido.numero) } : null,
    sugestao: null,
  };
}

/** Os pedidos digitados no Rise que podem ser de alguma destas notas, com o total e a data. */
async function comSugestoes(linhas) {
  const pendentes = linhas.filter((linha) => linha.situacao === "PENDENTE" && linha.emitidaEm && !linha.canceladaEm);
  if (pendentes.length === 0) return linhas;
  const [fornecedores, pedidos] = await Promise.all([
    prisma.fornecedor.findMany({ select: { id: true, cnpj: true, cnpjsDeFaturamento: { select: { cnpj: true } } } }),
    prisma.pedidoDeCompra.findMany({
      where: { origem: "RISE", status: { notIn: ["RASCUNHO", "CANCELADO"] } },
      select: { id: true, numero: true, status: true, fornecedorId: true, enviadoEm: true, criadoEm: true, icmsSt: true, descontoTipo: true, descontoValor: true, frete: true, itens: { select: { quantidade: true, precoUnitario: true, ipiPercentual: true } } },
    }),
  ]);
  const donos = fornecedores.map(({ id, cnpj, cnpjsDeFaturamento }) => ({ id, cnpj, outros: cnpjsDeFaturamento.map((outro) => outro.cnpj) }));
  const candidatos = pedidos.map((pedido) => ({
    id: pedido.id,
    numero: pedido.numero,
    fornecedorId: pedido.fornecedorId,
    status: pedido.status,
    data: pedido.enviadoEm ?? pedido.criadoEm,
    total: totaisDoPedido({ itens: pedido.itens.map((item) => ({ quantidade: item.quantidade, precoUnitario: numero(item.precoUnitario), ipiPercentual: numero(item.ipiPercentual) })), icmsSt: numero(pedido.icmsSt), descontoTipo: pedido.descontoTipo, descontoValor: numero(pedido.descontoValor), frete: numero(pedido.frete) }).total,
  }));
  return linhas.map((linha) => {
    if (!pendentes.includes(linha)) return linha;
    const achado = candidatos.find((pedido) => pedido.id === sugerir(linha, candidatos, donos));
    return achado ? { ...linha, sugestao: { id: achado.id, codigo: numeroDoPedido(achado.numero) } } : linha;
  });
}

async function quaisTemXml(ids) {
  const comXml = await prisma.notaRecebida.findMany({ where: { id: { in: ids }, xml: { not: null } }, select: { id: true } });
  return new Set(comXml.map((nota) => nota.id));
}

export async function listarNotas({ situacao = "pendentes", busca = "", pagina = 1, porPagina = 25, ordenar = null, direcao = "desc" } = {}) {
  const texto = String(busca ?? "").trim();
  const digitos = texto.replace(/\D/g, "");
  const pedidoBuscado = /^pc-?\d{1,9}$/i.test(texto) ? Number(digitos) : null;
  const daBusca = texto
    ? {
        OR: [
          { emitenteNome: { contains: texto, mode: "insensitive" } },
          ...(pedidoBuscado === null ? [{ numero: texto.replace(/^0+(?=\d)/, "") }] : [{ pedido: { numero: pedidoBuscado } }]),
          ...(digitos.length >= 8 && /^[\d./\-\s]+$/.test(texto) ? [{ chave: { contains: digitos } }, { emitenteCnpj: { contains: digitos } }] : []),
        ],
      }
    : {};
  const daSituacao = SITUACOES_DAS_NOTAS[situacao] ? { situacao: SITUACOES_DAS_NOTAS[situacao] } : {};
  const where = { AND: [daBusca, daSituacao] };
  const coluna = ORDEM[ordenar] ?? "emitidaEm";
  const [total, notas, grupos] = await Promise.all([
    prisma.notaRecebida.count({ where }),
    prisma.notaRecebida.findMany({ where, orderBy: [{ [coluna]: { sort: ORDEM[ordenar] ? direcao : "desc", nulls: "last" } }, { id: "asc" }], skip: (Math.max(1, pagina) - 1) * porPagina, take: porPagina, select: DA_LISTA }),
    prisma.notaRecebida.groupBy({ by: ["situacao"], where: daBusca, _count: { _all: true } }),
  ]);
  const comXml = await quaisTemXml(notas.map((nota) => nota.id));
  const contar = (qual) => grupos.find((grupo) => grupo.situacao === qual)?._count._all ?? 0;
  const contagens = { pendentes: contar("PENDENTE"), ligadas: contar("LIGADA"), sem: contar("SEM_PEDIDO") };
  return {
    linhas: await comSugestoes(notas.map((nota) => paraTela(nota, { comXml: comXml.has(nota.id) }))),
    total,
    contagens: { ...contagens, todas: contagens.pendentes + contagens.ligadas + contagens.sem },
  };
}

/** Uma nota pelo id, pela chave de 44 digitos ou pelo numero (so quando e de uma nota so), com a sugestao. */
export async function lerNota(referencia) {
  const texto = String(referencia ?? "").trim();
  const digitos = texto.replace(/\D/g, "");
  const onde = digitos.length === 44 ? { chave: digitos } : /^\d{1,9}$/.test(texto) ? { numero: String(Number(texto)) } : { id: texto };
  const achadas = texto ? await prisma.notaRecebida.findMany({ where: onde, select: DA_LISTA, take: 2 }) : [];
  if (achadas.length === 0) return { ok: false, erro: "Nota não encontrada." };
  if (achadas.length > 1) return { ok: false, erro: `Mais de uma nota com o número ${texto}: informe a chave de acesso.` };
  const comXml = await quaisTemXml([achadas[0].id]);
  const [nota] = await comSugestoes([paraTela(achadas[0], { comXml: comXml.has(achadas[0].id) })]);
  return { ok: true, nota };
}

/** A busca do "Ligar" sem sugestao: a mesma da lista de Pedidos de compra, sem os cancelados. */
export async function buscarPedidosParaNota(termo) {
  const { linhas } = await listarPedidos({ busca: termo, status: ["RASCUNHO", "ENVIADO", "PARCIAL", "FINALIZADO"], porPagina: 10 });
  // Compra do ML com item ainda nao casado soma zero nos itens: vale o total que o canal informou.
  const doCanal = await prisma.pedidoAliExpress.findMany({ where: { pedidoId: { in: linhas.map((linha) => linha.id) } }, select: { pedidoId: true, totalInformado: true } });
  const informado = new Map(doCanal.map((compra) => [compra.pedidoId, numero(compra.totalInformado)]));
  return linhas.map((linha) => ({ id: linha.id, codigo: linha.codigo, fornecedor: linha.fornecedor, status: linha.status, total: linha.total || (informado.get(linha.id) ?? linha.total), data: linha.enviadoEm ?? linha.atualizadoEm }));
}

/** Para quem nao ve custo: a nota sem o valor dela nem dos itens. */
export const semValores = (nota) => ({ ...nota, valorTotal: null, itens: nota.itens.map((item) => ({ ...item, valorUnitario: null, total: null })) });

/** O que mudou desde `desde`, para o aviso do Telegram; null quando nao houve nada. */
export async function notasDesde(desde) {
  const [ligadas, esperam] = await Promise.all([
    prisma.notaRecebida.count({ where: { situacao: "LIGADA", ligadaEm: { gte: desde }, ligadaPor: { not: "MANUAL" } } }),
    prisma.notaRecebida.findMany({ where: { situacao: "PENDENTE", canceladaEm: null, criadoEm: { gte: desde } }, orderBy: { emitidaEm: "desc" }, select: { numero: true, emitenteNome: true, valorTotal: true } }),
  ]);
  if (!ligadas && esperam.length === 0) return null;
  return { ligadas, esperam: esperam.map((nota) => ({ numero: nota.numero, emitente: nota.emitenteNome, valor: numero(nota.valorTotal) })) };
}
