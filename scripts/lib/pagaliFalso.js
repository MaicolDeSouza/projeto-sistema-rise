/**
 * Pagali FALSO para os testes: um servidor `node:http` em 127.0.0.1 que responde no formato da documentacao publica
 * (docs.pagali.com.br, OpenAPI "InfraPSP", lida em 25/12/2026). O Pix real foi medido no mesmo dia e bate com ela: os valores sao
 * inventados, e a medicao com o dono (tarefa 14) diz se o formato confere.
 *
 * So conhece as tres leituras que o Rise faz. Guarda cada pedido em `pedidos` (metodo, caminho, query e o Authorization
 * como chegou) e recusa a credencial diferente da combinada, como a API. `responderCom(status, corpo, headers)` troca a
 * PROXIMA resposta. Metodo que nao seja GET responde 405: o Rise nunca pode mandar um.
 */

import http from "node:http";

export const CLIENTE_DO_FALSO = { personName: "ZZ Comprador Pagali", documentType: "cpf", documentNumber: "16142765010", email: "zz-comprador@exemplo.invalid" };

const TRANSACOES = [
  { id: "gnQjJatJSrhxaGtXeTuDd", externalId: "1420", externalSaleChannel: "loja-integrada", status: "paid", method: "pix", amount: 12990, amountRefunded: 0, paidAt: "2026-12-20T15:00:00.000Z", createdAt: "2026-12-20T14:58:00.000Z", customer: CLIENTE_DO_FALSO },
  { id: "hnQjJatJSrhxaGtXeTuDe", externalId: "1421", externalSaleChannel: "loja-integrada", status: "waiting_payment", method: "boleto", amount: 5005, amountRefunded: 0, paidAt: null, createdAt: "2026-12-21T14:58:00.000Z", customer: CLIENTE_DO_FALSO },
];

const RECEBIVEIS = [
  { id: "alW3joXi40mN1N6astSdY", transactionId: "gnQjJatJSrhxaGtXeTuDd", transferId: null, status: "waiting_funds", type: "credit", method: "pix", amount: 12990, fee: 129, anticipationFee: 0, installment: 1, account: "tenant", paymentDate: "2026-12-21T03:00:00.000Z", createdAt: "2026-12-20T15:00:00.000Z" },
];

export async function criarPagaliFalso({ chave, segredo }) {
  const pedidos = [];
  let proxima = null;

  const servidor = http.createServer((pedido, resposta) => {
    const alvo = new URL(pedido.url, "http://127.0.0.1");
    const query = Object.fromEntries(alvo.searchParams);
    pedidos.push({ metodo: pedido.method, caminho: alvo.pathname, query, authorization: pedido.headers.authorization ?? null });
    const responder = (status, corpo, headers = {}) => {
      resposta.writeHead(status, { "Content-Type": "application/json", ...headers });
      resposta.end(typeof corpo === "string" ? corpo : JSON.stringify(corpo));
    };

    if (proxima) {
      const { status, corpo, headers } = proxima;
      proxima = null;
      return responder(status, corpo, headers);
    }
    if (pedido.method !== "GET") return responder(405, { code: "METHOD_NOT_ALLOWED", message: "method not allowed" });
    if (pedido.headers.authorization !== `Bearer ${chave}.${segredo}`) {
      // O eco da credencial e de proposito: a API de verdade pode fazer isso, e ela nao pode ir ao log do Rise.
      return responder(401, { code: "UNAUTHORIZED", message: `invalid api key ${String(pedido.headers.authorization).replace("Bearer ", "")}` });
    }
    if (alvo.pathname === "/v1/balance") {
      return responder(200, {
        tenant: { amountAvailable: 12345, amountWaitingFunds: 5000, amountAvailableToTransfer: 12000, amountAvailableToRefund: 12345 },
        slc: { amountAvailable: 99, amountWaitingFunds: 0, amountAvailableToTransfer: 99, amountAvailableToRefund: 99 },
      });
    }
    const pagina = (lista) => lista.slice((Number(query.page ?? 1) - 1) * Number(query.pageSize ?? 10)).slice(0, Number(query.pageSize ?? 10));
    if (alvo.pathname === "/v1/transactions") {
      return responder(200, pagina(TRANSACOES.filter((t) => (!query.externalId || t.externalId === query.externalId) && (!query.method || query.method.split(",").includes(t.method)))));
    }
    if (alvo.pathname === "/v1/payables") {
      return responder(200, pagina(RECEBIVEIS.filter((r) => !query.transactionId || r.transactionId === query.transactionId)));
    }
    return responder(404, { code: "NOT_FOUND", message: "not found" });
  });
  await new Promise((pronto) => servidor.listen(0, "127.0.0.1", pronto));

  return {
    url: `http://127.0.0.1:${servidor.address().port}`,
    pedidos,
    ultimo: () => pedidos.at(-1),
    responderCom(status, corpo, headers) {
      proxima = { status, corpo, headers };
    },
    fechar: () => new Promise((pronto) => servidor.close(pronto)),
  };
}
