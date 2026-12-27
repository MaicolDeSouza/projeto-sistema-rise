/**
 * Regras puras de EDITAR A VENDA DO BLING pelo Rise (entrega 2 da venda editavel; regra do dono em 23/12/2026: "Venda do
 * bling, qualquer dado mudado no rise deve ser atualizado no bling"). A edicao usa o mesmo rascunho da Nova venda: abre com
 * o pedido lido do Bling, o operador muda na tela e o "Salvar no Bling" manda um PUT.
 *
 * O que o PUT do Bling faz foi MEDIDO em 23/12/2026 (CLAUDE.md, secao Bling): ele SUBSTITUI o pedido inteiro, entao o corpo
 * parte do pedido lido (`original`) e so troca o que a tela edita; o `valor` do item volta ja com o desconto, entao o que
 * vai e sempre o preco cheio; item com o `id` e mantido; as parcelas tem de somar o total.
 */

import { FALTA_O_PAGAMENTO, mesmoPagamento, pagamentoDefinido, valoresNoTotal } from "@/lib/pedidos/pagamentoGuardado";

import { totaisDoRascunho } from "./regras";

const centavos = (valor) => Math.round((Number(valor) || 0) * 100);
const reais = (emCentavos) => emCentavos / 100;
const quatroCasas = (valor) => Math.round((Number(valor) || 0) * 10_000) / 10_000;
const texto = (valor) => {
  const aparado = String(valor ?? "").trim();
  return aparado || null;
};

/** Situacoes do modulo Vendas do Bling (medidas em 23/12/2026). */
const CANCELADO_NO_BLING = 12;
// Frete gratis (24/12/2026): por conta do remetente e sem valor (os totais nao o somam).
const FRETE_NO_BLING = { CIF: 0, FOB: 1, GRATIS: 0, RETIRA: 9 };
const QUE_JA_SAIRAM = new Set(["ENVIADO", "ENTREGUE", "FINALIZADO", "DEVOLVIDO"]);
const ENVIO_PARADO = new Set(["SEM_ENVIO", "A_POSTAR", "CANCELADO"]);

/**
 * O que impede editar a venda (vazio = pode). Opcao 1 do dono (23/12/2026): so a venda do Bling, e so enquanto nao tem
 * nota fiscal, nao foi enviada e nao esta cancelada; depois disso o caminho e o Clonar venda. O Bling nao barra nada disso
 * (aceitou o PUT ate no pedido cancelado): a regra e do Rise. `pedido` = a venda do Rise (`lerPedidoDeVenda`).
 */
export function impedimentosDeEditar(pedido) {
  if (!pedido) return ["Venda não encontrada."];
  if (pedido.canal !== "BLING" || pedido.origem !== "BLING") return ["Venda de loja (Mercado Livre, Loja Integrada, Shopee) não é editada: use o Clonar venda."];
  const motivos = [];
  if (pedido.status === "CANCELADO") motivos.push("A venda está cancelada.");
  // Nota CANCELADA nao impede (pedido do dono em 23/12/2026: "se a NF for cancelada deve permitir editar"); as outras, sim.
  if (pedido.nf && (pedido.nf.numero || pedido.nf.idExterno || pedido.nf.chave) && pedido.nf.status !== "cancelada") motivos.push("A venda já tem nota fiscal.");
  if (QUE_JA_SAIRAM.has(pedido.status) || (pedido.statusDoEnvio && !ENVIO_PARADO.has(pedido.statusDoEnvio))) motivos.push("A venda já foi enviada.");
  return motivos;
}

/** O mesmo, no pedido lido AGORA do Bling (o Salvar confere antes de escrever: a nota pode ter saido no meio da edicao). */
/** A `situacao` da NF-e cancelada no Bling (a mesma tabela de `pedidos/bling.js`). */
const NOTA_CANCELADA_NO_BLING = 2;

/**
 * `nota` = o `data` de GET /nfe/{id} do pedido (quem chama le quando ha `notaFiscal.id`). Nota cancelada libera a edicao;
 * nota que nao deu para ler conta como valendo (na duvida, nao se escreve por cima de venda faturada).
 */
export function impedimentosNoBling(pedidoDoBling, nota = null) {
  const motivos = [];
  if (Number(pedidoDoBling?.situacao?.id) === CANCELADO_NO_BLING) motivos.push("A venda está cancelada no Bling.");
  if (Number(pedidoDoBling?.notaFiscal?.id) > 0 && Number(nota?.situacao) !== NOTA_CANCELADA_NO_BLING) motivos.push("A venda já tem nota fiscal no Bling.");
  return motivos;
}

