import { emDinheiro } from "@/lib/dinheiro";

/**
 * Aplica e devolve a promocao do grupo LOJA_BALCAO (spec 2026-12-04-central-de-promocoes, secoes 7.1, 7.2 e 7.4):
 * o preco do Bling (o que o pedido de venda do balcao puxa) e o campo `promocional` da Loja Integrada.
 *
 * Estas funcoes NAO tocam no banco: recebem a promocao (com `produto` e `produto.anuncios` carregados) e devolvem o que
 * mudou; quem persiste e a rotina do worker (Tarefa 6). Devolver o estado, e nao gravar aqui, deixa a rotina gravar de uma
 * vez so, mesmo quando um dos lugares falhou no meio. Falha de rede, recusa do canal ou trava fechada NAO lancam: viram o
 * `erro` do passo e a situacao continua APLICANDO/DEVOLVENDO, para a volta seguinte continuar so pelo que falta.
 *
 * `passos` (o mesmo JSON de `Promocao.passos`), um objeto por lugar:
 *   { bling: { aplicadoEm, devolvidoEm, erro }, li: { aplicadoEm, devolvidoEm, erro } }
 * datas em ISO; `erro` e texto ou null; lugar sem como aplicar vira `{ pulado: "motivo" }` e nunca bloqueia o outro.
 *
 * `precoAntes` (`Promocao.precoAntes`): { bling: numero, li: numero|null } — o preco do Bling e o `promocional` da LI
 * (normalmente nulo) lidos ANTES da primeira escrita. Grava-se uma unica vez: numa nova tentativa o preco lido ja pode ser o
 * da promocao, e sobrescrever faria a devolucao "devolver" a promocao.
 *
 * A escrita da LI mora em `escreverPromocionalLI`, funcao pequena a parte, para trocar pelo caminho do vinculo do Bling
 * se a medicao da Tarefa 1 um dia mostrar que a LI le o preco de la.
 */

const centavos = (valor) => Math.round((Number(valor) + Number.EPSILON) * 100) / 100;
const igual = (a, b) => a !== null && a !== undefined && b !== null && b !== undefined && centavos(a) === centavos(b);
const numeroOuNulo = (valor) => (valor === null || valor === undefined || valor === "" || !Number.isFinite(Number(valor)) ? null : centavos(valor));
const tem = (objeto, chave) => Object.prototype.hasOwnProperty.call(objeto ?? {}, chave);

const SEM_LI = "sem anuncio na Loja Integrada";
const SEM_BLING = "sem cadastro no Bling";

function textoDaFalha(resposta, erro) {
  if (erro) return String(erro?.message ?? erro);
  const dados = resposta?.dados;
  return dados?.error?.description ?? dados?.error?.message ?? dados?.detail ?? `HTTP ${resposta?.status ?? "?"}`;
}

/** O que a chamada devolveu, ou lanca com o texto ja traduzido (uma falha de rede tambem). */
async function chamar(fazer) {
  let resposta;
  try {
    resposta = await fazer();
  } catch (erro) {
    throw new Error(textoDaFalha(null, erro));
  }
  if (!resposta?.ok) throw new Error(textoDaFalha(resposta));
  return resposta;
}

// ---- Os dois lugares: cada um sabe LER o preco, ESCREVER um preco e dizer o que e "o preco" ----

function lugarBling(promocao, bling) {
  const idBling = promocao.produto?.blingId;
  if (!idBling) return { chave: "bling", motivoNome: "Bling", nome: "Bling", pulado: SEM_BLING };
  const sku = promocao.produto?.sku;
  return {
    chave: "bling",
    nome: "Bling",
    sku,
    exigirEscrita: () => bling.exigirEscrita(sku),
    async ler() {
      const resposta = await chamar(() => bling.get(`/produtos/${idBling}`));
      const valor = numeroOuNulo(resposta.dados?.data?.preco);
      // Sem preco utilizavel nao ha como voltar: quem escreve confere `legivel` antes.
      return { valor, legivel: valor !== null, bruto: resposta.dados?.data };
    },
    async escrever(preco) {
      await chamar(() => bling.patch(`/produtos/${idBling}`, { preco }));
    },
  };
}

