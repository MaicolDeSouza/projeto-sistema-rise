import { readFile } from "node:fs/promises";

import sharp from "sharp";

import { abreviarPagamento } from "@/components/pedidos/formato";
import { caminhoDe } from "@/lib/arquivos";
import { logoDaEmpresa } from "@/lib/compras/dadosDoPdf";
import { lerDadosDaEmpresa } from "@/lib/compras/empresa";
import { formatoDeMoeda } from "@/lib/dinheiro";
import { codigoVendido } from "@/lib/pedidos/codigo";
import { assinarPdf } from "@/lib/propostas/assinatura";
import { certificadoParaAssinar } from "@/lib/propostas/certificado";
import { COLUNAS, conteudoDaProposta } from "@/lib/propostas/conteudo";
import { pdfDaProposta } from "@/lib/propostas/pdf";
import { dataBR, hojeEmSaoPaulo, prazoDaFaixa, textoDoPrazo } from "@/lib/propostas/regras";

/**
 * O PEDIDO DE VENDA como o cliente le, no PDF e no link publico (pedido do dono em 24/12/2026: "quero que fique similar
 * ao pdf da proposta" e, ao ver a 1a versao, "deve ficar bem mais proximo a proposta"). E a MESMA pagina da proposta
 * (`pdfDaProposta` e `htmlDaProposta` desenham; aqui so se monta o conteudo): titulo "PEDIDO DE VENDA", "Numero do
 * pedido" (o da venda no Rise) e "Data do pedido", as mesmas caixas, a faixa de 6 colunas com "OC do cliente" no lugar
 * da validade, a mesma tabela de itens (com "Codigo 4hobby"; Prazo so quando variam; a observacao do item na faixa
 * amarela), o quadro do total, Observacoes, "Para a nota fiscal" e, so quando existem, "Nota fiscal e rastreio".
 *
 * NUNCA entra: custo, lucro, taxas do canal, observacoes internas nem anexos. `pedido` = `lerPedidoDeVenda` SEM a
 * projecao por acesso: quem abre o link e o proprio cliente, e quem gera o PDF ve a venda.
 */

const moeda = formatoDeMoeda();
const unitario = formatoDeMoeda({ minimumFractionDigits: 2, maximumFractionDigits: 4 });
const centavos = (valor) => Math.round((Number(valor) || 0) * 100);
const NOTA_AUTORIZADA = new Set(["autorizada", "emitida_danfe", "authorized"]);

/** Quantos o cliente comprou na linha (no kit do ML, os kits) e o desconto em reais dela: a mesma conta da tela. */
const vendidos = (item) => (item.quantidadeDoKit > 1 ? Math.round(item.quantidade / item.quantidadeDoKit) : Number(item.quantidade) || 0);
const descontoDaLinha = (item) => Math.max(0, centavos(vendidos(item) * (Number(item.precoUnitario) || 0)) - centavos(item.total)) / 100;

function totaisDoDocumento(pedido) {
  const cheio = (pedido.itens ?? []).reduce((soma, item) => soma + centavos(item.total) + centavos(descontoDaLinha(item)), 0);
  const frete = centavos(pedido.freteCobrado);
  const total = centavos(pedido.total);
  const desconto = cheio + frete - total;
  if (desconto < 0) return { subtotal: Number(pedido.totalProdutos) || 0, desconto: Number(pedido.desconto) || 0, frete: frete / 100, total: total / 100 };
  return { subtotal: cheio / 100, desconto: desconto / 100, frete: frete / 100, total: total / 100 };
}

/** O endereco de entrega da venda (o do canal) no formato do cadastro, para as caixas do cabecalho. */
function enderecosDaVenda(pedido) {
  const doCadastro = (pedido.cliente?.enderecos ?? []).filter((e) => e.tipo === "GERAL");
  const e = pedido.enderecoDeEntrega;
  const entrega = e && (e.endereco || e.cidade || e.cep) ? [{ tipo: "ENTREGA", logradouro: e.endereco ?? "", numero: e.numero ?? "", complemento: e.complemento ?? "", bairro: e.bairro ?? "", cidade: e.cidade ?? "", uf: e.uf ?? "", cep: e.cep ?? "" }] : [];
  return [...doCadastro, ...entrega];
}

