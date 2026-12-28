import { marca } from "@/lib/atividades/regras";
import { CODIGO_ERRADO, codigoConfere } from "@/lib/pedidos/alterarPagamento";
import { lerPedidoDeVenda, transacao } from "@/lib/pedidos/banco";
import { freteCombinadoDaVenda, freteDeAgora, freteSemTransporte, impedimentoDeAlterarFrete, motivosDosTipos, NOME_DO_FRETE } from "@/lib/pedidos/freteCombinado";
import { impedimentosDeEditar } from "@/lib/pedidos/rascunho/edicao";
import { cotacaoDoFreteValida } from "@/lib/propostas/esquema";

/**
 * O "Alterar frete" da venda do Bling com nota ou ja enviada (27/12/2026): quem paga, a transportadora e a simulacao. So no
 * Rise, com o mesmo codigo do "Alterar pagamento"; o valor cobrado, o pedido no Bling e a nota nao mudam.
 */

const MAXIMO_DA_TRANSPORTADORA = 120;
const objeto = (valor) => (valor && typeof valor === "object" && !Array.isArray(valor) ? valor : {});

/**
 * Confere sem gravar (a previa do MCP e o Salvar usam a mesma). `pedido` = `lerPedidoDeVenda`.
 * @returns {{ ok: true, frete: { porConta: string, transportadora: string|null, cotacao: object|null } } | { ok: false, erro: string }}
 */
export function conferirFrete(pedido, dados) {
  if (!pedido) return { ok: false, erro: "Venda não encontrada." };
  const trava = impedimentoDeAlterarFrete(pedido, impedimentosDeEditar(pedido));
  if (trava) return { ok: false, erro: trava };
  const porConta = dados?.porConta;
  if (typeof porConta !== "string" || !Object.hasOwn(NOME_DO_FRETE, porConta)) return { ok: false, erro: "Escolha por conta de quem é o frete." };
  const motivo = motivosDosTipos(pedido.freteCobrado)[porConta];
  if (motivo) return { ok: false, erro: `${NOME_DO_FRETE[porConta]}: ${motivo}.` };
  if (freteSemTransporte(porConta)) return { ok: true, frete: { porConta, transportadora: null, cotacao: null } };
  const transportadora = typeof dados.transportadora === "string" ? dados.transportadora.trim() || null : null;
  if (transportadora && transportadora.length > MAXIMO_DA_TRANSPORTADORA) return { ok: false, erro: `Transportadora com no máximo ${MAXIMO_DA_TRANSPORTADORA} caracteres.` };
  // A simulacao que a venda ja tinha volta a gravada: a tela de quem nao ve dado pessoal a recebe sem o CEP.
  const gravada = pedido.freteDoRise?.cotacao ?? null;
  const cotacao = gravada && dados.cotacao?.cotadoEm === gravada.cotadoEm ? gravada : (dados.cotacao ?? null);
  if (cotacao && !cotacaoDoFreteValida(cotacao)) return { ok: false, erro: "Simulação de frete inválida." };
  return { ok: true, frete: { porConta, transportadora, cotacao } };
}

/** @returns {Promise<{ ok: true, em: string } | { ok: false, erro: string }>} `em` identifica esta alteracao para o Desfazer. */
export async function salvarFreteCombinado(id, dados, { quem = null } = {}) {
  if (!codigoConfere(dados?.codigo)) return { ok: false, erro: CODIGO_ERRADO };
  const conferido = conferirFrete(await lerPedidoDeVenda(String(id ?? "")), dados);
  if (!conferido.ok) return conferido;
  return transacao(async (tx) => {
    const pedido = await tx.pedidoDeVenda.findUnique({ where: { id }, select: { id: true, origem: true, extrasDoRise: true } });
    if (!pedido) return { ok: false, erro: "Venda não encontrada." };
    const { antes: _deAntes, ...anterior } = freteCombinadoDaVenda(pedido) ?? {};
    const em = new Date().toISOString();
    const freteCombinado = { ...conferido.frete, em, por: quem, antes: { combinado: anterior.porConta ? anterior : null } };
    await tx.pedidoDeVenda.update({ where: { id: pedido.id }, data: { extrasDoRise: { ...objeto(pedido.extrasDoRise), freteCombinado } } });
    return { ok: true, em };
  });
}

/** Devolve o frete ao que era antes da ultima alteracao. `em` (o da resposta do salvar) recusa a de outra pessoa. */
export async function desfazerFreteCombinado(id, { em = null } = {}) {
  return transacao(async (tx) => {
    const pedido = await tx.pedidoDeVenda.findUnique({ where: { id: String(id ?? "") }, select: { id: true, origem: true, extrasDoRise: true } });
    const combinado = freteCombinadoDaVenda(pedido);
    if (!combinado?.antes) return { ok: false, erro: "Não há alteração de frete para desfazer." };
    if (em && combinado.em !== em) return { ok: false, erro: "O frete desta venda já foi alterado de novo." };
    const extras = { ...objeto(pedido.extrasDoRise) };
    if (combinado.antes.combinado) extras.freteCombinado = combinado.antes.combinado;
    else delete extras.freteCombinado;
    await tx.pedidoDeVenda.update({ where: { id: pedido.id }, data: { extrasDoRise: extras } });
    return { ok: true };
  });
}

async function resumoDoFrete(id) {
  const venda = await lerPedidoDeVenda(id);
  if (!venda) return null;
  const { porConta, transportadora } = freteDeAgora(venda);
  return { id: venda.id, codigo: String(venda.numeroDaVenda), frete: { porConta: NOME_DO_FRETE[porConta], transportadora } };
}

/** A linha do registro de atividades, igual na tela e no MCP: o frete antes e depois. */
export const descritorDoFrete = (id) => ({
  ler: () => (id ? resumoDoFrete(id) : null),
  linha: async (_resultado, antes) => {
    const venda = (id && (await resumoDoFrete(id))) || antes;
    if (!venda) return { resumo: "Frete: venda não encontrada" };
    return {
      alvo: { tipo: "pedidoDeVenda", id: venda.id, codigo: venda.codigo },
      relacionados: [marca("pedidoDeVenda", venda.codigo)].filter(Boolean),
      resumo: `Venda ${venda.codigo}: frete ${[venda.frete.porConta, venda.frete.transportadora].filter(Boolean).join(", ")}`,
      antes: { frete: antes?.frete ?? null },
      depois: { frete: venda.frete },
    };
  },
});
