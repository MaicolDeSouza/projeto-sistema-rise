"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, Pencil, Plus, Trash2, X } from "lucide-react";

import { excluirAliquotaAcao, salvarAliquotaAcao } from "@/app/compras/importacao/acoes";
import Pergunta from "@/components/compras/Pergunta";
import BolhaDeAjuda from "@/components/ui/BolhaDeAjuda";

const CAMPOS = [
  ["ii", "II"],
  ["ipi", "IPI"],
  ["pis", "PIS"],
  ["cofins", "COFINS"],
  ["icms", "ICMS"],
];

// A fracao gravada (0,108) volta como o percentual digitado ("10,8"); o arredondamento tira o ruido do ponto flutuante.
const emPercentual = (fracao) => Number(Math.round(Number(fracao) * 100 * 1e4) / 1e4).toLocaleString("pt-BR", { maximumFractionDigits: 4 });
const vazia = { ncm: "", ii: "", ipi: "", pis: "", cofins: "", icms: "", observacao: "" };
const paraEdicao = (linha) => ({
  ncm: linha.ncm,
  ...Object.fromEntries(CAMPOS.map(([campo]) => [campo, emPercentual(linha[campo])])),
  observacao: linha.observacao ?? "",
});

const soDigitos = (ncm) => String(ncm ?? "").replace(/\D/g, "");

const entrada = "w-full rounded border border-borda bg-fundo px-2 py-1 text-sm outline-none focus:border-acento";

/**
 * A tabela de aliquotas por NCM. A edicao e na propria linha (uma por vez): os percentuais sao digitados como "10,8" e
 * a acao grava a fracao. "Novo NCM" abre uma linha em branco no topo; excluir passa pelo popup com o NCM.
 */
