"use client";

import { Fragment, useState, useTransition } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ChevronRight, FileCode2, FileText, Undo2 } from "lucide-react";

import { desfazerLigacaoAcao, ligarNotaAcao, marcarSemPedidoAcao } from "@/app/compras/notas/acoes";
import Pergunta from "@/components/compras/Pergunta";
import { moeda, moedaUnitaria } from "@/components/compras/formato";
import CabecalhoOrdenavel, { parametrosDaOrdenacao } from "@/components/ui/CabecalhoOrdenavel";
import { BOTAO_DE_ACAO, botaoDeFiltro } from "@/components/ui/estilosDeBotao";
import { formatarCnpj } from "@/lib/documentos";

import JanelaLigarNota from "./JanelaLigarNota";

const DIA = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "2-digit" });
const FILTROS = [
  { valor: "pendentes", rotulo: "Sem pedido" },
  { valor: "ligadas", rotulo: "Ligadas" },
  { valor: "sem", rotulo: "Não é de pedido", dica: "Notas que não são de um pedido de compra: frete, material de escritório, serviço" },
  { valor: "todas", rotulo: "Todas" },
];
const VAZIO = {
  pendentes: "Nenhuma nota esperando pedido.",
  ligadas: "Nenhuma nota ligada a pedido.",
  sem: "Nenhuma nota marcada como não sendo de pedido.",
  todas: "Nenhuma nota recebida ainda.",
};
const COMO_LIGOU = { NUMERO_ML: "pelo nº do ML", VALOR: "pelo valor", ANEXO: "já estava anexada" };
const LINK = "inline-flex items-center gap-1 whitespace-nowrap text-xs font-medium text-acento hover:underline disabled:cursor-not-allowed disabled:text-zinc-500 disabled:no-underline";

