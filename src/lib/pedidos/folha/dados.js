/**
 * Folha de separacao (05/12/2026, spec 2026-12-05-folha-de-separacao-design.md): o que cada bloco do papel mostra,
 * montado a partir das vendas ja lidas do banco. Puro: sem banco e sem rede, para o PDF e o teste usarem a mesma conta
 * (a conferencia de vendas tambem le `linhasDaVenda` e `codigoDaVenda` daqui).
 */

import { formatarCep } from "@/lib/documentos";
import { FIM_DO_DIA, horaEmSaoPaulo } from "@/lib/pedidos/despacho";
import { envioQueVale } from "@/lib/pedidos/freteCombinado";
import { diaEmSaoPaulo } from "@/lib/pedidos/horaDaVenda";

const FUSO = "America/Sao_Paulo";
const SERVICO = "Serviço";
const SEM_ENVIO = "Envio não informado";

/** O `logistic_type` do ML na fala da bancada. Lista fechada: tipo novo cai no nome do servico, nunca num rotulo errado. */
const ENVIO_DO_ML = {
  xd_drop_off: "Levar à agência",
  drop_off: "Levar aos Correios",
  cross_docking: "Coleta do Mercado Livre",
  self_service: "Entrega Flex",
  fulfillment: "Full",
};

/** Bling e Loja Integrada primeiro: sao as que o operador ainda precisa faturar; o ML ja chega com a etiqueta. */
const ORDEM_DOS_CANAIS = ["BLING", "LOJA_INTEGRADA", "MERCADO_LIVRE"];

const texto = (valor) => {
  const t = typeof valor === "string" ? valor.trim() : valor === null || valor === undefined ? "" : String(valor).trim();
  return t || null;
};
const dataValida = (valor) => {
  if (valor === null || valor === undefined || valor === "") return null;
  const data = new Date(valor);
  return Number.isNaN(data.getTime()) ? null : data;
};
const soDigitos = (valor) => String(valor ?? "").replace(/\D/g, "");

/**
 * As vendas que ainda estao nas maos do operador (paga, aguardando pecas, em separacao). Ate 18/12/2026 so elas tinham o
 * quadradinho e saiam na folha; o dono pediu o quadradinho em TODAS as vendas, para poder separar qualquer uma. A lista
 * continua valendo para a conferencia (`podeConferir`) e para o que o "Imprimir" muda para Em separacao (so paga e
 * aguardando pecas, `marcarParaAFolha`): imprimir uma venda enviada ou cancelada nao mexe no status dela.
 */
export const STATUS_DA_FOLHA = ["PAGO", "AGUARDANDO_PECAS", "EM_SEPARACAO"];
/** A venda pode ser marcada para a folha? Qualquer venda gravada (a mesma regra na tela, que desenha o quadradinho, e no banco, que le). */
export const vaiNaFolha = (venda) => Boolean(venda?.id);

// O que a folha de separacao marca: a venda paga ou esperando peca ainda nao foi impressa; impressa, ela fica em separacao.
export const STATUS_QUE_A_FOLHA_MARCA = ["PAGO", "AGUARDANDO_PECAS"];

/** Falta imprimir a folha desta linha da lista? (a conferida sem folha ja passou por isso) */
export const faltaImprimirAFolha = (linha) => STATUS_QUE_A_FOLHA_MARCA.includes(linha?.status) && !linha.conferida;

/** O que vai no codigo de barras e no rodape do bloco: "PV311". */
export function codigoDaVenda(numero) {
  return `PV${numero}`;
}

/**
 * As linhas que o separador pega na prateleira. `itens` = os itens da venda (a `quantidade` ja vem em pecas do produto,
 * inclusive no "Kit de N" do anuncio); `produtosPorId` = Map (ou objeto) dos produtos com `componentes`; `faltas` = o
 * `PedidoDeVenda.pecas.pecas`. Kit de composicao sai peca a peca; produto com pecas proprias sai pronto (quem monta e a
 * ordem de producao); a mesma peca vinda de dois itens vira uma linha somada.
 * @returns {{ produtoId: string|null, codigo: string, titulo: string, localizacao: string, quantidade: number, falta: number, servico: boolean }[]}
 */
