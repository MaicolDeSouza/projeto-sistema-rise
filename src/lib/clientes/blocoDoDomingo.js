import { trechoSeguro } from "@/lib/telegram/texto";

/**
 * O bloco de clientes com reclamacoes do relatorio de domingo (pos-venda, spec §5.6). Funcao pura: recebe a lista
 * de `clientesParaBloquear()` e o endereco do Rise, devolve `{ texto, botoes }` ou `null` sem cliente.
 *
 * O Telegram do Rise e texto puro, sem `parse_mode`: `_ * [` nao precisam de escape e passam como vieram. O que o nome do
 * cliente pode fazer de ruim e virar mencao (`@`) ou link (`://`), e isso o `trechoSeguro` neutraliza.
 */

/// O Telegram aceita mais botoes, mas cinco linhas de botao ja enchem a mensagem; o resto vira link no texto.
export const MAXIMO_DE_BOTOES = 5;

const TITULO = "Clientes com 2 ou mais reclamações:";

// Sem endereco absoluto o Telegram recusa o botao (e a mensagem toda); sem `base`, so ha texto, sem botao nem link.
function enderecoDoCadastro(base, id) {
  const raiz = String(base ?? "").trim().replace(/\/+$/, "");
  if (!/^https?:\/\//i.test(raiz)) return null;
  return `${raiz}/cadastros/clientes/${encodeURIComponent(id)}?aba=reclamacoes`;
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
    const exibido = nome || "(sem nome)";
    if (url && indice < MAXIMO_DE_BOTOES) {
      linhas.push(`${exibido} (${detalhe})`);
      const primeiro = nome.split(/\s+/)[0];
      botoes.push({ texto: primeiro ? `Abrir cadastro: ${primeiro}` : "Abrir cadastro", url });
    } else if (url) {
      // Sem botao sobrando, o link entra na linha (o endereco e nosso, por isso nao passa pelo trechoSeguro).
      linhas.push(`${exibido} (${detalhe}): ${url}`);
    } else {
      linhas.push(`${exibido} (${detalhe})`);
    }
  });
  return { texto: linhas.join("\n"), botoes };
}
