import { obterAccessToken } from "@/lib/integracoes/mercadolivre";

/**
 * Baixar a NF (PDF) e o XML de um pedido (fase 2 dos Pedidos de venda, spec 5.8). O ML exige o token do vendedor (os
 * caminhos gravados sao da API dele), entao o Rise faz de intermediario; a LI da um link direto, e o navegador e mandado
 * para ele. A do Bling fica guardada no Rise (`notaGuardada.js`): o link do PDF dele pede o CNPJ do cliente.
 */

const SEM_ARQUIVO = "Este canal não deu o arquivo.";

/**
 * Para onde vai o "Baixar NF" ou o "Baixar XML". Pura. `tipo` = "pdf" | "xml".
 * ML: so caminho da API (comeca com "/"), nunca URL absoluta: o token do vendedor iria junto para onde ela apontar.
 * Bling com o XML: "rise", com o link do Bling em `reserva` para quando o XML falhar. LI, e Bling sem o XML: so https.
 */
export function destinoDaNF(nf, tipo) {
  if (!nf) return { erro: SEM_ARQUIVO };
  const xml = tipo === "xml";
  if (nf.origem === "BLING" && /^(https:\/\/|<)/i.test(String(nf.urlXml || nf.xml || "").trim())) {
    const doBling = String((xml ? nf.urlXml || nf.xml : nf.urlPdf) ?? "").trim();
    return { tipo: "rise", reserva: /^https:\/\//i.test(doBling) ? doBling : null };
  }
  // O Bling guarda o link do XML no campo `xml` (urlXml fica null).
  const endereco = xml ? (nf.urlXml ?? (/^https?:\/\//i.test(String(nf.xml ?? "")) ? nf.xml : null)) : nf.urlPdf;
  if (!endereco) return { erro: SEM_ARQUIVO };
  const texto = String(endereco).trim();

  if (nf.origem === "MERCADO_LIVRE") {
    if (texto.startsWith("/") && !texto.startsWith("//")) return { tipo: "proxyML", caminho: texto };
    return { erro: "Endereço da NF fora da API do ML." };
  }
  if (/^https:\/\//i.test(texto)) return { tipo: "redirecionar", url: texto };
  return { erro: "Endereço da NF inválido." };
}

/**
 * A nota do Bling no painel do Bling (o "Abrir no Bling" da conferencia): nota emitida nao tem Desfazer no Rise, cancelar e ato
 * fiscal feito la. So a nota que o Bling emitiu (id numerico); a informada a mao e a do ML/LI nao tem pagina no Bling. Pura.
 * O endereco segue o molde das outras paginas do painel (`vendas.php#edit/`, `produtos.php#edit/`) e nunca foi aberto.
 */
export function linkDaNotaNoBling(nf) {
  if (!nf || nf.origem !== "BLING" || nf.manual) return null;
  const id = String(nf.idExterno ?? "");
  return /^\d+$/.test(id) ? `https://www.bling.com.br/notas.fiscais.php#edit/${id}` : null;
}

/** Baixa um documento da API do ML com o token do vendedor. Lanca quando o ML recusa. */
export async function baixarDoML(caminho, { obterToken = obterAccessToken, buscar = fetch } = {}) {
  const token = await obterToken();
  const resposta = await buscar(`https://api.mercadolibre.com${caminho}`, { headers: { Authorization: `Bearer ${token}` } });
  if (!resposta.ok) throw new Error(`O Mercado Livre recusou o download (HTTP ${resposta.status}).`);
  const bytes = new Uint8Array(await resposta.arrayBuffer());
  return { bytes, tipoDeConteudo: resposta.headers.get("content-type") ?? "application/octet-stream" };
}