function ItensDaNota({ nota, veCusto, colunas }) {
  return (
    <tr className="bg-fundo/60">
      <td colSpan={colunas} className="px-10 py-3">
        {nota.itens.length === 0 ? (
          <p className="text-sm text-suave">{nota.temXml ? "Nota sem itens." : "Os itens aparecem quando o XML da nota chegar da SEFAZ."}</p>
        ) : (
          <table className="w-full text-xs">
            <thead className="text-left text-suave">
              <tr>
                <th className="py-1 pr-3 font-medium">Código</th>
                <th className="py-1 pr-3 font-medium">Produto na nota</th>
                <th className="py-1 pr-3 font-medium">NCM</th>
                <th className="py-1 pr-3 text-right font-medium">Quantidade</th>
                {veCusto && <th className="py-1 pr-3 text-right font-medium">Unitário</th>}
                {veCusto && <th className="py-1 text-right font-medium">Total</th>}
              </tr>
            </thead>
            <tbody>
              {nota.itens.map((item, indice) => (
                <tr key={indice} className="align-top">
                  <td className="py-1 pr-3 font-mono">{item.codigo}</td>
                  <td className="py-1 pr-3">{item.nome}</td>
                  <td className="py-1 pr-3 font-mono">{item.ncm}</td>
                  <td className="py-1 pr-3 text-right tabular-nums">{item.quantidade?.toLocaleString("pt-BR")}</td>
                  {veCusto && <td className="py-1 pr-3 text-right tabular-nums">{item.valorUnitario === null ? "" : moedaUnitaria.format(item.valorUnitario)}</td>}
                  {veCusto && <td className="py-1 text-right tabular-nums">{item.total === null ? "" : moeda.format(item.total)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="mt-2 font-mono text-[11px] text-suave">Chave {nota.chave}</p>
      </td>
    </tr>
  );
}

/** As notas recebidas. Uma linha por nota; o clique nela abre os itens, e os botoes da linha nao abrem nada. */
export default function TabelaDeNotas({ linhas, situacao, contagens, veCusto, podeEditar }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [aberta, setAberta] = useState(null);
  const [ligando, setLigando] = useState(null);
  const [desfazendo, setDesfazendo] = useState(null);
  const [erro, setErro] = useState(null);
  const [ocupado, iniciar] = useTransition();

  const fazer = (acao) =>
    iniciar(async () => {
      setErro(null);
      const resposta = await acao().catch(() => null);
      if (!resposta?.ok) setErro(resposta?.erro ?? "Não foi possível concluir.");
      setLigando(null);
      setDesfazendo(null);
      router.refresh();
    });

  function filtrar(valor) {
    const params = new URLSearchParams(searchParams);
    params.set("situacao", valor);
    params.delete("pagina");
    router.push(`${pathname}?${params}`);
  }

  const ordenar = searchParams.get("ordenar");
  const direcao = searchParams.get("direcao") === "desc" ? "desc" : "asc";
  const coluna = (campo, rotulo) => ({ campo, rotulo, ordenar, direcao, aoClicar: (escolhida) => router.push(`${pathname}?${parametrosDaOrdenacao(searchParams, escolhida, ordenar, direcao)}`) });
  const colunas = veCusto ? 6 : 5;

  function pedidoDaNota(nota) {
    if (nota.pedido) {
      return (
        <>
          <Link href={`/compras/pedidos/${nota.pedido.id}`} target="_blank" rel="noopener noreferrer" className="font-mono text-xs font-semibold hover:text-acento hover:underline">{nota.pedido.codigo}</Link>
          <span className="ml-1.5 text-xs text-suave">({COMO_LIGOU[nota.ligadaPor] ?? `por ${nota.ligadaQuem}`})</span>
        </>
      );
    }
    if (nota.situacao === "SEM_PEDIDO") return <span className="text-xs text-suave">Não é de pedido</span>;
    const porQueNao = nota.canceladaEm ? "Nota cancelada pelo fornecedor" : !nota.temXml ? "O XML da nota ainda não chegou da SEFAZ" : null;
    return (
      <span className="flex flex-wrap items-center gap-2">
        {nota.sugestao && (
          <span className="text-xs">
            Sugestão: <Link href={`/compras/pedidos/${nota.sugestao.id}`} target="_blank" rel="noopener noreferrer" className="font-mono font-semibold hover:text-acento hover:underline">{nota.sugestao.codigo}</Link>
          </span>
        )}
        {podeEditar && nota.sugestao && (
          <button type="button" className={BOTAO_DE_ACAO} disabled={ocupado || Boolean(porQueNao)} title={porQueNao ?? `Anexar esta nota no ${nota.sugestao.codigo}`} onClick={() => fazer(() => ligarNotaAcao(nota.id, nota.sugestao.id))}>
            Ligar
          </button>
        )}
        {podeEditar && (
          <button type="button" className={nota.sugestao ? LINK : BOTAO_DE_ACAO} disabled={ocupado || Boolean(porQueNao)} title={porQueNao ?? "Escolher o pedido de compra desta nota"} onClick={() => setLigando(nota)}>
            {nota.sugestao ? "Outro pedido" : "Ligar a um pedido"}
          </button>
        )}
      </span>
    );
  }

  return (
    <>
      <div className="mb-3 flex flex-wrap gap-1.5" role="group" aria-label="Filtrar as notas" data-tour="filtros">
        {FILTROS.map(({ valor, rotulo, dica }) => (
          <button key={valor} type="button" onClick={() => filtrar(valor)} className={botaoDeFiltro(situacao === valor)} aria-pressed={situacao === valor} title={dica}>
            {rotulo}
            {contagens[valor] > 0 && <span className="tabular-nums opacity-70">{contagens[valor]}</span>}
          </button>
        ))}
      </div>
      {erro && <p role="alert" className="mb-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{erro}</p>}

      {linhas.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-lg border border-borda bg-superficie px-6 py-12 text-center">
          <FileText size={30} className="text-suave" />
          <p className="font-medium">{searchParams.get("q") ? "Nenhuma nota com essa busca." : VAZIO[situacao]}</p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-borda bg-superficie">
          <table className="w-full text-sm">
            <thead className="border-b border-borda bg-fundo text-left text-xs tracking-wide text-suave uppercase">
              <tr>
                <CabecalhoOrdenavel {...coluna("data", "Data")} className="w-px whitespace-nowrap" />
                <th className="w-px px-3 py-2.5 font-medium">Nota</th>
                <CabecalhoOrdenavel {...coluna("emitente", "Emitente")} />
                {veCusto && <CabecalhoOrdenavel {...coluna("valor", "Valor")} className="w-32 text-right" />}
                <th className="px-3 py-2.5 font-medium">Pedido</th>
                <th className="w-px px-3 py-2.5 font-medium">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-borda">
              {linhas.map((nota, indice) => (
                <Fragment key={nota.id}>
                  <tr className="cursor-pointer hover:bg-fundo/60" onClick={() => setAberta(aberta === nota.id ? null : nota.id)} data-tour={indice === 0 ? "nota" : undefined}>
                    <td className="whitespace-nowrap px-3 py-2.5 tabular-nums">{nota.emitidaEm ? DIA.format(new Date(nota.emitidaEm)) : "—"}</td>
                    <td className="whitespace-nowrap px-3 py-2.5">
                      <button
                        type="button"
                        aria-expanded={aberta === nota.id}
                        aria-label={`Itens da nota ${nota.numero}`}
                        onClick={(evento) => {
                          evento.stopPropagation();
                          setAberta(aberta === nota.id ? null : nota.id);
                        }}
                        className="inline-flex items-center gap-1 font-mono text-xs font-semibold"
                      >
                        <ChevronRight size={14} className={`text-suave transition-transform ${aberta === nota.id ? "rotate-90" : ""}`} />
                        {nota.numero}
                      </button>
                    </td>
                    <td className="max-w-64 px-3 py-2.5">
                      <span className="block truncate">{nota.emitenteNome}</span>
                      <span className="flex items-center gap-1.5 text-xs text-suave">
                        {nota.emitenteCnpj?.length === 14 ? formatarCnpj(nota.emitenteCnpj) : nota.emitenteCnpj}
                        {nota.canceladaEm && <span className="font-medium text-rose-600">Cancelada</span>}
                        {nota.soResumo && <span title="A SEFAZ só mandou o resumo desta nota. Peça o XML ao fornecedor.">· Só o resumo</span>}
                      </span>
                    </td>
                    {veCusto && <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums">{nota.valorTotal === null ? "—" : moeda.format(nota.valorTotal)}</td>}
                    <td className="px-3 py-2.5" onClick={(evento) => evento.stopPropagation()}>{pedidoDaNota(nota)}</td>
                    <td className="px-3 py-2.5" onClick={(evento) => evento.stopPropagation()}>
                      <span className="flex items-center gap-3">
                        {veCusto &&
                          (nota.temXml ? (
                            <a href={`/api/compras/notas-recebidas/${nota.id}/pdf`} target="_blank" rel="noreferrer" className={LINK} title="Abrir o PDF da nota"><FileText size={14} /> PDF</a>
                          ) : (
                            <button type="button" disabled className={LINK} title="O PDF é montado do XML, que ainda não chegou da SEFAZ"><FileText size={14} /> PDF</button>
                          ))}
                        {veCusto && nota.temXml && (
                          <a href={`/api/compras/notas-recebidas/${nota.id}`} className={LINK} title="Baixar o XML da nota"><FileCode2 size={14} /> XML</a>
                        )}
                        {podeEditar && nota.situacao === "LIGADA" && (
                          <button type="button" className={LINK} disabled={ocupado} onClick={() => setDesfazendo(nota)}><Undo2 size={14} /> Desfazer</button>
                        )}
                        {podeEditar && nota.situacao === "PENDENTE" && (
                          <button type="button" className={LINK} disabled={ocupado} title="Tira a nota de Sem pedido; dá para voltar" onClick={() => fazer(() => marcarSemPedidoAcao(nota.id, true))}>Não é de pedido</button>
                        )}
                        {podeEditar && nota.situacao === "SEM_PEDIDO" && (
                          <button type="button" className={LINK} disabled={ocupado} title="Volta para Sem pedido" onClick={() => fazer(() => marcarSemPedidoAcao(nota.id, false))}><Undo2 size={14} /> Desfazer</button>
                        )}
                      </span>
                    </td>
                  </tr>
                  {aberta === nota.id && <ItensDaNota nota={nota} veCusto={veCusto} colunas={colunas} />}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {ligando && <JanelaLigarNota nota={ligando} ocupado={ocupado} aoFechar={() => setLigando(null)} aoEscolher={(pedido) => fazer(() => ligarNotaAcao(ligando.id, pedido.id))} />}
      {desfazendo && (
        <Pergunta titulo={`Tirar a NF ${desfazendo.numero} do ${desfazendo.pedido?.codigo}?`} confirmar="Desfazer" aoConfirmar={() => fazer(() => desfazerLigacaoAcao(desfazendo.id))} aoRecuar={() => setDesfazendo(null)} ocupado={ocupado}>
          A nota volta para Sem pedido, e o Rise não a liga de novo sozinho.
        </Pergunta>
      )}
    </>
  );
}
