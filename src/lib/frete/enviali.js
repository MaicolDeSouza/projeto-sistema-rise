import { randomUUID } from "node:crypto";

import { config } from "@/lib/integracoes/config";
import { clienteLojaIntegrada, obterPersonalToken, urlDaLojaIntegrada } from "@/lib/integracoes/lojaIntegrada/client";
import { lerPedidoDeVenda } from "@/lib/pedidos/banco";
import { escolherEtiquetaEnviali } from "@/lib/pedidos/li";

/**
 * A etiqueta do Enviali (Loja Integrada) pelo Rise: gerar, imprimir e cancelar (pedido do dono em 24/12/2026, no desenho do
 * cartao Frete da venda). Tudo atras da trava `ENVIALI_ETIQUETA`, que nasce DESLIGADA e so se liga depois da 1a etiqueta
 * real conferida com o dono: as chamadas vem da documentacao da LI (`li-openapi/api.json`) e NENHUMA escrita foi medida
 * (lidos de verdade so a lista de etiquetas e a carteira). Gerar gasta o saldo da carteira do Enviali.
 *
 * Gerar = cotar (`POST /postage/estimate`) + comprar (`POST /postage/bill`) com o servico que o cliente escolheu na loja.
 * O pacote e o da conferencia da venda (embalagem e peso), como a etiqueta do Bling. Cancelar leva ate 2 dias uteis e o
 * valor volta depois (documentacao). Precos em centavos, medidas em cm inteiros e peso em gramas.
 */

const RAIZ = { base: "raiz" };
const cabecalho = () => ({ "x-correlation-id": randomUUID() });
const deuCerto = (resposta) => Boolean(resposta?.ok);
const detalhe = (resposta) => String(resposta?.dados?.title ?? resposta?.dados?.detail ?? resposta?.erro ?? "").slice(0, 160);
const recusa = (resposta, o) => ({ ok: false, erro: `O Enviali recusou ${o} (HTTP ${resposta?.status ?? "?"}${detalhe(resposta) ? `: ${detalhe(resposta)}` : ""}).` });
const centavos = (reais) => Math.round((Number(reais) || 0) * 100);

export function envialiLiberado(travas = config.travas) {
  if (!travas.envialiEtiqueta) return { ok: false, motivo: "Etiqueta do Enviali pelo Rise ainda desligada (ENVIALI_ETIQUETA): liga depois da 1ª etiqueta real conferida." };
  if (!travas.liEscrita) return { ok: false, motivo: "Escrita na Loja Integrada desligada (LI_ESCRITA)." };
  return { ok: true };
}

/** O pacote da conferencia no formato do Enviali; null sem embalagem ou sem peso. */
export function volumeDoEnviali(pedido) {
  const embalagem = pedido?.conferencia?.embalagem;
  if (!embalagem || !(Number(embalagem.pesoKg) > 0)) return null;
  const cm = (valor) => Math.max(1, Math.ceil(Number(valor) || 0));
  return { height: cm(embalagem.alturaCm), width: cm(embalagem.larguraCm), length: cm(embalagem.comprimentoCm), weight: Math.round(Number(embalagem.pesoKg) * 1000) };
}

function produtosDoEnviali(pedido, volume) {
  return (pedido.itens ?? []).map((item, indice) => ({
    id: String(item.idExterno ?? item.sku ?? indice + 1),
    sku: item.sku ?? null,
    name: String(item.nome ?? "").slice(0, 120),
    quantity: Number(item.quantidade) || 1,
    price: centavos(item.precoUnitario),
    // O Enviali pede o volume de cada produto; o pacote e um so (o da conferencia), entao vai nele o do pacote.
    volume,
    categories: null,
    parent_id: String(item.idExterno ?? item.sku ?? indice + 1),
  }));
}

