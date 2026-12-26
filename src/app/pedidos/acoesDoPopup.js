"use server";

import { negarSemAcesso, sessaoDeAcessos } from "@/lib/acessos/servidor";
import { envioParaATela, lerEnvioDoPedido } from "@/lib/frete/envios";
import { lerPedidoDeVenda } from "@/lib/pedidos/banco";
import { permissoesDaVenda } from "@/lib/pedidos/permissoes";
import { projetarPedido } from "@/lib/pedidos/projecao";
import { hojeEmSaoPaulo } from "@/lib/propostas/regras";

// So o que os popups mostram vai ao navegador: a lista tem ate 100 linhas, e a venda e lida quando o icone e clicado.
const CAMPOS = ["id", "origem", "canal", "numero", "numeroDaVenda", "idExterno", "status", "statusDoEnvio", "dataDaVenda", "nf", "retorno", "valorDaNota", "semNf", "emailsDaNota", "contas", "anexos", "pagamento", "envio", "envioAMao", "entregueAMao", "soServico"];

/** A venda para o popup de um icone da lista de Vendas (25/12/2026), cortada pelo acesso como na tela dela. So le. */
export async function lerVendaDoPopupAcao(id) {
  const negado = await negarSemAcesso("tela.pedidos", "ver");
  if (negado) return negado;
  if (typeof id !== "string" || id === "") return { ok: false, erro: "Pedido inválido." };
  try {
    const { pode } = await sessaoDeAcessos();
    const lido = projetarPedido(await lerPedidoDeVenda(id), pode);
    if (!lido) return { ok: false, erro: "Venda não encontrada." };
    const envio = lido.origem === "BLING" ? envioParaATela(await lerEnvioDoPedido(id)) : null;
    const { id: conferenciaId = null, situacao = null, nota = null } = lido.conferencia ?? {};
    const pedido = { ...Object.fromEntries(CAMPOS.map((campo) => [campo, lido[campo] ?? null])), conferencia: conferenciaId ? { id: conferenciaId, situacao, nota } : null };
    // Decimal e Date nao atravessam para o componente de cliente.
    return { ok: true, ...JSON.parse(JSON.stringify({ pedido, envio })), pode: permissoesDaVenda(pode), hoje: hojeEmSaoPaulo() };
  } catch (erro) {
    console.error("[popup da venda]", erro);
    return { ok: false, erro: "Não foi possível ler a venda. Tente de novo." };
  }
}