/** O preco cheio do item: o GET devolve o `valor` ja com o desconto % (26/11/2026), e o PUT espera o de antes dele. */
function precoCheio(item) {
  const percentual = Number(item?.desconto) || 0;
  const liquido = Number(item?.valor) || 0;
  return percentual > 0 && percentual < 100 ? quatroCasas(liquido / (1 - percentual / 100)) : quatroCasas(liquido);
}

/** Desconto geral do pedido em R$ (o Bling guarda em R$ ou em % dos produtos). */
function descontoEmReais(pedidoDoBling) {
  const desconto = pedidoDoBling?.desconto ?? {};
  const valor = Number(desconto.valor) || 0;
  if (String(desconto.unidade ?? "REAL").toUpperCase() !== "PERCENTUAL") return reais(centavos(valor));
  return reais(Math.round((Number(pedidoDoBling.totalProdutos) || 0) * valor));
}

/**
 * Como o frete do Bling aparece no rascunho. O GET nao distingue "a combinar" de "por nossa conta, gratis" (os dois vem
 * `fretePorConta: 0, frete: 0`): sem valor fica "a combinar". Codigo que o Rise nao usa (terceiros, proprio) tambem; o
 * Salvar mantem o codigo original enquanto o operador nao mexer no campo.
 */
export function freteDoBling(pedidoDoBling) {
  const transporte = pedidoDoBling?.transporte ?? {};
  const frete = reais(centavos(transporte.frete));
  const codigo = Number(transporte.fretePorConta ?? 0);
  if (codigo === 1) return { fretePorConta: "FOB", frete };
  if (codigo === 9) return { fretePorConta: "RETIRA", frete };
  return { fretePorConta: frete > 0 ? "CIF" : "A_COMBINAR", frete };
}

/**
 * O pedido do Bling como os campos do rascunho. `produtos` = os produtos do Rise candidatos ([{ id, sku, tituloBase,
 * blingId }]): casa pelo id do Bling e, na falta, pelo codigo. Item sem produto do Rise fica com `produtoId` nulo e continua
 * valendo (ele ja existe no pedido do Bling); `idNoBling` e o que deixa o Bling manter a linha.
 */
export function rascunhoDoPedidoDoBling(pedidoDoBling, produtos = []) {
  const porBling = new Map(produtos.filter((p) => p.blingId).map((p) => [String(p.blingId), p]));
  const porSku = new Map(produtos.map((p) => [String(p.sku).toLowerCase(), p]));
  const itens = (pedidoDoBling?.itens ?? []).map((item) => {
    const produto = porBling.get(String(item.produto?.id ?? "")) ?? porSku.get(String(item.codigo ?? "").toLowerCase()) ?? null;
    const precoUnitario = precoCheio(item);
    return {
      idNoBling: item.id ? String(item.id) : null,
      produtoId: produto?.id ?? null,
      sku: produto?.sku ?? texto(item.codigo),
      titulo: texto(item.descricao) ?? produto?.tituloBase ?? "Item sem descrição",
      quantidade: Number(item.quantidade) || 0,
      precoUnitario,
      descontoPercentual: Math.round((Number(item.desconto) || 0) * 100) / 100,
      precoDeOrigem: precoUnitario,
    };
  });
  return {
    itens,
    descontoGeral: descontoEmReais(pedidoDoBling),
    ...freteDoBling(pedidoDoBling),
    // A transportadora da venda (24/12/2026, pedido do dono: editavel na edicao e enviada ao Bling).
    transportadoraNome: texto(pedidoDoBling?.transporte?.contato?.nome),
    ocCliente: texto(pedidoDoBling?.numeroPedidoCompra),
    observacoesNf: texto(pedidoDoBling?.observacoes),
    observacoesInternas: texto(pedidoDoBling?.observacoesInternas),
  };
}