function lugarLI(promocao, li) {
  const anuncio = (promocao.produto?.anuncios ?? []).find((a) => a.canal === "LOJA_INTEGRADA" && a.idExterno);
  if (!anuncio) return { chave: "li", motivoNome: "Loja Integrada", nome: "Loja Integrada", pulado: SEM_LI };
  const sku = promocao.produto?.sku;
  return {
    chave: "li",
    nome: "Loja Integrada",
    sku,
    exigirEscrita: () => li.exigirEscrita(sku),
    async ler() {
      const resposta = await chamar(() => li.get(`/produto_preco/${anuncio.idExterno}`));
      // Aqui o "preco" e o promocional; o cheio, o custo e o "sob consulta" ficam em `bruto` para a escrita devolve-los.
      // Promocional nulo e o normal; o que precisa existir e o cheio (sem ele a LI nao leu o produto de verdade).
      return { valor: numeroOuNulo(resposta.dados?.promocional), legivel: numeroOuNulo(resposta.dados?.cheio) !== null, bruto: resposta.dados ?? {} };
    },
    async escrever(promocional, atual) {
      await escreverPromocionalLI(li, anuncio.idExterno, promocional, atual.bruto);
    },
  };
}

/**
 * PUT /produto_preco/{id} mudando SO o promocional: `cheio`, `custo` e `sob_consulta` voltam como foram lidos, porque o PUT
 * pode zerar chave ausente (o mesmo cuidado do `gravarPreco` do envio da LI). `promocional` nulo tira a promocao.
 */
async function escreverPromocionalLI(li, idLI, promocional, atual) {
  const corpo = { cheio: atual.cheio ?? null, custo: atual.custo ?? null, promocional, sob_consulta: Boolean(atual.sob_consulta) };
  await chamar(() => li.put(`/produto_preco/${idLI}`, corpo));
}

function lugares(promocao, { bling, li }) {
  return [lugarBling(promocao, bling), lugarLI(promocao, li)];
}

/**
 * As duas travas ANTES de qualquer escrita, de todos os lugares que vao escrever: uma recusa nao deixa meia promocao para
 * tras. Devolve o erro por lugar (vazio quando tudo liberado).
 */
function conferirTravas(ativos) {
  const erros = {};
  for (const lugar of ativos) {
    try {
      lugar.exigirEscrita();
    } catch (erro) {
      erros[lugar.chave] = textoDaFalha(null, erro);
    }
  }
  return erros;
}

const copiaPassos = (passos) => JSON.parse(JSON.stringify(passos ?? {}));

/**
 * Aplica o preco da promocao no Bling e na LI. Cada lugar: le o preco atual; se ja esta no promocional so anota; senao grava
 * o `precoAntes` (uma vez) e escreve.
 *
 * @returns {Promise<{ situacao: "ATIVA"|"APLICANDO"|"FALHOU", passos: object, precoAntes: object, erro: string|null }>}
 *   FALHOU so quando nenhum lugar tem como aplicar (sem LI e sem Bling): nao ha o que tentar de novo.
 */
