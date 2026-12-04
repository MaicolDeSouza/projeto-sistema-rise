"use client";

import Link from "next/link";
import { useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ExternalLink, Pencil } from "lucide-react";

import { ajustarEstoqueDoInsumoAcao, lerSaldoDoInsumoAcao } from "@/app/estoque/insumos/acoes";
import JanelaDoRibbon from "@/components/insumos/JanelaDoRibbon";
import { PopupEstoque } from "@/components/produtos/EdicaoRapida";
import BolhaDeAjuda from "@/components/ui/BolhaDeAjuda";
import CabecalhoOrdenavel, { parametrosDaOrdenacao } from "@/components/ui/CabecalhoOrdenavel";
import FotoComLupa from "@/components/ui/FotoComLupa";
import { ROTULO_CURTO_DO_TIPO, ROTULO_DO_TIPO } from "@/lib/insumos/regras";

// O Ajustar estoque de sempre, com as acoes do insumo: o saldo e do Rise e nada vai ao Bling.
const ACOES_DO_INSUMO = { ler: lerSaldoDoInsumoAcao, ajustar: ajustarEstoqueDoInsumoAcao };

const numero = new Intl.NumberFormat("pt-BR");

/**
 * A lista de Estoque > Insumos. Linha-guia: o operador ve primeiro o que esta acabando (ponto vermelho, no topo); o
 * clique no estoque ajusta (no ribbon, abre a troca do rolo) e o clique na linha abre o cadastro.
 */
