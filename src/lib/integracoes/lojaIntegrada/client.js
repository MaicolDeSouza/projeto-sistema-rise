import { config, exigirTravaLiberada } from "../config";
import { limitar, mascarar, requisitar } from "../httpClient";
import { lerSegredo } from "../conexoes";

const SERVICO = "LOJA_INTEGRADA";
const API = "https://api.awsli.com.br/v1";
// A raiz sem o `/v1`: as etiquetas do Enviali moram em `/enviali/v2/...` (Pedidos de venda, 04/11/2026), e o
// mesmo Personal Token vale la.
const RAIZ = "https://api.awsli.com.br";

// A documentacao publica 100 requisicoes/minuto por loja. A margem evita que
// pequenas diferencas de relogio encostem no limite real.
const MAX_POR_MINUTO = 90;

const preenchido = (valor) =>
  valor !== undefined && valor !== null && valor !== "";

export function urlDaLojaIntegrada(caminho, params, { base } = {}) {
  const url = new URL(`${base === "raiz" ? RAIZ : API}${caminho}`);

  for (const [chave, valor] of Object.entries(params ?? {})) {
    if (preenchido(valor)) url.searchParams.set(chave, String(valor));
  }

  return url.toString();
}

export async function obterPersonalToken() {
  const segredo = await lerSegredo(SERVICO);
  const token = segredo?.personalToken || config.lojaIntegrada.personalToken;

  if (!token) {
    throw new Error(
      "Loja Integrada não configurada. Informe o Personal Token na tela Integrações.",
    );
  }

  return token;
}

function detalheSeguro(dados) {
  const detalhe = dados?.errors ?? dados?.detail ?? dados?.message ?? dados?.error;
  if (!detalhe) return null;
  const seguro = mascarar(detalhe);
  return typeof seguro === "string" ? seguro : JSON.stringify(seguro);
}

export function classificarFalhaLojaIntegrada(status, dados) {
  const detalhe = detalheSeguro(dados);

  if (status === 401) {
    return {
      tipo: "AUTENTICACAO",
      erro: "Erro de autenticação. Confira ou renove o Personal Token.",
    };
  }
  if (status === 403) {
    return {
      tipo: "ACESSO_NEGADO",
      erro: "A Loja Integrada recusou o acesso deste Personal Token.",
    };
  }
  if (status === 404) {
    return {
      tipo: "NAO_ENCONTRADO",
      erro: "Recurso não encontrado na Loja Integrada.",
    };
  }
  if (status === 409) {
    return {
      tipo: "CONFLITO",
      erro: "A Loja Integrada recusou a operação por conflito.",
    };
  }
  if (status === 429) {
    return {
      tipo: "LIMITE",
      erro: "Limite de chamadas da Loja Integrada atingido. Tente novamente em instantes.",
    };
  }
  if (status >= 500) {
    return {
      tipo: "INDISPONIVEL",
      erro: "A API da Loja Integrada está indisponível no momento.",
      detalheTecnico: `HTTP ${status}`,
    };
  }

  return {
    tipo: "RESPOSTA_INVALIDA",
    erro: "A Loja Integrada recusou a solicitação.",
    detalheTecnico: [`HTTP ${status}`, detalhe].filter(Boolean).join(" — "),
  };
}

export function criarLojaIntegradaClient({
  configuracao = config,
  obterToken = obterPersonalToken,
  requisitarHttp = requisitar,
  limitarHttp = limitar,
  exigirEscrita = () => exigirTravaLiberada(SERVICO),
} = {}) {
  async function chamar(metodo, caminho, { params, corpo, headers, base } = {}) {
    if (!configuracao.lojaIntegrada.enabled) {
      throw new Error("A integração com a Loja Integrada está desabilitada.");
    }
    if (metodo !== "GET") exigirEscrita();

    const token = await obterToken();
    const url = urlDaLojaIntegrada(caminho, params, { base });

    await limitarHttp(SERVICO, MAX_POR_MINUTO, 60_000);

    return requisitarHttp({
      servico: SERVICO,
      url,
      metodo,
      headers: { Authorization: `Basic ${token}`, ...(headers ?? {}) },
      corpo,
      // Escritas nunca repetem sozinhas: a API pode ter aplicado a mudanca e
      // perdido apenas a resposta. A leitura posterior decide o que fazer.
      ...(metodo === "GET" ? {} : { tentativas: 1 }),
    });
  }

  return {
    // O 3o argumento e opcional: `headers` extras (o `x-correlation-id` do Enviali) e `base: "raiz"` para sair do /v1.
    get: (caminho, params, { headers, base } = {}) => chamar("GET", caminho, { params, headers, base }),
    // `base` e `headers` tambem no POST e no DELETE (24/12/2026): a etiqueta do Enviali mora na raiz e pede o x-correlation-id.
    post: (caminho, corpo, { headers, base } = {}) => chamar("POST", caminho, { corpo, headers, base }),
    // `base: "raiz"` tambem no PUT: o cadastro do webhook de pedidos mora em `/webhooks/v1/pedido`, fora do /v1.
    put: (caminho, corpo, { base } = {}) => chamar("PUT", caminho, { corpo, base }),
    delete: (caminho, corpo, { headers, base, params } = {}) => chamar("DELETE", caminho, { corpo, headers, base, params }),
  };
}

export const clienteLojaIntegrada = criarLojaIntegradaClient();
