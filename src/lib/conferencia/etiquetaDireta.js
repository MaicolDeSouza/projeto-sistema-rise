import { prisma } from "@/lib/db";
import { linhasDoPdf } from "@/lib/etiquetas/etiqueta10x15";
import { enfileirarEtiqueta10x15, estadoDaEtiquetaDaConferencia } from "@/lib/etiquetas/fila";

/**
 * A etiqueta 10x15 do Mercado Livre impressa direto na impressora do ML (spec 2026-12-15-etiqueta-ml-impressao-direta,
 * secao 6.2): o Rise baixa o PDF do ML, desenha cada pagina em 800x1200 pontos e poe na fila do programa do PC. A venda so
 * conta como impressa quando a impressora responde (`registrarResultado`), nunca no clique.
 *
 * Sem a impressora do ML escolhida, ou com o programa do PC sem sinal, o modo e "PDF": o botao faz o de hoje (abre o PDF).
 */

// O programa do PC da sinal a cada poucos segundos; o mesmo limite do "Conectado" de Configuracoes > Etiquetas.
const PROGRAMA_NO_AR_MS = 30_000;

export const MENSAGENS_DA_ETIQUETA_DIRETA = {
  semPrograma: "O programa de impressão do PC não está respondendo.",
  foraDe10x15: (larguraMm, alturaMm) => `A etiqueta do Mercado Livre não veio em 10x15 (veio ${larguraMm} x ${alturaMm} mm).`,
  paginas: (n) => `A etiqueta do Mercado Livre veio com ${n} páginas.`,
  // Vale tambem para a pagina que sairia em branco: o desenho nao conseguiu ler o PDF, e gastar a etiqueta nao ajuda.
  ilegivel: "Não consegui ler o PDF da etiqueta do Mercado Livre.",
};

const VIVAS = new Set(["PENDENTE", "IMPRIMINDO"]);

/** "DIRETO" = impressora do ML escolhida E programa do PC com sinal ha menos de 30 s; senao "PDF". */
export async function modoDaEtiquetaDoML(agora = new Date()) {
  // findUnique, e nao lerConfigDeEtiquetas (que faz upsert): o retrato da venda pergunta isto a cada bipe.
  const config = await prisma.configDeEtiquetas.findUnique({ where: { id: "etiquetas" }, select: { impressoraML: true, programaSinalEm: true } });
  const noAr = Boolean(config?.programaSinalEm) && agora.getTime() - config.programaSinalEm.getTime() < PROGRAMA_NO_AR_MS;
  return config?.impressoraML && noAr ? "DIRETO" : "PDF";
}

/**
 * O que o retrato da venda do ML leva para a tela: o modo do botao e a ultima etiqueta pedida pelo Rise (com o que o tempo
 * ja decidiu: vencida, sem confirmacao).
 * @returns {Promise<{ modo: "DIRETO" | "PDF", trabalho: { id: string, situacao: string, erro: string | null, criadoEm: Date } | null }>}
 */
export async function etiquetaDoMLDoRetrato(conferenciaId, agora = new Date()) {
  const [modo, ultimo] = await Promise.all([modoDaEtiquetaDoML(agora), conferenciaId ? estadoDaEtiquetaDaConferencia(conferenciaId, agora) : null]);
  return { modo, trabalho: ultimo ? { id: ultimo.id, situacao: ultimo.situacao, erro: ultimo.erro, criadoEm: ultimo.criadoEm } : null };
}

function erroDoDesenho(lido) {
  if (lido.motivo === "FORA_DE_10X15") return MENSAGENS_DA_ETIQUETA_DIRETA.foraDe10x15(lido.larguraMm, lido.alturaMm);
  if (lido.motivo === "PAGINAS") return MENSAGENS_DA_ETIQUETA_DIRETA.paginas(lido.paginas);
  return MENSAGENS_DA_ETIQUETA_DIRETA.ilegivel;
}

/**
 * O clique no Imprimir etiqueta da venda do ML no modo direto. A ordem poupa o ML: modo, depois o trabalho vivo da venda
 * (o segundo clique recebe o mesmo, sem baixar de novo), depois o download, o desenho e a fila.
 *
 * `abrirPdf: true` = a recusa e da impressao direta, e o PDF ainda serve (a tela oferece abrir). Sem ele, a recusa e da venda
 * (passo fechado, ML que nao liberou) e o PDF tambem nao viria.
 * @returns {Promise<{ ok: true, trabalhoId: string, jaNaFila: boolean } | { ok: false, erro: string, abrirPdf?: true }>}
 */
export async function imprimirEtiquetaDoMLDireto(conferenciaId, { login = null, buscar, obterToken, passos, agora = new Date() } = {}) {
  const id = String(conferenciaId ?? "");
  if ((await modoDaEtiquetaDoML(agora)) !== "DIRETO") return { ok: false, erro: MENSAGENS_DA_ETIQUETA_DIRETA.semPrograma, abrirPdf: true };

  const ultimo = await estadoDaEtiquetaDaConferencia(id, agora);
  if (ultimo && VIVAS.has(ultimo.situacao)) return { ok: true, trabalhoId: ultimo.id, jaNaFila: true };

  // Import na hora: paraImprimir le o banco da conferencia (banco.js), que importa este arquivo para o retrato.
  const { baixarEtiquetaDoML } = await import("@/lib/conferencia/paraImprimir");
  const baixada = await baixarEtiquetaDoML(id, { ...(buscar ? { buscar } : {}), ...(obterToken ? { obterToken } : {}), ...(passos ? { passos } : {}) });
  if (!baixada.ok) return { ok: false, erro: baixada.erro };

  // O numero da venda do Rise na lateral da etiqueta, como "#N", sem palavra (pedido do dono em 21/12/2026), o mesmo da folha de separacao.
  const numero = baixada.conferencia?.pedido?.numeroDaVenda;
  const lido = await linhasDoPdf(baixada.bytes, { lateral: numero ? `#${numero}` : null });
  if (!lido.ok) {
    // So as medidas e o motivo: o PDF tem nome e endereco do comprador.
    console.error(`[conferencia] etiqueta do ML direto: ${id} recusada (${lido.motivo})`);
    return { ok: false, erro: erroDoDesenho(lido), abrirPdf: true };
  }
  const posto = await enfileirarEtiqueta10x15({ tipo: "ETIQUETA_ML", linhas: lido.linhas, conferenciaId: id, pedidoPor: login }, agora);
  return posto.ok ? posto : { ...posto, abrirPdf: true };
}
