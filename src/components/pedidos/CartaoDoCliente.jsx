"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { SquarePen } from "lucide-react";

import ConclusaoDoEnvio from "@/components/ui/ConclusaoDoEnvio";
import { formatarTelefone } from "@/lib/telefone";

import { enderecoEmLinhas } from "./formato";
import SeloDoNivel from "./SeloDoNivel";

const mesmoLugar = (a, b) => {
  const chave = (e) => `${String(e?.cep ?? "").replace(/\D/g, "")}|${String(e?.numero ?? "").trim().toLowerCase()}`;
  return chave(a) === chave(b);
};

/** O endereco GERAL do cadastro no formato das linhas da tela; null sem ele. */
function enderecoDoCadastro(cliente) {
  const geral = (cliente?.enderecos ?? []).find((e) => e.tipo === "GERAL");
  return geral ? { endereco: geral.logradouro, numero: geral.numero, complemento: geral.complemento, bairro: geral.bairro, cidade: geral.cidade, uf: geral.uf, cep: geral.cep } : null;
}

/** O que o cartao mostra do cadastro, em texto: e o que se compara para saber se o "Editar cliente" mudou alguma coisa. */
function retratoDoCliente(cliente) {
  return {
    Nome: cliente?.nome ?? "",
    "CPF/CNPJ": cliente?.documento ?? "",
    Telefone: cliente?.telefone ? formatarTelefone(cliente.telefone) : "",
    "E-mail": cliente?.email ?? "",
    Endereço: enderecoEmLinhas(enderecoDoCadastro(cliente)).join(", "),
  };
}

/** "Telefone: (54) 3333-4444 → (54) 98899-0008", uma linha por campo que mudou. */
function oQueMudou(antes, agora) {
  return Object.keys(agora)
    .filter((campo) => antes[campo] !== agora[campo])
    .map((campo) => `${campo}: ${antes[campo] || "vazio"} → ${agora[campo] || "vazio"}`);
}

/**
 * O cliente no topo da venda, no molde do cartao da proposta (pedido do dono em 23/12/2026): nome e contatos a esquerda,
 * endereco a direita e o botao "Editar cliente", que abre o cadastro em OUTRA aba do navegador. Quando o operador volta
 * para a venda, ela se rele; se o cadastro mudou, um popup diz o que mudou, com OK. Sem cliente no cadastro, o botao e o
 * "Vincular cliente" de sempre.
 */
