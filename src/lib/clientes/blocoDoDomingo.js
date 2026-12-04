import { trechoSeguro } from "@/lib/telegram/texto";

/**
 * O bloco "Clientes com 2 ou mais reclamações" do relatório de domingo (pós-venda, spec §5.6). Função pura: recebe a lista
 * de `clientesParaBloquear()` e o endereço do Rise, devolve `{ texto, botoes }` ou `null` sem cliente.
 *
 * O Telegram do Rise é texto puro, sem `parse_mode`: `_ * [` não precisam de escape e passam como vieram. O que o nome do
 * cliente pode fazer de ruim é virar menção (`@`) ou link (`://`), e isso o `trechoSeguro` neutraliza.
 */

/// O Telegram aceita mais botões, mas cinco linhas de botão já enchem a mensagem; o resto vira link no texto.
export const MAXIMO_DE_BOTOES = 5;

const TITULO = "Clientes com 2 ou mais reclamações:";

function enderecoDoCadastro(base, id) {
  return `${String(base ?? "").replace(/\/+$/, "")}/cadastros/clientes/${encodeURIComponent(id)}?aba=reclamacoes`;
}

function minuscula(texto) {
  const t = String(texto ?? "").trim();
  return t ? t[0].toLowerCase() + t.slice(1) : "";
}

export function blocoClientesComReclamacoes(clientes, { base } = {}) {
  const lista = Array.isArray(clientes) ? clientes : [];
  if (lista.length === 0) return null;

  const linhas = [TITULO];
  const botoes = [];
  lista.forEach((cliente, indice) => {
    const nome = trechoSeguro(cliente.nome, 60);
    const motivo = trechoSeguro(minuscula(cliente.motivoMaisComum), 40);
    const detalhe = motivo ? `${cliente.total} · ${motivo}` : `${cliente.total}`;
    const url = enderecoDoCadastro(base, cliente.id);
    if (indice < MAXIMO_DE_BOTOES) {
      linhas.push(`${nome} (${detalhe})`);
      botoes.push({ texto: `Abrir cadastro: ${nome.split(/\s+/)[0]}`, url });
    } else {
      // Sem botão sobrando, o link entra na linha (o endereço é nosso, por isso não passa pelo trechoSeguro).
      linhas.push(`${nome} (${detalhe}): ${url}`);
    }
  });
  return { texto: linhas.join("\n"), botoes };
}