/** O pedido do Bling resumido ao que a edicao pode mudar: dois iguais = ninguem mexeu no Bling no meio da edicao. */
export function assinaturaDoPedido(pedidoDoBling) {
  const p = pedidoDoBling ?? {};
  return JSON.stringify({
    contato: String(p.contato?.id ?? ""),
    situacao: Number(p.situacao?.id ?? 0),
    nota: Number(p.notaFiscal?.id ?? 0),
    total: centavos(p.total),
    itens: (p.itens ?? []).map((i) => [String(i.id ?? ""), String(i.codigo ?? ""), Number(i.quantidade) || 0, quatroCasas(i.valor), Number(i.desconto) || 0, String(i.descricao ?? "")]),
    desconto: [Number(p.desconto?.valor) || 0, String(p.desconto?.unidade ?? "REAL")],
    frete: [Number(p.transporte?.fretePorConta ?? 0), centavos(p.transporte?.frete), String(p.transporte?.contato?.nome ?? "")],
    parcelas: (p.parcelas ?? []).map((x) => [String(x.dataVencimento ?? ""), centavos(x.valor), Number(x.formaPagamento?.id ?? 0)]),
    textos: [String(p.numeroPedidoCompra ?? ""), String(p.observacoes ?? ""), String(p.observacoesInternas ?? "")],
  });
}

/** Tira do que volta ao Bling o que o GET devolve vazio (id 0, data zerada, texto vazio): mandado de volta, vira recusa. */
function semVazios(valor) {
  if (Array.isArray(valor)) return valor.map(semVazios).filter((v) => v !== undefined);
  if (valor && typeof valor === "object") {
    const saida = {};
    for (const [chave, bruto] of Object.entries(valor)) {
      const limpo = semVazios(bruto);
      if (limpo !== undefined) saida[chave] = limpo;
    }
    const chaves = Object.keys(saida);
    if (!chaves.length) return undefined;
    // { id: 0 } e a forma de o Bling dizer "nenhum" (vendedor, categoria, loja, forma de pagamento).
    if ("id" in saida && !Number(saida.id) && chaves.every((c) => c === "id" || typeof saida[c] === "object")) return undefined;
    return saida;
  }
  if (valor === null || valor === undefined || valor === "") return undefined;
  if (typeof valor === "string" && valor.startsWith("0000-00-00")) return undefined;
  return valor;
}

/** O que do pedido lido volta igual no PUT (o que nao for mandado o Bling apaga). */
const MANTIDOS = ["numero", "numeroLoja", "data", "dataSaida", "dataPrevista", "loja", "outrasDespesas", "categoria", "vendedor", "intermediador"];
const DO_ITEM = ["codigo", "unidade", "descricao", "descricaoDetalhada", "aliquotaIPI", "produto", "comissao", "naturezaOperacao"];

function itemOriginalParaOBling(item, { comId }) {
  const base = {};
  for (const chave of DO_ITEM) if (item[chave] !== undefined) base[chave] = item[chave];
  const limpo = semVazios(base) ?? {};
  return { ...(comId && item.id ? { id: item.id } : {}), ...limpo, quantidade: Number(item.quantidade) || 0, valor: precoCheio(item), desconto: Number(item.desconto) || 0 };
}

const parcelaParaOBling = (parcela) => ({
  dataVencimento: parcela.dataVencimento,
  valor: reais(centavos(parcela.valor)),
  ...(texto(parcela.observacoes) ? { observacoes: parcela.observacoes } : {}),
  ...(Number(parcela.formaPagamento?.id) > 0 ? { formaPagamento: { id: Number(parcela.formaPagamento.id) } } : {}),
});

/**
 * As parcelas do pedido para um total novo: as mesmas datas e formas, com os valores do `valoresNoTotal` (o Bling recusa
 * quando a soma difere do total). Sem parcelas no original, o Bling cria uma a vista.
 */
export function parcelasNoNovoTotal(pedidoDoBling, total, recebidas = []) {
  const originais = pedidoDoBling?.parcelas ?? [];
  if (!originais.length) return [];
  const valores = valoresNoTotal(originais.map((parcela) => parcela.valor), total, recebidas);
  return originais.map((parcela, indice) => parcelaParaOBling({ ...parcela, valor: valores[indice] }));
}

/** O operador escolheu um pagamento novo na tela? Sem forma, sem condicao e com 1 parcela, valem as parcelas do Bling. */
export function pagamentoFoiEscolhido(rascunho) {
  return Boolean(rascunho?.formaPagamento || rascunho?.condicaoNome || Number(rascunho?.parcelas) > 1 || Array.isArray(rascunho?.parcelasManuais) || Number(rascunho?.entradaPercentual) > 0 || Number(rascunho?.entradaValor) > 0);
}