/** O servico cotado igual ao que o cliente escolheu na loja ("PAC", "SEDEX"); null quando nao ha um so que case. */
export function servicoEscolhido(estimativas, pedido) {
  const alvo = String(pedido?.envio?.servico ?? "").trim().toLowerCase();
  const casam = (estimativas ?? []).filter((e) => alvo && [e?.name, e?.slug].some((nome) => String(nome ?? "").trim().toLowerCase() === alvo));
  return casam.length === 1 ? casam[0] : null;
}

export function corpoDaCotacaoDoEnviali(pedido, volume) {
  return {
    zipcode: String(pedido.enderecoDeEntrega?.cep ?? "").replace(/\D/g, ""),
    merchandise_value: centavos(pedido.totalProdutos),
    products: produtosDoEnviali(pedido, volume),
    order_date: new Date(pedido.dataDaVenda).toISOString(),
    options: { delivery_receipt: false, personal_delivery: false, insurance_coverage: false },
  };
}

export function corpoDaEtiquetaDoEnviali(pedido, volume, estimativa) {
  const entrega = pedido.enderecoDeEntrega ?? {};
  const so = (texto) => String(texto ?? "").replace(/\D/g, "") || null;
  return {
    postage: [
      {
        order: {
          id: String(pedido.numero),
          code: String(pedido.numero),
          merchandise_value: centavos(pedido.totalProdutos),
          date_time: new Date(pedido.dataDaVenda).toISOString(),
          products: produtosDoEnviali(pedido, volume),
          ...(pedido.nf?.chave ? { invoice: { access_key: pedido.nf.chave } } : {}),
        },
        recipient: {
          federal_document: so(pedido.documentoDoComprador ?? pedido.cliente?.documento),
          name: pedido.nomeDoComprador ?? pedido.cliente?.nome ?? null,
          email: pedido.emailDoComprador ?? pedido.cliente?.email ?? null,
          cellphone: so(pedido.telefoneDoComprador ?? pedido.cliente?.telefone),
          phone_number: null,
          address: {
            zipcode: so(entrega.cep),
            state: entrega.uf ?? null,
            city: entrega.cidade ?? null,
            district: entrega.bairro ?? null,
            street: entrega.logradouro ?? null,
            number: entrega.numero ?? null,
            complement: entrega.complemento ?? null,
            directions: null,
          },
        },
        volume,
        estimate: estimativa,
      },
    ],
  };
}

/** A etiqueta viva do pedido lida AGORA no Enviali (so leitura); null sem etiqueta. Lanca quando o Enviali nao responde. */
export async function lerEtiquetaDoEnviali(numero, { li = clienteLojaIntegrada } = {}) {
  const resposta = await li.get("/enviali/v2/postage", { search: String(numero) }, { ...RAIZ, headers: cabecalho() });
  if (!deuCerto(resposta)) throw new Error(recusa(resposta, "a leitura da etiqueta").erro);
  const lista = Array.isArray(resposta.dados) ? resposta.dados : (resposta.dados?.results ?? resposta.dados?.objects ?? []);
  // A busca e por texto: so vale a etiqueta cujo pedido e exatamente este.
  const etiqueta = escolherEtiquetaEnviali(lista.filter((item) => String(item?.order?.code ?? "") === String(numero)));
  if (!etiqueta) return null;
  const p = etiqueta.postage;
  return { id: p.id, status: p.status ?? null, servico: p.service_name ?? null, rastreio: p.tracking_code ?? null, expiraEm: p.expires_at ?? null, preco: (p.price ?? etiqueta.estimate?.price ?? null) === null ? null : Number(p.price ?? etiqueta.estimate.price) / 100 };
}

async function saldoDoEnviali(li) {
  const resposta = await li.get("/enviali/v2/wallets", null, { ...RAIZ, headers: cabecalho() });
  return deuCerto(resposta) && Number.isFinite(Number(resposta.dados?.balance)) ? Number(resposta.dados.balance) / 100 : null;
}