export function linhasDaVenda(itens, produtosPorId, { faltas = [] } = {}) {
  const ler = (id) => (id ? (produtosPorId instanceof Map ? produtosPorId.get(id) : produtosPorId?.[id]) ?? null : null);
  const porChave = new Map();
  const somar = (chave, linha) => {
    if (!(linha.quantidade > 0)) return;
    const ja = porChave.get(chave);
    if (ja) ja.quantidade += linha.quantidade;
    else porChave.set(chave, linha);
  };
  const doProduto = (produto, quantidade) => ({
    produtoId: produto.id,
    codigo: texto(produto.sku) ?? "",
    titulo: texto(produto.tituloBase) ?? "",
    localizacao: produto.servico ? SERVICO : texto(produto.localizacao) ?? "",
    quantidade,
    falta: 0,
    servico: Boolean(produto.servico),
  });

  for (const item of Array.isArray(itens) ? itens : []) {
    const quantidade = Number(item?.quantidade ?? 0);
    if (!(quantidade > 0)) continue;
    const produto = ler(item?.produtoId);
    if (!produto) {
      // Anuncio que nao esta no Rise: o que a origem disse, sem prateleira.
      const codigo = texto(item?.codigoNaOrigem) ?? "";
      const titulo = texto(item?.titulo) ?? "";
      somar(`fora:${codigo}|${titulo}`, { produtoId: null, codigo, titulo, localizacao: "", quantidade, falta: 0, servico: false });
      continue;
    }
    if (produto.tipo === "COMPOSICAO" && !produto.servico) {
      for (const peca of produto.componentes ?? []) {
        const daPeca = ler(peca.componenteId);
        const unidades = Number(peca.quantidade ?? 0) * quantidade;
        if (daPeca) somar(daPeca.id, doProduto(daPeca, unidades));
        // Peca apagada do cadastro: a linha sai mesmo assim, apontando o kit, para a falta nao passar em branco.
        else somar(`peca:${peca.componenteId}`, { produtoId: peca.componenteId ?? null, codigo: "", titulo: `Peça do kit ${texto(produto.sku) ?? ""}`.trim(), localizacao: "", quantidade: unidades, falta: 0, servico: false });
      }
      continue;
    }
    somar(produto.id, doProduto(produto, quantidade));
  }

  const faltaDe = new Map((Array.isArray(faltas) ? faltas : []).map((f) => [f?.produtoId, Number(f?.falta ?? 0)]));
  const linhas = [...porChave.values()].map((linha) => ({ ...linha, falta: linha.produtoId && faltaDe.get(linha.produtoId) > 0 ? faltaDe.get(linha.produtoId) : 0 }));
  // A9 antes de A10 e "B" depois de "A"; sem localizacao depois de todas; servico por ultimo (nao sai da prateleira).
  const grupo = (linha) => (linha.servico ? 2 : linha.localizacao ? 0 : 1);
  return linhas.sort((a, b) => grupo(a) - grupo(b) || a.localizacao.localeCompare(b.localizacao, "pt-BR", { numeric: true }) || a.codigo.localeCompare(b.codigo, "pt-BR", { numeric: true }));
}

/**
 * Como a venda sai: no ML, o tipo de logistica na fala da bancada; fora dele, o servico (ou a transportadora). `envioDoRise`
 * = a etiqueta comprada pelo Rise para o pedido do Bling (`{ servico, transportadora }`), que vale mais que o lido do Bling.
 */
export function envioDaFolha(pedido, envioDoRise = null) {
  const lido = envioQueVale(pedido);
  const envio = lido && typeof lido === "object" ? lido : {};
  if (pedido?.origem === "MERCADO_LIVRE" && ENVIO_DO_ML[envio.tipo]) return ENVIO_DO_ML[envio.tipo];
  return texto(envioDoRise?.servico) ?? texto(envioDoRise?.transportadora) ?? texto(envio.servico) ?? texto(envio.transportadora) ?? SEM_ENVIO;
}

/** O prazo de despacho no cabecalho do bloco. `atrasado` pinta o texto: a folha nao decide nada com ele. */
export function prazoDaFolha(despacharAte, agora = new Date()) {
  const limite = dataValida(despacharAte);
  if (!limite) return { texto: "", atrasado: false };
  if (limite.getTime() < new Date(agora).getTime()) return { texto: "Atrasado", atrasado: true };
  if (diaEmSaoPaulo(limite) === diaEmSaoPaulo(agora)) {
    const hora = horaEmSaoPaulo(limite);
    return { texto: hora === FIM_DO_DIA ? "enviar hoje" : `até hoje ${hora}`, atrasado: false };
  }
  return { texto: `enviar até ${limite.toLocaleDateString("pt-BR", { timeZone: FUSO, day: "2-digit", month: "2-digit" })}`, atrasado: false };
}

/**
 * As observacoes do bloco: so a do cliente (marcada "Cliente:"). A do Rise saiu da folha em 24/12/2026 (pedido do dono:
 * o "recado para quem separa" nao existe mais; ela virou a observacao interna da venda). Vazia nao entra.
 */
export function observacoesDaFolha({ observacaoDoCliente = null } = {}) {
  const doCliente = texto(observacaoDoCliente);
  return doCliente ? [`Cliente: ${doCliente}`] : [];
}