/**
 * O pagamento da tela e outro, comparado ao da abertura (`original.pagamentoDoRise`, posto por `abrirEdicao`)? Igual, as
 * parcelas do Bling ficam como estao: refaze-las pela condicao contaria os prazos de hoje e empurraria os vencimentos.
 */
export function pagamentoMudou(original, rascunho) {
  return original?.pagamentoDoRise ? !mesmoPagamento(original.pagamentoDoRise, rascunho) : pagamentoFoiEscolhido(rascunho);
}

const COM_TRANSPORTADORA = new Set(["CIF", "FOB", "GRATIS"]);

/**
 * Frete que vai no PUT: o original enquanto o operador nao mexeu no campo; mexido, a regra do Rise (so o CIF cobra).
 * A transportadora (24/12/2026) so troca quando o frete da tela tem transporte (CIF, FOB, gratis) E o nome mudou: vai
 * pelo nome, sem o `id` do contato antigo; apagada na tela, sai do pedido. Fora disso a do Bling volta como veio (a
 * venda "a combinar" nao mostra o campo, e salvar nao pode apagar a transportadora que o Bling tem).
 */
function transporteDaEdicao(original, rascunho) {
  const antes = freteDoBling(original);
  const mexeu = antes.fretePorConta !== rascunho.fretePorConta || centavos(antes.frete) !== centavos(rascunho.frete);
  const base = semVazios(original?.transporte ?? {}) ?? {};
  const nomeAntes = texto(original?.transporte?.contato?.nome);
  const nomeAgora = texto(rascunho.transportadoraNome);
  const trocou = COM_TRANSPORTADORA.has(rascunho.fretePorConta) && nomeAgora !== nomeAntes;
  if (trocou) {
    if (nomeAgora) base.contato = { nome: nomeAgora };
    else delete base.contato;
  }
  if (!mexeu) return { transporte: base, frete: reais(centavos(original?.transporte?.frete)) };
  const frete = totaisDoRascunho(rascunho).frete;
  return { transporte: { ...base, fretePorConta: FRETE_NO_BLING[rascunho.fretePorConta] ?? 0, frete }, frete };
}

/**
 * O que so o Rise guarda da venda, posto nos campos lidos do Bling (24/12/2026): prazo e observacao de cada item (casados
 * pelo codigo, o primeiro ainda nao usado; sem codigo, pela posicao), a garantia, a OC e o frete gratis. Ate ali, abrir a
 * edicao perdia tudo isso e o frete gratis voltava "a combinar" (o GET do Bling nao distingue os dois).
 * `venda` = `lerPedidoDeVenda`.
 */
export function comOsDadosDoRise(campos, venda) {
  const daVenda = (venda?.itens ?? []).map((item) => ({ sku: String(item.produto?.sku ?? item.codigoNaOrigem ?? "").toLowerCase(), prontaEntrega: item.prontaEntrega, prazoDiasUteis: item.prazoDiasUteis, observacao: item.observacaoDoItem }));
  const itens = (campos.itens ?? []).map((item, indice) => {
    const sku = String(item.sku ?? "").toLowerCase();
    let achado = sku ? daVenda.findIndex((extra) => extra && extra.sku === sku) : -1;
    if (achado < 0 && !sku && daVenda[indice] && !daVenda[indice].sku) achado = indice;
    if (achado < 0) return item;
    const extra = daVenda[achado];
    daVenda[achado] = null;
    return {
      ...item,
      ...(extra.prontaEntrega === false && Number(extra.prazoDiasUteis) > 0 ? { prontaEntrega: false, prazoDiasUteis: Number(extra.prazoDiasUteis) } : {}),
      ...(extra.observacao ? { observacao: extra.observacao } : {}),
    };
  });
  // Sem valor, o Bling nao distingue "a combinar" de gratis nem de CIF sem cobranca (o frete diluido da proposta): o Rise lembra.
  const lembrado = campos.fretePorConta === "A_COMBINAR" ? (venda?.freteDoRise?.porConta ?? null) : null;
  return {
    ...campos,
    itens,
    garantia: venda?.garantia ?? null,
    // O vendedor so mora no Rise: sem isto o Salvar da edicao gravaria um registro sem ele e a venda o perderia.
    vendedor: venda?.vendedor ?? null,
    ocCliente: campos.ocCliente ?? venda?.ocDoCliente ?? null,
    ...(lembrado === "GRATIS" ? { fretePorConta: "GRATIS", frete: Number(venda.freteDoRise.valor) || 0 } : {}),
    // Valor 0 sempre: se o Bling esta sem frete, por aqui nunca se volta a cobrar.
    ...(lembrado === "CIF" ? { fretePorConta: "CIF", frete: 0 } : {}),
  };
}