export async function aplicarLojaBalcao(promocao, { bling, li, agora = new Date() }) {
  const passos = copiaPassos(promocao.passos);
  const precoAntes = { ...(promocao.precoAntes ?? {}) };
  const promocional = centavos(promocao.precoPromocional);
  const todos = lugares(promocao, { bling, li });

  // Um lugar que virou "pulado" depois de aplicado guarda o passo antigo (aplicadoEm): e a prova de que o preco ficou la.
  for (const lugar of todos) if (lugar.pulado) passos[lugar.chave] = { ...passos[lugar.chave], pulado: lugar.pulado };
  const ativos = todos.filter((lugar) => !lugar.pulado);
  if (!ativos.length) {
    return { situacao: "FALHOU", passos, precoAntes, erro: "Nem a Loja Integrada nem o Bling têm este produto: não há onde aplicar a promoção." };
  }

  // So os que ainda faltam precisam das travas (um lugar ja aplicado nao escreve de novo).
  const faltam = ativos.filter((lugar) => !passos[lugar.chave]?.aplicadoEm);
  const recusadas = conferirTravas(faltam);
  if (Object.keys(recusadas).length) {
    for (const lugar of faltam) passos[lugar.chave] = { ...passos[lugar.chave], erro: recusadas[lugar.chave] ?? "Não escrevi: a trava de escrita do outro lugar está fechada." };
    return { situacao: "APLICANDO", passos, precoAntes, erro: Object.values(recusadas).join(" ") };
  }

  const erros = [];
  // So os que faltam: lugar ja aplicado nao e relido (uma releitura poderia reescrever sem trava ou derrubar o ATIVA).
  for (const lugar of faltam) {
    const passo = { ...(passos[lugar.chave] ?? {}) };
    try {
      // Le antes de escrever: repetir (queda no meio, 2a volta) continua de onde parou.
      const atual = await lugar.ler();
      if (!atual.legivel) throw new Error("A leitura não trouxe o preço atual: não escrevi, porque não teria como voltar.");
      if (!igual(atual.valor, promocional)) {
        // Grava o "antes" so na primeira vez; guarda ANTES da escrita para o valor sobreviver a uma escrita que falha.
        if (!tem(precoAntes, lugar.chave)) precoAntes[lugar.chave] = atual.valor;
        await lugar.escrever(promocional, atual);
      } else if (!tem(precoAntes, lugar.chave)) {
        // Ja esta no promocional e nao ha "antes" anotado (a volta anterior caiu antes de gravar): o melhor "antes"
        // que resta e o preco de venda do Rise; para o Bling o balcao vendia por ele, e a devolucao ainda usa o vigente.
        precoAntes[lugar.chave] = lugar.chave === "bling" ? numeroOuNulo(promocao.produto?.precoVenda) : null;
      }
      passo.aplicadoEm = passo.aplicadoEm ?? agora.toISOString();
      passo.erro = null;
    } catch (erro) {
      passo.erro = textoDaFalha(null, erro);
      erros.push(`${lugar.nome}: ${passo.erro}`);
    }
    passos[lugar.chave] = passo;
  }
  return { situacao: erros.length ? "APLICANDO" : "ATIVA", passos, precoAntes, erro: erros.length ? erros.join(" ") : null };
}

/**
 * Devolve cada lugar ao preco de antes (`precoAntes`). Passo ja devolvido nao e refeito; lugar que nunca foi aplicado (sem
 * `aplicadoEm` e sem `precoAntes`) nao tem o que devolver. ENCERRADA so quando TODOS os lugares estao de volta: um que falhou
 * deixa DEVOLVENDO, e a volta seguinte faz so o que falta.
 *
 * @returns {Promise<{ situacao: "ENCERRADA"|"DEVOLVENDO", passos: object, erro: string|null }>}
 */
