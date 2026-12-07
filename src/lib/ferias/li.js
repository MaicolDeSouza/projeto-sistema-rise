import { prisma } from "@/lib/db";

/**
 * Ferias da loja na Loja Integrada: bloquear as compras pondo todo produto ativo "sob consulta", e liberar na volta
 * (spec 2026-12-06-ferias-da-loja-design.md).
 *
 * Medido em 06/12/2026 no produto 180905: `PUT /produto_preco/{id}` com `sob_consulta: true` tira o botao de comprar e
 * o preco da pagina em 5 s, e o carrinho por link direto recusa. O PUT leva `cheio`, `custo` e `promocional` como
 * foram lidos (chave ausente pode ser zerada), trocando so o `sob_consulta`.
 *
 * `bloquearNaLI` e tambem a conferencia de hora em hora: so escreve onde o bloqueio nao esta (produto novo, ou o Bling
 * regravou o preco e desfez). As duas funcoes nao lancam por recusa da loja: contam a falha e seguem.
 */

const POR_PAGINA = 100;
const TETO_DE_PAGINAS = 100;

const esperar = (ms) => (ms > 0 ? new Promise((resolver) => setTimeout(resolver, ms)) : Promise.resolve());

function textoDoErro(resposta, oQue) {
  const dados = resposta?.dados;
  const motivo = typeof dados === "string" ? dados : (dados?.detail ?? dados?.mensagem ?? resposta?.erro ?? "sem resposta");
  return `A Loja Integrada recusou ${oQue} (${resposta?.status ?? "sem status"}): ${String(motivo).slice(0, 200)}`;
}

/** Os produtos ativos da loja: [{ id, sku, nome }]. */
async function produtosAtivos(li) {
  const produtos = [];
  for (let pagina = 0; pagina < TETO_DE_PAGINAS; pagina += 1) {
    const resposta = await li.get("/produto", { limit: POR_PAGINA, offset: pagina * POR_PAGINA, ativo: "true" });
    if (!resposta?.ok) return { ok: false, resposta };
    const objetos = Array.isArray(resposta.dados?.objects) ? resposta.dados.objects : [];
    for (const produto of objetos) {
      if (produto?.id === undefined || produto?.id === null || produto.ativo === false) continue;
      produtos.push({ id: String(produto.id), sku: String(produto.sku ?? "").trim() || null, nome: String(produto.nome ?? produto.id).slice(0, 300) });
    }
    if (!resposta.dados?.meta?.next || objetos.length === 0) break;
  }
  return { ok: true, produtos };
}

/** Troca o `sob_consulta` devolvendo o resto do preco como foi lido, e RELE: so vale o que a loja mostra de volta. */
async function trocarSobConsulta(li, idExterno, preco, sobConsulta) {
  const caminho = `/produto_preco/${encodeURIComponent(idExterno)}`;
  const corpo = { cheio: preco.cheio ?? null, custo: preco.custo ?? null, promocional: preco.promocional ?? null, sob_consulta: sobConsulta };
  const escrita = await li.put(caminho, corpo);
  if (!escrita?.ok) return { ok: false, status: escrita?.status, erro: textoDoErro(escrita, "o bloqueio") };
  const relido = await li.get(caminho);
  if (!relido?.ok) return { ok: false, status: relido?.status, erro: textoDoErro(relido, "a releitura do preço") };
  if (Boolean(relido.dados?.sob_consulta) !== sobConsulta) return { ok: false, erro: "A Loja Integrada respondeu ok mas o produto não mudou." };
  return { ok: true };
}

function escritaLiberada(li, sku) {
  try {
    li.exigirEscrita(sku ?? "");
    return true;
  } catch {
    return false;
  }
}

async function anotarErro(idExterno, erro, agora) {
  await prisma.feriasDoProdutoLI.update({ where: { idExterno }, data: { erro, tentativas: { increment: 1 }, conferidoEm: new Date(agora) } });
}

/**
 * Poe "sob consulta" todo produto ativo que ainda nao esta. A linha de cada um nasce na 1a vez com o estado que ele
 * tinha (`sobConsultaOriginal`): quem ja era sob consulta nao e tocado e continua assim na volta.
 *
 * @param {{ li: object, agora?: number, pausaMs?: number, apenas?: string[], continuar?: () => Promise<boolean> }} opcoes
 * @returns {Promise<{ conferidos: number, bloqueados: number, falhas: number, parou?: "trava" | "429" | "erro" | "desligado" }>}
 */