/**
 * A edicao muda alguma coisa que mora no Bling? (24/12/2026: o dono mudou so a observacao de um item, o Salvar mandou o
 * pedido inteiro e o Bling recusou com "Informacoes identicas a ultima venda salva"; a observacao nao foi gravada.)
 * Falso = so mudou o que fica no Rise (observacao e prazo do item, garantia, vendedor): o Salvar grava no Rise e nem
 * chama o Bling. O cliente trocado e conferido por quem chama (precisa do banco). Na duvida, devolve verdadeiro.
 */
export function edicaoMudaOBling(original, rascunho) {
  if (pagamentoMudou(original, rascunho)) return true;
  const antes = rascunhoDoPedidoDoBling(original, []);
  const itens = rascunho?.itens ?? [];
  if (itens.length !== antes.itens.length) return true;
  const mudouItem = itens.some((item, indice) => {
    const era = antes.itens[indice];
    if (String(item.idNoBling ?? "") !== String(era.idNoBling ?? "")) return true;
    if (Number(item.quantidade) !== Number(era.quantidade) || quatroCasas(item.precoUnitario) !== quatroCasas(era.precoUnitario)) return true;
    if (item.descontoTipo === "VALOR" ? centavos(item.descontoValor) !== 0 || Number(era.descontoPercentual) !== 0 : centavos(item.descontoPercentual) !== centavos(era.descontoPercentual)) return true;
    return texto(item.titulo) !== texto(era.titulo);
  });
  if (mudouItem) return true;
  const totais = totaisDoRascunho(rascunho);
  if (centavos(totais.desconto) + centavos(totais.descontoEmReaisDosItens) !== centavos(antes.descontoGeral)) return true;
  // O frete gratis e o CIF sem valor que so o Rise lembra (o Bling devolve "a combinar" sem valor) nao sao mudanca no pedido.
  const soDoRise = antes.fretePorConta === "A_COMBINAR" && (rascunho.fretePorConta === "GRATIS" || (rascunho.fretePorConta === "CIF" && centavos(rascunho.frete) === 0));
  if (!soDoRise && (antes.fretePorConta !== rascunho.fretePorConta || centavos(antes.frete) !== centavos(rascunho.frete))) return true;
  if (COM_TRANSPORTADORA.has(rascunho.fretePorConta) && texto(rascunho.transportadoraNome) !== antes.transportadoraNome) return true;
  return texto(rascunho.ocCliente) !== antes.ocCliente || texto(rascunho.observacoesNf) !== antes.observacoesNf || texto(rascunho.observacoesInternas) !== antes.observacoesInternas;
}

/** A resposta do Bling ao PUT de um pedido igual ao que ele ja tem (HTTP 400, medida em 24/12/2026 na Venda 36900). */
export function blingDisseIdentico(resposta, detalhe = "") {
  return Number(resposta?.status) === 400 && /id[eê]ntic/i.test(`${detalhe} ${JSON.stringify(resposta?.dados ?? resposta?.data ?? resposta?.corpo ?? "")}`);
}

/**
 * O total que o Bling vai calcular para a edicao (produtos - desconto + o frete que vai): e o que as parcelas tem de somar.
 */
export function totalDaEdicao(original, rascunho) {
  const totais = totaisDoRascunho(rascunho);
  const { frete } = transporteDaEdicao(original, rascunho);
  return reais(Math.max(0, centavos(totais.produtos) - centavos(totais.desconto) + centavos(frete)));
}

/** O que impede o "Salvar no Bling" (vazio = pode). `produtosNoBling`: Map do produtoId para o id no Bling (ou null). */
export function impedimentosDeSalvarEdicao(rascunho, original, produtosNoBling = new Map()) {
  const motivos = [];
  const itens = rascunho?.itens ?? [];
  if (!itens.length) motivos.push("A venda precisa de ao menos um item.");
  const doPedido = new Set((original?.itens ?? []).map((i) => String(i.id)));
  const novos = itens.filter((item) => !(item.idNoBling && doPedido.has(String(item.idNoBling))));
  const foraDoBling = [...new Set(novos.filter((item) => item.produtoId && !produtosNoBling.get(item.produtoId)).map((item) => item.sku ?? item.titulo))];
  if (foraDoBling.length) motivos.push(`Sem cadastro no Bling: ${foraDoBling.join(", ")}.`);
  if (!rascunho?.clienteId && !Number(original?.contato?.id)) motivos.push("Escolha o cliente.");
  if (itens.length && totalDaEdicao(original, rascunho) > 0 && !pagamentoDefinido(rascunho)) motivos.push(FALTA_O_PAGAMENTO);
  return motivos;
}

