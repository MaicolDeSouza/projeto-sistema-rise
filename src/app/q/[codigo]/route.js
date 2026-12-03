import { destinoDoQr } from "@/lib/etiquetas/destinoDoQr";

export const dynamic = "force-dynamic";

/**
 * O QR da etiqueta de estoque (`/q/100101`): PUBLICO, sem login (o cliente le no celular). So redireciona (302) para a
 * pagina do produto na loja e nao devolve dado nenhum do Rise; o Caddy so deixa passar GET e HEAD com um codigo simples.
 * `no-store`: o destino muda quando a pagina do produto muda, e a etiqueta impressa continua a mesma.
 */
async function redirecionar(_requisicao, { params }) {
  const { codigo } = await params;
  return new Response(null, { status: 302, headers: { Location: await destinoDoQr(codigo), "Cache-Control": "no-store" } });
}

export const GET = redirecionar;
export const HEAD = redirecionar;