/**
 * O que foi lido do banco, sem o que quem imprime nao pode ver (a mesma regra da tela da venda): sem
 * `dado.pessoalDoCliente` a folha sai sem o endereco de entrega (fica o nome do comprador, que a lista de Vendas ja
 * mostra); sem `dado.localizacao`, sem a prateleira. Devolve copias: o lido nao muda.
 * @param {{ pedidos: object[], produtosPorId: Map<string, object> }} lido
 * @param {(recurso: string, nivel: string) => boolean} pode
 */
export function folhaPeloAcesso({ pedidos, produtosPorId }, pode) {
  const vePessoal = pode("dado.pessoalDoCliente", "ver");
  const veLocal = pode("dado.localizacao", "ver");
  return {
    pedidos: vePessoal ? pedidos : pedidos.map((pedido) => ({ ...pedido, enderecoDeEntrega: null })),
    produtosPorId: veLocal ? produtosPorId : new Map([...produtosPorId].map(([id, produto]) => [id, { ...produto, localizacao: null }])),
  };
}

/** "Rua das Flores, 120, ap 32 · Centro · Curitiba/PR"; cada parte que falta some sem deixar separador. */
function enderecoNumaLinha(endereco) {
  const e = endereco && typeof endereco === "object" ? endereco : {};
  const rua = [texto(e.endereco), texto(e.numero), texto(e.complemento)].filter(Boolean).join(", ");
  const cidade = [texto(e.cidade), texto(e.uf)].filter(Boolean).join("/");
  return [rua, texto(e.bairro), cidade].filter(Boolean).join(" · ");
}

/** Quem e o cliente para "outra venda dele nesta folha": o cadastro; sem ele, o documento; sem os dois, ninguem. */
function chaveDoCliente(pedido) {
  if (pedido?.clienteId) return `cliente:${pedido.clienteId}`;
  const documento = soDigitos(pedido?.documentoDoComprador);
  return documento ? `documento:${documento}` : null;
}

/**
 * A folha inteira. `pedidos` = as vendas com `itens`; `enviosDoRise` = Map pedidoId -> etiqueta do Rise. A ordem dos
 * blocos e Bling, Loja Integrada, Mercado Livre e, dentro do canal, da venda mais antiga para a mais nova.
 * @returns {{ impressaEm: Date, total: number, blocos: object[] }}
 */
export function montarFolha(pedidos, produtosPorId, { agora = new Date(), enviosDoRise = new Map() } = {}) {
  const posicao = (pedido) => {
    const i = ORDEM_DOS_CANAIS.indexOf(pedido?.canal ?? pedido?.origem);
    return i === -1 ? ORDEM_DOS_CANAIS.length : i;
  };
  const instante = (pedido) => dataValida(pedido?.dataDaVenda)?.getTime() ?? 0;
  const ordenados = [...(Array.isArray(pedidos) ? pedidos : [])].sort((a, b) => posicao(a) - posicao(b) || instante(a) - instante(b) || Number(a?.numeroDaVenda ?? 0) - Number(b?.numeroDaVenda ?? 0));
  const total = ordenados.length;
  const blocos = ordenados.map((pedido, i) => {
    const endereco = pedido.enderecoDeEntrega && typeof pedido.enderecoDeEntrega === "object" ? pedido.enderecoDeEntrega : {};
    const data = dataValida(pedido.dataDaVenda);
    const chave = chaveDoCliente(pedido);
    return {
      id: pedido.id,
      numeroDaVenda: pedido.numeroDaVenda,
      codigoDeBarras: codigoDaVenda(pedido.numeroDaVenda),
      canal: pedido.canal ?? pedido.origem ?? null,
      dataDaVenda: data ? data.toLocaleDateString("pt-BR", { timeZone: FUSO, day: "2-digit", month: "2-digit", year: "numeric" }) : "",
      contador: `${i + 1} de ${total}`,
      envio: envioDaFolha(pedido, enviosDoRise instanceof Map ? enviosDoRise.get(pedido.id) ?? null : null),
      prazo: prazoDaFolha(pedido.despacharAte, agora),
      destinatario: texto(endereco.nome) ?? texto(pedido.nomeDoComprador) ?? "",
      endereco: enderecoNumaLinha(endereco),
      cep: formatarCep(endereco.cep),
      linhas: linhasDaVenda(pedido.itens, produtosPorId, { faltas: pedido.pecas?.pecas ?? [] }),
      observacoes: observacoesDaFolha(pedido),
      outrasVendasDoCliente: chave ? ordenados.filter((outro) => outro !== pedido && chaveDoCliente(outro) === chave).map((outro) => outro.numeroDaVenda) : [],
    };
  });
  return { impressaEm: new Date(agora), total, blocos };
}