export async function bloquearNaLI({ li, agora = Date.now(), pausaMs = 1500, apenas = null, continuar = null }) {
  const resultado = { conferidos: 0, bloqueados: 0, falhas: 0 };
  const lista = await produtosAtivos(li);
  if (!lista.ok) return { ...resultado, parou: lista.resposta?.status === 429 ? "429" : "erro" };
  const produtos = apenas ? lista.produtos.filter((produto) => apenas.map(String).includes(produto.id)) : lista.produtos;

  for (const [indice, produto] of produtos.entries()) {
    if (continuar && indice % 20 === 0 && !(await continuar())) return { ...resultado, parou: "desligado" };
    const idExterno = produto.id;
    const leitura = await li.get(`/produto_preco/${encodeURIComponent(idExterno)}`);
    if (leitura?.status === 429) return { ...resultado, parou: "429" };
    const existente = await prisma.feriasDoProdutoLI.findUnique({ where: { idExterno } });
    if (!leitura?.ok) {
      resultado.falhas += 1;
      if (existente) await anotarErro(idExterno, textoDoErro(leitura, "a leitura do preço"), agora);
      await esperar(pausaMs);
      continue;
    }
    const preco = leitura.dados ?? {};
    const linha = existente ?? (await prisma.feriasDoProdutoLI.create({ data: { idExterno, sku: produto.sku, nome: produto.nome, sobConsultaOriginal: Boolean(preco.sob_consulta) } }));
    resultado.conferidos += 1;

    if (preco.sob_consulta) {
      // Ja esta sem botao de comprar: bloqueado pelo Rise numa volta anterior, ou ja era assim antes das ferias.
      const bloqueado = !linha.sobConsultaOriginal;
      if (linha.bloqueado !== bloqueado || linha.erro) {
        await prisma.feriasDoProdutoLI.update({ where: { idExterno }, data: { bloqueado, erro: null, conferidoEm: new Date(agora) } });
      }
      await esperar(pausaMs);
      continue;
    }
    if (!escritaLiberada(li, produto.sku)) return { ...resultado, parou: "trava" };
    const troca = await trocarSobConsulta(li, idExterno, preco, true);
    if (troca.status === 429) return { ...resultado, parou: "429" };
    if (!troca.ok) {
      resultado.falhas += 1;
      await anotarErro(idExterno, troca.erro, agora);
    } else {
      resultado.bloqueados += 1;
      await prisma.feriasDoProdutoLI.update({ where: { idExterno }, data: { bloqueado: true, erro: null, conferidoEm: new Date(agora) } });
    }
    await esperar(pausaMs);
  }
  return resultado;
}

/**
 * A volta: cada produto que o Rise bloqueou volta a vender. Produto que sumiu da loja nao tem o que liberar e a linha
 * e solta, para a saida nao ficar presa nele.
 *
 * @returns {Promise<{ liberados: number, falhas: number, pendentes: number, parou?: "trava" | "429" }>}
 */
export async function liberarNaLI({ li, agora = Date.now(), pausaMs = 1500, apenas = null }) {
  const resultado = { liberados: 0, falhas: 0, pendentes: 0 };
  const pendentes = () => prisma.feriasDoProdutoLI.count({ where: { bloqueado: true } });
  const linhas = await prisma.feriasDoProdutoLI.findMany({
    where: { bloqueado: true, ...(apenas ? { idExterno: { in: apenas.map(String) } } : {}) },
    orderBy: { idExterno: "asc" },
  });
  const soltar = (idExterno) => prisma.feriasDoProdutoLI.update({ where: { idExterno }, data: { bloqueado: false, erro: null, conferidoEm: new Date(agora) } });

  for (const linha of linhas) {
    const { idExterno } = linha;
    const leitura = await li.get(`/produto_preco/${encodeURIComponent(idExterno)}`);
    if (leitura?.status === 429) return { ...resultado, pendentes: await pendentes(), parou: "429" };
    if (leitura?.status === 404) {
      await soltar(idExterno);
      continue;
    }
    if (!leitura?.ok) {
      resultado.falhas += 1;
      await anotarErro(idExterno, textoDoErro(leitura, "a leitura do preço"), agora);
      await esperar(pausaMs);
      continue;
    }
    if (Boolean(leitura.dados?.sob_consulta) === linha.sobConsultaOriginal) {
      await soltar(idExterno);
      resultado.liberados += 1;
      await esperar(pausaMs);
      continue;
    }
    if (!escritaLiberada(li, linha.sku)) return { ...resultado, pendentes: await pendentes(), parou: "trava" };
    const troca = await trocarSobConsulta(li, idExterno, leitura.dados ?? {}, linha.sobConsultaOriginal);
    if (troca.status === 429) return { ...resultado, pendentes: await pendentes(), parou: "429" };
    if (!troca.ok) {
      resultado.falhas += 1;
      await anotarErro(idExterno, troca.erro, agora);
    } else {
      resultado.liberados += 1;
      await soltar(idExterno);
    }
    await esperar(pausaMs);
  }
  return { ...resultado, pendentes: await pendentes() };
}
