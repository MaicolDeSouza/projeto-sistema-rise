/**
 * O que cada pessoa pode receber de um pedido de venda (Acessos, lancamento 2: dado sensivel e cortado NO SERVIDOR, nao
 * so escondido na tela; o que vai como propriedade de um componente de cliente chega inteiro ao navegador).
 *
 * - Sem `dado.pessoalDoCliente` (ver): sai o documento, o telefone, o e-mail e o endereco do comprador e do cliente.
 * - Sem `dado.custo` (ver): sai a estimativa, o real, os lucros, o Mercado Pago e o custo congelado de cada item.
 * - Sem `dado.localizacao` (ver): sai a localizacao do produto de cada item.
 * - Sem `dado.financeiro` (ver): saem as contas a receber da venda.
 *
 * Sem imports: `pode(id, nivel)` e o da sessao de Acessos.
 */

const PESSOAIS_DO_CLIENTE = ["documento", "telefone", "email", "enderecos", "emailsNotaFiscal"];

export function projetarPedido(pedido, pode) {
  if (!pedido) return pedido;
  const vePessoal = pode("dado.pessoalDoCliente", "ver");
  const veCusto = pode("dado.custo", "ver");
  const veLocal = pode("dado.localizacao", "ver");
  const veFinanceiro = pode("dado.financeiro", "ver");
  if (vePessoal && veCusto && veLocal && veFinanceiro) return pedido;
  const copia = { ...pedido };
  if (!veFinanceiro) delete copia.contas;
  if (!vePessoal) {
    // `emailsDaNota` (24/12/2026): os e-mails que recebem o XML e o DANFE sao dado pessoal como o e-mail do cliente.
    Object.assign(copia, { documentoDoComprador: null, telefoneDoComprador: null, emailDoComprador: null, enderecoDeEntrega: null, emailsDaNota: null });
    // O CEP de entrega vai dentro da simulacao de frete (27/12/2026).
    if (copia.freteDoRise?.cotacao) copia.freteDoRise = { ...copia.freteDoRise, cotacao: { ...copia.freteDoRise.cotacao, cepDestino: null } };
    // Os extras crus repetem esse CEP e os e-mails da nota; a tela usa so os campos ja resolvidos.
    if (copia.extrasDoRise) {
      const { emailsNf: _emails, freteCombinado, ...extras } = copia.extrasDoRise;
      copia.extrasDoRise = freteCombinado ? { ...extras, freteCombinado: { ...freteCombinado, cotacao: null, antes: null } } : extras;
    }
    if (copia.cliente) {
      copia.cliente = { ...copia.cliente };
      for (const campo of PESSOAIS_DO_CLIENTE) delete copia.cliente[campo];
    }
  }
  if (!veCusto) {
    Object.assign(copia, { estimativa: null, real: null, lucroEstimado: null, lucroReal: null, mercadoPago: null });
    copia.itens = (copia.itens ?? []).map((item) => ({ ...item, custoUnitarioCongelado: null, custoOrigem: null }));
  }
  if (!veLocal) copia.itens = (copia.itens ?? []).map((item) => (item.produto ? { ...item, produto: { ...item.produto, localizacao: null } } : item));
  return copia;
}

/**
 * A linha da lista de pedidos: sem `dado.custo`, sem os lucros (a coluna some e o numero nao vai junto); sem
 * `dado.localizacao`, sem a localizacao do item no estoque; sem `dado.financeiro`, sem o estado das contas a receber.
 */
export function projetarLinhaDaLista(linha, pode) {
  let copia = linha;
  if (!pode("dado.custo", "ver")) copia = { ...copia, lucroEstimado: null, lucroReal: null, mercadoPago: null };
  if (!pode("dado.financeiro", "ver")) copia = { ...copia, contas: undefined };
  if (!pode("dado.localizacao", "ver")) {
    if (copia.item) copia = { ...copia, item: { ...copia.item, localizacao: null } };
    // A lista de itens do "Enviar hoje" (05/12/2026) leva a localizacao de cada um: sai junto.
    if (Array.isArray(copia.itens)) copia = { ...copia, itens: copia.itens.map((item) => ({ ...item, localizacao: null })) };
    // O quadro do "Diversos (N itens)" (23/12/2026) tem a coluna Localizacao: sai tambem.
    if (Array.isArray(copia.diversos)) copia = { ...copia, diversos: copia.diversos.map((item) => ({ ...item, localizacao: null })) };
  }
  return copia;
}

/** Os clientes da janela Vincular cliente: sem o dado pessoal, sem o documento. */
export function projetarClientesDaBusca(clientes, pode) {
  if (pode("dado.pessoalDoCliente", "ver")) return clientes;
  return clientes.map((cliente) => ({ ...cliente, documento: null }));
}
