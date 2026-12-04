import { prisma } from "@/lib/db";

/**
 * Preenche `Cliente.mlCompradorId` dos clientes que ja existem (Pos-venda, 04/12/2026, spec 5.3). A leitura de pedidos
 * so grava o id nos pedidos lidos DEPOIS desta mudanca; o `order.buyer.id` nunca foi guardado no pedido do Rise (so o
 * nome e o documento do comprador), entao aqui se le de novo o pedido do ML de cada cliente sem id: `GET /orders/{id}`,
 * so leitura, uma por vez e com uma pausa, no ritmo da fila do ML.
 *
 * So preenche o que esta vazio. A coluna e unica: id que dois clientes ganhariam (mesmo comprador em dois cadastros) ou
 * que ja e de outro cliente fica de fora e vem na lista de conflitos, para o dono decidir. `simular` conta e nao grava.
 *
 * @returns {{ candidatos: number, preenchidos: {clienteId, nome, mlCompradorId}[], semId: {clienteId, nome, motivo}[],
 *   conflitos: {mlCompradorId, clientes: {clienteId, nome}[], motivo: string}[], falhas: string[] }}
 */
export async function preencherCompradoresML({ ml, simular = true, db = prisma, esperaMs = 250, tentativasPorCliente = 3, aoLer = null, clienteIds = null } = {}) {
  const esperar = (ms) => (ms > 0 ? new Promise((resolver) => setTimeout(resolver, ms)) : null);
  const clientes = await db.cliente.findMany({
    where: { mlCompradorId: null, ...(clienteIds ? { id: { in: clienteIds } } : {}), pedidosDeVenda: { some: { origem: "MERCADO_LIVRE" } } },
    orderBy: { criadoEm: "asc" },
    select: {
      id: true,
      nome: true,
      // Os pedidos mais novos primeiro: o id do comprador e o mesmo em todos, e o recente e o que o ML ainda guarda.
      pedidosDeVenda: { where: { origem: "MERCADO_LIVRE" }, orderBy: { dataDaVenda: "desc" }, take: tentativasPorCliente, select: { idExterno: true } },
    },
  });

  const resultado = { candidatos: clientes.length, preenchidos: [], semId: [], conflitos: [], falhas: [] };
  const achados = new Map(); // mlCompradorId -> [{ clienteId, nome }]
  for (const cliente of clientes) {
    let idDoMl = null;
    let motivo = "o ML não devolveu o pedido";
    for (const pedido of cliente.pedidosDeVenda) {
      let resposta;
      try {
        resposta = await ml.get(`/orders/${pedido.idExterno}`);
      } catch (erro) {
        resultado.falhas.push(`GET /orders/${pedido.idExterno}: ${erro?.message ?? erro}`);
        motivo = "falha ao ler o pedido no ML";
        continue;
      } finally {
        aoLer?.();
        await esperar(esperaMs);
      }
      const certo = typeof resposta?.ok === "boolean" ? resposta.ok : Number(resposta?.status) >= 200 && Number(resposta?.status) < 300;
      if (!certo) {
        motivo = `o ML respondeu ${resposta?.status ?? "sem status"} para o pedido ${pedido.idExterno}`;
        continue;
      }
      const id = resposta.dados?.buyer?.id;
      if (id === undefined || id === null || id === "") {
        motivo = `o pedido ${pedido.idExterno} veio sem buyer.id`;
        continue;
      }
      idDoMl = String(id);
      break;
    }
    if (!idDoMl) {
      resultado.semId.push({ clienteId: cliente.id, nome: cliente.nome, motivo });
      continue;
    }
    achados.set(idDoMl, [...(achados.get(idDoMl) ?? []), { clienteId: cliente.id, nome: cliente.nome }]);
  }

  // Quem ja tem o id no banco: preencher ali bateria na coluna unica.
  const jaTem = new Map(
    (await db.cliente.findMany({ where: { mlCompradorId: { in: [...achados.keys()] } }, select: { id: true, nome: true, mlCompradorId: true } })).map((c) => [c.mlCompradorId, c]),
  );
  for (const [idDoMl, donos] of achados) {
    const outro = jaTem.get(idDoMl);
    if (donos.length > 1 || outro) {
      const todos = outro ? [{ clienteId: outro.id, nome: outro.nome }, ...donos] : donos;
      resultado.conflitos.push({ mlCompradorId: idDoMl, clientes: todos, motivo: outro ? "o id já é de outro cliente" : "o mesmo comprador em mais de um cadastro" });
      continue;
    }
    const [dono] = donos;
    // `updateMany` com o filtro "ainda vazio": uma leitura do worker no meio do caminho nao e sobrescrita.
    if (!simular) await db.cliente.updateMany({ where: { id: dono.clienteId, mlCompradorId: null }, data: { mlCompradorId: idDoMl } });
    resultado.preenchidos.push({ clienteId: dono.clienteId, nome: dono.nome, mlCompradorId: idDoMl });
  }
  return resultado;
}