/** O que a tela precisa para desenhar os botoes da venda da LI: a trava e a etiqueta lida agora (falha de leitura = `erro`). */
export async function envialiParaATela(pedido, { li = clienteLojaIntegrada, travas = config.travas } = {}) {
  if (pedido?.origem !== "LOJA_INTEGRADA") return null;
  const peloEnviali = String(pedido.envio?.tipo ?? "").toLowerCase() === "enviali";
  const liberado = envialiLiberado(travas);
  if (!peloEnviali) return { peloEnviali, liberado: liberado.ok, motivo: liberado.motivo ?? null, etiqueta: null, erro: null };
  try {
    return { peloEnviali, liberado: liberado.ok, motivo: liberado.motivo ?? null, etiqueta: await lerEtiquetaDoEnviali(pedido.numero, { li }), erro: null };
  } catch {
    return { peloEnviali, liberado: liberado.ok, motivo: liberado.motivo ?? null, etiqueta: null, erro: "Não foi possível ler a etiqueta no Enviali agora." };
  }
}

async function paraAgir(pedidoId, { li, travas }) {
  const liberado = envialiLiberado(travas);
  if (!liberado.ok) return { erro: liberado.motivo };
  const pedido = await lerPedidoDeVenda(String(pedidoId ?? ""));
  if (!pedido) return { erro: "Pedido não encontrado." };
  if (pedido.origem !== "LOJA_INTEGRADA") return { erro: "Só a venda da Loja Integrada usa o Enviali." };
  if (String(pedido.envio?.tipo ?? "").toLowerCase() !== "enviali") return { erro: "Esta venda não vai pelo Enviali." };
  if (pedido.status === "CANCELADO") return { erro: "Venda cancelada." };
  let etiqueta;
  try {
    etiqueta = await lerEtiquetaDoEnviali(pedido.numero, { li });
  } catch (erro) {
    return { erro: erro?.message ?? "Não foi possível ler a etiqueta no Enviali." };
  }
  return { pedido, etiqueta };
}

/** Passo 1 do "Gerar etiqueta": cota e devolve servico, preco, prazo e saldo. Nao compra nada. */
export async function prepararEtiquetaDoEnviali(pedidoId, { li = clienteLojaIntegrada, travas = config.travas } = {}) {
  const lido = await paraAgir(pedidoId, { li, travas });
  if (lido.erro) return { ok: false, erro: lido.erro };
  if (lido.etiqueta) return { ok: false, erro: "Esta venda já tem etiqueta no Enviali." };
  const volume = volumeDoEnviali(lido.pedido);
  if (!volume) return { ok: false, erro: "Confira a venda e escolha a embalagem com o peso antes de gerar a etiqueta." };
  const cotacao = await li.post("/enviali/v2/postage/estimate", corpoDaCotacaoDoEnviali(lido.pedido, volume), { ...RAIZ, headers: cabecalho() });
  if (!deuCerto(cotacao)) return recusa(cotacao, "a cotação");
  const estimativa = servicoEscolhido(cotacao.dados?.estimates, lido.pedido);
  if (!estimativa) {
    const nomes = (cotacao.dados?.estimates ?? []).map((e) => e?.name).filter(Boolean).join(", ");
    return { ok: false, erro: `O serviço escolhido pelo cliente (${lido.pedido.envio?.servico ?? "não informado"}) não veio na cotação${nomes ? ` (veio: ${nomes})` : ""}. Gere esta etiqueta no painel da Loja Integrada.` };
  }
  const saldo = await saldoDoEnviali(li);
  return { ok: true, pedido: lido.pedido, volume, estimativa, servico: estimativa.name, preco: Number(estimativa.price) / 100, prazo: String(estimativa.eta ?? "").split(".")[0] || null, saldo };
}

/**
 * Passo 2: compra a etiqueta. `precoConfirmado` e o preco que a janela mostrou; cota de novo e recusa se mudou ou se o saldo
 * nao cobre (nunca comprar as cegas). A escrita nao se repete sozinha: sem resposta, o operador confere no painel.
 */