export default function TabelaDeInsumos({ linhas, ordenar, direcao, podeEditar, podeAbrir, comBusca }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  // { id, modo: "ribbon" | "ajuste" }: a janela aberta mostra a linha RELIDA do servidor, nao a de quando abriu.
  const [aberto, setAberto] = useState(null);
  const linhaAberta = aberto ? linhas.find((linha) => linha.id === aberto.id) : null;

  const coluna = (campo, rotulo, className = "") => (
    <CabecalhoOrdenavel
      campo={campo}
      rotulo={rotulo}
      ordenar={ordenar}
      direcao={direcao}
      className={className}
      aoClicar={(escolhida) => router.push(`${pathname}?${parametrosDaOrdenacao(searchParams, escolhida, ordenar, direcao)}`)}
    />
  );

  const fechar = () => {
    setAberto(null);
    router.refresh();
  };

  return (
    <>
      <div className="overflow-x-auto rounded-lg border border-borda bg-superficie">
        <table className="w-full text-sm">
          <thead className="bg-fundo text-left text-xs text-suave">
            <tr>
              <th className="w-16 px-3 py-2.5" aria-label="Foto" />
              {coluna("nome", "Nome", "w-full")}
              {coluna("codigo", "Código", "whitespace-nowrap")}
              {coluna("tipo", "Tipo")}
              {coluna("estoque", "Estoque", "whitespace-nowrap text-right")}
              {coluna("minimo", "Mínimo", "whitespace-nowrap text-right")}
              <th className="whitespace-nowrap px-3 py-2.5 text-right font-medium uppercase">
                <span className="inline-flex items-center gap-1">
                  A caminho
                  <BolhaDeAjuda
                    variante="inline-direita"
                    texto={
                      <>
                        <span className="block">Já pedido ao fornecedor e ainda não lançado.</span>
                        <span className="block">O ponto vermelho aparece quando o estoque mais o que está a caminho fica abaixo do mínimo.</span>
                      </>
                    }
                  />
                </span>
              </th>
              <th className="w-20 px-3 py-2.5 text-center font-medium uppercase">Comprar</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-borda">
            {linhas.length === 0 && (
              <tr>
                <td colSpan={8} className="px-3 py-6 text-center text-suave">
                  {comBusca ? "Nenhum insumo encontrado." : "Nenhum insumo cadastrado."}
                </td>
              </tr>
            )}
            {linhas.map((linha) => {
              const ribbon = linha.tipo === "RIBBON";
              const saldo = (
                <>
                  {linha.abaixo && <span className="h-2 w-2 shrink-0 rounded-full bg-red-600" aria-hidden="true" />}
                  <span className={`tabular-nums font-semibold ${linha.abaixo ? "text-red-700" : ""}`}>{numero.format(linha.estoque)}</span>
                  {ribbon && linha.resto !== null && <span className="tabular-nums text-xs text-suave">({linha.resto}%)</span>}
                </>
              );
              const dica = linha.abaixo ? "Abaixo do mínimo" : undefined;
              return (
                <tr
                  key={linha.id}
                  onClick={podeAbrir ? () => router.push(`/produtos/${linha.id}`) : undefined}
                  className={`${podeAbrir ? "cursor-pointer" : ""} hover:bg-fundo/60 ${linha.ativo ? "" : "text-suave"}`}
                >
                  <td className="px-3 py-2">
                    {linha.foto ? <FotoComLupa src={linha.foto} alt={linha.nome} /> : <span className="block h-11 w-11 rounded border border-dashed border-borda" />}
                  </td>
                  <td className="max-w-0 px-3 py-2">
                    <span className="flex items-center gap-2">
                      {podeAbrir ? (
                        <Link href={`/produtos/${linha.id}`} onClick={(evento) => evento.stopPropagation()} className="block truncate font-medium hover:text-acento" title={linha.nome}>
                          {linha.nome}
                        </Link>
                      ) : (
                        <span className="block truncate font-medium" title={linha.nome}>
                          {linha.nome}
                        </span>
                      )}
                      {!linha.ativo && <span className="shrink-0 rounded border border-borda px-1.5 py-0.5 text-[11px]">Inativo</span>}
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 font-mono text-xs">{linha.sku}</td>
                  <td className="whitespace-nowrap px-3 py-2" title={ROTULO_DO_TIPO[linha.tipo]}>
                    {ROTULO_CURTO_DO_TIPO[linha.tipo] ?? "—"}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right">
                    {podeEditar ? (
                      <button
                        type="button"
                        onClick={(evento) => {
                          evento.stopPropagation();
                          setAberto({ id: linha.id, modo: ribbon ? "ribbon" : "ajuste" });
                        }}
                        title={ribbon ? "Abrir a troca do ribbon" : "Ajustar estoque"}
                        aria-label={`${ribbon ? "Abrir a troca do ribbon" : "Ajustar estoque"}: ${linha.estoque}${linha.abaixo ? ", abaixo do mínimo" : ""}`}
                        className="-my-1 -mr-1 inline-flex min-h-8 items-center gap-1.5 rounded px-1.5 hover:bg-sky-50 focus-visible:bg-sky-50"
                      >
                        {saldo}
                        <Pencil size={12} className="shrink-0 text-suave" />
                      </button>
                    ) : (
                      <span className="inline-flex items-center gap-1.5" title={dica}>
                        {saldo}
                      </span>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{linha.minimo === null ? "—" : numero.format(linha.minimo)}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{linha.aCaminho > 0 ? numero.format(linha.aCaminho) : "—"}</td>
                  <td className="px-3 py-1 text-center">
                    {linha.link && (
                      <a
                        href={linha.link}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(evento) => evento.stopPropagation()}
                        title="Abrir no fornecedor padrão"
                        aria-label={`Comprar ${linha.nome} no fornecedor padrão`}
                        className="inline-flex h-9 w-9 items-center justify-center rounded text-acento hover:bg-sky-50"
                      >
                        <ExternalLink size={15} />
                      </a>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {linhaAberta && aberto.modo === "ribbon" && (
        <JanelaDoRibbon linha={linhaAberta} aoFechar={fechar} aoMudar={() => router.refresh()} aoAjustar={() => setAberto({ id: linhaAberta.id, modo: "ajuste" })} />
      )}
      {linhaAberta && aberto.modo === "ajuste" && (
        <PopupEstoque
          produto={{ id: linhaAberta.id, sku: linhaAberta.sku, tituloBase: linhaAberta.nome, estoque: linhaAberta.estoque }}
          aoFechar={fechar}
          acoes={ACOES_DO_INSUMO}
          soNoRise
        />
      )}
    </>
  );
}
