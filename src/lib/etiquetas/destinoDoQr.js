import { prisma } from "@/lib/db";
import { config } from "@/lib/integracoes/config";

/**
 * Para onde o QR da etiqueta leva (`/q/<codigo>`, spec "QR"): a pagina do produto na Loja Integrada, ou um endereco fixo
 * escolhido em Configuracoes > Etiquetas. O QR leva so o codigo do produto (decisao do dono: a loja vende o produto, nao o
 * lote nem o kit), entao a etiqueta impressa hoje continua valendo quando a pagina mudar de endereco.
 *
 * Nada aqui pode falhar para o cliente: codigo que nao existe, produto sem pagina ou codigo estranho levam a loja.
 */

const CODIGO_VALIDO = /^[A-Za-z0-9_.-]{1,64}$/;

/** A pagina inicial da loja (LI_DOMINIO). Sem a variavel, a da 4hobby. */
export function paginaInicialDaLoja() {
  const dominio = String(config.lojaIntegrada?.dominio ?? "").trim().replace(/\/+$/, "");
  if (!dominio) return "https://www.4hobby.com.br";
  return /^https?:\/\//i.test(dominio) ? dominio.replace(/^http:/i, "https:") : `https://${dominio}`;
}

/** @returns {Promise<string>} sempre um endereco http(s) completo */
export async function destinoDoQr(codigo) {
  const loja = paginaInicialDaLoja();
  const etiquetas = await prisma.configDeEtiquetas.findUnique({ where: { id: "etiquetas" }, select: { destinoQr: true, destinoFixo: true } });
  if (etiquetas?.destinoQr === "fixo" && /^https?:\/\/\S+$/i.test(etiquetas.destinoFixo ?? "")) return etiquetas.destinoFixo;

  const sku = String(codigo ?? "").trim();
  if (!CODIGO_VALIDO.test(sku) || sku === "." || sku === "..") return loja;
  const produto = await prisma.produto.findFirst({
    // Insumo nao tem pagina na loja: cai no destino de codigo que nao existe.
    where: { sku: { equals: sku, mode: "insensitive" }, insumo: false },
    select: { urlLojaIntegrada: true },
  });
  const url = String(produto?.urlLojaIntegrada ?? "").trim();
  if (/^https?:\/\/\S+$/i.test(url)) return url;
  // Sem LI_DOMINIO na epoca do vinculo, a URL gravada e so o caminho.
  if (url.startsWith("/")) return `${loja}${url}`;
  return loja;
}
