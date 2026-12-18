/**
 * Conferencia de vendas, entrega 1 (05/12/2026, spec 2026-12-05-conferencia-de-vendas-design.md): o que e venda e o que
 * e etiqueta no campo de bipe, quando a linha esta completa, as recusas e quem pode conferir. Puro: sem banco, roda na
 * tela e no servidor.
 */

import { STATUS_DA_FOLHA } from "@/lib/pedidos/folha/dados";

/**
 * O que caiu no campo de bipe com uma venda aberta. `PV311` (o leitor) e `311` (digitado, ate 9 digitos) sao venda; o resto
 * e etiqueta. A forma compacta da etiqueta tem 16 digitos, entao nao colide. Sem venda aberta a tela manda tudo para
 * "abrir venda" (o numero do pedido do ML tem 16 digitos e seria lido como etiqueta).
 * @returns {{ tipo: "venda", numeroDaVenda: number } | { tipo: "etiqueta", texto: string } | null}
 */
export function tipoDoBipe(texto) {
  const limpo = String(texto ?? "").trim();
  if (!limpo) return null;
  const venda = /^pv\s*(\d{1,9})$/i.exec(limpo) ?? /^(\d{1,9})$/.exec(limpo);
  if (venda) return { tipo: "venda", numeroDaVenda: Number(venda[1]) };
  return { tipo: "etiqueta", texto: limpo };
}

/** Pecas que ainda faltam na linha; servico nao se confere. */
export function faltaNaLinha(linha) {
  if (linha?.servico) return 0;
  return Math.max(0, Number(linha?.pedida ?? 0) - Number(linha?.bipada ?? 0) - Number(linha?.aceita ?? 0));
}

/** Vermelha enquanto falta peca, verde quando completa (servico ja nasce resolvido). */
export function situacaoDaLinha(linha) {
  return faltaNaLinha(linha) === 0 ? "completa" : "pendente";
}

/** "3 de 5 linhas conferidas"; sem linha nenhuma nao conclui (nada foi conferido). */
export function resumoDaConferencia(linhas) {
  const lista = Array.isArray(linhas) ? linhas : [];
  const completas = lista.filter((linha) => situacaoDaLinha(linha) === "completa").length;
  return { completas, total: lista.length, concluida: lista.length > 0 && completas === lista.length };
}

const MOTIVO_DO_STATUS = {
  CANCELADO: "Venda cancelada.",
  DEVOLVIDO: "Venda devolvida.",
  ENVIADO: "Venda já enviada.",
  ENTREGUE: "Venda já enviada.",
  FINALIZADO: "Venda já enviada.",
  AGUARDANDO_PAGAMENTO: "Venda aguardando pagamento.",
};

/** Confere so a venda que ainda esta nas maos do operador (a mesma regra da folha); as outras abrem so para leitura. */
export function podeConferir(status) {
  if (STATUS_DA_FOLHA.includes(status)) return { pode: true, motivo: null };
  return { pode: false, motivo: MOTIVO_DO_STATUS[status] ?? "Esta venda não pode ser conferida." };
}

/** Os textos da faixa vermelha. Recusa nao grava nada. */
export const RECUSAS = Object.freeze({
  naoEhEtiqueta: "Código que não é etiqueta do Rise.",
  cancelado: "Saquinho cancelado.",
  foraDaVenda: (codigo) => `A etiqueta é de ${codigo}, que não está nesta venda.`,
  maisQueFalta: (unidades, falta) => `Saquinho de ${unidades} un., faltam ${falta} nesta linha.`,
  jaBipado: "Este saquinho já foi bipado nesta venda.",
  outraVenda: (numero) => `Este saquinho já saiu na venda ${numero}.`,
  linhaCompleta: "Esta linha já está completa.",
});

/** A chave da linha: o produto; fora do Rise, o que a origem disse (a mesma de `linhasDaVenda`). */
export function chaveDaLinha(linha) {
  return linha?.produtoId ? String(linha.produtoId) : `fora:${linha?.codigo ?? ""}|${linha?.titulo ?? ""}`;
}

/**
 * O que muda nas linhas gravadas quando a venda foi relida com outros itens. `gravadas` = linhas da conferencia;
 * `daVenda` = `linhasDaVenda` de agora. A linha que saiu da venda e apagada (e libera os saquinhos); a que ficou com mais
 * pecas contadas do que o novo pedido volta a zero (`zerar`), para nunca ficar verde com o que nao foi pedido.
 * @returns {{ criar: object[], atualizar: { id: string, pedida: number, zerar: boolean }[], apagar: string[] }}
 */
export function sincronizarLinhas(gravadas, daVenda) {
  const porChave = new Map((Array.isArray(gravadas) ? gravadas : []).map((linha) => [linha.chave, linha]));
  const vistas = new Set();
  const criar = [];
  const atualizar = [];
  for (const linha of Array.isArray(daVenda) ? daVenda : []) {
    const chave = chaveDaLinha(linha);
    vistas.add(chave);
    const pedida = Number(linha.quantidade ?? 0);
    const gravada = porChave.get(chave);
    if (!gravada) {
      criar.push({ chave, produtoId: linha.produtoId ?? null, codigo: linha.codigo ?? "", titulo: linha.titulo ?? "", pedida, servico: Boolean(linha.servico) });
      continue;
    }
    if (gravada.pedida !== pedida) atualizar.push({ id: gravada.id, pedida, zerar: Number(gravada.bipada ?? 0) + Number(gravada.aceita ?? 0) > pedida });
  }
  const apagar = [...porChave.values()].filter((linha) => !vistas.has(linha.chave)).map((linha) => linha.id);
  return { criar, atualizar, apagar };
}

/**
 * O retrato sem o que quem confere nao pode ver: sem `dado.localizacao`, sem a prateleira (a mesma regra da folha). O
 * nome do comprador fica: a lista de Vendas ja o mostra. Devolve copia; o lido nao muda.
 * @param {(recurso: string, nivel: string) => boolean} pode
 */
export function retratoPeloAcesso(retrato, pode) {
  if (!retrato) return null;
  if (pode("dado.localizacao", "ver")) return retrato;
  return { ...retrato, linhas: (retrato.linhas ?? []).map((linha) => ({ ...linha, localizacao: "" })) };
}