/** "Condições de pagamento": a condicao (ou as parcelas) e, embaixo, a forma. So o que o canal informou. */
function pagamentoDaVenda(pedido) {
  const pagamentos = Array.isArray(pedido.pagamento) ? pedido.pagamento : [];
  if (!pagamentos.length) return "—";
  const formas = [...new Set(pagamentos.map((pg) => abreviarPagamento(pg)).filter(Boolean))].join(" / ");
  const condicao = pagamentos.find((pg) => pg.observacao)?.observacao ?? null;
  const comVencimento = pagamentos.filter((pg) => pg.vencimento);
  const parcelas = comVencimento.length > 1 ? `${comVencimento.length} parcelas` : !comVencimento.length && Number(pagamentos[0].parcelas) > 1 ? `${Number(pagamentos[0].parcelas)}x` : null;
  return [condicao ?? parcelas ?? (comVencimento.length === 1 ? "1 parcela" : "À vista"), formas ? `Método: ${formas}` : null].filter(Boolean).join("\n");
}

function envioDaVenda(pedido) {
  if (pedido.soServico) return "—";
  const envio = pedido.envio ?? {};
  return [envio.transportadora, envio.servico && envio.servico !== envio.transportadora ? envio.servico : null].filter(Boolean).join("\n") || "A combinar";
}

/** A linha "Nota fiscal e rastreio": so o que existe (nota autorizada e codigo de rastreio). */
function notaERastreio(pedido) {
  const nf = pedido.nf;
  const nota = nf?.numero && NOTA_AUTORIZADA.has(String(nf.status ?? "").toLowerCase()) ? `Nota fiscal ${nf.numero}${nf.serie ? ` (série ${nf.serie})` : ""}${nf.chave ? `\nChave de acesso: ${nf.chave}` : ""}` : null;
  const envio = pedido.envio ?? {};
  const rastreio = envio.rastreio ? `Rastreio: ${envio.rastreio}${envio.link ? `\n${envio.link}` : ""}` : null;
  return [nota, rastreio].filter(Boolean).join("\n");
}

/**
 * O conteudo do documento, no formato que `pdfDaProposta` e `htmlDaProposta` desenham (`extras.conteudo`).
 * @param {object} pedido `lerPedidoDeVenda`
 * @param {object|null} empresa `DadosDaEmpresa`
 */
export function conteudoDaVenda(pedido, empresa) {
  const totais = totaisDoDocumento(pedido);
  const itens = pedido.itens ?? [];
  // O cabecalho (empresa, contatos, banco, cliente e entrega) e montado pela propria proposta, a partir dos dados da venda.
  const base = conteudoDaProposta(
    {
      numero: pedido.numeroDaVenda,
      atualizadoEm: pedido.dataDaVenda,
      itens: [],
      totais,
      clienteNome: pedido.cliente?.nome ?? pedido.nomeDoComprador ?? "Cliente",
      clienteDocumento: pedido.cliente?.documento ?? pedido.documentoDoComprador ?? null,
      clienteTelefone: pedido.cliente?.telefone ?? pedido.telefoneDoComprador ?? null,
      clienteEmail: pedido.cliente?.email ?? pedido.emailDoComprador ?? null,
      cliente: { enderecos: enderecosDaVenda(pedido) },
      fretePorConta: "A_COMBINAR",
      observacoesCliente: pedido.observacaoDoCliente ?? null,
    },
    empresa,
  );
  const temDesconto = itens.some((item) => descontoDaLinha(item) > 0);
  const prazosVariam = pedido.temPrazoPorItem && new Set(itens.map((item) => textoDoPrazo(item))).size > 1;
  const oc = pedido.ocDoCliente ?? pedido.proposta?.oc ?? null;
  const linhasDeTotal = [["Subtotal", moeda.format(totais.subtotal)]];
  if (totais.desconto > 0) linhasDeTotal.push(["Desconto", `− ${moeda.format(totais.desconto)}`]);
  linhasDeTotal.push(["Frete", totais.frete > 0 ? moeda.format(totais.frete) : pedido.soServico ? "—" : "Sem cobrança"]);
  linhasDeTotal.push(["Impostos", "Inclusos"]);
  const blocos = [
    ["Para a nota fiscal", [oc ? `Pedido de compra (OC): ${oc}` : null, pedido.proposta ? `Venda a partir da proposta: ${pedido.proposta.numero}` : null].filter(Boolean).join("\n")],
    ["Nota fiscal e rastreio", notaERastreio(pedido)],
  ].filter(([, valor]) => String(valor ?? "").trim());
  return {
    ...base,
    cabecalho: "PEDIDO DE VENDA",
    titulo: `Pedido de venda ${pedido.numeroDaVenda}`,
    quadro: [
      ["Número do pedido", String(pedido.numeroDaVenda)],
      ["Data do pedido", dataBR(hojeEmSaoPaulo(new Date(pedido.dataDaVenda)))],
    ],
    faixa: [
      ["OC do cliente", oc || "—"],
      ["Condições de pagamento", pagamentoDaVenda(pedido)],
      // Prazo e garantia so existem na venda criada no Rise ou de proposta; ML e LI ficam com o travessao.
      ["Prazo de entrega", pedido.temPrazoPorItem ? prazoDaFaixa(itens) : "—"],
      ["Método de envio", envioDaVenda(pedido)],
      ["Garantia", pedido.garantia || "—"],
      // O vendedor da venda (24/12/2026); sem ele, o nome da loja, como sempre saiu.
      ["Vendedor", pedido.vendedor || "4hobby"],
    ],
    colunas: COLUNAS.filter((c) => c.chave !== "marca" && (c.chave !== "desconto" || temDesconto) && (c.chave !== "prazo" || prazosVariam)),
    itens: itens.map((item, indice) => ({
      id: item.id,
      celulas: {
        item: String(indice + 1),
        descricao: item.titulo ?? "",
        codigo: codigoVendido({ sku: item.produto?.sku, codigoNaOrigem: item.codigoNaOrigem, quantidadeDoKit: item.quantidadeDoKit }) || "—",
        marca: "",
        qtde: vendidos(item).toLocaleString("pt-BR", { maximumFractionDigits: 3 }),
        un: "UN",
        preco: unitario.format(Number(item.precoUnitario) || 0),
        desconto: descontoDaLinha(item) > 0 ? moeda.format(descontoDaLinha(item)) : "",
        total: moeda.format(Number(item.total) || 0),
        prazo: pedido.temPrazoPorItem ? textoDoPrazo(item) : "—",
      },
      obs: item.observacaoDoItem || null,
    })),
    linhasDeTotal,
    total: moeda.format(totais.total),
    blocos,
  };
}

