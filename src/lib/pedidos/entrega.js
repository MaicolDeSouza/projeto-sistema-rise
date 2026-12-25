import { prisma } from "@/lib/db";
import { clienteBling } from "@/lib/blingSync/cliente";
import { aplicarPedidoLido } from "@/lib/pedidos/banco";
import { lerPedidoDaOrigem } from "@/lib/pedidos/leitura";

import { ATENDIDO_NO_BLING, CANCELADO_NO_BLING, ENTREGA_LIGADA, MOTIVO_DESLIGADA, acaoDeEntrega } from "./entregaRegras";
import { extrasGuardados } from "./extras";
import { SITUACAO_NO_BLING } from "./pagoRegras";
import { trocarSituacaoNoBling } from "./pago";

/**
 * O passo "Entregue" marcado a mao (`envioAMao.js`) e o desfazer dele. `em` = a data escolhida na tela (sem ela, agora). A marca ({ em, por, situacaoAntes }) mora em `PedidoDeVenda.extrasDoRise`,
 * que a leitura do Bling a cada 5 min nao regrava (o `envio` e refeito a cada leitura e perderia a data), e e ela que faz
 * o "Atendido" aparecer como Entregue. `situacaoAntes` e lida ao vivo: o desfazer devolve o pedido ao que era.
 */
export async function marcarVendaComoEntregue(id, entregue, { bling = clienteBling(), db = prisma, exigirEscrita, agora = new Date(), em = null, quem = null, ligada = ENTREGA_LIGADA } = {}) {
  if (!ligada) return { ok: false, erro: `${MOTIVO_DESLIGADA}.` };
  const pedido = await db.pedidoDeVenda.findUnique({ where: { id: String(id ?? "") }, select: { id: true, origem: true, status: true, idExterno: true, numeroDaVenda: true, extrasDoRise: true, itens: { select: { produto: { select: { sku: true } } } } } });
  if (!pedido) return { ok: false, erro: "Venda não encontrada." };
  const marca = extrasGuardados(pedido.extrasDoRise)?.entregue ?? null;
  const oferta = acaoDeEntrega({ ...pedido, entregueAMao: marca });
  const pronto = { ok: true, pedidoId: pedido.id, venda: pedido.numeroDaVenda };
  if (oferta.acao === "desfazer" && entregue) {
    // Ja marcada: so a data pode mudar, e ela mora no Rise. O Bling nao e chamado.
    if (em && em !== marca.em) await db.pedidoDeVenda.update({ where: { id: pedido.id }, data: { extrasDoRise: { ...pedido.extrasDoRise, entregue: { ...marca, em, por: quem } } } });
    return { ...pronto, jaEstava: true };
  }
  if (oferta.motivo) return { ok: false, erro: `${oferta.motivo}.` };
  if (oferta.acao === "marcar" && !entregue) return { ok: false, erro: "Esta venda não foi marcada como entregue pelo Rise." };
  if (!/^\d+$/.test(String(pedido.idExterno ?? ""))) return { ok: false, erro: "Esta venda não tem o número do pedido no Bling." };
  try {
    const codigos = pedido.itens.length ? pedido.itens.map((item) => item.produto?.sku ?? "item sem cadastro") : ["item sem cadastro"];
    for (const codigo of codigos) (exigirEscrita ?? ((c) => bling.exigirEscrita(c)))(codigo);
  } catch (erro) {
    return { ok: false, erro: erro?.message ?? "Escrita no Bling bloqueada." };
  }

  let destino = ATENDIDO_NO_BLING;
  let situacaoAntes = marca?.situacaoAntes ?? null;
  if (entregue) {
    const lida = await bling.get(`/pedidos/vendas/${pedido.idExterno}`).catch(() => null);
    situacaoAntes = Number(lida?.dados?.data?.situacao?.id) || null;
    if (!lida?.ok || !situacaoAntes) return { ok: false, erro: "Não foi possível ler o pedido no Bling agora. Nada mudou." };
    if (situacaoAntes === CANCELADO_NO_BLING) return { ok: false, erro: "A venda está cancelada no Bling." };
  } else destino = situacaoAntes ?? SITUACAO_NO_BLING.EM_ANDAMENTO;

  // Ja em "Atendido" (alguem mudou no Bling): so falta a data no Rise.
  if (!(entregue ? situacaoAntes === ATENDIDO_NO_BLING : destino === ATENDIDO_NO_BLING)) {
    const trocada = await trocarSituacaoNoBling(bling, pedido.idExterno, destino);
    if (!trocada.ok) return trocada;
  }

  // Relido aqui: vendedor, e-mails e observacoes podem ter sido salvos enquanto o Bling respondia.
  const atuais = (await db.pedidoDeVenda.findUnique({ where: { id: pedido.id }, select: { extrasDoRise: true } }))?.extrasDoRise;
  const extras = { ...(atuais && typeof atuais === "object" && !Array.isArray(atuais) ? atuais : {}) };
  if (entregue) extras.entregue = { em: em ?? agora.toISOString(), por: quem, situacaoAntes };
  else delete extras.entregue;
  // Entregue fecha o lucro; desfeito, ele volta a acompanhar as leituras (antes da entrega nunca estava fechado).
  await db.pedidoDeVenda.update({ where: { id: pedido.id }, data: { extrasDoRise: extras, ...(entregue ? {} : { lucroFechado: false }) } });
  try {
    await aplicarPedidoLido(await lerPedidoDaOrigem("BLING", pedido.idExterno, { bling }), { agora });
  } catch (erro) {
    console.error(`[entrega] pedido ${pedido.idExterno} mudou de situação no Bling, mas a leitura logo depois falhou:`, erro?.message ?? erro);
  }
  return pronto;
}
