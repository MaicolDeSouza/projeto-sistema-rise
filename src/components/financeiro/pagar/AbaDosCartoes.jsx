"use client";

import { useState } from "react";
import { Plus } from "lucide-react";

import { CLASSE_BOTAO } from "@/components/ferramentas/licencas/formato";
import BolhaDeAjuda from "@/components/ui/BolhaDeAjuda";
import CabecalhoOrdenavel from "@/components/ui/CabecalhoOrdenavel";

import { CAMPO } from "../Campos";

const COLUNAS = [
  ["nome", "Nome"],
  ["diaDoFechamento", "Fecha dia"],
  ["diaDoVencimento", "Vence dia"],
  ["ativo", "Ativo"],
];
const AJUDA = "O Rise guarda só o nome e os dias. A compra feita até o dia em que o cartão fecha entra na fatura daquele fechamento. Mudar os dias vale para as próximas faturas; as que já existem ficam como estão.";

const soDigitos = (texto) => texto.replace(/\D/g, "").slice(0, 2);
const comparador = (campo, direcao) => (a, b) => {
  const ordem = campo === "nome" ? a.nome.localeCompare(b.nome, "pt-BR") : Number(a[campo]) - Number(b[campo]);
  return direcao === "asc" ? ordem : -ordem;
};

/** Os cartoes de credito. A ordem se aplica no clique, e nao a cada letra: a linha em edicao nao pode pular de lugar. */
export default function AbaDosCartoes({ linhas, erros, editar, ocupado, aoMudar, aoAdicionar, aoOrdenar }) {
  const [ordem, setOrdem] = useState({ campo: null, direcao: "asc" });

  function ordenar(campo) {
    const direcao = ordem.campo === campo && ordem.direcao === "asc" ? "desc" : "asc";
    setOrdem({ campo, direcao });
    aoOrdenar(comparador(campo, direcao));
  }

  const campoDoDia = (linha, campo, rotulo, erro) => (
    <input
      aria-label={`${rotulo} do cartão ${linha.nome || "novo"}`}
      inputMode="numeric"
      autoComplete="off"
      value={linha[campo]}
      onChange={(evento) => aoMudar(linha.chave, { [campo]: soDigitos(evento.target.value) })}
      aria-invalid={Boolean(erro?.campos.includes(campo))}
      className={`${CAMPO} w-14 text-center tabular-nums`}
    />
  );

  return (
    <fieldset disabled={!editar || ocupado}>
      <p className="mb-2 flex items-center gap-1.5 text-sm text-suave">
        Cartões de crédito usados nas compras
        <BolhaDeAjuda variante="inline" texto={AJUDA} />
      </p>
      {linhas.length > 0 && (
        <div className="overflow-clip rounded border border-borda">
          <table className="w-full text-sm">
            <thead className="sticky top-0 z-10 bg-fundo text-left text-xs text-suave">
              <tr>
                {COLUNAS.map(([campo, rotulo]) => (
                  <CabecalhoOrdenavel key={campo} campo={campo} rotulo={rotulo} ordenar={ordem.campo} direcao={ordem.direcao} aoClicar={ordenar} />
                ))}
              </tr>
            </thead>
            <tbody>
              {linhas.map((linha) => {
                const erro = erros[`cartao-${linha.chave}`];
                return (
                  <tr key={linha.chave} className="border-t border-borda align-top">
                    <td className="px-3 py-2">
                      <input
                        aria-label="Nome do cartão"
                        autoFocus={linha.nova}
                        maxLength={40}
                        value={linha.nome}
                        onChange={(evento) => aoMudar(linha.chave, { nome: evento.target.value })}
                        aria-invalid={Boolean(erro?.campos.includes("nome"))}
                        className={`${CAMPO} w-full ${linha.ativo ? "" : "text-suave"}`}
                      />
                      {erro && <p className="mt-1 text-xs text-red-700">{erro.texto}</p>}
                    </td>
                    <td className="px-3 py-2">{campoDoDia(linha, "diaDoFechamento", "Dia do fechamento", erro)}</td>
                    <td className="px-3 py-2">{campoDoDia(linha, "diaDoVencimento", "Dia do vencimento", erro)}</td>
                    <td className="px-3 py-2">
                      <input
                        type="checkbox"
                        aria-label={`Cartão ${linha.nome || "novo"} ativo`}
                        checked={linha.ativo}
                        onChange={(evento) => aoMudar(linha.chave, { ativo: evento.target.checked })}
                        className="mt-2 h-4 w-4 accent-acento"
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {linhas.length === 0 && <p className="text-sm text-suave">Nenhum cartão cadastrado.</p>}
      {editar && (
        <button type="button" onClick={aoAdicionar} className={`${CLASSE_BOTAO} mt-2.5`}>
          <Plus size={14} aria-hidden="true" />
          Adicionar cartão
        </button>
      )}
    </fieldset>
  );
}