export default function CartaoDoCliente({ pedido, podeVincular, aoVincular, aoTrocar = null, rotuloDeVincular = "Vincular cliente", semCliente = "Pedido sem cliente no cadastro.", vendedor = null }) {
  const router = useRouter();
  const cliente = pedido.cliente;
  // O retrato do cadastro na hora do clique em "Editar cliente"; enquanto existe, cada volta a esta aba rele a venda.
  const [antes, setAntes] = useState(null);

  useEffect(() => {
    if (!antes) return undefined;
    const reler = () => {
      if (document.visibilityState === "visible") router.refresh();
    };
    window.addEventListener("focus", reler);
    document.addEventListener("visibilitychange", reler);
    return () => {
      window.removeEventListener("focus", reler);
      document.removeEventListener("visibilitychange", reler);
    };
  }, [antes, router]);

  // Calculado na leitura (sem efeito): a venda relida chega pelas props e a diferenca aparece sozinha.
  const mudancas = antes && cliente ? oQueMudou(antes, retratoDoCliente(cliente)) : [];

  const documento = cliente?.documento ?? pedido.documentoDoComprador;
  const doCadastro = enderecoDoCadastro(cliente);
  const entrega = pedido.enderecoDeEntrega;
  // O endereco do cadastro e o "Endereço"; a entrega so ganha bloco proprio quando e outro lugar (04/11/2026).
  const linhasDoEndereco = enderecoEmLinhas(doCadastro ?? entrega);
  const linhasDaEntrega = doCadastro && enderecoEmLinhas(entrega).length > 0 && !mesmoLugar(doCadastro, entrega) ? enderecoEmLinhas(entrega) : [];
  const nome = cliente?.nome ?? pedido.nomeDoComprador ?? "Sem nome";
  const botao = "inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-semibold transition-colors";

  return (
    <section aria-label="Cliente" className="rounded-lg border border-borda">
      <div className="flex items-center justify-between gap-3 border-b border-borda px-4 py-2.5">
        <h3 className="text-sm font-semibold">Cliente</h3>
        {cliente ? (
          <span className="flex items-center gap-2">
            {/* O rascunho de venda (23/12/2026) troca o cliente; a venda lida do canal nao. */}
            {aoTrocar && (
              <button type="button" onClick={aoTrocar} className={`${botao} border-borda bg-superficie hover:border-acento hover:text-acento`}>
                Trocar cliente
              </button>
            )}
            <a
              href={`/cadastros/clientes/${cliente.id}`}
              target="_blank"
              rel="noreferrer"
              onClick={() => setAntes(retratoDoCliente(cliente))}
              title="Abre o cadastro do cliente em outra aba; ao voltar, a venda mostra o que mudou"
              className={`${botao} border-borda bg-superficie hover:border-acento hover:text-acento`}
            >
              <SquarePen size={14} aria-hidden="true" /> Editar cliente
            </a>
          </span>
        ) : (
          <button
            type="button"
            onClick={aoVincular}
            disabled={!podeVincular}
            title={podeVincular ? undefined : "Sem permissão para vincular cliente"}
            className={`${botao} border-amber-300 bg-white text-amber-900 hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-50`}
          >
            {rotuloDeVincular}
          </button>
        )}
      </div>
      {!cliente && <p className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-900">{semCliente}</p>}
      <div className={`grid gap-x-8 gap-y-4 px-4 py-3.5 ${linhasDaEntrega.length > 0 ? "md:grid-cols-3" : "md:grid-cols-2"}`}>
        <div className="min-w-0 space-y-0.5 text-sm">
          <p className="flex min-w-0 items-center gap-2 text-base font-semibold">
            <span className="min-w-0 break-words">{nome}</span>
            <SeloDoNivel nivel={cliente?.nivel} completo />
          </p>
          <p className="text-suave tabular-nums">{documento || "CPF/CNPJ não informado"}</p>
          {cliente?.telefone && <p className="text-suave tabular-nums">{formatarTelefone(cliente.telefone)}</p>}
          {cliente?.email && <p className="break-all text-suave">{cliente.email}</p>}
          {/* O vendedor da venda (24/12/2026), como na proposta: so no Rise, sai no PDF e no link. */}
          {vendedor && (
            <div className="pt-2.5">
              <p className="mb-1 text-xs font-medium text-suave">Vendedor</p>
              {vendedor}
            </div>
          )}
        </div>
        <div className="min-w-0 space-y-0.5 text-sm">
          <p className="text-xs font-medium text-suave">Endereço</p>
          {linhasDoEndereco.length > 0 ? (
            <address className="not-italic">
              {linhasDoEndereco.map((linha) => (
                <span key={linha} className="block">
                  {linha}
                </span>
              ))}
            </address>
          ) : (
            <p className="text-suave">Não informado</p>
          )}
        </div>
        {linhasDaEntrega.length > 0 && (
          <div className="min-w-0 space-y-0.5 text-sm">
            <p className="text-xs font-medium text-suave">Endereço de entrega</p>
            <address className="not-italic">
              {entrega?.nome && entrega.nome !== nome && <span className="block text-suave">Para {entrega.nome}</span>}
              {linhasDaEntrega.map((linha) => (
                <span key={linha} className="block">
                  {linha}
                </span>
              ))}
            </address>
          </div>
        )}
      </div>
      {mudancas.length > 0 && (
        <ConclusaoDoEnvio titulo="Dados do cliente atualizados" mensagem="O cadastro do cliente mudou e a venda já mostra os dados novos." linhas={mudancas} aoFechar={() => setAntes(null)} />
      )}
    </section>
  );
}