export async function devolverLojaBalcao(promocao, { bling, li, agora = new Date() }) {
  const passos = copiaPassos(promocao.passos);
  const precoAntes = promocao.precoAntes ?? {};
  const todos = lugares(promocao, { bling, li });

  // Lugar pulado que ja teve a promocao aplicada nao esta "devolvido": o preco da promocao ficou la (o anuncio sumiu, o
  // vinculo mudou...). Nunca fecha em silencio: fica o erro e a promocao em DEVOLVENDO.
  const erros = [];
  for (const lugar of todos) {
    if (!lugar.pulado) continue;
    const passo = { ...(passos[lugar.chave] ?? {}), pulado: lugar.pulado };
    if (passo.aplicadoEm || tem(precoAntes, lugar.chave)) {
      if (!passo.devolvidoEm) {
        passo.erro = `${lugar.motivoNome}: a promoção foi aplicada, mas agora o produto está "${lugar.pulado}". Por favor, conferir à mão o preço.`;
        erros.push(passo.erro);
      }
    }
    passos[lugar.chave] = passo;
  }
  const ativos = todos.filter((lugar) => !lugar.pulado);
  const faltam = ativos.filter((lugar) => !passos[lugar.chave]?.devolvidoEm);
  const recusadas = conferirTravas(faltam);
  if (Object.keys(recusadas).length) {
    for (const lugar of faltam) passos[lugar.chave] = { ...passos[lugar.chave], erro: recusadas[lugar.chave] ?? "Não escrevi: a trava de escrita do outro lugar está fechada." };
    return { situacao: "DEVOLVENDO", passos, erro: [...erros, ...Object.values(recusadas)].join(" ") };
  }

  for (const lugar of faltam) {
    const passo = { ...(passos[lugar.chave] ?? {}) };
    try {
      const houveAplicacao = Boolean(passo.aplicadoEm) || tem(precoAntes, lugar.chave);
      if (houveAplicacao) {
        if (!tem(precoAntes, lugar.chave)) throw new Error("Não sei o preço de antes: conferir à mão.");
        const voltar = numeroOuNulo(precoAntes[lugar.chave]);
        if (lugar.chave === "bling" && voltar === null) throw new Error("Não sei o preço de antes: conferir à mão.");
        const atual = await lugar.ler();
        if (!igual(atual.valor, voltar) && !(voltar === null && atual.valor === null)) await lugar.escrever(voltar, atual);
      }
      passo.devolvidoEm = agora.toISOString();
      passo.erro = null;
    } catch (erro) {
      passo.erro = textoDaFalha(null, erro);
      erros.push(`${lugar.nome}: ${passo.erro}`);
    }
    passos[lugar.chave] = passo;
  }
  return { situacao: erros.length ? "DEVOLVENDO" : "ENCERRADA", passos, erro: erros.length ? erros.join(" ") : null };
}

/**
 * So le: o Bling e a LI ja sairam do preco da promocao? E a defesa contra "o preco que nao volta" (a conferencia diaria das
 * encerradas). "Nao voltou" e so o lugar que AINDA tem o preco da promocao; o `precoAntes` aparece no texto como o esperado.
 * Lugar pulado ou que nunca teve `precoAntes` nao entra na conta.
 *
 * @returns {Promise<{ ok: boolean, diferencas: string[], fora: object }>} `fora`: { lugar: preco que ficou } so dos que leram diferente
 */
export async function conferirDevolvida(promocao, { bling, li }) {
  const precoAntes = promocao.precoAntes ?? {};
  const promocional = centavos(promocao.precoPromocional);
  const diferencas = [];
  // O lugar em que o preco NAO voltou e o que ele tem agora (a rotina o marca como aplicado e nao devolvido).
  const fora = {};
  for (const lugar of lugares(promocao, { bling, li })) {
    if (lugar.pulado) {
      // Aplicado antes e sem como ler agora: nao da para provar que voltou.
      if (tem(precoAntes, lugar.chave) || promocao.passos?.[lugar.chave]?.aplicadoEm) {
        diferencas.push(`${lugar.nome}: a promoção foi aplicada, mas agora o produto está "${lugar.pulado}"; conferir à mão o preço.`);
      }
      continue;
    }
    if (!tem(precoAntes, lugar.chave)) continue;
    const esperado = numeroOuNulo(precoAntes[lugar.chave]);
    try {
      const { valor } = await lugar.ler();
      // So o preco da PROMOCAO prova que nao voltou. Qualquer outro valor conta como devolvido: depois do fim o dono pode
      // mudar o preco de tabela (e o Bling e a LI acompanham), e comparar com o `precoAntes` acusaria um FALHOU falso, cujo
      // Sair ainda escreveria o preco velho por cima do novo.
      if (!igual(valor, promocional)) continue;
      const rotulo = lugar.chave === "li" ? "promocional" : "preço";
      const mostrar = (n) => (n === null ? "sem promocional" : emDinheiro(n));
      fora[lugar.chave] = valor;
      diferencas.push(`${lugar.nome}: o ${rotulo} continua no preço da promoção (${emDinheiro(valor)}), devia voltar a ${mostrar(esperado)}.`);
    } catch (erro) {
      diferencas.push(`${lugar.nome}: não consegui ler o preço (${textoDaFalha(null, erro)}).`);
    }
  }
  return { ok: diferencas.length === 0, diferencas, fora };
}