export async function gerarEtiquetaDoEnviali(pedidoId, { precoConfirmado, li = clienteLojaIntegrada, travas = config.travas } = {}) {
  const pronto = await prepararEtiquetaDoEnviali(pedidoId, { li, travas });
  if (!pronto.ok) return pronto;
  if (Math.round(Number(precoConfirmado) * 100) !== Math.round(pronto.preco * 100)) return { ok: false, erro: "O preço da etiqueta mudou. Abra de novo para conferir." };
  if (pronto.saldo === null) return { ok: false, erro: "Não foi possível ler o saldo do Enviali." };
  if (pronto.saldo < pronto.preco) return { ok: false, erro: "Saldo do Enviali insuficiente para esta etiqueta." };
  let resposta;
  try {
    resposta = await li.post("/enviali/v2/postage/bill", corpoDaEtiquetaDoEnviali(pronto.pedido, pronto.volume, pronto.estimativa), { ...RAIZ, headers: cabecalho() });
  } catch (erro) {
    return { ok: false, erro: `Sem resposta do Enviali (${erro?.message ?? erro}). A etiqueta pode ter sido gerada: confira no painel da Loja Integrada antes de tentar de novo.` };
  }
  if (!deuCerto(resposta)) return recusa(resposta, "a etiqueta");
  const gerada = (resposta.dados?.success ?? [])[0];
  if (!gerada) return { ok: false, erro: `O Enviali não gerou a etiqueta: ${JSON.stringify(resposta.dados?.errors ?? []).slice(0, 200)}` };
  return { ok: true, id: gerada.id, preco: pronto.preco };
}

/** "Cancelar etiqueta": so antes da postagem. O Enviali leva ate 2 dias uteis e devolve o valor depois. */
export async function cancelarEtiquetaDoEnviali(pedidoId, { li = clienteLojaIntegrada, travas = config.travas } = {}) {
  const lido = await paraAgir(pedidoId, { li, travas });
  if (lido.erro) return { ok: false, erro: lido.erro };
  if (!lido.etiqueta) return { ok: false, erro: "Esta venda não tem etiqueta no Enviali." };
  if (lido.etiqueta.status === "posted") return { ok: false, erro: "Pacote já postado: a etiqueta não pode mais ser cancelada." };
  const resposta = await li.delete("/enviali/v2/postage", undefined, { ...RAIZ, headers: cabecalho(), params: { id: lido.etiqueta.id } });
  if (!deuCerto(resposta)) return recusa(resposta, "o cancelamento");
  return { ok: true };
}

/** Os bytes do PDF (A4) da etiqueta viva. Leitura, mas atras da mesma trava: nenhum PDF real foi visto ainda. */
export async function pdfDaEtiquetaDoEnviali(pedidoId, { li = clienteLojaIntegrada, travas = config.travas, buscar = fetch } = {}) {
  const lido = await paraAgir(pedidoId, { li, travas });
  if (lido.erro) return { ok: false, erro: lido.erro };
  if (!lido.etiqueta) return { ok: false, erro: "Esta venda não tem etiqueta no Enviali." };
  const url = urlDaLojaIntegrada("/enviali/v2/postage/pdf", { ids: lido.etiqueta.id, paperType: "PdfA4" }, RAIZ);
  const resposta = await buscar(url, { headers: { Authorization: `Basic ${await obterPersonalToken()}`, ...cabecalho() } });
  if (!resposta.ok) {
    const motivo = await resposta.json().then((dados) => dados?.title).catch(() => null);
    const texto = { InvalidPostageStatus: "pacote já postado ou etiqueta em cancelamento", PostageExpired: "etiqueta vencida" }[motivo] ?? motivo;
    return { ok: false, erro: `O Enviali não devolveu o PDF (HTTP ${resposta.status}${texto ? `: ${texto}` : ""}).` };
  }
  return { ok: true, bytes: Buffer.from(await resposta.arrayBuffer()), numero: lido.pedido.numero };
}