/** A foto do produto de cada item em JPEG pequeno (o pdfkit nao desenha WebP); a que falta sai em branco. */
async function fotoDoItemDaVenda(item) {
  const produto = item.produto;
  if (!produto?.sku || !produto.foto) return null;
  try {
    const nome = decodeURIComponent(String(produto.foto).split("?")[0].split("/").pop());
    return await sharp(await readFile(caminhoDe(produto.sku, "IMAGEM", nome))).resize(96, 96, { fit: "contain", background: "#ffffff" }).flatten({ background: "#ffffff" }).jpeg({ quality: 82 }).toBuffer();
  } catch {
    return null;
  }
}

/** Empresa, conteudo, logo e fotos: o que as duas saidas (PDF e pagina) precisam. Nada aqui derruba o documento. */
export async function dadosDoDocumentoDaVenda(pedido) {
  const itens = pedido.itens ?? [];
  const [empresa, logo, ...fotos] = await Promise.all([lerDadosDaEmpresa(), logoDaEmpresa().catch(() => null), ...itens.map(fotoDoItemDaVenda)]);
  return { empresa, extras: { conteudo: conteudoDaVenda(pedido, empresa), logo, fotos: Object.fromEntries(itens.map((item, i) => [item.id, fotos[i]])) } };
}

export const nomeDoPdfDaVenda = (pedido, { assinado = false } = {}) => `Pedido-de-venda-${pedido.numeroDaVenda}${assinado ? "-assinado" : ""}.pdf`;

/**
 * O PDF do pedido de venda. Com certificado digital valido cadastrado (o mesmo e-CNPJ da proposta) sai com o selo e
 * assinado; sem ele, ou se a assinatura falhar, sai o PDF sem selo (o documento nunca trava por causa do certificado).
 * @returns {Promise<{ bytes: Buffer, assinado: boolean }>}
 */
export async function pdfDaVenda(pedido, agora = new Date()) {
  const [{ empresa, extras }, certificado] = await Promise.all([dadosDoDocumentoDaVenda(pedido), certificadoParaAssinar(agora).catch(() => null)]);
  if (certificado) {
    try {
      const comSelo = await pdfDaProposta(null, empresa, { ...extras, selo: { razaoSocial: certificado.razaoSocial, cnpj: certificado.cnpj, quando: agora } });
      // So ASCII no motivo: vai cru no dicionario da assinatura.
      const bytes = await assinarPdf(comSelo, { pfx: certificado.pfx, senha: certificado.senha, motivo: `Pedido de venda ${pedido.numeroDaVenda}`, local: "Caxias do Sul - RS", nome: certificado.razaoSocial, agora });
      return { bytes, assinado: true };
    } catch (erro) {
      console.error(`[venda ${pedido.numeroDaVenda}] não foi possível assinar o PDF: ${erro?.message ?? erro}`);
    }
  }
  return { bytes: await pdfDaProposta(null, empresa, extras), assinado: false };
}