/**
 * O corpo do PUT. Parte do pedido lido e troca: contato, itens, desconto geral, frete, OC, observacoes e parcelas.
 * O item que ja era do pedido (mesmo `idNoBling` e mesmo codigo) vai com o `id` e os campos que o Rise nao edita (unidade,
 * IPI, comissao); o novo vai pelo produto do Rise. `parcelas` ja vem prontas de quem chama (as do Bling no novo total, ou
 * as da condicao escolhida).
 */
export function corpoDaEdicao(original, rascunho, { contatoId, produtosNoBling = new Map(), parcelas = [] }) {
  const porId = new Map((original?.itens ?? []).map((item) => [String(item.id), item]));
  const totais = totaisDoRascunho(rascunho);
  const { transporte } = transporteDaEdicao(original, rascunho);
  const corpo = {};
  for (const chave of MANTIDOS) {
    const limpo = semVazios(original?.[chave]);
    if (limpo !== undefined) corpo[chave] = limpo;
  }
  corpo.contato = { id: Number(contatoId) };
  corpo.itens = (rascunho.itens ?? []).map((item) => {
    const antes = item.idNoBling ? porId.get(String(item.idNoBling)) : null;
    const mesmo = antes && String(antes.codigo ?? "").toLowerCase() === String(item.sku ?? "").toLowerCase();
    // Desconto do item em R$ (24/12/2026): a linha vai cheia e os reais dela entram no desconto geral, logo abaixo (o
    // Bling so guarda desconto de item em %).
    const edicao = { descricao: item.titulo, quantidade: Number(item.quantidade), valor: quatroCasas(item.precoUnitario), desconto: item.descontoTipo === "VALOR" ? 0 : Number(item.descontoPercentual) || 0 };
    if (mesmo) return { ...itemOriginalParaOBling(antes, { comId: true }), ...edicao };
    // Item sem cadastro no Rise (23/12/2026): linha solta, sem produto (e sem codigo quando nao ha).
    if (!item.produtoId) return { ...(item.sku ? { codigo: item.sku } : {}), unidade: "UN", ...edicao };
    return { produto: { id: Number(produtosNoBling.get(item.produtoId)) }, codigo: item.sku, unidade: "UN", ...edicao };
  });
  corpo.desconto = { valor: reais(centavos(totais.desconto) + centavos(totais.descontoEmReaisDosItens)), unidade: "REAL" };
  if (Object.keys(transporte).length) corpo.transporte = transporte;
  if (rascunho.ocCliente) corpo.numeroPedidoCompra = rascunho.ocCliente;
  if (rascunho.observacoesNf) corpo.observacoes = rascunho.observacoesNf;
  if (rascunho.observacoesInternas) corpo.observacoesInternas = rascunho.observacoesInternas;
  if (parcelas.length) corpo.parcelas = parcelas;
  return corpo;
}

/**
 * O corpo do Desfazer: o pedido como era quando a edicao abriu. Os itens vao SEM o `id`: a edicao pode ter apagado a linha
 * antiga, e um id que nao existe mais seria recusa; o Bling recria as linhas.
 */
export function corpoParaDesfazer(original) {
  const corpo = {};
  for (const chave of MANTIDOS) {
    const limpo = semVazios(original?.[chave]);
    if (limpo !== undefined) corpo[chave] = limpo;
  }
  corpo.contato = { id: Number(original?.contato?.id) };
  corpo.itens = (original?.itens ?? []).map((item) => itemOriginalParaOBling(item, { comId: false }));
  corpo.desconto = { valor: Number(original?.desconto?.valor) || 0, unidade: String(original?.desconto?.unidade ?? "REAL") };
  const transporte = semVazios(original?.transporte ?? {});
  if (transporte) corpo.transporte = transporte;
  for (const chave of ["numeroPedidoCompra", "observacoes", "observacoesInternas"]) if (texto(original?.[chave])) corpo[chave] = original[chave];
  const parcelas = (original?.parcelas ?? []).map(parcelaParaOBling);
  if (parcelas.length) corpo.parcelas = parcelas;
  return corpo;
}