export default function TabelaDeAliquotas({ linhas, podeEditar = false, podeExcluir = false, busca = null, faltam = [], volta = null }) {
  const router = useRouter();
  // NCMs do estudo que a tabela ainda nao tem ("Cadastrar NCMs que faltam"): o primeiro ja abre preenchido.
  const pendentes = faltam.filter((ncm) => !linhas.some((l) => soDigitos(l.ncm) === soDigitos(ncm)));
  // `editando`: "novo" ou o NCM da linha aberta; `rascunho` guarda o que esta nos campos.
  const [editando, setEditando] = useState(() => (podeEditar && pendentes.length ? "novo" : null));
  const [rascunho, setRascunho] = useState(() => (podeEditar && pendentes.length ? { ...vazia, ncm: pendentes[0] } : vazia));
  const [erro, setErro] = useState(null);
  const [excluindo, setExcluindo] = useState(null);
  const [ocupado, iniciar] = useTransition();

  function abrir(alvo, dados) {
    setEditando(alvo);
    setRascunho(dados);
    setErro(null);
  }
  const campo = (nome) => (evento) => setRascunho((atual) => ({ ...atual, [nome]: evento.target.value }));

  function salvar(evento) {
    evento.preventDefault();
    setErro(null);
    iniciar(async () => {
      const resposta = await salvarAliquotaAcao(rascunho);
      if (!resposta?.ok) {
        setErro(resposta?.erro ?? "Não foi possível salvar o NCM.");
        return;
      }
      // Veio do estudo: abre o proximo NCM que falta, ja preenchido.
      const proximo = pendentes.find((ncm) => soDigitos(ncm) !== soDigitos(rascunho.ncm));
      if (proximo) abrir("novo", { ...vazia, ncm: proximo });
      else setEditando(null);
      router.refresh();
    });
  }

  const confirmarExclusao = () =>
    iniciar(async () => {
      const resposta = await excluirAliquotaAcao(excluindo.ncm);
      setExcluindo(null);
      setErro(resposta?.ok ? null : (resposta?.erro ?? "Não foi possível excluir."));
      router.refresh();
    });

  const linhaEmEdicao = (alvo) => (
    <tr key={alvo} className="bg-fundo/60 align-top">
      <td className="px-3 py-2">
        <input
          autoFocus={alvo === "novo"}
          value={rascunho.ncm}
          onChange={campo("ncm")}
          readOnly={alvo !== "novo"}
          aria-label="NCM"
          placeholder="8517.62.77"
          className={`${entrada} ${alvo !== "novo" ? "opacity-70" : ""}`}
        />
      </td>
      {CAMPOS.map(([nome, rotulo]) => (
        <td key={nome} className="px-2 py-2">
          <input value={rascunho[nome]} onChange={campo(nome)} inputMode="decimal" aria-label={`${rotulo} (%)`} placeholder="0" className={`${entrada} text-right tabular-nums`} />
        </td>
      ))}
      <td className="px-2 py-2">
        <input value={rascunho.observacao} onChange={campo("observacao")} aria-label="Observação" className={entrada} />
      </td>
      <td className="px-2 py-2 whitespace-nowrap">
        <button type="button" onClick={salvar} disabled={ocupado || !rascunho.ncm.trim()} aria-label="Salvar NCM" title="Salvar" className="inline-flex rounded-md p-2 text-emerald-600 hover:bg-emerald-50 disabled:opacity-50">
          <Check size={16} />
        </button>
        <button type="button" onClick={() => setEditando(null)} aria-label="Cancelar edição" title="Cancelar" className="inline-flex rounded-md p-2 text-suave hover:bg-fundo hover:text-texto">
          <X size={16} />
        </button>
      </td>
    </tr>
  );

  return (
    <>
      <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
        {busca}
        {podeEditar && (
          <button type="button" onClick={() => abrir("novo", vazia)} className="inline-flex items-center gap-1.5 rounded-md bg-acento px-3 py-2 text-sm font-semibold text-white transition-[opacity,transform] duration-150 hover:opacity-90 active:scale-[0.97]">
            <Plus size={16} aria-hidden="true" />
            Novo NCM
          </button>
        )}
      </div>
      {faltam.length > 0 && (
        <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          {pendentes.length ? (
            <>
              <span className="font-medium">
                {pendentes.length === 1 ? "Falta 1 NCM do estudo:" : `Faltam ${pendentes.length} NCMs do estudo:`}
              </span>
              {pendentes.map((ncm) => (
                <button
                  key={ncm}
                  type="button"
                  disabled={!podeEditar}
                  onClick={() => abrir("novo", { ...vazia, ncm })}
                  className={`rounded border px-1.5 py-0.5 tabular-nums hover:bg-white disabled:opacity-60 ${editando === "novo" && soDigitos(rascunho.ncm) === soDigitos(ncm) ? "border-amber-500 bg-white" : "border-amber-300"}`}
                >
                  {ncm}
                </button>
              ))}
            </>
          ) : (
            <span className="font-medium text-emerald-700">Todos os NCMs do estudo estão cadastrados.</span>
          )}
          {volta && (
            <Link href={volta} className="ml-auto font-medium text-acento hover:underline">
              Voltar ao estudo
            </Link>
          )}
        </div>
      )}
      {erro && (
        <p className="mb-3 text-sm text-rose-600" role="alert">
          {erro}
        </p>
      )}
      <div className="overflow-x-auto rounded-lg border border-borda bg-superficie">
        <table className="w-full text-sm">
          <thead className="border-b border-borda bg-fundo text-left text-xs tracking-wide text-suave uppercase">
            <tr>
              <th className="w-36 px-3 py-2.5 font-medium">NCM</th>
              {CAMPOS.map(([nome, rotulo]) => (
                <th key={nome} className="w-24 px-3 py-2.5 text-right font-medium">
                  {rotulo}
                  {nome === "ii" && <BolhaDeAjuda variante="inline" texto="Percentuais sobre a base de cada imposto. Digite como 10,8 e o sistema grava 10,8%." />}
                </th>
              ))}
              <th className="px-3 py-2.5 font-medium">Observação</th>
              <th className="w-24 px-2 py-2.5">
                <span className="sr-only">Ações</span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-borda">
            {editando === "novo" && linhaEmEdicao("novo")}
            {linhas.length === 0 && editando !== "novo" && (
              <tr>
                <td colSpan={8} className="px-3 py-10 text-center text-suave">
                  Nenhum NCM cadastrado.
                </td>
              </tr>
            )}
            {linhas.map((linha) =>
              editando === linha.ncm ? (
                linhaEmEdicao(linha.ncm)
              ) : (
                <tr key={linha.ncm} className="hover:bg-fundo/60">
                  <td className="px-3 py-2 font-medium whitespace-nowrap tabular-nums">{linha.ncm}</td>
                  {CAMPOS.map(([nome]) => (
                    <td key={nome} className="px-3 py-2 text-right tabular-nums">
                      {emPercentual(linha[nome])}%
                    </td>
                  ))}
                  <td className="max-w-0 truncate px-3 py-2 text-suave">{linha.observacao ?? ""}</td>
                  <td className="px-2 py-1.5 whitespace-nowrap">
                    {podeEditar && (
                      <button type="button" onClick={() => abrir(linha.ncm, paraEdicao(linha))} aria-label={`Editar o NCM ${linha.ncm}`} title="Editar" className="inline-flex rounded-md p-2 text-suave hover:bg-fundo hover:text-texto">
                        <Pencil size={16} />
                      </button>
                    )}
                    {podeExcluir && (
                      <button type="button" onClick={() => setExcluindo(linha)} aria-label={`Excluir o NCM ${linha.ncm}`} title="Excluir" className="inline-flex rounded-md p-2 text-suave transition-colors hover:bg-rose-50 hover:text-rose-600">
                        <Trash2 size={16} />
                      </button>
                    )}
                  </td>
                </tr>
              ),
            )}
          </tbody>
        </table>
      </div>
      {excluindo && (
        <Pergunta titulo="Excluir este NCM?" confirmar="Excluir NCM" destrutiva ocupado={ocupado} aoConfirmar={confirmarExclusao} aoRecuar={() => setExcluindo(null)}>
          {excluindo.ncm}
          {excluindo.observacao ? ` · ${excluindo.observacao}` : ""}. Os estudos deixam de achar as alíquotas deste NCM.
        </Pergunta>
      )}
    </>
  );
}
